/**
 * dsh-qa-suite 功能测试模块（概览、需求文档、测试点、用例、功能模块、业务规则、澄清、覆盖率审计、知识沉淀、业务分析、变更影响与回归）。
 */
import type React from 'react'
import type { ClientKit } from '../kit.js'
import type { AiSessionTask } from '../prompts.js'
import { KIND_LABEL, CATEGORY_LABEL, STATUS_LABEL } from '../workbench-config.js'
import type { DefectRecord } from './defect.js'

interface OverviewData {
  counts: Record<string, number>
  recentRuns?: any[]
  [key: string]: any
}

interface DocItem {
  id: string
  title: string
  source?: string
  content?: string
  summary?: string
  updatedAt?: string
  meta?: { createdAt: string; updatedAt: string }
  [key: string]: any
}

interface TestPointItem {
  id: string
  docId?: string | null
  moduleId?: string | null
  title: string
  category?: string
  priority?: string
  status: string
  reviewStatus?: string
  description?: string
  updatedAt?: string
  meta?: { createdAt: string; updatedAt: string }
  [key: string]: any
}

interface CaseItem {
  id: string
  title: string
  kind: string
  status: string
  reviewStatus?: string
  priority?: string
  moduleId?: string | null
  testPointId?: string | null
  interfaceId?: string | null
  precondition?: string
  steps?: any[]
  expected?: string
  updatedAt?: string
  meta?: { createdAt: string; updatedAt: string }
  [key: string]: any
}

interface FunctionModuleItem {
  id: string
  name: string
  description?: string
  owner?: string
  status?: string
  updatedAt?: string
  meta?: { createdAt: string; updatedAt: string }
  [key: string]: any
}

interface BusinessRuleItem {
  id: string
  moduleId?: string | null
  title: string
  content?: string
  status: string
  source?: string
  updatedAt?: string
  meta?: { createdAt: string; updatedAt: string }
  [key: string]: any
}

interface ClarificationItem {
  id: string
  moduleId?: string | null
  title: string
  detail?: string
  status: string
  answer?: string
  updatedAt?: string
  meta?: { createdAt: string; updatedAt: string }
  [key: string]: any
}

interface GitCommitItem {
  hash: string
  date: string
  author: string
  subject: string
}

interface SourceOverviewItem {
  repo: string
  branch: string
  status: string[]
  commits: GitCommitItem[]
}

interface ExperienceItem {
  id: string
  title: string
  content: string
  tags: string[]
  meta: { createdAt: string; updatedAt: string; createdBy?: string }
}

interface RunRecord {
  id: string
  kind: string
  status: string
  startedAt: string
  finishedAt?: string | null
  durationMs?: number | null
  error?: string | null
  request: { method: string; url: string }
  meta?: { createdAt: string; updatedAt: string }
  [key: string]: any
}

export function createFunctionalModule(kit: ClientKit) {
  const {
    React,
    h,
    useState,
    useEffect,
    useCallback,
    call,
    useLoad,
    useAutoRefresh,
    usePageAction,
    requestPageAction,
    navigateWorkbench,
    startTestModeAiTask,
    qaConfirm,
    downloadFile,
    nowText,
    formatMs,
    shortRepoPath,
    runStatusLabel,
    statusMeta,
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
    ProgressRow,
    RunDrawer,
    buildRequirementOrganizeTask,
    buildFailureTriageAiTask,
    buildSourceAiTask,
  } = kit

  function OverviewTab(): JSX.Element {
    const overview = useLoad<OverviewData>(() => call('/qa/api/overview'), [])
    const docs = useLoad<{ items: DocItem[] }>(() => call('/qa/api/docs'), [])
    const clarifications = useLoad<{ items: Array<{ id: string; moduleId: string | null; status: string }> }>(() => call('/qa/api/clarifications'), [])
    const [recordsOpen, setRecordsOpen] = useState(false)
    const [aiBusy, setAiBusy] = useState(false)
    const [aiError, setAiError] = useState<string | null>(null)
    const [aiSessionId, setAiSessionId] = useState<string | null>(null)
    const counts = overview.data?.counts
    const progress = overview.data?.progress
    const modules = overview.data?.modules ?? []
    const recentRuns = overview.data?.recentRuns ?? []
    const docItems = docs.data?.items ?? []
    const openClarifications = counts?.openClarifications ?? 0
    const draftRules = progress ? progress.rules.total - progress.rules.confirmed : 0
    const draftTps = progress ? progress.testpoints.total - progress.testpoints.confirmed : 0
    const draftCases = progress ? progress.cases.total - progress.cases.confirmed : 0
    const failedRuns = recentRuns.filter((item) => item.status === 'failed' || item.status === 'error')
    const clarificationByModule = new Map<string, number>()
    for (const item of clarifications.data?.items ?? []) {
      if (item.status !== 'open' || !item.moduleId) continue
      clarificationByModule.set(item.moduleId, (clarificationByModule.get(item.moduleId) ?? 0) + 1)
    }
    const card = (label: string, value: number | undefined, hint: string): JSX.Element =>
      h('div', { className: 'qa-card' }, h('h3', null, label), h('div', { className: 'qa-num' }, value === undefined ? '—' : value), h('div', { className: 'qa-hint' }, hint))
    const refreshAll = (): void => {
      overview.reload()
      docs.reload()
      clarifications.reload()
    }
    const organize = async (): Promise<void> => {
      setAiBusy(true)
      setAiError(null)
      setAiSessionId(null)
      try {
        const task = await buildRequirementOrganizeTask()
        const sessionId = await startTestModeAiTask(task)
        setAiSessionId(sessionId)
      } catch (cause) {
        setAiError(cause instanceof Error ? cause.message : String(cause))
      } finally {
        setAiBusy(false)
      }
    }
    const startFreeTestChat = async (): Promise<void> => {
      setAiBusy(true)
      setAiError(null)
      setAiSessionId(null)
      try {
        const latestFailed = failedRuns[0]
        const task: AiSessionTask = latestFailed
          ? buildFailureTriageAiTask(latestFailed)
          : {
              title: '请结合当前工作区测试资产协助完成以下测试任务：',
              skill: 'qa-requirement-design',
              instruction: [
                '请依据 `qa-requirement-design` 技能的工作流协助处理，具体要求如下：',
                '',
                '1. **资产复用**：优先结合当前工作区已有的文档、规则、测试点与接口资产进行分析。',
                '2. **草稿沉淀**：涉及新增规则、测试点或用例时，统一以草稿形式写入，等待人工确认。',
                '',
                '测试目标：（请补充具体任务，例如：将新需求拆解为测试点、为登录接口设计异常用例或排查某次运行报错）',
              ].join('\n'),
              context: [
                `- 当前资产：需求文档 ${counts?.docs ?? 0} 份、功能模块 ${counts?.functionModules ?? 0} 个、业务规则 ${counts?.businessRules ?? 0} 条、测试点 ${counts?.testpoints ?? 0} 个、接口 ${counts?.interfaces ?? 0} 个`,
              ].join('\n'),
            }
        const sessionId = await startTestModeAiTask(task)
        setAiSessionId(sessionId)
      } catch (cause) {
        setAiError(cause instanceof Error ? cause.message : String(cause))
      } finally {
        setAiBusy(false)
      }
    }
    return h(
      'div',
      { className: 'qa-grid', style: { gridTemplateColumns: '1fr' } },
      h(ErrorBanner, { error: overview.error ?? aiError }),
      h(PageHead, {
        title: '快速开始',
        subtitle: '聚焦功能测试全流程：从需求文档拆解业务规则、测试点与功能用例，并在下方查看当前设计进度。',
        actions: [
          h(QaButton, { key: 'refresh', size: 'sm', onClick: refreshAll, title: '重新拉取功能测试资产与文档' }, '刷新'),
          h(QaButton, {
            key: 'organize',
            size: 'sm',
            onClick: () => { void organize() },
            disabled: aiBusy,
            title: '新开测试模式会话并预填提示词，把需求文档拆解为业务规则与测试点草稿',
          }, aiBusy ? '准备中…' : '整理需求'),
          h(QaButton, { key: 'records', size: 'sm', onClick: () => setRecordsOpen(true), title: '查看最近的需求文档与整理结果' }, '需求整理记录'),
          h(QaNavButton, { key: 'knowledge', moduleId: 'testsuite', pageId: 'knowledge', size: 'sm' }, '知识库'),
          h(QaNavButton, { key: 'testpoints', moduleId: 'testsuite', pageId: 'testpoints', size: 'sm', variant: 'primary' }, '查看测试点'),
        ],
      }),
      aiSessionId ? h('div', { className: 'qa-hint' }, '已打开测试模式新会话并预填好提示词，你可以在输入框审阅或补充要求后发送。') : null,
      h(QuickStartGrid, {
        cards: [
          { title: '录入需求文档', tag: '项目文档', desc: '上传 Word/Markdown 或粘贴 PRD，沉淀为功能测试设计的统一依据。', cta: '前往项目文档 →', onClick: () => navigateWorkbench('testsuite', 'docs') },
          { title: '整理需求与测试点', tag: '测试模式', desc: '携带需求上下文进入测试模式，由你确认后生成业务规则与测试点草稿。', cta: '打开测试模式 →', disabled: aiBusy, onClick: () => { void organize() } },
          { title: '维护与评审用例', tag: '测试设计', desc: '按功能模块管理测试用例步骤与预期结果，完成草稿评审与确认。', cta: '进入测试用例 →', onClick: () => navigateWorkbench('testsuite', 'cases') },
          { title: '代码变更与回归', tag: '代码分析', desc: '结合提交记录评估受影响模块，快速梳理需要重点回归的范围。', cta: '查看变更影响 →', onClick: () => navigateWorkbench('testsuite', 'change-impact') },
        ],
      }),
      h('h2', { className: 'qa-section-heading' }, '测试概览'),
      h(
        'div',
        { className: 'qa-grid' },
        card('来源文档', counts?.docs, '项目文档中的 PRD / 接口说明'),
        card('功能模块', counts?.functionModules, '按业务域拆分的功能模块'),
        card('业务规则', counts?.businessRules, '按模块维护的核心业务规则'),
        card('测试点', counts?.testpoints, '从需求与规则拆出的验证点'),
      ),
      h(
        'div',
        { className: 'qa-dash-grid' },
        h(
          'div',
          { className: 'qa-panel' },
          h('div', { className: 'qa-panel-head' }, h('h3', null, '测试设计进度')),
          h(
            'div',
            { className: 'qa-progress-body' },
            progress
              ? [
                  h(ProgressRow, { key: 'rules', label: '已确认业务规则', current: progress.rules.confirmed, total: progress.rules.total }),
                  h(ProgressRow, { key: 'tps', label: '已确认测试点', current: progress.testpoints.confirmed, total: progress.testpoints.total }),
                  h(ProgressRow, { key: 'cases', label: '已确认测试用例', current: progress.cases.confirmed, total: progress.cases.total }),
                ]
              : h(Empty, { text: '加载中…' }),
          ),
        ),
        h(
          'div',
          { className: 'qa-panel' },
          h(
            'div',
            { className: 'qa-panel-head qa-followup-panel-head' },
            h('h3', null, '需要跟进'),
            h(QaNavButton, { moduleId: 'api', pageId: 'reports', size: 'sm' }, '查看测试报告'),
          ),
          h(
            'div',
            { style: { padding: '14px 18px 16px', display: 'flex', flexDirection: 'column', gap: 14 } },
            h(
              'div',
              { style: { display: 'grid', gridTemplateColumns: 'repeat(2, minmax(0, 1fr))', gap: 10 } },
              [
                { label: '待确认测试点', count: draftTps, moduleId: 'testsuite', pageId: 'testpoints' },
                { label: '待确认用例', count: draftCases, moduleId: 'testsuite', pageId: 'cases' },
                { label: '草稿业务规则', count: draftRules, moduleId: 'testsuite', pageId: 'business-rules' },
                { label: '待澄清事项', count: openClarifications, moduleId: 'testsuite', pageId: 'clarifications' },
              ].map((metric) =>
                h(
                  'button',
                  {
                    key: metric.label,
                    type: 'button',
                    onClick: () => navigateWorkbench(metric.moduleId, metric.pageId),
                    style: {
                      border: '.5px solid var(--dsw-alias-border-l2,#e5e7eb)',
                      borderRadius: 12,
                      background: 'var(--dsw-alias-bg-layer-1,#fafafa)',
                      padding: '10px 14px',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      cursor: 'pointer',
                      font: 'inherit',
                      textAlign: 'left',
                    },
                  },
                  h('span', { style: { fontSize: 13, color: 'var(--dsw-alias-label-secondary,#555)' } }, metric.label),
                  h('strong', { style: { fontSize: 16, fontWeight: 600, color: metric.count > 0 ? 'var(--dsw-alias-state-business-primary,#d97757)' : 'var(--dsw-alias-label-primary,#161616)' } }, String(metric.count)),
                ),
              ),
            ),
            failedRuns.length > 0
              ? h(
                  'div',
                  { style: { display: 'flex', flexDirection: 'column', gap: 6, borderTop: '.5px solid var(--dsw-alias-border-l1,#eceef2)', paddingTop: 10 } },
                  h('div', { style: { fontSize: 12.5, fontWeight: 500, color: 'var(--dsw-alias-label-secondary,#555)' } }, `最近失败运行（${failedRuns.length}）`),
                  failedRuns.slice(0, 3).map((run) =>
                    h(
                      'div',
                      {
                        key: run.id,
                        style: {
                          display: 'flex',
                          alignItems: 'center',
                          justifyContent: 'space-between',
                          gap: 8,
                          padding: '6px 10px',
                          borderRadius: 8,
                          background: 'var(--dsw-alias-bg-layer-1,#fafafa)',
                          fontSize: 12.5,
                        },
                      },
                      h('span', { style: { display: 'inline-flex', alignItems: 'center', gap: 8 } }, h('span', { className: 'qa-mono' }, run.id), h('span', { className: 'qa-hint' }, run.kind), h(Badge, { status: run.status })),
                      h('span', { className: 'qa-hint' }, nowText(run.startedAt)),
                    ),
                  ),
                )
              : h('div', { className: 'qa-hint', style: { borderTop: '.5px solid var(--dsw-alias-border-l1,#eceef2)', paddingTop: 10 } }, `近期无失败运行 · 当前未关闭缺陷 ${counts?.openDefects ?? 0} 个。`),
          ),
        ),
      ),
      h(
        'div',
        { className: 'qa-panel' },
        h(
          'div',
          { className: 'qa-panel-head' },
          h('h3', null, '功能需求进度（' + modules.length + '）'),
          h('span', { className: 'qa-hint' }, '规则 / 测试点 / 待澄清按功能模块统计'),
        ),
        modules.length > 0
          ? h(
              'table',
              { className: 'qa-table' },
              h('thead', null, h('tr', null, h('th', null, '功能模块'), h('th', null, '业务规则'), h('th', null, '测试点'), h('th', null, '待澄清'), h('th', null, '状态'), h('th', null, '操作'))),
              h(
                'tbody',
                null,
                modules.map((module: any) =>
                  h(
                    'tr',
                    { key: module.id },
                    h('td', null, h('div', null, module.name), h('div', { className: 'qa-mono qa-hint' }, module.id)),
                    h('td', { className: 'qa-mono' }, String(module.ruleCount)),
                    h('td', { className: 'qa-mono' }, String(module.testpointCount ?? 0)),
                    h('td', { className: 'qa-mono' }, String(clarificationByModule.get(module.id) ?? 0)),
                    h('td', null, h(Badge, { status: module.status })),
                    h('td', null, h(QaNavButton, { moduleId: 'testsuite', pageId: 'testpoints', size: 'sm' }, '查看测试点')),
                  ),
                ),
              ),
            )
          : h(Empty, {
              text: '从第一份需求文档开始',
              hint: '在「项目文档」粘贴 PRD，或先新建功能模块；再用右上角「整理需求」让 AI 生成规则与测试点草稿。',
              action: h(
                'div',
                { className: 'qa-row' },
                h(QaNavButton, { moduleId: 'testsuite', pageId: 'docs', variant: 'primary', size: 'sm' }, '去项目文档'),
                h(QaNavButton, { moduleId: 'testsuite', pageId: 'function-modules', size: 'sm' }, '新建功能模块'),
              ),
            }),
      ),
      h(
        'div',
        { className: 'qa-dash-grid' },
        h(
          'div',
          { className: 'qa-panel' },
          h('div', { className: 'qa-panel-head' }, h('h3', null, '近 7 天运行趋势'), h('span', { className: 'qa-hint' }, '按天统计通过 / 失败')),
          (() => {
            const trend = overview.data?.runsTrend ?? []
            if (trend.length === 0) return h(Empty, { text: '还没有运行记录。' })
            const max = Math.max(1, ...trend.map((day: any) => day.passed + day.failed))
            return h(
              'div',
              { className: 'qa-trend' },
              trend.map((day: any) => {
                const passH = Math.round((day.passed / max) * 72)
                const failH = Math.round((day.failed / max) * 72)
                return h(
                  'div',
                  { key: day.date, className: 'qa-trend-col', title: day.date + '：通过 ' + day.passed + ' / 失败 ' + day.failed },
                  h(
                    'div',
                    { className: 'qa-trend-bars' },
                    h('div', { className: 'qa-trend-bar qa-trend-pass', style: { height: String(Math.max(passH, day.passed > 0 ? 3 : 0)) + 'px' } }),
                    h('div', { className: 'qa-trend-bar qa-trend-fail', style: { height: String(Math.max(failH, day.failed > 0 ? 3 : 0)) + 'px' } }),
                  ),
                  h('div', { className: 'qa-trend-label' }, day.date.slice(5)),
                )
              }),
            )
          })(),
        ),
        h(
          'div',
          { className: 'qa-panel' },
          h('div', { className: 'qa-panel-head' }, h('h3', null, '缺陷严重级分布'), h('span', { className: 'qa-hint' }, '未关闭与已关闭合计')),
          (() => {
            const severity = overview.data?.defectSeverity ?? {}
            const rows = [
              { key: 'blocker', label: '阻断', color: '#b42318' },
              { key: 'critical', label: '严重', color: '#d64545' },
              { key: 'normal', label: '一般', color: '#e08a00' },
              { key: 'minor', label: '轻微', color: '#8a94a6' },
            ]
            const total = rows.reduce((sum, row) => sum + (severity[row.key] ?? 0), 0)
            if (total === 0) return h(Empty, { text: '还没有缺陷记录。' })
            return h(
              'div',
              { className: 'qa-sev-list' },
              rows.map((row) =>
                h(
                  'div',
                  { key: row.key, className: 'qa-sev-row' },
                  h('span', { className: 'qa-sev-name' }, row.label),
                  h('div', { className: 'qa-sev-bar' }, h('div', { style: { width: String(Math.round(((severity[row.key] ?? 0) / total) * 100)) + '%', background: row.color } })),
                  h('span', { className: 'qa-sev-num' }, String(severity[row.key] ?? 0)),
                ),
              ),
            )
          })(),
        ),
      ),
      h('div', { className: 'qa-hint' }, 'AI 生成的规则、测试点与用例默认以草稿保存，确认后才生效；敏感密钥加密托管，执行日志自动脱敏。'),
      recordsOpen
        ? h(
            QaModal,
            {
              title: '需求整理记录',
              description: '最近的需求文档与整理结果；业务规则、测试点、待澄清分别记录在对应资产页。',
              onClose: () => setRecordsOpen(false),
              footer: [
                h(QaButton, { key: 'close', onClick: () => setRecordsOpen(false) }, '关闭'),
                h(QaNavButton, { key: 'docs', moduleId: 'testsuite', pageId: 'docs', variant: 'primary' }, '去项目文档'),
              ],
            },
            docItems.length === 0
              ? h(Empty, { text: '还没有需求文档。', hint: '先在「项目文档」粘贴 PRD 或上传文档，再用「整理需求」生成草稿。' })
              : h(
                  'table',
                  { className: 'qa-table' },
                  h('thead', null, h('tr', null, h('th', null, '编号'), h('th', null, '标题'), h('th', null, '格式'), h('th', null, '状态'), h('th', null, '更新时间'))),
                  h(
                    'tbody',
                    null,
                    docItems.slice(0, 20).map((doc) =>
                      h(
                        'tr',
                        { key: doc.id },
                        h('td', { className: 'qa-mono' }, doc.id),
                        h('td', null, doc.title),
                        h('td', { className: 'qa-hint' }, doc.format),
                        h('td', null, h(Badge, { status: doc.status })),
                        h('td', { className: 'qa-hint' }, nowText(doc.updatedAt)),
                      ),
                    ),
                  ),
                ),
          )
        : null,
    )
  }

  interface DocItem {
    id: string
    title: string
    status: string
    format: string
    content: string
    updatedAt: string
  }

  function DocsTab(): JSX.Element {
    const [search, setSearch] = useState('')
    const docs = useLoad<{ items: DocItem[] }>(() => call(`/qa/api/docs${search.trim() ? `?q=${encodeURIComponent(search.trim())}` : ''}`), [search])
    const [selected, setSelected] = useState<DocItem | null>(null)
    const [editTitle, setEditTitle] = useState('')
    const [editContent, setEditContent] = useState('')
    const [saveBusy, setSaveBusy] = useState(false)
    const [openForm, setOpenForm] = useState(false)
    const [title, setTitle] = useState('')
    const [content, setContent] = useState('')
    const [busy, setBusy] = useState(false)
    const [error, setError] = useState<string | null>(null)
    const [importBusy, setImportBusy] = useState(false)
    const [importMessage, setImportMessage] = useState<string | null>(null)
    const fileRef = React.useRef<HTMLInputElement | null>(null)

    const importFile = async (file: File): Promise<void> => {
      setImportBusy(true)
      setError(null)
      setImportMessage(null)
      try {
        const dataUrl = await new Promise<string>((resolve, reject) => {
          const reader = new FileReader()
          reader.onload = () => resolve(String(reader.result ?? ''))
          reader.onerror = () => reject(new Error('读取文件失败'))
          reader.readAsDataURL(file)
        })
        const base64 = dataUrl.includes(',') ? dataUrl.slice(dataUrl.indexOf(',') + 1) : dataUrl
        const data = await call('/qa/api/docs/import', {
          method: 'POST',
          body: JSON.stringify({ fileName: file.name, base64 }),
        })
        setImportMessage(`已导入 ${data.item.id}（${data.item.format}，${String(data.item.content ?? '').length} 字符）`)
        docs.reload()
      } catch (err) {
        setError(err instanceof Error ? err.message : String(err))
      } finally {
        setImportBusy(false)
        if (fileRef.current) fileRef.current.value = ''
      }
    }

    const submit = async (event: React.FormEvent): Promise<void> => {
      event.preventDefault()
      setBusy(true)
      setError(null)
      try {
        await call('/qa/api/docs', { method: 'POST', body: JSON.stringify({ title, content, format: 'md' }) })
        setTitle('')
        setContent('')
        setOpenForm(false)
        docs.reload()
      } catch (err) {
        setError(err instanceof Error ? err.message : String(err))
      } finally {
        setBusy(false)
      }
    }

    const confirm = async (id: string): Promise<void> => {
      try {
        await call(`/qa/api/docs/${id}`, { method: 'PATCH', body: JSON.stringify({ status: 'confirmed' }) })
        docs.reload()
      } catch (err) {
        setError(err instanceof Error ? err.message : String(err))
      }
    }

    const openDoc = (doc: DocItem): void => {
      setSelected(doc)
      setEditTitle(doc.title)
      setEditContent(doc.content ?? '')
      setError(null)
    }

    const saveDoc = async (): Promise<void> => {
      if (!selected) return
      setSaveBusy(true)
      setError(null)
      try {
        const data = await call(`/qa/api/docs/${selected.id}`, {
          method: 'PATCH',
          body: JSON.stringify({ title: editTitle.trim(), content: editContent }),
        })
        setSelected(data.item as DocItem)
        docs.reload()
      } catch (err) {
        setError(err instanceof Error ? err.message : String(err))
      } finally {
        setSaveBusy(false)
      }
    }

    const items = docs.data?.items ?? []
    return h(
      'div',
      { style: { display: 'flex', flexDirection: 'column', gap: 12 } },
      h(ErrorBanner, { error: docs.error ?? error }),
      h(
        'div',
        { className: 'qa-panel' },
        h(
          'div',
          { className: 'qa-panel-head' },
          h('h3', null, `需求文档（${items.length}）`),
          h(
            'div',
            { className: 'qa-row' },
            h('input', {
              value: search,
              onChange: (event: React.ChangeEvent<HTMLInputElement>) => setSearch(event.target.value),
              placeholder: '搜索标题或正文…',
              'aria-label': '搜索需求文档',
              style: { width: 200 },
            }),
            h(
              'button',
              {
                className: 'qa-btn',
                disabled: importBusy,
                onClick: () => fileRef.current?.click(),
              },
              importBusy ? '导入中…' : '上传文档',
            ),
            h('input', {
              ref: fileRef,
              type: 'file',
              accept: '.md,.markdown,.txt,.json,.yaml,.yml,.docx',
              style: { display: 'none' },
              onChange: (event: React.ChangeEvent<HTMLInputElement>) => {
                const file = event.target.files?.[0]
                if (file) void importFile(file)
              },
            }),
            h('button', { className: `qa-btn${openForm ? '' : ' qa-btn-primary'}`, onClick: () => setOpenForm((v) => !v) }, openForm ? '收起' : '新建文档'),
          ),
        ),
        importMessage ? h('div', { className: 'qa-hint' }, importMessage) : null,
        items.length > 0
          ? h(
              'table',
              { className: 'qa-table' },
              h('thead', null, h('tr', null, h('th', null, '编号'), h('th', null, '标题'), h('th', null, '状态'), h('th', null, '更新时间'), h('th', null, '操作'))),
              h(
                'tbody',
                null,
                items.map((doc) =>
                  h(
                    'tr',
                    { key: doc.id },
                    h('td', { className: 'qa-mono' }, doc.id),
                    h('td', null, doc.title, h('div', { className: 'qa-hint' }, doc.content ? `${doc.content.length} 字符` : '空内容')),
                    h('td', null, h(Badge, { status: doc.status })),
                    h('td', { className: 'qa-hint' }, nowText(doc.updatedAt)),
                    h(
                      'td',
                      null,
                      h('div', { className: 'qa-row', style: { gap: 6 } },
                        h('button', { className: 'qa-btn', onClick: () => openDoc(doc) }, '查看/编辑'),
                        doc.status === 'draft' ? h('button', { className: 'qa-btn', onClick: () => confirm(doc.id) }, '确认') : h('span', { className: 'qa-hint' }, '已生效'),
                      ),
                    ),
                  ),
                ),
              ),
            )
          : h(Empty, { text: '还没有需求文档', hint: '粘贴或上传 PRD、接口说明文档，保存后即可用 AI 拆解业务规则与测试点。' }),
        openForm
          ? h(
              'form',
              { className: 'qa-form', onSubmit: submit },
              h(Field, { label: '标题' }, h('input', { value: title, onChange: (e: React.ChangeEvent<HTMLInputElement>) => setTitle(e.target.value), placeholder: '例如：MuSen 商城 PRD v1', required: true })),
              h(Field, { label: '内容（Markdown / 纯文本）' }, h('textarea', { value: content, onChange: (e: React.ChangeEvent<HTMLTextAreaElement>) => setContent(e.target.value), placeholder: '粘贴需求文档…' })),
              h('div', { className: 'qa-form-actions' }, h('button', { type: 'button', className: 'qa-btn', onClick: () => setOpenForm(false) }, '取消'), h('button', { type: 'submit', className: 'qa-btn qa-btn-primary', disabled: busy }, busy ? '保存中…' : '保存草稿')),
            )
          : null,
      ),
      selected
        ? h(
            Drawer,
            {
              title: `文档 ${selected.id}`,
              subtitle: `${selected.format} · ${selected.content.length} 字符 · ${selected.status}`,
              wide: true,
              onClose: () => setSelected(null),
            },
            h(ErrorBanner, { error }),
            h(
              'div',
              { className: 'qa-doc-editor' },
              h(Field, { label: '标题' }, h('input', { value: editTitle, onChange: (event: React.ChangeEvent<HTMLInputElement>) => setEditTitle(event.target.value) })),
              h(Field, { label: '正文（Markdown / 纯文本）' }, h('textarea', { value: editContent, onChange: (event: React.ChangeEvent<HTMLTextAreaElement>) => setEditContent(event.target.value) })),
              h(
                'div',
                { className: 'qa-row' },
                h('button', { className: 'qa-btn qa-btn-primary', disabled: saveBusy || !editTitle.trim(), onClick: () => { void saveDoc() } }, saveBusy ? '保存中…' : '保存'),
                selected.status === 'draft'
                  ? h('button', { className: 'qa-btn', onClick: () => { void confirm(selected.id); setSelected(null) } }, '确认生效')
                  : h('span', { className: 'qa-hint' }, '已生效（修改会自动保存为已生效内容）'),
              ),
            ),
          )
        : null,
    )
  }

  interface TpItem {
    id: string
    title: string
    status: string
    category: string
    priority: string
    description: string
    moduleId: string | null
    docId?: string | null
    updatedAt: string
  }

  function TestPointsTab(): JSX.Element {
    const list = useLoad<{ items: TpItem[] }>(() => call('/qa/api/testpoints'), [])
    const modules = useLoad<{ items: Array<{ id: string; name: string }> }>(() => call('/qa/api/function-modules'), [])
    const docs = useLoad<{ items: Array<{ id: string; title: string }> }>(() => call('/qa/api/docs'), [])
    const [picked, setPicked] = useState<Record<string, boolean>>({})
    const bulkUpdate = async (status: 'confirmed' | 'deprecated'): Promise<void> => {
      const ids = Object.keys(picked).filter((id) => picked[id])
      if (ids.length === 0) return
      try {
        await call('/qa/api/testpoints/bulk', { method: 'PATCH', body: JSON.stringify({ ids, status }) })
        setPicked({})
        list.reload()
      } catch (err) {
        setError(err instanceof Error ? err.message : String(err))
      }
    }
    const [openForm, setOpenForm] = useState(false)
    const [title, setTitle] = useState('')
    const [category, setCategory] = useState('functional')
    const [priority, setPriority] = useState('P2')
    const [description, setDescription] = useState('')
    const [moduleId, setModuleId] = useState('')
    const [docId, setDocId] = useState('')
    const [busy, setBusy] = useState(false)
    const [error, setError] = useState<string | null>(null)

    const assignModule = async (id: string, value: string): Promise<void> => {
      try {
        await call(`/qa/api/testpoints/${id}`, { method: 'PATCH', body: JSON.stringify({ moduleId: value === '' ? null : value }) })
        list.reload()
      } catch (err) {
        setError(err instanceof Error ? err.message : String(err))
      }
    }

    const submit = async (event: React.FormEvent): Promise<void> => {
      event.preventDefault()
      setBusy(true)
      setError(null)
      try {
        await call('/qa/api/testpoints', { method: 'POST', body: JSON.stringify({ title, category, priority, description, moduleId: moduleId === '' ? null : moduleId, docId: docId === '' ? null : docId }) })
        setTitle('')
        setDescription('')
        setOpenForm(false)
        list.reload()
      } catch (err) {
        setError(err instanceof Error ? err.message : String(err))
      } finally {
        setBusy(false)
      }
    }

    const confirm = async (id: string): Promise<void> => {
      try {
        await call(`/qa/api/testpoints/${id}`, { method: 'PATCH', body: JSON.stringify({ status: 'confirmed' }) })
        list.reload()
      } catch (err) {
        setError(err instanceof Error ? err.message : String(err))
      }
    }

    const items = list.data?.items ?? []
    return h(
      'div',
      { style: { display: 'flex', flexDirection: 'column', gap: 12 } },
      h(ErrorBanner, { error: list.error ?? error }),
      h(
        'div',
        { className: 'qa-panel' },
        h(
          'div',
          { className: 'qa-panel-head' },
          h('h3', null, `测试点（${items.length}）`),
          h(
            'div',
            { className: 'qa-row', style: { gap: 6 } },
            Object.values(picked).some(Boolean) ? h('button', { className: 'qa-btn', onClick: () => { void bulkUpdate('confirmed') } }, `批量确认（${Object.values(picked).filter(Boolean).length}）`) : null,
            h('button', { className: `qa-btn${openForm ? '' : ' qa-btn-primary'}`, onClick: () => setOpenForm((v) => !v) }, openForm ? '收起' : '新建测试点'),
          ),
        ),
        items.length > 0
          ? h(
              'table',
              { className: 'qa-table' },
              h('thead', null, h('tr', null, h('th', null, ''), h('th', null, '编号'), h('th', null, '标题'), h('th', null, '所属模块'), h('th', null, '分类'), h('th', null, '优先级'), h('th', null, '状态'), h('th', null, '操作'))),
              h(
                'tbody',
                null,
                items.map((tp) =>
                  h(
                    'tr',
                    { key: tp.id },
                    h('td', null, h('input', { type: 'checkbox', checked: picked[tp.id] === true, 'aria-label': `选择测试点 ${tp.id}`, onChange: (event: React.ChangeEvent<HTMLInputElement>) => setPicked((prev) => ({ ...prev, [tp.id]: event.target.checked })) })),
                    h('td', { className: 'qa-mono' }, tp.id),
                    h('td', null, tp.title, tp.description ? h('div', { className: 'qa-hint' }, tp.description.slice(0, 60)) : null, tp.docId ? h('div', { className: 'qa-hint qa-mono' }, `来源 ${tp.docId}`) : null),
                    h('td', null, h(QaSelect, { className: 'qa-select', style: { minWidth: 150 }, value: tp.moduleId ?? '', 'aria-label': `设置 ${tp.id} 所属模块`, onChange: (event: React.ChangeEvent<HTMLSelectElement>) => { void assignModule(tp.id, event.target.value) } }, h('option', { value: '' }, '未归属'), (modules.data?.items ?? []).map((mod) => h('option', { key: mod.id, value: mod.id }, `${mod.id} ${mod.name}`)))),
                    h('td', null, CATEGORY_LABEL[tp.category] ?? tp.category),
                    h('td', null, tp.priority),
                    h('td', null, h(Badge, { status: tp.status })),
                    h('td', null, tp.status === 'draft' ? h('button', { className: 'qa-btn', onClick: () => confirm(tp.id) }, '确认') : h('span', { className: 'qa-hint' }, '已生效')),
                  ),
                ),
              ),
            )
          : h(Empty, { text: '还没有测试点', hint: '可以手工新建测试点，或在「快速开始」一键让 AI 从需求文档拆解草稿。' }),
        openForm
          ? h(
              'form',
              { className: 'qa-form', onSubmit: submit },
              h(Field, { label: '标题' }, h('input', { value: title, onChange: (e: React.ChangeEvent<HTMLInputElement>) => setTitle(e.target.value), placeholder: '例如：登录接口在错误密码时返回 401', required: true })),
              h(
                'div',
                { className: 'qa-row' },
                h(Field, { label: '分类' }, h(QaSelect, { value: category, onChange: (e: React.ChangeEvent<HTMLSelectElement>) => setCategory(e.target.value) }, Object.entries(CATEGORY_LABEL).map(([value, label]) => h('option', { key: value, value }, label)))),
                h(Field, { label: '优先级' }, h(QaSelect, { value: priority, onChange: (e: React.ChangeEvent<HTMLSelectElement>) => setPriority(e.target.value) }, ['P0', 'P1', 'P2', 'P3'].map((value) => h('option', { key: value, value }, value)))),
              ),
              h(
                'div',
                { className: 'qa-row' },
                h(Field, { label: '所属功能模块（可选）' }, h(QaSelect, { value: moduleId, onChange: (e: React.ChangeEvent<HTMLSelectElement>) => setModuleId(e.target.value) }, h('option', { value: '' }, '未归属'), (modules.data?.items ?? []).map((mod) => h('option', { key: mod.id, value: mod.id }, `${mod.id} ${mod.name}`)))),
                h(Field, { label: '来源文档（可选）' }, h(QaSelect, { value: docId, onChange: (e: React.ChangeEvent<HTMLSelectElement>) => setDocId(e.target.value) }, h('option', { value: '' }, '不关联'), (docs.data?.items ?? []).map((doc) => h('option', { key: doc.id, value: doc.id }, `${doc.id} ${doc.title}`)))),
              ),
              h(Field, { label: '说明（可选）' }, h('textarea', { value: description, onChange: (e: React.ChangeEvent<HTMLTextAreaElement>) => setDescription(e.target.value), placeholder: '业务规则 / 边界条件 / 预期结果…' })),
              h('div', { className: 'qa-form-actions' }, h('button', { type: 'button', className: 'qa-btn', onClick: () => setOpenForm(false) }, '取消'), h('button', { type: 'submit', className: 'qa-btn qa-btn-primary', disabled: busy }, busy ? '保存中…' : '保存草稿')),
            )
          : null,
      ),
    )
  }

  interface CaseItem {
    id: string
    title: string
    kind: string
    priority: string
    status: string
    steps: string[]
    moduleId: string | null
    interfaceId?: string | null
    scenarioId?: string | null
    review: string
    updatedAt: string
  }

  function CasesTab(): JSX.Element {
    const list = useLoad<{ items: CaseItem[] }>(() => call('/qa/api/cases'), [])
    const modules = useLoad<{ items: Array<{ id: string; name: string }> }>(() => call('/qa/api/function-modules'), [])
    const [picked, setPicked] = useState<Record<string, boolean>>({})
    const [openForm, setOpenForm] = useState(false)
    const [title, setTitle] = useState('')
    const [kind, setKind] = useState('manual')
    const [priority, setPriority] = useState('P2')
    const [moduleId, setModuleId] = useState('')
    const [stepsText, setStepsText] = useState('')
    const [busy, setBusy] = useState(false)
    const [error, setError] = useState<string | null>(null)

    const assignModule = async (id: string, value: string): Promise<void> => {
      try {
        await call(`/qa/api/cases/${id}`, { method: 'PATCH', body: JSON.stringify({ moduleId: value === '' ? null : value }) })
        list.reload()
      } catch (err) {
        setError(err instanceof Error ? err.message : String(err))
      }
    }

    const submit = async (event: React.FormEvent): Promise<void> => {
      event.preventDefault()
      setBusy(true)
      setError(null)
      try {
        const steps = stepsText
          .split('\n')
          .map((line) => line.trim())
          .filter(Boolean)
        await call('/qa/api/cases', { method: 'POST', body: JSON.stringify({ title, kind, priority, steps, moduleId: moduleId === '' ? null : moduleId }) })
        setTitle('')
        setStepsText('')
        setOpenForm(false)
        list.reload()
      } catch (err) {
        setError(err instanceof Error ? err.message : String(err))
      } finally {
        setBusy(false)
      }
    }

    const confirm = async (id: string): Promise<void> => {
      try {
        await call(`/qa/api/cases/${id}`, { method: 'PATCH', body: JSON.stringify({ status: 'confirmed' }) })
        list.reload()
      } catch (err) {
        setError(err instanceof Error ? err.message : String(err))
      }
    }

    const bulkUpdate = async (status: 'confirmed' | 'deprecated'): Promise<void> => {
      const ids = Object.keys(picked).filter((id) => picked[id])
      if (ids.length === 0) return
      try {
        await call('/qa/api/cases/bulk', { method: 'PATCH', body: JSON.stringify({ ids, status }) })
        setPicked({})
        list.reload()
      } catch (err) {
        setError(err instanceof Error ? err.message : String(err))
      }
    }

    const items = list.data?.items ?? []
    return h(
      'div',
      { style: { display: 'flex', flexDirection: 'column', gap: 12 } },
      h(ErrorBanner, { error: list.error ?? error }),
      h(
        'div',
        { className: 'qa-panel' },
        h(
          'div',
          { className: 'qa-panel-head' },
          h('h3', null, `测试用例（${items.length}）`),
          h(
            'div',
            { className: 'qa-row', style: { gap: 6 } },
            Object.values(picked).some(Boolean) ? h('button', { className: 'qa-btn', onClick: () => { void bulkUpdate('confirmed') } }, `批量确认（${Object.values(picked).filter(Boolean).length}）`) : null,
            h('button', { className: `qa-btn${openForm ? '' : ' qa-btn-primary'}`, onClick: () => setOpenForm((v) => !v) }, openForm ? '收起' : '新建用例'),
          ),
        ),
        items.length > 0
          ? h(
              'table',
              { className: 'qa-table' },
              h('thead', null, h('tr', null, h('th', null, ''), h('th', null, '编号'), h('th', null, '标题'), h('th', null, '所属模块'), h('th', null, '类型'), h('th', null, '优先级'), h('th', null, '状态'), h('th', null, '操作'))),
              h(
                'tbody',
                null,
                items.map((item) =>
                  h(
                    'tr',
                    { key: item.id },
                    h('td', null, h('input', { type: 'checkbox', checked: picked[item.id] === true, 'aria-label': `选择用例 ${item.id}`, onChange: (event: React.ChangeEvent<HTMLInputElement>) => setPicked((prev) => ({ ...prev, [item.id]: event.target.checked })) })),
                    h('td', { className: 'qa-mono' }, item.id),
                    h(
                      'td',
                      null,
                      item.title,
                      item.interfaceId ? h('span', { className: 'qa-mono' }, `来源接口 ${item.interfaceId}`) : null,
                      h('div', { className: 'qa-hint' }, item.steps.length > 0 ? `${item.steps.length} 个步骤` : '无步骤'),
                    ),
                    h('td', null, h(QaSelect, { className: 'qa-select', style: { minWidth: 150 }, value: item.moduleId ?? '', 'aria-label': `设置 ${item.id} 所属模块`, onChange: (event: React.ChangeEvent<HTMLSelectElement>) => { void assignModule(item.id, event.target.value) } }, h('option', { value: '' }, '未归属'), (modules.data?.items ?? []).map((mod) => h('option', { key: mod.id, value: mod.id }, `${mod.id} ${mod.name}`)))),
                    h('td', null, KIND_LABEL[item.kind] ?? item.kind),
                    h('td', null, item.priority),
                    h('td', null, h(Badge, { status: item.status })),
                    h('td', null, item.status === 'draft' ? h('button', { className: 'qa-btn', onClick: () => confirm(item.id) }, '确认') : h('span', { className: 'qa-hint' }, '已生效')),
                  ),
                ),
              ),
            )
          : h(Empty, { text: '还没有功能测试用例', hint: '可以手工新建用例，或结合已有测试点在测试模式中让 AI 批量生成草稿。' }),
        openForm
          ? h(
              'form',
              { className: 'qa-form', onSubmit: submit },
              h(Field, { label: '标题' }, h('input', { value: title, onChange: (e: React.ChangeEvent<HTMLInputElement>) => setTitle(e.target.value), placeholder: '例如：错误密码登录返回 401 且不泄露账号存在性', required: true })),
              h(
                'div',
                { className: 'qa-row' },
                h(Field, { label: '类型' }, h(QaSelect, { value: kind, onChange: (e: React.ChangeEvent<HTMLSelectElement>) => setKind(e.target.value) }, Object.entries(KIND_LABEL).map(([value, label]) => h('option', { key: value, value }, label)))),
                h(Field, { label: '优先级' }, h(QaSelect, { value: priority, onChange: (e: React.ChangeEvent<HTMLSelectElement>) => setPriority(e.target.value) }, ['P0', 'P1', 'P2', 'P3'].map((value) => h('option', { key: value, value }, value)))),
              ),
              h(Field, { label: '所属功能模块（可选）' }, h(QaSelect, { value: moduleId, onChange: (e: React.ChangeEvent<HTMLSelectElement>) => setModuleId(e.target.value) }, h('option', { value: '' }, '未归属'), (modules.data?.items ?? []).map((mod) => h('option', { key: mod.id, value: mod.id }, `${mod.id} ${mod.name}`)))),
              h(Field, { label: '步骤（每行一步）' }, h('textarea', { value: stepsText, onChange: (e: React.ChangeEvent<HTMLTextAreaElement>) => setStepsText(e.target.value), placeholder: '打开登录页\n输入错误密码\n点击登录\n断言提示“用户名或密码错误”' })),
              h('div', { className: 'qa-form-actions' }, h('button', { type: 'button', className: 'qa-btn', onClick: () => setOpenForm(false) }, '取消'), h('button', { type: 'submit', className: 'qa-btn qa-btn-primary', disabled: busy }, busy ? '保存中…' : '保存草稿')),
            )
          : null,
      ),
    )
  }

  // ---------------------------------------------------------------------
  // 测试管理：功能需求 / 业务规则 / 功能测试用例（M2，新增数据模型）
  // ---------------------------------------------------------------------

  interface FunctionModuleItem {
    id: string
    name: string
    description: string
    status: string
    ruleCount: number
    caseCount: number
    updatedAt: string
  }

  interface BusinessRuleItem {
    id: string
    moduleId: string | null
    title: string
    content: string
    status: string
    updatedAt: string
  }

  const REVIEW_LABEL: Record<string, string> = { pending: '待评审', passed: '评审通过', rejected: '评审不通过' }
  const PRIORITY_OPTIONS = ['P0', 'P1', 'P2', 'P3']

  function ReviewBadge({ review }: { review: string }): JSX.Element {
    const className = review === 'passed' ? 'qa-badge-confirmed' : review === 'rejected' ? 'qa-badge-failed' : 'qa-badge-draft'
    return h('span', { className: `qa-badge ${className}` }, REVIEW_LABEL[review] ?? review)
  }

  /** 功能需求：功能模块清单 + 规则/用例汇总。 */
  function FunctionModulesPage(): JSX.Element {
    const list = useLoad<{ items: FunctionModuleItem[] }>(() => call('/qa/api/function-modules'), [])
    const [query, setQuery] = useState('')
    const [formOpen, setFormOpen] = useState(false)
    const [editing, setEditing] = useState<FunctionModuleItem | null>(null)
    const [name, setName] = useState('')
    const [description, setDescription] = useState('')
    const [busy, setBusy] = useState(false)
    const [error, setError] = useState<string | null>(null)
    const [message, setMessage] = useState<string | null>(null)
    const items = list.data?.items ?? []
    const keyword = query.trim().toLowerCase()
    const filtered = keyword ? items.filter((item) => item.name.toLowerCase().includes(keyword)) : items
    const confirmedCount = items.filter((item) => item.status === 'confirmed').length
    const ruleTotal = items.reduce((sum, item) => sum + item.ruleCount, 0)
    const caseTotal = items.reduce((sum, item) => sum + item.caseCount, 0)
    const openCreate = (): void => {
      setEditing(null)
      setName('')
      setDescription('')
      setFormOpen(true)
      setMessage(null)
    }
    const openEdit = (item: FunctionModuleItem): void => {
      setEditing(item)
      setName(item.name)
      setDescription(item.description)
      setFormOpen(true)
      setMessage(null)
    }
    const submit = async (event: React.FormEvent): Promise<void> => {
      event.preventDefault()
      setBusy(true)
      setError(null)
      setMessage(null)
      try {
        const body = JSON.stringify({ name: name.trim(), description: description.trim() })
        if (editing) {
          await call(`/qa/api/function-modules/${editing.id}`, { method: 'PATCH', body })
          setMessage(`已更新功能模块 ${editing.id}`)
        } else {
          await call('/qa/api/function-modules', { method: 'POST', body })
          setMessage('功能模块已创建为草稿，确认后进入正式清单。')
        }
        setFormOpen(false)
        setEditing(null)
        setName('')
        setDescription('')
        list.reload()
      } catch (err) {
        setError(err instanceof Error ? err.message : String(err))
      } finally {
        setBusy(false)
      }
    }
    const confirmItem = async (id: string): Promise<void> => {
      setError(null)
      try {
        await call(`/qa/api/function-modules/${id}`, { method: 'PATCH', body: JSON.stringify({ status: 'confirmed' }) })
        list.reload()
      } catch (err) {
        setError(err instanceof Error ? err.message : String(err))
      }
    }
    return h(
      'div',
      { className: 'qa-stack' },
      h(ErrorBanner, { error: list.error ?? error }),
      message ? h('div', { className: 'qa-hint' }, message) : null,
      h(
        'div',
        { className: 'qa-grid' },
        h(StatCard, { label: '功能模块数', value: items.length, hint: '全部功能模块' }),
        h(StatCard, { label: '已确认', value: confirmedCount, hint: '已确认状态' }),
        h(StatCard, { label: '业务规则数', value: ruleTotal, hint: '模块下规则汇总' }),
        h(StatCard, { label: '测试用例数', value: caseTotal, hint: '模块下用例汇总' }),
      ),
      h(
        'div',
        { className: 'qa-panel' },
        h(
          'div',
          { className: 'qa-panel-head' },
          h('h3', null, `功能模块（${filtered.length}/${items.length}）`),
          h(
            'div',
            { className: 'qa-row', style: { alignItems: 'center' } },
            h('input', { className: 'qa-input qa-filter-search', value: query, onChange: (event: React.ChangeEvent<HTMLInputElement>) => setQuery(event.target.value), placeholder: '按名称搜索功能模块', 'aria-label': '搜索功能模块' }),
            h('button', { className: 'qa-btn qa-btn-primary', onClick: openCreate }, '+ 新建功能模块'),
          ),
        ),
        items.length === 0
          ? h(Empty, { text: '还没有功能模块，先新建一个，再拆业务规则与测试用例。' })
          : filtered.length === 0
            ? h(Empty, { text: '没有匹配的功能模块，换个关键词试试。' })
            : h(
                'table',
                { className: 'qa-table' },
                h('thead', null, h('tr', null, ['编号', '功能模块名称', '状态', '业务规则数', '测试用例数', '更新时间', '操作'].map((label) => h('th', { key: label }, label)))),
                h(
                  'tbody',
                  null,
                  filtered.map((item) =>
                    h(
                      'tr',
                      { key: item.id },
                      h('td', { className: 'qa-mono' }, item.id),
                      h('td', null, item.name, item.description ? h('div', { className: 'qa-hint' }, item.description.slice(0, 60)) : null),
                      h('td', null, h(Badge, { status: item.status })),
                      h('td', { className: 'qa-mono' }, String(item.ruleCount)),
                      h('td', { className: 'qa-mono' }, String(item.caseCount)),
                      h('td', { className: 'qa-hint' }, nowText(item.updatedAt)),
                      h(
                        'td',
                        { className: 'qa-table-actions' },
                        item.status === 'draft' ? h('button', { className: 'qa-btn', onClick: () => { void confirmItem(item.id) } }, '确认草稿') : h('span', { className: 'qa-hint' }, '已确认'),
                        h('button', { className: 'qa-btn', onClick: () => openEdit(item) }, '编辑'),
                      ),
                    ),
                  ),
                ),
              ),
        formOpen
          ? h(
              'form',
              { className: 'qa-form', onSubmit: submit },
              h('div', { className: 'qa-hint' }, editing ? `编辑 ${editing.id}` : '新建功能模块'),
              h(Field, { label: '功能模块名称' }, h('input', { value: name, onChange: (event: React.ChangeEvent<HTMLInputElement>) => setName(event.target.value), placeholder: '例如：登录鉴权', required: true })),
              h(Field, { label: '说明（可选）' }, h('textarea', { value: description, onChange: (event: React.ChangeEvent<HTMLTextAreaElement>) => setDescription(event.target.value), placeholder: '一句话说明这个功能模块覆盖的业务范围' })),
              h(
                'div',
                { className: 'qa-form-actions' },
                h('button', { type: 'button', className: 'qa-btn', onClick: () => { setFormOpen(false); setEditing(null) } }, '取消'),
                h('button', { type: 'submit', className: 'qa-btn qa-btn-primary', disabled: busy }, busy ? '保存中…' : editing ? '保存修改' : '创建功能模块'),
              ),
            )
          : null,
      ),
    )
  }

  /** 业务规则：按功能模块归类的规则清单。 */
  function BusinessRulesPage(): JSX.Element {
    const list = useLoad<{ items: BusinessRuleItem[] }>(() => call('/qa/api/business-rules'), [])
    const modulesQuery = useLoad<{ items: FunctionModuleItem[] }>(() => call('/qa/api/function-modules'), [])
    const [moduleFilter, setModuleFilter] = useState('')
    const [formOpen, setFormOpen] = useState(false)
    const [moduleId, setModuleId] = useState('')
    const [title, setTitle] = useState('')
    const [content, setContent] = useState('')
    const [busy, setBusy] = useState(false)
    const [error, setError] = useState<string | null>(null)
    const [message, setMessage] = useState<string | null>(null)
    const modules = modulesQuery.data?.items ?? []
    const items = list.data?.items ?? []
    const moduleName = (id: string | null): string => {
      if (!id) return '未归类'
      return modules.find((item) => item.id === id)?.name ?? id
    }
    const filtered = moduleFilter ? items.filter((item) => item.moduleId === moduleFilter) : items
    const confirmedCount = items.filter((item) => item.status === 'confirmed').length
    const coveredModules = new Set(items.map((item) => item.moduleId).filter((id): id is string => Boolean(id))).size
    const submit = async (event: React.FormEvent): Promise<void> => {
      event.preventDefault()
      setBusy(true)
      setError(null)
      setMessage(null)
      try {
        await call('/qa/api/business-rules', { method: 'POST', body: JSON.stringify({ moduleId: moduleId || null, title: title.trim(), content: content.trim() }) })
        setMessage('业务规则已创建为草稿，确认后进入正式规则集。')
        setFormOpen(false)
        setTitle('')
        setContent('')
        setModuleId('')
        list.reload()
      } catch (err) {
        setError(err instanceof Error ? err.message : String(err))
      } finally {
        setBusy(false)
      }
    }
    const confirmItem = async (id: string): Promise<void> => {
      setError(null)
      try {
        await call(`/qa/api/business-rules/${id}`, { method: 'PATCH', body: JSON.stringify({ status: 'confirmed' }) })
        list.reload()
      } catch (err) {
        setError(err instanceof Error ? err.message : String(err))
      }
    }
    return h(
      'div',
      { className: 'qa-stack' },
      h(ErrorBanner, { error: list.error ?? modulesQuery.error ?? error }),
      message ? h('div', { className: 'qa-hint' }, message) : null,
      h(
        'div',
        { className: 'qa-grid' },
        h(StatCard, { label: '规则数', value: items.length, hint: '全部业务规则' }),
        h(StatCard, { label: '已确认', value: confirmedCount, hint: '已确认状态' }),
        h(StatCard, { label: '覆盖模块数', value: coveredModules, hint: '已关联功能模块' }),
      ),
      h(
        'div',
        { className: 'qa-panel' },
        h(
          'div',
          { className: 'qa-panel-head' },
          h('h3', null, `业务规则（${filtered.length}/${items.length}）`),
          h(
            'div',
            { className: 'qa-row', style: { alignItems: 'center' } },
            h(
              QaSelect,
              { className: 'qa-select', value: moduleFilter, onChange: (event: React.ChangeEvent<HTMLSelectElement>) => setModuleFilter(event.target.value), 'aria-label': '按功能模块筛选' },
              h('option', { value: '' }, '全部模块'),
              modules.map((module) => h('option', { key: module.id, value: module.id }, `${module.id} ${module.name}`)),
            ),
            h('button', { className: `qa-btn${formOpen ? '' : ' qa-btn-primary'}`, onClick: () => { setFormOpen((value) => !value); setMessage(null) } }, formOpen ? '收起' : '+ 新建业务规则'),
          ),
        ),
        items.length === 0
          ? h(Empty, { text: '还没有业务规则，先选功能模块，再补充规则说明。' })
          : filtered.length === 0
            ? h(Empty, { text: '该模块还没有业务规则，或换个模块筛选看看。' })
            : h(
                'table',
                { className: 'qa-table' },
                h('thead', null, h('tr', null, ['编号', '所属模块', '规则', '状态', '更新时间', '操作'].map((label) => h('th', { key: label }, label)))),
                h(
                  'tbody',
                  null,
                  filtered.map((item) =>
                    h(
                      'tr',
                      { key: item.id },
                      h('td', { className: 'qa-mono' }, item.id),
                      h('td', { className: 'qa-hint' }, moduleName(item.moduleId)),
                      h('td', null, item.title, item.content ? h('div', { className: 'qa-hint' }, item.content.slice(0, 80)) : null),
                      h('td', null, h(Badge, { status: item.status })),
                      h('td', { className: 'qa-hint' }, nowText(item.updatedAt)),
                      h('td', { className: 'qa-table-actions' }, item.status === 'draft' ? h('button', { className: 'qa-btn', onClick: () => { void confirmItem(item.id) } }, '确认') : h('span', { className: 'qa-hint' }, '已确认')),
                    ),
                  ),
                ),
              ),
        formOpen
          ? h(
              'form',
              { className: 'qa-form', onSubmit: submit },
              h('div', { className: 'qa-hint' }, '新建业务规则'),
              h(
                'div',
                { className: 'qa-row' },
                h(
                  Field,
                  { label: '所属功能模块' },
                  h(
                    QaSelect,
                    { value: moduleId, onChange: (event: React.ChangeEvent<HTMLSelectElement>) => setModuleId(event.target.value) },
                    h('option', { value: '' }, '未指定模块'),
                    modules.map((module: any) => h('option', { key: module.id, value: module.id }, `${module.id} ${module.name}`)),
                  ),
                ),
                h(Field, { label: '规则标题' }, h('input', { value: title, onChange: (event: React.ChangeEvent<HTMLInputElement>) => setTitle(event.target.value), placeholder: '例如：密码连续错误 5 次锁定 15 分钟', required: true })),
              ),
              h(Field, { label: '说明（可选）' }, h('textarea', { value: content, onChange: (event: React.ChangeEvent<HTMLTextAreaElement>) => setContent(event.target.value), placeholder: '规则的适用范围、边界条件与验收口径' })),
              h(
                'div',
                { className: 'qa-form-actions' },
                h('button', { type: 'button', className: 'qa-btn', onClick: () => setFormOpen(false) }, '取消'),
                h('button', { type: 'submit', className: 'qa-btn qa-btn-primary', disabled: busy }, busy ? '保存中…' : '保存草稿'),
              ),
            )
          : null,
      ),
    )
  }

  /** 功能测试用例：按功能模块、优先级、状态与评审结论管理。 */
  function FunctionalCasesPage(): JSX.Element {
    const list = useLoad<{ items: CaseItem[] }>(() => call('/qa/api/cases'), [])
    const modulesQuery = useLoad<{ items: FunctionModuleItem[] }>(() => call('/qa/api/function-modules'), [])
    const [moduleFilter, setModuleFilter] = useState('')
    const [priorityFilter, setPriorityFilter] = useState('')
    const [statusFilter, setStatusFilter] = useState('')
    const [reviewFilter, setReviewFilter] = useState('')
    const [formOpen, setFormOpen] = useState(false)
    const [title, setTitle] = useState('')
    const [moduleId, setModuleId] = useState('')
    const [priority, setPriority] = useState('P2')
    const [stepsText, setStepsText] = useState('')
    const [busy, setBusy] = useState(false)
    const [error, setError] = useState<string | null>(null)
    const modules = modulesQuery.data?.items ?? []
    const items = list.data?.items ?? []
    const moduleName = (id: string | null): string => {
      if (!id) return '未归类'
      return modules.find((item) => item.id === id)?.name ?? id
    }
    const filtered = items.filter((item) => {
      if (moduleFilter && item.moduleId !== moduleFilter) return false
      if (priorityFilter && item.priority !== priorityFilter) return false
      if (statusFilter && item.status !== statusFilter) return false
      if (reviewFilter && item.review !== reviewFilter) return false
      return true
    })
    const hasFilter = Boolean(moduleFilter || priorityFilter || statusFilter || reviewFilter)
    const ownerCount = new Set(items.map((item) => item.moduleId).filter((id): id is string => Boolean(id))).size
    const readyCount = items.filter((item) => item.status === 'confirmed').length
    const pendingCount = items.length - readyCount
    const patch = async (id: string, body: Record<string, unknown>): Promise<void> => {
      setError(null)
      try {
        await call(`/qa/api/cases/${id}`, { method: 'PATCH', body: JSON.stringify(body) })
        list.reload()
      } catch (err) {
        setError(err instanceof Error ? err.message : String(err))
      }
    }
    const submit = async (event: React.FormEvent): Promise<void> => {
      event.preventDefault()
      setBusy(true)
      setError(null)
      try {
        const steps = stepsText.split('\n').map((line) => line.trim()).filter(Boolean)
        await call('/qa/api/cases', { method: 'POST', body: JSON.stringify({ title: title.trim(), moduleId: moduleId || null, priority, steps }) })
        setFormOpen(false)
        setTitle('')
        setStepsText('')
        list.reload()
      } catch (err) {
        setError(err instanceof Error ? err.message : String(err))
      } finally {
        setBusy(false)
      }
    }
    return h(
      'div',
      { className: 'qa-stack' },
      h(ErrorBanner, { error: list.error ?? modulesQuery.error ?? error }),
      h(
        'div',
        { className: 'qa-grid' },
        h(StatCard, { label: '用例总数', value: items.length, hint: '全部测试用例' }),
        h(StatCard, { label: '所属模块数', value: ownerCount, hint: '已关联功能模块' }),
        h(StatCard, { label: '有效就绪', value: readyCount, hint: '已确认状态' }),
        h(StatCard, { label: '待完善', value: pendingCount, hint: '草稿或待确认' }),
      ),
      h(
        'div',
        { className: 'qa-analysis-muted' },
        '用例流程：新建（草稿）→ 确认（已确认）→ 评审（评审通过 / 不通过）。只有已确认的用例才能被节点流、套件与执行计划引用；行内按钮置灰表示该步骤已完成，鼠标悬停可看原因。',
      ),
      h(
        'div',
        { className: 'qa-panel' },
        h(
          'div',
          { className: 'qa-panel-head' },
          h('h3', null, `用例（${filtered.length}/${items.length}）`),
          h('button', { className: `qa-btn${formOpen ? '' : ' qa-btn-primary'}`, onClick: () => setFormOpen((value) => !value) }, formOpen ? '收起' : '+ 新建用例'),
        ),
        h(
          'div',
          { className: 'qa-filter-bar' },
          h(
            QaSelect,
            { className: 'qa-select', value: moduleFilter, onChange: (event: React.ChangeEvent<HTMLSelectElement>) => setModuleFilter(event.target.value), 'aria-label': '按功能模块筛选' },
            h('option', { value: '' }, '全部功能模块'),
            modules.map((module) => h('option', { key: module.id, value: module.id }, `${module.id} ${module.name}`)),
          ),
          h(
            QaSelect,
            { className: 'qa-select', value: priorityFilter, onChange: (event: React.ChangeEvent<HTMLSelectElement>) => setPriorityFilter(event.target.value), 'aria-label': '按优先级筛选' },
            h('option', { value: '' }, '全部优先级'),
            PRIORITY_OPTIONS.map((value) => h('option', { key: value, value }, value)),
          ),
          h(
            QaSelect,
            { className: 'qa-select', value: statusFilter, onChange: (event: React.ChangeEvent<HTMLSelectElement>) => setStatusFilter(event.target.value), 'aria-label': '按状态筛选' },
            h('option', { value: '' }, '全部状态'),
            ['draft', 'confirmed'].map((value) => h('option', { key: value, value }, STATUS_LABEL[value] ?? value)),
          ),
          h(
            QaSelect,
            { className: 'qa-select', value: reviewFilter, onChange: (event: React.ChangeEvent<HTMLSelectElement>) => setReviewFilter(event.target.value), 'aria-label': '按评审结论筛选' },
            h('option', { value: '' }, '全部评审结论'),
            ['pending', 'passed', 'rejected'].map((value) => h('option', { key: value, value }, REVIEW_LABEL[value] ?? value)),
          ),
          hasFilter
            ? h(
                'button',
                { className: 'qa-btn', onClick: () => { setModuleFilter(''); setPriorityFilter(''); setStatusFilter(''); setReviewFilter('') } },
                '清空筛选',
              )
            : null,
        ),
        items.length === 0
          ? h(Empty, { text: '还没有测试用例', hint: '新建一条把功能模块、优先级与步骤记下来，评审通过后即可纳入执行。', action: h(QaButton, { variant: 'primary', onClick: () => setFormOpen(true) }, '新建用例') })
          : filtered.length === 0
            ? h(Empty, { text: '没有匹配的用例，试试调整筛选条件。' })
            : h(
                'table',
                { className: 'qa-table qa-table-fixed' },
                h(
                  'colgroup',
                  null,
                  [8, 26, 12, 6, 9, 10, 5, 24].map((width) => h('col', { key: String(width), style: { width: width + '%' } })),
                ),
                h('thead', null, h('tr', null, ['用例编号', '用例标题', '功能模块', '优先级', '状态', '评审结论', '步骤数', '操作'].map((label) => h('th', { key: label }, label)))),
                h(
                  'tbody',
                  null,
                  filtered.map((item) =>
                    h(
                      'tr',
                      { key: item.id },
                      h('td', { className: 'qa-mono' }, item.id),
                      h('td', { className: 'qa-col-title qa-ellipsis', title: item.title }, item.title),
                      h('td', { className: 'qa-hint qa-nowrap' }, moduleName(item.moduleId)),
                      h('td', { className: 'qa-mono qa-nowrap' }, item.priority),
                      h('td', { className: 'qa-nowrap' }, h(Badge, { status: item.status })),
                      h('td', { className: 'qa-nowrap' }, h(ReviewBadge, { review: item.review })),
                      h('td', { className: 'qa-mono qa-nowrap' }, String(item.steps.length)),
                      h(
                        'td',
                        { className: 'qa-table-actions' },
                        item.status === 'draft' ? h('button', { className: 'qa-btn', onClick: () => { void patch(item.id, { status: 'confirmed' }) } }, '确认') : h('span', { className: 'qa-hint' }, '已确认'),
                        h('button', { className: 'qa-btn', disabled: item.review === 'passed', title: item.review === 'passed' ? '该用例已评审通过' : undefined, onClick: () => { void patch(item.id, { review: 'passed' }) } }, '评审通过'),
                        h('button', { className: 'qa-btn', disabled: item.review === 'rejected', title: item.review === 'rejected' ? '该用例已评审不通过' : undefined, onClick: () => { void patch(item.id, { review: 'rejected' }) } }, '评审不通过'),
                      ),
                    ),
                  ),
                ),
              ),
        formOpen
          ? h(
              'form',
              { className: 'qa-form', onSubmit: submit },
              h('div', { className: 'qa-hint' }, '新建用例'),
              h(Field, { label: '用例标题' }, h('input', { value: title, onChange: (event: React.ChangeEvent<HTMLInputElement>) => setTitle(event.target.value), placeholder: '例如：错误密码登录返回 401 且不泄露账号存在性', required: true })),
              h(
                'div',
                { className: 'qa-row' },
                h(
                  Field,
                  { label: '功能模块' },
                  h(
                    QaSelect,
                    { value: moduleId, onChange: (event: React.ChangeEvent<HTMLSelectElement>) => setModuleId(event.target.value) },
                    h('option', { value: '' }, '未指定模块'),
                    modules.map((module: any) => h('option', { key: module.id, value: module.id }, `${module.id} ${module.name}`)),
                  ),
                ),
                h(
                  Field,
                  { label: '优先级' },
                  h(QaSelect, { value: priority, onChange: (event: React.ChangeEvent<HTMLSelectElement>) => setPriority(event.target.value) }, PRIORITY_OPTIONS.map((value) => h('option', { key: value, value }, value))),
                ),
              ),
              h(Field, { label: '步骤（每行一步）' }, h('textarea', { value: stepsText, onChange: (event: React.ChangeEvent<HTMLTextAreaElement>) => setStepsText(event.target.value), placeholder: '打开登录页\n输入错误密码\n点击登录\n断言提示“用户名或密码错误”' })),
              h(
                'div',
                { className: 'qa-form-actions' },
                h('button', { type: 'button', className: 'qa-btn', onClick: () => setFormOpen(false) }, '取消'),
                h('button', { type: 'submit', className: 'qa-btn qa-btn-primary', disabled: busy }, busy ? '保存中…' : '保存草稿'),
              ),
            )
          : null,
      ),
    )
  }


  function ClarificationsPage(): JSX.Element {
    const list = useLoad<{ items: ClarificationItem[]; counts: { total: number; open: number } }>(() => call('/qa/api/clarifications'), [])
    const modules = useLoad<{ items: FunctionModuleItem[] }>(() => call('/qa/api/function-modules'), [])
    const [query, setQuery] = useState('')
    const [status, setStatus] = useState('')
    const [open, setOpen] = useState(false)
    const [title, setTitle] = useState('')
    const [moduleId, setModuleId] = useState('')
    const [detail, setDetail] = useState('')
    const [busy, setBusy] = useState(false)
    const [error, setError] = useState<string | null>(null)
    const items = list.data?.items ?? []
    const moduleItems = modules.data?.items ?? []
    const counts = list.data?.counts ?? { total: 0, open: 0 }
    const keyword = query.trim().toLowerCase()
    const filtered = items.filter(
      (item) =>
        (!status || item.status === status) &&
        (!keyword || item.title.toLowerCase().includes(keyword) || item.id.toLowerCase().includes(keyword)),
    )
    const submit = async (event: React.FormEvent): Promise<void> => {
      event.preventDefault()
      setBusy(true)
      setError(null)
      try {
        await call('/qa/api/clarifications', {
          method: 'POST',
          body: JSON.stringify({ title: title.trim(), moduleId: moduleId || null, detail }),
        })
        setOpen(false)
        setTitle('')
        setDetail('')
        await list.reload()
      } catch (err) {
        setError(err instanceof Error ? err.message : String(err))
      } finally {
        setBusy(false)
      }
    }
    const resolve = async (item: ClarificationItem): Promise<void> => {
      try {
        await call(`/qa/api/clarifications/${item.id}`, {
          method: 'PATCH',
          body: JSON.stringify({ status: item.status === 'open' ? 'resolved' : 'open' }),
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
        { className: 'qa-grid' },
        h(StatCard, { label: '待澄清事项', value: counts.total, hint: '全部记录' }),
        h(StatCard, { label: '待澄清', value: counts.open, hint: '尚未解决' }),
        h(StatCard, { label: '已澄清', value: counts.total - counts.open, hint: '已解决' }),
      ),
      h(
        'div',
        { className: 'qa-toolbar' },
        h('div', { className: 'qa-toolbar-info' },
          h('input', { className: 'qa-input qa-filter-search', value: query, onChange: (e: React.ChangeEvent<HTMLInputElement>) => setQuery(e.target.value), placeholder: '搜索事项编号或标题', 'aria-label': '搜索待澄清事项' }),
          h(QaSelect, { className: 'qa-select', value: status, onChange: (e: React.ChangeEvent<HTMLSelectElement>) => setStatus(e.target.value) },
            h('option', { value: '' }, '全部状态'),
            h('option', { value: 'open' }, '待澄清'),
            h('option', { value: 'resolved' }, '已澄清'),
          ),
        ),
        h('button', { className: 'qa-btn qa-btn-primary', onClick: () => setOpen(true) }, '新建待澄清'),
      ),
      filtered.length === 0
        ? h(Empty, { text: items.length === 0 ? '还没有待澄清事项。' : '没有匹配的待澄清事项。' })
        : h(
            'table',
            { className: 'qa-table' },
            h('thead', null, h('tr', null, h('th', null, '编号'), h('th', null, '事项'), h('th', null, '功能模块'), h('th', null, '状态'), h('th', null, '操作'))),
            h(
              'tbody',
              null,
              filtered.map((item) =>
                h(
                  'tr',
                  { key: item.id },
                  h('td', { className: 'qa-mono' }, item.id),
                  h('td', null, item.title, item.detail ? h('div', { className: 'qa-hint' }, item.detail) : null),
                  h('td', { className: 'qa-mono' }, item.moduleId ?? '—'),
                  h('td', null, h(Badge, { status: item.status === 'open' ? 'draft' : 'confirmed' })),
                  h('td', null, h('button', { className: 'qa-btn qa-btn-sm', onClick: () => resolve(item) }, item.status === 'open' ? '标记已澄清' : '重新打开')),
                ),
              ),
            ),
          ),
      open
        ? h(
            Drawer,
            { title: '新建待澄清事项', onClose: () => setOpen(false) },
            h(
              'form',
              { onSubmit: submit },
              h(Field, { label: '事项' }, h('input', { value: title, onChange: (e: React.ChangeEvent<HTMLInputElement>) => setTitle(e.target.value), required: true, className: 'qa-input' })),
              h(Field, { label: '功能模块' }, h(QaSelect, { value: moduleId, onChange: (e: React.ChangeEvent<HTMLSelectElement>) => setModuleId(e.target.value), className: 'qa-select' },
                h('option', { value: '' }, '不关联模块'),
                ...moduleItems.map((mod) => h('option', { key: mod.id, value: mod.id }, `${mod.id} · ${mod.name}`)),
              )),
              h(Field, { label: '说明' }, h('textarea', { value: detail, onChange: (e: React.ChangeEvent<HTMLTextAreaElement>) => setDetail(e.target.value), rows: 3, className: 'qa-input' })),
              h('div', { className: 'qa-form-actions' }, h('button', { className: 'qa-btn qa-btn-primary', disabled: busy }, busy ? '保存中…' : '保存')),
            ),
          )
        : null,
    )
  }

  /** 覆盖审计：按功能模块聚合业务规则/测试点/用例，列出缺口（只读派生）。 */
  function CoverageAuditPage(): JSX.Element {
    const modules = useLoad<{ items: FunctionModuleItem[] }>(() => call('/qa/api/function-modules'), [])
    const rules = useLoad<{ items: BusinessRuleItem[] }>(() => call('/qa/api/business-rules'), [])
    const testpoints = useLoad<{ items: TpItem[] }>(() => call('/qa/api/testpoints'), [])
    const cases = useLoad<{ items: CaseItem[] }>(() => call('/qa/api/cases'), [])
    const moduleItems = modules.data?.items ?? []
    const ruleItems = rules.data?.items ?? []
    const tpItems = testpoints.data?.items ?? []
    const caseItems = cases.data?.items ?? []
    const ruleByModule = new Map<string, number>()
    for (const rule of ruleItems) if (rule.moduleId) ruleByModule.set(rule.moduleId, (ruleByModule.get(rule.moduleId) ?? 0) + 1)
    const caseByModule = new Map<string, CaseItem[]>()
    for (const item of caseItems) {
      if (!item.moduleId) continue
      caseByModule.set(item.moduleId, [...(caseByModule.get(item.moduleId) ?? []), item])
    }
    const rulesWithoutCase = ruleItems.filter((rule) => {
      const moduleCases = rule.moduleId ? caseByModule.get(rule.moduleId) ?? [] : []
      return moduleCases.length === 0
    })
    const pendingCases = caseItems.filter((item) => item.status === 'draft')
    return h(
      'div',
      { className: 'qa-stack' },
      h(ErrorBanner, { error: modules.error ?? rules.error ?? testpoints.error ?? cases.error }),
      h(QaQuickLinks, {
        hint: '审计只读：缺口按模块汇总，补规则/测试点/用例请到对应页面。',
        links: [
          { label: '去功能需求', moduleId: 'testsuite', pageId: 'function-modules' },
          { label: '去业务规则', moduleId: 'testsuite', pageId: 'business-rules' },
          { label: '去测试点', moduleId: 'testsuite', pageId: 'testpoints' },
          { label: '去测试用例', moduleId: 'testsuite', pageId: 'cases' },
        ],
      }),
      h(
        'div',
        { className: 'qa-grid' },
        h(StatCard, { label: '业务规则', value: ruleItems.length, hint: '已登记规则总数' }),
        h(StatCard, { label: '测试点', value: tpItems.length, hint: '功能测试点' }),
        h(StatCard, { label: '测试用例', value: caseItems.length, hint: '含草稿与已就绪' }),
        h(StatCard, { label: '草稿用例', value: pendingCases.length, hint: '待评审' }),
      ),
      h(
        'div',
        { className: 'qa-panel' },
        h('div', { className: 'qa-panel-head' }, h('h3', null, '模块覆盖'), h('span', { className: 'qa-hint' }, '按功能模块聚合规则与用例')),
        moduleItems.length === 0
          ? h(Empty, { text: '还没有功能模块。' })
          : h(
              'table',
              { className: 'qa-table' },
              h('thead', null, h('tr', null, h('th', null, '功能模块'), h('th', null, '业务规则'), h('th', null, '测试用例'), h('th', null, '覆盖状态'))),
              h(
                'tbody',
                null,
                moduleItems.map((mod) => {
                  const ruleCount = ruleByModule.get(mod.id) ?? 0
                  const moduleCases = caseByModule.get(mod.id) ?? []
                  const state = ruleCount === 0 ? '待补规则' : moduleCases.length === 0 ? '待补用例' : '已覆盖'
                  return h(
                    'tr',
                    { key: mod.id },
                    h('td', null, h('span', { className: 'qa-mono' }, mod.id), h('span', { className: 'qa-hint', style: { marginLeft: 6 } }, mod.name)),
                    h('td', { className: 'qa-mono' }, ruleCount),
                    h('td', { className: 'qa-mono' }, moduleCases.length),
                    h('td', null, h('span', { className: state === '已覆盖' ? 'qa-pill qa-pill-green' : 'qa-pill qa-pill-amber' }, state)),
                  )
                }),
              ),
            ),
      ),
      h(
        'div',
        { className: 'qa-panel' },
        h('div', { className: 'qa-panel-head' }, h('h3', null, `缺口清单（${rulesWithoutCase.length}）`), h('span', { className: 'qa-hint' }, '尚无对应用例的业务规则（按模块聚合判断）')),
        rulesWithoutCase.length === 0
          ? h('div', { className: 'qa-positive-state' }, h('span', { className: 'qa-pill qa-pill-green' }, '无缺口'), h('span', { className: 'qa-hint' }, '当前所有业务规则都有用例覆盖；新增规则或调整用例后这里会自动更新。'))
          : h(
              'table',
              { className: 'qa-table' },
              h('thead', null, h('tr', null, h('th', null, '规则'), h('th', null, '功能模块'), h('th', null, '状态'))),
              h(
                'tbody',
                null,
                rulesWithoutCase.slice(0, 20).map((rule) =>
                  h(
                    'tr',
                    { key: rule.id },
                    h('td', null, h('span', { className: 'qa-mono' }, rule.id), h('span', { className: 'qa-hint', style: { marginLeft: 6 } }, rule.title)),
                    h('td', { className: 'qa-mono' }, rule.moduleId ?? '—'),
                    h('td', null, h(Badge, { status: rule.status })),
                  ),
                ),
              ),
            ),
      ),
    )
  }

  /** 数据与知识库：展示已导入的项目文档（只读索引）。 */
  function KnowledgeDataPage(): JSX.Element {
    const docs = useLoad<{ items: DocItem[] }>(() => call('/qa/api/docs'), [])
    const items = docs.data?.items ?? []
    return h(
      'div',
      { className: 'qa-stack' },
      h(ErrorBanner, { error: docs.error }),
      h(QaQuickLinks, {
        links: [
          { label: '去项目文档', moduleId: 'testsuite', pageId: 'docs' },
          { label: '看数据表统计', moduleId: 'testsuite', pageId: 'settings-data' },
        ],
      }),
      h(
        'div',
        { className: 'qa-panel' },
        h(
          'div',
          { className: 'qa-panel-head' },
          h('h3', null, `数据与知识库（${items.length}）`),
          h('span', { className: 'qa-hint' }, '需求文档索引；导入与编辑在「项目文档」页'),
        ),
        items.length === 0
          ? h(Empty, { text: '还没有文档：在「项目文档」粘贴 PRD 或 OpenAPI 文档。' })
          : h(
              'table',
              { className: 'qa-table' },
              h('thead', null, h('tr', null, h('th', null, '编号'), h('th', null, '标题'), h('th', null, '格式'), h('th', null, '状态'), h('th', null, '更新时间'))),
              h(
                'tbody',
                null,
                items.map((item) =>
                  h(
                    'tr',
                    { key: item.id },
                    h('td', { className: 'qa-mono' }, item.id),
                    h('td', null, item.title),
                    h('td', { className: 'qa-mono' }, item.format),
                    h('td', null, h(Badge, { status: item.status })),
                    h('td', { className: 'qa-hint' }, nowText(item.updatedAt)),
                  ),
                ),
              ),
            ),
      ),
    )
  }

  /* ---------- 项目设置与数据（v1.3）：备份 / 恢复 ---------- */

  interface BackupPayload {
    exportedAt: string
    formatVersion: number
    tables: Record<string, Record<string, Record<string, unknown>>>
  }

  function SettingsDataPage(): JSX.Element {
    const backup = useLoad<BackupPayload>(() => call('/qa/api/backup'), [])
    const audit = useLoad<{ items: Array<{ id: string; at: string; action: string; target: string; detail: string }> }>(() => call('/qa/api/audit?limit=20'), [])
    const [message, setMessage] = useState<string | null>(null)
    const [localError, setLocalError] = useState<string | null>(null)
    const [busy, setBusy] = useState(false)
    const [restoreText, setRestoreText] = useState('')
    const [confirmText, setConfirmText] = useState('')
    const tables = backup.data?.tables ?? {}
    const names = Object.keys(tables).sort()
    const total = names.reduce((sum, name) => sum + Object.keys(tables[name] ?? {}).length, 0)
    async function exportAssets(): Promise<void> {
      setBusy(true)
      setLocalError(null)
      try {
        const exported = (await call('/qa/api/assets/export?format=yaml')) as { filename: string; content: string; contentType: string }
        downloadFile(exported.filename, exported.content, exported.contentType || 'application/yaml; charset=utf-8')
        setMessage('已导出资产 YAML（含接口/用例/文档等，不含密钥）。')
      } catch (err) {
        setLocalError(err instanceof Error ? err.message : String(err))
      } finally {
        setBusy(false)
      }
    }
    function download(): void {
      if (!backup.data) return
      downloadFile(
        `dsh-qa-suite-backup-${new Date().toISOString().slice(0, 10)}.json`,
        JSON.stringify(backup.data, null, 2),
        'application/json',
      )
    }
    async function restore(): Promise<void> {
      setBusy(true)
      setLocalError(null)
      setMessage(null)
      try {
        const parsed = JSON.parse(restoreText) as unknown
        const data = await call('/qa/api/backup/restore', {
          method: 'POST',
          body: JSON.stringify({ backup: parsed, confirm: confirmText }),
        })
        const counts = Object.entries((data?.counts ?? {}) as Record<string, number>)
          .map(([key, value]) => `${key} ${value}`)
          .join('、')
        setMessage(`已恢复备份：${counts}`)
        setRestoreText('')
        setConfirmText('')
        backup.reload()
      } catch (err) {
        setLocalError(err instanceof Error ? err.message : String(err))
      } finally {
        setBusy(false)
      }
    }
    const disabled = busy || restoreText.trim() === '' || confirmText !== 'RESTORE'
    return h(
      'div',
      { className: 'qa-stack' },
      h(ErrorBanner, { error: backup.error ?? localError }),
      h(
        'div',
        { className: 'qa-panel' },
        h(
          'div',
          { className: 'qa-panel-head' },
          h('h3', null, `项目设置与数据（${names.length} 张表 / ${total} 条记录）`),
          h('span', { className: 'qa-hint' }, `备份生成时间 ${backup.data ? nowText(backup.data.exportedAt) : '—'}`),
        ),
        h(
          'div',
          { className: 'qa-row' },
          h('button', { type: 'button', className: 'qa-btn', onClick: download, disabled: !backup.data }, '导出备份 JSON'),
          h('button', { type: 'button', className: 'qa-btn', onClick: () => { void exportAssets() }, disabled: busy }, '导出资产 YAML'),
          h('button', { type: 'button', className: 'qa-btn qa-btn-ghost', onClick: () => backup.reload() }, '刷新统计'),
        ),
        names.length === 0
          ? h(Empty, { text: '还没有可备份的数据。' })
          : h(
              'table',
              { className: 'qa-table' },
              h('thead', null, h('tr', null, h('th', null, '数据表'), h('th', null, '记录数'))),
              h(
                'tbody',
                null,
                names.map((name) =>
                  h('tr', { key: name }, h('td', { className: 'qa-mono' }, name), h('td', null, String(Object.keys(tables[name] ?? {}).length))),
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
          h('h3', null, '恢复备份'),
          h('span', { className: 'qa-hint' }, '恢复会清空当前全部测试资产并写入备份内容，请先导出当前备份'),
        ),
        h(
          Field,
          { label: '备份 JSON' },
          h('textarea', {
            value: restoreText,
            onChange: (event: React.ChangeEvent<HTMLTextAreaElement>) => setRestoreText(event.target.value),
            placeholder: '粘贴「导出备份」得到的 JSON 内容…',
          }),
        ),
        h(
          'div',
          { className: 'qa-row' },
          h(
            Field,
            { label: '确认口令' },
            h('input', {
              className: 'qa-input',
              value: confirmText,
              onChange: (event: React.ChangeEvent<HTMLInputElement>) => setConfirmText(event.target.value),
              placeholder: '输入 RESTORE',
            }),
          ),
          h('button', { type: 'button', className: 'qa-btn qa-btn-danger', onClick: () => { void restore() }, disabled, title: busy ? undefined : restoreText.trim() === '' ? '请先粘贴导出的备份 JSON' : confirmText !== 'RESTORE' ? '请输入确认口令 RESTORE' : undefined }, busy ? '恢复中…' : '恢复备份'),
        ),
        message ? h('div', { className: 'qa-hint' }, message) : null,
      ),
      h(
        'div',
        { className: 'qa-panel' },
        h(
          'div',
          { className: 'qa-panel-head' },
          h('h3', null, '审计日志'),
          h('span', { className: 'qa-hint' }, '记录环境变量导入、密钥轮换等敏感操作（最近 20 条）'),
        ),
        audit.data?.items?.length
          ? h(
              'table',
              { className: 'qa-table' },
              h('thead', null, h('tr', null, h('th', null, '时间'), h('th', null, '操作'), h('th', null, '对象'), h('th', null, '说明'))),
              h(
                'tbody',
                null,
                audit.data.items.map((item) =>
                  h(
                    'tr',
                    { key: item.id },
                    h('td', { className: 'qa-hint' }, nowText(item.at)),
                    h('td', { className: 'qa-mono' }, item.action),
                    h('td', { className: 'qa-mono' }, item.target),
                    h('td', null, item.detail || '—'),
                  ),
                ),
              ),
            )
          : h(Empty, { text: '暂无审计记录：导入环境变量或轮换密钥后会出现在这里。' }),
      ),
    )
  }

  /* ---------- 数据库配置：SQLite / MySQL / PostgreSQL 只读客户端 ---------- */


  function SourcePage(): JSX.Element {
    const overview = useLoad<{ branch: string; repo: string; status: string[]; commits: GitCommitItem[] }>(() => call('/qa/api/source/overview'), [])
    const commits = overview.data?.commits ?? []
    return h(
      'div',
      { className: 'qa-stack' },
      h(ErrorBanner, { error: overview.error }),
      h(QaQuickLinks, {
        hint: '源码页只读：分析版本影响或从业务视角梳理模块请到「变更影响」「业务分析」。',
        links: [
          { label: '去变更影响', moduleId: 'testsuite', pageId: 'change-impact' },
          { label: '去业务分析', moduleId: 'testsuite', pageId: 'business-analysis' },
          { label: '去回归清单', moduleId: 'testsuite', pageId: 'regression' },
        ],
      }),
      h(
        'div',
        { className: 'qa-panel' },
        h('div', { className: 'qa-panel-head' }, h('h3', null, '源码与版本'), h('span', { className: 'qa-hint' }, '只读读取本插件仓库的 Git 信息（不解析外部被测仓库）')),
        overview.data
          ? h(
              'div',
              { className: 'qa-stack' },
              h('div', { className: 'qa-hint', title: overview.data.repo }, `仓库：${shortRepoPath(overview.data.repo)}`),
              h('div', { className: 'qa-hint' }, `分支：${overview.data.branch}`),
              h('div', { className: 'qa-hint' }, `工作区变更：${overview.data.status.length} 个文件`),
              overview.data.status.length > 0 ? h('pre', { className: 'qa-mono qa-doc-editor' }, overview.data.status.slice(0, 12).join('\n')) : null,
              h('h4', null, '最近提交'),
              h(
                'table',
                { className: 'qa-table' },
                h('thead', null, h('tr', null, h('th', null, '提交'), h('th', null, '日期'), h('th', null, '作者'), h('th', null, '说明'))),
                h('tbody', null, commits.map((commit) => h('tr', { key: commit.hash }, h('td', { className: 'qa-mono' }, commit.hash), h('td', null, commit.date), h('td', null, commit.author), h('td', null, commit.subject)))),
              ),
            )
          : h('div', { className: 'qa-hint' }, '加载中…'),
      ),
      h('div', { className: 'qa-analysis-muted' }, '需要基于提交 diff 做变更影响分析？到「变更影响」页发起 AI 分析。'),
    )
  }

  /** 经验沉淀（EXP-###，项目知识库）。 */
  function ExperiencePage(): JSX.Element {
    const list = useLoad<{ items: ExperienceItem[] }>(() => call('/qa/api/experiences'), [])
    const [title, setTitle] = useState('')
    const [content, setContent] = useState('')
    const [tags, setTags] = useState('')
    const [busy, setBusy] = useState(false)
    const [error, setError] = useState<string | null>(null)
    const submit = async (event: React.FormEvent): Promise<void> => {
      event.preventDefault()
      setBusy(true)
      setError(null)
      try {
        await call('/qa/api/experiences', { method: 'POST', body: JSON.stringify({ title, content, tags: tags.split(/[,，\s]+/).filter(Boolean) }) })
        setTitle('')
        setContent('')
        setTags('')
        list.reload()
      } catch (err) {
        setError(err instanceof Error ? err.message : String(err))
      } finally {
        setBusy(false)
      }
    }
    const remove = async (id: string): Promise<void> => {
      try {
        await call(`/qa/api/experiences/${id}`, { method: 'DELETE' })
        list.reload()
      } catch (err) {
        setError(err instanceof Error ? err.message : String(err))
      }
    }
    const items = list.data?.items ?? []
    return h(
      'div',
      { className: 'qa-stack' },
      h(ErrorBanner, { error: list.error ?? error }),
      h(
        'div',
        { className: 'qa-panel' },
        h('div', { className: 'qa-panel-head' }, h('h3', null, `经验沉淀（${items.length}）`), h('span', { className: 'qa-hint' }, '把可复用的测试经验沉淀成条目，供 AI 会话与团队回看')),
        h('div', { className: 'qa-analysis-muted' }, '填写标题与内容后点「保存经验」；标签用逗号分隔，便于 AI 会话与团队检索。'),
        h(
          'form',
          { className: 'qa-form', onSubmit: submit },
          h(Field, { label: '标题' }, h('input', { value: title, required: true, onChange: (event: React.ChangeEvent<HTMLInputElement>) => setTitle(event.target.value) })),
          h(Field, { label: '标签（逗号分隔）' }, h('input', { value: tags, onChange: (event: React.ChangeEvent<HTMLInputElement>) => setTags(event.target.value) })),
          h(Field, { label: '内容' }, h('textarea', { rows: 4, value: content, onChange: (event: React.ChangeEvent<HTMLTextAreaElement>) => setContent(event.target.value) })),
          h(
            'div',
            { className: 'qa-form-actions' },
            h(QaButton, { disabled: busy, onClick: () => { setTitle(''); setTags(''); setContent(''); setError(null) } }, '取消'),
            h(QaButton, { variant: 'primary', type: 'submit', disabled: busy }, busy ? '保存中…' : '保存经验'),
          ),
        ),
        items.length === 0
          ? h(Empty, { text: '还没有经验沉淀。' })
          : h(
              'div',
              { className: 'qa-stack' },
              items.map((item) =>
                h(
                  'div',
                  { key: item.id, className: 'qa-panel' },
                  h('div', { className: 'qa-row', style: { justifyContent: 'space-between' } }, h('strong', null, `${item.id} ${item.title}`), h('button', { className: 'qa-btn qa-btn-danger qa-btn-sm', onClick: () => { void qaConfirm('删除经验 ' + item.id + '？删除后不可恢复。', { title: '删除经验沉淀' }).then((ok) => { if (ok) void remove(item.id) }) } }, '删除')),
                  item.tags.length > 0 ? h('div', { className: 'qa-hint' }, item.tags.join(' · ')) : null,
                  item.content ? h('pre', { className: 'qa-doc-editor' }, item.content) : null,
                  h('div', { className: 'qa-hint' }, '更新于 ' + nowText(item.meta.updatedAt)),
                ),
              ),
            ),
      ),
    )
  }

  /** 需求覆盖（只读派生）：文档/规则/测试点/用例的覆盖口径。 */
  function RequirementCoveragePage(): JSX.Element {
    const data = useLoad<{
      summary: { docs: number; docsWithTestPoints: number; rules: number; coveredRules: number; testPoints: number; coveredTestPoints: number; cases: number }
      modules: Array<{ moduleId: string; name: string; rules: number; testPoints: number; coveredTestPoints: number; cases: number; confirmedCases: number }>
    }>(() => call('/qa/api/coverage/requirements'), [])
    const summary = data.data?.summary
    const percent = (current: number, total: number): string => (total > 0 ? `${Math.round((current / total) * 100)}%` : '—')
    return h(
      'div',
      { className: 'qa-stack' },
      h(ErrorBanner, { error: data.error }),
      summary
        ? h(
            'div',
            { className: 'qa-grid' },
            h(StatCard, { label: '文档覆盖', value: `${summary.docsWithTestPoints}/${summary.docs}`, hint: '已有测试点的需求文档' }),
            h(StatCard, { label: '规则覆盖', value: `${summary.coveredRules}/${summary.rules}`, hint: '已有测试点的业务规则' }),
            h(StatCard, { label: '测试点覆盖', value: `${summary.coveredTestPoints}/${summary.testPoints}`, hint: '已有测试用例的测试点' }),
            h(StatCard, { label: '用例总数', value: summary.cases, hint: '含草稿与已就绪' }),
          )
        : null,
      h(QaQuickLinks, {
        hint: '覆盖率为只读派生：通过给业务规则/测试点补测试用例提升。',
        links: [
          { label: '去功能需求', moduleId: 'testsuite', pageId: 'function-modules' },
          { label: '去测试点', moduleId: 'testsuite', pageId: 'testpoints' },
          { label: '去测试用例', moduleId: 'testsuite', pageId: 'cases' },
        ],
      }),
      h(
        'div',
        { className: 'qa-panel' },
        h('div', { className: 'qa-panel-head' }, h('h3', null, '模块覆盖明细'), h('span', { className: 'qa-hint' }, '按功能模块查看规则/测试点/用例覆盖')),
        h(
          'table',
          { className: 'qa-table' },
          h('thead', null, h('tr', null, h('th', null, '功能模块'), h('th', null, '业务规则'), h('th', null, '测试点'), h('th', null, '已覆盖测试点'), h('th', null, '测试点覆盖率'), h('th', null, '用例数'))),
          h(
            'tbody',
            null,
            (data.data?.modules ?? []).map((mod) =>
              h(
                'tr',
                { key: mod.moduleId },
                h('td', null, `${mod.moduleId} ${mod.name}`),
                h('td', null, mod.rules),
                h('td', null, mod.testPoints),
                h('td', null, mod.coveredTestPoints),
                h('td', null, percent(mod.coveredTestPoints, mod.testPoints)),
                h('td', null, `${mod.cases}（已就绪 ${mod.confirmedCases}）`),
              ),
            ),
          ),
        ),
      ),
    )
  }

  // ---------------------------------------------------------------------
  // 追溯矩阵（v1.16）：需求文档 → 功能模块 → 规则 / 测试点 → 用例 的只读追溯视图
  // ---------------------------------------------------------------------

  interface TraceDocItem {
    id: string
    title: string
    status: string
  }

  interface TraceModuleItem {
    id: string
    name: string
    status: string
  }

  interface TraceRuleItem {
    id: string
    moduleId: string | null
    title: string
    status: string
  }

  interface TracePointItem {
    id: string
    title: string
    moduleId: string | null
    docId?: string | null
    category: string
    priority: string
    status: string
  }

  interface TraceCaseItem {
    id: string
    title: string
    moduleId: string | null
    testPointId?: string | null
    interfaceId?: string | null
    scenarioId?: string | null
    status: string
    priority: string
  }

  interface TraceMatrixRow {
    key: string
    id: string
    name: string
    docs: string[]
    rules: number
    points: number
    cases: number
    linkedPoints: number
    stateKey: 'complete' | 'partial' | 'missing' | 'no-design'
    stateLabel: string
  }

  /** 追溯矩阵：按功能模块把来源文档 / 业务规则 / 测试点 / 测试用例串起来，只读派生不写库。 */
  function TraceabilityPage(): JSX.Element {
    const [tab, setTab] = useState<'matrix' | 'cases'>('matrix')
    const [moduleFilter, setModuleFilter] = useState('')
    const [stateFilter, setStateFilter] = useState('')
    const [query, setQuery] = useState('')
    const modules = useLoad<{ items: TraceModuleItem[] }>(() => call('/qa/api/function-modules'), [])
    const rules = useLoad<{ items: TraceRuleItem[] }>(() => call('/qa/api/business-rules'), [])
    const points = useLoad<{ items: TracePointItem[] }>(() => call('/qa/api/testpoints'), [])
    const cases = useLoad<{ items: TraceCaseItem[] }>(() => call('/qa/api/cases'), [])
    const docs = useLoad<{ items: TraceDocItem[] }>(() => call('/qa/api/docs'), [])
    const error = modules.error ?? rules.error ?? points.error ?? cases.error ?? docs.error

    const moduleList = modules.data?.items ?? []
    const ruleList = rules.data?.items ?? []
    const pointList = points.data?.items ?? []
    const caseList = cases.data?.items ?? []
    const docMap = new Map((docs.data?.items ?? []).map((doc) => [doc.id, doc]))
    const pointMap = new Map(pointList.map((point) => [point.id, point]))
    const casesByPoint = new Map<string, TraceCaseItem[]>()
    for (const item of caseList) {
      if (!item.testPointId) continue
      const bucket = casesByPoint.get(item.testPointId) ?? []
      bucket.push(item)
      casesByPoint.set(item.testPointId, bucket)
    }
    const moduleIdOfCase = (item: TraceCaseItem): string => item.moduleId ?? (item.testPointId ? pointMap.get(item.testPointId)?.moduleId ?? '' : '')
    const groupBy = <T,>(list: T[], key: (item: T) => string): Map<string, T[]> => {
      const map = new Map<string, T[]>()
      for (const item of list) {
        const groupKey = key(item)
        const bucket = map.get(groupKey) ?? []
        bucket.push(item)
        map.set(groupKey, bucket)
      }
      return map
    }
    const pointsByModule = groupBy(pointList, (point) => point.moduleId ?? '')
    const rulesByModule = groupBy(ruleList, (rule) => rule.moduleId ?? '')
    const casesByModule = groupBy(caseList, moduleIdOfCase)
    const stateOf = (pointCount: number, linkedPoints: number, ruleCount: number): { key: TraceMatrixRow['stateKey']; label: string } => {
      if (pointCount === 0) return ruleCount > 0 ? { key: 'missing', label: '缺测试点' } : { key: 'no-design', label: '无测试设计' }
      if (linkedPoints === 0) return { key: 'missing', label: '缺用例' }
      if (linkedPoints >= pointCount) return { key: 'complete', label: '完整' }
      return { key: 'partial', label: '部分' }
    }
    const buildRow = (key: string, id: string, name: string): TraceMatrixRow => {
      const modulePoints = pointsByModule.get(key) ?? []
      const moduleRules = rulesByModule.get(key) ?? []
      const moduleCases = casesByModule.get(key) ?? []
      const docIds = Array.from(new Set(modulePoints.map((point) => point.docId).filter((docId): docId is string => Boolean(docId))))
      const linkedPoints = modulePoints.filter((point) => (casesByPoint.get(point.id)?.length ?? 0) > 0).length
      const state = stateOf(modulePoints.length, linkedPoints, moduleRules.length)
      return {
        key,
        id,
        name,
        docs: docIds.map((docId) => docMap.get(docId)?.title ?? docId),
        rules: moduleRules.length,
        points: modulePoints.length,
        cases: moduleCases.length,
        linkedPoints,
        stateKey: state.key,
        stateLabel: state.label,
      }
    }
    const rows: TraceMatrixRow[] = moduleList.map((mod) => buildRow(mod.id, mod.id, mod.name))
    const unassigned = buildRow('', '—', '未归属模块')
    if (unassigned.rules + unassigned.points + unassigned.cases > 0) rows.push(unassigned)
    const filteredRows = rows.filter((row) => {
      if (moduleFilter && row.key !== moduleFilter) return false
      if (stateFilter && row.stateKey !== stateFilter) return false
      if (!query.trim()) return true
      const text = `${row.id} ${row.name} ${row.docs.join(' ')}`.toLowerCase()
      return text.includes(query.trim().toLowerCase())
    })
    const totalPoints = rows.reduce((sum, row) => sum + row.points, 0)
    const linkedTotal = rows.reduce((sum, row) => sum + row.linkedPoints, 0)
    const modulesWithoutPoints = rows.filter((row) => row.points === 0 && (row.rules > 0 || row.cases > 0)).length
    const casesWithPoint = caseList.filter((item) => Boolean(item.testPointId)).length
    const caseCoverage = caseList.length > 0 ? `${Math.round((casesWithPoint / caseList.length) * 100)}%` : '—'
    const filteredCases = caseList.filter((item) => {
      const moduleId = moduleIdOfCase(item)
      if (moduleFilter && moduleId !== moduleFilter) return false
      if (!query.trim()) return true
      const moduleName = moduleList.find((mod) => mod.id === moduleId)?.name ?? ''
      const pointTitle = item.testPointId ? pointMap.get(item.testPointId)?.title ?? '' : ''
      const text = `${item.id} ${item.title} ${moduleId} ${moduleName} ${pointTitle}`.toLowerCase()
      return text.includes(query.trim().toLowerCase())
    })
    const percent = (current: number, total: number): number => (total > 0 ? Math.round((current / total) * 100) : 0)
    const stateClass: Record<TraceMatrixRow['stateKey'], string> = {
      complete: 'qa-badge qa-badge-confirmed',
      partial: 'qa-badge qa-badge-running',
      missing: 'qa-badge qa-badge-draft',
      'no-design': 'qa-badge qa-badge-deprecated',
    }
    return h(
      'div',
      { className: 'qa-stack' },
      h(ErrorBanner, { error }),
      h(
        'div',
        { className: 'qa-trace-summary' },
        h(StatCard, { label: '功能模块', value: moduleList.length, hint: '参与追溯的功能模块' }),
        h(StatCard, { label: '测试点关联用例', value: `${linkedTotal}/${totalPoints}`, hint: '已有测试用例的测试点' }),
        h(StatCard, { label: '缺测试设计模块', value: modulesWithoutPoints, hint: '有规则或用例但没有测试点' }),
        h(StatCard, { label: '用例关联测试点', value: caseCoverage, hint: `${casesWithPoint}/${caseList.length} 条用例带测试点` }),
      ),
      h(
        'div',
        { className: 'qa-panel' },
        h(
          'div',
          { className: 'qa-panel-head' },
          h('h3', null, '追溯矩阵'),
          h(
            'div',
            { className: 'qa-row', style: { gap: 8, flexWrap: 'wrap', justifyContent: 'flex-end', maxWidth: '100%' } },
            h(QaSeg, {
              value: tab,
              items: [
                { value: 'matrix' as const, label: '模块矩阵' },
                { value: 'cases' as const, label: '用例追溯' },
              ],
              onChange: (next: string) => setTab(next === 'cases' ? 'cases' : 'matrix'),
            }),
            h(
              QaSelect,
              { className: 'qa-select', value: moduleFilter, 'aria-label': '按功能模块筛选', style: { width: 210 }, onChange: (event: React.ChangeEvent<HTMLSelectElement>) => setModuleFilter(event.target.value) },
              h('option', { value: '' }, '全部模块'),
              moduleList.map((mod) => h('option', { key: mod.id, value: mod.id }, `${mod.id} ${mod.name}`)),
            ),
            tab === 'matrix'
              ? h(
                  QaSelect,
                  { className: 'qa-select', value: stateFilter, 'aria-label': '按追溯状态筛选', style: { width: 170 }, onChange: (event: React.ChangeEvent<HTMLSelectElement>) => setStateFilter(event.target.value) },
                  h('option', { value: '' }, '全部追溯状态'),
                  h('option', { value: 'complete' }, '完整'),
                  h('option', { value: 'partial' }, '部分'),
                  h('option', { value: 'missing' }, '缺测试点/用例'),
                  h('option', { value: 'no-design' }, '无测试设计'),
                )
              : null,
            h('input', {
              className: 'qa-input',
              value: query,
              placeholder: tab === 'matrix' ? '搜索模块或文档…' : '搜索用例/测试点…',
              'aria-label': '搜索追溯对象',
              onChange: (event: React.ChangeEvent<HTMLInputElement>) => setQuery(event.target.value),
              style: { width: 200 },
            }),
          ),
        ),
        tab === 'matrix'
          ? filteredRows.length === 0
            ? h(Empty, { text: '没有符合筛选条件的追溯数据。', hint: '先建功能模块与测试点，或在「功能需求」「测试点」页补齐。', action: h(QaNavButton, { moduleId: 'testsuite', pageId: 'function-modules', size: 'sm' }, '去功能需求') })
            : h(
                'table',
                { className: 'qa-table' },
                h('thead', null, h('tr', null, h('th', null, '功能模块'), h('th', null, '来源文档'), h('th', null, '业务规则'), h('th', null, '测试点'), h('th', null, '测试用例'), h('th', null, '测试点→用例'), h('th', null, '追溯状态'), h('th', null, '操作'))),
                h(
                  'tbody',
                  null,
                  filteredRows.map((row) =>
                    h(
                      'tr',
                      { key: row.key || '__unassigned', className: row.key ? undefined : 'qa-trace-unattributed' },
                      h('td', null, h('div', null, row.name), h('div', { className: 'qa-hint qa-mono' }, row.id)),
                      h('td', { className: 'qa-trace-docs', title: row.docs.join('、') }, row.docs.length > 0 ? `${row.docs.length} 份 · ${row.docs.slice(0, 2).join('、')}${row.docs.length > 2 ? '…' : ''}` : '—'),
                      h('td', null, row.rules),
                      h('td', null, row.points),
                      h('td', null, row.cases),
                      h('td', null, h('div', { className: 'qa-trace-bar' }, h('div', { className: 'qa-trace-bar-track' }, h('div', { className: 'qa-trace-bar-fill', style: { width: `${percent(row.linkedPoints, row.points)}%` } })), h('span', { className: 'qa-hint' }, `${row.linkedPoints}/${row.points}`))),
                      h('td', null, h('span', { className: stateClass[row.stateKey] }, row.stateLabel)),
                      h('td', null, h('div', { className: 'qa-row', style: { gap: 6 } },
                        h(QaNavButton, { moduleId: 'testsuite', pageId: 'testpoints', size: 'sm' }, '查看测试点'),
                        h(QaNavButton, { moduleId: 'testsuite', pageId: 'cases', size: 'sm' }, '查看用例'),
                      )),
                    ),
                  ),
                ),
              )
          : filteredCases.length === 0
            ? h(Empty, { text: '还没有可追溯的测试用例。', hint: '在「测试用例」页新建用例并关联测试点后，这里会自动出现。', action: h(QaNavButton, { moduleId: 'testsuite', pageId: 'cases', size: 'sm' }, '去测试用例') })
            : h(
                'table',
                { className: 'qa-table' },
                h('thead', null, h('tr', null, h('th', null, '用例编号'), h('th', null, '用例标题'), h('th', null, '功能模块'), h('th', null, '关联测试点'), h('th', null, '关联接口'), h('th', null, '关联节点流'), h('th', null, '优先级'), h('th', null, '状态'), h('th', null, '操作'))),
                h(
                  'tbody',
                  null,
                  filteredCases.map((item) =>
                    h(
                      'tr',
                      { key: item.id },
                      h('td', { className: 'qa-mono qa-nowrap' }, item.id),
                      h('td', { className: 'qa-ellipsis', title: item.title }, item.title),
                      h('td', null, (() => { const moduleId = moduleIdOfCase(item); return moduleId ? `${moduleId} ${moduleList.find((mod) => mod.id === moduleId)?.name ?? ''}` : '未归属' })()),
                      h('td', { className: 'qa-mono qa-nowrap' }, item.testPointId ?? '—'),
                      h('td', { className: 'qa-mono qa-nowrap' }, item.interfaceId ?? '—'),
                      h('td', { className: 'qa-mono qa-nowrap' }, item.scenarioId ?? '—'),
                      h('td', null, item.priority || '—'),
                      h('td', null, h(Badge, { status: item.status })),
                      h('td', null, h('div', { className: 'qa-row', style: { gap: 6 } },
                        item.testPointId ? h(QaNavButton, { moduleId: 'testsuite', pageId: 'testpoints', size: 'sm' }, '测试点') : null,
                        item.interfaceId ? h('button', { className: 'qa-btn qa-btn-sm', onClick: () => requestPageAction('api', 'interfaces', 'api:open-interface', { interfaceId: item.interfaceId }) }, '查看接口') : null,
                        item.scenarioId ? h(QaNavButton, { moduleId: 'api', pageId: 'cases', size: 'sm' }, '节点流') : null,
                      )),
                    ),
                  ),
                ),
              ),
      ),
      h(QaQuickLinks, {
        hint: '追溯矩阵为只读派生：补齐测试点或用例关联即可提升完整度。',
        links: [
          { label: '去功能需求', moduleId: 'testsuite', pageId: 'function-modules' },
          { label: '去测试点', moduleId: 'testsuite', pageId: 'testpoints' },
          { label: '去测试用例', moduleId: 'testsuite', pageId: 'cases' },
        ],
      }),
    )
  }


  // ---------------------------------------------------------------------
  // 项目测试管理（v1.9 对齐视频）：知识库 / 业务分析 / 变更影响 / 回归清单
  // ---------------------------------------------------------------------

  interface KnowledgeModuleItem {
    id: string
    name: string
    description: string
    status: string
    ruleCount: number
    caseCount: number
    updatedAt: string
  }

  interface AnalysisTpItem {
    id: string
    title: string
    moduleId: string | null
    category: string
    priority: string
    status: string
    updatedAt: string
  }

  interface AnalysisRuleItem {
    id: string
    moduleId: string | null
    title: string
    content: string
    status: string
    updatedAt: string
  }

  interface SourceAnalyzeResult {
    summary: string
    risks: string[]
    testSuggestions: string[]
    model: string
  }

  /** 知识库：把需求文档、功能模块、业务规则、测试点与经验沉淀汇总为只读视图。 */
  function KnowledgePage(): JSX.Element {
    const overview = useLoad<OverviewData>(() => call('/qa/api/overview'), [])
    const docs = useLoad<{ items: DocItem[] }>(() => call('/qa/api/docs'), [])
    const modules = useLoad<{ items: KnowledgeModuleItem[] }>(() => call('/qa/api/function-modules'), [])
    const experiences = useLoad<{ items: ExperienceItem[] }>(() => call('/qa/api/experiences'), [])
    const counts = overview.data?.counts
    const docItems = docs.data?.items ?? []
    const moduleItems = modules.data?.items ?? []
    const experienceItems = experiences.data?.items ?? []
    return h(
      'div',
      { className: 'qa-stack' },
      h(ErrorBanner, { error: overview.error ?? docs.error ?? modules.error ?? experiences.error }),
      h(
        'div',
        { className: 'qa-grid' },
        h(StatCard, { label: '需求文档', value: counts?.docs ?? docItems.length, hint: 'PRD / OpenAPI / 截图说明等来源' }),
        h(StatCard, { label: '功能模块', value: counts?.functionModules ?? moduleItems.length, hint: '需求拆出的功能模块（MOD-）' }),
        h(StatCard, { label: '业务规则', value: counts?.businessRules ?? '—', hint: '按模块维护的业务规则（BR-）' }),
        h(StatCard, { label: '测试点', value: counts?.testpoints ?? '—', hint: '从需求拆出的验证点（TP-）' }),
        h(StatCard, { label: '经验沉淀', value: experienceItems.length, hint: '可复用的测试经验（EXP-）' }),
      ),
      h('div', { className: 'qa-analysis-muted' }, '知识库汇总文档、功能模块、业务规则、测试点与经验沉淀；正文编辑在「项目文档」，模块与规则分别在「功能需求」「业务规则」维护。'),
      h(QaQuickLinks, {
        links: [
          { label: '维护项目文档', moduleId: 'testsuite', pageId: 'docs' },
          { label: '维护功能需求', moduleId: 'testsuite', pageId: 'function-modules' },
          { label: '维护业务规则', moduleId: 'testsuite', pageId: 'business-rules' },
          { label: '维护测试点', moduleId: 'testsuite', pageId: 'testpoints' },
          { label: '记经验', moduleId: 'testsuite', pageId: 'experience' },
        ],
      }),
      h(
        'div',
        { className: 'qa-panel' },
        h('div', { className: 'qa-panel-head' }, h('h3', null, '模块知识卡片（' + moduleItems.length + '）'), h('span', { className: 'qa-hint' }, '按功能模块汇总规则与用例数量')),
        moduleItems.length === 0
          ? h(Empty, { text: '还没有功能模块：先到「功能需求」新建模块，或由 AI 从需求文档生成草稿。' })
          : h(
              'div',
              { className: 'qa-grid' },
              moduleItems.map((mod) =>
                h(
                  'div',
                  { key: mod.id, className: 'qa-card' },
                  h('div', { className: 'qa-row', style: { justifyContent: 'space-between', gap: 8, alignItems: 'center' } }, h('strong', null, mod.name), h(Badge, { status: mod.status })),
                  h('div', { className: 'qa-hint' }, mod.id + ' · 业务规则 ' + mod.ruleCount + ' · 用例 ' + mod.caseCount),
                  mod.description ? h('div', { className: 'qa-hint qa-ellipsis', title: mod.description }, mod.description) : null,
                ),
              ),
            ),
      ),
      h(
        'div',
        { className: 'qa-panel' },
        h('div', { className: 'qa-panel-head' }, h('h3', null, '需求文档（' + docItems.length + '）'), h('span', { className: 'qa-hint' }, '上传与正文编辑在「项目文档」页')),
        docItems.length === 0
          ? h(Empty, { text: '还没有需求文档：到「项目文档」粘贴 PRD 文本或上传文件。' })
          : h(
              'table',
              { className: 'qa-table' },
              h('thead', null, h('tr', null, h('th', null, '编号'), h('th', null, '标题'), h('th', null, '格式'), h('th', null, '状态'), h('th', null, '更新时间'))),
              h(
                'tbody',
                null,
                docItems.map((doc) =>
                  h(
                    'tr',
                    { key: doc.id },
                    h('td', { className: 'qa-mono' }, doc.id),
                    h('td', { className: 'qa-ellipsis', title: doc.title }, doc.title),
                    h('td', null, doc.format),
                    h('td', null, h(Badge, { status: doc.status })),
                    h('td', { className: 'qa-hint' }, nowText(doc.updatedAt)),
                  ),
                ),
              ),
            ),
      ),
      h(
        'div',
        { className: 'qa-panel' },
        h('div', { className: 'qa-panel-head' }, h('h3', null, '经验沉淀（' + experienceItems.length + '）'), h('span', { className: 'qa-hint' }, '新增与删除在「经验沉淀」页')),
        experienceItems.length === 0
          ? h(Empty, { text: '还没有经验沉淀：把踩过的坑与可复用的测试做法记一条。' })
          : h(
              'table',
              { className: 'qa-table' },
              h('thead', null, h('tr', null, h('th', null, '编号'), h('th', null, '标题'), h('th', null, '标签'), h('th', null, '更新时间'))),
              h(
                'tbody',
                null,
                experienceItems.slice(0, 10).map((item) =>
                  h(
                    'tr',
                    { key: item.id },
                    h('td', { className: 'qa-mono' }, item.id),
                    h('td', { className: 'qa-ellipsis', title: item.title }, item.title),
                    h('td', { className: 'qa-hint' }, item.tags.length > 0 ? item.tags.join(' · ') : '—'),
                    h('td', { className: 'qa-hint' }, nowText(item.meta.updatedAt)),
                  ),
                ),
              ),
            ),
      ),
    )
  }

  /** 业务分析：按功能模块查看测试点/规则/梳理范围，并可对当前源码版本发起 AI 分析（视频演示页）。 */
  function BusinessAnalysisPage(): JSX.Element {
    const modules = useLoad<{ items: KnowledgeModuleItem[] }>(() => call('/qa/api/function-modules'), [])
    const testpoints = useLoad<{ items: AnalysisTpItem[] }>(() => call('/qa/api/testpoints'), [])
    const rules = useLoad<{ items: AnalysisRuleItem[] }>(() => call('/qa/api/business-rules'), [])
    const cases = useLoad<{ items: CaseItem[] }>(() => call('/qa/api/cases'), [])
    const clarifications = useLoad<{ items: ClarificationItem[] }>(() => call('/qa/api/clarifications'), [])
    const source = useLoad<SourceOverviewItem>(() => call('/qa/api/source/overview'), [])
    const [selectedId, setSelectedId] = useState('')
    const [tab, setTab] = useState('testpoints')
    const [busy, setBusy] = useState(false)
    const [analysis, setAnalysis] = useState<SourceAnalyzeResult | null>(null)
    const [error, setError] = useState<string | null>(null)
    // AI 会话联动：把当前源码版本上下文带到「测试模式」会话里，由 Agent 边分析边写草稿。
    const [aiBusy, setAiBusy] = useState(false)
    const [aiError, setAiError] = useState<string | null>(null)
    const [aiSessionId, setAiSessionId] = useState<string | null>(null)
    const moduleItems = modules.data?.items ?? []
    const selected = moduleItems.filter((item) => item.id === selectedId)[0] ?? moduleItems[0] ?? null
    const activeId = selected ? selected.id : ''
    const tpItems = (testpoints.data?.items ?? []).filter((item) => item.moduleId === activeId)
    const ruleItems = (rules.data?.items ?? []).filter((item) => item.moduleId === activeId)
    const caseCount = (cases.data?.items ?? []).filter((item) => item.moduleId === activeId).length
    const openClarifications = (clarifications.data?.items ?? []).filter((item) => item.moduleId === activeId && item.status === 'open')
    const latestCommit = (source.data?.commits ?? [])[0] ?? null
    const analyze = async (): Promise<void> => {
      setBusy(true)
      setError(null)
      try {
        const data = await call('/qa/api/source/analyze', { method: 'POST', body: JSON.stringify({ hint: selected ? '重点分析功能模块：' + selected.name : undefined }) })
        setAnalysis(data as SourceAnalyzeResult)
      } catch (err) {
        setError(err instanceof Error ? err.message : String(err))
      } finally {
        setBusy(false)
      }
    }
    const launchAiSession = async (): Promise<void> => {
      setAiBusy(true)
      setAiError(null)
      setAiSessionId(null)
      try {
        const task = await buildSourceAiTask()
        task.instruction = selected ? task.instruction + '\n本次重点关注功能模块：' + selected.name + '（' + selected.id + '）。' : task.instruction
        const sessionId = await startTestModeAiTask(task)
        setAiSessionId(sessionId)
      } catch (err) {
        setAiError(err instanceof Error ? err.message : String(err))
      } finally {
        setAiBusy(false)
      }
    }

    return h(
      'div',
      { className: 'qa-stack' },
      h(ErrorBanner, { error: source.error ?? modules.error ?? error ?? aiError }),
      h(
        'div',
        { className: 'qa-grid' },
        h(StatCard, { label: '功能模块', value: moduleItems.length, hint: '当前项目的功能模块（MOD-）' }),
        h(StatCard, { label: '测试点', value: testpoints.data?.items.length ?? '—', hint: '已梳理的验证点（TP-）' }),
        h(StatCard, { label: '业务规则', value: rules.data?.items.length ?? '—', hint: '模块业务规则（BR-）' }),
        h(StatCard, { label: '待澄清', value: (clarifications.data?.items ?? []).filter((item) => item.status === 'open').length, hint: '未处理的澄清事项' }),
      ),
      h(
        'div',
        { className: 'qa-panel' },
        h(
          'div',
          { className: 'qa-panel-head' },
          h('h3', null, '源码版本'),
          h(
            'div',
            { className: 'qa-row', style: { gap: 8, alignItems: 'center' } },
            h('span', { className: 'qa-hint' }, latestCommit ? source.data?.branch + ' · ' + latestCommit.hash + ' ' + latestCommit.subject : source.data ? '暂无可分析的提交' : '读取中…'),
            h('button', { className: 'qa-btn qa-btn-primary', disabled: busy, onClick: () => { void analyze() } }, busy ? '分析中…' : 'AI 分析此版本'),
            h('button', { className: 'qa-btn', disabled: aiBusy, onClick: () => { void launchAiSession() } }, aiBusy ? '正在新开会话…' : '在会话中分析此版本'),
          ),
        ),
        aiSessionId ? h('div', { className: 'qa-hint' }, '已新开「测试模式」会话：' + aiSessionId + '，可在左侧会话列表查看进度；写回的是草稿测试点/规则。') : null,
        analysis
          ? h(
              'div',
              { className: 'qa-analysis-panel' },
              h('div', { className: 'qa-analysis-title' }, 'AI 变更影响分析'),
              h('p', { className: 'qa-analysis-summary' }, analysis.summary),
              h('div', { className: 'qa-analysis-block' }, h('h5', null, '风险'), h('ul', { className: 'qa-analysis-list' }, analysis.risks.map((item, index) => h('li', { key: index }, item)))),
              h('div', { className: 'qa-analysis-block' }, h('h5', null, '建议补充的测试'), h('ul', { className: 'qa-analysis-list' }, analysis.testSuggestions.map((item, index) => h('li', { key: index }, item)))),
              h('div', { className: 'qa-analysis-foot' }, '分析模型：' + analysis.model + ' · 只读分析，不写数据'),
            )
          : h('div', { className: 'qa-analysis-muted' }, '选择源码版本后点击「AI 分析此版本」，会基于最近一次提交的 diff 给出变更摘要、风险与建议补充的测试。'),
      ),
      h(
        'div',
        { style: { display: 'grid', gridTemplateColumns: '260px minmax(0, 1fr)', gap: 16, alignItems: 'start' } },
        h(
          'div',
          { className: 'qa-panel' },
          h('div', { className: 'qa-panel-head' }, h('h3', null, '功能模块（' + moduleItems.length + '）')),
          moduleItems.length === 0
            ? h(Empty, { text: '还没有功能模块：先到「功能需求」新建。' })
            : h(
                'div',
                { style: { display: 'flex', flexDirection: 'column', gap: 2, padding: '6px 8px 10px' } },
                moduleItems.map((mod) => {
                  const active = mod.id === activeId
                  return h(
                    'button',
                    {
                      key: mod.id,
                      type: 'button',
                      onClick: () => setSelectedId(mod.id),
                      'aria-pressed': active,
                      style: {
                        textAlign: 'left',
                        border: 0,
                        borderRadius: 8,
                        padding: '8px 10px',
                        cursor: 'pointer',
                        color: 'inherit',
                        font: 'inherit',
                        display: 'flex',
                        flexDirection: 'column',
                        gap: 2,
                        background: active ? 'var(--dsw-alias-interactive-bg-hover, rgba(6,6,6,0.08))' : 'transparent',
                      },
                    },
                    h('span', { style: { fontSize: 13, fontWeight: active ? 600 : 400 } }, mod.name),
                    h('span', { className: 'qa-hint', style: { fontSize: 11 } }, mod.id + ' · ' + (testpoints.data?.items ?? []).filter((item) => item.moduleId === mod.id).length + ' 个测试点'),
                  )
                }),
              ),
        ),
        selected
          ? h(
              'div',
              { className: 'qa-panel' },
              h(
                'div',
                { className: 'qa-panel-head' },
                h('div', null, h('h3', null, selected.name), h('span', { className: 'qa-hint' }, selected.id + ' · 规则 ' + selected.ruleCount + ' · 用例 ' + selected.caseCount + ' · 待澄清 ' + openClarifications.length)),
                h(Badge, { status: selected.status }),
              ),
              h(
                'div',
                { className: 'qa-row', style: { gap: 4, padding: '0 0 6px' } },
                h('button', { className: 'qa-tab' + (tab === 'testpoints' ? ' qa-tab-active' : ''), onClick: () => setTab('testpoints') }, '测试点（' + tpItems.length + '）'),
                h('button', { className: 'qa-tab' + (tab === 'rules' ? ' qa-tab-active' : ''), onClick: () => setTab('rules') }, '规则与证据（' + ruleItems.length + '）'),
                h('button', { className: 'qa-tab' + (tab === 'scope' ? ' qa-tab-active' : ''), onClick: () => setTab('scope') }, '梳理范围'),
              ),
              tab === 'testpoints'
                ? tpItems.length === 0
                  ? h(Empty, { text: '该模块还没有测试点：到「测试点」新建，或用 AI 生成草稿。' })
                  : h(
                      'table',
                      { className: 'qa-table' },
                      h('thead', null, h('tr', null, h('th', null, '编号'), h('th', null, '标题'), h('th', null, '分类'), h('th', null, '优先级'), h('th', null, '状态'))),
                      h(
                        'tbody',
                        null,
                        tpItems.map((tp) =>
                          h(
                            'tr',
                            { key: tp.id },
                            h('td', { className: 'qa-mono' }, tp.id),
                            h('td', { className: 'qa-ellipsis', title: tp.title }, tp.title),
                            h('td', null, CATEGORY_LABEL[tp.category] ?? tp.category),
                            h('td', null, tp.priority),
                            h('td', null, h(Badge, { status: tp.status })),
                          ),
                        ),
                      ),
                    )
                : null,
              tab === 'rules'
                ? ruleItems.length === 0
                  ? h(Empty, { text: '该模块还没有业务规则：到「业务规则」新建。' })
                  : h(
                      'div',
                      { className: 'qa-stack' },
                      h(
                        'table',
                        { className: 'qa-table' },
                        h('thead', null, h('tr', null, h('th', null, '编号'), h('th', null, '规则'), h('th', null, '状态'), h('th', null, '更新时间'))),
                        h(
                          'tbody',
                          null,
                          ruleItems.map((rule) =>
                            h(
                              'tr',
                              { key: rule.id },
                              h('td', { className: 'qa-mono' }, rule.id),
                              h('td', { className: 'qa-ellipsis', title: rule.title }, rule.title),
                              h('td', null, h(Badge, { status: rule.status })),
                              h('td', { className: 'qa-hint' }, nowText(rule.updatedAt)),
                            ),
                          ),
                        ),
                      ),
                      h(
                        'div',
                        { className: 'qa-analysis-panel' },
                        h('div', { className: 'qa-analysis-title' }, '代码证据'),
                        h('div', { className: 'qa-analysis-muted' }, '当前版本未接入代码索引，暂以「源码与版本」页的最近提交作为版本线索；接入代码检索后再补充逐条规则的文件/行号证据。'),
                        latestCommit ? h('div', { className: 'qa-mono', style: { fontSize: 12 } }, latestCommit.hash + ' ' + latestCommit.subject) : null,
                      ),
                    )
                : null,
              tab === 'scope'
                ? h(
                    'div',
                    { className: 'qa-stack' },
                    h('p', { className: 'qa-analysis-summary' }, selected.description ? selected.description : '该模块还没有填写说明。'),
                    h(
                      'dl',
                      { className: 'qa-kv' },
                      h(Kv, { label: '模块编号' }, selected.id),
                      h(Kv, { label: '业务规则' }, String(selected.ruleCount)),
                      h(Kv, { label: '测试用例' }, String(selected.caseCount) + '（当前模块 ' + caseCount + '）'),
                      h(Kv, { label: '测试点' }, String(tpItems.length)),
                      h(Kv, { label: '待澄清' }, String(openClarifications.length)),
                      h(Kv, { label: '最近更新' }, nowText(selected.updatedAt)),
                    ),
                    openClarifications.length > 0
                      ? h(
                          'div',
                          { className: 'qa-analysis-block' },
                          h('h5', null, '待澄清事项'),
                          h('ul', { className: 'qa-gap-list' }, openClarifications.map((item) => h('li', { key: item.id }, item.title + (item.detail ? '：' + item.detail : '')))),
                        )
                      : h('div', { className: 'qa-analysis-muted' }, '该模块没有待澄清事项。'),
                  )
                : null,
            )
          : h('div', { className: 'qa-panel' }, h(Empty, { text: '先在「功能需求」建立功能模块，业务分析会按模块汇总测试点、规则与待澄清。' })),
      ),
    )
  }

  /** 变更影响：Git 版本只读信息 + 宿主 LLM 的变更影响分析（不写数据）。 */
  function ChangeImpactPage(): JSX.Element {
    const source = useLoad<SourceOverviewItem>(() => call('/qa/api/source/overview'), [])
    const modules = useLoad<{ items: KnowledgeModuleItem[] }>(() => call('/qa/api/function-modules'), [])
    const [hint, setHint] = useState('')
    const [busy, setBusy] = useState(false)
    const [analysis, setAnalysis] = useState<SourceAnalyzeResult | null>(null)
    const [error, setError] = useState<string | null>(null)
    const analyze = async (): Promise<void> => {
      setBusy(true)
      setError(null)
      try {
        const data = await call('/qa/api/source/analyze', { method: 'POST', body: JSON.stringify({ hint: hint.trim() ? hint.trim() : undefined }) })
        setAnalysis(data as SourceAnalyzeResult)
      } catch (err) {
        setError(err instanceof Error ? err.message : String(err))
      } finally {
        setBusy(false)
      }
    }
    const commits = source.data?.commits ?? []
    const moduleItems = modules.data?.items ?? []
    const analysisText = analysis ? [analysis.summary].concat(analysis.risks, analysis.testSuggestions).join(' ') : ''
    const affected = analysis ? moduleItems.filter((mod) => analysisText.indexOf(mod.name) >= 0 || analysisText.indexOf(mod.id) >= 0) : []
    const latest = commits[0] ?? null
    return h(
      'div',
      { className: 'qa-stack' },
      h(ErrorBanner, { error: source.error ?? modules.error ?? error }),
      h(
        'div',
        { className: 'qa-panel' },
        h('div', { className: 'qa-panel-head' }, h('h3', null, '版本信息'), h('button', { className: 'qa-btn', disabled: source.loading, onClick: () => source.reload() }, source.loading ? '刷新中…' : '刷新')),
        source.data
          ? h(
              'div',
              { className: 'qa-stack' },
              h(
                'dl',
                { className: 'qa-kv' },
                h(Kv, { label: '仓库' }, h('span', { title: source.data.repo }, shortRepoPath(source.data.repo))),
                h(Kv, { label: '分支' }, source.data.branch),
                h(Kv, { label: '工作区变更' }, source.data.status.length + ' 个文件'),
                h(Kv, { label: '最新提交' }, latest ? latest.hash + ' · ' + latest.date + ' · ' + latest.subject : '暂无提交'),
              ),
              commits.length > 0
                ? h(
                    'table',
                    { className: 'qa-table' },
                    h('thead', null, h('tr', null, h('th', null, '提交'), h('th', null, '日期'), h('th', null, '作者'), h('th', null, '说明'))),
                    h('tbody', null, commits.slice(0, 10).map((commit) => h('tr', { key: commit.hash }, h('td', { className: 'qa-mono' }, commit.hash), h('td', null, commit.date), h('td', null, commit.author), h('td', { className: 'qa-ellipsis', title: commit.subject }, commit.subject)))),
                  )
                : null,
            )
          : h('div', { className: 'qa-hint' }, '加载中…'),
      ),
      h(
        'div',
        { className: 'qa-panel' },
        h('div', { className: 'qa-panel-head' }, h('h3', null, 'AI 变更影响分析'), h('span', { className: 'qa-hint' }, '基于最近一次提交的 diff 只读分析，不写数据')),
        h(
          'div',
          { className: 'qa-row', style: { alignItems: 'flex-end', paddingBottom: 10 } },
          h(Field, { label: '补充说明（可选）' }, h('input', { value: hint, placeholder: '例如重点关注订单与支付链路', onChange: (event: React.ChangeEvent<HTMLInputElement>) => setHint(event.target.value), style: { width: 320 } })),
          h('button', { className: 'qa-btn qa-btn-primary', disabled: busy, onClick: () => { void analyze() } }, busy ? '分析中…' : '分析变更影响'),
        ),
        analysis
          ? h(
              'div',
              { className: 'qa-analysis-panel' },
              h('p', { className: 'qa-analysis-summary' }, analysis.summary),
              h('div', { className: 'qa-analysis-block' }, h('h5', null, '风险'), h('ul', { className: 'qa-analysis-list' }, analysis.risks.map((item, index) => h('li', { key: index }, item)))),
              h('div', { className: 'qa-analysis-block' }, h('h5', null, '建议补充的测试'), h('ul', { className: 'qa-analysis-list' }, analysis.testSuggestions.map((item, index) => h('li', { key: index }, item)))),
              h('div', { className: 'qa-analysis-foot' }, '分析模型：' + analysis.model + ' · 结果只读，不回写用例'),
            )
          : h('div', { className: 'qa-analysis-muted' }, '尚未分析：点击「分析变更影响」后，这里会列出变更摘要、风险与建议补充的测试。LLM 不可用时请检查宿主的模型配置。'),
      ),
      h(
        'div',
        { className: 'qa-panel' },
        h('div', { className: 'qa-panel-head' }, h('h3', null, '可能受影响的模块（' + affected.length + '）'), h('span', { className: 'qa-hint' }, '按分析文本命中的模块名称/编号派生，仅作回归范围参考')),
        analysis === null
          ? h(Empty, { text: '完成一次变更分析后，这里会列出分析文本中命中名称或编号的功能模块。' })
          : affected.length === 0
            ? h(Empty, { text: '本次分析文本没有命中已有功能模块；可在分析时补充说明，或先补齐功能模块名称。' })
            : h(
                'table',
                { className: 'qa-table' },
                h('thead', null, h('tr', null, h('th', null, '功能模块'), h('th', null, '编号'), h('th', null, '业务规则'), h('th', null, '测试用例'), h('th', null, '状态'))),
                h('tbody', null, affected.map((mod) => h('tr', { key: mod.id }, h('td', null, mod.name), h('td', { className: 'qa-mono' }, mod.id), h('td', null, mod.ruleCount), h('td', null, mod.caseCount), h('td', null, h(Badge, { status: mod.status }))))),
              ),
      ),
    )
  }

  interface RegressionListEntry {
    key: string
    kind: string
    objectId: string
    title: string
    moduleId: string
    reason: string
  }

  /** 回归清单：由未关闭缺陷、最近失败运行、无对应用例的测试点/规则派生（只读，不写库）。 */
  function RegressionPage(): JSX.Element {
    const testpoints = useLoad<{ items: AnalysisTpItem[] }>(() => call('/qa/api/testpoints'), [])
    const rules = useLoad<{ items: AnalysisRuleItem[] }>(() => call('/qa/api/business-rules'), [])
    const runs = useLoad<{ items: RunRecord[] }>(() => call('/qa/api/runs?limit=100'), [])
    const defects = useLoad<{ items: DefectRecord[] }>(() => call('/qa/api/defects'), [])
    const modules = useLoad<{ items: KnowledgeModuleItem[] }>(() => call('/qa/api/function-modules'), [])
    const [kindFilter, setKindFilter] = useState('')
    const [moduleFilter, setModuleFilter] = useState('')
    const tpItems = testpoints.data?.items ?? []
    const ruleItems = rules.data?.items ?? []
    const runItems = runs.data?.items ?? []
    const defectItems = defects.data?.items ?? []
    const moduleItems = modules.data?.items ?? []
    const caseCountByModule: Record<string, number> = {}
    moduleItems.forEach((mod) => { caseCountByModule[mod.id] = mod.caseCount })
    const cutoff = Date.now() - 14 * 24 * 60 * 60 * 1000
    const entries: RegressionListEntry[] = []
    defectItems.forEach((defect) => {
      if (defect.status === 'closed') return
      entries.push({ key: 'defect:' + defect.id, kind: '缺陷', objectId: defect.id, title: defect.title, moduleId: '', reason: '未关闭（' + STATUS_LABEL[defect.status] + '）：' + defect.severity + (defect.runId ? ' · 关联运行 ' + defect.runId : '') })
    })
    runItems.forEach((run) => {
      if (run.status !== 'failed' && run.status !== 'error') return
      const started = Date.parse(run.startedAt)
      if (Number.isFinite(started) && started < cutoff) return
      entries.push({ key: 'run:' + run.id, kind: '运行', objectId: run.id, title: run.request.method + ' ' + run.request.url, moduleId: '', reason: '最近执行 ' + statusMeta(run.status).label + (run.error ? '：' + run.error.slice(0, 80) : '') })
    })
    tpItems.forEach((tp) => {
      if (tp.status !== 'confirmed') return
      if ((caseCountByModule[tp.moduleId ?? ''] ?? 0) > 0) return
      entries.push({ key: 'tp:' + tp.id, kind: '测试点', objectId: tp.id, title: tp.title, moduleId: tp.moduleId ?? '', reason: '所在模块还没有测试用例，回归时需人工确认' })
    })
    ruleItems.forEach((rule) => {
      if (rule.status !== 'confirmed') return
      if ((caseCountByModule[rule.moduleId ?? ''] ?? 0) > 0) return
      entries.push({ key: 'rule:' + rule.id, kind: '业务规则', objectId: rule.id, title: rule.title, moduleId: rule.moduleId ?? '', reason: '所在模块还没有测试用例，规则未被覆盖' })
    })
    const kinds = entries.map((item) => item.kind).filter((value, index, list) => list.indexOf(value) === index)
    const filtered = entries.filter((item) => (kindFilter ? item.kind === kindFilter : true) && (moduleFilter ? (item.moduleId || 'none') === moduleFilter : true))
    const moduleName = (id: string): string => {
      if (!id) return '—'
      const hit = moduleItems.filter((mod) => mod.id === id)[0]
      return hit ? hit.name : id
    }
    return h(
      'div',
      { className: 'qa-stack' },
      h(ErrorBanner, { error: testpoints.error ?? rules.error ?? runs.error ?? defects.error ?? modules.error }),
      h(
        'div',
        { className: 'qa-grid' },
        h(StatCard, { label: '回归条目', value: entries.length, hint: '按下列派生规则汇总' }),
        h(StatCard, { label: '未关闭缺陷', value: defectItems.filter((item) => item.status !== 'closed').length, hint: '缺陷管理中的 open / 处理中 / 已修复' }),
        h(StatCard, { label: '失败运行', value: runItems.filter((item) => (item.status === 'failed' || item.status === 'error') && Date.parse(item.startedAt) >= cutoff).length, hint: '最近 14 天内的失败或异常运行' }),
        h(StatCard, { label: '未覆盖测试点', value: entries.filter((item) => item.kind === '测试点').length, hint: '已确认但所在模块没有用例' }),
      ),
      h(
        'div',
        { className: 'qa-panel' },
        h(
          'div',
          { className: 'qa-panel-head' },
          h('div', null, h('h3', null, '回归清单（' + filtered.length + '）'), h('span', { className: 'qa-hint' }, '派生规则：未关闭缺陷 · 最近 14 天失败运行 · 无用例模块下已确认的测试点与业务规则；只读，不写库')),
          h(
            'div',
            { className: 'qa-row', style: { gap: 8, alignItems: 'center' } },
            h(QaSelect, { value: kindFilter, 'aria-label': '按类型筛选', onChange: (event: React.ChangeEvent<HTMLSelectElement>) => setKindFilter(event.target.value) }, h('option', { value: '' }, '全部类型'), kinds.map((kind) => h('option', { key: kind, value: kind }, kind))),
            h(
              QaSelect,
              { value: moduleFilter, 'aria-label': '按模块筛选', onChange: (event: React.ChangeEvent<HTMLSelectElement>) => setModuleFilter(event.target.value) },
              h('option', { value: '' }, '全部模块'),
              h('option', { value: 'none' }, '未关联模块'),
              moduleItems.map((mod) => h('option', { key: mod.id, value: mod.id }, mod.name)),
            ),
            h('button', { className: 'qa-btn', onClick: () => { testpoints.reload(); rules.reload(); runs.reload(); defects.reload(); modules.reload() } }, '刷新'),
          ),
        ),
        filtered.length === 0
          ? h(Empty, { text: entries.length === 0 ? '当前没有需要回归的条目：缺陷全已关闭、最近 14 天没有失败运行，测试点与规则都有用例覆盖。' : '当前筛选条件下没有条目，试试切换类型或模块。' })
          : h(
              'table',
              { className: 'qa-table' },
              h('thead', null, h('tr', null, h('th', null, '类型'), h('th', null, '对象'), h('th', null, '说明'), h('th', null, '功能模块'), h('th', null, '回归依据'))),
              h(
                'tbody',
                null,
                filtered.map((item) =>
                  h(
                    'tr',
                    { key: item.key },
                    h('td', null, h('span', { className: 'qa-pill' }, item.kind)),
                    h('td', { className: 'qa-mono' }, item.objectId),
                    h('td', { className: 'qa-ellipsis', title: item.title }, item.title),
                    h('td', null, moduleName(item.moduleId)),
                    h('td', { className: 'qa-hint' }, item.reason),
                  ),
                ),
              ),
            ),
      ),
    )
  }

  /** APP 自动化「快速开始」：新手引导 + 资产概览。 */

  return {
    OverviewTab,
    DocsTab,
    TestPointsTab,
    CasesTab,
    ReviewBadge,
    FunctionModulesPage,
    BusinessRulesPage,
    FunctionalCasesPage,
    ClarificationsPage,
    CoverageAuditPage,
    KnowledgeDataPage,
    SettingsDataPage,
    SourcePage,
    ExperiencePage,
    RequirementCoveragePage,
    TraceabilityPage,
    KnowledgePage,
    BusinessAnalysisPage,
    ChangeImpactPage,
    RegressionPage,
  }
}
