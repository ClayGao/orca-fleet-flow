import { join } from 'node:path'
import { pathToFileURL } from 'node:url'

const [port = '4178', shots = ''] = process.argv.slice(2)
if (!process.env.PLAYWRIGHT_CORE) throw new Error('set PLAYWRIGHT_CORE to a playwright-core directory')
const { chromium } = await import(pathToFileURL(join(process.env.PLAYWRIGHT_CORE, 'index.mjs')).href)
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))
let failed = 0
const say = (ok, label, more = '') => {
  if (!ok) failed++
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${label} ${more}`)
}
const browser = await chromium.launch({ headless: true })

async function scene(name, query, run) {
  const page = await browser.newPage({ viewport: { width: 1480, height: 560 } })
  page.on('pageerror', (e) => say(false, `${name}: page error`, e.message))
  await page.goto(`http://127.0.0.1:${port}/dev/ask.html?${query}`)
  await page.waitForSelector('.ask-option')
  await sleep(700)
  const kit = {
    page,
    sent: () => page.evaluate(() => globalThis.preview.recorded),
    phase: (n = 0) => page.evaluate((i) => document.querySelectorAll('.ask')[i].dataset.phase, n),
    spot: async (selector, n = 0) => {
      const b = await page.locator(selector).nth(n).boundingBox()
      return [b.x + b.width / 2, b.y + b.height / 2]
    },
    shot: (part) => shots && page.screenshot({ path: `${shots}-${part}.png` })
  }
  await run(kit)
  await page.close()
}

await Promise.all([
  ...['light', 'dark'].map((theme) =>
    scene(theme, `theme=${theme}&jump=1`, async ({ page, shot }) => {
      const got = await page.evaluate(() => {
        const inside = (e) => {
          const r = e.getBoundingClientRect()
          const h = e.closest('.holder').getBoundingClientRect()
          return r.left >= h.left && r.right <= h.right + 0.5 && r.top >= h.top && r.bottom <= h.bottom + 0.5
        }
        const all = [...document.querySelectorAll('.ask-option, .ask-act')]
        const words = [...document.querySelectorAll('.ask-q, .ask-label')]
        return {
          n: all.length,
          height: Math.min(...all.map((e) => e.getBoundingClientRect().height)),
          px: Math.min(...words.map((e) => parseFloat(getComputedStyle(e).fontSize))),
          seen: [...all, ...words].every((e) => e.checkVisibility() && inside(e))
        }
      })
      say(got.n > 10 && got.height >= 24 && got.px >= 11 && got.seen, `${theme}: every question and option is shown, 11 px text, 24 px high`, JSON.stringify(got))
      await shot(theme)
    })
  ),
  scene('drag', 'items=31', async ({ page, sent, phase, spot }) => {
    const [x, y] = await spot('.ask-option')
    const drag = async (dx, dy) => {
      await page.mouse.move(x, y)
      await page.mouse.down()
      await page.mouse.move(x + dx, y + dy, { steps: 4 })
      await page.mouse.up()
    }
    await drag(30, 0)
    await drag(0, 34)
    await page.mouse.move(x, y)
    await page.mouse.down()
    await page.evaluate(() => (document.getElementById('world').style.transform = 'translate(12px, 6px)'))
    await page.mouse.up()
    say((await phase()) === 'open' && (await sent()).length === 0, 'a drag, another option, or a board moving under the pointer does not answer')
    await page.mouse.move(x + 12, y + 6)
    await page.mouse.down()
    await page.mouse.move(x + 14, y + 7)
    await page.mouse.up()
    say((await phase()) === 'pending', 'a click that moves two pixels answers')
  }),
  scene('undo', 'items=31', async ({ page, sent, phase, spot, shot }) => {
    await page.mouse.dblclick(...(await spot('.ask-option')))
    say((await phase()) === 'pending', 'a double click does not press Undo')
    await shot('sending')
    await sleep(600)
    await page.mouse.click(...(await spot('.ask-undo')))
    await sleep(3400)
    say((await phase()) === 'open' && (await sent()).length === 0, 'Undo within three seconds sends nothing')
    await page.mouse.dblclick(...(await spot('.ask-option')))
    await sleep(3900)
    const args = (await sent())[0] ?? []
    say((await phase()) === 'sent' && (await sent()).length === 1 && args[4].startsWith('--text=Ship today\n'), 'a second double click sends once, with the option text', JSON.stringify(args.slice(4)))
    say((await page.textContent('.ask-status')) === 'You answered: Ship today' && (await page.locator('.holder.waiting').count()) === 0, 'it says what was answered and stops waiting')
    await shot('sent')
  }),
  scene('keys', 'items=31', async ({ page, sent, phase }) => {
    await page.keyboard.press('Tab')
    const ring = await page.evaluate(() => getComputedStyle(document.activeElement).outlineStyle)
    await page.keyboard.press('Tab')
    await page.keyboard.press('Enter')
    say(ring === 'solid' && (await phase()) === 'pending', 'Tab shows the focus and Enter answers')
    await sleep(500)
    await page.keyboard.press('Enter')
    say((await phase()) === 'open', 'the focus is on Undo, and Enter presses it')
    await page.locator('.ask-other').focus()
    await page.keyboard.press('Enter')
    await page.keyboard.type('10 or 0')
    await page.evaluate(() => document.activeElement.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', isComposing: true, bubbles: true, cancelable: true })))
    say((await phase()) === 'open', 'Enter that picks a word in an input method does not send')
    await page.keyboard.press('Enter')
    await sleep(3600)
    say((await sent())[0]?.[4].startsWith('--text=10 or 0\n'), 'typed words are sent as typed')
  }),
  scene('failed', 'items=31&send=failed', async ({ page, sent, phase, spot, shot }) => {
    await page.mouse.click(...(await spot('.ask-option')))
    await sleep(3600)
    say((await phase()) === 'failed' && (await page.locator('.holder.waiting').count()) === 1 && (await sent()).length === 1, 'a refused send says so and keeps waiting', await page.textContent('.ask-status'))
    await shot('failed')
  }),
  scene('unsure', 'items=31&send=unsure', async ({ page, sent, phase, spot, shot }) => {
    await page.mouse.click(...(await spot('.ask-option', 1)))
    await sleep(4000)
    say((await phase()) === 'unsure' && (await page.locator('.holder.waiting').count()) === 1, 'an uncertain send says so and keeps waiting', await page.textContent('.ask-status'))
    await shot('unsure')
    await page.evaluate(() => (globalThis.preview.outcome = 'ok'))
    await page.mouse.click(...(await spot('.ask-act')))
    await sleep(600)
    const all = await sent()
    say((await phase()) === 'sent' && all.length === 2 && all[0][4] === all[1][4] && all[1].includes('--retry-request'), 'Try again uses the same request id and text')
  }),
  scene('changed', 'items=31', async ({ page, sent, phase, spot }) => {
    await page.mouse.click(...(await spot('.ask-option')))
    await page.evaluate(() => (globalThis.preview.cli.botItems.items.find((i) => i.number === 31).question.eventId = 'e99'))
    await sleep(3400)
    say((await phase()) === 'open' && (await sent()).length === 0 && /not sent/.test(await page.textContent('.ask-status')), 'a question that changed in the three seconds gets no answer', await page.textContent('.ask-status'))
  }),
  scene('several', 'items=42', async ({ page, sent, phase, spot }) => {
    await page.mouse.click(...(await spot('.ask-option', 0)))
    say((await phase()) === 'open' && (await page.locator('.ask-all').isDisabled()), 'two questions wait until both are answered')
    await page.mouse.click(...(await spot('.ask-option', 4)))
    await page.mouse.click(...(await spot('.ask-all')))
    await sleep(3600)
    say((await sent()).length === 1 && (await phase()) === 'sent', 'both answers go in one message', JSON.stringify((await sent())[0]?.[4]))
  })
])
await browser.close()
process.exitCode = failed ? 1 : 0
