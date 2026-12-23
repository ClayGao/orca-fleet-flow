import { join } from 'node:path'
import { pathToFileURL } from 'node:url'

const [port = '4178', shots = ''] = process.argv.slice(2)
if (!process.env.PLAYWRIGHT_CORE) throw new Error('set PLAYWRIGHT_CORE to a playwright-core directory')
const { chromium } = await import(pathToFileURL(join(process.env.PLAYWRIGHT_CORE, 'index.mjs')).href)
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))
let failed = 0
let passed = 0
const say = (ok, label, more = '') => {
  if (ok) passed++
  else failed++
  if (!ok || process.env.LOUD) console.log(`${ok ? 'ok  ' : 'FAIL'} ${label} ${ok ? '' : JSON.stringify(more)}`)
}

const state = () => {
  const live = [...document.querySelectorAll('.b-live')]
  const items = [...document.querySelectorAll('.b-tile.b-item')]
  const seen = (e) => Boolean(e) && e.checkVisibility()
  return {
    cards: live.length,
    folded: live.filter((c) => c.classList.contains('folded')).length,
    open: live.filter((c) => c.classList.contains('open')).length,
    kept: live.filter((c) => c.classList.contains('kept')).length,
    talkShown: live.filter((c) => seen(c.querySelector('.talk'))).length,
    items: items.length,
    itemsFolded: items.filter((c) => c.classList.contains('folded')).length,
    itemText: items.filter((c) => seen(c.querySelector('.b-note, .b-wait'))).length,
    menu: seen(document.querySelector('.b-menu')),
    rows: [...document.querySelectorAll('.b-menu .b-mi')].map((b) => b.textContent),
    said: document.getElementById('detail')?.textContent ?? ''
  }
}

async function open(browser, { width, height, theme }) {
  const context = await browser.newContext({ viewport: { width, height }, deviceScaleFactor: 1 })
  const page = await context.newPage()
  const errors = []
  page.on('pageerror', (e) => errors.push(String(e)))
  await page.goto(`http://127.0.0.1:${port}/dev/frame.html?surface=editor&data=sample&scenario=board&theme=${theme}&debug=1`)
  await page.waitForFunction(() => globalThis.fleet?.model && document.querySelectorAll('.b-live').length > 1, null, { timeout: 15000 })
  await sleep(2400)
  return { context, page, errors }
}

const browser = await chromium.launch()
try {
  for (const size of [{ width: 1440, height: 900, theme: 'light' }, { width: 641, height: 782, theme: 'dark' }]) {
    const name = `${size.width} ${size.theme}`
    const { context, page, errors } = await open(browser, size)
    const bar = await page.evaluate(() => {
      const zoom = document.querySelector('.b-zoom').getBoundingClientRect()
      const right = document.querySelector('.b-right').getBoundingClientRect()
      const side = document.querySelector('.b-activity')
      const sideBox = side.checkVisibility() ? side.getBoundingClientRect() : null
      const btns = [...document.querySelectorAll('.b-zoom .b-all')].map((b) => b.getBoundingClientRect())
      return { fits: zoom.right <= innerWidth - 8 && zoom.bottom <= innerHeight, clear: !sideBox || zoom.top >= sideBox.bottom || zoom.left >= sideBox.right || zoom.bottom <= sideBox.top, overRight: !(zoom.right < right.left || zoom.top > right.bottom), btns: btns.length, oneLine: btns.every((b) => b.height <= 28) }
    })
    say(bar.btns === 2 && bar.fits && bar.oneLine && !bar.overRight, `${name}: Collapse all and Expand all fit in the bottom bar`, bar)

    const start = await page.evaluate(state)
    say(start.folded === 0 && start.talkShown === start.cards, `${name}: every card starts open`, start)

    await page.locator('.b-zoom .b-all', { hasText: 'Collapse all' }).click()
    await sleep(700)
    let s = await page.evaluate(state)
    say(s.folded === s.cards && s.talkShown === 0 && s.itemsFolded === s.items && s.itemText === 0, `${name}: Collapse all leaves only titles`, s)
    say(/^Collapsed \d+ cards/.test(s.said), `${name}: Collapse all says how many`, s.said)
    const clash = await page.evaluate(() => {
      const a = document.getElementById('detail').getBoundingClientRect()
      return [...document.querySelectorAll('.b-bar')].some((e) => {
        const b = e.getBoundingClientRect()
        return a.width && a.left < b.right && a.right > b.left && a.top < b.bottom && a.bottom > b.top
      })
    })
    say(!clash, `${name}: the message does not cover a toolbar`)

    const first = page.locator('.b-live').first()
    await first.hover()
    await first.locator('.b-keep').click()
    await sleep(500)
    s = await page.evaluate(state)
    say(s.kept === 1 && s.folded === s.cards - 1 && s.talkShown === 1, `${name}: Keep open unfolds the card`, s)
    say(await first.locator('.b-fold').isHidden(), `${name}: a kept card hides its fold button`)
    await page.locator('.b-zoom .b-all', { hasText: 'Collapse all' }).click()
    await sleep(500)
    s = await page.evaluate(state)
    say(s.kept === 1 && s.folded === s.cards - 1 && /1 kept open/.test(s.said), `${name}: Collapse all skips the kept card`, s)
    const input = first.locator('.say-input')
    if (await input.count()) {
      await input.click()
      await page.keyboard.press('Tab')
      await page.mouse.click(5, size.height / 2)
      await sleep(500)
      say(await first.evaluate((c) => !c.classList.contains('folded') && c.querySelector('.talk').checkVisibility()), `${name}: leaving the text box keeps a kept card open`)
    }

    await page.reload()
    await page.waitForFunction(() => globalThis.fleet?.model && document.querySelectorAll('.b-live').length > 1, null, { timeout: 15000 })
    await sleep(2400)
    s = await page.evaluate(state)
    say(s.kept === 1 && s.folded === s.cards - 1, `${name}: folded and kept cards come back after a reload`, s)

    await page.locator('.b-zoom .b-all', { hasText: 'Expand all' }).click()
    await sleep(700)
    s = await page.evaluate(state)
    say(s.folded === 0 && s.itemsFolded === 0 && s.talkShown === s.cards && s.itemText === s.items && JSON.stringify({ ...s, said: '', menu: false, rows: [] }) === JSON.stringify({ ...start, kept: 1, said: '', menu: false, rows: [] }), `${name}: Expand all undoes Collapse all`, { start, s })

    await page.evaluate(() => fleet.focusNode([...document.querySelectorAll('.b-live')].find((c) => !c.classList.contains('kept')).dataset.id))
    await sleep(900)
    await page.keyboard.press('Escape')
    await sleep(600)
    await page.evaluate(() => fleet.focusNode([...document.querySelectorAll('.b-live')].find((c) => !c.classList.contains('kept')).dataset.id))
    await sleep(900)
    const pick = await page.evaluate(() => {
      const bars = [...document.querySelectorAll('.b-bar, .b-activity, #top')].map((e) => e.getBoundingClientRect())
      return [...document.querySelectorAll('.b-live')].findIndex((c) => {
        if (c.classList.contains('kept')) return false
        const r = c.querySelector('header').getBoundingClientRect()
        return r.top >= 0 && r.left >= 0 && r.bottom <= innerHeight && r.right <= innerWidth && !bars.some((b) => r.left < b.right && r.right > b.left && r.top < b.bottom && r.bottom > b.top)
      })
    })
    say(pick >= 0, `${name}: a card title is in view`)
    const second = page.locator('.b-live').nth(Math.max(0, pick))
    await second.locator('.b-fold').click()
    await sleep(400)
    say(await second.evaluate((c) => c.classList.contains('folded') && !c.querySelector('.talk').checkVisibility()), `${name}: the ▾ button folds one card`)
    await second.locator('.b-fold').click()
    await sleep(400)
    say(await second.evaluate((c) => !c.classList.contains('folded')), `${name}: the ▸ button opens it again`)

    const head = await second.locator('header').boundingBox()
    const box = { x: head.x + head.width * 0.55, y: head.y, width: 1, height: head.height }
    await page.mouse.click(box.x, box.y + box.height / 2, { button: 'right' })
    await sleep(200)
    s = await page.evaluate(state)
    say(s.menu && s.rows[0] === 'Keep open' && s.rows.includes('Collapse') && s.rows.includes('Go to this card') && s.rows.includes('Expand all'), `${name}: right-click on a card shows its menu`, s.rows)
    const inView = await page.evaluate(() => {
      const r = document.querySelector('.b-menu').getBoundingClientRect()
      return r.left >= 0 && r.top >= 0 && r.right <= innerWidth && r.bottom <= innerHeight
    })
    say(inView, `${name}: the menu stays inside the window`)
    if (shots) await page.screenshot({ path: join(shots, `menu-card-${size.width}-${size.theme}.png`) })
    await page.keyboard.press('ArrowDown')
    const focused = await page.evaluate(() => document.activeElement?.textContent)
    say(focused === s.rows[1], `${name}: arrow keys move through the menu`, focused)
    const cam = await page.evaluate(() => ({ ...fleet.camera }))
    await page.keyboard.press('Escape')
    await sleep(200)
    const after = await page.evaluate(() => ({ menu: document.querySelector('.b-menu').checkVisibility(), cam: { ...fleet.camera } }))
    say(!after.menu && JSON.stringify(after.cam) === JSON.stringify(cam), `${name}: Esc closes the menu and nothing else`, after)

    await page.mouse.click(box.x, box.y + box.height / 2, { button: 'right' })
    await sleep(200)
    await page.locator('.b-menu .b-mi', { hasText: 'Keep open' }).click()
    await sleep(400)
    say(await second.evaluate((c) => c.classList.contains('kept')), `${name}: Keep open in the menu pins the card`)
    await page.mouse.click(box.x, box.y + box.height / 2, { button: 'right' })
    await sleep(200)
    say(await page.evaluate(() => document.querySelector('.b-menu .b-mi')?.getAttribute('aria-checked')) === 'true', `${name}: the menu shows a check on Keep open`)
    await page.mouse.click(4, size.height / 2)
    await sleep(200)
    say(!(await page.evaluate(state)).menu, `${name}: a click outside closes the menu`)

    const empty = await page.evaluate(() => {
      for (let y = 80; y < innerHeight - 80; y += 20) for (let x = innerWidth - 40; x > 240; x -= 20) {
        const e = document.elementFromPoint(x, y)
        if (e && e.closest('.b-port') && !e.closest('[data-tile]') && !e.closest('.b-bar, .b-activity')) return { x, y }
      }
      return null
    })
    if (empty) {
      await page.mouse.click(empty.x, empty.y, { button: 'right' })
      await sleep(200)
      s = await page.evaluate(state)
      say(s.menu && s.rows.join('|') === 'Expand all|Collapse all|See all|Tidy up|' + (s.rows[4] ?? ''), `${name}: right-click on the background shows the board menu`, s.rows)
      await page.locator('.b-menu .b-mi', { hasText: 'Collapse all' }).click()
      await sleep(500)
      s = await page.evaluate(state)
      say(s.folded === s.cards - s.kept && s.kept === 2, `${name}: Collapse all from the menu`, s)
      if (shots) await page.screenshot({ path: join(shots, `collapsed-${size.width}-${size.theme}.png`) })
    } else say(false, `${name}: found an empty spot to right-click`)

    const text = page.locator('.b-live.kept .say-input').first()
    if (await text.count()) {
      const native = await text.evaluate((e) => {
        const ev = new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: 10, clientY: 10 })
        e.dispatchEvent(ev)
        return !ev.defaultPrevented && !document.querySelector('.b-menu').checkVisibility()
      })
      say(native, `${name}: right-click in a text box keeps the browser menu`)
    }

    const tile = page.locator('.b-tile.b-item').first()
    if (await tile.count()) {
      await page.evaluate(() => fleet.focusNode(document.querySelector('.b-tile.b-item').dataset.tile))
      await sleep(900)
      const id = await tile.getAttribute('data-tile')
      const where = () => page.evaluate((t) => ({ spot: fleet.spots.get(t), pinned: fleet.pins.has(t) }), id)
      const before = await where()
      const t0 = await tile.boundingBox()
      const drag = async (ctrl) => {
        if (ctrl) await page.keyboard.down('Control')
        await page.mouse.move(t0.x + t0.width * 0.6, t0.y + t0.height * 0.8)
        await page.mouse.down()
        await page.mouse.move(t0.x + t0.width * 0.6 + 90, t0.y + t0.height * 0.8 + 50, { steps: 6 })
        await page.mouse.up()
        if (ctrl) await page.keyboard.up('Control')
        await sleep(300)
        if ((await page.evaluate(state)).menu) await page.keyboard.press('Escape')
        return where()
      }
      const after = await drag(true)
      say(!after.pinned && after.spot.x === before.spot.x && after.spot.y === before.spot.y, `${name}: Ctrl+drag does not move a card`, { before, after })
      const moved = await drag(false)
      say(moved.pinned && (moved.spot.x !== before.spot.x || moved.spot.y !== before.spot.y), `${name}: the same drag without Ctrl moves the card`, { before, moved })
      await page.locator('.b-right button', { hasText: 'Undo' }).click()
      await sleep(400)
    }

    await page.locator('.b-live .b-title').first().focus()
    await page.keyboard.press('Shift+F10')
    await sleep(200)
    s = await page.evaluate(state)
    say(s.menu && s.rows.includes('Keep open') && (await page.evaluate(() => document.activeElement?.classList.contains('b-mi'))), `${name}: Shift+F10 opens the menu with focus in it`, s.rows)
    await page.keyboard.press('Escape')

    if (shots) {
      await page.locator('.b-zoom .b-all', { hasText: 'Expand all' }).click()
      await sleep(700)
      await page.screenshot({ path: join(shots, `expanded-${size.width}-${size.theme}.png`) })
    }
    say(errors.length === 0, `${name}: no page errors`, errors)
    await context.close()
  }
} finally {
  await browser.close()
}
console.log(`${passed} ok, ${failed} failed`)
process.exitCode = failed ? 1 : 0
