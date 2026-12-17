import { createMatch, ITEMS, skillsFor } from '../src/sim.ts'
import assert from 'node:assert/strict'
const idle = { move: { s: 0, t: 0 }, attack: false }
const forward = { move: { s: 1, t: 0 }, attack: false }
for (const kind of ['blade', 'bow', 'mage']) {
  const m = createMatch(kind),
    p = m.player,
    SKILLS = skillsFor(kind)
  assert.equal(p.kind, kind)
  assert.deepEqual(
    m.units
      .filter((u) => !u.team && u.hero)
      .map((u) => u.kind)
      .sort(),
    ['blade', 'bow', 'mage']
  )
  assert.deepEqual([p.s, p.t], [-6, 0])
  assert.equal(p.gold, 300)
  for (const n of [-1, 6, 9, Infinity, NaN]) assert.equal(m.buy(n), false)
  assert.ok(m.buy(0))
  assert.equal(m.buy(0), false)
  p.gold = 9999
  for (let n = 1; n < ITEMS.length; n++) assert.ok(m.buy(n))
  assert.equal(p.items.length, 6)
  assert.equal(p.hp, p.maxHp)
  for (const key of ['q', 'w', 'e', 'r']) {
    const mana = p.mana
    assert.ok(m.use(key))
    assert.equal(p.mana, mana - SKILLS[key].mana)
    assert.equal(p.cd[key], SKILLS[key].cd * 0.85)
    assert.equal(m.use(key), false)
  }
  if (kind === 'bow') assert.ok(m.events.some((e) => e.kind === 'heal'))
  else assert.ok(p.shield > 0)
  m.step(4, idle)
  assert.equal(p.shield, 0)
  for (const kind of ['wave', 'dash', 'storm', 'bolt', 'hit', 'gold'])
    assert.ok(m.events.some((e) => e.kind === kind))
}
{
  let m = createMatch(),
    p = m.player
  m.recall()
  m.step(0.2, forward)
  assert.equal(p.recall, 0)
  p.s = -33
  p.t = 6
  p.hp = 200
  p.mana = 15
  m.recall()
  m.step(3.1, idle)
  assert.equal(p.recall, 0)
  assert.equal(p.hp, p.maxHp)
  assert.equal(p.mana, p.maxMana)
  assert.ok(p.s < -42)
  assert.ok(m.events.some((e) => e.kind === 'recall'))
  m.step(5, forward)
  assert.ok(p.s > -23)
}
{
  const m = createMatch(),
    p = m.player
  for (const key of Object.keys(p.cd)) p.cd[key] = 0
  p.mana = 0
  for (const key of Object.keys(p.cd)) assert.equal(m.use(key), false)
  p.s = -12
  p.t = 0
  p.mana = 460
  const to = { s: -1, t: 0 }
  assert.ok(m.use('w', to))
  m.step(0.3, idle)
  assert.ok(p.s < -16)
}
for (const kind of ['blade', 'bow', 'mage']) {
  const test = createMatch(kind)
  assert.ok(test.use('r', { s: 0, t: 0.5 }))
  const storm = test.events.find((e) => e.kind === 'storm')
  assert.equal(storm.to.t, skillsFor(kind).r.range / 2)
  for (const active of [false, true]) {
    const m = createMatch(kind),
      p = m.player,
      towers = [[], []]
    const attack = { move: { s: 0, t: 0 }, attack: active }
    for (let i = 0; i < 60 * 900 && m.winner === null; i++) {
      if (active) {
        m.buy(p.items.length)
        if (
          m.units.some((u) => u.team === 1 && !u.building && u.hp > 0 && Math.hypot(u.s - p.s, u.t - p.t) < 9)
        ) {
          m.use('q')
          m.use('r')
          m.use('e')
        }
        if (
          m.units.some((u) => u.team === 1 && !u.building && u.hp > 0 && Math.hypot(u.s - p.s, u.t - p.t) < 5)
        )
          m.use('w')
      }
      m.step(1 / 60, attack)
      for (const u of m.units) {
        assert.ok(u.hp >= 0 && u.hp <= u.maxHp)
        assert.ok(u.mana >= 0 && u.mana <= u.maxMana)
        assert.ok(Math.abs(u.s) <= 51 && Math.abs(u.t) <= 9)
        assert.ok(Number.isFinite(u.dir.s) && Number.isFinite(u.dir.t))
      }
      for (const e of m.events.splice(0)) {
        for (const v of [e.from, e.to]) assert.ok(Number.isFinite(v.s) && Number.isFinite(v.t))
        if (e.kind === 'destroy') towers[e.dst.team].push(Math.abs(e.dst.s))
      }
    }
    assert.equal(m.winner, active ? 0 : 1)
    assert.deepEqual(towers[1 - m.winner], [14, 32, 46])
    const t = m.time
    m.step(2, attack)
    assert.equal(m.time, t)
    assert.equal(m.buy(0), false)
    assert.equal(m.use('r'), false)
    console.log(kind, active ? 'active' : 'idle', m.winner, Math.round(t), m.score)
  }
}
console.log('all checks passed')
