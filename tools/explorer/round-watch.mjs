// Watches a running Explorer for a whole round: every few seconds the frame rate, the scene's new log lines and a
// picture, written under the folder given.
//   node round-watch.mjs <outDir> [seconds]
import fs from 'node:fs'
const ENDPOINT = 'http://127.0.0.1:8123/unity-explorer-mcp'
const outDir = process.argv[2]
const total = Number(process.argv[3] ?? 450)
const headers = { 'Content-Type': 'application/json', Accept: 'application/json, text/event-stream' }
const started = Date.now()
const elapsed = () => ((Date.now() - started) / 1000).toFixed(0).padStart(3, '0')
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
async function post(body, session) {
  const res = await fetch(ENDPOINT, { method: 'POST', headers: session ? { ...headers, 'mcp-session-id': session } : headers, body: JSON.stringify(body) })
  const text = await res.text()
  const id = res.headers.get('mcp-session-id')
  const lines = text.split('\n').filter((l) => l.startsWith('data:')).map((l) => l.slice(5).trim())
  const payload = lines.length ? lines[lines.length - 1] : text
  return { id, json: payload ? JSON.parse(payload) : null }
}
const init = await post({ jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'watch', version: '1' } } })
const session = init.id
await fetch(ENDPOINT, { method: 'POST', headers: { ...headers, 'mcp-session-id': session }, body: JSON.stringify({ jsonrpc: '2.0', method: 'notifications/initialized' }) })
let rpc = 10
async function call(name, args) {
  const r = await post({ jsonrpc: '2.0', id: rpc++, method: 'tools/call', params: { name, arguments: args } }, session)
  return r.json?.result?.content ?? []
}
fs.mkdirSync(outDir, { recursive: true })
const log = (line) => {
  fs.appendFileSync(`${outDir}/watch.log`, line + '\n')
}
let seq = Number(process.argv[4] ?? 0)
let shot = 0
while ((Date.now() - started) / 1000 < total) {
  try {
    const perf = await call('get_performance_stats', { sampleSeconds: 2 })
    const perfText = (perf[0]?.text ?? '').replace(/\s+/g, ' ')
    const fps = /Render: ([\d.]+) fps avg \(min ([\d.]+)/.exec(perfText)
    const hiccups = /(\d+) hiccup/.exec(perfText)
    const logs = await call('get_scene_logs', { sinceSeq: seq, limit: 200, includeClient: true })
    const text = logs[0]?.text ?? ''
    const latest = /latestSeq=(\d+)/.exec(text)
    for (const line of text.split('\n')) {
      const m = /^#(\d+) /.exec(line)
      if (m) seq = Math.max(seq, Number(m[1]))
      if (m && /Error|Exception|\[CLIENT\]|error/.test(line)) log(`  ${line.slice(0, 260)}`)
    }
    if (latest) seq = Math.max(seq, Number(latest[1]))
    const file = `${outDir}/t${elapsed()}.jpg`
    const img = await call('screenshot', {})
    for (const c of img) if (c.type === 'image') fs.writeFileSync(file, Buffer.from(c.data, 'base64'))
    shot++
    log(`t=${elapsed()} fps=${fps ? fps[1] : '?'} min=${fps ? fps[2] : '?'} hiccups=${hiccups ? hiccups[1] : '?'} seq=${seq}`)
  } catch (e) {
    log(`t=${elapsed()} watch error: ${String(e).slice(0, 160)}`)
  }
  await sleep(4000)
}
log(`done: ${shot} pictures`)
