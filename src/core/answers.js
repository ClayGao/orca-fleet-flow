import { commands, isEventId, isItemUid, isSessionAddress, sendableText } from './commands.js'
import { pickAsk } from './pick.js'

export const ASK_REUSE_MS = 1500
export const MAX_KEPT_ANSWERS = 200
export const MAX_OTHER = 2000
export const MAX_EVENT_PAGES = 60
export const MAX_KNOWN_CHARS = 100_000

const oneLine = (text) => text.replace(/\s+/g, ' ').trim()

export function answerText(number, questions, picks) {
  return questions
    .map((question, i) => {
      const { options = [], other = '' } = picks[i]
      const words = [...options].sort((a, b) => a - b).map((at) => question.options[at].label)
      const typed = other.trim()
      const said = [...words, ...(typed ? [typed] : [])].join(', ')
      const which = questions.length > 1 ? `question ${i + 1} of ${questions.length}` : 'question'
      return `${said}\n(Answer to item #${number}, ${which}: ${oneLine(question.prompt)})`
    })
    .join('\n\n')
}

export function validPicks(questions, picks) {
  if (!Array.isArray(picks) || picks.length !== questions.length) return false
  return questions.every((question, i) => {
    const pick = picks[i]
    if (!pick || typeof pick !== 'object') return false
    const { options = [], other = '' } = pick
    if (!Array.isArray(options) || typeof other !== 'string' || other.length > MAX_OTHER) return false
    if (new Set(options).size !== options.length || !options.every((at) => Number.isInteger(at) && at >= 0 && at < question.options.length)) return false
    const count = options.length + (other.trim() ? 1 : 0)
    return question.multi ? count > 0 : count === 1
  })
}

export function saidBy(questions, picks) {
  return questions.map((question, i) => {
    const { options = [], other = '' } = picks[i]
    return [...[...options].sort((a, b) => a - b).map((at) => question.options[at].label), ...(other.trim() ? [other.trim()] : [])].join(', ')
  })
}

export function makeAnswers({ run, now = () => Date.now(), boot = globalThis.crypto.randomUUID() }) {
  const answers = new Map()
  const reads = new Map()
  const starts = new Map()

  const keyOf = (item, ask) => `${item.uid}|${ask.event}`

  async function readItem(uid) {
    const start = starts.get(uid) ?? null
    const events = []
    let after = start
    let found = false
    for (let page = 0; page < MAX_EVENT_PAGES; page++) {
      const r = await run(commands.itemShow(uid, after))
      if (!r.ok) {
        starts.delete(uid)
        return r
      }
      const { item, nextCursor } = r.result
      const list = Array.isArray(r.result.events) ? r.result.events : []
      events.push(...list)
      if (item?.status !== 'needs_you') return { ok: true, result: { item, events } }
      if (list.some((e) => e?.id === item.question?.eventId)) {
        found = true
        starts.delete(uid)
        if (after) starts.set(uid, after)
        if (starts.size > MAX_KEPT_ANSWERS) starts.delete(starts.keys().next().value)
      }
      if (!nextCursor) {
        if (found || !start) return { ok: true, result: { item, events } }
        starts.delete(uid)
        return readItem(uid)
      }
      if (!isEventId(nextCursor) || nextCursor === after) break
      after = nextCursor
    }
    starts.delete(uid)
    return { ok: false, code: 'too_many_events' }
  }

  function read(item, fresh) {
    const old = reads.get(item.uid)
    if (old && !fresh && (old.pending || now() - old.at < ASK_REUSE_MS)) return old.answer
    const entry = { at: now(), pending: true, answer: null, ask: old?.ask ?? null }
    entry.answer = readItem(item.uid).then((r) => {
      entry.pending = false
      entry.at = now()
      if (!r.ok) return { ok: false, code: r.code }
      const ask = pickAsk(r.result)
      if (!ask?.unread) entry.ask = ask
      return ask?.unread ? { ok: false, code: 'unread' } : { ok: true, ask }
    })
    reads.set(item.uid, entry)
    if (reads.size > MAX_KEPT_ANSWERS) reads.delete(reads.keys().next().value)
    return entry.answer
  }

  const blockOf = (item, ask) => {
    if (item.closed) return 'chat_closed'
    if (!ask.plain) return 'unusual_text'
    if (!ask.chat || !isSessionAddress(ask.chat)) return 'no_chat'
    if (ask.moved) return 'chat_changed'
    return null
  }

  const stateOf = (kept) => (kept ? { state: kept.state, said: kept.said, ...(kept.queued ? { queued: true } : {}), ...(kept.state === 'unsure' ? { canRetry: Boolean(kept.requestId) } : {}) } : { state: 'open' })

  function view(item, ask) {
    if (!ask) return { ok: true, ask: null, boot }
    const block = blockOf(item, ask)
    const { event, context, questions } = ask
    return { ok: true, boot, ask: { event, context, questions }, ...stateOf(answers.get(keyOf(item, ask))), ...(block ? { block } : {}) }
  }

  const heldAsk = (item) => {
    const ask = item?.event ? reads.get(item.uid)?.ask : null
    return ask?.event === item?.event ? ask ?? null : null
  }

  async function show(item, reuse = false) {
    if (!item || !isItemUid(item.uid)) return { ok: false, reason: 'not_an_item' }
    const held = reuse ? heldAsk(item) : null
    if (held) return view(item, held)
    const got = await read(item, false)
    return got.ok ? view(item, got.ask) : { ok: false, reason: got.code }
  }

  function known(targets) {
    const out = {}
    let room = MAX_KNOWN_CHARS
    for (const [id, { item }] of targets) {
      const ask = heldAsk(item)
      if (!ask) continue
      const got = view(item, ask)
      room -= JSON.stringify(got).length
      if (room < 0) break
      out[id] = got
    }
    return out
  }

  function keep(key, entry) {
    answers.set(key, entry)
    for (const [old, { state }] of answers) {
      if (answers.size <= MAX_KEPT_ANSWERS) break
      if (state === 'sent') answers.delete(old)
    }
  }

  async function working(asked) {
    const chat = (await asked)?.ask?.chat
    if (!isSessionAddress(chat)) return false
    const seen = await run(commands.agentRead(chat))
    return seen.ok && seen.result.state === 'working'
  }

  async function deliver(item, event, picks, entry) {
    const retry = entry.requestId
    const known = reads.get(item.uid)?.answer
    const fresh = read(item, true)
    const busy = retry ? entry.queued : working(known ?? fresh).catch(() => false)
    const got = await fresh
    if (!got.ok) return { ok: false, reason: 'not_read', code: got.code }
    const { ask } = got
    if (!ask || ask.event !== event) return { ok: false, reason: 'changed', now: view(item, ask) }
    const block = blockOf(item, ask)
    if (block) return { ok: false, reason: block }
    if (!retry) {
      if (!validPicks(ask.questions, picks)) return { ok: false, reason: 'bad_answer' }
      const text = answerText(ask.number, ask.questions, picks)
      if (!sendableText(text)) return { ok: false, reason: 'text_refused' }
      entry.session = ask.chat
      entry.text = text
      entry.said = saidBy(ask.questions, picks)
    }
    entry.queued = await busy
    entry.tried = true
    const r = await run(commands.agentSend(entry.session, entry.text, retry))
    if (r.ok) return r.result.status === 'accepted' ? { ok: true } : { ok: false, reason: 'unsure', code: 'bad_output' }
    if (retry) return { ok: false, reason: 'unsure', code: r.code }
    if (r.requestId && !r.unsent) {
      entry.requestId = r.requestId
      return { ok: false, reason: 'unsure', code: r.code }
    }
    return { ok: false, reason: r.lost ? 'unsure' : 'failed', code: r.code }
  }

  async function answer(item, event, picks, sentTo) {
    if (sentTo !== undefined && sentTo !== boot) return { ok: false, reason: 'unsure', canRetry: false }
    if (!item || !isItemUid(item.uid) || typeof event !== 'string') return { ok: false, reason: 'not_an_item' }
    const key = `${item.uid}|${event}`
    const old = answers.get(key)
    if (old && old.state === 'sending') return old.done
    if (old && old.state === 'sent') return { ok: true, state: 'sent', said: old.said, queued: old.queued }
    if (old && !old.requestId) return { ok: false, reason: 'unsure', canRetry: false, said: old.said }
    const entry = old ?? { said: [], requestId: null, queued: false }
    entry.state = 'sending'
    entry.tried = Boolean(old)
    entry.done = deliver(item, event, picks, entry)
      .catch(() => ({ ok: false, reason: entry.tried ? 'unsure' : 'failed', code: 'error' }))
      .then((out) => {
        if (out.ok) entry.state = 'sent'
        else if (old || out.reason === 'unsure') entry.state = 'unsure'
        else answers.delete(key)
        if (out.ok) return { ok: true, state: 'sent', said: entry.said, queued: entry.queued }
        return out.reason === 'unsure' ? { ...out, canRetry: Boolean(entry.requestId), said: entry.said } : out
      })
    keep(key, entry)
    return entry.done
  }

  const settled = (item) => {
    const state = item?.event ? answers.get(`${item.uid}|${item.event}`)?.state : null
    return state === 'sending' ? null : state ?? null
  }

  return { show, known, answer, settled, size: () => answers.size }
}
