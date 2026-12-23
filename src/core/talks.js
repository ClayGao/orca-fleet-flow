import { commands } from './commands.js'
import { pickTalk } from './pick.js'
import { hash } from './text.js'

export const MAX_TALKS = 6
export const TALK_CONCURRENCY = 3
export const TALK_REUSE_MS = 1500
export const TALK_KEEP_MS = 20000

export function makeTalks({ run, now = () => Date.now() }) {
  const kept = new Map()

  function fetchTalk(session) {
    const entry = kept.get(session) ?? { talk: null, code: null, at: -Infinity, askedAt: 0, pending: null }
    kept.set(session, entry)
    entry.askedAt = now()
    if (entry.pending) return entry.pending
    if (now() - entry.at < TALK_REUSE_MS) return Promise.resolve(entry)
    entry.pending = run(commands.agentRead(session)).then((r) => {
      entry.pending = null
      entry.at = now()
      if (r.ok) {
        entry.talk = pickTalk(r.result)
        entry.code = null
      } else {
        entry.code = r.code
      }
      return entry
    })
    return entry.pending
  }

  async function read(wanted, nameOf = () => null) {
    const queue = wanted.slice(0, MAX_TALKS)
    const out = []
    const lane = async () => {
      for (let want = queue.shift(); want; want = queue.shift()) {
        const { talk: raw, code } = await fetchTalk(want.session)
        if (code) {
          out.push({ id: want.id, error: code })
          continue
        }
        const talk = { ...raw, entries: raw.entries.map((e) => (e.kind === 'mail' ? { ...e, from: nameOf(e.from) ?? 'another agent' } : e)) }
        const rev = hash(JSON.stringify(talk))
        if (rev === want.rev) out.push({ id: want.id, rev, same: true })
        else out.push({ id: want.id, rev, talk })
      }
    }
    await Promise.all(Array.from({ length: TALK_CONCURRENCY }, lane))
    return out
  }

  function sweep() {
    for (const [session, entry] of kept) if (!entry.pending && now() - entry.askedAt > TALK_KEEP_MS) kept.delete(session)
  }

  return { read, sweep, size: () => kept.size }
}
