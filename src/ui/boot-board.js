import { startPanel } from './main.js'
import { startBoard } from './board.js'

function start(orca) {
  if (!orca || !orca.document) return startPanel(orca)
  try {
    const asked = orca.document.get()
    if (asked && typeof asked.catch === 'function') asked.catch(() => {})
  } catch {
  }
  document.documentElement.dataset.surface = 'editor'
  return startBoard(orca)
}

export const started = start(globalThis.orca)
