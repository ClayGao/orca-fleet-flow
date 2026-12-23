import { spawn } from 'node:child_process'
import { join } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

const args = process.argv.slice(2)
const [port = '4178', live = String(Number(port) + 50)] = args.filter((a) => !a.startsWith('--'))
const only = args.find((a) => a.startsWith('--only='))?.slice(7) ?? ''
if (!process.env.PLAYWRIGHT_CORE) throw new Error('set PLAYWRIGHT_CORE to a playwright-core directory')
const { chromium } = await import(pathToFileURL(join(process.env.PLAYWRIGHT_CORE, 'index.mjs')).href)
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))
let failed = 0
let passed = 0
const say = (ok, label, more = '') => {
  if (ok) passed++
  else failed++
  if (!ok || process.env.LOUD) console.log(`${ok ? 'ok  ' : 'FAIL'} ${label} ${ok ? '' : more}`)
}
const worker = spawn(process.execPath, [fileURLToPath(new URL('serve.mjs', import.meta.url)), live, '--sample'], { stdio: 'ignore' })
process.on('exit', () => worker.kill())
const browser = await chromium.launch({ headless: true })

async function open(name, query, { width = 394, height = 877, theme = 'light', surface = '', reducedMotion = 'no-preference', data = 'sample', context: given } = {}) {
  const context = given ?? (await browser.newContext({ viewport: { width, height }, reducedMotion }))
  const page = await context.newPage()
  page.setDefaultTimeout(8000)
  page.on('pageerror', (e) => say(false, `${name}: page error`, e.stack))
  page.on('console', (m) => m.type() === 'error' && !m.text().startsWith('Failed to load resource') && say(false, `${name}: console error`, m.text()))
  await page.goto(`http://127.0.0.1:${data === 'live' ? live : port}/dev/frame.html?scenario=board&data=${data}&debug=1&theme=${theme}${surface ? `&surface=${surface}` : ''}${query}`)
  await page.waitForSelector(surface ? '.b-tile' : '.s-list', { timeout: 15000 })
  if (!surface) await page.waitForFunction(() => !globalThis.fleet.opening, null, { timeout: 15000 })
  await sleep(600)
  return page
}

const measure = () => {
  const root = document.getElementById('app')
  const scroller = document.getElementById('scroller')
  const box = (e) => e.getBoundingClientRect()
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
    const [a, b] = [light(mix(under)), light(mix([...under, getComputedStyle(e).color]))]
    return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05)
  }
  let px = Infinity
  let low = { ratio: Infinity }
  const wide = []
  const text = document.createTreeWalker(root, NodeFilter.SHOW_TEXT)
  for (let n = text.nextNode(); n; n = text.nextNode()) {
    const e = n.parentElement
    if (!n.data.trim() || !e.checkVisibility({ visibilityProperty: true })) continue
    const b = box(e)
    if (b.left < -0.5 || b.right > innerWidth + 0.5) wide.push(n.data.slice(0, 20))
    if (e.closest(':disabled')) continue
    px = Math.min(px, parseFloat(getComputedStyle(e).fontSize))
    const ratio = contrast(e)
    if (ratio < low.ratio) low = { ratio: Number(ratio.toFixed(2)), text: n.data.slice(0, 20), cls: e.className }
  }
  const over = []
  const apart = (selector) => {
    const all = [...document.querySelectorAll(selector)].filter((e) => e.checkVisibility()).map((e) => [e, box(e)])
    all.forEach(([e, a], i) => all.slice(i + 1).forEach(([f, b]) => {
      if (e.contains(f) || f.contains(e)) return
      if (Math.min(a.right, b.right) - Math.max(a.left, b.left) > 0.5 && Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top) > 0.5) over.push(`${e.className}|${f.className}`)
    }))
  }
  apart('.b-tile, .s-rows, .s-sec > h4')
  apart('.b-live')
  apart('.ba-row, .b-pr, .s-repo, .b-row')
  const inside = [...document.querySelectorAll('.b-frame .b-live')].every((c) => {
    const [a, b] = [box(c), box(c.closest('.b-frame'))]
    return a.left >= b.left && a.right <= b.right && a.top >= b.top && a.bottom <= b.bottom + 0.5
  })
  const part = (id) => document.querySelector(`[data-part="${id}"]`)
  const count = (id, selector) => part(id)?.querySelectorAll(selector).length ?? 0
  return {
    px, low, wide, over, inside,
    sideways: scroller.scrollWidth - scroller.clientWidth,
    options: Math.min(Infinity, ...[...document.querySelectorAll('.ask-option')].map((e) => box(e).height)),
    clicks: Math.min(Infinity, ...[...document.querySelectorAll('.b-count, .ba-row, .s-repo, .b-row')].map((e) => box(e).height)),
    bar: [...document.querySelectorAll('.b-count b')].map((e) => e.textContent),
    need: count('need', '.b-ask, .b-item, .b-live'),
    run: count('run', '.b-live'),
    wait: count('wait', '.b-row'),
    titles: [...document.querySelectorAll('.s-sec > h4')].filter((e) => e.checkVisibility()).map((e) => e.textContent),
    empty: part('run').querySelector('.s-empty').checkVisibility(),
    rings: document.querySelectorAll('.b-ask-ring').length,
    columns: getComputedStyle(document.querySelector('.s-list')).gridTemplateColumns.split(' ').length,
    listed: box(document.querySelector('.s-list')).width,
    lines: Math.max(0, ...[...document.querySelectorAll('.s-card .b-title')].map((e) => Math.round(box(e).height / parseFloat(getComputedStyle(e).lineHeight)))),
    words: document.body.innerText
  }
}

const huesOf = (page) => page.evaluate(() => Object.fromEntries([...document.querySelectorAll('.b-frame .b-live')].map((e) => [e.dataset.id ?? e.querySelector('[data-open]').dataset.open, getComputedStyle(e.closest('.b-frame')).getPropertyValue('--h').trim()])))
const agree = (mine, theirs, least) => Object.keys(mine).length >= least && Object.entries(mine).every(([k, v]) => theirs[k] === v)

async function look(query, width, theme) {
  const name = `${width} ${theme} ${query}`
  const page = await open(name, query, { width, theme })
  const got = await page.evaluate(measure)
  const want = new URLSearchParams(query)
  const asks = want.has('bare') ? 0 : Number(want.get('asks'))
  const run = Number(want.get('run')) + (want.has('twin') ? 1 : 0) - (want.has('stop') ? 1 : 0)
  const judge = (g, when) => {
    say(g.sideways === 0 && g.wide.length === 0, `${name}${when}: nothing reaches past the sides`, JSON.stringify([g.sideways, g.wide.slice(0, 3)]))
    say(g.over.length === 0 && g.inside, `${name}${when}: nothing overlaps and every agent is inside its frame`, g.over.slice(0, 3).join())
    say(g.px >= 11, `${name}${when}: text is at least 11 px`, `${g.px}`)
    say(g.low.ratio >= 4.5, `${name}${when}: contrast is at least 4.5`, JSON.stringify(g.low))
    say(g.options >= 24 && g.clicks >= 24, `${name}${when}: options and rows are at least 24 px high`, `${g.options} ${g.clicks}`)
  }
  judge(got, '')
  say(got.need === asks + (want.has('stop') ? 1 : 0) && got.run === run, `${name}: the sections hold what there is`, JSON.stringify([got.need, got.run]))
  say(got.bar.join() === [got.need, got.run, got.wait].join(), `${name}: the numbers are what the sections hold`, JSON.stringify([got.bar, got.need, got.run, got.wait]))
  say(got.rings === got.need && got.lines <= 2, `${name}: one yellow ring for each thing that needs you, titles in two lines at most`, JSON.stringify([got.rings, got.lines]))
  say(got.titles.includes('Needs you') === got.need > 0 && got.titles.includes('Running') && got.empty === (run === 0), `${name}: a part shows when there is something in it`, got.titles.join())
  say(got.columns === (width >= 720 && got.need ? 2 : 1) && (got.need || got.listed <= 582), `${name}: two columns from 720 px, one when nothing needs you`, JSON.stringify([got.columns, got.listed]))
  say(!/Your call|\btotal\b/.test(got.words), `${name}: no words of the old sidebar`)
  const all = await page.evaluate(async () => {
    for (const b of document.querySelectorAll('.s-repo')) b.click()
    await new Promise((r) => setTimeout(r, 100))
    const ids = new Set([...document.querySelectorAll('[data-open]')].map((e) => e.dataset.open))
    const missed = globalThis.fleet.snapshot.nodes.filter((n) => n.click && n.kind !== 'wait' && !ids.has(n.id)).map((n) => `${n.kind} ${n.title}`)
    const wrong = [...document.querySelectorAll('.s-repo')].filter((b) => b.nextSibling.children.length !== Number(b.querySelector('small').textContent)).length
    const names = [...document.querySelectorAll('.s-repo span')].map((e) => e.textContent)
    return { missed, wrong: wrong + names.length - new Set(names).size, most: Math.max(...[...document.querySelectorAll('.s-kids')].map((e) => e.children.length)) }
  })
  say(all.missed.length === 0 && all.wrong === 0, `${name}: everything that opens something can be clicked, and each repo's number is its rows`, JSON.stringify(all))
  if (want.has('many')) say(all.most >= 40, `${name}: a repo with 40 rows opens`, `${all.most}`)
  judge(await page.evaluate(measure), ' opened')
  if (process.env.SHOTS) await page.screenshot({ path: join(process.env.SHOTS, `${width}-${theme}${query.replaceAll('&', '-')}.png`) })
  const board = await open(`${name} board`, query, { width: 1049, theme, surface: 'editor' })
  const [mine, theirs, bar] = [await huesOf(page), await huesOf(board), await board.evaluate(() => [...document.querySelectorAll('.b-count b')].map((e) => e.textContent))]
  say(agree(mine, theirs, run), `${name}: every worktree has the colour it has on the board`, JSON.stringify([mine, theirs]))
  say(bar.join() === got.bar.join(), `${name}: the numbers are the board's`, JSON.stringify([bar, got.bar]))
  await Promise.all([page.context().close(), board.context().close()])
}

const option = (page, card = 0, n = 0) => page.locator('.b-ask').nth(card).locator('.ask-option').nth(n)
const spots = (page) => page.evaluate(() => JSON.stringify([...document.querySelectorAll('[data-part="need"] .s-tiles > *')].map((e) => [e.querySelector('.b-from span, .b-home').textContent, ...['x', 'y', 'height'].map((k) => Math.round(e.getBoundingClientRect()[k] * 10) / 10)])))
const more = (page, change) => page.evaluate((c) => globalThis.preview.set(c), change)
const recorded = (page) => page.evaluate(() => globalThis.preview.recorded)
const away = (page) => page.mouse.move(5, 5)

const flows = {
  async 'nothing moves under the pointer'() {
    const page = await open('hover', '&run=2&asks=3', { height: 700 })
    await option(page, 1, 1).hover()
    const before = await spots(page)
    await more(page, { asks: 5, run: 0 })
    await sleep(500)
    say((await spots(page)) === before, 'hover: new questions wait while the pointer is on an option', await spots(page))
    say((await page.locator('.b-count b').first().textContent()) === '5', 'hover: the number at the top is already right')
    say((await page.locator('[data-part="run"] .b-live').count()) === 0, 'hover: the other parts go on')
    await more(page, { asks: 1 })
    await sleep(500)
    say((await spots(page)) === before, 'hover: a question that is gone keeps its place until the pointer leaves')
    await more(page, { asks: 5 })
    await away(page)
    await sleep(900)
    const after = JSON.parse(await spots(page))
    say(after.length === 5 && JSON.stringify(after.slice(0, 3)) === before, 'hover: after leaving, new ones are under the others', JSON.stringify(after))
    await page.evaluate(() => (document.getElementById('scroller').scrollTop = 1e6))
    await sleep(500)
    const last = option(page, 4, 0)
    await last.scrollIntoViewIfNeeded()
    await sleep(500)
    await last.hover()
    const low = await spots(page)
    await page.evaluate(() => globalThis.preview.set({ run: 0, bare: true }))
    await sleep(600)
    say((await spots(page)) === low, 'hover: a shorter page does not scroll the question away')
    await page.context().close()
  },
  async 'typing and picks stay'() {
    const page = await open('typing', '&run=2&asks=3')
    await option(page, 1, 0).click()
    await option(page, 0, 3).click()
    await page.keyboard.type('The one with')
    await away(page)
    const before = await spots(page)
    for (const run of [3, 1, 4]) {
      await more(page, { run, asks: 5 })
      await sleep(250)
    }
    say((await spots(page)) === before, 'typing: no question moves while you type')
    await page.keyboard.type(' the boats')
    say((await page.locator('.ask-input').inputValue()) === 'The one with the boats', 'typing: the words stay and typing goes on')
    say((await page.locator('.ask-option.on').count()) === 1, 'typing: a picked option stays picked')
    await page.locator('.ask-input').blur()
    await sleep(900)
    say(JSON.parse(await spots(page)).length === 5 && (await page.locator('.ask-input').inputValue()) === 'The one with the boats' && (await page.locator('.ask-option.on').count()) === 1, 'typing: both are still there after the update')
    await page.context().close()
  },
  async 'typing in a card with Send'() {
    const page = await open('several', '&run=2&asks=3', { width: 320 })
    const card = page.locator('.b-ask').nth(1)
    await card.locator('.ask-option').nth(1).hover()
    const before = await spots(page)
    await sleep(450)
    await card.locator('.ask-option').nth(1).click()
    await card.locator('.ask-option').nth(3).click()
    await page.keyboard.type('One more')
    await card.locator('.ask-option').nth(0).click()
    const inside = () => card.evaluate((e) => e.querySelector('.ask-all').getBoundingClientRect().bottom <= e.getBoundingClientRect().bottom)
    say((await spots(page)) === before && (await inside()), 'several: picking and typing change no height, and Send stays in its card', await spots(page))
    await card.locator('.ask-all').click()
    await sleep(500)
    await card.locator('.ask-undo').click()
    await sleep(100)
    say((await spots(page)) === before && (await inside()), 'several: neither does Undo', await spots(page))
    await page.context().close()
  },
  async 'countdown, Undo and sending'() {
    const page = await open('countdown', '&run=2&asks=3')
    await option(page, 0, 1).click()
    say((await page.locator('.ask-undo').count()) === 1, 'countdown: pressing an option starts it')
    await away(page)
    const before = await spots(page)
    await more(page, { run: 4, asks: 5 })
    await sleep(700)
    say((await spots(page)) === before && (await page.locator('.ask-undo').count()) === 1, 'countdown: new data moves nothing and the countdown goes on')
    await page.locator('.ask-undo').click()
    await sleep(100)
    say((await spots(page)) === before && /Not sent/.test(await page.locator('.ask-status').first().innerText()), 'countdown: the words after Undo float and move nothing', await spots(page))
    if (process.env.SHOTS) await page.screenshot({ path: join(process.env.SHOTS, 'undone.png') })
    await sleep(3300)
    say((await recorded(page)).length === 0, 'countdown: Undo sends nothing')
    await option(page, 0, 0).hover()
    const placed = await spots(page)
    say(/Not sent/.test(await page.locator('.b-ask').first().innerText()), 'countdown: it says that nothing was sent')
    await option(page, 0, 0).click()
    await sleep(3700)
    const sent = await recorded(page)
    say(sent.length === 1 && sent[0].includes('send') && /You answered: The harbour/.test(await page.locator('.b-ask').first().innerText()), 'countdown: it sends once and says what it sent', JSON.stringify(sent))
    say((await spots(page)) === placed, 'countdown: the answered card keeps its height until the pointer leaves', JSON.stringify([placed, await spots(page)]))
    say((await page.locator('.b-count b').first().textContent()) === '4', 'countdown: an answered question is not counted')
    await away(page)
    await sleep(700)
    say(JSON.parse(await spots(page))[0][3] < 60, 'countdown: then it folds')
    await page.context().close()
  },
  async 'a click right after something moved'() {
    const page = await open('guard', '&run=2&asks=2')
    await page.mouse.wheel(0, 0)
    await more(page, { asks: 4 })
    await page.waitForFunction(() => document.querySelectorAll('.b-ask .ask-option').length > 12)
    const target = option(page, 3, 0)
    await target.evaluate((e) => e.scrollIntoView({ block: 'center' }))
    const box = await target.boundingBox()
    await page.mouse.click(box.x + 40, box.y + 10)
    say((await page.locator('.ask-undo').count()) === 0, 'guard: a click within 400 ms of a move does nothing')
    await sleep(500)
    await page.mouse.click(box.x + 40, box.y + 10)
    say((await page.locator('.ask-undo').count()) === 1, 'guard: a click after that counts')
    await page.locator('.ask-undo').focus()
    await sleep(450)
    await page.keyboard.press('Enter')
    say((await page.locator('.ask-undo').count()) === 0, 'guard: Enter works on Undo')
    await page.context().close()
  },
  async 'backgrounds and links'() {
    const page = await open('context', '&run=1&asks=3&story')
    const links = page.locator('.ask-more')
    const seen = await links.evaluateAll((list) => list.map((e) => [e.checkVisibility(), e.previousSibling.scrollHeight > e.previousSibling.clientHeight + 1, e.previousSibling.clientHeight]))
    say(seen.some(([on]) => on) && seen.some(([on]) => !on) && seen.every(([on, cut, h]) => on === cut && h <= 40), 'context: two lines, and Show all only where something is cut', JSON.stringify(seen))
    const last = await page.locator('.ask-context').nth(2).evaluate((e) => [e.clientHeight, e.scrollHeight])
    say(last[0] === last[1] && last[0] <= 40, 'context: a blank line does not use up one of the two lines', last.join())
    await links.first().click()
    say((await links.first().textContent()) === 'Show less' && (await page.locator('.ask-context').first().evaluate((e) => e.scrollHeight <= e.clientHeight + 1)), 'context: Show all opens it in place')
    await page.context().close()
  },
  async 'reading, and a question that cannot be read'() {
    const slow = await browser.newPage({ viewport: { width: 394, height: 877 } })
    await slow.goto(`http://127.0.0.1:${port}/dev/frame.html?scenario=board&run=1&asks=2&slow=1500&debug=1`)
    await slow.waitForSelector('.b-ask')
    say(/Reading the question…/.test(await slow.locator('.b-ask').first().innerText()) && (await slow.locator('.ask-option').count()) === 0, 'reading: it says so and shows no options')
    await slow.close()
    const lost = await open('lost', '&run=1&asks=1&lost')
    say(/Could not read this question/.test(await lost.locator('.b-ask').innerText()), 'reading: a question that cannot be read says so')
    await lost.context().close()
  },
  async 'numbers, quiet rows and storage'() {
    const page = await open('jump', '&run=4&asks=3', { height: 500 })
    for (const [i, part] of ['need', 'run', 'wait'].entries()) {
      await page.locator('.b-count').nth(2 - i).click()
      await sleep(900)
      const zone = ['wait', 'run', 'need'][i]
      const top = await page.evaluate((z) => document.querySelector(`[data-part="${z}"]`).getBoundingClientRect().top, zone)
      say(Math.abs(top - 54) < 3, `jump: the ${zone} number goes to its part`, `${part} ${top}`)
    }
    await page.locator('.s-repo').first().click()
    await sleep(200)
    say((await page.locator('.s-kids .ba-row').first().isVisible()) && (await page.evaluate(() => sessionStorage.getItem('ff:side7.quiet'))).includes('repo:'), 'quiet: a repo opens in place and is remembered')
    await page.reload()
    await page.waitForSelector('.s-repo.open')
    await page.locator('.s-kids .ba-row').first().click()
    await sleep(200)
    say((await page.evaluate(() => globalThis.preview.opened.length)) === 1, 'quiet: it is still open after a reload, and a row opens')
    const card = page.locator('.s-card').first()
    await card.locator('.s-now').click()
    await card.locator('.b-title').click()
    say((await page.evaluate(() => globalThis.preview.opened.length)) === 3, 'cards: a click on a card or its title opens it once each')
    await page.context().close()
  },
  async 'states'() {
    for (const theme of ['light', 'dark']) for (const [scenario, words] of [['loading', 'No data yet'], ['cli-error', "Can't read Orca's data"], ['orca-down', "Orca doesn't seem to be running"], ['worker-down', "Can't reach the Fleet Flow worker"]]) {
      const page = await browser.newPage({ viewport: { width: 320, height: 500 } })
      page.on('pageerror', (e) => say(false, `${scenario}: page error`, e.stack))
      await page.goto(`http://127.0.0.1:${port}/dev/frame.html?scenario=${scenario}&theme=${theme}`)
      await page.waitForFunction((w) => document.querySelector('#screen h2')?.textContent === w, words)
      const got = await page.evaluate(() => ({ bar: document.getElementById('top').checkVisibility(), card: getComputedStyle(document.getElementById('screen')).borderRadius, wide: document.documentElement.scrollWidth }))
      say(!got.bar && got.card === '14px' && got.wide <= 320, `states: ${scenario} ${theme} is a card of the same look`, JSON.stringify(got))
      await page.close()
    }
    const part = await browser.newPage({ viewport: { width: 394, height: 600 } })
    await part.goto(`http://127.0.0.1:${port}/dev/frame.html?scenario=partial&debug=1`)
    await part.waitForSelector('#banner:not([hidden])')
    say((await part.evaluate(() => getComputedStyle(document.getElementById('banner')).position)) === 'absolute', 'states: a warning floats and pushes nothing')
    await part.close()
  },
  async 'reduced motion and a hidden page'() {
    const page = await open('still', '&run=2&asks=3', { reducedMotion: 'reduce' })
    say((await page.evaluate(() => document.getAnimations().length)) === 0, 'still: nothing moves under reduced motion')
    await page.context().close()
    const hidden = await open('hidden', '&run=2&asks=3')
    await hidden.evaluate(() => {
      Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => 'hidden' })
      document.dispatchEvent(new Event('visibilitychange'))
    })
    await more(hidden, { asks: 6 })
    await sleep(400)
    say((await hidden.locator('.b-ask').count()) === 3 && (await hidden.evaluate(() => document.getAnimations().every((a) => a.playState === 'paused'))), 'hidden: no drawing, no reading, no motion')
    await hidden.evaluate(() => {
      Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => 'visible' })
      document.dispatchEvent(new Event('visibilitychange'))
    })
    await sleep(900)
    say((await hidden.locator('.b-ask').count()) === 6, 'hidden: it catches up when it is shown')
    await hidden.context().close()
  }
}

const server = async (change) => (await fetch(`http://127.0.0.1:${live}/sample${change ? `?set=${encodeURIComponent(JSON.stringify(change))}` : ''}`)).json()
const settled = (page, text) => page.waitForFunction((t) => document.querySelector('.b-ask, .ask')?.closest('body').innerText.includes(t), text, { timeout: 12000 }).then(() => true, () => false)
const twoPages = {
  async 'one worker, two pages'() {
    await server({ run: 5, asks: 3, twin: true, stop: true })
    await sleep(6500)
    const side = await open('live side', '', { data: 'live' })
    const start = (await server()).calls['bot item show']
    await sleep(6000)
    say((await server()).calls['bot item show'] === start && !(await server()).calls['agent read'], 'live: questions are read once, and the sidebar reads no conversation', JSON.stringify((await server()).calls))
    const board = await open('live board', '', { data: 'live', surface: 'editor', width: 1049 })
    await sleep(3000)
    const same = async (when) => {
      const [a, b] = [await huesOf(side), await huesOf(board)]
      say(agree(a, b, 5), `live: both pages have the same colours ${when}`, JSON.stringify([a, b]))
      const bars = await Promise.all([side, board].map((p) => p.evaluate(() => [...document.querySelectorAll('.b-count b')].map((e) => e.textContent).join())))
      say(bars[0] === bars[1], `live: both pages have the same numbers ${when}`, bars.join(' / '))
    }
    await same('at first')
    await side.reload()
    await side.waitForFunction(() => globalThis.fleet && !globalThis.fleet.opening && globalThis.fleet.model)
    await sleep(500)
    await same('after the sidebar was closed and opened')
    await server({ run: 8 })
    await sleep(7000)
    await same('when more agents run')

    const z = await board.evaluate(() => globalThis.fleet.camera)
    await side.locator('[data-part="run"] .b-title').last().click()
    await sleep(1500)
    say(JSON.stringify(await board.evaluate(() => globalThis.fleet.camera)) !== JSON.stringify(z) && /Shown on the whiteboard/.test(await side.locator('#detail').innerText()), 'live: the first click moves the board')

    const name = await side.locator('.b-ask').first().locator('.b-from span').textContent()
    const there = board.locator('.b-ask', { hasText: name })
    await board.evaluate((id) => globalThis.fleet.focusNode(id), await side.locator('.b-ask [data-open]').first().getAttribute('data-open'))
    await sleep(1600)
    await Promise.all([option(side, 0, 0).click(), there.locator('.ask-option').nth(1).click()])
    say((await side.locator('.ask-undo').count()) === 1 && (await there.locator('.ask-undo').count()) === 1, 'live: both pages count down')
    await sleep(5000)
    const words = [await side.locator('.b-ask').first().innerText(), await there.innerText()].map((t) => /You answered: (.+)/.exec(t)?.[1])
    say((await server()).recorded.length === 1 && words[0] && words[0] === words[1], 'live: one question answered on both pages at once is sent once, and both say the same', JSON.stringify([words, (await server()).recorded]))

    await away(side)
    const second = await side.locator('.b-ask').nth(1).locator('.b-from span').textContent()
    const other = side.locator('.b-ask', { hasText: 'Pick one or more' })
    await sleep(700)
    await other.locator('.ask-option').first().click()
    await other.locator('.ask-all').click()
    await sleep(5500)
    const elsewhere = await board.locator('.b-ask', { hasText: second }).innerText()
    say((await server()).recorded.length === 2 && /You answered/.test(elsewhere), 'live: an answer sent from the sidebar shows on the board', elsewhere)
    await board.context().close()
    const talked = (await server()).calls['agent read']
    await sleep(3000)
    const third = side.locator('.b-ask', { hasText: 'Who gets the report?' })
    await sleep(700)
    for (const n of [0, 3]) await third.locator('.ask-option').nth(n).click()
    await third.locator('.ask-all').click()
    say((await third.locator('.ask-undo').count()) === 1, 'live: a third answer counts down')
    await sleep(1500)
    await side.close()
    await sleep(4000)
    say((await server()).recorded.length === 2, 'live: closing the sidebar in the countdown sends nothing')
    const again = await open('live again', '', { data: 'live', context: await browser.newContext({ viewport: { width: 394, height: 877 } }) })
    const text = await again.locator('.b-ask', { hasText: 'Who gets the report?' }).innerText()
    say(/The whole team/.test(text) && !/Sending|You answered/.test(text), 'live: the question is open when the sidebar opens again', text)
    const last = again.locator('.b-ask', { hasText: 'Who gets the report?' })
    for (const n of [0, 3]) await last.locator('.ask-option').nth(n).click()
    await last.locator('.ask-all').click()
    await sleep(3150)
    await again.close()
    await sleep(1500)
    say((await server()).calls['agent read'] === talked + 1, 'live: with only the sidebar open, sending reads that chat once and nothing else does', `${talked} ${(await server()).calls['agent read']}`)
    const after = await open('live after', '', { data: 'live', context: await browser.newContext({ viewport: { width: 394, height: 877 } }) })
    say((await server()).recorded.length === 3 && /You answered: The whole team/.test(await after.evaluate(() => document.body.innerText)), 'live: closed after the countdown, it was sent and says so')
    await after.close()
  }
}

const cases = ['&run=0&asks=0', '&run=1&asks=1', '&run=3&asks=3&twin', '&run=8&asks=6&twin&stop&long&story&many', '&run=3&asks=0&bare&many']
const jobs = [320, 394, 560, 800].flatMap((width) => ['light', 'dark'].flatMap((theme) => cases.map((query) => [`look ${width} ${theme} ${query}`, () => look(query, width, theme)])))
jobs.unshift(...Object.entries(twoPages), ...Object.entries(flows))
const queue = jobs.filter(([name]) => name.includes(only))
await Promise.all(Array.from({ length: 5 }, async () => {
  for (let job = queue.shift(); job; job = queue.shift()) await job[1]().catch((e) => say(false, job[0], e.stack))
}))
await browser.close()
worker.kill()
console.log(`${passed} passed, ${failed} failed`)
process.exitCode = failed ? 1 : 0
