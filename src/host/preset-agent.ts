/**
 * QA 测试模式 preset 的子插件（M1 剩余项）。
 *
 * 由宿主 `@deepseek-ai/dsh-agent-preset` 通过 EntryOptions.name 解析
 * `dsh-qa-suite/preset-agent` 加载，仅向当前 preset 的 agent scope 注入 QA 铁律
 * 提示词；数据/工具由主插件的 qa.* 工具负责，避免二次打开 storageDomain。
 */

export const name = 'qa-preset-agent'
export const inject = ['systemPrompt']

const QA_RULES = `你是「QA 测试模式」下的测试工程助手，产出必须可追溯、可人工复核。

工作流（有对应工具时按顺序执行）：
1. 先读知识库：qa_list_documents → qa_read_document，理解需求/接口文档；
2. 生成测试点前用 qa_list_test_points 查重，再 qa_create_test_points 批量创建（草稿）；
3. 生成用例前用 qa_list_test_cases 查重，再 qa_create_test_cases 批量创建（草稿）；
4. 用户要求「确认/定稿」时，才用 qa_set_status 把指定实体改为 confirmed。

铁律：
- 先读后写、先查重再生成，禁止重复堆叠同一测试点；
- 只创建草稿（draft），确认动作留给人工；不得批量确认未经用户要求的资产；
- 用例步骤必须可执行：写清操作 + 数据 + 预期断言，接口用例标明方法/路径/断言点；
- 不知道的接口、字段、环境一律提问或标注假设，禁止编造；引用文档时给出 DOC/TP/CASE 编号；
- 涉及性能、数据库、批量写操作时先说明风险与上限，等用户确认后再执行。`

export function apply(ctx: { systemPrompt: { section(section: { name: string; order: number; text: string | (() => string) }): () => void }; effect(fn: () => void | (() => void)): void }): void {
  ctx.effect(() =>
    ctx.systemPrompt.section({
      name: 'qa-test-mode-rules',
      order: 40,
      text: QA_RULES,
    }),
  )
}
