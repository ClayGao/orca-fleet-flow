import { mkdirSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

const root = fileURLToPath(new URL('..', import.meta.url))
const port = Number(process.argv[2] ?? 4188)
const only = process.argv[3] ?? ''
const base = `http://127.0.0.1:${port}`
const pwDir = process.env.PLAYWRIGHT_CORE
if (!pwDir) throw new Error('set PLAYWRIGHT_CORE to a playwright-core directory')
const { chromium } = await import(pathToFileURL(join(pwDir, 'index.mjs')).href)

const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
const frameUrl = (query) => `${base}/dev/frame.html?${new URLSearchParams(query)}`
const board = (theme, more = {}) => frameUrl({ surface: 'editor', scenario: 'board', picture: '', theme, run: 4, asks: 2, ...more })

const side = (theme, more = {}) => frameUrl({ scenario: 'board', picture: '', theme, run: 4, asks: 2, ...more })

const freeze = () => {
  const shift = (((1050 - (performance.now() % 2400)) % 2400) + 2400) % 2400
  for (const a of document.getAnimations()) {
    a.pause()
    a.currentTime = a.animationName === 'b-ask' ? 0 : (a.currentTime ?? 0) + shift
  }
}

const press = async (page) => {
  await page.locator('.b-ask .ask-option').first().click()
  await sleep(900)
}
const follow = async (page) => {
  await page.getByText('Activity', { exact: true }).first().click()
  await sleep(2000)
  await page.mouse.move(648, 780)
  for (let i = 0; i < 12; i++) {
    const box = await page.locator('.b-tile', { hasText: 'In progress' }).first().boundingBox()
    await page.mouse.wheel(box.x - 52, box.y - 56)
    await sleep(200)
  }
  await sleep(3000)
}
const unfold = async (page) => {
  await page.locator('.s-repo').first().click()
  await page.evaluate(() => (document.getElementById('scroller').scrollTop = 1e6))
  await sleep(400)
}
const drawn = { board: '.b-tile', sidebar: '.s-list .b-frame', state: '#app', preview: 'iframe' }

const shots = [
  { file: 'media/cover.png', url: board('dark'), size: [1440, 900], scale: 1600 / 1440 },
  { file: 'media/screenshot-light.png', url: board('light'), size: [1440, 900], scale: 1.5 },
  { file: 'media/screenshot-dark.png', url: board('dark', { asks: 0 }), size: [1296, 810], scale: 2160 / 1296, act: follow },
  { file: 'docs/shots/board-641-light.png', url: board('light'), size: [641, 782], scale: 1.2 },
  { file: 'docs/shots/board-641-dark.png', url: board('dark'), size: [641, 782], scale: 1.2 },
  { file: 'docs/shots/board-answer-light.png', url: board('light'), size: [641, 420], scale: 1.5, act: press },
  { file: 'docs/shots/side-394-light.png', url: side('light'), size: [394, 900], scale: 1.5, kind: 'sidebar' },
  { file: 'docs/shots/side-394-dark-quiet.png', url: side('dark', { run: 2, asks: 1 }), size: [394, 900], scale: 1.5, kind: 'sidebar', act: unfold },
  { file: 'docs/shots/side-800-dark.png', url: side('dark', { run: 5, asks: 3 }), size: [800, 760], scale: 1.5, kind: 'sidebar' },
  { file: 'docs/shots/dark-orca-down.png', url: frameUrl({ theme: 'dark', scenario: 'orca-down' }), size: [420, 360], kind: 'state' },
  { file: 'docs/shots/preview-page.png', url: `${base}/dev/preview.html`, size: [1440, 900], kind: 'preview' }
]

const columns = [side('light', { asks: 1 }), side('dark', { asks: 1 }), side('light', { asks: 4 })]

for (const dir of ['media', 'docs/shots']) mkdirSync(join(root, dir), { recursive: true })
const browser = await chromium.launch({ headless: true })

async function shoot({ file, url, size: [width, height], scale = 1, kind = 'board', act }) {
  const page = await browser.newPage({ viewport: { width, height }, deviceScaleFactor: scale })
  await page.goto(url)
  await page.waitForSelector(drawn[kind])
  await sleep(kind === 'board' ? 3000 : 1000)
  if (act) await act(page)
  for (const frame of page.frames()) await frame.evaluate(freeze)
  await page.screenshot({ path: join(root, file) })
  if (process.env.TEXTS) for (const frame of page.frames()) console.log(await frame.evaluate(() => document.body.innerText))
  await page.close()
  console.log(file)
}

async function icon() {
  const page = await browser.newPage({ viewport: { width: 512, height: 512 } })
  await page.goto(`${base}/media/icon.svg`)
  await page.screenshot({ path: join(root, 'media/icon.png'), omitBackground: true })
  await page.close()
  console.log('media/icon.png')
}

async function full() {
  const views = [[394, side('light', { full: '' })], [800, side('dark', { full: '', run: 3 })]]
  const page = await browser.newPage({ viewport: { width: 1204, height: 760 }, deviceScaleFactor: 1.25 })
  await page.goto(`${base}/dev/preview.html`)
  await page.setContent(`<!doctype html><body style="margin:0;display:flex;gap:10px;background:#8a8f98">${views.map(([w, src]) => `<iframe src="${src}" width="${w}" height="760" style="border:0;display:block"></iframe>`).join('')}</body>`)
  const children = page.frames().filter((f) => f !== page.mainFrame())
  for (const f of children) await f.waitForSelector(drawn.board)
  await sleep(3000)
  for (const f of children) await f.evaluate(freeze)
  await page.screenshot({ path: join(root, 'docs/shots/side-full.png') })
  await page.close()
  console.log('docs/shots/side-full.png')
}

async function sidebars() {
  const page = await browser.newPage({ viewport: { width: 1280, height: 800 } })
  const frames = columns.map((c) => `<iframe src="${c}" width="420" height="800" style="border:0;display:block"></iframe>`).join('')
  await page.goto(`${base}/dev/preview.html`)
  await page.setContent(`<!doctype html><body style="margin:0;display:flex;gap:10px;background:#8a8f98">${frames}</body>`)
  const children = page.frames().filter((f) => f !== page.mainFrame())
  for (const f of children) await f.waitForSelector(drawn.sidebar)
  await sleep(1000)
  for (const f of children) await f.evaluate(freeze)
  await page.screenshot({ path: join(root, 'media/screenshot-sidebar.png') })
  await page.close()
  console.log('media/screenshot-sidebar.png')
}

try {
  if ('media/icon.png'.includes(only)) await icon()
  if ('media/screenshot-sidebar.png'.includes(only)) await sidebars()
  if ('docs/shots/side-full.png'.includes(only)) await full()
  await Promise.all(shots.filter((shot) => shot.file.includes(only)).map(shoot))
} finally {
  await browser.close()
}
