import { el } from './render.js'

const INLINE = /(?<![/*])\*\*(?=[^\s*])([^\n]*?[^\s*])\*\*(?![/*])|``([^\n]+?)``|`([^`\n]+)`|\[([^\]\n]+)\]\((https?:\/\/[^\s)]+)\)|~~(?=\S)([^~\n]+)~~|(?<![\w*/.])\*(?=[^\s*/.])([^*\n]*?[^\s*])\*(?![\w*/.])/g
const URLS = /https?:\/\/[^\s<>"'`）」]+/g
const FENCE = /^[ \t]*(?:```|~~~)/

function inline(text, bold, out) {
  let from = 0
  const add = (piece) => piece.text && out.push(bold ? { ...piece, bold } : piece)
  for (const m of text.matchAll(INLINE)) {
    add({ text: text.slice(from, m.index) })
    from = m.index + m[0].length
    if (m[1]) inline(m[1], true, out)
    else if (m[2] || m[3]) add({ text: m[2] ? m[2].trim() : m[3], code: true })
    else if (m[4]) add({ text: m[4], url: m[5] })
    else inline(m[6] ?? m[7], bold, out)
  }
  add({ text: text.slice(from) })
}

function plainLine(line) {
  if (/^[ \t]*(?:(?:-[ \t]*){3,}|(?:\*[ \t]*){3,}|(?:_[ \t]*){3,})$/.test(line) || /^[ \t]*\|[-:|\s]+\|[ \t]*$/.test(line)) return null
  const row = line.match(/^[ \t]*\|(.+)\|[ \t]*$/)
  if (row) return row[1].split('|').map((cell) => cell.trim()).filter(Boolean).join(' · ')
  return line
    .replace(/^[ \t]*(?:>[ \t]?)+/, '')
    .replace(/^[ \t]*#{1,6}[ \t]+/, '')
    .replace(/^([ \t]*)[-*+][ \t]+(?:\[[ xX]\][ \t]+)?/, '$1• ')
}

const closed = (line) => (line.split('**').length % 2 ? line : line.replace(/(^|\s)\*\*(?=[^\s*])(?![^\n]*\*\*)/, '$1'))

export function piecesOf(text) {
  const out = []
  let code = null
  let lines = []
  const flush = () => {
    if (lines.length) inline(lines.map(closed).join('\n'), false, out)
    lines = []
  }
  const gap = () => out.length && out.push({ text: '\n' })
  for (const line of text.split('\n')) {
    if (FENCE.test(line)) {
      if (code) {
        if (code.length) out.push({ text: code.join('\n'), code: true })
        code = null
        lines = ['']
      } else {
        flush()
        gap()
        code = []
      }
      continue
    }
    if (code) code.push(line)
    else {
      const plain = plainLine(line)
      if (plain !== null) lines.push(plain)
    }
  }
  if (code?.length) out.push({ text: code.join('\n'), code: true })
  if (lines.length > 1 || lines[0]) flush()
  return out
}

export function write(box, text, link = null) {
  const put = ({ text: words, bold, code }) => (code ? el('code', bold ? 'bold' : '', words) : bold ? el('strong', '', words) : words)
  const parts = []
  for (const piece of piecesOf(text)) {
    if (!link || piece.code) parts.push(put(piece))
    else if (piece.url) parts.push(link(piece.url, piece.text))
    else {
      let from = 0
      for (const m of piece.text.matchAll(URLS)) {
        const url = m[0].replace(/[.,;:!?)\]}*。，；：]+$/, '')
        if (m.index > from) parts.push(put({ ...piece, text: piece.text.slice(from, m.index) }))
        parts.push(link(url, url))
        from = m.index + url.length
      }
      if (from < piece.text.length) parts.push(put({ ...piece, text: piece.text.slice(from) }))
    }
  }
  box.replaceChildren(...parts)
  return box
}
