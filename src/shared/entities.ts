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
export type Overview = {
  project: Project | null
  counts: { docs: number; testpoints: number; cases: number; projects: number }
  recentDocs: Doc[]
}

export const ID_WIDTH = 3

export function formatId(prefix: 'PROJ' | 'DOC' | 'TP' | 'CASE', n: number): string {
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
