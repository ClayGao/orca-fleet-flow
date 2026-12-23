import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8')
const css = ['panel', 'look', 'board', 'ask', 'side'].map((name) => read(`src/ui/${name}.css`)).join('').replace(/\/\*[\s\S]*?\*\//g, '')

const keyframes = new Map()
let rest = css
for (const m of css.matchAll(/@keyframes\s+([\w-]+)\s*\{/g)) {
  const from = (m.index) + m[0].length
  let depth = 1
  let i = from
  while (depth && i < css.length) {
    if (css[i] === '{') depth++
    if (css[i] === '}') depth--
    i++
  }
  const body = css.slice(from, i - 1)
  keyframes.set(m[1], new Set([...body.matchAll(/([\w-]+)\s*:/g)].map((x) => x[1])))
  rest = rest.replace(css.slice((m.index), i), '')
}

const rules = [...rest.matchAll(/([^{}]+)\{([^{}]*)\}/g)].map((m) => {
  const selector = m[1].replace(/@media[^{]*$/, '').trim()
  const decls = m[2]
  const animation = decls.match(/(?:^|;)\s*animation(?:-name)?\s*:\s*([^;]+)/)?.[1].trim() ?? ''
  const infinite = /\binfinite\b/.test(animation) || /animation-iteration-count\s*:\s*infinite/.test(decls)
  const names = animation.split(/[\s,]+/).filter((w) => keyframes.has(w))
  return { selector, decls, animation, infinite, names }
})
const loops = rules.filter((r) => r.infinite)

test('the styles have loops to check (the parser found them)', () => {
  assert.ok(keyframes.size >= 3, `keyframes found: ${[...keyframes.keys()]}`)
  assert.ok(loops.length >= 3, `loops found: ${loops.map((r) => r.selector)}`)
  for (const r of loops) assert.ok(r.names.length > 0, `${r.selector}: a loop with no known @keyframes`)
})

test('no loop animates box-shadow, stroke-dashoffset, filter or background-position', () => {
  const costly = ['box-shadow', 'stroke-dashoffset', 'filter', 'background-position', 'background']
  const bad = []
  for (const r of loops) for (const name of r.names) for (const p of keyframes.get(name)) if (costly.includes(p)) bad.push(`${r.selector} → @keyframes ${name} → ${p}`)
  assert.deepEqual(bad, [])
})

test('a loop changes only opacity or transform (what the compositor runs without repainting)', () => {
  const bad = []
  for (const r of loops) for (const name of r.names) for (const p of keyframes.get(name)) if (p !== 'opacity' && p !== 'transform') bad.push(`${r.selector} → @keyframes ${name} → ${p}`)
  assert.deepEqual(bad, [])
})

test('every loop moves in steps (a smooth loop draws every frame)', () => {
  const bad = loops.filter((r) => !/\bstep-(?:end|start)\b|\bsteps\(/.test(r.animation)).map((r) => r.selector)
  assert.deepEqual(bad, [])
})

test('no loop runs on a ::before or ::after (measured: those cost style recalcs every few frames)', () => {
  const bad = rules.filter((r) => /:(?::)?(?:before|after)\b/.test(r.selector) && r.animation && !/^none\b/.test(r.animation)).map((r) => r.selector)
  assert.deepEqual(bad, [])
})

test('a hidden page pauses every loop, and reduced motion turns them all off', () => {
  assert.ok(
    rules.some((r) => r.selector.includes('[data-ff-paused]') && /animation-play-state\s*:\s*paused\s*!important/.test(r.decls)),
    'a [data-ff-paused] rule that pauses animations'
  )
  const reduced = rest.match(/@media\s*\(prefers-reduced-motion:\s*reduce\)\s*\{([\s\S]*)$/)?.[1] ?? ''
  assert.match(reduced, /animation:\s*none\s*!important/)
  const main = read('src/ui/main.js')
  assert.match(main, /life\.on\(document, 'visibilitychange'/)
  assert.match(main, /data-ff-paused/)
})
