const WRITE_MS = 500
const GRACE_MS = 1000
const MAX_KEPT = 400
const GONE = Symbol('gone')

const open = (stored) => (stored && typeof stored === 'object' && 'value' in stored && !Array.isArray(stored) ? stored.value : stored)
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b)

export const asIds = {
  read: (raw) => (Array.isArray(raw) ? raw.filter((id) => typeof id === 'string').map((id) => [id, true]) : []),
  write: (map) => [...map.keys()]
}
export const asPins = {
  read: (raw) => (Array.isArray(raw) ? raw.filter((row) => Array.isArray(row) && typeof row[0] === 'string' && Number.isFinite(row[1]) && Number.isFinite(row[2])).map(([id, x, y]) => [id, { x, y }]) : []),
  write: (map) => [...map].map(([id, p]) => [id, p.x, p.y])
}
export const asSwitch = {
  read: (raw) => (raw === true ? [['on', true]] : []),
  write: (map) => map.has('on')
}

export function createShared(orca, life, { now = () => performance.now() } = {}) {
  const books = new Map()
  const savers = new Set()

  function book(key, { read, write }, changed = () => {}) {
    const map = new Map()
    const pending = new Map()
    const recent = new Map()
    let timer = null
    let jobs = Promise.resolve()

    const apply = (to, id, op) => {
      to.delete(id)
      if (op !== GONE) to.set(id, op)
    }
    const queue = (job) => (jobs = jobs.then(job, job))
    async function fetch() {
      try {
        return { found: new Map(read(open(await orca.storage.get(key))).slice(-MAX_KEPT)) }
      } catch {
        return null
      }
    }
    function adopt(next) {
      for (const [id, op] of pending) apply(next, id, op)
      const differs = next.size !== map.size || [...next].some(([id, value]) => !map.has(id) || !same(map.get(id), value))
      map.clear()
      for (const [id, value] of next) map.set(id, value)
      if (differs && !life.over) changed()
    }
    async function flush() {
      if (!pending.size) return
      const got = await fetch()
      const next = got ? got.found : new Map(map)
      const mine = [...pending]
      for (const [id, op] of mine) apply(next, id, op)
      const kept = new Map([...next].slice(-MAX_KEPT))
      try {
        await orca.storage.set(key, write(kept))
      } catch {
        return
      }
      const until = now() + GRACE_MS
      for (const [id, op] of mine) {
        if (pending.get(id) === op) pending.delete(id)
        recent.set(id, { op, until: recent.get(id)?.op === op ? recent.get(id).until : until })
      }
      adopt(kept)
    }
    async function pull() {
      const got = await fetch()
      if (!got) return
      for (const [id, { op, until }] of recent) {
        if (now() > until) recent.delete(id)
        else if (!pending.has(id) && !same(op === GONE ? undefined : op, got.found.get(id))) {
          pending.set(id, op)
          soon()
        }
      }
      adopt(got.found)
    }
    function soon() {
      life.cancel(timer)
      timer = life.after(() => ((timer = null), void queue(flush)), WRITE_MS)
    }
    function change(id, op) {
      apply(map, id, op)
      pending.set(id, op)
      soon()
    }

    const self = {
      map,
      has: (id) => map.has(id),
      get: (id) => map.get(id),
      ids: () => [...map.keys()],
      set: (id, value = true) => change(id, value),
      delete: (id) => {
        if (!map.has(id)) return false
        change(id, GONE)
        return true
      },
      pull: () => queue(pull),
      finish: () => queue(flush)
    }
    books.set(key, self)
    return self
  }

  function saver(key, value) {
    let timer = null
    const write = async () => {
      timer = null
      try {
        await orca.storage.set(key, value())
      } catch {
      }
    }
    savers.add(() => (timer ? (life.cancel(timer), write()) : null))
    return () => {
      life.cancel(timer)
      timer = life.after(write, WRITE_MS)
    }
  }

  const pull = () => Promise.all([...books.values()].map((b) => b.pull()))
  if (typeof orca.storage?.onDidChange === 'function') life.own(orca.storage.onDidChange((event) => void books.get(event?.key)?.pull()))

  return { book, saver, pull, finish: () => Promise.all([...[...savers].map((write) => write()), ...[...books.values()].map((b) => b.finish())]) }
}
