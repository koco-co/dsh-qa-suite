/**
 * 数据库配置模块：多引擎连接管理（PostgreSQL/MySQL/SQLite）、表结构与数据分页筛选、只读 SQL 查询与公共 SQL 模板库。
 */
import type React from 'react'
import type { ClientKit } from '../kit.js'

export interface DbFieldMapping {
  table: string
  column: string
  businessName: string
  description: string
  updatedAt: string
}

export interface DbConnectionItem {
  id: string
  name: string
  kind?: 'sqlite' | 'mysql' | 'postgresql'
  environmentId?: string | null
  path: string
  host?: string
  port?: number | null
  username?: string
  database?: string
  hasPassword?: boolean
  note: string
  fieldMappings?: DbFieldMapping[]
  updatedAt: string
}

interface EnvItem {
  id: string
  name: string
  baseUrl: string
}

export function createDbModule(kit: ClientKit) {
  const {
    React,
    h,
    useState,
    useEffect,
    call,
    useLoad,
    usePageAction,
    requestPageAction,
    navigateWorkbench,
    startTestModeAiTask,
    qaConfirm,
    nowText,
    formatDate,
    QaButton,
    QaSelect,
    QaModal,
    QaInfoTip,
    QaNavButton,
    QaRowActions,
    PageHead,
    ErrorBanner,
    Drawer,
    Empty,
    Field,
    StatCard,
    buildDbSqlAiTask,
  } = kit

  interface DbTableRow {
    name: string
    type: string
    schema?: string
  }

  interface DbColumnRow {
    name: string
    type: string
    nullable?: boolean
    primaryKey?: boolean
    defaultValue?: string | null
    comment?: string
    notnull?: number
    pk?: number
    dflt_value?: unknown
  }

  interface DbTableDetail {
    name: string
    schema?: string
    columns: DbColumnRow[]
    rows: Array<Record<string, unknown>>
    rowCount: number
    page?: number
    pageSize?: number
    totalPages?: number
  }

  /* ---------------- 数据库测试：公共 SQL 模板（v1.12） ---------------- */

  interface SqlSnippetItem {
    id: string
    name: string
    description: string
    connectionId: string | null
    sql: string
    meta: { createdAt: string; updatedAt: string; createdBy: 'human' | 'ai' }
  }

  interface SqlSnippetListData {
    items: SqlSnippetItem[]
    counts: { total: number; withConnection: number; withParams: number }
  }

  const SQL_PARAM_RE = /\{\{\s*([A-Za-z_][A-Za-z0-9_]{0,40})\s*\}\}/g

  /** 收集 SQL 中的 {{变量}} 名称（去重，保持出现顺序）；列表用它展示绑定参数。 */
  function sqlParamNames(sql: string): string[] {
    const names: string[] = []
    for (const match of sql.matchAll(SQL_PARAM_RE)) {
      const name = match[1]
      if (name && !names.includes(name)) names.push(name)
    }
    return names
  }

  /** 把 {{name}} 替换为参数值；缺参数时抛可读错误，避免把占位符原样发给 SQLite。 */
  function bindSqlParams(sql: string, params: Record<string, unknown>): string {
    return sql.replace(SQL_PARAM_RE, (_raw, name: string) => {
      if (!(name in params)) throw new Error(`缺少绑定参数：${name}（在「绑定参数」里填写 JSON 对象）`)
      const value = params[name]
      if (value === null || value === undefined) return 'NULL'
      return String(value)
    })
  }

  function DbSharedSqlPage(): JSX.Element {
    const snippets = useLoad<SqlSnippetListData>(() => call('/qa/api/sqlsnippets'), [])
    const connections = useLoad<{ items: DbConnectionItem[] }>(() => call('/qa/api/db/connections'), [])
    const [query, setQuery] = useState('')
    const [filterConnection, setFilterConnection] = useState('')
    const [draft, setDraft] = useState<{ name: string; description: string; connectionId: string; sql: string }>({
      name: '',
      description: '',
      connectionId: '',
      sql: '',
    })
    const [editorOpen, setEditorOpen] = useState(false)
    const [editingId, setEditingId] = useState<string | null>(null)
    const [busy, setBusy] = useState(false)
    const [error, setError] = useState<string | null>(null)
    const [notice, setNotice] = useState<string | null>(null)
    const items = snippets.data?.items ?? []
    const connectionItems = connections.data?.items ?? []
    const counts = snippets.data?.counts ?? { total: 0, withConnection: 0, withParams: 0 }
    const connectionsById = new Map(connectionItems.map((item) => [item.id, item] as const))
    const keyword = query.trim().toLowerCase()
    const visible = items.filter((item) => {
      if (filterConnection && item.connectionId !== filterConnection) return false
      if (!keyword) return true
      return `${item.id} ${item.name} ${item.description} ${item.sql}`.toLowerCase().includes(keyword)
    })
    const latest = items.reduce((acc, item) => (item.meta.updatedAt > acc ? item.meta.updatedAt : acc), '')

    function openCreate(): void {
      setEditingId(null)
      setDraft({
        name: '',
        description: '',
        connectionId: filterConnection,
        sql: "SELECT name FROM sqlite_master WHERE type = 'table' ORDER BY name",
      })
      setError(null)
      setNotice(null)
      setEditorOpen(true)
    }

    function openEdit(item: SqlSnippetItem): void {
      setEditingId(item.id)
      setDraft({ name: item.name, description: item.description, connectionId: item.connectionId ?? '', sql: item.sql })
      setError(null)
      setNotice(null)
      setEditorOpen(true)
    }

    async function save(): Promise<void> {
      setBusy(true)
      setError(null)
      try {
        const body = JSON.stringify({
          name: draft.name.trim(),
          description: draft.description.trim(),
          connectionId: draft.connectionId || null,
          sql: draft.sql.trim(),
        })
        if (editingId) await call(`/qa/api/sqlsnippets/${editingId}`, { method: 'PATCH', body })
        else await call('/qa/api/sqlsnippets', { method: 'POST', body })
        setEditorOpen(false)
        setNotice(editingId ? '已保存修改' : '已新建公共 SQL')
        snippets.reload()
      } catch (err) {
        setError(err instanceof Error ? err.message : String(err))
      } finally {
        setBusy(false)
      }
    }

    async function remove(item: SqlSnippetItem): Promise<void> {
      if (!(await qaConfirm(`删除公共 SQL「${item.name}」？该操作不可撤销。`, { title: '删除公共 SQL' }))) return
      setError(null)
      try {
        await call(`/qa/api/sqlsnippets/${item.id}`, { method: 'DELETE' })
        setNotice(`已删除 ${item.id}`)
        snippets.reload()
      } catch (err) {
        setError(err instanceof Error ? err.message : String(err))
      }
    }

    function run(item: SqlSnippetItem): void {
      if (!item.connectionId) {
        setError('该公共 SQL 还没有绑定数据库连接：先编辑绑定连接，再到 SQL 查询页执行。')
        return
      }
      requestPageAction('db', 'sql-query', 'db:query-sql', { sql: item.sql, connectionId: item.connectionId, autoRun: true })
    }

    return h(
      'div',
      { className: 'qa-stack' },
      h(PageHead, {
        title: '公共 SQL',
        subtitle: '保存常用只读 SQL 模板；可绑定数据库连接，一键在「SQL 查询」页带参运行。',
        actions: h(
          React.Fragment,
          null,
          h(QaButton, { size: 'sm', onClick: () => { snippets.reload(); connections.reload() } }, '刷新'),
          h(QaButton, { size: 'sm', variant: 'primary', onClick: openCreate }, '新建 SQL'),
        ),
      }),
      h(ErrorBanner, { error: snippets.error ?? connections.error ?? error }),
      notice ? h('div', { className: 'qa-hint' }, notice) : null,
      h(
        'div',
        { className: 'qa-kpis' },
        h(StatCard, { label: '模板总数', value: counts.total, hint: '公共 SQL 模板' }),
        h(StatCard, { label: '已绑定连接', value: counts.withConnection, hint: '可直接一键运行' }),
        h(StatCard, { label: '含绑定参数', value: counts.withParams, hint: 'SQL 内含 {{变量}}' }),
        h(StatCard, {
          label: '最近更新',
          value: latest ? formatDate(latest) : '—',
          hint: latest ? nowText(latest) : '还没有模板',
        }),
      ),
      h(
        'div',
        { className: 'qa-panel' },
        h(
          'div',
          { className: 'qa-panel-head' },
          h('h3', null, `公共 SQL（${visible.length}/${items.length}）`),
          h(
            'div',
            { className: 'qa-row' },
            h('input', {
              className: 'qa-input',
              placeholder: '搜索名称、描述或 SQL',
              value: query,
              onChange: (event: React.ChangeEvent<HTMLInputElement>) => setQuery(event.target.value),
              style: { width: 240 },
            }),
            h(
              QaSelect,
              {
                className: 'qa-input',
                value: filterConnection,
                onChange: (event: React.ChangeEvent<HTMLSelectElement>) => setFilterConnection(event.target.value),
                'aria-label': '按数据库连接筛选',
              },
              h('option', { value: '' }, '全部连接'),
              connectionItems.map((item) => h('option', { key: item.id, value: item.id }, `${item.id} · ${item.name}`)),
            ),
          ),
        ),
        visible.length === 0
          ? h(Empty, {
              text: items.length === 0 ? '还没有公共 SQL 模板' : '没有匹配的公共 SQL',
              hint:
                items.length === 0
                  ? '把常用只读查询保存成模板，之后可绑定连接一键复用到 SQL 查询页。'
                  : '换一个关键词或筛选条件。',
              action:
                items.length === 0
                  ? h(QaButton, { variant: 'primary', onClick: openCreate }, '新建公共 SQL')
                  : h(QaButton, { onClick: () => { setQuery(''); setFilterConnection('') } }, '清空筛选'),
            })
          : h(
              'div',
              { style: { overflowX: 'auto' } },
              h(
                'table',
                { className: 'qa-table' },
                h(
                  'thead',
                  null,
                  h(
                    'tr',
                    null,
                    h('th', null, '编号'),
                    h('th', null, '名称'),
                    h('th', null, '适用连接'),
                    h('th', null, '参数'),
                    h('th', null, '更新时间'),
                    h('th', null, '操作'),
                  ),
                ),
                h(
                  'tbody',
                  null,
                  visible.map((item) => {
                    const paramNames = sqlParamNames(item.sql)
                    const connection = item.connectionId ? connectionsById.get(item.connectionId) : undefined
                    return h(
                      'tr',
                      { key: item.id },
                      h('td', { className: 'qa-nowrap qa-mono' }, item.id),
                      h(
                        'td',
                        { className: 'qa-col-title' },
                        h('div', { className: 'qa-ellipsis', title: item.name }, item.name),
                        h('div', { className: 'qa-hint qa-ellipsis', title: item.sql }, item.description || item.sql.slice(0, 90)),
                      ),
                      h('td', { className: 'qa-nowrap' }, connection ? `${connection.id} · ${connection.name}` : h('span', { className: 'qa-hint' }, '未绑定')),
                      h(
                        'td',
                        null,
                        paramNames.length === 0
                          ? h('span', { className: 'qa-hint' }, '—')
                          : paramNames.map((name) => h('span', { key: name, className: 'qa-tag' }, `{{${name}}}`)),
                      ),
                      h('td', { className: 'qa-nowrap qa-hint' }, nowText(item.meta.updatedAt)),
                      h(
                        'td',
                        { className: 'qa-nowrap' },
                        h(
                          'div',
                          { className: 'qa-table-actions' },
                          h(QaButton, { size: 'sm', onClick: () => run(item), title: item.connectionId ? '在 SQL 查询页带参运行' : '先编辑并绑定数据库连接' }, '运行'),
                          h(QaButton, { size: 'sm', onClick: () => openEdit(item) }, '编辑'),
                          h(QaButton, { size: 'sm', variant: 'danger', onClick: () => { void remove(item) } }, '删除'),
                        ),
                      ),
                    )
                  }),
                ),
              ),
            ),
      ),
      editorOpen
        ? h(
            QaModal,
            {
              title: editingId ? `编辑公共 SQL · ${editingId}` : '新建公共 SQL',
              description: '公共 SQL 只保存只读模板；执行仍走「SQL 查询」页的单条只读校验。',
              onClose: () => setEditorOpen(false),
              footer: h(
                React.Fragment,
                null,
                h(QaButton, { onClick: () => setEditorOpen(false) }, '取消'),
                h(
                  QaButton,
                  {
                    variant: 'primary',
                    disabled: busy || draft.name.trim() === '' || draft.sql.trim() === '',
                    onClick: () => { void save() },
                  },
                  busy ? '保存中…' : '保存',
                ),
              ),
            },
            h(
              'div',
              { className: 'qa-form' },
              h(Field, { label: '名称' }, h('input', {
                className: 'qa-input',
                value: draft.name,
                placeholder: '例如：近 7 天订单数',
                onChange: (event: React.ChangeEvent<HTMLInputElement>) => setDraft({ ...draft, name: event.target.value }),
              })),
              h(Field, { label: '适用数据库连接（可选）' }, h(QaSelect, {
                className: 'qa-input',
                value: draft.connectionId,
                onChange: (event: React.ChangeEvent<HTMLSelectElement>) => setDraft({ ...draft, connectionId: event.target.value }),
              },
                h('option', { value: '' }, '未绑定（运行时选连接）'),
                connectionItems.map((item) => h('option', { key: item.id, value: item.id }, `${item.id} · ${item.name}`)),
              )),
              h(Field, { label: '说明（可选）' }, h('input', {
                className: 'qa-input',
                value: draft.description,
                placeholder: '这个查询用来验证什么？',
                onChange: (event: React.ChangeEvent<HTMLInputElement>) => setDraft({ ...draft, description: event.target.value }),
              })),
              h(Field, { label: 'SQL' }, h('textarea', {
                style: { minHeight: 180 },
                value: draft.sql,
                placeholder: "SELECT COUNT(*) AS total FROM orders WHERE created_at >= '{{since}}'",
                onChange: (event: React.ChangeEvent<HTMLTextAreaElement>) => setDraft({ ...draft, sql: event.target.value }),
              })),
              h('div', { className: 'qa-hint' }, "绑定参数用 {{name}} 占位；字符串参数请写在单引号里（如 '{{since}}'），运行时在 SQL 查询页填写 JSON 参数。"),
            ),
          )
        : null,
    )
  }

  function DbConnectionsPage(): JSX.Element {
    const list = useLoad<{ items: DbConnectionItem[] }>(() => call('/qa/api/db/connections'), [])
    const envs = useLoad<{ items: EnvItem[] }>(() => call('/qa/api/environments'), [])
    const [modalMode, setModalMode] = useState<'create' | 'edit' | null>(null)
    const [editingId, setEditingId] = useState<string | null>(null)
    const [kind, setKind] = useState<'postgresql' | 'mysql' | 'sqlite'>('mysql')
    const [environmentId, setEnvironmentId] = useState('')
    const [name, setName] = useState('')
    const [dbPath, setDbPath] = useState('examples/target/demo.sqlite')
    const [host, setHost] = useState('')
    const [port, setPort] = useState('3306')
    const [username, setUsername] = useState('')
    const [password, setPassword] = useState('')
    const [showPassword, setShowPassword] = useState(false)
    const [database, setDatabase] = useState('')
    const [note, setNote] = useState('')
    const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({})
    const [busy, setBusy] = useState(false)
    const [error, setError] = useState<string | null>(null)
    const [message, setMessage] = useState<string | null>(null)
    const [query, setQuery] = useState('')
    const [kindFilter, setKindFilter] = useState('all')
    const [envFilter, setEnvFilter] = useState('')
    const [testState, setTestState] = useState<{ ok: true; count: number; detail: string } | { ok: false; message: string } | null>(null)

    const envItems = envs.data?.items ?? []
    const envNameMap = new Map(envItems.map((e) => [e.id, e.name]))
    const allItems = list.data?.items ?? []
    const items = allItems.filter((item) => {
      const itemKind = item.kind ?? 'sqlite'
      if (kindFilter !== 'all' && kindFilter !== itemKind) return false
      if (envFilter && (item.environmentId ?? '') !== envFilter) return false
      const keyword = query.trim().toLowerCase()
      if (!keyword) return true
      return `${item.id} ${item.name} ${item.host ?? ''} ${item.database ?? ''} ${item.path ?? ''} ${item.note ?? ''}`.toLowerCase().includes(keyword)
    })

    const resetForm = (nextKind: 'postgresql' | 'mysql' | 'sqlite' = 'mysql'): void => {
      setKind(nextKind)
      setEnvironmentId(envFilter || '')
      setName('')
      setDbPath('examples/target/demo.sqlite')
      setHost('')
      setPort(nextKind === 'postgresql' ? '5432' : '3306')
      setUsername('')
      setPassword('')
      setShowPassword(false)
      setDatabase('')
      setNote('')
      setFieldErrors({})
      setTestState(null)
      setError(null)
    }

    const openCreate = (): void => {
      resetForm('mysql')
      setEditingId(null)
      setModalMode('create')
    }

    const openEdit = (item: DbConnectionItem): void => {
      const itemKind = (item.kind ?? 'sqlite') as 'postgresql' | 'mysql' | 'sqlite'
      setKind(itemKind)
      setEnvironmentId(item.environmentId ?? '')
      setName(item.name)
      setDbPath(item.path || '')
      setHost(item.host || '')
      setPort(item.port ? String(item.port) : itemKind === 'postgresql' ? '5432' : '3306')
      setUsername(item.username || '')
      setPassword('')
      setShowPassword(false)
      setDatabase(item.database || '')
      setNote(item.note || '')
      setFieldErrors({})
      setTestState(null)
      setError(null)
      setEditingId(item.id)
      setModalMode('edit')
    }

    const validateForm = (): boolean => {
      const errs: Record<string, string> = {}
      if (!name.trim()) errs.name = '请填写连接别名（例如 shop）'
      if (kind === 'sqlite') {
        if (!dbPath.trim()) errs.path = '请填写 SQLite 数据库文件路径'
      } else {
        if (!host.trim()) errs.host = '请填写主机地址'
        const portNum = Number(port)
        if (!port.trim() || !Number.isInteger(portNum) || portNum < 1 || portNum > 65535) errs.port = '端口需为 1~65535 的整数'
        if (!username.trim()) errs.username = '请填写用户名'
        if (!database.trim()) errs.database = '请填写库名'
      }
      setFieldErrors(errs)
      return Object.keys(errs).length === 0
    }

    const buildPayload = () => ({
      name: name.trim(),
      kind,
      environmentId: environmentId || null,
      path: kind === 'sqlite' ? dbPath.trim() : '',
      host: kind === 'sqlite' ? '' : host.trim(),
      port: kind === 'sqlite' ? null : Number(port) || (kind === 'postgresql' ? 5432 : 3306),
      username: kind === 'sqlite' ? '' : username.trim(),
      ...(password ? { password } : {}),
      database: kind === 'sqlite' ? '' : database.trim(),
      note: note.trim(),
    })

    /** 将 SQLite 路径类错误落到「数据库文件路径」字段，而不是顶部通用错误条。 */
    const applySqlitePathError = (text: string): boolean => {
      if (kind !== 'sqlite' || !/SQLite|数据库文件|路径/.test(text)) return false
      setFieldErrors((prev) => ({ ...prev, path: text }))
      setTestState(null)
      return true
    }

    const testConnection = async (): Promise<void> => {
      if (!validateForm()) return
      setBusy(true)
      setTestState(null)
      try {
        const result = (await call('/qa/api/db/connections/test', {
          method: 'POST',
          body: JSON.stringify({ ...buildPayload(), ...(editingId ? { connectionId: editingId } : {}) }),
        })) as { path?: string; count: number; schemaName?: string }
        if (kind === 'sqlite' && result.path) setDbPath(result.path)
        setTestState({ ok: true, count: result.count, detail: result.path || `${host}:${port}/${database}` })
      } catch (cause) {
        const text = cause instanceof Error ? cause.message : String(cause)
        if (!applySqlitePathError(text)) setTestState({ ok: false, message: text })
      } finally {
        setBusy(false)
      }
    }

    const save = async (): Promise<void> => {
      if (!validateForm()) return
      setBusy(true)
      setError(null)
      setMessage(null)
      try {
        if (modalMode === 'edit' && editingId) {
          await call(`/qa/api/db/connections/${editingId}`, { method: 'PATCH', body: JSON.stringify(buildPayload()) })
          setMessage(`数据库连接「${name.trim()}」已更新`)
        } else {
          await call('/qa/api/db/connections', { method: 'POST', body: JSON.stringify(buildPayload()) })
          setMessage(`数据库连接「${name.trim()}」已保存`)
        }
        setModalMode(null)
        setEditingId(null)
        list.reload()
      } catch (err) {
        const text = err instanceof Error ? err.message : String(err)
        if (!applySqlitePathError(text)) setTestState({ ok: false, message: text })
      } finally {
        setBusy(false)
      }
    }

    const remove = async (item: DbConnectionItem): Promise<void> => {
      const ok = await qaConfirm(`确定删除数据库连接「${item.name}」吗？删除后关联的凭据也会同步清理。`, { title: '删除数据库连接' })
      if (!ok) return
      try {
        await call('/qa/api/db/connections/' + item.id, { method: 'DELETE' })
        setMessage(`已删除连接「${item.name}」`)
        list.reload()
      } catch (err) {
        setError(err instanceof Error ? err.message : String(err))
      }
    }

    const kindLabel = (k?: string): string => (k === 'mysql' ? 'MySQL' : k === 'postgresql' ? 'PostgreSQL' : 'SQLite')
    const connectionSummary = (item: DbConnectionItem): string => {
      if ((item.kind ?? 'sqlite') === 'sqlite') return item.path || '—'
      return `${item.host || ''}:${item.port ?? ''} / ${item.database || ''}`
    }
    const activeEnvLabel = environmentId ? envNameMap.get(environmentId) ?? environmentId : '默认环境'

    return h(
      'div',
      { className: 'qa-stack' },
      h(ErrorBanner, { error: error ?? list.error }),
      message ? h('div', { className: 'qa-success' }, message) : null,
      h(
        'div',
        { className: 'qa-toolbar' },
        h(
          'div',
          { className: 'qa-toolbar-info' },
          h('input', {
            className: 'qa-input',
            placeholder: '搜索连接别名、主机或库名',
            value: query,
            onChange: (event: React.ChangeEvent<HTMLInputElement>) => setQuery(event.target.value),
            style: { width: 260 },
          }),
          h(
            QaSelect,
            {
              className: 'qa-select',
              value: kindFilter,
              onChange: (event: React.ChangeEvent<HTMLSelectElement>) => setKindFilter(event.target.value),
              'aria-label': '按数据库类型筛选',
            },
            h('option', { value: 'all' }, '全部类型'),
            h('option', { value: 'postgresql' }, 'PostgreSQL'),
            h('option', { value: 'mysql' }, 'MySQL'),
            h('option', { value: 'sqlite' }, 'SQLite'),
          ),
          envItems.length > 0
            ? h(
                QaSelect,
                {
                  className: 'qa-select',
                  value: envFilter,
                  onChange: (event: React.ChangeEvent<HTMLSelectElement>) => setEnvFilter(event.target.value),
                  'aria-label': '按测试环境筛选',
                },
                h('option', { value: '' }, '全部环境'),
                envItems.map((env) => h('option', { key: env.id, value: env.id }, env.name)),
              )
            : null,
        ),
        h(
          'div',
          { className: 'qa-toolbar-actions' },
          h(QaButton, { onClick: () => list.reload() }, '刷新'),
          h(QaButton, { variant: 'primary', onClick: openCreate }, '新建连接'),
        ),
      ),
      h(
        'div',
        { className: 'qa-panel' },
        h(
          'div',
          { className: 'qa-panel-head' },
          h('h3', null, '连接列表', h(QaInfoTip, { text: '按测试环境管理项目的逻辑库，支持 PostgreSQL、MySQL 与 SQLite 只读访问；远程密码仅存 DSH 凭据。' })),
          h('span', { className: 'qa-hint' }, `${items.length} 个连接`),
        ),
        list.loading
          ? h(Empty, { text: '加载中…' })
          : items.length === 0
            ? h(Empty, {
                text: allItems.length === 0 ? '暂无数据库连接' : '没有匹配的连接',
                hint: allItems.length === 0 ? '点击右上角「新建连接」，按测试环境配置 MySQL / PostgreSQL / SQLite 连接。' : '换个关键词或清除类型筛选试试。',
              })
            : h(
                'table',
                { className: 'qa-table' },
                h(
                  'thead',
                  null,
                  h('tr', null, h('th', null, '连接别名'), h('th', null, '类型'), h('th', null, '所属环境'), h('th', null, '连接目标'), h('th', null, '备注'), h('th', null, '操作')),
                ),
                h(
                  'tbody',
                  null,
                  items.map((item) =>
                    h(
                      'tr',
                      { key: item.id },
                      h('td', null, h('strong', null, item.name), h('div', { className: 'qa-mono', style: { fontSize: 11 } }, item.id)),
                      h('td', null, h('span', { className: 'qa-badge qa-badge-confirmed' }, kindLabel(item.kind))),
                      h('td', null, item.environmentId ? envNameMap.get(item.environmentId) ?? item.environmentId : '默认环境'),
                      h('td', { className: 'qa-mono qa-ellipsis', title: connectionSummary(item) }, connectionSummary(item)),
                      h('td', null, item.note || '—'),
                      h(
                        'td',
                        { className: 'qa-table-actions' },
                        h(QaRowActions, {
                          direct: [
                            { label: '表结构', onClick: () => requestPageAction('db', 'schema', 'db:open-schema', { connectionId: item.id }) },
                            { label: '编辑', onClick: () => openEdit(item) },
                          ],
                          overflow: [{ label: '删除', danger: true, onClick: () => { void remove(item) } }],
                        }),
                      ),
                    ),
                  ),
                ),
              ),
      ),
      modalMode
        ? h(
            QaModal,
            {
              title: modalMode === 'edit' ? '编辑数据库连接' : '新建数据库连接',
              description: `${activeEnvLabel} · 远程密码安全存于 DSH 凭据，查询默认只读`,
              wide: true,
              onClose: () => { setModalMode(null); setEditingId(null) },
              footer: h(
                'div',
                { className: 'qa-row', style: { justifyContent: 'space-between', width: '100%' } },
                h(QaButton, { disabled: busy, onClick: () => { void testConnection() } }, busy ? '测试中…' : '测试连接'),
                h(
                  'div',
                  { className: 'qa-row' },
                  h(QaButton, { onClick: () => { setModalMode(null); setEditingId(null) } }, '取消'),
                  h(QaButton, { variant: 'primary', disabled: busy, onClick: () => { void save() } }, busy ? '保存中…' : '保存连接'),
                ),
              ),
            },
            h(
              'div',
              { className: 'qa-stack', style: { gap: 14 } },
              h(
                'div',
                { className: 'qa-field' },
                h('label', null, '数据库类型'),
                h(
                  'div',
                  { className: 'qa-db-kind-group', role: 'radiogroup', 'aria-label': '数据库类型' },
                  (['postgresql', 'mysql', 'sqlite'] as const).map((k) =>
                    h(
                      'button',
                      {
                        key: k,
                        type: 'button',
                        role: 'radio',
                        'aria-checked': kind === k,
                        className: `qa-db-kind-btn${kind === k ? ' qa-db-kind-btn-active' : ''}`,
                        onClick: () => {
                          setKind(k)
                          if (k === 'postgresql' && (port === '' || port === '3306')) setPort('5432')
                          if (k === 'mysql' && (port === '' || port === '5432')) setPort('3306')
                          setFieldErrors({})
                          setTestState(null)
                        },
                      },
                      kind === k ? '✓ ' : '',
                      kindLabel(k),
                    ),
                  ),
                ),
              ),
              h(
                'div',
                { className: 'qa-db-form-grid' },
                h(
                  'div',
                  { className: 'qa-field' },
                  h('label', null, '连接别名'),
                  h('input', {
                    className: `qa-input${fieldErrors.name ? ' qa-input-err' : ''}`,
                    value: name,
                    onChange: (event: React.ChangeEvent<HTMLInputElement>) => { setName(event.target.value); setFieldErrors((p) => ({ ...p, name: '' })) },
                    placeholder: '例如 shop',
                  }),
                  fieldErrors.name ? h('div', { className: 'qa-field-err' }, fieldErrors.name) : null,
                ),
                h(
                  'div',
                  { className: 'qa-field' },
                  h('label', null, '所属测试环境'),
                  h(
                    QaSelect,
                    { value: environmentId, onChange: (event: React.ChangeEvent<HTMLSelectElement>) => setEnvironmentId(event.target.value), 'aria-label': '所属测试环境' },
                    h('option', { value: '' }, '默认环境'),
                    envItems.map((env) => h('option', { key: env.id, value: env.id }, env.name)),
                  ),
                ),
              ),
              kind === 'sqlite'
                ? h(
                    'div',
                    { className: 'qa-field' },
                    h('label', null, '数据库文件路径'),
                    h('input', {
                      className: `qa-input${fieldErrors.path ? ' qa-input-err' : ''}`,
                      value: dbPath,
                      onChange: (event: React.ChangeEvent<HTMLInputElement>) => { setDbPath(event.target.value); setFieldErrors((p) => ({ ...p, path: '' })); setTestState(null) },
                      placeholder: '例如 examples/target/demo.sqlite',
                    }),
                    fieldErrors.path ? h('div', { className: 'qa-field-err' }, fieldErrors.path) : null,
                  )
                : h(
                    React.Fragment,
                    null,
                    h(
                      'div',
                      { className: 'qa-db-form-grid' },
                      h(
                        'div',
                        { className: 'qa-field' },
                        h('label', null, '主机'),
                        h('input', {
                          className: `qa-input${fieldErrors.host ? ' qa-input-err' : ''}`,
                          value: host,
                          onChange: (event: React.ChangeEvent<HTMLInputElement>) => { setHost(event.target.value); setFieldErrors((p) => ({ ...p, host: '' })); setTestState(null) },
                          placeholder: '例如 127.0.0.1 或 shop.example.com',
                        }),
                        fieldErrors.host ? h('div', { className: 'qa-field-err' }, fieldErrors.host) : null,
                      ),
                      h(
                        'div',
                        { className: 'qa-field' },
                        h('label', null, '端口'),
                        h('input', {
                          className: `qa-input${fieldErrors.port ? ' qa-input-err' : ''}`,
                          value: port,
                          onChange: (event: React.ChangeEvent<HTMLInputElement>) => { setPort(event.target.value); setFieldErrors((p) => ({ ...p, port: '' })); setTestState(null) },
                          placeholder: kind === 'postgresql' ? '5432' : '3306',
                        }),
                        fieldErrors.port ? h('div', { className: 'qa-field-err' }, fieldErrors.port) : null,
                      ),
                    ),
                    h(
                      'div',
                      { className: 'qa-db-form-grid' },
                      h(
                        'div',
                        { className: 'qa-field' },
                        h('label', null, '用户名'),
                        h('input', {
                          className: `qa-input${fieldErrors.username ? ' qa-input-err' : ''}`,
                          value: username,
                          onChange: (event: React.ChangeEvent<HTMLInputElement>) => { setUsername(event.target.value); setFieldErrors((p) => ({ ...p, username: '' })); setTestState(null) },
                          placeholder: '只读账号用户名',
                        }),
                        fieldErrors.username ? h('div', { className: 'qa-field-err' }, fieldErrors.username) : null,
                      ),
                      h(
                        'div',
                        { className: 'qa-field' },
                        h('label', null, '密码'),
                        h(
                          'div',
                          { className: 'qa-db-pass-wrap' },
                          h('input', {
                            className: 'qa-input',
                            type: showPassword ? 'text' : 'password',
                            value: password,
                            onChange: (event: React.ChangeEvent<HTMLInputElement>) => setPassword(event.target.value),
                            placeholder: modalMode === 'edit' ? '留空保持原密码不变' : '输入数据库密码',
                          }),
                          h(
                            'button',
                            { type: 'button', className: 'qa-db-pass-toggle', onClick: () => setShowPassword((v) => !v) },
                            showPassword ? '隐藏' : '显示',
                          ),
                        ),
                      ),
                    ),
                    h(
                      'div',
                      { className: 'qa-field' },
                      h('label', null, '库名'),
                      h('input', {
                        className: `qa-input${fieldErrors.database ? ' qa-input-err' : ''}`,
                        value: database,
                        onChange: (event: React.ChangeEvent<HTMLInputElement>) => { setDatabase(event.target.value); setFieldErrors((p) => ({ ...p, database: '' })); setTestState(null) },
                        placeholder: '例如 shopedu',
                      }),
                      fieldErrors.database ? h('div', { className: 'qa-field-err' }, fieldErrors.database) : null,
                    ),
                  ),
              h(
                'div',
                { className: 'qa-field' },
                h('label', null, '备注（可选）'),
                h('input', { className: 'qa-input', value: note, onChange: (event: React.ChangeEvent<HTMLInputElement>) => setNote(event.target.value), placeholder: '用途说明，例如订单与库存校验库' }),
              ),
              testState
                ? testState.ok
                  ? h('div', { className: 'qa-success' }, `连接成功（${testState.detail}），共读取到 ${testState.count} 张表`)
                  : h(ErrorBanner, { error: testState.message })
                : null,
            ),
          )
        : null,
    )
  }

  function DbSchemaPage(): JSX.Element {
    const connections = useLoad<{ items: DbConnectionItem[] }>(() => call('/qa/api/db/connections'), [])
    const [connectionId, setConnectionId] = useState('')
    const [tableName, setTableName] = useState('')
    const [tableSearch, setTableSearch] = useState('')
    const [activeTab, setActiveTab] = useState<'structure' | 'data' | 'mapping'>('data')
    const [filterColumn, setFilterColumn] = useState('')
    const [filterInput, setFilterInput] = useState('')
    const [appliedFilter, setAppliedFilter] = useState<{ col: string; val: string }>({ col: '', val: '' })
    const [page, setPage] = useState(1)
    const [mappingOpen, setMappingOpen] = useState(false)
    const [mappingEditing, setMappingEditing] = useState(false)
    const [mappingOriginal, setMappingOriginal] = useState<{ table: string; column: string } | null>(null)
    const [mappingTable, setMappingTable] = useState('')
    const [mappingColumn, setMappingColumn] = useState('')
    const [mappingName, setMappingName] = useState('')
    const [mappingDesc, setMappingDesc] = useState('')
    const [mappingError, setMappingError] = useState('')
    const [mappingBusy, setMappingBusy] = useState(false)

    usePageAction<{ connectionId?: string }>('db:open-schema', (payload) => {
      if (payload?.connectionId) {
        setConnectionId(payload.connectionId)
        setTableName('')
        setPage(1)
      }
    })

    const items = connections.data?.items ?? []
    const selectedId = items.some((i) => i.id === connectionId) ? connectionId : items[0]?.id ?? ''
    const activeConn = items.find((i) => i.id === selectedId) ?? null
    const tables = useLoad<{ tables: DbTableRow[]; schemaName?: string; fetchedAt?: string }>(
      () => (selectedId ? call(`/qa/api/db/connections/${selectedId}/tables`) : Promise.resolve({ tables: [] as DbTableRow[] })),
      [selectedId],
    )
    const allTableRows = tables.data?.tables ?? []
    const keyword = tableSearch.trim().toLowerCase()
    const tableRows = keyword ? allTableRows.filter((r) => `${r.schema ?? ''} ${r.name}`.toLowerCase().includes(keyword)) : allTableRows
    const selectedTableObj = allTableRows.find((item) => item.name === tableName) ?? tableRows[0] ?? null
    const selectedTable = selectedTableObj?.name ?? ''
    const selectedTableFull = selectedTableObj?.schema && selectedTableObj.schema !== 'main' ? `${selectedTableObj.schema}.${selectedTableObj.name}` : selectedTable

    const detail = useLoad<DbTableDetail>(
      () => {
        if (!selectedId || !selectedTable) return Promise.resolve({ name: '', columns: [], rows: [], rowCount: 0, page: 1, pageSize: 20, totalPages: 1 })
        const qs = new URLSearchParams({ page: String(page), pageSize: '20' })
        if (appliedFilter.col && appliedFilter.val) {
          qs.set('filterColumn', appliedFilter.col)
          qs.set('filterValue', appliedFilter.val)
        }
        return call(`/qa/api/db/connections/${selectedId}/tables/${encodeURIComponent(selectedTableFull)}?${qs.toString()}`)
      },
      [selectedId, selectedTableFull, page, appliedFilter.col, appliedFilter.val],
    )

    const cols = detail.data?.columns ?? []
    const effectiveFilterCol = filterColumn && cols.some((c) => c.name === filterColumn) ? filterColumn : cols[0]?.name ?? ''
    const rows = detail.data?.rows ?? []
    const dataColumns = cols.length > 0 ? cols.map((c) => c.name) : rows.length > 0 ? Object.keys(rows[0]) : []
    const totalPages = detail.data?.totalPages ?? 1
    const schemaGroupName = tables.data?.schemaName || activeConn?.database || 'main'
    const allMappings = activeConn?.fieldMappings ?? []
    const tableMappings = allMappings.filter((m) => m.table === selectedTableFull || m.table === selectedTable)

    const openMappingCreate = (): void => {
      setMappingEditing(false)
      setMappingOriginal(null)
      setMappingTable(selectedTableFull)
      setMappingColumn(cols[0]?.name ?? '')
      setMappingName('')
      setMappingDesc('')
      setMappingError('')
      setMappingOpen(true)
    }
    const openMappingEdit = (mapping: DbFieldMapping): void => {
      setMappingEditing(true)
      setMappingOriginal({ table: mapping.table, column: mapping.column })
      setMappingTable(mapping.table)
      setMappingColumn(mapping.column)
      setMappingName(mapping.businessName)
      setMappingDesc(mapping.description)
      setMappingError('')
      setMappingOpen(true)
    }
    const saveMapping = async (): Promise<void> => {
      const name = mappingName.trim()
      if (!name) {
        setMappingError('请填写业务字段名')
        return
      }
      if (!mappingColumn) {
        setMappingError('请选择字段')
        return
      }
      const targetTable = mappingTable || selectedTableFull
      const isOriginal = (m: DbFieldMapping): boolean => Boolean(mappingOriginal && m.table === mappingOriginal.table && m.column === mappingOriginal.column)
      const duplicate = allMappings.some((m) => m.table === targetTable && m.column === mappingColumn && !isOriginal(m))
      if (duplicate) {
        setMappingError(`${mappingColumn} 已配置字段映射，请直接编辑该条记录`)
        return
      }
      setMappingBusy(true)
      setMappingError('')
      try {
        const entry: DbFieldMapping = {
          table: targetTable,
          column: mappingColumn,
          businessName: name,
          description: mappingDesc.trim(),
          updatedAt: new Date().toISOString(),
        }
        const next = [...allMappings.filter((m) => !isOriginal(m) && !(m.table === targetTable && m.column === mappingColumn)), entry]
        await call(`/qa/api/db/connections/${selectedId}`, { method: 'PATCH', body: JSON.stringify({ fieldMappings: next }) })
        setMappingOpen(false)
        connections.reload()
      } catch (error) {
        setMappingError(error instanceof Error ? error.message : '保存字段映射失败')
      } finally {
        setMappingBusy(false)
      }
    }
    const removeMapping = async (mapping: DbFieldMapping): Promise<void> => {
      if (!(await qaConfirm(`删除字段映射「${mapping.businessName}」（${mapping.table}.${mapping.column}）？该操作不可撤销。`, { title: '删除字段映射' }))) return
      try {
        const next = allMappings.filter((m) => !(m.table === mapping.table && m.column === mapping.column))
        await call(`/qa/api/db/connections/${selectedId}`, { method: 'PATCH', body: JSON.stringify({ fieldMappings: next }) })
        connections.reload()
      } catch {
        /* 失败时由列表刷新后的 ErrorBanner 呈现 */
      }
    }

    const selectTable = (name: string): void => {
      setTableName(name)
      setFilterColumn('')
      setFilterInput('')
      setAppliedFilter({ col: '', val: '' })
      setPage(1)
    }

    return h(
      'div',
      { className: 'qa-stack' },
      h(ErrorBanner, { error: connections.error ?? tables.error ?? detail.error }),
      h(
        'div',
        { className: 'qa-toolbar' },
        h(
          'div',
          { className: 'qa-toolbar-info' },
          h(
            QaSelect,
            {
              className: 'qa-select',
              value: selectedId,
              onChange: (event: React.ChangeEvent<HTMLSelectElement>) => {
                setConnectionId(event.target.value)
                selectTable('')
              },
              'aria-label': '选择数据库',
            },
            items.length > 0
              ? items.map((item) => h('option', { key: item.id, value: item.id }, `数据库 ${item.name}`))
              : h('option', { value: '' }, '暂无数据库连接'),
          ),
          tables.data?.fetchedAt ? h('span', { className: 'qa-hint' }, `结构读取于 ${nowText(tables.data.fetchedAt)}`) : null,
        ),
        h(
          'div',
          { className: 'qa-toolbar-actions' },
          h(QaButton, { size: 'sm', onClick: () => { tables.reload(); detail.reload() } }, '重新读取'),
        ),
      ),
      items.length === 0
        ? h(Empty, {
            text: '暂无数据库连接',
            hint: '请先在「数据库连接」新建 MySQL / PostgreSQL / SQLite 连接。',
            action: h(QaButton, { variant: 'primary', onClick: () => navigateWorkbench('db', 'connections') }, '去配置连接'),
          })
        : h(
            'div',
            { className: 'qa-db-explorer' },
            h(
              'div',
              { className: 'qa-db-tree-card' },
              h(
                'div',
                { className: 'qa-row', style: { justifyContent: 'space-between', alignItems: 'center' } },
                h('strong', { style: { fontSize: 13.5 } }, '数据表'),
                h('span', { className: 'qa-hint' }, `${allTableRows.length} 张`),
              ),
              h('input', {
                className: 'qa-input',
                placeholder: '搜索表或字段',
                value: tableSearch,
                onChange: (event: React.ChangeEvent<HTMLInputElement>) => setTableSearch(event.target.value),
                style: { width: '100%' },
              }),
              h('div', { className: 'qa-hint', style: { fontSize: 12, fontWeight: 500, padding: '2px 4px' } }, `▾ ${schemaGroupName}`),
              tables.loading
                ? h('div', { className: 'qa-hint', style: { padding: 8 } }, '正在读取表结构…')
                : tableRows.length === 0
                  ? h('div', { className: 'qa-hint', style: { padding: 8 } }, '没有匹配的数据表')
                  : h(
                      'div',
                      { className: 'qa-db-tree-list' },
                      tableRows.map((row) =>
                        h(
                          'button',
                          {
                            key: `${row.schema ?? ''}.${row.name}`,
                            type: 'button',
                            className: `qa-db-tree-item${row.name === selectedTable ? ' qa-db-tree-item-active' : ''}`,
                            onClick: () => selectTable(row.name),
                          },
                          h(
                            'svg',
                            { width: 13, height: 13, viewBox: '0 0 16 16', fill: 'none', style: { flex: '0 0 auto', opacity: 0.7 }, 'aria-hidden': 'true' },
                            h('rect', { x: 2.2, y: 3, width: 11.6, height: 10, rx: 1.5, stroke: 'currentColor', strokeWidth: 1.2 }),
                            h('path', { d: 'M2.2 6.5h11.6M6.5 6.5V13', stroke: 'currentColor', strokeWidth: 1.15 }),
                          ),
                          h('span', { className: 'qa-ellipsis' }, row.name),
                        ),
                      ),
                    ),
            ),
            h(
              'div',
              { className: 'qa-stack', style: { minWidth: 0 } },
              h(
                'div',
                { className: 'qa-tabs', role: 'tablist' },
                h('button', { type: 'button', role: 'tab', 'aria-selected': activeTab === 'structure', className: `qa-tab${activeTab === 'structure' ? ' qa-tab-active' : ''}`, onClick: () => setActiveTab('structure') }, '结构'),
                h('button', { type: 'button', role: 'tab', 'aria-selected': activeTab === 'data', className: `qa-tab${activeTab === 'data' ? ' qa-tab-active' : ''}`, onClick: () => setActiveTab('data') }, '数据'),
                h('button', { type: 'button', role: 'tab', 'aria-selected': activeTab === 'mapping', className: `qa-tab${activeTab === 'mapping' ? ' qa-tab-active' : ''}`, onClick: () => setActiveTab('mapping') }, `字段映射（${tableMappings.length}）`),
              ),
              h(
                'div',
                { className: 'qa-panel' },
                h(
                  'div',
                  { className: 'qa-panel-head' },
                  h('h3', null, selectedTableFull || '请选择数据表'),
                  h('span', { className: 'qa-hint' }, detail.data ? `共 ${detail.data.rowCount} 条记录 · ${cols.length} 个字段 · ${tableMappings.length} 条字段映射` : ''),
                ),
                activeTab === 'structure'
                  ? cols.length === 0
                    ? h(Empty, { text: detail.loading ? '正在加载字段定义…' : '选择左侧数据表查看结构' })
                    : h(
                        'table',
                        { className: 'qa-table' },
                        h('thead', null, h('tr', null, h('th', null, '字段名'), h('th', null, '类型'), h('th', null, '可空'), h('th', null, '主键'), h('th', null, '默认值'), h('th', null, '说明'))),
                        h(
                          'tbody',
                          null,
                          cols.map((col, idx) => {
                            const nullable = col.nullable !== undefined ? col.nullable : Number(col.notnull ?? 0) === 0
                            const isPk = col.primaryKey !== undefined ? col.primaryKey : Number(col.pk ?? 0) > 0
                            const defVal = col.defaultValue !== undefined ? col.defaultValue : col.dflt_value
                            return h(
                              'tr',
                              { key: idx },
                              h('td', { className: 'qa-mono' }, col.name),
                              h('td', null, col.type || '—'),
                              h('td', null, nullable ? '是' : '否'),
                              h('td', null, isPk ? h('span', { className: 'qa-badge qa-badge-confirmed' }, 'PK') : '—'),
                              h('td', { className: 'qa-mono' }, defVal === null || defVal === undefined ? '—' : String(defVal)),
                              h('td', { className: 'qa-hint' }, col.comment || '—'),
                            )
                          }),
                        ),
                      )
                  : activeTab === 'mapping'
                  ? h(
                      'div',
                      { className: 'qa-stack', style: { padding: '12px 16px 16px' } },
                      h(
                        'div',
                        { className: 'qa-row', style: { alignItems: 'center', justifyContent: 'space-between' } },
                        h('span', { className: 'qa-hint' }, `共 ${tableMappings.length} 条 · 连接内合计 ${allMappings.length} 条；字段映射用于把数据库字段与业务字段名、用例断言字段对齐。`),
                        h(QaButton, { size: 'sm', variant: 'primary', disabled: cols.length === 0, onClick: openMappingCreate }, '新增字段映射'),
                      ),
                      cols.length === 0
                        ? h(Empty, { text: '请先选择左侧数据表' })
                        : tableMappings.length === 0
                          ? h(Empty, {
                              text: '当前数据表还没有字段映射。',
                              hint: '新增映射后，可在 SQL 查询与 AI 生成 SQL 时按业务字段名理解表结构。',
                              action: h(QaButton, { onClick: openMappingCreate }, '新增字段映射'),
                            })
                          : h(
                              'table',
                              { className: 'qa-table' },
                              h('thead', null, h('tr', null, h('th', null, '字段'), h('th', null, '业务字段名'), h('th', null, '映射说明'), h('th', null, '更新时间'), h('th', null, '操作'))),
                              h(
                                'tbody',
                                null,
                                tableMappings.map((mapping) => h(
                                  'tr',
                                  { key: `${mapping.table}.${mapping.column}` },
                                  h('td', { className: 'qa-mono' }, mapping.column),
                                  h('td', null, h('strong', null, mapping.businessName)),
                                  h('td', null, mapping.description || '—'),
                                  h('td', { className: 'qa-nowrap qa-hint' }, mapping.updatedAt ? nowText(mapping.updatedAt) : '—'),
                                  h(
                                    'td',
                                    { className: 'qa-nowrap' },
                                    h(
                                      'div',
                                      { className: 'qa-table-actions' },
                                      h(QaButton, { size: 'sm', onClick: () => openMappingEdit(mapping) }, '编辑'),
                                      h(QaButton, { size: 'sm', variant: 'danger', onClick: () => { void removeMapping(mapping) } }, '删除'),
                                    ),
                                  ),
                                )),
                              ),
                            ),
                    )
                  : h(
                      'div',
                      { className: 'qa-stack', style: { padding: '12px 16px 16px' } },
                      h(
                        'div',
                        { className: 'qa-row', style: { alignItems: 'center' } },
                        h(
                          QaSelect,
                          {
                            value: effectiveFilterCol,
                            onChange: (event: React.ChangeEvent<HTMLSelectElement>) => setFilterColumn(event.target.value),
                            'aria-label': '筛选字段',
                          },
                          cols.map((c) => h('option', { key: c.name, value: c.name }, c.name)),
                        ),
                        h('input', {
                          className: 'qa-input',
                          'data-no-search-icon': '1',
                          value: filterInput,
                          onChange: (event: React.ChangeEvent<HTMLInputElement>) => setFilterInput(event.target.value),
                          onKeyDown: (event: React.KeyboardEvent<HTMLInputElement>) => {
                            if (event.key === 'Enter') {
                              setPage(1)
                              setAppliedFilter({ col: effectiveFilterCol, val: filterInput.trim() })
                            }
                          },
                          placeholder: '字段等于…',
                          style: { width: 220 },
                        }),
                        h(QaButton, { size: 'sm', onClick: () => { setPage(1); setAppliedFilter({ col: effectiveFilterCol, val: filterInput.trim() }) } }, '筛选'),
                        appliedFilter.val
                          ? h(QaButton, { size: 'sm', onClick: () => { setFilterInput(''); setAppliedFilter({ col: '', val: '' }); setPage(1) } }, '重置')
                          : null,
                        h(QaButton, { size: 'sm', onClick: () => detail.reload() }, '刷新数据'),
                      ),
                      detail.loading
                        ? h(Empty, { text: '加载数据中…' })
                        : rows.length === 0
                          ? h(Empty, { text: '暂无数据记录' })
                          : h(
                              'table',
                              { className: 'qa-table' },
                              h('thead', null, h('tr', null, dataColumns.map((col) => h('th', { key: col }, col)))),
                              h('tbody', null, rows.map((row, rIdx) => h('tr', { key: rIdx }, dataColumns.map((col) => h('td', { key: col, className: 'qa-mono' }, renderDbValue(row[col])))))),
                            ),
                      h(
                        'div',
                        { className: 'qa-row', style: { justifyContent: 'space-between', alignItems: 'center', paddingTop: 4 } },
                        h('span', { className: 'qa-hint' }, `第 ${page} / ${totalPages} 页 · 共 ${detail.data?.rowCount ?? 0} 条`),
                        h(
                          'div',
                          { className: 'qa-row' },
                          h(QaButton, { size: 'sm', disabled: page <= 1, onClick: () => setPage((p) => Math.max(1, p - 1)) }, '上一页'),
                          h(QaButton, { size: 'sm', disabled: page >= totalPages, onClick: () => setPage((p) => Math.min(totalPages, p + 1)) }, '下一页'),
                        ),
                      ),
                    ),
              ),
            ),
          ),
      mappingOpen
        ? h(
            Drawer,
            {
              title: mappingEditing ? `编辑字段映射 · ${mappingTable}.${mappingColumn}` : '新增字段映射',
              subtitle: '字段映射随数据库连接保存，用于把数据库字段与业务字段名、用例断言字段对齐。',
              onClose: () => setMappingOpen(false),
            },
            h(
              'div',
              { className: 'qa-form' },
              h(Field, { label: '数据表' }, h('input', { className: 'qa-input', value: mappingTable, disabled: true })),
              h(
                Field,
                { label: '字段' },
                h(
                  QaSelect,
                  { className: 'qa-input', value: mappingColumn, onChange: (event: React.ChangeEvent<HTMLSelectElement>) => { setMappingColumn(event.target.value); setMappingError('') } },
                  cols.map((col) => h('option', { key: col.name, value: col.name }, `${col.name}${col.type ? ` · ${col.type}` : ''}`)),
                ),
              ),
              h(
                Field,
                { label: '业务字段名' },
                h('input', {
                  className: `qa-input${mappingError === '请填写业务字段名' ? ' qa-input-err' : ''}`,
                  value: mappingName,
                  placeholder: '例如：订单金额',
                  onChange: (event: React.ChangeEvent<HTMLInputElement>) => { setMappingName(event.target.value); setMappingError('') },
                }),
              ),
              h(
                Field,
                { label: '映射说明（可选）' },
                h('textarea', {
                  value: mappingDesc,
                  placeholder: '说明该字段在业务与测试断言中的含义，例如：单位：分，退款时为负数',
                  onChange: (event: React.ChangeEvent<HTMLTextAreaElement>) => setMappingDesc(event.target.value),
                }),
              ),
              mappingError ? h('div', { className: 'qa-field-err' }, mappingError) : null,
              h(
                'div',
                { className: 'qa-row', style: { justifyContent: 'flex-end', paddingTop: 4 } },
                h(QaButton, { onClick: () => setMappingOpen(false) }, '取消'),
                h(QaButton, { variant: 'primary', disabled: mappingBusy, onClick: () => { void saveMapping() } }, mappingBusy ? '保存中…' : '保存'),
              ),
            ),
          )
        : null,
    )
  }

  function renderDbValue(value: unknown): string {
    if (value === null || value === undefined) return 'NULL'
    if (typeof value === 'object') return JSON.stringify(value)
    return String(value)
  }

  interface SqlQueryResult {
    rows: Array<Record<string, unknown>>
    rowCount: number
    ms: number
  }

  /* ---------------- SQL 查询：Ctrl+空格 补全（v1.19） ---------------- */

  /** 补全候选：SQL 关键字或当前所选连接的数据表名。 */
  interface SqlCompletionCandidate {
    label: string
    insert: string
    kind: 'keyword' | 'table'
  }

  /** 补全弹层位置：贴近 textarea 下方；空间不足时翻到上方。 */
  interface SqlCompletionPosition {
    top?: number
    bottom?: number
    left: number
    width: number
    maxHeight: number
  }

  interface SqlCompletionState {
    candidates: SqlCompletionCandidate[]
    matches: SqlCompletionCandidate[]
    index: number
    /** 当前光标处「词」的替换范围（start/end 为 textarea 字符下标）。 */
    start: number
    end: number
    query: string
    position: SqlCompletionPosition
    /** 表名仍在加载时保持弹层打开，避免首次 Ctrl+空格 只看到空结果。 */
    loadingTables: boolean
  }

  /** 高频 SQL 关键字候选；多词关键字（LEFT JOIN / GROUP BY 等）按完整短语补全。 */
  const SQL_COMPLETION_KEYWORDS: readonly string[] = [
    'SELECT',
    'FROM',
    'WHERE',
    'JOIN',
    'LEFT JOIN',
    'RIGHT JOIN',
    'INNER JOIN',
    'FULL JOIN',
    'CROSS JOIN',
    'ON',
    'GROUP BY',
    'ORDER BY',
    'HAVING',
    'LIMIT',
    'OFFSET',
    'AS',
    'AND',
    'OR',
    'NOT',
    'NULL',
    'IS',
    'IN',
    'LIKE',
    'BETWEEN',
    'EXISTS',
    'DISTINCT',
    'ASC',
    'DESC',
    'COUNT',
    'SUM',
    'AVG',
    'MIN',
    'MAX',
    'COALESCE',
    'CAST',
    'CASE',
    'WHEN',
    'THEN',
    'ELSE',
    'END',
    'UNION',
    'UNION ALL',
    'WITH',
    'EXPLAIN',
    'PRAGMA',
    'VALUES',
    'RETURNING',
    'OVER',
    'PARTITION BY',
    'ROW_NUMBER',
    'TRUE',
    'FALSE',
  ]

  /** 光标处「词」的字符集（SQL 标识符与关键字均按此计算前缀）。 */
  const SQL_WORD_CHAR_RE = /[A-Za-z0-9_$]/

  function DbQueryPage(): JSX.Element {
    const connections = useLoad<{ items: DbConnectionItem[] }>(() => call('/qa/api/db/connections'), [])
    const snippets = useLoad<SqlSnippetListData>(() => call('/qa/api/sqlsnippets'), [])
    const [connectionId, setConnectionId] = useState('')
    const [sql, setSql] = useState('')
    const [paramsText, setParamsText] = useState('[]')
    const [paramError, setParamError] = useState('')
    const [sqlError, setSqlError] = useState('')
    const [busy, setBusy] = useState(false)
    const [error, setError] = useState<string | null>(null)
    const [notice, setNotice] = useState<string | null>(null)
    const [result, setResult] = useState<SqlQueryResult | null>(null)
    const [saveOpen, setSaveOpen] = useState(false)
    const [pendingAutoRun, setPendingAutoRun] = useState<{ sql: string; connectionId: string } | null>(null)
    const [saveName, setSaveName] = useState('')
    const [saveDescription, setSaveDescription] = useState('')
    const [saving, setSaving] = useState(false)
    const items = connections.data?.items ?? []
    const selectedId = items.some((item) => item.id === connectionId) ? connectionId : items[0]?.id ?? ''
    const activeConn = items.find((i) => i.id === selectedId) ?? null
    const columns = result && result.rows.length > 0 ? Object.keys(result.rows[0]) : []
    const lineCount = Math.max(6, sql.split('\n').length)
    const textareaRef = React.useRef<HTMLTextAreaElement | null>(null)
    const completionListRef = React.useRef<HTMLDivElement | null>(null)
    const tableCacheRef = React.useRef<{ connectionId: string; rows: DbTableRow[] } | null>(null)
    const tableRequestRef = React.useRef<{ connectionId: string; promise: Promise<void> } | null>(null)
    const [selectionRange, setSelectionRange] = useState<{ start: number; end: number }>({ start: 0, end: 0 })
    const [completion, setCompletion] = useState<SqlCompletionState | null>(null)
    const [sidebarTab, setSidebarTab] = useState<'tables' | 'snippets'>('tables')
    const [tableFilter, setTableFilter] = useState('')
    const [sidebarTables, setSidebarTables] = useState<DbTableRow[]>([])
    const [sidebarLoading, setSidebarLoading] = useState(false)
    const [expandedTable, setExpandedTable] = useState<string | null>(null)
    const [tableColumnsMap, setTableColumnsMap] = useState<Record<string, Array<{ name: string; type?: string }>>>({})

    useEffect(() => {
      if (!selectedId) {
        setSidebarTables([])
        setExpandedTable(null)
        return
      }
      let alive = true
      setSidebarLoading(true)
      call(`/qa/api/db/connections/${selectedId}/tables`)
        .then((data: { tables?: DbTableRow[] } | null) => {
          if (!alive) return
          const rows = Array.isArray(data?.tables) ? data.tables : []
          setSidebarTables(rows)
          tableCacheRef.current = { connectionId: selectedId, rows }
        })
        .catch(() => {
          if (alive) setSidebarTables([])
        })
        .finally(() => {
          if (alive) setSidebarLoading(false)
        })
      return () => { alive = false }
    }, [selectedId])

    const toggleExpandTable = async (row: DbTableRow): Promise<void> => {
      const key = `${row.schema ?? ''}.${row.name}`
      if (expandedTable === key) {
        setExpandedTable(null)
        return
      }
      setExpandedTable(key)
      if (!selectedId || tableColumnsMap[key]) return
      try {
        const qs = row.schema ? `?schema=${encodeURIComponent(row.schema)}` : ''
        const detail = (await call(`/qa/api/db/connections/${selectedId}/tables/${encodeURIComponent(row.name)}${qs}`)) as {
          columns?: Array<{ name: string; type?: string }>
        }
        setTableColumnsMap((prev) => ({ ...prev, [key]: Array.isArray(detail?.columns) ? detail.columns : [] }))
      } catch {
        setTableColumnsMap((prev) => ({ ...prev, [key]: [] }))
      }
    }

    const insertAtCursor = (text: string): void => {
      const el = textareaRef.current
      const start = el ? el.selectionStart : sql.length
      const end = el ? el.selectionEnd : sql.length
      const next = `${sql.slice(0, start)}${text}${sql.slice(end)}`
      setSql(next)
      setSqlError('')
      if (el) {
        requestAnimationFrame(() => {
          el.focus()
          const caret = start + text.length
          el.setSelectionRange(caret, caret)
        })
      }
    }

    const downloadQueryResult = (format: 'json' | 'csv'): void => {
      if (!result || result.rows.length === 0) return
      let content = ''
      let mime = 'application/json;charset=utf-8'
      if (format === 'json') {
        content = JSON.stringify(result.rows, null, 2)
      } else {
        mime = 'text/csv;charset=utf-8'
        const esc = (v: unknown): string => {
          const s = v === null || v === undefined ? '' : typeof v === 'object' ? JSON.stringify(v) : String(v)
          return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s
        }
        content = [columns.map(esc).join(','), ...result.rows.map((r) => columns.map((c) => esc(r[c])).join(','))].join('\n')
      }
      const blob = new Blob([content], { type: mime })
      const url = URL.createObjectURL(blob)
      const a = document.createElement('a')
      a.href = url
      a.download = `query-result-${Date.now()}.${format}`
      a.click()
      URL.revokeObjectURL(url)
    }
    const selectionStart = Math.min(selectionRange.start, sql.length)
    const selectionEnd = Math.min(Math.max(selectionRange.end, selectionStart), sql.length)
    const selectedFragment = selectionEnd > selectionStart ? sql.slice(selectionStart, selectionEnd) : ''
    const selectedCharCount = selectedFragment.trim().length

    function isMacPlatform(): boolean {
      if (typeof navigator === 'undefined') return false
      return /Mac|iPhone|iPad|iPod/i.test(navigator.platform || navigator.userAgent || '')
    }

    function sqlWordRangeAt(value: string, caret: number): { start: number; end: number } {
      const safeCaret = Math.max(0, Math.min(caret, value.length))
      let start = safeCaret
      let end = safeCaret
      while (start > 0 && SQL_WORD_CHAR_RE.test(value[start - 1] as string)) start -= 1
      while (end < value.length && SQL_WORD_CHAR_RE.test(value[end] as string)) end += 1
      return { start, end }
    }

    /** 表名按需加引号：PostgreSQL/SQLite 用双引号，MySQL 用反引号，并转义引号本身。 */
    function sqlIdentifierText(identifier: string, kind: DbConnectionItem['kind']): string {
      if (/^[A-Za-z_][A-Za-z0-9_$]*$/.test(identifier)) return identifier
      const quote = kind === 'mysql' ? '`' : '"'
      return `${quote}${identifier.split(quote).join(quote + quote)}${quote}`
    }

    function sqlTableInsertText(row: DbTableRow): string {
      const kind = activeConn?.kind
      const parts = kind === 'postgresql' && row.schema && row.schema !== 'public' ? [row.schema, row.name] : [row.name]
      return parts.map((part) => sqlIdentifierText(part, kind)).join('.')
    }

    function buildCompletionCandidates(): SqlCompletionCandidate[] {
      const candidates: SqlCompletionCandidate[] = SQL_COMPLETION_KEYWORDS.map((keyword) => ({ label: keyword, insert: keyword, kind: 'keyword' }))
      const cached = tableCacheRef.current
      if (cached && cached.connectionId === selectedId) {
        for (const row of cached.rows) {
          candidates.push({ label: row.name, insert: sqlTableInsertText(row), kind: 'table' })
        }
      }
      return candidates
    }

    function filterCompletionCandidates(candidates: SqlCompletionCandidate[], query: string): SqlCompletionCandidate[] {
      const normalized = query.trim().toLowerCase()
      if (!normalized) return candidates
      return candidates.filter((item) => item.label.toLowerCase().startsWith(normalized))
    }

    /** 按需读取当前连接的表名；失败时静默降级为仅关键字补全，不阻塞查询。 */
    function ensureCompletionTables(connectionId: string): Promise<void> {
      if (!connectionId) return Promise.resolve()
      if (tableCacheRef.current?.connectionId === connectionId) return Promise.resolve()
      const pending = tableRequestRef.current
      if (pending && pending.connectionId === connectionId) return pending.promise
      let promise: Promise<void>
      promise = call(`/qa/api/db/connections/${connectionId}/tables`)
        .then((data: { tables?: DbTableRow[] } | null) => {
          tableCacheRef.current = { connectionId, rows: Array.isArray(data?.tables) ? data.tables : [] }
          setCompletion((prev) => {
            if (!prev) return prev
            const candidates = buildCompletionCandidates()
            const matches = filterCompletionCandidates(candidates, prev.query)
            if (matches.length === 0) return null
            return { ...prev, candidates, matches, loadingTables: false, index: Math.min(prev.index, matches.length - 1) }
          })
        })
        .catch(() => {
          /* 表名加载失败：静默降级为仅关键字补全；用户下次 Ctrl+空格 时会再试一次。 */
          setCompletion((prev) => {
            if (!prev) return prev
            if (prev.matches.length === 0) return null
            return { ...prev, loadingTables: false }
          })
        })
        .finally(() => {
          if (tableRequestRef.current?.promise === promise) tableRequestRef.current = null
        })
      tableRequestRef.current = { connectionId, promise }
      return promise
    }

    function measureCompletionPosition(element: HTMLTextAreaElement): SqlCompletionPosition {
      const rect = element.getBoundingClientRect()
      const viewportHeight = window.innerHeight || 800
      const viewportWidth = window.innerWidth || 1200
      const gap = 6
      const width = Math.max(240, Math.min(rect.width - 24, 460))
      const left = Math.max(8, Math.min(rect.left + 12, viewportWidth - width - 8))
      const spaceBelow = viewportHeight - rect.bottom - gap - 12
      const spaceAbove = rect.top - gap - 12
      if (spaceBelow >= 140 || spaceBelow >= spaceAbove) {
        return { top: rect.bottom + gap, left, width, maxHeight: Math.max(120, Math.min(260, spaceBelow)) }
      }
      return { bottom: viewportHeight - rect.top + gap, left, width, maxHeight: Math.max(120, Math.min(260, spaceAbove)) }
    }

    function openCompletion(element: HTMLTextAreaElement): void {
      const value = element.value
      const caret = element.selectionStart ?? value.length
      const range = sqlWordRangeAt(value, caret)
      const query = value.slice(range.start, caret)
      void ensureCompletionTables(selectedId)
      const candidates = buildCompletionCandidates()
      const matches = filterCompletionCandidates(candidates, query)
      const loadingTables = tableCacheRef.current?.connectionId !== selectedId
      if (matches.length === 0 && !loadingTables) {
        setCompletion(null)
        return
      }
      setSelectionRange({ start: caret, end: caret })
      setCompletion({ candidates, matches, index: 0, start: range.start, end: range.end, query, loadingTables, position: measureCompletionPosition(element) })
    }

    function syncCompletionAfterInput(value: string, caret: number): void {
      setCompletion((prev) => {
        if (!prev) return prev
        const range = sqlWordRangeAt(value, caret)
        const query = value.slice(range.start, caret)
        if (!query) return null
        const matches = filterCompletionCandidates(prev.candidates, query)
        if (matches.length === 0) return prev.loadingTables ? { ...prev, start: range.start, end: range.end, query, matches } : null
        return { ...prev, start: range.start, end: range.end, query, matches, index: 0 }
      })
    }

    function moveCompletion(delta: number): void {
      setCompletion((prev) => {
        if (!prev || prev.matches.length === 0) return prev
        return { ...prev, index: (prev.index + delta + prev.matches.length) % prev.matches.length }
      })
    }

    function applyCompletion(candidate: SqlCompletionCandidate): void {
      const element = textareaRef.current
      const state = completion
      if (!element || !state) return
      const value = element.value
      const start = Math.min(state.start, value.length)
      const end = Math.min(Math.max(state.end, start), value.length)
      const nextValue = value.slice(0, start) + candidate.insert + value.slice(end)
      const caret = start + candidate.insert.length
      setSql(nextValue)
      setSqlError('')
      setSelectionRange({ start: caret, end: caret })
      setCompletion(null)
      window.setTimeout(() => {
        const node = textareaRef.current
        if (!node) return
        node.focus()
        node.setSelectionRange(caret, caret)
      }, 0)
    }

    function syncSelection(element: HTMLTextAreaElement): void {
      const start = element.selectionStart ?? 0
      const end = element.selectionEnd ?? 0
      setSelectionRange((prev) => (prev.start === start && prev.end === end ? prev : { start, end }))
    }

    /** 选区非空时只执行选中片段；否则执行全文（保持既有单条只读校验与参数绑定）。 */
    function runFromEditor(element?: HTMLTextAreaElement | null): void {
      const node = element ?? textareaRef.current
      const start = node ? node.selectionStart ?? 0 : selectionRange.start
      const end = node ? node.selectionEnd ?? 0 : selectionRange.end
      const value = node ? node.value : sql
      const from = Math.min(start, value.length)
      const to = Math.min(Math.max(end, from), value.length)
      const fragment = value.slice(from, to).trim()
      if (!fragment) {
        void run()
        return
      }
      const fragmentLines = fragment.split('\n').length
      void run({ sql: fragment, notice: `已执行选中片段（${fragmentLines} 行，${fragment.length} 个字符）` })
    }

    function handleSqlChange(event: React.ChangeEvent<HTMLTextAreaElement>): void {
      const value = event.target.value
      const caret = event.target.selectionStart ?? value.length
      setSql(value)
      setSqlError('')
      syncSelection(event.target)
      syncCompletionAfterInput(value, caret)
    }

    function handleSqlKeyDown(event: React.KeyboardEvent<HTMLTextAreaElement>): void {
      const element = event.currentTarget
      const isSpaceKey = event.code === 'Space' || event.key === ' '
      // macOS 上 Cmd+空格 常被系统 Spotlight 占用，通常收不到事件；这里仅在确实收到时作为 Ctrl+空格 的补充，
      // 不注册任何全局监听，也不拦截系统级快捷键。
      const triggerByCtrl = isSpaceKey && event.ctrlKey && !event.metaKey && !event.altKey
      const triggerByCmd = isSpaceKey && event.metaKey && !event.ctrlKey && !event.altKey && isMacPlatform()
      if (triggerByCtrl || triggerByCmd) {
        event.preventDefault()
        openCompletion(element)
        return
      }
      if (completion) {
        if (event.key === 'ArrowDown') {
          event.preventDefault()
          moveCompletion(1)
          return
        }
        if (event.key === 'ArrowUp') {
          event.preventDefault()
          moveCompletion(-1)
          return
        }
        if (event.key === 'Escape') {
          event.preventDefault()
          setCompletion(null)
          return
        }
        const plainConfirm = !event.metaKey && !event.ctrlKey && !event.altKey && (event.key === 'Enter' || event.key === 'Tab')
        if (plainConfirm) {
          const candidate = completion.matches[completion.index] ?? completion.matches[0]
          if (candidate) {
            event.preventDefault()
            applyCompletion(candidate)
          }
          return
        }
      }
      if (event.key === 'Enter' && (event.metaKey || event.ctrlKey)) {
        event.preventDefault()
        runFromEditor(element)
      }
    }

    useEffect(() => {
      if (!completion) return
      const closeOnScroll = (event: Event): void => {
        if (event.target === textareaRef.current) return
        const list = completionListRef.current
        if (list && event.target instanceof Node && list.contains(event.target)) return
        setCompletion(null)
      }
      const closeOnResize = (): void => setCompletion(null)
      window.addEventListener('scroll', closeOnScroll, true)
      window.addEventListener('resize', closeOnResize)
      return () => {
        window.removeEventListener('scroll', closeOnScroll, true)
        window.removeEventListener('resize', closeOnResize)
      }
    }, [completion !== null])

    useEffect(() => {
      if (!completion) return
      const list = completionListRef.current
      if (!list) return
      const active = list.querySelector(`[data-completion-index="${completion.index}"]`)
      if (active instanceof HTMLElement) active.scrollIntoView({ block: 'nearest' })
    }, [completion?.index, completion !== null])

    useEffect(() => {
      setCompletion(null)
    }, [selectedId])

    /* 光标移出当前补全词（或选区变为非折叠）时收起弹层，避免把旧词范围替换错位。 */
    useEffect(() => {
      if (!completion) return
      const collapsed = selectionRange.start === selectionRange.end
      const caret = selectionRange.start
      if (!collapsed || caret < completion.start || caret > completion.end) setCompletion(null)
    }, [selectionRange, completion])

    function parseBindParams(text: string): { named: Record<string, unknown> | null; positional: unknown[] } {
      const trimmed = text.trim()
      if (!trimmed || trimmed === '[]' || trimmed === '{}') return { named: null, positional: [] }
      let parsed: unknown
      try {
        parsed = JSON.parse(trimmed)
      } catch {
        throw new Error('绑定参数必须是合法 JSON 数组（如 ["PAID"]）或对象（如 {"status":"PAID"}）')
      }
      if (Array.isArray(parsed)) return { named: null, positional: parsed }
      if (parsed && typeof parsed === 'object') return { named: parsed as Record<string, unknown>, positional: [] }
      throw new Error('绑定参数必须是 JSON 数组或对象')
    }

    async function run(overrides?: { connectionId?: string; sql?: string; paramsText?: string; notice?: string }): Promise<void> {
      const runConnectionId = overrides?.connectionId ?? selectedId
      const runSql = (overrides?.sql ?? sql).trim()
      const runParamsText = overrides?.paramsText ?? paramsText
      setSqlError('')
      setParamError('')
      setError(null)
      setNotice(overrides?.notice ?? null)
      if (!runSql) {
        setSqlError('请输入要执行的只读 SQL 语句')
        return
      }
      let parsedParams: { named: Record<string, unknown> | null; positional: unknown[] }
      try {
        parsedParams = parseBindParams(runParamsText)
      } catch (err) {
        setParamError(err instanceof Error ? err.message : String(err))
        return
      }
      setBusy(true)
      setResult(null)
      try {
        if (!runConnectionId) throw new Error('尚未配置数据库连接，请先新建连接')
        const finalSql = parsedParams.named ? bindSqlParams(runSql, parsedParams.named) : runSql
        const data = await call('/qa/api/db/query', {
          method: 'POST',
          body: JSON.stringify({ connectionId: runConnectionId, sql: finalSql, params: parsedParams.positional, limit: 200 }),
        })
        setResult(data as SqlQueryResult)
      } catch (err) {
        setError(err instanceof Error ? err.message : String(err))
      } finally {
        setBusy(false)
      }
    }

    function loadSnippet(id: string): void {
      const snippet = (snippets.data?.items ?? []).find((item) => item.id === id)
      if (!snippet) return
      setSql(snippet.sql)
      setSqlError('')
      setCompletion(null)
      setSelectionRange({ start: 0, end: 0 })
      if (snippet.connectionId && items.some((item) => item.id === snippet.connectionId)) setConnectionId(snippet.connectionId)
      setParamsText(sqlParamNames(snippet.sql).length > 0 ? '{}' : '[]')
      setResult(null)
      setError(null)
      setNotice(`已载入 ${snippet.id} · ${snippet.name}`)
    }

    async function saveSnippet(): Promise<void> {
      if (!saveName.trim()) return
      setSaving(true)
      setError(null)
      try {
        await call('/qa/api/sqlsnippets', {
          method: 'POST',
          body: JSON.stringify({
            name: saveName.trim(),
            description: saveDescription.trim(),
            connectionId: selectedId || null,
            sql: sql.trim(),
          }),
        })
        setSaveOpen(false)
        setSaveName('')
        setSaveDescription('')
        setNotice('已另存为公共 SQL，可在「公共 SQL」页复用。')
        snippets.reload()
      } catch (err) {
        setError(err instanceof Error ? err.message : String(err))
      } finally {
        setSaving(false)
      }
    }

    usePageAction<{ sql?: string; connectionId?: string; autoRun?: boolean }>('db:query-sql', (payload) => {
      const nextSql = payload?.sql ?? ''
      if (!nextSql) return
      const nextConnectionId = payload?.connectionId && items.some((item) => item.id === payload.connectionId) ? payload.connectionId : ''
      setSql(nextSql)
      setCompletion(null)
      setSelectionRange({ start: 0, end: 0 })
      if (nextConnectionId) setConnectionId(nextConnectionId)
      setParamsText(sqlParamNames(nextSql).length > 0 ? '{}' : '[]')
      setError(null)
      setResult(null)
      if (payload?.autoRun && sqlParamNames(nextSql).length === 0) {
        setNotice('已从公共 SQL 载入，正在执行…')
        setPendingAutoRun({ sql: nextSql, connectionId: nextConnectionId })
      } else {
        setNotice('已从公共 SQL 载入，确认参数后点击「运行查询」。')
      }
    })

    useEffect(() => {
      if (!pendingAutoRun || !connections.data) return
      const target = pendingAutoRun.connectionId || connections.data.items[0]?.id || ''
      if (!target) return
      setPendingAutoRun(null)
      setConnectionId(target)
      void run({ connectionId: target, sql: pendingAutoRun.sql, paramsText: '[]' })
      // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [pendingAutoRun, connections.data])

    const filteredSidebarTables = sidebarTables.filter((row) =>
      !tableFilter.trim() || row.name.toLowerCase().includes(tableFilter.trim().toLowerCase()),
    )

    return h(
      'div',
      { className: 'qa-stack' },
      h(ErrorBanner, { error: connections.error ?? snippets.error ?? error }),
      notice ? h('div', { className: 'qa-success' }, notice) : null,
      h(
        'div',
        { className: 'qa-sql-workbench' },
        h(
          'aside',
          { className: 'qa-sql-sidebar', 'aria-label': '数据库对象与公共 SQL' },
          h(
            'div',
            { className: 'qa-sql-sidebar-tabs' },
            h(
              'button',
              {
                type: 'button',
                className: `qa-sql-sidebar-tab${sidebarTab === 'tables' ? ' is-active' : ''}`,
                onClick: () => setSidebarTab('tables'),
              },
              `数据表（${sidebarTables.length}）`,
            ),
            h(
              'button',
              {
                type: 'button',
                className: `qa-sql-sidebar-tab${sidebarTab === 'snippets' ? ' is-active' : ''}`,
                onClick: () => setSidebarTab('snippets'),
              },
              `公共 SQL（${(snippets.data?.items ?? []).length}）`,
            ),
          ),
          sidebarTab === 'tables'
            ? h(
                React.Fragment,
                null,
                h('input', {
                  className: 'qa-input',
                  value: tableFilter,
                  onChange: (event: React.ChangeEvent<HTMLInputElement>) => setTableFilter(event.target.value),
                  placeholder: '筛选表名…',
                  style: { height: 30, fontSize: 12 },
                }),
                sidebarLoading
                  ? h('div', { className: 'qa-hint', style: { padding: '6px 4px', margin: 0 } }, '正在读取表结构…')
                  : filteredSidebarTables.length === 0
                    ? h('div', { className: 'qa-hint', style: { padding: '6px 4px', margin: 0 } }, selectedId ? '暂无匹配数据表' : '请先选择数据库连接')
                    : h(
                        'div',
                        { className: 'qa-sql-tree-list' },
                        filteredSidebarTables.map((row) => {
                          const key = `${row.schema ?? ''}.${row.name}`
                          const isOpen = expandedTable === key
                          const cols = tableColumnsMap[key]
                          return h(
                            'div',
                            { key },
                            h(
                              'div',
                              { style: { display: 'flex', alignItems: 'center', gap: 4 } },
                              h(
                                'button',
                                {
                                  type: 'button',
                                  className: `qa-sql-tree-item${isOpen ? ' is-open' : ''}`,
                                  onClick: () => { void toggleExpandTable(row) },
                                  title: `${row.schema ? `${row.schema}.` : ''}${row.name}`,
                                },
                                h('span', { className: 'qa-sql-tree-name' }, `${isOpen ? '▾ ' : '▸ '}${row.name}`),
                              ),
                              h(
                                'button',
                                {
                                  type: 'button',
                                  className: 'qa-btn qa-btn-sm',
                                  style: { padding: '2px 6px', fontSize: 11, flexShrink: 0 },
                                  title: `填入 SELECT * FROM ${sqlTableInsertText(row)} LIMIT 20`,
                                  onClick: () => {
                                    setSql(`SELECT * FROM ${sqlTableInsertText(row)} LIMIT 20`)
                                    setSqlError('')
                                  },
                                },
                                '查前20',
                              ),
                            ),
                            isOpen
                              ? h(
                                  'div',
                                  { className: 'qa-sql-tree-cols' },
                                  !cols
                                    ? h('span', { className: 'qa-hint', style: { margin: 0, fontSize: 11 } }, '加载列…')
                                    : cols.length === 0
                                      ? h('span', { className: 'qa-hint', style: { margin: 0, fontSize: 11 } }, '无列信息')
                                      : cols.map((col) =>
                                          h(
                                            'button',
                                            {
                                              key: col.name,
                                              type: 'button',
                                              className: 'qa-sql-tree-col',
                                              title: `点击插入字段 ${col.name}`,
                                              onClick: () => insertAtCursor(sqlIdentifierText(col.name, activeConn?.kind)),
                                            },
                                            h('span', { className: 'qa-sql-tree-name' }, col.name),
                                            col.type ? h('span', { style: { fontSize: 10.5, opacity: 0.6, flexShrink: 0 } }, col.type) : null,
                                          ),
                                        ),
                                )
                              : null,
                          )
                        }),
                      ),
              )
            : (snippets.data?.items ?? []).length === 0
              ? h('div', { className: 'qa-hint', style: { padding: '6px 4px', margin: 0 } }, '暂无公共 SQL，可在右侧保存常用查询。')
              : h(
                  'div',
                  { className: 'qa-sql-tree-list' },
                  (snippets.data?.items ?? []).map((snip) =>
                    h(
                      'button',
                      {
                        key: snip.id,
                        type: 'button',
                        className: 'qa-sql-tree-item',
                        onClick: () => loadSnippet(snip.id),
                        title: snip.description || snip.name,
                      },
                      h('span', { className: 'qa-sql-tree-name' }, `${snip.id} · ${snip.name}`),
                    ),
                  ),
                ),
        ),
        h(
          'div',
          { className: 'qa-sql-main' },
      h(
        'div',
        { className: 'qa-panel', style: { padding: '16px 18px', display: 'flex', flexDirection: 'column', gap: 14 } },
        h(
          'div',
          { className: 'qa-row', style: { alignItems: 'center', flexWrap: 'wrap', gap: 8 } },
          h(
            QaSelect,
            {
              value: selectedId,
              onChange: (event: React.ChangeEvent<HTMLSelectElement>) => setConnectionId(event.target.value),
              'aria-label': '选择数据库',
            },
            items.length > 0
              ? items.map((item) => h('option', { key: item.id, value: item.id }, `数据库 ${item.name}`))
              : h('option', { value: '' }, '暂无数据库连接'),
          ),
          h(
            QaSelect,
            {
              value: '',
              onChange: (event: React.ChangeEvent<HTMLSelectElement>) => loadSnippet(event.target.value),
              'aria-label': '从公共 SQL 载入',
            },
            h('option', { value: '' }, '载入公共 SQL…'),
            (snippets.data?.items ?? []).map((item) => h('option', { key: item.id, value: item.id }, `${item.id} · ${item.name}`)),
          ),
          h(
            QaButton,
            {
              onClick: () => {
                setError(null)
                void startTestModeAiTask(
                  buildDbSqlAiTask(activeConn ? { id: activeConn.id, name: activeConn.name } : null, sql),
                ).catch((err: unknown) => setError(err instanceof Error ? err.message : String(err)))
              },
            },
            'AI 生成查询 SQL',
          ),
          h(
            QaButton,
            {
              disabled: sql.trim() === '' || selectedId === '',
              onClick: () => { setError(null); setSaveOpen(true) },
            },
            '另存为公共 SQL',
          ),
          h(
            'div',
            { style: { marginLeft: 'auto', display: 'flex', alignItems: 'center', gap: 8 } },
            h(QaButton, {
              variant: 'primary',
              disabled: busy,
              title: selectedCharCount > 0 ? '仅执行选中的 SQL 片段' : '执行编辑区全部 SQL',
              onClick: () => { void runFromEditor() },
            }, busy ? '运行中…' : '运行查询'),
          ),
        ),
        h(
          'div',
          { className: 'qa-field' },
          h('label', null, 'SQL', h(QaInfoTip, { text: '支持 SELECT / WITH / EXPLAIN / PRAGMA 单条只读语句，最多返回 200 行；写操作会被拒绝。' })),
          h(
            'div',
            { className: `qa-sql-editor-wrap${sqlError ? ' qa-input-err' : ''}` },
            h('div', { className: 'qa-sql-gutter', 'aria-hidden': 'true' }, Array.from({ length: lineCount }, (_, i) => String(i + 1)).join('\n')),
            h('textarea', {
              ref: textareaRef,
              className: 'qa-sql-textarea',
              value: sql,
              onChange: handleSqlChange,
              onKeyDown: handleSqlKeyDown,
              onSelect: (event: React.SyntheticEvent<HTMLTextAreaElement>) => syncSelection(event.currentTarget),
              onClick: (event: React.MouseEvent<HTMLTextAreaElement>) => syncSelection(event.currentTarget),
              onKeyUp: (event: React.KeyboardEvent<HTMLTextAreaElement>) => syncSelection(event.currentTarget),
              onBlur: () => setCompletion(null),
              placeholder: 'SELECT * FROM payment ORDER BY id DESC LIMIT 20',
              'aria-autocomplete': 'list',
              'aria-expanded': completion ? 'true' : 'false',
              'aria-controls': completion ? 'qa-sql-completion' : undefined,
            }),
          ),
          completion
            ? h(
                'div',
                {
                  id: 'qa-sql-completion',
                  ref: completionListRef,
                  className: 'qa-sql-completion',
                  role: 'listbox',
                  'aria-label': 'SQL 补全候选',
                  style: {
                    position: 'fixed',
                    left: `${completion.position.left}px`,
                    top: completion.position.top !== undefined ? `${completion.position.top}px` : undefined,
                    bottom: completion.position.bottom !== undefined ? `${completion.position.bottom}px` : undefined,
                    width: `${completion.position.width}px`,
                    maxHeight: `${completion.position.maxHeight}px`,
                    overflowY: 'auto',
                    zIndex: 900,
                    padding: 4,
                    borderRadius: 12,
                    border: '1px solid var(--dsw-alias-border-l3, #d9d9d9)',
                    background: 'var(--dsw-alias-bg-layer-2, #ffffff)',
                    boxShadow: 'var(--dsw-alias-elevation-prominent, 0 10px 28px rgba(15, 23, 42, 0.18))',
                  },
                },
                completion.loadingTables && completion.matches.length === 0
                  ? h('div', { style: { padding: '8px 10px', fontSize: 12, opacity: 0.6 } }, '正在加载当前连接的表名…')
                  : null,
                completion.matches.map((item, index) =>
                  h(
                    'button',
                    {
                      key: `${item.kind}:${item.label}:${index}`,
                      type: 'button',
                      role: 'option',
                      'aria-selected': index === completion.index ? 'true' : 'false',
                      'data-completion-index': index,
                      tabIndex: -1,
                      /* 保持 textarea 焦点：按下时阻止默认聚焦，采用后由 applyCompletion 统一回焦。 */
                      onMouseDown: (event: React.MouseEvent<HTMLButtonElement>) => event.preventDefault(),
                      onMouseEnter: () => setCompletion((prev) => (prev && prev.index !== index ? { ...prev, index } : prev)),
                      onClick: () => applyCompletion(item),
                      style: {
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'space-between',
                        gap: 8,
                        width: '100%',
                        padding: '6px 8px',
                        border: 'none',
                        borderRadius: 8,
                        background: index === completion.index ? 'var(--dsw-alias-interactive-bg-primary-10, rgba(24, 144, 255, 0.12))' : 'transparent',
                        color: 'inherit',
                        font: 'inherit',
                        textAlign: 'left',
                        cursor: 'pointer',
                      },
                    },
                    h(
                      'span',
                      { style: { fontFamily: 'var(--dsw-font-mono, ui-monospace, SFMono-Regular, Menlo, monospace)', fontSize: 12.5, whiteSpace: 'pre' } },
                      item.label,
                    ),
                    h('span', { style: { flexShrink: 0, fontSize: 11, opacity: 0.62 } }, item.kind === 'table' ? '表' : '关键字'),
                  ),
                ),
                h(
                  'div',
                  { role: 'presentation', style: { marginTop: 2, padding: '6px 8px 2px', borderTop: '1px solid var(--dsw-alias-border-l2, rgba(15, 23, 42, 0.08))', fontSize: 11, opacity: 0.55 } },
                  '↑↓ 选择 · Enter/Tab 采用 · Esc 关闭',
                ),
              )
            : null,
          sqlError
            ? h('div', { className: 'qa-field-err' }, sqlError)
            : h(
                'div',
                { className: 'qa-hint' },
                selectedCharCount > 0
                  ? `已选中 ${selectedCharCount} 个字符：点击「运行查询」或按 Cmd/Ctrl+Enter 仅执行选中片段。`
                  : 'Ctrl+空格 显示补全（↑/↓ 选择，Enter/Tab 采用，Esc 关闭）；选中文字后可只执行选中片段。',
              ),
        ),
        h(
          'div',
          { className: 'qa-field' },
          h('label', null, '绑定参数'),
          h('input', {
            className: `qa-input${paramError ? ' qa-input-err' : ''}`,
            value: paramsText,
            onChange: (event: React.ChangeEvent<HTMLInputElement>) => { setParamsText(event.target.value); setParamError('') },
            placeholder: '[] 或 {"status":"PAID"}',
          }),
          paramError
            ? h('div', { className: 'qa-field-err' }, paramError)
            : h('div', { className: 'qa-hint' }, '只读查询，参数用 [] 或 {{name}}。', h(QaInfoTip, { text: '每次执行一条只读查询；位置参数用 []，命名占位符 {{name}} 用 JSON 对象，例如 {"status":"PAID"}。' })),
        ),
      ),
      result
        ? h(
            'div',
            { className: 'qa-panel' },
            h(
              'div',
              { className: 'qa-panel-head' },
              h('h3', null, '查询结果'),
              h(
                'div',
                { className: 'qa-row', style: { alignItems: 'center', gap: 8, flexWrap: 'wrap' } },
                h(
                  'span',
                  { className: 'qa-hint', style: { margin: 0 } },
                  result.rowCount > result.rows.length
                    ? `返回 ${result.rows.length} 行（共 ${result.rowCount} 行，仅展示前 ${result.rows.length} 行） · ${result.ms}ms`
                    : `返回 ${result.rowCount} 行 · ${result.ms}ms`,
                ),
                result.rows.length > 0
                  ? h(QaButton, { size: 'sm', onClick: () => downloadQueryResult('csv') }, '导出 CSV')
                  : null,
                result.rows.length > 0
                  ? h(QaButton, { size: 'sm', onClick: () => downloadQueryResult('json') }, '导出 JSON')
                  : null,
              ),
            ),
            result.rows.length === 0
              ? h(Empty, { text: '查询没有返回数据' })
              : h(
                  'table',
                  { className: 'qa-table' },
                  h('thead', null, h('tr', null, columns.map((column) => h('th', { key: column }, column)))),
                  h('tbody', null, result.rows.map((row, index) => h('tr', { key: index }, columns.map((column) => h('td', { key: column, className: 'qa-mono' }, renderDbValue(row[column])))))),
                ),
          )
        : h(
            'div',
            { className: 'qa-panel', style: { padding: '18px' } },
            h(Empty, { text: '尚未执行查询', hint: '可点击左侧数据表的「查前20」或直接输入只读 SQL 后按 Cmd/Ctrl+Enter 运行。' }),
          ),
        ),
      ),
      saveOpen
        ? h(
            QaModal,
            {
              title: '另存为公共 SQL',
              description: '保存到「公共 SQL」，后续可绑定连接并一键复用。',
              onClose: () => setSaveOpen(false),
              footer: h(
                React.Fragment,
                null,
                h(QaButton, { onClick: () => setSaveOpen(false) }, '取消'),
                h(
                  QaButton,
                  { variant: 'primary', disabled: saving || saveName.trim() === '', onClick: () => { void saveSnippet() } },
                  saving ? '保存中…' : '保存',
                ),
              ),
            },
            h(
              'div',
              { className: 'qa-form' },
              h(Field, { label: '名称' }, h('input', {
                className: 'qa-input',
                value: saveName,
                placeholder: '例如：近 7 天订单数',
                onChange: (event: React.ChangeEvent<HTMLInputElement>) => setSaveName(event.target.value),
              })),
              h(Field, { label: '说明（可选）' }, h('input', {
                className: 'qa-input',
                value: saveDescription,
                placeholder: '这个查询用来验证什么？',
                onChange: (event: React.ChangeEvent<HTMLInputElement>) => setSaveDescription(event.target.value),
              })),
              h('div', { className: 'qa-hint' }, `将保存到当前连接：${selectedId || '未选择'}`),
            ),
          )
        : null,
    )
  }

  return {
    DbConnectionsPage,
    DbSchemaPage,
    DbQueryPage,
    DbSharedSqlPage,
  }
}
