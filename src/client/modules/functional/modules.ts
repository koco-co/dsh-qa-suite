/**
 * 功能模块、业务规则与功能用例视图。
 */
import type React from 'react'
import type { ClientKit } from '../../kit.js'
import { STATUS_LABEL } from '../../workbench-config.js'
import type { CaseItem, FunctionModuleItem, BusinessRuleItem } from './types.js'

export function createModulesSection(kit: ClientKit) {
  const {
    React,
    h,
    useState,
    call,
    useLoad,
    nowText,
    Badge,
    QaButton,
    QaSelect,
    ErrorBanner,
    Empty,
    Field,
    StatCard,
  } = kit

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



  return { ReviewBadge, FunctionModulesPage, BusinessRulesPage, FunctionalCasesPage }
}
