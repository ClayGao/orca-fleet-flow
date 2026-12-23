import { askOf, buildActivity, buildBoard, isRunning, isSession, nameOf, NO_AGENT, recent } from './board-model.js'

export const FAILED = 'Stopped with an error'
export const BOTS = 'bots'

const newest = (a, b) => (b.t ?? 0) - (a.t ?? 0)
const oldest = (a, b) => (a.t ?? Infinity) - (b.t ?? Infinity)
const HOME = / · bot home$/
const repoOf = (node) => node.sub.replace(HOME, '') || '(no repo)'

function inTurn(list, turns) {
  const here = new Set(list.map((e) => e.id))
  for (const id of [...turns.keys()]) if (!here.has(id)) turns.delete(id)
  for (const { id } of list.filter((e) => !turns.has(e.id)).sort(oldest)) turns.set(id, Math.max(0, ...turns.values()) + 1)
  return list.sort((a, b) => turns.get(a.id) - turns.get(b.id))
}

export function buildSide(snapshot, { now = Date.now(), order = new Map(), turns = new Map() } = {}) {
  const board = buildBoard(snapshot, { now, order })
  const { byId } = board
  const frames = board.tiles.filter((t) => t.kind === 'frame')
  const titles = new Map(frames.flatMap((f) => f.cards.map((c) => [c.node.id, c.title])))
  const nowOf = (node) => {
    if (node.state === 'failed') return FAILED
    const by = byId.get(node.sender)
    const tool = node.sub.startsWith('using ') ? node.sub.slice(6) : 'Thinking'
    return by?.kind === 'agent' ? `${tool} · Started by ${titles.get(by.id) ?? nameOf(by)}` : tool
  }
  const part = (test) => (frame) => {
    const cards = frame.cards.filter((c) => test(c.node)).map((c) => ({ ...c, now: askOf(c.node) ? '' : nowOf(c.node) }))
    const { id, home, sub, hue, prs } = frame
    return cards.length ? [{ id, kind: 'frame', home, sub, hue, prs, cards, t: Math.min(...cards.map((c) => c.node.t ?? Infinity)) }] : []
  }
  const inOrder = [...frames].sort((a, b) => order.get(a.id) - order.get(b.id))
  const one = ({ id, kind, node, from, title }) => ({ id, kind, node, title: from ?? title, t: node.t })
  const need = inTurn([...board.tiles.filter((t) => t.kind !== 'frame' && t.zone === 'need').map(one), ...frames.flatMap(part(askOf))], turns)
  const run = inOrder.flatMap(part(isRunning))
  const failed = inOrder.flatMap(part((n) => isSession(n) && n.state === 'failed' && recent(n, now)))
  const wait = board.tiles.filter((t) => t.zone === 'wait').map((t) => ({ ...one(t), text: t.node.wait || NO_AGENT })).sort(oldest)
  const done = buildActivity(snapshot, now).find((s) => s.key === 'done')?.rows ?? []

  const parts = [...need, ...run, ...failed]
  const drawn = new Set([...parts.flatMap((p) => (p.kind === 'frame' ? [p.home.id, ...p.cards.map((c) => c.node.id), ...p.prs.map((n) => n.id)] : [p.id])), ...[...wait, ...done].map((r) => r.id)])
  const rest = (kind) => snapshot.nodes.filter((n) => n.kind === kind && !drawn.has(n.id))
  const line = (node, more = {}) => ({ id: node.id, node, title: nameOf(node), t: node.t, prs: [], agents: [], ...more })
  const [agents, prs] = [rest('agent'), rest('pr')]
  const repos = new Map()
  const file = (repo, row) => repos.set(repo, [...(repos.get(repo) ?? []), row])
  const homes = []
  const put = (home, row) => (HOME.test(home.sub) ? homes.push(row) : file(repoOf(home), row))
  for (const home of rest('workspace')) put(home, line(home, { prs: prs.filter((n) => n.parent === home.id), agents: agents.filter((n) => n.parent === home.id).sort(newest).map((n) => line(n)) }))
  for (const node of agents) if (drawn.has(node.parent)) put(byId.get(node.parent), line(node))
  const quiet = [...repos].map(([title, rows]) => ({ id: `repo:${title}`, title, rows: rows.sort(newest) })).sort((a, b) => b.rows.length - a.rows.length || (a.title < b.title ? -1 : 1))
  const botRows = snapshot.groups
    .filter((g) => g.kind === 'bot')
    .flatMap((g) => [...snapshot.nodes.filter((n) => n.group === g.id && n.kind === 'bot').map((n) => line(n, { bot: true })), ...[...rest('chat'), ...rest('item')].filter((n) => n.group === g.id).sort(newest).map((n) => line(n))])
  if (botRows.length || homes.length) quiet.push({ id: BOTS, title: 'Bots', rows: [...botRows, ...homes] })
  return { need, run, failed, wait, done, quiet, counts: board.counts }
}
