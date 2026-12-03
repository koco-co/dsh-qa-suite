/**
 * OpenAPI 3 导入（M2 起，M4 扩展依赖图谱字段）。
 *
 * 解析 paths/methods 为接口草稿，并从 operation 中提取：
 * - `params`：path/query/header 参数与 application/json 请求体字段（含一层嵌套）；
 * - `responseFields`：2xx 响应 JSON Schema 的字段名（含一层嵌套与数组元素字段）。
 *
 * 仅处理文档内 `$ref`（#/components/...），不做远程引用；用于「依赖图谱」的
 * 参数流向推断，不参与执行。解析失败时由调用方返回 422。
 */

import { parse as parseYaml } from 'yaml'

export type ParamIn = 'path' | 'query' | 'header' | 'body'

export interface ImportedParam {
  name: string
  in: ParamIn
  /** 请求体字段的 JSON Schema 类型与必填标记（path/query/header 不填）。 */
  type?: 'string' | 'number' | 'integer' | 'boolean' | 'object' | 'array'
  required?: boolean
}

export interface ImportedInterface {
  name: string
  method: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE' | 'HEAD' | 'OPTIONS'
  path: string
  module: string
  summary: string
  params: ImportedParam[]
  responseFields: string[]
  /** 由请求体 schema 的 example/default/enum/type 推导出的 JSON 示例；无请求体时为空。 */
  body?: string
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

const asArray = (value: unknown): unknown[] => (Array.isArray(value) ? value : [])

const text = (value: unknown): string => (typeof value === 'string' ? value : '')

const MAX_FIELDS = 100
const MAX_DEPTH = 2
const MAX_BODY_EXAMPLE_DEPTH = 4
const MAX_BODY_EXAMPLE_PROPS = 30
const MAX_BODY_LENGTH = 200_000

/** 示例中命中这些键名时置空，避免把真实口令 / 令牌带入接口定义。 */
const SENSITIVE_KEYS = new Set([
  'password',
  'passwd',
  'pwd',
  'secret',
  'token',
  'accesstoken',
  'refreshtoken',
  'apikey',
  'authorization',
  'credential',
  'credentials',
  'privatekey',
  'clientsecret',
  'sessiontoken',
])

const isSensitiveKey = (key: string): boolean => SENSITIVE_KEYS.has(key.toLowerCase().replace(/[-_\s]/g, ''))

/** 递归脱敏示例对象：敏感键保留结构、值置空，数组逐项处理。 */
function sanitizeSample(value: unknown): unknown {
  if (Array.isArray(value)) return value.map((entry) => sanitizeSample(entry))
  if (!value || typeof value !== 'object') return value
  const out: Record<string, unknown> = {}
  for (const [key, entry] of Object.entries(value as Record<string, unknown>)) {
    out[key] = isSensitiveKey(key) ? '' : sanitizeSample(entry)
  }
  return out
}

/** JSON 请求体内容（application/json 优先，其次任意 content 的首项）。 */
function jsonContentOf(doc: Record<string, unknown>, op: Record<string, unknown>): unknown {
  const requestBody = asRecord(resolveRef(doc, op.requestBody))
  const content = asRecord(requestBody.content)
  return content['application/json'] ?? content['application/*+json'] ?? content['*/*'] ?? Object.values(content)[0]
}

/** 解析文档内 $ref（#/components/...）。 */
function resolveRef(doc: Record<string, unknown>, node: unknown, depth = 0): unknown {
  let current = node
  let guard = 0
  while (current && typeof current === 'object' && typeof (current as Record<string, unknown>).$ref === 'string' && guard < 8) {
    guard += 1
    const ref = (current as Record<string, unknown>).$ref as string
    if (!ref.startsWith('#/')) return {}
    let target: unknown = doc
    for (const rawPart of ref.slice(2).split('/')) {
      const part = rawPart.replace(/~1/g, '/').replace(/~0/g, '~')
      target = asRecord(target)[part]
      if (target === undefined) return {}
    }
    current = target
  }
  return current ?? {}
}

/** 合并 allOf（只取 properties/items 层）。 */
function mergeSchema(doc: Record<string, unknown>, schema: unknown, depth = 0): Record<string, unknown> {
  const raw = asRecord(resolveRef(doc, schema))
  const allOf = Array.isArray(raw.allOf) ? raw.allOf : []
  let merged: Record<string, unknown> = { ...raw }
  delete merged.allOf
  if (allOf.length > 0) {
    const props: Record<string, unknown> = {}
    for (const part of allOf) {
      const one = mergeSchema(doc, part, depth + 1)
      Object.assign(props, asRecord(one.properties))
      merged = { ...one, ...merged }
    }
    merged.properties = { ...props, ...asRecord(merged.properties) }
  }
  return merged
}

/** 收集 schema 顶层属性名；对象/数组的属性向下展开一层（`a.b` / `items[].id`）。 */
function collectFields(
  doc: Record<string, unknown>,
  schema: unknown,
  prefix: string,
  out: string[],
  depth = 0,
): void {
  if (out.length >= MAX_FIELDS) return
  const raw = asRecord(resolveRef(doc, schema))
  const props = asRecord(mergeSchema(doc, raw).properties)
  for (const [name, rawChild] of Object.entries(props)) {
    if (out.length >= MAX_FIELDS) return
    const child = mergeSchema(doc, rawChild)
    const field = `${prefix}${name}`
    if (!out.includes(field)) out.push(field)
    if (depth + 1 >= MAX_DEPTH) continue
    if (child.type === 'array' || child.items !== undefined) {
      collectFields(doc, child.items, `${field}[].`, out, depth + 1)
    } else if (child.properties !== undefined || child.allOf !== undefined) {
      collectFields(doc, child, `${field}.`, out, depth + 1)
    }
  }
}

/** 收集请求体字段（含一层嵌套）并附带类型与必填标记，供请求体字段校验提示。 */
function collectBodyParams(
  doc: Record<string, unknown>,
  schema: unknown,
  out: ImportedParam[],
  prefix = '',
  depth = 0,
): void {
  if (out.length >= MAX_FIELDS) return
  const raw = mergeSchema(doc, schema)
  const required = asArray(raw.required).filter((entry): entry is string => typeof entry === 'string')
  for (const [name, rawChild] of Object.entries(asRecord(raw.properties))) {
    if (out.length >= MAX_FIELDS) return
    if (out.some((param) => param.name === `${prefix}${name}`)) continue
    const child = mergeSchema(doc, rawChild)
    const rawType = text(child.type)
    const type =
      rawType === 'string' || rawType === 'number' || rawType === 'integer' || rawType === 'boolean' || rawType === 'array'
        ? rawType
        : rawType === 'object' || child.properties !== undefined
          ? 'object'
          : child.items !== undefined
            ? 'array'
            : undefined
    out.push({ name: `${prefix}${name}`, in: 'body', type, required: required.includes(name) })
    if (depth + 1 >= MAX_DEPTH) continue
    if (child.type === 'array' || child.items !== undefined) {
      collectBodyParams(doc, child.items, out, `${prefix}${name}[].`, depth + 1)
    } else if (child.properties !== undefined || child.allOf !== undefined) {
      collectBodyParams(doc, child, out, `${prefix}${name}.`, depth + 1)
    }
  }
}

/** 从 schema 推导请求体示例：优先 example/default/enum，其次按 type 生成占位值。 */
function sampleFromSchema(doc: Record<string, unknown>, schema: unknown, depth = 0): unknown {
  if (depth > MAX_BODY_EXAMPLE_DEPTH) return undefined
  const raw = mergeSchema(doc, schema)
  if (Object.keys(raw).length === 0) return undefined
  if (raw.example !== undefined) return raw.example
  if (raw.default !== undefined) return raw.default
  const enumValues = asArray(raw.enum)
  if (enumValues.length > 0) return enumValues[0]
  const composition = asArray(raw.oneOf).length > 0 ? asArray(raw.oneOf) : asArray(raw.anyOf)
  if (composition.length > 0) return sampleFromSchema(doc, composition[0], depth + 1)
  const type = text(raw.type) || (raw.properties !== undefined ? 'object' : raw.items !== undefined ? 'array' : '')
  if (type === 'object' || raw.properties !== undefined) {
    const out: Record<string, unknown> = {}
    for (const [name, child] of Object.entries(asRecord(raw.properties))) {
      if (Object.keys(out).length >= MAX_BODY_EXAMPLE_PROPS) break
      const value = sampleFromSchema(doc, child, depth + 1)
      if (value !== undefined) out[name] = value
    }
    return out
  }
  if (type === 'array' || raw.items !== undefined) {
    const value = sampleFromSchema(doc, raw.items, depth + 1)
    return [value === undefined ? null : value]
  }
  if (type === 'string') {
    const format = text(raw.format)
    if (format === 'date-time') return '2024-01-01T00:00:00.000Z'
    if (format === 'date') return '2024-01-01'
    if (format === 'email') return 'user@example.com'
    if (format === 'uuid') return '00000000-0000-4000-8000-000000000000'
    return 'string'
  }
  if (type === 'integer' || type === 'number') return 0
  if (type === 'boolean') return false
  return undefined
}

/** 生成请求体示例 JSON 文本；文档未给出任何可用信息时返回空串。 */
function bodyExampleOf(doc: Record<string, unknown>, op: Record<string, unknown>): string {
  const json = asRecord(jsonContentOf(doc, op))
  let sample: unknown
  if (json.example !== undefined) {
    sample = json.example
  } else {
    const first = Object.values(asRecord(json.examples))[0]
    if (first !== undefined) {
      const holder = asRecord(resolveRef(doc, first))
      if (holder.value !== undefined) sample = holder.value
    }
  }
  if (sample === undefined) sample = sampleFromSchema(doc, json.schema)
  if (sample === undefined) return ''
  try {
    return JSON.stringify(sanitizeSample(sample), null, 2).slice(0, MAX_BODY_LENGTH)
  } catch {
    return ''
  }
}

/** 请求参数：parameters（path/query/header）+ 路径占位符 + JSON 请求体字段。 */
function collectParams(doc: Record<string, unknown>, op: Record<string, unknown>, path: string): ImportedParam[] {
  const params: ImportedParam[] = []
  const seen = new Set<string>()
  const push = (name: string, where: ParamIn): void => {
    const key = `${where}:${name}`
    if (!name || seen.has(key) || params.length >= MAX_FIELDS) return
    seen.add(key)
    params.push({ name, in: where })
  }
  for (const rawParam of asArray(op.parameters)) {
    const param = asRecord(resolveRef(doc, rawParam))
    const where = text(param.in)
    if (where !== 'path' && where !== 'query' && where !== 'header') continue
    push(text(param.name), where)
  }
  for (const match of path.matchAll(/\{([^}]+)\}/g)) push(match[1], 'path')
  const json = jsonContentOf(doc, op)
  if (json !== undefined) {
    const bodyParams: ImportedParam[] = []
    collectBodyParams(doc, asRecord(json).schema, bodyParams)
    for (const param of bodyParams) {
      if (params.length >= MAX_FIELDS) break
      const key = `body:${param.name}`
      if (seen.has(key)) continue
      seen.add(key)
      params.push(param)
    }
  }
  return params
}

/** 响应字段：优先 2xx，其次 default。 */
function collectResponseFields(doc: Record<string, unknown>, op: Record<string, unknown>): string[] {
  const responses = asRecord(op.responses)
  const candidates = Object.keys(responses).sort((a, b) => {
    const rank = (code: string): number => (code === '200' ? 0 : code === '201' ? 1 : /^2\d\d$/.test(code) ? 2 : code === 'default' ? 3 : 4)
    return rank(a) - rank(b)
  })
  for (const code of candidates) {
    if (!/^2\d\d$/.test(code) && code !== 'default') continue
    const response = asRecord(resolveRef(doc, responses[code]))
    const content = asRecord(response.content)
    const json =
      content['application/json'] ?? content['application/*+json'] ?? content['*/*'] ?? Object.values(content)[0]
    if (json === undefined) continue
    const out: string[] = []
    collectFields(doc, asRecord(json).schema, '', out)
    if (out.length > 0) return out.slice(0, MAX_FIELDS)
  }
  return []
}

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
        params: collectParams(doc, op, path),
        responseFields: collectResponseFields(doc, op),
        body: bodyExampleOf(doc, op),
      })
    }
    if (Object.keys(item).filter((key) => !METHODS.includes(key as (typeof METHODS)[number])).length > 0) {
      skipped += 1
    }
  }
  if (interfaces.length === 0) throw new Error('文档中没有可导入的 path + method')
  return { title: text(info.title) || 'OpenAPI', version: text(info.version) || '', interfaces, skipped }
}
