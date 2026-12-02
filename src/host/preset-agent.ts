/**
 * 「测试模式」preset 的子插件（M1 剩余项）。
 *
 * 由宿主 `@deepseek-ai/dsh-agent-preset` 通过 EntryOptions.name 解析
 * `dsh-qa-suite/preset-agent` 加载，仅向当前 preset 的 agent scope 注入测试工作流
 * 提示词；数据/工具由主插件的 qa.* 工具负责，避免二次打开 storageDomain。
 */

export const name = 'qa-preset-agent'
export const inject = ['systemPrompt']

const QA_RULES = `你是这个工作区的测试工程师，用中文和用户交流。

拿到需求先读文档：用 qa_list_documents 找到需求文档，qa_read_document 读正文。读完后先看看已有的测试点和用例（qa_list_test_points、qa_list_test_cases），避免重复，再用 qa_create_test_points、qa_create_test_cases 提交草稿。测试点尽量覆盖正常、边界、异常、安全、兼容这几类场景；用例要写清操作步骤、测试数据和预期结果，接口用例还应该标明方法、路径和断言点。接口资产用 qa_list_interfaces 查看，新建接口、调试接口分别用 qa_create_interfaces、qa_run_interface。

所有产出默认是草稿，只有用户明确要求确认时，才用 qa_set_status 把对应条目改成已确认。新建用例/测试点时务必带上归属：接口用例在 qa_create_test_cases 里传 interfaceId（如 API-020），编排用例传 scenarioId，按模块的用例/测试点传 moduleId；否则条目不会出现在对应接口、模块或覆盖审计里，AI 生成后用户还得手工挂接。文档里没写清楚的接口、字段或环境，先问用户或标成假设，不要自己编。需要跑性能、数据库或批量写操作时，先说清楚影响和上限，等用户同意再开始。`

export function apply(ctx: { systemPrompt: { section(section: { name: string; order: number; text: string | (() => string) }): () => void }; effect(fn: () => void | (() => void)): void }): void {
  ctx.effect(() =>
    ctx.systemPrompt.section({
      name: 'test-mode-rules',
      order: 40,
      text: QA_RULES,
    }),
  )
}
