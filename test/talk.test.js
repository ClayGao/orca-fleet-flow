import { test } from 'node:test'
import assert from 'node:assert/strict'
import { pickTalk } from '../src/core/pick.js'
import { makeTalks } from '../src/core/talks.js'
import { mailText } from './fixtures.js'

const FROM = 'orca_session_id:11111111-1111-4111-8111-111111111111'
const said = (text, role = 'user') => pickTalk({ entries: [{ kind: 'message', role, text }] }).entries

test('agent mail becomes sender, subject and body, without the fixed notes', () => {
  assert.deepEqual(said(mailText(FROM, 'Two things', 'First.\n\nSecond.')), [{ kind: 'mail', from: FROM, subject: 'Two things', text: 'First.\n\nSecond.' }])
  const two = said(`${mailText(FROM, 'One', 'a')}\n\n${mailText('structworker_ab-1', 'Two', 'b')}`)
  assert.deepEqual(two.map((e) => [e.kind, e.from, e.subject, e.text]), [['mail', FROM, 'One', 'a'], ['mail', 'structworker_ab-1', 'Two', 'b']])
})

test('what Orca adds under a mail is not shown either', () => {
  const entries = said(`${mailText('orca:items', 'Your owner updated', 'Done.')}\n\n[Orca: if this needs an answer, give it on the item.]`)
  assert.deepEqual(entries.map((e) => [e.kind, e.text]), [['mail', 'Done.']])
  assert.deepEqual(said('[Orca: is this shown?] Yes, I typed it').map((e) => e.kind), ['message'])
})

test('words a person typed are never folded into mail', () => {
  assert.deepEqual(said(`${mailText(FROM, 'One', 'a')}\n\nAnd this is from me`).map((e) => [e.kind, e.text]), [['mail', 'a'], ['message', 'And this is from me']])
  const quoted = `Look at this:\n${mailText(FROM, 'One', 'a')}`
  assert.deepEqual(said(quoted).map((e) => e.kind), ['message'])
  assert.deepEqual(said(mailText(FROM, 'One', 'a'), 'assistant').map((e) => e.kind), ['message'])
})

test('the panel gets a name for the sender, never the address', async () => {
  const run = async () => ({ ok: true, result: { entries: [{ kind: 'message', role: 'user', text: mailText(FROM, 'One', 'a') }] } })
  const talks = makeTalks({ run })
  const [first] = await talks.read([{ id: 'c1', session: FROM, rev: '' }], () => null)
  assert.equal(first.talk.entries[0].from, 'another agent')
  const [named] = await talks.read([{ id: 'c1', session: FROM, rev: first.rev }], (address) => (address === FROM ? 'Helper bot' : null))
  assert.equal(named.talk.entries[0].from, 'Helper bot')
  assert.ok(!JSON.stringify([first, named]).includes('11111111-1111'))
})
