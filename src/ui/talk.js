import { el, onActivate } from './render.js'
import { write } from './words.js'

const MAX_KEPT = 400
const NEAR_BOTTOM = 24

const sameEntry = (a, b) => a.kind === b.kind && a.role === b.role && a.text === b.text && a.name === b.name && a.subject === b.subject && a.from === b.from
const stillGrowing = (a, b) => sameEntry(a, b) || (a.kind === 'message' && b.kind === 'message' && a.role === b.role && b.text.startsWith(a.text))

export function mergeEntries(old, next) {
  for (let from = Math.max(0, old.length - next.length); from < old.length; from++) {
    let ok = true
    for (let i = from; ok && i < old.length; i++) ok = i === old.length - 1 ? stillGrowing(old[i], next[i - from]) : sameEntry(old[i], next[i - from])
    if (ok) return [...old.slice(0, from), ...next].slice(-MAX_KEPT)
  }
  return next
}

export function blocksOf(entries) {
  const blocks = []
  for (const e of entries) {
    if (e.kind !== 'tool') {
      blocks.push(e)
      continue
    }
    const last = blocks[blocks.length - 1]
    const quiet = e.state === 'completed'
    if (quiet && last && last.kind === 'tools') {
      const same = last.names[last.names.length - 1]
      if (same.name === e.name) same.n++
      else last.names.push({ name: e.name, n: 1 })
    } else if (quiet) {
      blocks.push({ kind: 'tools', names: [{ name: e.name, n: 1 }] })
    } else {
      blocks.push({ kind: 'tool', name: e.name, state: e.state })
    }
  }
  return blocks
}

const WHO = { user: 'You', assistant: 'Agent', system: 'System' }

function drawBlock(block) {
  if (block.kind === 'tools') return el('div', 't-tools', block.names.map(({ name, n }) => (n > 1 ? `${name} ×${n}` : name)).join(' · '))
  if (block.kind === 'tool') {
    const running = block.state === 'running' || block.state === 'pending'
    const line = el('div', `t-tools${running ? ' on' : ' bad'}`)
    if (running) line.appendChild(el('i', 't-pulse'))
    line.appendChild(el('span', '', running ? `${block.name} running…` : `${block.name} ${block.state}`))
    return line
  }
  if (block.kind === 'mail') {
    const box = el('div', 't-mail')
    const head = el('button', 't-mail-head', `From ${block.from}${block.subject ? `: ${block.subject}` : ''}`)
    const text = write(el('div', 't-text'), block.text)
    head.setAttribute('type', 'button')
    head.setAttribute('aria-expanded', 'false')
    head.title = head.textContent
    text.hidden = true
    onActivate(head, () => {
      text.hidden = !text.hidden
      head.setAttribute('aria-expanded', String(!text.hidden))
    })
    box.append(head, text)
    return box
  }
  if (block.kind === 'ask') {
    const box = el('div', `t-msg t-ask${block.pending ? ' on' : ''}`)
    box.append(el('b', 't-who', block.pending ? 'Waiting for your answer' : 'Asked you'), write(el('div', 't-text'), block.text))
    return box
  }
  const kind = block.kind === 'error' ? 'error' : block.role
  const box = el('div', `t-msg t-${kind}`)
  if (kind !== 'assistant') box.appendChild(el('b', 't-who', kind === 'error' ? 'Error' : WHO[kind]))
  box.appendChild(write(el('div', 't-text'), block.text))
  return box
}

export function createTalk() {
  const root = el('div', 'talk')
  const body = el('div', 'talk-body')
  const list = el('div', 'talk-list')
  const older = el('div', 't-note', 'Older messages are in Orca')
  const note = el('div', 't-note', 'Reading the conversation…')
  const jump = el('button', 'talk-jump', '↓ New messages')
  jump.setAttribute('type', 'button')
  jump.hidden = true
  older.hidden = true
  body.tabIndex = 0
  body.setAttribute('role', 'log')
  body.setAttribute('aria-label', 'Conversation')
  body.setAttribute('aria-live', 'off')
  body.append(older, list, note)
  root.append(body, jump)

  let entries = []
  let sigs = []
  let stick = true
  let asked = ''
  let last = ''
  let told = ''

  const toEnd = () => (body.scrollTop = body.scrollHeight)
  const atEnd = () => body.scrollHeight - body.scrollTop - body.clientHeight < NEAR_BOTTOM
  body.addEventListener('scroll', () => {
    if (!body.clientHeight) return
    stick = atEnd()
    if (stick) jump.hidden = true
  }, { passive: true })
  onActivate(jump, () => {
    stick = true
    jump.hidden = true
    toEnd()
  })
  const watch = new ResizeObserver(() => stick && toEnd())
  watch.observe(body)

  function update(talk) {
    entries = mergeEntries(entries, talk.entries)
    asked = entries.findLast((e) => e.kind === 'ask' && e.pending)?.text ?? ''
    last = entries.findLast((e) => e.kind === 'message' && e.role === 'assistant')?.text ?? ''
    told = entries.findLast((e) => e.kind === 'message' && e.role === 'user')?.text ?? ''
    const blocks = blocksOf(entries.filter((e) => e.kind !== 'ask' || !e.pending))
    const next = blocks.map((b) => JSON.stringify(b))
    let keep = 0
    while (keep < sigs.length && keep < next.length && sigs[keep] === next[keep]) keep++
    const changed = keep < next.length || keep < sigs.length
    while (list.childNodes.length > keep) list.lastChild.remove()
    for (const block of blocks.slice(keep)) list.appendChild(drawBlock(block))
    const first = sigs.length === 0
    sigs = next
    older.hidden = !talk.limited
    say(blocks.length ? '' : 'Nothing said yet')
    if (stick) toEnd()
    if (!stick && changed && !first) jump.hidden = false
  }

  function say(text) {
    if (note.textContent !== text) note.textContent = text
    note.hidden = !text
  }

  return { el: root, get asked() { return asked }, get last() { return last }, get told() { return told }, body, update, say, toEnd: () => stick && toEnd(), close: () => watch.disconnect(), get empty() { return sigs.length === 0 } }
}
