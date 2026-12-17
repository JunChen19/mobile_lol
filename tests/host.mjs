import assert from 'node:assert/strict'
import { test } from 'node:test'
import { createHost } from '../src/host.ts'

// A browser transport delivers text directly. Advance the host clock without
// a network server or real waits for the countdown and reconnection window.
function setup(t) {
  t.mock.timers.enable({ apis: ['setInterval', 'setTimeout'] })
  let now = 0
  t.mock.method(performance, 'now', () => now)
  const host = createHost()
  t.after(() => host.close())

  function advance(ms) {
    now += ms
    t.mock.timers.tick(ms)
  }

  function connect(name, token) {
    const client = {
      received: {},
      counts: {},
      queued: 0,
      closes: 0,
      broken: false,
    }
    const peer = host.connect({
      send(text) {
        if (client.broken) throw new Error('transport unavailable')
        const packet = JSON.parse(text)
        client.received[packet.type] = packet
        client.counts[packet.type] = (client.counts[packet.type] ?? 0) + 1
      },
      bufferedAmount: () => client.queued,
      close() {
        client.closes++
      },
    })
    client.send = (type, fields) => peer.receive(JSON.stringify({ type, ...fields }))
    client.raw = peer.receive
    client.disconnect = peer.disconnect
    if (name) client.send('hello', { name, token })
    return client
  }
  return { host, advance, connect }
}

const room = (client) => client.received.room.room
const hero = (client, id) => client.received.frame.units.find((row) => row[0] === id)
const noClients = { online: 0, rooms: 0, playing: 0, players: 0 }

test('handshake, UTF-8 limits, invalid commands and transport cleanup', (t) => {
  const { host, advance, connect } = setup(t)
  const silent = connect()
  silent.raw('{')
  silent.raw('null')
  silent.send('create')
  advance(7001)
  assert.equal(silent.closes, 1)
  silent.send('hello', { name: '迟到' })
  assert.deepEqual(host.stats(), noClients)
  const huge = connect()
  huge.raw('字'.repeat(1400))
  assert.equal(huge.closes, 1)
  const blue = connect('  <青>　 云  ')
  const hello = blue.received.hello
  assert.equal(hello.name, '青 云')
  assert.match(hello.id, /^[A-Za-z0-9_-]{12}$/)
  assert.match(hello.token, /^[A-Za-z0-9_-]{32}$/)
  blue.send('create')
  assert.match(room(blue).id, /^[1-9][0-9]{5}$/)
  blue.send('addBot', { slot: -1 })
  blue.send('hero', { kind: 'tower' })
  blue.send('start')
  assert.equal(blue.counts.error, 3)
  assert.deepEqual(host.stats(), { online: 1, rooms: 1, playing: 0, players: 1 })
  host.close()
  host.close()
  assert.equal(blue.closes, 1)
  assert.equal(connect('新玩家').closes, 1)
  assert.deepEqual(host.stats(), noClients)
})

test('one busy link cannot exhaust the command budget of another link', (t) => {
  const { connect, advance } = setup(t)
  const a = connect('甲')
  const b = connect('乙')
  const before = a.counts.list
  for (let i = 0; i < 250; i++) a.send('list')
  assert.equal(a.counts.list - before, 99) // hello consumed the first message
  b.send('create')
  assert.ok(room(b).id)
  advance(100)
  a.send('join', { id: room(b).id })
  assert.equal(room(a).players, 2)
})

test('a disconnect during a room broadcast does not overwrite the updated seat with stale data', (t) => {
  const { connect, host } = setup(t)
  const a = connect('甲')
  const b = connect('乙')
  a.send('create')
  b.send('join', { id: room(a).id })
  a.broken = true
  b.send('hero', { kind: 'bow' })
  assert.equal(room(b).seats.find((s) => s.slot === 0).online, false)
  assert.equal(room(b).seats.find((s) => s.slot === 3).kind, 'bow')
  assert.deepEqual(host.stats(), { online: 1, rooms: 1, playing: 0, players: 2 })
})

test('fixed steps, normalized input and stale command expiry for in-memory clients', (t) => {
  const { host, advance, connect } = setup(t)
  const blue = connect('蓝')
  const red = connect('红')
  const observer = connect('大厅')
  blue.send('create')
  red.send('join', { id: room(blue).id })
  blue.send('fill')
  blue.send('start')
  assert.deepEqual(host.stats(), { online: 3, rooms: 1, playing: 1, players: 2 })
  assert.equal(observer.received.list.rooms[0].bots, 4)
  advance(90)
  assert.equal(blue.received.frame.countdown, 3)
  red.send('use', { key: 'q' })
  assert.equal(red.counts.error, 1)
  advance(2910)
  blue.send('input', { input: { move: { s: -320, t: 0 } } })
  red.send('input', { input: { move: { s: 'bad', t: 0 } } })
  red.send('use', { key: 'q', dir: { s: null, t: 0 } })
  blue.send('buy', { index: 0 })
  red.send('use', { key: 'e' })
  advance(110)
  assert.deepEqual(blue.received.frame, red.received.frame)
  assert.ok(blue.received.frame.time > 0)
  assert.ok(hero(blue, 1)[3] < -6 && hero(blue, 1)[3] >= -6.61)
  assert.deepEqual(hero(blue, 1)[25], [0])
  assert.equal(hero(blue, 4)[3], 6)
  assert.equal(hero(blue, 4)[26], 0)
  assert.ok(hero(blue, 4)[14] > 0)
  const s = hero(blue, 1)[3]
  advance(700)
  assert.equal(hero(blue, 1)[3], s)
  assert.ok(!observer.received.frame)
})

test('soft backpressure skips stale frames, hard backpressure disconnects only that peer', (t) => {
  const { host, advance, connect } = setup(t)
  const a = connect('甲')
  const b = connect('乙')
  a.send('create')
  b.send('join', { id: room(a).id })
  a.send('start')
  b.queued = 128 * 1024
  advance(100)
  assert.ok(a.received.frame)
  assert.equal(b.received.frame, undefined)
  b.queued = 0
  advance(100)
  assert.deepEqual(a.received.frame, b.received.frame)
  b.queued = 1024 * 1024 + 1
  advance(100)
  assert.equal(b.closes, 1)
  assert.equal(room(a).seats.find((s) => s.slot === 3).online, false)
  assert.deepEqual(host.stats(), { online: 1, rooms: 1, playing: 1, players: 2 })
  b.disconnect()
  b.send('leave')
  assert.equal(room(a).players, 2)
  advance(20001)
  assert.equal(room(a).players, 1)
  assert.ok(room(a).seats.find((s) => s.slot === 3).bot)
  a.send('leave')
  assert.deepEqual(host.stats(), { online: 1, rooms: 0, playing: 0, players: 0 })
})

test('reconnect preserves a live seat and its gear while a duplicate tab gets a new identity', (t) => {
  const { host, advance, connect } = setup(t)
  const a = connect('甲')
  const b = connect('乙')
  const { id, token } = b.received.hello
  a.send('create')
  b.send('join', { id: room(a).id })
  a.send('start')
  b.send('buy', { index: 0 })
  const duplicate = connect('副本', token)
  assert.notEqual(duplicate.received.hello.id, id)
  duplicate.disconnect()
  b.disconnect()
  advance(3100)
  const back = connect('乙', token)
  assert.equal(back.received.hello.id, id)
  assert.equal(room(back).matchId, room(a).matchId)
  assert.equal(room(back).seats.find((s) => s.id === id).online, true)
  advance(90)
  assert.deepEqual(hero(back, 4)[25], [0])
  advance(20001)
  assert.deepEqual(host.stats(), { online: 2, rooms: 1, playing: 1, players: 2 })
  a.broken = true
  advance(100)
  assert.equal(a.closes, 1)
  assert.ok(back.received.frame)
  assert.equal(host.stats().online, 1)
})

test('a completed match returns its humans to the room for a rematch', (t) => {
  const { host, advance, connect } = setup(t)
  const a = connect('甲')
  const b = connect('乙')
  a.send('create')
  b.send('join', { id: room(a).id })
  a.send('start')
  const first = room(a).matchId
  b.send('leave')
  advance(3000)
  for (let i = 0; i < 5000 && host.stats().playing; i++) advance(180)
  assert.equal(a.received.frame.winner, 1)
  assert.equal(room(a).phase, 'waiting')
  assert.equal(room(a).bots, 0)
  assert.equal(room(a).seats.length, 1)
  a.send('addBot', { slot: 4 })
  a.send('start')
  assert.ok(room(a).matchId > first)
  assert.equal(host.stats().playing, 1)
})

test('acks are per slot and reflect simulation steps, not receipt, cancellation or stale packets', (t) => {
  const { connect, advance } = setup(t)
  const blue = connect('青')
  const red = connect('朱')
  blue.send('create')
  red.send('join', { id: room(blue).id })
  blue.send('start')
  const input = (peer, seq, s) => peer.send('input', { seq, input: { move: { s, t: 0 }, attack: false } })
  advance(2800)
  input(blue, 5, 1)
  input(blue, 6, -1)
  input(blue, 4, 1)
  input(red, 19, 1)
  advance(120)
  assert.deepEqual(red.received.frame.ack, [0, 0, 0, 0, 0, 0])
  advance(96)
  assert.deepEqual(blue.received.frame.ack, [6, 0, 0, 19, 0, 0])
  assert.deepEqual(blue.received.frame, red.received.frame)
  assert.ok(hero(blue, 1)[3] < -6)
  assert.ok(hero(red, 4)[3] > 6)

  const before = hero(blue, 1)[3]
  for (const seq of [6, 5, -1, 0, 7.5, '8', Number.MAX_SAFE_INTEGER + 1]) input(blue, seq, 1)
  advance(24)
  assert.ok(hero(blue, 1)[3] < before)
  assert.equal(blue.received.frame.ack[0], 6)
  input(blue, 7, 1)
  blue.send('recall')
  advance(32)
  assert.equal(blue.received.frame.ack[0], 6)
  assert.ok(hero(blue, 1)[24] > 0)

  red.disconnect()
  advance(32)
  assert.equal(blue.received.frame.ack[3], 0)
  const back = connect('朱', red.received.hello.token)
  input(back, 1, 1)
  advance(32)
  assert.equal(back.received.frame.ack[3], 1)
})

test('authoritative speed includes slows, and ability events survive soft backpressure', (t) => {
  const { connect, advance } = setup(t)
  const blue = connect('青')
  const red = connect('朱')
  blue.send('create')
  red.send('join', { id: room(blue).id })
  red.send('hero', { kind: 'mage' })
  blue.send('start')
  advance(3024)
  assert.equal(hero(blue, 1)[30], 5.5)
  assert.equal(hero(blue, 4)[30], 5)
  blue.queued = 128 * 1024
  red.send('use', { key: 'r', dir: { s: -1, t: 0 } })
  advance(24)
  assert.ok(blue.received.frame.events.some((event) => event.kind === 'storm'))
  blue.queued = 0
  advance(90)
  advance(90)
  assert.equal(hero(blue, 1)[30], 3.575)
})
