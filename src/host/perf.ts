/**
 * 本机 HTTP 压测执行器（v1.6）。
 *
 * 只允许回环地址（复用 executor 的白名单校验）；用 fetch 并发发起请求，
 * 在 durationSec 内统计吞吐/延迟/错误率，返回结构化汇总。
 * 不依赖任何外部压测工具；单次最多 20000 个请求，避免误伤本机。
 */
import { assertUrlAllowed } from './executor.js'
import type { PerfResult } from '../shared/entities.js'

export interface PerfRequest {
  method: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE' | 'HEAD' | 'OPTIONS'
  url: string
  headers: Record<string, string>
  body?: string | null
  vus: number
  durationSec: number
}

const MAX_TOTAL_REQUESTS = 20_000
const REQUEST_TIMEOUT_MS = 5_000

function round(value: number): number {
  return Math.round(value * 100) / 100
}

export async function runPerf(spec: PerfRequest): Promise<{ perf: PerfResult }> {
  const target = assertUrlAllowed(spec.url).toString()
  const started = Date.now()
  const deadline = started + spec.durationSec * 1_000
  const latencies: number[] = []
  const errors: Record<string, number> = {}
  let success = 0
  let failed = 0
  let issued = 0

  const recordError = (message: string): void => {
    const key = message.slice(0, 120)
    errors[key] = (errors[key] ?? 0) + 1
  }

  const worker = async (): Promise<void> => {
    while (Date.now() < deadline && issued < MAX_TOTAL_REQUESTS) {
      issued += 1
      const begin = performance.now()
      try {
        const response = await fetch(target, {
          method: spec.method,
          headers: spec.headers,
          body: spec.body && spec.method !== 'GET' && spec.method !== 'HEAD' ? spec.body : undefined,
          signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
        })
        await response.arrayBuffer()
        latencies.push(performance.now() - begin)
        if (response.ok) success += 1
        else {
          failed += 1
          recordError(`HTTP ${response.status}`)
        }
      } catch (error) {
        failed += 1
        recordError(error instanceof Error ? error.message : 'request failed')
      }
    }
  }

  await Promise.all(Array.from({ length: spec.vus }, () => worker()))

  const elapsed = Math.max(Date.now() - started, 1)
  const sorted = [...latencies].sort((a, b) => a - b)
  const total = success + failed
  const avgMs = sorted.length ? sorted.reduce((sum, item) => sum + item, 0) / sorted.length : 0
  const p95Ms = sorted.length ? sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * 0.95))] : 0

  return {
    perf: {
      vus: spec.vus,
      durationSec: spec.durationSec,
      total,
      success,
      failed,
      avgMs: round(avgMs),
      p95Ms: round(p95Ms),
      rps: round((total * 1_000) / elapsed),
      errorRate: total > 0 ? round(failed / total) : 0,
      errors,
    },
  }
}
