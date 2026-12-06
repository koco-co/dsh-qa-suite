/**
 * dsh-testpilot APP 自动化模块（设备管理、脚本、业务流程、套件、回归、报告、覆盖率、设备工作台、环境与模拟、快速开始）。
 *
 * 业务域已拆分为 ./app/ 下的子模块，本文件仅负责组合对外导出的页面组件。
 */
import type { ClientKit } from '../kit.js'
import { createAppAssetsSection } from './app/assets.js'
import { createAppOverviewSection } from './app/overview.js'
import { createAppWorkbenchSection } from './app/workbench.js'
import { createAppSimulatorSection } from './app/simulator.js'

export function createAppModule(kit: ClientKit) {
  return {
    ...createAppAssetsSection(kit),
    ...createAppOverviewSection(kit),
    ...createAppWorkbenchSection(kit),
    ...createAppSimulatorSection(kit),
  }
}
