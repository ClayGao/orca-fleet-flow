import { execFile as nodeExecFile } from 'node:child_process'
import { commands } from './core/commands.js'
import { makeRunner } from './core/runner.js'
import { makeCollector } from './core/collector.js'
import { snapshotKey, statusText } from './core/snapshot.js'

export const STATUS_ITEM = 'fleet-status'
export const PANEL_TTL_MS = 8000
export const FAST_MS = 1000
export const FULL_MS = 5000
export const STATUS_MS = 10000
export const EVENT_COALESCE_MS = 150
const TICK_MS = 250
const MAX_POST_BYTES = 240 * 1024

const codeOf = (error) => {
  const code = (error)?.code
  return typeof code === 'string' && /^[a-z0-9_.-]{1,48}$/i.test(code) ? code : 'error'
}

const normPath = (p) => (p.length > 1 ? p.replace(/\/+$/, '') : p)

export function createWorker(orca, deps = {}) {
  const now = deps.now ?? (() => Date.now())
  const timers = deps.timers ?? { setInterval, clearInterval, setTimeout, clearTimeout }
  const run = makeRunner((deps.execFile ?? nodeExecFile), now)
  const collector = makeCollector({ run, now })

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
  let loggedWorkspaceMatch = false
  let loggedEvent = false
  let stopped = false

  const panelOpen = () => now() - panelSeenAt < PANEL_TTL_MS

  function publish() {
    current = collector.build()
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

  async function openNode(input) {
    const id = input && typeof input === 'object' ? (input).id : null
    if (typeof id !== 'string' || !/^[a-z][a-z0-9-]{1,40}$/.test(id) || !current) return { ok: false, reason: 'unknown_node' }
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

  function hello() {
    panelSeenAt = now()
    if (!current) {
      current = collector.build()
      current.snapshot.seq = seq
    }
    return current.snapshot
  }

  orca.events.on('agent.status.changed', onAgentStatus)
  orca.events.on('workspace.created', onSignal)
  orca.events.on('workspace.removed', onSignal)
  orca.panels.handle('fleet.hello', () => hello())
  orca.panels.handle('fleet.ping', () => {
    panelSeenAt = now()
    return { ok: true, seq }
  })
  orca.panels.handle('fleet.open', (input) => openNode(input))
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
