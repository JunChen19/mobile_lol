import { Peer, util, type DataConnection } from 'peerjs'
import { createHost } from './host'

// No account or directory of public hosts. Share a fresh, random ID per session.
const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'
export const validCode = (code: string) => /^[A-HJ-NP-Z2-9]{10}$/.test(code)
export function makeCode() {
  return Array.from(crypto.getRandomValues(new Uint8Array(10)), (v) => alphabet[v & 31]).join('')
}
export function invite(code: string) {
  const url = new URL(location.href)
  url.search = ''
  url.hash = 's=' + code
  return url.href
}
const prefix = 'starvale-v1-'
const signalError = '无法连接配对服务，请检查网络后重试'
const rtcError = '此浏览器不支持 WebRTC，请用手机系统浏览器打开游戏'
const channelError = '无法与主机建立连接，请确认主机页面在前台，并尝试允许设备互访的 Wi-Fi'
const lost = '已与主机断开连接'
const supported = () => typeof RTCPeerConnection !== 'undefined' && util.supports.data

function endpoint(id: string) {
  // Retain PeerJS's default relay candidates, with an additional STUN endpoint.
  return new Peer(id, {
    secure: true,
    config: { iceServers: [{ urls: 'stun:stun.cloudflare.com:3478' }, ...util.defaultConfig.iceServers] },
  })
}

type Host = ReturnType<typeof createHost>
export type HostState = 'starting' | 'open' | 'reconnecting' | 'failed'

// Both ends monitor the actual data channel. Signalling can disappear while a game continues.
function accept(host: Host, conn: DataConnection) {
  if (conn.serialization !== 'raw' || host.stats().online >= 24) return conn.close()
  let client: ReturnType<Host['connect']> | undefined
  let last = performance.now()
  const check = window.setInterval(() => {
    if (performance.now() - last > (client ? 9500 : 16000)) return drop()
    if (conn.open) conn.send('ping')
  }, 2000)
  function drop() {
    clearInterval(check)
    client?.disconnect()
    client = undefined
    if (conn.provider) conn.close()
  }
  conn.on('close', drop)
  conn.on('error', drop)
  conn.on('open', () => {
    last = performance.now()
    client = host.connect({
      send: (text) => conn.send(text),
      bufferedAmount: () => conn.dataChannel?.bufferedAmount ?? 0,
      close: drop,
    })
  })
  conn.on('data', (data) => {
    if (typeof data !== 'string') return drop()
    last = performance.now()
    if (data !== 'pong') client?.receive(data)
  })
}

export function startHost(code: string, report: (state: HostState, message: string) => void) {
  if (!supported()) throw new Error(rtcError + '，再点 Server 创建主机')
  const peer = endpoint(prefix + code)
  const host = createHost()
  let online = false
  let stopped = false
  let retry = 0
  let deadline = 0
  function stop() {
    if (stopped) return
    stopped = true
    clearTimeout(deadline)
    clearTimeout(retry)
    host.close()
    peer.destroy()
  }
  function failed(reason: string) {
    if (stopped) return
    stop()
    report('failed', reason)
  }
  function reconnect() {
    if (stopped) return
    clearTimeout(retry)
    clearTimeout(deadline)
    if (!online || peer.destroyed) return failed(signalError)
    report('reconnecting', '配对服务断开，正在重连。已连接的玩家可以继续对战')
    retry = window.setTimeout(() => {
      if (stopped || peer.open) return
      deadline = window.setTimeout(() => peer.disconnect(), 12000)
      peer.reconnect()
    }, 3500)
  }
  deadline = window.setTimeout(() => failed(signalError), 15000)
  peer.on('open', () => {
    clearTimeout(retry)
    clearTimeout(deadline)
    online = true
    report('open', '主机在线')
  })
  peer.on('connection', (conn) => accept(host, conn))
  peer.on('call', (call) => call.close())
  peer.on('disconnected', reconnect)
  peer.on('close', () => failed('主机已关闭，请重新创建'))
  peer.on('error', (err) => {
    // Individual connection errors (including a guest closing a tab) don't end other games.
    if (!online) failed(err.type === 'unavailable-id' ? '主机创建失败，请重试' : signalError)
  })
  return { stop, stats: host.stats }
}

export interface GuestSocket {
  onopen: (() => void) | null
  onmessage: ((ev: { data: string }) => void) | null
  onclose: ((ev: { reason: string }) => void) | null
  readyState: number
  send(data: string): void
  close(): void
}

export function openGuest(code: string): GuestSocket {
  let peer: Peer | undefined
  let conn: DataConnection | undefined
  let last = 0
  let heartbeat = 0
  let deadline = 0
  function finish(reason: string) {
    if (socket.readyState === 3) return
    socket.readyState = 3
    clearTimeout(deadline)
    clearInterval(heartbeat)
    removeEventListener('pagehide', hide)
    peer?.destroy()
    socket.onclose?.({ reason })
  }
  function hide() {
    // Close promptly so that a refreshed tab can reclaim its seat.
    socket.onclose = null
    socket.close()
  }
  const socket: GuestSocket = {
    readyState: 0,
    onopen: null,
    onmessage: null,
    onclose: null,
    send: (text) => {
      if (conn?.open) conn.send(text)
    },
    close: () => finish(lost),
  }
  addEventListener('pagehide', hide)
  queueMicrotask(() => {
    if (socket.readyState === 3) return
    if (!supported()) return finish(rtcError)
    try {
      peer = endpoint('star-player-' + makeCode() + makeCode())
      deadline = window.setTimeout(() => finish(signalError), 12000)
      peer.on('open', () => {
        clearTimeout(deadline)
        deadline = window.setTimeout(() => finish(channelError), 12000)
        conn = peer!.connect(prefix + code, { serialization: 'raw', reliable: true })
        conn.on('open', () => {
          clearTimeout(deadline)
          socket.readyState = 1
          last = performance.now()
          heartbeat = window.setInterval(() => {
            if (performance.now() - last > 9500) finish(lost)
          }, 2000)
          socket.onopen?.()
        })
        conn.on('data', (data) => {
          if (typeof data !== 'string') return
          last = performance.now()
          if (data === 'ping') return socket.send('pong')
          socket.onmessage?.({ data })
        })
        conn.on('close', () => finish(lost))
        conn.on('error', () => finish(channelError))
      })
      peer.on('error', (err) => {
        if (conn?.open) return
        if (err.type === 'peer-unavailable') finish('未找到主机，请确认主机仍在线，或返回首页重新查找')
        else finish(conn ? channelError : signalError)
      })
      peer.on('close', () => finish(lost))
    } catch {
      finish(signalError)
    }
  })
  return socket
}
