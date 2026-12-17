import http from 'node:http'
import os from 'node:os'
import { readFile, writeFile } from 'node:fs/promises'
import { gzipSync } from 'node:zlib'
import { once } from 'node:events'
import qrcode from 'qrcode'
import { createLobby } from './server/rooms.mjs'

// Both listeners share one lobby. The HTML file stays playable alone without a server.
const lan = Object.entries(os.networkInterfaces())
  .filter(([key]) => /^(en\d+|eth\d+|wl|Wi-Fi|Ethernet)/i.test(key))
  .flatMap(([, ips]) => ips)
  .find(
    (ip) =>
      ip.family === 'IPv4' &&
      !ip.internal &&
      /^(10\.|192\.168\.|172\.(1[6-9]|2[0-9]|3[01])\.)/.test(ip.address)
  )
const html = await readFile(new URL('./dist/index.html', import.meta.url), 'utf8')
const lobby = createLobby()
let page, compressed, share
const qrCache = new Map()
async function qr(id = '') {
  if (!qrCache.has(id)) {
    if (qrCache.size >= 64) qrCache.clear()
    qrCache.set(
      id,
      qrcode.toBuffer(share + (id ? '?room=' + id : ''), {
        margin: 4,
        scale: 7,
        color: { dark: '#081B2A', light: '#FFFFFF' },
      })
    )
  }
  return qrCache.get(id)
}
async function handle(req, res) {
  const [path, query] = req.url.split('?')
  if (
    !['GET', 'HEAD'].includes(req.method) ||
    !['/', '/index.html', '/lol', '/lol/', '/invite.png'].includes(path) ||
    !page
  ) {
    res.writeHead(404)
    res.end()
    return
  }
  res.setHeader('Cache-Control', 'no-store')
  res.setHeader('X-Star-Lobby', '1')
  if (path === '/invite.png') {
    const id = new URLSearchParams(query).get('room')
    res.setHeader('Content-Type', 'image/png')
    res.end(await qr(/^\d{6}$/.test(id) ? id : ''))
    return
  }
  const gzip = /\bgzip\b/.test(req.headers['accept-encoding'] || '')
  const content = gzip ? compressed : page
  res.setHeader('Content-Type', 'text/html; charset=utf-8')
  res.setHeader('Vary', 'Accept-Encoding')
  res.setHeader('Content-Length', content.length)
  if (gzip) res.setHeader('Content-Encoding', 'gzip')
  res.end(req.method === 'HEAD' ? undefined : content)
}
let port = Number(process.env.PORT) || 4173
const servers = []
while (true) {
  try {
    for (const host of ['127.0.0.1', ...(lan ? [lan.address] : [])]) {
      const server = http.createServer((req, res) => {
        handle(req, res).catch(() => {
          res.writeHead(500)
          res.end()
        })
      })
      server.listen(port, host)
      await once(server, 'listening')
      servers.push(server)
    }
    break
  } catch (err) {
    for (const server of servers.splice(0)) server.close()
    if (err.code !== 'EADDRINUSE' || process.env.PORT || port >= 4200) throw err
    port++
  }
}
share = 'http://' + (lan?.address || '127.0.0.1') + ':' + port + '/'
page = Buffer.from(html.replace('<head>', '<head><meta name="star-lobby" content="' + share + '">'))
compressed = gzipSync(page)
for (const server of servers) lobby.attach(server)
console.log('星瀑峡谷 · 联机大厅 http://127.0.0.1:' + port + '/')
if (lan) {
  console.log('手机连到同一局域网，扫码或打开 ' + share + '\n')
  await writeFile(new URL('./手机扫码.png', import.meta.url), await qr())
  console.log(await qrcode.toString(share, { type: 'terminal', small: true }))
} else console.log('未找到局域网连接。手机试玩请在电脑连接 Wi-Fi 后重新启动。')
console.log('多人对战期间请保持服务器运行。按 Control + C 停止。')
function close() {
  lobby.close()
  for (const s of servers) {
    s.close()
    s.closeAllConnections()
  }
}
process.once('SIGINT', close)
process.once('SIGTERM', close)
