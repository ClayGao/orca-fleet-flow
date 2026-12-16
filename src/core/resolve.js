import { isDispatchId, isRunId } from './commands.js'

export function addressKind(addr) {
  if (addr.startsWith('orca_session_id:')) return 'session'
  if (addr.startsWith('dispatch:') || addr.startsWith('ctx_')) return 'dispatch'
  if (addr.startsWith('run:')) return 'run'
  if (addr.startsWith('term_')) return 'term'
  if (addr.startsWith('structworker_')) return 'structworker'
  if (addr === 'orca' || addr.startsWith('orca:')) return 'orca'
  return 'other'
}

function viaDispatch(dispatchId, ix, prefix) {
  const worker = ix.workers.get(dispatchId)
  if (worker && worker.terminal && ix.agentByAddress.has(worker.terminal)) {
    return { node: (ix.agentByAddress.get(worker.terminal)), via: `${prefix}dispatch→agent` }
  }
  if (worker && worker.workspace && ix.workspaceById.has(worker.workspace)) {
    return { node: (ix.workspaceById.get(worker.workspace)), via: `${prefix}dispatch→workspace` }
  }
  if (ix.itemByDispatch.has(dispatchId)) {
    return { node: (ix.itemByDispatch.get(dispatchId)), via: `${prefix}dispatch→item` }
  }
  return null
}

function viaHandle(handle, ix, prefix) {
  if (ix.agentByAddress.has(handle)) return { node: (ix.agentByAddress.get(handle)), via: `${prefix}agent` }
  const dispatchId = ix.dispatchByTerminal.get(handle)
  if (dispatchId) return viaDispatch(dispatchId, ix, `${prefix}terminal→`)
  return null
}

export function resolveAddress(addr, side, message, ix) {
  const kind = addressKind(addr)
  let hit = null
  if (kind === 'session') {
    const id = addr.slice('orca_session_id:'.length)
    if (ix.chatBySession.has(id)) hit = { node: (ix.chatBySession.get(id)), via: 'chat' }
    else if (ix.agentByAddress.has(addr)) hit = { node: (ix.agentByAddress.get(addr)), via: 'agent' }
    else if (ix.agentBySession.has(id)) hit = { node: (ix.agentBySession.get(id)), via: 'agent-session' }
  } else if (kind === 'dispatch') {
    const id = addr.startsWith('dispatch:') ? addr.slice('dispatch:'.length) : addr
    if (isDispatchId(id)) hit = viaDispatch(id, ix, '')
  } else if (kind === 'term' || kind === 'structworker') {
    hit = viaHandle(addr, ix, '')
  } else if (kind === 'run') {
    const id = addr.slice('run:'.length)
    const coordinator = isRunId(id) ? ix.runCoordinator.get(id) : null
    if (coordinator) {
      hit = coordinator.startsWith('orca_session_id:')
        ? resolveAddress(coordinator, side, { to: null, payload: { dispatchId: null } }, ix)
        : viaHandle(coordinator, ix, 'coordinator→')
      if (hit && hit.node === null) hit = null
    }
  }
  return hit ?? { node: null, via: 'unknown', kind }
}
