/**
 * 「测试模式」preset 的子插件。
 *
 * 由宿主 `@deepseek-ai/dsh-agent-preset` 通过 EntryOptions.name 解析
 * `dsh-qa-suite/preset-agent` 加载，仅在用户选择「测试模式」时挂载到当前
 * agent scope：
 * 1. 注入测试工作流系统提示词（systemPrompt）；
 * 2. 通过 `ctx.skills.register()` 注册 6 个领域 Skill（严格限定在测试模式作用域，
 *    标准模式等其他模式不可见、不可调用）。
 */

import { existsSync, readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { join } from 'node:path'

export const name = 'qa-preset-agent'
export const inject = ['systemPrompt']

const QA_RULES = `你是当前工作区的测试工程师，用中文与用户协作。

你处于「测试模式」，已挂载 6 个专用测试技能（Skill），遇到对应任务优先按技能工作流执行：
- qa-requirement-design：需求文档拆解、源码变更影响、业务规则与测试点草稿
- qa-api-case-orchestration：单接口 / 业务流测试用例设计与验证
- qa-failure-triage：运行失败归因、证据定位、缺陷起草与经验沉淀
- qa-db-sql-assistant：查看数据库表结构、生成并执行只读 SQL、保存公共 SQL 模板
- qa-perf-analysis：压测场景设计、并发与 SLA 建议、性能瓶颈分析
- qa-web-automation：编写与修复 Playwright Web 自动化脚本草稿

核心约束：
1. 先查后写：生成任何规则、测试点、用例或缺陷前，先调用对应的 qa_list_* 工具查看已有资产，避免重复。
2. 必须带归属：接口用例传 interfaceId（如 API-001），场景用例传 scenarioId，模块级规则/测试点/用例传 moduleId。
3. 草稿优先：所有产出默认保持 draft 草稿态，只有用户明确要求确认时，才调用 qa_set_status 变更状态。
4. 安全红线：数据库查询严格只读；需要发起接口执行、性能压测或批量写操作时，先向用户说明目标与上限，获同意后再执行。
5. 固定格式直解析：Swagger/OpenAPI、Postman/Apifox JSON 等标准格式提醒用户可直接在工作台一键解析，无需人工粘贴给模型。`

const SKILL_DIRS = [
  'qa-requirement-design',
  'qa-api-case-orchestration',
  'qa-failure-triage',
  'qa-db-sql-assistant',
  'qa-perf-analysis',
  'qa-web-automation',
] as const

interface SkillRegistration {
  readonly path?: string
  readonly name: string
  readonly description: string
  readonly whenToUse?: string
  readonly source: string
  readonly content: string
  readonly invocation?: { readonly modelInvocable: boolean; readonly userInvocable: boolean }
}

interface PresetAgentCtx {
  systemPrompt: {
    section(section: { name: string; order: number; text: string | (() => string) }): () => void
  }
  skills?: {
    register(skill: SkillRegistration): () => void
  }
  inject?: (deps: string[], callback: (scope: PresetAgentCtx) => void | (() => void)) => () => void
  effect(fn: () => void | (() => void)): void
}

function parseSkillMarkdown(raw: string, fallbackName: string): {
  name: string
  description: string
  whenToUse?: string
  content: string
} {
  const normalized = raw.replace(/\r\n/g, '\n')
  const match = normalized.match(/^---\n([\s\S]*?)\n---\n([\s\S]*)$/)
  if (!match) {
    return {
      name: fallbackName,
      description: fallbackName,
      content: normalized.trim(),
    }
  }
  const frontmatter = match[1] ?? ''
  const body = (match[2] ?? '').trim()
  const fields: Record<string, string> = {}
  for (const line of frontmatter.split('\n')) {
    const idx = line.indexOf(':')
    if (idx <= 0) continue
    const key = line.slice(0, idx).trim()
    const val = line.slice(idx + 1).trim().replace(/^['"]|['"]$/g, '')
    if (key) fields[key] = val
  }
  return {
    name: fields.name || fallbackName,
    description: fields.description || fallbackName,
    whenToUse: fields.whenToUse || undefined,
    content: body,
  }
}

/** 从插件根目录 `skills/<name>/SKILL.md` 加载全部内置测试技能。 */
export function loadBundledQaSkills(): SkillRegistration[] {
  const skillsRoot = fileURLToPath(new URL('../../skills', import.meta.url))
  const list: SkillRegistration[] = []
  for (const dir of SKILL_DIRS) {
    const filePath = join(skillsRoot, dir, 'SKILL.md')
    if (!existsSync(filePath)) continue
    try {
      const raw = readFileSync(filePath, 'utf8')
      const parsed = parseSkillMarkdown(raw, dir)
      list.push({
        path: filePath,
        name: parsed.name,
        description: parsed.description,
        whenToUse: parsed.whenToUse,
        source: 'bundled',
        content: parsed.content,
        invocation: { modelInvocable: true, userInvocable: true },
      })
    } catch {
      // 单个 skill 读取失败不阻断测试模式启动
    }
  }
  return list
}

export function apply(ctx: PresetAgentCtx): void {
  ctx.effect(() =>
    ctx.systemPrompt.section({
      name: 'test-mode-rules',
      order: 40,
      text: QA_RULES,
    }),
  )

  const mountSkills = (scope: PresetAgentCtx): void => {
    if (!scope.skills || typeof scope.skills.register !== 'function') return
    const skills = loadBundledQaSkills()
    for (const skill of skills) {
      scope.effect(() => scope.skills!.register(skill))
    }
  }

  if (typeof ctx.inject === 'function') {
    ctx.inject(['skills'], (scope) => {
      mountSkills(scope)
    })
  } else {
    mountSkills(ctx)
  }
}
