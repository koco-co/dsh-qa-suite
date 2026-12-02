/**
 * Client render smoke test (no browser, no DOM).
 *
 * Loads the built `dist/client/client.js` module through a fake ModuleLoader,
 * applies it to a fake client context, captures the registered page and renders
 * it with React's server renderer. This catches module-evaluation and
 * render-path mistakes without needing the authenticated DSH web GUI.
 *
 * Run: pnpm build && node scripts/smoke-client.mjs
 */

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

let dictionaries
let page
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
      registeredSlots.push(meta)
      if (meta.name === 'main') page = component
      return () => {}
    },
  },
}

for (const key of exports.inject) if (!ctx[key]) throw new Error(`missing injected service: ${key}`)

exports.apply(ctx)

if (registeredSlots.length !== 2) {
  throw new Error(`expected 2 slot registrations, got ${JSON.stringify(registeredSlots)}`)
}
const sidebar = registeredSlots.find((meta) => meta.name === 'sidebar.panellist')
if (!sidebar || sidebar.id !== 'qa-suite' || sidebar.order !== 20) {
  throw new Error(`unexpected sidebar registration: ${JSON.stringify(sidebar)}`)
}
if (typeof sidebar.label !== 'function') throw new Error('sidebar label must be a thunk')

const label = sidebar.label()
if (label !== 'AI 测试平台') throw new Error(`unexpected sidebar label: ${label}`)

if (!page) throw new Error('main panel component was not registered')

const html = renderToStaticMarkup(React.createElement(page, { t: ctx.locale.bind() }))

for (const expected of ['AI 测试平台', '概览', '知识库', '测试点', '用例', '接口', '环境', '运行', 'v0.2.0-dev · M2']) {
  if (!html.includes(expected)) throw new Error(`rendered HTML is missing ${JSON.stringify(expected)}`)
}

console.log('client smoke ok')
console.log(`module id: ${captured.id}`)
console.log(`slots: ${registeredSlots.map((meta) => meta.name === 'main' ? `main:${meta.key}` : `sidebar:${meta.id}`).join(', ')}`)
console.log(`sidebar label: ${label}`)
console.log(`rendered bytes: ${html.length}`)
