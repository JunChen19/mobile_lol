import assert from 'node:assert/strict'
import { test } from 'node:test'
import { createTeamMatch, skillsFor } from '../src/sim.ts'

const kinds = ['blade', 'bow', 'mage']
const seat = (slot, kind = 'blade', bot = false) => ({ slot, kind, bot, name: '玩家' + slot })
const move = (s, t = 0) => ({ move: { s, t }, attack: false })
const attack = { move: { s: 0, t: 0 }, attack: true }
const empty = new Map()

test('sparse and repeated picks preserve seat IDs and do not fill empty slots', () => {
  const match = createTeamMatch([seat(5, 'bow'), seat(2, 'bow'), seat(1, 'bow', true)])
  assert.equal(match.online, true)
  assert.equal(match.units.filter((u) => u.hero).length, 3)
  for (const slot of [1, 2, 5]) {
    const u = match.unitFor(slot)
    assert.equal(u.id, slot + 1)
    assert.equal(u.team, slot < 3 ? 0 : 1)
    assert.equal(u.nickname, '玩家' + slot)
    assert.equal(u.kind, 'bow')
    assert.ok(match.units.includes(u))
  }
  assert.equal(match.unitFor(0), undefined)
  assert.equal(match.buyFor(0, 0), false)
  assert.equal(match.useFor(4, 'r'), false)
  match.recallFor(0)
  match.setBot(4, false)
  assert.equal(match.player, match.unitFor(2))
  assert.throws(() => createTeamMatch([seat(0)]))
  assert.throws(() => createTeamMatch([seat(0), seat(3), seat(3)]))
  assert.throws(() => createTeamMatch([seat(0), seat(7)]))
  assert.throws(() => createTeamMatch([seat(0, 'tower'), seat(3)]))
})

test('all six humans share one clock with independent input, purchases, mana and cooldowns', () => {
  const roster = Array.from({ length: 6 }, (_, i) => seat(i, kinds[i % 3]))
  const m = createTeamMatch(roster)
  for (const slot of [0, 1, 2]) {
    const blue = m.unitFor(slot)
    const red = m.unitFor(slot + 3)
    for (const k of ['maxHp', 'maxMana', 'power', 'speed', 'period', 'reach', 'gold']) {
      assert.equal(blue[k], red[k])
    }
    assert.equal(blue.s, -red.s)
    assert.equal(blue.t, -red.t)
  }
  m.stepTeam(
    0.25,
    new Map([
      [0, move(-1)],
      [3, move(1)],
    ])
  )
  assert.ok(m.unitFor(0).s < -6)
  assert.equal(m.unitFor(0).s, -m.unitFor(3).s)
  m.stepTeam(0.1, empty)
  for (const { slot, kind } of roster) {
    const u = m.unitFor(slot)
    assert.equal(u.moving, false)
    assert.equal(m.useFor(slot, 'r', { s: NaN, t: 0 }), false)
    const dir = slot < 3 ? 0.5 : -0.5
    assert.ok(m.useFor(slot, 'r', { s: dir, t: 0 }))
    assert.equal(m.useFor(slot, 'r'), false)
    const event = m.events.find((e) => e.src === u && e.kind === 'storm')
    const { r } = skillsFor(kind)
    assert.equal(event.to.s, u.s + r.range * dir)
    assert.equal(u.cd.r, r.cd)
    assert.equal(u.mana, u.maxMana - r.mana)
  }
  assert.ok(m.buyFor(5, 0))
  assert.equal(m.buyFor(5, 0), false)
  assert.deepEqual(m.unitFor(5).items, [0])
  assert.equal(m.unitFor(5).gold, 0)
  assert.equal(m.unitFor(2).gold, 300)
})

test('simultaneous lethal swings award both kills, gold and respawns', () => {
  const m = createTeamMatch([seat(0), seat(3)])
  const blue = m.unitFor(0)
  const red = m.unitFor(3)
  Object.assign(blue, { s: -1, t: 7, hp: 50 })
  Object.assign(red, { s: 1, t: 7, hp: 50 })
  m.stepTeam(
    0.25,
    new Map([
      [0, attack],
      [3, attack],
    ])
  )
  assert.deepEqual(m.score, [1, 1])
  for (const u of [blue, red]) {
    assert.equal(u.hp, 0)
    assert.equal(u.kills, 1)
    assert.equal(u.deaths, 1)
    assert.ok(m.events.some((e) => e.kind === 'gold' && e.src === u && e.amount === 175))
    assert.ok(u.respawn > 0)
  }
  assert.equal(m.useFor(3, 'q'), false)
  m.stepTeam(8, empty)
  assert.equal(blue.hp, blue.maxHp)
  assert.equal(red.hp, red.maxHp)
  assert.ok(blue.s < -42 && red.s > 42)
})

test('focus fire credits one kill, an assist, and separate rewards', () => {
  const m = createTeamMatch([seat(0), seat(3), seat(4)])
  const victim = m.unitFor(0)
  Object.assign(victim, { s: -1, t: 7, hp: 150 })
  Object.assign(m.unitFor(3), { s: 1, t: 6 })
  Object.assign(m.unitFor(4), { s: 1, t: 8 })
  const focus = { ...attack, target: victim.id }
  m.stepTeam(
    0.25,
    new Map([
      [3, focus],
      [4, focus],
    ])
  )
  assert.deepEqual(m.score, [0, 1])
  const red = [m.unitFor(3), m.unitFor(4)]
  assert.equal(red[0].kills + red[1].kills, 1)
  assert.equal(red[0].assists + red[1].assists, 1)
  assert.deepEqual(red.map((u) => u.gold).sort(), [385, 475])
})

test('disconnect transfers control, preserving identity and an out-of-order build', () => {
  const m = createTeamMatch([seat(0), seat(3, 'mage')])
  const red = m.unitFor(3)
  red.gold = 1300
  assert.ok(m.buyFor(3, 2))
  m.setBot(3, true)
  assert.equal(m.buyFor(3, 0), false)
  assert.equal(m.useFor(3, 'r'), false)
  m.recallFor(3)
  assert.equal(red.recall, 0)
  m.stepTeam(2, new Map([[3, move(1)]]))
  assert.ok(red.s < 6)
  assert.ok(m.events.some((e) => e.src === red && (e.kind === 'storm' || e.kind === 'wave')))
  assert.deepEqual(red.items, [2, 0])
  m.setBot(3, false)
  assert.equal(m.unitFor(3), red)
  const previous = red.s
  m.stepTeam(0.1, new Map([[3, move(1)]]))
  assert.ok(red.s > previous)
  Object.assign(red, { s: 32, t: 5 })
  m.recallFor(3)
  m.stepTeam(0.3, empty)
  assert.ok(red.recall > 0)
  m.stepTeam(0.05, new Map([[3, move(0, 1)]]))
  assert.equal(red.recall, 0)
  m.recallFor(3)
  m.stepTeam(3.1, empty)
  assert.ok(red.s > 42)
  assert.deepEqual(red.items, [2, 0])
  assert.equal(red.mana, red.maxMana)
})

// In mirrored rosters either human should be able to carry against an idle peer.
// The remaining seats on both sides use actual bot movement, spells and purchases.
for (const size of [1, 2, 3]) {
  test(size + 'v' + size + ' reaches either victory through both towers and the core', () => {
    const roster = []
    for (const offset of [0, 3]) {
      for (let i = 0; i < size; i++) roster.push(seat(offset + i, kinds[i], i > 0))
    }
    for (const team of [0, 1]) {
      const match = createTeamMatch(roster)
      const slot = team * 3
      const player = match.unitFor(slot)
      const inputs = new Map([[slot, attack]])
      const destroyed = [[], []]
      while (match.time < 900 && match.winner === null) {
        if (player.hp > 0) {
          match.buyFor(slot, player.items.length)
          const ranges = match.units
            .filter((u) => u.hero && u.team !== team && u.hp > 0)
            .map((u) => Math.hypot(u.s - player.s, u.t - player.t))
          if (Math.min(...ranges) < 9) {
            match.useFor(slot, 'r')
            match.useFor(slot, 'q')
            if (player.hp < player.maxHp * 0.8) match.useFor(slot, 'e')
            if (Math.min(...ranges) < 5) match.useFor(slot, 'w')
          }
        }
        match.stepTeam(1 / 60, inputs)
        for (const e of match.events.splice(0)) {
          if (e.kind === 'destroy') destroyed[e.dst.team].push(Math.abs(e.dst.s))
        }
        for (const u of match.units) {
          assert.ok(Math.abs(u.s) <= 51 && Math.abs(u.t) <= 9)
          assert.ok(u.hp >= 0 && u.hp <= u.maxHp)
        }
      }
      assert.equal(match.winner, team)
      assert.deepEqual(destroyed[1 - team], [14, 32, 46])
      const end = match.time
      match.stepTeam(1, inputs)
      assert.equal(match.time, end)
      assert.equal(match.useFor(slot, 'e'), false)
      assert.equal(match.buyFor(slot, 0), false)
    }
  })
}

test('boots and temporary slows modify both published speed and actual movement', () => {
  const m = createTeamMatch([seat(0), seat(3, 'mage')])
  const player = m.unitFor(0)
  player.gold = 420
  assert.ok(m.buyFor(0, 1))
  const normal = 5.5 * 1.14
  assert.equal(player.speed, normal)
  assert.ok(m.useFor(3, 'r', { s: -1, t: 0 }))
  m.stepTeam(0.2, empty)
  assert.equal(player.speed, normal * 0.65)
  const t = player.t
  const forward = new Map([[0, move(0, 1)]])
  m.stepTeam(1 / 60, forward)
  assert.ok(Math.abs((player.t - t) * 60 - player.speed) < 1e-8)
  m.stepTeam(3, forward)
  assert.equal(player.speed, normal)
})
