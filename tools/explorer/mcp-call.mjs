// Calls one tool of the Explorer's MCP server over HTTP (unity-explorer-mcp skill, the curl fallback, as one script):
//   node tools/explorer/mcp-call.mjs <tool> '<json args>' [file for a returned image]
//   node tools/explorer/mcp-call.mjs list                       (the tools' names)
// The Explorer must run with its MCP server on port 8123 (npm run start -- --mcp).
const ENDPOINT = 'http://127.0.0.1:8123/unity-explorer-mcp'
const [tool, argsJson, outFile] = process.argv.slice(2)
const headers = { 'Content-Type': 'application/json', Accept: 'application/json, text/event-stream' }
async function post(body, session) {
  const res = await fetch(ENDPOINT, { method: 'POST', headers: session ? { ...headers, 'mcp-session-id': session } : headers, body: JSON.stringify(body) })
  const text = await res.text()
  const id = res.headers.get('mcp-session-id')
  const lines = text.split('\n').filter((l) => l.startsWith('data:')).map((l) => l.slice(5).trim())
  const payload = lines.length ? lines[lines.length - 1] : text
  return { id, json: payload ? JSON.parse(payload) : null }
}
const init = await post({ jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'cli', version: '1' } } })
const session = init.id
await fetch(ENDPOINT, { method: 'POST', headers: { ...headers, 'mcp-session-id': session }, body: JSON.stringify({ jsonrpc: '2.0', method: 'notifications/initialized' }) })
if (tool === 'list') {
  const r = await post({ jsonrpc: '2.0', id: 2, method: 'tools/list' }, session)
  console.log(r.json.result.tools.map((t) => t.name).join('\n'))
} else {
  const r = await post({ jsonrpc: '2.0', id: 2, method: 'tools/call', params: { name: tool, arguments: JSON.parse(argsJson || '{}') } }, session)
  for (const c of r.json?.result?.content ?? []) {
    if (c.type === 'image' && outFile) {
      const fs = await import('node:fs')
      fs.writeFileSync(outFile, Buffer.from(c.data, 'base64'))
      console.log('image written to', outFile)
    } else console.log(c.text ?? JSON.stringify(c))
  }
  if (r.json?.error) console.log(JSON.stringify(r.json.error))
}
