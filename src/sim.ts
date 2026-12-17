import type { Effect, Hero, Input, Item, Key, Kind, Match, Skill, Team, Unit, Vec } from './contract'

export const ITEMS: Item[] = [
  { name: '破锋剑', cost: 300, desc: '攻击力 +28' },
  { name: '流风靴', cost: 400, desc: '移速 +14% · 攻速 +15%' },
  { name: '曙光重甲', cost: 480, desc: '生命 +420 · 减伤 10%' },
  { name: '赤血晶', cost: 560, desc: '攻击力 +20 · 普攻吸血 18%' },
  { name: '裂空战斧', cost: 680, desc: '攻击力 +50 · 技能冷却缩短 15%' },
  { name: '雷霆之刃', cost: 840, desc: '攻速 +35% · 每第三击释放连锁闪电' },
]

export const SKILLS: Record<Key, Skill> = {
  q: { name: '破浪斩', cd: 4.5, mana: 35, range: 11, radius: 1.45, desc: '斩出一道剑气，穿透沿途敌人。' },
  w: { name: '逐风突袭', cd: 7, mana: 40, range: 5.5, radius: 1.7, desc: '向前冲刺，斩击路径上的敌人。' },
  e: { name: '曜金壁垒', cd: 10, mana: 45, range: 0, radius: 1.5, desc: '召唤持续 3 秒的护盾，吸收伤害。' },
  r: {
    name: '天雷风暴',
    cd: 24,
    mana: 90,
    range: 8.5,
    radius: 4,
    desc: '向目标区域召唤五道落雷，持续伤害并减速。',
  },
}

const bowSkills: Record<Key, Skill> = {
  q: { name: '穿林风矢', cd: 4, mana: 30, range: 13, radius: 1, desc: '射出疾风长箭，穿透沿途敌人。' },
  w: {
    name: '飞羽翻射',
    cd: 6,
    mana: 35,
    range: 4.6,
    radius: 0.85,
    desc: '向前翻滚，落地后自动射击附近敌人。',
  },
  e: { name: '林间新生', cd: 11, mana: 50, range: 0, radius: 1.55, desc: '唤醒自然之力，立即回复自身生命。' },
  r: {
    name: '万箭齐落',
    cd: 24,
    mana: 85,
    range: 10.5,
    radius: 4.25,
    desc: '向目标区域倾泻六轮箭雨，持续伤害并减速。',
  },
}

const mageSkills: Record<Key, Skill> = {
  q: {
    name: '紫焰星火',
    cd: 4.5,
    mana: 40,
    range: 13.5,
    radius: 1.4,
    desc: '发射一束星火，贯穿并灼伤沿途敌人。',
  },
  w: {
    name: '星隙闪烁',
    cd: 8,
    mana: 40,
    range: 4.8,
    radius: 2.6,
    desc: '闪现至目标位置，对落点周围的敌人造成伤害。',
  },
  e: { name: '星辉护盾', cd: 11, mana: 45, range: 0, radius: 1.5, desc: '凝聚星辉，生成持续 3 秒的护盾。' },
  r: {
    name: '陨星天幕',
    cd: 24,
    mana: 95,
    range: 11.5,
    radius: 4.5,
    desc: '召唤六轮星陨轰击目标区域，持续伤害并减速。',
  },
}

export function skillsFor(kind: Kind): Record<Key, Skill> {
  return kind === 'bow' ? bowSkills : kind === 'mage' ? mageSkills : SKILLS
}

interface Fighter extends Unit {
  slot?: number
  bot?: boolean
  hero: boolean
  building: boolean
  size: number
  speed: number
  baseSpeed: number
  guard?: Fighter // previous tower, alive until this structure is vulnerable
  reach: number
  power: number
  period: number
  attackCooldown: number
  attacks: number
  shieldTime: number
  slow: number
  lastHit: number
  damageFrom: Map<Fighter, number>
  retreating: boolean
  focus?: Fighter
  lane: number
  dash?: Line
}

type Seat = { slot: number; kind: Hero; bot: boolean; name: string }

interface TeamMatch extends Match {
  unitFor(slot: number): Unit | undefined
  stepTeam(dt: number, inputs: Map<number, Input>): void
  useFor(slot: number, key: Key, dir?: Vec): boolean
  buyFor(slot: number, index: number): boolean
  recallFor(slot: number): void
  setBot(slot: number, bot: boolean): void
}

const idle: Input = { move: { s: 0, t: 0 }, attack: false }
const controlled = (u: Fighter) => u.slot !== undefined && !u.bot
const botBuilds: Record<Hero, number[]> = {
  blade: [0, 2, 1, 3, 4, 5],
  bow: [0, 1, 3, 5, 2, 4],
  mage: [0, 4, 2, 1, 3, 5],
}

// Base stats are in world units and seconds. Reach is measured to the target's edge.
const stats: Record<Kind, [number, number, number, number, number, number]> = {
  //       health  size  speed reach damage period
  blade: [1300, 0.7, 5.5, 2.85, 100, 0.86],
  bow: [900, 0.68, 5.2, 7.3, 74, 0.91],
  mage: [940, 0.68, 5, 6.7, 66, 1.08],
  melee: [430, 0.49, 3.9, 1.4, 29, 1.12],
  ranged: [290, 0.45, 3.9, 5.3, 23, 1.22],
  tower: [6600, 1.3, 0, 8.3, 165, 0.97],
  core: [8000, 1.85, 0, 8.5, 178, 0.95],
}
interface Line {
  src: Fighter
  start: Vec
  end: Vec
  radius: number
  damage: number
  duration: number
  elapsed: number
  victims: Set<Fighter>
}
interface Storm {
  src: Fighter
  center: Vec
  radius: number
  damage: number
  remaining: number
  next: number
}
interface Shot {
  src: Fighter
  dst: Fighter
  damage: number
  arrival: number
  spell?: boolean
}

const keys: Key[] = ['q', 'w', 'e', 'r']
const point = (p: Vec): Vec => ({ s: p.s, t: p.t })
const clamp = (x: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, x))
const dist = (a: Vec, b: Vec) => {
  const s = a.s - b.s
  const t = a.t - b.t
  return Math.sqrt(s * s + t * t)
}
const along = (p: Vec, d: Vec, r: number) => ({ s: p.s + d.s * r, t: p.t + d.t * r })
const towards = (a: Vec, b: Vec): Vec => {
  const s = b.s - a.s
  const t = b.t - a.t
  const d = Math.hypot(s, t)
  return d > 0 ? { s: s / d, t: t / d } : { s: 1, t: 0 }
}
const scaled = (v: Vec) => {
  const d = Math.hypot(v.s, v.t)
  return d > 0 ? { s: v.s / d, t: v.t / d } : { s: 1, t: 0 }
}
const forward = (u: Fighter) => (u.team === 0 ? 1 : -1)
const fountain = (u: Fighter) => ({ s: -43 * forward(u), t: u.lane })
const bound = (v: Vec) => {
  v.s = clamp(v.s, -51, 51)
  v.t = clamp(v.t, -9, 9)
  return v
}
// Ranged heroes need to enter tower range, even near the large core model.
const targetRadius = (a: Fighter, b: Fighter) =>
  a.building ? 0 : b.building && a.slot !== undefined && a.kind !== 'blade' ? 0.8 : b.size
const inReach = (a: Fighter, b: Fighter) => dist(a, b) <= a.reach + targetRadius(a, b)
const equipped = (u: Fighter, i: number) => u.items.includes(i)

class Battle implements TeamMatch {
  readonly online: boolean
  time = 0
  score: [number, number] = [0, 0]
  winner: Team | null = null
  events: Effect[] = []
  units: Fighter[] = []
  player: Fighter

  private serial = 0
  private removeCreeps = false
  private slots = new Map<number, Fighter>()
  private reverseTurn = false
  private nextWave = 4
  private nextIncome = 1
  private heroes: Fighter[] = []
  private bases: Fighter[] = []
  private shots: Shot[] = []
  private waves: Line[] = []
  private storms: Storm[] = []

  constructor(chosen: Hero | Seat[]) {
    this.online = Array.isArray(chosen)
    if (Array.isArray(chosen)) {
      for (const seat of [...chosen].sort((a, b) => a.slot - b.slot)) {
        const { slot, kind } = seat
        if (!Number.isInteger(slot) || slot < 0 || slot > 5 || this.slots.has(slot))
          throw new RangeError('Each player must occupy a unique slot from 0 to 5')
        if (!['blade', 'bow', 'mage'].includes(kind)) throw new TypeError('Invalid hero')
        const team = slot < 3 ? 0 : 1
        const mirror = team ? -1 : 1
        const lane = [0, 3.8, -3.8][slot % 3]
        // Keep unit IDs stable even when a room has vacant slots.
        this.serial = slot
        const u = this.spawn(kind, team, (lane ? -6.6 : -6) * mirror, lane * mirror)
        this.assignSeat(u, slot, seat.bot)
        u.nickname = seat.name
      }
      if (!this.heroes.some((u) => !u.team) || !this.heroes.some((u) => u.team))
        throw new RangeError('Both teams need at least one player')
      this.serial = 6
      this.player = this.heroes.find(controlled) ?? this.heroes[0]
    } else {
      this.player = this.spawn(chosen, 0, -6, 0)
      this.assignSeat(this.player, 0, false)
      this.spawn(chosen === 'bow' ? 'mage' : 'bow', 0, -7.6, 3.8)
      this.spawn(chosen === 'blade' ? 'mage' : 'blade', 0, -4.2, -4)
      this.spawn('blade', 1, 3.55, 0.2)
      this.spawn('bow', 1, 7.15, -1.85)
      this.spawn('mage', 1, 5, 3.8)
    }
    for (const team of [0, 1] as const) {
      const d = team ? 1 : -1
      const outer = this.spawn('tower', team, d * 14, 0)
      const inner = this.spawn('tower', team, d * 32, 0)
      inner.guard = outer
      this.spawn('core', team, d * 46, 0).guard = inner
      this.summon(team, 1.35)
    }
  }

  private assignSeat(u: Fighter, slot: number, bot: boolean) {
    u.slot = slot
    u.bot = bot
    this.slots.set(slot, u)
    if (u.kind === 'bow') {
      u.baseSpeed = u.speed = 5.85
      u.period = 0.72
      u.power = 66
    } else if (u.kind === 'mage') {
      u.mana = u.maxMana = 560
    }
  }

  unitFor(slot: number) {
    return this.slots.get(slot)
  }

  setBot(slot: number, bot: boolean) {
    const u = this.unitFor(slot)
    if (!u || u.bot === bot) return
    u.bot = bot
    u.retreating = false
  }

  private spawn(kind: Kind, team: Team, s: number, t: number) {
    const hero = kind === 'blade' || kind === 'bow' || kind === 'mage'
    const building = kind === 'tower' || kind === 'core'
    const [health, size, speed, reach, attack, period] = stats[kind]
    // Stronger late waves break a stalemate even if both teams only defend.
    const growth = hero || building ? 1 : 1 + Math.min(this.time / 155, this.online ? 1.35 : 3)
    const hp = Math.round(health * growth) + (kind === 'tower' && Math.abs(s) > 20 ? 500 : 0)
    const mana = hero ? 460 : 0
    const u: Fighter = {
      id: ++this.serial,
      kind,
      team,
      s,
      t,
      dir: { s: team ? -1 : 1, t: 0 },
      hp,
      maxHp: hp,
      mana,
      maxMana: mana,
      shield: 0,
      shieldTime: 0,
      slow: 0,
      level: 1,
      xp: 0,
      nextXp: 115,
      gold: hero ? 300 : 0,
      kills: 0,
      deaths: 0,
      assists: 0,
      cs: 0,
      respawn: 0,
      cd: { q: 0, w: 0, e: 0, r: 0 },
      moving: false,
      attack: 0,
      cast: 0,
      recall: 0,
      items: [],
      hero,
      building,
      size,
      speed,
      baseSpeed: speed,
      reach,
      power: attack * growth,
      period,
      attackCooldown: 0,
      attacks: 0,
      lastHit: -10,
      damageFrom: new Map(),
      retreating: false,
      lane: t,
    }
    if (this.online && !hero && !building) {
      u.speed *= 1 + clamp((this.time - 150) / 270, 0, 0.6)
      u.baseSpeed = u.speed
    }
    if (hero) this.heroes.push(u)
    if (building) this.bases.push(u)
    this.units.push(u)
    return u
  }

  private summon(team: Team, offset: number) {
    const d = team ? 1 : -1
    for (const side of [-1, 1]) {
      this.spawn('melee', team, d * offset, side * 1.1)
      const initial = this.time === 0
      const depth = initial ? (this.online || team ? 2.45 : 1.94) : 3
      this.spawn('ranged', team, d * (offset + depth), side * (initial ? 2.45 : 1.85))
    }
    // A fallen inner tower opens the lane for a durable vanguard.
    if (!this.bases.some((u) => u.kind === 'tower' && u.team !== team && u.hp > 0) && this.time > 0) {
      const guard = this.spawn('melee', team, d * (offset - 1.6), 0)
      guard.hp = guard.maxHp = Math.round(guard.hp * 1.65)
      guard.power *= 1.3
    }
  }

  // Events copy positions because their source/target may keep moving or respawn.
  private emit(
    kind: Effect['kind'],
    src: Fighter,
    dst?: Fighter,
    amount?: number,
    to: Vec = dst ?? src,
    duration?: number,
    radius?: number
  ) {
    this.events.push({ kind, src, dst, amount, from: point(src), to: point(to), duration, radius })
  }

  buy(index: number) {
    return this.buyFor(this.player.slot!, index)
  }

  buyFor(slot: number, index: number) {
    const u = this.unitFor(slot)
    return !!u && !u.bot && this.winner === null && this.purchase(u, index)
  }

  private purchase(u: Fighter, index: number) {
    const item = ITEMS[index]
    if (!Number.isInteger(index) || !item || equipped(u, index) || u.gold < item.cost) return false
    u.gold -= item.cost
    u.items.push(index)
    switch (index) {
      case 0:
        u.power += 28
        break
      case 1:
        u.baseSpeed *= 1.14
        u.speed = u.baseSpeed * (u.slow > 0 ? 0.65 : 1)
        u.period /= 1.15
        break
      case 2:
        u.maxHp += 420
        if (u.hp > 0) u.hp += 420
        break
      case 3:
        u.power += 20
        break
      case 4:
        u.power += 50
        break
      case 5:
        u.period /= 1.35
        break
    }
    return true
  }

  private reward(u: Fighter, gold: number, xp: number) {
    u.gold += gold
    if (gold > 5 && controlled(u)) this.emit('gold', u, undefined, gold)
    if (u.level === 15) return
    u.xp += xp
    while (u.xp >= u.nextXp && u.level < 15) {
      u.level++
      u.xp -= u.nextXp
      u.nextXp += 28
      if (u.level === 15) u.xp = u.nextXp
      u.maxHp += 105
      u.maxMana += 24
      u.power += 8
      if (u.hp > 0) {
        u.hp += 105
        u.mana += 24
        this.emit('level', u, undefined, u.level)
      }
    }
  }

  private covered(t: Fighter) {
    for (let i = 0; i < this.units.length; i++) {
      const u = this.units[i]
      if (u.team !== t.team && !u.hero && !u.building && u.hp > 0 && dist(u, t) < 10) return true
    }
    return false
  }

  private hit(src: Fighter, dst: Fighter, damage: number, basic = false) {
    if (this.winner !== null || dst.hp <= 0 || dst.guard?.hp) return
    if (dst.building) {
      damage *= basic ? 0.76 : 0.25
      if (src.slot !== undefined) damage *= src.kind === 'bow' ? 0.9 : src.kind === 'mage' ? 1.05 : 1.25
      damage *= 1 + clamp((this.time - 180) / 105, 0, 1.8)
      if (this.online) damage *= 1 + clamp((this.time - 210) / 95, 0, 2)
      if (!this.covered(dst)) damage *= 0.22 + clamp((this.time - 200) / 350, 0, 0.6)
    }
    if (src.hero && src.slot === undefined) damage *= 0.75
    if (dst.hero && equipped(dst, 2)) damage *= 0.9
    damage = Math.round(damage)
    if (damage < 1) return
    if (dst.hero) {
      dst.recall = 0
      dst.lastHit = this.time
      if (src.hero) dst.damageFrom.set(src, this.time)
    }
    const absorb = Math.min(damage, dst.shield)
    dst.shield -= absorb
    const dealt = Math.min(dst.hp, damage - absorb)
    dst.hp -= dealt
    this.emit('hit', src, dst, Math.ceil(dealt + absorb))
    if (basic && src.hero && !dst.building && src.hp > 0 && equipped(src, 3)) {
      src.hp = Math.min(src.maxHp, src.hp + Math.round(dealt * 0.18))
    }
    if (dst.hp === 0) this.die(src, dst)
  }

  private die(src: Fighter, dst: Fighter) {
    dst.moving = false
    dst.attack = dst.cast = dst.recall = 0
    dst.dash = undefined
    dst.focus = undefined
    if (dst.building) {
      this.emit('destroy', src, dst)
      if (dst.kind === 'core') this.winner = src.team
      for (const u of this.heroes) if (u.team === src.team) this.reward(u, 165, 85)
      return
    }
    this.emit('death', src, dst)
    if (dst.hero) {
      dst.deaths++
      dst.respawn = this.online
        ? Math.min(29, 6 + dst.level + Math.floor(this.time / 55))
        : Math.min(25, 6 + dst.level + Math.floor(this.time / 130))
      this.score[src.team]++
      let killer = src
      if (!src.hero) {
        let recent = this.time - 6
        for (const [u, stamp] of dst.damageFrom) {
          if (stamp >= recent) {
            killer = u
            recent = stamp
          }
        }
      }
      this.emit('kill', killer, dst)
      if (killer.hero) {
        killer.kills++
        this.reward(killer, 175, 95)
      }
      for (const [u, stamp] of dst.damageFrom) {
        if (u !== killer && this.time - stamp <= 7) {
          u.assists++
          this.reward(u, 85, 58)
        }
      }
      dst.damageFrom.clear()
    } else {
      this.removeCreeps = true
      if (src.hero) src.cs++
      for (const u of this.heroes) {
        if (u.team !== src.team) continue
        if (u === src) this.reward(u, 32, 28)
        else if (u.hp > 0 && dist(u, dst) < 14) this.reward(u, 14, 23)
      }
    }
  }

  private strike(u: Fighter, target: Fighter) {
    if (u.attackCooldown > 0) return
    u.dir = towards(u, target)
    u.attack = 1
    u.attackCooldown = u.period
    u.attacks++
    if (u.reach < 4) {
      this.emit('swing', u, target)
      // Resolve both players' swings after the input tick, allowing mutual kills.
      if (this.online && u.hero)
        this.shots.push({ src: u, dst: target, arrival: this.time + 0.08, damage: u.power })
      else this.hit(u, target, u.power, true)
    } else {
      const duration = Math.max(0.1, dist(u, target) / 24)
      this.emit('shot', u, target, undefined, target, duration)
      this.shots.push({ src: u, dst: target, arrival: this.time + duration, damage: u.power })
    }
    if (u.hero && u.attacks % 3 === 0 && equipped(u, 5)) {
      const group = this.units.filter(
        (v) => v.hp > 0 && v.team !== u.team && !v.building && dist(v, target) <= 4.5
      )
      for (const v of group.sort((a, b) => dist(a, target) - dist(b, target)).slice(0, 3)) {
        this.emit('bolt', u, v, undefined, v, 0.2, 0.6)
        this.hit(u, v, u.power * 0.45)
      }
    }
  }

  use(key: Key, dir?: Vec) {
    return this.useFor(this.player.slot!, key, dir)
  }

  useFor(slot: number, key: Key, dir?: Vec) {
    const u = this.unitFor(slot)
    if (!u || u.bot || (dir && !Number.isFinite(Math.hypot(dir.s, dir.t)))) return false
    const skill = skillsFor(u.kind)[key]
    if (!keys.includes(key) || this.winner !== null || u.hp <= 0 || u.cd[key] > 0 || u.mana < skill.mana)
      return false
    const axis = dir && Math.hypot(dir.s, dir.t) > 0.01 ? scaled(dir) : undefined
    let best = Infinity
    let target: Fighter | undefined
    const reach =
      skill.range +
      (key === 'r' || (key === 'w' && u.kind === 'mage')
        ? skill.radius
        : key === 'w' && u.kind === 'bow'
          ? u.reach
          : 0)
    for (const v of this.units) {
      if (v.team === u.team || v.hp <= 0 || v.guard?.hp) continue
      const d = dist(v, u)
      if (d > reach + v.size) continue
      if (axis) {
        const a = towards(u, v)
        if (a.s * axis.s + a.t * axis.t < 0.92) continue
      }
      let score = d + (v.hero ? -5 : v.building ? 3 : 0)
      if (key === 'r' && u.kind !== 'blade' && !axis) {
        // A ranged ultimate favors clustered opponents. Dragging always overrides this.
        const center = along(u, towards(u, v), Math.min(d, skill.range))
        for (const other of this.units) {
          if (other.team !== u.team && other.hp > 0 && dist(center, other) < skill.radius + other.size)
            score -= other.hero ? 3 : 1
        }
      }
      if (score < best) {
        target = v
        best = score
      }
    }
    this.cast(u, key, target, axis, dir ? Math.min(1, Math.hypot(dir.s, dir.t)) : 1)
    return true
  }

  private cast(u: Fighter, key: Key, target?: Fighter, axis?: Vec, extent = 1) {
    const skill = skillsFor(u.kind)[key]
    u.mana -= skill.mana
    u.cd[key] = skill.cd * (equipped(u, 4) ? 0.85 : 1)
    u.cast = 1
    u.recall = 0
    if (key === 'e') {
      if (u.kind === 'bow') {
        const amount = Math.min(u.maxHp - u.hp, Math.round(75 + u.maxHp * 0.14 + u.power * 0.6))
        u.hp += amount
        this.emit('heal', u, u, Math.round(amount), u, 0.75, skill.radius)
        return
      }
      u.shield = Math.round(u.kind === 'mage' ? 130 + u.power * 1.55 : 150 + u.power * 1.65)
      u.shieldTime = 3
      this.emit('shield', u, undefined, u.shield, u, 3, skill.radius)
      return
    }
    u.dir = axis ?? (target ? towards(u, target) : u.dir)
    let distance = skill.range
    if (key === 'r' || key === 'w') {
      if (axis) {
        if (key === 'r' || u.kind !== 'blade') distance *= extent
      } else if (target) {
        const gap = dist(u, target)
        distance = Math.min(distance, gap)
        if (key === 'w' && u.kind === 'bow') {
          // Quick-cast kites nearby pursuers and closes in on distant targets.
          if (gap < 5.4) u.dir = towards(target, u)
          distance = clamp(Math.abs(gap - 5.4), 1.5, skill.range)
        }
        if (key === 'w' && u.kind === 'mage') distance = clamp(gap - 1.9, 0.9, skill.range)
      }
    }
    const end = along(u, u.dir, distance)
    if (key === 'r') {
      const damage =
        u.kind === 'bow' ? 22 + u.power * 0.39 : u.kind === 'mage' ? 52 + u.power * 0.58 : 40 + u.power * 0.47
      this.storm(u, bound(end), skill.radius, u.kind === 'blade' ? 5 : 6, damage)
      return
    }
    const dash = key === 'w'
    if (dash && u.kind === 'mage') {
      this.emit('dash', u, target, undefined, bound(end), 0.18, skill.radius)
      Object.assign(u, end)
      this.emit('bolt', u, undefined, undefined, u, 0.32, skill.radius)
      for (const v of this.units) {
        if (v.team !== u.team && v.hp > 0 && dist(u, v) <= skill.radius + v.size)
          this.hit(u, v, 90 + u.power * 1.03)
      }
      return
    }
    const waveDamage =
      u.kind === 'bow' ? 65 + u.power * 1.02 : u.kind === 'mage' ? 125 + u.power * 1.36 : 90 + u.power * 1.17
    const line: Line = {
      src: u,
      start: point(u),
      end: dash ? bound(end) : end,
      radius: skill.radius,
      damage: dash ? 65 + u.power * 0.85 : waveDamage,
      duration: u.kind === 'bow' ? (dash ? 0.21 : 0.32) : dash ? 0.16 : 0.46,
      elapsed: 0,
      victims: new Set(),
    }
    if (dash) u.dash = line
    else this.waves.push(line)
    this.emit(dash ? 'dash' : 'wave', u, target, undefined, line.end, line.duration, line.radius)
  }

  private rollShot(u: Fighter) {
    let target: Fighter | undefined
    let best = Infinity
    for (const v of this.units) {
      if (v.team === u.team || v.hp <= 0 || v.guard?.hp || this.attackDistance(u, v) > u.reach) continue
      const score = dist(u, v) + (v.hero ? -6 : v.building ? 3 : 0)
      if (score < best) {
        target = v
        best = score
      }
    }
    if (!target) return
    u.dir = towards(u, target)
    u.attack = 1
    const duration = Math.max(0.08, dist(u, target) / 32)
    this.emit('shot', u, target, undefined, target, duration)
    this.shots.push({
      src: u,
      dst: target,
      arrival: this.time + duration,
      damage: 50 + u.power * 1.17,
      spell: true,
    })
  }

  private storm(src: Fighter, center: Vec, radius: number, ticks: number, damage: number) {
    this.storms.push({ src, center, radius, damage, remaining: ticks, next: this.time + 0.15 })
    this.emit('storm', src, undefined, undefined, center, ticks * 0.45, radius)
  }

  private lineStep(line: Line, dt: number) {
    const { src, start, end, damage, duration, radius, victims } = line
    const a = line.elapsed / duration
    line.elapsed = Math.min(line.elapsed + dt, duration)
    const b = line.elapsed / duration
    const ds = end.s - start.s,
      dtSide = end.t - start.t
    if (line === src.dash) {
      src.s = start.s + b * ds
      src.t = start.t + b * dtSide
      src.moving = true
      if (src.kind === 'bow') {
        if (b === 1) this.rollShot(src)
        return b < 1
      }
    }
    for (const u of this.units) {
      if (u.team === src.team || u.hp <= 0 || victims.has(u)) continue
      // Sweep the actual segment advanced this step, including both end caps.
      const k = clamp(
        ((u.s - start.s) * ds + (u.t - start.t) * dtSide) / (ds * ds + dtSide * dtSide || 1),
        a,
        b
      )
      if ((u.s - start.s - k * ds) ** 2 + (u.t - start.t - k * dtSide) ** 2 <= (radius + u.size) ** 2) {
        victims.add(u)
        this.hit(src, u, damage)
      }
    }
    return b < 1
  }

  private resolve(dt: number) {
    // Compact the active projectiles in place, preserving impact order.
    let keep = 0
    for (let i = 0; i < this.shots.length; i++) {
      const shot = this.shots[i]
      if (shot.arrival > this.time) this.shots[keep++] = shot
      else this.hit(shot.src, shot.dst, shot.damage, !shot.spell)
    }
    this.shots.length = keep
    keep = 0
    for (let i = 0; i < this.waves.length; i++) {
      const wave = this.waves[i]
      if (this.lineStep(wave, dt)) this.waves[keep++] = wave
    }
    this.waves.length = keep
    keep = 0
    for (let i = 0; i < this.storms.length; i++) {
      const storm = this.storms[i]
      if (storm.next > this.time) {
        this.storms[keep++] = storm
        continue
      }
      const { src, center, radius, damage } = storm
      this.emit('bolt', src, undefined, undefined, center, 0.3, radius)
      for (const u of this.units) {
        if (u.team === src.team || u.hp <= 0 || dist(u, center) > radius + u.size) continue
        u.slow = 0.56
        u.speed = u.baseSpeed * 0.65
        this.hit(src, u, damage)
      }
      storm.next += 0.45
      if (--storm.remaining > 0) this.storms[keep++] = storm
    }
    this.storms.length = keep
  }

  recall() {
    this.recallFor(this.player.slot!)
  }

  recallFor(slot: number) {
    const u = this.unitFor(slot)
    if (!u || u.bot) return
    if (this.winner === null && u.hp > 0 && !u.recall && !u.dash) {
      u.recall = 0.001
      u.moving = false
    }
  }

  private returnHome(u: Fighter, respawn: boolean) {
    const from = point(u)
    Object.assign(u, fountain(u))
    u.hp = u.maxHp
    u.mana = u.maxMana
    u.dir = { s: forward(u), t: 0 }
    u.recall = u.respawn = u.attackCooldown = u.shield = u.shieldTime = u.slow = 0
    u.speed = u.baseSpeed
    u.lastHit = -10
    u.retreating = false
    u.damageFrom.clear()
    if (respawn) for (const k of keys) u.cd[k] = 0
    this.events.push({ kind: respawn ? 'respawn' : 'recall', src: u, from, to: point(u) })
  }

  private walk(u: Fighter, d: Vec, dt: number) {
    const speed = u.speed
    if (u.attack < 0.6 && u.cast < 0.6) u.dir = scaled(d)
    u.moving = true
    // A straight attack-move from spawn crosses two towers. Slide to the nearer
    // side instead of getting pinned to a tower by the collision solver.
    let ds = d.s,
      side = d.t
    for (let i = 0; i < this.bases.length; i++) {
      const b = this.bases[i]
      if (!b.hp || Math.abs(u.s - b.s) > 4 || dist(u, b) > 1.18 * (u.size + b.size) + speed * dt) continue
      const n = towards(u, b)
      const inward = ds * n.s + side * n.t
      if (inward <= 0) continue
      const tangent = side * n.s - ds * n.t
      const sideOfWall = Math.abs(n.s) > 0.42 && inward > 0.85 ? n.s * u.t : 0
      const slide =
        Math.sign(sideOfWall || tangent || u.lane || 1) * Math.max(Math.abs(tangent), 0.79 * inward)
      ds = -slide * n.t
      side = slide * n.s
    }
    u.s += ds * speed * dt
    u.t += side * speed * dt
    bound(u)
  }

  private attackDistance(u: Fighter, v: Fighter) {
    return dist(u, v) - targetRadius(u, v)
  }

  private control(u: Fighter, input: Input, dt: number) {
    if (!input.move || !Number.isFinite(input.move.s) || !Number.isFinite(input.move.t)) return
    const len = Math.hypot(input.move.s, input.move.t)
    if (len > 0.01 || input.attack) u.recall = 0
    if (u.recall) return
    if (len > 0.01) this.walk(u, len > 1 ? scaled(input.move) : input.move, dt)
    if (!input.attack) return
    let target: Fighter | undefined
    let best = Infinity
    for (const v of this.units) {
      if (v.team === u.team || v.hp <= 0 || v.guard?.hp) continue
      if (v.id === input.target) {
        target = v
        break
      }
      const d = this.attackDistance(u, v)
      const score = d - (d <= u.reach ? 10 + (v.hero ? 3 : 0) : 0)
      if (score < best) {
        target = v
        best = score
      }
    }
    if (!target) return
    if (this.attackDistance(u, target) <= u.reach) this.strike(u, target)
    else if (len <= 0.01) this.walk(u, towards(u, target), dt)
  }

  private choose(u: Fighter) {
    if (u.building && u.focus && u.focus.hp > 0 && inReach(u, u.focus) && !u.focus.hero) return u.focus
    let target: Fighter | undefined
    let best = Infinity
    const range = u.building ? u.reach : u.hero ? 13 : 9.5
    for (let i = 0; i < this.units.length; i++) {
      const v = this.units[i]
      if (v.team === u.team || v.hp <= 0 || Math.abs(u.s - v.s) > range) continue
      if (v.building && (u.building || v.guard?.hp)) continue
      const d = dist(u, v)
      if (d > range) continue
      let score = d - v.size
      if (u.hero && v.building && v.hp < v.maxHp * 0.13) score -= 14
      if (u.building) score += v.hero ? 12 : 0
      else if (d <= u.reach + targetRadius(u, v)) {
        score -= 4
        if (u.hero && v.hero) score -= 1 + 2 * (1 - v.hp / v.maxHp)
      }
      if (score < best) {
        best = score
        target = v
      }
    }
    return target
  }

  private botSkill(u: Fighter, v: Fighter, d: number) {
    if (v.building || u.cast > 0) return
    if (this.online) {
      if (this.time < 1.1) return
      const skills = skillsFor(u.kind)
      const ready = (key: Key) => !u.cd[key] && u.mana >= skills[key].mana
      let near: Fighter | undefined
      let range = skills.r.range
      for (const enemy of this.heroes) {
        if (enemy.team === u.team || enemy.hp <= 0) continue
        const distance = dist(u, enemy)
        if (distance <= range) {
          near = enemy
          range = distance
        }
      }
      // Stagger area attacks instead of spending several ultimates on one spot.
      if (ready('e') && u.hp < u.maxHp * 0.68 && (near || u.kind === 'bow')) this.cast(u, 'e')
      else if (
        near &&
        ready('r') &&
        !this.storms.some((s) => s.src.team === u.team && dist(s.center, near) < s.radius)
      )
        this.cast(u, 'r', near)
      else if (ready('q') && d < skills.q.range - 1) this.cast(u, 'q', near ?? v)
      else if (v.hero && ready('w')) {
        if (u.kind === 'blade' && d > 3.5 && d < 5.5 && v.hp < v.maxHp * 0.5) this.cast(u, 'w', v)
        if (u.kind === 'bow' && d < 4.2) this.cast(u, 'w', v)
        if (u.kind === 'mage' && d < 3) this.cast(u, 'w', v, towards(v, u), 0.55)
      }
      return
    }
    if (u.kind === 'blade') {
      if (!u.cd.e && u.hp / u.maxHp < 0.67 && u.mana >= SKILLS.e.mana) this.cast(u, 'e')
      else if (!u.cd.q && d < 9 && u.mana >= SKILLS.q.mana) this.cast(u, 'q', v)
      else if (v.hero && v.hp / v.maxHp < 0.45 && d < 5.5 && d > 3.5 && !u.cd.w && u.mana >= SKILLS.w.mana)
        this.cast(u, 'w', v)
    } else if (d < 8 && !u.cd.q && u.mana >= 40) {
      u.cast = 1
      u.mana -= 40
      u.dir = towards(u, v)
      if (u.kind === 'mage') {
        u.cd.q = 8.5
        this.storm(u, point(v), 2.65, 3, 28 + u.power * 0.43)
      } else {
        u.cd.q = 6.5
        this.emit('shot', u, v, undefined, v, 0.24)
        this.shots.push({ src: u, dst: v, arrival: this.time + 0.24, damage: u.power * 1.65 })
      }
    }
  }

  private bot(u: Fighter, dt: number) {
    // A minion with a live target in reach cannot move or strike on cooldown.
    if (!u.hero && !u.building && u.attackCooldown > 0 && u.focus && u.focus.hp > 0 && inReach(u, u.focus))
      return
    const v = this.choose(u)
    if (!u.hero) u.focus = v
    if (u.building) {
      if (v) this.strike(u, v)
      return
    }
    const dir = forward(u)
    if (u.hero) {
      if (u.hp / u.maxHp < 0.21) u.retreating = true
      else if (u.hp / u.maxHp > 0.62) u.retreating = false
      let tower: Fighter | undefined
      for (let i = 0; i < this.bases.length; i++) {
        const b = this.bases[i]
        if (b.team === u.team || b.hp < b.maxHp * 0.13 || dist(b, u) >= b.reach + 1 || this.covered(b))
          continue
        tower = b
        break
      }
      // Leave a margin between retreating and advancing to avoid flickering
      // between the two decisions at the edge of a tower's attack radius.
      if (u.retreating || (tower && dist(tower, u) < tower.reach + 0.4)) {
        if (u.retreating && this.time - u.lastHit > 3 && (!v || dist(u, v) > 9)) u.recall = 0.001
        else this.walk(u, towards(u, { s: u.s - dir * 5, t: u.lane }), dt)
        return
      }
      if (v) this.botSkill(u, v, dist(u, v))
      if (u.dash || (tower && (!v || !inReach(u, v)))) return
    }
    if (v && inReach(u, v)) {
      this.strike(u, v)
    } else {
      const dest = v ?? { s: u.s + dir * 6, t: u.lane }
      this.walk(u, towards(u, dest), dt)
    }
  }

  // Separate bodies without pushing the player while idle or channeling.
  private separate(dt: number) {
    for (let i = 0; i < this.units.length; i++) {
      const a = this.units[i]
      if (a.hp <= 0 || a.dash) continue
      for (let j = i + 1; j < this.units.length; j++) {
        const b = this.units[j]
        if (b.hp <= 0 || b.dash || (a.building && b.building)) continue
        const reach = (a.size + b.size) * 1.12
        if (Math.abs(a.s - b.s) > reach || Math.abs(a.t - b.t) > reach) continue
        const d = dist(a, b)
        if (d >= reach) continue
        const length = d > 0.0001 ? Math.hypot(b.s - a.s, b.t - a.t) : 0
        const ds = length ? (b.s - a.s) / length : 0
        const side = length ? (b.t - a.t) / length : 1
        const weightA = a.building || (controlled(a) && !controlled(b) && !b.building) ? 0 : a.hero ? 0.5 : 1
        const weightB = b.building || (controlled(b) && !controlled(a) && !a.building) ? 0 : b.hero ? 0.5 : 1
        const amount = ((reach - d) * Math.min(1, dt * 16)) / (weightA + weightB)
        a.s -= ds * amount * weightA
        a.t -= side * amount * weightA
        b.s += ds * amount * weightB
        b.t += side * amount * weightB
      }
    }
    for (const u of this.units) if (!u.building) bound(u)
  }

  step(dt: number, input: Input) {
    this.advance(dt, input)
  }

  stepTeam(dt: number, inputs: Map<number, Input>) {
    this.advance(dt, idle, inputs)
  }

  private advance(dt: number, input: Input, inputs?: Map<number, Input>) {
    if (!Number.isFinite(dt) || dt <= 0 || this.winner !== null) return
    const count = Math.ceil(dt * 30)
    for (let i = 0; i < count && this.winner === null; i++) this.tick(dt / count, input, inputs)
  }

  private tick(dt: number, input: Input, inputs?: Map<number, Input>) {
    this.time += dt
    if (this.time >= this.nextWave) {
      this.nextWave += this.online ? 15 : Math.max(11, 15 - this.time / 90)
      this.summon(0, 41)
      this.summon(1, 41)
    }
    if (this.time >= this.nextIncome) {
      this.nextIncome++
      for (const u of this.heroes) {
        this.reward(u, 3, 2)
        if (controlled(u)) continue
        if (!this.online) this.purchase(u, u.items.length)
        else {
          // A disconnected player may own an arbitrary subset of the build.
          const next = botBuilds[u.kind as Hero].find((item) => !equipped(u, item))
          if (next !== undefined) this.purchase(u, next)
        }
      }
    }
    this.resolve(dt)
    // Alternate initiative so a lower slot number doesn't consistently act first.
    if (this.online) this.reverseTurn = !this.reverseTurn
    for (let i = 0; i < this.units.length; i++) {
      const u = this.units[this.reverseTurn ? this.units.length - i - 1 : i]
      if (u.hp <= 0) {
        if (u.hero && (u.respawn -= dt) <= 0) this.returnHome(u, true)
        continue
      }
      u.moving = false
      u.attack = Math.max(0, u.attack - dt / 0.4)
      u.cast = Math.max(0, u.cast - dt / 0.4)
      u.attackCooldown = Math.max(0, u.attackCooldown - dt)
      if (u.slow > 0 && (u.slow -= dt) <= 0) u.speed = u.baseSpeed
      if (u.hero) {
        for (const key of keys) u.cd[key] = Math.max(0, u.cd[key] - dt)
        if (u.shield && (u.shieldTime -= dt) <= 0) u.shield = 0
        const home = u.s * forward(u) < -46
        const regen = home ? 0.24 : this.time - u.lastHit > 5 ? 0.024 : 0.002
        u.hp = Math.min(u.maxHp, u.hp + dt * regen * u.maxHp)
        u.mana = Math.min(
          u.maxMana,
          u.mana + dt * (home ? 120 : u.slot !== undefined && u.kind === 'mage' ? 10.5 : 8)
        )
        if (u.dash) {
          if (!this.lineStep(u.dash, dt)) u.dash = undefined
          continue
        }
      }
      if (controlled(u)) this.control(u, inputs?.get(u.slot!) ?? (u === this.player ? input : idle), dt)
      else if (!u.recall) this.bot(u, dt)
      if (u.recall && (u.recall += dt) >= 3) this.returnHome(u, false)
      if (this.winner !== null) return
    }
    this.separate(dt)
    if (this.removeCreeps) {
      this.units = this.units.filter((u) => u.hero || u.building || u.hp > 0)
      this.removeCreeps = false
    }
  }
}

export function createMatch(chosen: Hero = 'blade'): Match {
  return new Battle(chosen)
}

export function createTeamMatch(roster: Seat[]): TeamMatch {
  return new Battle(roster)
}
