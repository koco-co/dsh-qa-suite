/**
 * qa_suite 存储域定义（host 侧唯一真相，M1）。
 *
 * 表与 docs/architecture/data-model.md §5 一一对应；M0 的 smoke 表保留用于
 * 安装/存储自检。域版本 5：新增功能测试 functionmodules/businessrules 表与
 * TestCase.moduleId/review，兼容读取 v1–v4 数据。
 */

import { z } from 'zod'
import {
  businessRuleSchema,
  docSchema,
  environmentSchema,
  functionModuleSchema,
  interfaceSchema,
  projectSchema,
  runSchema,
  scenarioSchema,
  testCaseSchema,
  testPointSchema,
} from '../shared/entities.js'

export const smokeSchema = z.object({
  id: z.string(),
  at: z.string(),
  note: z.string(),
})

export const settingSchema = z.object({
  key: z.string(),
  value: z.unknown(),
})

export const domainSpec = {
  name: 'qa_suite',
  version: 5,
  compatibleVersions: [1, 2, 3, 4],
  layout: 'per-record' as const,
  tables: {
    projects: { valueSchema: projectSchema },
    docs: { valueSchema: docSchema },
    testpoints: { valueSchema: testPointSchema },
    cases: { valueSchema: testCaseSchema },
    functionmodules: { valueSchema: functionModuleSchema },
    businessrules: { valueSchema: businessRuleSchema },
    interfaces: { valueSchema: interfaceSchema },
    environments: { valueSchema: environmentSchema },
    runs: { valueSchema: runSchema },
    scenarios: { valueSchema: scenarioSchema },
    settings: { valueSchema: settingSchema },
    smoke: { valueSchema: smokeSchema },
  },
}

// 存储域表名受宿主校验（DSH UNIT_NAME_RE：小写字母开头，后接小写字母/数字/下划线）；
// 启动即校验，避免运行时才暴露。
const TABLE_NAME_RE = /^[a-z][a-z0-9_]*$/
for (const tableName of Object.keys(domainSpec.tables)) {
  if (!TABLE_NAME_RE.test(tableName)) {
    throw new Error(`存储表名不合法（需小写字母开头、只含小写字母与数字）：${tableName}`)
  }
}
