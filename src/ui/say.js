import { el } from './render.js'
import { button, onPress } from './ask.js'
import { QUEUED } from './reply.js'

const WHY = {
  asking: 'This agent is waiting for an answer or a permission. Answer that in Orca first',
  agent_unavailable: 'This agent cannot take messages right now',
  runtime_unavailable: 'Orca is not running',
  timeout: 'Orca took too long to answer'
}

export function createSay({ request, open, kept = {}, onOpen = () => {}, onLeave = () => {} }) {
  const root = el('div', 'say')
  const line = el('div', 'say-line')
  const input = el('textarea', 'say-input')
  const send = button('say-send', 'Send')
  const note = el('div', 'say-note')
  note.setAttribute('role', 'status')
  input.rows = 1
  input.maxLength = 20000
  input.placeholder = 'Message this agent…'
  input.setAttribute('aria-label', 'Message this agent')
  line.append(input, send)
  root.append(note, line)
  let gone = false
  kept.draft ??= ''
  kept.at ??= { phase: 'idle', key: '', text: '', boot: undefined }

  function fit() {
    input.style.height = 'auto'
    input.style.height = `${Math.min(input.scrollHeight, 120)}px`
    send.hidden = !input.value.trim()
  }

  function show(text, bad = false, ...buttons) {
    note.replaceChildren(...(text ? [el('span', bad ? 'bad' : '', text)] : []), ...buttons)
    note.hidden = !text
  }
  const act = (text, fn) => {
    const b = button('ask-act', text)
    onPress(b, fn)
    return b
  }

  function working(on) {
    input.readOnly = on
    send.disabled = on
  }

  async function follow(at) {
    working(true)
    show(at.again ? 'Trying again…' : 'Sending…')
    const out = await at.asked
    if (gone || kept.at !== at) return undefined
    working(false)
    at.boot = out?.boot ?? at.boot
    at.asked = null
    if (out?.ok) {
      at.phase = 'sent'
      if (input.value.trim() === at.text) input.value = ''
      changed()
      return show(out.queued ? QUEUED : `Sent: “${at.text}”`)
    }
    if (out?.reason === 'unsure') {
      at.phase = out.canRetry ? 'unsure' : 'doubt'
      return unsure()
    }
    at.phase = 'idle'
    if (out?.reason === 'text_refused') return show('Not sent. Text that starts with / or has hidden characters only works in Orca', true)
    return show(`Not sent. ${WHY[out?.code] ?? `Orca said: ${out?.code ?? 'no answer'}`}`, true, act('Try again', submit), act('Open in Orca', open))
  }

  function unsure() {
    show('Not sure this arrived. Check in Orca before you send it again', true, ...(kept.at.phase === 'unsure' ? [act('Try again', submit)] : []), act('Open in Orca', open))
  }

  function submit() {
    const text = input.value.trim()
    if (!text || kept.at.phase === 'sending') return
    const again = kept.at.phase === 'unsure' && kept.at.text === text
    if (!again) kept.at = { phase: 'idle', key: crypto.randomUUID(), text, boot: undefined }
    const { at } = kept
    at.phase = 'sending'
    at.again = again
    at.asked = Promise.resolve(request('fleet.say', { key: at.key, text: at.text, ...(again ? { boot: at.boot } : {}) })).catch(() => ({ ok: false, reason: 'unsure', canRetry: true }))
    void follow(at)
  }

  function changed() {
    fit()
    kept.draft = input.value
  }

  input.addEventListener('input', changed)
  input.addEventListener('focus', onOpen)
  input.addEventListener('keydown', (ev) => {
    ev.stopPropagation()
    if (ev.isComposing || ev.keyCode === 229) return
    if (ev.key === 'Enter' && !ev.shiftKey) {
      ev.preventDefault()
      if (!ev.repeat) submit()
    } else if (ev.key === 'Escape') {
      input.blur()
      onLeave()
    }
  })
  onPress(send, submit)
  input.value = kept.draft
  show('')
  fit()
  queueMicrotask(fit)
  if (kept.at.phase === 'sending') void follow(kept.at)
  else if (['unsure', 'doubt'].includes(kept.at.phase)) unsure()

  return {
    el: root,
    heard: (said) => {
      if (kept.at.phase !== 'sent' || said.trim() !== kept.at.text) return
      kept.at.phase = 'idle'
      show('')
    },
    close: () => (gone = true)
  }
}

export const worthKeeping = (kept) => Boolean(kept.draft) || ['sending', 'unsure', 'doubt'].includes(kept.at?.phase)
