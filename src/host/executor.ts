/**
 * 接口执行器（M2）：fetch + 超时 + 5 种断言 + 变量提取。
 *
 * 安全红线：仅允许回环地址（127.0.0.1 / localhost / ::1）；白名单在 M3 接入。
 * 该执行器在 host 进程内运行（ADR-0014）；子进程 runner 只留给 Playwright（M3）。
 */

import Ajv from 'ajv'
import type { Assertion, ExtractRule } from '../shared/entities.js'

export interface ExecRequest {
  method: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE' | 'HEAD' | 'OPTIONS' | string
  url: string
  headers?: Record<string, string>
  body?: string | null
  assertions?: Assertion[]
  extracts?: ExtractRule[]
  timeoutMs?: number
}

export interface AssertionOutcome {
  type: Assertion['type']
  ok: boolean
  expected: unknown
  actual: unknown
  message: string
}

export interface ExecOutcome {
  ok: boolean
  status: number | null
  ms: number
  responseHeaders: Record<string, string>
  bodyPreview: string
  assertions: AssertionOutcome[]
  extracted: Record<string, string>
  error: string | null
}

const LOOPBACK_HOSTS = new Set(['127.0.0.1', 'localhost', '::1', '[::1]'])
const TIMEOUT_MS = 15_000
const MAX_BODY_CHARS = 2_000_000
const PREVIEW_CHARS = 20_000

export function assertUrlAllowed(rawUrl: string): URL {
  let url: URL
  try {
    url = new URL(rawUrl)
  } catch {
    throw new Error(`URL 不合法：${rawUrl.slice(0, 200)}`)
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') throw new Error('仅支持 http/https')
  if (!LOOPBACK_HOSTS.has(url.hostname)) {
    throw new Error(`当前仅允许访问本机回环地址（收到 ${url.hostname}），请在允许范围内配置目标地址`)
  }
  return url
}

/** 极简 JSONPath 子集：$ 开头，支持 .prop 与 [index]。 */
export function evalJsonPath(root: unknown, path: string): unknown {
  if (path === '$') return root
  if (!path.startsWith('$')) throw new Error(`JSONPath 需以 $ 开头：${path}`)
  const tokens: Array<string | number> = []
  const re = /\.([A-Za-z0-9_$-]+)|\[(\d+)\]/g
  let consumed = 1
  let match: RegExpExecArray | null
  while ((match = re.exec(path)) !== null) {
    if (match.index !== consumed) throw new Error(`不支持的 JSONPath 写法：${path}`)
    consumed = match.index + match[0].length
    tokens.push(match[1] !== undefined ? match[1] : Number(match[2]))
  }
  if (consumed !== path.length) throw new Error(`不支持的 JSONPath 写法：${path}`)
  let current: unknown = root
  for (const token of tokens) {
    if (typeof token === 'number') {
      if (!Array.isArray(current)) return undefined
      current = current[token]
    } else {
      if (!current || typeof current !== 'object') return undefined
      current = (current as Record<string, unknown>)[token]
    }
  }
  return current
}

const preview = (value: unknown): string => {
  const text = typeof value === 'string' ? value : JSON.stringify(value)
  if (text === undefined) return 'undefined'
  return text.length > 300 ? `${text.slice(0, 300)}…` : text
}

const equals = (actual: unknown, expected: unknown): boolean => JSON.stringify(actual) === JSON.stringify(expected)

export function evaluateAssertions(
  assertions: Assertion[],
  input: { status: number; ms: number; bodyText: string; bodyJson: unknown },
): AssertionOutcome[] {
  return assertions.map((assertion) => {
    const base = { type: assertion.type, expected: assertion.expected }
    try {
      switch (assertion.type) {
        case 'status': {
          const ok = input.status === Number(assertion.expected)
          return { ...base, ok, actual: input.status, message: ok ? `状态码 ${input.status}` : `期望 ${assertion.expected}，实际 ${input.status}` }
        }
        case 'jsonpath': {
          if (!assertion.path) throw new Error('jsonpath 断言缺少 path')
          if (input.bodyJson === undefined) throw new Error('响应不是 JSON，无法做 jsonpath 断言')
          const actual = evalJsonPath(input.bodyJson, assertion.path)
          const ok = equals(actual, assertion.expected)
          return {
            ...base,
            ok,
            actual,
            message: ok ? `${assertion.path} 匹配` : `${assertion.path} 期望 ${preview(assertion.expected)}，实际 ${preview(actual)}`,
          }
        }
        case 'contains': {
          const needle = String(assertion.expected)
          const ok = input.bodyText.includes(needle)
          return { ...base, ok, actual: ok ? needle : preview(input.bodyText), message: ok ? `响应包含 ${needle}` : `响应不包含 ${needle}` }
        }
        case 'max_ms': {
          const limit = Number(assertion.expected)
          const ok = input.ms <= limit
          return { ...base, ok, actual: Math.round(input.ms), message: ok ? `${Math.round(input.ms)}ms ≤ ${limit}ms` : `耗时 ${Math.round(input.ms)}ms 超过 ${limit}ms` }
        }
        case 'schema': {
          if (input.bodyJson === undefined) throw new Error('响应不是 JSON，无法做 schema 断言')
          const ajv = new Ajv({ strict: false, allErrors: false })
          const validate = ajv.compile(assertion.expected as object)
          const ok = validate(input.bodyJson) === true
          return {
            ...base,
            ok,
            actual: ok ? 'valid' : (validate.errors ?? []).map((item) => `${item.instancePath} ${item.message}`).join('; '),
            message: ok ? 'JSON Schema 校验通过' : `JSON Schema 不匹配：${(validate.errors ?? []).map((item) => `${item.instancePath || '/'} ${item.message}`).join('; ')}`,
          }
        }
      }
    } catch (error) {
      return { ...base, ok: false, actual: null, message: error instanceof Error ? error.message : String(error) }
    }
    return { ...base, ok: false, actual: null, message: '未知断言类型' }
  })
}

export function applyExtracts(extracts: ExtractRule[], input: { bodyText: string; bodyJson: unknown }): Record<string, string> {
  const out: Record<string, string> = {}
  for (const rule of extracts) {
    try {
      let value: unknown
      if (rule.from === 'jsonpath') {
        if (input.bodyJson === undefined) continue
        value = evalJsonPath(input.bodyJson, rule.expr)
      } else {
        const match = new RegExp(rule.expr).exec(input.bodyText)
        if (match) value = match[1] ?? match[0]
      }
      if (value !== undefined && value !== null) out[rule.name] = typeof value === 'string' ? value : JSON.stringify(value)
    } catch {
      // 提取失败不阻断断言，由报告中的缺失体现
    }
  }
  return out
}

export async function executeApi(spec: ExecRequest, signal?: AbortSignal): Promise<ExecOutcome> {
  const started = performance.now()
  let url: URL
  try {
    url = assertUrlAllowed(spec.url)
  } catch (error) {
    return {
      ok: false,
      status: null,
      ms: 0,
      responseHeaders: {},
      bodyPreview: '',
      assertions: [],
      extracted: {},
      error: error instanceof Error ? error.message : String(error),
    }
  }

  const method = spec.method.toUpperCase()
  const timeoutMs = Math.min(Math.max(spec.timeoutMs ?? TIMEOUT_MS, 1000), 60_000)
  let status: number | null = null
  const responseHeaders: Record<string, string> = {}
  let bodyText = ''
  let error: string | null = null
  try {
    const timeoutSignal = AbortSignal.timeout(timeoutMs)
    const res = await fetch(url, {
      method,
      headers: spec.headers ?? {},
      body: method === 'GET' || method === 'HEAD' ? undefined : (spec.body ?? undefined),
      signal: signal ? AbortSignal.any([timeoutSignal, signal]) : timeoutSignal,
      redirect: 'follow',
    })
    status = res.status
    res.headers.forEach((value, key) => {
      responseHeaders[key] = value
    })
    bodyText = await res.text()
    if (bodyText.length > MAX_BODY_CHARS) {
      bodyText = bodyText.slice(0, MAX_BODY_CHARS)
      error = `响应体超过 ${MAX_BODY_CHARS} 字符，已截断`
    }
  } catch (err) {
    const message = err instanceof Error ? `${err.name}: ${err.message}` : String(err)
    if (signal?.aborted) error = '执行已取消'
    else error = message.includes('aborted') || message.includes('TimeoutError') ? `请求超时（${timeoutMs}ms）` : message
  }
  const ms = performance.now() - started

  let bodyJson: unknown
  try {
    bodyJson = bodyText.length > 0 ? JSON.parse(bodyText) : undefined
  } catch {
    bodyJson = undefined
  }

  const assertions = status === null ? [] : evaluateAssertions(spec.assertions ?? [], { status, ms, bodyText, bodyJson })
  const extracted = status === null ? {} : applyExtracts(spec.extracts ?? [], { bodyText, bodyJson })
  const ok =
    error === null &&
    status !== null &&
    (assertions.length > 0 ? assertions.every((item) => item.ok) : status >= 200 && status < 300)

  return {
    ok,
    status,
    ms: Math.round(ms),
    responseHeaders,
    bodyPreview: bodyText.slice(0, PREVIEW_CHARS),
    assertions,
    extracted,
    error,
  }
}
