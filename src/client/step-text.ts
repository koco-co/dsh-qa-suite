/**
 * 缺陷复现步骤的展示文本处理：历史数据与自动生成的步骤可能自带「1.」前缀，
 * 在有序列表或台账导出中需先去掉，避免出现「1. 1. …」的重复编号。
 */
export function stripStepNumber(step: string): string {
  return step.replace(/^\s*\d+[.、)]\s+/, '')
}
