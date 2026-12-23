export const MIN_ZOOM = 0.08
export const MAX_ZOOM = 2
export const MIN_WHOLE = 0.3
export const MIN_OPEN = 0.65
const RHO = 1.3

const clampZoom = (z) => Math.max(MIN_ZOOM, Math.min(MAX_ZOOM, z))

export function zoomAt(cam, px, py, factor) {
  const z = clampZoom(cam.z * factor)
  const k = z / cam.z
  return { x: px - (px - cam.x) * k, y: py - (py - cam.y) * k, z }
}

export function fitBox(box, view, { pad = 40, max = 1 } = {}) {
  const z = clampZoom(Math.min((view.w - 2 * pad) / box.w, (view.h - 2 * pad) / box.h, max))
  return { x: view.w / 2 - (box.x + box.w / 2) * z, y: view.h / 2 - (box.y + box.h / 2) * z, z }
}

export const wholeZoom = (box, view) => Math.max(MIN_WHOLE, Math.min(1, view.w / box.w, view.h / box.h))

export const openZoom = (w, view) => Math.max(MIN_OPEN, Math.min(1, view.w / w))

export function shiftInto(box, view) {
  const along = (from, size, start, room) => (size > room ? start - from : Math.min(0, start + room - from - size) + Math.max(0, start - from))
  return { x: along(box.x, box.w, view.x, view.w), y: along(box.y, box.h, view.y, view.h) }
}

const SIZE_CHANGE = 1.3

const farFrom = (a, b) => Math.max(a, b) > Math.min(a, b) * SIZE_CHANGE

export function savedCamera(saved, size) {
  const { x, y, z, w, h } = saved && typeof saved === 'object' ? saved : {}
  if (![x, y, z, w, h].every(Number.isFinite) || z <= 0 || w <= 0 || h <= 0) return null
  if (farFrom(w, size.w) || farFrom(h, size.h)) return null
  return { x, y, z: clampZoom(z) }
}

export function showsCard(cam, view, boxes) {
  return boxes.some((box) => {
    const x = box.x * cam.z + cam.x
    const y = box.y * cam.z + cam.y
    const w = box.w * cam.z
    const h = box.h * cam.z
    const seen = Math.max(0, Math.min(x + w, view.w) - Math.max(x, 0)) * Math.max(0, Math.min(y + h, view.h) - Math.max(y, 0))
    return seen >= Math.min((w * h) / 4, (view.w * view.h) / 10)
  })
}

export function flight(from, to, view) {
  const w0 = view.w / from.z
  const w1 = view.w / to.z
  const at = (cam) => ({ x: (view.w / 2 - cam.x) / cam.z, y: (view.h / 2 - cam.y) / cam.z })
  const a = at(from)
  const b = at(to)
  const dx = b.x - a.x
  const dy = b.y - a.y
  const d2 = dx * dx + dy * dy
  const d1 = Math.sqrt(d2)
  const cam = (cx, cy, w) => {
    const z = view.w / w
    return { x: view.w / 2 - cx * z, y: view.h / 2 - cy * z, z }
  }
  if (d1 < 1) {
    const s = Math.log(w1 / w0)
    return { length: Math.abs(s) / RHO, at: (t) => cam(a.x + dx * t, a.y + dy * t, w0 * Math.exp(s * t)) }
  }
  const r2 = RHO * RHO
  const r4 = r2 * r2
  const b0 = (w1 * w1 - w0 * w0 + r4 * d2) / (2 * w0 * r2 * d1)
  const b1 = (w1 * w1 - w0 * w0 - r4 * d2) / (2 * w1 * r2 * d1)
  const r0 = Math.log(Math.sqrt(b0 * b0 + 1) - b0)
  const r1 = Math.log(Math.sqrt(b1 * b1 + 1) - b1)
  const length = (r1 - r0) / RHO
  return {
    length,
    at: (t) => {
      const s = t * length
      const u = (w0 / (r2 * d1)) * (Math.cosh(r0) * Math.tanh(RHO * s + r0) - Math.sinh(r0))
      return cam(a.x + u * dx, a.y + u * dy, (w0 * Math.cosh(r0)) / Math.cosh(RHO * s + r0))
    }
  }
}
