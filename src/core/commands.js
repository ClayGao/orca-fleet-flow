export const ORCA_BIN = '/Applications/Orca.app/Contents/Resources/bin/orca'
const pluginRoot = new URL('../../', import.meta.url)
const installedPath = /\/plugins\/((?![a-zA-Z0-9-]*--)[a-zA-Z0-9](?:[a-zA-Z0-9-]{0,37}[a-zA-Z0-9])?\.fleet-flow)\/[0-9a-f]{64}\/$/
const installedKey = pluginRoot.protocol === 'file:' ? pluginRoot.pathname.match(installedPath)?.[1] : undefined
export const PLUGIN_KEY = installedKey ?? 'local.fleet-flow'
export const PANEL_ID = 'fleet-flow'
export const TIMEOUT_MS = 15000
export const TALK_LIMIT = '60'
export const SEND_TIMEOUT_MS = 75000

export const ID_FORMATS = Object.freeze({
  dispatch: /^ctx_[0-9a-f]{12}$/,
  run: /^run_(?:[0-9a-f]{12}|unbound)$/,
  bot: /^[A-Za-z0-9][A-Za-z0-9 ._-]{0,63}$/,
  session: /^orca_session_id:[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/,
  event: /^e\d{1,15}$/,
  itemCursor: /^\d{1,20}:\d{1,12}$/,
  runCursor: /^[A-Za-z0-9][A-Za-z0-9_-]{0,399}={0,2}$/,
  uuid: /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/
})

export const isDispatchId = (value) => typeof value === 'string' && ID_FORMATS.dispatch.test(value)
export const isRunId = (value) => typeof value === 'string' && ID_FORMATS.run.test(value)
export const isSessionAddress = (value) => typeof value === 'string' && ID_FORMATS.session.test(value)
export const isItemUid = (value) => typeof value === 'string' && ID_FORMATS.uuid.test(value)
export const isEventId = (value) => typeof value === 'string' && ID_FORMATS.event.test(value)
export const isItemCursor = (value) => typeof value === 'string' && ID_FORMATS.itemCursor.test(value)
export const isRunCursor = (value) => typeof value === 'string' && ID_FORMATS.runCursor.test(value)
export const isRequestId = isItemUid
export const isBotName = (value) => typeof value === 'string' && ID_FORMATS.bot.test(value)

const MAX_SEND = 24000
const oddText = /[\u0000-\u0009\u000b-\u001f\u007f-\u009f\u202a-\u202e\u2066-\u2069]/
export const sendableText = (text) => typeof text === 'string' && text.length > 0 && text.length <= MAX_SEND && text === text.trim() && !text.startsWith('/') && !oddText.test(text)
const SEND_TEXT = { test: (arg) => arg.startsWith('--text=') && sendableText(arg.slice(7)) }

function checked(format, value) {
  if (typeof value !== 'string' || !format.test(value)) throw new Error('refused: id has the wrong format')
  return value
}

export const commands = Object.freeze({
  worktreePs: () => ({ label: 'worktree ps', args: ['worktree', 'ps', '--json'] }),
  botList: () => ({ label: 'bot list', args: ['bot', 'list', '--json'] }),
  botChats: (bot) => ({ label: 'bot chats', args: ['bot', 'chats', '--bot', checked(ID_FORMATS.bot, bot), '--all', '--json'] }),
  botItems: (bot) => ({
    label: 'bot item list',
    args: ['bot', 'item', 'list', '--bot', checked(ID_FORMATS.bot, bot), '--all', '--limit', '100', '--json']
  }),
  openItems: (bot, cursor = null) => ({
    label: 'bot item list',
    args: ['bot', 'item', 'list', '--bot', checked(ID_FORMATS.bot, bot), '--limit', '100', ...(cursor ? ['--cursor', checked(ID_FORMATS.itemCursor, cursor)] : []), '--json']
  }),
  itemShow: (uid, after = null) => ({
    label: 'bot item show',
    args: ['bot', 'item', 'show', checked(ID_FORMATS.uuid, uid), ...(after ? ['--after', checked(ID_FORMATS.event, after)] : []), '--json']
  }),
  agentSend: (session, text, retry = null) => {
    if (!sendableText(text)) throw new Error('refused: text cannot be sent')
    return {
      label: 'agent send',
      timeoutMs: SEND_TIMEOUT_MS,
      args: ['agent', 'send', '--id', checked(ID_FORMATS.session, session), `--text=${text}`, ...(retry ? ['--retry-request', checked(ID_FORMATS.uuid, retry)] : []), '--json']
    }
  },
  workerShow: (dispatchId) => ({
    label: 'orchestration worker-show',
    args: ['orchestration', 'worker-show', '--dispatch', checked(ID_FORMATS.dispatch, dispatchId), '--full', '--json']
  }),
  inbox: () => ({ label: 'orchestration inbox', args: ['orchestration', 'inbox', '--limit', '1000', '--json'] }),
  runList: (cursor = null) => ({
    label: 'orchestration run-list',
    args: ['orchestration', 'run-list', '--limit', '100', ...(cursor ? ['--cursor', checked(ID_FORMATS.runCursor, cursor)] : []), '--json']
  }),
  runShow: (runId) => ({
    label: 'orchestration run-show',
    args: ['orchestration', 'run-show', '--id', checked(ID_FORMATS.run, runId), '--full', '--json']
  }),
  agentRead: (session) => ({
    label: 'agent read',
    args: ['agent', 'read', checked(ID_FORMATS.session, session), '--limit', TALK_LIMIT, '--json']
  }),
  pluginOpen: () => ({ label: 'plugin open', args: ['plugin', 'open', PLUGIN_KEY, '--panel', PANEL_ID, '--json'] })
})

const SHAPES = [
  ['worktree', 'ps', '--json'],
  ['bot', 'list', '--json'],
  ['bot', 'chats', '--bot', ID_FORMATS.bot, '--all', '--json'],
  ['bot', 'item', 'list', '--bot', ID_FORMATS.bot, '--all', '--limit', '100', '--json'],
  ['bot', 'item', 'list', '--bot', ID_FORMATS.bot, '--limit', '100', '--json'],
  ['bot', 'item', 'list', '--bot', ID_FORMATS.bot, '--limit', '100', '--cursor', ID_FORMATS.itemCursor, '--json'],
  ['bot', 'item', 'show', ID_FORMATS.uuid, '--json'],
  ['bot', 'item', 'show', ID_FORMATS.uuid, '--after', ID_FORMATS.event, '--json'],
  ['agent', 'send', '--id', ID_FORMATS.session, SEND_TEXT, '--json'],
  ['agent', 'send', '--id', ID_FORMATS.session, SEND_TEXT, '--retry-request', ID_FORMATS.uuid, '--json'],
  ['orchestration', 'worker-show', '--dispatch', ID_FORMATS.dispatch, '--full', '--json'],
  ['orchestration', 'inbox', '--limit', '1000', '--json'],
  ['orchestration', 'run-list', '--limit', '100', '--json'],
  ['orchestration', 'run-list', '--limit', '100', '--cursor', ID_FORMATS.runCursor, '--json'],
  ['orchestration', 'run-show', '--id', ID_FORMATS.run, '--full', '--json'],
  ['agent', 'read', ID_FORMATS.session, '--limit', TALK_LIMIT, '--json'],
  ['plugin', 'open', PLUGIN_KEY, '--panel', PANEL_ID, '--json']
]

export function isAllowed(args) {
  if (!Array.isArray(args)) return false
  return SHAPES.some(
    (shape) =>
      shape.length === args.length &&
      shape.every((part, i) => {
        const arg = args[i]
        if (typeof arg !== 'string') return false
        return typeof part === 'string' ? part === arg : part.test(arg)
      })
  )
}

export function assertAllowed(args) {
  if (!isAllowed(args)) throw new Error('refused: not an allowed orca command')
}
