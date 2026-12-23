export const ROW_GAP = 18
export const MAX_TALK = 252

export const hits = (a, b, gap = 0) => a.x < b.x + b.w + gap && b.x < a.x + a.w + gap && a.y < b.y + b.h + gap && b.y < a.y + a.h + gap

export function slideClear(from, to) {
  const at = (t) => to.map((b, i) => ({ ...b, x: from[i].x + (b.x - from[i].x) * t, y: from[i].y + (b.y - from[i].y) * t }))
  for (let step = 0; step <= 40; step++) {
    const now = at(step / 40)
    if (now.some((a, i) => now.some((b, k) => k > i && hits(a, b)))) return false
  }
  return true
}

export function boundsOf(boxes) {
  if (!boxes.length) return { x: 0, y: 0, w: 1, h: 1 }
  const x = Math.min(...boxes.map((b) => b.x))
  const y = Math.min(...boxes.map((b) => b.y))
  return { x, y, w: Math.max(...boxes.map((b) => b.x + b.w)) - x, h: Math.max(...boxes.map((b) => b.y + b.h)) - y }
}

export const RUN_W = 372
export const ITEM_W = 304
export const LANE = 72
export const BLOCK_GAP = 64

export const widthOf = (tile) => (tile.kind === 'item' || tile.kind === 'ask' ? ITEM_W : RUN_W)
export const leftOf = (col) => (col === 0 ? 0 : col === 1 ? RUN_W + LANE : RUN_W + ITEM_W + 2 * LANE + (col - 2) * (RUN_W + LANE))

const PIN_GAP = 6

export const OPEN_W = leftOf(1) + ITEM_W

export function flowRight(tiles, pins = new Map(), { kept = null, first = null } = {}) {
  const spots = new Map()
  const fixed = []
  const pinned = new Set()
  const byId = new Map(tiles.map((t) => [t.id, t]))
  const clear = (x, y, w, h, near = ROW_GAP - 1) => {
    let at = y
    for (let over = true; over; ) {
      over = fixed.find((f) => hits({ x, y: at, w, h }, f, pinned.has(f) ? PIN_GAP : near))
      if (over) at = over.y + over.h + ROW_GAP
    }
    return at
  }
  const set = (t, spot) => {
    spots.set(t.id, spot)
    fixed.push(spot)
    if (pins.has(t.id)) pinned.add(spot)
    return spot
  }
  const put = (t, x, y, h = t.h) => set(t, { x, y: clear(x, y, t.w, h, pins.has(t.id) ? PIN_GAP : undefined), w: t.w, h })
  if (kept) {
    const stay = tiles.filter((t) => kept.has(t.id)).map((t) => ({ t, was: kept.get(t.id) }))
    const pushing = first !== null && kept.has(first)
    if (pushing) {
      const rank = ({ t }) => (t.id === first ? 0 : 1)
      for (const { t, was } of stay.sort((a, b) => rank(a) - rank(b) || a.was.y - b.was.y)) put(t, was.x, was.y, t.id === first ? t.h : was.h)
    } else {
      for (const { t, was } of stay) {
        const under = stay.filter(({ was: b }) => b.y > was.y && b.x < was.x + was.w + ROW_GAP - 1 && was.x < b.x + b.w + ROW_GAP - 1)
        const room = Math.min(Infinity, ...under.map(({ was: b }) => b.y - was.y - ROW_GAP))
        set(t, { ...was, h: Math.min(t.h, Math.max(was.h, room)) })
      }
    }
    const floor = Math.max(0, ...fixed.map((f) => f.y + f.h + ROW_GAP))
    for (const t of tiles) {
      if (spots.has(t.id)) continue
      const pin = pins.get(t.id)
      const from = spots.get(t.under)
      if (pin || !from) {
        put(t, pin?.x ?? leftOf(t.col), pin?.y ?? (t.col ? 0 : floor))
        continue
      }
      const x = Math.min(leftOf(t.col), leftOf(byId.get(t.under).col + 1))
      put(t, leftOf(t.col), clear(x, from.y, leftOf(t.col) + t.w - x, t.h))
    }
    return { spots }
  }
  for (const [id, pin] of [...pins].reverse()) if (byId.has(id)) put(byId.get(id), pin.x, pin.y)
  const slots = new Map()
  let ends = []
  let block = null
  const end = () => Math.max(0, ...ends.filter(Number.isFinite))
  for (const t of tiles) {
    const from = byId.get(t.under)
    const near = from ? slots.get(from.id) : null
    const jump = near && t.col > from.col + 1
    if (!near) {
      const top = end() + (block !== null && t.block !== block ? BLOCK_GAP - ROW_GAP : 0)
      if (t.col === 0 || t.block !== block) ends = ends.map(() => top)
      if (t.col === 0) ends = Array.from({ length: Math.max(ends.length, 3) }, () => top)
    }
    block = t.block
    const kids = tiles.some((k) => k.under === t.id && k.col === t.col + 1)
    const cols = jump ? Array.from({ length: t.col - from.col }, (_, i) => from.col + 1 + i) : [t.col, ...(kids ? [t.col + 1] : [])]
    const y = Math.max(near?.y ?? 0, ...cols.map((c) => ends[c] ?? 0))
    const slot = pins.has(t.id) ? { x: leftOf(t.col), y, w: t.w, h: t.h } : put(t, leftOf(t.col), y)
    slots.set(t.id, slot)
    for (const c of jump ? cols : [t.col]) ends[c] = slot.y + slot.h + ROW_GAP
  }
  return { spots }
}

const BEND = 12
const LANES = [0, -11, 11, -22, 22]

export function wiresOf(ties) {
  const groups = new Map()
  for (const t of ties) groups.set(t.a, [...(groups.get(t.a) ?? []), t])
  const lanes = []
  const paths = []
  const routes = new Map()
  const draw = (d, live) => paths.push({ d, live })
  for (const list of groups.values()) {
    const { x0, y0 } = list[0]
    const bent = list.filter((t) => t.x1 - x0 >= LANE - 1)
    for (const t of list.filter((l) => !bent.includes(l))) {
      const k = Math.max(LANE, Math.abs(t.x1 - x0) / 2)
      const d = `M ${x0} ${y0} C ${x0 + k} ${y0} ${t.x1 - k} ${t.y1} ${t.x1} ${t.y1}`
      draw(d, t.live)
      routes.set(t.id, d)
    }
    if (!bent.length) continue
    const [top, end] = [Math.min(y0, ...bent.map((t) => t.y1)), Math.max(y0, ...bent.map((t) => t.y1))]
    const taken = lanes.filter((l) => l.x0 === x0 && l.top < end + BEND && top < l.end + BEND).map((l) => l.lane)
    const lane = LANES.find((n) => !taken.includes(n)) ?? 0
    lanes.push({ x0, top, end, lane })
    const x = x0 + LANE / 2 + lane
    const side = (t) => (Math.abs(t.y1 - y0) < 2 ? 0 : Math.sign(t.y1 - y0))
    const near = (t) => Math.min(BEND, Math.abs(t.y1 - y0) / 2)
    const turn = (t) => `L ${x} ${t.y1 - side(t) * near(t)} Q ${x} ${t.y1} ${x + near(t)} ${t.y1} L ${t.x1} ${t.y1}`
    const start = (t, from) => `M ${from} ${y0} L ${x - near(t)} ${y0} Q ${x} ${y0} ${x} ${y0 + side(t) * near(t)}`
    const whole = (t, from = x0) => (side(t) ? `${start(t, from)} ${turn(t)}` : `M ${from} ${y0} L ${t.x1} ${y0}`)
    for (const t of bent) routes.set(t.id, whole(t))
    const far = (a, b) => Math.abs(b.y1 - y0) - Math.abs(a.y1 - y0)
    const ways = [-1, 0, 1].map((way) => bent.filter((t) => side(t) === way).sort(far)).filter((way) => way.length)
    ways.sort((a, b) => (b.some((t) => t.live) ? 1 : 0) - (a.some((t) => t.live) ? 1 : 0))
    ways.forEach((way, i) => {
      const main = way.find((t) => t.live) ?? way[0]
      draw(whole(main, i ? x - BEND : x0), main.live)
      if (main !== way[0]) draw(`M ${x} ${main.y1 - side(main) * near(main)} ${turn(way[0])}`, false)
      for (const t of way) if (t !== main && t !== way[0]) draw(Math.abs(t.y1 - y0) < 2 * BEND ? whole(t, x - BEND) : `M ${x} ${t.y1 - side(t) * near(t)} ${turn(t)}`, t.live)
    })
  }
  return { paths, routes }
}

export function nextReads(list, now, max) {
  return list
    .filter((r) => now - r.at >= r.every)
    .sort((a, b) => (b.first ? 1 : 0) - (a.first ? 1 : 0) || a.at - b.at)
    .slice(0, max)
}
