import { startPanel } from './main.js'

const orca = (globalThis).orca
const isEditor = Boolean(orca && orca.document)
if (isEditor) {
  try {
    const asked = orca.document.get()
    if (asked && typeof asked.catch === 'function') asked.catch(() => {})
  } catch {
  }
  document.documentElement.dataset.surface = 'editor'
}
startPanel(orca, isEditor ? { pingMs: 1500 } : {})
