import { skillsFor } from './sim'
import type { Input, Unit, Match, Key, Vec, Effect, Team } from './contract'
import type { Frame, FromClient, Room, WireUnit } from './wire'

function unpack(r: WireUnit): Unit {
  const [
    id,
    kind,
    team,
    s,
    t,
    ds,
    dt,
    hp,
    maxHp,
    moving,
    attack,
    cast,
    mana = 0,
    maxMana = 0,
    shield = 0,
    level = 1,
    xp = 0,
    nextXp = 1,
    gold = 0,
    kills = 0,
    deaths = 0,
    assists = 0,
    cs = 0,
    respawn = 0,
    recall = 0,
    items = [],
    q = 0,
    w = 0,
    e = 0,
    big = 0,
  ] = r
  return {
    id,
    kind,
    team,
    s,
    t,
    dir: { s: ds, t: dt },
    hp,
    maxHp,
    moving: !!moving,
    attack,
    cast,
    mana,
    maxMana,
    shield,
    level,
    xp,
    nextXp,
    gold,
    kills,
    deaths,
    assists,
    cs,
    respawn,
    recall,
    items,
    cd: { q, w, e, r: big },
  }
}
const empty: Input = { attack: false, move: { s: 0, t: 0 } }

// Clients interpolate authoritative positions. Damage, items and cooldowns only
// change when confirmed by the server, including when a shop or menu is open.
export class RemoteMatch implements Match {
  online = true
  units: Unit[] = []
  player!: Unit
  events: Effect[] = []
  time = 0
  matchId = 0
  countdown = 0
  score: [number, number] = [0, 0]
  winner: Team | null = null
  slot: number
  send: (m: FromClient) => void
  previous = new Map<number, Unit>()
  destinations = new Map<number, Vec>()
  private lastInput = ''
  private lastSent = 0
  private lastReceived = 0
  private lastTime = -1
  constructor(send: (m: FromClient) => void, slot: number) {
    this.send = send
    this.slot = slot
  }
  apply(packet: Frame, room: Room) {
    this.time = packet.time
    this.matchId = packet.matchId
    this.countdown = packet.countdown
    this.score = packet.score
    this.winner = packet.winner
    const fresh = new Map<number, Unit>(),
      now = performance.now()
    const interpolate = now - this.lastReceived < 300
    this.lastReceived = now
    this.destinations.clear()
    const names = new Map(
      room.seats.map((s) => [s.slot + 1, s.bot ? '' : s.online ? s.name : s.name + '·托管'])
    )
    this.units = packet.units.map((row) => {
      const next = unpack(row)
      next.nickname = names.get(next.id)
      const u = this.previous.get(next.id)
      if (!u) {
        fresh.set(next.id, next)
        return next
      }
      const { s, t } = u
      Object.assign(u, next)
      if (interpolate && Math.hypot(s - u.s, t - u.t) < 3 && u.hp > 0) {
        this.destinations.set(u.id, { s: u.s, t: u.t })
        u.s = s
        u.t = t
      }
      fresh.set(u.id, u)
      return u
    })
    this.player = fresh.get(this.slot + 1)!
    // Missed animation frames in a background tab should not pile up effects.
    if (this.lastTime >= 0 && packet.time - this.lastTime > 0.5) this.events.length = 0
    this.lastTime = this.time
    for (const ev of packet.events) {
      const src = fresh.get(ev.src) ?? this.previous.get(ev.src)
      const dst = ev.dst === undefined ? undefined : (fresh.get(ev.dst) ?? this.previous.get(ev.dst))
      if (!src || ((ev.kind === 'gold' || ev.kind === 'level') && src !== this.player)) continue
      this.events.push({ ...ev, src, dst })
    }
    if (this.events.length > 96) this.events.splice(0, this.events.length - 96)
    this.previous = fresh
  }
  private input(input: Input, force = false) {
    if (this.winner !== null) return
    const now = performance.now(),
      dt = now - this.lastSent
    if (!force && dt < 28) return
    const packet = JSON.stringify(input)
    if (!force && packet === this.lastInput && dt < 200) return
    this.send({ type: 'input', input })
    this.lastInput = packet
    this.lastSent = now
  }
  stop() {
    this.input(empty, true)
  }
  step(dt: number, input: Input) {
    this.input(input)
    const blend = Math.min(1, dt * 22)
    for (const u of this.units) {
      const dest = this.destinations.get(u.id)
      if (!dest) continue
      u.s += (dest.s - u.s) * blend
      u.t += (dest.t - u.t) * blend
    }
  }
  use(key: Key, dir?: Vec) {
    const p = this.player
    if (p.cd[key] > 0 || p.mana < skillsFor(p.kind)[key].mana || !p.hp) return false
    this.send({ type: 'use', key, dir })
    return true
  }
  recall() {
    this.stop()
    this.send({ type: 'recall' })
  }
  buy(index: number) {
    this.send({ type: 'buy', index })
    return true
  }
}
