import { commands, isRequestId, isSessionAddress, sendableText } from './commands.js'

export const MAX_KEPT_SAYS = 200

const asking = ({ entries }) => Array.isArray(entries) && entries.some((e) => e && (e.kind === 'question' || e.kind === 'approval') && e.pending === true)

export const tidyText = (text) => (typeof text === 'string' ? text.replace(/\r\n?/g, '\n').replace(/\t/g, '  ').trim() : '')

export function makeSays({ run, boot = globalThis.crypto.randomUUID() }) {
  const says = new Map()

  function keep(key, entry) {
    says.set(key, entry)
    for (const [old, { state }] of says) {
      if (says.size <= MAX_KEPT_SAYS) break
      if (state !== 'sending') says.delete(old)
    }
  }

  async function deliver(entry) {
    const retry = entry.requestId
    if (!retry) {
      const seen = await run(commands.agentRead(entry.session))
      if (!seen.ok) return { ok: false, reason: 'failed', code: seen.code }
      if (asking(seen.result)) return { ok: false, reason: 'failed', code: 'asking' }
      entry.queued = seen.result.state === 'working'
    }
    entry.tried = true
    const r = await run(commands.agentSend(entry.session, entry.text, retry))
    if (r.ok && r.result.status === 'accepted') return { ok: true }
    if (r.ok || retry) return { ok: false, reason: 'unsure', code: r.code ?? 'bad_output' }
    if (r.requestId && !r.unsent) entry.requestId = r.requestId
    return { ok: false, reason: entry.requestId || r.lost ? 'unsure' : 'failed', code: r.code }
  }

  async function say(session, key, raw, sentBy) {
    if (sentBy !== undefined && sentBy !== boot) return { ok: false, reason: 'unsure', canRetry: false }
    if (!isSessionAddress(session) || !isRequestId(key)) return { ok: false, reason: 'not_a_chat' }
    const text = tidyText(raw)
    const old = says.get(key)
    if (old && (old.session !== session || old.text !== text)) return { ok: false, reason: 'failed', code: 'key_reused' }
    if (old?.state === 'sending') return old.done
    if (old?.state === 'sent') return { ok: true, queued: old.queued, boot }
    if (old && !old.requestId) return { ok: false, reason: 'unsure', canRetry: false }
    if (!sendableText(text)) return { ok: false, reason: 'text_refused' }
    const entry = old ?? { session, text, requestId: null, queued: false }
    entry.state = 'sending'
    entry.done = deliver(entry)
      .catch(() => ({ ok: false, reason: entry.tried ? 'unsure' : 'failed', code: 'error' }))
      .then((out) => {
        if (out.ok) entry.state = 'sent'
        else if (out.reason === 'unsure') entry.state = 'unsure'
        else says.delete(key)
        return { ...out, boot, ...(out.ok ? { queued: entry.queued } : {}), ...(out.reason === 'unsure' ? { canRetry: Boolean(entry.requestId) } : {}) }
      })
    keep(key, entry)
    return entry.done
  }

  return { say, size: () => says.size }
}
