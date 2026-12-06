/**
 * 交互级浏览器端到端回归测试（Playwright 真实宿主）：
 * 覆盖 3 条核心写路径：
 *   1. 接口分栏调试一键生成断言（InterfaceDrawer .qa-split-workbench -> 执行 -> + 断言）
 *   2. 三栏 SQL 工作台执行与导出（.qa-sql-workbench -> 查前20 -> 导出 CSV / 导出 JSON）
 *   3. 异步节点流 SSE 实时步骤渲染（ScenarioExecuteDrawer 勾选后台执行 -> EventSource -> 终态通过）
 *
 * 前置：真实宿主已启动（`./scripts/qa-audit.command` 或 `dsh qa-audit --port 7801 --no-open`），且本机可用 Chrome。
 * 用法：
 *   pnpm test:e2e
 *   node scripts/e2e-interactive.mjs --token <token> --base http://127.0.0.1:7801
 */
import fs from 'node:fs'
import http from 'node:http'
import { execFileSync } from 'node:child_process'
import { chromium } from 'playwright-core'

const args = process.argv.slice(2)
const getArg = (name, fallback = '') => {
  const i = args.indexOf(`--${name}`)
  return i >= 0 && args[i + 1] ? args[i + 1] : fallback
}

const BASE = getArg('base', 'http://127.0.0.1:7801')
const HOST_LOG = getArg('host-log', '/tmp/qa-audit/host-7801.log')

function resolveToken() {
  const explicit = getArg('token', process.env.QA_AUDIT_TOKEN || '')
  if (explicit) return explicit
  try {
    const log = fs.readFileSync(HOST_LOG, 'utf8')
    const hits = [...log.matchAll(/token=([A-Za-z0-9_-]+)/g)]
    if (hits.length) return hits[hits.length - 1][1]
  } catch {
    /* ignore */
  }
  return ''
}

const WEB_TOKEN = resolveToken()
if (!WEB_TOKEN) {
  console.error('✗ 未找到宿主访问令牌，请先启动 ./scripts/qa-audit.command 或传入 --token')
  process.exit(1)
}

function buildTarget() {
  const url = new URL(BASE)
  url.searchParams.set('token', WEB_TOKEN)
  return url.toString()
}

let qaToken = ''
let activeWorkspaceId = ''

async function ensureQaToken() {
  if (qaToken) return qaToken
  const res = await fetch(`${BASE}/qa/api/bootstrap`)
  const data = await res.json()
  if (!res.ok || !data?.token) {
    throw new Error(`GET /qa/api/bootstrap -> ${res.status}: ${JSON.stringify(data)}`)
  }
  qaToken = data.token
  return qaToken
}

async function api(path, options = {}) {
  const token = await ensureQaToken()
  const headers = {
    'x-qa-token': token,
    ...(activeWorkspaceId ? { 'x-qa-workspace': activeWorkspaceId } : {}),
    ...(options.body ? { 'content-type': 'application/json' } : {}),
    ...(options.headers || {}),
  }
  const res = await fetch(`${BASE}${path}`, { ...options, headers })
  const text = await res.text()
  let data = null
  try {
    data = JSON.parse(text)
  } catch {
    data = text
  }
  if (!res.ok) {
    throw new Error(`${options.method || 'GET'} ${path} -> ${res.status}: ${typeof data === 'string' ? data : JSON.stringify(data)}`)
  }
  return data
}

function assert(cond, msg) {
  if (!cond) throw new Error(`Assertion failed: ${msg}`)
}

// 1. 启动本地回环桩服务，供接口调试与异步节点流使用
const stubServer = http.createServer((req, res) => {
  const url = new URL(req.url || '/', 'http://127.0.0.1')
  if (url.pathname === '/e2e/user') {
    res.writeHead(200, { 'content-type': 'application/json' })
    res.end(JSON.stringify({ ok: true, user: { id: 42, role: 'admin' }, token: 'tok-e2e' }))
    return
  }
  if (url.pathname === '/e2e/step') {
    const delay = Number.parseInt(url.searchParams.get('delay') || '120', 10)
    setTimeout(() => {
      res.writeHead(200, { 'content-type': 'application/json' })
      res.end(JSON.stringify({ ok: true, step: 'done' }))
    }, Math.max(20, Math.min(delay, 2000)))
    return
  }
  res.writeHead(404, { 'content-type': 'application/json' })
  res.end(JSON.stringify({ ok: false }))
})

await new Promise((resolve) => stubServer.listen(0, '127.0.0.1', resolve))
const stubPort = stubServer.address().port
const stubBase = `http://127.0.0.1:${stubPort}`

// 2. 创建临时 SQLite 数据库
const dbFile = `/tmp/qa-e2e-sql-${process.pid}.db`
execFileSync('sqlite3', [
  dbFile,
  'CREATE TABLE e2e_users (id INTEGER PRIMARY KEY, name TEXT); INSERT INTO e2e_users VALUES (1, "Alice"), (2, "Bob");',
])

const created = { envId: '', ifaceId: '', dbId: '', scenarioId: '' }
const consoleErrors = []
const sseRequests = []

const browser = await chromium.launch({ channel: 'chrome', headless: true })
const context = await browser.newContext({ viewport: { width: 1600, height: 944 }, acceptDownloads: true })
const page = await context.newPage()
page.on('console', (msg) => {
  if (msg.type() === 'error') consoleErrors.push(msg.text())
})
page.on('pageerror', (err) => consoleErrors.push(`pageerror: ${err.message}`))
page.on('request', (req) => {
  if (/\/qa\/api\/runs\/RUN-\d+\/events/.test(req.url())) sseRequests.push(req.url())
})

async function openTestPilot() {
  await page.goto(buildTarget(), { waitUntil: 'domcontentloaded' })
  const sidebarEntry = page.locator('button:has-text("TestPilot"), [role="button"]:has-text("TestPilot")').first()
  await sidebarEntry.waitFor({ state: 'visible', timeout: 15000 })
  await sidebarEntry.click()
  await page.locator('.qa-topnav').waitFor({ state: 'visible', timeout: 15000 })
}

async function clickTopModule(label) {
  await page.locator('.qa-topnav button', { hasText: label }).first().click()
}

async function clickSubmenu(label) {
  await page.locator('.qa-subnav button', { hasText: label }).first().click()
}

try {
  await openTestPilot()
  const reg = await api('/qa/api/workspace-registry').catch(() => null)
  if (reg?.workspaceIds?.length) activeWorkspaceId = reg.workspaceIds[0]

  // 预置测试资产
  const envRes = await api('/qa/api/environments', {
    method: 'POST',
    body: JSON.stringify({ name: 'E2E_STUB_ENV', baseUrl: stubBase }),
  })
  created.envId = envRes.item.id

  const ifaceRes = await api('/qa/api/interfaces', {
    method: 'POST',
    body: JSON.stringify({
      name: 'E2E_用户详情',
      method: 'GET',
      path: '/e2e/user',
      module: 'E2E',
      summary: 'E2E split workbench test',
      headers: {},
      body: '',
    }),
  })
  created.ifaceId = ifaceRes.item.id

  const dbRes = await api('/qa/api/db/connections', {
    method: 'POST',
    body: JSON.stringify({ name: 'E2E_SQLITE_DB', kind: 'sqlite', path: dbFile }),
  })
  created.dbId = dbRes.item.id

  const scRes = await api('/qa/api/scenarios', {
    method: 'POST',
    body: JSON.stringify({
      name: 'E2E_SSE_SCENARIO',
      description: 'E2E async SSE test',
      steps: [
        { kind: 'request', interfaceId: created.ifaceId, name: '步骤一：调用接口' },
        { kind: 'wait', waitMs: 150, name: '步骤二：等待 150ms' },
        { kind: 'request', interfaceId: created.ifaceId, name: '步骤三：复核接口' },
      ],
    }),
  })
  created.scenarioId = scRes.item.id

  // ── 用例 1：接口分栏调试一键生成断言 ─────────────────────────────────
  await clickTopModule('接口自动化')
  await clickSubmenu('接口管理')
  const ifaceRow = page.locator('tr', { hasText: 'E2E_用户详情' }).first()
  await ifaceRow.waitFor({ state: 'visible', timeout: 10000 })
  await ifaceRow.locator('button', { hasText: '详情' }).click()

  const drawer = page.locator('.qa-drawer')
  await drawer.waitFor({ state: 'visible', timeout: 10000 })
  await drawer.locator('[role="tab"]', { hasText: '调试' }).click()
  await drawer.locator('.qa-split-workbench').waitFor({ state: 'visible', timeout: 10000 })

  // 选择刚创建的 E2E_STUB_ENV
  const envTrigger = drawer.locator('.qa-select-trigger').first()
  await envTrigger.click()
  await page.locator('.qa-select-option', { hasText: 'E2E_STUB_ENV' }).first().click()

  // 点击执行并等待响应区出现返回值与响应字段速采
  await drawer.locator('.qa-split-workbench button.qa-btn-primary', { hasText: '执行' }).click()
  await drawer.locator('.qa-split-workbench').locator('text=响应字段速采').first().waitFor({ state: 'visible', timeout: 10000 })
  await drawer.locator('.qa-split-workbench').locator('text=admin').first().waitFor({ state: 'visible', timeout: 10000 })

  // 点击第一个「+ 断言」与「+ 提取」按钮
  const addAssertBtn = drawer.locator('button', { hasText: '+ 断言' }).first()
  await addAssertBtn.waitFor({ state: 'visible', timeout: 10000 })
  await addAssertBtn.click()
  await drawer.locator('text=已添加断言：').first().waitFor({ state: 'visible', timeout: 10000 })

  const addExtractBtn = drawer.locator('button', { hasText: '+ 提取' }).first()
  await addExtractBtn.click()
  await drawer.locator('text=已添加变量提取：').first().waitFor({ state: 'visible', timeout: 10000 })

  await drawer.locator('button[aria-label="关闭"]').click()
  console.log('✓ E2E 1: 接口分栏调试执行与一键「+ 断言 / + 提取」闭环通过')

  // ── 用例 2：三栏 SQL 工作台执行与导出 ────────────────────────────────
  await clickTopModule('数据库配置')
  await clickSubmenu('SQL 查询')
  await page.locator('.qa-sql-workbench').waitFor({ state: 'visible', timeout: 10000 })

  // 选择刚创建的 E2E_SQLITE_DB
  const dbSelect = page.locator('.qa-sql-workbench button[aria-label="选择数据库"]').first()
  await dbSelect.click()
  await page.locator('.qa-select-option', { hasText: 'E2E_SQLITE_DB' }).first().click()

  // 点击 e2e_users 的「查前20」并运行查询
  const tableItem = page.locator('.qa-sql-sidebar', { hasText: 'e2e_users' }).first()
  await tableItem.waitFor({ state: 'visible', timeout: 10000 })
  await page.locator('.qa-sql-sidebar button', { hasText: '查前20' }).first().click()
  await page.locator('.qa-sql-workbench button.qa-btn-primary').first().click()

  // 验证结果表格渲染 Alice / Bob
  await page.locator('.qa-sql-workbench td', { hasText: 'Alice' }).first().waitFor({ state: 'visible', timeout: 10000 })
  await page.locator('.qa-sql-workbench td', { hasText: 'Bob' }).first().waitFor({ state: 'visible', timeout: 10000 })

  // 导出 CSV 与 JSON 下载验证
  const [csvDownload] = await Promise.all([
    page.waitForEvent('download', { timeout: 10000 }),
    page.locator('.qa-sql-workbench button', { hasText: '导出 CSV' }).click(),
  ])
  assert(csvDownload.suggestedFilename().endsWith('.csv'), `unexpected CSV filename: ${csvDownload.suggestedFilename()}`)

  const [jsonDownload] = await Promise.all([
    page.waitForEvent('download', { timeout: 10000 }),
    page.locator('.qa-sql-workbench button', { hasText: '导出 JSON' }).click(),
  ])
  assert(jsonDownload.suggestedFilename().endsWith('.json'), `unexpected JSON filename: ${jsonDownload.suggestedFilename()}`)
  console.log('✓ E2E 2: 三栏 SQL 工作台查表、渲染与 CSV/JSON 导出闭环通过')

  // ── 用例 3：异步节点流 SSE 实时步骤渲染 ──────────────────────────────
  await clickTopModule('接口自动化')
  await clickSubmenu('测试用例')
  const scRow = page.locator('tr', { hasText: 'E2E_SSE_SCENARIO' }).first()
  await scRow.waitFor({ state: 'visible', timeout: 10000 })
  await scRow.locator('button', { hasText: '执行' }).first().click()

  const scDrawer = page.locator('.qa-drawer')
  await scDrawer.waitFor({ state: 'visible', timeout: 10000 })

  // 选择环境并勾选「后台执行」
  const scEnvTrigger = scDrawer.locator('.qa-select-trigger').first()
  await scEnvTrigger.click()
  await page.locator('.qa-select-option', { hasText: 'E2E_STUB_ENV' }).first().click()

  const bgCheckbox = scDrawer.locator('label', { hasText: '后台执行' }).locator('input[type="checkbox"]')
  if (!(await bgCheckbox.isChecked())) await bgCheckbox.check()

  await scDrawer.locator('button.qa-btn-primary', { hasText: '执行' }).click()

  // 等待页面后台执行队列出现并转为「通过」，且确认触发了 /qa/api/runs/RUN-.../events SSE 订阅
  const bgRunItem = page.locator('.qa-async-run-card, .qa-panel', { hasText: 'E2E_SSE_SCENARIO' }).first()
  await bgRunItem.waitFor({ state: 'visible', timeout: 10000 })
  await page.locator('.qa-badge-passed, .qa-badge-confirmed', { hasText: '通过' }).first().waitFor({ state: 'visible', timeout: 15000 })
  assert(sseRequests.length > 0, 'expected EventSource request to /qa/api/runs/RUN-.../events')
  console.log(`✓ E2E 3: 异步节点流 SSE 实时步骤渲染通过（捕获 ${sseRequests.length} 条 EventSource 订阅）`)

  assert(consoleErrors.length === 0, `unexpected browser console errors:\n${consoleErrors.join('\n')}`)
  console.log('ALL E2E PASSED (0 console errors)')
} finally {
  // 清理测试数据
  if (created.scenarioId) await api(`/qa/api/scenarios/${created.scenarioId}`, { method: 'DELETE' }).catch(() => {})
  if (created.ifaceId) await api(`/qa/api/interfaces/${created.ifaceId}`, { method: 'DELETE' }).catch(() => {})
  if (created.envId) await api(`/qa/api/environments/${created.envId}`, { method: 'DELETE' }).catch(() => {})
  if (created.dbId) await api(`/qa/api/db/connections/${created.dbId}`, { method: 'DELETE' }).catch(() => {})
  await browser.close().catch(() => {})
  stubServer.close()
  try {
    fs.unlinkSync(dbFile)
  } catch {
    /* ignore */
  }
}
