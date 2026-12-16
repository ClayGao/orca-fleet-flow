import { layout } from './layout.js'
import { createRenderer, onBeat } from './render.js'

const PING_MS = 3000
const COLLAPSED_KEY = 'collapsed'
const EXPANDED_KEY = 'expanded'

export function startPanel(orca, options = {}) {
  const root = (document.getElementById('app'))
  const summary = (document.getElementById('summary'))
  const banner = (document.getElementById('banner'))
  const screen = (document.getElementById('screen'))
  const scroller = (document.getElementById('scroller'))
  const canvas = (document.getElementById('canvas'))
  const svgLayer = ((document.getElementById('lines')))
  const detail = (document.getElementById('detail'))
  const live = document.createElement('span')
  live.className = 'live'
  const dot = document.createElement('i')
  const ring = document.createElement('b')
  ring.className = 'ping'
  dot.appendChild(ring)
  onBeat(ring)
  live.append(dot, document.createTextNode(''))
  summary.parentElement?.appendChild(live)

  const html = document.documentElement
  const markHidden = () => html.toggleAttribute('data-ff-paused', document.visibilityState === 'hidden')
  markHidden()
  document.addEventListener('visibilitychange', markHidden)

  let snapshot = null
  let collapsed = new Set()
  let expanded = new Set()
  let selected = null
  let workerProblem = null
  let pingFailures = 0
  let detailTimer = null

  const renderer = createRenderer({
    canvas,
    svgLayer,
    onOpen: (node) => void open(node),
    onToggleGroup: (id) => void toggleGroup(id),
    onToggleRow: (key) => void toggleRow(key),
    onSelect: (id) => select(selected === id ? null : id)
  })

  function say(text, ms = 4000) {
    detail.textContent = text
    detail.dataset.kind = 'note'
    detail.hidden = false
    if (detailTimer) clearTimeout(detailTimer)
    detailTimer = setTimeout(() => (detail.hidden = true), ms)
  }

  function select(id) {
    selected = id
    draw()
  }

  function showSelection(view) {
    if (!view.selected) return
    const title = (id) => snapshot.nodes.find((n) => n.id === id)?.title ?? '?'
    const parts = view.arcs.map((a) => `${a.link.from === view.selected ? '→' : '←'} ${title(a.other)}: ${a.link.tip}`)
    if (detailTimer) clearTimeout(detailTimer)
    detail.textContent = `${title(view.selected)} · ${parts.length ? parts.join('; ') : 'the other end is not on screen'} · ✉ again or Esc to close`
    detail.hidden = false
  }

  async function open(node) {
    if (node.kind === 'pr') {
      if (typeof node.url === 'string' && node.url.startsWith('https://github.com/')) {
        try {
          const r = await orca.shell.openExternal(node.url)
          if (r && r.opened === false) say('Did not open this PR')
        } catch (error) {
          say(`Could not open this PR (${codeOf(error)})`)
        }
      } else {
        say('This PR has no GitHub link')
      }
      return
    }
    try {
      const out = unwrap(await orca.plugin.request('fleet.open', { id: node.id }))
      if (!out || !out.ok) say(`Could not open it (${out ? out.reason : 'no_answer'})`)
    } catch (error) {
      say(`Could not open it (${codeOf(error)})`)
    }
  }

  async function toggleGroup(id) {
    if (collapsed.has(id)) collapsed.delete(id)
    else collapsed.add(id)
    draw()
    try {
      await orca.storage.set(COLLAPSED_KEY, [...collapsed])
    } catch {
    }
  }

  async function toggleRow(key) {
    if (expanded.has(key)) expanded.delete(key)
    else expanded.add(key)
    draw()
    try {
      await orca.storage.set(EXPANDED_KEY, [...expanded])
    } catch {
    }
  }

  function showScreen(title, lines) {
    screen.replaceChildren()
    const h = document.createElement('h2')
    h.textContent = title
    screen.appendChild(h)
    for (const line of lines) {
      const p = document.createElement('p')
      p.textContent = line
      screen.appendChild(p)
    }
    screen.hidden = false
    scroller.hidden = true
  }

  function draw() {
    if (workerProblem && !snapshot) {
      showScreen("Can't reach the Fleet Flow worker", [`plugin.request returned ${workerProblem}.`, 'Retrying shortly. If this keeps happening, check that Fleet Flow is on in Settings → Plugins.'])
      summary.textContent = ''
      live.hidden = true
      return
    }
    if (!snapshot || snapshot.phase === 'loading') {
      showScreen('No data yet', ['Asking Orca for data. The first round takes a few seconds.'])
      summary.textContent = ''
      live.hidden = true
      return
    }
    if (snapshot.phase === 'error') {
      if (snapshot.orcaDown) {
        showScreen("Orca doesn't seem to be running", [
          ...snapshot.errors.map((e) => `orca ${e.cmd} failed: ${e.code}`),
          'This updates by itself once Orca is up.'
        ])
      } else {
        showScreen("Can't read Orca's data", [...snapshot.errors.map((e) => `orca ${e.cmd} failed: ${e.code}`), 'Retrying every few seconds.'])
      }
      summary.textContent = ''
      live.hidden = true
      return
    }
    screen.hidden = true
    scroller.hidden = false
    const t = snapshot.totals
    summary.replaceChildren(stat('s-running', t.running, 'running'), stat('s-waiting', t.waiting, 'waiting'), stat('', t.all, 'total'))
    summary.className = t.waiting > 0 ? 'has-waiting' : t.running > 0 ? 'has-running' : ''
    const wasPinging = !live.hidden && !live.classList.contains('stale')
    live.hidden = false
    live.classList.toggle('stale', Boolean(workerProblem))
    if (!wasPinging && !workerProblem) onBeat(ring)
    const liveLabel = (live.lastChild)
    liveLabel.data = workerProblem ? 'stale' : 'live'
    live.title = snapshot.generatedAt ? `Data from ${new Date(snapshot.generatedAt).toLocaleTimeString()}` : ''
    const problems = []
    if (workerProblem) problems.push(`Can't reach the worker (${workerProblem}); showing the last data`)
    for (const e of snapshot.errors ?? []) problems.push(`orca ${e.cmd} failed: ${e.code}`)
    if (snapshot.truncated) problems.push('Too much data; only part of it is drawn')
    banner.textContent = problems.join('; ')
    banner.hidden = problems.length === 0
    const width = scroller.clientWidth || root.clientWidth || 420
    if (selected && !snapshot.nodes.some((n) => n.id === selected)) selected = null
    const hadSelection = !detail.hidden && detail.dataset.kind === 'selection'
    const view = layout(snapshot, { width, collapsed, expanded, selected })
    renderer.draw(view, Date.now())
    if (view.selected) {
      showSelection(view)
      detail.dataset.kind = 'selection'
    } else if (hadSelection) {
      detail.hidden = true
      detail.dataset.kind = ''
    }
  }

  function accept(next) {
    if (!next || typeof next !== 'object' || next.v !== 1) return
    snapshot = next
    draw()
  }

  async function hello() {
    try {
      accept(unwrap(await orca.plugin.request('fleet.hello')))
      workerProblem = null
    } catch (error) {
      workerProblem = codeOf(error)
      draw()
    }
  }

  async function ping() {
    try {
      const answer = unwrap(await orca.plugin.request('fleet.ping'))
      pingFailures = 0
      if (workerProblem) {
        workerProblem = null
        await hello()
      } else if (answer && typeof answer.seq === 'number' && snapshot && answer.seq !== snapshot.seq) {
        await hello()
      }
    } catch (error) {
      pingFailures++
      if (pingFailures >= 2) {
        workerProblem = codeOf(error)
        draw()
      }
    }
  }

  orca.plugin.on('fleet.snapshot', (payload) => accept(payload))
  canvas.addEventListener('click', (ev) => {
    if (selected && (ev.target === canvas || ev.target === svgLayer)) select(null)
  })
  document.addEventListener('keydown', (ev) => {
    if (ev.key === 'Escape' && selected) select(null)
  })
  orca.on('theme', () => draw())
  new ResizeObserver(() => draw()).observe(scroller)
  setInterval(() => void ping(), options.pingMs ?? PING_MS)
  setInterval(() => renderer.tickTimes(Date.now()), 30000)

  void (async () => {
    try {
      const stored = await orca.storage.get(COLLAPSED_KEY)
      const value = stored && typeof stored === 'object' && 'value' in stored && !Array.isArray(stored) ? stored.value : stored
      if (Array.isArray(value)) collapsed = new Set(value.filter((v) => typeof v === 'string'))
      const open = await orca.storage.get(EXPANDED_KEY)
      const list = open && typeof open === 'object' && 'value' in open && !Array.isArray(open) ? open.value : open
      if (Array.isArray(list)) expanded = new Set(list.filter((v) => typeof v === 'string'))
    } catch {
    }
    draw()
    await hello()
  })()

  return { accept, draw, get snapshot() { return snapshot } }
}

function stat(cls, n, word) {
  const pill = document.createElement('span')
  pill.className = `stat ${cls}${n ? '' : ' zero'}`
  const num = document.createElement('b')
  num.textContent = String(n)
  pill.append(num, document.createTextNode(` ${word}`))
  return pill
}

function unwrap(answer) {
  if (answer && typeof answer === 'object' && 'output' in answer && Object.keys(answer).length === 1) return answer.output
  return answer
}

function codeOf(error) {
  const code = (error)?.code
  return typeof code === 'string' && /^[a-z0-9_.-]{1,48}$/i.test(code) ? code : 'error'
}
