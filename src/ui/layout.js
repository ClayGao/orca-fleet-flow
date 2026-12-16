export const METRICS = Object.freeze({
  pad: 8,
  groupH: 30,
  groupGap: 12,
  chipH: 22,
  indent: 16,
  lineH: 30,
  lineGap: 5,
  minLineW: 200,
  cardH: 60,
  waitH: 20,
  minCardW: 116,
  maxCardW: 200,
  minColGap: 26,
  maxColGap: 80,
  rowGap: 8,
  tagGap: 11
})

export const MAX_MOVING = 6

export function linkCount(link) {
  if (link.kind !== 'msg') return 0
  return (link.tip.match(/\d+/g) ?? []).reduce((sum, n) => sum + Number(n), 0)
}

export function layout(snapshot, view) {
  const M = METRICS
  const collapsed = view.collapsed ?? new Set()
  const expanded = view.expanded ?? new Set()
  const width = Math.max(view.width, M.minLineW + 2 * M.pad)

  const byId = new Map(snapshot.nodes.map((n) => [n.id, n]))
  const kids = new Map()
  for (const n of snapshot.nodes) {
    if (!n.parent) continue
    const list = kids.get(n.parent) ?? []
    list.push(n)
    kids.set(n.parent, list)
  }
  const isHeaderNode = (n) => n.kind === 'bot' && !n.parent
  const dimMemo = new Map()
  const allDim = (n) => {
    const hit = dimMemo.get(n.id)
    if (hit !== undefined) return hit
    const v = n.kind !== 'wait' && n.state === 'dim' && (kids.get(n.id) ?? []).every(allDim)
    dimMemo.set(n.id, v)
    return v
  }
  const level = (n) => {
    const p = n.parent ? byId.get(n.parent) : null
    if (!p) return 0
    if (isHeaderNode(p)) return 0
    return level(p) + 1
  }
  const waitOf = (n) => (kids.get(n.id) ?? []).find((k) => k.kind === 'wait') ?? null

  const entriesOf = (key, list) => {
    const rest = list.filter((n) => n.kind !== 'wait')
    const fold = rest.filter(allDim)
    const out = rest.filter((n) => !allDim(n)).map((node) => ({ type: 'card', node }))
    if (fold.length) {
      const rowKey = `dim-${key}`
      const open = expanded.has(rowKey)
      out.push({ type: 'row', key: rowKey, nodes: fold, expanded: open })
      if (open) for (const node of fold) out.push({ type: 'card', node })
    }
    return out
  }
  const childEntries = (n) => entriesOf(n.id, kids.get(n.id) ?? [])

  const byGroup = new Map()
  for (const n of snapshot.nodes) {
    const list = byGroup.get(n.group) ?? []
    list.push(n)
    byGroup.set(n.group, list)
  }
  const plans = snapshot.groups.map((group) => {
    const nodes = byGroup.get(group.id) ?? []
    const roots = nodes.filter((n) => !n.parent)
    const header = roots.length === 1 && isHeaderNode(roots[0]) ? roots[0] : null
    const top = header ? kids.get(header.id) ?? [] : roots
    let cols = 1
    for (const n of nodes) if (n.kind !== 'wait' && !isHeaderNode(n)) cols = Math.max(cols, level(n) + 1)
    return { group, header, top, cols }
  })

  const needFor = (cols) => 2 * M.pad + cols * M.minCardW + (cols - 1) * M.minColGap
  const need = Math.max(...plans.map((p) => needFor(p.cols)), 0)
  const orientation = width >= need ? 'ltr' : 'ttb'

  const groups = []
  const cards = []
  const rows = []
  const tree = []
  const cardById = new Map()
  const rowOfNode = new Map()

  const msgCount = new Map()
  for (const link of snapshot.links) {
    const n = linkCount(link)
    if (!n) continue
    for (const id of [link.from, link.to]) msgCount.set(id, (msgCount.get(id) ?? 0) + n)
  }

  const addCard = (node, r) => {
    const wait = waitOf(node)
    const card = { ...r, id: node.id, node, waitId: wait ? wait.id : null, msg: msgCount.get(node.id) ?? 0 }
    cards.push(card)
    cardById.set(node.id, card)
    return card
  }
  const markFolded = (n, where) => {
    rowOfNode.set(n.id, where)
    const stack = [...(kids.get(n.id) ?? [])]
    while (stack.length) {
      const k = (stack.pop())
      if (!rowOfNode.has(k.id)) rowOfNode.set(k.id, where)
      stack.push(...(kids.get(k.id) ?? []))
    }
  }
  const addRow = (e, r) => {
    const row = { ...r, key: e.key, nodes: e.nodes, expanded: e.expanded }
    rows.push(row)
    if (!e.expanded) for (const n of e.nodes) markFolded(n, row)
    return row
  }

  let y = M.pad
  for (const plan of plans) {
    const isCollapsed = collapsed.has(plan.group.id)
    const box = {
      id: plan.group.id,
      group: plan.group,
      x: M.pad,
      y,
      w: width - 2 * M.pad,
      h: M.groupH,
      collapsed: isCollapsed,
      nodeId: plan.header ? plan.header.id : null,
      node: plan.header,
      chips: null,
      chipKey: null
    }
    groups.push(box)
    const top = isCollapsed ? [] : entriesOf(plan.group.id, plan.top)
    const only = top.length === 1 && top[0].type === 'row' ? top[0] : null
    if (only && !only.expanded && !plan.header) {
      box.chips = only.nodes
      box.chipKey = only.key
      for (const n of only.nodes) markFolded(n, box)
      y += M.groupH + M.lineGap
      continue
    }
    y += M.groupH + (orientation === 'ltr' ? M.rowGap + 2 : M.lineGap)
    if (!isCollapsed) y = orientation === 'ltr' ? placeLtr(top, plan.cols, y) : placeTtb(top, y)
    y += M.groupGap
  }
  const height = y + M.pad

  function placeTtb(top, y0) {
    const maxLevel = Math.max(0, Math.floor((width - 2 * M.pad - M.minLineW) / M.indent))
    let yy = y0
    const walk = (list, lvl, parent) => {
      for (const e of list) {
        const x = M.pad + Math.min(lvl, maxLevel) * M.indent
        const w = width - M.pad - x
        if (e.type === 'row') {
          const row = addRow(e, { x, y: yy, w, h: M.chipH })
          if (parent) tree.push({ id: `t-${row.key}`, ...spine(parent, x, yy + M.chipH / 2), state: 'dim', to: row.key })
          yy += M.chipH + M.lineGap
          continue
        }
        const card = addCard(e.node, { x, y: yy, w, h: M.lineH })
        if (parent) tree.push({ id: `t-${card.id}`, ...spine(parent, x, yy + M.lineH / 2), state: e.node.state, to: card.id })
        yy += M.lineH + M.lineGap
        walk(childEntries(e.node), lvl + 1, card)
      }
    }
    walk(top, 0, null)
    return yy - M.lineGap
  }
  function spine(p, ex, ey) {
    const sx = p.x + 8
    const sy = p.y + p.h
    const r = Math.min(7, Math.max(2, ex - sx - 1), Math.max(2, ey - sy))
    const d = ex > sx + 1 ? `M ${sx} ${sy} V ${ey - r} Q ${sx} ${ey} ${sx + r} ${ey} H ${ex}` : `M ${sx} ${sy} V ${ey}`
    return { d, a: ([sx, sy]), b: ([ex, ey]) }
  }

  function placeLtr(top, cols, y0) {
    const inner = width - 2 * M.pad
    const cw = Math.min(M.maxCardW, (inner - (cols - 1) * M.minColGap) / cols)
    const gap = cols > 1 ? Math.min(M.maxColGap, Math.max(M.minColGap, (inner - cols * cw) / (cols - 1))) : 0
    const colX = (c) => M.pad + c * (cw + gap)
    const placeList = (list, col, yTop, parent) => {
      let yy = yTop
      let bottom = yTop
      for (const e of list) {
        bottom = place(e, col, yy, parent)
        yy = bottom + M.rowGap
      }
      return bottom
    }
    const place = (e, col, yTop, parent) => {
      const x = colX(col)
      if (e.type === 'row') {
        const row = addRow(e, { x, y: yTop, w: width - M.pad - x, h: M.chipH })
        if (parent) tree.push({ id: `t-${row.key}`, ...curve(parent, x, yTop + M.chipH / 2, gap), state: 'dim', to: row.key })
        return yTop + M.chipH
      }
      const top = yTop + (e.node.edge ? M.tagGap : 0)
      const wait = waitOf(e.node)
      const card = addCard(e.node, { x, y: top, w: cw, h: M.cardH + (wait ? M.waitH : 0) })
      if (parent) tree.push({ id: `t-${card.id}`, ...curve(parent, x, top + M.cardH / 2, gap), state: e.node.state, to: card.id })
      const below = childEntries(e.node)
      const kidsBottom = below.length ? placeList(below, col + 1, yTop, card) : yTop
      return Math.max(top + card.h, kidsBottom)
    }
    return placeList(top, 0, y0, null)
  }
  function curve(p, ex, ey, gap) {
    const sx = p.x + p.w
    const sy = p.y + M.cardH / 2
    const k = Math.max(8, gap / 2)
    const d = `M ${sx} ${sy} C ${sx + k} ${sy} ${ex - k} ${ey} ${ex} ${ey}`
    return { d, a: ([sx, sy]), b: ([ex, ey]) }
  }

  const selected = view.selected && (byId.has(view.selected) ? view.selected : null)
  const arcs = []
  const linked = new Set()
  if (selected) {
    const boxByGroup = new Map(groups.map((g) => [g.id, g]))
    const anchor = (id) => {
      const n = byId.get(id)
      if (!n) return null
      const card = cardById.get(id) ?? (n.kind === 'wait' && n.parent ? cardById.get(n.parent) : undefined)
      if (card) return { x: card.x, y: card.y, w: card.w, h: orientation === 'ltr' ? M.cardH : card.h }
      const row = rowOfNode.get(id)
      if (row) return chipReach((row))
      return boxByGroup.get(n.group) ?? null
    }
    const chipReach = (r) => {
      const nodes = 'nodes' in r ? r.nodes : r.chips ?? []
      let w = 'nodes' in r ? 6 : 20 + Math.min(r.w * 0.38, textWidth(r.group.title, 12)) + 8
      w += textWidth(`quiet ${nodes.length}`, 10.5) + 6
      for (const n of nodes) w += Math.min(100, textWidth(n.title, 10.5) + 24) + 4
      return { x: r.x, y: r.y, w: Math.min(r.w, w), h: r.h }
    }
    for (const link of snapshot.links) {
      if (link.from !== selected && link.to !== selected) continue
      const a = anchor(link.from)
      const b = anchor(link.to)
      if (!a || !b || a === b || (a.x === b.x && a.y === b.y)) continue
      const other = link.from === selected ? link.to : link.from
      linked.add(other)
      const { d, mx, my } = connect(a, b)
      const label = link.label
      arcs.push({ id: link.id, link, d, x: clamp(mx, M.pad + 40, width - M.pad - 40), y: my, label, state: link.state, other })
    }
  }
  function connect(a, b) {
    const ac = { x: a.x + a.w / 2, y: a.y + a.h / 2 }
    const bc = { x: b.x + b.w / 2, y: b.y + b.h / 2 }
    let p0, p3, p1, p2
    if (b.x >= a.x + a.w + 4 || a.x >= b.x + b.w + 4) {
      const dir = bc.x > ac.x ? 1 : -1
      p0 = { x: dir > 0 ? a.x + a.w : a.x, y: ac.y }
      p3 = { x: dir > 0 ? b.x : b.x + b.w, y: bc.y }
      const k = Math.max(20, Math.abs(p3.x - p0.x) / 2)
      p1 = { x: p0.x + dir * k, y: p0.y }
      p2 = { x: p3.x - dir * k, y: p3.y }
    } else {
      const edge = Math.min(width - 3, Math.max(a.x + a.w, b.x + b.w) + 26)
      p0 = { x: Math.min(a.x + a.w - 10, width - 12), y: ac.y }
      p3 = { x: Math.min(b.x + b.w - 10, width - 12), y: bc.y }
      p1 = { x: edge, y: p0.y }
      p2 = { x: edge, y: p3.y }
    }
    const mx = (p0.x + 3 * p1.x + 3 * p2.x + p3.x) / 8
    const my = (p0.y + 3 * p1.y + 3 * p2.y + p3.y) / 8
    return { d: `M ${p0.x} ${p0.y} C ${p1.x} ${p1.y} ${p2.x} ${p2.y} ${p3.x} ${p3.y}`, mx, my }
  }

  return { orientation, need, width, height, groups, cards, rows, tree, arcs, selected, linked, moving: pickMoving(groups, cards) }
}

function pickMoving(groups, cards) {
  const wanted = [
    ...cards.filter((c) => c.waitId).map((c) => ({ key: `c:${c.id}`, rank: 0, x: c.x, y: c.y })),
    ...cards.filter((c) => !c.waitId && c.node.state === 'running').map((c) => ({ key: `c:${c.id}`, rank: 1, x: c.x, y: c.y })),
    ...groups.filter((g) => g.node && g.node.state === 'running').map((g) => ({ key: `g:${g.id}`, rank: 1, x: g.x, y: g.y }))
  ]
  wanted.sort((a, b) => a.rank - b.rank || a.y - b.y || a.x - b.x)
  return new Set(wanted.slice(0, MAX_MOVING).map((w) => w.key))
}

function clamp(v, lo, hi) {
  return Math.max(lo, Math.min(hi, v))
}

export function textWidth(text, size) {
  let w = 0
  for (const ch of text) w += /[\u2e80-\u9fff\u8c48-\ufaff\uff00-\uffef]/.test(ch) ? size : size * 0.6
  return Math.ceil(w)
}
