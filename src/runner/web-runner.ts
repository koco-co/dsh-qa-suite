/**
 * Web 自动化执行器（独立子进程）。
 *
 * 由 host 通过 ctx.subprocess.spawn 拉起：`node dist/runner/web.cjs <job.json>`。
 * 读取 job JSON（脚本源码/baseUrl/headless/超时/输出目录），用 playwright-core 启动
 * 系统 Chrome（channel:'chrome'），逐步执行脚本并收集证据；结果写 `<outDir>/result.json`。
 *
 * 脚本契约（TS 模块，default 导出函数）：
 *   export default async function ({ page, context, baseUrl, step, assert }) {
 *     await step('打开首页', async () => { await page.goto(baseUrl) })
 *     assert(await page.title() !== '', '标题不应为空')
 *   }
 */

import { mkdirSync, writeFileSync, readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { chromium, type Browser, type BrowserContext, type Page } from 'playwright-core'
import { transformSync } from 'esbuild'

export interface WebRunnerJob {
  script: string
  baseUrl: string
  headless: boolean
  timeoutMs: number
  outDir: string
  variables?: Record<string, string>
}

export interface WebStepResult {
  name: string
  status: 'passed' | 'failed' | 'error'
  ms: number
  error: string | null
}

export interface WebRunnerResult {
  status: 'passed' | 'failed' | 'error'
  steps: WebStepResult[]
  error: string | null
  artifacts: string[]
  durationMs: number
  browser: string
}

type StepFn = <T>(name: string, fn: () => Promise<T> | T) => Promise<T>

function ensureDir(dir: string): void {
  mkdirSync(dir, { recursive: true })
}

function toMessage(error: unknown): string {
  if (error instanceof Error) return error.message.slice(0, 4000)
  return String(error).slice(0, 4000)
}

async function capture(page: Page | null, outDir: string, name: string): Promise<string | null> {
  if (!page) return null
  try {
    ensureDir(join(outDir, 'screenshots'))
    const relative = `screenshots/${name}.png`
    await page.screenshot({ path: join(outDir, relative), fullPage: true })
    return relative
  } catch {
    return null
  }
}

/** 执行一份 Web 脚本任务；任何失败都写 result.json 并返回结构，不向外抛错。 */
export async function runWebJob(job: WebRunnerJob): Promise<WebRunnerResult> {
  const startedAt = Date.now()
  const steps: WebStepResult[] = []
  const artifacts: string[] = []
  let browser: Browser | null = null
  let context: BrowserContext | null = null
  let page: Page | null = null
  let tracingStarted = false

  ensureDir(job.outDir)

  const step: StepFn = async (name, fn) => {
    const stepStartedAt = Date.now()
    try {
      const value = await fn()
      steps.push({ name, status: 'passed', ms: Date.now() - stepStartedAt, error: null })
      return value
    } catch (error) {
      steps.push({ name, status: 'failed', ms: Date.now() - stepStartedAt, error: toMessage(error) })
      throw error
    }
  }

  const assert = (condition: unknown, message: string): void => {
    if (!condition) throw new Error(message)
  }

  const timeoutMs = Math.min(Math.max(job.timeoutMs || 60_000, 5_000), 300_000)
  let timer: NodeJS.Timeout | null = null

  const run = async (): Promise<WebRunnerResult> => {
    const launched = await chromium.launch({ channel: 'chrome', headless: job.headless })
    browser = launched
    context = await browser.newContext()
    page = await context.newPage()
    page.setDefaultTimeout(Math.min(timeoutMs, 30_000))
    await context.tracing.start({ screenshots: true, snapshots: true, sources: false })
    tracingStarted = true

    const compiled = transformSync(job.script, { loader: 'ts', format: 'cjs', target: 'node20' })
    const scriptPath = join(job.outDir, 'script.cjs')
    writeFileSync(scriptPath, compiled.code, 'utf8')
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    const loaded = require(scriptPath) as { default?: unknown }
    const entry = loaded.default ?? loaded
    if (typeof entry !== 'function') {
      throw new Error('脚本必须是 default 导出的函数：export default async function ({ page, baseUrl, step, assert }) {…}')
    }
    await (entry as (api: unknown) => Promise<void>)({
      page,
      context,
      baseUrl: job.baseUrl,
      variables: job.variables ?? {},
      step,
      assert,
    })

    const finalShot = await capture(page, job.outDir, 'final')
    if (finalShot) artifacts.push(finalShot)
    return { status: 'passed', steps, error: null, artifacts, durationMs: Date.now() - startedAt, browser: launched.version() }
  }

  try {
    const result = await Promise.race([
      run(),
      new Promise<WebRunnerResult>((_, reject) => {
        timer = setTimeout(() => reject(new Error(`Web 执行超时（${timeoutMs}ms）`)), timeoutMs)
      }),
    ])
    return await finish(result, context, tracingStarted, job, artifacts)
  } catch (error) {
    if (page) {
      const failureShot = await capture(page, job.outDir, 'failure')
      if (failureShot) artifacts.push(failureShot)
    }
    return await finish(
      {
        status: /超时/.test(toMessage(error)) ? 'error' : 'failed',
        steps,
        error: toMessage(error),
        artifacts,
        durationMs: Date.now() - startedAt,
        browser: browser ? (browser as Browser).version() : 'unknown',
      },
      context,
      tracingStarted,
      job,
      artifacts,
    )
  } finally {
    if (timer) clearTimeout(timer)
    if (browser) await (browser as Browser).close().catch(() => undefined)
  }
}

async function finish(
  result: WebRunnerResult,
  context: BrowserContext | null,
  tracingStarted: boolean,
  job: WebRunnerJob,
  artifacts: string[],
): Promise<WebRunnerResult> {
  if (context && tracingStarted) {
    try {
      const tracePath = join(job.outDir, 'trace.zip')
      await context.tracing.stop({ path: tracePath })
      artifacts.push('trace.zip')
    } catch {
      /* trace 失败不影响主结果 */
    }
  }
  result.artifacts = [...new Set(artifacts)]
  try {
    writeFileSync(join(job.outDir, 'result.json'), JSON.stringify(result, null, 2), 'utf8')
  } catch {
    /* 结果文件写失败由 host 侧超时/缺失处理 */
  }
  return result
}

async function main(): Promise<void> {
  const jobPath = process.argv[2]
  if (!jobPath) {
    process.stderr.write('usage: node web.js <job.json>\n')
    process.exitCode = 2
    return
  }
  const job = JSON.parse(readFileSync(jobPath, 'utf8')) as WebRunnerJob
  const result = await runWebJob(job)
  process.exitCode = result.status === 'passed' ? 0 : 1
}

if (process.argv[1] && /web(\.c?js|\.ts)$/.test(process.argv[1])) {
  void main()
}
