import { test } from 'node:test'
import assert from 'node:assert/strict'
import { cp, mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { createWorker, EVENT_COALESCE_MS, STATUS_ITEM } from '../src/worker.js'
import { answer, fakeCli, T_CHECKOUT } from './fixtures.js'

const NOW = 1_765_000_000_000

function setup(opts = {}) {
  let now = NOW
  let cli = fakeCli({ now: NOW, ...(opts.cliOpts ?? {}) })
  const handlers = {}
  const events = {}
  const commands = {}
  const posts = []
  const logs = []
  const calls = []
  const execs = []
  let activePs = 0
  let maxActivePs = 0
  const timeouts = []
  const listed = [
    { id: 'wl-home', path: '/Users/me/.orca/bots/helper/', kind: 'folder', name: 'x', branch: null, hostId: 'local' },
    { id: 'wl-checkout', path: '/Users/me/ws/checkout-typo', kind: 'worktree', name: 'x', branch: 'b', hostId: 'local' },
    { id: 'wl-api', path: '/Users/me/ws/agent-api', kind: 'worktree', name: 'x', branch: 'b', hostId: 'local' },
    { id: 'repo1::/Users/me/ws/home-redesign', path: '/Users/me/ws/home-redesign', kind: 'worktree', name: 'x', branch: 'b', hostId: 'local' }
  ]
  const orca = {
    host: {
      call: async (method, params) => {
        calls.push({ method, params })
        if (method === 'workspace.list') return { workspaces: listed, truncated: false }
        if (method === 'terminal.list') return { terminals: params.workspaceId === 'wl-api' ? [{ id: 'term_66666666-6666-4666-8666-666666666666' }] : [{ id: 'other' }], truncated: false }
        if (method === 'terminal.focus') return { focused: true }
        if (method === 'workspace.open') return { opened: true }
        if (method === 'statusBar.update') return { ok: true }
        throw Object.assign(new Error('unknown'), { code: 'unknown_method' })
      }
    },
    events: { on: (e, h) => (events[e] = h) },
    panels: {
      handle: (n, h) => (handlers[n] = h),
      post: (event, payload) => posts.push({ event, payload })
    },
    commands: { register: (id, h) => (commands[id] = h) },
    log: (m) => logs.push(m)
  }
  const execFile = (_file, args, _o, cb) => {
    execs.push(args)
    const isPs = args[0] === 'worktree'
    if (isPs) maxActivePs = Math.max(maxActivePs, ++activePs)
    setImmediate(() => {
      if (isPs) activePs--
      const a = answer(cli, args, { fail: opts.fail })
      cb(a.ok ? null : { code: 1 }, JSON.stringify(a))
    })
  }
  const timers = {
    setInterval: (() => 1),
    clearInterval: (() => {}),
    setTimeout: ((fn, ms) => (timeouts.push({ fn, ms }), timeouts.length)),
    clearTimeout: (() => {})
  }
  const worker = (opts.createWorker ?? createWorker)(orca, { execFile, now: () => now, timers, autostart: false })
  return {
    worker,
    handlers,
    events,
    commands,
    posts,
    logs,
    calls,
    execs,
    timeouts,
    get maxActivePs() {
      return maxActivePs
    },
    advance: (ms) => (now += ms),
    setCli: (o) => (cli = fakeCli({ now: NOW, ...o }))
  }
}

test('first answer is a loading snapshot; after a round the panel gets one post, and none when nothing changed', async () => {
  const t = setup()
  const first = await t.handlers['fleet.hello']()
  assert.equal(first.phase, 'loading')
  await t.worker.cycle('full')
  const snapshots = t.posts.filter((p) => p.event === 'fleet.snapshot')
  assert.ok(snapshots.length >= 1)
  const last = snapshots[snapshots.length - 1].payload
  assert.equal(last.phase, 'ok')
  const before = t.posts.length
  t.advance(6000)
  await t.worker.cycle('full')
  await t.worker.cycle('fast')
  assert.equal(t.posts.length, before, 'same data, no push')
  t.setCli({ checkoutWorking: false })
  await t.worker.cycle('fast')
  assert.equal(t.posts.length, before + 1, 'a change is pushed')
  const hello = await t.handlers['fleet.hello']()
  assert.equal(hello.phase, 'ok')
})

test('status bar: "N running · N waiting", warning tone while something waits, updated only on change', async () => {
  const t = setup()
  await t.worker.cycle('full')
  const updates = t.calls.filter((c) => c.method === 'statusBar.update')
  const last = updates[updates.length - 1].params
  assert.equal(last.id, STATUS_ITEM)
  assert.equal(last.text, '3 running · 2 waiting')
  assert.equal(last.tone, 'warning')
  const count = updates.length
  await t.worker.cycle('full')
  assert.equal(t.calls.filter((c) => c.method === 'statusBar.update').length, count)
  t.setCli({ checkoutWorking: false, homeNeedsYou: false })
  await t.worker.cycle('full')
  const after = t.calls.filter((c) => c.method === 'statusBar.update').pop()?.params
  assert.equal(after.text, '2 running · 1 waiting')
})

test('status bar says it cannot read when worktree ps fails', async () => {
  const t = setup({ fail: { 'worktree ps': 'runtime_unavailable' } })
  await t.worker.cycle('status')
  const last = t.calls.filter((c) => c.method === 'statusBar.update').pop()?.params
  assert.equal(last.tone, 'danger')
  assert.match(last.tooltip, /worktree ps runtime_unavailable/)
})

test('only one round runs at a time; a request during a round runs right after it', async () => {
  const t = setup()
  const a = t.worker.cycle('full')
  const b = t.worker.cycle('full')
  await b
  assert.equal(t.execs.filter((x) => x[0] === 'worktree').length, 1)
  await a
  await new Promise((r) => setTimeout(r, 50))
  while (t.worker.busy) await new Promise((r) => setTimeout(r, 10))
  assert.equal(t.execs.filter((x) => x[0] === 'worktree').length, 2)
  assert.equal(t.maxActivePs, 1)
})

test('events within 150 ms become one refetch', async () => {
  const t = setup()
  const payload = { workspaceId: 'w', paneKey: 'tab-c:pane-1', terminalId: 'T-1', state: 'working', receivedAt: 1 }
  t.events['agent.status.changed'](payload)
  t.events['agent.status.changed']({ ...payload, state: 'done' })
  t.events['workspace.created']({ workspaceId: 'w', kind: 'worktree', path: '/x', branch: 'b' })
  assert.equal(t.timeouts.length, 1)
  assert.equal(t.timeouts[0].ms, EVENT_COALESCE_MS)
  t.timeouts[0].fn()
  while (t.worker.busy) await new Promise((r) => setTimeout(r, 5))
  assert.deepEqual(
    t.execs.map((x) => x.slice(0, 2).join(' ')),
    ['worktree ps', 'bot list', 'bot item']
  )
  assert.equal(t.worker.terminalByPane.get('tab-c:pane-1'), 'T-1')
  assert.equal(t.logs.filter((l) => l.startsWith('first agent.status.changed')).length, 1)
})

test('schedule: panel open → ps every second, everything every 5 s; closed → status every 10 s', async () => {
  const t = setup()
  const kinds = () => t.execs.map((x) => x.slice(0, 2).join(' '))
  const settle = async () => {
    await new Promise((r) => setTimeout(r, 0))
    while (t.worker.busy) await new Promise((r) => setTimeout(r, 5))
  }
  t.worker.tick()
  await settle()
  assert.ok(kinds().includes('bot item') && !kinds().includes('orchestration inbox'))
  t.execs.length = 0
  t.advance(5000)
  t.worker.tick()
  await settle()
  assert.equal(t.execs.length, 0)
  t.advance(5000)
  t.worker.tick()
  await settle()
  assert.ok(t.execs.length > 0)
  t.execs.length = 0
  await t.handlers['fleet.ping']()
  t.worker.tick()
  await settle()
  assert.ok(kinds().includes('orchestration inbox'))
  t.execs.length = 0
  t.advance(1000)
  t.worker.tick()
  await settle()
  assert.deepEqual(kinds(), ['worktree ps'])
  t.execs.length = 0
  t.advance(9000)
  t.worker.tick()
  await settle()
  assert.ok(!kinds().includes('orchestration inbox'))
})

test('open: only a node id is accepted; paths and workspace ids come from the worker', async () => {
  const t = setup()
  await t.worker.cycle('full')
  const snap = (t.worker.current).snapshot
  const node = (kind, title) => snap.nodes.find((n) => n.kind === kind && n.title.startsWith(title))

  for (const bad of [null, 'w1', { id: '../../etc' }, { id: 5 }, { id: 'w'.repeat(60) }, { path: '/Users/me/ws/checkout-typo' }]) {
    const r = await t.handlers['fleet.open'](bad)
    assert.equal(r.ok, false)
  }
  assert.equal(t.calls.filter((c) => c.method === 'workspace.open').length, 0)

  const ws = node('workspace', 'Cart typo')
  const r1 = await t.handlers['fleet.open']({ id: ws.id, path: '/etc', workspaceId: 'evil' })
  assert.deepEqual(r1, { ok: true, how: 'workspace' })
  assert.deepEqual(t.calls.filter((c) => c.method === 'workspace.open').pop()?.params, { workspaceId: 'wl-checkout' })

  await t.handlers['fleet.open']({ id: node('item', '#31').id })
  assert.deepEqual(t.calls.filter((c) => c.method === 'workspace.open').pop()?.params, { workspaceId: 'wl-home' })

  const codex = node('agent', 'Codex')
  const r2 = await t.handlers['fleet.open']({ id: codex.id })
  assert.deepEqual(r2, { ok: true, how: 'terminal-by-address' })
  assert.deepEqual(t.calls.filter((c) => c.method === 'terminal.focus').pop()?.params, { terminalId: 'term_66666666-6666-4666-8666-666666666666' })

  t.events['agent.status.changed']({ workspaceId: null, paneKey: 'tab-c:pane-1', terminalId: 'T-typo', state: 'working', receivedAt: 1 })
  const typo = node('agent', 'Claude · Fix typo')
  const r3 = await t.handlers['fleet.open']({ id: typo.id })
  assert.deepEqual(r3, { ok: true, how: 'terminal-from-event' })

  const blocked = node('agent', 'Claude · Redesign')
  const r4 = await t.handlers['fleet.open']({ id: blocked.id })
  assert.deepEqual(r4, { ok: true, how: 'workspace' })

  const wait = snap.nodes.find((n) => n.kind === 'wait' && n.parent === blocked.id)
  await t.handlers['fleet.open']({ id: wait.id })
  assert.deepEqual(t.calls.filter((c) => c.method === 'workspace.open').pop()?.params, { workspaceId: 'wl-home' })

  assert.equal((await t.handlers['fleet.open']({ id: node('pr', '#412').id })).ok, false)
  assert.equal((await t.handlers['fleet.open']({ id: 'u-term' })).ok, false)
})

test('the status bar command runs exactly `orca plugin open local.fleet-flow --panel fleet-flow`', async () => {
  const t = setup()
  const r = await t.commands['fleet-flow.show']()
  assert.equal(r, undefined)
  assert.deepEqual(t.execs.pop(), ['plugin', 'open', 'local.fleet-flow', '--panel', 'fleet-flow', '--json'])
})

test('Open Board uses only the key of its installed copy', async (t) => {
  const temp = await mkdtemp(join(tmpdir(), 'fleet flow-'))
  t.after(() => rm(temp, { recursive: true, force: true }))
  const hash = 'ab'.repeat(32)
  for (const [folder, expected] of [
    [`plugins/Example-Team.fleet-flow/${hash}`, 'Example-Team.fleet-flow'],
    [`plugins/example-team.fleet-flow/${hash}`, 'example-team.fleet-flow'],
    [`plugins/example.other/${hash}`, 'local.fleet-flow'],
    [`plugins/--flag.fleet-flow/${hash}`, 'local.fleet-flow'],
    [`plugins/example.fleet-flow/${hash.slice(1)}`, 'local.fleet-flow'],
    [`plugins/example.fleet-flow/${hash}g`, 'local.fleet-flow'],
    [`checkout/example.fleet-flow/${hash}`, 'local.fleet-flow']
  ]) {
    const root = join(temp, folder)
    await cp(new URL('../src/', import.meta.url), join(root, 'src'), { recursive: true })
    await cp(new URL('../package.json', import.meta.url), join(root, 'package.json'))
    const worker = await import(pathToFileURL(join(root, 'src/worker.js')))
    const { isAllowed } = await import(pathToFileURL(join(root, 'src/core/commands.js')))
    const instance = setup({ createWorker: worker.createWorker })
    assert.equal(await instance.commands['fleet-flow.show'](), undefined)
    assert.deepEqual(instance.execs, [['plugin', 'open', expected, '--panel', 'fleet-flow', '--json']])
    assert.equal(isAllowed(['plugin', 'open', 'elsewhere.fleet-flow', '--panel', 'fleet-flow', '--json']), false)
  }
})

test('nothing the CLI said beyond the allowed fields reaches posts, logs, the status bar or answers', async () => {
  const t = setup()
  await t.worker.cycle('full')
  t.events['agent.status.changed']({ workspaceId: null, paneKey: 'p', state: 'working', receivedAt: 1 })
  await t.handlers['fleet.open']({ id: 'u-term' })
  const everything = JSON.stringify({ posts: t.posts, logs: t.logs, calls: t.calls, hello: await t.handlers['fleet.hello']() })
  assert.ok(!everything.includes('SECRET_'), everything.match(/SECRET_[A-Za-z_0-9:-]+/g)?.join(', '))
  assert.ok(t.logs.some((l) => /^workspace\.list \d+ rows; CLI \d+ rows; matched by path \d+; of those, id equals worktreeId \d+$/.test(l)), t.logs.join('\n'))
})

test('ping carries a version: it goes up only when the picture changes, and hello returns the same number', async () => {
  const t = setup()
  await t.worker.cycle('full')
  const first = await t.handlers['fleet.ping']()
  assert.equal(first.ok, true)
  assert.equal(typeof first.seq, 'number')
  assert.equal((await t.handlers['fleet.hello']()).seq, first.seq)
  assert.equal(t.posts.at(-1)?.payload.seq, first.seq)
  await t.worker.cycle('full')
  assert.equal((await t.handlers['fleet.ping']()).seq, first.seq, 'nothing changed')
  t.setCli({ checkoutWorking: false })
  await t.worker.cycle('full')
  const next = await t.handlers['fleet.ping']()
  assert.equal(next.seq, first.seq + 1)
  assert.equal((await t.handlers['fleet.hello']()).seq, next.seq)
})

test('a typed message is refused for a chat that waits for an answer, and mail shows who sent it', async () => {
  const t = setup()
  await t.worker.cycle('full')
  const { nodes } = t.worker.current.snapshot
  const { targets } = t.worker.current
  const key = '0a1b2c3d-0000-4000-8000-000000000001'
  const waiting = nodes.find((n) => n.state === 'waiting' && targets.get(n.id)?.session)
  assert.deepEqual(await t.handlers['fleet.say']({ id: waiting.id, key, text: 'Yes' }), { ok: false, reason: 'failed', code: 'asking' })
  assert.equal(t.execs.filter((args) => args[1] === 'send').length, 0)
  const running = nodes.find((n) => n.kind === 'agent' && n.state === 'running' && targets.get(n.id)?.session)
  assert.equal((await t.handlers['fleet.say']({ id: running.id, key, text: 'Go on' })).ok, true)
  assert.equal(t.execs.filter((args) => args[1] === 'send').length, 1)
  const { talks } = await t.handlers['fleet.talks']({ cards: [{ id: running.id, rev: '' }] })
  const mail = talks[0].talk.entries.find((e) => e.kind === 'mail')
  assert.equal(mail.from, nodes.find((n) => n.kind === 'bot').title)
  assert.ok(t.worker.current.senderOf(T_CHECKOUT))
  assert.equal(t.worker.current.senderOf('structworker_nobody'), null)
})

test('hello hands over the questions the worker holds only when the board asks for them', async () => {
  const t = setup()
  await t.worker.cycle('full')
  const { nodes } = await t.handlers['fleet.hello']()
  const { id } = nodes.find((n) => n.title.startsWith('#31'))
  assert.deepEqual((await t.handlers['fleet.hello']({ asks: true })).asks, {})
  const read = await t.handlers['fleet.ask']({ id })
  assert.equal(read.state, 'open')
  assert.deepEqual((await t.handlers['fleet.hello']({ asks: true })).asks, { [id]: read })
  assert.equal('asks' in (await t.handlers['fleet.hello']()), false)
  assert.ok(!JSON.stringify(t.posts).includes(read.ask.questions[0].options[0].label))
})

test('the sidebar asks for a question the worker already read, and it is not read again until it changes', async () => {
  const t = setup()
  await t.worker.cycle('full')
  const { id } = t.worker.current.snapshot.nodes.find((n) => n.title.startsWith('#31'))
  const shows = () => t.execs.filter((args) => args.slice(0, 3).join(' ') === 'bot item show').length
  const first = await t.handlers['fleet.ask']({ id, reuse: true })
  const once = shows()
  assert.ok(once > 0)
  t.advance(60_000)
  assert.deepEqual(await t.handlers['fleet.ask']({ id, reuse: true }), first)
  assert.equal(shows(), once)
  await t.handlers['fleet.ask']({ id })
  assert.ok(shows() > once)
})

test('two pages that answer one question send once, and the other page is told', async () => {
  const t = setup()
  await t.worker.cycle('full')
  const ask = () => t.worker.current.snapshot.nodes.find((n) => n.title.startsWith('#31'))
  const { id } = ask()
  await t.handlers['fleet.ask']({ id })
  const before = t.posts.length
  const picks = (option) => ({ id, event: 'e31', picks: [{ options: [option], other: '' }] })
  const [a, b] = await Promise.all([t.handlers['fleet.answer'](picks(0)), t.handlers['fleet.answer'](picks(1))])
  assert.equal(t.execs.filter((args) => args[1] === 'send').length, 1)
  assert.deepEqual([a.state, b.state, b.said], ['sent', 'sent', a.said])
  assert.equal(ask().ask.state, 'sent')
  assert.equal(t.posts.length, before + 1)
  assert.ok(!JSON.stringify(t.posts).includes(a.said[0]))
})

test('every board in view is asked, one that shows the card is enough, and a ping repeats only what is still open', async () => {
  const t = setup()
  await t.worker.cycle('full')
  const [one, two] = t.worker.current.snapshot.nodes.filter((n) => n.kind === 'workspace').map((n) => n.id)
  const side = { panel: { id: 'p1', surface: 'panel' } }
  const board = (id) => ({ panel: { id, surface: 'editor' } })
  const ping = (id) => t.handlers['fleet.ping']({ visible: true }, board(id))
  const asked = () => t.posts.filter((p) => p.event === 'fleet.focus')
  const opened = () => t.calls.filter((c) => c.method === 'workspace.open').length
  ping('e1')
  ping('e2')
  const first = t.handlers['fleet.open']({ id: one }, side)
  assert.equal(asked().length, 2)
  const { n } = asked()[0].payload
  assert.deepEqual([ping('e1').focus, ping('e2').focus, ping('e3').focus], [{ id: one, n }, { id: one, n }, undefined])
  t.handlers['fleet.shown']({ n, shown: false }, board('e1'))
  assert.deepEqual([ping('e1').focus, ping('e2').focus], [undefined, { id: one, n }])
  t.handlers['fleet.shown']({ n, shown: true }, board('e2'))
  assert.deepEqual(await first, { ok: true, how: 'board' })
  assert.deepEqual([ping('e2').focus, opened()], [undefined, 0])
  const second = t.handlers['fleet.open']({ id: two }, side)
  const next = asked().at(-1).payload.n
  t.handlers['fleet.shown']({ n: next, shown: true }, board('e1'))
  assert.equal((await second).how, 'board')
  assert.deepEqual([ping('e1').focus, ping('e2').focus], [undefined, { id: two, n: next }])
  const third = t.handlers['fleet.open']({ id: one }, side)
  const last = asked().at(-1).payload.n
  for (const id of ['e1', 'e2', 'e3']) t.handlers['fleet.shown']({ n: last, shown: false }, board(id))
  assert.equal((await third).how, 'workspace')
  assert.deepEqual([ping('e1').focus, opened()], [undefined, 1])
  const silent = t.handlers['fleet.open']({ id: two }, side)
  t.timeouts.at(-1).fn()
  assert.equal((await silent).how, 'workspace')
  assert.deepEqual([ping('e1').focus, opened()], [undefined, 2])
})

test('a click in the sidebar goes to a board in view first, and "Answer in Orca" goes straight to Orca', async () => {
  const t = setup()
  await t.worker.cycle('full')
  const { id } = t.worker.current.snapshot.nodes.find((n) => n.kind === 'workspace')
  const side = { panel: { id: 'p1', surface: 'panel' } }
  t.handlers['fleet.ping']({ visible: true }, { panel: { id: 'e1', surface: 'editor' } })
  const click = t.handlers['fleet.open']({ id }, side)
  const { n } = t.posts.find((p) => p.event === 'fleet.focus').payload
  t.handlers['fleet.shown']({ n, shown: true })
  assert.deepEqual(await click, { ok: true, how: 'board' })
  assert.equal((await t.handlers['fleet.open']({ id }, side)).how, 'workspace')
  assert.equal((await t.handlers['fleet.open']({ id, direct: true }, side)).how, 'workspace')
  assert.equal(t.posts.filter((p) => p.event === 'fleet.focus').length, 1)
})
