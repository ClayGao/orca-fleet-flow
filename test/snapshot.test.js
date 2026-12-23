import { test } from 'node:test'
import assert from 'node:assert/strict'
import { makeCollector, MAX_RUN_PAGES } from '../src/core/collector.js'
import { pickChats, pickItems, pickMessages, pickRunShow, pickRuns, pickWorker, pickWorktrees, pickBots } from '../src/core/pick.js'
import { snapshotKey, statusText } from '../src/core/snapshot.js'
import { clip } from '../src/core/text.js'
import { BOT, D_CHECKOUT, D_GONE, D_HOME, fakeCli, fakeRun, fullWorker, RUN } from './fixtures.js'

const NOW = 1_765_000_000_000

async function collect(opts, runOpts) {
  const cli = fakeCli({ now: NOW, ...opts })
  const collector = makeCollector({ run: fakeRun(() => cli, runOpts), now: () => NOW })
  await collector.round('full')
  return { collector, ...collector.build() }
}

const find = (snapshot, kind, title) => snapshot.nodes.find((n) => n.kind === kind && n.title === title)

test('pickers keep only the allowed fields: no SECRET_ string survives', () => {
  const cli = fakeCli({ now: NOW })
  const picked = [
    pickWorktrees(cli.worktreePs),
    pickBots(cli.botList),
    pickChats(cli.botChats),
    pickItems(cli.botItems),
    ...Object.values(cli.workers).map((w) => pickWorker(fullWorker(w))),
    pickMessages(cli.inbox),
    pickRuns(cli.runList),
    ...Object.values(cli.runShows).map(pickRunShow)
  ]
  const text = JSON.stringify(picked)
  assert.ok(!text.includes('SECRET_'), text.match(/SECRET_[A-Z_0-9a-z:-]+/g)?.join(', '))
  for (const field of ['prompt', 'lastAssistantMessage', 'toolInput', 'preview', 'comment', 'body', 'subject', 'description', 'doneMeans', 'question', 'lastAsked', 'lastSaid', 'objective', 'taskTitle', 'specialty', 'closeNote', 'report']) {
    assert.ok(!text.includes(`"${field}":`), field)
  }
})

test('a worker keeps five fields of the full record, and no terminal once its work is handed on', () => {
  const full = { ...fullWorker({ dispatchId: D_HOME, state: 'working', terminal: 'term_x', workspace: 'repo1::/w', pane: 'tab-a:pane-1' }), currentMonitorState: 'x' }
  assert.deepEqual(pickWorker(full), { dispatchId: D_HOME, state: 'working', workspace: 'repo1::/w', terminal: 'term_x', pane: 'tab-a:pane-1' })
  assert.equal(pickWorker({ ...full, handedOnTo: D_GONE }).terminal, null)
})

test('the snapshot holds no forbidden text, and is small', async () => {
  const { snapshot } = await collect()
  const text = JSON.stringify(snapshot)
  assert.ok(!text.includes('SECRET_'), text.match(/SECRET_[A-Z_0-9a-z:-]+/g)?.join(', '))
  assert.ok(Buffer.byteLength(text) < 100 * 1024)
  assert.ok(!text.includes('/Users/me/'))
})

test('titles are cut to 48 characters', () => {
  const long = '\u4e00\u4e8c\u4e09\u56db\u4e94\u516d\u4e03\u516b\u4e5d\u5341'.repeat(6)
  assert.equal(Array.from(clip(long)).length, 48)
  assert.ok(clip(long).endsWith('…'))
  assert.equal(clip('a\nb\u0007c'), 'a b c')
  assert.equal(clip(42), '')
})

test('nodes: every kind is there, with the right states', async () => {
  const { snapshot } = await collect()
  const kinds = new Set(snapshot.nodes.map((n) => n.kind))
  for (const k of ['bot', 'chat', 'item', 'workspace', 'agent', 'pr', 'wait', 'unknown']) assert.ok(kinds.has(k), k)

  const bot = find(snapshot, 'bot', BOT)
  assert.equal(bot.state, 'running')
  assert.equal(find(snapshot, 'chat', 'Home').state, 'running')
  assert.equal(find(snapshot, 'chat', 'Home').sub, 'using Bash')
  assert.equal(find(snapshot, 'chat', 'Home, last week').state, 'dim')
  assert.equal(find(snapshot, 'item', '#31 Ship the redesign?').state, 'waiting')
  assert.equal(find(snapshot, 'item', '#30 Cart typo fix').state, 'active')
  assert.equal(find(snapshot, 'item', '#30 Cart typo fix').word, 'active')
  assert.equal(find(snapshot, 'item', '#28 Report for next week').state, 'normal')
  assert.equal(find(snapshot, 'item', '#29 Sort feedback from last week').state, 'dim')
  assert.equal(find(snapshot, 'item', '#27 Dropped experiment').state, 'dim')
  assert.equal(find(snapshot, 'workspace', 'Bot scratch area').state, 'dim')
  assert.equal(find(snapshot, 'workspace', 'Cart typo').state, 'running')

  const codex = snapshot.nodes.find((n) => n.kind === 'agent' && n.title.startsWith('Codex'))
  assert.ok(codex)
  assert.equal(codex.state, 'running')
  assert.equal(codex.sub, 'using shell')
  assert.ok(Array.from(codex.title).length <= 48)
  const typo = snapshot.nodes.find((n) => n.kind === 'agent' && n.title === 'Claude · Fix typo')
  assert.equal(typo?.badge, '+2 agents')
  const blocked = snapshot.nodes.find((n) => n.kind === 'agent' && n.title.startsWith('Claude · Redesign'))
  assert.equal(blocked?.state, 'waiting')
  const failed = snapshot.nodes.find((n) => n.kind === 'agent' && n.title === 'Claude · Run payment tests')
  assert.equal(failed?.state, 'failed')

  assert.equal(find(snapshot, 'pr', '#377 Report in the new format').state, 'dim')
  assert.equal(find(snapshot, 'pr', '#412 Fix cart typo').url, 'https://github.com/example/shop/pull/412')
  assert.equal(find(snapshot, 'pr', '#9 Resend webhook').url, undefined)

  const waits = snapshot.nodes.filter((n) => n.kind === 'wait')
  assert.equal(waits.length, 2)
  for (const w of waits) assert.equal(w.title, 'Your call')

  const homeAgents = snapshot.nodes.filter((n) => n.kind === 'agent' && n.parent === find(snapshot, 'workspace', 'Helper home').id)
  assert.deepEqual(homeAgents.map((n) => n.title), ['Claude · Agent with no chat'])
})

test('tree: bot → chat → item → workspace → agent / PR, and bot → workspace when no item links it', async () => {
  const { snapshot } = await collect()
  const byId = new Map(snapshot.nodes.map((n) => [n.id, n]))
  const parentOf = (n) => byId.get(n.parent)
  const bot = find(snapshot, 'bot', BOT)
  const home = find(snapshot, 'chat', 'Home')
  const item30 = find(snapshot, 'item', '#30 Cart typo fix')
  const ws = find(snapshot, 'workspace', 'Cart typo')
  assert.equal(parentOf(home), bot)
  assert.equal(parentOf(item30), home)
  assert.equal(parentOf(ws), item30)
  assert.deepEqual(ws.edge, { text: 'dispatch running ×2', state: 'running' })
  assert.equal(parentOf(find(snapshot, 'item', '#29 Sort feedback from last week')), find(snapshot, 'chat', 'Sort feedback'))
  assert.equal(parentOf(find(snapshot, 'workspace', 'Bot scratch area')), bot)
  assert.equal(parentOf(find(snapshot, 'workspace', 'Helper home')), bot)
  assert.equal(parentOf(find(snapshot, 'pr', '#412 Fix cart typo')), ws)
  const api = find(snapshot, 'workspace', 'API rework')
  assert.equal(api.parent, null)
  assert.equal(api.depth, 0)
  const group = snapshot.groups.find((g) => g.id === api.group)
  assert.equal(group?.kind, 'repo')
  assert.equal(group?.title, 'help-desk')
  const children = snapshot.nodes.filter((n) => n.parent === bot.id).map((n) => n.title)
  assert.ok(children.indexOf('Home') < children.indexOf('Helper home'))
})

test('order: running first, then waiting, then newest; groups follow the same rule', async () => {
  const { snapshot } = await collect()
  const bot = find(snapshot, 'bot', BOT)
  const home = find(snapshot, 'chat', 'Home')
  const items = snapshot.nodes.filter((n) => n.parent === home.id).map((n) => n.title)
  assert.deepEqual(items, ['#30 Cart typo fix', '#31 Ship the redesign?', '#28 Report for next week', '#27 Dropped experiment'])
  const chats = snapshot.nodes.filter((n) => n.parent === bot.id && n.kind === 'chat').map((n) => n.title)
  assert.deepEqual(chats, ['Home', 'Sort feedback', 'Home, last week'])
  assert.deepEqual(snapshot.groups.map((g) => g.title), [BOT, 'help-desk', 'payments', 'Unmatched ends'])
  const index = new Map(snapshot.nodes.map((n, i) => [n.id, i]))
  for (const n of snapshot.nodes) if (n.parent) assert.ok((index.get(n.parent)) < (index.get(n.id)))
})

test('message lines: exact matches only; the rest become unknown ends', async () => {
  const { snapshot, stats } = await collect()
  const byId = new Map(snapshot.nodes.map((n) => [n.id, n]))
  const msgs = snapshot.links.filter((l) => l.kind === 'msg').map((l) => ({ from: byId.get(l.from)?.title, to: byId.get(l.to)?.title, label: l.label, tip: l.tip }))
  const has = (from, to) => msgs.find((m) => m.from === from && m.to === to)
  assert.equal(has('Home', 'Cart typo')?.label, 'dispatch 1')
  const codexTitle = snapshot.nodes.find((n) => n.kind === 'agent' && n.title.startsWith('Codex'))?.title ?? ''
  const toRun = has('Cart typo', codexTitle)
  assert.ok(toRun, JSON.stringify(msgs))
  assert.equal(toRun.label, 'status 1')
  assert.equal(toRun.tip, 'heartbeat 2 · status 1')
  assert.ok(has('#29 Sort feedback from last week', toRun.to))
  assert.ok(has('Claude · Redesign: ship it?', 'Home'))
  assert.equal(has('Sort feedback', 'Home')?.label, 'handoff 1')
  const unknown = snapshot.nodes.filter((n) => n.kind === 'unknown')
  assert.deepEqual(unknown.map((n) => n.title).sort(), ['? orca', '? run', '? term'])
  for (const n of unknown) {
    assert.equal(n.state, 'dim')
    assert.equal(n.click, false)
  }
  assert.ok(has('? term', '? run'))
  assert.ok(stats.ends['from:term'].total >= 2)
})

test('dispatch with no exact workspace match and no item stays unknown (no guessing)', async () => {
  const { snapshot } = await collect()
  const titles = snapshot.nodes.map((n) => n.title)
  assert.ok(!titles.some((t) => t.includes('removed-long-ago')))
})

test('totals and the status bar text', async () => {
  const { snapshot } = await collect()
  assert.deepEqual({ running: snapshot.totals.running, waiting: snapshot.totals.waiting }, { running: 3, waiting: 2 })
  assert.equal(snapshot.totals.all, snapshot.nodes.filter((n) => n.kind !== 'wait' && n.kind !== 'unknown').length)
  assert.equal(statusText(snapshot.totals), '3 running · 2 waiting')
  assert.equal(statusText({ running: 0, waiting: 0 }), 'idle')
  assert.equal(statusText({ running: 0, waiting: 1 }), '1 waiting')
})

test('same data → same key (time ignored); a change → a different key', async () => {
  const a = await collect()
  const b = await collect()
  assert.notEqual(a.snapshot, b.snapshot)
  assert.equal(snapshotKey({ ...a.snapshot, generatedAt: 1 }), snapshotKey({ ...b.snapshot, generatedAt: 2 }))
  const c = await collect({ checkoutWorking: false })
  assert.notEqual(snapshotKey(a.snapshot), snapshotKey(c.snapshot))
})

test('node ids are stable across rounds and short', async () => {
  const a = await collect()
  const b = await collect({ extraItem: true })
  const key = (n) => `${n.kind}|${n.title}|${n.sub}`
  const idsA = new Map(a.snapshot.nodes.map((n) => [key(n), n.id]))
  let compared = 0
  for (const n of b.snapshot.nodes) if (idsA.has(key(n))) (compared++, assert.equal(n.id, idsA.get(key(n)), key(n)))
  assert.ok(compared > 20)
  for (const n of a.snapshot.nodes) assert.match(n.id, /^[a-z][a-z0-9-]{1,40}$/)
})

test('loading and error phases', async () => {
  const empty = makeCollector({ run: fakeRun(() => fakeCli({ now: NOW })), now: () => NOW }).build().snapshot
  assert.equal(empty.phase, 'loading')
  const down = await collect({}, { fail: { 'worktree ps': 'runtime_unavailable', 'bot list': 'runtime_unavailable' } })
  assert.equal(down.snapshot.phase, 'error')
  assert.equal(down.snapshot.orcaDown, true)
  assert.deepEqual(down.snapshot.errors[0], { cmd: 'worktree ps', code: 'runtime_unavailable' })
  const partial = await collect({}, { fail: { 'orchestration inbox': 'timeout' } })
  assert.equal(partial.snapshot.phase, 'ok')
  assert.deepEqual(partial.snapshot.errors, [{ cmd: 'orchestration inbox', code: 'timeout' }])
})

test('worker-show: final dispatches are asked once; live ones again after 5 s', async () => {
  const calls = []
  let now = NOW
  const cli = fakeCli({ now: NOW })
  const collector = makeCollector({ run: fakeRun(() => cli, { calls }), now: () => now })
  await collector.round('full')
  const shows = () => calls.filter((c) => c[1] === 'worker-show').map((c) => c[3])
  const first = shows()
  assert.ok(first.includes(D_GONE) && first.includes(D_HOME) && first.includes(D_CHECKOUT))
  calls.length = 0
  now += 1000
  await collector.round('full')
  assert.deepEqual(shows(), [])
  now += 5000
  await collector.round('full')
  assert.deepEqual(shows().sort(), [D_HOME, D_CHECKOUT].sort())
  assert.equal(calls.filter((c) => c[1] === 'run-show').length, 0)
  assert.ok(collector.state.runCoordinators[RUN])
})

const longRunList = (cli, before) => {
  const other = Array.from({ length: before }, (_, i) => ({ id: `run_${String(i).padStart(12, '0')}` }))
  const rest = Array.from({ length: 300 }, (_, i) => ({ id: `run_${String(i).padStart(12, 'f')}` }))
  return { ...cli, runList: { runs: [...other, ...cli.runList.runs, ...rest] } }
}

const runRounds = (cli, opts = {}) => {
  const calls = []
  const clock = { now: NOW }
  const box = { cli }
  const collector = makeCollector({ run: fakeRun(() => box.cli, { ...opts, calls }), now: () => clock.now })
  const count = async (step = 0) => {
    clock.now += step
    calls.length = 0
    await collector.round('full')
    return { lists: calls.filter((c) => c[1] === 'run-list').length, shows: calls.filter((c) => c[1] === 'run-show').length }
  }
  return { collector, count, box }
}

test('run-list: reads on until the runs that messages name are found, then stops', async () => {
  const { collector, count } = runRounds(longRunList(fakeCli({ now: NOW }), 250))
  assert.deepEqual(await count(), { lists: 3, shows: 2 })
  assert.ok(collector.state.runCoordinators[RUN])
  assert.deepEqual(await count(5000), { lists: 0, shows: 0 })
  assert.deepEqual(await count(60000), { lists: 3, shows: 2 })
  const near = runRounds(longRunList(fakeCli({ now: NOW }), 0))
  assert.deepEqual(await near.count(), { lists: 1, shows: 2 })
})

test('run-list: stops at the page limit and leaves the run unmatched', async () => {
  const { collector, count } = runRounds(longRunList(fakeCli({ now: NOW }), MAX_RUN_PAGES * 100))
  assert.deepEqual(await count(), { lists: MAX_RUN_PAGES, shows: 0 })
  assert.deepEqual(collector.state.runCoordinators, {})
  const { snapshot } = collector.build()
  assert.deepEqual(snapshot.errors, [])
  const run = snapshot.nodes.find((n) => n.title === '? run')
  const codex = snapshot.nodes.find((n) => n.kind === 'agent' && n.title.startsWith('Codex'))
  const toRun = snapshot.links.filter((l) => l.kind === 'msg' && l.to === run.id)
  assert.ok(toRun.length > 1)
  assert.ok(!snapshot.links.some((l) => l.kind === 'msg' && l.to === codex.id))
  assert.deepEqual(await count(5000), { lists: 0, shows: 0 })
})

test('run-list: a page that cannot be read keeps what was known and is tried again next round', async () => {
  const fail = {}
  const { collector, count } = runRounds(longRunList(fakeCli({ now: NOW }), 250), { fail })
  await count()
  const known = collector.state.runCoordinators[RUN]
  fail['orchestration run-list'] = 'timeout'
  assert.deepEqual(await count(60000), { lists: 1, shows: 0 })
  assert.equal(collector.state.runCoordinators[RUN], known)
  delete fail['orchestration run-list']
  assert.deepEqual(await count(5000), { lists: 3, shows: 2 })
  assert.deepEqual(collector.build().snapshot.errors, [])
})

test('rounds: fast runs only worktree ps; status adds bot list and items, no chats/mail', async () => {
  const calls = []
  const cli = fakeCli({ now: NOW })
  const collector = makeCollector({ run: fakeRun(() => cli, { calls }), now: () => NOW })
  await collector.round('fast')
  assert.deepEqual(calls.map((c) => c.slice(0, 2).join(' ')), ['worktree ps'])
  calls.length = 0
  await collector.round('status')
  assert.deepEqual(calls.map((c) => c.slice(0, 2).join(' ')), ['worktree ps', 'bot list', 'bot item'])
})
