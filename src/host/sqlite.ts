/**
 * 数据库测试（v1.4）：本机 SQLite 只读访问。
 *
 * 通过系统 `sqlite3` CLI 的 `-readonly` 模式执行查询，不引入原生模块，
 * 也不允许连接远程数据库（MySQL/PostgreSQL 推迟到后续版本）。
 */
import { execFile } from 'node:child_process'
import { existsSync, openSync, readSync, closeSync, statSync } from 'node:fs'
import { homedir } from 'node:os'
import { isAbsolute, resolve } from 'node:path'
import { promisify } from 'node:util'

const execFileAsync = promisify(execFile)

/** 允许用环境变量覆盖 sqlite3 路径（默认取 PATH 里的 sqlite3）。 */
const SQLITE_BIN = process.env.QA_SUITE_SQLITE3?.trim() || 'sqlite3'

export const MAX_QUERY_ROWS = 200
const MAX_OUTPUT_BYTES = 8_000_000
const QUERY_TIMEOUT_MS = 10_000

/** 展开 `~`，相对路径按当前工作目录解析。 */
export function expandPath(raw: string): string {
  const trimmed = raw.trim()
  if (trimmed === '~') return homedir()
  if (trimmed.startsWith('~/')) return `${homedir()}/${trimmed.slice(2)}`
  return isAbsolute(trimmed) ? trimmed : resolve(trimmed)
}

/** 校验数据库文件存在且确实是 SQLite（读取文件头 16 字节）。 */
export function checkSqliteFile(rawPath: string): string {
  const full = expandPath(rawPath)
  if (!existsSync(full)) throw new Error(`数据库文件不存在：${full}`)
  const stat = statSync(full)
  if (!stat.isFile()) throw new Error(`路径不是文件：${full}`)
  if (stat.size < 100) throw new Error(`文件太小，不是有效的 SQLite 数据库：${full}`)
  const buffer = Buffer.alloc(16)
  const fd = openSync(full, 'r')
  try {
    readSync(fd, buffer, 0, 16, 0)
  } finally {
    closeSync(fd)
  }
  if (buffer.toString('utf8') !== 'SQLite format 3\u0000') {
    throw new Error(`文件不是 SQLite 数据库（文件头不匹配）：${full}`)
  }
  return full
}

export interface SqlResult {
  rows: Array<Record<string, unknown>>
  rowCount: number
  ms: number
  sql: string
}

/** 执行只读查询；-readonly 由 sqlite3 CLI 强制，写操作会被拒绝。 */
export async function runSqlite(filePath: string, sql: string, limit = 100): Promise<SqlResult> {
  const started = Date.now()
  let stdout = ''
  try {
    const result = await execFileAsync(SQLITE_BIN, ['-readonly', '-json', filePath, sql], {
      timeout: QUERY_TIMEOUT_MS,
      maxBuffer: MAX_OUTPUT_BYTES,
    })
    stdout = result.stdout
  } catch (error) {
    const err = error as { killed?: boolean; stderr?: string; message?: string; code?: string | number }
    if (err.code === 'ENOENT') throw new Error('未找到 sqlite3 命令：请确认本机已安装 SQLite CLI（macOS 自带）')
    if (err.killed) throw new Error(`查询超时（${QUERY_TIMEOUT_MS}ms）`)
    const message = String(err.stderr ?? '').trim() || String(err.message ?? '')
    throw new Error(message.replace(/^Error:\s*/i, '') || 'SQL 执行失败')
  }
  const text = stdout.trim()
  let rows: Array<Record<string, unknown>> = []
  if (text.length > 0) {
    try {
      const parsed = JSON.parse(text) as unknown
      rows = Array.isArray(parsed) ? (parsed as Array<Record<string, unknown>>) : []
    } catch {
      throw new Error('SQL 返回内容无法解析为 JSON 行')
    }
  }
  return { rows: rows.slice(0, limit), rowCount: rows.length, ms: Date.now() - started, sql }
}

const TABLE_NAME_QUERY =
  "SELECT name, type FROM sqlite_master WHERE type IN ('table','view') AND name NOT LIKE 'sqlite_%' ORDER BY type, name"

export async function listSqliteTables(filePath: string): Promise<{ tables: Array<{ name: string; type: string }> }> {
  const result = await runSqlite(filePath, TABLE_NAME_QUERY, MAX_QUERY_ROWS)
  const tables = result.rows
    .map((row) => ({ name: String(row.name ?? ''), type: String(row.type ?? 'table') }))
    .filter((row) => row.name.length > 0)
  if (tables.length === 0) throw new Error('数据库中没有任何表')
  return { tables }
}

const quoteIdentifier = (name: string): string => `"${name.replace(/"/g, '""')}"`

export async function describeSqliteTable(
  filePath: string,
  table: string,
): Promise<{ name: string; columns: Array<Record<string, unknown>>; rows: Array<Record<string, unknown>>; rowCount: number }> {
  const { tables } = await listSqliteTables(filePath)
  const found = tables.find((item) => item.name === table)
  if (!found) throw new Error(`表不存在：${table}`)
  const quoted = quoteIdentifier(found.name)
  const info = await runSqlite(filePath, `PRAGMA table_info(${quoted})`, 200)
  const sample = await runSqlite(filePath, `SELECT * FROM ${quoted} LIMIT 5`, 5)
  const count = await runSqlite(filePath, `SELECT COUNT(*) AS total FROM ${quoted}`, 1)
  return {
    name: found.name,
    columns: info.rows,
    rows: sample.rows,
    rowCount: Number(count.rows[0]?.total ?? 0),
  }
}

const READONLY_PREFIX = /^(select|with|explain|pragma)\b/i

/** 只读 SQL 守卫：只允许查询类语句、单条语句。 */
export function assertReadOnlySql(sql: string): void {
  const stripped = sql
    .replace(/^\s*(--[^\n]*\n\s*)+/, '')
    .replace(/^\s*\/\*[\s\S]*?\*\/\s*/, '')
    .trim()
  if (!READONLY_PREFIX.test(stripped)) {
    throw new Error('只允许只读查询（SELECT / WITH / EXPLAIN / PRAGMA）')
  }
  const semicolons = (stripped.match(/;/g) ?? []).length
  if (semicolons > 1 || (semicolons === 1 && !/;\s*$/.test(stripped))) {
    throw new Error('只支持单条 SQL 语句')
  }
}
