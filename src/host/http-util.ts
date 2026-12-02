/**
 * 接口调试 / 节点流共用的 URL 与变量替换工具。
 *
 * 抽到这里是为了让 index（M2 调试执行）与 scenario（M3 节点流）共用同一套
 * 「路径拼接 + {{变量}} 替换」语义，避免两处实现漂移。
 */

export const joinUrl = (baseUrl: string, path: string): string => {
  if (/^https?:\/\//i.test(path)) return path
  return `${baseUrl.replace(/\/+$/, '')}/${path.replace(/^\/+/, '')}`
}

/** 用变量表替换 {{name}}；有未定义变量时报缺变量错误（由调用方转 422）。 */
export const substituteVars = (template: string, variables: Record<string, string>): string => {
  const missing = new Set<string>()
  const out = template.replace(/\{\{\s*([A-Za-z_][A-Za-z0-9_]{0,40})\s*\}\}/g, (_, name: string) => {
    if (variables[name] === undefined) {
      missing.add(name)
      return ''
    }
    return variables[name]
  })
  if (missing.size > 0) throw new MissingVariablesError(`缺少变量：${[...missing].join(', ')}`)
  return out
}

/** 变量缺失（HTTP 层映射为 422）。 */
export class MissingVariablesError extends Error {}
