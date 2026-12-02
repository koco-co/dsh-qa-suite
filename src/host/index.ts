/**
 * qa-suite host 入口（M1）。
 *
 * 职责：
 * - 打开 qa_suite 存储域（storageDomain，JSON per-record）；
 * - 向 Web GUI 暴露本机 API（/qa/api/*，仅 loopback + 本机令牌）；
 * - 提供项目/知识库/测试点/用例的最小 CRUD 与统计。
 *
 * 约束：不引入原生模块；不依赖 DSH 内部包（linked 安装无法解析）；
 * AI 生成能力（qa.* 工具）在 M1 后续步骤接入。
 */

import { randomBytes } from 'node:crypto'
import type { IncomingMessage, ServerResponse } from 'node:http'
import {
  docCreate,
  docPatch,
  formatId,
  nextCounter,
  projectCreate,
  testCaseCreate,
  testCasePatch,
  testPointCreate,
  testPointPatch,
  type Doc,
  type Overview,
  type Project,
  type TestCase,
  type TestPoint,
} from '../shared/entities.js'
import { domainSpec } from './domain.js'
import { QA_TOOL_NAMES, registerQaTools } from './tools.js'

export const name = 'qa-suite'
export const inject = ['webServer', 'storageDomain', 'tools', 'agentPresets']

interface KvTable<T> {
  get(key: string): Promise<T | undefined>
  entries(): AsyncIterable<[string, T]> | Iterable<[string, T]>
  put(key: string, value: T): Promise<void>
  size: number
}

interface Domain {
  table<T>(name: string): KvTable<T>
  close?(): Promise<void>
}

type DomainFacility = {
  open(spec: unknown): Promise<Domain>
}

const nowIso = () => new Date().toISOString()

const DEFAULT_PROJECT_ID = 'PROJ-001'

async function collect<T>(table: KvTable<T>): Promise<T[]> {
  const out: T[] = []
  for await (const [, value] of table.entries()) out.push(value)
  return out
}

async function ensureDefaultProject(domain: Domain): Promise<void> {
  const projects = domain.table<Project>('projects')
  const existing = await projects.get(DEFAULT_PROJECT_ID)
  if (existing) return
  const at = nowIso()
  await projects.put(DEFAULT_PROJECT_ID, {
    id: DEFAULT_PROJECT_ID,
    key: 'DEMO',
    name: '演示项目',
    counters: { doc: 0, tp: 0, case: 0 },
    createdAt: at,
    updatedAt: at,
    createdBy: 'human',
  })
}

async function nextEntityId(
  domain: Domain,
  projectId: string,
  kind: 'doc' | 'tp' | 'case',
): Promise<string> {
  const projects = domain.table<Project>('projects')
  const project = await projects.get(projectId)
  if (!project) throw new HttpError(404, `项目不存在：${projectId}`)
  const value = nextCounter(project.counters[kind])
  const updated: Project = {
    ...project,
    counters: { ...project.counters, [kind]: value },
    updatedAt: nowIso(),
  }
  await projects.put(project.id, updated)
  const prefix = kind === 'doc' ? 'DOC' : kind === 'tp' ? 'TP' : 'CASE'
  return formatId(prefix, value)
}

class HttpError extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message)
  }
}

const send = (res: ServerResponse, status: number, payload: unknown): void => {
  res.writeHead(status, {
    'content-type': 'application/json; charset=utf-8',
    'cache-control': 'no-store',
  })
  res.end(JSON.stringify(payload))
}

const readJson = async (req: IncomingMessage): Promise<unknown> => {
  const chunks: Buffer[] = []
  let total = 0
  for await (const chunk of req) {
    total += (chunk as Buffer).length
    if (total > 1_000_000) throw new HttpError(413, '请求体超过 1MB 上限')
    chunks.push(chunk as Buffer)
  }
  if (chunks.length === 0) return {}
  try {
    return JSON.parse(Buffer.concat(chunks).toString('utf8'))
  } catch {
    throw new HttpError(400, '请求体不是合法 JSON')
  }
}

const isLoopback = (req: IncomingMessage): boolean => {
  const address = req.socket.remoteAddress ?? ''
  return address === '127.0.0.1' || address === '::1' || address === '::ffff:127.0.0.1'
}

interface PresetDefinition {
  id: string
  name?: string
  description?: string
  order?: number
  plugins: Array<{ id?: string; name: string; config?: Record<string, unknown> }>
}

interface PresetFacility {
  register(definition: PresetDefinition): Promise<() => Promise<void>>
}

interface ToolFacility {
  register(definition: unknown, options?: unknown): () => void
}

export function apply(ctx: {
  webServer: { register(route: unknown): () => void; getOrigin?(): string }
  storageDomain: DomainFacility
  tools?: ToolFacility
  agentPresets?: PresetFacility
  effect(fn: () => void | (() => void)): void
}): void {
  const token = randomBytes(24).toString('hex')
  let domain: Domain | null = null
  let openError: Error | null = null
  let presetDispose: (() => Promise<void>) | null = null
  let disposeTools: (() => void) | null = null

  const origin = (): string | null => {
    try {
      const value = ctx.webServer.getOrigin?.()
      return typeof value === 'string' && value.length > 0 ? value.replace(/\/+$/, '') : null
    } catch {
      return null
    }
  }

  const presetState: { state: 'pending' | 'ok' | 'error' | 'skipped'; error: string | null } = {
    state: 'pending',
    error: null,
  }
  const toolNames: string[] = []
  let toolError: string | null = null

  if (ctx.tools) {
    try {
      disposeTools = registerQaTools(ctx.tools, { token, getOrigin: origin })
      toolNames.push(...QA_TOOL_NAMES)
    } catch (error) {
      toolError = error instanceof Error ? error.message : String(error)
    }
  }

  const ready = (async () => {
    try {
      domain = await ctx.storageDomain.open(domainSpec)
      await ensureDefaultProject(domain)
    } catch (error) {
      openError = error instanceof Error ? error : new Error(String(error))
    }

    if (!ctx.agentPresets) {
      presetState.state = 'skipped'
      return
    }
    try {
      presetDispose = await ctx.agentPresets.register({
        id: 'qa-test-mode',
        name: 'QA 测试模式',
        description: '面向 QA 的测试模式：读取需求文档，用 qa.* 工具生成测试点与用例草稿，确认动作留给人工。',
        order: 40,
        plugins: [{ id: 'qa-preset-agent', name: 'dsh-qa-suite/preset-agent' }],
      })
      presetState.state = 'ok'
    } catch (error) {
      presetState.state = 'error'
      presetState.error = error instanceof Error ? error.message : String(error)
    }
  })()

  ctx.effect(() => () => {
    disposeTools?.()
    void presetDispose?.()
    void domain?.close?.()
  })

  const handle = async (req: IncomingMessage, res: ServerResponse): Promise<void> => {
    const url = new URL(req.url ?? '/', 'http://127.0.0.1')
    const path = url.pathname.replace(/\/+$/, '') || '/'
    const method = req.method ?? 'GET'

    if (path === '/qa/api/health') {
      if (!isLoopback(req)) throw new HttpError(403, '仅允许本机访问')
      const storage = !domain
        ? { state: openError ? 'error' : 'opening', error: openError?.message ?? null, tables: {} }
        : {
            state: 'open' as const,
            domain: domainSpec.name,
            version: domainSpec.version,
            tables: {
              projects: domain.table<Project>('projects').size,
              docs: domain.table<Doc>('docs').size,
              testpoints: domain.table<TestPoint>('testpoints').size,
              cases: domain.table<TestCase>('cases').size,
              smoke: domain.table<unknown>('smoke').size,
            },
          }
      send(res, 200, {
        ok: true,
        name,
        version: '0.1.0-m1',
        auth: 'loopback',
        storage,
        tools: { count: toolNames.length, names: toolNames, error: toolError },
        preset: presetState,
      })
      return
    }

    if (path === '/qa/api/bootstrap') {
      if (!isLoopback(req)) throw new HttpError(403, '仅允许本机访问')
      send(res, 200, { ok: true, token })
      return
    }

    if (!isLoopback(req)) throw new HttpError(403, '仅允许本机访问')
    if (req.headers['x-qa-token'] !== token) throw new HttpError(401, '缺少或无效的本机令牌')
    await ready
    if (!domain) throw new HttpError(503, `存储域不可用：${openError?.message ?? '未知错误'}`)

    const projects = domain.table<Project>('projects')
    const docs = domain.table<Doc>('docs')
    const testpoints = domain.table<TestPoint>('testpoints')
    const cases = domain.table<TestCase>('cases')
    const smoke = domain.table<{ id: string; at: string; note: string }>('smoke')

    const idMatch = (base: string): string | null => {
      if (!path.startsWith(`${base}/`)) return null
      const rest = path.slice(base.length + 1)
      return rest.length > 0 && !rest.includes('/') ? decodeURIComponent(rest) : null
    }

    if (method === 'GET' && path === '/qa/api') {
      send(res, 200, {
        ok: true,
        routes: [
          'GET /qa/api/health',
          'GET /qa/api/bootstrap',
          'GET /qa/api/overview',
          'GET|POST /qa/api/projects',
          'GET|POST /qa/api/docs',
          'GET|PATCH /qa/api/docs/:id',
          'GET|POST /qa/api/testpoints',
          'PATCH /qa/api/testpoints/:id',
          'GET|POST /qa/api/cases',
          'PATCH /qa/api/cases/:id',
          'POST /qa/api/smoke',
        ],
      })
      return
    }

    if (method === 'GET' && path === '/qa/api/overview') {
      const allDocs = (await collect(docs)).sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
      const allProjects = await collect(projects)
      const project = allProjects.find((p) => p.id === DEFAULT_PROJECT_ID) ?? null
      const overview: Overview = {
        project,
        counts: {
          projects: allProjects.length,
          docs: allDocs.length,
          testpoints: (await collect(testpoints)).length,
          cases: (await collect(cases)).length,
        },
        recentDocs: allDocs.slice(0, 3),
      }
      send(res, 200, { ok: true, ...overview })
      return
    }

    if (method === 'GET' && path === '/qa/api/projects') {
      send(res, 200, { ok: true, items: await collect(projects) })
      return
    }

    if (method === 'POST' && path === '/qa/api/projects') {
      const input = projectCreate.safeParse(await readJson(req))
      if (!input.success) throw new HttpError(422, input.error.issues[0]?.message ?? '参数不合法')
      const all = await collect(projects)
      const at = nowIso()
      const id = formatId('PROJ', all.length + 1)
      const project: Project = {
        id,
        key: input.data.key,
        name: input.data.name,
        counters: { doc: 0, tp: 0, case: 0 },
        createdAt: at,
        updatedAt: at,
        createdBy: 'human',
      }
      await projects.put(id, project)
      send(res, 201, { ok: true, item: project })
      return
    }

    if (method === 'GET' && path === '/qa/api/docs') {
      send(res, 200, { ok: true, items: (await collect(docs)).sort((a, b) => b.updatedAt.localeCompare(a.updatedAt)) })
      return
    }

    if (method === 'POST' && path === '/qa/api/docs') {
      const input = docCreate.safeParse(await readJson(req))
      if (!input.success) throw new HttpError(422, input.error.issues[0]?.message ?? '参数不合法')
      const at = nowIso()
      const id = await nextEntityId(domain, DEFAULT_PROJECT_ID, 'doc')
      const doc: Doc = {
        id,
        projectId: DEFAULT_PROJECT_ID,
        title: input.data.title,
        content: input.data.content ?? '',
        format: input.data.format ?? 'md',
        source: input.data.source ?? 'paste',
        status: 'draft',
        createdAt: at,
        updatedAt: at,
        createdBy: 'human',
      }
      await docs.put(id, doc)
      send(res, 201, { ok: true, item: doc })
      return
    }

    if (method === 'GET' && idMatch('/qa/api/docs')) {
      const id = idMatch('/qa/api/docs') as string
      const item = await docs.get(id)
      if (!item) throw new HttpError(404, `文档不存在：${id}`)
      send(res, 200, { ok: true, item })
      return
    }

    if (method === 'PATCH' && idMatch('/qa/api/docs')) {
      const id = idMatch('/qa/api/docs') as string
      const existing = await docs.get(id)
      if (!existing) throw new HttpError(404, `文档不存在：${id}`)
      const input = docPatch.safeParse(await readJson(req))
      if (!input.success) throw new HttpError(422, input.error.issues[0]?.message ?? '参数不合法')
      const item: Doc = { ...existing, ...input.data, updatedAt: nowIso() }
      await docs.put(id, item)
      send(res, 200, { ok: true, item })
      return
    }

    if (method === 'GET' && path === '/qa/api/testpoints') {
      send(res, 200, { ok: true, items: (await collect(testpoints)).sort((a, b) => b.updatedAt.localeCompare(a.updatedAt)) })
      return
    }

    if (method === 'POST' && path === '/qa/api/testpoints') {
      const input = testPointCreate.safeParse(await readJson(req))
      if (!input.success) throw new HttpError(422, input.error.issues[0]?.message ?? '参数不合法')
      const at = nowIso()
      const id = await nextEntityId(domain, DEFAULT_PROJECT_ID, 'tp')
      const tp: TestPoint = {
        id,
        projectId: DEFAULT_PROJECT_ID,
        docId: input.data.docId ?? null,
        title: input.data.title,
        category: input.data.category ?? 'functional',
        priority: input.data.priority ?? 'P2',
        description: input.data.description ?? '',
        status: 'draft',
        createdAt: at,
        updatedAt: at,
        createdBy: 'human',
      }
      await testpoints.put(id, tp)
      send(res, 201, { ok: true, item: tp })
      return
    }

    if (method === 'PATCH' && idMatch('/qa/api/testpoints')) {
      const id = idMatch('/qa/api/testpoints') as string
      const existing = await testpoints.get(id)
      if (!existing) throw new HttpError(404, `测试点不存在：${id}`)
      const input = testPointPatch.safeParse(await readJson(req))
      if (!input.success) throw new HttpError(422, input.error.issues[0]?.message ?? '参数不合法')
      const item: TestPoint = { ...existing, ...input.data, updatedAt: nowIso() }
      await testpoints.put(id, item)
      send(res, 200, { ok: true, item })
      return
    }

    if (method === 'GET' && path === '/qa/api/cases') {
      send(res, 200, { ok: true, items: (await collect(cases)).sort((a, b) => b.updatedAt.localeCompare(a.updatedAt)) })
      return
    }

    if (method === 'POST' && path === '/qa/api/cases') {
      const input = testCaseCreate.safeParse(await readJson(req))
      if (!input.success) throw new HttpError(422, input.error.issues[0]?.message ?? '参数不合法')
      const at = nowIso()
      const id = await nextEntityId(domain, DEFAULT_PROJECT_ID, 'case')
      const item: TestCase = {
        id,
        projectId: DEFAULT_PROJECT_ID,
        testPointId: input.data.testPointId ?? null,
        title: input.data.title,
        kind: input.data.kind ?? 'manual',
        priority: input.data.priority ?? 'P2',
        steps: input.data.steps ?? [],
        status: 'draft',
        createdAt: at,
        updatedAt: at,
        createdBy: 'human',
      }
      await cases.put(id, item)
      send(res, 201, { ok: true, item })
      return
    }

    if (method === 'PATCH' && idMatch('/qa/api/cases')) {
      const id = idMatch('/qa/api/cases') as string
      const existing = await cases.get(id)
      if (!existing) throw new HttpError(404, `用例不存在：${id}`)
      const input = testCasePatch.safeParse(await readJson(req))
      if (!input.success) throw new HttpError(422, input.error.issues[0]?.message ?? '参数不合法')
      const item: TestCase = { ...existing, ...input.data, updatedAt: nowIso() }
      await cases.put(id, item)
      send(res, 200, { ok: true, item })
      return
    }

    if (method === 'POST' && path === '/qa/api/smoke') {
      const body = (await readJson(req)) as { note?: unknown }
      const id = `SMOKE-${Date.now()}`
      await smoke.put(id, {
        id,
        at: nowIso(),
        note: typeof body.note === 'string' ? body.note.slice(0, 200) : 'm1 smoke',
      })
      send(res, 200, { ok: true, total: smoke.size })
      return
    }

    throw new HttpError(404, `无此路由：${method} ${path}`)
  }

  const dispose = ctx.webServer.register({
    kind: 'prefix',
    path: '/qa/api',
    handler: async (req: IncomingMessage, res: ServerResponse) => {
      try {
        await ready
        await handle(req, res)
      } catch (error) {
        const status = error instanceof HttpError ? error.status : 500
        send(res, status, {
          ok: false,
          error: error instanceof Error ? error.message : String(error),
        })
      }
    },
  })
  ctx.effect(() => dispose)
}
