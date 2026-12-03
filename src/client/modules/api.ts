/**
 * dsh-qa-suite 接口自动化模块（概览、覆盖率、接口管理、依赖图谱、环境管理、业务流程、测试夹具、测试套件、执行计划）。
 */
import type React from 'react'
import type { ClientKit } from '../kit.js'
import { DEFAULT_IMPORT_PROMPT } from '../prompts.js'
import { SOURCE_LABEL } from '../workbench-config.js'
import { emptyStepDraft, stepDraftPayload, WAIT_MAX_MS, type StepDraft, type ScenarioStepRecord, type ScenarioRecord } from './scenario.js'
import type { DbConnectionItem } from './db.js'

interface ApiAssertion {
  type: string
  path?: string
  expected?: unknown
  message?: string
}

interface ApiExtract {
  name: string
  from: string
  path?: string
  expr?: string
}

interface ApiItem {
  id: string
  name: string
  method: string
  path: string
  module: string
  summary: string
  status: string
  source: string
  headers: Record<string, string>
  assertions: ApiAssertion[]
  extracts: ApiExtract[]
  params?: Array<{ name: string; in: string }>
  updatedAt: string
}

interface EnvItem {
  id: string
  name: string
  baseUrl: string
  variables: Array<{ key: string; value: string; secret: boolean; masked?: string | null }>
  updatedAt: string
}

interface CaseItem {
  id: string
  title: string
  kind: string
  status: string
  reviewStatus?: string
  interfaceId?: string | null
  scenarioId?: string | null
  priority?: string
  updatedAt?: string
  meta?: { createdAt: string; updatedAt: string }
}

interface RunRecord {
  id: string
  kind: string
  status: string
  startedAt: string
  finishedAt?: string | null
  durationMs?: number | null
  interfaceId?: string | null
  environmentId?: string | null
  error?: string | null
  request: { method: string; url: string }
  response?: { status: number; ms?: number; body?: string; bodyPreview?: string; durationMs?: number } | null
  extracted?: Record<string, string>
  assertions?: Array<{ name?: string; type?: string; passed: boolean; expected?: unknown; actual?: unknown; message?: string }>
  meta?: { createdAt: string; updatedAt: string }
}

type RunItem = RunRecord

interface SuiteItem {
  id: string
  name: string
  description: string
  kind?: string
  caseIds: string[]
  scenarioIds: string[]
  webScriptIds: string[]
  appScriptIds: string[]
  envId: string | null
  updatedAt?: string
  meta?: { createdAt: string; updatedAt: string }
}

interface FixtureItem {
  id: string
  name: string
  description: string
  before: string
  after: string
  steps?: ScenarioStepRecord[]
  updatedAt: string
}

interface PlanItem {
  id: string
  name: string
  suiteId: string
  environmentId: string
  cron: string
  enabled: boolean
  lastRunId: string | null
  lastRunAt: string | null
  lastStatus?: string | null
  lastError?: string | null
  nextRunAt?: string | null
  updatedAt: string
}

interface TrendDay {
  key: string
  label: string
  passed: number
  failed: number
}

interface OverviewData {
  counts: Record<string, number>
  recentRuns?: RunRecord[]
  [key: string]: any
}

export function createApiModule(kit: ClientKit) {
  const {
    React,
    h,
    useState,
    useEffect,
    useCallback,
    call,
    useLoad,
    useAutoRefresh,
    useRunPolling,
    usePageAction,
    requestPageAction,
    navigateWorkbench,
    startTestModeAiTask,
    qaConfirm,
    downloadFile,
    nowText,
    formatMs,
    methodClass,
    jsonText,
    runStatusLabel,
    statusMeta,
    isRunActive,
    dayKey,
    buildWeekTrend,
    Badge,
    QaButton,
    QaSelect,
    QaSeg,
    QaModal,
    QaInfoTip,
    QaNavButton,
    QaQuickLinks,
    QuickStartGrid,
    PageHead,
    ErrorBanner,
    Drawer,
    DrawerSection,
    Kv,
    Empty,
    Field,
    StatCard,
    AssertionsTable,
    CsvImportButton,
    RunCancelButton,
    RunTrendPanel,
    ResultDonutPanel,
    RunDrawer,
    buildInterfaceAiTask,
    buildScenarioAiTask,
  } = kit

  function InterfacesTab(): JSX.Element {
    const list = useLoad<{ items: ApiItem[] }>(() => call('/qa/api/interfaces'), [])
    const [showImport, setShowImport] = useState(false)
    usePageAction('api:import', () => setShowImport(true))
    const [content, setContent] = useState('')
    const [busy, setBusy] = useState(false)
    const [message, setMessage] = useState<string | null>(null)
    const [error, setError] = useState<string | null>(null)
    const [query, setQuery] = useState('')
    const [methodFilter, setMethodFilter] = useState('')
    const [moduleFilter, setModuleFilter] = useState('')
    const [sourceFilter, setSourceFilter] = useState('')
    const [detailId, setDetailId] = useState<string | null>(null)
    usePageAction<{ interfaceId?: string }>('api:open-interface', (payload) => {
      if (payload && payload.interfaceId) setDetailId(payload.interfaceId)
    })
    const [generateId, setGenerateId] = useState<string | null>(null)
    const [runningId, setRunningId] = useState<string | null>(null)
    const [importTab, setImportTab] = useState<'paste' | 'file' | 'url'>('paste')
    const [importUrl, setImportUrl] = useState('')
    const [fileName, setFileName] = useState('')
    const runs = useLoad<{ items: RunItem[] }>(() => call('/qa/api/runs?limit=100'), [])
    const cases = useLoad<{ items: Array<{ id: string; title: string; interfaceId?: string | null; scenarioId?: string | null }> }>(() => call('/qa/api/cases'), [])
    const casesByInterface = new Map<string, Array<{ id: string; title: string; interfaceId?: string | null; scenarioId?: string | null }>>()
    for (const item of cases.data?.items ?? []) {
      if (!item.interfaceId) continue
      const bucket = casesByInterface.get(item.interfaceId) ?? []
      bucket.push(item)
      casesByInterface.set(item.interfaceId, bucket)
    }

    const envs = useLoad<{ items: EnvItem[] }>(() => call('/qa/api/environments'), [])
    const [runEnvId, setRunEnvId] = useState('')
    const envItems = envs.data?.items ?? []
    const effectiveRunEnvId = envItems.some((e) => e.id === runEnvId) ? runEnvId : envItems[0]?.id ?? ''
    const activeRunEnv = envItems.find((e) => e.id === effectiveRunEnvId) ?? null

    interface BatchRunCaseResult {
      id: string
      title: string
      runId: string
      status: 'passed' | 'failed' | 'error'
      startedAt: string
      ms: number
      error?: string | null
      steps: Array<{ name: string; method?: string; kind?: string; statusCode?: number | null; status: string; ms: number; error?: string | null }>
    }
    const [batchProgress, setBatchProgress] = useState<{
      api: ApiItem
      envName: string
      total: number
      completed: number
      currentTitle: string
      hidden: boolean
    } | null>(null)
    const [batchResult, setBatchResult] = useState<{
      api: ApiItem
      envName: string
      items: BatchRunCaseResult[]
    } | null>(null)
    const [batchFilter, setBatchFilter] = useState<'all' | 'passed' | 'failed'>('all')
    const [expandedCaseIds, setExpandedCaseIds] = useState<Record<string, boolean>>({})

    /** 运行全部用例：展示「用例执行进度」弹窗（可后台运行），完成后展示「运行结果」明细弹窗。 */
    const runAll = async (item: ApiItem): Promise<void> => {
      const linked = casesByInterface.get(item.id) ?? []
      const targets = linked.slice(0, 20).filter((entry) => Boolean(entry.scenarioId))
      const envName = activeRunEnv ? activeRunEnv.name : '未配置环境'
      setRunningId(item.id)
      setError(null)
      setMessage(null)
      setBatchResult(null)
      setBatchFilter('all')
      setExpandedCaseIds({})
      const results: BatchRunCaseResult[] = []
      try {
        if (targets.length === 0) {
          setBatchProgress({ api: item, envName, total: 1, completed: 0, currentTitle: `${item.name}（接口调试）`, hidden: false })
          const started = Date.now()
          const data = await call('/qa/api/execute', {
            method: 'POST',
            body: JSON.stringify({ interfaceId: item.id, environmentId: effectiveRunEnvId || null }),
          })
          const run = data.run as RunRecord
          results.push({
            id: item.id,
            title: `${item.name}（接口调试）`,
            runId: run.id,
            status: run.status === 'passed' ? 'passed' : run.status === 'error' ? 'error' : 'failed',
            startedAt: run.startedAt,
            ms: Number(run.response?.ms ?? Date.now() - started),
            error: run.error ?? null,
            steps: [
              {
                name: item.name,
                method: item.method,
                kind: '业务',
                statusCode: run.response?.status ?? null,
                status: run.status,
                ms: Number(run.response?.ms ?? 0),
                error: run.error ?? null,
              },
            ],
          })
          setBatchProgress((p) => (p ? { ...p, completed: 1 } : null))
        } else {
          setBatchProgress({ api: item, envName, total: targets.length, completed: 0, currentTitle: targets[0]?.title ?? '', hidden: false })
          for (let idx = 0; idx < targets.length; idx += 1) {
            const entry = targets[idx]
            setBatchProgress((p) => (p ? { ...p, completed: idx, currentTitle: entry.title } : null))
            const started = Date.now()
            try {
              const data = await call(`/qa/api/scenarios/${encodeURIComponent(entry.scenarioId as string)}/execute`, {
                method: 'POST',
                body: JSON.stringify({ ...(effectiveRunEnvId ? { environmentId: effectiveRunEnvId } : {}) }),
              })
              const run = data.run as RunRecord
              const runSteps = Array.isArray((run as any).steps)
                ? ((run as any).steps as Array<Record<string, any>>).map((s) => ({
                    name: String(s.name ?? '步骤'),
                    method: s.method ? String(s.method) : undefined,
                    kind: s.kind ? String(s.kind) : '业务',
                    statusCode: typeof s.statusCode === 'number' ? s.statusCode : null,
                    status: String(s.status ?? run.status),
                    ms: Number(s.ms ?? 0),
                    error: s.error ? String(s.error) : null,
                  }))
                : []
              results.push({
                id: entry.id,
                title: entry.title,
                runId: run.id,
                status: run.status === 'passed' ? 'passed' : run.status === 'error' ? 'error' : 'failed',
                startedAt: run.startedAt,
                ms: Number((run as any).ms ?? Date.now() - started),
                error: run.error ?? null,
                steps: runSteps,
              })
            } catch (err) {
              results.push({
                id: entry.id,
                title: entry.title,
                runId: '—',
                status: 'error',
                startedAt: new Date().toISOString(),
                ms: Date.now() - started,
                error: err instanceof Error ? err.message : String(err),
                steps: [],
              })
            }
          }
          setBatchProgress((p) => (p ? { ...p, completed: targets.length } : null))
        }
        setBatchProgress(null)
        setBatchResult({ api: item, envName, items: results })
        if (results[0]) setExpandedCaseIds({ [results[0].id]: true })
        runs.reload()
        list.reload()
      } catch (err) {
        setBatchProgress(null)
        setError(err instanceof Error ? err.message : String(err))
      } finally {
        setRunningId(null)
      }
    }

    const [importAiPrompt, setImportAiPrompt] = useState(DEFAULT_IMPORT_PROMPT)
    const [importUrlError, setImportUrlError] = useState('')
    const [importFileError, setImportFileError] = useState('')
    const [uploadPath, setUploadPath] = useState('')
    const [uploadSize, setUploadSize] = useState<number | null>(null)
    const [uploading, setUploading] = useState(false)

    /** 上传本地接口文档到本机临时目录，只把真实文件路径传给 AI，避免在对话中塞入大段文档原文。 */
    const readFile = async (file: File | null): Promise<void> => {
      if (!file) return
      setError(null)
      setImportFileError('')
      setUploading(true)
      try {
        const bytes = new Uint8Array(await file.arrayBuffer())
        let binary = ''
        const chunkSize = 0x8000
        for (let i = 0; i < bytes.length; i += chunkSize) {
          binary += String.fromCharCode(...bytes.subarray(i, i + chunkSize))
        }
        const base64 = btoa(binary)
        const uploaded = (await call('/qa/api/uploads', {
          method: 'POST',
          body: JSON.stringify({ fileName: file.name, content: base64, encoding: 'base64' }),
        })) as { fileName: string; filePath: string; size: number }
        setFileName(uploaded.fileName || file.name)
        setUploadPath(uploaded.filePath)
        setUploadSize(uploaded.size ?? file.size)
        setContent('')
      } catch (err) {
        setImportFileError(`上传文件失败：${err instanceof Error ? err.message : String(err)}`)
      } finally {
        setUploading(false)
      }
    }

    const importViaAi = async (): Promise<void> => {
      setImportUrlError('')
      setImportFileError('')
      if (importTab === 'url') {
        if (!importUrl.trim()) {
          setImportUrlError('请填写在线文档地址')
          return
        }
      } else {
        if (!uploadPath.trim()) {
          setImportFileError('请先选择本地文件或填写本地文档路径')
          return
        }
      }
      setBusy(true)
      try {
        const targetLines =
          importTab === 'url'
            ? [`- 文档地址：${importUrl.trim()}`]
            : [
                `- 文档路径：${uploadPath.trim()}`,
                ...(fileName ? [`- 文件名：${fileName}`] : []),
              ]
        await startTestModeAiTask({
          title:
            importTab === 'url'
              ? '请读取并解析在线接口文档，完成接口资产登记：'
              : '请读取并解析本地接口文档，完成接口资产登记：',
          skill: 'qa-api-case-orchestration',
          instruction: importAiPrompt.trim() || DEFAULT_IMPORT_PROMPT,
          context: targetLines.join('\n'),
        })
        setShowImport(false)
        setMessage('已打开测试模式新会话并预填文档路径与任务说明，确认后即可发送解析。')
      } catch (err) {
        setError(err instanceof Error ? err.message : String(err))
      } finally {
        setBusy(false)
      }
    }

    const doImport = async (event?: React.FormEvent): Promise<void> => {
      event?.preventDefault()
      if (!uploadPath.trim() && !content.trim()) {
        setImportFileError('请先选择 OpenAPI / Postman 文件或填写路径')
        return
      }
      setBusy(true)
      setError(null)
      setMessage(null)
      try {
        const payload = uploadPath.trim() ? { filePath: uploadPath.trim() } : { content }
        const data = await call('/qa/api/interfaces/import', { method: 'POST', body: JSON.stringify(payload) })
        setMessage(`导入完成：新增 ${data.imported} 个，已存在跳过 ${data.skippedExisting} 个（${data.title}${data.version ? ' ' + data.version : ''}）`)
        setContent('')
        setFileName('')
        setUploadPath('')
        setUploadSize(null)
        setShowImport(false)
        list.reload()
      } catch (err) {
        setError(err instanceof Error ? err.message : String(err))
      } finally {
        setBusy(false)
      }
    }

    const items = list.data?.items ?? []
    const methods = Array.from(new Set(items.map((item) => item.method))).sort()
    const modules = Array.from(new Set(items.map((item) => item.module).filter((value): value is string => Boolean(value)))).sort()
    const sources = Array.from(new Set(items.map((item) => item.source).filter((value): value is string => Boolean(value)))).sort()
    const keyword = query.trim().toLowerCase()
    const filtered = items.filter((item) => {
      if (keyword && !item.path.toLowerCase().includes(keyword) && !item.name.toLowerCase().includes(keyword)) return false
      if (methodFilter && item.method !== methodFilter) return false
      if (moduleFilter && item.module !== moduleFilter) return false
      if (sourceFilter && item.source !== sourceFilter) return false
      return true
    })
    const hasFilter = Boolean(keyword || methodFilter || moduleFilter || sourceFilter)
    // 每个接口最近一次运行（/runs 已按开始时间倒序），用于卡片展示「最近执行」。
    const lastRunByInterface = new Map<string, RunItem>()
    for (const run of runs.data?.items ?? []) {
      if (!run.interfaceId || lastRunByInterface.has(run.interfaceId)) continue
      lastRunByInterface.set(run.interfaceId, run)
    }
    const resetFilters = (): void => {
      setQuery('')
      setMethodFilter('')
      setModuleFilter('')
      setSourceFilter('')
    }
    return h(
      'div',
      { className: 'qa-stack' },
      h(ErrorBanner, { error: list.error ?? error }),
      message ? h('div', { className: 'qa-hint' }, message) : null,
      h(
        'div',
        { className: 'qa-grid' },
        h(StatCard, { label: '已登记接口', value: items.length, hint: 'OpenAPI 导入与手工登记' }),
        h(StatCard, { label: '路径模块', value: modules.length, hint: '按接口 module 去重' }),
        h(StatCard, { label: '请求方法', value: methods.length, hint: '去重后的 HTTP 方法' }),
        h(StatCard, { label: '数据来源', value: sources.length, hint: 'openapi / 手工' }),
      ),
      h(
        'div',
        { className: 'qa-panel' },
        h(
          'div',
          { className: 'qa-panel-head' },
          h('h3', null, `接口（${filtered.length}/${items.length}）`),
          h(
            'div',
            { className: 'qa-row', style: { alignItems: 'center' } },
            h(
              QaSelect,
              {
                value: effectiveRunEnvId,
                onChange: (event: React.ChangeEvent<HTMLSelectElement>) => setRunEnvId(event.target.value),
                'aria-label': '运行环境',
              },
              envItems.length > 0
                ? envItems.map((env) => h('option', { key: env.id, value: env.id }, `运行环境 · ${env.name}`))
                : h('option', { value: '' }, '未配置运行环境'),
            ),
            h('button', { className: 'qa-btn', onClick: () => list.reload() }, '刷新接口'),
            h('button', { className: 'qa-btn qa-btn-primary', onClick: () => setShowImport(true) }, '导入接口'),
          ),
        ),
        h(
          'div',
          { className: 'qa-filter-bar' },
          h('input', {
            className: 'qa-input qa-filter-search',
            value: query,
            onChange: (event: React.ChangeEvent<HTMLInputElement>) => setQuery(event.target.value),
            placeholder: '搜索接口名称或路径',
            'aria-label': '搜索接口',
          }),
          h(
            QaSelect,
            { className: 'qa-select', value: methodFilter, onChange: (event: React.ChangeEvent<HTMLSelectElement>) => setMethodFilter(event.target.value), 'aria-label': '按请求方法筛选' },
            h('option', { value: '' }, '全部方法'),
            methods.map((method) => h('option', { key: method, value: method }, method)),
          ),
          h(
            QaSelect,
            { className: 'qa-select', value: moduleFilter, onChange: (event: React.ChangeEvent<HTMLSelectElement>) => setModuleFilter(event.target.value), 'aria-label': '按模块筛选' },
            h('option', { value: '' }, '全部模块'),
            modules.map((module) => h('option', { key: module, value: module }, module)),
          ),
          h(
            QaSelect,
            { className: 'qa-select', value: sourceFilter, onChange: (event: React.ChangeEvent<HTMLSelectElement>) => setSourceFilter(event.target.value), 'aria-label': '按来源筛选' },
            h('option', { value: '' }, '全部来源'),
            sources.map((source) => h('option', { key: source, value: source }, SOURCE_LABEL[source] ?? source)),
          ),
          hasFilter ? h('button', { className: 'qa-btn', onClick: resetFilters }, '清空筛选') : null,
        ),
        items.length === 0
          ? h(Empty, { text: '还没有接口', hint: '粘贴 OpenAPI 3 或 Postman Collection 导入，或手动登记后调试。', action: h(QaButton, { variant: 'primary', onClick: () => setShowImport(true) }, '导入接口') })
          : filtered.length === 0
            ? h(Empty, { text: '没有匹配的接口，试试调整搜索或筛选条件。' })
            : h(
                'table',
                { className: 'qa-table' },
                h(
                  'thead',
                  null,
                  h(
                    'tr',
                    null,
                    h('th', null, '接口名称'),
                    h('th', null, '方法 · 路径'),
                    h('th', null, '模块'),
                    h('th', null, '用例数'),
                    h('th', null, '更新时间'),
                    h('th', null, '操作'),
                  ),
                ),
                h(
                  'tbody',
                  null,
                  filtered.map((item) => {
                    const linked = casesByInterface.get(item.id) ?? []
                    const lastRun = lastRunByInterface.get(item.id)
                    return h(
                      'tr',
                      { key: item.id },
                      h(
                        'td',
                        { className: 'qa-col-name' },
                        h('div', { className: 'qa-api-name qa-ellipsis', title: item.name }, item.name),
                        h(
                          'div',
                          { className: 'qa-api-meta' },
                          h('span', { className: 'qa-hint' }, `来源：${item.source === 'openapi' ? 'OpenAPI' : '手工'}`),
                          lastRun ? h('span', { className: 'qa-hint' }, '最近 ', h(Badge, { status: lastRun.status })) : null,
                        ),
                      ),
                      h(
                        'td',
                        { className: 'qa-col-method' },
                        h('div', { className: 'qa-row', style: { alignItems: 'center', gap: 6, flexWrap: 'nowrap' } }, h('span', { className: `qa-method qa-method-${methodClass(item.method)}` }, item.method), h('span', { className: 'qa-mono', title: item.path }, item.path)),
                      ),
                      h('td', { className: 'qa-nowrap' }, item.module || '—'),
                      h('td', null, String(linked.length)),
                      h('td', { className: 'qa-mono' }, nowText(item.updatedAt)),
                      h(
                        'td',
                        null,
                        h(
                          'div',
                          { className: 'qa-row', style: { gap: 6 } },
                          h(QaButton, { size: 'sm', onClick: () => setDetailId(item.id) }, '详情'),
                          h(QaButton, { size: 'sm', onClick: () => setGenerateId(item.id) }, '生成用例'),
                          h(QaButton, { size: 'sm', disabled: runningId === item.id, onClick: () => { void runAll(item) } }, runningId === item.id ? '运行中…' : '运行全部用例'),
                        ),
                      ),
                    )
                  }),
                ),
              ),
        showImport
          ? h(
              QaModal,
              {
                title: '导入接口文档',
                description: `资料和任务说明将发送到当前工作区的测试模式对话。`,
                wide: true,
                onClose: () => setShowImport(false),
                footer: h(
                  'div',
                  { className: 'qa-row', style: { justifyContent: 'space-between', width: '100%' } },
                  importTab !== 'url' && uploadPath.trim().length > 0 && /\.(json|ya?ml)$/i.test(uploadPath.trim())
                    ? h(QaButton, { disabled: busy || uploading, onClick: () => { void doImport() } }, '直接解析 OpenAPI')
                    : h('span', null),
                  h(
                    'div',
                    { className: 'qa-row' },
                    h(QaButton, { onClick: () => setShowImport(false) }, '取消'),
                    h(QaButton, { variant: 'primary', disabled: busy || uploading, onClick: () => { void importViaAi() } }, busy ? '准备中…' : '解析并进入 AI 对话 →'),
                  ),
                ),
              },
              h(
                'div',
                { className: 'qa-stack', style: { gap: 14 } },
                h(
                  'div',
                  { className: 'qa-tabs', role: 'tablist' },
                  h('button', { type: 'button', role: 'tab', 'aria-selected': importTab !== 'url', className: `qa-tab${importTab !== 'url' ? ' qa-tab-active' : ''}`, onClick: () => { setImportTab('file'); setImportUrlError('') } }, '本地文件'),
                  h('button', { type: 'button', role: 'tab', 'aria-selected': importTab === 'url', className: `qa-tab${importTab === 'url' ? ' qa-tab-active' : ''}`, onClick: () => { setImportTab('url'); setImportFileError('') } }, '在线地址'),
                ),
                importTab === 'url'
                  ? h(
                      'div',
                      { className: 'qa-field' },
                      h('label', null, '在线文档地址'),
                      h('input', {
                        className: `qa-input${importUrlError ? ' qa-input-err' : ''}`,
                        value: importUrl,
                        onChange: (event: React.ChangeEvent<HTMLInputElement>) => { setImportUrl(event.target.value); if (importUrlError) setImportUrlError('') },
                        placeholder: 'https://example.com/openapi.json',
                        'aria-label': '在线接口文档地址',
                      }),
                      importUrlError
                        ? h('div', { className: 'qa-field-err' }, importUrlError)
                        : h('div', { className: 'qa-hint' }, '可以填写文档分享页、Swagger UI 或原始 JSON / YAML 地址。'),
                    )
                  : h(
                      'div',
                      { className: 'qa-stack', style: { gap: 10 } },
                      h(
                        'div',
                        { className: 'qa-field' },
                        h('label', null, '选择本地接口文档'),
                        h(
                          'div',
                          {
                            style: {
                              border: `1px dashed ${importFileError ? 'var(--dsw-alias-state-error-primary,#dc2626)' : 'var(--dsw-alias-border-l3,#d5d9e0)'}`,
                              borderRadius: 12,
                              padding: '14px 16px',
                              background: 'var(--dsw-alias-bg-layer-1,#fafafa)',
                              display: 'flex',
                              alignItems: 'center',
                              justifyContent: 'space-between',
                              gap: 12,
                              flexWrap: 'wrap',
                            },
                          },
                          h(
                            'div',
                            { style: { minWidth: 0 } },
                            h('div', { style: { fontSize: 13, fontWeight: 500, color: 'var(--dsw-alias-label-primary,#161616)' } }, fileName || '支持 JSON、YAML、Markdown、文本、Word、PDF'),
                            h(
                              'div',
                              { className: 'qa-hint' },
                              uploading
                                ? '正在保存到本机临时目录…'
                                : uploadSize !== null
                                  ? `已就绪（${(uploadSize / 1024).toFixed(1)} KB），仅向对话传递文件路径`
                                  : '选择文件后自动落盘并传入路径，或在下方直接填写本机路径',
                            ),
                          ),
                          h(
                            'label',
                            { className: 'qa-btn qa-btn-sm qa-file-btn', style: { margin: 0 } },
                            uploading ? '上传中…' : '选择文件',
                            h('input', {
                              type: 'file',
                              accept: '.json,.yaml,.yml,.md,.txt,.doc,.docx,.pdf',
                              style: { display: 'none' },
                              onChange: (event: React.ChangeEvent<HTMLInputElement>) => {
                                const f = event.target.files?.[0] ?? null
                                event.target.value = ''
                                void readFile(f)
                              },
                            }),
                          ),
                        ),
                      ),
                      h(
                        'div',
                        { className: 'qa-field' },
                        h('label', null, '本地文档路径'),
                        h('input', {
                          className: `qa-input qa-mono${importFileError ? ' qa-input-err' : ''}`,
                          value: uploadPath,
                          onChange: (event: React.ChangeEvent<HTMLInputElement>) => {
                            setUploadPath(event.target.value)
                            if (importFileError) setImportFileError('')
                          },
                          placeholder: '/path/to/openapi.yaml 或通过上方选择文件自动填充',
                          'aria-label': '本地接口文档路径',
                        }),
                        importFileError ? h('div', { className: 'qa-field-err' }, importFileError) : null,
                      ),
                    ),
                h(
                  'div',
                  { className: 'qa-field' },
                  h('label', null, '▾ 发给 AI 的任务说明'),
                  h('textarea', {
                    className: 'qa-input qa-textarea',
                    style: { minHeight: 148 },
                    value: importAiPrompt,
                    onChange: (event: React.ChangeEvent<HTMLTextAreaElement>) => setImportAiPrompt(event.target.value),
                  }),
                ),
              ),
            )
          : null,
      ),
      detailId ? h(InterfaceDrawer, { apiId: detailId, onClose: () => setDetailId(null), onChanged: () => list.reload() }) : null,
      batchProgress && !batchProgress.hidden
        ? h(
            QaModal,
            {
              title: `用例执行进度 · ${batchProgress.api.name}`,
              description: `${batchProgress.api.method} ${batchProgress.api.path} · 运行环境 ${batchProgress.envName}`,
              onClose: () => setBatchProgress((p) => (p ? { ...p, hidden: true } : null)),
              footer: h(
                'div',
                { className: 'qa-row', style: { justifyContent: 'flex-end' } },
                h(QaButton, { onClick: () => setBatchProgress((p) => (p ? { ...p, hidden: true } : null)) }, '后台运行'),
              ),
            },
            h(
              'div',
              { className: 'qa-stack', style: { gap: 12 } },
              h('div', { style: { fontSize: 13.5, fontWeight: 500 } }, `已完成 ${batchProgress.completed} / ${batchProgress.total} 条用例`),
              h(
                'div',
                { className: 'qa-progress', style: { height: 8 } },
                h('div', {
                  className: 'qa-progress-fill',
                  style: { width: `${Math.round((batchProgress.completed / Math.max(1, batchProgress.total)) * 100)}%`, height: '100%', borderRadius: 999, transition: 'width .2s ease' },
                }),
              ),
              h('div', { className: 'qa-hint' }, `正在执行用例：${batchProgress.currentTitle}`),
            ),
          )
        : null,
      batchResult
        ? (() => {
            const allItems = batchResult.items
            const passedItems = allItems.filter((r) => r.status === 'passed')
            const failedItems = allItems.filter((r) => r.status !== 'passed')
            const shownItems = batchFilter === 'passed' ? passedItems : batchFilter === 'failed' ? failedItems : allItems
            const allExpanded = shownItems.length > 0 && shownItems.every((r) => expandedCaseIds[r.id])
            return h(
              QaModal,
              {
                title: `运行结果 · ${batchResult.api.name}`,
                description: `${batchResult.api.method} ${batchResult.api.path} · 运行环境 ${batchResult.envName} · 已返回 ${allItems.length} 条用例结果`,
                wide: true,
                onClose: () => setBatchResult(null),
                footer: h(
                  'div',
                  { className: 'qa-row', style: { justifyContent: 'flex-end' } },
                  h(QaButton, { onClick: () => setBatchResult(null) }, '关闭'),
                ),
              },
              h(
                'div',
                { className: 'qa-stack', style: { gap: 12 } },
                h(
                  'div',
                  { className: 'qa-row', style: { justifyContent: 'space-between', alignItems: 'center' } },
                  h(
                    'div',
                    { className: 'qa-tabs', role: 'tablist' },
                    h('button', { type: 'button', role: 'tab', 'aria-selected': batchFilter === 'all', className: `qa-tab${batchFilter === 'all' ? ' qa-tab-active' : ''}`, onClick: () => setBatchFilter('all') }, `全部用例 ${allItems.length}`),
                    h('button', { type: 'button', role: 'tab', 'aria-selected': batchFilter === 'passed', className: `qa-tab${batchFilter === 'passed' ? ' qa-tab-active' : ''}`, onClick: () => setBatchFilter('passed') }, `通过 ${passedItems.length}`),
                    h('button', { type: 'button', role: 'tab', 'aria-selected': batchFilter === 'failed', className: `qa-tab${batchFilter === 'failed' ? ' qa-tab-active' : ''}`, onClick: () => setBatchFilter('failed') }, `失败 ${failedItems.length}`),
                  ),
                  h(
                    'button',
                    {
                      type: 'button',
                      className: 'qa-qs-step-link',
                      onClick: () => {
                        const next: Record<string, boolean> = {}
                        for (const r of shownItems) next[r.id] = !allExpanded
                        setExpandedCaseIds(next)
                      },
                    },
                    allExpanded ? '收起当前列表' : '展开当前列表',
                  ),
                ),
                shownItems.length === 0
                  ? h(Empty, { text: '该筛选条件下没有用例结果' })
                  : shownItems.map((res) => {
                      const isOpen = Boolean(expandedCaseIds[res.id])
                      return h(
                        'div',
                        {
                          key: res.id,
                          style: {
                            border: '.5px solid var(--dsw-alias-border-l2,#dedede)',
                            borderRadius: 12,
                            background: 'var(--dsw-alias-bg-layer-1,#fafafa)',
                            overflow: 'hidden',
                          },
                        },
                        h(
                          'button',
                          {
                            type: 'button',
                            onClick: () => setExpandedCaseIds((prev) => ({ ...prev, [res.id]: !prev[res.id] })),
                            style: {
                              width: '100%',
                              border: 0,
                              background: 'transparent',
                              padding: '12px 14px',
                              display: 'flex',
                              alignItems: 'center',
                              justifyContent: 'space-between',
                              gap: 10,
                              cursor: 'pointer',
                              textAlign: 'left',
                              font: 'inherit',
                            },
                          },
                          h(
                            'span',
                            { style: { fontWeight: 500, fontSize: 13.5, color: 'var(--dsw-alias-label-primary,#161616)' } },
                            `${isOpen ? '▾ ' : '▸ '}${res.title}`,
                          ),
                          h(Badge, { status: res.status }),
                        ),
                        isOpen
                          ? h(
                              'div',
                              { style: { padding: '0 14px 12px', display: 'flex', flexDirection: 'column', gap: 8, borderTop: '.5px solid var(--dsw-alias-border-l1,#eceef2)', paddingTop: 10 } },
                              h('div', { className: 'qa-hint', style: { fontSize: 12 } }, `${res.runId} · 开始时间 ${nowText(res.startedAt)} · 耗时 ${(res.ms / 1000).toFixed(2)} 秒`),
                              res.error ? h('div', { className: 'qa-field-err', style: { marginTop: 0 } }, res.error) : null,
                              res.steps.length > 0
                                ? h(
                                    'div',
                                    { style: { display: 'flex', flexDirection: 'column', gap: 6 } },
                                    res.steps.map((st, sIdx) =>
                                      h(
                                        'div',
                                        {
                                          key: sIdx,
                                          style: {
                                            display: 'flex',
                                            alignItems: 'center',
                                            justifyContent: 'space-between',
                                            gap: 10,
                                            padding: '8px 10px',
                                            borderRadius: 8,
                                            background: 'var(--dsw-alias-bg-base,#fff)',
                                            border: '.5px solid var(--dsw-alias-border-l1,#e9e9e9)',
                                            fontSize: 12.5,
                                          },
                                        },
                                        h(
                                          'div',
                                          { style: { display: 'flex', alignItems: 'center', gap: 8, minWidth: 0 } },
                                          h('span', { className: 'qa-mono' }, `#${sIdx + 1}`),
                                          st.method ? h('span', { className: `qa-method qa-method-${st.method.toLowerCase()}` }, st.method) : null,
                                          h('span', { style: { fontWeight: 500 } }, st.name),
                                          st.statusCode !== null && st.statusCode !== undefined ? h('span', { className: 'qa-mono' }, String(st.statusCode)) : null,
                                        ),
                                        h('span', { className: 'qa-hint', style: { flex: '0 0 auto' } }, `${(st.ms / 1000).toFixed(2)} 秒`),
                                      ),
                                    ),
                                  )
                                : null,
                            )
                          : null,
                      )
                    }),
              ),
            )
          })()
        : null,
      generateId
        ? h(GenerateCasesDrawer, {
            target: 'interface',
            targetId: generateId,
            targetName: filtered.find((entry) => entry.id === generateId)?.name ?? generateId,
            onClose: () => {
              setGenerateId(null)
              list.reload()
            },
          })
        : null,
    )
  }

  /** 接口行内调试：选择环境执行一次，结果内联展示（与详情抽屉的调试区一致）。 */
  function InterfaceInlineDebug(props: { apiId: string }): JSX.Element {
    const envs = useLoad<{ items: EnvItem[] }>(() => call('/qa/api/environments'), [])
    const [environmentId, setEnvironmentId] = useState('')
    const [running, setRunning] = useState(false)
    const [error, setError] = useState<string | null>(null)
    const [result, setResult] = useState<RunRecord | null>(null)
    const execute = async (): Promise<void> => {
      setRunning(true)
      setError(null)
      try {
        const data = await call('/qa/api/execute', { method: 'POST', body: JSON.stringify({ interfaceId: props.apiId, environmentId: environmentId || null }) })
        setResult(data.run as RunRecord)
      } catch (err) {
        setError(err instanceof Error ? err.message : String(err))
      } finally {
        setRunning(false)
      }
    }
    return h(
      'div',
      { className: 'qa-inline-debug' },
      h(ErrorBanner, { error: envs.error ?? error }),
      h(
        'div',
        { className: 'qa-row', style: { alignItems: 'flex-end' } },
        h(
          Field,
          { label: '调试环境' },
          h(
            QaSelect,
            { className: 'qa-select', value: environmentId, onChange: (event: React.ChangeEvent<HTMLSelectElement>) => setEnvironmentId(event.target.value), 'aria-label': '调试环境' },
            h('option', { value: '' }, '不使用环境'),
            (envs.data?.items ?? []).map((env) => h('option', { key: env.id, value: env.id }, `${env.id} ${env.name}`)),
          ),
        ),
        h('button', { type: 'button', className: 'qa-btn qa-btn-primary', disabled: running, onClick: () => { void execute() } }, running ? '执行中…' : '执行'),
      ),
      h('div', { className: 'qa-hint' }, '接口 path 拼到环境 baseUrl 后，变量以 {{name}} 替换；执行结果写入运行记录。'),
      result
        ? h(
            'div',
            { className: 'qa-exec-box' },
            h(
              'div',
              { className: 'qa-row', style: { alignItems: 'center', gap: 8 } },
              h('span', { className: 'qa-mono' }, `${result.request.method} ${result.request.url}`),
              h('span', { className: 'qa-mono' }, `${result.response?.status ?? '—'} · ${result.response?.ms ?? 0}ms`),
              h(Badge, { status: result.status }),
            ),
            result.error ? h('div', { className: 'qa-error' }, result.error) : null,
            h(AssertionsTable, { items: result.assertions ?? [] }),
            h('pre', { className: 'qa-code' }, result.response?.bodyPreview ? result.response.bodyPreview.slice(0, 4000) : '（空响应体）'),
          )
        : null,
    )
  }

  /** 接口详情抽屉：只读信息 + 草稿确认 + 调试执行。 */
  function InterfaceDrawer(props: { apiId: string; onClose: () => void; onChanged: () => void }): JSX.Element {
    const detail = useLoad<{ item: ApiItem }>(() => call(`/qa/api/interfaces/${props.apiId}`), [props.apiId])
    const envs = useLoad<{ items: EnvItem[] }>(() => call('/qa/api/environments'), [])
    const [environmentId, setEnvironmentId] = useState('')
    const [running, setRunning] = useState(false)
    const [confirming, setConfirming] = useState(false)
    const [actionError, setActionError] = useState<string | null>(null)
    const [execResult, setExecResult] = useState<RunRecord | null>(null)
    const [dataRowsText, setDataRowsText] = useState('')
    const [dataBusy, setDataBusy] = useState(false)
    const [dataResult, setDataResult] = useState<{
      summary: { total: number; passed: number; failed: number }
      rows: Array<{ index: number; name: string; runId: string; status: string; statusCode: number | null; ms: number; error: string | null }>
    } | null>(null)
    const [tab, setTab] = useState<'doc' | 'debug' | 'cases'>('doc')
    const cases = useLoad<{ items: Array<{ id: string; title: string; priority: string; status: string; updatedAt: string; interfaceId?: string | null }> }>(() => call('/qa/api/cases'), [props.apiId])
    const linkedCases = (cases.data?.items ?? []).filter((entry) => entry.interfaceId === props.apiId)
    /** 调试请求覆盖项：请求头 / 请求体 / 变量以文本编辑，执行时覆盖接口定义。 */
    const [headersText, setHeadersText] = useState('{}')
    const [bodyText, setBodyText] = useState('')
    const [variablesText, setVariablesText] = useState('{}')
    const [requestError, setRequestError] = useState<string | null>(null)
    useEffect(() => {
      const current = detail.data?.item
      if (!current) return
      setHeadersText(JSON.stringify(current.headers ?? {}, null, 2))
      const bodyParams = (current.params ?? []).filter((param) => param.in === 'body')
      setBodyText(bodyParams.length > 0 ? JSON.stringify(Object.fromEntries(bodyParams.map((param) => [param.name, ''])), null, 2) : '')
      setVariablesText('{}')
      setRequestError(null)
    }, [detail.data?.item?.id])

    const executeDataDriven = async (): Promise<void> => {
      setDataBusy(true)
      setActionError(null)
      setDataResult(null)
      try {
        const parsed = JSON.parse(dataRowsText) as unknown
        if (!Array.isArray(parsed)) throw new Error('数据行必须是 JSON 数组，例如 [{"username":"demo"}]')
        const dataRows = parsed.map((row, index) => {
          if (!row || typeof row !== 'object' || Array.isArray(row)) throw new Error(`第 ${index + 1} 行不是对象`)
          const variables: Record<string, string> = {}
          for (const [key, value] of Object.entries(row as Record<string, unknown>)) {
            if (typeof value !== 'string') throw new Error(`第 ${index + 1} 行的变量 ${key} 必须是字符串`)
            variables[key] = value
          }
          return { variables }
        })
        if (dataRows.length === 0) throw new Error('至少需要一行数据')
        const data = await call('/qa/api/execute/data-driven', {
          method: 'POST',
          body: JSON.stringify({ interfaceId: props.apiId, environmentId, dataRows }),
        })
        setDataResult(data as typeof dataResult)
        props.onChanged()
      } catch (err) {
        setActionError(err instanceof Error ? err.message : String(err))
      } finally {
        setDataBusy(false)
      }
    }

    const item = detail.data?.item
    const isDraft = item?.status === 'draft'

    const confirmItem = async (): Promise<void> => {
      setConfirming(true)
      setActionError(null)
      try {
        await call(`/qa/api/interfaces/${props.apiId}`, { method: 'PATCH', body: JSON.stringify({ status: 'confirmed' }) })
        detail.reload()
        props.onChanged()
      } catch (err) {
        setActionError(err instanceof Error ? err.message : String(err))
      } finally {
        setConfirming(false)
      }
    }

    /** 把调试覆盖项解析成对象；空文本视为不覆盖。 */
    const parseOverrideObject = (text: string, label: string): Record<string, string> | undefined => {
      const trimmed = text.trim()
      if (!trimmed) return undefined
      let parsed: unknown
      try {
        parsed = JSON.parse(trimmed)
      } catch {
        throw new Error(`${label}不是合法 JSON：${trimmed.slice(0, 80)}`)
      }
      if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) throw new Error(`${label}必须是 JSON 对象`)
      const result: Record<string, string> = {}
      for (const [key, value] of Object.entries(parsed as Record<string, unknown>)) {
        if (typeof value !== 'string') throw new Error(`${label}的 ${key} 必须是字符串`)
        result[key] = value
      }
      return result
    }
    const execute = async (): Promise<void> => {
      setRunning(true)
      setActionError(null)
      setRequestError(null)
      try {
        const headers = parseOverrideObject(headersText, '请求头')
        const variables = parseOverrideObject(variablesText, '变量')
        const data = await call('/qa/api/execute', {
          method: 'POST',
          body: JSON.stringify({
            interfaceId: props.apiId,
            environmentId: environmentId || null,
            headers,
            variables,
            body: bodyText.trim() ? bodyText.trim() : null,
          }),
        })
        setExecResult(data.run as RunRecord)
      } catch (err) {
        setRequestError(err instanceof Error ? err.message : String(err))
      } finally {
        setRunning(false)
      }
    }

    const confirmButton = isDraft
      ? h('button', { className: 'qa-btn qa-btn-primary', disabled: confirming, onClick: confirmItem }, confirming ? '确认中…' : '确认')
      : null
    const assertions = item?.assertions ?? []
    const extracts = item?.extracts ?? []

    return h(
      Drawer,
      {
        title: item ? `${item.id} 接口详情` : '接口详情',
        subtitle: item ? `${item.method} ${item.path}` : props.apiId,
        headerExtra: h(React.Fragment, null, item ? h(Badge, { status: item.status }) : null, confirmButton),
        onClose: props.onClose,
      },
      h(ErrorBanner, { error: detail.error ?? actionError }),
      item
        ? h(
            React.Fragment,
            null,
            h(
              'div',
              { className: 'qa-tabs', role: 'tablist', 'aria-label': '接口详情视图' },
              h('button', { type: 'button', role: 'tab', 'aria-selected': tab === 'doc', className: `qa-seg-item${tab === 'doc' ? ' qa-seg-item-active' : ''}`, onClick: () => setTab('doc') }, '文档'),
              h('button', { type: 'button', role: 'tab', 'aria-selected': tab === 'debug', className: `qa-seg-item${tab === 'debug' ? ' qa-seg-item-active' : ''}`, onClick: () => setTab('debug') }, '调试'),
              h('button', { type: 'button', role: 'tab', 'aria-selected': tab === 'cases', className: `qa-seg-item${tab === 'cases' ? ' qa-seg-item-active' : ''}`, onClick: () => setTab('cases') }, `用例（${linkedCases.length}）`),
            ),
            h(
              'div',
              { style: { display: tab === 'doc' ? undefined : 'none' } },
              h(
                DrawerSection,
                { title: '基本信息' },
              h(
                'dl',
                { className: 'qa-kv' },
                h(Kv, { label: '编号' }, h('span', { className: 'qa-mono' }, item.id)),
                h(Kv, { label: '名称' }, item.name),
                h(Kv, { label: '方法 / 路径' }, h('span', { className: 'qa-mono' }, `${item.method} ${item.path}`)),
                h(Kv, { label: '模块' }, item.module || '—'),
                h(Kv, { label: '来源' }, item.source ? (SOURCE_LABEL[item.source] ?? item.source) : '—'),
                h(Kv, { label: '状态' }, h(Badge, { status: item.status })),
                h(Kv, { label: '说明' }, item.summary || '—'),
                h(Kv, { label: '更新时间' }, nowText(item.updatedAt)),
              ),
            ),
            h(
              DrawerSection,
              { title: '请求定义' },
              h('div', { className: 'qa-hint' }, '请求头'),
              h('pre', { className: 'qa-code' }, JSON.stringify(item.headers ?? {}, null, 2)),
              h('div', { className: 'qa-hint' }, `断言（${assertions.length}）`),
              assertions.length > 0
                ? h(
                    'div',
                    null,
                    assertions.map((assertion, index) =>
                      h(
                        'div',
                        { key: index, className: 'qa-assert-row' },
                        h('span', { className: 'qa-mono' }, assertion.type),
                        assertion.path ? h('span', { className: 'qa-mono' }, assertion.path) : null,
                        assertion.expected !== undefined ? h('span', { className: 'qa-hint' }, `expected ${jsonText(assertion.expected)}`) : null,
                        assertion.message ? h('span', { className: 'qa-hint' }, assertion.message) : null,
                      ),
                    ),
                  )
                : h('div', { className: 'qa-hint' }, '该接口暂无断言。'),
              h('div', { className: 'qa-hint' }, `变量提取（${extracts.length}）`),
              extracts.length > 0
                ? h(
                    'div',
                    null,
                    extracts.map((rule, index) => h('div', { key: index, className: 'qa-assert-row' }, h('span', { className: 'qa-mono' }, `${rule.name} ← ${rule.from} ${rule.expr}`))),
                  )
                : h('div', { className: 'qa-hint' }, '暂未配置变量提取。'),
              ),
            ),
            h(
              'div',
              { style: { display: tab === 'doc' ? undefined : 'none' } },
              h(
                DrawerSection,
                { title: '响应说明' },
                h('div', { className: 'qa-hint' }, '接口响应示例与异常码来自 OpenAPI 文档的 responses 定义；执行后的真实响应请切到「调试」查看，异常码可对照运行记录。'),
                h('div', { className: 'qa-hint' }, `当前配置：断言 ${assertions.length} 条，变量提取 ${extracts.length} 条。`),
                h('div', { className: 'qa-hint' }, '需要补充断言或提取规则时，先确认接口为已确认状态，再在执行链路中查看断言结果。'),
              ),
            ),
            h(
              'div',
              { style: { display: tab === 'debug' ? undefined : 'none' } },
              h(
                DrawerSection,
                { title: '调试' },
              h(
                'div',
                { className: 'qa-row', style: { alignItems: 'flex-end' } },
                h(
                  Field,
                  { label: '环境' },
                  h(
                    QaSelect,
                    { className: 'qa-select', value: environmentId, onChange: (event: React.ChangeEvent<HTMLSelectElement>) => setEnvironmentId(event.target.value), 'aria-label': '调试环境' },
                    h('option', { value: '' }, '不使用环境'),
                    (envs.data?.items ?? []).map((env) => h('option', { key: env.id, value: env.id }, `${env.id} ${env.name}`)),
                  ),
                ),
                h('button', { className: 'qa-btn qa-btn-primary', disabled: running, onClick: execute }, running ? '执行中…' : '执行'),
              ),
              h('div', { className: 'qa-hint' }, '接口 path 拼到环境 baseUrl 后，变量以 {{name}} 替换；路径参数 {name} 可用同名变量填充；执行结果写入运行记录。'),
              h(
                Field,
                { label: '请求头（JSON，覆盖接口定义）' },
                h('textarea', {
                  value: headersText,
                  rows: 3,
                  onChange: (event: React.ChangeEvent<HTMLTextAreaElement>) => setHeadersText(event.target.value),
                  placeholder: '{"token":"demo"}',
                }),
              ),
              h(
                Field,
                { label: '请求体（JSON / 文本，可空）' },
                h('textarea', {
                  value: bodyText,
                  rows: 4,
                  onChange: (event: React.ChangeEvent<HTMLTextAreaElement>) => setBodyText(event.target.value),
                  placeholder: '{"product_id":"P-1001","quantity":1}',
                }),
              ),
              h(
                Field,
                { label: '变量（JSON，可选）' },
                h('textarea', {
                  value: variablesText,
                  rows: 2,
                  onChange: (event: React.ChangeEvent<HTMLTextAreaElement>) => setVariablesText(event.target.value),
                  placeholder: '{"username":"demo"}',
                }),
              ),
              requestError ? h('div', { className: 'qa-error' }, requestError) : null,
              h('div', { className: 'qa-hint' }, '请求体按原始文本发送（JSON 建议格式化）；请求头 / 变量为空时沿用接口定义与环境变量。'),
              h('div', { className: 'qa-hint' }, '数据驱动：每行对象的键名作为 {{变量}} 值，逐行执行同一接口，每行各记一条运行记录。'),
              h(
                Field,
                { label: '数据行（JSON 数组，可导入 CSV）' },
                h(
                  'div',
                  { className: 'qa-row', style: { justifyContent: 'space-between', alignItems: 'center' } },
                  h('span', { className: 'qa-hint' }, 'CSV 第一行是表头，每行生成一组 {{变量}}；导入后可继续手工编辑 JSON。'),
                  h(CsvImportButton, {
                    disabled: dataBusy,
                    onRows: (rows: Array<Record<string, string>>) => setDataRowsText(JSON.stringify(rows, null, 2)),
                    onError: setActionError,
                  }),
                ),
                h('textarea', {
                  value: dataRowsText,
                  onChange: (event: React.ChangeEvent<HTMLTextAreaElement>) => setDataRowsText(event.target.value),
                  placeholder: '[{"username":"demo","password":"demo123"},{"username":"bad","password":"x"}]',
                }),
              ),
              h(
                'button',
                { type: 'button', className: 'qa-btn', disabled: dataBusy || environmentId === '', onClick: () => { void executeDataDriven() } },
                dataBusy ? '执行中…' : '数据驱动执行',
              ),
              dataResult
                ? h(
                    'div',
                    { className: 'qa-exec-box' },
                    h('div', { className: 'qa-hint' }, `共 ${dataResult.summary.total} 行，通过 ${dataResult.summary.passed}，失败 ${dataResult.summary.failed}`),
                    h(
                      'table',
                      { className: 'qa-table' },
                      h('thead', null, h('tr', null, h('th', null, '行'), h('th', null, '数据'), h('th', null, '状态'), h('th', null, '状态码'), h('th', null, '耗时'), h('th', null, '运行'))),
                      h(
                        'tbody',
                        null,
                        dataResult.rows.map((row) =>
                          h(
                            'tr',
                            { key: row.runId },
                            h('td', null, String(row.index)),
                            h('td', null, row.name),
                            h('td', null, h(Badge, { status: row.status })),
                            h('td', { className: 'qa-mono' }, row.statusCode === null ? '—' : String(row.statusCode)),
                            h('td', { className: 'qa-mono' }, `${row.ms}ms`),
                            h('td', { className: 'qa-mono' }, row.runId),
                          ),
                        ),
                      ),
                    ),
                  )
                : null,
              execResult
                ? h(
                    'div',
                    { className: 'qa-exec-box' },
                    h(
                      'div',
                      { className: 'qa-row', style: { alignItems: 'center', gap: 8 } },
                      h('span', { className: 'qa-mono' }, `${execResult.request.method} ${execResult.request.url}`),
                      h('span', { className: 'qa-mono' }, `${execResult.response?.status ?? '—'} · ${execResult.response?.ms ?? 0}ms`),
                      h(Badge, { status: execResult.status }),
                    ),
                    execResult.error ? h('div', { className: 'qa-error' }, execResult.error) : null,
                    h(AssertionsTable, { items: execResult.assertions ?? [] }),
                    h(
                      'div',
                      { className: 'qa-hint' },
                      `提取变量：${Object.keys(execResult.extracted ?? {}).length > 0 ? Object.entries(execResult.extracted ?? {}).map(([key, value]) => `${key}=${value}`).join('，') : '无'}`,
                    ),
                    h('pre', { className: 'qa-code' }, execResult.response?.bodyPreview ? execResult.response.bodyPreview.slice(0, 4000) : '（空响应体）'),
                  )
                : h('div', { className: 'qa-hint' }, '选择环境后点击「执行」，结果会内联显示在这里。'),
              ),
            ),
            h(
              'div',
              { style: { display: tab === 'cases' ? undefined : 'none' } },
              h(
                DrawerSection,
                { title: `关联用例（${linkedCases.length}）` },
                linkedCases.length === 0
                  ? h(Empty, { text: '还没有关联用例，回接口列表点「生成用例」，或在「测试用例」页手工新建后关联本接口。' })
                  : h(
                      'table',
                      { className: 'qa-table' },
                      h('thead', null, h('tr', null, h('th', null, '用例编号'), h('th', null, '标题'), h('th', null, '优先级'), h('th', null, '状态'))),
                      h(
                        'tbody',
                        null,
                        linkedCases.map((entry) =>
                          h(
                            'tr',
                            { key: entry.id },
                            h('td', { className: 'qa-mono' }, entry.id),
                            h('td', null, entry.title),
                            h('td', { className: 'qa-mono' }, entry.priority),
                            h('td', null, h(Badge, { status: entry.status })),
                          ),
                        ),
                      ),
                    ),
              ),
            ),
          )
        : h(Empty, { text: detail.loading ? '加载中…' : '加载不到接口详情。' }),
    )
  }

  /** 「生成用例」弹窗（复刻视频布局）：AI 自动分析测试范围 + 预执行环境 + 可选项目数据库。 */
  function GenerateCasesDrawer(props: { target: 'interface' | 'scenario'; targetId: string; targetName: string; onClose: () => void }): JSX.Element {
    const [envId, setEnvId] = useState('')
    const [dbId, setDbId] = useState('')
    const [aiBusy, setAiBusy] = useState(false)
    const [aiError, setAiError] = useState<string | null>(null)
    const envs = useLoad<{ items: EnvItem[] }>(() => call('/qa/api/environments'), [])
    const dbs = useLoad<{ items: DbConnectionItem[] }>(() => call('/qa/api/db/connections'), [])
    const envItems = envs.data?.items ?? []
    const dbItems = dbs.data?.items ?? []

    const launchAiSession = async (): Promise<void> => {
      setAiBusy(true)
      setAiError(null)
      try {
        const baseTask =
          props.target === 'interface'
            ? await buildInterfaceAiTask(props.targetId, props.targetName)
            : await buildScenarioAiTask(props.targetId, props.targetName)
        const selectedEnv = envItems.find((e) => e.id === envId) ?? null
        const selectedDb = dbItems.find((d) => d.id === dbId) ?? null
        const extraCtx = [
          selectedEnv ? `- 预执行环境：${selectedEnv.id} ${selectedEnv.name}（${selectedEnv.baseUrl}）` : '- 预执行环境：未指定（仅生成用例草稿，不发起接口请求）',
          selectedDb ? `- 项目数据库：${selectedDb.id} ${selectedDb.name}（可结合表结构补充数据库断言）` : '- 项目数据库：仅接口测试',
        ].join('\n')
        await startTestModeAiTask({
          ...baseTask,
          context: `${baseTask.context}\n${extraCtx}`,
        })
        props.onClose()
      } catch (err) {
        setAiError(err instanceof Error ? err.message : String(err))
      } finally {
        setAiBusy(false)
      }
    }

    return h(
      QaModal,
      {
        title: '生成用例',
        description: `${props.targetId} · ${props.targetName}`,
        wide: true,
        onClose: props.onClose,
        footer: h(
          'div',
          { className: 'qa-row', style: { justifyContent: 'flex-end' } },
          h(QaButton, { onClick: props.onClose }, '暂不生成'),
          h(QaButton, { variant: 'primary', disabled: aiBusy, onClick: () => { void launchAiSession() } }, aiBusy ? '正在进入对话…' : '开始 AI 生成'),
        ),
      },
      h(
        'div',
        { className: 'qa-stack', style: { gap: 14 } },
        h(ErrorBanner, { error: aiError }),
        h(
          'div',
          { style: { fontSize: 12.5, color: 'var(--dsw-alias-label-secondary,#70696b)', paddingBottom: 8, borderBottom: '.5px solid var(--dsw-alias-border-l1,#e9e9e9)' } },
          '接口分析 → 自动整理测试范围 → 用例生成 → 预执行验证',
        ),
        h(
          'div',
          { style: { display: 'flex', flexDirection: 'column', gap: 6 } },
          h('strong', { style: { fontSize: 13.5, color: 'var(--dsw-alias-label-primary,#161616)' } }, 'AI 自动分析测试范围'),
          h(
            'div',
            { className: 'qa-hint', style: { margin: 0 } },
            'AI 核对接口文档与已有覆盖，生成正常 / 边界 / 异常 / 安全用例草稿并支持按所选环境预执行；已排除场景继续跳过，不阻塞主链路。',
          ),
        ),
        h(
          'div',
          { className: 'qa-field' },
          h('label', null, '预执行环境'),
          h(
            QaSelect,
            { value: envId, onChange: (event: React.ChangeEvent<HTMLSelectElement>) => setEnvId(event.target.value), 'aria-label': '预执行环境' },
            h('option', { value: '' }, envItems.length > 0 ? '未选择环境（仅生成草稿）' : '未配置环境'),
            envItems.map((item) => h('option', { key: item.id, value: item.id }, `${item.name}（${item.baseUrl}）`)),
          ),
        ),
        h(
          'div',
          { className: 'qa-field' },
          h('label', null, '项目数据库（可选）'),
          h(
            QaSelect,
            { value: dbId, onChange: (event: React.ChangeEvent<HTMLSelectElement>) => setDbId(event.target.value), 'aria-label': '项目数据库' },
            h('option', { value: '' }, '仅接口测试'),
            dbItems.map((item) => h('option', { key: item.id, value: item.id }, `${item.name}（${item.kind ?? 'sqlite'}）`)),
          ),
        ),
        h(
          'div',
          { className: 'qa-row', style: { justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 8 } },
          h('span', { className: 'qa-hint', style: { flex: '1 1 260px' } }, '可先完成分析和用例生成；未配置或无法读取环境时，不执行接口请求，也不切换到其他环境。'),
          h(
            QaButton,
            {
              size: 'sm',
              onClick: () => {
                props.onClose()
                navigateWorkbench('api', 'environments')
              },
            },
            '配置测试环境',
          ),
        ),
      ),
    )
  }

  interface EnvVarDraft {
    key: string
    value: string
    secret: boolean
    masked?: string
  }

  /** 测试环境（复刻视频布局）：环境列表 + 结构化详情编辑器（base_url / 变量表 / 密钥凭据 / JSON 预览）。 */
  function EnvironmentsTab(): JSX.Element {
    const list = useLoad<{ items: EnvItem[] }>(() => call('/qa/api/environments'), [])
    const [selectedId, setSelectedId] = useState<string | null>(null)
    const [editingName, setEditingName] = useState(false)
    const [draftName, setDraftName] = useState('')
    const [draftBaseUrl, setDraftBaseUrl] = useState('')
    const [draftVars, setDraftVars] = useState<EnvVarDraft[]>([])
    const [varSearch, setVarSearch] = useState('')
    const [showJson, setShowJson] = useState(false)
    const [dirty, setDirty] = useState(false)
    const [detailErrors, setDetailErrors] = useState<Record<string, string>>({})

    const [createOpen, setCreateOpen] = useState(false)
    const [newName, setNewName] = useState('')
    const [newBaseUrl, setNewBaseUrl] = useState('')
    const [createErrors, setCreateErrors] = useState<Record<string, string>>({})

    const [busy, setBusy] = useState(false)
    const [error, setError] = useState<string | null>(null)
    const [notice, setNotice] = useState<string | null>(null)

    const items = list.data?.items ?? []
    const activeEnv = selectedId ? items.find((item) => item.id === selectedId) ?? null : null

    const loadIntoDraft = (env: EnvItem): void => {
      setDraftName(env.name)
      setDraftBaseUrl(env.baseUrl)
      setDraftVars(
        env.variables.map((v) => ({
          key: v.key,
          value: v.secret ? '' : v.value,
          secret: Boolean(v.secret),
          masked: v.masked ?? undefined,
        })),
      )
      setEditingName(false)
      setDirty(false)
      setDetailErrors({})
      setError(null)
    }

    const openEnvDetail = (env: EnvItem): void => {
      setSelectedId(env.id)
      loadIntoDraft(env)
      setNotice(null)
    }

    const createEnv = async (): Promise<void> => {
      const errs: Record<string, string> = {}
      if (!newName.trim()) errs.name = '请填写环境名称（例如：线上测试环境）'
      if (!newBaseUrl.trim()) errs.baseUrl = '请填写请求基础地址 base_url'
      setCreateErrors(errs)
      if (Object.keys(errs).length > 0) return
      setBusy(true)
      setError(null)
      try {
        const data = await call('/qa/api/environments', {
          method: 'POST',
          body: JSON.stringify({ name: newName.trim(), baseUrl: newBaseUrl.trim(), variables: [] }),
        })
        setCreateOpen(false)
        setNewName('')
        setNewBaseUrl('')
        setCreateErrors({})
        setNotice('测试环境已创建')
        list.reload()
        if (data?.item) openEnvDetail(data.item as EnvItem)
      } catch (err) {
        setError(err instanceof Error ? err.message : String(err))
      } finally {
        setBusy(false)
      }
    }

    const saveDetail = async (): Promise<void> => {
      if (!activeEnv) return
      const errs: Record<string, string> = {}
      if (!draftName.trim()) errs.name = '环境名称不能为空'
      if (!draftBaseUrl.trim()) errs.baseUrl = '请填写请求基础地址 base_url'
      for (let i = 0; i < draftVars.length; i += 1) {
        const v = draftVars[i]
        if (!v.key.trim()) errs[`var_${i}`] = '变量名不能为空'
        else if (v.secret && !v.value && !v.masked) errs[`val_${i}`] = '新建密钥变量需要填写值'
      }
      setDetailErrors(errs)
      if (Object.keys(errs).length > 0) return
      setBusy(true)
      setError(null)
      setNotice(null)
      try {
        const payloadVars = draftVars.map((v) => ({ key: v.key.trim(), value: v.value, secret: v.secret }))
        const data = await call(`/qa/api/environments/${encodeURIComponent(activeEnv.id)}`, {
          method: 'PATCH',
          body: JSON.stringify({ name: draftName.trim(), baseUrl: draftBaseUrl.trim(), variables: payloadVars }),
        })
        if (data?.item) loadIntoDraft(data.item as EnvItem)
        setNotice('环境配置已保存')
        list.reload()
      } catch (err) {
        setError(err instanceof Error ? err.message : String(err))
      } finally {
        setBusy(false)
      }
    }

    const cloneEnv = async (): Promise<void> => {
      if (!activeEnv) return
      setBusy(true)
      setError(null)
      try {
        const nonSecretVars = activeEnv.variables.filter((v) => !v.secret).map((v) => ({ key: v.key, value: v.value, secret: false }))
        const data = await call('/qa/api/environments', {
          method: 'POST',
          body: JSON.stringify({ name: `${activeEnv.name} 副本`, baseUrl: activeEnv.baseUrl, variables: nonSecretVars }),
        })
        setNotice(`已复制环境（密钥变量需单独配置）`)
        list.reload()
        if (data?.item) openEnvDetail(data.item as EnvItem)
      } catch (err) {
        setError(err instanceof Error ? err.message : String(err))
      } finally {
        setBusy(false)
      }
    }

    const deleteEnv = async (env: EnvItem): Promise<void> => {
      const ok = await qaConfirm(`确定删除测试环境「${env.name}」吗？关联的密钥凭据将一并清理。`, { title: '删除测试环境' })
      if (!ok) return
      setBusy(true)
      setError(null)
      try {
        await call(`/qa/api/environments/${encodeURIComponent(env.id)}`, { method: 'DELETE' })
        if (selectedId === env.id) setSelectedId(null)
        setNotice(`已删除环境「${env.name}」`)
        list.reload()
      } catch (err) {
        setError(err instanceof Error ? err.message : String(err))
      } finally {
        setBusy(false)
      }
    }

    if (activeEnv) {
      const keyword = varSearch.trim().toLowerCase()
      const shownVars = draftVars
        .map((v, idx) => ({ v, idx }))
        .filter(({ v }) => !keyword || v.key.toLowerCase().includes(keyword))

      return h(
        'div',
        { className: 'qa-stack', style: { gap: 16 } },
        h(ErrorBanner, { error: list.error ?? error }),
        notice ? h('div', { className: 'qa-success' }, notice) : null,
        h(
          'div',
          null,
          h(
            QaButton,
            {
              size: 'sm',
              onClick: () => {
                setSelectedId(null)
                setDirty(false)
              },
            },
            '← 环境列表',
          ),
        ),
        h(
          'div',
          { className: 'qa-panel', style: { padding: '20px 22px', display: 'flex', flexDirection: 'column', gap: 18 } },
          h(
            'div',
            { className: 'qa-row', style: { justifyContent: 'space-between', alignItems: 'flex-start', flexWrap: 'wrap', gap: 12 } },
            h(
              'div',
              { style: { display: 'flex', flexDirection: 'column', gap: 4 } },
              editingName
                ? h(
                    'div',
                    { className: 'qa-row', style: { alignItems: 'center' } },
                    h('input', {
                      className: `qa-input${detailErrors.name ? ' qa-input-err' : ''}`,
                      value: draftName,
                      onChange: (e: React.ChangeEvent<HTMLInputElement>) => { setDraftName(e.target.value); setDirty(true); setDetailErrors((p) => ({ ...p, name: '' })) },
                      style: { width: 240 },
                    }),
                    h(QaButton, { size: 'sm', onClick: () => setEditingName(false) }, '完成'),
                  )
                : h(
                    'div',
                    { className: 'qa-row', style: { alignItems: 'center', gap: 10 } },
                    h('h2', { style: { margin: 0, fontSize: 18, fontWeight: 600 } }, draftName),
                    h(QaButton, { size: 'sm', onClick: () => setEditingName(true) }, '编辑名称'),
                  ),
              detailErrors.name ? h('div', { className: 'qa-field-err' }, detailErrors.name) : null,
              h('div', { className: 'qa-hint' }, `引用标识 ${activeEnv.id} · 更新于 ${nowText(activeEnv.updatedAt)}`),
            ),
            h(
              'div',
              { className: 'qa-row' },
              h(QaButton, { size: 'sm', onClick: () => { list.reload(); loadIntoDraft(activeEnv) } }, '重新读取'),
              h(QaButton, { size: 'sm', disabled: busy, onClick: () => { void cloneEnv() } }, '复制环境'),
              h(QaButton, { size: 'sm', variant: 'danger', disabled: busy, onClick: () => { void deleteEnv(activeEnv) } }, '删除环境'),
            ),
          ),
          h(
            'div',
            { style: { display: 'flex', flexDirection: 'column', gap: 8, paddingTop: 4, borderTop: '.5px solid var(--dsw-alias-border-l1,#eceef2)' } },
            h('strong', { style: { fontSize: 13.5 } }, '连接设置'),
            h(
              'div',
              { className: 'qa-field' },
              h('label', null, '请求基础地址 base_url'),
              h('input', {
                className: `qa-input${detailErrors.baseUrl ? ' qa-input-err' : ''}`,
                value: draftBaseUrl,
                onChange: (e: React.ChangeEvent<HTMLInputElement>) => { setDraftBaseUrl(e.target.value); setDirty(true); setDetailErrors((p) => ({ ...p, baseUrl: '' })) },
                placeholder: '例如 http://127.0.0.1:4173 或 https://api.example.com',
              }),
              detailErrors.baseUrl ? h('div', { className: 'qa-field-err' }, detailErrors.baseUrl) : null,
            ),
          ),
          h(
            'div',
            { style: { display: 'flex', flexDirection: 'column', gap: 10, paddingTop: 4, borderTop: '.5px solid var(--dsw-alias-border-l1,#eceef2)' } },
            h(
              'div',
              { className: 'qa-row', style: { justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 8 } },
              h('strong', { style: { fontSize: 13.5 } }, `环境变量 ${draftVars.length}`),
              h(
                'div',
                { className: 'qa-row', style: { alignItems: 'center' } },
                h('input', {
                  className: 'qa-input',
                  placeholder: '搜索变量名',
                  value: varSearch,
                  onChange: (e: React.ChangeEvent<HTMLInputElement>) => setVarSearch(e.target.value),
                  style: { width: 200 },
                }),
                h(
                  QaButton,
                  {
                    size: 'sm',
                    onClick: () => {
                      setDraftVars((prev) => [...prev, { key: '', value: '', secret: false }])
                      setDirty(true)
                    },
                  },
                  '添加变量',
                ),
              ),
            ),
            shownVars.length === 0
              ? h(Empty, { text: draftVars.length === 0 ? '暂无环境变量，点击右上角「添加变量」新增。' : '没有匹配的变量名' })
              : h(
                  'table',
                  { className: 'qa-table' },
                  h('thead', null, h('tr', null, h('th', null, '变量名'), h('th', { style: { width: 130 } }, '类型'), h('th', null, '变量值'), h('th', { style: { width: 100 } }, '操作'))),
                  h(
                    'tbody',
                    null,
                    shownVars.map(({ v, idx }) =>
                      h(
                        'tr',
                        { key: idx },
                        h(
                          'td',
                          null,
                          h('input', {
                            className: `qa-input${detailErrors[`var_${idx}`] ? ' qa-input-err' : ''}`,
                            value: v.key,
                            placeholder: '例如 username',
                            style: { width: '100%', boxSizing: 'border-box' },
                            onChange: (e: React.ChangeEvent<HTMLInputElement>) => {
                              const val = e.target.value
                              setDraftVars((prev) => prev.map((row, i) => (i === idx ? { ...row, key: val } : row)))
                              setDirty(true)
                              setDetailErrors((p) => ({ ...p, [`var_${idx}`]: '' }))
                            },
                          }),
                          detailErrors[`var_${idx}`] ? h('div', { className: 'qa-field-err' }, detailErrors[`var_${idx}`]) : null,
                        ),
                        h(
                          'td',
                          null,
                          h(
                            QaSelect,
                            {
                              value: v.secret ? 'secret' : 'text',
                              'aria-label': '变量类型',
                              onChange: (e: React.ChangeEvent<HTMLSelectElement>) => {
                                const isSecret = e.target.value === 'secret'
                                setDraftVars((prev) => prev.map((row, i) => (i === idx ? { ...row, secret: isSecret } : row)))
                                setDirty(true)
                              },
                            },
                            h('option', { value: 'text' }, '文本'),
                            h('option', { value: 'secret' }, '密钥'),
                          ),
                        ),
                        h(
                          'td',
                          null,
                          h('input', {
                            className: `qa-input${detailErrors[`val_${idx}`] ? ' qa-input-err' : ''}`,
                            type: v.secret ? 'password' : 'text',
                            value: v.value,
                            placeholder: v.secret ? (v.masked ? `已配置（${v.masked}），留空不变` : '输入密钥值（仅存 DSH 凭据）') : '输入变量值',
                            style: { width: '100%', boxSizing: 'border-box' },
                            onChange: (e: React.ChangeEvent<HTMLInputElement>) => {
                              const val = e.target.value
                              setDraftVars((prev) => prev.map((row, i) => (i === idx ? { ...row, value: val } : row)))
                              setDirty(true)
                              setDetailErrors((p) => ({ ...p, [`val_${idx}`]: '' }))
                            },
                          }),
                          detailErrors[`val_${idx}`] ? h('div', { className: 'qa-field-err' }, detailErrors[`val_${idx}`]) : null,
                        ),
                        h(
                          'td',
                          null,
                          h(
                            QaButton,
                            {
                              size: 'sm',
                              onClick: () => {
                                setDraftVars((prev) => prev.filter((_, i) => i !== idx))
                                setDirty(true)
                              },
                            },
                            '移除变量',
                          ),
                        ),
                      ),
                    ),
                  ),
                ),
            h('div', { className: 'qa-hint' }, '在请求参数或用例中使用 {{变量名}} 引用当前执行环境中的值；密钥类型仅存于 DSH 凭据，运行记录自动脱敏。'),
          ),
          h(
            'div',
            { style: { borderTop: '.5px solid var(--dsw-alias-border-l1,#eceef2)', paddingTop: 10 } },
            h(
              'button',
              {
                type: 'button',
                className: 'qa-qs-step-link',
                style: { color: 'var(--dsw-alias-label-secondary,#555)' },
                onClick: () => setShowJson((v) => !v),
              },
              `${showJson ? '▾' : '▸'} 查看完整配置 JSON`,
            ),
            showJson
              ? h(
                  'pre',
                  {
                    className: 'qa-mono',
                    style: {
                      marginTop: 8,
                      padding: 12,
                      borderRadius: 10,
                      background: 'var(--dsw-alias-bg-layer-1,#fafafa)',
                      border: '.5px solid var(--dsw-alias-border-l2,#e5e7eb)',
                      overflow: 'auto',
                      maxHeight: 220,
                    },
                  },
                  JSON.stringify(
                    {
                      id: activeEnv.id,
                      name: draftName,
                      base_url: draftBaseUrl,
                      variables: draftVars.map((v) => ({ key: v.key, type: v.secret ? 'secret' : 'text', value: v.secret ? (v.masked || '***') : v.value })),
                    },
                    null,
                    2,
                  ),
                )
              : null,
          ),
          h(
            'div',
            { className: 'qa-row', style: { justifyContent: 'space-between', alignItems: 'center', borderTop: '.5px solid var(--dsw-alias-border-l1,#eceef2)', paddingTop: 12 } },
            h('span', { className: 'qa-hint' }, dirty ? '有未保存的修改' : '当前配置已同步'),
            h(
              'div',
              { className: 'qa-row' },
              h(QaButton, { disabled: !dirty || busy, onClick: () => loadIntoDraft(activeEnv) }, '撤销修改'),
              h(QaButton, { variant: 'primary', disabled: busy, onClick: () => { void saveDetail() } }, busy ? '保存中…' : '保存配置'),
            ),
          ),
        ),
      )
    }

    return h(
      'div',
      { className: 'qa-stack', style: { gap: 14 } },
      h(ErrorBanner, { error: list.error ?? error }),
      notice ? h('div', { className: 'qa-success' }, notice) : null,
      h(
        'div',
        { className: 'qa-panel' },
        h(
          'div',
          { className: 'qa-panel-head' },
          h('h3', null, `测试环境（${items.length}）`),
          h(
            'div',
            { className: 'qa-row' },
            h(QaButton, { size: 'sm', onClick: () => list.reload() }, '刷新'),
            h(QaButton, { size: 'sm', variant: 'primary', onClick: () => { setCreateErrors({}); setNewName(''); setNewBaseUrl(''); setCreateOpen(true) } }, '新建环境'),
          ),
        ),
        items.length > 0
          ? h(
              'table',
              { className: 'qa-table' },
              h('thead', null, h('tr', null, h('th', null, '环境名称'), h('th', null, '请求基础地址 base_url'), h('th', null, '变量'), h('th', null, '更新时间'), h('th', null, '操作'))),
              h(
                'tbody',
                null,
                items.map((item) =>
                  h(
                    'tr',
                    { key: item.id },
                    h('td', null, h('strong', null, item.name), h('div', { className: 'qa-mono', style: { fontSize: 11 } }, item.id)),
                    h('td', { className: 'qa-mono' }, item.baseUrl),
                    h(
                      'td',
                      { className: 'qa-hint' },
                      item.variables.length > 0
                        ? item.variables.map((v) => (v.secret ? `${v.key}（密钥）` : v.key)).join('、')
                        : '—',
                    ),
                    h('td', { className: 'qa-hint' }, nowText(item.updatedAt)),
                    h(
                      'td',
                      null,
                      h(
                        'div',
                        { className: 'qa-table-actions' },
                        h(QaButton, { size: 'sm', onClick: () => openEnvDetail(item) }, '配置环境'),
                        h(QaButton, { size: 'sm', variant: 'danger', onClick: () => { void deleteEnv(item) } }, '删除'),
                      ),
                    ),
                  ),
                ),
              ),
            )
          : h(Empty, { text: '暂无测试环境', hint: '点击右上角「新建环境」配置请求基础地址 base_url 与变量。' }),
      ),
      createOpen
        ? h(
            QaModal,
            {
              title: '新建测试环境',
              description: '创建后可在详情页维护文本变量与 DSH 凭据密钥。',
              onClose: () => setCreateOpen(false),
              footer: h(
                'div',
                { className: 'qa-row', style: { justifyContent: 'flex-end' } },
                h(QaButton, { onClick: () => setCreateOpen(false) }, '取消'),
                h(QaButton, { variant: 'primary', disabled: busy, onClick: () => { void createEnv() } }, busy ? '保存中…' : '保存'),
              ),
            },
            h(
              'div',
              { className: 'qa-stack', style: { gap: 12 } },
              h(
                'div',
                { className: 'qa-field' },
                h('label', null, '环境名称'),
                h('input', {
                  className: `qa-input${createErrors.name ? ' qa-input-err' : ''}`,
                  value: newName,
                  onChange: (e: React.ChangeEvent<HTMLInputElement>) => { setNewName(e.target.value); setCreateErrors((p) => ({ ...p, name: '' })) },
                  placeholder: '例如：线上测试环境 / 本地靶场',
                }),
                createErrors.name ? h('div', { className: 'qa-field-err' }, createErrors.name) : null,
              ),
              h(
                'div',
                { className: 'qa-field' },
                h('label', null, '请求基础地址 base_url'),
                h('input', {
                  className: `qa-input${createErrors.baseUrl ? ' qa-input-err' : ''}`,
                  value: newBaseUrl,
                  onChange: (e: React.ChangeEvent<HTMLInputElement>) => { setNewBaseUrl(e.target.value); setCreateErrors((p) => ({ ...p, baseUrl: '' })) },
                  placeholder: 'http://127.0.0.1:4173',
                }),
                createErrors.baseUrl ? h('div', { className: 'qa-field-err' }, createErrors.baseUrl) : null,
              ),
            ),
          )
        : null,
    )
  }


  function ApiOverviewPage(): JSX.Element {
    const overview = useLoad<OverviewData>(() => call('/qa/api/overview'), [])
    const runs = useLoad<{ items: RunItem[] }>(() => call('/qa/api/runs?limit=100'), [])
    const apis = useLoad<{ items: ApiItem[] }>(() => call('/qa/api/interfaces'), [])
    const envs = useLoad<{ items: EnvItem[] }>(() => call('/qa/api/environments'), [])
    const deps = useLoad<{ nodes?: unknown[]; relations?: unknown[]; mappings?: unknown[] }>(() => call('/qa/api/dependencies'), [])
    const [progressRunId, setProgressRunId] = useState<string | null>(null)
    const [rangeDays, setRangeDays] = useState(7)
    const [envFilter, setEnvFilter] = useState('')
    const [showFlow, setShowFlow] = useState(true)
    const counts = overview.data?.counts
    const items = runs.data?.items ?? []
    const envItems = envs.data?.items ?? []
    // 排队中/执行中还没有最终结果、已取消没有结论，都不参与通过率、趋势与环形图的统计。
    const finished = items.filter((item) => !isRunActive(item.status))
    const allSettled = finished.filter((item) => item.status === 'passed' || item.status === 'failed' || item.status === 'error')
    // 环境下拉只影响执行类指标（趋势 / 分布 / 通过率），接口数量与依赖关系仍是当前总量。
    const scopedSettled = envFilter ? allSettled.filter((item) => item.environmentId === envFilter) : allSettled
    const days: TrendDay[] = buildWeekTrend(scopedSettled, rangeDays)
    const rangeKeys = new Set(days.map((day) => day.key))
    const inRange = (run: RunItem): boolean => rangeKeys.has(dayKey(new Date(run.startedAt)))
    const settled = scopedSettled.filter(inRange)
    const passed = settled.filter((item) => item.status === 'passed').length
    const failed = settled.length - passed
    const passRate = settled.length > 0 ? ((passed / settled.length) * 100).toFixed(1) + '%' : '—'
    const trendTotal = days.reduce((sum, day) => sum + day.passed + day.failed, 0)
    const trendMax = Math.max(1, ...days.map((day) => day.passed + day.failed))
    const passRatio = settled.length > 0 ? passed / settled.length : 0
    const failRatio = settled.length > 0 ? failed / settled.length : 0
    const donutRadius = 44
    const donutCircumference = 2 * Math.PI * donutRadius
    const apiMap = new Map((apis.data?.items ?? []).map((api) => [api.id, api]))
    const activity = items.slice(0, 10)
    const activeRuns = items.filter((item) => isRunActive(item.status))
    const envName = new Map(envItems.map((env) => [env.id, env.name]))
    const envBuckets = new Map<string, { total: number; passed: number; ms: number }>()
    for (const run of allSettled) {
      const envId = run.environmentId ?? ''
      if (!envId) continue
      const bucket = envBuckets.get(envId) ?? { total: 0, passed: 0, ms: 0 }
      bucket.total += 1
      if (run.status === 'passed') bucket.passed += 1
      bucket.ms += Number(run.response?.ms ?? 0)
      envBuckets.set(envId, bucket)
    }
    const envStats = [...envBuckets.entries()]
      .map(([envId, bucket]) => ({
        envId,
        name: envName.get(envId) ?? envId,
        total: bucket.total,
        passRate: bucket.total > 0 ? ((bucket.passed / bucket.total) * 100).toFixed(1) + '%' : '—',
        avgMs: bucket.total > 0 ? Math.round(bucket.ms / bucket.total) : 0,
      }))
      .sort((a, b) => b.total - a.total)
    useAutoRefresh(items.some((item) => isRunActive(item.status)), runs.reload, 3000)
    const refreshAll = (): void => {
      overview.reload()
      runs.reload()
      apis.reload()
      envs.reload()
      deps.reload()
    }
    const depCount = deps.data ? ((deps.data.relations ?? []).length || (deps.data.mappings ?? []).length) : null
    const runName = (run: RunItem): string => {
      const api = run.interfaceId ? apiMap.get(run.interfaceId) : undefined
      if (api) return api.id + ' ' + api.method + ' ' + api.path
      const url = run.request?.url ?? ''
      if (url.startsWith('scenario://')) return run.id + ' 节点流 ' + url.slice('scenario://'.length)
      if (url.startsWith('web://')) return run.id + ' Web 用例 ' + url.slice('web://'.length)
      return url ? (run.id + ' ' + (run.request?.method ?? '') + ' ' + url).trim() : run.id
    }
    const runKindLabel = (run: RunItem): string => (run.kind === 'scenario' ? '节点流' : run.kind === 'web' ? 'Web 用例' : '接口调试')
    const stepAction = (label: string, onClick: () => void, primary?: boolean): JSX.Element =>
      h(QaButton, { size: 'sm', variant: primary ? 'primary' : 'default', onClick }, label)
    return h(
      'div',
      { className: 'qa-stack' },
      h(ErrorBanner, { error: overview.error ?? runs.error ?? apis.error ?? deps.error }),
      h(PageHead, {
        title: '快速开始',
        subtitle: '从常用接口测试步骤快速上手，或在下方查看执行趋势、通过率与环境表现。',
        actions: [
          h(QaSeg, {
            key: 'range',
            value: String(rangeDays),
            items: [
              { value: '7', label: '近 7 天' },
              { value: '14', label: '近 14 天' },
              { value: '30', label: '近 30 天' },
            ],
            onChange: (value: string) => setRangeDays(Number(value)),
          }),
          h(QaSelect, {
            key: 'env',
            className: 'qa-select',
            value: envFilter,
            onChange: (event: React.ChangeEvent<HTMLSelectElement>) => setEnvFilter(event.target.value),
            'aria-label': '按测试环境筛选执行指标',
            title: '按测试环境筛选执行次数、通过率与趋势',
          }, h('option', { value: '' }, '全部测试环境'), envItems.map((env) => h('option', { key: env.id, value: env.id }, env.id + ' ' + env.name))),
          h(QaButton, { key: 'refresh', size: 'sm', onClick: refreshAll, title: '重新拉取概览、运行、接口与环境' }, '刷新'),
        ],
      }),
      h(QuickStartGrid, {
        subtitle: '首次使用，从导入接口文档开始。',
        cards: [
          { title: '导入接口文档', desc: '上传本地文件或粘贴在线文档地址，由 AI 解析登记。', cta: '导入文档', onClick: () => requestPageAction('api', 'interfaces', 'api:import') },
          { title: '配置测试环境', desc: '维护请求基础地址 baseUrl、环境变量与密钥。', cta: '配置测试环境', onClick: () => navigateWorkbench('api', 'environments') },
          { title: '分析接口依赖', desc: '查看接口间的响应字段到请求参数传递关系。', cta: '解析依赖图谱', onClick: () => navigateWorkbench('api', 'dependency-graph') },
          { title: '生成测试用例', desc: '选择单个接口或跨接口业务流程生成自动化用例。', cta: '生成单接口用例', extraAction: { label: '盘点业务流', onClick: () => navigateWorkbench('api', 'business-flows') }, onClick: () => navigateWorkbench('api', 'interfaces') },
          { title: '查看结果报告', desc: '选择环境运行用例，逐步核对断言结果与趋势报告。', cta: '运行用例', extraAction: { label: '查看测试报告', onClick: () => navigateWorkbench('api', 'reports') }, onClick: () => navigateWorkbench('api', 'cases') },
        ],
      }),
      h('h2', { className: 'qa-section-heading' }, '测试概览'),
      h(
        'div',
        { className: 'qa-grid' },
        h(StatCard, { label: '接口数量', value: counts ? counts.interfaces : '—', hint: '已登记的接口' }),
        h(StatCard, { label: '自动化用例', value: counts ? counts.cases : '—', hint: '已生成的接口/节点流用例' }),
        h(StatCard, { label: '执行次数', value: settled.length, hint: '最近 ' + rangeDays + ' 天已结束运行' }),
        h(StatCard, { label: '执行通过率', value: passRate, hint: settled.length > 0 ? '最近 ' + rangeDays + ' 天 ' + settled.length + ' 次运行' : '暂无执行记录' }),
      ),
      h(
        'div',
        { className: 'qa-chart-grid' },
        h(
          'div',
          { className: 'qa-panel' },
          h('div', { className: 'qa-panel-head' }, h('h3', null, '回放执行趋势（' + rangeDays + ' 天）'), h('span', { className: 'qa-hint' }, envFilter ? '环境：' + (envName.get(envFilter) ?? envFilter) : '全部环境 · 按开始日期统计')),
          runs.loading
            ? h(Empty, { text: '加载中…' })
            : allSettled.length === 0
              ? h(Empty, { text: items.length > 0 ? '排队中/执行中的运行结束后会出现在趋势中' : '暂无回放数据' })
              : trendTotal === 0
                ? h(Empty, { text: '最近 ' + rangeDays + ' 天暂无回放数据' })
                : h(
                  'div',
                  { className: 'qa-chart-body' },
                  h(
                    'div',
                    { className: 'qa-legend' },
                    h('span', { className: 'qa-legend-item' }, h('span', { className: 'qa-legend-dot qa-legend-dot-pass' }), '通过 ' + days.reduce((sum, day) => sum + day.passed, 0)),
                    h('span', { className: 'qa-legend-item' }, h('span', { className: 'qa-legend-dot qa-legend-dot-fail' }), '失败 ' + days.reduce((sum, day) => sum + day.failed, 0)),
                  ),
                  h(
                    'div',
                    { className: 'qa-bars' },
                    days.map((day) => {
                      const total = day.passed + day.failed
                      const stackPx = total > 0 ? Math.max(4, Math.round((total / trendMax) * 130)) : 0
                      const passPx = total > 0 ? Math.round((day.passed / total) * stackPx) : 0
                      const failPx = Math.max(0, stackPx - passPx)
                      return h(
                        'div',
                        { key: day.key, className: 'qa-bar-col', title: day.key + '：通过 ' + day.passed + '，失败 ' + day.failed },
                        h('div', { className: 'qa-bar-total' }, total > 0 ? String(total) : ''),
                        h(
                          'div',
                          { className: 'qa-bar-track' },
                          total > 0
                            ? h(
                                'div',
                                { className: 'qa-bar-stack', style: { height: stackPx } },
                                passPx > 0 ? h('div', { className: 'qa-bar-pass', style: { height: passPx } }) : null,
                                failPx > 0 ? h('div', { className: 'qa-bar-fail', style: { height: failPx } }) : null,
                              )
                            : null,
                        ),
                        h('div', { className: 'qa-bar-label' }, day.label),
                      )
                    }),
                  ),
                ),
        ),
        h(
          'div',
          { className: 'qa-panel' },
          h('div', { className: 'qa-panel-head' }, h('h3', null, '回放结果分布'), h('span', { className: 'qa-hint' }, '通过率 = 通过 ÷ (通过+失败)')),
          runs.loading
            ? h(Empty, { text: '加载中…' })
            : items.length === 0
              ? h(Empty, { text: '暂无回放数据' })
              : h(
                  'div',
                  { className: 'qa-donut-body' },
                  h(
                    'svg',
                    { width: 132, height: 132, viewBox: '0 0 132 132', role: 'img', 'aria-label': '回放结果分布' },
                    h('circle', { cx: 66, cy: 66, r: donutRadius, fill: 'none', stroke: '#eef0f3', strokeWidth: 14 }),
                    failed > 0
                      ? h('circle', {
                          cx: 66,
                          cy: 66,
                          r: donutRadius,
                          fill: 'none',
                          stroke: '#ef4444',
                          strokeWidth: 14,
                          strokeDasharray: donutCircumference * failRatio + ' ' + donutCircumference,
                          transform: 'rotate(-90 66 66)',
                        })
                      : null,
                    passed > 0
                      ? h('circle', {
                          cx: 66,
                          cy: 66,
                          r: donutRadius,
                          fill: 'none',
                          stroke: '#34a86b',
                          strokeWidth: 14,
                          strokeDasharray: donutCircumference * passRatio + ' ' + donutCircumference,
                          transform: 'rotate(-90 66 66)',
                        })
                      : null,
                    h('text', { x: 66, y: 64, textAnchor: 'middle', fontSize: 22, fontWeight: 600, fill: '#1f2328' }, String(settled.length)),
                    h('text', { x: 66, y: 82, textAnchor: 'middle', fontSize: 11, fill: '#6b7280' }, '已完成回放'),
                  ),
                  h(
                    'div',
                    { className: 'qa-donut-legend' },
                    h('span', { className: 'qa-legend-item' }, h('span', { className: 'qa-legend-dot qa-legend-dot-pass' }), '通过 ' + passed),
                    h('span', { className: 'qa-legend-item' }, h('span', { className: 'qa-legend-dot qa-legend-dot-fail' }), '失败 ' + failed),
                    h('div', { className: 'qa-hint' }, '通过率 ' + (passRatio * 100).toFixed(1) + '%'),
                  ),
                ),
        ),
      ),
      h(
        'div',
        { className: 'qa-grid' },
        h(
          'div',
          { className: 'qa-panel' },
          h(
            'div',
            { className: 'qa-panel-head' },
            h('h3', null, '执行进度（' + activeRuns.length + '）'),
            h('span', { className: 'qa-hint' }, activeRuns.length > 0 ? '运行中每 3 秒自动刷新' : '当前没有进行中的运行'),
          ),
          activeRuns.length === 0
            ? h(Empty, { text: '当前没有排队或执行中的运行。', hint: '节点流 / Web 用例支持后台执行，结束后会写入运行记录。' })
            : h(
                'table',
                { className: 'qa-table' },
                h('thead', null, h('tr', null, h('th', null, '运行'), h('th', null, '执行方式'), h('th', null, '状态'), h('th', null, '开始时间'), h('th', null, '操作'))),
                h(
                  'tbody',
                  null,
                  activeRuns.map((run) =>
                    h(
                      'tr',
                      { key: run.id },
                      h('td', null, h('span', { className: 'qa-mono' }, runName(run))),
                      h('td', { className: 'qa-hint' }, runKindLabel(run)),
                      h('td', null, h(Badge, { status: run.status })),
                      h('td', { className: 'qa-hint' }, nowText(run.startedAt)),
                      h('td', null, h('button', { className: 'qa-btn', onClick: () => setProgressRunId(run.id) }, '查看')),
                    ),
                  ),
                ),
              ),
        ),
        h(
          'div',
          { className: 'qa-panel' },
          h(
            'div',
            { className: 'qa-panel-head' },
            h('h3', null, '环境表现'),
            h('span', { className: 'qa-hint' }, '按最近运行统计，仅包含已结束的调试/节点流/Web 运行'),
          ),
          envStats.length === 0
            ? h(Empty, { text: '暂无环境执行数据：选择环境执行一次接口调试。' })
            : h(
                'table',
                { className: 'qa-table' },
                h('thead', null, h('tr', null, h('th', null, '环境'), h('th', null, '运行次数'), h('th', null, '通过率'), h('th', null, '平均耗时'))),
                h(
                  'tbody',
                  null,
                  envStats.map((stat) =>
                    h(
                      'tr',
                      { key: stat.envId },
                      h('td', null, h('span', null, stat.name), h('span', { className: 'qa-hint', style: { marginLeft: 6 } }, stat.envId)),
                      h('td', { className: 'qa-mono' }, stat.total),
                      h('td', { className: 'qa-mono' }, stat.passRate),
                      h('td', { className: 'qa-mono' }, stat.avgMs + 'ms'),
                    ),
                  ),
                ),
              ),
        ),
      ),
      h(
        'div',
        { className: 'qa-panel' },
        h(
          'div',
          { className: 'qa-panel-head' },
          h('h3', null, '最近测试活动（' + items.length + '）'),
          h('span', { className: 'qa-hint' }, items.length > 10 ? '共 ' + items.length + ' 条 · 显示最近 10 条' : '共 ' + items.length + ' 条'),
        ),
        items.length === 0
          ? h(Empty, {
              text: '暂无测试活动。',
              hint: '到「接口管理」选择一个接口调试，或到「测试用例」执行节点流。',
              action: h(QaNavButton, { moduleId: 'api', pageId: 'interfaces', variant: 'primary', size: 'sm' }, '去接口管理'),
            })
          : h(
              'table',
              { className: 'qa-table' },
              h('thead', null, h('tr', null, h('th', null, '名称'), h('th', null, '执行方式'), h('th', null, '结果'), h('th', null, '开始时间'))),
              h(
                'tbody',
                null,
                activity.map((run) =>
                  h(
                    'tr',
                    { key: run.id },
                    h('td', null, h('span', { className: 'qa-mono' }, runName(run))),
                    h('td', { className: 'qa-hint' }, runKindLabel(run)),
                    h('td', null, h(Badge, { status: run.status })),
                    h('td', { className: 'qa-hint' }, nowText(run.startedAt)),
                  ),
                ),
              ),
            ),
      ),
      progressRunId ? h(RunDrawer, { runId: progressRunId, onClose: () => setProgressRunId(null), onRunChange: () => runs.reload() }) : null,
    )
  }

  /** 接口覆盖率：按「已执行接口 / 接口总数」统计，附模块明细与待补清单（只读派生指标）。 */
  function CoveragePage(): JSX.Element {
    const apis = useLoad<{ items: ApiItem[] }>(() => call('/qa/api/interfaces'), [])
    const runs = useLoad<{ items: RunItem[] }>(() => call('/qa/api/runs?limit=100'), [])
    const cases = useLoad<{ items: CaseItem[] }>(() => call('/qa/api/cases'), [])
    const apiItems = apis.data?.items ?? []
    const runItems = (runs.data?.items ?? []).filter((item) => !isRunActive(item.status))
    const caseItems = cases.data?.items ?? []
    const executed = new Set(runItems.map((item) => item.interfaceId).filter((id): id is string => Boolean(id)))
    const caseCount = new Map<string, number>()
    for (const item of caseItems) {
      if (!item.interfaceId) continue
      caseCount.set(item.interfaceId, (caseCount.get(item.interfaceId) ?? 0) + 1)
    }
    const covered = apiItems.filter((item) => executed.has(item.id))
    const total = apiItems.length
    const rate = total > 0 ? covered.length / total : 0
    const moduleRows = [...new Set(apiItems.map((item) => item.module || '默认'))]
      .map((module) => {
        const list = apiItems.filter((item) => (item.module || '默认') === module)
        const hit = list.filter((item) => executed.has(item.id))
        return {
          module,
          total: list.length,
          covered: hit.length,
          rate: list.length > 0 ? hit.length / list.length : 0,
          cases: list.reduce((sum, item) => sum + (caseCount.get(item.id) ?? 0), 0),
        }
      })
      .sort((a, b) => b.total - a.total)
    const uncovered = apiItems.filter((item) => !executed.has(item.id)).slice(0, 20)
    const donutRadius = 44
    const donutCircumference = 2 * Math.PI * donutRadius
    return h(
      'div',
      { className: 'qa-stack' },
      h(ErrorBanner, { error: apis.error ?? runs.error ?? cases.error }),
      h(
        'div',
        { className: 'qa-grid' },
        h(StatCard, { label: '接口总数', value: total, hint: '已登记的接口' }),
        h(StatCard, { label: '已执行接口', value: covered.length, hint: '最近运行出现过' }),
        h(StatCard, { label: '接口覆盖率', value: total > 0 ? `${(rate * 100).toFixed(1)}%` : '—', hint: '已执行 / 总数' }),
        h(StatCard, { label: '待补接口', value: total - covered.length, hint: '还没有执行记录' }),
      ),
      h(QaQuickLinks, {
        hint: '覆盖率靠执行记录累积：导入接口后先在「接口管理」调试一次，或生成用例后批量回放。',
        links: [
          { label: '去接口管理', moduleId: 'api', pageId: 'interfaces' },
          { label: '去测试用例', moduleId: 'api', pageId: 'cases' },
          { label: '看测试报告', moduleId: 'api', pageId: 'reports' },
        ],
      }),
      h(
        'div',
        { className: 'qa-chart-grid' },
        h(
          'div',
          { className: 'qa-panel' },
          h('div', { className: 'qa-panel-head' }, h('h3', null, '覆盖分布'), h('span', { className: 'qa-hint' }, '按接口执行记录统计')),
          apis.loading
            ? h(Empty, { text: '加载中…' })
            : total === 0
              ? h(Empty, { text: '还没有登记接口：先在「接口管理」导入 OpenAPI 文档。' })
              : h(
                  'div',
                  { className: 'qa-chart-body' },
                  h(
                    'div',
                    { className: 'qa-donut-body' },
                    h(
                      'svg',
                      { width: 140, height: 140, viewBox: '0 0 120 120', role: 'img', 'aria-label': '接口覆盖率' },
                      h('circle', { cx: 60, cy: 60, r: donutRadius, fill: 'none', strokeWidth: 14, style: { stroke: 'var(--dsw-alias-border-l1,#e9e9e9)' } }),
                      h('circle', {
                        cx: 60,
                        cy: 60,
                        r: donutRadius,
                        fill: 'none',
                        style: { stroke: 'var(--dsw-alias-state-business-primary,#d97757)' },
                        strokeWidth: 14,
                        strokeLinecap: 'round',
                        strokeDasharray: `${(rate * donutCircumference).toFixed(2)} ${(donutCircumference * (1 - rate)).toFixed(2)}`,
                        transform: 'rotate(-90 60 60)',
                      }),
                      h('text', { x: 60, y: 57, textAnchor: 'middle', fontSize: 20, fontWeight: 600, style: { fill: 'var(--dsw-alias-label-primary,#161616)' } }, `${(rate * 100).toFixed(1)}%`),
                      h('text', { x: 60, y: 76, textAnchor: 'middle', fontSize: 11, style: { fill: 'var(--dsw-alias-label-secondary,#70696b)' } }, `${covered.length} / ${total}`),
                    ),
                    h(
                      'div',
                      { className: 'qa-donut-legend' },
                      h('span', { className: 'qa-legend-item' }, h('span', { className: 'qa-legend-dot qa-legend-dot-pass' }), `已覆盖 ${covered.length}`),
                      h('span', { className: 'qa-legend-item' }, h('span', { className: 'qa-legend-dot qa-legend-dot-idle' }), `未覆盖 ${total - covered.length}`),
                    ),
                  ),
                  h('div', { className: 'qa-hint' }, '覆盖口径：至少一次已结束运行（调试/节点流/Web）关联到该接口；只读推断，不写数据。'),
                ),
        ),
        h(
          'div',
          { className: 'qa-panel' },
          h('div', { className: 'qa-panel-head' }, h('h3', null, '模块覆盖'), h('span', { className: 'qa-hint' }, '按接口所属模块聚合')),
          moduleRows.length === 0
            ? h(Empty, { text: '暂无模块数据。' })
            : h(
                'table',
                { className: 'qa-table' },
                h('thead', null, h('tr', null, h('th', null, '模块'), h('th', null, '接口数'), h('th', null, '已覆盖'), h('th', null, '覆盖率'), h('th', null, '接口用例数'))),
                h(
                  'tbody',
                  null,
                  moduleRows.map((row) =>
                    h(
                      'tr',
                      { key: row.module },
                      h('td', null, row.module),
                      h('td', { className: 'qa-mono' }, row.total),
                      h('td', { className: 'qa-mono' }, row.covered),
                      h('td', { className: 'qa-mono' }, `${(row.rate * 100).toFixed(1)}%`),
                      h('td', { className: 'qa-mono' }, row.cases),
                    ),
                  ),
                ),
              ),
        ),
      ),
      h(
        'div',
        { className: 'qa-panel' },
        h(
          'div',
          { className: 'qa-panel-head' },
          h('h3', null, `待补接口（${Math.max(0, total - covered.length)}）`),
          h('span', { className: 'qa-hint' }, '还没有执行记录的接口，按登记顺序展示前 20 条'),
        ),
        uncovered.length === 0
          ? h(Empty, { text: total === 0 ? '先登记接口。' : '所有接口都已有执行记录。' })
          : h(
              'table',
              { className: 'qa-table' },
              h('thead', null, h('tr', null, h('th', null, '接口'), h('th', null, '方法'), h('th', null, '路径'), h('th', null, '模块'), h('th', null, '状态'))),
              h(
                'tbody',
                null,
                uncovered.map((item) =>
                  h(
                    'tr',
                    { key: item.id },
                    h('td', null, h('span', { className: 'qa-mono' }, item.id), h('span', { className: 'qa-hint', style: { marginLeft: 6 } }, item.name)),
                    h('td', null, h('span', { className: `qa-method qa-method-${methodClass(item.method)}` }, item.method)),
                    h('td', { className: 'qa-hint' }, item.path),
                    h('td', { className: 'qa-hint' }, item.module),
                    h('td', null, h(Badge, { status: item.status })),
                  ),
                ),
              ),
            ),
      ),
    )
  }

  /* ---------------- 接口依赖图谱：从响应字段到请求参数 ---------------- */

  interface DependencyStats {
    registeredInterfaces: number
    linkedInterfaces: number
    mappingCount: number
    pendingCount: number
    verifiedCount: number
  }

  interface DependencyNode {
    id: string
    name: string
    method: string
    path: string
    module: string
    status: 'draft' | 'confirmed'
    inCount: number
    outCount: number
    linked: boolean
  }

  interface DependencyMapping {
    id: string
    sourceInterfaceId: string
    sourceField: string
    targetInterfaceId: string
    targetParam: string
    targetIn: string
    basis: string
    status: 'inferred' | 'manual'
    note?: string
  }

  interface DependencyGraphData {
    stats: DependencyStats
    nodes: DependencyNode[]
    mappings: DependencyMapping[]
    generatedAt: string
  }

  type DependencyTab = 'flow' | 'topology' | 'list'

  const DEPENDENCY_TABS: { id: DependencyTab; label: string }[] = [
    { id: 'flow', label: '参数流向' },
    { id: 'topology', label: '全局拓扑' },
    { id: 'list', label: '映射清单' },
  ]

  const TARGET_IN_CLASS: Record<string, string> = {
    path: 'qa-deps-param-in-path',
    query: 'qa-deps-param-in-query',
    header: 'qa-deps-param-in-header',
    body: 'qa-deps-param-in-body',
  }

  const DEPENDENCY_METHOD_COLORS: Record<string, { fill: string; text: string }> = {
    GET: { fill: '#ecfdf5', text: '#047857' },
    POST: { fill: '#eef4fb', text: '#247bbf' },
    PUT: { fill: '#fff7e6', text: '#b45309' },
    PATCH: { fill: '#f5f3ff', text: '#6d28d9' },
    DELETE: { fill: '#fef2f2', text: '#b91c1c' },
  }

  function dependencyMethodColor(method: string): { fill: string; text: string } {
    return DEPENDENCY_METHOD_COLORS[method.toUpperCase()] ?? { fill: '#f3f4f6', text: '#6b7280' }
  }

  /** SVG 文本没有 text-overflow，按字符数截断避免溢出卡片。 */
  function clipText(value: string, max: number): string {
    return value.length > max ? `${value.slice(0, max - 1)}…` : value
  }

  const DEP_NODE_W = 220
  const DEP_NODE_H = 64
  const DEP_COL_GAP = 64
  const DEP_ROW_GAP = 24
  const DEP_GRAPH_PAD = 28
  const DEP_GROUP_HEAD = 56

  interface DependencyLayout {
    positions: Map<string, { x: number; y: number }>
    modules: { name: string; x: number; y: number; count: number }[]
    width: number
    height: number
  }

  /** 按 module 分列排布节点；返回每个节点的坐标与画布尺寸。 */
  function buildDependencyLayout(nodes: DependencyNode[]): DependencyLayout {
    const grouped = new Map<string, DependencyNode[]>()
    for (const node of nodes) {
      const key = node.module || '未分组'
      const bucket = grouped.get(key)
      if (bucket) bucket.push(node)
      else grouped.set(key, [node])
    }
    const moduleNames = Array.from(grouped.keys())
    const positions = new Map<string, { x: number; y: number }>()
    const modules: DependencyLayout['modules'] = []
    let maxRows = 1
    moduleNames.forEach((name, column) => {
      const items = grouped.get(name) ?? []
      maxRows = Math.max(maxRows, items.length)
      const x = DEP_GRAPH_PAD + column * (DEP_NODE_W + DEP_COL_GAP)
      modules.push({ name, x, y: 46, count: items.length })
      items.forEach((node, row) => {
        positions.set(node.id, { x, y: DEP_GROUP_HEAD + row * (DEP_NODE_H + DEP_ROW_GAP) })
      })
    })
    return {
      positions,
      modules,
      width: DEP_GRAPH_PAD * 2 + Math.max(1, moduleNames.length) * (DEP_NODE_W + DEP_COL_GAP) - DEP_COL_GAP,
      height: DEP_GROUP_HEAD + maxRows * (DEP_NODE_H + DEP_ROW_GAP) - DEP_ROW_GAP + DEP_GRAPH_PAD,
    }
  }

  function DependencyKpi(props: { label: string; value: number; warn?: boolean }): JSX.Element {
    return h(
      'div',
      { className: `qa-card${props.warn ? ' qa-deps-kpi-warn' : ''}` },
      h('h3', null, props.label),
      h('div', { className: 'qa-num' }, props.value),
    )
  }

  function DependencyParamIn(props: { value: string }): JSX.Element {
    return h('span', { className: `qa-deps-param-in ${TARGET_IN_CLASS[props.value] ?? ''}` }, props.value)
  }

  function DependencyCatalog(props: {
    nodes: DependencyNode[]
    visibleNodes: DependencyNode[]
    selectedId: string | null
    onSelect: (id: string | null) => void
  }): JSX.Element {
    return h(
      'aside',
      { className: 'qa-panel qa-deps-catalog', 'aria-label': '接口目录' },
      h(
        'div',
        { className: 'qa-panel-head' },
        h('h3', null, `接口目录 ${props.nodes.length}`),
        props.visibleNodes.length === props.nodes.length
          ? null
          : h('span', { className: 'qa-hint' }, `筛选后 ${props.visibleNodes.length}`),
      ),
      h(
        'div',
        { className: 'qa-deps-catalog-filter' },
        h(
          QaSelect,
          {
            className: 'qa-select qa-deps-catalog-select',
            value: props.selectedId ?? '',
            'aria-label': '按接口筛选映射',
            onChange: (event: React.ChangeEvent<HTMLSelectElement>) => props.onSelect(event.target.value || null),
          },
          h('option', { value: '' }, '全部接口'),
          props.nodes.map((node) => h('option', { key: node.id, value: node.id }, `${node.method} ${node.path}`)),
        ),
      ),
      props.visibleNodes.length === 0
        ? h(Empty, { text: '没有匹配的接口。' })
        : h(
            'div',
            { className: 'qa-deps-catalog-list' },
            props.visibleNodes.map((node) => {
              const active = node.id === props.selectedId
              return h(
                'button',
                {
                  key: node.id,
                  type: 'button',
                  className: `qa-deps-catalog-item${active ? ' qa-deps-catalog-item-active' : ''}`,
                  'aria-pressed': active,
                  onClick: () => props.onSelect(active ? null : node.id),
                },
                h(
                  'span',
                  { className: 'qa-deps-catalog-line' },
                  h('span', { className: `qa-method qa-method-${methodClass(node.method)}` }, node.method),
                  h('span', { className: 'qa-deps-catalog-path', title: node.path }, node.path),
                ),
                h('span', { className: 'qa-deps-catalog-name', title: node.name }, node.name || node.id),
                node.inCount === 0 && node.outCount === 0
                  ? h('span', { className: 'qa-deps-catalog-muted' }, '文档未登记')
                  : h('span', { className: 'qa-deps-catalog-meta' }, `${node.inCount} 个输入 · ${node.outCount} 个输出`),
              )
            }),
          ),
    )
  }

  function DependencyTopology(props: {
    nodes: DependencyNode[]
    mappings: DependencyMapping[]
    totalMappings: number
    selectedId: string | null
    onSelect: (id: string) => void
  }): JSX.Element {
    const layout = React.useMemo(() => buildDependencyLayout(props.nodes), [props.nodes])
    const [scale, setScale] = useState(1)
    const [pan, setPan] = useState({ x: 0, y: 0 })
    const [dragging, setDragging] = useState(false)
    const viewportRef = React.useRef<HTMLDivElement | null>(null)
    const dragRef = React.useRef<{ startX: number; startY: number; originX: number; originY: number } | null>(null)

    const clampScale = (value: number): number => Math.max(0.3, Math.min(2.2, Number(value.toFixed(2))))

    const fit = (): void => {
      const element = viewportRef.current
      const viewWidth = element?.clientWidth ?? 720
      const viewHeight = element?.clientHeight ?? 520
      const nextScale = clampScale(Math.min((viewWidth - 40) / layout.width, (viewHeight - 40) / layout.height, 1.4))
      setScale(nextScale)
      setPan({ x: (viewWidth - layout.width * nextScale) / 2, y: (viewHeight - layout.height * nextScale) / 2 })
    }

    // 首次进入自动适配画布，避免大图默认只看到左上角。
    const fittedRef = React.useRef(false)
    React.useEffect(() => {
      if (fittedRef.current) return
      fittedRef.current = true
      fit()
    }, [layout.width, layout.height])

    const startDrag = (event: React.PointerEvent<HTMLDivElement>): void => {
      if (event.button !== 0) return
      // 从节点上按下时不进入平移，保证节点点击与拖动画布互不干扰。
      if ((event.target as Element).closest('.qa-deps-node')) return
      dragRef.current = { startX: event.clientX, startY: event.clientY, originX: pan.x, originY: pan.y }
      setDragging(true)
      event.currentTarget.setPointerCapture(event.pointerId)
    }
    const moveDrag = (event: React.PointerEvent<HTMLDivElement>): void => {
      const drag = dragRef.current
      if (!drag) return
      const dx = event.clientX - drag.startX
      const dy = event.clientY - drag.startY
      setPan({ x: drag.originX + dx, y: drag.originY + dy })
    }
    const endDrag = (): void => {
      dragRef.current = null
      setDragging(false)
    }


    return h(
      'div',
      {
        className: `qa-deps-graph${dragging ? ' qa-deps-graph-dragging' : ''}`,
        ref: viewportRef,
        onPointerDown: startDrag,
        onPointerMove: moveDrag,
        onPointerUp: endDrag,
        onPointerCancel: endDrag,
      },
      h(
        'div',
        { className: 'qa-deps-graph-toolbar', onPointerDown: (event: React.PointerEvent) => event.stopPropagation() },
        h('button', { type: 'button', className: 'qa-btn', onClick: () => setScale((value) => clampScale(value / 1.2)) }, '缩小'),
        h(
          'button',
          { type: 'button', className: 'qa-btn', onClick: () => { setScale(1); setPan({ x: 0, y: 0 }) } },
          '100%',
        ),
        h('button', { type: 'button', className: 'qa-btn', onClick: () => setScale((value) => clampScale(value * 1.2)) }, '放大'),
        h('button', { type: 'button', className: 'qa-btn', onClick: fit }, '适应画布'),
      ),
      h(
        'div',
        { className: 'qa-deps-legend', 'aria-label': '请求方法图例' },
        ['GET', 'POST', 'PUT', 'DELETE'].map((method) => {
          const color = dependencyMethodColor(method)
          return h(
            'span',
            { key: method, className: 'qa-deps-legend-item' },
            h('span', { className: 'qa-deps-legend-dot', style: { background: color.fill, color: color.text } }, method),
            h('span', { className: 'qa-hint' }, `${props.nodes.filter((node) => node.method === method).length}`),
          )
        }),
      ),
      h(
        'svg',
        { className: 'qa-deps-graph-svg', role: 'group', 'aria-label': '接口依赖全局拓扑' },
        h(
          'defs',
          null,
          h(
            'marker',
            { id: 'qa-deps-arrow', viewBox: '0 0 10 10', refX: 9, refY: 5, markerWidth: 6, markerHeight: 6, orient: 'auto' },
            h('path', { d: 'M0,0 L10,5 L0,10 z', fill: '#a5b1c2' }),
          ),
          h(
            'marker',
            { id: 'qa-deps-arrow-active', viewBox: '0 0 10 10', refX: 9, refY: 5, markerWidth: 6, markerHeight: 6, orient: 'auto' },
            h('path', { d: 'M0,0 L10,5 L0,10 z', fill: '#247bbf' }),
          ),
        ),
        h(
          'g',
          { transform: `translate(${pan.x} ${pan.y}) scale(${scale})` },
          layout.modules.map((module) =>
            h(
              'text',
              { key: `module-${module.name}`, x: module.x, y: module.y, fontSize: 12.5, fontWeight: 600, fill: 'var(--dsw-alias-label-tertiary,#91888b)' },
              `${clipText(module.name, 16)}（${module.count}）`,
            ),
          ),
          h(
            'g',
            { style: { pointerEvents: 'none' } },
            props.mappings.map((mapping) => {
              const source = layout.positions.get(mapping.sourceInterfaceId)
              const target = layout.positions.get(mapping.targetInterfaceId)
              if (!source || !target) return null
              const related =
                props.selectedId !== null &&
                (mapping.sourceInterfaceId === props.selectedId || mapping.targetInterfaceId === props.selectedId)
              const forward = target.x >= source.x
              const startX = forward ? source.x + DEP_NODE_W : source.x
              const startY = source.y + DEP_NODE_H / 2
              const endX = forward ? target.x : target.x + DEP_NODE_W
              const endY = target.y + DEP_NODE_H / 2
              const delta = Math.max(36, Math.abs(endX - startX) / 2)
              const d = `M${startX},${startY} C${startX + (forward ? delta : -delta)},${startY} ${endX - (forward ? delta : -delta)},${endY} ${endX},${endY}`
              return h('path', {
                key: mapping.id,
                d,
                fill: 'none',
                stroke: related ? '#247bbf' : props.selectedId ? '#d3dae4' : '#a5b1c2',
                strokeWidth: related ? 2.2 : 1.3,
                markerEnd: related ? 'url(#qa-deps-arrow-active)' : 'url(#qa-deps-arrow)',
              })
            }),
          ),
          props.nodes.map((node) => {
            const position = layout.positions.get(node.id)
            if (!position) return null
            const active = node.id === props.selectedId
            const color = dependencyMethodColor(node.method)
            return h(
              'g',
              {
                key: node.id,
                className: `qa-deps-node${active ? ' qa-deps-node-active' : ''}`,
                transform: `translate(${position.x} ${position.y})`,
                role: 'button',
                tabIndex: 0,
                'aria-label': `${node.method} ${node.path}`,
                'aria-pressed': active,
                onClick: (event: React.MouseEvent<SVGGElement>) => {
                  event.stopPropagation()
                  props.onSelect(node.id)
                },
                onKeyDown: (event: React.KeyboardEvent<SVGGElement>) => {
                  if (event.key === 'Enter' || event.key === ' ') {
                    event.preventDefault()
                    props.onSelect(node.id)
                  }
                },
              },
              h('rect', {
                className: 'qa-deps-node-card',
                width: DEP_NODE_W,
                height: DEP_NODE_H,
                rx: 9,
                fill: 'var(--dsw-alias-bg-base,#fff)',
                stroke: 'var(--dsw-alias-border-l2,#dedede)',
                strokeWidth: 1,
              }),
              h('rect', { x: 10, y: 9, width: 56, height: 17, rx: 4, fill: color.fill }),
              h(
                'text',
                { x: 38, y: 21.5, textAnchor: 'middle', fontSize: 10, fontWeight: 700, fill: color.text },
                node.method,
              ),
              h(
                'text',
                { x: 74, y: 21, fontFamily: 'ui-monospace, SFMono-Regular, Menlo, monospace', fontSize: 11.5, fill: 'var(--dsw-alias-label-primary,#161616)' },
                clipText(node.path, 18),
              ),
              h('text', { x: 10, y: 41, fontSize: 12, fill: 'var(--dsw-alias-label-secondary,#70696b)' }, clipText(node.name || node.id, 16)),
              h('text', { x: 10, y: 57, fontSize: 10.5, fill: 'var(--dsw-alias-label-tertiary,#91888b)' }, `${node.inCount} 个输入 · ${node.outCount} 个输出`),
            )
          }),
        ),
      ),
      props.mappings.length === 0 ? h('div', { className: 'qa-deps-graph-empty' }, '没有匹配的参数映射。') : null,
      h('div', { className: 'qa-deps-graph-count' }, `当前显示 ${props.mappings.length} / ${props.totalMappings} 参数映射`),
    )
  }

  function DependencyFlow(props: {
    mappings: DependencyMapping[]
    nodeById: Map<string, DependencyNode>
  }): JSX.Element {
    if (props.mappings.length === 0) return h(Empty, { text: '没有匹配的参数映射。' })
    const groups = new Map<string, DependencyMapping[]>()
    for (const mapping of props.mappings) {
      const bucket = groups.get(mapping.sourceInterfaceId)
      if (bucket) bucket.push(mapping)
      else groups.set(mapping.sourceInterfaceId, [mapping])
    }
    return h(
      'div',
      { className: 'qa-deps-flow' },
      Array.from(groups.keys())
        .sort()
        .map((sourceId) => {
          const source = props.nodeById.get(sourceId)
          const rows = groups.get(sourceId) ?? []
          return h(
            'div',
            { key: sourceId, className: 'qa-deps-flow-group' },
            h(
              'div',
              { className: 'qa-deps-flow-head' },
              source ? h('span', { className: `qa-method qa-method-${methodClass(source.method)}` }, source.method) : null,
              h('span', { className: 'qa-deps-flow-name' }, source ? source.path : sourceId),
              source ? h('span', { className: 'qa-hint' }, source.name) : null,
              h('span', { className: 'qa-deps-flow-count' }, `${rows.length} 条映射`),
            ),
            h(
              'div',
              { className: 'qa-deps-flow-rows' },
              rows.map((mapping) => {
                const target = props.nodeById.get(mapping.targetInterfaceId)
                return h(
                  'div',
                  { key: mapping.id, className: 'qa-deps-flow-row' },
                  h('span', { className: 'qa-mono', title: mapping.sourceField }, mapping.sourceField),
                  h('span', { className: 'qa-deps-arrow' }, '→'),
                  h(
                    'span',
                    { className: 'qa-deps-flow-target' },
                    target ? h('span', { className: `qa-method qa-method-${methodClass(target.method)}` }, target.method) : null,
                    h('span', { className: 'qa-mono', title: target ? target.path : mapping.targetInterfaceId }, target ? target.path : mapping.targetInterfaceId),
                  ),
                  h(DependencyParamIn, { value: mapping.targetIn }),
                  h('span', { className: 'qa-mono', title: mapping.targetParam }, mapping.targetParam),
                )
              }),
            ),
          )
        }),
    )
  }

  function DependencyMappingTable(props: {
    mappings: DependencyMapping[]
    nodeById: Map<string, DependencyNode>
    onDelete?: (id: string) => void
  }): JSX.Element {
    if (props.mappings.length === 0) return h(Empty, { text: '没有匹配的参数映射。' })
    const nodeCell = (id: string): JSX.Element => {
      const node = props.nodeById.get(id)
      if (!node) return h('span', { className: 'qa-mono' }, id)
      return h(
        'span',
        { className: 'qa-deps-node-ref' },
        h('span', { className: `qa-method qa-method-${methodClass(node.method)}` }, node.method),
        h('span', { className: 'qa-mono' }, node.path),
      )
    }
    return h(
      'div',
      { className: 'qa-deps-table-wrap' },
      h(
        'table',
        { className: 'qa-table' },
        h(
          'thead',
          null,
          h(
            'tr',
            null,
            h('th', null, '源接口'),
            h('th', null, '源字段'),
            h('th', null, '目标接口'),
            h('th', null, '目标参数'),
            h('th', null, '参数位置'),
            h('th', null, '状态'),
            h('th', null, '依据'),
            h('th', null, '操作'),
          ),
        ),
        h(
          'tbody',
          null,
          props.mappings.map((mapping) =>
            h(
              'tr',
              { key: mapping.id },
              h('td', null, nodeCell(mapping.sourceInterfaceId)),
              h('td', null, h('span', { className: 'qa-mono' }, mapping.sourceField)),
              h('td', null, nodeCell(mapping.targetInterfaceId)),
              h('td', null, h('span', { className: 'qa-mono' }, mapping.targetParam)),
              h('td', null, h(DependencyParamIn, { value: mapping.targetIn })),
              h(
                'td',
                null,
                mapping.status === 'manual'
                  ? h('span', { className: 'qa-badge qa-badge-confirmed' }, '已确认')
                  : h('span', { className: 'qa-badge qa-badge-draft' }, '待验证'),
              ),
              h('td', { className: 'qa-deps-basis' }, mapping.basis, mapping.note ? h('div', { className: 'qa-hint' }, mapping.note) : null),
              h(
                'td',
                null,
                mapping.status === 'manual' && props.onDelete
                  ? h('button', { className: 'qa-btn', onClick: () => props.onDelete?.(mapping.id) }, '删除')
                  : h('span', { className: 'qa-hint' }, '—'),
              ),
            ),
          ),
        ),
      ),
    )
  }

  function DependencyGraphPage(): JSX.Element {
    const graph = useLoad<DependencyGraphData>(() => call('/qa/api/dependencies'), [])
    const [query, setQuery] = useState('')
    const [statusFilter, setStatusFilter] = useState('')
    const [inFilter, setInFilter] = useState('')
    const [selectedId, setSelectedId] = useState<string | null>(null)
    const [tab, setTab] = useState<DependencyTab>('flow')
    const [mapSource, setMapSource] = useState('')
    const [mapField, setMapField] = useState('')
    const [mapTarget, setMapTarget] = useState('')
    const [mapParam, setMapParam] = useState('')
    const [mapIn, setMapIn] = useState('body')
    const [mapBusy, setMapBusy] = useState(false)
    const [mapMessage, setMapMessage] = useState<string | null>(null)
    const createMapping = async (): Promise<void> => {
      if (!mapSource || !mapTarget || !mapField.trim() || !mapParam.trim()) {
        setMapMessage('请完整选择源/目标接口并填写字段与参数名')
        return
      }
      setMapBusy(true)
      setMapMessage(null)
      try {
        await call('/qa/api/dependencies/mappings', {
          method: 'POST',
          body: JSON.stringify({
            sourceInterfaceId: mapSource,
            sourceField: mapField.trim(),
            targetInterfaceId: mapTarget,
            targetParam: mapParam.trim(),
            targetIn: mapIn,
            note: '',
          }),
        })
        setMapField('')
        setMapParam('')
        setMapMessage('手工映射已保存（已确认）。')
        graph.reload()
      } catch (err) {
        setMapMessage(err instanceof Error ? err.message : String(err))
      } finally {
        setMapBusy(false)
      }
    }
    const deleteMapping = async (id: string): Promise<void> => {
      try {
        await call(`/qa/api/dependencies/${'mappings'}/${id}`, { method: 'DELETE' })
        graph.reload()
      } catch (err) {
        setMapMessage(err instanceof Error ? err.message : String(err))
      }
    }

    const data = graph.data
    const nodes = data?.nodes ?? []
    const mappings = data?.mappings ?? []
    const nodeById = React.useMemo(
      () => new Map<string, DependencyNode>(nodes.map((node) => [node.id, node] as [string, DependencyNode])),
      [nodes],
    )

    const retry = (): void => graph.reload()
    const resetFilters = (): void => {
      setQuery('')
      setStatusFilter('')
      setInFilter('')
      setSelectedId(null)
    }
    const activeSelectedId = selectedId && nodeById.has(selectedId) ? selectedId : null
    const keyword = query.trim().toLowerCase()
    const hasFilter = Boolean(keyword || statusFilter || inFilter || activeSelectedId)

    const nodeText = (id: string): string => {
      const node = nodeById.get(id)
      return node ? `${node.id} ${node.name} ${node.method} ${node.path}` : id
    }
    const visibleNodes = keyword
      ? nodes.filter((node) => `${node.id} ${node.name} ${node.method} ${node.path} ${node.module}`.toLowerCase().includes(keyword))
      : nodes
    const filteredMappings = mappings.filter((mapping) => {
      if (statusFilter && mapping.status !== statusFilter) return false
      if (inFilter && mapping.targetIn !== inFilter) return false
      if (keyword) {
        const haystack = `${nodeText(mapping.sourceInterfaceId)} ${nodeText(mapping.targetInterfaceId)} ${mapping.sourceField} ${mapping.targetParam} ${mapping.basis}`.toLowerCase()
        if (!haystack.includes(keyword)) return false
      }
      return true
    })
    const relatedMappings = activeSelectedId
      ? filteredMappings.filter(
          (mapping) => mapping.sourceInterfaceId === activeSelectedId || mapping.targetInterfaceId === activeSelectedId,
        )
      : filteredMappings

    const header = h(
      'div',
      { className: 'qa-deps-head' },
      h(
        'div',
        null,
        h('h2', { className: 'qa-content-title' }, '接口依赖图谱'),
        h('p', { className: 'qa-content-sub' }, '从响应字段到请求参数，查看每一条数据传递关系'),
      ),
      h(
        'button',
        { type: 'button', className: 'qa-btn qa-btn-primary', onClick: retry, disabled: graph.loading },
        '刷新关系',
      ),
    )
    const errorPanel = graph.error
      ? h(
          'div',
          { className: 'qa-panel qa-deps-error' },
          h(
            'div',
            { className: 'qa-deps-error-body' },
            h('div', { className: 'qa-error' }, graph.error),
            h('button', { type: 'button', className: 'qa-btn', onClick: retry }, '重试'),
          ),
        )
      : null

    if (!data) {
      return h(
        'div',
        { className: 'qa-stack' },
        header,
        errorPanel ?? h('div', { className: 'qa-panel' }, h(Empty, { text: '加载中…' })),
      )
    }

    const stats = data.stats
    const kpis = h(
      'div',
      { className: 'qa-grid' },
      h(DependencyKpi, { label: '已登记接口', value: stats?.registeredInterfaces ?? nodes.length }),
      h(DependencyKpi, { label: '已关联接口', value: stats?.linkedInterfaces ?? 0 }),
      h(DependencyKpi, { label: '参数映射', value: stats?.mappingCount ?? mappings.length }),
      h(DependencyKpi, { label: '待验证映射', value: stats?.pendingCount ?? 0, warn: true }),
    )

    if (nodes.length === 0) {
      return h(
        'div',
        { className: 'qa-stack' },
        header,
        errorPanel,
        kpis,
        h(
          'div',
          { className: 'qa-panel' },
          h(Empty, { text: '还没有接口依赖关系。先在接口管理导入 OpenAPI 文档，再来查看参数流向。' }),
        ),
      )
    }

    return h(
      'div',
      { className: 'qa-stack' },
      header,
      graph.loading ? h('div', { className: 'qa-deps-loading' }, '加载中…') : null,
      errorPanel,
      kpis,
      h(
        'div',
        { className: 'qa-filter-bar qa-deps-toolbar' },
        h('input', {
          className: 'qa-input qa-filter-search',
          value: query,
          placeholder: '搜索接口、源字段、目标参数或依据…',
          'aria-label': '搜索接口、源字段、目标参数或依据',
          onChange: (event: React.ChangeEvent<HTMLInputElement>) => setQuery(event.target.value),
        }),
        h(
          QaSelect,
          {
            className: 'qa-select',
            value: statusFilter,
            'aria-label': '按映射状态筛选',
            onChange: (event: React.ChangeEvent<HTMLSelectElement>) => setStatusFilter(event.target.value),
          },
          h('option', { value: '' }, '全部状态'),
          h('option', { value: 'inferred' }, '待验证'),
          h('option', { value: 'manual' }, '已确认'),
        ),
        h(
          QaSelect,
          {
            className: 'qa-select',
            value: inFilter,
            'aria-label': '按参数位置筛选',
            onChange: (event: React.ChangeEvent<HTMLSelectElement>) => setInFilter(event.target.value),
          },
          h('option', { value: '' }, '全部参数位置'),
          h('option', { value: 'path' }, 'path'),
          h('option', { value: 'query' }, 'query'),
          h('option', { value: 'header' }, 'header'),
          h('option', { value: 'body' }, 'body'),
        ),
        hasFilter ? h('button', { type: 'button', className: 'qa-btn', onClick: resetFilters }, '清空筛选') : null,
      ),
      h(
        'div',
        { className: 'qa-panel' },
        h(
          'div',
          { className: 'qa-panel-head' },
          h('h3', null, '手工映射', h(QaInfoTip, { text: '字段名推断不准时手工补充；手工映射视为人工确认，可随时删除。' })),
          h('button', { type: 'button', className: 'qa-btn qa-btn-primary qa-btn-sm', disabled: mapBusy, onClick: () => { void createMapping() } }, mapBusy ? '保存中…' : '新增映射'),
        ),
        h(
          'div',
          { style: { padding: '16px 18px', display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(190px, 1fr))', gap: 12, alignItems: 'end' } },
          h(
            Field,
            { label: '源接口' },
            h(QaSelect, { value: mapSource, 'aria-label': '源接口', onChange: (event: React.ChangeEvent<HTMLSelectElement>) => setMapSource(event.target.value) },
              h('option', { value: '' }, '选择源接口…'),
              nodes.map((node) => h('option', { key: node.id, value: node.id }, `${node.id} ${node.method} ${node.path}`)),
            ),
          ),
          h(Field, { label: '源字段' }, h('input', { className: 'qa-input', value: mapField, placeholder: '例如 data.token', onChange: (event: React.ChangeEvent<HTMLInputElement>) => setMapField(event.target.value) })),
          h(
            Field,
            { label: '目标接口' },
            h(QaSelect, { value: mapTarget, 'aria-label': '目标接口', onChange: (event: React.ChangeEvent<HTMLSelectElement>) => setMapTarget(event.target.value) },
              h('option', { value: '' }, '选择目标接口…'),
              nodes.map((node) => h('option', { key: node.id, value: node.id }, `${node.id} ${node.method} ${node.path}`)),
            ),
          ),
          h(Field, { label: '目标参数' }, h('input', { className: 'qa-input', value: mapParam, placeholder: '例如 product_id', onChange: (event: React.ChangeEvent<HTMLInputElement>) => setMapParam(event.target.value) })),
          h(
            Field,
            { label: '参数位置' },
            h(QaSelect, { value: mapIn, 'aria-label': '参数位置', onChange: (event: React.ChangeEvent<HTMLSelectElement>) => setMapIn(event.target.value) },
              ['path', 'query', 'header', 'body'].map((value) => h('option', { key: value, value }, value)),
            ),
          ),
        ),
        mapMessage ? h('div', { className: 'qa-hint', style: { padding: '0 18px 14px' } }, mapMessage) : null,
      ),
      h(
        'div',
        { className: 'qa-deps-layout' },
        h(DependencyCatalog, {
          nodes,
          visibleNodes,
          selectedId: activeSelectedId,
          onSelect: setSelectedId,
        }),
        h(
          'div',
          { className: 'qa-panel qa-deps-main' },
          h(
            'div',
            { className: 'qa-deps-tabs', role: 'tablist', 'aria-label': '依赖图谱视图' },
            DEPENDENCY_TABS.map((item) =>
              h(
                'button',
                {
                  key: item.id,
                  type: 'button',
                  role: 'tab',
                  'aria-selected': tab === item.id,
                  className: `qa-tab${tab === item.id ? ' qa-tab-active' : ''}`,
                  onClick: () => setTab(item.id),
                },
                item.label,
              ),
            ),
          ),
          h('div', { className: 'qa-hint', style: { padding: '8px 16px 0' } }, '参数流向：以选中接口为中心展示上游产出与下游消费；全局拓扑：接口与模块的整体关系（节点多时先用左侧目录与筛选）；映射清单：手工维护的字段映射关系。'),
          tab === 'topology'
            ? h(DependencyTopology, {
                nodes: visibleNodes,
                mappings: filteredMappings,
                totalMappings: mappings.length,
                selectedId: activeSelectedId,
                onSelect: (id: string) => setSelectedId((current) => (current === id ? null : id)),
              })
            : tab === 'flow'
              ? h(DependencyFlow, { mappings: relatedMappings, nodeById })
              : h(DependencyMappingTable, { mappings: relatedMappings, nodeById, onDelete: (id) => { void deleteMapping(id) } }),
        ),
      ),
    )
  }


  function BusinessFlowsPage(): JSX.Element {
    const list = useLoad<{ items: ScenarioRecord[] }>(() => call('/qa/api/scenarios'), [])
    const items = list.data?.items ?? []
    return h(
      'div',
      { className: 'qa-stack' },
      h(ErrorBanner, { error: list.error }),
      h(QaQuickLinks, {
        hint: '业务流程由节点流派生：在「测试用例」页新建节点流后自动出现在这里。',
        links: [{ label: '去测试用例', moduleId: 'api', pageId: 'cases' }],
      }),
      h(
        'div',
        { className: 'qa-panel' },
        h(
          'div',
          { className: 'qa-panel-head' },
          h('h3', null, `业务流程（${items.length}）`),
          h('span', { className: 'qa-hint' }, '由「测试用例 → 节点流」自动汇总，编辑请到节点流页面'),
        ),
        items.length === 0
          ? h(Empty, { text: '还没有业务流程', hint: '先在「测试用例」创建节点流（选择接口 + 断言），保存后会自动汇总到这里。', action: h(QaNavButton, { moduleId: 'api', pageId: 'cases', variant: 'primary' }, '新建节点流') })
          : h(
              'table',
              { className: 'qa-table' },
              h('thead', null, h('tr', null, h('th', null, '编号'), h('th', null, '名称'), h('th', null, '步骤'), h('th', null, '状态'), h('th', null, '更新时间'))),
              h(
                'tbody',
                null,
                items.map((item) =>
                  h(
                    'tr',
                    { key: item.id },
                    h('td', { className: 'qa-mono' }, item.id),
                    h('td', null, item.name),
                    h('td', { className: 'qa-hint' }, item.steps.map((step) => step.name).join(' → ')),
                    h('td', null, h(Badge, { status: item.status })),
                    h('td', { className: 'qa-hint' }, nowText(item.updatedAt)),
                  ),
                ),
              ),
            ),
      ),
    )
  }

  function FixturesPage(): JSX.Element {
    const list = useLoad<{ items: FixtureItem[] }>(() => call('/qa/api/fixtures'), [])
    const apis = useLoad<{ items: ApiItem[] }>(() => call('/qa/api/interfaces'), [])
    const [open, setOpen] = useState(false)
    const [editing, setEditing] = useState<FixtureItem | null>(null)
    const [name, setName] = useState('')
    const [description, setDescription] = useState('')
    const [before, setBefore] = useState('')
    const [after, setAfter] = useState('')
    const [steps, setSteps] = useState<StepDraft[]>([])
    const [error, setError] = useState<string | null>(null)
    const [busy, setBusy] = useState(false)
    const items = list.data?.items ?? []
    const openCreate = (): void => {
      setEditing(null)
      setName('')
      setDescription('')
      setBefore('')
      setAfter('')
      setSteps([])
      setError(null)
      setOpen(true)
    }
    const openEdit = (item: FixtureItem): void => {
      setEditing(item)
      setName(item.name)
      setDescription(item.description)
      setBefore(item.before)
      setAfter(item.after)
      setSteps(
        (item.steps ?? []).map((step) => ({
          kind: step.kind === 'wait' ? 'wait' : 'request',
          interfaceId: step.interfaceId ?? '',
          name: step.name ?? '',
          waitMs: String(step.waitMs ?? 0),
        })),
      )
      setError(null)
      setOpen(true)
    }
    const apiItems = apis.data?.items ?? []
    const updateStep = (index: number, patch: Partial<StepDraft>): void =>
      setSteps((prev) => prev.map((step, at) => (at === index ? { ...step, ...patch } : step)))
    const addStep = (): void => setSteps((prev) => (prev.length >= 15 ? prev : [...prev, emptyStepDraft()]))
    const removeStep = (index: number): void => setSteps((prev) => prev.filter((_, at) => at !== index))
    const moveStep = (index: number, offset: number): void =>
      setSteps((prev) => {
        const target = index + offset
        if (target < 0 || target >= prev.length) return prev
        const next = prev.slice()
        const tmp = next[index]
        next[index] = next[target]
        next[target] = tmp
        return next
      })
    const submit = async (event: React.FormEvent): Promise<void> => {
      event.preventDefault()
      for (let index = 0; index < steps.length; index += 1) {
        if (steps[index].kind === 'request' && !steps[index].interfaceId) {
          setError(`夹具第 ${index + 1} 步是调用接口，请选择接口。`)
          return
        }
      }
      setBusy(true)
      setError(null)
      try {
        const body = JSON.stringify({ name: name.trim(), description, before, after, steps: steps.map(stepDraftPayload) })
        if (editing) await call(`/qa/api/fixtures/${editing.id}`, { method: 'PATCH', body })
        else await call('/qa/api/fixtures', { method: 'POST', body })
        setOpen(false)
        await list.reload()
      } catch (err) {
        setError(err instanceof Error ? err.message : String(err))
      } finally {
        setBusy(false)
      }
    }
    return h(
      'div',
      { className: 'qa-stack' },
      h(ErrorBanner, { error: list.error ?? error }),
      h(
        'div',
        { className: 'qa-toolbar' },
        h('div', { className: 'qa-toolbar-info' }, h('strong', null, `测试夹具（${items.length}）`), h('span', { className: 'qa-hint' }, '配置可执行夹具步骤；节点流绑定夹具后先跑夹具步骤再跑节点流步骤')),
        h('button', { className: 'qa-btn qa-btn-primary', onClick: openCreate }, '新建夹具'),
      ),
      items.length === 0
        ? h(Empty, { text: '还没有测试夹具。' })
        : h(
            'table',
            { className: 'qa-table' },
            h('thead', null, h('tr', null, h('th', null, '编号'), h('th', null, '名称'), h('th', null, '执行步骤'), h('th', null, '前置步骤'), h('th', null, '后置步骤'), h('th', null, '操作'))),
            h(
              'tbody',
              null,
              items.map((item) =>
                h(
                  'tr',
                  { key: item.id },
                  h('td', { className: 'qa-mono' }, item.id),
                  h('td', null, item.name, h('div', { className: 'qa-hint' }, item.description)),
                  h('td', { className: 'qa-hint' }, `${(item.steps ?? []).length} 步`),
                  h('td', { className: 'qa-hint', style: { whiteSpace: 'pre-wrap' } }, item.before || '—'),
                  h('td', { className: 'qa-hint', style: { whiteSpace: 'pre-wrap' } }, item.after || '—'),
                  h('td', null, h('button', { className: 'qa-btn qa-btn-sm', onClick: () => openEdit(item) }, '编辑')),
                ),
              ),
            ),
          ),
      open
        ? h(
            Drawer,
            { title: editing ? `编辑测试夹具 ${editing.id}` : '新建测试夹具', onClose: () => setOpen(false) },
            h(
              'form',
              { onSubmit: submit },
              h(Field, { label: '名称' }, h('input', { value: name, onChange: (e: React.ChangeEvent<HTMLInputElement>) => setName(e.target.value), required: true, className: 'qa-input' })),
              h(Field, { label: '说明' }, h('textarea', { value: description, onChange: (e: React.ChangeEvent<HTMLTextAreaElement>) => setDescription(e.target.value), rows: 2, className: 'qa-input' })),
              h(
                'div',
                { className: 'qa-stack', style: { marginBottom: 12 } },
                h('div', { className: 'qa-hint' }, `可执行夹具步骤（${steps.length}/15）：节点流选择该夹具后，会先按 N1、N2… 串行执行这些步骤。`),
                steps.length === 0
                  ? h('div', { className: 'qa-hint' }, '还没有可执行步骤（仍可作为说明型夹具）。')
                  : h(
                      'div',
                      { className: 'qa-stack' },
                      steps.map((step, index) =>
                        h(
                          'div',
                          { key: index, className: 'qa-step-editor' },
                          h(
                            'div',
                            { className: 'qa-step-editor-head' },
                            h('span', { className: 'qa-flow-node' }, `F${index + 1}`),
                            h(
                              QaSelect,
                              {
                                value: step.kind,
                                onChange: (event: React.ChangeEvent<HTMLSelectElement>) =>
                                  updateStep(index, { kind: event.target.value === 'wait' ? 'wait' : 'request' }),
                                'aria-label': `夹具第 ${index + 1} 步类型`,
                              },
                              h('option', { value: 'request' }, '调用接口'),
                              h('option', { value: 'wait' }, '等待'),
                            ),
                            h(
                              'div',
                              { className: 'qa-flow-actions' },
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
                                      'aria-label': `夹具第 ${index + 1} 步接口`,
                                    },
                                    h('option', { value: '' }, apiItems.length > 0 ? '选择接口…' : '还没有接口'),
                                    apiItems.map((api) => h('option', { key: api.id, value: api.id }, `${api.method} ${api.path}`)),
                                  ),
                                ),
                                h(
                                  Field,
                                  { label: '步骤名（可空，留空自动）' },
                                  h('input', { value: step.name, maxLength: 120, onChange: (event: React.ChangeEvent<HTMLInputElement>) => updateStep(index, { name: event.target.value }), placeholder: '例如：前置 登录' }),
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
                                  'aria-label': `夹具第 ${index + 1} 步等待毫秒`,
                                }),
                              ),
                        ),
                      ),
                    ),
                h(
                  'div',
                  { className: 'qa-row' },
                  h('button', { type: 'button', className: 'qa-btn', disabled: steps.length >= 15, onClick: addStep }, '添加夹具步骤'),
                ),
              ),
              h(Field, { label: '前置步骤（每行一条）' }, h('textarea', { value: before, onChange: (e: React.ChangeEvent<HTMLTextAreaElement>) => setBefore(e.target.value), rows: 4, className: 'qa-input' })),
              h(Field, { label: '后置步骤（每行一条）' }, h('textarea', { value: after, onChange: (e: React.ChangeEvent<HTMLTextAreaElement>) => setAfter(e.target.value), rows: 4, className: 'qa-input' })),
              h('div', { className: 'qa-form-actions' }, h('button', { className: 'qa-btn qa-btn-primary', disabled: busy }, busy ? '保存中…' : '保存')),
            ),
          )
        : null,
    )
  }

  function SuitesPage(): JSX.Element {
    const list = useLoad<{ items: SuiteItem[] }>(() => call('/qa/api/suites'), [])
    const scenarios = useLoad<{ items: ScenarioRecord[] }>(() => call('/qa/api/scenarios'), [])
    const environments = useLoad<{ items: Array<{ id: string; name: string; baseUrl: string }> }>(() => call('/qa/api/environments'), [])
    const [open, setOpen] = useState(false)
    const [editing, setEditing] = useState<SuiteItem | null>(null)
    const [name, setName] = useState('')
    const [description, setDescription] = useState('')
    const [picked, setPicked] = useState<string[]>([])
    const [runId, setRunId] = useState<string | null>(null)
    const [envId, setEnvId] = useState('')
    const [result, setResult] = useState<string | null>(null)
    const [error, setError] = useState<string | null>(null)
    const [busy, setBusy] = useState(false)
    const items = list.data?.items ?? []
    const scenarioItems = scenarios.data?.items ?? []
    const envItems = environments.data?.items ?? []
    const openCreate = (): void => {
      setEditing(null)
      setName('')
      setDescription('')
      setPicked([])
      setError(null)
      setOpen(true)
    }
    const openEdit = (item: SuiteItem): void => {
      setEditing(item)
      setName(item.name)
      setDescription(item.description)
      setPicked([...item.scenarioIds])
      setError(null)
      setOpen(true)
    }
    const submit = async (event: React.FormEvent): Promise<void> => {
      event.preventDefault()
      setBusy(true)
      setError(null)
      try {
        const body = JSON.stringify({ name: name.trim(), description, scenarioIds: picked })
        if (editing) await call(`/qa/api/suites/${editing.id}`, { method: 'PATCH', body })
        else await call('/qa/api/suites', { method: 'POST', body })
        setOpen(false)
        await list.reload()
      } catch (err) {
        setError(err instanceof Error ? err.message : String(err))
      } finally {
        setBusy(false)
      }
    }
    const runSuite = async (item: SuiteItem): Promise<void> => {
      const environmentId = envId || envItems[0]?.id || ''
      if (!environmentId) {
        setError('先在「测试环境」创建一个环境再执行套件')
        return
      }
      setBusy(true)
      setError(null)
      setResult(null)
      try {
        const res: { results: Array<{ scenarioId: string; runId: string; status: string }> } = await call(`/qa/api/suites/${item.id}/run`, {
          method: 'POST',
          body: JSON.stringify({ environmentId }),
        })
        setRunId(null)
        setResult(`已执行 ${res.results.length} 个节点流：${res.results.map((entry) => `${entry.runId}(${entry.status})`).join('、')}`)
        await list.reload()
      } catch (err) {
        setError(err instanceof Error ? err.message : String(err))
      } finally {
        setBusy(false)
      }
    }
    return h(
      'div',
      { className: 'qa-stack' },
      h(ErrorBanner, { error: list.error ?? error }),
      h(
        'div',
        { className: 'qa-toolbar' },
        h('div', { className: 'qa-toolbar-info' }, h('strong', null, `测试套件（${items.length}）`), h('span', { className: 'qa-hint' }, '把节点流组合成回归套件，按顺序执行')),
        h(
          'div',
          { className: 'qa-toolbar-actions' },
          h(QaSelect, { className: 'qa-select', value: envId, onChange: (e: React.ChangeEvent<HTMLSelectElement>) => setEnvId(e.target.value), 'aria-label': '执行环境' },
            h('option', { value: '' }, envItems.length > 0 ? '选择执行环境' : '无可用环境'),
            ...envItems.map((env) => h('option', { key: env.id, value: env.id }, `${env.id} · ${env.name}`)),
          ),
          h('button', { className: 'qa-btn qa-btn-primary', onClick: openCreate }, '新建套件'),
        ),
      ),
      result ? h('div', { className: 'qa-success' }, result) : null,
      items.length === 0
        ? h(Empty, { text: '还没有测试套件：新建后选择节点流组合执行。' })
        : h(
            'table',
            { className: 'qa-table' },
            h('thead', null, h('tr', null, h('th', null, '编号'), h('th', null, '名称'), h('th', null, '节点流'), h('th', null, '操作'))),
            h(
              'tbody',
              null,
              items.map((item) =>
                h(
                  'tr',
                  { key: item.id },
                  h('td', { className: 'qa-mono' }, item.id),
                  h('td', null, item.name, h('div', { className: 'qa-hint' }, item.description)),
                  h('td', { className: 'qa-hint' }, item.scenarioIds.length > 0 ? item.scenarioIds.join('、') : '—'),
                  h(
                    'td',
                    null,
                    h('button', { className: 'qa-btn qa-btn-sm', onClick: () => runSuite(item), disabled: busy }, busy ? '执行中…' : '执行'),
                    ' ',
                    h('button', { className: 'qa-btn qa-btn-sm', onClick: () => openEdit(item) }, '编辑'),
                  ),
                ),
              ),
            ),
          ),
      open
        ? h(
            Drawer,
            { title: editing ? `编辑测试套件 ${editing.id}` : '新建测试套件', onClose: () => setOpen(false) },
            h(
              'form',
              { onSubmit: submit },
              h(Field, { label: '名称' }, h('input', { value: name, onChange: (e: React.ChangeEvent<HTMLInputElement>) => setName(e.target.value), required: true, className: 'qa-input' })),
              h(Field, { label: '说明' }, h('textarea', { value: description, onChange: (e: React.ChangeEvent<HTMLTextAreaElement>) => setDescription(e.target.value), rows: 2, className: 'qa-input' })),
              h(
                Field,
                { label: '节点流（按勾选顺序执行）' },
                h(
                  'div',
                  { className: 'qa-check-list' },
                  ...scenarioItems.map((scenario) =>
                    h(
                      'label',
                      { key: scenario.id, className: 'qa-check-item' },
                      h('input', {
                        type: 'checkbox',
                        checked: picked.includes(scenario.id),
                        onChange: (e: React.ChangeEvent<HTMLInputElement>) =>
                          setPicked((prev) => (e.target.checked ? [...prev, scenario.id] : prev.filter((id) => id !== scenario.id))),
                      }),
                      ` ${scenario.id} · ${scenario.name}`,
                    ),
                  ),
                  scenarioItems.length === 0 ? h('span', { className: 'qa-hint' }, '还没有节点流，请先在「测试用例」创建。') : null,
                ),
              ),
              h('div', { className: 'qa-form-actions' }, h('button', { className: 'qa-btn qa-btn-primary', disabled: busy }, busy ? '保存中…' : '保存')),
            ),
          )
        : null,
    )
  }

  function PlansPage(): JSX.Element {
    const list = useLoad<{ items: PlanItem[] }>(() => call('/qa/api/plans'), [])
    const suites = useLoad<{ items: SuiteItem[] }>(() => call('/qa/api/suites'), [])
    const environments = useLoad<{ items: Array<{ id: string; name: string }> }>(() => call('/qa/api/environments'), [])
    const [open, setOpen] = useState(false)
    const [name, setName] = useState('')
    const [suiteId, setSuiteId] = useState('')
    const [cron, setCron] = useState('0 9 * * 1-5')
    const [enabled, setEnabled] = useState(false)
    const [scheduleEnv, setScheduleEnv] = useState('')
    const [runEnv, setRunEnv] = useState('')
    const [message, setMessage] = useState<string | null>(null)
    const [error, setError] = useState<string | null>(null)
    const [busy, setBusy] = useState(false)
    const items = list.data?.items ?? []
    const suiteItems = suites.data?.items ?? []
    const envItems = environments.data?.items ?? []
    const submit = async (event: React.FormEvent): Promise<void> => {
      event.preventDefault()
      setBusy(true)
      setError(null)
      try {
        await call('/qa/api/plans', {
          method: 'POST',
          body: JSON.stringify({ name: name.trim(), suiteId: suiteId || null, environmentId: scheduleEnv || null, cron, enabled }),
        })
        setOpen(false)
        setName('')
        await list.reload()
      } catch (err) {
        setError(err instanceof Error ? err.message : String(err))
      } finally {
        setBusy(false)
      }
    }
    const runPlan = async (item: PlanItem): Promise<void> => {
      const environmentId = runEnv || envItems[0]?.id || ''
      if (!environmentId) {
        setError('先在「测试环境」创建一个环境再执行计划')
        return
      }
      setBusy(true)
      setError(null)
      setMessage(null)
      try {
        const res: { results: Array<{ runId: string; status: string }> } = await call(`/qa/api/plans/${item.id}/run`, {
          method: 'POST',
          body: JSON.stringify({ environmentId }),
        })
        const suite = suiteItems.find((entry) => entry.id === item.suiteId)
        const unit = suite?.kind === 'web' ? '个 Web 用例' : '个节点流'
        setMessage(`已执行 ${res.results.length} ${unit}：${res.results.map((entry) => `${entry.runId}(${entry.status})`).join('、')}`)
        await list.reload()
      } catch (err) {
        setError(err instanceof Error ? err.message : String(err))
      } finally {
        setBusy(false)
      }
    }
    const toggle = async (item: PlanItem): Promise<void> => {
      setError(null)
      try {
        await call(`/qa/api/plans/${item.id}`, {
          method: 'PATCH',
          body: JSON.stringify({ enabled: !item.enabled, environmentId: item.environmentId ?? (runEnv || null) }),
        })
        await list.reload()
      } catch (err) {
        setError(err instanceof Error ? err.message : String(err))
      }
    }
    return h(
      'div',
      { className: 'qa-stack' },
      h(ErrorBanner, { error: list.error ?? error }),
      h(
        'div',
        { className: 'qa-toolbar' },
        h('div', { className: 'qa-toolbar-info' }, h('strong', null, `执行计划（${items.length}）`), h('span', { className: 'qa-hint' }, '绑定节点流套件或 Web 套件与执行环境后按 cron 定时执行（插件存活期间生效），也可立即执行')),
        h(
          'div',
          { className: 'qa-toolbar-actions' },
          h(QaSelect, { className: 'qa-select', value: runEnv, onChange: (e: React.ChangeEvent<HTMLSelectElement>) => setRunEnv(e.target.value), 'aria-label': '立即执行环境' },
            h('option', { value: '' }, envItems.length > 0 ? '选择执行环境' : '无可用环境'),
            ...envItems.map((env) => h('option', { key: env.id, value: env.id }, `${env.id} · ${env.name}`)),
          ),
          h('button', { className: 'qa-btn qa-btn-primary', onClick: () => setOpen(true) }, '新建计划'),
        ),
      ),
      message ? h('div', { className: 'qa-success' }, message) : null,
      items.length === 0
        ? h(Empty, { text: '还没有执行计划。启用后按 cron 定时执行，列表会显示下次执行时间。' })
        : h(
            'table',
            { className: 'qa-table' },
            h('thead', null, h('tr', null, h('th', null, '编号'), h('th', null, '名称'), h('th', null, '套件'), h('th', null, '环境'), h('th', null, '执行时间'), h('th', null, '下次执行'), h('th', null, '状态'), h('th', null, '操作'))),
            h(
              'tbody',
              null,
              items.map((item) =>
                h(
                  'tr',
                  { key: item.id },
                  h('td', { className: 'qa-mono' }, item.id),
                  h('td', null, item.name),
                  h('td', { className: 'qa-mono' }, item.suiteId ?? '—'),
                  h('td', { className: 'qa-mono' }, item.environmentId ?? '—'),
                  h('td', { className: 'qa-mono' }, item.cron),
                  h('td', { className: 'qa-mono' }, item.nextRunAt ? nowText(item.nextRunAt) : '—'),
                  h('td', null,
                    item.enabled ? h('span', { className: 'qa-pill qa-pill-green' }, '已启用') : h('span', { className: 'qa-pill qa-pill-gray' }, '未启用'),
                    item.lastError ? h('div', { className: 'qa-hint', title: item.lastError }, `上次失败：${item.lastError.slice(0, 60)}`) : null,
                  ),
                  h(
                    'td',
                    null,
                    h('button', { className: 'qa-btn qa-btn-sm', onClick: () => runPlan(item), disabled: busy }, '立即执行'),
                    ' ',
                    h('button', { className: 'qa-btn qa-btn-sm', onClick: () => toggle(item) }, item.enabled ? '停用' : '启用'),
                  ),
                ),
              ),
            ),
          ),
      open
        ? h(
            Drawer,
            { title: '新建执行计划', onClose: () => setOpen(false) },
            h(
              'form',
              { onSubmit: submit },
              h(Field, { label: '名称' }, h('input', { value: name, onChange: (e: React.ChangeEvent<HTMLInputElement>) => setName(e.target.value), required: true, className: 'qa-input' })),
              h(Field, { label: '测试套件' }, h(QaSelect, { value: suiteId, onChange: (e: React.ChangeEvent<HTMLSelectElement>) => setSuiteId(e.target.value), className: 'qa-select' },
                h('option', { value: '' }, '选择测试套件'),
                ...suiteItems.map((suite) =>
                  h('option', { key: suite.id, value: suite.id }, `${suite.id} · ${suite.name}（${suite.kind === 'web' ? 'Web 套件' : '节点流套件'}）`),
                ),
              )),
              h(Field, { label: '执行环境（定时执行必选）' }, h(QaSelect, { value: scheduleEnv, onChange: (e: React.ChangeEvent<HTMLSelectElement>) => setScheduleEnv(e.target.value), className: 'qa-select' },
                h('option', { value: '' }, '选择执行环境'),
                ...envItems.map((env) => h('option', { key: env.id, value: env.id }, `${env.id} · ${env.name}`)),
              )),
              h(Field, { label: '执行时间（5 段 cron，如 0 9 * * 1-5）' }, h('input', { value: cron, onChange: (e: React.ChangeEvent<HTMLInputElement>) => setCron(e.target.value), className: 'qa-input' })),
              h(Field, { label: '启用' }, h('input', { type: 'checkbox', checked: enabled, onChange: (e: React.ChangeEvent<HTMLInputElement>) => setEnabled(e.target.checked) })),
              h('div', { className: 'qa-form-actions' }, h('button', { className: 'qa-btn qa-btn-primary', disabled: busy }, busy ? '保存中…' : '保存')),
            ),
          )
        : null,
    )
  }


  return {
    InterfacesTab,
    InterfaceInlineDebug,
    InterfaceDrawer,
    GenerateCasesDrawer,
    EnvironmentsTab,
    ApiOverviewPage,
    CoveragePage,
    DependencyGraphPage,
    BusinessFlowsPage,
    FixturesPage,
    SuitesPage,
    PlansPage,
  }
}
