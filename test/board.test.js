import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { askOf, buildBoard, hueOf, HUES } from '../src/ui/board-model.js'
import { flowRight, hits, LANE, nextReads, widthOf, wiresOf } from '../src/ui/board-place.js'
import { pickNote } from '../src/core/pick.js'
import { withoutPaths } from '../src/core/text.js'
import { makeCollector } from '../src/core/collector.js'
import { makeNotes, MAX_NOTES } from '../src/core/notes.js'
import { boardCli, fakeCli, fakeRun } from './fixtures.js'

const NOW = 1_765_000_000_000
const css = ['look', 'board'].map((name) => readFileSync(new URL(`../src/ui/${name}.css`, import.meta.url), 'utf8')).join('')
async function snapshotOf(cli, was = null) {
  const collector = was ?? makeCollector({ run: fakeRun(() => cli), now: () => NOW })
  await collector.round('full')
  return collector.build().snapshot
}
const boardOf = async (opts, more = {}) => buildBoard(await snapshotOf(boardCli({ now: NOW, ...opts })), { now: NOW, ...more })
const named = (board, title) => board.tiles.find((t) => (t.title ?? t.from ?? t.home?.title) === title)
const inZone = (board, zone) => board.tiles.filter((t) => t.zone === zone)

test('one frame per worktree, one card per running agent', async () => {
  const frames = inZone(await boardOf({ run: 3, twin: true }), 'run')
  assert.equal(frames.length, 3)
  assert.deepEqual(frames.map((f) => f.cards.length).sort(), [1, 1, 2])
  assert.deepEqual(frames.map((f) => f.prs.length).sort(), [0, 1, 1])
})

test('a running card takes the title of its newest item, names the other, and both items have a card and a line', async () => {
  const board = await boardOf({ run: 1, two: true })
  const [frame] = inZone(board, 'run')
  const [card] = frame.cards
  assert.equal(card.title, 'Newer of the two')
  assert.deepEqual(card.also, ['Older of the two'])
  assert.match(card.tip, /^#71 Newer of the two\n#70 Older of the two$/)
  const [newer, older] = ['Newer of the two', 'Older of the two'].map((title) => named(board, title))
  assert.equal(frame.under, newer.id)
  for (const item of [newer, older]) assert.ok(board.ties.some((t) => t.a === item.id && t.b === frame.id && t.live))
})

test('every item, chat and worktree is on the board once, and the quiet number is what it lists', async () => {
  for (const opts of [{ run: 3, asks: 3 }, { run: 8, asks: 6, twin: true, stop: true }, { run: 4, bare: true }]) {
    const board = await boardOf(opts)
    const shown = board.tiles.flatMap((t) => (t.kind === 'frame' ? [t.home.id, ...t.cards.map((c) => c.node.id)] : t.kind === 'quiet' ? t.groups.flatMap((g) => g.rows.map((r) => r.node.id)) : [t.node.id]))
    const twice = shown.filter((id, i) => shown.indexOf(id) !== i && board.byId.get(id).kind !== 'bot')
    assert.deepEqual(twice, [])
    const quiet = board.tiles.find((t) => t.kind === 'quiet')
    assert.equal(quiet.groups.reduce((n, g) => n + g.rows.length, 0), quiet.count)
    for (const n of board.byId.values()) if (['item', 'workspace', 'chat'].includes(n.kind)) assert.ok(board.where.has(n.id), n.title)
  }
})

test('work with no agent running has its own card and says so, and is the number waiting', async () => {
  const board = await boardOf({ run: 0 })
  assert.ok(inZone(board, 'wait').some((t) => t.idle && t.kind === 'item' && t.col === 1))
  const extra = buildBoard(await snapshotOf(fakeCli({ now: NOW, extraItem: true })), { now: NOW })
  const held = named(extra, 'Something new')
  assert.deepEqual([held.zone, held.idle], ['wait', false])
  assert.match(held.node.wait, /^Sam checks it/)
  assert.equal(extra.counts.wait, inZone(extra, 'wait').length)
})

test('questions come before other work, and an agent that stopped for you keeps its conversation', async () => {
  const board = await boardOf({ run: 4, asks: 3, twin: true, stop: true })
  const second = board.tiles.filter((t) => t.col === 1)
  assert.deepEqual(second.slice(0, 5).map((t) => t.title ?? 'ask').sort(), ['Check the login page on a phone', 'Keep people signed in for a week', 'ask', 'ask', 'ask'])
  const frame = named(board, 'Login timeout')
  assert.equal(frame.zone, 'need')
  assert.deepEqual(frame.cards.map((c) => askOf(c.node)), ['talk', null])
  assert.equal(board.tiles.filter((t) => t.kind === 'ask').length, 3)
  assert.equal(board.counts.need, 4)
  assert.equal(askOf({ kind: 'agent', state: 'running' }), null)
})

test('questions run oldest first, also after a restart', async () => {
  const asks = (board) => board.tiles.filter((t) => t.kind === 'ask').map((t) => Number(t.node.title.match(/#(\d+)/)[1]))
  const order = new Map()
  assert.deepEqual(asks(await boardOf({ run: 1, asks: 3 }, { order })), [40, 41, 42])
  assert.deepEqual(asks(await boardOf({ run: 1, asks: 6 }, { order })), [40, 41, 42, 43, 44, 45])
  assert.deepEqual(asks(await boardOf({ run: 1, asks: 6 })), [40, 41, 42, 43, 44, 45])
})

test('each bot has its own block, one above the other, with a clear gap', () => {
  const tile = (id, col, under, block) => ({ id, col, under, block, w: 300, h: 200 })
  const tiles = [tile('a', 0, null, 'one'), tile('a1', 1, 'a', 'one'), tile('a2', 1, 'a', 'one'), tile('b', 0, null, 'two'), tile('b1', 1, 'b', 'two')]
  const { spots } = flowRight(tiles)
  const foot = Math.max(...['a', 'a1', 'a2'].map((id) => spots.get(id).y + spots.get(id).h))
  assert.equal(spots.get('b').y, spots.get('b1').y)
  assert.ok(spots.get('b').y - foot >= 60)
})

test('cards keep their order when their times change', async () => {
  const order = new Map()
  const first = (await boardOf({ run: 5, asks: 3 }, { order })).tiles.map((t) => t.id)
  const cli = boardCli({ now: NOW, run: 5, asks: 3 })
  for (const it of cli.botItems.items) it.lastActivityAt = NOW - (it.number % 7) * 1000
  for (const w of cli.worktreePs.worktrees) for (const a of w.agents) if (a.state === 'working') a.stateStartedAt = NOW - (w.path.length + Number(w.path.at(-1)) * 7) % 5 * 1000
  assert.deepEqual(buildBoard(await snapshotOf(cli), { now: NOW, order }).tiles.map((t) => t.id), first)
})

test('each agent hangs under what started it: its item, the chat, or another agent', async () => {
  const board = await boardOf({ run: 8, asks: 0 })
  const under = (title) => board.tiles.find((t) => t.id === named(board, title).under)
  const home = board.tiles.find((t) => t.home?.kind === 'bot')
  assert.equal(under('Login timeout').title, 'Keep people signed in for a week')
  assert.equal(under('Keep people signed in for a week'), home)
  assert.equal(under('Image compression'), home)
  assert.equal(named(board, 'Image compression').col, 2)
  assert.equal(under('Cache cleanup'), named(board, 'Login timeout'))
  assert.equal(named(board, 'Cache cleanup').col, 3)
  assert.deepEqual([under('Dark theme'), named(board, 'Dark theme').col], [undefined, 0])
  const bare = await boardOf({ run: 4, bare: true })
  assert.ok(!bare.tiles.some((t) => t.col === 1))
  assert.equal(bare.ties.filter((t) => t.a === home.id).length, 3)
})

test('two agents in one worktree each get the line of their own item', async () => {
  const board = await boardOf({ run: 1, twin: true })
  const frame = named(board, 'Login timeout')
  assert.equal(frame.cards.length, 2)
  const lines = board.ties.filter((t) => t.b === frame.id)
  assert.deepEqual(lines.map((t) => t.card).sort(), frame.cards.map((c) => c.node.id).sort())
  for (const l of lines) assert.equal(board.tiles.find((t) => t.id === l.a).title, frame.cards.find((c) => c.node.id === l.card).title)
})

test('a worktree keeps its colour, and no colour looks like a question or a failure', () => {
  assert.equal(hueOf('Cart typo'), hueOf('Cart typo'))
  assert.equal(new Set(HUES).size, 8)
  assert.ok(HUES.every((h) => h >= 150 && h <= 330))
  assert.ok(new Set(Array.from({ length: 60 }, (_, i) => hueOf(`tree-${i}`))).size >= 7)
})

test('frames on the board at the same time have different colours and keep them', async () => {
  let cli
  const collector = makeCollector({ run: fakeRun(() => cli), now: () => NOW })
  const seen = async (opts) => {
    cli = boardCli({ now: NOW, ...opts })
    return buildBoard(await snapshotOf(cli, collector), { now: NOW })
  }
  const trees = (board) => board.tiles.filter((t) => t.kind === 'frame' && t.home.kind === 'workspace')
  const first = trees(await seen({ run: 5 }))
  assert.equal(new Set(first.map((f) => f.hue)).size, 6)
  const before = new Map(first.map((f) => [f.home.id, f.hue]))
  const next = trees(await seen({ run: 8 }))
  assert.equal(next.length, 9)
  assert.equal(new Set(next.map((f) => f.hue)).size, 8)
  for (const f of next) if (before.has(f.home.id)) assert.equal(f.hue, before.get(f.home.id))
})

const placed = (board, pins) => {
  const tiles = board.tiles.map((t, i) => ({ ...t, w: widthOf(t), h: t.kind === 'quiet' ? 28 : t.kind === 'frame' ? 36 + t.cards.length * 330 : 90 + (i % 4) * 60 }))
  return { tiles, spots: flowRight(tiles, pins).spots }
}
const shapes = [{ run: 0, asks: 0 }, { run: 1, asks: 0 }, { run: 0, asks: 6 }, { run: 3, asks: 3 }, { run: 8, asks: 6 }, { run: 4, bare: true }, { run: 3, twin: true, stop: true }, { run: 2, two: true }]

test('no two cards touch, each station is to the right of the one before, and one station has one left edge', async () => {
  for (const shape of shapes) {
    const board = await boardOf(shape)
    const { tiles, spots } = placed(board)
    const boxes = [...spots.values()]
    assert.equal(boxes.length, tiles.length)
    assert.ok(boxes.every((a, i) => boxes.slice(i + 1).every((b) => !hits(a, b, 14))), JSON.stringify(shape))
    for (const t of board.ties) assert.ok(spots.get(t.b).x - spots.get(t.a).x - spots.get(t.a).w >= LANE, t.id)
    for (const col of [0, 1, 2, 3]) assert.ok(new Set(tiles.filter((t) => t.col === col).map((t) => spots.get(t.id).x)).size <= 1)
    assert.equal(Math.max(...boxes.map((b) => b.y)), spots.get('quiet').y)
  }
})

test('a card placed by hand stays there and the others go around it', async () => {
  const board = await boardOf({ run: 3, asks: 3 })
  const at = placed(board).spots.get(board.tiles[2].id)
  const pins = new Map([[board.tiles[4].id, { x: at.x + 20, y: at.y + 30 }]])
  const { spots } = placed(board, pins)
  const boxes = [...spots.values()]
  assert.deepEqual([spots.get(board.tiles[4].id).x, spots.get(board.tiles[4].id).y], [at.x + 20, at.y + 30])
  assert.ok(boxes.every((a, i) => boxes.slice(i + 1).every((b) => !hits(a, b, 14))))
})

test('while the board is held, no card moves: new ones go to free places and a taller one waits', async () => {
  const before = placed(await boardOf({ run: 3, asks: 3 }))
  const next = await boardOf({ run: 8, asks: 6 })
  const tiles = next.tiles.map((t) => ({ ...t, w: widthOf(t), h: (before.spots.get(t.id)?.h ?? 200) + (t.kind === 'ask' ? 60 : 0) }))
  const { spots } = flowRight(tiles, new Map(), { kept: before.spots })
  for (const [id, was] of before.spots) if (spots.has(id)) assert.deepEqual([spots.get(id).x, spots.get(id).y], [was.x, was.y], id)
  assert.equal(spots.size, tiles.length)
  const boxes = [...spots.values()]
  assert.ok(boxes.every((a, i) => boxes.slice(i + 1).every((b) => !hits(a, b, 14))))
})

test('a card you make taller stays, and only the ones under it move down', async () => {
  const { tiles, spots: was } = placed(await boardOf({ run: 3, asks: 3 }))
  const first = tiles.find((t) => t.kind === 'ask').id
  const { spots } = flowRight(tiles.map((t) => (t.id === first ? { ...t, h: t.h + 400 } : t)), new Map(), { kept: was, first })
  assert.deepEqual([spots.get(first).x, spots.get(first).y, spots.get(first).h], [was.get(first).x, was.get(first).y, was.get(first).h + 400])
  for (const [id, spot] of spots) {
    assert.equal(spot.x, was.get(id).x)
    assert.ok(spot.y >= was.get(id).y)
    if (spot.x !== was.get(first).x) assert.equal(spot.y, was.get(id).y)
  }
  const boxes = [...spots.values()]
  assert.ok(boxes.every((a, i) => boxes.slice(i + 1).every((b) => !hits(a, b, 14))))
})

test('dragging a card away leaves its place free, so nothing else moves', async () => {
  const { tiles, spots: was } = placed(await boardOf({ run: 3, asks: 3 }))
  const { id } = tiles[2]
  const { spots } = flowRight(tiles, new Map([[id, { x: 3000, y: -500 }]]))
  assert.deepEqual([spots.get(id).x, spots.get(id).y], [3000, -500])
  for (const [other, spot] of was) if (other !== id) assert.deepEqual(spots.get(other), spot)
})

test('a card dropped close to another pushes it only when they touch', async () => {
  const { tiles, spots: was } = placed(await boardOf({ run: 3, asks: 3 }))
  const [home, ask] = [tiles[0], tiles[1]]
  const drop = (x) => flowRight(tiles, new Map([[ask.id, { x, y: 40 }]])).spots.get(home.id)
  assert.deepEqual(drop(was.get(home.id).w + 10), was.get(home.id))
  assert.ok(drop(was.get(home.id).w - 10).y > 40)
})

test('attachment paths are left out of backgrounds and comments, and other text stays', () => {
  assert.equal(withoutPaths('Look here. @"/Users/me/a b.png"\n@"/Users/me/c.pdf"\n\nThen "this" and me@example.com'), 'Look here.\n\nThen "this" and me@example.com')
  assert.equal(pickNote([{ kind: 'commented', data: { text: 'Done @"/Users/me/x.png"' }, at: 3 }]).text, 'Done')
})

test('one trunk leaves a card, and it moves only as far as the last branch that is moving', () => {
  const to = (id, y1, live) => ({ id, a: 'home', x0: 0, y0: 100, x1: LANE, y1, live })
  const { paths, routes } = wiresOf([to('up', 20, false), to('one', 300, false), to('two', 500, true), to('three', 900, false)])
  assert.deepEqual([...routes.keys()].sort(), ['one', 'three', 'two', 'up'])
  const moving = paths.filter((p) => p.live)
  assert.equal(moving.length, 1)
  assert.match(moving[0].d, /^M 0 100 .* L 72 500$/)
  assert.equal(paths.filter((p) => p.d.startsWith('M 0 100')).length, 1)
  const bends = new Set([...routes.values()].map((d) => d.match(/Q ([\d.]+) /)[1]))
  assert.equal(bends.size, 1)
  assert.ok(wiresOf([to('one', 300, false)]).paths.every((p) => !p.live))
})

test('comments are read a few at a time, go on from the last one read, and keep only the text', async () => {
  const calls = []
  const cli = boardCli({ now: NOW, run: 1 })
  const { uid } = cli.botItems.items.find((it) => it.number === 80)
  cli.events[80] = [...Array.from({ length: 60 }, (_, i) => ({ id: `e${900000 + i}`, kind: 'commented', actor: { kind: 'bot' }, data: { text: `Note ${i}`, other: 'SECRET_NOTE' }, at: i }))]
  const notes = makeNotes({ run: fakeRun(() => cli, { calls }) })
  assert.deepEqual(await notes.read([{ id: 'x', uid }]), [{ id: 'x', note: { text: 'Note 59', at: 59 } }])
  assert.equal(calls.length, 2)
  assert.deepEqual((await notes.read([{ id: 'x', uid }]))[0].note, { text: 'Note 59', at: 59 })
  assert.equal(calls.length, 3)
  assert.equal((await notes.read(Array.from({ length: 9 }, (_, i) => ({ id: i, uid })))).length, MAX_NOTES)
  assert.deepEqual(await notes.read([{ id: 'y', uid: '--all' }]), [])
})

test('more conversations than one round can read take turns, and none is left out', () => {
  const talks = Array.from({ length: 14 }, (_, i) => ({ id: i, at: -Infinity, every: 4700 }))
  const seen = new Map()
  for (let now = 0; now < 15000; now += 2500) {
    const round = nextReads(talks, now, 6)
    assert.ok(round.length <= 6)
    for (const t of round) {
      t.at = now
      seen.set(t.id, now)
    }
  }
  assert.equal(seen.size, 14)
  assert.ok([...seen.values()].every((at) => 12500 - at <= 7500))
  assert.equal(nextReads([{ id: 'a', at: 0, every: 0 }, { id: 'b', at: 5, every: 0, first: true }], 10, 1)[0].id, 'b')
})

test('the yellow frames blink together, slowly, and hold still under reduced motion', () => {
  const rule = (selector) => css.split(/(?<=\})/).find((r) => r.split('{')[0].trim() === selector) ?? ''
  assert.ok(Number(rule('.b-ask-ring.on').match(/animation:\s*b-ask\s+([\d.]+)s step-end infinite/)?.[1]) >= 1)
  assert.doesNotMatch(rule('.b-ask-ring'), /animation/)
  assert.match(css, /@media \(prefers-reduced-motion: reduce\) \{\s*\.b-ask-ring\.on \{\s*animation: none;\s*opacity: 1;/)
})

test('zooming only scales: no style for a far view, and no text under 11 px', () => {
  assert.doesNotMatch(css + readFileSync(new URL('../src/ui/ask.css', import.meta.url), 'utf8'), /\.far\b|--inv/)
  for (const m of css.matchAll(/font-size:\s*([\d.]+)px/g)) assert.ok(Number(m[1]) >= 11, m[0])
})

test('the whiteboard never touches the places saved by earlier versions', () => {
  const code = readFileSync(new URL('../src/ui/board.js', import.meta.url), 'utf8')
  const keys = [...code.match(/const KEYS = \{([^}]*)\}/)[1].matchAll(/'([^']+)'/g)].map((m) => m[1])
  assert.ok(keys.length >= 3 && keys.every((k) => /^board[56]\./.test(k)) && keys.filter((k) => /pins|camera/.test(k)).every((k) => k.startsWith('board6.')))
})

test('the chat that gave out running work stays on the board, and only lines to running work flow', async () => {
  const home = (board) => board.tiles.find((t) => t.home?.kind === 'bot')
  const busy = await boardOf({ run: 1, two: true })
  assert.ok(home(busy).cards.every((c) => c.node.kind === 'chat' && c.node.state !== 'running'))
  const from = busy.ties.filter((t) => t.a === home(busy).id)
  for (const t of from) assert.equal(t.live, /of the two$/.test(busy.tiles.find((tile) => tile.id === t.b).title), t.id)
  assert.equal(from.filter((t) => t.live).length, 2)
  const quiet = await boardOf({ run: 1, two: true, idle: true })
  assert.ok(quiet.ties.length > 0 && quiet.ties.every((t) => !t.live))
})

test('new frames take the colour farthest from the ones on the board, and not the colour of a bot', async () => {
  const gap = (a, b) => Math.min(Math.abs(a - b), 360 - Math.abs(a - b))
  let cli
  const collector = makeCollector({ run: fakeRun(() => cli), now: () => NOW })
  for (const [run, least] of [[2, 45], [3, 30]]) {
    cli = boardCli({ now: NOW, run })
    const frames = buildBoard(await snapshotOf(cli, collector), { now: NOW }).tiles.filter((t) => t.kind === 'frame')
    const list = frames.filter((f) => f.home.kind === 'workspace').map((f) => f.hue)
    assert.equal(list.length, run + 1)
    assert.ok(list.every((a, i) => list.every((b, k) => i === k || gap(a, b) >= least)), list.join())
    assert.ok(!list.includes(frames.find((f) => f.home.kind === 'bot').hue))
  }
})

test('an open item stays on the board however many closed ones are newer', async () => {
  const cli = boardCli({ now: NOW, asks: 1 })
  const waiting = cli.botItems.items.find((it) => it.number === 40)
  const closed = Array.from({ length: 130 }, (_, i) => ({ ...waiting, uid: `0a1b2c3d-0000-4000-9000-${String(i).padStart(12, '0')}`, number: 1000 + i, title: `Closed ${i}`, status: 'done', question: null }))
  const board = buildBoard(await snapshotOf({ ...cli, botItems: { ...cli.botItems, items: [...closed, ...cli.botItems.items] } }), { now: NOW })
  assert.ok(inZone(board, 'need').some((t) => t.node.title.startsWith(`#${waiting.number} `)))
})

test('mail between agents draws no line', async () => {
  const snapshot = await snapshotOf(fakeCli({ now: NOW }))
  assert.ok(snapshot.links.some((l) => l.kind === 'msg'))
  const without = buildBoard({ ...snapshot, links: snapshot.links.filter((l) => l.kind !== 'msg') }, { now: NOW })
  const board = buildBoard(snapshot, { now: NOW })
  assert.deepEqual(board.ties, without.ties)
  assert.ok(!snapshot.nodes.some((n) => n.kind === 'unknown' && board.where.has(n.id)))
})
