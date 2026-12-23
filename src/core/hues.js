import { homesOf, hueOf, nextHue, readShown } from '../ui/board-model.js'

export function makeHues() {
  const past = new Map()
  let shown = new Map()

  return function paint(snapshot, now) {
    const bots = snapshot.nodes.filter((n) => n.kind === 'bot')
    for (const bot of bots) bot.hue = hueOf(bot.title)
    const homes = homesOf(readShown(snapshot, { now })).filter((n) => n.kind !== 'bot').sort((a, b) => (a.title < b.title ? -1 : a.title > b.title ? 1 : a.id < b.id ? -1 : 1))
    const next = new Map(homes.filter((n) => shown.has(n.id)).map((n) => [n.id, shown.get(n.id)]))
    for (const { id, title } of homes) {
      if (next.has(id)) continue
      const used = [...next.values()]
      next.set(id, past.has(id) && !used.includes(past.get(id)) ? past.get(id) : nextHue(title, used, bots.map((b) => b.hue)))
    }
    shown = next
    const all = new Set(snapshot.nodes.map((n) => n.id))
    for (const [id, hue] of next) past.set(id, hue)
    for (const id of past.keys()) if (!all.has(id)) past.delete(id)
    for (const home of homes) home.hue = next.get(home.id)
  }
}
