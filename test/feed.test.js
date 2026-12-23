import { test } from 'node:test'
import assert from 'node:assert/strict'

test('an update that cannot be drawn is not called a worker problem, and the next ping draws it', async (t) => {
  t.mock.timers.enable({ apis: ['setInterval'] })
  const told = t.mock.method(console, 'error', () => {})
  const { createFeed } = await import('../src/ui/chrome.js')
  const snapshot = { v: 1, seq: 4 }
  const orca = { plugin: { on: () => {}, request: async (name) => (name === 'fleet.hello' ? snapshot : { ok: true, seq: 4 }) } }
  let broken = true
  const drawn = []
  const feed = createFeed(orca, {
    pingMs: 1000,
    onData: (data, problem) => {
      if (broken) throw new TypeError('no camera')
      drawn.push([data, problem])
    }
  })
  await feed.hello()
  assert.equal(feed.problem, null)
  assert.equal(told.mock.callCount(), 1)
  broken = false
  await feed.ping()
  assert.deepEqual(drawn, [[snapshot, null]])
  await feed.ping()
  assert.equal(drawn.length, 1)
})
