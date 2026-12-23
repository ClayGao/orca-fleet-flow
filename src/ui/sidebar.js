import { startPanel } from './main.js'
import { startBoard } from './board.js'
import { byElementId, load, save } from './chrome.js'
import { el, onActivate, svg } from './render.js'

export const FULL_KEY = 'side8.full'

export function startSidebar(orca, options = {}) {
  const html = document.documentElement
  html.dataset.surface = 'panel'
  const app = byElementId('app')
  const blank = [...app.childNodes].map((node) => node.cloneNode(true))
  const memo = { asks: new Map(), says: new Map() }
  let view = null
  let full = false
  let after = null

  const button = el('button', 'b-full')
  button.setAttribute('type', 'button')
  const icon = svg('svg', { viewBox: '0 0 24 24', width: 14, height: 14, 'aria-hidden': 'true' })
  icon.append(svg('path', { d: 'M15 3h6v6M21 3l-7 7M9 21H3v-6M3 21l7-7M21 15v6h-6M21 21l-7-7M3 9V3h6M3 3l7 7' }))
  button.append(icon)
  onActivate(button, () => {
    const held = document.activeElement === button
    show(!full)
    void save(orca, FULL_KEY, full)
    if (held) button.focus({ preventScroll: true })
  })

  function show(on) {
    if (view) {
      after = Promise.all([after, view.stop()])
      app.replaceChildren(...blank.map((node) => node.cloneNode(true)))
    }
    full = on
    const word = on ? 'Back to the list' : 'Full view'
    button.title = word
    button.setAttribute('aria-label', word)
    button.setAttribute('aria-pressed', String(on))
    html.dataset.surface = on ? 'editor' : 'panel'
    html.toggleAttribute('data-full', on)
    const given = { ...options, memo, after, extra: button }
    if (!on) return (view = startPanel(orca, given))
    try {
      return (view = startBoard(orca, { ...given, side: true }))
    } catch (error) {
      console.error('Fleet Flow could not open the full view', error)
      view = null
      app.replaceChildren(...blank.map((node) => node.cloneNode(true)))
      return show(false)
    }
  }

  const started = (async () => {
    const saved = await load(orca, FULL_KEY)
    show(saved === true)
  })()

  return { started, get view() { return view }, get full() { return full } }
}
