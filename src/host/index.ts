/**
 * qa-suite host 入口（M2）。
 *
 * 职责：
 * - 打开 qa_suite 存储域（storageDomain，JSON per-record）；
 * - 向 Web GUI 暴露本机 API（/qa/api/*，仅 loopback + 本机令牌）；
 * - M1：项目/知识库/测试点/用例 CRUD；M2：接口、环境、调试执行与运行记录；
 * - M4：功能测试模块、工作台设置、接口依赖图谱（字段名推断，只读）。
 *
 * 约束：不引入原生模块；不依赖 DSH 内部包；执行器只在 host 内跑 fetch。
 */

import { randomBytes } from 'node:crypto'
import type { IncomingMessage, ServerResponse } from 'node:http'
import {
  businessRuleCreate,
  businessRulePatch,
  docCreate,
  docPatch,
  environmentCreate,
  environmentPatch,
  executeRequest,
  formatId,
  functionModuleCreate,
  functionModulePatch,
  interfaceCreate,
  interfaceImport,
  interfacePatch,
  nextCounter,
  projectCreate,
  scenarioCreate,
  scenarioExecuteRequest,
  scenarioPatch,
  LOCKED_MODULES,
  workspaceSettingsPatch,
  workspaceSettingsSchema,
  WORKSPACE_SETTINGS_KEY,
  testCaseCreate,
  testCasePatch,
  testPointCreate,
  testPointPatch,
  type BusinessRule,
  type Doc,
  type Environment,
  type FunctionModule,
  type Interface,
  type Overview,
  type Project,
  type Run,
  type Scenario,
  type ScenarioStep,
  type ScenarioStepInput,
  type TestCase,
  type TestPoint,
  type WorkspaceSettings,
} from '../shared/entities.js'
import { domainSpec } from './domain.js'
import { executeApi } from './executor.js'
import { buildDependencyGraph } from './dependency.js'
import { MissingVariablesError, joinUrl, substituteVars } from './http-util.js'
import { parseOpenApi } from './openapi.js'
import { executeScenario } from './scenario.js'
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

type CounterKind = 'doc' | 'tp' | 'case' | 'mod' | 'br' | 'api' | 'env' | 'scenario' | 'run'

const PREFIX: Record<CounterKind, 'DOC' | 'TP' | 'CASE' | 'MOD' | 'BR' | 'API' | 'ENV' | 'SCN' | 'RUN'> = {
  doc: 'DOC',
  tp: 'TP',
  case: 'CASE',
  mod: 'MOD',
  br: 'BR',
  api: 'API',
  env: 'ENV',
  scenario: 'SCN',
  run: 'RUN',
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
    counters: { doc: 0, tp: 0, case: 0, mod: 0, br: 0, api: 0, env: 0, scenario: 0, run: 0 },
    createdAt: at,
    updatedAt: at,
    createdBy: 'human',
  })
}

async function nextEntityId(domain: Domain, projectId: string, kind: CounterKind): Promise<string> {
  const projects = domain.table<Project>('projects')
  const project = await projects.get(projectId)
  if (!project) throw new HttpError(404, `项目不存在：${projectId}`)
  const value = nextCounter(project.counters[kind] ?? 0)
  const updated: Project = {
    ...project,
    counters: { ...project.counters, [kind]: value },
    updatedAt: nowIso(),
  }
  await projects.put(project.id, updated)
  return formatId(PREFIX[kind], value)
}

const DEFAULT_WORKSPACE_MODULES: Record<string, boolean> = {
  functional: true,
  api: true,
  web: false,
  app: false,
  perf: false,
  db: false,
  defect: false,
}

type SettingsRow = { key: string; value: unknown }

async function getWorkspaceSettings(domain: Domain): Promise<WorkspaceSettings> {
  const row = await domain.table<SettingsRow>('settings').get(WORKSPACE_SETTINGS_KEY)
  const parsed = workspaceSettingsSchema.safeParse(row?.value ?? {})
  const base: WorkspaceSettings = parsed.success ? parsed.data : { modules: {}, submenus: {} }
  const modules: Record<string, boolean> = { ...DEFAULT_WORKSPACE_MODULES, ...base.modules }
  for (const locked of LOCKED_MODULES) modules[locked] = true
  return { modules, submenus: base.submenus }
}

async function saveWorkspaceSettings(domain: Domain, settings: WorkspaceSettings): Promise<void> {
  await domain.table<SettingsRow>('settings').put(WORKSPACE_SETTINGS_KEY, {
    key: WORKSPACE_SETTINGS_KEY,
    value: settings,
  })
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

const readJson = async (req: IncomingMessage, limit = 1_000_000): Promise<unknown> => {
  const chunks: Buffer[] = []
  let total = 0
  for await (const chunk of req) {
    total += (chunk as Buffer).length
    if (total > limit) throw new HttpError(413, `请求体超过 ${Math.round(limit / 1000)}KB 上限`)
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

/** 用变量表替换 {{name}}；有未定义变量时报 422（与节点流共用 http-util 语义）。 */
const substitute = (template: string, variables: Record<string, string>): string => {
  try {
    return substituteVars(template, variables)
  } catch (err) {
    if (err instanceof MissingVariablesError) throw new HttpError(422, err.message)
    throw err
  }
}

/**
 * 把节点流输入步骤规范化为实体步骤：分配 nodeId N1..、补默认名、校验接口存在。
 * 与执行器约定一致：request 必须有 interfaceId，wait 只看 waitMs。
 */
async function normalizeScenarioSteps(
  inputs: ScenarioStepInput[],
  getInterface: (id: string) => Promise<Interface | null>,
): Promise<ScenarioStep[]> {
  const steps: ScenarioStep[] = []
  for (let index = 0; index < inputs.length; index += 1) {
    const input = inputs[index]
    const interfaceId = input.interfaceId ?? null
    if (interfaceId) {
      const iface = await getInterface(interfaceId)
      if (!iface) throw new HttpError(422, `接口不存在：${interfaceId}`)
    }
    if (input.kind === 'request' && !interfaceId) {
      throw new HttpError(422, `第 ${index + 1} 步 request 缺少 interfaceId`)
    }
    const name =
      input.name?.trim() ||
      (input.kind === 'wait' ? `等待 ${input.waitMs ?? 0}ms` : `步骤 ${index + 1}`)
    steps.push({
      nodeId: `N${index + 1}`,
      name,
      kind: input.kind,
      interfaceId,
      waitMs: input.kind === 'wait' ? (input.waitMs ?? 0) : 0,
      assertions: input.assertions ?? [],
      extracts: input.extracts ?? [],
    })
  }
  return steps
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
        id: 'test-mode',
        name: '测试模式',
        description: '软件测试工程师视角：需求理解、测试设计、接口与 UI 自动化、缺陷与质量报告。',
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
              functionModules: domain.table<FunctionModule>('functionmodules').size,
              businessRules: domain.table<BusinessRule>('businessrules').size,
              interfaces: domain.table<Interface>('interfaces').size,
              environments: domain.table<Environment>('environments').size,
              scenarios: domain.table<Scenario>('scenarios').size,
              runs: domain.table<Run>('runs').size,
              smoke: domain.table<unknown>('smoke').size,
            },
          }
      send(res, 200, {
        ok: true,
        name,
        version: '0.5.0-m4',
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
    const functionModules = domain.table<FunctionModule>('functionmodules')
    const businessRules = domain.table<BusinessRule>('businessrules')
    const interfaces = domain.table<Interface>('interfaces')
    const environments = domain.table<Environment>('environments')
    const scenarios = domain.table<Scenario>('scenarios')
    const runs = domain.table<Run>('runs')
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
          'GET|POST /qa/api/function-modules',
          'PATCH /qa/api/function-modules/:id',
          'GET|POST /qa/api/business-rules',
          'PATCH /qa/api/business-rules/:id',
          'GET|PATCH /qa/api/settings',
          'GET|POST /qa/api/interfaces',
          'POST /qa/api/interfaces/import',
          'GET|PATCH /qa/api/interfaces/:id',
          'GET /qa/api/dependencies',
          'GET|POST /qa/api/environments',
          'PATCH /qa/api/environments/:id',
          'POST /qa/api/execute',
          'GET|POST /qa/api/scenarios',
          'GET|PATCH /qa/api/scenarios/:id',
          'POST /qa/api/scenarios/:id/execute',
          'GET /qa/api/runs',
          'GET /qa/api/runs/:id',
          'POST /qa/api/smoke',
        ],
      })
      return
    }

    if (method === 'GET' && path === '/qa/api/overview') {
      const allDocs = (await collect(docs)).sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
      const allProjects = await collect(projects)
      const project = allProjects.find((p) => p.id === DEFAULT_PROJECT_ID) ?? null
      const allRuns = (await collect(runs)).sort((a, b) => b.startedAt.localeCompare(a.startedAt))
      const overview: Overview = {
        project,
        counts: {
          projects: allProjects.length,
          docs: allDocs.length,
          testpoints: (await collect(testpoints)).length,
          cases: (await collect(cases)).length,
          functionModules: (await collect(functionModules)).length,
          businessRules: (await collect(businessRules)).length,
          interfaces: (await collect(interfaces)).length,
          environments: (await collect(environments)).length,
          scenarios: (await collect(scenarios)).length,
          runs: allRuns.length,
        },
        recentDocs: allDocs.slice(0, 3),
      }
      send(res, 200, { ok: true, ...overview, recentRuns: allRuns.slice(0, 3) })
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
        counters: { doc: 0, tp: 0, case: 0, mod: 0, br: 0, api: 0, env: 0, scenario: 0, run: 0 },
        createdAt: at,
        updatedAt: at,
        createdBy: 'human',
      }
      await projects.put(id, project)
      send(res, 201, { ok: true, item: project })
      return
    }

    if (method === 'GET' && path === '/qa/api/settings') {
      const settings = await getWorkspaceSettings(domain)
      send(res, 200, { ok: true, settings })
      return
    }

    if (method === 'PATCH' && path === '/qa/api/settings') {
      const input = workspaceSettingsPatch.safeParse(await readJson(req))
      if (!input.success) throw new HttpError(422, input.error.issues[0]?.message ?? '参数不合法')
      const current = await getWorkspaceSettings(domain)
      const modules: Record<string, boolean> = { ...current.modules, ...(input.data.modules ?? {}) }
      for (const locked of LOCKED_MODULES) modules[locked] = true
      const settings: WorkspaceSettings = {
        modules,
        submenus: { ...current.submenus, ...(input.data.submenus ?? {}) },
      }
      await saveWorkspaceSettings(domain, settings)
      send(res, 200, { ok: true, settings })
      return
    }

    if (method === 'GET' && path === '/qa/api/function-modules') {
      const allRules = await collect(businessRules)
      const allCases = await collect(cases)
      const items = (await collect(functionModules))
        .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
        .map((module) => ({
          ...module,
          ruleCount: allRules.filter((rule) => rule.moduleId === module.id).length,
          caseCount: allCases.filter((item) => item.moduleId === module.id).length,
        }))
      send(res, 200, { ok: true, items })
      return
    }

    if (method === 'POST' && path === '/qa/api/function-modules') {
      const input = functionModuleCreate.safeParse(await readJson(req))
      if (!input.success) throw new HttpError(422, input.error.issues[0]?.message ?? '参数不合法')
      const at = nowIso()
      const id = await nextEntityId(domain, DEFAULT_PROJECT_ID, 'mod')
      const item: FunctionModule = {
        id,
        projectId: DEFAULT_PROJECT_ID,
        name: input.data.name,
        description: input.data.description ?? '',
        status: 'draft',
        createdAt: at,
        updatedAt: at,
        createdBy: 'human',
      }
      await functionModules.put(id, item)
      send(res, 201, { ok: true, item })
      return
    }

    if (method === 'PATCH' && idMatch('/qa/api/function-modules')) {
      const id = idMatch('/qa/api/function-modules') as string
      const existing = await functionModules.get(id)
      if (!existing) throw new HttpError(404, `功能模块不存在：${id}`)
      const input = functionModulePatch.safeParse(await readJson(req))
      if (!input.success) throw new HttpError(422, input.error.issues[0]?.message ?? '参数不合法')
      const item: FunctionModule = { ...existing, ...input.data, updatedAt: nowIso() }
      await functionModules.put(id, item)
      send(res, 200, { ok: true, item })
      return
    }

    if (method === 'GET' && path === '/qa/api/business-rules') {
      const moduleId = url.searchParams.get('moduleId')
      const items = (await collect(businessRules))
        .filter((rule) => !moduleId || rule.moduleId === moduleId)
        .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
      send(res, 200, { ok: true, items })
      return
    }

    if (method === 'POST' && path === '/qa/api/business-rules') {
      const input = businessRuleCreate.safeParse(await readJson(req))
      if (!input.success) throw new HttpError(422, input.error.issues[0]?.message ?? '参数不合法')
      const at = nowIso()
      const id = await nextEntityId(domain, DEFAULT_PROJECT_ID, 'br')
      const item: BusinessRule = {
        id,
        projectId: DEFAULT_PROJECT_ID,
        moduleId: input.data.moduleId ?? null,
        title: input.data.title,
        content: input.data.content ?? '',
        status: input.data.status ?? 'draft',
        createdAt: at,
        updatedAt: at,
        createdBy: 'human',
      }
      await businessRules.put(id, item)
      send(res, 201, { ok: true, item })
      return
    }

    if (method === 'PATCH' && idMatch('/qa/api/business-rules')) {
      const id = idMatch('/qa/api/business-rules') as string
      const existing = await businessRules.get(id)
      if (!existing) throw new HttpError(404, `业务规则不存在：${id}`)
      const input = businessRulePatch.safeParse(await readJson(req))
      if (!input.success) throw new HttpError(422, input.error.issues[0]?.message ?? '参数不合法')
      const item: BusinessRule = { ...existing, ...input.data, updatedAt: nowIso() }
      await businessRules.put(id, item)
      send(res, 200, { ok: true, item })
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
        moduleId: input.data.moduleId ?? null,
        title: input.data.title,
        kind: input.data.kind ?? 'manual',
        priority: input.data.priority ?? 'P2',
        steps: input.data.steps ?? [],
        status: 'draft',
        review: 'pending',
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

    /* ---------- M2：接口 ---------- */

    if (method === 'GET' && path === '/qa/api/interfaces') {
      const moduleFilter = url.searchParams.get('module')
      const statusFilter = url.searchParams.get('status')
      const items = (await collect(interfaces))
        .filter((item) => (!moduleFilter || item.module === moduleFilter) && (!statusFilter || item.status === statusFilter))
        .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
      send(res, 200, { ok: true, items })
      return
    }

    if (method === 'POST' && path === '/qa/api/interfaces/import') {
      const input = interfaceImport.safeParse(await readJson(req, 2_000_000))
      if (!input.success) throw new HttpError(422, input.error.issues[0]?.message ?? '参数不合法')
      let parsed: ReturnType<typeof parseOpenApi>
      try {
        parsed = parseOpenApi(input.data.content)
      } catch (error) {
        throw new HttpError(422, error instanceof Error ? error.message : String(error))
      }
      const existing = await collect(interfaces)
      const existingByKey = new Map<string, Interface>(existing.map((item) => [`${item.method} ${item.path}`, item]))
      const seen = new Set(existingByKey.keys())
      const created: Interface[] = []
      let enriched = 0
      for (const item of parsed.interfaces) {
        const key = `${item.method} ${item.path}`
        const duplicate = existingByKey.get(key)
        if (duplicate) {
          // 已存在的接口：补全依赖图谱字段（只在原值为空时写入，避免覆盖人工维护）。
          if (
            (duplicate.params.length === 0 && item.params.length > 0) ||
            (duplicate.responseFields.length === 0 && item.responseFields.length > 0)
          ) {
            const next: Interface = {
              ...duplicate,
              params: duplicate.params.length === 0 ? item.params : duplicate.params,
              responseFields: duplicate.responseFields.length === 0 ? item.responseFields : duplicate.responseFields,
              updatedAt: nowIso(),
            }
            await interfaces.put(next.id, next)
            enriched += 1
          }
          continue
        }
        if (seen.has(key)) continue
        seen.add(key)
        const at = nowIso()
        const id = await nextEntityId(domain, DEFAULT_PROJECT_ID, 'api')
        const api: Interface = {
          id,
          projectId: DEFAULT_PROJECT_ID,
          name: item.name,
          method: item.method,
          path: item.path,
          module: item.module,
          summary: item.summary,
          headers: {},
          assertions: [],
          extracts: [],
          params: item.params,
          responseFields: item.responseFields,
          source: 'openapi',
          status: 'draft',
          createdAt: at,
          updatedAt: at,
          createdBy: 'human',
        }
        await interfaces.put(id, api)
        created.push(api)
      }
      send(res, 200, {
        ok: true,
        title: parsed.title,
        version: parsed.version,
        imported: created.length,
        enriched,
        skippedExisting: parsed.interfaces.length - created.length,
        skipped: parsed.skipped,
        items: created,
      })
      return
    }

    if (method === 'POST' && path === '/qa/api/interfaces') {
      const input = interfaceCreate.safeParse(await readJson(req))
      if (!input.success) throw new HttpError(422, input.error.issues[0]?.message ?? '参数不合法')
      const at = nowIso()
      const id = await nextEntityId(domain, DEFAULT_PROJECT_ID, 'api')
      const item: Interface = {
        id,
        projectId: DEFAULT_PROJECT_ID,
        name: input.data.name,
        method: input.data.method,
        path: input.data.path,
        module: input.data.module ?? '默认',
        summary: input.data.summary ?? '',
        headers: input.data.headers ?? {},
        assertions: input.data.assertions ?? [],
        extracts: input.data.extracts ?? [],
        params: input.data.params ?? [],
        responseFields: input.data.responseFields ?? [],
        source: 'manual',
        status: 'draft',
        createdAt: at,
        updatedAt: at,
        createdBy: 'human',
      }
      await interfaces.put(id, item)
      send(res, 201, { ok: true, item })
      return
    }

    if (method === 'GET' && idMatch('/qa/api/interfaces')) {
      const id = idMatch('/qa/api/interfaces') as string
      const item = await interfaces.get(id)
      if (!item) throw new HttpError(404, `接口不存在：${id}`)
      send(res, 200, { ok: true, item })
      return
    }

    if (method === 'PATCH' && idMatch('/qa/api/interfaces')) {
      const id = idMatch('/qa/api/interfaces') as string
      const existing = await interfaces.get(id)
      if (!existing) throw new HttpError(404, `接口不存在：${id}`)
      const input = interfacePatch.safeParse(await readJson(req))
      if (!input.success) throw new HttpError(422, input.error.issues[0]?.message ?? '参数不合法')
      const item: Interface = { ...existing, ...input.data, updatedAt: nowIso() }
      await interfaces.put(id, item)
      send(res, 200, { ok: true, item })
      return
    }

    if (method === 'GET' && path === '/qa/api/dependencies') {
      const all = await collect(interfaces)
      const graph = buildDependencyGraph(all, nowIso())
      send(res, 200, { ok: true, ...graph })
      return
    }

    /* ---------- M2：环境 ---------- */

    if (method === 'GET' && path === '/qa/api/environments') {
      send(res, 200, { ok: true, items: (await collect(environments)).sort((a, b) => b.updatedAt.localeCompare(a.updatedAt)) })
      return
    }

    if (method === 'POST' && path === '/qa/api/environments') {
      const input = environmentCreate.safeParse(await readJson(req))
      if (!input.success) throw new HttpError(422, input.error.issues[0]?.message ?? '参数不合法')
      const at = nowIso()
      const id = await nextEntityId(domain, DEFAULT_PROJECT_ID, 'env')
      const item: Environment = {
        id,
        projectId: DEFAULT_PROJECT_ID,
        name: input.data.name,
        baseUrl: input.data.baseUrl,
        variables: input.data.variables ?? [],
        createdAt: at,
        updatedAt: at,
        createdBy: 'human',
      }
      await environments.put(id, item)
      send(res, 201, { ok: true, item })
      return
    }

    if (method === 'PATCH' && idMatch('/qa/api/environments')) {
      const id = idMatch('/qa/api/environments') as string
      const existing = await environments.get(id)
      if (!existing) throw new HttpError(404, `环境不存在：${id}`)
      const input = environmentPatch.safeParse(await readJson(req))
      if (!input.success) throw new HttpError(422, input.error.issues[0]?.message ?? '参数不合法')
      const item: Environment = { ...existing, ...input.data, updatedAt: nowIso() }
      await environments.put(id, item)
      send(res, 200, { ok: true, item })
      return
    }

    /* ---------- M3：用例编排（节点流） ---------- */

    if (method === 'GET' && path === '/qa/api/scenarios') {
      const limit = Math.min(Math.max(Number(url.searchParams.get('limit') ?? 50) || 50, 1), 100)
      const items = (await collect(scenarios))
        .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
        .slice(0, limit)
      send(res, 200, { ok: true, items })
      return
    }

    if (method === 'POST' && path === '/qa/api/scenarios') {
      const input = scenarioCreate.safeParse(await readJson(req))
      if (!input.success) throw new HttpError(422, input.error.issues[0]?.message ?? '参数不合法')
      const steps = await normalizeScenarioSteps(input.data.steps ?? [], (id) => interfaces.get(id).then((v) => v ?? null))
      const at = nowIso()
      const id = await nextEntityId(domain, DEFAULT_PROJECT_ID, 'scenario')
      const item: Scenario = {
        id,
        projectId: DEFAULT_PROJECT_ID,
        name: input.data.name,
        description: input.data.description ?? '',
        steps,
        status: 'draft',
        createdAt: at,
        updatedAt: at,
        createdBy: 'human',
      }
      await scenarios.put(id, item)
      send(res, 200, { ok: true, item })
      return
    }

    const scenarioMatch = /^\/qa\/api\/scenarios\/([^/]+)(\/execute)?$/.exec(path)
    if (method === 'GET' && scenarioMatch && !scenarioMatch[2]) {
      const id = decodeURIComponent(scenarioMatch[1])
      const item = await scenarios.get(id)
      if (!item) throw new HttpError(404, `节点流不存在：${id}`)
      send(res, 200, { ok: true, item })
      return
    }

    if (method === 'PATCH' && scenarioMatch && !scenarioMatch[2]) {
      const id = decodeURIComponent(scenarioMatch[1])
      const existing = await scenarios.get(id)
      if (!existing) throw new HttpError(404, `节点流不存在：${id}`)
      const input = scenarioPatch.safeParse(await readJson(req))
      if (!input.success) throw new HttpError(422, input.error.issues[0]?.message ?? '参数不合法')
      const steps =
        input.data.steps === undefined
          ? existing.steps
          : await normalizeScenarioSteps(input.data.steps, (key) => interfaces.get(key).then((v) => v ?? null))
      const item: Scenario = {
        ...existing,
        ...input.data,
        steps,
        updatedAt: nowIso(),
      }
      await scenarios.put(id, item)
      send(res, 200, { ok: true, item })
      return
    }

    if (method === 'POST' && scenarioMatch && scenarioMatch[2]) {
      const id = decodeURIComponent(scenarioMatch[1])
      const scenario = await scenarios.get(id)
      if (!scenario) throw new HttpError(404, `节点流不存在：${id}`)
      const input = scenarioExecuteRequest.safeParse(await readJson(req))
      if (!input.success) throw new HttpError(422, input.error.issues[0]?.message ?? '参数不合法')
      const env = await environments.get(input.data.environmentId)
      if (!env) throw new HttpError(404, `环境不存在：${input.data.environmentId}`)

      const startedAt = nowIso()
      const outcome = await executeScenario({
        scenario,
        environment: env,
        lookupInterface: (key) => interfaces.get(key).then((v) => v ?? null),
        variables: input.data.variables,
        timeoutMs: input.data.timeoutMs,
      })
      const finishedAt = nowIso()
      const runId = await nextEntityId(domain, DEFAULT_PROJECT_ID, 'run')
      const run: Run = {
        id: runId,
        projectId: DEFAULT_PROJECT_ID,
        kind: 'scenario',
        interfaceId: null,
        environmentId: env.id,
        request: { method: 'GET', url: `scenario://${scenario.id}`, headers: {}, body: null },
        response: null,
        assertions: [],
        extracted: outcome.extracted,
        steps: outcome.steps,
        status: outcome.status,
        error: outcome.error,
        startedAt,
        finishedAt,
        createdAt: startedAt,
        updatedAt: finishedAt,
        createdBy: 'human',
      }
      await runs.put(runId, run)
      send(res, 200, { ok: true, run, result: outcome })
      return
    }

    /* ---------- M2：调试执行与运行记录 ---------- */

    if (method === 'POST' && path === '/qa/api/execute') {
      const input = executeRequest.safeParse(await readJson(req))
      if (!input.success) throw new HttpError(422, input.error.issues[0]?.message ?? '参数不合法')
      const data = input.data

      const iface = data.interfaceId ? await interfaces.get(data.interfaceId) : null
      if (data.interfaceId && !iface) throw new HttpError(404, `接口不存在：${data.interfaceId}`)
      const env = data.environmentId ? await environments.get(data.environmentId) : null
      if (data.environmentId && !env) throw new HttpError(404, `环境不存在：${data.environmentId}`)

      let urlText = data.url
      if (!urlText) {
        if (!iface) throw new HttpError(422, '缺少 url：未选择接口时必须给完整 URL')
        if (!env) throw new HttpError(422, '缺少 url：未选择环境时无法拼接接口路径，请直接给完整 URL')
        urlText = joinUrl(env.baseUrl, iface.path)
      }

      const variables: Record<string, string> = {}
      for (const item of env?.variables ?? []) variables[item.key] = item.value
      Object.assign(variables, data.variables ?? {})
      urlText = substitute(urlText, variables)
      const headers: Record<string, string> = { ...(iface?.headers ?? {}), ...(data.headers ?? {}) }
      for (const key of Object.keys(headers)) headers[key] = substitute(headers[key], variables)
      const body = data.body === undefined ? null : data.body === null ? null : substitute(data.body, variables)
      const method = (data.method ?? iface?.method ?? 'GET').toUpperCase()
      const assertions = data.assertions ?? iface?.assertions ?? []
      const extracts = data.extracts ?? iface?.extracts ?? []

      const startedAt = nowIso()
      const outcome = await executeApi({
        method,
        url: urlText,
        headers,
        body,
        assertions,
        extracts,
        timeoutMs: data.timeoutMs,
      })
      const finishedAt = nowIso()
      const runId = await nextEntityId(domain, DEFAULT_PROJECT_ID, 'run')
      const runStatus: Run['status'] = outcome.ok ? 'passed' : outcome.error && outcome.status === null ? 'error' : 'failed'
      const run: Run = {
        id: runId,
        projectId: DEFAULT_PROJECT_ID,
        kind: 'debug',
        interfaceId: data.interfaceId ?? null,
        environmentId: data.environmentId ?? null,
        request: { method: method as Run['request']['method'], url: urlText, headers, body },
        response: outcome.status === null ? null : { status: outcome.status, ms: outcome.ms, bodyPreview: outcome.bodyPreview },
        assertions: outcome.assertions,
        extracted: outcome.extracted,
        steps: [],
        status: runStatus,
        error: outcome.error,
        startedAt,
        finishedAt,
        createdAt: startedAt,
        updatedAt: finishedAt,
        createdBy: 'human',
      }
      await runs.put(runId, run)
      send(res, 200, { ok: true, run, result: outcome })
      return
    }

    if (method === 'GET' && path === '/qa/api/runs') {
      const kind = url.searchParams.get('kind')
      const limit = Math.min(Math.max(Number(url.searchParams.get('limit') ?? 20) || 20, 1), 100)
      const items = (await collect(runs))
        .filter((item) => !kind || item.kind === kind)
        .sort((a, b) => b.startedAt.localeCompare(a.startedAt))
        .slice(0, limit)
      send(res, 200, { ok: true, items })
      return
    }

    if (method === 'GET' && idMatch('/qa/api/runs')) {
      const id = idMatch('/qa/api/runs') as string
      const item = await runs.get(id)
      if (!item) throw new HttpError(404, `运行记录不存在：${id}`)
      send(res, 200, { ok: true, item })
      return
    }

    if (method === 'POST' && path === '/qa/api/smoke') {
      const body = (await readJson(req)) as { note?: unknown }
      const id = `SMOKE-${Date.now()}`
      await smoke.put(id, {
        id,
        at: nowIso(),
        note: typeof body.note === 'string' ? body.note.slice(0, 200) : 'm2 smoke',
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
