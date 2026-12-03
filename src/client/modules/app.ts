/**
 * dsh-qa-suite APP 自动化模块（设备管理、脚本、业务流程、套件、回归、报告、覆盖率与快速开始）。
 */
import type React from 'react'
import type { ClientKit } from '../kit.js'

interface SuiteItem {
  id: string
  name: string
  description: string
  kind?: string
  caseIds: string[]
  webScriptIds: string[]
  appScriptIds: string[]
  envId: string | null
  updatedAt?: string
  meta: { createdAt: string; updatedAt: string }
}

export function createAppModule(kit: ClientKit) {
  const {
    h,
    useState,
    useEffect,
    useCallback,
    call,
    useLoad,
    usePageAction,
    requestPageAction,
    navigateWorkbench,
    startTestModeAiTask,
    qaConfirm,
    nowText,
    formatMs,
    Badge,
    QaButton,
    QaSelect,
    QaModal,
    QaInfoTip,
    QaNavButton,
    QuickStartGrid,
    PageHead,
    ErrorBanner,
    Drawer,
    DrawerSection,
    Empty,
    Field,
    StatCard,
    RunCancelButton,
  } = kit

  /* ---------------- v1.7：APP 自动化（设备登记 + 脚本资产） ---------------- */

  interface DeviceItem {
    id: string
    name: string
    platform: string
    serial: string
    status: string
    source: string
    note: string
    meta: { updatedAt: string }
  }

  interface AppScriptItem {
    id: string
    name: string
    platform: string
    description: string
    source: string
    lastRunId: string | null
    meta: { updatedAt: string }
  }

  const DEVICE_STATUS_LABEL: Record<string, string> = { online: '在线', offline: '离线', busy: '占用', unauthorized: '未授权' }

  interface DetectedDevice {
    serial: string
    state: string
    model: string
    os: string
    resolution: string
    activeTask: string
  }

  const DEVICE_STATE_CLASS: Record<string, string> = {
    online: 'qa-badge-confirmed',
    busy: 'qa-badge-running',
    unauthorized: 'qa-badge-draft',
    offline: 'qa-badge-deprecated',
  }

  function DevicesPage(): JSX.Element {
    const list = useLoad<{ items: DeviceItem[] }>(() => call('/qa/api/devices'), [])
    const [name, setName] = useState('')
    const [platform, setPlatform] = useState('android')
    const [serial, setSerial] = useState('')
    const [note, setNote] = useState('')
    const [showForm, setShowForm] = useState(false)
    const [detect, setDetect] = useState<{ adb: { available: boolean; path: string | null }; devices: DetectedDevice[]; hint: string | null; error: string | null } | null>(null)
    const [busy, setBusy] = useState(false)
    const [error, setError] = useState<string | null>(null)
    const items = list.data?.items ?? []
    const available = items.filter((item) => item.status === 'online').length
    const occupied = items.filter((item) => item.status === 'busy').length
    const pending = items.filter((item) => item.status === 'unauthorized').length
    const detected = detect?.devices ?? []

    const submit = async (event: React.FormEvent): Promise<void> => {
      event.preventDefault()
      setBusy(true)
      setError(null)
      try {
        await call('/qa/api/devices', { method: 'POST', body: JSON.stringify({ name, platform, serial, note }) })
        setName('')
        setSerial('')
        setNote('')
        setShowForm(false)
        list.reload()
      } catch (cause) {
        setError(cause instanceof Error ? cause.message : String(cause))
      } finally {
        setBusy(false)
      }
    }

    const runDetect = async (): Promise<void> => {
      setBusy(true)
      setError(null)
      try {
        setDetect((await call('/qa/api/devices/detect')) as typeof detect)
      } catch (cause) {
        setError(cause instanceof Error ? cause.message : String(cause))
      } finally {
        setBusy(false)
      }
    }

    const patchStatus = async (id: string, status: string): Promise<void> => {
      setBusy(true)
      try {
        await call('/qa/api/devices/' + id, { method: 'PATCH', body: JSON.stringify({ status }) })
        list.reload()
      } catch (cause) {
        setError(cause instanceof Error ? cause.message : String(cause))
      } finally {
        setBusy(false)
      }
    }

    const adopt = (device: DetectedDevice): void => {
      setName(device.model || device.serial)
      setPlatform('android')
      setSerial(device.serial)
      setNote(device.os ? device.os + (device.resolution ? ' · ' + device.resolution : '') : '')
      setShowForm(true)
    }

    return h(
      'div',
      { className: 'qa-stack' },
      h(ErrorBanner, { error: error ?? list.error }),
      h(
        'div',
        { className: 'qa-row', style: { alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 8 } },
        h('div', { className: 'qa-hint' }, '当前支持安卓设备登记与 adb 环境探测；真机投屏与自动执行处于实验阶段。'),
        h(
          'div',
          { className: 'qa-row', style: { gap: 8 } },
          h(QaButton, { onClick: runDetect, disabled: busy }, busy ? '检查中…' : '检查执行环境'),
          h(QaButton, { onClick: () => list.reload() }, '刷新设备'),
          h(QaButton, { variant: 'primary', onClick: () => setShowForm(true) }, '登记设备'),
        ),
      ),
      h(
        'div',
        { className: 'qa-kpis' },
        h(StatCard, { label: '可用设备', value: available, hint: '状态为在线的已登记设备' }),
        h(StatCard, { label: '占用中', value: occupied, hint: '正在被任务占用' }),
        h(StatCard, { label: '待授权', value: pending, hint: 'adb 检测到但未授权调试' }),
      ),
      detect
        ? h(
            'div',
            { className: 'qa-panel' },
            h('div', { className: 'qa-panel-head' },
              h('h3', null, '执行环境检查'),
              h('span', { className: 'qa-hint' }, detect.adb.available ? 'adb：' + (detect.adb.path ?? '已找到') : '未找到 adb'),
            ),
            h('p', { className: 'qa-hint', style: { padding: '0 16px' } }, detect.adb.available
              ? (detected.length === 0 ? '已找到 adb，但没有已连接且授权调试的设备。连接设备并开启 USB 调试后可再次检查。' : '检测到 ' + detected.length + ' 台设备；点「登记为资产」可把设备写入工作台。')
              : (detect.hint ?? '未检测到本机 adb，请先安装 Android SDK platform-tools。')),
            detect.error ? h('p', { className: 'qa-error', style: { padding: '0 16px' } }, detect.error) : null,
            detected.length === 0
              ? null
              : h('div', { className: 'qa-grid', style: { padding: '12px 16px' } }, detected.map((device) => h('div', { key: device.serial, className: 'qa-card qa-stack' },
                  h('div', { className: 'qa-row', style: { justifyContent: 'space-between' } },
                    h('strong', null, device.model || device.serial),
                    h('span', { className: 'qa-badge ' + (DEVICE_STATE_CLASS[device.state] ?? 'qa-badge-draft') }, device.state),
                  ),
                  h('div', { className: 'qa-kv' }, h('span', null, '序列号'), h('code', { className: 'qa-mono' }, device.serial)),
                  h('div', { className: 'qa-kv' }, h('span', null, '系统'), h('span', null, device.os || '—')),
                  h('div', { className: 'qa-kv' }, h('span', null, '分辨率'), h('span', null, device.resolution || '—')),
                  h('div', { className: 'qa-kv' }, h('span', null, '前台应用'), h('span', { className: 'qa-ellipsis', title: device.activeTask }, device.activeTask || '—')),
                  h('div', { className: 'qa-row' }, h(QaButton, { size: 'sm', onClick: () => adopt(device) }, '登记为资产')),
                ))),
          )
        : null,
      h(
        'div',
        { className: 'qa-panel' },
        h('div', { className: 'qa-panel-head' }, h('h3', null, '已登记设备'), h('span', { className: 'qa-hint' }, items.length + ' 台')),
        list.loading
          ? h(Empty, { text: '加载中…' })
          : items.length === 0
            ? h(Empty, { text: '还没有登记设备。点「检查执行环境」检测 adb，或手动「登记设备」。' })
            : h('div', { className: 'qa-grid', style: { padding: '12px 16px' } }, items.map((item) => h('div', { key: item.id, className: 'qa-card qa-stack' },
                h('div', { className: 'qa-row', style: { justifyContent: 'space-between' } },
                  h('strong', null, item.name),
                  h('span', { className: 'qa-badge ' + (DEVICE_STATE_CLASS[item.status] ?? 'qa-badge-draft') }, DEVICE_STATUS_LABEL[item.status] ?? item.status),
                ),
                h('div', { className: 'qa-kv' }, h('span', null, '编号'), h('span', { className: 'qa-mono' }, item.id)),
                h('div', { className: 'qa-kv' }, h('span', null, '平台'), h('span', null, item.platform === 'ios' ? 'iOS' : 'Android')),
                h('div', { className: 'qa-kv' }, h('span', null, '序列号'), h('code', { className: 'qa-mono' }, item.serial || '—')),
                h('div', { className: 'qa-kv' }, h('span', null, '来源'), h('span', null, item.source === 'adb' ? 'adb 探测' : '手动登记')),
                item.note ? h('div', { className: 'qa-hint' }, item.note) : null,
                h('div', { className: 'qa-row', style: { justifyContent: 'space-between' } },
                  h(QaSelect, { className: 'qa-select', value: item.status, 'aria-label': '设置 ' + item.id + ' 状态', onChange: (event: React.ChangeEvent<HTMLSelectElement>) => patchStatus(item.id, event.target.value) },
                    Object.keys(DEVICE_STATUS_LABEL).map((status) => h('option', { key: status, value: status }, DEVICE_STATUS_LABEL[status])),
                  ),
                  h(QaButton, { size: 'sm', disabled: true, title: '真机投屏与操作工作台处于实验阶段' }, '在工作台使用'),
                ),
                h('div', { className: 'qa-row', style: { justifyContent: 'space-between' } },
                  h('span', { className: 'qa-hint' }, '更新 ' + nowText(item.meta.updatedAt)),
                  h(QaButton, { size: 'sm', variant: 'danger', onClick: async () => { await call('/qa/api/devices/' + item.id, { method: 'DELETE' }); list.reload() } }, '删除'),
                ),
              ))),
      ),
      showForm
        ? h(QaModal, {
            title: '登记设备',
            description: '登记设备后可统一管理状态；真机投屏与自动执行目前处于实验阶段。',
            onClose: () => setShowForm(false),
            footer: h('div', { className: 'qa-row', style: { justifyContent: 'flex-end' } },
              h(QaButton, { onClick: () => setShowForm(false) }, '取消'),
              h(QaButton, { variant: 'primary', disabled: busy, onClick: () => { const form = document.getElementById('qa-device-form'); if (form instanceof HTMLFormElement) form.requestSubmit() } }, busy ? '保存中…' : '登记设备'),
            ),
          },
          h('form', { id: 'qa-device-form', className: 'qa-form', onSubmit: submit },
            h('label', null, '设备名称', h('input', { value: name, onChange: (event: React.ChangeEvent<HTMLInputElement>) => setName(event.target.value), placeholder: '例如：Pixel 7 模拟器', required: true })),
            h('label', null, '平台', h(QaSelect, { value: platform, onChange: (event: React.ChangeEvent<HTMLSelectElement>) => setPlatform(event.target.value) }, h('option', { value: 'android' }, 'Android'), h('option', { value: 'ios' }, 'iOS'))),
            h('label', null, '序列号/地址', h('input', { value: serial, onChange: (event: React.ChangeEvent<HTMLInputElement>) => setSerial(event.target.value), placeholder: '可选，例如 emulator-5554' })),
            h('label', null, '备注', h('input', { value: note, onChange: (event: React.ChangeEvent<HTMLInputElement>) => setNote(event.target.value), placeholder: '可选' })),
          ),
        )
        : null,
    )
  }
  function AppScriptsPage(): JSX.Element {
    const list = useLoad<{ items: AppScriptItem[] }>(() => call('/qa/api/appscripts'), [])
    const [formOpen, setFormOpen] = useState(false)
    const [editing, setEditing] = useState<string | null>(null)
    const [viewing, setViewing] = useState<AppScriptItem | null>(null)
    const [name, setName] = useState('')
    const [platform, setPlatform] = useState('android')
    const [description, setDescription] = useState('')
    const [source, setSource] = useState('')
    const [busy, setBusy] = useState(false)
    const [error, setError] = useState<string | null>(null)
    const items = list.data?.items ?? []

    const reset = (): void => {
      setEditing(null)
      setName('')
      setPlatform('android')
      setDescription('')
      setSource('')
    }

    const openCreate = (): void => {
      reset()
      setError(null)
      setFormOpen(true)
    }

    const startEdit = (item: AppScriptItem): void => {
      setEditing(item.id)
      setName(item.name)
      setPlatform(item.platform)
      setDescription(item.description)
      setSource(item.source)
      setError(null)
      setFormOpen(true)
    }

    const save = async (event: React.FormEvent): Promise<void> => {
      event.preventDefault()
      setBusy(true)
      setError(null)
      try {
        if (editing) {
          await call(`/qa/api/appscripts/${editing}`, { method: 'PATCH', body: JSON.stringify({ name, platform, description, source }) })
        } else {
          await call('/qa/api/appscripts', { method: 'POST', body: JSON.stringify({ name, platform, description, source }) })
        }
        reset()
        setFormOpen(false)
        list.reload()
      } catch (cause) {
        setError(cause instanceof Error ? cause.message : String(cause))
      } finally {
        setBusy(false)
      }
    }

    const remove = async (item: AppScriptItem): Promise<void> => {
      if (!(await qaConfirm(`删除 APP 脚本「${item.name}」？`, { title: '删除 APP 脚本' }))) return
      try {
        await call(`/qa/api/appscripts/${item.id}`, { method: 'DELETE' })
        list.reload()
      } catch (cause) {
        setError(cause instanceof Error ? cause.message : String(cause))
      }
    }

    return h(
      'div',
      { className: 'qa-stack' },
      h(ErrorBanner, { error: list.error ?? error }),
      h(
        'div',
        { className: 'qa-row', style: { justifyContent: 'space-between' } },
        h('p', { className: 'qa-hint' }, '支持登记与编辑移动端脚本资产；真机自动执行目前处于实验阶段。'),
        h(
          'div',
          { className: 'qa-table-actions' },
          h(QaButton, { onClick: () => list.reload() }, '刷新'),
          h(QaButton, { variant: 'primary', onClick: openCreate }, '新建脚本'),
        ),
      ),
      h(
        'div',
        { className: 'qa-panel' },
        h('div', { className: 'qa-panel-head' }, h('h3', null, '自动化用例'), h('span', { className: 'qa-hint' }, `${items.length} 个脚本`)),
        items.length === 0
          ? h(Empty, {
              text: '还没有 APP 自动化用例',
              hint: '把 Appium / WebdriverIO 脚本登记为资产，后续真机执行接入后可直接复用。',
              action: h(QaButton, { variant: 'primary', onClick: openCreate }, '新建脚本'),
            })
          : h(
              'table',
              { className: 'qa-table' },
              h('thead', null, h('tr', null, h('th', null, '编号'), h('th', null, '名称'), h('th', null, '平台'), h('th', null, '说明'), h('th', null, '字符数'), h('th', null, '更新时间'), h('th', null, '操作'))),
              h(
                'tbody',
                null,
                items.map((item) =>
                  h(
                    'tr',
                    { key: item.id },
                    h('td', { className: 'qa-mono' }, item.id),
                    h('td', { className: 'qa-ellipsis', title: item.name }, item.name),
                    h('td', null, h('span', { className: 'qa-badge qa-badge-draft' }, item.platform === 'ios' ? 'iOS' : 'Android')),
                    h('td', { className: 'qa-hint' }, item.description || '—'),
                    h('td', { className: 'qa-mono' }, String(item.source.length)),
                    h('td', { className: 'qa-hint' }, nowText(item.meta.updatedAt)),
                    h(
                      'td',
                      null,
                      h(
                        'div',
                        { className: 'qa-table-actions' },
                        h('button', { type: 'button', className: 'qa-btn qa-btn-sm', onClick: () => setViewing(item) }, '查看脚本'),
                        h('button', { type: 'button', className: 'qa-btn qa-btn-sm', onClick: () => startEdit(item) }, '编辑'),
                        h('button', { type: 'button', className: 'qa-btn qa-btn-sm', title: '真机自动执行处于实验阶段', disabled: true }, '执行（实验性）'),
                        h('button', { type: 'button', className: 'qa-btn qa-btn-sm qa-btn-danger', onClick: () => { void remove(item) } }, '删除'),
                      ),
                    ),
                  ),
                ),
              ),
            ),
      ),
      formOpen
        ? h(
            QaModal,
            {
              title: editing ? `编辑 ${editing}` : '新建 APP 自动化用例',
              description: '用于沉淀和管理移动端脚本资产；真机自动执行处于实验阶段。',
              onClose: () => setFormOpen(false),
            },
            h(
              'form',
              { className: 'qa-form', onSubmit: (event: React.FormEvent) => { void save(event) } },
              h('label', null, '名称', h('input', { value: name, onChange: (event: React.ChangeEvent<HTMLInputElement>) => setName(event.target.value), placeholder: '例如 登录流程冒烟', required: true })),
              h('label', null, '平台', h(QaSelect, { value: platform, onChange: (event: React.ChangeEvent<HTMLSelectElement>) => setPlatform(event.target.value) }, h('option', { value: 'android' }, 'Android'), h('option', { value: 'ios' }, 'iOS'))),
              h('label', null, '说明（可选）', h('input', { value: description, onChange: (event: React.ChangeEvent<HTMLInputElement>) => setDescription(event.target.value), placeholder: '这个脚本覆盖什么场景' })),
              h('label', null, '脚本内容（Appium / WebdriverIO，TS/JS）', h('textarea', { value: source, rows: 10, onChange: (event: React.ChangeEvent<HTMLTextAreaElement>) => setSource(event.target.value), placeholder: '// 例如：await driver.$("~login").click()' })),
              h(
                'div',
                { className: 'qa-form-actions' },
                h('button', { type: 'button', className: 'qa-btn', onClick: () => setFormOpen(false) }, '取消'),
                h('button', { type: 'submit', className: 'qa-btn qa-btn-primary', disabled: busy }, busy ? '保存中…' : editing ? '保存修改' : '创建脚本'),
              ),
            ),
          )
        : null,
      viewing
        ? h(
            Drawer,
            { title: `${viewing.id} · ${viewing.name}`, subtitle: `${viewing.platform === 'ios' ? 'iOS' : 'Android'} · ${viewing.source.length} 字符`, wide: true, onClose: () => setViewing(null) },
            h(DrawerSection, { title: '脚本内容' }, h('pre', { className: 'qa-mono', style: { whiteSpace: 'pre-wrap', wordBreak: 'break-all', background: 'var(--dsw-alias-bg-layer-1,#fafafa)', border: '0.5px solid var(--dsw-alias-border-l2,#dedede)', borderRadius: 12, padding: 12, maxHeight: 520, overflow: 'auto', margin: 0 } }, viewing.source || '（空脚本）')),
            h('div', { className: 'qa-row' }, h(QaButton, { onClick: () => { void navigator.clipboard?.writeText(viewing.source) } }, '复制脚本'), h(QaButton, { variant: 'primary', onClick: () => { startEdit(viewing); setViewing(null) } }, '编辑')),
          )
        : null,
    )
  }

  /** APP 公共流程（v1.14）：可复用的步骤片段资产；真机执行链路仍属 v2。 */
  interface AppFlowItem {
    id: string
    name: string
    description: string
    content: string
    meta: { updatedAt: string }
  }

  function AppFlowsPage(): JSX.Element {
    const list = useLoad<{ items: AppFlowItem[] }>(() => call('/qa/api/appflows'), [])
    const [formOpen, setFormOpen] = useState(false)
    const [editing, setEditing] = useState<string | null>(null)
    const [viewing, setViewing] = useState<AppFlowItem | null>(null)
    const [name, setName] = useState('')
    const [description, setDescription] = useState('')
    const [content, setContent] = useState('')
    const [busy, setBusy] = useState(false)
    const [error, setError] = useState<string | null>(null)
    const items = list.data?.items ?? []
    const totalChars = items.reduce((sum, item) => sum + item.content.length, 0)

    const reset = (): void => {
      setEditing(null)
      setName('')
      setDescription('')
      setContent('')
    }

    const openCreate = (): void => {
      reset()
      setError(null)
      setFormOpen(true)
    }

    const startEdit = (item: AppFlowItem): void => {
      setEditing(item.id)
      setName(item.name)
      setDescription(item.description)
      setContent(item.content)
      setError(null)
      setFormOpen(true)
    }

    const save = async (event: React.FormEvent): Promise<void> => {
      event.preventDefault()
      setBusy(true)
      setError(null)
      try {
        const body = JSON.stringify({ name, description, content })
        if (editing) await call('/qa/api/appflows/' + editing, { method: 'PATCH', body })
        else await call('/qa/api/appflows', { method: 'POST', body })
        reset()
        setFormOpen(false)
        list.reload()
      } catch (cause) {
        setError(cause instanceof Error ? cause.message : String(cause))
      } finally {
        setBusy(false)
      }
    }

    const remove = async (item: AppFlowItem): Promise<void> => {
      if (!(await qaConfirm(`删除 APP 公共流程「${item.name}」？`, { title: '删除公共流程' }))) return
      try {
        await call('/qa/api/appflows/' + item.id, { method: 'DELETE' })
        list.reload()
      } catch (cause) {
        setError(cause instanceof Error ? cause.message : String(cause))
      }
    }

    return h(
      'div',
      { className: 'qa-stack' },
      h(ErrorBanner, { error: list.error ?? error }),
      h(PageHead, {
        title: '公共流程',
        subtitle: '沉淀可复用的 APP 步骤片段，供串行套件引用；真机执行接入 Appium 后可直接复用。',
        actions: h(
          'div',
          { className: 'qa-table-actions' },
          h(QaButton, { onClick: () => list.reload() }, '刷新'),
          h(QaButton, { variant: 'primary', onClick: openCreate }, '新建公共流程'),
        ),
      }),
      h(
        'div',
        { className: 'qa-kpis' },
        h(StatCard, { label: '公共流程', value: String(items.length), hint: '可复用的步骤片段' }),
        h(StatCard, { label: '内容字符', value: String(totalChars), hint: '全部流程的步骤说明字符数' }),
      ),
      h(
        'div',
        { className: 'qa-panel' },
        h('div', { className: 'qa-panel-head' }, h('h3', null, '公共流程'), h('span', { className: 'qa-hint' }, `${items.length} 个流程`)),
        list.loading
          ? h(Empty, { text: '加载中…' })
          : items.length === 0
            ? h(Empty, {
                text: '还没有 APP 公共流程',
                hint: '把登录、加购、下单等可复用的步骤片段登记为公共流程。',
                action: h(QaButton, { variant: 'primary', onClick: openCreate }, '新建公共流程'),
              })
            : h(
                'table',
                { className: 'qa-table' },
                h('thead', null, h('tr', null, h('th', null, '编号'), h('th', null, '名称'), h('th', null, '说明'), h('th', null, '字符数'), h('th', null, '更新时间'), h('th', null, '操作'))),
                h(
                  'tbody',
                  null,
                  items.map((item) =>
                    h(
                      'tr',
                      { key: item.id },
                      h('td', { className: 'qa-mono' }, item.id),
                      h('td', { className: 'qa-ellipsis', title: item.name }, item.name),
                      h('td', { className: 'qa-hint' }, item.description || '—'),
                      h('td', { className: 'qa-mono' }, String(item.content.length)),
                      h('td', { className: 'qa-hint' }, nowText(item.meta.updatedAt)),
                      h(
                        'td',
                        null,
                        h(
                          'div',
                          { className: 'qa-table-actions' },
                          h(QaButton, { size: 'sm', onClick: () => setViewing(item) }, '查看'),
                          h(QaButton, { size: 'sm', onClick: () => startEdit(item) }, '编辑'),
                          h(QaButton, { size: 'sm', variant: 'danger', onClick: () => { void remove(item) } }, '删除'),
                        ),
                      ),
                    ),
                  ),
                ),
              ),
      ),
      formOpen
        ? h(
            QaModal,
            {
              title: editing ? `编辑 ${editing}` : '新建 APP 公共流程',
              description: '用于沉淀可复用的移动端步骤片段；真机执行目前处于实验阶段。',
              onClose: () => setFormOpen(false),
            },
            h(
              'form',
              { id: 'qa-appflow-form', className: 'qa-form', onSubmit: (event: React.FormEvent) => { void save(event) } },
              h('label', null, '名称', h('input', { value: name, onChange: (event: React.ChangeEvent<HTMLInputElement>) => setName(event.target.value), placeholder: '例如：登录并进入首页', required: true })),
              h('label', null, '说明（可选）', h('input', { value: description, onChange: (event: React.ChangeEvent<HTMLInputElement>) => setDescription(event.target.value), placeholder: '这个流程覆盖什么操作' })),
              h('label', null, '步骤内容', h('textarea', { value: content, rows: 10, onChange: (event: React.ChangeEvent<HTMLTextAreaElement>) => setContent(event.target.value), placeholder: '1. 打开 App\n2. 输入账号密码\n3. 点击登录\n4. 断言进入首页' })),
              h(
                'div',
                { className: 'qa-form-actions' },
                h(QaButton, { onClick: () => setFormOpen(false) }, '取消'),
                h(QaButton, { variant: 'primary', disabled: busy, onClick: () => { const form = document.getElementById('qa-appflow-form'); if (form instanceof HTMLFormElement) form.requestSubmit() } }, busy ? '保存中…' : editing ? '保存修改' : '创建流程'),
              ),
            ),
          )
        : null,
      viewing
        ? h(
            Drawer,
            { title: `${viewing.id} · ${viewing.name}`, subtitle: viewing.description || '公共流程步骤片段', wide: true, onClose: () => setViewing(null) },
            h(DrawerSection, { title: '步骤内容' }, h('pre', { className: 'qa-mono', style: { whiteSpace: 'pre-wrap', wordBreak: 'break-all', background: 'var(--dsw-alias-bg-layer-1,#fafafa)', border: '0.5px solid var(--dsw-alias-border-l2,#dedede)', borderRadius: 12, padding: 12, maxHeight: 520, overflow: 'auto', margin: 0 } }, viewing.content || '（空流程）')),
            h('div', { className: 'qa-row' }, h(QaButton, { onClick: () => { void navigator.clipboard?.writeText(viewing.content) } }, '复制内容'), h(QaButton, { variant: 'primary', onClick: () => { startEdit(viewing); setViewing(null) } }, '编辑')),
          )
        : null,
    )
  }

  /** APP 串行套件（v1.14）：编排多个 APP 脚本资产；执行依赖 Appium（v2 禁用并说明）。 */
  function AppSuitesPage(): JSX.Element {
    const suites = useLoad<{ items: SuiteItem[] }>(() => call('/qa/api/suites?kind=app'), [])
    const scripts = useLoad<{ items: AppScriptItem[] }>(() => call('/qa/api/appscripts'), [])
    const [formOpen, setFormOpen] = useState(false)
    const [editing, setEditing] = useState<string | null>(null)
    const [viewing, setViewing] = useState<SuiteItem | null>(null)
    const [name, setName] = useState('')
    const [description, setDescription] = useState('')
    const [selected, setSelected] = useState<string[]>([])
    const [busy, setBusy] = useState(false)
    const [error, setError] = useState<string | null>(null)
    const items = suites.data?.items ?? []
    const scriptItems = scripts.data?.items ?? []
    const referenced = new Set<string>()
    for (const suite of items) for (const scriptId of suite.appScriptIds) referenced.add(scriptId)

    const reset = (): void => {
      setEditing(null)
      setName('')
      setDescription('')
      setSelected([])
    }

    const openCreate = (): void => {
      reset()
      setError(null)
      setFormOpen(true)
    }

    const startEdit = (item: SuiteItem): void => {
      setEditing(item.id)
      setName(item.name)
      setDescription(item.description)
      setSelected([...item.appScriptIds])
      setError(null)
      setFormOpen(true)
    }

    const toggle = (scriptId: string): void => {
      setSelected((current) => (current.includes(scriptId) ? current.filter((id) => id !== scriptId) : [...current, scriptId]))
    }

    const save = async (event: React.FormEvent): Promise<void> => {
      event.preventDefault()
      setBusy(true)
      setError(null)
      try {
        const body = JSON.stringify({ name, description, kind: 'app', appScriptIds: selected })
        if (editing) await call('/qa/api/suites/' + editing, { method: 'PATCH', body })
        else await call('/qa/api/suites', { method: 'POST', body })
        reset()
        setFormOpen(false)
        suites.reload()
      } catch (cause) {
        setError(cause instanceof Error ? cause.message : String(cause))
      } finally {
        setBusy(false)
      }
    }

    return h(
      'div',
      { className: 'qa-stack' },
      h(ErrorBanner, { error: suites.error ?? error }),
      h(PageHead, {
        title: '串行套件',
        subtitle: '按顺序编排 APP 脚本资产；真机执行依赖 Appium 与设备，当前只做资产编排。',
        actions: h(
          'div',
          { className: 'qa-table-actions' },
          h(QaButton, { onClick: () => suites.reload() }, '刷新'),
          h(QaButton, { variant: 'primary', onClick: openCreate }, '新建套件'),
        ),
      }),
      h(
        'div',
        { className: 'qa-kpis' },
        h(StatCard, { label: '串行套件', value: String(items.length), hint: 'APP 脚本编排批次' }),
        h(StatCard, { label: '脚本引用', value: String(items.reduce((sum, item) => sum + item.appScriptIds.length, 0)), hint: '套件内脚本引用总数' }),
        h(StatCard, { label: '已纳入脚本', value: String(referenced.size), hint: '至少被一个套件引用的脚本数' }),
      ),
      h(
        'div',
        { className: 'qa-panel' },
        h('div', { className: 'qa-panel-head' }, h('h3', null, '套件'), h('span', { className: 'qa-hint' }, `${items.length} 个套件 · 执行需 Appium（v2）`)),
        suites.loading
          ? h(Empty, { text: '加载中…' })
          : items.length === 0
            ? h(Empty, {
                text: '还没有 APP 串行套件',
                hint: '把多个 APP 自动化用例编排成一个串行批次。',
                action: h(QaButton, { variant: 'primary', onClick: openCreate }, '新建套件'),
              })
            : h(
                'table',
                { className: 'qa-table' },
                h('thead', null, h('tr', null, h('th', null, '编号'), h('th', null, '名称'), h('th', null, '脚本数'), h('th', null, '脚本'), h('th', null, '更新时间'), h('th', null, '操作'))),
                h(
                  'tbody',
                  null,
                  items.map((item) =>
                    h(
                      'tr',
                      { key: item.id },
                      h('td', { className: 'qa-mono' }, item.id),
                      h('td', { className: 'qa-ellipsis', title: item.name }, item.name),
                      h('td', { className: 'qa-mono' }, String(item.appScriptIds.length)),
                      h('td', { className: 'qa-hint qa-ellipsis' }, item.appScriptIds.join('、') || '—'),
                      h('td', { className: 'qa-hint' }, nowText(item.updatedAt)),
                      h(
                        'td',
                        null,
                        h(
                          'div',
                          { className: 'qa-table-actions' },
                          h(QaButton, { size: 'sm', onClick: () => setViewing(item) }, '查看'),
                          h(QaButton, { size: 'sm', onClick: () => startEdit(item) }, '编辑'),
                          h(QaButton, { size: 'sm', disabled: true, title: 'APP 串行套件自动执行处于实验阶段' }, '执行（实验性）'),
                        ),
                      ),
                    ),
                  ),
                ),
              ),
      ),
      formOpen
        ? h(
            QaModal,
            {
              title: editing ? `编辑 ${editing}` : '新建 APP 串行套件',
              description: '选择要串行执行的脚本；执行能力在 v2 接入 Appium 后开放。',
              onClose: () => setFormOpen(false),
            },
            h(
              'form',
              { id: 'qa-appsuite-form', className: 'qa-form', onSubmit: (event: React.FormEvent) => { void save(event) } },
              h('label', null, '名称', h('input', { value: name, onChange: (event: React.ChangeEvent<HTMLInputElement>) => setName(event.target.value), placeholder: '例如：登录到下单单据回归', required: true })),
              h('label', null, '说明（可选）', h('input', { value: description, onChange: (event: React.ChangeEvent<HTMLInputElement>) => setDescription(event.target.value), placeholder: '这个套件覆盖什么回归场景' })),
              h(
                'div',
                { className: 'qa-stack' },
                h('span', { className: 'qa-hint' }, `选择脚本（已选 ${selected.length} 个）`),
                scriptItems.length === 0
                  ? h('p', { className: 'qa-hint' }, '还没有 APP 脚本，先到「自动化用例」登记。')
                  : scriptItems.map((script) =>
                      h(
                        'label',
                        { key: script.id, className: 'qa-row', style: { gap: 8 } },
                        h('input', { type: 'checkbox', checked: selected.includes(script.id), onChange: () => toggle(script.id) }),
                        h('span', null, `${script.id} · ${script.name}`),
                      ),
                    ),
              ),
              h(
                'div',
                { className: 'qa-form-actions' },
                h(QaButton, { onClick: () => setFormOpen(false) }, '取消'),
                h(QaButton, { variant: 'primary', disabled: busy, onClick: () => { const form = document.getElementById('qa-appsuite-form'); if (form instanceof HTMLFormElement) form.requestSubmit() } }, busy ? '保存中…' : editing ? '保存修改' : '创建套件'),
              ),
            ),
          )
        : null,
      viewing
        ? h(
            Drawer,
            { title: `${viewing.id} · ${viewing.name}`, subtitle: `${viewing.appScriptIds.length} 个脚本 · 执行依赖 Appium（v2）`, onClose: () => setViewing(null) },
            h(DrawerSection, { title: '脚本顺序' },
              viewing.appScriptIds.length === 0
                ? h('p', { className: 'qa-hint' }, '这个套件还没有脚本。')
                : h('div', { className: 'qa-stack' }, viewing.appScriptIds.map((scriptId, index) => {
                    const script = scriptItems.find((item) => item.id === scriptId)
                    return h('div', { key: scriptId, className: 'qa-kv' }, h('span', null, `${index + 1}. ${scriptId}`), h('span', { className: 'qa-hint' }, script ? script.name : '脚本已删除'))
                  })),
            ),
            h('p', { className: 'qa-hint' }, '真机串行执行需要 Appium 与在线设备，当前版本只保存编排；执行入口在执行能力接入后开放。'),
            h('div', { className: 'qa-row' }, h(QaNavButton, { moduleId: 'app', pageId: 'regressions' }, '查看回归批次'), h(QaButton, { variant: 'primary', onClick: () => { startEdit(viewing); setViewing(null) } }, '编辑')),
          )
        : null,
    )
  }

  /** APP 批量回归（v1.14）：从串行套件与设备派生只读回归批次，不伪造执行结果。 */
  function AppRegressionsPage(): JSX.Element {
    const suites = useLoad<{ items: SuiteItem[] }>(() => call('/qa/api/suites?kind=app'), [])
    const scripts = useLoad<{ items: AppScriptItem[] }>(() => call('/qa/api/appscripts'), [])
    const devices = useLoad<{ items: DeviceItem[] }>(() => call('/qa/api/devices'), [])
    const suiteItems = suites.data?.items ?? []
    const scriptItems = scripts.data?.items ?? []
    const deviceItems = devices.data?.items ?? []
    const onlineDevices = deviceItems.filter((item) => item.status === 'online').length
    const batches = suiteItems.map((suite) => {
      const known = suite.appScriptIds.filter((scriptId) => scriptItems.some((script) => script.id === scriptId))
      return { suite, total: suite.appScriptIds.length, known: known.length, missing: suite.appScriptIds.length - known.length }
    })
    const ready = batches.filter((item) => item.total > 0 && item.missing === 0).length

    return h(
      'div',
      { className: 'qa-stack' },
      h(ErrorBanner, { error: suites.error ?? devices.error }),
      h(PageHead, {
        title: '批量回归',
        subtitle: '按 APP 串行套件汇成回归批次；执行需 Appium 与在线设备，当前给出批次与依赖状态。',
        actions: h('div', { className: 'qa-table-actions' }, h(QaButton, { onClick: () => { suites.reload(); devices.reload() } }, '刷新'), h(QaNavButton, { moduleId: 'app', pageId: 'serial-suites', variant: 'primary' }, '去编排套件')),
      }),
      h(
        'div',
        { className: 'qa-kpis' },
        h(StatCard, { label: '回归批次', value: String(batches.length), hint: '来自 APP 串行套件' }),
        h(StatCard, { label: '可编排批次', value: String(ready), hint: '脚本齐全、无缺失引用' }),
        h(StatCard, { label: '在线设备', value: String(onlineDevices), hint: '状态为在线的已登记设备' }),
      ),
      h(
        'div',
        { className: 'qa-panel' },
        h('div', { className: 'qa-panel-head' }, h('h3', null, '回归批次'), h('span', { className: 'qa-hint' }, '真机批量执行属 v2（Appium 依赖）')),
        batches.length === 0
          ? h(Empty, {
              text: '还没有可回归的 APP 批次',
              hint: '先到「串行套件」把多个 APP 脚本编排成一个批次。',
              action: h(QaNavButton, { moduleId: 'app', pageId: 'serial-suites', variant: 'primary' }, '去编排套件'),
            })
          : h(
              'table',
              { className: 'qa-table' },
              h('thead', null, h('tr', null, h('th', null, '批次'), h('th', null, '名称'), h('th', null, '脚本数'), h('th', null, '在线设备'), h('th', null, '状态'), h('th', null, '操作'))),
              h(
                'tbody',
                null,
                batches.map((item) =>
                  h(
                    'tr',
                    { key: item.suite.id },
                    h('td', { className: 'qa-mono' }, item.suite.id),
                    h('td', { className: 'qa-ellipsis', title: item.suite.name }, item.suite.name),
                    h('td', { className: 'qa-mono' }, item.missing > 0 ? `${item.total}（缺失 ${item.missing}）` : String(item.total)),
                    h('td', { className: 'qa-mono' }, String(onlineDevices)),
                    h('td', null, h('span', { className: 'qa-exp-badge', title: '真机批量回归处于实验阶段' }, '实验性')),
                    h('td', null, h('div', { className: 'qa-table-actions' }, h(QaNavButton, { size: 'sm', moduleId: 'app', pageId: 'serial-suites' }, '查看套件'))),
                  ),
                ),
              ),
            ),
      ),
      h('p', { className: 'qa-hint' }, '批量回归不生成假执行记录：真机执行接入 Appium 与在线设备后，这里会展示批次结果与通过率。'),
    )
  }

  /** APP 测试报告（v1.14）：诚实空态 + 资产就绪度；无 APP 运行数据时不伪造报告。 */
  function AppReportsPage(): JSX.Element {
    const scripts = useLoad<{ items: AppScriptItem[] }>(() => call('/qa/api/appscripts'), [])
    const suites = useLoad<{ items: SuiteItem[] }>(() => call('/qa/api/suites?kind=app'), [])
    const scriptItems = scripts.data?.items ?? []
    const suiteItems = suites.data?.items ?? []
    const covered = scriptItems.filter((script) => suiteItems.some((suite) => suite.appScriptIds.includes(script.id))).length

    return h(
      'div',
      { className: 'qa-stack' },
      h(ErrorBanner, { error: scripts.error ?? suites.error }),
      h(PageHead, {
        title: '测试报告',
        subtitle: 'APP 运行记录与报告；真机执行接入 Appium 后，每次运行都会在这里留下证据。',
        actions: h('div', { className: 'qa-table-actions' }, h(QaButton, { onClick: () => { scripts.reload(); suites.reload() } }, '刷新'), h(QaNavButton, { moduleId: 'app', pageId: 'cases', variant: 'primary' }, '去自动化用例')),
      }),
      h(
        'div',
        { className: 'qa-kpis' },
        h(StatCard, { label: 'APP 脚本', value: String(scriptItems.length), hint: '已登记脚本资产' }),
        h(StatCard, { label: '串行套件', value: String(suiteItems.length), hint: '可编排执行批次' }),
        h(StatCard, { label: '执行记录', value: '0', hint: '真机执行接入 Appium 后产生（v2）' }),
      ),
      h(
        'div',
        { className: 'qa-panel' },
        h('div', { className: 'qa-panel-head' }, h('h3', null, '运行记录'), h('span', { className: 'qa-hint' }, 'APP 尚无执行记录')),
        h(Empty, {
          text: 'APP 尚无执行记录',
          hint: '真机执行接入 Appium 后，运行记录与截图证据会出现在这里；当前不生成空报告。',
          action: h(QaNavButton, { moduleId: 'app', pageId: 'cases', variant: 'primary' }, '去自动化用例'),
        }),
      ),
      h(
        'div',
        { className: 'qa-panel' },
        h('div', { className: 'qa-panel-head' }, h('h3', null, '资产就绪度'), h('span', { className: 'qa-hint' }, `${covered}/${scriptItems.length} 个脚本已纳入套件`)),
        scriptItems.length === 0
          ? h(Empty, { text: '还没有 APP 脚本资产', hint: '先登记 Appium / WebdriverIO 脚本。', action: h(QaNavButton, { moduleId: 'app', pageId: 'cases', variant: 'primary' }, '新建脚本') })
          : h(
              'table',
              { className: 'qa-table' },
              h('thead', null, h('tr', null, h('th', null, '编号'), h('th', null, '脚本'), h('th', null, '平台'), h('th', null, '所属套件'), h('th', null, '执行状态'))),
              h('tbody', null, scriptItems.map((script) => {
                const inSuites = suiteItems.filter((suite) => suite.appScriptIds.includes(script.id)).map((suite) => suite.id)
                return h(
                  'tr',
                  { key: script.id },
                  h('td', { className: 'qa-mono' }, script.id),
                  h('td', { className: 'qa-ellipsis', title: script.name }, script.name),
                  h('td', null, script.platform === 'ios' ? 'iOS' : 'Android'),
                  h('td', { className: 'qa-hint' }, inSuites.join('、') || '—'),
                  h('td', null, h('span', { className: 'qa-exp-badge', title: '真机执行处于实验阶段' }, '实验性')),
                )
              })),
            ),
      ),
    )
  }

  /** APP 功能覆盖（v1.14）：按平台统计脚本资产覆盖，执行覆盖待 Appium 接入。 */
  function AppCoveragePage(): JSX.Element {
    const scripts = useLoad<{ items: AppScriptItem[] }>(() => call('/qa/api/appscripts'), [])
    const suites = useLoad<{ items: SuiteItem[] }>(() => call('/qa/api/suites?kind=app'), [])
    const flows = useLoad<{ items: AppFlowItem[] }>(() => call('/qa/api/appflows'), [])
    const devices = useLoad<{ items: DeviceItem[] }>(() => call('/qa/api/devices'), [])
    const scriptItems = scripts.data?.items ?? []
    const suiteItems = suites.data?.items ?? []
    const flowItems = flows.data?.items ?? []
    const onlineDevices = (devices.data?.items ?? []).filter((item) => item.status === 'online').length
    const platforms = ['android', 'ios'].map((platform) => {
      const platformScripts = scriptItems.filter((script) => script.platform === platform)
      const referenced = platformScripts.filter((script) => suiteItems.some((suite) => suite.appScriptIds.includes(script.id))).length
      const percent = platformScripts.length === 0 ? 0 : Math.round((referenced / platformScripts.length) * 100)
      return { platform, total: platformScripts.length, referenced, percent }
    })

    return h(
      'div',
      { className: 'qa-stack' },
      h(ErrorBanner, { error: scripts.error ?? suites.error }),
      h(PageHead, {
        title: '功能覆盖',
        subtitle: '按平台统计 APP 脚本资产与套件编排覆盖；真机执行覆盖待 Appium 接入后补全。',
        actions: h('div', { className: 'qa-table-actions' }, h(QaButton, { onClick: () => { scripts.reload(); suites.reload(); flows.reload() } }, '刷新'), h(QaNavButton, { moduleId: 'app', pageId: 'cases', variant: 'primary' }, '去自动化用例')),
      }),
      h(
        'div',
        { className: 'qa-kpis' },
        h(StatCard, { label: 'APP 脚本', value: String(scriptItems.length), hint: '已登记脚本资产' }),
        h(StatCard, { label: '公共流程', value: String(flowItems.length), hint: '可复用步骤片段' }),
        h(StatCard, { label: '串行套件', value: String(suiteItems.length), hint: '脚本编排批次' }),
        h(StatCard, { label: '在线设备', value: String(onlineDevices), hint: '真机执行载体' }),
      ),
      h(
        'div',
        { className: 'qa-panel' },
        h('div', { className: 'qa-panel-head' }, h('h3', null, '平台覆盖'), h('span', { className: 'qa-hint' }, '按已登记脚本统计')),
        scriptItems.length === 0
          ? h(Empty, { text: '还没有 APP 脚本资产', hint: '先登记脚本，才能统计平台覆盖。', action: h(QaNavButton, { moduleId: 'app', pageId: 'cases', variant: 'primary' }, '新建脚本') })
          : h(
              'table',
              { className: 'qa-table' },
              h('thead', null, h('tr', null, h('th', null, '平台'), h('th', null, '脚本'), h('th', null, '已纳入套件'), h('th', null, '覆盖率'), h('th', null, '说明'))),
              h('tbody', null, platforms.map((row) =>
                h(
                  'tr',
                  { key: row.platform },
                  h('td', null, row.platform === 'ios' ? 'iOS' : 'Android'),
                  h('td', { className: 'qa-mono' }, String(row.total)),
                  h('td', { className: 'qa-mono' }, String(row.referenced)),
                  h('td', null, h('span', { className: 'qa-badge ' + (row.percent >= 80 ? 'qa-badge-confirmed' : row.percent > 0 ? 'qa-badge-draft' : 'qa-badge-deprecated') }, row.percent + '%')),
                  h('td', { className: 'qa-hint' }, row.total === 0 ? '平台暂无脚本' : row.percent >= 100 ? '全部脚本已纳入套件' : '仍有脚本未纳入串行套件'),
                ),
              )),
            ),
      ),
      h('p', { className: 'qa-hint' }, '当前展示脚本资产被套件编排的比例；真机控件级覆盖统计处于实验阶段。'),
    )
  }

  /** Web 测试概览：KPI 带口径副行 + 回放趋势 + 结果分布 + 最近活动（对齐视频 L56）。 */

  function AppQuickstartPage(): JSX.Element {
    const devices = useLoad<{ items: Array<{ id: string }> }>(() => call('/qa/api/devices'), [])
    const scripts = useLoad<{ items: Array<{ id: string }> }>(() => call('/qa/api/appscripts'), [])
    const flows = useLoad<{ items: Array<{ id: string }> }>(() => call('/qa/api/appflows'), [])
    const suites = useLoad<{ items: Array<{ id: string }> }>(() => call('/qa/api/suites'), [])
    const refresh = (): void => {
      devices.reload()
      scripts.reload()
      flows.reload()
      suites.reload()
    }
    return h(
      'div',
      { className: 'qa-stack' },
      h(ErrorBanner, { error: devices.error ?? scripts.error ?? flows.error }),
      h(PageHead, {
        title: '快速开始',
        subtitle: '管理移动端设备与脚本资产，在下方查看当前 APP 测试资产概览。',
        actions: [
          h(QaButton, { key: 'refresh', size: 'sm', onClick: refresh }, '刷新'),
          h(QaButton, { key: 'new', size: 'sm', variant: 'primary', onClick: () => navigateWorkbench('app', 'devices') }, '登记设备'),
        ],
      }),
      h(QuickStartGrid, {
        cards: [
          { title: '探测与登记设备', tag: '设备管理', desc: '检测本机 adb 环境并登记安卓设备型号、分辨率与状态。', cta: '去设备管理 →', onClick: () => navigateWorkbench('app', 'devices') },
          { title: '编排用例与流程', tag: '脚本资产', desc: '维护移动端自动化脚本并将高频登录/初始化抽成公共流程。', cta: '进入自动化用例 →', onClick: () => navigateWorkbench('app', 'cases') },
          { title: '测试模式规划回归', tag: '测试模式', desc: '携带设备与脚本上下文进入测试模式，协助完善移动端回归场景。', cta: '打开测试模式 →', onClick: () => { void startTestModeAiTask({ title: '请协助梳理移动端 APP 的测试场景与回归用例草稿：', skill: 'qa-requirement-design', instruction: '请依据 `qa-requirement-design` 技能的用例设计流程完成规划，具体要求如下：\n\n1. **场景覆盖**：重点覆盖核心业务路径、弱网与断网异常以及系统权限场景。\n2. **草稿沉淀**：将建议补充的测试点保存为草稿，等待人工评审。', context: `- 已登记设备：${devices.data?.items.length ?? 0} 台\n- 已有 APP 脚本：${scripts.data?.items.length ?? 0} 条` }) } },
        ],
      }),
      h('h2', { className: 'qa-section-heading' }, '测试概览'),
      h(
        'div',
        { className: 'qa-grid' },
        h(StatCard, { label: '已登记设备', value: devices.data?.items.length ?? 0, hint: '安卓设备清单与连接状态' }),
        h(StatCard, { label: 'APP 脚本资产', value: scripts.data?.items.length ?? 0, hint: '已登记的移动端自动化脚本' }),
        h(StatCard, { label: '公共流程', value: flows.data?.items.length ?? 0, hint: '可复用的移动端步骤片段' }),
        h(StatCard, { label: '关联套件', value: suites.data?.items.length ?? 0, hint: '工作台已创建的测试套件总数' }),
      ),
    )
  }

  /** 数据库测试「快速开始」：新手引导 + 连接与模板概览。 */

  return {
    DevicesPage,
    AppScriptsPage,
    AppFlowsPage,
    AppSuitesPage,
    AppRegressionsPage,
    AppReportsPage,
    AppCoveragePage,
    AppQuickstartPage,
  }
}
