import { entryOf, scriptOf, withDocument } from './host.js'
import { makeTalks } from '../src/core/talks.js'
import { makeCollector } from '../src/core/collector.js'
import { makeAnswers } from '../src/core/answers.js'
import { makeSays } from '../src/core/says.js'
import { makeNotes } from '../src/core/notes.js'
import { answer, boardCli, fakeCli, pictureCli } from '../test/fixtures.js'

const params = new URL(location.href).searchParams
const scenario = params.get('scenario') ?? 'busy'
const asEditor = params.get('surface') === 'editor'
document.documentElement.className = params.get('theme') === 'dark' ? 'dark' : 'light'

const live = params.get('data') === 'live'
const NOW = Date.now()
const crowd = scenario === 'crowd'
const sharedItem = scenario === 'shared'
const asks = scenario === 'asks'
const variants = [{}, { checkoutWorking: false }, { checkoutWorking: false, homeNeedsYou: false, extraItem: true }, { extraItem: true }].map((v) => ({ crowd: crowd || asks, sharedItem, asks, ...v }))
let step = 0
const shape = { run: Number(params.get('run') ?? 3), asks: Number(params.get('asks') ?? 3), twin: params.has('twin'), two: params.has('two'), long: params.has('long'), old: Number(params.get('old') ?? 0), lost: params.has('lost'), bare: params.has('bare'), stop: params.has('stop'), story: params.has('story'), many: params.has('many') ? 45 : 0, wait: Number(params.get('wait') ?? 0) }
const boardOf = params.has('picture') ? pictureCli : boardCli
let cli = scenario === 'board' ? boardOf({ now: NOW, ...shape }) : fakeCli({ now: NOW, ...(scenario === 'calm' ? variants[2] : variants[0]) })
const fail =
  scenario === 'cli-error'
    ? { 'worktree ps': 'timeout', 'bot list': 'timeout' }
    : scenario === 'orca-down'
      ? Object.fromEntries(['worktree ps', 'bot list', 'bot chats', 'bot item', 'orchestration inbox', 'orchestration run-list'].map((k) => [k, 'runtime_unavailable']))
      : scenario === 'partial'
        ? { 'orchestration inbox': 'timeout' }
        : {}
const slow = Number(params.get('slow') ?? 0)
let askedAt = 0
let loading = Number(params.get('load') ?? 0)
const recorded = []
const asked = {}
globalThis.preview = { get cli() { return cli }, refresh: () => refresh(), recorded, asked, opened: [], opens: [], outcome: params.get('send') ?? 'ok', busy: params.has('busy'), set: (more) => ((cli = boardOf({ now: NOW, ...shape, ...more })), refresh()) }
const pause = (ms) => new Promise((resolve) => setTimeout(resolve, ms))
const run = async ({ args }) => {
  if (args[0] === 'agent' && args[1] === 'send') {
    recorded.push(args)
    await pause(300)
    if (globalThis.preview.outcome === 'unsure') return { ok: false, code: 'runtime_timeout', requestId: '0a1b2c3d-0000-4000-8000-0000000000ff' }
    if (globalThis.preview.outcome === 'failed') return { ok: false, code: 'agent_unavailable' }
  }
  const code = Object.entries(fail).find(([start]) => args.join(' ').startsWith(start))?.[1]
  if (code) return { ok: false, code }
  const got = answer(cli, args)
  if (globalThis.preview.busy && args[1] === 'read') return { ok: true, result: { ...got.result, state: 'working' } }
  return got.ok ? { ok: true, result: got.result } : { ok: false, code: got.error.code }
}
const answers = makeAnswers({ run })
const notes = makeNotes({ run })
const says = makeSays({ run })
const itemOf = (id) => collector.build().targets.get(id)?.item ?? null
const collector = makeCollector({ run, now: () => NOW })
const talks = makeTalks({ run })
const listeners = new Set()
const themeListeners = new Set()
const storageListeners = new Set()
const heardBy = (set, fn) => {
  set.add(fn)
  return { dispose: () => set.delete(fn) }
}
const shelf = params.has('shared') ? localStorage : sessionStorage
const under = params.has('shared') ? `ff-${params.get('shared')}:` : 'ff:'
if (params.has('full')) shelf.setItem(`${under}side8.full`, 'true')
const tell = (key) => {
  for (const fn of storageListeners) fn({ key })
}
addEventListener('storage', (event) => event.storageArea === shelf && event.key?.startsWith(under) && tell(event.key.slice(under.length)))
globalThis.preview.ears = () => listeners.size + themeListeners.size + storageListeners.size
let seq = 0
let current = { ...collector.build().snapshot, seq }

async function refresh() {
  if (loading) {
    await collector.round('fast')
    current = { ...collector.build().snapshot, seq: ++seq }
    await pause(loading)
    loading = 0
  }
  await collector.round('full')
  current = { ...collector.build().snapshot, seq: ++seq }
  if (!asEditor) for (const fn of listeners) fn(current)
}

const workerDown = () => Object.assign(new Error('worker is not running'), { code: 'unavailable' })
const fakeOrca = {
  plugin: {
    request: async (name, input) => {
      asked[name] = (asked[name] ?? 0) + 1
      if (scenario === 'worker-down') throw workerDown()
      if (name === 'fleet.hello') {
        const { targets } = collector.build()
        if (params.has('known')) await Promise.all([...targets.values()].filter((t) => t.item?.event).map((t) => answers.show(t.item)))
        return input?.asks === true ? { ...current, asks: answers.known(targets) } : current
      }
      if (name === 'fleet.ping') return { ok: true, seq }
      if (name === 'fleet.shown') return { ok: true }
      if (name === 'fleet.talks') {
        const { targets } = collector.build()
        const wanted = input.cards.map((c) => ({ ...c, session: targets.get(c.id)?.session })).filter((c) => c.session)
        return { talks: await talks.read(wanted, () => 'Helper bot') }
      }
      if (name === 'fleet.ask') {
        if (slow) await pause((askedAt++ % 8) * slow + slow)
        return answers.show(itemOf(input.id), input.reuse === true)
      }
      if (name === 'fleet.notes') return { notes: await notes.read(input.cards.map((id) => ({ id, uid: itemOf(id)?.uid }))) }
      if (name === 'fleet.answer') return answers.answer(itemOf(input.id), input.event, input.picks, input.boot)
      if (name === 'fleet.say') return says.say(collector.build().targets.get(input.id)?.session, input.key, input.text, input.boot)
      if (name === 'fleet.open') {
        console.log('[preview] open', input)
        globalThis.preview.opened.push(input.id)
        globalThis.preview.opens.push(input)
        return { ok: false, reason: `preview_${input.id}` }
      }
      throw Object.assign(new Error('no handler'), { code: 'unknown_method' })
    },
    on: (event, fn) => (event === 'fleet.snapshot' ? heardBy(listeners, fn) : { dispose: () => {} })
  },
  on: (event, fn) => (event === 'theme' ? heardBy(themeListeners, fn) : { dispose: () => {} }),
  storage: {
    get: async (key) => JSON.parse(shelf.getItem(`${under}${key}`) ?? 'null'),
    set: async (key, value) => {
      shelf.setItem(`${under}${key}`, JSON.stringify(value))
      tell(key)
    },
    onDidChange: (fn) => heardBy(storageListeners, fn)
  },
  shell: {
    openExternal: async (url) => {
      console.log('[preview] openExternal', url)
      return { opened: false, reason: 'cancelled' }
    }
  }
}

const code = (value) => Object.assign(new Error(value), { code: value })
function liveOrca() {
  const id = Array.from(crypto.getRandomValues(new Uint8Array(8)), (b) => b.toString(16).padStart(2, '0')).join('')
  const query = `surface=${asEditor ? 'editor' : 'panel'}&id=${id}`
  const heard = new Map()
  const events = new EventSource(`/live/events?${query}`)
  events.onmessage = (message) => {
    const { event, payload } = JSON.parse(message.data)
    for (const fn of heard.get(event) ?? []) fn(payload)
  }
  return {
    ...fakeOrca,
    plugin: {
      request: async (name, input) => {
        const res = await fetch(`/live/request?${query}`, { method: 'POST', headers: { 'content-type': 'application/json', 'x-fleet-preview': '1' }, body: JSON.stringify({ name, input }) }).catch(() => null)
        if (!res || !res.ok) throw code('unavailable')
        const answer = await res.json()
        if (!answer.ok) throw code(answer.code)
        return answer.output
      },
      on: (event, fn) => {
        heard.set(event, [...(heard.get(event) ?? []), fn])
        return { dispose: () => heard.set(event, heard.get(event).filter((other) => other !== fn)) }
      }
    },
    storage: {
      ...fakeOrca.storage,
      get: async (key) => JSON.parse(localStorage.getItem(`ff-live:${key}`) ?? 'null'),
      set: async (key, value) => localStorage.setItem(`ff-live:${key}`, JSON.stringify(value))
    }
  }
}

async function openEntry() {
  const manifest = await (await fetch('../orca-plugin.json')).json()
  const opened = asEditor ? 'editor' : 'panel'
  const url = new URL(`../${entryOf(manifest, opened)}`, location.href)
  const html = await (await fetch(url)).text()
  const page = new DOMParser().parseFromString(html, 'text/html')
  const sheets = [...page.querySelectorAll('link[rel="stylesheet"]')].map((from) => {
    const link = document.createElement('link')
    link.rel = 'stylesheet'
    link.href = new URL(from.getAttribute('href'), url).href
    const loaded = new Promise((resolve, reject) => {
      link.onload = resolve
      link.onerror = reject
    })
    document.head.append(link)
    return loaded
  })
  await Promise.all(sheets)
  for (const script of page.querySelectorAll('script')) script.remove()
  document.body.prepend(...page.body.childNodes)
  globalThis.orca = withDocument(live ? liveOrca() : fakeOrca, manifest, opened)
  const { started } = await import(new URL(scriptOf(html), url).href)
  await started.started
  return started
}

const started = await openEntry()
if (params.get('debug') === '1') Object.defineProperty(globalThis, 'fleet', { get: () => ('view' in started ? started.view : started) })
if (!live && scenario !== 'loading' && scenario !== 'worker-down') void refresh()

addEventListener('message', (event) => {
  if (event.origin !== location.origin) return
  const msg = event.data ?? {}
  if (msg.type === 'theme') {
    document.documentElement.className = msg.theme === 'dark' ? 'dark' : 'light'
    for (const fn of themeListeners) fn({})
  }
  if (msg.type === 'step' && !live) {
    step = (step + 1) % variants.length
    cli = fakeCli({ now: NOW, ...variants[step] })
    void refresh()
  }
})
