import { readFileSync, appendFileSync } from 'node:fs'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'

const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

const args = process.argv.slice(2)
const flags = Object.fromEntries(args.filter((a) => a.startsWith('--')).map((a) => a.slice(2).split('=')))
const plain = args.filter((a) => !a.startsWith('--'))
const port = Number(plain[0] ?? 4187)
const cases = plain.length > 1 ? plain.slice(1) : ['crowd:420x877:light', 'crowd:1000x760:light', 'busy:420x877:light', 'busy:1000x760:light', 'crowd:420x877:dark', 'crowd:1000x760:dark', 'busy:420x877:dark', 'busy:1000x760:dark']
const css = flags.css ? readFileSync(flags.css, 'utf8') : ''
const js = flags.js ? readFileSync(flags.js, 'utf8') : ''
const pwDir = process.env.PLAYWRIGHT_CORE
if (!pwDir) throw new Error('set PLAYWRIGHT_CORE to a playwright-core directory')
const { chromium } = await import(pathToFileURL(join(pwDir, 'index.mjs')).href)

const pageAnimations = () => {
  const costly = ['boxShadow', 'strokeDashoffset', 'filter', 'backgroundPosition']
  const list = document.getAnimations()
  const props = {}
  let costlyLoops = 0
  for (const a of list) {
    const effect = (a.effect)
    const names = new Set()
    for (const k of effect?.getKeyframes?.() ?? []) for (const p of Object.keys(k)) if (!['offset', 'easing', 'composite', 'computedOffset'].includes(p)) names.add(p)
    if (a instanceof CSSTransition) names.add(`transition:${a.transitionProperty}`)
    for (const p of names) props[p] = (props[p] ?? 0) + 1
    if (effect?.getTiming().iterations === Infinity && costly.some((p) => names.has(p))) costlyLoops++
  }
  return {
    visibility: document.visibilityState,
    count: list.length,
    running: list.filter((a) => a.playState === 'running').length,
    infinite: list.filter((a) => a.effect?.getTiming().iterations === Infinity).length,
    costlyLoops,
    props,
    rootClass: document.documentElement.className
  }
}

const frameRate = () =>
  new Promise((resolve) => {
    let n = 0
    const start = performance.now()
    const tick = () => (performance.now() - start < 1000 ? (n++, requestAnimationFrame(tick)) : resolve(n))
    requestAnimationFrame(tick)
  })

const fakeVisibility = (state) => {
  Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => state })
  Object.defineProperty(document, 'hidden', { configurable: true, get: () => state === 'hidden' })
  document.dispatchEvent(new Event('visibilitychange'))
}

const metric = (m, name) => m.metrics.find((x) => x.name === name)?.value ?? 0

const browser = await chromium.launch({ headless: true })
const system = await browser.newBrowserCDPSession()
const cpu = async () => (await system.send('SystemInfo.getProcessInfo')).processInfo.reduce((sum, p) => sum + p.cpuTime, 0)
try {
  for (const spec of cases) {
    const [scenario, size = '420x877', theme = 'light', surface = 'panel', more = ''] = spec.split(':')
    const [width, height] = size.split('x').map(Number)
    const context = await browser.newContext({ viewport: { width, height } })
    const page = await context.newPage()
    await page.goto(`http://127.0.0.1:${port}/dev/frame.html?scenario=${scenario}&theme=${theme}${surface === 'editor' ? '&surface=editor' : ''}${more && `&${more}`}`)
    await page.waitForSelector(surface === 'editor' ? '.b-card, .b-tile' : flags.wait ?? (/\bfull\b/.test(more) ? '.b-tile' : '.s-list'))
    if (css) await page.addStyleTag({ content: css })
    if (js) await page.addScriptTag({ content: js })
    await sleep(2000)
    const cdp = await context.newCDPSession(page)
    await cdp.send('Performance.enable')
    const cpuBefore = await cpu()
    const before = await cdp.send('Performance.getMetrics')
    await sleep(5000)
    const after = await cdp.send('Performance.getMetrics')
    const cpuAfter = await cpu()
    const row = {
      label: flags.label ?? '',
      case: spec,
      recalc5s: metric(after, 'RecalcStyleCount') - metric(before, 'RecalcStyleCount'),
      layout5s: metric(after, 'LayoutCount') - metric(before, 'LayoutCount'),
      task5s: +(metric(after, 'TaskDuration') - metric(before, 'TaskDuration')).toFixed(3),
      cpu5s: +(cpuAfter - cpuBefore).toFixed(3),
      anim: await page.evaluate(pageAnimations),
      raf: await page.evaluate(frameRate)
    }
    await page.evaluate(fakeVisibility, 'hidden')
    await sleep(300)
    const hidden = await page.evaluate(pageAnimations)
    await page.evaluate(fakeVisibility, 'visible')
    await sleep(300)
    const shown = await page.evaluate(pageAnimations)
    await page.emulateMedia({ reducedMotion: 'reduce' })
    await sleep(500)
    const reduced = await page.evaluate(() => {
      const moving = [...document.querySelectorAll('*')].filter((e) => ['', '::before', '::after'].some((p) => getComputedStyle(e, p || null).animationName !== 'none'))
      return { animations: document.getAnimations().length, animatedElements: moving.length }
    })
    const line = JSON.stringify({ ...row, hidden: { running: hidden.running, rootClass: hidden.rootClass }, shown: { running: shown.running }, reduced })
    console.log(line)
    if (flags.out) appendFileSync(flags.out, `${line}\n`)
    await context.close()
  }
} finally {
  await browser.close()
}
