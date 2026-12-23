import { el } from './render.js'
import { write } from './words.js'
import { createReply, QUEUED, UNDO_MS } from './reply.js'

const STILL_PX = 4
const SETTLE_MS = 400
export const READING = 'Reading the question…'
const BLOCKED = {
  chat_changed: 'This question was asked in another chat.',
  chat_closed: 'The chat that asked is closed.',
  no_chat: 'Orca does not say which chat asked.',
  unusual_text: 'This question has characters that cannot be shown safely.'
}

export function button(cls, text) {
  const b = el('button', cls, text)
  b.setAttribute('type', 'button')
  return b
}

export function onPress(target, fn, ready = () => true) {
  let down = null
  const spot = () => target.getBoundingClientRect()
  target.addEventListener('pointerdown', (ev) => {
    const { left, top } = spot()
    down = ev.isPrimary && ev.button === 0 ? { x: ev.clientX, y: ev.clientY, left, top } : null
  })
  target.addEventListener('pointercancel', () => (down = null))
  target.addEventListener('click', (ev) => {
    ev.stopPropagation()
    const from = down
    down = null
    if (ev.detail > 1) return
    if (ev.detail === 1) {
      if (!from || !ready()) return
      const { left, top } = spot()
      if (Math.hypot(ev.clientX - from.x, ev.clientY - from.y) > STILL_PX || Math.hypot(left - from.left, top - from.top) > STILL_PX) return
    }
    fn()
  })
  target.addEventListener('keydown', (ev) => {
    if (ev.repeat && (ev.key === 'Enter' || ev.key === ' ')) ev.preventDefault()
  })
}

function markGaps(box) {
  const texts = document.createTreeWalker(box, NodeFilter.SHOW_TEXT)
  const found = []
  for (let n = texts.nextNode(); n; n = texts.nextNode()) if (/\n[ \t]*\n/.test(n.data)) found.push(n)
  for (const n of found) n.replaceWith(...n.data.split(/(?<=\n)((?:[ \t]*\n)+)/).map((part, i) => (i % 2 ? el('span', 'ask-gap', part) : part)))
}

function linked(text, openLink, words, whole, onWhole, watch, first) {
  const box = el('div', 'ask-context')
  const more = button('ask-link ask-more', '')
  write(box, text, (url, label) => {
    const link = button('ask-link', label)
    link.title = url
    link.setAttribute('role', 'link')
    onPress(link, () => openLink(url))
    return link
  })
  markGaps(box)
  const fit = () => {
    box.classList.toggle('whole', whole)
    more.textContent = whole ? 'Show less' : words
    more.setAttribute('aria-expanded', String(whole))
    if (!whole && box.clientHeight) more.hidden = box.scrollHeight <= box.clientHeight + 1
  }
  more.hidden = !whole
  onPress(more, () => {
    whole = !whole
    onWhole(whole)
    fit()
  })
  fit()
  first(() => {
    if (!box.clientHeight) return false
    fit()
    watch(fit).observe(box)
    return true
  })
  return [box, more]
}

export function createJump({ open }) {
  const root = el('div', 'ask ask-stop')
  const words = el('div', 'ask-q')
  let said = ''
  const go = button('ask-act', 'Answer in Orca')
  onPress(go, open)
  root.append(words, go)
  return {
    el: root,
    say: (text) => {
      if (said !== text) write(words, (said = text))
    }
  }
}

export function createAsk({ request, open, timers, title = '', more = 'Show more', half = null, allow = () => true, openLink = () => {}, now = () => performance.now(), onState = () => {} }) {
  const root = el('div', 'ask')
  const body = el('div', 'ask-body')
  const status = el('div', 'ask-status')
  status.setAttribute('role', 'status')
  root.append(body, status)
  const reply = createReply({ request, timers, half, onChange: draw })
  let fits = null
  let bodySig = ''
  let statusSig = ''
  let event = ''
  let rows = []
  let typing = new Set()
  let shownAt = 0
  let movedAt = 0
  let was = ''
  let whole = false
  let first = null

  function watch(fit) {
    fits?.disconnect()
    return (fits = new ResizeObserver(fit))
  }
  function measure() {
    if (first?.()) first = null
  }
  const settled = () => now() - movedAt >= SETTLE_MS
  const act = (fn) => () => allow() && fn()
  const going = () => ['pending', 'busy', 'sending'].includes(reply.at.phase)

  function sendingRow(n) {
    const row = el('div', 'ask-option ask-sending')
    if (n) row.appendChild(el('span', 'ask-n', String(n)))
    row.appendChild(el('span', 'ask-words', `Sending ${reply.at.said.map((text) => `“${text}”`).join(' · ')}`))
    if (reply.at.phase === 'pending') {
      const undo = button('ask-undo', 'Undo')
      onPress(undo, () => now() - shownAt >= SETTLE_MS && reply.undo())
      const bar = el('i', 'ask-bar')
      bar.style.animationDuration = `${UNDO_MS}ms`
      row.append(undo, bar)
    }
    return row
  }

  function field(q, box) {
    const { multi } = reply.at.ask.questions[q]
    const line = el('div', 'ask-type')
    const input = el('input', 'ask-input')
    input.type = 'text'
    input.maxLength = 2000
    input.placeholder = 'Type your answer'
    input.setAttribute('aria-label', 'Type your answer')
    input.value = reply.at.picks[q]?.other ?? ''
    input.addEventListener('pointerdown', (ev) => ev.stopPropagation())
    input.addEventListener('input', () => reply.type(q, input.value))
    input.addEventListener('keydown', (ev) => {
      ev.stopPropagation()
      if (ev.isComposing || ev.keyCode === 229 || ev.repeat) return
      if (ev.key === 'Enter') {
        ev.preventDefault()
        reply.submit()
      } else if (ev.key === 'Escape') {
        typing.delete(q)
        reply.type(q, '')
        refresh()
        rows[q].other.focus()
      }
    })
    line.appendChild(input)
    if (reply.single && !multi) {
      const send = button('ask-act', 'Send')
      onPress(send, act(reply.submit), settled)
      line.appendChild(send)
      box.send = send
    }
    box.input = input
    return line
  }

  function drawQuestion(question, q) {
    const { at } = reply
    const group = el('div', 'ask-group')
    group.setAttribute('role', 'group')
    group.setAttribute('aria-label', question.prompt)
    group.appendChild(write(el('div', 'ask-q'), question.prompt))
    const box = { options: [], other: null, input: null, send: null }
    rows.push(box)
    if (at.phase === 'sent' || at.phase === 'unsure' || at.block) return group
    if (question.multi) group.appendChild(el('div', 'ask-hint', 'Pick one or more'))
    question.options.forEach((option, i) => {
      if (going() && reply.single && at.picks[q].options.includes(i)) return group.appendChild(sendingRow(i + 1))
      const b = button('ask-option', '')
      const words = el('span', 'ask-words')
      words.appendChild(el('span', 'ask-label', option.label))
      if (option.detail) words.appendChild(el('span', 'ask-detail', option.detail))
      b.append(el('span', 'ask-n', String(i + 1)), words)
      if (question.recommended === i) {
        const star = el('span', 'ask-star', '★')
        star.title = 'Recommended'
        star.setAttribute('role', 'img')
        star.setAttribute('aria-label', 'Recommended')
        b.appendChild(star)
      }
      onPress(b, act(() => {
        if (!question.multi) typing.delete(q)
        reply.choose(q, i)
        refresh()
      }), settled)
      b.dataset.i = String(i)
      box.options.push(b)
      return group.appendChild(b)
    })
    if (going()) {
      if (reply.single && !at.picks[q].options.length) group.appendChild(sendingRow(question.options.length + 1))
      return group
    }
    const other = button('ask-option ask-other', '')
    other.append(el('span', 'ask-n', String(question.options.length + 1)), el('span', 'ask-words', 'Other…'))
    onPress(other, act(() => {
      typing.add(q)
      refresh()
      rows[q].input.focus({ preventScroll: true })
    }), settled)
    box.other = other
    group.appendChild(typing.has(q) ? field(q, box) : other)
    return group
  }

  function refresh() {
    const { at } = reply
    const look = going() ? 'going' : ['sent', 'unsure'].includes(at.phase) ? at.phase : 'open'
    const sig = JSON.stringify([at.ask, look, at.phase === 'pending', at.block, [...typing], !at.ask && title])
    if (sig !== bodySig) {
      bodySig = sig
      const held = body.contains(document.activeElement)
      rows = []
      const parts = []
      first = null
      if (!at.ask) parts.push(el('div', 'ask-q', title))
      else {
        if (at.ask.context && !['sent', 'unsure'].includes(look)) parts.push(...linked(at.ask.context, openLink, more, whole, (on) => (whole = on), watch, (fn) => (first = fn)))
        at.ask.questions.forEach((question, q) => parts.push(drawQuestion(question, q)))
        if (going() && !reply.single) parts.push(sendingRow(0))
      }
      body.replaceChildren(...parts)
      measure()
      if (held && at.phase === 'pending') body.querySelector('.ask-undo')?.focus({ preventScroll: true })
    }
    const open = (at.phase === 'open' || at.phase === 'failed') && !at.block
    rows.forEach((box, q) => {
      for (const b of box.options) {
        const on = at.picks[q].options.includes(Number(b.dataset.i))
        b.classList.toggle('on', on)
        b.setAttribute('aria-pressed', String(on))
        b.disabled = !open
      }
      if (box.send) box.send.disabled = !open || !reply.ready
    })
  }

  function drawStatus() {
    const { at } = reply
    if (!going()) movedAt = now()
    const parts = []
    const add = (text, fn) => {
      const b = button('ask-act', text)
      onPress(b, fn, settled)
      parts.push(b)
      return b
    }
    const words = (text, cls = '') => parts.push(el('span', `ask-note ${cls}`, text))
    if (at.phase === 'loading') words(READING)
    else if (at.phase === 'gone') words(at.note)
    else if (at.phase === 'sent') words(at.queued ? QUEUED : `You answered: ${at.said.join(' · ')}`, 'good')
    else if (at.phase === 'unsure') {
      words(`${at.note || 'Not sure your answer arrived'}: ${at.said.map((text) => `“${text}”`).join(' · ')}`, 'bad')
      if (at.canRetry) add('Try again', act(reply.retry))
      add('Open in Orca', open)
    } else if (at.phase === 'failed') {
      words(at.note, 'bad')
      if (reply.ready) add('Try again', act(reply.retry))
      add('Open in Orca', open)
    } else if (at.phase === 'unread') {
      words(at.note, 'bad')
      add('Try again', reply.retry)
      add('Open in Orca', open)
    } else if (at.block) {
      words(BLOCKED[at.block])
      add('Answer in Orca', open)
    } else if (!going()) {
      if (at.note) words(at.note)
      if (!reply.single) add('Send', act(reply.submit)).classList.add('ask-all')
    }
    status.replaceChildren(...parts)
    status.hidden = parts.length === 0
  }

  function draw(at) {
    if (at.phase === 'pending' && was !== 'pending') shownAt = now()
    const nextEvent = at.ask?.event ?? ''
    if (nextEvent !== event) whole = false
    if (nextEvent !== event || (was === 'pending' && at.phase === 'open')) typing = new Set(nextEvent !== event && half?.event === nextEvent ? half.typing : [])
    if (nextEvent !== event || (was !== 'open' && at.phase === 'open')) movedAt = now()
    event = nextEvent
    was = at.phase
    root.dataset.phase = was
    root.classList.toggle('queued', was === 'sent' && at.queued)
    refresh()
    const next = JSON.stringify([at.phase, at.said, at.queued, at.note, at.block, at.canRetry, at.phase === 'failed' && reply.ready])
    if (next !== statusSig) {
      statusSig = next
      drawStatus()
    }
    const all = status.querySelector('.ask-all')
    if (all) all.disabled = !reply.ready
    onState(reply.waiting)
  }
  draw(reply.at)

  return {
    el: root,
    say: (text) => {
      if (text === title) return
      title = text
      refresh()
    },
    start: reply.start,
    load: reply.load,
    moved: () => (movedAt = now()),
    fit: measure,
    get busy() { return going() || root.contains(document.activeElement) && document.activeElement.tagName === 'INPUT' },
    close: () => {
      fits?.disconnect()
      reply.close()
    },
    get half() {
      const kept = reply.half
      return kept && { ...kept, typing: kept.note ? [] : [...typing] }
    },
    get waiting() { return reply.waiting },
    get phase() { return reply.at.phase }
  }
}
