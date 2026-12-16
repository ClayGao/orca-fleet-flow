import { readFileSync } from 'node:fs'
import { execFileSync } from 'node:child_process'
import { pathToFileURL } from 'node:url'

const acornPath = process.env.ACORN
if (!acornPath) throw new Error('set ACORN to acorn/dist/acorn.mjs (acorn is not a dependency of this repo)')
const acorn = await import(pathToFileURL(acornPath).href)

const options = process.argv.slice(2)
const showLiterals = options.includes('--literals')
const base = options.find((a) => !a.startsWith('--')) ?? 'c2d7469'
const git = (...args) => execFileSync('git', args, { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 })
const tracked = git('ls-files').trim().split('\n')
const baseFiles = new Set(git('ls-tree', '-r', '--name-only', base).trim().split('\n'))

const lexJs = (src) => {
  const tokens = []
  const comments = []
  acorn.parse(src, { ecmaVersion: 'latest', sourceType: 'module', allowHashBang: true, onToken: tokens, onComment: comments })
  const list = tokens.filter((t) => t.type.label !== 'eof').map((t, i, all) => ({
    type: t.type.label,
    raw: src.slice(t.start, t.end),
    value: t.type.label === 'regexp' ? t.value.pattern + '/' + t.value.flags : t.value,
    newline: i > 0 && /[\n\r\u2028\u2029]/.test(src.slice(all[i - 1].end, t.start))
  }))
  return { tokens: list, comments: comments.length }
}

const cssComments = (src) => {
  let count = 0
  let i = 0
  while (i < src.length) {
    const ch = src[i]
    if (ch === '\\') { i += 2; continue }
    if (ch === '"' || ch === "'") {
      i++
      while (i < src.length && src[i] !== ch && src[i] !== '\n') { if (src[i] === '\\') i++; i++ }
      i++
      continue
    }
    if (ch === '/' && src[i + 1] === '*') {
      count++
      const end = src.indexOf('*/', i + 2)
      i = end < 0 ? src.length : end + 2
      continue
    }
    if (/^url\(/i.test(src.slice(i, i + 4)) && !/[\w-]/.test(src[i - 1] ?? '')) {
      let j = i + 4
      while (/\s/.test(src[j] ?? '')) j++
      if (src[j] !== '"' && src[j] !== "'") {
        while (j < src.length && src[j] !== ')') { if (src[j] === '\\') j++; j++ }
        i = j + 1
        continue
      }
    }
    i++
  }
  return count
}

const htmlComments = (src) => {
  let count = 0
  let i = 0
  while (i < src.length) {
    if (src.startsWith('<!--', i)) {
      count++
      const end = src.indexOf('-->', i + 4)
      i = end < 0 ? src.length : end + 3
      continue
    }
    const raw = /^<(script|style)\b[^>]*>/i.exec(src.slice(i))
    if (raw) {
      const start = i + raw[0].length
      const close = src.toLowerCase().indexOf(`</${raw[1].toLowerCase()}`, start)
      const body = src.slice(start, close < 0 ? src.length : close)
      if (raw[1].toLowerCase() === 'style') count += cssComments(body)
      else if (body.trim()) count += lexJs(body).comments
      i = close < 0 ? src.length : close + 2
      continue
    }
    if (src[i] === '<' && /[a-zA-Z/!?]/.test(src[i + 1] ?? '')) {
      i++
      while (i < src.length && src[i] !== '>') {
        if (src[i] === '"' || src[i] === "'") {
          const end = src.indexOf(src[i], i + 1)
          i = end < 0 ? src.length : end
        }
        i++
      }
      i++
      continue
    }
    i++
  }
  return count
}

const literal = new Set(['string', 'template'])
const wide = /[\u2e80-\u9fff\uf900-\ufaff\u3000-\u303f\uff00-\uffef]/

const unescape = (pattern) => pattern.replace(/\\(\\|u([0-9a-fA-F]{4})|u\{([0-9a-fA-F]+)\})/g, (all, _, four, braces) =>
  four ? String.fromCharCode(parseInt(four, 16)) : braces ? String.fromCodePoint(parseInt(braces, 16)) : all)

const compare = (file, before, after) => {
  if (before.length !== after.length) return { verdict: 'different', note: `${before.length} tokens before, ${after.length} after` }
  let literalChanges = 0
  let regexEscapes = 0
  for (let i = 0; i < before.length; i++) {
    const a = before[i]
    const b = after[i]
    const where = `token ${i} (${a.raw.slice(0, 40)} vs ${b.raw.slice(0, 40)})`
    if (a.type !== b.type) return { verdict: 'different', note: `type differs at ${where}` }
    if (a.newline !== b.newline) return { verdict: 'different', note: `line break differs before ${where}` }
    if (a.raw === b.raw) continue
    if (literal.has(a.type)) {
      literalChanges++
      if (showLiterals) console.log(`${wide.test(a.raw) ? '[wide] ' : '[other]'} ${file}: ${a.raw} -> ${b.raw}`)
      continue
    }
    if (a.type === 'regexp' && unescape(a.raw) === unescape(b.raw)) {
      regexEscapes++
      if (showLiterals) console.log(`[regex] ${file}: ${a.raw} -> ${b.raw}`)
      continue
    }
    return { verdict: 'different', note: `differs at ${where}` }
  }
  const notes = [literalChanges ? `${literalChanges} string/template pieces changed` : '', regexEscapes ? `${regexEscapes} regex written with \\u escapes, same characters` : '']
  const verdict = regexEscapes ? 'regex escapes' : literalChanges ? 'literals only' : 'identical'
  return { verdict, note: notes.filter(Boolean).join('; ') }
}

const rows = []
let failed = false
for (const file of tracked.filter((f) => /\.m?js$/.test(f))) {
  const now = lexJs(readFileSync(file, 'utf8'))
  if (now.comments) failed = true
  if (!baseFiles.has(file)) {
    rows.push([file, 'new file', `${now.comments} comments`])
    continue
  }
  const then = lexJs(git('show', `${base}:${file}`))
  const result = compare(file, then.tokens, now.tokens)
  if (result.verdict === 'different') failed = true
  rows.push([file, result.verdict, [now.comments ? `${now.comments} comments left` : '', result.note].filter(Boolean).join('; ')])
}
for (const file of tracked.filter((f) => /\.(css|html)$/.test(f))) {
  const src = readFileSync(file, 'utf8')
  const count = file.endsWith('.css') ? cssComments(src) : htmlComments(src)
  if (count) failed = true
  rows.push([file, count ? 'has comments' : 'no comments', count ? `${count} comments` : ''])
}
for (const file of [...baseFiles].filter((f) => /\.m?js$/.test(f) && !tracked.includes(f))) {
  failed = true
  rows.push([file, 'missing', 'present at the base, gone now'])
}

const width = Math.max(...rows.map((r) => r[0].length))
for (const [file, verdict, note] of rows) console.log(`${file.padEnd(width)}  ${verdict.padEnd(14)}  ${note}`)
const tally = rows.reduce((acc, [, verdict]) => ({ ...acc, [verdict]: (acc[verdict] ?? 0) + 1 }), {})
console.log(`\nbase ${base}: ${Object.entries(tally).map(([k, v]) => `${v} ${k}`).join(', ')}`)
process.exit(failed ? 1 : 0)
