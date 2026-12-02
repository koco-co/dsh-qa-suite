/**
 * qa-suite client（M1）：DSH Web GUI 内的「AI 测试平台」整页工作台。
 *
 * 单文件产物：ModuleLoader factory 内 require('react')，不打包 React。
 * 页面：概览 / 知识库 / 测试点 / 用例；数据来自 /qa/api（loopback + 本机令牌）。
 */

interface QaModuleLoader {
  load(mod: { id: string; factory: (req: (id: string) => unknown) => unknown }): void
}

declare global {
  interface Window {
    __ModuleLoader__: QaModuleLoader
  }
}

const STYLE_ID = 'qa-suite-style'

const CSS_TEXT = `
.qa-page { display:flex; flex-direction:column; gap:16px; padding:20px 24px 32px; height:100%; overflow:auto; color:var(--dsh-color-text, #1f2328); font-size:13px; }
.qa-head { display:flex; align-items:flex-start; justify-content:space-between; gap:16px; }
.qa-title { font-size:18px; font-weight:600; margin:0; }
.qa-sub { margin:4px 0 0; color:var(--dsh-color-text-secondary, #6b7280); font-size:12px; }
.qa-badge-version { font-size:11px; padding:2px 8px; border-radius:999px; background:#eef4fb; color:#247bbf; border:1px solid #d5e5f5; }
.qa-tabs { display:flex; gap:4px; border-bottom:1px solid var(--dsh-color-border, #e5e7eb); }
.qa-tab { appearance:none; border:0; background:transparent; padding:8px 14px; font-size:13px; color:#6b7280; border-bottom:2px solid transparent; cursor:pointer; }
.qa-tab:hover { color:#1f2328; }
.qa-tab-active { color:#247bbf; border-bottom-color:#247bbf; font-weight:600; }
.qa-grid { display:grid; grid-template-columns:repeat(auto-fit, minmax(180px, 1fr)); gap:12px; }
.qa-card { border:1px solid #e5e7eb; border-radius:10px; padding:14px 16px; background:#fff; }
.qa-card h3 { margin:0 0 6px; font-size:12px; font-weight:500; color:#6b7280; }
.qa-num { font-size:26px; font-weight:600; line-height:1.1; }
.qa-panel { border:1px solid #e5e7eb; border-radius:10px; background:#fff; overflow:hidden; }
.qa-panel-head { display:flex; align-items:center; justify-content:space-between; padding:12px 16px; border-bottom:1px solid #eef0f3; gap:12px; }
.qa-panel-head h3 { margin:0; font-size:13px; font-weight:600; }
.qa-table { width:100%; border-collapse:collapse; font-size:12px; }
.qa-table th { text-align:left; padding:9px 16px; color:#6b7280; font-weight:500; background:#fafbfc; border-bottom:1px solid #eef0f3; white-space:nowrap; }
.qa-table td { padding:10px 16px; border-bottom:1px solid #f2f4f7; vertical-align:top; }
.qa-table tr:last-child td { border-bottom:0; }
.qa-mono { font-family:ui-monospace, SFMono-Regular, Menlo, monospace; font-size:11px; color:#6b7280; }
.qa-badge { display:inline-block; font-size:11px; padding:1px 8px; border-radius:999px; border:1px solid transparent; }
.qa-badge-draft { background:#fff7e6; color:#b45309; border-color:#fde3b3; }
.qa-badge-confirmed { background:#ecfdf5; color:#047857; border-color:#b7ebd4; }
.qa-badge-deprecated { background:#f3f4f6; color:#6b7280; border-color:#e5e7eb; }
.qa-btn { appearance:none; border:1px solid #d5d9e0; background:#fff; color:#1f2328; font-size:12px; padding:5px 12px; border-radius:7px; cursor:pointer; }
.qa-btn:hover { background:#f7f9fc; }
.qa-btn-primary { background:#247bbf; border-color:#247bbf; color:#fff; }
.qa-btn-primary:hover { background:#1f6cab; }
.qa-btn:disabled { opacity:.5; cursor:not-allowed; }
.qa-form { display:flex; flex-direction:column; gap:10px; padding:14px 16px; border-top:1px dashed #e5e7eb; background:#fbfcfe; }
.qa-field { display:flex; flex-direction:column; gap:4px; }
.qa-field label { font-size:11px; color:#6b7280; }
.qa-field input, .qa-field textarea, .qa-field select { font:inherit; font-size:12px; padding:7px 9px; border:1px solid #d5d9e0; border-radius:7px; background:#fff; color:inherit; }
.qa-field textarea { min-height:64px; resize:vertical; }
.qa-row { display:flex; gap:8px; align-items:flex-end; flex-wrap:wrap; }
.qa-form-actions { display:flex; gap:8px; justify-content:flex-end; }
.qa-empty { padding:28px 16px; text-align:center; color:#9ca3af; font-size:12px; }
.qa-error { border:1px solid #fecaca; background:#fef2f2; color:#b91c1c; padding:8px 12px; border-radius:8px; font-size:12px; }
.qa-hint { color:#6b7280; font-size:12px; line-height:1.7; }
.qa-chip { display:inline-flex; align-items:center; gap:4px; font-size:11px; color:#6b7280; }
`

function ensureStyle(doc: Document): void {
  if (doc.getElementById(STYLE_ID)) return
  const style = doc.createElement('style')
  style.id = STYLE_ID
  style.textContent = CSS_TEXT
  doc.head.appendChild(style)
}

window.__ModuleLoader__.load({
  id: 'dsh-qa-suite',
  factory(req) {
    const React = req('react') as typeof import('react')
    const { useEffect, useState, useCallback } = React
    const h = React.createElement

    let cachedToken: string | null = null

    async function call(path: string, init: RequestInit = {}): Promise<any> {
      if (!cachedToken) {
        const boot = await fetch('/qa/api/bootstrap')
        const data = await boot.json()
        if (!boot.ok || !data?.token) throw new Error(data?.error ?? '无法获取本机令牌（请通过 127.0.0.1 打开）')
        cachedToken = data.token as string
      }
      const res = await fetch(path, {
        ...init,
        headers: {
          'content-type': 'application/json',
          ...(init.headers as Record<string, string> | undefined),
          'x-qa-token': cachedToken as string,
        },
      })
      const data = await res.json().catch(() => ({}))
      if (!res.ok) throw new Error(data?.error ?? `HTTP ${res.status}`)
      return data
    }

    interface AsyncState<T> {
      data: T | null
      error: string | null
      loading: boolean
      reload: () => void
    }

    function useLoad<T>(loader: () => Promise<T>, deps: unknown[]): AsyncState<T> {
      const [data, setData] = useState<T | null>(null)
      const [error, setError] = useState<string | null>(null)
      const [loading, setLoading] = useState(true)
      const [tick, setTick] = useState(0)
      const reload = useCallback(() => setTick((v) => v + 1), [])
      useEffect(() => {
        let alive = true
        setLoading(true)
        setError(null)
        loader()
          .then((value) => {
            if (alive) setData(value)
          })
          .catch((err: unknown) => {
            if (alive) setError(err instanceof Error ? err.message : String(err))
          })
          .finally(() => {
            if (alive) setLoading(false)
          })
        return () => {
          alive = false
        }
        // eslint-disable-next-line react-hooks/exhaustive-deps
      }, [tick, ...deps])
      return { data, error, loading, reload }
    }

    const nowText = (iso: string | undefined): string => {
      if (!iso) return '-'
      const date = new Date(iso)
      return Number.isNaN(date.getTime()) ? iso : date.toLocaleString()
    }

    const STATUS_LABEL: Record<string, string> = {
      draft: '草稿',
      confirmed: '已确认',
      deprecated: '已废弃',
    }
    const CATEGORY_LABEL: Record<string, string> = {
      functional: '功能',
      api: '接口',
      web: 'Web',
      perf: '性能',
      security: '安全',
      compat: '兼容',
    }
    const KIND_LABEL: Record<string, string> = { manual: '手工', api: '接口', web: 'Web' }

    function Badge({ status }: { status: string }): JSX.Element {
      const cls =
        status === 'confirmed' ? 'qa-badge-confirmed' : status === 'draft' ? 'qa-badge-draft' : 'qa-badge-deprecated'
      return h('span', { className: `qa-badge ${cls}` }, STATUS_LABEL[status] ?? status)
    }

    function Empty({ text }: { text: string }): JSX.Element {
      return h('div', { className: 'qa-empty' }, text)
    }

    function Field(props: { label: string; children?: React.ReactNode }): JSX.Element {
      return h('div', { className: 'qa-field' }, h('label', null, props.label), props.children)
    }

    function ErrorBanner({ error }: { error: string | null }): JSX.Element | null {
      if (!error) return null
      return h('div', { className: 'qa-error' }, error)
    }

    interface OverviewData {
      project: { id: string; key: string; name: string } | null
      counts: { docs: number; testpoints: number; cases: number; projects: number }
      recentDocs: Array<{ id: string; title: string; status: string; updatedAt: string }>
    }

    function OverviewTab(): JSX.Element {
      const overview = useLoad<OverviewData>(() => call('/qa/api/overview'), [])
      const health = useLoad<any>(() => call('/qa/api/health'), [])
      const storage = health.data?.storage
      const counts = overview.data?.counts
      return h(
        'div',
        { className: 'qa-grid', style: { gridTemplateColumns: '1fr' } },
        h(ErrorBanner, { error: overview.error ?? health.error }),
        h(
          'div',
          { className: 'qa-grid' },
          h('div', { className: 'qa-card' }, h('h3', null, '需求文档'), h('div', { className: 'qa-num' }, counts ? counts.docs : '—'), h('div', { className: 'qa-hint' }, '知识库中的 PRD / OpenAPI / 截图说明')),
          h('div', { className: 'qa-card' }, h('h3', null, '测试点'), h('div', { className: 'qa-num' }, counts ? counts.testpoints : '—'), h('div', { className: 'qa-hint' }, '从需求拆出、可追溯的业务规则点')),
          h('div', { className: 'qa-card' }, h('h3', null, '用例'), h('div', { className: 'qa-num' }, counts ? counts.cases : '—'), h('div', { className: 'qa-hint' }, '手工 / 接口 / Web 用例')),
          h('div', { className: 'qa-card' }, h('h3', null, '存储与鉴权'), h('div', { className: 'qa-num' }, storage?.state === 'open' ? '正常' : '异常'), h('div', { className: 'qa-hint' }, storage ? `域 ${storage.domain} v${storage.version}；仅 127.0.0.1 + 本机令牌` : '加载中…')),
        ),
        h(
          'div',
          { className: 'qa-panel' },
          h('div', { className: 'qa-panel-head' }, h('h3', null, '最近更新文档'), h('span', { className: 'qa-mono' }, overview.data?.project ? `${overview.data.project.id} · ${overview.data.project.name}` : '')),
          overview.data && overview.data.recentDocs.length > 0
            ? h(
                'table',
                { className: 'qa-table' },
                h('thead', null, h('tr', null, h('th', null, '编号'), h('th', null, '标题'), h('th', null, '状态'), h('th', null, '更新时间'))),
                h(
                  'tbody',
                  null,
                  overview.data.recentDocs.map((doc) =>
                    h('tr', { key: doc.id }, h('td', { className: 'qa-mono' }, doc.id), h('td', null, doc.title), h('td', null, h(Badge, { status: doc.status })), h('td', { className: 'qa-hint' }, nowText(doc.updatedAt))),
                  ),
                ),
              )
            : h(Empty, { text: '还没有文档。切到「知识库」粘贴一份 PRD 试试。' }),
        ),
        h('div', { className: 'qa-hint' }, 'M2 已接入：接口 OpenAPI 导入、环境变量、接口调试执行与运行记录（仅回环地址）。AI 生成走「QA 测试模式」预设的 qa.* 工具（只写草稿）。Web 自动化与节点流在 M3。'),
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
      const docs = useLoad<{ items: DocItem[] }>(() => call('/qa/api/docs'), [])
      const [openForm, setOpenForm] = useState(false)
      const [title, setTitle] = useState('')
      const [content, setContent] = useState('')
      const [busy, setBusy] = useState(false)
      const [error, setError] = useState<string | null>(null)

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

      const items = docs.data?.items ?? []
      return h(
        'div',
        { style: { display: 'flex', flexDirection: 'column', gap: 12 } },
        h(ErrorBanner, { error: docs.error ?? error }),
        h(
          'div',
          { className: 'qa-panel' },
          h('div', { className: 'qa-panel-head' }, h('h3', null, `需求文档（${items.length}）`), h('button', { className: 'qa-btn qa-btn-primary', onClick: () => setOpenForm((v) => !v) }, openForm ? '收起' : '新建文档')),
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
                      h('td', null, doc.status === 'draft' ? h('button', { className: 'qa-btn', onClick: () => confirm(doc.id) }, '确认') : h('span', { className: 'qa-hint' }, '已生效')),
                    ),
                  ),
                ),
              )
            : h(Empty, { text: '暂无文档：粘贴 PRD 或 OpenAPI 文本，M1 先存原文，M2 起接 AI 解析。' }),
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
      )
    }

    interface TpItem {
      id: string
      title: string
      status: string
      category: string
      priority: string
      description: string
      updatedAt: string
    }

    function TestPointsTab(): JSX.Element {
      const list = useLoad<{ items: TpItem[] }>(() => call('/qa/api/testpoints'), [])
      const [openForm, setOpenForm] = useState(false)
      const [title, setTitle] = useState('')
      const [category, setCategory] = useState('functional')
      const [priority, setPriority] = useState('P2')
      const [description, setDescription] = useState('')
      const [busy, setBusy] = useState(false)
      const [error, setError] = useState<string | null>(null)

      const submit = async (event: React.FormEvent): Promise<void> => {
        event.preventDefault()
        setBusy(true)
        setError(null)
        try {
          await call('/qa/api/testpoints', { method: 'POST', body: JSON.stringify({ title, category, priority, description }) })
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
          h('div', { className: 'qa-panel-head' }, h('h3', null, `测试点（${items.length}）`), h('button', { className: 'qa-btn qa-btn-primary', onClick: () => setOpenForm((v) => !v) }, openForm ? '收起' : '新建测试点')),
          items.length > 0
            ? h(
                'table',
                { className: 'qa-table' },
                h('thead', null, h('tr', null, h('th', null, '编号'), h('th', null, '标题'), h('th', null, '分类'), h('th', null, '优先级'), h('th', null, '状态'), h('th', null, '操作'))),
                h(
                  'tbody',
                  null,
                  items.map((tp) =>
                    h(
                      'tr',
                      { key: tp.id },
                      h('td', { className: 'qa-mono' }, tp.id),
                      h('td', null, tp.title, tp.description ? h('div', { className: 'qa-hint' }, tp.description.slice(0, 60)) : null),
                      h('td', null, CATEGORY_LABEL[tp.category] ?? tp.category),
                      h('td', null, tp.priority),
                      h('td', null, h(Badge, { status: tp.status })),
                      h('td', null, tp.status === 'draft' ? h('button', { className: 'qa-btn', onClick: () => confirm(tp.id) }, '确认') : h('span', { className: 'qa-hint' }, '已生效')),
                    ),
                  ),
                ),
              )
            : h(Empty, { text: '暂无测试点：M2 起由 AI 从需求文档生成草稿，先手工建一条也可以。' }),
          openForm
            ? h(
                'form',
                { className: 'qa-form', onSubmit: submit },
                h(Field, { label: '标题' }, h('input', { value: title, onChange: (e: React.ChangeEvent<HTMLInputElement>) => setTitle(e.target.value), placeholder: '例如：登录接口在错误密码时返回 401', required: true })),
                h(
                  'div',
                  { className: 'qa-row' },
                  h(Field, { label: '分类' }, h('select', { value: category, onChange: (e: React.ChangeEvent<HTMLSelectElement>) => setCategory(e.target.value) }, Object.entries(CATEGORY_LABEL).map(([value, label]) => h('option', { key: value, value }, label)))),
                  h(Field, { label: '优先级' }, h('select', { value: priority, onChange: (e: React.ChangeEvent<HTMLSelectElement>) => setPriority(e.target.value) }, ['P0', 'P1', 'P2', 'P3'].map((value) => h('option', { key: value, value }, value)))),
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
      updatedAt: string
    }

    function CasesTab(): JSX.Element {
      const list = useLoad<{ items: CaseItem[] }>(() => call('/qa/api/cases'), [])
      const [openForm, setOpenForm] = useState(false)
      const [title, setTitle] = useState('')
      const [kind, setKind] = useState('manual')
      const [priority, setPriority] = useState('P2')
      const [stepsText, setStepsText] = useState('')
      const [busy, setBusy] = useState(false)
      const [error, setError] = useState<string | null>(null)

      const submit = async (event: React.FormEvent): Promise<void> => {
        event.preventDefault()
        setBusy(true)
        setError(null)
        try {
          const steps = stepsText
            .split('\n')
            .map((line) => line.trim())
            .filter(Boolean)
          await call('/qa/api/cases', { method: 'POST', body: JSON.stringify({ title, kind, priority, steps }) })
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

      const items = list.data?.items ?? []
      return h(
        'div',
        { style: { display: 'flex', flexDirection: 'column', gap: 12 } },
        h(ErrorBanner, { error: list.error ?? error }),
        h(
          'div',
          { className: 'qa-panel' },
          h('div', { className: 'qa-panel-head' }, h('h3', null, `测试用例（${items.length}）`), h('button', { className: 'qa-btn qa-btn-primary', onClick: () => setOpenForm((v) => !v) }, openForm ? '收起' : '新建用例')),
          items.length > 0
            ? h(
                'table',
                { className: 'qa-table' },
                h('thead', null, h('tr', null, h('th', null, '编号'), h('th', null, '标题'), h('th', null, '类型'), h('th', null, '优先级'), h('th', null, '状态'), h('th', null, '操作'))),
                h(
                  'tbody',
                  null,
                  items.map((item) =>
                    h(
                      'tr',
                      { key: item.id },
                      h('td', { className: 'qa-mono' }, item.id),
                      h('td', null, item.title, h('div', { className: 'qa-hint' }, item.steps.length > 0 ? `${item.steps.length} 个步骤` : '无步骤')),
                      h('td', null, KIND_LABEL[item.kind] ?? item.kind),
                      h('td', null, item.priority),
                      h('td', null, h(Badge, { status: item.status })),
                      h('td', null, item.status === 'draft' ? h('button', { className: 'qa-btn', onClick: () => confirm(item.id) }, '确认') : h('span', { className: 'qa-hint' }, '已生效')),
                    ),
                  ),
                ),
              )
            : h(Empty, { text: '暂无用例：M2 起由 AI 从测试点生成，手工建一条验证链路也可以。' }),
          openForm
            ? h(
                'form',
                { className: 'qa-form', onSubmit: submit },
                h(Field, { label: '标题' }, h('input', { value: title, onChange: (e: React.ChangeEvent<HTMLInputElement>) => setTitle(e.target.value), placeholder: '例如：错误密码登录返回 401 且不泄露账号存在性', required: true })),
                h(
                  'div',
                  { className: 'qa-row' },
                  h(Field, { label: '类型' }, h('select', { value: kind, onChange: (e: React.ChangeEvent<HTMLSelectElement>) => setKind(e.target.value) }, Object.entries(KIND_LABEL).map(([value, label]) => h('option', { key: value, value }, label)))),
                  h(Field, { label: '优先级' }, h('select', { value: priority, onChange: (e: React.ChangeEvent<HTMLSelectElement>) => setPriority(e.target.value) }, ['P0', 'P1', 'P2', 'P3'].map((value) => h('option', { key: value, value }, value)))),
                ),
                h(Field, { label: '步骤（每行一步）' }, h('textarea', { value: stepsText, onChange: (e: React.ChangeEvent<HTMLTextAreaElement>) => setStepsText(e.target.value), placeholder: '打开登录页\n输入错误密码\n点击登录\n断言提示“用户名或密码错误”' })),
                h('div', { className: 'qa-form-actions' }, h('button', { type: 'button', className: 'qa-btn', onClick: () => setOpenForm(false) }, '取消'), h('button', { type: 'submit', className: 'qa-btn qa-btn-primary', disabled: busy }, busy ? '保存中…' : '保存草稿')),
              )
            : null,
        ),
      )
    }

    interface ApiItem {
      id: string
      name: string
      method: string
      path: string
      module: string
      summary: string
      status: string
      updatedAt: string
    }

    function InterfacesTab(): JSX.Element {
      const list = useLoad<{ items: ApiItem[] }>(() => call('/qa/api/interfaces'), [])
      const [showImport, setShowImport] = useState(false)
      const [content, setContent] = useState('')
      const [busy, setBusy] = useState(false)
      const [message, setMessage] = useState<string | null>(null)
      const [error, setError] = useState<string | null>(null)

      const doImport = async (event: React.FormEvent): Promise<void> => {
        event.preventDefault()
        setBusy(true)
        setError(null)
        setMessage(null)
        try {
          const data = await call('/qa/api/interfaces/import', { method: 'POST', body: JSON.stringify({ content }) })
          setMessage(`导入完成：新增 ${data.imported} 个，已存在跳过 ${data.skippedExisting} 个（${data.title}${data.version ? ' ' + data.version : ''}）`)
          setContent('')
          setShowImport(false)
          list.reload()
        } catch (err) {
          setError(err instanceof Error ? err.message : String(err))
        } finally {
          setBusy(false)
        }
      }

      const confirm = async (id: string): Promise<void> => {
        try {
          await call(`/qa/api/interfaces/${id}`, { method: 'PATCH', body: JSON.stringify({ status: 'confirmed' }) })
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
        message ? h('div', { className: 'qa-hint' }, message) : null,
        h(
          'div',
          { className: 'qa-panel' },
          h('div', { className: 'qa-panel-head' }, h('h3', null, `接口（${items.length}）`), h('button', { className: 'qa-btn qa-btn-primary', onClick: () => setShowImport((v) => !v) }, showImport ? '收起' : '导入 OpenAPI')),
          items.length > 0
            ? h(
                'table',
                { className: 'qa-table' },
                h('thead', null, h('tr', null, h('th', null, '编号'), h('th', null, '方法 / 路径'), h('th', null, '名称'), h('th', null, '模块'), h('th', null, '状态'), h('th', null, '操作'))),
                h(
                  'tbody',
                  null,
                  items.map((item) =>
                    h(
                      'tr',
                      { key: item.id },
                      h('td', { className: 'qa-mono' }, item.id),
                      h('td', null, h('span', { className: 'qa-mono' }, item.method), ' ', h('span', { className: 'qa-mono' }, item.path)),
                      h('td', null, item.name, item.summary ? h('div', { className: 'qa-hint' }, item.summary.slice(0, 60)) : null),
                      h('td', { className: 'qa-hint' }, item.module),
                      h('td', null, h(Badge, { status: item.status })),
                      h('td', null, item.status === 'draft' ? h('button', { className: 'qa-btn', onClick: () => confirm(item.id) }, '确认') : h('span', { className: 'qa-hint' }, '已生效')),
                    ),
                  ),
                ),
              )
            : h(Empty, { text: '暂无接口：粘贴 OpenAPI 3 JSON/YAML 导入，或在「运行」页直接调试完整 URL。' }),
          showImport
            ? h(
                'form',
                { className: 'qa-form', onSubmit: doImport },
                h(Field, { label: 'OpenAPI 3 文档（JSON 或 YAML，粘贴原文）' }, h('textarea', { style: { minHeight: 160 }, value: content, onChange: (e: React.ChangeEvent<HTMLTextAreaElement>) => setContent(e.target.value), placeholder: '{"openapi":"3.0.0","paths":{…}}', required: true })),
                h('div', { className: 'qa-form-actions' }, h('button', { type: 'button', className: 'qa-btn', onClick: () => setShowImport(false) }, '取消'), h('button', { type: 'submit', className: 'qa-btn qa-btn-primary', disabled: busy }, busy ? '解析中…' : '解析并导入草稿')),
              )
            : null,
        ),
      )
    }

    interface EnvItem {
      id: string
      name: string
      baseUrl: string
      variables: Array<{ key: string; value: string; secret: boolean }>
      updatedAt: string
    }

    function EnvironmentsTab(): JSX.Element {
      const list = useLoad<{ items: EnvItem[] }>(() => call('/qa/api/environments'), [])
      const [openForm, setOpenForm] = useState(false)
      const [name, setName] = useState('')
      const [baseUrl, setBaseUrl] = useState('')
      const [varsText, setVarsText] = useState('')
      const [busy, setBusy] = useState(false)
      const [error, setError] = useState<string | null>(null)

      const submit = async (event: React.FormEvent): Promise<void> => {
        event.preventDefault()
        setBusy(true)
        setError(null)
        try {
          const variables = varsText
            .split('\n')
            .map((line) => line.trim())
            .filter(Boolean)
            .map((line) => {
              const index = line.indexOf('=')
              return index > 0 ? { key: line.slice(0, index).trim(), value: line.slice(index + 1).trim(), secret: false } : null
            })
            .filter((item): item is { key: string; value: string; secret: boolean } => item !== null)
          await call('/qa/api/environments', { method: 'POST', body: JSON.stringify({ name, baseUrl, variables }) })
          setName('')
          setBaseUrl('')
          setVarsText('')
          setOpenForm(false)
          list.reload()
        } catch (err) {
          setError(err instanceof Error ? err.message : String(err))
        } finally {
          setBusy(false)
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
          h('div', { className: 'qa-panel-head' }, h('h3', null, `测试环境（${items.length}）`), h('button', { className: 'qa-btn qa-btn-primary', onClick: () => setOpenForm((v) => !v) }, openForm ? '收起' : '新建环境')),
          items.length > 0
            ? h(
                'table',
                { className: 'qa-table' },
                h('thead', null, h('tr', null, h('th', null, '编号'), h('th', null, '名称'), h('th', null, 'Base URL'), h('th', null, '变量'), h('th', null, '更新时间'))),
                h(
                  'tbody',
                  null,
                  items.map((item) =>
                    h(
                      'tr',
                      { key: item.id },
                      h('td', { className: 'qa-mono' }, item.id),
                      h('td', null, item.name),
                      h('td', { className: 'qa-mono' }, item.baseUrl),
                      h('td', { className: 'qa-hint' }, item.variables.length > 0 ? item.variables.map((v) => v.key).join(', ') : '—'),
                      h('td', { className: 'qa-hint' }, nowText(item.updatedAt)),
                    ),
                  ),
                ),
              )
            : h(Empty, { text: '暂无环境：执行接口前需要 baseUrl（例如 http://127.0.0.1:4173）与变量。' }),
          openForm
            ? h(
                'form',
                { className: 'qa-form', onSubmit: submit },
                h(Field, { label: '名称' }, h('input', { value: name, onChange: (e: React.ChangeEvent<HTMLInputElement>) => setName(e.target.value), placeholder: '例如：本地靶场', required: true })),
                h(Field, { label: 'Base URL' }, h('input', { value: baseUrl, onChange: (e: React.ChangeEvent<HTMLInputElement>) => setBaseUrl(e.target.value), placeholder: 'http://127.0.0.1:4173', required: true })),
                h(Field, { label: '变量（每行 KEY=VALUE）' }, h('textarea', { value: varsText, onChange: (e: React.ChangeEvent<HTMLTextAreaElement>) => setVarsText(e.target.value), placeholder: 'username=demo\npassword=demo123' })),
                h('div', { className: 'qa-form-actions' }, h('button', { type: 'button', className: 'qa-btn', onClick: () => setOpenForm(false) }, '取消'), h('button', { type: 'submit', className: 'qa-btn qa-btn-primary', disabled: busy }, busy ? '保存中…' : '保存')),
              )
            : null,
        ),
      )
    }

    interface RunItem {
      id: string
      kind: string
      status: string
      startedAt: string
      interfaceId: string | null
      request: { method: string; url: string }
      response: { status: number | null; ms: number; bodyPreview: string } | null
      assertions: Array<{ type: string; ok: boolean; message: string }>
      error: string | null
    }

    function RunsTab(): JSX.Element {
      const list = useLoad<{ items: RunItem[] }>(() => call('/qa/api/runs?limit=30'), [])
      const apis = useLoad<{ items: ApiItem[] }>(() => call('/qa/api/interfaces'), [])
      const envs = useLoad<{ items: EnvItem[] }>(() => call('/qa/api/environments'), [])
      const [interfaceId, setInterfaceId] = useState('')
      const [environmentId, setEnvironmentId] = useState('')
      const [assertText, setAssertText] = useState('')
      const [busy, setBusy] = useState(false)
      const [result, setResult] = useState<{ run: RunItem; result: any } | null>(null)
      const [error, setError] = useState<string | null>(null)

      const execute = async (event: React.FormEvent): Promise<void> => {
        event.preventDefault()
        setBusy(true)
        setError(null)
        let assertions: unknown
        if (assertText.trim()) {
          try {
            assertions = JSON.parse(assertText)
          } catch {
            setError('断言覆盖不是合法 JSON')
            setBusy(false)
            return
          }
          if (!Array.isArray(assertions)) {
            setError('断言覆盖必须是 JSON 数组')
            setBusy(false)
            return
          }
        }
        try {
          const data = await call('/qa/api/execute', {
            method: 'POST',
            body: JSON.stringify({ interfaceId, environmentId: environmentId || null, assertions }),
          })
          setResult(data)
          list.reload()
        } catch (err) {
          setError(err instanceof Error ? err.message : String(err))
        } finally {
          setBusy(false)
        }
      }

      const items = list.data?.items ?? []
      const runStatusLabel: Record<string, string> = { passed: '通过', failed: '失败', error: '错误' }
      return h(
        'div',
        { style: { display: 'flex', flexDirection: 'column', gap: 12 } },
        h(ErrorBanner, { error: list.error ?? error }),
        h(
          'div',
          { className: 'qa-panel' },
          h('div', { className: 'qa-panel-head' }, h('h3', null, '接口调试'), h('span', { className: 'qa-hint' }, '仅允许回环地址；断言与变量提取取自接口定义')),
          h(
            'form',
            { className: 'qa-form', onSubmit: execute },
            h(
              'div',
              { className: 'qa-row' },
              h(Field, { label: '接口' }, h('select', { value: interfaceId, onChange: (e: React.ChangeEvent<HTMLSelectElement>) => setInterfaceId(e.target.value), required: true }, h('option', { value: '' }, '选择接口…'), (apis.data?.items ?? []).map((item) => h('option', { key: item.id, value: item.id }, `${item.id} ${item.method} ${item.path}`)))),
              h(Field, { label: '环境（可选）' }, h('select', { value: environmentId, onChange: (e: React.ChangeEvent<HTMLSelectElement>) => setEnvironmentId(e.target.value) }, h('option', { value: '' }, '不使用环境'), (envs.data?.items ?? []).map((item) => h('option', { key: item.id, value: item.id }, `${item.id} ${item.name}`)))),
              h('button', { type: 'submit', className: 'qa-btn qa-btn-primary', disabled: busy || !interfaceId }, busy ? '执行中…' : '执行'),
            ),
            h(Field, { label: '断言覆盖（JSON 数组，可选）' }, h('textarea', { value: assertText, onChange: (e: React.ChangeEvent<HTMLTextAreaElement>) => setAssertText(e.target.value), placeholder: '[{"type":"status","expected":200},{"type":"max_ms","expected":800}]' })),
            h('div', { className: 'qa-hint' }, '接口的 path 会拼到环境 baseUrl 后；变量以 {{name}} 形式替换。断言类型：status / jsonpath / contains / max_ms / schema。执行结果写入运行记录。'),
          ),
        ),
        result
          ? h(
              'div',
              { className: 'qa-panel' },
              h(
                'div',
                { className: 'qa-panel-head' },
                h('h3', null, `执行结果 ${result.run.id}`),
                h('span', { className: 'qa-badge ' + (result.run.status === 'passed' ? 'qa-badge-confirmed' : 'qa-badge-draft') }, runStatusLabel[result.run.status] ?? result.run.status),
              ),
              h(
                'div',
                { style: { padding: '12px 16px', display: 'flex', flexDirection: 'column', gap: 8 } },
                h('div', { className: 'qa-hint' }, `${result.run.request.method} ${result.run.request.url} → ${result.run.response?.status ?? '—'}，${result.run.response?.ms ?? 0}ms`),
                result.run.error ? h('div', { className: 'qa-error' }, result.run.error) : null,
                result.run.assertions.length > 0
                  ? h('ul', { style: { margin: 0, paddingLeft: 18 } }, result.run.assertions.map((item, index) => h('li', { key: index, className: item.ok ? 'qa-hint' : 'qa-error' }, `${item.type}: ${item.message}`)))
                  : h('div', { className: 'qa-hint' }, '该接口暂无断言（接口编辑后补）。'),
                result.run.response ? h('pre', { className: 'qa-mono', style: { maxHeight: 220, overflow: 'auto', background: '#fafbfc', padding: 10, borderRadius: 8 } }, result.run.response.bodyPreview.slice(0, 4000)) : null,
              ),
            )
          : null,
        h(
          'div',
          { className: 'qa-panel' },
          h('div', { className: 'qa-panel-head' }, h('h3', null, `运行记录（${items.length}）`), h('button', { className: 'qa-btn', onClick: () => list.reload() }, '刷新')),
          items.length > 0
            ? h(
                'table',
                { className: 'qa-table' },
                h('thead', null, h('tr', null, h('th', null, '编号'), h('th', null, '接口'), h('th', null, '结果'), h('th', null, '状态码'), h('th', null, '耗时'), h('th', null, '开始时间'))),
                h(
                  'tbody',
                  null,
                  items.map((item) =>
                    h(
                      'tr',
                      { key: item.id },
                      h('td', { className: 'qa-mono' }, item.id),
                      h('td', { className: 'qa-hint' }, item.interfaceId ?? item.request.url),
                      h('td', null, h('span', { className: 'qa-badge ' + (item.status === 'passed' ? 'qa-badge-confirmed' : 'qa-badge-draft') }, runStatusLabel[item.status] ?? item.status)),
                      h('td', { className: 'qa-mono' }, item.response?.status ?? '—'),
                      h('td', { className: 'qa-mono' }, item.response ? `${item.response.ms}ms` : '—'),
                      h('td', { className: 'qa-hint' }, nowText(item.startedAt)),
                    ),
                  ),
                ),
              )
            : h(Empty, { text: '暂无运行记录：选择接口与环境执行一次。' }),
        ),
      )
    }

    interface TabDef {
      id: string
      label: string
    }

    const TABS: TabDef[] = [
      { id: 'overview', label: '概览' },
      { id: 'docs', label: '知识库' },
      { id: 'testpoints', label: '测试点' },
      { id: 'cases', label: '用例' },
      { id: 'interfaces', label: '接口' },
      { id: 'environments', label: '环境' },
      { id: 'runs', label: '运行' },
    ]

    function App(props: { t: (key: string) => string }): JSX.Element {
      const [tab, setTab] = useState('overview')
      const body =
        tab === 'docs'
          ? h(DocsTab)
          : tab === 'testpoints'
            ? h(TestPointsTab)
            : tab === 'cases'
              ? h(CasesTab)
              : tab === 'interfaces'
                ? h(InterfacesTab)
                : tab === 'environments'
                  ? h(EnvironmentsTab)
                  : tab === 'runs'
                    ? h(RunsTab)
                    : h(OverviewTab)
      return h(
        'div',
        { className: 'qa-page' },
        h(
          'div',
          { className: 'qa-head' },
          h(
            'div',
            null,
            h('h1', { className: 'qa-title' }, props.t('title')),
            h('p', { className: 'qa-sub' }, '项目测试管理 / 知识库 / 测试点 / 用例 / 接口 / 执行 —— 本地工作台'),
          ),
          h('span', { className: 'qa-badge-version' }, 'v0.2.0-dev · M2'),
        ),
        h(
          'div',
          { className: 'qa-tabs' },
          TABS.map((item) =>
            h('button', { key: item.id, className: `qa-tab${tab === item.id ? ' qa-tab-active' : ''}`, onClick: () => setTab(item.id) }, item.label),
          ),
        ),
        body,
      )
    }

    function QaIcon(): JSX.Element {
      return h(
        'svg',
        { width: 20, height: 20, viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', strokeWidth: 1.7, strokeLinecap: 'round', strokeLinejoin: 'round' },
        h('path', { d: 'M9 4h6a2 2 0 0 1 2 2v0H7v0a2 2 0 0 1 2-2Z' }),
        h('path', { d: 'M7 6H6a2 2 0 0 0-2 2v11a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8a2 2 0 0 0-2-2h-1' }),
        h('path', { d: 'm8.5 13 2.2 2.2 4.8-4.8' }),
      )
    }

    const dictionaries: Record<string, Record<string, string>> = {
      zh: { nav: 'AI 测试平台', title: 'AI 测试平台' },
      en: { nav: 'AI QA Suite', title: 'AI QA Suite' },
    }

    return {
      inject: ['slots', 'locale'],
      apply(ctx: any): void {
        ensureStyle(document)
        ctx.effect(() => ctx.locale.register('qa-suite', dictionaries))
        const t = ctx.locale.bind('qa-suite')
        ctx.effect(() => ctx.slots.inject('main', () => ctx.slots.register({ name: 'main', key: 'qa-suite' }, () => h(App, { t }))))
        ctx.effect(() => ctx.slots.inject('sidebar.panellist', () => ctx.slots.register({ name: 'sidebar.panellist', id: 'qa-suite', order: 20, label: () => t('nav') }, QaIcon)))
      },
    }
  },
})

export {}
