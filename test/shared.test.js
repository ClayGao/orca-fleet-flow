import { test } from 'node:test'
import assert from 'node:assert/strict'
import { asIds, asPins, asSwitch, createShared } from '../src/ui/shared.js'
import { createLife } from '../src/ui/life.js'

let clock = 0
const settle = async (t, ms = 0) => {
  clock += ms
  t.mock.timers.tick(ms)
  for (let i = 0; i < 40; i++) await Promise.resolve()
}

function disk({ tells = true } = {}) {
  const kept = new Map()
  const ears = new Set()
  return {
    kept,
    ears,
    page: () => ({
      storage: {
        get: async (key) => structuredClone(kept.get(key) ?? null),
        set: async (key, value) => {
          kept.set(key, structuredClone(value))
          for (const fn of ears) fn({ key })
        },
        ...(tells ? { onDidChange: (fn) => (ears.add(fn), { dispose: () => ears.delete(fn) }) } : {})
      }
    })
  }
}

const start = (t) => t.mock.timers.enable({ apis: ['setTimeout', 'setInterval'] })
const open = (store, kind = asIds) => {
  const life = createLife()
  const shared = createShared(store.page(), life, { now: () => clock })
  const heard = []
  const book = shared.book('k', kind, () => heard.push(book.ids()))
  return { life, shared, book, heard }
}

test('two pages that save at different moments both keep what the other saved', async (t) => {
  start(t)
  const store = disk()
  const [a, b] = [open(store), open(store)]
  a.book.set('one')
  await settle(t, 500)
  b.book.set('two')
  await settle(t, 500)
  assert.deepEqual(store.kept.get('k'), ['one', 'two'])
  assert.deepEqual([a.book.ids(), b.book.ids()], [['one', 'two'], ['one', 'two']])
  assert.deepEqual(a.heard, [['one', 'two']])
})

test('two pages that save in the same moment both get their change in', async (t) => {
  start(t)
  const store = disk()
  const [a, b] = [open(store), open(store)]
  a.book.set('one')
  b.book.set('two')
  for (let i = 0; i < 4; i++) await settle(t, 500)
  assert.deepEqual([...store.kept.get('k')].sort(), ['one', 'two'])
  assert.deepEqual([...a.book.ids()].sort(), [...b.book.ids()].sort())
})

test('a card one page takes away does not come back from the other', async (t) => {
  start(t)
  const store = disk()
  store.kept.set('k', ['one', 'two', 'three'])
  const [a, b] = [open(store), open(store)]
  await Promise.all([a.shared.pull(), b.shared.pull()])
  for (const id of a.book.ids()) a.book.delete(id)
  await settle(t, 500)
  b.book.set('four')
  await settle(t, 500)
  assert.deepEqual(store.kept.get('k'), ['four'])
  assert.deepEqual(a.book.ids(), ['four'])
})

test('a change waiting to be saved survives news from the other page', async (t) => {
  start(t)
  const store = disk()
  const [a, b] = [open(store, asPins), open(store, asPins)]
  a.book.set('one', { x: 5, y: 6 })
  await settle(t, 200)
  b.book.set('one', { x: 1, y: 1 })
  b.book.set('two', { x: 2, y: 2 })
  await b.shared.finish()
  await settle(t)
  assert.deepEqual(a.book.get('one'), { x: 5, y: 6 })
  assert.deepEqual(a.book.get('two'), { x: 2, y: 2 })
  for (let i = 0; i < 6; i++) await settle(t, 500)
  assert.deepEqual(b.book.get('one'), a.book.get('one'))
  assert.deepEqual(asPins.read(store.kept.get('k')), [...a.book.map])
})

test('without news from storage a page still merges before it writes', async (t) => {
  start(t)
  const store = disk({ tells: false })
  const [a, b] = [open(store), open(store)]
  a.book.set('one')
  await settle(t, 500)
  b.book.set('two')
  await settle(t, 500)
  assert.deepEqual(store.kept.get('k'), ['one', 'two'])
  assert.deepEqual(a.book.ids(), ['one'])
  await a.shared.pull()
  assert.deepEqual(a.book.ids(), ['one', 'two'])
})

test('storage that cannot be read is not taken for empty, and bad entries are dropped', async (t) => {
  start(t)
  const life = createLife()
  let broken = false
  let kept = [['a', 1, 2], ['b', 'x', 2], 7]
  const orca = { storage: { get: async () => { if (broken) throw new Error('no'); return kept }, set: async (_, value) => (kept = value) } }
  const shared = createShared(orca, life)
  const book = shared.book('k', asPins)
  await shared.pull()
  assert.deepEqual([...book.map], [['a', { x: 1, y: 2 }]])
  broken = true
  book.set('c', { x: 3, y: 3 })
  await shared.finish()
  assert.deepEqual(kept, [['a', 1, 2], ['c', 3, 3]])
})

test('closing a page writes what was waiting, and then it hears and writes nothing', async (t) => {
  start(t)
  const store = disk()
  const a = open(store, asSwitch)
  let camera = { z: 1 }
  const saveCamera = a.shared.saver('cam', () => camera)
  a.book.set('on')
  saveCamera()
  const saved = a.shared.finish()
  a.life.stop()
  await saved
  assert.equal(store.kept.get('k'), true)
  assert.deepEqual(store.kept.get('cam'), { z: 1 })
  assert.equal(store.ears.size, 0)
  store.kept.set('k', false)
  camera = { z: 2 }
  saveCamera()
  await settle(t, 2000)
  assert.deepEqual(store.kept.get('cam'), { z: 1 })
  assert.equal(store.kept.get('k'), false)
})
