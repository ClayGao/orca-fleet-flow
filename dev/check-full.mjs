import { spawn } from 'node:child_process'
import { join } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

const args = process.argv.slice(2)
const [port = '4178', live = String(Number(port) + 60)] = args.filter((a) => !a.startsWith('--'))
const only = args.find((a) => a.startsWith('--only='))?.slice(7) ?? ''
const shots = process.env.SHOTS ?? ''
if (!process.env.PLAYWRIGHT_CORE) throw new Error('set PLAYWRIGHT_CORE to a playwright-core directory')
const { chromium } = await import(pathToFileURL(join(process.env.PLAYWRIGHT_CORE, 'index.mjs')).href)
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))
let failed = 0
let passed = 0
const say = (ok, label, more = '') => {
  if (ok) passed++
  else failed++
  if (!ok || process.env.LOUD) console.log(`${ok ? 'ok  ' : 'FAIL'} ${label} ${ok ? '' : typeof more === 'string' ? more : JSON.stringify(more)}`)
}
const worker = spawn(process.execPath, [fileURLToPath(new URL('serve.mjs', import.meta.url)), live, '--sample'], { stdio: 'ignore' })
process.on('exit', () => worker.kill())
const browser = await chromium.launch({ headless: true })

function count() {
  const now = { intervals: 0, listeners: 0, observers: 0 }
  globalThis.left = now
  const timers = new Set()
  const { setInterval: set, clearInterval: clear, ResizeObserver: Watch } = globalThis
  globalThis.setInterval = (...rest) => {
    const id = set(...rest)
    timers.add(id)
    now.intervals = timers.size
    return id
  }
  globalThis.clearInterval = (id) => {
    timers.delete(id)
    now.intervals = timers.size
    clear(id)
  }
  const add = EventTarget.prototype.addEventListener
  const drop = EventTarget.prototype.removeEventListener
  EventTarget.prototype.addEventListener = function (type, fn, options) {
    if (this === window || this === document || this === document.documentElement) {
      now.listeners++
      const { signal } = typeof options === 'object' && options ? options : {}
      if (signal) add.call(signal, 'abort', () => now.listeners--)
    }
    return add.call(this, type, fn, options)
  }
  EventTarget.prototype.removeEventListener = function (type, fn, options) {
    if (this === window || this === document || this === document.documentElement) now.listeners--
    return drop.call(this, type, fn, options)
  }
  const watching = new Set()
  globalThis.ResizeObserver = class extends Watch {
    observe(target, options) {
      watching.add(this)
      now.observers = watching.size
      super.observe(target, options)
    }
    disconnect() {
      watching.delete(this)
      now.observers = watching.size
      super.disconnect()
    }
  }
}

async function open(name, { width = 394, height = 877, theme = 'light', query = '', scenario = 'board', at = port, data = 'sample', surface = '', context: given, watch = false } = {}) {
  const context = given ?? (await browser.newContext({ viewport: { width, height }, deviceScaleFactor: 1 }))
  const page = await context.newPage()
  if (given) await page.setViewportSize({ width, height })
  const errors = []
  page.on('pageerror', (e) => errors.push(String(e)))
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text()))
  if (watch) await page.addInitScript(count)
  await page.addInitScript(() => addEventListener('error', (e) => /ResizeObserver/.test(e.message) && (globalThis.loops = (globalThis.loops ?? 0) + 1)))
  await page.goto(`http://127.0.0.1:${at}/dev/frame.html?scenario=${scenario}&data=${data}&debug=1&theme=${theme}${surface && `&surface=${surface}`}${query}`)
  await page.waitForSelector(surface ? '.b-tile' : '.s-list, .b-tile, #screen:not([hidden])', { state: 'attached', timeout: 15000 })
  await sleep(600)
  return Object.assign(page, { errors, done: async () => {
    say(errors.length === 0, `${name}: no errors`, errors)
    const loops = await page.evaluate(() => globalThis.loops ?? 0)
    say(loops === 0, `${name}: no ResizeObserver loop line`, loops)
    await page.close()
    if (!given) await context.close()
  } })
}

const isFull = (page) => page.evaluate(() => document.documentElement.hasAttribute('data-full') && document.querySelectorAll('.b-stage').length === 1 && !document.querySelector('.s-list'))
const isList = (page) => page.evaluate(() => !document.documentElement.hasAttribute('data-full') && document.querySelectorAll('.s-list').length === 1 && !document.querySelector('.b-stage'))
async function turn(page, wait = 900) {
  await page.locator('.b-full').click()
  await sleep(wait)
}

const clashes = () => {
  const seen = (e) => e && e.checkVisibility() && e.getBoundingClientRect().height > 0
  const box = (e) => e.getBoundingClientRect()
  const parts = ['#top', '.b-tools', '.b-zoom', '.b-activity', '#detail', '#banner', '#summary', '.live', '.b-full'].map((name) => [name, document.querySelector(name)]).filter(([, e]) => seen(e))
  const over = (a, b) => a.left < b.right - 0.5 && a.right > b.left + 0.5 && a.top < b.bottom - 0.5 && a.bottom > b.top + 0.5
  const bad = []
  parts.forEach(([a, ea], i) => {
    const r = box(ea)
    if (r.left < 0 || r.top < 0 || r.right > innerWidth || r.bottom > innerHeight) bad.push(`${a} leaves the page`)
    for (const [b, eb] of parts.slice(i + 1)) {
      const inside = a === '#top' && ea.contains(eb) && !(b === '.b-tools' && getComputedStyle(eb).position === 'absolute')
      if (inside ? box(eb).right > r.right || box(eb).left < r.left : over(r, box(eb)) && !(a === '#detail' && b === '#banner')) bad.push(`${a} ${b}`)
    }
  })
  for (const b of document.querySelectorAll('#top button, .b-zoom button')) {
    if (!seen(b)) continue
    const [r, home] = [box(b), box(b.closest('.b-tools, .b-zoom, #top'))]
    if (r.height > 30 || b.scrollWidth > b.clientWidth + 1 || r.right > home.right + 0.5 || r.bottom > home.bottom + 0.5) bad.push(`button ${b.textContent || b.title}`)
  }
  return bad
}
const topBar = () => {
  const box = (e) => e.getBoundingClientRect()
  const [bar, room, live] = ['#top', '#summary', '.live'].map((s) => box(document.querySelector(s)))
  const full = document.querySelector('.b-full')
  const right = document.querySelector('.b-right')
  const counts = [...document.querySelectorAll('.b-count')]
  const bad = []
  const worded = (b) => b.querySelector('.b-word')?.checkVisibility() ?? true
  counts.forEach((b, i) => {
    const r = box(b)
    if (r.right > room.right + 0.5 || r.left < room.left - 0.5 || b.scrollWidth > b.clientWidth + 1) bad.push(`number ${i} is cut`)
    if (r.height > 30) bad.push(`number ${i} wraps`)
    if (i && r.left < box(counts[i - 1]).right - 0.5) bad.push(`number ${i} covers the one before`)
    const full = `${b.querySelector('b').textContent} ${['need you', 'running', 'waiting'][i]}`
    if (b.getAttribute('aria-label') !== full || !b.title.startsWith(full)) bad.push(`number ${i} has no full words: ${b.title}`)
    if ((b.querySelector('.ba-mark')?.checkVisibility() ?? false) === worded(b)) bad.push(`number ${i} shows neither or both of dot and word`)
  })
  if (new Set(counts.map(worded)).size !== 1) bad.push('the three numbers look different')
  if (bar.right > innerWidth || bar.left < 0) bad.push('the bar leaves the page')
  if (bar.height > 37) bad.push('the bar is taller')
  if (live.width < 7 || live.right > innerWidth || (!right && live.left < room.right - 0.5)) bad.push('Live is pushed out')
  if (full && (box(full).width < 27 || box(full).right > bar.right || box(full).left < live.right - 0.5)) bad.push('the full view button is pushed out')
  if (right) {
    const r = box(right)
    if (r.right > innerWidth || r.left < 0 || (r.left < bar.right && r.top < bar.bottom)) bad.push('the two bars overlap')
  }
  return { bad, words: worded(counts[0]), numbers: counts.map((b) => b.querySelector('b').textContent).join() }
}

const firstAsk = () => {
  const box = (e) => e.getBoundingClientRect()
  const ask = [...document.querySelectorAll('.b-tile.b-ask')].map((e) => [e, box(e)]).sort((a, b) => a[1].top - b[1].top || a[1].left - b[1].left)[0]
  if (!ask) return { missing: true }
  const [e, r] = ask
  const points = [[0.05, 0.05], [0.5, 0.05], [0.95, 0.05], [0.05, 0.5], [0.5, 0.5], [0.95, 0.5], [0.05, 0.95], [0.5, 0.95], [0.95, 0.95]]
  const hidden = points.filter(([x, y]) => !e.contains(document.elementFromPoint(r.left + r.width * x, r.top + r.height * y)))
  return { hidden, left: r.left, top: r.top, right: r.right, bottom: r.bottom }
}

async function look(width, theme) {
  const wide = width >= 980
  const name = `${width} ${theme}`
  const page = await open(name, { width, theme })
  say(await isList(page), `${name}: the sidebar opens as the list`)
  const button = page.locator('.b-full')
  const where = await button.boundingBox()
  say((await button.getAttribute('title')) === 'Full view', `${name}: the button says Full view`)
  say((await page.evaluate(clashes)).length === 0, `${name}: nothing overlaps in the list's bar`, await page.evaluate(clashes))
  const before = await page.evaluate(() => preview.asked['fleet.talks'] ?? 0)
  say(before === 0, `${name}: the list reads no conversation`, String(before))
  await turn(page, 1600)
  say(await isFull(page), `${name}: the sidebar shows the board`)
  say((await button.getAttribute('title')) === 'Back to the list' && (await button.getAttribute('aria-pressed')) === 'true', `${name}: the button says Back to the list`)
  say(JSON.stringify(await button.boundingBox()) === JSON.stringify(where), `${name}: the button stays where it was`)
  const got = await page.evaluate(() => ({ z: fleet.camera.z, side: document.querySelector('.b-activity').hidden, talks: preview.asked['fleet.talks'] ?? 0, lines: document.querySelectorAll('.b-tie').length, cards: document.querySelectorAll('.b-live .talk').length, say: document.querySelectorAll('.b-live .say-input').length, pins: document.querySelectorAll('.b-keep').length }))
  say(got.z === 1 && got.side === !wide, `${name}: full size, with Activity ${wide ? 'open beside the cards' : 'folded'}`, got)
  say(got.talks > 0 && got.lines > 0 && got.cards > 0 && got.say > 0 && got.pins > 0, `${name}: lines, conversations, text boxes and pins are there`, got)
  say((await page.evaluate(clashes)).length === 0, `${name}: the bars do not overlap`, await page.evaluate(clashes))
  const ask = await page.evaluate(firstAsk)
  say(!ask.missing && ask.hidden.length === 0 && ask.left >= 0 && ask.top >= 0 && ask.right <= width, `${name}: the first question is not covered`, ask)
  if (shots) await page.screenshot({ path: join(shots, `full-${width}-${theme}.png`) })

  if (!wide) await page.locator('.b-toggle').click()
  await sleep(300)
  say((await page.locator('.b-activity').isVisible()) && (await page.evaluate(clashes)).length === 0, `${name}: the Activity list opens clear of the bars`, await page.evaluate(clashes))
  await page.locator('.ba-row').filter({ hasText: 'Login timeout' }).first().click()
  await sleep(1300)
  say((await page.locator('.b-activity').isHidden()) === !wide && (await page.locator('.b-back').isVisible()), `${name}: picking a row goes to the card${wide ? '' : ' and closes it'}`)
  say((await page.evaluate(clashes)).length === 0, `${name}: with Back showing the bars do not overlap`, await page.evaluate(clashes))
  await page.locator('.b-back').click()
  await sleep(1300)
  if (!wide) await page.locator('.b-toggle').click()
  await page.mouse.click(width - 6, 440)
  await sleep(300)
  say((await page.locator('.b-activity').isHidden()) === !wide, `${name}: a press beside the Activity list ${wide ? 'leaves it open' : 'closes it'}`)

  await page.locator('.b-all', { hasText: 'Collapse all' }).click()
  await sleep(600)
  const shut = await page.evaluate(() => [...document.querySelectorAll('.b-live')].every((e) => e.classList.contains('folded')))
  say(shut && (await page.locator('#detail').isVisible()) && (await page.evaluate(clashes)).length === 0, `${name}: Collapse all works, and its message covers no bar`, await page.evaluate(clashes))
  const id = await page.evaluate(() => {
    const first = document.querySelector('.b-live')
    fleet.focusNode(first.dataset.id)
    return first.dataset.id
  })
  await sleep(1300)
  const card = page.locator(`.b-live[data-id="${id}"]`)
  await card.hover()
  await card.locator('.b-keep').click()
  await sleep(500)
  say(await card.evaluate((e) => e.classList.contains('kept') && e.querySelector('.talk').checkVisibility()), `${name}: a pin opens and keeps the card`)
  const head = await card.locator('header').boundingBox()
  await page.mouse.click(head.x + head.width * 0.55, head.y + head.height / 2, { button: 'right' })
  await sleep(200)
  const menu = await page.evaluate(() => {
    const r = document.querySelector('.b-menu').getBoundingClientRect()
    const mid = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2)
    return { fits: r.width > 0 && r.left >= 0 && r.top >= 0 && r.right <= innerWidth && r.bottom <= innerHeight, top: Boolean(mid?.closest('.b-menu')), rows: [...document.querySelectorAll('.b-mi')].map((e) => e.textContent) }
  })
  say(menu.fits && menu.top && menu.rows.includes('Keep open') && menu.rows.includes('Expand all'), `${name}: right-click shows the card's menu, inside the sidebar`, menu)
  await page.keyboard.press('Escape')
  const opens = await page.evaluate(() => preview.opens.length)
  await card.locator('.b-title').click()
  await sleep(300)
  const sent = await page.evaluate((n) => preview.opens.slice(n), opens)
  say(sent.length === 1 && sent[0].direct === true, `${name}: a title opens the card in Orca and does not ask the board tab`, sent)

  await page.reload()
  await page.waitForSelector('.b-tile', { timeout: 15000 })
  await sleep(1200)
  say((await isFull(page)) && (await page.evaluate(() => document.querySelectorAll('.b-live.kept').length)) === 1, `${name}: after a reload it is still the board, with its folds and pins`)
  await turn(page)
  say(await isList(page), `${name}: pressing again goes back to the list`)
  await page.reload()
  await page.waitForSelector('.s-list')
  await sleep(500)
  say(await isList(page), `${name}: and that is remembered too`)
  await page.done()
}

const flows = {
  'back and forth leaves nothing': async (name) => {
    const page = await open(name, { watch: true })
    await sleep(1800)
    const left = () => page.evaluate(() => ({ ...globalThis.left, ears: preview.ears() }))
    const list = [await left()]
    const full = []
    for (let i = 0; i < 5; i++) {
      await turn(page, 1500)
      full.push(await left())
      await turn(page, 1500)
      list.push(await left())
    }
    say(list.every((v) => JSON.stringify(v) === JSON.stringify(list[0])), `${name}: the list has as many timers, listeners and observers after 5 rounds`, list)
    say(full.every((v) => JSON.stringify(v) === JSON.stringify(full[0])) && full[0].listeners > 3, `${name}: so does the full view`, full)
    const talks = () => page.evaluate(() => preview.asked['fleet.talks'])
    const read = await talks()
    await sleep(5600)
    say((await talks()) === read, `${name}: back in the list no conversation is read`, `${read} ${await talks()}`)
    for (const key of ['0', '1', 'Escape', 'Meta+z', 'Shift+F10']) await page.keyboard.press(key)
    await page.mouse.click(200, 400, { button: 'right' })
    await page.setViewportSize({ width: 560, height: 700 })
    await sleep(400)
    say((await isList(page)) && (await page.locator('.b-menu').count()) === 0, `${name}: board keys do nothing in the list`)
    await page.evaluate(() => {
      const button = document.querySelector('.b-full')
      for (let i = 0; i < 9; i++) button.click()
    })
    await sleep(1200)
    say(await isFull(page), `${name}: nine quick presses end in the full view`)
    say(JSON.stringify(await left()) === JSON.stringify(full[0]), `${name}: and leave nothing either`, [await left(), full[0]])
    await page.done()
  },
  'countdown': async (name) => {
    for (const from of ['list', 'full']) {
      const page = await open(name, {})
      await sleep(1500)
      if (from === 'full') await turn(page, 1500)
      const option = page.locator('.b-ask .ask-option', { hasText: 'The harbour' })
      const sends = () => page.evaluate(() => preview.recorded.length)
      await option.click()
      await sleep(700)
      say(await page.locator('.ask-undo').isVisible(), `${name} from ${from}: the countdown runs`)
      await turn(page, 1200)
      const card = page.locator('.b-ask', { hasText: 'Which photo goes first' })
      say(/Not sent/.test(await card.innerText()) && !/You answered|Sending/.test(await card.innerText()), `${name} from ${from}: the other view says it was not sent`, await card.innerText())
      await sleep(3200)
      say((await sends()) === 0, `${name} from ${from}: nothing is sent`, String(await sends()))
      await option.click()
      await sleep(3150)
      await turn(page, 200)
      await sleep(3600)
      say((await sends()) === 1, `${name} from ${from}: turning while it is being sent sends it once`, String(await sends()))
      say(/You answered: The harbour/.test(await card.innerText().catch(() => '')) , `${name} from ${from}: and the other view says so`, await card.innerText().catch(() => 'no card'))
      await turn(page, 4000)
      say((await sends()) === 1, `${name} from ${from}: turning back sends nothing more`, String(await sends()))
      await page.done()
    }
  },
  'half an answer': async (name) => {
    const page = await open(name, {})
    await sleep(1500)
    const photo = page.locator('.b-ask', { hasText: 'Which photo goes first' })
    const codes = page.locator('.b-ask', { hasText: 'Which old coupon codes' })
    await photo.locator('.ask-other').click()
    await photo.locator('.ask-input').fill('The old pier')
    await codes.locator('.ask-option', { hasText: 'VIP20' }).click()
    for (const into of ['full view', 'list', 'full view']) {
      await turn(page, 1500)
      const text = await photo.locator('.ask-input').inputValue({ timeout: 2000 }).catch(() => null)
      const on = await codes.locator('.ask-option.on').allInnerTexts()
      say(text === 'The old pier' && on.length === 1 && /VIP20/.test(on[0]), `${name}: typed text and picks are still there in the ${into}`, [text, on])
    }
    say((await page.evaluate(() => preview.recorded.length)) === 0, `${name}: nothing was sent`)
    await photo.locator('.ask-input').press('Enter')
    await sleep(3600)
    const sent = await page.evaluate(() => preview.recorded)
    say(sent.length === 1 && sent[0].some((a) => a.startsWith('--text=The old pier')), `${name}: Enter then sends that text once`, sent)
    await page.done()
  },
  'half a message': async (name) => {
    for (const outcome of ['ok', 'unsure']) {
      const page = await open(name, { query: `&send=${outcome}` })
      await turn(page, 1800)
      const id = await page.evaluate(() => {
        const card = [...document.querySelectorAll('.b-live')].find((e) => e.querySelector('.say-input')?.checkVisibility())
        fleet.focusNode(card.dataset.id)
        return card.dataset.id
      })
      await sleep(1300)
      const card = page.locator(`.b-live[data-id="${id}"]`)
      const box = card.locator('.say-input')
      await box.click()
      await box.fill('Please add one more test')
      await turn(page)
      await turn(page, 1500)
      say((await box.inputValue()) === 'Please add one more test', `${name} ${outcome}: a message being typed is still there after the list`, await box.inputValue())
      await page.evaluate((card) => fleet.focusNode(card), id)
      await sleep(1300)
      await box.press('Enter')
      await sleep(60)
      await page.evaluate(() => {
        document.querySelector('.b-full').click()
        document.querySelector('.b-full').click()
      })
      await sleep(150)
      const during = [await box.inputValue().catch(() => null), await card.locator('.say-note').innerText().catch(() => null)]
      await sleep(1800)
      const after = [await box.inputValue(), await card.locator('.say-note').innerText()]
      const sent = await page.evaluate(() => preview.recorded)
      say(sent.length === 1, `${name} ${outcome}: turning while it is sent sends it once`, [sent, during])
      if (outcome === 'ok') say(after[0] === '' && !/Not/.test(after[1]), `${name} ${outcome}: the box is empty once it arrived`, after)
      else {
        say(/Not sure this arrived/.test(after[1]) && after[0] === 'Please add one more test', `${name} ${outcome}: it still says it is not sure`, after)
        await turn(page)
        await turn(page, 1500)
        say(/Not sure this arrived/.test(await card.locator('.say-note').innerText()), `${name} ${outcome}: also after the list`)
        await page.evaluate((card) => fleet.focusNode(card), id)
        await sleep(1300)
        await card.locator('.ask-act', { hasText: 'Try again' }).click()
        await sleep(700)
        const again = await page.evaluate(() => preview.recorded)
        const key = (list) => list.find((a) => /^--(retry-)?request/.test(a)) ?? ''
        say(again.length === 2 && key(again[1]) !== '', `${name} ${outcome}: Try again repeats that same request`, again)
      }
      await page.done()
    }
  },
  'changed words': async (name) => {
    const page = await open(name, { query: '&send=unsure' })
    await turn(page, 1800)
    const id = await page.evaluate(() => {
      const card = [...document.querySelectorAll('.b-live')].find((e) => e.querySelector('.say-input')?.checkVisibility())
      fleet.focusNode(card.dataset.id)
      return card.dataset.id
    })
    await sleep(1300)
    const card = page.locator(`.b-live[data-id="${id}"]`)
    const box = card.locator('.say-input')
    await box.fill('Please add one more test')
    await box.press('Enter')
    await sleep(900)
    say(/Not sure this arrived/.test(await card.locator('.say-note').innerText()), `${name}: the first send is unsure`)
    await page.evaluate(() => (preview.outcome = 'ok'))
    await box.fill('Please add two more tests')
    await box.press('Enter')
    await sleep(900)
    const sent = await page.evaluate(() => preview.recorded)
    say(sent.length === 2 && sent[1].includes('--text=Please add two more tests') && !sent[1].some((a) => a.startsWith('--retry')), `${name}: other words go out as a new message, not as a retry`, sent)
    say((await box.inputValue()) === '' && /^Sent/.test(await card.locator('.say-note').innerText()), `${name}: and the box says it was sent`, await card.locator('.say-note').innerText())
    await page.done()
  },
  'long text, late data': async (name) => {
    for (const [view, more] of [['list', {}], ['full', { query: '&full' }], ['tab', { surface: 'editor', width: 1049 }]]) {
      for (const late of ['&slow=300', '&load=1500']) {
        const page = await open(`${name} ${view} ${late.slice(1)}`, { ...more, query: `${more.query ?? ''}&run=1&asks=3&story${late}` })
        await sleep(2600)
        const cut = await page.evaluate(() => [...document.querySelectorAll('.ask-more')].map((e) => [e.checkVisibility(), e.previousSibling.scrollHeight > e.previousSibling.clientHeight + 1]))
        say(cut.some(([on]) => on) && cut.every(([on, over]) => on === over), `${name} ${view} ${late.slice(1)}: Show more is there only where text is cut`, cut)
        await page.done()
      }
    }
  },
  ...Object.fromEntries(['list', 'full', 'tab'].map((view) => [`top bar ${view}`, async (name) => {
    const sets = [['12,10,11', '&asks=12&run=10&wait=9'], ['5,1,5', '&asks=5&run=1&wait=3'], ['0,0,0', '&bare&run=0&asks=0']]
    for (const theme of ['light', 'dark']) {
      for (const [numbers, query] of sets) {
        const page = await open(`${name} ${theme} ${numbers}`, { theme, width: 260, surface: view === 'tab' ? 'editor' : '', query: `${query}${view === 'full' ? '&full' : ''}` })
        await sleep(900)
        const seen = []
        for (const width of [260, 280, 300, 304, 320, 340, 360, 394, 560, 700, 304, 240]) {
          await page.setViewportSize({ width, height: 877 })
          await sleep(120)
          const got = await page.evaluate(topBar)
          say(got.bad.length === 0 && got.numbers === numbers, `${name} ${theme} ${numbers} ${width}: the numbers are whole`, got)
          seen.push([width, got.words])
          if (shots) await page.screenshot({ path: join(shots, `top-${view}-${theme}-${numbers}-${width}.png`), clip: { x: 0, y: 0, width, height: 120 } })
        }
        const up = seen.slice(0, 10).map(([, words]) => words)
        say(!up[0] && up.at(-1) && up.lastIndexOf(false) < up.indexOf(true), `${name} ${theme} ${numbers}: a wider bar never goes back to dots`, seen)
        await page.done()
      }
    }
  }])),
  'two pages': async (name) => {
    const context = await browser.newContext({ deviceScaleFactor: 1 })
    const query = '&shared=two'
    const tab = await open(name, { context, query, surface: 'editor', width: 1049 })
    const side = await open(name, { context, query, width: 560 })
    await turn(side, 1500)
    const key = (name) => side.evaluate((k) => JSON.parse(localStorage.getItem(`ff-two:${k}`)), name)
    const drag = async (page, id, by) => {
      await page.evaluate((card) => fleet.focusNode(card), id)
      await sleep(1300)
      const box = await page.locator(`.b-tile[data-tile="${id}"] .b-from`).boundingBox()
      await page.mouse.move(box.x + box.width / 2, box.y + 4)
      await page.mouse.down()
      await page.mouse.move(box.x + box.width / 2 + by, box.y + 60, { steps: 6 })
      await page.mouse.up()
      await page.mouse.move(2, 440)
    }
    const items = await tab.evaluate(() => [...document.querySelectorAll('.b-tile.b-ask')].map((e) => e.dataset.tile))
    const cards = await tab.evaluate(() => [...document.querySelectorAll('.b-live')].map((e) => e.dataset.id))
    await Promise.all([drag(tab, items[0], 50), drag(side, items[1], 40)])
    await sleep(2600)
    const pins = await key('board6.pins')
    say([0, 1].every((i) => pins.some(([id]) => id === items[i])), `${name}: cards moved on both pages are both saved`, pins)
    const same = async (what, a, b) => {
      const [x, y] = await Promise.all([tab.evaluate(a ?? b), side.evaluate(b ?? a)])
      say(JSON.stringify(x) === JSON.stringify(y), `${name}: ${what}`, [x, y])
    }
    await same('both pages show the same places', (() => [...fleet.pins].sort()))
    await tab.evaluate((id) => document.querySelector(`.b-live[data-id="${id}"] .b-fold`).click(), cards[0])
    await side.evaluate((id) => document.querySelector(`.b-live[data-id="${id}"] .b-keep`).click(), cards[1])
    await sleep(1800)
    say((await key('board6.folded')).join() === cards[0] && (await key('board6.keep')).join() === cards[1], `${name}: a fold here and a pin there are both saved`, [await key('board6.folded'), await key('board6.keep')])
    await same('both pages show the same folds and pins', (() => [...document.querySelectorAll('.b-live')].map((e) => [e.dataset.id, e.classList.contains('folded'), e.classList.contains('kept')]).sort()))
    await tab.locator('.b-all', { hasText: 'Collapse all' }).click()
    await sleep(1200)
    await side.locator('.b-all', { hasText: 'Expand all' }).click()
    await sleep(1800)
    await same('Expand all on one page undoes Collapse all on the other', (() => document.querySelectorAll('.b-live.folded, .b-item.folded').length))
    say((await key('board6.folded')).length === 0, `${name}: and no fold comes back`, await key('board6.folded'))
    await tab.locator('.b-right button', { hasText: 'Undo' }).click()
    await sleep(1500)
    const left = await key('board6.pins')
    say(!left.some(([id]) => id === items[0]) && left.some(([id]) => id === items[1]), `${name}: Undo on one page leaves the other page's move`, left)
    const [camera, own] = [await key('board6.camera'), await tab.evaluate(() => ({ ...fleet.camera }))]
    await side.mouse.move(300, 400)
    await side.mouse.wheel(120, 160)
    await sleep(1200)
    say(JSON.stringify(await key('board6.camera')) === JSON.stringify(camera) && JSON.stringify(await tab.evaluate(() => ({ ...fleet.camera }))) === JSON.stringify(own) && (await key('side8.camera')).z > 0, `${name}: moving around in the sidebar leaves the tab's view alone`)
    await side.evaluate((id) => {
      document.querySelector(`.b-live[data-id="${id}"] .b-keep`).click()
      document.querySelector('.b-full').click()
    }, cards[2] ?? cards[0])
    await sleep(900)
    say((await key('board6.keep')).includes(cards[2] ?? cards[0]), `${name}: a pin set just before going back to the list is saved`, await key('board6.keep'))
    await side.done()
    await tab.done()
    await context.close()
  },
  'press in the sidebar': async (name) => {
    const own = String(Number(live) + 1)
    const helper = spawn(process.execPath, [fileURLToPath(new URL('serve.mjs', import.meta.url)), own, '--sample'], { stdio: 'ignore' })
    process.on('exit', () => helper.kill())
    try {
      for (let i = 0; i < 40 && !(await fetch(`http://127.0.0.1:${own}/sample`).catch(() => null)); i++) await sleep(100)
      const context = await browser.newContext({ deviceScaleFactor: 1 })
      await context.addInitScript(() => {
        const way = { events: 'now', echo: false }
        const seen = { flashes: 0, moves: [], asks: [] }
        Object.assign(globalThis, { way, seen })
        const Source = globalThis.EventSource
        globalThis.EventSource = class extends Source {
          set onmessage(fn) {
            globalThis.emit = (event, payload) => fn({ data: JSON.stringify({ event, payload }) })
            super.onmessage = (message) => {
              const { event, payload } = JSON.parse(message.data)
              if (event !== 'fleet.focus') return fn(message)
              seen.asks.push(payload)
              if (way.events === 'now') fn(message)
              if (way.events === 'late') setTimeout(() => fn(message), 2200)
            }
          }
        }
        const get = globalThis.fetch
        globalThis.fetch = async (url, options) => {
          const res = await get(url, options)
          if (!way.echo || !String(url).startsWith('/live/request') || JSON.parse(options.body).name !== 'fleet.ping' || !seen.asks.length) return res
          const answer = await res.json()
          answer.output.focus = seen.asks.at(-1)
          return new Response(JSON.stringify(answer), { headers: { 'content-type': 'application/json' } })
        }
        new MutationObserver((list) => {
          for (const { addedNodes } of list) for (const e of addedNodes) if (e.classList?.contains('b-flash')) seen.flashes++
        }).observe(document, { childList: true, subtree: true })
        let was = ''
        const look = () => {
          const now = document.querySelector('.b-world')?.style.transform ?? ''
          if (was && now !== was) seen.moves.push(Date.now())
          was = now
          requestAnimationFrame(look)
        }
        requestAnimationFrame(look)
      })
      const at = { context, at: own, data: 'live' }
      const one = await open(name, { ...at, surface: 'editor', width: 1049 })
      const side = await open(name, { ...at, width: 560, height: 1600 })
      await sleep(3500)
      const cards = await side.evaluate(() => [...document.querySelectorAll('[data-part="need"] [data-open], [data-part="run"] [data-open]')].filter((e) => !e.closest('.b-pr')).map((e) => e.dataset.open).filter((id, i, all) => all.indexOf(id) === i))
      const press = async (id, boards, { wait = 2700, away = true } = {}) => {
        if (away) for (const page of boards) await page.keyboard.press('0')
        await sleep(1100)
        for (const page of boards) await page.evaluate(() => Object.assign(seen, { flashes: 0, moves: [] }))
        const t = await side.evaluate((card) => {
          document.querySelector('#detail').textContent = ''
          document.querySelector(`[data-open="${card}"]`).click()
          return Date.now()
        }, id)
        await sleep(wait)
        const got = await Promise.all(boards.map((page) => page.evaluate((from) => {
          const gaps = seen.moves.slice(1).filter((v, i) => v - seen.moves[i] > 400).length
          return { ms: seen.moves.length ? seen.moves[0] - from : null, runs: seen.moves.length ? gaps + 1 : 0, flashes: seen.flashes }
        }, t)))
        return { got, said: await side.locator('#detail').textContent() }
      }
      const onBoard = (r) => /^Shown on the whiteboard/.test(r.said)
      say(cards.length >= 5, `${name}: there are cards to press`, cards)
      const times = []
      for (const id of cards.slice(0, 5)) {
        const r = await press(id, [one])
        times.push(r.got[0].ms)
        say(onBoard(r) && r.got[0].runs === 1 && r.got[0].flashes === 1, `${name}: the board goes there once and flashes once`, r)
      }
      say(times.every((ms) => ms !== null && ms < 300), `${name}: the board starts to move within 300 ms`, times)
      if (process.env.LOUD) console.log('     from press to first movement, ms:', times.join(' '))
      const [a, b, c, d] = cards
      await one.evaluate(() => (way.echo = true))
      let r = await press(a, [one], { wait: 4200 })
      say(onBoard(r) && r.got[0].runs === 1 && r.got[0].flashes === 1, `${name}: event first, then every ping repeats it: still once`, r)
      await one.evaluate(() => Object.assign(way, { echo: false, events: 'late' }))
      r = await press(b, [one], { wait: 4200 })
      say(onBoard(r) && r.got[0].runs === 1 && r.got[0].flashes === 1, `${name}: ping first, then the event: still once`, r)
      await one.evaluate(() => (way.events = 'never'))
      r = await press(c, [one])
      say(onBoard(r) && r.got[0].runs === 1 && r.got[0].flashes === 1, `${name}: with no event the ping still brings it there`, r)
      await one.evaluate(() => (way.events = 'now'))
      await one.evaluate((id) => fleet.focusNode(id), d)
      await sleep(3000)
      r = await press(d, [one], { away: false })
      say(onBoard(r) && r.got[0].flashes === 1, `${name}: a card already in the middle flashes too`, r)
      const bad = await one.evaluate(async (id) => {
        await new Promise((done) => setTimeout(done, 1900))
        Object.assign(seen, { flashes: 0, moves: [] })
        const n = Date.now() + 1
        for (const v of [null, 7, 'x', [], {}, { id }, { n }, { id: 5, n }, { id, n: 'x' }, { id, n: null }, { id, n: -1 }, { id: 'n_000000000000', n }]) emit('fleet.focus', v)
        await new Promise((done) => setTimeout(done, 1200))
        return seen.flashes + seen.moves.length
      }, a)
      say(bad === 0, `${name}: an unknown card or a broken event does nothing`, bad)
      await one.evaluate(() => [...document.querySelectorAll('.b-all')].find((e) => /Collapse all/.test(e.textContent)).click())
      await sleep(1200)
      const folded = () => one.evaluate(() => document.querySelectorAll('.b-live.folded').length)
      const shut = await folded()
      const agent = await one.evaluate((list) => list.find((id) => document.querySelector(`.b-live.folded[data-id="${id}"]`)), cards)
      r = await press(agent, [one])
      say(shut > 0 && onBoard(r) && r.got[0].runs === 1 && r.got[0].flashes === 1 && (await folded()) === shut, `${name}: a folded card is shown and stays folded`, [r, shut, await folded()])
      const two = await open(name, { ...at, surface: 'editor', width: 1049 })
      await sleep(3000)
      for (const id of [a, b, c]) {
        r = await press(id, [one, two])
        say(onBoard(r) && r.got.every((g) => g.ms !== null && g.ms < 300 && g.runs === 1 && g.flashes === 1), `${name}: both boards go there at once, each once`, r)
      }
      const hide = (page, state) => page.evaluate((value) => {
        Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => value })
        document.dispatchEvent(new Event('visibilitychange'))
      }, state)
      await hide(two, 'hidden')
      r = await press(d, [one, two])
      say(onBoard(r) && r.got[0].runs === 1 && r.got[1].flashes === 0 && r.got[1].runs === 0, `${name}: a board in the background stays where it is`, r)
      await hide(one, 'hidden')
      r = await press(a, [one, two])
      say(/^Could not open it/.test(r.said) && r.got.every((g) => g.flashes === 0), `${name}: with every board in the background it goes to Orca`, r)
      await two.done()
      await one.done()
      await sleep(4200)
      r = await press(b, [])
      say(/^Could not open it/.test(r.said), `${name}: with no board it goes to Orca`, r)
      await side.done()
      await context.close()
    } finally {
      helper.kill()
    }
  },
  'live worker': async (name) => {
    const context = await browser.newContext({ deviceScaleFactor: 1 })
    const at = { context, at: live, data: 'live' }
    const tab = await open(name, { ...at, surface: 'editor', width: 1049 })
    const side = await open(name, at)
    await sleep(3500)
    const camera = () => tab.evaluate(() => JSON.stringify(fleet.camera))
    const back = () => tab.locator('.b-back').isVisible()
    await turn(side, 1800)
    const before = await camera()
    const title = side.locator('.b-tile.b-ask .b-from [role=button]').first()
    await title.click()
    await sleep(2500)
    say((await camera()) === before && !(await back()), `${name}: a title pressed in the full view does not move the board tab`)
    const calls = async () => (await (await fetch(`http://127.0.0.1:${live}/sample`)).json()).calls
    await tab.close()
    const talks = async () => (await calls())['agent read'] ?? 0
    await sleep(500)
    const first = await talks()
    await sleep(6000)
    say((await talks()) > first, `${name}: the full view reads conversations`, `${first} ${await talks()}`)
    const hide = (state) => side.evaluate((value) => {
      Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => value })
      document.dispatchEvent(new Event('visibilitychange'))
    }, state)
    await hide('hidden')
    await sleep(800)
    const hidden = await talks()
    await sleep(5600)
    say((await talks()) === hidden, `${name}: a hidden full view reads none`, `${hidden} ${await talks()}`)
    await hide('visible')
    await sleep(6000)
    say((await talks()) > hidden, `${name}: it reads again once it is seen`)
    await turn(side)
    const listed = await talks()
    await sleep(5600)
    say((await talks()) === listed, `${name}: the list reads none`, `${listed} ${await talks()}`)
    const again = await open(name, { ...at, surface: 'editor', width: 1049 })
    await sleep(3000)
    const still = await again.evaluate(() => JSON.stringify(fleet.camera))
    await side.locator('.b-tile.b-ask .b-from [role=button]').first().click()
    await sleep(3000)
    say((await again.evaluate(() => JSON.stringify(fleet.camera))) !== still && (await again.locator('.b-back').isVisible()), `${name}: from the list the same press still shows the card on the board tab`)
    await again.done()
    await side.done()
    await context.close()
  },
  'trouble': async (name) => {
    for (const width of [394, 560, 800]) {
      const page = await open(name, { scenario: 'partial', width })
      await turn(page, 1500)
      say((await page.locator('#banner').isVisible()) && (await page.evaluate(clashes)).length === 0, `${name} ${width}: a warning covers no bar`, await page.evaluate(clashes))
      await page.done()
    }
    for (const scenario of ['worker-down', 'orca-down', 'loading']) {
      const page = await open(name, { scenario })
      await page.evaluate(() => document.querySelector('.b-full').click())
      await sleep(600)
      say((await isFull(page)) && (await page.locator('#screen').isVisible()) && (await page.evaluate(clashes)).length === 0, `${name} ${scenario}: the full view says what is wrong`, await page.evaluate(clashes))
      await turn(page)
      say(await isList(page), `${name} ${scenario}: and lets you go back`)
      await page.done()
    }
  }
}

const jobs = [...Object.entries(flows).map(([name, run]) => [name, () => run(name)]), ...[320, 394, 560, 800, 1100].flatMap((width) => ['light', 'dark'].map((theme) => [`look ${width} ${theme}`, () => look(width, theme)]))].filter(([name]) => name.includes(only))
const lane = async () => {
  for (let job = jobs.shift(); job; job = jobs.shift()) {
    try {
      await job[1]()
    } catch (error) {
      say(false, `${job[0]}: ran to the end`, String(error).slice(0, 400))
    }
  }
}
try {
  await Promise.all(Array.from({ length: 5 }, lane))
} finally {
  await browser.close()
  worker.kill()
}
console.log(`${passed} passed, ${failed} failed`)
process.exitCode = failed ? 1 : 0
