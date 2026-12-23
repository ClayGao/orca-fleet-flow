import { join } from 'node:path'
import { pathToFileURL } from 'node:url'

const args = process.argv.slice(2)
const [port = '4178', data = 'sample', only = ''] = args.filter((a) => !a.startsWith('--'))
const WIDTHS = [641, 783, 1049, 1440]
const flags = args.filter((a) => a.startsWith('--'))
const widths = flags.flatMap((a) => (a.startsWith('--width=') ? a.slice(8).split(',').map(Number) : [NaN]))
if (widths.some((w) => !WIDTHS.includes(w))) throw new Error(`use --width= with ${WIDTHS.join(', ')}`)
if (!process.env.PLAYWRIGHT_CORE) throw new Error('set PLAYWRIGHT_CORE to a playwright-core directory')
const { chromium } = await import(pathToFileURL(join(process.env.PLAYWRIGHT_CORE, 'index.mjs')).href)
const NARROW = { width: 641, height: 782, scale: 1.2 }
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))
let failed = 0
let passed = 0
const say = (ok, label, more = '') => {
  if (ok) passed++
  else failed++
  if (!ok || process.env.LOUD) console.log(`${ok ? 'ok  ' : 'FAIL'} ${label} ${ok ? '' : more}`)
}

const measure = () => {
  const z = globalThis.fleet.camera.z
  const box = (e) => e.getBoundingClientRect()
  const tiles = [...document.querySelectorAll('.b-tile')]
  const paint = document.createElement('canvas').getContext('2d', { willReadFrequently: true })
  const mix = (colors) => {
    paint.clearRect(0, 0, 1, 1)
    for (const c of colors) {
      paint.fillStyle = c
      paint.fillRect(0, 0, 1, 1)
    }
    return [...paint.getImageData(0, 0, 1, 1).data].slice(0, 3)
  }
  const light = (rgb) => rgb.map((v) => v / 255).map((v) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4)).reduce((n, v, i) => n + v * [0.2126, 0.7152, 0.0722][i], 0)
  const contrast = (e) => {
    const under = []
    for (let n = e; n; n = n.parentElement) under.unshift(getComputedStyle(n).backgroundColor)
    const a = light(mix(under))
    const b = light(mix([...under, getComputedStyle(e).color]))
    return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05)
  }
  let px = Infinity
  let low = { ratio: Infinity }
  const text = document.createTreeWalker(document.getElementById('app'), NodeFilter.SHOW_TEXT)
  for (let n = text.nextNode(); n; n = text.nextNode()) {
    const e = n.parentElement
    if (!n.data.trim() || !e.checkVisibility({ visibilityProperty: true }) || e.closest(':disabled')) continue
    px = Math.min(px, parseFloat(getComputedStyle(e).fontSize))
    const ratio = contrast(e)
    if (ratio < low.ratio) low = { ratio: Number(ratio.toFixed(2)), text: n.data.slice(0, 20), cls: e.className }
  }
  const boxes = tiles.map((e) => ({ id: e.dataset.tile, ...box(e).toJSON() }))
  let gap = Infinity
  const over = []
  boxes.forEach((a, i) => boxes.slice(i + 1).forEach((b) => {
    const dx = Math.max(a.left, b.left) - Math.min(a.right, b.right)
    const dy = Math.max(a.top, b.top) - Math.min(a.bottom, b.bottom)
    const d = Math.max(dx, dy)
    if (d < 0) over.push([a.id, b.id])
    gap = Math.min(gap, d)
  }))
  const activity = document.querySelector('.b-activity')
  const panel = activity.hidden ? null : box(activity)
  const room = innerWidth - (panel ? 228 : 16) - 16
  return {
    px,
    low,
    gap: gap / z,
    right: Math.max(...boxes.filter((b) => (globalThis.fleet.model.tiles.find((t) => t.id === b.id)?.col ?? 9) <= 1).map((b) => b.right)),
    openZ: Math.max(0.65, Math.min(1, room / 748)),
    over,
    z,
    covered: panel ? boxes.filter((b) => b.left < panel.right && b.right > panel.left && b.top < panel.bottom && b.bottom > panel.top).length : 0,
    tight: [...document.querySelectorAll('.b-live, .b-frame')].flatMap((e) => [...e.querySelectorAll(':scope > .b-in > .b-live')].map((c) => [box(c), box(e)])).filter(([c, f]) => c.left < f.left || c.right > f.right || c.top < f.top || c.bottom > f.bottom + 0.5).length,
    ...globalThis.linesNow(),
    clipped: tiles.filter((e) => e.firstChild.offsetHeight > e.offsetHeight + 1).map((e) => e.dataset.tile),
    options: Math.min(Infinity, ...[...document.querySelectorAll('.ask-option')].map((e) => box(e).height * devicePixelRatio)),
    counts: globalThis.fleet.model.counts,
    asks: document.querySelectorAll('.b-ask').length,
    rings: document.querySelectorAll('.b-ask-ring').length,
    frames: document.querySelectorAll('.b-frame').length,
    lives: document.querySelectorAll('.b-live').length,
    also: [...document.querySelectorAll('.b-also')].filter((e) => !e.hidden).map((e) => `${e.previousSibling.querySelector('.b-title').textContent}|${e.textContent}`),
    talkH: Math.min(Infinity, ...[...document.querySelectorAll('.b-live .talk')].map((e) => e.offsetHeight)),
    talks: [...document.querySelectorAll('.b-live')].every((e) => e.querySelector('.talk-list').childNodes.length > 0),
    ends: [...document.querySelectorAll('.b-live .talk-body')].every((b) => b.scrollHeight - b.scrollTop - b.clientHeight < 3),
    running: globalThis.fleet.model.tiles.flatMap((t) => t.cards ?? []).filter((c) => c.node.state === 'running').length
  }
}

const linesNow = () => {
  globalThis.linesNow = () => {
    const { spots, model } = globalThis.fleet
    const boxes = [...spots]
    const crossed = new Set()
    for (const path of document.querySelectorAll('.b-tie')) {
      const n = path.getTotalLength()
      for (let i = 4; i < n - 4; i += 3) {
        const q = path.getPointAtLength(i)
        for (const [id, s] of boxes) if (q.x > s.x + 1 && q.x < s.x + s.w - 1 && q.y > s.y + 1 && q.y < s.y + s.h - 1) crossed.add(id)
      }
    }
    const lefts = new Map()
    for (const t of model.tiles) lefts.set(t.col, (lefts.get(t.col) ?? new Set()).add(spots.get(t.id).x))
    return {
      crossed: [...crossed],
      back: model.ties.filter((t) => spots.get(t.b).x - spots.get(t.a).x - spots.get(t.a).w < 72).length,
      edges: Math.max(...[...lefts.values()].map((s) => s.size))
    }
  }
}

const shapeNow = () => {
  const { x, y, z } = globalThis.fleet.camera
  const port = document.querySelector('.b-port').getBoundingClientRect()
  const out = {}
  for (const e of document.querySelectorAll('.b-tile, .b-tile .b-in > *, .ask-option, .ask-q, .b-title, .t-text')) {
    const b = e.getBoundingClientRect()
    const range = document.createRange()
    range.selectNodeContents(e)
    const key = `${e.closest('.b-tile').dataset.tile}/${e.className}/${Object.keys(out).length}`
    out[key] = { box: [b.left - port.left - x, b.top - port.top - y, b.width, b.height].map((v) => v / z), lines: e.childElementCount ? 0 : new Set([...range.getClientRects()].map((r) => Math.round(((r.top - port.top - y) / z) * 2))).size }
  }
  return out
}

const browser = await chromium.launch({ headless: true })
async function open(name, query = '', { width = 1049, height = 938, scale = 1, theme = 'light', reducedMotion = 'no-preference', context: given, wait = data === 'live' ? 14000 : 1800 } = {}) {
  const context = given ?? (await browser.newContext({ viewport: { width, height }, deviceScaleFactor: scale, reducedMotion }))
  const page = await context.newPage()
  await page.addInitScript(linesNow)
  page.setDefaultTimeout(6000)
  page.on('pageerror', (e) => say(false, `${name}: page error`, e.stack))
  page.on('console', (m) => m.type() === 'error' && !m.text().startsWith('Failed to load resource') && say(false, `${name}: console error`, m.text()))
  await page.goto(`http://127.0.0.1:${port}/dev/frame.html?surface=editor&data=${data}&scenario=board&theme=${theme}&debug=1${query}`)
  await page.waitForSelector('.b-tile', { timeout: 20000 })
  await sleep(wait)
  return page
}
const close = (page) => page.context().close()

function judge(name, got) {
  say(got.over.length === 0 && got.gap >= 14, `${name}: cards keep at least 14 px apart`, JSON.stringify([got.gap, got.over]))
  say(got.px >= 11 && Math.abs(got.z - got.openZ) < 0.001, `${name}: text is at least 11 px before scaling, and the zoom fits two stations`, `${got.px} ${got.z} ${got.openZ}`)
  say(got.options >= 24, `${name}: options are at least 24 px high`, `${got.options}`)
  say(got.covered === 0, `${name}: Activity covers nothing`)
  say(got.tight === 0, `${name}: every agent card is inside its worktree frame`)
  say(got.crossed.length === 0, `${name}: no line goes through a card or a frame`, got.crossed.join())
  say(got.back === 0 && got.edges === 1, `${name}: each station is to the right of the one before, on one left edge`, JSON.stringify([got.back, got.edges]))
  say(got.clipped.length === 0, `${name}: nothing is cut off`, got.clipped.join())
  say(got.low.ratio >= 4.5, `${name}: contrast is at least 4.5`, JSON.stringify(got.low))
  say(got.talkH >= 150, `${name}: every conversation is at least 150 px tall`, `${got.talkH}`)
  say(got.lives >= got.frames && got.talks && got.ends, `${name}: every running card shows its conversation, newest last`)
  say(got.rings === got.counts.need && got.asks <= got.counts.need, `${name}: one yellow frame per question`, JSON.stringify([got.rings, got.asks]))
}

async function leave(page) {
  const [x, y] = await page.evaluate(() => {
    for (let y = innerHeight - 90; y > 70; y -= 12) for (let x = 2; x < innerWidth; x += 12) if (document.elementFromPoint(x, y)?.closest('.b-port') && !document.elementFromPoint(x, y).closest('.b-tile, .b-activity')) return [x, y]
    return [2, 500]
  })
  await page.mouse.move(x, y)
}

async function topAsk(page, name) {
  const got = await page.evaluate(() => {
    const first = [...document.querySelectorAll('.b-tile')].filter((e) => e.querySelector('.b-ask-ring')).sort((a, b) => a.getBoundingClientRect().top - b.getBoundingClientRect().top || a.getBoundingClientRect().left - b.getBoundingClientRect().left)[0]
    if (!first) return null
    const side = document.querySelector('.b-activity')
    const from = side.hidden ? 0 : side.getBoundingClientRect().right
    const out = [...first.querySelectorAll(first.classList.contains('b-frame') ? '.b-live.stopped .ask-stop' : '.ask-q, .ask-option')].map((e) => e.getBoundingClientRect())
    return { frame: first.classList.contains('b-frame'), high: Math.round(first.offsetHeight * fleet.camera.z), n: out.length, bad: out.filter((b) => b.left < from || b.right > innerWidth || b.top < 50 || b.bottom > innerHeight - (side.hidden ? 50 : 0)).length }
  })
  if (process.env.LOUD) console.log(`     ${name}: ${JSON.stringify(got)}`)
  if (got) say(got.n >= (got.frame ? 1 : 2) && got.bad === 0, `${name}: the top question and its options are in view at opening`, JSON.stringify(got))
}

async function panTo(page, target) {
  const { width, height } = page.viewportSize()
  const { x, y, width: w, height: h } = await target.boundingBox()
  const across = w < width - 40 && (x < 16 || x + w > width - 16) ? x + w / 2 - width / 2 : 0
  if (across) {
    await page.mouse.move(width - 4, height / 2)
    await page.mouse.wheel(across, 0)
    await sleep(300)
  }
  if (y >= 70 && y + h <= height - 80) return
  await page.mouse.move(width - 4, height / 2)
  await page.mouse.wheel(0, y - height / 2)
  await sleep(300)
}

const fitNow = () => {
  const { x, y, z } = globalThis.fleet.camera
  const port = document.querySelector('.b-port').getBoundingClientRect()
  const boxes = [...document.querySelectorAll('.b-tile')].map((e) => e.getBoundingClientRect())
  const [left, top, right, bottom] = [Math.min(...boxes.map((b) => b.left)), Math.min(...boxes.map((b) => b.top)), Math.max(...boxes.map((b) => b.right)), Math.max(...boxes.map((b) => b.bottom))]
  const panel = document.querySelector('.b-activity')
  const from = panel.hidden ? port.left : panel.getBoundingClientRect().right
  return { x, y, z, left, top, right, bottom, whole: left >= from && top >= port.top + 40 && right <= port.right && bottom <= port.bottom, high: (bottom - top) / z, room: port.height, wide: (right - left) / z, across: port.right - from }
}

async function seeAll(page, name) {
  await page.getByRole('button', { name: 'See all' }).click()
  await sleep(1300)
  const got = await page.evaluate(fitNow)
  const more = JSON.stringify(got)
  say(got.z >= 0.3 && got.z <= 1, `${name}: See all stays between 30% and 100%`, more)
  say(got.whole || (got.z === 0.3 && got.top >= 40), `${name}: See all shows everything, or stops at 30%`, more)
  say(got.z === 1 || got.high * (got.z + 0.02) > got.room - 124 || got.wide * (got.z + 0.02) > got.across - 32, `${name}: See all shrinks no more than it must`, more)
  if (process.env.LOUD) console.log(`     ${name}: ${Math.round(got.z * 100)}% whole=${got.whole}`)
  return got
}

async function look(query, size, theme) {
  const { width } = size
  const name = `${width} ${theme} ${query || 'default'}`
  const page = await open(name, query, { ...size, theme })
  const got = await page.evaluate(measure)
  judge(name, got)
  const want = new URLSearchParams(query)
  if (data === 'sample') {
    if (want.has('run')) say(got.running === Number(want.get('run')) + (want.has('twin') ? 1 : 0) && got.running === got.counts.run && got.counts.need === (want.has('bare') ? 0 : Number(want.get('asks') ?? 3)), `${name}: shows what is there`, JSON.stringify(got.counts))
    if (want.has('twin')) say((await page.evaluate(() => fleet.model.tiles.filter((t) => t.cards?.length === 2).length)) === 1, `${name}: two agents share one frame`)
    if (want.has('two')) say(got.also.join() === 'Newer of the two|Also: Older of the two', `${name}: a card with two items names both`, got.also.join())
  }
  say(got.right <= width && (await page.evaluate(() => document.querySelector('.b-activity').hidden === innerWidth < 992)), `${name}: stations 1 and 2 are in view, Activity only where it fits`, JSON.stringify([got.right, got.z]))
  await topAsk(page, name)
  const full = await page.evaluate('fleet.camera.z')
  for (const z of [0.5, 0.25]) {
    const [before, after] = await page.evaluate(`[${full}, ${z}].map((z) => (fleet.zoomTo(z), (${shapeNow})()))`)
    const bad = Object.keys(before).filter((k) => !after[k] || after[k].lines !== before[k].lines || after[k].box.some((v, i) => Math.abs(v - before[k].box[i]) * z > 1))
    say(bad.length === 0 && Object.keys(before).length > 5, `${name}: ${z * 100}% is the same picture, smaller`, bad.slice(0, 3).join())
  }
  await seeAll(page, name)
  if (process.env.SHOTS) await page.screenshot({ path: join(process.env.SHOTS, `see-all-${data}-${width}-${theme}${query.replaceAll('&', '-')}.png`) })
  await page.getByRole('button', { name: 'Tidy up' }).click()
  await sleep(1300)
  say((await page.evaluate('fleet.camera.z')) === got.z, `${name}: Tidy up goes back to the opening zoom`)
  await panTo(page, page.locator('.b-chip'))
  await page.locator('.b-chip').click()
  await sleep(500)
  const spread = await page.evaluate(measure)
  say(spread.over.length === 0 && spread.gap >= 14 && spread.clipped.length === 0, `${name}: quiet list opens without covering anything`)
  const listed = await page.evaluate(() => {
    for (const b of document.querySelectorAll('.b-more')) b.click()
    return new Promise((r) => setTimeout(() => r([document.querySelectorAll('.b-quiet-list .b-row').length, parseInt(document.querySelector('.b-chip b').textContent)]), 100))
  })
  say(listed[0] === listed[1], `${name}: the quiet number is what the list holds`, listed.join())
  await close(page)
}

const option = (page, card = 0, n = 0) => page.locator('.b-ask').nth(card).locator('.ask-option').nth(n)
const spotOf = async (loc) => JSON.stringify(await loc.boundingBox())
const sent = (page) => page.evaluate(() => globalThis.preview.recorded.length)

const flows = {
  async 'the opening view'() {
    const page = await open('opening', '&story', NARROW)
    const now = () => page.evaluate(() => ({ ...fleet.camera, side: !document.querySelector('.b-activity').hidden }))
    const again = async () => {
      await page.reload()
      await page.waitForSelector('.b-tile')
      await sleep(3000)
    }
    const text = await page.evaluate(() => ({ all: document.querySelector('.b-world').textContent, strong: [...document.querySelectorAll('.b-world strong')].map((e) => e.textContent), code: [...document.querySelectorAll('.b-world code')].map((e) => [e.textContent, getComputedStyle(e).fontFamily]), made: document.querySelectorAll('.b-world b, .b-world img').length }))
    say(!/\*\*|`|## |NO_REPLY/.test(text.all), 'opening: no markdown signs and no NO_REPLY on the cards')
    say(['Phone width', '20 minutes', 'Two people'].every((w) => text.strong.includes(w)) && ['npm test', '7 days'].every((w) => text.code.some(([t, f]) => t === w && f.includes('monospace'))), 'opening: bold is bold and code is monospace', JSON.stringify([text.strong.slice(0, 6), text.code.slice(0, 4)]))
    say(text.all.includes('<b>Bold</b> tags stay as text'), 'opening: HTML in a message stays text')
    const first = await now()
    say(!first.side && first.z > 0.8 && first.z < 0.84, 'opening: Activity starts folded and the zoom is about 81%', JSON.stringify(first))
    await option(page, 0, 0).click()
    await sleep(600)
    say((await page.locator('.ask-undo').count()) === 1, 'opening: an option can be pressed at the opening zoom')
    await page.locator('.ask-undo').click()
    await sleep(3500)
    say((await sent(page)) === 0, 'opening: Undo sends nothing')
    await page.getByRole('button', { name: 'Activity' }).click()
    await page.mouse.move(2, 500)
    await sleep(900)
    say((await now()).side && (await now()).z === 0.65, 'opening: one press opens Activity, at 65%', JSON.stringify(await now()))
    await topAsk(page, 'opening with Activity')
    await again()
    say((await now()).side, 'opening: an opened Activity is remembered')
    await page.getByRole('button', { name: 'Activity' }).click()
    await sleep(500)
    await page.setViewportSize({ width: 1440, height: 900 })
    await sleep(700)
    await again()
    say(!(await now()).side && (await now()).z === 1, 'opening: a closed Activity is remembered, also when there is room')
    await page.setViewportSize({ width: 641, height: 782 })
    await sleep(700)
    await page.mouse.move(630, 400)
    await page.keyboard.down('Control')
    await page.mouse.wheel(0, 60)
    await page.keyboard.up('Control')
    await page.mouse.wheel(40, 90)
    await sleep(700)
    const mine = await now()
    await page.evaluate(() => globalThis.preview.set({ asks: 5, run: 5 }))
    await sleep(2500)
    say(mine.z < first.z && JSON.stringify(await now()) === JSON.stringify(mine), 'opening: new cards leave your own view alone', JSON.stringify([mine, await now()]))
    await again()
    const kept = await now()
    say(['x', 'y', 'z'].every((k) => Math.abs(kept[k] - mine[k]) < 0.01), 'opening: your own zoom and place are kept', JSON.stringify([mine, kept]))
    await close(page)
  },
  async 'a question taller than the window'() {
    for (const [query, height] of [['&story', 420], ['&asks=0&stop&twin', 420], ['&asks=0&stop', 340]]) {
      const page = await open('short', query, { ...NARROW, height, wait: 3500 })
      await topAsk(page, `short ${height} ${query}`)
      await close(page)
    }
  },
  async 'a question that is not read yet'() {
    const early = await open('unread', '&asks=2&run=1&slow=900', { ...NARROW, wait: 350 })
    const cards = () => early.evaluate(() => [...document.querySelectorAll('.b-ask')].map((e) => ({ note: e.querySelector('.b-reading').checkVisibility(), text: e.querySelector('.b-reading').textContent, ask: e.querySelector('.ask').checkVisibility({ visibilityProperty: true }), options: e.querySelectorAll('.ask-option').length, y: Math.round(e.getBoundingClientRect().top), clipped: e.firstChild.offsetHeight > e.offsetHeight + 1 })))
    const empty = await cards()
    say(empty.length === 2 && empty.every((c) => c.note && !c.ask && c.text === 'Reading the question…'), 'unread: the card says it is reading the question', JSON.stringify(empty))
    const second = await early.locator('.b-ask').nth(1).boundingBox()
    await early.mouse.move(second.x + 100, second.y + 100)
    await sleep(3200)
    const filled = await cards()
    say(filled.every((c) => !c.note && c.ask && c.options > 1) && filled[1].y === empty[1].y && !filled[1].clipped, 'unread: the card under the pointer fills in place, whole', JSON.stringify([empty, filled]))
    say((await early.evaluate(measure)).over.length === 0, 'unread: it covers no other card')
    await leave(early)
    await sleep(1300)
    const free = await early.evaluate(measure)
    say(free.over.length === 0 && free.clipped.length === 0 && free.edges === 1, 'unread: the rest gets its room once the pointer leaves', JSON.stringify([free.over, free.clipped]))
    await topAsk(early, 'unread')
    await close(early)
    const context = await browser.newContext({ viewport: { width: NARROW.width, height: NARROW.height }, deviceScaleFactor: NARROW.scale })
    await context.addInitScript(() => {
      const look = () => {
        const asks = [...document.querySelectorAll('.b-ask')]
        if (!asks.length) return requestAnimationFrame(look)
        globalThis.firstLook = asks.map((e) => [e.querySelector('.b-reading').checkVisibility(), e.querySelector('.ask').checkVisibility({ visibilityProperty: true }) && e.querySelectorAll('.ask-option').length, e.firstChild.offsetHeight <= e.offsetHeight + 1])
      }
      requestAnimationFrame(look)
    })
    const known = await open('known', '&asks=2&run=1&slow=900&known', { context })
    const first = await known.evaluate(() => globalThis.firstLook)
    say(first?.length === 2 && first.every(([note, n, whole]) => !note && n > 1 && whole), 'known: questions the worker holds are there in the first picture', JSON.stringify(first))
    await topAsk(known, 'known')
    await close(known)
  },
  async 'no frame ever shows two cards on top of each other'(size = { width: 1049, height: 938 }) {
    for (const slow of [120, 450]) {
      const context = await browser.newContext({ viewport: { width: size.width, height: size.height }, deviceScaleFactor: size.scale ?? 1 })
      await context.addInitScript(() => {
        globalThis.seen = { frames: 0, over: [], apart: 0, moves: 0, last: '' }
        const look = () => {
          const tiles = [...document.querySelectorAll('.b-tile')].map((e) => ({ id: e.dataset.tile, ring: e.querySelector('.b-ask-ring')?.getBoundingClientRect(), b: e.getBoundingClientRect() }))
          if (tiles.length) globalThis.seen.frames++
          tiles.forEach((a, i) => tiles.slice(i + 1).forEach((c) => {
            if (a.b.left < c.b.right - 0.5 && c.b.left < a.b.right - 0.5 && a.b.top < c.b.bottom - 0.5 && c.b.top < a.b.bottom - 0.5) globalThis.seen.over.push(`${a.id}/${c.id}`)
          }))
          for (const t of tiles) if (t.ring && (Math.abs(t.ring.top - t.b.top) > 0.5 || Math.abs(t.ring.bottom - t.b.bottom) > 0.5 || Math.abs(t.ring.left - t.b.left) > 0.5)) globalThis.seen.apart++
          const now = JSON.stringify(tiles.map((t) => [t.id, Math.round(t.b.top), Math.round(t.b.height)]))
          if (now !== globalThis.seen.last) globalThis.seen.moves++
          globalThis.seen.last = now
          requestAnimationFrame(look)
        }
        requestAnimationFrame(look)
      })
      const page = await open(`slow ${slow}`, `&asks=6&run=3&slow=${slow}`, { context, wait: 4200 })
      const first = await page.evaluate(() => ({ ...globalThis.seen, last: '' }))
      say(first.frames > 60 && first.over.length === 0, `slow ${slow}: nothing overlaps while the questions are read`, JSON.stringify([first.frames, first.over.length, first.over.slice(0, 4)]))
      if (slow === 120) say(first.moves <= 4, `slow ${slow}: the board settles in one go`, String(first.moves))
      await page.evaluate(() => globalThis.preview.set({ asks: 3, run: 5 }))
      await sleep(2300)
      await page.evaluate(() => globalThis.preview.set({ asks: 5, run: 2 }))
      await sleep(3800)
      const then = await page.evaluate(() => ({ ...globalThis.seen, last: '' }))
      say(then.over.length === 0, `slow ${slow}: nothing overlaps while cards come and go`, JSON.stringify([then.over.length, [...new Set(then.over)].slice(0, 4)]))
      say(then.apart === 0, `slow ${slow}: the yellow frame stays on its card`, String(then.apart))
      const hues = await page.evaluate(() => [...document.querySelectorAll('.b-frame')].map((e) => e.style.getPropertyValue('--h')))
      say(new Set(hues).size === hues.length, `slow ${slow}: every frame has its own colour`, hues.join())
      await close(page)
    }
  },
  async 'nothing moves under the pointer'(size = { width: 1440 }) {
    const page = await open('no jump', '', size)
    await sleep(1500)
    const places = () => page.evaluate(() => Object.fromEntries([...document.querySelectorAll('.b-tile')].map((e) => [e.dataset.tile, ['left', 'top'].map((k) => Math.round(e.getBoundingClientRect()[k])).join()])))
    const moved = (a, b) => Object.keys(a).filter((id) => b[id] && b[id] !== a[id])
    const agent = page.locator('.b-frame').nth(1)
    for (const [name, spot] of [['an option', option(page, 1, 0)], ['a worktree', agent.locator('.b-title').first()], ['an item', page.locator('.b-item').first()]]) {
      await page.evaluate(() => globalThis.preview.set({ asks: 3, run: 3 }))
      await leave(page)
      await sleep(2600)
      await panTo(page, spot)
      await spot.hover()
      await sleep(900)
      say(await page.evaluate('fleet.frozen'), `no jump: pointer on ${name}: the board holds still`)
      const before = await places()
      await page.evaluate(() => globalThis.preview.set({ asks: 6, run: 8 }))
      await sleep(2200)
      const during = await places()
      const more = await page.evaluate(measure)
      say(moved(before, during).length === 0 && Object.keys(during).length > Object.keys(before).length, `no jump: pointer on ${name}: new cards arrive and no card moves`, JSON.stringify([moved(before, during), Object.keys(before).length, Object.keys(during).length]))
      say(more.over.length === 0 && more.gap >= 14, `no jump: pointer on ${name}: new cards cover nothing`, JSON.stringify(more.over))
      await page.evaluate(() => globalThis.preview.set({ asks: 1, run: 3 }))
      await sleep(2200)
      say(moved(before, await places()).length === 0, `no jump: pointer on ${name}: cards leave and no card moves`)
      if (name === 'an option') say((await page.locator('.b-ask').nth(1).locator('.ask-option').count()) === 0, 'no jump: a question that closed cannot be pressed any more')
      await leave(page)
      await sleep(1200)
      const after = await page.evaluate(measure)
      say(after.over.length === 0 && after.edges === 1 && after.crossed.length === 0 && (await page.evaluate('fleet.frozen')) === false && (await page.locator('.b-ask').count()) === 1, `no jump: after ${name} the board tidies itself once the pointer leaves`, JSON.stringify([after.over, after.edges, after.crossed]))
    }
    await close(page)
  },
  async 'a press can be undone and nothing goes out'() {
    const page = await open('answer')
    await sleep(1500)
    const card = page.locator('.b-ask').nth(0)
    await option(page, 0, 0).click()
    await sleep(500)
    say((await card.locator('.ask-undo').count()) === 1, 'answer: a press starts the countdown')
    const others = [card, page.locator('.b-ask').nth(1), page.locator('.b-frame').first()]
    const at = await Promise.all(others.map(async (c) => JSON.stringify(await c.boundingBox().then(({ x, y }) => [x, y]))))
    await page.mouse.move(2, 500)
    await page.evaluate(() => globalThis.preview.set({ asks: 5 }))
    await sleep(1700)
    say(JSON.stringify(await Promise.all(others.map(async (c) => JSON.stringify(await c.boundingBox().then(({ x, y }) => [x, y]))))) === JSON.stringify(at), 'answer: cards hold still while the countdown runs')
    await card.locator('.ask-undo').click()
    await sleep(3500)
    say((await sent(page)) === 0, 'answer: Undo sends nothing')
    const id = await card.getAttribute('data-tile')
    const mine = page.locator(`[data-tile="${id}"]`)
    await mine.locator('.ask-option').nth(1).click()
    await sleep(4000)
    say((await sent(page)) === 1 && (await mine.locator('.ask-note.good').count()) === 1, 'answer: sent once', String(await sent(page)))
    say((await page.locator('.b-ask-ring').count()) === (await page.locator('.b-ask').count()) - 1, 'answer: the yellow frame stops')
    await page.mouse.move(2, 500)
    await sleep(900)
    const left = await page.evaluate(() => ({ bar: document.querySelector('.b-count b').textContent, list: document.querySelectorAll('.ba-row .m-need').length, asks: document.querySelectorAll('.b-ask').length, h: document.querySelector('.b-ask.done').offsetHeight }))
    say(left.asks === 5 && left.bar === '4' && left.list === 4 && left.h < 50, 'answer: an answered card is one line and no longer counted', JSON.stringify(left))
    await page.evaluate((n) => {
      const { cli } = globalThis.preview
      Object.assign(cli.botItems.items.find((it) => it.number === n), { status: 'in_progress', question: null })
      return globalThis.preview.refresh()
    }, 40)
    await sleep(1500)
    say((await mine.getAttribute('class')).includes('b-item') && (await mine.locator('.b-name').count()) === 1, 'answer: the card turns into a plain item card once the item goes on')
    await close(page)
  },
  async 'a press right after a move does not count'() {
    const page = await open('settle')
    const box = await option(page, 0, 0).boundingBox()
    await page.mouse.move(box.x + 60, box.y + 12)
    await page.mouse.wheel(0, 6)
    await sleep(60)
    await page.mouse.down()
    await page.mouse.up()
    await sleep(300)
    say((await page.locator('.ask-undo').count()) === 0, 'settle: a click within 400 ms of a move is ignored')
    await sleep(400)
    await page.mouse.down()
    await page.mouse.up()
    await sleep(200)
    say((await page.locator('.ask-undo').count()) === 1, 'settle: the next one counts')
    await page.locator('.ask-undo').click({ delay: 20 }).catch(() => {})
    await close(page)
  },
  async 'a tiny option flies closer first'() {
    const page = await open('tiny')
    await page.getByRole('button', { name: 'Activity' }).click()
    await page.evaluate('fleet.zoomTo(0.4)')
    await sleep(600)
    await option(page, 0, 0).click()
    await sleep(1800)
    say((await page.locator('.ask-undo').count()) === 0 && (await page.evaluate('fleet.camera.z')) >= 1, 'tiny: the first press only zooms in')
    await option(page, 0, 0).click()
    await sleep(200)
    say((await page.locator('.ask-undo').count()) === 1, 'tiny: the second press answers')
    await page.locator('.ask-undo').click()
    await close(page)
  },
  async 'background, typing and drag'(size = { width: 1440 }) {
    const page = await open('cards', '&story', size)
    await sleep(1500)
    const story = (n) => page.locator('.b-ask').nth(n).locator('.ask-context').evaluate((e) => ({ all: e.scrollHeight <= e.clientHeight + 1, lines: Math.round(e.clientHeight / parseFloat(getComputedStyle(e).lineHeight)), text: e.textContent, scrolls: getComputedStyle(e).overflowY }))
    const [mid, long] = [await story(0), await story(1)]
    say(mid.all && mid.lines === 12 && mid.text.endsWith('The last line.') && mid.scrolls === 'hidden' && !(await page.locator('.b-ask').nth(0).locator('.ask-more').isVisible()), 'cards: a background of 12 lines is shown whole', JSON.stringify(mid))
    say(!/@"|Users/.test(mid.text) && mid.text.startsWith('Two people looked at the photos.\n'), 'cards: attachment paths are not shown', mid.text.slice(0, 80))
    say(!long.all && long.lines === 24, 'cards: a background of 40 lines stops at 24', JSON.stringify([long.lines, long.all]))
    const second = page.locator('.b-ask').nth(1)
    await panTo(page, second.locator('.ask-more'))
    await sleep(500)
    const top = await second.boundingBox()
    await second.getByRole('button', { name: 'Show more' }).click()
    await sleep(700)
    const open24 = await story(1)
    const wide = await page.evaluate(measure)
    say(open24.all && open24.lines === 40 && (await second.boundingBox()).y === top.y && (await second.boundingBox()).height > top.height + 200, 'cards: Show more opens it in place', JSON.stringify([open24.lines, top]))
    say(wide.over.length === 0 && wide.clipped.length === 0 && wide.gap >= 14, 'cards: the others make room for it', JSON.stringify([wide.over, wide.clipped, wide.gap]))
    await page.getByRole('button', { name: 'Tidy up' }).click()
    await sleep(1300)
    const card = page.locator('.b-ask').nth(0)
    const id = await card.getAttribute('data-tile')
    await card.locator('.ask-other').click()
    await page.keyboard.type('Neither')
    await sleep(300)
    const typed = await card.boundingBox()
    await page.mouse.move(2, 500)
    await sleep(600)
    await page.evaluate(() => globalThis.preview.set({ asks: 6, run: 6 }))
    await sleep(2200)
    const now = page.locator(`[data-tile="${id}"]`)
    say((await now.locator('.ask-input').inputValue()) === 'Neither' && JSON.stringify(await now.boundingBox()) === JSON.stringify(typed), 'cards: typing survives new data and the card stays', JSON.stringify([typed, await now.boundingBox(), await now.locator('.ask-input').inputValue()]))
    await page.keyboard.press('Escape')
    await page.evaluate(() => document.activeElement.blur())
    await page.evaluate(() => globalThis.preview.set({ asks: 3, run: 3 }))
    await sleep(2500)
    const all = () => page.evaluate(() => Object.fromEntries([...fleet.spots].map(([k, v]) => [k, `${v.x},${v.y}`])))
    const before = await all()
    const item = page.locator('.b-item').first()
    const name = await item.getAttribute('data-tile')
    await panTo(page, item)
    const from = await item.boundingBox()
    await page.mouse.move(from.x + 60, from.y + 8)
    await page.mouse.down()
    await page.mouse.move(from.x - 300, from.y + 40, { steps: 6 })
    await page.mouse.up()
    await sleep(700)
    const after = await all()
    say(after[name] !== before[name] && Object.keys(before).every((k) => k === name || before[k] === after[k]), 'cards: a dragged card moves and the others stay', JSON.stringify([before[name], after[name]]))
    const [frame, other] = [page.locator('.b-frame').nth(1), page.locator('.b-frame').nth(2)]
    await panTo(page, frame)
    const [a, b] = [await frame.boundingBox(), await other.boundingBox()]
    await page.mouse.move(a.x + 60, a.y + 5)
    await page.mouse.down()
    await page.mouse.move(b.x + 80, b.y + 60, { steps: 6 })
    await page.mouse.up()
    await sleep(700)
    const dropped = await page.evaluate(measure)
    say(dropped.over.length === 0 && dropped.gap >= 14, 'cards: a card dropped on another stays and the other makes room', JSON.stringify(dropped.over))
    await sleep(600)
    const keep = await page.evaluate(() => Object.keys(sessionStorage))
    say(keep.length > 0 && keep.every((k) => /^ff:board[56]\./.test(k)), 'cards: only the new storage names are used', keep.join())
    const pinned = await all()
    await page.reload()
    await page.waitForSelector('.b-tile')
    await sleep(3200)
    const back = await all()
    const kept = await page.evaluate(() => [...fleet.pins.keys()])
    say(kept.length === 2 && kept.every((k) => back[k] === pinned[k]), 'cards: moved cards are there after a reload', JSON.stringify([kept, name, kept.map((k) => [back[k], pinned[k]])]))
    await page.getByText('Tidy up').click()
    await sleep(1300)
    const tidy = await page.evaluate(measure)
    say((await page.evaluate('fleet.pins.size')) === 0 && tidy.edges === 1 && tidy.over.length === 0 && tidy.crossed.length === 0, 'cards: Tidy up goes back to the default layout')
    await page.getByText('Undo', { exact: true }).click()
    await sleep(500)
    say(JSON.stringify(await all()) === JSON.stringify(back), 'cards: Undo brings the moved cards back')
    await close(page)
  },
  async 'talking to an agent from its card'() {
    const page = await open('talk', '&run=5&asks=2')
    await sleep(1500)
    await page.locator('.ba-row').filter({ hasText: 'Login timeout 1' }).click()
    await sleep(1300)
    const id = await page.evaluate(() => document.querySelector('.b-tile.selected .b-live').dataset.id)
    const card = page.locator(`.b-live[data-id="${id}"]`)
    const input = card.locator('.say-input')
    const small = (await card.boundingBox()).height
    await card.locator('.talk-list').click({ position: { x: 20, y: 60 } })
    await sleep(900)
    const got = await page.evaluate(measure)
    say((await card.boundingBox()).height > small + 150 && got.over.length === 0 && got.gap >= 14, 'talk: a click makes the card bigger and covers nothing', JSON.stringify([small, got.over]))
    await input.click()
    await page.keyboard.type('--now 繼續')
    await page.keyboard.press('Shift+Enter')
    await page.keyboard.type('second line')
    await page.evaluate(() => {
      for (const init of [{ isComposing: true }, { keyCode: 229 }]) document.activeElement.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true, ...init }))
    })
    await sleep(200)
    say((await sent(page)) === 0, 'talk: Enter that picks a word, and Shift+Enter, do not send')
    await sleep(300)
    const at = await spotOf(card)
    await page.evaluate(() => globalThis.preview.set({ run: 8, asks: 4 }))
    await sleep(2200)
    say((await spotOf(card)) === at && (await input.inputValue()) === '--now 繼續\nsecond line' && (await page.evaluate(() => document.activeElement.matches('.say-input'))), 'talk: new data does not move the card or lose the words')
    say((await page.evaluate(measure)).over.length === 0, 'talk: the others go around it')
    await page.evaluate(() => globalThis.preview.set({ run: 8, asks: 4, idle: true }))
    await sleep(2200)
    say((await spotOf(card)) === at && (await input.inputValue()).startsWith('--now'), 'talk: the card stays while you type, even when the agent stops')
    await page.evaluate(() => globalThis.preview.set({ run: 5 }))
    await sleep(2000)
    await page.keyboard.press('Escape')
    await sleep(500)
    await page.evaluate(() => globalThis.preview.set({ run: 0 }))
    await sleep(1500)
    await page.evaluate(() => globalThis.preview.set({ run: 5 }))
    await sleep(1500)
    const mine = page.locator('.b-live').filter({ has: page.locator('.say-send:visible') })
    say((await mine.count()) === 1 && (await mine.locator('.say-input').inputValue()).startsWith('--now'), 'talk: making it small keeps the words')
    await page.evaluate(() => (globalThis.preview.outcome = 'failed'))
    await mine.locator('.say-input').focus()
    await page.keyboard.press('Enter')
    await page.keyboard.press('Enter')
    say(await mine.locator('.say-send').isDisabled(), 'talk: Send is off while sending')
    await sleep(900)
    say((await sent(page)) === 1 && (await mine.locator('.say-input').inputValue()).startsWith('--now') && /Not sent/.test(await mine.locator('.say-note').textContent()), 'talk: a refused message says why and keeps the words', await mine.locator('.say-note').textContent())
    await page.evaluate(() => (globalThis.preview.outcome = 'ok'))
    await mine.getByText('Try again').click()
    await sleep(900)
    const words = await page.evaluate(() => globalThis.preview.recorded.at(-1))
    say((await sent(page)) === 2 && words[4] === '--text=--now 繼續\nsecond line', 'talk: Try again sends it as typed', JSON.stringify(words))
    say((await page.locator('.b-live.open .say-input').inputValue()) === '' && /^Sent/.test(await page.locator('.b-live.open .say-note').textContent()), 'talk: the box empties once it is sent')
    await close(page)
  },
  async 'busy chats and closed questions'() {
    const page = await open('busy', '&run=2&asks=4&busy')
    const cards = page.locator('.b-ask')
    await sleep(1500)
    await option(page, 0, 0).click()
    await sleep(3900)
    const line = cards.nth(0).locator('.ask-status')
    say((await line.textContent()) === 'Sent. It reads this when its current turn ends.', 'busy: the answer says it is queued', await line.textContent())
    const cut = await line.evaluate((e) => [...e.querySelectorAll('*'), e].some((x) => x.scrollWidth > x.clientWidth + 1 && getComputedStyle(x).overflow !== 'visible'))
    say(!cut, 'busy: the whole sentence is readable')
    const input = page.locator('.b-live .say-input').first()
    await input.fill('Go on')
    await input.press('Enter')
    await sleep(700)
    say((await page.locator('.say-note').first().textContent()) === 'Sent. It reads this when its current turn ends.', 'busy: a typed message says the same')
    const before = await sent(page)
    await panTo(page, cards.nth(3))
    await sleep(500)
    await option(page, 3, 0).click()
    await sleep(400)
    await page.evaluate(() => globalThis.preview.set({ asks: 0, run: 2 }))
    await sleep(4200)
    const left = await page.evaluate(() => [...document.querySelectorAll('.b-ask')].map((e) => [e.querySelectorAll('.ask-option').length, e.querySelector('.ask-status').textContent]))
    say((await sent(page)) === before && left.every(([n, words]) => n === 0 && /^(Already closed|Sent\.)/.test(words)), 'closed: a question that closes during the countdown is not answered, and nothing can be pressed', JSON.stringify(left))
    await close(page)
  },
  async 'first load'() {
    for (const load of [900, 3000]) {
      const page = await browser.newPage({ viewport: { width: 1049, height: 938 } })
      await page.goto(`http://127.0.0.1:${port}/dev/frame.html?surface=editor&scenario=board&debug=1&load=${load}`)
      await page.waitForSelector('.b-tile', { state: 'attached' })
      const look = () => page.evaluate(() => ({ counts: [...document.querySelectorAll('.b-count b')].map((e) => e.textContent).join(), shown: getComputedStyle(document.querySelector('.b-tile')).visibility }))
      const early = await look()
      say(early.counts === '–,–,–' && early.shown === 'hidden', `load ${load}: dashes and no layout before the first full read`, JSON.stringify(early))
      await sleep(load === 900 ? 1700 : 1900)
      const mid = await look()
      say(mid.shown === 'visible' && (load === 900 ? /^[0-9,]+$/.test(mid.counts) : mid.counts === '–,–,–'), `load ${load}: ${load === 900 ? 'the numbers come with the layout' : 'after 1.75 s it shows what it has, still without numbers'}`, JSON.stringify(mid))
      await page.waitForFunction(() => document.querySelector('.b-count b').textContent !== '–', null, { timeout: 8000 })
      say((await look()).counts === '3,3,2', `load ${load}: the numbers are right at the end`, (await look()).counts)
      await close(page)
    }
  },
  async 'long histories and unreadable questions'() {
    const far = await open('far', '&run=1&asks=3&old=60')
    say((await far.locator('.b-ask .ask-option:not(.ask-other)').count()) >= 6 && (await far.locator('.b-count b').first().textContent()) === '3', 'history: questions after the first 50 events show their options')
    await close(far)
    const lost = await open('lost', '&run=1&asks=3&old=60&lost')
    const cards = await lost.locator('.b-ask').allTextContents()
    say(cards.length === 3 && cards.every((t) => /Could not read this question/.test(t) && /Open in Orca/.test(t) && !/Already closed/.test(t)), 'history: an unreadable question says so and leads to Orca', cards[0])
    say((await lost.locator('.b-count b').first().textContent()) === '3' && (await lost.locator('.b-ask-ring').count()) === 3, 'history: an unreadable question still counts as waiting')
    await lost.locator('.b-ask').first().getByRole('button', { name: 'Open in Orca', exact: true }).click()
    say((await lost.evaluate(() => globalThis.preview.opened.length)) === 1, 'history: its button opens Orca')
    await close(lost)
  },
  async 'agent mail'() {
    const page = await open('mail', '&run=2&asks=1')
    const mail = page.locator('.b-live').first().locator('.t-mail').last()
    const words = await mail.locator('.t-mail-head').textContent()
    say(words === 'From Helper bot: Check the phone width too' && !(await mail.locator('.t-text').isVisible()), 'mail: one grey line with sender and subject', words)
    await mail.locator('.t-mail-head').click()
    say(await mail.locator('.t-text').isVisible(), 'mail: a click opens it')
    say(!/Agent mail\.|\[Reply:|orca_session_id/i.test(await page.locator('.b-world').textContent()), 'mail: the fixed notes and the address are not shown')
    await close(page)
  },
  async 'lines and flow'() {
    const page = await open('lines', '&run=4&asks=2', { width: 1440, height: 900, wait: 3000 })
    const got = await page.evaluate(() => ({
      ties: fleet.model.ties.length,
      ends: document.querySelectorAll('.b-ports circle').length,
      live: fleet.model.ties.filter((t) => t.live).length,
      green: document.querySelectorAll('.b-tie.live').length,
      moving: document.querySelectorAll('.b-world > .flow.p0 path').length,
      trunks: [...document.querySelectorAll('.b-tie')].filter((p) => p.getAttribute('d').startsWith(`M ${fleet.spots.get(fleet.model.tiles[0].id).w} `)).length,
      reach: fleet.model.ties.filter((t) => t.live).every((t) => {
        const seen = new Set()
        const busy = (id) => !seen.has(id) && seen.add(id) && (fleet.model.tiles.find((x) => x.id === id).cards?.some((c) => c.node.state === 'running') || fleet.model.ties.some((l) => l.a === id && busy(l.b)))
        return busy(t.b)
      }),
      running: document.getAnimations().filter((a) => a.animationName === 'ff-phase').length
    }))
    say(got.ties > 6 && got.ends > got.ties && got.trunks === 1, 'lines: every line shows without hovering, on one trunk', JSON.stringify(got))
    say(got.live > 0 && got.live < got.ties && got.reach && got.moving === got.green && got.running === 3, 'lines: only lines to running work flow', JSON.stringify(got))
    const run = await page.evaluate(async () => {
      const layers = [...document.querySelectorAll('.b-world > .flow')]
      const seen = []
      for (const end = performance.now() + 2800; performance.now() < end; await new Promise(requestAnimationFrame)) {
        const on = layers.flatMap((l, i) => (Number(getComputedStyle(l).opacity) > 0.5 ? [i] : []))
        if (on.length === 1 && on[0] !== seen.at(-1)) seen.push(on[0])
      }
      const shift = layers.map((l) => -parseFloat(getComputedStyle(l.firstChild).strokeDashoffset))
      const paths = [...layers[0].children]
      return { seen, shift, starts: paths.length > 0 && paths.every((p) => p.getPointAtLength(p.getTotalLength()).x > p.getPointAtLength(0).x) }
    })
    say(run.seen.length > 5 && run.seen.every((v, i) => !i || v === (run.seen[i - 1] + 1) % 3) && run.shift[0] < run.shift[1] && run.shift[1] < run.shift[2] && run.starts, 'lines: the flow goes from the sender to the worker', JSON.stringify(run))
    await page.emulateMedia({ reducedMotion: 'reduce' })
    await sleep(200)
    say((await page.evaluate(() => document.getAnimations().length)) === 0, 'lines: nothing flows under reduced motion')
    await page.emulateMedia({ reducedMotion: 'no-preference' })
    await page.evaluate(() => globalThis.preview.set({ idle: true }))
    await sleep(1500)
    const idle = await page.evaluate(() => [document.querySelectorAll('.b-tie').length, document.querySelectorAll('.b-tie.live').length, document.getAnimations().filter((a) => a.animationName === 'ff-phase' && a.effect.target.closest('.b-world')).length])
    say(idle[0] > 0 && idle[1] === 0 && idle[2] === 0, 'lines: they stay and hold still when nothing runs', idle.join())
    await close(page)
  },
  async 'the numbers in the toolbar'(size = {}) {
    const page = await open('numbers', '&run=4&asks=3', size)
    for (const [n, zone] of ['need', 'run', 'wait'].entries()) {
      await page.locator('.b-count').nth(n).click()
      await sleep(1300)
      const at = await page.evaluate((zone) => {
        const first = fleet.model.tiles.filter((t) => t.zone === zone).map((t) => [t.id, fleet.spots.get(t.id).y]).sort((a, b) => a[1] - b[1])[0][0]
        const { left, top } = document.querySelector(`[data-tile="${first}"]`).getBoundingClientRect()
        return [Math.round(left), Math.round(top)]
      }, zone)
      say(at.join() === `${size.width ? 16 : 228},62`, `numbers: ${zone} goes to the first of that kind`, at.join())
    }
    await close(page)
  },
  async 'Activity'() {
    const page = await open('activity')
    for (const n of [0, 4, 6]) {
      const row = page.locator('.ba-row').nth(n)
      const title = await row.locator('span').textContent()
      await row.click()
      await sleep(1300)
      const inside = await page.evaluate(() => {
        const e = document.querySelector('.b-flash')?.parentElement ?? document.querySelector('.b-tile.selected')
        const b = e?.getBoundingClientRect()
        return Boolean(b && b.left >= 227 && b.right <= innerWidth && b.top >= 40 && b.top < innerHeight - 60)
      })
      say(inside, `activity: "${title}" is brought into view`)
    }
    await page.keyboard.press('Escape')
    await sleep(1200)
    say((await page.evaluate('fleet.camera')).z === 1, 'activity: Esc goes back')
    await page.getByRole('button', { name: 'Activity' }).click()
    await sleep(600)
    say((await page.evaluate('fleet.camera.x')) === 16, 'activity: closing it gives the board its width')
    await close(page)
  },
  async 'See all'() {
    const page = await open('see all', '&run=2&asks=2')
    say((await page.evaluate(fitNow)).z === 1, 'see all: the board opens at 100%')
    const small = await seeAll(page, 'see all')
    say(small.z < 1 && small.whole, 'see all: a long board gets smaller', JSON.stringify(small))
    await page.evaluate(() => globalThis.preview.set({ run: 1, asks: 0 }))
    await sleep(900)
    await page.mouse.move(2, 500)
    await sleep(1200)
    const after = await page.evaluate(fitNow)
    say(after.whole && after.z > small.z, 'see all: it keeps fitting when the board gets shorter', JSON.stringify(after))
    await page.keyboard.press('1')
    await sleep(1200)
    say((await page.evaluate('fleet.camera.z')) === 1, 'see all: 1 goes back to 100%', await page.evaluate('JSON.stringify([fleet.camera, document.activeElement.className])'))
    await page.evaluate(() => {
      const before = globalThis.fleet.spots.size
      globalThis.preview.set({ run: 2, asks: 2 })
      const press = setInterval(() => {
        if (globalThis.fleet.spots.size !== before) clearInterval(press)
        else document.dispatchEvent(new KeyboardEvent('keydown', { key: '0', bubbles: true }))
      }, 100)
    })
    await page.waitForFunction(() => globalThis.fleet.model.counts.need === 2)
    await sleep(700)
    const again = await page.evaluate(fitNow)
    say(again.whole && again.z < 1, 'see all: 0 does the same, also when cards arrive on the way', JSON.stringify(again))
    await page.locator('.ba-row').first().click()
    await sleep(1300)
    say((await page.evaluate('fleet.camera.z')) >= 1, 'see all: a row still brings its card closer')
    await page.keyboard.press('Escape')
    await sleep(1300)
    const back = await page.evaluate(fitNow)
    say(back.whole && back.z === again.z, 'see all: Esc goes back to the whole board', JSON.stringify(back))
    await close(page)
  },
  async 'a hidden tab'() {
    const context = await browser.newContext({ viewport: { width: 1049, height: 938 } })
    await context.addInitScript(() => {
      const style = document.createElement('style')
      style.id = 'away'
      style.textContent = 'body { display: none }'
      document.addEventListener('DOMContentLoaded', () => document.head.append(style))
    })
    const page = await context.newPage()
    page.on('pageerror', (e) => say(false, 'hidden: page error', e.stack))
    await page.goto(`http://127.0.0.1:${port}/dev/frame.html?surface=editor&data=${data}&scenario=board&theme=light&debug=1`)
    await sleep(2500)
    await page.evaluate(() => document.getElementById('away').remove())
    await sleep(2500)
    await page.evaluate(linesNow)
    judge('hidden at first', await page.evaluate(measure))
    await close(page)
  }
}

const cases = (data === 'live' ? [['', 1049, 'light'], ['', 1440, 'dark'], ['', 783, 'light'], ['', NARROW, 'light']] : [
  ...[783, 1049, 1440].flatMap((w, i) => [[`&run=${[0, 1, 3][i]}&asks=${[3, 0, 1][i]}`, w, 'light'], [`&run=8&asks=6`, w, i % 2 ? 'light' : 'dark'], ['', w, 'dark'], ['&run=0&asks=0', w, i % 2 ? 'dark' : 'light']]),
  ['&run=1&asks=1', 783, 'dark'], ['&twin&stop', 1049, 'light'], ['&run=4&bare', 1440, 'light'], ['&two', 1049, 'dark'], ['&long', 783, 'light'], ['&long', 1049, 'dark'], ['&long&run=8&asks=6&twin', 1440, 'light'],
  ...['', '&run=8&asks=6', '&run=0&asks=0', '&twin&stop', '&story', '&long&run=8&asks=6&twin'].map((q, i) => [q, NARROW, i % 2 ? 'dark' : 'light'])
]).map(([query, size, theme]) => [query, typeof size === 'number' ? { width: size } : size, theme])
const atNarrow = ['no frame ever shows two cards on top of each other', 'nothing moves under the pointer', 'background, typing and drag', 'the numbers in the toolbar']
const widthOf = { 'the opening view': 641, 'a question taller than the window': 641, 'a question that is not read yet': 641, 'nothing moves under the pointer': 1440, 'background, typing and drag': 1440, 'lines and flow': 1440 }
const all = [
  ...cases.map(([query, size, theme]) => ({ name: `${size.width} ${theme} ${query}`, width: size.width, run: () => look(query, size, theme) })),
  ...(data === 'live' ? [] : [...Object.keys(flows).map((name) => ({ name, width: widthOf[name] ?? 1049, run: () => flows[name]() })), ...atNarrow.map((name) => ({ name: `641 ${name}`, width: 641, run: () => flows[name](NARROW) }))])
]
if (all.some((job) => !WIDTHS.includes(job.width))) throw new Error('every check needs one of the widths')
const jobs = all.filter((job, i) => (!only || only.split(',').includes(String(i))) && (!widths.length || widths.includes(job.width)))
const count = jobs.length
await Promise.all(Array.from({ length: data === 'live' ? 3 : 5 }, async () => {
  for (let job = jobs.shift(); job; job = jobs.shift()) {
    const start = Date.now()
    await job.run().catch((error) => say(false, `check stopped: ${job.name}`, error.stack))
    if (process.env.LOUD) console.log(`time ${((Date.now() - start) / 1000).toFixed(1)}s ${job.width} ${job.name}`)
  }
}))
await browser.close()
console.log(`${passed} ok, ${failed} failed (${count} of ${all.length} checks${widths.length ? `, width ${widths.join(', ')}` : ''})`)
process.exitCode = failed ? 1 : 0
