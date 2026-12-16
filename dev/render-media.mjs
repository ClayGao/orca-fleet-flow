import { mkdirSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

const root = fileURLToPath(new URL('..', import.meta.url))
const out = join(root, 'media')
const port = Number(process.argv[2] ?? 4188)
const base = `http://127.0.0.1:${port}`
const pwDir = process.env.PLAYWRIGHT_CORE
if (!pwDir) throw new Error('set PLAYWRIGHT_CORE to a playwright-core directory')
const { chromium } = await import(pathToFileURL(join(pwDir, 'index.mjs')).href)

const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
const frameUrl = (query) => `${base}/dev/frame.html?${new URLSearchParams(query)}`

const freeze = () => {
  const shift = (((1050 - (performance.now() % 2400)) % 2400) + 2400) % 2400
  const list = document.getAnimations()
  for (const a of list) {
    a.pause()
    a.currentTime = (a.currentTime ?? 0) + shift
  }
  return list.length
}

const boards = [
  { file: 'screenshot-dark.png', query: { theme: 'dark', scenario: 'crowd' }, scale: 1 },
  { file: 'screenshot-light.png', query: { theme: 'light', scenario: 'busy' }, scale: 1, select: '✉ 4' },
  { file: 'cover.png', query: { theme: 'dark', scenario: 'busy' }, scale: 1.25 }
]

const columns = [
  { theme: 'light', scenario: 'busy' },
  { theme: 'dark', scenario: 'busy' },
  { theme: 'dark', scenario: 'crowd' }
]

mkdirSync(out, { recursive: true })
const browser = await chromium.launch({ headless: true })
try {
  const iconPage = await browser.newPage({ viewport: { width: 512, height: 512 } })
  await iconPage.goto(`${base}/media/icon.svg`)
  await iconPage.screenshot({ path: join(out, 'icon.png'), omitBackground: true })
  await iconPage.close()
  console.log('icon.png')

  for (const shot of boards) {
    const page = await browser.newPage({ viewport: { width: 1280, height: 800 }, deviceScaleFactor: shot.scale })
    await page.goto(frameUrl(shot.query))
    await page.waitForSelector('#canvas .card')
    await sleep(800)
    if (shot.select) {
      await page.locator('.msgbtn', { hasText: shot.select }).first().click()
      await page.mouse.move(1279, 799)
      await sleep(400)
    }
    const frozen = await page.evaluate(freeze)
    await page.screenshot({ path: join(out, shot.file) })
    await page.close()
    console.log(`${shot.file} (${frozen} animations paused)`)
  }

  const page = await browser.newPage({ viewport: { width: 1280, height: 800 } })
  const frames = columns.map((c) => `<iframe src="${frameUrl(c)}" width="420" height="800" style="border:0;display:block"></iframe>`).join('')
  await page.setContent(`<!doctype html><body style="margin:0;display:flex;gap:10px;background:#8a8f98">${frames}</body>`)
  const children = page.frames().filter((f) => f !== page.mainFrame())
  for (const f of children) await f.waitForSelector('#canvas .card')
  await sleep(800)
  let frozen = 0
  for (const f of children) frozen += await f.evaluate(freeze)
  await page.screenshot({ path: join(out, 'screenshot-sidebar.png') })
  await page.close()
  console.log(`screenshot-sidebar.png (${frozen} animations paused)`)
} finally {
  await browser.close()
}
