const select = document.getElementById('scenario')
const width = document.getElementById('width')
const frames = { light: document.getElementById('light'), dark: document.getElementById('dark') }
const load = () => {
  for (const [theme, frame] of Object.entries(frames)) {
    frame.style.width = `${width.value}px`
    frame.src = `./frame.html?theme=${theme}&scenario=${select.value}`
  }
}
select.addEventListener('change', load)
width.addEventListener('change', load)
document.getElementById('step').addEventListener('click', () => {
  for (const frame of Object.values(frames)) frame.contentWindow.postMessage({ type: 'step' }, location.origin)
})
load()
