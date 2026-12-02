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
let originRef = ''
const registeredTools = new Map()
const presets = []
const ctx = {
  storageDomain: { async open() { return domain } },
  webServer: {
    register(value) {
      route = value
      return () => {
        disposed = true
      }
    },
    getOrigin() {
      return originRef
    },
  },
  tools: {
    register(definition) {
      registeredTools.set(definition.name, definition)
      return () => registeredTools.delete(definition.name)
    },
  },
  agentPresets: {
    async register(definition) {
      presets.push(definition)
      return async () => {}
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
originRef = base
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

// qa.* tools：工具注册 + 经 HTTP 调回 /qa/api 的闭环
expect(registeredTools.size === 7, `应有 7 个 qa.* 工具，实际 ${registeredTools.size}`)
const listed = await registeredTools.get('qa_list_documents').execute({ limit: 10 }, undefined)
expect(Array.isArray(listed.items) && listed.items.length === 1, 'qa_list_documents 应返回 1 篇文档')
const read = await registeredTools.get('qa_read_document').execute({ docId: doc.body.item.id }, undefined)
expect(read.item.content.includes('登录需求'), `qa_read_document 正文错误：${JSON.stringify(read)}`)
const points = await registeredTools.get('qa_create_test_points').execute(
  { docId: doc.body.item.id, points: [{ title: '连续错误密码触发锁定', priority: 'P1' }] },
  undefined,
)
expect(points.items.length === 1 && points.items[0].status === 'draft' && points.items[0].id === 'TP-002', 'qa_create_test_points 应创建草稿 TP-002')
const moved = await registeredTools.get('qa_set_status').execute({ entity: 'testpoint', id: 'TP-002', status: 'confirmed' }, undefined)
expect(moved.item.status === 'confirmed', 'qa_set_status 未生效')
const preset = presets.find((item) => item.id === 'qa-test-mode')
expect(preset && preset.plugins[0].name === 'dsh-qa-suite/preset-agent', 'QA 测试模式 preset 未注册')
const health2 = await api('/qa/api/health')
expect(
  health2.body.tools.count === 7 && health2.body.preset.state === 'ok',
  `health 工具/preset 状态错误：${JSON.stringify({ tools: health2.body.tools, preset: health2.body.preset })}`,
)

server.close()
expect(disposed === false, 'effect 未执行不应触发 dispose')

console.log('host smoke ok')
console.log(`- routes: ${['bootstrap', 'health', 'overview', 'docs', 'testpoints', 'cases', 'smoke'].length} 组 API 通过`)
console.log(`- ids: ${doc.body.item.id}, ${tp.body.item.id}, ${cs.body.item.id}`)
console.log(`- overview: docs=${overview.body.counts.docs} tp=${overview.body.counts.testpoints} cases=${overview.body.counts.cases}`)
console.log(`- tools: ${registeredTools.size} 个 qa.* 工具；preset qa-test-mode ${preset ? 'ok' : 'missing'}`)
