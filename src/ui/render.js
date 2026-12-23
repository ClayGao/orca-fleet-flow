const SVG = 'http://www.w3.org/2000/svg'

const BEAT_LCM = 7200
export function onBeat(e, behind = 0) {
  const style = (e).style
  style.animationDelay = `${-((((performance.now() - behind) % BEAT_LCM) + BEAT_LCM) % BEAT_LCM).toFixed(0)}ms`
}

export function ago(t, now) {
  if (t == null || !Number.isFinite(t)) return ''
  const s = Math.max(0, Math.round((now - t) / 1000))
  if (s < 45) return 'now'
  const m = Math.round(s / 60)
  if (m < 60) return `${m}m ago`
  const h = Math.round(m / 60)
  if (h < 36) return `${h}h ago`
  return `${Math.round(h / 24)}d ago`
}

export function el(tag, cls, text) {
  const e = document.createElement(tag)
  if (cls) e.className = cls
  if (text !== undefined) e.textContent = text
  return e
}

export function svg(tag, attrs = {}) {
  const e = document.createElementNS(SVG, tag)
  for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, String(v))
  return e
}

export function onActivate(e, fn) {
  e.addEventListener('click', (ev) => {
    ev.stopPropagation()
    fn()
  })
  e.addEventListener('keydown', (ev) => {
    if (ev.key === 'Enter' || ev.key === ' ') {
      ev.preventDefault()
      ev.stopPropagation()
      fn()
    }
  })
}
