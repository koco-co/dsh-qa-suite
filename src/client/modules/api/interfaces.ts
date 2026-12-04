/**
 * 接口资产管理视图：列表、导入、内联调试、详情抽屉与用例生成。
 */
import type React from 'react'
import type { ClientKit } from '../../kit.js'
import type { ApiItem, EnvItem, RunRecord, RunItem } from './types.js'
import { DEFAULT_IMPORT_PROMPT } from '../../prompts.js'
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
    AssertionsTable,
    CsvImportButton,
    buildInterfaceAiTask,
    buildScenarioAiTask,
  } = kit

  const rulesEditor = createRulesEditor(kit)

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
    const execute = async (): Promise<void> => {
      const bodyInvalid = validateBodyText(bodyText)
      if (bodyInvalid) {
        setBodyError(bodyInvalid)
        setRequestError(null)
        return
      }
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
                h('div', { className: 'qa-hint', style: { marginTop: 10 } }, `当前配置：断言 ${assertions.length} 条，变量提取 ${extracts.length} 条。`),
                h('div', { className: 'qa-hint' }, '断言与变量提取在上方「请求定义」中配置并保存；运行详情会展示每条断言的预期值与实际值，以及本次提取到的变量。'),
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
                h('button', { className: 'qa-btn qa-btn-primary', disabled: running || Boolean(bodyError), onClick: execute }, running ? '执行中…' : '执行'),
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
                  onChange: (event: React.ChangeEvent<HTMLTextAreaElement>) => setVariablesText(event.target.value),
                  placeholder: '{"username":"demo"}',
                }),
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

  return { InterfacesTab, InterfaceInlineDebug, InterfaceDrawer, GenerateCasesDrawer }
}
