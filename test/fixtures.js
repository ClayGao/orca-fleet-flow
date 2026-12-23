export const BOT = 'Helper bot'
export const HOME_CHAT = '11111111-1111-4111-8111-111111111111'
export const SIDE_CHAT = '22222222-2222-4222-8222-222222222222'
export const OLD_CHAT = '33333333-3333-4333-8333-333333333333'
export const D_HOME = 'ctx_aaaaaaaaaaa1'
export const D_CHECKOUT = 'ctx_aaaaaaaaaaa2'
export const D_CHECKOUT_OLD = 'ctx_aaaaaaaaaaa3'
export const D_GONE = 'ctx_aaaaaaaaaaa4'
export const D_LOOSE = 'ctx_aaaaaaaaaaa5'
export const RUN = 'run_0123456789ab'
export const RUN_NO_OWNER = 'run_unbound'
export const T_CHECKOUT = 'structworker_44444444-4444-4444-8444-444444444444'
export const T_GONE = 'term_55555555-5555-4555-8555-555555555555'
export const T_CODEX = 'term_66666666-6666-4666-8666-666666666666'
export const T_STRANGER = 'term_77777777-7777-4777-8777-777777777777'

const s = (tag) => `SECRET_${tag}`

function agent(a) {
  return {
    paneKey: a.paneKey,
    orcaSessionId: a.orcaSessionId,
    ...(a.address ? { address: a.address } : {}),
    parentPaneKey: a.parent ?? null,
    state: a.state ?? 'done',
    agentType: a.agentType ?? 'claude',
    prompt: s(`PROMPT_${a.paneKey}`),
    taskTitle: s('TASK_TITLE'),
    displayName: s('AGENT_DISPLAY_NAME'),
    conversationName: a.conversationName ?? 'A chat',
    lastAssistantMessage: s(`LAST_ASSISTANT_${a.paneKey}`),
    toolName: a.toolName ?? null,
    toolInput: a.toolName ? s('TOOL_INPUT') : null,
    interrupted: false,
    mainAgent: { state: a.state ?? 'done', stateStartedAt: a.stateStartedAt ?? 1, ...(a.outcome ? { outcome: a.outcome } : {}) },
    stateStartedAt: a.stateStartedAt ?? 1,
    updatedAt: a.stateStartedAt ?? 1,
    programStatus: { state: 'idle', message: s('PROGRAM_MESSAGE'), observedAt: 1 },
    activity: { listed: true, status: 'done', unread: false, clearable: true, sortAt: 1, title: s('ACTIVITY_TITLE') },
    children: (a.children ?? []).map((i) => ({
      id: `child-${i}`,
      providerId: 'p',
      kind: 'agent',
      description: s('CHILD_DESCRIPTION'),
      state: 'working',
      membership: 'live',
      firstObservedAt: 1,
      observedAt: 1,
      stoppable: true,
      invocation: { invocationId: 'inv', generation: 1 }
    })),
    subagentObservation: 'none'
  }
}

function worktree(w) {
  return {
    workspaceKind: w.workspaceKind ?? 'git',
    worktreeId: w.worktreeId,
    repoId: 'repo-id',
    hostId: 'local',
    repo: w.repo,
    path: w.path,
    branch: w.branch ?? 'main',
    isArchived: false,
    isMainWorktree: false,
    parentWorktreeId: null,
    childWorktreeIds: [],
    displayName: w.displayName,
    workspaceStatus: 'in-progress',
    lastActivityAt: w.lastActivityAt ?? 1,
    linkedIssue: null,
    linkedPR: w.linkedPR ?? null,
    linkedItems: [],
    comment: s(`COMMENT_${w.displayName}`),
    unread: false,
    preview: s(`PREVIEW_${w.displayName}`),
    status: w.status ?? 'inactive',
    agents: w.agents ?? [],
    ...(w.bot ? { bot: w.bot } : {}),
    ...(w.botHome ? { botHome: true } : {}),
    address: { environment: 'local', worktree: 'x', line: s('ADDRESS_LINE') }
  }
}

export function fakeCli(opts = {}) {
  const now = opts.now ?? 1_765_000_000_000
  const ago = (min) => now - min * 60_000
  const checkoutWorking = opts.checkoutWorking ?? true
  const homeNeedsYou = opts.homeNeedsYou ?? true

  const worktrees = [
    worktree({
      workspaceKind: 'folder-workspace',
      worktreeId: 'folder:bot-home',
      repo: 'Bots',
      path: '/Users/me/.orca/bots/helper',
      displayName: 'Helper home',
      bot: BOT,
      botHome: true,
      status: 'active',
      lastActivityAt: ago(1),
      agents: [
        agent({ paneKey: 'structured-agent-session-h:1', orcaSessionId: HOME_CHAT, address: `orca_session_id:${HOME_CHAT}`, state: 'working', toolName: 'Bash', conversationName: 'Home', stateStartedAt: ago(1) }),
        agent({ paneKey: 'structured-agent-session-s:1', orcaSessionId: SIDE_CHAT, address: `orca_session_id:${SIDE_CHAT}`, state: 'done', conversationName: 'Side chat', stateStartedAt: ago(30) }),
        agent({ paneKey: 'structured-agent-session-x:1', orcaSessionId: '99999999-9999-4999-8999-999999999999', state: 'done', conversationName: 'Agent with no chat', stateStartedAt: ago(90) })
      ]
    }),
    worktree({
      worktreeId: 'repo1::/Users/me/ws/checkout-typo',
      repo: 'web-shop',
      path: '/Users/me/ws/checkout-typo',
      displayName: 'Cart typo',
      bot: BOT,
      status: checkoutWorking ? 'working' : 'active',
      lastActivityAt: ago(0.5),
      linkedPR: { number: 412, state: 'open', title: 'Fix cart typo', url: 'https://github.com/example/shop/pull/412', checksStatus: 'pending', checksSummary: { state: 'none' } },
      agents: [
        agent({ paneKey: 'tab-c:pane-1', orcaSessionId: 'aaaaaaaa-0000-4000-8000-000000000001', state: checkoutWorking ? 'working' : 'done', toolName: checkoutWorking ? 'Edit' : null, conversationName: 'Fix typo', children: [1, 2], stateStartedAt: ago(2) })
      ]
    }),
    worktree({
      worktreeId: 'repo1::/Users/me/ws/home-redesign',
      repo: 'web-shop',
      path: '/Users/me/ws/home-redesign',
      displayName: 'Redesign',
      bot: BOT,
      status: 'active',
      lastActivityAt: ago(5),
      agents: [agent({ paneKey: 'tab-h:pane-1', orcaSessionId: 'aaaaaaaa-0000-4000-8000-000000000002', address: 'term_88888888-8888-4888-8888-888888888888', state: 'blocked', conversationName: 'Redesign: ship it?', stateStartedAt: ago(5) })]
    }),
    worktree({
      worktreeId: 'repo1::/Users/me/ws/bot-scratch',
      repo: 'web-shop',
      path: '/Users/me/ws/bot-scratch',
      displayName: 'Bot scratch area',
      bot: BOT,
      status: 'inactive',
      lastActivityAt: ago(600)
    }),
    worktree({
      worktreeId: 'repo2::/Users/me/ws/agent-api',
      repo: 'help-desk',
      path: '/Users/me/ws/agent-api',
      displayName: 'API rework',
      status: 'working',
      lastActivityAt: ago(0.2),
      agents: [agent({ paneKey: 'tab-a:pane-1', orcaSessionId: 'aaaaaaaa-0000-4000-8000-000000000003', address: T_CODEX, agentType: 'codex', state: 'working', toolName: 'shell', conversationName: 'Tear out the old API, and make this title very very long to see whether it gets cut', stateStartedAt: ago(3) })]
    }),
    worktree({
      worktreeId: 'repo2::/Users/me/ws/old-report',
      repo: 'help-desk',
      path: '/Users/me/ws/old-report',
      displayName: 'Report for last month',
      status: 'inactive',
      lastActivityAt: ago(3000),
      linkedPR: { number: 377, state: 'merged', title: 'Report in the new format', url: 'https://github.com/example/agent/pull/377', checksStatus: 'success' },
      agents: [agent({ paneKey: 'tab-r:pane-1', orcaSessionId: 'aaaaaaaa-0000-4000-8000-000000000004', state: 'done', conversationName: 'Report', stateStartedAt: ago(3000) })]
    }),
    worktree({
      worktreeId: 'repo3::/Users/me/ws/payments',
      repo: 'payments',
      path: '/Users/me/ws/payments',
      displayName: 'Payment tests',
      status: 'active',
      lastActivityAt: ago(45),
      linkedPR: { number: 9, state: 'open', title: 'Resend webhook', url: 'https://evil.example.com/pull/9', checksStatus: 'failure' },
      agents: [agent({ paneKey: 'tab-p:pane-1', orcaSessionId: 'aaaaaaaa-0000-4000-8000-000000000005', state: 'done', outcome: 'failure', conversationName: 'Run payment tests', stateStartedAt: ago(45) })]
    })
  ]
  if (opts.crowd) worktrees.push(...crowdWorktrees(ago))

  const chats = [
    { id: HOME_CHAT, title: 'Home', lastActivityAt: ago(1), lastAsked: s('LAST_ASKED'), lastSaid: s('LAST_SAID'), home: true, homeOf: 'me', self: false, closed: false },
    { id: SIDE_CHAT, title: 'Sort feedback', lastActivityAt: ago(30), lastAsked: s('LAST_ASKED_2'), lastSaid: null, home: false, self: false, closed: false },
    { id: OLD_CHAT, title: 'Home, last week', lastActivityAt: ago(9000), lastAsked: s('LAST_ASKED_3'), lastSaid: s('LAST_SAID_3'), home: false, self: false, closed: true },
    ...(opts.crowd
      ? ['Home, two weeks ago', 'Trial chat', 'Quick question'].map((title, i) => ({ id: `cccccccc-0000-4000-8000-00000000000${i}`, title, lastActivityAt: ago(12000 + i * 3000), lastAsked: s('LAST_ASKED_C'), lastSaid: null, home: false, self: false, closed: true }))
      : [])
  ]

  const item = (it) => ({
    uid: `0a1b2c3d-0000-4000-8000-${String(it.number).padStart(12, '0')}`,
    number: it.number,
    owner: { botId: 'bot-1', name: BOT },
    assignee: { kind: 'bot', botId: 'bot-1', name: BOT },
    title: it.title,
    description: s(`DESCRIPTION_${it.number}`),
    doneMeans: s(`DONE_MEANS_${it.number}`),
    status: it.status,
    chat: { id: it.chat ?? HOME_CHAT, kind: 'home', title: 'Home' },
    madeBy: null,
    question: it.status === 'needs_you' ? { eventId: `e${it.number}`, text: 'The new home page is ready on the preview link. The old one stays up for a week in case we want it back.', gist: s('QUESTION_GIST'), decisions: [{ question: it.asks ?? 'Ship the redesign today, or wait for the photos?', replies: [{ label: s('REPLY_LABEL'), recommended: true }] }] } : null,
    closeNote: it.status === 'done' ? s('CLOSE_NOTE') : null,
    wait: it.status === 'waiting' ? { text: 'Sam checks it on a phone; next look at 10:00', at: 1 } : null,
    links: it.links ?? [],
    version: 1,
    lastEventId: 'e9',
    othersLastEventId: 'e9',
    snoozedUntil: null,
    lastActivityAt: it.lastActivityAt,
    createdAt: 1,
    updatedAt: 1,
    closedAt: it.status === 'done' || it.status === 'canceled' ? it.lastActivityAt : null
  })
  const dlink = (ref, state) => ({
    kind: 'dispatch',
    ref,
    latest: null,
    title: s('LINK_TITLE'),
    state,
    agent: 'claude',
    host: null,
    startedAt: 1,
    settledAt: null,
    report: state === 'completed' ? { subject: s('REPORT_SUBJECT'), body: s('REPORT_BODY') } : null,
    reason: null,
    pr: null
  })
  const items = [
    item({ number: 31, title: 'Ship the redesign?', status: homeNeedsYou ? 'needs_you' : 'in_progress', lastActivityAt: ago(5), links: [dlink(D_HOME, 'working')] }),
    item({ number: 30, title: 'Cart typo fix', status: 'in_progress', lastActivityAt: ago(1), links: [dlink(D_CHECKOUT_OLD, 'stopped'), dlink(D_CHECKOUT, 'working'), { kind: 'url', ref: s('URL_REF') }] }),
    item({ number: 29, title: 'Sort feedback from last week', status: 'done', chat: SIDE_CHAT, lastActivityAt: ago(200), links: [dlink(D_GONE, 'completed'), { kind: 'automation', ref: 'automation-1', name: null, active: true }] }),
    item({ number: 28, title: 'Report for next week', status: 'planned', lastActivityAt: ago(400) }),
    item({ number: 27, title: 'Dropped experiment', status: 'canceled', lastActivityAt: ago(800) }),
    ...(opts.sharedItem ? [item({ number: 33, title: 'Check the cart on a phone', status: 'waiting', lastActivityAt: ago(0.05), links: [dlink(D_CHECKOUT_OLD, 'stopped')] })] : []),
    ...(opts.asks ? ['Which photo goes first on the home page?', 'Keep the old coupon codes until January?', 'Send the report to the whole team or only to the leads?'].map((asks, i) => item({ number: 40 + i, title: ['Home page photo', 'Coupon codes', 'Weekly report'][i], status: 'needs_you', asks, lastActivityAt: ago(8 + i) })) : []),
    ...(opts.extraItem ? [item({ number: 32, title: 'Something new', status: 'waiting', lastActivityAt: ago(0.1) })] : []),
    ...(opts.crowd
      ? CROWD_ITEMS.map((title, i) => item({ number: 26 - i, title, status: i % 5 === 4 ? 'canceled' : 'done', chat: i % 3 === 0 ? SIDE_CHAT : HOME_CHAT, lastActivityAt: ago(900 + i * 400) }))
      : [])
  ]

  const workers = {
    [D_HOME]: { dispatchId: D_HOME, taskId: 'task_1', runId: RUN, state: 'ready', stage: 'agent_ready', settings: {}, liveness: 'alive', terminal: 'term_88888888-8888-4888-8888-888888888888', terminalState: 'live', workspace: 'repo1::/Users/me/ws/home-redesign', waitingOnHuman: 'yes' },
    [D_CHECKOUT]: { dispatchId: D_CHECKOUT, taskId: 'task_2', runId: RUN, state: 'working', stage: 'agent_working', liveness: 'alive', terminal: T_CHECKOUT, terminalState: 'live', workspace: 'repo1::/Users/me/ws/checkout-typo', waitingOnHuman: 'no' },
    [D_CHECKOUT_OLD]: { dispatchId: D_CHECKOUT_OLD, taskId: 'task_3', runId: RUN, state: 'stopped', stage: 'process_stopped', liveness: 'exited', terminal: 'structworker_00000000-0000-4000-8000-0000000000aa', workspace: 'repo1::/Users/me/ws/checkout-typo', waitingOnHuman: 'unknown' },
    [D_GONE]: { dispatchId: D_GONE, taskId: 'task_4', runId: RUN, state: 'succeeded', stage: 'process_stopped', liveness: 'exited', terminal: T_GONE, workspace: 'repo9::/Users/me/ws/removed-long-ago', waitingOnHuman: 'unknown' },
    [D_LOOSE]: { dispatchId: D_LOOSE, taskId: 'task_5', runId: RUN, state: 'failed', stage: 'process_stopped', liveness: 'exited', terminal: 'term_00000000-0000-4000-8000-0000000000bb', workspace: 'repo9::/Users/me/ws/also-removed', waitingOnHuman: 'unknown' }
  }

  const msg = (id, type, from, to, payload) => ({
    id,
    type,
    from,
    ...(to ? { to } : {}),
    subject: s(`SUBJECT_${id}`),
    handled: true,
    body: s(`BODY_${id}`),
    ...(payload ? { payload } : {})
  })
  const messages = [
    msg('msg_1', 'dispatch', `orca_session_id:${HOME_CHAT}`, `dispatch:${D_CHECKOUT}`, { dispatchId: D_CHECKOUT, taskId: 'task_2' }),
    msg('msg_2', 'status', T_CHECKOUT, `run:${RUN}`, { dispatchId: D_CHECKOUT, taskId: 'task_2' }),
    msg('msg_3', 'heartbeat', T_CHECKOUT, `run:${RUN}`, { dispatchId: D_CHECKOUT, taskId: 'task_2' }),
    msg('msg_4', 'heartbeat', T_CHECKOUT, `run:${RUN}`, { dispatchId: D_CHECKOUT, taskId: 'task_2' }),
    msg('msg_5', 'worker_done', T_GONE, `run:${RUN}`, { dispatchId: D_GONE, taskId: 'task_4' }),
    msg('msg_6', 'question', D_HOME, `orca_session_id:${HOME_CHAT}`, { dispatchId: D_HOME, taskId: 'task_1' }),
    msg('msg_7', 'handoff', `orca_session_id:${SIDE_CHAT}`, `orca_session_id:${HOME_CHAT}`, { sessionId: SIDE_CHAT }),
    msg('msg_8', 'heartbeat', T_STRANGER, `run:${RUN_NO_OWNER}`, { dispatchId: D_LOOSE, taskId: 'task_5' }),
    msg('msg_9', 'status', 'orca:items', `orca_session_id:${HOME_CHAT}`),
    msg('msg_10', 'escalation', 'term_00000000-0000-4000-8000-0000000000bb', `run:${RUN}`, { dispatchId: D_LOOSE, taskId: 'task_5' })
  ]

  const runs = [
    { id: RUN, objective: s('OBJECTIVE_1') },
    { id: RUN_NO_OWNER, objective: s('OBJECTIVE_2') }
  ]
  const runShows = {
    [RUN]: { run: { id: RUN, objective: s('OBJECTIVE_1'), coordinator_handle: T_CODEX, consumer_generation: 1, legacy: 0 }, removedWork: { coverage: 'complete' } },
    [RUN_NO_OWNER]: { run: { id: RUN_NO_OWNER, objective: s('OBJECTIVE_2'), coordinator_handle: null }, removedWork: { coverage: 'complete' } }
  }

  return {
    worktreePs: { worktrees, hostScope: { hostIds: ['local'], omittedHostIds: [] }, totalCount: worktrees.length, truncated: false },
    botList: { bots: [{ id: 'bot-1', name: BOT, agent: 'claude', paused: false, linked: [], specialty: s('SPECIALTY'), chats: { count: 3, home: true } }], unreachable: [] },
    botChats: { bot: BOT, chats },
    botItems: { botId: 'bot-1', botName: BOT, items, counts: {} },
    workers,
    inbox: { messages },
    runList: { runs },
    runShows
  }
}

const ASKS = {
  31: { context: 'The new home page is ready on the preview link. The old one stays up for a week in case we want it back.', questions: [{ prompt: 'Ship the redesign today, or wait for the photos?', options: [{ label: 'Ship today', detail: 'The old photos stay until Friday' }, { label: 'Wait for the photos' }], recommended: 0 }] },
  40: { context: 'Both photos are cropped and ready.', questions: [{ prompt: 'Which photo goes first on the home page?', options: [{ label: 'The harbour' }, { label: 'The workshop', detail: 'Matches the new headline' }, { label: 'The team' }], recommended: 1 }] },
  41: { context: 'Three codes are still in use.', questions: [{ prompt: 'Which old coupon codes stay until January?', options: [{ label: 'SPRING10' }, { label: 'HELLO5' }, { label: 'VIP20' }], multi: true }] },
  42: { context: 'The report is ready.', questions: [{ prompt: 'Who gets the report?', options: [{ label: 'The whole team' }, { label: 'Only the leads' }], recommended: 1 }, { prompt: 'When does it go out?', options: [{ label: 'Today' }, { label: 'Monday morning' }] }] }
}

const STORY = (n) => ['**Two people** looked at the photos. @"/Users/me/Pictures/harbour one.png"', ...Array.from({ length: n - 2 }, (_, i) => `${i + 1}. A short reason`), 'The last line.'].join('\n')

export function askEvents(item, other = null) {
  const ask = other ?? ASKS[item.number]
  if (!ask || !item.question) return []
  return [
    { id: 'e1', kind: 'created', actor: { kind: 'bot', botId: 'bot-1' }, data: {}, at: 1 },
    { id: item.question.eventId, kind: 'commented', actor: { kind: 'bot', botId: 'bot-1', chatId: item.chat.id }, data: { text: s('ASK_TEXT'), ask }, at: 2 }
  ]
}

const runCursor = (start) => Buffer.from(JSON.stringify({ createdAt: '2026-01-01 00:00:00', id: start })).toString('base64url')

function runPage(runs, args) {
  const at = args.indexOf('--cursor')
  const start = at < 0 ? 0 : JSON.parse(Buffer.from(args[at + 1], 'base64url').toString()).id
  const end = start + Number(args[args.indexOf('--limit') + 1])
  return { runs: runs.slice(start, end), ...(runs.length > end ? { nextCursor: runCursor(end) } : {}) }
}

export const fullWorker = ({ dispatchId, taskId, runId, state, stage, liveness, terminal, workspace, pane }) => ({
  dispatch: { id: dispatchId, runId, taskId, assigneeHandle: terminal, assigneePaneKey: pane ?? null, progressNote: s('PROGRESS_NOTE') },
  worker: { dispatchId, state, stage, worktreeId: workspace, agentTerminalHandle: terminal, startOptions: { launch: s('LAUNCH') } },
  projection: { dispatchId, liveness: { verdict: liveness } },
  observation: { status: liveness }
})

export function answer(cli, args, opts = {}) {
  const key = args.slice(0, 2).join(' ')
  const fail = opts.fail ?? {}
  if (fail[key]) return { ok: false, error: { code: fail[key], message: s('ERROR_MESSAGE') } }
  switch (key) {
    case 'worktree ps':
      return { ok: true, result: cli.worktreePs }
    case 'bot list':
      return { ok: true, result: cli.botList }
    case 'bot chats':
      return { ok: true, result: cli.botChats }
    case 'bot item':
      if (args[2] === 'show') {
        const item = cli.botItems.items.find((i) => i.uid === args[3])
        const all = item ? cli.events?.[item.number] ?? askEvents(item) : []
        const from = args[4] === '--after' ? all.findIndex((e) => e.id === args[5]) + 1 : 0
        const events = all.slice(from, from + 50)
        return item ? { ok: true, result: { item, events, ...(all.length > from + 50 ? { nextCursor: events.at(-1).id } : {}) } } : { ok: false, error: { code: 'not_found', message: s('NOT_FOUND') } }
      }
      const items = args.includes('--all') ? cli.botItems.items : cli.botItems.items.filter((i) => !['done', 'canceled'].includes(i.status))
      const start = args.includes('--cursor') ? Number(args[args.indexOf('--cursor') + 1].split(':')[1]) : 0
      return { ok: true, result: { ...cli.botItems, items: items.slice(start, start + 100), ...(items.length > start + 100 ? { nextCursor: `1700000000000:${start + 100}` } : {}) } }
    case 'orchestration worker-show': {
      const w = cli.workers[args[3]]
      return w ? { ok: true, result: fullWorker(w) } : { ok: false, error: { code: 'not_found', message: s('NOT_FOUND') } }
    }
    case 'orchestration inbox':
      return { ok: true, result: cli.inbox }
    case 'orchestration run-list':
      return { ok: true, result: runPage(cli.runList.runs, args) }
    case 'orchestration run-show': {
      const r = cli.runShows[args[3]]
      return r ? { ok: true, result: r } : { ok: false, error: { code: 'not_found', message: s('NOT_FOUND') } }
    }
    case 'agent read':
      if (cli.talks?.[args[2]]) return { ok: true, result: cli.talks[args[2]] }
      return { ok: true, result: fakeTalk(args[2], opts.tick ?? Math.floor(Date.now() / 4000), cli.worktreePs.worktrees.flatMap((w) => w.agents).some((a) => a.state === 'blocked' && args[2].endsWith(a.orcaSessionId))) }
    case 'agent send':
      return { ok: true, result: { status: 'accepted', receipt: { delivery: 'admitted_queued', requestId: '0a1b2c3d-0000-4000-8000-0000000000ff' } } }
    case 'plugin open':
      return { ok: true, result: { opened: true } }
    default:
      return { ok: false, error: { code: 'unknown_command', message: 'no' } }
  }
}

export function fakeRun(getCli, opts = {}) {
  return async (command) => {
    opts.calls?.push([...command.args])
    const a = answer(getCli(), command.args, opts)
    return a.ok ? { ok: (true), result: a.result, ms: 1 } : { ok: (false), code: a.error.code, ms: 1 }
  }
}

const CROWD_REPOS = ['shop-admin', 'mobile-app', 'data-pipeline', 'design-system', 'docs-site', 'infra', 'growth-lab', 'email-kit', 'search', 'auth', 'analytics', 'font-lab', 'packaging-tool', 'support-bot', 'release-scripts', 'qa-harness']
const CROWD_NAMES = ['Login timeout', 'Price display', 'Image compression', 'Cache cleanup', 'Form checks', 'Search order', 'Dark theme', 'Notifications', 'Report export', 'Permissions', 'Error page', 'Home page speed', 'Cart', 'Coupon codes', 'Translations', 'Package upgrades', 'Log cleanup', 'Missing tests', 'Settings page', 'Upload flow', 'Retries', 'Scheduled jobs', 'Data move', 'Tag cleanup']
const CROWD_ITEMS = ['Remove old config files', 'Confirm the launch time', 'Sort support reports', 'Weekly meeting notes', 'Update the docs', 'Replace expired keys', 'Tidy labels', 'Add tests', 'Look at the error report', 'Answer design feedback', 'Clean up branches', 'Prepare the demo']

function crowdWorktrees(ago) {
  const out = []
  let n = 0
  CROWD_REPOS.forEach((repo, r) => {
    const count = 2 + (r % 4)
    for (let i = 0; i < count; i++) {
      const name = CROWD_NAMES[n % CROWD_NAMES.length]
      const working = n === 7 || n === 23
      const path = `/Users/me/ws/${repo}-${i}`
      out.push(
        worktree({
          worktreeId: `crowd${r}::${path}`,
          repo,
          path,
          displayName: name,
          status: working ? 'working' : n % 6 === 0 ? 'active' : 'inactive',
          lastActivityAt: ago(working ? 0.3 : 60 + n * 97),
          ...(n % 9 === 2 ? { linkedPR: { number: 500 + n, state: n % 2 ? 'merged' : 'open', title: `${name} fix`, url: `https://github.com/example/${repo}/pull/${500 + n}`, checksStatus: 'success' } } : {}),
          agents: working
            ? [agent({ paneKey: `tab-crowd${n}:pane-1`, orcaSessionId: `bbbbbbbb-0000-4000-8000-0000000000${String(n).padStart(2, '0')}`, agentType: n === 7 ? 'codex' : 'claude', state: 'working', toolName: n === 7 ? 'Read' : 'Bash', conversationName: `${name}`, stateStartedAt: ago(4) })]
            : n % 3 === 0
              ? [agent({ paneKey: `tab-crowd${n}:pane-1`, orcaSessionId: `bbbbbbbb-0000-4000-8000-0000000000${String(n).padStart(2, '0')}`, state: 'done', conversationName: `${name}`, stateStartedAt: ago(60 + n * 97) })]
              : []
        })
      )
      n++
    }
  })
  return out
}

const TALK_LINES = [
  'The total in the cart comes from two places, so I will read both before changing anything.',
  'Found it: the label is built in one file and translated in another. The typo is only in the second one.',
  'Changed the label and added a test that reads the page the way a shopper sees it.',
  'The test fails on the empty cart. That is a real gap, not a flaky test.',
  'Fixed the empty cart as well. Running the whole suite once more.',
  'All green. Next I will check the page at phone width.'
]
const TALK_TOOLS = ['Read', 'Bash', 'Bash', 'Edit', 'Bash', 'Grep']

export const mailText = (from, subject, body) => `──── From: ${from.toUpperCase()} (${from}) (status) ────
Subject: ${subject}
${body}

[Reply: orca orchestration reply --id msg_0123456789ab --body '...']
${'─'.repeat(60)}

[Agent mail. Status never wakes: put where your work stands on your item. Write plain sentences with normal spacing.]`

export function fakeTalk(session, tick = 0, asking = false) {
  const seed = [...session].reduce((n, ch) => (n * 31 + ch.charCodeAt(0)) >>> 0, 7) % 6
  const all = [{ kind: 'message', role: 'user', text: 'Fix the typo in the cart, then check that nothing else on the page changed.', secretField: s('TALK_FIELD') }]
  const steps = 14 + (tick % 400)
  for (let i = 0; i < steps; i++) {
    const k = (i + seed) % TALK_LINES.length
    if (i % 3 === 0) all.push({ kind: 'message', role: 'assistant', text: TALK_LINES[k] })
    all.push({ kind: 'tool', name: TALK_TOOLS[k], input: s('TALK_INPUT'), state: i === steps - 1 ? 'running' : 'completed' })
  }
  all.splice(-2, 0, { kind: 'message', role: 'user', text: mailText(`orca_session_id:${HOME_CHAT}`, 'Check the phone width too', 'The cart is fine now.\nPlease look at the page at phone width.') })
  all.push({ kind: 'message', role: 'assistant', text: 'NO_REPLY' }, { kind: 'message', role: 'assistant', text: '## Checked\n- **Phone width**: ran `npm test`\n- <b>Bold</b> tags stay as text' })
  if (asking) all.push({ kind: 'question', pending: true, text: 'The photos are not here yet. Ship with the old ones?' })
  return { orcaSessionId: session.replace('orca_session_id:', ''), kind: 'session', agent: 'claude', source: 'chat', entries: all.slice(-60), limited: all.length > 60 }
}

const LONG_ZH = '把購物車的錯字改好並且確認整個結帳頁面在手機和平板上都沒有其他東西跟著變動再請設計看過'
const LONG_EN = 'Rework the whole checkout page so that every label, price and coupon reads the same on every screen'

export const oldEvents = (n) => Array.from({ length: n }, (_, i) => ({ id: `e${900000 + i}`, kind: 'commented', actor: { kind: 'bot' }, data: { text: 'An update' }, at: 1 }))

const WORK = ['Keep people signed in for a week', 'Show prices with tax', 'Smaller images on the home page', 'Clear old cache files', 'Say what is wrong in each form field', 'Newest products first in search', 'Dark colours at night', 'One mail a day, not ten']
const NOTES = {
  79: 'The login page fits on a small phone now. The keyboard still covers the button on one of them.',
  80: 'The page signed people out after **20 minutes**. The new limit is `7 days` and it works in the test shop.\n- **Next**: check it on a phone.',
  81: 'Prices now include tax in the cart and on the product page. The invoice still shows the old number, so that is next.',
  84: 'Every field now has its own message. Two of them were too long for a phone, so they were cut to one line.',
  85: 'Search shows the newest products first. Sold-out products moved to the end of the list.'
}

const said = (role, text) => ({ kind: 'message', role, text })
const used = (...names) => names.map((name) => ({ kind: 'tool', name, state: 'completed' }))
const busyWith = (name) => ({ kind: 'tool', name, state: 'running' })
const PICTURE_TALKS = [
  [said('user', 'People get signed out in the middle of a purchase. Keep them signed in for a week.'), said('assistant', 'The limit is set in two places. The shop uses 20 minutes, the account page uses a day.'), ...used('Read', 'Grep', 'Edit'), said('assistant', 'Both now use **7 days**. I added a test that waits past the old limit.'), ...used('Bash'), said('assistant', 'The test passes. Next I will check it on a phone.'), busyWith('Bash')],
  [said('user', 'Show every price with tax, in the cart and on the product page.'), ...used('Read', 'Read'), said('assistant', 'The cart adds tax at the end, so I moved that step into `priceWithTax`.'), ...used('Edit', 'Edit', 'Bash'), said('assistant', 'The cart and the product page agree now. The invoice still shows the old number.'), busyWith('Edit')],
  [said('user', 'The home page is slow on a phone. Make the images smaller.'), ...used('Bash'), said('assistant', 'Nine images are larger than the screen they are shown on. Resizing them saves 3.1 MB.'), ...used('Bash', 'Bash'), said('assistant', 'Six of nine are done. I am comparing each one with the original by eye.'), busyWith('Read')],
  [said('user', 'Clear the cache files that the old sign-in left behind.'), ...used('Grep', 'Bash'), said('assistant', 'Found 214 old files. None of them is read by the new code.'), busyWith('Bash')]
]
const PICTURE_HOME = [said('user', 'What is left before the shop goes live?'), said('assistant', 'Three things are being worked on:\n- **Sign-in** lasts a week now, being checked on a phone\n- **Prices** show tax, the invoice is next\n- **Images** are six of nine done'), said('user', 'Good. Ask me when you need a decision.'), said('assistant', 'I have two questions for you. They are on the board.')]
const PICTURE_ASKS = ['Home page photo', 'Old coupon codes', 'Weekly report']

export function pictureCli(options) {
  const cli = boardCli(options)
  const talk = (id, entries) => [`orca_session_id:${id}`, { orcaSessionId: id, kind: 'session', agent: 'claude', source: 'chat', entries, limited: false }]
  const items = cli.botItems.items.map((it) => (it.status === 'needs_you' ? { ...it, title: PICTURE_ASKS[it.number - 40] ?? it.title } : it))
  return { ...cli, botItems: { ...cli.botItems, items }, talks: Object.fromEntries([talk(HOME_CHAT, PICTURE_HOME), ...PICTURE_TALKS.map((entries, i) => talk(`dddddddd-0000-4000-8000-0000000000${String(i).padStart(2, '0')}`, entries))]) }
}

export function boardCli({ now, run = 3, asks = 3, twin = false, two = false, long = false, idle = false, old = 0, lost = false, bare = false, stop = false, story = false, many = 0, wait = 0 }) {
  const cli = fakeCli({ now, checkoutWorking: false, homeNeedsYou: false, crowd: true })
  const quietly = (w) => ({ ...w, status: w.status === 'working' ? 'active' : w.status, agents: w.agents.filter((a) => a.state === 'done') })
  const rows = cli.worktreePs.worktrees.map(quietly)
  const shape = cli.botItems.items[0]
  const home = `structured-agent-session-${HOME_CHAT}:1`
  const paneOf = (i, k = 0) => `tab-run${i}-${k}:pane-1`
  const byAgent = (i) => i % 4 === 3
  const strayed = (i) => i % 8 === 6
  const parentOf = (i) => (byAgent(i) ? paneOf(i - 3) : strayed(i) ? null : home)
  const ownItem = (i) => !bare && !byAgent(i) && !strayed(i) && i % 4 !== 2
  const name = (text, i) => (long ? `${i % 2 ? LONG_EN : LONG_ZH} ${i}` : text)
  const made = Array.from({ length: run }, (_, i) =>
    worktree({
      worktreeId: `run${i}::/Users/me/ws/run-${i}`,
      repo: CROWD_REPOS[i % CROWD_REPOS.length],
      path: `/Users/me/ws/run-${i}`,
      displayName: name(CROWD_NAMES[i], i),
      status: idle ? 'active' : 'working',
      lastActivityAt: now - i * 60_000,
      ...(i % 2 ? {} : { linkedPR: { number: 600 + i, state: 'open', title: 'A change', url: `https://github.com/example/run/pull/${600 + i}`, checksStatus: 'success' } }),
      agents: (twin && i === 0 ? [0, 1] : [0]).map((k) => agent({ paneKey: paneOf(i, k), parent: parentOf(i), orcaSessionId: `dddddddd-000${k}-4000-8000-0000000000${String(i).padStart(2, '0')}`, state: idle ? 'done' : stop && i === 0 && k === 0 ? 'blocked' : 'working', toolName: idle ? null : 'Bash', conversationName: name(`${CROWD_NAMES[i]} ${k + 1}`, i), stateStartedAt: now - i * 120_000 }))
    })
  )
  const idleTrees = Array.from({ length: many }, (_, i) => worktree({ worktreeId: `idle${i}::/Users/me/ws/idle-${i}`, repo: 'big-shop', path: `/Users/me/ws/idle-${i}`, displayName: name(`Old branch ${i + 1}`, i), status: 'inactive', lastActivityAt: now - (i + 30) * 3_600_000, agents: [] }))
  const ask = (i) => {
    const number = 40 + i
    return { ...shape, uid: `0a1b2c3d-0000-4000-8000-${String(number).padStart(12, '0')}`, number, title: name(CROWD_ITEMS[i], i), status: 'needs_you', links: [], question: { eventId: `e${number}`, text: '', gist: '', decisions: [{ question: name('Which photo goes first on the home page?', i) }] }, wait: null, lastActivityAt: now - (30 - i) * 60_000 }
  }
  const items = bare ? [] : [...cli.botItems.items, ...Array.from({ length: asks }, (_, i) => ask(i))]
  const workers = { ...cli.workers }
  const dispatched = (number, title, i, pane, minutes) => {
    const ref = `ctx_cccccccccc${number}`
    workers[ref] = { ...cli.workers[D_CHECKOUT], dispatchId: ref, workspace: `run${i}::/Users/me/ws/run-${i}`, pane }
    items.push({ ...shape, uid: `0a1b2c3d-0000-4000-8000-${String(number).padStart(12, '0')}`, number, title, status: 'in_progress', question: null, wait: null, links: [{ kind: 'dispatch', ref, state: idle ? 'completed' : 'working' }], lastActivityAt: now - minutes * 60_000 })
  }
  for (let i = two ? 1 : 0; i < run; i++) {
    if (!ownItem(i)) continue
    dispatched(80 + i, name(WORK[i % WORK.length], i), i, paneOf(i), i + 2)
    if (twin && i === 0) dispatched(79, 'Check the login page on a phone', i, paneOf(i, 1), 3)
  }
  if (two && run) {
    for (const [k, title] of ['Older of the two', 'Newer of the two'].entries()) {
      const ref = `ctx_bbbbbbbbbbb${k}`
      workers[ref] = { ...cli.workers[D_CHECKOUT], dispatchId: ref, workspace: 'run0::/Users/me/ws/run-0', pane: paneOf(0) }
      items.push({ ...shape, uid: `0a1b2c3d-0000-4000-8000-${String(70 + k).padStart(12, '0')}`, number: 70 + k, title, status: 'in_progress', question: null, wait: null, links: [{ kind: 'dispatch', ref, state: 'working' }], lastActivityAt: now - (5 - k) * 60_000 })
    }
  }
  for (let i = 0; i < wait; i++) items.push({ ...shape, uid: `0a1b2c3d-0000-4000-8000-${String(200 + i).padStart(12, '0')}`, number: 200 + i, title: name(CROWD_ITEMS[i % CROWD_ITEMS.length], i), status: 'waiting', links: [], question: null, wait: { text: 'Sam looks at it at 10:00', at: 1 }, lastActivityAt: now - (40 + i) * 60_000 })
  const noted = Object.fromEntries(items.filter((it) => NOTES[it.number]).map((it) => [it.number, [{ id: `e${it.number}`, kind: 'commented', actor: { kind: 'bot' }, data: { text: NOTES[it.number] }, at: it.lastActivityAt }]]))
  const told = (i) => (story && i < 3 ? { ...ASKS[40 + (i % 3)], context: i === 2 ? 'The report is ready.\n\nIt has four pages.' : STORY(i ? 40 : 12) } : null)
  const events = Object.fromEntries(Array.from({ length: asks }, (_, i) => [40 + i, [...oldEvents(old), ...askEvents({ ...ask(i), number: 40 + (i % 3) }, told(i)).slice(0, lost ? 1 : 2)]]))
  return { ...cli, worktreePs: { ...cli.worktreePs, worktrees: [...rows, ...made, ...idleTrees] }, botItems: { ...cli.botItems, items }, workers, events: { ...noted, ...events } }
}
