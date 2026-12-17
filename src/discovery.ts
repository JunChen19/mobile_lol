import { Peer, type DataConnection } from 'peerjs'
import { makeCode, validCode } from './peer'

// Browsers don't expose an SSID. A STUN mapping narrows the search to this site's
// network exit. It is not proof of proximity (e.g. carrier NAT). Both peers must
// establish a second, local-only channel before the private game invitation is sent.
function mappedAddress(): Promise<string> {
  return new Promise((resolve) => {
    const pc = new RTCPeerConnection({ iceServers: [{ urls: 'stun:stun.cloudflare.com:3478' }] })
    const addresses = new Set<string>()
    let done = false
    let timeout = window.setTimeout(finish, 1800)
    function finish() {
      if (done) return
      done = true
      clearTimeout(timeout)
      pc.close()
      resolve([...addresses].sort()[0] || 'local-only')
    }
    pc.onicecandidate = ({ candidate }) => {
      if (!candidate) return finish()
      if (candidate.type !== 'srflx' || !candidate.address?.includes('.')) return
      addresses.add(candidate.address)
      if (addresses.size === 1) {
        clearTimeout(timeout)
        timeout = window.setTimeout(finish, 200)
      }
    }
    pc.createDataChannel('network')
    pc.createOffer()
      .then((offer) => pc.setLocalDescription(offer))
      .catch(finish)
  })
}

let cached: Promise<string> | undefined
let expires = 0
function directory() {
  if (!cached || Date.now() >= expires) {
    expires = Date.now() + 45000
    cached = mappedAddress().then(async (gateway) => {
      const site = location.origin + location.pathname.replace(/index\.html$/, '')
      const bytes = new TextEncoder().encode('starvale-local-v1/' + site + '/' + gateway)
      const hash = new Uint8Array(await crypto.subtle.digest('SHA-256', bytes))
      return 'sv-local-' + Array.from(hash.slice(0, 16), (v) => v.toString(16).padStart(2, '0')).join('')
    })
  }
  return cached
}
export function localSupport() {
  return typeof RTCPeerConnection !== 'undefined' && !!crypto.subtle
}
function localPeer(id: string) {
  // Discovery must never fall back to a public STUN or TURN route.
  return new Peer(id, { secure: true, config: { iceServers: [] } })
}

function privateEndpoint(address: string | null | undefined) {
  if (!address) return false
  return /(?:\.local\.?$)|^(?:10\.|192\.168\.|172\.(?:1[6-9]|2\d|3[01])\.|169\.254\.|127\.|f[cd][0-9a-f]{2}:|fe[89ab][0-9a-f]:|::1$)/i.test(
    address
  )
}

async function localRoute(link: DataConnection) {
  try {
    const pc = link.peerConnection
    const ice = pc.sctp?.transport.iceTransport
    const pair = ice?.getSelectedCandidatePair?.()
    if (pair) {
      if (pair.local.type !== 'host' || !privateEndpoint(pair.local.address)) return false
      if (pair.remote.type === 'host') return privateEndpoint(pair.remote.address)
      // Chromium may label the inbound side of an mDNS-only handshake as
      // redacted prflx. Neither side advertises public candidates for discovery.
      return (
        pair.remote.type === 'prflx' &&
        pair.remote.address?.startsWith('redacted') &&
        !!pair.local.address?.endsWith('.local') &&
        !pc.getConfiguration().iceServers?.length
      )
    }
    // Some mobile engines expose the selected path only via getStats().
    const stats = await pc.getStats()
    for (const transport of stats.values()) {
      if (transport.type !== 'transport' || !transport.selectedCandidatePairId) continue
      const selected = stats.get(transport.selectedCandidatePairId)
      const a = stats.get(selected?.localCandidateId),
        b = stats.get(selected?.remoteCandidateId)
      return (
        a?.candidateType === 'host' &&
        b?.candidateType === 'host' &&
        privateEndpoint(a.address || a.ip) &&
        privateEndpoint(b.address || b.ip)
      )
    }
  } catch {
    /* The other tab may have closed during negotiation. */
  }
  return false
}

const label = 'starvale-discover-v1'
function respond(link: DataConnection, token: string) {
  if (link.label !== label || link.serialization !== 'raw') return link.close()
  const timer = window.setTimeout(() => link.close(), 8000)
  link.on('close', () => clearTimeout(timer))
  link.on('error', () => link.close())
  link.once('data', async (data) => {
    if (data === label && (await localRoute(link)) && link.open) link.send(token)
    else link.close()
  })
}

export function search(signal: AbortSignal): Promise<string | null> {
  return new Promise((resolve) => {
    let peer: Peer | undefined
    let done = false
    const timer = window.setTimeout(cancel, 10500)
    function finish(result: string | null) {
      if (done) return
      done = true
      clearTimeout(timer)
      signal.removeEventListener('abort', cancel)
      peer?.destroy()
      resolve(result)
    }
    function cancel() {
      finish(null)
    }
    if (signal.aborted || !localSupport()) return cancel()
    signal.addEventListener('abort', cancel)
    directory()
      .then((id) => {
        if (done) return
        peer = localPeer('sv-find-' + makeCode() + makeCode())
        peer.on('error', cancel)
        peer.on('close', cancel)
        peer.on('open', () => {
          if (done) return
          const conn = peer!.connect(id, { serialization: 'raw', reliable: true, label })
          conn.on('error', cancel)
          conn.on('close', cancel)
          conn.on('open', async () => {
            if (!(await localRoute(conn)) || !conn.open) return cancel()
            conn.send(label)
          })
          conn.on('data', (token) => {
            if (typeof token === 'string' && validCode(token)) finish(token)
            else cancel()
          })
        })
      })
      .catch(cancel)
  })
}

// This peer is just a local rendezvous. Discovery attempts never occupy a seat
// or count as a guest. A private QR invitation works even if discovery fails.
export function advertise(token: string, report: (available: boolean) => void) {
  let peer: Peer | undefined
  let stopped = false
  let timer = 0
  function retry() {
    if (stopped) return
    clearTimeout(timer)
    report(false)
    timer = window.setTimeout(open, 12000)
  }
  function open() {
    if (stopped) return
    const previous = peer
    peer = undefined
    previous?.destroy()
    if (!localSupport()) return report(false)
    timer = window.setTimeout(retry, 9500)
    directory()
      .then((id) => {
        if (stopped) return
        const current = (peer = localPeer(id))
        current.on('open', () => {
          if (current !== peer || stopped) return
          clearTimeout(timer)
          report(true)
        })
        current.on('connection', (conn) => respond(conn, token))
        current.on('call', (call) => call.close())
        current.on('disconnected', () => {
          if (current === peer) retry()
        })
        current.on('error', () => {
          if (current === peer && !current.open) retry()
        })
      })
      .catch(retry)
  }
  open()
  return () => {
    stopped = true
    clearTimeout(timer)
    peer?.destroy()
  }
}
