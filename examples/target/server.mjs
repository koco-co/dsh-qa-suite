/**
 * 自建演示靶场（M0 骨架）。
 *
 * 目标：给插件一条可重复、零外部依赖的被测链路（ADR-0007）。M0 只提供
 * 最小 HTTP 骨架与健康检查；M1 起继续补订单/购物车等接口与极简 Web 页面；
 * M2 起提供 /openapi.json，供插件「接口」页导入演示。
 *
 * 启动：node examples/target/server.mjs
 * 端口：环境变量 PORT（默认 4173）
 */

import { createServer } from 'node:http'

const PORT = Number(process.env.PORT ?? 4173)

/** 内存数据；重启即重置，便于做数据断言。 */
const users = new Map([['demo', { username: 'demo', password: 'demo123', nickname: '演示用户' }]])
const tokens = new Map()
const orders = [
  { orderNo: 'MUSEN-20261202-001', status: 'PAID', total: 199.5 },
  { orderNo: 'MUSEN-20261202-002', status: 'SHIPPED', total: 88.8 },
]

const json = (res, status, body) => {
  const payload = JSON.stringify(body, null, 0)
  res.writeHead(status, { 'content-type': 'application/json; charset=utf-8' })
  res.end(payload)
}

const readBody = async (req) => {
  const chunks = []
  for await (const chunk of req) chunks.push(chunk)
  if (chunks.length === 0) return {}
  try {
    return JSON.parse(Buffer.concat(chunks).toString('utf8'))
  } catch {
    return null
  }
}

const authorized = (req) => {
  const header = req.headers.authorization ?? ''
  const token = header.startsWith('Bearer ') ? header.slice(7) : ''
  return tokens.has(token) ? tokens.get(token) : null
}

const page = `<!doctype html>
<html lang="zh-CN"><head><meta charset="utf-8" /><title>MuSen 演示靶场</title>
<style>body{font-family:system-ui,sans-serif;max-width:640px;margin:64px auto;padding:0 20px;line-height:1.7}</style>
</head><body>
<h1>MuSen 演示靶场</h1>
<p>用于验证插件端到端的极简被测系统。账号：<code>demo / demo123</code>。</p>
<ul>
  <li><a href="/health">/health</a></li>
  <li><a href="/openapi.json">/openapi.json</a>（OpenAPI 3，可导入插件）</li>
  <li>POST /api/auth/login</li>
  <li>GET /api/user/profile</li>
  <li>GET /api/orders</li>
</ul>
</body></html>`

const openapi = {
  openapi: '3.0.0',
  info: { title: 'MuSen 演示靶场', version: '0.2.0' },
  servers: [{ url: `http://127.0.0.1:${PORT}` }],
  paths: {
    '/health': { get: { summary: '健康检查', tags: ['系统'] } },
    '/api/auth/login': { post: { summary: '登录并获取令牌', tags: ['认证'] } },
    '/api/user/profile': { get: { summary: '当前用户信息', tags: ['用户'] } },
    '/api/orders': { get: { summary: '订单列表', tags: ['订单'] } },
  },
}

const server = createServer(async (req, res) => {
  const url = new URL(req.url ?? '/', `http://${req.headers.host ?? 'localhost'}`)
  const route = `${req.method} ${url.pathname}`

  try {
    if (route === 'GET /health') return json(res, 200, { ok: true, service: 'target', uptime: process.uptime() })

    if (route === 'GET /openapi.json') return json(res, 200, openapi)

    if (route === 'GET /') {
      res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' })
      return res.end(page)
    }

    if (route === 'POST /api/auth/login') {
      const body = await readBody(req)
      if (body === null) return json(res, 400, { code: 'BAD_JSON', message: '请求体不是合法 JSON' })
      const user = users.get(body.username)
      if (!user || user.password !== body.password) {
        return json(res, 401, { code: 'BAD_CREDENTIALS', message: '用户名或密码错误' })
      }
      const token = `demo-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`
      tokens.set(token, user.username)
      return json(res, 200, { token, username: user.username })
    }

    if (route === 'GET /api/user/profile') {
      const username = authorized(req)
      if (!username) return json(res, 401, { code: 'UNAUTHORIZED', message: '缺少或无效的令牌' })
      const user = users.get(username)
      return json(res, 200, { username, nickname: user.nickname, level: 'demo' })
    }

    if (route === 'GET /api/orders') {
      if (!authorized(req)) return json(res, 401, { code: 'UNAUTHORIZED', message: '缺少或无效的令牌' })
      return json(res, 200, { total: orders.length, items: orders })
    }

    return json(res, 404, { code: 'NOT_FOUND', message: `无此路由：${route}` })
  } catch (error) {
    return json(res, 500, { code: 'INTERNAL', message: error instanceof Error ? error.message : String(error) })
  }
})

server.listen(PORT, '127.0.0.1', () => {
  console.log(`target listening on http://127.0.0.1:${PORT}`)
})
