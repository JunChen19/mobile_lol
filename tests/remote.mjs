import assert from 'node:assert/strict'
import { test } from 'node:test'
import { runInNewContext } from 'node:vm'
import { fileURLToPath } from 'node:url'
import { buildSync } from 'esbuild'

const bundle = buildSync({
  entryPoints: [fileURLToPath(new URL('../src/remote.ts', import.meta.url))],
  bundle: true,
  format: 'iife',
  globalName: 'client',
  write: false,
}).outputFiles[0].text
const move = (s, t = 0, attack = false) => ({ move: { s, t }, attack })
const idle = move(0)
const hero = (id, s, hp = 750) => [
  id,
  'blade',
  id === 1 ? 0 : 1,
  s,
  0,
  1,
  0,
  hp,
  1000,
  0,
  0,
  0,
  300,
  300,
  0,
  1,
  0,
  200,
  300,
  0,
  0,
  0,
  0,
  0,
  0,
  [],
  0,
  0,
  0,
  0,
  6,
]
function client() {
  let now = 0
  const { RemoteMatch } = runInNewContext(bundle + '\nclient', { performance: { now: () => now } })
  const sent = []
  const match = new RemoteMatch((packet) => sent.push(packet), 0)
  const room = {
    seats: [
      { slot: 0, online: true, name: '蓝' },
      { slot: 3, bot: true },
    ],
  }
  function apply(s, ack = 0, overrides = {}) {
    match.apply(
      {
        matchId: 1,
        time: now / 1000,
        countdown: 0,
        units: [hero(1, s), hero(4, 8)],
        ack: [ack],
        events: [],
        winner: null,
        score: [0, 0],
        ...overrides,
      },
      room
    )
  }
  const advance = (ms) => {
    now += ms
  }
  return { match, sent, advance, apply }
}

test('stick edges send before the next render, while analog drift is sampled', () => {
  const { match, sent, advance, apply } = client()
  apply(0)
  match.push(idle)
  advance(1)
  match.push(move(1))
  advance(2)
  match.push(move(0.99, 0.01))
  assert.equal(sent.length, 2)
  match.push(move(-1))
  match.push(idle)
  match.push(idle)
  match.push(move(0, 0, true))
  match.stop()
  assert.deepEqual(
    sent.map((p) => p.seq),
    [1, 2, 3, 4, 5, 6]
  )
  assert.deepEqual(
    sent.map((p) => p.input.move.s),
    [0, 1, -1, 0, 0, 0]
  )
  assert.equal(sent.at(-1).input.attack, false)
  advance(190)
  match.push(idle)
  assert.equal(sent.length, 7)
})

for (const hz of [60, 90, 120]) {
  test('local movement predicts on first frame and converges after release at ' + hz + ' Hz', () => {
    const { match, sent, advance, apply } = client()
    apply(0)
    const p = match.player
    const dt = 1 / hz
    for (let i = 1; i <= hz; i++) {
      advance(1000 * dt)
      if (i > 1 && i % 2 === 0) apply((i - 1) * dt * 6, sent.at(-1).seq)
      const before = p.s
      match.step(dt, move(1))
      assert.equal(match.player, p)
      assert.ok(Math.abs(p.s - before - 6 * dt) < 0.001)
      assert.equal(p.hp, 750)
    }
    assert.ok(Math.abs(p.s - 6) < 0.001)
    match.step(dt, move(-1))
    assert.ok(p.s < 6)
    match.stop()
    apply(5.83, sent.at(-1).seq)
    for (let i = 0; i < hz / 3; i++) {
      advance(dt * 1000)
      match.step(dt, idle)
    }
    assert.ok(Math.abs(p.s - 5.83) < 0.001)
  })
}

test('pending commands reconcile once and stalls cannot produce runaway movement', () => {
  const { match, advance, apply } = client()
  apply(0)
  match.push(move(1))
  advance(30)
  apply(0, 0)
  match.step(0.01, move(1))
  assert.ok(match.player.s > 0.06)
  advance(16)
  apply(0.12, 1)
  for (let i = 0; i < 80; i++) {
    advance(10)
    match.step(0.01, move(1))
  }
  assert.ok(match.player.s < 0.8)
  apply(22, 1)
  assert.equal(match.player.s, 22)
  assert.equal(match.player.moving, false)
})

test('countdown, dash, death and victory override predicted movement and preserve effects', () => {
  const { match, advance, apply } = client()
  apply(0, 0, { countdown: 1 })
  match.step(1 / 60, move(1))
  assert.equal(match.player.s, 0)
  advance(16)
  apply(0, 1, { events: [{ kind: 'dash', src: 1, dst: 4, duration: 0.16 }] })
  match.step(1 / 60, move(1))
  assert.equal(match.player.s, 0)
  assert.equal(match.events[0].dst, match.units[1])
  advance(17)
  apply(0, 1, { units: [hero(1, 1, 0)] })
  match.step(1 / 60, move(1))
  assert.equal(match.player.hp, 0)
  assert.equal(match.player.s, 1)
  assert.equal(match.units.length, 1)
  advance(17)
  apply(2, 1, { winner: 1 })
  match.step(1 / 60, move(1))
  assert.equal(match.player.s, 2)
})

test('legacy hosts and attack-only auto-chase use authoritative positions', () => {
  const { match, advance, apply } = client()
  apply(0, 0, { ack: undefined })
  match.step(1 / 60, move(1))
  assert.equal(match.player.s, 0)
  advance(17)
  apply(0.1, 1)
  match.step(1 / 60, move(0, 0, true))
  assert.ok(match.player.s > 0 && match.player.s < 0.1)
})

test('in-match stats count rendered frames and include host processing time', () => {
  const { match, advance, apply } = client()
  apply(0)
  match.push(move(1))
  advance(21)
  apply(0.1, 1)
  assert.equal(match.diagnostics.response, 21)
  for (let i = 0; i < 100; i++) {
    match.step(0.01, move(1))
    advance(10)
  }
  assert.equal(match.diagnostics.fps, 99)
  assert.equal(match.diagnostics.response, 0)
})
