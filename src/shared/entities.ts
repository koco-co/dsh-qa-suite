/**
 * qa-suite 共享实体、输入契约与编号规则（host/client 单一来源）。
 *
 * 规则（docs/architecture/data-model.md）：
 * - AI 产出先 draft，人工确认后生效（ADR-0011）。
 * - 编号 PROJ-/DOC-/TP-/CASE-/API-/RUN-/BUG-（ADR-0004 推导，v1 只用到前四种）。
 * - 时间统一 ISO 字符串；v1 单机单进程，不做乐观锁。
 */

import { z } from 'zod'

export const CREATED_BY = z.enum(['human', 'ai'])
export const DOC_SOURCE = z.enum(['paste', 'file', 'openapi'])
export const DOC_FORMAT = z.enum(['md', 'txt', 'json', 'yaml'])
export const DOC_STATUS = z.enum(['draft', 'confirmed'])
export const TP_CATEGORY = z.enum(['functional', 'api', 'web', 'perf', 'security', 'compat'])
export const TP_PRIORITY = z.enum(['P0', 'P1', 'P2', 'P3'])
export const TP_STATUS = z.enum(['draft', 'confirmed', 'deprecated'])
export const CASE_KIND = z.enum(['manual', 'api', 'web'])
export const CASE_PRIORITY = z.enum(['P0', 'P1', 'P2', 'P3'])
export const CASE_STATUS = z.enum(['draft', 'confirmed', 'deprecated'])
export const HTTP_METHOD = z.enum(['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'HEAD', 'OPTIONS'])
export const INTERFACE_SOURCE = z.enum(['openapi', 'manual'])
export const RUN_STATUS = z.enum(['passed', 'failed', 'error'])
export const ASSERTION_TYPE = z.enum(['status', 'jsonpath', 'contains', 'max_ms', 'schema'])
export const EXTRACT_FROM = z.enum(['jsonpath', 'regex'])

const meta = {
  createdAt: z.string().min(1),
  updatedAt: z.string().min(1),
  createdBy: CREATED_BY,
}

export const projectSchema = z.object({
  id: z.string().regex(/^PROJ-\d{3,}$/),
  key: z.string().regex(/^[A-Z][A-Z0-9]{1,7}$/),
  name: z.string().min(1).max(80),
  counters: z.object({
    doc: z.number().int().nonnegative(),
    tp: z.number().int().nonnegative(),
    case: z.number().int().nonnegative(),
    api: z.number().int().nonnegative().default(0),
    env: z.number().int().nonnegative().default(0),
    run: z.number().int().nonnegative().default(0),
  }),
  ...meta,
})

export const docSchema = z.object({
  id: z.string().regex(/^DOC-\d{3,}$/),
  projectId: z.string(),
  title: z.string().min(1).max(200),
  content: z.string().max(200_000),
  format: DOC_FORMAT,
  source: DOC_SOURCE,
  status: DOC_STATUS,
  ...meta,
})

export const testPointSchema = z.object({
  id: z.string().regex(/^TP-\d{3,}$/),
  projectId: z.string(),
  docId: z.string().nullable(),
  title: z.string().min(1).max(200),
  category: TP_CATEGORY,
  priority: TP_PRIORITY,
  description: z.string().max(4000),
  status: TP_STATUS,
  ...meta,
})

export const testCaseSchema = z.object({
  id: z.string().regex(/^CASE-\d{3,}$/),
  projectId: z.string(),
  testPointId: z.string().nullable(),
  title: z.string().min(1).max(200),
  kind: CASE_KIND,
  priority: CASE_PRIORITY,
  steps: z.array(z.string().max(500)).max(100),
  status: CASE_STATUS,
  ...meta,
})

export const assertionSchema = z.object({
  type: ASSERTION_TYPE,
  /** jsonpath 断言的路径（$.data.items[0].id 子集语法） */
  path: z.string().max(300).optional(),
  expected: z.unknown(),
  message: z.string().max(200).optional(),
})

export const extractRuleSchema = z.object({
  name: z.string().regex(/^[A-Za-z_][A-Za-z0-9_]{0,40}$/),
  from: EXTRACT_FROM,
  expr: z.string().min(1).max(300),
})

export const interfaceSchema = z.object({
  id: z.string().regex(/^API-\d{3,}$/),
  projectId: z.string(),
  name: z.string().min(1).max(200),
  method: HTTP_METHOD,
  path: z.string().min(1).max(500),
  module: z.string().max(80),
  summary: z.string().max(2000),
  headers: z.record(z.string(), z.string()).default({}),
  assertions: z.array(assertionSchema).max(20).default([]),
  extracts: z.array(extractRuleSchema).max(20).default([]),
  source: INTERFACE_SOURCE,
  status: z.enum(['draft', 'confirmed']),
  ...meta,
})

export const environmentSchema = z.object({
  id: z.string().regex(/^ENV-\d{3,}$/),
  projectId: z.string(),
  name: z.string().min(1).max(80),
  baseUrl: z.string().url().max(500),
  variables: z
    .array(
      z.object({
        key: z.string().regex(/^[A-Za-z_][A-Za-z0-9_]{0,40}$/),
        value: z.string().max(2000),
        secret: z.boolean().default(false),
      }),
    )
    .max(50)
    .default([]),
  ...meta,
})

export const runSchema = z.object({
  id: z.string().regex(/^RUN-\d{3,}$/),
  projectId: z.string(),
  kind: z.enum(['debug', 'interface']),
  interfaceId: z.string().nullable(),
  environmentId: z.string().nullable(),
  request: z.object({
    method: HTTP_METHOD,
    url: z.string().max(2000),
    headers: z.record(z.string(), z.string()).default({}),
    body: z.string().max(200_000).nullable().default(null),
  }),
  response: z
    .object({
      status: z.number().int().nullable(),
      ms: z.number(),
      bodyPreview: z.string().max(20_000),
    })
    .nullable(),
  assertions: z
    .array(
      z.object({
        type: ASSERTION_TYPE,
        ok: z.boolean(),
        expected: z.unknown(),
        actual: z.unknown(),
        message: z.string(),
      }),
    )
    .max(30),
  extracted: z.record(z.string(), z.string()),
  status: RUN_STATUS,
  error: z.string().nullable(),
  startedAt: z.string(),
  finishedAt: z.string(),
  ...meta,
})

/* ---------- 输入（host 写入白名单） ---------- */

export const projectCreate = z.object({
  key: z.string().trim().regex(/^[A-Z][A-Z0-9]{1,7}$/),
  name: z.string().trim().min(1).max(80),
})

export const docCreate = z.object({
  title: z.string().trim().min(1).max(200),
  content: z.string().max(200_000).optional(),
  format: DOC_FORMAT.optional(),
  source: DOC_SOURCE.optional(),
})

export const docPatch = z.object({
  title: z.string().trim().min(1).max(200).optional(),
  content: z.string().max(200_000).optional(),
  format: DOC_FORMAT.optional(),
  status: DOC_STATUS.optional(),
})

export const testPointCreate = z.object({
  title: z.string().trim().min(1).max(200),
  category: TP_CATEGORY.optional(),
  priority: TP_PRIORITY.optional(),
  description: z.string().max(4000).optional(),
  docId: z.string().nullable().optional(),
})

export const testPointPatch = z.object({
  title: z.string().trim().min(1).max(200).optional(),
  category: TP_CATEGORY.optional(),
  priority: TP_PRIORITY.optional(),
  description: z.string().max(4000).optional(),
  status: TP_STATUS.optional(),
})

export const testCaseCreate = z.object({
  title: z.string().trim().min(1).max(200),
  kind: CASE_KIND.optional(),
  priority: CASE_PRIORITY.optional(),
  steps: z.array(z.string().max(500)).max(100).optional(),
  testPointId: z.string().nullable().optional(),
})

export const interfaceCreate = z.object({
  name: z.string().trim().min(1).max(200),
  method: HTTP_METHOD,
  path: z.string().trim().min(1).max(500),
  module: z.string().trim().max(80).optional(),
  summary: z.string().max(2000).optional(),
  headers: z.record(z.string(), z.string()).optional(),
  assertions: z.array(assertionSchema).max(20).optional(),
  extracts: z.array(extractRuleSchema).max(20).optional(),
})

export const interfacePatch = z.object({
  name: z.string().trim().min(1).max(200).optional(),
  method: HTTP_METHOD.optional(),
  path: z.string().trim().min(1).max(500).optional(),
  module: z.string().trim().max(80).optional(),
  summary: z.string().max(2000).optional(),
  headers: z.record(z.string(), z.string()).optional(),
  assertions: z.array(assertionSchema).max(20).optional(),
  extracts: z.array(extractRuleSchema).max(20).optional(),
  status: z.enum(['draft', 'confirmed']).optional(),
})

export const environmentCreate = z.object({
  name: z.string().trim().min(1).max(80),
  baseUrl: z.string().url().max(500),
  variables: environmentSchema.shape.variables.optional(),
})

export const environmentPatch = z.object({
  name: z.string().trim().min(1).max(80).optional(),
  baseUrl: z.string().url().max(500).optional(),
  variables: environmentSchema.shape.variables.optional(),
})

export const executeInput = z.object({
  method: HTTP_METHOD,
  url: z.string().url().max(2000),
  headers: z.record(z.string(), z.string()).optional(),
  body: z.string().max(200_000).nullable().optional(),
  assertions: z.array(assertionSchema).max(20).optional(),
  extracts: z.array(extractRuleSchema).max(20).optional(),
})

/** 调试执行请求（M2）：可直接给 url，也可由 interfaceId + environmentId 推导。 */
export const executeRequest = z.object({
  interfaceId: z.string().regex(/^API-\d{3,}$/).nullable().optional(),
  environmentId: z.string().regex(/^ENV-\d{3,}$/).nullable().optional(),
  variables: z.record(z.string(), z.string()).optional(),
  method: HTTP_METHOD.optional(),
  url: z.string().url().max(2000).optional(),
  headers: z.record(z.string(), z.string()).optional(),
  body: z.string().max(200_000).nullable().optional(),
  assertions: z.array(assertionSchema).max(20).optional(),
  extracts: z.array(extractRuleSchema).max(20).optional(),
  timeoutMs: z.number().int().min(1000).max(60_000).optional(),
})

/** OpenAPI 导入请求（M2）：JSON/YAML 原文。 */
export const interfaceImport = z.object({
  content: z.string().min(2).max(1_500_000),
  fileName: z.string().max(200).optional(),
})

export const runCreate = z.object({
  interfaceId: z.string().regex(/^API-\d{3,}$/),
  environmentId: z.string().regex(/^ENV-\d{3,}$/).nullable().optional(),
  variables: z.record(z.string(), z.string()).optional(),
})

export const testCasePatch = z.object({
  title: z.string().trim().min(1).max(200).optional(),
  kind: CASE_KIND.optional(),
  priority: CASE_PRIORITY.optional(),
  steps: z.array(z.string().max(500)).max(100).optional(),
  status: CASE_STATUS.optional(),
})

export type Project = z.infer<typeof projectSchema>
export type Doc = z.infer<typeof docSchema>
export type TestPoint = z.infer<typeof testPointSchema>
export type TestCase = z.infer<typeof testCaseSchema>
export type Assertion = z.infer<typeof assertionSchema>
export type ExtractRule = z.infer<typeof extractRuleSchema>
export type Interface = z.infer<typeof interfaceSchema>
export type Environment = z.infer<typeof environmentSchema>
export type Run = z.infer<typeof runSchema>
export type ExecuteRequest = z.infer<typeof executeRequest>

export type Overview = {
  project: Project | null
  counts: { docs: number; testpoints: number; cases: number; projects: number; interfaces: number; environments: number; runs: number }
  recentDocs: Doc[]
}

export const ID_WIDTH = 3

export function formatId(prefix: 'PROJ' | 'DOC' | 'TP' | 'CASE' | 'API' | 'ENV' | 'RUN' | 'BUG', n: number): string {
  return `${prefix}-${String(n).padStart(ID_WIDTH, '0')}`
}

export function nextCounter(current: number): number {
  return current + 1
}

/** 解析编号尾部数字；非法返回 null。 */
export function parseIdNumber(id: string): number | null {
  const m = /^[A-Z]+-(\d{3,})$/.exec(id)
  return m ? Number(m[1]) : null
}
