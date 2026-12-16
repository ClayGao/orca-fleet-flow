import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync, readdirSync } from 'node:fs'

const files = (dir) =>
  readdirSync(new URL(`../${dir}/`, import.meta.url), { recursive: true })
    .map(String)
    .filter((f) => f.endsWith('.js') || f.endsWith('.mjs'))
    .map((f) => `${dir}/${f}`)

test('no line starts with ( or [ right after a line that could swallow it', () => {
  const bad = []
  for (const file of [...files('src'), ...files('dev')]) {
    const lines = readFileSync(new URL(`../${file}`, import.meta.url), 'utf8').split('\n')
    for (let i = 1; i < lines.length; i++) {
      const line = lines[i].trim()
      if (!/^(\(|\[|\/\*\*.*\*\/\s*\()/.test(line)) continue
      const prev = lines[i - 1].trim()
      if (!prev || prev.startsWith('//') || prev.endsWith('*/')) continue
      if (/[;{(,[=>&|?:+]$/.test(prev)) continue
      bad.push(`${file}:${i + 1}`)
    }
  }
  assert.deepEqual(bad, [])
})
