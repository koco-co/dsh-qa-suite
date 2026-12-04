/**
 * 窄屏回归自检：真实宿主内逐页扫描各档视口的内容区横向溢出。
 *
 * 门槛：任一所测页面在任一视口出现「可见元素超出内容区右缘」「内容区自身横向滚动」
 * 「文档级横向滚动」或「表格未被 .qa-table-scroll 包裹」即判失败（退出码 1）。
 *
 * 用法：
 *   pnpm audit:narrow                      # 自动从 /tmp/qa-audit/host-7801.log 读取 token
 *   node scripts/narrow-audit.mjs --token <token> --base http://127.0.0.1:7801
 *   node scripts/narrow-audit.mjs --widths 1440,1280,1024,900,768 --shots /tmp/qa-audit/narrow/fail
 *   node scripts/narrow-audit.mjs --json /tmp/qa-audit/narrow/report.json --host-log /tmp/qa-audit/host-7801.log
 *
 * 前置：真实宿主已启动（`dsh qa-audit --port 7801 --no-open`），且本机可用 Chrome。
 * 说明：脚本只做只读巡检，不写入宿主数据；页面枚举按顶部模块与子菜单顺序动态获取。
 */
import fs from 'node:fs'
import path from 'node:path'
import { chromium } from 'playwright-core'

const args = process.argv.slice(2)
const getArg = (name, fallback = '') => {
  const i = args.indexOf(`--${name}`)
  return i >= 0 && args[i + 1] ? args[i + 1] : fallback
}

const BASE = getArg('base', 'http://127.0.0.1:7801')
const HOST_LOG = getArg('host-log', '/tmp/qa-audit/host-7801.log')
const WIDTHS = getArg('widths', '1440,1280,1024,960,900,860,820,768,700')
  .split(',')
  .map((v) => Number.parseInt(v.trim(), 10))
  .filter((v) => v > 0)
const HEIGHT = Number.parseInt(getArg('height', '900'), 10)
const SHOTS = getArg('shots', '')
const JSON_OUT = getArg('json', '')

function resolveToken() {
  const explicit = getArg('token', process.env.QA_AUDIT_TOKEN || '')
  if (explicit) return explicit
  try {
    const log = fs.readFileSync(HOST_LOG, 'utf8')
    const hits = [...log.matchAll(/token=([A-Za-z0-9_-]+)/g)]
    if (hits.length) return hits[hits.length - 1][1]
  } catch {
    /* 忽略：没有日志时按无 token 访问 */
  }
  return ''
}

const token = resolveToken()
const target = new URL(BASE)
if (token) target.searchParams.set('token', token)

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))

function fail(message) {
  console.error(`✗ ${message}`)
  process.exit(1)
}

const browser = await chromium.launch({ channel: 'chrome', headless: true })
const page = await browser.newPage({ viewport: { width: 1600, height: 1000 } })
const consoleErrors = []
page.on('console', (msg) => {
  if (msg.type() === 'error') consoleErrors.push(msg.text())
})
page.on('pageerror', (err) => consoleErrors.push(`pageerror: ${err.message}`))

const hasPanel = async () => (await page.locator('.qa-content').count()) > 0

async function enterPlatform() {
  const direct = page.locator('button').filter({ hasText: '测试一体化平台' }).first()
  if ((await direct.count()) > 0) {
    await direct.click({ timeout: 8000 }).catch(() => {})
    await sleep(1400)
    if (await hasPanel()) return true
  }
  const more = page.locator('button').filter({ hasText: /^更多/ }).first()
  if ((await more.count()) > 0) {
    await more.click().catch(() => {})
    await sleep(700)
    const item = page.getByText('测试一体化平台', { exact: true }).last()
    if ((await item.count()) > 0) {
      await item.click().catch(() => {})
      await sleep(1600)
    }
  }
  return hasPanel()
}

await page.goto(target.toString(), { waitUntil: 'domcontentloaded' })
await sleep(4000)
let entered = false
for (let attempt = 0; attempt < 4 && !entered; attempt += 1) {
  entered = await enterPlatform()
  if (!entered) await sleep(800)
}
if (!entered) fail('未能进入「测试一体化平台」面板：请确认宿主已启动且 token 正确')
await page.addStyleTag({ content: '*,*::before,*::after{animation:none!important;transition:none!important}' })

/** 顶部模块按钮数量与各模块下的子菜单条目（在 1600 宽下枚举，保证标签与顺序稳定）。 */
const moduleCount = await page.locator('button.qa-topnav-item').count()
if (!moduleCount) fail('未找到顶部模块导航（.qa-topnav-item）')

const modules = []
for (let m = 0; m < moduleCount; m += 1) {
  await page.locator('button.qa-topnav-item').nth(m).click()
  await sleep(500)
  const moduleLabel = await page.evaluate((index) => {
    const btn = document.querySelectorAll('button.qa-topnav-item')[index]
    return btn ? btn.textContent?.trim() || btn.getAttribute('aria-label') || `模块${index + 1}` : `模块${index + 1}`
  }, m)
  const pages = await page.evaluate(() =>
    Array.from(document.querySelectorAll('.qa-subnav-parent-link, .qa-subnav-item')).map((el) => ({
      label:
        el.querySelector('.qa-subnav-item-label')?.textContent?.trim() ||
        el.getAttribute('title') ||
        el.textContent?.trim() ||
        '页面',
    })),
  )
  modules.push({ label: moduleLabel, pages })
}

const totalPages = modules.reduce((sum, m) => sum + m.pages.length, 0)
if (!totalPages) fail('未枚举到任何子页面（.qa-subnav-item / .qa-subnav-parent-link）')
console.log(`窄屏巡检：${moduleCount} 个模块 / ${totalPages} 个页面 × ${WIDTHS.length} 档视口`)

const NAV = '.qa-subnav-parent-link, .qa-subnav-item, .qa-subnav-rail-item'

function overflows() {
  const content = document.querySelector('.qa-content')
  if (!content) return { error: 'content missing' }
  const cr = content.getBoundingClientRect()
  const issues = []
  const near = (a, b) => Math.abs(a - b) < 1.5
  for (const el of content.querySelectorAll('*')) {
    const cs = getComputedStyle(el)
    if (cs.display === 'none' || cs.visibility === 'hidden' || Number.parseFloat(cs.opacity) === 0) continue
    if (cs.position === 'fixed') continue
    const r = el.getBoundingClientRect()
    if (r.width < 1.5 || r.height < 1.5) continue
    if (r.right <= cr.right + 2) continue
    // 位于内容区内部的横向滚动容器中视为正常（宽表格等）
    let scroller = el.parentElement
    let insideScroller = false
    while (scroller && scroller !== content) {
      const s = getComputedStyle(scroller)
      if ((s.overflowX === 'auto' || s.overflowX === 'scroll') && scroller.scrollWidth > scroller.clientWidth + 1) {
        insideScroller = true
        break
      }
      scroller = scroller.parentElement
    }
    if (insideScroller) continue
    if (near(r.right, cr.right + 2)) continue
    issues.push({
      selector: `${el.tagName.toLowerCase()}${el.classList.length ? '.' + Array.from(el.classList).join('.') : ''}`,
      text: (el.textContent || '').trim().slice(0, 40),
      overflow: Math.round(r.right - cr.right),
    })
  }
  const tables = Array.from(content.querySelectorAll('table'))
  const unwrapped = tables.filter((t) => !t.closest('.qa-table-scroll')).length
  return {
    contentWidth: Math.round(cr.width),
    tier: content.dataset.qaW || null,
    contentOverflowX: Math.round(content.scrollWidth - content.clientWidth),
    docOverflowX: Math.round(document.documentElement.scrollWidth - document.documentElement.clientWidth),
    issues: issues.slice(0, 8),
    tables: tables.length,
    unwrappedTables: unwrapped,
  }
}

const failures = []
const records = []
let currentModule = -1

for (const width of WIDTHS) {
  await page.setViewportSize({ width, height: HEIGHT })
  await sleep(500)
  if (await page.locator('.qa-content').count() === 0) fail(`@${width} 丢失面板（宿主可能已重启，token 失效）`)
  currentModule = -1
  for (let m = 0; m < modules.length; m += 1) {
    if (currentModule !== m) {
      await page.locator('button.qa-topnav-item').nth(m).click()
      await sleep(420)
      currentModule = m
    }
    for (let p = 0; p < modules[m].pages.length; p += 1) {
      await page.locator(NAV).nth(p).click({ timeout: 6000 }).catch(() => {})
      await sleep(240)
      const result = await page.evaluate(overflows)
      const entry = {
        width,
        module: modules[m].label,
        page: modules[m].pages[p].label,
        ...result,
      }
      records.push(entry)
      const bad =
        (result.contentOverflowX || 0) > 1 ||
        (result.docOverflowX || 0) > 1 ||
        (result.unwrappedTables || 0) > 0 ||
        (result.issues || []).length > 0
      if (bad) {
        failures.push(entry)
        if (SHOTS) {
          fs.mkdirSync(SHOTS, { recursive: true })
          const file = path.join(SHOTS, `${width}-${m}-${p}.png`)
          await page.screenshot({ path: file }).catch(() => {})
        }
      }
    }
  }
}

if (JSON_OUT) {
  fs.mkdirSync(path.dirname(JSON_OUT), { recursive: true })
  fs.writeFileSync(JSON_OUT, JSON.stringify({ generatedAt: new Date().toISOString(), records, failures, consoleErrors }, null, 2))
}

const badConsole = consoleErrors.filter((text) => !/favicon|ResizeObserver loop/i.test(text))
console.log(`\n巡检页面 ${records.length} 次，失败 ${failures.length} 次`)
for (const f of failures.slice(0, 20)) {
  console.log(`  ✗ @${f.width} ${f.module}/${f.page} content=${f.contentWidth} ovf=${f.contentOverflowX} unwrapped=${f.unwrappedTables}`)
  for (const issue of f.issues) console.log(`      ${issue.selector} +${issue.overflow}px ${issue.text ? `(${issue.text})` : ''}`)
}
if (badConsole.length) {
  console.log(`\n控制台错误 ${badConsole.length} 条：`)
  for (const message of badConsole.slice(0, 5)) console.log(`  - ${message}`)
}

await browser.close()
if (failures.length || badConsole.length) process.exit(1)
console.log('✓ 窄屏巡检通过：未发现横向溢出或未包裹表格')
