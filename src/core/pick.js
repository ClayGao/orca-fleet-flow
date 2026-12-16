import { clip, idString, num, token } from './text.js'
import { isBotName, isDispatchId, isRunId } from './commands.js'

const arr = (value) => (Array.isArray(value) ? value : [])
const obj = (value) => (value && typeof value === 'object' && !Array.isArray(value) ? (value) : {})

export function address(value) {
  return typeof value === 'string' && /^[A-Za-z0-9_:.-]{1,96}$/.test(value) ? value : null
}

function githubUrl(value) {
  return typeof value === 'string' && value.length <= 300 && /^https:\/\/github\.com\/[\x21-\x7e]*$/.test(value) ? value : null
}

export function pickWorktrees(result) {
  const r = obj(result)
  const rows = arr(r.worktrees).map((raw) => {
    const w = obj(raw)
    const pr = w.linkedPR && typeof w.linkedPR === 'object' ? obj(w.linkedPR) : null
    return {
      worktreeId: typeof w.worktreeId === 'string' ? w.worktreeId.slice(0, 600) : '',
      path: typeof w.path === 'string' ? w.path.slice(0, 600) : '',
      repo: clip(w.repo),
      displayName: clip(w.displayName),
      bot: isBotName(w.bot) ? (w.bot) : null,
      botHome: w.botHome === true,
      workspaceKind: token(w.workspaceKind),
      status: token(w.status),
      lastActivityAt: num(w.lastActivityAt),
      linkedPR: pr
        ? {
            number: num(pr.number),
            state: token(pr.state),
            title: clip(pr.title),
            url: githubUrl(pr.url),
            checksStatus: token(pr.checksStatus, 'none')
          }
        : null,
      agents: arr(w.agents).map((rawAgent) => {
        const a = obj(rawAgent)
        const main = obj(a.mainAgent)
        return {
          paneKey: idString(a.paneKey, 200),
          orcaSessionId: idString(a.orcaSessionId, 64),
          address: address(a.address),
          agentType: token(a.agentType, 'agent'),
          state: token(a.state),
          stateStartedAt: num(a.stateStartedAt),
          conversationName: clip(a.conversationName),
          toolName: a.toolName == null ? null : clip(a.toolName),
          childCount: arr(a.children).length,
          mainState: main.state == null ? null : token(main.state),
          mainOutcome: main.outcome == null ? null : token(main.outcome)
        }
      })
    }
  })
  return { rows, truncated: r.truncated === true }
}

export function pickBots(result) {
  return arr(obj(result).bots)
    .map((raw) => {
      const b = obj(raw)
      return { id: idString(b.id, 64), name: isBotName(b.name) ? (b.name) : null }
    })
    .filter((b) => b.name !== null)
}

export function pickChats(result) {
  return arr(obj(result).chats).map((raw) => {
    const c = obj(raw)
    return {
      id: idString(c.id, 64),
      title: clip(c.title),
      closed: c.closed === true,
      home: c.home === true,
      lastActivityAt: num(c.lastActivityAt)
    }
  })
}

export function pickItems(result) {
  const r = obj(result)
  const items = arr(r.items).map((raw) => {
    const it = obj(raw)
    const chat = obj(it.chat)
    return {
      number: Number.isInteger(it.number) && it.number >= 0 ? (it.number) : null,
      title: clip(it.title),
      status: token(it.status),
      chatId: idString(chat.id, 64),
      lastActivityAt: num(it.lastActivityAt),
      closedAt: num(it.closedAt),
      links: arr(it.links).map((rawLink) => {
        const l = obj(rawLink)
        const kind = token(l.kind)
        return { kind, ref: kind === 'dispatch' && isDispatchId(l.ref) ? (l.ref) : null }
      })
    }
  })
  return { items: items.filter((i) => i.number !== null), cursor: typeof r.nextCursor === 'string' }
}

export function pickWorker(result) {
  const r = obj(result)
  return {
    dispatchId: isDispatchId(r.dispatchId) ? (r.dispatchId) : null,
    state: token(r.state),
    stage: token(r.stage),
    liveness: token(r.liveness),
    workspace: typeof r.workspace === 'string' ? r.workspace.slice(0, 600) : null,
    terminal: address(r.terminal),
    waitingOnHuman: token(r.waitingOnHuman)
  }
}

export function pickMessages(result) {
  return arr(obj(result).messages).map((raw) => {
    const m = obj(raw)
    const p = obj(m.payload)
    return {
      id: idString(m.id, 64),
      type: token(m.type),
      from: address(m.from),
      to: address(m.to),
      payload: {
        dispatchId: isDispatchId(p.dispatchId) ? (p.dispatchId) : null,
        taskId: idString(p.taskId, 64),
        sessionId: idString(p.sessionId, 64),
        requestId: idString(p.requestId, 64)
      }
    }
  })
}

export function pickRuns(result) {
  return arr(obj(result).runs)
    .map((raw) => obj(raw).id)
    .filter(isRunId)
    .map((id) => (id))
}

export function pickRunShow(result) {
  const run = obj(obj(result).run)
  return {
    id: isRunId(run.id) ? (run.id) : null,
    coordinator: address(run.coordinator_handle)
  }
}
