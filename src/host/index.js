/**
 * qa-suite host half.
 *
 * M0 scope: prove the bundle loads in DSH, the storage domain opens, and a
 * loopback-only HTTP API answers. The React workbench lives in
 * `src/client/client.js`; later milestones add the runner, background jobs,
 * LLM calls and QA tools on top of this seam.
 */

import { randomBytes, timingSafeEqual } from 'node:crypto'
import z from 'zod'

export const name = 'qa-suite'
export const inject = ['webServer', 'storageDomain']

const VERSION = '0.0.0-m0'
const DOMAIN = 'qa_suite'
const ROUTE_PREFIX = '/qa/api'

/**
 * Storage domain spec (ADR-0004: DSH `storageDomain` JSON per-record is the
 * single source of truth; SQLite is deferred).
 *
 * Written as a plain literal rather than `defineDomain`/`domainTable` so the
 * bundle depends only on `zod`; the two helpers only validate and box this
 * exact shape, and this file deliberately avoids importing DSH internals that
 * a linked install would have to resolve from the repository.
 */
const domainSpec = {
  name: DOMAIN,
  version: 1,
  layout: 'per-record',
  tables: {
    projects: {
      valueSchema: z.object({
        id: z.string().min(1),
        name: z.string().min(1),
        key: z.string().regex(/^[A-Z][A-Z0-9]{1,7}$/),
        createdAt: z.string().min(1),
        updatedAt: z.string().min(1),
      }),
    },
    smoke: {
      valueSchema: z.object({
        id: z.string().min(1),
        at: z.string().min(1),
        note: z.string(),
      }),
    },
  },
}

export function apply(ctx) {
  /** Local API token (ADR-0012). Only handed out over loopback. */
  const token = randomBytes(24).toString('hex')

  let domain
  let openError
  const opening = ctx.storageDomain.open(domainSpec).then(
    (opened) => {
      domain = opened
      return opened
    },
    (error) => {
      openError = error
      throw error
    },
  )
  // Health and the smoke endpoint await this promise; an open failure is
  // reported as data, not thrown at activation time (a broken storage backend
  // must not take the whole client panel down).
  opening.catch(() => {})

  ctx.effect(() => {
    let disposed = false
    void opening.then(
      (opened) => {
        if (disposed) void opened.close()
      },
      () => {},
    )
    return () => {
      disposed = true
      if (domain) void domain.close()
    }
  }, 'qa-suite: storage domain')

  ctx.webServer.register({
    kind: 'prefix',
    path: ROUTE_PREFIX,
    handler: (req, res) => {
      void handle(req, res)
    },
  })

  async function handle(req, res) {
    const url = new URL(req.url ?? '/', 'http://localhost')
    const path = url.pathname.slice(ROUTE_PREFIX.length)

    try {
      if (req.method === 'GET' && path === '/bootstrap') {
        if (!isLoopback(req)) {
          return send(res, 403, { ok: false, error: 'loopback only' })
        }
        return send(res, 200, { token })
      }

      if (req.method === 'GET' && path === '/health') {
        return send(res, 200, health())
      }

      if (req.method === 'POST' && path === '/smoke') {
        if (!isLoopback(req) || !authorized(req)) {
          return send(res, 403, { ok: false, error: 'forbidden' })
        }
        await opening
        const table = domain.table('smoke')
        const at = new Date().toISOString()
        const record = {
          id: `smoke-${Date.now()}-${randomBytes(3).toString('hex')}`,
          at,
          note: 'M0 storage smoke',
        }
        await table.put(record.id, record)
        return send(res, 200, { ok: true, total: table.size, record })
      }

      if (req.method === 'GET' && (path === '' || path === '/')) {
        return send(res, 200, {
          ok: true,
          name,
          version: VERSION,
          routes: [
            { method: 'GET', path: `${ROUTE_PREFIX}/bootstrap` },
            { method: 'GET', path: `${ROUTE_PREFIX}/health` },
            { method: 'POST', path: `${ROUTE_PREFIX}/smoke` },
          ],
        })
      }

      return send(res, 404, { ok: false, error: 'not found' })
    } catch (error) {
      return send(res, 500, {
        ok: false,
        error: error instanceof Error ? error.message : String(error),
      })
    }
  }

  function health() {
    const state = openError ? 'error' : domain ? 'open' : 'opening'
    const tables = domain
      ? {
          projects: domain.table('projects').size,
          smoke: domain.table('smoke').size,
        }
      : {}
    return {
      ok: !openError,
      name,
      version: VERSION,
      time: new Date().toISOString(),
      storage: {
        domain: DOMAIN,
        layout: domainSpec.layout,
        state,
        tables,
        error: openError ? String(openError?.message ?? openError) : undefined,
      },
    }
  }

  function authorized(req) {
    const raw = req.headers['x-qa-token']
    const value = Array.isArray(raw) ? raw[0] : raw
    if (typeof value !== 'string') return false
    const supplied = Buffer.from(value)
    const expected = Buffer.from(token)
    return supplied.length === expected.length && timingSafeEqual(supplied, expected)
  }
}

function send(res, status, body) {
  const payload = JSON.stringify(body)
  res.writeHead(status, {
    'content-type': 'application/json; charset=utf-8',
    'content-length': Buffer.byteLength(payload),
    'cache-control': 'no-store',
  })
  res.end(payload)
}

/** True only for peers on this machine's loopback interface. */
function isLoopback(req) {
  const address = req.socket?.remoteAddress ?? ''
  return address === '127.0.0.1' || address === '::1' || address === '::ffff:127.0.0.1'
}
