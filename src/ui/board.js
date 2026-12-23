import { ago, el, onActivate, onBeat, svg } from './render.js'
import { buildActivity, buildBoard, MAX_ROWS, NO_AGENT, QUIET } from './board-model.js'
import { boundsOf, flowRight, hits, MAX_TALK, nextReads, OPEN_W, slideClear, widthOf, wiresOf } from './board-place.js'
import { flight, MIN_OPEN, openZoom, savedCamera, shiftInto, showsCard, wholeZoom, zoomAt } from './camera.js'
import { createAsk, createJump, READING } from './ask.js'
import { createSay, worthKeeping } from './say.js'
import { createTalk } from './talk.js'
import { createLife } from './life.js'
import { asIds, asPins, asSwitch, createShared } from './shared.js'
import { write } from './words.js'
import { byElementId, createChrome, createCount, createFeed, createOpener, load, save, unwrap } from './chrome.js'

export const MAX_READS = 6
export const READ_MS = 2500
export const FAR_READ_MS = 5000
const MIN_READ_GAP_MS = 900
const FAR = 0.5
const MAX_FOCUS = 1.25
const OPTION_H = 29
const MIN_PRESS_PX = 18
const SETTLE_MS = 400
const EDGE = 16
const TOP = 62
const UNDER = 12
const ACTIVITY_W = 212
const ASK_WAIT_MS = 1750
const ASK_ROOM = 210
const MAX_BLINKING = 6
const BLINK_MS = 1400
const OPEN_ROOM = 190
const LEAVE_MS = 350
const ACTED_MS = 20000
const NEW_MS = 3000
const KEYS = { pins: 'board6.pins', camera: 'board6.camera', activity: 'board6.activity', quiet: 'board5.quiet', folded: 'board6.folded', keep: 'board6.keep' }
const SIDE_KEYS = { ...KEYS, camera: 'side8.camera', activity: 'side8.activity' }
const SIDE_EDGE = 10
const COUNTS = [['need', 'need you', 'Needs you'], ['run', 'running', 'Running'], ['wait', 'waiting', 'Waiting on others']]

const still = () => matchMedia('(prefers-reduced-motion: reduce)').matches
const short = (t) => ago(t, Date.now()).replace(' ago', '')

export function startBoard(orca, options = {}) {
  const side = options.side === true
  const keys = side ? SIDE_KEYS : KEYS
  const edge = side ? SIDE_EDGE : EDGE
  const life = createLife()
  const memo = options.memo ?? { asks: new Map(), says: new Map() }
  const shared = createShared(orca, life)
  const html = document.documentElement
  const scroller = byElementId('scroller')
  scroller.hidden = true
  const stage = el('div', 'b-stage')
  const port = el('div', 'b-port')
  const world = el('div', 'b-world')
  const tieLayer = svg('svg', { class: 'b-ties', width: 1, height: 1, 'aria-hidden': 'true' })
  const flows = [0, 1, 2].map((i) => svg('svg', { class: `flow p${i}`, width: 1, height: 1, 'aria-hidden': 'true' }))
  const dotLayer = svg('svg', { class: 'b-ties b-ports', width: 1, height: 1, 'aria-hidden': 'true' })
  world.append(tieLayer, ...flows, dotLayer)
  port.appendChild(world)
  const activity = el('aside', 'b-activity')
  activity.setAttribute('aria-label', 'Activity')
  stage.append(port, activity)
  scroller.after(stage)

  const plain = (cls, text, title, fn) => {
    const b = el('button', cls, text)
    b.setAttribute('type', 'button')
    if (title) b.title = title
    onActivate(b, fn)
    return b
  }
  const counts = COUNTS.map((count) => createCount(count, () => plain('b-count', '', '', () => goZone(count[0]))))
  const countBtns = counts.map((c) => c.el)
  const tools = el('div', side ? 'b-tools' : 'b-bar b-right')
  const chrome = createChrome({ main: stage, stats: () => countBtns, life, extra: options.extra ?? null, beside: () => (side ? null : tools) })
  const activityBtn = plain('b-toggle', 'Activity', 'Show or hide the Activity list', () => showActivity(!activityOpen, true))
  const undoBtn = plain('', 'Undo', 'Undo the last layout change (Cmd+Z)', undo)
  const tidyBtn = plain('', 'Tidy up', 'Put every card back in the default layout. Undo brings yours back', tidyUp)
  const top = byElementId('top')
  if (side) {
    tools.append(activityBtn, el('i', 'b-split'), tidyBtn, undoBtn)
    byElementId('summary').after(tools)
  } else {
    byElementId('summary').before(activityBtn, el('i', 'b-split'))
    tools.append(tidyBtn, undoBtn, el('i', 'b-split'), top.querySelector('.live'))
    stage.append(tools)
  }
  const zoomText = plain('b-pct', '100%', 'Zoom to 100% (1)', () => zoomTo(1))
  const backBtn = plain('b-back', '← Back', 'Back to where you were (Esc)', back)
  backBtn.hidden = true
  const zoomBar = el('div', 'b-bar b-zoom')
  zoomBar.append(
    plain('', '−', 'Zoom out', () => zoomTo(cam.z / 1.25)),
    zoomText,
    plain('', '+', 'Zoom in', () => zoomTo(cam.z * 1.25)),
    el('i', 'b-split'),
    plain('', 'See all', 'Fit the whole board in view (0)', () => seeAll()),
    backBtn,
    el('i', 'b-split'),
    plain('b-all', 'Collapse all', 'Show only the title of every card. Cards you keep open stay open', () => foldAll(true)),
    plain('b-all', 'Expand all', 'Open every folded card. Undoes Collapse all', () => foldAll(false))
  )
  stage.append(zoomBar)

  let model = null
  let spots = new Map()
  let cam = { x: 0, y: 0, z: 1 }
  let cameraAt = -Infinity
  let fitted = true
  let framed = false
  let checked = false
  let ready = false
  let dirty = false
  let held = new Set()
  let unfolded = new Set()
  let selected = null
  let hovered = null
  let returnTo = null
  let pointer = null
  let flying = 0
  let gesture = null
  let overAt = -Infinity
  let acted = null
  let thawTimer = null
  let activityOpen = true
  let activityChosen = false
  let activityWanted = true
  let roomy = null
  let bars = { top: TOP, foot: TOP }
  let shift = { x: 0, y: 0 }
  let aimed = false
  let lastFocus = 0
  let stored = null
  let waitUntil = 0
  let opening = true
  const hues = new Map()
  const order = new Map()
  const notes = new Map()
  const chatting = new Set()
  const says = new Map()
  const history = []
  const tileEls = new Map()
  const cardEls = new Map()
  const rings = new Map()
  const talks = new Map()

  const awake = () => document.visibilityState !== 'hidden' && port.clientWidth > 0
  const feed = createFeed(orca, {
    pingMs: options.pingMs ?? 1500,
    onData: () => rebuild(),
    onFocus: focusFromSidebar,
    pingInput: () => ({ visible: awake() }),
    helloInput: { asks: true },
    awake: () => awake() || !framed,
    life
  })
  if (!side) life.own(orca.plugin.on('fleet.focus', focusFromSidebar))
  const opener = createOpener(orca, chrome.say)
  const openInOrca = (node) => opener(node, { direct: side })
  async function openLink(url) {
    try {
      const r = await orca.shell.openExternal(url)
      if (r && r.opened === false) chrome.say('Did not open this link')
    } catch {
      chrome.say('Could not open this link')
    }
  }

  const heard = () => ready && rebuild()
  const pins = shared.book(KEYS.pins, asPins, heard)
  const quiet = shared.book(KEYS.quiet, asSwitch, heard)
  const keepOpen = shared.book(KEYS.keep, asIds, heard)
  const folded = shared.book(KEYS.folded, asIds, () => {
    for (const id of folded.ids()) chatting.delete(id)
    heard()
  })
  const saveCamera = shared.saver(keys.camera, () => ({ ...cam, w: innerWidth, h: innerHeight, home: Boolean(fitted) }))

  function measureBars() {
    if (!port.clientHeight) return
    const gap = side ? SIDE_EDGE : UNDER
    const box = port.getBoundingClientRect()
    const low = [top, tools].filter((e) => e.offsetHeight).map((e) => e.getBoundingClientRect().bottom - box.top)
    const zoom = zoomBar.offsetHeight ? box.bottom - zoomBar.getBoundingClientRect().top : 0
    const banner = side ? byElementId('banner').offsetHeight : 0
    const next = { top: Math.max(side ? 0 : TOP - gap, ...low) + gap, foot: zoom + gap + (banner ? banner + SIDE_EDGE : 0) }
    if (next.top === bars.top && next.foot === bars.foot) return
    bars = next
    html.style.setProperty('--b-under', `${next.top}px`)
    html.style.setProperty('--b-over', `${zoom + gap}px`)
    aimed = false
    if (model) layout()
  }
  const clearView = () => {
    if (side) {
      const x = edge + (activityOpen && roomy ? ACTIVITY_W : 0)
      return { x, y: bars.top, w: Math.max(240, port.clientWidth - x - edge), h: Math.max(200, port.clientHeight - bars.top - bars.foot) }
    }
    const left = activityOpen ? ACTIVITY_W + EDGE : EDGE
    const foot = activityOpen ? EDGE : bars.foot
    return { x: left, y: bars.top, w: Math.max(240, port.clientWidth - left - EDGE), h: Math.max(200, port.clientHeight - bars.top - foot) }
  }
  const boxOf = (id) => {
    const tile = model?.where.get(id) ?? id
    const spot = spots.get(tile)
    const card = cardEls.get(id)
    if (!spot || !card || card.tile !== tile) return spot ?? null
    return { x: spot.x + card.el.offsetLeft, y: spot.y + card.el.offsetTop, w: card.el.offsetWidth, h: card.el.offsetHeight }
  }

  const needTiles = () => (model ? model.tiles.filter((t) => t.zone === 'need') : [])
  const busyAsks = () => needTiles().filter((t) => tileEls.get(t.id)?.view?.busy)
  function pointerSpot() {
    if (!pointer) return null
    const box = port.getBoundingClientRect()
    return { x: (pointer.x - box.left - cam.x) / cam.z, y: (pointer.y - box.top - cam.y) / cam.z, w: 0, h: 0 }
  }
  function tileUnder() {
    const at = pointerSpot()
    return at && model ? model.tiles.find((t) => spots.has(t.id) && hits(at, spots.get(t.id), 6 / cam.z)) ?? null : null
  }
  const typingIn = () => (document.activeElement?.matches('.say-input, .ask-input') ? document.activeElement.closest('[data-tile]')?.dataset.tile ?? null : null)
  const holding = () => Boolean(tileUnder() || typingIn() || busyAsks().length)
  function frozen() {
    if (!framed || opening) return false
    if (holding()) overAt = performance.now()
    return performance.now() - overAt < LEAVE_MS
  }
  function thaw() {
    if (!dirty || gesture?.on) return
    if (!frozen()) return rebuild()
    if (holding()) return
    life.cancel(thawTimer)
    thawTimer = life.after(thaw, LEAVE_MS + 20)
  }
  const touch = (ev) => {
    const tile = ev.target.closest?.('[data-tile]')?.dataset.tile
    if (tile) acted = { tile, at: performance.now() }
  }

  function nextModel(hold) {
    const mine = hold ? [tileUnder(), model.tiles.find((t) => t.id === typingIn())].flatMap((t) => (t?.cards ?? []).map((c) => c.node.id)) : []
    const next = buildBoard(feed.snapshot, { held: new Set([...held, ...chatting, ...keepOpen.ids(), ...mine]), hues, order })
    if (!hold) return next
    const asked = model.tiles.filter((t) => t.kind === 'ask' && next.tiles.find((n) => n.id === t.id)?.kind !== 'ask')
    const gone = new Set(asked.map((t) => t.id))
    return { ...next, tiles: [...next.tiles.filter((t) => !gone.has(t.id)), ...asked.map((t) => ({ ...t, under: null, gone: true }))] }
  }

  const answered = () => new Set(needTiles().filter((t) => tileEls.get(t.id)?.view?.waiting === false).map((t) => t.id))
  const countIn = (zone) => model.counts[zone] - (zone === 'need' ? model.tiles.filter((t) => t.zone === 'need' && !t.gone && answered().has(t.id)).length : 0)
  function showCounts() {
    counts.forEach((c, i) => c.set(feed.snapshot.full ? String(countIn(COUNTS[i][0])) : '–'))
    chrome.fit()
  }

  const unread = (t) => t.kind === 'ask' && (tileEls.get(t.id)?.view?.phase ?? 'loading') === 'loading'
  const openingDone = () => (waitUntil > 0 && performance.now() >= waitUntil - 5) || (feed.snapshot.full === true && !model.tiles.some((t) => unread(t) || (t.kind === 'item' && !notes.has(t.id))))
  function veil(id) {
    const entry = tileEls.get(id)
    if (!entry?.view) return
    const on = entry.view.phase === 'loading' || (opening && !entry.known)
    entry.el.classList.toggle('unread', on)
    entry.reading.hidden = !on
  }
  function filled(id) {
    if (tileUnder()?.id === id) acted = { tile: id, at: performance.now() }
  }
  const showOpening = () => {
    for (const t of model?.tiles ?? []) if (t.kind === 'ask') veil(t.id)
    stage.classList.toggle('reading', opening && feed.snapshot.full !== true)
  }
  function settleOpening() {
    if (!opening || !model || !openingDone()) return
    opening = false
    showOpening()
    const under = tileUnder()
    if (under) filled(under.id)
    layout({ free: !under })
  }

  function carryPins(old, next) {
    if (!old) return
    const now = new Set(next.tiles.map((t) => t.id))
    for (const [node, tile] of next.where) {
      const was = old.where.get(node)
      if (!was || was === tile || now.has(was) || pins.has(tile) || !pins.has(was)) continue
      if (tile === QUIET) continue
      pins.set(tile, pins.get(was))
    }
  }

  function rebuild() {
    if (life.over) return
    if (!chrome.head(feed.snapshot, feed.problem) || !ready) return
    drawActivity()
    if (gesture?.on) {
      dirty = true
      return
    }
    const old = model
    const hold = Boolean(model) && frozen()
    const next = nextModel(hold)
    dirty = hold
    carryPins(old, next)
    model = next
    if (selected && !model.where.has(selected)) selected = null
    for (const id of chatting) if (!model.byId.has(id)) chatting.delete(id)
    render(old)
    showCounts()
    if (opening && !waitUntil && (model.tiles.some((t) => t.kind === 'ask' || t.kind === 'item') || !feed.snapshot.full)) {
      waitUntil = performance.now() + ASK_WAIT_MS
      life.after(settleOpening, ASK_WAIT_MS)
    }
    const first = opening
    if (opening) opening = !openingDone()
    showOpening()
    if (first && !opening && tileUnder()) filled(tileUnder().id)
    layout({ slide: true, free: first && !tileUnder() })
    soonRead()
  }

  function titled(cls, text, tip, node) {
    const title = el('span', cls, text)
    title.title = tip
    if (!node?.click) return title
    title.setAttribute('role', 'button')
    title.tabIndex = 0
    onActivate(title, () => (cam.z < FAR ? focusNode(node.id) : void openInOrca(node)))
    return title
  }

  function timeOf(t) {
    const time = el('time', '', short(t))
    time.dataset.t = String(t ?? '')
    return time
  }

  function drop(id, entry) {
    entry.view?.close()
    sizes.unobserve(entry.inner)
    entry.el.remove()
    tileEls.delete(id)
    rings.delete(id)
  }

  function render(old) {
    const alive = new Set()
    const cards = new Set()
    for (const tile of model.tiles) {
      alive.add(tile.id)
      let entry = tileEls.get(tile.id)
      let born = dirty ? performance.now() : -Infinity
      if (entry && entry.kind !== tile.kind) {
        born = entry.born
        drop(tile.id, entry)
        entry = null
      }
      if (!entry) {
        const root = el('section', `b-tile b-${tile.kind}`)
        root.dataset.tile = tile.id
        const inner = el('div', 'b-in')
        const clip = tile.kind === 'ask' ? el('div', 'b-clip') : root
        if (clip !== root) root.appendChild(clip)
        clip.appendChild(inner)
        world.appendChild(root)
        entry = { el: root, inner, kind: tile.kind, born, sig: '', fresh: true, from: null }
        if (old) for (const [node, id] of model.where) if (id === tile.id && old.where.has(node) && spots.has(old.where.get(node))) entry.from ??= spots.get(old.where.get(node))
        tileEls.set(tile.id, entry)
        sizes.observe(inner)
      }
      entry.tile = tile
      entry.el.classList.toggle('selected', tile.id === selected)
      if (tile.kind === 'ask') drawAsk(entry, tile)
      else if (tile.kind === 'frame') drawFrame(entry, tile, cards)
      else if (tile.kind === 'item') drawItem(entry, tile)
      else drawQuiet(entry, tile)
    }
    for (const [id, entry] of tileEls) {
      if (!alive.has(id)) drop(id, entry)
    }
    for (const id of cardEls.keys()) {
      if (cards.has(id)) continue
      says.get(id)?.close()
      for (const map of [cardEls, says, rings]) map.delete(id)
    }
    for (const [id, { view }] of talks) {
      if (cards.has(id)) continue
      view.close()
      talks.delete(id)
    }
    for (const [id, kept] of memo.says) if (!says.has(id) && !worthKeeping(kept)) memo.says.delete(id)
    undoBtn.disabled = history.length === 0
  }

  const talkOf = (id) => {
    if (!talks.has(id)) talks.set(id, { view: createTalk(), rev: '', key: '', at: -Infinity })
    return talks.get(id)
  }

  function drawAsk(entry, tile) {
    const { node } = tile
    if (!entry.view) {
      const from = el('header', 'b-from')
      entry.from1 = titled('', tile.from, '', node)
      entry.time = timeOf(node.t)
      from.append(entry.from1, entry.time)
      entry.view = createAsk({
        title: node.ask.text,
        half: memo.asks.get(node.id) ?? null,
        request: async (name, input) => unwrap(await orca.plugin.request(name, { ...input, id: node.id })),
        open: () => void openInOrca(node),
        openLink: (url) => void openLink(url),
        allow: () => mayPress(tile.id),
        onState: (waiting) => {
          ring(tile.id, waiting)
          if (entry.reading && !entry.reading.hidden && entry.view.phase !== 'loading') {
            veil(tile.id)
            if (!opening) filled(tile.id)
          }
          queueMicrotask(settleOpening)
        }
      })
      entry.reading = el('p', 't-note b-reading', READING)
      memo.asks.delete(node.id)
      entry.view.start(feed.snapshot.asks?.[node.id])
      entry.known = entry.view.phase !== 'loading'
      entry.inner.append(from, entry.view.el, entry.reading)
      veil(tile.id)
      ring(tile.id, true)
    }
    if (entry.from1.textContent !== tile.from) entry.from1.textContent = tile.from
    entry.from1.title = `${node.title}\nOpen in Orca`
    setTime(entry.time, node.t)
    if (!tile.gone) entry.view.say(node.ask.text)
    const sig = JSON.stringify([node.ask, node.t, tile.gone === true])
    if (sig === entry.sig) return
    entry.sig = sig
    void entry.view.load()
  }

  function mayPress(id) {
    if (performance.now() - cameraAt < SETTLE_MS) return false
    if (OPTION_H * cam.z >= MIN_PRESS_PX) return true
    focusNode(tileEls.get(id)?.tile.node.id)
    return false
  }

  function ring(id, on) {
    if (on) tileEls.get(id).el.classList.remove('done')
    circle(id, tileEls.get(id)?.el, on)
    if (on || !tileEls.has(id)) return
    tileEls.get(id).el.classList.add('done')
    activitySig = ''
    queueMicrotask(() => {
      if (!model || life.over) return
      showCounts()
      drawActivity()
      thaw()
    })
  }

  function circle(id, root, on) {
    let box = rings.get(id)
    if (on && !box) {
      box = el('i', 'b-ask-ring')
      box.style.setProperty('--ring', ringWidth())
      if (rings.size < MAX_BLINKING) {
        box.classList.add('on')
        box.style.animationDelay = `${-Math.round(performance.now() % BLINK_MS)}ms`
      }
      rings.set(id, box)
      root.appendChild(box)
    } else if (!on && box) {
      box.remove()
      rings.delete(id)
    }
  }

  function drawFrame(entry, tile, cards) {
    const { home } = tile
    const sig = JSON.stringify([home.title, tile.sub, tile.hue, tile.prs.map((p) => [p.id, p.title, p.sub, p.url])])
    if (sig !== entry.sig) {
      entry.sig = sig
      entry.el.style.setProperty('--h', tile.hue)
      const head = el('header', 'b-fhead')
      head.append(titled('b-home', home.title, home.title, home), el('small', '', tile.sub === home.title ? '' : tile.sub))
      if (tile.prs.length) {
        const tags = el('span', 'b-prs')
        for (const pr of tile.prs) tags.appendChild(plain('b-pr', pr.title.split(' ')[0], `${pr.title}\n${pr.sub}\nOpen this pull request`, () => void openInOrca(pr)))
        head.appendChild(tags)
      }
      if (entry.head) entry.head.replaceWith(head)
      else entry.inner.appendChild(head)
      entry.head = head
    }
    const mine = new Set(tile.cards.map((c) => c.node.id))
    for (const e of [...entry.inner.querySelectorAll(':scope > .b-live')]) if (!mine.has(e.dataset.id)) e.remove()
    for (const card of tile.cards) {
      const { node } = card
      cards.add(node.id)
      let c = cardEls.get(node.id)
      if (!c) {
        c = { el: el('article', 'b-live'), head: el('header'), also: el('div', 'b-also'), sig: '' }
        c.el.dataset.id = node.id
        c.time = timeOf(node.t)
        c.size = plain('b-size', '', '', () => openChat(node.id, !opened(node.id)))
        c.fold = foldBtn(() => foldCard(node.id, !folded.has(node.id)))
        c.keep = keepBtn(() => keepCard(node.id, !keepOpen.has(node.id)))
        const talk = talkOf(node.id).view
        c.el.append(c.head, c.also, talk.el)
        if (node.talk) {
          if (!memo.says.has(node.id)) memo.says.set(node.id, {})
          const say = createSay({
            request: async (name, input) => unwrap(await orca.plugin.request(name, { ...input, id: node.id })),
            open: () => void openInOrca(node),
            kept: memo.says.get(node.id),
            onOpen: () => openChat(node.id, true),
            onLeave: () => openChat(node.id, false)
          })
          says.set(node.id, say)
          c.el.append(say.el)
          talk.el.addEventListener('click', (ev) => {
            if (!ev.target.closest('button') && !String(getSelection())) openChat(node.id, true)
          })
        } else talk.say('This conversation can only be read in Orca')
        c.stop = createJump({ open: () => void openInOrca(node) })
        c.el.append(c.stop.el)
        cardEls.set(node.id, c)
      }
      c.tile = tile.id
      c.el.classList.toggle('failed', node.state === 'failed')
      const next = JSON.stringify([card.title, card.also, card.tip, node.state, node.badge, node.word])
      if (next !== c.sig) {
        c.sig = next
        c.head.replaceChildren(c.fold, el('i', `b-dot s-${node.state}`), titled('b-title', card.title, `${card.tip}\nOpen in Orca`, node), ...(node.badge ? [el('small', '', node.badge)] : []), c.time, ...(node.talk ? [c.size] : []), c.keep)
        c.also.textContent = card.also.length ? `Also: ${card.also.join(' · ')}` : ''
        c.also.hidden = !card.also.length
      }
      drawStop(node)
      sizeChat(node.id)
      markCard(node.id)
      setTime(c.time, node.t)
      if (c.el.parentNode !== entry.inner) {
        entry.inner.appendChild(c.el)
        talkOf(node.id).view.toEnd()
      }
    }
  }

  function drawStop(node) {
    const c = cardEls.get(node.id)
    const talk = talkOf(node.id).view
    const on = node.state === 'waiting'
    if (says.has(node.id)) says.get(node.id).el.hidden = on || node.word === 'closed' || Boolean(talk.asked)
    c.stop.el.hidden = !on
    c.el.classList.toggle('stopped', on)
    if (on) c.stop.say(talk.asked || 'Stopped, waiting for you')
    circle(node.id, c.el, on)
  }

  const chatRoom = () => Math.max(260, Math.min(560, clearView().h - OPEN_ROOM))
  function sizeChat(id) {
    const c = cardEls.get(id)
    const on = opened(id) && !folded.has(id)
    const word = on ? 'Make smaller' : 'Open the conversation here'
    c.el.classList.toggle('open', on)
    if (on) c.el.style.setProperty('--th', `${chatRoom()}px`)
    else c.el.style.removeProperty('--th')
    if (c.size.title === word) return
    c.size.textContent = on ? '⤡' : '⤢'
    c.size.title = word
    c.size.setAttribute('aria-label', word)
    c.size.setAttribute('aria-expanded', String(on))
  }

  const opened = (id) => chatting.has(id)
  function openChat(id, on) {
    const woke = on && folded.delete(id)
    if (on === opened(id) && !woke) return
    if (on) chatting.add(id)
    else chatting.delete(id)
    rebuild()
    if (!on) return
    const box = boxOf(id)
    if (!box) return
    const view = clearView()
    const [x, y] = [box.x * cam.z + cam.x, box.y * cam.z + cam.y]
    const [w, h] = [box.w * cam.z, box.h * cam.z]
    if (cam.z >= MIN_OPEN && x >= view.x - 1 && x + w <= view.x + view.w + 1 && y >= view.y - 1 && y + h <= view.y + view.h + 1) return
    byHand()
    const z = cam.z >= MIN_OPEN ? Math.min(MAX_FOCUS, cam.z) : 1
    const cx = Math.max(view.x, Math.min(view.x + view.w - box.w * z, x))
    const cy = Math.max(view.y, Math.min(view.y + view.h - box.h * z, y))
    fly({ x: cx - box.x * z, y: cy - box.y * z, z })
  }

  function foldCard(id, on) {
    if (on ? keepOpen.has(id) || folded.has(id) : !folded.has(id)) return
    if (on) {
      folded.set(id)
      chatting.delete(id)
    } else folded.delete(id)
    rebuild()
  }

  function keepCard(id, on) {
    if (on === keepOpen.has(id)) return
    if (on) keepOpen.set(id)
    else keepOpen.delete(id)
    folded.delete(id)
    rebuild()
  }

  const foldable = (tiles = model?.tiles ?? []) => tiles.flatMap((t) => (t.kind === 'frame' ? t.cards.map((c) => c.node.id) : t.kind === 'item' ? [t.id] : []))
  function foldSome(ids, on) {
    const free = ids.filter((id) => !keepOpen.has(id))
    const list = free.filter((id) => folded.has(id) !== on)
    for (const id of list) {
      if (on) {
        folded.set(id)
        chatting.delete(id)
      } else folded.delete(id)
    }
    rebuild()
    const n = list.length
    const kept = ids.length - free.length
    const none = !ids.length ? 'No cards to change' : !free.length ? 'Every card here is kept open' : `Already ${on ? 'collapsed' : 'expanded'}`
    chrome.say(`${n ? `${on ? 'Collapsed' : 'Expanded'} ${n} ${n === 1 ? 'card' : 'cards'}` : none}${on && kept && free.length ? `. ${kept} kept open` : ''}`)
  }
  const foldAll = (on) => model && foldSome(foldable(), on)

  function foldBtn(fn) {
    const b = plain('b-fold', '', '', fn)
    const icon = svg('svg', { viewBox: '0 0 24 24', width: 14, height: 14, 'aria-hidden': 'true' })
    icon.append(svg('path', { d: 'm6 9 6 6 6-6' }))
    b.append(icon)
    return b
  }
  function keepBtn(fn) {
    const b = plain('b-keep', '', '', fn)
    const icon = svg('svg', { viewBox: '0 0 24 24', width: 13, height: 13, 'aria-hidden': 'true' })
    icon.append(svg('path', { d: 'M12 17v5' }), svg('path', { d: 'M5 17h14v-1.76a2 2 0 0 0-1.11-1.79l-1.78-.9A2 2 0 0 1 15 10.76V6h1a2 2 0 0 0 0-4H8a2 2 0 0 0 0 4h1v4.76a2 2 0 0 1-1.11 1.79l-1.78.9A2 2 0 0 0 5 15.24Z' }))
    b.append(icon)
    return b
  }
  function markKeep(b, on) {
    const word = on ? 'Kept open. Click to let it fold again' : 'Keep this card open'
    if (b.title === word) return
    b.title = word
    b.setAttribute('aria-label', word)
    b.setAttribute('aria-pressed', String(on))
  }
  function markFold(b, on) {
    const word = on ? 'Expand this card' : 'Collapse this card'
    if (b.title === word) return
    b.title = word
    b.setAttribute('aria-label', word)
    b.setAttribute('aria-expanded', String(!on))
  }
  function markCard(id) {
    const c = cardEls.get(id)
    const keep = keepOpen.has(id)
    const fold = !keep && folded.has(id)
    c.el.classList.toggle('folded', fold)
    c.el.classList.toggle('kept', keep)
    c.fold.hidden = keep
    c.size.hidden = fold
    markFold(c.fold, fold)
    markKeep(c.keep, keep)
  }

  const fold = (key, rows, max = MAX_ROWS) => (unfolded.has(key) ? rows : rows.slice(0, max))
  const moreBtn = (key, count) =>
    plain('b-more', unfolded.has(key) ? 'Show fewer' : `+${count - MAX_ROWS} more`, '', () => {
      if (!unfolded.delete(key)) unfolded.add(key)
      rebuild()
    })

  function rowOf({ node, title, text, tip }) {
    const row = plain('b-row', '', `${tip}${text ? `\n${text}` : ''}${node.click ? '\nOpen in Orca' : ''}`, () => (cam.z < FAR ? focusNode(node.id) : void openInOrca(node)))
    row.appendChild(el('strong', '', title))
    if (text) row.appendChild(el('span', '', text))
    return row
  }

  function drawItem(entry, tile) {
    const { node } = tile
    const note = notes.get(node.id)
    const word = tile.zone === 'need' ? 'Waiting for you' : node.wait ? 'Waiting' : node.state === 'active' ? 'In progress' : node.word
    const keep = keepOpen.has(tile.id)
    const shut = !keep && folded.has(tile.id)
    const sig = JSON.stringify([tile.title, node.title, node.wait, word, tile.idle, note?.text, note?.error, keep, shut])
    if (sig !== entry.sig) {
      entry.sig = sig
      const top = el('header', 'b-from')
      entry.time = timeOf(node.t)
      entry.fold ??= foldBtn(() => foldCard(tile.id, !folded.has(tile.id)))
      entry.keep ??= keepBtn(() => keepCard(tile.id, !keepOpen.has(tile.id)))
      const focused = [entry.fold, entry.keep].find((b) => b === document.activeElement)
      markFold(entry.fold, shut)
      entry.fold.hidden = keep
      markKeep(entry.keep, keep)
      top.append(entry.fold, el('span', `b-state s-${node.wait ? 'wait' : node.state}`, word), entry.time, entry.keep)
      const parts = [top, titled('b-name', tile.title, `${node.title}\nOpen in Orca`, node)]
      if (!shut && (node.wait || tile.idle)) parts.push(write(el('p', 'b-wait'), node.wait || NO_AGENT))
      if (!shut && (note?.text || note?.error)) parts.push(write(el('p', 'b-note'), note.text || `Could not read the comments (${note.error})`))
      entry.inner.replaceChildren(...parts)
      focused?.focus({ preventScroll: true })
      entry.el.classList.toggle('folded', shut)
      entry.el.classList.toggle('kept', keep)
    }
    circle(tile.id, entry.el, tile.zone === 'need' && !tile.gone)
    setTime(entry.time, node.t)
  }

  function toggleQuiet() {
    if (!quiet.delete('on')) quiet.set('on')
    rebuild()
  }

  function drawQuiet(entry, tile) {
    const quietOpen = quiet.has('on')
    const opened = tile.groups.map((g) => unfolded.has(g.id))
    const sig = JSON.stringify([tile.count, tile.repos, tile.done, quietOpen, opened, quietOpen && tile.groups.map((g) => [g.title, g.rows.map((r) => [r.node.id, r.title])])])
    if (sig === entry.sig) return
    entry.sig = sig
    const chip = plain('b-chip', '', quietOpen ? 'Fold the quiet ones' : 'Show the quiet ones', toggleQuiet)
    chip.setAttribute('aria-expanded', String(quietOpen))
    const about = [tile.repos ? `${tile.repos} ${tile.repos === 1 ? 'repo' : 'repos'}` : '', tile.done ? `${tile.done} done` : ''].filter(Boolean).join(' · ')
    chip.append(el('b', '', `${tile.count} quiet`), document.createTextNode(about))
    const parts = [chip]
    if (quietOpen) {
      const box = el('div', 'b-quiet-list')
      for (const g of tile.groups) {
        const head = el('h4', '', g.title)
        box.append(head, ...fold(g.id, g.rows).map(rowOf), ...(g.rows.length > MAX_ROWS ? [moreBtn(g.id, g.rows.length)] : []))
      }
      parts.push(box)
    }
    entry.inner.replaceChildren(...parts)
  }

  function setTime(time, t) {
    time.dataset.t = String(t ?? '')
    const text = short(t)
    if (time.textContent !== text) time.textContent = text
  }

  function put(e, { x, y, w, h }) {
    e.style.transform = `translate(${x}px, ${y}px)`
    e.style.width = `${w}px`
    if (h !== undefined) e.style.height = `${h}px`
  }

  function measured() {
    world.style.setProperty('--th', `${MAX_TALK}px`)
    for (const t of model.tiles) {
      const { el: root } = tileEls.get(t.id)
      const w = `${widthOf(t)}px`
      if (root.style.width !== w) root.style.width = w
    }
    for (const t of model.tiles) tileEls.get(t.id).view?.fit()
    return model.tiles.map((t) => ({ id: t.id, col: t.col, under: t.under, block: t.block, w: widthOf(t), h: heightOf(t) }))
  }

  const heightOf = (t) => {
    const { inner } = tileEls.get(t.id)
    if (t.kind !== 'ask') return inner.offsetHeight
    return opening && !tileEls.get(t.id).known ? ASK_ROOM : unread(t) ? Math.max(ASK_ROOM, inner.offsetHeight) : inner.offsetHeight
  }

  function layout({ free = false, slide = false } = {}) {
    if (!model || !port.clientWidth || !port.clientHeight) return
    const hold = !free && frozen()
    if (hold) dirty = true
    const now = performance.now()
    const old = spots
    const under = hold ? tileUnder()?.id : null
    const kept = hold ? new Map([...spots].filter(([id]) => id === under || now - (tileEls.get(id)?.born ?? -Infinity) > NEW_MS)) : null
    spots = flowRight(measured(), pins.map, { kept, first: acted && now - acted.at < ACTED_MS ? acted.tile : null }).spots
    place(old, slide || free)
    if (!aimed) aim()
    if (framed && fitted && !flying && !hold) {
      const to = home()
      if (to.x !== cam.x || to.y !== cam.y || to.z !== cam.z) {
        cam = to
        paintCamera()
      }
    }
    if (!framed) openCamera()
    if (feed.snapshot.full && !checked) {
      checked = true
      if (!fitted && !showsCard(cam, { w: port.clientWidth, h: port.clientHeight }, [...spots.values()])) {
        fitted = true
        cam = home()
        paintCamera()
      }
    }
    drawTies()
  }

  function openCamera() {
    framed = true
    const saved = stored && stored.home !== true ? savedCamera(stored, { w: innerWidth, h: innerHeight }) : null
    fitted = !saved
    cam = saved ?? home()
    paintCamera()
    cameraAt = performance.now()
  }

  function place(old, maySlide) {
    const moves = []
    for (const tile of model.tiles) {
      const entry = tileEls.get(tile.id)
      const spot = spots.get(tile.id)
      const was = old.get(tile.id) ?? (entry.fresh ? entry.from : null)
      const jumped = was && (was.x !== spot.x || was.y !== spot.y)
      if (jumped) moves.push([entry, was])
      if (!was || jumped) entry.view?.moved()
      entry.fresh = false
      entry.from = null
      entry.spot = spot
    }
    const list = model.tiles.map((t) => spots.get(t.id))
    const from = model.tiles.map((t) => moves.find(([entry]) => entry.tile === t)?.[1] ?? spots.get(t.id))
    const slide = maySlide && framed && moves.length > 0 && !still() && awake() && slideClear(from, list)
    life.cancel(slideTimer)
    world.classList.remove('settling')
    if (slide) {
      for (const [entry, was] of moves) entry.el.style.transform = `translate(${was.x}px, ${was.y}px)`
      void world.offsetWidth
      world.classList.add('settling')
      slideTimer = life.after(() => world.classList.remove('settling'), 240)
    }
    for (const tile of model.tiles) {
      const { el: root, spot } = tileEls.get(tile.id)
      put(root, spot)
      root.classList.toggle('short', heightOf(tile) > spot.h + 0.5)
    }
    showCounts()
  }
  let slideTimer = null

  const sizes = life.own(new ResizeObserver(() => {
    if (!model || gesture?.on) return
    const grew = model.tiles.some((t) => {
      const entry = tileEls.get(t.id)
      return entry?.spot && Math.abs(heightOf(t) - entry.spot.h) > 0.5
    })
    if (grew) layout()
  }))

  function aim() {
    shift = { x: 0, y: 0 }
    aimed = feed.snapshot.full === true && !opening && !needTiles().some(unread)
    const tile = needTiles().filter((t) => !t.gone && spots.has(t.id)).sort((a, b) => spots.get(a.id).y - spots.get(b.id).y || spots.get(a.id).x - spots.get(b.id).x)[0]
    if (!tile) return
    const view = clearView()
    const { z } = home(false)
    const spot = spots.get(tile.id)
    const asked = tileEls.get(tile.id).el.querySelector(tile.kind === 'frame' ? '.b-live.stopped .ask-stop' : '.ask-group')
    let top = 0
    for (let e = asked; e && e !== tileEls.get(tile.id).el; e = e.offsetParent) top += e.offsetTop
    const fits = spot.h * z <= view.h
    const from = fits ? 0 : Math.min(top, Math.max(0, spot.h - view.h / z))
    const inside = !fits && tile.kind === 'frame'
    if (inside && !(asked && talkOf(asked.closest('.b-live').dataset.id).view.asked)) aimed = false
    const high = inside && asked ? asked.offsetHeight : spot.h - from
    const y = inside && asked ? top : from
    shift = shiftInto({ x: view.x + spot.x * z, y: view.y + (spot.y + y) * z, w: spot.w * z, h: high * z }, view)
  }

  function home(whole = fitted === 'all') {
    const view = clearView()
    const all = boundsOf([...spots.values()])
    const z = whole && spots.size ? wholeZoom(all, view) : side ? 1 : openZoom(OPEN_W, view)
    if (!whole) return { x: view.x + shift.x, y: view.y + shift.y, z }
    const w = view.w / z
    const h = view.h / z
    const x = all.w <= w + 0.5 ? all.x - (z < 1 ? (w - all.w) / 2 : 0) : 0
    const y = all.y
    const to = { x: view.x - x * z, y: view.y - y * z, z }
    return showsCard(to, { w: port.clientWidth, h: port.clientHeight }, [...spots.values()]) || !spots.size ? to : { x: view.x - all.x * z, y: view.y - all.y * z, z }
  }

  function endsOf(tie) {
    const [a, b] = [spots.get(tie.a), spots.get(tie.b)]
    const card = tie.card && cardEls.get(tie.card)?.el
    return { ...tie, x0: a.x + a.w, y0: a.y + a.h / 2, x1: b.x, y1: b.y + (card ? card.offsetTop + card.offsetHeight / 2 : b.h / 2) }
  }

  function drawTies() {
    const on = new Set([hovered, selected].filter(Boolean))
    const mine = on.size ? model.ties.filter((t) => on.has(t.a) || on.has(t.b)) : []
    const drawn = model.ties.filter((t) => spots.has(t.a) && spots.has(t.b))
    const lines = drawn.map(endsOf)
    const { paths, routes } = wiresOf(lines)
    const parts = [...paths.map(({ d, live }) => ({ d, cls: `b-tie${live ? ' live' : ''}` })), ...mine.filter((t) => routes.has(t.id)).map((t) => ({ d: routes.get(t.id), cls: 'b-tie hot' }))]
    const tieSig = JSON.stringify(parts)
    if (tieSig !== tieLayer.dataset.at) {
      tieLayer.dataset.at = tieSig
      tieLayer.replaceChildren(...parts.map(({ d, cls }) => svg('path', { d, class: cls })))
    }
    const moving = paths.filter((p) => p.live).map((p) => p.d)
    const dots = new Set(lines.flatMap((t) => [`${t.x0},${t.y0}`, `${t.x1},${t.y1}`]))
    const dotSig = [...dots].join(' ')
    if (dotSig !== dotLayer.dataset.at) {
      dotLayer.dataset.at = dotSig
      dotLayer.replaceChildren(...[...dots].map((at) => at.split(',')).map(([cx, cy]) => svg('circle', { cx, cy, r: 4.5 })))
    }
    const sig = JSON.stringify(moving)
    if (sig === flowSig) return
    const starting = flowSig === '[]'
    flowSig = sig
    flows.forEach((f, i) => {
      f.replaceChildren(...moving.map((d) => svg('path', { d })))
      f.classList.toggle('on', moving.length > 0)
      if (starting) onBeat(f, i * 300)
    })
  }
  let flowSig = '[]'

  const hover = (id) => {
    if (id === hovered || !model) return
    hovered = id
    drawTies()
  }
  function select(id) {
    selected = id
    for (const [tile, entry] of tileEls) entry.el.classList.toggle('selected', tile === id)
    drawTies()
  }

  let activitySig = ''
  const activityList = el('div', 'ba-list')
  activity.appendChild(activityList)
  function drawActivity() {
    const sections = buildActivity(feed.snapshot, Date.now(), answered())
    const on = [...held][0] ?? (returnTo ? selected : null)
    const sig = JSON.stringify([sections, on, feed.snapshot.full])
    if (sig === activitySig) return
    activitySig = sig
    const at = activityList.scrollTop
    activityList.replaceChildren()
    for (const section of sections) {
      activityList.appendChild(el('h4', '', section.title))
      for (const row of section.rows) {
        const b = plain(`ba-row${on === row.id ? ' on' : ''}`, '', row.title, () => pickRow(row.id))
        b.append(el('i', `ba-mark m-${section.key}`), el('span', '', row.title), timeOf(row.t))
        activityList.appendChild(b)
      }
    }
    if (!sections.length) activityList.appendChild(el('p', 'ba-none', feed.snapshot.full ? 'Nothing is happening right now' : 'Reading…'))
    activityList.scrollTop = at
  }

  function pickRow(id) {
    if (side && !roomy) showActivity(false)
    focusNode(id)
  }

  function fitActivity() {
    if (side) {
      const fits = port.clientWidth - ACTIVITY_W - 2 * edge >= OPEN_W
      if (!port.clientWidth || fits === roomy) return
      roomy = fits
      showActivity(fits && activityWanted)
      return
    }
    const on = port.clientWidth - ACTIVITY_W - 2 * EDGE >= OPEN_W
    if (!activityChosen && port.clientWidth && on !== activityOpen) showActivity(on)
  }

  function showActivity(on, chosen = false) {
    activityOpen = on
    aimed = false
    if (chosen) activityChosen = true
    activity.hidden = !on
    activityBtn.setAttribute('aria-pressed', String(on))
    if (chosen && side && roomy) activityWanted = on
    if (chosen && (!side || roomy)) void save(orca, keys.activity, on)
    if (model) layout()
  }

  const ringWidth = () => `${Math.max(2.5, 2 / cam.z).toFixed(2)}px`
  let settleTimer = null
  function paintCamera() {
    cameraAt = performance.now()
    world.style.transform = `translate(${cam.x}px, ${cam.y}px) scale(${cam.z})`
    for (const box of rings.values()) box.style.setProperty('--ring', ringWidth())
    const grid = 22 * cam.z * (cam.z < 0.5 ? (cam.z < 0.2 ? 8 : 3) : 1)
    port.style.backgroundSize = `${grid}px ${grid}px`
    port.style.backgroundPosition = `${cam.x}px ${cam.y}px`
    const pct = `${Math.round(cam.z * 100)}%`
    if (zoomText.textContent !== pct) zoomText.textContent = pct
    world.classList.add('gliding')
    life.cancel(settleTimer)
    settleTimer = life.after(() => {
      world.classList.remove('gliding')
      saveCamera()
      thaw()
      soonRead()
    }, 180)
  }

  let frameAsked = 0
  function queuePaint() {
    if (!frameAsked) frameAsked = life.frame(() => ((frameAsked = 0), paintCamera()))
  }

  function fly(to, then = () => {}) {
    flying = life.dropFrame(flying)
    if (still() || !awake()) {
      cam = to
      paintCamera()
      then()
      return
    }
    const path = flight(cam, to, { w: port.clientWidth, h: port.clientHeight })
    const ms = Math.max(280, Math.min(900, path.length * 330))
    const start = performance.now()
    const step = (now) => {
      const t = Math.min(1, Math.max(0, (now - start) / ms))
      cam = t === 1 ? to : path.at(t < 0.5 ? 4 * t ** 3 : 1 - (2 - 2 * t) ** 3 / 2)
      paintCamera()
      if (t < 1) flying = life.frame(step)
      else {
        flying = 0
        then()
        if (fitted) layout()
      }
    }
    flying = life.frame(step)
  }

  function byHand() {
    fitted = false
    flying = life.dropFrame(flying)
  }

  function zoomTo(z) {
    byHand()
    const to = zoomAt(cam, port.clientWidth / 2, port.clientHeight / 2, z / cam.z)
    fly(Math.abs(to.z - 1) < 1e-6 ? { ...to, z: 1 } : to)
  }

  function endFocus() {
    if (!returnTo) return
    returnTo = null
    held = new Set()
    selected = null
    backBtn.hidden = true
    measureBars()
    if (model) rebuild()
  }

  function seeAll() {
    endFocus()
    if (!model) return
    fitted = 'all'
    layout()
    fly(home())
  }

  function goZone(zone) {
    const at = model?.tiles.filter((t) => t.zone === zone).map((t) => spots.get(t.id)).sort((a, b) => a.y - b.y || a.x - b.x)[0]
    if (!at) return
    byHand()
    const view = clearView()
    const z = Math.max(1, Math.min(cam.z, MAX_FOCUS))
    fly({ x: view.x - at.x * z, y: view.y - at.y * z, z })
  }

  function focusNode(id) {
    const node = feed.snapshot?.nodes.find((n) => n.id === id)
    if (!node || !model || !awake()) return false
    const talkable = ['agent', 'chat'].includes(node.kind)
    const there = model.where.get(id)
    const keep = returnTo ?? { cam: { ...cam }, fitted }
    if (held.size && !held.has(id)) held = new Set()
    if (talkable && !cardEls.has(id) && !tileEls.has(id)) held = new Set([id])
    else if (there === QUIET && !quiet.has('on')) quiet.set('on')
    returnTo = keep
    rebuild()
    const box = boxOf(id)
    if (!box) {
      endFocus()
      return false
    }
    byHand()
    select(model.where.get(id) ?? null)
    backBtn.hidden = false
    measureBars()
    drawActivity()
    const view = clearView()
    const z = Math.min(MAX_FOCUS, (view.w - 24) / box.w, Math.max(1, (view.h - 24) / box.h))
    const y = box.h * z > view.h ? view.y - box.y * z : view.y + (view.h - box.h * z) / 2 - box.y * z
    fly({ x: view.x + (view.w - box.w * z) / 2 - box.x * z, y, z }, () => flash(id))
    return true
  }

  function flash(id) {
    const root = cardEls.get(id)?.el ?? tileEls.get(model.where.get(id))?.el
    if (!root) return
    const mark = el('i', 'b-flash')
    root.appendChild(mark)
    life.after(() => mark.remove(), 1800)
  }

  function back() {
    if (!returnTo) return
    const to = returnTo
    fly(to.fitted ? home(to.fitted === 'all') : to.cam, () => {
      if (returnTo !== to) return
      fitted = to.fitted
      endFocus()
    })
  }

  function focusFromSidebar(ask) {
    if (life.over || !ask || typeof ask.id !== 'string' || !Number.isSafeInteger(ask.n) || ask.n <= lastFocus) return
    const shown = focusNode(ask.id)
    if (shown) lastFocus = ask.n
    Promise.resolve(orca.plugin.request('fleet.shown', { n: ask.n, shown })).catch(() => {})
  }

  const samePlace = (a, b) => a?.x === b?.x && a?.y === b?.y
  function remember(step) {
    history.push(step)
    if (history.length > 20) history.shift()
    undoBtn.disabled = false
  }

  const answering = () => {
    if (!busyAsks().length) return false
    chrome.say('Finish or cancel your answer first')
    return true
  }

  function tidyUp() {
    if (!model || answering()) return
    remember([...pins.map].map(([id, before]) => ({ id, before })))
    for (const id of pins.ids()) pins.delete(id)
    fitted = true
    aimed = false
    endFocus()
    layout({ free: true })
    fly(home())
    chrome.say('Tidied up. Undo brings your layout back.')
  }

  function undo() {
    if (!history.length || answering()) return
    for (const { id, before, after } of history.pop()) {
      if (!samePlace(pins.get(id), after)) continue
      if (before) pins.set(id, before)
      else pins.delete(id)
    }
    undoBtn.disabled = history.length === 0
    layout({ free: true })
  }

  function putBack(tile) {
    if (!pins.has(tile) || answering()) return
    remember([{ id: tile, before: pins.get(tile) }])
    pins.delete(tile)
    layout({ free: true })
  }

  const menu = el('div', 'b-menu')
  menu.setAttribute('role', 'menu')
  menu.setAttribute('aria-label', 'Card actions')
  menu.hidden = true
  stage.appendChild(menu)
  let menuFrom = null
  let menuAt = -Infinity

  function closeMenu(refocus = false) {
    if (menu.hidden) return
    menu.hidden = true
    menu.replaceChildren()
    if (refocus && menuFrom?.isConnected) menuFrom.focus()
    menuFrom = null
  }

  function openMenu(rows, x, y, from) {
    menu.replaceChildren()
    for (const row of rows) {
      if (row === '-') {
        if (menu.lastChild && menu.lastChild.tagName !== 'HR') menu.appendChild(el('hr'))
        continue
      }
      const b = el('button', 'b-mi', row.label)
      b.type = 'button'
      b.tabIndex = -1
      b.setAttribute('role', row.checked === undefined ? 'menuitem' : 'menuitemcheckbox')
      if (row.checked !== undefined) b.setAttribute('aria-checked', String(row.checked))
      b.addEventListener('click', (ev) => {
        ev.stopPropagation()
        closeMenu(true)
        row.run()
      })
      menu.appendChild(b)
    }
    if (menu.lastChild?.tagName === 'HR') menu.lastChild.remove()
    menuFrom = from
    menuAt = performance.now()
    menu.hidden = false
    const box = stage.getBoundingClientRect()
    menu.style.left = `${Math.round(Math.max(4, Math.min(x - box.left, box.width - menu.offsetWidth - 4)))}px`
    menu.style.top = `${Math.round(Math.max(4, Math.min(y - box.top, box.height - menu.offsetHeight - 4)))}px`
    menu.querySelector('button')?.focus()
  }

  function cardRows(id, node) {
    const keep = keepOpen.has(id)
    const shut = !keep && folded.has(id)
    return [
      { label: 'Keep open', checked: keep, run: () => keepCard(id, !keep) },
      ...(keep ? [] : [{ label: shut ? 'Expand' : 'Collapse', run: () => foldCard(id, !shut) }]),
      ...(shut || !node.talk ? [] : [{ label: opened(id) ? 'Make the conversation smaller' : 'Open the conversation here', run: () => openChat(id, !opened(id)) }])
    ]
  }

  function menuFor(target) {
    const every = [{ label: 'Expand all', run: () => foldAll(false) }, { label: 'Collapse all', run: () => foldAll(true) }]
    const tileId = target?.closest?.('[data-tile]')?.dataset.tile
    const tile = tileId && model ? model.tiles.find((t) => t.id === tileId) : null
    if (!tile) {
      return [...every, '-', { label: 'See all', run: () => seeAll() }, { label: 'Tidy up', run: tidyUp }, { label: activityOpen ? 'Hide Activity' : 'Show Activity', run: () => showActivity(!activityOpen, true) }]
    }
    const go = (id) => ({ label: 'Go to this card', run: () => focusNode(id) })
    const visit = (node) => (node?.click ? [{ label: 'Open in Orca', run: () => void openInOrca(node) }] : [])
    const back = pins.has(tile.id) ? [{ label: 'Put back in place', run: () => putBack(tile.id) }] : []
    const tail = ['-', ...every]
    if (tile.kind === 'frame') {
      const prs = tile.prs.map((pr) => ({ label: `Open pull request ${pr.title.split(' ')[0]}`, run: () => void openInOrca(pr) }))
      const cardId = target.closest('.b-live')?.dataset.id
      const node = cardId ? model.byId.get(cardId) : null
      if (node) return [...cardRows(cardId, node), '-', go(cardId), ...visit(node), ...prs, ...back, ...tail]
      const ids = foldable([tile])
      return [{ label: 'Expand the cards here', run: () => foldSome(ids, false) }, { label: 'Collapse the cards here', run: () => foldSome(ids, true) }, '-', ...visit(tile.home), ...prs, ...back, ...tail]
    }
    if (tile.kind === 'item') return [...cardRows(tile.id, tile.node), '-', go(tile.node.id), ...visit(tile.node), ...back, ...tail]
    if (tile.kind === 'ask') return [go(tile.node.id), ...visit(tile.node), ...back, ...tail]
    return [{ label: quiet.has('on') ? 'Fold the quiet ones' : 'Show the quiet ones', run: toggleQuiet }, ...back, ...tail]
  }

  function nativeMenu(target) {
    const picked = getSelection()
    return Boolean(target?.closest?.('input, textarea, .ask-context')) || (String(picked).trim() !== '' && picked.containsNode(target, true))
  }
  port.addEventListener('contextmenu', (ev) => {
    if (nativeMenu(ev.target)) return closeMenu()
    ev.preventDefault()
    if (!menu.hidden && performance.now() - menuAt < 150) return
    let [x, y] = [ev.clientX, ev.clientY]
    if (!x && !y) {
      const r = ev.target.getBoundingClientRect()
      ;[x, y] = [r.left + 8, r.bottom]
    }
    openMenu(menuFor(ev.target), x, y, ev.target.closest?.('button, [tabindex]') ?? null)
  })
  menu.addEventListener('keydown', (ev) => {
    const items = [...menu.querySelectorAll('button')]
    const i = items.indexOf(document.activeElement)
    if (ev.key === 'ArrowDown' || ev.key === 'ArrowUp') {
      ev.preventDefault()
      const step = ev.key === 'ArrowDown' ? 1 : -1
      items[(Math.max(-1, i) + step + items.length) % items.length]?.focus()
    } else if (ev.key === 'Home' || ev.key === 'End') {
      ev.preventDefault()
      items[ev.key === 'Home' ? 0 : items.length - 1]?.focus()
    } else if (ev.key === 'Escape' || ev.key === 'Tab') {
      ev.preventDefault()
      ev.stopPropagation()
      closeMenu(true)
    }
  })
  menu.addEventListener('contextmenu', (ev) => ev.preventDefault())
  life.on(document, 'pointerdown', (ev) => {
    if (!menu.hidden && !menu.contains(ev.target)) closeMenu()
  }, { capture: true })
  life.on(window, 'blur', () => closeMenu())
  life.on(window, 'resize', () => closeMenu())

  let swallowClick = false
  const HANDS_OFF = 'button, input, textarea, .ask-context, .say'

  port.addEventListener('pointerdown', touch, true)
  port.addEventListener('pointerdown', () => side && activityOpen && !roomy && showActivity(false), true)
  port.addEventListener('keydown', touch, true)
  port.addEventListener('pointerdown', (ev) => {
    swallowClick = false
    if (gesture || (ev.button !== 0 && ev.button !== 1) || (ev.button === 0 && ev.ctrlKey)) return
    const holder = ev.target.closest('[data-tile]')
    const start = { id: ev.pointerId, x: ev.clientX, y: ev.clientY, cam: { ...cam }, on: false }
    if (ev.button === 1 || !holder) gesture = { ...start, kind: 'pan' }
    else if (!ev.target.closest(HANDS_OFF) && (cam.z < FAR || !ev.target.closest('.talk'))) {
      const { tile } = holder.dataset
      gesture = { ...start, kind: 'drag', tile, card: ev.target.closest('[data-id]')?.dataset.id ?? null, from: spots.get(tile) }
    }
    if (gesture && ev.button === 1) ev.preventDefault()
  })

  life.on(window, 'pointermove', (ev) => {
    if (!gesture || ev.pointerId !== gesture.id) return
    const dx = ev.clientX - gesture.x
    const dy = ev.clientY - gesture.y
    if (!gesture.on) {
      if (Math.hypot(dx, dy) < 4) return
      if (gesture.kind === 'drag' && !gesture.from) return
      gesture.on = true
      byHand()
      port.setPointerCapture(gesture.id)
      port.classList.add(`g-${gesture.kind}`)
      if (gesture.kind === 'drag') tileEls.get(gesture.tile).el.classList.add('dragging')
    }
    if (gesture.kind === 'pan') {
      cam = { ...cam, x: gesture.cam.x + dx, y: gesture.cam.y + dy }
      queuePaint()
      return
    }
    const spot = { ...gesture.from, x: Math.round(gesture.from.x + dx / cam.z), y: Math.round(gesture.from.y + dy / cam.z) }
    spots.set(gesture.tile, spot)
    put(tileEls.get(gesture.tile).el, spot)
    drawTies()
  })

  function endGesture(ev) {
    if (!gesture || ev.pointerId !== gesture.id) return
    const done = gesture
    gesture = null
    port.classList.remove('g-pan', 'g-drag')
    if (!done.on) {
      if (ev.type === 'pointercancel') return
      if (done.kind === 'pan') return select(null)
      if (ev.target.closest?.('[role=button]')) return
      const entry = tileEls.get(done.tile)
      if (!entry) return
      if (OPTION_H * cam.z < MIN_PRESS_PX) focusNode(done.card ?? entry.tile.node?.id ?? entry.tile.home?.id)
      else select(done.tile)
      return
    }
    swallowClick = true
    life.after(() => (swallowClick = false), 0)
    if (done.kind === 'pan') return thaw()
    tileEls.get(done.tile)?.el.classList.remove('dragging')
    const { x, y } = spots.get(done.tile)
    remember([{ id: done.tile, before: pins.get(done.tile), after: { x, y } }])
    pins.set(done.tile, { x, y })
    layout({ free: !busyAsks().length })
    thaw()
  }
  life.on(window, 'pointerup', endGesture)
  life.on(window, 'pointercancel', endGesture)
  port.addEventListener('click', (ev) => {
    if (!swallowClick) return
    ev.stopPropagation()
    ev.preventDefault()
  }, true)
  port.addEventListener('pointermove', (ev) => {
    pointer = { x: ev.clientX, y: ev.clientY }
    if (!gesture?.on) hover(ev.target.closest('[data-tile]')?.dataset.tile ?? null)
    thaw()
  })
  port.addEventListener('pointerleave', () => {
    frozen()
    pointer = null
    hover(null)
    thaw()
  })
  world.addEventListener('focusout', () => life.after(thaw, 0))

  let wheelAt = 0
  let wheelBody = null
  port.addEventListener('wheel', (ev) => {
    closeMenu()
    const unit = ev.deltaMode === 1 ? 16 : ev.deltaMode === 2 ? 400 : 1
    const dx = ev.deltaX * unit
    const dy = ev.deltaY * unit
    const fresh = ev.timeStamp - wheelAt > 200
    wheelAt = ev.timeStamp
    if (ev.ctrlKey || ev.metaKey) {
      ev.preventDefault()
      wheelBody = null
      byHand()
      const box = port.getBoundingClientRect()
      const speed = Math.abs(dy) < 40 ? 0.01 : 0.0022
      cam = zoomAt(cam, ev.clientX - box.left, ev.clientY - box.top, Math.exp(-Math.max(-160, Math.min(160, dy)) * speed))
      queuePaint()
      return
    }
    if (fresh) {
      const body = cam.z < FAR ? null : ev.target.closest('.talk-body')
      wheelBody = body && body.scrollHeight > body.clientHeight + 1 && Math.abs(dy) >= Math.abs(dx) ? body : null
    }
    if (wheelBody && wheelBody.contains(ev.target)) return
    ev.preventDefault()
    if (wheelBody) return
    byHand()
    const sideways = ev.shiftKey && !dx
    cam = { ...cam, x: cam.x - (sideways ? dy : dx), y: cam.y - (sideways ? 0 : dy) }
    queuePaint()
  }, { passive: false })
  port.addEventListener('scroll', () => {
    port.scrollLeft = 0
    port.scrollTop = 0
  })

  life.on(document, 'keydown', (ev) => {
    if (!menu.hidden) {
      if (ev.key === 'Escape') closeMenu(true)
      return
    }
    if (ev.target.closest?.('input, textarea')) return
    if (ev.key === 'ContextMenu' || (ev.shiftKey && ev.key === 'F10')) {
      ev.preventDefault()
      const at = port.contains(document.activeElement) ? document.activeElement : null
      const r = (at ?? port).getBoundingClientRect()
      openMenu(menuFor(at), at ? r.left + 8 : r.left + r.width / 2, at ? r.bottom : r.top + r.height / 2, at)
      return
    }
    if (ev.key === 'Escape') {
      if (returnTo) back()
      else select(null)
      return
    }
    if ((ev.metaKey || ev.ctrlKey) && !ev.shiftKey && ev.key.toLowerCase() === 'z') {
      ev.preventDefault()
      undo()
    }
    if (ev.metaKey || ev.ctrlKey || ev.altKey || !model) return
    if (ev.key === '0') seeAll()
    if (ev.key === '1') zoomTo(1)
  })

  let reading = false
  let readAt = 0
  let readTimer = null
  function wantedReads() {
    if (!model || !awake() || gesture?.on || flying) return []
    const view = { x: -cam.x / cam.z, y: -cam.y / cam.z, w: port.clientWidth / cam.z, h: port.clientHeight / cam.z }
    const list = []
    for (const [id, talk] of talks) {
      const node = model.byId.get(id)
      const box = spots.get(model.where.get(id))
      if (!node?.talk || !box) continue
      if (folded.has(id) && !keepOpen.has(id) && node.state !== 'waiting') continue
      const busy = node.state === 'running' || node.state === 'waiting'
      const key = `${node.state}|${node.t}`
      if (!busy && talk.rev && talk.key === key) continue
      list.push({ id, key, at: talk.at, every: (cam.z >= FAR && hits(box, view) ? READ_MS : FAR_READ_MS) - 300, first: held.has(id) })
    }
    return nextReads(list, Date.now(), MAX_READS)
  }

  let noting = false
  async function readNotes() {
    if (noting || !model || !awake()) return
    const due = model.tiles.filter((t) => t.kind === 'item' && notes.get(t.id)?.key !== `${t.node.t}`).slice(0, MAX_READS)
    if (!due.length) return
    noting = true
    try {
      const answer = unwrap(await orca.plugin.request('fleet.notes', { cards: due.map((t) => t.id) }))
      if (life.over) return
      for (const got of Array.isArray(answer?.notes) ? answer.notes : []) {
        const tile = due.find((t) => t.id === got.id)
        const old = notes.get(got.id)
        notes.set(got.id, got.error ? { text: old?.text ?? '', error: old?.text ? '' : got.error, key: '' } : { text: got.note?.text ?? '', key: `${tile.node.t}` })
        if (tileEls.has(got.id)) drawItem(tileEls.get(got.id), tileEls.get(got.id).tile)
      }
      for (const id of notes.keys()) if (!model.byId.has(id)) notes.delete(id)
      if (opening) settleOpening()
      else layout()
      if (model.tiles.some((t) => t.kind === 'item' && !notes.has(t.id))) life.after(readNotes, 100)
    } catch {
    } finally {
      noting = false
    }
  }

  async function readNow() {
    for (const t of needTiles()) {
      const { view } = tileEls.get(t.id) ?? {}
      if (awake() && ['loading', 'unread', 'sending'].includes(view?.phase)) void view.load()
    }
    void readNotes()
    const list = wantedReads()
    if (reading || !list.length) return
    reading = true
    readAt = Date.now()
    for (const { id } of list) talks.get(id).at = readAt
    try {
      const answer = unwrap(await orca.plugin.request('fleet.talks', { cards: list.map(({ id }) => ({ id, rev: talks.get(id).rev })) }))
      if (life.over) return
      for (const got of Array.isArray(answer?.talks) ? answer.talks : []) {
        const talk = talks.get(got.id)
        if (!talk) continue
        if (got.error) {
          if (talk.view.empty) talk.view.say(`Could not read this conversation (${got.error})`)
          continue
        }
        talk.key = list.find((w) => w.id === got.id)?.key ?? ''
        if (got.same) continue
        talk.rev = got.rev
        talk.view.update(got.talk)
        says.get(got.id)?.heard(talk.view.told)
        if (cardEls.has(got.id) && model.byId.has(got.id)) drawStop(model.byId.get(got.id))
      }
    } catch {
    } finally {
      reading = false
    }
  }

  function soonRead() {
    if (readTimer) return
    readTimer = life.after(() => {
      readTimer = null
      void readNow()
    }, Math.max(60, readAt + MIN_READ_GAP_MS - Date.now()))
  }

  life.every(() => void readNow(), READ_MS)
  life.every(() => {
    if (awake()) for (const time of stage.querySelectorAll('time')) setTime(time, time.dataset.t ? Number(time.dataset.t) : null)
  }, 30000)

  let wasAwake = true
  function onWake() {
    html.toggleAttribute('data-ff-paused', document.visibilityState === 'hidden')
    const now = awake()
    if (now === wasAwake) return
    wasAwake = now
    if (now) void shared.pull()
    void (now ? feed.hello() : feed.ping())
  }
  onWake()
  life.on(document, 'visibilitychange', onWake)
  life.own(new ResizeObserver(() => {
    onWake()
    aimed = false
    if (ready) fitActivity()
    if (model) layout()
  })).observe(port)
  const watch = life.own(new ResizeObserver(measureBars))
  for (const e of [top, tools, zoomBar, byElementId('banner')]) watch.observe(e)
  life.own(orca.on('theme', () => {}))

  void (async () => {
    await options.after
    const [camera, chosen] = await Promise.all([load(orca, keys.camera), load(orca, keys.activity), shared.pull()])
    if (life.over) return
    stored = camera && typeof camera === 'object' ? camera : null
    activityChosen = typeof chosen === 'boolean'
    activityWanted = chosen !== false
    if (!side) showActivity(chosen !== false)
    fitActivity()
    measureBars()
    ready = true
    rebuild()
    await feed.hello()
  })()

  function stop() {
    for (const entry of tileEls.values()) {
      if (!entry.view) continue
      const { half } = entry.view
      if (half) memo.asks.set(entry.tile.node.id, half)
      entry.view.close()
    }
    for (const say of says.values()) say.close()
    for (const { view } of talks.values()) view.close()
    const saved = shared.finish()
    life.stop()
    for (const name of ['--b-under', '--b-over']) html.style.removeProperty(name)
    return saved
  }

  return { stop, accept: feed.accept, focusNode, back, zoomTo: (z) => (byHand(), (cam = zoomAt(cam, 0, 0, z / cam.z)), paintCamera()), get model() { return model }, get camera() { return { ...cam } }, get spots() { return spots }, get pins() { return pins.map }, get frozen() { return frozen() }, talks }
}
