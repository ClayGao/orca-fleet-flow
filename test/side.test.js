import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { buildBoard } from '../src/ui/board-model.js'
import { buildSide, BOTS, FAILED } from '../src/ui/side-model.js'
import { makeCollector } from '../src/core/collector.js'
import { boardCli, fakeCli, fakeRun } from './fixtures.js'

const NOW = 1_765_000_000_000
const read = (path) => readFileSync(new URL(path, import.meta.url), 'utf8')
async function snapshotOf(cli) {
  const collector = makeCollector({ run: fakeRun(() => cli), now: () => NOW })
  await collector.round('full')
  return collector.build().snapshot
}
const shapes = [{ run: 0, asks: 0 }, { run: 1, asks: 1 }, { run: 3, asks: 3 }, { run: 8, asks: 6, twin: true, stop: true, long: true }, { run: 4, bare: true }, { run: 2, two: true }]
const snapshots = async () => [...(await Promise.all(shapes.map((s) => snapshotOf(boardCli({ now: NOW, ...s }))))), await snapshotOf(fakeCli({ now: NOW, extraItem: true })), await snapshotOf(fakeCli({ now: NOW, crowd: true }))]
const linesOf = (side) => side.quiet.flatMap((g) => g.rows)

test('the numbers and the sections say what the whiteboard says', async () => {
  for (const snapshot of await snapshots()) {
    const side = buildSide(snapshot, { now: NOW })
    const board = buildBoard(snapshot, { now: NOW })
    assert.deepEqual(side.counts, board.counts)
    const cards = (list) => list.flatMap((e) => (e.kind === 'frame' ? e.cards.map((c) => c.node.id) : [e.id]))
    assert.equal(cards(side.need).length, side.counts.need)
    assert.equal(cards(side.run).length, side.counts.run)
    assert.equal(cards(side.failed).length, side.counts.failed)
    assert.equal(side.wait.length, side.counts.wait)
    const hues = new Map(board.tiles.filter((t) => t.kind === 'frame').map((t) => [t.home.id, t.hue]))
    for (const f of [...side.need, ...side.run, ...side.failed]) if (f.kind === 'frame') assert.equal(f.hue, hues.get(f.home.id))
  }
})

test('everything that opens something is in the sidebar', async () => {
  for (const snapshot of await snapshots()) {
    const side = buildSide(snapshot, { now: NOW })
    const parts = [...side.need, ...side.run, ...side.failed]
    const ids = new Set([
      ...parts.flatMap((e) => (e.kind === 'frame' ? [e.home.id, ...e.cards.map((c) => c.node.id), ...e.prs.map((p) => p.id)] : [e.id])),
      ...[...side.wait, ...side.done].map((r) => r.id),
      ...linesOf(side).flatMap((r) => [r.id, ...r.prs.map((p) => p.id), ...r.agents.map((a) => a.id)])
    ])
    for (const n of snapshot.nodes) if (n.click && n.kind !== 'wait') assert.ok(ids.has(n.id), `${n.kind} ${n.title}`)
    const quiet = linesOf(side).flatMap((r) => [r.id, ...r.agents.map((a) => a.id)])
    assert.equal(new Set(quiet).size, quiet.length)
  }
})

test('questions run oldest first, and one that comes later goes to the end', async () => {
  const [order, turns] = [new Map(), new Map()]
  const snapshot = await snapshotOf(boardCli({ now: NOW, run: 1, asks: 4 }))
  const first = buildSide(snapshot, { now: NOW, order, turns }).need
  assert.deepEqual(first.map((e) => e.t), [...first.map((e) => e.t)].sort((a, b) => a - b))
  const late = first[1].id
  const without = { ...snapshot, nodes: snapshot.nodes.filter((n) => n.id !== late) }
  buildSide(without, { now: NOW, order, turns })
  const again = buildSide(snapshot, { now: NOW, order, turns }).need.map((e) => e.id)
  assert.deepEqual(again, [first[0].id, first[2].id, first[3].id, late])
})

test('a running card names its tool and the agent that started it, and nothing it does not know', async () => {
  const side = buildSide(await snapshotOf(boardCli({ now: NOW, run: 4 })), { now: NOW })
  const lines = side.run.flatMap((f) => f.cards.map((c) => c.now))
  assert.equal(lines.filter((l) => l === 'Bash').length, 3)
  assert.deepEqual(lines.filter((l) => l.includes('Started by')), ['Bash · Started by Keep people signed in for a week'])
  assert.ok(side.failed.every((f) => f.cards.every((c) => c.now === FAILED)))
})

test('one row per repository with its number, then the bots', async () => {
  const side = buildSide(await snapshotOf(boardCli({ now: NOW })), { now: NOW })
  assert.equal(side.quiet.at(-1).id, BOTS)
  const sizes = side.quiet.slice(0, -1).map((g) => g.rows.length)
  assert.deepEqual(sizes, [...sizes].sort((a, b) => b - a))
  assert.equal(new Set(side.quiet.map((g) => g.id)).size, side.quiet.length)
})

test('both pages have the same element ids, and the preview adds none', () => {
  const ids = (path) => [...read(path).matchAll(/id="([^"]+)"/g)].map((m) => m[1]).sort()
  assert.ok(ids('../src/ui/index.html').length > 0)
  assert.deepEqual(ids('../src/ui/board.html'), ids('../src/ui/index.html'))
  assert.deepEqual(ids('../dev/frame.html'), [])
})

test('the sidebar styles reach the sidebar only, and hold no text under 11 px', () => {
  const css = read('../src/ui/side.css')
  for (const m of css.matchAll(/font-size:\s*([\d.]+)px/g)) assert.ok(Number(m[1]) >= 11, m[0])
  const heads = [...css.matchAll(/(?:^|[{}])\s*([^{}@]+)\{/g)].flatMap((m) => m[1].split(',')).map((s) => s.trim())
  assert.ok(heads.length > 40)
  for (const s of heads) assert.match(s, /^(html\[data-surface='panel'\]|\.s-|html:has\(#banner:not\(\[hidden\]\)\) \.s-)/)
})

test('the sidebar reads no conversation and forgets what the old sidebar had open', () => {
  const code = read('../src/ui/main.js')
  assert.doesNotMatch(code, /fleet\.(talks|notes|say)/)
  assert.deepEqual([...code.matchAll(/_KEY = '([^']+)'/g)].map((m) => m[1]), ['side7.quiet'])
})
