import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { Readable } from 'node:stream'
import { fileURLToPath } from 'node:url'
import { makeLive } from '../dev/live.mjs'
import { readOnly } from '../dev/guard.mjs'
import { answer, fakeCli } from './fixtures.js'

const root = fileURLToPath(new URL('..', import.meta.url))

test('the live preview answers a click without ever running a sending command', async () => {
  const cli = fakeCli({ asks: true })
  const spawned = []
  const live = await makeLive(root, 4999, (_file, args, _options, cb) => {
    spawned.push(args)
    setImmediate(() => cb(null, JSON.stringify(answer(cli, args))))
  })
  const ask = async (name, input) => {
    const req = Object.assign(Readable.from([JSON.stringify({ name, input })]), { method: 'POST', headers: { host: '127.0.0.1:4999', 'x-fleet-preview': '1' } })
    let body = ''
    const res = { writeHead: () => res, end: (text) => (body = text) }
    await live.answer(req, res, new URL('http://127.0.0.1:4999/live/request?surface=editor&id=abcdefgh12'))
    return JSON.parse(body).output
  }
  let node
  for (let i = 0; i < 100 && !node; i++) {
    node = (await ask('fleet.hello')).nodes?.find((n) => n.title.startsWith('#31'))
    await new Promise((resolve) => setTimeout(resolve, 10))
  }
  assert.equal((await ask('fleet.ask', { id: node.id })).ask.event, 'e31')
  assert.equal((await ask('fleet.answer', { id: node.id, event: 'e31', picks: [{ options: [0], other: '' }] })).state, 'sent')
  const chat = (await ask('fleet.hello')).nodes.find((n) => n.kind === 'chat' && n.state === 'running')
  assert.equal((await ask('fleet.say', { id: chat.id, key: '0a1b2c3d-0000-4000-8000-000000000001', text: 'Go on' })).ok, true)
  live.stop()
  assert.equal(live.recorded.length, 2)
  assert.deepEqual(live.recorded[0].slice(0, 3), ['agent', 'send', '--id'])
  assert.ok(spawned.length > 3 && spawned.every((args) => !args.includes('send')))
})

test('the preview guard runs known reads only, whatever is asked', async () => {
  const spawned = []
  const guard = readOnly((_f, args, _o, cb) => (spawned.push(args), cb(null, '{}')))
  for (const args of [['agent', 'send', '--id', 'x'], ['bot', 'item', 'set', 'x'], ['bot', 'item', 'comment', 'x'], ['plugin', 'open'], ['anything']]) await new Promise((resolve) => guard.execFile('orca', args, {}, resolve))
  assert.equal(spawned.length, 0)
  assert.equal(guard.recorded.length, 5)
  const live = readFileSync(new URL('../dev/live.mjs', import.meta.url), 'utf8')
  assert.equal(live.match(/execFile/g).length, 4)
  assert.ok(live.includes('readOnly(spawn)') && live.includes('{ execFile: guard.execFile }'))
})
