import { skillsFor } from './sim'
import type { Input, Unit, Match, Key, Vec, Effect, Team } from './contract'
import type { Frame, FromClient, Room, WireUnit } from './wire'

// Reuse both the displayed unit (also referenced by effects) and its last
// authoritative pose. Keep the two separate so prediction never feeds back
// into the next snapshot's velocity.
type Track = Vec & { unit: Unit; vs: number; vt: number; seen: number }
type Command = Vec & { seq: number; at: number }
const empty: Input = { attack: false, move: { s: 0, t: 0 } }
function unpack(r: WireUnit, prior?: Unit): Unit {
  const u = prior ?? {
    id: r[0],
    kind: r[1],
    team: r[2],
    s: r[3],
    t: r[4],
    dir: { s: 0, t: 0 },
    cd: { q: 0, w: 0, e: 0, r: 0 },
    items: [],
    mana: 0,
    maxMana: 0,
    shield: 0,
    level: 1,
    xp: 0,
    nextXp: 1,
    gold: 0,
    kills: 0,
    deaths: 0,
    assists: 0,
    cs: 0,
    respawn: 0,
    recall: 0,
    hp: 0,
    maxHp: 0,
    moving: false,
    attack: 0,
    cast: 0,
  }
  u.dir.s = r[5]
  u.dir.t = r[6]
  u.hp = r[7]
  u.maxHp = r[8]
  u.moving = !!r[9]
  u.attack = r[10]
  u.cast = r[11]
  if (r.length > 12) {
    u.mana = r[12] ?? 0
    u.maxMana = r[13] ?? 0
    u.shield = r[14] ?? 0
    u.level = r[15] ?? 1
    u.xp = r[16] ?? 0
    u.nextXp = r[17] ?? 1
    u.gold = r[18] ?? 0
    u.kills = r[19] ?? 0
    u.deaths = r[20] ?? 0
    u.assists = r[21] ?? 0
    u.cs = r[22] ?? 0
    u.respawn = r[23] ?? 0
    u.recall = r[24] ?? 0
    u.items = r[25] ?? []
    u.cd.q = r[26] ?? 0
    u.cd.w = r[27] ?? 0
    u.cd.e = r[28] ?? 0
    u.cd.r = r[29] ?? 0
    u.speed = r[30]
  }
  return u
}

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
  private tracks = new Map<number, Track>()
  private revision = 0
  private lastInput = empty
  private lastSent = -Infinity
  private lastReceived = -Infinity
  readonly diagnostics = { fps: 0, response: 0 }
  private windowStart = -1
  private renders = 0
  private seq = 0
  private pending: Command[] = []
  private goal = { s: 0, t: 0 }
  private dashUntil = 0
  private predict = false
  constructor(send: (m: FromClient) => void, slot: number) {
    this.send = send
    this.slot = slot
  }
  apply(packet: Frame, room: Room) {
    const now = performance.now()
    const delta = packet.time - this.time
    const reset =
      now - this.lastReceived > 250 || delta > 0.25 || delta < 0 || this.matchId !== packet.matchId
    if (reset) {
      this.pending.length = this.events.length = 0
      this.dashUntil = 0
      this.diagnostics.fps = this.diagnostics.response = this.renders = 0
      this.windowStart = now
    }
    this.lastReceived = now
    this.time = packet.time
    this.matchId = packet.matchId
    this.countdown = packet.countdown
    this.score = packet.score
    this.winner = packet.winner
    const rev = ++this.revision
    let index = 0
    for (const row of packet.units) {
      let track = this.tracks.get(row[0])
      const fresh = reset || !track || !track.unit.hp
      const u = unpack(row, track?.unit)
      if (!track) {
        track = { unit: u, s: u.s, t: u.t, vs: 0, vt: 0, seen: rev }
        this.tracks.set(u.id, track)
      }
      const s = row[3],
        t = row[4]
      const snap = fresh || !u.hp || (s - u.s) ** 2 + (t - u.t) ** 2 > 9 || packet.winner !== null
      if (snap) {
        u.s = s
        u.t = t
      }
      const rate = !snap && u.moving && delta > 0 ? 1 / delta : 0
      track.vs = (s - track.s) * rate
      track.vt = (t - track.t) * rate
      track.s = s
      track.t = t
      track.seen = rev
      this.units[index++] = u
    }
    this.units.length = index
    this.player = this.tracks.get(this.slot + 1)!.unit
    for (const seat of room.seats) {
      const u = this.tracks.get(seat.slot + 1)?.unit
      if (u) u.nickname = seat.bot ? '' : seat.online ? seat.name : seat.name + '·托管'
    }
    for (const ev of packet.events) {
      const src = this.tracks.get(ev.src)?.unit
      const dst = ev.dst === undefined ? undefined : this.tracks.get(ev.dst)?.unit
      if (!src || ((ev.kind === 'gold' || ev.kind === 'level') && src !== this.player)) continue
      if (src === this.player) {
        if (ev.kind === 'dash') this.dashUntil = this.time + (ev.duration ?? 0.18)
        if (ev.kind === 'recall' || ev.kind === 'respawn' || ev.kind === 'death') {
          this.pending.length = 0
          const pos = this.tracks.get(src.id)!
          src.s = pos.s
          src.t = pos.t
        }
      }
      this.events.push({ ...ev, src, dst })
    }
    if (this.events.length > 96) this.events.splice(0, this.events.length - 96)
    if (this.tracks.size > index)
      for (const [id, track] of this.tracks) if (track.seen !== rev) this.tracks.delete(id)
    this.reconcile(packet.ack?.[this.slot], now)
  }
  // Replay only movement still in flight. An acknowledged command already
  // contributed to the host position. Never speculate about hits or abilities.
  private reconcile(ack: number | undefined, now: number) {
    const p = this.player
    this.predict =
      ack !== undefined &&
      !!p.speed &&
      !this.countdown &&
      p.hp > 0 &&
      this.time >= this.dashUntil &&
      this.winner === null
    if (!this.predict) {
      this.pending.length = 0
      return
    }
    const pose = this.tracks.get(p.id)!
    this.goal.s = pose.s
    this.goal.t = pose.t
    let end = now
    for (let i = this.pending.length - 1; i >= 0; i--) {
      const cmd = this.pending[i]
      if (cmd.seq === ack) {
        // Includes network transit AND waiting for the host to simulate the
        // command. Piggyback on normal input acknowledgements without pings.
        const ms = now - cmd.at
        const previous = this.diagnostics.response
        this.diagnostics.response = previous ? previous + (ms - previous) * 0.2 : ms
      }
      if (cmd.seq <= ack! || end <= now - 100) {
        this.pending.splice(0, i + 1)
        break
      }
      const start = Math.max(now - 100, cmd.at)
      const distance = (p.speed! * (end - start)) / 1000
      this.goal.s += cmd.s * distance
      this.goal.t += cmd.t * distance
      end = start
    }
  }
  push(input: Input, force = false) {
    if (this.winner !== null) return
    const now = performance.now(),
      since = now - this.lastSent
    const prev = this.lastInput,
      a = prev.move,
      b = input.move
    const edge =
      prev.attack !== input.attack ||
      prev.target !== input.target ||
      !!(a.s || a.t) !== !!(b.s || b.t) ||
      a.s * b.s + a.t * b.t < 0
    // Press, release and reversal bypass the continuous stick sampling limit.
    if (
      !force &&
      !edge &&
      (since < 15 || (since < 180 && Math.abs(a.s - b.s) < 0.003 && Math.abs(a.t - b.t) < 0.003))
    )
      return
    const seq = ++this.seq
    this.lastInput = input
    this.lastSent = now
    if (this.predict) {
      if (this.pending.length >= 24) this.pending.shift()
      this.pending.push({ seq, at: now, s: b.s, t: b.t })
    }
    this.send({ type: 'input', input, seq })
  }
  stop() {
    this.push(empty, true)
  }
  step(dt: number, input: Input) {
    this.push(input)
    const now = performance.now()
    const age = Math.max(0, (now - this.lastReceived) / 1000)
    this.renders++
    if (now - this.windowStart >= 1000) {
      this.diagnostics.fps = Math.round((this.renders * 1000) / (now - this.windowStart))
      this.windowStart = now
      this.renders = 0
    }
    if (age > 0.5) this.diagnostics.response = 0
    const blend = 1 - Math.exp(-dt * 55)
    const lead = Math.min(0.035, age + 0.008)
    for (const u of this.units) {
      if (!u.hp) continue
      const tr = this.tracks.get(u.id)!
      const d = input.move
      if (u === this.player && this.predict && (!input.attack || d.s || d.t)) {
        // Integrate on every display refresh, including on 90/120 Hz screens.
        // A short correction window absorbs clock jitter and tower collisions.
        const active = age < 0.1 && (d.s || d.t)
        const travel = active ? Math.min(dt, 1 / 30) * u.speed! : 0
        const adjust = 1 - Math.exp(-dt * (active ? 14 : 28))
        u.s += (this.goal.s - u.s) * adjust + d.s * travel
        u.t += (this.goal.t - u.t) * adjust + d.t * travel
        u.s = Math.max(-51, Math.min(51, u.s))
        u.t = Math.max(-9, Math.min(9, u.t))
        this.goal.s += d.s * travel
        this.goal.t += d.t * travel
        u.moving = !!active
        if (active && u.attack < 0.6 && u.cast < 0.6) {
          const length = Math.hypot(d.s, d.t)
          u.dir.s = d.s / length
          u.dir.t = d.t / length
        }
      } else {
        u.s += (tr.s + tr.vs * lead - u.s) * blend
        u.t += (tr.t + tr.vt * lead - u.t) * blend
      }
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
