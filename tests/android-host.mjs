import assert from 'node:assert/strict'
import { randomBytes } from 'node:crypto'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'
import { createContext, runInContext } from 'node:vm'
import { buildSync } from 'esbuild'

// Exercise the actual APK bundle in an empty JS realm, not a Node import of
// the source. The only outside object available to the bundle is nativeHost.
const bundle = buildSync({
  entryPoints: [fileURLToPath(new URL('../src/android-host.ts', import.meta.url))],
  bundle: true,
  platform: 'neutral',
  target: 'es2019',
  format: 'iife',
  write: false,
}).outputFiles[0].text

function boot(t, noNormalize = false) {
  let clock = 0
  const received = new Map()
  const closed = []
  const stats = []
  const context = createContext({
    nativeHost: {
      now: () => clock,
      randomHex: (bytes) => randomBytes(bytes).toString('hex'),
      stats: (...counts) => stats.push(counts),
      close: (id) => closed.push(id),
      send(id, text) {
        const packet = JSON.parse(text)
        if (!received.has(id)) received.set(id, {})
        received.get(id)[packet.type] = packet
      },
    },
  })
  if (noNormalize) runInContext('delete String.prototype.normalize', context)
  runInContext(bundle, context, { filename: 'android-host.js' })
  const api = context.gameHost
  assert.deepEqual(Object.keys(api).sort(), ['connect', 'disconnect', 'message', 'shutdown', 'tick'])
  t.after(() => api.shutdown())
  const send = (id, type, fields) => {
    assert.equal(api.message(id, JSON.stringify({ type, ...fields })), undefined)
  }
  const login = (id, name, token) => {
    assert.equal(api.connect(id), undefined)
    send(id, 'hello', { name, token })
    return received.get(id)
  }
  const advance = (ms) => {
    clock += ms
    assert.equal(api.tick(), undefined)
  }
  const step = (count) => {
    for (let i = 0; i < count; i++) advance(16)
  }
  return { api, login, advance, step, send, stats, closed, context }
}

test('standalone boot, Unicode names, UTF-8 limits and handshake deadlines', (t) => {
  const { api, login, advance, stats, closed, context } = boot(t, true)
  assert.deepEqual(stats, [[0, 0, 0]])
  const bytes = runInContext("new TextEncoder().encode('Aé汉🦉\\ud800')", context)
  assert.deepEqual(Array.from(bytes), Array.from(new TextEncoder().encode('Aé汉🦉\ud800')))
  const a = login('one', '＜Ａ＞　青\u0000云')
  assert.equal(a.hello.name, 'A 青云')
  assert.match(a.hello.token, /^[a-zA-Z0-9_-]{32}$/)
  api.connect('one')
  api.connect('silent')
  advance(6999)
  assert.deepEqual(closed, [])
  advance(1)
  assert.deepEqual(closed, ['silent'])
  api.message('one', '字'.repeat(1400))
  assert.deepEqual(closed, ['silent', 'one'])
  assert.deepEqual(stats.at(-1), [0, 0, 0])
})

test('16 ms ticks drive a shared 3v3 match, reconnect and clean shutdown', (t) => {
  const { api, login, send, step, stats, closed } = boot(t)
  const blue = login('a', '青')
  const red = login('b', '朱')
  send('a', 'create', { name: '练习房' })
  send('b', 'join', { id: blue.room.room.id })
  send('a', 'fill')
  send('a', 'start')
  assert.deepEqual(stats.at(-1), [2, 1, 1])
  step(10)
  assert.equal(blue.frame.countdown, 3)
  assert.equal(blue.frame.time, 0)
  assert.equal(blue.frame.units.filter((u) => u[0] <= 6).length, 6)
  step(190)
  assert.ok(red.frame.time > 0)
  send('a', 'buy', { index: 0 })
  send('b', 'use', { key: 'e' })
  step(8)
  assert.deepEqual(blue.frame, red.frame)
  assert.deepEqual(red.frame.units.find((u) => u[0] === 1)[25], [0])
  assert.ok(blue.frame.units.find((u) => u[0] === 4)[14] > 0)
  assert.equal(api.disconnect('a'), undefined)
  assert.deepEqual(stats.at(-1), [1, 1, 1])
  assert.equal(red.room.room.seats.find((s) => s.slot === 0).online, false)
  step(80)
  const back = login('c', '青', blue.hello.token)
  assert.equal(back.hello.id, blue.hello.id)
  assert.equal(back.room.room.matchId, red.room.room.matchId)
  const count = stats.length
  step(1300)
  assert.equal(stats.length, count)
  assert.equal(back.frame.time > 20, true)
  assert.deepEqual(back.frame, red.frame)
  assert.equal(api.shutdown(), undefined)
  api.shutdown()
  api.connect('d')
  step(5)
  assert.deepEqual(stats.at(-1), [0, 0, 0])
  assert.deepEqual(closed.sort(), ['b', 'c'])
})

test('a suspended host expires offline seats without replaying missed frames', (t) => {
  const { api, login, send, advance, stats } = boot(t)
  const a = login('first', '蓝')
  const b = login('second', '红')
  send('first', 'create')
  send('second', 'join', { id: a.room.room.id })
  send('first', 'start')
  api.disconnect('second')
  advance(30000)
  assert.ok(a.frame.time > 0 && a.frame.time <= 0.2)
  assert.equal(a.room.room.players, 1)
  assert.equal(a.room.room.bots, 1)
  const guest = login('third', '红', b.hello.token)
  assert.notEqual(guest.hello.id, b.hello.id)
  send('first', 'leave')
  assert.deepEqual(stats.at(-1), [2, 0, 0])
})
