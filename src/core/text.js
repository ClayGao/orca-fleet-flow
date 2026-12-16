export const MAX_TITLE = 48

export function clip(value, max = MAX_TITLE) {
  if (typeof value !== 'string') return ''
  const flat = value.replace(/[\u0000-\u001f\u007f-\u009f\u2028\u2029]+/g, ' ').replace(/\s+/g, ' ').trim()
  const chars = Array.from(flat)
  return chars.length > max ? chars.slice(0, max - 1).join('') + '…' : flat
}

export function token(value, fallback = 'unknown') {
  return typeof value === 'string' && /^[a-z][a-z0-9_-]{0,31}$/i.test(value) ? value : fallback
}

export function num(value) {
  return typeof value === 'number' && Number.isFinite(value) ? value : null
}

export function idString(value, max = 128) {
  return typeof value === 'string' && value.length > 0 && value.length <= max && /^[\x21-\x7e]+$/.test(value) ? value : null
}

export function hash(text) {
  let h = 0x811c9dc5
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i)
    h = Math.imul(h, 0x01000193)
  }
  return (h >>> 0).toString(16).padStart(8, '0')
}

export const MESSAGE_WORDS = Object.freeze({
  handoff: 'handoff',
  worker_done: 'done',
  status: 'status',
  question: 'question',
  escalation: 'escalation',
  dispatch: 'dispatch',
  decision_gate: 'decision',
  heartbeat: 'heartbeat'
})

export function messageWord(type) {
  return Object.prototype.hasOwnProperty.call(MESSAGE_WORDS, type)
    ? MESSAGE_WORDS[(type)]
    : type
}

export const DISPATCH_WORDS = Object.freeze({
  ready: 'ready',
  starting: 'starting',
  working: 'running',
  running: 'running',
  succeeded: 'done',
  completed: 'done',
  failed: 'failed',
  stopped: 'stopped',
  abandoned: 'abandoned',
  canceled: 'canceled',
  cancelled: 'canceled'
})

export const FINAL_DISPATCH_STATES = new Set(['stopped', 'succeeded', 'completed', 'failed', 'abandoned', 'canceled', 'cancelled'])

export function dispatchWord(state) {
  return Object.prototype.hasOwnProperty.call(DISPATCH_WORDS, state)
    ? DISPATCH_WORDS[(state)]
    : state
}

export const CHECKS_WORDS = Object.freeze({
  success: 'CI passed',
  failure: 'CI failed',
  pending: 'CI running',
  neutral: 'no CI'
})
