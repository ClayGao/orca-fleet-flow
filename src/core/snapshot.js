import { CHECKS_WORDS, clip, dispatchWord, hash, messageWord } from './text.js'
import { addressKind, resolveAddress } from './resolve.js'
import { isSessionAddress } from './commands.js'

export const SNAPSHOT_VERSION = 1

const RANK = ({ running: 0, waiting: 1 })
const rankOf = (state) => (state === 'running' ? RANK.running : state === 'waiting' ? RANK.waiting : 2)

const byRankThenTime = (a, b) => a.rank - b.rank || (b.t ?? -Infinity) - (a.t ?? -Infinity) || (a.title < b.title ? -1 : a.title > b.title ? 1 : 0)

const ITEM_ORDER = Object.freeze({ active: 0, waiting: 1, normal: 2, dim: 3 })
const sessionOf = (id) => (isSessionAddress(`orca_session_id:${id}`) ? `orca_session_id:${id}` : null)

function agentState(agent) {
  if (agent.state === 'working') return { state: 'running', word: 'running' }
  if (agent.state === 'blocked' || agent.state === 'waiting') return { state: 'waiting', word: 'waiting' }
  if (agent.mainOutcome === 'failure') return { state: 'failed', word: 'failed' }
  if (agent.state === 'done') return { state: 'dim', word: 'done' }
  return { state: 'normal', word: 'open' }
}

function itemState(status) {
  switch (status) {
    case 'needs_you':
      return { state: 'waiting', word: 'waiting' }
    case 'in_progress':
      return { state: 'active', word: 'active' }
    case 'waiting':
      return { state: 'normal', word: 'on hold' }
    case 'planned':
      return { state: 'normal', word: 'planned' }
    case 'done':
      return { state: 'dim', word: 'done' }
    case 'canceled':
    case 'cancelled':
      return { state: 'dim', word: 'canceled' }
    default:
      return { state: 'normal', word: status }
  }
}

function workspaceState(status) {
  if (status === 'working') return { state: 'running', word: 'running' }
  if (status === 'inactive') return { state: 'dim', word: 'idle' }
  if (status === 'active') return { state: 'normal', word: 'open' }
  return { state: 'normal', word: status }
}

function prState(pr) {
  if (pr.state === 'merged') return { state: 'dim', word: 'merged' }
  if (pr.state === 'closed') return { state: 'dim', word: 'closed' }
  if (pr.checksStatus === 'failure') return { state: 'failed', word: 'CI failed' }
  if (pr.state === 'draft') return { state: 'normal', word: 'draft' }
  return { state: 'normal', word: 'open' }
}

function dispatchEdgeState(state) {
  if (state === 'failed' || state === 'abandoned') return 'failed'
  if (state === 'stopped' || state === 'succeeded' || state === 'completed' || state === 'canceled' || state === 'cancelled') return 'dim'
  if (state === 'working' || state === 'running') return 'running'
  return 'normal'
}

const prettyAgentType = (type) => (type === 'claude' ? 'Claude' : type === 'codex' ? 'Codex' : type)

export function buildSnapshot(data) {
  const nodes = new Map()
  const targets = new Map()
  const links = []
  const stats = {
    messages: 0,
    selfLoops: 0,
    ends: ({}),
    payloadAgrees: 0,
    payloadDisagrees: 0
  }

  const add = (node) => {
    let id = node.id
    for (let n = 2; nodes.has(id); n++) id = `${node.id}-${n}`
    const full = { ...node, id, children: ([]), rank: rankOf(node.state) }
    nodes.set(id, full)
    return full
  }
  const attach = (parent, child) => {
    const p = nodes.get(parent)
    if (p && !p.children.includes(child)) p.children.push(child)
  }

  const rows = data.worktrees ? data.worktrees.rows : []
  const bots = data.bots ?? []
  const botNames = new Set(bots.map((b) => b.name))

  const botNode = new Map()
  const chatBySession = new Map()
  const itemByDispatch = new Map()
  const itemsByWorkspace = new Map()
  let firstBotHomePath = null
  const botHomePath = new Map()
  for (const row of rows) if (row.botHome && row.bot) botHomePath.set(row.bot, row.path)
  for (const row of rows) if (row.botHome && !firstBotHomePath) firstBotHomePath = row.path

  const homeTarget = (botName) => {
    const path = botHomePath.get(botName) ?? (bots.length === 1 ? firstBotHomePath : null)
    return path ? { kind: 'workspace', path } : { kind: 'none' }
  }

  const homeAgentBySession = new Map()
  for (const row of rows) if (row.botHome) for (const a of row.agents) if (a.orcaSessionId) homeAgentBySession.set(a.orcaSessionId, a)

  for (const bot of bots) {
    const bid = add({ id: `b${hash(bot.name)}`, kind: 'bot', title: clip(bot.name), sub: '', state: 'normal', word: 'standby', t: null, click: true }).id
    botNode.set(bot.name, bid)
    targets.set(bid, homeTarget(bot.name))
    const chats = data.chats[bot.name] ?? []
    const items = data.items[bot.name]?.items ?? []
    for (const chat of chats) {
      if (!chat.id) continue
      const agent = homeAgentBySession.get(chat.id)
      let st = ({ state: 'normal', word: 'open' })
      if (chat.closed) st = { state: 'dim', word: 'closed' }
      else if (agent && agent.state === 'working') st = { state: 'running', word: 'running' }
      else if (agent && (agent.state === 'blocked' || agent.state === 'waiting')) st = { state: 'waiting', word: 'waiting' }
      const sub =
        st.state === 'running' && agent.toolName
          ? `using ${agent.toolName}`
          : `${chat.home ? 'Home chat' : 'chat'}${agent ? '' : chat.closed ? '' : ' · no open agent'}`
      const cid = add({ id: `c${hash(chat.id)}`, kind: 'chat', title: chat.title || '(untitled)', sub, ...st, t: chat.lastActivityAt, click: true, ...(sessionOf(chat.id) ? { talk: true } : {}) }).id
      chatBySession.set(chat.id, cid)
      attach(bid, cid)
      targets.set(cid, { ...homeTarget(bot.name), ...(sessionOf(chat.id) ? { session: sessionOf(chat.id) } : {}) })
      if (st.state === 'waiting') {
        const qid = add({ id: `q${cid}`, kind: 'wait', title: 'Your call', sub: 'This chat is waiting for you', state: 'waiting', word: 'waiting', t: chat.lastActivityAt, click: true }).id
        attach(cid, qid)
        targets.set(qid, homeTarget(bot.name))
      }
    }
    for (const item of items) {
      const st = itemState(item.status)
      const dispatchRefs = item.links.filter((l) => l.kind === 'dispatch' && l.ref).map((l) => l.ref)
      const sub = [dispatchRefs.length ? `dispatches ${dispatchRefs.length}` : '', item.links.length > dispatchRefs.length ? `links ${item.links.length - dispatchRefs.length}` : '']
        .filter(Boolean)
        .join(' · ')
      const iid = add({
        id: `i${hash(`${bot.name}#${item.number}`)}`,
        kind: 'item',
        title: clip(`#${item.number} ${item.title}`),
        sub: sub || 'not dispatched',
        ...st,
        t: item.lastActivityAt,
        click: true,
        ...(item.status === 'waiting' ? { wait: item.waitFor || 'On hold' } : {}),
        ...(item.ask ? { ask: item.ask } : {})
      }).id
      targets.set(iid, { ...homeTarget(bot.name), ...(item.uid ? { item: { uid: item.uid, event: item.event, closed: chats.some((c) => c.id === item.chatId && c.closed) } } : {}) })
      const parent = item.chatId && chatBySession.has(item.chatId) ? (chatBySession.get(item.chatId)) : bid
      attach(parent, iid)
      if (item.status === 'needs_you') {
        const qid = add({ id: `q${iid}`, kind: 'wait', title: 'Your call', sub: `#${item.number} is waiting for you`, state: 'waiting', word: 'waiting', t: item.lastActivityAt, click: true }).id
        attach(iid, qid)
        targets.set(qid, homeTarget(bot.name))
      }
      for (const ref of dispatchRefs) {
        if (!itemByDispatch.has(ref)) itemByDispatch.set(ref, iid)
        const worker = data.workers[ref]
        if (worker && worker.workspace) {
          const list = itemsByWorkspace.get(worker.workspace) ?? []
          const entry = list.find((e) => e.item === iid)
          if (entry) entry.dispatches.push(ref)
          else list.push({ item: iid, dispatches: [ref] })
          itemsByWorkspace.set(worker.workspace, list)
        }
      }
    }
  }

  const workspaceById = new Map()
  const agentByAddress = new Map()
  const nodeByPane = new Map()
  const parentPanes = new Map()
  const agentBySession = new Map()
  const repoGroups = new Map()

  for (const row of rows) {
    const st = workspaceState(row.status)
    const wid = add({
      id: `w${hash(row.worktreeId || row.path)}`,
      kind: 'workspace',
      title: row.displayName || '(no name)',
      sub: row.botHome ? `${row.repo} · bot home` : row.repo,
      ...st,
      t: row.lastActivityAt,
      click: Boolean(row.path)
    }).id
    if (row.worktreeId) workspaceById.set(row.worktreeId, wid)
    targets.set(wid, row.path ? { kind: 'workspace', path: row.path } : { kind: 'none' })

    for (const agent of row.agents) {
      if (row.botHome && agent.orcaSessionId && chatBySession.has(agent.orcaSessionId)) {
        const cid = (chatBySession.get(agent.orcaSessionId))
        if (agent.address) agentByAddress.set(agent.address, cid)
        if (agent.paneKey) nodeByPane.set(agent.paneKey, cid)
        continue
      }
      const ast = agentState(agent)
      const name = prettyAgentType(agent.agentType)
      const aid = add({
        id: `a${hash(`${row.worktreeId}|${agent.paneKey ?? agent.orcaSessionId ?? agent.address}`)}`,
        kind: 'agent',
        title: clip(agent.conversationName ? `${name} · ${agent.conversationName}` : name),
        sub: ast.state === 'running' ? (agent.toolName ? `using ${agent.toolName}` : 'thinking') : '',
        ...ast,
        t: agent.stateStartedAt,
        click: Boolean(row.path),
        ...(sessionOf(agent.orcaSessionId) ? { talk: true } : {}),
        ...(agent.childCount > 0 ? { badge: `+${agent.childCount} agents` } : {})
      }).id
      attach(wid, aid)
      if (agent.paneKey) nodeByPane.set(agent.paneKey, aid)
      if (agent.parentPaneKey) parentPanes.set(aid, agent.parentPaneKey)
      if (agent.address) agentByAddress.set(agent.address, aid)
      if (agent.orcaSessionId) agentBySession.set(agent.orcaSessionId, aid)
      targets.set(aid, { kind: 'agent', path: row.path, paneKey: agent.paneKey, address: agent.address, ...(sessionOf(agent.orcaSessionId) ? { session: sessionOf(agent.orcaSessionId) } : {}) })
      if (ast.state === 'waiting') {
        const qid = add({ id: `q${aid}`, kind: 'wait', title: 'Your call', sub: `${name} is waiting for you`, state: 'waiting', word: 'waiting', t: agent.stateStartedAt, click: true }).id
        attach(aid, qid)
        targets.set(qid, homeTarget(row.bot ?? bots[0]?.name ?? ''))
      }
    }

    if (row.linkedPR) {
      const pr = row.linkedPR
      const pst = prState(pr)
      const checks = Object.prototype.hasOwnProperty.call(CHECKS_WORDS, pr.checksStatus)
        ? CHECKS_WORDS[(pr.checksStatus)]
        : pr.checksStatus
      const pid = add({
        id: `p${hash(row.worktreeId || row.path)}`,
        kind: 'pr',
        title: clip(`#${pr.number ?? '?'} ${pr.title}`),
        sub: `${pr.state} · ${checks}`,
        ...pst,
        t: null,
        click: Boolean(pr.url),
        ...(pr.url ? { url: pr.url } : {})
      }).id
      attach(wid, pid)
      targets.set(pid, { kind: 'none' })
    }

    const fromItems = itemsByWorkspace.get(row.worktreeId) ?? []
    if (fromItems.length > 0) {
      const isLive = (e) => e.dispatches.some((ref) => dispatchEdgeState(String(data.workers[ref]?.state ?? 'unknown')) === 'running')
      const ranked = fromItems
        .map((e) => ({ ...e, node: (nodes.get(e.item)), live: isLive(e) ? 0 : 1 }))
        .sort((a, b) => (ITEM_ORDER[a.node.state] ?? 2) - (ITEM_ORDER[b.node.state] ?? 2) || a.live - b.live || byRankThenTime(a.node, b.node))
      ranked.forEach((entry, index) => {
        const states = entry.dispatches.map((ref) => String(data.workers[ref]?.state ?? 'unknown'))
        const live = states.find((s) => dispatchEdgeState(s) === 'running' || dispatchEdgeState(s) === 'normal')
        const shown = live ?? states[states.length - 1]
        const edge = { text: `dispatch ${dispatchWord(shown)}${entry.dispatches.length > 1 ? ` ×${entry.dispatches.length}` : ''}`, state: dispatchEdgeState(shown) }
        if (index === 0) {
          attach(entry.item, wid)
          const workspaceNode = (nodes.get(wid))
          workspaceNode.edge = edge
        } else {
          links.push({ id: `d${hash(entry.item + wid)}`, from: entry.item, to: wid, kind: 'dispatch', label: edge.text, tip: edge.text, state: edge.state })
        }
      })
    } else if (row.bot && botNames.has(row.bot)) {
      attach((botNode.get(row.bot)), wid)
    } else {
      const repo = row.repo || '(no repo)'
      const list = repoGroups.get(repo) ?? []
      list.push(wid)
      repoGroups.set(repo, list)
    }
  }

  const atPane = (pane) => {
    const session = pane?.match(/^structured-agent-session-([0-9a-f-]{36}):/)?.[1]
    return nodeByPane.get(pane) ?? chatBySession.get(session) ?? agentBySession.get(session)
  }
  for (const [id, pane] of parentPanes) {
    const sender = atPane(pane)
    if (sender && sender !== id) nodes.get(id).sender = sender
  }
  for (const [ref, item] of itemByDispatch) {
    const doer = atPane(data.workers[ref]?.pane)
    if (doer) nodes.get(item).doers = [...new Set([...(nodes.get(item).doers ?? []), doer])]
  }

  const dispatchByTerminal = new Map()
  const workers = new Map()
  for (const [id, w] of Object.entries(data.workers)) {
    workers.set(id, { workspace: w.workspace ?? null, terminal: w.terminal ?? null })
    if (w.terminal) dispatchByTerminal.set(w.terminal, id)
  }
  const ix = {
    chatBySession,
    agentByAddress,
    agentBySession,
    workspaceById,
    itemByDispatch,
    workers,
    dispatchByTerminal,
    runCoordinator: new Map(Object.entries(data.runCoordinators))
  }
  const unknownNodes = new Map()
  const unknownAddresses = new Map()
  const unknownNode = (kind) => {
    const existing = unknownNodes.get(kind)
    if (existing) return existing
    const uid = add({ id: `u-${kind}`, kind: 'unknown', title: `? ${kind}`, sub: '', state: 'dim', word: 'unmatched', t: null, click: false }).id
    unknownNodes.set(kind, uid)
    targets.set(uid, { kind: 'none' })
    return uid
  }
  const pairs = new Map()
  const seenUnknown = new Map()
  for (const m of data.messages ?? []) {
    if (!m.from) continue
    stats.messages++
    const ends = []
    for (const side of (['from', 'to'])) {
      const addr = m[side]
      if (!addr) {
        ends.push('')
        continue
      }
      const r = resolveAddress(addr, side, m, ix)
      const kind = addressKind(addr)
      const key = `${side}:${kind}`
      const s = (stats.ends[key] ??= { total: 0, matched: 0, via: {} })
      s.total++
      s.via[r.via] = (s.via[r.via] ?? 0) + 1
      if (r.node) {
        s.matched++
        ends.push(r.node)
      } else {
        const uid = unknownNode(kind === 'other' ? 'other' : kind)
        const set = seenUnknown.get(uid) ?? new Set()
        set.add(addr)
        seenUnknown.set(uid, set)
        ends.push(uid)
      }
      if (side === 'from' && m.payload.dispatchId && (kind === 'term' || kind === 'structworker')) {
        const exact = dispatchByTerminal.get(addr)
        if (exact) exact === m.payload.dispatchId ? stats.payloadAgrees++ : stats.payloadDisagrees++
      }
    }
    const [from, to] = ends
    if (!from || !to) continue
    if (from === to) {
      stats.selfLoops++
      continue
    }
    const key = `${from}>${to}`
    const pair = pairs.get(key) ?? { from, to, types: new Map() }
    pair.types.set(m.type, (pair.types.get(m.type) ?? 0) + 1)
    pairs.set(key, pair)
  }
  for (const [uid, set] of seenUnknown) {
    unknownAddresses.set(uid, set.size)
    const node = nodes.get(uid)
    if (node) node.sub = `unmatched addresses ${set.size}`
  }
  for (const [key, pair] of pairs) {
    const entries = [...pair.types.entries()].sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1))
    const named = entries.filter(([type]) => type !== 'heartbeat')
    const label = named.length ? named.map(([type, n]) => `${messageWord(type)} ${n}`).join(' · ') : 'messages'
    const tip = entries.map(([type, n]) => `${messageWord(type)} ${n}`).join(' · ')
    const state = named.some(([type]) => type === 'escalation' || type === 'question' || type === 'decision_gate') ? 'waiting' : 'normal'
    links.push({ id: `m${hash(key)}`, from: pair.from, to: pair.to, kind: 'msg', label, tip, state })
  }

  for (const bot of bots) {
    const bid = (botNode.get(bot.name))
    const node = (nodes.get(bid))
    const chatCount = (data.chats[bot.name] ?? []).length
    const itemCount = (data.items[bot.name]?.items ?? []).length
    node.sub = `chats ${chatCount} · items ${itemCount}`
  }

  const subtreeRank = new Map()
  const rankDeep = (id, seen) => {
    if (subtreeRank.has(id)) return (subtreeRank.get(id))
    const n = (nodes.get(id))
    let r = n.rank
    let t = n.t
    seen.add(id)
    for (const c of n.children) {
      if (seen.has(c)) continue
      r = Math.min(r, rankDeep(c, seen))
      const ct = (nodes.get(c)).sortT
      if (ct != null && (t == null || ct > t)) t = ct
    }
    n.sortT = t
    subtreeRank.set(id, r)
    return r
  }
  for (const id of nodes.keys()) rankDeep(id, new Set())
  for (const bid of botNode.values()) {
    const node = (nodes.get(bid))
    if (subtreeRank.get(bid) === RANK.running) {
      node.state = 'running'
      node.word = 'running'
    }
  }
  const sortIds = (ids) =>
    [...ids].sort((a, b) => {
      const na = (nodes.get(a))
      const nb = (nodes.get(b))
      return (subtreeRank.get(a)) - (subtreeRank.get(b)) || (nb.sortT ?? -Infinity) - (na.sortT ?? -Infinity) || (na.title < nb.title ? -1 : 1)
    })

  const ordered = []
  const groups = []
  const placed = new Set()
  const walk = (id, depth, group, parent) => {
    if (placed.has(id)) return
    placed.add(id)
    const n = (nodes.get(id))
    const { children, rank, sortT, ...rest } = n
    ordered.push({ ...rest, depth, group, parent })
    for (const c of sortIds(children)) walk(c, depth + 1, group, id)
  }
  const addGroup = (gid, kind, title, roots) => {
    const start = ordered.length
    for (const r of sortIds(roots)) walk(r, 0, gid, null)
    const inGroup = ordered.slice(start)
    groups.push({
      id: gid,
      kind,
      title,
      running: inGroup.filter((n) => n.state === 'running' && (n.kind === 'agent' || n.kind === 'chat')).length,
      waiting: inGroup.filter((n) => n.kind === 'wait').length,
      all: inGroup.filter((n) => n.kind !== 'wait' && (kind === 'unknown' || n.kind !== 'unknown')).length
    })
  }
  for (const bot of bots) addGroup(`g-bot-${hash(bot.name)}`, 'bot', bot.name, [(botNode.get(bot.name))])
  const repoOrder = [...repoGroups.entries()].sort((a, b) => {
    const ra = Math.min(...a[1].map((id) => (subtreeRank.get(id))))
    const rb = Math.min(...b[1].map((id) => (subtreeRank.get(id))))
    const ta = Math.max(...a[1].map((id) => (nodes.get(id)).sortT ?? -Infinity))
    const tb = Math.max(...b[1].map((id) => (nodes.get(id)).sortT ?? -Infinity))
    return ra - rb || tb - ta || (a[0] < b[0] ? -1 : 1)
  })
  for (const [repo, ids] of repoOrder) addGroup(`g-repo-${hash(repo)}`, 'repo', repo, ids)
  if (unknownNodes.size) addGroup('g-unknown', 'unknown', 'Unmatched ends', [...unknownNodes.values()])

  const totals = {
    running: ordered.filter((n) => n.state === 'running' && (n.kind === 'agent' || n.kind === 'chat')).length,
    waiting: ordered.filter((n) => n.kind === 'wait').length,
    all: ordered.filter((n) => n.kind !== 'wait' && n.kind !== 'unknown').length
  }
  const placedIds = new Set(ordered.map((n) => n.id))
  const keptLinks = links.filter((l) => placedIds.has(l.from) && placedIds.has(l.to))

  const snapshot = {
    v: SNAPSHOT_VERSION,
    generatedAt: data.now,
    full: data.full === true,
    phase: data.worktrees ? 'ok' : data.errors.some((e) => e.cmd === 'worktree ps') ? 'error' : 'loading',
    orcaDown: data.errors.some((e) => e.code === 'runtime_unavailable' || e.code === 'ENOENT'),
    errors: data.errors.slice(0, 12),
    truncated: Boolean(data.worktrees && data.worktrees.truncated) || Object.values(data.items).some((i) => i.cursor && i.items.length >= 100),
    totals,
    groups,
    nodes: ordered,
    links: keptLinks
  }
  const senderOf = (addr) => resolveAddress(addr, 'from', { to: null, payload: { dispatchId: null } }, ix).node
  return { snapshot, targets, senderOf, stats: { ...stats, unknownAddresses: Object.fromEntries(unknownAddresses) } }
}

export function snapshotKey(snapshot) {
  const { generatedAt, ...rest } = snapshot
  return JSON.stringify(rest)
}

export function statusText(totals) {
  if (!totals.running && !totals.waiting) return 'idle'
  return [totals.running ? `${totals.running} running` : '', totals.waiting ? `${totals.waiting} waiting` : ''].filter(Boolean).join(' · ')
}
