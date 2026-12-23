import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { entryOf, scriptOf, surfaceOf, withDocument } from '../dev/host.js'

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8')
const manifest = JSON.parse(read('orca-plugin.json'))

function started(opened, change = (orca) => orca) {
  const entry = entryOf(manifest, opened)
  const script = read(new URL(scriptOf(read(entry)), `file:///${entry}`).pathname.slice(1))
  const body = script.replace(/^import .*$/gm, '').replace(/^export /gm, '')
  const ran = []
  const page = { documentElement: { dataset: {} } }
  const scope = { orca: change(withDocument({}, manifest, opened)) }
  const run = new Function('startSidebar', 'startPanel', 'startBoard', 'document', 'globalThis', body)
  run(() => ran.push('sidebar'), () => ran.push('list'), () => ran.push('whiteboard'), page, scope)
  return { ran, surface: page.documentElement.dataset.surface }
}

test('Orca picks what a page gets by its file path, so the sidebar has a file of its own', () => {
  assert.equal(surfaceOf(manifest, entryOf(manifest, 'panel')), 'panel')
  assert.equal(surfaceOf(manifest, entryOf(manifest, 'editor')), 'editor')
})

test('the sidebar draws its own page and the .fleetflow tab draws the whiteboard', () => {
  assert.deepEqual(started('panel'), { ran: ['sidebar'], surface: undefined })
  assert.deepEqual(started('editor'), { ran: ['whiteboard'], surface: 'editor' })
})

test('the sidebar page never asks what it is, and no document means the list', () => {
  const document = { get: () => new Promise(() => {}) }
  assert.deepEqual(started('panel', (orca) => ({ ...orca, document })).ran, ['sidebar'])
  assert.doesNotMatch(read('src/ui/sidebar.js') + read('src/ui/boot.js'), /\.document\b(?!Element)|\bdocument\.get\(/)
  assert.deepEqual(started('editor', () => ({})).ran, ['list'])
  assert.deepEqual(started('editor', () => undefined).ran, ['list'])
})

test('only the full view button, or what it saved, turns the sidebar into the board', () => {
  const code = read('src/ui/sidebar.js')
  assert.deepEqual([...code.matchAll(/\bshow\(([^()]*)\)/g)].map((m) => m[1]), ['!full', 'on', 'false', 'saved === true'])
  assert.match(code, /load\(orca, FULL_KEY\)/)
})

test('the full view keeps its own view and Activity list, and shares places, folds and pins', () => {
  const code = read('src/ui/board.js')
  assert.match(code, /const SIDE_KEYS = \{ \.\.\.KEYS, camera: 'side8\.camera', activity: 'side8\.activity' \}/)
  assert.match(code, /opener\(node, \{ direct: side \}\)/)
})
