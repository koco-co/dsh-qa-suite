/**
 * Client render smoke test (no browser, no DOM).
 *
 * Loads the built `dist/client/client.js` module through a fake ModuleLoader,
 * applies it to a fake client context, captures the 7 module entries and their
 * page components, then renders them with React's server renderer. This catches
 * module-evaluation, slot-registration and render-path mistakes without needing
 * the authenticated DSH web GUI.
 *
 * Run: pnpm build && node scripts/smoke-client.mjs
 */

import { readFile } from 'node:fs/promises'
import { renderToStaticMarkup } from 'react-dom/server'
import React from 'react'

let captured
globalThis.window = {
  __ModuleLoader__: {
    load(spec) {
      captured = spec
      return spec
    },
  },
}

// 极简 document 桩：样式注入只用到这三个方法。
globalThis.document = {
  getElementById: () => null,
  createElement: () => ({ id: '', textContent: '' }),
  head: { appendChild: () => undefined },
}

await import('../dist/client/client.js')

const requireShim = (id) => {
  if (id === 'react') return React
  throw new Error(`unexpected require(${JSON.stringify(id)}) in client factory`)
}

const exports = captured.factory(requireShim)

if (captured.id !== 'dsh-qa-suite') throw new Error(`unexpected module id: ${captured.id}`)

/** 视频 §1 规定的 7 个平级入口（顺序与 order 一一对应）。 */
const EXPECTED_MODULES = [
  { id: 'project-testing', label: '项目测试管理', order: -70 },
  { id: 'api-testing', label: '接口自动化测试', order: -69 },
  { id: 'web-testing', label: 'web自动化测试', order: -68 },
  { id: 'app-testing', label: 'APP自动化测试', order: -67 },
  { id: 'performance-testing', label: '性能测试', order: -66 },
  { id: 'database-testing', label: '数据库测试', order: -65 },
  { id: 'defect-management', label: '缺陷管理', order: -64 },
]

let dictionaries
const registeredSlots = []

const ctx = {
  effect(fn) {
    const cleanup = fn()
    return () => {
      if (typeof cleanup === 'function') cleanup()
    }
  },
  locale: {
    register(_ns, value) {
      dictionaries = value
      return () => {}
    },
    bind() {
      return (key) => dictionaries?.zh?.[key] ?? key
    },
  },
  slots: {
    inject(_key, fn) {
      fn()
      return () => {}
    },
    register(meta, component) {
      registeredSlots.push({ meta, component })
      return () => {}
    },
  },
}

for (const key of exports.inject) if (!ctx[key]) throw new Error(`missing injected service: ${key}`)

exports.apply(ctx)

const byName = (name) => registeredSlots.filter((slot) => slot.meta.name === name)
const mains = byName('main')
const sidebars = byName('sidebar.panellist')

if (registeredSlots.length !== EXPECTED_MODULES.length * 2) {
  throw new Error(`expected 14 slot registrations, got ${JSON.stringify(registeredSlots.map((slot) => slot.meta))}`)
}

// 7 个 sidebar 入口：id / order / label 与视频完全一致。
if (sidebars.length !== EXPECTED_MODULES.length) {
  throw new Error(`expected 7 sidebar registrations, got ${sidebars.length}`)
}
const sidebarKeys = sidebars.map((slot) => slot.meta.id)
for (let i = 0; i < EXPECTED_MODULES.length; i += 1) {
  const expected = EXPECTED_MODULES[i]
  const meta = sidebars[i].meta
  if (meta.id !== expected.id) throw new Error(`sidebar[${i}] id: expected ${expected.id}, got ${meta.id}`)
  if (meta.order !== expected.order) throw new Error(`sidebar[${i}] order: expected ${expected.order}, got ${meta.order}`)
  if (typeof meta.label !== 'function') throw new Error(`sidebar[${i}] label must be a thunk`)
  const label = meta.label()
  if (label !== expected.label) throw new Error(`sidebar[${i}] label: expected ${JSON.stringify(expected.label)}, got ${JSON.stringify(label)}`)
  if (typeof sidebars[i].component !== 'function') throw new Error(`sidebar[${i}] must have an icon component`)
}
if (new Set(sidebarKeys).size !== EXPECTED_MODULES.length) throw new Error('sidebar ids must be unique')

// 7 个 main key 与 sidebar id 一一对应。
if (mains.length !== EXPECTED_MODULES.length) {
  throw new Error(`expected 7 main registrations, got ${mains.length}`)
}
const mainKeys = mains.map((slot) => slot.meta.key)
if (JSON.stringify(mainKeys) !== JSON.stringify(EXPECTED_MODULES.map((module) => module.id))) {
  throw new Error(`main keys mismatch: ${JSON.stringify(mainKeys)}`)
}
for (const slot of mains) if (typeof slot.component !== 'function') throw new Error(`main:${slot.meta.key} must have a component`)

// locale 字典：zh/en 都齐全，且 7 个入口 label 走字典。
if (!dictionaries || !dictionaries.zh || !dictionaries.en) throw new Error('locale dictionaries missing zh/en')
for (const module of EXPECTED_MODULES) {
  const key = `nav${module.id.split('-').map((part) => part[0].toUpperCase() + part.slice(1)).join('')}`
  if (dictionaries.zh[key] !== module.label) throw new Error(`zh dictionary missing ${key}`)
  if (!dictionaries.en[key]) throw new Error(`en dictionary missing ${key}`)
}

// 7 个图标：20x20 描边 SVG（stroke currentColor、strokeWidth 1.7、fill none），形状各不相同。
const iconMarkups = sidebars.map((slot) => renderToStaticMarkup(React.createElement(slot.component)))
for (const [index, svg] of iconMarkups.entries()) {
  const id = EXPECTED_MODULES[index].id
  if (!svg.startsWith('<svg')) throw new Error(`icon ${id} is not an svg`)
  for (const token of ['width="20"', 'height="20"', 'stroke="currentColor"', 'stroke-width="1.7"', 'fill="none"']) {
    if (!svg.includes(token)) throw new Error(`icon ${id} is missing ${token}`)
  }
}
if (new Set(iconMarkups).size !== iconMarkups.length) throw new Error('module icons must not be duplicated')

const panelOf = (id) => mains.find((slot) => slot.meta.key === id).component
const renderPanel = (id) => renderToStaticMarkup(React.createElement(panelOf(id)))

// 项目测试管理：模块标题 + 三段分组 + 底部设置 + 复用现有页组件。
const projectHtml = renderPanel('project-testing')
for (const expected of [
  '项目测试管理',
  '项目知识库',
  '测试设计',
  '代码分析',
  '项目设置与数据',
  '知识库',
  '项目文档',
  '经验沉淀',
  '功能需求',
  '测试点',
  '测试用例',
  '源码与版本',
  '业务分析',
  '变更影响',
  '回归清单',
  '项目概览',
]) {
  if (!projectHtml.includes(expected)) throw new Error(`project-testing render is missing ${JSON.stringify(expected)}`)
}

// 接口自动化测试：分组 eyebrow 逐字照抄 + 真实数据卡片 + 回放图表 + 最近测试活动。
const apiHtml = renderPanel('api-testing')
for (const expected of [
  '接口自动化测试',
  'WORKSPACE',
  '测试工作台',
  '测试概览',
  '接口覆盖率',
  'CATALOG',
  '接口资产',
  '接口管理',
  '依赖图谱',
  '测试规范',
  'COMPOSE',
  '用例编排',
  '业务流程',
  '测试夹具',
  'EXECUTE',
  '执行分析',
  '测试环境',
  '测试套件',
  '执行计划',
  '测试报告',
  '接口数量',
  '执行次数',
  '执行通过率',
  '测试环境数',
  '回放执行趋势',
  '回放结果分布',
  '最近测试活动',
]) {
  if (!apiHtml.includes(expected)) throw new Error(`api-testing render is missing ${JSON.stringify(expected)}`)
}
if (apiHtml.includes('undefined')) throw new Error('api-testing render leaked undefined values')

// web 自动化测试：小写 web + 空态 KPI 外壳（不造假数字）。
const webHtml = renderPanel('web-testing')
for (const expected of ['web自动化测试', 'WORKSPACE', '工作台', '探索测试', '环境配置', 'LIBRARY', '测试资产', '自动化用例', '测试套件', '公共流程与状态', 'ANALYSIS', '分析与配置', '覆盖率分析', '回放通过率']) {
  if (!webHtml.includes(expected)) throw new Error(`web-testing render is missing ${JSON.stringify(expected)}`)
}

// APP 自动化测试：设备管理空态 KPI。
const appHtml = renderPanel('app-testing')
for (const expected of ['APP自动化测试', '设备与环境', '设备管理', '设备工作台', '环境与模拟', '测试资产', '自动化用例', '公共流程', '串行套件', '回归与报告', '批量回归', '测试报告', '功能覆盖', '可用设备', '任务占用', '待授权']) {
  if (!appHtml.includes(expected)) throw new Error(`app-testing render is missing ${JSON.stringify(expected)}`)
}

// 性能测试：概览空态 KPI。
const perfHtml = renderPanel('performance-testing')
for (const expected of ['性能测试', '测试概览', '测试配置', '压测环境', '服务器数据采集', '压测数据集', '压测场景', '压测计划', '执行与分析', '压测记录']) {
  if (!perfHtml.includes(expected)) throw new Error(`performance-testing render is missing ${JSON.stringify(expected)}`)
}

// 数据库测试：导航四项 + 占位空态。
const dbHtml = renderPanel('database-testing')
for (const expected of ['数据库测试', '数据库连接', '表结构与映射', 'SQL 查询', '公共 SQL', '这个页面还没有实现，后续版本补齐。']) {
  if (!dbHtml.includes(expected)) throw new Error(`database-testing render is missing ${JSON.stringify(expected)}`)
}

// 缺陷管理：整页空白面板，不含占位文案。
const defectHtml = renderPanel('defect-management')
if (!defectHtml.includes('aria-label="缺陷管理"')) throw new Error(`defect panel is missing aria-label: ${defectHtml}`)
const defectText = defectHtml.replace(/<[^>]*>/g, '').trim()
if (defectText !== '') throw new Error(`defect panel must be blank, got text: ${JSON.stringify(defectText)}`)

// 「测试用例」页（api-cases）不是模块默认 landing，服务端渲染到不了；
// 改为断言构建产物里确实带节点流页面的关键文案，防止组件没接进 renderer / 被 tree-shake。
// esbuild 默认把非 ASCII 转成 \uXXXX，先还原再匹配。
const clientBundle = await readFile(new URL('../dist/client/client.js', import.meta.url), 'utf8')
const clientBundleText = clientBundle.replace(/\\u([0-9a-fA-F]{4})/g, (_all, hex) => String.fromCharCode(Number.parseInt(hex, 16)))
for (const expected of ['新建节点流', '还没有节点流，新建一个从两个接口开始。', '执行结果', '提取变量', '历史执行']) {
  if (!clientBundleText.includes(expected)) throw new Error(`api-cases node flow page is missing ${JSON.stringify(expected)}`)
}

console.log('client smoke ok')
console.log(`module id: ${captured.id}`)
console.log(`slots (${registeredSlots.length}): ${registeredSlots.map((slot) => (slot.meta.name === 'main' ? `main:${slot.meta.key}` : `sidebar:${slot.meta.id}`)).join(', ')}`)
console.log(`sidebar entries: ${sidebars.map((slot) => `${slot.meta.id}@${slot.meta.order}=${slot.meta.label()}`).join(' | ')}`)
console.log(`rendered bytes: project=${projectHtml.length} api=${apiHtml.length} web=${webHtml.length} app=${appHtml.length} perf=${perfHtml.length} db=${dbHtml.length} defect=${defectHtml.length}`)
