let pages
for (let i = 0; !pages?.some((p) => p.type === 'page'); i++) {
  try { pages = await (await fetch('http://127.0.0.1:9222/json')).json() } catch (e) { if (i > 30) throw e }
  if (i > 30) break
  await new Promise((r) => setTimeout(r, 1000))
}
const ws = new WebSocket(pages.find((p) => p.type === 'page').webSocketDebuggerUrl)
await new Promise((r) => (ws.onopen = r))
let id = 0
const run = (expression) => new Promise((r) => {
  const n = ++id
  const on = (e) => { const m = JSON.parse(e.data); if (m.id === n) { ws.removeEventListener('message', on); r(m.result.result.value) } }
  ws.addEventListener('message', on)
  ws.send(JSON.stringify({ id: n, method: 'Runtime.evaluate', params: { expression, awaitPromise: true, returnByValue: true } }))
})
const out = JSON.parse(await run(`(async()=>JSON.stringify({text:document.body.innerText,health:await window.langliveApi.getSystemHealth(),settings:await window.langliveApi.getSettings(),rooms:await window.langliveApi.listRooms(),logs:await window.langliveApi.listLogs()}))()`))
console.log(JSON.stringify(out, null, 1))
const ok = out.health.ffmpegAvailable && out.settings.theme === 'dracula' && out.settings.launchAtLogin && out.rooms.length === 1 && out.rooms[0].anchorName === '測試主播' && out.text.includes('測試主播')
console.log('UI OK:', ok)
process.exit(ok ? 0 : 1)
