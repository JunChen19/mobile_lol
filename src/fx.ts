import { type World, hero, building, playerName, tilt, wx, wz } from './world'
import type { Effect, Match, Unit, Vec, Key } from './contract'
import { skillsFor } from './sim'

const tau = 2 * Math.PI
const lerp = (a: number, b: number, q: number) => a + (b - a) * q
const mix = (a: Vec, b: Vec, q: number) => ({ s: lerp(a.s, b.s, q), t: lerp(a.t, b.t, q) })
const range = (a: Vec, b: Vec) => Math.hypot(a.s - b.s, a.t - b.t)
type Motion = Effect & { life: number; age: number; seed: number }
export class Overlay {
  c: CanvasRenderingContext2D
  world: World
  list: Motion[] = []
  scale = 1
  aim?: { key: Key; dir?: Vec }
  mark?: Vec
  target?: number
  hurt = 0
  constructor(el: HTMLCanvasElement, w: World) {
    this.c = el.getContext('2d')!
    this.world = w
    this.resize()
  }
  resize() {
    const dpr = Math.min(window.devicePixelRatio, 2),
      c = this.c
    const { width, height } = this.world
    c.canvas.width = Math.round(width * dpr)
    c.canvas.height = Math.round(height * dpr)
    c.setTransform(dpr, 0, 0, dpr, 0, 0)
    this.scale = Math.max(0.65, Math.min(width / 1370, height / 750, 1.4))
    c.textAlign = 'center'
    c.textBaseline = 'middle'
    c.lineJoin = c.lineCap = 'round'
  }
  add(e: Effect, game: Match) {
    const p = game.player,
      me = e.src.id === p.id,
      taken = e.dst?.id === p.id
    if (e.kind === 'hit' && taken) {
      this.hurt = Math.min(0.46, this.hurt + 0.17)
    }
    if (e.kind === 'storm' && me) this.world.shake = 0.32
    if (e.kind === 'dash' && me) this.world.shake = 0.2
    if (e.kind === 'destroy' && range(e.to, p) < 20) this.world.shake = 0.49
    if ((e.kind === 'hit' && !taken && !me) || (e.kind === 'gold' && !me)) return
    const life =
      (
        {
          swing: 0.26,
          level: 1.04,
          hit: 0.72,
          gold: 0.85,
          death: 0.53,
          recall: 1,
          respawn: 1,
          destroy: 1.2,
          dash: 0.42,
        } as Partial<Record<Effect['kind'], number>>
      )[e.kind] ??
      e.duration ??
      0
    if (life) this.list.push({ ...e, life, age: 0, seed: Math.random() * 100 })
  }
  private ring(x: number, y: number, r: number, color: string, w = 1.5, fill?: string, a = 0, b = tau) {
    const c = this.c
    c.beginPath()
    c.ellipse(x, y, r, r * tilt, 0, a, b)
    if (fill) {
      c.fillStyle = fill
      c.fill()
    }
    c.strokeStyle = color
    c.lineWidth = w
    c.stroke()
  }
  private flare(x: number, y: number, r: number, color: string, a = 1) {
    const c = this.c,
      b = c.createRadialGradient(x, y, 0, x, y, r)
    b.addColorStop(0, '#ffffff')
    b.addColorStop(0.24, color)
    b.addColorStop(1, color + '00')
    c.save()
    c.globalAlpha *= a
    c.globalCompositeOperation = 'lighter'
    c.fillStyle = b
    c.fillRect(x - r, y - r, r * 2, r * 2)
    c.restore()
  }
  private label(
    value: string,
    x: number,
    y: number,
    size: number,
    color: string,
    weight = 600,
    maxWidth?: number
  ) {
    const c = this.c
    c.font = weight + ' ' + size + 'px Arial,"PingFang SC",sans-serif'
    c.lineWidth = Math.max(2.5, size * 0.19)
    c.strokeStyle = '#02151fe0'
    c.strokeText(value, x, y, maxWidth)
    c.fillStyle = color
    c.fillText(value, x, y, maxWidth)
  }
  private motion(e: Motion, player: Unit) {
    const c = this.c,
      w = this.world,
      u = w.unit
    const q = e.age / e.life,
      fade = Math.min(1, (1 - q) * 4),
      src = e.src,
      other = src.team !== player.team,
      me = src.id === player.id
    const bow = src.kind === 'bow',
      mage = src.kind === 'mage'
    const a = other ? '#ff3a52' : me && bow ? '#57ff96' : me && mage ? '#ac59ff' : '#39dbff',
      b = other ? '#ffb45c' : '#a0faff'
    const { x, y } = w.screen(e.to)
    c.save()
    switch (e.kind) {
      case 'shot': {
        const begin = building(src.kind) ? 4 : hero(src.kind) ? 1.55 : 0.91
        const size = building(src.kind) ? 0.47 : hero(src.kind) ? 0.31 : 0.19
        const { x: X, y: Y } = w.screen(
          mix(e.from, e.dst ?? e.to, q),
          lerp(begin, 0.9, q) + Math.sin(q * Math.PI) * 0.44
        )
        const f = w.screen(e.from, begin)
        c.translate(X, Y)
        c.rotate(Math.atan2(Y - f.y, X - f.x))
        const len = u * size
        const gr = c.createLinearGradient(-len * 6, 0, len, 0)
        gr.addColorStop(0, a + '00')
        gr.addColorStop(0.83, a)
        gr.addColorStop(1, '#ffffff')
        c.fillStyle = gr
        c.beginPath()
        c.moveTo(-len * 6, 0)
        c.lineTo(0, -len * 0.44)
        c.lineTo(len, 0)
        c.lineTo(0, len * 0.44)
        c.fill()
        this.flare(0, 0, len * 1.6, a)
        break
      }
      case 'swing':
      case 'wave': {
        const wave = e.kind === 'wave',
          pos = w.screen(wave ? mix(e.from, e.to, q) : e.from, wave ? 1.1 : hero(src.kind) ? 1.25 : 0.84)
        const angle = Math.atan2(wz(e.to) - wz(e.from), wx(e.to) - wx(e.from))
        c.translate(pos.x, pos.y)
        c.scale(1, tilt)
        c.rotate(angle)
        if (wave && (bow || mage)) {
          const len = 2.7 * u
          c.globalAlpha = fade
          const tail = c.createLinearGradient(-len, 0, 0, 0)
          tail.addColorStop(0, a + '00')
          tail.addColorStop(1, a)
          c.fillStyle = tail
          c.shadowColor = a
          c.shadowBlur = 14
          c.beginPath()
          c.moveTo(-len, 0)
          c.lineTo(0, -0.52 * u)
          c.lineTo(0.64 * u, 0)
          c.lineTo(0, 0.52 * u)
          c.fill()
          if (bow) {
            c.fillStyle = '#fffee8'
            c.beginPath()
            c.moveTo(-0.8 * u, -0.51 * u)
            c.lineTo(0.88 * u, 0)
            c.lineTo(-0.8 * u, 0.51 * u)
            c.lineTo(-0.26 * u, 0)
            c.fill()
            c.strokeStyle = '#d5fff3'
            c.lineWidth = 2
            c.beginPath()
            c.moveTo(-2.2 * u, 0)
            c.lineTo(0, 0)
            c.stroke()
          } else {
            this.flare(0, 0, u * 1.14, a)
            c.strokeStyle = '#ffaaff'
            c.lineWidth = 2
            for (let i = 0; i < 3; i++) {
              c.beginPath()
              c.arc(0, 0, u * 0.68, 2 * i + q * 7, 2 * i + q * 7 + 1.4)
              c.stroke()
            }
          }
          break
        }
        const r = u * (wave ? 1.75 : hero(src.kind) ? 2.58 : 1.24)
        if (wave) c.translate(-r * 0.82, 0)
        c.rotate(wave ? 0 : (q - 0.5) * 2.65)
        c.globalAlpha = fade * (wave ? 1 : 0.87)
        c.shadowBlur = wave ? 17 : 8
        c.shadowColor = a
        c.fillStyle = a + '99'
        c.beginPath()
        c.arc(0, 0, r, -1.23, 1.23)
        c.quadraticCurveTo(r * (wave ? 1.03 : 1.31), 0, r * Math.cos(1.23), -r * Math.sin(1.23))
        c.fill()
        for (let i = 0; i < 3; i++) {
          c.beginPath()
          c.arc(0, 0, r * (1 - i * 0.11), -1.09 + i * 0.28, 1.04 - i * 0.24)
          c.lineWidth = (i === 0 ? 2.75 : 1.25) * this.scale
          c.strokeStyle = i === 0 ? '#ffffff' : b
          c.stroke()
        }
        break
      }
      case 'dash': {
        const to = w.screen(mix(e.from, e.to, Math.min(1, q * 2.7)), 1),
          f = w.screen(e.from, 1)
        c.translate(f.x, f.y)
        c.rotate(Math.atan2(to.y - f.y, to.x - f.x))
        c.globalAlpha = 1 - q
        const len = Math.hypot(to.x - f.x, to.y - f.y)
        for (let i = -5; i <= 5; i++) {
          c.strokeStyle = i % 2 === 0 ? '#ecffff' : other ? a : '#4fffea'
          c.lineWidth = (4 - Math.abs(i) * 0.55) * this.scale
          c.beginPath()
          c.moveTo(len * Math.random() * 0.38, i * 0.16 * u)
          c.lineTo(len, i * 0.16 * u)
          c.stroke()
        }
        break
      }
      case 'storm': {
        const r = u * (e.radius || 4),
          col = other ? '#ff4259' : me ? (bow ? '#ffb521' : mage ? '#e961ff' : '#a367ff') : '#55e4f9'
        c.globalAlpha = fade
        this.ring(x, y, r, col, 2.4, col + '2a')
        this.ring(x, y, r * 0.92, col, 1)
        c.setLineDash([0.21 * r, 0.13 * r])
        c.lineDashOffset = -e.age * r * 0.5
        this.ring(x, y, r * 0.84, other ? '#ffbbbb' : '#e5e0ff', 1.7)
        c.setLineDash([])
        for (let i = 0; i < 9; i++) {
          const theta = (i * tau) / 9 + q * 2
          this.flare(
            x + Math.cos(theta) * r * 0.94,
            y + Math.sin(theta) * r * 0.94 * tilt,
            u * 0.21,
            col,
            0.78
          )
        }
        break
      }
      case 'heal': {
        const f = w.screen(src)
        c.globalAlpha = fade
        for (let i = 0; i < 10; i++) {
          const phase = i * 2.39 + q * 2
          this.flare(
            f.x + u * 1.11 * Math.cos(phase),
            f.y + u * 0.58 * Math.sin(phase) - u * q * 2.2,
            0.27 * u,
            '#5aff76'
          )
        }
        this.ring(f.x, f.y, (1.6 - q * 0.4) * u, '#9bff87', 2, '#83ec5436')
        if (e.amount) this.label('+' + e.amount, f.x, f.y - (2.4 + q) * u, 22 * this.scale, '#88ff87', 800)
        break
      }
      case 'bolt': {
        if ((bow || mage) && (e.radius ?? 0) > 1) {
          const r = e.radius! * u,
            col = other ? '#ff5364' : bow ? '#ffbd34' : '#e355ff',
            count = bow ? (me ? 11 : 6) : 3
          for (let i = 0; i < count; i++) {
            const angle = e.seed + i * 2.4,
              k = r * Math.sqrt((i + 0.5) / count) * 0.9
            const landX = x + Math.sin(angle) * k,
              landY = y + Math.cos(angle) * k * tilt
            const h = Math.max(0, 1.1 - 1.6 * q - i * 0.04)
            const x1 = landX + u * 3 * h,
              y1 = landY - u * 8 * h
            c.globalAlpha = fade
            c.shadowBlur = 8
            c.shadowColor = col
            if (h > 0) {
              const gr = c.createLinearGradient(x1, y1, x1 + u * 1.5, y1 - u * 4)
              gr.addColorStop(0, '#fffed4')
              gr.addColorStop(0.24, col)
              gr.addColorStop(1, col + '00')
              c.strokeStyle = gr
              c.lineWidth = (bow ? 3 : 12) * this.scale
              c.beginPath()
              c.moveTo(x1, y1)
              c.lineTo(x1 + u * 1.5, y1 - u * 4)
              c.stroke()
              this.flare(x1, y1, u * (bow ? 0.24 : 0.56), col)
            } else {
              this.flare(landX, landY, u * (bow ? 0.5 : 1.5), col, fade)
              this.ring(landX, landY, u * q * (bow ? 0.65 : 1.4), col, 1.6)
            }
          }
          break
        }
        const col = other ? '#ff3862' : me ? '#a558ff' : '#60d4ff',
          r = (e.radius || 1) * u
        const tx = x + Math.sin(e.seed) * r * 0.5,
          ty = y + Math.cos(e.seed) * r * 0.41
        c.globalAlpha = Math.pow(1 - q, 0.8)
        this.flare(tx, ty, Math.min(2 * u, r), col)
        c.shadowColor = col
        c.shadowBlur = 15
        c.beginPath()
        c.moveTo(tx, ty)
        for (let i = 1; i <= 13; i++)
          c.lineTo(tx + (Math.random() - 0.5) * u * 0.87 + u * i * 0.16, ty - u * i * 0.81)
        c.strokeStyle = col
        c.lineWidth = 7 * this.scale
        c.stroke()
        c.strokeStyle = '#fffaff'
        c.lineWidth = 2.8 * this.scale
        c.stroke()
        this.ring(tx, ty, u * (0.35 + q * 1.6), '#fffaff', 2.4)
        break
      }
      case 'shield': {
        if (!src.shield || src.hp <= 0) break
        const f = w.screen(src, 1.28),
          r = 1.51 * u
        c.globalAlpha = fade
        const color = other ? '#ff7985' : mage ? '#c28aff' : '#ffd569'
        const gr = c.createRadialGradient(f.x, f.y, 0, f.x, f.y, r)
        gr.addColorStop(0, color + '00')
        gr.addColorStop(0.77, color + '23')
        gr.addColorStop(1, color + 'bb')
        c.beginPath()
        c.arc(f.x, f.y, r, 0, tau)
        c.fillStyle = gr
        c.fill()
        c.strokeStyle = color
        c.lineWidth = 1.5
        c.stroke()
        this.flare(f.x + Math.sin(7 * q) * r, f.y + Math.cos(7 * q) * r, u * 0.37, color)
        break
      }
      case 'hit':
      case 'gold': {
        const gold = e.kind === 'gold',
          offset = gold ? 2 : 1,
          fs = (gold ? 18 : me ? 20 : 16) * this.scale
        const h = y - u * offset - Math.sin(q * 2.22) * u * 1.27
        c.globalAlpha = fade
        if (!gold && q < 0.25) this.flare(x, y - u * 0.49, u * 0.58, me ? '#ffe569' : '#ff5949', 1 - 4 * q)
        this.label(
          (gold ? '+' : '') + e.amount + (gold ? 'g' : ''),
          x + Math.sin(e.seed) * u * 0.58,
          h,
          fs,
          gold ? '#ffdd56' : me ? '#fff5b9' : '#ff9585',
          800
        )
        break
      }
      default: {
        const up = e.kind === 'level',
          col = up
            ? '#ffcf49'
            : e.kind === 'death' || e.kind === 'destroy'
              ? e.dst?.team !== player.team
                ? '#ff686e'
                : '#47e2ff'
              : a
        const r = e.kind === 'destroy' ? 2.9 : 1.4
        c.globalAlpha = 1 - q
        this.ring(x, y, u * r * (0.4 + q), col, 2)
        this.flare(x, y - u * 0.61, u * r * 1.25, col)
        for (let i = 0; i < 11; i++) {
          const theta = i * 2.4
          this.flare(
            x + Math.sin(theta) * q * u * r * 1.6,
            y + Math.cos(theta) * q * u * r * 1.15 - q * u * 2,
            u * 0.24,
            col
          )
        }
        if (up && me) this.label('等级提升', x, y - u * (2.8 + q), 19 * this.scale, '#ffe188')
      }
    }
    c.restore()
  }
  private health(game: Match) {
    const c = this.c,
      w = this.world,
      k = this.scale
    const occupied: { x: number; y: number; r: number }[] = []
    const spacing = game.online ? 32 * k : 23 * k
    // Reserve the player's bar first. Remote snapshots can arrive in either team's order.
    for (let i = -1; i < game.units.length; i++) {
      const v = i < 0 ? game.player : game.units[i]
      if ((i >= 0 && v === game.player) || v.hp <= 0) continue
      const large = building(v.kind),
        champ = hero(v.kind),
        own = v.id === game.player.id,
        enemy = v.team !== game.player.team
      const pos = w.screen(v)
      const x = Math.round(pos.x)
      let y = Math.round(pos.y - (large ? (v.kind === 'core' ? 4.95 : 3.58) : champ ? 2.12 : 1.21) * w.unit)
      const half = (own ? 54 : large ? 51 : champ ? 42 : 15) * k
      if (x < -half || x > w.width + half || y < -20 || y > w.height + 40) continue
      if (champ || large) {
        for (let i = 0; i < occupied.length; i++) {
          if (
            !occupied.some((b) => Math.abs(b.x - x) < b.r + half + 13 * k && Math.abs(b.y - y) < spacing - 1)
          )
            break
          y -= spacing
        }
        occupied.push({ x, y, r: half })
      }
      const hp = v.hp / v.maxHp,
        h = Math.max(3, Math.round((own ? 9 : large ? 8 : champ ? 7 : 4) * k))
      const left = Math.round(x - half),
        len = Math.round(half * 2),
        pad = champ || large ? 2 : 1
      // The models and map keep their faction colors. Health bars communicate hostility.
      const col = own ? '#3dee78' : enemy ? '#ff4a55' : '#2fc5ff'
      c.fillStyle = '#061320'
      c.fillRect(left - pad, y - pad, len + pad * 2, h + pad * 2 + (champ ? 4 : 0))
      c.fillStyle = '#502635'
      c.fillRect(left, y, len, h)
      c.fillStyle = col
      c.fillRect(left, y, len * hp, h)
      c.fillStyle = '#ffffff63'
      c.fillRect(left, y, len * hp, Math.max(1, h * 0.3))
      if (large || champ) {
        c.fillStyle = '#09132169'
        for (let i = 1; i < 10; i++) c.fillRect(left + (len * i) / 10, y, 1, h)
      }
      if (champ) {
        c.fillStyle = '#348eff'
        c.fillRect(left, y + h + 1, (len * v.mana) / v.maxMana, 2.5)
        if (v.shield > 0) {
          c.fillStyle = '#ffecac'
          c.fillRect(left, y - 3, (len * v.shield) / v.maxHp, 3)
        }
        const cx = left - 8 * k,
          cy = y + h * 0.5 + 1
        c.fillStyle = '#0a1d2b'
        c.strokeStyle = own ? '#ffe08f' : enemy ? '#fc8b7b' : '#8de6ff'
        c.lineWidth = 1.4
        c.beginPath()
        c.arc(cx, cy, 10.2 * k, 0, tau)
        c.fill()
        c.stroke()
        this.label(String(v.level), cx, cy + 0.6, 13 * k, '#fff')
        if (game.online || own || game.time < 2 || range(v, game.player) > 4) {
          const label = playerName(v)
          const chars = Array.from(label)
          const short = chars.length > 9 ? chars.slice(0, 8).join('') + '…' : label
          this.label(short, x, y - 13 * k, (own ? 16 : 14) * k, own ? '#ffefb5' : '#fff', 600, len + 10 * k)
        }
      }
    }
  }
  draw(game: Match, dt: number, time: number) {
    const c = this.c,
      w = this.world,
      p = game.player,
      u = w.unit
    c.clearRect(0, 0, w.width, w.height)
    this.hurt = Math.max(0, this.hurt - dt * 1.22)
    const f = w.screen(p)
    for (const v of game.units) {
      if (v.hp <= 0 || (!v.recall && v.id !== this.target && (!building(v.kind) || v.team === p.team)))
        continue
      const { x, y } = w.screen(v)
      if (v.id === this.target && v.team !== p.team)
        this.ring(x, y, u * (building(v.kind) ? 2 : 1.16), '#ff635c', 3, '#ff315021')
      if (building(v.kind) && v.team !== p.team && range(p, v) < 11.4) {
        const radius = v.kind === 'tower' ? 8.3 : 8.5
        const danger = range(p, v) <= radius
        this.ring(
          x,
          y,
          u * radius,
          danger ? '#ff453ba8' : '#ffdcb580',
          2.4,
          danger ? '#ef243617' : '#ff994208'
        )
      }
      if (v.recall > 0) {
        this.ring(x, y, u * 1.5, '#31cfff', 2.2, '#21dfff27')
        this.ring(x, y, u * 1.56, '#ecffff', 4, undefined, -Math.PI / 2, (tau * v.recall) / 3 - Math.PI / 2)
        for (let i = 0; i < 9; i++)
          this.flare(
            x + Math.cos(time * 3 + i * 2.4) * u,
            y - ((time * 0.85 + i * 0.16) % 1) * u * 3,
            u * 0.18,
            '#70e1ff'
          )
      }
    }
    if (this.mark) {
      const m = w.screen(this.mark)
      this.ring(m.x, m.y, (0.49 + Math.sin(9 * time) * 0.09) * u, '#bcff86', 2, '#6ff56338')
    }
    if (this.aim && p.hp > 0) {
      const { key, dir } = this.aim
      const { range: r, radius } = skillsFor(p.kind)[key],
        d = dir || p.dir
      const end = { s: p.s + d.s * r, t: p.t + d.t * r }
      if (key !== 'q') {
        end.s = Math.max(-51, Math.min(51, end.s))
        end.t = Math.max(-9, Math.min(9, end.t))
      }
      const g = w.screen(end)
      this.ring(f.x, f.y, (r || radius) * u, '#80faffc9', 1.7, '#40dfff21')
      if (key === 'r' || (p.kind === 'mage' && key === 'w'))
        this.ring(g.x, g.y, radius * u, '#e1ffff', 2.5, '#9b69ff73')
      else if (r) {
        const size = Math.hypot(d.s, d.t) || 1
        const x = (-wz(d) * radius * u) / size,
          y = (wx(d) * radius * u * tilt) / size
        c.beginPath()
        c.moveTo(f.x + x, f.y + y)
        c.lineTo(g.x + x, g.y + y)
        c.lineTo(g.x - x, g.y - y)
        c.lineTo(f.x - x, f.y - y)
        c.closePath()
        c.fillStyle = '#14e1ff40'
        c.strokeStyle = '#a5feff'
        c.fill()
        c.stroke()
      }
    }
    let keep = 0
    for (const e of this.list) {
      if (e.age >= e.life) continue
      this.motion(e, p)
      e.age += dt
      this.list[keep++] = e
    }
    this.list.length = keep
    this.health(game)
  }
}
