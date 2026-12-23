export function createLife() {
  const off = new AbortController()
  const timeouts = new Set()
  const intervals = new Set()
  const frames = new Set()
  const ends = new Set()
  const life = {
    get over() { return off.signal.aborted },
    on: (target, type, fn, options = {}) => target.addEventListener(type, fn, { ...options, signal: off.signal }),
    after: (fn, ms) => {
      if (life.over) return null
      const id = setTimeout(() => {
        timeouts.delete(id)
        fn()
      }, ms)
      timeouts.add(id)
      return id
    },
    cancel: (id) => {
      clearTimeout(id)
      timeouts.delete(id)
      return null
    },
    every: (fn, ms) => {
      if (!life.over) intervals.add(setInterval(fn, ms))
    },
    frame: (fn) => {
      if (life.over) return 0
      const id = requestAnimationFrame((now) => {
        frames.delete(id)
        fn(now)
      })
      frames.add(id)
      return id
    },
    dropFrame: (id) => {
      cancelAnimationFrame(id)
      frames.delete(id)
      return 0
    },
    own: (thing) => {
      const end = typeof thing === 'function' ? thing : typeof thing?.dispose === 'function' ? () => thing.dispose() : typeof thing?.disconnect === 'function' ? () => thing.disconnect() : null
      if (end && life.over) end()
      else if (end) ends.add(end)
      return thing
    },
    stop: () => {
      if (life.over) return
      off.abort()
      for (const id of timeouts) clearTimeout(id)
      for (const id of intervals) clearInterval(id)
      for (const id of frames) cancelAnimationFrame(id)
      for (const end of ends) {
        try {
          end()
        } catch {
        }
      }
      for (const set of [timeouts, intervals, frames, ends]) set.clear()
    }
  }
  return life
}
