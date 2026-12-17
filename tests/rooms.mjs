import assert from 'node:assert/strict'
import { on, once } from 'node:events'
import { createServer } from 'node:http'
import { test } from 'node:test'
import WebSocket from 'ws'
import { createLobby } from '../server/rooms.mjs'

// Each test owns a real HTTP upgrade endpoint and independent in-memory lobby.
async function setup(t) {
  const server = createServer()
  const lobby = createLobby()
  const sockets = new Set()
  lobby.attach(server)
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  t.after(async () => {
    for (const socket of sockets) socket.terminate()
    await lobby.close()
    if (server.listening) await new Promise((resolve) => server.close(resolve))
  })

  return async (name, token) => {
    const socket = new WebSocket(`ws://127.0.0.1:${server.address().port}/ws`)
    sockets.add(socket)
    // Queue from the outset so a broadcast can arrive before another peer finishes its assertions.
    const incoming = on(socket, 'message', { close: ['close'], signal: t.signal })
    await once(socket, 'open')
    const send = (type, fields) => socket.send(JSON.stringify({ type, ...fields }))
    async function read(type, accept = () => true) {
      for (;;) {
        const { value, done } = await incoming.next()
        assert.ok(!done, `${name} disconnected while awaiting ${type}`)
        const message = JSON.parse(value[0].toString())
        if (message.type === 'error' && type !== 'error') assert.fail(`${name}: ${message.message}`)
        if (message.type === type && accept(message)) return message
      }
    }
    send('hello', { name, token })
    const hello = await read('hello')
    assert.ok(hello.id && hello.token)
    return {
      ...hello,
      send,
      read,
      disconnect: () => socket.terminate(),
      async room(accept = () => true) {
        return (await read('room', (m) => m.room && accept(m.room))).room
      },
      async change(type, fields) {
        send(type, fields)
        return this.room()
      },
      async denied(type, fields) {
        send(type, fields)
        assert.ok((await read('error')).message, `missing explanation for rejected ${type}`)
      },
      async leave() {
        send('leave')
        await read('room', (m) => m.room === null)
      },
    }
  }
}

const seat = (room, slot) => room.seats.find((s) => s.slot === slot)
const limits = { timeout: 12_000 }

test('waiting room: seat changes, hero selection, host privileges and bot management', limits, async (t) => {
  const connect = await setup(t)
  const host = await connect('蓝队')
  const guest = await connect('红队')
  const room = await host.change('create', { name: '练习赛' })
  assert.equal(room.phase, 'waiting')
  assert.equal(room.host, host.id)
  assert.equal(room.bots, 0)
  assert.equal(seat(room, 0).id, host.id)
  await host.denied('start')

  const joined = await guest.change('join', { id: room.id })
  assert.equal(seat(joined, 3).id, guest.id)
  assert.deepEqual(await host.room(), joined)
  await guest.denied('start')
  await guest.denied('addBot', { slot: 2 })
  await guest.denied('seat', { slot: 0 })
  const together = await guest.change('seat', { slot: 1 })
  assert.equal(seat(together, 1).id, guest.id)
  assert.equal(together.red, 0)
  assert.deepEqual(await host.room(), together)
  await host.denied('start')
  await host.denied('hero', { slot: 1, kind: 'blade' })

  const kind = seat(together, 1).kind === 'bow' ? 'mage' : 'bow'
  const changed = await guest.change('hero', { kind })
  assert.equal(seat(changed, 1).kind, kind)
  assert.deepEqual(await host.room(), changed)
  const red = await host.change('addBot', { slot: 4 })
  assert.ok(seat(red, 4).bot)
  assert.equal(red.bots, 1)
  const hero = seat(red, 4).kind === 'blade' ? 'mage' : 'blade'
  const edited = await host.change('hero', { slot: 4, kind: hero })
  assert.equal(seat(edited, 4).kind, hero)
  await guest.denied('removeBot', { slot: 4 })
  const removed = await host.change('removeBot', { slot: 4 })
  assert.equal(seat(removed, 4), undefined)
  const full = await host.change('fill')
  assert.deepEqual([full.blue, full.red, full.players, full.bots], [3, 3, 2, 4])
  assert.deepEqual(full.seats.map((s) => s.slot).sort(), [0, 1, 2, 3, 4, 5])
  await host.leave()
  const promoted = await guest.room((r) => r.host === guest.id)
  assert.equal(promoted.players, 1)
  assert.equal((await guest.change('removeBot', { slot: 4 })).bots, 3)
})

test(
  'room list: six human players, team capacity, isolated games and removal of empty rooms',
  limits,
  async (t) => {
    const connect = await setup(t)
    const first = await connect('一号')
    const second = await connect('二号')
    const observer = await connect('旁观')
    const a = await first.change('create', { name: '甲组' })
    const b = await second.change('create', { name: '乙组' })
    assert.notEqual(a.id, b.id)
    for (let i = 1; i < 6; i++) {
      const user = await connect('选手' + i)
      const current = await user.change('join', { id: a.id })
      assert.equal(current.players, i + 1)
      assert.ok(current.blue <= 3 && current.red <= 3)
      assert.equal(new Set(current.seats.map((s) => s.id)).size, i + 1)
      assert.deepEqual(await first.room(), current)
    }
    const both = await observer.read('list', (m) => m.rooms.some((r) => r.id === a.id && r.players === 6))
    assert.equal(both.rooms.length, 2)
    assert.equal(both.rooms.find((r) => r.id === b.id).players, 1)
    await observer.denied('join', { id: a.id })
    const independent = await second.change('addBot', { slot: 3 })
    assert.equal(independent.id, b.id)
    assert.deepEqual([independent.players, independent.bots], [1, 1])
    const gameA = await first.change('start')
    const gameB = await second.change('start')
    assert.notEqual(gameA.matchId, gameB.matchId)
    for (const [peer, room, ids] of [
      [first, gameA, [1, 2, 3, 4, 5, 6]],
      [second, gameB, [1, 4]],
    ]) {
      const frame = await peer.read('frame')
      assert.equal(frame.matchId, room.matchId)
      assert.deepEqual(
        frame.units
          .map((u) => u[0])
          .filter((id) => id <= 6)
          .sort(),
        ids
      )
    }
    await second.leave()
    await observer.read('list', (m) => m.rooms.length === 1 && m.rooms[0].id === a.id)
    await observer.denied('join', { id: b.id })
  }
)

// Unpack only the WireUnit fields exercised by the clients. Unit id is seat number + 1.
function hero(frame, slot) {
  const u = frame.units.find(([id]) => id === slot + 1)
  assert.ok(u, `missing hero in slot ${slot}`)
  return {
    team: u[2],
    s: u[3],
    mana: u[12],
    maxMana: u[13],
    shield: u[14],
    gold: u[18],
    items: u[25],
    q: u[26],
    e: u[28],
  }
}

test(
  'live game: shared frames, independent inputs, reconnect, bot takeover and final departure',
  limits,
  async (t) => {
    const connect = await setup(t)
    const blue = await connect('青')
    const red = await connect('朱')
    const observer = await connect('白')
    const { id } = await blue.change('create')
    const joined = await red.change('join', { id })
    await blue.room()
    if (seat(joined, 3).kind !== 'mage') {
      await red.change('hero', { kind: 'mage' })
      await blue.room()
    }
    const playing = await blue.change('start')
    assert.equal(playing.phase, 'playing')
    assert.deepEqual(await red.room(), playing)
    await observer.read('list', (m) => m.rooms.some((r) => r.id === id && r.phase === 'playing'))
    await observer.denied('join', { id })
    const countdown = await blue.read('frame', (f) => f.countdown > 0)
    assert.equal(countdown.matchId, playing.matchId)
    assert.equal(countdown.time, 0)
    await blue.denied('use', { key: 'q' })
    await red.denied('seat', { slot: 5 })
    const first = await blue.read('frame', (f) => !f.countdown && f.time > 0)
    assert.equal(hero(first, 0).team, 0)
    assert.equal(hero(first, 3).team, 1)
    assert.equal(hero(first, 0).q, 0)
    blue.send('input', { input: { move: { s: -1, t: 0 }, attack: false } })
    red.send('input', { input: { move: { s: 1, t: 0 }, attack: false } })
    blue.send('buy', { index: 0 })
    blue.send('use', { key: 'q' })
    red.send('use', { key: 'e' })
    const updated = await blue.read('frame', (f) => {
      const a = hero(f, 0),
        b = hero(f, 3)
      return a.s < hero(first, 0).s && b.s > hero(first, 3).s && a.q > 0 && b.e > 0 && a.items.length
    })
    const sameTick = await red.read('frame', (f) => f.time === updated.time)
    assert.deepEqual(sameTick, updated)
    const a = hero(updated, 0),
      b = hero(updated, 3)
    assert.deepEqual(a.items, [0])
    assert.deepEqual(b.items, [])
    assert.ok(a.gold < b.gold && a.mana < a.maxMana && b.mana < b.maxMana && b.shield > 0)
    await blue.denied('buy', { index: 0 })

    red.disconnect()
    const offline = await blue.room((r) => seat(r, 3)?.online === false)
    assert.equal(seat(offline, 3).id, red.id)
    const back = await connect(red.name, red.token)
    assert.equal(back.id, red.id)
    const restored = await back.room()
    assert.equal(restored.matchId, playing.matchId)
    assert.ok(seat(restored, 3).online)
    back.send('buy', { index: 0 })
    const resumed = await back.read('frame', (f) => f.time > updated.time && hero(f, 3).items.length > 0)
    assert.deepEqual(hero(resumed, 3).items, [0])
    assert.deepEqual(hero(resumed, 0).items, [0])
    await blue.leave()
    const takeover = await back.room((r) => seat(r, 0)?.bot)
    assert.deepEqual([takeover.players, takeover.bots], [1, 1])
    assert.equal(takeover.host, back.id)
    await back.read('frame', (f) => hero(f, 0).s > hero(resumed, 0).s + 0.1)
    await back.leave()
    await observer.read('list', (m) => m.rooms.length === 0)
    await observer.denied('join', { id })
  }
)
