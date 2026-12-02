/**
 * 构建脚本（M1 起）：src → dist。
 *
 * - host：esbuild 打包为单文件 ESM（node:* 外部化，zod 打进产物；yaml/ajv 也外部化，
 *   由 repo 的 node_modules 提供，避免 CJS 动态 require 在 ESM 里失败）。
 * - client：只做 TS/TSX 转译、不打包（ModuleLoader factory 里通过 require('react')
 *   取运行时 React，保持单文件产物）。
 */

import { build } from 'esbuild'
import { rm } from 'node:fs/promises'

const root = new URL('..', import.meta.url)
const abs = (p) => new URL(p, root).pathname

await rm(abs('dist'), { recursive: true, force: true })

await build({
  entryPoints: [abs('src/client/client.tsx')],
  outfile: abs('dist/client/client.js'),
  bundle: false,
  format: 'esm',
  target: 'es2022',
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
    external: ['node:*', 'yaml', 'ajv'],
    legalComments: 'none',
    logLevel: 'warning',
  })
}

console.log('build ok: dist/host/{index,preset-agent}.js, dist/client/client.js')
