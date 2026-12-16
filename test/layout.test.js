import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { makeCollector } from '../src/core/collector.js'
import { layout, linkCount, METRICS, MAX_MOVING } from '../src/ui/layout.js'
import { fakeCli, fakeRun } from './fixtures.js'

const NOW = 1_765_000_000_000
const WIDTHS = [320, 420, 600, 1200]

async function snapshot(opts = {}) {
  const cli = fakeCli({ now: NOW, ...opts })
  const c = makeCollector({ run: fakeRun(() => cli), now: () => NOW })
  await c.round('full')
  return c.build().snapshot
}

const boxes = (view) => [
  ...view.groups.map((g) => ({ id: `g:${g.id}`, ...g })),
  ...view.cards.map((c) => ({ id: `c:${c.id}`, ...c })),
  ...view.rows.map((r) => ({ id: `r:${r.key}`, ...r }))
]

test('nothing reaches past either edge, at 320, 420, 600 and 1200 px (no sideways scroll)', async () => {
  for (const snap of [await snapshot(), await snapshot({ crowd: true })]) {
    for (const width of WIDTHS) {
      const view = layout(snap, { width })
      for (const b of boxes(view)) {
        assert.ok(b.x >= 0, `${b.id} left at ${width}`)
        assert.ok(b.x + b.w <= width + 0.001, `${b.id} right edge at ${width}`)
      }
    }
  }
})

test('no two boxes overlap, in either direction', async () => {
  for (const snap of [await snapshot(), await snapshot({ crowd: true })]) {
    for (const width of WIDTHS) {
      const all = boxes(layout(snap, { width }))
      for (let i = 0; i < all.length; i++) {
        for (let j = i + 1; j < all.length; j++) {
          const a = all[i]
          const b = all[j]
          const hit = a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h
          assert.ok(!hit, `${a.id} overlaps ${b.id} at ${width}`)
        }
      }
    }
  }
})

test('every node shows up: as a card, in a chip line, as its parent card\'s waiting button, or as the group header', async () => {
  for (const snap of [await snapshot(), await snapshot({ crowd: true })]) {
    for (const width of [420, 1200]) {
      const view = layout(snap, { width })
      const shown = new Set(view.cards.map((c) => c.id))
      for (const r of view.rows) if (!r.expanded) for (const n of r.nodes) shown.add(n.id)
      for (const g of view.groups) {
        if (g.nodeId) shown.add(g.nodeId)
        for (const n of g.chips ?? []) shown.add(n.id)
      }
      for (const c of view.cards) if (c.waitId) shown.add(c.waitId)
      const byId = new Map(snap.nodes.map((n) => [n.id, n]))
      for (const n of snap.nodes) {
        if (shown.has(n.id)) continue
        let p = n.parent ? byId.get(n.parent) : undefined
        while (p && !shown.has(p.id)) p = p.parent ? byId.get(p.parent) : undefined
        assert.ok(p && !view.cards.some((c) => c.id === p?.id), `${n.kind} ${n.id} vanished at ${width}`)
      }
    }
  }
})

test('every visible child has a line from its parent card', async () => {
  const snap = await snapshot({ crowd: true })
  for (const width of [420, 1200]) {
    const view = layout(snap, { width })
    const cardIds = new Set(view.cards.map((c) => c.id))
    const to = new Set(view.tree.map((t) => t.to))
    for (const c of view.cards) {
      if (c.node.parent && cardIds.has(c.node.parent)) assert.ok(to.has(c.id), `no line into ${c.id} at ${width}`)
    }
    for (const r of view.rows) {
      const parent = r.nodes[0].parent
      if (parent && cardIds.has(parent)) assert.ok(to.has(r.key), `no line into chip line ${r.key} at ${width}`)
    }
  }
})

test('left to right exactly when every group fits; the switch point is computed, not fixed', async () => {
  const snap = await snapshot()
  const { need } = layout(snap, { width: 420 })
  assert.equal(need, 2 * METRICS.pad + 4 * METRICS.minCardW + 3 * METRICS.minColGap)
  assert.equal(layout(snap, { width: need - 1 }).orientation, 'ttb')
  assert.equal(layout(snap, { width: need }).orientation, 'ltr')
  const ltr = layout(snap, { width: 1200 })
  const ttb = layout(snap, { width: 420 })
  for (const view of [ltr, ttb]) {
    const byId = new Map(view.cards.map((c) => [c.id, c]))
    for (const c of view.cards) {
      const p = c.node.parent ? byId.get(c.node.parent) : undefined
      if (!p) continue
      if (view === ltr) assert.ok(c.x >= p.x + p.w, `${c.id} is not right of its parent`)
      else assert.equal(c.x, p.x + METRICS.indent)
    }
  }
})

test('only a fully dim subtree folds into chips; a dim node with a live child stays a card', () => {
  const node = (id, state, parent, depth) => ({ id, kind: depth ? 'agent' : 'workspace', title: id, sub: '', state, word: state, depth, group: 'g1', parent, t: null, click: true })
  const snap = {
    groups: [{ id: 'g1', kind: 'repo', title: 'repo', running: 1, waiting: 0, all: 5 }],
    nodes: [
      node('w-mixed', 'dim', null, 0),
      node('a-live', 'running', 'w-mixed', 1),
      node('w-old', 'dim', null, 0),
      node('a-old', 'dim', 'w-old', 1),
      node('w-new', 'normal', null, 0)
    ],
    links: []
  }
  for (const width of [420, 1200]) {
    const view = layout(snap, { width })
    const cards = view.cards.map((c) => c.id)
    assert.ok(cards.includes('w-mixed') && cards.includes('a-live'), 'mixed subtree stays')
    assert.ok(!cards.includes('w-old') && !cards.includes('a-old'), 'dim subtree folds')
    assert.deepEqual(view.rows.map((r) => r.nodes.map((n) => n.id)), [['w-old']])
    const open = layout(snap, { width, expanded: new Set([view.rows[0].key]) })
    assert.ok(open.cards.some((c) => c.id === 'w-old'))
  }
})

test('a group that is all dim becomes one header line with its chips', async () => {
  const snap = await snapshot({ crowd: true })
  const view = layout(snap, { width: 420 })
  const idle = view.groups.filter((g) => g.chips)
  assert.ok(idle.length > 0)
  for (const g of idle) {
    assert.equal(g.h, METRICS.groupH)
    for (const n of g.chips ?? []) assert.ok(!view.cards.some((c) => c.id === n.id))
  }
})

test('a waiting node folds into its parent card, keeping its own id for the click', async () => {
  const snap = await snapshot()
  const waits = snap.nodes.filter((n) => n.kind === 'wait')
  assert.ok(waits.length >= 2)
  for (const width of [420, 1200]) {
    const view = layout(snap, { width })
    for (const w of waits) {
      assert.ok(!view.cards.some((c) => c.id === w.id))
      assert.equal(view.cards.find((c) => c.id === w.parent)?.waitId, w.id)
    }
  }
})

test('message lines: none until a node is selected, then only that node\'s, labelled; collapsed ends use the header', async () => {
  const snap = await snapshot()
  for (const width of [420, 1200]) {
    assert.equal(layout(snap, { width }).arcs.length, 0)
    const busiest = [...snap.nodes].sort((a, b) => snap.links.filter((l) => l.from === b.id || l.to === b.id).length - snap.links.filter((l) => l.from === a.id || l.to === a.id).length)[0]
    const view = layout(snap, { width, selected: busiest.id })
    const mine = snap.links.filter((l) => l.from === busiest.id || l.to === busiest.id)
    assert.ok(view.arcs.length > 0 && view.arcs.length <= mine.length)
    for (const a of view.arcs) {
      assert.ok(a.link.from === busiest.id || a.link.to === busiest.id)
      assert.ok(a.label.length > 0)
      assert.ok(view.linked.has(a.other))
    }
    const card = view.cards.find((c) => c.id === busiest.id)
    if (card) assert.equal(card.msg, mine.reduce((s, l) => s + linkCount(l), 0))
    const groupOf = (id) => (snap.nodes.find((n) => n.id === id)).group
    const cross = view.arcs.find((a) => groupOf(a.other) !== busiest.group)
    assert.ok(cross, 'the fixture has a line to another group')
    const otherGroup = groupOf(cross.other)
    const shut = layout(snap, { width, selected: busiest.id, collapsed: new Set([otherGroup]) })
    const head = (shut.groups.find((g) => g.id === otherGroup))
    const arc = (shut.arcs.find((a) => a.id === cross.id))
    assert.ok(arc, 'line kept')
    const nums = arc.d.match(/-?[\d.]+/g).map(Number)
    const [ax, ay, ex, ey] = [nums[0], nums[1], nums[nums.length - 2], nums[nums.length - 1]]
    const onHead = (x, y) => y >= head.y && y <= head.y + head.h && x >= head.x - 1 && x <= head.x + head.w + 1
    assert.ok(onHead(ax, ay) || onHead(ex, ey), 'one end is on the collapsed header')
  }
})

test('a message line to a folded node ends at its chips, not at the empty far end of the chip line', async () => {
  const snap = await snapshot()
  let checked = 0
  for (const width of [420, 900, 1200]) {
    for (const n of snap.nodes) {
      const view = layout(snap, { width, selected: n.id })
      for (const a of view.arcs) {
        const row = view.rows.find((r) => !r.expanded && r.nodes.some((x) => x.id === a.other))
        if (!row) continue
        const nums = (a.d.match(/-?[\d.]+/g)).map(Number)
        const ends = [[nums[0], nums[1]], [nums[nums.length - 2], nums[nums.length - 1]]]
        const end = ends.find(([, y]) => y >= row.y && y <= row.y + row.h)
        assert.ok(end, 'one end is on the chip line')
        const reach = Math.min(row.w, 60 + 130 * row.nodes.length)
        assert.ok(end[0] >= row.x - 1 && end[0] <= row.x + reach + 1, `end x ${end[0]} within the chips (≤ ${row.x + reach})`)
        checked++
      }
    }
  }
  assert.ok(checked > 0, 'the fixture has a line to a folded node')
})

test('at most MAX_MOVING nodes move: waiting first, then running cards and bot headers, top to bottom', async () => {
  for (const crowd of [false, true]) {
    const snap = await snapshot({ crowd })
    for (const width of WIDTHS) {
      const view = layout(snap, { width })
      const waits = view.cards.filter((c) => c.waitId)
      const running = [...view.cards.filter((c) => !c.waitId && c.node.state === 'running').map((c) => ({ key: `c:${c.id}`, y: c.y })), ...view.groups.filter((g) => g.node && g.node.state === 'running').map((g) => ({ key: `g:${g.id}`, y: g.y }))]
      assert.ok(waits.length + running.length > MAX_MOVING, `${width}: ${waits.length} + ${running.length}`)
      assert.equal(view.moving.size, MAX_MOVING)
      for (const c of waits) assert.ok(view.moving.has(`c:${c.id}`), `${width}: waiting on ${c.id} moves`)
      const movingRunning = running.filter((r) => view.moving.has(r.key))
      assert.equal(movingRunning.length, MAX_MOVING - waits.length)
      const lowest = Math.max(...movingRunning.map((r) => r.y))
      for (const r of running) if (!view.moving.has(r.key)) assert.ok(r.y >= lowest, `${width}: ${r.key} is above a moving node but still`)
    }
  }
})

test('the preview frame has the same element ids as the real panel page', () => {
  const ids = (html) => [...html.matchAll(/id="([^"]+)"/g)].map((m) => m[1]).sort()
  const panel = readFileSync(new URL('../src/ui/index.html', import.meta.url), 'utf8')
  const frame = readFileSync(new URL('../dev/frame.html', import.meta.url), 'utf8')
  assert.deepEqual(ids(frame), ids(panel))
})
