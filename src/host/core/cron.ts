/** 定时调度（v1.2.1）：5 段 cron 表达式解析与下一次触发时间计算。 */

const CRON_RANGES: Array<[number, number]> = [
  [0, 59],
  [0, 23],
  [1, 31],
  [1, 12],
  [0, 6],
]

function expandCronRange(part: string, min: number, max: number): [number, number] {
  if (part === '*') return [min, max]
  const range = /^(\d+)(?:-(\d+))?$/.exec(part)
  if (!range) throw new Error(`cron 字段不合法：${part}`)
  const from = Number(range[1])
  const to = range[2] === undefined ? from : Number(range[2])
  if (from < min || to > max || from > to) throw new Error(`cron 数值超出范围（${min}-${max}）：${part}`)
  return [from, to]
}

function parseCronField(text: string, min: number, max: number): Set<number> {
  const values = new Set<number>()
  for (const part of text.split(',')) {
    const stepMatch = /^(\*|\d+(?:-\d+)?)\/(\d+)$/.exec(part)
    if (stepMatch) {
      const step = Number(stepMatch[2])
      if (!Number.isInteger(step) || step <= 0) throw new Error(`cron 步长不合法：${part}`)
      const [from, to] = expandCronRange(stepMatch[1], min, max)
      for (let value = from; value <= to; value += step) values.add(value)
      continue
    }
    const [from, to] = expandCronRange(part, min, max)
    for (let value = from; value <= to; value += 1) values.add(value)
  }
  return values
}

/** 计算严格晚于 from 的下一个匹配时间（本地时区，最多向后搜索一年）。 */
export function cronNext(cron: string, from: Date = new Date()): Date {
  const parts = cron.trim().split(/\s+/)
  if (parts.length !== 5) throw new Error(`cron 表达式需要 5 段（分 时 日 月 周）：${cron}`)
  const sets = parts.map((part, index) => parseCronField(part, CRON_RANGES[index][0], CRON_RANGES[index][1]))
  const cursor = new Date(from.getTime())
  cursor.setSeconds(0, 0)
  cursor.setMinutes(cursor.getMinutes() + 1)
  for (let index = 0; index < 527_040; index += 1) {
    if (
      sets[0].has(cursor.getMinutes()) &&
      sets[1].has(cursor.getHours()) &&
      sets[2].has(cursor.getDate()) &&
      sets[3].has(cursor.getMonth() + 1) &&
      sets[4].has(cursor.getDay())
    ) {
      return new Date(cursor)
    }
    cursor.setMinutes(cursor.getMinutes() + 1)
  }
  throw new Error(`cron 表达式在未来一年内没有可执行时间：${cron}`)
}
