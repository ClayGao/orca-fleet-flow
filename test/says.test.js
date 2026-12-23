import { test } from 'node:test'
import assert from 'node:assert/strict'
import { makeSays } from '../src/core/says.js'
import { makeRunner } from '../src/core/runner.js'
import { ORCA_BIN } from '../src/core/commands.js'

const CHAT = 'orca_session_id:11111111-1111-4111-8111-111111111111'
const key = (n) => `0a1b2c3d-0000-4000-8000-${String(n).padStart(12, '0')}`

function setup(entries = []) {
  const sends = []
  const kit = { sends, outcome: 'ok', entries }
  const execFile = (file, args, options, cb) => {
    const done = (error, out) => setImmediate(() => cb(error, out && JSON.stringify(out)))
    if (args[1] === 'read') return done(null, { ok: true, result: { entries: kit.entries, ...(kit.state ? { state: kit.state } : {}) } })
    sends.push({ file, args, options })
    if (kit.outcome === 'ok') return done(null, { ok: true, result: { status: 'accepted' } })
    if (kit.outcome === 'killed') return done({ killed: true }, null)
    if (kit.outcome === 'refused') return done({ code: 1 }, { ok: false, error: { code: 'agent_unavailable', message: 'SECRET' } })
    return done({ code: 1 }, { ok: false, error: { code: 'runtime_timeout', data: { orchestrationRequestId: key(255) } } })
  }
  kit.says = makeSays({ run: makeRunner(execFile) })
  return kit
}

test('typed words reach the chat as one plain argument, whatever they look like', async () => {
  const t = setup()
  const texts = ['--now', '-rf / ; echo $(whoami) `id` && "quoted" \'too\'', '--retry-request=x', '第一行\n第二行 | cat > /tmp/x']
  for (const [i, text] of texts.entries()) assert.equal((await t.says.say(CHAT, key(i), text)).ok, true)
  t.sends.forEach(({ file, args, options }, i) => {
    assert.equal(file, ORCA_BIN)
    assert.equal(options.shell, false)
    assert.deepEqual(args, ['agent', 'send', '--id', CHAT, `--text=${texts[i]}`, '--json'])
  })
})

test('pressing twice sends once, and a new message is a new send', async () => {
  const t = setup()
  const both = await Promise.all([t.says.say(CHAT, key(1), 'Go on'), t.says.say(CHAT, key(1), 'Go on')])
  assert.ok(both.every((r) => r.ok))
  assert.equal((await t.says.say(CHAT, key(1), 'Go on')).ok, true)
  assert.equal(t.sends.length, 1)
  assert.equal((await t.says.say(CHAT, key(1), 'Something else')).ok, false)
  await t.says.say(CHAT, key(2), 'Go on')
  assert.equal(t.sends.length, 2)
})

test('nothing is sent while the agent waits for an answer or a permission', async () => {
  for (const kind of ['question', 'approval']) {
    const t = setup([{ kind, pending: true }])
    const out = await t.says.say(CHAT, key(1), 'Yes')
    assert.deepEqual([out.reason, out.code, t.sends.length], ['failed', 'asking', 0])
    t.entries = [{ kind, pending: false }]
    assert.equal((await t.says.say(CHAT, key(1), 'Yes')).ok, true)
  }
})

test('an unsure send is only repeated with its own request id, and a refused one can be sent again', async () => {
  const t = setup()
  t.outcome = 'lost'
  const first = await t.says.say(CHAT, key(1), 'Go on')
  assert.deepEqual([first.reason, first.canRetry], ['unsure', true])
  t.outcome = 'ok'
  assert.equal((await t.says.say(CHAT, key(1), 'Go on', first.boot)).ok, true)
  assert.deepEqual(t.sends[1].args.slice(5, 7), ['--retry-request', key(255)])
  assert.deepEqual(await t.says.say(CHAT, key(1), 'Go on', 'another-worker'), { ok: false, reason: 'unsure', canRetry: false })
  t.outcome = 'killed'
  assert.equal((await t.says.say(CHAT, key(3), 'Go on')).canRetry, false)
  assert.equal((await t.says.say(CHAT, key(3), 'Go on')).ok, false)
  assert.equal(t.sends.length, 3)
  t.outcome = 'refused'
  const refused = await t.says.say(CHAT, key(4), 'Go on')
  assert.equal(refused.reason, 'failed')
  assert.ok(!JSON.stringify(refused).includes('SECRET'))
  t.outcome = 'ok'
  assert.equal((await t.says.say(CHAT, key(4), 'Go on')).ok, true)
})

test('empty text, commands and anything but a chat are refused before anything runs', async () => {
  const t = setup()
  for (const text of ['', '   ', '/clear', 'a\u202eb', null]) assert.equal((await t.says.say(CHAT, key(1), text)).reason, 'text_refused')
  for (const chat of [null, 'term_x', '11111111-1111-4111-8111-111111111111']) assert.equal((await t.says.say(chat, key(1), 'Hi')).reason, 'not_a_chat')
  assert.equal(t.sends.length, 0)
})

test('a message to an agent in the middle of a turn says it is queued', async () => {
  const t = setup()
  t.state = 'working'
  assert.equal((await t.says.say(CHAT, key(1), 'Go on')).queued, true)
  assert.equal((await t.says.say(CHAT, key(1), 'Go on')).queued, true)
  t.state = null
  assert.equal((await t.says.say(CHAT, key(2), 'Go on')).queued, false)
  assert.equal(t.sends.length, 2)
})
