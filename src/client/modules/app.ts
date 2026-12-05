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
    QaSeg,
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
    /** 设备来源：#111 起宿主按序列号识别模拟器（emulator-* 或 IP:port）与真机。 */
    source?: 'emulator' | 'physical'
  }

  const DEVICE_STATE_CLASS: Record<string, string> = {
    online: 'qa-badge-confirmed',
    busy: 'qa-badge-running',
    unauthorized: 'qa-badge-draft',
    offline: 'qa-badge-deprecated',
  }

  /** adb 环境探测结果（设备管理页与设备工作台共用）。 */
  interface DeviceDetectResult {
    adb: { available: boolean; path: string | null }
    devices: DetectedDevice[]
    hint: string | null
    error: string | null
  }

  /** 测试环境摘要（仅展示，编辑入口在接口自动化模块）。 */
  interface EnvironmentItem {
    id: string
    name: string
    baseUrl: string
    variables: Array<{ key: string; value: string; secret: boolean; masked?: string | null }>
    updatedAt: string
  }

  /** 行内校验失败时把焦点移到第一个出错的输入框（原生 HTML5 校验已按红线禁用）。 */
  const focusField = (id: string): void => {
    if (typeof document === 'undefined') return
    const element = document.getElementById(id)
    if (element instanceof HTMLInputElement || element instanceof HTMLTextAreaElement) element.focus()
  }

  function DevicesPage(): JSX.Element {
    const list = useLoad<{ items: DeviceItem[] }>(() => call('/qa/api/devices'), [])
    const [name, setName] = useState('')
    const [platform, setPlatform] = useState('android')
    const [serial, setSerial] = useState('')
    const [note, setNote] = useState('')
    const [showForm, setShowForm] = useState(false)
    const [detect, setDetect] = useState<DeviceDetectResult | null>(null)
    const [busy, setBusy] = useState(false)
    const [error, setError] = useState<string | null>(null)
    const [notice, setNotice] = useState<string | null>(null)
    const [nameError, setNameError] = useState('')
    const items = list.data?.items ?? []
    const available = items.filter((item) => item.status === 'online').length
    const occupied = items.filter((item) => item.status === 'busy').length
    const pending = items.filter((item) => item.status === 'unauthorized').length
    const detected = detect?.devices ?? []
    const detectedEmulatorCount = detected.filter((device) => device.source === 'emulator').length

    const submit = async (event: React.FormEvent): Promise<void> => {
      event.preventDefault()
      setError(null)
      setNotice(null)
      if (!name.trim()) {
        setNameError('请填写设备名称')
        focusField('qa-device-name')
        return
      }
      setBusy(true)
      try {
        await call('/qa/api/devices', { method: 'POST', body: JSON.stringify({ name, platform, serial, note }) })
        setNotice(`设备「${name.trim()}」已登记。`)
        setNameError('')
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

    /** 打开登记弹窗时清空上一次的行内校验错误，避免旧提示回显。 */
    const openForm = (): void => {
      setNameError('')
      setShowForm(true)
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
      setNotice(null)
      try {
        await call('/qa/api/devices/' + id, { method: 'PATCH', body: JSON.stringify({ status }) })
        const target = items.find((item) => item.id === id)
        setNotice(`已将「${target?.name ?? id}」标记为「${DEVICE_STATUS_LABEL[status] ?? status}」。`)
        list.reload()
      } catch (cause) {
        setError(cause instanceof Error ? cause.message : String(cause))
      } finally {
        setBusy(false)
      }
    }

    /** 删除设备：#35 走全局自定义确认弹窗，禁止浏览器原生 confirm，且只能由弹窗内按钮关闭。 */
    const remove = async (item: DeviceItem): Promise<void> => {
      const confirmed = await qaConfirm(
        `确定删除设备「${item.name}」？删除后该设备会从已登记清单移除，需要重新登记并配置；已有脚本与套件不会被删除。`,
        { title: '删除设备', confirmLabel: '删除设备', danger: true },
      )
      if (!confirmed) return
      setBusy(true)
      setError(null)
      setNotice(null)
      try {
        await call('/qa/api/devices/' + item.id, { method: 'DELETE' })
        setNotice(`设备「${item.name}」已删除，设备列表已刷新。`)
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
      setNote((device.source === 'emulator' ? '本机模拟器 · ' : '') + (device.os ? device.os + (device.resolution ? ' · ' + device.resolution : '') : ''))
      openForm()
    }

    return h(
      'div',
      { className: 'qa-stack' },
      h(ErrorBanner, { error: error ?? list.error }),
      notice ? h('div', { className: 'qa-success' }, notice) : null,
      h(
        'div',
        { className: 'qa-row', style: { alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 8 } },
        h('div', { className: 'qa-hint' }, '当前支持安卓设备登记与 adb 环境探测（含本机模拟器，来源自动标注）；真机投屏与自动执行处于实验阶段。'),
        h(
          'div',
          { className: 'qa-row', style: { gap: 8 } },
          h(QaButton, { onClick: runDetect, disabled: busy }, busy ? '检查中…' : '检查执行环境'),
          h(QaButton, { onClick: () => list.reload() }, '刷新设备'),
          h(QaButton, { variant: 'primary', onClick: openForm }, '登记设备'),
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
              ? (detected.length === 0 ? '已找到 adb，但没有已连接且授权调试的设备。连接设备、开启 USB 调试或启动本机模拟器后可再次检查。' : '检测到 ' + detected.length + ' 台设备' + (detectedEmulatorCount > 0 ? '，其中 ' + detectedEmulatorCount + ' 台来自本机模拟器' : '') + '；点「登记为资产」可把设备写入平台。')
              : (detect.hint ?? '未检测到本机 adb，请先安装 Android SDK platform-tools。')),
            detect.error ? h('p', { className: 'qa-error', style: { padding: '0 16px' } }, detect.error) : null,
            detected.length === 0
              ? null
              : h('div', { className: 'qa-grid', style: { padding: '12px 16px' } }, detected.map((device) => h('div', { key: device.serial, className: 'qa-card qa-stack' },
                  h('div', { className: 'qa-row', style: { justifyContent: 'space-between', gap: 6 } },
                    h('strong', null, device.model || device.serial),
                    h('div', { className: 'qa-row', style: { gap: 6 } },
                      h('span', { className: 'qa-badge ' + (device.source === 'emulator' ? 'qa-badge-running' : 'qa-badge-draft') }, device.source === 'emulator' ? '模拟器' : '真机'),
                      h('span', { className: 'qa-badge ' + (DEVICE_STATE_CLASS[device.state] ?? 'qa-badge-draft') }, device.state),
                    ),
                  ),
                  h('div', { className: 'qa-kv' }, h('span', null, '序列号'), h('code', { className: 'qa-mono' }, device.serial)),
                  h('div', { className: 'qa-kv' }, h('span', null, '系统'), h('span', null, device.os || '—')),
                  h('div', { className: 'qa-kv' }, h('span', null, '分辨率'), h('span', null, device.resolution || '—')),
                  h('div', { className: 'qa-kv' }, h('span', null, '前台应用'), h('span', { className: 'qa-ellipsis', title: device.activeTask }, device.activeTask || '—')),
                  device.source === 'emulator' ? h('div', { className: 'qa-hint' }, '来自本机模拟器，属临时设备；登记为资产后可长期在选择器中使用。') : null,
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
                  h(QaButton, { size: 'sm', onClick: () => requestPageAction('app', 'device-workbench', 'select-device', { deviceId: item.id }) }, '在工作台使用'),
                ),
                h('div', { className: 'qa-row', style: { justifyContent: 'space-between' } },
                  h('span', { className: 'qa-hint' }, '更新 ' + nowText(item.meta.updatedAt)),
                  h(QaButton, { size: 'sm', variant: 'danger', disabled: busy, onClick: () => { void remove(item) } }, '删除'),
                ),
              ))),
      ),
      showForm
        ? h(QaModal, {
            title: '登记设备',
            description: '登记设备后可统一管理状态；真机投屏与自动执行目前处于实验阶段。',
            onClose: () => { setNameError(''); setShowForm(false) },
            footer: h('div', { className: 'qa-row', style: { justifyContent: 'flex-end' } },
              h(QaButton, { onClick: () => setShowForm(false) }, '取消'),
              h(QaButton, { variant: 'primary', disabled: busy, onClick: () => { const form = document.getElementById('qa-device-form'); if (form instanceof HTMLFormElement) form.requestSubmit() } }, busy ? '保存中…' : '登记设备'),
            ),
          },
          h('form', { id: 'qa-device-form', className: 'qa-form', noValidate: true, onSubmit: submit },
            h('label', null, '设备名称',
              h('input', {
                id: 'qa-device-name',
                className: nameError ? 'qa-input-err' : undefined,
                value: name,
                onChange: (event: React.ChangeEvent<HTMLInputElement>) => { setName(event.target.value); if (nameError) setNameError('') },
                placeholder: '例如：Pixel 7 模拟器',
              }),
              nameError ? h('div', { className: 'qa-field-err' }, nameError) : null,
            ),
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
    const [nameError, setNameError] = useState('')
    const items = list.data?.items ?? []

    const reset = (): void => {
      setEditing(null)
      setName('')
      setPlatform('android')
      setDescription('')
      setSource('')
      setNameError('')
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
      setNameError('')
      setFormOpen(true)
    }

    const save = async (event: React.FormEvent): Promise<void> => {
      event.preventDefault()
      setError(null)
      if (!name.trim()) {
        setNameError('请填写用例名称')
        focusField('qa-appscript-name')
        return
      }
      setBusy(true)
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
              { className: 'qa-form', noValidate: true, onSubmit: (event: React.FormEvent) => { void save(event) } },
              h('label', null, '名称',
                h('input', {
                  id: 'qa-appscript-name',
                  className: nameError ? 'qa-input-err' : undefined,
                  value: name,
                  onChange: (event: React.ChangeEvent<HTMLInputElement>) => { setName(event.target.value); if (nameError) setNameError('') },
                  placeholder: '例如 登录流程冒烟',
                }),
                nameError ? h('div', { className: 'qa-field-err' }, nameError) : null,
              ),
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
    const [nameError, setNameError] = useState('')
    const items = list.data?.items ?? []
    const totalChars = items.reduce((sum, item) => sum + item.content.length, 0)

    const reset = (): void => {
      setEditing(null)
      setName('')
      setDescription('')
      setContent('')
      setNameError('')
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
      setNameError('')
      setFormOpen(true)
    }

    const save = async (event: React.FormEvent): Promise<void> => {
      event.preventDefault()
      setError(null)
      if (!name.trim()) {
        setNameError('请填写流程名称')
        focusField('qa-appflow-name')
        return
      }
      setBusy(true)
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
        subtitle: '统一沉淀可复用的 APP 步骤片段；用例与套件引用、真机执行待 Appium 接入后开放。',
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
              { id: 'qa-appflow-form', className: 'qa-form', noValidate: true, onSubmit: (event: React.FormEvent) => { void save(event) } },
              h('label', null, '名称',
                h('input', {
                  id: 'qa-appflow-name',
                  className: nameError ? 'qa-input-err' : undefined,
                  value: name,
                  onChange: (event: React.ChangeEvent<HTMLInputElement>) => { setName(event.target.value); if (nameError) setNameError('') },
                  placeholder: '例如：登录并进入首页',
                }),
                nameError ? h('div', { className: 'qa-field-err' }, nameError) : null,
              ),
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
    const [nameError, setNameError] = useState('')
    const items = suites.data?.items ?? []
    const scriptItems = scripts.data?.items ?? []
    const referenced = new Set<string>()
    for (const suite of items) for (const scriptId of suite.appScriptIds) referenced.add(scriptId)

    const reset = (): void => {
      setEditing(null)
      setName('')
      setDescription('')
      setSelected([])
      setNameError('')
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
      setNameError('')
      setFormOpen(true)
    }

    const toggle = (scriptId: string): void => {
      setSelected((current) => (current.includes(scriptId) ? current.filter((id) => id !== scriptId) : [...current, scriptId]))
    }

    const save = async (event: React.FormEvent): Promise<void> => {
      event.preventDefault()
      setError(null)
      if (!name.trim()) {
        setNameError('请填写套件名称')
        focusField('qa-appsuite-name')
        return
      }
      setBusy(true)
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

    const remove = async (item: SuiteItem): Promise<void> => {
      if (!(await qaConfirm(`删除串行套件「${item.name}」？`, { title: '删除 APP 串行套件' }))) return
      setBusy(true)
      setError(null)
      try {
        await call(`/qa/api/suites/${item.id}`, { method: 'DELETE' })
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
                          h(QaButton, { size: 'sm', variant: 'danger', disabled: busy, onClick: () => { void remove(item) } }, '删除'),
                          h('button', {
                            type: 'button',
                            className: 'qa-btn qa-btn-sm',
                            disabled: true,
                            title: 'APP 串行套件自动执行处于实验阶段：依赖 Appium 与真机/模拟器，v2 开放',
                            'aria-label': '执行 APP 串行套件（实验性，依赖 Appium 与真机/模拟器，v2 开放）',
                          }, '执行（实验性）'),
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
              { id: 'qa-appsuite-form', className: 'qa-form', noValidate: true, onSubmit: (event: React.FormEvent) => { void save(event) } },
              h('label', null, '名称',
                h('input', {
                  id: 'qa-appsuite-name',
                  className: nameError ? 'qa-input-err' : undefined,
                  value: name,
                  onChange: (event: React.ChangeEvent<HTMLInputElement>) => { setName(event.target.value); if (nameError) setNameError('') },
                  placeholder: '例如：登录到下单单据回归',
                }),
                nameError ? h('div', { className: 'qa-field-err' }, nameError) : null,
              ),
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
              h('thead', null, h('tr', null, h('th', null, '批次'), h('th', null, '名称'), h('th', null, '脚本数'), h('th', null, '在线设备'), h('th', null, '状态', h(QaInfoTip, { text: '真机执行接入 Appium 后回传批次状态（待执行 / 执行中 / 通过 / 失败 / 已取消）；当前尚未接入执行，状态列显示 —，不以「实验性」徽标冒充业务状态。' })), h('th', null, '操作'))),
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
                    h('td', { className: 'qa-hint' }, '—'),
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
        actions: h('div', { className: 'qa-table-actions' }, h(QaButton, { onClick: () => { scripts.reload(); suites.reload() } }, '刷新')),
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
              h('thead', null, h('tr', null, h('th', null, '编号'), h('th', null, '脚本'), h('th', null, '平台'), h('th', null, '所属套件'), h('th', null, '执行状态', h(QaInfoTip, { text: '状态回传待接入：真机执行接入 Appium 后，这里显示每次运行的通过 / 失败状态；当前显示 —，不再以「实验性」徽标占位。' })))),
              h('tbody', null, scriptItems.map((script) => {
                const inSuites = suiteItems.filter((suite) => suite.appScriptIds.includes(script.id)).map((suite) => suite.id)
                return h(
                  'tr',
                  { key: script.id },
                  h('td', { className: 'qa-mono' }, script.id),
                  h('td', { className: 'qa-ellipsis', title: script.name }, script.name),
                  h('td', null, script.platform === 'ios' ? 'iOS' : 'Android'),
                  h('td', { className: 'qa-hint' }, inSuites.join('、') || '—'),
                  h('td', { className: 'qa-hint' }, '—'),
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

  /** #43：设备画面（adb screencap 轮询）与截图证据视图。 */
  type AndroidScreenSource = 'emulator' | 'physical'
  interface AndroidScreenFrameView {
    available: true
    serial: string
    source: AndroidScreenSource
    width: number
    height: number
    mimeType: string
    imageBase64: string
    capturedAt: string
  }
  interface AndroidScreenUnavailableView {
    available: false
    serial: string
    source: AndroidScreenSource
    reason: string
    checkedAt: string
  }
  type AndroidScreenView = AndroidScreenFrameView | AndroidScreenUnavailableView
  interface AndroidScreenshotView {
    path: string
    serial: string
    source: AndroidScreenSource
    width: number
    height: number
    capturedAt: string
  }
  interface AndroidEvidenceItem extends AndroidScreenshotView {
    label: string
  }

  /** 跨页动作：设备管理 →「在工作台使用」时携带当前设备 ID。 */
  interface WorkbenchDevicePayload {
    deviceId?: string
    /** #111：从「模拟器与设备」直接带入运行中的模拟器序列号（临时设备，不必先登记）。 */
    emulatorSerial?: string
  }

  /**
   * 设备工作台（#34 / #36 v1，#111 / #43 扩展）：
   * 提供已登记设备与运行中模拟器的选择、设备信息、登记状态同步；
   * #43 起在「人工操作」中经 adb 截图轮询展示设备画面，支持点击、滑动、文本输入、按键与截图留证。
   */
  function AppDeviceWorkbenchPage(): JSX.Element {
    const list = useLoad<{ items: DeviceItem[] }>(() => call('/qa/api/devices'), [])
    const devices = list.data?.items ?? []
    const sessions = useLoad<{ sessions: AndroidSessionView[] }>(() => call('/qa/api/android/sessions'), [])
    const sessionItems = sessions.data?.sessions ?? []
    const [selectedId, setSelectedId] = useState<string | null>(null)
    const [selectedSerial, setSelectedSerial] = useState<string | null>(null)
    const [tab, setTab] = useState<'manual' | 'target' | 'evidence'>('manual')
    const [detect, setDetect] = useState<DeviceDetectResult | null>(null)
    const [busy, setBusy] = useState(false)
    const [notice, setNotice] = useState<string | null>(null)
    const [error, setError] = useState<string | null>(null)
    // #43：adb 画面轮询、输入与截图证据。
    const [screen, setScreen] = useState<AndroidScreenView | null>(null)
    const [screenError, setScreenError] = useState<string | null>(null)
    const [actionBusy, setActionBusy] = useState(false)
    const [inputText, setInputText] = useState('')
    const [evidence, setEvidence] = useState<AndroidEvidenceItem[]>([])
    const [drag, setDrag] = useState<{ startX: number; startY: number; pointerId: number } | null>(null)

    // 设备管理页点「在工作台使用」后跳转到这里，并携带 deviceId 选中对应设备；模拟器则携带 emulatorSerial。
    usePageAction<WorkbenchDevicePayload>('select-device', (payload) => {
      if (payload?.emulatorSerial) {
        setSelectedSerial(payload.emulatorSerial)
        setSelectedId(null)
        setNotice(null)
      } else if (payload?.deviceId) {
        setSelectedId(payload.deviceId)
        setSelectedSerial(null)
        setNotice(null)
      }
    })

    const sessionLabel = (session: AndroidSessionView): string => session.state === 'online' ? '已连接' : session.state === 'orphan' ? '孤儿进程' : session.state === 'offline' ? '已离线' : '等待开机'
    const selectedEmulator = selectedSerial === null ? null : sessionItems.find((item) => item.serial === selectedSerial) ?? null
    const selected = selectedEmulator !== null ? null : devices.find((item) => item.id === selectedId) ?? devices.find((item) => item.status === 'online') ?? devices[0] ?? null
    const selectedStatusLabel = selected ? DEVICE_STATUS_LABEL[selected.status] ?? selected.status : selectedEmulator ? '模拟器 · ' + sessionLabel(selectedEmulator) : '未选择'
    const detected = detect?.devices ?? []
    const onlineCount = devices.filter((item) => item.status === 'online').length
    // 画面序列号：优先运行中的模拟器，其次已登记且平台为 Android 的设备；iOS 与无序列号设备不提供画面。
    const screenSerial = selectedEmulator?.serial ?? (selected?.platform === 'android' && selected.serial ? selected.serial : null)
    const screenSourceLabel = screen?.source === 'emulator' ? '模拟器' : screen?.source === 'physical' ? '真机' : null

    // 画面轮询（#43）：仅在「人工操作」且选中序列号时运行，离开标签页即停止；设备不可用时展示中文原因并自动重试。
    useEffect(() => {
      if (tab !== 'manual' || screenSerial === null) {
        setScreen(null)
        setScreenError(null)
        return
      }
      let cancelled = false
      let timer: ReturnType<typeof setTimeout> | null = null
      const tick = async (): Promise<void> => {
        if (cancelled) return
        try {
          const data = (await call('/qa/api/android/screen?serial=' + encodeURIComponent(screenSerial))) as { screen: AndroidScreenView }
          if (!cancelled) {
            setScreen(data.screen)
            setScreenError(null)
          }
        } catch (cause) {
          if (!cancelled) setScreenError(cause instanceof Error ? cause.message : String(cause))
        } finally {
          if (!cancelled) timer = setTimeout(() => { void tick() }, 1500)
        }
      }
      void tick()
      return () => {
        cancelled = true
        if (timer !== null) clearTimeout(timer)
      }
    }, [tab, screenSerial])

    const runDetect = async (): Promise<void> => {
      setBusy(true)
      setError(null)
      try {
        setDetect((await call('/qa/api/devices/detect')) as DeviceDetectResult)
      } catch (cause) {
        setError(cause instanceof Error ? cause.message : String(cause))
      } finally {
        setBusy(false)
      }
    }

    const changeStatus = async (status: 'online' | 'offline'): Promise<void> => {
      if (!selected) return
      setBusy(true)
      setError(null)
      setNotice(null)
      try {
        await call('/qa/api/devices/' + selected.id, { method: 'PATCH', body: JSON.stringify({ status }) })
        setNotice(
          status === 'online'
            ? `已将「${selected.name}」的登记状态同步为在线；选中后「人工操作」会按该序列号经 adb 尝试取画面。`
            : `已将「${selected.name}」的登记状态同步为离线。`,
        )
        list.reload()
      } catch (cause) {
        setError(cause instanceof Error ? cause.message : String(cause))
      } finally {
        setBusy(false)
      }
    }

    const tabButton = (id: 'manual' | 'target' | 'evidence', label: string): JSX.Element =>
      h(
        'button',
        { key: id, type: 'button', role: 'tab', 'aria-selected': tab === id, className: `qa-tab${tab === id ? ' qa-tab-active' : ''}`, onClick: () => setTab(id) },
        label,
      )

    /** 把运行中的模拟器（或 adb 检测结果）登记为平台设备资产，便于后续长期复用。 */
    const registerEmulator = async (name: string, serial: string, note: string): Promise<void> => {
      if (!serial) return
      setBusy(true)
      setError(null)
      setNotice(null)
      try {
        await call('/qa/api/devices', { method: 'POST', body: JSON.stringify({ name, platform: 'android', serial, note }) })
        setNotice(`已将模拟器「${name}」登记为平台设备资产。`)
        list.reload()
        sessions.reload()
      } catch (cause) {
        setError(cause instanceof Error ? cause.message : String(cause))
      } finally {
        setBusy(false)
      }
    }

    const statusPanel = selectedEmulator
      ? selectedEmulator.state === 'online'
        ? h('div', { className: 'qa-success' }, '模拟器已在线，adb 已连接；可在「人工操作」中查看实时画面、点击、滑动、输入文本与截屏留证。')
        : h(
            'div',
            { className: 'qa-alert-bar' },
            h(
              'div',
              { className: 'qa-alert-main' },
              h(
                'span',
                { className: 'qa-alert-text' },
                selectedEmulator.state === 'orphan'
                  ? '模拟器进程存活但 adb 无记录，属于孤儿进程；可回到「环境与模拟 → 模拟器运行会话」强制结束，或重新启动模拟器。'
                  : '模拟器正在启动，等待系统开机完成（sys.boot_completed=1）后会自动变为「已连接」。',
              ),
            ),
          )
      : selected
      ? selected.status === 'online'
        ? h('div', { className: 'qa-success' }, '设备登记为在线；「人工操作」会按该序列号经 adb 取画面，若设备实际未连接会给出具体原因。')
        : h(
            'div',
            { className: 'qa-alert-bar' },
            h(
              'div',
              { className: 'qa-alert-main' },
              h(
                'span',
                { className: 'qa-alert-text' },
                selected.status === 'unauthorized'
                  ? `设备当前状态为「${selectedStatusLabel}」：手机尚未授权 USB 调试。请在设备上允许调试，回到「设备管理」重新检测后再使用工作台。`
                  : `设备当前状态为「${selectedStatusLabel}」。「人工操作」只会按序列号尝试 adb 画面，不会伪造设备状态或证据；可点击「连接设备」同步登记状态后重试。`,
              ),
            ),
          )
      : null

    const infoPanel = selectedEmulator
      ? h(
          'div',
          { className: 'qa-panel' },
          h(
            'div',
            { className: 'qa-panel-head' },
            h('h3', null, '模拟器信息'),
            h('span', { className: 'qa-badge ' + (selectedEmulator.state === 'online' ? 'qa-badge-confirmed' : selectedEmulator.state === 'orphan' ? 'qa-badge-failed' : 'qa-badge-running') }, sessionLabel(selectedEmulator)),
          ),
          h(
            'div',
            { style: { padding: '12px 16px' } },
            h('div', { className: 'qa-kv' }, h('span', null, '虚拟设备'), h('span', null, selectedEmulator.name)),
            h('div', { className: 'qa-kv' }, h('span', null, '序列号'), h('code', { className: 'qa-mono' }, selectedEmulator.serial ?? '—')),
            h('div', { className: 'qa-kv' }, h('span', null, '来源'), h('span', null, '模拟器（临时设备，未计入设备资产）')),
            h('div', { className: 'qa-kv' }, h('span', null, '状态'), h('span', { className: 'qa-hint' }, sessionLabel(selectedEmulator) + (selectedEmulator.warning ? ' · ' + selectedEmulator.warning : ''))),
            h('div', { className: 'qa-kv' }, h('span', null, '运行时长'), h('span', { className: 'qa-hint' }, Math.max(0, Math.round((selectedEmulator.elapsedMs ?? 0) / 1000)) + ' 秒')),
            h('div', { className: 'qa-kv' }, h('span', null, '启动日志'), h('code', { className: 'qa-mono qa-ellipsis', title: selectedEmulator.logPath }, selectedEmulator.logPath || '—')),
            h(
              'div',
              { className: 'qa-row', style: { justifyContent: 'flex-end', paddingTop: 8 } },
              devices.some((item) => item.serial && item.serial === selectedEmulator.serial)
                ? h('span', { className: 'qa-hint' }, '该模拟器序列号已登记为平台设备资产。')
                : h(QaButton, { size: 'sm', disabled: busy || !selectedEmulator.serial, onClick: () => { void registerEmulator(selectedEmulator.name, selectedEmulator.serial ?? '', '本机模拟器 · ' + sessionLabel(selectedEmulator)) } }, busy ? '登记中…' : '登记为资产'),
            ),
          ),
        )
      : selected
      ? h(
          'div',
          { className: 'qa-panel' },
          h(
            'div',
            { className: 'qa-panel-head' },
            h('h3', null, '设备信息'),
            h('span', { className: 'qa-badge ' + (DEVICE_STATE_CLASS[selected.status] ?? 'qa-badge-draft') }, selectedStatusLabel),
          ),
          h(
            'div',
            { style: { padding: '12px 16px' } },
            h('div', { className: 'qa-kv' }, h('span', null, '设备名称'), h('span', null, selected.name)),
            h('div', { className: 'qa-kv' }, h('span', null, '设备编号'), h('span', { className: 'qa-mono' }, selected.id)),
            h('div', { className: 'qa-kv' }, h('span', null, '平台'), h('span', null, selected.platform === 'ios' ? 'iOS' : 'Android')),
            h('div', { className: 'qa-kv' }, h('span', null, '序列号'), h('code', { className: 'qa-mono' }, selected.serial || '—')),
            h('div', { className: 'qa-kv' }, h('span', null, '来源'), h('span', null, selected.source === 'adb' ? 'adb 探测' : '手动登记')),
            selected.note ? h('div', { className: 'qa-kv' }, h('span', null, '备注'), h('span', { className: 'qa-hint' }, selected.note)) : null,
            h('div', { className: 'qa-kv' }, h('span', null, '更新时间'), h('span', { className: 'qa-hint' }, nowText(selected.meta.updatedAt))),
            h(
              'div',
              { className: 'qa-kv' },
              h('span', null, 'adb 识别'),
              h(
                'span',
                { className: 'qa-hint' },
                detect
                  ? detected.some((device) => device.serial && device.serial === selected.serial)
                    ? '已识别到相同的设备序列号'
                    : '当前未识别到该序列号，请确认设备已连接并开启 USB 调试'
                  : '尚未检测，可点上方「检测 adb 环境」',
              ),
            ),
          ),
        )
      : null

    const detectPanel = detect
      ? h(
          'div',
          { className: 'qa-panel' },
          h(
            'div',
            { className: 'qa-panel-head' },
            h('h3', null, 'adb 环境检查'),
            h('span', { className: 'qa-hint' }, detect.adb.available ? 'adb：' + (detect.adb.path ?? '已找到') : '未找到 adb'),
          ),
          h(
            'p',
            { className: 'qa-hint', style: { padding: '0 16px' } },
            detect.adb.available
              ? detected.length === 0
                ? '已找到 adb，但当前没有已连接且授权调试的设备。连接设备、开启 USB 调试或先启动本机模拟器后可再次检测。'
                : `检测到 ${detected.length} 台设备${detected.some((device) => device.source === 'emulator') ? '（含本机模拟器）' : ''}；设备管理页可把识别到的设备登记为平台资产。`
              : detect.hint ?? '未检测到本机 adb，请先安装 Android SDK platform-tools。',
          ),
          detect.error ? h('p', { className: 'qa-error', style: { padding: '0 24px' } }, detect.error) : null,
          detected.length === 0
            ? null
            : h(
                'div',
                { className: 'qa-grid', style: { padding: '12px 16px' } },
                detected.map((device) =>
                  h(
                    'div',
                    { key: device.serial, className: 'qa-card qa-stack' },
                    h(
                      'div',
                      { className: 'qa-row', style: { justifyContent: 'space-between', gap: 6 } },
                      h('strong', null, device.model || device.serial),
                      h('div', { className: 'qa-row', style: { gap: 6 } },
                        h('span', { className: 'qa-badge ' + (device.source === 'emulator' ? 'qa-badge-running' : 'qa-badge-draft') }, device.source === 'emulator' ? '模拟器' : '真机'),
                        h('span', { className: 'qa-badge ' + (DEVICE_STATE_CLASS[device.state] ?? 'qa-badge-draft') }, device.state),
                      ),
                    ),
                    h('div', { className: 'qa-kv' }, h('span', null, '序列号'), h('code', { className: 'qa-mono' }, device.serial)),
                    h('div', { className: 'qa-kv' }, h('span', null, '系统'), h('span', null, device.os || '—')),
                    devices.some((item) => item.serial && item.serial === device.serial)
                      ? h('div', { className: 'qa-hint' }, '该序列号已登记为平台设备资产。')
                      : device.source === 'emulator'
                        ? h('div', { className: 'qa-row', style: { justifyContent: 'space-between', gap: 6 } },
                            h('span', { className: 'qa-hint' }, '来自本机模拟器，属临时设备。'),
                            h(QaButton, { size: 'sm', disabled: busy, onClick: () => { void registerEmulator(device.model || device.serial, device.serial, '本机模拟器 · ' + (device.os || 'Android')) } }, '登记为资产'),
                          )
                        : null,
                  ),
                ),
              ),
        )
      : null

    /** #43：把浏览器画面坐标换算为设备原始分辨率坐标。 */
    const mapClientPoint = (clientX: number, clientY: number, rect: DOMRect, frame: AndroidScreenFrameView): { x: number; y: number } => {
      const ratioX = rect.width > 0 ? Math.min(Math.max((clientX - rect.left) / rect.width, 0), 1) : 0
      const ratioY = rect.height > 0 ? Math.min(Math.max((clientY - rect.top) / rect.height, 0), 1) : 0
      return { x: Math.round(ratioX * frame.width), y: Math.round(ratioY * frame.height) }
    }

    /** #43：落盘一张设备截图并加入逐步证据，返回失败原因（成功为 null）。 */
    const captureEvidence = async (label: string): Promise<string | null> => {
      if (!screenSerial) return '未选择设备'
      try {
        const data = (await call('/qa/api/android/screenshot', { method: 'POST', body: JSON.stringify({ serial: screenSerial }) })) as { screenshot: AndroidScreenshotView }
        setEvidence((items) => [{ ...data.screenshot, label }, ...items].slice(0, 30))
        return null
      } catch (cause) {
        return cause instanceof Error ? cause.message : String(cause)
      }
    }

    const sendInput = async (payload: Record<string, unknown>, label: string): Promise<boolean> => {
      if (!screenSerial) {
        setError('请先选择运行中的模拟器或在线设备。')
        return false
      }
      setActionBusy(true)
      setError(null)
      setNotice(null)
      try {
        await call('/qa/api/android/input', { method: 'POST', body: JSON.stringify({ serial: screenSerial, ...payload }) })
        const evidenceError = await captureEvidence(label)
        setNotice(label + '已下发。' + (evidenceError ? '留证截图失败：' + evidenceError : '已自动保存证据截图。'))
        return true
      } catch (cause) {
        setError(cause instanceof Error ? cause.message : String(cause))
        return false
      } finally {
        setActionBusy(false)
      }
    }

    const takeScreenshot = async (): Promise<void> => {
      if (!screenSerial) {
        setError('请先选择运行中的模拟器或在线设备。')
        return
      }
      setActionBusy(true)
      setError(null)
      setNotice(null)
      try {
        const evidenceError = await captureEvidence('手动截屏')
        setNotice(evidenceError ? '截图失败：' + evidenceError : '已保存设备截图，可在「逐步证据」查看路径与时间。')
      } finally {
        setActionBusy(false)
      }
    }

    const sendText = async (): Promise<void> => {
      if (!inputText.trim()) {
        setError('请输入要发送到设备的文本。')
        return
      }
      const text = inputText
      if (await sendInput({ action: 'text', text }, '输入文本「' + text.slice(0, 20) + '」')) setInputText('')
    }

    const onScreenPointerDown = (event: React.PointerEvent<HTMLImageElement>): void => {
      if (actionBusy || !screen || screen.available !== true) return
      event.currentTarget.setPointerCapture(event.pointerId)
      setDrag({ startX: event.clientX, startY: event.clientY, pointerId: event.pointerId })
    }

    const onScreenPointerUp = (event: React.PointerEvent<HTMLImageElement>): void => {
      const start = drag
      setDrag(null)
      const frame = screen
      if (!start || start.pointerId !== event.pointerId || !frame || frame.available !== true || actionBusy) return
      const rect = event.currentTarget.getBoundingClientRect()
      const end = mapClientPoint(event.clientX, event.clientY, rect, frame)
      const distance = Math.hypot(event.clientX - start.startX, event.clientY - start.startY)
      if (distance < 8) {
        void sendInput({ action: 'tap', x: end.x, y: end.y }, '点击设备画面（' + end.x + ', ' + end.y + '）')
        return
      }
      const origin = mapClientPoint(start.startX, start.startY, rect, frame)
      void sendInput({ action: 'swipe', x1: origin.x, y1: origin.y, x2: end.x, y2: end.y, durationMs: 300 }, '滑动设备画面（' + origin.x + ', ' + origin.y + ' → ' + end.x + ', ' + end.y + '）')
    }

    const screenMeta = screen === null
      ? null
      : screen.available === true
        ? screen.width + ' × ' + screen.height + ' · ' + (screenSourceLabel ?? '设备') + ' · 画面时间 ' + nowText(screen.capturedAt)
        : '画面不可用 · ' + screen.reason

    const manualTab = screenSerial === null
      ? h(Empty, {
          text: '当前设备没有可用的画面序列号',
          hint: '请选择运行中的模拟器或已登记且平台为 Android 的在线设备；iOS 设备暂不支持 adb 投屏。',
          action: h(QaNavButton, { moduleId: 'app', pageId: 'env-simulator', variant: 'primary' }, '去环境与模拟'),
        })
      : screen === null
        ? h(Empty, { text: '正在连接设备画面…', hint: screenError ?? '首次获取画面可能需要 1–2 秒；设备离线时会给出具体原因并自动重试。' })
        : screen.available === false
          ? h(
              'div',
              { className: 'qa-stack' },
              h(
                'div',
                { className: 'qa-alert-bar' },
                h('div', { className: 'qa-alert-main' }, h('span', { className: 'qa-alert-text' }, screen.reason)),
              ),
              h('p', { className: 'qa-hint' }, '画面每 1.5 秒自动重试；也可点击上方「刷新设备」重新加载模拟器会话。'),
            )
          : h(
              'div',
              { className: 'qa-stack' },
              h(
                'div',
                { className: 'qa-row', style: { justifyContent: 'space-between', flexWrap: 'wrap', gap: 8 } },
                h('span', { className: 'qa-hint' }, screenMeta),
                h('span', { className: 'qa-badge ' + (screen.source === 'emulator' ? 'qa-badge-running' : 'qa-badge-draft') }, screenSourceLabel ?? '设备'),
              ),
              h('img', {
                src: 'data:' + screen.mimeType + ';base64,' + screen.imageBase64,
                alt: '设备实时画面',
                draggable: false,
                style: { width: '100%', maxWidth: 760, display: 'block', margin: '0 auto', borderRadius: 10, border: '0.5px solid var(--dsw-alias-border-l2, #dedede)', cursor: 'crosshair', touchAction: 'none', userSelect: 'none' },
                onPointerDown: onScreenPointerDown,
                onPointerUp: onScreenPointerUp,
                onPointerCancel: () => setDrag(null),
              }),
              h('p', { className: 'qa-hint' }, '在画面上单击 = 点击，按住拖动 = 滑动；坐标按设备原始分辨率换算。每次操作后会自动落盘一张截图到「逐步证据」。'),
              h(
                'div',
                { className: 'qa-row', style: { flexWrap: 'wrap', gap: 8 } },
                h('input', {
                  value: inputText,
                  placeholder: '输入 ASCII 文本，回车发送（中文需设备安装 ADBKeyboard）',
                  style: { flex: '1 1 260px' },
                  onChange: (event: React.ChangeEvent<HTMLInputElement>) => setInputText(event.target.value),
                  onKeyDown: (event: React.KeyboardEvent<HTMLInputElement>) => {
                    if (event.key === 'Enter' && !event.nativeEvent.isComposing) void sendText()
                  },
                }),
                h(QaButton, { size: 'sm', disabled: actionBusy, onClick: () => { void sendText() } }, '发送文本'),
              ),
              h(
                'div',
                { className: 'qa-row', style: { flexWrap: 'wrap', gap: 8 } },
                h(QaButton, { size: 'sm', disabled: actionBusy, onClick: () => { void sendInput({ action: 'key', key: 'back' }, '按键「设备返回键」') } }, '设备返回键'),
                h(QaButton, { size: 'sm', disabled: actionBusy, onClick: () => { void sendInput({ action: 'key', key: 'home' }, '按键「设备主页键」') } }, '设备主页键'),
                h(QaButton, { size: 'sm', disabled: actionBusy, onClick: () => { void sendInput({ action: 'key', key: 'recents' }, '按键「最近任务」') } }, '最近任务'),
                h(QaButton, { size: 'sm', disabled: actionBusy, onClick: () => { void sendInput({ action: 'key', key: 'enter' }, '按键「回车」') } }, '回车'),
                h(QaButton, { size: 'sm', disabled: actionBusy, onClick: () => { void takeScreenshot() } }, actionBusy ? '处理中…' : '截屏留证'),
              ),
            )

    const evidenceTab = evidence.length === 0
      ? h(Empty, { text: '暂无逐步证据', hint: '在「人工操作」中点击、滑动、输入或截屏后，会自动落盘设备截图并在此展示路径与时间；不伪造证据。' })
      : h(
          'div',
          { className: 'qa-stack' },
          evidence.map((item) => h(
            'div',
            { key: item.path, className: 'qa-card qa-stack' },
            h(
              'div',
              { className: 'qa-row', style: { justifyContent: 'space-between', flexWrap: 'wrap', gap: 8 } },
              h('strong', null, item.label),
              h(
                'div',
                { className: 'qa-row', style: { gap: 6 } },
                h('span', { className: 'qa-badge ' + (item.source === 'emulator' ? 'qa-badge-running' : 'qa-badge-draft') }, item.source === 'emulator' ? '模拟器' : '真机'),
                h('span', { className: 'qa-hint' }, item.width + ' × ' + item.height + ' · ' + nowText(item.capturedAt)),
              ),
            ),
            h('div', { className: 'qa-hint' }, '序列号 ' + item.serial),
            h('code', { className: 'qa-mono', style: { wordBreak: 'break-all' } }, item.path),
          )),
          h('p', { className: 'qa-hint' }, '证据截图保存在本机插件数据目录，可在宿主文件系统中直接查看；仅记录操作与画面，不包含设备内应用数据。'),
        )

    const operationPanel = h(
      'div',
      { className: 'qa-panel' },
      h(
        'div',
        { className: 'qa-panel-head' },
        h('h3', null, '操作区域'),
        h('span', { className: 'qa-hint' }, '实验性 · adb 截图轮询预览（约 1.5 秒一帧）'),
      ),
      h(
        'div',
        { style: { padding: '12px 16px 0' } },
        h(
          'div',
          { className: 'qa-tabs', role: 'tablist' },
          tabButton('manual', '人工操作'),
          tabButton('target', '目标执行'),
          tabButton('evidence', '逐步证据'),
        ),
      ),
      h(
        'div',
        { style: { padding: '12px 16px' } },
        tab === 'manual'
          ? manualTab
          : tab === 'target'
            ? h(Empty, {
                text: '目标执行尚未接入',
                hint: 'v2 将支持按控件或文本定位并执行点击与输入；当前只保存设备与脚本资产，不生成执行结果。',
              })
            : evidenceTab,
      ),
    )

    return h(
      'div',
      { className: 'qa-stack' },
      h(ErrorBanner, { error: error ?? list.error }),
      notice ? h('div', { className: 'qa-success' }, notice) : null,
      h(PageHead, {
        title: '设备工作台',
        subtitle: '选择已登记设备或运行中的模拟器查看状态；「人工操作」提供 adb 截图轮询的设备画面、点击/滑动/文本输入与截图留证。',
        actions: h(
          'div',
          { className: 'qa-table-actions' },
          h(QaButton, { variant: 'primary', onClick: () => { list.reload(); sessions.reload() } }, '刷新设备'),
          h(QaButton, { onClick: () => { void runDetect() }, disabled: busy }, busy ? '检测中…' : '检测 adb 环境'),
          h(QaNavButton, { moduleId: 'app', pageId: 'devices' }, '← 返回设备管理'),
        ),
      }),
      list.loading && sessions.loading
        ? h(Empty, { text: '正在加载设备与模拟器…' })
        : devices.length === 0 && sessionItems.length === 0
          ? h(Empty, {
              text: '还没有可用设备',
              hint: '先到「环境与模拟」启动一台 Android 模拟器，或到设备管理检测 adb、手动登记设备，再回到工作台选择使用。',
              action: h(QaNavButton, { moduleId: 'app', pageId: 'env-simulator', variant: 'primary' }, '去环境与模拟'),
            })
          : h(
              'div',
              { className: 'qa-stack' },
              h(
                'div',
                { className: 'qa-panel' },
                h(
                  'div',
                  { className: 'qa-panel-head' },
                  h('h3', null, '工作台设备'),
                  h('span', { className: 'qa-hint' }, `${devices.length} 台已登记 · ${sessionItems.length} 台模拟器运行中`),
                ),
                h(
                  'div',
                  { className: 'qa-row', style: { padding: '12px 16px', alignItems: 'center' } },
                  h('span', { className: 'qa-hint' }, '选择设备'),
                  h(
                    QaSelect,
                    {
                      value: selectedEmulator !== null ? 'emu:' + (selectedEmulator.serial ?? '') : 'device:' + (selected?.id ?? ''),
                      'aria-label': '选择工作台设备',
                      onChange: (event: React.ChangeEvent<HTMLSelectElement>) => {
                        const next = event.target.value
                        if (next.startsWith('emu:')) {
                          setSelectedSerial(next.slice(4))
                          setSelectedId(null)
                        } else {
                          setSelectedId(next.startsWith('device:') ? next.slice(7) : next)
                          setSelectedSerial(null)
                        }
                        setNotice(null)
                        setError(null)
                      },
                    },
                    devices.map((item) =>
                      h('option', { key: 'device:' + item.id, value: 'device:' + item.id }, `${item.name}（已登记 · ${DEVICE_STATUS_LABEL[item.status] ?? item.status}）`),
                    ),
                    sessionItems.map((item) =>
                      h('option', { key: 'emu:' + item.name, value: 'emu:' + (item.serial ?? ''), disabled: !item.serial }, `模拟器 · ${item.name}（${sessionLabel(item)}）`),
                    ),
                  ),
                  h(
                    QaButton,
                    { size: 'sm', disabled: busy || selectedEmulator !== null || !selected || selected.status === 'online', onClick: () => { void changeStatus('online') } },
                    '连接设备',
                  ),
                  h(
                    QaButton,
                    { size: 'sm', variant: 'danger', disabled: busy || selectedEmulator !== null || !selected || selected.status === 'offline', onClick: () => { void changeStatus('offline') } },
                    '断开设备',
                  ),
                ),
                h(
                  'p',
                  { className: 'qa-hint', style: { padding: '0 16px 14px' } },
                  '运行中的模拟器会以「模拟器 · 名称」出现在选择器中，属临时设备，可直接使用或「登记为资产」长期复用；选中模拟器或在线设备后，「人工操作」会经插件自管 adb 轮询设备画面（约 1.5 秒一帧），支持点击、滑动、文本与按键，并在每次操作后自动截图留证。「连接设备 / 断开设备」只同步已登记设备的平台状态。',
                ),
              ),
              infoPanel,
              statusPanel,
              detectPanel,
              operationPanel,
            ),
    )
  }

  /** Android 工具链视图（#108：本机运行环境探测与安装任务）。 */
  interface AndroidJavaCandidate {
    path: string
    home: string
    version: string
    major: number
    compatible: boolean
    source: string
  }

  interface AndroidToolchainView {
    platform: string
    arch: string
    java: { available: boolean; version: string; major: number; path: string; home: string; compatible: boolean; source: string }
    javaCandidates: AndroidJavaCandidate[]
    sdk: { root: string; exists: boolean; managed: boolean; source: string; cmdlineTools: string | null; sdkmanager: string | null; avdmanager: string | null; adb: string | null; emulator: string | null; platformTools: string | null }
    scrcpy: { available: boolean; path: string | null }
    disk: { freeBytes: number; path: string }
    licensesAcceptedAt: string | null
    hints: string[]
  }

  interface AndroidJobStageView { key: string; label: string; status: string }

  interface AndroidJobView {
    id: string
    status: string
    stage: string
    percent: number
    message: string
    logs: string[]
    stages: AndroidJobStageView[]
    error: string | null
  }

  interface AndroidSystemImageView {
    id: string
    apiLevel: number
    tag: string
    abi: string
    displayName: string
    installed: boolean
    installPath: string | null
    sizeBytes: number | null
    installedAt: string | null
    usedByAvds: string[]
  }

  interface AndroidImagesCatalogView {
    sdkRoot: string
    sdkReady: boolean
    platform: string
    arch: string
    abi: string
    disk: { freeBytes: number | null; path: string }
    installed: AndroidSystemImageView[]
    available: AndroidSystemImageView[]
    hints: string[]
    fetchedAt: string
  }

  interface AndroidImageJobView {
    id: string
    kind: string
    status: string
    imageId: string
    stage: string
    percent: number
    message: string
    logs: string[]
    error: string | null
  }

  interface AndroidAvdView {
    name: string
    path: string
    imageId: string | null
    target: string | null
    abi: string | null
    deviceProfile: string | null
    ramMb: number | null
    diskGb: number | null
    source: 'plugin' | 'android-studio'
    running: boolean
    createdAt: string | null
    isDefault?: boolean
  }

  interface AndroidAvdsCatalogView {
    sdkReady: boolean
    avdHome: string
    avds: AndroidAvdView[]
    hints: string[]
    fetchedAt: string
    defaultAvd: string | null
    projectId: string | null
  }

  interface AndroidDeviceProfileView { id: string; label: string }

  /** 运行中的模拟器会话（#111：ps 进程 + adb 状态合并结果）。 */
  interface AndroidSessionView {
    name: string
    serial: string | null
    port: number | null
    pid: number | null
    state: 'booting' | 'online' | 'offline' | 'orphan'
    booted: boolean
    logPath: string | null
    startedAt: string | null
    elapsedMs: number | null
    warning: string | null
  }

  interface AndroidSessionJobView {
    id: string
    kind: 'avd-start' | 'avd-stop'
    status: string
    avdName: string
    stage: string
    percent: number
    message: string
    logs: string[]
    error: string | null
    serial: string | null
    port: number | null
    logPath: string | null
    result: { serial: string; port: number } | null
  }

  /**
   * 环境与模拟：汇总测试环境、已登记设备与 Android 运行环境；
   * #108 提供 JDK / cmdline-tools / platform-tools / emulator 探测与 SDK 一键引导安装。
   */
  function AppEnvSimulatorPage(): JSX.Element {
    const envs = useLoad<{ items: EnvironmentItem[] }>(() => call('/qa/api/environments'), [])
    const devices = useLoad<{ items: DeviceItem[] }>(() => call('/qa/api/devices'), [])
    const toolchain = useLoad<{ toolchain: AndroidToolchainView }>(() => call('/qa/api/android/toolchain'), [])
    const envItems = envs.data?.items ?? []
    const deviceItems = devices.data?.items ?? []
    const onlineDevices = deviceItems.filter((item) => item.status === 'online').length
    const info = toolchain.data?.toolchain ?? null
    const [licenseOpen, setLicenseOpen] = useState(false)
    const [licenseChecked, setLicenseChecked] = useState(false)
    const [installing, setInstalling] = useState(false)
    const [installError, setInstallError] = useState('')
    const [job, setJob] = useState<AndroidJobView | null>(null)
    const [jobOpen, setJobOpen] = useState(false)
    const [guideOpen, setGuideOpen] = useState(false)
    const [prefBusy, setPrefBusy] = useState('')
    const ready = info !== null && Boolean(info.sdk.sdkmanager && info.sdk.platformTools && info.sdk.emulator)
    const javaReady = info !== null && info.java.available && info.java.compatible
    const jobTerminal = job !== null && (job.status === 'succeeded' || job.status === 'failed' || job.status === 'canceled')

    // #109：Android 系统镜像目录（稳定渠道），下载任务沿用 #108 的 job 模型。
    const images = useLoad<{ images: AndroidImagesCatalogView }>(() => call('/qa/api/android/images'), [])
    const catalog = images.data?.images ?? null
    const imageItems = catalog === null ? [] : catalog.installed.concat(catalog.available)
    const [imageTab, setImageTab] = useState<'available' | 'installed' | 'all'>('available')
    const [imageQuery, setImageQuery] = useState('')
    const [imageInstallTarget, setImageInstallTarget] = useState<AndroidSystemImageView | null>(null)
    const [imageLicenseChecked, setImageLicenseChecked] = useState(false)
    const [imageStartError, setImageStartError] = useState('')
    const [imageStarting, setImageStarting] = useState(false)
    const [imageJob, setImageJob] = useState<AndroidImageJobView | null>(null)
    const [imageJobOpen, setImageJobOpen] = useState(false)
    const [imageDetail, setImageDetail] = useState<AndroidSystemImageView | null>(null)
    const [imageBusy, setImageBusy] = useState('')
    const [imageError, setImageError] = useState('')
    const [imageNotice, setImageNotice] = useState('')

    useEffect(() => {
      if (!imageJob) return
      const jobId = imageJob.id
      let cancelled = false
      let finished = false
      const tick = async (): Promise<void> => {
        if (cancelled || finished) return
        try {
          const next = (await call('/qa/api/android/jobs/' + jobId)) as { job: AndroidImageJobView }
          if (cancelled) return
          setImageJob(next.job)
          if (next.job.status === 'succeeded') {
            finished = true
            images.reload()
            setImageTab('installed')
            return
          }
          if (next.job.status === 'failed' || next.job.status === 'canceled') {
            finished = true
            return
          }
        } catch {
          // 网络抖动时继续轮询，避免镜像状态卡在「下载中」。
        }
        if (!cancelled) setTimeout(() => { void tick() }, 1500)
      }
      const timer = setTimeout(() => { void tick() }, 1200)
      return () => { cancelled = true; clearTimeout(timer) }
    }, [imageJob?.id])

    useEffect(() => {
      if (!job) return
      const jobId = job.id
      let cancelled = false
      let finished = false
      const tick = async (): Promise<void> => {
        if (cancelled || finished) return
        try {
          const next = (await call('/qa/api/android/jobs/' + jobId)) as { job: AndroidJobView }
          if (cancelled) return
          setJob(next.job)
          if (next.job.status === 'succeeded') {
            finished = true
            toolchain.reload()
            return
          }
          if (next.job.status === 'failed' || next.job.status === 'canceled') {
            finished = true
            return
          }
        } catch {
          // 网络抖动时继续轮询，避免任务状态卡在「安装中」。
        }
        if (!cancelled) setTimeout(() => { void tick() }, 1500)
      }
      const timer = setTimeout(() => { void tick() }, 1200)
      return () => { cancelled = true; clearTimeout(timer) }
    }, [job?.id])

    const jobStatusLabel = (status: string): string => status === 'succeeded' ? '已完成' : status === 'failed' ? '安装失败' : status === 'canceled' ? '已取消' : status === 'running' ? '安装中' : '等待开始'
    const stageLabel = (status: string): string => status === 'done' ? '完成' : status === 'active' ? '进行中' : status === 'failed' ? '失败' : '等待'
    const stageTone = (status: string): string => status === 'done' ? 'qa-badge-confirmed' : status === 'active' ? 'qa-badge-running' : status === 'failed' ? 'qa-badge-failed' : 'qa-badge-draft'
    const capabilityLabel = info === null ? (toolchain.loading ? '检测中' : '未接入') : ready ? '已就绪' : javaReady ? '待安装组件' : '待配置 JDK'
    const capabilityHint = ready ? 'cmdline-tools、platform-tools 与 emulator 均已可用' : javaReady ? 'JDK 已就绪，待安装 Android 命令行工具与模拟器' : '需要 JDK 17 及以上版本才能安装 Android 工具链'

    const copyText = (text: string): void => {
      void navigator.clipboard?.writeText(text)
    }

    const openInstall = (): void => {
      setInstallError('')
      setLicenseChecked(false)
      setLicenseOpen(true)
    }

    const startInstall = async (): Promise<void> => {
      setInstalling(true)
      setInstallError('')
      try {
        const created = (await call('/qa/api/android/sdk/bootstrap', { method: 'POST', body: JSON.stringify({ acceptLicense: true }) })) as { job: AndroidJobView }
        setJob(created.job)
        setLicenseOpen(false)
        setLicenseChecked(false)
        setJobOpen(true)
      } catch (cause) {
        setInstallError(cause instanceof Error ? cause.message : String(cause))
        setLicenseOpen(false)
      } finally {
        setInstalling(false)
      }
    }

    const cancelInstall = async (): Promise<void> => {
      if (!job) return
      try {
        const next = (await call('/qa/api/android/jobs/' + job.id + '/cancel', { method: 'POST' })) as { job: AndroidJobView }
        setJob(next.job)
      } catch (cause) {
        setInstallError(cause instanceof Error ? cause.message : String(cause))
      }
    }

    const useJava = async (candidate: AndroidJavaCandidate): Promise<void> => {
      setPrefBusy(candidate.path)
      setInstallError('')
      try {
        await call('/qa/api/android/toolchain/preferences', { method: 'POST', body: JSON.stringify({ javaPath: candidate.path }) })
        toolchain.reload()
        setGuideOpen(false)
      } catch (cause) {
        setInstallError(cause instanceof Error ? cause.message : String(cause))
      } finally {
        setPrefBusy('')
      }
    }

    // #109：系统镜像交互（下载任务、删除保护、磁盘余量提示）。
    const imageJobActive = imageJob !== null && (imageJob.status === 'pending' || imageJob.status === 'running')
    const formatBytes = (bytes: number | null): string => {
      if (bytes === null || !Number.isFinite(bytes)) return '未知'
      if (bytes >= 1024 ** 3) return (bytes / 1024 ** 3).toFixed(1) + ' GB'
      return Math.max(1, Math.round(bytes / 1024 / 1024)) + ' MB'
    }
    const freeDiskText = catalog !== null && catalog.disk.freeBytes !== null ? formatBytes(catalog.disk.freeBytes) : '未知'
    const imageTagLabel = (tag: string): string => tag === 'google_apis' ? 'Google APIs' : tag === 'google_apis_playstore' ? 'Google Play' : tag === 'default' ? '默认镜像' : tag
    const visibleImages = imageItems.filter((image) => {
      if (imageTab === 'available' && image.installed) return false
      if (imageTab === 'installed' && !image.installed) return false
      const keyword = imageQuery.trim().toLowerCase()
      if (keyword === '') return true
      return image.displayName.toLowerCase().includes(keyword)
        || String(image.apiLevel) === keyword
        || ('android-' + image.apiLevel).includes(keyword)
        || image.tag.includes(keyword)
    })
    const openImageInstall = (image: AndroidSystemImageView): void => {
      setImageStartError('')
      setImageLicenseChecked(false)
      setImageInstallTarget(image)
    }
    const startImageInstall = async (): Promise<void> => {
      if (!imageInstallTarget) return
      setImageStarting(true)
      setImageStartError('')
      try {
        const created = (await call('/qa/api/android/images/' + encodeURIComponent(imageInstallTarget.id) + '/install', { method: 'POST' })) as { job: AndroidImageJobView }
        setImageJob(created.job)
        setImageJobOpen(true)
        setImageInstallTarget(null)
        setImageLicenseChecked(false)
        setImageError('')
        setImageNotice('已开始下载 ' + created.job.imageId + '，可在行内查看进度或打开日志。')
      } catch (cause) {
        setImageStartError(cause instanceof Error ? cause.message : String(cause))
      } finally {
        setImageStarting(false)
      }
    }
    const cancelImageJob = async (): Promise<void> => {
      if (!imageJob) return
      setImageBusy(imageJob.id)
      try {
        const next = (await call('/qa/api/android/jobs/' + imageJob.id + '/cancel', { method: 'POST' })) as { job: AndroidImageJobView }
        setImageJob(next.job)
      } catch (cause) {
        setImageError(cause instanceof Error ? cause.message : String(cause))
      } finally {
        setImageBusy('')
      }
    }
    const removeImage = async (image: AndroidSystemImageView): Promise<void> => {
      const confirmed = await qaConfirm(
        '删除系统镜像「' + image.displayName + '」' + (image.sizeBytes === null ? '' : '将释放约 ' + formatBytes(image.sizeBytes)) + '，删除后需重新下载，且不可恢复。',
        { title: '删除系统镜像', confirmLabel: '删除', danger: true },
      )
      if (!confirmed) return
      setImageBusy(image.id)
      setImageError('')
      setImageNotice('')
      try {
        const result = (await call('/qa/api/android/images/' + encodeURIComponent(image.id), { method: 'DELETE' })) as { result: { freedBytes: number } }
        setImageNotice('已删除 ' + image.displayName + '，释放 ' + formatBytes(result.result.freedBytes) + '。')
        setImageDetail(null)
        images.reload()
      } catch (cause) {
        setImageError(cause instanceof Error ? cause.message : String(cause))
      } finally {
        setImageBusy('')
      }
    }

    // #110：Android 虚拟设备（AVD）创建、改名、删除与默认设备选择。
    const avds = useLoad<{ avds: AndroidAvdsCatalogView }>(() => call('/qa/api/android/avds'), [])
    const avdCatalog = avds.data?.avds ?? null
    const avdItems = avdCatalog === null ? [] : avdCatalog.avds
    const installedImageItems = catalog === null ? [] : catalog.installed
    const [avdTab, setAvdTab] = useState<'all' | 'running' | 'studio'>('all')
    const [avdQuery, setAvdQuery] = useState('')
    const [avdCreateOpen, setAvdCreateOpen] = useState(false)
    const [avdCreateStep, setAvdCreateStep] = useState(0)
    const [avdName, setAvdName] = useState('')
    const [avdImageId, setAvdImageId] = useState('')
    const [avdProfile, setAvdProfile] = useState('')
    const [avdRam, setAvdRam] = useState(4096)
    const [avdDisk, setAvdDisk] = useState(4)
    const [avdProfiles, setAvdProfiles] = useState<AndroidDeviceProfileView[]>([])
    const [avdFormError, setAvdFormError] = useState('')
    const [avdBusy, setAvdBusy] = useState('')
    const [avdError, setAvdError] = useState('')
    const [avdNotice, setAvdNotice] = useState('')
    const [avdRenameTarget, setAvdRenameTarget] = useState<AndroidAvdView | null>(null)
    const [avdRenameName, setAvdRenameName] = useState('')

    // #111：AVD 启动/停止会话（任务进度、adb 连接状态、启动日志）。
    const sessions = useLoad<{ sessions: AndroidSessionView[] }>(() => call('/qa/api/android/sessions'), [])
    const sessionItems = sessions.data?.sessions ?? []
    const [avdJob, setAvdJob] = useState<AndroidSessionJobView | null>(null)
    const [avdJobOpen, setAvdJobOpen] = useState(false)
    const [avdLogTarget, setAvdLogTarget] = useState<{ name: string; path: string; tail: string } | null>(null)
    const [avdLogBusy, setAvdLogBusy] = useState('')

    useEffect(() => {
      if (!avdJob) return
      const jobId = avdJob.id
      let cancelled = false
      let finished = false
      const tick = async (): Promise<void> => {
        if (cancelled || finished) return
        try {
          const next = (await call('/qa/api/android/jobs/' + jobId)) as { job: AndroidSessionJobView }
          if (cancelled) return
          setAvdJob(next.job)
          if (next.job.status === 'succeeded') {
            finished = true
            reloadAvdSources()
            sessions.reload()
            const serial = next.job.result === null ? '' : next.job.result.serial
            setAvdNotice('虚拟设备「' + next.job.avdName + '」已启动' + (serial === '' ? '' : '：' + serial) + '，可在「模拟器与设备」中查看连接状态。')
            return
          }
          if (next.job.status === 'failed' || next.job.status === 'canceled') {
            finished = true
            reloadAvdSources()
            sessions.reload()
            if (next.job.status === 'failed') setAvdError(next.job.error === null || next.job.error === '' ? (next.job.message || '启动失败，请查看日志。') : next.job.error)
            return
          }
        } catch {
          // 网络抖动时继续轮询，避免启动状态卡在「启动中」。
        }
        if (!cancelled) setTimeout(() => { void tick() }, 1500)
      }
      const timer = setTimeout(() => { void tick() }, 1200)
      return () => { cancelled = true; clearTimeout(timer) }
    }, [avdJob?.id])

    const avdNamePattern = /^[A-Za-z0-9._-]{1,48}$/
    const avdSourceLabel = (source: string): string => source === 'android-studio' ? 'Android Studio' : '本插件'
    const avdImageLabel = (avd: AndroidAvdView): string => {
      if (avd.imageId === null) return '未配置镜像'
      const parts = avd.imageId.split(';')
      const tag = parts[2] ?? ''
      const abi = parts[3] ?? avd.abi ?? ''
      const target = avd.target === null ? '' : avd.target.replace('android-', 'API ') + ' · '
      return target + imageTagLabel(tag) + (abi === '' ? '' : ' · ' + abi)
    }
    const sessionFor = (name: string): AndroidSessionView | null => sessionItems.find((item) => item.name === name) ?? null
    const avdJobActive = avdJob !== null && (avdJob.status === 'pending' || avdJob.status === 'running')
    const sessionStateLabel = (session: AndroidSessionView): string => session.state === 'online' ? '已连接' : session.state === 'orphan' ? '孤儿进程' : session.state === 'offline' ? '已离线' : '等待开机'
    const sessionStateTone = (session: AndroidSessionView): string => session.state === 'online' ? 'qa-badge-confirmed' : session.state === 'orphan' ? 'qa-badge-failed' : session.state === 'offline' ? 'qa-badge-draft' : 'qa-badge-running'
    const elapsedText = (ms: number | null): string => {
      if (ms === null) return '—'
      if (ms < 60_000) return Math.max(1, Math.round(ms / 1000)) + ' 秒'
      return Math.floor(ms / 60_000) + ' 分 ' + Math.round((ms % 60_000) / 1000) + ' 秒'
    }
    const avdRuntimeLabel = (avd: AndroidAvdView): string => {
      const session = sessionFor(avd.name)
      if (avdJobActive && avdJob !== null && avdJob.avdName === avd.name) return avdJob.stage === 'booting' ? '等待开机' : '启动中'
      if (session !== null) return sessionStateLabel(session)
      return avd.running ? '运行中' : '已停止'
    }
    const avdRuntimeTone = (avd: AndroidAvdView): string => {
      const session = sessionFor(avd.name)
      if (avdJobActive && avdJob !== null && avdJob.avdName === avd.name) return 'qa-badge-running'
      if (session !== null) return sessionStateTone(session)
      return avd.running ? 'qa-badge-running' : 'qa-badge-draft'
    }
    const avdRunning = (avd: AndroidAvdView): boolean => avd.running || sessionFor(avd.name) !== null
    const avdSessionHint = (name: string): string | null => {
      const session = sessionFor(name)
      return session === null ? null : (session.serial ?? '—') + ' · ' + sessionStateLabel(session)
    }
    const visibleAvds = avdItems.filter((avd) => {
      if (avdTab === 'running' && !avd.running) return false
      if (avdTab === 'studio' && avd.source !== 'android-studio') return false
      const keyword = avdQuery.trim().toLowerCase()
      if (keyword === '') return true
      return avd.name.toLowerCase().includes(keyword)
        || (avd.imageId ?? '').toLowerCase().includes(keyword)
        || (avd.deviceProfile ?? '').toLowerCase().includes(keyword)
    })
    const avdNameError = (() => {
      const value = avdName.trim()
      if (value === '') return '请输入虚拟设备名称。'
      if (!avdNamePattern.test(value)) return '名称仅允许字母、数字、点、下划线与短横线，长度 1–48 个字符。'
      if (avdItems.some((item) => item.name.toLowerCase() === value.toLowerCase())) return '已存在同名虚拟设备「' + value + '」，请更换名称。'
      return ''
    })()
    const avdRenameError = (() => {
      if (avdRenameTarget === null) return ''
      const value = avdRenameName.trim()
      if (value === '') return '请输入新名称。'
      if (!avdNamePattern.test(value)) return '名称仅允许字母、数字、点、下划线与短横线，长度 1–48 个字符。'
      if (value !== avdRenameTarget.name && avdItems.some((item) => item.name.toLowerCase() === value.toLowerCase())) return '已存在同名虚拟设备「' + value + '」，请更换名称。'
      return ''
    })()
    const reloadAvdSources = (): void => {
      avds.reload()
      images.reload()
    }
    const openAvdCreate = (): void => {
      setAvdCreateOpen(true)
      setAvdCreateStep(0)
      setAvdName('')
      setAvdFormError('')
      setAvdImageId(installedImageItems.length > 0 ? installedImageItems[0].id : '')
      setAvdProfile('')
      setAvdRam(4096)
      setAvdDisk(4)
      void (async () => {
        try {
          const result = (await call('/qa/api/android/device-profiles')) as { profiles: AndroidDeviceProfileView[] }
          setAvdProfiles(result.profiles)
          const preferredProfile = result.profiles.find((profile) => profile.id === 'medium_phone') ?? result.profiles[0]
          setAvdProfile(preferredProfile === undefined ? '' : preferredProfile.id)
        } catch (cause) {
          setAvdFormError(cause instanceof Error ? cause.message : String(cause))
        }
      })()
    }
    const createAvd = async (): Promise<void> => {
      if (avdNameError !== '') {
        setAvdFormError(avdNameError)
        setAvdCreateStep(0)
        return
      }
      if (avdImageId === '') {
        setAvdFormError('请先安装至少一个 Android 系统镜像。')
        return
      }
      if (avdProfile === '') {
        setAvdFormError('请选择机型档案。')
        return
      }
      setAvdBusy('create')
      setAvdFormError('')
      try {
        const created = (await call('/qa/api/android/avds', { method: 'POST', body: JSON.stringify({ name: avdName.trim(), imageId: avdImageId, deviceProfile: avdProfile, ramMb: avdRam, diskGb: avdDisk }) })) as { avd: AndroidAvdView }
        setAvdCreateOpen(false)
        setAvdError('')
        setAvdNotice('已创建虚拟设备「' + created.avd.name + '」，可在列表中查看参数或设为当前工作区的默认设备。')
        reloadAvdSources()
      } catch (cause) {
        setAvdFormError(cause instanceof Error ? cause.message : String(cause))
      } finally {
        setAvdBusy('')
      }
    }
    const submitAvdRename = async (): Promise<void> => {
      if (avdRenameTarget === null) return
      if (avdRenameError !== '') {
        setAvdError(avdRenameError)
        return
      }
      setAvdBusy('rename')
      setAvdError('')
      try {
        await call('/qa/api/android/avds/' + encodeURIComponent(avdRenameTarget.name), { method: 'PATCH', body: JSON.stringify({ name: avdRenameName.trim() }) })
        setAvdNotice('已将虚拟设备「' + avdRenameTarget.name + '」改名为「' + avdRenameName.trim() + '」。')
        setAvdRenameTarget(null)
        reloadAvdSources()
      } catch (cause) {
        setAvdError(cause instanceof Error ? cause.message : String(cause))
      } finally {
        setAvdBusy('')
      }
    }
    const removeAvd = async (avd: AndroidAvdView): Promise<void> => {
      const confirmed = await qaConfirm(
        '删除虚拟设备「' + avd.name + '」会一并删除其数据分区（' + (avd.diskGb === null ? '未知大小' : avd.diskGb + ' GB') + '），删除后不可恢复' + (avd.source === 'android-studio' ? '，且会同时从 Android Studio 的设备列表中移除' : '') + '。',
        { title: '删除虚拟设备', confirmLabel: '删除', danger: true },
      )
      if (!confirmed) return
      setAvdBusy('remove')
      setAvdError('')
      setAvdNotice('')
      try {
        await call('/qa/api/android/avds/' + encodeURIComponent(avd.name), { method: 'DELETE' })
        setAvdNotice('已删除虚拟设备「' + avd.name + '」，列表与磁盘目录已同步清理。')
        reloadAvdSources()
      } catch (cause) {
        setAvdError(cause instanceof Error ? cause.message : String(cause))
      } finally {
        setAvdBusy('')
      }
    }
    const setAvdDefault = async (avd: AndroidAvdView): Promise<void> => {
      setAvdBusy('default')
      setAvdError('')
      setAvdNotice('')
      try {
        await call('/qa/api/android/avds/' + encodeURIComponent(avd.name) + '/default', { method: 'POST' })
        setAvdNotice('已将「' + avd.name + '」设为当前工作区的默认虚拟设备。')
        avds.reload()
      } catch (cause) {
        setAvdError(cause instanceof Error ? cause.message : String(cause))
      } finally {
        setAvdBusy('')
      }
    }
    // #111：启动 / 停止 AVD，轮询启动任务并通过 adb 确认开机完成。
    const startAvd = async (avd: AndroidAvdView): Promise<void> => {
      if (!ready) {
        setAvdError('启动虚拟设备需要 cmdline-tools、platform-tools 与 emulator，请先安装 Android 运行环境。')
        return
      }
      setAvdBusy('start:' + avd.name)
      setAvdError('')
      setAvdNotice('')
      try {
        const created = (await call('/qa/api/android/avds/' + encodeURIComponent(avd.name) + '/start', { method: 'POST' })) as { job: AndroidSessionJobView }
        setAvdJob(created.job)
        setAvdJobOpen(true)
      } catch (cause) {
        setAvdError(cause instanceof Error ? cause.message : String(cause))
        sessions.reload()
      } finally {
        setAvdBusy('')
      }
    }
    const stopAvd = async (name: string): Promise<void> => {
      const confirmed = await qaConfirm(
        '停止虚拟设备「' + name + '」会结束模拟器进程并清理 adb 会话，设备数据分区与已安装应用会保留。',
        { title: '停止虚拟设备', confirmLabel: '停止', danger: true },
      )
      if (!confirmed) return
      setAvdBusy('stop:' + name)
      setAvdError('')
      setAvdNotice('')
      try {
        const result = (await call('/qa/api/android/avds/' + encodeURIComponent(name) + '/stop', { method: 'POST' })) as { result: { stopped: boolean; forced: boolean; serial: string | null } }
        setAvdNotice(result.result.forced
          ? '已强制结束虚拟设备「' + name + '」的模拟器进程，adb 会话已清理。'
          : '已停止虚拟设备「' + name + '」，模拟器进程与 adb 会话已清理。')
        reloadAvdSources()
        sessions.reload()
      } catch (cause) {
        setAvdError(cause instanceof Error ? cause.message : String(cause))
        reloadAvdSources()
        sessions.reload()
      } finally {
        setAvdBusy('')
      }
    }
    const openAvdLog = async (name: string): Promise<void> => {
      setAvdLogBusy(name)
      try {
        const result = (await call('/qa/api/android/sessions/' + encodeURIComponent(name) + '/log')) as { path: string; tail: string }
        setAvdLogTarget({ name, path: result.path, tail: result.tail })
      } catch (cause) {
        if (avdJob !== null && avdJob.logPath !== null) {
          setAvdLogTarget({ name, path: avdJob.logPath, tail: avdJob.logs.join('\n') })
        } else {
          setAvdError(cause instanceof Error ? cause.message : String(cause))
        }
      } finally {
        setAvdLogBusy('')
      }
    }
    const cancelAvdJob = async (): Promise<void> => {
      if (!avdJob) return
      try {
        const next = (await call('/qa/api/android/jobs/' + avdJob.id + '/cancel', { method: 'POST' })) as { job: AndroidSessionJobView }
        setAvdJob(next.job)
        sessions.reload()
      } catch (cause) {
        setAvdError(cause instanceof Error ? cause.message : String(cause))
      }
    }

    const rows: Array<{ key: string; label: string; value: string; status: string; tone: string; copy: string | null }> = info === null ? [] : [
      { key: 'java', label: 'Java 运行环境', value: info.java.available ? info.java.version + ' · ' + info.java.path : '未检测到 Java', status: info.java.available ? (info.java.compatible ? '可用' : '版本过低') : '缺失', tone: info.java.available && info.java.compatible ? 'qa-badge-confirmed' : 'qa-badge-draft', copy: info.java.available ? info.java.path : null },
      { key: 'sdk', label: 'SDK 根目录', value: info.sdk.root, status: info.sdk.exists ? (info.sdk.managed ? '插件自管' : '复用已有') : '待创建', tone: info.sdk.exists ? 'qa-badge-confirmed' : 'qa-badge-draft', copy: info.sdk.root },
      { key: 'cmdline-tools', label: 'cmdline-tools', value: info.sdk.sdkmanager ?? '未安装', status: info.sdk.sdkmanager ? '可用' : '缺失', tone: info.sdk.sdkmanager ? 'qa-badge-confirmed' : 'qa-badge-draft', copy: null },
      { key: 'platform-tools', label: 'platform-tools · adb', value: info.sdk.adb ?? '未安装', status: info.sdk.platformTools ? '可用' : '缺失', tone: info.sdk.platformTools ? 'qa-badge-confirmed' : 'qa-badge-draft', copy: null },
      { key: 'emulator', label: 'emulator', value: info.sdk.emulator ?? '未安装', status: info.sdk.emulator ? '可用' : '缺失', tone: info.sdk.emulator ? 'qa-badge-confirmed' : 'qa-badge-draft', copy: null },
      { key: 'scrcpy', label: 'scrcpy（投屏，供 #43 使用）', value: info.scrcpy.path ?? '未检测到', status: info.scrcpy.available ? '可用' : '缺失', tone: info.scrcpy.available ? 'qa-badge-confirmed' : 'qa-badge-draft', copy: null },
    ]

    return h(
      'div',
      { className: 'qa-stack' },
      h(ErrorBanner, { error: envs.error ?? devices.error ?? toolchain.error ?? (installError || null) }),
      h(PageHead, {
        title: '环境与模拟',
        subtitle: '汇总当前测试环境、已登记设备与 Android 运行环境；可在这里检测 JDK、Android SDK 与模拟器依赖，并一键引导安装官方命令行工具。',
        actions: h(
          'div',
          { className: 'qa-table-actions' },
          h(QaButton, { onClick: () => { toolchain.reload(); envs.reload(); devices.reload() } }, '刷新'),
          h(QaNavButton, { moduleId: 'api', pageId: 'environments' }, '去环境管理'),
          h(QaNavButton, { moduleId: 'app', pageId: 'devices', variant: 'primary' }, '去设备管理'),
        ),
      }),
      h(
        'div',
        { className: 'qa-kpis' },
        h(StatCard, { label: '测试环境', value: String(envItems.length), hint: '来自接口自动化的环境配置' }),
        h(StatCard, { label: '已登记设备', value: String(deviceItems.length), hint: 'APP 设备清单' }),
        h(StatCard, { label: '在线设备', value: String(onlineDevices), hint: '状态为在线的设备' }),
        h(StatCard, { label: '运行环境能力', value: capabilityLabel, hint: capabilityHint }),
      ),
      h(
        'div',
        { className: 'qa-panel' },
        h(
          'div',
          { className: 'qa-panel-head' },
          h('h3', null, '运行环境能力'),
          h('span', { className: 'qa-hint' }, info === null ? '正在探测本机 Android 工具链…' : 'SDK 位于 ' + info.sdk.root + ' · 平台 ' + info.platform + '/' + info.arch),
        ),
        h(
          'div',
          { className: 'qa-stack', style: { padding: '12px 16px' } },
          h(
            'div',
            { className: 'qa-row', style: { flexWrap: 'wrap' } },
            h(QaButton, { size: 'sm', onClick: () => toolchain.reload() }, '刷新'),
            h(QaButton, { size: 'sm', variant: 'primary', disabled: ready || installing || (info !== null && !javaReady), title: ready ? 'Android 运行环境已就绪' : info !== null && !javaReady ? '需要先配置 JDK 17 及以上版本，请点「安装指引」' : '下载并安装 cmdline-tools、platform-tools 与 emulator', onClick: openInstall }, installing ? '安装中…' : '安装运行环境'),
            h(QaButton, { size: 'sm', onClick: () => setGuideOpen(true) }, '安装指引'),
          ),
          info !== null && !javaReady
            ? h('div', { className: 'qa-hint' }, '当前 Java 版本不满足 JDK 17 及以上要求，无法安装 Android 工具链；请点「安装指引」选择一个本机可用的 JDK，或安装 openjdk@21。')
            : null,
          info !== null && info.hints.length > 0 ? h('div', { className: 'qa-hint' }, '待处理：' + info.hints.join('；')) : null,
          installError && !licenseOpen && !jobOpen ? h('div', { className: 'qa-field-err' }, installError) : null,
          info === null
            ? h(Empty, { text: toolchain.loading ? '正在探测运行环境…' : '未能获取运行环境信息', hint: '点「刷新」重新探测。' })
            : h(
                'div',
                { className: 'qa-table-frame' },
                h(
                  'div',
                  { className: 'qa-table-scroll' },
                  h(
                    'table',
                    { className: 'qa-table' },
                    h('thead', null, h('tr', null, h('th', null, '能力项'), h('th', null, '检测结果'), h('th', null, '状态'))),
                    h(
                      'tbody',
                      null,
                      rows.map((row) =>
                        h(
                          'tr',
                          { key: row.key },
                          h('td', null, row.label),
                          h('td', { className: 'qa-mono', title: row.copy ? '点击复制路径' : undefined, style: { wordBreak: 'break-all', cursor: row.copy ? 'pointer' : undefined }, onClick: row.copy ? () => copyText(row.copy as string) : undefined }, row.value),
                          h('td', null, h('span', { className: 'qa-badge ' + row.tone }, row.status)),
                        ),
                      ),
                    ),
                  ),
                ),
              ),
        ),
      ),
      h(
        'div',
        { className: 'qa-panel', id: 'qa-android-images' },
        h(
          'div',
          { className: 'qa-panel-head' },
          h('h3', null, 'Android 系统镜像'),
          h('span', { className: 'qa-hint' }, catalog === null
            ? '正在读取镜像目录…'
            : '稳定渠道 · ' + catalog.abi + ' · 磁盘剩余 ' + freeDiskText + ' · 已安装 ' + catalog.installed.length + ' 个'),
        ),
        h(
          'div',
          { className: 'qa-stack', style: { padding: '12px 16px' } },
          h(
            'div',
            { className: 'qa-row', style: { flexWrap: 'wrap' } },
            h(QaSeg, {
              value: imageTab,
              items: [
                { value: 'available', label: '可下载' },
                { value: 'installed', label: '已安装' },
                { value: 'all', label: '全部' },
              ],
              onChange: (value: 'available' | 'installed' | 'all') => setImageTab(value),
            }),
            h('input', {
              value: imageQuery,
              placeholder: '搜索 API 级别或镜像类型',
              style: { maxWidth: '240px' },
              onChange: (event: React.ChangeEvent<HTMLInputElement>) => setImageQuery(event.target.value),
            }),
            h(QaButton, { size: 'sm', onClick: () => images.reload() }, '刷新'),
          ),
          catalog !== null && catalog.hints.length > 0 ? h('div', { className: 'qa-hint' }, catalog.hints.join('；')) : null,
          imageNotice !== '' ? h('div', { className: 'qa-hint' }, imageNotice) : null,
          imageError !== '' ? h('div', { className: 'qa-field-err' }, imageError) : null,
          images.loading && catalog === null
            ? h(Empty, { text: '正在读取系统镜像目录…' })
            : catalog === null
              ? h(Empty, { text: '未能读取系统镜像目录', hint: '点「刷新」重试。' })
              : !catalog.sdkReady
                ? h(Empty, {
                    text: '尚未安装 Android 运行环境',
                    hint: '先安装 cmdline-tools、platform-tools 与 emulator，安装完成后回到本页下载系统镜像。',
                    action: h(QaButton, { size: 'sm', variant: 'primary', onClick: openInstall }, '先安装运行环境'),
                  })
                : visibleImages.length === 0
                  ? h(Empty, {
                      text: imageQuery.trim() !== '' ? '没有匹配的系统镜像' : '暂无可显示的系统镜像',
                      hint: imageQuery.trim() !== '' ? '尝试清空搜索关键词或切换筛选。' : '可点「刷新」重新拉取稳定渠道目录。',
                    })
                  : h(
                      'div',
                      { className: 'qa-table-frame' },
                      h(
                        'div',
                        { className: 'qa-table-scroll' },
                        h(
                          'table',
                          { className: 'qa-table' },
                          h('thead', null, h('tr', null, h('th', null, 'API'), h('th', null, '镜像类型'), h('th', null, 'ABI'), h('th', null, '占用'), h('th', null, '状态'), h('th', null, '操作'))),
                          h(
                            'tbody',
                            null,
                            visibleImages.map((image) => {
                              const rowBusy = imageJobActive && imageJob !== null && imageJob.imageId === image.id
                              const rowFailed = imageJob !== null && imageJob.imageId === image.id && imageJob.status === 'failed'
                              const usedBy = image.usedByAvds.length
                              return h(
                                'tr',
                                { key: image.id },
                                h('td', { className: 'qa-mono' }, 'API ' + image.apiLevel),
                                h('td', null, imageTagLabel(image.tag)),
                                h('td', { className: 'qa-mono' }, image.abi),
                                h('td', null, image.installed ? formatBytes(image.sizeBytes) : '按下载包计'),
                                h(
                                  'td',
                                  null,
                                  rowBusy && imageJob !== null
                                    ? h(
                                        'div',
                                        { style: { minWidth: '180px' } },
                                        h('div', { className: 'qa-progress-label' }, h('span', null, imageJob.message || '安装中'), h('span', { className: 'qa-mono' }, imageJob.percent + '%')),
                                        h('div', { className: 'qa-progress' }, h('div', { className: 'qa-progress-fill', style: { width: Math.max(2, Math.min(100, imageJob.percent)) + '%' } })),
                                      )
                                    : rowFailed
                                      ? h('span', { className: 'qa-field-err' }, '安装失败')
                                      : h('span', { className: 'qa-badge ' + (image.installed ? 'qa-badge-confirmed' : 'qa-badge-draft') }, image.installed ? '已安装' : '可下载'),
                                ),
                                h(
                                  'td',
                                  null,
                                  h(
                                    'div',
                                    { className: 'qa-table-actions' },
                                    rowBusy && imageJob !== null
                                      ? h(QaButton, { size: 'sm', disabled: imageBusy === imageJob.id, onClick: () => { void cancelImageJob() } }, '取消')
                                      : image.installed
                                        ? h(
                                            'div',
                                            { className: 'qa-table-actions' },
                                            h(QaButton, { size: 'sm', onClick: () => setImageDetail(image) }, '详情'),
                                            h(QaButton, { size: 'sm', variant: 'danger', disabled: imageBusy === image.id || usedBy > 0, title: usedBy > 0 ? '该镜像正被虚拟设备使用，请先删除或改配这些设备：' + image.usedByAvds.join('、') : '删除该镜像并释放磁盘空间', onClick: () => { void removeImage(image) } }, '删除'),
                                          )
                                        : h(QaButton, { size: 'sm', variant: 'primary', onClick: () => openImageInstall(image) }, '下载'),
                                  ),
                                ),
                              )
                            }),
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
          h('h3', null, '虚拟设备'),
          h('span', { className: 'qa-hint' }, avdCatalog === null
            ? '正在读取本机虚拟设备…'
            : '本机目录 ' + avdCatalog.avdHome + ' · 共 ' + avdItems.length + ' 个' + (avdCatalog.defaultAvd === null ? '' : ' · 默认 ' + avdCatalog.defaultAvd)),
        ),
        h(
          'div',
          { className: 'qa-stack', style: { padding: '12px 16px' } },
          h(
            'div',
            { className: 'qa-row', style: { flexWrap: 'wrap' } },
            h(QaSeg, {
              value: avdTab,
              items: [
                { value: 'all', label: '全部' },
                { value: 'running', label: '运行中' },
                { value: 'studio', label: '来自 Android Studio' },
              ],
              onChange: (value: 'all' | 'running' | 'studio') => setAvdTab(value),
            }),
            h('input', {
              value: avdQuery,
              placeholder: '搜索名称、镜像或机型',
              style: { maxWidth: '240px' },
              onChange: (event: React.ChangeEvent<HTMLInputElement>) => setAvdQuery(event.target.value),
            }),
            h(QaButton, { size: 'sm', onClick: reloadAvdSources }, '刷新'),
            h(QaButton, {
              size: 'sm',
              variant: 'primary',
              disabled: avdCatalog === null || !avdCatalog.sdkReady || installedImageItems.length === 0,
              title: avdCatalog !== null && !avdCatalog.sdkReady ? '请先安装 Android 运行环境' : installedImageItems.length === 0 ? '请先下载并安装系统镜像' : '创建虚拟设备',
              onClick: openAvdCreate,
            }, '创建虚拟设备'),
          ),
          avdCatalog !== null && avdCatalog.hints.length > 0 ? h('div', { className: 'qa-hint' }, avdCatalog.hints.join('；')) : null,
          avdNotice !== '' ? h('div', { className: 'qa-hint' }, avdNotice) : null,
          avdError !== '' ? h('div', { className: 'qa-field-err' }, avdError) : null,
          avds.loading && avdCatalog === null
            ? h(Empty, { text: '正在读取本机虚拟设备…' })
            : avdCatalog === null
              ? h(Empty, { text: '未能读取虚拟设备列表', hint: '点「刷新」重试。' })
              : !avdCatalog.sdkReady
                ? h(Empty, {
                    text: '尚未安装 Android 运行环境',
                    hint: '创建虚拟设备需要 avdmanager 与 emulator，请先安装运行环境。',
                    action: h(QaButton, { size: 'sm', variant: 'primary', onClick: openInstall }, '先安装运行环境'),
                  })
                : installedImageItems.length === 0
                  ? h(Empty, {
                      text: '还没有已安装的系统镜像',
                      hint: '虚拟设备必须基于已下载的系统镜像创建；请先在「Android 系统镜像」面板下载并安装镜像。',
                      action: h(QaButton, {
                        size: 'sm',
                        variant: 'primary',
                        onClick: () => document.getElementById('qa-android-images')?.scrollIntoView({ behavior: 'smooth', block: 'start' }),
                      }, '去下载系统镜像'),
                    })
                  : visibleAvds.length === 0
                    ? h(Empty, {
                        text: avdQuery.trim() !== '' ? '没有匹配的虚拟设备' : avdTab === 'running' ? '当前没有运行中的虚拟设备' : avdTab === 'studio' ? '没有来自 Android Studio 的虚拟设备' : '还没有虚拟设备',
                        hint: avdQuery.trim() !== '' ? '尝试清空搜索关键词或切换筛选。' : '点「创建虚拟设备」按向导创建第一个虚拟设备。',
                      })
                    : h(
                        'div',
                        { className: 'qa-table-frame' },
                        h(
                          'div',
                          { className: 'qa-table-scroll' },
                          h(
                            'table',
                            { className: 'qa-table' },
                            h('thead', null, h('tr', null, h('th', null, '名称'), h('th', null, '镜像'), h('th', null, '机型'), h('th', null, '内存 / 磁盘'), h('th', null, '来源'), h('th', null, '状态'), h('th', null, '操作'))),
                            h(
                              'tbody',
                              null,
                              visibleAvds.map((avd) =>
                                h(
                                  'tr',
                                  { key: avd.name },
                                  h(
                                    'td',
                                    null,
                                    h('div', { className: 'qa-row', style: { flexWrap: 'wrap' } },
                                      h('span', { className: 'qa-mono' }, avd.name),
                                      avd.isDefault ? h('span', { className: 'qa-badge qa-badge-confirmed' }, '默认') : null,
                                    ),
                                    h('div', { className: 'qa-hint qa-ellipsis', title: avd.path }, avd.path),
                                    avdSessionHint(avd.name) === null ? null : h('div', { className: 'qa-hint qa-mono' }, avdSessionHint(avd.name)),
                                  ),
                                  h('td', { title: avd.imageId ?? undefined }, avdImageLabel(avd)),
                                  h('td', { className: 'qa-mono' }, avd.deviceProfile ?? '—'),
                                  h('td', { className: 'qa-mono' }, (avd.ramMb === null ? '—' : avd.ramMb + ' MB') + ' / ' + (avd.diskGb === null ? '—' : avd.diskGb + ' GB')),
                                  h('td', null, h('span', { className: 'qa-badge ' + (avd.source === 'plugin' ? 'qa-badge-draft' : 'qa-badge-confirmed') }, avdSourceLabel(avd.source))),
                                  h('td', null,
                                    h('span', { className: 'qa-badge ' + avdRuntimeTone(avd) }, avdRuntimeLabel(avd)),
                                    avdJobActive && avdJob !== null && avdJob.avdName === avd.name && avdJob.stage === 'booting'
                                      ? h('div', { className: 'qa-hint qa-mono' }, avdJob.percent + '%')
                                      : null,
                                  ),
                                  h(
                                    'td',
                                    null,
                                    h(
                                      'div',
                                      { className: 'qa-table-actions' },
                                      avdRunning(avd)
                                        ? h(QaButton, {
                                            size: 'sm',
                                            variant: 'danger',
                                            disabled: avdBusy !== '' || (avdJobActive && avdJob !== null && avdJob.avdName === avd.name),
                                            title: '停止该虚拟设备并清理 adb 会话',
                                            onClick: () => { void stopAvd(avd.name) },
                                          }, '停止')
                                        : h(QaButton, {
                                            size: 'sm',
                                            variant: 'primary',
                                            disabled: avdBusy !== '' || !ready,
                                            title: ready ? '启动该虚拟设备并等待开机完成' : '请先安装 Android 运行环境',
                                            onClick: () => { void startAvd(avd) },
                                          }, avdJobActive && avdJob !== null && avdJob.avdName === avd.name ? '启动中…' : '启动'),
                                      h(QaButton, {
                                        size: 'sm',
                                        disabled: avdLogBusy === avd.name,
                                        title: '查看该虚拟设备最近一次启动日志',
                                        onClick: () => { void openAvdLog(avd.name) },
                                      }, avdLogBusy === avd.name ? '日志…' : '日志'),
                                      avd.isDefault
                                        ? null
                                        : h(QaButton, { size: 'sm', disabled: avdBusy !== '', onClick: () => { void setAvdDefault(avd) } }, '设为默认'),
                                      h(QaButton, {
                                        size: 'sm',
                                        disabled: avdRunning(avd) || avdBusy !== '',
                                        title: avdRunning(avd) ? '虚拟设备运行中，请先停止后再改名' : '重命名该虚拟设备',
                                        onClick: () => { setAvdError(''); setAvdRenameName(avd.name); setAvdRenameTarget(avd) },
                                      }, '改名'),
                                      h(QaButton, {
                                        size: 'sm',
                                        variant: 'danger',
                                        disabled: avdRunning(avd) || avdBusy !== '',
                                        title: avdRunning(avd) ? '虚拟设备运行中，请先停止后再删除' : '删除该虚拟设备及其数据分区',
                                        onClick: () => { void removeAvd(avd) },
                                      }, '删除'),
                                    ),
                                  ),
                                ),
                              ),
                            ),
                          ),
                        ),
                      ),
        ),
      ),
      h(
        'div',
        { className: 'qa-panel' },
        h('div', { className: 'qa-panel-head' }, h('h3', null, '测试环境'), h('span', { className: 'qa-hint' }, `${envItems.length} 个环境`)),
        envs.loading
          ? h(Empty, { text: '加载中…' })
          : envItems.length === 0
            ? h(Empty, {
                text: '还没有配置测试环境',
                hint: '测试环境由接口自动化模块统一维护；配置 Base URL 与变量后，APP 用例可在该环境上执行。',
                action: h(QaNavButton, { moduleId: 'api', pageId: 'environments', variant: 'primary' }, '去环境管理'),
              })
            : h(
                'table',
                { className: 'qa-table' },
                h('thead', null, h('tr', null, h('th', null, '编号'), h('th', null, '名称'), h('th', null, 'Base URL'), h('th', null, '变量'), h('th', null, '更新时间'))),
                h(
                  'tbody',
                  null,
                  envItems.map((env) =>
                    h(
                      'tr',
                      { key: env.id },
                      h('td', { className: 'qa-mono' }, env.id),
                      h('td', { className: 'qa-ellipsis', title: env.name }, env.name),
                      h('td', { className: 'qa-mono qa-ellipsis', title: env.baseUrl }, env.baseUrl || '—'),
                      h('td', { className: 'qa-mono' }, `${env.variables.length} 项`),
                      h('td', { className: 'qa-hint' }, nowText(env.updatedAt)),
                    ),
                  ),
                ),
              ),
      ),
      h(
        'div',
        { className: 'qa-panel' },
        h('div', { className: 'qa-panel-head' }, h('h3', null, '模拟器与设备'), h('span', { className: 'qa-hint' }, deviceItems.length + ' 台已登记 · ' + sessionItems.length + ' 台模拟器运行中')),
        devices.loading && sessionItems.length === 0
          ? h(Empty, { text: '加载中…' })
          : deviceItems.length === 0 && sessionItems.length === 0
            ? h(Empty, {
                text: '还没有登记移动设备，也没有运行中的模拟器',
                hint: '先到设备管理检测 adb 环境或手动登记设备；也可以在虚拟设备列表中点「启动」，开机后会自动出现在这里。',
                action: h(QaNavButton, { moduleId: 'app', pageId: 'devices', variant: 'primary' }, '去设备管理'),
              })
            : h(
                'table',
                { className: 'qa-table' },
                h('thead', null, h('tr', null, h('th', null, '名称'), h('th', null, '平台'), h('th', null, '序列号'), h('th', null, '状态'), h('th', null, '操作'))),
                h(
                  'tbody',
                  null,
                  deviceItems.map((device) =>
                    h(
                      'tr',
                      { key: device.id },
                      h('td', { className: 'qa-ellipsis', title: device.name }, device.name),
                      h('td', null, device.platform === 'ios' ? 'iOS' : 'Android'),
                      h('td', { className: 'qa-mono' }, device.serial || '—'),
                      h('td', null, h('span', { className: 'qa-badge ' + (DEVICE_STATE_CLASS[device.status] ?? 'qa-badge-draft') }, DEVICE_STATUS_LABEL[device.status] ?? device.status)),
                      h(
                        'td',
                        null,
                        h(
                          'div',
                          { className: 'qa-table-actions' },
                          h(
                            QaButton,
                            { size: 'sm', onClick: () => requestPageAction('app', 'device-workbench', 'select-device', { deviceId: device.id }) },
                            '在工作台使用',
                          ),
                        ),
                      ),
                    ),
                  ),
                  sessionItems.map((session) =>
                    h(
                      'tr',
                      { key: 'session:' + session.name },
                      h('td', null,
                        h('div', { className: 'qa-row', style: { flexWrap: 'wrap' } },
                          h('span', null, session.name),
                          h('span', { className: 'qa-badge qa-badge-draft' }, '模拟器'),
                        ),
                        h('div', { className: 'qa-hint' }, '临时设备 · 未登记'),
                      ),
                      h('td', null, 'Android'),
                      h('td', { className: 'qa-mono' }, session.serial ?? '—'),
                      h('td', null,
                        h('span', { className: 'qa-badge ' + sessionStateTone(session) }, '模拟器 · ' + sessionStateLabel(session)),
                        session.warning === null ? null : h('div', { className: 'qa-hint' }, session.warning),
                      ),
                      h('td', null,
                        h('div', { className: 'qa-table-actions' },
                          h(QaButton, { size: 'sm', disabled: session.serial === null, onClick: () => requestPageAction('app', 'device-workbench', 'select-device', { emulatorSerial: session.serial ?? '' }) }, '在工作台使用'),
                          h(QaButton, { size: 'sm', variant: 'danger', disabled: avdBusy !== '', onClick: () => { void stopAvd(session.name) } }, '停止'),
                          h(QaButton, { size: 'sm', disabled: avdLogBusy === session.name, onClick: () => { void openAvdLog(session.name) } }, '日志'),
                        ),
                      ),
                    ),
                  ),
                ),
              ),
      ),
      h(
        'div',
        { className: 'qa-panel' },
        h('div', { className: 'qa-panel-head' }, h('h3', null, '模拟器运行会话'), h('span', { className: 'qa-hint' }, sessionItems.length === 0 ? '暂无运行中的模拟器' : sessionItems.length + ' 台模拟器进程')),
        sessions.loading && sessionItems.length === 0
          ? h(Empty, { text: '加载中…' })
          : sessionItems.length === 0
            ? h(Empty, {
                text: '当前没有运行中的模拟器',
                hint: '在上方虚拟设备列表中点「启动」，开机完成后会在这里显示 adb 连接状态、启动耗时与日志入口。',
              })
            : h(
                'table',
                { className: 'qa-table' },
                h('thead', null, h('tr', null, h('th', null, '名称'), h('th', null, '序列号'), h('th', null, '状态'), h('th', null, '启动耗时'), h('th', null, '操作'))),
                h(
                  'tbody',
                  null,
                  sessionItems.map((session) =>
                    h(
                      'tr',
                      { key: 'live:' + session.name },
                      h('td', null,
                        h('span', { className: 'qa-mono' }, session.name),
                        session.warning === null ? null : h('div', { className: 'qa-hint' }, session.warning),
                      ),
                      h('td', { className: 'qa-mono' }, session.serial ?? '—'),
                      h('td', null, h('span', { className: 'qa-badge ' + sessionStateTone(session) }, sessionStateLabel(session))),
                      h('td', { className: 'qa-mono' }, elapsedText(session.elapsedMs)),
                      h('td', null,
                        h('div', { className: 'qa-table-actions' },
                          h(QaButton, { size: 'sm', disabled: avdLogBusy === session.name, onClick: () => { void openAvdLog(session.name) } }, '日志'),
                          h(QaButton, { size: 'sm', variant: 'danger', disabled: avdBusy !== '', onClick: () => { void stopAvd(session.name) } }, session.state === 'orphan' ? '强制结束' : '停止'),
                        ),
                      ),
                    ),
                  ),
                ),
              ),
      ),
      licenseOpen
        ? h(
            QaModal,
            {
              title: '安装 Android 运行环境',
              description: '将下载官方 Android 命令行工具、platform-tools 与模拟器（约 1.2 GB），安装到插件自管目录；安装需要 JDK 17 及以上版本，并会代表你接受 Android SDK 许可协议。',
              onClose: () => { if (!installing) { setLicenseOpen(false); setLicenseChecked(false) } },
              footer: h(
                'div',
                { className: 'qa-row', style: { justifyContent: 'flex-end' } },
                h(QaButton, { disabled: installing, onClick: () => { setLicenseOpen(false); setLicenseChecked(false) } }, '取消'),
                h(QaButton, { variant: 'primary', disabled: !licenseChecked || installing, onClick: () => { void startInstall() } }, installing ? '正在启动…' : '开始安装'),
              ),
            },
            h(
              'div',
              { className: 'qa-stack' },
              h('div', { className: 'qa-kv' }, h('span', null, 'SDK 目录'), h('span', { className: 'qa-mono', style: { wordBreak: 'break-all' } }, info?.sdk.root ?? '—')),
              h('div', { className: 'qa-kv' }, h('span', null, 'Java'), h('span', { className: 'qa-mono', style: { wordBreak: 'break-all' } }, info?.java.path ?? '—')),
              h('div', { className: 'qa-kv' }, h('span', null, '下载来源'), h('span', { className: 'qa-mono' }, 'dl.google.com/android/repository')),
              installError ? h('div', { className: 'qa-field-err' }, installError) : null,
              h(
                'label',
                { className: 'qa-check' },
                h('input', { type: 'checkbox', checked: licenseChecked, onChange: (event: React.ChangeEvent<HTMLInputElement>) => setLicenseChecked(event.target.checked) }),
                h('span', null, '我已阅读并同意 Android SDK 许可协议，并确认安装会占用约 1.2 GB 磁盘空间'),
              ),
            ),
          )
        : null,
      jobOpen && job
        ? h(
            Drawer,
            {
              title: '安装 Android 运行环境',
              subtitle: job.id + ' · ' + jobStatusLabel(job.status),
              wide: true,
              onClose: () => setJobOpen(false),
              footer: h(
                'div',
                { className: 'qa-row', style: { justifyContent: 'flex-end' } },
                h(QaButton, { disabled: jobTerminal, onClick: () => { void cancelInstall() } }, jobTerminal ? '已结束' : '取消安装'),
                h(QaButton, { variant: 'primary', onClick: () => setJobOpen(false) }, '关闭'),
              ),
            },
            h(
              'div',
              { className: 'qa-stack' },
              h(
                'div',
                { className: 'qa-progress-row' },
                h('div', { className: 'qa-progress-label' }, h('span', null, job.message || '准备中…'), h('span', { className: 'qa-mono' }, job.percent + '%')),
                h('div', { className: 'qa-progress' }, h('div', { className: 'qa-progress-fill', style: { width: Math.max(2, Math.min(100, job.percent)) + '%' } })),
              ),
              h(
                'div',
                { className: 'qa-stack', style: { gap: 6 } },
                job.stages.map((stage) =>
                  h(
                    'div',
                    { key: stage.key, className: 'qa-row', style: { justifyContent: 'space-between' } },
                    h('span', null, stage.label),
                    h('span', { className: 'qa-badge ' + stageTone(stage.status) }, stageLabel(stage.status)),
                  ),
                ),
              ),
              job.error ? h('div', { className: 'qa-field-err' }, job.error) : null,
              h(DrawerSection, { title: '安装日志' }, h('pre', { className: 'qa-code' }, job.logs.length > 0 ? job.logs.join('\n') : '（暂无日志）')),
            ),
          )
        : null,
      imageInstallTarget
        ? h(
            QaModal,
            {
              title: '下载 Android 系统镜像',
              description: '将从 dl.google.com 下载系统镜像并安装到插件自管 SDK 目录；下载期间可在列表行内查看进度或取消。',
              onClose: () => { if (!imageStarting) { setImageInstallTarget(null); setImageLicenseChecked(false); setImageStartError('') } },
              footer: h(
                'div',
                { className: 'qa-row', style: { justifyContent: 'flex-end' } },
                h(QaButton, { disabled: imageStarting, onClick: () => { setImageInstallTarget(null); setImageLicenseChecked(false); setImageStartError('') } }, '取消'),
                h(QaButton, { variant: 'primary', disabled: !imageLicenseChecked || imageStarting, onClick: () => { void startImageInstall() } }, imageStarting ? '正在启动…' : '开始下载'),
              ),
            },
            h(
              'div',
              { className: 'qa-stack' },
              h('div', { className: 'qa-kv' }, h('span', null, '镜像'), h('span', null, imageInstallTarget.displayName)),
              h('div', { className: 'qa-kv' }, h('span', null, '镜像标识'), h('span', { className: 'qa-mono', style: { wordBreak: 'break-all' } }, imageInstallTarget.id)),
              h('div', { className: 'qa-kv' }, h('span', null, 'ABI'), h('span', { className: 'qa-mono' }, imageInstallTarget.abi)),
              h('div', { className: 'qa-kv' }, h('span', null, '预计占用'), h('span', null, imageInstallTarget.sizeBytes === null ? '约 1–2 GB（以下载包为准）' : formatBytes(imageInstallTarget.sizeBytes))),
              h('div', { className: 'qa-kv' }, h('span', null, '磁盘剩余'), h('span', null, freeDiskText)),
              h('div', { className: 'qa-kv' }, h('span', null, '安装路径'), h('span', { className: 'qa-mono', style: { wordBreak: 'break-all' } }, catalog === null ? '—' : catalog.sdkRoot + '/' + imageInstallTarget.id.split(';').join('/'))),
              imageStartError ? h('div', { className: 'qa-field-err' }, imageStartError) : null,
              h(
                'label',
                { className: 'qa-check' },
                h('input', { type: 'checkbox', checked: imageLicenseChecked, onChange: (event: React.ChangeEvent<HTMLInputElement>) => setImageLicenseChecked(event.target.checked) }),
                h('span', null, '我已阅读并同意 Android SDK 许可协议，并确认下载会占用磁盘空间'),
              ),
            ),
          )
        : null,
      imageDetail
        ? h(
            Drawer,
            {
              title: '系统镜像详情',
              subtitle: imageDetail.displayName + ' · API ' + imageDetail.apiLevel,
              onClose: () => setImageDetail(null),
              footer: h(
                'div',
                { className: 'qa-row', style: { justifyContent: 'flex-end' } },
                h(QaButton, { disabled: imageDetail.usedByAvds.length > 0 || imageBusy === imageDetail.id, title: imageDetail.usedByAvds.length > 0 ? '该镜像正被虚拟设备使用' : undefined, variant: 'danger', onClick: () => { void removeImage(imageDetail) } }, imageBusy === imageDetail.id ? '删除中…' : '删除镜像'),
                h(QaButton, { variant: 'primary', onClick: () => setImageDetail(null) }, '关闭'),
              ),
            },
            h(
              'div',
              { className: 'qa-stack' },
              h('div', { className: 'qa-kv' }, h('span', null, '镜像标识'), h('span', { className: 'qa-mono', style: { wordBreak: 'break-all' } }, imageDetail.id)),
              h('div', { className: 'qa-kv' }, h('span', null, '镜像类型'), h('span', null, imageTagLabel(imageDetail.tag) + ' · ' + imageDetail.abi)),
              h('div', { className: 'qa-kv' }, h('span', null, '安装路径'), h('span', { className: 'qa-mono', style: { wordBreak: 'break-all' } }, imageDetail.installPath ?? '—')),
              h('div', { className: 'qa-kv' }, h('span', null, '磁盘占用'), h('span', null, formatBytes(imageDetail.sizeBytes))),
              h('div', { className: 'qa-kv' }, h('span', null, '安装时间'), h('span', null, imageDetail.installedAt === null ? '—' : nowText(imageDetail.installedAt))),
              h(
                DrawerSection,
                { title: '使用该镜像的虚拟设备' },
                imageDetail.usedByAvds.length === 0
                  ? h('p', { className: 'qa-hint' }, '当前没有虚拟设备引用该镜像，可安全删除。')
                  : h('ul', null, imageDetail.usedByAvds.map((name) => h('li', { key: name, className: 'qa-mono' }, name))),
              ),
            ),
          )
        : null,
      imageJobOpen && imageJob
        ? h(
            Drawer,
            {
              title: '下载 Android 系统镜像',
              subtitle: imageJob.id + ' · ' + imageJob.imageId,
              wide: true,
              onClose: () => setImageJobOpen(false),
              footer: h(
                'div',
                { className: 'qa-row', style: { justifyContent: 'flex-end' } },
                h(QaButton, { disabled: !imageJobActive || imageBusy === imageJob.id, onClick: () => { void cancelImageJob() } }, imageJobActive ? '取消下载' : '已结束'),
                h(QaButton, { variant: 'primary', onClick: () => setImageJobOpen(false) }, '关闭'),
              ),
            },
            h(
              'div',
              { className: 'qa-stack' },
              h(
                'div',
                { className: 'qa-progress-row' },
                h('div', { className: 'qa-progress-label' }, h('span', null, imageJob.message || '准备中…'), h('span', { className: 'qa-mono' }, imageJob.percent + '%')),
                h('div', { className: 'qa-progress' }, h('div', { className: 'qa-progress-fill', style: { width: Math.max(2, Math.min(100, imageJob.percent)) + '%' } })),
              ),
              imageJob.error ? h('div', { className: 'qa-field-err' }, imageJob.error) : null,
              h(DrawerSection, { title: '下载日志' }, h('pre', { className: 'qa-code' }, imageJob.logs.length > 0 ? imageJob.logs.join('\n') : '（暂无日志）')),
            ),
          )
        : null,
      avdCreateOpen
        ? h(
            QaModal,
            {
              title: '创建虚拟设备',
              description: '按向导填写名称、选择系统镜像与机型资源；创建过程调用官方 avdmanager，完成后立即出现在列表中。',
              onClose: () => { if (avdBusy !== 'create') setAvdCreateOpen(false) },
              footer: h(
                'div',
                { className: 'qa-row', style: { justifyContent: 'space-between', alignItems: 'center', gap: 12, flexWrap: 'wrap' } },
                h('span', { className: 'qa-hint' }, '第 ' + (avdCreateStep + 1) + ' / 3 步'),
                h(
                  'div',
                  { className: 'qa-row', style: { flexWrap: 'wrap' } },
                  h(QaButton, { disabled: avdBusy === 'create' || avdCreateStep === 0, onClick: () => setAvdCreateStep(avdCreateStep - 1) }, '上一步'),
                  avdCreateStep < 2
                    ? h(QaButton, {
                        variant: 'primary',
                        disabled: avdBusy === 'create' || (avdCreateStep === 0 && (avdName === '' || avdNameError !== '')) || (avdCreateStep === 1 && (avdImageId === '' || avdProfile === '')),
                        onClick: () => { setAvdFormError(''); setAvdCreateStep(avdCreateStep + 1) },
                      }, '下一步')
                    : h(QaButton, { variant: 'primary', disabled: avdBusy === 'create', onClick: () => { void createAvd() } }, avdBusy === 'create' ? '创建中…' : '创建虚拟设备'),
                  h(QaButton, { disabled: avdBusy === 'create', onClick: () => setAvdCreateOpen(false) }, '取消'),
                ),
              ),
            },
            h(
              'div',
              { className: 'qa-stack' },
              avdCreateStep === 0
                ? h(
                    'div',
                    { className: 'qa-stack' },
                    h(Field, { label: '虚拟设备名称' }, h('input', {
                      value: avdName,
                      placeholder: '例如 E2E_AVD_110',
                      className: avdName !== '' && avdNameError !== '' ? 'qa-input-err' : undefined,
                      onChange: (event: React.ChangeEvent<HTMLInputElement>) => setAvdName(event.target.value),
                    })),
                    avdName !== '' && avdNameError !== ''
                      ? h('div', { className: 'qa-field-err' }, avdNameError)
                      : h('p', { className: 'qa-hint' }, '名称仅允许字母、数字、点、下划线与短横线，长度 1–48 个字符；会作为 AVD 的 AvdId 与 ~/.android/avd 下的文件名。'),
                  )
                : null,
              avdCreateStep === 1
                ? h(
                    'div',
                    { className: 'qa-stack' },
                    h(Field, { label: '系统镜像（仅已安装）' }, h(QaSelect, {
                      value: avdImageId,
                      onChange: (event: React.ChangeEvent<HTMLSelectElement>) => setAvdImageId(event.target.value),
                    }, installedImageItems.map((image) => h('option', { key: image.id, value: image.id }, 'API ' + image.apiLevel + ' · ' + imageTagLabel(image.tag) + ' · ' + image.abi)))),
                    h(Field, { label: '机型档案' }, avdProfiles.length === 0
                      ? h('div', { className: 'qa-hint' }, '正在读取机型档案…')
                      : h(QaSelect, {
                          value: avdProfile,
                          onChange: (event: React.ChangeEvent<HTMLSelectElement>) => setAvdProfile(event.target.value),
                        }, avdProfiles.map((profile) => h('option', { key: profile.id, value: profile.id }, profile.label)))),
                    h('div', { className: 'qa-row', style: { flexWrap: 'wrap', gap: 12 } },
                      h(Field, { label: '内存' }, h(QaSelect, {
                        value: String(avdRam),
                        onChange: (event: React.ChangeEvent<HTMLSelectElement>) => setAvdRam(Number(event.target.value)),
                      }, [2048, 4096, 6144, 8192].map((value) => h('option', { key: value, value: String(value) }, value + ' MB')))),
                      h(Field, { label: '数据分区' }, h(QaSelect, {
                        value: String(avdDisk),
                        onChange: (event: React.ChangeEvent<HTMLSelectElement>) => setAvdDisk(Number(event.target.value)),
                      }, [2, 4, 8].map((value) => h('option', { key: value, value: String(value) }, value + ' GB')))),
                    ),
                    h('p', { className: 'qa-hint' }, '机型档案来自 avdmanager list device；内存与数据分区会写入 AVD 的 config.ini，并可在列表中核对。'),
                  )
                : null,
              avdCreateStep === 2
                ? h(
                    'div',
                    { className: 'qa-stack' },
                    h('div', { className: 'qa-kv' }, h('span', null, '名称'), h('span', { className: 'qa-mono' }, avdName.trim())),
                    h('div', { className: 'qa-kv' }, h('span', null, '系统镜像'), h('span', { className: 'qa-mono', style: { wordBreak: 'break-all' } }, avdImageId)),
                    h('div', { className: 'qa-kv' }, h('span', null, '机型档案'), h('span', { className: 'qa-mono' }, avdProfile)),
                    h('div', { className: 'qa-kv' }, h('span', null, '内存 / 数据分区'), h('span', null, avdRam + ' MB / ' + avdDisk + ' GB')),
                    h('div', { className: 'qa-kv' }, h('span', null, '创建位置'), h('span', { className: 'qa-mono', style: { wordBreak: 'break-all' } }, avdCatalog === null ? '—' : avdCatalog.avdHome + '/' + avdName.trim() + '.avd')),
                    h('p', { className: 'qa-hint' }, '确认后将调用 avdmanager 创建虚拟设备并写入资源参数；失败会自动清理半成品目录。'),
                  )
                : null,
              avdFormError !== '' ? h('div', { className: 'qa-field-err' }, avdFormError) : null,
            ),
          )
        : null,
      avdRenameTarget
        ? h(
            QaModal,
            {
              title: '重命名虚拟设备',
              description: '改名会同步重命名 AVD 的 .ini 与数据目录，并更新 AvdId；运行中的设备需先停止。',
              onClose: () => { if (avdBusy !== 'rename') setAvdRenameTarget(null) },
              footer: h(
                'div',
                { className: 'qa-row', style: { justifyContent: 'flex-end' } },
                h(QaButton, { disabled: avdBusy === 'rename', onClick: () => setAvdRenameTarget(null) }, '取消'),
                h(QaButton, { variant: 'primary', disabled: avdBusy === 'rename' || avdRenameName.trim() === '' || avdRenameError !== '', onClick: () => { void submitAvdRename() } }, avdBusy === 'rename' ? '保存中…' : '保存'),
              ),
            },
            h(
              'div',
              { className: 'qa-stack' },
              h('div', { className: 'qa-kv' }, h('span', null, '当前名称'), h('span', { className: 'qa-mono' }, avdRenameTarget.name)),
              h(Field, { label: '新名称' }, h('input', {
                value: avdRenameName,
                className: avdRenameName.trim() !== '' && avdRenameError !== '' ? 'qa-input-err' : undefined,
                onChange: (event: React.ChangeEvent<HTMLInputElement>) => setAvdRenameName(event.target.value),
              })),
              avdRenameName.trim() !== '' && avdRenameError !== ''
                ? h('div', { className: 'qa-field-err' }, avdRenameError)
                : h('p', { className: 'qa-hint' }, '名称仅允许字母、数字、点、下划线与短横线，长度 1–48 个字符。'),
            ),
          )
        : null,
      avdJobOpen && avdJob
        ? h(
            Drawer,
            {
              title: avdJob.kind === 'avd-start' ? '启动虚拟设备' : '停止虚拟设备',
              subtitle: avdJob.id + ' · ' + avdJob.avdName,
              wide: true,
              onClose: () => setAvdJobOpen(false),
              footer: h(
                'div',
                { className: 'qa-row', style: { justifyContent: 'flex-end' } },
                h(QaButton, { disabled: !avdJobActive, onClick: () => { void cancelAvdJob() } }, avdJobActive ? '取消启动' : '已结束'),
                h(QaButton, { variant: 'primary', onClick: () => setAvdJobOpen(false) }, '关闭'),
              ),
            },
            h(
              'div',
              { className: 'qa-stack' },
              h(
                'div',
                { className: 'qa-progress-row' },
                h('div', { className: 'qa-progress-label' }, h('span', null, avdJob.message || '准备中…'), h('span', { className: 'qa-mono' }, avdJob.percent + '%')),
                h('div', { className: 'qa-progress' }, h('div', { className: 'qa-progress-fill', style: { width: Math.max(2, Math.min(100, avdJob.percent)) + '%' } })),
              ),
              avdJob.serial === null ? null : h('div', { className: 'qa-kv' }, h('span', null, 'adb 序列号'), h('span', { className: 'qa-mono' }, avdJob.serial)),
              avdJob.logPath === null ? null : h('div', { className: 'qa-kv' }, h('span', null, '启动日志'), h('span', { className: 'qa-mono', style: { wordBreak: 'break-all' } }, avdJob.logPath)),
              avdJob.error ? h('div', { className: 'qa-field-err' }, avdJob.error) : null,
              h(DrawerSection, { title: '任务日志' }, h('pre', { className: 'qa-code' }, avdJob.logs.length > 0 ? avdJob.logs.join('\n') : '（暂无日志）')),
            ),
          )
        : null,
      avdLogTarget
        ? h(
            Drawer,
            {
              title: '启动日志 · ' + avdLogTarget.name,
              subtitle: avdLogTarget.path,
              wide: true,
              onClose: () => setAvdLogTarget(null),
              footer: h('div', { className: 'qa-row', style: { justifyContent: 'flex-end' } }, h(QaButton, { variant: 'primary', onClick: () => setAvdLogTarget(null) }, '关闭')),
            },
            h('pre', { className: 'qa-code' }, avdLogTarget.tail.trim() === '' ? '（日志为空）' : avdLogTarget.tail),
          )
        : null,
      guideOpen && info
        ? h(
            Drawer,
            {
              title: '安装指引',
              subtitle: '准备 JDK 17+，或复用本机已有的 Android SDK',
              wide: true,
              onClose: () => setGuideOpen(false),
            },
            h(
              'div',
              { className: 'qa-stack' },
              h(
                DrawerSection,
                { title: '第 1 步：准备 JDK 17 及以上版本' },
                h('p', { className: 'qa-hint' }, 'Android 命令行工具需要 JDK 17 及以上版本。若本机默认 java 版本过低，可安装 Homebrew openjdk@21，或在下方「检测到的 JDK」中直接选择一个使用。'),
                h('pre', { className: 'qa-code' }, 'brew install openjdk@21\nexport JAVA_HOME="$(brew --prefix openjdk@21)"'),
                info.javaCandidates.length === 0
                  ? h('div', { className: 'qa-hint' }, '未检测到任何 JDK；安装 openjdk@21 后点「刷新」重新探测。')
                  : h(
                      'div',
                      { className: 'qa-stack', style: { gap: 8 } },
                      info.javaCandidates.map((candidate) =>
                        h(
                          'div',
                          { key: candidate.path, className: 'qa-row', style: { justifyContent: 'space-between', gap: 12, flexWrap: 'wrap' } },
                          h('span', { className: 'qa-mono', style: { wordBreak: 'break-all', flex: '1 1 320px' } }, (candidate.compatible ? '可用' : '版本过低') + ' · ' + candidate.version + ' · ' + candidate.path),
                          h(QaButton, { size: 'sm', disabled: !candidate.compatible || prefBusy === candidate.path, onClick: () => { void useJava(candidate) } }, prefBusy === candidate.path ? '保存中…' : candidate.compatible ? '使用该 JDK' : '版本过低'),
                        ),
                      ),
                    ),
              ),
              h(
                DrawerSection,
                { title: '第 2 步：复用已有 Android SDK（可选）' },
                h('p', { className: 'qa-hint' }, '若本机已通过 Android Studio 安装 SDK，插件会自动复用（优先检测 ~/Library/Android/sdk）；也可通过环境变量 QA_ANDROID_SDK_ROOT、ANDROID_HOME 或 ANDROID_SDK_ROOT 指定 SDK 根目录后重启宿主。插件自管目录为 ~/.cache/dsh-qa-suite/android-sdk。'),
              ),
              h(
                DrawerSection,
                { title: '第 3 步：开始安装' },
                h('p', { className: 'qa-hint' }, '回到「运行环境能力」面板点「安装运行环境」，确认许可后自动下载 cmdline-tools、platform-tools 与 emulator，并实时展示进度；可在任务抽屉中取消，取消后会清理未完成的半成品。'),
              ),
            ),
          )
        : null,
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
        h(StatCard, { label: '关联套件', value: suites.data?.items.length ?? 0, hint: '平台已创建的测试套件总数' }),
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
    AppDeviceWorkbenchPage,
    AppEnvSimulatorPage,
  }
}
