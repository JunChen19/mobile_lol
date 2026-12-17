// Bundle as a standalone IIFE for one dedicated, single-threaded QuickJS runtime.
// Java binds nativeHost before evaluation, then calls gameHost on that same thread.
export {}

interface NativeHost {
  send(id: string, text: string): void
  close(id: string): void
  randomHex(bytes: number): string
  now(): number
  stats(online: number, rooms: number, playing: number): void
}

interface GameHost {
  connect(id: string): void
  message(id: string, text: string): void
  disconnect(id: string): void
  tick(): number
  shutdown(): void
}

const runtime = globalThis as unknown as { nativeHost: NativeHost; gameHost: GameHost }
const native = runtime.nativeHost

class Utf8Encoder {
  encode(text = '') {
    // At most three UTF-8 bytes per UTF-16 code unit, including lone surrogates.
    const bytes = new Uint8Array(text.length * 3)
    let pos = 0
    for (let i = 0; i < text.length; i++) {
      let cp = text.codePointAt(i)!
      if (cp >= 0xd800 && cp <= 0xdfff) cp = 0xfffd
      if (cp <= 0x7f) bytes[pos++] = cp
      else if (cp <= 0x7ff) {
        bytes[pos++] = 0xc0 | (cp >> 6)
        bytes[pos++] = 0x80 | (cp & 63)
      } else {
        if (cp > 0xffff) {
          i++
          bytes[pos++] = 0xf0 | (cp >> 18)
          bytes[pos++] = 0x80 | ((cp >> 12) & 63)
        } else bytes[pos++] = 0xe0 | (cp >> 12)
        bytes[pos++] = 0x80 | ((cp >> 6) & 63)
        bytes[pos++] = 0x80 | (cp & 63)
      }
    }
    return bytes.subarray(0, pos)
  }
}

function getRandomValues<T extends Uint8Array | Uint32Array>(array: T): T {
  const view = new Uint8Array(array.buffer, array.byteOffset, array.byteLength)
  const hex = native.randomHex(view.length)
  if (typeof hex !== 'string' || hex.length !== 2 * view.length || /[^a-f0-9]/i.test(hex))
    throw new Error('nativeHost.randomHex returned invalid bytes')
  for (let i = 0; i < view.length; i++) view[i] = parseInt(hex.slice(i * 2, i * 2 + 2), 16)
  return array
}

// Only the function-based timers used by host.ts are needed. Sample the Java
// monotonic clock once per bridge call, not on every internal timer operation.
let now = native.now()
let serial = 0
const timers = new Map<number, { run: () => void; due: number; period: number }>()
function schedule(run: () => void, delay: number, repeat: boolean) {
  const period = Math.max(1, delay)
  const id = ++serial
  timers.set(id, { run, due: now + period, period: repeat ? period : 0 })
  return id
}

function clear(id: number) {
  timers.delete(id)
}

Object.assign(globalThis, {
  TextEncoder: Utf8Encoder,
  performance: { now: () => now },
  crypto: { getRandomValues },
  setTimeout: (fn: () => void, ms = 0) => schedule(fn, ms, false),
  setInterval: (fn: () => void, ms = 0) => schedule(fn, ms, true),
  clearTimeout: clear,
  clearInterval: clear,
})

// Some embedded builds omit normalization. Preserve width folding for names
// on those builds while retaining the engine's full NFKC whenever available.
if (!String.prototype.normalize) {
  Object.defineProperty(String.prototype, 'normalize', {
    configurable: true,
    writable: true,
    value(this: string, form?: string) {
      const value = String(this)
      if (form !== 'NFKC') return value
      return value.replace(/[\u3000\uff01-\uff5e]/g, (c) =>
        c === '\u3000' ? ' ' : String.fromCharCode(c.charCodeAt(0) - 0xfee0)
      )
    },
  })
}

// esbuild inlines this literal dependency. A static ESM import would evaluate
// host.ts (and instantiate its TextEncoder) before installing the shims.
declare function require(path: './host.ts'): typeof import('./host.ts')
const { createHost } = require('./host.ts')
// Java drives the loop from the next simulation deadline. No nested JS interval.
const host = createHost({ manual: true })
const connections = new Map<string, ReturnType<typeof host.connect>>()
let stopped = false
let lastOnline = -1
let lastRooms = -1
let lastPlaying = -1

function report(force = false) {
  const { online, rooms, playing } = host.stats()
  if (!force && online === lastOnline && rooms === lastRooms && playing === lastPlaying) return
  lastOnline = online
  lastRooms = rooms
  lastPlaying = playing
  native.stats(online, rooms, playing)
}

runtime.gameHost = {
  connect(id) {
    if (stopped || connections.has(id)) return
    now = native.now()
    const connection = host.connect({
      send: (text) => native.send(id, text),
      // Java owns the socket write queue and enforces its bounds.
      bufferedAmount: () => 0,
      close() {
        connections.delete(id)
        native.close(id)
      },
    })
    connections.set(id, connection)
    report()
  },

  message(id, text) {
    const connection = connections.get(id)
    if (!connection) return
    now = native.now()
    connection.receive(text)
    report()
  },

  disconnect(id) {
    const connection = connections.get(id)
    if (!connection) return
    now = native.now()
    connections.delete(id)
    connection.disconnect()
    report()
  },

  tick() {
    if (stopped) return 0
    now = native.now()
    const wake = host.tick(now)
    for (const [id, timer] of timers) {
      if (now < timer.due) continue
      // Coalesce missed callbacks after a pause. The host already catches up
      // simulation time in bounded fixed steps.
      if (timer.period) timer.due += (1 + Math.floor((now - timer.due) / timer.period)) * timer.period
      else timers.delete(id)
      timer.run()
    }
    report()
    return wake
  },

  shutdown() {
    if (stopped) return
    stopped = true
    host.close()
    connections.clear()
    timers.clear()
    report(true)
  },
}
report()
