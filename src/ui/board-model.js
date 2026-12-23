export const QUIET = 'quiet'
export const HUES = Object.freeze([229, 275, 168, 199, 312, 252, 184, 293])
export const DAY_MS = 24 * 60 * 60 * 1000
export const MAX_DONE = 6
export const MAX_ROWS = 6
export const NO_AGENT = 'In progress, no agent running'

export const isSession = (n) => n.kind === 'agent' || n.kind === 'chat'
export const isRunning = (n) => isSession(n) && n.state === 'running'
export const recent = (n, now) => n.t != null && now - n.t < DAY_MS
const newest = (a, b) => (b.t ?? 0) - (a.t ?? 0)

export const askOf = (node) => (node.ask ? 'item' : node.state === 'waiting' && (isSession(node) || node.kind === 'item') ? 'talk' : null)
export const nameOf = (node) => (node.kind === 'agent' ? node.title.replace(/^[\w-]+ · /, '') : node.kind === 'item' ? node.title.replace(/^#\d+ /, '') : node.title)

export function hueOf(name) {
  let h = 0x811c9dc5
  for (const ch of name) h = Math.imul(h ^ ch.codePointAt(0), 0x01000193)
  return HUES[(h >>> 0) % HUES.length]
}

export function nextHue(title, used, bots = []) {
  const apart = (hue) => Math.min(360, ...used.map((h) => Math.min(Math.abs(h - hue), 360 - Math.abs(h - hue))))
  const start = HUES.indexOf(hueOf(title))
  const turn = HUES.map((_, i) => HUES[(start + i) % HUES.length])
  const times = (hue) => used.filter((h) => h === hue).length + (bots.includes(hue) ? 0.5 : 0)
  return turn.reduce((best, hue) => (times(hue) < times(best) || (times(hue) === times(best) && apart(hue) > apart(best)) ? hue : best))
}

function colour(frames, hues) {
  const [bots, trees] = [frames.filter((f) => f.home.kind === 'bot'), frames.filter((f) => f.home.kind !== 'bot')]
  for (const f of bots) f.hue = f.home.hue ?? hueOf(f.home.title)
  for (const id of [...hues.keys()]) if (!trees.some((f) => f.home.id === id && f.home.hue === undefined)) hues.delete(id)
  for (const { home } of trees) {
    if (home.hue !== undefined || hues.has(home.id)) continue
    const used = [...trees.flatMap((f) => f.home.hue ?? []), ...hues.values()]
    hues.set(home.id, nextHue(home.title, used, bots.map((f) => f.hue)))
  }
  for (const f of trees) f.hue = f.home.hue ?? hues.get(f.home.id)
}

export function readShown(snapshot, { held = new Set(), now }) {
  const { nodes } = snapshot
  const byId = new Map(nodes.map((n) => [n.id, n]))
  const parentOf = (n) => (n?.parent ? byId.get(n.parent) : null)
  const up = (node, test) => {
    for (let n = node; n; n = parentOf(n)) if (test(n)) return n
    return null
  }

  const itemsOf = new Map()
  const link = (item, workspace) => {
    if (item?.kind !== 'item' || workspace?.kind !== 'workspace' || item.state === 'dim') return
    itemsOf.set(workspace.id, [...(itemsOf.get(workspace.id) ?? []), item].sort(newest))
  }
  for (const n of nodes) if (n.kind === 'workspace') link(parentOf(n), n)
  for (const l of snapshot.links) if (l.kind === 'dispatch') link(byId.get(l.from), byId.get(l.to))

  const itemsFor = (node) => {
    const mates = nodes.filter((n) => n.kind === 'agent' && n.parent === node.parent).map((n) => n.id)
    return (itemsOf.get(node.parent) ?? []).filter((item) => {
      const here = (item.doers ?? []).filter((id) => mates.includes(id))
      return !here.length || here.includes(node.id)
    })
  }

  const shown = new Set(nodes.filter((n) => askOf(n) || (n.kind === 'item' && (n.wait || n.state === 'active')) || (isSession(n) && (isRunning(n) || held.has(n.id) || (n.state === 'failed' && recent(n, now))))))
  for (const n of shown) {
    if (n.kind === 'item' && parentOf(n)?.kind === 'chat') shown.add(parentOf(n))
    if (n.kind !== 'agent') continue
    const items = itemsFor(n)
    for (const item of items) shown.add(item)
    if (!items.length && byId.has(n.sender)) shown.add(byId.get(n.sender))
  }

  const homeOf = (node) => up(node, (n) => n.kind === (node.kind === 'chat' ? 'bot' : 'workspace')) ?? node
  return { byId, parentOf, up, itemsFor, shown, homeOf }
}

export const homesOf = ({ shown, homeOf }) => [...new Set([...shown].filter(isSession).map(homeOf))]

export function buildBoard(snapshot, { held = new Set(), now = Date.now(), hues = new Map(), order = new Map() } = {}) {
  const { nodes } = snapshot
  const { byId, parentOf, up, itemsFor, shown, homeOf } = readShown(snapshot, { held, now })
  const where = new Map()
  const tiles = new Map()
  const add = (tile, list) => {
    tiles.set(tile.id, tile)
    for (const n of list) if (!where.has(n.id)) where.set(n.id, tile.id)
  }
  const asks = nodes.filter(askOf)
  for (const node of asks.filter((n) => askOf(n) === 'item')) add({ id: node.id, kind: 'ask', zone: 'need', node, from: nameOf(node) }, [node])
  const frames = new Map()
  for (const node of [...shown].filter(isSession).sort((a, b) => (askOf(b) ? 1 : 0) - (askOf(a) ? 1 : 0) || (isRunning(b) ? 1 : 0) - (isRunning(a) ? 1 : 0) || newest(a, b))) {
    const home = homeOf(node)
    const id = `f-${node.kind === 'chat' ? node.id : home.id}`
    if (!frames.has(id)) frames.set(id, { id, kind: 'frame', zone: 'idle', home, sub: home.kind === 'bot' ? 'bot home' : home.sub, prs: nodes.filter((n) => n.kind === 'pr' && n.parent === home.id), cards: [] })
    frames.get(id).cards.push(node)
  }
  colour([...frames.values()], hues)
  for (const frame of frames.values()) {
    if (frame.cards.some(askOf)) frame.zone = 'need'
    else if (frame.cards.some(isRunning)) frame.zone = 'run'
    else if (frame.cards.some((n) => n.state === 'failed')) frame.zone = 'failed'
    frame.live = frame.cards.some(isRunning)
    frame.cards = frame.cards.map((node) => {
      const items = node.kind === 'agent' ? itemsFor(node) : []
      const mine = items.filter((item) => item.doers?.includes(node.id) || frame.cards.length === 1)
      return { node, items, title: nameOf(mine[0] ?? node), also: mine.slice(1).map(nameOf), tip: mine.length ? mine.map((i) => i.title).join('\n') : node.title }
    })
    add(frame, [...frame.cards.map((c) => c.node), frame.home, ...frame.prs])
  }
  for (const node of shown) if (node.kind === 'item' && !node.ask) add({ id: node.id, kind: 'item', zone: askOf(node) ? 'need' : 'item', node, title: nameOf(node) }, [node])

  const ties = []
  const tie = (a, b, card = null, live = false) => {
    if (!a || a === b || ties.some((t) => t.a === a && t.b === b && t.card === card)) return
    ties.push({ id: `${a}|${b}|${card ?? ''}`, a, b, card, busy: live })
  }
  for (const tile of tiles.values()) {
    tile.under = null
    if (tile.kind !== 'frame') {
      if (parentOf(tile.node)?.kind === 'chat') tie(where.get(tile.node.parent), tile.id)
      continue
    }
    for (const { node, items } of tile.cards) {
      const one = tile.cards.length > 1 ? node.id : null
      for (const item of items) tie(where.get(item.id), tile.id, item.doers?.includes(node.id) ? one : null, isRunning(node))
      if (node.kind === 'agent' && !items.length) tie(where.get(node.sender), tile.id, one, isRunning(node))
    }
  }
  const newer = (a, b) => (tiles.get(b.a).node?.t ?? 0) - (tiles.get(a.a).node?.t ?? 0)
  for (const tile of tiles.values()) {
    const from = ties.filter((t) => t.b === tile.id)
    tile.under = [...from.filter((t) => tiles.get(t.a).kind !== 'frame').sort(newer), ...from][0]?.a ?? null
  }
  for (const tile of tiles.values()) {
    const path = new Set([tile.id])
    for (let t = tiles.get(tile.under); t; t = tiles.get(t.under)) {
      if (path.has(t.id)) {
        tile.under = null
        break
      }
      path.add(t.id)
    }
  }
  const colOf = (tile) => {
    if (tile.kind !== 'frame') return 1
    return tile.under ? Math.max(2, colOf(tiles.get(tile.under)) + 1) : 0
  }
  const list = [...tiles.values()]
  for (const tile of list) tile.col = colOf(tile)
  const into = new Map(list.map((t) => [t.id, ties.filter((l) => l.a === t.id).map((l) => tiles.get(l.b))]))
  const below = (tile, seen = new Set()) => (seen.has(tile) ? seen : into.get(tile.id).reduce((all, t) => below(t, all), seen.add(tile)))
  const under = new Map(list.map((t) => [t.id, [...below(t)]]))
  for (const t of ties) t.live = tiles.get(t.b).kind === 'frame' ? t.busy || ties.some((l) => l.a === t.b && l.busy) : under.get(t.b).some((tile) => tile.live)
  const waits = list.filter((t) => t.kind === 'item' && t.zone === 'item' && (t.node.wait || t.node.state === 'active') && !under.get(t.id).some((b) => b.live))
  for (const t of waits) {
    t.zone = 'wait'
    t.idle = !t.node.wait
  }

  const when = (tile) => (tile.kind === 'frame' ? Math.max(...tile.cards.map((c) => c.node.t ?? 0)) : tile.node.t ?? 0)
  const RANKS = { need: 0, run: 1, failed: 1, item: 2, wait: 2, idle: 3 }
  const rank = (tile) => Math.min(...under.get(tile.id).map((t) => RANKS[t.zone]))
  for (const id of [...order.keys()]) if (!tiles.has(id)) order.delete(id)
  const oldest = list.filter((t) => t.kind === 'ask').sort((a, b) => when(a) - when(b))
  const newestFirst = list.filter((t) => t.kind !== 'ask').sort((a, b) => when(b) - when(a))
  for (const tile of [...oldest, ...newestFirst]) if (!order.has(tile.id)) order.set(tile.id, Math.max(0, ...order.values()) + 1)
  const first = (a, b) => rank(a) - rank(b) || order.get(a.id) - order.get(b.id)
  const botOf = (tile) => up(tile.node ?? tile.cards[0].node, (n) => n.kind === 'bot')?.id ?? ''
  const sorted = []
  const visit = (tile, block) => {
    if (sorted.includes(tile)) return
    tile.block = block
    sorted.push(tile)
    for (const kid of list.filter((t) => t.under === tile.id).sort(first)) {
      visit(kid, block)
      for (const l of ties) if (l.b === kid.id && tiles.get(l.a).under === tile.under) visit(tiles.get(l.a), block)
    }
  }
  const roots = list.filter((t) => !t.under).sort(first)
  const bots = [...new Set(roots.map(botOf))].sort((a, b) => (a ? 0 : 1) - (b ? 0 : 1))
  for (const bot of bots) for (const root of roots.filter((t) => botOf(t) === bot).sort((a, b) => a.col - b.col)) visit(root, bot)

  const things = nodes.filter((n) => !where.has(n.id) && ['item', 'workspace', 'chat'].includes(n.kind))
  const shut = new Set(things.map((n) => n.id))
  const single = things.filter((n) => !(n.kind === 'workspace' && shut.has(n.parent) && byId.get(n.parent).kind === 'item'))
  if (single.length) {
    const groups = snapshot.groups
      .map((g) => ({ id: g.id, title: g.title, kind: g.kind, rows: single.filter((n) => n.group === g.id).sort(newest).map((node) => ({ node, title: nameOf(node), text: '', tip: node.title })) }))
      .filter((g) => g.rows.length)
    add({ id: QUIET, kind: 'quiet', zone: 'quiet', col: 0, under: null, block: QUIET, groups, count: single.length, repos: groups.filter((g) => g.kind === 'repo').length, done: single.filter((n) => n.kind === 'item' && n.state === 'dim').length }, things)
    sorted.push(tiles.get(QUIET))
  }
  for (const n of nodes) {
    if (where.has(n.id)) continue
    const near = up(n, (p) => where.has(p.id))
    if (near && n.kind !== 'unknown') where.set(n.id, where.get(near.id))
  }
  return { tiles: sorted, byId, where, ties, counts: { need: asks.length, run: nodes.filter(isRunning).length, wait: waits.length, failed: nodes.filter((n) => isSession(n) && n.state === 'failed' && recent(n, now)).length } }
}

export function buildActivity(snapshot, now, answered = new Set()) {
  const pick = (test) => snapshot.nodes.filter(test).sort(newest).map((n) => ({ id: n.id, title: nameOf(n), t: n.t }))
  return [
    { key: 'need', title: 'Needs you', rows: pick((n) => askOf(n) && !answered.has(n.id)) },
    { key: 'run', title: 'Running', rows: pick(isRunning) },
    { key: 'failed', title: 'Just failed', rows: pick((n) => isSession(n) && n.state === 'failed' && recent(n, now)) },
    { key: 'done', title: 'Just done', rows: pick((n) => n.kind === 'agent' && n.state === 'dim' && recent(n, now)).slice(0, MAX_DONE) }
  ].filter((section) => section.rows.length)
}
