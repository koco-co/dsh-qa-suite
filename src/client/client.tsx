/**
 * qa-suite client：DSH Web GUI 内的 7 个平级测试模块（IA 对齐演示视频）。
 *
 * 单文件产物：ModuleLoader factory 内 require('react')，不打包 React。
 * 模块：项目测试管理 / 接口自动化测试 / web自动化测试 / APP自动化测试 /
 *       性能测试 / 数据库测试 / 缺陷管理；数据来自 /qa/api（loopback + 本机令牌）。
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
/* 模块页外壳：顶部标题区 + 模块内二级导航 + 右侧内容区（7 个平级入口） */
.qa-module { display:flex; flex-direction:column; height:100%; min-height:0; color:var(--dsh-color-text, #1f2328); font-size:13px; }
.qa-module-head { flex:0 0 auto; padding:20px 24px 14px; border-bottom:1px solid #eceef2; }
.qa-module-title { margin:0; font-size:19px; font-weight:600; }
.qa-module-body { display:flex; flex:1 1 auto; min-height:0; }
.qa-subnav { flex:0 0 218px; width:218px; display:flex; flex-direction:column; gap:16px; padding:16px 10px 20px; border-right:1px solid #eceef2; background:#fbfcfd; overflow:auto; }
.qa-subnav-group { display:flex; flex-direction:column; gap:2px; }
.qa-subnav-title { display:flex; align-items:center; gap:6px; padding:0 10px 6px; font-size:11px; font-weight:600; color:#8a94a6; }
.qa-subnav-eyebrow { font-size:9px; font-weight:700; letter-spacing:.12em; color:#a3abba; }
.qa-subnav-item { appearance:none; border:0; background:transparent; text-align:left; padding:7px 10px; border-radius:7px; font-size:13px; line-height:1.2; color:#3f4756; cursor:pointer; white-space:nowrap; overflow:hidden; text-overflow:ellipsis; }
.qa-subnav-item:hover { background:#eef3fa; color:#1f2328; }
.qa-subnav-item-active { background:#e8f2fc; color:#247bbf; font-weight:600; }
.qa-subnav-bottom { margin-top:auto; padding-top:10px; border-top:1px dashed #e2e6ec; }
.qa-content { flex:1 1 auto; min-width:0; overflow:auto; padding:18px 24px 32px; }
.qa-content-head { display:flex; align-items:flex-start; justify-content:space-between; gap:16px; margin:0 0 14px; }
.qa-content-title { margin:0; font-size:15px; font-weight:600; }
.qa-content-sub { margin:4px 0 0; color:var(--dsh-color-text-secondary, #6b7280); font-size:12px; }
.qa-stack { display:flex; flex-direction:column; gap:12px; }
.qa-placeholder { border:1px dashed #dbe0e8; border-radius:10px; background:#fbfcfe; padding:40px 20px; text-align:center; color:#8a94a6; font-size:12px; }
.qa-defect-blank { width:100%; height:100%; }
/* 接口管理：KPI / 筛选 / 行操作 / 详情抽屉 */
.qa-filter-bar { display:flex; flex-wrap:wrap; gap:8px; align-items:center; padding:12px 16px; border-bottom:1px solid #eef0f3; background:#fbfcfe; }
.qa-input, .qa-select { font:inherit; font-size:12px; padding:7px 9px; border:1px solid #d5d9e0; border-radius:7px; background:#fff; color:inherit; }
.qa-input:focus, .qa-select:focus { outline:none; border-color:#9dc3e6; box-shadow:0 0 0 2px rgba(36,123,191,.12); }
.qa-filter-search { flex:1 1 220px; min-width:160px; }
.qa-filter-bar .qa-select { max-width:180px; }
.qa-table-actions { display:flex; gap:6px; align-items:center; }
.qa-table-actions .qa-btn { padding:3px 9px; }
.qa-badge-failed { background:#fef2f2; color:#b91c1c; border-color:#fecaca; }
.qa-drawer-mask { position:fixed; inset:0; z-index:1200; background:rgba(15,23,42,.34); display:flex; justify-content:flex-end; }
.qa-drawer { width:420px; max-width:100vw; height:100%; background:#fff; display:flex; flex-direction:column; box-shadow:-10px 0 30px rgba(15,23,42,.2); }
.qa-drawer-wide { width:560px; }
.qa-drawer-head { display:flex; align-items:flex-start; justify-content:space-between; gap:12px; padding:16px 18px; border-bottom:1px solid #eef0f3; }
.qa-drawer-title { margin:0; font-size:15px; font-weight:600; }
.qa-drawer-actions { display:flex; align-items:center; gap:8px; flex-shrink:0; }
.qa-drawer-body { flex:1 1 auto; min-height:0; overflow:auto; padding:16px 18px 28px; display:flex; flex-direction:column; gap:14px; }
.qa-drawer-section { border:1px solid #eef0f3; border-radius:10px; padding:12px 14px; display:flex; flex-direction:column; gap:8px; background:#fff; }
.qa-drawer-section h4 { margin:0; font-size:12px; font-weight:600; color:#374151; }
.qa-kv { display:grid; grid-template-columns:88px minmax(0,1fr); gap:6px 10px; margin:0; font-size:12px; align-items:start; }
.qa-kv dt { color:#6b7280; }
.qa-kv dd { margin:0; word-break:break-word; }
.qa-code { margin:0; padding:8px 10px; border:1px solid #eef0f3; border-radius:8px; background:#fafbfc; font-family:ui-monospace, SFMono-Regular, Menlo, monospace; font-size:11px; line-height:1.5; color:#4b5563; overflow:auto; max-height:220px; white-space:pre-wrap; word-break:break-all; }
.qa-break { word-break:break-word; }
.qa-assert-row { display:flex; gap:8px; padding:6px 0; border-bottom:1px dashed #eef0f3; font-size:11px; align-items:flex-start; }
.qa-assert-row:last-child { border-bottom:0; }
.qa-pass { color:#047857; font-weight:600; }
.qa-fail { color:#b91c1c; font-weight:600; }
.qa-drawer .qa-table { font-size:11px; }
.qa-drawer .qa-table th, .qa-drawer .qa-table td { padding:6px 8px; }
.qa-drawer .qa-empty { padding:14px 8px; }
.qa-exec-box { display:flex; flex-direction:column; gap:8px; }
/* 测试概览：回放趋势 / 结果分布 */
.qa-chart-grid { display:grid; grid-template-columns:minmax(0,1.45fr) minmax(260px,1fr); gap:12px; }
.qa-chart-body { padding:14px 16px 12px; display:flex; flex-direction:column; gap:10px; }
.qa-legend { display:flex; align-items:center; gap:16px; font-size:11px; color:#6b7280; }
.qa-legend-item { display:inline-flex; align-items:center; gap:5px; }
.qa-legend-dot { width:8px; height:8px; border-radius:2px; display:inline-block; }
.qa-legend-dot-pass { background:#34a86b; }
.qa-legend-dot-fail { background:#ef4444; }
.qa-bars { display:flex; align-items:stretch; gap:8px; padding:4px 2px 0; }
.qa-bar-col { flex:1 1 0; min-width:0; display:flex; flex-direction:column; align-items:center; gap:4px; }
.qa-bar-total { font-size:10px; color:#9ca3af; line-height:1; height:12px; }
.qa-bar-track { height:130px; width:100%; max-width:46px; display:flex; align-items:flex-end; }
.qa-bar-stack { width:100%; display:flex; flex-direction:column-reverse; min-height:2px; border-radius:3px 3px 1px 1px; overflow:hidden; }
.qa-bar-pass { background:#34a86b; }
.qa-bar-fail { background:#ef4444; }
.qa-bar-label { font-size:10px; color:#9ca3af; white-space:nowrap; }
.qa-donut-body { display:flex; align-items:center; gap:18px; padding:18px 16px; flex-wrap:wrap; }
.qa-donut-legend { display:flex; flex-direction:column; gap:8px; font-size:12px; }
@media (max-width: 980px) {
  .qa-chart-grid { grid-template-columns:1fr; }
  .qa-drawer, .qa-drawer-wide { width:100vw; }
}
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
      passed: '通过',
      failed: '失败',
      error: '错误',
    }
    const SOURCE_LABEL: Record<string, string> = { openapi: 'OpenAPI', manual: '手工' }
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
        status === 'confirmed' || status === 'passed'
          ? 'qa-badge-confirmed'
          : status === 'draft'
            ? 'qa-badge-draft'
            : status === 'failed' || status === 'error'
              ? 'qa-badge-failed'
              : 'qa-badge-deprecated'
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

    interface ApiAssertion {
      type: string
      path?: string
      expected?: unknown
      message?: string
    }

    interface ApiExtract {
      name: string
      from: string
      expr: string
    }

    interface RunAssertion {
      type: string
      ok: boolean
      expected: unknown
      actual: unknown
      message: string
    }

    interface RunRecord {
      id: string
      kind: string
      status: string
      startedAt: string
      finishedAt?: string | null
      interfaceId: string | null
      request: { method: string; url: string; headers?: Record<string, string>; body?: string | null }
      response: { status: number | null; ms: number; bodyPreview: string } | null
      assertions: RunAssertion[]
      extracted: Record<string, string>
      error: string | null
    }

    /** JSON.stringify 的展示兜底：undefined / 循环引用不抛错。 */
    const jsonText = (value: unknown): string => {
      if (value === undefined) return 'undefined'
      try {
        const text = JSON.stringify(value)
        return text === undefined ? String(value) : text
      } catch {
        return String(value)
      }
    }

    /** 右侧抽屉：fixed 遮罩 + 面板，支持关闭按钮 / 点遮罩 / ESC。 */
    function Drawer(props: {
      title: string
      subtitle?: string
      wide?: boolean
      headerExtra?: React.ReactNode
      onClose: () => void
      children?: React.ReactNode
    }): JSX.Element {
      useEffect(() => {
        const onKeyDown = (event: KeyboardEvent): void => {
          if (event.key === 'Escape') props.onClose()
        }
        document.addEventListener('keydown', onKeyDown)
        return () => document.removeEventListener('keydown', onKeyDown)
      }, [props.onClose])
      return h(
        'div',
        { className: 'qa-drawer-mask', onClick: props.onClose },
        h(
          'aside',
          {
            className: `qa-drawer${props.wide ? ' qa-drawer-wide' : ''}`,
            role: 'dialog',
            'aria-modal': 'true',
            'aria-label': props.title,
            onClick: (event: React.MouseEvent) => event.stopPropagation(),
          },
          h(
            'div',
            { className: 'qa-drawer-head' },
            h(
              'div',
              null,
              h('h3', { className: 'qa-drawer-title' }, props.title),
              props.subtitle ? h('div', { className: 'qa-hint' }, props.subtitle) : null,
            ),
            h(
              'div',
              { className: 'qa-drawer-actions' },
              props.headerExtra ?? null,
              h('button', { className: 'qa-btn', onClick: props.onClose, 'aria-label': '关闭' }, '关闭'),
            ),
          ),
          h('div', { className: 'qa-drawer-body' }, props.children),
        ),
      )
    }

    function DrawerSection(props: { title: string; children?: React.ReactNode }): JSX.Element {
      return h('div', { className: 'qa-drawer-section' }, h('h4', null, props.title), props.children)
    }

    function Kv(props: { label: string; children?: React.ReactNode }): JSX.Element {
      return h(React.Fragment, null, h('dt', null, props.label), h('dd', null, props.children))
    }

    /** 断言明细表：类型 / 预期 / 实际 / 结果。 */
    function AssertionsTable({ items }: { items: RunAssertion[] }): JSX.Element {
      if (items.length === 0) return h(Empty, { text: '本次运行没有断言。' })
      return h(
        'table',
        { className: 'qa-table' },
        h('thead', null, h('tr', null, h('th', null, '类型'), h('th', null, '预期'), h('th', null, '实际'), h('th', null, '结果'))),
        h(
          'tbody',
          null,
          items.map((item, index) =>
            h(
              'tr',
              { key: index },
              h('td', null, h('span', { className: 'qa-mono' }, item.type), item.message ? h('div', { className: 'qa-hint' }, item.message) : null),
              h('td', { className: 'qa-mono qa-break' }, jsonText(item.expected)),
              h('td', { className: 'qa-mono qa-break' }, jsonText(item.actual)),
              h('td', null, h('span', { className: item.ok ? 'qa-pass' : 'qa-fail' }, item.ok ? '通过' : '失败')),
            ),
          ),
        ),
      )
    }

    interface OverviewData {
      project: { id: string; key: string; name: string } | null
      counts: { docs: number; testpoints: number; cases: number; projects: number; interfaces: number; environments: number; runs: number }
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
        h('div', { className: 'qa-hint' }, 'M2 已接入：接口 OpenAPI 导入、环境变量、接口调试执行与运行记录（仅回环地址）。AI 生成走「测试模式」预设的 qa.* 工具（只写草稿）。Web 自动化与节点流在 M3。'),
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
      source: string
      headers: Record<string, string>
      assertions: ApiAssertion[]
      extracts: ApiExtract[]
      updatedAt: string
    }

    function InterfacesTab(): JSX.Element {
      const list = useLoad<{ items: ApiItem[] }>(() => call('/qa/api/interfaces'), [])
      const [showImport, setShowImport] = useState(false)
      const [content, setContent] = useState('')
      const [busy, setBusy] = useState(false)
      const [message, setMessage] = useState<string | null>(null)
      const [error, setError] = useState<string | null>(null)
      const [query, setQuery] = useState('')
      const [methodFilter, setMethodFilter] = useState('')
      const [moduleFilter, setModuleFilter] = useState('')
      const [sourceFilter, setSourceFilter] = useState('')
      const [detailId, setDetailId] = useState<string | null>(null)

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
              h('button', { className: 'qa-btn', onClick: () => list.reload() }, '刷新接口'),
              h('button', { className: 'qa-btn qa-btn-primary', onClick: () => setShowImport((value) => !value) }, showImport ? '收起' : '导入 OpenAPI'),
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
              'select',
              { className: 'qa-select', value: methodFilter, onChange: (event: React.ChangeEvent<HTMLSelectElement>) => setMethodFilter(event.target.value), 'aria-label': '按请求方法筛选' },
              h('option', { value: '' }, '全部方法'),
              methods.map((method) => h('option', { key: method, value: method }, method)),
            ),
            h(
              'select',
              { className: 'qa-select', value: moduleFilter, onChange: (event: React.ChangeEvent<HTMLSelectElement>) => setModuleFilter(event.target.value), 'aria-label': '按模块筛选' },
              h('option', { value: '' }, '全部模块'),
              modules.map((module) => h('option', { key: module, value: module }, module)),
            ),
            h(
              'select',
              { className: 'qa-select', value: sourceFilter, onChange: (event: React.ChangeEvent<HTMLSelectElement>) => setSourceFilter(event.target.value), 'aria-label': '按来源筛选' },
              h('option', { value: '' }, '全部来源'),
              sources.map((source) => h('option', { key: source, value: source }, SOURCE_LABEL[source] ?? source)),
            ),
            hasFilter ? h('button', { className: 'qa-btn', onClick: resetFilters }, '清空筛选') : null,
          ),
          items.length === 0
            ? h(Empty, { text: '暂无接口：粘贴 OpenAPI 3 JSON/YAML 导入，或在「运行」页直接调试完整 URL。' })
            : filtered.length === 0
              ? h(Empty, { text: '没有匹配的接口，试试调整搜索或筛选条件。' })
              : h(
                  'table',
                  { className: 'qa-table' },
                  h('thead', null, h('tr', null, h('th', null, '编号'), h('th', null, '方法 / 路径'), h('th', null, '名称'), h('th', null, '模块'), h('th', null, '状态'), h('th', null, '操作'))),
                  h(
                    'tbody',
                    null,
                    filtered.map((item) =>
                      h(
                        'tr',
                        { key: item.id },
                        h('td', { className: 'qa-mono' }, item.id),
                        h('td', null, h('span', { className: 'qa-mono' }, item.method), ' ', h('span', { className: 'qa-mono' }, item.path)),
                        h('td', null, item.name, item.summary ? h('div', { className: 'qa-hint' }, item.summary.slice(0, 60)) : null),
                        h('td', { className: 'qa-hint' }, item.module || '—'),
                        h('td', null, h(Badge, { status: item.status })),
                        h(
                          'td',
                          { className: 'qa-table-actions' },
                          h('button', { className: 'qa-btn', onClick: () => setDetailId(item.id) }, '详情'),
                          item.status === 'draft' ? h('button', { className: 'qa-btn', onClick: () => confirm(item.id) }, '确认') : null,
                        ),
                      ),
                    ),
                  ),
                ),
          showImport
            ? h(
                'form',
                { className: 'qa-form', onSubmit: doImport },
                h(Field, { label: 'OpenAPI 3 文档（JSON 或 YAML，粘贴原文）' }, h('textarea', { style: { minHeight: 160 }, value: content, onChange: (e: React.ChangeEvent<HTMLTextAreaElement>) => setContent(e.target.value), placeholder: '{"openapi":"3.0.0","paths":{…}}', required: true })),
                h('div', { className: 'qa-form-actions' }, h('button', { type: 'button', className: 'qa-btn', onClick: () => setShowImport(false) }, '取消'), h('button', { type: 'submit', className: 'qa-btn qa-btn-primary', disabled: busy }, busy ? '解析中…' : '解析并导入草稿')),
              )
            : null,
        ),
        detailId ? h(InterfaceDrawer, { apiId: detailId, onClose: () => setDetailId(null), onChanged: () => list.reload() }) : null,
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

      const execute = async (): Promise<void> => {
        setRunning(true)
        setActionError(null)
        try {
          const data = await call('/qa/api/execute', { method: 'POST', body: JSON.stringify({ interfaceId: props.apiId, environmentId: environmentId || null }) })
          setExecResult(data.run as RunRecord)
        } catch (err) {
          setActionError(err instanceof Error ? err.message : String(err))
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
                      'select',
                      { className: 'qa-select', value: environmentId, onChange: (event: React.ChangeEvent<HTMLSelectElement>) => setEnvironmentId(event.target.value), 'aria-label': '调试环境' },
                      h('option', { value: '' }, '不使用环境'),
                      (envs.data?.items ?? []).map((env) => h('option', { key: env.id, value: env.id }, `${env.id} ${env.name}`)),
                    ),
                  ),
                  h('button', { className: 'qa-btn qa-btn-primary', disabled: running, onClick: execute }, running ? '执行中…' : '执行'),
                ),
                h('div', { className: 'qa-hint' }, '接口 path 拼到环境 baseUrl 后，变量以 {{name}} 替换；执行结果写入运行记录。'),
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
            )
          : h(Empty, { text: detail.loading ? '加载中…' : '加载不到接口详情。' }),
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

    type RunItem = RunRecord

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
      const [detailRunId, setDetailRunId] = useState<string | null>(null)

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
                h('thead', null, h('tr', null, h('th', null, '编号'), h('th', null, '接口'), h('th', null, '结果'), h('th', null, '状态码'), h('th', null, '耗时'), h('th', null, '开始时间'), h('th', null, '操作'))),
                h(
                  'tbody',
                  null,
                  items.map((item) =>
                    h(
                      'tr',
                      { key: item.id },
                      h('td', { className: 'qa-mono' }, item.id),
                      h('td', { className: 'qa-hint' }, item.interfaceId ?? item.request.url),
                      h('td', null, h(Badge, { status: item.status })),
                      h('td', { className: 'qa-mono' }, item.response?.status ?? '—'),
                      h('td', { className: 'qa-mono' }, item.response ? `${item.response.ms}ms` : '—'),
                      h('td', { className: 'qa-hint' }, nowText(item.startedAt)),
                      h('td', null, h('button', { className: 'qa-btn', onClick: () => setDetailRunId(item.id) }, '查看')),
                    ),
                  ),
                ),
              )
            : h(Empty, { text: '暂无运行记录：选择接口与环境执行一次。' }),
        ),
        detailRunId ? h(RunDrawer, { runId: detailRunId, onClose: () => setDetailRunId(null) }) : null,
      )
    }

    /** 运行记录详情抽屉：请求 / 响应 / 断言明细 / 提取变量 / 错误。 */
    function RunDrawer(props: { runId: string; onClose: () => void }): JSX.Element {
      const detail = useLoad<{ item: RunRecord }>(() => call(`/qa/api/runs/${props.runId}`), [props.runId])
      const run = detail.data?.item
      const extracted = run?.extracted ?? {}
      return h(
        Drawer,
        {
          title: run ? `运行详情 ${run.id}` : `运行详情 ${props.runId}`,
          subtitle: run ? `${run.request.method} ${run.request.url}` : undefined,
          wide: true,
          headerExtra: run ? h(Badge, { status: run.status }) : null,
          onClose: props.onClose,
        },
        h(ErrorBanner, { error: detail.error }),
        !run
          ? h(Empty, { text: detail.loading ? '加载中…' : '加载不到运行记录。' })
          : h(
              React.Fragment,
              null,
              h(
                DrawerSection,
                { title: '请求信息' },
                h(
                  'dl',
                  { className: 'qa-kv' },
                  h(Kv, { label: '方法' }, h('span', { className: 'qa-mono' }, run.request.method)),
                  h(Kv, { label: '请求地址' }, h('span', { className: 'qa-mono qa-break' }, run.request.url)),
                  h(Kv, { label: '请求头' }, h('pre', { className: 'qa-code' }, JSON.stringify(run.request.headers ?? {}, null, 2))),
                  h(Kv, { label: '请求体' }, run.request.body ? h('pre', { className: 'qa-code' }, run.request.body) : '无'),
                ),
              ),
              h(
                DrawerSection,
                { title: '响应信息' },
                run.response
                  ? h(
                      React.Fragment,
                      null,
                      h(
                        'div',
                        { className: 'qa-row', style: { gap: 18, alignItems: 'center' } },
                        h('span', { className: 'qa-hint' }, '状态码 ', h('span', { className: 'qa-mono' }, run.response.status ?? '—')),
                        h('span', { className: 'qa-hint' }, '耗时 ', h('span', { className: 'qa-mono' }, `${run.response.ms}ms`)),
                      ),
                      h('pre', { className: 'qa-code' }, run.response.bodyPreview ? run.response.bodyPreview.slice(0, 8000) : '（空响应体）'),
                    )
                  : h(Empty, { text: '没有收到响应（请求失败）。' }),
              ),
              h(DrawerSection, { title: '断言明细' }, h(AssertionsTable, { items: run.assertions ?? [] })),
              h(
                DrawerSection,
                { title: '提取变量' },
                Object.keys(extracted).length > 0
                  ? h(
                      'dl',
                      { className: 'qa-kv' },
                      Object.entries(extracted).map(([key, value]) => h(Kv, { key, label: key }, h('span', { className: 'qa-mono' }, value))),
                    )
                  : h('div', { className: 'qa-hint' }, '本次运行没有提取变量。'),
              ),
              run.error ? h(DrawerSection, { title: '错误信息' }, h('div', { className: 'qa-error' }, run.error)) : null,
              h('div', { className: 'qa-hint' }, `开始于 ${nowText(run.startedAt)}${run.finishedAt ? ` · 结束于 ${nowText(run.finishedAt)}` : ''}`),
            ),
      )
    }

    // ---------------------------------------------------------------------
    // 模块化信息架构（IA）：7 个平级入口 = 7 个模块页
    // 模块页 = 顶部标题区 + 模块内二级导航（分组 eyebrow + 中文）+ 右侧内容区
    // ---------------------------------------------------------------------

    interface NavPageDef {
      id: string
      label: string
      subtitle?: string
    }

    interface NavGroupDef {
      eyebrow?: string
      title?: string
      items: NavPageDef[]
      footer?: boolean
    }

    interface ModuleDef {
      id: string
      labelKey: string
      order: number
      landing: NavPageDef
      groups: NavGroupDef[]
      icon: () => JSX.Element
      blank?: boolean
    }

    function PlaceholderPage(): JSX.Element {
      return h('div', { className: 'qa-placeholder' }, '这个页面还没有实现，后续版本补齐。')
    }

    function findPage(module: ModuleDef, pageId: string): NavPageDef {
      if (pageId === module.landing.id) return module.landing
      for (const group of module.groups) {
        const found = group.items.find((item) => item.id === pageId)
        if (found) return found
      }
      return module.landing
    }

    function StatCard(props: { label: string; value: string | number; hint?: string }): JSX.Element {
      return h(
        'div',
        { className: 'qa-card' },
        h('h3', null, props.label),
        h('div', { className: 'qa-num' }, props.value),
        props.hint ? h('div', { className: 'qa-hint' }, props.hint) : null,
      )
    }

    interface TrendDay {
      key: string
      label: string
      passed: number
      failed: number
    }

    const dayKey = (date: Date): string =>
      `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`

    /** 最近 7 天（含今天）按 startedAt 日期分组的回放次数。 */
    function buildWeekTrend(items: RunItem[]): TrendDay[] {
      const days: TrendDay[] = []
      const today = new Date()
      today.setHours(0, 0, 0, 0)
      for (let offset = 6; offset >= 0; offset -= 1) {
        const date = new Date(today)
        date.setDate(today.getDate() - offset)
        const key = dayKey(date)
        days.push({ key, label: key.slice(5), passed: 0, failed: 0 })
      }
      for (const item of items) {
        const date = new Date(item.startedAt)
        if (Number.isNaN(date.getTime())) continue
        const bucket = days.find((day) => day.key === dayKey(date))
        if (!bucket) continue
        if (item.status === 'passed') bucket.passed += 1
        else bucket.failed += 1
      }
      return days
    }

    function ApiOverviewPage(): JSX.Element {
      const overview = useLoad<OverviewData>(() => call('/qa/api/overview'), [])
      const runs = useLoad<{ items: RunItem[] }>(() => call('/qa/api/runs?limit=100'), [])
      const apis = useLoad<{ items: ApiItem[] }>(() => call('/qa/api/interfaces'), [])
      const counts = overview.data?.counts
      const items = runs.data?.items ?? []
      const passed = items.filter((item) => item.status === 'passed').length
      const failed = items.length - passed
      const passRate = items.length > 0 ? `${((passed / items.length) * 100).toFixed(1)}%` : '—'
      const days = buildWeekTrend(items)
      const trendTotal = days.reduce((sum, day) => sum + day.passed + day.failed, 0)
      const trendMax = Math.max(1, ...days.map((day) => day.passed + day.failed))
      const passRatio = items.length > 0 ? passed / items.length : 0
      const failRatio = items.length > 0 ? failed / items.length : 0
      const donutRadius = 44
      const donutCircumference = 2 * Math.PI * donutRadius
      const apiMap = new Map((apis.data?.items ?? []).map((api) => [api.id, api]))
      const activity = items.slice(0, 10)
      const runName = (run: RunItem): string => {
        const api = run.interfaceId ? apiMap.get(run.interfaceId) : undefined
        return api ? `${api.id} ${api.method} ${api.path}` : `${run.id} ${run.request.method} ${run.request.url}`
      }
      return h(
        'div',
        { className: 'qa-stack' },
        h(ErrorBanner, { error: overview.error ?? runs.error ?? apis.error }),
        h(
          'div',
          { className: 'qa-grid' },
          h(StatCard, { label: '接口数量', value: counts ? counts.interfaces : '—', hint: '已登记的接口' }),
          h(StatCard, { label: '执行次数', value: counts ? counts.runs : '—', hint: '累计执行记录' }),
          h(StatCard, { label: '执行通过率', value: passRate, hint: items.length > 0 ? `最近 ${items.length} 次运行` : '暂无执行记录' }),
          h(StatCard, { label: '测试环境数', value: counts ? counts.environments : '—', hint: '已配置的测试环境' }),
        ),
        h(
          'div',
          { className: 'qa-chart-grid' },
          h(
            'div',
            { className: 'qa-panel' },
            h('div', { className: 'qa-panel-head' }, h('h3', null, '回放执行趋势'), h('span', { className: 'qa-hint' }, '最近 7 天 · 按开始日期统计')),
            runs.loading
              ? h(Empty, { text: '加载中…' })
              : items.length === 0
                ? h(Empty, { text: '暂无回放数据' })
                : trendTotal === 0
                  ? h(Empty, { text: '最近 7 天暂无回放数据' })
                  : h(
                    'div',
                    { className: 'qa-chart-body' },
                    h(
                      'div',
                      { className: 'qa-legend' },
                      h('span', { className: 'qa-legend-item' }, h('span', { className: 'qa-legend-dot qa-legend-dot-pass' }), `通过 ${days.reduce((sum, day) => sum + day.passed, 0)}`),
                      h('span', { className: 'qa-legend-item' }, h('span', { className: 'qa-legend-dot qa-legend-dot-fail' }), `失败 ${days.reduce((sum, day) => sum + day.failed, 0)}`),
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
                          { key: day.key, className: 'qa-bar-col', title: `${day.key}：通过 ${day.passed}，失败 ${day.failed}` },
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
                            strokeDasharray: `${donutCircumference * failRatio} ${donutCircumference}`,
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
                            strokeDasharray: `${donutCircumference * passRatio} ${donutCircumference}`,
                            transform: 'rotate(-90 66 66)',
                          })
                        : null,
                      h('text', { x: 66, y: 64, textAnchor: 'middle', fontSize: 22, fontWeight: 600, fill: '#1f2328' }, String(items.length)),
                      h('text', { x: 66, y: 82, textAnchor: 'middle', fontSize: 11, fill: '#6b7280' }, '回放次数'),
                    ),
                    h(
                      'div',
                      { className: 'qa-donut-legend' },
                      h('span', { className: 'qa-legend-item' }, h('span', { className: 'qa-legend-dot qa-legend-dot-pass' }), `通过 ${passed}`),
                      h('span', { className: 'qa-legend-item' }, h('span', { className: 'qa-legend-dot qa-legend-dot-fail' }), `失败 ${failed}`),
                      h('div', { className: 'qa-hint' }, `通过率 ${(passRatio * 100).toFixed(1)}%`),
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
            h('h3', null, `最近测试活动（${items.length}）`),
            h('span', { className: 'qa-hint' }, items.length > 10 ? `共 ${items.length} 条 · 显示最近 10 条` : `共 ${items.length} 条`),
          ),
          items.length === 0
            ? h(Empty, { text: '暂无测试活动，执行一次接口调试后会出现在这里。' })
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
                      h('td', { className: 'qa-hint' }, '接口调试'),
                      h('td', null, h(Badge, { status: run.status })),
                      h('td', { className: 'qa-hint' }, nowText(run.startedAt)),
                    ),
                  ),
                ),
              ),
        ),
      )
    }

    const WEB_KPIS: Array<[string, string]> = [
      ['自动化用例', '0'],
      ['回放执行', '0'],
      ['回放通过率', '0%'],
      ['探索测试点', '0'],
    ]

    function WebOverviewPage(): JSX.Element {
      return h(
        'div',
        { className: 'qa-stack' },
        h(
          'div',
          { className: 'qa-grid' },
          WEB_KPIS.map(([label, value], index) => h(StatCard, { key: index, label, value })),
        ),
        h(Empty, { text: '还没有数据，后续版本补齐。' }),
      )
    }

    const APP_KPIS: Array<[string, string]> = [
      ['可用设备', '0'],
      ['任务占用', '0'],
      ['待授权', '0'],
    ]

    function AppDevicesPage(): JSX.Element {
      return h(
        'div',
        { className: 'qa-stack' },
        h(
          'div',
          { className: 'qa-grid' },
          APP_KPIS.map(([label, value], index) => h(StatCard, { key: index, label, value })),
        ),
        h(Empty, { text: '还没有检测到设备。' }),
      )
    }

    const PERF_KPIS: Array<[string, string]> = [
      ['压测环境', '0'],
      ['压测数据集', '0'],
      ['压测场景', '0'],
      ['压测计划', '0'],
      ['服务器数据采集', '0'],
    ]

    function PerfOverviewPage(): JSX.Element {
      return h(
        'div',
        { className: 'qa-stack' },
        h(
          'div',
          { className: 'qa-grid' },
          PERF_KPIS.map(([label, value], index) => h(StatCard, { key: index, label, value })),
        ),
        h(Empty, { text: '还没有压测数据。' }),
      )
    }

    function DefectPage(): JSX.Element {
      return h('div', { className: 'qa-defect-blank', role: 'region', 'aria-label': '缺陷管理' })
    }

    const ICON_PROPS = {
      width: 20,
      height: 20,
      viewBox: '0 0 24 24',
      fill: 'none',
      stroke: 'currentColor',
      strokeWidth: 1.7,
      strokeLinecap: 'round',
      strokeLinejoin: 'round',
    } as const

    function ProjectIcon(): JSX.Element {
      return h(
        'svg',
        ICON_PROPS,
        h('path', { d: 'M9 4h6a2 2 0 0 1 2 2v0H7v0a2 2 0 0 1 2-2Z' }),
        h('path', { d: 'M7 6H6a2 2 0 0 0-2 2v11a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8a2 2 0 0 0-2-2h-1' }),
        h('path', { d: 'm8.5 13 2.2 2.2 4.8-4.8' }),
      )
    }

    function ApiIcon(): JSX.Element {
      return h(
        'svg',
        ICON_PROPS,
        h('path', { d: 'm8.5 8-4.5 4 4.5 4' }),
        h('path', { d: 'm15.5 8 4.5 4-4.5 4' }),
        h('path', { d: 'm13.5 5-3 14' }),
      )
    }

    function WebIcon(): JSX.Element {
      return h(
        'svg',
        ICON_PROPS,
        h('circle', { cx: 12, cy: 12, r: 8 }),
        h('path', { d: 'M4 12h16' }),
        h('path', { d: 'M12 4c2.2 2.5 3.3 5.2 3.3 8s-1.1 5.5-3.3 8c-2.2-2.5-3.3-5.2-3.3-8S9.8 6.5 12 4Z' }),
      )
    }

    function AppIcon(): JSX.Element {
      return h(
        'svg',
        ICON_PROPS,
        h('rect', { x: 7, y: 3, width: 10, height: 18, rx: 2 }),
        h('path', { d: 'M10.5 18h3' }),
      )
    }

    function PerfIcon(): JSX.Element {
      return h(
        'svg',
        ICON_PROPS,
        h('path', { d: 'M4.5 18a8.5 8.5 0 1 1 15 0' }),
        h('path', { d: 'm12 12 4.2-4' }),
        h('circle', { cx: 12, cy: 12, r: 1.4 }),
      )
    }

    function DatabaseIcon(): JSX.Element {
      return h(
        'svg',
        ICON_PROPS,
        h('ellipse', { cx: 12, cy: 5.5, rx: 7, ry: 3 }),
        h('path', { d: 'M5 5.5v13c0 1.7 3.1 3 7 3s7-1.3 7-3v-13' }),
        h('path', { d: 'M5 12c0 1.7 3.1 3 7 3s7-1.3 7-3' }),
      )
    }

    function DefectIcon(): JSX.Element {
      return h(
        'svg',
        ICON_PROPS,
        h('rect', { x: 8, y: 8, width: 8, height: 10, rx: 4 }),
        h('path', { d: 'M8.5 11H4.5M19.5 11h-4M8.5 15H4.5M19.5 15h-4M9.5 5.5 8 4M14.5 5.5 16 4' }),
      )
    }

    const API_OVERVIEW: NavPageDef = { id: 'api-overview', label: '测试概览', subtitle: '查看接口用例执行趋势、结果分布与环境表现' }
    const WEB_OVERVIEW: NavPageDef = { id: 'web-overview', label: '测试概览' }
    const APP_DEVICES: NavPageDef = { id: 'app-devices', label: '设备管理' }
    const PERF_OVERVIEW: NavPageDef = { id: 'perf-overview', label: '测试概览' }
    const DB_CONNECTIONS: NavPageDef = { id: 'db-connections', label: '数据库连接' }

    const MODULES: ModuleDef[] = [
      {
        id: 'project-testing',
        labelKey: 'navProjectTesting',
        order: -70,
        landing: { id: 'project-overview', label: '项目概览' },
        groups: [
          {
            title: '项目知识库',
            items: [
              { id: 'knowledge', label: '知识库' },
              { id: 'project-docs', label: '项目文档' },
              { id: 'experience', label: '经验沉淀' },
            ],
          },
          {
            title: '测试设计',
            items: [
              { id: 'requirements', label: '功能需求' },
              { id: 'testpoints', label: '测试点' },
              { id: 'cases', label: '测试用例' },
            ],
          },
          {
            title: '代码分析',
            items: [
              { id: 'source-version', label: '源码与版本' },
              { id: 'business-analysis', label: '业务分析' },
              { id: 'change-impact', label: '变更影响' },
              { id: 'regression-list', label: '回归清单' },
            ],
          },
          { footer: true, items: [{ id: 'project-settings', label: '项目设置与数据' }] },
        ],
        icon: ProjectIcon,
      },
      {
        id: 'api-testing',
        labelKey: 'navApiTesting',
        order: -69,
        landing: API_OVERVIEW,
        groups: [
          {
            eyebrow: 'WORKSPACE',
            title: '测试工作台',
            items: [API_OVERVIEW, { id: 'api-coverage', label: '接口覆盖率' }],
          },
          {
            eyebrow: 'CATALOG',
            title: '接口资产',
            items: [
              { id: 'interfaces', label: '接口管理' },
              { id: 'dependencies', label: '依赖图谱', subtitle: '从响应字段到请求参数，查看每一条数据传递关系' },
              { id: 'specification', label: '测试规范' },
            ],
          },
          {
            eyebrow: 'COMPOSE',
            title: '用例编排',
            items: [
              { id: 'api-cases', label: '测试用例' },
              { id: 'business-flows', label: '业务流程' },
              { id: 'fixtures', label: '测试夹具' },
            ],
          },
          {
            eyebrow: 'EXECUTE',
            title: '执行分析',
            items: [
              { id: 'environments', label: '测试环境' },
              { id: 'suites', label: '测试套件' },
              { id: 'plans', label: '执行计划' },
              { id: 'reports', label: '测试报告' },
            ],
          },
        ],
        icon: ApiIcon,
      },
      {
        id: 'web-testing',
        labelKey: 'navWebTesting',
        order: -68,
        landing: WEB_OVERVIEW,
        groups: [
          {
            eyebrow: 'WORKSPACE',
            title: '工作台',
            items: [WEB_OVERVIEW, { id: 'exploration', label: '探索测试' }, { id: 'web-env', label: '环境配置' }],
          },
          {
            eyebrow: 'LIBRARY',
            title: '测试资产',
            items: [
              { id: 'web-cases', label: '自动化用例' },
              { id: 'web-suites', label: '测试套件' },
              { id: 'shared-flows', label: '公共流程与状态' },
            ],
          },
          {
            eyebrow: 'ANALYSIS',
            title: '分析与配置',
            items: [
              { id: 'coverage-analysis', label: '覆盖率分析' },
              { id: 'web-report', label: '测试报告' },
            ],
          },
        ],
        icon: WebIcon,
      },
      {
        id: 'app-testing',
        labelKey: 'navAppTesting',
        order: -67,
        landing: APP_DEVICES,
        groups: [
          {
            title: '设备与环境',
            items: [APP_DEVICES, { id: 'device-workbench', label: '设备工作台' }, { id: 'device-simulation', label: '环境与模拟' }],
          },
          {
            title: '测试资产',
            items: [
              { id: 'app-cases', label: '自动化用例' },
              { id: 'app-flows', label: '公共流程' },
              { id: 'app-suites', label: '串行套件' },
            ],
          },
          {
            title: '回归与报告',
            items: [
              { id: 'app-regression', label: '批量回归' },
              { id: 'app-report', label: '测试报告' },
              { id: 'app-coverage', label: '功能覆盖' },
            ],
          },
        ],
        icon: AppIcon,
      },
      {
        id: 'performance-testing',
        labelKey: 'navPerformanceTesting',
        order: -66,
        landing: PERF_OVERVIEW,
        groups: [
          { items: [PERF_OVERVIEW] },
          {
            title: '测试配置',
            items: [
              { id: 'perf-environments', label: '压测环境' },
              { id: 'perf-collection', label: '服务器数据采集' },
              { id: 'perf-datasets', label: '压测数据集' },
              { id: 'perf-scenarios', label: '压测场景' },
              { id: 'perf-plans', label: '压测计划' },
            ],
          },
          {
            title: '执行与分析',
            items: [{ id: 'perf-records', label: '压测记录' }],
          },
        ],
        icon: PerfIcon,
      },
      {
        id: 'database-testing',
        labelKey: 'navDatabaseTesting',
        order: -65,
        landing: DB_CONNECTIONS,
        groups: [
          {
            items: [
              DB_CONNECTIONS,
              { id: 'db-schema', label: '表结构与映射' },
              { id: 'db-sql', label: 'SQL 查询' },
              { id: 'public-sql', label: '公共 SQL' },
            ],
          },
        ],
        icon: DatabaseIcon,
      },
      {
        id: 'defect-management',
        labelKey: 'navDefectManagement',
        order: -64,
        landing: { id: 'defect-management', label: '缺陷管理' },
        groups: [],
        icon: DefectIcon,
        blank: true,
      },
    ]

    const PAGE_RENDERERS: Record<string, () => JSX.Element> = {
      'project-overview': OverviewTab,
      knowledge: DocsTab,
      testpoints: TestPointsTab,
      cases: CasesTab,
      'api-overview': ApiOverviewPage,
      interfaces: InterfacesTab,
      environments: EnvironmentsTab,
      reports: RunsTab,
      'web-overview': WebOverviewPage,
      'app-devices': AppDevicesPage,
      'perf-overview': PerfOverviewPage,
    }

    function ModuleShell(props: { module: ModuleDef; t: (key: string) => string }): JSX.Element {
      const module = props.module
      const [pageId, setPageId] = useState(module.landing.id)
      const current = findPage(module, pageId)
      const Page = PAGE_RENDERERS[pageId] ?? PlaceholderPage
      return h(
        'div',
        { className: 'qa-module' },
        h('header', { className: 'qa-module-head' }, h('h1', { className: 'qa-module-title' }, props.t(module.labelKey))),
        h(
          'div',
          { className: 'qa-module-body' },
          h(
            'nav',
            { className: 'qa-subnav', 'aria-label': `${props.t(module.labelKey)}导航` },
            module.groups.map((group, groupIndex) =>
              h(
                'div',
                { key: groupIndex, className: `qa-subnav-group${group.footer ? ' qa-subnav-bottom' : ''}` },
                group.eyebrow || group.title
                  ? h(
                      'div',
                      { className: 'qa-subnav-title' },
                      group.eyebrow ? h('span', { className: 'qa-subnav-eyebrow' }, group.eyebrow) : null,
                      group.title ? h('span', null, group.title) : null,
                    )
                  : null,
                group.items.map((item) =>
                  h(
                    'button',
                    {
                      key: item.id,
                      type: 'button',
                      className: `qa-subnav-item${item.id === pageId ? ' qa-subnav-item-active' : ''}`,
                      'aria-current': item.id === pageId ? 'page' : undefined,
                      onClick: () => setPageId(item.id),
                    },
                    item.label,
                  ),
                ),
              ),
            ),
          ),
          h(
            'section',
            { className: 'qa-content' },
            h(
              'div',
              { className: 'qa-content-head' },
              h(
                'div',
                null,
                h('h2', { className: 'qa-content-title' }, current.label),
                current.subtitle ? h('p', { className: 'qa-content-sub' }, current.subtitle) : null,
              ),
            ),
            h(Page),
          ),
        ),
      )
    }

    function modulePanel(module: ModuleDef, t: (key: string) => string): () => JSX.Element {
      if (module.blank) return DefectPage
      return () => h(ModuleShell, { module, t })
    }

    const dictionaries: Record<string, Record<string, string>> = {
      zh: {
        navProjectTesting: '项目测试管理',
        navApiTesting: '接口自动化测试',
        navWebTesting: 'web自动化测试',
        navAppTesting: 'APP自动化测试',
        navPerformanceTesting: '性能测试',
        navDatabaseTesting: '数据库测试',
        navDefectManagement: '缺陷管理',
      },
      en: {
        navProjectTesting: 'Project Testing',
        navApiTesting: 'API Automation',
        navWebTesting: 'Web Automation',
        navAppTesting: 'APP Automation',
        navPerformanceTesting: 'Performance Testing',
        navDatabaseTesting: 'Database Testing',
        navDefectManagement: 'Defect Management',
      },
    }

    return {
      inject: ['slots', 'locale'],
      apply(ctx: any): void {
        ensureStyle(document)
        ctx.effect(() => ctx.locale.register('qa-suite', dictionaries))
        const t = ctx.locale.bind('qa-suite')
        ctx.effect(() => {
          const disposers: Array<() => void> = []
          for (const module of MODULES) {
            const offMain = ctx.slots.register({ name: 'main', key: module.id, locale: 'qa-suite' }, modulePanel(module, t))
            if (typeof offMain === 'function') disposers.push(offMain)
            const offEntry = ctx.slots.register(
              { name: 'sidebar.panellist', id: module.id, order: module.order, locale: 'qa-suite', label: () => t(module.labelKey) },
              module.icon,
            )
            if (typeof offEntry === 'function') disposers.push(offEntry)
          }
          return () => {
            for (const dispose of disposers) dispose()
          }
        })
      },
    }
  },
})

export {}
