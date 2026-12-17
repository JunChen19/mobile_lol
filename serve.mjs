import http from 'node:http'
import os from 'node:os'
import { readFile, writeFile } from 'node:fs/promises'
import { gzipSync } from 'node:zlib'
import { once } from 'node:events'
import qrcode from 'qrcode'

// Serve only the built game. No source directory or account data is exposed.
const page = await readFile(new URL('./dist/index.html', import.meta.url))
const compressed = gzipSync(page)
const interfaces = Object.entries(os.networkInterfaces())
const lan = interfaces
  .filter(([key]) => /^(en\d+|eth\d+|wl|Wi-Fi|Ethernet)/i.test(key))
  .flatMap(([, ips]) => ips)
  .find(
    (ip) =>
      ip.family === 'IPv4' &&
      !ip.internal &&
      /^(10\.|192\.168\.|172\.(1[6-9]|2[0-9]|3[01])\.)/.test(ip.address)
  )
const handle = (req, res) => {
  const path = req.url.split('?')[0]
  if (!['GET', 'HEAD'].includes(req.method) || !['/', '/index.html'].includes(path)) {
    res.writeHead(404)
    res.end()
    return
  }
  const gzip = /\bgzip\b/.test(req.headers['accept-encoding'] || '')
  const content = gzip ? compressed : page
  res.setHeader('Content-Type', 'text/html; charset=utf-8')
  res.setHeader('Cache-Control', 'no-store')
  res.setHeader('Vary', 'Accept-Encoding')
  res.setHeader('Content-Length', content.length)
  if (gzip) res.setHeader('Content-Encoding', 'gzip')
  res.end(req.method === 'HEAD' ? undefined : content)
}
let port = 4173
while (true) {
  const local = http.createServer(handle)
  try {
    local.listen(port, '127.0.0.1')
    await once(local, 'listening')
    if (lan) {
      const phone = http.createServer(handle)
      phone.listen(port, lan.address)
      await once(phone, 'listening')
    }
    break
  } catch (err) {
    local.close()
    if (err.code !== 'EADDRINUSE' || port >= 4200) throw err
    port++
  }
}
console.log('星瀑峡谷 · 电脑打开 http://127.0.0.1:' + port + '/')
if (lan) {
  const url = 'http://' + lan.address + ':' + port + '/'
  console.log('手机连到同一局域网，扫码或打开 ' + url + '\n')
  const data = await qrcode.toBuffer(url, {
    margin: 4,
    scale: 7,
    color: { dark: '#081B2A', light: '#FFFFFF' },
  })
  await writeFile(new URL('./手机扫码.png', import.meta.url), data)
  console.log(await qrcode.toString(url, { type: 'terminal', small: true }))
} else console.log('未找到局域网连接。手机试玩请在电脑连接 Wi-Fi 后重新启动。')
console.log('打开游戏后即可离线游玩。按 Control + C 停止提供网页。')
