import { WebSocket, WebSocketServer } from 'ws'
import { createHost } from '../src/host.ts'

export function createLobby() {
  const host = createHost()
  const servers = new Set()
  const wss = new WebSocketServer({
    noServer: true,
    clientTracking: true,
    maxPayload: 4096,
    perMessageDeflate: false,
  })
  let closed = false

  wss.on('connection', (ws) => {
    const peer = host.connect({
      send: (text) => {
        if (ws.readyState === WebSocket.OPEN) ws.send(text)
      },
      bufferedAmount: () => ws.bufferedAmount,
      close: () => ws.terminate(),
    })
    ws.alive = true
    ws.on('pong', () => {
      ws.alive = true
    })
    ws.on('error', () => ws.terminate())
    ws.on('message', (data, binary) => {
      if (!binary) peer.receive(data.toString())
    })
    ws.on('close', peer.disconnect)
  })

  const heartbeat = setInterval(() => {
    for (const ws of wss.clients) {
      if (ws.readyState !== WebSocket.OPEN) continue
      if (!ws.alive) ws.terminate()
      else {
        ws.alive = false
        ws.ping()
      }
    }
  }, 10000)

  function upgrade(req, socket, head) {
    if (closed || req.url !== '/ws') {
      socket.destroy()
      return
    }
    if (req.headers.origin) {
      try {
        if (new URL(req.headers.origin).host !== req.headers.host) {
          socket.destroy()
          return
        }
      } catch {
        socket.destroy()
        return
      }
    }
    wss.handleUpgrade(req, socket, head, (ws) => wss.emit('connection', ws, req))
  }

  return {
    attach(server) {
      if (closed || servers.has(server)) return
      servers.add(server)
      server.on('upgrade', upgrade)
    },
    close() {
      if (closed) return
      closed = true
      clearInterval(heartbeat)
      for (const server of servers) server.off('upgrade', upgrade)
      servers.clear()
      host.close()
      wss.close()
    },
  }
}
