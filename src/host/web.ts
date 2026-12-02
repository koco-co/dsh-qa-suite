/**
 * host 侧 Web 执行编排：准备任务、spawn runner 子进程、回收结果与证据文件。
 *
 * runner 是独立 node 进程（dist/runner/web.cjs），通过 ctx.subprocess.spawn 拉起；
 * 证据落盘到 artifactsRoot()/runs/<runId>/，由 /qa/api/artifacts 路由按只读方式提供。
 */

import { cp, mkdir, readFile, rm, writeFile } from 'node:fs/promises'
import { existsSync } from 'node:fs'
import { homedir } from 'node:os'
import { dirname, join, resolve, sep } from 'node:path'
import { fileURLToPath } from 'node:url'

export interface WebStepOutcome {
  name: string
  status: 'passed' | 'failed' | 'error'
  ms: number
  error: string | null
}

export interface WebOutcome {
  status: 'passed' | 'failed' | 'error' | 'canceled'
  steps: WebStepOutcome[]
  error: string | null
  artifacts: string[]
  durationMs: number
  browser: string
}

export interface WebSpawnSpecLike {
  signal?: AbortSignal
  argv: readonly string[]
  cwd: string
  stdio: unknown
  graceMs: number
}

export interface WebSpawnHandleLike {
  done: Promise<{ exitCode: number | null }>
  collected: {
    stdout?: { text: string }
    stderr?: { text: string }
  }
}

export type WebSpawnFn = (spec: WebSpawnSpecLike) => WebSpawnHandleLike

export interface RunWebOptions {
  script: string
  baseUrl: string
  variables: Record<string, string>
  headless: boolean
  timeoutMs: number
  runId: string
  spawn: WebSpawnFn
  resolveExecutable: (command: string) => Promise<string>
  signal?: AbortSignal
}

const RUN_ID_RE = /^RUN-\d{3,}$/
const FILE_RE = /^[A-Za-z0-9._\-\/]+$/

export function artifactsRoot(): string {
  return process.env.QA_ARTIFACTS_DIR || join(homedir(), '.cache', 'dsh-qa-suite', 'artifacts')
}

/** dist/host/index.js → 仓库根目录（bundle 内 import.meta.url 指向产物位置）。 */
export function pluginRoot(): string {
  const here = dirname(fileURLToPath(import.meta.url))
  return resolve(here, '..', '..')
}

function runnerPath(): string {
  return join(pluginRoot(), 'dist', 'runner', 'web.cjs')
}

/** 把一次 Web 运行的结果与证据搬进持久目录，返回相对 run 目录的证据列表。 */
async function collectArtifacts(jobDir: string, runId: string, declared: string[]): Promise<string[]> {
  const targetDir = join(artifactsRoot(), 'runs', runId)
  await mkdir(targetDir, { recursive: true })
  const saved: string[] = []
  for (const item of declared) {
    if (!FILE_RE.test(item) || item.includes('..')) continue
    const source = join(jobDir, item)
    if (!existsSync(source)) continue
    const destination = join(targetDir, item)
    await mkdir(dirname(destination), { recursive: true })
    await cp(source, destination, { force: true })
    saved.push(item)
  }
  return saved
}

/** 解析 /qa/api/artifacts/<runId>/<file...>；越界返回 null。 */
export function resolveArtifact(runId: string, pathPart: string): string | null {
  if (!RUN_ID_RE.test(runId)) return null
  if (!pathPart || !FILE_RE.test(pathPart) || pathPart.includes('..')) return null
  const base = join(artifactsRoot(), 'runs', runId)
  const target = resolve(base, pathPart)
  if (target !== base && !target.startsWith(base + sep)) return null
  return existsSync(target) ? target : null
}

/** 执行一个 Web 脚本任务；失败也会返回结构化结果（不抛错）。 */
export async function runWebScript(options: RunWebOptions): Promise<WebOutcome> {
  const startedAt = Date.now()
  const jobDir = join(artifactsRoot(), 'jobs', `job-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`)
  await mkdir(jobDir, { recursive: true })
  const jobPath = join(jobDir, 'job.json')
  await writeFile(
    jobPath,
    JSON.stringify({
      script: options.script,
      baseUrl: options.baseUrl,
      variables: options.variables,
      headless: options.headless,
      timeoutMs: options.timeoutMs,
      outDir: jobDir,
    }),
    'utf8',
  )

  try {
    const nodeExe = await options.resolveExecutable('node')
    const handle = options.spawn({
      signal: options.signal,
      argv: [nodeExe, runnerPath(), jobPath],
      cwd: pluginRoot(),
      stdio: {
        stdin: 'ignore',
        stdout: { maxBytes: 64 * 1024 },
        stderr: { maxBytes: 64 * 1024 },
      },
      graceMs: 5000,
    })
    const outcome = await handle.done
    if (options.signal?.aborted) {
      return { status: 'canceled', steps: [], error: '执行已取消', artifacts: [], durationMs: Date.now() - startedAt, browser: 'unknown' }
    }
    const resultPath = join(jobDir, 'result.json')

    if (!existsSync(resultPath)) {
      const stderr = handle.collected?.stderr?.text?.slice(-2000) ?? ''
      const stdout = handle.collected?.stdout?.text?.slice(-1000) ?? ''
      return {
        status: 'error',
        steps: [],
        error: `runner 未产出结果（exit=${String(outcome.exitCode)}）${stderr || stdout ? `：${stderr || stdout}` : ''}`,
        artifacts: [],
        durationMs: Date.now() - startedAt,
        browser: 'unknown',
      }
    }

    const raw = JSON.parse(await readFile(resultPath, 'utf8')) as WebOutcome
    const saved = await collectArtifacts(jobDir, options.runId, raw.artifacts ?? [])
    return { ...raw, artifacts: saved }
  } catch (error) {
    return {
      status: 'error',
      steps: [],
      error: error instanceof Error ? error.message : String(error),
      artifacts: [],
      durationMs: Date.now() - startedAt,
      browser: 'unknown',
    }
  } finally {
    await rm(jobDir, { recursive: true, force: true }).catch(() => undefined)
  }
}
