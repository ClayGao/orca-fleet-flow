const params = new URL(location.href).searchParams
const data = params.get('data') ?? 'live'
let theme = params.get('theme') ?? (matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light')
const board = document.getElementById('board')
const side = document.getElementById('side')
const scenario = params.get('scenario') ?? 'busy'
board.src = `./frame.html?surface=editor&data=${data}&scenario=${scenario}&theme=${theme}`
side.src = `./frame.html?data=${data}&scenario=${scenario}&theme=${theme}`
document.getElementById('theme').addEventListener('click', () => {
  theme = theme === 'dark' ? 'light' : 'dark'
  for (const frame of [board, side]) frame.contentWindow.postMessage({ type: 'theme', theme }, location.origin)
})
document.getElementById('toggle').addEventListener('click', () => (side.hidden = !side.hidden))
