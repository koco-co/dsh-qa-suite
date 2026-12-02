/**
 * qa-suite web client half.
 *
 * Loaded by DSH's Client ModuleLoader from the bundle's `./client` export. The
 * factory registers one sidebar entry plus its matching keyed `main` page
 * (ADR-0003: native React 18, no iframe).
 *
 * M0 scope: the page proves the host seam — health of the local API and of the
 * `qa_suite` storage domain, plus one storage smoke write.
 */

window.__ModuleLoader__.load({
  id: 'dsh-qa-suite',
  factory(require) {
    const React = require('react')
    const h = React.createElement

    const NS = 'qa-suite'
    const PANEL_ID = 'qa-suite'
    const API_BASE = 'qa/api/'

    const dictionaries = {
      zh: {
        nav: 'AI 测试平台',
        title: 'AI 测试平台',
        subtitle: '需求 → 测试点 → 用例 → 接口 / Web 执行 → 报告 → 缺陷',
        m0: 'M0 骨架：插件已安装，宿主存储域与本地 API 已连通。业务页面从 M1 开始。',
        localApi: '本地 API',
        storageDomain: '存储域 qa_suite',
        state: '状态',
        stateOpen: '已打开',
        stateOpening: '打开中',
        stateError: '错误',
        projects: '项目',
        smokeRecords: '冒烟记录',
        runSmoke: '运行存储冒烟',
        running: '执行中…',
        refresh: '刷新',
        smokeOk: '冒烟写入成功',
        smokeFail: '冒烟失败',
        next: '下一步（M1）',
        nextItems: '项目 / 知识库 / 测试点 / 用例页面，以及 QA 测试模式 preset 与生成工具。',
        error: '加载失败',
        version: '版本',
      },
      en: {
        nav: 'AI QA Suite',
        title: 'AI QA Suite',
        subtitle: 'Requirement → test point → case → API/Web run → report → defect',
        m0: 'M0 skeleton: the plugin is installed; the host storage domain and local API are reachable. Feature pages start at M1.',
        localApi: 'Local API',
        storageDomain: 'Storage domain qa_suite',
        state: 'State',
        stateOpen: 'open',
        stateOpening: 'opening',
        stateError: 'error',
        projects: 'Projects',
        smokeRecords: 'Smoke records',
        runSmoke: 'Run storage smoke',
        running: 'Running…',
        refresh: 'Refresh',
        smokeOk: 'Smoke write succeeded',
        smokeFail: 'Smoke failed',
        next: 'Next (M1)',
        nextItems: 'Project / knowledge base / test point / case pages, plus the QA preset and generation tools.',
        error: 'Failed to load',
        version: 'Version',
      },
    }

    async function getJson(path) {
      const response = await fetch(new URL(path, new URL(API_BASE, document.baseURI)), {
        headers: { accept: 'application/json' },
      })
      const body = await response.json().catch(() => null)
      if (!response.ok) {
        throw new Error(body?.error ?? `${response.status} ${response.statusText}`)
      }
      return body
    }

    async function postSmoke() {
      const { token } = await getJson('bootstrap')
      const response = await fetch(new URL('smoke', new URL(API_BASE, document.baseURI)), {
        method: 'POST',
        headers: { 'content-type': 'application/json', 'x-qa-token': token },
        body: '{}',
      })
      const body = await response.json().catch(() => null)
      if (!response.ok) {
        throw new Error(body?.error ?? `${response.status} ${response.statusText}`)
      }
      return body
    }

    const styles = {
      root: {
        boxSizing: 'border-box',
        height: '100%',
        overflow: 'auto',
        padding: '28px 32px 48px',
        color: 'inherit',
        background: 'transparent',
        fontSize: 13,
        lineHeight: 1.6,
      },
      header: { display: 'flex', alignItems: 'baseline', gap: 12, flexWrap: 'wrap' },
      title: { margin: 0, fontSize: 22, fontWeight: 600, letterSpacing: '-0.01em' },
      subtitle: { margin: '4px 0 0', opacity: 0.65, fontSize: 13 },
      badge: {
        padding: '2px 8px',
        borderRadius: 999,
        border: '1px solid currentColor',
        opacity: 0.75,
        fontSize: 11,
      },
      note: {
        margin: '18px 0 20px',
        padding: '10px 14px',
        borderRadius: 10,
        border: '1px solid rgba(127,127,127,0.28)',
        background: 'rgba(127,127,127,0.06)',
      },
      grid: {
        display: 'grid',
        gridTemplateColumns: 'repeat(auto-fit, minmax(260px, 1fr))',
        gap: 14,
        marginBottom: 18,
      },
      card: {
        padding: '14px 16px',
        borderRadius: 12,
        border: '1px solid rgba(127,127,127,0.28)',
        background: 'rgba(127,127,127,0.04)',
      },
      cardTitle: { fontSize: 12, opacity: 0.6, marginBottom: 6, textTransform: 'uppercase', letterSpacing: '0.04em' },
      row: { display: 'flex', justifyContent: 'space-between', gap: 16, padding: '2px 0' },
      mono: { fontFamily: 'ui-monospace, SFMono-Regular, Menlo, monospace', fontSize: 12 },
      actions: { display: 'flex', gap: 10, alignItems: 'center', flexWrap: 'wrap' },
      button: {
        appearance: 'none',
        cursor: 'pointer',
        padding: '6px 14px',
        borderRadius: 8,
        border: '1px solid rgba(127,127,127,0.4)',
        background: 'rgba(127,127,127,0.12)',
        color: 'inherit',
        fontSize: 13,
      },
      ok: { color: '#1a7f37' },
      bad: { color: '#c0392b' },
      muted: { opacity: 0.6 },
    }

    function QaIcon({ size = 16 }) {
      return h(
        'svg',
        {
          width: size,
          height: size,
          viewBox: '0 0 24 24',
          fill: 'none',
          stroke: 'currentColor',
          strokeWidth: 1.8,
          strokeLinecap: 'round',
          strokeLinejoin: 'round',
          'aria-hidden': true,
          focusable: 'false',
          style: { display: 'block', pointerEvents: 'none' },
        },
        h('path', { d: 'M9 4h6' }),
        h('rect', { x: 4.5, y: 4, width: 15, height: 17, rx: 3 }),
        h('path', { d: 'M8.5 11h7M8.5 15h4.5' }),
        h('path', { d: 'M14.5 18.5l1.8 1.8 3-3.2' }),
      )
    }

    function StateText({ t, state }) {
      if (state === 'open') return h('span', { style: styles.ok }, t('stateOpen'))
      if (state === 'opening') return h('span', { style: styles.muted }, t('stateOpening'))
      return h('span', { style: styles.bad }, t('stateError'))
    }

    function Page({ t }) {
      const [health, setHealth] = React.useState(null)
      const [error, setError] = React.useState('')
      const [smoke, setSmoke] = React.useState(null)
      const [smokeError, setSmokeError] = React.useState('')
      const [pending, setPending] = React.useState(false)

      const load = React.useCallback(async () => {
        setError('')
        try {
          setHealth(await getJson('health'))
        } catch (cause) {
          setError(cause instanceof Error ? cause.message : String(cause))
        }
      }, [])

      React.useEffect(() => {
        void load()
      }, [load])

      const runSmoke = async () => {
        setPending(true)
        setSmokeError('')
        setSmoke(null)
        try {
          const result = await postSmoke()
          setSmoke(result)
          void load()
        } catch (cause) {
          setSmokeError(cause instanceof Error ? cause.message : String(cause))
        } finally {
          setPending(false)
        }
      }

      const storage = health?.storage
      const state = storage?.state ?? 'opening'

      return h(
        'div',
        { style: styles.root },
        h(
          'div',
          { style: styles.header },
          h('h1', { style: styles.title }, t('title')),
          h('span', { style: styles.badge }, t('version') + ' ' + (health?.version ?? '…')),
        ),
        h('p', { style: styles.subtitle }, t('subtitle')),
        h('div', { style: styles.note }, t('m0')),

        error ? h('p', { style: styles.bad }, `${t('error')}: ${error}`) : null,

        h(
          'div',
          { style: styles.grid },
          h(
            'section',
            { style: styles.card },
            h('div', { style: styles.cardTitle }, t('localApi')),
            h('div', { style: styles.row }, h('span', {}, t('state')), health ? h('span', { style: styles.ok }, 'ok') : h('span', { style: styles.muted }, '…')),
            h('div', { style: styles.row }, h('span', {}, 'health'), h('span', { style: styles.mono }, '/qa/api/health')),
            h('div', { style: styles.row }, h('span', {}, 'time'), h('span', { style: styles.mono }, health?.time ?? '…')),
          ),
          h(
            'section',
            { style: styles.card },
            h('div', { style: styles.cardTitle }, t('storageDomain')),
            h('div', { style: styles.row }, h('span', {}, t('state')), h(StateText, { t, state })),
            h('div', { style: styles.row }, h('span', {}, t('projects')), h('span', { style: styles.mono }, String(storage?.tables?.projects ?? 0))),
            h('div', { style: styles.row }, h('span', {}, t('smokeRecords')), h('span', { style: styles.mono }, String(storage?.tables?.smoke ?? 0))),
            storage?.error ? h('div', { style: styles.row }, h('span', { style: styles.bad }, storage.error)) : null,
          ),
        ),

        h(
          'div',
          { style: styles.actions },
          h('button', { type: 'button', style: styles.button, disabled: pending, onClick: () => void runSmoke() }, pending ? t('running') : t('runSmoke')),
          h('button', { type: 'button', style: styles.button, onClick: () => void load() }, t('refresh')),
          smoke ? h('span', { style: styles.ok }, `${t('smokeOk')} → ${smoke.total}`) : null,
          smokeError ? h('span', { style: styles.bad }, `${t('smokeFail')}: ${smokeError}`) : null,
        ),

        smoke?.record
          ? h('p', { style: { ...styles.muted, ...styles.mono, marginTop: 10 } }, JSON.stringify(smoke.record))
          : null,

        h('h2', { style: { fontSize: 14, margin: '28px 0 6px' } }, t('next')),
        h('p', { style: { ...styles.muted, margin: 0 } }, t('nextItems')),
      )
    }

    return {
      inject: ['slots', 'locale'],
      apply(ctx) {
        ctx.effect(() => ctx.locale.register(NS, dictionaries), 'qa-suite: dictionaries')

        const t = ctx.locale.bind(NS)

        ctx.effect(
          () =>
            ctx.slots.inject('main', () =>
              ctx.slots.register({ name: 'main', key: PANEL_ID }, () => h(Page, { t })),
            ),
          'qa-suite: main panel',
        )

        ctx.effect(
          () =>
            ctx.slots.inject('sidebar.panellist', () =>
              ctx.slots.register(
                {
                  name: 'sidebar.panellist',
                  id: PANEL_ID,
                  order: 20,
                  label: () => t('nav'),
                },
                (owner = {}) => h(QaIcon, { size: owner.size ?? 16 }),
              ),
            ),
          'qa-suite: sidebar entry',
        )
      },
    }
  },
})
