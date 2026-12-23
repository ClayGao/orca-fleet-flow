import { execFile } from 'node:child_process'
import { pathToFileURL } from 'node:url'
import { join } from 'node:path'
import { readOnly } from './guard.mjs'

const NAMES = new Set(['fleet.hello', 'fleet.ping', 'fleet.open', 'fleet.talks', 'fleet.shown', 'fleet.ask', 'fleet.notes', 'fleet.answer', 'fleet.say'])
const MAX_BODY = 64 * 1024

export async function makeLive(root, port, spawn = execFile) {
  const guard = readOnly(spawn)
  const { createWorker } = await import(pathToFileURL(join(root, 'src/worker.js')).href)
  const handlers = new Map()
  const channels = new Map()
  const hosts = new Set([`127.0.0.1:${port}`, `localhost:${port}`])
  const worker = createWorker(
    {
      host: {
        call: async (method) => {
          if (method === 'workspace.list') return { workspaces: [], truncated: false }
          if (method === 'statusBar.update') return { ok: true }
          throw Object.assign(new Error('not in the preview'), { code: 'preview_only' })
        }
      },
      events: { on: () => {} },
      panels: {
        handle: (name, fn) => handlers.set(name, fn),
        post: (event, payload, options = {}) => {
          for (const [id, res] of channels) if (!options.panel || options.panel === id) res.write(`data: ${JSON.stringify({ event, payload })}\n\n`)
        }
      },
      commands: { register: () => {} },
      log: () => {}
    },
    { execFile: guard.execFile }
  )

  async function answer(req, res, url) {
    if (!hosts.has(req.headers.host)) return res.writeHead(403).end('no')
    const surface = url.searchParams.get('surface') === 'editor' ? 'editor' : 'panel'
    const id = url.searchParams.get('id') ?? ''
    if (!/^[a-z0-9]{8,40}$/.test(id)) return res.writeHead(400).end('no')
    if (url.pathname === '/live/events' && req.method === 'GET') {
      res.writeHead(200, { 'content-type': 'text/event-stream', 'cache-control': 'no-store' })
      res.write(': open\n\n')
      channels.set(id, res)
      req.on('close', () => channels.get(id) === res && channels.delete(id))
      return undefined
    }
    if (url.pathname === '/live/recorded' && req.method === 'GET') {
      return res.writeHead(200, { 'content-type': 'application/json', 'cache-control': 'no-store' }).end(JSON.stringify(guard.recorded))
    }
    if (url.pathname !== '/live/request' || req.method !== 'POST' || req.headers['x-fleet-preview'] !== '1') return res.writeHead(403).end('no')
    let body = ''
    for await (const part of req) {
      body += part
      if (body.length > MAX_BODY) return res.writeHead(413).end('no')
    }
    let out
    try {
      const { name, input } = JSON.parse(body)
      if (!NAMES.has(name) || !handlers.has(name)) throw Object.assign(new Error('no handler'), { code: 'unknown_method' })
      out = { ok: true, output: (await handlers.get(name)(input, { panel: { id, surface, contributionId: 'preview' } })) ?? null }
    } catch (error) {
      out = { ok: false, code: typeof error?.code === 'string' ? error.code : 'action_failed' }
    }
    return res.writeHead(200, { 'content-type': 'application/json', 'cache-control': 'no-store' }).end(JSON.stringify(out))
  }
  return { answer, recorded: guard.recorded, stop: worker.stop }
}
