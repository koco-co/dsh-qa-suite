/**
 * OpenAPI 3 导入（M2）：把 JSON/YAML 文档解析为接口草稿。
 *
 * 只读取 paths/methods 与少量元数据，不做 $ref 展开；接口断言/变量提取留空，
 * 由调试页或后续 AI 生成。重复导入同一 path+method 时由调用方去重。
 */

import { parse as parseYaml } from 'yaml'

export interface ImportedInterface {
  name: string
  method: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE' | 'HEAD' | 'OPTIONS'
  path: string
  module: string
  summary: string
}

export interface ImportResult {
  title: string
  version: string
  interfaces: ImportedInterface[]
  skipped: number
}

const METHODS = ['get', 'post', 'put', 'patch', 'delete', 'head', 'options'] as const

const asRecord = (value: unknown): Record<string, unknown> =>
  value && typeof value === 'object' && !Array.isArray(value) ? (value as Record<string, unknown>) : {}

const text = (value: unknown): string => (typeof value === 'string' ? value : '')

export function parseOpenApi(content: string): ImportResult {
  if (content.length > 1_500_000) throw new Error('OpenAPI 文档超过 1.5MB 上限')
  let doc: Record<string, unknown>
  try {
    doc = asRecord(JSON.parse(content))
    if (Object.keys(doc).length === 0) throw new Error('empty')
  } catch {
    try {
      doc = asRecord(parseYaml(content))
    } catch {
      throw new Error('无法解析为 JSON 或 YAML')
    }
  }
  if (Object.keys(doc).length === 0) throw new Error('无法解析为 JSON 或 YAML')
  if (typeof doc.swagger === 'string') throw new Error('仅支持 OpenAPI 3；Swagger 2 请先转换')
  if (typeof doc.openapi !== 'string' || !doc.openapi.startsWith('3')) throw new Error('缺少 openapi: 3.x 版本声明')

  const info = asRecord(doc.info)
  const paths = asRecord(doc.paths)
  const interfaces: ImportedInterface[] = []
  let skipped = 0
  for (const [path, rawItem] of Object.entries(paths)) {
    const item = asRecord(rawItem)
    for (const method of METHODS) {
      const op = asRecord(item[method])
      if (Object.keys(op).length === 0) continue
      if (interfaces.length >= 500) throw new Error('接口数量超过 500 上限，请拆分文档')
      const tags = Array.isArray(op.tags) ? op.tags : []
      const summary = text(op.summary) || text(op.description)
      interfaces.push({
        name: summary.slice(0, 120) || text(op.operationId) || `${method.toUpperCase()} ${path}`,
        method: method.toUpperCase() as ImportedInterface['method'],
        path,
        module: text(tags[0]).slice(0, 80) || '默认',
        summary: summary.slice(0, 2000),
      })
    }
    if (Object.keys(item).filter((key) => !METHODS.includes(key as (typeof METHODS)[number])).length > 0) {
      skipped += 1
    }
  }
  if (interfaces.length === 0) throw new Error('文档中没有可导入的 path + method')
  return { title: text(info.title) || 'OpenAPI', version: text(info.version) || '', interfaces, skipped }
}
