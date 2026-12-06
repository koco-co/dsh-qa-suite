/**
 * dsh-testpilot host 入口（版本号读取 package.json，不在此维护）。
 *
 * 职责：
 * - 打开 testpilot 存储域（storageDomain v19，按工作区隔离 JSON per-record）；
 * - 向 Web GUI 暴露本机 API（/qa/api/*，仅监听 127.0.0.1 + 本机令牌校验）；
 * - 提供接口/节点流/Web/压测执行器、多引擎只读数据库查询、文档上传落盘与 35 个 qa_* 工具。
 *
 * 约束：禁止引入原生 Node 模块；环境与数据库密钥仅以 DSH credentials 引用保存。
 */

import { randomBytes, randomUUID } from 'node:crypto'
import { execFileSync, spawn } from 'node:child_process'
import { existsSync, readFileSync } from 'node:fs'
import { mkdir, open, readFile, realpath, rename, rm, stat, unlink, writeFile } from 'node:fs/promises'
import { homedir, tmpdir } from 'node:os'
import { basename, dirname, isAbsolute, join, relative, resolve, sep } from 'node:path'
import { fileURLToPath } from 'node:url'
import type { IncomingMessage, ServerResponse } from 'node:http'
import {
  ANDROID_TOOLCHAIN_SETTINGS_KEY,
  AndroidToolchainError,
  createAndroidToolchainService,
  type AndroidToolchainPreferencesInput,
  type AndroidToolchainService,
  type AndroidToolchainState,
} from './android/toolchain.js'
import {
  AndroidImagesError,
  createAndroidImagesService,
  type AndroidImagesService,
} from './android/images.js'
import {
  AndroidAvdsError,
  createAndroidAvdsService,
  type AndroidAvdsService,
} from './android/avds.js'
import {
  AndroidSessionsError,
  createAndroidSessionsService,
  type AndroidSessionsService,
} from './android/sessions.js'
import {
  AndroidRemoteError,
  createAndroidRemoteService,
  type AndroidInput,
  type AndroidKeyName,
  type AndroidRemoteService,
} from './android/remote.js'
import {
  newmanImportRequest,
  dependencyMappingCreate,
  bulkStatusRequest,
  businessRuleCreate,
  businessRulePatch,
  clarificationCreate,
  clarificationPatch,
  fixtureCreate,
  fixturePatch,
  KNOWN_WORKSPACE_MODULE_KEY_SET,
  KNOWN_WORKSPACE_SUBMENU_KEY_SET,
  planCreate,
  planPatch,
  suiteCreate,
  suitePatch,
  docCreate,
  docPatch,
  docNormalizeSave,
  environmentCreate,
  environmentPatch,
  executeRequest,
  dataDrivenRequest,
  dbConnectionCreate,
  dbConnectionPatch,
  dbQueryRequest,
  sqlSnippetCreate,
  sqlSnippetPatch,
  webFlowCreate,
  webFlowPatch,
  perfScenarioCreate,
  perfScenarioPatch,
  perfDatasetCreate,
  perfDatasetPatch,
  perfPlanCreate,
  perfPlanPatch,
  perfCollectorCreate,
  perfCollectorPatch,
  deviceCreate,
  devicePatch,
  appScriptCreate,
  appScriptPatch,
  appFlowCreate,
  appFlowPatch,
  type Assertion,
  type ExtractRule,
  type FormField,
  formatId,
  functionModuleCreate,
  functionModulePatch,
  generateCasesRequest,
  generateAndRunRequest,
  generatedCasesSchema,
  interfaceCreate,
  interfaceImport,
  interfacePatch,
  parseIdNumber,
  defectCreate,
  defectPatch,
  projectCreate,
  runAnalysisSchema,
  scenarioCreate,
  scenarioExecuteRequest,
  sourceAnalyzeRequest,
  sourceAnalysisSchema,
  runsConfig,
  runsConfigPatch,
  sourceConfig,
  sourceConfigPatch,
  experienceCreate,
  experiencePatch,
  environmentImportRequest,
  rotateSecretRequest,
  scenarioPatch,
  LOCKED_MODULES,
  workspaceSettingsPatch,
  workspaceSettingsSchema,
  WORKSPACE_SETTINGS_KEY,
  REGISTERED_WORKSPACES_KEY,
  registeredWorkspacesPut,
  testCaseCreate,
  testCasePatch,
  testCaseRestore,
  CASE_SPEC_FIELD_LABELS,
  caseSpecCreate,
  caseSpecDraftSchema,
  caseSpecFieldSet,
  caseSpecParseRequest,
  caseSpecPatch,
  caseSpecRegenerateRequest,
  caseSpecSuggestionApply,
  CASE_SPEC_FIELD_KEYS,
  CASE_SPEC_SUGGESTION_STATUS,
  testPointCreate,
  testPointPatch,
  type BusinessRule,
  type CaseSpec,
  type CaseSpecSuggestion,
  type Clarification,
  type Defect,
  type DependencyMappingRecord,
  type ExperienceRecord,
  type AuditLogRecord,
  type ImportRecord,
  type GenerationRecord,
  type DbConnection,
  type SqlSnippet,
  type WebFlow,
  type PerfScenario,
  type PerfResult,
  type PerfDataset,
  type PerfPlan,
  type PerfCollector,
  type DeviceRecord,
  type AppScript,
  type AppFlow,
  type Doc,
  type Environment,
  type Fixture,
  type FunctionModule,
  type Interface,
  type Plan,
  type Suite,
  type Overview,
  type Project,
  type Run,
  type RunAnalysis,
  type RunStep,
  type Scenario,
  type ScenarioStep,
  type ScenarioStepInput,
  type TestCase,
  type TestPoint,
  type WorkspaceSettings,
  type WebScript,
  webScriptCreate,
  webScriptPatch,
} from '../shared/entities.js'
import { checkTargetUrl } from '../shared/target-url.js'
import { domainSpec } from './domain.js'
import { humanizeHostError } from './errors.js'
import { assertUrlAllowed, executeApi } from './executor.js'
import { SENSITIVE_HEADERS, redactAssertions, redactExtracted, redactHeaders, redactRunSteps, redactText, sanitizeRun } from './redact.js'
import { stringify as toYaml } from 'yaml'
import { runPerf } from './perf.js'
import { buildDependencyGraph } from './dependency.js'
import { parseNewmanReport } from './newman.js'
import { readGitDiff, readGitOverview, readHeadRef } from './source.js'

/** 代码分析的仓库目录：默认插件仓库根（linked 安装时指向源仓库），可用 TESTPILOT_REPO_DIR 覆盖。 */
function repoDir(): string {
  const configured = process.env.TESTPILOT_REPO_DIR?.trim()
  if (configured) return configured
  return pluginRoot()
}
import { MissingVariablesError, joinUrl, substitutePathParams, substituteVars } from './http-util.js'
import { parseOpenApi } from './openapi.js'
import { isPostmanCollection, parsePostmanCollection } from './postman.js'
import { executeScenario } from './scenario.js'
import { QA_TOOL_NAMES, registerQaTools } from './tools.js'
import {
  artifactsRoot,
  legacyArtifactsRoot,
  prepareArtifactDir,
  probeWritableDir,
  resolveArtifact,
  runWebScript,
  writeRunLog,
  type WebOutcome,
  type WebSpawnFn,
  pluginRoot,
} from './web.js'
import { extractDocxText, isDocxFileName } from './docx.js'
import { extractPdfText, isPdfFileName, PdfError } from './pdf.js'
import { checkSqliteFile } from './sqlite.js'
import { describeDbTable, listDbTables, runDbQuery, testDbConnection, type DbConnectConfig } from './db.js'

/** 失败三因归类展示名（运行报告/页面共用）。 */
const ANALYSIS_CAUSE_LABEL: Record<string, string> = {
  case: '用例问题',
  env: '环境问题',
  product: '产品缺陷',
}

/* ---------------- 定时调度（v1.2.1）：5 段 cron，进程内调度 ---------------- */

const CRON_RANGES: Array<[number, number]> = [
  [0, 59],
  [0, 23],
  [1, 31],
  [1, 12],
  [0, 6],
]

function expandCronRange(part: string, min: number, max: number): [number, number] {
  if (part === '*') return [min, max]
  const range = /^(\d+)(?:-(\d+))?$/.exec(part)
  if (!range) throw new Error(`cron 字段不合法：${part}`)
  const from = Number(range[1])
  const to = range[2] === undefined ? from : Number(range[2])
  if (from < min || to > max || from > to) throw new Error(`cron 数值超出范围（${min}-${max}）：${part}`)
  return [from, to]
}

function parseCronField(text: string, min: number, max: number): Set<number> {
  const values = new Set<number>()
  for (const part of text.split(',')) {
    const stepMatch = /^(\*|\d+(?:-\d+)?)\/(\d+)$/.exec(part)
    if (stepMatch) {
      const step = Number(stepMatch[2])
      if (!Number.isInteger(step) || step <= 0) throw new Error(`cron 步长不合法：${part}`)
      const [from, to] = expandCronRange(stepMatch[1], min, max)
      for (let value = from; value <= to; value += step) values.add(value)
      continue
    }
    const [from, to] = expandCronRange(part, min, max)
    for (let value = from; value <= to; value += 1) values.add(value)
  }
  return values
}

/** 计算严格晚于 from 的下一个匹配时间（本地时区，最多向后搜索一年）。 */
export function cronNext(cron: string, from: Date = new Date()): Date {
  const parts = cron.trim().split(/\s+/)
  if (parts.length !== 5) throw new Error(`cron 表达式需要 5 段（分 时 日 月 周）：${cron}`)
  const sets = parts.map((part, index) => parseCronField(part, CRON_RANGES[index][0], CRON_RANGES[index][1]))
  const cursor = new Date(from.getTime())
  cursor.setSeconds(0, 0)
  cursor.setMinutes(cursor.getMinutes() + 1)
  for (let index = 0; index < 527_040; index += 1) {
    if (
      sets[0].has(cursor.getMinutes()) &&
      sets[1].has(cursor.getHours()) &&
      sets[2].has(cursor.getDate()) &&
      sets[3].has(cursor.getMonth() + 1) &&
      sets[4].has(cursor.getDay())
    ) {
      return new Date(cursor)
    }
    cursor.setMinutes(cursor.getMinutes() + 1)
  }
  throw new Error(`cron 表达式在未来一年内没有可执行时间：${cron}`)
}

const errorText = (error: unknown): string => (error instanceof Error ? error.message : String(error))

/** 插件版本唯一来源：插件根目录 package.json（dist/host/index.js 上溯两级），发布时无需再改多处硬编码。 */
const PLUGIN_VERSION: string = (() => {
  try {
    const parsed = JSON.parse(readFileSync(new URL('../../package.json', import.meta.url), 'utf8')) as { version?: unknown }
    return typeof parsed.version === 'string' && parsed.version.length > 0 ? parsed.version : '0.0.0'
  } catch {
    return '0.0.0'
  }
})()

export const name = 'testpilot'
export const inject = [
  'webServer',
  'storageDomain',
  'tools',
  'agentPresets',
  'llm',
  'agentDefaultModel',
  'subprocess',
  'credentials',
  'workspaceRegistry',
]

interface KvTable<T> {
  get(key: string): Promise<T | undefined>
  entries(): AsyncIterable<[string, T]> | Iterable<[string, T]>
  put(key: string, value: T): Promise<void>
  delete?(key: string): Promise<void>
  size: number
}

interface Domain {
  table<T>(name: string): KvTable<T>
  close?(): Promise<void>
}

type DomainFacility = {
  open(spec: unknown): Promise<Domain>
}

type CounterKind =
  | 'doc' | 'tp' | 'case' | 'mod' | 'br' | 'api' | 'env' | 'scenario' | 'run'
  | 'bug' | 'web' | 'fixture' | 'suite' | 'plan' | 'clar' | 'db' | 'flow' | 'perf' | 'device' | 'app' | 'exp' | 'sql'
  | 'pdata' | 'pplan' | 'pcoll' | 'aflow' | 'cspec' | 'csug'

const PREFIX: Record<
  CounterKind,
  'DOC' | 'TP' | 'CASE' | 'MOD' | 'BR' | 'API' | 'ENV' | 'SCN' | 'RUN' | 'BUG' | 'WEB'
  | 'FIX' | 'SUITE' | 'PLAN' | 'CLAR' | 'DB' | 'FLOW' | 'PERF' | 'DEV' | 'APP' | 'EXP' | 'SQL' | 'PDATA' | 'PPLAN' | 'PCOLL' | 'AFLOW' | 'CSPEC' | 'CSUG'
> = {
  doc: 'DOC',
  tp: 'TP',
  case: 'CASE',
  mod: 'MOD',
  br: 'BR',
  api: 'API',
  env: 'ENV',
  scenario: 'SCN',
  run: 'RUN',
  bug: 'BUG',
  web: 'WEB',
  fixture: 'FIX',
  suite: 'SUITE',
  plan: 'PLAN',
  clar: 'CLAR',
  db: 'DB',
  flow: 'FLOW',
  perf: 'PERF',
  device: 'DEV',
  app: 'APP',
  exp: 'EXP',
  sql: 'SQL',
  pdata: 'PDATA',
  pplan: 'PPLAN',
  pcoll: 'PCOLL',
  aflow: 'AFLOW',
  cspec: 'CSPEC',
  csug: 'CSUG',
}

const nowIso = () => new Date().toISOString()

const DEFAULT_PROJECT_ID = 'PROJ-001'

/** 从模型输出里尽量提取一个 JSON 对象（容忍代码围栏与前后废话）。 */
function extractJsonObject(text: string): unknown {
  const trimmed = text.trim()
  const fenced = /```(?:json)?\s*([\s\S]*?)```/i.exec(trimmed)
  const candidate = fenced ? fenced[1].trim() : trimmed
  try {
    return JSON.parse(candidate)
  } catch {
    const start = candidate.indexOf('{')
    const end = candidate.lastIndexOf('}')
    if (start >= 0 && end > start) {
      try {
        return JSON.parse(candidate.slice(start, end + 1))
      } catch {
        return null
      }
    }
    return null
  }
}

/** 汇总一次运行里失败的断言（接口调试看 assertions，节点流看各节点）。 */
function failingAssertionEvidence(run: Run): Array<Record<string, unknown>> {
  const pick = (item: { type: string; ok: boolean; expected: unknown; actual: unknown; message: string }, where?: string) =>
    item.ok ? null : { ...(where ? { node: where } : {}), type: item.type, expected: item.expected, actual: item.actual, message: item.message }
  if (run.kind === 'scenario') {
    return run.steps.flatMap((step) => step.assertions.map((item) => pick(item, step.name)).filter((item) => item !== null))
  }
  return run.assertions.map((item) => pick(item)).filter((item) => item !== null)
}

/** 从失败运行派生缺陷默认字段；没有失败断言时退回运行错误与状态。 */
function deriveDefectFromRun(
  run: Run,
  iface: Interface | null,
): { title: string; description: string; expected: string; actual: string; steps: string[] } {
  const failed = failingAssertionEvidence(run)
  const first = failed[0] ?? null
  const target = iface ? `${iface.method} ${iface.path}` : run.request.method + ' ' + run.request.url
  const failedStep = run.kind === 'scenario' ? run.steps.find((step) => step.status !== 'passed') ?? null : null
  /** Web 脚本没有 HTTP 响应，按失败步骤（或整体错误）派生缺陷内容。 */
  const isWeb = run.kind === 'web'
  const webScriptId = isWeb ? run.request.url.replace(/^web:\/\//, '') : ''
  const webFailedStep = isWeb ? run.steps.find((step) => step.status !== 'passed') ?? null : null
  const title = isWeb
    ? `${run.id} Web 用例 ${webScriptId}${webFailedStep ? ` 步骤「${webFailedStep.name}」` : ''}执行失败`
    : run.kind === 'scenario'
      ? `${run.id} 节点流${failedStep ? `第 ${failedStep.index + 1} 步「${failedStep.name}」` : ''}执行失败`
      : `${run.id} ${target} 执行失败`
  const status = run.response?.status ?? null
  const statusOk = status !== null && status >= 200 && status < 300
  const bodyPreview = (run.response?.bodyPreview ?? '').trim()
  const preview = bodyPreview.length > 300 ? `${bodyPreview.slice(0, 300)}…` : bodyPreview
  const expected = isWeb
    ? webFailedStep
      ? `步骤「${webFailedStep.name}」执行通过`
      : 'Web 脚本执行通过'
    : first
      ? JSON.stringify(first.expected)
      : statusOk
        ? '请求正常完成'
        : '接口返回 2xx 状态码'
  const actual = isWeb
    ? webFailedStep
      ? webFailedStep.error?.trim() || `步骤「${webFailedStep.name}」状态为 ${webFailedStep.status}`
      : run.error?.trim() || '（无失败步骤）'
    : first
      ? JSON.stringify(first.actual)
      : run.error
        ? run.error
        : statusOk
          ? '（无响应差异）'
          : `HTTP ${status ?? '无响应'}${preview ? ` · ${preview}` : ''}`
  const failureStep = first
    ? `断言「${first.type}」未通过：期望 ${JSON.stringify(first.expected)}，实际 ${JSON.stringify(first.actual)}`
    : statusOk
      ? '运行未通过'
      : `响应状态 ${status ?? '无响应'} 不是 2xx${preview ? `，响应体：${preview}` : ''}`
  const steps = isWeb
    ? [
        `Web 脚本 ${webScriptId}（${run.request.url}）`,
        ...(run.steps.length > 0
          ? run.steps.map((step) => `步骤${step.index + 1}「${step.name}」→ ${step.status}${step.error ? `：${step.error}` : ''}`)
          : ['未采集到步骤结果']),
        ...(run.error?.trim() ? [`错误：${run.error.trim()}`] : []),
      ]
    : run.kind === 'scenario'
      ? run.steps.map((step) => `N${step.index + 1} ${step.name} → ${step.status}${step.error ? `：${step.error}` : ''}`)
      : [`${run.request.method} ${run.request.url}`, `响应状态 ${status ?? '无'}，耗时 ${run.response?.ms ?? 0}ms`, run.error ? `错误：${run.error}` : failureStep]
  const analysisLines: string[] = []
  if (run.analysis) {
    const causeMap: Record<string, string> = { case: '用例问题', env: '环境问题', product: '产品缺陷' }
    analysisLines.push(`【AI 失败归因（${causeMap[run.analysis.cause] ?? run.analysis.cause}）】`)
    if (run.analysis.summary) analysisLines.push(`结论：${run.analysis.summary}`)
    if (run.analysis.rootCause) analysisLines.push(`根因：${run.analysis.rootCause}`)
    if (run.analysis.evidence.length > 0) analysisLines.push(`证据：\n${run.analysis.evidence.map((e) => `- ${e}`).join('\n')}`)
    if (run.analysis.suggestions.length > 0) analysisLines.push(`建议：\n${run.analysis.suggestions.map((s) => `- ${s}`).join('\n')}`)
  }
  const description = analysisLines.join('\n').slice(0, 4000)
  return { title, description, expected, actual, steps }
}

/** 把任意值转成适合放进 Markdown/HTML 的文本。 */
function reportValue(value: unknown): string {
  if (value === undefined || value === null) return '—'
  if (typeof value === 'string') return value
  try {
    return JSON.stringify(value)
  } catch {
    return String(value)
  }
}

function escapeHtmlText(value: string): string {
  return value.replace(/[&<>"']/g, (char) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[char] ?? char)
}

/** 汇总运行中的所有断言（节点流按步骤展开）。 */
function reportAssertions(run: Run): Array<{ where: string; type: string; ok: boolean; expected: unknown; actual: unknown; message: string }> {
  if (run.kind === 'scenario') {
    return run.steps.flatMap((step) =>
      step.assertions.map((item) => ({ where: `N${step.index + 1} ${step.name}`, ...item })),
    )
  }
  return run.assertions.map((item) => ({ where: '调试请求', ...item }))
}

/** 把单文件 HTML 报告渲染成 PDF（系统 Chrome，无头）。 */
async function renderReportPdf(html: string): Promise<Buffer> {
  const { chromium } = (await import('playwright-core')) as {
    chromium: { launch(options: Record<string, unknown>): Promise<any> }
  }
  const browser = await chromium.launch({ channel: 'chrome', headless: true, timeout: 20_000 })
  try {
    const page = await browser.newPage()
    await page.setContent(html, { waitUntil: 'load', timeout: 20_000 })
    const pdf: Buffer = await page.pdf({ format: 'A4', printBackground: true, margin: { top: '12mm', bottom: '12mm', left: '10mm', right: '10mm' } })
    return pdf
  } finally {
    await browser.close().catch(() => undefined)
  }
}

/** 报告里的状态 / 类型 / 时间统一成本地中文口径（导出物给非工程同学看也能读懂）。 */
const REPORT_STATUS_LABEL: Record<string, string> = {
  queued: '排队中',
  running: '执行中',
  passed: '通过',
  failed: '失败',
  error: '错误',
  canceled: '已取消',
}
const REPORT_KIND_LABEL: Record<string, string> = {
  api: '接口调试',
  scenario: '节点流',
  web: 'Web 脚本',
  perf: '压测',
}
function reportStatusLabel(status: string): string {
  return REPORT_STATUS_LABEL[status] ?? status
}
function reportKindLabel(kind: string): string {
  return REPORT_KIND_LABEL[kind] ?? kind
}
function reportTime(value: string | null | undefined): string {
  if (!value) return '—'
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return String(value)
  const pad = (n: number): string => String(n).padStart(2, '0')
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${pad(date.getHours())}:${pad(date.getMinutes())}:${pad(date.getSeconds())}`
}

/** 生成运行报告：Markdown（默认）/ JSON / 单文件 HTML。 */
function buildRunReport(
  run: Run,
  defect: Defect | null,
  format: 'md' | 'json' | 'html',
  webScript: { id: string; name: string } | null = null,
): { format: string; filename: string; contentType: string; content: string } {
  const generatedAt = nowIso()
  const assertions = reportAssertions(run)
  const webScriptId = run.kind === 'web' ? run.request.url.replace(/^web:\/\//, '') : ''
  const meta = [
    ['运行状态', reportStatusLabel(run.status)],
    ['运行类型', reportKindLabel(run.kind)],
    ['开始时间', reportTime(run.startedAt)],
    ['结束时间', reportTime(run.finishedAt)],
    ['生成时间', reportTime(generatedAt)],
  ]
  if (webScriptId) {
    meta.push(['执行脚本', `${webScript?.name ?? '（脚本已删除）'}（${webScript?.id ?? webScriptId}）`], ['执行环境', run.environmentId ?? '未指定环境'])
  }
  if (format === 'json') {
    const content = JSON.stringify(
      {
        reportVersion: 1,
        generatedAt,
        run,
        defect,
        ...(webScriptId ? { web: { scriptId: webScript?.id ?? webScriptId, scriptName: webScript?.name ?? null, environmentId: run.environmentId } } : {}),
      },
      null,
      2,
    )
    return { format, filename: `${run.id}.json`, contentType: 'application/json; charset=utf-8', content }
  }
  if (format === 'html') {
    const row = (label: string, value: string) =>
      `<tr><th>${escapeHtmlText(label)}</th><td>${escapeHtmlText(value)}</td></tr>`
    const assertionRows = assertions
      .map(
        (item, index) =>
          `<tr><td>${index + 1}</td><td>${item.ok ? '✅ 通过' : '❌ 失败'}</td><td>${escapeHtmlText(item.where)}</td><td>${escapeHtmlText(item.type)}</td><td>${escapeHtmlText(reportValue(item.expected))}</td><td>${escapeHtmlText(reportValue(item.actual))}</td><td>${escapeHtmlText(item.message)}</td></tr>`,
      )
      .join('')
    const stepRows = run.steps
      .map(
        (step) =>
          `<tr><td>N${step.index + 1}</td><td>${escapeHtmlText(step.name)}</td><td>${escapeHtmlText(step.kind)}</td><td>${escapeHtmlText(reportStatusLabel(step.status))}</td><td>${step.statusCode ?? '—'}</td><td>${step.ms ?? '—'}ms</td><td>${escapeHtmlText(step.error ?? '')}</td></tr>`,
      )
      .join('')
    const analysis = run.analysis
      ? `<h2>AI 失败归因</h2><p>归类：${escapeHtmlText(ANALYSIS_CAUSE_LABEL[run.analysis.cause ?? 'product'] ?? '产品缺陷')}</p><p>${escapeHtmlText(run.analysis.summary)}</p><h3>根因</h3><p>${escapeHtmlText(run.analysis.rootCause)}</p><h3>证据</h3><ul>${run.analysis.evidence.map((item) => `<li>${escapeHtmlText(item)}</li>`).join('')}</ul><h3>建议</h3><ul>${run.analysis.suggestions.map((item) => `<li>${escapeHtmlText(item)}</li>`).join('')}</ul><p class="muted">由 ${escapeHtmlText(run.analysis.model)} 生成，仅基于执行证据</p>`
      : ''
    const defectHtml = defect
      ? `<h2>关联缺陷</h2><p>${escapeHtmlText(defect.id)} · ${escapeHtmlText(defect.status)} · ${escapeHtmlText(defect.severity)} · ${escapeHtmlText(defect.title)}</p>`
      : ''
    const isWebRun = run.kind === 'web'
    const requestBlock = isWebRun
      ? ''
      : `<h2>请求</h2><table>${row('方法', run.request.method)}${row('地址', run.request.url)}${row('请求头', JSON.stringify(run.request.headers ?? {}, null, 2))}${row('请求体', run.request.body ?? '无')}</table>
<h2>响应</h2><table>${row('状态码', String(run.response?.status ?? '—'))}${row('耗时', `${run.response?.ms ?? 0}ms`)}${row('响应体', run.response?.bodyPreview ?? '（无响应）')}</table>`
    const content = `<!doctype html>
<html lang="zh-CN"><head><meta charset="utf-8"><title>${escapeHtmlText(run.id)} 运行报告</title>
<style>body{font:13px/1.7 -apple-system,"PingFang SC",sans-serif;color:#1f2328;max-width:960px;margin:32px auto;padding:0 20px}h1{font-size:20px}h2{font-size:15px;margin-top:24px;border-bottom:1px solid #e5e7eb;padding-bottom:6px}table{border-collapse:collapse;width:100%;margin:8px 0}th,td{border:1px solid #e5e7eb;padding:6px 8px;text-align:left;vertical-align:top}th{background:#f8fafc}.muted{color:#9ca3af;font-size:12px}</style></head>
<body><h1>运行报告 ${escapeHtmlText(run.id)}</h1>
<table>${meta.map(([label, value]) => row(label, value)).join('')}</table>
${requestBlock}
${assertions.length > 0 ? `<h2>断言（${assertions.filter((item) => item.ok).length}/${assertions.length} 通过）</h2><table><tr><th>#</th><th>结果</th><th>位置</th><th>类型</th><th>期望</th><th>实际</th><th>说明</th></tr>${assertionRows}</table>` : ''}
${stepRows ? `<h2>执行步骤</h2><table><tr><th>#</th><th>步骤</th><th>类型</th><th>状态</th><th>状态码</th><th>耗时</th><th>错误</th></tr>${stepRows}</table>` : ''}
${analysis}${defectHtml}
${isWebRun ? '' : `<h2>提取变量</h2><pre>${escapeHtmlText(JSON.stringify(run.extracted ?? {}, null, 2))}</pre>`}
${run.artifacts.length > 0 ? `<h2>证据</h2><ul>${run.artifacts.map((item) => `<li>${escapeHtmlText(item)}</li>`).join('')}</ul>` : ''}
${run.error ? `<h2>错误</h2><p>${escapeHtmlText(run.error)}</p>` : ''}
</body></html>`
    return { format, filename: `${run.id}.html`, contentType: 'text/html; charset=utf-8', content }
  }
  const lines: string[] = [`# 运行报告 ${run.id}`, '']
  lines.push(`- 运行状态：${reportStatusLabel(run.status)}`, `- 运行类型：${reportKindLabel(run.kind)}`, `- 开始时间：${reportTime(run.startedAt)}`, `- 结束时间：${reportTime(run.finishedAt)}`, `- 生成时间：${reportTime(generatedAt)}`)
  if (webScriptId) {
    lines.push(`- 执行脚本：${webScript?.name ?? '（脚本已删除）'}（${webScript?.id ?? webScriptId}）`, `- 执行环境：${run.environmentId ?? '未指定环境'}`)
  }
  if (run.kind !== 'web') {
    lines.push('', '## 请求', '', `- 方法：${run.request.method}`, `- 地址：${run.request.url}`, `- 请求头：\`${JSON.stringify(run.request.headers ?? {})}\``, `- 请求体：${run.request.body ?? '无'}`)
    lines.push('', '## 响应', '', `- 状态码：${run.response?.status ?? '—'}`, `- 耗时：${run.response?.ms ?? 0}ms`, '', '```json', run.response?.bodyPreview ?? '（无响应）', '```')
  }
  if (assertions.length > 0) {
    lines.push('', `## 断言（${assertions.filter((item) => item.ok).length}/${assertions.length} 通过）`, '', '| # | 结果 | 位置 | 类型 | 期望 | 实际 | 说明 |', '| --- | --- | --- | --- | --- | --- | --- |')
    assertions.forEach((item, index) => {
      lines.push(`| ${index + 1} | ${item.ok ? '✅' : '❌'} | ${item.where} | ${item.type} | ${reportValue(item.expected)} | ${reportValue(item.actual)} | ${item.message} |`)
    })
  }
  if (run.steps.length > 0) {
    lines.push('', '## 执行步骤', '', '| # | 步骤 | 类型 | 状态 | 状态码 | 耗时 | 错误 |', '| --- | --- | --- | --- | --- | --- | --- |')
    run.steps.forEach((step) => {
      lines.push(`| N${step.index + 1} | ${step.name} | ${step.kind} | ${reportStatusLabel(step.status)} | ${step.statusCode ?? '—'} | ${step.ms ?? '—'}ms | ${step.error ?? ''} |`)
    })
  }
  if (run.analysis) {
    lines.push('', '## AI 失败归因', '', `- 归类：${ANALYSIS_CAUSE_LABEL[run.analysis.cause ?? 'product'] ?? '产品缺陷'}`, `- 摘要：${run.analysis.summary}`, `- 根因：${run.analysis.rootCause}`, '- 证据：', ...run.analysis.evidence.map((item) => `  - ${item}`), '- 建议：', ...run.analysis.suggestions.map((item) => `  - ${item}`), `- 模型：${run.analysis.model}`)
  }
  if (defect) lines.push('', '## 关联缺陷', '', `- ${defect.id}（${defect.status} / ${defect.severity}）：${defect.title}`)
  if (run.kind !== 'web') lines.push('', '## 提取变量', '', '```json', JSON.stringify(run.extracted ?? {}, null, 2), '```')
  if (run.artifacts.length > 0) lines.push('', '## 证据', '', ...run.artifacts.map((item) => `- ${item}`))
  if (run.error) lines.push('', '## 错误', '', run.error)
  return { format, filename: `${run.id}.md`, contentType: 'text/markdown; charset=utf-8', content: lines.join('\n') }
}

/** 汇总一段时间内的运行记录，生成「运行汇总报告」（Markdown / JSON / HTML）。 */
function buildRunsReport(
  items: Run[],
  opts: { days: number; format: 'md' | 'json' | 'html' },
): { format: string; filename: string; contentType: string; content: string } {
  const generatedAt = nowIso()
  const days = opts.days
  const cutoff = new Date(Date.now() - days * 24 * 60 * 60 * 1000).toISOString()
  const inWindow = items.filter((run) => run.startedAt >= cutoff).sort((a, b) => b.startedAt.localeCompare(a.startedAt))
  const byStatus = { queued: 0, running: 0, passed: 0, failed: 0, error: 0, canceled: 0 }
  const byKind: Record<string, number> = {}
  for (const run of inWindow) {
    byStatus[run.status] += 1
    byKind[run.kind] = (byKind[run.kind] ?? 0) + 1
  }
  const finished = byStatus.passed + byStatus.failed + byStatus.error + byStatus.canceled
  const passRate = finished > 0 ? Math.round((byStatus.passed / finished) * 1000) / 10 : null
  const dayKeys: string[] = []
  for (let index = days - 1; index >= 0; index -= 1) {
    dayKeys.push(new Date(Date.now() - index * 24 * 60 * 60 * 1000).toISOString().slice(0, 10))
  }
  const daily = dayKeys.map((date) => {
    const bucket = inWindow.filter((run) => run.startedAt.slice(0, 10) === date)
    const count = (status: string) => bucket.filter((run) => run.status === status).length
    return { date, total: bucket.length, passed: count('passed'), failed: count('failed'), error: count('error'), canceled: count('canceled') }
  })
  const failures = inWindow
    .filter((run) => run.status === 'failed' || run.status === 'error' || run.status === 'canceled')
    .slice(0, 10)
    .map((run) => ({ id: run.id, kind: run.kind, status: run.status, url: run.request.url, startedAt: run.startedAt, defectId: run.defectId ?? null, error: run.error ?? null }))
  const report = { reportVersion: 1, generatedAt, days, generatedFor: 'testpilot runs summary', stats: { total: inWindow.length, finished, passRate, byStatus, byKind }, daily, failures }
  if (opts.format === 'json') {
    return { format: 'json', filename: `runs-summary-${generatedAt.slice(0, 10)}.json`, contentType: 'application/json; charset=utf-8', content: JSON.stringify(report, null, 2) }
  }
  if (opts.format === 'html') {
    const statusRows = Object.entries(byStatus)
      .map(([status, count]) => `<tr><td>${escapeHtmlText(reportStatusLabel(status))}</td><td>${count}</td></tr>`)
      .join('')
    const dailyRows = daily
      .map((day) => `<tr><td>${escapeHtmlText(day.date)}</td><td>${day.total}</td><td>${day.passed}</td><td>${day.failed}</td><td>${day.error}</td><td>${day.canceled}</td></tr>`)
      .join('')
    const failureRows = failures
      .map((item) => `<tr><td>${escapeHtmlText(item.id)}</td><td>${escapeHtmlText(reportKindLabel(item.kind))}</td><td>${escapeHtmlText(reportStatusLabel(item.status))}</td><td>${escapeHtmlText(item.url)}</td><td>${escapeHtmlText(reportTime(item.startedAt))}</td><td>${escapeHtmlText(item.defectId ?? '—')}</td></tr>`)
      .join('')
    const content = `<!doctype html>
<html lang="zh-CN"><head><meta charset="utf-8"><title>运行汇总报告</title>
<style>body{font:13px/1.7 -apple-system,"PingFang SC",sans-serif;color:#1f2328;max-width:960px;margin:32px auto;padding:0 20px}h1{font-size:20px}h2{font-size:15px;margin-top:24px;border-bottom:1px solid #e5e7eb;padding-bottom:6px}table{border-collapse:collapse;width:100%;margin:8px 0}th,td{border:1px solid #e5e7eb;padding:6px 8px;text-align:left}th{background:#f8fafc}</style></head>
<body><h1>运行汇总报告（近 ${days} 天）</h1>
<p>生成时间：${escapeHtmlText(reportTime(generatedAt))} · 运行总数：${inWindow.length} · 通过率：${passRate === null ? '—' : `${passRate}%`}</p>
<h2>状态分布</h2><table><tr><th>状态</th><th>数量</th></tr>${statusRows}</table>
<h2>每日趋势</h2><table><tr><th>日期</th><th>总数</th><th>通过</th><th>失败</th><th>错误</th><th>已取消</th></tr>${dailyRows}</table>
<h2>失败与取消明细（前 10 条）</h2><table><tr><th>运行</th><th>类型</th><th>状态</th><th>地址</th><th>开始时间</th><th>缺陷</th></tr>${failureRows || '<tr><td colspan="6">没有失败运行</td></tr>'}</table>
</body></html>`
    return { format: 'html', filename: `runs-summary-${generatedAt.slice(0, 10)}.html`, contentType: 'text/html; charset=utf-8', content }
  }
  const lines: string[] = [`# 运行汇总报告（近 ${days} 天）`, '', `- 生成时间：${reportTime(generatedAt)}`, `- 运行总数：${inWindow.length}`, `- 已结束：${finished}`, `- 通过率：${passRate === null ? '—' : `${passRate}%`}`, '']
  lines.push('## 状态分布', '', '| 状态 | 数量 |', '| --- | --- |')
  for (const [status, count] of Object.entries(byStatus)) lines.push(`| ${reportStatusLabel(status)} | ${count} |`)
  lines.push('', '## 类型分布', '', '| 类型 | 数量 |', '| --- | --- |')
  for (const [kind, count] of Object.entries(byKind)) lines.push(`| ${reportKindLabel(kind)} | ${count} |`)
  lines.push('', '## 每日趋势', '', '| 日期 | 总数 | 通过 | 失败 | 错误 | 已取消 |', '| --- | --- | --- | --- | --- | --- |')
  for (const day of daily) lines.push(`| ${day.date} | ${day.total} | ${day.passed} | ${day.failed} | ${day.error} | ${day.canceled} |`)
  lines.push('', '## 失败与取消明细（前 10 条）', '')
  if (failures.length === 0) lines.push('没有失败运行。')
  else {
    lines.push('| 运行 | 类型 | 状态 | 地址 | 开始时间 | 缺陷 |', '| --- | --- | --- | --- | --- | --- |')
    for (const item of failures) lines.push(`| ${item.id} | ${reportKindLabel(item.kind)} | ${reportStatusLabel(item.status)} | ${item.url} | ${reportTime(item.startedAt)} | ${item.defectId ?? '—'} |`)
  }
  return { format: 'md', filename: `runs-summary-${generatedAt.slice(0, 10)}.md`, contentType: 'text/markdown; charset=utf-8', content: lines.join('\n') }
}

async function collect<T>(table: KvTable<T>): Promise<T[]> {
  const out: T[] = []
  for await (const [, value] of table.entries()) out.push(value)
  return out
}

const GLOBAL_UNSCOPED_TABLES = new Set(['projects', 'settings', 'smoke'])

/** 用例规范字段级合并：只覆盖请求里显式出现的子项，避免 zod 默认值把未修改字段清空（#100）。 */
function applyCaseSpecFieldPatch(
  fields: CaseSpec['fields'],
  raw: unknown,
): void {
  if (!raw || typeof raw !== 'object') return
  const source = raw as Record<string, unknown>
  for (const key of CASE_SPEC_FIELD_KEYS) {
    if (!Object.prototype.hasOwnProperty.call(source, key)) continue
    const patch = source[key]
    if (!patch || typeof patch !== 'object') continue
    const entry = { ...fields[key] }
    const item = patch as Record<string, unknown>
    if (typeof item.required === 'boolean') entry.required = item.required
    if (typeof item.rule === 'string') entry.rule = item.rule
    if (typeof item.sample === 'string') entry.sample = item.sample
    fields[key] = entry
  }
}

function resolveActiveProjectId(req: IncomingMessage, url: URL): string {
  const rawId = String(req.headers['x-qa-workspace'] ?? url.searchParams.get('workspaceId') ?? '').trim()
  const rawName = decodeURIComponent(String(req.headers['x-qa-workspace-name'] ?? '').trim())
  // 历史演示数据（projectId = default）归属到默认/主工作区（dsh-testpilot）；其余工作区按 workspaceId 严格隔离。
  if (!rawId || rawId === DEFAULT_PROJECT_ID || rawName === 'dsh-testpilot') return DEFAULT_PROJECT_ID
  return rawId
}

function createScopedDomain(rawDomain: Domain, activeProjectId: string): Domain {
  const cache = new Map<string, KvTable<unknown>>()
  const recordMatches = (value: unknown): boolean => {
    if (!value || typeof value !== 'object') return activeProjectId === DEFAULT_PROJECT_ID
    const pid = (value as Record<string, unknown>).projectId
    const effective = typeof pid === 'string' && pid.trim() ? pid.trim() : DEFAULT_PROJECT_ID
    return effective === activeProjectId
  }
  return {
    table<T>(tableName: string): KvTable<T> {
      if (GLOBAL_UNSCOPED_TABLES.has(tableName)) return rawDomain.table<T>(tableName)
      const cached = cache.get(tableName)
      if (cached) return cached as KvTable<T>
      const underlying = rawDomain.table<T>(tableName)
      const wrapped: KvTable<T> = {
        get size() {
          return underlying.size
        },
        async get(key: string) {
          const val = await underlying.get(key)
          if (val === undefined) return undefined
          return recordMatches(val) ? val : undefined
        },
        async put(key: string, value: T) {
          const stamped =
            value && typeof value === 'object'
              ? ({ ...(value as Record<string, unknown>), projectId: activeProjectId } as T)
              : value
          await underlying.put(key, stamped)
        },
        async delete(key: string): Promise<void> {
          const existing = await underlying.get(key)
          if (existing === undefined || !recordMatches(existing)) return
          await underlying.delete?.(key)
        },
        async *entries() {
          for await (const [k, v] of underlying.entries()) {
            if (recordMatches(v)) yield [k, v]
          }
        },
      }
      cache.set(tableName, wrapped as KvTable<unknown>)
      return wrapped
    },
    close: rawDomain.close,
  }
}

async function ensureDefaultProject(domain: Domain): Promise<void> {
  const projects = domain.table<Project>('projects')
  const existing = await projects.get(DEFAULT_PROJECT_ID)
  if (existing) return
  const at = nowIso()
  await projects.put(DEFAULT_PROJECT_ID, {
    id: DEFAULT_PROJECT_ID,
    key: 'DEMO',
    name: '演示项目',
    counters: {
      doc: 0, tp: 0, case: 0, mod: 0, br: 0, api: 0, env: 0,
      scenario: 0, run: 0, bug: 0, web: 0, fixture: 0, suite: 0, plan: 0, clar: 0, db: 0, flow: 0, perf: 0, device: 0, app: 0, exp: 0, sql: 0, pdata: 0, pplan: 0, pcoll: 0, aflow: 0, cspec: 0, csug: 0,
    },
    createdAt: at,
    updatedAt: at,
    createdBy: 'human',
  })
}

/**
 * 更名（dsh-qa-suite → dsh-testpilot）的存量数据修复，随宿主启动执行一次：
 * 1. 记录里写死的绝对路径（仓库产物目录、缓存 SDK 目录等）把旧包名换成新包名；
 * 2. 落系统临时目录的上传原件重启即失效，直接剔除这类悬空引用；
 * 3. 环境密钥的 DSH credentials 引用键前缀由 QA_SUITE_ 迁到 TESTPILOT_。
 * 路径修复用设置表里的标记位保证只扫一遍；凭据迁移本身幂等，每次启动校验。
 */
const RENAME_MIGRATION_KEY = 'migration-rename-testpilot'
const LEGACY_BUNDLE_NAME = 'dsh-qa-suite'
const CURRENT_BUNDLE_NAME = 'dsh-testpilot'
const LEGACY_UPLOAD_DIRS = ['dsh-qa-suite-uploads', 'dsh-testpilot-uploads']
const CREDENTIAL_PREFIX = 'TESTPILOT'
const LEGACY_CREDENTIAL_PREFIX = 'QA_SUITE'

/** 环境密钥在 DSH credentials 中的引用键：<前缀>_<环境编号>_<变量名>，统一大写并去掉非法字符。 */
function credentialRef(prefix: string, environmentId: string, key: string): string {
  return `${prefix}_${environmentId}_${key}`.replace(/[^A-Za-z0-9_]/g, '_').toUpperCase()
}

interface CredentialFacility {
  resolve(ref: string): Promise<{ value: string } | undefined>
  describe(ref: string): Promise<{ configured: boolean }>
  set(ref: string, value: string): Promise<void>
  unset(ref: string): Promise<void>
}

function isDeadUploadPath(value: string): boolean {
  if (!isAbsolute(value)) return false
  const isUpload = LEGACY_UPLOAD_DIRS.some((dir) => value.includes(`${sep}${dir}${sep}`))
  return isUpload && !existsSync(value)
}

function rewriteLegacyRecord(value: unknown, state: { changed: boolean }): unknown {
  if (typeof value === 'string') {
    if (!isAbsolute(value) || !value.includes(LEGACY_BUNDLE_NAME)) return value
    state.changed = true
    return value.split(LEGACY_BUNDLE_NAME).join(CURRENT_BUNDLE_NAME)
  }
  if (Array.isArray(value)) {
    const next: unknown[] = []
    for (const item of value) {
      if (typeof item === 'string' && isDeadUploadPath(item)) {
        state.changed = true
        continue
      }
      next.push(rewriteLegacyRecord(item, state))
    }
    return next
  }
  if (value && typeof value === 'object') {
    const next: Record<string, unknown> = {}
    for (const [key, item] of Object.entries(value as Record<string, unknown>)) {
      next[key] = rewriteLegacyRecord(item, state)
    }
    return next
  }
  return value
}

async function migrateRenamedData(domain: Domain, credentials: CredentialFacility | undefined): Promise<void> {
  const settings = domain.table<SettingsRow>('settings')
  if (!(await settings.get(RENAME_MIGRATION_KEY))) {
    for (const tableName of Object.keys(domainSpec.tables)) {
      const table = domain.table<unknown>(tableName)
      for await (const [key, record] of table.entries()) {
        const state = { changed: false }
        const next = rewriteLegacyRecord(record, state)
        if (state.changed) await table.put(key, next)
      }
    }
    await settings.put(RENAME_MIGRATION_KEY, { key: RENAME_MIGRATION_KEY, value: { at: nowIso() } })
  }
  if (!credentials) return
  for await (const [, env] of domain.table<Environment>('environments').entries()) {
    for (const variable of env.variables) {
      if (!variable.secret) continue
      const current = credentialRef(CREDENTIAL_PREFIX, env.id, variable.key)
      const legacy = credentialRef(LEGACY_CREDENTIAL_PREFIX, env.id, variable.key)
      if (current === legacy) continue
      const already = await credentials.describe(current).catch(() => null)
      if (already?.configured) continue
      const previous = await credentials.describe(legacy).catch(() => null)
      if (!previous?.configured) continue
      const resolved = await credentials.resolve(legacy).catch(() => undefined)
      if (!resolved?.value) continue
      await credentials.set(current, resolved.value)
      await credentials.unset(legacy).catch(() => {})
    }
  }
}

/**
 * #125：计数器是「读-改-写」，并发请求会读到同一个旧值、拿到同一个编号，后写覆盖先写。
 * 同一项目的编号分配在这里串行排队；写回后再核对一次，发现被别的写入覆盖就重试。
 */
const counterQueues = new Map<string, Promise<void>>()

async function withCounterLock<T>(key: string, task: () => Promise<T>): Promise<T> {
  const previous = counterQueues.get(key) ?? Promise.resolve()
  let release: () => void = () => {}
  const gate = new Promise<void>((resolve) => {
    release = resolve
  })
  const stored = previous.then(() => gate)
  counterQueues.set(key, stored)
  const cleanup = (): void => {
    if (counterQueues.get(key) === stored) counterQueues.delete(key)
  }
  void stored.then(cleanup, cleanup)
  await previous
  try {
    return await task()
  } finally {
    release()
  }
}

/**
 * #126：编号计数器存在项目记录的 counters 里，但每个宿主进程各持一份内存副本。
 * 桌面端常驻、qa-audit 同时起时，旧副本写回会把计数器改小，下一轮又分配到同一个编号，
 * 而 runs.put 等以编号为 key，直接覆盖别人的记录（RUN-174 就是这么丢的）。
 * 这里改用「共享序号文件 + 文件锁」作为跨进程的权威序号，分配前再扫一遍该前缀的最大编号兜底。
 */
const ID_TABLES = Object.keys(domainSpec.tables)

/** 序号文件默认放在插件自己的缓存目录，QA_COUNTER_FILE 可覆盖（测试用临时文件隔离）。 */
function counterStateFile(): string {
  const custom = process.env.QA_COUNTER_FILE?.trim()
  if (custom) return resolve(custom)
  return join(homedir(), '.cache', 'dsh-testpilot', 'counters.json')
}

type CounterState = Partial<Record<CounterKind, number>>

async function readCounterState(): Promise<CounterState> {
  try {
    const raw = await readFile(counterStateFile(), 'utf8')
    const parsed = JSON.parse(raw) as Record<string, unknown>
    const state: CounterState = {}
    for (const [key, value] of Object.entries(parsed)) {
      if (typeof value === 'number' && Number.isFinite(value)) state[key as CounterKind] = value
    }
    return state
  } catch {
    return {}
  }
}

async function writeCounterState(state: CounterState): Promise<void> {
  const file = counterStateFile()
  await mkdir(dirname(file), { recursive: true })
  const tmp = `${file}.${process.pid}.${Date.now()}.tmp`
  await writeFile(tmp, JSON.stringify(state), { mode: 0o600 })
  await rename(tmp, file)
}

/** 跨进程文件锁：抢不到就短等重试；锁陈旧（15 秒未释放）直接接管，等满 5 秒仍拿不到则放行，靠最大编号兜底。 */
async function withCounterFileLock<T>(task: () => Promise<T>): Promise<T> {
  const lockPath = `${counterStateFile()}.lock`
  await mkdir(dirname(lockPath), { recursive: true })
  const deadline = Date.now() + 5000
  let handle: Awaited<ReturnType<typeof open>> | null = null
  while (handle === null) {
    try {
      handle = await open(lockPath, 'wx', 0o600)
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'EEXIST') throw error
      const stale = await stat(lockPath).then((info) => Date.now() - info.mtimeMs > 15000).catch(() => true)
      if (stale) {
        await unlink(lockPath).catch(() => undefined)
        continue
      }
      if (Date.now() > deadline) break
      await new Promise((done) => setTimeout(done, 8 + Math.random() * 12))
    }
  }
  try {
    return await task()
  } finally {
    if (handle) await handle.close().catch(() => undefined)
    await unlink(lockPath).catch(() => undefined)
  }
}

/** 该前缀在所有表里出现过的最大编号；编号是全局单键空间，其他工作区的记录也算。 */
async function maxExistingId(domain: Domain, kind: CounterKind): Promise<number> {
  const prefix = `${PREFIX[kind]}-`
  let max = 0
  for (const name of ID_TABLES) {
    const table = domain.table<Record<string, unknown>>(name)
    for await (const entry of table.entries()) {
      const key = String(entry[0])
      if (!key.startsWith(prefix)) continue
      const value = parseIdNumber(key)
      if (value !== null && value > max) max = value
    }
  }
  return max
}

async function idExists(domain: Domain, id: string): Promise<boolean> {
  for (const name of ID_TABLES) {
    const found = await domain.table<Record<string, unknown>>(name).get(id)
    if (found !== undefined) return true
  }
  return false
}

async function nextEntityId(domain: Domain, projectId: string, kind: CounterKind): Promise<string> {
  return withCounterLock(projectId, () => withCounterFileLock(async () => {
    const projects = domain.table<Project>('projects')
    const project = await projects.get(projectId)
    if (!project) throw new HttpError(404, `项目不存在：${projectId}`)
    const state = await readCounterState()
    const floor = Math.max(project.counters[kind] ?? 0, state[kind] ?? 0, await maxExistingId(domain, kind))
    let value = floor
    let id = ''
    for (let attempt = 0; attempt < 5; attempt += 1) {
      value += 1
      const candidate = formatId(PREFIX[kind], value)
      if (await idExists(domain, candidate)) continue
      id = candidate
      break
    }
    if (!id) throw new HttpError(409, `编号分配冲突，请重试：${kind}`)
    await writeCounterState({ ...state, [kind]: value })
    // 存储里的计数器仍同步写回，供其他读方参考；它可能被旧副本改小，所以只当参考值，分配时取 max。
    if (value > (project.counters[kind] ?? 0)) {
      await projects.put(project.id, {
        ...project,
        counters: { ...project.counters, [kind]: value },
        updatedAt: nowIso(),
      })
    }
    return id
  }))
}

const DEFECT_TRANSITIONS: Record<string, string[]> = {
  open: ['in_progress', 'resolved'],
  in_progress: ['resolved'],
  resolved: ['closed', 'open'],
  // 关闭后允许重新打开：回归失败/复现时可回到待处理（ADR-0045）。
  closed: ['open'],
}

/**
 * 顶部菜单默认显隐（ADR-0017 修订）：与视频一致，7 个模块默认全部可见。
 * functional/api 仍是锁定开启（LOCKED_MODULES），其余可由用户在「设置」页隐藏。
 */
const DEFAULT_WORKSPACE_MODULES: Record<string, boolean> = {
  functional: true,
  api: true,
  web: true,
  app: true,
  perf: true,
  db: true,
  defect: true,
}

type SettingsRow = { key: string; value: unknown }

/** 设置数据结构版本：v2 = 7 个顶部模块默认全部显示（ADR-0017 修订）。 */
const SETTINGS_VERSION = 2
const SOURCE_CONFIG_KEY = 'source-config'
/** 运行产物根目录设置键（#122）：全局一条，工作区切换不改写它。 */
const RUNS_CONFIG_KEY = 'runs-config'

type SourceConfig = { sourceDir: string; sourceBaseline: string; sourceBaselineAt: string }
const NON_LOCKED_MODULES = ['api', 'web', 'app', 'perf', 'db', 'defect']

async function getWorkspaceSettings(domain: Domain): Promise<WorkspaceSettings> {
  const row = await domain.table<SettingsRow>('settings').get(WORKSPACE_SETTINGS_KEY)
  const raw = (row?.value ?? {}) as Record<string, unknown>
  const parsed = workspaceSettingsSchema.safeParse(raw)
  const base: WorkspaceSettings = parsed.success ? parsed.data : { modules: {}, submenus: {} }
  const storedVersion = typeof raw.version === 'number' ? raw.version : 0
  let storedModules = base.modules
  if (row && storedVersion < SETTINGS_VERSION) {
    // 旧版本默认只显示 functional/api；升级到 v2 时若 5 个非锁定模块全未开启，
    // 视为沿用旧默认，一次性全部打开；用户主动改过（有任一开启）则保留原设置。
    const untouched = NON_LOCKED_MODULES.every((key) => storedModules[key] !== true)
    if (untouched) storedModules = { ...storedModules, ...Object.fromEntries(NON_LOCKED_MODULES.map((key) => [key, true])) }
    await saveWorkspaceSettings(domain, { modules: storedModules, submenus: base.submenus })
  }
  const modules: Record<string, boolean> = { ...DEFAULT_WORKSPACE_MODULES }
  for (const [key, value] of Object.entries(storedModules)) {
    if (KNOWN_WORKSPACE_MODULE_KEY_SET.has(key)) modules[key] = value
  }
  for (const locked of LOCKED_MODULES) modules[locked] = true
  // 归一化输出：子菜单默认可见，只保留合法且显式关闭（false）项，过滤历史未知键与冗余 true 键。
  const submenus: Record<string, boolean> = {}
  for (const [key, value] of Object.entries(base.submenus)) {
    if (value === false && KNOWN_WORKSPACE_SUBMENU_KEY_SET.has(key)) submenus[key] = false
  }
  return { modules, submenus }
}

async function saveWorkspaceSettings(domain: Domain, settings: WorkspaceSettings): Promise<void> {
  await domain.table<SettingsRow>('settings').put(WORKSPACE_SETTINGS_KEY, {
    key: WORKSPACE_SETTINGS_KEY,
    value: { modules: settings.modules, submenus: settings.submenus, version: SETTINGS_VERSION },
  })
}

class HttpError extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message)
  }
}

const send = (res: ServerResponse, status: number, payload: unknown): void => {
  res.writeHead(status, {
    'content-type': 'application/json; charset=utf-8',
    'cache-control': 'no-store',
  })
  res.end(JSON.stringify(payload))
}

const ARTIFACT_MIME: Record<string, string> = {
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.zip': 'application/zip',
  '.json': 'application/json; charset=utf-8',
  '.txt': 'text/plain; charset=utf-8',
}

/** 以只读方式发送证据文件（图片直接给 <img> 展示，zip 供下载）。 */
async function sendFile(res: ServerResponse, file: string): Promise<void> {
  const info = await stat(file)
  const ext = file.slice(file.lastIndexOf('.')).toLowerCase()
  res.writeHead(200, {
    'content-type': ARTIFACT_MIME[ext] ?? 'application/octet-stream',
    'content-length': info.size,
    'cache-control': 'no-store',
  })
  res.end(await readFile(file))
}

const readJson = async (req: IncomingMessage, limit = 1_000_000): Promise<unknown> => {
  const chunks: Buffer[] = []
  let total = 0
  for await (const chunk of req) {
    total += (chunk as Buffer).length
    if (total > limit) throw new HttpError(413, `请求体超过 ${Math.round(limit / 1000)}KB 上限`)
    chunks.push(chunk as Buffer)
  }
  if (chunks.length === 0) return {}
  try {
    return JSON.parse(Buffer.concat(chunks).toString('utf8'))
  } catch {
    throw new HttpError(400, '请求体不是合法 JSON')
  }
}

const isLoopback = (req: IncomingMessage): boolean => {
  const address = req.socket.remoteAddress ?? ''
  return address === '127.0.0.1' || address === '::1' || address === '::ffff:127.0.0.1'
}

/** 用变量表替换 {{name}}；有未定义变量时报 422（与节点流共用 http-util 语义）。 */
const substitute = (template: string, variables: Record<string, string>): string => {
  try {
    return substituteVars(template, variables)
  } catch (err) {
    if (err instanceof MissingVariablesError) throw new HttpError(422, err.message)
    throw err
  }
}

/**
 * 把节点流输入步骤规范化为实体步骤：分配 nodeId N1..、补默认名、校验接口存在。
 * 与执行器约定一致：request 必须有 interfaceId，wait 只看 waitMs。
 */
async function normalizeScenarioSteps(
  inputs: ScenarioStepInput[],
  getInterface: (id: string) => Promise<Interface | null>,
): Promise<ScenarioStep[]> {
  const steps: ScenarioStep[] = []
  for (let index = 0; index < inputs.length; index += 1) {
    const input = inputs[index]
    const interfaceId = input.interfaceId ?? null
    if (interfaceId) {
      const iface = await getInterface(interfaceId)
      if (!iface) throw new HttpError(422, `接口不存在：${interfaceId}`)
    }
    if (input.kind === 'request' && !interfaceId) {
      throw new HttpError(422, `第 ${index + 1} 步 request 缺少 interfaceId`)
    }
    const name =
      input.name?.trim() ||
      (input.kind === 'wait' ? `等待 ${input.waitMs ?? 0}ms` : `步骤 ${index + 1}`)
    steps.push({
      nodeId: `N${index + 1}`,
      name,
      kind: input.kind,
      interfaceId,
      waitMs: input.kind === 'wait' ? (input.waitMs ?? 0) : 0,
      ...(input.kind === 'request' && input.headers ? { headers: input.headers } : {}),
      body: input.kind === 'request' ? (input.body ?? null) : null,
      ...(input.continueOnError ? { continueOnError: true } : {}),
      assertions: input.assertions ?? [],
      extracts: input.extracts ?? [],
    })
  }
  return steps
}

interface PresetFacility {
  /** 读取全部已声明预设（含加载诊断），用于校验 bundle 内的 test-mode 是否生效。 */
  list(): Promise<Array<{ id: string; name?: string; description?: string; order?: number; broken?: string }>>
}

interface ToolFacility {
  register(definition: unknown, options?: unknown): () => void
}

interface LlmStreamChunkLike {
  type: string
  text?: string
  reason?: { kind?: string; failure?: { message?: string; code?: string } }
}

interface LlmFacility {
  stream(options: {
    provider: string
    model: string
    system?: string
    messages: Array<{ role: 'user'; content: Array<{ type: 'text'; text: string }> }>
    temperature?: number
    sessionId?: string
    signal?: AbortSignal
  }): AsyncIterable<LlmStreamChunkLike>
}

interface AgentDefaultModelFacility {
  currentSelection(): { provider: string; model: string }
}

export function apply(ctx: {
  webServer: { register(route: unknown): () => void; getOrigin?(): string }
  storageDomain: DomainFacility
  tools?: ToolFacility
  agentPresets?: PresetFacility
  llm?: LlmFacility
  agentDefaultModel?: AgentDefaultModelFacility
  subprocess?: {
    resolveExecutable(command: string): Promise<string>
    spawn(spec: unknown): unknown
  }
  credentials?: {
    resolve(ref: string): Promise<{ value: string; source?: string } | undefined>
    describe(ref: string): Promise<{ configured: boolean; masked?: string | null }>
    set(ref: string, value: string): Promise<void>
    unset(ref: string): Promise<void>
  }
  workspaceRegistry?: {
    get?(id: string): { id: string; title: string; path: string } | undefined | Promise<{ id: string; title: string; path: string } | undefined>
    resolveByPath(path: string): Promise<{ id: string; title: string } | undefined>
  }
  effect(fn: () => void | (() => void)): void
}): void {
  const token = randomBytes(24).toString('hex')
  let domain: Domain | null = null
  let consistencyTimer: ReturnType<typeof setInterval> | null = null
  let schedulerInfo: () => { scheduledTimers: number } = () => ({ scheduledTimers: 0 })
  let openError: Error | null = null
  let disposeTools: (() => void) | null = null

  const origin = (): string | null => {
    try {
      const value = ctx.webServer.getOrigin?.()
      return typeof value === 'string' && value.length > 0 ? value.replace(/\/+$/, '') : null
    } catch {
      return null
    }
  }

  /**
   * qa_* 工具的工作区归属：AI 会话由测试工作区拉起，SessionHeader.cwd 即工作区目录。
   * 用 DSH 工作区登记反查 id，再按页面同一套 x-qa-workspace 头透传给本机 API。
   */
  const resolveToolWorkspace = async (exec: unknown): Promise<{ id: string; title?: string } | null> => {
    try {
      const header = (exec as { agent?: { session?: { header?: { cwd?: unknown; workspaceId?: unknown } } } } | undefined)?.agent
        ?.session?.header
      // 优先使用会话显式携带的工作区标识；旧会话可能只有 cwd，再按目录反查注册表。
      if (typeof header?.workspaceId === 'string' && header.workspaceId.trim() && ctx.workspaceRegistry?.get) {
        const direct = await ctx.workspaceRegistry.get(header.workspaceId)
        if (direct?.id) return { id: String(direct.id), ...(direct.title ? { title: direct.title } : {}) }
      }
      const cwd = header?.cwd
      if (typeof cwd !== 'string' || cwd.trim().length === 0) return null
      const workspace = await ctx.workspaceRegistry?.resolveByPath(cwd)
      if (!workspace?.id) return null
      return {
        id: String(workspace.id),
        ...(typeof workspace.title === 'string' && workspace.title.length > 0 ? { title: workspace.title } : {}),
      }
    } catch {
      return null
    }
  }

  /** 环境密钥：明文不进存储域，只存 DSH credentials 引用（F10）。 */
  const MAX_ACTIVE_RUNS = 3
  const credentialName = (environmentId: string, key: string): string =>
    credentialRef(CREDENTIAL_PREFIX, environmentId, key)

  const describeEnvironment = async (env: Environment): Promise<Environment> => {
    if (!env.variables.some((item) => item.secret)) return env
    const variables: Environment['variables'] = []
    for (const item of env.variables) {
      if (!item.secret) {
        variables.push(item)
        continue
      }
      // 只回传「是否已配置」这一个事实，绝不透出凭据内容（含 DSH 返回的 masked 前缀）。
      let configured = false
      try {
        const info = await ctx.credentials?.describe(credentialName(env.id, item.key))
        configured = Boolean(info?.configured)
      } catch {
        configured = false
      }
      variables.push({ ...item, value: '', ...(configured ? { masked: '已配置' } : {}) } as Environment['variables'][number])
    }
    return { ...env, variables }
  }

  const resolveEnvironment = async (env: Environment): Promise<Environment> => {
    if (!env.variables.some((item) => item.secret)) return env
    if (!ctx.credentials) throw new HttpError(503, '当前宿主未提供 credentials 服务，无法解析环境密钥')
    const variables: Environment['variables'] = []
    for (const item of env.variables) {
      if (!item.secret) {
        variables.push(item)
        continue
      }
      const resolved = await ctx.credentials.resolve(credentialName(env.id, item.key))
      if (!resolved || !resolved.value) {
        throw new HttpError(422, `环境变量 ${item.key} 的密钥未配置（环境 ${env.id}）`)
      }
      variables.push({ ...item, value: resolved.value })
    }
    return { ...env, variables }
  }

  // 敏感头、口令、JWT 与环境变量密钥统一由 ./redact.ts 脱敏。

  const presetState: { state: 'pending' | 'ok' | 'error' | 'skipped'; error: string | null } = {
    state: 'pending',
    error: null,
  }
  const toolNames: string[] = []
  let toolError: string | null = null

  const formatLlmFailure = (rawMessage: string): string => {
    const raw = rawMessage.trim()
    const lower = raw.toLowerCase()
    if (lower.includes('missingsessionid') || lower.includes('x-opencode-session')) {
      return '模型服务缺少有效会话上下文，请在宿主设置中检查模型供应商配置或切换默认模型后重试'
    }
    if (lower.includes('401') || lower.includes('403') || lower.includes('unauthorized') || lower.includes('invalid api key') || lower.includes('authentication')) {
      return '模型供应商鉴权失败，请在宿主设置中检查 API 密钥或账号登录状态'
    }
    if (lower.includes('429') || lower.includes('rate limit') || lower.includes('quota') || lower.includes('too many requests')) {
      return '模型调用频率或额度受限，请稍后重试或切换默认模型'
    }
    if (lower.includes('timeout') || lower.includes('aborted') || lower.includes('etimedout')) {
      return '模型响应超时，请稍后重试或更换响应更快的默认模型'
    }
    if (lower.includes('fetch failed') || lower.includes('econnrefused') || lower.includes('enotfound') || lower.includes('network')) {
      return '无法连接到模型服务，请检查网络连接与供应商地址配置'
    }
    if (lower.includes('500') || lower.includes('502') || lower.includes('503') || lower.includes('504') || lower.includes('overloaded')) {
      return '模型服务暂时不可用，请稍后重试或切换默认模型'
    }
    return '模型调用失败，请稍后重试或在宿主设置中切换默认模型'
  }

  /** 调用默认模型并解析 JSON：解析失败自动重试一次（追加更严格的「只输出 JSON」提示），最终错误用中文，不暴露底层英文校验信息。 */
  const callModelForJson = async <T>(options: {
    selection: { provider: string; model: string }
    system: string
    prompt: string
    temperature: number
    schema: { safeParse: (input: unknown) => { success: true; data: T } | { success: false } }
    label: string
  }): Promise<T> => {
    if (!ctx.llm) throw new HttpError(503, '当前宿主未提供 llm 服务，无法执行 AI 分析')
    const sessionId = `qa-${randomUUID()}`
    for (let attempt = 1; attempt <= 2; attempt += 1) {
      const prompt =
        attempt === 1
          ? options.prompt
          : `${options.prompt}\n\n重要：上一次输出没有解析成目标 JSON。请严格只输出一个 JSON 对象：不要 Markdown 代码围栏，不要任何解释文字，不要省略引号。`
      let text = ''
      let finish: LlmStreamChunkLike['reason'] | null = null
      try {
        const stream = ctx.llm.stream({
          provider: options.selection.provider,
          model: options.selection.model,
          system: options.system,
          messages: [{ role: 'user', content: [{ type: 'text', text: prompt }] }],
          temperature: options.temperature,
          sessionId,
        })
        for await (const chunk of stream) {
          if (chunk.type === 'text-delta' && typeof chunk.text === 'string') text += chunk.text
          if (chunk.type === 'finish') finish = chunk.reason ?? null
        }
      } catch (error) {
        const raw = error instanceof Error ? error.message : String(error)
        console.warn('[dsh-testpilot] llm stream error:', raw)
        throw new HttpError(502, formatLlmFailure(raw))
      }
      if (!finish || (finish.kind !== 'stop' && finish.kind !== 'tool-calls')) {
        const raw = finish?.failure?.message ?? finish?.kind ?? '未收到完成事件'
        console.warn('[dsh-testpilot] llm finish failure:', raw)
        throw new HttpError(502, formatLlmFailure(raw))
      }
      const parsed = options.schema.safeParse(extractJsonObject(text))
      if (parsed.success) return parsed.data
    }
    throw new HttpError(502, `模型输出无法解析为${options.label} JSON：已自动重试一次仍未得到合法结果，请稍后重试；若持续失败可更换默认模型。`)
  }

  /** 用当前默认模型做一次失败归因；只读执行证据，不修改运行记录。 */
  const analyzeRun = async (run: Run): Promise<RunAnalysis> => {
    if (!ctx.llm || !ctx.agentDefaultModel) {
      throw new HttpError(503, '当前宿主未提供 llm/agentDefaultModel 服务，无法执行失败归因')
    }
    if (!domain) throw new HttpError(503, '测试资产存储尚未就绪，请稍后重试')
    const selection = ctx.agentDefaultModel.currentSelection()
    if (!selection?.provider || !selection?.model) {
      throw new HttpError(503, '未配置默认模型，请先在 DSH 设置中选择模型后再试')
    }
    const scoped = createScopedDomain(domain, run.projectId || DEFAULT_PROJECT_ID)
    const iface = run.interfaceId ? await scoped.table<Interface>('interfaces').get(run.interfaceId) : null
    const env = run.environmentId ? await scoped.table<Environment>('environments').get(run.environmentId) : null
    const evidence = {
      runId: run.id,
      kind: run.kind,
      status: run.status,
      error: run.error,
      interface: iface ? { id: iface.id, name: iface.name, method: iface.method, path: iface.path } : null,
      environment: env ? { id: env.id, name: env.name, baseUrl: env.baseUrl } : null,
      request: run.request,
      response: run.response,
      failingAssertions: failingAssertionEvidence(run),
      steps: run.steps.map((step) => ({
        nodeId: step.nodeId,
        name: step.name,
        kind: step.kind,
        status: step.status,
        statusCode: step.statusCode,
        ms: step.ms,
        error: step.error,
        extracted: step.extracted,
      })),
      extracted: run.extracted,
    }
    const system =
      '你是一名资深软件测试工程师，负责根据真实执行证据做失败归因。只输出一个 JSON 对象，不要 Markdown 代码围栏、不要额外解释；不要臆测证据里不存在的接口、字段或数据。'
    const prompt = [
      `请分析下面这次测试运行为什么失败，并给出可执行的排查建议。`,
      `要求：`,
      `1. cause：失败三因归类，只能是 "case"（用例/断言本身写错）、"env"（环境、数据、网络、配置问题）、"product"（被测系统缺陷）；`,
      `2. summary：一句话概括失败现象；`,
      `3. rootCause：最可能的根因，必须引用证据，无法确定时明确写「证据不足」；`,
      `4. evidence：逐条引用关键证据（请求、响应、断言差异、步骤状态），不要编造；`,
      `5. suggestions：1-4 条下一步动作，不得建议降低或删除断言；`,
      `6. 只输出 JSON：{"cause":"case|env|product","summary":"...","rootCause":"...","evidence":["..."],"suggestions":["..."]}`,
      ``,
      `执行证据：`,
      JSON.stringify(evidence, null, 2),
    ].join('\n')

    const data = await callModelForJson({
      selection: { provider: selection.provider, model: selection.model },
      system,
      prompt,
      temperature: 0,
      schema: runAnalysisSchema.omit({ model: true, at: true }),
      label: '归因',
    })
    return { ...data, model: `${selection.provider}/${selection.model}`, at: nowIso() }
  }

  /** #102：解析本次生成要应用的团队用例规范（显式优先，其次当前工作区已确认的最新版本）。 */
  const resolveTeamCaseSpec = async (
    workspaceId: string,
    requestedId?: string,
  ): Promise<{ spec: CaseSpec; from: 'requested' | 'latest' } | null> => {
    if (!domain) return null
    const scoped = createScopedDomain(domain, workspaceId)
    const specTable = scoped.table<CaseSpec>('casespecs')
    if (requestedId) {
      const found = await specTable.get(requestedId)
      if (!found || found.projectId !== workspaceId) throw new HttpError(422, `用例规范 ${requestedId} 不存在`)
      if (found.status !== 'confirmed') throw new HttpError(422, `用例规范 ${requestedId} 尚未确认，不能用于生成`)
      return { spec: found, from: 'requested' }
    }
    const all = await collect(specTable)
    const latest = all.filter((item) => item.status === 'confirmed').sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))[0]
    return latest ? { spec: latest, from: 'latest' } : null
  }

  /** #112：确定性推导团队规范实际覆盖的字段键（rule 或 sample 非空即视为覆盖），其余字段按内置规范兜底。 */
  const coveredCaseSpecFields = (spec: CaseSpec | null | undefined): Array<(typeof CASE_SPEC_FIELD_KEYS)[number]> => {
    if (!spec) return []
    return CASE_SPEC_FIELD_KEYS.filter((key) => {
      const field = spec.fields?.[key]
      return Boolean(field && ((field.rule ?? '').trim() !== '' || (field.sample ?? '').trim() !== ''))
    })
  }

  const CASE_SPEC_FIELD_LABELS_LOCAL: Record<string, string> = {
    title: '标题',
    precondition: '前置条件',
    steps: '操作步骤',
    expected: '预期结果',
    priority: '优先级',
    tags: '标签',
    module: '模块归属',
    dataSetup: '数据构造',
    cleanup: '清理步骤',
    forbidden: '禁止模式',
  }

  const caseSpecPromptLines = (spec: CaseSpec): string[] => {
    const lines = [
      `团队用例规范：${spec.id}（v${spec.version}）${spec.title}`,
      '字段级优先级：团队规范已覆盖的字段必须按团队要求书写；团队规范未覆盖的字段回退内置规范，不做整体替换。',
    ]
    for (const key of CASE_SPEC_FIELD_KEYS) {
      const field = spec.fields[key]
      if (!field || (!field.rule && !field.sample)) continue
      const parts = [field.rule, field.sample ? `示例：${field.sample}` : ''].filter(Boolean)
      lines.push(`- ${CASE_SPEC_FIELD_LABELS_LOCAL[key]}：${parts.join('；')}${field.required ? '（必填）' : ''}`)
    }
    return lines
  }

  /** 根据接口定义用当前默认模型生成测试用例草稿（只写 draft，人工确认后生效，ADR-0023）。 */
  const generateCasesForInterface = async (
    iface: Interface,
    input: { count?: number; focus?: string; caseSpecId?: string },
    workspaceId: string = DEFAULT_PROJECT_ID,
  ): Promise<{ created: TestCase[]; model: string; notes: string | null }> => {
    if (!ctx.llm || !ctx.agentDefaultModel) {
      throw new HttpError(503, '当前宿主未提供 llm/agentDefaultModel 服务，无法生成测试用例')
    }
    const teamSpec = await resolveTeamCaseSpec(workspaceId, input.caseSpecId)
    if (!domain) throw new HttpError(503, '测试资产存储尚未就绪，请稍后重试')
    const scoped = createScopedDomain(domain, workspaceId)
    const caseTable = scoped.table<TestCase>('cases')
    const selection = ctx.agentDefaultModel.currentSelection()
    if (!selection?.provider || !selection?.model) {
      throw new HttpError(503, '未配置默认模型，请先在 DSH 设置中选择模型后再试')
    }
    const count = input.count ?? 3
    const definition = {
      id: iface.id,
      name: iface.name,
      method: iface.method,
      path: iface.path,
      module: iface.module || null,
      summary: iface.summary || null,
      headers: iface.headers,
      params: iface.params,
      responseFields: iface.responseFields,
      existingAssertions: iface.assertions,
    }
    const system =
      '你是一名资深软件测试工程师，负责根据接口定义生成测试用例草稿。只输出一个 JSON 对象，不要 Markdown 代码围栏、不要额外解释；不要编造接口定义里不存在的路径、参数或字段。'
    const prompt = [
      `请为下面这个接口设计 ${count} 条高价值测试用例，覆盖正常、边界与异常场景。`,
      `要求：`,
      `1. 每条用例 title 用中文、以「验证」或「请求」开头，一语说明场景与预期；`,
      `2. priority 取 P0/P1/P2/P3；kind 取 api；`,
      `3. steps 为可执行步骤数组（每条一句话，含请求参数与预期结果），2-8 步；`,
      `4. 中文输出；不要重复覆盖同一场景；`,
      `5. 只输出 JSON：{"cases":[{"title":"...","priority":"P1","kind":"api","steps":["..."],"summary":"..."}],"notes":"可选说明"}`,
      input.focus ? `额外关注点：${input.focus}` : '',
      teamSpec ? `` : '',
      ...(teamSpec ? caseSpecPromptLines(teamSpec.spec) : ['团队用例规范：当前工作区未配置已确认的规范，按内置规范生成。']),
      ``,
      `接口定义：`,
      JSON.stringify(definition, null, 2),
    ]
      .filter((line) => line !== '')
      .join('\n')

    const data = await callModelForJson({
      selection: { provider: selection.provider, model: selection.model },
      system,
      prompt,
      temperature: 0.3,
      schema: generatedCasesSchema,
      label: '用例',
    })
    const created: TestCase[] = []
    for (const item of data.cases.slice(0, count)) {
      const at = nowIso()
      const id = await nextEntityId(domain, DEFAULT_PROJECT_ID, 'case')
      const testCase: TestCase = {
        id,
        projectId: workspaceId,
        testPointId: null,
        moduleId: null,
        interfaceId: iface.id,
        scenarioId: null,
        caseSpecId: teamSpec?.spec.id ?? null,
        caseSpecVersion: teamSpec?.spec.version ?? 0,
        caseSpecCoveredFields: coveredCaseSpecFields(teamSpec?.spec),
        title: item.title,
        kind: 'api',
        priority: item.priority ?? 'P2',
        steps: item.steps,
        status: 'draft',
        review: 'pending',
        createdAt: at,
        updatedAt: at,
        createdBy: 'ai',
      }
      await caseTable.put(id, testCase)
      created.push(testCase)
    }
    return { created, model: `${selection.provider}/${selection.model}`, notes: data.notes ?? null }
  }

  /** 根据节点流步骤用当前默认模型生成端到端用例草稿（只写 draft，回链 scenarioId，ADR-0023）。 */
  const generateCasesForScenario = async (
    scenario: Scenario,
    input: { count?: number; focus?: string; caseSpecId?: string },
    workspaceId: string = DEFAULT_PROJECT_ID,
  ): Promise<{ created: TestCase[]; model: string; notes: string | null }> => {
    if (!ctx.llm || !ctx.agentDefaultModel) {
      throw new HttpError(503, '当前宿主未提供 llm/agentDefaultModel 服务，无法生成测试用例')
    }
    if (!domain) throw new HttpError(503, '测试资产存储尚未就绪，请稍后重试')
    const teamSpec = await resolveTeamCaseSpec(workspaceId, input.caseSpecId)
    const scoped = createScopedDomain(domain, workspaceId)
    const interfaceTable = scoped.table<Interface>('interfaces')
    const caseTable = scoped.table<TestCase>('cases')
    const selection = ctx.agentDefaultModel.currentSelection()
    if (!selection?.provider || !selection?.model) {
      throw new HttpError(503, '未配置默认模型，请先在 DSH 设置中选择模型后再试')
    }
    const count = input.count ?? 3
    const evidenceSteps: Array<Record<string, unknown>> = []
    for (const step of scenario.steps) {
      const iface = step.interfaceId ? await Promise.resolve(interfaceTable.get(step.interfaceId)) : null
      evidenceSteps.push({
        nodeId: step.nodeId,
        name: step.name,
        kind: step.kind,
        waitMs: step.waitMs ?? null,
        interface: iface
          ? { id: iface.id, name: iface.name, method: iface.method, path: iface.path, module: iface.module || null, assertions: iface.assertions }
          : null,
        assertions: step.assertions ?? [],
        extracts: step.extracts ?? [],
      })
    }
    const definition = { id: scenario.id, name: scenario.name, description: scenario.description || null, steps: evidenceSteps }
    const system =
      '你是一名资深软件测试工程师，负责根据业务流程（节点流）生成端到端测试用例草稿。只输出一个 JSON 对象，不要 Markdown 代码围栏、不要额外解释；不要编造流程里不存在的接口、参数或字段。'
    const prompt = [
      `请为下面这个业务流程设计 ${count} 条端到端测试用例，覆盖主流程、失败中断与边界条件。`,
      `要求：`,
      `1. 每条用例 title 用中文、以「验证」或「流程」开头，说明流程目标与预期；`,
      `2. priority 取 P0/P1/P2/P3；kind 取 api；`,
      `3. steps 为可执行步骤数组（按节点顺序，每条一句话，含请求与预期结果），2-10 步；`,
      `4. 中文输出；用例之间不要重复同一流程；`,
      `5. 只输出 JSON：{"cases":[{"title":"...","priority":"P1","kind":"api","steps":["..."],"summary":"..."}],"notes":"可选说明"}`,
      input.focus ? `额外关注点：${input.focus}` : '',
      ``,
      `业务流程定义：`,
      JSON.stringify(definition, null, 2),
    ]
      .filter((line) => line !== '')
      .join('\n')

    const data = await callModelForJson({
      selection: { provider: selection.provider, model: selection.model },
      system,
      prompt,
      temperature: 0.3,
      schema: generatedCasesSchema,
      label: '用例',
    })
    const created: TestCase[] = []
    for (const item of data.cases.slice(0, count)) {
      const at = nowIso()
      const id = await nextEntityId(domain, DEFAULT_PROJECT_ID, 'case')
      const testCase: TestCase = {
        id,
        projectId: workspaceId,
        testPointId: null,
        moduleId: null,
        interfaceId: null,
        scenarioId: scenario.id,
        caseSpecId: teamSpec?.spec.id ?? null,
        caseSpecVersion: teamSpec?.spec.version ?? 0,
        caseSpecCoveredFields: coveredCaseSpecFields(teamSpec?.spec),
        title: item.title,
        kind: 'api',
        priority: item.priority ?? 'P2',
        steps: item.steps,
        status: 'draft',
        review: 'pending',
        createdAt: at,
        updatedAt: at,
        createdBy: 'ai',
      }
      await caseTable.put(id, testCase)
      created.push(testCase)
    }
    return { created, model: `${selection.provider}/${selection.model}`, notes: data.notes ?? null }
  }

  /** 合并节点流绑定的测试夹具步骤：前置步骤在前（P1…），后置清理步骤返回于 teardownSteps（T1…，在 finally 中执行）。 */
  const scenarioWithFixture = async (
    scenario: Scenario,
    workspaceId: string = scenario.projectId || DEFAULT_PROJECT_ID,
  ): Promise<{ scenario: Scenario; teardownSteps: ScenarioStep[] }> => {
    if (!scenario.fixtureId || !domain) return { scenario, teardownSteps: [] }
    const fixture = (await createScopedDomain(domain, workspaceId).table<Fixture>('fixtures').get(scenario.fixtureId)) ?? null
    if (!fixture) return { scenario, teardownSteps: [] }
    const fixtureSteps: ScenarioStep[] = fixture.steps.map((step, index) => ({
      ...step,
      nodeId: `P${index + 1}`,
      name: step.name.startsWith('夹具') ? step.name : `夹具·${step.name}`,
    }))
    const teardownSteps: ScenarioStep[] = (fixture.afterSteps ?? []).map((step, index) => ({
      ...step,
      nodeId: `T${index + 1}`,
      name: step.name.startsWith('清理') ? step.name : `清理·${step.name}`,
    }))
    return {
      scenario: fixtureSteps.length > 0 ? { ...scenario, steps: [...fixtureSteps, ...scenario.steps] } : scenario,
      teardownSteps,
    }
  }

  /** 同步执行一条节点流并落 Run 记录（场景执行与「生成并运行」共用，统一脱敏）。 */
  const executeScenarioAndRecord = async (
    scenario: Scenario,
    env: Environment,
    input: { variables?: Record<string, string>; timeoutMs?: number; stopAfterStep?: number; dataRow?: { name: string; index: number } },
    workspaceId: string = DEFAULT_PROJECT_ID,
  ): Promise<{ run: Run; result: Awaited<ReturnType<typeof executeScenario>> }> => {
    if (!domain) throw new HttpError(503, '测试资产存储尚未就绪，请稍后重试')
    const scoped = createScopedDomain(domain, workspaceId)
    const interfaceTable = scoped.table<Interface>('interfaces')
    const runTable = scoped.table<Run>('runs')
    const envSecrets = env.variables.filter((item) => item.secret).map((item) => item.value)
    const startedAt = nowIso()
    const { scenario: effective, teardownSteps } = await scenarioWithFixture(scenario, workspaceId)
    const prefixCount = effective.steps.length - scenario.steps.length
    const adjustedStopAfter =
      typeof input.stopAfterStep === 'number' ? input.stopAfterStep + prefixCount : undefined
    const outcome = await executeScenario({
      scenario: effective,
      environment: env,
      lookupInterface: (key) => Promise.resolve(interfaceTable.get(key)).then((v) => v ?? null),
      variables: input.variables,
      timeoutMs: input.timeoutMs,
      teardownSteps,
      stopAfterStep: adjustedStopAfter,
    })
    const finishedAt = nowIso()
    const runId = await nextEntityId(domain, DEFAULT_PROJECT_ID, 'run')
    const artifactRoot = await resolveArtifactPaths(workspaceId)
      .then((paths) => paths.root)
      .catch(() => artifactsRoot())
    const run: Run = {
      id: runId,
      projectId: workspaceId,
      kind: 'scenario',
      artifactsDir: artifactRoot,
      interfaceId: null,
      environmentId: env.id,
      dataRow: input.dataRow ?? null,
      request: { method: 'GET', url: `scenario://${scenario.id}`, headers: {}, body: null },
      response: null,
      assertions: [],
      extracted: redactExtracted(outcome.extracted, envSecrets),
      steps: redactRunSteps(outcome.steps, envSecrets),
      artifacts: [],
      defectId: null,
      analysis: null,
      status: outcome.status,
      error: redactText(outcome.error, envSecrets),
      startedAt,
      finishedAt,
      createdAt: startedAt,
      updatedAt: finishedAt,
      createdBy: 'human',
    }
    await runTable.put(runId, run)
    try {
      await writeRunLog(artifactRoot, runId, run)
    } catch {
      /* 产物目录不可写时保持运行结果可用 */
    }
    return {
      run,
      result: {
        ...outcome,
        steps: run.steps,
        extracted: run.extracted,
        error: run.error,
      },
    }
  }

  /** 写一条审计日志（只读展示用；写失败不影响主流程）。 */
  const writeAudit = async (action: string, target: string, detail = ''): Promise<void> => {
    if (!domain) return
    try {
      const at = nowIso()
      const id = `AUD-${Date.now()}-${randomBytes(3).toString('hex')}`
      await domain.table<AuditLogRecord>('auditlogs').put(id, { id, at, action, target, detail })
    } catch {
      // 审计是旁路，失败不阻断业务动作。
    }
  }

  const tableOf = <T>(tableName: string): KvTable<T> => {
    if (!domain) throw new HttpError(503, '测试资产存储尚未就绪')
    return domain.table<T>(tableName)
  }

  interface ConsistencyReport {
    at: string
    trigger: 'startup' | 'scheduled' | 'manual'
    cleanedMappings: number
    prunedSuiteRefs: number
    updatedSuites: number
    disabledPlans: number
    checkedSuites: number
    checkedPlans: number
  }

  let lastConsistencyReport: ConsistencyReport | null = null

  /**
   * 一致性巡检：清理悬空依赖映射，并修剪套件/计划中指向已删除资产的引用。
   * 手动触发与启动/每 6 小时定时执行共用同一实现。
   */
  const runConsistencyAudit = async (trigger: ConsistencyReport['trigger']): Promise<ConsistencyReport> => {
    const at = nowIso()
    const report: ConsistencyReport = {
      at,
      trigger,
      cleanedMappings: 0,
      prunedSuiteRefs: 0,
      updatedSuites: 0,
      disabledPlans: 0,
      checkedSuites: 0,
      checkedPlans: 0,
    }
    const interfaces = tableOf<Interface>('interfaces')
    const mappingTable = tableOf<DependencyMappingRecord>('dependencymaps')
    for (const mapping of await collect(mappingTable)) {
      const [source, target] = await Promise.all([interfaces.get(mapping.sourceInterfaceId), interfaces.get(mapping.targetInterfaceId)])
      if (!source || !target) {
        await mappingTable.delete?.(mapping.id)
        report.cleanedMappings += 1
      }
    }

    const [scenarioIds, webScriptIds, appScriptIds, suiteIds, environmentIds] = await Promise.all([
      collect(tableOf<Scenario>('scenarios')).then((rows) => new Set(rows.map((item) => item.id))),
      collect(tableOf<WebScript>('webscripts')).then((rows) => new Set(rows.map((item) => item.id))),
      collect(tableOf<AppScript>('appscripts')).then((rows) => new Set(rows.map((item) => item.id))),
      collect(tableOf<Suite>('suites')).then((rows) => new Set(rows.map((item) => item.id))),
      collect(tableOf<Environment>('environments')).then((rows) => new Set(rows.map((item) => item.id))),
    ])

    const suites = tableOf<Suite>('suites')
    for (const suite of await collect(suites)) {
      report.checkedSuites += 1
      const nextScenarioIds = suite.scenarioIds.filter((id) => scenarioIds.has(id))
      const nextWebScriptIds = suite.webScriptIds.filter((id) => webScriptIds.has(id))
      const nextAppScriptIds = suite.appScriptIds.filter((id) => appScriptIds.has(id))
      const pruned = suite.scenarioIds.length + suite.webScriptIds.length + suite.appScriptIds.length - nextScenarioIds.length - nextWebScriptIds.length - nextAppScriptIds.length
      if (pruned > 0) {
        report.prunedSuiteRefs += pruned
        report.updatedSuites += 1
        await suites.put(suite.id, {
          ...suite,
          scenarioIds: nextScenarioIds,
          webScriptIds: nextWebScriptIds,
          appScriptIds: nextAppScriptIds,
          updatedAt: at,
        })
      }
    }

    const plans = tableOf<Plan>('plans')
    for (const plan of await collect(plans)) {
      report.checkedPlans += 1
      const missingSuite = Boolean(plan.suiteId && !suiteIds.has(plan.suiteId))
      const missingEnvironment = Boolean(plan.environmentId && !environmentIds.has(plan.environmentId))
      if (!missingSuite && !missingEnvironment) continue
      report.disabledPlans += 1
      await plans.put(plan.id, {
        ...plan,
        suiteId: missingSuite ? null : plan.suiteId,
        environmentId: missingEnvironment ? null : plan.environmentId,
        enabled: false,
        lastError: missingSuite
          ? `关联套件不存在：${plan.suiteId}`
          : `关联测试环境不存在：${plan.environmentId}`,
        updatedAt: at,
      })
    }

    lastConsistencyReport = report
    return report
  }

  /**
   * #113 变量注入与请求校验：压测场景的 URL、请求头与请求体支持 {{变量}}，
   * 变量值来自场景绑定的测试环境（密钥由 DSH credentials 在运行时解析，不落库）。
   */
  const PERF_HEADER_NAME_RE = /^[!#$%&'*+.^_`|~0-9A-Za-z-]+$/
  const PERF_PLACEHOLDER_RE = /\{\{\s*([A-Za-z_][A-Za-z0-9_]{0,40})\s*\}\}/

  /** 用环境变量替换 {{name}}；未定义的占位符原样保留（可能由压测数据集在引擎层替换）。 */
  const applyEnvironmentVariables = (template: string, variables: Record<string, string>): string =>
    template.replace(/\{\{\s*([A-Za-z_][A-Za-z0-9_]{0,40})\s*\}\}/g, (raw, name: string) => (variables[name] === undefined ? raw : variables[name]))

  /** 收集文本里仍未解析的占位符名称（去重，保持出现顺序）。 */
  const collectUnresolvedPlaceholders = (texts: string[]): string[] => {
    const names = new Set<string>()
    for (const text of texts) {
      for (const match of text.matchAll(/\{\{\s*([A-Za-z_][A-Za-z0-9_]{0,40})\s*\}\}/g)) names.add(match[1] as string)
    }
    return [...names]
  }

  /** 校验请求头（#113）：数量/名称/长度/换行；敏感头默认要求引用变量占位符，避免明文保存。 */
  const validatePerfHeaders = (
    headers: Record<string, string>,
    options: { requirePlaceholderForSensitive?: boolean } = {},
  ): void => {
    const entries = Object.entries(headers)
    if (entries.length > 30) throw new HttpError(422, '自定义请求头最多 30 个')
    for (const [name, value] of entries) {
      const key = name.trim()
      if (!key) throw new HttpError(422, '请求头名称不能为空')
      if (key.length > 100) throw new HttpError(422, '请求头名称不能超过 100 个字符')
      if (!PERF_HEADER_NAME_RE.test(key)) throw new HttpError(422, `请求头名称不合法：${key}`)
      if (value.length > 2000) throw new HttpError(422, `请求头 ${key} 的值不能超过 2000 个字符`)
      if (/[\r\n]/.test(value)) throw new HttpError(422, `请求头 ${key} 的值不能包含换行符`)
      if (options.requirePlaceholderForSensitive !== false && SENSITIVE_HEADERS.has(key.toLowerCase()) && !PERF_PLACEHOLDER_RE.test(value)) {
        throw new HttpError(422, `敏感请求头 ${key} 需用变量占位符（如 {{token}}）引用环境变量，避免明文保存`)
      }
    }
  }

  /** 校验请求体（#113）：GET/HEAD 不允许带体；声明 JSON 时体必须是合法 JSON（占位符按 null 预校验）。 */
  const validatePerfBody = (httpMethod: string, body: string | null, headers: Record<string, string>): void => {
    if (!body || body.trim() === '') return
    if (httpMethod === 'GET' || httpMethod === 'HEAD') throw new HttpError(422, `${httpMethod} 请求不能携带请求体`)
    if (body.length > 200_000) throw new HttpError(422, '请求体不能超过 200000 个字符')
    const contentType = (Object.entries(headers).find(([key]) => key.toLowerCase() === 'content-type')?.[1] ?? '').toLowerCase()
    if (!contentType.includes('json')) return
    try {
      JSON.parse(body.replace(/\{\{\s*[A-Za-z_][A-Za-z0-9_]{0,40}\s*\}\}/g, 'null'))
    } catch {
      throw new HttpError(422, '请求体不是合法 JSON')
    }
  }

  /** 场景绑定的变量注入环境必须存在（#113）。 */
  const assertPerfEnvironment = async (environmentId: string | null | undefined): Promise<void> => {
    if (!environmentId) return
    const env = (await tableOf<Environment>('environments').get(environmentId)) ?? null
    if (!env) throw new HttpError(422, `变量注入环境不存在：${environmentId}`)
  }

  /**
   * 执行一个压测场景并落 RUN 记录（v1.13 抽出）：手动压测路由与压测计划调度共用同一实现。
   * 场景绑定数据集时按行轮换替换 {{变量}}；每一行拼出的 URL 都会先做回环/白名单校验。
   */
  const runPerfScenarioShared = async (
    scenario: PerfScenario,
    workspaceId: string = DEFAULT_PROJECT_ID,
    signal?: AbortSignal,
  ): Promise<{ run: Run; result: PerfResult }> => {
    if (!domain) throw new HttpError(503, '测试资产存储尚未就绪')
    const scoped = createScopedDomain(domain, workspaceId)
    let rows: Array<Record<string, string>> = []
    if (scenario.datasetId) {
      const dataset = (await scoped.table<PerfDataset>('perfdatasets').get(scenario.datasetId)) ?? null
      if (!dataset) throw new HttpError(404, `压测数据集不存在：${scenario.datasetId}`)
      rows = dataset.rows
    }
    const secrets: string[] = []
    let variables: Record<string, string> = {}
    if (scenario.environmentId) {
      const stored = (await scoped.table<Environment>('environments').get(scenario.environmentId)) ?? null
      if (!stored) throw new HttpError(404, `压测场景绑定的环境不存在：${scenario.environmentId}`)
      const env = await resolveEnvironment(stored)
      variables = Object.fromEntries(env.variables.map((item) => [item.key, item.value]))
      for (const item of env.variables) if (item.secret && item.value) secrets.push(item.value)
    }
    const url = applyEnvironmentVariables(scenario.url, variables)
    const headers: Record<string, string> = {}
    for (const [key, value] of Object.entries(scenario.headers)) headers[key] = applyEnvironmentVariables(value, variables)
    const body = scenario.body ? applyEnvironmentVariables(scenario.body, variables) : null
    validatePerfHeaders(headers, { requirePlaceholderForSensitive: false })
    validatePerfBody(scenario.method, body, headers)
    if (rows.length === 0) {
      const unresolved = collectUnresolvedPlaceholders([url, ...Object.values(headers), body ?? ''])
      if (unresolved.length > 0) {
        throw new HttpError(422, `变量未解析：${unresolved.join('、')}；请为场景绑定环境并补充变量，或绑定压测数据集提供取值`)
      }
    }
    const startedAt = nowIso()
    let outcome: { perf: PerfResult; canceled?: boolean }
    try {
      outcome = await runPerf(
        {
          method: scenario.method,
          url,
          headers,
          body,
          vus: scenario.vus,
          durationSec: scenario.durationSec,
          rows,
        },
        signal,
      )
    } catch (error) {
      throw new HttpError(422, error instanceof Error ? error.message : '压测执行失败')
    }
    const perf: PerfResult = { ...outcome.perf, injectedHeaders: Object.keys(headers) }
    const redactedPerfErrors: Record<string, number> = {}
    for (const [key, count] of Object.entries(perf.errors)) redactedPerfErrors[redactText(key, secrets) ?? key] = count
    perf.errors = redactedPerfErrors
    const finishedAt = nowIso()
    const runId = await nextEntityId(domain, DEFAULT_PROJECT_ID, 'run')
    const artifactRoot = await resolveArtifactPaths(workspaceId)
      .then((paths) => paths.root)
      .catch(() => artifactsRoot())
    const slaViolations: string[] = []
    if (scenario.sla?.maxP95Ms !== undefined && perf.p95Ms > scenario.sla.maxP95Ms) {
      slaViolations.push(`P95 延迟 ${perf.p95Ms}ms 超过 SLA 上限 ${scenario.sla.maxP95Ms}ms`)
    }
    if (scenario.sla?.maxErrorRate !== undefined && perf.errorRate > scenario.sla.maxErrorRate) {
      slaViolations.push(`错误率 ${(perf.errorRate * 100).toFixed(2)}% 超过 SLA 上限 ${(scenario.sla.maxErrorRate * 100).toFixed(2)}%`)
    }
    const status: Run['status'] = outcome.canceled
      ? 'canceled'
      : perf.total === 0
        ? 'error'
        : slaViolations.length > 0
          ? 'failed'
          : scenario.sla
            ? 'passed'
            : perf.failed === 0
              ? 'passed'
              : 'failed'
    const run: Run = {
      id: runId,
      projectId: workspaceId,
      kind: 'perf',
      artifactsDir: artifactRoot,
      interfaceId: null,
      environmentId: scenario.environmentId,
      dataRow: null,
      request: {
        method: scenario.method,
        url: redactText(url, secrets) ?? url,
        headers: redactHeaders(headers, secrets),
        body: redactText(body, secrets),
      },
      response: null,
      assertions: [],
      extracted: {},
      steps: [],
      artifacts: [],
      defectId: null,
      analysis: null,
      perf,
      status,
      error: outcome.canceled
        ? '压测已取消'
        : perf.total === 0
          ? '压测未发出任何请求'
          : slaViolations.length > 0
            ? slaViolations.join('；')
            : null,
      startedAt,
      finishedAt,
      createdAt: startedAt,
      updatedAt: finishedAt,
      createdBy: 'human',
    }
    await scoped.table<Run>('runs').put(runId, run)
    try {
      await writeRunLog(artifactRoot, runId, run)
    } catch {
      /* 产物目录不可写时保持运行结果可用 */
    }
    return { run, result: perf }
  }

  const runSuiteScenariosShared = async (
    scenarioIds: string[],
    environmentId: string,
    variables: Record<string, string> | undefined,
    timeoutMs: number | undefined,
    workspaceId: string,
  ): Promise<Array<{ scenarioId: string; runId: string; status: string }>> => {
    if (!environmentId) throw new HttpError(400, '执行套件需要提供环境 environmentId')
    const env = (await tableOf<Environment>('environments').get(environmentId)) ?? null
    if (!env) throw new HttpError(404, `测试环境不存在：${environmentId}`)
    const resolved = await resolveEnvironment(env)
    const results: Array<{ scenarioId: string; runId: string; status: string }> = []
    for (const scenarioId of scenarioIds) {
      const scenario = (await tableOf<Scenario>('scenarios').get(scenarioId)) ?? null
      if (!scenario) throw new HttpError(404, `节点流不存在：${scenarioId}`)
      const executed = await executeScenarioAndRecord(scenario, resolved, { variables, timeoutMs }, workspaceId)
      results.push({ scenarioId, runId: executed.run.id, status: executed.run.status })
    }
    return results
  }

  /** Web 脚本套件的执行入口：逐个调用本机 webscript execute 路由，保证与单品执行同一套证据链。 */
  const runSuiteWebScriptsShared = async (
    webScriptIds: string[],
    environmentId: string,
    variables: Record<string, string> | undefined,
    timeoutMs: number | undefined,
    workspaceId: string,
  ): Promise<Array<{ scriptId: string; runId: string; status: string }>> => {
    if (!environmentId) throw new HttpError(400, '执行 Web 套件需要提供环境 environmentId')
    const base = origin()
    if (!base) throw new HttpError(503, '宿主服务地址尚未就绪，稍后重试')
    const results: Array<{ scriptId: string; runId: string; status: string }> = []
    for (const scriptId of webScriptIds) {
      const response = await fetch(`${base}/qa/api/webscripts/${encodeURIComponent(scriptId)}/execute`, {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          'x-qa-token': token,
          // 套件批量执行同样按套件所属工作区透传，避免内部请求落回默认工作区导致 404。
          ...(workspaceId ? { 'x-qa-workspace': workspaceId } : {}),
        },
        body: JSON.stringify({ environmentId, variables, timeoutMs }),
      })
      const data = (await response.json().catch(() => ({}))) as { error?: string; run?: Run }
      if (!response.ok || !data.run) {
        throw new HttpError(response.status >= 400 ? response.status : 502, data.error ?? 'Web 用例执行失败')
      }
      results.push({ scriptId, runId: data.run.id, status: data.run.status })
    }
    return results
  }

    /* ---------------- 执行计划调度（v1.2.1）：进程内定时触发 ---------------- */

    const planTimers = new Map<string, ReturnType<typeof setTimeout>>()
    const MAX_PLAN_TIMER_DELAY = 24 * 60 * 60 * 1000

    const planScheduleError = (plan: Plan): string | null => {
      if (!plan.enabled) return null
      if (!plan.suiteId) return '尚未绑定测试套件'
      if (!plan.environmentId) return '尚未选择执行环境'
      try {
        cronNext(plan.cron)
        return null
      } catch (error) {
        return errorText(error)
      }
    }

    const planNextRunAt = (plan: Plan): Date | null => {
      if (!plan.enabled) return null
      if (planScheduleError(plan)) return null
      try {
        return cronNext(plan.cron)
      } catch {
        return null
      }
    }

    const clearPlanTimer = (planId: string): void => {
      const timer = planTimers.get(planId)
      if (timer) {
        clearTimeout(timer)
        planTimers.delete(planId)
      }
    }

    const schedulePlan = (plan: Plan): void => {
      clearPlanTimer(plan.id)
      const nextAt = planNextRunAt(plan)
      if (!nextAt) return
      const targetAtMs = nextAt.getTime()
      const delay = Math.max(1_000, Math.min(targetAtMs - Date.now(), MAX_PLAN_TIMER_DELAY))
      const timer = setTimeout(() => {
        void tickPlan(plan.id, targetAtMs)
      }, delay)
      timer.unref?.()
      planTimers.set(plan.id, timer)
    }

    const tickPlan = async (planId: string, targetAtMs: number): Promise<void> => {
      planTimers.delete(planId)
      const plan = (await tableOf<Plan>('plans').get(planId)) ?? null
      if (!plan || !plan.enabled) return
      const error = planScheduleError(plan)
      if (error) {
        await tableOf<Plan>('plans').put(planId, { ...plan, lastError: error, updatedAt: nowIso() })
        return
      }
      if (Date.now() + 2_000 < targetAtMs) {
        schedulePlan(plan)
        return
      }
      try {
        const suite = plan.suiteId ? (await tableOf<Suite>('suites').get(plan.suiteId)) ?? null : null
        if (!suite) throw new HttpError(422, `测试套件不存在：${plan.suiteId}？`)
        let lastRunId: string | null = null
        if (suite.kind === 'web') {
          if (suite.webScriptIds.length === 0) throw new HttpError(422, '绑定的测试套件还没有 Web 用例')
          if (!plan.environmentId) throw new HttpError(422, 'Web 套件计划需要绑定测试环境')
          const webResults = await runSuiteWebScriptsShared(suite.webScriptIds, plan.environmentId, undefined, undefined, suite.projectId)
          lastRunId = webResults.at(-1)?.runId ?? null
        } else {
          if (suite.scenarioIds.length === 0) throw new HttpError(422, '绑定的测试套件还没有节点流')
          const results = await runSuiteScenariosShared(suite.scenarioIds, plan.environmentId as string, undefined, undefined, suite.projectId)
          lastRunId = results.at(-1)?.runId ?? null
        }
        await tableOf<Plan>('plans').put(planId, {
          ...plan,
          lastRunId,
          lastRunAt: nowIso(),
          lastError: null,
          updatedAt: nowIso(),
        })
      } catch (tickError) {
        await tableOf<Plan>('plans').put(planId, {
          ...plan,
          lastRunAt: nowIso(),
          lastError: errorText(tickError),
          updatedAt: nowIso(),
        })
      }
      const fresh = (await tableOf<Plan>('plans').get(planId)) ?? null
      if (fresh) schedulePlan(fresh)
    }

    const startScheduler = async (): Promise<void> => {
      schedulerInfo = () => ({ scheduledTimers: planTimers.size + perfPlanTimers.size })
      if (!domain) return
      for (const plan of await collect(tableOf<Plan>('plans'))) {
        if (plan.enabled) schedulePlan(plan)
      }
      for (const plan of await collect(tableOf<PerfPlan>('perfplans'))) {
        if (plan.enabled) schedulePerfPlan(plan)
      }
    }

    /* ---------------- 压测计划调度（v1.13）：cron 到点执行压测场景 ---------------- */

    const perfPlanTimers = new Map<string, ReturnType<typeof setTimeout>>()

    const perfPlanScheduleError = (plan: PerfPlan): string | null => {
      if (!plan.enabled) return null
      if (!plan.scenarioId) return '尚未绑定压测场景'
      try {
        cronNext(plan.cron)
        return null
      } catch (error) {
        return errorText(error)
      }
    }

    const perfPlanNextRunAt = (plan: PerfPlan): Date | null => {
      if (!plan.enabled) return null
      if (perfPlanScheduleError(plan)) return null
      try {
        return cronNext(plan.cron)
      } catch {
        return null
      }
    }

    const clearPerfPlanTimer = (planId: string): void => {
      const timer = perfPlanTimers.get(planId)
      if (timer) {
        clearTimeout(timer)
        perfPlanTimers.delete(planId)
      }
    }

    const schedulePerfPlan = (plan: PerfPlan): void => {
      clearPerfPlanTimer(plan.id)
      const nextAt = perfPlanNextRunAt(plan)
      if (!nextAt) return
      const targetAtMs = nextAt.getTime()
      const delay = Math.max(1_000, Math.min(targetAtMs - Date.now(), MAX_PLAN_TIMER_DELAY))
      const timer = setTimeout(() => {
        void tickPerfPlan(plan.id, targetAtMs)
      }, delay)
      timer.unref?.()
      perfPlanTimers.set(plan.id, timer)
    }

    const tickPerfPlan = async (planId: string, targetAtMs: number): Promise<void> => {
      perfPlanTimers.delete(planId)
      const plan = (await tableOf<PerfPlan>('perfplans').get(planId)) ?? null
      if (!plan || !plan.enabled) return
      const error = perfPlanScheduleError(plan)
      if (error) {
        await tableOf<PerfPlan>('perfplans').put(planId, { ...plan, lastError: error, updatedAt: nowIso() })
        return
      }
      if (Date.now() + 2_000 < targetAtMs) {
        schedulePerfPlan(plan)
        return
      }
      try {
        const scenario = (await tableOf<PerfScenario>('perfscenarios').get(plan.scenarioId)) ?? null
        if (!scenario) throw new HttpError(422, `压测场景不存在：${plan.scenarioId}`)
        if (scenario.status === 'draft') throw new HttpError(422, `压测场景 ${scenario.id} 为草稿，确认后才能执行计划`)
        const executed = await runPerfScenarioShared(scenario, plan.projectId || DEFAULT_PROJECT_ID)
        await tableOf<PerfPlan>('perfplans').put(planId, {
          ...plan,
          lastRunId: executed.run.id,
          lastRunAt: nowIso(),
          lastError: null,
          updatedAt: nowIso(),
        })
      } catch (tickError) {
        await tableOf<PerfPlan>('perfplans').put(planId, {
          ...plan,
          lastRunAt: nowIso(),
          lastError: errorText(tickError),
          updatedAt: nowIso(),
        })
      }
      const fresh = (await tableOf<PerfPlan>('perfplans').get(planId)) ?? null
      if (fresh) schedulePerfPlan(fresh)
    }

  if (ctx.tools) {
    try {
      disposeTools = registerQaTools(ctx.tools, { token, getOrigin: origin, resolveWorkspace: resolveToolWorkspace })
      toolNames.push(...QA_TOOL_NAMES)
    } catch (error) {
      toolError = error instanceof Error ? error.message : String(error)
    }
  }

  /** 后台运行中的取消控制器：runId -> controller */
  const activeRuns = new Map<string, AbortController>()

  const ready = (async () => {
    try {
      domain = await ctx.storageDomain.open(domainSpec)
      await ensureDefaultProject(domain)
      await migrateRenamedData(domain, ctx.credentials)
      await startScheduler()
      void runConsistencyAudit('startup').catch(() => {})
      consistencyTimer = setInterval(() => {
        void runConsistencyAudit('scheduled').catch(() => {})
      }, 6 * 60 * 60 * 1000)
      consistencyTimer.unref?.()
    } catch (error) {
      openError = error instanceof Error ? error : new Error(String(error))
    }

    if (!ctx.agentPresets) {
      presetState.state = 'skipped'
      return
    }
    try {
      // 预设由本 bundle 的 cordis.patch.yml 声明，宿主只校验是否已进入注册表。
      // 声明可能在 testpilot 之后才完成挂载，因此短暂重试几次。
      let declared: { id: string; broken?: string } | undefined
      for (let attempt = 0; attempt < 20 && !declared; attempt += 1) {
        const roster = await ctx.agentPresets.list()
        declared = roster.find((item) => item.id === 'test-mode')
        if (!declared) await new Promise((resolve) => setTimeout(resolve, 100))
      }
      if (!declared) {
        presetState.state = 'error'
        presetState.error = '未找到 test-mode 预设声明，请重新安装或升级 dsh-testpilot bundle'
      } else if (declared.broken) {
        presetState.state = 'error'
        presetState.error = declared.broken
      } else {
        presetState.state = 'ok'
      }
    } catch (error) {
      presetState.state = 'error'
      presetState.error = error instanceof Error ? error.message : String(error)
    }
  })()

  ctx.effect(() => () => {
    for (const controller of activeRuns.values()) controller.abort()
    activeRuns.clear()
    for (const planId of [...planTimers.keys()]) clearPlanTimer(planId)
    for (const planId of [...perfPlanTimers.keys()]) clearPerfPlanTimer(planId)
    disposeTools?.()
    void domain?.close?.()
  })

  const readSourceConfig = async (): Promise<SourceConfig> => {
    if (!domain) return { sourceDir: '', sourceBaseline: '', sourceBaselineAt: '' }
    const row = await domain.table<SettingsRow>('settings').get(SOURCE_CONFIG_KEY)
    const parsed = sourceConfig.safeParse(row?.value ?? {})
    return parsed.success ? parsed.data : { sourceDir: '', sourceBaseline: '', sourceBaselineAt: '' }
  }

  const saveSourceConfig = async (next: SourceConfig): Promise<SourceConfig> => {
    if (!domain) throw new HttpError(503, '存储尚未就绪')
    await domain.table<SettingsRow>('settings').put(SOURCE_CONFIG_KEY, { key: SOURCE_CONFIG_KEY, value: next })
    return next
  }

  /* ---------- 运行产物根目录（#122） ---------- */

  /**
   * 产物根目录解析优先级：
   * 1. `QA_ARTIFACTS_DIR` 环境变量（运维级覆盖，最高优先）；
   * 2. 系统设置里的「运行产物根目录」；
   * 3. 当前测试工作区根目录下的 `artifacts/`；
   * 4. 无工作区路径时回退旧全局缓存目录，保证功能不中断。
   */
  const workspaceRootOf = async (workspaceId: string): Promise<string | null> => {
    const readPath = (value: object | null | undefined): string | null => {
      const path = (value as { path?: unknown } | null | undefined)?.path
      return typeof path === 'string' && path.trim().length > 0 ? resolve(path) : null
    }
    try {
      if (ctx.workspaceRegistry?.get) {
        const direct = readPath(await ctx.workspaceRegistry.get(workspaceId))
        if (direct) return direct
      }
      // 默认工作区（本插件仓库）在 DSH 注册表里可能没有直接别名，按插件仓库路径反查一次。
      if (workspaceId === DEFAULT_PROJECT_ID && ctx.workspaceRegistry?.resolveByPath) {
        const byPath = readPath(await ctx.workspaceRegistry.resolveByPath(repoDir()))
        if (byPath) return byPath
      }
      return null
    } catch {
      return null
    }
  }

  const readRunsConfig = async (): Promise<{ artifactsDir: string }> => {
    if (!domain) return { artifactsDir: '' }
    const row = await domain.table<SettingsRow>('settings').get(RUNS_CONFIG_KEY)
    const parsed = runsConfig.safeParse(row?.value ?? {})
    return parsed.success ? parsed.data : { artifactsDir: '' }
  }

  const saveRunsConfig = async (next: { artifactsDir: string }): Promise<{ artifactsDir: string }> => {
    if (!domain) throw new HttpError(503, '存储尚未就绪')
    await domain.table<SettingsRow>('settings').put(RUNS_CONFIG_KEY, { key: RUNS_CONFIG_KEY, value: next })
    return next
  }

  const resolveArtifactPaths = async (
    workspaceId: string,
  ): Promise<{
    root: string
    source: 'env' | 'setting' | 'workspace' | 'legacy'
    legacyRoot: string
    workspaceRoot: string | null
  }> => {
    const legacyRoot = legacyArtifactsRoot()
    const workspaceRoot = await workspaceRootOf(workspaceId)
    const envDir = process.env.QA_ARTIFACTS_DIR?.trim()
    if (envDir) return { root: resolve(envDir), source: 'env', legacyRoot, workspaceRoot }
    const config = await readRunsConfig()
    if (config.artifactsDir) {
      // 设置项存的是相对工作区根的路径（历史数据可能是绝对路径），两种都兼容（#122 返修）。
      const base = workspaceRoot ?? repoDir()
      const root = isAbsolute(config.artifactsDir) ? resolve(config.artifactsDir) : resolve(base, config.artifactsDir)
      return { root, source: 'setting', legacyRoot, workspaceRoot }
    }
    if (workspaceRoot) return { root: join(workspaceRoot, 'artifacts'), source: 'workspace', legacyRoot, workspaceRoot }
    return { root: legacyRoot, source: 'legacy', legacyRoot, workspaceRoot }
  }

  /** 找到最深的已存在祖先目录，用于在创建前做 realpath 比对。 */
  const nearestExistingAncestor = (target: string): string => {
    let probe = resolve(target)
    while (!existsSync(probe)) {
      const parent = dirname(probe)
      if (parent === probe) return probe
      probe = parent
    }
    return probe
  }

  const insideWorkspace = (target: string, realBase: string): boolean =>
    target === realBase || target.startsWith(realBase + sep)

  /**
   * 设置项校验（#122 返修）：产物根目录只允许落在当前测试工作区内。
   * - 相对路径按工作区根解析，绝对路径必须仍在工作区根之内；
   * - 创建前用已存在祖先的 realpath 比对，创建后再比对一次，挡住符号链接逃逸；
   * - 保存前做一次 mkdir + 写入探针，不可写直接拒绝（/etc 这类当场拦下）。
   * 成功时返回归一化的「工作区相对路径」，便于切换工作区后继续跟随。
   */
  const normalizeArtifactsDir = async (
    raw: string,
    workspaceId: string,
  ): Promise<{ ok: true; value: string } | { ok: false; error: string }> => {
    const value = raw.trim()
    if (!value) return { ok: true, value: '' }
    const base = (await workspaceRootOf(workspaceId)) ?? repoDir()
    const realBase = await realpath(base).catch(() => base)
    const target = isAbsolute(value) ? resolve(value) : resolve(base, value)
    const outsideHint = `产物目录必须位于当前工作区内（${base}）；要放到工作区外请用 QA_ARTIFACTS_DIR 环境变量`
    const ancestor = nearestExistingAncestor(target)
    const realAncestor = await realpath(ancestor).catch(() => ancestor)
    if (!insideWorkspace(target, base) || !insideWorkspace(realAncestor, realBase)) {
      return { ok: false, error: outsideHint }
    }
    if (existsSync(target)) {
      const info = await stat(target).catch(() => null)
      if (!info || !info.isDirectory()) return { ok: false, error: '该路径已存在但不是目录，请换一个目录' }
    }
    let probeDir: string
    try {
      probeDir = await probeWritableDir(target)
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error)
      if (message.includes('不可写')) {
        return { ok: false, error: `${message}；请换一个可写目录，或留空使用工作区的 artifacts/` }
      }
      return { ok: false, error: message }
    }
    const realTarget = await realpath(probeDir).catch(() => probeDir)
    if (!insideWorkspace(realTarget, realBase)) return { ok: false, error: outsideHint }
    const rel = relative(realBase, realTarget)
    return { ok: true, value: rel === '' ? '.' : rel }
  }

  /**
   * 一次运行的产物目录信息：优先使用记录里固化的根目录（#122 返修），
   * 其次当前根目录，最后回退旧缓存目录（只读兼容）。
   */
  const describeRunArtifacts = async (
    workspaceId: string,
    runId: string,
    recordDir?: string | null,
  ): Promise<{ dir: string; exists: boolean; legacy: boolean; root: string; pinned: boolean }> => {
    if (recordDir && recordDir.trim()) {
      const pinnedRoot = resolve(recordDir.trim())
      const dir = join(pinnedRoot, 'runs', runId)
      return { dir, exists: existsSync(dir), legacy: false, root: pinnedRoot, pinned: true }
    }
    const paths = await resolveArtifactPaths(workspaceId)
    const current = join(paths.root, 'runs', runId)
    if (existsSync(current)) return { dir: current, exists: true, legacy: false, root: paths.root, pinned: false }
    const former = join(paths.legacyRoot, 'runs', runId)
    if (existsSync(former)) return { dir: former, exists: true, legacy: true, root: paths.legacyRoot, pinned: false }
    return { dir: current, exists: false, legacy: false, root: paths.root, pinned: false }
  }

  /** 在系统文件管理器里打开目录；失败给明确提示。 */
  const revealInFileManager = async (dir: string): Promise<void> => {
    const command = process.platform === 'darwin' ? 'open' : process.platform === 'win32' ? 'explorer' : 'xdg-open'
    await new Promise<void>((resolvePromise, rejectPromise) => {
      const child = spawn(command, [dir], { stdio: 'ignore', detached: false })
      child.once('error', (error) => rejectPromise(new HttpError(422, `无法打开目录：${error.message}`)))
      child.once('exit', (code) => {
        if (code === 0) resolvePromise()
        else rejectPromise(new HttpError(422, `打开目录失败（${command} 退出码 ${String(code)}）`))
      })
    })
  }

  /** Android 运行环境设置（全局，不随测试工作区隔离；#108）。 */
  let androidToolchain: AndroidToolchainService | null = null
  const readAndroidToolchainState = async (): Promise<AndroidToolchainState> => {
    if (!domain) return {}
    const row = await domain.table<SettingsRow>('settings').get(ANDROID_TOOLCHAIN_SETTINGS_KEY)
    const value = row?.value
    return value && typeof value === 'object' ? (value as AndroidToolchainState) : {}
  }
  const saveAndroidToolchainState = async (patch: Partial<AndroidToolchainState>): Promise<void> => {
    if (!domain) throw new HttpError(503, '存储尚未就绪')
    const current = await readAndroidToolchainState()
    const nextValue: AndroidToolchainState = { ...current, ...patch }
    await domain.table<SettingsRow>('settings').put(ANDROID_TOOLCHAIN_SETTINGS_KEY, {
      key: ANDROID_TOOLCHAIN_SETTINGS_KEY,
      value: nextValue,
    })
  }
  const getAndroidToolchain = (): AndroidToolchainService => {
    if (!androidToolchain) {
      androidToolchain = createAndroidToolchainService({
        readState: readAndroidToolchainState,
        saveState: saveAndroidToolchainState,
      })
    }
    return androidToolchain
  }
  /** Android 系统镜像目录（#109）：复用工具链探测结果，任务模型与 #108 一致。 */
  let androidImages: AndroidImagesService | null = null
  const getAndroidImages = (): AndroidImagesService => {
    if (!androidImages) {
      androidImages = createAndroidImagesService({ probe: () => getAndroidToolchain().probe() })
    }
    return androidImages
  }
  /** Android 虚拟设备（#110）：AVD 属本机全局资源，默认 AVD 按测试工作区偏好保存。 */
  let androidAvds: AndroidAvdsService | null = null
  const getAndroidAvds = (): AndroidAvdsService => {
    if (!androidAvds) {
      androidAvds = createAndroidAvdsService({ probe: () => getAndroidToolchain().probe() })
    }
    return androidAvds
  }
  /** Android 模拟器会话（#111）：启动 / 停止 AVD，并把运行中的模拟器并入设备探测。 */
  let androidSessions: AndroidSessionsService | null = null
  const getAndroidSessions = (): AndroidSessionsService => {
    if (!androidSessions) {
      androidSessions = createAndroidSessionsService({
        probe: () => getAndroidToolchain().probe(),
        listAvds: async () => (await getAndroidAvds().list()).avds,
      })
    }
    return androidSessions
  }
  /** Android 设备投屏 / 触控 / 截图（#43）：单链路复用插件自管 adb，截图落在 artifacts 目录。 */
  let androidRemote: AndroidRemoteService | null = null
  const getAndroidRemote = (): AndroidRemoteService => {
    if (!androidRemote) {
      androidRemote = createAndroidRemoteService({
        probe: () => getAndroidToolchain().probe(),
        screenshotDir: () => join(artifactsRoot(), 'android', 'screenshots'),
      })
    }
    return androidRemote
  }
  const ANDROID_DEFAULT_AVD_KEY = 'android-default-avd'
  const readAndroidDefaultAvd = async (workspaceId: string): Promise<string | null> => {
    if (!domain) return null
    const row = await domain.table<SettingsRow>('settings').get(ANDROID_DEFAULT_AVD_KEY)
    const value = row?.value
    if (!value || typeof value !== 'object') return null
    const defaults = (value as { defaults?: unknown }).defaults
    if (!defaults || typeof defaults !== 'object') return null
    const name = (defaults as Record<string, unknown>)[workspaceId]
    return typeof name === 'string' && name ? name : null
  }
  const saveAndroidDefaultAvd = async (workspaceId: string, name: string): Promise<void> => {
    if (!domain) throw new HttpError(503, '存储尚未就绪')
    const row = await domain.table<SettingsRow>('settings').get(ANDROID_DEFAULT_AVD_KEY)
    const previous = row?.value && typeof row.value === 'object' ? (row.value as { defaults?: unknown }) : {}
    const defaults =
      previous.defaults && typeof previous.defaults === 'object'
        ? ({ ...(previous.defaults as Record<string, unknown>), [workspaceId]: name } as Record<string, string>)
        : { [workspaceId]: name }
    await domain.table<SettingsRow>('settings').put(ANDROID_DEFAULT_AVD_KEY, {
      key: ANDROID_DEFAULT_AVD_KEY,
      value: { defaults, updatedAt: nowIso() },
    })
  }
  /** 删除虚拟设备后清理指向它的工作区默认偏好，避免列表头出现已失效的默认项。 */
  const clearAndroidDefaultAvd = async (workspaceId: string, name: string): Promise<void> => {
    if (!domain) return
    const row = await domain.table<SettingsRow>('settings').get(ANDROID_DEFAULT_AVD_KEY)
    if (!row?.value || typeof row.value !== 'object') return
    const defaults = (row.value as { defaults?: unknown }).defaults
    if (!defaults || typeof defaults !== 'object') return
    if ((defaults as Record<string, unknown>)[workspaceId] !== name) return
    const next = { ...(defaults as Record<string, unknown>) }
    delete next[workspaceId]
    await domain.table<SettingsRow>('settings').put(ANDROID_DEFAULT_AVD_KEY, {
      key: ANDROID_DEFAULT_AVD_KEY,
      value: { defaults: next, updatedAt: nowIso() },
    })
  }
  /** 把 Android 领域错误映射为本机 API 的 HttpError。 */
  const withAndroidToolchain = async <T>(work: () => Promise<T>): Promise<T> => {
    try {
      return await work()
    } catch (error) {
      if (error instanceof AndroidToolchainError) throw new HttpError(error.status, error.message)
      if (error instanceof AndroidImagesError) throw new HttpError(error.status, error.message)
      if (error instanceof AndroidAvdsError) throw new HttpError(error.status, error.message)
      if (error instanceof AndroidSessionsError) throw new HttpError(error.status, error.message)
      if (error instanceof AndroidRemoteError) throw new HttpError(error.status, error.message)
      throw error
    }
  }

  /** 源码目录优先级：手动登记目录 > 当前测试工作区路径 > 插件仓库。 */
  const resolveSourceDir = async (workspaceId: string): Promise<string> => {
    const config = await readSourceConfig()
    if (config.sourceDir) return config.sourceDir
    if (workspaceId !== DEFAULT_PROJECT_ID && ctx.workspaceRegistry?.get) {
      try {
        const workspace = await ctx.workspaceRegistry.get(workspaceId)
        if (workspace?.path) return workspace.path
      } catch {
        /* 工作区已移除时回退到插件仓库 */
      }
    }
    return repoDir()
  }

  const handle = async (req: IncomingMessage, res: ServerResponse): Promise<void> => {
    const url = new URL(req.url ?? '/', 'http://127.0.0.1')
    const path = url.pathname.replace(/\/+$/, '') || '/'
    const method = req.method ?? 'GET'

    if (path === '/qa/api/health') {
      if (!isLoopback(req)) throw new HttpError(403, '仅允许本机访问')
      const storage = !domain
        ? { state: openError ? 'error' : 'opening', error: openError?.message ?? null, tables: {} }
        : {
            state: 'open' as const,
            domain: domainSpec.name,
            version: domainSpec.version,
            tables: {
              projects: domain.table<Project>('projects').size,
              docs: domain.table<Doc>('docs').size,
              testpoints: domain.table<TestPoint>('testpoints').size,
              cases: domain.table<TestCase>('cases').size,
              functionModules: domain.table<FunctionModule>('functionmodules').size,
              businessRules: domain.table<BusinessRule>('businessrules').size,
              interfaces: domain.table<Interface>('interfaces').size,
              environments: domain.table<Environment>('environments').size,
              scenarios: domain.table<Scenario>('scenarios').size,
              runs: domain.table<Run>('runs').size,
              defects: domain.table<Defect>('defects').size,
              webScripts: domain.table<WebScript>('webscripts').size,
              fixtures: domain.table<Fixture>('fixtures').size,
              suites: domain.table<Suite>('suites').size,
              plans: domain.table<Plan>('plans').size,
              clarifications: domain.table<Clarification>('clarifications').size,
              dbConnections: domain.table<DbConnection>('dbconnections').size,
              sqlSnippets: domain.table<SqlSnippet>('sqlsnippets').size,
              webFlows: domain.table<WebFlow>('webflows').size,
              perfScenarios: domain.table<PerfScenario>('perfscenarios').size,
              perfDatasets: domain.table<PerfDataset>('perfdatasets').size,
              perfPlans: domain.table<PerfPlan>('perfplans').size,
              perfCollectors: domain.table<PerfCollector>('perfcollectors').size,
              devices: domain.table<DeviceRecord>('devices').size,
              appScripts: domain.table<AppScript>('appscripts').size,
              appFlows: domain.table<AppFlow>('appflows').size,
              smoke: domain.table<unknown>('smoke').size,
            },
          }
      send(res, 200, {
        ok: true,
        name,
        version: PLUGIN_VERSION,
        auth: 'loopback',
        storage,
        tools: { count: toolNames.length, names: toolNames, error: toolError },
        preset: presetState,
        activeRuns: activeRuns.size,
        scheduler: schedulerInfo(),
        limits: { maxActiveRuns: MAX_ACTIVE_RUNS },
      })
      return
    }

    if (path === '/qa/api/bootstrap') {
      if (!isLoopback(req)) throw new HttpError(403, '仅允许本机访问')
      send(res, 200, { ok: true, token })
      return
    }


    /* ---------- M3：执行证据（截图 / trace）---------- */

    if (path.startsWith('/qa/api/artifacts/')) {
      if (!isLoopback(req)) throw new HttpError(403, '仅允许本机访问')
      const provided = url.searchParams.get('token') ?? String(req.headers['x-qa-token'] ?? '')
      if (provided !== token) throw new HttpError(401, '缺少或无效的本机令牌')
      const rest = path.slice('/qa/api/artifacts/'.length)
      const slash = rest.indexOf('/')
      if (slash <= 0) throw new HttpError(404, '证据文件不存在')
      let file: string | null = null
      try {
        // 优先用运行记录里固化的产物根目录，其次当前设置，最后旧版缓存（#122 返修）。
        const requestProject = resolveActiveProjectId(req, url)
        const paths = await resolveArtifactPaths(requestProject)
        const roots = [paths.root, paths.legacyRoot]
        if (domain) {
          try {
            const record = await createScopedDomain(domain, requestProject)
              .table<Run>('runs')
              .get(decodeURIComponent(rest.slice(0, slash)))
            if (record?.artifactsDir) roots.unshift(record.artifactsDir)
          } catch {
            // 记录读不到时按默认解析继续，不影响证据下载。
          }
        }
        file = resolveArtifact(decodeURIComponent(rest.slice(0, slash)), decodeURIComponent(rest.slice(slash + 1)), roots)
      } catch {
        throw new HttpError(404, '证据文件不存在')
      }
      if (!file) throw new HttpError(404, '证据文件不存在')
      await sendFile(res, file)
      return
    }

    if (!isLoopback(req)) throw new HttpError(403, '仅允许本机访问')
    if (req.headers['x-qa-token'] !== token) throw new HttpError(401, '缺少或无效的本机令牌')
    await ready
    if (!domain) throw new HttpError(503, `存储域不可用：${openError?.message ?? '未知错误'}`)

    if (path === '/qa/api/maintenance/consistency') {
      if (method === 'GET') {
        send(res, 200, { ok: true, last: lastConsistencyReport })
        return
      }
      if (method === 'POST') {
        const report = await runConsistencyAudit('manual')
        send(res, 200, { ok: true, report })
        return
      }
    }
    const activeProjectId = resolveActiveProjectId(req, url)
    const store = createScopedDomain(domain, activeProjectId)
    const tableOf = <T>(tableName: string): KvTable<T> => store.table<T>(tableName)

    const projects = store.table<Project>('projects')
    const docs = store.table<Doc>('docs')
    const testpoints = store.table<TestPoint>('testpoints')
    const cases = store.table<TestCase>('cases')
    const functionModules = store.table<FunctionModule>('functionmodules')
    const businessRules = store.table<BusinessRule>('businessrules')
    const interfaces = store.table<Interface>('interfaces')
    const environments = store.table<Environment>('environments')
    const webscripts = store.table<WebScript>('webscripts')
    const scenarios = store.table<Scenario>('scenarios')
    const runs = store.table<Run>('runs')
    const fixtures = store.table<Fixture>('fixtures')
    const suites = store.table<Suite>('suites')
    const plans = store.table<Plan>('plans')
    const clarifications = store.table<Clarification>('clarifications')
    const defects = store.table<Defect>('defects')
    const caseSpecs = store.table<CaseSpec>('casespecs')
    const caseSpecSuggestions = store.table<CaseSpecSuggestion>('casespecsuggestions')
    const importRecords = store.table<ImportRecord>('importrecords')
    const generationRecords = store.table<GenerationRecord>('generationrecords')
    const smoke = store.table<{ id: string; at: string; note: string }>('smoke')

    /**
     * #121：记录本轮 AI 生成结果（按会话累积）。
     * 只有携带 x-qa-session 的调用（即 qa_* 工具）才登记，页面手工新建不产生生成摘要。
     */
    const recordGenerated = async (
      kind: 'rule' | 'point' | 'clarification',
      ids: string[],
    ): Promise<void> => {
      const sessionId = String(req.headers['x-qa-session'] ?? '').trim()
      if (!sessionId || ids.length === 0) return
      const key = `GEN-${sessionId}`
      const existing = (await generationRecords.get(key)) ?? null
      const at = nowIso()
      const merge = (current: string[]): string[] => Array.from(new Set([...current, ...ids]))
      const record: GenerationRecord = existing
        ? {
            ...existing,
            ruleIds: kind === 'rule' ? merge(existing.ruleIds) : existing.ruleIds,
            pointIds: kind === 'point' ? merge(existing.pointIds) : existing.pointIds,
            clarificationIds: kind === 'clarification' ? merge(existing.clarificationIds) : existing.clarificationIds,
            updatedAt: at,
          }
        : {
            id: key,
            projectId: activeProjectId,
            sessionId,
            ruleIds: kind === 'rule' ? ids : [],
            pointIds: kind === 'point' ? ids : [],
            clarificationIds: kind === 'clarification' ? ids : [],
            createdAt: at,
            updatedAt: at,
          }
      await generationRecords.put(key, record)
    }

    /** 汇总一条生成记录里各类资产的最新状态，供页面横幅展示「待确认」实时值。 */
    const describeGeneration = async (record: GenerationRecord): Promise<{ pending: { rules: number; points: number; clarifications: number }; total: number }> => {
      const [ruleRows, pointRows, clarificationRows] = await Promise.all([
        Promise.all(record.ruleIds.map((id) => businessRules.get(id))),
        Promise.all(record.pointIds.map((id) => testpoints.get(id))),
        Promise.all(record.clarificationIds.map((id) => clarifications.get(id))),
      ])
      const pending = {
        rules: ruleRows.filter((item) => item && item.status === 'draft').length,
        points: pointRows.filter((item) => item && item.status === 'draft').length,
        clarifications: clarificationRows.filter((item) => item && item.status === 'open').length,
      }
      return { pending, total: record.ruleIds.length + record.pointIds.length + record.clarificationIds.length }
    }

    const idMatch = (base: string): string | null => {
      if (!path.startsWith(`${base}/`)) return null
      const rest = path.slice(base.length + 1)
      return rest.length > 0 && !rest.includes('/') ? decodeURIComponent(rest) : null
    }

    /** 执行一次接口并落 Run（调试 / 数据驱动共用）。 */
    const runInterfaceAttempt = async (options: {
      iface: Interface | null
      env: Environment | null
      variables?: Record<string, string>
      method?: string
      url?: string
      headers?: Record<string, string>
      body?: string | null
      contentType?: string
      formData?: FormField[]
      assertions?: Assertion[]
      extracts?: ExtractRule[]
      timeoutMs?: number
      dataRow?: { name: string; index: number } | null
    }): Promise<{ run: Run; outcome: Awaited<ReturnType<typeof executeApi>> }> => {
      const data = options
      const iface = data.iface
      const env = data.env
      let urlText = data.url
      if (!urlText) {
        if (!iface) throw new HttpError(422, '缺少 url：未选择接口时必须给完整 URL')
        if (!env) throw new HttpError(422, '缺少 url：未选择环境时无法拼接接口路径，请直接给完整 URL')
        urlText = joinUrl(env.baseUrl, iface.path)
      }
      const variables: Record<string, string> = {}
      for (const item of env?.variables ?? []) variables[item.key] = item.value
      Object.assign(variables, data.variables ?? {})
      urlText = substitutePathParams(substitute(urlText, variables), variables)
      const headers: Record<string, string> = { ...(iface?.headers ?? {}), ...(data.headers ?? {}) }
      for (const key of Object.keys(headers)) headers[key] = substitute(headers[key], variables)
      const definedBody = data.body === undefined ? (iface?.body?.trim() ? iface.body : null) : data.body
      const body = definedBody === null ? null : substitute(definedBody, variables)
      const method = (data.method ?? iface?.method ?? 'GET').toUpperCase()
      const assertions = data.assertions ?? iface?.assertions ?? []
      const extracts = data.extracts ?? iface?.extracts ?? []
      const contentType = data.contentType ?? iface?.contentType ?? 'application/json'
      const formData = data.formData ?? iface?.formData ?? []
      // #122 返修：开跑前确认产物根目录可写，避免跑完才发现证据丢失。
      const artifactRoot = await resolveArtifactPaths(activeProjectId)
        .then((paths) => paths.root)
        .catch(() => artifactsRoot())
      try {
        await probeWritableDir(artifactRoot)
      } catch (error) {
        throw new HttpError(422, error instanceof Error ? error.message : String(error))
      }
      const startedAt = nowIso()
      const outcome = await executeApi({
        method,
        url: urlText,
        headers,
        body,
        contentType,
        formData,
        assertions,
        extracts,
        timeoutMs: data.timeoutMs,
      })
      const finishedAt = nowIso()
      const runId = await nextEntityId(store, DEFAULT_PROJECT_ID, 'run')
      const runStatus: Run['status'] = outcome.ok ? 'passed' : outcome.error && outcome.status === null ? 'error' : 'failed'
      const secrets = (env?.variables ?? []).filter((item) => item.secret).map((item) => item.value)
      // 二进制响应（图片/视频/PDF 等）落盘为运行产物，供页面内联预览或下载。
      const artifacts: string[] = []
      if (outcome.binary) {
        try {
          const artifactDir = await prepareArtifactDir(artifactRoot, 'runs', runId)
          await writeFile(join(artifactDir, 'response.bin'), outcome.binary.data, { mode: 0o600 })
          artifacts.push('response.bin')
        } catch {
          // 产物落盘失败不影响运行结果（含目录越界被拒绝的情况），正文仍保留二进制占位说明。
        }
      }
      const run: Run = {
        id: runId,
        projectId: activeProjectId,
        kind: 'debug',
        artifactsDir: artifactRoot,
        interfaceId: data.iface?.id ?? null,
        environmentId: data.env?.id ?? null,
        dataRow: data.dataRow ?? null,
        request: {
          method: method as Run['request']['method'],
          url: redactText(urlText, secrets) ?? urlText,
          headers: redactHeaders(headers, secrets),
          body: redactText(body, secrets),
        },
        response:
          outcome.status === null
            ? null
            : { status: outcome.status, ms: outcome.ms, bodyPreview: redactText(outcome.bodyPreview, secrets) ?? '' },
        assertions: redactAssertions(outcome.assertions, secrets),
        extracted: redactExtracted(outcome.extracted, secrets),
        steps: [],
        artifacts,
        defectId: null,
        analysis: null,
        status: runStatus,
        error: redactText(outcome.error, secrets),
        startedAt,
        finishedAt,
        createdAt: startedAt,
        updatedAt: finishedAt,
        createdBy: 'human',
      }
      await runs.put(runId, run)
      try {
        await writeRunLog(artifactRoot, runId, run)
      } catch {
        /* 产物目录不可写时保持运行结果可用 */
      }
      const safeOutcome = {
        ...outcome,
        responseHeaders: redactHeaders(outcome.responseHeaders, secrets),
        bodyPreview: redactText(outcome.bodyPreview, secrets) ?? '',
        assertions: run.assertions,
        extracted: run.extracted,
        error: run.error,
      }
      return { run, outcome: safeOutcome }
    }

    if (method === 'GET' && path === '/qa/api') {
      send(res, 200, {
        ok: true,
        routes: [
          'GET /qa/api/health',
          'GET|POST /qa/api/maintenance/consistency',
          'GET /qa/api/bootstrap',
          'GET /qa/api/overview',
          'POST /qa/api/ai/chat',
          'GET /qa/api/source/overview',
          'PATCH /qa/api/source/config',
          'POST /qa/api/source/baseline',
          'POST /qa/api/source/analyze',
          'GET|POST /qa/api/experiences',
          'GET|PATCH|DELETE /qa/api/experiences/:id',
          'GET /qa/api/coverage/requirements',
          'GET /qa/api/audit',
          'POST /qa/api/environments/import',
          'POST /qa/api/environments/:id/rotate-secret',
          'GET|POST /qa/api/projects',
          'GET|PUT /qa/api/workspace-registry',
          'GET|POST /qa/api/docs',
          'POST /qa/api/docs/import',
          'POST /qa/api/docs/:id/normalize',
          'POST /qa/api/docs/:id/normalize/confirm',
          'GET|PATCH|DELETE /qa/api/docs/:id',
          'GET|POST /qa/api/testpoints',
          'PATCH /qa/api/testpoints/:id',
          'GET|POST /qa/api/cases',
          'PATCH|DELETE /qa/api/cases/:id',
          'GET|POST /qa/api/function-modules',
          'PATCH /qa/api/function-modules/:id',
          'GET|POST /qa/api/business-rules',
          'PATCH /qa/api/business-rules/:id',
          'GET|PATCH /qa/api/settings',
          'GET|POST /qa/api/interfaces',
          'POST /qa/api/uploads',
          'POST /qa/api/interfaces/import',
          'GET|PATCH|DELETE /qa/api/interfaces/:id',
          'GET /qa/api/dependencies',
          'POST /qa/api/dependencies/mappings',
          'DELETE /qa/api/dependencies/mappings/:id',
          'PATCH /qa/api/testpoints/bulk',
          'PATCH /qa/api/cases/bulk',
          'POST /qa/api/cases/restore',
          'GET|POST /qa/api/case-specs',
          'GET|PATCH /qa/api/case-specs/:id',
          'POST /qa/api/case-specs/:id/confirm',
          'POST /qa/api/case-specs/parse',
          'POST /qa/api/case-specs/:id/regenerate',
          'GET /qa/api/case-spec-suggestions',
          'POST /qa/api/case-spec-suggestions/apply',
          'POST /qa/api/case-spec-suggestions/:id/retry',
          'POST /qa/api/newman/import',
          'GET|POST /qa/api/environments',
          'PATCH /qa/api/environments/:id',
          'POST /qa/api/execute',
          'POST /qa/api/execute/data-driven',
          'GET|POST /qa/api/scenarios',
          'GET|PATCH /qa/api/scenarios/:id',
          'POST /qa/api/scenarios/:id/execute',
          'GET /qa/api/runs',
          'POST /qa/api/runs/batch-delete',
          'GET /qa/api/reports/summary?days=&format=md|json|html',
          'GET|DELETE /qa/api/runs/:id',
          'GET /qa/api/runs/:id/report?format=md|json|html|pdf',
          'POST /qa/api/runs/:id/analyze',
          'POST /qa/api/runs/:id/cancel',
          'GET|POST /qa/api/fixtures',
          'PATCH /qa/api/fixtures/:id',
          'DELETE /qa/api/fixtures/:id',
          'GET|POST /qa/api/suites',
          'PATCH|DELETE /qa/api/suites/:id',
          'POST /qa/api/suites/:id/run',
          'GET|POST /qa/api/plans',
          'PATCH|DELETE /qa/api/plans/:id',
          'POST /qa/api/plans/:id/run',
          'GET|POST /qa/api/clarifications',
          'PATCH /qa/api/clarifications/:id',
          'GET|POST /qa/api/defects',
          'GET /qa/api/defects/export',
          'GET /qa/api/assets/export',
          'PATCH|DELETE /qa/api/defects/:id',
          'GET|POST /qa/api/webscripts',
          'GET|PATCH /qa/api/webscripts/:id',
          'POST /qa/api/webscripts/:id/execute',
          'GET /qa/api/artifacts/:runId/*',
          'GET|POST /qa/api/db/connections',
          'POST /qa/api/db/connections/test',
          'DELETE /qa/api/db/connections/:id',
          'GET /qa/api/db/connections/:id/tables',
          'GET /qa/api/db/connections/:id/tables/:table',
          'POST /qa/api/db/query',
          'GET|POST /qa/api/sqlsnippets',
          'GET|PATCH|DELETE /qa/api/sqlsnippets/:id',
          'GET|POST /qa/api/weflows',
          'GET|PATCH|DELETE /qa/api/weflows/:id',
          'GET|POST /qa/api/perf/scenarios',
          'GET|PATCH|DELETE /qa/api/perf/scenarios/:id',
          'POST /qa/api/perf/scenarios/:id/run',
          'GET|POST /qa/api/perf/datasets',
          'GET|PATCH|DELETE /qa/api/perf/datasets/:id',
          'GET|POST /qa/api/perf/plans',
          'GET|PATCH|DELETE /qa/api/perf/plans/:id',
          'POST /qa/api/perf/plans/:id/run',
          'GET|POST /qa/api/perf/collectors',
          'GET|PATCH|DELETE /qa/api/perf/collectors/:id',
          'POST /qa/api/perf/collectors/:id/query',
          'POST /qa/api/perf/collectors/:id/test',
          'GET|POST /qa/api/devices',
          'GET /qa/api/devices/detect',
          'GET|PATCH|DELETE /qa/api/devices/:id',
          'GET /qa/api/android/toolchain',
          'POST /qa/api/android/toolchain/preferences',
          'POST /qa/api/android/sdk/bootstrap',
          'GET /qa/api/android/images',
          'POST /qa/api/android/images/:id/install',
          'DELETE /qa/api/android/images/:id',
          'GET|POST /qa/api/android/avds',
          'PATCH|DELETE /qa/api/android/avds/:name',
          'POST /qa/api/android/avds/:name/default',
          'POST /qa/api/android/avds/:name/start',
          'POST /qa/api/android/avds/:name/stop',
          'GET /qa/api/android/sessions',
          'GET /qa/api/android/sessions/:name/log',
          'GET /qa/api/android/screen',
          'POST /qa/api/android/input',
          'POST /qa/api/android/screenshot',
          'GET /qa/api/android/device-profiles',
          'GET /qa/api/android/jobs/:id',
          'POST /qa/api/android/jobs/:id/cancel',
          'GET|POST /qa/api/appscripts',
          'GET|PATCH|DELETE /qa/api/appscripts/:id',
          'GET|POST /qa/api/appflows',
          'GET|PATCH|DELETE /qa/api/appflows/:id',
          'POST /qa/api/smoke',
        ],
      })
      return
    }

    /* ---------------- v1.8 Wave3：源码与版本、经验沉淀、覆盖率口径、审计、密钥轮换 ---------------- */

    if (method === 'GET' && path === '/qa/api/source/overview') {
      const config = await readSourceConfig()
      const sourceDir = await resolveSourceDir(activeProjectId)
      try {
        const overview = readGitOverview(sourceDir)
        send(res, 200, {
          ok: true,
          ...overview,
          sourceDir,
          baseline: config.sourceBaseline,
          baselineAt: config.sourceBaselineAt,
          range: config.sourceBaseline ? `${config.sourceBaseline}..HEAD` : 'HEAD',
        })
      } catch (error) {
        throw new HttpError(503, error instanceof Error ? error.message : String(error))
      }
      return
    }

    if (method === 'PATCH' && path === '/qa/api/source/config') {
      const input = sourceConfigPatch.safeParse(await readJson(req))
      if (!input.success) throw new HttpError(422, input.error.issues[0]?.message ?? '参数不合法')
      const current = await readSourceConfig()
      const next: SourceConfig = {
        sourceDir: input.data.sourceDir === undefined ? current.sourceDir : input.data.sourceDir.trim(),
        sourceBaseline: input.data.baseline === undefined ? current.sourceBaseline : input.data.baseline.trim(),
        sourceBaselineAt: input.data.baseline === undefined ? current.sourceBaselineAt : nowIso(),
      }
      if (next.sourceDir) {
        try {
          readGitOverview(next.sourceDir)
        } catch (error) {
          throw new HttpError(422, `源码目录不可用：${error instanceof Error ? error.message : String(error)}`)
        }
      }
      const saved = await saveSourceConfig(next)
      const sourceDir = await resolveSourceDir(activeProjectId)
      send(res, 200, { ok: true, config: saved, sourceDir })
      return
    }

    if (method === 'POST' && path === '/qa/api/source/baseline') {
      const sourceDir = await resolveSourceDir(activeProjectId)
      let ref: string
      try {
        ref = readHeadRef(sourceDir)
      } catch (error) {
        throw new HttpError(503, error instanceof Error ? error.message : String(error))
      }
      const current = await readSourceConfig()
      const saved = await saveSourceConfig({ ...current, sourceBaseline: ref, sourceBaselineAt: nowIso() })
      send(res, 200, { ok: true, baseline: ref, baselineAt: saved.sourceBaselineAt, sourceDir })
      return
    }

    if (method === 'POST' && path === '/qa/api/source/analyze') {
      if (!ctx.llm || !ctx.agentDefaultModel) throw new HttpError(503, '当前宿主未提供 llm/agentDefaultModel 服务，无法分析变更影响')
      const selection = ctx.agentDefaultModel.currentSelection()
      if (!selection?.provider || !selection?.model) throw new HttpError(503, '未配置默认模型，请在宿主设置中选择模型后再试')
      const input = sourceAnalyzeRequest.safeParse(await readJson(req).catch(() => ({})))
      if (!input.success) throw new HttpError(422, input.error.issues[0]?.message ?? '参数不合法')
      const config = await readSourceConfig()
      const sourceDir = await resolveSourceDir(activeProjectId)
      let diff: { stat: string; diff: string; range: string }
      try {
        diff = readGitDiff(sourceDir, 60_000, config.sourceBaseline || undefined)
      } catch (error) {
        throw new HttpError(503, error instanceof Error ? error.message : String(error))
      }
      const system =
        '你是资深测试负责人。根据给出的 Git 提交摘要与代码 diff，评估本次变更对测试的影响。' +
        '只输出一个 JSON 对象：{"summary":"一句话变更影响结论","risks":["风险，必须引用 diff 中的文件/函数"],"testSuggestions":["建议补的测试，指向具体接口/页面行为"]}。' +
        '风险最多 8 条、建议最多 8 条；不要编造 diff 里没有的文件；中文回答。'
      const prompt = [
        `分析目录：${sourceDir}`,
        `版本范围：${diff.range}`,
        '',
        '提交摘要：',
        diff.stat || '（无变更）',
        '',
        '变更 diff（可能截断）：',
        diff.diff || '（无变更）',
        '',
        input.data.hint ? `补充说明：${input.data.hint}` : '',
      ].join('\n')
      const data = await callModelForJson({
        selection: { provider: selection.provider, model: selection.model },
        system,
        prompt,
        temperature: 0.2,
        schema: sourceAnalysisSchema,
        label: '变更分析',
      })
      send(res, 200, { ok: true, ...data, model: `${selection.provider}/${selection.model}`, sourceDir, range: diff.range })
      return
    }

    if (method === 'GET' && path === '/qa/api/experiences') {
      const limit = Math.min(Math.max(Number(url.searchParams.get('limit') ?? 50) || 50, 1), 100)
      const items = (await collect(tableOf<ExperienceRecord>('experiences'))).sort((a, b) => b.meta.updatedAt.localeCompare(a.meta.updatedAt)).slice(0, limit)
      send(res, 200, { ok: true, items })
      return
    }

    if (method === 'POST' && path === '/qa/api/experiences') {
      const input = experienceCreate.safeParse(await readJson(req))
      if (!input.success) throw new HttpError(422, input.error.issues[0]?.message ?? '参数不合法')
      const id = await nextEntityId(domain, DEFAULT_PROJECT_ID, 'exp')
      const at = nowIso()
      const item: ExperienceRecord = {
        id,
        projectId: activeProjectId,
        title: input.data.title,
        content: input.data.content ?? '',
        tags: input.data.tags ?? [],
        meta: { createdAt: at, updatedAt: at, createdBy: 'human' },
      }
      await tableOf<ExperienceRecord>('experiences').put(id, item)
      send(res, 201, { ok: true, item })
      return
    }

    if (idMatch('/qa/api/experiences') && method === 'GET') {
      const id = idMatch('/qa/api/experiences') as string
      const item = await tableOf<ExperienceRecord>('experiences').get(id)
      if (!item) throw new HttpError(404, `经验记录不存在：${id}`)
      send(res, 200, { ok: true, item })
      return
    }

    if (idMatch('/qa/api/experiences') && method === 'PATCH') {
      const id = idMatch('/qa/api/experiences') as string
      const input = experiencePatch.safeParse(await readJson(req))
      if (!input.success) throw new HttpError(422, input.error.issues[0]?.message ?? '参数不合法')
      const existing = await tableOf<ExperienceRecord>('experiences').get(id)
      if (!existing) throw new HttpError(404, `经验记录不存在：${id}`)
      const updated: ExperienceRecord = { ...existing, ...input.data, meta: { ...existing.meta, updatedAt: nowIso() } }
      await tableOf<ExperienceRecord>('experiences').put(id, updated)
      send(res, 200, { ok: true, item: updated })
      return
    }

    if (idMatch('/qa/api/experiences') && method === 'DELETE') {
      const id = idMatch('/qa/api/experiences') as string
      const existing = await tableOf<ExperienceRecord>('experiences').get(id)
      if (!existing) throw new HttpError(404, `经验记录不存在：${id}`)
      await tableOf<ExperienceRecord>('experiences').delete?.(id)
      send(res, 200, { ok: true })
      return
    }

    if (method === 'GET' && path === '/qa/api/coverage/requirements') {
      const docs = await collect(tableOf<Doc>('docs'))
      const tps = await collect(tableOf<TestPoint>('testpoints'))
      const cases = await collect(tableOf<TestCase>('cases'))
      const modules = await collect(tableOf<FunctionModule>('functionmodules'))
      const rules = await collect(tableOf<BusinessRule>('businessrules'))
      const tpByModule = new Map<string, TestPoint[]>()
      for (const tp of tps) {
        if (!tp.moduleId) continue
        const list = tpByModule.get(tp.moduleId) ?? []
        list.push(tp)
        tpByModule.set(tp.moduleId, list)
      }
      const caseByTp = new Map<string, TestCase[]>()
      for (const cs of cases) {
        const key = cs.testPointId ?? (cs.moduleId ? `module:${cs.moduleId}` : '')
        if (!key) continue
        const list = caseByTp.get(key) ?? []
        list.push(cs)
        caseByTp.set(key, list)
      }
      const moduleRows = modules.map((mod) => {
        const modRules = rules.filter((rule) => rule.moduleId === mod.id)
        const modTps = tpByModule.get(mod.id) ?? []
        const coveredTps = modTps.filter((tp) => (caseByTp.get(tp.id) ?? []).length > 0)
        const modCases = cases.filter((cs) => cs.moduleId === mod.id)
        return {
          moduleId: mod.id,
          name: mod.name,
          rules: modRules.length,
          testPoints: modTps.length,
          coveredTestPoints: coveredTps.length,
          cases: modCases.length,
          confirmedCases: modCases.filter((cs) => cs.status === 'confirmed').length,
        }
      })
      const totalTps = tps.length
      const coveredTps = tps.filter((tp) => (caseByTp.get(tp.id) ?? []).length > 0).length
      const totalRules = rules.length
      const coveredRules = rules.filter((rule) => (tpByModule.get(rule.moduleId ?? '') ?? []).length > 0).length
      send(res, 200, {
        ok: true,
        summary: {
          docs: docs.length,
          docsWithTestPoints: docs.filter((doc) => tps.some((tp) => tp.docId === doc.id)).length,
          rules: totalRules,
          coveredRules,
          testPoints: totalTps,
          coveredTestPoints: coveredTps,
          cases: cases.length,
        },
        modules: moduleRows,
      })
      return
    }

    if (method === 'GET' && path === '/qa/api/audit') {
      const limit = Math.min(Math.max(Number(url.searchParams.get('limit') ?? 50) || 50, 1), 100)
      const items = (await collect(tableOf<AuditLogRecord>('auditlogs'))).sort((a, b) => b.at.localeCompare(a.at)).slice(0, limit)
      send(res, 200, { ok: true, items, count: items.length })
      return
    }

    if (method === 'POST' && path === '/qa/api/environments/import') {
      const input = environmentImportRequest.safeParse(await readJson(req))
      if (!input.success) throw new HttpError(422, input.error.issues[0]?.message ?? '参数不合法')
      const credentials = ctx.credentials
      if (!credentials) throw new HttpError(503, '当前宿主未提供凭据服务，无法保存密钥环境变量')
      const env = await tableOf<Environment>('environments').get(input.data.environmentId)
      if (!env) throw new HttpError(404, `环境不存在：${input.data.environmentId}`)
      const variables = [...env.variables]
      for (const item of input.data.variables) {
        if (item.secret) {
          await credentials.set(credentialName(env.id, item.key), item.value)
          const existing = variables.find((v) => v.key === item.key)
          if (existing) {
            existing.secret = true
            existing.value = ''
          } else {
            variables.push({ key: item.key, value: '', secret: true })
          }
        } else {
          const existing = variables.find((v) => v.key === item.key)
          if (existing) {
            existing.value = item.value
            existing.secret = false
          } else {
            variables.push({ key: item.key, value: item.value, secret: false })
          }
        }
      }
      const updated: Environment = { ...env, variables, updatedAt: nowIso() }
      await tableOf<Environment>('environments').put(env.id, updated)
      await writeAudit('env.import', env.id, `导入变量 ${input.data.variables.length} 个`)
      send(res, 200, { ok: true, item: await describeEnvironment(updated) })
      return
    }

    const rotateMatch = /^\/qa\/api\/environments\/([^/]+)\/rotate-secret$/.exec(path)
    if (method === 'POST' && rotateMatch) {
      const id = decodeURIComponent(rotateMatch[1] as string)
      const credentials = ctx.credentials
      if (!credentials) throw new HttpError(503, '当前宿主未提供凭据服务，无法轮换密钥')
      const input = rotateSecretRequest.safeParse(await readJson(req))
      if (!input.success) throw new HttpError(422, input.error.issues[0]?.message ?? '参数不合法')
      const env = await tableOf<Environment>('environments').get(id)
      if (!env) throw new HttpError(404, `环境不存在：${id}`)
      const variable = env.variables.find((item) => item.key === input.data.key)
      if (!variable || !variable.secret) throw new HttpError(422, `环境变量 ${input.data.key} 不是密钥变量`)
      await credentials.set(credentialName(env.id, variable.key), input.data.value)
      await writeAudit('env.rotate_secret', env.id, `轮换密钥变量 ${variable.key}`)
      send(res, 200, { ok: true, key: variable.key })
      return
    }

    if (method === 'POST' && path === '/qa/api/ai/chat') {
      if (!ctx.llm || !ctx.agentDefaultModel) {
        throw new HttpError(503, '当前宿主未提供 llm/agentDefaultModel 服务，无法执行 AI 对话')
      }
      const selection = ctx.agentDefaultModel.currentSelection()
      if (!selection) throw new HttpError(503, '未配置默认模型，请在宿主设置中选择模型后再试')
      const body = (await readJson(req)) as { prompt?: unknown; context?: unknown }
      const prompt = typeof body.prompt === 'string' ? body.prompt.trim() : ''
      if (!prompt) throw new HttpError(422, '请输入问题')
      if (prompt.length > 4000) throw new HttpError(422, '问题不能超过 4000 字符')
      const context = typeof body.context === 'string' ? body.context.slice(0, 4000) : ''
      const system = [
        '你是 DSH QA 测试平台的内嵌助手，面向软件测试工程师。',
        '只依据用户提供的问题与上下文回答；需要事实时先说明不知道，不要编造接口字段、编号或执行结果。',
        '回答用中文，简洁、可执行；涉及写操作时提示用户到对应页面操作（本助手不直接改数据）。',
      ].join('\n')
      const messages = [{ role: 'user' as const, content: [{ type: 'text' as const, text: context ? `上下文：\n${context}\n\n问题：\n${prompt}` : prompt }] }]
      let text = ''
      let failure: string | null = null
      const sessionId = `qa-${randomUUID()}`
      try {
        for await (const chunk of ctx.llm.stream({ ...selection, system, messages, temperature: 0.3, sessionId })) {
          if (chunk.type === 'text-delta') text += chunk.text
          if (chunk.type === 'finish') {
            const reason = chunk.reason as { kind?: string; failure?: { message?: string } } | undefined
            if (reason && reason.kind !== 'stop' && reason.kind !== 'tool-calls') {
              const raw = reason.failure?.message ?? reason.kind ?? '未知原因'
              console.warn('[dsh-testpilot] ai chat finish failure:', raw)
              failure = formatLlmFailure(raw)
            }
          }
        }
      } catch (error) {
        const raw = error instanceof Error ? error.message : String(error)
        console.warn('[dsh-testpilot] ai chat stream error:', raw)
        throw new HttpError(502, formatLlmFailure(raw))
      }
      if (failure) throw new HttpError(502, failure)
      send(res, 200, { ok: true, text, model: `${selection.provider}/${selection.model}` })
      return
    }

    if (method === 'GET' && path === '/qa/api/overview') {
      const allDocs = (await collect(docs)).sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
      const allProjects = await collect(projects)
      const allTestpoints = await collect(testpoints)
      const allCases = await collect(cases)
      const allModules = await collect(functionModules)
      const allRules = await collect(businessRules)
      // 实体编号与项目行全局唯一（ADR-0059）：仅默认工作区暴露 PROJ-001 演示项目元数据，
      // 非默认工作区不虚构项目行，改为显式返回当前工作区标识。
      const isDefaultWorkspace = activeProjectId === DEFAULT_PROJECT_ID
      const project = isDefaultWorkspace ? (allProjects.find((p) => p.id === DEFAULT_PROJECT_ID) ?? null) : null
      let workspaceTitle: string | null = null
      if (!isDefaultWorkspace) {
        try {
          const resolved = await Promise.resolve(ctx.workspaceRegistry?.get?.(activeProjectId))
          workspaceTitle = typeof resolved?.title === 'string' ? resolved.title : null
        } catch {
          workspaceTitle = null
        }
      }
      const workspace = { id: activeProjectId, isDefault: isDefaultWorkspace, title: workspaceTitle }
      const allRuns = (await collect(runs)).sort((a, b) => b.startedAt.localeCompare(a.startedAt))
      const allDefects = await collect(store.table<Defect>('defects'))
      const allClarifications = await collect(clarifications)
      const overview: Overview = {
        project,
        workspace,
        counts: {
          projects: isDefaultWorkspace ? allProjects.length : 0,
          docs: allDocs.length,
          testpoints: allTestpoints.length,
          cases: allCases.length,
          functionModules: allModules.length,
          businessRules: allRules.length,
          interfaces: (await collect(interfaces)).length,
          environments: (await collect(environments)).length,
          scenarios: (await collect(scenarios)).length,
          runs: allRuns.length,
          defects: allDefects.length,
          openDefects: allDefects.filter((item) => item.status !== 'closed').length,
          webScripts: (await collect(webscripts)).length,
          dbConnections: (await collect(tableOf<DbConnection>('dbconnections'))).length,
          webFlows: (await collect(tableOf<WebFlow>('webflows'))).length,
          perfScenarios: (await collect(tableOf<PerfScenario>('perfscenarios'))).length,
          devices: (await collect(tableOf<DeviceRecord>('devices'))).length,
          appScripts: (await collect(tableOf<AppScript>('appscripts'))).length,
          appFlows: (await collect(tableOf<AppFlow>('appflows'))).length,
          fixtures: (await collect(fixtures)).length,
          suites: (await collect(suites)).length,
          plans: (await collect(plans)).length,
          clarifications: allClarifications.length,
          openClarifications: allClarifications.filter((item) => item.status === 'open').length,
        },
        progress: {
          rules: {
            total: allRules.length,
            confirmed: allRules.filter((item) => item.status === 'confirmed').length,
          },
          testpoints: {
            total: allTestpoints.length,
            confirmed: allTestpoints.filter((item) => item.status === 'confirmed').length,
          },
          cases: {
            total: allCases.length,
            confirmed: allCases.filter((item) => item.status === 'confirmed').length,
          },
        },
        modules: allModules
          .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
          .slice(0, 5)
          .map((module) => ({
            id: module.id,
            name: module.name,
            status: module.status,
            ruleCount: allRules.filter((rule) => rule.moduleId === module.id).length,
            caseCount: allCases.filter((item) => item.moduleId === module.id).length,
            testpointCount: allTestpoints.filter((item) => item.moduleId === module.id).length,
            openClarificationCount: allClarifications.filter((item) => item.moduleId === module.id && item.status === 'open').length,
            updatedAt: module.updatedAt,
          })),
        recentDocs: allDocs.slice(0, 3),
        recentRuns: allRuns.slice(0, 3),
        runsTrend: (() => {
          const days: Array<{ date: string; passed: number; failed: number }> = []
          for (let offset = 6; offset >= 0; offset -= 1) {
            const day = new Date(Date.now() - offset * 86_400_000)
            const date = `${day.getFullYear()}-${String(day.getMonth() + 1).padStart(2, '0')}-${String(day.getDate()).padStart(2, '0')}`
            const dayRuns = allRuns.filter((run) => run.startedAt.slice(0, 10) === date)
            days.push({
              date,
              passed: dayRuns.filter((run) => run.status === 'passed').length,
              failed: dayRuns.filter((run) => run.status === 'failed' || run.status === 'error').length,
            })
          }
          return days
        })(),
        defectSeverity: {
          blocker: allDefects.filter((item) => item.severity === 'blocker').length,
          critical: allDefects.filter((item) => item.severity === 'critical').length,
          normal: allDefects.filter((item) => item.severity === 'normal').length,
          minor: allDefects.filter((item) => item.severity === 'minor').length,
        },
      }
      send(res, 200, { ok: true, ...overview })
      return
    }

    if (method === 'GET' && path === '/qa/api/projects') {
      send(res, 200, { ok: true, items: await collect(projects) })
      return
    }

    if (method === 'POST' && path === '/qa/api/projects') {
      const input = projectCreate.safeParse(await readJson(req))
      if (!input.success) throw new HttpError(422, input.error.issues[0]?.message ?? '参数不合法')
      const all = await collect(projects)
      const at = nowIso()
      const id = formatId('PROJ', all.length + 1)
      const project: Project = {
        id,
        key: input.data.key,
        name: input.data.name,
        counters: {
          doc: 0, tp: 0, case: 0, mod: 0, br: 0, api: 0, env: 0,
          scenario: 0, run: 0, bug: 0, web: 0, fixture: 0, suite: 0, plan: 0, clar: 0, db: 0, flow: 0, perf: 0, device: 0, app: 0, exp: 0, sql: 0, pdata: 0, pplan: 0, pcoll: 0, aflow: 0, cspec: 0, csug: 0,
        },
        createdAt: at,
        updatedAt: at,
        createdBy: 'human',
      }
      await projects.put(id, project)
      send(res, 201, { ok: true, item: project })
      return
    }

    if (method === 'GET' && path === '/qa/api/workspace-registry') {
      const row = await domain.table<SettingsRow>('settings').get(REGISTERED_WORKSPACES_KEY)
      const ids = (row?.value as { workspaceIds?: unknown } | undefined)?.workspaceIds
      const initialized = Array.isArray(ids)
      send(res, 200, { ok: true, initialized, workspaceIds: initialized ? (ids as unknown[]).filter((v): v is string => typeof v === 'string') : [] })
      return
    }

    if (method === 'PUT' && path === '/qa/api/workspace-registry') {
      const input = registeredWorkspacesPut.safeParse(await readJson(req))
      if (!input.success) throw new HttpError(422, input.error.issues[0]?.message ?? '参数不合法')
      const workspaceIds = Array.from(new Set(input.data.workspaceIds))
      await domain.table<SettingsRow>('settings').put(REGISTERED_WORKSPACES_KEY, {
        key: REGISTERED_WORKSPACES_KEY,
        value: { workspaceIds, updatedAt: new Date().toISOString() },
      })
      send(res, 200, { ok: true, initialized: true, workspaceIds })
      return
    }

    if (method === 'GET' && path === '/qa/api/settings') {
      const settings = await getWorkspaceSettings(domain)
      send(res, 200, { ok: true, settings })
      return
    }

    if (method === 'PATCH' && path === '/qa/api/settings') {
      const input = workspaceSettingsPatch.safeParse(await readJson(req))
      if (!input.success) throw new HttpError(422, input.error.issues[0]?.message ?? '参数不合法')
      const unknownModules = Object.keys(input.data.modules ?? {}).filter((key) => !KNOWN_WORKSPACE_MODULE_KEY_SET.has(key))
      if (unknownModules.length > 0) {
        throw new HttpError(422, `未知的模块键：${unknownModules.join('、')}`)
      }
      const unknownSubmenus = Object.keys(input.data.submenus ?? {}).filter((key) => !KNOWN_WORKSPACE_SUBMENU_KEY_SET.has(key))
      if (unknownSubmenus.length > 0) {
        throw new HttpError(422, `未知的子菜单键：${unknownSubmenus.join('、')}`)
      }
      const current = await getWorkspaceSettings(domain)
      // 应用补丁：null 表示删除该键、回退默认（子菜单默认可见、模块默认开启）。
      const modules: Record<string, boolean> = { ...current.modules }
      for (const [key, value] of Object.entries(input.data.modules ?? {})) {
        if (value === null) delete modules[key]
        else modules[key] = value
      }
      for (const locked of LOCKED_MODULES) modules[locked] = true
      const submenus: Record<string, boolean> = { ...current.submenus }
      for (const [key, value] of Object.entries(input.data.submenus ?? {})) {
        if (value === null) delete submenus[key]
        else submenus[key] = value
      }
      // 只落库与默认值不同的差异项：true 键会被清理，避免关闭/开启父模块后残留（RI-settings-01）。
      const storedModules: Record<string, boolean> = {}
      for (const [key, value] of Object.entries(modules)) {
        if (value === false && !(LOCKED_MODULES as readonly string[]).includes(key)) storedModules[key] = false
      }
      const storedSubmenus: Record<string, boolean> = {}
      for (const [key, value] of Object.entries(submenus)) {
        if (value === false) storedSubmenus[key] = false
      }
      const settings: WorkspaceSettings = { modules: storedModules, submenus: storedSubmenus }
      await saveWorkspaceSettings(domain, settings)
      send(res, 200, { ok: true, settings: await getWorkspaceSettings(domain) })
      return
    }

    if (method === 'GET' && path === '/qa/api/function-modules') {
      const allRules = await collect(businessRules)
      const allCases = await collect(cases)
      const items = (await collect(functionModules))
        .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
        .map((module) => ({
          ...module,
          ruleCount: allRules.filter((rule) => rule.moduleId === module.id).length,
          caseCount: allCases.filter((item) => item.moduleId === module.id).length,
        }))
      send(res, 200, { ok: true, items })
      return
    }

    if (method === 'POST' && path === '/qa/api/function-modules') {
      const input = functionModuleCreate.safeParse(await readJson(req))
      if (!input.success) throw new HttpError(422, input.error.issues[0]?.message ?? '参数不合法')
      const name = input.data.name.trim()
      if (name.length === 0) throw new HttpError(422, '功能模块名称不能为空')
      const duplicate = (await collect(functionModules)).find((module) => module.name.trim() === name)
      if (duplicate) throw new HttpError(409, `功能模块名称已存在：${name}（${duplicate.id}），请换一个名称`)
      const at = nowIso()
      const id = await nextEntityId(domain, DEFAULT_PROJECT_ID, 'mod')
      const item: FunctionModule = {
        id,
        projectId: activeProjectId,
        name,
        description: input.data.description ?? '',
        status: 'draft',
        createdAt: at,
        updatedAt: at,
        createdBy: 'human',
      }
      await functionModules.put(id, item)
      send(res, 201, { ok: true, item })
      return
    }

    if (method === 'PATCH' && idMatch('/qa/api/function-modules')) {
      const id = idMatch('/qa/api/function-modules') as string
      const existing = await functionModules.get(id)
      if (!existing) throw new HttpError(404, `功能模块不存在：${id}`)
      const input = functionModulePatch.safeParse(await readJson(req))
      if (!input.success) throw new HttpError(422, input.error.issues[0]?.message ?? '参数不合法')
      if (input.data.name !== undefined) {
        const name = input.data.name.trim()
        if (name.length === 0) throw new HttpError(422, '功能模块名称不能为空')
        const duplicate = (await collect(functionModules)).find((module) => module.id !== id && module.name.trim() === name)
        if (duplicate) throw new HttpError(409, `功能模块名称已存在：${name}（${duplicate.id}），请换一个名称`)
      }
      const item: FunctionModule = { ...existing, ...input.data, updatedAt: nowIso() }
      await functionModules.put(id, item)
      send(res, 200, { ok: true, item })
      return
    }

    if (method === 'GET' && path === '/qa/api/business-rules') {
      const moduleId = url.searchParams.get('moduleId')
      const items = (await collect(businessRules))
        .filter((rule) => !moduleId || rule.moduleId === moduleId)
        .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
      send(res, 200, { ok: true, items })
      return
    }

    if (method === 'POST' && path === '/qa/api/business-rules') {
      const input = businessRuleCreate.safeParse(await readJson(req))
      if (!input.success) throw new HttpError(422, input.error.issues[0]?.message ?? '参数不合法')
      const at = nowIso()
      const id = await nextEntityId(domain, DEFAULT_PROJECT_ID, 'br')
      const item: BusinessRule = {
        id,
        projectId: activeProjectId,
        moduleId: input.data.moduleId ?? null,
        title: input.data.title,
        content: input.data.content ?? '',
        status: input.data.status ?? 'draft',
        createdAt: at,
        updatedAt: at,
        createdBy: 'human',
      }
      await businessRules.put(id, item)
      await recordGenerated('rule', [id])
      send(res, 201, { ok: true, item })
      return
    }

    if (method === 'DELETE' && (idMatch('/qa/api/business-rules') || idMatch('/qa/api/rules'))) {
      // #124：只删规则实体，不动生成记录、运行记录与产物文件。
      const id = (idMatch('/qa/api/business-rules') ?? idMatch('/qa/api/rules')) as string
      const existing = await businessRules.get(id)
      if (!existing) throw new HttpError(404, `业务规则不存在：${id}`)
      await businessRules.delete?.(id)
      send(res, 200, { ok: true, id })
      return
    }

    if (method === 'PATCH' && idMatch('/qa/api/business-rules')) {
      const id = idMatch('/qa/api/business-rules') as string
      const existing = await businessRules.get(id)
      if (!existing) throw new HttpError(404, `业务规则不存在：${id}`)
      const input = businessRulePatch.safeParse(await readJson(req))
      if (!input.success) throw new HttpError(422, input.error.issues[0]?.message ?? '参数不合法')
      const item: BusinessRule = { ...existing, ...input.data, updatedAt: nowIso() }
      await businessRules.put(id, item)
      send(res, 200, { ok: true, item })
      return
    }

    if (method === 'GET' && path === '/qa/api/case-specs') {
      const keyword = (url.searchParams.get('q') ?? '').trim().toLowerCase()
      const status = (url.searchParams.get('status') ?? '').trim()
      const lineage = (url.searchParams.get('lineage') ?? '').trim()
      let items = (await collect(caseSpecs)).sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
      if (keyword) items = items.filter((item) => `${item.title}\n${item.notes}`.toLowerCase().includes(keyword))
      if (status) items = items.filter((item) => item.status === status)
      if (lineage) items = items.filter((item) => item.lineage === lineage)
      send(res, 200, { ok: true, items })
      return
    }

    if (method === 'POST' && path === '/qa/api/case-specs') {
      const rawBody = (await readJson(req)) as Record<string, unknown>
      const input = caseSpecCreate.safeParse(rawBody)
      if (!input.success) throw new HttpError(422, input.error.issues[0]?.message ?? '参数不合法')
      const at = nowIso()
      const id = await nextEntityId(domain, DEFAULT_PROJECT_ID, 'cspec')
      const lineage = input.data.lineage ?? id
      const sameLineage = (await collect(caseSpecs)).filter((item) => item.lineage === lineage)
      if (input.data.lineage && sameLineage.length === 0) {
        throw new HttpError(422, `用例规范谱系不存在：${lineage}`)
      }
      const version = sameLineage.reduce((max, item) => Math.max(max, item.version), 0) + 1
      const fields = caseSpecFieldSet.parse({})
      applyCaseSpecFieldPatch(fields, rawBody.fields)
      const item: CaseSpec = {
        id,
        projectId: activeProjectId,
        lineage,
        version,
        title: input.data.title,
        status: 'draft',
        source: input.data.source ?? 'manual',
        sourceFiles: input.data.sourceFiles ?? [],
        notes: input.data.notes ?? '',
        confidence: input.data.confidence ?? null,
        fields,
        createdAt: at,
        updatedAt: at,
        createdBy: 'human',
      }
      await caseSpecs.put(id, item)
      send(res, 201, { ok: true, item })
      return
    }

    // #101：AI 从团队样例用例中提炼规范草案（只返回草案，不落库；确认由页面走创建+确认接口）。
    if (method === 'POST' && path === '/qa/api/case-specs/parse') {
      const input = caseSpecParseRequest.safeParse(await readJson(req))
      if (!input.success) throw new HttpError(422, input.error.issues[0]?.message ?? '参数不合法')
      if (!ctx.llm || !ctx.agentDefaultModel) {
        throw new HttpError(503, '当前宿主未提供 llm/agentDefaultModel 服务，无法解析用例规范')
      }
      const selection = ctx.agentDefaultModel.currentSelection()
      if (!selection?.provider || !selection?.model) {
        throw new HttpError(503, '未配置默认模型，请先在 DSH 设置中选择模型后再试')
      }
      const samples = input.data.files.map((file) => ({ name: file.name, content: file.content.slice(0, 12000) }))
      const fieldHints = CASE_SPEC_FIELD_KEYS.map((key) => `${key}（${CASE_SPEC_FIELD_LABELS[key]}）`).join('、')
      const system =
        '你是一名资深测试架构师，负责从团队提供的样例用例中提炼可复用的用例规范。只输出一个 JSON 对象，不要 Markdown 代码围栏、不要额外解释；不要编造样例里不存在的约定，无法判断的字段给空规则。'
      const prompt = [
        '请阅读下面这些团队样例用例，提炼一份可执行的团队用例规范草案。',
        '要求：',
        `1. 输出字段必须且仅包含这些键：${fieldHints}；每个字段给出 rule（一句话可执行的规则，中文）与 sample（样例中对应的示例摘录，尽量短）。`,
        '2. 规范要能直接用于评审新用例，规则需可判定（避免「尽量」「合理」这类模糊表述）。',
        '3. confidence 取 0-1：样例覆盖越充分越高；证据不足时给低置信度。',
        '4. evidence 数组逐条引用文件与原文摘录（每条不超过 200 字），引用必须来自样例原文。',
        '5. 只输出 JSON：{"title":"团队用例规范","notes":"可选补充说明","confidence":0.8,"fields":{"title":{"rule":"...","sample":"..."}},"evidence":[{"field":"title","file":"a.md","excerpt":"..."}]}',
        input.data.title ? `规范标题建议：${input.data.title}` : '',
        '',
        '样例文件：',
        JSON.stringify(samples, null, 2),
      ]
        .filter((line) => line !== '')
        .join('\n')
      const draft = await callModelForJson({
        selection: { provider: selection.provider, model: selection.model },
        system,
        prompt,
        temperature: 0,
        schema: caseSpecDraftSchema,
        label: '用例规范',
      })
      send(res, 200, { ok: true, draft, model: `${selection.provider}/${selection.model}` })
      return
    }

    if (method === 'POST' && /^\/qa\/api\/case-specs\/[^/]+\/confirm$/.test(path)) {
      const id = decodeURIComponent(path.split('/')[4] ?? '')
      const existing = await caseSpecs.get(id)
      if (!existing) throw new HttpError(404, `用例规范不存在：${id}`)
      if (existing.status !== 'draft') throw new HttpError(409, `用例规范 ${id} 已确认，无需重复确认`)
      const item: CaseSpec = { ...existing, status: 'confirmed', updatedAt: nowIso() }
      await caseSpecs.put(id, item)
      send(res, 200, { ok: true, item })
      return
    }

    if (method === 'POST' && /^\/qa\/api\/case-specs\/[^/]+\/regenerate$/.test(path)) {
      const id = decodeURIComponent(path.split('/')[4] ?? '')
      const spec = await caseSpecs.get(id)
      if (!spec) throw new HttpError(404, `用例规范不存在：${id}`)
      if (spec.status !== 'confirmed') {
        throw new HttpError(422, `用例规范 ${id} 尚未确认，不能作为批量重新生成的目标版本；请先确认后再执行`)
      }
      const input = caseSpecRegenerateRequest.safeParse(await readJson(req))
      if (!input.success) throw new HttpError(422, input.error.issues[0]?.message ?? '参数不合法')
      const scopeIds = new Set(input.data.ids)
      const allCases = await collect(cases)
      const allSpecs = await collect(caseSpecs)
      const specById = new Map(allSpecs.map((item) => [item.id, item]))
      const existingSuggestions = await collect(caseSpecSuggestions)
      let scopeCases: TestCase[] = []
      if (input.data.scopeKind === 'case') {
        scopeCases = allCases.filter((item) => scopeIds.has(item.id))
      } else if (input.data.scopeKind === 'module') {
        scopeCases = allCases.filter((item) => item.moduleId !== null && scopeIds.has(item.moduleId))
      } else {
        scopeCases = allCases.filter((item) => item.testPointId !== null && scopeIds.has(item.testPointId))
      }
      scopeCases.sort((a, b) => a.id.localeCompare(b.id))
      const limit = Math.min(input.data.limit, 100)
      const selected = scopeCases.slice(0, limit)
      const impact = {
        scopeCount: scopeCases.length,
        considering: selected.length,
        skippedConfirmed: 0,
        aligned: 0,
        alreadySuggested: 0,
        willCreate: 0,
      }
      const items: CaseSpecSuggestion[] = []
      for (const testCase of selected) {
        if (testCase.status === 'confirmed') {
          impact.skippedConfirmed += 1
          continue
        }
        const fromSpec = testCase.caseSpecId ? specById.get(testCase.caseSpecId) ?? null : null
        const changes: CaseSpecSuggestion['changes'] = []
        for (const key of CASE_SPEC_FIELD_KEYS) {
          const before = fromSpec?.fields?.[key]
          const after = spec.fields[key]
          const beforeRule = (before?.rule ?? '').trim()
          const afterRule = (after.rule ?? '').trim()
          const parts: string[] = []
          if (beforeRule !== afterRule) {
            parts.push(`规则：${beforeRule || '（空）'} → ${afterRule || '（空）'}`)
          }
          if (Boolean(before?.required) !== Boolean(after.required)) {
            parts.push(after.required ? '新规范要求必填' : '新规范取消必填')
          }
          if (parts.length > 0) {
            changes.push({
              field: key,
              label: CASE_SPEC_FIELD_LABELS[key],
              reason: parts.join('；').slice(0, 1800),
            })
          }
        }
        if (changes.length === 0) {
          impact.aligned += 1
          continue
        }
        const dup = existingSuggestions.find(
          (item) => item.caseId === testCase.id && item.specId === spec.id && item.status === 'pending',
        )
        if (dup) {
          impact.alreadySuggested += 1
          if (items.length < 100) items.push(dup)
          continue
        }
        impact.willCreate += 1
        if (input.data.dryRun) continue
        const at = nowIso()
        const sid = await nextEntityId(domain, DEFAULT_PROJECT_ID, 'csug')
        const created: CaseSpecSuggestion = {
          id: sid,
          projectId: activeProjectId,
          specId: spec.id,
          specVersion: spec.version,
          caseId: testCase.id,
          fromSpecId: testCase.caseSpecId,
          fromVersion: testCase.caseSpecVersion,
          status: 'pending',
          changes,
          failureReason: '',
          createdAt: at,
          updatedAt: at,
          createdBy: 'human',
        }
        await caseSpecSuggestions.put(sid, created)
        items.push(created)
      }
      send(res, 200, {
        ok: true,
        dryRun: input.data.dryRun,
        spec: { id: spec.id, version: spec.version, title: spec.title },
        impact,
        items,
      })
      return
    }

    if (method === 'GET' && path === '/qa/api/case-spec-suggestions') {
      const specId = url.searchParams.get('specId')
      const status = url.searchParams.get('status')
      let items = await collect(caseSpecSuggestions)
      if (specId) items = items.filter((item) => item.specId === specId)
      if (status) items = items.filter((item) => item.status === status)
      items.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
      send(res, 200, { ok: true, items })
      return
    }

    if (method === 'POST' && path === '/qa/api/case-spec-suggestions/apply') {
      const input = caseSpecSuggestionApply.safeParse(await readJson(req))
      if (!input.success) throw new HttpError(422, input.error.issues[0]?.message ?? '参数不合法')
      const applied: string[] = []
      const failed: Array<{ id: string; reason: string }> = []
      for (const suggestionId of input.data.ids) {
        const suggestion = await caseSpecSuggestions.get(suggestionId)
        if (!suggestion) {
          failed.push({ id: suggestionId, reason: '建议不存在' })
          continue
        }
        if (suggestion.status !== 'pending' && suggestion.status !== 'failed') {
          failed.push({ id: suggestionId, reason: `当前状态为 ${suggestion.status}，不可重复处理` })
          continue
        }
        if (input.data.action === 'ignore') {
          await caseSpecSuggestions.put(suggestionId, {
            ...suggestion,
            status: 'ignored',
            updatedAt: nowIso(),
          })
          applied.push(suggestionId)
          continue
        }
        const testCase = await cases.get(suggestion.caseId)
        if (!testCase) {
          await caseSpecSuggestions.put(suggestionId, {
            ...suggestion,
            status: 'failed',
            failureReason: `用例不存在：${suggestion.caseId}，无法应用规范版本`,
            updatedAt: nowIso(),
          })
          failed.push({ id: suggestionId, reason: `用例不存在：${suggestion.caseId}` })
          continue
        }
        if (testCase.status === 'confirmed') {
          await caseSpecSuggestions.put(suggestionId, {
            ...suggestion,
            status: 'skipped',
            failureReason: '用例已人工确认，不覆盖；如需调整请先在用例详情中改为草稿',
            updatedAt: nowIso(),
          })
          failed.push({ id: suggestionId, reason: '用例已人工确认，不覆盖' })
          continue
        }
        const targetSpec = await caseSpecs.get(suggestion.specId)
        const updated: TestCase = {
          ...testCase,
          caseSpecId: suggestion.specId,
          caseSpecVersion: suggestion.specVersion,
          caseSpecCoveredFields: coveredCaseSpecFields(targetSpec),
          updatedAt: nowIso(),
        }
        await cases.put(updated.id, updated)
        await caseSpecSuggestions.put(suggestionId, {
          ...suggestion,
          status: 'accepted',
          failureReason: '',
          updatedAt: nowIso(),
        })
        applied.push(suggestionId)
      }
      send(res, 200, { ok: true, applied, failed })
      return
    }

    if (method === 'POST' && /^\/qa\/api\/case-spec-suggestions\/[^/]+\/retry$/.test(path)) {
      const id = decodeURIComponent(path.split('/')[4] ?? '')
      const suggestion = await caseSpecSuggestions.get(id)
      if (!suggestion) throw new HttpError(404, `规范建议不存在：${id}`)
      if (suggestion.status !== 'failed') {
        throw new HttpError(409, `规范建议 ${id} 当前状态为 ${suggestion.status}，只有失败项可以重试`)
      }
      const item: CaseSpecSuggestion = { ...suggestion, status: 'pending', failureReason: '', updatedAt: nowIso() }
      await caseSpecSuggestions.put(id, item)
      send(res, 200, { ok: true, item })
      return
    }

    if (method === 'GET' && idMatch('/qa/api/case-specs')) {
      const id = idMatch('/qa/api/case-specs') as string
      const item = await caseSpecs.get(id)
      if (!item) throw new HttpError(404, `用例规范不存在：${id}`)
      send(res, 200, { ok: true, item })
      return
    }

    if (method === 'PATCH' && idMatch('/qa/api/case-specs')) {
      const id = idMatch('/qa/api/case-specs') as string
      const existing = await caseSpecs.get(id)
      if (!existing) throw new HttpError(404, `用例规范不存在：${id}`)
      if (existing.status !== 'draft') {
        throw new HttpError(409, `用例规范 ${id} 已确认，不可直接编辑；请基于它新建草稿版本`)
      }
      const rawBody = (await readJson(req)) as Record<string, unknown>
      const input = caseSpecPatch.safeParse(rawBody)
      if (!input.success) throw new HttpError(422, input.error.issues[0]?.message ?? '参数不合法')
      const fields = { ...existing.fields }
      applyCaseSpecFieldPatch(fields, rawBody.fields)
      const item: CaseSpec = {
        ...existing,
        title: input.data.title ?? existing.title,
        sourceFiles: input.data.sourceFiles ?? existing.sourceFiles,
        notes: input.data.notes ?? existing.notes,
        confidence: input.data.confidence === undefined ? existing.confidence : input.data.confidence,
        fields,
        updatedAt: nowIso(),
      }
      await caseSpecs.put(id, item)
      send(res, 200, { ok: true, item })
      return
    }

    if (method === 'GET' && path === '/qa/api/docs') {
      const keyword = (url.searchParams.get('q') ?? '').trim().toLowerCase()
      let items = (await collect(docs)).sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
      if (keyword) {
        items = items.filter((item) => `${item.title}\n${item.content}`.toLowerCase().includes(keyword))
      }
      send(res, 200, { ok: true, items })
      return
    }

    if (method === 'POST' && path === '/qa/api/docs') {
      const input = docCreate.safeParse(await readJson(req))
      if (!input.success) throw new HttpError(422, input.error.issues[0]?.message ?? '参数不合法')
      const designPlatform = input.data.designPlatform ?? null
      if (input.data.sourceType === 'design' || input.data.format === 'design') {
        if (!designPlatform) throw new HttpError(422, '登记设计稿时必须提供设计平台（figma/lanhu/other）')
        if ((input.data.sourceFiles ?? []).length === 0) throw new HttpError(422, '设计稿需至少提供链接或导出素材文件；请上传 PNG/PDF/JSON 导出文件或登记设计稿链接')
      }
      const at = nowIso()
      const id = await nextEntityId(domain, DEFAULT_PROJECT_ID, 'doc')
      const doc: Doc = {
        id,
        projectId: activeProjectId,
        title: input.data.title,
        content: input.data.content ?? '',
        format: input.data.format ?? 'md',
        source: input.data.source ?? 'paste',
        status: 'draft',
        sourceType: input.data.sourceType ?? 'paste',
        sourceFiles: input.data.sourceFiles ?? [],
        designPlatform,
        normalized: {},
        normalizeStatus: 'draft',
        isIteration: input.data.isIteration ?? false,
        version: 0,
        sourceDocId: input.data.sourceDocId ?? null,
        createdAt: at,
        updatedAt: at,
        createdBy: 'human',
      }
      await docs.put(id, doc)
      send(res, 201, { ok: true, item: doc })
      return
    }

    if (method === 'POST' && path === '/qa/api/docs/import') {
      const body = (await readJson(req)) as { fileName?: unknown; base64?: unknown }
      const fileName = typeof body.fileName === 'string' ? body.fileName.trim() : ''
      const ext = fileName.includes('.') ? fileName.slice(fileName.lastIndexOf('.')).toLowerCase() : ''
      if (!['.md', '.markdown', '.txt', '.json', '.yaml', '.yml', '.docx', '.pdf'].includes(ext)) {
        throw new HttpError(422, `不支持的文件格式${ext ? '：' + ext : ''}，仅支持 .md / .markdown / .txt / .json / .yaml / .yml / .docx / .pdf；图片请用「上传图片」，外部链接请用「登记链接」`)
      }
      if (typeof body.base64 !== 'string' || body.base64.trim().length === 0) {
        throw new HttpError(422, '缺少文件内容（base64）')
      }
      if (body.base64.length > 8 * 1024 * 1024) throw new HttpError(413, '上传文件过大（上限约 6MB）')
      let buffer: Buffer
      try {
        buffer = Buffer.from(body.base64, 'base64')
      } catch {
        throw new HttpError(422, '文件内容不是合法的 base64')
      }
      if (buffer.length === 0) throw new HttpError(422, '上传文件为空')
      const lower = fileName.toLowerCase()
      let format: 'md' | 'txt' | 'json' | 'yaml' | 'docx' | 'pdf' = 'txt'
      let content = ''
      let sourceType: 'file' | 'pdf' = 'file'
      if (lower.endsWith('.pdf') || isPdfFileName(fileName)) {
        format = 'pdf'
        sourceType = 'pdf'
        try {
          content = extractPdfText(buffer)
        } catch (error) {
          if (error instanceof PdfError) throw new HttpError(422, error.message)
          throw new HttpError(422, 'PDF 解析失败，请确认文件可正常打开后重试')
        }
      } else if (lower.endsWith('.docx') || isDocxFileName(fileName)) {
        format = 'docx'
        try {
          content = extractDocxText(buffer)
        } catch (error) {
          throw new HttpError(422, error instanceof Error ? error.message : 'DOCX 解析失败')
        }
      } else {
        content = buffer.toString('utf8')
        if (content.includes('\u0000')) throw new HttpError(422, '文件看起来是二进制格式，仅支持 .md/.txt/.json/.yaml/.docx/.pdf；图片请用「上传图片」')
        if (lower.endsWith('.md') || lower.endsWith('.markdown')) format = 'md'
        else if (lower.endsWith('.json')) format = 'json'
        else if (lower.endsWith('.yaml') || lower.endsWith('.yml')) format = 'yaml'
      }
      if (content.trim().length === 0) throw new HttpError(422, '文档中没有可导入的文字内容')
      if (content.length > 200_000) throw new HttpError(422, `文档正文过长（${content.length} 字符，上限 200000）`)
      const duplicate = (await collect(docs)).find((item) => item.content === content)
      if (duplicate) throw new HttpError(409, `该文档已存在（${duplicate.id}），未重复导入`)
      const bareName = fileName.replace(/\.[^.]+$/, '').trim()
      const title = (bareName.length > 0 ? bareName : '导入文档').slice(0, 200)
      const at = nowIso()
      const id = await nextEntityId(domain, DEFAULT_PROJECT_ID, 'doc')
      const doc: Doc = {
        id,
        projectId: activeProjectId,
        title,
        content,
        format,
        source: 'file',
        status: 'draft',
        sourceType,
        sourceFiles: [fileName],
        normalized: {},
        normalizeStatus: 'draft',
        isIteration: false,
        version: 0,
        sourceDocId: null,
        createdAt: at,
        updatedAt: at,
        createdBy: 'human',
      }
      await docs.put(id, doc)
      send(res, 201, { ok: true, item: doc })
      return
    }

    if (method === 'POST' && /^\/qa\/api\/docs\/[^/]+\/normalize\/confirm$/.test(path)) {
      const id = path.split('/')[4] as string
      const existing = await docs.get(id)
      if (!existing) throw new HttpError(404, `文档不存在：${id}`)
      if (existing.normalizeStatus === 'confirmed') {
        throw new HttpError(409, '规范化结果已确认；如需修改请先保存草稿，再重新确认')
      }
      const normalized = existing.normalized ?? {}
      const hasContent = Object.values(normalized).some((section) => (section?.text ?? '').trim().length > 0)
      if (!hasContent) throw new HttpError(422, '规范化结果为空：请先填写或导入章节内容再确认')
      const item: Doc = { ...existing, normalizeStatus: 'confirmed', version: existing.version + 1, updatedAt: nowIso() }
      await docs.put(id, item)
      send(res, 200, { ok: true, item })
      return
    }

    if (method === 'POST' && /^\/qa\/api\/docs\/[^/]+\/normalize$/.test(path)) {
      const id = path.split('/')[4] as string
      const existing = await docs.get(id)
      if (!existing) throw new HttpError(404, `文档不存在：${id}`)
      const input = docNormalizeSave.safeParse(await readJson(req))
      if (!input.success) throw new HttpError(422, input.error.issues[0]?.message ?? '参数不合法')
      const item: Doc = { ...existing, normalized: input.data.normalized, normalizeStatus: 'draft', updatedAt: nowIso() }
      await docs.put(id, item)
      send(res, 200, { ok: true, item })
      return
    }

    if (method === 'GET' && idMatch('/qa/api/docs')) {
      const id = idMatch('/qa/api/docs') as string
      const item = await docs.get(id)
      if (!item) throw new HttpError(404, `文档不存在：${id}`)
      send(res, 200, { ok: true, item })
      return
    }

    if (method === 'PATCH' && idMatch('/qa/api/docs')) {
      const id = idMatch('/qa/api/docs') as string
      const existing = await docs.get(id)
      if (!existing) throw new HttpError(404, `文档不存在：${id}`)
      const input = docPatch.safeParse(await readJson(req))
      if (!input.success) throw new HttpError(422, input.error.issues[0]?.message ?? '参数不合法')
      const item: Doc = { ...existing, ...input.data, updatedAt: nowIso() }
      await docs.put(id, item)
      send(res, 200, { ok: true, item })
      return
    }

    if (method === 'DELETE' && idMatch('/qa/api/docs')) {
      const id = idMatch('/qa/api/docs') as string
      const existing = await docs.get(id)
      if (!existing) throw new HttpError(404, `文档不存在：${id}`)
      const linked = (await collect(testpoints)).filter((item) => item.docId === id)
      if (linked.length > 0) {
        throw new HttpError(409, `文档正被测试点引用：${linked.map((item) => item.id).join('、')}，请先解除引用后再删除`)
      }
      await docs.delete?.(id)
      send(res, 200, { ok: true, id })
      return
    }

    if (method === 'GET' && path === '/qa/api/testpoints') {
      send(res, 200, { ok: true, items: (await collect(testpoints)).sort((a, b) => b.updatedAt.localeCompare(a.updatedAt)) })
      return
    }

    if (method === 'POST' && path === '/qa/api/testpoints') {
      const input = testPointCreate.safeParse(await readJson(req))
      if (!input.success) throw new HttpError(422, input.error.issues[0]?.message ?? '参数不合法')
      const at = nowIso()
      const id = await nextEntityId(domain, DEFAULT_PROJECT_ID, 'tp')
      const tp: TestPoint = {
        id,
        projectId: activeProjectId,
        docId: input.data.docId ?? null,
        moduleId: input.data.moduleId ?? null,
        title: input.data.title,
        category: input.data.category ?? 'functional',
        priority: input.data.priority ?? 'P2',
        description: input.data.description ?? '',
        status: 'draft',
        createdAt: at,
        updatedAt: at,
        createdBy: 'human',
      }
      await testpoints.put(id, tp)
      await recordGenerated('point', [id])
      send(res, 201, { ok: true, item: tp })
      return
    }

    if (method === 'PATCH' && (path === '/qa/api/testpoints/bulk' || path === '/qa/api/cases/bulk')) {
      const input = bulkStatusRequest.safeParse(await readJson(req))
      if (!input.success) throw new HttpError(422, input.error.issues[0]?.message ?? '参数不合法')
      let updated = 0
      if (path.includes('testpoints')) {
        for (const id of input.data.ids) {
          const existing = await testpoints.get(id)
          if (!existing) continue
          await testpoints.put(id, { ...existing, status: input.data.status, updatedAt: nowIso() })
          updated += 1
        }
      } else {
        for (const id of input.data.ids) {
          const existing = await cases.get(id)
          if (!existing) continue
          await cases.put(id, { ...existing, status: input.data.status, updatedAt: nowIso() })
          updated += 1
        }
      }
      send(res, 200, { ok: true, updated, requested: input.data.ids.length })
      return
    }

    if (method === 'PATCH' && idMatch('/qa/api/testpoints')) {
      const id = idMatch('/qa/api/testpoints') as string
      const existing = await testpoints.get(id)
      if (!existing) throw new HttpError(404, `测试点不存在：${id}`)
      const input = testPointPatch.safeParse(await readJson(req))
      if (!input.success) throw new HttpError(422, input.error.issues[0]?.message ?? '参数不合法')
      const item: TestPoint = { ...existing, ...input.data, updatedAt: nowIso() }
      await testpoints.put(id, item)
      send(res, 200, { ok: true, item })
      return
    }

    if (method === 'GET' && path === '/qa/api/cases') {
      const all = (await collect(cases)).sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
      send(res, 200, { ok: true, items: all, total: all.length })
      return
    }

    if (method === 'POST' && path === '/qa/api/cases') {
      const input = testCaseCreate.safeParse(await readJson(req))
      if (!input.success) throw new HttpError(422, input.error.issues[0]?.message ?? '参数不合法')
      const at = nowIso()
      const id = await nextEntityId(domain, DEFAULT_PROJECT_ID, 'case')
      const item: TestCase = {
        id,
        projectId: activeProjectId,
        testPointId: input.data.testPointId ?? null,
        moduleId: input.data.moduleId ?? null,
        interfaceId: input.data.interfaceId ?? null,
        scenarioId: input.data.scenarioId ?? null,
        caseSpecId: input.data.caseSpecId ?? null,
        caseSpecVersion: input.data.caseSpecVersion ?? 0,
        caseSpecCoveredFields: input.data.caseSpecCoveredFields ?? [],
        title: input.data.title,
        kind: input.data.kind ?? 'manual',
        priority: input.data.priority ?? 'P2',
        steps: input.data.steps ?? [],
        status: 'draft',
        review: 'pending',
        createdAt: at,
        updatedAt: at,
        createdBy: 'human',
      }
      await cases.put(id, item)
      send(res, 201, { ok: true, item })
      return
    }

    /* 批量操作撤销（#90）：按前端快照回写 status / review / updatedAt，仅用于最近一次批量操作。 */
    if (method === 'POST' && path === '/qa/api/cases/restore') {
      const input = testCaseRestore.safeParse(await readJson(req))
      if (!input.success) throw new HttpError(422, input.error.issues[0]?.message ?? '参数不合法')
      const restored: string[] = []
      const failures: Array<{ id: string; reason: string }> = []
      for (const entry of input.data.items) {
        const existing = await cases.get(entry.id)
        if (!existing) {
          failures.push({ id: entry.id, reason: '用例不存在' })
          continue
        }
        const item: TestCase = {
          ...existing,
          status: entry.status,
          review: entry.review,
          updatedAt: entry.updatedAt ?? existing.updatedAt,
        }
        await cases.put(entry.id, item)
        restored.push(entry.id)
      }
      send(res, 200, { ok: true, restored: restored.length, failures })
      return
    }

    if (method === 'PATCH' && idMatch('/qa/api/cases')) {
      const id = idMatch('/qa/api/cases') as string
      const existing = await cases.get(id)
      if (!existing) throw new HttpError(404, `用例不存在：${id}`)
      const input = testCasePatch.safeParse(await readJson(req))
      if (!input.success) throw new HttpError(422, input.error.issues[0]?.message ?? '参数不合法')
      const item: TestCase = { ...existing, ...input.data, updatedAt: nowIso() }
      await cases.put(id, item)
      send(res, 200, { ok: true, item })
      return
    }

    if (method === 'DELETE' && idMatch('/qa/api/cases')) {
      const id = idMatch('/qa/api/cases') as string
      const existing = await cases.get(id)
      if (!existing) throw new HttpError(404, `用例不存在：${id}`)
      await cases.delete?.(id)
      send(res, 200, { ok: true, id })
      return
    }

    /* ---------- M2：接口 ---------- */

    if (method === 'GET' && path === '/qa/api/interfaces') {
      const moduleFilter = url.searchParams.get('module')
      const statusFilter = url.searchParams.get('status')
      const items = (await collect(interfaces))
        .filter((item) => (!moduleFilter || item.module === moduleFilter) && (!statusFilter || item.status === statusFilter))
        .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
      send(res, 200, { ok: true, items })
      return
    }

    if (method === 'POST' && path === '/qa/api/uploads') {
      const body = (await readJson(req, 12_000_000)) as {
        fileName?: unknown
        content?: unknown
        encoding?: unknown
      }
      const rawName = typeof body.fileName === 'string' ? body.fileName.trim() : ''
      if (!rawName) throw new HttpError(422, '缺少文件名 fileName')
      if (typeof body.content !== 'string') throw new HttpError(422, '缺少文件内容 content')
      const encoding = body.encoding === 'base64' ? 'base64' : 'utf8'
      const safeName = basename(rawName).replace(/[^a-zA-Z0-9._\-\u4e00-\u9fa5]/g, '_').slice(0, 120) || 'document.txt'
      // #122：上传原件与运行产物同根，落在 <产物根>/uploads/，可随工作区一起归档；
      // 目录不可写或越界时回退系统临时目录，保证上传不中断。
      const uploadRoot = await resolveArtifactPaths(activeProjectId)
        .then((paths) => paths.root)
        .catch(() => artifactsRoot())
      let uploadDir: string
      try {
        uploadDir = await prepareArtifactDir(uploadRoot, 'uploads')
      } catch {
        uploadDir = join(tmpdir(), 'dsh-testpilot-uploads')
        await mkdir(uploadDir, { recursive: true, mode: 0o700 })
      }
      const filePath = join(uploadDir, `${Date.now()}-${randomBytes(4).toString('hex')}-${safeName}`)
      const buf = encoding === 'base64' ? Buffer.from(body.content, 'base64') : Buffer.from(body.content, 'utf8')
      await writeFile(filePath, buf, { mode: 0o600 })
      send(res, 201, { ok: true, fileName: safeName, filePath, size: buf.byteLength })
      return
    }

    if (method === 'POST' && path === '/qa/api/interfaces/import') {
      const rawBody = (await readJson(req, 2_000_000)) as { content?: unknown; filePath?: unknown; fileName?: unknown }
      let rawContent = typeof rawBody.content === 'string' ? rawBody.content : ''
      if (!rawContent && typeof rawBody.filePath === 'string' && rawBody.filePath.trim()) {
        try {
          rawContent = await readFile(rawBody.filePath.trim(), 'utf8')
        } catch (error) {
          throw new HttpError(422, `无法读取文件：${error instanceof Error ? error.message : String(error)}`)
        }
      }
      const input = interfaceImport.safeParse({ content: rawContent })
      if (!input.success) throw new HttpError(422, input.error.issues[0]?.message ?? '参数不合法')
      const rawFileName =
        typeof rawBody.fileName === 'string' && rawBody.fileName.trim()
          ? basename(rawBody.fileName.trim())
          : typeof rawBody.filePath === 'string' && rawBody.filePath.trim()
            ? basename(rawBody.filePath.trim()).replace(/^\d+-[0-9a-f]+-/, '')
            : ''
      const fileName = rawFileName.slice(0, 200)
      const postmanDocument = isPostmanCollection(input.data.content)
      let parsed: ReturnType<typeof parseOpenApi>
      try {
        parsed = postmanDocument
          ? parsePostmanCollection(input.data.content, { fileName })
          : parseOpenApi(input.data.content, { fileName })
      } catch (error) {
        throw new HttpError(422, error instanceof Error ? error.message : String(error))
      }
      const existing = await collect(interfaces)
      const existingByKey = new Map<string, Interface>(existing.map((item) => [`${item.method} ${item.path}`, item]))
      const seen = new Set(existingByKey.keys())
      const created: Interface[] = []
      let enriched = 0
      for (const item of parsed.interfaces) {
        const key = `${item.method} ${item.path}`
        const duplicate = existingByKey.get(key)
        if (duplicate) {
          // 已存在的接口：补全依赖图谱字段与请求体示例（只在原值为空时写入，避免覆盖人工维护）。
          const fillParams = duplicate.params.length === 0 && item.params.length > 0
          const fillResponseFields = duplicate.responseFields.length === 0 && item.responseFields.length > 0
          const fillBody = duplicate.body.trim() === '' && (item.body ?? '').trim() !== ''
          const fillHeaders = Object.keys(duplicate.headers).length === 0 && Object.keys(item.headers ?? {}).length > 0
          const fillDocSource = duplicate.docSource === null && item.docSource !== undefined
          const fillResponseExamples =
            duplicate.responseExamples.length === 0 && (item.responseExamples ?? []).length > 0
          const fillContentType =
            (duplicate.contentType === undefined || duplicate.contentType === 'application/json') &&
            item.contentType !== undefined &&
            item.contentType !== 'application/json'
          const fillFormData = duplicate.formData.length === 0 && (item.formData ?? []).length > 0
          const incomingErrorCodes = item.errorCodes ?? []
          const syncErrorCodes =
            incomingErrorCodes.length > 0 && JSON.stringify(duplicate.errorCodes ?? []) !== JSON.stringify(incomingErrorCodes)
          if (fillParams || fillResponseFields || fillBody || fillHeaders || fillDocSource || fillResponseExamples || fillContentType || fillFormData || syncErrorCodes) {
            const next: Interface = {
              ...duplicate,
              params: fillParams ? item.params : duplicate.params,
              responseFields: fillResponseFields ? item.responseFields : duplicate.responseFields,
              body: fillBody ? (item.body as string) : duplicate.body,
              headers: fillHeaders ? (item.headers as Record<string, string>) : duplicate.headers,
              docSource: fillDocSource ? (item.docSource as Interface['docSource']) : duplicate.docSource,
              responseExamples: fillResponseExamples
                ? (item.responseExamples as string[])
                : duplicate.responseExamples,
              contentType: fillContentType ? (item.contentType as string) : duplicate.contentType,
              formData: fillFormData ? (item.formData as Interface['formData']) : duplicate.formData,
              errorCodes: syncErrorCodes ? incomingErrorCodes : duplicate.errorCodes,
              updatedAt: nowIso(),
            }
            await interfaces.put(next.id, next)
            enriched += 1
          }
          continue
        }
        if (seen.has(key)) continue
        seen.add(key)
        const at = nowIso()
        const id = await nextEntityId(domain, DEFAULT_PROJECT_ID, 'api')
        const api: Interface = {
          id,
          projectId: activeProjectId,
          name: item.name,
          method: item.method,
          path: item.path,
          module: item.module,
          summary: item.summary,
          headers: item.headers ?? {},
          body: item.body ?? '',
          assertions: [],
          extracts: [],
          params: item.params,
          responseFields: item.responseFields,
          docSource: item.docSource ?? null,
          responseExamples: item.responseExamples ?? [],
          errorCodes: item.errorCodes ?? [],
          contentType: item.contentType ?? 'application/json',
          formData: item.formData ?? [],
          source: 'openapi',
          status: 'draft',
          createdAt: at,
          updatedAt: at,
          createdBy: 'human',
        }
        await interfaces.put(id, api)
        created.push(api)
      }
      // 导入后清理指向已不存在接口的依赖映射，避免删除/重建接口后留下悬空引用。
      let cleanedMappings = 0
      const mappingTable = tableOf<DependencyMappingRecord>('dependencymaps')
      for (const mapping of await collect(mappingTable)) {
        const [source, target] = await Promise.all([
          interfaces.get(mapping.sourceInterfaceId),
          interfaces.get(mapping.targetInterfaceId),
        ])
        if (!source || !target) {
          await mappingTable.delete?.(mapping.id)
          cleanedMappings += 1
        }
      }
      // #120：导入结果落一条记录，供接口管理回看历史；数字与接口返回保持同一口径，不做二次加工。
      const importRecord: ImportRecord = {
        // 毫秒级时间戳会撞号（连续两次导入落在同一毫秒），补两位随机后缀保证唯一。
        id: `IMP-${Date.now().toString(36).toUpperCase()}${randomBytes(2).toString('hex').toUpperCase()}`,
        projectId: activeProjectId,
        title: parsed.title,
        version: parsed.version,
        fileName,
        source: postmanDocument ? 'postman' : 'openapi',
        imported: created.length,
        enriched,
        skippedExisting: parsed.interfaces.length - created.length,
        skipped: parsed.skipped,
        cleanedMappings,
        createdAt: nowIso(),
        createdBy: req.headers['x-qa-session'] ? 'ai' : 'human',
      }
      await importRecords.put(importRecord.id, importRecord)
      send(res, 200, {
        ok: true,
        title: parsed.title,
        version: parsed.version,
        imported: created.length,
        enriched,
        skippedExisting: parsed.interfaces.length - created.length,
        skipped: parsed.skipped,
        cleanedMappings,
        items: created,
        record: importRecord,
      })
      return
    }

    if (method === 'GET' && path === '/qa/api/imports') {
      const limit = Math.min(Math.max(Number(url.searchParams.get('limit') ?? 30) || 30, 1), 100)
      const items = (await collect(importRecords))
        .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
        .slice(0, limit)
      send(res, 200, { ok: true, items })
      return
    }

    if (method === 'DELETE' && idMatch('/qa/api/imports')) {
      // #123：只删记录，不动已导入接口与产物文件。
      const id = idMatch('/qa/api/imports') as string
      const existing = await importRecords.get(id)
      if (!existing) throw new HttpError(404, `导入记录不存在：${id}`)
      await importRecords.delete?.(id)
      send(res, 200, { ok: true, id })
      return
    }

    if (method === 'POST' && path === '/qa/api/interfaces') {
      const input = interfaceCreate.safeParse(await readJson(req))
      if (!input.success) throw new HttpError(422, input.error.issues[0]?.message ?? '参数不合法')
      const at = nowIso()
      const id = await nextEntityId(domain, DEFAULT_PROJECT_ID, 'api')
      const item: Interface = {
        id,
        projectId: activeProjectId,
        name: input.data.name,
        method: input.data.method,
        path: input.data.path,
        module: input.data.module ?? '默认',
        summary: input.data.summary ?? '',
        headers: input.data.headers ?? {},
        body: input.data.body ?? '',
        assertions: input.data.assertions ?? [],
        extracts: input.data.extracts ?? [],
        params: input.data.params ?? [],
        responseFields: input.data.responseFields ?? [],
        docSource: input.data.docSource ?? null,
        responseExamples: input.data.responseExamples ?? [],
        errorCodes: input.data.errorCodes ?? [],
        contentType: input.data.contentType ?? 'application/json',
        formData: input.data.formData ?? [],
        source: 'manual',
        status: 'draft',
        createdAt: at,
        updatedAt: at,
        createdBy: 'human',
      }
      await interfaces.put(id, item)
      send(res, 201, { ok: true, item })
      return
    }

    if (method === 'GET' && idMatch('/qa/api/interfaces')) {
      const id = idMatch('/qa/api/interfaces') as string
      const item = await interfaces.get(id)
      if (!item) throw new HttpError(404, `接口不存在：${id}`)
      send(res, 200, { ok: true, item })
      return
    }

    if (method === 'PATCH' && idMatch('/qa/api/interfaces')) {
      const id = idMatch('/qa/api/interfaces') as string
      const existing = await interfaces.get(id)
      if (!existing) throw new HttpError(404, `接口不存在：${id}`)
      const input = interfacePatch.safeParse(await readJson(req))
      if (!input.success) throw new HttpError(422, input.error.issues[0]?.message ?? '参数不合法')
      const item: Interface = { ...existing, ...input.data, updatedAt: nowIso() }
      await interfaces.put(id, item)
      send(res, 200, { ok: true, item })
      return
    }

    if (method === 'DELETE' && idMatch('/qa/api/interfaces')) {
      const id = idMatch('/qa/api/interfaces') as string
      const existing = await interfaces.get(id)
      if (!existing) throw new HttpError(404, `接口不存在：${id}`)
      // #124：先查引用再删，避免用例与节点流指向不存在的接口；不做级联删除。
      const referencingCases = (await collect(cases)).filter((item) => item.interfaceId === id)
      if (referencingCases.length > 0) {
        const preview = referencingCases.slice(0, 3).map((item) => item.id).join('、')
        throw new HttpError(
          409,
          `该接口还有 ${referencingCases.length} 条用例引用（${preview}${referencingCases.length > 3 ? ' 等' : ''}），请先删除或改绑这些用例，再删除接口。`,
        )
      }
      const referencingScenarios = (await collect(scenarios)).filter((item) =>
        (item.steps ?? []).some((step) => step.interfaceId === id),
      )
      if (referencingScenarios.length > 0) {
        const preview = referencingScenarios.slice(0, 3).map((item) => item.id).join('、')
        throw new HttpError(
          409,
          `该接口还被 ${referencingScenarios.length} 个节点流引用（${preview}${referencingScenarios.length > 3 ? ' 等' : ''}），请先调整节点流步骤，再删除接口。`,
        )
      }
      await interfaces.delete?.(id)
      // 清理引用该接口的依赖映射，避免图谱里留下悬空节点。
      const mappings = await collect(tableOf<Record<string, any>>('dependencymaps'))
      for (const mapping of mappings) {
        if (mapping.fromInterfaceId === id || mapping.toInterfaceId === id) {
          await tableOf<Record<string, any>>('dependencymaps').delete?.(String(mapping.id))
        }
      }
      send(res, 200, { ok: true, id })
      return
    }

    const generateMatch = /^\/qa\/api\/interfaces\/([^/]+)\/generate-cases$/.exec(path)
    if (method === 'POST' && generateMatch) {
      const iface = await interfaces.get(decodeURIComponent(generateMatch[1] as string))
      if (!iface) throw new HttpError(404, `接口不存在：${generateMatch[1]}`)
      const input = generateCasesRequest.safeParse(await readJson(req))
      if (!input.success) throw new HttpError(422, input.error.issues[0]?.message ?? '参数不合法')
      const result = await generateCasesForInterface(iface, input.data, activeProjectId)
      send(res, 201, { ok: true, ...result })
      return
    }

    if (method === 'POST' && /^\/qa\/api\/interfaces\/([^/]+)\/generate-and-run$/.test(path)) {
      const match = /^\/qa\/api\/interfaces\/([^/]+)\/generate-and-run$/.exec(path) as RegExpExecArray
      const interfaceId = decodeURIComponent(match[1])
      const iface = await interfaces.get(interfaceId)
      if (!iface) throw new HttpError(404, `接口不存在：${interfaceId}`)
      const input = generateAndRunRequest.safeParse(await readJson(req))
      if (!input.success) throw new HttpError(422, input.error.issues[0]?.message ?? '参数不合法')
      const rawEnv = await environments.get(input.data.environmentId)
      if (!rawEnv) throw new HttpError(404, `环境不存在：${input.data.environmentId}`)
      if (!domain) throw new HttpError(503, '测试资产存储尚未就绪，请稍后重试')
      const env = await resolveEnvironment(rawEnv)
      const generated = await generateCasesForInterface(iface, {
        count: input.data.count,
        focus: input.data.focus,
        caseSpecId: input.data.caseSpecId,
      }, activeProjectId)
      const scenarioTable = store.table<Scenario>('scenarios')
      const scenarioId = await nextEntityId(domain, DEFAULT_PROJECT_ID, 'scenario')
      const at = nowIso()
      const scenario: Scenario = {
        id: scenarioId,
        projectId: activeProjectId,
        name: `接口场景：${iface.name}`,
        description: `由「生成并运行」根据接口 ${iface.id} 自动创建，可继续编排为多步业务流程。`,
        fixtureId: null,
        steps: [
          {
            nodeId: 'N1',
            name: `调用 ${iface.method} ${iface.path}`,
            kind: 'request',
            interfaceId: iface.id,
            waitMs: 0,
            body: null,
            assertions: iface.assertions,
            extracts: iface.extracts,
          },
        ],
        status: 'draft',
        createdAt: at,
        updatedAt: at,
        createdBy: 'ai',
      }
      await scenarioTable.put(scenarioId, scenario)
      const { run, result } = await executeScenarioAndRecord(scenario, env, {
        variables: input.data.variables,
        timeoutMs: input.data.timeoutMs,
      }, activeProjectId)
      send(res, 201, {
        ok: true,
        ...generated,
        scenario,
        run,
        result,
      })
      return
    }

    if (method === 'GET' && path === '/qa/api/dependencies') {
      const all = await collect(interfaces)
      const manual = await collect(tableOf<DependencyMappingRecord>('dependencymaps'))
      const graph = buildDependencyGraph(all, nowIso(), manual)
      send(res, 200, { ok: true, ...graph })
      return
    }

    if (method === 'POST' && path === '/qa/api/dependencies/mappings') {
      const input = dependencyMappingCreate.safeParse(await readJson(req))
      if (!input.success) throw new HttpError(422, input.error.issues[0]?.message ?? '参数不合法')
      const data = input.data
      const source = await interfaces.get(data.sourceInterfaceId)
      if (!source) throw new HttpError(404, `接口不存在：${data.sourceInterfaceId}`)
      const target = await interfaces.get(data.targetInterfaceId)
      if (!target) throw new HttpError(404, `接口不存在：${data.targetInterfaceId}`)
      const table = tableOf<DependencyMappingRecord>('dependencymaps')
      const exists = (await collect(table)).some(
        (item) =>
          item.targetInterfaceId === data.targetInterfaceId &&
          item.targetParam === data.targetParam &&
          item.sourceInterfaceId === data.sourceInterfaceId,
      )
      if (exists) throw new HttpError(409, '该映射已存在')
      const at = nowIso()
      const record: DependencyMappingRecord = {
        id: `MAP-${randomUUID().replace(/-/g, '').slice(0, 8).toUpperCase()}`,
        sourceInterfaceId: data.sourceInterfaceId,
        sourceField: data.sourceField,
        targetInterfaceId: data.targetInterfaceId,
        targetParam: data.targetParam,
        targetIn: data.targetIn ?? 'body',
        note: data.note ?? '',
        meta: { createdAt: at, updatedAt: at, createdBy: 'human' },
      }
      await table.put(record.id, record)
      send(res, 201, { ok: true, item: record })
      return
    }

    {
      const mappingMatch = /^\/qa\/api\/dependencies\/mappings\/(MAP-[A-Z0-9]{4,16})$/.exec(path)
      if (mappingMatch && method === 'DELETE') {
        const id = mappingMatch[1]
        const table = tableOf<DependencyMappingRecord>('dependencymaps')
        const existing = await table.get(id)
        if (!existing) throw new HttpError(404, `映射不存在：${id}`)
        await table.delete?.(id)
        send(res, 200, { ok: true })
        return
      }
    }

    /* ---------- v1.8：批量状态流转与 newman 报告导入 ---------- */

    if (method === 'POST' && path === '/qa/api/newman/import') {
      const input = newmanImportRequest.safeParse(await readJson(req))
      if (!input.success) throw new HttpError(422, input.error.issues[0]?.message ?? '参数不合法')
      let parsed
      try {
        parsed = parseNewmanReport(input.data.content)
      } catch (error) {
        throw new HttpError(422, error instanceof Error ? error.message : 'newman 报告解析失败')
      }
      const runTable = tableOf<Run>('runs')
      const imported: string[] = []
      for (const item of parsed.runs) {
        const id = await nextEntityId(domain, DEFAULT_PROJECT_ID, 'run')
        const at = nowIso()
        const run: Run = {
          id,
          projectId: activeProjectId,
          kind: 'debug',
          artifactsDir: null,
          interfaceId: null,
          environmentId: null,
          dataRow: null,
          request: {
            method: ((['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'HEAD', 'OPTIONS'] as const).includes(item.method as never)
              ? item.method
              : 'GET') as Run['request']['method'],
            url: item.url,
            headers: {},
            body: null,
          },
          response: {
            status: item.statusCode,
            ms: item.responseTime ?? 0,
            bodyPreview: '',
          },
          assertions: item.assertions,
          extracted: {},
          steps: [],
          artifacts: [],
          defectId: null,
          analysis: null,
          status: item.status,
          error: item.error,
          startedAt: at,
          finishedAt: at,
          createdAt: at,
          updatedAt: at,
          createdBy: 'human',
        }
        await runTable.put(id, run)
        imported.push(id)
      }
      send(res, 200, { ok: true, imported: imported.length, skipped: parsed.skipped, runs: imported })
      return
    }

    /* ---------- M2：环境 ---------- */

    if (method === 'GET' && path === '/qa/api/environments') {
      const items = (await collect(environments)).sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
      send(res, 200, { ok: true, items: await Promise.all(items.map((item) => describeEnvironment(item))) })
      return
    }

    if (method === 'POST' && path === '/qa/api/environments') {
      const input = environmentCreate.safeParse(await readJson(req))
      if (!input.success) throw new HttpError(422, input.error.issues[0]?.message ?? '参数不合法')
      const baseUrlCheck = checkTargetUrl(input.data.baseUrl)
      if (!baseUrlCheck.ok) throw new HttpError(422, baseUrlCheck.message)
      const trimmedName = input.data.name.trim()
      if ((await collect(environments)).some((env) => env.name.trim() === trimmedName)) {
        throw new HttpError(422, `已存在同名测试环境：${trimmedName}`)
      }
      const at = nowIso()
      const id = await nextEntityId(domain, DEFAULT_PROJECT_ID, 'env')
      const variables: Environment['variables'] = []
      for (const variable of input.data.variables ?? []) {
        if (!variable.secret) {
          variables.push(variable)
          continue
        }
        if (!ctx.credentials) throw new HttpError(503, '当前宿主未提供 credentials 服务，无法保存环境密钥')
        if (!variable.value) throw new HttpError(422, `密钥变量 ${variable.key} 需要提供值`)
        await ctx.credentials.set(credentialName(id, variable.key), variable.value)
        variables.push({ ...variable, value: '' })
      }
      const item: Environment = {
        id,
        projectId: activeProjectId,
        name: input.data.name,
        baseUrl: input.data.baseUrl,
        variables,
        createdAt: at,
        updatedAt: at,
        createdBy: 'human',
      }
      await environments.put(id, item)
      send(res, 201, { ok: true, item })
      return
    }

    if (method === 'PATCH' && idMatch('/qa/api/environments')) {
      const id = idMatch('/qa/api/environments') as string
      const existing = await environments.get(id)
      if (!existing) throw new HttpError(404, `环境不存在：${id}`)
      const input = environmentPatch.safeParse(await readJson(req))
      if (!input.success) throw new HttpError(422, input.error.issues[0]?.message ?? '参数不合法')
      if (input.data.baseUrl !== undefined) {
        const baseUrlCheck = checkTargetUrl(input.data.baseUrl)
        if (!baseUrlCheck.ok) throw new HttpError(422, baseUrlCheck.message)
      }
      if (input.data.name !== undefined) {
        const trimmedName = input.data.name.trim()
        if ((await collect(environments)).some((env) => env.id !== id && env.name.trim() === trimmedName)) {
          throw new HttpError(422, `已存在同名测试环境：${trimmedName}`)
        }
      }
      const item: Environment = { ...existing, ...input.data, updatedAt: nowIso() }
      if (input.data.variables) {
        if (input.data.variables.some((variable) => variable.secret) && !ctx.credentials) {
          throw new HttpError(503, '当前宿主未提供 credentials 服务，无法保存环境密钥')
        }
        const keptSecretKeys = new Set(input.data.variables.filter((variable) => variable.secret).map((variable) => variable.key))
        for (const oldVariable of existing.variables) {
          if (oldVariable.secret && !keptSecretKeys.has(oldVariable.key)) {
            await ctx.credentials?.unset(credentialName(id, oldVariable.key))
          }
        }
        const variables: Environment['variables'] = []
        for (const variable of input.data.variables) {
          if (!variable.secret) {
            variables.push(variable)
            continue
          }
          if (variable.value) {
            await ctx.credentials!.set(credentialName(id, variable.key), variable.value)
          } else if (!existing.variables.some((oldVariable) => oldVariable.secret && oldVariable.key === variable.key)) {
            throw new HttpError(422, `密钥变量 ${variable.key} 需要提供值`)
          }
          variables.push({ ...variable, value: '' })
        }
        item.variables = variables
      }
      await environments.put(id, item)
      send(res, 200, { ok: true, item: await describeEnvironment(item) })
      return
    }

    if (method === 'DELETE' && idMatch('/qa/api/environments')) {
      const id = idMatch('/qa/api/environments') as string
      const existing = await environments.get(id)
      if (!existing) throw new HttpError(404, `环境不存在：${id}`)
      for (const variable of existing.variables) {
        if (variable.secret) {
          await ctx.credentials?.unset(credentialName(id, variable.key)).catch(() => {})
        }
      }
      await environments.delete?.(id)
      send(res, 200, { ok: true })
      return
    }

    /* ---------- M3：用例编排（节点流） ---------- */

    if (method === 'GET' && path === '/qa/api/scenarios') {
      const limit = Math.min(Math.max(Number(url.searchParams.get('limit') ?? 50) || 50, 1), 100)
      const items = (await collect(scenarios))
        .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
        .slice(0, limit)
      send(res, 200, { ok: true, items })
      return
    }

    if (method === 'POST' && path === '/qa/api/scenarios') {
      const input = scenarioCreate.safeParse(await readJson(req))
      if (!input.success) throw new HttpError(422, input.error.issues[0]?.message ?? '参数不合法')
      const steps = await normalizeScenarioSteps(input.data.steps ?? [], (id) => Promise.resolve(interfaces.get(id)).then((v) => v ?? null))
      const fixtureId = input.data.fixtureId ?? null
      if (fixtureId) {
        const fixture = (await fixtures.get(fixtureId)) ?? null
        if (!fixture) throw new HttpError(422, `测试夹具不存在：${fixtureId}`)
      }
      const at = nowIso()
      const id = await nextEntityId(domain, DEFAULT_PROJECT_ID, 'scenario')
      const item: Scenario = {
        id,
        projectId: activeProjectId,
        name: input.data.name,
        description: input.data.description ?? '',
        fixtureId,
        steps,
        status: 'draft',
        createdAt: at,
        updatedAt: at,
        createdBy: 'human',
      }
      await scenarios.put(id, item)
      send(res, 200, { ok: true, item })
      return
    }

    const generateScenarioMatch = /^\/qa\/api\/scenarios\/([^/]+)\/generate-cases$/.exec(path)
    if (method === 'POST' && generateScenarioMatch) {
      const id = decodeURIComponent(generateScenarioMatch[1] as string)
      const scenario = await scenarios.get(id)
      if (!scenario) throw new HttpError(404, `节点流不存在：${id}`)
      const input = generateCasesRequest.safeParse(await readJson(req))
      if (!input.success) throw new HttpError(422, input.error.issues[0]?.message ?? '参数不合法')
      const result = await generateCasesForScenario(scenario, input.data, activeProjectId)
      send(res, 201, { ok: true, ...result })
      return
    }

    if (method === 'POST' && /^\/qa\/api\/scenarios\/([^/]+)\/generate-and-run$/.test(path)) {
      const match = /^\/qa\/api\/scenarios\/([^/]+)\/generate-and-run$/.exec(path) as RegExpExecArray
      const scenarioId = decodeURIComponent(match[1])
      const scenario = await scenarios.get(scenarioId)
      if (!scenario) throw new HttpError(404, `节点流不存在：${scenarioId}`)
      const input = generateAndRunRequest.safeParse(await readJson(req))
      if (!input.success) throw new HttpError(422, input.error.issues[0]?.message ?? '参数不合法')
      const rawEnv = await environments.get(input.data.environmentId)
      if (!rawEnv) throw new HttpError(404, `环境不存在：${input.data.environmentId}`)
      const env = await resolveEnvironment(rawEnv)
      const generated = await generateCasesForScenario(scenario, {
        count: input.data.count,
        focus: input.data.focus,
        caseSpecId: input.data.caseSpecId,
      }, activeProjectId)
      const { run, result } = await executeScenarioAndRecord(scenario, env, {
        variables: input.data.variables,
        timeoutMs: input.data.timeoutMs,
      }, activeProjectId)
      send(res, 201, { ok: true, ...generated, run, result })
      return
    }

    const scenarioMatch = /^\/qa\/api\/scenarios\/([^/]+)(\/execute)?$/.exec(path)
    if (method === 'GET' && scenarioMatch && !scenarioMatch[2]) {
      const id = decodeURIComponent(scenarioMatch[1])
      const item = await scenarios.get(id)
      if (!item) throw new HttpError(404, `节点流不存在：${id}`)
      send(res, 200, { ok: true, item })
      return
    }

    if (method === 'PATCH' && scenarioMatch && !scenarioMatch[2]) {
      const id = decodeURIComponent(scenarioMatch[1])
      const existing = await scenarios.get(id)
      if (!existing) throw new HttpError(404, `节点流不存在：${id}`)
      const input = scenarioPatch.safeParse(await readJson(req))
      if (!input.success) throw new HttpError(422, input.error.issues[0]?.message ?? '参数不合法')
      const steps =
        input.data.steps === undefined
          ? existing.steps
          : await normalizeScenarioSteps(input.data.steps, (key) => Promise.resolve(interfaces.get(key)).then((v) => v ?? null))
      if (input.data.fixtureId) {
        const fixture = (await fixtures.get(input.data.fixtureId)) ?? null
        if (!fixture) throw new HttpError(422, `测试夹具不存在：${input.data.fixtureId}`)
      }
      const item: Scenario = {
        ...existing,
        ...input.data,
        steps,
        updatedAt: nowIso(),
      }
      await scenarios.put(id, item)
      send(res, 200, { ok: true, item })
      return
    }

    if (method === 'POST' && scenarioMatch && scenarioMatch[2]) {
      const id = decodeURIComponent(scenarioMatch[1])
      const scenario = await scenarios.get(id)
      if (!scenario) throw new HttpError(404, `节点流不存在：${id}`)
      const input = scenarioExecuteRequest.safeParse(await readJson(req))
      if (!input.success) throw new HttpError(422, input.error.issues[0]?.message ?? '参数不合法')
      const rawEnv = await environments.get(input.data.environmentId)
      if (!rawEnv) throw new HttpError(404, `环境不存在：${input.data.environmentId}`)
      const env = await resolveEnvironment(rawEnv)
      const envSecrets = env.variables.filter((item) => item.secret).map((item) => item.value)

      if (url.searchParams.get('async') === '1') {
        if (activeRuns.size >= MAX_ACTIVE_RUNS) {
          throw new HttpError(429, `当前并发执行已达上限（${MAX_ACTIVE_RUNS}），请稍后重试`)
        }
        const runId = await nextEntityId(domain, DEFAULT_PROJECT_ID, 'run')
        const scenarioArtifactRoot = await resolveArtifactPaths(activeProjectId)
          .then((paths) => paths.root)
          .catch(() => artifactsRoot())
        const createdAt = nowIso()
        const controller = new AbortController()
        const stub: Run = {
          id: runId,
          projectId: activeProjectId,
          kind: 'scenario',
          artifactsDir: scenarioArtifactRoot,
          interfaceId: null,
          environmentId: env.id,
          request: { method: 'GET', url: `scenario://${scenario.id}`, headers: {}, body: null },
          response: null,
          assertions: [],
          extracted: {},
          steps: [],
          artifacts: [],
          defectId: null,
          analysis: null,
          status: 'queued',
          error: null,
          startedAt: createdAt,
          finishedAt: createdAt,
          createdAt,
          updatedAt: createdAt,
          createdBy: 'human',
        }
        await runs.put(runId, stub)
        activeRuns.set(runId, controller)
        send(res, 202, { ok: true, run: stub, async: true })
        void (async () => {
          const startedAt = nowIso()
          try {
            await runs.put(runId, { ...stub, status: 'running', startedAt, updatedAt: startedAt })
            const { scenario: effective, teardownSteps } = await scenarioWithFixture(scenario, activeProjectId)
            const prefixCount = effective.steps.length - scenario.steps.length
            const adjustedStopAfter =
              typeof input.data.stopAfterStep === 'number' ? input.data.stopAfterStep + prefixCount : undefined
            const outcome = await executeScenario(
              {
                scenario: effective,
                environment: env,
                lookupInterface: (key) => Promise.resolve(interfaces.get(key)).then((v) => v ?? null),
                variables: input.data.variables,
                timeoutMs: input.data.timeoutMs,
                teardownSteps,
                stopAfterStep: adjustedStopAfter,
              },
              controller.signal,
            )
            const finishedAt = nowIso()
            const finalRun: Run = {
              ...stub,
              status: outcome.status,
              error: redactText(outcome.error, envSecrets),
              extracted: redactExtracted(outcome.extracted, envSecrets),
              steps: redactRunSteps(outcome.steps, envSecrets),
              startedAt,
              finishedAt,
              updatedAt: finishedAt,
            }
            await runs.put(runId, finalRun)
            await writeRunLog(scenarioArtifactRoot, runId, finalRun).catch(() => undefined)
          } catch (error) {
            const finishedAt = nowIso()
            const failedRun: Run = {
              ...stub,
              status: controller.signal.aborted ? 'canceled' : 'error',
              error: controller.signal.aborted
                ? '执行已取消'
                : redactText(humanizeHostError(error, { fallback: '节点流执行异常' }), envSecrets),
              startedAt,
              finishedAt,
              updatedAt: finishedAt,
            }
            await runs.put(runId, failedRun)
            await writeRunLog(scenarioArtifactRoot, runId, failedRun).catch(() => undefined)
          } finally {
            activeRuns.delete(runId)
          }
        })()
        return
      }

      if (input.data.dataRows && input.data.dataRows.length > 0) {
        const rows: Array<Record<string, unknown>> = []
        for (let index = 0; index < input.data.dataRows.length; index += 1) {
          const row = input.data.dataRows[index]
          const executed = await executeScenarioAndRecord(scenario, env, {
            variables: { ...(input.data.variables ?? {}), ...row.variables },
            timeoutMs: input.data.timeoutMs,
            dataRow: { name: row.name ?? `第 ${index + 1} 行`, index: index + 1 },
          }, activeProjectId)
          rows.push({
            index: index + 1,
            name: executed.run.dataRow?.name ?? `第 ${index + 1} 行`,
            runId: executed.run.id,
            status: executed.run.status,
            error: executed.run.error,
          })
        }
        const passed = rows.filter((row) => row.status === 'passed').length
        send(res, 200, {
          ok: true,
          summary: { total: rows.length, passed, failed: rows.length - passed },
          rows,
        })
        return
      }
      const { run, result } = await executeScenarioAndRecord(scenario, env, {
        variables: input.data.variables,
        timeoutMs: input.data.timeoutMs,
        stopAfterStep: input.data.stopAfterStep,
      }, activeProjectId)
      send(res, 200, { ok: true, run, result })
      return
    }

    /* ---------- M2：调试执行与运行记录 ---------- */

    if (method === 'POST' && path === '/qa/api/execute') {
      const input = executeRequest.safeParse(await readJson(req))
      if (!input.success) throw new HttpError(422, input.error.issues[0]?.message ?? '参数不合法')
      const data = input.data

      const iface = data.interfaceId ? ((await interfaces.get(data.interfaceId)) ?? null) : null
      if (data.interfaceId && !iface) throw new HttpError(404, `接口不存在：${data.interfaceId}`)
      const rawEnv = data.environmentId ? ((await environments.get(data.environmentId)) ?? null) : null
      if (data.environmentId && !rawEnv) throw new HttpError(404, `环境不存在：${data.environmentId}`)
      const env = rawEnv ? await resolveEnvironment(rawEnv) : null

      const { run, outcome } = await runInterfaceAttempt({
        iface,
        env,
        variables: data.variables,
        method: data.method,
        url: data.url,
        headers: data.headers,
        body: data.body,
        contentType: data.contentType,
        formData: data.formData,
        assertions: data.assertions,
        extracts: data.extracts,
        timeoutMs: data.timeoutMs,
      })
      send(res, 200, { ok: true, run, result: outcome })
      return
    }

    if (method === 'POST' && path === '/qa/api/execute/data-driven') {
      const input = dataDrivenRequest.safeParse(await readJson(req))
      if (!input.success) throw new HttpError(422, input.error.issues[0]?.message ?? '参数不合法')
      const data = input.data
      const iface = (await interfaces.get(data.interfaceId)) ?? null
      if (!iface) throw new HttpError(404, `接口不存在：${data.interfaceId}`)
      const rawEnv = (await environments.get(data.environmentId)) ?? null
      if (!rawEnv) throw new HttpError(404, `环境不存在：${data.environmentId}`)
      const env = await resolveEnvironment(rawEnv)
      const rows: Array<Record<string, unknown>> = []
      for (let index = 0; index < data.dataRows.length; index += 1) {
        const row = data.dataRows[index]
        const attempt = await runInterfaceAttempt({
          iface,
          env,
          variables: row.variables,
          timeoutMs: data.timeoutMs,
          dataRow: { name: row.name ?? `第 ${index + 1} 行`, index: index + 1 },
        })
        const run = attempt.run
        rows.push({
          index: index + 1,
          name: run.dataRow?.name ?? `第 ${index + 1} 行`,
          runId: run.id,
          status: run.status,
          statusCode: run.response?.status ?? null,
          ms: attempt.outcome.ms,
          assertions: run.assertions,
          extracted: run.extracted,
          error: run.error,
        })
      }
      const passed = rows.filter((row) => row.status === 'passed').length
      send(res, 200, {
        ok: true,
        summary: { total: rows.length, passed, failed: rows.length - passed },
        rows,
      })
      return
    }

    /* ---------------- 数据库测试（v1.4）：本机 SQLite 只读 ---------------- */

    const dbConnections = async (): Promise<DbConnection[]> => {
      const rows: DbConnection[] = []
      for await (const [, connection] of tableOf<DbConnection>('dbconnections').entries()) rows.push(connection)
      return rows.sort((a, b) => a.id.localeCompare(b.id))
    }
    const requireDbConnection = async (id: string): Promise<DbConnection> => {
      const connection = (await tableOf<DbConnection>('dbconnections').get(id)) ?? null
      if (!connection) throw new HttpError(404, `数据库连接不存在：${id}`)
      return connection
    }

      const dbCredentialName = (id: string): string => `testpilot.db.${id}.password`
      const toConnectConfig = async (connection: DbConnection, overridePassword?: string): Promise<DbConnectConfig> => {
        let password = overridePassword ?? ''
        if (!overridePassword && connection.passwordCredentialKey) {
          if (!ctx.credentials) throw new HttpError(503, '当前宿主未提供凭据服务，无法读取数据库密码')
          const resolved = await ctx.credentials.resolve(connection.passwordCredentialKey)
          password = resolved?.value ?? ''
        }
        return {
          kind: connection.kind ?? 'sqlite',
          path: connection.path,
          host: connection.host,
          port: connection.port,
          username: connection.username,
          password,
          database: connection.database,
        }
      }

      const normalizeConnectionView = (c: DbConnection) => ({
        ...c,
        kind: c.kind ?? 'sqlite',
        environmentId: c.environmentId ?? null,
        hasPassword: Boolean(c.passwordCredentialKey),
      })

      if (method === 'GET' && path === '/qa/api/db/connections') {
        const envId = (url.searchParams.get('envId') ?? '').trim()
        const kind = (url.searchParams.get('kind') ?? '').trim()
        const q = (url.searchParams.get('q') ?? '').trim().toLowerCase()
        const items = (await dbConnections())
          .filter((item) => {
            if (envId && item.environmentId !== envId) return false
            if (kind && (item.kind ?? 'sqlite') !== kind) return false
            if (q && !`${item.name} ${item.host ?? ''} ${item.database ?? ''} ${item.path ?? ''} ${item.note ?? ''}`.toLowerCase().includes(q)) {
              return false
            }
            return true
          })
          .map(normalizeConnectionView)
        send(res, 200, { ok: true, items })
        return
      }

      // 保存前的连通性检查：不写入存储域；支持 SQLite / MySQL / PostgreSQL。
      if (method === 'POST' && path === '/qa/api/db/connections/test') {
        const rawBody = (await readJson(req)) as Record<string, unknown>
        const input = dbConnectionCreate.safeParse(rawBody)
        if (!input.success) throw new HttpError(422, input.error.issues[0]?.message ?? '参数不合法')
        const kind = input.data.kind ?? 'sqlite'
        let password = input.data.password ?? ''
        const existingId = typeof rawBody.connectionId === 'string' ? rawBody.connectionId.trim() : ''
        if (!password && existingId) {
          const existingConn = await tableOf<DbConnection>('dbconnections').get(existingId)
          if (existingConn?.passwordCredentialKey && ctx.credentials) {
            const resolved = await ctx.credentials.resolve(existingConn.passwordCredentialKey)
            password = resolved?.value ?? ''
          }
        }
        try {
          const result = await testDbConnection({
            kind,
            path: input.data.path,
            host: input.data.host,
            port: input.data.port,
            username: input.data.username,
            password,
            database: input.data.database,
          })
          send(res, 200, { ok: true, ...result })
        } catch (error) {
          throw new HttpError(422, humanizeHostError(error, { fallback: '数据库连接测试失败' }))
        }
        return
      }

      if (method === 'POST' && path === '/qa/api/db/connections') {
        const input = dbConnectionCreate.safeParse(await readJson(req))
        if (!input.success) throw new HttpError(422, input.error.issues[0]?.message ?? '参数不合法')
        const kind = input.data.kind ?? 'sqlite'
        let fullPath = ''
        if (kind === 'sqlite') {
          try {
            fullPath = checkSqliteFile(input.data.path ?? '')
          } catch (error) {
            throw new HttpError(422, error instanceof Error ? error.message : '数据库文件无效')
          }
          const existing = await dbConnections()
          const duplicate = existing.find((item) => (item.kind ?? 'sqlite') === 'sqlite' && item.path === fullPath)
          if (duplicate) throw new HttpError(409, `该数据库已登记：${duplicate.id}`)
        } else {
          if (!input.data.host?.trim()) throw new HttpError(422, '请填写数据库主机地址')
          if (!input.data.database?.trim()) throw new HttpError(422, '请填写数据库名')
          if (!input.data.username?.trim()) throw new HttpError(422, '请填写数据库用户名')
        }
        const id = await nextEntityId(store, DEFAULT_PROJECT_ID, 'db')
        const at = nowIso()
        let passwordCredentialKey = ''
        if (kind !== 'sqlite' && input.data.password) {
          if (!ctx.credentials) throw new HttpError(503, '当前宿主未提供凭据服务，无法安全保存数据库密码')
          passwordCredentialKey = dbCredentialName(id)
          await ctx.credentials.set(passwordCredentialKey, input.data.password)
        }
        const connection: DbConnection = {
          id,
          projectId: activeProjectId,
          environmentId: input.data.environmentId ?? null,
          name: input.data.name,
          kind,
          path: fullPath,
          host: (input.data.host ?? '').trim(),
          port: kind === 'sqlite' ? null : (input.data.port ?? (kind === 'postgresql' ? 5432 : 3306)),
          username: (input.data.username ?? '').trim(),
          database: (input.data.database ?? '').trim(),
          passwordCredentialKey,
          note: input.data.note ?? '',
          fieldMappings: [],
          meta: { createdAt: at, updatedAt: at, createdBy: 'human' },
        }
        await tableOf<DbConnection>('dbconnections').put(id, connection)
        send(res, 201, { ok: true, item: normalizeConnectionView(connection) })
        return
      }

      const dbMatch = /^\/qa\/api\/db\/connections\/([^/]+)(?:\/(.*))?$/.exec(path)
      if (dbMatch) {
        const connection = await requireDbConnection(decodeURIComponent(dbMatch[1]))
        const segments = dbMatch[2] ? dbMatch[2].split('/').map((part) => decodeURIComponent(part)) : []
        try {
          if (method === 'PATCH' && segments.length === 0) {
            const input = dbConnectionPatch.safeParse(await readJson(req))
            if (!input.success) throw new HttpError(422, input.error.issues[0]?.message ?? '参数不合法')
            const nextKind = input.data.kind ?? connection.kind ?? 'sqlite'
            let nextPath = connection.path
            if (nextKind === 'sqlite' && input.data.path !== undefined) {
              nextPath = checkSqliteFile(input.data.path)
            }
            let passwordCredentialKey = connection.passwordCredentialKey ?? ''
            if (nextKind !== 'sqlite' && input.data.password) {
              if (!ctx.credentials) throw new HttpError(503, '当前宿主未提供凭据服务，无法安全更新数据库密码')
              passwordCredentialKey = dbCredentialName(connection.id)
              await ctx.credentials.set(passwordCredentialKey, input.data.password)
            }
            const updated: DbConnection = {
              ...connection,
              name: input.data.name ?? connection.name,
              kind: nextKind,
              environmentId: input.data.environmentId !== undefined ? input.data.environmentId : (connection.environmentId ?? null),
              path: nextKind === 'sqlite' ? nextPath : '',
              host: input.data.host !== undefined ? input.data.host.trim() : (connection.host ?? ''),
              port: nextKind === 'sqlite' ? null : (input.data.port !== undefined ? input.data.port : (connection.port ?? (nextKind === 'postgresql' ? 5432 : 3306))),
              username: input.data.username !== undefined ? input.data.username.trim() : (connection.username ?? ''),
              database: input.data.database !== undefined ? input.data.database.trim() : (connection.database ?? ''),
              passwordCredentialKey,
              note: input.data.note !== undefined ? input.data.note : connection.note,
              fieldMappings: input.data.fieldMappings !== undefined ? input.data.fieldMappings : (connection.fieldMappings ?? []),
              meta: { ...connection.meta, updatedAt: nowIso() },
            }
            await tableOf<DbConnection>('dbconnections').put(connection.id, updated)
            send(res, 200, { ok: true, item: normalizeConnectionView(updated) })
            return
          }
          if (method === 'DELETE' && segments.length === 0) {
            if (connection.passwordCredentialKey) {
              await ctx.credentials?.unset(connection.passwordCredentialKey).catch(() => {})
            }
            await tableOf<DbConnection>('dbconnections').delete?.(connection.id)
            send(res, 200, { ok: true })
            return
          }
          if (method === 'GET' && segments[0] === 'tables' && segments.length === 1) {
            const cfg = await toConnectConfig(connection)
            send(res, 200, { ok: true, ...(await listDbTables(cfg)) })
            return
          }
          if (method === 'GET' && segments[0] === 'tables' && segments.length === 2) {
            const cfg = await toConnectConfig(connection)
            const filterColumn = url.searchParams.get('filterColumn') ?? undefined
            const filterValue = url.searchParams.get('filterValue') ?? undefined
            const page = Number(url.searchParams.get('page') ?? '1') || 1
            const pageSize = Number(url.searchParams.get('pageSize') ?? '20') || 20
            send(res, 200, { ok: true, ...(await describeDbTable(cfg, segments[1], { filterColumn, filterValue, page, pageSize })) })
            return
          }
        } catch (error) {
          if (error instanceof HttpError) throw error
          throw new HttpError(422, humanizeHostError(error, { fallback: '数据库读取失败' }))
        }
        throw new HttpError(404, '未知的数据库测试路由')
      }

      if (method === 'POST' && path === '/qa/api/db/query') {
        const input = dbQueryRequest.safeParse(await readJson(req))
        if (!input.success) throw new HttpError(422, input.error.issues[0]?.message ?? '参数不合法')
        const connection = await requireDbConnection(input.data.connectionId)
        try {
          const cfg = await toConnectConfig(connection)
          const result = await runDbQuery(cfg, input.data.sql, { params: input.data.params, limit: input.data.limit })
          send(res, 200, { ok: true, ...result })
        } catch (error) {
          throw new HttpError(422, humanizeHostError(error, { fallback: 'SQL 执行失败' }))
        }
        return
      }

    /* ---------------- 数据库测试：公共 SQL 模板（v1.12） ---------------- */

    const sqlSnippets = tableOf<SqlSnippet>('sqlsnippets')
    const assertDbConnectionExists = async (connectionId: string | null | undefined): Promise<void> => {
      if (!connectionId) return
      const connection = await tableOf<DbConnection>('dbconnections').get(connectionId)
      if (!connection) throw new HttpError(404, `数据库连接不存在：${connectionId}`)
    }

    if (method === 'GET' && path === '/qa/api/sqlsnippets') {
      const keyword = (url.searchParams.get('q') ?? '').trim().toLowerCase()
      const connectionId = (url.searchParams.get('connectionId') ?? '').trim()
      const all = await collect(sqlSnippets)
      const items = all
        .filter((item) => {
          if (connectionId && item.connectionId !== connectionId) return false
          if (!keyword) return true
          return `${item.id} ${item.name} ${item.description} ${item.sql}`.toLowerCase().includes(keyword)
        })
        .sort((a, b) => b.meta.updatedAt.localeCompare(a.meta.updatedAt))
      send(res, 200, {
        ok: true,
        items,
        counts: {
          total: all.length,
          withConnection: all.filter((item) => item.connectionId !== null).length,
          withParams: all.filter((item) => /\{\{\s*[A-Za-z_][A-Za-z0-9_]{0,40}\s*\}\}/.test(item.sql)).length,
        },
      })
      return
    }

    if (method === 'POST' && path === '/qa/api/sqlsnippets') {
      const input = sqlSnippetCreate.safeParse(await readJson(req))
      if (!input.success) throw new HttpError(422, input.error.issues[0]?.message ?? '参数不合法')
      await assertDbConnectionExists(input.data.connectionId ?? null)
      const at = nowIso()
      const id = await nextEntityId(store, DEFAULT_PROJECT_ID, 'sql')
      const snippet: SqlSnippet = {
        id,
        projectId: activeProjectId,
        name: input.data.name,
        description: input.data.description ?? '',
        connectionId: input.data.connectionId ?? null,
        sql: input.data.sql,
        meta: { createdAt: at, updatedAt: at, createdBy: 'human' },
      }
      await sqlSnippets.put(id, snippet)
      send(res, 201, { ok: true, item: snippet })
      return
    }

    {
      const snippetMatch = /^\/qa\/api\/sqlsnippets\/([^/]+)$/.exec(path)
      if (snippetMatch) {
        const snippetId = decodeURIComponent(snippetMatch[1])
        const existing = (await sqlSnippets.get(snippetId)) ?? null
        if (!existing) throw new HttpError(404, `公共 SQL 不存在：${snippetId}`)
        if (method === 'GET') {
          send(res, 200, { ok: true, item: existing })
          return
        }
        if (method === 'PATCH') {
          const input = sqlSnippetPatch.safeParse(await readJson(req))
          if (!input.success) throw new HttpError(422, input.error.issues[0]?.message ?? '参数不合法')
          if (input.data.connectionId !== undefined) await assertDbConnectionExists(input.data.connectionId)
          const updated: SqlSnippet = {
            ...existing,
            ...(input.data.name !== undefined ? { name: input.data.name } : {}),
            ...(input.data.description !== undefined ? { description: input.data.description } : {}),
            ...(input.data.connectionId !== undefined ? { connectionId: input.data.connectionId } : {}),
            ...(input.data.sql !== undefined ? { sql: input.data.sql } : {}),
            meta: { ...existing.meta, updatedAt: nowIso() },
          }
          await sqlSnippets.put(snippetId, updated)
          send(res, 200, { ok: true, item: updated })
          return
        }
        if (method === 'DELETE') {
          await sqlSnippets.delete?.(snippetId)
          send(res, 200, { ok: true })
          return
        }
      }
    }

    /* ---------------- Web 公共流程（v1.5）：可复用步骤片段 ---------------- */

    const webFlows = async (): Promise<WebFlow[]> => {
      const rows: WebFlow[] = []
      for await (const [, flow] of tableOf<WebFlow>('webflows').entries()) rows.push(flow)
      return rows.sort((a, b) => a.id.localeCompare(b.id))
    }

    if (method === 'GET' && path === '/qa/api/weflows') {
      send(res, 200, { ok: true, items: await webFlows() })
      return
    }

    if (method === 'POST' && path === '/qa/api/weflows') {
      const input = webFlowCreate.safeParse(await readJson(req))
      if (!input.success) throw new HttpError(422, input.error.issues[0]?.message ?? '参数不合法')
      const id = await nextEntityId(store, DEFAULT_PROJECT_ID, 'flow')
      const at = nowIso()
      const flow: WebFlow = {
        id,
        name: input.data.name,
        description: input.data.description ?? '',
        content: input.data.content,
        meta: { createdAt: at, updatedAt: at, createdBy: 'human' },
      }
      await tableOf<WebFlow>('webflows').put(id, flow)
      send(res, 201, { ok: true, item: flow })
      return
    }

    {
      const flowMatch = /^\/qa\/api\/weflows\/([^/]+)$/.exec(path)
      if (flowMatch) {
        const flowId = decodeURIComponent(flowMatch[1])
        const table = tableOf<WebFlow>('webflows')
        const existing = (await table.get(flowId)) ?? null
        if (!existing) throw new HttpError(404, `公共流程不存在：${flowId}`)
        if (method === 'GET') {
          send(res, 200, { ok: true, item: existing })
          return
        }
        if (method === 'PATCH') {
          const input = webFlowPatch.safeParse(await readJson(req))
          if (!input.success) throw new HttpError(422, input.error.issues[0]?.message ?? '参数不合法')
          const updated: WebFlow = {
            ...existing,
            ...(input.data.name !== undefined ? { name: input.data.name } : {}),
            ...(input.data.description !== undefined ? { description: input.data.description } : {}),
            ...(input.data.content !== undefined ? { content: input.data.content } : {}),
            meta: { ...existing.meta, updatedAt: nowIso() },
          }
          await table.put(flowId, updated)
          send(res, 200, { ok: true, item: updated })
          return
        }
        if (method === 'DELETE') {
          await table.delete?.(flowId)
          send(res, 200, { ok: true })
          return
        }
        throw new HttpError(404, '未知的公共流程路由')
      }
    }

    /* ---------------- 性能测试场景（v1.6）：本机 HTTP 压测 ---------------- */

    const perfScenarios = async (): Promise<PerfScenario[]> => {
      const rows: PerfScenario[] = []
      for await (const [, scenario] of tableOf<PerfScenario>('perfscenarios').entries()) rows.push(scenario)
      return rows.sort((a, b) => a.id.localeCompare(b.id))
    }

    if (method === 'GET' && path === '/qa/api/perf/scenarios') {
      send(res, 200, { ok: true, items: await perfScenarios() })
      return
    }

    if (method === 'POST' && path === '/qa/api/perf/scenarios') {
      const input = perfScenarioCreate.safeParse(await readJson(req))
      if (!input.success) throw new HttpError(422, input.error.issues[0]?.message ?? '参数不合法')
      try {
        assertUrlAllowed(input.data.url)
      } catch (error) {
        throw new HttpError(422, error instanceof Error ? error.message : '压测地址不合法')
      }
      if (input.data.datasetId) {
        const dataset = (await tableOf<PerfDataset>('perfdatasets').get(input.data.datasetId)) ?? null
        if (!dataset) throw new HttpError(422, `压测数据集不存在：${input.data.datasetId}`)
      }
      await assertPerfEnvironment(input.data.environmentId)
      const scenarioMethod = input.data.method ?? 'GET'
      const scenarioHeaders = input.data.headers ?? {}
      const scenarioBody = input.data.body ?? null
      validatePerfHeaders(scenarioHeaders)
      validatePerfBody(scenarioMethod, scenarioBody, scenarioHeaders)
      const id = await nextEntityId(store, DEFAULT_PROJECT_ID, 'perf')
      const at = nowIso()
      const scenario: PerfScenario = {
        id,
        name: input.data.name,
        description: input.data.description ?? '',
        method: scenarioMethod,
        url: input.data.url,
        headers: scenarioHeaders,
        body: scenarioBody,
        vus: input.data.vus ?? 5,
        durationSec: input.data.durationSec ?? 10,
        datasetId: input.data.datasetId ?? null,
        environmentId: input.data.environmentId ?? null,
        status: input.data.status ?? 'confirmed',
        source: input.data.source ?? 'manual',
        ...(input.data.sla ? { sla: input.data.sla } : {}),
        meta: { createdAt: at, updatedAt: at, createdBy: (input.data.source ?? 'manual') === 'ai' ? 'ai' : 'human' },
      }
      await tableOf<PerfScenario>('perfscenarios').put(id, scenario)
      send(res, 201, { ok: true, item: scenario })
      return
    }

    {
      const perfMatch = /^\/qa\/api\/perf\/scenarios\/([^/]+)$/.exec(path)
      if (perfMatch) {
        const scenarioId = decodeURIComponent(perfMatch[1])
        const table = tableOf<PerfScenario>('perfscenarios')
        const existing = (await table.get(scenarioId)) ?? null
        if (!existing) throw new HttpError(404, `压测场景不存在：${scenarioId}`)
        if (method === 'GET') {
          send(res, 200, { ok: true, item: existing })
          return
        }
        if (method === 'PATCH') {
          const input = perfScenarioPatch.safeParse(await readJson(req))
          if (!input.success) throw new HttpError(422, input.error.issues[0]?.message ?? '参数不合法')
          if (input.data.url !== undefined) {
            try {
              assertUrlAllowed(input.data.url)
            } catch (error) {
              throw new HttpError(422, error instanceof Error ? error.message : '压测地址不合法')
            }
          }
          if (input.data.datasetId) {
            const dataset = (await tableOf<PerfDataset>('perfdatasets').get(input.data.datasetId)) ?? null
            if (!dataset) throw new HttpError(422, `压测数据集不存在：${input.data.datasetId}`)
          }
          await assertPerfEnvironment(input.data.environmentId)
          const nextMethod = input.data.method ?? existing.method
          const nextHeaders = input.data.headers ?? existing.headers
          const nextBody = input.data.body !== undefined ? input.data.body : existing.body
          validatePerfHeaders(nextHeaders)
          validatePerfBody(nextMethod, nextBody, nextHeaders)
          const updated: PerfScenario = {
            ...existing,
            ...(input.data.description !== undefined ? { description: input.data.description } : {}),
            ...(input.data.method !== undefined ? { method: input.data.method } : {}),
            ...(input.data.url !== undefined ? { url: input.data.url } : {}),
            ...(input.data.headers !== undefined ? { headers: input.data.headers } : {}),
            ...(input.data.body !== undefined ? { body: input.data.body } : {}),
            ...(input.data.vus !== undefined ? { vus: input.data.vus } : {}),
            ...(input.data.durationSec !== undefined ? { durationSec: input.data.durationSec } : {}),
            ...(input.data.datasetId !== undefined ? { datasetId: input.data.datasetId } : {}),
            ...(input.data.environmentId !== undefined ? { environmentId: input.data.environmentId } : {}),
            ...(input.data.status !== undefined ? { status: input.data.status } : {}),
            ...(input.data.sla !== undefined ? (input.data.sla === null ? { sla: undefined } : { sla: input.data.sla }) : {}),
            meta: { ...existing.meta, updatedAt: nowIso() },
          }
          await table.put(scenarioId, updated)
          send(res, 200, { ok: true, item: updated })
          return
        }
        if (method === 'DELETE') {
          await table.delete?.(scenarioId)
          send(res, 200, { ok: true })
          return
        }
        throw new HttpError(404, '未知的压测场景路由')
      }
    }

    {
      const runMatch = /^\/qa\/api\/perf\/scenarios\/([^/]+)\/run$/.exec(path)
      if (runMatch && method === 'POST') {
        const scenarioId = decodeURIComponent(runMatch[1])
        const scenario = (await tableOf<PerfScenario>('perfscenarios').get(scenarioId)) ?? null
        if (!scenario) throw new HttpError(404, `压测场景不存在：${scenarioId}`)
        if (scenario.status === 'draft') throw new HttpError(409, `场景 ${scenarioId} 为草稿，确认后才能开始压测`)
        if (url.searchParams.get('async') === '1') {
          if (activeRuns.size >= MAX_ACTIVE_RUNS) {
            throw new HttpError(429, `当前并发执行已达上限（${MAX_ACTIVE_RUNS}），请等待已有任务完成后再试`)
          }
          const runId = await nextEntityId(domain, DEFAULT_PROJECT_ID, 'run')
          const createdAt = nowIso()
          const artifactRoot = await resolveArtifactPaths(activeProjectId)
            .then((paths) => paths.root)
            .catch(() => artifactsRoot())
          const stub: Run = {
            id: runId,
            projectId: activeProjectId,
            kind: 'perf',
            artifactsDir: artifactRoot,
            interfaceId: null,
            environmentId: scenario.environmentId,
            dataRow: null,
            request: { method: scenario.method, url: scenario.url, headers: {}, body: null },
            response: null,
            assertions: [],
            extracted: {},
            steps: [],
            artifacts: [],
            defectId: null,
            analysis: null,
            status: 'queued',
            error: null,
            startedAt: createdAt,
            finishedAt: createdAt,
            createdAt,
            updatedAt: createdAt,
            createdBy: 'human',
          }
          await runs.put(runId, stub)
          const controller = new AbortController()
          activeRuns.set(runId, controller)
          send(res, 202, { ok: true, run: stub, async: true })
          void (async () => {
            const startedAt = nowIso()
            try {
              await runs.put(runId, { ...stub, status: 'running', startedAt, updatedAt: startedAt })
              const executed = await runPerfScenarioShared(scenario, activeProjectId, controller.signal)
              if (executed.run.id !== runId) {
                await runs.delete?.(executed.run.id)
              }
              const finalRun: Run = { ...executed.run, id: runId, startedAt }
              await runs.put(runId, finalRun)
            } catch (error) {
              const finishedAt = nowIso()
              await runs.put(runId, {
                ...stub,
                status: controller.signal.aborted ? 'canceled' : 'error',
                error: controller.signal.aborted ? '压测已取消' : errorText(error),
                startedAt,
                finishedAt,
                updatedAt: finishedAt,
              })
            } finally {
              activeRuns.delete(runId)
            }
          })()
          return
        }
        const executed = await runPerfScenarioShared(scenario, activeProjectId)
        send(res, 200, { ok: true, run: executed.run, result: executed.result })
        return
      }
    }

    /* ---------------- 压测数据集与压测计划（v1.13） ---------------- */

    const listPerfDatasets = async (): Promise<PerfDataset[]> => {
      const rows: PerfDataset[] = []
      for await (const [, item] of tableOf<PerfDataset>('perfdatasets').entries()) rows.push(item)
      return rows.sort((a, b) => a.id.localeCompare(b.id))
    }

    if (method === 'GET' && path === '/qa/api/perf/datasets') {
      send(res, 200, { ok: true, items: await listPerfDatasets() })
      return
    }

    if (method === 'POST' && path === '/qa/api/perf/datasets') {
      const input = perfDatasetCreate.safeParse(await readJson(req))
      if (!input.success) throw new HttpError(422, input.error.issues[0]?.message ?? '参数不合法')
      const id = await nextEntityId(store, DEFAULT_PROJECT_ID, 'pdata')
      const at = nowIso()
      const dataset: PerfDataset = {
        id,
        name: input.data.name,
        description: input.data.description ?? '',
        rows: input.data.rows,
        meta: { createdAt: at, updatedAt: at, createdBy: 'human' },
      }
      await tableOf<PerfDataset>('perfdatasets').put(id, dataset)
      send(res, 201, { ok: true, item: dataset })
      return
    }

    {
      const datasetMatch = /^\/qa\/api\/perf\/datasets\/([^/]+)$/.exec(path)
      if (datasetMatch) {
        const datasetId = decodeURIComponent(datasetMatch[1])
        const table = tableOf<PerfDataset>('perfdatasets')
        const existing = (await table.get(datasetId)) ?? null
        if (!existing) throw new HttpError(404, `压测数据集不存在：${datasetId}`)
        if (method === 'GET') {
          send(res, 200, { ok: true, item: existing })
          return
        }
        if (method === 'PATCH') {
          const input = perfDatasetPatch.safeParse(await readJson(req))
          if (!input.success) throw new HttpError(422, input.error.issues[0]?.message ?? '参数不合法')
          const updated: PerfDataset = {
            ...existing,
            ...(input.data.name !== undefined ? { name: input.data.name } : {}),
            ...(input.data.description !== undefined ? { description: input.data.description } : {}),
            ...(input.data.rows !== undefined ? { rows: input.data.rows } : {}),
            meta: { ...existing.meta, updatedAt: nowIso() },
          }
          await table.put(datasetId, updated)
          send(res, 200, { ok: true, item: updated })
          return
        }
        if (method === 'DELETE') {
          const referenced = (await collect(tableOf<PerfScenario>('perfscenarios'))).filter((scenario) => scenario.datasetId === datasetId)
          if (referenced.length > 0) {
            throw new HttpError(409, `数据集仍被压测场景引用：${referenced.map((item) => item.id).join('、')}；请先在场景里解绑`)
          }
          await table.delete?.(datasetId)
          send(res, 200, { ok: true })
          return
        }
        throw new HttpError(404, '未知的压测数据集路由')
      }
    }

    const listPerfPlans = async (): Promise<Array<PerfPlan & { nextRunAt: string | null }>> => {
      const rows: Array<PerfPlan & { nextRunAt: string | null }> = []
      for await (const [, plan] of tableOf<PerfPlan>('perfplans').entries()) {
        rows.push({ ...plan, nextRunAt: perfPlanNextRunAt(plan)?.toISOString() ?? null })
      }
      return rows.sort((a, b) => a.id.localeCompare(b.id))
    }

    if (method === 'GET' && path === '/qa/api/perf/plans') {
      send(res, 200, { ok: true, items: await listPerfPlans() })
      return
    }

    if (method === 'POST' && path === '/qa/api/perf/plans') {
      const input = perfPlanCreate.safeParse(await readJson(req))
      if (!input.success) throw new HttpError(422, input.error.issues[0]?.message ?? '参数不合法')
      const scenario = (await tableOf<PerfScenario>('perfscenarios').get(input.data.scenarioId)) ?? null
      if (!scenario) throw new HttpError(422, `压测场景不存在：${input.data.scenarioId}`)
      try {
        cronNext(input.data.cron)
      } catch (error) {
        throw new HttpError(422, `cron 表达式不合法：${errorText(error)}`)
      }
      const id = await nextEntityId(store, activeProjectId, 'pplan')
      const at = nowIso()
      const plan: PerfPlan = {
        id,
        projectId: activeProjectId,
        name: input.data.name,
        scenarioId: input.data.scenarioId,
        cron: input.data.cron,
        enabled: input.data.enabled ?? true,
        lastRunAt: null,
        lastRunId: null,
        lastError: null,
        meta: { createdAt: at, updatedAt: at, createdBy: 'human' },
      }
      await tableOf<PerfPlan>('perfplans').put(id, plan)
      schedulePerfPlan(plan)
      send(res, 201, { ok: true, item: plan })
      return
    }

    {
      const planMatch = /^\/qa\/api\/perf\/plans\/([^/]+)$/.exec(path)
      if (planMatch) {
        const planId = decodeURIComponent(planMatch[1])
        const table = tableOf<PerfPlan>('perfplans')
        const existing = (await table.get(planId)) ?? null
        if (!existing) throw new HttpError(404, `压测计划不存在：${planId}`)
        if (method === 'GET') {
          send(res, 200, { ok: true, item: existing })
          return
        }
        if (method === 'PATCH') {
          const input = perfPlanPatch.safeParse(await readJson(req))
          if (!input.success) throw new HttpError(422, input.error.issues[0]?.message ?? '参数不合法')
          if (input.data.scenarioId) {
            const scenario = (await tableOf<PerfScenario>('perfscenarios').get(input.data.scenarioId)) ?? null
            if (!scenario) throw new HttpError(422, `压测场景不存在：${input.data.scenarioId}`)
          }
          if (input.data.cron) {
            try {
              cronNext(input.data.cron)
            } catch (error) {
              throw new HttpError(422, `cron 表达式不合法：${errorText(error)}`)
            }
          }
          const updated: PerfPlan = {
            ...existing,
            ...(input.data.name !== undefined ? { name: input.data.name } : {}),
            ...(input.data.scenarioId !== undefined ? { scenarioId: input.data.scenarioId } : {}),
            ...(input.data.cron !== undefined ? { cron: input.data.cron } : {}),
            ...(input.data.enabled !== undefined ? { enabled: input.data.enabled } : {}),
            meta: { ...existing.meta, updatedAt: nowIso() },
          }
          await table.put(planId, updated)
          schedulePerfPlan(updated)
          send(res, 200, { ok: true, item: updated })
          return
        }
        if (method === 'DELETE') {
          clearPerfPlanTimer(planId)
          await table.delete?.(planId)
          send(res, 200, { ok: true })
          return
        }
        throw new HttpError(404, '未知的压测计划路由')
      }
    }

    {
      const planRunMatch = /^\/qa\/api\/perf\/plans\/([^/]+)\/run$/.exec(path)
      if (planRunMatch && method === 'POST') {
        const planId = decodeURIComponent(planRunMatch[1])
        const plan = (await tableOf<PerfPlan>('perfplans').get(planId)) ?? null
        if (!plan) throw new HttpError(404, `压测计划不存在：${planId}`)
        const scenario = (await tableOf<PerfScenario>('perfscenarios').get(plan.scenarioId)) ?? null
        if (!scenario) throw new HttpError(422, `压测场景不存在：${plan.scenarioId}`)
        if (scenario.status === 'draft') throw new HttpError(409, `压测场景 ${scenario.id} 为草稿，请先在压测场景页确认`)
        const executed = await runPerfScenarioShared(scenario, plan.projectId || DEFAULT_PROJECT_ID)
        const updated: PerfPlan = {
          ...plan,
          lastRunId: executed.run.id,
          lastRunAt: nowIso(),
          lastError: null,
          updatedAt: nowIso(),
        }
        await tableOf<PerfPlan>('perfplans').put(planId, updated)
        send(res, 200, { ok: true, run: executed.run, result: executed.result, item: updated })
        return
      }
    }

    /* ---------------- 服务器数据采集（v1.15）：Prometheus 兼容 HTTP 查询 ---------------- */

    const listPerfCollectors = async (): Promise<PerfCollector[]> => {
      const rows: PerfCollector[] = []
      for await (const [, item] of tableOf<PerfCollector>('perfcollectors').entries()) rows.push(item)
      return rows.sort((a, b) => a.id.localeCompare(b.id))
    }

    const collectorUrl = (raw: string): URL => {
      try {
        return assertUrlAllowed(raw)
      } catch (error) {
        throw new HttpError(422, `采集器地址不可用：${errorText(error)}`)
      }
    }

    interface PromPoint { t: number; v: number }
    interface PromSeries { metric: Record<string, string>; points: PromPoint[] }

    const promValue = (value: unknown): PromPoint | null => {
      if (!Array.isArray(value) || value.length < 2) return null
      const t = Number(value[0])
      const v = Number(value[1])
      if (!Number.isFinite(t) || !Number.isFinite(v)) return null
      return { t, v }
    }

    const normalizePromResult = (payload: unknown): PromSeries[] => {
      const body = payload as { status?: string; error?: string; data?: { resultType?: string; result?: unknown[] } }
      if (!body || body.status !== 'success') throw new HttpError(424, `采集器返回失败：${body?.error ?? '未知错误'}`)
      const result = Array.isArray(body.data?.result) ? body.data?.result ?? [] : []
      const series: PromSeries[] = []
      for (const raw of result) {
        const item = raw as { metric?: Record<string, string>; values?: unknown[]; value?: unknown }
        const points: PromPoint[] = []
        if (Array.isArray(item.values)) {
          for (const point of item.values) {
            const parsed = promValue(point)
            if (parsed) points.push(parsed)
          }
        } else {
          const parsed = promValue(item.value)
          if (parsed) points.push(parsed)
        }
        if (points.length > 0) series.push({ metric: item.metric ?? {}, points })
      }
      return series.slice(0, 8)
    }

    interface PromStats { count: number; min: number; max: number; avg: number; last: number }

    const queryPrometheus = async (
      collector: PerfCollector,
      expr: string,
      rangeSeconds: number,
      stepSeconds: number,
    ): Promise<{ series: PromSeries[]; stats: PromStats; query: { expr: string; start: number; end: number; step: number } }> => {
      const base = collectorUrl(collector.baseUrl)
      const url = new URL(base.toString().replace(/\/+$/, '') + '/api/v1/query_range')
      const end = Math.floor(Date.now() / 1000)
      const start = end - rangeSeconds
      url.searchParams.set('query', expr)
      url.searchParams.set('start', String(start))
      url.searchParams.set('end', String(end))
      url.searchParams.set('step', String(stepSeconds))
      const controller = new AbortController()
      const timer = setTimeout(() => controller.abort(), 6_000)
      let payload: unknown
      try {
        const response = await fetch(url, { signal: controller.signal })
        if (!response.ok) throw new HttpError(424, `采集器返回 HTTP ${response.status}`)
        payload = await response.json()
      } catch (error) {
        if (error instanceof HttpError) throw error
        throw new HttpError(424, `采集器查询失败：${humanizeHostError(error, { target: url.host, fallback: '无法连接采集器，请确认服务已启动' })}`)
      } finally {
        clearTimeout(timer)
      }
      const series = normalizePromResult(payload)
      const values = series.flatMap((item) => item.points.map((point) => point.v))
      const stats: PromStats = values.length > 0
        ? {
            count: values.length,
            min: Math.min(...values),
            max: Math.max(...values),
            avg: values.reduce((sum, item) => sum + item, 0) / values.length,
            last: values[values.length - 1] ?? 0,
          }
        : { count: 0, min: 0, max: 0, avg: 0, last: 0 }
      return { series, stats, query: { expr, start, end, step: stepSeconds } }
    }

    const readQueryParams = (body: Record<string, unknown>): { expr: string; rangeSeconds: number; stepSeconds: number } => {
      const expr = typeof body.expr === 'string' ? body.expr.trim() : ''
      if (!expr || expr.length > 2_000) throw new HttpError(422, 'PromQL 表达式不能为空且不超过 2000 字符')
      const range = Number(body.rangeSeconds ?? 900)
      const step = Number(body.stepSeconds ?? 60)
      if (!Number.isFinite(range) || range < 60 || range > 86_400) throw new HttpError(422, '时间范围需在 60–86400 秒之间')
      if (!Number.isFinite(step) || step < 5 || step > 3_600) throw new HttpError(422, '步长需在 5–3600 秒之间')
      return { expr, rangeSeconds: Math.round(range), stepSeconds: Math.round(step) }
    }

    if (method === 'GET' && path === '/qa/api/perf/collectors') {
      send(res, 200, { ok: true, items: await listPerfCollectors() })
      return
    }

    if (method === 'POST' && path === '/qa/api/perf/collectors') {
      const input = perfCollectorCreate.safeParse(await readJson(req))
      if (!input.success) throw new HttpError(422, input.error.issues[0]?.message ?? '参数不合法')
      collectorUrl(input.data.baseUrl)
      const id = await nextEntityId(store, DEFAULT_PROJECT_ID, 'pcoll')
      const at = nowIso()
      const collector: PerfCollector = {
        id,
        projectId: activeProjectId,
        name: input.data.name,
        description: input.data.description ?? '',
        baseUrl: input.data.baseUrl,
        panels: [],
        meta: { createdAt: at, updatedAt: at, createdBy: 'human' },
      }
      await tableOf<PerfCollector>('perfcollectors').put(id, collector)
      send(res, 201, { ok: true, item: collector })
      return
    }

    {
      const collectorMatch = /^\/qa\/api\/perf\/collectors\/([^/]+)(?:\/(query|test))?$/.exec(path)
      if (collectorMatch) {
        const collectorId = decodeURIComponent(collectorMatch[1])
        const action = collectorMatch[2] ?? ''
        const table = tableOf<PerfCollector>('perfcollectors')
        const existing = (await table.get(collectorId)) ?? null
        if (!existing) throw new HttpError(404, `性能采集器不存在：${collectorId}`)
        if (method === 'POST' && action === 'query') {
          const params = readQueryParams((await readJson(req)) as Record<string, unknown>)
          const result = await queryPrometheus(existing, params.expr, params.rangeSeconds, params.stepSeconds)
          send(res, 200, { ok: true, collectorId, fetchedAt: nowIso(), ...result })
          return
        }
        if (method === 'POST' && action === 'test') {
          const startedAt = Date.now()
          const result = await queryPrometheus(existing, 'up', 300, 60)
          send(res, 200, { ok: true, collectorId, latencyMs: Date.now() - startedAt, samples: result.stats.count, series: result.series.length })
          return
        }
        if (action) throw new HttpError(404, '未知的采集器操作')
        if (method === 'GET') {
          send(res, 200, { ok: true, item: existing })
          return
        }
        if (method === 'PATCH') {
          const input = perfCollectorPatch.safeParse(await readJson(req))
          if (!input.success) throw new HttpError(422, input.error.issues[0]?.message ?? '参数不合法')
          if (input.data.baseUrl) collectorUrl(input.data.baseUrl)
          const updated: PerfCollector = {
            ...existing,
            ...(input.data.name !== undefined ? { name: input.data.name } : {}),
            ...(input.data.description !== undefined ? { description: input.data.description } : {}),
            ...(input.data.baseUrl !== undefined ? { baseUrl: input.data.baseUrl } : {}),
            ...(input.data.panels !== undefined ? { panels: input.data.panels } : {}),
            meta: { ...existing.meta, updatedAt: nowIso() },
          }
          await table.put(collectorId, updated)
          send(res, 200, { ok: true, item: updated })
          return
        }
        if (method === 'DELETE') {
          await table.delete?.(collectorId)
          send(res, 200, { ok: true })
          return
        }
        throw new HttpError(404, '未知的采集器路由')
      }
    }

    /* ---------------- APP 自动化：Android 运行环境（#108） ---------------- */

    if (method === 'GET' && path === '/qa/api/android/toolchain') {
      const toolchain = await withAndroidToolchain(() => getAndroidToolchain().probe())
      send(res, 200, { ok: true, toolchain })
      return
    }

    if (method === 'POST' && path === '/qa/api/android/toolchain/preferences') {
      const body = (await readJson(req)) as Record<string, unknown>
      const input: AndroidToolchainPreferencesInput = {}
      if (body && typeof body === 'object') {
        if ('javaPath' in body) {
          if (body.javaPath !== null && typeof body.javaPath !== 'string') throw new HttpError(422, 'javaPath 必须是字符串或 null')
          input.javaPath = body.javaPath as string | null
        }
        if ('androidSdkRoot' in body) {
          if (body.androidSdkRoot !== null && typeof body.androidSdkRoot !== 'string') {
            throw new HttpError(422, 'androidSdkRoot 必须是字符串或 null')
          }
          input.androidSdkRoot = body.androidSdkRoot as string | null
        }
      }
      const toolchain = await withAndroidToolchain(() => getAndroidToolchain().savePreferences(input))
      send(res, 200, { ok: true, toolchain })
      return
    }

    if (method === 'POST' && path === '/qa/api/android/sdk/bootstrap') {
      const body = (await readJson(req)) as Record<string, unknown>
      if (!body || typeof body !== 'object') throw new HttpError(422, '请求体必须是 JSON 对象')
      const acceptLicense = body.acceptLicense === true
      const javaPath = typeof body.javaPath === 'string' && body.javaPath.trim() ? body.javaPath.trim() : undefined
      const sdkRoot = typeof body.sdkRoot === 'string' && body.sdkRoot.trim() ? body.sdkRoot.trim() : undefined
      const job = await withAndroidToolchain(() =>
        getAndroidToolchain().bootstrap({
          acceptLicense,
          ...(javaPath ? { javaPath } : {}),
          ...(sdkRoot ? { sdkRoot } : {}),
        }),
      )
      send(res, 202, { ok: true, job })
      return
    }

    if (method === 'GET' && path === '/qa/api/android/images') {
      const force = url.searchParams.get('refresh') === '1'
      const catalog = await withAndroidToolchain(() => getAndroidImages().listCatalog(force))
      send(res, 200, { ok: true, images: catalog })
      return
    }

    const androidImageInstall = /^\/qa\/api\/android\/images\/([^/]+)\/install$/.exec(path)
    if (androidImageInstall && method === 'POST') {
      const imageId = decodeURIComponent(androidImageInstall[1])
      const job = await withAndroidToolchain(() => getAndroidImages().install(imageId))
      send(res, 202, { ok: true, job })
      return
    }

    const androidImageMatch = /^\/qa\/api\/android\/images\/([^/]+)$/.exec(path)
    if (androidImageMatch && method === 'DELETE') {
      const imageId = decodeURIComponent(androidImageMatch[1])
      const result = await withAndroidToolchain(() => getAndroidImages().remove(imageId))
      send(res, 200, { ok: true, result })
      return
    }

    if (method === 'GET' && path === '/qa/api/android/avds') {
      const projectId = resolveActiveProjectId(req, url)
      const catalog = await withAndroidToolchain(() => getAndroidAvds().list())
      const defaultAvd = await readAndroidDefaultAvd(projectId)
      const avds = catalog.avds.map((item) => ({ ...item, isDefault: item.name === defaultAvd }))
      send(res, 200, { ok: true, avds: { ...catalog, avds, defaultAvd, projectId } })
      return
    }
    if (method === 'POST' && path === '/qa/api/android/avds') {
      const body = (await readJson(req)) as {
        name?: unknown
        imageId?: unknown
        deviceProfile?: unknown
        ramMb?: unknown
        diskGb?: unknown
      }
      const avd = await withAndroidToolchain(() => getAndroidAvds().create(body))
      send(res, 201, { ok: true, avd })
      return
    }
    const androidAvdDefaultMatch = /^\/qa\/api\/android\/avds\/([^/]+)\/default$/.exec(path)
    if (androidAvdDefaultMatch && method === 'POST') {
      const name = decodeURIComponent(androidAvdDefaultMatch[1])
      const catalog = await withAndroidToolchain(() => getAndroidAvds().list())
      if (!catalog.avds.some((item) => item.name === name)) {
        throw new HttpError(404, '虚拟设备「' + name + '」不存在。')
      }
      const projectId = resolveActiveProjectId(req, url)
      await saveAndroidDefaultAvd(projectId, name)
      send(res, 200, { ok: true, defaultAvd: name, projectId })
      return
    }
    const androidAvdMatch = /^\/qa\/api\/android\/avds\/([^/]+)$/.exec(path)
    if (androidAvdMatch && method === 'PATCH') {
      const name = decodeURIComponent(androidAvdMatch[1])
      const body = (await readJson(req)) as { name?: unknown }
      const projectId = resolveActiveProjectId(req, url)
      const avd = await withAndroidToolchain(() => getAndroidAvds().rename(name, body))
      // 改名同步工作区默认偏好，避免默认标记指向旧名称。
      if ((await readAndroidDefaultAvd(projectId)) === name) {
        await saveAndroidDefaultAvd(projectId, avd.name)
      }
      send(res, 200, { ok: true, avd })
      return
    }
    if (androidAvdMatch && method === 'DELETE') {
      const name = decodeURIComponent(androidAvdMatch[1])
      const projectId = resolveActiveProjectId(req, url)
      const result = await withAndroidToolchain(() => getAndroidAvds().remove(name))
      await clearAndroidDefaultAvd(projectId, name)
      send(res, 200, { ok: true, result })
      return
    }
    if (method === 'GET' && path === '/qa/api/android/device-profiles') {
      const result = await withAndroidToolchain(() => getAndroidAvds().devices())
      send(res, 200, { ok: true, sdkReady: result.sdkReady, profiles: result.profiles })
      return
    }

    if (method === 'GET' && path === '/qa/api/android/sessions') {
      const sessions = await withAndroidToolchain(() => getAndroidSessions().sessions())
      send(res, 200, { ok: true, sessions })
      return
    }
    const androidSessionLogMatch = /^\/qa\/api\/android\/sessions\/([^/]+)\/log$/.exec(path)
    if (androidSessionLogMatch && method === 'GET') {
      const name = decodeURIComponent(androidSessionLogMatch[1])
      const result = await withAndroidToolchain(() => getAndroidSessions().readLog(name))
      send(res, 200, { ok: true, ...result })
      return
    }
    const androidAvdActionMatch = /^\/qa\/api\/android\/avds\/([^/]+)\/(start|stop)$/.exec(path)
    if (androidAvdActionMatch && method === 'POST') {
      const name = decodeURIComponent(androidAvdActionMatch[1])
      if (androidAvdActionMatch[2] === 'start') {
        const job = await withAndroidToolchain(() => getAndroidSessions().start(name))
        send(res, 202, { ok: true, job })
        return
      }
      const result = await withAndroidToolchain(() => getAndroidSessions().stop(name))
      send(res, 200, { ok: true, result })
      return
    }

    /* ---------------- Android 设备投屏、触控与截图（#43） ---------------- */

    if (method === 'GET' && path === '/qa/api/android/screen') {
      const serial = (url.searchParams.get('serial') ?? '').trim()
      if (!serial) throw new HttpError(422, '缺少设备序列号 serial。')
      const screen = await withAndroidToolchain(() => getAndroidRemote().screen(serial))
      send(res, 200, { ok: true, screen })
      return
    }

    if (method === 'POST' && path === '/qa/api/android/input') {
      const body = (await readJson(req)) as Record<string, unknown>
      if (!body || typeof body !== 'object') throw new HttpError(422, '请求体必须是 JSON 对象')
      const serial = typeof body.serial === 'string' ? body.serial.trim() : ''
      if (!serial) throw new HttpError(422, '缺少设备序列号 serial。')
      const action = body.action
      let input: AndroidInput
      if (action === 'tap') {
        input = { action, x: typeof body.x === 'number' ? body.x : Number.NaN, y: typeof body.y === 'number' ? body.y : Number.NaN }
      } else if (action === 'swipe') {
        input = {
          action,
          x1: typeof body.x1 === 'number' ? body.x1 : Number.NaN,
          y1: typeof body.y1 === 'number' ? body.y1 : Number.NaN,
          x2: typeof body.x2 === 'number' ? body.x2 : Number.NaN,
          y2: typeof body.y2 === 'number' ? body.y2 : Number.NaN,
          durationMs: typeof body.durationMs === 'number' ? body.durationMs : undefined,
        }
      } else if (action === 'text') {
        input = { action, text: typeof body.text === 'string' ? body.text : '' }
      } else if (action === 'key') {
        input = { action, key: body.key as AndroidKeyName }
      } else {
        throw new HttpError(422, '不支持的输入操作，仅支持 tap / swipe / text / key。')
      }
      const result = await withAndroidToolchain(() => getAndroidRemote().input(serial, input))
      send(res, 200, { ok: true, result })
      return
    }

    if (method === 'POST' && path === '/qa/api/android/screenshot') {
      const body = (await readJson(req)) as Record<string, unknown>
      if (!body || typeof body !== 'object') throw new HttpError(422, '请求体必须是 JSON 对象')
      const serial = typeof body.serial === 'string' ? body.serial.trim() : ''
      if (!serial) throw new HttpError(422, '缺少设备序列号 serial。')
      const { root } = await resolveArtifactPaths(activeProjectId)
      const screenshotDir = await probeWritableDir(join(root, 'android', 'screenshots'))
      const screenshot = await withAndroidToolchain(() => getAndroidRemote().screenshot(serial, { screenshotDir }))
      send(res, 200, { ok: true, screenshot })
      return
    }

    const androidJobMatch = /^\/qa\/api\/android\/jobs\/([^/]+)(\/cancel)?$/.exec(path)
    if (androidJobMatch) {
      const jobId = decodeURIComponent(androidJobMatch[1])
      if (androidJobMatch[2] && method === 'POST') {
        const job =
          getAndroidToolchain().cancelJob(jobId) ??
          getAndroidImages().cancelJob(jobId) ??
          getAndroidSessions().cancelJob(jobId)
        if (!job) throw new HttpError(404, 'Android 任务不存在或已过期')
        send(res, 200, { ok: true, job })
        return
      }
      if (!androidJobMatch[2] && method === 'GET') {
        const job =
          getAndroidToolchain().getJob(jobId) ?? getAndroidImages().getJob(jobId) ?? getAndroidSessions().getJob(jobId)
        if (!job) throw new HttpError(404, 'Android 任务不存在或已过期')
        send(res, 200, { ok: true, job })
        return
      }
      throw new HttpError(404, '未知的 Android 任务路由')
    }

    /* ---------------- APP 自动化（v1.7）：设备登记 + 脚本资产 ---------------- */

    const listDevices = async (): Promise<DeviceRecord[]> => {
      const rows: DeviceRecord[] = []
      for await (const [, item] of tableOf<DeviceRecord>('devices').entries()) rows.push(item)
      return rows.sort((a, b) => a.id.localeCompare(b.id))
    }

    if (method === 'GET' && path === '/qa/api/devices') {
      send(res, 200, { ok: true, items: await listDevices() })
      return
    }

    if (method === 'GET' && path === '/qa/api/devices/detect') {
      let adbPath: string | null = null
      let detectError: string | null = null
      let adbEnv: NodeJS.ProcessEnv | undefined
      const found: Array<{
        serial: string
        state: string
        model: string
        os: string
        resolution: string
        activeTask: string
        source: 'emulator' | 'physical'
      }> = []
      // 优先使用平台自管的 Android SDK adb（#108 安装后不在 PATH 中）；未安装时回退 PATH 探测。
      try {
        const toolchain = await getAndroidToolchain().probe()
        if (toolchain.sdk.adb) {
          adbPath = toolchain.sdk.adb
          adbEnv = { ...process.env, ANDROID_SDK_ROOT: toolchain.sdk.root, ANDROID_HOME: toolchain.sdk.root }
        }
      } catch {
        // 工具链探测失败时继续走 PATH 回退，避免探测异常阻断设备检查。
      }
      if (!adbPath) {
        try {
          const subprocess = ctx.subprocess as { resolveExecutable?: (command: string) => Promise<string> } | undefined
          if (!subprocess?.resolveExecutable) throw new Error('当前宿主未提供 subprocess 服务')
          adbPath = await subprocess.resolveExecutable('adb')
        } catch (error) {
          detectError = error instanceof Error ? error.message : String(error)
        }
      }
      if (adbPath) {
        try {
          const output = execFileSync(adbPath, ['devices', '-l'], { encoding: 'utf8', timeout: 3_000, env: adbEnv })
          for (const line of output.split('\n').slice(1)) {
            const trimmed = line.trim()
            if (!trimmed) continue
            const [serial, state, ...rest] = trimmed.split(/\s+/)
            const modelMatch = /model:(\S+)/.exec(rest.join(' '))
            // 只对已授权在线的设备补系统版本/分辨率/前台应用；每条命令独立超时，失败留空。
            const probe = (args: string[]): string => {
              try {
                return execFileSync(adbPath as string, ['-s', serial, 'shell', ...args], { encoding: 'utf8', timeout: 1_500, env: adbEnv }).trim()
              } catch {
                return ''
              }
            }
            const online = state === 'device'
            const osProp = online ? probe(['getprop', 'ro.build.version.release']) : ''
            const sizeText = online ? probe(['wm', 'size']) : ''
            const sizeMatch = /(\d+)x(\d+)/.exec(sizeText)
            const focusText = online ? probe(['dumpsys', 'window', 'windows']) : ''
            const focusMatch = /mCurrentFocus=([^\n]+)/.exec(focusText)
            found.push({
              serial,
              state,
              model: modelMatch?.[1] ?? '',
              os: osProp ? 'Android ' + osProp : '',
              resolution: sizeMatch ? sizeMatch[1] + '×' + sizeMatch[2] : '',
              activeTask: focusMatch ? focusMatch[1]?.trim().slice(0, 120) ?? '' : '',
              // 模拟器 serial 形如 emulator-5554；无线真机为 IP:port，其余视为 USB 真机（#111）。
              source: serial.startsWith('emulator-') || /^\d{1,3}(?:\.\d{1,3}){3}:\d+$/.test(serial) ? 'emulator' : 'physical',
            })
          }
        } catch (error) {
          detectError = error instanceof Error ? error.message : String(error)
        }
      }
      send(res, 200, {
        ok: true,
        adb: { available: Boolean(adbPath), path: adbPath },
        devices: found,
        hint: adbPath
          ? found.length === 0
            ? '已找到 adb，但没有已连接且授权调试的设备。'
            : null
          : '未找到 adb：v1 只做设备登记与脚本资产；真机执行需要 Android SDK platform-tools（v2 计划）。',
        error: detectError,
      })
      return
    }

    if (method === 'POST' && path === '/qa/api/devices') {
      const input = deviceCreate.safeParse(await readJson(req))
      if (!input.success) throw new HttpError(422, input.error.issues[0]?.message ?? '参数不合法')
      const id = await nextEntityId(store, DEFAULT_PROJECT_ID, 'device')
      const at = nowIso()
      const item: DeviceRecord = {
        id,
        name: input.data.name,
        platform: input.data.platform ?? 'android',
        serial: input.data.serial ?? '',
        status: input.data.status ?? 'offline',
        source: 'manual',
        note: input.data.note ?? '',
        meta: { createdAt: at, updatedAt: at, createdBy: 'human' },
      }
      await tableOf<DeviceRecord>('devices').put(id, item)
      send(res, 201, { ok: true, item })
      return
    }

    {
      const deviceMatch = /^\/qa\/api\/devices\/([^/]+)$/.exec(path)
      if (deviceMatch) {
        const deviceId = decodeURIComponent(deviceMatch[1])
        const table = tableOf<DeviceRecord>('devices')
        const existing = (await table.get(deviceId)) ?? null
        if (!existing) throw new HttpError(404, `设备不存在：${deviceId}`)
        if (method === 'GET') {
          send(res, 200, { ok: true, item: existing })
          return
        }
        if (method === 'PATCH') {
          const input = devicePatch.safeParse(await readJson(req))
          if (!input.success) throw new HttpError(422, input.error.issues[0]?.message ?? '参数不合法')
          const updated: DeviceRecord = {
            ...existing,
            ...(input.data.name !== undefined ? { name: input.data.name } : {}),
            ...(input.data.platform !== undefined ? { platform: input.data.platform } : {}),
            ...(input.data.serial !== undefined ? { serial: input.data.serial } : {}),
            ...(input.data.status !== undefined ? { status: input.data.status } : {}),
            ...(input.data.note !== undefined ? { note: input.data.note } : {}),
            meta: { ...existing.meta, updatedAt: nowIso() },
          }
          await table.put(deviceId, updated)
          send(res, 200, { ok: true, item: updated })
          return
        }
        if (method === 'DELETE') {
          await table.delete?.(deviceId)
          send(res, 200, { ok: true })
          return
        }
        throw new HttpError(404, '未知的设备路由')
      }
    }

    const listAppScripts = async (): Promise<AppScript[]> => {
      const rows: AppScript[] = []
      for await (const [, item] of tableOf<AppScript>('appscripts').entries()) rows.push(item)
      return rows.sort((a, b) => a.id.localeCompare(b.id))
    }

    if (method === 'GET' && path === '/qa/api/appscripts') {
      send(res, 200, { ok: true, items: await listAppScripts() })
      return
    }

    if (method === 'POST' && path === '/qa/api/appscripts') {
      const input = appScriptCreate.safeParse(await readJson(req))
      if (!input.success) throw new HttpError(422, input.error.issues[0]?.message ?? '参数不合法')
      const id = await nextEntityId(store, DEFAULT_PROJECT_ID, 'app')
      const at = nowIso()
      const item: AppScript = {
        id,
        name: input.data.name,
        platform: input.data.platform ?? 'android',
        description: input.data.description ?? '',
        source: input.data.source ?? '',
        lastRunId: null,
        meta: { createdAt: at, updatedAt: at, createdBy: 'human' },
      }
      await tableOf<AppScript>('appscripts').put(id, item)
      send(res, 201, { ok: true, item })
      return
    }

    {
      const appMatch = /^\/qa\/api\/appscripts\/([^/]+)$/.exec(path)
      if (appMatch) {
        const scriptId = decodeURIComponent(appMatch[1])
        const table = tableOf<AppScript>('appscripts')
        const existing = (await table.get(scriptId)) ?? null
        if (!existing) throw new HttpError(404, `APP 脚本不存在：${scriptId}`)
        if (method === 'GET') {
          send(res, 200, { ok: true, item: existing })
          return
        }
        if (method === 'PATCH') {
          const input = appScriptPatch.safeParse(await readJson(req))
          if (!input.success) throw new HttpError(422, input.error.issues[0]?.message ?? '参数不合法')
          const updated: AppScript = {
            ...existing,
            ...(input.data.name !== undefined ? { name: input.data.name } : {}),
            ...(input.data.platform !== undefined ? { platform: input.data.platform } : {}),
            ...(input.data.description !== undefined ? { description: input.data.description } : {}),
            ...(input.data.source !== undefined ? { source: input.data.source } : {}),
            meta: { ...existing.meta, updatedAt: nowIso() },
          }
          await table.put(scriptId, updated)
          send(res, 200, { ok: true, item: updated })
          return
        }
        if (method === 'DELETE') {
          await table.delete?.(scriptId)
          send(res, 200, { ok: true })
          return
        }
        throw new HttpError(404, '未知的 APP 脚本路由')
      }
    }


    /* ---------------- APP 公共流程（v1.14）：可复用步骤片段资产 ---------------- */

    const listAppFlows = async (): Promise<AppFlow[]> => {
      const rows: AppFlow[] = []
      for await (const [, item] of tableOf<AppFlow>('appflows').entries()) rows.push(item)
      return rows.sort((a, b) => a.id.localeCompare(b.id))
    }

    if (method === 'GET' && path === '/qa/api/appflows') {
      send(res, 200, { ok: true, items: await listAppFlows() })
      return
    }

    if (method === 'POST' && path === '/qa/api/appflows') {
      const input = appFlowCreate.safeParse(await readJson(req))
      if (!input.success) throw new HttpError(422, input.error.issues[0]?.message ?? '参数不合法')
      const id = await nextEntityId(domain, DEFAULT_PROJECT_ID, 'aflow')
      const at = nowIso()
      const item: AppFlow = {
        id,
        name: input.data.name,
        description: input.data.description ?? '',
        content: input.data.content ?? '',
        meta: { createdAt: at, updatedAt: at, createdBy: 'human' },
      }
      await tableOf<AppFlow>('appflows').put(id, item)
      send(res, 201, { ok: true, item })
      return
    }

    {
      const appFlowMatch = /^\/qa\/api\/appflows\/([^/]+)$/.exec(path)
      if (appFlowMatch) {
        const flowId = decodeURIComponent(appFlowMatch[1])
        const table = tableOf<AppFlow>('appflows')
        const existing = (await table.get(flowId)) ?? null
        if (!existing) throw new HttpError(404, `APP 公共流程不存在：${flowId}`)
        if (method === 'GET') {
          send(res, 200, { ok: true, item: existing })
          return
        }
        if (method === 'PATCH') {
          const input = appFlowPatch.safeParse(await readJson(req))
          if (!input.success) throw new HttpError(422, input.error.issues[0]?.message ?? '参数不合法')
          const updated: AppFlow = {
            ...existing,
            ...(input.data.name !== undefined ? { name: input.data.name } : {}),
            ...(input.data.description !== undefined ? { description: input.data.description } : {}),
            ...(input.data.content !== undefined ? { content: input.data.content } : {}),
            meta: { ...existing.meta, updatedAt: nowIso() },
          }
          await table.put(flowId, updated)
          send(res, 200, { ok: true, item: updated })
          return
        }
        if (method === 'DELETE') {
          await table.delete?.(flowId)
          send(res, 200, { ok: true })
          return
        }
        throw new HttpError(404, '未知的 APP 公共流程路由')
      }
    }

    if (method === 'GET' && path === '/qa/api/reports/summary') {
      const days = Math.min(Math.max(Number(url.searchParams.get('days') ?? 7) || 7, 1), 90)
      const requested = (url.searchParams.get('format') ?? 'md').toLowerCase()
      const format = requested === 'json' || requested === 'html' ? requested : 'md'
      const all = await collect(runs)
      send(res, 200, { ok: true, ...buildRunsReport(all, { days, format }) })
      return
    }

    if (method === 'GET' && path === '/qa/api/runs') {
      const kind = url.searchParams.get('kind')
      const status = url.searchParams.get('status')
      const limit = Math.min(Math.max(Number(url.searchParams.get('limit') ?? 20) || 20, 1), 100)
      const items = (await collect(runs))
        .filter((item) => !kind || item.kind === kind)
        .filter((item) => !status || item.status === status)
        .sort((a, b) => b.startedAt.localeCompare(a.startedAt))
        .slice(0, limit)
        .map((item) => sanitizeRun(item))
      send(res, 200, { ok: true, items })
      return
    }

    /** 运行产物根目录设置与当前生效目录（#122）。 */
    const runConfigPayload = async (): Promise<Record<string, unknown>> => {
      const config = await readRunsConfig()
      const effective = await resolveArtifactPaths(activeProjectId)
      return {
        ok: true,
        config,
        effective: {
          root: effective.root,
          source: effective.source,
          workspaceRoot: effective.workspaceRoot,
        },
        legacyRoot: effective.legacyRoot,
        envOverride: Boolean(process.env.QA_ARTIFACTS_DIR?.trim()),
      }
    }

    if (method === 'GET' && path === '/qa/api/runs/config') {
      send(res, 200, await runConfigPayload())
      return
    }

    if (method === 'PATCH' && path === '/qa/api/runs/config') {
      const input = runsConfigPatch.safeParse(await readJson(req))
      if (!input.success) throw new HttpError(422, input.error.issues[0]?.message ?? '参数不合法')
      const normalized = await normalizeArtifactsDir(input.data.artifactsDir, activeProjectId)
      if (!normalized.ok) throw new HttpError(422, normalized.error)
      await saveRunsConfig({ artifactsDir: normalized.value })
      send(res, 200, await runConfigPayload())
      return
    }

    const runArtifactsMatch = /^\/qa\/api\/runs\/(RUN-\d{3,})\/artifacts$/.exec(path)
    if (method === 'GET' && runArtifactsMatch) {
      const id = runArtifactsMatch[1]
      const item = await runs.get(id)
      if (!item) throw new HttpError(404, `运行记录不存在：${id}`)
      const info = await describeRunArtifacts(activeProjectId, id, item.artifactsDir)
      send(res, 200, { ok: true, ...info, artifacts: item.artifacts ?? [] })
      return
    }

    const runRevealMatch = /^\/qa\/api\/runs\/(RUN-\d{3,})\/reveal$/.exec(path)
    if (method === 'POST' && runRevealMatch) {
      const id = runRevealMatch[1]
      const item = await runs.get(id)
      if (!item) throw new HttpError(404, `运行记录不存在：${id}`)
      const info = await describeRunArtifacts(activeProjectId, id, item.artifactsDir)
      if (!info.exists) throw new HttpError(404, `该运行还没有产物目录：${info.dir}`)
      await revealInFileManager(info.dir)
      send(res, 200, { ok: true, dir: info.dir, legacy: info.legacy })
      return
    }

    const cancelMatch = /^\/qa\/api\/runs\/(RUN-\d{3,})\/cancel$/.exec(path)
    if (method === 'POST' && cancelMatch) {
      const id = cancelMatch[1]
      const item = await runs.get(id)
      if (!item) throw new HttpError(404, `运行记录不存在：${id}`)
      if (item.status !== 'queued' && item.status !== 'running') {
        throw new HttpError(422, `运行已结束（${item.status}），无法取消`)
      }
      const controller = activeRuns.get(id)
      const canceled: Run = { ...item, status: 'canceled', error: '执行已取消', finishedAt: nowIso(), updatedAt: nowIso() }
      await runs.put(id, canceled)
      if (controller) {
        activeRuns.delete(id)
        controller.abort()
      }
      send(res, 200, { ok: true, item: canceled, canceled: true })
      return
    }

    if (method === 'GET' && idMatch('/qa/api/runs')) {
      const id = idMatch('/qa/api/runs') as string
      const item = await runs.get(id)
      if (!item) throw new HttpError(404, `运行记录不存在：${id}`)
      send(res, 200, { ok: true, item: sanitizeRun(item) })
      return
    }

    /** 删除单条运行记录；默认仅删记录，显式传 deleteArtifacts=true 时同步清理 runs/<RUN-ID> 产物目录。 */
    const deleteSingleRun = async (
      id: string,
      deleteArtifacts: boolean,
    ): Promise<{ id: string; artifactsDeleted: boolean; artifactsDir: string | null; unlinkedDefectId: string | null }> => {
      const item = await runs.get(id)
      if (!item) throw new HttpError(404, `运行记录不存在：${id}`)
      if (item.status === 'queued' || item.status === 'running') {
        throw new HttpError(422, `运行 ${id} 尚未结束，请先取消后再删除`)
      }
      let unlinkedDefectId: string | null = null
      if (item.defectId) {
        const linked = await defects.get(item.defectId)
        if (linked && linked.runId === id) {
          await defects.put(linked.id, { ...linked, runId: null, updatedAt: nowIso() })
          unlinkedDefectId = linked.id
        }
      }
      await runs.delete?.(id)
      let artifactsDeleted = false
      let artifactsDir: string | null = null
      if (deleteArtifacts) {
        const info = await describeRunArtifacts(activeProjectId, id, item.artifactsDir)
        const resolvedDir = resolve(info.dir)
        const expectedDir = resolve(info.root, 'runs', id)
        if (
          info.exists &&
          resolvedDir === expectedDir &&
          basename(resolvedDir) === id &&
          basename(dirname(resolvedDir)) === 'runs'
        ) {
          await rm(resolvedDir, { recursive: true, force: true })
          artifactsDeleted = true
          artifactsDir = resolvedDir
        }
      }
      return { id, artifactsDeleted, artifactsDir, unlinkedDefectId }
    }

    if (method === 'DELETE' && idMatch('/qa/api/runs')) {
      const id = idMatch('/qa/api/runs') as string
      const queryFlag = (url.searchParams.get('deleteArtifacts') ?? '').toLowerCase()
      let deleteArtifacts = queryFlag === '1' || queryFlag === 'true'
      if (!deleteArtifacts) {
        try {
          const body = (await readJson(req)) as Record<string, unknown> | null
          if (body && typeof body === 'object' && body.deleteArtifacts === true) deleteArtifacts = true
        } catch {
          /* 允许 DELETE 不携带 JSON body */
        }
      }
      const outcome = await deleteSingleRun(id, deleteArtifacts)
      send(res, 200, { ok: true, ...outcome })
      return
    }

    if (method === 'POST' && path === '/qa/api/runs/batch-delete') {
      const body = (await readJson(req)) as Record<string, unknown> | null
      const rawIds = Array.isArray(body?.ids) ? body.ids : []
      const ids = Array.from(
        new Set(rawIds.map((item) => (typeof item === 'string' ? item.trim() : '')).filter((item) => item.length > 0)),
      )
      if (ids.length === 0) throw new HttpError(422, '请至少选择一条要删除的运行记录')
      if (ids.length > 100) throw new HttpError(422, '单次最多批量删除 100 条运行记录')
      const deleteArtifacts = body?.deleteArtifacts === true
      const deletedIds: string[] = []
      const skipped: Array<{ id: string; reason: string }> = []
      let artifactsDeletedCount = 0
      for (const id of ids) {
        try {
          const outcome = await deleteSingleRun(id, deleteArtifacts)
          deletedIds.push(outcome.id)
          if (outcome.artifactsDeleted) artifactsDeletedCount += 1
        } catch (error) {
          skipped.push({
            id,
            reason: error instanceof HttpError ? error.message : error instanceof Error ? error.message : String(error),
          })
        }
      }
      send(res, 200, { ok: true, deletedIds, skipped, artifactsDeletedCount })
      return
    }

    const reportMatch = /^\/qa\/api\/runs\/(RUN-\d{3,})\/report$/.exec(path)
    if (method === 'GET' && reportMatch) {
      const id = reportMatch[1]
      const rawItem = await runs.get(id)
      if (!rawItem) throw new HttpError(404, `运行记录不存在：${id}`)
      const item = sanitizeRun(rawItem)
      const requested = (url.searchParams.get('format') ?? 'md').toLowerCase()
      const linked = item.defectId ? ((await defects.get(item.defectId)) ?? null) : null
      const webScript = item.kind === 'web' ? ((await webscripts.get(item.request.url.replace(/^web:\/\//, ''))) ?? null) : null
      if (requested === 'pdf') {
        const html = buildRunReport(item, linked, 'html', webScript).content
        try {
          const pdf = await renderReportPdf(html)
          send(res, 200, { ok: true, format: 'pdf', filename: `${item.id}.pdf`, contentType: 'application/pdf', contentBase64: pdf.toString('base64') })
        } catch (error) {
          throw new HttpError(502, `PDF 渲染失败：${error instanceof Error ? error.message : String(error)}`)
        }
        return
      }
      const format = requested === 'json' || requested === 'html' ? requested : 'md'
      send(res, 200, { ok: true, ...buildRunReport(item, linked, format, webScript) })
      return
    }

    /* ---------- M4：AI 失败归因与缺陷闭环 ---------- */

    const analyzeMatch = /^\/qa\/api\/runs\/(RUN-\d{3,})\/analyze$/.exec(path)
    if (method === 'POST' && analyzeMatch) {
      const id = analyzeMatch[1]
      const run = await runs.get(id)
      if (!run) throw new HttpError(404, `运行记录不存在：${id}`)
      if (run.status === 'passed') throw new HttpError(422, '通过的运行不需要失败归因')
      const analysis = await analyzeRun(run)
      const updated: Run = { ...run, analysis, updatedAt: nowIso() }
      await runs.put(id, updated)
      send(res, 200, { ok: true, analysis, run: updated })
      return
    }

    /** 套件/计划执行：按顺序逐个执行节点流，每个节点流落一条 RUN（同步）。 */
    const runSuiteScenarios = runSuiteScenariosShared



    /* ---------------- 项目设置与数据（v1.3）：备份 / 恢复 ---------------- */

    if (method === 'GET' && path === '/qa/api/backup') {
      const tables: Record<string, Record<string, unknown>> = {}
      for (const name of Object.keys(domainSpec.tables)) {
        const table = store.table<Record<string, unknown>>(name)
        const rows: Record<string, unknown> = {}
        for await (const [key, value] of table.entries()) rows[key] = value as Record<string, unknown>
        tables[name] = rows
      }
      send(res, 200, { ok: true, exportedAt: nowIso(), formatVersion: 1, tables })
      return
    }

    if (method === 'POST' && path === '/qa/api/backup/restore') {
      const body = (await readJson(req)) as { backup?: unknown; confirm?: unknown }
      if (body.confirm !== 'RESTORE') throw new HttpError(400, '恢复备份需要输入 RESTORE 确认')
      const backup = body.backup as { tables?: Record<string, unknown> } | undefined
      if (!backup || typeof backup !== 'object' || !backup.tables || typeof backup.tables !== 'object') {
        throw new HttpError(422, '备份数据格式不正确：缺少 tables')
      }
      const known = new Set(Object.keys(domainSpec.tables))
      for (const name of Object.keys(backup.tables)) {
        if (!known.has(name)) throw new HttpError(422, `备份包含未知数据表：${name}`)
      }
      const counts: Record<string, number> = {}
      for (const name of Object.keys(domainSpec.tables)) {
        const table = store.table<Record<string, unknown>>(name)
        const rows = (backup.tables[name] ?? {}) as Record<string, unknown>
        const keys: string[] = []
        for await (const [key] of table.entries()) keys.push(key)
        for (const key of keys) await table.delete?.(key)
        let written = 0
        for (const [key, value] of Object.entries(rows)) {
          if (!value || typeof value !== 'object' || Array.isArray(value)) {
            throw new HttpError(422, `备份表 ${name} 的记录 ${key} 不是对象`)
          }
          await table.put(key, value as Record<string, unknown>)
          written += 1
        }
        counts[name] = written
      }
      await ensureDefaultProject(domain)
      send(res, 200, { ok: true, restoredAt: nowIso(), counts })
      return
    }

    /* ---------------- 测试夹具（v1.2） ---------------- */

    if (method === 'GET' && path === '/qa/api/fixtures') {
      const items = (await collect(fixtures)).sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
      send(res, 200, { ok: true, items, total: items.length })
      return
    }

    if (method === 'POST' && path === '/qa/api/fixtures') {
      const input = fixtureCreate.safeParse(await readJson(req))
      if (!input.success) throw new HttpError(422, input.error.issues[0]?.message ?? '参数不合法')
      const steps = await normalizeScenarioSteps(input.data.steps ?? [], (key) => Promise.resolve(interfaces.get(key)).then((v) => v ?? null))
      const afterSteps = await normalizeScenarioSteps(input.data.afterSteps ?? [], (key) => Promise.resolve(interfaces.get(key)).then((v) => v ?? null))
      const at = nowIso()
      const id = await nextEntityId(domain, DEFAULT_PROJECT_ID, 'fixture')
      const item: Fixture = {
        id,
        projectId: activeProjectId,
        name: input.data.name,
        description: input.data.description ?? '',
        before: input.data.before ?? '',
        after: input.data.after ?? '',
        steps,
        afterSteps,
        createdAt: at,
        updatedAt: at,
        createdBy: 'human',
      }
      await fixtures.put(id, item)
      send(res, 201, { ok: true, item })
      return
    }

    if (method === 'PATCH' && /^\/qa\/api\/fixtures\/[^/]+$/.test(path)) {
      const id = decodeURIComponent(path.slice('/qa/api/fixtures/'.length))
      const current = (await fixtures.get(id)) ?? null
      if (!current) throw new HttpError(404, `测试夹具不存在：${id}`)
      const input = fixturePatch.safeParse(await readJson(req))
      if (!input.success) throw new HttpError(422, input.error.issues[0]?.message ?? '参数不合法')
      const steps =
        input.data.steps === undefined
          ? current.steps
          : await normalizeScenarioSteps(input.data.steps, (key) => Promise.resolve(interfaces.get(key)).then((v) => v ?? null))
      const afterSteps =
        input.data.afterSteps === undefined
          ? (current.afterSteps ?? [])
          : await normalizeScenarioSteps(input.data.afterSteps, (key) => Promise.resolve(interfaces.get(key)).then((v) => v ?? null))
      const item: Fixture = { ...current, ...input.data, steps, afterSteps, updatedAt: nowIso() }
      await fixtures.put(id, item)
      send(res, 200, { ok: true, item })
      return
    }

    if (method === 'DELETE' && /^\/qa\/api\/fixtures\/[^/]+$/.test(path)) {
      const id = decodeURIComponent(path.slice('/qa/api/fixtures/'.length))
      if (!(await fixtures.get(id))) throw new HttpError(404, `测试夹具不存在：${id}`)
      const referencing = (await collect(scenarios)).filter((scenario) => scenario.fixtureId === id)
      if (referencing.length > 0) {
        throw new HttpError(409, `测试夹具正被节点流引用：${referencing.map((scenario) => scenario.id).join('、')}，请先解除引用后再删除`)
      }
      await fixtures.delete?.(id)
      send(res, 200, { ok: true, id })
      return
    }

    /* ---------------- 测试套件（v1.2）：组合节点流并执行 ---------------- */

    if (method === 'GET' && path === '/qa/api/suites') {
      const kindFilter = url.searchParams.get('kind')
      const items = (await collect(suites))
        .filter((suite) => !kindFilter || suite.kind === kindFilter)
        .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
      send(res, 200, { ok: true, items, total: items.length })
      return
    }

    if (method === 'POST' && path === '/qa/api/suites') {
      const input = suiteCreate.safeParse(await readJson(req))
      if (!input.success) throw new HttpError(422, input.error.issues[0]?.message ?? '参数不合法')
      if (input.data.kind === 'app') {
        for (const scriptId of input.data.appScriptIds ?? []) {
          if (!(await tableOf<AppScript>('appscripts').get(scriptId))) throw new HttpError(404, `APP 脚本不存在：${scriptId}`)
        }
      }
      const at = nowIso()
      const id = await nextEntityId(domain, DEFAULT_PROJECT_ID, 'suite')
      const item: Suite = {
        id,
        projectId: activeProjectId,
        name: input.data.name,
        description: input.data.description ?? '',
        kind: input.data.kind ?? 'scenario',
        scenarioIds: input.data.scenarioIds ?? [],
        webScriptIds: input.data.webScriptIds ?? [],
        appScriptIds: input.data.appScriptIds ?? [],
        createdAt: at,
        updatedAt: at,
        createdBy: 'human',
      }
      await suites.put(id, item)
      send(res, 201, { ok: true, item })
      return
    }

    if (method === 'PATCH' && /^\/qa\/api\/suites\/[^/]+$/.test(path)) {
      const id = decodeURIComponent(path.slice('/qa/api/suites/'.length))
      const current = (await suites.get(id)) ?? null
      if (!current) throw new HttpError(404, `测试套件不存在：${id}`)
      const input = suitePatch.safeParse(await readJson(req))
      if (!input.success) throw new HttpError(422, input.error.issues[0]?.message ?? '参数不合法')
      const nextKind = input.data.kind ?? current.kind
      const nextAppScriptIds = input.data.appScriptIds ?? current.appScriptIds
      if (nextKind === 'app') {
        for (const scriptId of nextAppScriptIds) {
          if (!(await tableOf<AppScript>('appscripts').get(scriptId))) throw new HttpError(404, `APP 脚本不存在：${scriptId}`)
        }
      }
      const item: Suite = { ...current, ...input.data, updatedAt: nowIso() }
      await suites.put(id, item)
      send(res, 200, { ok: true, item })
      return
    }

    if (method === 'DELETE' && /^\/qa\/api\/suites\/[^/]+$/.test(path)) {
      const id = decodeURIComponent(path.slice('/qa/api/suites/'.length))
      const current = (await suites.get(id)) ?? null
      if (!current) throw new HttpError(404, `测试套件不存在：${id}`)
      const referencingPlans = (await collect(plans)).filter((plan) => plan.suiteId === id)
      if (referencingPlans.length > 0) {
        throw new HttpError(409, `测试套件正被测试计划引用：${referencingPlans.map((plan) => plan.id).join('、')}，请先解除引用后再删除`)
      }
      await suites.delete?.(id)
      send(res, 200, { ok: true, id })
      return
    }

    if (method === 'POST' && /^\/qa\/api\/suites\/[^/]+\/run$/.test(path)) {
      const id = decodeURIComponent(path.slice('/qa/api/suites/'.length, path.length - '/run'.length))
      const suite = (await suites.get(id)) ?? null
      if (!suite) throw new HttpError(404, `测试套件不存在：${id}`)
      // APP 套件在执行能力接入前直接返回明确原因，不要求环境参数（避免误导为参数错误）。
      if (suite.kind === 'app') {
        throw new HttpError(422, 'APP 串行套件自动执行需接入 Appium 与真机/模拟器，当前可维护套件与回归清单。')
      }
      const body = (await readJson(req)) as {
        environmentId?: unknown
        variables?: unknown
        timeoutMs?: unknown
      }
      if (typeof body.environmentId !== 'string' || body.environmentId.length === 0) {
        throw new HttpError(400, '执行套件需要提供环境 environmentId')
      }
      const variables =
        body.variables && typeof body.variables === 'object' && !Array.isArray(body.variables)
          ? (body.variables as Record<string, string>)
          : undefined
      const timeoutMs = typeof body.timeoutMs === 'number' ? body.timeoutMs : undefined
      if (suite.kind === 'web') {
        if (suite.webScriptIds.length === 0) throw new HttpError(422, '该测试套件还没有 Web 用例')
        const results = await runSuiteWebScriptsShared(suite.webScriptIds, body.environmentId, variables, timeoutMs, suite.projectId)
        send(res, 200, { ok: true, suite, results })
        return
      }
      if (suite.scenarioIds.length === 0) throw new HttpError(422, '该测试套件还没有节点流')
      const results = await runSuiteScenarios(suite.scenarioIds, body.environmentId, variables, timeoutMs, suite.projectId)
      send(res, 200, { ok: true, suite, results })
      return
    }

    /* ---------------- 执行计划（v1.2）：保存套件与执行时间，支持立即执行 ---------------- */

    if (method === 'GET' && path === '/qa/api/plans') {
      const items = (await collect(plans))
        .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
        .map((plan) => ({
          ...plan,
          nextRunAt: planNextRunAt(plan)?.toISOString() ?? null,
          scheduleError: planScheduleError(plan),
        }))
      send(res, 200, { ok: true, items, total: items.length })
      return
    }

    if (method === 'POST' && path === '/qa/api/plans') {
      const input = planCreate.safeParse(await readJson(req))
      if (!input.success) throw new HttpError(422, input.error.issues[0]?.message ?? '参数不合法')
      const at = nowIso()
      const id = await nextEntityId(domain, DEFAULT_PROJECT_ID, 'plan')
      const item: Plan = {
        id,
        projectId: activeProjectId,
        name: input.data.name,
        suiteId: input.data.suiteId ?? null,
        environmentId: input.data.environmentId ?? null,
        cron: input.data.cron ?? '0 9 * * 1-5',
        enabled: input.data.enabled ?? false,
        lastRunId: null,
        lastRunAt: null,
        lastError: null,
        createdAt: at,
        updatedAt: at,
        createdBy: 'human',
      }
      if (item.environmentId && !(await environments.get(item.environmentId))) {
        throw new HttpError(404, `测试环境不存在：${item.environmentId}`)
      }
      try {
        cronNext(item.cron)
      } catch (cronError) {
        throw new HttpError(422, errorText(cronError))
      }
      const createError = planScheduleError(item)
      if (item.enabled && createError) throw new HttpError(422, `启用定时执行前需先完善计划：${createError}`)
      await plans.put(id, item)
      schedulePlan(item)
      send(res, 201, {
        ok: true,
        item: {
          ...item,
          nextRunAt: planNextRunAt(item)?.toISOString() ?? null,
          scheduleError: planScheduleError(item),
        },
      })
      return
    }

    if (method === 'PATCH' && /^\/qa\/api\/plans\/[^/]+$/.test(path)) {
      const id = decodeURIComponent(path.slice('/qa/api/plans/'.length))
      const current = (await plans.get(id)) ?? null
      if (!current) throw new HttpError(404, `执行计划不存在：${id}`)
      const input = planPatch.safeParse(await readJson(req))
      if (!input.success) throw new HttpError(422, input.error.issues[0]?.message ?? '参数不合法')
      const item: Plan = { ...current, ...input.data, updatedAt: nowIso() }
      if (item.environmentId && !(await environments.get(item.environmentId))) {
        throw new HttpError(404, `测试环境不存在：${item.environmentId}`)
      }
      try {
        cronNext(item.cron)
      } catch (cronError) {
        throw new HttpError(422, errorText(cronError))
      }
      const patchError = planScheduleError(item)
      if (item.enabled && patchError) throw new HttpError(422, `启用定时执行前需先完善计划：${patchError}`)
      await plans.put(id, item)
      if (item.enabled) {
        schedulePlan(item)
      } else {
        clearPlanTimer(item.id)
        await plans.put(id, { ...item, lastError: null })
      }
      send(res, 200, {
        ok: true,
        item: {
          ...item,
          nextRunAt: planNextRunAt(item)?.toISOString() ?? null,
          scheduleError: planScheduleError(item),
        },
      })
      return
    }

    if (method === 'DELETE' && /^\/qa\/api\/plans\/[^/]+$/.test(path)) {
      const id = decodeURIComponent(path.slice('/qa/api/plans/'.length))
      const current = (await plans.get(id)) ?? null
      if (!current) throw new HttpError(404, `执行计划不存在：${id}`)
      clearPlanTimer(id)
      await plans.delete?.(id)
      send(res, 200, { ok: true })
      return
    }

    if (method === 'POST' && /^\/qa\/api\/plans\/[^/]+\/run$/.test(path)) {
      const id = decodeURIComponent(path.slice('/qa/api/plans/'.length, path.length - '/run'.length))
      const plan = (await plans.get(id)) ?? null
      if (!plan) throw new HttpError(404, `执行计划不存在：${id}`)
      if (!plan.suiteId) throw new HttpError(422, '执行计划尚未绑定测试套件')
      const suite = (await suites.get(plan.suiteId)) ?? null
      if (!suite) throw new HttpError(404, `测试套件不存在：${plan.suiteId}`)
      const body = (await readJson(req)) as { environmentId?: unknown; timeoutMs?: unknown }
      const environmentId =
        typeof body.environmentId === 'string' && body.environmentId.length > 0
          ? body.environmentId
          : plan.environmentId
      if (!environmentId) throw new HttpError(400, '立即执行需要提供环境 environmentId')
      let results: Array<{ runId: string; status: string }>
      if (suite.kind === 'web') {
        if (suite.webScriptIds.length === 0) throw new HttpError(422, '绑定的测试套件还没有 Web 用例')
        results = await runSuiteWebScriptsShared(
          suite.webScriptIds,
          environmentId,
          undefined,
          typeof body.timeoutMs === 'number' ? body.timeoutMs : undefined,
          suite.projectId,
        )
      } else {
        if (suite.scenarioIds.length === 0) throw new HttpError(422, '绑定的测试套件还没有节点流')
        results = await runSuiteScenarios(
          suite.scenarioIds,
          environmentId,
          undefined,
          typeof body.timeoutMs === 'number' ? body.timeoutMs : undefined,
          suite.projectId,
        )
      }
      const updated: Plan = {
        ...plan,
        lastRunId: results.at(-1)?.runId ?? null,
        lastRunAt: nowIso(),
        lastError: null,
        updatedAt: nowIso(),
      }
      await plans.put(plan.id, updated)
      schedulePlan(updated)
      send(res, 200, { ok: true, plan: updated, results })
      return
    }

    /* ---------------- 待澄清事项（v1.2，功能测试） ---------------- */

    if (method === 'GET' && path === '/qa/api/clarifications') {
      const moduleId = url.searchParams.get('moduleId')
      const status = url.searchParams.get('status')
      const all = await collect(clarifications)
      const items = all
        .filter((item) => (!moduleId || item.moduleId === moduleId) && (!status || item.status === status))
        .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
      send(res, 200, {
        ok: true,
        items,
        counts: { total: all.length, open: all.filter((item) => item.status === 'open').length },
      })
      return
    }

    if (method === 'POST' && path === '/qa/api/clarifications') {
      const input = clarificationCreate.safeParse(await readJson(req))
      if (!input.success) throw new HttpError(422, input.error.issues[0]?.message ?? '参数不合法')
      if (input.data.moduleId) {
        const mod = (await functionModules.get(input.data.moduleId)) ?? null
        if (!mod) throw new HttpError(404, `功能模块不存在：${input.data.moduleId}`)
      }
      const at = nowIso()
      const id = await nextEntityId(domain, DEFAULT_PROJECT_ID, 'clar')
      const item: Clarification = {
        id,
        projectId: activeProjectId,
        moduleId: input.data.moduleId ?? null,
        title: input.data.title,
        detail: input.data.detail ?? '',
        status: 'open',
        createdAt: at,
        updatedAt: at,
        createdBy: 'human',
      }
      await clarifications.put(id, item)
      await recordGenerated('clarification', [id])
      send(res, 201, { ok: true, item })
      return
    }

    if (method === 'PATCH' && /^\/qa\/api\/clarifications\/[^/]+$/.test(path)) {
      const id = decodeURIComponent(path.slice('/qa/api/clarifications/'.length))
      const current = (await clarifications.get(id)) ?? null
      if (!current) throw new HttpError(404, `待澄清事项不存在：${id}`)
      const input = clarificationPatch.safeParse(await readJson(req))
      if (!input.success) throw new HttpError(422, input.error.issues[0]?.message ?? '参数不合法')
      if (input.data.moduleId) {
        const mod = (await functionModules.get(input.data.moduleId)) ?? null
        if (!mod) throw new HttpError(404, `功能模块不存在：${input.data.moduleId}`)
      }
      const item: Clarification = { ...current, ...input.data, updatedAt: nowIso() }
      await clarifications.put(id, item)
      send(res, 200, { ok: true, item })
      return
    }

    if (method === 'GET' && path === '/qa/api/generations/latest') {
      // #121：页面横幅读取最近一次 AI 生成记录；待确认数量按资产当前状态实时统计，不写死。
      const latest = (await collect(generationRecords)).sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))[0] ?? null
      if (!latest) {
        send(res, 200, { ok: true, record: null, pending: null, total: 0 })
        return
      }
      const detail = await describeGeneration(latest)
      send(res, 200, { ok: true, record: latest, pending: detail.pending, total: detail.total })
      return
    }

    if (method === 'DELETE' && /^\/qa\/api\/generations\/[^/]+$/.test(path)) {
      // #123：只删生成记录，已生成的规则、测试点与澄清都保留。
      const id = decodeURIComponent(path.slice('/qa/api/generations/'.length))
      const existing = await generationRecords.get(id)
      if (!existing) throw new HttpError(404, `生成记录不存在：${id}`)
      await generationRecords.delete?.(id)
      send(res, 200, { ok: true, id })
      return
    }

    if (method === 'POST' && /^\/qa\/api\/generations\/[^/]+\/confirm$/.test(path)) {
      const rawId = path.slice('/qa/api/generations/'.length, -'/confirm'.length)
      const id = decodeURIComponent(rawId)
      const record = (await generationRecords.get(id)) ?? null
      if (!record) throw new HttpError(404, `生成记录不存在：${id}`)
      let updated = 0
      for (const ruleId of record.ruleIds) {
        const item = await businessRules.get(ruleId)
        if (!item || item.status !== 'draft') continue
        await businessRules.put(ruleId, { ...item, status: 'confirmed', updatedAt: nowIso() })
        updated += 1
      }
      for (const pointId of record.pointIds) {
        const item = await testpoints.get(pointId)
        if (!item || item.status !== 'draft') continue
        await testpoints.put(pointId, { ...item, status: 'confirmed', updatedAt: nowIso() })
        updated += 1
      }
      for (const clarificationId of record.clarificationIds) {
        const item = await clarifications.get(clarificationId)
        if (!item || item.status !== 'open') continue
        await clarifications.put(clarificationId, { ...item, status: 'resolved', updatedAt: nowIso() })
        updated += 1
      }
      const detail = await describeGeneration(record)
      send(res, 200, { ok: true, updated, pending: detail.pending, record })
      return
    }

    if (method === 'GET' && path === '/qa/api/assets/export') {
      const format = (url.searchParams.get('format') ?? 'yaml').toLowerCase()
      if (format !== 'yaml' && format !== 'json') throw new HttpError(422, 'format 仅支持 yaml 或 json')
      const tables = ['projects', 'docs', 'functionmodules', 'businessrules', 'testpoints', 'cases', 'interfaces', 'environments', 'scenarios', 'fixtures', 'suites', 'plans', 'webscripts', 'perfscenarios', 'devices', 'appscripts'] as const
      const payload: Record<string, unknown> = {}
      for (const name of tables) {
        const rows: unknown[] = []
        for await (const [, value] of tableOf<Record<string, unknown>>(name as never).entries()) rows.push(value)
        payload[name] = rows
      }
      const exportedAt = nowIso()
      const body = format === 'json' ? JSON.stringify({ exportedAt, formatVersion: 1, ...payload }, null, 2) : toYaml({ exportedAt, formatVersion: 1, ...payload })
      const filename = `qa-assets-${new Date().toISOString().slice(0, 10)}.${format === 'json' ? 'json' : 'yaml'}`
      send(res, 200, { ok: true, filename, contentType: format === 'json' ? 'application/json; charset=utf-8' : 'application/yaml; charset=utf-8', content: body })
      return
    }

    if (method === 'GET' && path === '/qa/api/defects/export') {
      const all: Defect[] = []
      for await (const [, item] of tableOf<Defect>('defects').entries()) all.push(item)
      const sorted = all.sort((a, b) => a.id.localeCompare(b.id))
      const label: Record<string, string> = { blocker: '阻断', critical: '严重', normal: '一般', minor: '轻微' }
      const lines = [
        '# 缺陷台账',
        '',
        `- 导出时间：${nowIso()}`,
        `- 缺陷总数：${sorted.length}（未关闭 ${sorted.filter((item) => item.status !== 'closed').length}）`,
        '',
        '| 编号 | 标题 | 严重级 | 状态 | 关联运行 | 更新时间 |',
        '| --- | --- | --- | --- | --- | --- |',
        ...sorted.map((item) =>
          `| ${item.id} | ${item.title.replace(/\|/g, '\\|')} | ${label[item.severity] ?? item.severity} | ${item.status} | ${item.runId ?? '-'} | ${item.updatedAt} |`,
        ),
        '',
        '## 明细',
        '',
        ...sorted.flatMap((item) => [
          `### ${item.id} ${item.title}`,
          '',
          `- 严重级：${label[item.severity] ?? item.severity}；状态：${item.status}`,
          `- 关联运行：${item.runId ?? '-'}`,
          ...(item.description ? [`- 描述：${item.description}`] : []),
          ...(item.expected ? [`- 预期：${item.expected}`] : []),
          ...(item.actual ? [`- 实际：${item.actual}`] : []),
          ...(item.steps.length > 0 ? ['- 复现步骤：', ...item.steps.map((step, index) => `  ${index + 1}. ${step.replace(/^\s*\d+[.、)]\s+/, '')}`)] : []),
          '',
        ]),
      ]
      send(res, 200, {
        ok: true,
        filename: `defects-${new Date().toISOString().slice(0, 10)}.md`,
        contentType: 'text/markdown; charset=utf-8',
        count: sorted.length,
        content: lines.join('\n'),
      })
      return
    }

    if (method === 'GET' && path === '/qa/api/defects') {
      const status = url.searchParams.get('status')
      const assignee = url.searchParams.get('assignee')?.trim() ?? ''
      const limit = Math.min(Math.max(Number(url.searchParams.get('limit') ?? 50) || 50, 1), 100)
      const all = await collect(defects)
      const filtered = all
        .filter((item) => !status || item.status === status)
        .filter((item) => !assignee || item.assignee === assignee)
      const items = filtered.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt)).slice(0, limit)
      const byStatus: Record<Defect['status'], number> = { open: 0, in_progress: 0, resolved: 0, closed: 0 }
      for (const item of filtered) byStatus[item.status] += 1
      send(res, 200, {
        ok: true,
        items,
        counts: {
          total: filtered.length,
          open: filtered.filter((item) => item.status !== 'closed').length,
          byStatus,
        },
      })
      return
    }

    if (method === 'POST' && path === '/qa/api/defects') {
      const input = defectCreate.safeParse(await readJson(req))
      if (!input.success) throw new HttpError(422, input.error.issues[0]?.message ?? '参数不合法')
      const runId = input.data.runId ?? null
      let run: Run | null = null
      if (runId) {
        run = (await runs.get(runId)) ?? null
        if (!run) throw new HttpError(404, `运行记录不存在：${runId}`)
        if (run.defectId) throw new HttpError(409, `该运行已关联缺陷：${run.defectId}`)
      }
      const iface = run?.interfaceId ? (await interfaces.get(run.interfaceId)) ?? null : null
      const derived = run ? deriveDefectFromRun(run, iface) : null
      const at = nowIso()
      const id = await nextEntityId(domain, DEFAULT_PROJECT_ID, 'bug')
      const item: Defect = {
        id,
        projectId: activeProjectId,
        runId,
        title: input.data.title?.trim() || derived?.title || '未命名缺陷',
        severity: input.data.severity ?? 'normal',
        status: 'open',
        description: input.data.description?.trim() ? input.data.description : (derived?.description ?? ''),
        expected: input.data.expected ?? derived?.expected ?? '',
        actual: input.data.actual ?? derived?.actual ?? '',
        steps: input.data.steps ?? derived?.steps ?? [],
        assignee: input.data.assignee?.trim() ?? '',
        createdAt: at,
        updatedAt: at,
        createdBy: 'human',
      }
      await defects.put(id, item)
      let updatedRun: Run | null = null
      if (run) {
        updatedRun = { ...run, defectId: id, updatedAt: at }
        await runs.put(run.id, updatedRun)
      }
      send(res, 201, { ok: true, item, run: updatedRun })
      return
    }

    if (method === 'PATCH' && idMatch('/qa/api/defects')) {
      const id = idMatch('/qa/api/defects') as string
      const input = defectPatch.safeParse(await readJson(req))
      if (!input.success) throw new HttpError(422, input.error.issues[0]?.message ?? '参数不合法')
      const existing = await defects.get(id)
      if (!existing) throw new HttpError(404, `缺陷不存在：${id}`)
      const next = input.data.status
      if (next && next !== existing.status) {
        const allowed = DEFECT_TRANSITIONS[existing.status] ?? []
        if (!allowed.includes(next)) {
          throw new HttpError(422, `缺陷状态不能从 ${existing.status} 直接变为 ${next}`)
        }
      }
      const updated: Defect = { ...existing, ...input.data, updatedAt: nowIso() }
      await defects.put(id, updated)
      send(res, 200, { ok: true, item: updated })
      return
    }

    if (method === 'DELETE' && idMatch('/qa/api/defects')) {
      const id = idMatch('/qa/api/defects') as string
      const existing = await defects.get(id)
      if (!existing) throw new HttpError(404, `缺陷不存在：${id}`)
      if (existing.runId) {
        const linked = await runs.get(existing.runId)
        if (linked && linked.defectId === id) {
          await runs.put(linked.id, { ...linked, defectId: null, updatedAt: nowIso() })
        }
      }
      await defects.delete?.(id)
      send(res, 200, { ok: true, id })
      return
    }


    /* ---------- M3：Web 自动化脚本与执行 ---------- */

    if (method === 'GET' && path === '/qa/api/webscripts') {
      const limit = Math.min(Math.max(Number(url.searchParams.get('limit') ?? 50) || 50, 1), 100)
      const items = (await collect(webscripts)).sort((a, b) => b.updatedAt.localeCompare(a.updatedAt)).slice(0, limit)
      send(res, 200, { ok: true, items })
      return
    }

    if (method === 'POST' && path === '/qa/api/webscripts') {
      const input = webScriptCreate.safeParse(await readJson(req))
      if (!input.success) throw new HttpError(422, input.error.issues[0]?.message ?? '参数不合法')
      const id = await nextEntityId(domain, DEFAULT_PROJECT_ID, 'web')
      const at = nowIso()
      const item: WebScript = {
        id,
        projectId: activeProjectId,
        name: input.data.name,
        description: input.data.description ?? '',
        source: input.data.source,
        headless: input.data.headless ?? true,
        lastRunId: null,
        createdAt: at,
        updatedAt: at,
        createdBy: 'human',
      }
      await webscripts.put(id, item)
      send(res, 201, { ok: true, item })
      return
    }

    const webMatch = /^\/qa\/api\/webscripts\/([^/]+)(\/execute)?$/.exec(path)

    if (method === 'GET' && webMatch && !webMatch[2]) {
      const id = decodeURIComponent(webMatch[1])
      const item = await webscripts.get(id)
      if (!item) throw new HttpError(404, `Web 脚本不存在：${id}`)
      send(res, 200, { ok: true, item })
      return
    }

    if (method === 'PATCH' && webMatch && !webMatch[2]) {
      const id = decodeURIComponent(webMatch[1])
      const existing = await webscripts.get(id)
      if (!existing) throw new HttpError(404, `Web 脚本不存在：${id}`)
      const input = webScriptPatch.safeParse(await readJson(req))
      if (!input.success) throw new HttpError(422, input.error.issues[0]?.message ?? '参数不合法')
      const item: WebScript = { ...existing, ...input.data, updatedAt: nowIso() }
      await webscripts.put(id, item)
      send(res, 200, { ok: true, item })
      return
    }

    if (method === 'POST' && webMatch && webMatch[2]) {
      const id = decodeURIComponent(webMatch[1])
      const script = await webscripts.get(id)
      if (!script) throw new HttpError(404, `Web 脚本不存在：${id}`)
      const body = (await readJson(req)) as Record<string, unknown>
      let baseUrl = typeof body.baseUrl === 'string' && body.baseUrl.trim() ? body.baseUrl.trim() : ''
      let environmentId: string | null = null
      let envVariables: Environment['variables'] = []
      let webSecrets: string[] = []
      if (typeof body.environmentId === 'string' && body.environmentId) {
        const rawEnv = await environments.get(body.environmentId)
        if (!rawEnv) throw new HttpError(404, `环境不存在：${body.environmentId}`)
        environmentId = rawEnv.id
        if (!baseUrl) baseUrl = rawEnv.baseUrl
        const env = await resolveEnvironment(rawEnv)
        envVariables = env.variables
        webSecrets = env.variables.filter((item) => item.secret).map((item) => item.value)
      }
      if (!baseUrl) throw new HttpError(422, '请选择测试环境或提供 baseUrl')
      let targetHost: string
      try {
        targetHost = new URL(baseUrl).hostname
      } catch {
        throw new HttpError(422, `baseUrl 不合法：${baseUrl}`)
      }
      if (!['127.0.0.1', 'localhost', '::1', '[::1]'].includes(targetHost)) {
        throw new HttpError(422, `当前仅允许执行本机回环地址（收到 ${targetHost}）`)
      }
      if (!ctx.subprocess) throw new HttpError(503, '当前宿主未提供 subprocess 服务，无法执行 Web 脚本')

      const variables: Record<string, string> = {}
      for (const entry of envVariables) variables[entry.key] = entry.value
      if (body.variables && typeof body.variables === 'object') {
        for (const [key, value] of Object.entries(body.variables as Record<string, unknown>)) {
          if (typeof value === 'string') variables[key] = value
        }
      }

      if (url.searchParams.get('async') === '1') {
        if (activeRuns.size >= MAX_ACTIVE_RUNS) {
          throw new HttpError(429, `当前并发执行已达上限（${MAX_ACTIVE_RUNS}），请稍后重试`)
        }
        const runId = await nextEntityId(domain, DEFAULT_PROJECT_ID, 'run')
        // #122 返修：开跑前确认产物根目录可写，并固化到运行记录。
        const webArtifactRoot = await resolveArtifactPaths(activeProjectId)
          .then((paths) => paths.root)
          .catch(() => artifactsRoot())
        try {
          await probeWritableDir(webArtifactRoot)
        } catch (error) {
          throw new HttpError(422, error instanceof Error ? error.message : String(error))
        }
        const createdAt = nowIso()
        const controller = new AbortController()
        const stub: Run = {
          id: runId,
          projectId: activeProjectId,
          kind: 'web',
          artifactsDir: webArtifactRoot,
          interfaceId: null,
          environmentId,
          request: { method: 'GET', url: `web://${script.id}`, headers: {}, body: null },
          response: null,
          assertions: [],
          extracted: {},
          steps: [],
          artifacts: [],
          defectId: null,
          analysis: null,
          status: 'queued',
          error: null,
          startedAt: createdAt,
          finishedAt: createdAt,
          createdAt,
          updatedAt: createdAt,
          createdBy: 'human',
        }
        await runs.put(runId, stub)
        activeRuns.set(runId, controller)
        send(res, 202, { ok: true, run: stub, async: true })
        void (async () => {
          const startedAt = nowIso()
          try {
            await runs.put(runId, { ...stub, status: 'running', startedAt, updatedAt: startedAt })
            const outcome = await runWebScript({
              script: script.source,
              baseUrl,
              variables,
              headless: script.headless,
              timeoutMs: typeof body.timeoutMs === 'number' ? body.timeoutMs : 60_000,
              runId,
              spawn: ctx.subprocess!.spawn.bind(ctx.subprocess) as unknown as WebSpawnFn,
              resolveExecutable: (command) => ctx.subprocess!.resolveExecutable(command),
              artifactsRoot: webArtifactRoot,
              signal: controller.signal,
            })
            const finishedAt = nowIso()
            const status = controller.signal.aborted ? 'canceled' : outcome.status
            const finalRun: Run = {
              ...stub,
              steps: outcome.steps.map((step, index) => ({
                index,
                nodeId: `N${index + 1}`,
                name: step.name,
                kind: 'web' as const,
                status: step.status,
                statusCode: null,
                ms: step.ms,
                assertions: [],
                extracted: {},
                error: redactText(step.error, webSecrets),
              })),
              artifacts: outcome.artifacts,
              status,
              error: controller.signal.aborted ? '执行已取消' : redactText(outcome.error, webSecrets),
              startedAt,
              finishedAt,
              updatedAt: finishedAt,
            }
            await runs.put(runId, finalRun)
            await webscripts.put(script.id, { ...script, lastRunId: runId, updatedAt: finishedAt })
            await writeRunLog(webArtifactRoot, runId, finalRun).catch(() => undefined)
          } catch (error) {
            const finishedAt = nowIso()
            const errMsg = controller.signal.aborted ? '执行已取消' : redactText(humanizeHostError(error, { fallback: 'Web 脚本执行异常' }), webSecrets)
            const failedRun: Run = {
              ...stub,
              status: controller.signal.aborted ? 'canceled' : 'error',
              error: errMsg,
              startedAt,
              finishedAt,
              updatedAt: finishedAt,
            }
            await runs.put(runId, failedRun)
            await writeRunLog(webArtifactRoot, runId, failedRun).catch(() => undefined)
          } finally {
            activeRuns.delete(runId)
          }
        })()
        return
      }

      const runId = await nextEntityId(domain, DEFAULT_PROJECT_ID, 'run')
      const webArtifactRoot = await resolveArtifactPaths(activeProjectId)
        .then((paths) => paths.root)
        .catch(() => artifactsRoot())
      try {
        await probeWritableDir(webArtifactRoot)
      } catch (error) {
        throw new HttpError(422, error instanceof Error ? error.message : String(error))
      }
      const startedAt = nowIso()
      const outcome: WebOutcome = await runWebScript({
        script: script.source,
        baseUrl,
        variables,
        headless: script.headless,
        timeoutMs: typeof body.timeoutMs === 'number' ? body.timeoutMs : 60_000,
        runId,
        spawn: ctx.subprocess.spawn.bind(ctx.subprocess) as unknown as WebSpawnFn,
        resolveExecutable: (command) => ctx.subprocess!.resolveExecutable(command),
        artifactsRoot: webArtifactRoot,
      })
      const finishedAt = nowIso()
      const run: Run = {
        id: runId,
        projectId: activeProjectId,
        kind: 'web',
        artifactsDir: webArtifactRoot,
        interfaceId: null,
        environmentId,
        request: { method: 'GET', url: `web://${script.id}`, headers: {}, body: null },
        response: null,
        assertions: [],
        extracted: {},
        steps: outcome.steps.map((step, index) => ({
          index,
          nodeId: `N${index + 1}`,
          name: step.name,
          kind: 'web' as const,
          status: step.status,
          statusCode: null,
          ms: step.ms,
          assertions: [],
          extracted: {},
          error: redactText(step.error, webSecrets),
        })),
        artifacts: outcome.artifacts,
        defectId: null,
        analysis: null,
        status: outcome.status,
        error: redactText(outcome.error, webSecrets),
        startedAt,
        finishedAt,
        createdAt: startedAt,
        updatedAt: finishedAt,
        createdBy: 'human',
      }
      await runs.put(runId, run)
      await webscripts.put(script.id, { ...script, lastRunId: runId, updatedAt: finishedAt })
      await writeRunLog(webArtifactRoot, runId, { ...run, projectId: activeProjectId }).catch(() => undefined)
      send(res, 200, { ok: true, run, result: outcome })
      return
    }

    if (method === 'POST' && path === '/qa/api/smoke') {
      const body = (await readJson(req)) as { note?: unknown }
      const id = `SMOKE-${Date.now()}`
      await smoke.put(id, {
        id,
        at: nowIso(),
        note: typeof body.note === 'string' ? body.note.slice(0, 200) : 'm2 smoke',
      })
      send(res, 200, { ok: true, total: smoke.size })
      return
    }

    throw new HttpError(404, `无此路由：${method} ${path}`)
  }

  const dispose = ctx.webServer.register({
    kind: 'prefix',
    path: '/qa/api',
    handler: async (req: IncomingMessage, res: ServerResponse) => {
      try {
        await ready
        await handle(req, res)
      } catch (error) {
        const status = error instanceof HttpError ? error.status : 500
        send(res, status, {
          ok: false,
          error: error instanceof HttpError ? error.message : humanizeHostError(error, { fallback: '服务内部异常，请稍后重试' }),
        })
      }
    },
  })
  ctx.effect(() => dispose)
  ctx.effect(() => () => {
    if (consistencyTimer) clearInterval(consistencyTimer)
    consistencyTimer = null
  })
}
