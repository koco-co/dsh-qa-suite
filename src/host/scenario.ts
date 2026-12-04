/**
 * 节点流执行器（M3 地基）：串行执行 Scenario.steps。
 *
 * 语义（与 docs/architecture/data-model.md §6 对齐）：
 * - 步骤按顺序串行执行；request 步骤调用 executeApi（M2 执行器，仅回环地址）；
 * - 变量从环境带出，某步骤 extracted 的变量自动注入后续步骤（{{name}} 替换）；
 * - 遇到第一个失败/错误步骤即停止，剩余步骤不执行；
 * - 整体状态：全部通过 passed；断言失败 failed；网络错误 error；
 * - 本执行器只负责计算，Run 记录由调用方（index）落库。
 */

import type { Environment, Interface, RunStep, Scenario } from '../shared/entities.js'
import { executeApi } from './executor.js'
import { joinUrl, substitutePathParams, substituteVars } from './http-util.js'

export interface ScenarioOutcome {
  steps: RunStep[]
  status: 'passed' | 'failed' | 'error' | 'canceled'
  error: string | null
  /** 执行后的完整变量表（环境变量 + 步骤提取），便于排障。 */
  extracted: Record<string, string>
  ms: number
}

export interface ScenarioExecRequest {
  scenario: Scenario
  environment: Environment
  lookupInterface: (id: string) => Promise<Interface | null>
  variables?: Record<string, string>
  timeoutMs?: number
}

const sleep = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms))

export async function executeScenario(spec: ScenarioExecRequest, signal?: AbortSignal): Promise<ScenarioOutcome> {
  const { scenario, environment, lookupInterface } = spec
  const variables: Record<string, string> = {}
  for (const item of environment.variables) variables[item.key] = item.value
  Object.assign(variables, spec.variables ?? {})

  const steps: RunStep[] = []
  let status: ScenarioOutcome['status'] = 'passed'
  let error: string | null = null
  let totalMs = 0

  for (let index = 0; index < scenario.steps.length; index += 1) {
    if (signal?.aborted) {
      status = 'canceled'
      error = '执行已取消'
      break
    }
    const step = scenario.steps[index]
    if (step.kind === 'wait') {
      const waitMs = Math.min(step.waitMs, 10_000)
      if (signal?.aborted) {
        status = 'canceled'
        error = '执行已取消'
        break
      }
      await sleep(waitMs)
      totalMs += waitMs
      steps.push({
        index,
        nodeId: step.nodeId,
        name: step.name,
        kind: step.kind,
        status: 'passed',
        statusCode: null,
        ms: waitMs,
        assertions: [],
        extracted: {},
        error: null,
      })
      continue
    }

    const iface = step.interfaceId ? await lookupInterface(step.interfaceId) : null
    if (!iface) {
      status = 'error'
      error = `第 ${index + 1} 步「${step.name}」失败：接口不存在：${step.interfaceId ?? '未选择'}`
      steps.push({
        index,
        nodeId: step.nodeId,
        name: step.name,
        kind: step.kind,
        status: 'error',
        statusCode: null,
        ms: 0,
        assertions: [],
        extracted: {},
        error,
      })
      break
    }

    let urlText: string
    let headers: Record<string, string>
    let body: string | null
    try {
      urlText = substitutePathParams(substituteVars(joinUrl(environment.baseUrl, iface.path), variables), variables)
      headers = { ...iface.headers }
      for (const key of Object.keys(headers)) headers[key] = substituteVars(headers[key], variables)
      // 步骤级请求体优先于接口定义；空串视为未覆盖，沿用接口定义。
      const stepBody = step.body && step.body.trim() ? step.body : null
      const rawBody = stepBody ?? iface.body
      body = rawBody && rawBody.trim() ? substituteVars(rawBody, variables) : null
    } catch (err) {
      status = 'error'
      error = `第 ${index + 1} 步「${step.name}」失败：${err instanceof Error ? err.message : String(err)}`
      steps.push({
        index,
        nodeId: step.nodeId,
        name: step.name,
        kind: step.kind,
        status: 'error',
        statusCode: null,
        ms: 0,
        assertions: [],
        extracted: {},
        error,
      })
      break
    }

    const stepRequest = {
      method: iface.method,
      url: urlText,
      headers,
      body,
    }
    const outcome = await executeApi({
      method: stepRequest.method,
      url: stepRequest.url,
      headers: stepRequest.headers,
      body: stepRequest.body,
      contentType: iface.contentType,
      formData: iface.formData,
      assertions: step.assertions.length > 0 ? step.assertions : iface.assertions,
      extracts: step.extracts.length > 0 ? step.extracts : iface.extracts,
      timeoutMs: spec.timeoutMs,
    }, signal)
    const stepResponse = {
      status: outcome.status,
      headers: outcome.responseHeaders,
      bodyPreview: outcome.bodyPreview,
    }
    if (signal?.aborted) {
      status = 'canceled'
      error = '执行已取消'
      steps.push({
        index,
        nodeId: step.nodeId,
        name: step.name,
        kind: step.kind,
        status: 'error',
        statusCode: outcome.status,
        ms: outcome.ms,
        assertions: outcome.assertions,
        extracted: outcome.extracted,
        request: stepRequest,
        response: stepResponse,
        error: '执行已取消',
      })
      break
    }
    totalMs += outcome.ms
    for (const [key, value] of Object.entries(outcome.extracted)) variables[key] = value

    const stepStatus: RunStep['status'] =
      outcome.ok ? 'passed' : outcome.status === null ? 'error' : 'failed'
    steps.push({
      index,
      nodeId: step.nodeId,
      name: step.name,
      kind: step.kind,
      status: stepStatus,
      statusCode: outcome.status,
      ms: outcome.ms,
      assertions: outcome.assertions,
      extracted: outcome.extracted,
      request: stepRequest,
      response: stepResponse,
      error: outcome.error,
    })

    if (!outcome.ok) {
      status = stepStatus === 'error' ? 'error' : 'failed'
      error = `第 ${index + 1} 步「${step.name}」失败：${outcome.error ?? '断言未通过'}`
      break
    }
  }

  if (scenario.steps.length === 0 && status === 'passed') {
    status = 'failed'
    error = '节点流没有可执行步骤'
  }

  return { steps, status, error, extracted: variables, ms: totalMs }
}
