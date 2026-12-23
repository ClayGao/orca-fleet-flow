import { test } from 'node:test'
import assert from 'node:assert/strict'
import { piecesOf } from '../src/ui/words.js'
import { pickTalk } from '../src/core/pick.js'

const plain = (text) => piecesOf(text).map((p) => p.text).join('')
const marked = (text) => piecesOf(text).filter((p) => p.bold || p.code).map((p) => `${p.bold ? 'b' : ''}${p.code ? 'c' : ''}:${p.text}`)

test('bold and code are marked, and their signs are gone', () => {
  assert.equal(plain('- **選單**：看 `npm test`'), '• 選單：看 npm test')
  assert.deepEqual(marked('紙在 **RICOH SP C360SFNw**（能印），跑 `a **b**`'), ['b:RICOH SP C360SFNw', 'c:a **b**'])
  assert.deepEqual(marked('**use `x` now**'), ['b:use ', 'bc:x', 'b: now'])
})

test('other signs are taken away and the words stay', () => {
  assert.equal(plain('# Title\n> quoted\n---\n*soft* and ~~old~~\n1. one'), 'Title\nquoted\nsoft and old\n1. one')
  assert.equal(plain('| a | b |\n|---|:-:|\n| 1 | 2 |'), 'a · b\n1 · 2')
  assert.deepEqual(piecesOf('[the PR](https://example.com/1)'), [{ text: 'the PR', url: 'https://example.com/1' }])
  assert.equal(plain('before\n```js\nconst a = "**"\n```\nafter'), 'before\nconst a = "**"\nafter')
  assert.equal(plain('**cut off in the mid…'), 'cut off in the mid…')
})

test('signs that are not markdown stay', () => {
  for (const text of ['2 * 3 * 4', 'src/**/a.js and lib/**/b.js', '*.js and *.css', 'f(**a, **b)', 'snake_case_name', '#35 is done', 'a | b', '-1 to 5', '<b>hi</b> & <script>'])
    assert.equal(plain(text), text)
})

test('NO_REPLY is left out only when it is the whole message of the agent', () => {
  const said = (text, role = 'assistant') => pickTalk({ entries: [{ kind: 'message', role, text }] }).entries.map((e) => e.text)
  assert.deepEqual(said('NO_REPLY'), [])
  assert.deepEqual(said(' NO_REPLY\n'), [])
  assert.deepEqual(said('NO_REPLY means nothing to say'), ['NO_REPLY means nothing to say'])
  assert.deepEqual(said('NO_REPLY', 'user'), ['NO_REPLY'])
})
