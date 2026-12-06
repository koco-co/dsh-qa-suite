/**
 * dsh-testpilot APP 自动化概览与报告（回归批次、测试报告、覆盖率与快速开始）。
 */
import type { ClientKit } from '../../kit.js'
import type { AppFlowItem, AppScriptItem, DeviceItem, SuiteItem } from './types.js'

export function createAppOverviewSection(kit: ClientKit) {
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
        h('div', { className: 'qa-panel-head' }, h('h3', null, '回归批次'), h('span', { className: 'qa-hint' }, '真机批量执行将在接入 Appium 后开放')),
        batches.length === 0
          ? h(Empty, {
              text: '还没有可回归的 APP 批次',
              hint: '先到「串行套件」把多个 APP 脚本编排成一个批次。',
              action: h(QaNavButton, { moduleId: 'app', pageId: 'serial-suites', variant: 'primary' }, '去编排套件'),
            })
          : h(
              'table',
              { className: 'qa-table' },
              h('thead', null, h('tr', null, h('th', null, '批次'), h('th', null, '名称'), h('th', null, '脚本数'), h('th', null, '在线设备'), h('th', null, '状态', h(QaInfoTip, { text: '接入 Appium 执行能力后，将在此回传批次状态（待执行 / 执行中 / 通过 / 失败 / 已取消）；未执行前显示 —。' })), h('th', null, '操作'))),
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
      h('p', { className: 'qa-hint' }, '接入 Appium 与在线设备后，这里将展示各批次的实际执行结果与通过率。'),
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
        h(StatCard, { label: '执行记录', value: '0', hint: '接入 Appium 真机执行后产生' }),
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
              h('thead', null, h('tr', null, h('th', null, '编号'), h('th', null, '脚本'), h('th', null, '平台'), h('th', null, '所属套件'), h('th', null, '执行状态', h(QaInfoTip, { text: '接入 Appium 执行能力后，这里将显示每次运行的通过或失败状态；未执行前显示 —。' })))),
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

  return { AppRegressionsPage, AppReportsPage, AppCoveragePage, AppQuickstartPage }
}
