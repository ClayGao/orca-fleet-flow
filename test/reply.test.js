import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createReply, UNDO_MS } from '../src/ui/reply.js'

const question = (extra = {}) => ({ prompt: 'Ship?', options: [{ label: 'Ship today', detail: '' }, { label: 'Wait', detail: '' }], recommended: 0, multi: false, ...extra })
const ask = (event = 'e1', questions = [question()]) => ({ event, context: '', questions })

async function setup({ first = { ok: true, ask: ask(), state: 'open' }, outs = [] } = {}) {
  const sent = []
  const timeouts = new Map()
  let n = 0
  const timers = { setTimeout: (fn, ms) => (timeouts.set(++n, { fn, ms }), n), clearTimeout: (id) => timeouts.delete(id) }
  const phases = []
  let shown = first
  const reply = createReply({
    timers,
    onChange: ({ phase }) => phases.push(phase),
    request: async (name, input) => {
      if (name === 'fleet.ask') return shown
      sent.push(input)
      const out = outs.shift() ?? { ok: true, state: 'sent', said: ['Ship today'] }
      if (out instanceof Error) throw out
      return out
    }
  })
  await reply.load()
  const wait = async () => {
    for (const [id, { fn }] of [...timeouts]) (timeouts.delete(id), fn())
    await new Promise((resolve) => setImmediate(resolve))
  }
  return { reply, sent, timeouts, wait, phases, show: (next) => ((shown = next), reply.load()) }
}

test('a click waits three seconds, and Undo in that time sends nothing', async () => {
  const t = await setup()
  t.reply.choose(0, 0)
  assert.equal(t.reply.at.phase, 'pending')
  assert.deepEqual(t.reply.at.said, ['Ship today'])
  assert.equal([...t.timeouts.values()][0].ms, 3000)
  assert.equal(UNDO_MS, 3000)
  t.reply.undo()
  await t.wait()
  assert.equal(t.reply.at.phase, 'open')
  assert.equal(t.sent.length, 0)
  t.reply.choose(0, 1)
  await t.wait()
  assert.deepEqual(t.sent, [{ event: 'e1', picks: [{ options: [1], other: '' }] }])
  assert.equal(t.reply.at.phase, 'sent')
  assert.equal(t.reply.waiting, false)
})

test('more clicks while it waits, sends or is done change nothing', async () => {
  const t = await setup()
  t.reply.choose(0, 0)
  t.reply.choose(0, 1)
  t.reply.submit()
  assert.equal(t.timeouts.size, 1)
  const going = t.wait()
  t.reply.choose(0, 1)
  await going
  t.reply.choose(0, 1)
  t.reply.submit()
  await t.wait()
  assert.equal(t.sent.length, 1)
  assert.deepEqual(t.sent[0].picks[0].options, [0])
})

test('a changed question shows the new one and says nothing was sent', async () => {
  const t = await setup({ outs: [{ ok: false, reason: 'changed', now: { ok: true, ask: ask('e2'), state: 'open' } }] })
  t.reply.choose(0, 0)
  await t.wait()
  assert.equal(t.reply.at.ask.event, 'e2')
  assert.equal(t.reply.at.phase, 'open')
  assert.match(t.reply.at.note, /not sent/)
  assert.equal(t.reply.waiting, true)
})

test('an uncertain or lost send keeps waiting and can be tried again', async () => {
  const t = await setup({ outs: [{ ok: false, reason: 'unsure', canRetry: true, said: ['Ship today'] }, new Error('gone')] })
  t.reply.choose(0, 0)
  await t.wait()
  assert.equal(t.reply.at.phase, 'unsure')
  assert.equal(t.reply.waiting, true)
  t.reply.retry()
  await t.wait()
  assert.equal(t.reply.at.phase, 'unsure')
  t.reply.retry()
  await t.wait()
  assert.equal(t.reply.at.phase, 'sent')
  assert.deepEqual(t.sent.map((s) => s.picks[0].options), [[0], [0], [0]])
})

test('a worker that restarted after a lost send is never asked to send again', async () => {
  const t = await setup({ first: { ok: true, ask: ask(), state: 'open', boot: 'a' }, outs: [new Error('gone')] })
  t.reply.choose(0, 0)
  await t.wait()
  await t.show({ ok: true, ask: ask(), state: 'open', boot: 'b' })
  assert.equal(t.reply.at.phase, 'unsure')
  assert.equal(t.reply.at.canRetry, false)
  t.reply.retry()
  await t.wait()
  assert.equal(t.sent.length, 1)
})

test('a refused send says so and Try again starts with a new Undo', async () => {
  const t = await setup({ outs: [{ ok: false, reason: 'failed', code: 'x' }] })
  t.reply.choose(0, 0)
  await t.wait()
  assert.equal(t.reply.at.phase, 'failed')
  await t.show({ ok: true, ask: ask(), state: 'open' })
  assert.equal(t.reply.at.phase, 'failed')
  t.reply.retry()
  assert.equal(t.reply.at.phase, 'pending')
})

test('several questions or several picks wait for Send', async () => {
  const t = await setup({ first: { ok: true, ask: ask('e1', [question(), question({ prompt: 'Who?', multi: true })]), state: 'open' } })
  t.reply.choose(0, 1)
  t.reply.submit()
  assert.equal(t.reply.at.phase, 'open')
  t.reply.choose(1, 0)
  t.reply.choose(1, 1)
  t.reply.choose(1, 0)
  t.reply.type(1, 'and me')
  assert.equal(t.timeouts.size, 0)
  t.reply.submit()
  await t.wait()
  assert.deepEqual(t.sent[0].picks, [{ options: [1], other: '' }, { options: [1], other: 'and me' }])
})

test('typed words replace the pick, and nothing is sent for spaces', async () => {
  const t = await setup()
  t.reply.type(0, '   ')
  t.reply.submit()
  assert.equal(t.timeouts.size, 0)
  t.reply.type(0, 'Tomorrow')
  t.reply.submit()
  await t.wait()
  assert.deepEqual(t.sent[0].picks, [{ options: [], other: 'Tomorrow' }])
})

test('an update during the three seconds does not disturb it, and a blocked question cannot be clicked', async () => {
  const t = await setup()
  t.reply.choose(0, 0)
  await t.show({ ok: true, ask: ask('e9'), state: 'open' })
  assert.equal(t.reply.at.ask.event, 'e1')
  t.reply.undo()
  await t.show({ ok: true, ask: ask('e9'), state: 'open', block: 'chat_closed' })
  t.reply.choose(0, 0)
  assert.equal(t.timeouts.size, 0)
})

test('a question that is closed, or gone from the board, can no longer be pressed', async () => {
  const t = await setup({ outs: [{ ok: false, reason: 'changed', now: { ok: true, ask: null } }] })
  t.reply.choose(0, 0)
  await t.wait()
  assert.deepEqual([t.reply.at.phase, t.reply.at.note], ['gone', 'Already closed'])
  for (const reason of ['not_an_item', 'not_ready']) {
    const other = await setup()
    await other.show({ ok: false, reason })
    assert.equal(other.reply.at.phase, reason === 'not_an_item' ? 'gone' : 'open')
    other.reply.choose(0, 0)
    assert.equal(other.reply.at.phase, reason === 'not_an_item' ? 'gone' : 'pending')
    other.reply.close()
  }
})

test('an answer that waits behind a running turn is marked as queued', async () => {
  const t = await setup({ outs: [{ ok: true, state: 'sent', said: ['Ship today'], queued: true }] })
  t.reply.choose(0, 0)
  await t.wait()
  assert.deepEqual([t.reply.at.phase, t.reply.at.queued], ['sent', true])
})

test('a question that cannot be read keeps waiting and can be read again', async () => {
  const t = await setup({ first: { ok: false, reason: 'unread' } })
  assert.deepEqual([t.reply.at.phase, t.reply.waiting], ['unread', true])
  assert.notEqual(t.reply.at.note, 'Already closed')
  await t.show({ ok: true, ask: ask(), state: 'open' })
  assert.equal(t.reply.at.phase, 'open')
})

test('a slow answer fills an empty card, and an older one never replaces a newer one', async () => {
  const waiting = []
  const reply = createReply({ request: () => new Promise((resolve) => waiting.push(resolve)) })
  const turn = () => new Promise((resolve) => setImmediate(resolve))
  void reply.load()
  void reply.load()
  void reply.load()
  waiting[1]({ ok: true, ask: ask('e2'), state: 'open' })
  await turn()
  assert.equal(reply.at.ask.event, 'e2')
  waiting[0]({ ok: true, ask: ask('e1'), state: 'open' })
  await turn()
  assert.equal(reply.at.ask.event, 'e2')
  waiting[2]({ ok: true, ask: ask('e3'), state: 'open' })
  await turn()
  assert.equal(reply.at.ask.event, 'e3')
})

test('a question the worker holds is there at once, and never replaces what is on the card', async () => {
  const reply = createReply({ request: async () => ({ ok: true, ask: ask('e1'), state: 'open' }) })
  reply.start(undefined)
  assert.equal(reply.at.phase, 'loading')
  reply.start({ ok: true, ask: ask('e1'), state: 'open' })
  assert.equal(reply.at.phase, 'open')
  reply.start({ ok: true, ask: ask('e0'), state: 'open' })
  assert.equal(reply.at.ask.event, 'e1')
})

test('leaving in the countdown keeps the question open and says it was not sent', async () => {
  const t = await setup()
  t.reply.choose(0, 0)
  const { half } = t.reply
  t.reply.close()
  await t.wait()
  assert.equal(t.sent.length, 0)
  const next = createReply({ half, request: async () => ({ ok: true, ask: ask(), state: 'open' }) })
  await next.load()
  await next.load()
  assert.deepEqual([next.at.phase, next.at.note, next.at.picks], ['open', 'Not sent', [{ options: [], other: '' }]])
})

test('half an answer goes along to the same question only, and never over a sent one', async () => {
  const two = [question(), question({ multi: true })]
  const t = await setup({ first: { ok: true, ask: ask('e1', two), state: 'open' } })
  assert.equal(t.reply.half, null)
  t.reply.type(0, 'Later')
  t.reply.choose(1, 1)
  const { half } = t.reply
  const next = async (event, state) => {
    const reply = createReply({ half, request: async () => ({ ok: true, ask: ask(event, two), state }) })
    await reply.load()
    return reply.at
  }
  assert.deepEqual((await next('e1', 'open')).picks, [{ options: [], other: 'Later' }, { options: [1], other: '' }])
  assert.deepEqual((await next('e2', 'open')).picks, [{ options: [], other: '' }, { options: [], other: '' }])
  assert.equal((await next('e1', 'sent')).phase, 'sent')
})
