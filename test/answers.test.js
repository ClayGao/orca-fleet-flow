import { test } from 'node:test'
import assert from 'node:assert/strict'
import { makeAnswers } from '../src/core/answers.js'
import { makeRunner } from '../src/core/runner.js'
import { answer as reply, askEvents, fakeCli, oldEvents } from './fixtures.js'

const uid = (n) => `0a1b2c3d-0000-4000-8000-${String(n).padStart(12, '0')}`
const REQUEST = uid(255)
const pick = (...options) => ({ options, other: '' })

function setup({ asks = true, send } = {}) {
  const cli = fakeCli({ asks })
  const sends = []
  const reads = []
  let outcome = send ?? 'ok'
  let state = null
  const execFile = (_file, args, options, cb) => {
    const done = (error, out) => setImmediate(() => cb(error, typeof out === 'string' ? out : JSON.stringify(out)))
    if (args[0] !== 'agent') {
      reads.push(args)
      return done(null, reply(cli, args))
    }
    if (args[1] === 'read') return done(null, { ok: true, result: { entries: [], ...(state ? { state } : {}) } })
    sends.push({ args, timeout: options.timeout })
    if (outcome === 'ok') return done(null, reply(cli, args))
    if (outcome === 'killed') return done({ killed: true, signal: 'SIGTERM' }, '')
    if (outcome === 'refused') return done({ code: 1 }, { ok: false, error: { code: 'agent_unavailable', message: 'SECRET' } })
    return done({ code: 1 }, { ok: false, error: { code: 'runtime_timeout', message: 'SECRET', data: { orchestrationRequestId: REQUEST } } })
  }
  let now = 1000
  const answers = makeAnswers({ run: makeRunner(execFile, () => now), now: () => now })
  return { answers, cli, sends, reads, item: (n) => ({ uid: uid(n) }), itemOf: (n) => cli.botItems.items.find((i) => i.number === n), set outcome(v) { outcome = v }, set state(v) { state = v }, later: (ms) => (now += ms) }
}
const textOf = ({ args }) => args.find((a) => a.startsWith('--text=')).slice(7)

test('the ask is read word for word, with detail, star and pick-several', async () => {
  const t = setup()
  const one = await t.answers.show(t.item(31))
  assert.equal(one.state, 'open')
  assert.deepEqual(one.ask.questions[0].options, [{ label: 'Ship today', detail: 'The old photos stay until Friday' }, { label: 'Wait for the photos', detail: '' }])
  assert.equal(one.ask.questions[0].recommended, 0)
  assert.equal((await t.answers.show(t.item(41))).ask.questions[0].multi, true)
  assert.equal((await t.answers.show(t.item(30))).ask, null)
  assert.equal(t.sends.length, 0)
})

test('an answer goes to the asking chat as the exact option text plus one line naming the question', async () => {
  const t = setup()
  assert.deepEqual(await t.answers.answer(t.item(31), 'e31', [pick(1)]), { ok: true, state: 'sent', said: ['Wait for the photos'], queued: false })
  assert.equal(t.sends.length, 1)
  assert.equal(t.sends[0].args[3], `orca_session_id:${t.itemOf(31).chat.id}`)
  assert.equal(t.sends[0].timeout, 75000)
  assert.equal(textOf(t.sends[0]), 'Wait for the photos\n(Answer to item #31, question: Ship the redesign today, or wait for the photos?)')
  assert.equal((await t.answers.show(t.item(31))).state, 'sent')
})

test('typed words, several picks and several questions are sent in one message', async () => {
  const t = setup()
  await t.answers.answer(t.item(31), 'e31', [{ options: [], other: ' 明天再說 --now ' }])
  assert.equal(textOf(t.sends[0]).split('\n')[0], '明天再說 --now')
  await t.answers.answer(t.item(41), 'e41', [pick(2, 0)])
  assert.equal(textOf(t.sends[1]).split('\n')[0], 'SPRING10, VIP20')
  await t.answers.answer(t.item(42), 'e42', [pick(1), pick(0)])
  assert.equal(textOf(t.sends[2]), 'Only the leads\n(Answer to item #42, question 1 of 2: Who gets the report?)\n\nToday\n(Answer to item #42, question 2 of 2: When does it go out?)')
})

test('two clicks at once, or one more after it was sent, send once', async () => {
  const t = setup()
  const both = await Promise.all([t.answers.answer(t.item(31), 'e31', [pick(0)]), t.answers.answer(t.item(31), 'e31', [pick(1)])])
  for (const out of both) assert.deepEqual(out, { ok: true, state: 'sent', said: ['Ship today'], queued: false })
  await t.answers.answer(t.item(31), 'e31', [pick(1)])
  assert.equal(t.sends.length, 1)
})

test('the item is read again before sending, and a changed or answered question sends nothing', async () => {
  const t = setup()
  await t.answers.show(t.item(31))
  const item = t.itemOf(31)
  const events = askEvents(item)
  t.cli.events = { 31: [...events, { ...events[1], id: 'e77' }] }
  item.question.eventId = 'e77'
  const changed = await t.answers.answer(t.item(31), 'e31', [pick(0)])
  assert.equal(changed.reason, 'changed')
  assert.equal(changed.now.ask.event, 'e77')
  t.cli.events[31].push({ id: 'e78', kind: 'commented', actor: { kind: 'owner' }, data: { answers: 'e77', text: 'x' } })
  assert.equal((await t.answers.answer(t.item(31), 'e77', [pick(0)])).now.ask, null)
  item.status = 'in_progress'
  assert.equal((await t.answers.answer(t.item(31), 'e77', [pick(0)])).reason, 'changed')
  assert.equal(t.sends.length, 0)
})

test('an uncertain send is retried with the same request id and the same text', async () => {
  const t = setup({ send: 'unknown' })
  const first = await t.answers.answer(t.item(31), 'e31', [pick(0)])
  assert.deepEqual(first, { ok: false, reason: 'unsure', code: 'runtime_timeout', canRetry: true, said: ['Ship today'] })
  assert.equal((await t.answers.show(t.item(31))).state, 'unsure')
  assert.equal((await t.answers.answer(t.item(31), 'e31', [pick(1)])).reason, 'unsure')
  t.outcome = 'ok'
  assert.deepEqual(await t.answers.answer(t.item(31), 'e31', [pick(1)]), { ok: true, state: 'sent', said: ['Ship today'], queued: false })
  for (const again of t.sends.slice(1)) {
    assert.equal(textOf(again), textOf(t.sends[0]))
    assert.deepEqual(again.args.slice(5, 7), ['--retry-request', REQUEST])
  }
  assert.equal(t.sends.length, 3)
})

test('a killed send has no request id, so it is never sent again', async () => {
  const t = setup({ send: 'killed' })
  assert.equal((await t.answers.answer(t.item(31), 'e31', [pick(0)])).canRetry, false)
  t.outcome = 'ok'
  assert.equal((await t.answers.answer(t.item(31), 'e31', [pick(0)])).reason, 'unsure')
  assert.equal(t.sends.length, 1)
})

test('a retry meant for an earlier worker sends nothing', async () => {
  const t = setup()
  const { boot } = await t.answers.show(t.item(31))
  assert.equal((await t.answers.answer(t.item(31), 'e31', [pick(0)], 'another')).reason, 'unsure')
  assert.equal(t.sends.length, 0)
  assert.equal((await t.answers.answer(t.item(31), 'e31', [pick(0)], boot)).ok, true)
})

test('a refused send reached no one, so the next click is a new send', async () => {
  const t = setup({ send: 'refused' })
  assert.deepEqual(await t.answers.answer(t.item(31), 'e31', [pick(0)]), { ok: false, reason: 'failed', code: 'agent_unavailable' })
  t.outcome = 'ok'
  assert.equal((await t.answers.answer(t.item(31), 'e31', [pick(1)])).ok, true)
  assert.ok(!t.sends[1].args.includes('--retry-request'))
})

test('answers that make no sense, commands and unclear chats send nothing', async () => {
  const t = setup()
  for (const picks of [[], [pick()], [pick(0, 1)], [pick(7)], [pick(-1)], [pick('0')], [{ options: [0], other: 'x' }], [pick(0), pick(0)], null]) {
    assert.equal((await t.answers.answer(t.item(31), 'e31', picks)).reason, 'bad_answer', JSON.stringify(picks))
  }
  assert.equal((await t.answers.answer(t.item(31), 'e31', [{ options: [], other: '/clear' }])).reason, 'text_refused')
  assert.equal((await t.answers.answer({ uid: uid(31), closed: true }, 'e31', [pick(0)])).reason, 'chat_closed')
  assert.equal((await t.answers.answer(null, 'e31', [pick(0)])).reason, 'not_an_item')
  const events = askEvents(t.itemOf(31))
  events[1].actor = { ...events[1].actor, chatId: uid(9) }
  t.cli.events = { 31: events }
  t.later(5000)
  assert.equal((await t.answers.show(t.item(31))).block, 'chat_changed')
  assert.equal((await t.answers.answer(t.item(31), 'e31', [pick(0)])).reason, 'chat_changed')
  assert.equal(t.sends.length, 0)
})

test('an answer to a chat that is in the middle of a turn says it is queued, also after reopening', async () => {
  const t = setup()
  t.state = 'working'
  assert.equal((await t.answers.answer(t.item(31), 'e31', [pick(1)])).queued, true)
  assert.equal((await t.answers.show(t.item(31))).queued, true)
  t.state = null
  assert.equal((await t.answers.answer(t.item(41), 'e41', [pick(1)])).queued, false)
  assert.equal(t.sends.length, 2)
})

test('a question that was closed after it was shown is not answered', async () => {
  const t = setup()
  await t.answers.show(t.item(31))
  t.itemOf(31).status = 'done'
  const out = await t.answers.answer(t.item(31), 'e31', [pick(1)])
  assert.deepEqual([out.reason, out.now.ask, t.sends.length], ['changed', null, 0])
})

test('a question far down a long history is shown and answered, and later reads start close to it', async () => {
  for (const before of [49, 50, 60, 230]) {
    const t = setup()
    const later = Array.from({ length: 3 }, (_, i) => ({ id: `e${950000 + i}`, kind: 'status', actor: { kind: 'bot' }, data: {}, at: 3 }))
    t.cli.events = { 31: [...oldEvents(before), ...askEvents(t.itemOf(31)), ...later] }
    const shown = await t.answers.show(t.item(31))
    assert.deepEqual([shown.ok, shown.state, shown.ask.questions[0].options.length], [true, 'open', 2])
    const first = t.reads.length
    assert.equal(first, Math.ceil((before + 5) / 50))
    assert.equal((await t.answers.answer(t.item(31), 'e31', [pick(1)])).ok, true)
    assert.ok(t.reads.length - first <= 2)
    assert.equal(t.sends.length, 1)
  }
})

test('an answer given on a later page still counts', async () => {
  const t = setup()
  t.cli.events = { 31: [...askEvents(t.itemOf(31)), ...oldEvents(80), { id: 'e960000', kind: 'commented', actor: { kind: 'owner' }, data: { answers: 'e31' }, at: 4 }] }
  assert.equal((await t.answers.show(t.item(31))).ask, null)
})

test('a waiting question that cannot be read is not called closed, and nothing is sent for it', async () => {
  const t = setup()
  t.cli.events = { 31: oldEvents(70) }
  assert.deepEqual(await t.answers.show(t.item(31)), { ok: false, reason: 'unread' })
  const out = await t.answers.answer(t.item(31), 'e31', [pick(1)])
  assert.deepEqual([out.ok, out.reason, out.code, t.sends.length], [false, 'not_read', 'unread', 0])
  t.itemOf(31).status = 'done'
  t.later(2000)
  assert.equal((await t.answers.show(t.item(31))).ask, null)
})

test('what the worker holds is handed over without a new read, and only for the question that is open now', async () => {
  const t = setup()
  const targets = (event = 'e31') => new Map([['a', { item: { uid: uid(31), event } }], ['b', { item: { uid: uid(41), event: 'e41' } }], ['c', { kind: 'none' }]])
  assert.deepEqual(t.answers.known(targets()), {})
  const read = await t.answers.show(t.item(31))
  const before = t.reads.length
  assert.deepEqual(t.answers.known(targets()), { a: read })
  assert.deepEqual(t.answers.known(targets('e99')), {})
  assert.deepEqual(t.answers.known(targets(null)), {})
  assert.equal(t.reads.length, before)
})
