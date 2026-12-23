import { commands, isDispatchId, isItemCursor, isRunId } from './commands.js'
import { pickBots, pickChats, pickItems, pickMessages, pickRunShow, pickRuns, pickWorker, pickWorktrees } from './pick.js'
import { FINAL_DISPATCH_STATES } from './text.js'
import { buildSnapshot } from './snapshot.js'
import { makeHues } from './hues.js'

export const LIVE_WORKER_RECHECK_MS = 5000
export const RUN_RECHECK_MS = 60000
export const BOT_LIST_RECHECK_MS = 60000
export const MISSING_RECHECK_MS = 60000
export const MAX_WORKER_SHOWS_PER_ROUND = 60
export const WORKER_SHOW_CONCURRENCY = 4
export const MAX_ITEM_PAGES = 10
export const MAX_RUN_PAGES = 10

const HARD_FAILURE = /^(timeout|runtime_unavailable|spawn_failed|bad_output|E[A-Z_]+|exit_\d+|SIG[A-Z]+)$/

export function makeCollector({ run, now = () => Date.now() }) {
  const state = {
    worktrees: null,
    bots: null,
    botsAt: 0,
    chats: {},
    items: {},
    workers: {},
    workersAt: {},
    missingAt: {},
    messages: null,
    runCoordinators: {},
    runsAt: {},
    errors: new Map(),
    timings: {},
    calls: 0,
    full: false
  }

  const paint = makeHues()

  async function runOne(command, options = {}) {
    state.calls++
    const r = await run(command)
    state.timings[command.label] = r.ms
    if (r.ok) {
      if (!options.perId) state.errors.delete(command.label)
      return r.result
    }
    if (!options.perId || HARD_FAILURE.test(r.code)) state.errors.set(command.label, r.code)
    return null
  }

  async function fetchWorktrees() {
    const result = await runOne(commands.worktreePs())
    if (result) state.worktrees = pickWorktrees(result)
  }

  async function fetchBots(force = false) {
    if (!force && state.bots && now() - state.botsAt < BOT_LIST_RECHECK_MS) return
    const result = await runOne(commands.botList())
    if (result) {
      state.bots = pickBots(result)
      state.botsAt = now()
    }
  }

  async function fetchItems(bot) {
    const result = await runOne(commands.botItems(bot))
    if (!result) return null
    const newest = pickItems(result)
    if (!newest.cursor) return newest
    const byNumber = new Map(newest.items.map((i) => [i.number, i]))
    let cursor = null
    for (let page = 0; page < MAX_ITEM_PAGES; page++) {
      const more = await runOne(commands.openItems(bot, cursor))
      if (!more) return null
      const open = pickItems(more)
      for (const item of open.items) byNumber.set(item.number, item)
      cursor = open.cursor
      if (!isItemCursor(cursor)) break
    }
    return { items: [...byNumber.values()], cursor }
  }

  async function fetchBotData(what) {
    for (const bot of (state.bots ?? []).slice(0, 4)) {
      if (what.chats) {
        const chats = await runOne(commands.botChats(bot.name))
        if (chats) state.chats[bot.name] = pickChats(chats)
      }
      const items = await fetchItems(bot.name)
      if (items) state.items[bot.name] = items
    }
    const names = new Set((state.bots ?? []).map((b) => b.name))
    for (const name of Object.keys(state.chats)) if (!names.has(name)) delete state.chats[name]
    for (const name of Object.keys(state.items)) if (!names.has(name)) delete state.items[name]
  }

  async function fetchMessages() {
    const result = await runOne(commands.inbox())
    if (result) state.messages = pickMessages(result)
  }

  function namedRuns() {
    const ids = (state.messages ?? []).flatMap((m) => [m.from, m.to]).map((addr) => addr?.match(/^run:(.+)$/)?.[1])
    return new Set(ids.filter(isRunId))
  }

  async function findRuns(wanted) {
    const missing = new Set(wanted)
    const found = []
    let cursor = null
    for (let page = 0; page < MAX_RUN_PAGES; page++) {
      const result = await runOne(commands.runList(cursor))
      if (!result) return { found, missing: [] }
      const listed = pickRuns(result)
      for (const id of listed.ids) if (missing.delete(id)) found.push(id)
      if (!missing.size || !listed.cursor || listed.cursor === cursor) break
      cursor = listed.cursor
    }
    return { found, missing: [...missing] }
  }

  async function fetchRuns() {
    const named = namedRuns()
    for (const id of Object.keys(state.runsAt)) {
      if (named.has(id)) continue
      delete state.runsAt[id]
      delete state.runCoordinators[id]
    }
    const due = [...named].filter((id) => !state.runsAt[id] || now() - state.runsAt[id] >= RUN_RECHECK_MS)
    if (!due.length) return
    const { found, missing } = await findRuns(due)
    for (const id of missing) {
      state.runsAt[id] = now()
      delete state.runCoordinators[id]
    }
    for (const id of found) {
      const shown = await runOne(commands.runShow(id), { perId: true })
      state.runsAt[id] = now()
      if (shown) state.runCoordinators[id] = pickRunShow(shown).coordinator
    }
  }

  function wantedDispatches() {
    const ids = []
    const seen = new Set()
    const push = (id) => {
      if (isDispatchId(id) && !seen.has(id)) {
        seen.add(id)
        ids.push((id))
      }
    }
    for (const bot of Object.values(state.items)) for (const item of bot.items) for (const link of item.links) push(link.ref)
    for (const m of state.messages ?? []) {
      push(m.payload.dispatchId)
      for (const addr of [m.from, m.to]) if (addr) push(addr.replace(/^dispatch:/, ''))
    }
    return ids
  }

  async function fetchWorkers() {
    const t = now()
    const due = wantedDispatches().filter((id) => {
      const known = state.workers[id]
      if (!known) return !state.missingAt[id] || t - state.missingAt[id] >= MISSING_RECHECK_MS
      if (FINAL_DISPATCH_STATES.has(known.state)) return false
      return t - (state.workersAt[id] ?? 0) >= LIVE_WORKER_RECHECK_MS
    })
    const queue = due.slice(0, MAX_WORKER_SHOWS_PER_ROUND)
    const lane = async () => {
      for (let id = queue.shift(); id; id = queue.shift()) {
        const result = await runOne(commands.workerShow(id), { perId: true })
        if (result) {
          state.workers[id] = pickWorker(result)
          state.workersAt[id] = now()
          delete state.missingAt[id]
        } else {
          state.missingAt[id] = now()
        }
      }
    }
    await Promise.all(Array.from({ length: WORKER_SHOW_CONCURRENCY }, lane))
  }

  function build() {
    const built = buildSnapshot({
      worktrees: state.worktrees,
      bots: state.bots,
      chats: state.chats,
      items: state.items,
      workers: state.workers,
      messages: state.messages,
      runCoordinators: state.runCoordinators,
      errors: [...state.errors].map(([cmd, code]) => ({ cmd, code })),
      full: state.full,
      now: now()
    })
    paint(built.snapshot, now())
    return built
  }

  async function round(kind, onPartial) {
    await fetchWorktrees()
    if (kind === 'fast') return
    if (onPartial) onPartial()
    if (kind === 'status') {
      await fetchBots()
      await fetchBotData({ chats: false })
      return
    }
    await fetchBots()
    await fetchBotData({ chats: true })
    await fetchMessages()
    if (onPartial) onPartial()
    await fetchRuns()
    await fetchWorkers()
    state.full = true
  }

  return { state, round, build, wantedDispatches }
}
