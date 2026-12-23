import { commands, isEventId, isItemUid } from './commands.js'
import { pickNote } from './pick.js'

export const MAX_NOTES = 6
export const MAX_NOTE_PAGES = 60
const MAX_KEPT = 200

export function makeNotes({ run }) {
  const kept = new Map()

  async function read(uid) {
    const old = kept.get(uid) ?? { after: null, note: null }
    let { after, note } = old
    for (let page = 0; page < MAX_NOTE_PAGES; page++) {
      const r = await run(commands.itemShow(uid, after))
      if (!r.ok) return { error: r.code }
      note = pickNote(r.result.events) ?? note
      const next = r.result.nextCursor
      if (!next) break
      if (!isEventId(next) || next === after) return { error: 'bad_cursor' }
      after = next
    }
    kept.delete(uid)
    kept.set(uid, { after, note })
    if (kept.size > MAX_KEPT) kept.delete(kept.keys().next().value)
    return { note }
  }

  return {
    read: (list) => Promise.all(list.slice(0, MAX_NOTES).filter(({ uid }) => isItemUid(uid)).map(async ({ id, uid }) => ({ id, ...(await read(uid)) })))
  }
}
