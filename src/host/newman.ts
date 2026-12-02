/**
 * newman（Postman CLI）运行报告解析（v1.8）。
 *
 * 从 newman 的 JSON 报告（`newman run xxx --reporters json`）提取每次请求执行：
 * 方法/URL/状态码/耗时/断言名，作为只读运行记录导入运行中心。
 * 不访问网络、不重放请求；导入条数上限 500。
 */

export type NewmanAssertionType = 'status' | 'jsonpath' | 'contains' | 'max_ms' | 'schema'

export interface NewmanRun {
  name: string
  method: string
  url: string
  statusCode: number | null
  responseTime: number | null
  status: 'passed' | 'failed'
  assertions: Array<{ type: NewmanAssertionType; ok: boolean; expected: unknown; actual: unknown; message: string }>
  error: string | null
}

export interface NewmanParseResult {
  runs: NewmanRun[]
  skipped: number
}

const MAX_IMPORTED_RUNS = 500

interface NewmanExecution {
  item?: { name?: string; request?: { method?: string; url?: string | { raw?: string } } }
  response?: { code?: number; responseTime?: number }
  assertions?: Array<{ assertion?: string }>
}

/** 解析 newman JSON 报告；格式不符抛错，单条异常计为 skipped。 */
export function parseNewmanReport(content: string): NewmanParseResult {
  let report: unknown
  try {
    report = JSON.parse(content)
  } catch {
    throw new Error('不是有效的 JSON 文件')
  }
  const run = (report as { run?: { executions?: unknown[] } })?.run
  const executions = Array.isArray(run?.executions) ? run.executions : null
  if (!executions) throw new Error('不是 newman 运行报告（缺少 run.executions）')
  const runs: NewmanRun[] = []
  let skipped = 0
  for (const raw of executions as NewmanExecution[]) {
    if (runs.length >= MAX_IMPORTED_RUNS) {
      skipped += 1
      continue
    }
    const item = raw.item ?? {}
    const request = item.request ?? {}
    const url = typeof request.url === 'string' ? request.url : request.url?.raw
    if (!request.method || !url) {
      skipped += 1
      continue
    }
    const code = typeof raw.response?.code === 'number' ? raw.response.code : null
    const status = code !== null && code >= 200 && code < 300 ? 'passed' : 'failed'
    const names = Array.isArray(raw.assertions)
      ? raw.assertions.map((item) => (typeof item.assertion === 'string' ? item.assertion : '')).filter(Boolean)
      : []
    const assertions: NewmanRun['assertions'] = names.length
      ? names.map((name) => ({
          type: 'contains',
          ok: status === 'passed',
          expected: name,
          actual: status === 'passed' ? '通过' : '失败',
          message: '',
        }))
      : [
          {
            type: 'status',
            ok: code !== null && code >= 200 && code < 300,
            expected: '2xx',
            actual: code ?? '无响应',
            message: '',
          },
        ]
    runs.push({
      name: item.name ?? request.method + ' ' + url,
      method: request.method.toUpperCase(),
      url,
      statusCode: code,
      responseTime: typeof raw.response?.responseTime === 'number' ? raw.response.responseTime : null,
      status,
      assertions,
      error: status === 'failed' ? `newman 执行失败：HTTP ${code ?? '无响应'}` : null,
    })
  }
  return { runs, skipped }
}
