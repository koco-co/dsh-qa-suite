/**
 * 构建脚本：src → dist。
 *
 * - host：esbuild 打包为单文件 ESM（node:*、yaml、ajv、playwright-core、mysql2、pg 外部化）。
 * - client：esbuild 打包为单文件 IIFE（避免顶层 lexical 声明污染 combo 脚本作用域；
 *   React 仍由 ModuleLoader factory 内 require('react') 提供，不打进产物）。
 */

import { build } from 'esbuild'
import { rm } from 'node:fs/promises'

const root = new URL('..', import.meta.url)
const abs = (p) => new URL(p, root).pathname

await rm(abs('dist'), { recursive: true, force: true })

await build({
  entryPoints: [abs('src/client/client.tsx')],
  outfile: abs('dist/client/client.js'),
  bundle: true,
  format: 'iife',
  target: 'es2022',
  external: ['react', 'react-dom'],
  jsx: 'transform',
  jsxFactory: 'React.createElement',
  jsxFragment: 'React.Fragment',
  legalComments: 'none',
  logLevel: 'warning',
})

for (const entry of ['index', 'preset-agent']) {
  await build({
    entryPoints: [abs(`src/host/${entry}.ts`)],
    outfile: abs(`dist/host/${entry}.js`),
    bundle: true,
    platform: 'node',
    format: 'esm',
    target: 'node22',
    external: ['node:*', 'yaml', 'ajv', 'playwright-core', 'mysql2', 'mysql2/promise', 'pg'],
    legalComments: 'none',
    logLevel: 'warning',
  })
}

// runner：独立子进程，CJS 产物（脚本内使用 require 加载用户脚本，且需在 node 下运行）。
await build({
  entryPoints: [abs('src/runner/web-runner.ts')],
  outfile: abs('dist/runner/web.cjs'),
  bundle: true,
  platform: 'node',
  format: 'cjs',
  target: 'node22',
  external: ['playwright-core', 'esbuild', 'node:*'],
  legalComments: 'none',
  logLevel: 'warning',
})

console.log('build ok: dist/host/{index,preset-agent}.js, dist/client/client.js, dist/runner/web.cjs')
