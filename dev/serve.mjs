import { createServer } from 'node:http'
import { readFile } from 'node:fs/promises'
import { extname, join, normalize, sep } from 'node:path'
import { fileURLToPath } from 'node:url'
import { makeLive } from './live.mjs'
import { sampleCli } from './sample.mjs'

const root = fileURLToPath(new URL('..', import.meta.url))
const args = process.argv.slice(2)
const port = Number(args.find((a) => /^\d+$/.test(a)) ?? 4178)
const sample = args.includes('--sample') ? sampleCli() : null
const live = sample ? await makeLive(root, port, sample.spawn) : args.includes('--live') ? await makeLive(root, port) : null
const home = live ? '/dev/whiteboard.html' : '/dev/preview.html'
const types = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.json': 'application/json', '.png': 'image/png', '.svg': 'image/svg+xml' }

createServer(async (req, res) => {
  const url = new URL(req.url ?? '/', 'http://127.0.0.1')
  if (sample && url.pathname === '/sample') {
    if (url.searchParams.has('set')) sample.set(JSON.parse(url.searchParams.get('set')))
    return res.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify({ calls: sample.calls, recorded: live.recorded }))
  }
  if (url.pathname.startsWith('/live/')) {
    if (live) await live.answer(req, res, url)
    else res.writeHead(404).end('start with --live or --sample')
    return
  }
  const path = normalize(join(root, decodeURIComponent(url.pathname === '/' ? home : url.pathname)))
  if (!path.startsWith(root.endsWith(sep) ? root : root + sep) || path.includes(`${sep}.git${sep}`)) {
    res.writeHead(403).end('no')
    return
  }
  try {
    const body = await readFile(path)
    res.writeHead(200, { 'content-type': types[extname(path)] ?? 'application/octet-stream', 'cache-control': 'no-store' }).end(body)
  } catch {
    res.writeHead(404).end('not found')
  }
}).listen(port, '127.0.0.1', () => console.log(`preview: http://127.0.0.1:${port}${home}`))
