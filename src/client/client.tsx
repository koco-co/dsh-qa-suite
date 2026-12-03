/**
 * qa-suite client：DSH Web GUI 内的「测试工作台」单入口。
 *
 * 单文件产物：ModuleLoader factory 内 require('react')，不打包 React。
 * IA：左侧栏只注册一个入口；主面板顶部为模块菜单（测试管理 / 接口自动化 /
 *     web自动化测试 / App自动化 / 性能测试 / 数据库测试 / 缺陷管理 / 设置），
 *     左侧子菜单随激活模块切换；模块与子菜单显隐由 /qa/api/settings 持久化。
 * 数据来自 /qa/api（loopback + 本机令牌）。
 */

interface QaModuleLoader {
  load(mod: { id: string; factory: (req: (id: string) => unknown) => unknown }): void
}

declare global {
  interface Window {
    __ModuleLoader__: QaModuleLoader
  }
}

window.__ModuleLoader__.load({
  id: 'dsh-qa-suite',
  factory(req) {
    const React = req('react') as typeof import('react')
    const { useEffect, useState, useCallback } = React
    const rawH = React.createElement
    const h = ((type: any, props: any, ...children: any[]) => {
      if (type === 'form' && props) {
        const origSubmit = props.onSubmit
        const wrappedSubmit = (event: React.FormEvent<HTMLFormElement>): void => {
          const formEl = event.currentTarget
          formEl.querySelectorAll('.qa-auto-field-err').forEach((n) => n.remove())
          formEl.querySelectorAll('.qa-input-err').forEach((n) => n.classList.remove('qa-input-err'))
          const requiredEls = Array.from(formEl.querySelectorAll('input[required], textarea[required], select[required]')) as Array<HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement>
          let firstInvalid: HTMLElement | null = null
          for (const el of requiredEls) {
            if (el.disabled) continue
            if (String(el.value ?? '').trim() === '') {
              const targetVisual = el.closest('.qa-select-wrap')?.querySelector('.qa-select-trigger') as HTMLElement | null
              const errTarget = targetVisual ?? el
              errTarget.classList.add('qa-input-err')
              const fieldWrap = el.closest('.qa-field') ?? el.closest('label') ?? el.parentElement
              const labelText = fieldWrap?.querySelector('label')?.textContent?.replace(/[（(].*?[）)]/g, '').trim() || el.getAttribute('aria-label') || '此项'
              const errDiv = document.createElement('div')
              errDiv.className = 'qa-field-err qa-auto-field-err'
              errDiv.textContent = `请填写${labelText}`
              const anchor = el.closest('.qa-select-wrap') ?? el.closest('.qa-search-wrap') ?? el
              anchor.insertAdjacentElement('afterend', errDiv)
              const clearOnce = (): void => {
                errTarget.classList.remove('qa-input-err')
                errDiv.remove()
                el.removeEventListener('input', clearOnce)
                el.removeEventListener('change', clearOnce)
              }
              el.addEventListener('input', clearOnce)
              el.addEventListener('change', clearOnce)
              if (!firstInvalid) firstInvalid = errTarget
            }
          }
          if (firstInvalid) {
            event.preventDefault()
            firstInvalid.focus?.()
            return
          }
          if (typeof origSubmit === 'function') origSubmit(event)
        }
        return rawH(type, { noValidate: true, ...props, onSubmit: wrappedSubmit }, ...children)
      }
      if (
        type === 'button' &&
        props &&
        typeof props.className === 'string' &&
        props.className.includes('qa-btn') &&
        children.length === 1 &&
        typeof children[0] === 'string'
      ) {
        const icon = inferButtonIcon(children[0])
        if (icon) return rawH(type, props, icon, children[0])
      }
      if (
        type === 'table' &&
        props &&
        typeof props.className === 'string' &&
        props.className.includes('qa-table') &&
        !props['data-no-scroll-wrap']
      ) {
        return rawH('div', { className: 'qa-table-scroll' }, rawH(type, props, ...children))
      }
      if (
        type === 'input' &&
        props &&
        !props['data-no-search-icon'] &&
        (!props.type || props.type === 'text' || props.type === 'search') &&
        ((typeof props.className === 'string' && props.className.includes('qa-filter-search')) ||
          (typeof props.placeholder === 'string' && /搜索|查询/.test(props.placeholder)))
      ) {
        const outerStyle: React.CSSProperties = {}
        const innerStyle = props.style ? { ...props.style } : undefined
        if (innerStyle) {
          if (innerStyle.flex !== undefined) { outerStyle.flex = innerStyle.flex; delete innerStyle.flex }
          if (innerStyle.width !== undefined) { outerStyle.width = innerStyle.width; innerStyle.width = '100%' }
          if (innerStyle.minWidth !== undefined) { outerStyle.minWidth = innerStyle.minWidth; delete innerStyle.minWidth }
          if (innerStyle.maxWidth !== undefined) { outerStyle.maxWidth = innerStyle.maxWidth; delete innerStyle.maxWidth }
        }
        const wrapClass = `qa-search-wrap${typeof props.className === 'string' && props.className.includes('qa-filter-search') ? ' qa-search-wrap-grow' : ''}`
        const searchIcon = rawH(
          'svg',
          { className: 'qa-search-ico', width: 14, height: 14, viewBox: '0 0 16 16', fill: 'none', 'aria-hidden': 'true' },
          rawH('circle', { cx: 7, cy: 7, r: 4.5, stroke: 'currentColor', strokeWidth: 1.4 }),
          rawH('path', { d: 'M10.5 10.5L13.5 13.5', stroke: 'currentColor', strokeWidth: 1.4, strokeLinecap: 'round' }),
        )
        return rawH(
          'span',
          { className: wrapClass, style: Object.keys(outerStyle).length > 0 ? outerStyle : undefined },
          searchIcon,
          rawH(type, { ...props, className: `${props.className ?? ''} qa-search-input`.trim(), style: innerStyle }),
        )
      }
      return rawH(type, props, ...children)
    }) as typeof React.createElement

    /** 全局自定义确认弹窗桥：替代所有浏览器原生 window.confirm，必须点击内部按钮才能关闭。 */
    interface ConfirmRequest {
      title: string
      message: string
      confirmLabel: string
      danger: boolean
      resolve: (ok: boolean) => void
    }
    let activeConfirmRequest: ConfirmRequest | null = null
    const confirmListeners = new Set<() => void>()
    function qaConfirm(message: string, options?: { title?: string; confirmLabel?: string; danger?: boolean }): Promise<boolean> {
      return new Promise<boolean>((resolve) => {
        activeConfirmRequest = {
          title: options?.title ?? '确认操作',
          message,
          confirmLabel: options?.confirmLabel ?? '确定删除',
          danger: options?.danger ?? true,
          resolve,
        }
        for (const fn of confirmListeners) fn()
      })
    }
    function settleConfirm(ok: boolean): void {
      const current = activeConfirmRequest
      activeConfirmRequest = null
      for (const fn of confirmListeners) fn()
      current?.resolve(ok)
    }
    // AI 会话联动：apply 阶段从宿主 ctx（sessions / uiWorkspace）装配；面板里的 AI 按钮
    // 调用 startTestModeAiTask 即可“新开测试模式会话 + 预填上下文提示词草稿（不自动发送）”。
    let aiSessionBridge: ((task: AiSessionTask) => Promise<string>) | null = null
    /** 全局工作区切换桥：同步 DSH 宿主的工作区列表与当前选中工作区，供顶部右上角下拉框与测试模式会话联动。 */
    interface WorkspaceOption {
      workspaceId: string
      title: string
      path?: string
    }
    let workspaceSnapshot: { items: WorkspaceOption[]; activeId: string } = { items: [], activeId: '' }
    const workspaceListeners = new Set<() => void>()
    const notifyWorkspaceListeners = (): void => {
      for (const listener of workspaceListeners) listener()
    }
    function setActiveWorkspaceId(workspaceId: string): void {
      if (workspaceSnapshot.activeId === workspaceId) return
      workspaceSnapshot = { ...workspaceSnapshot, activeId: workspaceId }
      notifyWorkspaceListeners()
    }
    function useHostWorkspaces(): { items: WorkspaceOption[]; activeId: string; setActiveId: (id: string) => void } {
      const [snap, setSnap] = useState(workspaceSnapshot)
      useEffect(() => {
        setSnap(workspaceSnapshot)
        const onUpdate = (): void => setSnap(workspaceSnapshot)
        workspaceListeners.add(onUpdate)
        return () => {
          workspaceListeners.delete(onUpdate)
        }
      }, [])
      return { items: snap.items, activeId: snap.activeId, setActiveId: setActiveWorkspaceId }
    }
    /** 跨面板共享的工作台菜单开关状态：DSH 系统设置「测试工作台」与主面板实时同步。 */
    let sharedSettingsSnap: { data: WorkspaceSettingsData | null; flash: string | null; error: string | null } = {
      data: null,
      flash: null,
      error: null,
    }
    const settingsListeners = new Set<() => void>()
    const notifySettingsListeners = (): void => {
      for (const fn of settingsListeners) fn()
    }
    function publishSharedSettings(next: Partial<typeof sharedSettingsSnap>): void {
      sharedSettingsSnap = { ...sharedSettingsSnap, ...next }
      notifySettingsListeners()
    }
    /** 工作台内部导航桥：页面里的 CTA 可直接跳到其它模块/子页，避免新手在只读页找不到下一步。 */
    let workbenchNavigator: ((moduleId: string, pageId: string) => void) | null = null
    function navigateWorkbench(moduleId: string, pageId: string): void {
      if (workbenchNavigator) {
        workbenchNavigator(moduleId, pageId)
        return
      }
      if (typeof window !== 'undefined') window.dispatchEvent(new CustomEvent('qa:navigate', { detail: { moduleId, pageId } }))
    }
    /** 概览快捷按钮的跨页动作：导航到目标页后，由目标页消费 action 打开导入/新建模态。 */
    let pendingPageAction: { action: string; payload?: unknown; deadline: number } | null = null
    function requestPageAction(moduleId: string, pageId: string, action: string, payload?: unknown): void {
      pendingPageAction = { action, payload, deadline: Date.now() + 5000 }
      navigateWorkbench(moduleId, pageId)
      if (typeof window === 'undefined') return
      const notify = (): void => {
        window.dispatchEvent(new CustomEvent('qa:page-action', { detail: { action, payload } }))
      }
      notify()
      window.setTimeout(notify, 120)
    }
    /** 消费动作并返回 payload；未匹配返回 null（payload 为 undefined 也返回对象，便于区分）。 */
    function consumePageAction(action: string): { payload: unknown } | null {
      const pending = pendingPageAction
      if (!pending || pending.action !== action || pending.deadline < Date.now()) return null
      pendingPageAction = null
      return { payload: pending.payload }
    }
    /** 目标页消费跨页动作：挂载时先查 pending，再监听事件（面板常驻、页面不重新挂载的场景）。 */
    function usePageAction<T = undefined>(action: string, handler: (payload: T) => void): void {
      const handlerRef = React.useRef(handler)
      handlerRef.current = handler
      useEffect(() => {
        const pending = consumePageAction(action)
        if (pending) {
          handlerRef.current(pending.payload as T)
          return
        }
        const onPageAction = (event: Event): void => {
          const detail = (event as CustomEvent<{ action?: string; payload?: unknown }>).detail
          if (detail?.action !== action) return
          const current = consumePageAction(action)
          if (current) handlerRef.current(current.payload as T)
        }
        window.addEventListener('qa:page-action', onPageAction)
        return () => window.removeEventListener('qa:page-action', onPageAction)
      }, [action])
    }
    // 样式与 CSS 必须留在 factory 内：DSH 的 client bundle 契约是脚本执行只注册 factory，
    // 所有副作用（含 CSS 注入）都在 materialize 时发生；顶层 lexical 声明会污染 combo
    // 脚本的全局作用域（bundle 被重复执行时报 Identifier already declared）。
    const STYLE_ID = 'qa-suite-style'

    const CSS_TEXT = `

    .qa-page { display:flex; flex-direction:column; gap:16px; padding:20px 24px 32px; height:100%; overflow:auto; color:var(--dsh-color-text, var(--dsw-alias-label-primary,#1f2328)); font-size:13px; }
    .qa-head { display:flex; align-items:flex-start; justify-content:space-between; gap:16px; }
    .qa-title { font-size:18px; font-weight:600; margin:0; }
    .qa-sub { margin:4px 0 0; color:var(--dsh-color-text-secondary, var(--dsw-alias-label-secondary,#6b7280)); font-size:12px; }
    .qa-badge-version { font-size:11px; padding:2px 8px; border-radius:999px; background:var(--dsw-alias-state-business-tertiary,#eef4fb); color:var(--dsw-alias-state-business-primary,#247bbf); border:1px solid var(--dsw-alias-border-l3,#d5e5f5); }
    .qa-tab { appearance:none; border:0; background:transparent; padding:8px 14px; font-size:13px; color:var(--dsw-alias-label-secondary,#6b7280); border-bottom:2px solid transparent; cursor:pointer; }
    .qa-tab:hover { color:var(--dsw-alias-label-primary,#1f2328); }
    .qa-tab-active { color:var(--dsw-alias-state-business-primary,#247bbf); border-bottom-color:var(--dsw-alias-state-business-primary,#247bbf); font-weight:600; }
    .qa-grid { display:grid; grid-template-columns:repeat(auto-fit, minmax(180px, 1fr)); gap:12px; }
    .qa-kpis { display:grid; grid-template-columns:repeat(auto-fit, minmax(200px, 1fr)); gap:12px; }
    .qa-card { border:1px solid var(--dsw-alias-border-l2,#e5e7eb); border-radius:10px; padding:14px 16px; background:var(--dsw-alias-bg-base,#fff); }
    .qa-card h3 { margin:0 0 6px; font-size:12px; font-weight:500; color:var(--dsw-alias-label-secondary,#6b7280); }
    .qa-num { font-size:26px; font-weight:600; line-height:1.1; }
    .qa-dash-grid { display:grid; grid-template-columns:1fr 1fr; gap:12px; }
    .qa-progress-body { padding:14px 16px; display:flex; flex-direction:column; gap:10px; }
    .qa-progress-row { display:flex; flex-direction:column; gap:6px; }
    .qa-progress-label { display:flex; justify-content:space-between; gap:12px; font-size:12px; color:var(--dsw-alias-label-secondary,#4b5563); }
    .qa-progress { height:8px; background:var(--dsw-alias-border-l1,#eef2f7); border-radius:999px; overflow:hidden; }
    .qa-progress-fill { height:100%; background:var(--dsw-alias-state-business-primary,#247bbf); border-radius:999px; }
    .qa-trend { display:flex; align-items:flex-end; gap:8px; height:96px; padding-top:6px; }
    .qa-trend-col { flex:1; display:flex; flex-direction:column; align-items:center; gap:4px; }
    .qa-trend-bars { display:flex; align-items:flex-end; gap:2px; height:72px; }
    .qa-trend-bar { width:8px; border-radius:2px 2px 0 0; }
    .qa-trend-pass { background:var(--dsw-alias-state-success-primary,#1f9d63); }
    .qa-trend-fail { background:var(--dsw-alias-state-error-primary,#d64545); }
    .qa-trend-label { font-size:11px; color:var(--dsw-alias-label-tertiary,#8a94a6); white-space:nowrap; }
    .qa-sev-list { display:flex; flex-direction:column; gap:8px; }
    .qa-sev-row { display:flex; align-items:center; gap:8px; }
    .qa-sev-name { width:44px; font-size:12px; color:var(--dsw-alias-label-secondary,#5a6472); }
    .qa-sev-bar { flex:1; height:8px; border-radius:999px; background:var(--dsw-alias-border-l1,#eef2f7); overflow:hidden; }
    .qa-sev-bar > div { height:100%; border-radius:999px; }
    .qa-sev-num { width:26px; text-align:right; font-variant-numeric:tabular-nums; font-size:12px; color:var(--dsw-alias-label-secondary,#5a6472); }
    .qa-ai-launcher { position:fixed; right:28px; bottom:28px; z-index:40; border-radius:999px; padding:10px 18px; box-shadow:0 6px 24px rgba(0,0,0,.18); }
    .qa-ai-answer { white-space:pre-wrap; background:var(--dsw-alias-card-fill-hover,#f7f9fc); border:1px solid var(--dsw-alias-border-l2,#e3e9f2); border-radius:8px; padding:10px 12px; font-size:13px; line-height:1.65; color:var(--dsw-alias-label-primary,#26303d); max-height:420px; overflow:auto; }
    .qa-doc-editor { display:flex; flex-direction:column; gap:10px; }
    .qa-doc-editor textarea { min-height:340px; font-family:inherit; }
    .qa-panel { border:1px solid var(--dsw-alias-border-l2,#e5e7eb); border-radius:10px; background:var(--dsw-alias-bg-base,#fff); overflow:hidden; }
    .qa-panel-head { display:flex; align-items:center; justify-content:space-between; padding:12px 16px; border-bottom:1px solid var(--dsw-alias-border-l1,#eef0f3); gap:12px; }
    .qa-panel-head h3 { margin:0; font-size:13px; font-weight:600; }
    .qa-table { width:100%; border-collapse:collapse; font-size:12px; }
    .qa-table th { text-align:left; padding:9px 16px; color:var(--dsw-alias-label-secondary,#6b7280); font-weight:500; background:var(--dsw-alias-card-fill,#fafbfc); border-bottom:1px solid var(--dsw-alias-border-l1,#eef0f3); white-space:nowrap; }
    .qa-table td { padding:10px 16px; border-bottom:1px solid var(--dsw-alias-border-l1,#f2f4f7); vertical-align:top; }
    .qa-table tr:last-child td { border-bottom:0; }
    .qa-mono { font-family:ui-monospace, SFMono-Regular, Menlo, monospace; font-size:11px; color:var(--dsw-alias-label-secondary,#6b7280); }
    .qa-badge { display:inline-block; font-size:11px; padding:1px 8px; border-radius:999px; border:1px solid transparent; }
    .qa-badge-draft { background:#fff7e6; color:#b45309; border-color:#fde3b3; }
    .qa-badge-confirmed { background:#ecfdf5; color:#047857; border-color:#b7ebd4; }
    .qa-badge-deprecated { background:#f3f4f6; color:var(--dsw-alias-label-secondary,#6b7280); border-color:var(--dsw-alias-border-l2,#e5e7eb); }
    .qa-btn { appearance:none; border:1px solid var(--dsw-alias-border-l2,#d5d9e0); background:var(--dsw-alias-bg-base,#fff); color:var(--dsw-alias-label-primary,#1f2328); font-size:12px; padding:5px 12px; border-radius:7px; cursor:pointer; }
    .qa-btn:hover { background:var(--dsw-alias-card-fill-hover,#f7f9fc); }
    .qa-btn-primary { background:var(--dsw-alias-state-business-primary,#247bbf); border-color:var(--dsw-alias-state-business-primary,#247bbf); color:var(--dsw-alias-bg-base,#fff); }
    .qa-btn-primary:hover { background:var(--dsw-alias-button-primary-hover,#1f6cab); }
    .qa-btn:disabled { opacity:.5; cursor:not-allowed; }
    .qa-form { display:flex; flex-direction:column; gap:10px; padding:14px 16px; border-top:1px dashed var(--dsw-alias-border-l2,#e5e7eb); background:var(--dsw-alias-card-fill,#fbfcfe); }
    .qa-field { display:flex; flex-direction:column; gap:4px; }
    .qa-field label { font-size:11px; color:var(--dsw-alias-label-secondary,#6b7280); }
    .qa-field input, .qa-field textarea, .qa-field select { font:inherit; font-size:12px; padding:7px 9px; border:1px solid var(--dsw-alias-border-l2,#d5d9e0); border-radius:7px; background:var(--dsw-alias-bg-base,#fff); color:inherit; }
    .qa-field textarea { min-height:64px; resize:vertical; }
    .qa-row { display:flex; gap:8px; align-items:flex-end; flex-wrap:wrap; }
    .qa-form-actions { display:flex; gap:8px; justify-content:flex-end; }
    .qa-empty { padding:28px 16px; text-align:center; color:var(--dsw-alias-label-tertiary,#9ca3af); font-size:12px; }
    .qa-error { border:1px solid #fecaca; background:#fef2f2; color:#b91c1c; padding:8px 12px; border-radius:8px; font-size:12px; }
    .qa-hint { color:var(--dsw-alias-label-secondary,#6b7280); font-size:12px; line-height:1.7; }
    .qa-chip { display:inline-flex; align-items:center; gap:4px; font-size:11px; color:var(--dsw-alias-label-secondary,#6b7280); }
    /* 模块页外壳：顶部标题区 + 模块内二级导航 + 右侧内容区（7 个平级入口） */
    .qa-module { display:flex; flex-direction:column; height:100%; min-height:0; color:var(--dsh-color-text, var(--dsw-alias-label-primary,#1f2328)); font-size:13px; }
    .qa-module-head { flex:0 0 auto; padding:20px 24px 14px; border-bottom:1px solid var(--dsw-alias-border-l1,#eceef2); }
    .qa-module-title { margin:0; font-size:19px; font-weight:600; }
    .qa-module-body { display:flex; flex:1 1 auto; min-height:0; }
    .qa-subnav { flex:0 0 218px; width:218px; display:flex; flex-direction:column; gap:16px; padding:16px 10px 20px; border-right:1px solid var(--dsw-alias-border-l1,#eceef2); background:var(--dsw-alias-card-fill,#fbfcfd); overflow:auto; }
    .qa-subnav-group { display:flex; flex-direction:column; gap:2px; }
    .qa-subnav-title { display:flex; align-items:center; gap:6px; padding:0 10px 6px; font-size:11px; font-weight:600; color:var(--dsw-alias-label-tertiary,#8a94a6); }
    .qa-subnav-eyebrow { font-size:9px; font-weight:700; letter-spacing:.12em; color:var(--dsw-alias-label-tertiary,#a3abba); }
    .qa-subnav-item { appearance:none; border:0; background:transparent; text-align:left; padding:7px 10px; border-radius:7px; font-size:13px; line-height:1.2; color:var(--dsw-alias-label-secondary,#3f4756); cursor:pointer; white-space:nowrap; overflow:hidden; text-overflow:ellipsis; }
    .qa-subnav-item:hover { background:var(--dsw-alias-interactive-bg-hover,#eef3fa); color:var(--dsw-alias-label-primary,#1f2328); }
    .qa-subnav-item-active { background:var(--dsw-alias-state-business-tertiary,#e8f2fc); color:var(--dsw-alias-state-business-primary,#247bbf); font-weight:600; }
    .qa-subnav-bottom { margin-top:auto; padding-top:10px; border-top:1px dashed var(--dsw-alias-border-l2,#e2e6ec); }
    .qa-content { flex:1 1 auto; min-width:0; overflow:auto; padding:18px 24px 32px; }
    .qa-content-head { display:flex; align-items:flex-start; justify-content:space-between; gap:16px; margin:0 0 14px; }
    .qa-content-title { margin:0; font-size:15px; font-weight:600; }
    .qa-content-sub { margin:4px 0 0; color:var(--dsh-color-text-secondary, var(--dsw-alias-label-secondary,#6b7280)); font-size:12px; }
    .qa-stack { display:flex; flex-direction:column; gap:12px; }
    .qa-placeholder { border:1px dashed var(--dsw-alias-border-l2,#dbe0e8); border-radius:10px; background:var(--dsw-alias-card-fill,#fbfcfe); padding:40px 20px; text-align:center; color:var(--dsw-alias-label-tertiary,#8a94a6); font-size:12px; }
    .qa-defect-blank { width:100%; height:100%; }
    /* 接口管理：KPI / 筛选 / 行操作 / 详情抽屉 */
    .qa-filter-bar { display:flex; flex-wrap:wrap; gap:8px; align-items:center; padding:12px 16px; border-bottom:1px solid var(--dsw-alias-border-l1,#eef0f3); background:var(--dsw-alias-card-fill,#fbfcfe); }
    .qa-input, .qa-select { font:inherit; font-size:12px; padding:7px 9px; border:1px solid var(--dsw-alias-border-l2,#d5d9e0); border-radius:7px; background:var(--dsw-alias-bg-base,#fff); color:inherit; }
    .qa-input:focus, .qa-select:focus { outline:none; border-color:var(--dsw-alias-state-business-primary,#9dc3e6); box-shadow:0 0 0 2px color-mix(in srgb, var(--dsw-alias-state-business-primary,#247bbf) 15%, transparent); }
    .qa-filter-search { flex:1 1 220px; min-width:160px; }
    .qa-filter-bar .qa-select { max-width:180px; }
    .qa-table-actions { display:flex; gap:6px; align-items:center; }
    .qa-table-actions .qa-btn { padding:3px 9px; }
    .qa-badge-failed { background:#fef2f2; color:#b91c1c; border-color:#fecaca; }
    .qa-drawer-mask { position:fixed; inset:0; z-index:1200; background:rgba(0,0,0,.32); display:flex; justify-content:flex-end; }
    .qa-drawer { width:420px; max-width:100vw; height:100%; background:var(--dsw-alias-bg-base,#fff); display:flex; flex-direction:column; box-shadow:-10px 0 30px rgba(0,0,0,.12); }
    .qa-drawer-wide { width:560px; }
    .qa-drawer-head { display:flex; align-items:flex-start; justify-content:space-between; gap:12px; padding:16px 18px; border-bottom:1px solid var(--dsw-alias-border-l1,#eef0f3); }
    .qa-drawer-title { margin:0; font-size:15px; font-weight:600; }
    .qa-drawer-actions { display:flex; align-items:center; gap:8px; flex-shrink:0; }
    .qa-drawer-body { flex:1 1 auto; min-height:0; overflow:auto; padding:16px 18px 28px; display:flex; flex-direction:column; gap:14px; }
    .qa-drawer-section { border:1px solid var(--dsw-alias-border-l1,#eef0f3); border-radius:10px; padding:12px 14px; display:flex; flex-direction:column; gap:8px; background:var(--dsw-alias-bg-base,#fff); }
    .qa-drawer-section h4 { margin:0; font-size:12px; font-weight:600; color:var(--dsw-alias-label-secondary,#374151); }
    .qa-kv { display:grid; grid-template-columns:88px minmax(0,1fr); gap:6px 10px; margin:0; font-size:12px; align-items:start; }
    .qa-kv dt { color:var(--dsw-alias-label-secondary,#6b7280); }
    .qa-kv dd { margin:0; word-break:break-word; }
    .qa-code { margin:0; padding:8px 10px; border:1px solid var(--dsw-alias-border-l1,#eef0f3); border-radius:8px; background:var(--dsw-alias-card-fill,#fafbfc); font-family:ui-monospace, SFMono-Regular, Menlo, monospace; font-size:11px; line-height:1.5; color:var(--dsw-alias-label-secondary,#4b5563); overflow:auto; max-height:220px; white-space:pre-wrap; word-break:break-all; }
    .qa-break { word-break:break-word; }
    .qa-assert-row { display:flex; gap:8px; padding:6px 0; border-bottom:1px dashed var(--dsw-alias-border-l1,#eef0f3); font-size:11px; align-items:flex-start; }
    .qa-assert-row:last-child { border-bottom:0; }
    .qa-pass { color:#047857; font-weight:600; }
    .qa-fail { color:#b91c1c; font-weight:600; }
    .qa-drawer .qa-table { font-size:11px; }
    .qa-drawer .qa-table th, .qa-drawer .qa-table td { padding:6px 8px; }
    .qa-drawer .qa-empty { padding:14px 8px; }
    .qa-exec-box { display:flex; flex-direction:column; gap:8px; }
    /* 运行详情：AI 失败归因 + 缺陷闭环 */
    .qa-analysis-actions { display:flex; align-items:center; gap:10px; flex-wrap:wrap; }
    .qa-analysis-panel { border:1px solid #e3eef9; border-radius:9px; background:#f8fbff; padding:12px 14px; display:flex; flex-direction:column; gap:10px; }
    .qa-analysis-title { font-size:12px; font-weight:600; color:var(--dsw-alias-state-business-primary,#247bbf); }
    .qa-analysis-cause { display:flex; align-items:center; gap:6px; font-size:12px; color:var(--dsw-alias-label-secondary,#475569); }
    .qa-cause { padding:1px 8px; border-radius:999px; background:var(--dsw-alias-border-l1,#eef2f7); color:var(--dsw-alias-label-secondary,#334155); font-weight:600; }
    .qa-cause-case { background:#fef3c7; color:#92400e; }
    .qa-cause-env { background:#dbeafe; color:#1d4ed8; }
    .qa-cause-product { background:#fee2e2; color:#991b1b; }
    .qa-analysis-summary { margin:0; font-size:12px; line-height:1.7; color:var(--dsw-alias-label-primary,#1f2328); }
    .qa-analysis-block { display:flex; flex-direction:column; gap:4px; }
    .qa-analysis-block h5 { margin:0; font-size:11px; font-weight:600; color:var(--dsw-alias-label-secondary,#6b7280); }
    .qa-analysis-text { margin:0; font-size:12px; line-height:1.7; color:var(--dsw-alias-label-secondary,#374151); white-space:pre-wrap; word-break:break-word; }
    .qa-analysis-list { margin:0; padding-left:18px; display:flex; flex-direction:column; gap:4px; font-size:12px; line-height:1.6; color:var(--dsw-alias-label-secondary,#374151); }
    .qa-analysis-muted { font-size:12px; color:var(--dsw-alias-label-tertiary,#9ca3af); line-height:1.7; }
    .qa-analysis-foot { font-size:11px; color:var(--dsw-alias-label-tertiary,#9ca3af); border-top:1px dashed #e3eaf3; padding-top:8px; }
    .qa-defect-head { display:flex; align-items:center; gap:8px; flex-wrap:wrap; }
    .qa-defect-id { font-family:ui-monospace, SFMono-Regular, Menlo, monospace; font-size:12px; font-weight:600; color:#b91c1c; }
    .qa-defect-status { font-size:11px; padding:1px 8px; border-radius:999px; border:1px solid transparent; }
    .qa-defect-status-open { background:#fff7e6; color:#b45309; border-color:#fde3b3; }
    .qa-defect-status-in_progress { background:var(--dsw-alias-state-business-tertiary,#eef4fb); color:var(--dsw-alias-state-business-primary,#247bbf); border-color:var(--dsw-alias-border-l3,#d5e5f5); }
    .qa-defect-status-resolved { background:#ecfdf5; color:#047857; border-color:#b7ebd4; }
    .qa-defect-status-closed { background:#f3f4f6; color:var(--dsw-alias-label-secondary,#6b7280); border-color:var(--dsw-alias-border-l2,#e5e7eb); }
    .qa-defect-title { margin:0; font-size:12px; line-height:1.6; color:var(--dsw-alias-label-primary,#1f2328); }
    .qa-defect-fields { display:grid; grid-template-columns:48px minmax(0,1fr); gap:5px 10px; margin:0; font-size:12px; align-items:start; }
    .qa-defect-fields dt { color:var(--dsw-alias-label-secondary,#6b7280); }
    .qa-defect-fields dd { margin:0; word-break:break-word; }
    .qa-defect-steps { margin:0; padding-left:18px; display:flex; flex-direction:column; gap:3px; font-size:11px; line-height:1.6; color:var(--dsw-alias-label-secondary,#4b5563); }
    .qa-defect-actions { display:flex; align-items:center; gap:8px; flex-wrap:wrap; }
    .qa-defect-meta { font-size:11px; color:var(--dsw-alias-label-tertiary,#9ca3af); }
    .qa-defect-row-badge { appearance:none; margin-left:6px; padding:1px 7px; border:1px solid #fecaca; border-radius:999px; background:#fef2f2; color:#b91c1c; font-family:ui-monospace, SFMono-Regular, Menlo, monospace; font-size:10px; line-height:1.6; cursor:pointer; }
    .qa-defect-row-badge:hover { background:#fee2e2; }
    .qa-sev { font-size:11px; padding:1px 8px; border-radius:999px; border:1px solid transparent; white-space:nowrap; }
    .qa-sev-blocker { background:#fef2f2; color:#b91c1c; border-color:#fecaca; }
    .qa-sev-critical { background:#fff7ed; color:#c2410c; border-color:#fed7aa; }
    .qa-sev-normal { background:#eff6ff; color:#1d4ed8; border-color:#bfdbfe; }
    .qa-sev-minor { background:#f3f4f6; color:var(--dsw-alias-label-secondary,#4b5563); border-color:var(--dsw-alias-border-l2,#e5e7eb); }
    .qa-btn-sm { padding:3px 9px; font-size:11px; border-radius:6px; }
    /* 测试概览：回放趋势 / 结果分布 */
    .qa-chart-grid { display:grid; grid-template-columns:minmax(0,1.45fr) minmax(260px,1fr); gap:12px; }
    .qa-chart-body { padding:14px 16px 12px; display:flex; flex-direction:column; gap:10px; }
    .qa-legend { display:flex; align-items:center; gap:16px; font-size:11px; color:var(--dsw-alias-label-secondary,#6b7280); }
    .qa-legend-item { display:inline-flex; align-items:center; gap:5px; }
    .qa-legend-dot { width:8px; height:8px; border-radius:2px; display:inline-block; }
    .qa-legend-dot-pass { background:var(--dsw-alias-state-success-primary,#34a86b); }
    .qa-legend-dot-fail { background:var(--dsw-alias-state-error-primary,#ef4444); }
    /* v1.2：模块资产页（规范/业务流程/夹具/套件/计划/待澄清/覆盖审计）通用样式 */
    .qa-toolbar { display:flex; align-items:center; justify-content:space-between; gap:12px; flex-wrap:wrap; padding:10px 12px; border:1px solid var(--dsw-alias-border-l1,#eef0f3); border-radius:10px; background:var(--dsw-alias-bg-base,#fff); }
    .qa-toolbar-info { display:flex; align-items:center; gap:10px; flex-wrap:wrap; }
    .qa-toolbar-actions { display:flex; align-items:center; gap:8px; }
    .qa-gap-list { margin:0; padding-left:18px; display:flex; flex-direction:column; gap:4px; font-size:12px; color:var(--dsw-alias-label-secondary,#4b5563); }
    .qa-check-list { display:flex; flex-direction:column; gap:6px; max-height:220px; overflow:auto; border:1px solid var(--dsw-alias-border-l1,#eef0f3); border-radius:8px; padding:10px 12px; }
    .qa-check-item { font-size:12px; color:var(--dsw-alias-label-secondary,#374151); display:flex; align-items:center; gap:6px; }
    .qa-pill { display:inline-block; font-size:10px; font-weight:600; padding:1px 8px; border-radius:999px; border:1px solid transparent; }
    .qa-pill-green { background:#ecfdf5; color:#047857; border-color:#b7ebd4; }
    .qa-pill-amber { background:#fffbeb; color:#b45309; border-color:#fde68a; }
    .qa-pill-gray { background:#f3f4f6; color:var(--dsw-alias-label-secondary,#6b7280); border-color:var(--dsw-alias-border-l2,#e5e7eb); }
    .qa-success { padding:8px 12px; border-radius:8px; font-size:12px; background:#ecfdf5; color:#047857; border:1px solid #b7ebd4; }
    .qa-legend-dot-idle { background:var(--dsw-alias-border-l2,#d5d9e0); }
    .qa-bars { display:flex; align-items:stretch; gap:8px; padding:4px 2px 0; }
    .qa-bar-col { flex:1 1 0; min-width:0; display:flex; flex-direction:column; align-items:center; gap:4px; }
    .qa-bar-total { font-size:10px; color:var(--dsw-alias-label-tertiary,#9ca3af); line-height:1; height:12px; }
    .qa-bar-track { height:130px; width:100%; max-width:46px; display:flex; align-items:flex-end; }
    .qa-bar-stack { width:100%; display:flex; flex-direction:column-reverse; min-height:2px; border-radius:3px 3px 1px 1px; overflow:hidden; }
    .qa-bar-pass { background:var(--dsw-alias-state-success-primary,#34a86b); }
    .qa-bar-fail { background:var(--dsw-alias-state-error-primary,#ef4444); }
    .qa-bar-label { font-size:10px; color:var(--dsw-alias-label-tertiary,#9ca3af); white-space:nowrap; }
    .qa-donut-body { display:flex; align-items:center; gap:18px; padding:18px 16px; flex-wrap:wrap; }
    .qa-donut-legend { display:flex; flex-direction:column; gap:8px; font-size:12px; }
    /* 用例节点流：步骤编排 + 执行进度流水（逐节点结果） */
    .qa-drawer-flow { width:520px; }
    .qa-flow { display:flex; flex-direction:column; }
    .qa-flow-item { display:flex; gap:10px; }
    .qa-flow-rail { flex:0 0 28px; display:flex; flex-direction:column; align-items:center; }
    .qa-flow-node { flex:0 0 auto; width:26px; height:26px; border-radius:999px; display:flex; align-items:center; justify-content:center; font-family:ui-monospace, SFMono-Regular, Menlo, monospace; font-size:11px; font-weight:600; background:var(--dsw-alias-state-business-tertiary,#eef4fb); color:var(--dsw-alias-state-business-primary,#247bbf); border:1px solid var(--dsw-alias-border-l3,#d5e5f5); }
    .qa-flow-node-pass { background:#ecfdf5; color:#047857; border-color:#b7ebd4; }
    .qa-flow-node-fail { background:#fef2f2; color:#b91c1c; border-color:#fecaca; }
    .qa-flow-connector { width:1px; flex:1 1 auto; min-height:10px; background:var(--dsw-alias-border-l2,#e5e7eb); }
    .qa-flow-body { flex:1 1 auto; min-width:0; display:flex; flex-direction:column; gap:6px; padding-bottom:12px; }
    .qa-flow-line { display:flex; align-items:center; gap:8px; flex-wrap:wrap; }
    .qa-flow-title { font-size:12px; font-weight:600; }
    .qa-flow-meta { font-size:11px; color:var(--dsw-alias-label-secondary,#6b7280); }
    .qa-flow-toggle { appearance:none; border:0; background:transparent; padding:0; font-size:11px; color:var(--dsw-alias-state-business-primary,#247bbf); cursor:pointer; }
    .qa-flow-detail { display:flex; flex-direction:column; gap:8px; padding:8px 10px; border:1px dashed var(--dsw-alias-border-l2,#e2e6ec); border-radius:8px; background:var(--dsw-alias-card-fill,#fbfcfe); }
    .qa-flow-actions { display:flex; gap:4px; margin-left:auto; }
    .qa-flow-actions .qa-btn { padding:2px 8px; }
    .qa-step-editor { display:flex; flex-direction:column; gap:8px; padding:10px 12px; border:1px solid var(--dsw-alias-border-l1,#eef0f3); border-radius:8px; background:var(--dsw-alias-card-fill,#fbfcfe); }
    .qa-step-editor-head { display:flex; align-items:center; gap:8px; flex-wrap:wrap; }
    .qa-step-grid { display:grid; grid-template-columns:minmax(0,1.3fr) minmax(0,1fr); gap:8px; }
    .qa-run-summary { display:flex; align-items:center; gap:14px; flex-wrap:wrap; }
    .qa-run-total { font-size:18px; font-weight:600; }
    /* 测试工作台：单入口 = 顶部模块菜单 + 模块标题 + 左侧子菜单 */
    .qa-workbench-top { flex:0 0 auto; display:flex; align-items:flex-end; gap:4px; padding:0 20px; border-bottom:1px solid var(--dsw-alias-border-l1,#eceef2); background:var(--dsw-alias-card-fill,#fbfcfd); }
    .qa-topnav { display:flex; align-items:flex-end; gap:2px; flex-wrap:wrap; min-width:0; }
    .qa-topnav-item { appearance:none; border:0; background:transparent; padding:10px 12px 9px; font-size:13px; line-height:1.2; color:var(--dsw-alias-label-secondary,#3f4756); cursor:pointer; border-bottom:2px solid transparent; }
    .qa-topnav-item:hover { color:var(--dsw-alias-label-primary,#1f2328); background:var(--dsw-alias-interactive-bg-hover,#eef3fa); }
    .qa-topnav-item-active { color:var(--dsw-alias-state-business-primary,#247bbf); border-bottom-color:var(--dsw-alias-state-business-primary,#247bbf); font-weight:600; }
    .qa-topnav-settings { margin-left:auto; }
    .qa-content-blank { padding:0; }
    /* 设置：顶部菜单 / 左侧子菜单开关 */
    .qa-settings-rows { display:flex; flex-direction:column; }
    .qa-settings-row { display:flex; align-items:center; justify-content:space-between; gap:16px; padding:10px 16px; border-bottom:1px solid var(--dsw-alias-border-l1,#f2f4f7); }
    .qa-settings-row:last-child { border-bottom:0; }
    .qa-settings-label { display:flex; flex-direction:column; gap:2px; min-width:0; }
    .qa-settings-name { font-size:12px; font-weight:500; }
    .qa-settings-hint { font-size:11px; color:var(--dsw-alias-label-tertiary,#8a94a6); }
    .qa-settings-group { border-top:1px solid var(--dsw-alias-border-l1,#eef0f3); }
    .qa-settings-group:first-child { border-top:0; }
    .qa-settings-group-head { padding:9px 16px 3px; font-size:11px; font-weight:600; color:var(--dsw-alias-label-tertiary,#8a94a6); background:var(--dsw-alias-card-fill,#fafbfc); }
    .qa-settings-empty { padding:8px 16px 12px; font-size:11px; color:var(--dsw-alias-label-tertiary,#9ca3af); }
    .qa-switch { appearance:none; flex:0 0 auto; width:36px; height:20px; padding:0; border:1px solid var(--dsw-alias-border-l3,#cbd2db); border-radius:999px; background:var(--dsw-alias-border-l2,#e5e7eb); position:relative; cursor:pointer; transition:background .15s ease; }
    .qa-switch-on { background:var(--dsw-alias-state-business-primary,#247bbf); border-color:var(--dsw-alias-state-business-primary,#247bbf); }
    .qa-switch:disabled { opacity:.45; cursor:not-allowed; }
    .qa-switch-thumb { position:absolute; top:1px; left:1px; width:16px; height:16px; border-radius:50%; background:var(--dsw-alias-switch-thumb,#fff); transition:left .15s ease; box-shadow:0 1px 2px rgba(0,0,0,.12); }
    .qa-switch-on .qa-switch-thumb { left:17px; }
    /* 接口管理：视频卡片行 */
    .qa-api-list { display:flex; flex-direction:column; }
    .qa-api-row { display:flex; flex-direction:column; gap:10px; padding:13px 16px; border-bottom:1px solid var(--dsw-alias-border-l1,#f2f4f7); }
    .qa-api-row:last-child { border-bottom:0; }
    .qa-api-row-top { display:flex; align-items:flex-start; gap:16px; }
    .qa-api-main { flex:1 1 auto; min-width:0; display:flex; flex-direction:column; gap:6px; }
    .qa-api-line { display:flex; align-items:center; gap:8px; flex-wrap:wrap; }
    .qa-api-name { font-size:13px; font-weight:500; }
    .qa-api-source { font-size:11px; color:var(--dsw-alias-label-tertiary,#8a94a6); }
    .qa-api-meta { display:flex; align-items:center; justify-content:space-between; gap:16px; flex-wrap:wrap; }
    .qa-api-actions { display:flex; align-items:center; gap:12px; flex:0 0 auto; padding-top:2px; }
    .qa-link { appearance:none; border:0; background:transparent; padding:2px 0; font-size:12px; color:var(--dsw-alias-state-business-primary,#247bbf); cursor:pointer; }
    .qa-link:hover { text-decoration:underline; }
    .qa-link:disabled { color:var(--dsw-alias-label-tertiary,#9ca3af); cursor:not-allowed; text-decoration:none; }
    .qa-method { display:inline-block; font-family:ui-monospace, SFMono-Regular, Menlo, monospace; font-size:10px; font-weight:700; letter-spacing:.04em; padding:1px 6px; border-radius:4px; border:1px solid transparent; }
    .qa-method-get { background:#ecfdf5; color:#047857; border-color:#b7ebd4; }
    .qa-method-post { background:var(--dsw-alias-state-business-tertiary,#eef4fb); color:var(--dsw-alias-state-business-primary,#247bbf); border-color:var(--dsw-alias-border-l3,#d5e5f5); }
    .qa-method-put { background:#fff7e6; color:#b45309; border-color:#fde3b3; }
    .qa-method-patch { background:#f5f3ff; color:#6d28d9; border-color:#ddd6fe; }
    .qa-method-delete { background:#fef2f2; color:#b91c1c; border-color:#fecaca; }
    .qa-method-other { background:#f3f4f6; color:var(--dsw-alias-label-secondary,#6b7280); border-color:var(--dsw-alias-border-l2,#e5e7eb); }
    .qa-inline-debug { margin:0; padding:12px 14px; border:1px dashed var(--dsw-alias-border-l2,#dbe0e8); border-radius:8px; background:var(--dsw-alias-card-fill,#fbfcfe); display:flex; flex-direction:column; gap:10px; }
    /* 接口依赖图谱：KPI / 接口目录 / 参数流向 / 全局拓扑 / 映射清单 */
    .qa-deps-head { display:flex; align-items:flex-start; justify-content:space-between; gap:16px; }
    .qa-deps-kpi-warn { border-color:#fde3b3; background:#fffdf7; }
    .qa-deps-kpi-warn .qa-num { color:#b45309; }
    .qa-deps-loading { color:var(--dsw-alias-label-tertiary,#8a94a6); font-size:12px; }
    .qa-deps-error-body { display:flex; flex-direction:column; align-items:flex-start; gap:10px; padding:16px; }
    .qa-deps-toolbar { border:1px solid var(--dsw-alias-border-l2,#e5e7eb); border-radius:10px; background:var(--dsw-alias-card-fill,#fbfcfe); }
    .qa-deps-layout { display:grid; grid-template-columns:270px minmax(0,1fr); gap:12px; align-items:start; }
    .qa-deps-catalog { position:sticky; top:0; overflow:hidden; }
    .qa-deps-catalog-filter { padding:10px 12px; border-bottom:1px solid var(--dsw-alias-border-l1,#eef0f3); background:var(--dsw-alias-card-fill,#fbfcfe); }
    .qa-deps-catalog-select { width:100%; }
    .qa-deps-catalog-list { display:flex; flex-direction:column; max-height:600px; overflow:auto; }
    .qa-deps-catalog-item { appearance:none; border:0; border-bottom:1px solid var(--dsw-alias-border-l1,#f2f4f7); background:var(--dsw-alias-bg-base,#fff); text-align:left; padding:10px 12px; display:flex; flex-direction:column; gap:4px; cursor:pointer; font:inherit; color:inherit; }
    .qa-deps-catalog-item:last-child { border-bottom:0; }
    .qa-deps-catalog-item:hover { background:var(--dsw-alias-card-fill-hover,#f7f9fc); }
    .qa-deps-catalog-item-active { background:var(--dsw-alias-state-business-tertiary,#e8f2fc); box-shadow:inset 3px 0 0 var(--dsw-alias-state-business-primary,#247bbf); }
    .qa-deps-catalog-line { display:flex; align-items:center; gap:6px; min-width:0; }
    .qa-deps-catalog-path { font-family:ui-monospace, SFMono-Regular, Menlo, monospace; font-size:11px; color:var(--dsw-alias-label-primary,#1f2328); overflow:hidden; text-overflow:ellipsis; white-space:nowrap; }
    .qa-deps-catalog-name { font-size:11px; color:var(--dsw-alias-label-secondary,#6b7280); overflow:hidden; text-overflow:ellipsis; white-space:nowrap; }
    .qa-deps-catalog-meta { font-size:10px; color:var(--dsw-alias-label-tertiary,#8a94a6); }
    .qa-deps-catalog-muted { font-size:10px; color:var(--dsw-alias-label-tertiary,#9ca3af); }
    .qa-deps-main { min-width:0; }
    .qa-deps-tabs { display:flex; align-items:center; gap:2px; padding:0 12px; border-bottom:1px solid var(--dsw-alias-border-l1,#eef0f3); background:var(--dsw-alias-card-fill,#fbfcfe); }
    .qa-deps-graph { position:relative; height:520px; overflow:hidden; background-color:var(--dsw-alias-card-fill,#fbfcfe); background-image:radial-gradient(var(--dsw-alias-border-l2,#e2e8f0) 1px, transparent 1px); background-size:18px 18px; cursor:grab; user-select:none; touch-action:none; }
    .qa-deps-graph-dragging { cursor:grabbing; }
    .qa-deps-graph-svg { display:block; width:100%; height:100%; }
    .qa-deps-node { cursor:pointer; }
    .qa-deps-node-active .qa-deps-node-card { stroke:var(--dsw-alias-state-business-primary,#247bbf); stroke-width:2; }
    .qa-deps-node:focus { outline:none; }
    .qa-deps-node:focus-visible .qa-deps-node-card { stroke:var(--dsw-alias-state-business-primary,#247bbf); stroke-width:2; stroke-dasharray:4 3; }
    .qa-deps-graph-toolbar { position:absolute; top:10px; left:12px; display:flex; gap:4px; z-index:1; }
    .qa-deps-graph-toolbar .qa-btn { padding:3px 8px; font-size:11px; background:rgba(255,255,255,.94); }
    .qa-deps-legend { position:absolute; left:12px; bottom:10px; z-index:1; display:flex; align-items:center; gap:10px; padding:3px 8px; border-radius:8px; background:rgba(255,255,255,.94); border:1px solid var(--dsw-alias-border-l1,#e9e9e9); }
    .qa-deps-legend-item { display:flex; align-items:center; gap:4px; font-size:11px; color:var(--dsw-alias-label-secondary,#70696b); }
    .qa-deps-legend-dot { display:inline-flex; align-items:center; justify-content:center; min-width:34px; height:15px; padding:0 4px; border-radius:4px; font-size:9.5px; font-weight:700; }
    .qa-deps-graph-empty { position:absolute; inset:0; display:flex; align-items:center; justify-content:center; padding:0 24px; color:var(--dsw-alias-label-tertiary,#9ca3af); font-size:12px; pointer-events:none; }
    .qa-deps-graph-count { position:absolute; right:12px; bottom:10px; padding:2px 8px; border:1px solid var(--dsw-alias-border-l2,#e5e7eb); border-radius:6px; background:rgba(255,255,255,.9); color:var(--dsw-alias-label-secondary,#6b7280); font-size:11px; pointer-events:none; }
    .qa-deps-flow { display:flex; flex-direction:column; gap:12px; padding:14px 16px; }
    .qa-deps-flow-group { border:1px solid var(--dsw-alias-border-l1,#eef0f3); border-radius:9px; overflow:hidden; }
    .qa-deps-flow-head { display:flex; align-items:center; gap:8px; flex-wrap:wrap; padding:9px 12px; background:var(--dsw-alias-card-fill,#fbfcfe); border-bottom:1px solid var(--dsw-alias-border-l1,#eef0f3); }
    .qa-deps-flow-name { font-size:12px; font-weight:600; }
    .qa-deps-flow-count { margin-left:auto; font-size:11px; color:var(--dsw-alias-label-tertiary,#8a94a6); }
    .qa-deps-flow-rows { display:flex; flex-direction:column; }
    .qa-deps-flow-row { display:grid; grid-template-columns:minmax(110px,1fr) 20px minmax(0,1.6fr) auto minmax(90px,1fr); align-items:center; gap:8px; padding:8px 12px; border-bottom:1px solid var(--dsw-alias-border-l1,#f5f7fa); font-size:11px; }
    .qa-deps-flow-row:last-child { border-bottom:0; }
    .qa-deps-flow-row .qa-mono { overflow-wrap:anywhere; }
    .qa-deps-flow-target { display:flex; align-items:center; gap:6px; min-width:0; }
    .qa-deps-flow-target .qa-mono { overflow-wrap:anywhere; }
    .qa-deps-arrow { text-align:center; color:var(--dsw-alias-label-tertiary,#9ca3af); }
    .qa-deps-param-in { display:inline-block; padding:1px 6px; border-radius:4px; border:1px solid var(--dsw-alias-border-l2,#e5e7eb); background:#f3f4f6; color:var(--dsw-alias-label-secondary,#4b5563); font-size:10px; font-weight:600; }
    .qa-deps-param-in-path { background:var(--dsw-alias-state-business-tertiary,#eef4fb); border-color:var(--dsw-alias-border-l3,#d5e5f5); color:var(--dsw-alias-state-business-primary,#247bbf); }
    .qa-deps-param-in-query { background:#ecfdf5; border-color:#b7ebd4; color:#047857; }
    .qa-deps-param-in-header { background:#fff7e6; border-color:#fde3b3; color:#b45309; }
    .qa-deps-param-in-body { background:#f5f3ff; border-color:#ddd6fe; color:#6d28d9; }
    .qa-deps-node-ref { display:flex; align-items:center; gap:6px; min-width:0; }
    .qa-deps-node-ref .qa-mono { white-space:nowrap; }
    .qa-deps-basis { max-width:280px; color:var(--dsw-alias-label-secondary,#6b7280); overflow-wrap:anywhere; }
    .qa-deps-table-wrap { overflow-x:auto; }
    .qa-deps-table-wrap .qa-table { min-width:860px; font-size:11px; }
    .qa-deps-table-wrap .qa-table th, .qa-deps-table-wrap .qa-table td { padding:7px 8px; white-space:nowrap; }
    .qa-deps-table-wrap .qa-badge { white-space:nowrap; }
    .qa-deps-table-wrap .qa-table td.qa-deps-basis { min-width:170px; white-space:normal; overflow-wrap:anywhere; }
    /* Web 自动化：脚本列表 / 脚本编辑 / 执行证据 */
    .qa-web-list { display:flex; flex-direction:column; }
    .qa-web-row { display:flex; flex-direction:column; gap:8px; padding:13px 16px; border-bottom:1px solid var(--dsw-alias-border-l1,#f2f4f7); }
    .qa-web-row:last-child { border-bottom:0; }
    .qa-web-row-top { display:flex; align-items:flex-start; gap:16px; }
    .qa-web-main { flex:1 1 auto; min-width:0; display:flex; flex-direction:column; gap:6px; }
    .qa-web-line { display:flex; align-items:center; gap:8px; flex-wrap:wrap; }
    .qa-web-name { font-size:13px; font-weight:600; }
    .qa-web-desc { font-size:12px; color:var(--dsw-alias-label-secondary,#6b7280); line-height:1.6; overflow-wrap:anywhere; }
    .qa-web-meta { display:flex; align-items:center; gap:14px; flex-wrap:wrap; font-size:11px; color:var(--dsw-alias-label-tertiary,#8a94a6); }
    .qa-web-actions { display:flex; align-items:center; gap:10px; flex:0 0 auto; padding-top:2px; }
    .qa-web-editor { width:100%; min-height:380px; box-sizing:border-box; font-family:ui-monospace, SFMono-Regular, Menlo, monospace; font-size:12px; line-height:1.6; padding:10px 12px; border:1px solid var(--dsw-alias-border-l2,#d5d9e0); border-radius:8px; background:var(--dsw-alias-card-fill,#fbfcfe); color:var(--dsw-alias-label-primary,#1f2328); resize:vertical; }
    .qa-web-editor:focus { outline:none; border-color:var(--dsw-alias-state-business-primary,#9dc3e6); box-shadow:0 0 0 2px color-mix(in srgb, var(--dsw-alias-state-business-primary,#247bbf) 15%, transparent); }
    .qa-web-editor-meta { display:flex; align-items:center; justify-content:space-between; gap:8px; flex-wrap:wrap; }
    .qa-check { display:flex; align-items:center; gap:6px; font-size:12px; color:var(--dsw-alias-label-secondary,#374151); }
    .qa-check input { margin:0; }
    .qa-evidence-grid { display:grid; grid-template-columns:repeat(auto-fill, minmax(220px, 1fr)); gap:12px; }
    .qa-evidence-item { border:1px solid var(--dsw-alias-border-l1,#eef0f3); border-radius:9px; background:var(--dsw-alias-card-fill,#fbfcfe); overflow:hidden; display:flex; flex-direction:column; }
    .qa-evidence-img { display:block; width:100%; height:auto; background:var(--dsw-alias-bg-base,#fff); }
    .qa-evidence-caption { display:flex; align-items:center; justify-content:space-between; gap:8px; padding:7px 10px; font-size:11px; color:var(--dsw-alias-label-secondary,#6b7280); border-top:1px solid var(--dsw-alias-border-l1,#eef0f3); }
    /* 运行中心：异步执行状态 / 取消 / 后台执行 */
    .qa-badge-queued { background:#eef2ff; color:#4338ca; border-color:#c7d2fe; }
    .qa-badge-running { background:#eff6ff; color:#1d4ed8; border-color:#bfdbfe; }
    .qa-badge-canceled { background:#f3f4f6; color:var(--dsw-alias-label-secondary,#6b7280); border-color:var(--dsw-alias-border-l2,#e5e7eb); }
    .qa-btn-danger { color:#b91c1c; border-color:#fecaca; background:var(--dsw-alias-bg-base,#fff); }
    .qa-btn-danger:hover:not(:disabled) { background:#fef2f2; border-color:#fca5a5; }
    .qa-table-actions .qa-btn-danger { color:#b91c1c; }
    .qa-run-live { display:flex; flex-direction:column; gap:8px; padding:12px 16px; }
    .qa-run-live-row { display:flex; align-items:center; gap:10px; flex-wrap:wrap; padding:8px 10px; border:1px solid var(--dsw-alias-border-l1,#eef0f3); border-radius:8px; background:var(--dsw-alias-card-fill,#fbfcfe); }
    .qa-run-live-id { font-family:ui-monospace, SFMono-Regular, Menlo, monospace; font-size:11px; color:var(--dsw-alias-label-secondary,#374151); }
    .qa-run-live-name { flex:1 1 auto; min-width:120px; font-size:12px; color:var(--dsw-alias-label-secondary,#374151); overflow:hidden; text-overflow:ellipsis; white-space:nowrap; }
    .qa-run-live-time { font-size:11px; color:var(--dsw-alias-label-tertiary,#8a94a6); }
    .qa-run-live-notice { margin:0 16px 12px; font-size:12px; color:#9a3412; background:#fff7ed; border:1px solid #fed7aa; border-radius:8px; padding:8px 10px; }
    .qa-run-poll-note { font-size:11px; color:var(--dsw-alias-label-tertiary,#8a94a6); }
    @media (max-width: 980px) {
      .qa-chart-grid { grid-template-columns:1fr; }
      .qa-drawer, .qa-drawer-wide, .qa-drawer-flow { width:100vw; }
      .qa-step-grid { grid-template-columns:1fr; }
      .qa-deps-layout { grid-template-columns:1fr; }
      .qa-deps-catalog { position:static; }
      .qa-deps-graph { height:420px; }
      .qa-deps-flow-row { grid-template-columns:1fr; }
    }

    /* ===== DSH 原生视觉对齐：Claude 主题 token + 原生控件几何（v1.9） ===== */
    .qa-module, .qa-page { color:var(--dsw-alias-label-primary,#161616); font-size:13px; -webkit-font-smoothing:antialiased; }
    .qa-workbench-top { align-items:center; gap:12px; padding:10px 24px; background:transparent; border-bottom:1px solid var(--dsw-alias-border-l1,#e9e9e9); }
    .qa-topnav { align-items:center; gap:2px; padding:2px; border-radius:14px; background:color-mix(in srgb, var(--dsw-alias-label-primary,#161616) 5%, transparent); }
    .qa-topnav-item { height:30px; padding:0 12px; border:0; border-radius:12px; font-size:14px; font-weight:500; line-height:20px; color:var(--dsw-alias-label-secondary,#70696b); }
    .qa-topnav-item:hover { color:var(--dsw-alias-label-primary,#161616); background:color-mix(in srgb, var(--dsw-alias-label-primary,#161616) 5%, transparent); }
    .qa-topnav-item-active { color:var(--dsw-alias-label-primary,#161616); background:var(--dsw-alias-bg-layer-3,#fff); box-shadow:inset 0 0 0 .5px var(--dsw-alias-border-l3,#cfcfcf); font-weight:500; }
    .qa-topnav-settings { height:32px; padding:0 12px; border-radius:12px; border:.5px solid var(--dsw-alias-border-l3,#cfcfcf); background:var(--dsw-alias-bg-base,#fff); color:var(--dsw-alias-label-secondary,#70696b); font-weight:500; }
    .qa-topnav-settings:hover { background:var(--dsw-alias-interactive-bg-hover,rgba(6,6,6,.08)); color:var(--dsw-alias-label-primary,#161616); }
    .qa-module-head { padding:20px 24px 12px; border-bottom:0; }
    .qa-module-title { font-size:20px; font-weight:500; letter-spacing:0; color:var(--dsw-alias-label-primary,#161616); }
    .qa-subnav { flex:0 0 208px; width:208px; padding:14px 10px 20px; gap:18px; border-right:1px solid var(--dsw-alias-border-l1,#e9e9e9); background:transparent; }
    .qa-subnav-title { padding:0 10px 4px; font-size:11px; font-weight:500; color:var(--dsw-alias-label-tertiary,#91888b); }
    .qa-subnav-eyebrow { font-size:9px; letter-spacing:.14em; color:var(--dsw-alias-label-tertiary,#91888b); }
    .qa-subnav-item { height:30px; padding:0 10px; border-radius:8px; font-size:13px; color:var(--dsw-alias-label-secondary,#70696b); display:flex; align-items:center; }
    .qa-subnav-item:hover { background:color-mix(in srgb, var(--dsw-alias-label-primary,#161616) 6%, transparent); color:var(--dsw-alias-label-primary,#161616); }
    .qa-subnav-item-active { background:var(--dsw-specific-sidebar-nav-item-active,#ebeef2); color:var(--dsw-alias-label-primary,#161616); font-weight:500; }
    .qa-content { padding:16px 24px 32px; }
    .qa-content-head { margin:0 0 14px; align-items:flex-start; }
    .qa-content-title { font-size:17px; font-weight:500; color:var(--dsw-alias-label-primary,#161616); }
    .qa-content-sub { margin-top:4px; color:var(--dsw-alias-label-secondary,#70696b); font-size:12.5px; }
    /* ===== v1.10 原生视觉对齐 =====
       数值来源：DSH 官方 primitives CSS（_button_1ulci/_input_14sgc/_field_181ew/_pill_rs966/
       _switch_1ik0f/_modal_1ytzq/_toast_af3m1）与内置「插件」「自动化任务」页实测；
       颜色一律走 --dsw-alias-* 主题变量，暗色主题自动跟随。 */
    .qa-content { max-width:1280px; margin:0 auto; width:100%; padding:22px 28px 76px; box-sizing:border-box; }
    .qa-content-title { font-size:20px; font-weight:500; line-height:1.3; color:var(--dsw-alias-label-primary,#161616); }
    .qa-content-sub { margin-top:6px; color:var(--dsw-alias-label-secondary,#70696b); font-size:13px; line-height:1.65; }
    .qa-module-head { padding:22px 28px 10px; max-width:1280px; margin:0 auto; width:100%; box-sizing:border-box; }
    .qa-module { font-size:14px; line-height:22px; }
    .qa-module-title { font-size:20px; font-weight:500; line-height:1.3; letter-spacing:0; color:var(--dsw-alias-label-primary,#161616); }
    /* 按钮：原生 md 36px/12 圆角/14px，sm 28px/8 圆角/12px；次级按钮为发丝描边 */
    .qa-btn { display:inline-flex; align-items:center; justify-content:center; gap:6px; height:36px; padding:0 14px; border:0; border-radius:var(--dsw-radius-md,12px); background:transparent; color:var(--dsw-alias-label-primary,#161616); font-size:14px; font-weight:400; line-height:22px; white-space:nowrap; cursor:pointer; box-shadow:inset 0 0 0 .5px var(--dsw-alias-border-l3,#cfcfcf); transition:background .12s ease, box-shadow .12s ease; }
    .qa-btn:hover:not(:disabled) { background:var(--dsw-alias-interactive-bg-hover,rgba(6,6,6,.08)); }
    .qa-btn:active:not(:disabled) { background:var(--dsw-alias-interactive-bg-active,rgba(6,6,6,.12)); }
    .qa-btn-primary { background:var(--dsw-alias-button-primary-fill,#d97757); color:var(--dsw-alias-label-primary-foreground,#fff); box-shadow:none; }
    .qa-btn-primary:hover:not(:disabled) { background:var(--dsw-alias-button-primary-hover,#c46343); }
    .qa-btn-danger { color:var(--dsw-alias-state-error-primary,#ec1313); box-shadow:inset 0 0 0 .5px color-mix(in srgb, var(--dsw-alias-state-error-primary,#ec1313) 45%, transparent); }
    .qa-btn-danger:hover:not(:disabled) { background:color-mix(in srgb, var(--dsw-alias-state-error-primary,#ec1313) 8%, transparent); }
    .qa-btn-sm { height:28px; padding:0 10px; font-size:12px; line-height:18px; border-radius:var(--dsw-radius-sm,8px); }
    .qa-btn:disabled { opacity:.4; cursor:not-allowed; }
    .qa-btn:focus-visible { outline:2px solid var(--dsw-alias-state-business-primary,#d97757); outline-offset:2px; }
    .qa-file-btn { position:relative; overflow:hidden; cursor:pointer; }
    .qa-table-actions { gap:6px; }
    .qa-table .qa-btn, .qa-table-actions .qa-btn, .qa-drawer .qa-table .qa-btn { height:28px; padding:0 10px; font-size:12px; border-radius:var(--dsw-radius-sm,8px); margin:0; }
    .qa-link { color:var(--dsw-alias-link,#bf6446); font-size:13px; border-radius:6px; }
    .qa-link:hover { text-decoration:underline; }
    /* 输入控件：原生 field 34px/12 圆角/发丝边框/13px；聚焦仅变强调色边框 */
    .qa-input, .qa-select, .qa-field input, .qa-field select, .qa-field textarea, .qa-toolbar input, .qa-toolbar select { height:34px; border-radius:var(--dsw-radius-md,12px); border:.5px solid var(--dsw-alias-border-l4,#d9dde3); background:var(--dsw-alias-bg-layer-1,#fff); color:var(--dsw-alias-label-primary,#161616); font-size:13px; line-height:1.5; padding:0 12px; }
    .qa-field textarea, .qa-input.qa-textarea { height:auto; min-height:88px; padding:10px 12px; line-height:1.65; }
    .qa-input:hover, .qa-select:hover, .qa-field input:hover, .qa-field select:hover, .qa-field textarea:hover, .qa-toolbar input:hover, .qa-toolbar select:hover { border-color:var(--dsw-alias-border-l3,#cfcfcf); }
    .qa-input:focus, .qa-select:focus, .qa-field input:focus, .qa-field select:focus, .qa-field textarea:focus, .qa-toolbar input:focus, .qa-toolbar select:focus { outline:none; border-color:var(--dsw-alias-state-business-primary,#d97757); box-shadow:none; }
    .qa-input::placeholder, .qa-field input::placeholder, .qa-field textarea::placeholder { color:var(--dsw-alias-label-dimmed,#b2acae); }
    .qa-field { gap:6px; }
    .qa-field label { font-size:13px; font-weight:500; color:var(--dsw-alias-label-primary,#161616); }
    .qa-form { background:var(--dsw-alias-bg-layer-1,#fafafa); border-top:.5px solid var(--dsw-alias-border-l2,#dedede); padding:16px 18px; border-radius:12px; }
    /* 卡片 / 面板：原生 radius-lg 16px + 发丝描边；KPI 数字 28/500 */
    .qa-card { border-radius:var(--dsw-radius-xl,20px); border:.5px solid var(--dsw-alias-settings-card-stroke,#00000029); background:var(--dsw-alias-bg-layer-2,#fff); padding:14px 16px; }
    .qa-card h3 { font-size:13px; font-weight:500; color:var(--dsw-alias-label-secondary,#70696b); margin-bottom:6px; }
    .qa-num { font-size:28px; font-weight:500; letter-spacing:-.02em; font-variant-numeric:tabular-nums; color:var(--dsw-alias-label-primary,#161616); }
    .qa-panel { border-radius:var(--dsw-radius-xl,20px); border:.5px solid var(--dsw-alias-settings-card-stroke,#00000029); background:var(--dsw-alias-bg-layer-2,#fff); }
    .qa-panel-head { padding:14px 18px; border-bottom:.5px solid var(--dsw-alias-border-l2,#dedede); }
    .qa-panel-head h3 { font-size:14px; font-weight:500; }
    /* 表格：表头 12/500 secondary + 浅底，行 13px、44px 高、发丝分隔、悬停 3% 着色 */
    .qa-table { font-size:13px; }
    .qa-table th { height:38px; padding:0 16px; font-size:12px; font-weight:500; color:var(--dsw-alias-label-secondary,#70696b); background:var(--dsw-alias-bg-layer-1,#fafafa); border-bottom:.5px solid var(--dsw-alias-border-l2,#dedede); }
    .qa-table td { padding:10px 16px; color:var(--dsw-alias-label-primary,#161616); border-bottom:.5px solid var(--dsw-alias-border-l1,#e9e9e9); vertical-align:middle; line-height:1.55; }
    .qa-table tbody tr:last-child td { border-bottom:0; }
    .qa-table tbody tr:hover td { background:color-mix(in srgb, var(--dsw-alias-label-primary,#161616) 3%, transparent); }
    .qa-mono { font-family:ui-monospace, SFMono-Regular, Menlo, monospace; font-size:12px; color:var(--dsw-alias-label-secondary,#70696b); }
    /* 徽标 / 胶囊：原生 pill 24px、999 圆角、12px；语义色全部 token 化 */
    .qa-badge, .qa-pill, .qa-sev, .qa-defect-status { display:inline-flex; align-items:center; gap:4px; height:20px; padding:0 7px; border-radius:999px; border:0; font-size:11px; font-weight:500; line-height:1; white-space:nowrap; }
    .qa-badge { display:inline-flex; }
    .qa-badge-draft { background:color-mix(in srgb, var(--dsw-alias-state-warn-primary,#f59e0b) 14%, transparent); color:color-mix(in srgb, var(--dsw-alias-state-warn-primary,#f59e0b) 72%, var(--dsw-alias-label-primary,#161616)); }
    .qa-badge-confirmed { background:color-mix(in srgb, var(--dsw-alias-state-success-primary,#22c55e) 14%, transparent); color:color-mix(in srgb, var(--dsw-alias-state-success-primary,#22c55e) 66%, var(--dsw-alias-label-primary,#161616)); }
    .qa-badge-deprecated { background:color-mix(in srgb, var(--dsw-alias-label-primary,#161616) 7%, transparent); color:var(--dsw-alias-label-secondary,#70696b); }
    .qa-badge-failed { background:color-mix(in srgb, var(--dsw-alias-state-error-primary,#ec1313) 12%, transparent); color:var(--dsw-alias-state-error-primary,#ec1313); }
    .qa-badge-running { background:color-mix(in srgb, var(--dsw-alias-state-business-primary,#d97757) 14%, transparent); color:color-mix(in srgb, var(--dsw-alias-state-business-primary,#d97757) 78%, var(--dsw-alias-label-primary,#161616)); }
    .qa-badge-queued { background:color-mix(in srgb, var(--dsw-alias-label-primary,#161616) 7%, transparent); color:var(--dsw-alias-label-secondary,#70696b); }
    .qa-badge-canceled { background:color-mix(in srgb, var(--dsw-alias-label-primary,#161616) 7%, transparent); color:var(--dsw-alias-label-tertiary,#91888b); }
    .qa-badge-version { display:inline-flex; align-items:center; height:24px; padding:0 8px; border-radius:999px; font-size:12px; background:var(--dsw-alias-state-business-tertiary,#f6ded7); color:var(--dsw-alias-state-business-primary,#d97757); border:0; }
    .qa-tag { display:inline-flex; align-items:center; gap:4px; height:24px; padding:0 8px; border-radius:999px; background:var(--dsw-alias-bg-layer-2,#f3f4f6); color:var(--dsw-alias-label-secondary,#70696b); font-size:12px; }
    /* 进度 / 图表 */
    .qa-progress { height:6px; border-radius:999px; background:color-mix(in srgb, var(--dsw-alias-label-primary,#161616) 8%, transparent); }
    .qa-progress-fill { background:var(--dsw-alias-state-business-primary,#d97757); }
    .qa-sev-bar { height:6px; border-radius:999px; background:color-mix(in srgb, var(--dsw-alias-label-primary,#161616) 8%, transparent); }
    /* 筛选栏 / 工具条 */
    .qa-filter-bar { padding:12px 16px; background:var(--dsw-alias-bg-layer-1,#fafafa); border-bottom:.5px solid var(--dsw-alias-border-l1,#e9e9e9); gap:8px; flex-wrap:wrap; }
    .qa-toolbar { border-radius:var(--dsw-radius-lg,16px); border:.5px solid var(--dsw-alias-border-l2,#dedede); background:var(--dsw-alias-bg-layer-2,#fff); }
    /* 抽屉：原生面板 28px 圆角 + 突出阴影，标题 16/500 */
    .qa-drawer-mask { background:color-mix(in srgb, var(--dsw-alias-label-primary,#161616) 28%, transparent); }
    .qa-drawer { width:480px; background:var(--dsw-alias-bg-layer-2,#fff); border-left:.5px solid var(--dsw-alias-border-l2,#dedede); box-shadow:var(--dsw-elevation-prominent,0 24px 60px rgba(0,0,0,.18)); }
    .qa-drawer-wide { width:680px; }
    .qa-drawer-flow { width:600px; }
    .qa-drawer-head { padding:20px 24px; border-bottom:.5px solid var(--dsw-alias-border-l2,#dedede); }
    .qa-drawer-title { font-size:16px; font-weight:500; line-height:24px; }
    .qa-drawer-body { padding:18px 24px 32px; }
    .qa-drawer-section { border:.5px solid var(--dsw-alias-border-l2,#dedede); border-radius:var(--dsw-radius-md,12px); padding:14px 16px; }
    .qa-drawer-section h4 { font-size:13px; font-weight:500; color:var(--dsw-alias-label-secondary,#70696b); }
    /* 模态：原生 dialog 560 宽/28 圆角/突出阴影；遮罩模糊 */
    .qa-modal-mask { position:fixed; inset:0; z-index:1300; background:color-mix(in srgb, var(--dsw-alias-label-primary,#161616) 22%, transparent); backdrop-filter:blur(2px); display:flex; align-items:center; justify-content:center; padding:24px; }
    .qa-modal { width:min(560px,100%); max-height:calc(100vh - 48px); overflow:auto; background:var(--dsw-alias-bg-layer-2,#fff); border-radius:var(--dsw-radius-panel,28px); box-shadow:var(--dsw-elevation-prominent,0 24px 60px rgba(0,0,0,.18)); padding:0 0 20px; display:flex; flex-direction:column; gap:0; }
    .qa-modal-title { margin:0; padding:22px 24px 0; font-size:16px; font-weight:500; line-height:24px; color:var(--dsw-alias-label-primary,#161616); }
    .qa-modal-desc { margin:8px 0 0; padding:0 24px; font-size:13px; color:var(--dsw-alias-label-secondary,#70696b); line-height:1.7; }
    .qa-modal > :not(.qa-modal-title):not(.qa-modal-desc):not(.qa-modal-foot) { margin:16px 24px 0; }
    .qa-modal-foot { display:flex; justify-content:flex-end; gap:8px; padding:20px 24px 0; }
    /* Toast：原生位于顶部居中，16 圆角、14px、lv3 阴影 */
    .qa-toast { position:fixed; top:40px; left:50%; transform:translateX(-50%); background:var(--dsw-alias-toast-bg,#353638); color:var(--dsw-alias-toast-label,#fff); padding:12px 16px; border-radius:var(--dsw-radius-lg,16px); font-size:14px; line-height:22px; box-shadow:var(--dsw-shadow-lv3,0 12px 32px rgba(0,0,0,.2)); z-index:2000; max-width:min(640px,calc(100vw - 48px)); }
    .qa-toast-error { background:var(--dsw-alias-state-error-primary,#ec1313); }
    /* 空态：图标 + 14/500 标题 + 13 说明 + CTA（对齐内置「自动化任务」空态） */
    .qa-empty { display:flex; flex-direction:column; align-items:center; gap:8px; padding:48px 16px; text-align:center; color:var(--dsw-alias-label-tertiary,#91888b); font-size:13px; }
    .qa-empty-icon { color:var(--dsw-alias-label-tertiary,#91888b); opacity:.9; line-height:0; }
    .qa-empty-title { font-size:14px; font-weight:500; color:var(--dsw-alias-label-tertiary,#91888b); }
    .qa-empty-desc { font-size:13px; color:var(--dsw-alias-label-tertiary,#91888b); line-height:1.7; max-width:460px; }
    .qa-empty-action { margin-top:6px; }
    .qa-empty-state { display:flex; flex-direction:column; align-items:center; gap:8px; padding:48px 16px; text-align:center; }
    .qa-empty-title, .qa-empty-desc, .qa-empty-action { display:block; }
    /* 覆盖审计/覆盖率这类「没有缺口」属于好消息，不用空态图标，避免新手误读成缺数据。 */
    .qa-positive-state { display:flex; align-items:center; gap:8px; padding:14px 4px; }
    .qa-loading { display:inline-flex; align-items:center; gap:8px; color:var(--dsw-alias-label-tertiary,#91888b); font-size:13px; }
    .qa-spinner { width:14px; height:14px; border-radius:50%; border:2px solid var(--dsw-alias-border-l2,#dedede); border-top-color:var(--dsw-alias-state-business-primary,#d97757); animation:qa-spin .7s linear infinite; }
    @keyframes qa-spin { to { transform:rotate(360deg); } }
    .qa-placeholder { border:.5px solid var(--dsw-alias-border-l2,#dedede); border-radius:var(--dsw-radius-lg,16px); background:var(--dsw-alias-bg-layer-1,#fafafa); padding:48px 20px; color:var(--dsw-alias-label-tertiary,#91888b); font-size:13px; }
    .qa-hint { color:var(--dsw-alias-label-secondary,#70696b); font-size:13px; line-height:1.65; }
    .qa-error { border:.5px solid color-mix(in srgb, var(--dsw-alias-state-error-primary,#ec1313) 35%, transparent); background:color-mix(in srgb, var(--dsw-alias-state-error-primary,#ec1313) 7%, transparent); color:var(--dsw-alias-state-error-primary,#ec1313); padding:8px 12px; border-radius:var(--dsw-radius-md,12px); font-size:13px; }
    .qa-success { background:color-mix(in srgb, var(--dsw-alias-state-success-primary,#22c55e) 10%, transparent); color:color-mix(in srgb, var(--dsw-alias-state-success-primary,#22c55e) 70%, var(--dsw-alias-label-primary,#161616)); border:.5px solid color-mix(in srgb, var(--dsw-alias-state-success-primary,#22c55e) 32%, transparent); border-radius:var(--dsw-radius-md,12px); }
    .qa-ai-answer { background:var(--dsw-alias-bg-layer-1,#fafafa); border:.5px solid var(--dsw-alias-border-l2,#dedede); border-radius:var(--dsw-radius-lg,16px); color:var(--dsw-alias-label-primary,#161616); }
    .qa-followup-actions { display:flex; flex-wrap:wrap; gap:8px; padding:0 16px 6px; }
    .qa-planned-links { display:flex; flex-wrap:wrap; gap:8px; margin-top:12px; }
    .qa-quick-links { display:flex; flex-wrap:wrap; align-items:center; gap:8px; }
    /* DSH 原生风格自定义下拉选择（替换原生 <select>） */
    .qa-select-wrap { position:relative; display:inline-flex; min-width:132px; max-width:100%; }
    .qa-field > .qa-select-wrap, .qa-form > label > .qa-select-wrap { width:100%; }
    .qa-select-trigger {
      width:100%; height:34px; padding:0 10px 0 12px; border-radius:var(--dsw-radius-md,12px);
      border:.5px solid var(--dsw-alias-border-l4,#d0d0d0); background:var(--dsw-alias-bg-layer-3,var(--dsw-alias-bg-base,#fff));
      color:var(--dsw-alias-label-primary,#161616); font:inherit; font-size:13px; line-height:1;
      display:inline-flex; align-items:center; justify-content:space-between; gap:8px; cursor:pointer;
      text-align:left; transition:border-color .12s ease, background .12s ease; box-sizing:border-box;
    }
    .qa-select-trigger:hover:not(:disabled) { border-color:var(--dsw-alias-border-l3,#b5b5b5); background:var(--dsw-alias-interactive-bg-hover,rgba(6,6,6,.03)); }
    .qa-select-trigger:focus-visible, .qa-select-trigger[aria-expanded="true"] { border-color:var(--dsw-alias-state-business-primary,#d97757); outline:none; }
    .qa-select-trigger:disabled { opacity:.45; cursor:not-allowed; }
    .qa-select-label { overflow:hidden; text-overflow:ellipsis; white-space:nowrap; min-width:0; flex:1; }
    .qa-select-chevron { flex:0 0 auto; color:var(--dsw-alias-label-secondary,#70696b); transition:transform .14s ease; }
    .qa-select-trigger[aria-expanded="true"] .qa-select-chevron { transform:rotate(180deg); }
    .qa-select-menu {
      position:absolute; top:calc(100% + 6px); left:0; min-width:100%; width:max-content; max-width:340px; max-height:280px;
      overflow-y:auto; z-index:1050; padding:6px; border-radius:var(--dsw-radius-lg,16px);
      background:var(--dsw-alias-bg-layer-2,#fff);
      box-shadow:var(--dsw-elevation-prominent,0 0 0 .5px rgba(0,0,0,.16), 0 4px 16px rgba(0,0,0,.08), 0 0 24px rgba(0,0,0,.06));
      display:flex; flex-direction:column; gap:2px; box-sizing:border-box;
    }
    .qa-select-menu-up { top:auto; bottom:calc(100% + 6px); }
    .qa-select-option {
      width:100%; border:0; border-radius:10px; padding:8px 10px; background:transparent;
      color:var(--dsw-alias-label-primary,#161616); font:inherit; font-size:13px; line-height:1.4;
      display:flex; align-items:center; justify-content:space-between; gap:10px; text-align:left; cursor:pointer;
      transition:background .1s ease;
    }
    .qa-select-option:hover:not(:disabled) { background:var(--dsw-alias-interactive-bg-hover,rgba(6,6,6,.06)); }
    .qa-select-option-active { background:color-mix(in srgb, var(--dsw-alias-state-business-primary,#d97757) 10%, transparent); font-weight:500; }
    .qa-select-option:disabled { opacity:.42; cursor:not-allowed; }
    .qa-select-check { flex:0 0 auto; color:var(--dsw-alias-state-business-primary,#d97757); }
    /* 实验性标签：对齐 DSH 内置「插件」页样式 */
    .qa-exp-badge {
      display:inline-flex; align-items:center; height:18px; padding:0 6px; border-radius:999px;
      font-size:10.5px; font-weight:500; line-height:1; letter-spacing:.01em; flex:0 0 auto;
      background:color-mix(in srgb, var(--dsw-alias-state-warn-primary,#f59e0b) 14%, transparent);
      color:color-mix(in srgb, var(--dsw-alias-state-warn-primary,#f59e0b) 78%, var(--dsw-alias-label-primary,#161616));
    }
    /* 左侧二级导航：父菜单加粗主色可折叠，子菜单缩进次色，层级清晰 */
    .qa-subnav-group { display:flex; flex-direction:column; gap:2px; margin-bottom:10px; }
    .qa-subnav-title {
      width:100%; border:0; background:transparent; padding:6px 8px; border-radius:8px;
      display:flex; align-items:center; justify-content:space-between; gap:6px; cursor:pointer;
      font:inherit; font-size:13.5px; font-weight:600; color:var(--dsw-alias-label-primary,#161616);
      text-align:left; transition:background .12s ease;
    }
    .qa-subnav-title:hover { background:var(--dsw-alias-interactive-bg-hover,rgba(6,6,6,.05)); }
    .qa-subnav-title-chevron { flex:0 0 auto; color:var(--dsw-alias-label-secondary,#70696b); transition:transform .14s ease; }
    .qa-subnav-title-collapsed .qa-subnav-title-chevron { transform:rotate(-90deg); }
    .qa-subnav-item {
      display:flex; align-items:center; justify-content:space-between; gap:6px;
      padding:0 10px 0 22px; font-size:13px; font-weight:400; color:var(--dsw-alias-label-secondary,#70696b);
    }
    .qa-subnav-item-active { font-weight:500; color:var(--dsw-alias-label-primary,#161616); }
    .qa-subnav-item-label { overflow:hidden; text-overflow:ellipsis; white-space:nowrap; }
    /* 系统设置「测试工作台」父子树状列表 */
    .qa-tree-wrap { width:100%; max-width:100%; min-width:0; box-sizing:border-box; overflow-x:hidden; }
    .qa-tree-wrap .qa-input { width:100%; max-width:100%; box-sizing:border-box; }
    .qa-tree-card { width:100%; box-sizing:border-box; border:.5px solid var(--dsw-alias-border-l2,#dedede); border-radius:14px; background:var(--dsw-alias-bg-layer-2,#fff); overflow:hidden; }
    .qa-topnav { flex-wrap:nowrap !important; overflow-x:auto; scrollbar-width:none; max-width:100%; }
    .qa-topnav::-webkit-scrollbar { display:none; }
    .qa-topnav-item { white-space:nowrap; flex:0 0 auto; padding:0 10px !important; font-size:13.5px !important; }
    .qa-tree-parent { display:flex; align-items:center; justify-content:space-between; gap:10px; padding:12px 14px; border-bottom:.5px solid var(--dsw-alias-border-l1,#e9e9e9); }
    .qa-tree-parent:last-child { border-bottom:0; }
    .qa-tree-parent-btn { display:flex; align-items:center; gap:8px; border:0; background:transparent; padding:0; cursor:pointer; color:var(--dsw-alias-label-primary,#161616); font:inherit; font-size:14px; font-weight:600; flex:1; text-align:left; min-width:0; }
    .qa-tree-parent-meta { font-size:12px; font-weight:400; color:var(--dsw-alias-label-tertiary,#91888b); }
    .qa-tree-children { background:var(--dsw-alias-bg-layer-1,#fafafa); padding:4px 14px 8px 34px; display:flex; flex-direction:column; gap:2px; border-bottom:.5px solid var(--dsw-alias-border-l1,#e9e9e9); }
    .qa-tree-child { display:flex; align-items:center; justify-content:space-between; gap:10px; padding:7px 0; font-size:13px; color:var(--dsw-alias-label-secondary,#70696b); }
    /* 快速开始引导卡片：宽松舒展排版 + 同级主标题 */
    .qa-qs-section { display:flex; flex-direction:column; gap:16px; margin-bottom:12px; }
    .qa-qs-grid { display:grid; grid-template-columns:repeat(4, minmax(0, 1fr)); gap:16px; }
    @media (max-width: 1180px) { .qa-qs-grid { grid-template-columns:repeat(2, minmax(0, 1fr)); } }
    .qa-qs-card {
      display:flex; flex-direction:column; gap:12px; padding:20px; border-radius:var(--dsw-radius-lg,16px);
      border:.5px solid var(--dsw-alias-settings-card-stroke,var(--dsw-alias-border-l2,#dedede));
      background:var(--dsw-alias-bg-layer-2,#fff); text-align:left; cursor:pointer; transition:border-color .14s ease, background .14s ease;
      min-height:142px; box-sizing:border-box;
    }
    .qa-qs-card:hover { border-color:var(--dsw-alias-state-business-primary,#d97757); background:color-mix(in srgb, var(--dsw-alias-state-business-primary,#d97757) 3%, var(--dsw-alias-bg-layer-2,#fff)); }
    .qa-qs-card-head { display:flex; align-items:center; justify-content:space-between; gap:8px; }
    .qa-qs-card-title { font-size:14.5px; font-weight:600; color:var(--dsw-alias-label-primary,#161616); }
    .qa-qs-card-tag { font-size:11px; padding:2px 8px; border-radius:999px; background:var(--dsw-alias-state-business-tertiary,#f6ded7); color:var(--dsw-alias-state-business-primary,#d97757); font-weight:500; flex:0 0 auto; }
    .qa-qs-card-desc { font-size:13px; line-height:1.65; color:var(--dsw-alias-label-secondary,#70696b); flex:1; }
    .qa-qs-card-cta { font-size:13px; font-weight:500; color:var(--dsw-alias-state-business-primary,#d97757); margin-top:2px; }
    .qa-major-heading { font-size:20px; font-weight:600; line-height:1.35; color:var(--dsw-alias-label-primary,#161616); margin:0; display:flex; align-items:center; gap:8px; }
    .qa-section-heading { font-size:20px; font-weight:600; line-height:1.35; color:var(--dsw-alias-label-primary,#161616); margin:16px 0 4px; display:flex; align-items:center; gap:8px; }
    .qa-btn-icon { display:inline-flex; align-items:center; justify-content:center; flex:0 0 auto; }
    .qa-btn { display:inline-flex; align-items:center; justify-content:center; gap:6px; }
    /* 顶部栏左右分区 + 侧边栏收起按钮 + 全局工作区切换器 */
    .qa-workbench-top-left { display:flex; align-items:center; gap:8px; min-width:0; flex:1; }
    .qa-workbench-top-right { display:flex; align-items:center; gap:8px; flex:0 0 auto; }
    .qa-subnav-toggle {
      width:30px; height:30px; padding:0; border-radius:8px; border:.5px solid transparent;
      background:transparent; color:var(--dsw-alias-label-secondary,#70696b);
      display:inline-flex; align-items:center; justify-content:center; cursor:pointer; flex:0 0 auto;
      transition:background .12s ease, color .12s ease, border-color .12s ease;
    }
    .qa-subnav-toggle:hover { background:var(--dsw-alias-interactive-bg-hover,rgba(6,6,6,.06)); color:var(--dsw-alias-label-primary,#161616); }
    .qa-subnav-toggle:focus-visible { outline:2px solid var(--dsw-alias-state-business-primary,#d97757); outline-offset:1px; }
    .qa-subnav-head { display:flex; align-items:center; justify-content:space-between; gap:6px; padding:0 4px 8px 8px; margin-bottom:4px; border-bottom:.5px solid var(--dsw-alias-border-l1,#e9e9e9); }
    .qa-subnav-head-title { font-size:12px; font-weight:600; color:var(--dsw-alias-label-secondary,#70696b); overflow:hidden; text-overflow:ellipsis; white-space:nowrap; }
    .qa-workspace-select .qa-select-wrap { min-width:156px; max-width:220px; }
    .qa-workspace-select .qa-select-trigger { height:32px; border-radius:10px; font-size:12.5px; }
    .qa-workspace-select .qa-select-menu { right:0; left:auto; }
    .qa-table .qa-select-wrap { max-width:220px; }
    .qa-settings-rows { display:flex; flex-direction:column; }
    /* 开关：原生 36x20、拇指 16、强调色开启 */
    .qa-switch { position:relative; flex:0 0 auto; width:36px; height:20px; padding:2px; border:0; border-radius:999px; background:var(--dsw-alias-border-l3,#cfcfcf); cursor:pointer; transition:background .12s ease; }
    .qa-switch:focus-visible { outline:2px solid var(--dsw-alias-state-business-primary,#d97757); outline-offset:2px; }
    .qa-switch-on { background:var(--dsw-alias-brand-primary,var(--dsw-alias-button-primary-fill,#d97757)); }
    .qa-switch:disabled { opacity:.4; cursor:not-allowed; }
    .qa-switch-thumb { position:absolute; top:2px; left:2px; width:16px; height:16px; border-radius:50%; background:var(--dsw-alias-label-primary-foreground,#fff); transition:left .12s ease; }
    .qa-switch-on .qa-switch-thumb { left:18px; }
    /* 分段控制 / 标签页：原生容器 30px + 2px 内边距、白底药丸 */
    .qa-tabs, .qa-seg { display:inline-flex; gap:2px; align-items:center; padding:2px; border-radius:14px; background:color-mix(in srgb, var(--dsw-alias-label-primary,#161616) 5%, var(--dsw-alias-bg-base,#fff)); width:max-content; }
    .qa-tab, .qa-seg-item { height:30px; padding:0 12px; border:0; border-radius:var(--dsw-radius-md,12px); background:transparent; color:var(--dsw-alias-label-secondary,#70696b); font-size:14px; font-weight:500; line-height:1; cursor:pointer; }
    .qa-tab:hover, .qa-seg-item:hover { color:var(--dsw-alias-label-primary,#161616); }
    .qa-tab-active, .qa-seg-item-active { background:var(--dsw-alias-bg-base,#fff); color:var(--dsw-alias-label-primary,#161616); box-shadow:0 0 0 .5px rgba(0,0,0,.08); }
    .qa-seg-item-active { font-weight:500; }
    .qa-deps-tabs { border-bottom:.5px solid var(--dsw-alias-border-l1,#e9e9e9); background:transparent; gap:4px; padding:6px 12px; }
    /* 表格内容细节 */
    .qa-kpis-5 { grid-template-columns:repeat(5, minmax(0, 1fr)); }
    @media (max-width: 1240px) { .qa-kpis-5 { grid-template-columns:repeat(3, minmax(0, 1fr)); } }
    .qa-table td:last-child { white-space:nowrap; }
    .qa-table td .qa-row { flex-wrap:nowrap; }
    .qa-table td.qa-mono { white-space:nowrap; }
    .qa-ellipsis { overflow:hidden; text-overflow:ellipsis; white-space:nowrap; min-width:0; }
    .qa-table td.qa-col-name { min-width:180px; max-width:200px; }
    .qa-api-meta { display:flex; align-items:center; gap:8px; margin-top:3px; flex-wrap:wrap; row-gap:2px; justify-content:flex-start; }
    .qa-table td.qa-col-title { max-width:260px; }
    .qa-table td.qa-table-actions { white-space:nowrap; }
    .qa-table th.qa-nowrap, .qa-table td.qa-nowrap { white-space:nowrap; width:1%; }
    .qa-table td.qa-col-method { max-width:240px; }
    .qa-table td.qa-col-method .qa-mono { display:inline-block; max-width:160px; overflow:hidden; text-overflow:ellipsis; white-space:nowrap; vertical-align:middle; }
    .qa-content .qa-table th, .qa-content .qa-table td { padding:10px 12px; }
    .qa-table-fixed { table-layout:fixed; width:100%; }
    .qa-content .qa-table .qa-table-actions .qa-btn { padding:0 8px; }
    .qa-content .qa-table .qa-table-actions { gap:4px; }
    .qa-kpi-note { font-size:12px; color:var(--dsw-alias-label-tertiary,#91888b); line-height:1.6; }
    /* 使用流程卡（测试概览） */
    .qa-flow-steps { display:grid; grid-template-columns:repeat(4,minmax(0,1fr)); gap:12px; }
    .qa-flow-step { display:flex; flex-direction:column; gap:6px; padding:16px 18px; border:.5px solid var(--dsw-alias-border-l2,#dedede); border-radius:var(--dsw-radius-lg,16px); background:var(--dsw-alias-bg-layer-2,#fff); }
    .qa-flow-step-no { width:24px; height:24px; border-radius:999px; background:var(--dsw-alias-state-business-tertiary,#f6ded7); color:var(--dsw-alias-state-business-primary,#d97757); font-size:12px; font-weight:600; display:inline-flex; align-items:center; justify-content:center; }
    .qa-flow-step-title { font-size:14px; font-weight:500; color:var(--dsw-alias-label-primary,#161616); }
    .qa-flow-step-desc { font-size:13px; color:var(--dsw-alias-label-tertiary,#91888b); line-height:1.6; }
    .qa-flow-step-value { font-size:22px; font-weight:500; color:var(--dsw-alias-label-primary,#161616); line-height:1.2; }
    @media (max-width: 1100px) { .qa-flow-steps { grid-template-columns:repeat(2,minmax(0,1fr)); } }
    /* 推迟页（视频有、外部依赖未就绪）：诚实说明原因与当前可用替代 */
    .qa-planned { display:flex; flex-direction:column; gap:14px; padding:24px; }
    .qa-planned-head { display:flex; align-items:center; gap:10px; }
    .qa-planned-kicker { font-size:13px; color:var(--dsw-alias-label-tertiary,#91888b); }
    .qa-planned-reason { margin:0; font-size:13px; line-height:1.8; color:var(--dsw-alias-label-secondary,#70696b); }
    .qa-planned-now { border:.5px solid var(--dsw-alias-border-l2,#dedede); border-radius:var(--dsw-radius-md,12px); background:var(--dsw-alias-bg-layer-1,#fafafa); padding:14px 16px; }
    .qa-planned-now strong { display:block; font-size:13px; font-weight:500; color:var(--dsw-alias-label-secondary,#70696b); margin-bottom:6px; }
    .qa-planned-now ul { margin:0; padding-left:18px; display:flex; flex-direction:column; gap:4px; }
    .qa-planned-now li { font-size:13px; line-height:1.7; color:var(--dsw-alias-label-primary,#161616); }

    /* 面板头与工具栏：标题不换行，操作区允许换行（窄屏不挤压标题） */
    .qa-panel-head { flex-wrap:wrap; row-gap:8px; }
    .qa-panel-head h3 { white-space:nowrap; }
    .qa-table-actions { flex-wrap:wrap; row-gap:6px; }
    /* 遗留内联表单统一成 DS 控件：label 直挂的 input/select/textarea 自动套原生样式 */
    .qa-form > label { display:flex; flex-direction:column; gap:6px; font-size:13px; font-weight:500; color:var(--dsw-alias-label-primary,#161616); }
    .qa-form > label > input:not(.qa-input):not([type="checkbox"]):not([type="radio"]),
    .qa-form > label > select:not(.qa-select),
    .qa-form > label > textarea {
      width:100%; box-sizing:border-box; font:inherit; font-size:13px; font-weight:400;
      color:var(--dsw-alias-label-primary,#161616); background:var(--dsw-alias-bg-layer-1,#fff);
      border:.5px solid var(--dsw-alias-border-l4,#d0d0d0); border-radius:var(--dsw-radius-md,12px);
      padding:0 12px; height:34px; outline:none; transition:border-color .15s ease;
    }
    .qa-form > label > textarea { height:auto; min-height:140px; padding:9px 12px; line-height:1.65; resize:vertical; font-family:var(--dsw-font-mono,ui-monospace,SFMono-Regular,Menlo,monospace); }
    .qa-form > label > input:focus,
    .qa-form > label > select:focus,
    .qa-form > label > textarea:focus { border-color:var(--dsw-alias-state-business-primary,#d97757); }
    .qa-form > label > input::placeholder,
    .qa-form > label > textarea::placeholder { color:var(--dsw-alias-label-tertiary,#91888b); }
    .qa-form-actions > button:not(.qa-btn) { height:36px; padding:0 14px; border:0; border-radius:var(--dsw-radius-md,12px); background:var(--dsw-alias-button-primary-fill,#d97757); color:var(--dsw-alias-label-primary-foreground,#fff); font-size:14px; font-weight:500; cursor:pointer; }
    .qa-form-actions > button:not(.qa-btn):disabled { opacity:.4; cursor:not-allowed; }
    /* Field / Drawer 里未显式带 class 的控件也套原生样式，避免遗留裸控件 */
    .qa-field > input:not(.qa-input):not([type="checkbox"]):not([type="radio"]),
    .qa-field > select:not(.qa-select),
    .qa-field > textarea,
    .qa-drawer label > input:not(.qa-input):not([type="checkbox"]):not([type="radio"]),
    .qa-drawer label > select:not(.qa-select),
    .qa-drawer label > textarea {
      width:100%; box-sizing:border-box; font:inherit; font-size:13px; font-weight:400;
      color:var(--dsw-alias-label-primary,#161616); background:var(--dsw-alias-bg-layer-1,#fff);
      border:.5px solid var(--dsw-alias-border-l4,#d0d0d0); border-radius:var(--dsw-radius-md,12px);
      padding:0 12px; height:34px; outline:none; transition:border-color .15s ease;
    }
    .qa-field > textarea, .qa-drawer label > textarea { height:auto; min-height:120px; padding:9px 12px; line-height:1.65; resize:vertical; font-family:var(--dsw-font-mono,ui-monospace,SFMono-Regular,Menlo,monospace); }
    .qa-field > input:focus, .qa-field > select:focus, .qa-field > textarea:focus,
    .qa-drawer label > input:focus, .qa-drawer label > select:focus, .qa-drawer label > textarea:focus { border-color:var(--dsw-alias-state-business-primary,#d97757); }
    .qa-drawer label { display:block; margin:12px 0 6px; font-size:13px; font-weight:500; color:var(--dsw-alias-label-primary,#161616); }
    .qa-drawer label > input[type="checkbox"], .qa-drawer label > input[type="radio"] { width:16px; height:16px; margin-right:6px; accent-color:var(--dsw-alias-state-business-primary,#d97757); }
    /* 侧边对象列表（数据库表/视图、模块清单等） */
    .qa-list-nav { display:flex; flex-direction:column; gap:2px; padding:8px; }
    .qa-list-nav-item { display:flex; align-items:center; justify-content:space-between; gap:8px; width:100%; height:34px; padding:0 10px; border:0; border-radius:var(--dsw-radius-sm,8px); background:transparent; color:var(--dsw-alias-label-primary,#161616); font-size:13px; text-align:left; cursor:pointer; }
    .qa-list-nav-item:hover { background:var(--dsw-alias-interactive-bg-hover,rgba(6,6,6,.06)); }
    .qa-list-nav-item-active { background:var(--dsw-specific-sidebar-nav-item-active,#ebeef2); font-weight:500; }
    .qa-list-nav-type { font-size:12px; color:var(--dsw-alias-label-tertiary,#91888b); }

    /* 原生约定：输入类控件聚焦只把描边换成强调色，不额外画 focus ring */
    .qa-input:focus, .qa-select:focus, .qa-field input:focus, .qa-field textarea:focus, .qa-field select:focus, .qa-form input:focus, .qa-form select:focus, .qa-form textarea:focus, .qa-drawer input:focus, .qa-drawer select:focus, .qa-drawer textarea:focus { box-shadow:none; outline:none; border-color:var(--dsw-alias-state-business-primary,#d97757); }
    .qa-page-head { margin:0; }
    .qa-page-head-text { flex:1 1 auto; min-width:0; }
    .qa-page-actions { display:flex; align-items:center; gap:8px; flex-wrap:nowrap; flex:0 0 auto; }
    .qa-page-actions .qa-seg { flex:0 0 auto; }
    @media (max-width: 1100px) { .qa-page-head { flex-wrap:wrap; } .qa-page-actions { flex-wrap:wrap; } }
    .qa-flow-step-actions { display:flex; flex-wrap:wrap; gap:6px; margin-top:auto; padding-top:4px; }
    .qa-flow-step-actions .qa-btn { min-width:0; }
    .qa-followup-panel-head { display:flex; align-items:center; justify-content:space-between; gap:8px; flex-wrap:wrap; }
    /* v1.16：缺陷看板与追溯矩阵 */
    .qa-kanban { display:grid; grid-template-columns:repeat(4, minmax(0,1fr)); gap:12px; padding:14px 16px; }
    @media (max-width:1180px) { .qa-kanban { grid-template-columns:repeat(2, minmax(0,1fr)); } }
    .qa-kanban-col { display:flex; flex-direction:column; gap:8px; min-width:0; background:var(--dsw-alias-card-fill,#fafafa); border:0.5px solid var(--dsw-alias-border-l1,#e9e9e9); border-radius:14px; padding:10px; }
    .qa-kanban-col-head { display:flex; align-items:center; justify-content:space-between; gap:8px; padding:0 2px 6px; border-bottom:0.5px solid var(--dsw-alias-border-l1,#e9e9e9); }
    .qa-kanban-col-title { display:flex; align-items:center; gap:6px; font-size:13px; font-weight:500; color:var(--dsw-alias-label-primary,#161616); }
    .qa-kanban-count { min-width:20px; height:20px; padding:0 6px; border-radius:999px; background:var(--dsw-alias-bg-layer-2,rgba(0,0,0,.06)); color:var(--dsw-alias-label-secondary,#70696b); font-size:11px; display:inline-flex; align-items:center; justify-content:center; }
    .qa-kanban-cards { display:flex; flex-direction:column; gap:8px; min-height:44px; }
    .qa-kanban-card { display:flex; flex-direction:column; gap:6px; padding:10px 12px; border-radius:12px; cursor:pointer; border:0.5px solid var(--dsw-alias-border-l2,#e9e9e9); background:var(--dsw-alias-bg-base,#fff); transition:border-color .15s ease, box-shadow .15s ease; }
    .qa-kanban-card:hover { border-color:var(--dsw-alias-border-l3,#cfcfcf); box-shadow:0 1px 2px rgba(0,0,0,.04); }
    .qa-kanban-card-head { display:flex; align-items:center; justify-content:space-between; gap:6px; }
    .qa-kanban-card-id { font-family:ui-monospace, SFMono-Regular, Menlo, monospace; font-size:11px; color:var(--dsw-alias-label-tertiary,#91888b); }
    .qa-kanban-title { font-size:13px; line-height:18px; color:var(--dsw-alias-label-primary,#161616); cursor:pointer; display:-webkit-box; -webkit-line-clamp:3; -webkit-box-orient:vertical; overflow:hidden; }
    .qa-kanban-title:hover { color:var(--dsw-alias-link,#bf6446); }
    .qa-kanban-meta { display:flex; align-items:center; flex-wrap:wrap; gap:6px; font-size:11px; color:var(--dsw-alias-label-tertiary,#91888b); }
    .qa-kanban-actions { display:flex; align-items:center; flex-wrap:wrap; gap:4px; }
    .qa-kanban-empty { padding:14px 8px; text-align:center; font-size:12px; color:var(--dsw-alias-label-tertiary,#91888b); border:1px dashed var(--dsw-alias-border-l2,#e9e9e9); border-radius:10px; }
    .qa-trace-summary { display:grid; grid-template-columns:repeat(4,minmax(0,1fr)); gap:10px; }
    @media (max-width:1180px) { .qa-trace-summary { grid-template-columns:repeat(2,minmax(0,1fr)); } }
    .qa-trace-docs { max-width:220px; color:var(--dsw-alias-label-secondary,#70696b); font-size:12px; }
    .qa-trace-bar { display:flex; align-items:center; gap:8px; min-width:150px; }
    .qa-trace-bar-track { flex:1 1 auto; height:6px; border-radius:999px; background:var(--dsw-alias-bg-layer-2,rgba(0,0,0,.06)); overflow:hidden; }
    .qa-trace-bar-fill { height:100%; border-radius:999px; background:var(--dsw-alias-state-business-primary,#d97757); }
    .qa-trace-unattributed { background:var(--dsw-alias-card-fill,#fafafa); }
    .qa-trace-table-wrap { overflow-x:auto; }
        .qa-content::-webkit-scrollbar { width:10px; height:10px; }
    .qa-content::-webkit-scrollbar-thumb { background:var(--dsw-alias-scrollbar-bg-l1,#e5e5e5); border-radius:999px; border:3px solid transparent; background-clip:content-box; }
    .qa-content::-webkit-scrollbar-track { background:transparent; }

    /* ===== v1.17 导航图标、独立快速开始、响应式表格、Tooltip、抽屉/弹窗与数据库配置 ===== */
    .qa-module, .qa-module-body, .qa-content, .qa-stack, .qa-panel { min-width:0; max-width:100%; box-sizing:border-box; }
    .qa-module-body { overflow:hidden; }
    .qa-content { overflow-y:auto; overflow-x:hidden; }
    .qa-panel { overflow:visible; }
    .qa-panel-head { border-top-left-radius:inherit; border-top-right-radius:inherit; }
    .qa-table-scroll { width:100%; max-width:100%; overflow-x:auto; overflow-y:visible; -webkit-overflow-scrolling:touch; }
    .qa-table-scroll::-webkit-scrollbar { height:8px; }
    .qa-table-scroll::-webkit-scrollbar-thumb { background:var(--dsw-alias-scrollbar-bg-l1,#d8dce2); border-radius:999px; }
    .qa-table-scroll > .qa-table { width:100%; min-width:760px; }
    .qa-table-scroll > .qa-table.qa-table-fixed { table-layout:auto; min-width:820px; }
    .qa-drawer .qa-table-scroll > .qa-table { min-width:100%; }

    /* 顶部栏视觉平衡与图标 */
    .qa-workbench-top { padding:10px 20px; gap:14px; background:var(--dsw-alias-bg-base,#fff); }
    .qa-topnav { gap:4px; padding:3px; border-radius:12px; }
    .qa-topnav-item { display:inline-flex; align-items:center; gap:6px; height:32px; padding:0 12px !important; border-radius:9px; font-size:13.5px !important; transition:background .12s ease, color .12s ease, box-shadow .12s ease; }
    .qa-nav-ico { flex:0 0 auto; opacity:.78; }
    .qa-topnav-item-active .qa-nav-ico, .qa-subnav-item-active .qa-nav-ico { opacity:1; }

    /* 左侧边栏：紧凑父级间距 + 独立父级「快速开始」（无图标）+ 子菜单左侧图标 */
    .qa-subnav { gap:4px !important; padding:12px 10px 16px !important; }
    .qa-subnav-group { gap:1px !important; margin-bottom:6px !important; }
    .qa-subnav-title { padding:5px 8px !important; }
    .qa-subnav-parent-link {
      width:100%; border:0; background:transparent; padding:7px 10px; border-radius:9px; margin-bottom:4px;
      display:flex; align-items:center; justify-content:space-between; gap:8px; cursor:pointer;
      font:inherit; font-size:13.5px; font-weight:600; color:var(--dsw-alias-label-primary,#161616);
      text-align:left; transition:background .12s ease, color .12s ease;
    }
    .qa-subnav-parent-link:hover { background:var(--dsw-alias-interactive-bg-hover,rgba(6,6,6,.05)); }
    .qa-subnav-parent-link-active { background:var(--dsw-specific-sidebar-nav-item-active,#ebeef2); color:var(--dsw-alias-label-primary,#161616); }
    .qa-subnav-item-main { display:inline-flex; align-items:center; gap:7px; min-width:0; overflow:hidden; }
    .qa-subnav-item { padding:0 10px 0 18px; }
    .qa-core-pill { display:inline-flex; align-items:center; height:18px; padding:0 7px; border-radius:999px; font-size:11px; font-weight:500; background:color-mix(in srgb, var(--dsw-alias-state-business-primary,#d97757) 12%, transparent); color:var(--dsw-alias-state-business-primary,#d97757); }

    /* 搜索框图标容器 */
    .qa-search-wrap { position:relative; display:inline-flex; align-items:center; min-width:0; }
    .qa-search-wrap-grow { flex:1 1 220px; min-width:160px; }
    .qa-search-ico { position:absolute; left:11px; color:var(--dsw-alias-label-tertiary,#91888b); pointer-events:none; z-index:1; }
    .qa-search-input { padding-left:32px !important; width:100%; box-sizing:border-box; height:34px; border-radius:var(--dsw-radius-md,12px); border:.5px solid var(--dsw-alias-border-l4,#d9dde3); background:var(--dsw-alias-bg-layer-1,#fff); font-size:13px; color:var(--dsw-alias-label-primary,#161616); }

    /* DSH 风格 Tooltip（简洁文案 + 无底色纯 i 图标，悬停展开详细说明） */
    .qa-info-tip { position:relative; display:inline-flex; align-items:center; vertical-align:middle; margin-left:5px; outline:none; }
    .qa-info-tip-btn {
      width:18px; height:18px; border-radius:999px; display:inline-flex; align-items:center; justify-content:center;
      background:transparent; color:var(--dsw-alias-label-tertiary,#8c8c8c); cursor:help; transition:color .12s ease;
    }
    .qa-info-tip:hover .qa-info-tip-btn, .qa-info-tip:focus-within .qa-info-tip-btn {
      background:transparent; color:var(--dsw-alias-label-primary,#161616);
    }
    .qa-info-tip-pop {
      position:absolute; left:0; top:calc(100% + 8px); z-index:1400; width:max-content; max-width:340px;
      padding:10px 14px; border-radius:10px; background:#232325; color:#fff;
      font-size:12.5px; font-weight:400; line-height:1.6; white-space:normal; text-align:left;
      box-shadow:0 10px 28px rgba(0,0,0,.22); pointer-events:none; opacity:0; transform:translateY(-2px);
      transition:opacity .14s ease, transform .14s ease;
    }
    .qa-info-tip:hover .qa-info-tip-pop, .qa-info-tip:focus-within .qa-info-tip-pop { opacity:1; transform:translateY(0); }

    /* 快速开始单大方框步骤引导（参考视频使用流程卡片） */
    .qa-qs-box {
      border:.5px solid var(--dsw-alias-settings-card-stroke,var(--dsw-alias-border-l2,#dedede));
      border-radius:16px; background:var(--dsw-alias-bg-layer-2,#fff); padding:20px 24px;
      display:flex; flex-direction:column; gap:18px; margin-bottom:16px;
    }
    .qa-qs-box-head { display:flex; align-items:flex-start; justify-content:space-between; gap:12px; }
    .qa-qs-box-title { margin:0; font-size:15px; font-weight:600; color:var(--dsw-alias-label-primary,#161616); }
    .qa-qs-box-sub { margin:4px 0 0; font-size:12.5px; color:var(--dsw-alias-label-tertiary,#8c8c8c); }
    .qa-qs-box-toggle {
      border:0; background:transparent; cursor:pointer; font:inherit; font-size:13px; font-weight:500;
      color:var(--dsw-alias-state-business-primary,#d97757); padding:2px 6px; border-radius:6px;
    }
    .qa-qs-box-toggle:hover { background:color-mix(in srgb, var(--dsw-alias-state-business-primary,#d97757) 8%, transparent); }
    .qa-qs-steps-grid { display:grid; grid-template-columns:repeat(2, minmax(0, 1fr)); gap:20px 28px; }
    .qa-qs-steps-grid-3 { grid-template-columns:repeat(3, minmax(0, 1fr)); }
    @media (max-width: 1020px) { .qa-qs-steps-grid, .qa-qs-steps-grid-3 { grid-template-columns:1fr; } }
    .qa-qs-step-item {
      display:flex; align-items:flex-start; justify-content:space-between; gap:12px; min-width:0;
      padding:4px 0;
    }
    .qa-qs-step-main { display:flex; align-items:flex-start; gap:12px; min-width:0; flex:1; }
    .qa-qs-step-badge {
      width:24px; height:24px; border-radius:999px; flex:0 0 auto; margin-top:1px;
      border:1px solid var(--dsw-alias-border-l3,#d5d9e0); background:var(--dsw-alias-bg-layer-1,#fafafa);
      color:var(--dsw-alias-label-secondary,#555); font-size:12px; font-weight:600;
      display:inline-flex; align-items:center; justify-content:center;
    }
    .qa-qs-step-item-first .qa-qs-step-badge {
      border-color:color-mix(in srgb, var(--dsw-alias-state-business-primary,#d97757) 45%, transparent);
      background:color-mix(in srgb, var(--dsw-alias-state-business-primary,#d97757) 12%, transparent);
      color:var(--dsw-alias-state-business-primary,#d97757);
    }
    .qa-qs-step-body { display:flex; flex-direction:column; gap:6px; min-width:0; flex:1; }
    .qa-qs-step-title { font-size:14px; font-weight:600; color:var(--dsw-alias-label-primary,#161616); line-height:1.4; }
    .qa-qs-step-desc { font-size:12.5px; color:var(--dsw-alias-label-secondary,#70696b); line-height:1.55; }
    .qa-qs-step-actions { display:flex; align-items:center; flex-wrap:wrap; gap:10px; margin-top:4px; }
    .qa-qs-step-link {
      border:0; background:transparent; padding:0; cursor:pointer; font:inherit; font-size:13px; font-weight:500;
      color:var(--dsw-alias-state-business-primary,#d97757);
    }
    .qa-qs-step-link:hover { text-decoration:underline; }
    .qa-qs-step-link:disabled { opacity:.45; cursor:not-allowed; }
    .qa-qs-step-chevron { flex:0 0 auto; margin-top:6px; color:var(--dsw-alias-label-tertiary,#b2b7be); }

    /* 报错分级：可跳转业务错误条 + 表单行内校验 */
    .qa-alert-bar {
      display:flex; align-items:center; justify-content:space-between; gap:14px; flex-wrap:wrap;
      padding:12px 16px; border-radius:12px;
      border:1px solid color-mix(in srgb, var(--dsw-alias-state-error-primary,#dc2626) 28%, transparent);
      background:color-mix(in srgb, var(--dsw-alias-state-error-primary,#dc2626) 6%, var(--dsw-alias-bg-base,#fff));
      color:color-mix(in srgb, var(--dsw-alias-state-error-primary,#dc2626) 85%, #111);
      font-size:13px; line-height:1.55;
    }
    .qa-alert-main { display:flex; align-items:center; gap:9px; min-width:0; flex:1 1 240px; }
    .qa-alert-ico { flex:0 0 auto; }
    .qa-alert-text { word-break:break-word; }
    .qa-alert-jump {
      flex:0 0 auto; height:30px; padding:0 12px; border-radius:8px; cursor:pointer; font:inherit; font-size:12.5px; font-weight:500;
      border:1px solid color-mix(in srgb, var(--dsw-alias-state-error-primary,#dc2626) 34%, transparent);
      background:var(--dsw-alias-bg-base,#fff); color:var(--dsw-alias-state-error-primary,#b91c1c);
      transition:background .12s ease, border-color .12s ease;
    }
    .qa-alert-jump:hover { background:color-mix(in srgb, var(--dsw-alias-state-error-primary,#dc2626) 9%, var(--dsw-alias-bg-base,#fff)); }
    .qa-input-err { border-color:var(--dsw-alias-state-error-primary,#dc2626) !important; background:color-mix(in srgb, #dc2626 3%, var(--dsw-alias-bg-layer-1,#fff)) !important; }
    .qa-field-err { font-size:12px; color:var(--dsw-alias-state-error-primary,#dc2626); margin-top:3px; line-height:1.4; }

    /* 弹窗与抽屉交互规范：标准右侧全高滑入抽屉 + 头部关闭按钮 */
    @keyframes qaDrawerIn { from { transform:translateX(28px); opacity:.65; } to { transform:translateX(0); opacity:1; } }
    @keyframes qaModalIn { from { transform:scale(.97); opacity:.7; } to { transform:scale(1); opacity:1; } }
    .qa-drawer-mask { position:fixed !important; top:0 !important; right:0 !important; bottom:0 !important; left:0 !important; height:100vh !important; width:100vw !important; align-items:stretch !important; backdrop-filter:blur(2px); }
    .qa-drawer { height:100% !important; max-height:100vh !important; overflow:hidden !important; border-radius:0 !important; animation:qaDrawerIn .18s cubic-bezier(.16,1,.3,1); }
    .qa-drawer-head { flex:0 0 auto; }
    .qa-drawer-body { flex:1 1 auto; min-height:0; overflow-y:auto; padding:18px 24px 32px; }
    .qa-modal { animation:qaModalIn .14s cubic-bezier(.16,1,.3,1); max-height:calc(100vh - 48px); display:flex; flex-direction:column; }
    .qa-modal-wide { width:min(620px, calc(100vw - 48px)); }
    .qa-modal-head { display:flex; align-items:flex-start; justify-content:space-between; gap:12px; margin-bottom:10px; }
    .qa-modal-body { overflow:auto; min-height:0; }
    .qa-modal-close {
      width:28px; height:28px; border-radius:8px; border:0; background:transparent; cursor:pointer; flex:0 0 auto;
      display:inline-flex; align-items:center; justify-content:center; color:var(--dsw-alias-label-secondary,#70696b);
      transition:background .12s ease, color .12s ease;
    }
    .qa-modal-close:hover { background:var(--dsw-alias-interactive-bg-hover,rgba(6,6,6,.07)); color:var(--dsw-alias-label-primary,#161616); }

    /* 数据库配置（复刻视频 19:35 布局） */
    .qa-db-kind-group { display:flex; gap:8px; flex-wrap:wrap; }
    .qa-db-kind-btn {
      height:34px; padding:0 14px; border-radius:10px; font:inherit; font-size:13px; font-weight:500; cursor:pointer;
      border:1px solid var(--dsw-alias-border-l3,#d5d9e0); background:var(--dsw-alias-bg-base,#fff); color:var(--dsw-alias-label-secondary,#555);
      display:inline-flex; align-items:center; gap:6px; transition:border-color .12s ease, color .12s ease, background .12s ease;
    }
    .qa-db-kind-btn-active {
      border-color:var(--dsw-alias-state-business-primary,#d97757);
      background:color-mix(in srgb, var(--dsw-alias-state-business-primary,#d97757) 8%, var(--dsw-alias-bg-base,#fff));
      color:var(--dsw-alias-state-business-primary,#d97757);
    }
    .qa-db-form-grid { display:grid; grid-template-columns:repeat(2, minmax(0, 1fr)); gap:12px; }
    @media (max-width: 640px) { .qa-db-form-grid { grid-template-columns:1fr; } }
    .qa-db-pass-wrap { position:relative; display:flex; align-items:center; }
    .qa-db-pass-wrap input { width:100%; padding-right:52px; box-sizing:border-box; }
    .qa-db-pass-toggle {
      position:absolute; right:8px; border:0; background:transparent; cursor:pointer; font-size:12px;
      color:var(--dsw-alias-state-business-primary,#d97757); padding:2px 6px; border-radius:6px;
    }
    .qa-db-explorer { display:grid; grid-template-columns:250px minmax(0, 1fr); gap:16px; align-items:start; }
    @media (max-width: 960px) { .qa-db-explorer { grid-template-columns:1fr; } }
    .qa-db-tree-card {
      border:.5px solid var(--dsw-alias-border-l2,#dedede); border-radius:14px; background:var(--dsw-alias-bg-layer-2,#fff);
      padding:12px; display:flex; flex-direction:column; gap:10px; max-height:640px; overflow:hidden;
    }
    .qa-db-tree-list { overflow:auto; display:flex; flex-direction:column; gap:2px; min-height:120px; }
    .qa-db-tree-item {
      width:100%; border:0; background:transparent; padding:7px 10px; border-radius:8px; text-align:left; cursor:pointer;
      font:inherit; font-size:13px; color:var(--dsw-alias-label-secondary,#555);
      display:flex; align-items:center; gap:8px; transition:background .12s ease, color .12s ease;
    }
    .qa-db-tree-item:hover { background:var(--dsw-alias-interactive-bg-hover,rgba(6,6,6,.05)); color:var(--dsw-alias-label-primary,#161616); }
    .qa-db-tree-item-active { background:color-mix(in srgb, var(--dsw-alias-state-business-primary,#d97757) 10%, transparent); color:var(--dsw-alias-state-business-primary,#d97757); font-weight:500; }
    .qa-sql-editor-wrap {
      display:grid; grid-template-columns:40px minmax(0, 1fr); border:.5px solid var(--dsw-alias-border-l3,#d5d9e0);
      border-radius:12px; overflow:hidden; background:var(--dsw-alias-bg-layer-1,#fff);
    }
    .qa-sql-gutter {
      padding:10px 8px; text-align:right; font-family:var(--dsw-font-mono,ui-monospace,SFMono-Regular,Menlo,monospace);
      font-size:12px; line-height:1.65; color:var(--dsw-alias-label-tertiary,#9aa0a6); white-space:pre;
      background:var(--dsw-alias-card-fill,#fafafa); border-right:.5px solid var(--dsw-alias-border-l1,#eceef2); user-select:none;
    }
    .qa-sql-textarea {
      border:0 !important; border-radius:0 !important; min-height:170px; width:100%; box-sizing:border-box;
      padding:10px 12px; font-family:var(--dsw-font-mono,ui-monospace,SFMono-Regular,Menlo,monospace);
      font-size:13px; line-height:1.65; resize:vertical; background:transparent; color:inherit; outline:none;
    }
    `

    function ensureStyle(doc: Document): void {
      if (doc.getElementById(STYLE_ID)) return
      const style = doc.createElement('style')
      style.id = STYLE_ID
      style.textContent = CSS_TEXT
      doc.head.appendChild(style)
    }


    let cachedToken: string | null = null

    async function call(path: string, init: RequestInit = {}): Promise<any> {
      if (!cachedToken) {
        const boot = await fetch('/qa/api/bootstrap')
        const data = await boot.json()
        if (!boot.ok || !data?.token) throw new Error(data?.error ?? '无法获取本机令牌（请通过 127.0.0.1 打开）')
        cachedToken = data.token as string
      }
      const activeWsId = workspaceSnapshot.activeId || ''
      const activeWsName = workspaceSnapshot.items.find((w) => w.workspaceId === activeWsId)?.title ?? ''
      const res = await fetch(path, {
        ...init,
        headers: {
          'content-type': 'application/json',
          ...(init.headers as Record<string, string> | undefined),
          'x-qa-token': cachedToken as string,
          ...(activeWsId ? { 'x-qa-workspace': activeWsId } : {}),
          ...(activeWsName ? { 'x-qa-workspace-name': encodeURIComponent(activeWsName) } : {}),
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
      queued: '排队中',
      running: '执行中',
      canceled: '已取消',
    }
    /** 运行状态徽标配色：排队灰蓝、执行中蓝、通过绿、失败/错误红、已取消灰。 */
    const RUN_STATUS_CLASS: Record<string, string> = {
      queued: 'qa-badge-queued',
      running: 'qa-badge-running',
      passed: 'qa-badge-confirmed',
      failed: 'qa-badge-failed',
      error: 'qa-badge-failed',
      canceled: 'qa-badge-canceled',
    }
    /** 运行中心统一状态映射：所有 run.status 文案与配色都必须经由此函数，禁止各处硬编码。 */
    function statusMeta(status: string): { label: string; className: string } {
      const cls =
        RUN_STATUS_CLASS[status] ??
        (status === 'draft' ? 'qa-badge-draft' : status === 'confirmed' ? 'qa-badge-confirmed' : 'qa-badge-deprecated')
      return { label: STATUS_LABEL[status] ?? status, className: `qa-badge ${cls}` }
    }
    /** 运行状态文案（表格 / 统计 / 抽屉标题等非徽标场景复用同一映射）。 */
    function runStatusLabel(status: string): string {
      return statusMeta(status).label
    }
    /** 仍需轮询、可取消的运行状态。 */
    function isRunActive(status: string | undefined | null): boolean {
      return status === 'queued' || status === 'running'
    }
    /** 测试报告状态筛选下拉：空串代表全部状态，其余标签复用统一映射。 */
    const RUN_STATUS_FILTERS: Array<{ value: string; label: string }> = [
      { value: '', label: '全部状态' },
      ...(['queued', 'running', 'passed', 'failed', 'error', 'canceled'] as const).map((status) => ({
        value: status,
        label: runStatusLabel(status),
      })),
    ]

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
      const meta = statusMeta(status)
      return h('span', { className: meta.className }, meta.label)
    }

    /** 列表里存在未结束运行时按固定间隔重新拉取，结束后自动停止。 */
    function useAutoRefresh(active: boolean, reload: () => void, intervalMs: number): void {
      const reloadRef = React.useRef(reload)
      reloadRef.current = reload
      useEffect(() => {
        if (!active) return
        const timer = setInterval(() => reloadRef.current(), intervalMs)
        return () => clearInterval(timer)
      }, [active, intervalMs])
    }

    interface RunPollingOptions {
      intervalMs?: number
      timeoutMs?: number
      onTimeout?: () => void
      onError?: (message: string) => void
    }

    /**
     * 轮询未结束的运行：每 1.5s 拉取一次 run 详情，直到上层把 id 移出列表（终态）或超时。
     * 轮询只在 useEffect 内启动，组件卸载/切换页面即清理。
     */
    function useRunPolling<T extends RunRecord = RunRecord>(runIds: string[], onUpdate: (run: T) => void, options?: RunPollingOptions): void {
      const onUpdateRef = React.useRef(onUpdate)
      onUpdateRef.current = onUpdate
      const onTimeoutRef = React.useRef(options?.onTimeout)
      onTimeoutRef.current = options?.onTimeout
      const onErrorRef = React.useRef(options?.onError)
      onErrorRef.current = options?.onError
      const intervalMs = options?.intervalMs ?? 1500
      const timeoutMs = options?.timeoutMs ?? 300000
      const idsKey = Array.from(new Set(runIds.filter((id) => Boolean(id)))).join(',')
      useEffect(() => {
        if (!idsKey) return
        const ids = idsKey.split(',')
        let alive = true
        let stopped = false
        const startedAt = Date.now()
        let timer: ReturnType<typeof setInterval> | null = null
        const tick = async (): Promise<void> => {
          if (!alive || stopped) return
          if (Date.now() - startedAt >= timeoutMs) {
            stopped = true
            if (timer) clearInterval(timer)
            onTimeoutRef.current?.()
            return
          }
          for (const id of ids) {
            try {
              const data = await call(`/qa/api/runs/${encodeURIComponent(id)}`)
              if (!alive || stopped) return
              const item = data.item as T | undefined
              if (item) onUpdateRef.current(item)
            } catch (err) {
              if (!alive || stopped) return
              onErrorRef.current?.(err instanceof Error ? err.message : String(err))
            }
          }
        }
        void tick()
        timer = setInterval(() => {
          void tick()
        }, intervalMs)
        return () => {
          alive = false
          clearInterval(timer)
        }
      }, [idsKey, intervalMs, timeoutMs])
    }

    /** 取消按钮：仅用于 queued/running 行；成功后把终态回传上层，立即停止轮询。 */
    function RunCancelButton(props: { runId: string; onCanceled: (run: RunRecord) => void; onError?: (message: string) => void }): JSX.Element {
      const [busy, setBusy] = useState(false)
      const cancel = async (): Promise<void> => {
        setBusy(true)
        try {
          const data = await call(`/qa/api/runs/${encodeURIComponent(props.runId)}/cancel`, { method: 'POST' })
          props.onCanceled(data.item as RunRecord)
        } catch (err) {
          props.onError?.(err instanceof Error ? err.message : String(err))
        } finally {
          setBusy(false)
        }
      }
      return h(
        'button',
        { type: 'button', className: 'qa-btn qa-btn-danger', disabled: busy, onClick: () => { void cancel() } },
        busy ? '取消中…' : '取消',
      )
    }

    /** 空态：图标 + 标题 + 可选说明/CTA，几何对齐内置「自动化任务」空态。 */
    function Empty(props: { text: string; hint?: string; action?: React.ReactNode }): JSX.Element {
      return h(
        'div',
        { className: 'qa-empty' },
        h(
          'div',
          { className: 'qa-empty-icon', 'aria-hidden': 'true' },
          h(
            'svg',
            { width: 44, height: 44, viewBox: '0 0 44 44', fill: 'none', xmlns: 'http://www.w3.org/2000/svg' },
            h('rect', { x: 9.5, y: 12.5, width: 25, height: 19, rx: 4, stroke: 'currentColor', strokeWidth: 1.4 }),
            h('path', { d: 'M14.5 20h15M14.5 25h9', stroke: 'currentColor', strokeWidth: 1.4, strokeLinecap: 'round' }),
            h('circle', { cx: 31, cy: 31, r: 7, fill: 'var(--dsw-alias-bg-base, #fff)', stroke: 'currentColor', strokeWidth: 1.4 }),
            h('path', { d: 'M31 27.5v3.6l2.6 1.6', stroke: 'currentColor', strokeWidth: 1.4, strokeLinecap: 'round' }),
          ),
        ),
        h('div', { className: 'qa-empty-title' }, props.text),
        props.hint ? h('div', { className: 'qa-empty-desc' }, props.hint) : null,
        props.action ? h('div', { className: 'qa-empty-action' }, props.action) : null,
      )
    }

    function Field(props: { label: string; children?: React.ReactNode }): JSX.Element {
      return h('div', { className: 'qa-field' }, h('label', null, props.label), props.children)
    }

    /** 按钮前缀图标：对齐 DSH 原生（刷新 ↻ / 新建 + / 查询 🔍 / 导入 / 导出 / AI）。 */
    function inferButtonIcon(label: React.ReactNode): JSX.Element | null {
      if (typeof label !== 'string') return null
      const text = label.trim()
      if (!text) return null
      const wrap = (path: React.ReactNode): JSX.Element =>
        h('span', { className: 'qa-btn-icon', 'aria-hidden': 'true' }, h('svg', { width: 14, height: 14, viewBox: '0 0 16 16', fill: 'none' }, path))
      if (/^(刷新|重新读取|重新加载)/.test(text)) {
        return wrap([
          h('path', { key: 'a', d: 'M13.2 8a5.2 5.2 0 1 1-1.3-3.45', stroke: 'currentColor', strokeWidth: 1.45, strokeLinecap: 'round' }),
          h('path', { key: 'b', d: 'M12.8 2.4v2.6h-2.6', stroke: 'currentColor', strokeWidth: 1.45, strokeLinecap: 'round', strokeLinejoin: 'round' }),
        ])
      }
      if (/^(\+?\s*)?(新建|新增|添加|登记)/.test(text)) {
        return wrap(h('path', { d: 'M8 3.2v9.6M3.2 8h9.6', stroke: 'currentColor', strokeWidth: 1.5, strokeLinecap: 'round' }))
      }
      if (/^(查询|执行查询|搜索|检索)/.test(text)) {
        return wrap([
          h('circle', { key: 'c', cx: 7.2, cy: 7.2, r: 4.2, stroke: 'currentColor', strokeWidth: 1.45 }),
          h('path', { key: 'p', d: 'M10.4 10.4L13.4 13.4', stroke: 'currentColor', strokeWidth: 1.45, strokeLinecap: 'round' }),
        ])
      }
      if (/^(导入|上传)/.test(text)) {
        return wrap([
          h('path', { key: 'a', d: 'M8 2.8v7.2M5.2 7.2L8 10l2.8-2.8', stroke: 'currentColor', strokeWidth: 1.45, strokeLinecap: 'round', strokeLinejoin: 'round' }),
          h('path', { key: 'b', d: 'M3 12.6h10', stroke: 'currentColor', strokeWidth: 1.45, strokeLinecap: 'round' }),
        ])
      }
      if (/^导出/.test(text)) {
        return wrap([
          h('path', { key: 'a', d: 'M8 10V2.8M5.2 5.6L8 2.8l2.8 2.8', stroke: 'currentColor', strokeWidth: 1.45, strokeLinecap: 'round', strokeLinejoin: 'round' }),
          h('path', { key: 'b', d: 'M3 12.6h10', stroke: 'currentColor', strokeWidth: 1.45, strokeLinecap: 'round' }),
        ])
      }
      if (/^(AI|整理需求|在测试模式)/.test(text)) {
        return wrap(h('path', { d: 'M8 2.2l1.35 3.65L13 7.2l-3.65 1.35L8 12.2l-1.35-3.65L3 7.2l3.65-1.35L8 2.2z', stroke: 'currentColor', strokeWidth: 1.35, strokeLinejoin: 'round' }))
      }
      return null
    }

    /** 组件层：按钮（primary / 默认描边 / 危险），统一几何、图标与禁用态。 */
    function QaButton(props: {
      children?: React.ReactNode
      variant?: 'primary' | 'default' | 'danger'
      size?: 'sm' | 'md'
      disabled?: boolean
      onClick?: () => void
      type?: 'button' | 'submit'
      title?: string
    }): JSX.Element {
      const cls = ['qa-btn', props.variant === 'primary' ? 'qa-btn-primary' : '', props.variant === 'danger' ? 'qa-btn-danger' : '', props.size === 'sm' ? 'qa-btn-sm' : '']
        .filter(Boolean)
        .join(' ')
      const icon = inferButtonIcon(props.children)
      return h('button', { type: props.type ?? 'button', className: cls, disabled: props.disabled, title: props.title, onClick: props.onClick }, icon, props.children)
    }

    /** 组件层：DSH 原生弹窗风格下拉选择器（支持直接传入 <option> 子节点，完全替代原生 <select>）。 */
    interface QaSelectOptionItem {
      value: string
      label: string
      disabled?: boolean
    }
    function extractSelectOptions(children: React.ReactNode): QaSelectOptionItem[] {
      const list: QaSelectOptionItem[] = []
      const walk = (node: React.ReactNode): void => {
        React.Children.forEach(node, (child) => {
          if (child === null || child === undefined || typeof child === 'boolean') return
          if (Array.isArray(child)) {
            walk(child)
            return
          }
          if (React.isValidElement(child)) {
            if (child.type === 'option') {
              const p = child.props as { value?: string | number; disabled?: boolean; children?: React.ReactNode }
              const rawLabel = Array.isArray(p.children) ? p.children.join('') : String(p.children ?? '')
              const val = p.value !== undefined ? String(p.value) : rawLabel
              list.push({ value: val, label: rawLabel, disabled: Boolean(p.disabled) })
            } else if ((child.props as { children?: React.ReactNode })?.children !== undefined) {
              walk((child.props as { children?: React.ReactNode }).children)
            }
          }
        })
      }
      walk(children)
      return list
    }
    function QaSelect(props: {
      value?: string
      defaultValue?: string
      disabled?: boolean
      required?: boolean
      className?: string
      style?: React.CSSProperties
      id?: string
      'aria-label'?: string
      title?: string
      onChange?: (event: React.ChangeEvent<HTMLSelectElement>) => void
      children?: React.ReactNode
    }): JSX.Element {
      const options = extractSelectOptions(props.children)
      const [open, setOpen] = useState(false)
      const [openUp, setOpenUp] = useState(false)
      const wrapRef = React.useRef<HTMLDivElement | null>(null)
      const currentValue = props.value !== undefined ? String(props.value) : props.defaultValue !== undefined ? String(props.defaultValue) : ''
      const selected = options.find((opt) => opt.value === currentValue) ?? options[0] ?? null

      useEffect(() => {
        if (!open) return
        const onDocClick = (event: MouseEvent): void => {
          if (wrapRef.current && !wrapRef.current.contains(event.target as Node)) setOpen(false)
        }
        const onKey = (event: KeyboardEvent): void => {
          if (event.key === 'Escape') setOpen(false)
        }
        document.addEventListener('mousedown', onDocClick)
        document.addEventListener('keydown', onKey)
        return () => {
          document.removeEventListener('mousedown', onDocClick)
          document.removeEventListener('keydown', onKey)
        }
      }, [open])

      const toggle = (): void => {
        if (props.disabled) return
        if (!open && wrapRef.current && typeof window !== 'undefined') {
          const rect = wrapRef.current.getBoundingClientRect()
          setOpenUp(window.innerHeight - rect.bottom < 220 && rect.top > 220)
        }
        setOpen((prev) => !prev)
      }

      const pick = (opt: QaSelectOptionItem): void => {
        if (opt.disabled) return
        setOpen(false)
        if (props.onChange) {
          props.onChange({
            target: { value: opt.value },
            currentTarget: { value: opt.value },
          } as unknown as React.ChangeEvent<HTMLSelectElement>)
        }
      }

      return h(
        'div',
        { ref: wrapRef, className: 'qa-select-wrap', style: props.style },
        h(
          'button',
          {
            type: 'button',
            id: props.id,
            className: 'qa-select-trigger',
            disabled: props.disabled,
            title: props.title ?? selected?.label,
            'aria-label': props['aria-label'],
            'aria-haspopup': 'listbox',
            'aria-expanded': open,
            onClick: toggle,
          },
          h('span', { className: 'qa-select-label' }, selected ? selected.label : '请选择'),
          h(
            'svg',
            { className: 'qa-select-chevron', width: 14, height: 14, viewBox: '0 0 16 16', fill: 'none', 'aria-hidden': 'true' },
            h('path', { d: 'M4.5 6.5L8 10L11.5 6.5', stroke: 'currentColor', strokeWidth: 1.5, strokeLinecap: 'round', strokeLinejoin: 'round' }),
          ),
        ),
        open
          ? h(
              'div',
              { className: `qa-select-menu${openUp ? ' qa-select-menu-up' : ''}`, role: 'listbox' },
              options.map((opt, idx) => {
                const isSelected = opt.value === currentValue
                return h(
                  'button',
                  {
                    key: `${opt.value}-${idx}`,
                    type: 'button',
                    role: 'option',
                    'aria-selected': isSelected,
                    disabled: opt.disabled,
                    className: `qa-select-option${isSelected ? ' qa-select-option-active' : ''}`,
                    onClick: () => pick(opt),
                  },
                  h('span', { className: 'qa-ellipsis' }, opt.label),
                  isSelected
                    ? h(
                        'svg',
                        { className: 'qa-select-check', width: 14, height: 14, viewBox: '0 0 16 16', fill: 'none', 'aria-hidden': 'true' },
                        h('path', { d: 'M3.5 8.5L6.5 11.5L12.5 5', stroke: 'currentColor', strokeWidth: 1.7, strokeLinecap: 'round', strokeLinejoin: 'round' }),
                      )
                    : null,
                )
              }),
            )
          : null,
      )
    }

    /** 组件层：分段选择（时间范围等），选项不超过 4 个时使用。 */
    function QaSeg<T extends string>(props: { value: T; items: Array<{ value: T; label: string }>; onChange: (value: T) => void }): JSX.Element {
      return h(
        'div',
        { className: 'qa-seg', role: 'tablist' },
        props.items.map((item) =>
          h(
            'button',
            {
              key: item.value,
              type: 'button',
              role: 'tab',
              'aria-selected': props.value === item.value,
              className: `qa-seg-item${props.value === item.value ? ' qa-seg-item-active' : ''}`,
              onClick: () => props.onChange(item.value),
            },
            item.label,
          ),
        ),
      )
    }

    /** 组件层：模态框（禁用遮罩点击与 ESC 误关，必须通过内部操作按钮关闭）。 */
    function QaModal(props: { title: string; description?: string; onClose: () => void; footer?: React.ReactNode; children?: React.ReactNode; wide?: boolean }): JSX.Element {
      return h(
        'div',
        { className: 'qa-modal-mask' },
        h(
          'div',
          {
            className: `qa-modal${props.wide ? ' qa-modal-wide' : ''}`,
            role: 'dialog',
            'aria-modal': 'true',
            'aria-label': props.title,
            onClick: (event: React.MouseEvent) => event.stopPropagation(),
          },
          h(
            'div',
            { className: 'qa-modal-head' },
            h(
              'div',
              { style: { minWidth: 0 } },
              h('h3', { className: 'qa-modal-title' }, props.title),
              props.description ? h('p', { className: 'qa-modal-desc' }, props.description) : null,
            ),
            h(
              'button',
              {
                type: 'button',
                className: 'qa-modal-close',
                onClick: props.onClose,
                'aria-label': '关闭弹窗',
                title: '关闭',
              },
              h(
                'svg',
                { width: 15, height: 15, viewBox: '0 0 16 16', fill: 'none', 'aria-hidden': 'true' },
                h('path', { d: 'M4 4l8 8M12 4l-8 8', stroke: 'currentColor', strokeWidth: 1.5, strokeLinecap: 'round' }),
              ),
            ),
          ),
          h('div', { className: 'qa-modal-body' }, props.children),
          props.footer ? h('div', { className: 'qa-modal-foot' }, props.footer) : null,
        ),
      )
    }

    /** 全局确认弹窗渲染宿主。 */
    function QaConfirmHost(): JSX.Element | null {
      const [req, setReq] = useState<ConfirmRequest | null>(activeConfirmRequest)
      useEffect(() => {
        setReq(activeConfirmRequest)
        const onChange = (): void => setReq(activeConfirmRequest)
        confirmListeners.add(onChange)
        return () => {
          confirmListeners.delete(onChange)
        }
      }, [])
      if (!req) return null
      return h(
        QaModal,
        {
          title: req.title,
          onClose: () => settleConfirm(false),
          footer: h(
            React.Fragment,
            null,
            h('button', { type: 'button', className: 'qa-btn', onClick: () => settleConfirm(false) }, '取消'),
            h(
              'button',
              {
                type: 'button',
                className: req.danger ? 'qa-btn qa-btn-danger' : 'qa-btn qa-btn-primary',
                onClick: () => settleConfirm(true),
              },
              req.confirmLabel,
            ),
          ),
        },
        h('p', { style: { margin: '4px 0 0', fontSize: 13.5, lineHeight: 1.65, color: 'var(--dsw-alias-label-secondary,#555)' } }, req.message),
      )
    }

    /** DSH 风格信息提示气泡（简洁文案 + i 图标，悬停展示详细说明）。 */
    function QaInfoTip(props: { text: string; label?: string }): JSX.Element {
      return h(
        'span',
        { className: 'qa-info-tip', tabIndex: 0, 'aria-label': props.label ?? '详细说明' },
        h(
          'span',
          { className: 'qa-info-tip-btn', 'aria-hidden': 'true' },
          h(
            'svg',
            { width: 13, height: 13, viewBox: '0 0 16 16', fill: 'none' },
            h('circle', { cx: 8, cy: 8, r: 6.25, stroke: 'currentColor', strokeWidth: 1.3 }),
            h('path', { d: 'M8 7.2v3.6', stroke: 'currentColor', strokeWidth: 1.4, strokeLinecap: 'round' }),
            h('circle', { cx: 8, cy: 5.1, r: 0.85, fill: 'currentColor' }),
          ),
        ),
        h('span', { className: 'qa-info-tip-pop', role: 'tooltip' }, props.text),
      )
    }

    /** 组件层：加载态（spinner + 文案），供异步面板统一使用。 */
    function QaLoading(props: { text?: string }): JSX.Element {
      return h('div', { className: 'qa-loading' }, h('span', { className: 'qa-spinner' }), props.text ?? '加载中…')
    }


    /** 极简 CSV 解析：第一行为表头，每行输出一组 {{变量}}；支持引号包裹与 "" 转义。 */
    /** 工作台内部跳转按钮：把新手从概览/只读页直接带到可操作页面。 */
    function QaNavButton(props: {
      children?: React.ReactNode
      moduleId: string
      pageId: string
      variant?: 'default' | 'primary'
      size?: 'sm' | 'md'
    }): JSX.Element {
      const variant = props.variant ?? 'default'
      const classes = 'qa-btn' + (variant === 'primary' ? ' qa-btn-primary' : '') + (props.size === 'sm' ? ' qa-btn-sm' : '')
      return h(
        'button',
        { type: 'button', className: classes, onClick: () => navigateWorkbench(props.moduleId, props.pageId) },
        props.children ?? '打开',
      )
    }

    /** 只读页的下一步入口：把新手引到可以真正修改/执行数据的页面。 */
    function QaQuickLinks(props: {
      links: Array<{ label: string; moduleId: string; pageId: string }>
      hint?: string
    }): JSX.Element {
      return h(
        'div',
        { className: 'qa-quick-links' },
        props.hint ? h('span', { className: 'qa-hint' }, props.hint) : null,
        props.links.map((link) => h(QaNavButton, { key: link.moduleId + ':' + link.pageId, moduleId: link.moduleId, pageId: link.pageId, size: 'sm' }, link.label)),
      )
    }

    /** 页面级头部：自带标题 + 实验性标签 + 简洁副标题（长说明自动收敛为 i Tooltip）+ 右侧快捷按钮组。 */
    function PageHead(props: { title: string; subtitle?: string; tooltip?: string; actions?: React.ReactNode }): JSX.Element {
      const rawSub = props.subtitle ?? ''
      const tipText = props.tooltip ?? (rawSub.length > 26 ? rawSub : '')
      const displaySub = rawSub.length > 26 && !props.tooltip ? `${rawSub.slice(0, 22).replace(/[，。；：、]+$/, '')}` : rawSub
      return h(
        'div',
        { className: 'qa-content-head qa-page-head' },
        h(
          'div',
          { className: 'qa-page-head-text' },
          h('h1', { className: 'qa-major-heading' }, props.title, h('span', { className: 'qa-exp-badge' }, '实验性')),
          displaySub
            ? h('p', { className: 'qa-content-sub' }, displaySub, tipText ? h(QaInfoTip, { text: tipText }) : null)
            : null,
        ),
        props.actions ? h('div', { className: 'qa-page-actions' }, props.actions) : null,
      )
    }

    /** 通用快速开始大方框步骤引导（单一大方框包裹全部步骤，带序号、说明、操作入口与箭头指引）。 */
    interface QuickStartCardDef {
      title: string
      tag?: string
      desc: string
      cta: string
      extraAction?: { label: string; onClick: () => void }
      disabled?: boolean
      onClick: () => void
    }
    function QuickStartGrid(props: { cards: QuickStartCardDef[]; title?: string; subtitle?: string }): JSX.Element {
      const [collapsed, setCollapsed] = useState(false)
      const useThreeCols = props.cards.length === 3 || props.cards.length >= 5
      const firstTitle = props.cards[0]?.title ?? '第一步'
      return h(
        'div',
        { className: 'qa-qs-box', 'aria-label': '快速开始引导' },
        h(
          'div',
          { className: 'qa-qs-box-head' },
          h(
            'div',
            null,
            h('h3', { className: 'qa-qs-box-title' }, props.title ?? '使用流程'),
            h('p', { className: 'qa-qs-box-sub' }, props.subtitle ?? `首次使用，从「${firstTitle}」开始。`),
          ),
          h(
            'button',
            { type: 'button', className: 'qa-qs-box-toggle', onClick: () => setCollapsed((v) => !v) },
            collapsed ? '展开' : '收起',
          ),
        ),
        !collapsed
          ? h(
              'div',
              { className: `qa-qs-steps-grid${useThreeCols ? ' qa-qs-steps-grid-3' : ''}`, role: 'list' },
              props.cards.map((card, idx) =>
                h(
                  'div',
                  { key: idx, className: `qa-qs-step-item${idx === 0 ? ' qa-qs-step-item-first' : ''}`, role: 'listitem' },
                  h(
                    'div',
                    { className: 'qa-qs-step-main' },
                    h('span', { className: 'qa-qs-step-badge' }, String(idx + 1)),
                    h(
                      'div',
                      { className: 'qa-qs-step-body' },
                      h('div', { className: 'qa-qs-step-title' }, card.title),
                      h('div', { className: 'qa-qs-step-desc' }, card.desc),
                      h(
                        'div',
                        { className: 'qa-qs-step-actions' },
                        idx === 0
                          ? h(QaButton, { size: 'sm', variant: 'primary', disabled: card.disabled, onClick: card.onClick }, card.cta.replace(/\s*→$/, ''))
                          : h('button', { type: 'button', className: 'qa-qs-step-link', disabled: card.disabled, onClick: card.onClick }, card.cta.replace(/\s*→$/, '')),
                        card.extraAction
                          ? h('button', { type: 'button', className: 'qa-qs-step-link', onClick: card.extraAction.onClick }, card.extraAction.label)
                          : null,
                      ),
                    ),
                  ),
                  idx < props.cards.length - 1
                    ? h(
                        'svg',
                        { className: 'qa-qs-step-chevron', width: 14, height: 14, viewBox: '0 0 16 16', fill: 'none', 'aria-hidden': 'true' },
                        h('path', { d: 'M6 4l4 4-4 4', stroke: 'currentColor', strokeWidth: 1.5, strokeLinecap: 'round', strokeLinejoin: 'round' }),
                      )
                    : null,
                ),
              ),
            )
          : null,
      )
    }

    /** 仓库绝对路径对使用者是噪音：展示末两级并保留完整路径到 title。 */
    function shortRepoPath(value: string): string {
      const parts = String(value).split('/').filter(Boolean)
      return parts.length > 2 ? '…/' + parts.slice(-2).join('/') : value
    }

    function parseCsvRows(text: string): Array<Record<string, string>> {
      const content = text.replace(/^\uFEFF/, '')
      const rows: string[][] = []
      let row: string[] = []
      let field = ''
      let quoted = false
      for (let index = 0; index < content.length; index += 1) {
        const char = content[index]
        if (quoted) {
          if (char === '"') {
            if (content[index + 1] === '"') {
              field += '"'
              index += 1
            } else {
              quoted = false
            }
          } else {
            field += char
          }
        } else if (char === '"') {
          quoted = true
        } else if (char === ',') {
          row.push(field)
          field = ''
        } else if (char === '\n') {
          row.push(field)
          rows.push(row)
          row = []
          field = ''
        } else if (char !== '\r') {
          field += char
        }
      }
      row.push(field)
      rows.push(row)
      const useful = rows.filter((entry) => entry.some((cell) => cell.trim() !== ''))
      if (useful.length < 2) throw new Error('CSV 至少需要一行表头和一行数据')
      const headers = useful[0].map((cell, column) => cell.trim() || 'column_' + String(column + 1))
      return useful.slice(1).map((cells) => {
        const record: Record<string, string> = {}
        headers.forEach((header, column) => {
          record[header] = (cells[column] ?? '').trim()
        })
        return record
      })
    }

    /** 组件层：CSV 导入按钮（隐藏 file input，解析成数据行后交给调用方填充 JSON）。 */
    function CsvImportButton(props: { onRows: (rows: Array<Record<string, string>>) => void; onError: (message: string | null) => void; disabled?: boolean }): JSX.Element {
      return h(
        'label',
        { className: 'qa-btn qa-btn-sm qa-file-btn', title: '导入 CSV：第一行是表头，每行生成一组 {{变量}}' },
        '导入 CSV',
        h('input', {
          type: 'file',
          accept: '.csv,text/csv',
          disabled: props.disabled,
          style: { display: 'none' },
          onChange: (event: React.ChangeEvent<HTMLInputElement>) => {
            const file = event.target.files?.[0]
            event.target.value = ''
            if (!file) return
            void file
              .text()
              .then((content) => {
                props.onRows(parseCsvRows(content))
                props.onError(null)
              })
              .catch((err: unknown) => props.onError(err instanceof Error ? err.message : String(err)))
          },
        }),
      )
    }

    /** AI 会话联动的任务载荷：开场目的、上下文要点、具体执行要求。 */
    interface AiSessionTask {
      title: string
      skill?: string
      instruction: string
      context: string
    }

    /** 把任务拼成一条自然、正式且明确指定技能的预填对话草稿：目的 → 关键信息 → 技能与分条要求。 */
    function aiTaskPrompt(task: AiSessionTask): string {
      const parts: string[] = []
      const rawTitle = task.title.trim()
      const rawContext = task.context.trim()
      const rawInstruction = task.instruction.trim()
      const combined = `${rawTitle}\n${rawInstruction}`
      const skillPrefix = task.skill && !combined.includes(task.skill) ? `请依据 \`${task.skill}\` 技能的标准流程处理以下任务：\n\n` : ''
      if (rawTitle) parts.push(`${skillPrefix}${rawTitle}`)
      else if (skillPrefix) parts.push(skillPrefix.trim())
      if (rawContext) parts.push(rawContext)
      if (rawInstruction) parts.push(rawInstruction)
      return parts.join('\n\n')
    }

    /** 新开「测试模式」会话并预填提示词草稿（不自动发送，由用户确认或补充后再发送）。 */
    async function startTestModeAiTask(task: AiSessionTask): Promise<string> {
      if (!aiSessionBridge) {
        throw new Error('当前页面未检测到 DSH 会话服务，请直接在左侧新建「测试模式」会话继续操作。')
      }
      return aiSessionBridge(task)
    }

    /** 构造失败排查任务上下文：运行摘要、请求响应与失败断言明细。 */
    function buildFailureTriageAiTask(run: {
      id: string
      kind?: string
      status: string
      interfaceId?: string | null
      request?: { url?: string; method?: string } | null
      response?: { status?: number | null } | null
      error?: string | null
      assertions?: Array<{ ok?: boolean; type?: string; target?: string; expected?: unknown; actual?: unknown; message?: string }>
    }): AiSessionTask {
      const failedAssertions = (run.assertions ?? []).filter((a) => !a.ok)
      const lines = [
        `- 运行编号：${run.id}（${run.kind ?? 'api'} / ${run.status}）`,
        run.interfaceId ? `- 关联接口：${run.interfaceId}` : '',
        run.request?.url ? `- 请求信息：${run.request.method ? `${run.request.method} ` : ''}${run.request.url}` : '',
        run.response?.status != null ? `- 响应状态码：${String(run.response.status)}` : '',
        run.error ? `- 错误信息：${run.error}` : '',
        failedAssertions.length > 0
          ? `- 失败断言：\n${failedAssertions
              .slice(0, 8)
              .map((a) => `  - ${a.target || a.type || '断言'}：期望 ${String(a.expected ?? '—')}，实际 ${String(a.actual ?? '—')}${a.message ? `（${a.message}）` : ''}`)
              .join('\n')}`
          : '',
      ].filter(Boolean)
      return {
        title: `请分析以下运行失败记录（${run.id}），定位故障根因：`,
        skill: 'qa-failure-triage',
        instruction: [
          '请依据 `qa-failure-triage` 技能的失败排查流程处理上述记录，具体要求如下：',
          '',
          '1. **证据读取**：调取本次运行的完整请求、响应、断言及日志明细。',
          '2. **根因归类**：判断失败原因属于环境凭据、前置数据、用例断言或系统缺陷，并给出复现步骤与修复建议。',
          '3. **提单确认**：如确认为系统缺陷，先向我确认后再创建缺陷单。',
        ].join('\n'),
        context: lines.join('\n'),
      }
    }

    /** 构造自然语言生成 SQL 任务上下文。 */
    function buildDbSqlAiTask(connection: { id: string; name: string } | null, currentSql: string): AiSessionTask {
      return {
        title: '请根据查询需求编写并验证只读 SQL：',
        skill: 'qa-db-sql-assistant',
        instruction: [
          '请依据 `qa-db-sql-assistant` 技能的数据查询流程完成编写，具体要求如下：',
          '',
          '1. **结构核对**：先查看当前数据库的表结构与字段定义，确保表名及字段准确无误。',
          '2. **只读执行**：编写只读 SQL 语句并执行验证，严禁执行任何写入或变更操作。',
          '3. **结果汇总**：返回查询结果摘要及关键数据说明。',
          '',
          '查询需求：（请补充具体查询目标，例如：查询最近 10 条状态异常的订单）',
        ].join('\n'),
        context: [
          connection ? `- 数据库连接：${connection.id}（${connection.name}）` : '- 数据库连接：未指定（请先查看当前工作区已配置的连接）',
          currentSql.trim() ? `- 当前编辑器 SQL：\n\`\`\`sql\n${currentSql.trim()}\n\`\`\`` : '',
        ]
          .filter(Boolean)
          .join('\n'),
      }
    }

    /** 构造 AI 生成压测场景任务上下文。 */
    function buildPerfScenarioAiTask(existingCount: number): AiSessionTask {
      return {
        title: '请结合当前工作区资产设计性能压测场景草稿：',
        skill: 'qa-perf-analysis',
        instruction: [
          '请依据 `qa-perf-analysis` 技能的压测设计流程完成规划，具体要求如下：',
          '',
          '1. **资产梳理**：结合已有接口、测试环境与现有压测场景制定合理方案。',
          '2. **参数设定**：明确并发用户数、持续时长及 SLA 阈值（P95、P99、错误率）。',
          '3. **草稿保存**：将方案保存为压测场景草稿，暂不自动发起压测。',
          '',
          '压测目标：（请补充目标接口、预期并发量及重点关注指标）',
        ].join('\n'),
        context: `- 当前已有压测场景：${existingCount} 个`,
      }
    }

    /** 构造 AI 生成 Web Playwright 脚本任务上下文。 */
    function buildWebScriptAiTask(existingCount: number): AiSessionTask {
      return {
        title: '请为目标页面流程编写 Web 自动化（Playwright）脚本草稿：',
        skill: 'qa-web-automation',
        instruction: [
          '请依据 `qa-web-automation` 技能的脚本编写规范完成设计，具体要求如下：',
          '',
          '1. **资产参考**：结合当前工作区已有 Web 脚本与测试点，避免重复编写。',
          '2. **脚本质量**：优先采用语义化定位器并补充清晰断言，确保脚本稳定可维护。',
          '3. **草稿保存**：将生成的脚本保存为草稿，等待人工评审。',
          '',
          '目标页面与操作步骤：（请补充页面地址及需验证的核心交互路径）',
        ].join('\n'),
        context: `- 当前已有 Web 脚本：${existingCount} 条`,
      }
    }

    /** 构造接口生成用例的上下文：只带关键事实，过滤空 JSON 字段。 */
    async function buildInterfaceAiTask(interfaceId: string, name?: string): Promise<AiSessionTask> {
      const detail = await call(`/qa/api/interfaces/${encodeURIComponent(interfaceId)}`)
      const item = (detail?.item ?? {}) as Record<string, any>
      const cases = await call('/qa/api/cases')
      const linked = ((cases?.items ?? []) as Array<Record<string, any>>).filter((entry) => entry.interfaceId === interfaceId)
      const idText = String(item.id ?? interfaceId)
      const nameText = String(item.name ?? name ?? '').trim()
      const methodPath = `${String(item.method ?? '?')} ${String(item.path ?? '')}`.trim()
      const headers = item.headers && typeof item.headers === 'object' ? (item.headers as Record<string, unknown>) : {}
      const assertions = Array.isArray(item.assertions) ? item.assertions : []
      const extracts = Array.isArray(item.extracts) ? item.extracts : []
      const contextLines = [
        `- 所属模块：${String(item.module ?? '未归属')}`,
        `- 已有关联用例：${linked.length} 条${linked.length > 0 ? `（${linked.slice(0, 6).map((e) => `${String(e.id)} ${String(e.title)}`).join('；')}${linked.length > 6 ? '…' : ''}）` : ''}`,
        Object.keys(headers).length > 0 ? `- 默认请求头：${JSON.stringify(headers)}` : '',
        assertions.length > 0 ? `- 已有断言：${assertions.length} 条` : '',
        extracts.length > 0 ? `- 变量提取：${extracts.length} 条` : '',
      ].filter(Boolean)
      return {
        title: `请为接口 ${idText}${nameText ? `（${nameText}，${methodPath}）` : `（${methodPath}）`}生成测试用例草稿：`,
        skill: 'qa-api-case-orchestration',
        instruction: [
          '请依据 `qa-api-case-orchestration` 技能的用例设计流程完成生成，具体要求如下：',
          '',
          '1. **场景覆盖**：系统覆盖正常、边界、异常及安全场景，避免与已有关联用例重复。',
          `2. **草稿写入**：以草稿状态写入用例并关联至 ${idText}，不修改既有接口定义，亦不直接确认草稿。`,
          '3. **结果汇总**：完成后汇总本次新增的用例编号及核心覆盖点。',
        ].join('\n'),
        context: contextLines.join('\n'),
      }
    }

    /** 构造节点流生成用例的上下文：只保留步骤摘要。 */
    async function buildScenarioAiTask(scenarioId: string, name?: string): Promise<AiSessionTask> {
      const detail = await call(`/qa/api/scenarios/${encodeURIComponent(scenarioId)}`)
      const item = (detail?.item ?? {}) as Record<string, any>
      const steps = Array.isArray(item.steps) ? (item.steps as Array<Record<string, any>>) : []
      const idText = String(item.id ?? scenarioId)
      const nameText = String(item.name ?? name ?? '').trim()
      const stepLines = steps.map((step, index) => {
        const label = String(step.name ?? step.title ?? `步骤 ${index + 1}`)
        const ep = step.method || step.path ? `（${String(step.method ?? '')} ${String(step.path ?? '')}）`.trim() : ''
        return `- 步骤 ${index + 1}：${label}${ep}`
      })
      return {
        title: `请为节点流 ${idText}${nameText ? `（${nameText}，共 ${steps.length} 步）` : `（共 ${steps.length} 步）`}生成端到端测试用例草稿：`,
        skill: 'qa-api-case-orchestration',
        instruction: [
          '请依据 `qa-api-case-orchestration` 技能的场景编排流程完成设计，具体要求如下：',
          '',
          '1. **场景覆盖**：完整覆盖主流程、失败中断及关键边界条件。',
          `2. **草稿写入**：以草稿状态写入用例并关联至 ${idText}，不修改既有节点流定义，亦不直接确认草稿。`,
          '3. **结果汇总**：完成后汇总本次新增的用例编号及验证重点。',
        ].join('\n'),
        context: stepLines.length > 0 ? stepLines.join('\n') : '- 当前尚未编排步骤',
      }
    }

    /** 构造源码变更分析的上下文：仓库、分支与最近提交摘要。 */
    async function buildSourceAiTask(): Promise<AiSessionTask> {
      const data = await call('/qa/api/source/overview')
      const commits = Array.isArray(data?.commits) ? (data.commits as Array<Record<string, any>>) : []
      const changedFiles = Array.isArray(data?.status) ? (data.status as string[]).length : 0
      const contextLines = [
        `- 仓库 / 分支：${String(data?.repo ?? '—')} / ${String(data?.branch ?? '—')}`,
        `- 工作区未提交变更：${changedFiles} 个文件`,
        commits.length > 0
          ? `- 最近提交：\n${commits.slice(0, 6).map((c) => `  - ${String(c.hash ?? '').slice(0, 8)} ${String(c.subject ?? '')}`).join('\n')}`
          : '',
      ].filter(Boolean)
      return {
        title: '请分析当前代码变更的测试影响范围：',
        skill: 'qa-requirement-design',
        instruction: [
          '请依据 `qa-requirement-design` 技能的变更影响分析流程开展评估，具体要求如下：',
          '',
          '1. **影响评估**：结合仓库提交与变更差异，识别受影响的功能模块及重点回归范围。',
          '2. **草稿补充**：将需补充的业务规则或测试点保存为草稿，不修改源码，亦不直接确认草稿。',
          '3. **风险汇总**：整理本次变更的潜在风险点与回归测试建议。',
        ].join('\n'),
        context: contextLines.join('\n'),
      }
    }

    /** 构造「整理需求」的上下文：文档索引与现有资产统计。 */
    async function buildRequirementOrganizeTask(): Promise<AiSessionTask> {
      const [docData, moduleData, ruleData, tpData, clarData] = await Promise.all([
        call('/qa/api/docs'),
        call('/qa/api/function-modules'),
        call('/qa/api/business-rules'),
        call('/qa/api/testpoints'),
        call('/qa/api/clarifications'),
      ])
      const docs = (docData?.items ?? []) as Array<Record<string, any>>
      const modules = (moduleData?.items ?? []) as Array<Record<string, any>>
      const rules = (ruleData?.items ?? []) as Array<Record<string, any>>
      const points = (tpData?.items ?? []) as Array<Record<string, any>>
      const clarifications = (clarData?.items ?? []) as Array<Record<string, any>>
      const contextLines = [
        docs.length === 0
          ? '- 需求文档：暂无（请先在「项目文档」上传或新增需求文档）'
          : `- 需求文档（${docs.length} 篇）：\n${docs.map((d) => `  - ${String(d.id)} ${String(d.title)}（${String(d.format)}）`).join('\n')}`,
        modules.length > 0
          ? `- 已有功能模块（${modules.length} 个）：${modules.map((m) => `${String(m.id)} ${String(m.name)}`).join('、')}`
          : '- 已有功能模块：0 个',
        `- 已有资产：业务规则 ${rules.length} 条、测试点 ${points.length} 条、待澄清 ${clarifications.length} 项`,
      ]
      return {
        title: '请整理当前项目的需求文档，拆解业务规则与测试点草稿：',
        skill: 'qa-requirement-design',
        instruction: [
          '请依据 `qa-requirement-design` 技能的需求分析流程处理上述文档，具体要求如下：',
          '',
          '1. **全文解析**：读取需求文档全文，按功能模块拆解业务规则与测试点。',
          '2. **去重入库**：以草稿形式补充规则与测试点，避免与已有条目重复，不修改已确认条目。',
          '3. **疑点梳理**：将文档中存在歧义或缺失的细节整理为待澄清清单并在回复中列出。',
        ].join('\n'),
        context: contextLines.join('\n'),
      }
    }

    /** 构造性能分析的上下文：压测场景与最近压测结果摘要。 */
    async function buildPerfAiTask(): Promise<AiSessionTask> {
      const [scenarioData, runData] = await Promise.all([call('/qa/api/perf/scenarios'), call('/qa/api/runs?limit=100')])
      const scenarios = (scenarioData?.items ?? []) as Array<Record<string, any>>
      const perfRuns = ((runData?.items ?? []) as Array<Record<string, any>>).filter((run) => run.kind === 'perf').slice(0, 6)
      const contextLines = [
        scenarios.length === 0
          ? '- 压测场景：暂无'
          : `- 压测场景（${scenarios.length} 个）：\n${scenarios.map((s) => `  - ${String(s.id)} ${String(s.name)}（${String(s.method ?? 'GET')} ${String(s.url ?? '')}，${String(s.vus ?? '?')} 并发 / ${String(s.durationSec ?? '?')}s）`).join('\n')}`,
        perfRuns.length === 0
          ? '- 最近压测记录：暂无'
          : `- 最近压测结果：\n${perfRuns
              .map((run) => {
                const perf = (run.perf ?? {}) as Record<string, any>
                const errRate = perf.errorRate === undefined ? '—' : `${(Number(perf.errorRate) * 100).toFixed(2)}%`
                return `  - ${String(run.id)}（${String(run.status)}）：请求 ${String(perf.total ?? '—')}，TPS ${String(perf.tps ?? perf.rps ?? '—')}，P95 ${String(perf.p95Ms ?? '—')}ms，P99 ${String(perf.p99Ms ?? '—')}ms，错误率 ${errRate}`
              })
              .join('\n')}`,
      ]
      return {
        title: '请分析当前性能压测结果，并提出下一轮压测建议：',
        skill: 'qa-perf-analysis',
        instruction: [
          '请依据 `qa-perf-analysis` 技能的结果分析流程输出报告，具体要求如下：',
          '',
          '1. **瓶颈诊断**：结合现有压测场景与历史数据，评估当前性能表现并定位潜在瓶颈。',
          '2. **阈值与梯度**：给出建议的 SLA 阈值（P95、P99、错误率）以及下一轮压测的负载梯度方案。',
          '3. **风险提示**：明确列出需进一步确认的风险与未知项，严禁编造未采集的监控指标。',
        ].join('\n'),
        context: contextLines.join('\n'),
      }
    }

    function resolveErrorAction(error: string): { label: string; moduleId: string; pageId: string } | null {
      if (/未选择环境|缺少\s*url|base_?url|测试环境|环境不存在/.test(error)) {
        return { label: '去配置测试环境', moduleId: 'api', pageId: 'environments' }
      }
      if (/数据库连接不存在|尚未配置数据库连接|未选择数据库连接/.test(error)) {
        return { label: '去配置数据库连接', moduleId: 'db', pageId: 'connections' }
      }
      if (/没有接口|尚未导入接口/.test(error)) {
        return { label: '去接口管理导入', moduleId: 'api', pageId: 'interfaces' }
      }
      if (/未登记设备|没有可用设备/.test(error)) {
        return { label: '去设备管理', moduleId: 'app', pageId: 'devices' }
      }
      return null
    }

    function ErrorBanner({ error, action }: { error: string | null; action?: { label: string; moduleId: string; pageId: string } | null }): JSX.Element | null {
      if (!error) return null
      const jump = action ?? resolveErrorAction(error)
      return h(
        'div',
        { className: `qa-alert-bar${jump ? ' qa-alert-actionable' : ''}`, role: 'alert' },
        h(
          'div',
          { className: 'qa-alert-main' },
          h(
            'svg',
            { className: 'qa-alert-ico', width: 16, height: 16, viewBox: '0 0 16 16', fill: 'none', 'aria-hidden': 'true' },
            h('circle', { cx: 8, cy: 8, r: 6.5, stroke: 'currentColor', strokeWidth: 1.4 }),
            h('path', { d: 'M8 4.8v3.8', stroke: 'currentColor', strokeWidth: 1.5, strokeLinecap: 'round' }),
            h('circle', { cx: 8, cy: 11.2, r: 0.9, fill: 'currentColor' }),
          ),
          h('span', { className: 'qa-alert-text' }, error),
        ),
        jump
          ? h(
              'button',
              {
                type: 'button',
                className: 'qa-alert-jump',
                onClick: () => navigateWorkbench(jump.moduleId, jump.pageId),
              },
              `${jump.label} →`,
            )
          : null,
      )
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

    /** AI 失败归因结果：只引用执行证据，不修改用例与断言。 */
    interface RunAnalysis {
      cause?: 'case' | 'env' | 'product' | string
      summary: string
      rootCause: string
      evidence: string[]
      suggestions: string[]
      model: string
      at: string
    }

    type DefectStatus = 'open' | 'in_progress' | 'resolved' | 'closed'

    interface DefectRecord {
      id: string
      runId: string | null
      title: string
      severity: string
      status: DefectStatus
      description: string
      expected: string
      actual: string
      steps: string[]
      assignee: string
      createdAt: string
      updatedAt: string
    }

    interface RunRecord {
      id: string
      kind: string
      status: string
      startedAt: string
      finishedAt?: string | null
      interfaceId: string | null
      environmentId: string | null
      request: { method: string; url: string; headers?: Record<string, string>; body?: string | null }
      response: { status: number | null; ms: number; bodyPreview: string } | null
      assertions: RunAssertion[]
      extracted: Record<string, string>
      error: string | null
      /** 一键创建缺陷后回填的缺陷编号。 */
      defectId: string | null
      /** 人工触发的 AI 失败归因结果。 */
      analysis: RunAnalysis | null
      /** 节点流 / Web 用例的逐步骤执行结果（kind=scenario|web 时存在）。 */
      steps?: RunStepResult[]
      /** Web 运行证据相对路径（截图 / trace）。 */
      artifacts?: string[]
      /** 数据驱动执行时本行使用的数据（JSON 文本）。 */
      dataRow?: string | null
      /** 性能压测汇总（kind=perf 时存在）。 */
      perf?: PerfResultData | null
    }

    /** 运行记录里的单步骤结果（节点流 / Web 用例）。 */
    interface RunStepResult {
      index: number
      nodeId: string
      name: string
      kind: string
      status: string
      statusCode: number | null
      ms: number
      assertions?: RunAssertion[]
      extracted?: Record<string, string>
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
      /** 用例节点流编排 / 执行结果抽屉：520px（与既有 wide 560px 区分）。 */
      flow?: boolean
      headerExtra?: React.ReactNode
      onClose: () => void
      children?: React.ReactNode
    }): JSX.Element {
      return h(
        'div',
        { className: 'qa-drawer-mask' },
        h(
          'aside',
          {
            className: `qa-drawer${props.wide ? ' qa-drawer-wide' : ''}${props.flow ? ' qa-drawer-flow' : ''}`,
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
              { style: { minWidth: 0 } },
              h('h3', { className: 'qa-drawer-title' }, props.title),
              props.subtitle ? h('div', { className: 'qa-hint' }, props.subtitle) : null,
            ),
            h(
              'div',
              { className: 'qa-drawer-actions' },
              props.headerExtra ?? null,
              h('button', { type: 'button', className: 'qa-btn qa-btn-sm', onClick: props.onClose, 'aria-label': '关闭' }, '关闭'),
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
      counts: {
        docs: number
        testpoints: number
        cases: number
        projects: number
        interfaces: number
        environments: number
        runs: number
        functionModules: number
        businessRules: number
        defects: number
        openDefects: number
        clarifications?: number
        openClarifications?: number
      }
      progress: {
        rules: { total: number; confirmed: number }
        testpoints: { total: number; confirmed: number }
        cases: { total: number; confirmed: number }
      }
      modules: Array<{ id: string; name: string; status: string; ruleCount: number; caseCount: number; testpointCount?: number; openClarificationCount?: number; updatedAt: string }>
      recentDocs: Array<{ id: string; title: string; status: string; updatedAt: string }>
      recentRuns: Array<{ id: string; kind: string; status: string; startedAt: string }>
      runsTrend: Array<{ date: string; passed: number; failed: number }>
      defectSeverity: Record<string, number>
    }

    function ProgressRow(props: { label: string; current: number; total: number }): JSX.Element {
      const percent = props.total > 0 ? Math.round((props.current / props.total) * 100) : 0
      return h(
        'div',
        { className: 'qa-progress-row' },
        h(
          'div',
          { className: 'qa-progress-label' },
          h('span', null, props.label),
          h('span', { className: 'qa-mono' }, `${props.current} / ${props.total}`),
        ),
        h('div', { className: 'qa-progress' }, h('div', { className: 'qa-progress-fill', style: { width: `${percent}%` } })),
      )
    }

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
                  modules.map((module) =>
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
              const max = Math.max(1, ...trend.map((day) => day.passed + day.failed))
              return h(
                'div',
                { className: 'qa-trend' },
                trend.map((day) => {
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
                      modules.map((module) => h('option', { key: module.id, value: module.id }, `${module.id} ${module.name}`)),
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
                      modules.map((module) => h('option', { key: module.id, value: module.id }, `${module.id} ${module.name}`)),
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
      /** OpenAPI 参数定义：调试时按 in=body 预填请求体模板。 */
      params?: Array<{ name: string; in: string }>
      updatedAt: string
    }

    /** 接口列表卡片行：请求方法色标（沿用现有色板），未知方法回退灰色。 */
    const methodClass = (method: string): string => {
      const value = method.toLowerCase()
      return ['get', 'post', 'put', 'patch', 'delete'].includes(value) ? value : 'other'
    }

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

      const DEFAULT_IMPORT_PROMPT = [
        '请依据 `qa-api-case-orchestration` 技能的导入流程处理上述文档，并在当前工作区按请求方法与路径完成登记，具体要求如下：',
        '',
        '1. **解析策略**：OpenAPI、Swagger、Postman 等标准格式优先直接解析入库；其余格式逐条梳理后登记。',
        '2. **字段保留**：完整保留请求参数、响应示例及来源信息，不覆盖已人工编辑的字段。',
        '3. **结果汇总**：登记完成后，分类汇总新增、跳过及待确认的接口清单。',
      ].join('\n')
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
      useEffect(() => {
        const current = detail.data?.item
        if (!current) return
        setHeadersText(JSON.stringify(current.headers ?? {}, null, 2))
        const bodyParams = (current.params ?? []).filter((param) => param.in === 'body')
        setBodyText(bodyParams.length > 0 ? JSON.stringify(Object.fromEntries(bodyParams.map((param) => [param.name, ''])), null, 2) : '')
        setVariablesText('{}')
        setRequestError(null)
      }, [detail.data?.item?.id])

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
              ),
              h(
                'div',
                { style: { display: tab === 'doc' ? undefined : 'none' } },
                h(
                  DrawerSection,
                  { title: '响应说明' },
                  h('div', { className: 'qa-hint' }, '接口响应示例与异常码来自 OpenAPI 文档的 responses 定义；执行后的真实响应请切到「调试」查看，异常码可对照运行记录。'),
                  h('div', { className: 'qa-hint' }, `当前配置：断言 ${assertions.length} 条，变量提取 ${extracts.length} 条。`),
                  h('div', { className: 'qa-hint' }, '需要补充断言或提取规则时，先确认接口为已确认状态，再在执行链路中查看断言结果。'),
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
                  h('button', { className: 'qa-btn qa-btn-primary', disabled: running, onClick: execute }, running ? '执行中…' : '执行'),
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
                    onChange: (event: React.ChangeEvent<HTMLTextAreaElement>) => setBodyText(event.target.value),
                    placeholder: '{"product_id":"P-1001","quantity":1}',
                  }),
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
                requestError ? h('div', { className: 'qa-error' }, requestError) : null,
                h('div', { className: 'qa-hint' }, '请求体按原始文本发送（JSON 建议格式化）；请求头 / 变量为空时沿用接口定义与环境变量。'),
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
                      onRows: (rows) => setDataRowsText(JSON.stringify(rows, null, 2)),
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

    interface EnvItem {
      id: string
      name: string
      baseUrl: string
      variables: Array<{ key: string; value: string; secret: boolean; masked?: string | null }>
      updatedAt: string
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

    interface EnvVarDraft {
      key: string
      value: string
      secret: boolean
      masked?: string
    }

    /** 测试环境（复刻视频布局）：环境列表 + 结构化详情编辑器（base_url / 变量表 / 密钥凭据 / JSON 预览）。 */
    function EnvironmentsTab(): JSX.Element {
      const list = useLoad<{ items: EnvItem[] }>(() => call('/qa/api/environments'), [])
      const [selectedId, setSelectedId] = useState<string | null>(null)
      const [editingName, setEditingName] = useState(false)
      const [draftName, setDraftName] = useState('')
      const [draftBaseUrl, setDraftBaseUrl] = useState('')
      const [draftVars, setDraftVars] = useState<EnvVarDraft[]>([])
      const [varSearch, setVarSearch] = useState('')
      const [showJson, setShowJson] = useState(false)
      const [dirty, setDirty] = useState(false)
      const [detailErrors, setDetailErrors] = useState<Record<string, string>>({})

      const [createOpen, setCreateOpen] = useState(false)
      const [newName, setNewName] = useState('')
      const [newBaseUrl, setNewBaseUrl] = useState('')
      const [createErrors, setCreateErrors] = useState<Record<string, string>>({})

      const [busy, setBusy] = useState(false)
      const [error, setError] = useState<string | null>(null)
      const [notice, setNotice] = useState<string | null>(null)

      const items = list.data?.items ?? []
      const activeEnv = selectedId ? items.find((item) => item.id === selectedId) ?? null : null

      const loadIntoDraft = (env: EnvItem): void => {
        setDraftName(env.name)
        setDraftBaseUrl(env.baseUrl)
        setDraftVars(
          env.variables.map((v) => ({
            key: v.key,
            value: v.secret ? '' : v.value,
            secret: Boolean(v.secret),
            masked: v.masked ?? undefined,
          })),
        )
        setEditingName(false)
        setDirty(false)
        setDetailErrors({})
        setError(null)
      }

      const openEnvDetail = (env: EnvItem): void => {
        setSelectedId(env.id)
        loadIntoDraft(env)
        setNotice(null)
      }

      const createEnv = async (): Promise<void> => {
        const errs: Record<string, string> = {}
        if (!newName.trim()) errs.name = '请填写环境名称（例如：线上测试环境）'
        if (!newBaseUrl.trim()) errs.baseUrl = '请填写请求基础地址 base_url'
        setCreateErrors(errs)
        if (Object.keys(errs).length > 0) return
        setBusy(true)
        setError(null)
        try {
          const data = await call('/qa/api/environments', {
            method: 'POST',
            body: JSON.stringify({ name: newName.trim(), baseUrl: newBaseUrl.trim(), variables: [] }),
          })
          setCreateOpen(false)
          setNewName('')
          setNewBaseUrl('')
          setCreateErrors({})
          setNotice('测试环境已创建')
          list.reload()
          if (data?.item) openEnvDetail(data.item as EnvItem)
        } catch (err) {
          setError(err instanceof Error ? err.message : String(err))
        } finally {
          setBusy(false)
        }
      }

      const saveDetail = async (): Promise<void> => {
        if (!activeEnv) return
        const errs: Record<string, string> = {}
        if (!draftName.trim()) errs.name = '环境名称不能为空'
        if (!draftBaseUrl.trim()) errs.baseUrl = '请填写请求基础地址 base_url'
        for (let i = 0; i < draftVars.length; i += 1) {
          const v = draftVars[i]
          if (!v.key.trim()) errs[`var_${i}`] = '变量名不能为空'
          else if (v.secret && !v.value && !v.masked) errs[`val_${i}`] = '新建密钥变量需要填写值'
        }
        setDetailErrors(errs)
        if (Object.keys(errs).length > 0) return
        setBusy(true)
        setError(null)
        setNotice(null)
        try {
          const payloadVars = draftVars.map((v) => ({ key: v.key.trim(), value: v.value, secret: v.secret }))
          const data = await call(`/qa/api/environments/${encodeURIComponent(activeEnv.id)}`, {
            method: 'PATCH',
            body: JSON.stringify({ name: draftName.trim(), baseUrl: draftBaseUrl.trim(), variables: payloadVars }),
          })
          if (data?.item) loadIntoDraft(data.item as EnvItem)
          setNotice('环境配置已保存')
          list.reload()
        } catch (err) {
          setError(err instanceof Error ? err.message : String(err))
        } finally {
          setBusy(false)
        }
      }

      const cloneEnv = async (): Promise<void> => {
        if (!activeEnv) return
        setBusy(true)
        setError(null)
        try {
          const nonSecretVars = activeEnv.variables.filter((v) => !v.secret).map((v) => ({ key: v.key, value: v.value, secret: false }))
          const data = await call('/qa/api/environments', {
            method: 'POST',
            body: JSON.stringify({ name: `${activeEnv.name} 副本`, baseUrl: activeEnv.baseUrl, variables: nonSecretVars }),
          })
          setNotice(`已复制环境（密钥变量需单独配置）`)
          list.reload()
          if (data?.item) openEnvDetail(data.item as EnvItem)
        } catch (err) {
          setError(err instanceof Error ? err.message : String(err))
        } finally {
          setBusy(false)
        }
      }

      const deleteEnv = async (env: EnvItem): Promise<void> => {
        const ok = await qaConfirm(`确定删除测试环境「${env.name}」吗？关联的密钥凭据将一并清理。`, { title: '删除测试环境' })
        if (!ok) return
        setBusy(true)
        setError(null)
        try {
          await call(`/qa/api/environments/${encodeURIComponent(env.id)}`, { method: 'DELETE' })
          if (selectedId === env.id) setSelectedId(null)
          setNotice(`已删除环境「${env.name}」`)
          list.reload()
        } catch (err) {
          setError(err instanceof Error ? err.message : String(err))
        } finally {
          setBusy(false)
        }
      }

      if (activeEnv) {
        const keyword = varSearch.trim().toLowerCase()
        const shownVars = draftVars
          .map((v, idx) => ({ v, idx }))
          .filter(({ v }) => !keyword || v.key.toLowerCase().includes(keyword))

        return h(
          'div',
          { className: 'qa-stack', style: { gap: 16 } },
          h(ErrorBanner, { error: list.error ?? error }),
          notice ? h('div', { className: 'qa-success' }, notice) : null,
          h(
            'div',
            null,
            h(
              QaButton,
              {
                size: 'sm',
                onClick: () => {
                  setSelectedId(null)
                  setDirty(false)
                },
              },
              '← 环境列表',
            ),
          ),
          h(
            'div',
            { className: 'qa-panel', style: { padding: '20px 22px', display: 'flex', flexDirection: 'column', gap: 18 } },
            h(
              'div',
              { className: 'qa-row', style: { justifyContent: 'space-between', alignItems: 'flex-start', flexWrap: 'wrap', gap: 12 } },
              h(
                'div',
                { style: { display: 'flex', flexDirection: 'column', gap: 4 } },
                editingName
                  ? h(
                      'div',
                      { className: 'qa-row', style: { alignItems: 'center' } },
                      h('input', {
                        className: `qa-input${detailErrors.name ? ' qa-input-err' : ''}`,
                        value: draftName,
                        onChange: (e: React.ChangeEvent<HTMLInputElement>) => { setDraftName(e.target.value); setDirty(true); setDetailErrors((p) => ({ ...p, name: '' })) },
                        style: { width: 240 },
                      }),
                      h(QaButton, { size: 'sm', onClick: () => setEditingName(false) }, '完成'),
                    )
                  : h(
                      'div',
                      { className: 'qa-row', style: { alignItems: 'center', gap: 10 } },
                      h('h2', { style: { margin: 0, fontSize: 18, fontWeight: 600 } }, draftName),
                      h(QaButton, { size: 'sm', onClick: () => setEditingName(true) }, '编辑名称'),
                    ),
                detailErrors.name ? h('div', { className: 'qa-field-err' }, detailErrors.name) : null,
                h('div', { className: 'qa-hint' }, `引用标识 ${activeEnv.id} · 更新于 ${nowText(activeEnv.updatedAt)}`),
              ),
              h(
                'div',
                { className: 'qa-row' },
                h(QaButton, { size: 'sm', onClick: () => { list.reload(); loadIntoDraft(activeEnv) } }, '重新读取'),
                h(QaButton, { size: 'sm', disabled: busy, onClick: () => { void cloneEnv() } }, '复制环境'),
                h(QaButton, { size: 'sm', variant: 'danger', disabled: busy, onClick: () => { void deleteEnv(activeEnv) } }, '删除环境'),
              ),
            ),
            h(
              'div',
              { style: { display: 'flex', flexDirection: 'column', gap: 8, paddingTop: 4, borderTop: '.5px solid var(--dsw-alias-border-l1,#eceef2)' } },
              h('strong', { style: { fontSize: 13.5 } }, '连接设置'),
              h(
                'div',
                { className: 'qa-field' },
                h('label', null, '请求基础地址 base_url'),
                h('input', {
                  className: `qa-input${detailErrors.baseUrl ? ' qa-input-err' : ''}`,
                  value: draftBaseUrl,
                  onChange: (e: React.ChangeEvent<HTMLInputElement>) => { setDraftBaseUrl(e.target.value); setDirty(true); setDetailErrors((p) => ({ ...p, baseUrl: '' })) },
                  placeholder: '例如 http://127.0.0.1:4173 或 https://api.example.com',
                }),
                detailErrors.baseUrl ? h('div', { className: 'qa-field-err' }, detailErrors.baseUrl) : null,
              ),
            ),
            h(
              'div',
              { style: { display: 'flex', flexDirection: 'column', gap: 10, paddingTop: 4, borderTop: '.5px solid var(--dsw-alias-border-l1,#eceef2)' } },
              h(
                'div',
                { className: 'qa-row', style: { justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 8 } },
                h('strong', { style: { fontSize: 13.5 } }, `环境变量 ${draftVars.length}`),
                h(
                  'div',
                  { className: 'qa-row', style: { alignItems: 'center' } },
                  h('input', {
                    className: 'qa-input',
                    placeholder: '搜索变量名',
                    value: varSearch,
                    onChange: (e: React.ChangeEvent<HTMLInputElement>) => setVarSearch(e.target.value),
                    style: { width: 200 },
                  }),
                  h(
                    QaButton,
                    {
                      size: 'sm',
                      onClick: () => {
                        setDraftVars((prev) => [...prev, { key: '', value: '', secret: false }])
                        setDirty(true)
                      },
                    },
                    '添加变量',
                  ),
                ),
              ),
              shownVars.length === 0
                ? h(Empty, { text: draftVars.length === 0 ? '暂无环境变量，点击右上角「添加变量」新增。' : '没有匹配的变量名' })
                : h(
                    'table',
                    { className: 'qa-table' },
                    h('thead', null, h('tr', null, h('th', null, '变量名'), h('th', { style: { width: 130 } }, '类型'), h('th', null, '变量值'), h('th', { style: { width: 100 } }, '操作'))),
                    h(
                      'tbody',
                      null,
                      shownVars.map(({ v, idx }) =>
                        h(
                          'tr',
                          { key: idx },
                          h(
                            'td',
                            null,
                            h('input', {
                              className: `qa-input${detailErrors[`var_${idx}`] ? ' qa-input-err' : ''}`,
                              value: v.key,
                              placeholder: '例如 username',
                              style: { width: '100%', boxSizing: 'border-box' },
                              onChange: (e: React.ChangeEvent<HTMLInputElement>) => {
                                const val = e.target.value
                                setDraftVars((prev) => prev.map((row, i) => (i === idx ? { ...row, key: val } : row)))
                                setDirty(true)
                                setDetailErrors((p) => ({ ...p, [`var_${idx}`]: '' }))
                              },
                            }),
                            detailErrors[`var_${idx}`] ? h('div', { className: 'qa-field-err' }, detailErrors[`var_${idx}`]) : null,
                          ),
                          h(
                            'td',
                            null,
                            h(
                              QaSelect,
                              {
                                value: v.secret ? 'secret' : 'text',
                                'aria-label': '变量类型',
                                onChange: (e: React.ChangeEvent<HTMLSelectElement>) => {
                                  const isSecret = e.target.value === 'secret'
                                  setDraftVars((prev) => prev.map((row, i) => (i === idx ? { ...row, secret: isSecret } : row)))
                                  setDirty(true)
                                },
                              },
                              h('option', { value: 'text' }, '文本'),
                              h('option', { value: 'secret' }, '密钥'),
                            ),
                          ),
                          h(
                            'td',
                            null,
                            h('input', {
                              className: `qa-input${detailErrors[`val_${idx}`] ? ' qa-input-err' : ''}`,
                              type: v.secret ? 'password' : 'text',
                              value: v.value,
                              placeholder: v.secret ? (v.masked ? `已配置（${v.masked}），留空不变` : '输入密钥值（仅存 DSH 凭据）') : '输入变量值',
                              style: { width: '100%', boxSizing: 'border-box' },
                              onChange: (e: React.ChangeEvent<HTMLInputElement>) => {
                                const val = e.target.value
                                setDraftVars((prev) => prev.map((row, i) => (i === idx ? { ...row, value: val } : row)))
                                setDirty(true)
                                setDetailErrors((p) => ({ ...p, [`val_${idx}`]: '' }))
                              },
                            }),
                            detailErrors[`val_${idx}`] ? h('div', { className: 'qa-field-err' }, detailErrors[`val_${idx}`]) : null,
                          ),
                          h(
                            'td',
                            null,
                            h(
                              QaButton,
                              {
                                size: 'sm',
                                onClick: () => {
                                  setDraftVars((prev) => prev.filter((_, i) => i !== idx))
                                  setDirty(true)
                                },
                              },
                              '移除变量',
                            ),
                          ),
                        ),
                      ),
                    ),
                  ),
              h('div', { className: 'qa-hint' }, '在请求参数或用例中使用 {{变量名}} 引用当前执行环境中的值；密钥类型仅存于 DSH 凭据，运行记录自动脱敏。'),
            ),
            h(
              'div',
              { style: { borderTop: '.5px solid var(--dsw-alias-border-l1,#eceef2)', paddingTop: 10 } },
              h(
                'button',
                {
                  type: 'button',
                  className: 'qa-qs-step-link',
                  style: { color: 'var(--dsw-alias-label-secondary,#555)' },
                  onClick: () => setShowJson((v) => !v),
                },
                `${showJson ? '▾' : '▸'} 查看完整配置 JSON`,
              ),
              showJson
                ? h(
                    'pre',
                    {
                      className: 'qa-mono',
                      style: {
                        marginTop: 8,
                        padding: 12,
                        borderRadius: 10,
                        background: 'var(--dsw-alias-bg-layer-1,#fafafa)',
                        border: '.5px solid var(--dsw-alias-border-l2,#e5e7eb)',
                        overflow: 'auto',
                        maxHeight: 220,
                      },
                    },
                    JSON.stringify(
                      {
                        id: activeEnv.id,
                        name: draftName,
                        base_url: draftBaseUrl,
                        variables: draftVars.map((v) => ({ key: v.key, type: v.secret ? 'secret' : 'text', value: v.secret ? (v.masked || '***') : v.value })),
                      },
                      null,
                      2,
                    ),
                  )
                : null,
            ),
            h(
              'div',
              { className: 'qa-row', style: { justifyContent: 'space-between', alignItems: 'center', borderTop: '.5px solid var(--dsw-alias-border-l1,#eceef2)', paddingTop: 12 } },
              h('span', { className: 'qa-hint' }, dirty ? '有未保存的修改' : '当前配置已同步'),
              h(
                'div',
                { className: 'qa-row' },
                h(QaButton, { disabled: !dirty || busy, onClick: () => loadIntoDraft(activeEnv) }, '撤销修改'),
                h(QaButton, { variant: 'primary', disabled: busy, onClick: () => { void saveDetail() } }, busy ? '保存中…' : '保存配置'),
              ),
            ),
          ),
        )
      }

      return h(
        'div',
        { className: 'qa-stack', style: { gap: 14 } },
        h(ErrorBanner, { error: list.error ?? error }),
        notice ? h('div', { className: 'qa-success' }, notice) : null,
        h(
          'div',
          { className: 'qa-panel' },
          h(
            'div',
            { className: 'qa-panel-head' },
            h('h3', null, `测试环境（${items.length}）`),
            h(
              'div',
              { className: 'qa-row' },
              h(QaButton, { size: 'sm', onClick: () => list.reload() }, '刷新'),
              h(QaButton, { size: 'sm', variant: 'primary', onClick: () => { setCreateErrors({}); setNewName(''); setNewBaseUrl(''); setCreateOpen(true) } }, '新建环境'),
            ),
          ),
          items.length > 0
            ? h(
                'table',
                { className: 'qa-table' },
                h('thead', null, h('tr', null, h('th', null, '环境名称'), h('th', null, '请求基础地址 base_url'), h('th', null, '变量'), h('th', null, '更新时间'), h('th', null, '操作'))),
                h(
                  'tbody',
                  null,
                  items.map((item) =>
                    h(
                      'tr',
                      { key: item.id },
                      h('td', null, h('strong', null, item.name), h('div', { className: 'qa-mono', style: { fontSize: 11 } }, item.id)),
                      h('td', { className: 'qa-mono' }, item.baseUrl),
                      h(
                        'td',
                        { className: 'qa-hint' },
                        item.variables.length > 0
                          ? item.variables.map((v) => (v.secret ? `${v.key}（密钥）` : v.key)).join('、')
                          : '—',
                      ),
                      h('td', { className: 'qa-hint' }, nowText(item.updatedAt)),
                      h(
                        'td',
                        null,
                        h(
                          'div',
                          { className: 'qa-table-actions' },
                          h(QaButton, { size: 'sm', onClick: () => openEnvDetail(item) }, '配置环境'),
                          h(QaButton, { size: 'sm', variant: 'danger', onClick: () => { void deleteEnv(item) } }, '删除'),
                        ),
                      ),
                    ),
                  ),
                ),
              )
            : h(Empty, { text: '暂无测试环境', hint: '点击右上角「新建环境」配置请求基础地址 base_url 与变量。' }),
        ),
        createOpen
          ? h(
              QaModal,
              {
                title: '新建测试环境',
                description: '创建后可在详情页维护文本变量与 DSH 凭据密钥。',
                onClose: () => setCreateOpen(false),
                footer: h(
                  'div',
                  { className: 'qa-row', style: { justifyContent: 'flex-end' } },
                  h(QaButton, { onClick: () => setCreateOpen(false) }, '取消'),
                  h(QaButton, { variant: 'primary', disabled: busy, onClick: () => { void createEnv() } }, busy ? '保存中…' : '保存'),
                ),
              },
              h(
                'div',
                { className: 'qa-stack', style: { gap: 12 } },
                h(
                  'div',
                  { className: 'qa-field' },
                  h('label', null, '环境名称'),
                  h('input', {
                    className: `qa-input${createErrors.name ? ' qa-input-err' : ''}`,
                    value: newName,
                    onChange: (e: React.ChangeEvent<HTMLInputElement>) => { setNewName(e.target.value); setCreateErrors((p) => ({ ...p, name: '' })) },
                    placeholder: '例如：线上测试环境 / 本地靶场',
                  }),
                  createErrors.name ? h('div', { className: 'qa-field-err' }, createErrors.name) : null,
                ),
                h(
                  'div',
                  { className: 'qa-field' },
                  h('label', null, '请求基础地址 base_url'),
                  h('input', {
                    className: `qa-input${createErrors.baseUrl ? ' qa-input-err' : ''}`,
                    value: newBaseUrl,
                    onChange: (e: React.ChangeEvent<HTMLInputElement>) => { setNewBaseUrl(e.target.value); setCreateErrors((p) => ({ ...p, baseUrl: '' })) },
                    placeholder: 'http://127.0.0.1:4173',
                  }),
                  createErrors.baseUrl ? h('div', { className: 'qa-field-err' }, createErrors.baseUrl) : null,
                ),
              ),
            )
          : null,
      )
    }

    type RunItem = RunRecord

    function RunsTab(): JSX.Element {
      const [statusFilter, setStatusFilter] = useState('')
      const list = useLoad<{ items: RunItem[] }>(
        () => call(`/qa/api/runs?limit=50${statusFilter ? `&status=${encodeURIComponent(statusFilter)}` : ''}`),
        [statusFilter],
      )
      const apis = useLoad<{ items: ApiItem[] }>(() => call('/qa/api/interfaces'), [])
      const envs = useLoad<{ items: EnvItem[] }>(() => call('/qa/api/environments'), [])
      const [interfaceId, setInterfaceId] = useState('')
      const [environmentId, setEnvironmentId] = useState('')
      const [assertText, setAssertText] = useState('')
      const [busy, setBusy] = useState(false)
      const [result, setResult] = useState<{ run: RunItem; result: any } | null>(null)
      const [error, setError] = useState<string | null>(null)
      const [detailRunId, setDetailRunId] = useState<string | null>(null)
      /** 取消后的即时终态：不等下一次拉取就先把该行更新为已取消。 */
      const [runOverrides, setRunOverrides] = useState<Record<string, RunItem>>({})
      const [cancelError, setCancelError] = useState<string | null>(null)
      const [exportFormat, setExportFormat] = useState<'md' | 'json' | 'html'>('md')
      const [exportBusy, setExportBusy] = useState(false)
      const [exportError, setExportError] = useState<string | null>(null)
      const [newmanBusy, setNewmanBusy] = useState(false)
      const [newmanMessage, setNewmanMessage] = useState<string | null>(null)
      const newmanRef = React.useRef<HTMLInputElement | null>(null)
      const importNewman = async (file: File): Promise<void> => {
        setNewmanBusy(true)
        setNewmanMessage(null)
        try {
          const text = await file.text()
          const data = await call('/qa/api/newman/import', { method: 'POST', body: JSON.stringify({ fileName: file.name, content: text }) })
          setNewmanMessage(`已导入 ${data.imported} 条运行记录${data.skipped ? `，跳过 ${data.skipped} 条` : ''}`)
          list.reload()
        } catch (err) {
          setExportError(err instanceof Error ? err.message : String(err))
        } finally {
          setNewmanBusy(false)
          if (newmanRef.current) newmanRef.current.value = ''
        }
      }
      /** 近 7 天运行汇总报告：host 生成内容，client 直接下载。 */
      const exportSummary = async (): Promise<void> => {
        setExportBusy(true)
        setExportError(null)
        try {
          const data = await call(`/qa/api/reports/summary?days=7&format=${exportFormat}`)
          downloadFile(String(data.filename ?? `runs-summary.${exportFormat}`), String(data.content ?? ''), String(data.contentType ?? 'text/plain'))
        } catch (err) {
          setExportError(err instanceof Error ? err.message : String(err))
        } finally {
          setExportBusy(false)
        }
      }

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

      const items = (list.data?.items ?? []).map((item) => runOverrides[item.id] ?? item)
      /** 存在排队中/执行中的行时每 2s 自动刷新；全部结束后自动停止。 */
      useAutoRefresh(items.some((item) => isRunActive(item.status)), list.reload, 2000)
      const applyCanceled = (run: RunItem): void => {
        setCancelError(null)
        setRunOverrides((prev) => ({ ...prev, [run.id]: run }))
        list.reload()
      }
      return h(
        'div',
        { style: { display: 'flex', flexDirection: 'column', gap: 12 } },
        h(ErrorBanner, { error: list.error ?? cancelError ?? error }),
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
              h(Field, { label: '接口' }, h(QaSelect, { value: interfaceId, onChange: (e: React.ChangeEvent<HTMLSelectElement>) => setInterfaceId(e.target.value), required: true }, h('option', { value: '' }, '选择接口…'), (apis.data?.items ?? []).map((item) => h('option', { key: item.id, value: item.id }, `${item.id} ${item.method} ${item.path}`)))),
              h(Field, { label: '环境（可选）' }, h(QaSelect, { value: environmentId, onChange: (e: React.ChangeEvent<HTMLSelectElement>) => setEnvironmentId(e.target.value) }, h('option', { value: '' }, '不使用环境'), (envs.data?.items ?? []).map((item) => h('option', { key: item.id, value: item.id }, `${item.id} ${item.name}`)))),
              h('button', { type: 'submit', className: 'qa-btn qa-btn-primary', disabled: busy || !interfaceId, title: !interfaceId ? '先选择要执行的接口' : undefined }, busy ? '执行中…' : '执行'),
              h('span', { className: 'qa-hint', style: { alignSelf: 'flex-end', paddingBottom: 9 } }, interfaceId ? '执行会写入运行记录，可导出报告或做 AI 失败归因' : '第 1 步：先在上方选择接口；第 2 步：需要时选择环境；第 3 步：点执行'),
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
                h(Badge, { status: result.run.status }),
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
          h(
            'div',
            { className: 'qa-panel-head' },
            h('h3', null, `运行记录（${items.length}）`),
            h(
              'div',
              { className: 'qa-table-actions' },
              h('span', { className: 'qa-hint' }, '节点流 / Web 用例支持「后台执行」，完成后同样出现在此；未结束运行每 2 秒自动刷新，可取消。'),
              h(
                QaSelect,
                {
                  className: 'qa-select',
                  value: statusFilter,
                  onChange: (event: React.ChangeEvent<HTMLSelectElement>) => setStatusFilter(event.target.value),
                  'aria-label': '按运行状态筛选',
                },
                RUN_STATUS_FILTERS.map((option) => h('option', { key: option.value, value: option.value }, option.label)),
              ),
              items.some((item) => isRunActive(item.status)) ? h('span', { className: 'qa-run-poll-note' }, '自动刷新中…') : null,
              h('button', { className: 'qa-btn', onClick: () => list.reload() }, '刷新'),
              h(
                QaSelect,
                {
                  className: 'qa-select',
                  value: exportFormat,
                  onChange: (event: React.ChangeEvent<HTMLSelectElement>) => setExportFormat(event.target.value as 'md' | 'json' | 'html'),
                  'aria-label': '汇总报告格式',
                },
                h('option', { value: 'md' }, 'Markdown'),
                h('option', { value: 'json' }, 'JSON'),
                h('option', { value: 'html' }, 'HTML'),
              ),
              h('button', { className: 'qa-btn', disabled: exportBusy, onClick: exportSummary }, exportBusy ? '生成中…' : '导出汇总报告'),
              h('input', {
                ref: newmanRef,
                type: 'file',
                accept: '.json,application/json',
                style: { display: 'none' },
                onChange: (event: React.ChangeEvent<HTMLInputElement>) => {
                  const file = event.target.files?.[0]
                  if (file) void importNewman(file)
                },
              }),
              h('button', { className: 'qa-btn', disabled: newmanBusy, onClick: () => newmanRef.current?.click() }, newmanBusy ? '导入中…' : '导入 newman 报告'),
            ),
          ),
          h(ErrorBanner, { error: exportError }),
          newmanMessage ? h('div', { className: 'qa-hint' }, newmanMessage) : null,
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
                      h('td', null, h(Badge, { status: item.status }), item.defectId ? h('button', { className: 'qa-defect-row-badge', title: '查看关联缺陷', onClick: () => setDetailRunId(item.id) }, item.defectId) : null),
                      h('td', { className: 'qa-mono' }, item.response?.status ?? '—'),
                      h('td', { className: 'qa-mono' }, item.response ? `${item.response.ms}ms` : '—'),
                      h('td', { className: 'qa-hint' }, nowText(item.startedAt)),
                      h(
                        'td',
                        null,
                        h(
                          'div',
                          { className: 'qa-table-actions' },
                          h('button', { className: 'qa-btn', onClick: () => setDetailRunId(item.id) }, '查看'),
                          isRunActive(item.status) ? h(RunCancelButton, { runId: item.id, onCanceled: applyCanceled, onError: setCancelError }) : null,
                        ),
                      ),
                    ),
                  ),
                ),
              )
            : h(Empty, { text: statusFilter ? `没有状态为「${runStatusLabel(statusFilter)}」的运行记录。` : '暂无运行记录：选择接口与环境执行一次。' }),
        ),
        detailRunId ? h(RunDrawer, { runId: detailRunId, onClose: () => setDetailRunId(null), onRunChange: () => list.reload() }) : null,
      )
    }

    const DEFECT_STATUS_LABEL: Record<DefectStatus, string> = {
      open: '待处理',
      in_progress: '处理中',
      resolved: '已解决',
      closed: '已关闭',
    }

    const DEFECT_STATUS_CLASS: Record<DefectStatus, string> = {
      open: 'qa-defect-status-open',
      in_progress: 'qa-defect-status-in_progress',
      resolved: 'qa-defect-status-resolved',
      closed: 'qa-defect-status-closed',
    }

    interface DefectAction {
      next: DefectStatus
      label: string
    }

    /** 与 host 的缺陷状态机对齐；非法流转仍由 host 返回 422 兜底。 */
    const DEFECT_ACTIONS: Record<DefectStatus, DefectAction[]> = {
      open: [
        { next: 'in_progress', label: '开始处理' },
        { next: 'resolved', label: '标记已解决' },
      ],
      in_progress: [{ next: 'resolved', label: '标记已解决' }],
      resolved: [
        { next: 'closed', label: '关闭缺陷' },
        { next: 'open', label: '重新打开' },
      ],
      closed: [{ next: 'open', label: '重新打开' }],
    }

    function DefectStatusBadge({ status }: { status: DefectStatus }): JSX.Element {
      return h(
        'span',
        { className: `qa-defect-status ${DEFECT_STATUS_CLASS[status] ?? 'qa-defect-status-open'}` },
        DEFECT_STATUS_LABEL[status] ?? status,
      )
    }

    const DEFECT_SEVERITY_LABEL: Record<string, string> = {
      blocker: '阻断',
      critical: '严重',
      normal: '一般',
      minor: '轻微',
    }

    const DEFECT_SEVERITY_CLASS: Record<string, string> = {
      blocker: 'qa-sev-blocker',
      critical: 'qa-sev-critical',
      normal: 'qa-sev-normal',
      minor: 'qa-sev-minor',
    }

    function DefectSeverityBadge({ severity }: { severity: string }): JSX.Element {
      return h(
        'span',
        { className: `qa-sev ${DEFECT_SEVERITY_CLASS[severity] ?? 'qa-sev-normal'}` },
        DEFECT_SEVERITY_LABEL[severity] ?? severity,
      )
    }

    /** 缺陷管理工作台：指标 + 筛选 + 列表 + 详情抽屉 + 合法状态流转（数据来自 /qa/api/defects）。 */
    function DefectPage(): JSX.Element {
      const [statusFilter, setStatusFilter] = useState('')
      const [severityFilter, setSeverityFilter] = useState('')
      const [assigneeFilter, setAssigneeFilter] = useState('')
      const [view, setView] = useState<'list' | 'board'>('list')
      const [query, setQuery] = useState('')
      const [selectedId, setSelectedId] = useState<string | null>(null)
      const [openRunId, setOpenRunId] = useState<string | null>(null)
      const [creating, setCreating] = useState(false)
      const [title, setTitle] = useState('')
      const [severity, setSeverity] = useState('normal')
      const [description, setDescription] = useState('')
      const [expected, setExpected] = useState('')
      const [actual, setActual] = useState('')
      const [steps, setSteps] = useState('')
      const [assignee, setAssignee] = useState('')
      const [busy, setBusy] = useState(false)
      const [error, setError] = useState<string | null>(null)

      const list = useLoad<{ items: DefectRecord[]; counts: { total: number; open: number } }>(
        () =>
          call(
            `/qa/api/defects?limit=100${statusFilter ? `&status=${encodeURIComponent(statusFilter)}` : ''}${
              assigneeFilter.trim() ? `&assignee=${encodeURIComponent(assigneeFilter.trim())}` : ''
            }`,
          ),
        [statusFilter, assigneeFilter],
      )
      const items = list.data?.items ?? []
      const counts = list.data?.counts ?? { total: items.length, open: 0 }
      const filtered = items.filter((item) => {
        if (severityFilter && item.severity !== severityFilter) return false
        if (!query.trim()) return true
        const text = `${item.id} ${item.title} ${item.description}`.toLowerCase()
        return text.includes(query.trim().toLowerCase())
      })
      const byStatus = (status: DefectStatus): number => items.filter((item) => item.status === status).length
      const selected = selectedId ? items.find((item) => item.id === selectedId) ?? null : null

      const patchStatus = async (id: string, status: DefectStatus): Promise<void> => {
        setBusy(true)
        setError(null)
        try {
          await call(`/qa/api/defects/${encodeURIComponent(id)}`, {
            method: 'PATCH',
            body: JSON.stringify({ status }),
          })
          list.reload()
        } catch (err) {
          setError(err instanceof Error ? err.message : String(err))
        } finally {
          setBusy(false)
        }
      }

      const exportLedger = async (): Promise<void> => {
        setBusy(true)
        setError(null)
        try {
          const exported = (await call('/qa/api/defects/export')) as { filename: string; content: string; contentType: string }
          downloadFile(exported.filename, exported.content, exported.contentType || 'text/markdown; charset=utf-8')
        } catch (err) {
          setError(err instanceof Error ? err.message : String(err))
        } finally {
          setBusy(false)
        }
      }

      const create = async (event: React.FormEvent): Promise<void> => {
        event.preventDefault()
        setBusy(true)
        setError(null)
        try {
          await call('/qa/api/defects', {
            method: 'POST',
            body: JSON.stringify({
              title: title.trim(),
              severity,
              description: description.trim(),
              expected: expected.trim(),
              actual: actual.trim(),
              steps: steps
                .split('\n')
                .map((line) => line.trim())
                .filter(Boolean),
              assignee: assignee.trim(),
            }),
          })
          setCreating(false)
          setTitle('')
          setAssignee('')
          setDescription('')
          setExpected('')
          setActual('')
          setSteps('')
          list.reload()
        } catch (err) {
          setError(err instanceof Error ? err.message : String(err))
        } finally {
          setBusy(false)
        }
      }

      /** v1.16 缺陷看板：按状态机四列展示，卡片可直接流转状态与打开详情。 */
      const renderBoard = (): JSX.Element => {
        const statusOrder: DefectStatus[] = ['open', 'in_progress', 'resolved', 'closed']
        return h(
          'div',
          { className: 'qa-kanban' },
          statusOrder.map((status) => {
            const columnItems = filtered.filter((item) => item.status === status)
            return h(
              'div',
              { key: status, className: 'qa-kanban-col', 'aria-label': '缺陷看板列 ' + DEFECT_STATUS_LABEL[status] },
              h(
                'div',
                { className: 'qa-kanban-col-head' },
                h('span', { className: 'qa-kanban-col-title' }, DEFECT_STATUS_LABEL[status]),
                h('span', { className: 'qa-kanban-count', title: '当前列缺陷数' }, columnItems.length),
              ),
              h(
                'div',
                { className: 'qa-kanban-cards' },
                columnItems.length === 0
                  ? h('div', { className: 'qa-kanban-empty' }, '暂无缺陷')
                  : columnItems.map((item) =>
                      h(
                        'div',
                        { key: item.id, className: 'qa-kanban-card', onClick: () => setSelectedId(item.id) },
                        h(
                          'div',
                          { className: 'qa-kanban-card-head' },
                          h('span', { className: 'qa-kanban-card-id' }, item.id),
                          h(DefectSeverityBadge, { severity: item.severity }),
                        ),
                        h(
                          'div',
                          {
                            className: 'qa-kanban-title',
                            role: 'button',
                            tabIndex: 0,
                            title: item.title,
                            onClick: () => setSelectedId(item.id),
                            onKeyDown: (event: React.KeyboardEvent) => {
                              if (event.key === 'Enter' || event.key === ' ') {
                                event.preventDefault()
                                setSelectedId(item.id)
                              }
                            },
                          },
                          item.title,
                        ),
                        h(
                          'div',
                          { className: 'qa-kanban-meta', onClick: (event: React.MouseEvent) => event.stopPropagation() },
                          h('span', null, item.assignee ? '指派 ' + item.assignee : '未指派'),
                          item.runId
                            ? h('button', { className: 'qa-link', title: '查看运行 ' + item.runId, onClick: () => setOpenRunId(item.runId as string) }, item.runId)
                            : null,
                          h('span', null, nowText(item.updatedAt)),
                        ),
                        h(
                          'div',
                          { className: 'qa-kanban-actions', onClick: (event: React.MouseEvent) => event.stopPropagation() },
                          h('button', { className: 'qa-btn qa-btn-sm', onClick: () => setSelectedId(item.id) }, '详情'),
                          ...DEFECT_ACTIONS[item.status].map((action) =>
                            h(
                              'button',
                              { key: action.next, className: 'qa-btn qa-btn-sm', disabled: busy, onClick: () => void patchStatus(item.id, action.next) },
                              action.label,
                            ),
                          ),
                        ),
                      ),
                    ),
              ),
            )
          }),
        )
      }

      return h(
        'div',
        { className: 'qa-stack' },
        h(ErrorBanner, { error: list.error ?? error }),
        h(
          'div',
          { className: 'qa-grid', style: { gridTemplateColumns: 'repeat(auto-fit, minmax(160px, 1fr))' } },
          h(StatCard, { label: '缺陷总数', value: counts.total, hint: '全部缺陷记录' }),
          h(StatCard, { label: '待处理', value: byStatus('open'), hint: '等待分派或开始处理' }),
          h(StatCard, { label: '处理中', value: byStatus('in_progress'), hint: '正在排查或修复' }),
          h(StatCard, { label: '已关闭', value: byStatus('closed'), hint: '验证通过后关闭' }),
        ),
        h(
          'div',
          { className: 'qa-panel' },
          h('div', { className: 'qa-panel-head' }, h('h3', null, '严重级分布'), h('span', { className: 'qa-hint' }, '按当前列表（最多 100 条）统计')),
          (() => {
            const order: Array<{ value: string; label: string }> = [
              { value: 'blocker', label: '阻断' },
              { value: 'critical', label: '严重' },
              { value: 'normal', label: '一般' },
              { value: 'minor', label: '轻微' },
            ]
            const rows = order.map((entry) => ({
              ...entry,
              count: items.filter((item) => item.severity === entry.value).length,
            }))
            const total = rows.reduce((sum, row) => sum + row.count, 0)
            if (total === 0) return h(Empty, { text: '暂无缺陷，严重级分布会在创建缺陷后显示。' })
            return h(
              'div',
              { className: 'qa-progress-body' },
              rows.map((row) =>
                h(
                  'div',
                  { key: row.value, className: 'qa-progress-row' },
                  h('span', { className: 'qa-progress-label' }, `${row.label}（${row.count}）`),
                  h('div', { className: 'qa-progress' }, h('div', { className: 'qa-progress-fill', style: { width: `${Math.round((row.count / total) * 100)}%` } })),
                  h('span', { className: 'qa-hint' }, `${Math.round((row.count / total) * 100)}%`),
                ),
              ),
            )
          })(),
        ),
        h(
          'div',
          { className: 'qa-panel' },
          h(
            'div',
            { className: 'qa-panel-head' },
            h('h3', null, '全部缺陷'),
            h(
              'div',
              { className: 'qa-row', style: { gap: 8 } },
              h('input', {
                className: 'qa-input',
                value: query,
                placeholder: '搜索缺陷编号或标题…',
                'aria-label': '搜索缺陷',
                onChange: (event: React.ChangeEvent<HTMLInputElement>) => setQuery(event.target.value),
                style: { width: 220 },
              }),
              h('input', {
                className: 'qa-input',
                value: assigneeFilter,
                placeholder: '按指派人筛选…',
                'aria-label': '按指派人筛选',
                onChange: (event: React.ChangeEvent<HTMLInputElement>) => setAssigneeFilter(event.target.value),
                style: { width: 160 },
              }),
              h(
                QaSelect,
                {
                  className: 'qa-select',
                  value: statusFilter,
                  'aria-label': '状态筛选',
                  onChange: (event: React.ChangeEvent<HTMLSelectElement>) => setStatusFilter(event.target.value),
                },
                h('option', { value: '' }, '全部状态'),
                (Object.keys(DEFECT_STATUS_LABEL) as DefectStatus[]).map((status) =>
                  h('option', { key: status, value: status }, DEFECT_STATUS_LABEL[status]),
                ),
              ),
              h(
                QaSelect,
                {
                  className: 'qa-select',
                  value: severityFilter,
                  'aria-label': '严重级筛选',
                  onChange: (event: React.ChangeEvent<HTMLSelectElement>) => setSeverityFilter(event.target.value),
                },
                h('option', { value: '' }, '全部严重级'),
                Object.keys(DEFECT_SEVERITY_LABEL).map((value) =>
                  h('option', { key: value, value }, DEFECT_SEVERITY_LABEL[value]),
                ),
              ),
              h(QaSeg, {
                value: view,
                items: [
                  { value: 'list' as const, label: '列表视图' },
                  { value: 'board' as const, label: '看板视图' },
                ],
                onChange: (next: string) => setView(next === 'board' ? 'board' : 'list'),
              }),
              h('button', { className: 'qa-btn', onClick: exportLedger, disabled: busy || counts.total === 0 }, busy ? '导出中…' : '导出台账（Markdown）'),
              h('button', { className: `qa-btn${creating ? '' : ' qa-btn-primary'}`, onClick: () => setCreating((value) => !value) }, creating ? '收起表单' : '新建缺陷'),
            ),
          ),
          creating
            ? h(
                'form',
                { className: 'qa-form', onSubmit: create },
                h(Field, { label: '标题' }, h('input', { value: title, required: true, maxLength: 200, onChange: (event: React.ChangeEvent<HTMLInputElement>) => setTitle(event.target.value) })),
                h(
                  Field,
                  { label: '严重级' },
                  h(
                    QaSelect,
                    { className: 'qa-select', value: severity, onChange: (event: React.ChangeEvent<HTMLSelectElement>) => setSeverity(event.target.value) },
                    Object.keys(DEFECT_SEVERITY_LABEL).map((value) => h('option', { key: value, value }, DEFECT_SEVERITY_LABEL[value])),
                  ),
                ),
                h(Field, { label: '指派给' }, h('input', { value: assignee, placeholder: '可留空', maxLength: 40, onChange: (event: React.ChangeEvent<HTMLInputElement>) => setAssignee(event.target.value) })),
                h(Field, { label: '描述' }, h('textarea', { value: description, rows: 2, onChange: (event: React.ChangeEvent<HTMLTextAreaElement>) => setDescription(event.target.value) })),
                h(Field, { label: '预期' }, h('input', { value: expected, onChange: (event: React.ChangeEvent<HTMLInputElement>) => setExpected(event.target.value) })),
                h(Field, { label: '实际' }, h('input', { value: actual, onChange: (event: React.ChangeEvent<HTMLInputElement>) => setActual(event.target.value) })),
                h(Field, { label: '复现步骤（每行一条）' }, h('textarea', { value: steps, rows: 3, onChange: (event: React.ChangeEvent<HTMLTextAreaElement>) => setSteps(event.target.value) })),
                h(
                  'div',
                  { className: 'qa-form-actions' },
                  h('button', { type: 'button', className: 'qa-btn', onClick: () => setCreating(false) }, '取消'),
                  h('button', { type: 'submit', className: 'qa-btn qa-btn-primary', disabled: busy }, busy ? '保存中…' : '创建缺陷'),
                ),
              )
            : null,
          view === 'board'
            ? renderBoard()
            : (
            filtered.length === 0
              ? h(Empty, { text: statusFilter || severityFilter || query ? '没有符合筛选条件的缺陷。' : '暂无缺陷：可在失败的运行详情里「一键创建缺陷」。' })
              : h(
                  'table',
                  { className: 'qa-table' },
                  h(
                    'thead',
                    null,
                    h(
                      'tr',
                      null,
                      h('th', null, '编号'),
                      h('th', null, '标题'),
                      h('th', null, '严重级'),
                      h('th', null, '状态'),
                      h('th', null, '指派'),
                      h('th', null, '关联运行'),
                      h('th', null, '更新时间'),
                      h('th', null, '操作'),
                    ),
                  ),
                  h(
                    'tbody',
                    null,
                    filtered.map((item) =>
                      h(
                        'tr',
                        { key: item.id },
                        h('td', { className: 'qa-mono qa-defect-id' }, item.id),
                        h('td', null, item.title),
                        h('td', null, h(DefectSeverityBadge, { severity: item.severity })),
                        h('td', null, h(DefectStatusBadge, { status: item.status })),
                        h('td', null, item.assignee || '未指派'),
                        h('td', { className: 'qa-mono' }, item.runId ? h('button', { className: 'qa-link', onClick: () => setOpenRunId(item.runId as string), title: '查看运行 ' + item.runId }, item.runId) : '—'),
                        h('td', { className: 'qa-hint' }, nowText(item.updatedAt)),
                        h(
                          'td',
                          null,
                          h(
                            'div',
                            { className: 'qa-row', style: { gap: 6 } },
                            h('button', { className: 'qa-btn qa-btn-sm', onClick: () => setSelectedId(item.id) }, '查看'),
                            ...DEFECT_ACTIONS[item.status].map((action) =>
                              h(
                                'button',
                                { key: action.next, className: 'qa-btn qa-btn-sm', disabled: busy, onClick: () => void patchStatus(item.id, action.next) },
                                action.label,
                              ),
                            ),
                          ),
                        ),
                      ),
                    ),
                  ),
                )
            )
        ),
        selected
          ? h(DefectDrawer, {
              defect: selected,
              busy,
              onClose: () => setSelectedId(null),
              onStatus: (status) => void patchStatus(selected.id, status),
            })
          : null,
        openRunId ? h(RunDrawer, { runId: openRunId, onClose: () => setOpenRunId(null) }) : null,
      )
    }

    /** 缺陷详情抽屉：字段只读展示 + 合法状态流转 + 跳转关联运行。 */
    function DefectDrawer(props: {
      defect: DefectRecord
      busy: boolean
      onClose: () => void
      onStatus: (status: DefectStatus) => void
    }): JSX.Element {
      const defect = props.defect
      const [openRun, setOpenRun] = useState<string | null>(null)
      return h(
        Drawer,
        { title: defect.title, subtitle: `${defect.id} · ${DEFECT_STATUS_LABEL[defect.status]}`, wide: true, onClose: props.onClose },
        h(
          'div',
          { className: 'qa-row', style: { gap: 8 } },
          h(DefectSeverityBadge, { severity: defect.severity }),
          h(DefectStatusBadge, { status: defect.status }),
          defect.runId
            ? h('button', { className: 'qa-btn qa-btn-sm', onClick: () => setOpenRun(defect.runId as string) }, `查看运行 ${defect.runId}`)
            : null,
        ),
        h(
          'dl',
          { className: 'qa-defect-fields' },
          defect.description ? h('dt', null, '描述') : null,
          defect.description ? h('dd', null, defect.description) : null,
          defect.expected ? h('dt', null, '预期') : null,
          defect.expected ? h('dd', null, defect.expected) : null,
          defect.actual ? h('dt', null, '实际') : null,
          defect.actual ? h('dd', null, defect.actual) : null,
          defect.steps.length > 0 ? h('dt', null, '步骤') : null,
          defect.steps.length > 0
            ? h('dd', null, h('ol', { className: 'qa-defect-steps' }, defect.steps.map((step, index) => h('li', { key: index }, step))))
            : null,
        ),
        h('div', { className: 'qa-defect-meta' }, `${defect.assignee ? `指派给 ${defect.assignee} · ` : ''}创建于 ${nowText(defect.createdAt)} · 更新于 ${nowText(defect.updatedAt)}`),
        h(
          'div',
          { className: 'qa-form-actions' },
          ...DEFECT_ACTIONS[defect.status].map((action) =>
            h('button', { key: action.next, className: 'qa-btn', disabled: props.busy, onClick: () => props.onStatus(action.next) }, action.label),
          ),
          h('button', { className: 'qa-btn qa-btn-primary', onClick: props.onClose }, '关闭'),
        ),
        openRun ? h(RunDrawer, { runId: openRun, onClose: () => setOpenRun(null) }) : null,
      )
    }

    /** 只读归因结果：失败归因 / 根因 / 证据 / 建议 / 模型脚注。 */
    function AnalysisPanel({ analysis }: { analysis: RunAnalysis }): JSX.Element {
      const evidence = analysis.evidence ?? []
      const suggestions = analysis.suggestions ?? []
      const cause = analysis.cause ?? 'product'
      const causeLabel = cause === 'case' ? '用例问题' : cause === 'env' ? '环境问题' : '产品缺陷'
      return h(
        'div',
        { className: 'qa-analysis-panel' },
        h('div', { className: 'qa-analysis-title' }, '失败归因'),
        h('div', { className: 'qa-analysis-cause' }, '归类：', h('span', { className: `qa-cause qa-cause-${cause}` }, causeLabel)),
        analysis.summary ? h('p', { className: 'qa-analysis-summary' }, analysis.summary) : null,
        h(
          'div',
          { className: 'qa-analysis-block' },
          h('h5', null, '根因'),
          h('p', { className: 'qa-analysis-text' }, analysis.rootCause || '证据不足'),
        ),
        h(
          'div',
          { className: 'qa-analysis-block' },
          h('h5', null, '证据'),
          evidence.length > 0
            ? h('ul', { className: 'qa-analysis-list' }, evidence.map((item, index) => h('li', { key: index }, item)))
            : h('div', { className: 'qa-analysis-muted' }, '没有可引用的证据。'),
        ),
        h(
          'div',
          { className: 'qa-analysis-block' },
          h('h5', null, '建议'),
          suggestions.length > 0
            ? h('ul', { className: 'qa-analysis-list' }, suggestions.map((item, index) => h('li', { key: index }, item)))
            : h('div', { className: 'qa-analysis-muted' }, '暂无排查建议。'),
        ),
        h('div', { className: 'qa-analysis-foot' }, `由 ${analysis.model} 生成，仅基于执行证据`),
      )
    }

    /** AI 失败归因区：失败的运行可分析 / 重新分析；通过的运行只给灰色提示。 */
    function AnalysisSection(props: { run: RunRecord; onChange: (run: RunRecord) => void }): JSX.Element {
      const [busy, setBusy] = useState(false)
      const [error, setError] = useState<string | null>(null)
      const run = props.run
      const analysis = run.analysis ?? null

      if (run.status === 'passed') {
        return h(DrawerSection, { title: 'AI 失败归因' }, h('div', { className: 'qa-analysis-muted' }, '通过的运行无需归因'))
      }

      const analyze = async (): Promise<void> => {
        setBusy(true)
        setError(null)
        try {
          const data = await call(`/qa/api/runs/${encodeURIComponent(run.id)}/analyze`, { method: 'POST' })
          // host 返回的 run 已带 analysis，优先整体替换本地缓存。
          props.onChange((data.run as RunRecord | undefined) ?? { ...run, analysis: data.analysis as RunAnalysis })
        } catch (err) {
          setError(err instanceof Error ? err.message : String(err))
        } finally {
          setBusy(false)
        }
      }

      return h(
        DrawerSection,
        { title: 'AI 失败归因' },
        h(
          'div',
          { className: 'qa-analysis-actions' },
          h(
            'button',
            { className: 'qa-btn qa-btn-primary', disabled: busy, onClick: analyze },
            busy ? '分析中…' : analysis ? '重新分析' : '快速归因',
          ),
          h(
            'button',
            {
              className: 'qa-btn',
              disabled: busy,
              onClick: () => {
                setError(null)
                void startTestModeAiTask(buildFailureTriageAiTask(run)).catch((err: unknown) =>
                  setError(err instanceof Error ? err.message : String(err)),
                )
              },
              title: '新开测试模式会话并预填本次失败上下文，确认后发送排查',
            },
            '在测试模式排查',
          ),
          h('span', { className: 'qa-hint' }, '只读执行证据，不改动用例与断言'),
        ),
        h(ErrorBanner, { error }),
        analysis
          ? h(AnalysisPanel, { analysis })
          : h('div', { className: 'qa-analysis-muted' }, '尚未分析：可让 AI 基于本次执行证据给出失败归因。'),
      )
    }

    /** 缺陷区：一键创建；已有缺陷时按 run.defectId 拉取状态并做合法流转。 */
    function DefectSection(props: { run: RunRecord; onChange: (run: RunRecord) => void }): JSX.Element {
      const run = props.run
      const defectId = run.defectId ?? null
      const [defect, setDefect] = useState<DefectRecord | null>(null)
      const [loading, setLoading] = useState(false)
      const [busy, setBusy] = useState(false)
      const [error, setError] = useState<string | null>(null)

      useEffect(() => {
        if (!defectId) {
          setDefect(null)
          return
        }
        let alive = true
        // 切换到另一条缺陷时丢弃旧缓存，同一编号（如一键创建后回填）则直接复用。
        setDefect((prev) => (prev && prev.id === defectId ? prev : null))
        setLoading(true)
        call('/qa/api/defects?limit=100')
          .then((data: { items?: DefectRecord[] }) => {
            if (!alive) return
            setDefect((data.items ?? []).find((item) => item.id === defectId) ?? null)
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
      }, [defectId])

      const createDefect = async (): Promise<void> => {
        setBusy(true)
        setError(null)
        try {
          const data = await call('/qa/api/defects', { method: 'POST', body: JSON.stringify({ runId: run.id }) })
          setDefect(data.item as DefectRecord)
          props.onChange((data.run as RunRecord | undefined) ?? { ...run, defectId: data.item.id as string })
        } catch (err) {
          const message = err instanceof Error ? err.message : String(err)
          const existing = /BUG-\d{3,}/.exec(message)
          if (existing) {
            // host 幂等保护：该运行已关联缺陷，回填已有编号并提示。
            setError('该运行已关联缺陷')
            props.onChange({ ...run, defectId: existing[0] })
          } else {
            setError(message)
          }
        } finally {
          setBusy(false)
        }
      }

      const moveDefect = async (next: DefectStatus): Promise<void> => {
        if (!defect) return
        setBusy(true)
        setError(null)
        try {
          const data = await call(`/qa/api/defects/${encodeURIComponent(defect.id)}`, {
            method: 'PATCH',
            body: JSON.stringify({ status: next }),
          })
          setDefect(data.item as DefectRecord)
        } catch (err) {
          setError(err instanceof Error ? err.message : String(err))
        } finally {
          setBusy(false)
        }
      }

      if (!defectId) {
        return h(
          DrawerSection,
          { title: '缺陷' },
          h('div', { className: 'qa-hint' }, '把本次失败转为缺陷：标题、期望、实际与复现步骤由运行证据自动生成。'),
          h(ErrorBanner, { error }),
          h(
            'div',
            { className: 'qa-defect-actions' },
            h('button', { className: 'qa-btn qa-btn-primary', disabled: busy, onClick: createDefect }, busy ? '创建中…' : '一键创建缺陷'),
          ),
        )
      }

      const actions = defect ? DEFECT_ACTIONS[defect.status] ?? [] : []
      return h(
        DrawerSection,
        { title: '缺陷' },
        h(ErrorBanner, { error }),
        h(
          'div',
          { className: 'qa-defect-head' },
          h('span', { className: 'qa-defect-id' }, defect?.id ?? defectId),
          defect ? h(DefectStatusBadge, { status: defect.status }) : h('span', { className: 'qa-hint' }, loading ? '加载中…' : '状态未知'),
        ),
        defect
          ? h(
              React.Fragment,
              null,
              h('p', { className: 'qa-defect-title' }, defect.title),
              h(
                'dl',
                { className: 'qa-defect-fields' },
                h('dt', null, '期望'),
                h('dd', { className: 'qa-mono qa-break' }, defect.expected || '—'),
                h('dt', null, '实际'),
                h('dd', { className: 'qa-mono qa-break' }, defect.actual || '—'),
              ),
              (defect.steps ?? []).length > 0
                ? h('ol', { className: 'qa-defect-steps' }, (defect.steps ?? []).map((step, index) => h('li', { key: index }, step)))
                : null,
              h('div', { className: 'qa-defect-meta' }, `关联运行 ${defect.runId ?? run.id} · 更新于 ${nowText(defect.updatedAt)}`),
            )
          : null,
        actions.length > 0
          ? h(
              'div',
              { className: 'qa-defect-actions' },
              actions.map((action) => h('button', { key: action.next, className: 'qa-btn', disabled: busy, onClick: () => moveDefect(action.next) }, action.label)),
            )
          : defect
            ? h('div', { className: 'qa-analysis-muted' }, '缺陷已关闭，状态不可再变更。')
            : null,
      )
    }

    /** 运行记录详情抽屉：请求 / 响应 / 断言明细 / 提取变量 / 错误 + AI 失败归因 + 缺陷闭环。 */
    /** 触发浏览器下载（运行报告导出：Markdown / JSON / HTML）。 */
    function downloadFile(filename: string, content: string | Blob, mime: string): void {
      const blob = content instanceof Blob ? content : new Blob([content], { type: mime })
      const url = URL.createObjectURL(blob)
      const anchor = document.createElement('a')
      anchor.href = url
      anchor.download = filename
      document.body.appendChild(anchor)
      anchor.click()
      anchor.remove()
      URL.revokeObjectURL(url)
    }

    /** 运行报告导出区：按格式请求 host 生成报告并下载，不依赖宿主文件系统。 */
    function ReportExportSection({ run }: { run: RunRecord }): JSX.Element {
      const [busy, setBusy] = useState<string | null>(null)
      const [error, setError] = useState<string | null>(null)
      const formats: Array<{ value: 'md' | 'json' | 'html' | 'pdf'; label: string }> = [
        { value: 'md', label: '导出 Markdown' },
        { value: 'json', label: '导出 JSON' },
        { value: 'html', label: '导出 HTML' },
        { value: 'pdf', label: '导出 PDF' },
      ]
      const exportAs = async (format: 'md' | 'json' | 'html' | 'pdf'): Promise<void> => {
        setBusy(format)
        setError(null)
        try {
          const data = await call(`/qa/api/runs/${encodeURIComponent(run.id)}/report?format=${format}`)
          if (format === 'pdf') {
            const binary = window.atob(String(data.contentBase64 ?? ''))
            const bytes = new Uint8Array(binary.length)
            for (let index = 0; index < binary.length; index += 1) bytes[index] = binary.charCodeAt(index)
            downloadFile(String(data.filename ?? `${run.id}.pdf`), new Blob([bytes], { type: 'application/pdf' }), 'application/pdf')
          } else {
            downloadFile(String(data.filename ?? `${run.id}.${format}`), String(data.content ?? ''), String(data.contentType ?? 'text/plain'))
          }
        } catch (err) {
          setError(err instanceof Error ? err.message : String(err))
        } finally {
          setBusy(null)
        }
      }
      return h(
        DrawerSection,
        { title: '导出报告' },
        h(
          'div',
          { className: 'qa-row', style: { gap: 8, flexWrap: 'wrap' } },
          formats.map((item) =>
            h(
              'button',
              { key: item.value, className: 'qa-btn', disabled: busy !== null, onClick: () => exportAs(item.value) },
              busy === item.value ? '生成中…' : item.label,
            ),
          ),
        ),
        h('div', { className: 'qa-hint' }, '报告包含请求/响应、断言明细、执行步骤、AI 归因与关联缺陷；PDF 由宿主用系统 Chrome 渲染（需本机安装 Google Chrome）。'),
        h(ErrorBanner, { error }),
      )
    }

    function RunDrawer(props: { runId: string; onClose: () => void; onRunChange?: () => void }): JSX.Element {
      const detail = useLoad<{ item: RunRecord }>(() => call(`/qa/api/runs/${props.runId}`), [props.runId])
      const serverRun = detail.data?.item ?? null
      /** 本地副本：归因 / 建缺陷 / 缺陷流转后立即刷新抽屉内容。 */
      const [localRun, setLocalRun] = useState<RunRecord | null>(null)
      // 抽屉复用到另一条运行记录时先丢弃上一条的本地副本，避免展示旧数据。
      useEffect(() => {
        setLocalRun(null)
      }, [props.runId])
      useEffect(() => {
        if (serverRun) setLocalRun(serverRun)
      }, [serverRun])
      const run = localRun ?? serverRun
      const extracted = run?.extracted ?? {}
      const applyRun = (next: RunRecord): void => {
        setLocalRun(next)
        props.onRunChange?.()
      }
      const runSteps = run?.steps ?? []
      /** 节点流 / Web 用例的断言在步骤里，聚合后与单接口运行的断言同表展示。 */
      const stepAssertions = runSteps.flatMap((step) => (step.assertions ?? []).map((assertion) => ({ ...assertion, message: `[${step.nodeId}] ${assertion.message ?? ''}` })))
      const allAssertions = (run?.assertions ?? []).length > 0 ? run?.assertions ?? [] : stepAssertions
      const kindLabel = run?.kind === 'scenario' ? '节点流' : run?.kind === 'web' ? 'Web 用例' : run?.kind === 'perf' ? '性能压测' : '接口调试'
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
                  h(Kv, { label: '类型' }, kindLabel),
                  h(Kv, { label: '方法' }, h('span', { className: 'qa-mono' }, run.request.method)),
                  h(Kv, { label: '请求地址' }, h('span', { className: 'qa-mono qa-break' }, run.request.url)),
                  h(Kv, { label: '请求头' }, h('pre', { className: 'qa-code' }, JSON.stringify(run.request.headers ?? {}, null, 2))),
                  h(Kv, { label: '请求体' }, run.request.body ? h('pre', { className: 'qa-code' }, run.request.body) : '无'),
                ),
              ),
              runSteps.length > 0
                ? h(
                    DrawerSection,
                    { title: `执行步骤（${runSteps.length}）` },
                    h(
                      'table',
                      { className: 'qa-table' },
                      h('thead', null, h('tr', null, h('th', null, '步骤'), h('th', null, '名称'), h('th', null, '类型'), h('th', null, '状态'), h('th', null, '状态码'), h('th', null, '耗时'), h('th', null, '错误'))),
                      h(
                        'tbody',
                        null,
                        runSteps.map((step) =>
                          h(
                            'tr',
                            { key: `${step.index}-${step.nodeId}` },
                            h('td', { className: 'qa-mono' }, step.nodeId),
                            h('td', null, step.name),
                            h('td', null, step.kind === 'web' ? 'Web 动作' : step.kind === 'wait' ? '等待' : '接口调用'),
                            h('td', null, h(Badge, { status: step.status })),
                            h('td', { className: 'qa-mono' }, step.statusCode === null ? '—' : String(step.statusCode)),
                            h('td', { className: 'qa-mono' }, `${step.ms}ms`),
                            h('td', null, step.error ?? '—'),
                          ),
                        ),
                      ),
                    ),
                  )
                : h(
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
                      : h(Empty, { text: run.perf ? '性能压测不记录单次响应，统计见下方。' : '没有收到响应（请求失败）。' }),
                  ),
              run.artifacts && run.artifacts.length > 0
                ? h(
                    DrawerSection,
                    { title: '执行证据（截图 / trace）' },
                    h('div', { className: 'qa-hint' }, `证据文件位于宿主缓存目录 ~/.cache/dsh-qa-suite/artifacts/runs/${run.id}/`),
                    run.artifacts.map((artifact) => h('div', { key: artifact, className: 'qa-mono' }, artifact)),
                  )
                : null,
              run.perf
                ? h(
                    DrawerSection,
                    { title: '压测统计' },
                    h(
                      'dl',
                      { className: 'qa-kv' },
                      h(Kv, { label: '请求数' }, String(run.perf.total)),
                      h(Kv, { label: '成功率' }, `${run.perf.total > 0 ? (((run.perf.total - run.perf.failed) / run.perf.total) * 100).toFixed(1) : '0.0'}%`),
                      h(Kv, { label: '平均耗时' }, `${run.perf.avgMs}ms`),
                      h(Kv, { label: 'P95' }, `${run.perf.p95Ms}ms`),
                      h(Kv, { label: 'RPS' }, String(run.perf.rps)),
                    ),
                  )
                : null,
              h(DrawerSection, { title: `断言明细${allAssertions.length > 0 ? `（${allAssertions.length}）` : ''}` }, h(AssertionsTable, { items: allAssertions })),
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
              h(AnalysisSection, { run, onChange: applyRun }),
              h(DefectSection, { run, onChange: applyRun }),
              h(ReportExportSection, { run }),
              h('div', { className: 'qa-hint' }, `开始于 ${nowText(run.startedAt)}${run.finishedAt ? ` · 结束于 ${nowText(run.finishedAt)}` : ''}`),
            ),
      )
    }

    // ---------------------------------------------------------------------
    // COMPOSE 用例编排：节点流（Scenario）列表 / 步骤编排抽屉 / 执行进度与结果
    // ---------------------------------------------------------------------

    interface ScenarioStepRecord {
      nodeId: string
      name: string
      kind: 'request' | 'wait'
      interfaceId: string | null
      waitMs: number
      assertions: ApiAssertion[]
      extracts: ApiExtract[]
    }

    interface ScenarioRecord {
      id: string
      name: string
      description: string
      fixtureId: string | null
      steps: ScenarioStepRecord[]
      status: string
      updatedAt: string
    }

    interface ScenarioRunStep {
      index: number
      nodeId: string
      name: string
      kind: string
      status: string
      statusCode: number | null
      ms: number
      assertions: RunAssertion[]
      extracted: Record<string, string>
      error: string | null
    }

    interface ScenarioRunRecord extends RunRecord {
      environmentId: string | null
      steps: ScenarioRunStep[]
    }

    interface ScenarioResultData {
      runId: string
      status: string
      error: string | null
      ms: number
      environmentId: string | null
      steps: ScenarioRunStep[]
    }

    interface StepDraft {
      kind: 'request' | 'wait'
      interfaceId: string
      name: string
      waitMs: string
    }

    const STEP_KIND_LABEL: Record<string, string> = { request: '调用接口', wait: '等待' }
    const WAIT_MAX_MS = 10_000
    /** 与 host 的 scenarioStepInput 上限一致（steps.max(30)）。 */
    const MAX_SCENARIO_STEPS = 30

    const emptyStepDraft = (): StepDraft => ({ kind: 'request', interfaceId: '', name: '', waitMs: '0' })

    const clampWaitMs = (text: string): number => {
      const value = Number(text)
      if (!Number.isFinite(value)) return 0
      return Math.max(0, Math.min(WAIT_MAX_MS, Math.round(value)))
    }

    const stepDraftPayload = (step: StepDraft): Record<string, unknown> => {
      const payload: Record<string, unknown> = { kind: step.kind }
      const name = step.name.trim()
      if (name) payload.name = name
      if (step.kind === 'wait') {
        payload.interfaceId = null
        payload.waitMs = clampWaitMs(step.waitMs)
      } else {
        payload.interfaceId = step.interfaceId || null
        payload.waitMs = 0
      }
      return payload
    }

    const scenarioRunUrl = (scenarioId: string): string => `scenario://${scenarioId}`

    const runsOfScenario = (runs: ScenarioRunRecord[], scenarioId: string): ScenarioRunRecord[] =>
      runs.filter((run) => run.request?.url === scenarioRunUrl(scenarioId))

    const runToResultData = (run: ScenarioRunRecord): ScenarioResultData => ({
      runId: run.id,
      status: run.status,
      error: run.error,
      ms: (run.steps ?? []).reduce((sum, step) => sum + (Number.isFinite(step.ms) ? step.ms : 0), 0),
      environmentId: run.environmentId ?? null,
      steps: run.steps ?? [],
    })

    /** 只聚合各节点自己提取的变量；result.extracted 是环境变量全集，不在这里展示。 */
    const mergeExtracted = (steps: ScenarioRunStep[]): Array<[string, string]> => {
      const merged = new Map<string, string>()
      for (const step of steps) {
        for (const [key, value] of Object.entries(step.extracted ?? {})) merged.set(key, String(value))
      }
      return Array.from(merged.entries())
    }

    /** 执行结果：总状态 + 逐节点进度流水（失败节点默认展开断言明细）。 */
    function ScenarioResultView(props: { data: ScenarioResultData; envName: string }): JSX.Element {
      const data = props.data
      const [expanded, setExpanded] = useState<Record<string, boolean>>({})
      const extracted = mergeExtracted(data.steps)
      const isOpen = (step: ScenarioRunStep, index: number): boolean => {
        const key = `${step.nodeId}-${index}`
        const saved = expanded[key]
        return typeof saved === 'boolean' ? saved : step.status !== 'passed'
      }
      return h(
        'div',
        { className: 'qa-stack' },
        h(
          'div',
          { className: 'qa-run-summary' },
          h(Badge, { status: data.status }),
          h('span', { className: 'qa-hint' }, '总耗时 ', h('span', { className: 'qa-run-total' }, `${data.ms}ms`)),
          h('span', { className: 'qa-hint' }, '执行环境 ', h('span', { className: 'qa-mono' }, props.envName || '—')),
          h('span', { className: 'qa-hint' }, '运行编号 ', h('span', { className: 'qa-mono' }, data.runId)),
        ),
        data.error ? h('div', { className: 'qa-error' }, data.error) : null,
        data.steps.length === 0
          ? h(Empty, { text: '本次执行没有产生节点结果。' })
          : h(
              'div',
              { className: 'qa-flow' },
              data.steps.map((step, index) =>
                h(
                  'div',
                  { key: `${step.nodeId}-${index}`, className: 'qa-flow-item' },
                  h(
                    'div',
                    { className: 'qa-flow-rail' },
                    h('span', { className: `qa-flow-node${step.status === 'passed' ? ' qa-flow-node-pass' : ' qa-flow-node-fail'}` }, step.nodeId),
                    index === data.steps.length - 1 ? null : h('span', { className: 'qa-flow-connector' }),
                  ),
                  h(
                    'div',
                    { className: 'qa-flow-body' },
                    h(
                      'div',
                      { className: 'qa-flow-line' },
                      h('span', { className: 'qa-flow-title' }, step.name || step.nodeId),
                      h('span', { className: 'qa-hint' }, STEP_KIND_LABEL[step.kind] ?? step.kind),
                      h(Badge, { status: step.status }),
                      h('span', { className: 'qa-flow-meta' }, '状态码 ', h('span', { className: 'qa-mono' }, step.statusCode == null ? '—' : String(step.statusCode))),
                      h('span', { className: 'qa-flow-meta' }, '耗时 ', h('span', { className: 'qa-mono' }, `${Math.round(step.ms)}ms`)),
                      h(
                        'button',
                        {
                          className: 'qa-flow-toggle',
                          onClick: () => {
                            const key = `${step.nodeId}-${index}`
                            setExpanded((prev) => {
                              const current = typeof prev[key] === 'boolean' ? prev[key] : step.status !== 'passed'
                              return { ...prev, [key]: !current }
                            })
                          },
                        },
                        isOpen(step, index) ? '收起' : '展开',
                      ),
                    ),
                    isOpen(step, index)
                      ? h(
                          'div',
                          { className: 'qa-flow-detail' },
                          step.error ? h('div', { className: 'qa-error' }, step.error) : null,
                          step.assertions.length > 0
                            ? h(
                                React.Fragment,
                                null,
                                h('div', { className: 'qa-hint' }, `断言（${step.assertions.length}）`),
                                h(AssertionsTable, { items: step.assertions }),
                              )
                            : h('div', { className: 'qa-hint' }, '本次节点没有断言。'),
                          Object.keys(step.extracted ?? {}).length > 0
                            ? h(
                                React.Fragment,
                                null,
                                h('div', { className: 'qa-hint' }, '提取变量'),
                                h(
                                  'dl',
                                  { className: 'qa-kv' },
                                  Object.entries(step.extracted ?? {}).map(([key, value]) => h(Kv, { key, label: key }, h('span', { className: 'qa-mono' }, String(value)))),
                                ),
                              )
                            : null,
                        )
                      : null,
                  ),
                ),
              ),
            ),
        extracted.length > 0
          ? h(
              'div',
              null,
              h('div', { className: 'qa-hint' }, '提取变量'),
              h(
                'table',
                { className: 'qa-table' },
                h('thead', null, h('tr', null, h('th', null, '变量'), h('th', null, '值'))),
                h(
                  'tbody',
                  null,
                  extracted.map(([key, value]) => h('tr', { key }, h('td', { className: 'qa-mono' }, key), h('td', { className: 'qa-mono qa-break' }, value))),
                ),
              ),
            )
          : null,
      )
    }

    /** 历史执行：最近 5 条记录，点击展开对应执行结果。 */
    function ScenarioHistory(props: {
      scenarioId: string
      runs: ScenarioRunRecord[]
      envName: (environmentId: string | null) => string
    }): JSX.Element {
      const [openId, setOpenId] = useState<string | null>(null)
      const items = runsOfScenario(props.runs, props.scenarioId).slice(0, 5)
      const openRun = items.find((run) => run.id === openId) ?? null
      return h(
        'div',
        { className: 'qa-stack' },
        items.length === 0
          ? h('div', { className: 'qa-hint' }, '还没有执行记录。')
          : h(
              'table',
              { className: 'qa-table' },
              h('thead', null, h('tr', null, h('th', null, '节点流'), h('th', null, '运行'), h('th', null, '状态'), h('th', null, '时间'), h('th', null, '操作'))),
              h(
                'tbody',
                null,
                items.map((run) =>
                  h(
                    'tr',
                    { key: run.id },
                    h('td', { className: 'qa-mono' }, props.scenarioId),
                    h('td', { className: 'qa-mono' }, run.id),
                    h('td', null, h(Badge, { status: run.status })),
                    h('td', { className: 'qa-hint' }, nowText(run.startedAt)),
                    h(
                      'td',
                      null,
                      h('button', { className: 'qa-btn', onClick: () => setOpenId(openId === run.id ? null : run.id) }, openId === run.id ? '收起' : '查看'),
                    ),
                  ),
                ),
              ),
            ),
        openRun ? h(ScenarioResultView, { data: runToResultData(openRun), envName: props.envName(openRun.environmentId ?? null) }) : null,
      )
    }

    /** 列表「执行」：选环境执行节点流，展示逐节点执行进度。 */
    function ScenarioExecuteDrawer(props: {
      scenario: ScenarioRecord
      onClose: () => void
      onChanged: () => void
      /** 后台执行 202 返回后把新 run 交给页面运行列表并关闭抽屉。 */
      onAsyncStarted: (run: ScenarioRunRecord) => void
    }): JSX.Element {
      const envs = useLoad<{ items: EnvItem[] }>(() => call('/qa/api/environments'), [])
      const [environmentId, setEnvironmentId] = useState('')
      const [background, setBackground] = useState(false)
      const [busy, setBusy] = useState(false)
      const [error, setError] = useState<string | null>(null)
      const [outcome, setOutcome] = useState<ScenarioRunRecord | null>(null)
      const [dataRowsText, setDataRowsText] = useState('')
      const [rowOutcome, setRowOutcome] = useState<{ summary: { total: number; passed: number; failed: number }; rows: Array<Record<string, any>> } | null>(null)
      const parseDataRows = (): Array<{ name?: string; variables: Record<string, string> }> | null => {
        if (!dataRowsText.trim()) return null
        let parsed: unknown
        try {
          parsed = JSON.parse(dataRowsText)
        } catch {
          throw new Error('数据行不是合法 JSON')
        }
        if (!Array.isArray(parsed) || parsed.length === 0) throw new Error('数据行必须是至少一行的 JSON 数组')
        return parsed.map((row, index) => {
          const record = row as Record<string, unknown>
          if (!record || typeof record.variables !== 'object' || record.variables === null) {
            throw new Error(`第 ${index + 1} 行缺少 variables 对象`)
          }
          return { name: typeof record.name === 'string' ? record.name : undefined, variables: record.variables as Record<string, string> }
        })
      }
      const envList = envs.data?.items ?? []
      const envName = (id: string | null): string => {
        if (!id) return '—'
        const env = envList.find((item) => item.id === id)
        return env ? env.name : id
      }
      const execute = async (): Promise<void> => {
        setBusy(true)
        setError(null)
        try {
          const dataRows = parseDataRows()
          if (dataRows && background) {
            setError('数据驱动执行暂不支持后台模式，请取消勾选「后台执行」')
            return
          }
          const data = await call(`/qa/api/scenarios/${props.scenario.id}/execute${background ? '?async=1' : ''}`, {
            method: 'POST',
            body: JSON.stringify({ environmentId, ...(dataRows ? { dataRows } : {}) }),
          })
          if (data.summary && Array.isArray(data.rows)) {
            setRowOutcome(data as { summary: { total: number; passed: number; failed: number }; rows: Array<Record<string, any>> })
            setOutcome(null)
            props.onChanged()
            return
          }
          if (background) {
            // 202 立即返回 queued 运行：插入页面后台执行列表，轮询交给页面统一处理。
            props.onAsyncStarted(data.run as ScenarioRunRecord)
            props.onClose()
            return
          }
          setOutcome(data.run as ScenarioRunRecord)
          props.onChanged()
        } catch (err) {
          setError(err instanceof Error ? err.message : String(err))
        } finally {
          setBusy(false)
        }
      }
      return h(
        Drawer,
        {
          title: `${props.scenario.id} 执行`,
          subtitle: props.scenario.name,
          flow: true,
          headerExtra: h(Badge, { status: props.scenario.status }),
          onClose: props.onClose,
        },
        h(ErrorBanner, { error: envs.error ?? error }),
        h(
          DrawerSection,
          { title: '执行' },
          envList.length === 0 ? h('div', { className: 'qa-hint' }, '还没有测试环境，先去「执行分析 → 测试环境」创建一个。') : null,
          h(
            'div',
            { className: 'qa-row', style: { alignItems: 'flex-end' } },
            h(
              Field,
              { label: '执行环境' },
              h(
                QaSelect,
                { value: environmentId, onChange: (event: React.ChangeEvent<HTMLSelectElement>) => setEnvironmentId(event.target.value), 'aria-label': '执行环境' },
                h('option', { value: '' }, '选择执行环境…'),
                envList.map((env) => h('option', { key: env.id, value: env.id }, `${env.id} ${env.name}`)),
              ),
            ),
            h(
              'button',
              { className: 'qa-btn qa-btn-primary', disabled: busy || !environmentId, onClick: () => { void execute() } },
              busy ? (background ? '启动中…' : '执行中…') : background ? '后台执行' : outcome ? '再次执行' : '执行',
            ),
          ),
          h(
            'label',
            { className: 'qa-check' },
            h('input', {
              type: 'checkbox',
              checked: background,
              disabled: dataRowsText.trim().length > 0,
              onChange: (event: React.ChangeEvent<HTMLInputElement>) => setBackground(event.target.checked),
            }),
            '后台执行（可离开此页）',
          ),
          h(
            Field,
            { label: '数据行（JSON 数组，可选；可导入 CSV）' },
            h(
              'div',
              { className: 'qa-row', style: { justifyContent: 'space-between', alignItems: 'center' } },
              h('span', { className: 'qa-hint' }, 'CSV 第一行是表头，每行转成一组 variables；name 取同名列，没有则按行号命名。'),
              h(CsvImportButton, {
                onRows: (rows) => {
                  setDataRowsText(
                    JSON.stringify(
                      rows.map((row, index) => ({ name: row.name ?? row.username ?? '第 ' + String(index + 1) + ' 行', variables: row })),
                      null,
                      2,
                    ),
                  )
                  setBackground(false)
                },
                onError: setError,
              }),
            ),
            h('textarea', {
              rows: 4,
              value: dataRowsText,
              placeholder: '例如：[{"name":"普通用户","variables":{"username":"demo","password":"demo123"}}]',
              onChange: (event: React.ChangeEvent<HTMLTextAreaElement>) => {
                setDataRowsText(event.target.value)
                if (event.target.value.trim()) setBackground(false)
              },
            }),
          ),
          h('div', { className: 'qa-hint' }, '填写数据行后逐行执行节点流（同一环境，变量在每行内覆盖）；数据行模式下不可后台执行。'),
          h('div', { className: 'qa-hint' }, `${props.scenario.steps.length} 个步骤按顺序执行，遇到失败停止；变量以 {{name}} 替换。`),
          background
            ? h('div', { className: 'qa-hint' }, '勾选后立即返回页面，运行在后台排队/执行；可在节点流页「后台执行」中查看状态或取消。')
            : h('div', { className: 'qa-hint' }, '不勾选为同步执行：需要停留在此抽屉等待结果。'),
        ),
        outcome ? h(DrawerSection, { title: '执行结果' }, h(ScenarioResultView, { data: runToResultData(outcome), envName: envName(outcome.environmentId) })) : null,
        rowOutcome
          ? h(
              DrawerSection,
              { title: `数据行执行结果（${rowOutcome.summary.passed}/${rowOutcome.summary.total} 通过）` },
              h(
                'table',
                { className: 'qa-table' },
                h('thead', null, h('tr', null, h('th', null, '序号'), h('th', null, '数据名'), h('th', null, '运行'), h('th', null, '状态'), h('th', null, '耗时'))),
                h(
                  'tbody',
                  null,
                  rowOutcome.rows.map((row) =>
                    h(
                      'tr',
                      { key: String(row.runId) },
                      h('td', null, String(row.index)),
                      h('td', null, String(row.name ?? '—')),
                      h('td', { className: 'qa-mono' }, String(row.runId)),
                      h('td', null, h(Badge, { status: String(row.status) })),
                      h('td', null, `${Number(row.ms ?? 0)}ms`),
                    ),
                  ),
                ),
              ),
            )
          : null,
      )
    }

    /** 列表「查看结果」：最近一次执行结果 + 历史执行。 */
    function ScenarioResultDrawer(props: {
      scenario: ScenarioRecord
      runs: ScenarioRunRecord[]
      loading: boolean
      error: string | null
      envName: (environmentId: string | null) => string
      onClose: () => void
    }): JSX.Element {
      const latest = runsOfScenario(props.runs, props.scenario.id)[0]
      return h(
        Drawer,
        {
          title: `${props.scenario.id} 执行结果`,
          subtitle: props.scenario.name,
          flow: true,
          headerExtra: latest ? h(Badge, { status: latest.status }) : null,
          onClose: props.onClose,
        },
        h(ErrorBanner, { error: props.error }),
        !latest
          ? h(Empty, { text: props.loading ? '加载中…' : '还没有执行记录，先执行一次。' })
          : h(
              React.Fragment,
              null,
              h(DrawerSection, { title: '执行结果' }, h(ScenarioResultView, { data: runToResultData(latest), envName: props.envName(latest.environmentId ?? null) })),
              h(DrawerSection, { title: '历史执行' }, h(ScenarioHistory, { scenarioId: props.scenario.id, runs: props.runs, envName: props.envName })),
            ),
      )
    }

    /** 节点流编排抽屉：基本信息 + 步骤编排 + 执行 + 执行结果 + 历史执行。 */
    function ScenarioEditor(props: { scenarioId: string | null; onClose: () => void; onChanged: () => void }): JSX.Element {
      const detail = useLoad<{ item: ScenarioRecord } | null>(
        () => (props.scenarioId ? call(`/qa/api/scenarios/${props.scenarioId}`) : Promise.resolve(null)),
        [props.scenarioId],
      )
      const envs = useLoad<{ items: EnvItem[] }>(() => call('/qa/api/environments'), [])
      const runs = useLoad<{ items: ScenarioRunRecord[] }>(() => call('/qa/api/runs?kind=scenario&limit=100'), [])
      const apis = useLoad<{ items: ApiItem[] }>(() => call('/qa/api/interfaces'), [])
      const fixtures = useLoad<{ items: FixtureItem[] }>(() => call('/qa/api/fixtures'), [])
      const [current, setCurrent] = useState<ScenarioRecord | null>(null)
      const [initialized, setInitialized] = useState<string | null>(null)
      const [name, setName] = useState('')
      const [description, setDescription] = useState('')
      const [steps, setSteps] = useState<StepDraft[]>([])
      const [fixtureId, setFixtureId] = useState('')
      const [busy, setBusy] = useState(false)
      const [confirming, setConfirming] = useState(false)
      const [running, setRunning] = useState(false)
      const [environmentId, setEnvironmentId] = useState('')
      const [error, setError] = useState<string | null>(null)
      const [message, setMessage] = useState<string | null>(null)
      const [outcome, setOutcome] = useState<ScenarioRunRecord | null>(null)

      useEffect(() => {
        const item = detail.data?.item
        if (!item || initialized === item.id) return
        setInitialized(item.id)
        setCurrent(item)
        setName(item.name)
        setDescription(item.description ?? '')
        setFixtureId(item.fixtureId ?? '')
        setSteps(
          item.steps.map((step) => ({
            kind: step.kind,
            interfaceId: step.interfaceId ?? '',
            name: step.name,
            waitMs: String(step.waitMs ?? 0),
          })),
        )
      }, [detail.data, initialized])

      const updateStep = (index: number, patch: Partial<StepDraft>): void =>
        setSteps((prev) => prev.map((step, at) => (at === index ? { ...step, ...patch } : step)))
      const addStep = (): void => setSteps((prev) => (prev.length >= MAX_SCENARIO_STEPS ? prev : [...prev, emptyStepDraft()]))
      const removeStep = (index: number): void => setSteps((prev) => prev.filter((_, at) => at !== index))
      const moveStep = (index: number, offset: number): void =>
        setSteps((prev) => {
          const target = index + offset
          if (target < 0 || target >= prev.length) return prev
          const next = prev.slice()
          const tmp = next[index]
          next[index] = next[target]
          next[target] = tmp
          return next
        })

      const savedSteps = current?.steps ?? []
      const dirty = current
        ? name.trim() !== current.name ||
          description.trim() !== (current.description ?? '') ||
          (current.fixtureId ?? '') !== fixtureId ||
          savedSteps.length !== steps.length ||
          steps.some((step, index) => {
            const saved = savedSteps[index]
            if (!saved) return true
            if (saved.kind !== step.kind) return true
            if (step.kind === 'request') return (saved.interfaceId ?? '') !== step.interfaceId
            return (saved.waitMs ?? 0) !== clampWaitMs(step.waitMs)
          })
        : false

      const [nameError, setNameError] = useState('')
      const save = async (): Promise<void> => {
        setError(null)
        setMessage(null)
        setNameError('')
        const trimmedName = name.trim()
        if (!trimmedName) {
          setNameError('请填写节点流名称')
          return
        }
        for (let index = 0; index < steps.length; index += 1) {
          if (steps[index].kind === 'request' && !steps[index].interfaceId) {
            setError(`第 ${index + 1} 步是调用接口，请选择接口。`)
            return
          }
        }
        if (!current && props.scenarioId) {
          setError('节点流还在加载，请稍候再保存。')
          return
        }
        setBusy(true)
        try {
          const payload = JSON.stringify({
            name: trimmedName,
            description: description.trim(),
            fixtureId: fixtureId || null,
            steps: steps.map(stepDraftPayload),
          })
          const data = current
            ? await call(`/qa/api/scenarios/${current.id}`, { method: 'PATCH', body: payload })
            : await call('/qa/api/scenarios', { method: 'POST', body: payload })
          const item = data.item as ScenarioRecord
          setCurrent(item)
          setInitialized(item.id)
          setMessage('已保存')
          props.onChanged()
          runs.reload()
        } catch (err) {
          setError(err instanceof Error ? err.message : String(err))
        } finally {
          setBusy(false)
        }
      }

      const confirmScenario = async (): Promise<void> => {
        if (!current) return
        setConfirming(true)
        setError(null)
        try {
          const data = await call(`/qa/api/scenarios/${current.id}`, { method: 'PATCH', body: JSON.stringify({ status: 'confirmed' }) })
          setCurrent(data.item as ScenarioRecord)
          setMessage('已确认')
          props.onChanged()
        } catch (err) {
          setError(err instanceof Error ? err.message : String(err))
        } finally {
          setConfirming(false)
        }
      }

      const execute = async (): Promise<void> => {
        if (!current || !environmentId || dirty) return
        setRunning(true)
        setError(null)
        try {
          const data = await call(`/qa/api/scenarios/${current.id}/execute`, {
            method: 'POST',
            body: JSON.stringify({ environmentId }),
          })
          setOutcome(data.run as ScenarioRunRecord)
          runs.reload()
          props.onChanged()
        } catch (err) {
          setError(err instanceof Error ? err.message : String(err))
        } finally {
          setRunning(false)
        }
      }

      const apiItems = apis.data?.items ?? []
      const envItems = envs.data?.items ?? []
      const historyRuns = runs.data?.items ?? []
      const envName = (id: string | null | undefined): string => {
        if (!id) return '—'
        const env = envItems.find((item) => item.id === id)
        return env ? env.name : id
      }
      const headerExtra = h(
        React.Fragment,
        null,
        current ? h(Badge, { status: current.status }) : null,
        current && current.status === 'draft'
          ? h(
              'button',
              { className: 'qa-btn qa-btn-primary', disabled: confirming || dirty || busy, onClick: () => { void confirmScenario() } },
              confirming ? '确认中…' : '确认',
            )
          : null,
      )

      return h(
        Drawer,
        {
          title: current ? `${current.id} 节点流编排` : '新建节点流',
          subtitle: current ? current.name : '给节点流起名，再按顺序编排接口步骤。',
          flow: true,
          headerExtra,
          onClose: props.onClose,
        },
        h(ErrorBanner, { error: detail.error ?? envs.error ?? runs.error ?? apis.error ?? error ?? null }),
        message ? h('div', { className: 'qa-hint' }, message) : null,
        props.scenarioId && !current
          ? h(Empty, { text: detail.loading ? '加载中…' : '加载不到节点流。' })
          : h(
              React.Fragment,
              null,
              h(
                DrawerSection,
                { title: '基本信息' },
                h(
                  Field,
                  { label: '名称' },
                  h('input', {
                    className: `qa-input${nameError ? ' qa-input-err' : ''}`,
                    value: name,
                    maxLength: 120,
                    onChange: (event: React.ChangeEvent<HTMLInputElement>) => { setName(event.target.value); if (nameError) setNameError('') },
                    placeholder: '例如：登录后修改收货地址',
                  }),
                  nameError ? h('div', { className: 'qa-field-err' }, nameError) : null,
                ),
                h(
                  Field,
                  { label: '说明（可选）' },
                  h('textarea', { value: description, maxLength: 2000, onChange: (event: React.ChangeEvent<HTMLTextAreaElement>) => setDescription(event.target.value), placeholder: '节点流用途 / 前置条件…' }),
                ),
                h(
                  Field,
                  { label: '测试夹具（可选）' },
                  h(
                    QaSelect,
                    { value: fixtureId, onChange: (event: React.ChangeEvent<HTMLSelectElement>) => setFixtureId(event.target.value), 'aria-label': '测试夹具' },
                    h('option', { value: '' }, '不使用夹具'),
                    (fixtures.data?.items ?? []).map((fixture) => h('option', { key: fixture.id, value: fixture.id }, `${fixture.id} ${fixture.name}`)),
                  ),
                ),
              ),
              h(
                DrawerSection,
                { title: `步骤（${steps.length}）` },
                steps.length === 0
                  ? h('div', { className: 'qa-hint' }, '还没有步骤，点「添加步骤」开始编排。')
                  : h(
                      'div',
                      { className: 'qa-stack' },
                      steps.map((step, index) =>
                        h(
                          'div',
                          { key: index, className: 'qa-step-editor' },
                          h(
                            'div',
                            { className: 'qa-step-editor-head' },
                            h('span', { className: 'qa-flow-node' }, `N${index + 1}`),
                            h(
                              QaSelect,
                              {
                                value: step.kind,
                                onChange: (event: React.ChangeEvent<HTMLSelectElement>) =>
                                  updateStep(index, { kind: event.target.value === 'wait' ? 'wait' : 'request' }),
                                'aria-label': `第 ${index + 1} 步类型`,
                              },
                              h('option', { value: 'request' }, '调用接口'),
                              h('option', { value: 'wait' }, '等待'),
                            ),
                            h(
                              'div',
                              { className: 'qa-flow-actions' },
                              h('button', { type: 'button', className: 'qa-btn', disabled: index === 0, onClick: () => moveStep(index, -1) }, '上移'),
                              h('button', { type: 'button', className: 'qa-btn', disabled: index === steps.length - 1, onClick: () => moveStep(index, 1) }, '下移'),
                              h('button', { type: 'button', className: 'qa-btn', onClick: () => removeStep(index) }, '删除'),
                            ),
                          ),
                          step.kind === 'request'
                            ? h(
                                'div',
                                { className: 'qa-step-grid' },
                                h(
                                  Field,
                                  { label: '接口' },
                                  h(
                                    QaSelect,
                                    {
                                      value: step.interfaceId,
                                      onChange: (event: React.ChangeEvent<HTMLSelectElement>) => updateStep(index, { interfaceId: event.target.value }),
                                      'aria-label': `第 ${index + 1} 步接口`,
                                    },
                                    h('option', { value: '' }, apiItems.length > 0 ? '选择接口…' : '还没有接口'),
                                    apiItems.map((api) => h('option', { key: api.id, value: api.id }, `${api.method} ${api.path}`)),
                                  ),
                                ),
                                h(
                                  Field,
                                  { label: '步骤名（可空，留空自动）' },
                                  h('input', {
                                    value: step.name,
                                    maxLength: 120,
                                    onChange: (event: React.ChangeEvent<HTMLInputElement>) => updateStep(index, { name: event.target.value }),
                                    placeholder: '例如：前置 用户登录',
                                  }),
                                ),
                              )
                            : h(
                                Field,
                                { label: '等待毫秒（0–10000）' },
                                h('input', {
                                  type: 'number',
                                  min: 0,
                                  max: WAIT_MAX_MS,
                                  step: 100,
                                  value: step.waitMs,
                                  onChange: (event: React.ChangeEvent<HTMLInputElement>) => updateStep(index, { waitMs: event.target.value }),
                                  'aria-label': `第 ${index + 1} 步等待毫秒`,
                                }),
                              ),
                          step.kind === 'request' && apiItems.length === 0
                            ? h('div', { className: 'qa-hint' }, '还没有接口，先去「接口资产 → 接口管理」导入或登记接口。')
                            : null,
                        ),
                      ),
                    ),
                h(
                  'div',
                  { className: 'qa-row' },
                  h(
                    'button',
                    { type: 'button', className: 'qa-btn', disabled: steps.length >= MAX_SCENARIO_STEPS, onClick: addStep },
                    '添加步骤',
                  ),
                  h('span', { className: 'qa-hint' }, `步骤按 N1、N2… 顺序串行执行（最多 ${MAX_SCENARIO_STEPS} 个）。`),
                ),
              ),
              h(
                DrawerSection,
                { title: '执行' },
                current
                  ? h(
                      React.Fragment,
                      null,
                      envItems.length === 0 ? h('div', { className: 'qa-hint' }, '还没有测试环境，先去「执行分析 → 测试环境」创建一个。') : null,
                      h(
                        'div',
                        { className: 'qa-row', style: { alignItems: 'flex-end' } },
                        h(
                          Field,
                          { label: '执行环境' },
                          h(
                            QaSelect,
                            { value: environmentId, onChange: (event: React.ChangeEvent<HTMLSelectElement>) => setEnvironmentId(event.target.value), 'aria-label': '执行环境' },
                            h('option', { value: '' }, '选择执行环境…'),
                            envItems.map((env) => h('option', { key: env.id, value: env.id }, `${env.id} ${env.name}`)),
                          ),
                        ),
                        h(
                          'button',
                          { type: 'button', className: 'qa-btn qa-btn-primary', disabled: running || !environmentId || dirty, onClick: () => { void execute() } },
                          running ? '执行中…' : outcome ? '再次执行' : '执行',
                        ),
                      ),
                      dirty
                        ? h('div', { className: 'qa-hint' }, '有未保存的修改：保存后再执行。')
                        : h('div', { className: 'qa-hint' }, '执行使用已保存的节点流；失败即停止，变量以 {{name}} 传递。'),
                    )
                  : h('div', { className: 'qa-hint' }, '保存节点流后可选择执行环境并执行。'),
              ),
              outcome
                ? h(DrawerSection, { title: '执行结果' }, h(ScenarioResultView, { data: runToResultData(outcome), envName: envName(outcome.environmentId) }))
                : null,
              current ? h(DrawerSection, { title: '历史执行' }, h(ScenarioHistory, { scenarioId: current.id, runs: historyRuns, envName })) : null,
            ),
        h(
          'div',
          { className: 'qa-form-actions' },
          h('button', { type: 'button', className: 'qa-btn', onClick: props.onClose }, '取消'),
          h('button', { type: 'button', className: 'qa-btn qa-btn-primary', disabled: busy, onClick: () => { void save() } }, busy ? '保存中…' : '保存'),
        ),
      )
    }

    /** 「测试用例」页：节点流列表 + 新建 / 编排 / 执行 / 查看结果。 */
    function ScenarioPage(): JSX.Element {
      const list = useLoad<{ items: ScenarioRecord[] }>(() => call('/qa/api/scenarios?limit=100'), [])
      const interfaces = useLoad<{ items: ApiItem[] }>(() => call('/qa/api/interfaces'), [])
      const envs = useLoad<{ items: EnvItem[] }>(() => call('/qa/api/environments'), [])
      const runs = useLoad<{ items: ScenarioRunRecord[] }>(() => call('/qa/api/runs?kind=scenario&limit=100'), [])
      const [editor, setEditor] = useState<{ mode: 'create' } | { mode: 'edit'; id: string } | null>(null)
      const [executeTarget, setExecuteTarget] = useState<ScenarioRecord | null>(null)
      const [resultTarget, setResultTarget] = useState<ScenarioRecord | null>(null)
      const [generateTargetId, setGenerateTargetId] = useState<string>('')
      const [generateOpen, setGenerateOpen] = useState(false)
      const [error, setError] = useState<string | null>(null)
      /** 后台执行：本页会话内启动的 run 即时列表；服务端 active 运行在下方合并展示。 */
      const [bgRuns, setBgRuns] = useState<Record<string, ScenarioRunRecord>>({})
      const [bgNotice, setBgNotice] = useState<string | null>(null)

      const items = list.data?.items ?? []
      const allRuns = runs.data?.items ?? []
      // 后台执行面板：服务端未结束的节点流运行 + 本页刚启动的运行（保留已取消/完成行做即时反馈）。
      const liveById = new Map<string, ScenarioRunRecord>()
      for (const run of allRuns) if (isRunActive(run.status)) liveById.set(run.id, run)
      for (const run of Object.values(bgRuns)) liveById.set(run.id, run)
      const liveRuns = Array.from(liveById.values()).sort((a, b) => String(b.startedAt).localeCompare(String(a.startedAt)))
      const liveIds = liveRuns.filter((run) => isRunActive(run.status)).map((run) => run.id)
      useRunPolling<ScenarioRunRecord>(
        liveIds,
        (run) => {
          setBgRuns((prev) => ({ ...prev, [run.id]: run }))
          if (!isRunActive(run.status)) runs.reload()
        },
        {
          intervalMs: 1500,
          timeoutMs: 300000,
          onTimeout: () => setBgNotice('轮询超时，可到测试报告查看结果'),
        },
      )
      const onAsyncStarted = (run: ScenarioRunRecord): void => {
        setBgRuns((prev) => ({ ...prev, [run.id]: run }))
        setBgNotice(null)
        runs.reload()
      }
      const onCanceledRun = (run: ScenarioRunRecord): void => {
        setBgRuns((prev) => ({ ...prev, [run.id]: run }))
        setBgNotice(null)
        runs.reload()
      }
      const confirmed = items.filter((item) => item.status === 'confirmed').length
      const weekStart = Date.now() - 7 * 24 * 60 * 60 * 1000
      const weekRuns = allRuns.filter((run) => {
        const at = new Date(run.startedAt).getTime()
        return !Number.isNaN(at) && at >= weekStart
      })
      const latestByScenario = new Map<string, ScenarioRunRecord>()
      for (const run of allRuns) {
        const url = run.request?.url ?? ''
        if (!url.startsWith('scenario://')) continue
        const id = url.slice('scenario://'.length)
        if (!latestByScenario.has(id)) latestByScenario.set(id, run)
      }
      const envName = (id: string | null): string => {
        if (!id) return '—'
        const env = (envs.data?.items ?? []).find((item) => item.id === id)
        return env ? env.name : id
      }
      const reloadAll = (): void => {
        list.reload()
        runs.reload()
      }
      const confirmScenario = async (scenario: ScenarioRecord): Promise<void> => {
        setError(null)
        try {
          await call(`/qa/api/scenarios/${scenario.id}`, { method: 'PATCH', body: JSON.stringify({ status: 'confirmed' }) })
          list.reload()
        } catch (err) {
          setError(err instanceof Error ? err.message : String(err))
        }
      }

      return h(
        'div',
        { className: 'qa-stack' },
        h(ErrorBanner, { error: list.error ?? runs.error ?? envs.error ?? interfaces.error ?? error ?? null }),
        generateOpen && generateTargetId
          ? h(GenerateCasesDrawer, {
              target: 'scenario',
              targetId: generateTargetId,
              targetName: items.find((item) => item.id === generateTargetId)?.name ?? generateTargetId,
              onClose: () => {
                setGenerateOpen(false)
                runs.reload()
              },
            })
          : null,
        h(
          'div',
          { className: 'qa-row', style: { justifyContent: 'space-between', alignItems: 'center' } },
          h('span', { className: 'qa-hint' }, '选执行环境运行节点流，失败节点会展开断言明细。'),
          h(
            'div',
            { className: 'qa-row', style: { gap: 8 } },
            h(
              QaSelect,
              {
                className: 'qa-select',
                value: generateTargetId,
                onChange: (event: React.ChangeEvent<HTMLSelectElement>) => setGenerateTargetId(event.target.value),
                'aria-label': '选择节点流',
              },
              h('option', { value: '' }, '选择节点流…'),
              items.map((item) => h('option', { key: item.id, value: item.id }, `${item.id} ${item.name}`)),
            ),
            h(
              'button',
              { className: 'qa-btn', disabled: !generateTargetId, title: !generateTargetId ? '先选择要生成用例的节点流' : undefined, onClick: () => setGenerateOpen(true) },
              '按场景生成用例',
            ),
            h('button', { className: 'qa-btn qa-btn-primary', onClick: () => setEditor({ mode: 'create' }) }, '新建节点流'),
          ),
        ),
        h(
          'div',
          { className: 'qa-grid', style: { gridTemplateColumns: 'repeat(auto-fit, minmax(160px, 1fr))' } },
          h(StatCard, { label: '节点流数量', value: items.length, hint: '已编排的接口节点流' }),
          h(StatCard, { label: '已确认', value: confirmed, hint: '草稿确认后生效' }),
          h(StatCard, { label: '近 7 天执行次数', value: weekRuns.length, hint: '按开始时间统计' }),
        ),
        liveRuns.length > 0
          ? h(
              'div',
              { className: 'qa-panel' },
              h(
                'div',
                { className: 'qa-panel-head' },
                h('h3', null, `后台执行（${liveRuns.length}）`),
                h('span', { className: 'qa-run-poll-note' }, liveIds.length > 0 ? '每 1.5 秒刷新状态' : '已结束'),
              ),
              bgNotice ? h('div', { className: 'qa-run-live-notice' }, bgNotice) : null,
              h(
                'div',
                { className: 'qa-run-live' },
                liveRuns.map((run) => {
                  const url = run.request?.url ?? ''
                  const scenarioId = url.startsWith('scenario://') ? url.slice('scenario://'.length) : ''
                  const scenarioName = items.find((item) => item.id === scenarioId)?.name ?? scenarioId
                  return h(
                    'div',
                    { key: run.id, className: 'qa-run-live-row' },
                    h('span', { className: 'qa-run-live-id' }, run.id),
                    h('span', { className: 'qa-run-live-name' }, scenarioName || '—'),
                    h(Badge, { status: run.status }),
                    h('span', { className: 'qa-run-live-time' }, `开始于 ${nowText(run.startedAt)}`),
                    isRunActive(run.status)
                      ? h(RunCancelButton, {
                          runId: run.id,
                          onCanceled: (canceled) => onCanceledRun(canceled as ScenarioRunRecord),
                          onError: setBgNotice,
                        })
                      : null,
                  )
                }),
              ),
            )
          : bgNotice
            ? h('div', { className: 'qa-run-live-notice' }, bgNotice)
            : null,
        h(
          'div',
          { className: 'qa-panel' },
          h(
            'div',
            { className: 'qa-panel-head' },
            h('h3', null, `节点流（${items.length}）`),
            h('button', { className: 'qa-btn', onClick: reloadAll }, '刷新'),
          ),
          list.loading && items.length === 0
            ? h(Empty, { text: '加载中…' })
            : items.length === 0
              ? h(Empty, { text: '还没有节点流，新建一个从两个接口开始。' })
              : h(
                  'table',
                  { className: 'qa-table' },
                  h(
                    'thead',
                    null,
                    h('tr', null, h('th', null, '编号'), h('th', null, '名称'), h('th', null, '步骤数'), h('th', null, '状态'), h('th', null, '更新时间'), h('th', null, '操作')),
                  ),
                  h(
                    'tbody',
                    null,
                    items.map((scenario) => {
                      const latest = latestByScenario.get(scenario.id)
                      return h(
                        'tr',
                        { key: scenario.id },
                        h('td', { className: 'qa-mono' }, scenario.id),
                        h('td', null, scenario.name, scenario.description ? h('div', { className: 'qa-hint' }, scenario.description) : null),
                        h('td', { className: 'qa-hint' }, `${scenario.steps.length} 个步骤`),
                        h('td', null, h(Badge, { status: scenario.status })),
                        h('td', { className: 'qa-hint' }, nowText(scenario.updatedAt)),
                        h(
                          'td',
                          { className: 'qa-table-actions', style: { flexWrap: 'wrap' } },
                          h('button', { className: 'qa-btn', onClick: () => setEditor({ mode: 'edit', id: scenario.id }) }, '打开编排'),
                          h('button', { className: 'qa-btn', onClick: () => setExecuteTarget(scenario) }, '执行'),
                          latest ? h('button', { className: 'qa-btn', onClick: () => setResultTarget(scenario) }, '查看结果') : null,
                          scenario.status === 'draft' ? h('button', { className: 'qa-btn', onClick: () => { void confirmScenario(scenario) } }, '确认') : null,
                        ),
                      )
                    }),
                  ),
                ),
        ),
        editor
          ? h(ScenarioEditor, {
              scenarioId: editor.mode === 'edit' ? editor.id : null,
              onClose: () => setEditor(null),
              onChanged: reloadAll,
            })
          : null,
        executeTarget
          ? h(ScenarioExecuteDrawer, {
              scenario: executeTarget,
              onClose: () => setExecuteTarget(null),
              onChanged: reloadAll,
              onAsyncStarted,
            })
          : null,
        resultTarget
          ? h(ScenarioResultDrawer, {
              scenario: resultTarget,
              runs: allRuns,
              loading: runs.loading,
              error: runs.error,
              envName,
              onClose: () => setResultTarget(null),
            })
          : null,
      )
    }

    // ---------------------------------------------------------------------
    // 统一工作台 IA：左侧栏只保留一个入口「测试工作台」
    // 主面板 = 顶部模块菜单（含设置） + 模块标题区 + 左侧子菜单（随模块切换）
    // 模块/子菜单显隐由 /qa/api/settings 持久化（testsuite↔functional、api 锁定开启）
    // ---------------------------------------------------------------------

    interface WorkbenchPageDef {
      id: string
      labelKey: string
      /** 直出副标题（不随语言切换），新增页面优先用 subtitleKey。 */
      subtitle?: string
      /** 副标题的 locale key（随语言切换）。 */
      subtitleKey?: string
      /** 页面自带标题区（如依赖图谱），避免 shell 再渲染一遍标题/副标题。 */
      ownHead?: boolean
      /** 实验性功能标记：在侧栏子菜单与页头展示「实验性」标签。 */
      experimental?: boolean
    }

    /** 供 SSR 冒烟与深链预置初始视图：指定模块/子页并临时启用对应模块。 */
    interface WorkbenchInitialView {
      moduleId?: string
      pageId?: string
      settings?: Partial<WorkspaceSettingsData>
    }

    interface WorkbenchGroupDef {
      eyebrow?: string
      title?: string
      items: WorkbenchPageDef[]
    }

    interface WorkbenchModuleDef {
      id: string
      labelKey: string
      groups: WorkbenchGroupDef[]
      /** 缺陷管理：无子菜单，内容整块留白。 */
      blank?: boolean
      /** 设置页：不在顶部菜单显隐开关里，永远显示且排最后。 */
      settings?: boolean
    }

    /** 工作台设置（host 侧 key：functional 表示测试管理；客户端模块 id 做映射）。 */
    interface WorkspaceSettingsData {
      modules: Record<string, boolean>
      submenus: Record<string, boolean>
    }

    /** 与宿主 DEFAULT_WORKSPACE_MODULES 对齐（ADR-0017 修订）：7 个顶部模块默认全部可见。 */
    const DEFAULT_SETTINGS: WorkspaceSettingsData = {
      modules: { functional: true, api: true, web: true, app: true, perf: true, db: true, defect: true },
      submenus: {},
    }

    const moduleHostKey = (moduleId: string): string => (moduleId === 'testsuite' ? 'functional' : moduleId)

    const normalizeSettings = (input: Partial<WorkspaceSettingsData> | null | undefined): WorkspaceSettingsData => {
      const modules: Record<string, boolean> = { ...DEFAULT_SETTINGS.modules, ...(input?.modules ?? {}) }
      modules.functional = true
      modules.api = true
      return { modules, submenus: { ...(input?.submenus ?? {}) } }
    }

    const submenuKey = (moduleId: string, pageId: string): string => `${moduleId}:${pageId}`

    const submenuVisible = (settings: WorkspaceSettingsData, moduleId: string, pageId: string): boolean =>
      settings.submenus[submenuKey(moduleId, pageId)] !== false

    function PlaceholderPage(): JSX.Element {
      return h('div', { className: 'qa-placeholder' }, '这个页面还没有实现，后续版本补齐。')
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

    /* ---------- Web 自动化（web:cases 自动化用例 / web:report 测试报告） ---------- */

    interface WebScript {
      id: string
      name: string
      description: string
      source: string
      headless: boolean
      lastRunId: string | null
      createdAt: string
      updatedAt: string
    }

    interface WebRunStep {
      index: number
      nodeId: string
      name: string
      status: string
      ms: number
      error: string | null
    }

    /** 执行接口的 result（host：{status,steps,error,artifacts,durationMs,browser}）。 */
    interface WebExecuteResult {
      status: string
      steps: Array<{ name: string; status: string; ms: number; error: string | null }>
      error: string | null
      artifacts: string[]
      durationMs: number
      browser: string
    }

    type WebRun = RunRecord & { steps: WebRunStep[]; artifacts: string[] }

    const WEB_DEFAULT_BASE_URL = 'http://127.0.0.1:4173'
    /** 「插入示例」填充的契约示例：与 host 执行器支持的 page/step/assert 约定一致。 */
    const WEB_DEFAULT_SOURCE = [
      'export default async function ({ page, baseUrl, step, assert }) {',
      "  await step('打开首页', async () => { await page.goto(baseUrl + '/') })",
      "  await step('检查标题', async () => { assert((await page.title()).includes('MuSen'), '标题应包含 MuSen') })",
      '}',
    ].join('\n')

    const formatMs = (ms: number | null | undefined): string => {
      if (typeof ms !== 'number' || !Number.isFinite(ms) || ms < 0) return '—'
      return ms >= 1000 ? `${(ms / 1000).toFixed(2)}s` : `${Math.round(ms)}ms`
    }

    const webStatusText = (status: string | null | undefined): string => (status ? runStatusLabel(status) : '未执行')

    const webRunMs = (run: RunRecord): number | null => {
      if (!run.finishedAt) return null
      const ms = new Date(run.finishedAt).getTime() - new Date(run.startedAt).getTime()
      return Number.isFinite(ms) && ms >= 0 ? ms : null
    }

    const webRunDuration = (run: RunRecord): string => {
      const ms = webRunMs(run)
      return ms === null ? '—' : formatMs(ms)
    }

    /** web 运行没有接口名，用 request.url（web://WEB-###）反查脚本名。 */
    const webRunScriptId = (run: RunRecord): string => (run.request?.url ?? '').replace(/^web:\/\//, '')

    const webRunScriptName = (run: RunRecord, scripts: WebScript[]): string => {
      const scriptId = webRunScriptId(run)
      const script = scripts.find((item) => item.id === scriptId)
      return script ? script.name : scriptId || run.id
    }

    /** 证据 URL：<img>/下载链接无法带 x-qa-token，必须把本机令牌拼到 query。 */
    const webArtifactUrl = (runId: string, path: string, token: string): string => {
      const encoded = path
        .split('/')
        .filter((part) => part.length > 0)
        .map((part) => encodeURIComponent(part))
        .join('/')
      return `/qa/api/artifacts/${encodeURIComponent(runId)}/${encoded}?token=${encodeURIComponent(token)}`
    }

    /** 拉取一次 bootstrap 令牌，供截图 / trace 链接使用（call 内部已缓存）。 */
    function useArtifactToken(): string {
      const [token, setToken] = useState('')
      useEffect(() => {
        let alive = true
        call('/qa/api/bootstrap')
          .then((data) => {
            if (alive && data?.token) setToken(String(data.token))
          })
          .catch(() => undefined)
        return () => {
          alive = false
        }
      }, [])
      return token
    }

    const isImageArtifact = (path: string): boolean => /\.(png|jpe?g|webp|gif)$/i.test(path)
    const artifactFileName = (path: string): string => path.split('/').filter((part) => part.length > 0).pop() ?? path
    const artifactCaption = (path: string): string => {
      const name = artifactFileName(path)
      if (name === 'final.png') return '最终截图 final.png'
      if (name === 'failure.png') return '失败截图 failure.png'
      return name
    }

    /** 证据区：截图内联 <img>、trace.zip 等文件给下载链接；token 放 query。 */
    function WebEvidence(props: { runId: string; artifacts: string[]; token: string }): JSX.Element {
      const artifacts = props.artifacts ?? []
      if (artifacts.length === 0) return h(Empty, { text: '本次运行没有生成截图或 trace 证据。' })
      const images = artifacts.filter(isImageArtifact)
      const files = artifacts.filter((path) => !isImageArtifact(path))
      return h(
        'div',
        { className: 'qa-stack' },
        images.length > 0
          ? h(
              'div',
              { className: 'qa-evidence-grid' },
              images.map((path) =>
                h(
                  'div',
                  { key: path, className: 'qa-evidence-item' },
                  h('img', {
                    className: 'qa-evidence-img',
                    src: webArtifactUrl(props.runId, path, props.token),
                    alt: artifactCaption(path),
                  }),
                  h(
                    'div',
                    { className: 'qa-evidence-caption' },
                    h('span', null, artifactCaption(path)),
                    h(
                      'a',
                      {
                        className: 'qa-link',
                        href: webArtifactUrl(props.runId, path, props.token),
                        target: '_blank',
                        rel: 'noreferrer',
                      },
                      '打开原图',
                    ),
                  ),
                ),
              ),
            )
          : null,
        files.length > 0
          ? h(
              'div',
              { className: 'qa-row' },
              files.map((path) =>
                h(
                  'a',
                  {
                    key: path,
                    className: 'qa-btn',
                    href: webArtifactUrl(props.runId, path, props.token),
                    download: artifactFileName(path),
                  },
                  `下载 ${artifactFileName(path)}`,
                ),
              ),
            )
          : null,
        h(
          'div',
          { className: 'qa-hint' },
          '截图与 trace.zip 等证据由执行器生成；图片直接内联预览，trace 等文件点击下载。',
        ),
      )
    }

    function WebStepsTable(props: { steps: WebRunStep[] }): JSX.Element {
      if (props.steps.length === 0) return h(Empty, { text: '没有步骤记录。' })
      return h(
        'table',
        { className: 'qa-table' },
        h(
          'thead',
          null,
          h('tr', null, ['步骤', '名称', '状态', '耗时', '错误'].map((label) => h('th', { key: label }, label))),
        ),
        h(
          'tbody',
          null,
          props.steps.map((step) =>
            h(
              'tr',
              { key: `${step.index}-${step.nodeId}` },
              h('td', null, h('span', { className: 'qa-mono' }, step.nodeId ?? `N${step.index + 1}`)),
              h('td', null, step.name),
              h('td', null, h(Badge, { status: step.status })),
              h('td', null, h('span', { className: 'qa-mono' }, formatMs(step.ms))),
              h('td', { className: 'qa-break' }, step.error ?? '—'),
            ),
          ),
        ),
      )
    }

    /** 新建 / 查看 / 编辑脚本抽屉：表单字段与 host webScriptCreate/Patch 对齐。 */
    function WebScriptDrawer(props: {
      scriptId: string | null
      readOnly: boolean
      onClose: () => void
      onEdit: () => void
      onSaved: () => void
      onExecute: (script: WebScript) => void
    }): JSX.Element {
      const isCreate = props.scriptId === null
      const detail = useLoad<{ item: WebScript }>(
        () => (props.scriptId ? call(`/qa/api/webscripts/${props.scriptId}`) : Promise.resolve(null)),
        [props.scriptId],
      )
      const script = detail.data?.item ?? null
      const [name, setName] = useState('')
      const [description, setDescription] = useState('')
      const [headless, setHeadless] = useState(true)
      const [source, setSource] = useState('')
      const [initialized, setInitialized] = useState(isCreate)
      const [busy, setBusy] = useState(false)
      const [error, setError] = useState<string | null>(null)

      useEffect(() => {
        if (initialized || !script) return
        setName(script.name)
        setDescription(script.description)
        setHeadless(script.headless)
        setSource(script.source)
        setInitialized(true)
      }, [initialized, script])

      const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({})
      const save = async (): Promise<void> => {
        const errs: Record<string, string> = {}
        if (!name.trim()) errs.name = '请填写脚本名称'
        if (!source.trim()) errs.source = '请填写脚本源码'
        setFieldErrors(errs)
        if (Object.keys(errs).length > 0) return
        setBusy(true)
        setError(null)
        try {
          const payload = JSON.stringify({ name: name.trim(), description: description.trim(), source, headless })
          if (isCreate) await call('/qa/api/webscripts', { method: 'POST', body: payload })
          else await call(`/qa/api/webscripts/${props.scriptId as string}`, { method: 'PATCH', body: payload })
          props.onSaved()
          props.onClose()
        } catch (err) {
          setError(err instanceof Error ? err.message : String(err))
        } finally {
          setBusy(false)
        }
      }

      const readOnlyView = props.readOnly && !isCreate

      const form = h(
        'div',
        { className: 'qa-stack' },
        h(
          Field,
          { label: '脚本名称' },
          h('input', {
            className: `qa-input${fieldErrors.name ? ' qa-input-err' : ''}`,
            value: name,
            placeholder: '例如：首页冒烟巡检',
            onChange: (event) => { setName(event.target.value); setFieldErrors((p) => ({ ...p, name: '' })) },
          }),
          fieldErrors.name ? h('div', { className: 'qa-field-err' }, fieldErrors.name) : null,
        ),
        h(
          Field,
          { label: '脚本描述' },
          h('input', {
            value: description,
            placeholder: '可选：说明这个脚本覆盖什么场景',
            onChange: (event) => setDescription(event.target.value),
          }),
        ),
        h(
          'label',
          { className: 'qa-check' },
          h('input', { type: 'checkbox', checked: headless, onChange: (event) => setHeadless(event.target.checked) }),
          '无头模式执行（headless）',
        ),
        h(
          Field,
          { label: '脚本源码（TypeScript）' },
          h(
            'div',
            { className: 'qa-web-editor-meta' },
            h('span', { className: 'qa-hint' }, '可用 page、baseUrl、step、assert；执行默认 headless、超时 60s。'),
            h('button', { type: 'button', className: 'qa-btn', onClick: () => setSource(WEB_DEFAULT_SOURCE) }, '插入示例'),
          ),
          h('textarea', {
            className: 'qa-web-editor',
            value: source,
            spellCheck: false,
            placeholder: WEB_DEFAULT_SOURCE,
            onChange: (event: React.ChangeEvent<HTMLTextAreaElement>) => setSource(event.target.value),
          }),
        ),
      )

      const readOnlyBody = h(
        React.Fragment,
        null,
        h(
          DrawerSection,
          { title: '基本信息' },
          h(
            'dl',
            { className: 'qa-kv' },
            h(Kv, { label: '脚本 ID' }, h('span', { className: 'qa-mono' }, script ? script.id : String(props.scriptId))),
            h(Kv, { label: '名称' }, script ? script.name : '—'),
            h(Kv, { label: '描述' }, script && script.description ? script.description : '—'),
            h(Kv, { label: '执行模式' }, script ? (script.headless ? 'Headless（无头）' : '有头模式') : '—'),
            h(Kv, { label: '最近执行' }, script && script.lastRunId ? script.lastRunId : '未执行'),
            h(Kv, { label: '更新时间' }, script ? nowText(script.updatedAt) : '—'),
          ),
        ),
        h(
          DrawerSection,
          { title: '脚本源码' },
          h('pre', { className: 'qa-code', style: { maxHeight: 420 } }, script ? script.source : ''),
        ),
        h(
          'div',
          { className: 'qa-hint' },
          '执行时自动启动无头浏览器（默认超时 60 秒），页面截图与操作轨迹会完整保存至测试报告。',
        ),
      )

      return h(
        Drawer,
        {
          title: isCreate ? '新建脚本' : `脚本详情 ${props.scriptId as string}`,
          subtitle: script ? script.name : '用 Playwright 脚本维护 Web 自动化步骤',
          wide: true,
          headerExtra: readOnlyView
            ? h('button', { type: 'button', className: 'qa-btn', onClick: props.onEdit }, '编辑')
            : null,
          onClose: props.onClose,
        },
        h(ErrorBanner, { error: detail.error }),
        h(ErrorBanner, { error }),
        readOnlyView
          ? !script
            ? h(Empty, { text: detail.loading ? '加载中…' : '加载不到脚本。' })
            : readOnlyBody
          : !isCreate && !initialized
            ? h(Empty, { text: detail.loading ? '加载中…' : '加载不到脚本。' })
            : h(
                React.Fragment,
                null,
                form,
                h('div', { className: 'qa-hint' }, '保存后可在列表中执行；执行记录会写入「测试报告」。'),
                h(
                  'div',
                  { className: 'qa-form-actions' },
                  h('button', { type: 'button', className: 'qa-btn', onClick: props.onClose, disabled: busy }, '取消'),
                  h(
                    'button',
                    { type: 'button', className: 'qa-btn qa-btn-primary', onClick: () => void save(), disabled: busy },
                    busy ? '保存中…' : '保存',
                  ),
                ),
              ),
        readOnlyView && script
          ? h(
              'div',
              { className: 'qa-form-actions' },
              h('button', { type: 'button', className: 'qa-btn', onClick: props.onClose }, '关闭'),
              h(
                'button',
                { type: 'button', className: 'qa-btn qa-btn-primary', onClick: () => props.onExecute(script) },
                '执行脚本',
              ),
            )
          : null,
      )
    }

    /** 执行抽屉：选择环境 / 手填 baseUrl，内联展示结果、步骤与证据，并提示已写入运行记录。 */
    function WebExecuteDrawer(props: {
      script: WebScript
      environments: EnvItem[]
      onClose: () => void
      onFinished: () => void
      /** 后台执行 202 返回后把新 run 交给报告页运行列表并关闭抽屉。 */
      onAsyncStarted: (run: WebRun) => void
    }): JSX.Element {
      const token = useArtifactToken()
      const [environmentId, setEnvironmentId] = useState(props.environments[0]?.id ?? '')
      const [baseUrl, setBaseUrl] = useState(props.environments.length === 0 ? WEB_DEFAULT_BASE_URL : '')
      const [background, setBackground] = useState(false)
      const [busy, setBusy] = useState(false)
      const [error, setError] = useState<string | null>(null)
      const [run, setRun] = useState<WebRun | null>(null)
      const [result, setResult] = useState<WebExecuteResult | null>(null)
      const selectedEnv = props.environments.find((env) => env.id === environmentId) ?? null

      const execute = async (): Promise<void> => {
        setBusy(true)
        setError(null)
        try {
          const body: Record<string, unknown> = { timeoutMs: 60_000 }
          if (environmentId) body.environmentId = environmentId
          if (!environmentId) body.baseUrl = baseUrl.trim() || WEB_DEFAULT_BASE_URL
          const data = await call(`/qa/api/webscripts/${props.script.id}/execute${background ? '?async=1' : ''}`, {
            method: 'POST',
            body: JSON.stringify(body),
          })
          if (background) {
            // 202 立即返回 queued 运行：交给「测试报告」后台列表统一轮询 / 取消。
            props.onAsyncStarted((data?.run ?? null) as WebRun)
            props.onClose()
            return
          }
          setRun((data?.run ?? null) as WebRun | null)
          setResult((data?.result ?? null) as WebExecuteResult | null)
          props.onFinished()
        } catch (err) {
          setError(err instanceof Error ? err.message : String(err))
        } finally {
          setBusy(false)
        }
      }

      const params = h(
        'div',
        { className: 'qa-stack' },
        props.environments.length > 0
          ? h(
              Field,
              { label: '测试环境' },
              h(
                QaSelect,
                {
                  className: 'qa-select',
                  value: environmentId,
                  onChange: (event: React.ChangeEvent<HTMLSelectElement>) => setEnvironmentId(event.target.value),
                },
                h('option', { value: '' }, '不使用环境（手填 baseUrl）'),
                props.environments.map((env) =>
                  h('option', { key: env.id, value: env.id }, `${env.name}（${env.baseUrl}）`),
                ),
              ),
            )
          : h('div', { className: 'qa-hint' }, '没有可选测试环境，请手填回环 baseUrl（例如 http://127.0.0.1:4173）。'),
        environmentId === ''
          ? h(
              Field,
              { label: 'baseUrl（仅允许回环地址）' },
              h('input', {
                value: baseUrl,
                placeholder: WEB_DEFAULT_BASE_URL,
                onChange: (event) => setBaseUrl(event.target.value),
              }),
            )
          : h(
              'div',
              { className: 'qa-hint' },
              `将使用环境 ${selectedEnv ? selectedEnv.name : ''} 的 baseUrl：${selectedEnv ? selectedEnv.baseUrl : ''}`,
            ),
        h(
          'label',
          { className: 'qa-check' },
          h('input', {
            type: 'checkbox',
            checked: background,
            onChange: (event: React.ChangeEvent<HTMLInputElement>) => setBackground(event.target.checked),
          }),
          '后台执行（可离开此页）',
        ),
        background
          ? h('div', { className: 'qa-hint' }, '勾选后立即返回「自动化用例」，运行在后台排队/执行；可在「测试报告」查看进度或取消。')
          : h('div', { className: 'qa-hint' }, '不勾选为同步执行：需要停留在此抽屉等待 Playwright 结果。'),
        h(
          'div',
          { className: 'qa-form-actions' },
          h(
            'button',
            { type: 'button', className: 'qa-btn qa-btn-primary', onClick: () => void execute(), disabled: busy },
            busy ? (background ? '启动中…' : '执行中…') : background ? '后台执行' : '开始执行',
          ),
        ),
      )

      const outcome = run && result
        ? h(
            React.Fragment,
            null,
            h(
              DrawerSection,
              { title: '执行结果' },
              h(
                'div',
                { className: 'qa-run-summary' },
                h(Badge, { status: result.status }),
                h('span', { className: 'qa-hint' }, '耗时 ', h('span', { className: 'qa-mono' }, formatMs(result.durationMs))),
                h('span', { className: 'qa-hint' }, '浏览器 ', h('span', { className: 'qa-mono' }, result.browser || '—')),
                h('span', { className: 'qa-hint' }, '运行记录 ', h('span', { className: 'qa-mono' }, run.id)),
              ),
              result.error ? h('div', { className: 'qa-error' }, result.error) : null,
              h('div', { className: 'qa-hint' }, `本次执行已写入运行记录 ${run.id}，可在「测试报告」查看。`),
            ),
            h(DrawerSection, { title: '执行步骤' }, h(WebStepsTable, { steps: run.steps ?? [] })),
            h(
              DrawerSection,
              { title: '执行证据' },
              h(WebEvidence, { runId: run.id, artifacts: run.artifacts ?? result.artifacts ?? [], token }),
            ),
          )
        : null

      return h(
        Drawer,
        {
          title: '执行脚本',
          subtitle: `${props.script.id} · ${props.script.name}`,
          wide: true,
          onClose: props.onClose,
        },
        h(ErrorBanner, { error }),
        h(
          DrawerSection,
          { title: busy ? '执行中…' : '执行参数' },
          busy
            ? h('div', { className: 'qa-hint' }, '正在启动 Playwright 执行脚本，默认超时 60s，请稍候…')
            : params,
        ),
        outcome,
      )
    }

    /** 「自动化用例」页：脚本列表 + 新建/查看/编辑 + 执行抽屉。 */
    function WebCasesPage(): JSX.Element {
      const scriptsQuery = useLoad<{ items: WebScript[] }>(() => call('/qa/api/webscripts?limit=100'), [])
      const runsQuery = useLoad<{ items: RunRecord[] }>(() => call('/qa/api/runs?kind=web&limit=100'), [])
      const envsQuery = useLoad<{ items: EnvItem[] }>(() => call('/qa/api/environments'), [])
      const [editor, setEditor] = useState<{ scriptId: string | null; readOnly: boolean } | null>(null)
      usePageAction('web:new-script', () => setEditor({ scriptId: null, readOnly: false }))
      const [execScript, setExecScript] = useState<WebScript | null>(null)
      /** 后台执行启动后的提示：报告页会轮询同一运行，这里只提示入口。 */
      const [bgNotice, setBgNotice] = useState<string | null>(null)
      const scripts = scriptsQuery.data?.items ?? []
      const environments = envsQuery.data?.items ?? []
      // host 已支持 kind 过滤；再在前端兜底过滤，兼容旧 host。
      const webRuns = (runsQuery.data?.items ?? []).filter((item) => item.kind === 'web')
      const refresh = (): void => {
        scriptsQuery.reload()
        runsQuery.reload()
        envsQuery.reload()
      }
      const lastRunOf = (script: WebScript): RunRecord | null =>
        webRuns.find((item) => item.id === script.lastRunId) ??
        webRuns.find((item) => webRunScriptId(item) === script.id) ??
        null
      /** 列表里有排队/执行中的 Web 运行就每 2s 刷新，结束后自动停止。 */
      useAutoRefresh(webRuns.some((item) => isRunActive(item.status)), runsQuery.reload, 2000)

      const list = scriptsQuery.loading
        ? h('div', { className: 'qa-empty' }, '加载中…')
        : scriptsQuery.error
          ? h(ErrorBanner, { error: scriptsQuery.error })
          : scripts.length === 0
            ? h(Empty, { text: '还没有 Web 脚本，点击「新建脚本」创建第一个。' })
            : h(
                'div',
                { className: 'qa-web-list' },
                scripts.map((script) => {
                  const lastRun = lastRunOf(script)
                  return h(
                    'div',
                    { key: script.id, className: 'qa-web-row' },
                    h(
                      'div',
                      { className: 'qa-web-row-top' },
                      h(
                        'div',
                        { className: 'qa-web-main' },
                        h(
                          'div',
                          { className: 'qa-web-line' },
                          h('span', { className: 'qa-web-name' }, script.name),
                          lastRun
                            ? h(Badge, { status: lastRun.status })
                            : h('span', { className: 'qa-badge qa-badge-deprecated' }, '未执行'),
                          h('span', { className: 'qa-mono' }, script.id),
                        ),
                        script.description ? h('div', { className: 'qa-web-desc' }, script.description) : null,
                        h(
                          'div',
                          { className: 'qa-web-meta' },
                          h('span', null, `最近执行：${lastRun ? `${lastRun.id} · ${nowText(lastRun.startedAt)}` : '未执行'}`),
                          h('span', null, `更新时间：${nowText(script.updatedAt)}`),
                          h('span', null, script.headless ? 'Headless' : '有头模式'),
                        ),
                      ),
                      h(
                        'div',
                        { className: 'qa-web-actions' },
                        h(
                          'button',
                          {
                            type: 'button',
                            className: 'qa-link',
                            onClick: () => setEditor({ scriptId: script.id, readOnly: true }),
                          },
                          '查看',
                        ),
                        h(
                          'button',
                          {
                            type: 'button',
                            className: 'qa-link',
                            onClick: () => setEditor({ scriptId: script.id, readOnly: false }),
                          },
                          '编辑',
                        ),
                        h(
                          'button',
                          { type: 'button', className: 'qa-btn qa-btn-primary', onClick: () => setExecScript(script) },
                          '执行',
                        ),
                      ),
                    ),
                  )
                }),
              )

      return h(
        React.Fragment,
        null,
        h(
          'div',
          { className: 'qa-head' },
          h(
            'div',
            { className: 'qa-hint' },
            '脚本以 TypeScript 保存并支持一键回放，执行截图与日志会自动归档至「测试报告」。',
          ),
          h(
            'div',
            { className: 'qa-row' },
            h('button', { type: 'button', className: 'qa-btn', onClick: refresh, disabled: scriptsQuery.loading }, '刷新'),
            h(
              'button',
              {
                type: 'button',
                className: 'qa-btn',
                onClick: () => {
                  void startTestModeAiTask(buildWebScriptAiTask(scripts.length)).catch((err: unknown) =>
                    setBgNotice(err instanceof Error ? err.message : String(err)),
                  )
                },
                title: '新开测试模式会话并预填脚本生成提示词，确认后发送',
              },
              'AI 生成脚本',
            ),
            h(
              'button',
              {
                type: 'button',
                className: 'qa-btn qa-btn-primary',
                onClick: () => setEditor({ scriptId: null, readOnly: false }),
              },
              '新建脚本',
            ),
          ),
        ),
        h(ErrorBanner, { error: runsQuery.error || envsQuery.error }),
        bgNotice ? h('div', { className: 'qa-run-live-notice', style: { margin: '0 0 12px' } }, bgNotice) : null,
        h(
          'div',
          { className: 'qa-panel' },
          h(
            'div',
            { className: 'qa-panel-head' },
            h('h3', null, '脚本列表'),
            h('span', { className: 'qa-hint' }, `共 ${scripts.length} 个脚本 · ${webRuns.length} 条 Web 执行记录`),
          ),
          list,
        ),
        editor
          ? h(WebScriptDrawer, {
              scriptId: editor.scriptId,
              readOnly: editor.readOnly,
              onClose: () => setEditor(null),
              onEdit: () => setEditor((prev) => (prev ? { ...prev, readOnly: false } : prev)),
              onSaved: refresh,
              onExecute: (script) => {
                setEditor(null)
                setExecScript(script)
              },
            })
          : null,
        execScript
          ? h(WebExecuteDrawer, {
              script: execScript,
              environments,
              onClose: () => setExecScript(null),
              onFinished: refresh,
              onAsyncStarted: (run) => {
                setBgNotice(`已在后台开始执行 ${run.id}，可到「测试报告」查看进度或取消。`)
                refresh()
              },
            })
          : null,
      )
    }

    /** 运行详情抽屉：错误、逐步骤、证据（截图内联 / trace 下载）。 */
    function WebRunDrawer(props: { runId: string; token: string; onClose: () => void }): JSX.Element {
      const detail = useLoad<{ item: WebRun }>(() => call(`/qa/api/runs/${props.runId}`), [props.runId])
      const run = detail.data?.item ?? null
      return h(
        Drawer,
        {
          title: `运行详情 ${props.runId}`,
          subtitle: run ? run.request.url : undefined,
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
                { title: '运行信息' },
                h(
                  'dl',
                  { className: 'qa-kv' },
                  h(Kv, { label: '运行编号' }, h('span', { className: 'qa-mono' }, run.id)),
                  h(Kv, { label: '脚本地址' }, h('span', { className: 'qa-mono' }, run.request.url)),
                  h(Kv, { label: '状态' }, webStatusText(run.status)),
                  h(Kv, { label: '耗时' }, webRunDuration(run)),
                  h(Kv, { label: '开始时间' }, nowText(run.startedAt)),
                  h(Kv, { label: '结束时间' }, nowText(run.finishedAt ?? undefined)),
                ),
                run.error ? h('div', { className: 'qa-error' }, run.error) : null,
              ),
              h(DrawerSection, { title: '执行步骤' }, h(WebStepsTable, { steps: run.steps ?? [] })),
              h(
                DrawerSection,
                { title: '执行证据' },
                h(WebEvidence, { runId: run.id, artifacts: run.artifacts ?? [], token: props.token }),
              ),
            ),
      )
    }

    /** 「测试报告」页：kind=web 运行列表 + 通过率 KPI + 运行详情抽屉。 */
    function WebReportPage(): JSX.Element {
      const runsQuery = useLoad<{ items: RunRecord[] }>(() => call('/qa/api/runs?kind=web&limit=100'), [])
      const scriptsQuery = useLoad<{ items: WebScript[] }>(() => call('/qa/api/webscripts?limit=100'), [])
      const token = useArtifactToken()
      const [detailId, setDetailId] = useState<string | null>(null)
      /** 取消后的即时终态，先更新行再等列表刷新。 */
      const [runOverrides, setRunOverrides] = useState<Record<string, RunRecord>>({})
      const [cancelError, setCancelError] = useState<string | null>(null)
      const runs = (runsQuery.data?.items ?? [])
        .filter((item) => item.kind === 'web')
        .map((item) => runOverrides[item.id] ?? item)
      const scripts = scriptsQuery.data?.items ?? []
      const settled = runs.filter((item) => item.status === 'passed' || item.status === 'failed' || item.status === 'error')
      const passed = settled.filter((item) => item.status === 'passed').length
      const failed = settled.filter((item) => item.status === 'failed' || item.status === 'error').length
      const passRate = settled.length > 0 ? `${Math.round((passed / settled.length) * 100)}%` : '—'
      const lastRun = runs[0] ?? null
      /** 存在排队中/执行中的 Web 运行，每 2s 自动刷新列表；全部结束后停止。 */
      useAutoRefresh(runs.some((item) => isRunActive(item.status)), runsQuery.reload, 2000)
      /** 同时在 1.5s 粒度轮询单条运行，逐步骤结果填充后立即反映到列表和详情。 */
      const activeRunIds = runs.filter((item) => isRunActive(item.status)).map((item) => item.id)
      const [pollNotice, setPollNotice] = useState<string | null>(null)
      useRunPolling(activeRunIds, (run) => setRunOverrides((prev) => ({ ...prev, [run.id]: run })), {
        intervalMs: 1500,
        timeoutMs: 300000,
        onTimeout: () => setPollNotice('轮询超时，可点击「刷新」查看最新结果'),
      })
      const applyCanceled = (run: RunRecord): void => {
        setCancelError(null)
        setPollNotice(null)
        setRunOverrides((prev) => ({ ...prev, [run.id]: run }))
        runsQuery.reload()
      }

      const table = runsQuery.loading
        ? h('div', { className: 'qa-empty' }, '加载中…')
        : runsQuery.error
          ? h(ErrorBanner, { error: runsQuery.error })
          : runs.length === 0
            ? h(Empty, { text: '还没有 Web 运行记录，先在「自动化用例」中执行脚本。' })
            : h(
                'table',
                { className: 'qa-table' },
                h(
                  'thead',
                  null,
                  h(
                    'tr',
                    null,
                    ['运行编号', '脚本', '状态', '耗时', '开始时间', '操作'].map((label) => h('th', { key: label }, label)),
                  ),
                ),
                h(
                  'tbody',
                  null,
                  runs.map((run) =>
                    h(
                      'tr',
                      { key: run.id },
                      h('td', null, h('span', { className: 'qa-mono' }, run.id)),
                      h(
                        'td',
                        null,
                        h('div', null, h('div', null, webRunScriptName(run, scripts))),
                        h('div', { className: 'qa-mono' }, webRunScriptId(run)),
                      ),
                      h('td', null, h(Badge, { status: run.status })),
                      h('td', null, webRunDuration(run)),
                      h('td', null, nowText(run.startedAt)),
                      h(
                        'td',
                        null,
                        h(
                          'div',
                          { className: 'qa-table-actions' },
                          h(
                            'button',
                            { type: 'button', className: 'qa-link', onClick: () => setDetailId(run.id) },
                            '查看',
                          ),
                          isRunActive(run.status) ? h(RunCancelButton, { runId: run.id, onCanceled: applyCanceled, onError: setCancelError }) : null,
                        ),
                      ),
                    ),
                  ),
                ),
              )

      return h(
        React.Fragment,
        null,
        h(
          'div',
          { className: 'qa-head' },
          h('div', { className: 'qa-hint' }, 'Web 脚本的运行记录与证据；点「查看」可预览截图与 trace。'),
        ),
        h(
          'div',
          { className: 'qa-grid' },
          h(StatCard, { label: '通过率', value: passRate, hint: `通过 ${passed} / 共 ${runs.length} 次` }),
          h(StatCard, { label: '运行总数', value: runs.length, hint: '最近 100 条运行中的 Web 记录' }),
          h(StatCard, { label: '失败与错误', value: failed, hint: '打开详情查看步骤与证据' }),
          h(StatCard, {
            label: '最近执行',
            value: lastRun ? runStatusLabel(lastRun.status) : '—',
            hint: lastRun ? nowText(lastRun.startedAt) : '暂无运行',
          }),
        ),
        cancelError ? h(ErrorBanner, { error: cancelError }) : null,
        h(
          'div',
          { className: 'qa-panel' },
          h(
            'div',
            { className: 'qa-panel-head' },
            h('h3', null, 'Web 运行记录'),
            h(
              'div',
              { className: 'qa-table-actions' },
              runs.some((item) => isRunActive(item.status)) ? h('span', { className: 'qa-run-poll-note' }, '自动刷新中…') : null,
              h('span', { className: 'qa-hint' }, `共 ${runs.length} 条 · 支持后台执行与取消`),
              h(
                'button',
                { className: 'qa-btn', onClick: () => { setPollNotice(null); runsQuery.reload() } },
                '刷新',
              ),
            ),
          ),
          pollNotice ? h('div', { className: 'qa-hint', style: { padding: '0 16px 10px' } }, pollNotice) : null,
          table,
        ),
        detailId ? h(WebRunDrawer, { runId: detailId, token, onClose: () => setDetailId(null) }) : null,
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

    /** 最近 N 天（含今天，默认 7）按 startedAt 日期分组的回放次数。 */
    function buildWeekTrend(items: RunItem[], spanDays = 7): TrendDay[] {
      const days: TrendDay[] = []
      const today = new Date()
      today.setHours(0, 0, 0, 0)
      for (let offset = spanDays - 1; offset >= 0; offset -= 1) {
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
        else if (item.status === 'failed' || item.status === 'error') bucket.failed += 1
      }
      return days
    }

    /** 回放趋势面板：按日堆叠通过/失败，接口概览与 Web 概览共用。 */
    function RunTrendPanel(props: { title: string; days: TrendDay[]; loading: boolean; emptyText: string; spanDays: number }): JSX.Element {
      const { days, loading } = props
      const trendTotal = days.reduce((sum, day) => sum + day.passed + day.failed, 0)
      const trendMax = Math.max(1, ...days.map((day) => day.passed + day.failed))
      return h(
        'div',
        { className: 'qa-panel' },
        h('div', { className: 'qa-panel-head' }, h('h3', null, props.title), h('span', { className: 'qa-hint' }, '按开始日期统计')),
        loading
          ? h(Empty, { text: '加载中…' })
          : trendTotal === 0
            ? h(Empty, { text: props.emptyText })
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
      )
    }

    /** 结果分布 donut：通过/失败占比，接口概览与 Web 概览共用。 */
    function ResultDonutPanel(props: { title: string; total: number; passed: number; failed: number; loading: boolean; emptyText: string; unitLabel?: string }): JSX.Element {
      const { total, passed, failed } = props
      const passRatio = total > 0 ? passed / total : 0
      const failRatio = total > 0 ? failed / total : 0
      const donutRadius = 44
      const donutCircumference = 2 * Math.PI * donutRadius
      return h(
        'div',
        { className: 'qa-panel' },
        h('div', { className: 'qa-panel-head' }, h('h3', null, props.title), h('span', { className: 'qa-hint' }, '通过率 = 通过 ÷ (通过+失败)')),
        props.loading
          ? h(Empty, { text: '加载中…' })
          : total === 0
            ? h(Empty, { text: props.emptyText })
            : h(
                'div',
                { className: 'qa-donut-body' },
                h(
                  'svg',
                  { width: 132, height: 132, viewBox: '0 0 132 132', role: 'img', 'aria-label': props.title },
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
                  h('text', { x: 66, y: 64, textAnchor: 'middle', fontSize: 22, fontWeight: 600, fill: '#1f2328' }, String(total)),
                  h('text', { x: 66, y: 82, textAnchor: 'middle', fontSize: 11, fill: '#6b7280' }, props.unitLabel ?? '已完成回放'),
                ),
                h(
                  'div',
                  { className: 'qa-donut-legend' },
                  h('span', { className: 'qa-legend-item' }, h('span', { className: 'qa-legend-dot qa-legend-dot-pass' }), `通过 ${passed}`),
                  h('span', { className: 'qa-legend-item' }, h('span', { className: 'qa-legend-dot qa-legend-dot-fail' }), `失败 ${failed}`),
                  h('div', { className: 'qa-hint' }, `通过率 ${(passRatio * 100).toFixed(1)}%`),
                ),
              ),
      )
    }

    function ApiOverviewPage(): JSX.Element {
      const overview = useLoad<OverviewData>(() => call('/qa/api/overview'), [])
      const runs = useLoad<{ items: RunItem[] }>(() => call('/qa/api/runs?limit=100'), [])
      const apis = useLoad<{ items: ApiItem[] }>(() => call('/qa/api/interfaces'), [])
      const envs = useLoad<{ items: EnvItem[] }>(() => call('/qa/api/environments'), [])
      const deps = useLoad<{ nodes?: unknown[]; relations?: unknown[]; mappings?: unknown[] }>(() => call('/qa/api/dependencies'), [])
      const [progressRunId, setProgressRunId] = useState<string | null>(null)
      const [rangeDays, setRangeDays] = useState(7)
      const [envFilter, setEnvFilter] = useState('')
      const [showFlow, setShowFlow] = useState(true)
      const counts = overview.data?.counts
      const items = runs.data?.items ?? []
      const envItems = envs.data?.items ?? []
      // 排队中/执行中还没有最终结果、已取消没有结论，都不参与通过率、趋势与环形图的统计。
      const finished = items.filter((item) => !isRunActive(item.status))
      const allSettled = finished.filter((item) => item.status === 'passed' || item.status === 'failed' || item.status === 'error')
      // 环境下拉只影响执行类指标（趋势 / 分布 / 通过率），接口数量与依赖关系仍是当前总量。
      const scopedSettled = envFilter ? allSettled.filter((item) => item.environmentId === envFilter) : allSettled
      const days = buildWeekTrend(scopedSettled, rangeDays)
      const rangeKeys = new Set(days.map((day) => day.key))
      const inRange = (run: RunItem): boolean => rangeKeys.has(dayKey(new Date(run.startedAt)))
      const settled = scopedSettled.filter(inRange)
      const passed = settled.filter((item) => item.status === 'passed').length
      const failed = settled.length - passed
      const passRate = settled.length > 0 ? ((passed / settled.length) * 100).toFixed(1) + '%' : '—'
      const trendTotal = days.reduce((sum, day) => sum + day.passed + day.failed, 0)
      const trendMax = Math.max(1, ...days.map((day) => day.passed + day.failed))
      const passRatio = settled.length > 0 ? passed / settled.length : 0
      const failRatio = settled.length > 0 ? failed / settled.length : 0
      const donutRadius = 44
      const donutCircumference = 2 * Math.PI * donutRadius
      const apiMap = new Map((apis.data?.items ?? []).map((api) => [api.id, api]))
      const activity = items.slice(0, 10)
      const activeRuns = items.filter((item) => isRunActive(item.status))
      const envName = new Map(envItems.map((env) => [env.id, env.name]))
      const envBuckets = new Map<string, { total: number; passed: number; ms: number }>()
      for (const run of allSettled) {
        const envId = run.environmentId ?? ''
        if (!envId) continue
        const bucket = envBuckets.get(envId) ?? { total: 0, passed: 0, ms: 0 }
        bucket.total += 1
        if (run.status === 'passed') bucket.passed += 1
        bucket.ms += Number(run.response?.ms ?? 0)
        envBuckets.set(envId, bucket)
      }
      const envStats = [...envBuckets.entries()]
        .map(([envId, bucket]) => ({
          envId,
          name: envName.get(envId) ?? envId,
          total: bucket.total,
          passRate: bucket.total > 0 ? ((bucket.passed / bucket.total) * 100).toFixed(1) + '%' : '—',
          avgMs: bucket.total > 0 ? Math.round(bucket.ms / bucket.total) : 0,
        }))
        .sort((a, b) => b.total - a.total)
      useAutoRefresh(items.some((item) => isRunActive(item.status)), runs.reload, 3000)
      const refreshAll = (): void => {
        overview.reload()
        runs.reload()
        apis.reload()
        envs.reload()
        deps.reload()
      }
      const depCount = deps.data ? ((deps.data.relations ?? []).length || (deps.data.mappings ?? []).length) : null
      const runName = (run: RunItem): string => {
        const api = run.interfaceId ? apiMap.get(run.interfaceId) : undefined
        if (api) return api.id + ' ' + api.method + ' ' + api.path
        const url = run.request?.url ?? ''
        if (url.startsWith('scenario://')) return run.id + ' 节点流 ' + url.slice('scenario://'.length)
        if (url.startsWith('web://')) return run.id + ' Web 用例 ' + url.slice('web://'.length)
        return url ? (run.id + ' ' + (run.request?.method ?? '') + ' ' + url).trim() : run.id
      }
      const runKindLabel = (run: RunItem): string => (run.kind === 'scenario' ? '节点流' : run.kind === 'web' ? 'Web 用例' : '接口调试')
      const stepAction = (label: string, onClick: () => void, primary?: boolean): JSX.Element =>
        h(QaButton, { size: 'sm', variant: primary ? 'primary' : 'default', onClick }, label)
      return h(
        'div',
        { className: 'qa-stack' },
        h(ErrorBanner, { error: overview.error ?? runs.error ?? apis.error ?? deps.error }),
        h(PageHead, {
          title: '快速开始',
          subtitle: '从常用接口测试步骤快速上手，或在下方查看执行趋势、通过率与环境表现。',
          actions: [
            h(QaSeg, {
              key: 'range',
              value: String(rangeDays),
              items: [
                { value: '7', label: '近 7 天' },
                { value: '14', label: '近 14 天' },
                { value: '30', label: '近 30 天' },
              ],
              onChange: (value: string) => setRangeDays(Number(value)),
            }),
            h(QaSelect, {
              key: 'env',
              className: 'qa-select',
              value: envFilter,
              onChange: (event: React.ChangeEvent<HTMLSelectElement>) => setEnvFilter(event.target.value),
              'aria-label': '按测试环境筛选执行指标',
              title: '按测试环境筛选执行次数、通过率与趋势',
            }, h('option', { value: '' }, '全部测试环境'), envItems.map((env) => h('option', { key: env.id, value: env.id }, env.id + ' ' + env.name))),
            h(QaButton, { key: 'refresh', size: 'sm', onClick: refreshAll, title: '重新拉取概览、运行、接口与环境' }, '刷新'),
          ],
        }),
        h(QuickStartGrid, {
          subtitle: '首次使用，从导入接口文档开始。',
          cards: [
            { title: '导入接口文档', desc: '上传本地文件或粘贴在线文档地址，由 AI 解析登记。', cta: '导入文档', onClick: () => requestPageAction('api', 'interfaces', 'api:import') },
            { title: '配置测试环境', desc: '维护请求基础地址 baseUrl、环境变量与密钥。', cta: '配置测试环境', onClick: () => navigateWorkbench('api', 'environments') },
            { title: '分析接口依赖', desc: '查看接口间的响应字段到请求参数传递关系。', cta: '解析依赖图谱', onClick: () => navigateWorkbench('api', 'dependency-graph') },
            { title: '生成测试用例', desc: '选择单个接口或跨接口业务流程生成自动化用例。', cta: '生成单接口用例', extraAction: { label: '盘点业务流', onClick: () => navigateWorkbench('api', 'business-flows') }, onClick: () => navigateWorkbench('api', 'interfaces') },
            { title: '查看结果报告', desc: '选择环境运行用例，逐步核对断言结果与趋势报告。', cta: '运行用例', extraAction: { label: '查看测试报告', onClick: () => navigateWorkbench('api', 'reports') }, onClick: () => navigateWorkbench('api', 'cases') },
          ],
        }),
        h('h2', { className: 'qa-section-heading' }, '测试概览'),
        h(
          'div',
          { className: 'qa-grid' },
          h(StatCard, { label: '接口数量', value: counts ? counts.interfaces : '—', hint: '已登记的接口' }),
          h(StatCard, { label: '自动化用例', value: counts ? counts.cases : '—', hint: '已生成的接口/节点流用例' }),
          h(StatCard, { label: '执行次数', value: settled.length, hint: '最近 ' + rangeDays + ' 天已结束运行' }),
          h(StatCard, { label: '执行通过率', value: passRate, hint: settled.length > 0 ? '最近 ' + rangeDays + ' 天 ' + settled.length + ' 次运行' : '暂无执行记录' }),
        ),
        h(
          'div',
          { className: 'qa-chart-grid' },
          h(
            'div',
            { className: 'qa-panel' },
            h('div', { className: 'qa-panel-head' }, h('h3', null, '回放执行趋势（' + rangeDays + ' 天）'), h('span', { className: 'qa-hint' }, envFilter ? '环境：' + (envName.get(envFilter) ?? envFilter) : '全部环境 · 按开始日期统计')),
            runs.loading
              ? h(Empty, { text: '加载中…' })
              : allSettled.length === 0
                ? h(Empty, { text: items.length > 0 ? '排队中/执行中的运行结束后会出现在趋势中' : '暂无回放数据' })
                : trendTotal === 0
                  ? h(Empty, { text: '最近 ' + rangeDays + ' 天暂无回放数据' })
                  : h(
                    'div',
                    { className: 'qa-chart-body' },
                    h(
                      'div',
                      { className: 'qa-legend' },
                      h('span', { className: 'qa-legend-item' }, h('span', { className: 'qa-legend-dot qa-legend-dot-pass' }), '通过 ' + days.reduce((sum, day) => sum + day.passed, 0)),
                      h('span', { className: 'qa-legend-item' }, h('span', { className: 'qa-legend-dot qa-legend-dot-fail' }), '失败 ' + days.reduce((sum, day) => sum + day.failed, 0)),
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
                          { key: day.key, className: 'qa-bar-col', title: day.key + '：通过 ' + day.passed + '，失败 ' + day.failed },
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
                            strokeDasharray: donutCircumference * failRatio + ' ' + donutCircumference,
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
                            strokeDasharray: donutCircumference * passRatio + ' ' + donutCircumference,
                            transform: 'rotate(-90 66 66)',
                          })
                        : null,
                      h('text', { x: 66, y: 64, textAnchor: 'middle', fontSize: 22, fontWeight: 600, fill: '#1f2328' }, String(settled.length)),
                      h('text', { x: 66, y: 82, textAnchor: 'middle', fontSize: 11, fill: '#6b7280' }, '已完成回放'),
                    ),
                    h(
                      'div',
                      { className: 'qa-donut-legend' },
                      h('span', { className: 'qa-legend-item' }, h('span', { className: 'qa-legend-dot qa-legend-dot-pass' }), '通过 ' + passed),
                      h('span', { className: 'qa-legend-item' }, h('span', { className: 'qa-legend-dot qa-legend-dot-fail' }), '失败 ' + failed),
                      h('div', { className: 'qa-hint' }, '通过率 ' + (passRatio * 100).toFixed(1) + '%'),
                    ),
                  ),
          ),
        ),
        h(
          'div',
          { className: 'qa-grid' },
          h(
            'div',
            { className: 'qa-panel' },
            h(
              'div',
              { className: 'qa-panel-head' },
              h('h3', null, '执行进度（' + activeRuns.length + '）'),
              h('span', { className: 'qa-hint' }, activeRuns.length > 0 ? '运行中每 3 秒自动刷新' : '当前没有进行中的运行'),
            ),
            activeRuns.length === 0
              ? h(Empty, { text: '当前没有排队或执行中的运行。', hint: '节点流 / Web 用例支持后台执行，结束后会写入运行记录。' })
              : h(
                  'table',
                  { className: 'qa-table' },
                  h('thead', null, h('tr', null, h('th', null, '运行'), h('th', null, '执行方式'), h('th', null, '状态'), h('th', null, '开始时间'), h('th', null, '操作'))),
                  h(
                    'tbody',
                    null,
                    activeRuns.map((run) =>
                      h(
                        'tr',
                        { key: run.id },
                        h('td', null, h('span', { className: 'qa-mono' }, runName(run))),
                        h('td', { className: 'qa-hint' }, runKindLabel(run)),
                        h('td', null, h(Badge, { status: run.status })),
                        h('td', { className: 'qa-hint' }, nowText(run.startedAt)),
                        h('td', null, h('button', { className: 'qa-btn', onClick: () => setProgressRunId(run.id) }, '查看')),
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
              h('h3', null, '环境表现'),
              h('span', { className: 'qa-hint' }, '按最近运行统计，仅包含已结束的调试/节点流/Web 运行'),
            ),
            envStats.length === 0
              ? h(Empty, { text: '暂无环境执行数据：选择环境执行一次接口调试。' })
              : h(
                  'table',
                  { className: 'qa-table' },
                  h('thead', null, h('tr', null, h('th', null, '环境'), h('th', null, '运行次数'), h('th', null, '通过率'), h('th', null, '平均耗时'))),
                  h(
                    'tbody',
                    null,
                    envStats.map((stat) =>
                      h(
                        'tr',
                        { key: stat.envId },
                        h('td', null, h('span', null, stat.name), h('span', { className: 'qa-hint', style: { marginLeft: 6 } }, stat.envId)),
                        h('td', { className: 'qa-mono' }, stat.total),
                        h('td', { className: 'qa-mono' }, stat.passRate),
                        h('td', { className: 'qa-mono' }, stat.avgMs + 'ms'),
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
            h('h3', null, '最近测试活动（' + items.length + '）'),
            h('span', { className: 'qa-hint' }, items.length > 10 ? '共 ' + items.length + ' 条 · 显示最近 10 条' : '共 ' + items.length + ' 条'),
          ),
          items.length === 0
            ? h(Empty, {
                text: '暂无测试活动。',
                hint: '到「接口管理」选择一个接口调试，或到「测试用例」执行节点流。',
                action: h(QaNavButton, { moduleId: 'api', pageId: 'interfaces', variant: 'primary', size: 'sm' }, '去接口管理'),
              })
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
                      h('td', { className: 'qa-hint' }, runKindLabel(run)),
                      h('td', null, h(Badge, { status: run.status })),
                      h('td', { className: 'qa-hint' }, nowText(run.startedAt)),
                    ),
                  ),
                ),
              ),
        ),
        progressRunId ? h(RunDrawer, { runId: progressRunId, onClose: () => setProgressRunId(null), onRunChange: () => runs.reload() }) : null,
      )
    }

    /** 接口覆盖率：按「已执行接口 / 接口总数」统计，附模块明细与待补清单（只读派生指标）。 */
    function CoveragePage(): JSX.Element {
      const apis = useLoad<{ items: ApiItem[] }>(() => call('/qa/api/interfaces'), [])
      const runs = useLoad<{ items: RunItem[] }>(() => call('/qa/api/runs?limit=100'), [])
      const cases = useLoad<{ items: CaseItem[] }>(() => call('/qa/api/cases'), [])
      const apiItems = apis.data?.items ?? []
      const runItems = (runs.data?.items ?? []).filter((item) => !isRunActive(item.status))
      const caseItems = cases.data?.items ?? []
      const executed = new Set(runItems.map((item) => item.interfaceId).filter((id): id is string => Boolean(id)))
      const caseCount = new Map<string, number>()
      for (const item of caseItems) {
        if (!item.interfaceId) continue
        caseCount.set(item.interfaceId, (caseCount.get(item.interfaceId) ?? 0) + 1)
      }
      const covered = apiItems.filter((item) => executed.has(item.id))
      const total = apiItems.length
      const rate = total > 0 ? covered.length / total : 0
      const moduleRows = [...new Set(apiItems.map((item) => item.module || '默认'))]
        .map((module) => {
          const list = apiItems.filter((item) => (item.module || '默认') === module)
          const hit = list.filter((item) => executed.has(item.id))
          return {
            module,
            total: list.length,
            covered: hit.length,
            rate: list.length > 0 ? hit.length / list.length : 0,
            cases: list.reduce((sum, item) => sum + (caseCount.get(item.id) ?? 0), 0),
          }
        })
        .sort((a, b) => b.total - a.total)
      const uncovered = apiItems.filter((item) => !executed.has(item.id)).slice(0, 20)
      const donutRadius = 44
      const donutCircumference = 2 * Math.PI * donutRadius
      return h(
        'div',
        { className: 'qa-stack' },
        h(ErrorBanner, { error: apis.error ?? runs.error ?? cases.error }),
        h(
          'div',
          { className: 'qa-grid' },
          h(StatCard, { label: '接口总数', value: total, hint: '已登记的接口' }),
          h(StatCard, { label: '已执行接口', value: covered.length, hint: '最近运行出现过' }),
          h(StatCard, { label: '接口覆盖率', value: total > 0 ? `${(rate * 100).toFixed(1)}%` : '—', hint: '已执行 / 总数' }),
          h(StatCard, { label: '待补接口', value: total - covered.length, hint: '还没有执行记录' }),
        ),
        h(QaQuickLinks, {
          hint: '覆盖率靠执行记录累积：导入接口后先在「接口管理」调试一次，或生成用例后批量回放。',
          links: [
            { label: '去接口管理', moduleId: 'api', pageId: 'interfaces' },
            { label: '去测试用例', moduleId: 'api', pageId: 'cases' },
            { label: '看测试报告', moduleId: 'api', pageId: 'reports' },
          ],
        }),
        h(
          'div',
          { className: 'qa-chart-grid' },
          h(
            'div',
            { className: 'qa-panel' },
            h('div', { className: 'qa-panel-head' }, h('h3', null, '覆盖分布'), h('span', { className: 'qa-hint' }, '按接口执行记录统计')),
            apis.loading
              ? h(Empty, { text: '加载中…' })
              : total === 0
                ? h(Empty, { text: '还没有登记接口：先在「接口管理」导入 OpenAPI 文档。' })
                : h(
                    'div',
                    { className: 'qa-chart-body' },
                    h(
                      'div',
                      { className: 'qa-donut-body' },
                      h(
                        'svg',
                        { width: 140, height: 140, viewBox: '0 0 120 120', role: 'img', 'aria-label': '接口覆盖率' },
                        h('circle', { cx: 60, cy: 60, r: donutRadius, fill: 'none', strokeWidth: 14, style: { stroke: 'var(--dsw-alias-border-l1,#e9e9e9)' } }),
                        h('circle', {
                          cx: 60,
                          cy: 60,
                          r: donutRadius,
                          fill: 'none',
                          style: { stroke: 'var(--dsw-alias-state-business-primary,#d97757)' },
                          strokeWidth: 14,
                          strokeLinecap: 'round',
                          strokeDasharray: `${(rate * donutCircumference).toFixed(2)} ${(donutCircumference * (1 - rate)).toFixed(2)}`,
                          transform: 'rotate(-90 60 60)',
                        }),
                        h('text', { x: 60, y: 57, textAnchor: 'middle', fontSize: 20, fontWeight: 600, style: { fill: 'var(--dsw-alias-label-primary,#161616)' } }, `${(rate * 100).toFixed(1)}%`),
                        h('text', { x: 60, y: 76, textAnchor: 'middle', fontSize: 11, style: { fill: 'var(--dsw-alias-label-secondary,#70696b)' } }, `${covered.length} / ${total}`),
                      ),
                      h(
                        'div',
                        { className: 'qa-donut-legend' },
                        h('span', { className: 'qa-legend-item' }, h('span', { className: 'qa-legend-dot qa-legend-dot-pass' }), `已覆盖 ${covered.length}`),
                        h('span', { className: 'qa-legend-item' }, h('span', { className: 'qa-legend-dot qa-legend-dot-idle' }), `未覆盖 ${total - covered.length}`),
                      ),
                    ),
                    h('div', { className: 'qa-hint' }, '覆盖口径：至少一次已结束运行（调试/节点流/Web）关联到该接口；只读推断，不写数据。'),
                  ),
          ),
          h(
            'div',
            { className: 'qa-panel' },
            h('div', { className: 'qa-panel-head' }, h('h3', null, '模块覆盖'), h('span', { className: 'qa-hint' }, '按接口所属模块聚合')),
            moduleRows.length === 0
              ? h(Empty, { text: '暂无模块数据。' })
              : h(
                  'table',
                  { className: 'qa-table' },
                  h('thead', null, h('tr', null, h('th', null, '模块'), h('th', null, '接口数'), h('th', null, '已覆盖'), h('th', null, '覆盖率'), h('th', null, '接口用例数'))),
                  h(
                    'tbody',
                    null,
                    moduleRows.map((row) =>
                      h(
                        'tr',
                        { key: row.module },
                        h('td', null, row.module),
                        h('td', { className: 'qa-mono' }, row.total),
                        h('td', { className: 'qa-mono' }, row.covered),
                        h('td', { className: 'qa-mono' }, `${(row.rate * 100).toFixed(1)}%`),
                        h('td', { className: 'qa-mono' }, row.cases),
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
            h('h3', null, `待补接口（${Math.max(0, total - covered.length)}）`),
            h('span', { className: 'qa-hint' }, '还没有执行记录的接口，按登记顺序展示前 20 条'),
          ),
          uncovered.length === 0
            ? h(Empty, { text: total === 0 ? '先登记接口。' : '所有接口都已有执行记录。' })
            : h(
                'table',
                { className: 'qa-table' },
                h('thead', null, h('tr', null, h('th', null, '接口'), h('th', null, '方法'), h('th', null, '路径'), h('th', null, '模块'), h('th', null, '状态'))),
                h(
                  'tbody',
                  null,
                  uncovered.map((item) =>
                    h(
                      'tr',
                      { key: item.id },
                      h('td', null, h('span', { className: 'qa-mono' }, item.id), h('span', { className: 'qa-hint', style: { marginLeft: 6 } }, item.name)),
                      h('td', null, h('span', { className: `qa-method qa-method-${methodClass(item.method)}` }, item.method)),
                      h('td', { className: 'qa-hint' }, item.path),
                      h('td', { className: 'qa-hint' }, item.module),
                      h('td', null, h(Badge, { status: item.status })),
                    ),
                  ),
                ),
              ),
        ),
      )
    }

    /* ---------------- 接口依赖图谱：从响应字段到请求参数 ---------------- */

    interface DependencyStats {
      registeredInterfaces: number
      linkedInterfaces: number
      mappingCount: number
      pendingCount: number
      verifiedCount: number
    }

    interface DependencyNode {
      id: string
      name: string
      method: string
      path: string
      module: string
      status: 'draft' | 'confirmed'
      inCount: number
      outCount: number
      linked: boolean
    }

    interface DependencyMapping {
      id: string
      sourceInterfaceId: string
      sourceField: string
      targetInterfaceId: string
      targetParam: string
      targetIn: string
      basis: string
      status: 'inferred' | 'manual'
      note?: string
    }

    interface DependencyGraphData {
      stats: DependencyStats
      nodes: DependencyNode[]
      mappings: DependencyMapping[]
      generatedAt: string
    }

    type DependencyTab = 'flow' | 'topology' | 'list'

    const DEPENDENCY_TABS: { id: DependencyTab; label: string }[] = [
      { id: 'flow', label: '参数流向' },
      { id: 'topology', label: '全局拓扑' },
      { id: 'list', label: '映射清单' },
    ]

    const TARGET_IN_CLASS: Record<string, string> = {
      path: 'qa-deps-param-in-path',
      query: 'qa-deps-param-in-query',
      header: 'qa-deps-param-in-header',
      body: 'qa-deps-param-in-body',
    }

    const DEPENDENCY_METHOD_COLORS: Record<string, { fill: string; text: string }> = {
      GET: { fill: '#ecfdf5', text: '#047857' },
      POST: { fill: '#eef4fb', text: '#247bbf' },
      PUT: { fill: '#fff7e6', text: '#b45309' },
      PATCH: { fill: '#f5f3ff', text: '#6d28d9' },
      DELETE: { fill: '#fef2f2', text: '#b91c1c' },
    }

    function dependencyMethodColor(method: string): { fill: string; text: string } {
      return DEPENDENCY_METHOD_COLORS[method.toUpperCase()] ?? { fill: '#f3f4f6', text: '#6b7280' }
    }

    /** SVG 文本没有 text-overflow，按字符数截断避免溢出卡片。 */
    function clipText(value: string, max: number): string {
      return value.length > max ? `${value.slice(0, max - 1)}…` : value
    }

    const DEP_NODE_W = 220
    const DEP_NODE_H = 64
    const DEP_COL_GAP = 64
    const DEP_ROW_GAP = 24
    const DEP_GRAPH_PAD = 28
    const DEP_GROUP_HEAD = 56

    interface DependencyLayout {
      positions: Map<string, { x: number; y: number }>
      modules: { name: string; x: number; y: number; count: number }[]
      width: number
      height: number
    }

    /** 按 module 分列排布节点；返回每个节点的坐标与画布尺寸。 */
    function buildDependencyLayout(nodes: DependencyNode[]): DependencyLayout {
      const grouped = new Map<string, DependencyNode[]>()
      for (const node of nodes) {
        const key = node.module || '未分组'
        const bucket = grouped.get(key)
        if (bucket) bucket.push(node)
        else grouped.set(key, [node])
      }
      const moduleNames = Array.from(grouped.keys())
      const positions = new Map<string, { x: number; y: number }>()
      const modules: DependencyLayout['modules'] = []
      let maxRows = 1
      moduleNames.forEach((name, column) => {
        const items = grouped.get(name) ?? []
        maxRows = Math.max(maxRows, items.length)
        const x = DEP_GRAPH_PAD + column * (DEP_NODE_W + DEP_COL_GAP)
        modules.push({ name, x, y: 46, count: items.length })
        items.forEach((node, row) => {
          positions.set(node.id, { x, y: DEP_GROUP_HEAD + row * (DEP_NODE_H + DEP_ROW_GAP) })
        })
      })
      return {
        positions,
        modules,
        width: DEP_GRAPH_PAD * 2 + Math.max(1, moduleNames.length) * (DEP_NODE_W + DEP_COL_GAP) - DEP_COL_GAP,
        height: DEP_GROUP_HEAD + maxRows * (DEP_NODE_H + DEP_ROW_GAP) - DEP_ROW_GAP + DEP_GRAPH_PAD,
      }
    }

    function DependencyKpi(props: { label: string; value: number; warn?: boolean }): JSX.Element {
      return h(
        'div',
        { className: `qa-card${props.warn ? ' qa-deps-kpi-warn' : ''}` },
        h('h3', null, props.label),
        h('div', { className: 'qa-num' }, props.value),
      )
    }

    function DependencyParamIn(props: { value: string }): JSX.Element {
      return h('span', { className: `qa-deps-param-in ${TARGET_IN_CLASS[props.value] ?? ''}` }, props.value)
    }

    function DependencyCatalog(props: {
      nodes: DependencyNode[]
      visibleNodes: DependencyNode[]
      selectedId: string | null
      onSelect: (id: string | null) => void
    }): JSX.Element {
      return h(
        'aside',
        { className: 'qa-panel qa-deps-catalog', 'aria-label': '接口目录' },
        h(
          'div',
          { className: 'qa-panel-head' },
          h('h3', null, `接口目录 ${props.nodes.length}`),
          props.visibleNodes.length === props.nodes.length
            ? null
            : h('span', { className: 'qa-hint' }, `筛选后 ${props.visibleNodes.length}`),
        ),
        h(
          'div',
          { className: 'qa-deps-catalog-filter' },
          h(
            QaSelect,
            {
              className: 'qa-select qa-deps-catalog-select',
              value: props.selectedId ?? '',
              'aria-label': '按接口筛选映射',
              onChange: (event: React.ChangeEvent<HTMLSelectElement>) => props.onSelect(event.target.value || null),
            },
            h('option', { value: '' }, '全部接口'),
            props.nodes.map((node) => h('option', { key: node.id, value: node.id }, `${node.method} ${node.path}`)),
          ),
        ),
        props.visibleNodes.length === 0
          ? h(Empty, { text: '没有匹配的接口。' })
          : h(
              'div',
              { className: 'qa-deps-catalog-list' },
              props.visibleNodes.map((node) => {
                const active = node.id === props.selectedId
                return h(
                  'button',
                  {
                    key: node.id,
                    type: 'button',
                    className: `qa-deps-catalog-item${active ? ' qa-deps-catalog-item-active' : ''}`,
                    'aria-pressed': active,
                    onClick: () => props.onSelect(active ? null : node.id),
                  },
                  h(
                    'span',
                    { className: 'qa-deps-catalog-line' },
                    h('span', { className: `qa-method qa-method-${methodClass(node.method)}` }, node.method),
                    h('span', { className: 'qa-deps-catalog-path', title: node.path }, node.path),
                  ),
                  h('span', { className: 'qa-deps-catalog-name', title: node.name }, node.name || node.id),
                  node.inCount === 0 && node.outCount === 0
                    ? h('span', { className: 'qa-deps-catalog-muted' }, '文档未登记')
                    : h('span', { className: 'qa-deps-catalog-meta' }, `${node.inCount} 个输入 · ${node.outCount} 个输出`),
                )
              }),
            ),
      )
    }

    function DependencyTopology(props: {
      nodes: DependencyNode[]
      mappings: DependencyMapping[]
      totalMappings: number
      selectedId: string | null
      onSelect: (id: string) => void
    }): JSX.Element {
      const layout = React.useMemo(() => buildDependencyLayout(props.nodes), [props.nodes])
      const [scale, setScale] = useState(1)
      const [pan, setPan] = useState({ x: 0, y: 0 })
      const [dragging, setDragging] = useState(false)
      const viewportRef = React.useRef<HTMLDivElement | null>(null)
      const dragRef = React.useRef<{ startX: number; startY: number; originX: number; originY: number } | null>(null)

      const clampScale = (value: number): number => Math.max(0.3, Math.min(2.2, Number(value.toFixed(2))))

      const fit = (): void => {
        const element = viewportRef.current
        const viewWidth = element?.clientWidth ?? 720
        const viewHeight = element?.clientHeight ?? 520
        const nextScale = clampScale(Math.min((viewWidth - 40) / layout.width, (viewHeight - 40) / layout.height, 1.4))
        setScale(nextScale)
        setPan({ x: (viewWidth - layout.width * nextScale) / 2, y: (viewHeight - layout.height * nextScale) / 2 })
      }

      // 首次进入自动适配画布，避免大图默认只看到左上角。
      const fittedRef = React.useRef(false)
      React.useEffect(() => {
        if (fittedRef.current) return
        fittedRef.current = true
        fit()
      }, [layout.width, layout.height])

      const startDrag = (event: React.PointerEvent<HTMLDivElement>): void => {
        if (event.button !== 0) return
        // 从节点上按下时不进入平移，保证节点点击与拖动画布互不干扰。
        if ((event.target as Element).closest('.qa-deps-node')) return
        dragRef.current = { startX: event.clientX, startY: event.clientY, originX: pan.x, originY: pan.y }
        setDragging(true)
        event.currentTarget.setPointerCapture(event.pointerId)
      }
      const moveDrag = (event: React.PointerEvent<HTMLDivElement>): void => {
        const drag = dragRef.current
        if (!drag) return
        const dx = event.clientX - drag.startX
        const dy = event.clientY - drag.startY
        setPan({ x: drag.originX + dx, y: drag.originY + dy })
      }
      const endDrag = (): void => {
        dragRef.current = null
        setDragging(false)
      }


      return h(
        'div',
        {
          className: `qa-deps-graph${dragging ? ' qa-deps-graph-dragging' : ''}`,
          ref: viewportRef,
          onPointerDown: startDrag,
          onPointerMove: moveDrag,
          onPointerUp: endDrag,
          onPointerCancel: endDrag,
        },
        h(
          'div',
          { className: 'qa-deps-graph-toolbar', onPointerDown: (event: React.PointerEvent) => event.stopPropagation() },
          h('button', { type: 'button', className: 'qa-btn', onClick: () => setScale((value) => clampScale(value / 1.2)) }, '缩小'),
          h(
            'button',
            { type: 'button', className: 'qa-btn', onClick: () => { setScale(1); setPan({ x: 0, y: 0 }) } },
            '100%',
          ),
          h('button', { type: 'button', className: 'qa-btn', onClick: () => setScale((value) => clampScale(value * 1.2)) }, '放大'),
          h('button', { type: 'button', className: 'qa-btn', onClick: fit }, '适应画布'),
        ),
        h(
          'div',
          { className: 'qa-deps-legend', 'aria-label': '请求方法图例' },
          ['GET', 'POST', 'PUT', 'DELETE'].map((method) => {
            const color = dependencyMethodColor(method)
            return h(
              'span',
              { key: method, className: 'qa-deps-legend-item' },
              h('span', { className: 'qa-deps-legend-dot', style: { background: color.fill, color: color.text } }, method),
              h('span', { className: 'qa-hint' }, `${props.nodes.filter((node) => node.method === method).length}`),
            )
          }),
        ),
        h(
          'svg',
          { className: 'qa-deps-graph-svg', role: 'group', 'aria-label': '接口依赖全局拓扑' },
          h(
            'defs',
            null,
            h(
              'marker',
              { id: 'qa-deps-arrow', viewBox: '0 0 10 10', refX: 9, refY: 5, markerWidth: 6, markerHeight: 6, orient: 'auto' },
              h('path', { d: 'M0,0 L10,5 L0,10 z', fill: '#a5b1c2' }),
            ),
            h(
              'marker',
              { id: 'qa-deps-arrow-active', viewBox: '0 0 10 10', refX: 9, refY: 5, markerWidth: 6, markerHeight: 6, orient: 'auto' },
              h('path', { d: 'M0,0 L10,5 L0,10 z', fill: '#247bbf' }),
            ),
          ),
          h(
            'g',
            { transform: `translate(${pan.x} ${pan.y}) scale(${scale})` },
            layout.modules.map((module) =>
              h(
                'text',
                { key: `module-${module.name}`, x: module.x, y: module.y, fontSize: 12.5, fontWeight: 600, fill: 'var(--dsw-alias-label-tertiary,#91888b)' },
                `${clipText(module.name, 16)}（${module.count}）`,
              ),
            ),
            h(
              'g',
              { style: { pointerEvents: 'none' } },
              props.mappings.map((mapping) => {
                const source = layout.positions.get(mapping.sourceInterfaceId)
                const target = layout.positions.get(mapping.targetInterfaceId)
                if (!source || !target) return null
                const related =
                  props.selectedId !== null &&
                  (mapping.sourceInterfaceId === props.selectedId || mapping.targetInterfaceId === props.selectedId)
                const forward = target.x >= source.x
                const startX = forward ? source.x + DEP_NODE_W : source.x
                const startY = source.y + DEP_NODE_H / 2
                const endX = forward ? target.x : target.x + DEP_NODE_W
                const endY = target.y + DEP_NODE_H / 2
                const delta = Math.max(36, Math.abs(endX - startX) / 2)
                const d = `M${startX},${startY} C${startX + (forward ? delta : -delta)},${startY} ${endX - (forward ? delta : -delta)},${endY} ${endX},${endY}`
                return h('path', {
                  key: mapping.id,
                  d,
                  fill: 'none',
                  stroke: related ? '#247bbf' : props.selectedId ? '#d3dae4' : '#a5b1c2',
                  strokeWidth: related ? 2.2 : 1.3,
                  markerEnd: related ? 'url(#qa-deps-arrow-active)' : 'url(#qa-deps-arrow)',
                })
              }),
            ),
            props.nodes.map((node) => {
              const position = layout.positions.get(node.id)
              if (!position) return null
              const active = node.id === props.selectedId
              const color = dependencyMethodColor(node.method)
              return h(
                'g',
                {
                  key: node.id,
                  className: `qa-deps-node${active ? ' qa-deps-node-active' : ''}`,
                  transform: `translate(${position.x} ${position.y})`,
                  role: 'button',
                  tabIndex: 0,
                  'aria-label': `${node.method} ${node.path}`,
                  'aria-pressed': active,
                  onClick: (event: React.MouseEvent<SVGGElement>) => {
                    event.stopPropagation()
                    props.onSelect(node.id)
                  },
                  onKeyDown: (event: React.KeyboardEvent<SVGGElement>) => {
                    if (event.key === 'Enter' || event.key === ' ') {
                      event.preventDefault()
                      props.onSelect(node.id)
                    }
                  },
                },
                h('rect', {
                  className: 'qa-deps-node-card',
                  width: DEP_NODE_W,
                  height: DEP_NODE_H,
                  rx: 9,
                  fill: 'var(--dsw-alias-bg-base,#fff)',
                  stroke: 'var(--dsw-alias-border-l2,#dedede)',
                  strokeWidth: 1,
                }),
                h('rect', { x: 10, y: 9, width: 56, height: 17, rx: 4, fill: color.fill }),
                h(
                  'text',
                  { x: 38, y: 21.5, textAnchor: 'middle', fontSize: 10, fontWeight: 700, fill: color.text },
                  node.method,
                ),
                h(
                  'text',
                  { x: 74, y: 21, fontFamily: 'ui-monospace, SFMono-Regular, Menlo, monospace', fontSize: 11.5, fill: 'var(--dsw-alias-label-primary,#161616)' },
                  clipText(node.path, 18),
                ),
                h('text', { x: 10, y: 41, fontSize: 12, fill: 'var(--dsw-alias-label-secondary,#70696b)' }, clipText(node.name || node.id, 16)),
                h('text', { x: 10, y: 57, fontSize: 10.5, fill: 'var(--dsw-alias-label-tertiary,#91888b)' }, `${node.inCount} 个输入 · ${node.outCount} 个输出`),
              )
            }),
          ),
        ),
        props.mappings.length === 0 ? h('div', { className: 'qa-deps-graph-empty' }, '没有匹配的参数映射。') : null,
        h('div', { className: 'qa-deps-graph-count' }, `当前显示 ${props.mappings.length} / ${props.totalMappings} 参数映射`),
      )
    }

    function DependencyFlow(props: {
      mappings: DependencyMapping[]
      nodeById: Map<string, DependencyNode>
    }): JSX.Element {
      if (props.mappings.length === 0) return h(Empty, { text: '没有匹配的参数映射。' })
      const groups = new Map<string, DependencyMapping[]>()
      for (const mapping of props.mappings) {
        const bucket = groups.get(mapping.sourceInterfaceId)
        if (bucket) bucket.push(mapping)
        else groups.set(mapping.sourceInterfaceId, [mapping])
      }
      return h(
        'div',
        { className: 'qa-deps-flow' },
        Array.from(groups.keys())
          .sort()
          .map((sourceId) => {
            const source = props.nodeById.get(sourceId)
            const rows = groups.get(sourceId) ?? []
            return h(
              'div',
              { key: sourceId, className: 'qa-deps-flow-group' },
              h(
                'div',
                { className: 'qa-deps-flow-head' },
                source ? h('span', { className: `qa-method qa-method-${methodClass(source.method)}` }, source.method) : null,
                h('span', { className: 'qa-deps-flow-name' }, source ? source.path : sourceId),
                source ? h('span', { className: 'qa-hint' }, source.name) : null,
                h('span', { className: 'qa-deps-flow-count' }, `${rows.length} 条映射`),
              ),
              h(
                'div',
                { className: 'qa-deps-flow-rows' },
                rows.map((mapping) => {
                  const target = props.nodeById.get(mapping.targetInterfaceId)
                  return h(
                    'div',
                    { key: mapping.id, className: 'qa-deps-flow-row' },
                    h('span', { className: 'qa-mono', title: mapping.sourceField }, mapping.sourceField),
                    h('span', { className: 'qa-deps-arrow' }, '→'),
                    h(
                      'span',
                      { className: 'qa-deps-flow-target' },
                      target ? h('span', { className: `qa-method qa-method-${methodClass(target.method)}` }, target.method) : null,
                      h('span', { className: 'qa-mono', title: target ? target.path : mapping.targetInterfaceId }, target ? target.path : mapping.targetInterfaceId),
                    ),
                    h(DependencyParamIn, { value: mapping.targetIn }),
                    h('span', { className: 'qa-mono', title: mapping.targetParam }, mapping.targetParam),
                  )
                }),
              ),
            )
          }),
      )
    }

    function DependencyMappingTable(props: {
      mappings: DependencyMapping[]
      nodeById: Map<string, DependencyNode>
      onDelete?: (id: string) => void
    }): JSX.Element {
      if (props.mappings.length === 0) return h(Empty, { text: '没有匹配的参数映射。' })
      const nodeCell = (id: string): JSX.Element => {
        const node = props.nodeById.get(id)
        if (!node) return h('span', { className: 'qa-mono' }, id)
        return h(
          'span',
          { className: 'qa-deps-node-ref' },
          h('span', { className: `qa-method qa-method-${methodClass(node.method)}` }, node.method),
          h('span', { className: 'qa-mono' }, node.path),
        )
      }
      return h(
        'div',
        { className: 'qa-deps-table-wrap' },
        h(
          'table',
          { className: 'qa-table' },
          h(
            'thead',
            null,
            h(
              'tr',
              null,
              h('th', null, '源接口'),
              h('th', null, '源字段'),
              h('th', null, '目标接口'),
              h('th', null, '目标参数'),
              h('th', null, '参数位置'),
              h('th', null, '状态'),
              h('th', null, '依据'),
              h('th', null, '操作'),
            ),
          ),
          h(
            'tbody',
            null,
            props.mappings.map((mapping) =>
              h(
                'tr',
                { key: mapping.id },
                h('td', null, nodeCell(mapping.sourceInterfaceId)),
                h('td', null, h('span', { className: 'qa-mono' }, mapping.sourceField)),
                h('td', null, nodeCell(mapping.targetInterfaceId)),
                h('td', null, h('span', { className: 'qa-mono' }, mapping.targetParam)),
                h('td', null, h(DependencyParamIn, { value: mapping.targetIn })),
                h(
                  'td',
                  null,
                  mapping.status === 'manual'
                    ? h('span', { className: 'qa-badge qa-badge-confirmed' }, '已确认')
                    : h('span', { className: 'qa-badge qa-badge-draft' }, '待验证'),
                ),
                h('td', { className: 'qa-deps-basis' }, mapping.basis, mapping.note ? h('div', { className: 'qa-hint' }, mapping.note) : null),
                h(
                  'td',
                  null,
                  mapping.status === 'manual' && props.onDelete
                    ? h('button', { className: 'qa-btn', onClick: () => props.onDelete?.(mapping.id) }, '删除')
                    : h('span', { className: 'qa-hint' }, '—'),
                ),
              ),
            ),
          ),
        ),
      )
    }

    function DependencyGraphPage(): JSX.Element {
      const graph = useLoad<DependencyGraphData>(() => call('/qa/api/dependencies'), [])
      const [query, setQuery] = useState('')
      const [statusFilter, setStatusFilter] = useState('')
      const [inFilter, setInFilter] = useState('')
      const [selectedId, setSelectedId] = useState<string | null>(null)
      const [tab, setTab] = useState<DependencyTab>('flow')
      const [mapSource, setMapSource] = useState('')
      const [mapField, setMapField] = useState('')
      const [mapTarget, setMapTarget] = useState('')
      const [mapParam, setMapParam] = useState('')
      const [mapIn, setMapIn] = useState('body')
      const [mapBusy, setMapBusy] = useState(false)
      const [mapMessage, setMapMessage] = useState<string | null>(null)
      const createMapping = async (): Promise<void> => {
        if (!mapSource || !mapTarget || !mapField.trim() || !mapParam.trim()) {
          setMapMessage('请完整选择源/目标接口并填写字段与参数名')
          return
        }
        setMapBusy(true)
        setMapMessage(null)
        try {
          await call('/qa/api/dependencies/mappings', {
            method: 'POST',
            body: JSON.stringify({
              sourceInterfaceId: mapSource,
              sourceField: mapField.trim(),
              targetInterfaceId: mapTarget,
              targetParam: mapParam.trim(),
              targetIn: mapIn,
              note: '',
            }),
          })
          setMapField('')
          setMapParam('')
          setMapMessage('手工映射已保存（已确认）。')
          graph.reload()
        } catch (err) {
          setMapMessage(err instanceof Error ? err.message : String(err))
        } finally {
          setMapBusy(false)
        }
      }
      const deleteMapping = async (id: string): Promise<void> => {
        try {
          await call(`/qa/api/dependencies/${'mappings'}/${id}`, { method: 'DELETE' })
          graph.reload()
        } catch (err) {
          setMapMessage(err instanceof Error ? err.message : String(err))
        }
      }

      const data = graph.data
      const nodes = data?.nodes ?? []
      const mappings = data?.mappings ?? []
      const nodeById = React.useMemo(
        () => new Map<string, DependencyNode>(nodes.map((node) => [node.id, node] as [string, DependencyNode])),
        [nodes],
      )

      const retry = (): void => graph.reload()
      const resetFilters = (): void => {
        setQuery('')
        setStatusFilter('')
        setInFilter('')
        setSelectedId(null)
      }
      const activeSelectedId = selectedId && nodeById.has(selectedId) ? selectedId : null
      const keyword = query.trim().toLowerCase()
      const hasFilter = Boolean(keyword || statusFilter || inFilter || activeSelectedId)

      const nodeText = (id: string): string => {
        const node = nodeById.get(id)
        return node ? `${node.id} ${node.name} ${node.method} ${node.path}` : id
      }
      const visibleNodes = keyword
        ? nodes.filter((node) => `${node.id} ${node.name} ${node.method} ${node.path} ${node.module}`.toLowerCase().includes(keyword))
        : nodes
      const filteredMappings = mappings.filter((mapping) => {
        if (statusFilter && mapping.status !== statusFilter) return false
        if (inFilter && mapping.targetIn !== inFilter) return false
        if (keyword) {
          const haystack = `${nodeText(mapping.sourceInterfaceId)} ${nodeText(mapping.targetInterfaceId)} ${mapping.sourceField} ${mapping.targetParam} ${mapping.basis}`.toLowerCase()
          if (!haystack.includes(keyword)) return false
        }
        return true
      })
      const relatedMappings = activeSelectedId
        ? filteredMappings.filter(
            (mapping) => mapping.sourceInterfaceId === activeSelectedId || mapping.targetInterfaceId === activeSelectedId,
          )
        : filteredMappings

      const header = h(
        'div',
        { className: 'qa-deps-head' },
        h(
          'div',
          null,
          h('h2', { className: 'qa-content-title' }, '接口依赖图谱'),
          h('p', { className: 'qa-content-sub' }, '从响应字段到请求参数，查看每一条数据传递关系'),
        ),
        h(
          'button',
          { type: 'button', className: 'qa-btn qa-btn-primary', onClick: retry, disabled: graph.loading },
          '刷新关系',
        ),
      )
      const errorPanel = graph.error
        ? h(
            'div',
            { className: 'qa-panel qa-deps-error' },
            h(
              'div',
              { className: 'qa-deps-error-body' },
              h('div', { className: 'qa-error' }, graph.error),
              h('button', { type: 'button', className: 'qa-btn', onClick: retry }, '重试'),
            ),
          )
        : null

      if (!data) {
        return h(
          'div',
          { className: 'qa-stack' },
          header,
          errorPanel ?? h('div', { className: 'qa-panel' }, h(Empty, { text: '加载中…' })),
        )
      }

      const stats = data.stats
      const kpis = h(
        'div',
        { className: 'qa-grid' },
        h(DependencyKpi, { label: '已登记接口', value: stats?.registeredInterfaces ?? nodes.length }),
        h(DependencyKpi, { label: '已关联接口', value: stats?.linkedInterfaces ?? 0 }),
        h(DependencyKpi, { label: '参数映射', value: stats?.mappingCount ?? mappings.length }),
        h(DependencyKpi, { label: '待验证映射', value: stats?.pendingCount ?? 0, warn: true }),
      )

      if (nodes.length === 0) {
        return h(
          'div',
          { className: 'qa-stack' },
          header,
          errorPanel,
          kpis,
          h(
            'div',
            { className: 'qa-panel' },
            h(Empty, { text: '还没有接口依赖关系。先在接口管理导入 OpenAPI 文档，再来查看参数流向。' }),
          ),
        )
      }

      return h(
        'div',
        { className: 'qa-stack' },
        header,
        graph.loading ? h('div', { className: 'qa-deps-loading' }, '加载中…') : null,
        errorPanel,
        kpis,
        h(
          'div',
          { className: 'qa-filter-bar qa-deps-toolbar' },
          h('input', {
            className: 'qa-input qa-filter-search',
            value: query,
            placeholder: '搜索接口、源字段、目标参数或依据…',
            'aria-label': '搜索接口、源字段、目标参数或依据',
            onChange: (event: React.ChangeEvent<HTMLInputElement>) => setQuery(event.target.value),
          }),
          h(
            QaSelect,
            {
              className: 'qa-select',
              value: statusFilter,
              'aria-label': '按映射状态筛选',
              onChange: (event: React.ChangeEvent<HTMLSelectElement>) => setStatusFilter(event.target.value),
            },
            h('option', { value: '' }, '全部状态'),
            h('option', { value: 'inferred' }, '待验证'),
            h('option', { value: 'manual' }, '已确认'),
          ),
          h(
            QaSelect,
            {
              className: 'qa-select',
              value: inFilter,
              'aria-label': '按参数位置筛选',
              onChange: (event: React.ChangeEvent<HTMLSelectElement>) => setInFilter(event.target.value),
            },
            h('option', { value: '' }, '全部参数位置'),
            h('option', { value: 'path' }, 'path'),
            h('option', { value: 'query' }, 'query'),
            h('option', { value: 'header' }, 'header'),
            h('option', { value: 'body' }, 'body'),
          ),
          hasFilter ? h('button', { type: 'button', className: 'qa-btn', onClick: resetFilters }, '清空筛选') : null,
        ),
        h(
          'div',
          { className: 'qa-panel' },
          h(
            'div',
            { className: 'qa-panel-head' },
            h('h3', null, '手工映射', h(QaInfoTip, { text: '字段名推断不准时手工补充；手工映射视为人工确认，可随时删除。' })),
            h('button', { type: 'button', className: 'qa-btn qa-btn-primary qa-btn-sm', disabled: mapBusy, onClick: () => { void createMapping() } }, mapBusy ? '保存中…' : '新增映射'),
          ),
          h(
            'div',
            { style: { padding: '16px 18px', display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(190px, 1fr))', gap: 12, alignItems: 'end' } },
            h(
              Field,
              { label: '源接口' },
              h(QaSelect, { value: mapSource, 'aria-label': '源接口', onChange: (event: React.ChangeEvent<HTMLSelectElement>) => setMapSource(event.target.value) },
                h('option', { value: '' }, '选择源接口…'),
                nodes.map((node) => h('option', { key: node.id, value: node.id }, `${node.id} ${node.method} ${node.path}`)),
              ),
            ),
            h(Field, { label: '源字段' }, h('input', { className: 'qa-input', value: mapField, placeholder: '例如 data.token', onChange: (event: React.ChangeEvent<HTMLInputElement>) => setMapField(event.target.value) })),
            h(
              Field,
              { label: '目标接口' },
              h(QaSelect, { value: mapTarget, 'aria-label': '目标接口', onChange: (event: React.ChangeEvent<HTMLSelectElement>) => setMapTarget(event.target.value) },
                h('option', { value: '' }, '选择目标接口…'),
                nodes.map((node) => h('option', { key: node.id, value: node.id }, `${node.id} ${node.method} ${node.path}`)),
              ),
            ),
            h(Field, { label: '目标参数' }, h('input', { className: 'qa-input', value: mapParam, placeholder: '例如 product_id', onChange: (event: React.ChangeEvent<HTMLInputElement>) => setMapParam(event.target.value) })),
            h(
              Field,
              { label: '参数位置' },
              h(QaSelect, { value: mapIn, 'aria-label': '参数位置', onChange: (event: React.ChangeEvent<HTMLSelectElement>) => setMapIn(event.target.value) },
                ['path', 'query', 'header', 'body'].map((value) => h('option', { key: value, value }, value)),
              ),
            ),
          ),
          mapMessage ? h('div', { className: 'qa-hint', style: { padding: '0 18px 14px' } }, mapMessage) : null,
        ),
        h(
          'div',
          { className: 'qa-deps-layout' },
          h(DependencyCatalog, {
            nodes,
            visibleNodes,
            selectedId: activeSelectedId,
            onSelect: setSelectedId,
          }),
          h(
            'div',
            { className: 'qa-panel qa-deps-main' },
            h(
              'div',
              { className: 'qa-deps-tabs', role: 'tablist', 'aria-label': '依赖图谱视图' },
              DEPENDENCY_TABS.map((item) =>
                h(
                  'button',
                  {
                    key: item.id,
                    type: 'button',
                    role: 'tab',
                    'aria-selected': tab === item.id,
                    className: `qa-tab${tab === item.id ? ' qa-tab-active' : ''}`,
                    onClick: () => setTab(item.id),
                  },
                  item.label,
                ),
              ),
            ),
            h('div', { className: 'qa-hint', style: { padding: '8px 16px 0' } }, '参数流向：以选中接口为中心展示上游产出与下游消费；全局拓扑：接口与模块的整体关系（节点多时先用左侧目录与筛选）；映射清单：手工维护的字段映射关系。'),
            tab === 'topology'
              ? h(DependencyTopology, {
                  nodes: visibleNodes,
                  mappings: filteredMappings,
                  totalMappings: mappings.length,
                  selectedId: activeSelectedId,
                  onSelect: (id: string) => setSelectedId((current) => (current === id ? null : id)),
                })
              : tab === 'flow'
                ? h(DependencyFlow, { mappings: relatedMappings, nodeById })
                : h(DependencyMappingTable, { mappings: relatedMappings, nodeById, onDelete: (id) => { void deleteMapping(id) } }),
          ),
        ),
      )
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

    /** 左侧栏唯一入口图标：工作台清单。 */
    function WorkbenchIcon(): JSX.Element {
      return h(
        'svg',
        ICON_PROPS,
        h('rect', { x: 3.5, y: 4.5, width: 17, height: 15, rx: 2 }),
        h('path', { d: 'M3.5 9.5h17' }),
        h('path', { d: 'M8 13.5h3.5M8 16.5h5.5' }),
        h('path', { d: 'm16.2 14.4 1.2 1.2 2.1-2.5' }),
      )
    }

    /**
     * 顶部菜单顺序固定（与参考视频一致）：项目测试管理、接口自动化测试、web自动化测试、
     * APP自动化测试、性能测试、数据库测试、缺陷管理、设置。
     * 项目测试管理的二级导航按视频四组归并，额外的已实现页面放在「质量与数据」组尾。
     */
    const MODULES: WorkbenchModuleDef[] = [
      {
        id: 'testsuite',
        labelKey: 'navTestsuite',
        groups: [
          {
            eyebrow: 'PROJECT',
            title: '项目知识库',
            items: [
              { id: 'overview', labelKey: 'pageTestsuiteOverview', subtitle: '项目测试资产总览：需求文档、功能模块、业务规则、测试点与近期执行表现。', ownHead: true },
              { id: 'knowledge', labelKey: 'pageTestsuiteKnowledge', subtitle: '按功能模块汇总文档、规则、测试点与经验沉淀，作为测试设计的统一入口。' },
              { id: 'docs', labelKey: 'pageTestsuiteDocs', subtitle: '上传或粘贴需求文档，确认后作为测试点与用例的来源依据。' },
              { id: 'experience', labelKey: 'pageTestsuiteExperience', subtitle: '记录可复用的测试经验与踩坑结论，供后续用例设计参考。' },
            ],
          },
          {
            eyebrow: 'DESIGN',
            title: '测试设计',
            items: [
              { id: 'function-modules', labelKey: 'pageTestsuiteFunctionModules', subtitle: '从需求拆出的功能模块清单，维护状态与规则、用例数量。' },
              { id: 'business-rules', labelKey: 'pageTestsuiteBusinessRules', subtitle: '按模块沉淀业务规则，作为测试点设计与覆盖审计的依据。' },
              { id: 'testpoints', labelKey: 'pageTestsuiteTestpoints', subtitle: '从需求与规则拆出的验证点，标注分类、优先级与所属模块。' },
              { id: 'cases', labelKey: 'pageTestsuiteCases', subtitle: '按模块维护功能测试用例，支持评审、状态流转与步骤管理。' },
              { id: 'clarifications', labelKey: 'pageTestsuiteClarifications', subtitle: '记录需求中的待澄清问题，跟踪处理状态避免遗漏。' },
            ],
          },
          {
            eyebrow: 'CODE',
            title: '代码分析',
            items: [
              { id: 'source', labelKey: 'pageTestsuiteSource', subtitle: '查看源码仓库提交记录与工作区状态，作为变更分析与回归的依据。' },
              { id: 'business-analysis', labelKey: 'pageTestsuiteBusinessAnalysis', subtitle: '按功能模块梳理测试点、规则与代码证据，AI 可基于当前版本补充建议。' },
              { id: 'change-impact', labelKey: 'pageTestsuiteChangeImpact', subtitle: '基于最近一次提交 diff 分析变更风险与建议补充的测试，并可生成回归清单。' },
              { id: 'regression', labelKey: 'pageTestsuiteRegression', subtitle: '基于未关闭缺陷、近期失败记录与未覆盖模块自动整理待回归清单。' },
            ],
          },
          {
            eyebrow: 'QUALITY',
            title: '质量与数据',
            items: [
              { id: 'coverage', labelKey: 'pageTestsuiteCoverage', subtitle: '审计功能模块的业务规则与测试用例覆盖情况，发现覆盖缺口。' },
              { id: 'requirement-coverage', labelKey: 'pageTestsuiteRequirementCoverage', subtitle: '从需求到规则、测试点与用例的覆盖率视图，聚焦未被覆盖的部分。' },
              { id: 'traceability', labelKey: 'pageTestsuiteTraceability', subtitle: '按功能模块串起来源文档、业务规则、测试点与测试用例，定位断开的追溯链路。' },
              { id: 'standards', labelKey: 'pageTestsuiteStandards', subtitle: '团队级测试设计、评审与追溯规范。' },
              { id: 'db-design', labelKey: 'pageTestsuiteDbDesign', subtitle: '数据库测试的数据设计与断言约定。' },
              { id: 'data', labelKey: 'pageTestsuiteData', subtitle: '需求文档、用例与经验沉淀的汇总检索入口。' },
              { id: 'settings-data', labelKey: 'pageTestsuiteSettingsData', subtitle: '项目数据表统计、备份恢复与资产导出。' },
            ],
          },
        ],
      },
      {
        id: 'api',
        labelKey: 'navApi',
        groups: [
          {
            eyebrow: 'WORKSPACE',
            title: '测试工作台',
            items: [
              { id: 'overview', labelKey: 'pageApiOverview', subtitle: '查看接口用例执行趋势、结果分布与环境表现', ownHead: true },
              { id: 'interface-coverage', labelKey: 'pageApiInterfaceCoverage', subtitle: '按模块查看接口覆盖率与尚未被用例覆盖的接口。' },
            ],
          },
          {
            eyebrow: 'CATALOG',
            title: '接口资产',
            items: [
              { id: 'interfaces', labelKey: 'pageApiInterfaces', subtitle: 'OpenAPI / Postman 导入的接口资产，可查看详情、生成用例并批量回放。' },
              {
                id: 'dependency-graph',
                labelKey: 'pageApiDependencyGraph',
                subtitle: '从响应字段到请求参数，查看每一条数据传递关系',
                ownHead: true,
              },
              { id: 'standards', labelKey: 'pageApiStandards', subtitle: '接口自动化的命名、断言与安全约定。' },
            ],
          },
          {
            eyebrow: 'COMPOSE',
            title: '用例编排',
            items: [
              { id: 'cases', labelKey: 'pageApiCases', subtitle: '用节点编排接口用例：前置 → 主接口 → 后置。' },
              { id: 'business-flows', labelKey: 'pageApiBusinessFlows', subtitle: '用业务流程把多个接口串成端到端场景，可引用到节点流。' },
              { id: 'fixtures', labelKey: 'pageApiFixtures', subtitle: '维护节点流的前置/后置夹具，跨用例复用准备与清理步骤。' },
            ],
          },
          {
            eyebrow: 'EXECUTE',
            title: '执行分析',
            items: [
              { id: 'environments', labelKey: 'pageApiEnvironments', subtitle: '维护接口执行环境：baseUrl、变量与密钥引用。' },
              { id: 'suites', labelKey: 'pageApiSuites', subtitle: '把节点流或 Web 用例编成测试套件，供执行计划按 cron 触发。' },
              { id: 'plans', labelKey: 'pageApiPlans', subtitle: '绑定套件与执行环境，按 cron 定时执行或立即执行。' },
              { id: 'reports', labelKey: 'pageApiReports', subtitle: '查看接口、节点流与 Web 的运行记录，导出报告并做失败归因。' },
            ],
          },
        ],
      },
      {
        id: 'web',
        labelKey: 'navWeb',
        groups: [
          {
            eyebrow: 'WORKSPACE',
            title: '工作台',
            items: [
              { id: 'overview', labelKey: 'pageWebOverview', subtitle: 'Web 自动化执行总览：脚本资产、回放趋势、通过率与最近活动。', ownHead: true },
              { id: 'explore', labelKey: 'pageWebExplore', subtitle: '基于视觉理解的页面自动探索测试。', experimental: true },
              { id: 'env', labelKey: 'pageWebEnv', subtitle: '维护 Web 执行环境与启动参数。' },
            ],
          },
          {
            eyebrow: 'LIBRARY',
            title: '测试资产',
            items: [
              { id: 'cases', labelKey: 'pageWebCases', subtitleKey: 'pageWebCasesSub' },
              { id: 'suite', labelKey: 'pageWebSuites', subtitle: '把 Web 脚本编成套件，供执行计划按 cron 触发。' },
              { id: 'flow', labelKey: 'pageWebFlows', subtitle: '沉淀可复用的公共步骤与页面状态。' },
            ],
          },
          {
            eyebrow: 'ANALYSIS',
            title: '分析与配置',
            items: [
              { id: 'coverage', labelKey: 'pageWebCoverage', subtitle: '按页面与功能查看 Web 用例覆盖情况。' },
              { id: 'report', labelKey: 'pageWebReports', subtitleKey: 'pageWebReportsSub' },
            ],
          },
        ],
      },
      {
        id: 'app',
        labelKey: 'navApp',
        // 分组照视频：设备与环境 / 测试资产 / 回归与报告（视频 L60）。
        groups: [
          {
            eyebrow: 'DEVICES',
            title: '设备与环境',
            items: [
              { id: 'quickstart', labelKey: 'pageAppQuickstart', subtitle: 'APP 自动化快速上手与资产概览。', ownHead: true },
              { id: 'devices', labelKey: 'pageAppDevices', subtitle: '登记安卓设备并探测 adb 执行环境，查看设备状态与占用情况。' },
              { id: 'device-workbench', labelKey: 'pageAppDeviceWorkbench', subtitle: '真机投屏与交互式操作工作台。', experimental: true },
              { id: 'env-simulator', labelKey: 'pageAppEnvSimulator', subtitle: '模拟器与移动端运行环境管理。', experimental: true },
            ],
          },
          {
            eyebrow: 'ASSETS',
            title: '测试资产',
            items: [
              { id: 'cases', labelKey: 'pageAppCases', subtitle: '维护 APP 自动化脚本资产：步骤脚本与说明。' },
              { id: 'flows', labelKey: 'pageAppFlows', subtitle: '沉淀可复用的 APP 步骤片段，供串行套件引用。', ownHead: true },
              { id: 'serial-suites', labelKey: 'pageAppSerialSuites', subtitle: '按顺序编排多个 APP 脚本资产。', ownHead: true, experimental: true },
            ],
          },
          {
            eyebrow: 'REPORTS',
            title: '回归与报告',
            items: [
              { id: 'regressions', labelKey: 'pageAppRegressions', subtitle: '按串行套件汇总移动端回归批次。', ownHead: true, experimental: true },
              { id: 'reports', labelKey: 'pageAppReports', subtitle: 'APP 运行记录与测试报告。', ownHead: true, experimental: true },
              { id: 'coverage', labelKey: 'pageAppCoverage', subtitle: '按平台统计 APP 脚本资产与套件编排覆盖。', ownHead: true, experimental: true },
            ],
          },
        ],
      },
      {
        id: 'perf',
        labelKey: 'navPerf',
        // 分组照视频：测试概览 / 测试配置 / 执行与分析（视频 L65）。
        groups: [
          {
            eyebrow: 'WORKSPACE',
            title: '测试概览',
            items: [{ id: 'overview', labelKey: 'pagePerfOverview', subtitle: '压测快速上手与近期执行、监控趋势概览。', ownHead: true }],
          },
          {
            eyebrow: 'CONFIG',
            title: '测试配置',
            items: [
              { id: 'environments', labelKey: 'pagePerfEnvironments', subtitle: '复用接口测试环境作为压测目标。' },
              { id: 'collectors', labelKey: 'pagePerfCollectors', subtitle: 'Prometheus 兼容数据源：配置采集器、运行 PromQL、保存面板，压测期间观察服务器指标。', ownHead: true },
              { id: 'datasets', labelKey: 'pagePerfDatasets', subtitle: '压测数据集：按行轮换用户名/密码/关键词等参数，让压测覆盖多组数据。', ownHead: true },
              { id: 'scenarios', labelKey: 'pagePerfScenarios', subtitle: '内置 HTTP 压测场景：目标接口、并发与持续时间。', ownHead: true },
              { id: 'plans', labelKey: 'pagePerfPlans', subtitle: '压测计划：按 cron 定时执行压测场景，也可立即执行一次并查看报告。', ownHead: true },
            ],
          },
          {
            eyebrow: 'EXECUTE',
            title: '执行与分析',
            items: [{ id: 'records', labelKey: 'pagePerfRecords', subtitle: '压测记录与报告：TPS、P95/P99、SLA 判定与逐秒吞吐。' }],
          },
        ],
      },
      {
        id: 'db',
        labelKey: 'navDb',
        groups: [
          {
            title: '数据库工作台',
            items: [
              { id: 'quickstart', labelKey: 'pageDbQuickstart', subtitle: '数据库测试快速上手与连接概览。', ownHead: true },
              { id: 'connections', labelKey: 'pageDbConnections', subtitle: '管理 PostgreSQL、MySQL 与 SQLite 只读数据库连接。' },
              { id: 'schema', labelKey: 'pageDbSchema', subtitle: '查看表结构与字段，维护字段映射约定。' },
              { id: 'sql-query', labelKey: 'pageDbSqlQuery', subtitle: '执行单条只读 SQL 查询并支持参数绑定。' },
              { id: 'shared-sql', labelKey: 'pageDbSharedSql', subtitle: '保存并复用只读 SQL 模板，可绑定连接一键运行。', ownHead: true },
            ],
          },
        ],
      },
      {
        id: 'defect',
        labelKey: 'navDefect',
        groups: [
          {
            title: '缺陷工作台',
            items: [
              { id: 'quickstart', labelKey: 'pageDefectQuickstart', subtitle: '缺陷管理快速上手与状态统计。', ownHead: true },
              { id: 'defects', labelKey: 'pageDefects', subtitle: '集中跟踪缺陷状态流转，支持列表与看板视图。' },
            ],
          },
        ],
      },
      { id: 'settings', labelKey: 'navSettings', groups: [], settings: true },
    ]

    /** 已实现页面按 `<module>:<page>` 复用现有组件；其余走占位页。 */
    /* ---------------- v1.2：接口模块资产（规范/业务流程/夹具/套件/计划）与功能测试补齐 ---------------- */

    interface ClarificationItem {
      id: string
      moduleId: string | null
      title: string
      detail: string
      status: 'open' | 'resolved'
      updatedAt: string
    }

    interface FixtureItem {
      id: string
      name: string
      description: string
      before: string
      after: string
      steps: ScenarioStepRecord[]
      updatedAt: string
    }

    interface SuiteItem {
      id: string
      name: string
      description: string
      kind: 'scenario' | 'web' | 'app'
      scenarioIds: string[]
      webScriptIds: string[]
      appScriptIds: string[]
      updatedAt: string
    }

    interface PlanItem {
      id: string
      name: string
      suiteId: string | null
      environmentId: string | null
      cron: string
      enabled: boolean
      lastRunId: string | null
      lastRunAt: string | null
      lastError: string | null
      nextRunAt: string | null
      scheduleError: string | null
      updatedAt: string
    }

    /** 静态规范页：视频里「测试规范 / 公共规范 / 数据库设计」为文档型页面，v1.2 用固定条目落地。 */
    function StaticGuidePage(props: {
      title: string
      subtitle: string
      sections: Array<{ heading: string; items: string[] }>
      links?: Array<{ label: string; moduleId: string; pageId: string }>
    }): JSX.Element {
      return h(
        'div',
        { className: 'qa-stack', style: { gap: 16 } },
        h(
          'div',
          { className: 'qa-panel' },
          h(
            'div',
            { className: 'qa-panel-head' },
            h('h3', null, props.title, h(QaInfoTip, { text: props.subtitle })),
            props.links && props.links.length > 0
              ? h(
                  'div',
                  { className: 'qa-row' },
                  props.links.map((link) => h(QaNavButton, { key: `${link.moduleId}:${link.pageId}`, moduleId: link.moduleId, pageId: link.pageId, size: 'sm' }, link.label)),
                )
              : null,
          ),
          h(
            'div',
            { style: { padding: '18px 20px', display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(280px, 1fr))', gap: 14 } },
            props.sections.map((section, idx) =>
              h(
                'div',
                {
                  key: section.heading,
                  style: {
                    border: '.5px solid var(--dsw-alias-border-l2,#e5e7eb)',
                    borderRadius: 14,
                    background: 'var(--dsw-alias-bg-layer-1,#fafafa)',
                    padding: '16px 18px',
                    display: 'flex',
                    flexDirection: 'column',
                    gap: 10,
                  },
                },
                h(
                  'div',
                  { style: { display: 'flex', alignItems: 'center', gap: 8 } },
                  h('span', { className: 'qa-qs-step-badge' }, String(idx + 1)),
                  h('h4', { style: { margin: 0, fontSize: 14, fontWeight: 600, color: 'var(--dsw-alias-label-primary,#161616)' } }, section.heading),
                ),
                h(
                  'ul',
                  { style: { margin: 0, paddingLeft: 18, display: 'flex', flexDirection: 'column', gap: 8, fontSize: 13, lineHeight: 1.7, color: 'var(--dsw-alias-label-secondary,#555)' } },
                  section.items.map((item, index) => h('li', { key: index }, item)),
                ),
              ),
            ),
          ),
        ),
      )
    }

    function ApiStandardsPage(): JSX.Element {
      return h(StaticGuidePage, {
        title: '测试规范',
        subtitle: '接口自动化的命名、断言与安全约定',
        sections: [
          { heading: '命名与结构', items: ['接口名称用「动词 + 业务对象」，如「创建订单」；', '接口按 tags 归入模块，模块名与功能模块保持一致；', '节点流按业务动作命名，如「下单主流程」「取消订单」。'] },
          { heading: '断言约定', items: ['成功用例至少断言 HTTP 状态码与一个业务字段；', '失败用例必须断言错误码/错误信息，不依赖纯状态码；', '抽取变量用于后续步骤时，用 JSONPath 从响应读取，禁止硬编码。'] },
          { heading: '执行与安全', items: ['只允许执行回环地址或白名单环境，默认仅本机；', '环境密钥用凭据引用，执行记录自动脱敏；', '批量与写操作有并发上限（3）与二次确认。'] },
        ],
        links: [{ label: '去接口管理', moduleId: 'api', pageId: 'interfaces' }, { label: '去测试用例', moduleId: 'api', pageId: 'cases' }],
      })
    }

    function TSuiteStandardsPage(): JSX.Element {
      return h(StaticGuidePage, {
        title: '公共规范',
        subtitle: '测试设计、评审与追溯的统一约定',
        sections: [
          { heading: '需求与规则', items: ['每个业务规则必须能追溯到功能需求与测试点；', '规则编号 BR-xxx 与需求段号在描述中互相引用；', '歧义点先登记待澄清事项，澄清后再补用例。'] },
          { heading: '测试设计', items: ['功能模块 → 业务规则 → 测试点 → 测试用例四级追溯；', '优先级 P0 覆盖主流程，P1 覆盖边界，P2/P3 覆盖异常组合；', 'AI 生成内容一律先草稿，人工评审通过后生效。'] },
          { heading: '评审与效率', items: ['用例状态：草稿 → 已就绪 → 弃用；评审结论独立记录；', '覆盖审计按模块查看规则/测试点/用例的缺口与草稿比例。'] },
        ],
        links: [{ label: '去功能需求', moduleId: 'testsuite', pageId: 'function-modules' }, { label: '去测试点', moduleId: 'testsuite', pageId: 'testpoints' }],
      })
    }

    function DbDesignPage(): JSX.Element {
      return h(StaticGuidePage, {
        title: '数据库设计',
        subtitle: '数据库测试的数据准备、字段映射与只读查询约定。',
        sections: [
          { heading: '表结构映射', items: ['在「数据库连接」登记测试库后，按表建立字段映射与断言模板；', '表名/字段名变更必须同步更新映射与受影响接口。'] },
          { heading: '断言约定', items: ['查询默认只读，禁止 UPDATE/DELETE（写操作仅限显式授权）；', '断言结果只保存字段级差异，敏感字段需脱敏；', '批量造数通过夹具登记，不直接写业务库。'] },
        ],
        links: [{ label: '去数据库连接', moduleId: 'db', pageId: 'connections' }],
      })
    }

    /** 业务流程：从节点流（测试用例页）派生视图，按视频提供只读清单与步骤预览。 */
    function BusinessFlowsPage(): JSX.Element {
      const list = useLoad<{ items: ScenarioRecord[] }>(() => call('/qa/api/scenarios'), [])
      const items = list.data?.items ?? []
      return h(
        'div',
        { className: 'qa-stack' },
        h(ErrorBanner, { error: list.error }),
        h(QaQuickLinks, {
          hint: '业务流程由节点流派生：在「测试用例」页新建节点流后自动出现在这里。',
          links: [{ label: '去测试用例', moduleId: 'api', pageId: 'cases' }],
        }),
        h(
          'div',
          { className: 'qa-panel' },
          h(
            'div',
            { className: 'qa-panel-head' },
            h('h3', null, `业务流程（${items.length}）`),
            h('span', { className: 'qa-hint' }, '由「测试用例 → 节点流」自动汇总，编辑请到节点流页面'),
          ),
          items.length === 0
            ? h(Empty, { text: '还没有业务流程', hint: '先在「测试用例」创建节点流（选择接口 + 断言），保存后会自动汇总到这里。', action: h(QaNavButton, { moduleId: 'api', pageId: 'cases', variant: 'primary' }, '新建节点流') })
            : h(
                'table',
                { className: 'qa-table' },
                h('thead', null, h('tr', null, h('th', null, '编号'), h('th', null, '名称'), h('th', null, '步骤'), h('th', null, '状态'), h('th', null, '更新时间'))),
                h(
                  'tbody',
                  null,
                  items.map((item) =>
                    h(
                      'tr',
                      { key: item.id },
                      h('td', { className: 'qa-mono' }, item.id),
                      h('td', null, item.name),
                      h('td', { className: 'qa-hint' }, item.steps.map((step) => step.name).join(' → ')),
                      h('td', null, h(Badge, { status: item.status })),
                      h('td', { className: 'qa-hint' }, nowText(item.updatedAt)),
                    ),
                  ),
                ),
              ),
        ),
      )
    }

    function FixturesPage(): JSX.Element {
      const list = useLoad<{ items: FixtureItem[] }>(() => call('/qa/api/fixtures'), [])
      const apis = useLoad<{ items: ApiItem[] }>(() => call('/qa/api/interfaces'), [])
      const [open, setOpen] = useState(false)
      const [editing, setEditing] = useState<FixtureItem | null>(null)
      const [name, setName] = useState('')
      const [description, setDescription] = useState('')
      const [before, setBefore] = useState('')
      const [after, setAfter] = useState('')
      const [steps, setSteps] = useState<StepDraft[]>([])
      const [error, setError] = useState<string | null>(null)
      const [busy, setBusy] = useState(false)
      const items = list.data?.items ?? []
      const openCreate = (): void => {
        setEditing(null)
        setName('')
        setDescription('')
        setBefore('')
        setAfter('')
        setSteps([])
        setError(null)
        setOpen(true)
      }
      const openEdit = (item: FixtureItem): void => {
        setEditing(item)
        setName(item.name)
        setDescription(item.description)
        setBefore(item.before)
        setAfter(item.after)
        setSteps(
          (item.steps ?? []).map((step) => ({
            kind: step.kind === 'wait' ? 'wait' : 'request',
            interfaceId: step.interfaceId ?? '',
            name: step.name ?? '',
            waitMs: String(step.waitMs ?? 0),
          })),
        )
        setError(null)
        setOpen(true)
      }
      const apiItems = apis.data?.items ?? []
      const updateStep = (index: number, patch: Partial<StepDraft>): void =>
        setSteps((prev) => prev.map((step, at) => (at === index ? { ...step, ...patch } : step)))
      const addStep = (): void => setSteps((prev) => (prev.length >= 15 ? prev : [...prev, emptyStepDraft()]))
      const removeStep = (index: number): void => setSteps((prev) => prev.filter((_, at) => at !== index))
      const moveStep = (index: number, offset: number): void =>
        setSteps((prev) => {
          const target = index + offset
          if (target < 0 || target >= prev.length) return prev
          const next = prev.slice()
          const tmp = next[index]
          next[index] = next[target]
          next[target] = tmp
          return next
        })
      const submit = async (event: React.FormEvent): Promise<void> => {
        event.preventDefault()
        for (let index = 0; index < steps.length; index += 1) {
          if (steps[index].kind === 'request' && !steps[index].interfaceId) {
            setError(`夹具第 ${index + 1} 步是调用接口，请选择接口。`)
            return
          }
        }
        setBusy(true)
        setError(null)
        try {
          const body = JSON.stringify({ name: name.trim(), description, before, after, steps: steps.map(stepDraftPayload) })
          if (editing) await call(`/qa/api/fixtures/${editing.id}`, { method: 'PATCH', body })
          else await call('/qa/api/fixtures', { method: 'POST', body })
          setOpen(false)
          await list.reload()
        } catch (err) {
          setError(err instanceof Error ? err.message : String(err))
        } finally {
          setBusy(false)
        }
      }
      return h(
        'div',
        { className: 'qa-stack' },
        h(ErrorBanner, { error: list.error ?? error }),
        h(
          'div',
          { className: 'qa-toolbar' },
          h('div', { className: 'qa-toolbar-info' }, h('strong', null, `测试夹具（${items.length}）`), h('span', { className: 'qa-hint' }, '配置可执行夹具步骤；节点流绑定夹具后先跑夹具步骤再跑节点流步骤')),
          h('button', { className: 'qa-btn qa-btn-primary', onClick: openCreate }, '新建夹具'),
        ),
        items.length === 0
          ? h(Empty, { text: '还没有测试夹具。' })
          : h(
              'table',
              { className: 'qa-table' },
              h('thead', null, h('tr', null, h('th', null, '编号'), h('th', null, '名称'), h('th', null, '执行步骤'), h('th', null, '前置步骤'), h('th', null, '后置步骤'), h('th', null, '操作'))),
              h(
                'tbody',
                null,
                items.map((item) =>
                  h(
                    'tr',
                    { key: item.id },
                    h('td', { className: 'qa-mono' }, item.id),
                    h('td', null, item.name, h('div', { className: 'qa-hint' }, item.description)),
                    h('td', { className: 'qa-hint' }, `${(item.steps ?? []).length} 步`),
                    h('td', { className: 'qa-hint', style: { whiteSpace: 'pre-wrap' } }, item.before || '—'),
                    h('td', { className: 'qa-hint', style: { whiteSpace: 'pre-wrap' } }, item.after || '—'),
                    h('td', null, h('button', { className: 'qa-btn qa-btn-sm', onClick: () => openEdit(item) }, '编辑')),
                  ),
                ),
              ),
            ),
        open
          ? h(
              Drawer,
              { title: editing ? `编辑测试夹具 ${editing.id}` : '新建测试夹具', onClose: () => setOpen(false) },
              h(
                'form',
                { onSubmit: submit },
                h(Field, { label: '名称' }, h('input', { value: name, onChange: (e: React.ChangeEvent<HTMLInputElement>) => setName(e.target.value), required: true, className: 'qa-input' })),
                h(Field, { label: '说明' }, h('textarea', { value: description, onChange: (e: React.ChangeEvent<HTMLTextAreaElement>) => setDescription(e.target.value), rows: 2, className: 'qa-input' })),
                h(
                  'div',
                  { className: 'qa-stack', style: { marginBottom: 12 } },
                  h('div', { className: 'qa-hint' }, `可执行夹具步骤（${steps.length}/15）：节点流选择该夹具后，会先按 N1、N2… 串行执行这些步骤。`),
                  steps.length === 0
                    ? h('div', { className: 'qa-hint' }, '还没有可执行步骤（仍可作为说明型夹具）。')
                    : h(
                        'div',
                        { className: 'qa-stack' },
                        steps.map((step, index) =>
                          h(
                            'div',
                            { key: index, className: 'qa-step-editor' },
                            h(
                              'div',
                              { className: 'qa-step-editor-head' },
                              h('span', { className: 'qa-flow-node' }, `F${index + 1}`),
                              h(
                                QaSelect,
                                {
                                  value: step.kind,
                                  onChange: (event: React.ChangeEvent<HTMLSelectElement>) =>
                                    updateStep(index, { kind: event.target.value === 'wait' ? 'wait' : 'request' }),
                                  'aria-label': `夹具第 ${index + 1} 步类型`,
                                },
                                h('option', { value: 'request' }, '调用接口'),
                                h('option', { value: 'wait' }, '等待'),
                              ),
                              h(
                                'div',
                                { className: 'qa-flow-actions' },
                                h('button', { type: 'button', className: 'qa-btn', disabled: index === 0, onClick: () => moveStep(index, -1) }, '上移'),
                                h('button', { type: 'button', className: 'qa-btn', disabled: index === steps.length - 1, onClick: () => moveStep(index, 1) }, '下移'),
                                h('button', { type: 'button', className: 'qa-btn', onClick: () => removeStep(index) }, '删除'),
                              ),
                            ),
                            step.kind === 'request'
                              ? h(
                                  'div',
                                  { className: 'qa-step-grid' },
                                  h(
                                    Field,
                                    { label: '接口' },
                                    h(
                                      QaSelect,
                                      {
                                        value: step.interfaceId,
                                        onChange: (event: React.ChangeEvent<HTMLSelectElement>) => updateStep(index, { interfaceId: event.target.value }),
                                        'aria-label': `夹具第 ${index + 1} 步接口`,
                                      },
                                      h('option', { value: '' }, apiItems.length > 0 ? '选择接口…' : '还没有接口'),
                                      apiItems.map((api) => h('option', { key: api.id, value: api.id }, `${api.method} ${api.path}`)),
                                    ),
                                  ),
                                  h(
                                    Field,
                                    { label: '步骤名（可空，留空自动）' },
                                    h('input', { value: step.name, maxLength: 120, onChange: (event: React.ChangeEvent<HTMLInputElement>) => updateStep(index, { name: event.target.value }), placeholder: '例如：前置 登录' }),
                                  ),
                                )
                              : h(
                                  Field,
                                  { label: '等待毫秒（0–10000）' },
                                  h('input', {
                                    type: 'number',
                                    min: 0,
                                    max: WAIT_MAX_MS,
                                    step: 100,
                                    value: step.waitMs,
                                    onChange: (event: React.ChangeEvent<HTMLInputElement>) => updateStep(index, { waitMs: event.target.value }),
                                    'aria-label': `夹具第 ${index + 1} 步等待毫秒`,
                                  }),
                                ),
                          ),
                        ),
                      ),
                  h(
                    'div',
                    { className: 'qa-row' },
                    h('button', { type: 'button', className: 'qa-btn', disabled: steps.length >= 15, onClick: addStep }, '添加夹具步骤'),
                  ),
                ),
                h(Field, { label: '前置步骤（每行一条）' }, h('textarea', { value: before, onChange: (e: React.ChangeEvent<HTMLTextAreaElement>) => setBefore(e.target.value), rows: 4, className: 'qa-input' })),
                h(Field, { label: '后置步骤（每行一条）' }, h('textarea', { value: after, onChange: (e: React.ChangeEvent<HTMLTextAreaElement>) => setAfter(e.target.value), rows: 4, className: 'qa-input' })),
                h('div', { className: 'qa-form-actions' }, h('button', { className: 'qa-btn qa-btn-primary', disabled: busy }, busy ? '保存中…' : '保存')),
              ),
            )
          : null,
      )
    }

    function SuitesPage(): JSX.Element {
      const list = useLoad<{ items: SuiteItem[] }>(() => call('/qa/api/suites'), [])
      const scenarios = useLoad<{ items: ScenarioRecord[] }>(() => call('/qa/api/scenarios'), [])
      const environments = useLoad<{ items: Array<{ id: string; name: string; baseUrl: string }> }>(() => call('/qa/api/environments'), [])
      const [open, setOpen] = useState(false)
      const [editing, setEditing] = useState<SuiteItem | null>(null)
      const [name, setName] = useState('')
      const [description, setDescription] = useState('')
      const [picked, setPicked] = useState<string[]>([])
      const [runId, setRunId] = useState<string | null>(null)
      const [envId, setEnvId] = useState('')
      const [result, setResult] = useState<string | null>(null)
      const [error, setError] = useState<string | null>(null)
      const [busy, setBusy] = useState(false)
      const items = list.data?.items ?? []
      const scenarioItems = scenarios.data?.items ?? []
      const envItems = environments.data?.items ?? []
      const openCreate = (): void => {
        setEditing(null)
        setName('')
        setDescription('')
        setPicked([])
        setError(null)
        setOpen(true)
      }
      const openEdit = (item: SuiteItem): void => {
        setEditing(item)
        setName(item.name)
        setDescription(item.description)
        setPicked([...item.scenarioIds])
        setError(null)
        setOpen(true)
      }
      const submit = async (event: React.FormEvent): Promise<void> => {
        event.preventDefault()
        setBusy(true)
        setError(null)
        try {
          const body = JSON.stringify({ name: name.trim(), description, scenarioIds: picked })
          if (editing) await call(`/qa/api/suites/${editing.id}`, { method: 'PATCH', body })
          else await call('/qa/api/suites', { method: 'POST', body })
          setOpen(false)
          await list.reload()
        } catch (err) {
          setError(err instanceof Error ? err.message : String(err))
        } finally {
          setBusy(false)
        }
      }
      const runSuite = async (item: SuiteItem): Promise<void> => {
        const environmentId = envId || envItems[0]?.id || ''
        if (!environmentId) {
          setError('先在「测试环境」创建一个环境再执行套件')
          return
        }
        setBusy(true)
        setError(null)
        setResult(null)
        try {
          const res: { results: Array<{ scenarioId: string; runId: string; status: string }> } = await call(`/qa/api/suites/${item.id}/run`, {
            method: 'POST',
            body: JSON.stringify({ environmentId }),
          })
          setRunId(null)
          setResult(`已执行 ${res.results.length} 个节点流：${res.results.map((entry) => `${entry.runId}(${entry.status})`).join('、')}`)
          await list.reload()
        } catch (err) {
          setError(err instanceof Error ? err.message : String(err))
        } finally {
          setBusy(false)
        }
      }
      return h(
        'div',
        { className: 'qa-stack' },
        h(ErrorBanner, { error: list.error ?? error }),
        h(
          'div',
          { className: 'qa-toolbar' },
          h('div', { className: 'qa-toolbar-info' }, h('strong', null, `测试套件（${items.length}）`), h('span', { className: 'qa-hint' }, '把节点流组合成回归套件，按顺序执行')),
          h(
            'div',
            { className: 'qa-toolbar-actions' },
            h(QaSelect, { className: 'qa-select', value: envId, onChange: (e: React.ChangeEvent<HTMLSelectElement>) => setEnvId(e.target.value), 'aria-label': '执行环境' },
              h('option', { value: '' }, envItems.length > 0 ? '选择执行环境' : '无可用环境'),
              ...envItems.map((env) => h('option', { key: env.id, value: env.id }, `${env.id} · ${env.name}`)),
            ),
            h('button', { className: 'qa-btn qa-btn-primary', onClick: openCreate }, '新建套件'),
          ),
        ),
        result ? h('div', { className: 'qa-success' }, result) : null,
        items.length === 0
          ? h(Empty, { text: '还没有测试套件：新建后选择节点流组合执行。' })
          : h(
              'table',
              { className: 'qa-table' },
              h('thead', null, h('tr', null, h('th', null, '编号'), h('th', null, '名称'), h('th', null, '节点流'), h('th', null, '操作'))),
              h(
                'tbody',
                null,
                items.map((item) =>
                  h(
                    'tr',
                    { key: item.id },
                    h('td', { className: 'qa-mono' }, item.id),
                    h('td', null, item.name, h('div', { className: 'qa-hint' }, item.description)),
                    h('td', { className: 'qa-hint' }, item.scenarioIds.length > 0 ? item.scenarioIds.join('、') : '—'),
                    h(
                      'td',
                      null,
                      h('button', { className: 'qa-btn qa-btn-sm', onClick: () => runSuite(item), disabled: busy }, busy ? '执行中…' : '执行'),
                      ' ',
                      h('button', { className: 'qa-btn qa-btn-sm', onClick: () => openEdit(item) }, '编辑'),
                    ),
                  ),
                ),
              ),
            ),
        open
          ? h(
              Drawer,
              { title: editing ? `编辑测试套件 ${editing.id}` : '新建测试套件', onClose: () => setOpen(false) },
              h(
                'form',
                { onSubmit: submit },
                h(Field, { label: '名称' }, h('input', { value: name, onChange: (e: React.ChangeEvent<HTMLInputElement>) => setName(e.target.value), required: true, className: 'qa-input' })),
                h(Field, { label: '说明' }, h('textarea', { value: description, onChange: (e: React.ChangeEvent<HTMLTextAreaElement>) => setDescription(e.target.value), rows: 2, className: 'qa-input' })),
                h(
                  Field,
                  { label: '节点流（按勾选顺序执行）' },
                  h(
                    'div',
                    { className: 'qa-check-list' },
                    ...scenarioItems.map((scenario) =>
                      h(
                        'label',
                        { key: scenario.id, className: 'qa-check-item' },
                        h('input', {
                          type: 'checkbox',
                          checked: picked.includes(scenario.id),
                          onChange: (e: React.ChangeEvent<HTMLInputElement>) =>
                            setPicked((prev) => (e.target.checked ? [...prev, scenario.id] : prev.filter((id) => id !== scenario.id))),
                        }),
                        ` ${scenario.id} · ${scenario.name}`,
                      ),
                    ),
                    scenarioItems.length === 0 ? h('span', { className: 'qa-hint' }, '还没有节点流，请先在「测试用例」创建。') : null,
                  ),
                ),
                h('div', { className: 'qa-form-actions' }, h('button', { className: 'qa-btn qa-btn-primary', disabled: busy }, busy ? '保存中…' : '保存')),
              ),
            )
          : null,
      )
    }

    function PlansPage(): JSX.Element {
      const list = useLoad<{ items: PlanItem[] }>(() => call('/qa/api/plans'), [])
      const suites = useLoad<{ items: SuiteItem[] }>(() => call('/qa/api/suites'), [])
      const environments = useLoad<{ items: Array<{ id: string; name: string }> }>(() => call('/qa/api/environments'), [])
      const [open, setOpen] = useState(false)
      const [name, setName] = useState('')
      const [suiteId, setSuiteId] = useState('')
      const [cron, setCron] = useState('0 9 * * 1-5')
      const [enabled, setEnabled] = useState(false)
      const [scheduleEnv, setScheduleEnv] = useState('')
      const [runEnv, setRunEnv] = useState('')
      const [message, setMessage] = useState<string | null>(null)
      const [error, setError] = useState<string | null>(null)
      const [busy, setBusy] = useState(false)
      const items = list.data?.items ?? []
      const suiteItems = suites.data?.items ?? []
      const envItems = environments.data?.items ?? []
      const submit = async (event: React.FormEvent): Promise<void> => {
        event.preventDefault()
        setBusy(true)
        setError(null)
        try {
          await call('/qa/api/plans', {
            method: 'POST',
            body: JSON.stringify({ name: name.trim(), suiteId: suiteId || null, environmentId: scheduleEnv || null, cron, enabled }),
          })
          setOpen(false)
          setName('')
          await list.reload()
        } catch (err) {
          setError(err instanceof Error ? err.message : String(err))
        } finally {
          setBusy(false)
        }
      }
      const runPlan = async (item: PlanItem): Promise<void> => {
        const environmentId = runEnv || envItems[0]?.id || ''
        if (!environmentId) {
          setError('先在「测试环境」创建一个环境再执行计划')
          return
        }
        setBusy(true)
        setError(null)
        setMessage(null)
        try {
          const res: { results: Array<{ runId: string; status: string }> } = await call(`/qa/api/plans/${item.id}/run`, {
            method: 'POST',
            body: JSON.stringify({ environmentId }),
          })
          const suite = suiteItems.find((entry) => entry.id === item.suiteId)
          const unit = suite?.kind === 'web' ? '个 Web 用例' : '个节点流'
          setMessage(`已执行 ${res.results.length} ${unit}：${res.results.map((entry) => `${entry.runId}(${entry.status})`).join('、')}`)
          await list.reload()
        } catch (err) {
          setError(err instanceof Error ? err.message : String(err))
        } finally {
          setBusy(false)
        }
      }
      const toggle = async (item: PlanItem): Promise<void> => {
        setError(null)
        try {
          await call(`/qa/api/plans/${item.id}`, {
            method: 'PATCH',
            body: JSON.stringify({ enabled: !item.enabled, environmentId: item.environmentId ?? (runEnv || null) }),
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
          { className: 'qa-toolbar' },
          h('div', { className: 'qa-toolbar-info' }, h('strong', null, `执行计划（${items.length}）`), h('span', { className: 'qa-hint' }, '绑定节点流套件或 Web 套件与执行环境后按 cron 定时执行（插件存活期间生效），也可立即执行')),
          h(
            'div',
            { className: 'qa-toolbar-actions' },
            h(QaSelect, { className: 'qa-select', value: runEnv, onChange: (e: React.ChangeEvent<HTMLSelectElement>) => setRunEnv(e.target.value), 'aria-label': '立即执行环境' },
              h('option', { value: '' }, envItems.length > 0 ? '选择执行环境' : '无可用环境'),
              ...envItems.map((env) => h('option', { key: env.id, value: env.id }, `${env.id} · ${env.name}`)),
            ),
            h('button', { className: 'qa-btn qa-btn-primary', onClick: () => setOpen(true) }, '新建计划'),
          ),
        ),
        message ? h('div', { className: 'qa-success' }, message) : null,
        items.length === 0
          ? h(Empty, { text: '还没有执行计划。启用后按 cron 定时执行，列表会显示下次执行时间。' })
          : h(
              'table',
              { className: 'qa-table' },
              h('thead', null, h('tr', null, h('th', null, '编号'), h('th', null, '名称'), h('th', null, '套件'), h('th', null, '环境'), h('th', null, '执行时间'), h('th', null, '下次执行'), h('th', null, '状态'), h('th', null, '操作'))),
              h(
                'tbody',
                null,
                items.map((item) =>
                  h(
                    'tr',
                    { key: item.id },
                    h('td', { className: 'qa-mono' }, item.id),
                    h('td', null, item.name),
                    h('td', { className: 'qa-mono' }, item.suiteId ?? '—'),
                    h('td', { className: 'qa-mono' }, item.environmentId ?? '—'),
                    h('td', { className: 'qa-mono' }, item.cron),
                    h('td', { className: 'qa-mono' }, item.nextRunAt ? nowText(item.nextRunAt) : '—'),
                    h('td', null,
                      item.enabled ? h('span', { className: 'qa-pill qa-pill-green' }, '已启用') : h('span', { className: 'qa-pill qa-pill-gray' }, '未启用'),
                      item.lastError ? h('div', { className: 'qa-hint', title: item.lastError }, `上次失败：${item.lastError.slice(0, 60)}`) : null,
                    ),
                    h(
                      'td',
                      null,
                      h('button', { className: 'qa-btn qa-btn-sm', onClick: () => runPlan(item), disabled: busy }, '立即执行'),
                      ' ',
                      h('button', { className: 'qa-btn qa-btn-sm', onClick: () => toggle(item) }, item.enabled ? '停用' : '启用'),
                    ),
                  ),
                ),
              ),
            ),
        open
          ? h(
              Drawer,
              { title: '新建执行计划', onClose: () => setOpen(false) },
              h(
                'form',
                { onSubmit: submit },
                h(Field, { label: '名称' }, h('input', { value: name, onChange: (e: React.ChangeEvent<HTMLInputElement>) => setName(e.target.value), required: true, className: 'qa-input' })),
                h(Field, { label: '测试套件' }, h(QaSelect, { value: suiteId, onChange: (e: React.ChangeEvent<HTMLSelectElement>) => setSuiteId(e.target.value), className: 'qa-select' },
                  h('option', { value: '' }, '选择测试套件'),
                  ...suiteItems.map((suite) =>
                    h('option', { key: suite.id, value: suite.id }, `${suite.id} · ${suite.name}（${suite.kind === 'web' ? 'Web 套件' : '节点流套件'}）`),
                  ),
                )),
                h(Field, { label: '执行环境（定时执行必选）' }, h(QaSelect, { value: scheduleEnv, onChange: (e: React.ChangeEvent<HTMLSelectElement>) => setScheduleEnv(e.target.value), className: 'qa-select' },
                  h('option', { value: '' }, '选择执行环境'),
                  ...envItems.map((env) => h('option', { key: env.id, value: env.id }, `${env.id} · ${env.name}`)),
                )),
                h(Field, { label: '执行时间（5 段 cron，如 0 9 * * 1-5）' }, h('input', { value: cron, onChange: (e: React.ChangeEvent<HTMLInputElement>) => setCron(e.target.value), className: 'qa-input' })),
                h(Field, { label: '启用' }, h('input', { type: 'checkbox', checked: enabled, onChange: (e: React.ChangeEvent<HTMLInputElement>) => setEnabled(e.target.checked) })),
                h('div', { className: 'qa-form-actions' }, h('button', { className: 'qa-btn qa-btn-primary', disabled: busy }, busy ? '保存中…' : '保存')),
              ),
            )
          : null,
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

    interface DbConnectionItem {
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
      meta: { createdAt: string; updatedAt?: string }
    }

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
            value: latest ? new Date(latest).toLocaleDateString() : '—',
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
          setTestState({ ok: false, message: cause instanceof Error ? cause.message : String(cause) })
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
          setTestState({ ok: false, message: text })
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
                          null,
                          h(
                            'div',
                            { className: 'qa-table-actions' },
                            h(QaButton, { size: 'sm', onClick: () => requestPageAction('db', 'schema', 'db:open-schema', { connectionId: item.id }) }, '表结构'),
                            h(QaButton, { size: 'sm', onClick: () => openEdit(item) }, '编辑'),
                            h(QaButton, { size: 'sm', variant: 'danger', onClick: () => { void remove(item) } }, '删除'),
                          ),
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
                      disabled: modalMode === 'edit',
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
      const [activeTab, setActiveTab] = useState<'structure' | 'data'>('data')
      const [filterColumn, setFilterColumn] = useState('')
      const [filterInput, setFilterInput] = useState('')
      const [appliedFilter, setAppliedFilter] = useState<{ col: string; val: string }>({ col: '', val: '' })
      const [page, setPage] = useState(1)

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
                ),
                h(
                  'div',
                  { className: 'qa-panel' },
                  h(
                    'div',
                    { className: 'qa-panel-head' },
                    h('h3', null, selectedTableFull || '请选择数据表'),
                    h('span', { className: 'qa-hint' }, detail.data ? `共 ${detail.data.rowCount} 条记录 · ${cols.length} 个字段` : ''),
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

      async function run(overrides?: { connectionId?: string; sql?: string; paramsText?: string }): Promise<void> {
        const runConnectionId = overrides?.connectionId ?? selectedId
        const runSql = (overrides?.sql ?? sql).trim()
        const runParamsText = overrides?.paramsText ?? paramsText
        setSqlError('')
        setParamError('')
        setError(null)
        setNotice(null)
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
            body: JSON.stringify({ connectionId: runConnectionId, sql: finalSql, params: parsedParams.positional }),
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

      return h(
        'div',
        { className: 'qa-stack' },
        h(ErrorBanner, { error: connections.error ?? snippets.error ?? error }),
        notice ? h('div', { className: 'qa-success' }, notice) : null,
        h(
          'div',
          { className: 'qa-panel', style: { padding: '16px 18px', display: 'flex', flexDirection: 'column', gap: 14 } },
          h(
            'div',
            { className: 'qa-row', style: { justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap' } },
            h(
              'div',
              { className: 'qa-row', style: { alignItems: 'center' } },
              h(QaButton, { variant: 'primary', disabled: busy, onClick: () => { void run() } }, busy ? '运行中…' : '运行查询'),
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
            ),
            h(
              'div',
              { className: 'qa-row', style: { alignItems: 'center' } },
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
                className: 'qa-sql-textarea',
                value: sql,
                onChange: (event: React.ChangeEvent<HTMLTextAreaElement>) => { setSql(event.target.value); setSqlError('') },
                placeholder: 'SELECT * FROM payment ORDER BY id DESC LIMIT 20',
              }),
            ),
            sqlError ? h('div', { className: 'qa-field-err' }, sqlError) : null,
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
              : h('div', { className: 'qa-hint' }, '每次执行一条只读查询；位置参数用 []，命名占位符 {{name}} 用 JSON 对象。'),
          ),
        ),
        result
          ? h(
              'div',
              { className: 'qa-panel' },
              h('div', { className: 'qa-panel-head' }, h('h3', null, '查询结果'), h('span', { className: 'qa-hint' }, `返回 ${result.rowCount} 行 · ${result.ms}ms`)),
              result.rows.length === 0
                ? h(Empty, { text: '查询没有返回数据' })
                : h(
                    'table',
                    { className: 'qa-table' },
                    h('thead', null, h('tr', null, columns.map((column) => h('th', { key: column }, column)))),
                    h('tbody', null, result.rows.map((row, index) => h('tr', { key: index }, columns.map((column) => h('td', { key: column, className: 'qa-mono' }, renderDbValue(row[column])))))),
                  ),
            )
          : null,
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

    /* ---------- Web 自动化（v1.2.2）：测试概览 / 环境配置 / 覆盖率分析 ---------- */

    /* ---------------- v1.6：性能测试（本机 HTTP 压测） ---------------- */

    interface PerfScenarioItem {
      id: string
      name: string
      description: string
      method: string
      url: string
      headers: Record<string, string>
      body: string | null
      vus: number
      durationSec: number
      datasetId: string | null
      meta: { createdAt: string; updatedAt: string }
    }

    interface PerfDatasetItem {
      id: string
      name: string
      description: string
      rows: Array<Record<string, string>>
      meta: { createdAt: string; updatedAt: string }
    }

    interface PerfPlanItem {
      id: string
      name: string
      scenarioId: string
      cron: string
      enabled: boolean
      lastRunAt: string | null
      lastRunId: string | null
      lastError: string | null
      nextRunAt?: string | null
      meta: { createdAt: string; updatedAt: string }
    }

    interface PerfResultData {
      vus: number
      durationSec: number
      total: number
      success: number
      failed: number
      avgMs: number
      p50Ms?: number
      p90Ms?: number
      p95Ms: number
      p99Ms?: number
      maxMs?: number
      tps?: number
      rps: number
      errorRate: number
      errors: Record<string, number>
      series?: Array<{ sec: number; total: number; success: number; failed: number; avgMs: number }>
      datasetRows?: number
    }

    /** 压测报告使用的默认 SLA（本机 HTTP 压测，v1.9 固定阈值）。 */
    const PERF_SLA = { p95Ms: 2000, p99Ms: 5000, errorRate: 0.01 }

    function PerfRunBadge(props: { status: string }): JSX.Element {
      return h(Badge, { status: props.status })
    }

    function PerfResultPanel(props: { result: PerfResultData; runId?: string; title?: string }): JSX.Element {
      const { result } = props
      const p50 = result.p50Ms ?? result.avgMs
      const p90 = result.p90Ms ?? result.p95Ms
      const p95 = result.p95Ms
      const p99 = result.p99Ms ?? result.p95Ms
      const maxMs = result.maxMs ?? Math.max(p99, p95)
      const tps = result.tps ?? result.rps
      const latencyMax = Math.max(1, maxMs)
      const latencyRows = [
        { key: 'p50', label: 'P50', value: p50, color: 'var(--dsw-alias-state-success-primary,#34a86b)' },
        { key: 'p90', label: 'P90', value: p90, color: 'var(--dsw-alias-state-business-primary,#247bbf)' },
        { key: 'p95', label: 'P95', value: p95, color: 'var(--dsw-alias-state-warn-primary,#f59e0b)' },
        { key: 'p99', label: 'P99', value: p99, color: 'var(--dsw-alias-state-error-primary,#ef4444)' },
        { key: 'max', label: '最大', value: maxMs, color: 'var(--dsw-alias-label-tertiary,#9ca3af)' },
      ]
      const slaRows = [
        { metric: 'P95 延迟', target: '≤ ' + PERF_SLA.p95Ms + ' ms', actual: Math.round(p95) + ' ms', pass: p95 <= PERF_SLA.p95Ms },
        { metric: 'P99 延迟', target: '≤ ' + PERF_SLA.p99Ms + ' ms', actual: Math.round(p99) + ' ms', pass: p99 <= PERF_SLA.p99Ms },
        { metric: '错误率', target: '≤ ' + (PERF_SLA.errorRate * 100).toFixed(0) + '%', actual: (result.errorRate * 100).toFixed(2) + '%', pass: result.errorRate <= PERF_SLA.errorRate },
      ]
      // 旧记录可能因一次时钟混用含负 sec（schema 已容忍）；展示时按相对秒数归零并排序，避免出现负标签。
      const series = (result.series ?? [])
        .map((point) => ({ ...point, sec: Math.max(0, point.sec) }))
        .sort((a, b) => a.sec - b.sec)
      const seriesMax = Math.max(1, ...series.map((point) => point.total))
      return h(
        'div',
        { className: 'qa-panel qa-stack' },
        h(
          'div',
          { className: 'qa-panel-head' },
          h('h3', null, props.title ?? '压测报告'),
          h('span', { className: 'qa-hint' }, (props.runId ? '运行 ' + props.runId + ' · ' : '') + '执行引擎：内置 HTTP · ' + result.vus + ' 并发 · ' + result.durationSec + 's' + (result.datasetRows ? ' · 数据行 ' + result.datasetRows : '')),
        ),
        h(
          'div',
          { className: 'qa-grid' },
          h(StatCard, { label: '请求数', value: result.total.toLocaleString(), hint: '成功 ' + result.success + ' / 失败 ' + result.failed }),
          h(StatCard, { label: 'TPS', value: tps.toFixed(1), hint: '每秒成功请求数' }),
          h(StatCard, { label: 'P95 延迟', value: Math.round(p95) + ' ms', hint: '平均 ' + Math.round(result.avgMs) + ' ms' }),
          h(StatCard, { label: 'P99 延迟', value: Math.round(p99) + ' ms', hint: '最大 ' + Math.round(maxMs) + ' ms' }),
          h(StatCard, { label: '错误率', value: (result.errorRate * 100).toFixed(2) + '%', hint: '失败 ' + result.failed + ' 个请求' }),
        ),
        h(
          'div',
          { className: 'qa-panel' },
          h('div', { className: 'qa-panel-head' }, h('h3', null, 'SLA 判定'), h('span', { className: 'qa-hint' }, '当前采用内置压测默认阈值')),
          h(
            'table',
            { className: 'qa-table' },
            h('thead', null, h('tr', null, h('th', null, '指标'), h('th', null, '目标'), h('th', null, '实测'), h('th', null, '判定'))),
            h('tbody', null, slaRows.map((row) => h('tr', { key: row.metric },
              h('td', null, row.metric),
              h('td', { className: 'qa-mono' }, row.target),
              h('td', { className: 'qa-mono' }, row.actual),
              h('td', null, h('span', { className: row.pass ? 'qa-badge qa-badge-confirmed' : 'qa-badge qa-badge-rejected' }, row.pass ? '达标' : '未达标')),
            ))),
          ),
        ),
        h(
          'div',
          { className: 'qa-panel' },
          h('div', { className: 'qa-panel-head' }, h('h3', null, '分位延迟'), h('span', { className: 'qa-hint' }, '相对最大值比例')),
          h('div', { className: 'qa-sev-list', style: { padding: '4px 2px' } }, latencyRows.map((row) => h('div', { key: row.key, className: 'qa-sev-row' },
            h('span', { className: 'qa-sev-name' }, row.label),
            h('div', { className: 'qa-sev-bar' }, h('div', { style: { width: Math.max(2, Math.round((row.value / latencyMax) * 100)) + '%', background: row.color } })),
            h('span', { className: 'qa-sev-num', style: { width: 64 } }, Math.round(row.value) + ' ms'),
          ))),
        ),
        series.length > 0
          ? h(
              'div',
              { className: 'qa-panel' },
              h('div', { className: 'qa-panel-head' }, h('h3', null, '吞吐与并发'), h('span', { className: 'qa-hint' }, '按秒统计请求数，绿色成功 / 红色失败')),
              h(
                'div',
                { className: 'qa-bars' },
                series.map((point) => {
                  const stackPx = point.total > 0 ? Math.max(3, Math.round((point.total / seriesMax) * 110)) : 0
                  const passPx = point.total > 0 ? Math.round((point.success / point.total) * stackPx) : 0
                  const failPx = Math.max(0, stackPx - passPx)
                  return h('div', { key: point.sec, className: 'qa-bar-col', title: '第 ' + point.sec + ' 秒：请求 ' + point.total + '，成功 ' + point.success + '，失败 ' + point.failed + '，平均 ' + point.avgMs + ' ms' },
                    h('div', { className: 'qa-bar-total' }, point.total > 0 ? String(point.total) : ''),
                    h('div', { className: 'qa-bar-track' },
                      point.total > 0 ? h('div', { className: 'qa-bar-stack', style: { height: stackPx } },
                        passPx > 0 ? h('div', { className: 'qa-bar-pass', style: { height: passPx } }) : null,
                        failPx > 0 ? h('div', { className: 'qa-bar-fail', style: { height: failPx } }) : null,
                      ) : null,
                    ),
                    h('div', { className: 'qa-bar-label' }, point.sec + 's'),
                  )
                }),
              ),
            )
          : h('p', { className: 'qa-hint' }, '该运行记录来自旧版本，没有逐秒序列；重新执行一次压测即可生成吞吐图。'),
        Object.keys(result.errors).length > 0
          ? h('div', { className: 'qa-hint' }, '错误分布：' + Object.entries(result.errors).map(([key, value]) => key + ' × ' + value).join('；'))
          : h('div', { className: 'qa-hint' }, '全部请求成功。'),
      )
    }
    /** 解析压测数据行文本（JSON 数组），每行转成字符串值对象。 */
    function parsePerfRows(text: string): Array<Record<string, string>> {
      const trimmed = text.trim()
      if (!trimmed) throw new Error('请填写数据行 JSON 数组')
      const parsed = JSON.parse(trimmed) as unknown
      if (!Array.isArray(parsed)) throw new Error('数据行必须是 JSON 数组')
      const rows: Array<Record<string, string>> = []
      for (const [index, item] of parsed.entries()) {
        if (!item || typeof item !== 'object' || Array.isArray(item)) throw new Error('第 ' + (index + 1) + ' 行不是对象')
        const row: Record<string, string> = {}
        for (const [key, value] of Object.entries(item as Record<string, unknown>)) row[key] = String(value ?? '')
        if (Object.keys(row).length === 0) throw new Error('第 ' + (index + 1) + ' 行没有任何字段')
        rows.push(row)
      }
      if (rows.length === 0) throw new Error('至少需要一行数据')
      return rows
    }

    function PerfScenariosPage(): JSX.Element {
      const list = useLoad<{ items: PerfScenarioItem[] }>(() => call('/qa/api/perf/scenarios'), [])
      const datasets = useLoad<{ items: PerfDatasetItem[] }>(() => call('/qa/api/perf/datasets'), [])
      const [showForm, setShowForm] = useState(false)
      const [editingId, setEditingId] = useState<string | null>(null)
      const [name, setName] = useState('')
      const [url, setUrl] = useState('http://127.0.0.1:4173/health')
      const [vus, setVus] = useState('5')
      const [durationSec, setDurationSec] = useState('10')
      const [description, setDescription] = useState('')
      const [datasetId, setDatasetId] = useState('')
      const [busy, setBusy] = useState(false)
      const [error, setError] = useState<string | null>(null)
      const [runningId, setRunningId] = useState<string | null>(null)
      const [detailId, setDetailId] = useState<string | null>(null)
      const [result, setResult] = useState<{ scenarioId: string; runId: string; data: PerfResultData } | null>(null)
      const items = list.data?.items ?? []
      const datasetItems = datasets.data?.items ?? []
      const opened = detailId ? items.find((item) => item.id === detailId) ?? null : null
      const openedResult = result && opened && result.scenarioId === opened.id ? result : null
      const datasetOf = (id: string | null): PerfDatasetItem | null => (id ? datasetItems.find((item) => item.id === id) ?? null : null)

      const openCreate = (): void => {
        setEditingId(null)
        setName('')
        setUrl('http://127.0.0.1:4173/health')
        setVus('5')
        setDurationSec('10')
        setDescription('')
        setDatasetId('')
        setError(null)
        setShowForm(true)
      }

      const openEdit = (scenario: PerfScenarioItem): void => {
        setEditingId(scenario.id)
        setName(scenario.name)
        setUrl(scenario.url)
        setVus(String(scenario.vus))
        setDurationSec(String(scenario.durationSec))
        setDescription(scenario.description)
        setDatasetId(scenario.datasetId ?? '')
        setError(null)
        setShowForm(true)
      }

      usePageAction('perf:new-scenario', openCreate)

      const submit = async (event: React.FormEvent): Promise<void> => {
        event.preventDefault()
        setBusy(true)
        setError(null)
        try {
          const body = JSON.stringify({ name, url, vus: Number(vus), durationSec: Number(durationSec), description, datasetId: datasetId === '' ? null : datasetId })
          if (editingId) await call('/qa/api/perf/scenarios/' + editingId, { method: 'PATCH', body })
          else await call('/qa/api/perf/scenarios', { method: 'POST', body })
          setShowForm(false)
          list.reload()
        } catch (cause) {
          setError(cause instanceof Error ? cause.message : String(cause))
        } finally {
          setBusy(false)
        }
      }

      const start = async (scenario: PerfScenarioItem): Promise<void> => {
        setRunningId(scenario.id)
        setError(null)
        try {
          const response = (await call('/qa/api/perf/scenarios/' + scenario.id + '/run', { method: 'POST', body: JSON.stringify({}) })) as { run: { id: string }; result: PerfResultData }
          setResult({ scenarioId: scenario.id, runId: response.run.id, data: response.result })
          setDetailId(scenario.id)
        } catch (cause) {
          setError(cause instanceof Error ? cause.message : String(cause))
        } finally {
          setRunningId(null)
        }
      }

      const remove = async (scenario: PerfScenarioItem): Promise<void> => {
        if (!(await qaConfirm('删除压测场景「' + scenario.name + '」？历史运行记录会保留。', { title: '删除压测场景' }))) return
        setBusy(true)
        setError(null)
        try {
          await call('/qa/api/perf/scenarios/' + scenario.id, { method: 'DELETE' })
          if (detailId === scenario.id) setDetailId(null)
          list.reload()
        } catch (cause) {
          setError(cause instanceof Error ? cause.message : String(cause))
        } finally {
          setBusy(false)
        }
      }

      return h(
        'div',
        { className: 'qa-stack' },
        h(ErrorBanner, { error: error ?? list.error ?? datasets.error }),
        h(PageHead, {
          title: '压测场景',
          subtitle: '执行引擎：内置并发 HTTP 客户端（1-50 并发，1-120 秒，仅回环/白名单地址）。可绑定压测数据集按行轮换请求。',
          actions: [
            h(QaButton, { key: 'd', size: 'sm', onClick: () => navigateWorkbench('perf', 'datasets') }, '压测数据集'),
            h(QaButton, { key: 'refresh', size: 'sm', onClick: () => { list.reload(); datasets.reload() } }, '刷新'),
            h(
              QaButton,
              {
                key: 'ai-gen',
                size: 'sm',
                onClick: () => {
                  setError(null)
                  void startTestModeAiTask(buildPerfScenarioAiTask(items.length)).catch((err: unknown) =>
                    setError(err instanceof Error ? err.message : String(err)),
                  )
                },
                title: '新开测试模式会话并预填上下文，让 AI 设计压测场景草稿',
              },
              'AI 生成场景',
            ),
            h(QaButton, { key: 'new', size: 'sm', variant: 'primary', onClick: openCreate }, '新建场景'),
          ],
        }),
        h(
          'div',
          { className: 'qa-panel' },
          h('div', { className: 'qa-panel-head' }, h('h3', null, '压测场景'), h('span', { className: 'qa-hint' }, items.length + ' 个场景')),
          items.length === 0
            ? h(Empty, { text: '还没有压测场景', hint: '定义目标 URL、并发与时长；绑定数据集后可按不同参数轮换压测。', action: h(QaButton, { variant: 'primary', onClick: openCreate }, '新建场景') })
            : h(
                'table',
                { className: 'qa-table' },
                h('thead', null, h('tr', null, h('th', null, '场景名称'), h('th', null, '数据集'), h('th', null, '执行引擎'), h('th', null, '负载'), h('th', null, '操作'))),
                h('tbody', null, items.map((scenario) => h('tr', { key: scenario.id },
                  h('td', null, h('div', null, h('div', null, scenario.name), h('div', { className: 'qa-mono qa-hint' }, scenario.id + ' · ' + scenario.method + ' ' + scenario.url))),
                  h('td', null, datasetOf(scenario.datasetId) ? h('span', null, datasetOf(scenario.datasetId)?.name + '（' + (datasetOf(scenario.datasetId)?.rows.length ?? 0) + ' 行）') : h('span', { className: 'qa-hint' }, '未绑定')),
                  h('td', null, '内置 HTTP'),
                  h('td', { className: 'qa-mono' }, scenario.vus + ' 并发 · ' + scenario.durationSec + 's'),
                  h('td', null, h('div', { className: 'qa-row', style: { flexWrap: 'nowrap' } },
                    h(QaButton, { size: 'sm', onClick: () => setDetailId(scenario.id) }, '查看'),
                    h(QaButton, { size: 'sm', variant: 'primary', disabled: runningId !== null, onClick: () => { void start(scenario) } }, runningId === scenario.id ? '压测中…' : '开始压测'),
                    h(QaButton, { size: 'sm', onClick: () => openEdit(scenario) }, '编辑'),
                    h(QaButton, { size: 'sm', variant: 'danger', disabled: busy, onClick: () => { void remove(scenario) } }, '删除'),
                  )),
                ))),
              ),
        ),
        showForm
          ? h(QaModal, {
              title: editingId ? '编辑压测场景' : '新建压测场景',
              description: '内置 HTTP 引擎对目标地址做固定并发压测；地址必须在回环或白名单内。绑定数据集后，请求会按行轮换替换 {{变量}}。',
              onClose: () => setShowForm(false),
              footer: h('div', { className: 'qa-row', style: { justifyContent: 'flex-end' } },
                h(QaButton, { onClick: () => setShowForm(false) }, '取消'),
                h(QaButton, { variant: 'primary', disabled: busy, onClick: () => { const form = document.getElementById('qa-perf-form'); if (form instanceof HTMLFormElement) form.requestSubmit() } }, busy ? '保存中…' : '保存场景'),
              ),
            },
            h('form', { id: 'qa-perf-form', className: 'qa-form', onSubmit: submit },
              h('label', null, '场景名称', h('input', { value: name, onChange: (event: React.ChangeEvent<HTMLInputElement>) => setName(event.target.value), placeholder: '例如：健康检查基线压测', required: true })),
              h('label', null, '目标 URL（可用 {{变量}}）', h('input', { value: url, onChange: (event: React.ChangeEvent<HTMLInputElement>) => setUrl(event.target.value), placeholder: 'http://127.0.0.1:4173/api/search?q={{keyword}}', required: true })),
              h('label', null, '压测数据集（可选）', h(QaSelect, { value: datasetId, onChange: (event: React.ChangeEvent<HTMLSelectElement>) => setDatasetId(event.target.value) },
                h('option', { value: '' }, '不使用数据集（单 URL 固定压测）'),
                datasetItems.map((dataset) => h('option', { key: dataset.id, value: dataset.id }, dataset.id + ' · ' + dataset.name + '（' + dataset.rows.length + ' 行）')),
              )),
              h('div', { className: 'qa-row', style: { gap: 12 } },
                h('label', { style: { flex: '1 1 0' } }, '并发', h('input', { type: 'number', min: 1, max: 50, value: vus, onChange: (event: React.ChangeEvent<HTMLInputElement>) => setVus(event.target.value) })),
                h('label', { style: { flex: '1 1 0' } }, '时长（秒）', h('input', { type: 'number', min: 1, max: 120, value: durationSec, onChange: (event: React.ChangeEvent<HTMLInputElement>) => setDurationSec(event.target.value) })),
              ),
              h('label', null, '说明', h('input', { value: description, onChange: (event: React.ChangeEvent<HTMLInputElement>) => setDescription(event.target.value), placeholder: '可选' })),
            ),
          )
          : null,
        opened
          ? h(Drawer, { title: opened.name, subtitle: opened.id + ' · 内置 HTTP · ' + opened.vus + ' 并发 · ' + opened.durationSec + 's', wide: true, onClose: () => setDetailId(null) },
              h('div', { className: 'qa-stack' },
                h(DrawerSection, { title: '场景定义' },
                  h('div', { className: 'qa-kv' }, h('span', null, '目标'), h('code', { className: 'qa-mono' }, opened.method + ' ' + opened.url)),
                  h('div', { className: 'qa-kv' }, h('span', null, '压测数据集'), h('span', null, datasetOf(opened.datasetId) ? datasetOf(opened.datasetId)?.id + ' · ' + datasetOf(opened.datasetId)?.name : '未绑定')),
                  h('div', { className: 'qa-kv' }, h('span', null, '请求头'), h('code', { className: 'qa-mono' }, Object.keys(opened.headers ?? {}).length > 0 ? JSON.stringify(opened.headers) : '无')),
                  h('div', { className: 'qa-kv' }, h('span', null, '请求体'), h('code', { className: 'qa-mono' }, opened.body ?? '无')),
                  opened.description ? h('p', { className: 'qa-hint' }, opened.description) : null,
                  h('div', { className: 'qa-row' },
                    h(QaButton, { variant: 'primary', disabled: runningId !== null, onClick: () => { void start(opened) } }, runningId === opened.id ? '压测中…' : '开始压测'),
                    h(QaButton, { onClick: () => { setDetailId(null); openEdit(opened) } }, '编辑场景'),
                  ),
                ),
                opened.datasetId && datasetOf(opened.datasetId)
                  ? h(DrawerSection, { title: '数据行（前 5 行）' },
                      h('table', { className: 'qa-table' },
                        h('thead', null, h('tr', null, Object.keys((datasetOf(opened.datasetId)?.rows[0] ?? {})).map((key) => h('th', { key }, key)))),
                        h('tbody', null, (datasetOf(opened.datasetId)?.rows ?? []).slice(0, 5).map((row, index) => h('tr', { key: index }, Object.keys(row).map((key) => h('td', { key, className: 'qa-mono' }, row[key]))))),
                      ),
                    )
                  : null,
                openedResult
                  ? h(PerfResultPanel, { result: openedResult.data, runId: openedResult.runId })
                  : h('p', { className: 'qa-hint' }, '本次打开还没有压测结果。点「开始压测」后在这里查看报告；历史报告在「压测记录」页。'),
              ),
            )
          : null,
      )
    }

    function PerfDatasetsPage(): JSX.Element {
      const list = useLoad<{ items: PerfDatasetItem[] }>(() => call('/qa/api/perf/datasets'), [])
      const scenarios = useLoad<{ items: PerfScenarioItem[] }>(() => call('/qa/api/perf/scenarios'), [])
      const [showForm, setShowForm] = useState(false)
      const [editingId, setEditingId] = useState<string | null>(null)
      const [name, setName] = useState('')
      const [description, setDescription] = useState('')
      const [rowsText, setRowsText] = useState('[{"username": "demo", "password": "demo123"}]')
      const [formError, setFormError] = useState<string | null>(null)
      const [busy, setBusy] = useState(false)
      const [error, setError] = useState<string | null>(null)
      const [detailId, setDetailId] = useState<string | null>(null)
      const items = list.data?.items ?? []
      const scenarioItems = scenarios.data?.items ?? []
      const opened = detailId ? items.find((item) => item.id === detailId) ?? null : null
      const totalRows = items.reduce((sum, item) => sum + item.rows.length, 0)
      const referenced = items.filter((item) => scenarioItems.some((scenario) => scenario.datasetId === item.id)).length
      const refScenarios = (id: string): PerfScenarioItem[] => scenarioItems.filter((scenario) => scenario.datasetId === id)

      const openCreate = (): void => {
        setEditingId(null)
        setName('')
        setDescription('')
        setRowsText('[{"username": "demo", "password": "demo123"}]')
        setFormError(null)
        setShowForm(true)
      }

      const openEdit = (dataset: PerfDatasetItem): void => {
        setEditingId(dataset.id)
        setName(dataset.name)
        setDescription(dataset.description)
        setRowsText(JSON.stringify(dataset.rows, null, 2))
        setFormError(null)
        setShowForm(true)
      }

      const submit = async (event: React.FormEvent): Promise<void> => {
        event.preventDefault()
        setBusy(true)
        setFormError(null)
        try {
          const rows = parsePerfRows(rowsText)
          const body = JSON.stringify({ name, description, rows })
          if (editingId) await call('/qa/api/perf/datasets/' + editingId, { method: 'PATCH', body })
          else await call('/qa/api/perf/datasets', { method: 'POST', body })
          setShowForm(false)
          list.reload()
        } catch (cause) {
          setFormError(cause instanceof Error ? cause.message : String(cause))
        } finally {
          setBusy(false)
        }
      }

      const remove = async (dataset: PerfDatasetItem): Promise<void> => {
        if (!(await qaConfirm('删除压测数据集「' + dataset.name + '」？', { title: '删除压测数据集' }))) return
        setBusy(true)
        setError(null)
        try {
          await call('/qa/api/perf/datasets/' + dataset.id, { method: 'DELETE' })
          if (detailId === dataset.id) setDetailId(null)
          list.reload()
        } catch (cause) {
          setError(cause instanceof Error ? cause.message : String(cause))
        } finally {
          setBusy(false)
        }
      }

      return h(
        'div',
        { className: 'qa-stack' },
        h(ErrorBanner, { error: error ?? list.error ?? scenarios.error }),
        h(PageHead, {
          title: '压测数据集',
          subtitle: '每行是一组 {{变量}} 值，压测场景按请求轮换使用；支持 JSON 数组或从 CSV 导入。',
          actions: [
            h(QaButton, { key: 's', size: 'sm', onClick: () => navigateWorkbench('perf', 'scenarios') }, '压测场景'),
            h(QaButton, { key: 'refresh', size: 'sm', onClick: () => list.reload() }, '刷新'),
            h(QaButton, { key: 'new', size: 'sm', variant: 'primary', onClick: openCreate }, '新建数据集'),
          ],
        }),
        h(
          'div',
          { className: 'qa-kpis' },
          h(StatCard, { label: '数据集', value: items.length, hint: '可在压测场景中绑定' }),
          h(StatCard, { label: '总数据行', value: totalRows, hint: '所有数据集的行数合计' }),
          h(StatCard, { label: '被引用', value: referenced, hint: '已被压测场景绑定的数据集' }),
        ),
        h(
          'div',
          { className: 'qa-panel' },
          h('div', { className: 'qa-panel-head' }, h('h3', null, '压测数据集'), h('span', { className: 'qa-hint' }, items.length + ' 个数据集')),
          items.length === 0
            ? h(Empty, { text: '还没有压测数据集', hint: '录入用户名/密码/关键词等参数，让压测按不同数据轮换请求。', action: h(QaButton, { variant: 'primary', onClick: openCreate }, '新建数据集') })
            : h(
                'table',
                { className: 'qa-table' },
                h('thead', null, h('tr', null, h('th', null, '编号'), h('th', null, '名称'), h('th', null, '行数'), h('th', null, '字段'), h('th', null, '引用场景'), h('th', null, '更新时间'), h('th', null, '操作'))),
                h('tbody', null, items.map((dataset) => h('tr', { key: dataset.id },
                  h('td', { className: 'qa-mono' }, dataset.id),
                  h('td', null, h('div', null, h('div', null, dataset.name), dataset.description ? h('div', { className: 'qa-hint' }, dataset.description) : null)),
                  h('td', { className: 'qa-mono' }, String(dataset.rows.length)),
                  h('td', { className: 'qa-mono' }, Object.keys(dataset.rows[0] ?? {}).slice(0, 4).join('、') || '—'),
                  h('td', null, refScenarios(dataset.id).length > 0 ? refScenarios(dataset.id).map((scenario) => scenario.id).join('、') : h('span', { className: 'qa-hint' }, '—')),
                  h('td', { className: 'qa-mono' }, nowText(dataset.meta.updatedAt)),
                  h('td', null, h('div', { className: 'qa-row', style: { flexWrap: 'nowrap' } },
                    h(QaButton, { size: 'sm', onClick: () => setDetailId(dataset.id) }, '查看'),
                    h(QaButton, { size: 'sm', onClick: () => openEdit(dataset) }, '编辑'),
                    h(QaButton, { size: 'sm', variant: 'danger', disabled: busy, onClick: () => { void remove(dataset) } }, '删除'),
                  )),
                ))),
              ),
        ),
        showForm
          ? h(QaModal, {
              title: editingId ? '编辑压测数据集' : '新建压测数据集',
              description: '数据行是 JSON 对象数组；压测时按行轮换，把 {{字段名}} 替换成对应值。',
              onClose: () => setShowForm(false),
              footer: h('div', { className: 'qa-row', style: { justifyContent: 'flex-end' } },
                h(QaButton, { onClick: () => setShowForm(false) }, '取消'),
                h(QaButton, { variant: 'primary', disabled: busy, onClick: () => { const form = document.getElementById('qa-perf-dataset-form'); if (form instanceof HTMLFormElement) form.requestSubmit() } }, busy ? '保存中…' : '保存数据集'),
              ),
            },
            h('form', { id: 'qa-perf-dataset-form', className: 'qa-form', onSubmit: submit },
              h('label', null, '数据集名称', h('input', { value: name, onChange: (event: React.ChangeEvent<HTMLInputElement>) => setName(event.target.value), placeholder: '例如：搜索关键词样本', required: true })),
              h('label', null, '说明', h('input', { value: description, onChange: (event: React.ChangeEvent<HTMLInputElement>) => setDescription(event.target.value), placeholder: '可选' })),
              h('div', { className: 'qa-row', style: { justifyContent: 'space-between', alignItems: 'center' } },
                h('span', { className: 'qa-hint' }, '数据行（JSON 数组，每行一个对象）'),
                h(CsvImportButton, { onRows: (rows) => setRowsText(JSON.stringify(rows, null, 2)), onError: setFormError }),
              ),
              h('textarea', { value: rowsText, rows: 10, onChange: (event: React.ChangeEvent<HTMLTextAreaElement>) => setRowsText(event.target.value), placeholder: '[{"keyword": "手机"}, {"keyword": "耳机"}]' }),
              h('div', { className: 'qa-hint' }, 'CSV 第一行是表头，导入后可继续手工编辑 JSON；最多 500 行。'),
              formError ? h('p', { className: 'qa-error' }, formError) : null,
            ),
          )
          : null,
        opened
          ? h(Drawer, { title: opened.name, subtitle: opened.id + ' · ' + opened.rows.length + ' 行 · ' + refScenarios(opened.id).length + ' 个场景引用', wide: true, onClose: () => setDetailId(null) },
              h('div', { className: 'qa-stack' },
                opened.description ? h('p', { className: 'qa-hint' }, opened.description) : null,
                h(DrawerSection, { title: '数据行（前 20 行）' },
                  h('table', { className: 'qa-table' },
                    h('thead', null, h('tr', null, Object.keys(opened.rows[0] ?? {}).map((key) => h('th', { key }, key)))),
                    h('tbody', null, opened.rows.slice(0, 20).map((row, index) => h('tr', { key: index }, Object.keys(row).map((key) => h('td', { key, className: 'qa-mono' }, row[key]))))),
                  ),
                ),
                h(DrawerSection, { title: '使用方式' },
                  h('p', { className: 'qa-hint' }, '到「压测场景」新建或编辑场景时选择本数据集，并在 URL/请求体/请求头里写 {{字段名}}；压测时每条请求按行轮换参数。'),
                  h('div', { className: 'qa-row' },
                    h(QaButton, { onClick: () => { setDetailId(null); openEdit(opened) } }, '编辑数据集'),
                    h(QaButton, { variant: 'primary', onClick: () => navigateWorkbench('perf', 'scenarios') }, '去压测场景'),
                  ),
                ),
              ),
            )
          : null,
      )
    }

    function PerfPlansPage(): JSX.Element {
      const list = useLoad<{ items: PerfPlanItem[] }>(() => call('/qa/api/perf/plans'), [])
      const scenarios = useLoad<{ items: PerfScenarioItem[] }>(() => call('/qa/api/perf/scenarios'), [])
      const [showForm, setShowForm] = useState(false)
      const [editingId, setEditingId] = useState<string | null>(null)
      const [name, setName] = useState('')
      const [scenarioId, setScenarioId] = useState('')
      const [cron, setCron] = useState('0 9 * * 1-5')
      const [enabled, setEnabled] = useState(true)
      const [formError, setFormError] = useState<string | null>(null)
      const [busy, setBusy] = useState(false)
      const [error, setError] = useState<string | null>(null)
      const [message, setMessage] = useState<string | null>(null)
      const [report, setReport] = useState<{ planName: string; runId: string; data: PerfResultData } | null>(null)
      const items = list.data?.items ?? []
      const scenarioItems = scenarios.data?.items ?? []
      const scenarioName = (id: string): string => scenarioItems.find((item) => item.id === id)?.name ?? id
      const enabledCount = items.filter((item) => item.enabled).length
      const nextRun = items.map((item) => item.nextRunAt).filter((value): value is string => Boolean(value)).sort()[0] ?? null
      const lastRun = items.map((item) => item.lastRunAt).filter((value): value is string => Boolean(value)).sort().at(-1) ?? null

      const openCreate = (): void => {
        setEditingId(null)
        setName('')
        setScenarioId(scenarioItems[0]?.id ?? '')
        setCron('0 9 * * 1-5')
        setEnabled(true)
        setFormError(null)
        setShowForm(true)
      }

      const openEdit = (plan: PerfPlanItem): void => {
        setEditingId(plan.id)
        setName(plan.name)
        setScenarioId(plan.scenarioId)
        setCron(plan.cron)
        setEnabled(plan.enabled)
        setFormError(null)
        setShowForm(true)
      }

      const submit = async (event: React.FormEvent): Promise<void> => {
        event.preventDefault()
        if (!scenarioId) { setFormError('请选择压测场景'); return }
        setBusy(true)
        setFormError(null)
        try {
          const body = JSON.stringify({ name, scenarioId, cron, enabled })
          if (editingId) await call('/qa/api/perf/plans/' + editingId, { method: 'PATCH', body })
          else await call('/qa/api/perf/plans', { method: 'POST', body })
          setShowForm(false)
          list.reload()
        } catch (cause) {
          setFormError(cause instanceof Error ? cause.message : String(cause))
        } finally {
          setBusy(false)
        }
      }

      const toggle = async (plan: PerfPlanItem): Promise<void> => {
        setBusy(true)
        setError(null)
        try {
          await call('/qa/api/perf/plans/' + plan.id, { method: 'PATCH', body: JSON.stringify({ enabled: !plan.enabled }) })
          list.reload()
        } catch (cause) {
          setError(cause instanceof Error ? cause.message : String(cause))
        } finally {
          setBusy(false)
        }
      }

      const runNow = async (plan: PerfPlanItem): Promise<void> => {
        setBusy(true)
        setError(null)
        setMessage(null)
        try {
          const response = (await call('/qa/api/perf/plans/' + plan.id + '/run', { method: 'POST', body: JSON.stringify({}) })) as { run: { id: string; status: string }; result: PerfResultData }
          setMessage('已执行「' + plan.name + '」：' + response.run.id + '（' + (response.run.status === 'passed' ? '通过' : '未通过') + '）')
          setReport({ planName: plan.name, runId: response.run.id, data: response.result })
          list.reload()
        } catch (cause) {
          setError(cause instanceof Error ? cause.message : String(cause))
        } finally {
          setBusy(false)
        }
      }

      const remove = async (plan: PerfPlanItem): Promise<void> => {
        if (!(await qaConfirm('删除压测计划「' + plan.name + '」？', { title: '删除压测计划' }))) return
        setBusy(true)
        setError(null)
        try {
          await call('/qa/api/perf/plans/' + plan.id, { method: 'DELETE' })
          list.reload()
        } catch (cause) {
          setError(cause instanceof Error ? cause.message : String(cause))
        } finally {
          setBusy(false)
        }
      }

      return h(
        'div',
        { className: 'qa-stack' },
        h(ErrorBanner, { error: error ?? list.error ?? scenarios.error }),
        h(PageHead, {
          title: '压测计划',
          subtitle: '按 cron 定时执行压测场景（插件存活期间生效）；也可立即执行一次并查看报告。',
          actions: [
            h(QaButton, { key: 's', size: 'sm', onClick: () => navigateWorkbench('perf', 'scenarios') }, '压测场景'),
            h(QaButton, { key: 'refresh', size: 'sm', onClick: () => list.reload() }, '刷新'),
            h(QaButton, { key: 'new', size: 'sm', variant: 'primary', onClick: openCreate }, '新建计划'),
          ],
        }),
        message ? h('p', { className: 'qa-hint' }, message) : null,
        h(
          'div',
          { className: 'qa-kpis' },
          h(StatCard, { label: '压测计划', value: items.length, hint: '定时执行的压测任务' }),
          h(StatCard, { label: '已启用', value: enabledCount, hint: '按 cron 自动执行' }),
          h(StatCard, { label: '下次执行', value: nextRun ? nowText(nextRun) : '—', hint: '最近的定时触发时间' }),
          h(StatCard, { label: '最近执行', value: lastRun ? nowText(lastRun) : '—', hint: '计划最近一次触发时间' }),
        ),
        h(
          'div',
          { className: 'qa-panel' },
          h('div', { className: 'qa-panel-head' }, h('h3', null, '压测计划'), h('span', { className: 'qa-hint' }, items.length + ' 个计划')),
          items.length === 0
            ? h(Empty, { text: '还没有压测计划', hint: '把常用压测场景按 cron 定时执行，例如每个工作日 9 点跑一次基线压测。', action: h(QaButton, { variant: 'primary', onClick: openCreate }, '新建计划') })
            : h(
                'table',
                { className: 'qa-table' },
                h('thead', null, h('tr', null, h('th', null, '编号'), h('th', null, '名称'), h('th', null, '压测场景'), h('th', null, '执行时间'), h('th', null, '状态'), h('th', null, '最近执行'), h('th', null, '操作'))),
                h('tbody', null, items.map((plan) => h('tr', { key: plan.id },
                  h('td', { className: 'qa-mono' }, plan.id),
                  h('td', null, h('div', null, h('div', null, plan.name), plan.lastError ? h('div', { className: 'qa-hint', style: { color: 'var(--dsw-alias-state-error-primary)' } }, plan.lastError) : null)),
                  h('td', null, h('div', null, h('div', null, scenarioName(plan.scenarioId)), h('div', { className: 'qa-mono qa-hint' }, plan.scenarioId))),
                  h('td', { className: 'qa-mono' }, plan.cron),
                  h('td', null, plan.enabled ? h('span', { className: 'qa-badge qa-badge-confirmed' }, '已启用') : h('span', { className: 'qa-badge qa-badge-draft' }, '已停用')),
                  h('td', { className: 'qa-hint' }, plan.lastRunAt ? nowText(plan.lastRunAt) + (plan.lastRunId ? ' · ' + plan.lastRunId : '') : '—'),
                  h('td', null, h('div', { className: 'qa-row', style: { flexWrap: 'nowrap' } },
                    h(QaButton, { size: 'sm', disabled: busy, onClick: () => { void runNow(plan) } }, '立即执行'),
                    h(QaButton, { size: 'sm', disabled: busy, onClick: () => openEdit(plan) }, '编辑'),
                    h(QaButton, { size: 'sm', disabled: busy, onClick: () => { void toggle(plan) } }, plan.enabled ? '停用' : '启用'),
                    h(QaButton, { size: 'sm', variant: 'danger', disabled: busy, onClick: () => { void remove(plan) } }, '删除'),
                  )),
                ))),
              ),
        ),
        showForm
          ? h(QaModal, {
              title: editingId ? '编辑压测计划' : '新建压测计划',
              description: '执行时间用 5 段 cron（分 时 日 月 周），例如 0 9 * * 1-5 表示工作日 9:00。',
              onClose: () => setShowForm(false),
              footer: h('div', { className: 'qa-row', style: { justifyContent: 'flex-end' } },
                h(QaButton, { onClick: () => setShowForm(false) }, '取消'),
                h(QaButton, { variant: 'primary', disabled: busy, onClick: () => { const form = document.getElementById('qa-perf-plan-form'); if (form instanceof HTMLFormElement) form.requestSubmit() } }, busy ? '保存中…' : '保存计划'),
              ),
            },
            h('form', { id: 'qa-perf-plan-form', className: 'qa-form', onSubmit: submit },
              h('label', null, '计划名称', h('input', { value: name, onChange: (event: React.ChangeEvent<HTMLInputElement>) => setName(event.target.value), placeholder: '例如：每日基线压测', required: true })),
              h('label', null, '压测场景', h(QaSelect, { value: scenarioId, onChange: (event: React.ChangeEvent<HTMLSelectElement>) => setScenarioId(event.target.value) },
                h('option', { value: '' }, '选择压测场景'),
                scenarioItems.map((scenario) => h('option', { key: scenario.id, value: scenario.id }, scenario.id + ' · ' + scenario.name)),
              )),
              h('label', null, '执行时间（5 段 cron）', h('input', { value: cron, onChange: (event: React.ChangeEvent<HTMLInputElement>) => setCron(event.target.value), placeholder: '0 9 * * 1-5', required: true })),
              h('label', { style: { flexDirection: 'row', alignItems: 'center', gap: 8 } }, h('input', { type: 'checkbox', checked: enabled, onChange: (event: React.ChangeEvent<HTMLInputElement>) => setEnabled(event.target.checked) }), '启用计划（插件存活期间按 cron 自动执行）'),
              formError ? h('p', { className: 'qa-error' }, formError) : null,
            ),
          )
          : null,
        report
          ? h(Drawer, { title: '压测报告 · ' + report.planName, subtitle: report.runId, wide: true, onClose: () => setReport(null) },
              h('div', { className: 'qa-stack' }, h(PerfResultPanel, { result: report.data, runId: report.runId })),
            )
          : null,
      )
    }

    function PerfRecordsPage(): JSX.Element {
      const list = useLoad<{ items: RunRecord[] }>(() => call('/qa/api/runs?limit=200'), [])
      const runs = (list.data?.items ?? []).filter((run) => run.kind === 'perf')
      const [openId, setOpenId] = useState<string | null>(null)
      const opened = openId ? runs.find((run) => run.id === openId) ?? null : null
      const [refreshing, setRefreshing] = useState(false)
      const refresh = (): void => {
        setRefreshing(true)
        list.reload()
        setTimeout(() => setRefreshing(false), 300)
      }
      return h(
        'div',
        { className: 'qa-stack' },
        h(ErrorBanner, { error: list.error }),
        h(
          'div',
          { className: 'qa-row', style: { alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 8 } },
          h('div', { className: 'qa-hint' }, '每条执行记录都带完整压测报告（SLA 判定、分位延迟、逐秒吞吐）；数据来自内置 HTTP 引擎。'),
          h(QaButton, { onClick: refresh, disabled: refreshing }, refreshing ? '刷新中…' : '刷新'),
        ),
        h(
          'div',
          { className: 'qa-panel' },
          h('div', { className: 'qa-panel-head' }, h('h3', null, '压测记录'), h('span', { className: 'qa-hint' }, runs.length + ' 条')),
          list.loading
            ? h(Empty, { text: '加载中…' })
            : runs.length === 0
              ? h(Empty, { text: '还没有压测记录。到「压测场景」页点「开始压测」。' })
              : h(
                  'table',
                  { className: 'qa-table' },
                  h('thead', null, h('tr', null, h('th', null, '执行对象'), h('th', null, '引擎'), h('th', null, '状态'), h('th', null, '请求数'), h('th', null, 'P95'), h('th', null, '开始时间'), h('th', null, '操作'))),
                  h('tbody', null, runs.map((run) => h('tr', { key: run.id },
                    h('td', null, h('div', null, h('div', null, run.request.method + ' ' + run.request.url), h('div', { className: 'qa-mono qa-hint' }, run.id))),
                    h('td', null, '内置 HTTP'),
                    h('td', null, h(PerfRunBadge, { status: run.status })),
                    h('td', { className: 'qa-mono' }, run.perf ? String(run.perf.total) : '—'),
                    h('td', { className: 'qa-mono' }, run.perf ? Math.round(run.perf.p95Ms) + ' ms' : '—'),
                    h('td', { className: 'qa-mono' }, nowText(run.startedAt)),
                    h('td', null, h(QaButton, { size: 'sm', onClick: () => setOpenId(run.id) }, '查看报告')),
                  ))),
                ),
        ),
        opened
          ? h(Drawer, { title: '压测报告', subtitle: opened.id + ' · ' + opened.request.method + ' ' + opened.request.url, wide: true, onClose: () => setOpenId(null) },
              opened.perf
                ? h(PerfResultPanel, { result: opened.perf as PerfResultData, runId: opened.id })
                : h(Empty, { text: '这条运行没有压测数据（可能执行失败或运行记录来自旧版本）。' }),
            )
          : null,
      )
    }
    function PerfOverviewPage(): JSX.Element {
      const scenarios = useLoad<{ items: PerfScenarioItem[] }>(() => call('/qa/api/perf/scenarios'), [])
      const runs = useLoad<{ items: RunRecord[] }>(() => call('/qa/api/runs?limit=200'), [])
      const envs = useLoad<{ items: EnvItem[] }>(() => call('/qa/api/environments'), [])
      const datasets = useLoad<{ items: PerfDatasetItem[] }>(() => call('/qa/api/perf/datasets'), [])
      const plans = useLoad<{ items: PerfPlanItem[] }>(() => call('/qa/api/perf/plans'), [])
      const collectors = useLoad<{ items: PerfCollectorItem[] }>(() => call('/qa/api/perf/collectors'), [])
      const [reportId, setReportId] = useState<string | null>(null)
      const [aiBusy, setAiBusy] = useState(false)
      const [aiError, setAiError] = useState<string | null>(null)
      const [aiSessionId, setAiSessionId] = useState<string | null>(null)
      const perfRuns = (runs.data?.items ?? []).filter((run) => run.kind === 'perf')
      const activeRuns = perfRuns.filter((run) => isRunActive(run.status))
      const last = perfRuns[0]
      const opened = reportId ? perfRuns.find((run) => run.id === reportId) ?? null : null
      useAutoRefresh(activeRuns.length > 0, () => runs.reload(), 3000)
      const refresh = (): void => {
        scenarios.reload()
        runs.reload()
        envs.reload()
        datasets.reload()
        plans.reload()
        collectors.reload()
      }
      const launchAi = async (): Promise<void> => {
        setAiBusy(true)
        setAiError(null)
        try {
          const task = await buildPerfAiTask()
          setAiSessionId(await startTestModeAiTask(task))
        } catch (cause) {
          setAiError(cause instanceof Error ? cause.message : String(cause))
        } finally {
          setAiBusy(false)
        }
      }
      return h(
        'div',
        { className: 'qa-stack' },
        h(ErrorBanner, { error: aiError ?? scenarios.error ?? runs.error ?? envs.error ?? datasets.error ?? plans.error }),
        h(PageHead, {
          title: '快速开始',
          subtitle: '快速创建压测场景、配置监控采集或发起性能瓶颈分析，并在下方查看压测概览。',
          actions: [
            h(QaButton, { key: 'new', size: 'sm', variant: 'primary', onClick: () => requestPageAction('perf', 'scenarios', 'perf:new-scenario'), title: '打开新建压测场景' }, '新建场景'),
            h(QaButton, { key: 'ai', size: 'sm', disabled: aiBusy, onClick: () => { void launchAi() }, title: '新开测试模式会话并预填压测上下文，确认后分析性能瓶颈' }, aiBusy ? '准备中…' : 'AI 分析瓶颈'),
            h(QaButton, { key: 'datasets', size: 'sm', onClick: () => navigateWorkbench('perf', 'datasets') }, '数据集'),
            h(QaButton, { key: 'plans', size: 'sm', onClick: () => navigateWorkbench('perf', 'plans') }, '计划'),
            h(QaButton, { key: 'refresh', size: 'sm', onClick: refresh, title: '重新拉取场景、数据集、计划、运行与环境' }, '刷新'),
          ],
        }),
        aiSessionId ? h('p', { className: 'qa-hint' }, '已打开测试模式新会话并预填好压测上下文，确认或补充后即可发送分析。') : null,
        h(QuickStartGrid, {
          cards: [
            { title: '配置压测环境与数据', tag: '准备阶段', desc: '复用测试环境地址并准备参数化数据集，支持绑定 Prometheus 监控采集。', cta: '去配置环境 →', onClick: () => navigateWorkbench('perf', 'environments') },
            { title: '编排压测场景', tag: 'HTTP 压测', desc: '设置目标接口、并发用户数与持续时长，或进入测试模式生成压测方案。', cta: '新建压测场景 →', onClick: () => requestPageAction('perf', 'scenarios', 'perf:new-scenario') },
            { title: '发起压测与分析', tag: '瓶颈诊断', desc: '查看吞吐量、P95/P99 与错误率趋势，一键带入测试模式分析瓶颈。', cta: 'AI 分析瓶颈 →', disabled: aiBusy, onClick: () => { void launchAi() } },
          ],
        }),
        h('h2', { className: 'qa-section-heading' }, '测试概览'),
        h(
          'div',
          { className: 'qa-kpis qa-kpis-5' },
          h(StatCard, { label: '压测环境', value: envs.data?.items.length ?? 0, hint: '复用接口测试环境（baseUrl + 变量）' }),
          h(StatCard, { label: '压测数据集', value: datasets.data?.items.length ?? 0, hint: '数据驱动压测的数据行集合' }),
          h(StatCard, { label: '压测场景', value: scenarios.data?.items.length ?? 0, hint: '内置 HTTP 引擎场景' }),
          h(StatCard, { label: '压测计划', value: plans.data?.items.length ?? 0, hint: '按 cron 定时执行场景' }),
          h(StatCard, { label: '服务器数据采集', value: collectors.data?.items.length ?? 0, hint: 'Prometheus 兼容 HTTP 数据源' }),
        ),
        h(
          'div',
          { className: 'qa-chart-grid' },
          h(
            'div',
            { className: 'qa-panel' },
            h('div', { className: 'qa-panel-head' }, h('h3', null, '当前执行'), h('span', { className: 'qa-hint' }, activeRuns.length + ' 个进行中')),
            activeRuns.length === 0
              ? h(Empty, { text: '当前没有排队或执行中的压测。' })
              : h('div', { className: 'qa-stack', style: { padding: '12px 16px' } }, activeRuns.map((run) => h('div', { key: run.id, className: 'qa-kv' },
                  h('span', null, '内置 HTTP · ' + run.request.method + ' ' + run.request.url),
                  h('span', null, nowText(run.startedAt)),
                ))),
          ),
          h(
            'div',
            { className: 'qa-panel' },
            h('div', { className: 'qa-panel-head' }, h('h3', null, '最近完成'), last ? h('span', { className: 'qa-hint' }, last.id) : null),
            last && last.perf
              ? h('div', { className: 'qa-stack', style: { padding: '12px 16px' } },
                  h('div', { className: 'qa-kv' }, h('span', null, '请求数'), h('span', { className: 'qa-mono' }, String(last.perf.total))),
                  h('div', { className: 'qa-kv' }, h('span', null, 'TPS'), h('span', { className: 'qa-mono' }, (last.perf.tps ?? last.perf.rps).toFixed(1))),
                  h('div', { className: 'qa-kv' }, h('span', null, 'P95'), h('span', { className: 'qa-mono' }, Math.round(last.perf.p95Ms) + ' ms')),
                  h('div', { className: 'qa-kv' }, h('span', null, 'P99'), h('span', { className: 'qa-mono' }, Math.round(last.perf.p99Ms ?? last.perf.p95Ms) + ' ms')),
                  h('div', { className: 'qa-kv' }, h('span', null, '错误率'), h('span', { className: 'qa-mono' }, (last.perf.errorRate * 100).toFixed(2) + '%')),
                  h('div', { className: 'qa-row' }, h(QaButton, { size: 'sm', onClick: () => setReportId(last.id) }, '查看报告')),
                )
              : h(Empty, { text: '还没有已完成的压测。' }),
          ),
        ),
        h(
          'div',
          { className: 'qa-panel' },
          h('div', { className: 'qa-panel-head' }, h('h3', null, '最近执行'), h('span', { className: 'qa-hint' }, '执行对象 / 引擎 / 状态 / 请求数 / P95 / 开始时间')),
          perfRuns.length === 0
            ? h(Empty, { text: '还没有压测执行。到「压测场景」新建场景并运行。' })
            : h(
                'table',
                { className: 'qa-table' },
                h('thead', null, h('tr', null, h('th', null, '执行对象'), h('th', null, '引擎'), h('th', null, '状态'), h('th', null, '请求数'), h('th', null, 'P95'), h('th', null, '开始时间'), h('th', null, '操作'))),
                h('tbody', null, perfRuns.slice(0, 8).map((run) => h('tr', { key: run.id },
                  h('td', null, h('div', null, h('div', null, run.request.method + ' ' + run.request.url), h('div', { className: 'qa-mono qa-hint' }, run.id))),
                  h('td', null, '内置 HTTP'),
                  h('td', null, h(PerfRunBadge, { status: run.status })),
                  h('td', { className: 'qa-mono' }, run.perf ? String(run.perf.total) : '—'),
                  h('td', { className: 'qa-mono' }, run.perf ? Math.round(run.perf.p95Ms) + ' ms' : '—'),
                  h('td', { className: 'qa-mono' }, nowText(run.startedAt)),
                  h('td', null, h(QaButton, { size: 'sm', onClick: () => setReportId(run.id) }, '查看报告')),
                ))),
              ),
        ),
        h(
          'div',
          { className: 'qa-panel' },
          h('div', { className: 'qa-panel-head' },
            h('h3', null, '服务器数据采集'),
            h('span', { className: 'qa-hint' }, collectors.loading ? '加载中…' : (collectors.data?.items.length ?? 0) + ' 个 Prometheus 兼容数据源'),
          ),
          (collectors.data?.items.length ?? 0) === 0
            ? h(Empty, {
                text: '还没有配置服务器数据采集器。',
                hint: '支持 Prometheus 兼容 HTTP 数据源；本机可用靶场 /metrics 桩验证。',
                action: h(QaButton, { variant: 'primary', onClick: () => requestPageAction('perf', 'collectors', 'perf:new-collector') }, '新建采集器'),
              })
            : h('div', { className: 'qa-stack', style: { padding: '12px 16px' } },
                (collectors.data?.items ?? []).slice(0, 3).map((collector) => h('div', { key: collector.id, className: 'qa-card qa-stack' },
                  h('div', { className: 'qa-row', style: { justifyContent: 'space-between' } },
                    h('strong', null, collector.name),
                    h('span', { className: 'qa-hint' }, collector.panels.length + ' 个面板'),
                  ),
                  h('div', { className: 'qa-hint qa-ellipsis', title: collector.baseUrl }, collector.baseUrl),
                  collector.panels.length > 0
                    ? h(PerfSparkline, { collectorId: collector.id, panel: collector.panels[0] })
                    : h('div', { className: 'qa-hint' }, '还没有保存面板；到「服务器数据采集」运行 PromQL 并保存。'),
                )),
                h('div', { className: 'qa-row' }, h(QaButton, { size: 'sm', onClick: () => navigateWorkbench('perf', 'collectors') }, '查看服务器数据采集')),
              ),
        ),
        opened
          ? h(Drawer, { title: '压测报告', subtitle: opened.id, wide: true, onClose: () => setReportId(null) },
              opened.perf ? h(PerfResultPanel, { result: opened.perf as PerfResultData, runId: opened.id }) : h(Empty, { text: '这条运行没有压测数据。' }),
            )
          : null,
      )
    }

    /* ---------------- v1.15：服务器数据采集（Prometheus 兼容 HTTP 数据源） ---------------- */

    interface PerfPanelItem {
      id: string
      name: string
      expr: string
      category: string
      unit: string
    }

    interface PerfCollectorItem {
      id: string
      name: string
      description: string
      baseUrl: string
      panels: PerfPanelItem[]
      meta: { createdAt: string; updatedAt: string }
    }

    interface PerfSeriesItem {
      metric: Record<string, string>
      points: Array<{ t: number; v: number }>
    }

    interface PerfQueryResponse {
      series: PerfSeriesItem[]
      stats: { count: number; min: number; max: number; avg: number; last: number }
      query?: { expr: string; start: number; end: number; step: number }
      fetchedAt?: string
    }

    const PERF_PANEL_CATEGORY_LABEL: Record<string, string> = { network: '网卡/主机', mysql: 'MySQL', redis: 'Redis', custom: '自定义' }

    /** 采集查询结果的极简折线图（纯 SVG，不引图表库）；用于面板与性能概览迷你曲线。 */
    function PerfLineChart(props: { series: PerfSeriesItem[]; height?: number }): JSX.Element {
      const height = props.height ?? 150
      const width = 600
      const all = props.series.flatMap((item) => item.points.map((point) => point.v))
      const min = all.length > 0 ? Math.min(...all) : 0
      const max = all.length > 0 ? Math.max(...all) : 1
      const span = max - min || 1
      const colors = [
        'var(--dsw-alias-state-business-primary,#d97757)',
        'var(--dsw-alias-state-success-primary,#22c55e)',
        'var(--dsw-alias-state-warn-primary,#f59e0b)',
        'var(--dsw-alias-state-error-primary,#ef4444)',
        'var(--dsw-alias-label-secondary,#70696b)',
      ]
      return h('div', { className: 'qa-stack', style: { padding: '0 16px 12px' } },
        h('svg', { viewBox: '0 0 ' + width + ' ' + height, width: '100%', height: String(height), role: 'img', 'aria-label': '采集查询结果折线图', style: { display: 'block' } },
          h('line', { x1: 0, y1: height - 1, x2: width, y2: height - 1, stroke: 'var(--dsw-alias-border-l2,#dedede)', strokeWidth: 1 }),
          props.series.map((item, index) => {
            const points = item.points.map((point, pointIndex) => {
              const x = item.points.length > 1 ? (pointIndex / (item.points.length - 1)) * width : width
              const y = height - 8 - ((point.v - min) / span) * (height - 24)
              return x.toFixed(1) + ',' + y.toFixed(1)
            }).join(' ')
            return h('polyline', { key: 'line-' + index, points, fill: 'none', stroke: colors[index % colors.length], strokeWidth: 1.6, strokeLinejoin: 'round' })
          }),
        ),
        h('div', { className: 'qa-hint' }, '最小 ' + min.toFixed(2) + ' / 最大 ' + max.toFixed(2) + ' · ' + props.series.length + ' 条序列'),
      )
    }

    /** 性能概览里的采集器迷你曲线：取该采集器第一个面板查询 15 分钟。 */
    function PerfSparkline(props: { collectorId: string; panel: PerfPanelItem }): JSX.Element {
      const query = useLoad<PerfQueryResponse>(() => call('/qa/api/perf/collectors/' + props.collectorId + '/query', {
        method: 'POST',
        body: JSON.stringify({ expr: props.panel.expr, rangeSeconds: 900, stepSeconds: 60 }),
      }), [props.collectorId, props.panel.id, props.panel.expr])
      if (query.loading) return h('div', { className: 'qa-hint' }, '加载面板曲线…')
      if (query.error || !query.data) return h('div', { className: 'qa-hint' }, '面板查询失败：' + (query.error ?? '未知错误'))
      return h('div', { className: 'qa-stack' },
        h('div', { className: 'qa-hint' }, props.panel.name + ' · ' + props.panel.expr),
        h(PerfLineChart, { series: query.data.series, height: 90 }),
      )
    }

    function PerfCollectorsPage(): JSX.Element {
      const list = useLoad<{ items: PerfCollectorItem[] }>(() => call('/qa/api/perf/collectors'), [])
      const collectors = list.data?.items ?? []
      const [selectedId, setSelectedId] = useState('')
      const [formOpen, setFormOpen] = useState(false)
      const [editId, setEditId] = useState<string | null>(null)
      const [formName, setFormName] = useState('')
      const [formBaseUrl, setFormBaseUrl] = useState('http://127.0.0.1:4173/metrics')
      const [formDescription, setFormDescription] = useState('')
      const [expr, setExpr] = useState('up')
      const [rangeSeconds, setRangeSeconds] = useState(900)
      const [stepSeconds, setStepSeconds] = useState(60)
      const [result, setResult] = useState<PerfQueryResponse | null>(null)
      const [busy, setBusy] = useState(false)
      const [error, setError] = useState<string | null>(null)
      const [message, setMessage] = useState<string | null>(null)
      const [panelName, setPanelName] = useState('')
      const selected = collectors.find((item) => item.id === selectedId) ?? collectors[0] ?? null
      const panelCount = collectors.reduce((sum, item) => sum + item.panels.length, 0)

      const refresh = (): void => { list.reload() }

      const openCreate = (): void => {
        setEditId(null)
        setFormName('')
        setFormBaseUrl('http://127.0.0.1:4173/metrics')
        setFormDescription('')
        setFormOpen(true)
      }

      const openEdit = (item: PerfCollectorItem): void => {
        setEditId(item.id)
        setFormName(item.name)
        setFormBaseUrl(item.baseUrl)
        setFormDescription(item.description)
        setFormOpen(true)
      }

      const saveCollector = async (event: React.FormEvent): Promise<void> => {
        event.preventDefault()
        setBusy(true)
        setError(null)
        setMessage(null)
        try {
          const body = JSON.stringify({ name: formName, baseUrl: formBaseUrl, description: formDescription })
          if (editId) await call('/qa/api/perf/collectors/' + editId, { method: 'PATCH', body })
          else await call('/qa/api/perf/collectors', { method: 'POST', body })
          setFormOpen(false)
          setMessage(editId ? '采集器已更新。' : '采集器已创建。')
          list.reload()
        } catch (cause) {
          setError(cause instanceof Error ? cause.message : String(cause))
        } finally {
          setBusy(false)
        }
      }

      const removeCollector = async (item: PerfCollectorItem): Promise<void> => {
        if (!(await qaConfirm('删除采集器「' + item.name + '」？已保存的面板会一并删除。', { title: '删除数据采集器' }))) return
        setBusy(true)
        setError(null)
        try {
          await call('/qa/api/perf/collectors/' + item.id, { method: 'DELETE' })
          setResult(null)
          setMessage('已删除采集器：' + item.id)
          list.reload()
        } catch (cause) {
          setError(cause instanceof Error ? cause.message : String(cause))
        } finally {
          setBusy(false)
        }
      }

      const runQuery = async (target: PerfCollectorItem, nextExpr?: string): Promise<void> => {
        const queryExpr = (nextExpr ?? expr).trim()
        if (!queryExpr) {
          setError('请填写 PromQL 表达式。')
          return
        }
        setBusy(true)
        setError(null)
        setMessage(null)
        try {
          const data = await call('/qa/api/perf/collectors/' + target.id + '/query', {
            method: 'POST',
            body: JSON.stringify({ expr: queryExpr, rangeSeconds, stepSeconds }),
          }) as PerfQueryResponse
          setResult(data)
          setMessage('查询成功：' + data.series.length + ' 条序列 / ' + data.stats.count + ' 个采样点。')
        } catch (cause) {
          setResult(null)
          setError(cause instanceof Error ? cause.message : String(cause))
        } finally {
          setBusy(false)
        }
      }

      const testCollector = async (target: PerfCollectorItem): Promise<void> => {
        setBusy(true)
        setError(null)
        setMessage(null)
        try {
          const data = await call('/qa/api/perf/collectors/' + target.id + '/test', { method: 'POST' }) as { latencyMs: number; samples: number; series: number }
          setMessage('连接成功：' + data.series + ' 条序列 / ' + data.samples + ' 个采样点，耗时 ' + data.latencyMs + 'ms。')
        } catch (cause) {
          setError(cause instanceof Error ? cause.message : String(cause))
        } finally {
          setBusy(false)
        }
      }

      const savePanel = async (): Promise<void> => {
        if (!selected) return
        if (!result) {
          setError('先运行一次查询，再保存为面板。')
          return
        }
        const name = panelName.trim() || (result.query?.expr ?? expr).slice(0, 60)
        const nextIndex = selected.panels.reduce((max, panel) => {
          const matched = /^PANEL-(\d+)$/.exec(panel.id)
          return matched ? Math.max(max, Number(matched[1])) : max
        }, 0) + 1
        const panel: PerfPanelItem = {
          id: 'PANEL-' + String(nextIndex).padStart(3, '0'),
          name,
          expr: result.query?.expr ?? expr.trim(),
          category: 'custom',
          unit: '',
        }
        setBusy(true)
        setError(null)
        try {
          await call('/qa/api/perf/collectors/' + selected.id, {
            method: 'PATCH',
            body: JSON.stringify({ panels: [...selected.panels, panel] }),
          })
          setPanelName('')
          setMessage('已保存面板：' + panel.id + ' · ' + panel.name)
          list.reload()
        } catch (cause) {
          setError(cause instanceof Error ? cause.message : String(cause))
        } finally {
          setBusy(false)
        }
      }

      const removePanel = async (panel: PerfPanelItem): Promise<void> => {
        if (!selected) return
        setBusy(true)
        setError(null)
        try {
          await call('/qa/api/perf/collectors/' + selected.id, {
            method: 'PATCH',
            body: JSON.stringify({ panels: selected.panels.filter((item) => item.id !== panel.id) }),
          })
          setMessage('已删除面板：' + panel.id)
          list.reload()
        } catch (cause) {
          setError(cause instanceof Error ? cause.message : String(cause))
        } finally {
          setBusy(false)
        }
      }

      return h(
        'div',
        { className: 'qa-stack' },
        h(ErrorBanner, { error: error ?? list.error }),
        h(PageHead, {
          title: '服务器数据采集',
          subtitle: 'Prometheus 兼容 HTTP 数据源：配置采集器、运行 PromQL、保存面板，用于压测期间观察服务器指标。',
          actions: [
            h(QaButton, { key: 'new', size: 'sm', variant: 'primary', onClick: openCreate }, '新建采集器'),
            h(QaButton, { key: 'refresh', size: 'sm', onClick: refresh, disabled: busy }, '刷新'),
          ],
        }),
        message ? h('div', { className: 'qa-hint' }, message) : null,
        h(
          'div',
          { className: 'qa-kpis' },
          h(StatCard, { label: '采集器', value: collectors.length, hint: 'Prometheus 兼容 HTTP 数据源' }),
          h(StatCard, { label: '已保存面板', value: panelCount, hint: '可直接复用的 PromQL 面板' }),
          h(StatCard, { label: '当前数据源', value: selected ? selected.name : '—', hint: selected ? selected.baseUrl : '还没有选择采集器' }),
        ),
        collectors.length === 0
          ? h(Empty, {
              text: '还没有配置服务器数据采集器。',
              hint: '支持 Prometheus 兼容 HTTP 数据源；本机可用靶场 /metrics 桩验证（baseUrl 填 http://127.0.0.1:4173/metrics）。',
              action: h(QaButton, { variant: 'primary', onClick: openCreate }, '新建采集器'),
            })
          : h(
              'div',
              { className: 'qa-panel' },
              h('div', { className: 'qa-panel-head' }, h('h3', null, '采集器'), h('span', { className: 'qa-hint' }, collectors.length + ' 个 · 只允许本机/白名单地址')),
              h(
                'table',
                { className: 'qa-table' },
                h('thead', null, h('tr', null, h('th', null, '编号'), h('th', null, '名称'), h('th', null, '地址'), h('th', null, '面板'), h('th', null, '更新时间'), h('th', null, '操作'))),
                h('tbody', null, collectors.map((item) => h('tr', { key: item.id },
                  h('td', { className: 'qa-mono' }, item.id),
                  h('td', null, h('div', null, item.name), item.description ? h('div', { className: 'qa-hint' }, item.description) : null),
                  h('td', { className: 'qa-mono qa-ellipsis', title: item.baseUrl }, item.baseUrl),
                  h('td', { className: 'qa-mono' }, String(item.panels.length)),
                  h('td', { className: 'qa-mono qa-hint' }, nowText(item.meta.updatedAt)),
                  h('td', null, h('div', { className: 'qa-row' },
                    h(QaButton, { size: 'sm', onClick: () => { setSelectedId(item.id); void runQuery(item) }, disabled: busy }, '查询'),
                    h(QaButton, { size: 'sm', onClick: () => { void testCollector(item) }, disabled: busy }, '测试连接'),
                    h(QaButton, { size: 'sm', onClick: () => openEdit(item) }, '编辑'),
                    h(QaButton, { size: 'sm', variant: 'danger', onClick: () => { void removeCollector(item) }, disabled: busy }, '删除'),
                  )),
                ))),
              ),
            ),
        selected
          ? h(
              'div',
              { className: 'qa-panel' },
              h('div', { className: 'qa-panel-head' }, h('h3', null, 'PromQL 查询'), h('span', { className: 'qa-hint' }, selected.id + ' · ' + selected.name)),
              h(
                'div',
                { className: 'qa-stack', style: { padding: '12px 16px' } },
                h('div', { className: 'qa-row', style: { flexWrap: 'wrap', gap: 8, alignItems: 'flex-end' } },
                  h(Field, { label: '数据源' }, h(QaSelect, { className: 'qa-select', value: selected.id, onChange: (event: React.ChangeEvent<HTMLSelectElement>) => { setSelectedId(event.target.value); setResult(null) } }, collectors.map((item) => h('option', { key: item.id, value: item.id }, item.id + ' · ' + item.name)))),
                  h(Field, { label: '时间范围' }, h(QaSelect, { className: 'qa-select', value: String(rangeSeconds), onChange: (event: React.ChangeEvent<HTMLSelectElement>) => setRangeSeconds(Number(event.target.value)) },
                    h('option', { value: '900' }, '最近 15 分钟'), h('option', { value: '3600' }, '最近 1 小时'), h('option', { value: '10800' }, '最近 3 小时'))),
                  h(Field, { label: '步长' }, h(QaSelect, { className: 'qa-select', value: String(stepSeconds), onChange: (event: React.ChangeEvent<HTMLSelectElement>) => setStepSeconds(Number(event.target.value)) },
                    h('option', { value: '30' }, '30 秒'), h('option', { value: '60' }, '60 秒'), h('option', { value: '300' }, '5 分钟'))),
                ),
                h(Field, { label: 'PromQL 表达式' }, h('textarea', { className: 'qa-textarea qa-mono', rows: 3, value: expr, placeholder: '例如：rate(node_network_receive_bytes_total[5m])', onChange: (event: React.ChangeEvent<HTMLTextAreaElement>) => setExpr(event.target.value) })),
                h('div', { className: 'qa-row' },
                  h(QaButton, { variant: 'primary', onClick: () => { if (selected) void runQuery(selected) }, disabled: busy }, busy ? '查询中…' : '运行查询'),
                  h('input', { className: 'qa-input', placeholder: '面板名称（默认取表达式）', value: panelName, onChange: (event: React.ChangeEvent<HTMLInputElement>) => setPanelName(event.target.value), style: { maxWidth: 260 } }),
                  h(QaButton, { onClick: () => { void savePanel() }, disabled: busy || !result }, '保存为面板'),
                ),
              ),
              result
                ? h('div', { className: 'qa-stack', style: { padding: '0 16px 12px' } },
                    h('div', { className: 'qa-grid' },
                      h(StatCard, { label: '采样点', value: result.stats.count, hint: '查询窗口内全部序列' }),
                      h(StatCard, { label: '最小', value: result.stats.min.toFixed(2), hint: '所有序列最小值' }),
                      h(StatCard, { label: '平均', value: result.stats.avg.toFixed(2), hint: '所有序列平均值' }),
                      h(StatCard, { label: '最大', value: result.stats.max.toFixed(2), hint: '所有序列最大值' }),
                      h(StatCard, { label: '最新', value: result.stats.last.toFixed(2), hint: '最后一个采样点' }),
                    ),
                    h(PerfLineChart, { series: result.series }),
                  )
                : h('div', { className: 'qa-hint', style: { padding: '0 16px 12px' } }, '填写表达式后点「运行查询」；查询经宿主代理到采集器，只允许本机/白名单地址。'),
              h('div', { className: 'qa-panel-head' }, h('h3', null, '已保存面板'), h('span', { className: 'qa-hint' }, selected.panels.length + ' 个')),
              selected.panels.length === 0
                ? h('div', { className: 'qa-hint', style: { padding: '0 16px 12px' } }, '还没有保存面板。运行查询后点「保存为面板」，性能概览会展示迷你曲线。')
                : h('table', { className: 'qa-table' },
                    h('thead', null, h('tr', null, h('th', null, '面板'), h('th', null, '表达式'), h('th', null, '分类'), h('th', null, '操作'))),
                    h('tbody', null, selected.panels.map((panel) => h('tr', { key: panel.id },
                      h('td', null, h('div', null, panel.name), h('div', { className: 'qa-mono qa-hint' }, panel.id)),
                      h('td', { className: 'qa-mono qa-ellipsis', title: panel.expr }, panel.expr),
                      h('td', null, PERF_PANEL_CATEGORY_LABEL[panel.category] ?? panel.category),
                      h('td', null, h('div', { className: 'qa-row' },
                        h(QaButton, { size: 'sm', onClick: () => { setExpr(panel.expr); if (selected) void runQuery(selected, panel.expr) }, disabled: busy }, '运行'),
                        h(QaButton, { size: 'sm', variant: 'danger', onClick: () => { void removePanel(panel) }, disabled: busy }, '删除'),
                      )),
                    ))),
                  ),
            )
          : null,
        formOpen
          ? h(QaModal, {
              title: editId ? '编辑采集器' : '新建采集器',
              description: '支持 Prometheus 兼容 HTTP 数据源；只允许本机或白名单地址，查询由宿主代理。',
              onClose: () => setFormOpen(false),
              footer: [h(QaButton, { key: 'cancel', onClick: () => setFormOpen(false) }, '取消'), h(QaButton, { key: 'save', variant: 'primary', disabled: busy, onClick: () => { const form = document.getElementById('qa-perf-collector-form') as HTMLFormElement | null; form?.requestSubmit() } }, '保存')],
              children: h('form', { id: 'qa-perf-collector-form', className: 'qa-form', onSubmit: (event: React.FormEvent) => { void saveCollector(event) } },
                h('label', null, '名称', h('input', { className: 'qa-input', required: true, value: formName, placeholder: '例如：本机靶场指标', onChange: (event: React.ChangeEvent<HTMLInputElement>) => setFormName(event.target.value) })),
                h('label', null, '地址（Prometheus 兼容 /api/v1/query_range）', h('input', { className: 'qa-input qa-mono', required: true, value: formBaseUrl, placeholder: 'http://127.0.0.1:4173/metrics', onChange: (event: React.ChangeEvent<HTMLInputElement>) => setFormBaseUrl(event.target.value) })),
                h('label', null, '说明（可选）', h('input', { className: 'qa-input', value: formDescription, placeholder: '例如：演示对照环境所在主机', onChange: (event: React.ChangeEvent<HTMLInputElement>) => setFormDescription(event.target.value) })),
              ),
            })
          : null,
      )
    }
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
    function WebOverviewPage(): JSX.Element {
      const scripts = useLoad<{ items: WebScript[] }>(() => call('/qa/api/webscripts'), [])
      const runs = useLoad<{ items: RunRecord[] }>(() => call('/qa/api/runs?kind=web&limit=200'), [])
      const envs = useLoad<{ items: EnvItem[] }>(() => call('/qa/api/environments'), [])
      const [openRunId, setOpenRunId] = useState<string | null>(null)
      const [rangeDays, setRangeDays] = useState(7)
      const [envFilter, setEnvFilter] = useState('')
      const scriptItems = scripts.data?.items ?? []
      const envItems = envs.data?.items ?? []
      const allRuns = runs.data?.items ?? []
      const settledAll = allRuns.filter((run) => run.status === 'passed' || run.status === 'failed' || run.status === 'error')
      const days = buildWeekTrend(settledAll, rangeDays)
      const rangeKeys = new Set(days.map((day) => day.key))
      const inRange = (run: RunRecord): boolean => rangeKeys.has(dayKey(new Date(run.startedAt)))
      const envScoped = envFilter ? settledAll.filter((run) => run.environmentId === envFilter) : settledAll
      const settled = envScoped.filter(inRange)
      const passed = settled.filter((run) => run.status === 'passed').length
      const failed = settled.length - passed
      const passRate = settled.length > 0 ? ((passed / settled.length) * 100).toFixed(1) + '%' : '—'
      const envName = new Map(envItems.map((env) => [env.id, env.name]))
      const pickedEnv = envFilter ? envItems.find((env) => env.id === envFilter) : null
      const recent = (envFilter ? allRuns.filter((run) => run.environmentId === envFilter) : allRuns).slice(0, 8)
      useAutoRefresh(allRuns.some((run) => isRunActive(run.status)), () => runs.reload(), 3000)
      const refresh = (): void => {
        scripts.reload()
        runs.reload()
        envs.reload()
      }
      const scriptName = (run: RunRecord): string => {
        const m = /^web:\/\/(.+)$/.exec(run.request?.url ?? '')
        if (!m) return run.request?.url ?? run.id
        return scriptItems.find((item) => item.id === m[1])?.name ?? m[1]
      }
      const durationText = (run: RunRecord): string => {
        if (!run.finishedAt) return '—'
        const ms = new Date(run.finishedAt).getTime() - new Date(run.startedAt).getTime()
        return ms >= 0 ? ms + 'ms' : '—'
      }
      return h(
        'div',
        { className: 'qa-stack' },
        h(ErrorBanner, { error: scripts.error ?? runs.error ?? envs.error }),
        h(PageHead, {
          title: '快速开始',
          subtitle: '快速编写或生成 Web 自动化脚本，并在下方查看近期回放趋势与通过率。',
          actions: [
            h(QaSeg, {
              key: 'range',
              value: String(rangeDays),
              items: [
                { value: '7', label: '近 7 天' },
                { value: '14', label: '近 14 天' },
                { value: '30', label: '近 30 天' },
              ],
              onChange: (value: string) => setRangeDays(Number(value)),
            }),
            h(QaSelect, {
              key: 'env',
              className: 'qa-select',
              value: envFilter,
              onChange: (event: React.ChangeEvent<HTMLSelectElement>) => setEnvFilter(event.target.value),
              'aria-label': '按测试环境筛选',
            }, h('option', { value: '' }, '全部环境'), envItems.map((env) => h('option', { key: env.id, value: env.id }, env.id + ' ' + env.name))),
            h(QaButton, { key: 'refresh', size: 'sm', onClick: refresh, title: '重新拉取脚本、运行与环境' }, '刷新'),
            h(QaButton, { key: 'new', size: 'sm', variant: 'primary', onClick: () => requestPageAction('web', 'cases', 'web:new-script'), title: '打开新建 Web 自动化脚本' }, '新建用例'),
          ],
        }),
        h(QuickStartGrid, {
          cards: [
            { title: '配置 Web 环境', tag: '环境管理', desc: '维护测试站点地址、登录态与浏览器启动参数，供所有脚本复用。', cta: '去配置环境 →', onClick: () => navigateWorkbench('web', 'env') },
            { title: '编写或生成脚本', tag: '测试模式', desc: '编写 Playwright 页面脚本，或在测试模式按自然语言生成脚本草稿。', cta: '新建脚本 →', onClick: () => requestPageAction('web', 'cases', 'web:new-script') },
            { title: '回放与查看报告', tag: '执行证据', desc: '执行脚本并留存截图、trace 与失败原因，支持一键流转缺陷。', cta: '查看报告 →', onClick: () => navigateWorkbench('web', 'report') },
          ],
        }),
        h('h2', { className: 'qa-section-heading' }, '测试概览'),
        h(
          'div',
          { className: 'qa-grid' },
          h(StatCard, { label: '自动化用例', value: scriptItems.length, hint: 'Playwright 脚本资产（可执行回放）' }),
          h(StatCard, { label: '回放执行', value: settled.length, hint: '最近 ' + rangeDays + ' 天已判定运行' }),
          h(StatCard, { label: '回放通过率', value: passRate, hint: settled.length > 0 ? passed + ' 次通过 / ' + settled.length + ' 次已判定' : '暂无执行记录' }),
          h(StatCard, { label: '探索测试点', value: '—', hint: '视觉探索测试（实验性）' }),
        ),
        h(
          'div',
          { className: 'qa-chart-grid' },
          h(RunTrendPanel, {
            title: '回放执行趋势（' + rangeDays + ' 天）',
            days,
            loading: runs.loading,
            emptyText: settledAll.length === 0 ? '还没有 Web 回放记录。到「自动化用例」执行脚本后这里会出现趋势。' : '最近 ' + rangeDays + ' 天暂无回放数据',
            spanDays: rangeDays,
          }),
          h(ResultDonutPanel, {
            title: '回放结果分布',
            total: settled.length,
            passed,
            failed,
            loading: runs.loading,
            emptyText: '暂无回放数据',
            unitLabel: '已完成回放',
          }),
        ),
        h(
          'div',
          { className: 'qa-panel' },
          h('div', { className: 'qa-panel-head' }, h('h3', null, '最近测试活动'), h('span', { className: 'qa-hint' }, pickedEnv ? '环境：' + pickedEnv.name : '全部环境 · 执行方式为脚本回放')),
          recent.length === 0
            ? h(Empty, { text: '还没有 Web 执行记录。', hint: '新建 Playwright 脚本并执行后，这里会出现回放记录与证据。', action: h(QaButton, { size: 'sm', variant: 'primary', onClick: () => requestPageAction('web', 'cases', 'web:new-script') }, '新建用例') })
            : h(
                'table',
                { className: 'qa-table' },
                h('thead', null, h('tr', null, h('th', null, '执行方式'), h('th', null, '用例'), h('th', null, '结果'), h('th', null, '开始时间'), h('th', null, '耗时'), h('th', null, '操作'))),
                h(
                  'tbody',
                  null,
                  recent.map((run) =>
                    h(
                      'tr',
                      { key: run.id },
                      h('td', null, '脚本回放'),
                      h('td', null, h('div', null, h('div', null, scriptName(run)), h('div', { className: 'qa-mono qa-hint' }, run.id))),
                      h('td', null, h('span', { className: statusMeta(run.status).className }, statusMeta(run.status).label)),
                      h('td', { className: 'qa-mono' }, nowText(run.startedAt)),
                      h('td', { className: 'qa-mono' }, durationText(run)),
                      h('td', null, h('button', { className: 'qa-btn qa-btn-sm', onClick: () => setOpenRunId(run.id) }, '查看')),
                    ),
                  ),
                ),
              ),
        ),
        openRunId ? h(RunDrawer, { runId: openRunId, onClose: () => setOpenRunId(null), onRunChange: () => runs.reload() }) : null,
      )
    }

    function WebCoveragePage(): JSX.Element {
      const scripts = useLoad<{ items: WebScript[] }>(() => call('/qa/api/webscripts'), [])
      const runs = useLoad<{ items: RunRecord[] }>(() => call('/qa/api/runs?kind=web&limit=200'), [])
      const scriptItems = scripts.data?.items ?? []
      const executedIds = new Set((runs.data?.items ?? []).map((run) => webRunScriptId(run)).filter(Boolean))
      const covered = scriptItems.filter((script) => executedIds.has(script.id) || script.lastRunId !== null)
      const uncovered = scriptItems.filter((script) => !covered.includes(script))
      const rate = scriptItems.length > 0 ? `${Math.round((covered.length / scriptItems.length) * 1000) / 10}%` : '—'
      return h(
        'div',
        { className: 'qa-stack' },
        h(ErrorBanner, { error: scripts.error ?? runs.error }),
        h(
          'div',
          { className: 'qa-grid', style: { gridTemplateColumns: 'repeat(4, minmax(0, 1fr))' } },
          h('div', { className: 'qa-card' }, h('h3', null, '自动化用例'), h('div', { className: 'qa-num' }, scriptItems.length)),
          h('div', { className: 'qa-card' }, h('h3', null, '已执行'), h('div', { className: 'qa-num' }, covered.length)),
          h('div', { className: 'qa-card' }, h('h3', null, '脚本覆盖率'), h('div', { className: 'qa-num' }, rate)),
          h('div', { className: 'qa-card' }, h('h3', null, '未覆盖'), h('div', { className: 'qa-num' }, uncovered.length)),
        ),
        h(QaQuickLinks, {
          hint: '覆盖率靠回放累积：先到「自动化用例」创建脚本并执行。',
          links: [
            { label: '去自动化用例', moduleId: 'web', pageId: 'cases' },
            { label: '看测试报告', moduleId: 'web', pageId: 'report' },
          ],
        }),
        h('div', { className: 'qa-panel' },
          h('div', { className: 'qa-panel-head' }, h('strong', null, '未覆盖用例'), h('span', { className: 'qa-hint' }, '口径：至少执行过一次的 Web 用例；页面元素级覆盖率后续版本评估')),
          uncovered.length === 0
            ? h('div', { className: 'qa-positive-state' }, h('span', { className: 'qa-pill qa-pill-green' }, '已全部覆盖'), h('span', { className: 'qa-hint' }, '所有 Web 用例都至少执行过一次；新增脚本后这里会自动列出未覆盖项。'))
            : h('ul', { className: 'qa-gap-list' }, uncovered.map((script) => h('li', { key: script.id }, `${script.id} · ${script.name}（最近更新 ${nowText(script.updatedAt)}）`))),
        ),
      )
    }

    /** Web 模块推迟页：说明能力边界与后续版本，避免误导为已实现。 */
    /**
     * 推迟页：视频里有、当前版本因外部依赖未接入的页面统一用这个组件。
     *
     * 目的不是「藏起来」，而是明确告诉用户：为什么没做、现在能用什么替代、roadmap 登记在哪；
     * 避免出现「点了没反应 / 空白占位」的观感。
     */
    function PlannedPage(props: {
      title: string
      reason: string
      now: string[]
      links?: Array<{ label: string; moduleId: string; pageId: string }>
    }): JSX.Element {
      return h(
        'div',
        { className: 'qa-stack' },
        h(
          'div',
          { className: 'qa-panel qa-planned', 'aria-label': props.title + '（实验性）' },
          h('div', { className: 'qa-planned-head' }, h('span', { className: 'qa-exp-badge' }, '实验性'), h('span', { className: 'qa-planned-kicker' }, props.title + ' · 实验阶段')),
          h('p', { className: 'qa-planned-reason' }, props.reason),
          h(
            'div',
            { className: 'qa-planned-now' },
            h('strong', null, '当前可以直接使用的能力'),
            h('ul', null, props.now.map((line, index) => h('li', { key: index }, line))),
          ),
          props.links && props.links.length > 0
            ? h(
                'div',
                { className: 'qa-planned-links' },
                props.links.map((link) =>
                  h(QaNavButton, { key: link.moduleId + ':' + link.pageId, moduleId: link.moduleId, pageId: link.pageId, size: 'sm' }, link.label),
                ),
              )
            : null,
          h('p', { className: 'qa-hint' }, '该能力依赖外部执行环境，当前处于实验阶段，建议优先使用上方已就绪的功能。'),
        ),
      )
    }

    /* ---------- Web 自动化（v1.5）：公共流程与状态 ---------- */

    interface WebFlowItem {
      id: string
      name: string
      description: string
      content: string
      meta: { createdAt: string; updatedAt: string }
    }

    function WebFlowsPage(): JSX.Element {
      const list = useLoad<{ items: WebFlowItem[] }>(() => call('/qa/api/weflows'), [])
      const [open, setOpen] = useState(false)
      const [name, setName] = useState('')
      const [description, setDescription] = useState('')
      const [content, setContent] = useState('')
      const [message, setMessage] = useState<string | null>(null)
      const [error, setError] = useState<string | null>(null)
      const [busy, setBusy] = useState(false)
      const [editingId, setEditingId] = useState<string | null>(null)
      const [editContent, setEditContent] = useState('')
      const items = list.data?.items ?? []

      function startCreate(): void {
        setOpen(true)
        setEditingId(null)
        setName('')
        setDescription('')
        setContent('')
        setMessage(null)
        setError(null)
      }

      function startEdit(flow: WebFlowItem): void {
        setOpen(true)
        setEditingId(flow.id)
        setName(flow.name)
        setDescription(flow.description)
        setContent(flow.content)
        setEditContent(flow.content)
        setMessage(null)
        setError(null)
      }

      async function save(event: React.FormEvent): Promise<void> {
        event.preventDefault()
        setBusy(true)
        setError(null)
        setMessage(null)
        try {
          if (editingId) {
            await call(`/qa/api/weflows/${editingId}`, {
              method: 'PATCH',
              body: JSON.stringify({ name, description, content }),
            })
            setMessage(`公共流程 ${editingId} 已更新`)
          } else {
            const data = await call('/qa/api/weflows', {
              method: 'POST',
              body: JSON.stringify({ name, description, content }),
            })
            setMessage(`公共流程已创建：${(data as { item?: { id?: string } }).item?.id ?? ''}`)
          }
          setOpen(false)
          list.reload()
        } catch (err) {
          setError(err instanceof Error ? err.message : String(err))
        } finally {
          setBusy(false)
        }
      }

      async function remove(flow: WebFlowItem): Promise<void> {
        if (!(await qaConfirm(`删除公共流程「${flow.name}」？`, { title: '删除公共流程' }))) return
        try {
          await call(`/qa/api/weflows/${flow.id}`, { method: 'DELETE' })
          list.reload()
        } catch (err) {
          setError(err instanceof Error ? err.message : String(err))
        }
      }

      async function copy(flow: WebFlowItem): Promise<void> {
        try {
          await navigator.clipboard.writeText(flow.content)
          setMessage(`已复制「${flow.name}」的内容，可粘贴到自动化用例脚本中`)
        } catch {
          setMessage('复制失败，请打开编辑后手动复制内容')
        }
      }

      return h(
        'div',
        { className: 'qa-stack' },
        h(ErrorBanner, { error: list.error ?? error }),
        h(
          'div',
          { className: 'qa-panel' },
          h(
            'div',
            { className: 'qa-panel-head' },
            h('h3', null, '公共流程与状态'),
            h('button', { type: 'button', className: 'qa-btn qa-btn-primary', onClick: startCreate }, '新建公共流程'),
          ),
          h('p', { className: 'qa-hint' }, '登记可复用的步骤片段（登录、准备数据、清理现场等）。v1.5 仅做资产登记与复制，执行时由用例脚本直接引用步骤内容。'),
          items.length === 0
            ? h(Empty, { text: '还没有公共流程。把常用的登录/准备数据步骤沉淀到这里，避免每个脚本重复编写。' })
            : h(
                'div',
                { style: { overflowX: 'auto' } },
                h(
                  'table',
                  { className: 'qa-table' },
                  h('thead', null, h('tr', null, h('th', null, '编号'), h('th', null, '名称'), h('th', null, '说明'), h('th', null, '字符数'), h('th', null, '更新时间'), h('th', null, '操作'))),
                  h(
                    'tbody',
                    null,
                    items.map((flow) =>
                      h(
                        'tr',
                        { key: flow.id },
                        h('td', { className: 'qa-mono' }, flow.id),
                        h('td', null, flow.name),
                        h('td', { className: 'qa-hint' }, flow.description || '—'),
                        h('td', null, String(flow.content.length)),
                        h('td', { className: 'qa-hint' }, nowText(flow.meta.updatedAt)),
                        h(
                          'td',
                          null,
                          h('button', { type: 'button', className: 'qa-btn qa-btn-sm', onClick: () => startEdit(flow) }, '编辑'),
                          h('button', { type: 'button', className: 'qa-btn qa-btn-sm', onClick: () => { void copy(flow) } }, '复制'),
                          h('button', { type: 'button', className: 'qa-btn qa-btn-sm qa-btn-danger', onClick: () => { void remove(flow) } }, '删除'),
                        ),
                      ),
                    ),
                  ),
                ),
              ),
          message ? h('div', { className: 'qa-hint' }, message) : null,
        ),
        open
          ? h(
              'form',
              { className: 'qa-panel', onSubmit: (event: React.FormEvent) => { void save(event) } },
              h('div', { className: 'qa-panel-head' }, h('h3', null, editingId ? `编辑 ${editingId}` : '新建公共流程')),
              h(Field, { label: '名称' }, h('input', { className: 'qa-input', value: name, onChange: (event: React.ChangeEvent<HTMLInputElement>) => setName(event.target.value), placeholder: '例如 登录准备数据', required: true })),
              h(Field, { label: '说明（可选）' }, h('input', { className: 'qa-input', value: description, onChange: (event: React.ChangeEvent<HTMLInputElement>) => setDescription(event.target.value) })),
              h(Field, { label: '步骤内容' }, h('textarea', { style: { minHeight: 200 }, value: content, onChange: (event: React.ChangeEvent<HTMLTextAreaElement>) => setContent(event.target.value), placeholder: '1. 打开 /login\n2. 输入 demo / demo123\n3. 等待跳转到 /', required: true })),
              h(
                'div',
                { className: 'qa-form-actions' },
                h('button', { type: 'button', className: 'qa-btn', onClick: () => setOpen(false) }, '取消'),
                h('button', { type: 'submit', className: 'qa-btn qa-btn-primary', disabled: busy }, busy ? '保存中…' : '保存'),
              ),
              editingId && editContent !== content ? h('div', { className: 'qa-hint' }, '内容已修改') : null,
            )
          : null,
      )
    }

    /* ---------- Web 自动化（v1.2.3）：测试套件（脚本批量执行） ---------- */

    function WebSuitesPage(): JSX.Element {
      const list = useLoad<{ items: SuiteItem[] }>(() => call('/qa/api/suites?kind=web'), [])
      const scripts = useLoad<{ items: WebScript[] }>(() => call('/qa/api/webscripts'), [])
      const environments = useLoad<{ items: Array<{ id: string; name: string }> }>(() => call('/qa/api/environments'), [])
      const [open, setOpen] = useState(false)
      const [name, setName] = useState('')
      const [description, setDescription] = useState('')
      const [selected, setSelected] = useState<string[]>([])
      const [runEnv, setRunEnv] = useState('')
      const [message, setMessage] = useState<string | null>(null)
      const [error, setError] = useState<string | null>(null)
      const [busy, setBusy] = useState(false)
      const items = list.data?.items ?? []
      const scriptItems = scripts.data?.items ?? []
      const envItems = environments.data?.items ?? []
      const toggleScript = (id: string): void => {
        setSelected((prev) => (prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id]))
      }
      const submit = async (event: React.FormEvent): Promise<void> => {
        event.preventDefault()
        setBusy(true)
        setError(null)
        try {
          await call('/qa/api/suites', {
            method: 'POST',
            body: JSON.stringify({ name: name.trim(), description: description.trim(), kind: 'web', webScriptIds: selected }),
          })
          setOpen(false)
          setName('')
          setDescription('')
          setSelected([])
          await list.reload()
        } catch (err) {
          setError(err instanceof Error ? err.message : String(err))
        } finally {
          setBusy(false)
        }
      }
      const runSuite = async (item: SuiteItem): Promise<void> => {
        const environmentId = runEnv || envItems[0]?.id || ''
        if (!environmentId) {
          setError('先在「环境配置」创建一个环境再执行套件')
          return
        }
        setBusy(true)
        setError(null)
        setMessage(null)
        try {
          const res: { results: Array<{ scriptId: string; runId: string; status: string }> } = await call(`/qa/api/suites/${item.id}/run`, {
            method: 'POST',
            body: JSON.stringify({ environmentId }),
          })
          setMessage(`已执行 ${res.results.length} 个 Web 用例：${res.results.map((entry) => `${entry.runId}(${entry.status})`).join('、')}`)
          await list.reload()
        } catch (err) {
          setError(err instanceof Error ? err.message : String(err))
        } finally {
          setBusy(false)
        }
      }
      return h(
        'div',
        { className: 'qa-stack' },
        h(ErrorBanner, { error: list.error ?? scripts.error ?? error }),
        h(
          'div',
          { className: 'qa-toolbar' },
          h('div', { className: 'qa-toolbar-info' }, h('strong', null, `测试套件（${items.length}）`), h('span', { className: 'qa-hint' }, '把多个 Web 自动化用例组合起来按顺序批量执行；每个用例落一条运行记录')),
          h(
            'div',
            { className: 'qa-toolbar-actions' },
            h(QaSelect, { className: 'qa-select', value: runEnv, onChange: (e: React.ChangeEvent<HTMLSelectElement>) => setRunEnv(e.target.value), 'aria-label': '批量执行环境' },
              h('option', { value: '' }, envItems.length > 0 ? '选择执行环境' : '无可用环境'),
              ...envItems.map((env) => h('option', { key: env.id, value: env.id }, `${env.id} · ${env.name}`)),
            ),
            h('button', { className: 'qa-btn qa-btn-primary', onClick: () => setOpen(true) }, '新建套件'),
          ),
        ),
        message ? h('div', { className: 'qa-success' }, message) : null,
        items.length === 0
          ? h(Empty, { text: '还没有 Web 测试套件。新建套件并选择要批量执行的用例。' })
          : h(
              'table',
              { className: 'qa-table' },
              h('thead', null, h('tr', null, h('th', null, '编号'), h('th', null, '名称'), h('th', null, '用例数'), h('th', null, '用例'), h('th', null, '更新时间'), h('th', null, '操作'))),
              h('tbody', null,
                items.map((item) => h('tr', { key: item.id },
                  h('td', { className: 'qa-mono' }, item.id),
                  h('td', null, item.name),
                  h('td', { className: 'qa-mono' }, item.webScriptIds.length),
                  h('td', { className: 'qa-mono' }, item.webScriptIds.join('、') || '—'),
                  h('td', { className: 'qa-mono' }, nowText(item.updatedAt)),
                  h('td', null, h('button', { className: 'qa-btn qa-btn-sm', onClick: () => runSuite(item), disabled: busy }, '批量执行')),
                )),
              ),
            ),
        open
          ? h(
              Drawer,
              { title: '新建 Web 测试套件', onClose: () => setOpen(false) },
              h(
                'form',
                { onSubmit: submit },
                h(Field, { label: '名称' }, h('input', { value: name, onChange: (e: React.ChangeEvent<HTMLInputElement>) => setName(e.target.value), required: true, className: 'qa-input' })),
                h(Field, { label: '说明' }, h('textarea', { value: description, onChange: (e: React.ChangeEvent<HTMLTextAreaElement>) => setDescription(e.target.value), className: 'qa-textarea', rows: 3 })),
                h(Field, { label: '选择用例（按顺序执行）' },
                  scriptItems.length === 0
                    ? h('p', { className: 'qa-hint' }, '还没有 Web 自动化用例，请先到「自动化用例」新建。')
                    : h('div', { className: 'qa-check-list' },
                        scriptItems.map((script) => h('label', { key: script.id, className: 'qa-check-item' },
                          h('input', { type: 'checkbox', checked: selected.includes(script.id), onChange: () => toggleScript(script.id) }),
                          h('span', null, `${script.id} · ${script.name}`),
                        )),
                      ),
                ),
                h('div', { className: 'qa-form-actions' }, h('button', { className: 'qa-btn qa-btn-primary', disabled: busy }, busy ? '保存中…' : '保存')),
              ),
            )
          : null,
      )
    }

    /** 源码与版本：只读 Git 信息；AI 变更影响分析已独立到「变更影响」页（v1.9）。 */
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
    function DbQuickstartPage(): JSX.Element {
      const conns = useLoad<{ items: Array<{ id: string; name: string }> }>(() => call('/qa/api/db/connections'), [])
      const snippets = useLoad<{ items: Array<{ id: string }> }>(() => call('/qa/api/sqlsnippets'), [])
      const refresh = (): void => {
        conns.reload()
        snippets.reload()
      }
      const firstConn = conns.data?.items[0] ?? null
      return h(
        'div',
        { className: 'qa-stack' },
        h(ErrorBanner, { error: conns.error ?? snippets.error }),
        h(PageHead, {
          title: '快速开始',
          subtitle: '连接本机数据库、查看表结构或用自然语言生成只读 SQL，下方展示当前数据资产概览。',
          actions: [
            h(QaButton, { key: 'refresh', size: 'sm', onClick: refresh }, '刷新'),
            h(QaButton, { key: 'ai', size: 'sm', onClick: () => { void startTestModeAiTask(buildDbSqlAiTask(firstConn, '')) } }, 'AI 生成 SQL'),
            h(QaButton, { key: 'new', size: 'sm', variant: 'primary', onClick: () => navigateWorkbench('db', 'connections') }, '新建连接'),
          ],
        }),
        h(QuickStartGrid, {
          cards: [
            { title: '新建数据库连接', tag: '多引擎支持', desc: '按测试环境配置 MySQL / PostgreSQL / SQLite 连接并测试连通性。', cta: '去配置连接 →', onClick: () => navigateWorkbench('db', 'connections') },
            { title: '浏览表结构与数据', tag: '数据库客户端', desc: '查看全部数据表、字段定义与实时表数据，支持按字段筛选与分页。', cta: '打开表结构 →', onClick: () => navigateWorkbench('db', 'schema') },
            { title: '执行 SQL 与沉淀模板', tag: 'AI 辅助', desc: '运行只读 SQL 或用自然语言生成查询，常用语句一键另存为公共 SQL。', cta: '进入 SQL 查询 →', onClick: () => navigateWorkbench('db', 'sql-query') },
          ],
        }),
        h('h2', { className: 'qa-section-heading' }, '测试概览'),
        h(
          'div',
          { className: 'qa-grid' },
          h(StatCard, { label: '数据库连接', value: conns.data?.items.length ?? 0, hint: '当前可用的只读数据库连接数' }),
          h(StatCard, { label: '公共 SQL 模板', value: snippets.data?.items.length ?? 0, hint: '已沉淀的可复用查询与校验模板' }),
        ),
      )
    }

    /** 缺陷管理「快速开始」：新手引导 + 缺陷状态概览。 */
    function DefectQuickstartPage(): JSX.Element {
      const defects = useLoad<{ items: Array<{ id: string; status: string; severity?: string }> }>(() => call('/qa/api/defects'), [])
      const items = defects.data?.items ?? []
      const openCount = items.filter((d) => d.status === 'open').length
      const progressCount = items.filter((d) => d.status === 'in_progress').length
      const doneCount = items.filter((d) => d.status === 'resolved' || d.status === 'closed').length
      return h(
        'div',
        { className: 'qa-stack' },
        h(ErrorBanner, { error: defects.error }),
        h(PageHead, {
          title: '快速开始',
          subtitle: '快速登记缺陷、从失败记录排查提单，或在下方查看当前缺陷处理进度。',
          actions: [
            h(QaButton, { key: 'refresh', size: 'sm', onClick: () => defects.reload() }, '刷新'),
            h(QaButton, { key: 'list', size: 'sm', variant: 'primary', onClick: () => navigateWorkbench('defect', 'defects') }, '查看缺陷列表'),
          ],
        }),
        h(QuickStartGrid, {
          cards: [
            { title: '登记或转提缺陷', tag: '缺陷列表', desc: '手工登记缺陷或从失败运行详情一键提单，支持列表与看板视图。', cta: '进入缺陷列表 →', onClick: () => navigateWorkbench('defect', 'defects') },
            { title: '跟踪修复与复测闭环', tag: '测试模式', desc: '追踪状态流转并结合测试模式分析高风险模块与待回归清单。', cta: 'AI 分析缺陷 →', onClick: () => { void startTestModeAiTask({ title: '请汇总并分析当前工作区的未关闭缺陷：', skill: 'qa-failure-triage', instruction: '请依据 `qa-failure-triage` 技能的缺陷分析流程输出建议，具体要求如下：\n\n1. **风险分级**：按严重程度与所属模块梳理当前未关闭的高风险问题。\n2. **回归建议**：给出优先修复顺序及后续复测回归清单。', context: `- 缺陷总数：${items.length} 个（待处理 ${openCount} 个，处理中 ${progressCount} 个）` }) } },
          ],
        }),
        h('h2', { className: 'qa-section-heading' }, '测试概览'),
        h(
          'div',
          { className: 'qa-grid' },
          h(StatCard, { label: '缺陷总数', value: items.length, hint: '当前项目累计登记的缺陷' }),
          h(StatCard, { label: '待处理', value: openCount, hint: '等待定位与认领的缺陷' }),
          h(StatCard, { label: '处理中', value: progressCount, hint: '正在修复或验证中的缺陷' }),
          h(StatCard, { label: '已解决 / 关闭', value: doneCount, hint: '已完成修复并关闭的缺陷' }),
        ),
      )
    }

    const PAGE_RENDERERS: Record<string, () => JSX.Element> = {
      'app:quickstart': AppQuickstartPage,
      'db:quickstart': DbQuickstartPage,
      'defect:quickstart': DefectQuickstartPage,
      'testsuite:overview': OverviewTab,
      'testsuite:docs': DocsTab,
      'testsuite:testpoints': TestPointsTab,
      'testsuite:function-modules': FunctionModulesPage,
      'testsuite:business-rules': BusinessRulesPage,
      'testsuite:cases': FunctionalCasesPage,
      'testsuite:standards': TSuiteStandardsPage,
      'testsuite:db-design': DbDesignPage,
      'testsuite:clarifications': ClarificationsPage,
      'testsuite:coverage': CoverageAuditPage,
      'testsuite:requirement-coverage': RequirementCoveragePage,
      'testsuite:traceability': TraceabilityPage,
      'testsuite:source': SourcePage,
      'testsuite:knowledge': KnowledgePage,
      'testsuite:business-analysis': BusinessAnalysisPage,
      'testsuite:change-impact': ChangeImpactPage,
      'testsuite:regression': RegressionPage,
      'testsuite:experience': ExperiencePage,
      'testsuite:data': KnowledgeDataPage,
      'testsuite:settings-data': SettingsDataPage,
      'api:overview': ApiOverviewPage,
      'api:interfaces': InterfacesTab,
      'api:interface-coverage': CoveragePage,
      'api:dependency-graph': DependencyGraphPage,
      'api:cases': ScenarioPage,
      'api:standards': ApiStandardsPage,
      'api:business-flows': BusinessFlowsPage,
      'api:fixtures': FixturesPage,
      'api:suites': SuitesPage,
      'api:plans': PlansPage,
      'api:environments': EnvironmentsTab,
      'api:reports': RunsTab,
      'web:cases': WebCasesPage,
      'web:overview': WebOverviewPage,
      'web:env': EnvironmentsTab,
      'web:coverage': WebCoveragePage,
      'web:explore': () => h(PlannedPage, {
        title: '探索测试',
        reason: 'AI 探索测试需要浏览器视觉理解与自主操作能力，属于计划中的外部能力（视频中的视觉探索）。当前版本不内置视觉模型，因此不提供可能误导的「自动探索」按钮。',
        now: ['自动化用例（Playwright 脚本）可执行，并留存截图与 trace 证据', '覆盖率分析与测试报告可查看每次回放结果', '公共流程与状态可沉淀可复用的页面步骤'],
        links: [{ label: '去自动化用例', moduleId: 'web', pageId: 'cases' }, { label: '看测试报告', moduleId: 'web', pageId: 'report' }],
      }),
      'web:suite': WebSuitesPage,
      'web:flow': WebFlowsPage,
      'web:report': WebReportPage,
      'defect:defects': DefectPage,
      'app:devices': DevicesPage,
      'app:cases': AppScriptsPage,
      'perf:overview': PerfOverviewPage,
      'perf:scenarios': PerfScenariosPage,
      'perf:records': PerfRecordsPage,
      'perf:environments': EnvironmentsTab,
      'db:connections': DbConnectionsPage,
      'db:schema': DbSchemaPage,
      'db:sql-query': DbQueryPage,
      // 视频里存在、但依赖外部能力（adb/模拟器、Prometheus/JMeter、MySQL/PG）的页面：
      // 统一渲染「规划中」说明页，给出推迟原因与当前替代能力，不给不可用的假入口。
      'db:shared-sql': DbSharedSqlPage,
      'app:device-workbench': () => h(PlannedPage, {
        title: '设备工作台',
        reason: '设备投屏、自由操控与视觉识别依赖 adb + 设备镜像流（scrcpy 类链路），宿主与 v1 插件都不内置该链路；因此不做无法操作的「黑屏投屏」。',
        now: ['设备管理页可登记设备，并探测本机 adb 是否可用', '自动化用例页可登记/编辑 APP 脚本资产（步骤脚本与说明）', '公共流程与套件数据已入库，待真机执行接入后直接复用'],
        links: [{ label: '去设备管理', moduleId: 'app', pageId: 'devices' }],
      }),
      'app:env-simulator': () => h(PlannedPage, {
        title: '环境与模拟',
        reason: '模拟器/环境管理需要 Android SDK、emulator 或 iOS 模拟器与端口转发能力，属于计划中的外部依赖。',
        now: ['设备管理页可登记真机或模拟器的名称、平台、分辨率与状态', 'APP 脚本资产可标注目标设备与环境说明', '接口与 Web 的测试环境（baseUrl、变量、密钥）已可管理'],
        links: [{ label: '去设备管理', moduleId: 'app', pageId: 'devices' }],
      }),
      'app:flows': AppFlowsPage,
      'app:serial-suites': AppSuitesPage,
      'app:regressions': AppRegressionsPage,
      'app:reports': AppReportsPage,
      'app:coverage': AppCoveragePage,
      'perf:collectors': PerfCollectorsPage,
      'perf:datasets': PerfDatasetsPage,
      'perf:plans': PerfPlansPage,
    }

    /** 系统设置「测试工作台」：父子级树状折叠列表，父菜单批量控制子菜单，操作子菜单不影响父菜单。 */
    function WorkbenchSettingsPage(props: {
      t: (key: string) => string
      settings: WorkspaceSettingsData
      flash?: string | null
      error: string | null
      onToggleModule: (moduleId: string) => void
      onToggleSubmenu: (moduleId: string, pageId: string) => void
    }): JSX.Element {
      const t = props.t
      const [query, setQuery] = useState('')
      const [expanded, setExpanded] = useState<Record<string, boolean>>(() => ({ testsuite: true, api: true }))
      const health = useLoad<{ version?: string }>(() => call('/qa/api/health'), [])
      const versionText = health.data?.version ? `v${health.data.version}` : ''
      const keyword = query.trim().toLowerCase()
      const toggleExpand = (moduleId: string): void => {
        setExpanded((prev) => ({ ...prev, [moduleId]: !prev[moduleId] }))
      }
      const treeModules = MODULES.filter((item) => !item.settings)
        .map((item) => {
          const allPages = item.groups.reduce<WorkbenchPageDef[]>((all, group) => all.concat(group.items), [])
          const matchedPages = keyword
            ? allPages.filter((page) => `${t(page.labelKey)} ${page.id} ${t(item.labelKey)}`.toLowerCase().includes(keyword))
            : allPages
          const moduleMatches = keyword ? t(item.labelKey).toLowerCase().includes(keyword) : true
          return { module: item, allPages, pages: moduleMatches && keyword ? allPages : matchedPages }
        })
        .filter((entry) => !keyword || entry.pages.length > 0)

      return h(
        'div',
        { className: 'qa-stack qa-tree-wrap' },
        h(ErrorBanner, { error: props.error }),
        h(
          'div',
          { style: { display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12, flexWrap: 'wrap' } },
          h(
            'div',
            { style: { display: 'flex', alignItems: 'center', gap: 8 } },
            h('span', { style: { fontSize: 15, fontWeight: 600, color: 'var(--dsw-alias-label-primary,#161616)' } }, '测试工作台'),
            versionText ? h('span', { className: 'qa-badge qa-badge-deprecated' }, versionText) : null,
            h('span', { className: 'qa-exp-badge' }, '实验性'),
          ),
          props.flash ? h('span', { className: 'qa-success', style: { padding: '2px 8px', fontSize: 12 } }, props.flash) : null,
        ),
        h('p', { className: 'qa-hint', style: { margin: 0 } }, '管理顶部模块与左侧子菜单的显示开关。开启或关闭父模块会批量同步其下全部子菜单；单独调整子菜单不影响父模块状态。'),
        h('input', {
          className: 'qa-input',
          placeholder: '搜索模块或子菜单名称（如：接口、报告、缺陷）',
          value: query,
          onChange: (event: React.ChangeEvent<HTMLInputElement>) => setQuery(event.target.value),
          style: { width: '100%' },
        }),
        treeModules.length === 0
          ? h(Empty, {
              text: '没有匹配的菜单项',
              hint: '换个关键词试试，或清空搜索查看全部模块与子菜单。',
              action: h(QaButton, { onClick: () => setQuery('') }, '清空搜索'),
            })
          : h(
              'div',
              { className: 'qa-tree-card' },
              treeModules.map(({ module: item, allPages, pages }) => {
                const locked = item.id === 'testsuite'
                const enabledCount = allPages.filter((page) => submenuVisible(props.settings, item.id, page.id)).length
                const parentOn = locked ? true : props.settings.modules[moduleHostKey(item.id)] === true
                const isOpen = Boolean(keyword) || Boolean(expanded[item.id])
                return h(
                  React.Fragment,
                  { key: item.id },
                  h(
                    'div',
                    { className: 'qa-tree-parent' },
                    h(
                      'button',
                      {
                        type: 'button',
                        className: 'qa-tree-parent-btn',
                        onClick: () => toggleExpand(item.id),
                        'aria-expanded': isOpen,
                      },
                      h(
                        'svg',
                        {
                          width: 14,
                          height: 14,
                          viewBox: '0 0 16 16',
                          fill: 'none',
                          style: { flex: '0 0 auto', color: 'var(--dsw-alias-label-secondary,#70696b)', transform: isOpen ? 'rotate(0deg)' : 'rotate(-90deg)', transition: 'transform .14s ease' },
                          'aria-hidden': 'true',
                        },
                        h('path', { d: 'M4.5 6.5L8 10L11.5 6.5', stroke: 'currentColor', strokeWidth: 1.5, strokeLinecap: 'round', strokeLinejoin: 'round' }),
                      ),
                      h('span', null, t(item.labelKey)),
                      locked ? h('span', { className: 'qa-core-pill' }, '核心基础') : null,
                      h('span', { className: 'qa-tree-parent-meta' }, `${enabledCount}/${allPages.length} 项开启`),
                    ),
                    h(
                      'button',
                      {
                        type: 'button',
                        role: 'switch',
                        'aria-checked': parentOn,
                        'aria-label': t(item.labelKey),
                        disabled: locked,
                        className: `qa-switch${parentOn ? ' qa-switch-on' : ''}`,
                        title: locked ? '核心基础功能，不可关闭' : '开启/关闭该模块并同步其下全部子菜单',
                        onClick: () => { if (!locked) props.onToggleModule(item.id) },
                      },
                      h('span', { className: 'qa-switch-thumb' }),
                    ),
                  ),
                  isOpen
                    ? h(
                        'div',
                        { className: 'qa-tree-children' },
                        pages.map((page) => {
                          const on = submenuVisible(props.settings, item.id, page.id)
                          return h(
                            'div',
                            { key: page.id, className: 'qa-tree-child' },
                            h('span', null, t(page.labelKey)),
                            h(
                              'button',
                              {
                                type: 'button',
                                role: 'switch',
                                'aria-checked': on,
                                'aria-label': `${t(item.labelKey)} / ${t(page.labelKey)}`,
                                className: `qa-switch${on ? ' qa-switch-on' : ''}`,
                                onClick: () => props.onToggleSubmenu(item.id, page.id),
                              },
                              h('span', { className: 'qa-switch-thumb' }),
                            ),
                          )
                        }),
                      )
                    : null,
                )
              }),
            ),
      )
    }

    /** DSH 系统设置「测试工作台」挂载入口：独立加载并实时与主面板同步。 */
    function SystemSettingsSection(props: { t: (key: string) => string }): JSX.Element {
      const [snap, setSnap] = useState(sharedSettingsSnap)
      const query = useLoad<{ settings: WorkspaceSettingsData }>(() => call('/qa/api/settings'), [])
      useEffect(() => {
        if (query.data?.settings) {
          publishSharedSettings({ data: normalizeSettings(query.data.settings), error: null })
        }
      }, [query.data])
      useEffect(() => {
        if (query.error) publishSharedSettings({ error: query.error })
      }, [query.error])
      useEffect(() => {
        setSnap(sharedSettingsSnap)
        const onUpdate = (): void => setSnap(sharedSettingsSnap)
        settingsListeners.add(onUpdate)
        return () => {
          settingsListeners.delete(onUpdate)
        }
      }, [])

      const currentSettings = snap.data ?? normalizeSettings(undefined)

      const savePatch = async (patch: { modules?: Record<string, boolean>; submenus?: Record<string, boolean> }): Promise<void> => {
        const previous = currentSettings
        const optimistic: WorkspaceSettingsData = {
          modules: { ...previous.modules, ...(patch.modules ?? {}) },
          submenus: { ...previous.submenus, ...(patch.submenus ?? {}) },
        }
        publishSharedSettings({ data: optimistic, error: null })
        try {
          const data = await call('/qa/api/settings', { method: 'PATCH', body: JSON.stringify(patch) })
          publishSharedSettings({ data: data?.settings ? normalizeSettings(data.settings) : optimistic, flash: '已保存', error: null })
          window.setTimeout(() => publishSharedSettings({ flash: null }), 1600)
        } catch (err) {
          publishSharedSettings({ data: previous, error: err instanceof Error ? err.message : String(err) })
        }
      }

      const toggleModule = (moduleId: string): void => {
        const mod = MODULES.find((m) => m.id === moduleId)
        if (!mod || moduleId === 'testsuite') return
        const allPages = mod.groups.reduce<WorkbenchPageDef[]>((all, group) => all.concat(group.items), [])
        const hostKey = moduleHostKey(moduleId)
        const nextOn = currentSettings.modules[hostKey] !== true
        const submenusPatch: Record<string, boolean> = {}
        for (const page of allPages) {
          submenusPatch[submenuKey(moduleId, page.id)] = nextOn
        }
        void savePatch({
          modules: { [hostKey]: nextOn },
          submenus: submenusPatch,
        })
      }

      const toggleSubmenu = (moduleId: string, pageId: string): void => {
        const key = submenuKey(moduleId, pageId)
        void savePatch({ submenus: { [key]: currentSettings.submenus[key] === false } })
      }

      return h(WorkbenchSettingsPage, {
        t: props.t,
        settings: currentSettings,
        flash: snap.flash,
        error: snap.error,
        onToggleModule: toggleModule,
        onToggleSubmenu: toggleSubmenu,
      })
    }

    /** 主面板：单一工作台入口，顶部菜单 + 左侧子菜单 + 内容区。 */
    function WorkbenchPanel(props: { t: (key: string) => string; initialView?: WorkbenchInitialView }): JSX.Element {
      const t = props.t
      const [settings, setSettings] = useState<WorkspaceSettingsData>(() => normalizeSettings(props.initialView?.settings))
      const [settingsFlash, setSettingsFlash] = useState<string | null>(null)
      const [settingsError, setSettingsError] = useState<string | null>(null)
      const settingsQuery = useLoad<{ settings: WorkspaceSettingsData }>(() => call('/qa/api/settings'), [])
      const [activeModuleId, setActiveModuleId] = useState<string>(() => props.initialView?.moduleId ?? 'testsuite')
      const [activePageByModule, setActivePageByModule] = useState<Record<string, string>>(() => {
        const initial = props.initialView
        return initial?.moduleId && initial.pageId ? { [initial.moduleId]: initial.pageId } : {}
      })

      useEffect(() => {
        workbenchNavigator = (moduleId: string, pageId: string) => {
          setActiveModuleId(moduleId)
          setActivePageByModule((prev) => ({ ...prev, [moduleId]: pageId }))
        }
        return () => {
          workbenchNavigator = null
        }
      }, [])

      useEffect(() => {
        if (settingsQuery.data?.settings) {
          const normalized = normalizeSettings(settingsQuery.data.settings)
          setSettings(normalized)
          publishSharedSettings({ data: normalized })
        }
      }, [settingsQuery.data])
      useEffect(() => {
        if (settingsQuery.error) setSettingsError(settingsQuery.error)
      }, [settingsQuery.error])
      useEffect(() => {
        const onSync = (): void => {
          if (sharedSettingsSnap.data) setSettings(sharedSettingsSnap.data)
        }
        settingsListeners.add(onSync)
        return () => {
          settingsListeners.delete(onSync)
        }
      }, [])

      const moduleEnabled = (moduleId: string): boolean => {
        if (moduleId === 'testsuite' || moduleId === 'settings') return true
        return settings.modules[moduleHostKey(moduleId)] === true
      }

      const effectiveModuleId = MODULES.some((item) => item.id === activeModuleId && moduleEnabled(item.id)) ? activeModuleId : 'testsuite'
      const module = MODULES.find((item) => item.id === effectiveModuleId) as WorkbenchModuleDef

      useEffect(() => {
        if (activeModuleId !== effectiveModuleId) setActiveModuleId(effectiveModuleId)
      }, [activeModuleId, effectiveModuleId])

      const groups = module.groups
        .map((group) => ({ ...group, items: group.items.filter((page) => submenuVisible(settings, module.id, page.id)) }))
        .filter((group) => group.items.length > 0)
      const visiblePages = groups.reduce<WorkbenchPageDef[]>((all, group) => all.concat(group.items), [])
      const storedPageId = activePageByModule[module.id]
      const currentPage = visiblePages.find((page) => page.id === storedPageId) ?? visiblePages[0] ?? null

      useEffect(() => {
        if (module.blank) return
        if (!currentPage) {
          if (storedPageId) {
            setActivePageByModule((prev) => {
              const next = { ...prev }
              delete next[module.id]
              return next
            })
          }
          return
        }
        if (currentPage.id !== storedPageId) setActivePageByModule((prev) => ({ ...prev, [module.id]: currentPage.id }))
      }, [module.id, module.blank, currentPage, storedPageId])

      const saveSettings = async (patch: { modules?: Record<string, boolean>; submenus?: Record<string, boolean> }): Promise<void> => {
        const previous = settings
        setSettings({ modules: { ...previous.modules, ...(patch.modules ?? {}) }, submenus: { ...previous.submenus, ...(patch.submenus ?? {}) } })
        setSettingsError(null)
        try {
          const data = await call('/qa/api/settings', { method: 'PATCH', body: JSON.stringify(patch) })
          if (data?.settings) setSettings(normalizeSettings(data.settings))
          setSettingsFlash('已保存')
          window.setTimeout(() => setSettingsFlash(null), 1600)
        } catch (err) {
          setSettings(previous)
          setSettingsError(err instanceof Error ? err.message : String(err))
        }
      }

      const toggleModule = (moduleId: string): void => {
        if (moduleId === 'testsuite') return
        const hostKey = moduleHostKey(moduleId)
        void saveSettings({ modules: { [hostKey]: settings.modules[hostKey] !== true } })
      }

      const toggleSubmenu = (moduleId: string, pageId: string): void => {
        const key = submenuKey(moduleId, pageId)
        void saveSettings({ submenus: { [key]: settings.submenus[key] === false } })
      }

      const topModules = MODULES.filter((item) => !item.settings && moduleEnabled(item.id))
      const renderKey = currentPage ? submenuKey(module.id, currentPage.id) : ''
      const PageComponent = module.settings || module.blank || !currentPage ? null : PAGE_RENDERERS[renderKey] ?? PlaceholderPage
      const [subnavCollapsed, setSubnavCollapsed] = useState<boolean>(() => {
        try {
          return typeof window !== 'undefined' && window.localStorage?.getItem('dsh-qa-suite:subnav-collapsed') === '1'
        } catch {
          return false
        }
      })
      const toggleSubnav = (): void => {
        setSubnavCollapsed((prev) => {
          const next = !prev
          try {
            if (typeof window !== 'undefined') window.localStorage?.setItem('dsh-qa-suite:subnav-collapsed', next ? '1' : '0')
          } catch {
            // ignore storage errors
          }
          return next
        })
      }
      const hostWorkspaces = useHostWorkspaces()
      const [collapsedGroups, setCollapsedGroups] = useState<Record<string, boolean>>({})
      const toggleGroupCollapse = (key: string): void => {
        setCollapsedGroups((prev) => ({ ...prev, [key]: !prev[key] }))
      }
      const SidebarToggleIcon = (collapsed: boolean): JSX.Element =>
        h(
          'svg',
          { width: 16, height: 16, viewBox: '0 0 16 16', fill: 'none', 'aria-hidden': 'true' },
          h('rect', { x: 1.75, y: 2.25, width: 12.5, height: 11.5, rx: 2.25, stroke: 'currentColor', strokeWidth: 1.3 }),
          h('path', { d: 'M5.75 2.5v11', stroke: 'currentColor', strokeWidth: 1.3 }),
          collapsed
            ? h('path', { d: 'M8.5 6.25L10.5 8L8.5 9.75', stroke: 'currentColor', strokeWidth: 1.3, strokeLinecap: 'round', strokeLinejoin: 'round' })
            : h('path', { d: 'M10.25 6.25L8.25 8L10.25 9.75', stroke: 'currentColor', strokeWidth: 1.3, strokeLinecap: 'round', strokeLinejoin: 'round' }),
        )

      const renderModuleIcon = (moduleId: string): JSX.Element => {
        const common = { className: 'qa-nav-ico', width: 14, height: 14, viewBox: '0 0 16 16', fill: 'none', 'aria-hidden': 'true' } as const
        switch (moduleId) {
          case 'testsuite':
            return h('svg', common, h('rect', { x: 3, y: 2.2, width: 10, height: 11.6, rx: 1.8, stroke: 'currentColor', strokeWidth: 1.3 }), h('path', { d: 'M5.5 6.2h5M5.5 9.2l1.4 1.4 3.2-3.2', stroke: 'currentColor', strokeWidth: 1.3, strokeLinecap: 'round', strokeLinejoin: 'round' }))
          case 'api':
            return h('svg', common, h('path', { d: 'M6 4.5L3 8l3 3.5M10 4.5L13 8l-3 3.5M8.8 3.2L7.2 12.8', stroke: 'currentColor', strokeWidth: 1.3, strokeLinecap: 'round', strokeLinejoin: 'round' }))
          case 'web':
            return h('svg', common, h('circle', { cx: 8, cy: 8, r: 5.8, stroke: 'currentColor', strokeWidth: 1.3 }), h('path', { d: 'M2.5 8h11M8 2.2c1.6 1.7 2.3 3.7 2.3 5.8S9.6 12.1 8 13.8M8 2.2C6.4 3.9 5.7 5.9 5.7 8s.7 4.1 2.3 5.8', stroke: 'currentColor', strokeWidth: 1.2 }))
          case 'app':
            return h('svg', common, h('rect', { x: 4.3, y: 1.8, width: 7.4, height: 12.4, rx: 1.8, stroke: 'currentColor', strokeWidth: 1.3 }), h('path', { d: 'M7 11.8h2', stroke: 'currentColor', strokeWidth: 1.4, strokeLinecap: 'round' }))
          case 'perf':
            return h('svg', common, h('path', { d: 'M2.5 11.5a5.8 5.8 0 1111 0', stroke: 'currentColor', strokeWidth: 1.3, strokeLinecap: 'round' }), h('path', { d: 'M8 10.5l2.8-3.2', stroke: 'currentColor', strokeWidth: 1.4, strokeLinecap: 'round' }), h('circle', { cx: 8, cy: 10.8, r: 1, fill: 'currentColor' }))
          case 'db':
            return h('svg', common, h('ellipse', { cx: 8, cy: 4.2, rx: 5, ry: 2, stroke: 'currentColor', strokeWidth: 1.3 }), h('path', { d: 'M3 4.2v7.6c0 1.1 2.2 2 5 2s5-.9 5-2V4.2M3 8c0 1.1 2.2 2 5 2s5-.9 5-2', stroke: 'currentColor', strokeWidth: 1.3 }))
          case 'defect':
            return h('svg', common, h('ellipse', { cx: 8, cy: 9, rx: 3.4, ry: 4.2, stroke: 'currentColor', strokeWidth: 1.3 }), h('path', { d: 'M6 4.8L4.8 3M10 4.8L11.2 3M2.5 8h2M11.5 8h2M3 11.5l1.8-.8M13 11.5l-1.8-.8', stroke: 'currentColor', strokeWidth: 1.3, strokeLinecap: 'round' }))
          default:
            return h('svg', common, h('circle', { cx: 8, cy: 8, r: 5.5, stroke: 'currentColor', strokeWidth: 1.3 }))
        }
      }

      const renderSubmenuIcon = (pageId: string): JSX.Element => {
        const common = { className: 'qa-nav-ico', width: 13.5, height: 13.5, viewBox: '0 0 16 16', fill: 'none', 'aria-hidden': 'true' } as const
        switch (pageId) {
          // 项目知识库
          case 'knowledge':
            // 翻开的书
            return h('svg', common, h('path', { d: 'M2.2 3.4h4a2 2 0 011.8 1.2v8.4a1.8 1.8 0 00-1.6-1H2.2V3.4zM13.8 3.4h-4A2 2 0 008 4.6V13a1.8 1.8 0 011.6-1h4.2V3.4z', stroke: 'currentColor', strokeWidth: 1.25, strokeLinejoin: 'round' }))
          case 'docs':
            // 折角文档
            return h('svg', common, h('path', { d: 'M4 2.2h5.2L12.5 5.5v8.3H4V2.2z', stroke: 'currentColor', strokeWidth: 1.25, strokeLinejoin: 'round' }), h('path', { d: 'M9 2.2v3.3h3.5M6 8.2h4M6 10.7h3', stroke: 'currentColor', strokeWidth: 1.2, strokeLinecap: 'round' }))
          case 'experience':
            // 灯泡
            return h('svg', common, h('path', { d: 'M5.6 10.6c-.9-.8-1.5-2-1.5-3.2a3.9 3.9 0 117.8 0c0 1.2-.6 2.4-1.5 3.2-.4.4-.6.9-.6 1.4H6.2c0-.5-.2-1-.6-1.4z', stroke: 'currentColor', strokeWidth: 1.25, strokeLinejoin: 'round' }), h('path', { d: 'M6.5 13.8h3', stroke: 'currentColor', strokeWidth: 1.3, strokeLinecap: 'round' }))

          // 测试设计
          case 'function-modules':
            // 四宫格模块
            return h('svg', common, h('rect', { x: 2.3, y: 2.3, width: 4.7, height: 4.7, rx: 1, stroke: 'currentColor', strokeWidth: 1.25 }), h('rect', { x: 9, y: 2.3, width: 4.7, height: 4.7, rx: 1, stroke: 'currentColor', strokeWidth: 1.25 }), h('rect', { x: 2.3, y: 9, width: 4.7, height: 4.7, rx: 1, stroke: 'currentColor', strokeWidth: 1.25 }), h('rect', { x: 9, y: 9, width: 4.7, height: 4.7, rx: 1, stroke: 'currentColor', strokeWidth: 1.25 }))
          case 'business-rules':
            // 盾牌规则
            return h('svg', common, h('path', { d: 'M8 2l5 2v4c0 3.2-2.1 5.3-5 6.2C5.1 13.3 3 11.2 3 8V4l5-2z', stroke: 'currentColor', strokeWidth: 1.25, strokeLinejoin: 'round' }), h('path', { d: 'M5.8 8l1.5 1.5 3-3', stroke: 'currentColor', strokeWidth: 1.25, strokeLinecap: 'round', strokeLinejoin: 'round' }))
          case 'testpoints':
            // 靶心
            return h('svg', common, h('circle', { cx: 8, cy: 8, r: 5.5, stroke: 'currentColor', strokeWidth: 1.25 }), h('circle', { cx: 8, cy: 8, r: 2.8, stroke: 'currentColor', strokeWidth: 1.2 }), h('circle', { cx: 8, cy: 8, r: 0.9, fill: 'currentColor' }))
          case 'cases':
            // 清单打勾
            return h('svg', common, h('rect', { x: 2.6, y: 2.5, width: 10.8, height: 11, rx: 1.8, stroke: 'currentColor', strokeWidth: 1.25 }), h('path', { d: 'M5.2 6.4l1.3 1.3 2.5-2.5M5.2 10.4h5.6', stroke: 'currentColor', strokeWidth: 1.25, strokeLinecap: 'round', strokeLinejoin: 'round' }))
          case 'clarifications':
            // 问号气泡
            return h('svg', common, h('path', { d: 'M3 3.2h10a1.4 1.4 0 011.4 1.4v6a1.4 1.4 0 01-1.4 1.4H7.2L4.2 14v-2H3a1.4 1.4 0 01-1.4-1.4v-6A1.4 1.4 0 013 3.2z', stroke: 'currentColor', strokeWidth: 1.25, strokeLinejoin: 'round' }), h('path', { d: 'M6.8 6.4a1.3 1.3 0 012.4.6c0 .8-1.2 1-1.2 1.8', stroke: 'currentColor', strokeWidth: 1.2, strokeLinecap: 'round' }), h('circle', { cx: 8, cy: 10.2, r: 0.65, fill: 'currentColor' }))

          // 代码分析
          case 'source':
            // Git 分支
            return h('svg', common, h('circle', { cx: 4.5, cy: 3.8, r: 1.5, stroke: 'currentColor', strokeWidth: 1.25 }), h('circle', { cx: 4.5, cy: 12.2, r: 1.5, stroke: 'currentColor', strokeWidth: 1.25 }), h('circle', { cx: 11.5, cy: 6.2, r: 1.5, stroke: 'currentColor', strokeWidth: 1.25 }), h('path', { d: 'M4.5 5.3v5.4M11.5 7.7c0 2.2-1.8 3-4 3H6', stroke: 'currentColor', strokeWidth: 1.25, strokeLinecap: 'round' }))
          case 'business-analysis':
            // 放大镜分析
            return h('svg', common, h('circle', { cx: 7.2, cy: 7.2, r: 4.5, stroke: 'currentColor', strokeWidth: 1.25 }), h('path', { d: 'M10.6 10.6l3 3M5.4 7.8l1.2-1.4 1.2 1 1.4-1.8', stroke: 'currentColor', strokeWidth: 1.25, strokeLinecap: 'round', strokeLinejoin: 'round' }))
          case 'change-impact':
            // 闪电影响
            return h('svg', common, h('path', { d: 'M9 2L3.8 8.8h4L7 14l5.2-6.8h-4L9 2z', stroke: 'currentColor', strokeWidth: 1.25, strokeLinejoin: 'round' }))
          case 'regression':
          case 'regressions':
            // 循环回归
            return h('svg', common, h('path', { d: 'M3.2 7.5a4.8 4.8 0 018.4-3M12.8 8.5a4.8 4.8 0 01-8.4 3', stroke: 'currentColor', strokeWidth: 1.25, strokeLinecap: 'round' }), h('path', { d: 'M11.8 2.4v2.4H9.4M4.2 13.6v-2.4h2.4', stroke: 'currentColor', strokeWidth: 1.25, strokeLinecap: 'round', strokeLinejoin: 'round' }))

          // 质量与覆盖
          case 'coverage':
          case 'interface-coverage':
            // 环形饼图
            return h('svg', common, h('path', { d: 'M8 2.4A5.6 5.6 0 1013.6 8H8V2.4z', stroke: 'currentColor', strokeWidth: 1.25, strokeLinejoin: 'round' }), h('path', { d: 'M9.8 2.7A5.6 5.6 0 0113.3 6.2H9.8V2.7z', stroke: 'currentColor', strokeWidth: 1.2, strokeLinejoin: 'round' }))
          case 'requirement-coverage':
            // 横向进度条
            return h('svg', common, h('path', { d: 'M2.5 4.2h11M2.5 8h7.8M2.5 11.8h5.2', stroke: 'currentColor', strokeWidth: 1.45, strokeLinecap: 'round' }), h('circle', { cx: 12.2, cy: 11.2, r: 1.6, stroke: 'currentColor', strokeWidth: 1.2 }))
          case 'traceability':
            // 链路链接
            return h('svg', common, h('path', { d: 'M6.6 9.4l2.8-2.8M6.5 11.5l-1.2 1.2a2.4 2.4 0 01-3.4-3.4l1.2-1.2M9.5 4.5l1.2-1.2a2.4 2.4 0 013.4 3.4l-1.2 1.2', stroke: 'currentColor', strokeWidth: 1.25, strokeLinecap: 'round' }))
          case 'standards':
            // 书签规范
            return h('svg', common, h('path', { d: 'M4.2 2.4h7.6a1 1 0 011 1v10.4L8 10.8l-4.8 3V3.4a1 1 0 011-1z', stroke: 'currentColor', strokeWidth: 1.25, strokeLinejoin: 'round' }))
          case 'db-design':
          case 'connections':
            // 数据库圆柱
            return h('svg', common, h('ellipse', { cx: 8, cy: 4, rx: 4.8, ry: 1.9, stroke: 'currentColor', strokeWidth: 1.25 }), h('path', { d: 'M3.2 4v8c0 1.1 2.1 1.9 4.8 1.9s4.8-.8 4.8-1.9V4M3.2 8c0 1.1 2.1 1.9 4.8 1.9s4.8-.8 4.8-1.9', stroke: 'currentColor', strokeWidth: 1.25 }))
          case 'data':
            // 文件夹检索
            return h('svg', common, h('path', { d: 'M2.4 4.2a1.2 1.2 0 011.2-1.2h2.8l1.4 1.4h4.6a1.2 1.2 0 011.2 1.2v6.2a1.2 1.2 0 01-1.2 1.2H3.6a1.2 1.2 0 01-1.2-1.2V4.2z', stroke: 'currentColor', strokeWidth: 1.25, strokeLinejoin: 'round' }))
          case 'settings-data':
            // 归档存储箱
            return h('svg', common, h('rect', { x: 2.2, y: 2.8, width: 11.6, height: 3, rx: 0.9, stroke: 'currentColor', strokeWidth: 1.25 }), h('path', { d: 'M3.4 5.8v6.6a1.2 1.2 0 001.2 1.2h6.8a1.2 1.2 0 001.2-1.2V5.8M6.4 9h3.2', stroke: 'currentColor', strokeWidth: 1.25, strokeLinecap: 'round' }))

          // 接口自动化
          case 'interfaces':
            // 接口端点/代码尖括号
            return h('svg', common, h('path', { d: 'M5.4 4.6L2.4 8l3 3.4M10.6 4.6L13.6 8l-3 3.4M8.7 3.5L7.3 12.5', stroke: 'currentColor', strokeWidth: 1.25, strokeLinecap: 'round', strokeLinejoin: 'round' }))
          case 'dependency-graph':
            // 依赖拓扑节点
            return h('svg', common, h('circle', { cx: 3.8, cy: 8, r: 1.6, stroke: 'currentColor', strokeWidth: 1.25 }), h('circle', { cx: 12.2, cy: 4.2, r: 1.6, stroke: 'currentColor', strokeWidth: 1.25 }), h('circle', { cx: 12.2, cy: 11.8, r: 1.6, stroke: 'currentColor', strokeWidth: 1.25 }), h('path', { d: 'M5.4 7.3l5.2-2.4M5.4 8.7l5.2 2.4', stroke: 'currentColor', strokeWidth: 1.2 }))
          case 'business-flows':
          case 'flow':
          case 'flows':
            // 业务流程图
            return h('svg', common, h('rect', { x: 2.2, y: 2.8, width: 4.2, height: 3.8, rx: 1, stroke: 'currentColor', strokeWidth: 1.25 }), h('rect', { x: 9.6, y: 9.4, width: 4.2, height: 3.8, rx: 1, stroke: 'currentColor', strokeWidth: 1.25 }), h('path', { d: 'M6.4 4.7h2.2a1 1 0 011 1v3.7', stroke: 'currentColor', strokeWidth: 1.25, strokeLinecap: 'round' }))
          case 'fixtures':
            // 夹具立方体
            return h('svg', common, h('path', { d: 'M8 2.2l5 2.7v6.2l-5 2.7-5-2.7V4.9L8 2.2z', stroke: 'currentColor', strokeWidth: 1.25, strokeLinejoin: 'round' }), h('path', { d: 'M3 4.9L8 7.6l5-2.7M8 7.6v6.2', stroke: 'currentColor', strokeWidth: 1.2 }))
          case 'environments':
          case 'env':
            // 地球环境
            return h('svg', common, h('circle', { cx: 8, cy: 8, r: 5.5, stroke: 'currentColor', strokeWidth: 1.25 }), h('path', { d: 'M2.7 8h10.6M8 2.5c1.5 1.6 2.2 3.5 2.2 5.5S9.5 11.9 8 13.5M8 2.5C6.5 4.1 5.8 6 5.8 8s.7 3.9 2.2 5.5', stroke: 'currentColor', strokeWidth: 1.15 }))
          case 'suites':
          case 'suite':
            // 堆叠套件
            return h('svg', common, h('path', { d: 'M8 2.5l5.4 2.8L8 8.1 2.6 5.3 8 2.5z', stroke: 'currentColor', strokeWidth: 1.25, strokeLinejoin: 'round' }), h('path', { d: 'M2.6 8.2L8 11l5.4-2.8M2.6 10.9L8 13.7l5.4-2.8', stroke: 'currentColor', strokeWidth: 1.2, strokeLinecap: 'round', strokeLinejoin: 'round' }))
          case 'plans':
            // 日历执行计划
            return h('svg', common, h('rect', { x: 2.4, y: 3.4, width: 11.2, height: 10, rx: 1.6, stroke: 'currentColor', strokeWidth: 1.25 }), h('path', { d: 'M5.4 2v2.4M10.6 2v2.4M2.4 6.6h11.2M6.4 9.8h3.2', stroke: 'currentColor', strokeWidth: 1.25, strokeLinecap: 'round' }))
          case 'reports':
          case 'report':
            // 柱状报告图
            return h('svg', common, h('path', { d: 'M3.4 12.8V8.8M8 12.8V4.2M12.6 12.8V6.6', stroke: 'currentColor', strokeWidth: 1.5, strokeLinecap: 'round' }))

          // Web / APP 专属
          case 'explore':
            // 指南针智能探索
            return h('svg', common, h('circle', { cx: 8, cy: 8, r: 5.5, stroke: 'currentColor', strokeWidth: 1.25 }), h('path', { d: 'M10.4 5.6L9 9l-3.4 1.4L7 7l3.4-1.4z', stroke: 'currentColor', strokeWidth: 1.2, strokeLinejoin: 'round' }))
          case 'devices':
            // 手机设备
            return h('svg', common, h('rect', { x: 4.5, y: 2, width: 7, height: 12, rx: 1.6, stroke: 'currentColor', strokeWidth: 1.25 }), h('path', { d: 'M7.2 11.6h1.6', stroke: 'currentColor', strokeWidth: 1.35, strokeLinecap: 'round' }))
          case 'device-workbench':
            // 投屏工作台
            return h('svg', common, h('rect', { x: 2.2, y: 3, width: 11.6, height: 8, rx: 1.4, stroke: 'currentColor', strokeWidth: 1.25 }), h('path', { d: 'M5.6 13.4h4.8M8 11v2.4', stroke: 'currentColor', strokeWidth: 1.25, strokeLinecap: 'round' }))
          case 'env-simulator':
            // 芯片模拟器
            return h('svg', common, h('rect', { x: 4.4, y: 4.4, width: 7.2, height: 7.2, rx: 1.2, stroke: 'currentColor', strokeWidth: 1.25 }), h('path', { d: 'M6.4 2.2v2.2M9.6 2.2v2.2M6.4 11.6v2.2M9.6 11.6v2.2M2.2 6.4h2.2M2.2 9.6h2.2M11.6 6.4h2.2M11.6 9.6h2.2', stroke: 'currentColor', strokeWidth: 1.2, strokeLinecap: 'round' }))
          case 'serial-suites':
            // 顺序串行列表
            return h('svg', common, h('path', { d: 'M6 4.2h7.4M6 8h7.4M6 11.8h7.4', stroke: 'currentColor', strokeWidth: 1.3, strokeLinecap: 'round' }), h('circle', { cx: 3.4, cy: 4.2, r: 0.9, fill: 'currentColor' }), h('circle', { cx: 3.4, cy: 8, r: 0.9, fill: 'currentColor' }), h('circle', { cx: 3.4, cy: 11.8, r: 0.9, fill: 'currentColor' }))

          // 性能测试专属
          case 'collectors':
            // 心电监控波形
            return h('svg', common, h('path', { d: 'M2 8.2h2.6l1.7-4.4 2.6 8.4 1.8-4H14', stroke: 'currentColor', strokeWidth: 1.3, strokeLinecap: 'round', strokeLinejoin: 'round' }))
          case 'datasets':
          case 'schema':
            // 数据表格
            return h('svg', common, h('rect', { x: 2.4, y: 3, width: 11.2, height: 10, rx: 1.5, stroke: 'currentColor', strokeWidth: 1.25 }), h('path', { d: 'M2.4 6.4h11.2M6.8 6.4V13', stroke: 'currentColor', strokeWidth: 1.2 }))
          case 'scenarios':
            // 性能火焰/仪表
            return h('svg', common, h('path', { d: 'M2.5 11.4a5.5 5.5 0 1111 0', stroke: 'currentColor', strokeWidth: 1.25, strokeLinecap: 'round' }), h('path', { d: 'M8 10.6l2.6-3', stroke: 'currentColor', strokeWidth: 1.35, strokeLinecap: 'round' }), h('circle', { cx: 8, cy: 10.8, r: 1, fill: 'currentColor' }))
          case 'records':
            // 趋势折线图
            return h('svg', common, h('path', { d: 'M2.5 12.6h11M3.4 10.2l3-3 2.4 2 3.8-4.4', stroke: 'currentColor', strokeWidth: 1.3, strokeLinecap: 'round', strokeLinejoin: 'round' }), h('path', { d: 'M10.4 4.8h2.2V7', stroke: 'currentColor', strokeWidth: 1.25, strokeLinecap: 'round', strokeLinejoin: 'round' }))

          // 数据库配置专属
          case 'sql-query':
            // 终端命令 >_
            return h('svg', common, h('rect', { x: 2.2, y: 2.8, width: 11.6, height: 10.4, rx: 1.8, stroke: 'currentColor', strokeWidth: 1.25 }), h('path', { d: 'M5 6.4L7.2 8.2 5 10M8.4 10h2.8', stroke: 'currentColor', strokeWidth: 1.25, strokeLinecap: 'round', strokeLinejoin: 'round' }))
          case 'shared-sql':
            // 收藏 SQL 模板
            return h('svg', common, h('path', { d: 'M4.2 2.4h7.6a1 1 0 011 1v10.4L8 10.8l-4.8 3V3.4a1 1 0 011-1z', stroke: 'currentColor', strokeWidth: 1.25, strokeLinejoin: 'round' }), h('path', { d: 'M6.2 6h3.6', stroke: 'currentColor', strokeWidth: 1.2, strokeLinecap: 'round' }))

          // 缺陷管理
          case 'defects':
            // 缺陷虫子
            return h('svg', common, h('ellipse', { cx: 8, cy: 9, rx: 3.3, ry: 4, stroke: 'currentColor', strokeWidth: 1.25 }), h('path', { d: 'M6.1 4.9L4.9 3.1M9.9 4.9l1.2-1.8M2.6 8.2h2M11.4 8.2h2M3.2 11.4l1.6-.7M12.8 11.4l-1.6-.7', stroke: 'currentColor', strokeWidth: 1.25, strokeLinecap: 'round' }))

          default:
            return h('svg', common, h('circle', { cx: 8, cy: 8, r: 2.4, stroke: 'currentColor', strokeWidth: 1.3 }))
        }
      }

      const quickstartPage = visiblePages.find((p) => p.id === 'overview' || p.id === 'quickstart') ?? null
      const childGroups = groups
        .map((group) => ({ ...group, items: group.items.filter((p) => !quickstartPage || p.id !== quickstartPage.id) }))
        .filter((group) => group.items.length > 0)
      const hasSubnav = Boolean(quickstartPage || childGroups.length > 0)
      const pageSubtitleText = currentPage
        ? currentPage.subtitleKey
          ? t(currentPage.subtitleKey)
          : currentPage.subtitle ?? ''
        : ''
      const shortSubtitle = pageSubtitleText.length > 26 ? `${pageSubtitleText.slice(0, 24).replace(/[，。；：、]+$/, '')}…` : pageSubtitleText
      const workspacePageKey = `${hostWorkspaces.activeId || 'default'}:${module.id}:${currentPage?.id ?? 'none'}`

      return h(
        'div',
        { className: 'qa-module' },
        h(QaConfirmHost),
        h(
          'header',
          { className: 'qa-workbench-top' },
          h(
            'div',
            { className: 'qa-workbench-top-left' },
            hasSubnav && subnavCollapsed
              ? h(
                  'button',
                  {
                    type: 'button',
                    className: 'qa-subnav-toggle',
                    onClick: toggleSubnav,
                    title: '展开侧边栏',
                    'aria-label': '展开侧边栏',
                  },
                  SidebarToggleIcon(true),
                )
              : null,
            h(
              'nav',
              { className: 'qa-topnav', role: 'tablist', 'aria-label': t('navWorkbench') },
              topModules.map((item) =>
                h(
                  'button',
                  {
                    key: item.id,
                    type: 'button',
                    role: 'tab',
                    'aria-selected': item.id === module.id,
                    className: `qa-topnav-item${item.id === module.id ? ' qa-topnav-item-active' : ''}`,
                    onClick: () => setActiveModuleId(item.id),
                  },
                  renderModuleIcon(item.id),
                  h('span', null, t(item.labelKey)),
                ),
              ),
            ),
          ),
          h(
            'div',
            { className: 'qa-workbench-top-right' },
            h(
              'div',
              { className: 'qa-workspace-select', title: '切换当前项目工作区' },
              h(
                QaSelect,
                {
                  value: hostWorkspaces.activeId,
                  'aria-label': '切换工作区',
                  onChange: (event: React.ChangeEvent<HTMLSelectElement>) => hostWorkspaces.setActiveId(event.target.value),
                },
                hostWorkspaces.items.length > 0
                  ? hostWorkspaces.items.map((ws) =>
                      h('option', { key: ws.workspaceId, value: ws.workspaceId }, ws.title),
                    )
                  : h('option', { value: '' }, '默认工作区'),
              ),
            ),
          ),
        ),
        h(
          'div',
          { className: 'qa-module-body' },
          hasSubnav && !subnavCollapsed
            ? h(
                'nav',
                { className: 'qa-subnav', 'aria-label': `${t(module.labelKey)}导航` },
                h(
                  'div',
                  { className: 'qa-subnav-head' },
                  h('span', { className: 'qa-subnav-head-title' }, t(module.labelKey)),
                  h(
                    'button',
                    {
                      type: 'button',
                      className: 'qa-subnav-toggle',
                      onClick: toggleSubnav,
                      title: '收起侧边栏',
                      'aria-label': '收起侧边栏',
                    },
                    SidebarToggleIcon(false),
                  ),
                ),
                quickstartPage
                  ? h(
                      'button',
                      {
                        type: 'button',
                        className: `qa-subnav-parent-link${currentPage && currentPage.id === quickstartPage.id ? ' qa-subnav-parent-link-active' : ''}`,
                        'aria-current': currentPage && currentPage.id === quickstartPage.id ? 'page' : undefined,
                        onClick: () => setActivePageByModule((prev) => ({ ...prev, [module.id]: quickstartPage.id })),
                      },
                      h('span', { className: 'qa-subnav-item-label' }, t(quickstartPage.labelKey)),
                      h('span', { className: 'qa-exp-badge' }, '实验性'),
                    )
                  : null,
                childGroups.map((group, groupIndex) => {
                  const groupKey = `${module.id}-${groupIndex}`
                  const isCollapsed = Boolean(collapsedGroups[groupKey])
                  return h(
                    'div',
                    { key: groupKey, className: 'qa-subnav-group' },
                    group.title
                      ? h(
                          'button',
                          {
                            type: 'button',
                            className: `qa-subnav-title${isCollapsed ? ' qa-subnav-title-collapsed' : ''}`,
                            onClick: () => toggleGroupCollapse(groupKey),
                            'aria-expanded': !isCollapsed,
                          },
                          h('span', null, group.title),
                          h(
                            'svg',
                            { className: 'qa-subnav-title-chevron', width: 13, height: 13, viewBox: '0 0 16 16', fill: 'none', 'aria-hidden': 'true' },
                            h('path', { d: 'M4.5 6.5L8 10L11.5 6.5', stroke: 'currentColor', strokeWidth: 1.5, strokeLinecap: 'round', strokeLinejoin: 'round' }),
                          ),
                        )
                      : null,
                    !isCollapsed
                      ? group.items.map((page) =>
                          h(
                            'button',
                            {
                              key: page.id,
                              type: 'button',
                              className: `qa-subnav-item${currentPage && page.id === currentPage.id ? ' qa-subnav-item-active' : ''}`,
                              'aria-current': currentPage && page.id === currentPage.id ? 'page' : undefined,
                              onClick: () => setActivePageByModule((prev) => ({ ...prev, [module.id]: page.id })),
                            },
                            h(
                              'span',
                              { className: 'qa-subnav-item-main' },
                              renderSubmenuIcon(page.id),
                              h('span', { className: 'qa-subnav-item-label' }, t(page.labelKey)),
                            ),
                            h('span', { className: 'qa-exp-badge' }, '实验性'),
                          ),
                        )
                      : null,
                  )
                }),
              )
            : null,
          h(
            'section',
            { className: `qa-content${module.blank ? ' qa-content-blank' : ''}` },
            module.settings
              ? h(
                  React.Fragment,
                  null,
                  h(
                    'div',
                    { className: 'qa-content-head' },
                    h(
                      'div',
                      null,
                      h('h1', { className: 'qa-content-title' }, t('navSettings')),
                      h('p', { className: 'qa-content-sub' }, '管理顶部模块与左侧子菜单显示', h(QaInfoTip, { text: '修改立即保存，关闭的菜单不会出现在主面板。' })),
                    ),
                  ),
                  h(WorkbenchSettingsPage, {
                    flash: settingsFlash, t, settings, error: settingsError, onToggleModule: toggleModule, onToggleSubmenu: toggleSubmenu,
                  }),
                )
              : module.blank
                ? h(DefectPage, { key: `${hostWorkspaces.activeId || 'default'}:defect` })
                : currentPage && PageComponent
                  ? h(
                      React.Fragment,
                      { key: workspacePageKey },
                      currentPage.ownHead
                        ? null
                        : h(
                            'div',
                            { className: 'qa-content-head' },
                            h(
                              'div',
                              null,
                              h(
                                'h1',
                                { className: 'qa-content-title', style: { display: 'flex', alignItems: 'center', gap: 8 } },
                                t(currentPage.labelKey),
                                h('span', { className: 'qa-exp-badge' }, '实验性'),
                              ),
                              pageSubtitleText
                                ? h(
                                    'p',
                                    { className: 'qa-content-sub' },
                                    shortSubtitle,
                                    pageSubtitleText.length > 26 ? h(QaInfoTip, { text: pageSubtitleText }) : null,
                                  )
                                : null,
                            ),
                          ),
                      h(PageComponent, { key: workspacePageKey }),
                    )
                  : h(Empty, { text: '该模块下没有可见的子菜单，请在系统设置「测试工作台」中开启。' }),
          ),
        ),
      )
    }

    const dictionaries = {
      zh: {
        navWorkbench: '测试工作台',
        navTestsuite: '功能测试',
        navApi: '接口自动化',
        navWeb: 'Web 自动化',
        navApp: 'APP 自动化',
        navPerf: '性能测试',
        navDb: '数据库配置',
        navDefect: '缺陷管理',
        pageDefects: '缺陷列表',
        navSettings: '设置',
        pageTestsuiteOverview: '快速开始',
        pageTestsuiteKnowledge: '知识库',
        pageTestsuiteDocs: '项目文档',
        pageTestsuiteStandards: '公共规范',
        pageTestsuiteSource: '源码与版本',
        pageTestsuiteExperience: '经验沉淀',
        pageTestsuiteBusinessAnalysis: '业务分析',
        pageTestsuiteChangeImpact: '变更影响',
        pageTestsuiteRegression: '回归清单',
        pageTestsuiteRequirementCoverage: '需求覆盖',
        pageTestsuiteTraceability: '追溯矩阵',
        pageTestsuiteDbDesign: '数据库设计',
        pageTestsuiteFunctionModules: '功能需求',
        pageTestsuiteBusinessRules: '业务规则',
        pageTestsuiteTestpoints: '测试点',
        pageTestsuiteCases: '测试用例',
        pageTestsuiteClarifications: '待澄清事项',
        pageTestsuiteCoverage: '覆盖审计',
        pageTestsuiteData: '数据与知识库',
        pageTestsuiteSettingsData: '项目设置与数据',
        pageApiOverview: '快速开始',
        pageApiInterfaceCoverage: '接口覆盖率',
        pageApiInterfaces: '接口管理',
        pageApiDependencyGraph: '依赖图谱',
        pageApiStandards: '测试规范',
        pageApiCases: '测试用例',
        pageApiBusinessFlows: '业务流程',
        pageApiFixtures: '测试夹具',
        pageApiEnvironments: '测试环境',
        pageApiSuites: '测试套件',
        pageApiPlans: '执行计划',
        pageApiReports: '测试报告',
        pageWebOverview: '快速开始',
        pageWebExplore: '探索测试',
        pageWebEnv: '环境配置',
        pageWebCases: '自动化用例',
        pageWebCasesSub: '用 Playwright 脚本维护 Web 自动化步骤，执行后留存截图与 trace',
        pageWebSuites: '测试套件',
        pageWebFlows: '公共流程与状态',
        pageWebCoverage: '覆盖率分析',
        pageWebReports: '测试报告',
        pageWebReportsSub: '汇总 Web 脚本运行结果，查看逐步骤明细、截图与 trace 证据',
        pageAppDevices: '设备管理',
        pageAppDeviceWorkbench: '设备工作台',
        pageAppEnvSimulator: '环境与模拟',
        pageAppCases: '自动化用例',
        pageAppFlows: '公共流程',
        pageAppSerialSuites: '串行套件',
        pageAppRegressions: '批量回归',
        pageAppReports: '测试报告',
        pageAppCoverage: '功能覆盖',
        pagePerfOverview: '快速开始',
        pageAppQuickstart: '快速开始',
        pageDbQuickstart: '快速开始',
        pageDefectQuickstart: '快速开始',
        pagePerfEnvironments: '压测环境',
        pagePerfCollectors: '服务器数据采集',
        pagePerfDatasets: '压测数据集',
        pagePerfScenarios: '压测场景',
        pagePerfPlans: '压测计划',
        pagePerfRecords: '压测记录',
        pageDbConnections: '数据库连接',
        pageDbSchema: '表结构与映射',
        pageDbSqlQuery: 'SQL 查询',
        pageDbSharedSql: '公共 SQL',
      },
      en: {
        navWorkbench: 'Test Workbench',
        navTestsuite: 'Functional Testing',
        navApi: 'API Automation',
        navWeb: 'Web Automation',
        navApp: 'APP Automation',
        navPerf: 'Performance Testing',
        navDb: 'Database Config',
        navDefect: 'Defect Management',
        pageDefects: 'Defects',
        navSettings: 'Settings',
        pageTestsuiteOverview: 'Project Overview',
        pageTestsuiteKnowledge: 'Knowledge Base',
        pageTestsuiteDocs: 'Project Docs',
        pageTestsuiteStandards: 'Shared Standards',
        pageTestsuiteSource: 'Source & version',
        pageTestsuiteExperience: 'Experience notes',
        pageTestsuiteBusinessAnalysis: 'Business Analysis',
        pageTestsuiteChangeImpact: 'Change Impact',
        pageTestsuiteRegression: 'Regression Checklist',
        pageTestsuiteRequirementCoverage: 'Requirement coverage',
        pageTestsuiteTraceability: 'Traceability Matrix',
        pageTestsuiteDbDesign: 'Database Design',
        pageTestsuiteFunctionModules: 'Functional Requirements',
        pageTestsuiteBusinessRules: 'Business Rules',
        pageTestsuiteTestpoints: 'Test Points',
        pageTestsuiteCases: 'Test Cases',
        pageTestsuiteClarifications: 'Clarifications',
        pageTestsuiteCoverage: 'Coverage Audit',
        pageTestsuiteData: 'Data & Knowledge Base',
        pageTestsuiteSettingsData: 'Project settings & data',
        pageApiOverview: 'Test Overview',
        pageApiInterfaceCoverage: 'Interface Coverage',
        pageApiInterfaces: 'Interface Management',
        pageApiDependencyGraph: 'Dependency Graph',
        pageApiStandards: 'Test Standards',
        pageApiCases: 'Test Cases',
        pageApiBusinessFlows: 'Business Flows',
        pageApiFixtures: 'Test Fixtures',
        pageApiEnvironments: 'Test Environments',
        pageApiSuites: 'Test Suites',
        pageApiPlans: 'Execution Plans',
        pageApiReports: 'Test Reports',
        pageWebOverview: 'Test Overview',
        pageWebExplore: 'Exploratory Testing',
        pageWebEnv: 'Environments',
        pageWebCases: 'Automation Cases',
        pageWebCasesSub: 'Maintain web automation steps as Playwright scripts; screenshots and traces are kept after each run',
        pageWebSuites: 'Test Suites',
        pageWebFlows: 'Shared Flows & States',
        pageWebCoverage: 'Coverage Analysis',
        pageWebReports: 'Test Reports',
        pageWebReportsSub: 'Web script run results with per-step details, screenshots and trace evidence',
        pageAppDevices: 'Devices',
        pageAppDeviceWorkbench: 'Device Workbench',
        pageAppEnvSimulator: 'Environments & Simulators',
        pageAppCases: 'Automation Cases',
        pageAppFlows: 'Shared Flows',
        pageAppSerialSuites: 'Serial Suites',
        pageAppRegressions: 'Batch Regressions',
        pageAppReports: 'Test Reports',
        pageAppCoverage: 'Feature Coverage',
        pagePerfOverview: 'Test Overview',
        pagePerfEnvironments: 'Load Environments',
        pagePerfCollectors: 'Server Metrics Collection',
        pagePerfDatasets: 'Load Datasets',
        pagePerfScenarios: 'Load Scenarios',
        pagePerfPlans: 'Load Plans',
        pagePerfRecords: 'Load Records',
        pageAppQuickstart: 'Quick Start',
        pageDbQuickstart: 'Quick Start',
        pageDefectQuickstart: 'Quick Start',
        pageDbConnections: 'Database Connections',
        pageDbSchema: 'Schema & Mapping',
        pageDbSqlQuery: 'SQL Query',
        pageDbSharedSql: 'Shared SQL',
      },
    }

    return {
      inject: ['slots', 'locale'],
      /** 仅用于脚本冒烟：无副作用地导出运行状态文案/样式映射，便于断言 6 种状态覆盖。 */
      __qaTest: { statusMeta, runStatusLabel },
      apply(ctx: any): void {
        try {
          ensureStyle(document)
          ctx.effect(() => ctx.locale.register('qa-suite', dictionaries))
          const t = ctx.locale.bind('qa-suite')
          // AI 会话联动：宿主提供 uiWorkspace / sessions 时，点击 AI 按钮可新开「测试模式」会话
          // 并自动预填提示词草稿（不自动发送，由用户确认或补充后再发送）。
          const ctxAny = ctx as any
          if (typeof ctxAny.inject === 'function') {
            ctxAny.inject(['sessions', 'uiWorkspace'], (scope: any) => {
              try {
                const sessions = scope.sessions
                const uiWorkspace = scope.uiWorkspace
                aiSessionBridge = async (task: AiSessionTask): Promise<string> => {
                  const text = aiTaskPrompt(task)
                  const targetWorkspaceId = workspaceSnapshot.activeId || undefined
                  if (typeof uiWorkspace?.startSession === 'function') {
                    uiWorkspace.startSession(targetWorkspaceId, {
                      agentPreset: 'test-mode',
                      prompt: text,
                      whenDraftExists: 'replace',
                    })
                    return 'test-mode-draft'
                  }
                  const sessionId = await sessions.create({ agentPreset: 'test-mode' })
                  await uiWorkspace.openSession(sessionId)
                  return String(sessionId)
                }
              } catch (error) {
                aiSessionBridge = null
                console.error('[dsh-qa-suite] ai session bridge unavailable:', error)
              }
              return () => {
                aiSessionBridge = null
              }
            })
            ctxAny.inject(['workspaces'], (scope: any) => {
              const workspaces = scope.workspaces
              const syncWorkspaces = (): void => {
                try {
                  const snap = workspaces?.list?.getSnapshot?.()
                  const rawItems = Array.isArray(snap?.items) ? snap.items : []
                  const items: WorkspaceOption[] = rawItems.map((row: any) => ({
                    workspaceId: String(row.workspaceId ?? ''),
                    title: String(row.title || row.name || row.path || row.workspaceId || '未命名工作区'),
                    path: typeof row.path === 'string' ? row.path : undefined,
                  })).filter((row: WorkspaceOption) => row.workspaceId.length > 0)
                  const prevActive = workspaceSnapshot.activeId
                  const activeId = items.some((item) => item.workspaceId === prevActive)
                    ? prevActive
                    : items[0]?.workspaceId ?? ''
                  workspaceSnapshot = { items, activeId }
                  notifyWorkspaceListeners()
                } catch {
                  // ignore workspace snapshot errors
                }
              }
              syncWorkspaces()
              const unsub = typeof workspaces?.list?.subscribe === 'function' ? workspaces.list.subscribe(syncWorkspaces) : null
              return () => {
                if (typeof unsub === 'function') unsub()
              }
            })
          }
          ctx.effect(() => {
            const disposers: Array<() => void> = []
            const track = (value: unknown): void => {
              if (typeof value === 'function') disposers.push(value as () => void)
            }
            // main 插槽允许宿主传入 initialView（SSR 冒烟 / 深链预置）：不影响真实运行时的默认视图。
            const MainPanel = (slotProps?: { initialView?: WorkbenchInitialView }): JSX.Element =>
              h(WorkbenchPanel, { t, initialView: slotProps?.initialView })
            // 槽位由父 entry 的 children 表声明（main 由 client-ui-layout 在 root 声明，
            // sidebar.panellist 同理）。插件条目是 immediately 激活的，不能在 apply 里直接
            // register：声明尚未建立会抛 "slot is not declared" 并拖垮整条 boot 链。
            // 官方写法：slots.inject(slotKey, () => disposer) —— 槽位被声明时才注册。
            track(ctx.slots.inject('main', () =>
              ctx.slots.register({ name: 'main', key: 'qa-workbench', locale: 'qa-suite' }, MainPanel),
            ))
            track(ctx.slots.inject('sidebar.panellist', () =>
              ctx.slots.register(
                { name: 'sidebar.panellist', id: 'qa-workbench', order: -70, locale: 'qa-suite', label: () => t('navWorkbench') },
                WorkbenchIcon,
              ),
            ))
            const SettingsPanel = (): JSX.Element => h(SystemSettingsSection, { t })
            track(ctx.slots.inject('settings.section', () =>
              ctx.slots.register(
                { name: 'settings.section', id: 'qa-workbench-settings', order: 60, locale: 'qa-suite', label: () => t('navWorkbench') },
                SettingsPanel,
              ),
            ))
            track(ctx.slots.inject('settings.section.icon', () =>
              ctx.slots.register(
                { name: 'settings.section.icon', id: 'qa-workbench-settings', order: 60, locale: 'qa-suite' },
                WorkbenchIcon,
              ),
            ))
            return () => {
              for (const dispose of disposers) dispose()
            }
          })
        } catch (error) {
          // 任何 client factory 抛错都会拖垮整个 app（factory 在 boot path 上执行），
          // 这里降级本插件并留下诊断信息，而不是让 DSH 整页白屏。
          console.error('[dsh-qa-suite] client apply failed:', error)
        }
      },
    }
  },
})

export {}
