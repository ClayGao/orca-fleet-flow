export const UNDO_MS = 3000
export const QUEUED = 'Sent. It reads this when its current turn ends.'
export const CLOSED = 'Already closed'

const empty = () => ({ options: [], other: '' })
const filled = (pick) => pick.options.length > 0 || pick.other.trim().length > 0

export function createReply({ request, timers = globalThis, half = null, onChange = () => {} }) {
  const at = { phase: 'loading', ask: null, picks: [], said: [], note: '', block: null, canRetry: false, queued: false, boot: undefined }
  let timer = null
  let turn = 0

  const go = (next) => {
    Object.assign(at, next)
    onChange(at)
  }
  const stop = () => {
    if (timer) timers.clearTimeout(timer)
    timer = null
  }
  const single = () => at.ask.questions.length === 1 && !at.ask.questions[0].multi
  const ready = () => Boolean(at.ask) && at.picks.every(filled)
  const editable = () => at.phase === 'open' || at.phase === 'failed'

  function take(got, note = '') {
    if (!got.ask) return go({ phase: 'gone', ask: null, picks: [], said: [], note: CLOSED, block: null, canRetry: false })
    const same = at.ask && at.ask.event === got.ask.event
    const open = !['sent', 'unsure', 'sending'].includes(got.state)
    const kept = !same && open && half?.event === got.ask.event ? half : null
    return go({
      phase: got.state === 'sent' ? 'sent' : got.state === 'unsure' ? 'unsure' : got.state === 'sending' ? 'sending' : 'open',
      ask: got.ask,
      picks: same && at.picks.length ? at.picks : kept ? kept.picks : got.ask.questions.map(empty),
      said: got.said ?? [],
      queued: got.queued === true,
      boot: got.boot,
      block: got.block ?? null,
      canRetry: got.canRetry === true,
      note: note || (kept?.note ?? (same && open && half && at.note === half.note ? at.note : ''))
    })
  }

  function start(got) {
    if (at.phase === 'loading' && got?.ok && got.ask) take(got)
  }

  async function load() {
    if (at.phase === 'pending' || at.phase === 'busy') return
    const mine = ++turn
    let got
    try {
      got = await request('fleet.ask', {})
    } catch {
      got = null
    }
    if ((mine !== turn && at.phase !== 'loading') || at.phase === 'pending' || at.phase === 'busy') return
    if (got && got.ok) {
      if (at.phase === 'unsure' && got.boot !== at.boot && got.state === 'open' && got.ask?.event === at.ask?.event) return go({ canRetry: false })
      if (at.phase === 'failed' && got.state === 'open' && got.ask?.event === at.ask?.event) return
      take(got)
    } else if (got?.reason === 'not_an_item') take({ ask: null })
    else if (!at.ask) go({ phase: 'unread', note: 'Could not read this question' })
  }

  function choose(q, option) {
    if (!editable() || at.block || !at.ask.questions[q]?.options[option]) return
    const { multi } = at.ask.questions[q]
    const picks = [...at.picks]
    const { options, other } = picks[q]
    if (multi) picks[q] = { options: options.includes(option) ? options.filter((o) => o !== option) : [...options, option], other }
    else picks[q] = { options: [option], other: '' }
    go({ picks, phase: 'open', note: '' })
    if (single()) submit()
  }

  function type(q, text) {
    if (!editable() || at.block || !at.ask.questions[q]) return
    const picks = [...at.picks]
    picks[q] = { options: at.ask.questions[q].multi || !text.trim() ? picks[q].options : [], other: text }
    Object.assign(at, { picks })
    onChange(at)
  }

  function submit() {
    if (!editable() || at.block || !ready()) return
    turn++
    const said = at.ask.questions.map((question, i) => [...[...at.picks[i].options].sort((a, b) => a - b).map((o) => question.options[o].label), ...(at.picks[i].other.trim() ? [at.picks[i].other.trim()] : [])].join(', '))
    go({ phase: 'pending', said, note: '' })
    timer = timers.setTimeout(() => {
      timer = null
      void send()
    }, UNDO_MS)
  }

  function undo() {
    if (at.phase !== 'pending') return
    stop()
    go({ phase: 'open', picks: at.ask.questions.map(empty), said: [], note: 'Not sent' })
  }

  async function send() {
    const { event } = at.ask
    const { picks } = at
    const retrying = at.phase === 'unsure'
    go({ phase: 'busy', note: '' })
    let out
    try {
      out = await request('fleet.answer', { event, picks, ...(retrying ? { boot: at.boot } : {}) })
    } catch {
      out = { ok: false, reason: 'no_reply' }
    }
    if (out && out.ok) return go({ phase: 'sent', said: out.said ?? at.said, queued: out.queued === true })
    const reason = out?.reason ?? 'no_reply'
    if (reason === 'changed') return take(out.now, 'This question changed, so your answer was not sent')
    if (reason === 'not_an_item' && !retrying) return take({ ask: null })
    if (reason === 'unsure') return go({ phase: 'unsure', said: out.said ?? at.said, canRetry: out.canRetry === true, note: 'Not sure your answer arrived' })
    if (reason === 'no_reply' || retrying) return go({ phase: 'unsure', canRetry: true, note: 'Not sure your answer arrived' })
    const block = ['chat_changed', 'chat_closed', 'no_chat', 'unusual_text'].includes(reason) ? reason : null
    return go({ phase: block ? 'open' : 'failed', block, said: at.said, note: reason === 'text_refused' ? 'This text cannot be sent from here' : 'Your answer was not sent' })
  }

  function retry() {
    if (at.phase === 'unsure' && at.canRetry) void send()
    else if (at.phase === 'failed') submit()
    else if (at.phase === 'unread') void load()
  }

  function leave() {
    if (at.phase === 'pending') return { event: at.ask.event, picks: at.ask.questions.map(empty), note: 'Not sent' }
    if (!editable() || !at.ask) return null
    const picks = at.picks.map((pick, q) => (single() || !at.ask.questions[q].multi && pick.other.trim() ? { options: [], other: pick.other } : pick))
    return picks.some(filled) ? { event: at.ask.event, picks, note: '' } : null
  }

  function close() {
    stop()
    turn++
  }

  return { at, start, load, choose, type, submit, undo, retry, close, get half() { return leave() }, get ready() { return ready() }, get single() { return Boolean(at.ask) && single() }, get waiting() { return !['sent', 'gone'].includes(at.phase) } }
}
