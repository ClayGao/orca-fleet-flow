import { answer, fakeCli } from '../test/fixtures.js'
import { makeAnswers } from '../src/core/answers.js'
import { createAsk, createJump } from '../src/ui/ask.js'

const params = new URL(location.href).searchParams
const numbers = (params.get('items') ?? '31,40,41,42').split(',').map(Number)
document.documentElement.className = params.get('theme') === 'dark' ? 'dark' : 'light'
const world = document.getElementById('world')

const cli = fakeCli({ asks: true })
const recorded = []
globalThis.preview = { recorded, cli, opened: 0, outcome: params.get('send') ?? 'ok' }
const answers = makeAnswers({
  run: async ({ args }) => {
    if (args[0] === 'agent' && args[1] === 'send') {
      recorded.push(args)
      await new Promise((resolve) => setTimeout(resolve, 300))
      if (globalThis.preview.outcome === 'unsure') return { ok: false, code: 'runtime_timeout', requestId: '0a1b2c3d-0000-4000-8000-0000000000ff' }
      if (globalThis.preview.outcome === 'failed') return { ok: false, code: 'agent_unavailable' }
    }
    const got = answer(cli, args)
    return got.ok ? { ok: true, result: got.result } : { ok: false, code: got.error.code }
  }
})
const open = () => globalThis.preview.opened++

for (const number of numbers) {
  const item = { uid: cli.botItems.items.find((i) => i.number === number).uid }
  const holder = document.createElement('div')
  holder.className = 'holder'
  const ask = createAsk({
    open,
    request: (name, input) => (name === 'fleet.ask' ? answers.show(item) : answers.answer(item, input.event, input.picks, input.boot)),
    onState: (waiting) => holder.classList.toggle('waiting', waiting)
  })
  holder.appendChild(ask.el)
  world.appendChild(holder)
  void ask.load()
}
if (params.get('jump') === '1') {
  const holder = document.createElement('div')
  holder.className = 'holder waiting'
  const jump = createJump({ open })
  jump.say('The photos are not here yet. Ship with the old ones?', 'The test fails on the empty cart. That is a real gap, not a flaky test.')
  holder.appendChild(jump.el)
  world.appendChild(holder)
}
