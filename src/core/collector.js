import { commands, isDispatchId } from './commands.js'
import { pickBots, pickChats, pickItems, pickMessages, pickRunShow, pickRuns, pickWorker, pickWorktrees } from './pick.js'
import { FINAL_DISPATCH_STATES } from './text.js'
import { buildSnapshot } from './snapshot.js'

export const LIVE_WORKER_RECHECK_MS = 5000
export const RUN_RECHECK_MS = 60000
export const BOT_LIST_RECHECK_MS = 60000
export const MISSING_RECHECK_MS = 60000
export const MAX_WORKER_SHOWS_PER_ROUND = 60
export const WORKER_SHOW_CONCURRENCY = 4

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
    runs: [],
    runCoordinators: {},
    runsAt: {},
    errors: new Map(),
    timings: {},
    calls: 0
  }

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

  async function fetchBotData(what) {
    for (const bot of (state.bots ?? []).slice(0, 4)) {
      if (what.chats) {
        const chats = await runOne(commands.botChats(bot.name))
        if (chats) state.chats[bot.name] = pickChats(chats)
      }
      const items = await runOne(commands.botItems(bot.name))
      if (items) state.items[bot.name] = pickItems(items)
    }
    const names = new Set((state.bots ?? []).map((b) => b.name))
    for (const name of Object.keys(state.chats)) if (!names.has(name)) delete state.chats[name]
    for (const name of Object.keys(state.items)) if (!names.has(name)) delete state.items[name]
  }

  async function fetchMessages() {
    const result = await runOne(commands.inbox())
    if (result) state.messages = pickMessages(result)
  }

  async function fetchRuns() {
    const result = await runOne(commands.runList())
    if (!result) return
    state.runs = pickRuns(result)
    for (const id of state.runs) {
      if (state.runsAt[id] && now() - state.runsAt[id] < RUN_RECHECK_MS) continue
      const shown = await runOne(commands.runShow(id), { perId: true })
      state.runsAt[id] = now()
      if (shown) state.runCoordinators[id] = pickRunShow(shown).coordinator
    }
    const keep = new Set(state.runs)
    for (const id of Object.keys(state.runCoordinators)) if (!keep.has(id)) delete state.runCoordinators[id]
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
    return buildSnapshot({
      worktrees: state.worktrees,
      bots: state.bots,
      chats: state.chats,
      items: state.items,
      workers: state.workers,
      messages: state.messages,
      runCoordinators: state.runCoordinators,
      errors: [...state.errors].map(([cmd, code]) => ({ cmd, code })),
      now: now()
    })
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
  }

  return { state, round, build, wantedDispatches }
}
