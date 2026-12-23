import { ago, el, onActivate } from './render.js'
import { buildSide } from './side-model.js'
import { createAsk, createJump } from './ask.js'
import { createLife } from './life.js'
import { byElementId, createChrome, createCount, createFeed, createOpener, load, save, unwrap } from './chrome.js'

const PING_MS = 3000
const POLL_MS = 2500
const SETTLE_MS = 400
const LEAVE_MS = 350
const OPENING_MS = 8000
const FIRST_MS = 1750
const KEYBOARD_MS = 60
const MAX_BLINKING = 6
const BLINK_MS = 1400
const BAR = 52
export const OPENED_KEY = 'side7.quiet'
const COUNTS = [['need', 'need you', 'Needs you'], ['run', 'running', 'Running'], ['wait', 'waiting', 'Waiting']]

const strings = (value) => new Set(Array.isArray(value) ? value.filter((v) => typeof v === 'string') : [])
const short = (t) => ago(t, Date.now()).replace(' ago', '')
const still = () => matchMedia('(prefers-reduced-motion: reduce)').matches

function words(e, text) {
  if (e.textContent !== text) e.textContent = text
}

function setTime(time, t) {
  time.dataset.t = String(t ?? '')
  words(time, short(t))
}

const kept = new WeakMap()
function keep(parent, list, make) {
  const old = kept.get(parent) ?? new Map()
  const next = new Map()
  for (const data of list) {
    const was = old.get(data.id)
    const same = was && was.kind === data.kind ? was : { ...make(data), kind: data.kind }
    same.draw(data)
    next.set(data.id, same)
  }
  for (const entry of old.values()) {
    if ([...next.values()].includes(entry)) continue
    entry.close?.()
    entry.el.remove()
  }
  let at = parent.firstChild
  for (const { el: root } of next.values()) {
    if (root === at) at = at.nextSibling
    else parent.insertBefore(root, at)
  }
  kept.set(parent, next)
  return next
}

export function startPanel(orca, options = {}) {
  const life = createLife()
  const memo = options.memo ?? { asks: new Map(), says: new Map() }
  const html = document.documentElement
  html.dataset.surface = 'panel'
  const root = byElementId('app')
  const scroller = byElementId('scroller')
  const list = el('div', 's-list')
  const left = el('div', 's-col s-need')
  const right = el('div', 's-col')
  list.append(left, right)
  scroller.appendChild(list)

  const press = (cls, title, fn) => {
    const b = el('button', cls)
    b.setAttribute('type', 'button')
    if (title) b.title = title
    onActivate(b, fn)
    return b
  }
  const counts = COUNTS.map((count) => createCount(count, () => press('b-count', '', () => goTo(count[0]))))
  const countBtns = counts.map((c) => c.el)
  const chrome = createChrome({ main: scroller, stats: () => countBtns, life, extra: options.extra ?? null })
  const openNode = createOpener(orca, chrome.say)

  let model = null
  let opened = new Set()
  let ready = false
  let opening = true
  let openedAt = 0
  let dirty = false
  let pointer = null
  let overAt = -Infinity
  let scrolledAt = -Infinity
  let keyAt = -Infinity
  let thawTimer = null
  let locked = false
  const order = new Map()
  const turns = new Map()
  const views = new Map()
  const rings = new Set()
  const tops = new Map()

  const awake = () => document.visibilityState !== 'hidden' && root.clientWidth > 0
  const feed = createFeed(orca, {
    pingMs: options.pingMs ?? PING_MS,
    onData: () => draw(),
    helloInput: { asks: true },
    awake: () => awake() || !model,
    life
  })

  async function openLink(url) {
    try {
      const r = await orca.shell.openExternal(url)
      if (r && r.opened === false) chrome.say('Did not open this link')
    } catch {
      chrome.say('Could not open this link')
    }
  }

  const needCards = () => [...(kept.get(needList)?.values() ?? [])]
  function inNeed() {
    if (!pointer || pointer.y < BAR || !needSection.isConnected) return false
    const box = needSection.getBoundingClientRect()
    return pointer.x >= box.left && pointer.x <= box.right && pointer.y >= box.top && pointer.y <= box.bottom
  }
  function focused() {
    const e = document.activeElement
    return needSection.contains(e) && document.hasFocus() && (e.tagName === 'INPUT' || e.matches(':focus-visible'))
  }
  const answering = () => [...views.values()].some(({ view }) => view.busy)
  const holding = () => Boolean(inNeed() || focused() || answering())
  function held() {
    if (opening) return false
    if (holding()) {
      overAt = performance.now()
      lock()
    }
    return performance.now() - overAt < LEAVE_MS
  }
  function lock() {
    if (locked) return
    locked = true
    for (const { el: card } of needCards()) card.style.minHeight = `${card.getBoundingClientRect().height}px`
    list.style.minHeight = `${list.getBoundingClientRect().height}px`
  }
  function unlock() {
    if (!locked) return
    locked = false
    for (const { el: card } of needCards()) {
      card.style.minHeight = ''
      card.classList.remove('s-over')
    }
    list.style.minHeight = ''
  }
  function thaw() {
    if (held()) {
      life.cancel(thawTimer)
      if (!holding()) thawTimer = life.after(thaw, LEAVE_MS + 20)
      return
    }
    unlock()
    if (dirty) draw()
  }

  function settle() {
    for (const { view } of views.values()) view.fit()
    const moved = !scroller.hidden
    for (const [id, { view, root: card }] of views) {
      const at = `${card.offsetTop + (card.offsetParent?.offsetTop ?? 0)}|${card.offsetWidth}`
      if (moved && tops.get(id) !== at) view.moved()
      tops.set(id, at)
    }
    for (const id of tops.keys()) if (!views.has(id)) tops.delete(id)
  }

  function titled(cls, node) {
    const title = el('span', cls)
    title.setAttribute('role', 'button')
    title.tabIndex = 0
    title.dataset.open = node.id
    return title
  }

  function ring(host, on) {
    const box = host.querySelector(':scope > .b-ask-ring')
    if (on && !box) {
      const next = el('i', 'b-ask-ring')
      if (rings.size < MAX_BLINKING) {
        next.classList.add('on')
        next.style.animationDelay = `${-Math.round(performance.now() % BLINK_MS)}ms`
        rings.add(next)
      }
      host.appendChild(next)
    } else if (!on && box) {
      rings.delete(box)
      box.remove()
    }
  }

  function makeAsk({ id, node: first }) {
    let node = first
    let sig = ''
    const card = el('section', 'b-tile b-ask')
    const clip = el('div', 'b-clip')
    const inner = el('div', 'b-in')
    const from = el('header', 'b-from')
    const title = titled('', first)
    onActivate(title, () => void openNode(node))
    const time = el('time')
    from.append(title, time)
    const view = createAsk({
      title: first.ask.text,
      half: memo.asks.get(id) ?? null,
      more: 'Show all',
      request: async (name, input) => {
        const got = unwrap(await orca.plugin.request(name, { ...input, id, ...(name === 'fleet.ask' ? { reuse: true } : {}) }))
        if (name !== 'fleet.ask' || ['loading', 'unread', 'sending'].includes(view.phase) || !held()) return got
        sig = ''
        dirty = true
        return null
      },
      open: () => void openNode(node, { direct: true }),
      openLink: (url) => void openLink(url),
      allow: () => performance.now() - scrolledAt >= SETTLE_MS || performance.now() - keyAt < KEYBOARD_MS,
      onState: (waiting) => {
        ring(card, waiting)
        card.classList.toggle('done', !waiting)
        card.classList.remove('s-over')
        if (locked && card.querySelector('.ask-note') && !card.querySelector('.ask-all')) card.classList.toggle('s-over', card.getBoundingClientRect().height > (parseFloat(card.style.minHeight) || Infinity) + 0.5)
        queueMicrotask(() => {
          showCounts()
          settleOpening()
          thaw()
        })
      }
    })
    inner.append(from, view.el)
    clip.appendChild(inner)
    card.append(clip)
    views.set(id, { view, root: card })
    memo.asks.delete(id)
    view.start(feed.snapshot.asks?.[id])
    return {
      el: card,
      draw: (data) => {
        node = data.node
        words(title, data.title)
        title.title = `${node.title}\nOpen in Orca`
        setTime(time, node.t)
        view.say(node.ask.text)
        const next = JSON.stringify([node.ask, node.t])
        if (next === sig) return
        const known = !sig && view.phase !== 'loading'
        sig = next
        if (!known && awake()) void view.load()
      },
      close: () => {
        views.delete(id)
        view.close()
        ring(card, false)
      }
    }
  }

  function makeItem({ node: first }) {
    let node = first
    const card = el('section', 'b-tile b-item')
    const inner = el('div', 'b-in')
    const top = el('header', 'b-from')
    const time = el('time')
    const title = titled('b-name', first)
    onActivate(title, () => void openNode(node))
    top.append(el('span', 'b-state', 'Waiting for you'), time)
    inner.append(top, title)
    card.appendChild(inner)
    ring(card, true)
    return {
      el: card,
      draw: (data) => {
        node = data.node
        words(title, data.title)
        title.title = `${node.title}\nOpen in Orca`
        setTime(time, node.t)
      },
      close: () => ring(card, false)
    }
  }

  function makeCard({ node: first }) {
    let node = first
    const card = el('article', 'b-live s-card')
    const head = el('header')
    const dot = el('i')
    const title = titled('b-title', first)
    const badge = el('small')
    const time = el('time')
    const also = el('div', 'b-also')
    const line = el('div', 's-now')
    const pulse = el('i', 't-pulse')
    const text = el('span')
    const stop = createJump({ open: () => void openNode(node, { direct: true }) })
    stop.say('Stopped, waiting for you')
    const open = () => void openNode(node)
    onActivate(title, open)
    card.addEventListener('click', open)
    head.append(dot, title, badge, time)
    line.append(pulse, text)
    card.append(head, also, line, stop.el)
    return {
      el: card,
      draw: (data) => {
        node = data.node
        const waiting = !data.now
        dot.className = `b-dot s-${node.state}`
        words(title, data.title)
        title.title = `${data.tip}\nOpen in Orca`
        words(badge, node.badge ?? '')
        badge.hidden = !node.badge
        words(also, data.also.length ? `Also: ${data.also.join(' · ')}` : '')
        also.hidden = !data.also.length
        words(text, data.now)
        text.title = data.now
        line.hidden = waiting
        pulse.hidden = node.state !== 'running'
        stop.el.hidden = !waiting
        card.classList.toggle('failed', node.state === 'failed')
        card.classList.toggle('stopped', waiting)
        ring(card, waiting)
        setTime(time, node.t)
      },
      close: () => ring(card, false)
    }
  }

  function makePr({ node: first }) {
    let node = first
    const b = press('b-pr', '', () => void openNode(node))
    b.dataset.open = first.id
    return {
      el: b,
      draw: (data) => {
        node = data.node
        words(b, node.title.split(' ')[0])
        b.title = `${node.title}\n${node.sub}\nOpen this pull request`
      }
    }
  }

  const asList = (nodes) => nodes.map((node) => ({ id: node.id, node }))

  function makeFrame({ home: first }) {
    let home = first
    const card = el('section', 'b-tile b-frame')
    const inner = el('div', 'b-in')
    const head = el('header', 'b-fhead')
    const name = titled('b-home', first)
    onActivate(name, () => void openNode(home))
    const sub = el('small')
    const prs = el('span', 'b-prs')
    const cards = el('div', 's-cards')
    head.append(name, sub, prs)
    inner.append(head, cards)
    card.appendChild(inner)
    return {
      el: card,
      draw: (data) => {
        home = data.home
        card.style.setProperty('--h', data.hue)
        words(name, home.title)
        name.title = `${home.title}\nOpen in Orca`
        words(sub, data.sub === home.title ? '' : data.sub)
        keep(prs, asList(data.prs), makePr)
        prs.hidden = !data.prs.length
        keep(cards, data.cards.map((c) => ({ ...c, id: c.node.id })), makeCard)
      },
      close: () => keep(cards, [], makeCard)
    }
  }

  function makeWait({ node: first }) {
    let node = first
    const row = press('b-row', '', () => void openNode(node))
    row.dataset.open = first.id
    const top = el('div', 's-row1')
    const title = el('strong')
    const time = el('time')
    const text = el('span')
    top.append(title, time)
    row.append(top, text)
    return {
      el: row,
      draw: (data) => {
        node = data.node
        words(title, data.title)
        words(text, data.text)
        row.title = `${node.title}\n${data.text}\nOpen in Orca`
        setTime(time, node.t)
      }
    }
  }

  function makeRow({ id, mark = '' }) {
    let node = { id }
    const row = press('ba-row', '', () => void openNode(node))
    row.dataset.open = id
    const title = el('span')
    const time = el('time')
    row.append(...(mark ? [el('i', `ba-mark ${mark}`)] : []), title, time)
    return {
      el: row,
      draw: (data) => {
        node = data.node ?? { id }
        words(title, data.title)
        row.title = `${data.node?.title ?? data.title}${data.node?.word ? `\n${data.node.word}` : ''}\nOpen in Orca`
        setTime(time, data.t)
      }
    }
  }

  function makeLine(first) {
    const box = el('div', 's-line')
    const row = makeRow(first)
    const prs = el('span', 'b-prs')
    const agents = el('div', 's-agents')
    const top = el('div', 's-both')
    top.append(row.el, prs)
    box.append(top, agents)
    box.classList.toggle('s-bot', first.bot === true)
    return {
      el: box,
      draw: (data) => {
        row.draw(data)
        keep(prs, asList(data.prs), makePr)
        prs.hidden = !data.prs.length
        keep(agents, data.agents, makeRow)
        agents.hidden = !data.agents.length
      }
    }
  }

  function makeGroup({ id }) {
    const box = el('div')
    const head = press('s-repo', '', () => {
      if (!opened.delete(id)) opened.add(id)
      drawRest()
      void save(orca, OPENED_KEY, [...opened])
    })
    const name = el('span')
    const count = el('small')
    const rows = el('div', 's-kids')
    head.append(name, count, el('i'))
    box.append(head, rows)
    return {
      el: box,
      draw: (data) => {
        const on = opened.has(id)
        words(name, data.title)
        name.title = data.title
        words(count, String(data.rows.length))
        head.classList.toggle('open', on)
        head.setAttribute('aria-expanded', String(on))
        rows.hidden = !on
        keep(rows, on ? data.rows : [], makeLine)
      }
    }
  }

  const bodies = {
    run: { title: 'Running', cls: 's-tiles', make: makeFrame, none: 'Nothing is running.' },
    failed: { title: 'Just failed', cls: 's-tiles', make: makeFrame },
    wait: { title: 'Waiting', cls: 's-rows s-waits', make: makeWait },
    done: { title: 'Just done', cls: 's-rows', make: makeRow },
    quiet: { title: 'Quiet', cls: 's-rows', make: makeGroup }
  }
  function makeSection({ id }) {
    const { title, cls, make, none } = bodies[id]
    const box = el('section', 's-sec')
    box.dataset.part = id
    const body = el('div', cls)
    const empty = el('p', 's-empty', none ?? '')
    box.append(el('h4', '', title), body, empty)
    return {
      el: box,
      draw: ({ rows }) => {
        keep(body, rows, make)
        body.hidden = !rows.length
        empty.hidden = rows.length > 0
      }
    }
  }

  const needSection = el('section', 's-sec')
  needSection.dataset.part = 'need'
  const needList = el('div', 's-tiles')
  needSection.append(el('h4', '', 'Needs you'), needList)
  left.appendChild(needSection)
  const reading = el('p', 's-empty s-reading', 'Reading…')
  scroller.prepend(reading)

  const makers = { ask: makeAsk, frame: makeFrame, item: makeItem }
  const drawNeed = () => {
    keep(needList, model.need, (data) => makers[data.kind](data))
    left.hidden = !model.need.length
    list.classList.toggle('one', !model.need.length)
  }
  function drawRest() {
    const done = model.done.map((row) => ({ ...row, mark: 'm-done' }))
    const parts = [['run', model.run], ['failed', model.failed], ['wait', model.wait], ['done', done], ['quiet', model.quiet]]
    keep(right, parts.filter(([id, rows]) => rows.length || bodies[id].none).map(([id, rows]) => ({ id, rows })), makeSection)
  }

  function showCounts() {
    if (!model) return
    const answered = model.need.filter((e) => views.get(e.id)?.view.waiting === false).length
    COUNTS.forEach(([zone], i) => counts[i].set(feed.snapshot.full ? String(model.counts[zone] - (zone === 'need' ? answered : 0)) : '–'))
    chrome.fit()
  }

  function settleOpening() {
    if (!opening || !model) return
    const loading = [...views.values()].some(({ view }) => view.phase === 'loading')
    if (feed.snapshot.full && !loading) opening = false
    else if (performance.now() - openedAt >= OPENING_MS) opening = false
  }

  function draw() {
    if (life.over) return
    if (!chrome.head(feed.snapshot, feed.problem) || !ready) return
    if (!openedAt) {
      openedAt = performance.now()
      life.after(() => (draw(), settleOpening()), FIRST_MS)
      life.after(settleOpening, OPENING_MS)
    }
    if (!feed.snapshot.full && !model && performance.now() - openedAt < FIRST_MS - 5) return
    reading.hidden = true
    const hold = held()
    model = buildSide(feed.snapshot, { order, turns })
    dirty = hold
    if (!hold) {
      unlock()
      drawNeed()
    }
    drawRest()
    showCounts()
    settle()
    settleOpening()
    if (hold) thaw()
  }

  function goTo(zone) {
    const part = list.querySelector(`[data-part="${zone}"]`)
    if (part && !part.closest('[hidden]')) part.scrollIntoView({ block: 'start', behavior: still() ? 'auto' : 'smooth' })
  }

  const point = (ev) => {
    pointer = { x: ev.clientX, y: ev.clientY }
    if (locked || inNeed()) thaw()
  }
  const lift = () => {
    if (!pointer) return
    held()
    pointer = null
    thaw()
  }
  life.on(document, 'pointermove', point)
  life.on(document, 'pointerdown', point, { capture: true })
  life.on(document, 'pointerup', (ev) => ev.pointerType === 'touch' && lift())
  life.on(html, 'pointerleave', lift)
  left.addEventListener('focusin', () => thaw())
  left.addEventListener('focusout', () => life.after(thaw, 0))
  scroller.addEventListener('scroll', () => {
    scrolledAt = performance.now()
    if (locked || inNeed()) thaw()
  }, { passive: true })
  for (const type of ['keydown', 'keyup']) life.on(document, type, () => (keyAt = performance.now()), { capture: true })

  let wasAwake = true
  function onWake() {
    html.toggleAttribute('data-ff-paused', document.visibilityState === 'hidden')
    const now = awake()
    if (now === wasAwake) return
    wasAwake = now
    if (now) void feed.hello()
  }
  onWake()
  life.on(document, 'visibilitychange', onWake)
  let width = 0
  life.own(new ResizeObserver(() => {
    onWake()
    if (scroller.clientWidth === width) return
    width = scroller.clientWidth
    unlock()
  })).observe(root)
  life.own(new ResizeObserver(settle)).observe(needSection)
  life.own(orca.on('theme', () => {}))
  life.every(() => {
    const late = [...views.values()].filter(({ view }) => ['loading', 'unread', 'sending'].includes(view.phase))
    if (late.length && awake()) for (const { view } of late) void view.load()
  }, POLL_MS)
  life.every(() => {
    if (awake()) for (const time of list.querySelectorAll('time')) setTime(time, time.dataset.t ? Number(time.dataset.t) : null)
  }, 30000)

  void (async () => {
    await options.after
    opened = strings(await load(orca, OPENED_KEY))
    if (life.over) return
    ready = true
    draw()
    await feed.hello()
  })()

  function stop() {
    for (const [id, { view }] of views) {
      const { half } = view
      if (half) memo.asks.set(id, half)
      view.close()
    }
    life.stop()
    return Promise.resolve()
  }

  return { stop, accept: feed.accept, draw, get snapshot() { return feed.snapshot }, get model() { return model }, get held() { return held() }, get opening() { return opening } }
}
