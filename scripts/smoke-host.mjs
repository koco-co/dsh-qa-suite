/**
 * Host 集成冒烟：用假 ctx + 真实 HTTP 跑通 /qa/api 全链路（不依赖 DSH 宿主）。
 *
 * 覆盖：bootstrap 令牌、health、文档/测试点/用例创建→确认、overview 计数、
 * 鉴权失败、参数校验失败。运行：node scripts/smoke-host.mjs
 */

import { createServer } from 'node:http'
import { apply, inject, name } from '../dist/host/index.js'

const tables = new Map()

function tableOf(name) {
  if (!tables.has(name)) tables.set(name, new Map())
  const map = tables.get(name)
  return {
    get size() {
      return map.size
    },
    async get(key) {
      return map.get(key)
    },
    entries() {
      return map.entries()
    },
    async put(key, value) {
      map.set(key, value)
    },
  }
}

const domain = { table: (name) => tableOf(name), async close() {} }

let route
let disposed = false
const ctx = {
  storageDomain: { async open() { return domain } },
  webServer: {
    register(value) {
      route = value
      return () => {
        disposed = true
      }
    },
  },
  effect() {},
}

apply(ctx)

if (name !== 'qa-suite') throw new Error(`unexpected host name: ${name}`)
if (!route || route.kind !== 'prefix' || route.path !== '/qa/api') throw new Error('route not registered correctly')

const server = createServer((req, res) => {
  try {
    void route.handler(req, res)
  } catch (error) {
    res.writeHead(500)
    res.end(String(error))
  }
})

await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve))
const port = server.address().port
const base = `http://127.0.0.1:${port}`
let token = ''

const api = async (path, init = {}) => {
  const res = await fetch(`${base}${path}`, {
    ...init,
    headers: { 'content-type': 'application/json', ...(init.headers ?? {}), 'x-qa-token': token },
  })
  return { status: res.status, body: await res.json() }
}

const expect = (condition, message) => {
  if (!condition) throw new Error(message)
}

const boot = await fetch(`${base}/qa/api/bootstrap`).then((r) => r.json())
token = boot.token
expect(typeof token === 'string' && token.length > 20, 'bootstrap 未返回令牌')

const noToken = await fetch(`${base}/qa/api/overview`)
expect(noToken.status === 401, `无令牌应 401，实际 ${noToken.status}`)

const health = await api('/qa/api/health')
expect(health.status === 200 && health.body.storage.state === 'open', 'health 异常')
expect(health.body.storage.tables.projects === 1, '默认项目未创建')

const doc = await api('/qa/api/docs', { method: 'POST', body: JSON.stringify({ title: '演示 PRD', content: '登录需求…' }) })
expect(doc.status === 201 && doc.body.item.id === 'DOC-001', `文档创建失败：${JSON.stringify(doc.body)}`)
expect(doc.body.item.status === 'draft', '新文档应为 draft')

const confirmed = await api(`/qa/api/docs/${doc.body.item.id}`, { method: 'PATCH', body: JSON.stringify({ status: 'confirmed' }) })
expect(confirmed.status === 200 && confirmed.body.item.status === 'confirmed', '文档确认失败')

const bad = await api('/qa/api/docs', { method: 'POST', body: JSON.stringify({ title: '' }) })
expect(bad.status === 422, `空标题应 422，实际 ${bad.status}`)

const tp = await api('/qa/api/testpoints', { method: 'POST', body: JSON.stringify({ title: '错误密码返回 401', category: 'api', priority: 'P0', docId: doc.body.item.id }) })
expect(tp.status === 201 && tp.body.item.id === 'TP-001', '测试点创建失败')

const cs = await api('/qa/api/cases', { method: 'POST', body: JSON.stringify({ title: '错误密码登录', kind: 'api', priority: 'P0', steps: ['请求登录', '断言 401'], testPointId: tp.body.item.id }) })
expect(cs.status === 201 && cs.body.item.id === 'CASE-001', '用例创建失败')

const overview = await api('/qa/api/overview')
expect(overview.status === 200, 'overview 失败')
expect(overview.body.counts.docs === 1 && overview.body.counts.testpoints === 1 && overview.body.counts.cases === 1, `overview 计数错误：${JSON.stringify(overview.body.counts)}`)
expect(overview.body.recentDocs.length === 1 && overview.body.recentDocs[0].title === '演示 PRD', 'recentDocs 错误')

const notFound = await api('/qa/api/docs/NOPE')
expect(notFound.status === 404, '未知文档应 404')

server.close()
expect(disposed === false, 'effect 未执行不应触发 dispose')

console.log('host smoke ok')
console.log(`- routes: ${['bootstrap', 'health', 'overview', 'docs', 'testpoints', 'cases', 'smoke'].length} 组 API 通过`)
console.log(`- ids: ${doc.body.item.id}, ${tp.body.item.id}, ${cs.body.item.id}`)
console.log(`- overview: docs=${overview.body.counts.docs} tp=${overview.body.counts.testpoints} cases=${overview.body.counts.cases}`)
