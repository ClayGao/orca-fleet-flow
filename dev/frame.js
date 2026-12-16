import { startPanel } from '../src/ui/main.js'
import { makeCollector } from '../src/core/collector.js'
import { fakeCli, fakeRun } from '../test/fixtures.js'

const params = new URL(location.href).searchParams
const scenario = params.get('scenario') ?? 'busy'
const asEditor = params.get('surface') === 'editor'
document.documentElement.className = params.get('theme') === 'dark' ? 'dark' : 'light'

const NOW = Date.now()
const crowd = scenario === 'crowd'
const variants = [{ crowd }, { crowd, checkoutWorking: false }, { crowd, checkoutWorking: false, homeNeedsYou: false, extraItem: true }, { crowd, extraItem: true }]
let step = 0
let cli = fakeCli({ now: NOW, ...(scenario === 'calm' ? variants[2] : variants[0]) })
const fail =
  scenario === 'cli-error'
    ? { 'worktree ps': 'timeout', 'bot list': 'timeout' }
    : scenario === 'orca-down'
      ? Object.fromEntries(['worktree ps', 'bot list', 'bot chats', 'bot item', 'orchestration inbox', 'orchestration run-list'].map((k) => [k, 'runtime_unavailable']))
      : scenario === 'partial'
        ? { 'orchestration inbox': 'timeout' }
        : {}
const collector = makeCollector({ run: fakeRun(() => cli, { fail }), now: () => NOW })
const listeners = []
const themeListeners = []
let seq = 0
let current = { ...collector.build().snapshot, seq }

async function refresh() {
  await collector.round('full')
  current = { ...collector.build().snapshot, seq: ++seq }
  if (!asEditor) for (const fn of listeners) fn(current)
}

const workerDown = () => Object.assign(new Error('worker is not running'), { code: 'unavailable' })
const orca = {
  plugin: {
    request: async (name, input) => {
      if (scenario === 'worker-down') throw workerDown()
      if (name === 'fleet.hello') return current
      if (name === 'fleet.ping') return { ok: true, seq }
      if (name === 'fleet.open') {
        console.log('[preview] open', input)
        return { ok: false, reason: `preview_${input.id}` }
      }
      throw Object.assign(new Error('no handler'), { code: 'unknown_method' })
    },
    on: (event, fn) => event === 'fleet.snapshot' && listeners.push(fn)
  },
  on: (event, fn) => event === 'theme' && themeListeners.push(fn),
  storage: {
    get: async (key) => JSON.parse(sessionStorage.getItem(`ff:${key}`) ?? 'null'),
    set: async (key, value) => sessionStorage.setItem(`ff:${key}`, JSON.stringify(value))
  },
  shell: {
    openExternal: async (url) => {
      console.log('[preview] openExternal', url)
      return { opened: false, reason: 'cancelled' }
    }
  }
}

if (asEditor) {
  (orca).document = { get: async () => ({ kind: 'text', text: '{}', version: 1 }) }
  document.documentElement.dataset.surface = 'editor'
}
startPanel(orca, asEditor ? { pingMs: 1500 } : {})
if (scenario !== 'loading' && scenario !== 'worker-down') void refresh()

addEventListener('message', (event) => {
  if (event.origin !== location.origin) return
  const msg = event.data ?? {}
  if (msg.type === 'theme') {
    document.documentElement.className = msg.theme === 'dark' ? 'dark' : 'light'
    for (const fn of themeListeners) fn({})
  }
  if (msg.type === 'step') {
    step = (step + 1) % variants.length
    cli = fakeCli({ now: NOW, ...variants[step] })
    void refresh()
  }
})
