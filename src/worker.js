import { execFile as nodeExecFile } from 'node:child_process'
import { commands } from './core/commands.js'
import { makeRunner } from './core/runner.js'
import { makeCollector } from './core/collector.js'
import { snapshotKey, statusText } from './core/snapshot.js'
import { MAX_TALKS, makeTalks } from './core/talks.js'
import { makeAnswers } from './core/answers.js'
import { addressKind } from './core/resolve.js'
import { makeSays } from './core/says.js'
import { makeNotes, MAX_NOTES } from './core/notes.js'

export const STATUS_ITEM = 'fleet-status'
export const PANEL_TTL_MS = 8000
export const FAST_MS = 1000
export const FULL_MS = 5000
export const STATUS_MS = 10000
export const EVENT_COALESCE_MS = 150
export const BOARD_TTL_MS = 4000
export const BOARD_ANSWER_MS = 1700
export const SECOND_CLICK_MS = 10000
const TICK_MS = 250
const MAX_POST_BYTES = 240 * 1024

const codeOf = (error) => {
  const code = (error)?.code
  return typeof code === 'string' && /^[a-z0-9_.-]{1,48}$/i.test(code) ? code : 'error'
}

const isCardId = (value) => typeof value === 'string' && /^[a-z][a-z0-9-]{1,40}$/.test(value)

const normPath = (p) => (p.length > 1 ? p.replace(/\/+$/, '') : p)

export function createWorker(orca, deps = {}) {
  const now = deps.now ?? (() => Date.now())
  const timers = deps.timers ?? { setInterval, clearInterval, setTimeout, clearTimeout }
  const run = makeRunner((deps.execFile ?? nodeExecFile), now)
  const collector = makeCollector({ run, now })
  const talks = makeTalks({ run, now })
  const answers = makeAnswers({ run, now })
  const says = makeSays({ run })
  const notes = makeNotes({ run })

  let panelSeenAt = 0
  let busy = false
  let pending = null
  let lastFullAt = 0
  let lastFastAt = 0
  let lastStatusAt = 0
  let lastKey = ''
  let seq = 0
  let lastStatus = ''
  let current = null
  let coalesce = null
  let ticker = null
  const terminalByPane = new Map()
  const boards = new Map()
  let focus = null
  let lastShown = null
  let loggedWorkspaceMatch = false
  let loggedEvent = false
  let stopped = false

  const panelOpen = () => now() - panelSeenAt < PANEL_TTL_MS

  function build() {
    const next = collector.build()
    for (const node of next.snapshot.nodes) {
      const state = node.ask && answers.settled(next.targets.get(node.id)?.item)
      if (state) node.ask = { ...node.ask, state }
    }
    return next
  }

  function publish() {
    current = build()
    const { snapshot } = current
    const key = snapshotKey(snapshot)
    if (key !== lastKey) {
      lastKey = key
      seq++
      snapshot.seq = seq
      post(snapshot)
    }
    snapshot.seq = seq
    void updateStatusBar(snapshot)
  }

  function post(snapshot) {
    let payload = snapshot
    if (JSON.stringify(payload).length > MAX_POST_BYTES) {
      payload = { ...snapshot, links: [], nodes: snapshot.nodes.slice(0, 400), truncated: true }
    }
    try {
      const sent = orca.panels.post('fleet.snapshot', payload)
      if (sent && typeof sent.catch === 'function') sent.catch(() => {})
    } catch {
    }
  }

  async function updateStatusBar(snapshot) {
    let text = statusText(snapshot.totals)
    let tone = snapshot.totals.waiting > 0 ? 'warning' : 'neutral'
    let tooltip = `Fleet Flow: ${snapshot.totals.running} running · ${snapshot.totals.waiting} waiting · ${snapshot.totals.all} total. Click to open the board`
    if (snapshot.phase === 'loading') {
      text = 'Fleet Flow…'
      tooltip = 'Fleet Flow: no data yet'
    } else if (snapshot.phase === 'error') {
      text = "Fleet Flow: can't read"
      tone = 'danger'
      tooltip = `Fleet Flow: ${snapshot.errors.map((e) => `${e.cmd} ${e.code}`).join(', ')}`
    }
    const key = `${text}|${tone}|${tooltip}`
    if (key === lastStatus) return
    lastStatus = key
    try {
      await orca.host.call('statusBar.update', { id: STATUS_ITEM, text, tone, tooltip, visible: true })
    } catch (error) {
      lastStatus = ''
      orca.log(`statusBar.update failed: ${codeOf(error)}`)
    }
  }

  async function cycle(kind) {
    if (stopped) return
    if (busy) {
      if (kind !== 'fast') pending = pending === 'full' || kind === 'full' ? 'full' : 'status'
      return
    }
    busy = true
    const t = now()
    if (kind === 'full') lastFullAt = t
    if (kind === 'status') lastStatusAt = t
    lastFastAt = t
    try {
      await collector.round(kind, publish)
      publish()
      if (!loggedWorkspaceMatch && collector.state.worktrees) {
        loggedWorkspaceMatch = true
        void logWorkspaceMatch()
      }
    } catch (error) {
      orca.log(`round ${kind} failed: ${codeOf(error)}`)
    } finally {
      busy = false
    }
    if (pending) {
      const next = pending
      pending = null
      void cycle(next)
    }
  }

  function tick() {
    talks.sweep()
    if (busy) return
    const t = now()
    if (panelOpen()) {
      if (t - lastFullAt >= FULL_MS) void cycle('full')
      else if (t - lastFastAt >= FAST_MS) void cycle('fast')
    } else if (t - lastStatusAt >= STATUS_MS) {
      void cycle('status')
    }
  }

  function onSignal() {
    if (coalesce) return
    coalesce = timers.setTimeout(() => {
      coalesce = null
      void cycle(panelOpen() ? 'full' : 'status')
    }, EVENT_COALESCE_MS)
  }

  async function logWorkspaceMatch() {
    try {
      const listed = await orca.host.call('workspace.list', {})
      const rows = collector.state.worktrees ? collector.state.worktrees.rows : []
      const byPath = new Map(listed.workspaces.map((w) => [normPath(String(w.path)), w]))
      let pathHits = 0
      let idEqual = 0
      for (const row of rows) {
        const hit = byPath.get(normPath(row.path))
        if (hit) pathHits++
        if (hit && hit.id === row.worktreeId) idEqual++
      }
      orca.log(
        `workspace.list ${listed.workspaces.length} rows; CLI ${rows.length} rows; matched by path ${pathHits}; of those, id equals worktreeId ${idEqual}`
      )
    } catch (error) {
      orca.log(`workspace.list failed: ${codeOf(error)}`)
    }
  }

  function onAgentStatus(payload) {
    if (payload && typeof payload.paneKey === 'string' && typeof payload.terminalId === 'string') {
      terminalByPane.set(payload.paneKey, payload.terminalId)
    }
    if (!loggedEvent && payload) {
      loggedEvent = true
      const rows = collector.state.worktrees ? collector.state.worktrees.rows : []
      const paneKnown = rows.some((r) => r.agents.some((a) => a.paneKey === payload.paneKey))
      const wsAsCli = rows.some((r) => r.worktreeId === payload.workspaceId)
      const listIdAsCli = rows.some((r) => r.worktreeId === payload.workspaceListId)
      orca.log(
        `first agent.status.changed: paneKey in CLI ${paneKnown}; has terminalId ${typeof payload.terminalId === 'string'}; workspaceId equals a CLI worktreeId ${wsAsCli}; workspaceListId equals a CLI worktreeId ${listIdAsCli}`
      )
    }
    onSignal()
  }

  async function workspaceIdForPath(path) {
    const listed = await orca.host.call('workspace.list', {})
    const hit = listed.workspaces.find((w) => normPath(String(w.path)) === normPath(path))
    return hit ? String(hit.id) : null
  }

  function visibleBoards() {
    return [...boards].filter(([, seenAt]) => now() - seenAt < BOARD_TTL_MS).map(([panel]) => panel)
  }

  function showOnBoard(id) {
    const panels = visibleBoards()
    if (!panels.length) return Promise.resolve(false)
    if (focus) focus.settle(false)
    return new Promise((resolve) => {
      const n = Math.max(now(), focus ? focus.n + 1 : 0)
      const timer = timers.setTimeout(() => focus && focus.n === n && focus.settle(false), BOARD_ANSWER_MS)
      focus = {
        id,
        n,
        open: true,
        until: now() + BOARD_ANSWER_MS,
        waiting: new Set(panels),
        settle: (shown) => {
          if (!focus || focus.n !== n || !focus.open) return
          focus.open = false
          if (!shown) focus.waiting.clear()
          timers.clearTimeout(timer)
          resolve(shown)
        }
      }
      for (const panel of panels) {
        try {
          orca.panels.post('fleet.focus', { id, n }, { panel })
        } catch {
        }
      }
    })
  }

  function onShown(input, context) {
    if (!focus || !input || typeof input !== 'object' || input.n !== focus.n) return { ok: true }
    focus.waiting.delete(context?.panel?.id)
    if (input.shown === true) focus.settle(true)
    else if (!focus.waiting.size) focus.settle(false)
    return { ok: true }
  }

  async function onOpen(input, context) {
    const id = input && typeof input === 'object' ? input.id : null
    const fromSidebar = context && context.panel && context.panel.surface === 'panel'
    if (fromSidebar && input?.direct !== true && isCardId(id) && current && current.targets.has(id) && current.snapshot.nodes.some((node) => node.id === id && node.kind !== 'wait')) {
      const again = lastShown && lastShown.id === id && now() - lastShown.at < SECOND_CLICK_MS
      lastShown = null
      if (!again && (await showOnBoard(id))) {
        lastShown = { id, at: now() }
        return { ok: true, how: 'board' }
      }
    }
    return openNode(input)
  }

  async function readTalks(input) {
    const asked = input && typeof input === 'object' && Array.isArray(input.cards) ? input.cards.slice(0, MAX_TALKS) : []
    const wanted = []
    for (const card of asked) {
      const id = card && typeof card === 'object' ? card.id : null
      const target = isCardId(id) && current ? current.targets.get(id) : null
      if (target && target.session) wanted.push({ id, session: target.session, rev: typeof card.rev === 'string' ? card.rev : '' })
    }
    return { talks: await talks.read(wanted, senderName) }
  }

  function senderName(address) {
    if (addressKind(address) === 'orca') return 'Orca'
    if (!current) return null
    const { nodes } = current.snapshot
    const id = current.senderOf(address)
    const node = nodes.find((n) => n.id === id)
    if (!node) return null
    if (node.kind === 'chat') return nodes.find((n) => n.id === node.parent && n.kind === 'bot')?.title ?? node.title
    return node.title.replace(/^[\w-]+ · /, '')
  }

  const itemOf = (input) => {
    const id = input && typeof input === 'object' ? input.id : null
    return isCardId(id) && current ? current.targets.get(id)?.item ?? null : null
  }

  async function readNotes(input) {
    const ids = input && typeof input === 'object' && Array.isArray(input.cards) ? input.cards.slice(0, MAX_NOTES) : []
    return { notes: await notes.read(ids.map((id) => ({ id, uid: itemOf({ id })?.uid }))) }
  }

  async function onAnswer(input) {
    if (!current) return { ok: false, reason: 'not_ready' }
    const out = await answers.answer(itemOf(input), input?.event, input?.picks, input?.boot)
    publish()
    if (!out.ok) orca.log(`an answer was not confirmed: ${out.reason} ${out.code ?? ''}`.trim())
    return out
  }

  async function onSay(input) {
    const id = input && typeof input === 'object' ? input.id : null
    const session = isCardId(id) && current ? current.targets.get(id)?.session : null
    if (session && current.snapshot.nodes.find((node) => node.id === id)?.state === 'waiting') return { ok: false, reason: 'failed', code: 'asking' }
    const out = await says.say(session, input?.key, input?.text, input?.boot)
    if (!out.ok) orca.log(`a message was not confirmed: ${out.reason} ${out.code ?? ''}`.trim())
    return out
  }

  function onPing(input, context) {
    panelSeenAt = now()
    const panel = context && context.panel && context.panel.surface === 'editor' ? context.panel.id : null
    if (!panel) return { ok: true, seq }
    if (input && typeof input === 'object' && input.visible === true) boards.set(panel, now())
    else boards.delete(panel)
    return { ok: true, seq, ...(focus && focus.waiting.has(panel) && now() < focus.until ? { focus: { id: focus.id, n: focus.n } } : {}) }
  }

  async function openNode(input) {
    const id = input && typeof input === 'object' ? (input).id : null
    if (!isCardId(id) || !current) return { ok: false, reason: 'unknown_node' }
    const target = current.targets.get(id)
    if (!target || target.kind === 'none') return { ok: false, reason: 'not_openable' }
    try {
      const workspaceId = await workspaceIdForPath(target.path)
      if (target.kind === 'agent') {
        let terminalId = target.paneKey ? terminalByPane.get(target.paneKey) ?? null : null
        let how = 'terminal-from-event'
        if (!terminalId && workspaceId && target.address) {
          const listed = await orca.host.call('terminal.list', { workspaceId })
          terminalId = listed.terminals.some((t) => t.id === target.address) ? target.address : null
          how = 'terminal-by-address'
          orca.log(`terminal.list ${listed.terminals.length} terminals; CLI address matched ${terminalId ? 1 : 0}`)
        }
        if (terminalId) {
          const r = await orca.host.call('terminal.focus', { terminalId })
          if (r && r.focused) return { ok: true, how }
        }
      }
      if (!workspaceId) return { ok: false, reason: 'workspace_not_found' }
      await orca.host.call('workspace.open', { workspaceId })
      return { ok: true, how: 'workspace' }
    } catch (error) {
      return { ok: false, reason: codeOf(error) }
    }
  }

  function hello(input) {
    panelSeenAt = now()
    if (!current) {
      current = build()
      current.snapshot.seq = seq
    }
    return input?.asks === true ? { ...current.snapshot, asks: answers.known(current.targets) } : current.snapshot
  }

  orca.events.on('agent.status.changed', onAgentStatus)
  orca.events.on('workspace.created', onSignal)
  orca.events.on('workspace.removed', onSignal)
  orca.panels.handle('fleet.hello', (input) => hello(input))
  orca.panels.handle('fleet.ping', onPing)
  orca.panels.handle('fleet.open', onOpen)
  orca.panels.handle('fleet.talks', readTalks)
  orca.panels.handle('fleet.shown', onShown)
  orca.panels.handle('fleet.ask', (input) => (current ? answers.show(itemOf(input), input?.reuse === true) : { ok: false, reason: 'not_ready' }))
  orca.panels.handle('fleet.notes', readNotes)
  orca.panels.handle('fleet.answer', onAnswer)
  orca.panels.handle('fleet.say', onSay)
  orca.commands.register('fleet-flow.show', async () => {
    const r = await run(commands.pluginOpen())
    panelSeenAt = now()
    if (r.ok) return undefined
    orca.log(`plugin open failed: ${r.code}`)
    return `Fleet Flow: could not open the panel (${r.code})`
  })

  function start() {
    if (ticker) return
    ticker = timers.setInterval(tick, TICK_MS)
    void cycle('full')
  }
  function stop() {
    stopped = true
    if (ticker) timers.clearInterval(ticker)
    if (coalesce) timers.clearTimeout(coalesce)
    ticker = null
    coalesce = null
  }
  if (deps.autostart !== false) start()

  return { start, stop, cycle, tick, openNode, hello, collector, terminalByPane, get current() { return current }, get busy() { return busy } }
}

let instance = null

export default function activate(orca) {
  instance = createWorker(orca)
}

export function deactivate() {
  if (instance) instance.stop()
  instance = null
}
