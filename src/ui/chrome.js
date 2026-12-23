import { createLife } from './life.js'
import { el, onBeat } from './render.js'

const BAR_GAP = 8

export const byElementId = (id) => document.getElementById(id)

export function createCount([zone, word, title], button) {
  const root = button(title)
  const n = el('b')
  root.append(el('i', `ba-mark m-${zone}`), n, el('span', 'b-word', word))
  function set(text) {
    if (n.textContent === text) return
    n.textContent = text
    root.title = `${text} ${word}\nGo to ${title}`
    root.setAttribute('aria-label', `${text} ${word}`)
  }
  set('–')
  return { el: root, set }
}

export function createChrome({ main, stats, life = createLife(), extra = null, beside = () => null }) {
  const summary = byElementId('summary')
  const banner = byElementId('banner')
  const screen = byElementId('screen')
  const detail = byElementId('detail')
  const live = el('span', 'live')
  const dot = el('i')
  const ring = el('b', 'ping')
  dot.appendChild(ring)
  onBeat(ring)
  const word = el('span', 'live-word')
  live.append(dot, word)
  const top = summary.parentElement
  top.append(live, ...(extra ? [extra] : []))
  let detailTimer = null

  function note(text, kind) {
    detailTimer = life.cancel(detailTimer)
    detail.textContent = text
    detail.dataset.kind = kind
    detail.hidden = false
  }

  function say(text, ms = 4000) {
    note(text, 'note')
    detailTimer = life.after(() => (detail.hidden = true), ms)
  }

  function endNote(kind) {
    if (detail.dataset.kind !== kind) return
    detail.hidden = true
    detail.dataset.kind = ''
  }

  function showScreen(title, lines) {
    screen.replaceChildren(el('h2', '', title), ...lines.map((line) => el('p', '', line)))
    screen.hidden = false
    main.hidden = true
    summary.textContent = ''
    live.hidden = true
    return false
  }

  function head(snapshot, problem) {
    if (problem && !snapshot) {
      return showScreen("Can't reach the Fleet Flow worker", [`plugin.request returned ${problem}.`, 'Retrying shortly. If this keeps happening, check that Fleet Flow is on in Settings → Plugins.'])
    }
    if (!snapshot || snapshot.phase === 'loading') {
      return showScreen('No data yet', ['Asking Orca for data. The first round takes a few seconds.'])
    }
    if (snapshot.phase === 'error') {
      const failed = snapshot.errors.map((e) => `orca ${e.cmd} failed: ${e.code}`)
      return snapshot.orcaDown
        ? showScreen("Orca doesn't seem to be running", [...failed, 'This updates by itself once Orca is up.'])
        : showScreen("Can't read Orca's data", [...failed, 'Retrying every few seconds.'])
    }
    screen.hidden = true
    main.hidden = false
    const parts = stats()
    if (summary.firstChild !== parts[0]) summary.replaceChildren(...parts)
    const wasPinging = !live.hidden && !live.classList.contains('stale')
    live.hidden = false
    live.classList.toggle('stale', Boolean(problem))
    if (!wasPinging && !problem) onBeat(ring)
    word.textContent = problem ? 'stale' : 'live'
    live.title = snapshot.generatedAt ? `Data from ${new Date(snapshot.generatedAt).toLocaleTimeString()}` : ''
    const problems = []
    if (problem) problems.push(`Can't reach the worker (${problem}); showing the last data`)
    for (const e of snapshot.errors ?? []) problems.push(`orca ${e.cmd} failed: ${e.code}`)
    if (snapshot.truncated) problems.push('Too much data; only part of it is drawn')
    banner.textContent = problems.join('; ')
    banner.hidden = problems.length === 0
    return true
  }

  function crowded() {
    if (summary.lastElementChild.getBoundingClientRect().right > summary.getBoundingClientRect().right + 0.1) return true
    const [a, b] = [top.getBoundingClientRect(), beside()?.getBoundingClientRect()]
    return Boolean(b?.width) && a.bottom > b.top && a.right + BAR_GAP > b.left
  }

  function fit() {
    if (!summary.lastElementChild || !top.offsetWidth) return
    top.classList.remove('slim', 'tight')
    if (!crowded()) return
    top.classList.add('slim')
    if (crowded()) top.classList.replace('slim', 'tight')
  }
  life.own(new ResizeObserver(fit)).observe(byElementId('app'))

  return { head, note, say, endNote, fit }
}

export function createFeed(orca, { pingMs, onData, onFocus = () => {}, pingInput = () => undefined, helloInput, awake = () => true, life = createLife() }) {
  let snapshot = null
  let problem = null
  let failures = 0
  let undrawn = false

  function draw() {
    if (life.over) return
    try {
      onData(snapshot, problem)
      undrawn = false
    } catch (error) {
      undrawn = true
      console.error('Fleet Flow could not draw this update', error)
    }
  }

  function accept(next) {
    if (life.over || !next || typeof next !== 'object' || next.v !== 1) return
    snapshot = next
    draw()
  }

  async function hello() {
    try {
      const next = unwrap(await orca.plugin.request('fleet.hello', helloInput))
      problem = null
      accept(next)
    } catch (error) {
      problem = codeOf(error)
      draw()
    }
  }

  async function ping() {
    try {
      const answer = unwrap(await orca.plugin.request('fleet.ping', pingInput()))
      if (life.over) return
      failures = 0
      if (problem || (answer && typeof answer.seq === 'number' && snapshot && answer.seq !== snapshot.seq)) await hello()
      else if (undrawn) draw()
      if (answer && answer.focus) onFocus(answer.focus)
    } catch (error) {
      failures++
      if (failures >= 2) {
        problem = codeOf(error)
        draw()
      }
    }
  }

  life.own(orca.plugin.on('fleet.snapshot', (payload) => awake() && accept(payload)))
  life.every(() => awake() && void ping(), pingMs)

  return { hello, ping, accept, get snapshot() { return snapshot }, get problem() { return problem } }
}

export function createOpener(orca, say) {
  return async function open(node, { direct = false } = {}) {
    if (node.kind === 'pr') {
      if (typeof node.url !== 'string' || !node.url.startsWith('https://github.com/')) return say('This PR has no GitHub link')
      try {
        const r = await orca.shell.openExternal(node.url)
        if (r && r.opened === false) say('Did not open this PR')
      } catch (error) {
        say(`Could not open this PR (${codeOf(error)})`)
      }
      return
    }
    try {
      const out = unwrap(await orca.plugin.request('fleet.open', { id: node.id, ...(direct ? { direct } : {}) }))
      if (!out || !out.ok) say(`Could not open it (${out ? out.reason : 'no_answer'})`)
      else if (out.how === 'board') say('Shown on the whiteboard. Click it again to open it in Orca.')
    } catch (error) {
      say(`Could not open it (${codeOf(error)})`)
    }
  }
}

export async function load(orca, key) {
  try {
    const stored = await orca.storage.get(key)
    return stored && typeof stored === 'object' && 'value' in stored && !Array.isArray(stored) ? stored.value : stored
  } catch {
    return null
  }
}

export async function save(orca, key, value) {
  try {
    await orca.storage.set(key, value)
  } catch {
  }
}

export function unwrap(answer) {
  if (answer && typeof answer === 'object' && 'output' in answer && Object.keys(answer).length === 1) return answer.output
  return answer
}

export function codeOf(error) {
  const code = (error)?.code
  return typeof code === 'string' && /^[a-z0-9_.-]{1,48}$/i.test(code) ? code : 'error'
}
