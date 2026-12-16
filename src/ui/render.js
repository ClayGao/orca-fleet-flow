import { textWidth } from './layout.js'

const SVG = 'http://www.w3.org/2000/svg'

const BEAT_LCM = 7200
export function onBeat(e, behind = 0) {
  const style = (e).style
  style.animationDelay = `${-((((performance.now() - behind) % BEAT_LCM) + BEAT_LCM) % BEAT_LCM).toFixed(0)}ms`
}

export const KIND_WORDS = Object.freeze({
  bot: 'Bot',
  chat: 'Chat',
  item: 'Item',
  workspace: 'Workspace',
  agent: 'Agent',
  pr: 'PR',
  wait: 'Waiting',
  unknown: 'Unknown'
})

export const STATE_MARKS = Object.freeze({ running: '●', waiting: '◆', active: '▶', failed: '✕', normal: '○', dim: '·' })

const ICONS = Object.freeze({
  bot: ['M12 8V4H8', 'M4 8h16a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2v-8a2 2 0 0 1 2-2z', 'M9 13v2', 'M15 13v2'],
  chat: ['M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z'],
  item: ['M9 11l3 3L21 5', 'M21 12v7a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11'],
  workspace: ['M4 20h16a2 2 0 0 0 2-2V8a2 2 0 0 0-2-2h-7.9a2 2 0 0 1-1.7-.9l-.8-1.2A2 2 0 0 0 7.9 3H4a2 2 0 0 0-2 2v13a2 2 0 0 0 2 2z'],
  agent: ['M12 3l1.9 5.8L20 10.5l-6.1 1.9L12 18l-1.9-5.6L4 10.5l6.1-1.7z', 'M19 17v4', 'M17 19h4'],
  pr: ['M18 15a3 3 0 1 0 0 6 3 3 0 0 0 0-6z', 'M6 3a3 3 0 1 0 0 6 3 3 0 0 0 0-6z', 'M6 9v12', 'M13 6h3a2 2 0 0 1 2 2v7'],
  wait: ['M12 22a10 10 0 1 0 0-20 10 10 0 0 0 0 20z', 'M12 7v5l3 2'],
  unknown: ['M12 22a10 10 0 1 0 0-20 10 10 0 0 0 0 20z', 'M9.1 9a3 3 0 0 1 5.8 1c0 2-3 3-3 3', 'M12 17h.01']
})

function icon(kind) {
  const tile = document.createElement('span')
  tile.className = `ico k-${kind}`
  const box = svg('svg', { viewBox: '0 0 24 24', 'aria-hidden': 'true' })
  for (const d of ICONS[(kind)] ?? ICONS.unknown) box.appendChild(svg('path', { d }))
  tile.appendChild(box)
  return tile
}

export function ago(t, now) {
  if (t == null || !Number.isFinite(t)) return ''
  const s = Math.max(0, Math.round((now - t) / 1000))
  if (s < 45) return 'now'
  const m = Math.round(s / 60)
  if (m < 60) return `${m}m ago`
  const h = Math.round(m / 60)
  if (h < 36) return `${h}h ago`
  return `${Math.round(h / 24)}d ago`
}

function el(tag, cls, text) {
  const e = document.createElement(tag)
  if (cls) e.className = cls
  if (text !== undefined) e.textContent = text
  return e
}

function svg(tag, attrs = {}) {
  const e = document.createElementNS(SVG, tag)
  for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, String(v))
  return e
}

function halo() {
  const e = el('i', 'halo')
  e.setAttribute('aria-hidden', 'true')
  return e
}

function onActivate(e, fn) {
  e.addEventListener('click', (ev) => {
    ev.stopPropagation()
    fn()
  })
  e.addEventListener('keydown', (ev) => {
    if (ev.key === 'Enter' || ev.key === ' ') {
      ev.preventDefault()
      ev.stopPropagation()
      fn()
    }
  })
}

const kindWord = (node) => KIND_WORDS[(node.kind)] ?? node.kind
const markOf = (state) => STATE_MARKS[(state)] ?? '○'

export function createRenderer({ canvas, svgLayer, onOpen, onToggleGroup, onToggleRow, onSelect }) {
  const cards = new Map()
  const rows = new Map()
  const heads = new Map()
  const lines = new Map()

  const treeLayer = svg('g', { class: 'tree-lines' })
  const treeByState = {}
  for (const state of ['dim', 'normal', 'active', 'failed', 'waiting', 'running']) {
    treeByState[state] = (svg('g'))
    treeLayer.appendChild(treeByState[state])
  }
  svgLayer.append(treeLayer)

  const flows = [0, 1, 2].map((i) => svg('svg', { class: `flow p${i}`, 'aria-hidden': 'true' }))
  canvas.append(...flows)
  let flowSig = ''

  const over = (svg('svg', { class: 'over', 'aria-hidden': 'true' }))
  const defs = svg('defs')
  for (const state of ['normal', 'waiting']) {
    const marker = svg('marker', { id: `ff-arrow-${state}`, viewBox: '0 0 6 6', refX: '5', refY: '3', markerWidth: '6', markerHeight: '6', orient: 'auto' })
    marker.appendChild(svg('path', { d: 'M 0 0 L 6 3 L 0 6 z', class: `arrow s-${state}` }))
    defs.appendChild(marker)
  }
  const portLayer = svg('g', { class: 'ports' })
  const arcLayer = svg('g', { class: 'arcs' })
  over.append(defs, portLayer, arcLayer)
  canvas.appendChild(over)
  let arcSig = ''
  let portSig = ''

  function cardSig(card) {
    const n = card.node
    return JSON.stringify([n.kind, n.title, n.sub, n.state, n.word, n.badge ?? '', n.edge ?? null, n.click, n.url ?? '', card.waitId, card.msg])
  }

  function fillCard(root, card, holder) {
    const node = card.node
    root.replaceChildren()
    root.className = `card k-${node.kind} s-${node.state}${node.click ? ' clickable' : ''}${card.waitId ? ' has-wait' : ''}`
    if (node.state === 'running') root.appendChild(halo())
    if (node.click) {
      root.setAttribute('role', 'button')
      root.tabIndex = 0
    } else {
      root.removeAttribute('role')
      root.removeAttribute('tabindex')
    }
    const l1 = el('div', 'l1')
    l1.append(icon(node.kind), el('span', 'kind', kindWord(node)), el('span', 'mark', markOf(node.state)), el('span', `word s-${node.state}`, node.word))
    const l2 = el('div', 'l2')
    l2.append(el('span', 'title', node.title))
    const l3 = el('div', 'l3')
    l3.append(el('span', 'meta', node.sub), el('span', 'time'))
    root.append(l1, l2, l3)
    if (node.edge) root.appendChild(el('span', `edge-tag s-${node.edge.state}`, node.edge.text))
    if (node.badge || card.msg) {
      const badges = el('span', 'badges')
      if (node.badge) badges.appendChild(el('span', 'badge', node.badge))
      if (card.msg) {
        const b = el('button', 'msgbtn', `✉ ${card.msg}`)
        b.setAttribute('type', 'button')
        b.setAttribute('aria-label', `Messages of "${node.title}" (${card.msg})`)
        b.title = 'Show message lines'
        onActivate(b, () => onSelect(holder.card.id))
        badges.appendChild(b)
      }
      l3.appendChild(badges)
    }
    if (card.waitId) {
      const w = el('button', 'waitbtn', '◆ Your call')
      w.prepend(halo())
      w.setAttribute('type', 'button')
      w.title = "Open the bot's home"
      onActivate(w, () => onOpen({ id: holder.card.waitId, kind: 'wait' }))
      root.appendChild(w)
    }
    root.title = [node.title, node.sub, node.edge ? node.edge.text : '', node.word].filter(Boolean).join('\n')
    root.setAttribute('aria-label', `${kindWord(node)} ${node.title}, ${node.word}`)
  }

  function fillRow(root, row) {
    root.replaceChildren()
    root.className = `dimrow${row.expanded ? ' open' : ''}`
    root.setAttribute('role', 'button')
    root.setAttribute('aria-expanded', String(row.expanded))
    root.tabIndex = 0
    if (row.expanded) {
      root.appendChild(el('span', 'dimcount', `hide ${row.nodes.length} quiet`))
    } else {
      root.appendChild(el('span', 'dimcount', `quiet ${row.nodes.length}`))
      for (const n of row.nodes) root.appendChild(el('span', `chip k-${n.kind}`, n.title))
    }
    root.title = row.expanded ? 'Hide' : `Show: ${row.nodes.map((n) => n.title).join(', ')}`
  }

  function fillHead(root, box) {
    const group = box.group
    root.replaceChildren()
    root.className = `group-head g-${group.kind}${box.collapsed ? ' collapsed' : ''}${box.chips ? ' idle' : ''}${box.node ? ` s-${box.node.state}` : ''}`
    const counts = el('span', 'gcount')
    if (group.running) counts.appendChild(el('span', 'stat s-running', `${group.running} running`))
    if (group.waiting) counts.appendChild(el('span', 'stat s-waiting', `${group.waiting} waiting`))
    counts.appendChild(el('span', 'stat', `${group.all} total`))
    const toggle = el('span', 'gtoggle')
    toggle.setAttribute('role', 'button')
    toggle.tabIndex = 0
    if (box.chips) {
      toggle.setAttribute('aria-expanded', 'false')
      toggle.append(el('span', 'chev', '▸'), el('span', 'gtitle', group.title), el('span', 'dimcount', `quiet ${box.chips.length}`))
      for (const n of box.chips) toggle.appendChild(el('span', `chip k-${n.kind}`, n.title))
      onActivate(toggle, () => onToggleRow(box.chipKey))
      root.append(toggle)
      root.title = `Show: ${box.chips.map((n) => n.title).join(', ')}`
      return
    }
    toggle.setAttribute('aria-expanded', String(!box.collapsed))
    toggle.appendChild(el('span', 'chev', box.collapsed ? '▸' : '▾'))
    onActivate(toggle, () => onToggleGroup(box.id))
    root.appendChild(toggle)
    if (box.node) {
      const name = el('span', 'gtitle gopen')
      name.setAttribute('role', 'button')
      name.tabIndex = 0
      name.append(icon('bot'), el('span', '', group.title), el('span', `mark s-${box.node.state}`, markOf(box.node.state)))
      name.title = `Open the home of ${group.title}`
      onActivate(name, () => onOpen(box.node))
      root.appendChild(name)
    } else {
      toggle.appendChild(el('span', 'gtitle', group.title))
    }
    root.appendChild(counts)
    root.title = ''
  }

  function setMoving(entry, on, refilled) {
    entry.el.classList.toggle('moving', on)
    if (on && (refilled || !entry.moving)) for (const e of entry.el.querySelectorAll('.halo, .gopen .mark')) onBeat(e)
    entry.moving = on
  }

  function place(e, r, entry) {
    const pos = `${r.x},${r.y},${r.w},${r.h}`
    if (pos === entry.pos) return
    e.style.transform = `translate(${r.x}px, ${r.y}px)`
    e.style.width = `${r.w}px`
    e.style.height = `${r.h}px`
    entry.pos = pos
  }

  function draw(view, now) {
    canvas.style.height = `${view.height}px`
    canvas.dataset.orientation = view.orientation
    canvas.classList.toggle('o-ltr', view.orientation === 'ltr')
    canvas.classList.toggle('o-ttb', view.orientation === 'ttb')
    canvas.classList.toggle('has-selection', Boolean(view.selected))
    for (const layer of [svgLayer, over, ...flows]) {
      layer.setAttribute('width', String(view.width))
      layer.setAttribute('height', String(view.height))
      layer.setAttribute('viewBox', `0 0 ${view.width} ${view.height}`)
    }

    const seenHeads = new Set()
    for (const box of view.groups) {
      seenHeads.add(box.id)
      let entry = heads.get(box.id)
      if (!entry) {
        const e = el('div')
        e.dataset.group = box.id
        canvas.appendChild(e)
        entry = { el: e, sig: '', pos: '', box }
        heads.set(box.id, entry)
      }
      entry.box = box
      const sig = JSON.stringify([box.group, box.collapsed, box.node ? [box.node.state, box.node.id] : null, box.chips ? box.chips.map((n) => n.title) : null])
      const refilled = sig !== entry.sig
      if (refilled) {
        fillHead(entry.el, box)
        entry.sig = sig
      }
      setMoving(entry, view.moving.has(`g:${box.id}`), refilled)
      place(entry.el, box, entry)
    }
    for (const [id, entry] of heads) if (!seenHeads.has(id)) (entry.el.remove(), heads.delete(id))

    const seenRows = new Set()
    for (const row of view.rows) {
      seenRows.add(row.key)
      let entry = rows.get(row.key)
      if (!entry) {
        const e = el('div')
        e.dataset.row = row.key
        const holder = { el: e, sig: '', pos: '', row }
        onActivate(e, () => onToggleRow(holder.row.key))
        canvas.appendChild(e)
        entry = holder
        rows.set(row.key, entry)
      }
      entry.row = row
      const sig = JSON.stringify([row.expanded, row.nodes.map((n) => [n.id, n.title, n.kind])])
      if (sig !== entry.sig) {
        fillRow(entry.el, row)
        entry.sig = sig
      }
      place(entry.el, row, entry)
    }
    for (const [key, entry] of rows) if (!seenRows.has(key)) (entry.el.remove(), rows.delete(key))

    const seenCards = new Set()
    for (const card of view.cards) {
      seenCards.add(card.id)
      let entry = cards.get(card.id)
      if (!entry) {
        const e = el('div')
        e.dataset.id = card.id
        const holder = { el: e, sig: '', pos: '', card }
        e.addEventListener('click', () => holder.card.node.click && onOpen(holder.card.node))
        e.addEventListener('keydown', (ev) => {
          if ((ev.key === 'Enter' || ev.key === ' ') && ev.target === e && holder.card.node.click) {
            ev.preventDefault()
            onOpen(holder.card.node)
          }
        })
        canvas.appendChild(e)
        entry = holder
        cards.set(card.id, entry)
      }
      entry.card = card
      const sig = cardSig(card)
      const refilled = sig !== entry.sig
      if (refilled) {
        fillCard(entry.el, card, entry)
        entry.sig = sig
      }
      entry.el.classList.toggle('selected', view.selected === card.id)
      entry.el.classList.toggle('linked', view.linked.has(card.id))
      setMoving(entry, view.moving.has(`c:${card.id}`), refilled)
      setTime(entry.el, card.node, now)
      place(entry.el, card, entry)
    }
    for (const [id, entry] of cards) if (!seenCards.has(id)) (entry.el.remove(), cards.delete(id))

    const seenLines = new Set()
    for (const line of view.tree) {
      seenLines.add(line.id)
      let entry = lines.get(line.id)
      if (!entry) {
        entry = { el: (svg('g')), sig: '' }
        lines.set(line.id, entry)
      }
      const sig = `${line.d}|${line.state}`
      if (sig !== entry.sig) {
        entry.el.replaceChildren(svg('path', { d: line.d, class: 'tree' }))
        entry.el.setAttribute('class', `link s-${line.state}`)
        const layer = treeByState[line.state] ?? treeByState.normal
        if (entry.el.parentNode !== layer) layer.appendChild(entry.el)
        entry.sig = sig
      }
    }
    for (const [id, entry] of lines) if (!seenLines.has(id)) (entry.el.remove(), lines.delete(id))

    const running = view.tree.filter((line) => line.state === 'running')
    const nextFlowSig = running.map((line) => line.d).join('|')
    if (nextFlowSig !== flowSig) {
      const starting = !flowSig
      flowSig = nextFlowSig
      flows.forEach((f, i) => {
        f.replaceChildren(...running.map((line) => svg('path', { d: line.d })))
        f.classList.toggle('on', running.length > 0)
        if (starting) onBeat(f, i * 300)
      })
    }

    const ports = view.orientation === 'ltr' ? view.tree : []
    const nextPortSig = JSON.stringify(ports.map((l) => [l.a, l.b, l.state]))
    if (nextPortSig !== portSig) {
      portSig = nextPortSig
      portLayer.replaceChildren()
      for (const l of ports) {
        for (const [x, y] of [l.a, l.b]) portLayer.appendChild(svg('circle', { cx: x, cy: y, r: 3.2, class: `port s-${l.state}` }))
      }
    }

    const nextArcSig = JSON.stringify(view.arcs.map((a) => [a.id, a.d, a.x, a.y, a.label, a.state]))
    if (nextArcSig !== arcSig) {
      arcSig = nextArcSig
      arcLayer.replaceChildren()
      const labels = []
      for (const arc of view.arcs) {
        const g = svg('g', { class: `arc k-${arc.link.kind} s-${arc.state}` })
        g.append(
          svg('path', { d: arc.d, class: 'arc-halo' }),
          svg('path', { d: arc.d, class: 'arc-line', 'marker-end': `url(#ff-arrow-${arc.state === 'waiting' ? 'waiting' : 'normal'})` })
        )
        arcLayer.appendChild(g)
        labels.push(arc)
      }
      for (const arc of labels) {
        const size = 10
        const text = arc.label
        const w = Math.min(textWidth(text, size) + 10, view.width - 16)
        const x = Math.max(8 + w / 2, Math.min(view.width - 8 - w / 2, arc.x))
        const g = svg('g', { class: `arc-tag s-${arc.state}` })
        const t = svg('text', { x, y: arc.y + 3.5, 'text-anchor': 'middle', class: 'arc-label' })
        t.textContent = text
        g.append(svg('rect', { x: x - w / 2, y: arc.y - 8, width: w, height: 16, rx: 8, class: 'arc-label-bg' }), t)
        arcLayer.appendChild(g)
      }
    }
  }

  function setTime(e, node, now) {
    const time = (e.querySelector('.time'))
    if (!time) return
    const text = ago(node.t, now)
    if (time.textContent !== text) time.textContent = text
  }

  function tickTimes(now) {
    for (const entry of cards.values()) setTime(entry.el, entry.card.node, now)
  }

  function clear() {
    for (const m of [cards, heads, rows]) for (const entry of m.values()) entry.el.remove()
    for (const entry of lines.values()) entry.el.remove()
    arcLayer.replaceChildren()
    portLayer.replaceChildren()
    for (const f of flows) (f.replaceChildren(), f.classList.remove('on'))
    arcSig = ''
    portSig = ''
    flowSig = ''
    cards.clear()
    heads.clear()
    rows.clear()
    lines.clear()
  }

  return {
    draw,
    tickTimes,
    clear,
    counts: () => ({ cards: cards.size, heads: heads.size, rows: rows.size, lines: lines.size, arcs: arcLayer.querySelectorAll('.arc').length })
  }
}
