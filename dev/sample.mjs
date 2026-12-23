import { answer, boardCli } from '../test/fixtures.js'

export function sampleCli() {
  const now = Date.now()
  let shape = { run: 3, asks: 3 }
  let change = (cli) => cli
  let cli = boardCli({ now, ...shape })
  const calls = {}
  const spawn = (_file, args, _options, done) => {
    const key = args.slice(0, args[1] === 'item' ? 3 : 2).join(' ')
    calls[key] = (calls[key] ?? 0) + 1
    const got = answer(change(cli), args)
    setTimeout(() => done(got.ok ? null : { code: 1 }, JSON.stringify(got), ''), 15)
  }
  const set = (next) => {
    const { reask, ...more } = next
    shape = { ...shape, ...more }
    cli = boardCli({ now, ...shape })
    change = reask ? (all) => ({ ...all, botItems: { ...all.botItems, items: all.botItems.items.map((it) => (it.number === reask ? { ...it, question: { ...it.question, eventId: 'e99' } } : it)) } }) : (all) => all
  }
  return { spawn, set, calls }
}
