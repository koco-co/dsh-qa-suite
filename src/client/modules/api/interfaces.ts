/**
 * 接口资产管理视图：列表、导入、内联调试、详情抽屉与用例生成。
 */
import type React from 'react'
import type { ClientKit } from '../../kit.js'
import type { ApiItem, EnvItem, RunRecord, RunItem } from './types.js'
import { DEFAULT_IMPORT_PROMPT } from '../../prompts.js'
import { createSummarySection } from '../../summary.js'
import { SOURCE_LABEL } from '../../workbench-config.js'
import type { DbConnectionItem } from '../db.js'
import {
  assertionDraftsOf,
  createRulesEditor,
  extractDraftsOf,
  validateRules,
  type AssertionDraft,
  type ExtractDraft,
  type RulesErrors,
} from '../../rules-editor.js'

/** 手工登记与编辑接口时可选用的 HTTP 方法（与 shared/entities.ts 的 HTTP_METHOD 对齐）。 */
const HTTP_METHOD_OPTIONS = ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'HEAD', 'OPTIONS'] as const

/** 「更多」动作菜单项的内联样式：宿主未提供菜单组件，按需在此维护。 */
const MENU_ITEM_STYLE: React.CSSProperties = {
  display: 'flex',
  alignItems: 'center',
  width: '100%',
  padding: '7px 10px',
  border: 0,
  borderRadius: 8,
  background: 'transparent',
  color: 'var(--dsw-alias-label-primary,#161616)',
  font: 'inherit',
  fontSize: 12.5,
  textAlign: 'left',
  cursor: 'pointer',
}

/** 导入记录（#120）：与宿主 importRecordSchema 同形，仅取页面需要的字段。 */
interface ImportRecordItem {
  id: string
  title: string
  version: string
  fileName: string
  source: 'openapi' | 'postman'
  imported: number
  enriched: number
  skippedExisting: number
  skipped: number
  cleanedMappings: number
  createdAt: string
  createdBy: 'human' | 'ai'
}

type BodyFieldParam = { name: string; in: string; type?: string; required?: boolean }

/** 顶层请求体字段（嵌套字段以 . 或 [] 标记，暂不做逐层校验）。 */
const topLevelBodyFields = (params: BodyFieldParam[] | undefined): BodyFieldParam[] =>
  (params ?? []).filter((param) => param.in === 'body' && !param.name.includes('.') && !param.name.includes('['))

const matchesParamType = (value: unknown, type: string | undefined): boolean => {
  if (!type) return true
  if (type === 'string') return typeof value === 'string'
  if (type === 'integer') return typeof value === 'number' && Number.isInteger(value)
  if (type === 'number') return typeof value === 'number' && Number.isFinite(value)
  if (type === 'boolean') return typeof value === 'boolean'
  if (type === 'array') return Array.isArray(value)
  if (type === 'object') return Boolean(value) && typeof value === 'object' && !Array.isArray(value)
  return true
}

/** 按 OpenAPI 导入的字段类型与必填标记生成提示（不阻断执行，避免部分更新被误判）。 */
export function bodyFieldWarnings(text: string, params: BodyFieldParam[] | undefined): string[] {
  const trimmed = text.trim()
  if (!trimmed.startsWith('{')) return []
  let parsed: unknown
  try {
    parsed = JSON.parse(trimmed)
  } catch {
    return []
  }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return []
  const record = parsed as Record<string, unknown>
  const warnings: string[] = []
  for (const param of topLevelBodyFields(params)) {
    const present = Object.prototype.hasOwnProperty.call(record, param.name)
    if (!present) {
      if (param.required) warnings.push(`缺少必填字段「${param.name}」`)
      continue
    }
    if (!matchesParamType(record[param.name], param.type)) warnings.push(`字段「${param.name}」应为 ${param.type}`)
  }
  return warnings
}

export function createInterfacesSection(kit: ClientKit) {
  const {
    React,
    h,
    useState,
    useEffect,
    call,
    useLoad,
    usePageAction,
    navigateWorkbench,
    qaConfirm,
    startTestModeAiTask,
    nowText,
    methodClass,
    jsonText,
    Badge,
    QaButton,
    QaSelect,
    QaModal,
    ErrorBanner,
    Drawer,
    DrawerSection,
    Kv,
    Empty,
    Field,
    StatCard,
    QaFilterBar,
    AssertionsTable,
    CsvImportButton,
    buildInterfaceAiTask,
    buildScenarioAiTask,
    QaTableFrame,
    QaPager,
    usePaged,
  } = kit

  const rulesEditor = createRulesEditor(kit)
  const summary = createSummarySection(kit)

  function InterfacesTab(): JSX.Element {
    const list = useLoad<{ items: ApiItem[] }>(() => call('/qa/api/interfaces'), [])
    const [showImport, setShowImport] = useState(false)
    usePageAction('api:import', () => setShowImport(true))
    /** #120：最近一次导入的摘要；关闭后仍可在导入历史里回看。 */
    const [importSummary, setImportSummary] = useState<ImportRecordItem | null>(null)
    const [historyOpen, setHistoryOpen] = useState(false)
    const [historyItems, setHistoryItems] = useState<ImportRecordItem[] | null>(null)
    const [historyError, setHistoryError] = useState<string | null>(null)
    const [historyLoading, setHistoryLoading] = useState(false)
    /** #124：列表行删除被引用拦下时用红色错误条展示，避免和普通提示混在一起。 */
    const [rowError, setRowError] = useState<string | null>(null)
    const openImportHistory = async (): Promise<void> => {
      setHistoryOpen(true)
      setHistoryError(null)
      setHistoryLoading(true)
      try {
        const data = (await call('/qa/api/imports?limit=50')) as { items?: ImportRecordItem[] }
        setHistoryItems(data.items ?? [])
      } catch (err) {
        setHistoryError(err instanceof Error ? err.message : String(err))
      } finally {
        setHistoryLoading(false)
      }
    }
    /** #124：列表行直接删除接口，引用检查与错误提示由宿主返回。 */
    const removeInterfaceRow = async (item: ApiItem): Promise<void> => {
      const confirmed = await qaConfirm(
        `删除接口「${item.name}」？删除后请求定义与错误码一并移除，已生成的用例与节点流不会被级联删除；若仍被引用，会提示你先处理。`,
        { title: '删除接口', confirmLabel: '删除接口', danger: true },
      )
      if (!confirmed) return
      setMessage(null)
      setRowError(null)
      try {
        await call(`/qa/api/interfaces/${encodeURIComponent(item.id)}`, { method: 'DELETE' })
        setMessage(`接口 ${item.id} 已删除`)
        list.reload()
      } catch (err) {
        setRowError(err instanceof Error ? err.message : String(err))
      }
    }

    /** 手工登记接口抽屉；编辑接口复用同一抽屉组件。 */
    const [createOpen, setCreateOpen] = useState(false)
    const [editingItem, setEditingItem] = useState<ApiItem | null>(null)
    /** 详情抽屉的刷新令牌：编辑保存后让详情重新拉取接口定义。 */
    const [detailVersion, setDetailVersion] = useState(0)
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
        const trimmedUrl = importUrl.trim()
        if (!trimmedUrl) {
          setImportUrlError('请填写在线文档地址')
          document.getElementById('qa-import-url-input')?.focus()
          return
        }
        let parsedUrl: URL | null = null
        try {
          parsedUrl = new URL(trimmedUrl)
        } catch {
          parsedUrl = null
        }
        if (!parsedUrl || (parsedUrl.protocol !== 'http:' && parsedUrl.protocol !== 'https:') || !parsedUrl.hostname) {
          setImportUrlError('请输入合法的文档地址，需以 http:// 或 https:// 开头')
          document.getElementById('qa-import-url-input')?.focus()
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

    /** #123：删除一条导入记录。只移除记录本身，已导入接口与产物文件都不动。 */
    const removeImportRecord = async (item: ImportRecordItem): Promise<void> => {
      const confirmed = await qaConfirm(
        `删除「${item.title || '未命名文档'}」这条导入记录？记录里的新增、补全数量会一并消失，但已经导入的接口与运行产物文件都不会被删除。`,
        { title: '删除导入记录', confirmLabel: '删除', danger: true },
      )
      if (!confirmed) return
      try {
        await call(`/qa/api/imports/${encodeURIComponent(item.id)}`, { method: 'DELETE' })
        setHistoryItems((items) => (items ?? []).filter((entry) => entry.id !== item.id))
        setImportSummary((current) => (current?.id === item.id ? null : current))
        setHistoryError(null)
      } catch (error) {
        setHistoryError(error instanceof Error ? error.message : String(error))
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
        // 摘要直接消费接口返回的数字，逐项展示新增/补全/已存在/跳过，避免前端二次推断。
        const record = data.record as ImportRecordItem | undefined
        setImportSummary(
          record ?? {
            id: 'local',
            title: String(data.title ?? ''),
            version: String(data.version ?? ''),
            fileName: fileName || '',
            source: 'openapi',
            imported: Number(data.imported ?? 0),
            enriched: Number(data.enriched ?? 0),
            skippedExisting: Number(data.skippedExisting ?? 0),
            skipped: Number(data.skipped ?? 0),
            cleanedMappings: Number(data.cleanedMappings ?? 0),
            createdAt: new Date().toISOString(),
            createdBy: 'human',
          },
        )
        setMessage(null)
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
    const pagedInterfaces = usePaged(filtered)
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
      importSummary
        ? h(summary.SummaryCard, {
            title: importSummary.imported > 0 ? '导入完成' : importSummary.enriched > 0 ? '导入完成（以补全为主）' : '导入完成，没有新增接口',
            subtitle: `${importSummary.title || '未命名文档'}${importSummary.version ? ` ${importSummary.version}` : ''}${importSummary.fileName ? ` · ${importSummary.fileName}` : ''} · ${nowText(importSummary.createdAt)}`,
            tone: importSummary.imported > 0 ? 'good' : importSummary.enriched > 0 ? 'good' : 'warn',
            metrics: [
              { label: '新增接口', value: importSummary.imported, tone: importSummary.imported > 0 ? 'good' : 'muted' },
              { label: '补全字段', value: importSummary.enriched },
              { label: '已存在', value: importSummary.skippedExisting, hint: '同方法同路径，未重复创建' },
              { label: '文档内跳过', value: importSummary.skipped, hint: '解析阶段未识别的条目' },
            ],
            notes:
              importSummary.imported === 0 && importSummary.skippedExisting > 0 && importSummary.enriched === 0
                ? ['本次文档里的接口均已登记，且没有可补全的字段；如需覆盖人工维护的内容，请在详情抽屉里手工修改。']
                : [],
            actions: [
              h('button', { key: 'history', className: 'qa-btn qa-btn-sm', onClick: () => { void openImportHistory() } }, '查看导入历史'),
              h('button', { key: 'skip', className: 'qa-btn qa-btn-sm', onClick: () => { setQuery(''); setMethodFilter(''); setModuleFilter(''); setSourceFilter(''); list.reload() } }, '刷新列表'),
            ],
            onClose: () => setImportSummary(null),
          })
        : null,
      rowError ? h('div', { className: 'qa-error', role: 'alert' }, rowError) : null,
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
            h('button', { className: 'qa-btn', onClick: () => setCreateOpen(true) }, '+ 新建接口'),
            h('button', { className: 'qa-btn', onClick: () => { void openImportHistory() } }, '导入历史'),
            h('button', { className: 'qa-btn qa-btn-primary', onClick: () => setShowImport(true) }, '导入接口'),
          ),
        ),
        h(
          QaFilterBar,
          // 窄屏收敛：搜索与三个下拉收进「筛选」按钮，操作按钮始终可见。
          { activeCount: [query, methodFilter, moduleFilter, sourceFilter].filter(Boolean).length },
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
          ? h(Empty, {
              text: '还没有接口',
              hint: '粘贴 OpenAPI 3 或 Postman Collection 导入，或手动登记后调试。',
              action: h(
                'div',
                { className: 'qa-row', style: { justifyContent: 'center', gap: 8 } },
                h(QaButton, { variant: 'primary', onClick: () => setCreateOpen(true) }, '+ 新建接口'),
                h(QaButton, { onClick: () => setShowImport(true) }, '导入接口'),
              ),
            })
          : filtered.length === 0
            ? h(Empty, { text: '没有匹配的接口，试试调整搜索或筛选条件。' })
            : h(
                QaTableFrame,
                {
                  tableId: 'api-interfaces',
                  className: 'qa-table',
                  columns: [
                    { label: '接口名称', width: '26%' },
                    { label: '方法 · 路径', width: '24%' },
                    { label: '模块', width: '12%' },
                    { label: '用例数', width: '8%', compact: true, align: 'center' },
                    { label: '更新时间', width: '12%', compact: true, align: 'right', optional: true },
                    { label: '操作', width: '18%', align: 'center' },
                  ],
                },
                h(
                  'tbody',
                  null,
                  pagedInterfaces.items.map((item: ApiItem) => {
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
                          h(QaButton, { size: 'sm', onClick: () => { void removeInterfaceRow(item) } }, '删除'),
                        ),
                      ),
                    )
                  }),
                ),
              ),
        h(QaPager, { page: pagedInterfaces.page, total: filtered.length, onPage: pagedInterfaces.setPage }),
        historyOpen
          ? h(
              Drawer,
              {
                title: '导入历史',
                subtitle: '按工作区隔离，仅展示当前工作区的导入记录。',
                onClose: () => setHistoryOpen(false),
              },
              historyError ? h(ErrorBanner, { error: historyError }) : null,
              historyLoading
                ? h('div', { className: 'qa-hint' }, '正在读取导入记录…')
                : (historyItems ?? []).length === 0
                  ? h(Empty, { text: '还没有导入记录', hint: '通过「导入接口」导入 OpenAPI / Postman 文档后，这里会保留每次的摘要。' })
                  : h(
                      'div',
                      { className: 'qa-stack', style: { gap: 10 } },
                      (historyItems ?? []).map((item) =>
                        h(summary.SummaryRow, {
                          key: item.id,
                          title: `${item.title || '未命名文档'}${item.version ? ` ${item.version}` : ''}`,
                          meta: `${nowText(item.createdAt)} · ${item.source === 'postman' ? 'Postman' : 'OpenAPI'}${item.fileName ? ` · ${item.fileName}` : ''}${item.createdBy === 'ai' ? ' · AI 触发' : ''}`,
                          metrics: [
                            { label: '新增', value: item.imported },
                            { label: '补全', value: item.enriched },
                            { label: '已存在', value: item.skippedExisting },
                            { label: '跳过', value: item.skipped },
                          ],
                          extra: h(
                            'div',
                            { className: 'qa-row', style: { justifyContent: 'flex-end' } },
                            h('button', { className: 'qa-btn qa-btn-sm', onClick: () => { setImportSummary(item); setHistoryOpen(false) } }, '在页面上查看'),
                            h('button', { className: 'qa-btn qa-btn-sm qa-btn-danger', onClick: () => { void removeImportRecord(item) } }, '删除'),
                          ),
                        }),
                      ),
                    ),
            )
          : null,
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
                        id: 'qa-import-url-input',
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
      detailId
        ? h(InterfaceDrawer, {
            apiId: detailId,
            refreshKey: detailVersion,
            onClose: () => setDetailId(null),
            onChanged: () => list.reload(),
            onEdit: (target: ApiItem) => setEditingItem(target),
            onDeleted: (target: ApiItem) => {
              setMessage(`接口 ${target.id} 已删除`)
              list.reload()
            },
          })
        : null,
      createOpen || editingItem
        ? h(InterfaceEditorDrawer, {
            mode: editingItem ? 'edit' : 'create',
            item: editingItem,
            modules,
            onClose: () => {
              setCreateOpen(false)
              setEditingItem(null)
            },
            onSaved: (text: string) => {
              setMessage(text)
              list.reload()
              setDetailVersion((version) => version + 1)
            },
          })
        : null,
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

  /**
   * 手工登记 / 编辑接口抽屉：新建调用 POST /qa/api/interfaces（宿主固定 source=manual、status=draft），
   * 编辑调用 PATCH /qa/api/interfaces/:id；校验一律使用行内 .qa-input-err / .qa-field-err。
   */
  function InterfaceEditorDrawer(props: {
    mode: 'create' | 'edit'
    item?: ApiItem | null
    modules: string[]
    onClose: () => void
    onSaved: (message: string) => void
  }): JSX.Element {
    /** edit 模式下带出接口定义；create 模式全部为空。 */
    const source = props.mode === 'edit' ? props.item ?? null : null
    const [name, setName] = useState(source?.name ?? '')
    const [method, setMethod] = useState(source?.method ?? 'GET')
    const [path, setPath] = useState(source?.path ?? '')
    const [module, setModule] = useState(source?.module ?? '')
    const [summary, setSummary] = useState(source?.summary ?? '')
    const [contentType] = useState(source?.contentType ?? 'application/json')
    const [headersText, setHeadersText] = useState(() => {
      const headers = source?.headers ?? {}
      return Object.keys(headers).length > 0 ? JSON.stringify(headers, null, 2) : ''
    })
    const [body, setBody] = useState(source?.body ?? '')
    const [saving, setSaving] = useState(false)
    const [error, setError] = useState<string | null>(null)
    const [fieldErrors, setFieldErrors] = useState<{ name?: string; method?: string; path?: string; headers?: string }>({})
    const moduleOptionsId = 'qa-interface-module-options'

    /** 解析请求头文本：空文本表示不设置请求头，返回字符串即校验错误。 */
    const parseHeaders = (): Record<string, string> | string => {
      const trimmed = headersText.trim()
      if (!trimmed) return {}
      let parsed: unknown
      try {
        parsed = JSON.parse(trimmed)
      } catch (err) {
        return `请求头不是合法 JSON：${err instanceof Error ? err.message : String(err)}`
      }
      if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return '请求头必须是 JSON 对象，例如 {"Authorization":"Bearer token"}'
      const headers: Record<string, string> = {}
      for (const [key, value] of Object.entries(parsed as Record<string, unknown>)) {
        if (typeof value !== 'string') return `请求头的 ${key} 必须是字符串`
        headers[key] = value
      }
      return headers
    }

    const validate = (): boolean => {
      const next: typeof fieldErrors = {}
      if (!name.trim()) next.name = '请填写接口名称'
      if (!method) next.method = '请选择请求方法'
      if (!path.trim()) next.path = '请填写接口路径'
      else if (!path.trim().startsWith('/')) next.path = '接口路径必须以 / 开头，例如 /api/products'
      const headers = parseHeaders()
      if (typeof headers === 'string') next.headers = headers
      setFieldErrors(next)
      return Object.keys(next).length === 0
    }

    const save = async (): Promise<void> => {
      setError(null)
      if (!validate()) return
      const headers = parseHeaders()
      if (typeof headers === 'string') return
      setSaving(true)
      try {
        const payload = {
          name: name.trim(),
          method,
          path: path.trim(),
          module: module.trim(),
          summary: summary.trim(),
          headers,
          body,
          contentType,
        }
        if (source) {
          await call(`/qa/api/interfaces/${encodeURIComponent(source.id)}`, { method: 'PATCH', body: JSON.stringify(payload) })
          props.onSaved(`接口 ${source.id} 已保存`)
        } else {
          // 宿主路由会固定写入 source='manual' 与 status='draft'，无需前端传来源。
          await call('/qa/api/interfaces', { method: 'POST', body: JSON.stringify(payload) })
          props.onSaved('接口已登记（来源：手工），可继续调试或生成用例')
        }
        props.onClose()
      } catch (err) {
        setError(err instanceof Error ? err.message : String(err))
      } finally {
        setSaving(false)
      }
    }

    return h(
      Drawer,
      {
        title: source ? '编辑接口' : '新建接口',
        subtitle: source ? `${source.id} · 手工维护接口定义` : '手动登记接口定义；保存后可调试、生成用例',
        wide: true,
        onClose: props.onClose,
      },
      h(ErrorBanner, { error }),
      h(
        'div',
        { className: 'qa-stack', style: { gap: 14 } },
        h(
          'div',
          { className: 'qa-field' },
          h('label', null, '接口名称 *'),
          h('input', {
            className: `qa-input${fieldErrors.name ? ' qa-input-err' : ''}`,
            value: name,
            onChange: (event: React.ChangeEvent<HTMLInputElement>) => {
              setName(event.target.value)
              if (fieldErrors.name) setFieldErrors((prev) => ({ ...prev, name: undefined }))
            },
            placeholder: '例如：查询商品列表',
            'aria-label': '接口名称',
          }),
          fieldErrors.name ? h('div', { className: 'qa-field-err' }, fieldErrors.name) : null,
        ),
        h(
          'div',
          { className: 'qa-row', style: { alignItems: 'flex-start', gap: 12 } },
          h(
            'div',
            { className: 'qa-field', style: { flex: '0 0 132px' } },
            h('label', null, '请求方法 *'),
            h(
              QaSelect,
              {
                className: 'qa-select',
                value: method,
                onChange: (event: React.ChangeEvent<HTMLSelectElement>) => {
                  setMethod(event.target.value)
                  if (fieldErrors.method) setFieldErrors((prev) => ({ ...prev, method: undefined }))
                },
                'aria-label': '请求方法',
              },
              HTTP_METHOD_OPTIONS.map((entry) => h('option', { key: entry, value: entry }, entry)),
            ),
            fieldErrors.method ? h('div', { className: 'qa-field-err' }, fieldErrors.method) : null,
          ),
          h(
            'div',
            { className: 'qa-field', style: { flex: '1 1 auto', minWidth: 0 } },
            h('label', null, '接口路径 *'),
            h('input', {
              className: `qa-input qa-mono${fieldErrors.path ? ' qa-input-err' : ''}`,
              value: path,
              onChange: (event: React.ChangeEvent<HTMLInputElement>) => {
                setPath(event.target.value)
                if (fieldErrors.path) setFieldErrors((prev) => ({ ...prev, path: undefined }))
              },
              placeholder: '/api/products',
              'aria-label': '接口路径',
            }),
            fieldErrors.path
              ? h('div', { className: 'qa-field-err' }, fieldErrors.path)
              : h('div', { className: 'qa-hint' }, '路径以 / 开头，执行时拼接到运行环境 baseUrl 之后。'),
          ),
        ),
        h(
          'div',
          { className: 'qa-field' },
          h('label', null, '所属模块'),
          h('input', {
            className: 'qa-input',
            value: module,
            list: moduleOptionsId,
            onChange: (event: React.ChangeEvent<HTMLInputElement>) => setModule(event.target.value),
            placeholder: '例如：商品 / 用户（可输入，也可从已有模块中选择）',
            'aria-label': '所属模块',
          }),
          h('datalist', { id: moduleOptionsId }, props.modules.map((entry) => h('option', { key: entry, value: entry }))),
          h('div', { className: 'qa-hint' }, '可从已有模块中选择，也可直接输入新模块名；留空时归入「默认」模块。'),
        ),
        h(
          'div',
          { className: 'qa-field' },
          h('label', null, '接口说明'),
          h('textarea', {
            className: 'qa-input qa-textarea',
            style: { minHeight: 72 },
            value: summary,
            onChange: (event: React.ChangeEvent<HTMLTextAreaElement>) => setSummary(event.target.value),
            placeholder: '简要说明接口用途、业务约束或前置条件',
          }),
        ),
        h(
          'div',
          { className: 'qa-field' },
          h('label', null, '请求头（JSON 对象，可选）'),
          h('textarea', {
            className: `qa-input qa-textarea qa-mono${fieldErrors.headers ? ' qa-input-err' : ''}`,
            style: { minHeight: 86 },
            value: headersText,
            onChange: (event: React.ChangeEvent<HTMLTextAreaElement>) => {
              setHeadersText(event.target.value)
              if (fieldErrors.headers) setFieldErrors((prev) => ({ ...prev, headers: undefined }))
            },
            placeholder: '{\n  "Authorization": "Bearer {{token}}"\n}',
          }),
          fieldErrors.headers
            ? h('div', { className: 'qa-field-err' }, fieldErrors.headers)
            : h('div', { className: 'qa-hint' }, '支持 {{变量}}，执行时按运行环境变量替换；留空表示不设置请求头。'),
        ),
        h(
          'div',
          { className: 'qa-field' },
          h('label', null, '请求体（原文，可选）'),
          h('textarea', {
            className: 'qa-input qa-textarea qa-mono',
            style: { minHeight: 120 },
            value: body,
            onChange: (event: React.ChangeEvent<HTMLTextAreaElement>) => setBody(event.target.value),
            placeholder: '{"product_id":"P-1001","quantity":1}',
          }),
          h('div', { className: 'qa-hint' }, '按原文保存与发送；JSON 建议保留合法结构，保存后可在「调试」标签继续调整。'),
        ),
        h(
          'div',
          { className: 'qa-row', style: { justifyContent: 'flex-end', gap: 8, marginTop: 4 } },
          h(QaButton, { onClick: props.onClose }, '取消'),
          h(QaButton, { variant: 'primary', disabled: saving, onClick: () => { void save() } }, saving ? '保存中…' : source ? '保存修改' : '登记接口'),
        ),
      ),
    )
  }

  /** 接口详情抽屉：只读信息 + 草稿确认 + 调试执行。 */
  function InterfaceDrawer(props: {
    apiId: string
    /** 外部编辑保存后递增，用于让详情重新拉取接口定义。 */
    refreshKey?: number
    onClose: () => void
    onChanged: () => void
    onEdit?: (item: ApiItem) => void
    onDeleted?: (item: ApiItem) => void
  }): JSX.Element {
    const detail = useLoad<{ item: ApiItem }>(() => call(`/qa/api/interfaces/${props.apiId}`), [props.apiId, props.refreshKey ?? 0])
    const envs = useLoad<{ items: EnvItem[] }>(() => call('/qa/api/environments'), [])
    const [environmentId, setEnvironmentId] = useState('')
    const [running, setRunning] = useState(false)
    const [confirming, setConfirming] = useState(false)
    const [actionError, setActionError] = useState<string | null>(null)
    const [execResult, setExecResult] = useState<RunRecord | null>(null)
    /** 执行前置校验：把问题定位到具体字段，避免点击后界面毫无反应。 */
    const [execFieldError, setExecFieldError] = useState<{ field: 'env' | 'headers' | 'variables' | 'body'; message: string } | null>(null)
    /** 右上角瞬时提示，用于告知「为什么没有执行」。 */
    const [execNotice, setExecNotice] = useState<string | null>(null)
    /** 执行结束后结果区高亮 2 秒，帮助用户定位到刚产生的记录。 */
    const [execFlash, setExecFlash] = useState(false)
    const [execCopied, setExecCopied] = useState(false)
    const envRowRef = React.useRef<HTMLDivElement | null>(null)
    const headersAreaRef = React.useRef<HTMLTextAreaElement | null>(null)
    const variablesAreaRef = React.useRef<HTMLTextAreaElement | null>(null)
    const bodyAreaRef = React.useRef<HTMLTextAreaElement | null>(null)
    const resultAnchorRef = React.useRef<HTMLDivElement | null>(null)
    const flashTimerRef = React.useRef<number | null>(null)
    const [dataRowsText, setDataRowsText] = useState('')
    const [dataBusy, setDataBusy] = useState(false)
    const [dataResult, setDataResult] = useState<{
      summary: { total: number; passed: number; failed: number }
      rows: Array<{ index: number; name: string; runId: string; status: string; statusCode: number | null; ms: number; error: string | null }>
    } | null>(null)
    const [tab, setTab] = useState<'doc' | 'debug' | 'cases'>('doc')
    const cases = useLoad<{ items: Array<{ id: string; title: string; priority: string; status: string; updatedAt: string; interfaceId?: string | null }> }>(() => call('/qa/api/cases'), [props.apiId])
    const linkedCases = (cases.data?.items ?? []).filter((entry) => entry.interfaceId === props.apiId)
    /** 引用本接口的节点流，供「按场景生成用例」选择场景。 */
    const scenarios = useLoad<{ items: Array<{ id: string; name: string; steps?: Array<{ interfaceId?: string | null }> }> }>(() => call('/qa/api/scenarios'), [])
    const relatedScenarios = (scenarios.data?.items ?? []).filter((entry) => (entry.steps ?? []).some((step) => step.interfaceId === props.apiId))
    /** 调试请求覆盖项：请求头 / 请求体 / 变量以文本编辑，执行时覆盖接口定义。 */
    const [headersText, setHeadersText] = useState('{}')
    const [bodyText, setBodyText] = useState('')
    const [variablesText, setVariablesText] = useState('{}')
    const [requestError, setRequestError] = useState<string | null>(null)
    const [bodyError, setBodyError] = useState<string | null>(null)
    const [savingBody, setSavingBody] = useState(false)
    /** 文档标签的断言与变量提取编辑草稿，保存后写入接口定义。 */
    const [assertionDrafts, setAssertionDrafts] = useState<AssertionDraft[]>([])
    const [extractDrafts, setExtractDrafts] = useState<ExtractDraft[]>([])
    const [rulesErrors, setRulesErrors] = useState<RulesErrors | null>(null)
    const [rulesMessage, setRulesMessage] = useState<string | null>(null)
    const [rulesSaving, setRulesSaving] = useState(false)
    const [headersError, setHeadersError] = useState<string | null>(null)
    const [headersMessage, setHeadersMessage] = useState<string | null>(null)
    const [headersSaving, setHeadersSaving] = useState(false)
    /** 详情页动作区：生成用例、按场景生成、更多菜单与删除确认。 */
    const [generateInterfaceOpen, setGenerateInterfaceOpen] = useState(false)
    const [generateScenario, setGenerateScenario] = useState<{ id: string; name: string } | null>(null)
    const [scenarioPickerOpen, setScenarioPickerOpen] = useState(false)
    const [moreOpen, setMoreOpen] = useState(false)
    const [actionMessage, setActionMessage] = useState<string | null>(null)
    const moreRef = React.useRef<HTMLDivElement | null>(null)
    useEffect(() => {
      if (!moreOpen) return undefined
      const onMouseDown = (event: MouseEvent): void => {
        const node = moreRef.current
        if (node && event.target instanceof Node && node.contains(event.target)) return
        setMoreOpen(false)
      }
      document.addEventListener('mousedown', onMouseDown)
      return () => document.removeEventListener('mousedown', onMouseDown)
    }, [moreOpen])
    useEffect(() => {
      const current = detail.data?.item
      if (!current) return
      setHeadersText(JSON.stringify(current.headers ?? {}, null, 2))
      const definedBody = (current.body ?? '').trim()
      if (definedBody) {
        let pretty = definedBody
        try {
          pretty = JSON.stringify(JSON.parse(definedBody), null, 2)
        } catch {
          pretty = definedBody
        }
        setBodyText(pretty)
      } else {
        const bodyParams = (current.params ?? []).filter((param) => param.in === 'body')
        setBodyText(bodyParams.length > 0 ? JSON.stringify(Object.fromEntries(bodyParams.map((param) => [param.name, ''])), null, 2) : '')
      }
      setVariablesText('{}')
      setRequestError(null)
      setBodyError(null)
      setAssertionDrafts(assertionDraftsOf(current.assertions))
      setExtractDrafts(extractDraftsOf(current.extracts))
      setRulesErrors(null)
      setRulesMessage(null)
      setHeadersError(null)
      setHeadersMessage(null)
    }, [detail.data?.item?.id])

    /** 仅当文本看起来是 JSON（以 { 或 [ 开头）时才校验，普通文本请求体保持原样发送。 */
    const validateBodyText = (text: string): string | null => {
      const trimmed = text.trim()
      if (!trimmed || (!trimmed.startsWith('{') && !trimmed.startsWith('['))) return null
      try {
        JSON.parse(trimmed)
        return null
      } catch (err) {
        return `请求体不是合法 JSON：${err instanceof Error ? err.message : String(err)}`
      }
    }

    const formatBodyText = (): void => {
      const trimmed = bodyText.trim()
      if (!trimmed) {
        setBodyError(null)
        return
      }
      try {
        setBodyText(JSON.stringify(JSON.parse(trimmed), null, 2))
        setBodyError(null)
      } catch (err) {
        setBodyError(`请求体不是合法 JSON，无法格式化：${err instanceof Error ? err.message : String(err)}`)
      }
    }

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
    /** 执行结束后把结果区滚到可视范围并高亮 2 秒。 */
    const revealResult = (): void => {
      window.setTimeout(() => {
        const anchor = resultAnchorRef.current
        if (!anchor) return
        anchor.scrollIntoView({ block: 'nearest', behavior: 'smooth' })
        setExecFlash(true)
        if (flashTimerRef.current) window.clearTimeout(flashTimerRef.current)
        flashTimerRef.current = window.setTimeout(() => setExecFlash(false), 2000)
      }, 40)
    }
    /** 把校验失败的字段滚动到可视位置并聚焦，用户能立刻改。 */
    const focusExecField = (field: 'env' | 'headers' | 'variables' | 'body'): void => {
      const target =
        field === 'env'
          ? envRowRef.current
          : field === 'headers'
            ? headersAreaRef.current
            : field === 'variables'
              ? variablesAreaRef.current
              : bodyAreaRef.current
      if (!target) return
      target.scrollIntoView({ block: 'center', behavior: 'smooth' })
      if (target instanceof HTMLTextAreaElement) target.focus()
      else target.querySelector('button')?.focus()
    }
    /** 点击执行的统一前置校验：返回第一处问题，没有问题时返回 null。 */
    const validateExecInput = (): { field: 'env' | 'headers' | 'variables' | 'body'; message: string } | null => {
      if (!environmentId) {
        return { field: 'env', message: '请先选择运行环境：请求地址由环境 baseUrl 拼接，未选环境无法确定目标地址。' }
      }
      for (const [field, text, label] of [
        ['headers', headersText, '请求头'],
        ['variables', variablesText, '变量'],
      ] as const) {
        try {
          parseOverrideObject(text, label)
        } catch (err) {
          return { field, message: err instanceof Error ? err.message : String(err) }
        }
      }
      const bodyInvalid = validateBodyText(bodyText)
      if (bodyInvalid) return { field: 'body', message: bodyInvalid }
      return null
    }
    const execute = async (): Promise<void> => {
      const issue = validateExecInput()
      if (issue) {
        setExecFieldError(issue)
        setExecNotice(issue.message)
        setRequestError(null)
        if (issue.field === 'body') setBodyError(issue.message)
        focusExecField(issue.field)
        return
      }
      setExecFieldError(null)
      setExecNotice(null)
      setBodyError(null)
      setRunning(true)
      setActionError(null)
      setRequestError(null)
      setExecCopied(false)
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
        revealResult()
      } catch (err) {
        setRequestError(err instanceof Error ? err.message : String(err))
        revealResult()
      } finally {
        setRunning(false)
      }
    }

    /** 右上角提示 4 秒后自动收起，避免遮挡操作。 */
    useEffect(() => {
      if (!execNotice) return
      const timer = window.setTimeout(() => setExecNotice(null), 4000)
      return () => { window.clearTimeout(timer) }
    }, [execNotice])

    /** 复制本次执行的失败信息，便于贴到缺陷或对话里。 */
    const copyExecError = async (): Promise<void> => {
      const failed = (execResult?.assertions ?? [])
        .filter((entry) => !entry.passed)
        .map((entry) => `断言 ${entry.name ?? entry.type ?? ''}：期望 ${String(entry.expected ?? '—')}，实际 ${String(entry.actual ?? '—')}${entry.message ? `（${entry.message}）` : ''}`)
      const text =
        [execResult?.error, requestError, ...failed].filter((line): line is string => Boolean(line && String(line).trim())).join('\n') ||
        '本次执行没有可复制的错误信息。'
      try {
        await navigator.clipboard.writeText(text)
        setExecCopied(true)
        setExecNotice('已复制错误信息')
        window.setTimeout(() => setExecCopied(false), 2000)
      } catch {
        setExecNotice('浏览器未允许写入剪贴板，请手动选择错误文本复制。')
      }
    }

    /** 把调试区当前请求体保存为接口定义，供批量运行与节点流执行复用。 */
    const saveInterfaceBody = async (): Promise<void> => {
      const bodyInvalid = validateBodyText(bodyText)
      if (bodyInvalid) {
        setBodyError(bodyInvalid)
        setActionError(null)
        return
      }
      setSavingBody(true)
      setActionError(null)
      try {
        await call(`/qa/api/interfaces/${props.apiId}`, { method: 'PATCH', body: JSON.stringify({ body: bodyText.trim() }) })
        detail.reload()
        props.onChanged()
      } catch (err) {
        setActionError(err instanceof Error ? err.message : String(err))
      } finally {
        setSavingBody(false)
      }
    }

    /** 从 JSON 响应体提取叶子字段（最多 24 项），供一键生成断言或变量提取规则。 */
    const extractJsonLeaves = (raw: string | undefined): Array<{ path: string; varName: string; value: unknown; display: string }> => {
      if (!raw || !raw.trim()) return []
      let parsed: unknown
      try {
        parsed = JSON.parse(raw)
      } catch {
        return []
      }
      const out: Array<{ path: string; varName: string; value: unknown; display: string }> = []
      const walk = (node: unknown, path: string, keyHint: string, depth: number): void => {
        if (out.length >= 24 || depth > 5) return
        if (node === null || typeof node === 'string' || typeof node === 'number' || typeof node === 'boolean') {
          if (path === '$') return
          const safeVar = keyHint.replace(/[^A-Za-z0-9_]/g, '_').replace(/^(\d)/, '_$1') || 'val'
          const display = typeof node === 'string' ? `"${node.length > 48 ? `${node.slice(0, 48)}…` : node}"` : String(node)
          out.push({ path, varName: safeVar, value: node, display })
          return
        }
        if (Array.isArray(node)) {
          if (node.length > 0) walk(node[0], `${path}[0]`, `${keyHint || 'item'}_0`, depth + 1)
          return
        }
        if (typeof node === 'object') {
          for (const [k, v] of Object.entries(node as Record<string, unknown>)) {
            if (out.length >= 24) break
            const seg = /^[A-Za-z_][A-Za-z0-9_]*$/.test(k) ? `.${k}` : `["${k}"]`
            walk(v, `${path}${seg}`, k, depth + 1)
          }
        }
      }
      walk(parsed, '$', '', 0)
      return out
    }

    const [adoptNotice, setAdoptNotice] = useState<string | null>(null)
    const [adoptingKey, setAdoptingKey] = useState<string | null>(null)

    const adoptAssertionFromResponse = async (path: string, value: unknown): Promise<void> => {
      if (!item) return
      const key = `assert:${path}`
      setAdoptingKey(key)
      setAdoptNotice(null)
      try {
        const nextAssertions = [
          ...(item.assertions ?? []),
          { type: 'json_path' as const, path, expected: value },
        ]
        await call(`/qa/api/interfaces/${props.apiId}`, {
          method: 'PATCH',
          body: JSON.stringify({ assertions: nextAssertions }),
        })
        setAdoptNotice(`已添加断言：${path} == ${JSON.stringify(value)}`)
        detail.reload()
        props.onChanged()
      } catch (err) {
        setActionError(err instanceof Error ? err.message : String(err))
      } finally {
        setAdoptingKey(null)
      }
    }

    const adoptExtractFromResponse = async (path: string, varName: string): Promise<void> => {
      if (!item) return
      const key = `extract:${path}`
      setAdoptingKey(key)
      setAdoptNotice(null)
      try {
        const existingNames = new Set((item.extracts ?? []).map((e) => e.name))
        let finalName = varName
        let suffix = 2
        while (existingNames.has(finalName)) {
          finalName = `${varName}_${suffix}`
          suffix += 1
        }
        const nextExtracts = [
          ...(item.extracts ?? []),
          { name: finalName, from: 'json_path' as const, path },
        ]
        await call(`/qa/api/interfaces/${props.apiId}`, {
          method: 'PATCH',
          body: JSON.stringify({ extracts: nextExtracts }),
        })
        setAdoptNotice(`已添加变量提取：{{${finalName}}} ← ${path}`)
        detail.reload()
        props.onChanged()
      } catch (err) {
        setActionError(err instanceof Error ? err.message : String(err))
      } finally {
        setAdoptingKey(null)
      }
    }

    /** 校验并保存断言与变量提取：写入接口定义，调试、批量执行与节点流执行共用。 */
    const saveRules = async (): Promise<void> => {
      const validation = validateRules({ assertions: assertionDrafts, extracts: extractDrafts })
      setRulesErrors(validation.errors)
      setRulesMessage(null)
      if (!validation.ok) return
      setRulesSaving(true)
      setActionError(null)
      try {
        await call(`/qa/api/interfaces/${props.apiId}`, {
          method: 'PATCH',
          body: JSON.stringify({ assertions: validation.values.assertions, extracts: validation.values.extracts }),
        })
        setRulesMessage('断言与变量提取已保存')
        detail.reload()
        props.onChanged()
      } catch (err) {
        setActionError(err instanceof Error ? err.message : String(err))
      } finally {
        setRulesSaving(false)
      }
    }

    /** 把文档标签的请求头文本保存为接口定义，供批量运行与节点流执行复用。 */
    const saveHeaders = async (): Promise<void> => {
      setHeadersError(null)
      setHeadersMessage(null)
      let headers: Record<string, string> | undefined
      try {
        headers = parseOverrideObject(headersText, '请求头')
      } catch (err) {
        setHeadersError(err instanceof Error ? err.message : String(err))
        return
      }
      if (!headers) {
        setHeadersError('请求头不能为空；如需清空请填写 {}。')
        return
      }
      setHeadersSaving(true)
      setActionError(null)
      try {
        await call(`/qa/api/interfaces/${props.apiId}`, { method: 'PATCH', body: JSON.stringify({ headers }) })
        setHeadersMessage('请求头已保存')
        detail.reload()
        props.onChanged()
      } catch (err) {
        setHeadersError(err instanceof Error ? err.message : String(err))
      } finally {
        setHeadersSaving(false)
      }
    }

    /** 复制接口路径到剪贴板，供联调或粘贴到其他工具。 */
    const copyPath = async (): Promise<void> => {
      if (!item) return
      setMoreOpen(false)
      try {
        if (navigator.clipboard?.writeText) {
          await navigator.clipboard.writeText(item.path)
        } else {
          const helper = document.createElement('textarea')
          helper.value = item.path
          helper.style.position = 'fixed'
          helper.style.opacity = '0'
          document.body.appendChild(helper)
          helper.select()
          const copied = document.execCommand('copy')
          helper.remove()
          if (!copied) throw new Error('浏览器未授权剪贴板写入')
        }
        setActionMessage('已复制接口路径')
        setActionError(null)
      } catch (err) {
        setActionMessage(null)
        setActionError(`复制失败：${err instanceof Error ? err.message : String(err)}`)
      }
    }

    const removeInterface = async (): Promise<void> => {
      if (!item) return
      setMoreOpen(false)
      const confirmed = await qaConfirm(`删除接口「${item.name}」？删除后其请求定义与错误码一并移除，已生成的用例与节点流不会被级联删除；若仍有用例或节点流引用它，会提示你先处理。`, {
        title: '删除接口',
        confirmLabel: '删除接口',
        danger: true,
      })
      if (!confirmed) return
      setActionError(null)
      try {
        await call(`/qa/api/interfaces/${encodeURIComponent(item.id)}`, { method: 'DELETE' })
        props.onDeleted?.(item)
        props.onClose()
      } catch (err) {
        setActionError(`删除失败：${err instanceof Error ? err.message : String(err)}`)
      }
    }

    /** 按场景生成用例：仅有一个关联节点流时直接打开生成弹窗，多个时先让用户选择。 */
    const openScenarioGenerate = (): void => {
      setMoreOpen(false)
      setActionError(null)
      if (scenarios.loading) {
        setActionError('正在加载节点流，请稍后再试。')
        return
      }
      if (relatedScenarios.length === 0) {
        setActionError('该接口还没有被任何节点流引用；先在「业务流程」页把接口编排为节点流，再按场景生成用例。')
        return
      }
      if (relatedScenarios.length === 1) {
        setGenerateScenario({ id: relatedScenarios[0].id, name: relatedScenarios[0].name })
      } else {
        setScenarioPickerOpen(true)
      }
    }

    const confirmButton = isDraft
      ? h('button', { className: 'qa-btn qa-btn-primary', disabled: confirming, onClick: confirmItem }, confirming ? '确认中…' : '确认')
      : null
    const assertions = item?.assertions ?? []
    const extracts = item?.extracts ?? []
    const bodyFields = topLevelBodyFields(item?.params)
    const bodyWarnings = bodyFieldWarnings(bodyText, item?.params)
    const requestParams = (item?.params ?? []).filter((param) => param.in !== 'body')
    const responseExamples = item?.responseExamples ?? []
    const responseFields = item?.responseFields ?? []
    type ErrorCodeEntry = { code?: string | number; status?: number; description?: string; message?: string; reason?: string }
    const errorCodes = ((item as (ApiItem & { errorCodes?: ErrorCodeEntry[] }) | null)?.errorCodes ?? []).slice(0, 20)

    return h(
      React.Fragment,
      null,
      h(
      Drawer,
      {
        title: item ? `${item.id} 接口详情` : '接口详情',
        subtitle: item ? `${item.method} ${item.path}` : props.apiId,
        wide: true,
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
              { className: 'qa-row', style: { justifyContent: 'space-between', alignItems: 'center', gap: 8, flexWrap: 'wrap' } },
              h(
                'nav',
                {
                  'aria-label': '面包屑',
                  style: { display: 'flex', alignItems: 'center', gap: 6, fontSize: 12, color: 'var(--dsw-alias-label-secondary,#70696b)', flexWrap: 'wrap' },
                },
                h(
                  'button',
                  { type: 'button', style: { border: 0, background: 'transparent', padding: 0, color: 'inherit', font: 'inherit', cursor: 'pointer' }, onClick: props.onClose },
                  '接口管理',
                ),
                h('span', { 'aria-hidden': 'true' }, '/'),
                h('span', null, item.module || '默认'),
                h('span', { 'aria-hidden': 'true' }, '/'),
                h('span', { className: 'qa-mono', style: { color: 'var(--dsw-alias-label-primary,#161616)' } }, `${item.method} ${item.path}`),
              ),
              h(QaButton, { size: 'sm', onClick: props.onClose }, '← 返回接口列表'),
            ),
            execNotice ? h('div', { className: 'qa-toast qa-toast-error qa-toast-right', role: 'alert' }, execNotice) : null,
            h(
              'div',
              { className: 'qa-panel', style: { padding: '12px 14px', marginTop: 4 } },
              h(
                'div',
                { className: 'qa-row', style: { alignItems: 'center', gap: 10, flexWrap: 'wrap' } },
                h('span', { className: `qa-method qa-method-${methodClass(item.method)}` }, item.method),
                h('span', { className: 'qa-mono', style: { fontSize: 14, fontWeight: 600, wordBreak: 'break-all' } }, item.path),
                h('span', { style: { fontSize: 14, fontWeight: 600 } }, item.name),
              ),
              h(
                'div',
                { className: 'qa-row', style: { alignItems: 'center', gap: 12, marginTop: 6, flexWrap: 'wrap' } },
                h('span', { className: 'qa-hint', style: { margin: 0 } }, `所属模块：${item.module || '默认'}`),
                h('span', { className: 'qa-hint', style: { margin: 0 } }, `来源：${item.source ? SOURCE_LABEL[item.source] ?? item.source : '—'}`),
                h('span', { className: 'qa-hint', style: { margin: 0 } }, `更新时间：${nowText(item.updatedAt)}`),
                h(Badge, { status: item.status }),
              ),
              h(
                'div',
                { className: 'qa-row', style: { alignItems: 'center', justifyContent: 'space-between', gap: 10, marginTop: 10, flexWrap: 'wrap' } },
                h(
                  'div',
                  { className: 'qa-row', style: { gap: 8, flexWrap: 'wrap' } },
                  h(QaButton, { variant: 'primary', onClick: () => setGenerateInterfaceOpen(true) }, '生成用例'),
                  h(QaButton, { onClick: openScenarioGenerate }, '按场景生成用例'),
                  props.onEdit ? h(QaButton, { onClick: () => props.onEdit?.(item) }, '编辑接口') : null,
                  h(
                    'div',
                    { ref: moreRef, style: { position: 'relative' } },
                    h(QaButton, { onClick: () => setMoreOpen((open) => !open), title: '更多操作' }, '更多 ▾'),
                    moreOpen
                      ? h(
                          'div',
                          {
                            role: 'menu',
                            style: {
                              position: 'absolute',
                              top: 'calc(100% + 4px)',
                              left: 0,
                              zIndex: 30,
                              minWidth: 168,
                              padding: 4,
                              borderRadius: 10,
                              background: 'var(--dsw-alias-bg-overlay,#fff)',
                              border: '.5px solid var(--dsw-alias-border-l1,#e9e9e9)',
                              boxShadow: '0 8px 24px rgba(0,0,0,.12)',
                            },
                          },
                          h('button', { type: 'button', role: 'menuitem', style: MENU_ITEM_STYLE, onClick: () => { void copyPath() } }, '复制接口路径'),
                          h('button', { type: 'button', role: 'menuitem', style: { ...MENU_ITEM_STYLE, color: 'var(--dsw-alias-label-danger,#c62828)' }, onClick: () => { void removeInterface() } }, '删除接口'),
                        )
                      : null,
                  ),
                ),
                h(
                  'div',
                  { className: 'qa-row', style: { alignItems: 'center', gap: 8 }, ref: envRowRef },
                  h('span', { className: 'qa-hint', style: { margin: 0 } }, '运行环境'),
                  h(
                    QaSelect,
                    { className: 'qa-select', value: environmentId, onChange: (event: React.ChangeEvent<HTMLSelectElement>) => { setEnvironmentId(event.target.value); if (execFieldError?.field === 'env') setExecFieldError(null) }, 'aria-label': '运行环境' },
                    h('option', { value: '' }, '不使用环境'),
                    (envs.data?.items ?? []).map((env) => h('option', { key: env.id, value: env.id }, `${env.id} ${env.name}`)),
                  ),
                ),
                execFieldError?.field === 'env' ? h('div', { className: 'qa-field-err', style: { marginTop: 6 } }, execFieldError.message) : null,
              ),
              actionMessage ? h('div', { className: 'qa-hint', style: { marginTop: 8 } }, actionMessage) : null,
            ),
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
              h(
                Field,
                { label: '请求头（JSON 对象）' },
                h('textarea', {
                  value: headersText,
                  rows: 3,
                  className: headersError ? 'qa-input-err' : undefined,
                  onChange: (event: React.ChangeEvent<HTMLTextAreaElement>) => {
                    setHeadersText(event.target.value)
                    setHeadersError(null)
                    setHeadersMessage(null)
                  },
                  placeholder: '{"Authorization":"Bearer {{token}}"}',
                }),
                headersError ? h('div', { className: 'qa-field-err' }, headersError) : null,
                h(
                  'div',
                  { className: 'qa-row', style: { gap: 8, marginTop: 6, alignItems: 'center' } },
                  h('button', { type: 'button', className: 'qa-btn qa-btn-sm', disabled: headersSaving, onClick: () => { void saveHeaders() } }, headersSaving ? '保存中…' : '保存请求头'),
                  h('span', { className: 'qa-hint' }, '支持 {{变量}}，如 Authorization: Bearer {{token}}。'),
                  headersMessage ? h('span', { className: 'qa-success' }, headersMessage) : null,
                ),
              ),
              h('div', { className: 'qa-hint', style: { marginTop: 6 } }, '请求体'),
              h(
                'dl',
                { className: 'qa-kv', style: { marginTop: 4 } },
                h(Kv, { label: '内容类型' }, h('span', { className: 'qa-mono' }, item.contentType ?? 'application/json')),
              ),
              (item.formData ?? []).length > 0
                ? h(
                    'div',
                    { style: { marginTop: 6 } },
                    h('div', { className: 'qa-hint' }, '表单字段'),
                    h(
                      'ul',
                      { style: { margin: '4px 0 0 18px', padding: 0 } },
                      (item.formData ?? []).slice(0, 30).map((field) =>
                        h(
                          'li',
                          { key: field.name },
                          h('span', { className: 'qa-mono' }, field.name),
                          field.type === 'file' ? '（文件）' : '（文本）',
                          field.required ? '必填' : '可选',
                        ),
                      ),
                    ),
                  )
                : null,
              item.body && item.body.trim()
                ? h('pre', { className: 'qa-code' }, item.body)
                : h('div', { className: 'qa-hint' }, '该接口未配置请求体；可在「调试」标签编辑后保存为接口请求体，节点流执行时会自动发送。'),
              (item.contentType ?? '').includes('multipart/form-data')
                ? h('div', { className: 'qa-hint', style: { marginTop: 6 } }, '文件字段的值在调试请求体中填写本机绝对路径（单个文件不超过 5MB），例如 {"file":"/tmp/avatar.png"}；执行时按 multipart/form-data 上传，路径不会入库。')
                : null,
              (item.contentType ?? '').includes('x-www-form-urlencoded')
                ? h('div', { className: 'qa-hint', style: { marginTop: 6 } }, '表单字段在调试请求体中按 JSON 对象填写，例如 {"username":"demo","password":"pass"}，执行时按 application/x-www-form-urlencoded 发送。')
                : null,
              h(
                'div',
                { style: { marginTop: 14 } },
                rulesEditor.renderRules({
                  drafts: { assertions: assertionDrafts, extracts: extractDrafts },
                  errors: rulesErrors,
                  onChange: (next) => {
                    setAssertionDrafts(next.assertions)
                    setExtractDrafts(next.extracts)
                    setRulesErrors(null)
                    setRulesMessage(null)
                  },
                }),
              ),
              h(
                'div',
                { className: 'qa-row', style: { marginTop: 10, alignItems: 'center' } },
                h('button', { type: 'button', className: 'qa-btn qa-btn-primary', disabled: rulesSaving, onClick: () => { void saveRules() } }, rulesSaving ? '保存中…' : '保存断言与提取'),
                rulesMessage ? h('span', { className: 'qa-success' }, rulesMessage) : null,
              ),
              h('div', { className: 'qa-hint', style: { marginTop: 6 } }, '保存后对接口调试、批量执行与节点流执行生效；节点流步骤未单独配置时沿用此处的断言与提取规则。'),
            ),
            ),
            h(
              'div',
              { style: { display: tab === 'doc' ? undefined : 'none' } },
              h(
                DrawerSection,
                { title: '响应说明' },
                item.docSource
                  ? h(
                      'dl',
                      { className: 'qa-kv' },
                      h(Kv, { label: '来源文档' }, item.docSource.title),
                      item.docSource.version ? h(Kv, { label: '文档版本' }, item.docSource.version) : null,
                      item.docSource.fileName ? h(Kv, { label: '文件名' }, h('span', { className: 'qa-mono' }, item.docSource.fileName)) : null,
                    )
                  : h('div', { className: 'qa-hint' }, '手工登记的接口没有来源文档信息。'),
                h('div', { className: 'qa-hint', style: { marginTop: 10 } }, '请求参数（路径 / 查询 / 请求头）'),
                requestParams.length > 0
                  ? h(
                      'ul',
                      { style: { margin: '4px 0 0 18px', padding: 0 } },
                      requestParams.slice(0, 30).map((param) =>
                        h(
                          'li',
                          { key: `${param.in}:${param.name}` },
                          h('span', { className: 'qa-mono' }, param.name),
                          `（${param.in === 'path' ? '路径' : param.in === 'query' ? '查询' : '请求头'}）`,
                          param.required ? '必填' : '可选',
                          param.type ? `，类型 ${param.type}` : '',
                        ),
                      ),
                    )
                  : h('div', { className: 'qa-hint' }, item.source === 'manual' ? '手工接口未登记参数。' : '文档未解析到路径 / 查询 / 请求头参数。'),
                h('div', { className: 'qa-hint', style: { marginTop: 10 } }, '响应字段'),
                responseFields.length > 0
                  ? h('div', { className: 'qa-hint' }, responseFields.slice(0, 40).join('、') + (responseFields.length > 40 ? ' 等' : ''))
                  : h('div', { className: 'qa-hint' }, '文档未解析到响应字段。'),
                h('div', { className: 'qa-hint', style: { marginTop: 10 } }, '响应示例'),
                responseExamples.length > 0
                  ? responseExamples.map((example, index) =>
                      h(
                        'div',
                        { key: `example-${index}`, style: { marginTop: 6 } },
                        h('div', { className: 'qa-hint' }, `示例 ${index + 1}`),
                        h('pre', { className: 'qa-code' }, example),
                      ),
                    )
                  : h('div', { className: 'qa-hint' }, '文档未提供 2xx 响应示例；可切到「调试」查看真实响应。'),
                h('div', { className: 'qa-hint', style: { marginTop: 10 } }, '错误码'),
                errorCodes.length > 0
                  ? h(
                      'ul',
                      { style: { margin: '4px 0 0 18px', padding: 0 } },
                      errorCodes.map((entry, index) =>
                        h(
                          'li',
                          { key: `${entry.code ?? entry.status ?? index}` },
                          h('span', { className: 'qa-mono' }, entry.status && entry.code && String(entry.code) !== String(entry.status) ? `${entry.status} · ${entry.code}` : String(entry.status ?? entry.code ?? '—')),
                          entry.description || entry.message || entry.reason ? `：${entry.description ?? entry.message ?? entry.reason}` : '',
                        ),
                      ),
                    )
                  : h(
                      'div',
                      { className: 'qa-hint' },
                      item.source === 'manual'
                        ? '手工登记的接口暂未提供错误码定义；可在「调试」中执行异常用例后查看真实状态码。'
                        : '接口文档未解析到错误码定义；可参考响应示例与「调试」返回的状态码。',
                    ),
                h('div', { className: 'qa-hint', style: { marginTop: 10 } }, `当前配置：断言 ${assertions.length} 条，变量提取 ${extracts.length} 条。`),
                h('div', { className: 'qa-hint' }, '断言与变量提取在上方「请求定义」中配置并保存；运行详情会展示每条断言的预期值与实际值，以及本次提取到的变量。'),
              ),
            ),
            h(
              'div',
              { style: { display: tab === 'debug' ? undefined : 'none' } },
              h(
                DrawerSection,
                { title: '调试工作台' },
              h(
                'div',
                { className: 'qa-split-workbench' },
                h(
                  'div',
                  { className: 'qa-split-pane' },
              h(
                'div',
                { className: 'qa-row', style: { alignItems: 'center', justifyContent: 'space-between', gap: 8, flexWrap: 'wrap' } },
                h(
                  'span',
                  { className: 'qa-hint', style: { margin: 0 } },
                  `运行环境：${environmentId ? (envs.data?.items ?? []).find((env) => env.id === environmentId)?.name ?? environmentId : '未选择（使用接口相对路径）'}`,
                ),
                h('button', { className: 'qa-btn qa-btn-primary', disabled: running || Boolean(bodyError), onClick: () => { void execute() } }, running ? '执行中…' : '执行'),
              ),
              execFieldError && execFieldError.field !== 'env' ? h('div', { className: 'qa-field-err' }, execFieldError.message) : null,
              running ? h('div', { className: 'qa-hint', style: { margin: 0 } }, '正在发送请求，完成后会自动定位到结果区…') : null,
              h('div', { className: 'qa-hint' }, '运行环境在详情顶部统一选择；切换后调试与数据驱动执行都会使用该环境。'),
              h('div', { className: 'qa-hint' }, '接口 path 拼到环境 baseUrl 后，变量以 {{name}} 替换；路径参数 {name} 可用同名变量填充；执行结果写入运行记录。'),
              h(
                Field,
                { label: '请求头（JSON，覆盖接口定义）' },
                h('textarea', {
                  value: headersText,
                  rows: 3,
                  ref: headersAreaRef,
                  className: execFieldError?.field === 'headers' ? 'qa-input-err' : undefined,
                  onChange: (event: React.ChangeEvent<HTMLTextAreaElement>) => { setHeadersText(event.target.value); if (execFieldError?.field === 'headers') setExecFieldError(null) },
                  placeholder: '{"token":"demo"}',
                }),
                execFieldError?.field === 'headers' ? h('div', { className: 'qa-field-err' }, execFieldError.message) : null,
              ),
              h(
                Field,
                { label: '请求体（JSON / 文本，可空）' },
                h('textarea', {
                  value: bodyText,
                  rows: 4,
                  ref: bodyAreaRef,
                  className: bodyError ? 'qa-input-err' : undefined,
                  onChange: (event: React.ChangeEvent<HTMLTextAreaElement>) => {
                    setBodyText(event.target.value)
                    setBodyError(validateBodyText(event.target.value))
                  },
                  placeholder: '{"product_id":"P-1001","quantity":1}',
                }),
                bodyError ? h('div', { className: 'qa-field-err' }, bodyError) : null,
                bodyFields.length > 0
                  ? h(
                      'div',
                      { className: 'qa-hint' },
                      `接口字段：${bodyFields
                        .slice(0, 12)
                        .map((param) => `${param.name}${param.required ? '（必填）' : ''}${param.type ? `：${param.type}` : ''}`)
                        .join('、')}${bodyFields.length > 12 ? ' 等' : ''}`,
                    )
                  : null,
                bodyWarnings.length > 0 ? h('div', { className: 'qa-field-warn' }, bodyWarnings.join('；')) : null,
              ),
              h(
                Field,
                { label: '变量（JSON，可选）' },
                h('textarea', {
                  value: variablesText,
                  rows: 2,
                  ref: variablesAreaRef,
                  className: execFieldError?.field === 'variables' ? 'qa-input-err' : undefined,
                  onChange: (event: React.ChangeEvent<HTMLTextAreaElement>) => { setVariablesText(event.target.value); if (execFieldError?.field === 'variables') setExecFieldError(null) },
                  placeholder: '{"username":"demo"}',
                }),
                execFieldError?.field === 'variables' ? h('div', { className: 'qa-field-err' }, execFieldError.message) : null,
              ),
              h(
                'div',
                { className: 'qa-row', style: { justifyContent: 'space-between', alignItems: 'center' } },
                h('span', { className: 'qa-hint' }, '调试请求体默认带出接口定义；修改后可保存回接口，批量运行与节点流执行都会复用。'),
                h(
                  'div',
                  { className: 'qa-row', style: { gap: 8 } },
                  h(
                    'button',
                    { type: 'button', className: 'qa-btn qa-btn-sm', disabled: !bodyText.trim(), onClick: formatBodyText },
                    '格式化 JSON',
                  ),
                  h(
                    'button',
                    { type: 'button', className: 'qa-btn qa-btn-sm', disabled: savingBody || Boolean(bodyError), onClick: () => { void saveInterfaceBody() } },
                    savingBody ? '保存中…' : '保存为接口请求体',
                  ),
                ),
              ),
              requestError ? h('div', { className: 'qa-error' }, requestError) : null,
              h('div', { className: 'qa-hint' }, '请求体按原始文本发送（JSON 建议格式化）；请求头 / 变量为空时沿用接口定义与环境变量。'),
              (item?.contentType ?? '').includes('multipart/form-data')
                ? h('div', { className: 'qa-hint' }, '当前接口为 multipart/form-data：请求体填 JSON 对象，文件字段值为本机绝对路径（≤5MB），例如 {"file":"/tmp/a.png","note":"hello"}。')
                : null,
              (item?.contentType ?? '').includes('x-www-form-urlencoded')
                ? h('div', { className: 'qa-hint' }, '当前接口为 x-www-form-urlencoded：请求体填 JSON 对象，执行时按表单字段发送。')
                : null,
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
                ),
                h(
                  'div',
                  { className: 'qa-split-pane qa-split-pane-resp' },
              running
                ? h('div', { className: 'qa-exec-box qa-exec-running', ref: resultAnchorRef }, h('span', { className: 'qa-hint', style: { margin: 0 } }, '正在执行请求…'))
                : null,
              requestError
                ? h(
                    'div',
                    { className: `qa-exec-box qa-exec-failed${execFlash ? ' qa-exec-flash' : ''}`, ref: resultAnchorRef },
                    h(
                      'div',
                      { className: 'qa-row', style: { alignItems: 'center', justifyContent: 'space-between', gap: 8 } },
                      h('span', null, '执行失败'),
                      h('button', { type: 'button', className: 'qa-btn qa-btn-sm', onClick: () => { void copyExecError() } }, execCopied ? '已复制' : '复制错误'),
                    ),
                    h('div', { className: 'qa-error' }, requestError),
                    h('div', { className: 'qa-hint' }, '可先确认运行环境地址与请求头 / 变量是否符合接口要求，再重新执行。'),
                  )
                : null,
              !running && execResult
                ? (() => {
                    const leaves = extractJsonLeaves(execResult.response?.bodyPreview)
                    return h(
                      'div',
                      { className: `qa-exec-box${execResult.status === 'passed' ? ' qa-exec-passed' : ' qa-exec-failed'}${execFlash ? ' qa-exec-flash' : ''}`, ref: resultAnchorRef },
                      h(
                        'div',
                        { className: 'qa-row', style: { alignItems: 'center', gap: 8, justifyContent: 'space-between' } },
                        h(
                          'div',
                          { className: 'qa-row', style: { alignItems: 'center', gap: 8, flexWrap: 'wrap' } },
                          h('span', { className: 'qa-mono' }, `${execResult.request.method} ${execResult.request.url}`),
                          h('span', { className: 'qa-mono' }, `${execResult.response?.status ?? '—'} · ${execResult.response?.ms ?? 0}ms`),
                          h(Badge, { status: execResult.status }),
                        ),
                        execResult.status === 'passed'
                          ? null
                          : h('button', { type: 'button', className: 'qa-btn qa-btn-sm', onClick: () => { void copyExecError() } }, execCopied ? '已复制' : '复制错误'),
                      ),
                      execResult.error ? h('div', { className: 'qa-error' }, execResult.error) : null,
                      adoptNotice ? h('div', { className: 'qa-hint', style: { color: 'var(--dsw-alias-state-success-primary, #16a34a)' } }, adoptNotice) : null,
                      h(AssertionsTable, { items: execResult.assertions ?? [] }),
                      h(
                        'div',
                        { className: 'qa-hint' },
                        `提取变量：${Object.keys(execResult.extracted ?? {}).length > 0 ? Object.entries(execResult.extracted ?? {}).map(([key, value]) => `${key}=${value}`).join('，') : '无'}`,
                      ),
                      leaves.length > 0
                        ? h(
                            'div',
                            { className: 'qa-resp-picks' },
                            h(
                              'div',
                              { className: 'qa-resp-picks-head' },
                              h('span', null, `响应字段速采（${leaves.length}）`),
                              h('span', { className: 'qa-hint', style: { margin: 0, fontSize: 11 } }, '一键写入接口断言或变量提取'),
                            ),
                            h(
                              'div',
                              { className: 'qa-resp-picks-list' },
                              leaves.map((leaf) =>
                                h(
                                  'div',
                                  { key: leaf.path, className: 'qa-resp-pick-row' },
                                  h(
                                    'div',
                                    { className: 'qa-resp-pick-meta', title: `${leaf.path} = ${leaf.display}` },
                                    h('span', { className: 'qa-resp-pick-path' }, leaf.path),
                                    h('span', { className: 'qa-resp-pick-val' }, leaf.display),
                                  ),
                                  h(
                                    'div',
                                    { className: 'qa-resp-pick-actions' },
                                    h(
                                      'button',
                                      {
                                        type: 'button',
                                        className: 'qa-btn qa-btn-sm',
                                        disabled: adoptingKey !== null,
                                        title: `添加断言 ${leaf.path} == ${leaf.display}`,
                                        onClick: () => { void adoptAssertionFromResponse(leaf.path, leaf.value) },
                                      },
                                      adoptingKey === `assert:${leaf.path}` ? '保存…' : '+ 断言',
                                    ),
                                    h(
                                      'button',
                                      {
                                        type: 'button',
                                        className: 'qa-btn qa-btn-sm',
                                        disabled: adoptingKey !== null,
                                        title: `提取为变量 {{${leaf.varName}}}`,
                                        onClick: () => { void adoptExtractFromResponse(leaf.path, leaf.varName) },
                                      },
                                      adoptingKey === `extract:${leaf.path}` ? '保存…' : '+ 提取',
                                    ),
                                  ),
                                ),
                              ),
                            ),
                          )
                        : null,
                      h('pre', { className: 'qa-code' }, execResult.response?.bodyPreview ? execResult.response.bodyPreview.slice(0, 4000) : '（空响应体）'),
                    )
                  })()
                : null,
              !running && !execResult && !requestError
                ? h('div', { className: 'qa-exec-box', ref: resultAnchorRef }, h('div', { className: 'qa-hint', style: { margin: 0 } }, '在左侧配置请求并点击「执行」，响应体、断言结果与一键字段采纳会实时显示在这里。'))
                : null,
                ),
              ),
              ),
            ),
            h(
              'div',
              { style: { display: tab === 'cases' ? undefined : 'none' } },
              h(
                DrawerSection,
                { title: `关联用例（${linkedCases.length}）` },
                h(
                  'div',
                  { className: 'qa-row', style: { justifyContent: 'space-between', alignItems: 'center', gap: 8, marginBottom: 8, flexWrap: 'wrap' } },
                  h('span', { className: 'qa-hint', style: { margin: 0 } }, '用例由 AI 生成或手工新建后与本接口关联，可在「测试用例」页统一维护。'),
                  h(
                    'div',
                    { className: 'qa-row', style: { gap: 8 } },
                    h(QaButton, { size: 'sm', variant: 'primary', onClick: () => setGenerateInterfaceOpen(true) }, '生成用例'),
                    h(
                      QaButton,
                      {
                        size: 'sm',
                        onClick: () => {
                          props.onClose()
                          navigateWorkbench('testsuite', 'cases')
                        },
                      },
                      '在测试用例页查看',
                    ),
                  ),
                ),
                linkedCases.length === 0
                  ? h(Empty, {
                      text: '还没有关联用例，回接口列表点「生成用例」，或在「测试用例」页手工新建后关联本接口。',
                      action: h(QaButton, { size: 'sm', variant: 'primary', onClick: () => setGenerateInterfaceOpen(true) }, '生成用例'),
                    })
                  : h(
                      'table',
                      { className: 'qa-table' },
                      h('thead', null, h('tr', null, h('th', null, '用例编号'), h('th', null, '标题'), h('th', null, '优先级'), h('th', null, '状态'), h('th', null, '操作'))),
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
                            h(
                              'td',
                              null,
                              h(
                                'button',
                                {
                                  type: 'button',
                                  className: 'qa-btn qa-btn-sm',
                                  onClick: () => {
                                    props.onClose()
                                    navigateWorkbench('testsuite', 'cases')
                                  },
                                },
                                '查看',
                              ),
                            ),
                          ),
                        ),
                      ),
                    ),
              ),
            ),
          )
        : h(Empty, { text: detail.loading ? '加载中…' : '加载不到接口详情。' }),
      ),
      generateInterfaceOpen && item
        ? h(GenerateCasesDrawer, {
            target: 'interface',
            targetId: item.id,
            targetName: item.name,
            onClose: () => {
              setGenerateInterfaceOpen(false)
              detail.reload()
              props.onChanged()
            },
          })
        : null,
      generateScenario
        ? h(GenerateCasesDrawer, {
            target: 'scenario',
            targetId: generateScenario.id,
            targetName: generateScenario.name,
            onClose: () => setGenerateScenario(null),
          })
        : null,
      scenarioPickerOpen
        ? h(
            QaModal,
            {
              title: '选择生成用例的节点流',
              description: `${item ? `${item.method} ${item.path}` : props.apiId} 被以下节点流引用，选择后进入生成用例流程。`,
              onClose: () => setScenarioPickerOpen(false),
              footer: h(
                'div',
                { className: 'qa-row', style: { justifyContent: 'flex-end' } },
                h(QaButton, { onClick: () => setScenarioPickerOpen(false) }, '取消'),
              ),
            },
            relatedScenarios.length === 0
              ? h(Empty, { text: '没有引用本接口的节点流。' })
              : h(
                  'div',
                  { className: 'qa-stack', style: { gap: 8 } },
                  relatedScenarios.map((entry) =>
                    h(
                      'button',
                      {
                        key: entry.id,
                        type: 'button',
                        className: 'qa-card',
                        style: { textAlign: 'left', cursor: 'pointer', padding: '10px 12px' },
                        onClick: () => {
                          setScenarioPickerOpen(false)
                          setGenerateScenario({ id: entry.id, name: entry.name })
                        },
                      },
                      h('div', { style: { fontWeight: 600 } }, entry.name),
                      h('div', { className: 'qa-hint' }, entry.id),
                    ),
                  ),
                ),
          )
        : null,
    )
  }

  /** 「生成用例」弹窗（复刻视频布局）：AI 自动分析测试范围 + 预执行环境 + 可选项目数据库。 */
  function GenerateCasesDrawer(props: { target: 'interface' | 'scenario'; targetId: string; targetName: string; onClose: () => void }): JSX.Element {
    const [envId, setEnvId] = useState('')
    const [dbId, setDbId] = useState('')
    /** 「AI 自动分析测试范围」开关：默认开启，关闭后跳过范围分析与覆盖核对。 */
    const [analyzeScope, setAnalyzeScope] = useState(true)
    const [aiBusy, setAiBusy] = useState(false)
    const [aiError, setAiError] = useState<string | null>(null)
    const envs = useLoad<{ items: EnvItem[] }>(() => call('/qa/api/environments'), [])
    const dbs = useLoad<{ items: DbConnectionItem[] }>(() => call('/qa/api/db/connections'), [])
    /** #102：生成用例自动应用当前工作区已确认的最新团队规范。 */
    const specs = useLoad<{ items: Array<Record<string, any>> }>(() => call('/qa/api/case-specs?status=confirmed'), [])
    const envItems = envs.data?.items ?? []
    const dbItems = dbs.data?.items ?? []
    const teamSpec = (specs.data?.items ?? [])[0] ?? null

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
          analyzeScope ? '- 测试范围分析：开启（先核对文档与已有覆盖，整理范围后再生成）' : '- 测试范围分析：跳过（不执行范围分析与覆盖率核对，直接生成）',
        ].join('\n')
        /** 后端与宿主工具均未提供 analyzeScope 参数，这里通过 AI 任务指令把开关语义传下去。 */
        const scopeInstruction = analyzeScope
          ? [
              '',
              '4. **测试范围分析**（已开启）：先核对接口文档、请求参数与已有关联用例，整理本次测试范围（正常 / 边界 / 异常 / 安全），再按该范围生成用例草稿；结果汇总需注明本次覆盖范围与未覆盖点。',
            ].join('\n')
          : [
              '',
              '4. **测试范围分析**（已跳过）：不要执行接口分析、范围整理与覆盖率核对，直接依据当前接口 / 节点流定义生成用例草稿；结果汇总需注明本次未执行测试范围分析。',
            ].join('\n')
        await startTestModeAiTask({
          ...baseTask,
          instruction: `${baseTask.instruction}${scopeInstruction}`,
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
          analyzeScope ? '接口分析 → 自动整理测试范围 → 用例生成 → 预执行验证' : '用例生成 → 预执行验证（已跳过接口分析与范围整理）',
        ),
        h(
          'div',
          { className: 'qa-hint', style: { paddingBottom: 8, borderBottom: '.5px solid var(--dsw-alias-border-l1,#e9e9e9)' } },
          teamSpec
            ? `团队用例规范：${String(teamSpec.id)}（v${String(teamSpec.version)}）${teamSpec.title ? ` · ${String(teamSpec.title)}` : ''}；本次生成按「团队规范优先、内置兜底」的字段级规则执行，结果将记录规范编号与版本。`
            : '团队用例规范：当前工作区未配置已确认的规范，本次生成按内置规范执行（结果规范来源记为内置规范）。',
        ),
        h(
          'div',
          { style: { display: 'flex', flexDirection: 'column', gap: 6 } },
          h(
            'div',
            { className: 'qa-row', style: { alignItems: 'center', justifyContent: 'space-between', gap: 12 } },
            h('strong', { style: { fontSize: 13.5, color: 'var(--dsw-alias-label-primary,#161616)' } }, 'AI 自动分析测试范围'),
            h(
              'button',
              {
                type: 'button',
                role: 'switch',
                'aria-checked': analyzeScope,
                'aria-label': 'AI 自动分析测试范围',
                className: `qa-switch${analyzeScope ? ' qa-switch-on' : ''}`,
                onClick: () => setAnalyzeScope((enabled) => !enabled),
              },
              h('span', { className: 'qa-switch-thumb' }),
            ),
          ),
          h(
            'div',
            { className: 'qa-hint', style: { margin: 0 } },
            analyzeScope
              ? '开启后，AI 先核对接口文档与已有覆盖并整理测试范围（正常 / 边界 / 异常 / 安全），再生成用例草稿并支持按所选环境预执行。'
              : '已关闭范围分析：AI 跳过接口分析与覆盖核对，直接依据当前定义生成用例草稿，结果汇总会注明未执行测试范围分析。',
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
            envItems.map((item) => h('option', { key: item.id, value: item.id }, `${item.id} · ${item.name} · ${item.baseUrl}`)),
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
            dbItems.map((item) => h('option', { key: item.id, value: item.id }, `${item.id} · ${item.name}（${item.kind ?? 'sqlite'}）`)),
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

  return { InterfacesTab, InterfaceInlineDebug, InterfaceDrawer, GenerateCasesDrawer }
}
