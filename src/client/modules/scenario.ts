/**
 * 接口自动化「测试用例（节点流）」模块：节点流列表、分组视图、编排抽屉、执行与历史结果抽屉。
 */
import type React from 'react'
import type { ClientKit } from '../kit.js'
import { isRunActive, runStatusLabel } from '../workbench-config.js'
import {
  assertionDraftsOf,
  createRulesEditor,
  extractDraftsOf,
  rulesDirty,
  validateRules,
  type AssertionDraft,
  type ExtractDraft,
  type RulesErrors,
} from '../rules-editor.js'

type RunAssertion = any
type RunRecord = any
type ApiAssertion = any
type ApiExtract = any
type ApiItem = any
type EnvItem = any
type FixtureItem = any

export interface StepDraft {
  kind: 'request' | 'wait'
  interfaceId: string
  name: string
  waitMs: string
  /** 步骤级请求体覆盖；留空时沿用接口定义。 */
  body: string
  /** 步骤级断言；为空时沿用接口定义。 */
  assertions: AssertionDraft[]
  /** 步骤级变量提取；为空时沿用接口定义。 */
  extracts: ExtractDraft[]
}

export const WAIT_MAX_MS = 10_000

export const emptyStepDraft = (): StepDraft => ({ kind: 'request', interfaceId: '', name: '', waitMs: '0', body: '', assertions: [], extracts: [] })

const clampWaitMs = (text: string): number => {
  const value = Number(text)
  if (!Number.isFinite(value)) return 0
  return Math.max(0, Math.min(WAIT_MAX_MS, Math.round(value)))
}

/** 步骤记录转编辑草稿：兼容接口快照中的断言与变量提取。 */
export const stepDraftOf = (step: {
  kind?: string | null
  interfaceId?: string | null
  name?: string | null
  waitMs?: number | null
  body?: string | null
  assertions?: unknown
  extracts?: unknown
}): StepDraft => ({
  kind: step.kind === 'wait' ? 'wait' : 'request',
  interfaceId: step.interfaceId ?? '',
  name: step.name ?? '',
  waitMs: String(step.waitMs ?? 0),
  body: step.body ?? '',
  assertions: assertionDraftsOf(step.assertions),
  extracts: extractDraftsOf(step.extracts),
})

export const stepDraftPayload = (step: StepDraft): Record<string, unknown> => {
  const payload: Record<string, unknown> = { kind: step.kind }
  const name = step.name.trim()
  if (name) payload.name = name
  if (step.kind === 'wait') {
    payload.interfaceId = null
    payload.waitMs = clampWaitMs(step.waitMs)
  } else {
    payload.interfaceId = step.interfaceId || null
    payload.waitMs = 0
    payload.body = step.body.trim() ? step.body : null
    const validated = validateRules({ assertions: step.assertions ?? [], extracts: step.extracts ?? [] })
    payload.assertions = validated.values.assertions
    payload.extracts = validated.values.extracts
  }
  return payload
}

export interface ScenarioStepRecord {
  nodeId: string
  name: string
  kind: 'request' | 'wait'
  interfaceId: string | null
  waitMs: number
  body?: string | null
  assertions: ApiAssertion[]
  extracts: ApiExtract[]
}

export interface ScenarioRecord {
  id: string
  name: string
  description: string
  fixtureId: string | null
  steps: ScenarioStepRecord[]
  status: string
  updatedAt: string
}

export interface ScenarioRunStep {
  index: number
  nodeId: string
  name: string
  kind: string
  status: string
  statusCode: number | null
  ms: number
  assertions: RunAssertion[]
  extracted: Record<string, string>
  request?: {
    method: string
    url: string
    headers?: Record<string, string>
    body?: string | null
  } | null
  response?: {
    status: number | null
    headers?: Record<string, string>
    bodyPreview?: string
  } | null
  error: string | null
}

export interface ScenarioRunRecord extends RunRecord {
  environmentId: string | null
  steps: ScenarioRunStep[]
}

export interface ScenarioResultData {
  runId: string
  status: string
  error: string | null
  ms: number
  environmentId: string | null
  steps: ScenarioRunStep[]
}

export function createScenarioModule(kit: ClientKit) {
  const {
    React,
    h,
    useState,
    useEffect,
    call,
    useLoad,
    useAutoRefresh,
    useRunPolling,
    nowText,
    Badge,
    StatCard,
    QaButton,
    QaSelect,
    QaInfoTip,
    ErrorBanner,
    Drawer,
    DrawerSection,
    Kv,
    Empty,
    Field,
    AssertionsTable,
    RunCancelButton,
    CsvImportButton,
    GenerateCasesDrawer,
    QaRowActions,
    downloadFile,
    navigateWorkbench,
  } = kit

  const rulesEditor = createRulesEditor(kit)

  const STEP_KIND_LABEL: Record<string, string> = { request: '调用接口', wait: '等待' }
  /** 与 host 的 scenarioStepInput 上限一致（steps.max(30)）。 */
  const MAX_SCENARIO_STEPS = 30

  function MethodPill({ method }: { method: string }): JSX.Element {
    const upper = String(method || 'GET').toUpperCase()
    const key = upper === 'FIX' || upper === 'WAIT' || upper === 'GET' || upper === 'POST' || upper === 'PUT' || upper === 'PATCH' || upper === 'DELETE'
      ? upper.toLowerCase()
      : 'wait'
    return h('span', { className: `qa-method-pill qa-method-${key}` }, upper)
  }

  const scenarioRunUrl = (scenarioId: string): string => `scenario://${scenarioId}`

  const runsOfScenario = (runs: ScenarioRunRecord[], scenarioId: string): ScenarioRunRecord[] =>
    runs.filter((run) => run.request?.url === scenarioRunUrl(scenarioId))

  const runToResultData = (run: ScenarioRunRecord): ScenarioResultData => ({
    runId: run.id,
    status: run.status,
    error: run.error,
    ms: (run.steps ?? []).reduce((sum, step) => sum + (Number.isFinite(step.ms) ? step.ms : 0), 0),
    environmentId: run.environmentId ?? null,
    steps: run.steps ?? [],
  })

  /** 只聚合各节点自己提取的变量；result.extracted 是环境变量全集，不在这里展示。 */
  const mergeExtracted = (steps: ScenarioRunStep[]): Array<[string, string]> => {
    const merged = new Map<string, string>()
    for (const step of steps) {
      for (const [key, value] of Object.entries(step.extracted ?? {})) merged.set(key, String(value))
    }
    return Array.from(merged.entries())
  }

  /** 尝试将字符串按 JSON 美化缩进；非 JSON 原样返回。 */
  const formatBodyPreview = (raw: string | null | undefined): { text: string; isJson: boolean } => {
    const text = (raw ?? '').trim()
    if (!text) return { text: '', isJson: false }
    try {
      const parsed = JSON.parse(text)
      return { text: JSON.stringify(parsed, null, 2), isJson: true }
    } catch {
      return { text: raw ?? '', isJson: false }
    }
  }

  /** 执行结果：总状态 + 逐节点进度流水（点击单步展开断言、原始请求头/请求体与响应体 JSON）。 */
  function ScenarioResultView(props: { data: ScenarioResultData; envName: string }): JSX.Element {
    const data = props.data
    const [expanded, setExpanded] = useState<Record<string, boolean>>({})
    const [stepTab, setStepTab] = useState<Record<string, 'assert' | 'request' | 'response'>>({})
    const [copiedKey, setCopiedKey] = useState<string | null>(null)
    const extracted = mergeExtracted(data.steps)
    const isOpen = (step: ScenarioRunStep, index: number): boolean => {
      const key = `${step.nodeId}-${index}`
      const saved = expanded[key]
      return typeof saved === 'boolean' ? saved : step.status !== 'passed'
    }
    const toggleStep = (step: ScenarioRunStep, index: number): void => {
      const key = `${step.nodeId}-${index}`
      setExpanded((prev) => {
        const current = typeof prev[key] === 'boolean' ? prev[key] : step.status !== 'passed'
        return { ...prev, [key]: !current }
      })
    }
    const copyText = (key: string, text: string): void => {
      if (!text) return
      const nav = typeof navigator !== 'undefined' ? navigator : null
      if (nav?.clipboard?.writeText) {
        void nav.clipboard.writeText(text).then(() => {
          setCopiedKey(key)
          setTimeout(() => setCopiedKey((prev) => (prev === key ? null : prev)), 1500)
        }).catch(() => undefined)
      }
    }
    const renderHeadersTable = (headers: Record<string, string> | undefined, emptyText: string): JSX.Element => {
      const entries = Object.entries(headers ?? {})
      if (entries.length === 0) return h('div', { className: 'qa-hint' }, emptyText)
      return h(
        'table',
        { className: 'qa-table qa-step-kv-table' },
        h('thead', null, h('tr', null, h('th', null, 'Header'), h('th', null, '值'))),
        h(
          'tbody',
          null,
          entries.map(([k, v]) => h('tr', { key: k }, h('td', { className: 'qa-mono' }, k), h('td', { className: 'qa-mono qa-break' }, v))),
        ),
      )
    }
    return h(
      'div',
      { className: 'qa-stack' },
      h(
        'div',
        { className: 'qa-run-summary' },
        h(Badge, { status: data.status }),
        h('span', { className: 'qa-hint' }, '总耗时 ', h('span', { className: 'qa-run-total' }, `${data.ms}ms`)),
        h('span', { className: 'qa-hint' }, '执行环境 ', h('span', { className: 'qa-mono' }, props.envName || '—')),
        h('span', { className: 'qa-hint' }, '运行编号 ', h('span', { className: 'qa-mono' }, data.runId)),
      ),
      data.error ? h('div', { className: 'qa-error' }, data.error) : null,
      data.steps.length === 0
        ? h(Empty, { text: '本次执行没有产生节点结果。' })
        : h(
            'div',
            { className: 'qa-flow' },
            data.steps.map((step, index) => {
              const key = `${step.nodeId}-${index}`
              const open = isOpen(step, index)
              const hasHttpDetail = Boolean(step.request || step.response)
              const activeTab = stepTab[key] ?? 'assert'
              const reqBody = formatBodyPreview(step.request?.body)
              const resBody = formatBodyPreview(step.response?.bodyPreview)
              return h(
                'div',
                { key, className: 'qa-flow-item' },
                h(
                  'div',
                  { className: 'qa-flow-rail' },
                  h('span', { className: `qa-flow-node${step.status === 'passed' ? ' qa-flow-node-pass' : ' qa-flow-node-fail'}` }, step.nodeId),
                  index === data.steps.length - 1 ? null : h('span', { className: 'qa-flow-connector' }),
                ),
                h(
                  'div',
                  { className: 'qa-flow-body' },
                  h(
                    'div',
                    {
                      className: 'qa-flow-line qa-flow-line-clickable',
                      role: 'button',
                      tabIndex: 0,
                      onClick: () => toggleStep(step, index),
                      onKeyDown: (e: React.KeyboardEvent) => {
                        if (e.key === 'Enter' || e.key === ' ') {
                          e.preventDefault()
                          toggleStep(step, index)
                        }
                      },
                    },
                    step.request?.method ? h(MethodPill, { method: step.request.method }) : null,
                    h('span', { className: 'qa-flow-title' }, step.name || step.nodeId),
                    h('span', { className: 'qa-hint' }, STEP_KIND_LABEL[step.kind] ?? step.kind),
                    h(Badge, { status: step.status }),
                    h('span', { className: 'qa-flow-meta' }, '状态码 ', h('span', { className: 'qa-mono' }, step.statusCode == null ? '—' : String(step.statusCode))),
                    h('span', { className: 'qa-flow-meta' }, '耗时 ', h('span', { className: 'qa-mono' }, `${Math.round(step.ms)}ms`)),
                    h(
                      'button',
                      {
                        type: 'button',
                        className: 'qa-flow-toggle',
                        onClick: (e: React.MouseEvent) => {
                          e.stopPropagation()
                          toggleStep(step, index)
                        },
                      },
                      open ? '收起' : '查看明细',
                    ),
                  ),
                  open
                    ? h(
                        'div',
                        { className: 'qa-flow-detail' },
                        step.kind === 'request'
                          ? h(
                              'div',
                              { className: 'qa-step-detail-tabs' },
                              h(
                                'button',
                                {
                                  type: 'button',
                                  className: `qa-step-detail-tab${activeTab === 'assert' ? ' qa-step-detail-tab-active' : ''}`,
                                  onClick: () => setStepTab((prev) => ({ ...prev, [key]: 'assert' })),
                                },
                                `断言与变量${step.assertions.length > 0 ? ` (${step.assertions.length})` : ''}`,
                              ),
                              h(
                                'button',
                                {
                                  type: 'button',
                                  className: `qa-step-detail-tab${activeTab === 'request' ? ' qa-step-detail-tab-active' : ''}`,
                                  onClick: () => setStepTab((prev) => ({ ...prev, [key]: 'request' })),
                                },
                                '请求详情',
                              ),
                              h(
                                'button',
                                {
                                  type: 'button',
                                  className: `qa-step-detail-tab${activeTab === 'response' ? ' qa-step-detail-tab-active' : ''}`,
                                  onClick: () => setStepTab((prev) => ({ ...prev, [key]: 'response' })),
                                },
                                '响应详情',
                              ),
                            )
                          : null,
                        activeTab === 'assert' || step.kind !== 'request'
                          ? h(
                              React.Fragment,
                              null,
                              step.error ? h('div', { className: 'qa-error' }, step.error) : null,
                              step.assertions.length > 0
                                ? h(
                                    React.Fragment,
                                    null,
                                    h('div', { className: 'qa-hint' }, `断言（${step.assertions.length}）`),
                                    h(AssertionsTable, { items: step.assertions }),
                                  )
                                : h('div', { className: 'qa-hint' }, '本次节点没有断言。'),
                              Object.keys(step.extracted ?? {}).length > 0
                                ? h(
                                    React.Fragment,
                                    null,
                                    h('div', { className: 'qa-hint' }, '提取变量'),
                                    h(
                                      'dl',
                                      { className: 'qa-kv' },
                                      Object.entries(step.extracted ?? {}).map(([k, v]) => h(Kv, { key: k, label: k }, h('span', { className: 'qa-mono' }, String(v)))),
                                    ),
                                  )
                                : null,
                            )
                          : activeTab === 'request'
                            ? !hasHttpDetail || !step.request
                              ? h('div', { className: 'qa-hint' }, '该历史执行记录未采集原始请求明细，重新执行节点流后即可查看。')
                              : h(
                                  'div',
                                  { className: 'qa-step-http-panel' },
                                  h(
                                    'div',
                                    { className: 'qa-step-url-bar' },
                                    h(MethodPill, { method: step.request.method }),
                                    h('span', { className: 'qa-mono qa-break' }, step.request.url),
                                  ),
                                  h('div', { className: 'qa-step-subhead' }, '请求头（Headers）'),
                                  renderHeadersTable(step.request.headers, '无自定义请求头。'),
                                  h(
                                    'div',
                                    { className: 'qa-step-subhead-row' },
                                    h('span', { className: 'qa-step-subhead' }, `请求体${reqBody.isJson ? '（JSON）' : ''}`),
                                    reqBody.text
                                      ? h(
                                          'button',
                                          { type: 'button', className: 'qa-btn qa-btn-sm', onClick: () => copyText(`req-${key}`, reqBody.text) },
                                          copiedKey === `req-${key}` ? '已复制' : '复制',
                                        )
                                      : null,
                                  ),
                                  reqBody.text
                                    ? h('pre', { className: 'qa-code qa-step-pre' }, reqBody.text)
                                    : h('div', { className: 'qa-hint' }, '（无请求体）'),
                                )
                            : !hasHttpDetail || !step.response
                              ? h('div', { className: 'qa-hint' }, '该历史执行记录未采集原始响应明细，重新执行节点流后即可查看。')
                              : h(
                                  'div',
                                  { className: 'qa-step-http-panel' },
                                  h(
                                    'div',
                                    { className: 'qa-step-url-bar' },
                                    h('span', { className: 'qa-hint' }, 'HTTP 状态码'),
                                    h('span', { className: 'qa-mono' }, step.response.status == null ? '—' : String(step.response.status)),
                                    h('span', { className: 'qa-hint' }, '耗时'),
                                    h('span', { className: 'qa-mono' }, `${Math.round(step.ms)}ms`),
                                  ),
                                  h('div', { className: 'qa-step-subhead' }, '响应头（Headers）'),
                                  renderHeadersTable(step.response.headers, '无响应头记录。'),
                                  h(
                                    'div',
                                    { className: 'qa-step-subhead-row' },
                                    h('span', { className: 'qa-step-subhead' }, `响应体${resBody.isJson ? '（JSON）' : ''}`),
                                    resBody.text
                                      ? h(
                                          'button',
                                          { type: 'button', className: 'qa-btn qa-btn-sm', onClick: () => copyText(`res-${key}`, resBody.text) },
                                          copiedKey === `res-${key}` ? '已复制' : resBody.isJson ? '复制 JSON' : '复制',
                                        )
                                      : null,
                                  ),
                                  resBody.text
                                    ? h('pre', { className: 'qa-code qa-step-pre' }, resBody.text)
                                    : h('div', { className: 'qa-hint' }, '（空响应体）'),
                                ),
                      )
                    : null,
                ),
              )
            }),
          ),
      extracted.length > 0
        ? h(
            'div',
            null,
            h('div', { className: 'qa-hint' }, '提取变量'),
            h(
              'table',
              { className: 'qa-table' },
              h('thead', null, h('tr', null, h('th', null, '变量'), h('th', null, '值'))),
              h(
                'tbody',
                null,
                extracted.map(([key, value]) => h('tr', { key }, h('td', { className: 'qa-mono' }, key), h('td', { className: 'qa-mono qa-break' }, value))),
              ),
            ),
          )
        : null,
    )
  }

  /** 历史执行：最近 5 条记录，点击展开对应执行结果。 */
  function ScenarioHistory(props: {
    scenarioId: string
    runs: ScenarioRunRecord[]
    envName: (environmentId: string | null) => string
  }): JSX.Element {
    const [openId, setOpenId] = useState<string | null>(null)
    const items = runsOfScenario(props.runs, props.scenarioId).slice(0, 5)
    const openRun = items.find((run) => run.id === openId) ?? null
    return h(
      'div',
      { className: 'qa-stack' },
      items.length === 0
        ? h('div', { className: 'qa-hint' }, '还没有执行记录。')
        : h(
            'table',
            { className: 'qa-table' },
            h('thead', null, h('tr', null, h('th', null, '节点流'), h('th', null, '运行'), h('th', null, '状态'), h('th', null, '时间'), h('th', null, '操作'))),
            h(
              'tbody',
              null,
              items.map((run) =>
                h(
                  'tr',
                  { key: run.id },
                  h('td', { className: 'qa-mono' }, props.scenarioId),
                  h('td', { className: 'qa-mono' }, run.id),
                  h('td', null, h(Badge, { status: run.status })),
                  h('td', { className: 'qa-hint' }, nowText(run.startedAt)),
                  h(
                    'td',
                    null,
                    h('button', { className: 'qa-btn', onClick: () => setOpenId(openId === run.id ? null : run.id) }, openId === run.id ? '收起' : '查看'),
                  ),
                ),
              ),
            ),
          ),
      openRun ? h(ScenarioResultView, { data: runToResultData(openRun), envName: props.envName(openRun.environmentId ?? null) }) : null,
    )
  }

  /** 列表「执行」：选环境执行节点流，展示逐节点执行进度。 */
  function ScenarioExecuteDrawer(props: {
    scenario: ScenarioRecord
    onClose: () => void
    onChanged: () => void
    /** 后台执行 202 返回后把新 run 交给页面运行列表并关闭抽屉。 */
    onAsyncStarted: (run: ScenarioRunRecord) => void
  }): JSX.Element {
    const envs = useLoad<{ items: EnvItem[] }>(() => call('/qa/api/environments'), [])
    const [environmentId, setEnvironmentId] = useState('')
    const [background, setBackground] = useState(false)
    const [stopAfterStep, setStopAfterStep] = useState('')
    const [busy, setBusy] = useState(false)
    const [error, setError] = useState<string | null>(null)
    const [outcome, setOutcome] = useState<ScenarioRunRecord | null>(null)
    const [dataRowsText, setDataRowsText] = useState('')
    const [rowOutcome, setRowOutcome] = useState<{ summary: { total: number; passed: number; failed: number }; rows: Array<Record<string, any>> } | null>(null)
    const parseDataRows = (): Array<{ name?: string; variables: Record<string, string> }> | null => {
      if (!dataRowsText.trim()) return null
      let parsed: unknown
      try {
        parsed = JSON.parse(dataRowsText)
      } catch {
        throw new Error('数据行不是合法 JSON')
      }
      if (!Array.isArray(parsed) || parsed.length === 0) throw new Error('数据行必须是至少一行的 JSON 数组')
      return parsed.map((row, index) => {
        const record = row as Record<string, unknown>
        if (!record || typeof record.variables !== 'object' || record.variables === null) {
          throw new Error(`第 ${index + 1} 行缺少 variables 对象`)
        }
        return { name: typeof record.name === 'string' ? record.name : undefined, variables: record.variables as Record<string, string> }
      })
    }
    const envList = envs.data?.items ?? []
    const envName = (id: string | null): string => {
      if (!id) return '—'
      const env = envList.find((item) => item.id === id)
      return env ? env.name : id
    }
    const execute = async (): Promise<void> => {
      setBusy(true)
      setError(null)
      try {
        const dataRows = parseDataRows()
        if (dataRows && background) {
          setError('数据驱动执行暂不支持后台模式，请取消勾选「后台执行」')
          return
        }
        const stopIdx = stopAfterStep === '' ? undefined : Number(stopAfterStep)
        const data = await call(`/qa/api/scenarios/${props.scenario.id}/execute${background ? '?async=1' : ''}`, {
          method: 'POST',
          body: JSON.stringify({
            environmentId,
            ...(dataRows ? { dataRows } : {}),
            ...(typeof stopIdx === 'number' && Number.isInteger(stopIdx) && stopIdx >= 0 ? { stopAfterStep: stopIdx } : {}),
          }),
        })
        if (data.summary && Array.isArray(data.rows)) {
          setRowOutcome(data as { summary: { total: number; passed: number; failed: number }; rows: Array<Record<string, any>> })
          setOutcome(null)
          props.onChanged()
          return
        }
        if (background) {
          // 202 立即返回 queued 运行：插入页面后台执行列表，轮询交给页面统一处理。
          props.onAsyncStarted(data.run as ScenarioRunRecord)
          props.onClose()
          return
        }
        setOutcome(data.run as ScenarioRunRecord)
        props.onChanged()
      } catch (err) {
        setError(err instanceof Error ? err.message : String(err))
      } finally {
        setBusy(false)
      }
    }
    return h(
      Drawer,
      {
        title: `${props.scenario.id} 执行`,
        subtitle: props.scenario.name,
        flow: true,
        headerExtra: h(Badge, { status: props.scenario.status }),
        onClose: props.onClose,
      },
      h(ErrorBanner, { error: envs.error ?? error }),
      h(
        DrawerSection,
        { title: '执行' },
        envList.length === 0 ? h('div', { className: 'qa-hint' }, '还没有测试环境，先去「执行分析 → 测试环境」创建一个。') : null,
        h(
          'div',
          { className: 'qa-row', style: { alignItems: 'flex-end' } },
          h(
            Field,
            { label: '执行环境' },
            h(
              QaSelect,
              { value: environmentId, onChange: (event: React.ChangeEvent<HTMLSelectElement>) => setEnvironmentId(event.target.value), 'aria-label': '执行环境' },
              h('option', { value: '' }, '选择执行环境…'),
              envList.map((env) => h('option', { key: env.id, value: env.id }, `${env.id} ${env.name}`)),
            ),
          ),
          h(
            Field,
            { label: '执行范围（可选断点）' },
            h(
              QaSelect,
              {
                value: stopAfterStep,
                onChange: (event: React.ChangeEvent<HTMLSelectElement>) => setStopAfterStep(event.target.value),
                'aria-label': '执行范围',
              },
              h('option', { value: '' }, `全部步骤（共 ${props.scenario.steps.length} 步）`),
              props.scenario.steps.map((step, idx) =>
                h('option', { key: step.nodeId || idx, value: String(idx) }, `执行至第 ${idx + 1} 步：${step.name}`),
              ),
            ),
          ),
          h(
            'button',
            { className: 'qa-btn qa-btn-primary', disabled: busy || !environmentId, onClick: () => { void execute() } },
            busy ? (background ? '启动中…' : '执行中…') : background ? '后台执行' : outcome ? '再次执行' : '执行',
          ),
        ),
        h(
          'label',
          { className: 'qa-check' },
          h('input', {
            type: 'checkbox',
            checked: background,
            disabled: dataRowsText.trim().length > 0,
            onChange: (event: React.ChangeEvent<HTMLInputElement>) => setBackground(event.target.checked),
          }),
          '后台执行（可离开此页）',
        ),
        h(
          Field,
          { label: '数据行（JSON 数组，可选；可导入 CSV）' },
          h(
            'div',
            { className: 'qa-row', style: { justifyContent: 'space-between', alignItems: 'center' } },
            h('span', { className: 'qa-hint' }, 'CSV 第一行是表头，每行转成一组 variables；name 取同名列，没有则按行号命名。'),
            h(CsvImportButton, {
              onRows: (rows: Array<Record<string, string>>) => {
                setDataRowsText(
                  JSON.stringify(
                    rows.map((row: Record<string, string>, index: number) => ({ name: row.name ?? row.username ?? '第 ' + String(index + 1) + ' 行', variables: row })),
                    null,
                    2,
                  ),
                )
                setBackground(false)
              },
              onError: setError,
            }),
          ),
          h('textarea', {
            rows: 4,
            value: dataRowsText,
            placeholder: '例如：[{"name":"普通用户","variables":{"username":"demo","password":"demo123"}}]',
            onChange: (event: React.ChangeEvent<HTMLTextAreaElement>) => {
              setDataRowsText(event.target.value)
              if (event.target.value.trim()) setBackground(false)
            },
          }),
        ),
        h('div', { className: 'qa-hint' }, '填写数据行后逐行执行节点流（同一环境，变量在每行内覆盖）；数据行模式下不可后台执行。'),
        h('div', { className: 'qa-hint' }, `${props.scenario.steps.length} 个步骤按顺序执行，遇到失败停止；变量以 {{name}} 替换。`),
        background
          ? h('div', { className: 'qa-hint' }, '勾选后立即返回页面，运行在后台排队/执行；可在节点流页「后台执行」中查看状态或取消。')
          : h('div', { className: 'qa-hint' }, '不勾选为同步执行：需要停留在此抽屉等待结果。'),
      ),
      outcome ? h(DrawerSection, { title: '执行结果' }, h(ScenarioResultView, { data: runToResultData(outcome), envName: envName(outcome.environmentId) })) : null,
      rowOutcome
        ? h(
            DrawerSection,
            { title: `数据行执行结果（${rowOutcome.summary.passed}/${rowOutcome.summary.total} 通过）` },
            h(
              'table',
              { className: 'qa-table' },
              h('thead', null, h('tr', null, h('th', null, '序号'), h('th', null, '数据名'), h('th', null, '运行'), h('th', null, '状态'), h('th', null, '耗时'))),
              h(
                'tbody',
                null,
                rowOutcome.rows.map((row) =>
                  h(
                    'tr',
                    { key: String(row.runId) },
                    h('td', null, String(row.index)),
                    h('td', null, String(row.name ?? '—')),
                    h('td', { className: 'qa-mono' }, String(row.runId)),
                    h('td', null, h(Badge, { status: String(row.status) })),
                    h('td', null, `${Number(row.ms ?? 0)}ms`),
                  ),
                ),
              ),
            ),
          )
        : null,
    )
  }

  /** 列表「查看结果」：最近一次执行结果 + 历史执行。 */
  function ScenarioResultDrawer(props: {
    scenario: ScenarioRecord
    runs: ScenarioRunRecord[]
    loading: boolean
    error: string | null
    envName: (environmentId: string | null) => string
    onClose: () => void
  }): JSX.Element {
    const latest = runsOfScenario(props.runs, props.scenario.id)[0]
    return h(
      Drawer,
      {
        title: `${props.scenario.id} 执行结果`,
        subtitle: props.scenario.name,
        flow: true,
        headerExtra: latest ? h(Badge, { status: latest.status }) : null,
        onClose: props.onClose,
      },
      h(ErrorBanner, { error: props.error }),
      !latest
        ? h(Empty, { text: props.loading ? '加载中…' : '还没有执行记录，先执行一次。' })
        : h(
            React.Fragment,
            null,
            h(DrawerSection, { title: '执行结果' }, h(ScenarioResultView, { data: runToResultData(latest), envName: props.envName(latest.environmentId ?? null) })),
            h(DrawerSection, { title: '历史执行' }, h(ScenarioHistory, { scenarioId: props.scenario.id, runs: props.runs, envName: props.envName })),
          ),
    )
  }

  /** 节点流编排抽屉：基本信息 + 步骤编排 + 执行 + 执行结果 + 历史执行。 */
  function ScenarioEditor(props: { scenarioId: string | null; onClose: () => void; onChanged: () => void }): JSX.Element {
    const detail = useLoad<{ item: ScenarioRecord } | null>(
      () => (props.scenarioId ? call(`/qa/api/scenarios/${props.scenarioId}`) : Promise.resolve(null)),
      [props.scenarioId],
    )
    const envs = useLoad<{ items: EnvItem[] }>(() => call('/qa/api/environments'), [])
    const runs = useLoad<{ items: ScenarioRunRecord[] }>(() => call('/qa/api/runs?kind=scenario&limit=100'), [])
    const apis = useLoad<{ items: ApiItem[] }>(() => call('/qa/api/interfaces'), [])
    const fixtures = useLoad<{ items: FixtureItem[] }>(() => call('/qa/api/fixtures'), [])
    const [current, setCurrent] = useState<ScenarioRecord | null>(null)
    const [initialized, setInitialized] = useState<string | null>(null)
    const [name, setName] = useState('')
    const [description, setDescription] = useState('')
    const [steps, setSteps] = useState<StepDraft[]>([])
    const [fixtureId, setFixtureId] = useState('')
    const [busy, setBusy] = useState(false)
    const [confirming, setConfirming] = useState(false)
    const [running, setRunning] = useState(false)
    const [environmentId, setEnvironmentId] = useState('')
    const [error, setError] = useState<string | null>(null)
    const [message, setMessage] = useState<string | null>(null)
    const [outcome, setOutcome] = useState<ScenarioRunRecord | null>(null)
    const [stepErrors, setStepErrors] = useState<Record<number, RulesErrors>>({})

    useEffect(() => {
      const item = detail.data?.item
      if (!item || initialized === item.id) return
      setInitialized(item.id)
      setCurrent(item)
      setName(item.name)
      setDescription(item.description ?? '')
      setFixtureId(item.fixtureId ?? '')
      setSteps(item.steps.map(stepDraftOf))
    }, [detail.data, initialized])

    const clearStepErrors = (): void => setStepErrors({})
    const updateStep = (index: number, patch: Partial<StepDraft>): void => {
      setSteps((prev) => prev.map((step, at) => (at === index ? { ...step, ...patch } : step)))
      setStepErrors((prev) => {
        if (!prev[index]) return prev
        const next = { ...prev }
        delete next[index]
        return next
      })
    }
    const addStep = (): void => {
      clearStepErrors()
      setSteps((prev) => (prev.length >= MAX_SCENARIO_STEPS ? prev : [...prev, emptyStepDraft()]))
    }
    const removeStep = (index: number): void => {
      clearStepErrors()
      setSteps((prev) => prev.filter((_, at) => at !== index))
    }
    const moveStep = (index: number, offset: number): void => {
      clearStepErrors()
      setSteps((prev) => {
        const target = index + offset
        if (target < 0 || target >= prev.length) return prev
        const next = prev.slice()
        const tmp = next[index]
        next[index] = next[target]
        next[target] = tmp
        return next
      })
    }

    const savedSteps = current?.steps ?? []
    const dirty = current
      ? name.trim() !== current.name ||
        description.trim() !== (current.description ?? '') ||
        (current.fixtureId ?? '') !== fixtureId ||
        savedSteps.length !== steps.length ||
        steps.some((step, index) => {
          const saved = savedSteps[index]
          if (!saved) return true
          if (saved.kind !== step.kind) return true
          if (step.kind === 'request') {
            if ((saved.interfaceId ?? '') !== step.interfaceId || (saved.body ?? '') !== step.body) return true
            return rulesDirty({ assertions: step.assertions ?? [], extracts: step.extracts ?? [] }, saved)
          }
          return (saved.waitMs ?? 0) !== clampWaitMs(step.waitMs)
        })
      : false

    const [nameError, setNameError] = useState('')
    const [editorTab, setEditorTab] = useState<'flow' | 'config' | 'runs'>(props.scenarioId ? 'flow' : 'config')
    const duplicateStep = (index: number): void => {
      clearStepErrors()
      setSteps((prev) => {
        if (prev.length >= MAX_SCENARIO_STEPS) return prev
        const target = prev[index]
        if (!target) return prev
        const copy: StepDraft = {
          ...target,
          name: target.name ? `${target.name}（副本）` : '',
          assertions: (target.assertions ?? []).map((item) => ({ ...item })),
          extracts: (target.extracts ?? []).map((item) => ({ ...item })),
        }
        const next = prev.slice()
        next.splice(index + 1, 0, copy)
        return next
      })
    }
    const save = async (): Promise<void> => {
      setError(null)
      setMessage(null)
      setNameError('')
      const trimmedName = name.trim()
      if (!trimmedName) {
        setEditorTab('config')
        setNameError('请填写节点流名称')
        return
      }
      for (let index = 0; index < steps.length; index += 1) {
        if (steps[index].kind === 'request' && !steps[index].interfaceId) {
          setEditorTab('flow')
          setError(`第 ${index + 1} 步是调用接口，请选择接口。`)
          return
        }
      }
      const nextStepErrors: Record<number, RulesErrors> = {}
      let firstBadStep = -1
      for (let index = 0; index < steps.length; index += 1) {
        const step = steps[index]
        if (step.kind !== 'request') continue
        const validated = validateRules({ assertions: step.assertions ?? [], extracts: step.extracts ?? [] })
        if (validated.ok) continue
        nextStepErrors[index] = validated.errors
        if (firstBadStep < 0) firstBadStep = index
      }
      if (firstBadStep >= 0) {
        setStepErrors(nextStepErrors)
        setEditorTab('flow')
        setError(`第 ${firstBadStep + 1} 步的断言或变量提取配置有误，请按行内提示修正。`)
        return
      }
      setStepErrors({})
      if (!current && props.scenarioId) {
        setError('节点流还在加载，请稍候再保存。')
        return
      }
      setBusy(true)
      try {
        const payload = JSON.stringify({
          name: trimmedName,
          description: description.trim(),
          fixtureId: fixtureId || null,
          steps: steps.map(stepDraftPayload),
        })
        const data = current
          ? await call(`/qa/api/scenarios/${current.id}`, { method: 'PATCH', body: payload })
          : await call('/qa/api/scenarios', { method: 'POST', body: payload })
        const item = data.item as ScenarioRecord
        setCurrent(item)
        setInitialized(item.id)
        setMessage('已保存')
        props.onChanged()
        runs.reload()
      } catch (err) {
        setError(err instanceof Error ? err.message : String(err))
      } finally {
        setBusy(false)
      }
    }

    const confirmScenario = async (): Promise<void> => {
      if (!current) return
      setConfirming(true)
      setError(null)
      try {
        const data = await call(`/qa/api/scenarios/${current.id}`, { method: 'PATCH', body: JSON.stringify({ status: 'confirmed' }) })
        setCurrent(data.item as ScenarioRecord)
        setMessage('已确认')
        props.onChanged()
      } catch (err) {
        setError(err instanceof Error ? err.message : String(err))
      } finally {
        setConfirming(false)
      }
    }

    const execute = async (): Promise<void> => {
      if (!current || !environmentId || dirty) return
      setRunning(true)
      setError(null)
      try {
        const data = await call(`/qa/api/scenarios/${current.id}/execute`, {
          method: 'POST',
          body: JSON.stringify({ environmentId }),
        })
        setOutcome(data.run as ScenarioRunRecord)
        runs.reload()
        props.onChanged()
      } catch (err) {
        setError(err instanceof Error ? err.message : String(err))
      } finally {
        setRunning(false)
      }
    }

    const apiItems = apis.data?.items ?? []
    const apiMap = new Map<string, ApiItem>(apiItems.map((item) => [item.id, item]))
    const envItems = envs.data?.items ?? []
    const fixtureItems = fixtures.data?.items ?? []
    const activeFixture = fixtureId ? fixtureItems.find((f) => f.id === fixtureId) ?? null : null
    const historyRuns = runs.data?.items ?? []
    const envName = (id: string | null | undefined): string => {
      if (!id) return '—'
      const env = envItems.find((item) => item.id === id)
      return env ? env.name : id
    }
    const headerExtra = h(
      React.Fragment,
      null,
      current ? h(Badge, { status: current.status }) : null,
      current && current.status === 'draft'
        ? h(
            'button',
            { className: 'qa-btn qa-btn-primary', disabled: confirming || dirty || busy, onClick: () => { void confirmScenario() } },
            confirming ? '确认中…' : '确认',
          )
        : null,
    )

    return h(
      Drawer,
      {
        title: current ? `${current.id} 节点流编排` : '新建节点流',
        subtitle: current ? current.name : '给节点流起名，再按顺序编排接口步骤。',
        flow: true,
        headerExtra,
        onClose: props.onClose,
      },
      h(ErrorBanner, { error: detail.error ?? envs.error ?? runs.error ?? apis.error ?? error ?? null }),
      message ? h('div', { className: 'qa-hint' }, message) : null,
      props.scenarioId && !current
        ? h(Empty, { text: detail.loading ? '加载中…' : '加载不到节点流。' })
        : h(
            React.Fragment,
            null,
            h(
              'div',
              { className: 'qa-tabs', role: 'tablist', style: { marginBottom: 4 } },
              h(
                'button',
                { type: 'button', role: 'tab', 'aria-selected': editorTab === 'config', className: `qa-tab${editorTab === 'config' ? ' qa-tab-active' : ''}`, onClick: () => setEditorTab('config') },
                '用例配置',
              ),
              h(
                'button',
                { type: 'button', role: 'tab', 'aria-selected': editorTab === 'flow', className: `qa-tab${editorTab === 'flow' ? ' qa-tab-active' : ''}`, onClick: () => setEditorTab('flow') },
                `节点流（${steps.length}）`,
              ),
              h(
                'button',
                { type: 'button', role: 'tab', 'aria-selected': editorTab === 'runs', className: `qa-tab${editorTab === 'runs' ? ' qa-tab-active' : ''}`, onClick: () => setEditorTab('runs') },
                `运行记录（${historyRuns.length}）`,
              ),
            ),
            editorTab === 'config'
              ? h(
                  DrawerSection,
                  { title: '基本信息' },
                  h(
                    Field,
                    { label: '名称' },
                    h('input', {
                      className: `qa-input${nameError ? ' qa-input-err' : ''}`,
                      value: name,
                      maxLength: 120,
                      onChange: (event: React.ChangeEvent<HTMLInputElement>) => { setName(event.target.value); if (nameError) setNameError('') },
                      placeholder: '例如：登录后修改收货地址',
                    }),
                    nameError ? h('div', { className: 'qa-field-err' }, nameError) : null,
                  ),
                  h(
                    Field,
                    { label: '说明（可选）' },
                    h('textarea', { value: description, maxLength: 2000, onChange: (event: React.ChangeEvent<HTMLTextAreaElement>) => setDescription(event.target.value), placeholder: '节点流用途 / 前置条件…' }),
                  ),
                  h(
                    Field,
                    { label: '测试夹具（可选）' },
                    h(
                      QaSelect,
                      { value: fixtureId, onChange: (event: React.ChangeEvent<HTMLSelectElement>) => setFixtureId(event.target.value), 'aria-label': '测试夹具' },
                      h('option', { value: '' }, '不使用夹具'),
                      fixtureItems.map((fixture) => h('option', { key: fixture.id, value: fixture.id }, `${fixture.id} ${fixture.name}`)),
                    ),
                  ),
                )
              : null,
            editorTab === 'flow'
              ? h(
                  React.Fragment,
                  null,
                  current
                    ? h(
                        DrawerSection,
                        { title: '快速调试' },
                        envItems.length === 0 ? h('div', { className: 'qa-hint' }, '还没有测试环境，先去「执行分析 → 测试环境」创建一个。') : null,
                        h(
                          'div',
                          { className: 'qa-row', style: { alignItems: 'flex-end' } },
                          h(
                            Field,
                            { label: '执行环境' },
                            h(
                              QaSelect,
                              { value: environmentId, onChange: (event: React.ChangeEvent<HTMLSelectElement>) => setEnvironmentId(event.target.value), 'aria-label': '执行环境' },
                              h('option', { value: '' }, '选择执行环境…'),
                              envItems.map((env) => h('option', { key: env.id, value: env.id }, `${env.id} ${env.name}`)),
                            ),
                          ),
                          h(
                            'button',
                            { type: 'button', className: 'qa-btn qa-btn-primary', disabled: running || !environmentId || dirty, onClick: () => { void execute() } },
                            running ? '执行中…' : outcome ? '再次执行' : '运行节点流',
                          ),
                        ),
                        dirty
                          ? h('div', { className: 'qa-hint' }, '检测到未保存修改，请先点击底部「保存」后再执行。')
                          : h('div', { className: 'qa-hint' }, '按节点顺序串行执行，失败即停，变量以 {{name}} 自动传递。'),
                      )
                    : null,
                  h(
                    DrawerSection,
                    { title: `步骤编排（${steps.length}）` },
                    activeFixture
                      ? h(
                          React.Fragment,
                          null,
                          h(
                            'div',
                            { className: 'qa-fixture-card' },
                            h(
                              'div',
                              { className: 'qa-row', style: { alignItems: 'center', gap: 8 } },
                              h(MethodPill, { method: 'FIX' }),
                              h('strong', { style: { fontSize: 13 } }, `${activeFixture.id} ${activeFixture.name}`),
                              h('span', { className: 'qa-hint' }, `前置夹具（${Array.isArray(activeFixture.steps) ? activeFixture.steps.length : 0} 步）`),
                            ),
                            h('button', { type: 'button', className: 'qa-btn qa-btn-sm', onClick: () => setEditorTab('config') }, '切换夹具'),
                          ),
                          steps.length > 0 ? h('div', { className: 'qa-flow-connector' }, '↓') : null,
                        )
                      : null,
                    steps.length === 0
                      ? h('div', { className: 'qa-hint' }, '还没有步骤，点击「添加步骤」开始编排。')
                      : h(
                          'div',
                          { className: 'qa-stack', style: { gap: 0 } },
                          steps.map((step, index) => {
                            const boundApi = step.kind === 'request' && step.interfaceId ? apiMap.get(step.interfaceId) : null
                            return h(
                              React.Fragment,
                              { key: index },
                              h(
                                'div',
                                { className: 'qa-step-editor' },
                                h(
                                  'div',
                                  { className: 'qa-step-editor-head' },
                                  h('span', { className: 'qa-flow-node' }, `N${index + 1}`),
                                  h(MethodPill, { method: step.kind === 'wait' ? 'WAIT' : boundApi?.method ?? 'REQ' }),
                                  boundApi
                                    ? h('span', { className: 'qa-mono qa-hint qa-ellipsis', style: { maxWidth: 200 }, title: boundApi.path }, boundApi.path)
                                    : null,
                                  h(
                                    QaSelect,
                                    {
                                      value: step.kind,
                                      onChange: (event: React.ChangeEvent<HTMLSelectElement>) =>
                                        updateStep(index, { kind: event.target.value === 'wait' ? 'wait' : 'request' }),
                                      'aria-label': `第 ${index + 1} 步类型`,
                                    },
                                    h('option', { value: 'request' }, '调用接口'),
                                    h('option', { value: 'wait' }, '等待'),
                                  ),
                                  h(
                                    'div',
                                    { className: 'qa-flow-actions' },
                                    h('button', { type: 'button', className: 'qa-btn', disabled: steps.length >= MAX_SCENARIO_STEPS, onClick: () => duplicateStep(index) }, '复制'),
                                    h('button', { type: 'button', className: 'qa-btn', disabled: index === 0, onClick: () => moveStep(index, -1) }, '上移'),
                                    h('button', { type: 'button', className: 'qa-btn', disabled: index === steps.length - 1, onClick: () => moveStep(index, 1) }, '下移'),
                                    h('button', { type: 'button', className: 'qa-btn', onClick: () => removeStep(index) }, '删除'),
                                  ),
                                ),
                                step.kind === 'request'
                                  ? h(
                                      'div',
                                      { className: 'qa-step-grid' },
                                      h(
                                        Field,
                                        { label: '接口' },
                                        h(
                                          QaSelect,
                                          {
                                            value: step.interfaceId,
                                            onChange: (event: React.ChangeEvent<HTMLSelectElement>) => updateStep(index, { interfaceId: event.target.value }),
                                            'aria-label': `第 ${index + 1} 步接口`,
                                            searchable: true,
                                          },
                                          h('option', { value: '' }, apiItems.length > 0 ? '选择接口…' : '还没有接口'),
                                          apiItems.map((api) => h('option', { key: api.id, value: api.id }, `${api.id} · ${api.method} ${api.path}`)),
                                        ),
                                      ),
                                      h(
                                        Field,
                                        { label: '步骤名（可空，留空自动）' },
                                        h('input', {
                                          value: step.name,
                                          maxLength: 120,
                                          onChange: (event: React.ChangeEvent<HTMLInputElement>) => updateStep(index, { name: event.target.value }),
                                          placeholder: '例如：前置 用户登录',
                                        }),
                                      ),
                                    )
                                  : h(
                                      Field,
                                      { label: '等待毫秒（0–10000）' },
                                      h('input', {
                                        type: 'number',
                                        min: 0,
                                        max: WAIT_MAX_MS,
                                        step: 100,
                                        value: step.waitMs,
                                        onChange: (event: React.ChangeEvent<HTMLInputElement>) => updateStep(index, { waitMs: event.target.value }),
                                        'aria-label': `第 ${index + 1} 步等待毫秒`,
                                      }),
                                    ),
                                step.kind === 'request'
                                  ? h(
                                      Field,
                                      { label: '请求体覆盖（可选，留空沿用接口定义）' },
                                      h('textarea', {
                                        value: step.body,
                                        rows: 3,
                                        placeholder: '{"username":"demo"}；支持 {{变量}} 替换',
                                        onChange: (event: React.ChangeEvent<HTMLTextAreaElement>) => updateStep(index, { body: event.target.value }),
                                        'aria-label': `第 ${index + 1} 步请求体`,
                                      }),
                                      h(
                                        'div',
                                        { className: 'qa-row', style: { gap: 8, marginTop: 6, alignItems: 'center' } },
                                        h(
                                          'button',
                                          {
                                            type: 'button',
                                            className: 'qa-btn qa-btn-sm',
                                            disabled: !boundApi?.body?.trim(),
                                            onClick: () => updateStep(index, { body: boundApi?.body ?? '' }),
                                          },
                                          '载入接口请求体',
                                        ),
                                        h(
                                          'button',
                                          {
                                            type: 'button',
                                            className: 'qa-btn qa-btn-sm',
                                            disabled: !step.body,
                                            onClick: () => updateStep(index, { body: '' }),
                                          },
                                          '清空覆盖',
                                        ),
                                        h(
                                          'span',
                                          { className: 'qa-hint' },
                                          boundApi?.body?.trim()
                                            ? '载入后可在本步骤单独修改，不影响接口定义。'
                                            : '接口定义暂无请求体，可直接填写本步骤覆盖。',
                                        ),
                                      ),
                                    )
                                  : null,
                                step.kind === 'request'
                                  ? h(
                                      'div',
                                      { style: { marginTop: 10 } },
                                      rulesEditor.renderRules({
                                        drafts: { assertions: step.assertions ?? [], extracts: step.extracts ?? [] },
                                        errors: stepErrors[index] ?? null,
                                        title: '本步骤断言与变量提取',
                                        hint: boundApi
                                          ? '留空时沿用接口定义中的断言与变量提取；配置后仅对本步骤生效。'
                                          : '选择接口后，可用「同步接口断言」把接口定义复制到本步骤。',
                                        onChange: (next) => updateStep(index, { assertions: next.assertions, extracts: next.extracts }),
                                      }),
                                      h(
                                        'div',
                                        { className: 'qa-row', style: { gap: 8, marginTop: 6, alignItems: 'center' } },
                                        h(
                                          'button',
                                          {
                                            type: 'button',
                                            className: 'qa-btn qa-btn-sm',
                                            disabled: !boundApi,
                                            onClick: () =>
                                              updateStep(index, {
                                                assertions: assertionDraftsOf(boundApi?.assertions),
                                                extracts: extractDraftsOf(boundApi?.extracts),
                                              }),
                                          },
                                          '同步接口断言',
                                        ),
                                        h('span', { className: 'qa-hint' }, '覆盖本步骤当前配置，保存后对本步骤生效。'),
                                      ),
                                    )
                                  : null,
                                step.kind === 'request' && apiItems.length === 0
                                  ? h('div', { className: 'qa-hint' }, '还没有接口，先去「接口资产 → 接口管理」导入或登记接口。')
                                  : null,
                              ),
                              index < steps.length - 1 ? h('div', { className: 'qa-flow-connector' }, '↓') : null,
                            )
                          }),
                        ),
                    h(
                      'div',
                      { className: 'qa-row', style: { marginTop: 10 } },
                      h(
                        'button',
                        { type: 'button', className: 'qa-btn', disabled: steps.length >= MAX_SCENARIO_STEPS, onClick: addStep },
                        '添加步骤',
                      ),
                      h('span', { className: 'qa-hint' }, `步骤按 N1、N2… 顺序串行执行（最多 ${MAX_SCENARIO_STEPS} 个）。`),
                    ),
                  ),
                  outcome
                    ? h(DrawerSection, { title: '执行结果' }, h(ScenarioResultView, { data: runToResultData(outcome), envName: envName(outcome.environmentId) }))
                    : null,
                )
              : null,
            editorTab === 'runs'
              ? h(
                  React.Fragment,
                  null,
                  outcome
                    ? h(DrawerSection, { title: '本次执行结果' }, h(ScenarioResultView, { data: runToResultData(outcome), envName: envName(outcome.environmentId) }))
                    : null,
                  current
                    ? h(DrawerSection, { title: '历史执行' }, h(ScenarioHistory, { scenarioId: current.id, runs: historyRuns, envName }))
                    : h(Empty, { text: '保存节点流并执行后，将在此展示历史运行记录。' }),
                )
              : null,
          ),
      h(
        'div',
        { className: 'qa-form-actions' },
        h('button', { type: 'button', className: 'qa-btn', onClick: props.onClose }, '取消'),
        h('button', { type: 'button', className: 'qa-btn qa-btn-primary', disabled: busy, onClick: () => { void save() } }, busy ? '保存中…' : '保存'),
      ),
    )
  }

  /** 「测试用例」页：节点流列表 + 新建 / 编排 / 执行 / 查看结果。 */
  function ScenarioPage(): JSX.Element {
    const list = useLoad<{ items: ScenarioRecord[] }>(() => call('/qa/api/scenarios?limit=100'), [])
    const interfaces = useLoad<{ items: ApiItem[] }>(() => call('/qa/api/interfaces'), [])
    const fixtures = useLoad<{ items: FixtureItem[] }>(() => call('/qa/api/fixtures'), [])
    const envs = useLoad<{ items: EnvItem[] }>(() => call('/qa/api/environments'), [])
    const runs = useLoad<{ items: ScenarioRunRecord[] }>(() => call('/qa/api/runs?kind=scenario&limit=100'), [])
    const cases = useLoad<{ items: Array<Record<string, any>> }>(() => call('/qa/api/cases'), [])
    /** #102：当前工作区已确认的最新团队用例规范（无则为内置规范）。 */
    const teamSpecs = useLoad<{ items: Array<Record<string, any>> }>(() => call('/qa/api/case-specs?status=confirmed'), [])
    const teamSpec = (teamSpecs.data?.items ?? [])[0] ?? null
    const [editor, setEditor] = useState<{ mode: 'create' } | { mode: 'edit'; id: string } | null>(null)
    const [executeTarget, setExecuteTarget] = useState<ScenarioRecord | null>(null)
    const [resultTarget, setResultTarget] = useState<ScenarioRecord | null>(null)
    const [generateTargetId, setGenerateTargetId] = useState<string>('')
    const [generateOpen, setGenerateOpen] = useState(false)
    const [query, setQuery] = useState('')
    const [statusFilter, setStatusFilter] = useState<'all' | 'confirmed' | 'draft'>('all')
    const [error, setError] = useState<string | null>(null)
    /** 后台执行：本页会话内启动的 run 即时列表；服务端 active 运行在下方合并展示。 */
    const [bgRuns, setBgRuns] = useState<Record<string, ScenarioRunRecord>>({})
    const [bgNotice, setBgNotice] = useState<string | null>(null)
    /** 用例库：搜索、来源/类型/验证状态筛选与详情。 */
    const [caseQuery, setCaseQuery] = useState('')
    const [caseSource, setCaseSource] = useState<'all' | 'scenario' | 'interface' | 'manual'>('all')
    const [caseKind, setCaseKind] = useState<'all' | 'api' | 'web' | 'manual'>('all')
    const [caseVerify, setCaseVerify] = useState<'all' | 'verified' | 'pending' | 'disabled'>('all')
    const [caseDetailId, setCaseDetailId] = useState<string | null>(null)
    const [caseBusy, setCaseBusy] = useState(false)
    const [caseError, setCaseError] = useState<string | null>(null)
    const [caseSelected, setCaseSelected] = useState<string[]>([])
    /** 批量操作撤销快照（#90）：仅保留最近一次批量成功操作，20 秒内可用。 */
    const [undoSnapshot, setUndoSnapshot] = useState<{
      items: Array<{ id: string; status: string; review: string; updatedAt?: string }>
      label: string
    } | null>(null)
    const [undoBusy, setUndoBusy] = useState(false)
    const undoTimerRef = React.useRef<number | null>(null)

    const items = list.data?.items ?? []
    const apiMap = new Map<string, ApiItem>((interfaces.data?.items ?? []).map((item) => [item.id, item]))
    const fixtureMap = new Map<string, FixtureItem>((fixtures.data?.items ?? []).map((item) => [item.id, item]))
    const keyword = query.trim().toLowerCase()
    const filteredItems = items.filter((item) => {
      if (statusFilter !== 'all' && item.status !== statusFilter) return false
      if (keyword) {
        const hay = `${item.id} ${item.name} ${item.description ?? ''}`.toLowerCase()
        if (!hay.includes(keyword)) return false
      }
      return true
    })
    const allRuns = runs.data?.items ?? []
    // 后台执行面板：服务端未结束的节点流运行 + 本页刚启动的运行（保留已取消/完成行做即时反馈）。
    const liveById = new Map<string, ScenarioRunRecord>()
    for (const run of allRuns) if (isRunActive(run.status)) liveById.set(run.id, run)
    for (const run of Object.values(bgRuns)) liveById.set(run.id, run)
    const liveRuns = Array.from(liveById.values()).sort((a, b) => String(b.startedAt).localeCompare(String(a.startedAt)))
    const liveIds = liveRuns.filter((run) => isRunActive(run.status)).map((run) => run.id)
    useRunPolling(
      liveIds,
      (run: ScenarioRunRecord) => {
        setBgRuns((prev) => ({ ...prev, [run.id]: run }))
        if (!isRunActive(run.status)) runs.reload()
      },
      {
        intervalMs: 1500,
        timeoutMs: 300000,
        onTimeout: () => setBgNotice('轮询超时，可到测试报告查看结果'),
      },
    )
    const onAsyncStarted = (run: ScenarioRunRecord): void => {
      setBgRuns((prev) => ({ ...prev, [run.id]: run }))
      setBgNotice(null)
      runs.reload()
    }
    const onCanceledRun = (run: ScenarioRunRecord): void => {
      setBgRuns((prev) => ({ ...prev, [run.id]: run }))
      setBgNotice(null)
      runs.reload()
    }
    const confirmed = items.filter((item) => item.status === 'confirmed').length
    const weekStart = Date.now() - 7 * 24 * 60 * 60 * 1000
    const weekRuns = allRuns.filter((run) => {
      const at = new Date(run.startedAt).getTime()
      return !Number.isNaN(at) && at >= weekStart
    })
    const latestByScenario = new Map<string, ScenarioRunRecord>()
    for (const run of allRuns) {
      const url = run.request?.url ?? ''
      if (!url.startsWith('scenario://')) continue
      const id = url.slice('scenario://'.length)
      if (!latestByScenario.has(id)) latestByScenario.set(id, run)
    }
    const envName = (id: string | null): string => {
      if (!id) return '—'
      const env = (envs.data?.items ?? []).find((item) => item.id === id)
      return env ? env.name : id
    }
    const reloadAll = (): void => {
      list.reload()
      runs.reload()
    }
    const caseItems = cases.data?.items ?? []
    const caseKeyword = caseQuery.trim().toLowerCase()
    const filteredCases = caseItems.filter((item) => {
      if (caseSource === 'scenario' && !item.scenarioId) return false
      if (caseSource === 'interface' && !item.interfaceId) return false
      if (caseSource === 'manual' && (item.scenarioId || item.interfaceId)) return false
      if (caseKind !== 'all' && item.kind !== caseKind) return false
      if (caseVerify === 'verified' && item.review !== 'passed') return false
      if (caseVerify === 'pending' && (item.status === 'deprecated' || item.review === 'passed')) return false
      if (caseVerify === 'disabled' && item.status !== 'deprecated') return false
      if (caseKeyword) {
        const hay = `${item.id} ${item.title} ${(item.steps ?? []).join(' ')}`.toLowerCase()
        if (!hay.includes(caseKeyword)) return false
      }
      return true
    })
    const caseSourceLabel = (item: Record<string, any>): string =>
      item.scenarioId ? `场景用例 · ${item.scenarioId}` : item.interfaceId ? `接口用例 · ${item.interfaceId}` : '手工用例'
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
    // #112：展示团队规范实际覆盖的字段，未覆盖字段回退内置规范。
    const caseSpecCoverageLabel = (item: Record<string, any>): string => {
      if (!item.caseSpecId) return '全部按内置规范'
      const covered: string[] = Array.isArray(item.caseSpecCoveredFields) ? item.caseSpecCoveredFields.filter((key: unknown) => typeof key === 'string') : []
      const names = covered.map((key: string) => CASE_SPEC_FIELD_LABELS_LOCAL[key]).filter(Boolean)
      if (names.length === 0) return '全部按内置规范'
      const rest = Object.keys(CASE_SPEC_FIELD_LABELS_LOCAL).length - names.length
      return rest > 0 ? `${names.join('、')}（其余 ${rest} 项按内置规范）` : names.join('、')
    }
    const caseVerifyLabel = (item: Record<string, any>): string => {
      if (item.status === 'deprecated') return '已停用'
      if (item.review === 'passed') return '已验证'
      if (item.review === 'rejected') return '评审不通过'
      return '待验证'
    }
    const caseStatusLabel = (item: Record<string, any>): string =>
      item.status === 'confirmed' ? '启用' : item.status === 'deprecated' ? '已停用' : '草稿'
    const caseSelectedSet = new Set(caseSelected)
    const visibleCaseIds = filteredCases.map((item) => String(item.id))
    const allVisibleCaseSelected = visibleCaseIds.length > 0 && visibleCaseIds.every((id) => caseSelectedSet.has(id))
    const toggleCaseSelected = (id: string): void => {
      setCaseSelected((prev) => (prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id]))
    }
    const toggleAllVisibleCases = (): void => {
      setCaseSelected((prev) => {
        if (allVisibleCaseSelected) return prev.filter((id) => !visibleCaseIds.includes(id))
        const merged = new Set(prev)
        for (const id of visibleCaseIds) merged.add(id)
        return Array.from(merged)
      })
    }
    const clearUndoTimer = (): void => {
      if (undoTimerRef.current !== null) {
        window.clearTimeout(undoTimerRef.current)
        undoTimerRef.current = null
      }
    }
    const scheduleUndoExpiry = (): void => {
      clearUndoTimer()
      undoTimerRef.current = window.setTimeout(() => {
        undoTimerRef.current = null
        setUndoSnapshot(null)
      }, 20_000)
    }
    React.useEffect(() => () => clearUndoTimer(), [])
    const batchPatchCases = async (body: Record<string, unknown>, message: string): Promise<void> => {
      if (caseSelected.length === 0) return
      const targets = [...caseSelected]
      const itemById = new Map(caseItems.map((item) => [String(item.id), item]))
      const undoItems = targets.flatMap((id) => {
        const item = itemById.get(id)
        if (!item || typeof item.status !== 'string' || typeof item.review !== 'string') return []
        return [
          {
            id,
            status: item.status,
            review: item.review,
            updatedAt: typeof item.updatedAt === 'string' && item.updatedAt ? item.updatedAt : undefined,
          },
        ]
      })
      setCaseBusy(true)
      setCaseError(null)
      try {
        const results = await Promise.allSettled(
          targets.map((id) => call(`/qa/api/cases/${encodeURIComponent(id)}`, { method: 'PATCH', body: JSON.stringify(body) })),
        )
        const failedIds = targets.filter((_, index) => results[index]?.status === 'rejected')
        const succeeded = targets.length - failedIds.length
        setCaseSelected(failedIds)
        cases.reload()
        if (succeeded > 0) {
          setBgNotice(`${message}（成功 ${succeeded} 条${failedIds.length > 0 ? `，失败 ${failedIds.length} 条` : ''}）`)
          const succeededSet = new Set(targets.filter((_, index) => results[index]?.status === 'fulfilled'))
          const restorable = undoItems.filter((entry) => succeededSet.has(entry.id))
          if (restorable.length > 0) {
            setUndoSnapshot({ items: restorable, label: message })
            scheduleUndoExpiry()
          }
        }
        if (failedIds.length > 0) {
          const reason = results.find((result) => result.status === 'rejected')
          const detail = reason && reason.status === 'rejected' ? reason.reason : '未知错误'
          setCaseError(`${failedIds.length} 条用例更新失败：${detail instanceof Error ? detail.message : String(detail)}`)
        }
      } finally {
        setCaseBusy(false)
      }
    }
    const undoBatchPatch = async (): Promise<void> => {
      const snapshot = undoSnapshot
      if (!snapshot) return
      setUndoBusy(true)
      setCaseError(null)
      try {
        const result = (await call('/qa/api/cases/restore', {
          method: 'POST',
          body: JSON.stringify({ items: snapshot.items }),
        })) as { ok: boolean; restored: number; failures?: Array<{ id: string; reason: string }> }
        cases.reload()
        clearUndoTimer()
        setUndoSnapshot(null)
        const failures = result.failures ?? []
        setBgNotice(`已撤销${snapshot.label}：恢复 ${result.restored} 条${failures.length > 0 ? `，失败 ${failures.length} 条` : ''}`)
        if (failures.length > 0) {
          setCaseError(`撤销失败 ${failures.length} 条：${failures.map((item) => `${item.id}（${item.reason}）`).join('、')}`)
        }
      } catch (error) {
        setCaseError(`撤销失败：${error instanceof Error ? error.message : String(error)}`)
      } finally {
        setUndoBusy(false)
      }
    }
    const caseExportRows = (selectedOnly: boolean): Array<Record<string, any>> =>
      selectedOnly ? caseItems.filter((item) => caseSelectedSet.has(String(item.id))) : filteredCases
    const caseExportRecord = (item: Record<string, any>): Record<string, unknown> => ({
      id: item.id,
      title: item.title,
      kind: item.kind === 'api' ? '接口用例' : item.kind === 'web' ? 'Web 用例' : '手工用例',
      source: caseSourceLabel(item),
      priority: item.priority ?? '',
      verify: caseVerifyLabel(item),
      status: caseStatusLabel(item),
      steps: item.steps ?? [],
      updatedAt: nowText(item.updatedAt),
    })
    const exportCasesCsv = (selectedOnly: boolean): void => {
      const rows = caseExportRows(selectedOnly)
      const escape = (value: unknown): string => `"${String(value ?? '').replace(/"/g, '""')}"`
      const header = ['用例编号', '用例标题', '用例类型', '来源', '优先级', '验证状态', '启用状态', '步骤数', '更新时间', '步骤']
      const lines = rows.map((item) => [
        item.id,
        item.title,
        item.kind === 'api' ? '接口用例' : item.kind === 'web' ? 'Web 用例' : '手工用例',
        caseSourceLabel(item),
        item.priority ?? '',
        caseVerifyLabel(item),
        caseStatusLabel(item),
        String((item.steps ?? []).length),
        nowText(item.updatedAt),
        (item.steps ?? []).join(' | '),
      ].map(escape).join(','))
      const content = `\ufeff${[header.map(escape).join(','), ...lines].join('\r\n')}\r\n`
      downloadFile(`测试用例-${new Date().toISOString().slice(0, 10)}.csv`, content, 'text/csv;charset=utf-8')
      setBgNotice(`已导出 ${rows.length} 条用例（CSV）`)
    }
    const exportCasesJson = (): void => {
      const rows = caseExportRows(false).map(caseExportRecord)
      downloadFile(
        `测试用例-${new Date().toISOString().slice(0, 10)}.json`,
        JSON.stringify({ exportedAt: new Date().toISOString(), count: rows.length, items: rows }, null, 2),
        'application/json;charset=utf-8',
      )
      setBgNotice(`已导出 ${rows.length} 条用例（JSON）`)
    }
    const patchCase = async (id: string, body: Record<string, unknown>, message = '用例状态已更新'): Promise<void> => {
      setCaseBusy(true)
      setCaseError(null)
      try {
        await call(`/qa/api/cases/${encodeURIComponent(id)}`, { method: 'PATCH', body: JSON.stringify(body) })
        setBgNotice(message)
        cases.reload()
      } catch (err) {
        setCaseError(err instanceof Error ? err.message : String(err))
      } finally {
        setCaseBusy(false)
      }
    }
    const removeCase = async (item: Record<string, any>): Promise<void> => {
      setCaseBusy(true)
      setCaseError(null)
      try {
        await call(`/qa/api/cases/${encodeURIComponent(item.id)}`, { method: 'DELETE' })
        if (caseDetailId === item.id) setCaseDetailId(null)
        setCaseSelected((prev) => prev.filter((id) => id !== item.id))
        cases.reload()
      } catch (err) {
        setCaseError(err instanceof Error ? err.message : String(err))
      } finally {
        setCaseBusy(false)
      }
    }
    const caseDetail = caseDetailId ? caseItems.find((item) => item.id === caseDetailId) ?? null : null
    const confirmScenario = async (scenario: ScenarioRecord): Promise<void> => {
      setError(null)
      try {
        await call(`/qa/api/scenarios/${scenario.id}`, { method: 'PATCH', body: JSON.stringify({ status: 'confirmed' }) })
        list.reload()
      } catch (err) {
        setError(err instanceof Error ? err.message : String(err))
      }
    }

    const bgNoticeNode =
      bgNotice === null
        ? null
        : h(
            'div',
            { className: 'qa-run-live-notice', style: { display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' } },
            h('span', null, bgNotice),
            undoSnapshot
              ? h(
                  'button',
                  { type: 'button', className: 'qa-btn', disabled: undoBusy, onClick: () => { void undoBatchPatch() } },
                  undoBusy ? '撤销中…' : '撤销',
                )
              : null,
          )

    return h(
      'div',
      { className: 'qa-stack' },
      h(ErrorBanner, { error: list.error ?? runs.error ?? cases.error ?? envs.error ?? interfaces.error ?? caseError ?? error ?? null }),
      h(
        'div',
        { className: 'qa-panel' },
        h(
          'div',
          { className: 'qa-panel-head', style: { flexWrap: 'wrap', gap: 10 } },
          h(
            'div',
            null,
            h('h3', null, `用例库（${filteredCases.length}${filteredCases.length !== caseItems.length ? ` / ${caseItems.length}` : ''}）`),
            h('div', { className: 'qa-hint', style: { marginTop: 2 } }, '统一查看单接口用例、场景用例与手工用例；支持搜索、来源/类型/验证状态筛选与评审。'),
            h(
              'div',
              { className: 'qa-row', style: { gap: 8, alignItems: 'center', marginTop: 4 } },
              h(
                'span',
                { className: 'qa-hint' },
                teamSpec
                  ? `当前团队用例规范：${String(teamSpec.id)}（v${String(teamSpec.version)}）${teamSpec.title ? ` · ${String(teamSpec.title)}` : ''}；生成用例按「团队规范优先、内置兜底」的字段级规则执行。`
                  : '当前工作区尚未配置已确认的团队用例规范，生成用例按内置规范执行。',
              ),
              h('button', { className: 'qa-btn qa-btn-sm', type: 'button', onClick: () => navigateWorkbench('testsuite', 'case-specs') }, teamSpec ? '查看/切换规范' : '去配置规范'),
            ),
          ),
          h(
            'div',
            { className: 'qa-row', style: { gap: 8, flexWrap: 'wrap', alignItems: 'center' } },
            h(
              QaSelect,
              { className: 'qa-select', value: caseSource, onChange: (event: React.ChangeEvent<HTMLSelectElement>) => setCaseSource(event.target.value as 'all' | 'scenario' | 'interface' | 'manual'), 'aria-label': '按用例来源筛选' },
              h('option', { value: 'all' }, '全部来源'),
              h('option', { value: 'scenario' }, '场景用例'),
              h('option', { value: 'interface' }, '接口用例'),
              h('option', { value: 'manual' }, '手工用例'),
            ),
            h(
              QaSelect,
              { className: 'qa-select', value: caseKind, onChange: (event: React.ChangeEvent<HTMLSelectElement>) => setCaseKind(event.target.value as 'all' | 'api' | 'web' | 'manual'), 'aria-label': '按用例类型筛选' },
              h('option', { value: 'all' }, '全部用例类型'),
              h('option', { value: 'api' }, '接口用例'),
              h('option', { value: 'web' }, 'Web 用例'),
              h('option', { value: 'manual' }, '手工用例'),
            ),
            h(
              QaSelect,
              { className: 'qa-select', value: caseVerify, onChange: (event: React.ChangeEvent<HTMLSelectElement>) => setCaseVerify(event.target.value as 'all' | 'verified' | 'pending' | 'disabled'), 'aria-label': '按验证状态筛选' },
              h('option', { value: 'all' }, '全部验证状态'),
              h('option', { value: 'verified' }, '已验证'),
              h('option', { value: 'pending' }, '待验证'),
              h('option', { value: 'disabled' }, '已停用'),
            ),
            h('button', { className: 'qa-btn', onClick: () => { setCaseQuery(''); setCaseSource('all'); setCaseKind('all'); setCaseVerify('all') } }, '清空筛选'),
            h('button', { className: 'qa-btn', onClick: () => cases.reload() }, '刷新'),
          ),
        ),
        h(
          'div',
          { className: 'qa-row', style: { marginBottom: 8 } },
          h('input', {
            className: 'qa-input',
            style: { maxWidth: 360 },
            value: caseQuery,
            onChange: (event: React.ChangeEvent<HTMLInputElement>) => setCaseQuery(event.target.value),
            placeholder: '搜索用例名称、编号或步骤…',
            'aria-label': '搜索测试用例',
          }),
        ),
        h(
          'div',
          { className: 'qa-row', style: { gap: 8, flexWrap: 'wrap', marginBottom: 8, alignItems: 'center' } },
          h('button', { className: 'qa-btn', type: 'button', onClick: toggleAllVisibleCases, disabled: filteredCases.length === 0 }, allVisibleCaseSelected ? '取消全选当前' : '全选当前'),
          h('span', { className: 'qa-hint' }, `已选 ${caseSelected.length} 条`),
          h('button', { className: 'qa-btn', type: 'button', disabled: caseBusy || caseSelected.length === 0, onClick: () => { void batchPatchCases({ status: 'confirmed' }, '已批量确认') } }, '批量确认'),
          h('button', { className: 'qa-btn', type: 'button', disabled: caseBusy || caseSelected.length === 0, onClick: () => { void batchPatchCases({ review: 'passed' }, '已批量评审通过') } }, '批量评审通过'),
          h('button', { className: 'qa-btn', type: 'button', disabled: caseBusy || caseSelected.length === 0, onClick: () => exportCasesCsv(true) }, `仅导出选中 ${caseSelected.length} 条`),
          h('button', { className: 'qa-btn', type: 'button', disabled: caseBusy || filteredCases.length === 0, onClick: () => exportCasesCsv(false) }, '导出当前筛选 CSV'),
          h('button', { className: 'qa-btn', type: 'button', disabled: caseBusy || filteredCases.length === 0, onClick: exportCasesJson }, '导出当前筛选 JSON'),
          caseSelected.length > 0 ? h('button', { className: 'qa-btn', type: 'button', disabled: caseBusy, onClick: () => setCaseSelected([]) }, '清空选择') : null,
        ),
        cases.loading && caseItems.length === 0
          ? h(Empty, { text: '加载中…' })
          : caseItems.length === 0
            ? h(Empty, { text: '还没有测试用例', hint: '可通过接口详情「生成用例」或节点流「按场景生成用例」生成草稿，生成后会统一出现在这里。' })
            : filteredCases.length === 0
              ? h(Empty, { text: '没有匹配的用例，试试调整搜索关键字或筛选条件。' })
              : h(
                  React.Fragment,
                  null,
                  h(
                    'div',
                    { className: 'qa-table-scroll' },
                    h(
                      'table',
                      { className: 'qa-table' },
                      h(
                        'thead',
                        null,
                        h(
                          'tr',
                          null,
                          h('th', { style: { width: 36 } }, h('input', { type: 'checkbox', checked: allVisibleCaseSelected, onChange: toggleAllVisibleCases, 'aria-label': '全选当前筛选用例' })),
                          ['用例名称', '用例类型', '来源', '步骤数', '验证状态', '启用状态', '更新时间', '操作'].map((label) => h('th', { key: label }, label)),
                        ),
                      ),
                      h(
                        'tbody',
                        null,
                        filteredCases.map((item) =>
                          h(
                            'tr',
                            { key: item.id },
                            h('td', null, h('input', { type: 'checkbox', checked: caseSelectedSet.has(String(item.id)), onChange: () => toggleCaseSelected(String(item.id)), 'aria-label': `选择用例 ${item.id}` })),
                            h(
                              'td',
                              { className: 'qa-col-title' },
                              h('div', { style: { fontWeight: 500 } }, item.title),
                              h('div', { className: 'qa-hint qa-mono' }, item.id),
                            ),
                            h('td', null, item.kind === 'api' ? '接口用例' : item.kind === 'web' ? 'Web 用例' : '手工用例'),
                            h('td', { className: 'qa-hint qa-nowrap' }, caseSourceLabel(item)),
                            h('td', { className: 'qa-mono qa-nowrap' }, String((item.steps ?? []).length)),
                            h('td', { className: 'qa-nowrap' }, caseVerifyLabel(item)),
                            h('td', { className: 'qa-nowrap' }, caseStatusLabel(item)),
                            h('td', { className: 'qa-hint qa-nowrap' }, nowText(item.updatedAt)),
                            h(
                              'td',
                              { className: 'qa-table-actions' },
                              h(QaRowActions, {
                                direct: [
                                  { label: '查看', onClick: () => setCaseDetailId(item.id) },
                                  item.status === 'draft'
                                    ? { label: '确认', disabled: caseBusy, onClick: () => { void patchCase(item.id, { status: 'confirmed' }) } }
                                    : item.status === 'confirmed'
                                      ? { label: '停用', disabled: caseBusy, onClick: () => { void patchCase(item.id, { status: 'deprecated' }, '用例已停用') } }
                                      : null,
                                ],
                                overflow: [
                                  item.review !== 'passed' ? { label: '评审通过', disabled: caseBusy, onClick: () => { void patchCase(item.id, { review: 'passed' }, '评审已通过') } } : null,
                                  { label: '删除', danger: true, disabled: caseBusy, onClick: () => { void removeCase(item) } },
                                ],
                              }),
                            ),
                          ),
                        ),
                      ),
                    ),
                  ),
                  h('div', { className: 'qa-hint', style: { marginTop: 6 } }, `共 ${filteredCases.length} 条，可横向滚动查看`),
                ),
      ),
      caseDetail
        ? h(
            Drawer,
            { title: caseDetail.title, subtitle: `${caseDetail.id} · ${caseVerifyLabel(caseDetail)} · ${caseStatusLabel(caseDetail)}`, wide: true, onClose: () => setCaseDetailId(null) },
            h(
              'dl',
              { className: 'qa-kv' },
              h(Kv, { label: '来源' }, caseSourceLabel(caseDetail)),
              h(Kv, { label: '类型' }, caseDetail.kind === 'api' ? '接口用例' : caseDetail.kind === 'web' ? 'Web 用例' : '手工用例'),
              h(Kv, { label: '优先级' }, caseDetail.priority ?? '—'),
              h(Kv, { label: '规范来源' }, caseDetail.caseSpecId ? `${String(caseDetail.caseSpecId)}（v${Number(caseDetail.caseSpecVersion) || 0}）` : '内置规范'),
              h(Kv, { label: '团队覆盖' }, caseSpecCoverageLabel(caseDetail)),
              h(Kv, { label: '更新时间' }, nowText(caseDetail.updatedAt)),
              h(Kv, { label: '步骤' }, (caseDetail.steps ?? []).length > 0 ? h('ol', { className: 'qa-defect-steps' }, (caseDetail.steps ?? []).map((step: string, index: number) => h('li', { key: index }, step))) : '暂无步骤'),
            ),
            h(
              'div',
              { className: 'qa-form-actions' },
              caseDetail.status === 'draft' ? h('button', { className: 'qa-btn qa-btn-primary', disabled: caseBusy, onClick: () => { void patchCase(caseDetail.id, { status: 'confirmed' }) } }, '确认启用') : null,
              caseDetail.review !== 'passed' ? h('button', { className: 'qa-btn', disabled: caseBusy, onClick: () => { void patchCase(caseDetail.id, { review: 'passed' }, '评审已通过') } }, '评审通过') : null,
            ),
          )
        : null,
      generateOpen && generateTargetId
        ? h(GenerateCasesDrawer, {
            target: 'scenario',
            targetId: generateTargetId,
            targetName: items.find((item) => item.id === generateTargetId)?.name ?? generateTargetId,
            onClose: () => {
              setGenerateOpen(false)
              runs.reload()
            },
          })
        : null,
      h(
        'div',
        { className: 'qa-row', style: { justifyContent: 'space-between', alignItems: 'center' } },
        h('span', { className: 'qa-hint' }, '选执行环境运行节点流，失败节点会展开断言明细。'),
        h(
          'div',
          { className: 'qa-row', style: { gap: 8 } },
          h(
            QaSelect,
            {
              className: 'qa-select',
              value: generateTargetId,
              onChange: (event: React.ChangeEvent<HTMLSelectElement>) => setGenerateTargetId(event.target.value),
              'aria-label': '选择节点流',
            },
            h('option', { value: '' }, '选择节点流…'),
            items.map((item) => h('option', { key: item.id, value: item.id }, `${item.id} ${item.name}`)),
          ),
          h(
            'button',
            { className: 'qa-btn', disabled: !generateTargetId, title: !generateTargetId ? '先选择要生成用例的节点流' : undefined, onClick: () => setGenerateOpen(true) },
            '按场景生成用例',
          ),
          h('button', { className: 'qa-btn qa-btn-primary', onClick: () => setEditor({ mode: 'create' }) }, '新建节点流'),
        ),
      ),
      h(
        'div',
        { className: 'qa-kpis' },
        h(StatCard, { label: '节点流数量', value: items.length, hint: '已编排的接口节点流' }),
        h(StatCard, { label: '已确认', value: confirmed, hint: '草稿确认后生效' }),
        h(StatCard, { label: '近 7 天执行次数', value: weekRuns.length, hint: '按开始时间统计' }),
      ),
      liveRuns.length > 0
        ? h(
            'div',
            { className: 'qa-panel' },
            h(
              'div',
              { className: 'qa-panel-head' },
              h('h3', null, `后台执行（${liveRuns.length}）`),
              h('span', { className: 'qa-run-poll-note' }, liveIds.length > 0 ? '每 1.5 秒刷新状态' : '已结束'),
            ),
            bgNoticeNode,
            h(
              'div',
              { className: 'qa-run-live' },
              liveRuns.map((run) => {
                const url = run.request?.url ?? ''
                const scenarioId = url.startsWith('scenario://') ? url.slice('scenario://'.length) : ''
                const scenarioName = items.find((item) => item.id === scenarioId)?.name ?? scenarioId
                return h(
                  'div',
                  { key: run.id, className: 'qa-run-live-row' },
                  h('span', { className: 'qa-run-live-id' }, run.id),
                  h('span', { className: 'qa-run-live-name' }, scenarioName || '—'),
                  h(Badge, { status: run.status }),
                  h('span', { className: 'qa-run-live-time' }, `开始于 ${nowText(run.startedAt)}`),
                  isRunActive(run.status)
                    ? h(RunCancelButton, {
                        runId: run.id,
                        onCanceled: (canceled: ScenarioRunRecord) => onCanceledRun(canceled),
                        onError: setBgNotice,
                      })
                    : null,
                )
              }),
            ),
          )
        : bgNoticeNode,
      h(
        'div',
        { className: 'qa-panel' },
        h(
          'div',
          { className: 'qa-panel-head', style: { flexWrap: 'wrap', gap: 10 } },
          h('h3', null, `节点流（${filteredItems.length}${filteredItems.length !== items.length ? ` / ${items.length}` : ''}）`),
          h(
            'div',
            { className: 'qa-row', style: { gap: 8, flexWrap: 'wrap', alignItems: 'center' } },
            h('input', {
              className: 'qa-input',
              style: { width: 220 },
              value: query,
              onChange: (event: React.ChangeEvent<HTMLInputElement>) => setQuery(event.target.value),
              placeholder: '搜索节点流编号、名称或说明…',
              'aria-label': '搜索节点流',
            }),
            h(
              QaSelect,
              {
                value: statusFilter,
                onChange: (event: React.ChangeEvent<HTMLSelectElement>) => setStatusFilter(event.target.value as 'all' | 'confirmed' | 'draft'),
                'aria-label': '筛选节点流状态',
              },
              h('option', { value: 'all' }, '全部状态'),
              h('option', { value: 'confirmed' }, '已确认'),
              h('option', { value: 'draft' }, '草稿'),
            ),
            h('button', { className: 'qa-btn', onClick: reloadAll }, '刷新'),
          ),
        ),
        list.loading && items.length === 0
          ? h(Empty, { text: '加载中…' })
          : items.length === 0
            ? h(Empty, { text: '还没有节点流，新建一个从两个接口开始。' })
            : filteredItems.length === 0
              ? h(Empty, { text: '没有匹配的节点流，请调整搜索关键字或状态筛选。' })
              : h(
                  'table',
                  { className: 'qa-table' },
                  h(
                    'thead',
                    null,
                    h('tr', null, h('th', null, '编号'), h('th', null, '节点流与链路预览'), h('th', null, '步骤'), h('th', null, '最近执行'), h('th', null, '状态'), h('th', null, '操作')),
                  ),
                  h(
                    'tbody',
                    null,
                    filteredItems.map((scenario) => {
                      const latest = latestByScenario.get(scenario.id)
                      const boundFixture = scenario.fixtureId ? fixtureMap.get(scenario.fixtureId) : null
                      const chainNodes: Array<{ method: string; label: string }> = []
                      if (boundFixture) chainNodes.push({ method: 'FIX', label: boundFixture.name })
                      for (const st of scenario.steps.slice(0, 4)) {
                        if (st.kind === 'wait') {
                          chainNodes.push({ method: 'WAIT', label: `${st.waitMs}ms` })
                        } else {
                          const api = st.interfaceId ? apiMap.get(st.interfaceId) : null
                          chainNodes.push({
                            method: api?.method ?? 'REQ',
                            label: api?.path ?? st.name ?? '未绑定接口',
                          })
                        }
                      }
                      const overflow = scenario.steps.length - 4
                      return h(
                        'tr',
                        { key: scenario.id },
                        h('td', { className: 'qa-mono' }, scenario.id),
                        h(
                          'td',
                          null,
                          h('div', { style: { fontWeight: 500 } }, scenario.name),
                          scenario.description ? h('div', { className: 'qa-hint' }, scenario.description) : null,
                          chainNodes.length > 0
                            ? h(
                                'div',
                                { className: 'qa-flow-chain' },
                                chainNodes.map((node, idx) =>
                                  h(
                                    React.Fragment,
                                    { key: idx },
                                    idx > 0 ? h('span', { className: 'qa-flow-arrow' }, '→') : null,
                                    h(
                                      'span',
                                      { className: 'qa-flow-chip', title: `${node.method} ${node.label}` },
                                      h(MethodPill, { method: node.method }),
                                      h('span', { className: 'qa-flow-chip-text' }, node.label),
                                    ),
                                  ),
                                ),
                                overflow > 0 ? h('span', { className: 'qa-hint' }, `+${overflow} 步`) : null,
                              )
                            : null,
                        ),
                        h('td', { className: 'qa-hint' }, `${scenario.steps.length} 步`),
                        h(
                          'td',
                          null,
                          latest
                            ? h(
                                'div',
                                { className: 'qa-row', style: { alignItems: 'center', gap: 6 } },
                                h(Badge, { status: latest.status }),
                                h('span', { className: 'qa-hint' }, nowText(latest.startedAt)),
                              )
                            : h('span', { className: 'qa-hint' }, '未执行'),
                        ),
                        h('td', null, h(Badge, { status: scenario.status })),
                        h(
                          'td',
                          { className: 'qa-table-actions' },
                          h(QaRowActions, {
                            direct: [
                              { label: '打开编排', onClick: () => setEditor({ mode: 'edit', id: scenario.id }) },
                              { label: '执行', onClick: () => setExecuteTarget(scenario) },
                            ],
                            overflow: [
                              latest ? { label: '查看结果', onClick: () => setResultTarget(scenario) } : null,
                              scenario.status === 'draft'
                                ? { label: '确认', onClick: () => { void confirmScenario(scenario) } }
                                : null,
                            ],
                          }),
                        ),
                      )
                    }),
                  ),
                ),
      ),
      editor
        ? h(ScenarioEditor, {
            scenarioId: editor.mode === 'edit' ? editor.id : null,
            onClose: () => setEditor(null),
            onChanged: reloadAll,
          })
        : null,
      executeTarget
        ? h(ScenarioExecuteDrawer, {
            scenario: executeTarget,
            onClose: () => setExecuteTarget(null),
            onChanged: reloadAll,
            onAsyncStarted,
          })
        : null,
      resultTarget
        ? h(ScenarioResultDrawer, {
            scenario: resultTarget,
            runs: allRuns,
            loading: runs.loading,
            error: runs.error,
            envName,
            onClose: () => setResultTarget(null),
          })
        : null,
    )
  }

  return {
    ScenarioResultView,
    ScenarioHistory,
    ScenarioExecuteDrawer,
    ScenarioResultDrawer,
    ScenarioEditor,
    ScenarioPage,
  }
}
