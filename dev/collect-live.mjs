import { execFile } from 'node:child_process'
import { makeRunner } from '../src/core/runner.js'
import { makeCollector } from '../src/core/collector.js'

const run = makeRunner(execFile)
const collector = makeCollector({ run })

const tally = (list, key) => list.reduce((acc, x) => ((acc[key(x)] = (acc[key(x)] ?? 0) + 1), acc), {})

for (const pass of ['cold', 'warm']) {
  const callsBefore = collector.state.calls
  const started = performance.now()
  await collector.round('full')
  const ms = Math.round(performance.now() - started)
  const { snapshot, stats } = collector.build()
  const bytes = Buffer.byteLength(JSON.stringify(snapshot))
  console.log(`\n== ${pass} full round: ${ms} ms, ${collector.state.calls - callsBefore} CLI calls`)
  console.log('phase', snapshot.phase, '| errors', JSON.stringify(snapshot.errors), '| truncated', snapshot.truncated)
  console.log('totals', JSON.stringify(snapshot.totals))
  console.log('nodes by kind', JSON.stringify(tally(snapshot.nodes, (n) => n.kind)))
  console.log('nodes by state', JSON.stringify(tally(snapshot.nodes, (n) => n.state)))
  console.log('groups', snapshot.groups.length, JSON.stringify(tally(snapshot.groups, (g) => g.kind)))
  const treeEdges = snapshot.nodes.filter((n) => n.parent).length
  const dispatchTree = snapshot.nodes.filter((n) => n.edge).length
  console.log('tree edges', treeEdges, '(of which item→workspace dispatch', dispatchTree + ')')
  console.log('extra links by kind', JSON.stringify(tally(snapshot.links, (l) => l.kind)))
  console.log('messages', stats.messages, '| self loops dropped', stats.selfLoops)
  console.log('message ends matched / total, by side:kind')
  for (const [key, s] of Object.entries(stats.ends).sort()) {
    console.log(`  ${key.padEnd(20)} ${String(s.matched).padStart(3)} / ${String(s.total).padEnd(3)} ${Math.round((100 * s.matched) / s.total)}%  ${JSON.stringify(s.via)}`)
  }
  console.log('payload dispatch vs exact terminal match: agree', stats.payloadAgrees, 'disagree', stats.payloadDisagrees)
  console.log('distinct unknown addresses per unknown node', JSON.stringify(stats.unknownAddresses))
  console.log('worker-show cached', Object.keys(collector.state.workers).length, '| states', JSON.stringify(tally(Object.values(collector.state.workers), (w) => w.state)))
  console.log('runs', Object.keys(collector.state.runsAt).length, '| with coordinator', Object.values(collector.state.runCoordinators).filter(Boolean).length)
  console.log('snapshot bytes', bytes, `(${(bytes / 1024).toFixed(1)} KiB)`)
  console.log('last ms per command', JSON.stringify(collector.state.timings))
}

const fastStart = performance.now()
await collector.round('fast')
console.log(`\n== fast round (worktree ps only): ${Math.round(performance.now() - fastStart)} ms`)

const { createWorker } = await import('../src/worker.js')
const posted = []
const statusCalls = []
const fakeOrca = {
  host: {
    call: async (method, params) => {
      if (method === 'statusBar.update') statusCalls.push(params)
      if (method === 'workspace.list') return { workspaces: [], truncated: false }
      return { ok: true }
    }
  },
  events: { on: () => {} },
  panels: { handle: () => {}, post: (event, payload) => posted.push(Buffer.byteLength(JSON.stringify(payload))) },
  commands: { register: () => {} },
  log: () => {}
}
const worker = createWorker(fakeOrca, { autostart: false })
const wStart = performance.now()
await worker.cycle('full')
const last = statusCalls[statusCalls.length - 1]
console.log(`\n== worker.cycle('full') with the real CLI: ${Math.round(performance.now() - wStart)} ms`)
console.log('posts', posted.length, '| bytes of each post', JSON.stringify(posted))
console.log('status bar text has', last ? `${(last.text.match(/\d+/g) ?? []).join('/')} (numbers), tone ${last.tone}` : 'no update')
worker.stop()

const { commands } = await import('../src/core/commands.js')
const runOf = new Map()
for (const id of Object.keys(collector.state.workers)) {
  const r = await run(commands.workerShow(id))
  if (r.ok && typeof r.result.runId === 'string') runOf.set(id, r.result.runId)
}
const chatOfDispatch = new Map()
for (const bot of Object.values(collector.state.items)) for (const item of bot.items) for (const l of item.links) if (l.ref && item.chatId) chatOfDispatch.set(l.ref, item.chatId)
const chatsOfRun = new Map()
for (const [d, r] of runOf) if (chatOfDispatch.has(d)) chatsOfRun.set(r, (chatsOfRun.get(r) ?? new Set()).add(chatOfDispatch.get(d)))
const chatIds = new Set(Object.values(collector.state.chats).flat().map((c) => c.id))
let toRun = 0
let inferred = 0
for (const m of collector.state.messages ?? []) {
  if (!m.to || !m.to.startsWith('run:')) continue
  toRun++
  const set = chatsOfRun.get(m.to.slice(4))
  if (set && set.size === 1 && chatIds.has([...set][0])) inferred++
}
console.log(`\n== inference only (not drawn): to:run ends that run→dispatch→item→chat would map to one chat: ${inferred} / ${toRun}`)
