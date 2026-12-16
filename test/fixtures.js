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
    parentPaneKey: null,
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
      repo: 'web-agent',
      path: '/Users/me/ws/agent-api',
      displayName: 'API rework',
      status: 'working',
      lastActivityAt: ago(0.2),
      agents: [agent({ paneKey: 'tab-a:pane-1', orcaSessionId: 'aaaaaaaa-0000-4000-8000-000000000003', address: T_CODEX, agentType: 'codex', state: 'working', toolName: 'shell', conversationName: 'Tear out the old API, and make this title very very long to see whether it gets cut', stateStartedAt: ago(3) })]
    }),
    worktree({
      worktreeId: 'repo2::/Users/me/ws/old-report',
      repo: 'web-agent',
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
    uid: `uid-${it.number}`,
    number: it.number,
    owner: { botId: 'bot-1', name: BOT },
    assignee: { kind: 'bot', botId: 'bot-1', name: BOT },
    title: it.title,
    description: s(`DESCRIPTION_${it.number}`),
    doneMeans: s(`DONE_MEANS_${it.number}`),
    status: it.status,
    chat: { id: it.chat ?? HOME_CHAT, kind: 'home', title: 'Home' },
    madeBy: null,
    question: it.status === 'needs_you' ? { eventId: 'e1', text: s('QUESTION_TEXT'), gist: s('QUESTION_GIST'), decisions: [{ question: s('DECISION_QUESTION'), replies: [{ label: s('REPLY_LABEL'), recommended: true }] }] } : null,
    closeNote: it.status === 'done' ? s('CLOSE_NOTE') : null,
    wait: null,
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
    runList: { runs, nextCursor: 'cursor' },
    runShows
  }
}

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
      return { ok: true, result: cli.botItems }
    case 'orchestration worker-show': {
      const w = cli.workers[args[3]]
      return w ? { ok: true, result: w } : { ok: false, error: { code: 'not_found', message: s('NOT_FOUND') } }
    }
    case 'orchestration inbox':
      return { ok: true, result: cli.inbox }
    case 'orchestration run-list':
      return { ok: true, result: cli.runList }
    case 'orchestration run-show': {
      const r = cli.runShows[args[3]]
      return r ? { ok: true, result: r } : { ok: false, error: { code: 'not_found', message: s('NOT_FOUND') } }
    }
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

const CROWD_REPOS = ['shop-admin', 'mobile-app', 'data-pipeline', 'design-system', 'docs-site', 'infra', 'growth-lab', 'email-kit', 'search', 'auth', 'analytics', 'tone-lab', 'firmware-tools', 'support-bot', 'release-scripts', 'qa-harness']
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
