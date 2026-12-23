import { clip, idString, longText, num, token, withoutPaths } from './text.js'
import { isBotName, isDispatchId, isItemUid, isRunCursor, isRunId } from './commands.js'

const MAX_QUESTION = 300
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
          parentPaneKey: idString(a.parentPaneKey, 200),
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

function pickQuestion(raw) {
  const q = obj(raw)
  const asked = arr(q.decisions).map((d) => longText(obj(d).question, MAX_QUESTION)).filter(Boolean)
  const text = longText(q.text, MAX_QUESTION * 2)
  const first = asked[0] ?? (longText(q.gist, MAX_QUESTION) || text)
  return first ? { text: first, more: Math.max(0, asked.length - 1), about: text === first ? '' : text } : null
}

export function pickItems(result) {
  const r = obj(result)
  const items = arr(r.items).map((raw) => {
    const it = obj(raw)
    const chat = obj(it.chat)
    return {
      uid: isItemUid(it.uid) ? it.uid : null,
      number: Number.isInteger(it.number) && it.number >= 0 ? (it.number) : null,
      title: clip(it.title),
      status: token(it.status),
      ask: it.status === 'needs_you' ? pickQuestion(it.question) : null,
      event: it.status === 'needs_you' ? idString(obj(it.question).eventId, 32) : null,
      waitFor: it.status === 'waiting' ? longText(obj(it.wait).text, MAX_QUESTION) : '',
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
  return { items: items.filter((i) => i.number !== null), cursor: typeof r.nextCursor === 'string' && r.nextCursor ? r.nextCursor : null }
}

const MAX_NOTE = 900

export function pickNote(events) {
  const note = arr(events).map(obj).findLast((e) => e.kind === 'commented' && longText(obj(e.data).text))
  return note ? { text: longText(withoutPaths(longText(obj(note.data).text)), MAX_NOTE), at: num(note.at) } : null
}

const MAX_ASK_QUESTIONS = 5
const MAX_ASK_OPTIONS = 8

export const UNREAD = Object.freeze({ unread: true })

export function pickAsk(result) {
  const r = obj(result)
  const item = obj(r.item)
  const event = idString(obj(item.question).eventId, 32)
  if (item.status !== 'needs_you') return null
  if (!event || !Number.isInteger(item.number)) return UNREAD
  const events = arr(r.events).map(obj)
  const at = events.findIndex((e) => e.id === event)
  const asked = obj(events[at])
  const data = obj(asked.data)
  if (at < 0 || obj(asked.actor).kind !== 'bot') return UNREAD
  if (events.some((e) => obj(e.actor).kind === 'owner' && obj(e.data).answers === event)) return null
  const raw = obj(data.ask)
  let plain = true
  const exact = (value) => {
    const text = typeof value === 'string' ? value : ''
    if (longText(text) !== text) plain = false
    return longText(text)
  }
  const rawQuestions = arr(raw.questions)
  const questions = rawQuestions.slice(0, MAX_ASK_QUESTIONS).map((value) => {
    const q = obj(value)
    const options = arr(q.options).map((o) => ({ label: exact(obj(o).label), detail: longText(obj(o).detail) }))
    if (options.length > MAX_ASK_OPTIONS || options.some((o) => !o.label)) plain = false
    return {
      prompt: exact(q.prompt),
      options: options.slice(0, MAX_ASK_OPTIONS),
      recommended: Number.isInteger(q.recommended) && q.recommended >= 0 && q.recommended < options.length ? q.recommended : null,
      multi: q.multi === true
    }
  })
  if (!questions.length || rawQuestions.length > MAX_ASK_QUESTIONS || questions.some((q) => !q.prompt)) return UNREAD
  const chatId = idString(obj(asked.actor).chatId, 64)
  return { number: item.number, event, chat: chatId ? `orca_session_id:${chatId}` : null, moved: chatId !== obj(item.chat).id, context: withoutPaths(longText(raw.context)), questions, plain }
}

export function pickWorker(result) {
  const r = obj(result)
  const worker = obj(r.worker)
  const dispatch = obj(r.dispatch)
  return {
    dispatchId: isDispatchId(worker.dispatchId) ? worker.dispatchId : null,
    state: token(worker.state),
    workspace: typeof worker.worktreeId === 'string' ? worker.worktreeId.slice(0, 600) : null,
    terminal: r.handedOnTo ? null : address(worker.agentTerminalHandle),
    pane: idString(dispatch.assigneePaneKey, 200)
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
  const r = obj(result)
  return {
    ids: arr(r.runs)
      .map((raw) => obj(raw).id)
      .filter(isRunId),
    cursor: isRunCursor(r.nextCursor) ? r.nextCursor : null
  }
}

export function pickRunShow(result) {
  const run = obj(obj(result).run)
  return {
    id: isRunId(run.id) ? (run.id) : null,
    coordinator: address(run.coordinator_handle)
  }
}

const NO_REPLY = 'NO_REPLY'
const ROLES = new Set(['user', 'assistant', 'system'])

const MAIL_HEAD = /^─{2,} From: [^\n]*?\(([\w:-]{1,120})\)[^\n]*─{2,}[ \t]*$/m
const MAIL_END = /^─{20,}[ \t]*$/m
const MAIL_NOTE = /^(?:\s*\[(?:Agent mail\.|Orca:) [^\n]*\](?=\s|$)\s*)+/

export function splitMail(text) {
  const parts = []
  let rest = text.replace(/\r\n?/g, '\n').trimStart()
  for (let head = rest.match(MAIL_HEAD); head && head.index === 0; head = rest.match(MAIL_HEAD)) {
    const inside = rest.slice(head[0].length)
    const end = inside.match(MAIL_END)
    const lines = (end ? inside.slice(0, end.index) : inside).split('\n').filter((line) => !/^\[Reply: orca orchestration reply [^\n]*\]\s*$/.test(line))
    const at = lines.findIndex((line) => line.startsWith('Subject: '))
    const subject = at < 0 ? '' : lines.splice(at, 1)[0].slice(9)
    parts.push({ from: head[1].toLowerCase(), subject, text: lines.join('\n').replace(MAIL_NOTE, '').trim() })
    rest = end ? inside.slice(end.index + end[0].length).replace(MAIL_NOTE, '').trimStart() : ''
  }
  return { mail: parts, rest }
}

export function pickTalk(result) {
  const r = obj(result)
  const entries = []
  const tool = (raw, state) => {
    const name = clip(obj(raw).name)
    if (name) entries.push({ kind: 'tool', name, state })
  }
  for (const raw of arr(r.entries)) {
    const e = obj(raw)
    if (e.kind === 'tool') {
      tool(e, token(e.state))
      continue
    }
    const sent = e.kind === 'message' && e.role === 'user' && typeof e.text === 'string' ? splitMail(e.text) : null
    for (const m of sent?.mail ?? []) entries.push({ kind: 'mail', from: m.from, subject: clip(m.subject), text: longText(m.text) })
    const text = longText(sent?.mail.length ? sent.rest : e.text)
    if (e.kind === 'message') {
      if (text && !(e.role === 'assistant' && text === NO_REPLY)) entries.push({ kind: 'message', role: ROLES.has(e.role) ? e.role : 'system', text })
      for (const t of arr(e.tools).slice(0, 20)) tool(t, token(obj(t).state, 'completed'))
    } else if (e.kind === 'question' || e.kind === 'approval') {
      if (text) entries.push({ kind: 'ask', pending: e.pending === true, text })
    } else if (e.kind === 'error') {
      if (text) entries.push({ kind: 'error', text })
    }
  }
  return { state: token(r.state), limited: r.limited === true, entries }
}
