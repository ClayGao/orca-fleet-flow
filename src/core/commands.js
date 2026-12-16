export const ORCA_BIN = '/Applications/Orca.app/Contents/Resources/bin/orca'
const pluginRoot = new URL('../../', import.meta.url)
const installedPath = /\/plugins\/((?![a-zA-Z0-9-]*--)[a-zA-Z0-9](?:[a-zA-Z0-9-]{0,37}[a-zA-Z0-9])?\.fleet-flow)\/[0-9a-f]{64}\/$/
const installedKey = pluginRoot.protocol === 'file:' ? pluginRoot.pathname.match(installedPath)?.[1] : undefined
export const PLUGIN_KEY = installedKey ?? 'local.fleet-flow'
export const PANEL_ID = 'fleet-flow'
export const TIMEOUT_MS = 15000

export const ID_FORMATS = Object.freeze({
  dispatch: /^ctx_[0-9a-f]{12}$/,
  run: /^run_(?:[0-9a-f]{12}|unbound)$/,
  bot: /^[A-Za-z0-9][A-Za-z0-9 ._-]{0,63}$/
})

export const isDispatchId = (value) => typeof value === 'string' && ID_FORMATS.dispatch.test(value)
export const isRunId = (value) => typeof value === 'string' && ID_FORMATS.run.test(value)
export const isBotName = (value) => typeof value === 'string' && ID_FORMATS.bot.test(value)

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
  workerShow: (dispatchId) => ({
    label: 'orchestration worker-show',
    args: ['orchestration', 'worker-show', '--dispatch', checked(ID_FORMATS.dispatch, dispatchId), '--json']
  }),
  inbox: () => ({ label: 'orchestration inbox', args: ['orchestration', 'inbox', '--limit', '1000', '--json'] }),
  runList: () => ({ label: 'orchestration run-list', args: ['orchestration', 'run-list', '--json'] }),
  runShow: (runId) => ({
    label: 'orchestration run-show',
    args: ['orchestration', 'run-show', '--id', checked(ID_FORMATS.run, runId), '--full', '--json']
  }),
  pluginOpen: () => ({ label: 'plugin open', args: ['plugin', 'open', PLUGIN_KEY, '--panel', PANEL_ID, '--json'] })
})

const SHAPES = [
  ['worktree', 'ps', '--json'],
  ['bot', 'list', '--json'],
  ['bot', 'chats', '--bot', ID_FORMATS.bot, '--all', '--json'],
  ['bot', 'item', 'list', '--bot', ID_FORMATS.bot, '--all', '--limit', '100', '--json'],
  ['orchestration', 'worker-show', '--dispatch', ID_FORMATS.dispatch, '--json'],
  ['orchestration', 'inbox', '--limit', '1000', '--json'],
  ['orchestration', 'run-list', '--json'],
  ['orchestration', 'run-show', '--id', ID_FORMATS.run, '--full', '--json'],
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
