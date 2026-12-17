import * as T from 'three'
import { makeActor } from './actors'
import { makeTerrain } from './terrain'
import { makeTower, glowMap } from './structures'
import type { Match, Vec, Unit, Kind } from './contract'

export const wx = (p: Vec) => 0.8 * p.s + 0.6 * p.t
export const wz = (p: Vec) => -0.6 * p.s + 0.8 * p.t
export const tilt = 32 / Math.hypot(32, 22),
  rise = 22 / Math.hypot(32, 22)
export function direction(dx: number, dy: number): Vec {
  const z = dy / tilt,
    len = Math.hypot(dx, z) || 1
  return { s: (dx * 0.8 - z * 0.6) / len, t: (dx * 0.6 + z * 0.8) / len }
}
export const hero = (k: Kind) => k === 'blade' || k === 'bow' || k === 'mage'
export const building = (k: Kind) => k === 'tower' || k === 'core'
export const nameOf = (u: Unit) =>
  u.kind === 'blade'
    ? u.team
      ? '烬刃'
      : '凌霄'
    : u.kind === 'mage'
      ? u.team
        ? '绯月'
        : '星语'
      : u.kind === 'bow'
        ? u.team
          ? '赤羽'
          : '风铃'
        : u.kind === 'tower'
          ? '防御塔'
          : u.kind === 'core'
            ? '星核'
            : '小兵'
export const playerName = (u: Unit) => u.nickname?.trim() || nameOf(u)
export const indexOf = (u: Unit) =>
  u.kind === 'blade'
    ? u.team
      ? 3
      : 0
    : u.kind === 'mage'
      ? u.team
        ? 11
        : 2
      : u.kind === 'bow'
        ? u.team
          ? 10
          : 1
        : 8

function makeRing(red = false) {
  const c = document.createElement('canvas')
  c.width = c.height = 256
  const g = c.getContext('2d')!
  g.translate(128, 128)
  const circle = (r: number, w: number, col: string, start = 0, end = Math.PI * 2) => {
    g.beginPath()
    g.arc(0, 0, r, start, end)
    g.strokeStyle = col
    g.lineWidth = w
    g.stroke()
  }
  g.shadowColor = red ? '#ff7c54' : '#12e7ff'
  g.shadowBlur = 12
  circle(96, 10, red ? '#ff6432cd' : '#03caffb0')
  circle(99, 3, '#efffff')
  circle(91, 2, red ? '#ffe4a8' : '#acffff')
  for (let i = 0; i < 4; i++) {
    circle(109, 2, '#ffe690', 0.13, 1.44)
    g.beginPath()
    g.moveTo(98, 0)
    g.lineTo(109, 7)
    g.lineTo(125, 0)
    g.lineTo(109, -7)
    g.closePath()
    g.fillStyle = '#ffed9c'
    g.fill()
    g.rotate(Math.PI / 2)
  }
  const texture = new T.CanvasTexture(c)
  texture.colorSpace = T.SRGBColorSpace
  const mesh = new T.Mesh(
    new T.PlaneGeometry(3.55, 3.55),
    new T.MeshBasicMaterial({ map: texture, transparent: true, depthWrite: false })
  )
  mesh.rotation.x = -Math.PI / 2
  return mesh
}
type Model = { root: T.Group; animate: (time: number, move: number, attack: number, cast: number) => void }
export class World {
  scene = new T.Scene()
  camera = new T.OrthographicCamera(-18, 18, 10, -10, 0.1, 110)
  renderer: T.WebGLRenderer
  sun = new T.DirectionalLight(0xfff1d2, 2)
  terrain = makeTerrain()
  ring = makeRing()
  private redRing?: ReturnType<typeof makeRing>
  private firstFrame = true
  models = new Map<number, Model>()
  pools = new Map<string, Model[]>()
  cx = 0
  cz = 0
  width = 0
  height = 0
  unit = 1
  zoom = 1
  shake = 0
  look: Vec | null = null
  shadowGeo = new T.PlaneGeometry(1, 1)
  shadowMat = new T.MeshBasicMaterial({
    map: glowMap(),
    color: 0x061124,
    transparent: true,
    opacity: 0.85,
    depthWrite: false,
  })
  constructor(el: HTMLCanvasElement) {
    this.renderer = new T.WebGLRenderer({
      canvas: el,
      antialias: true,
      powerPreference: 'high-performance',
      alpha: false,
    })
    this.renderer.setClearColor(0x244444)
    this.renderer.shadowMap.enabled = true
    this.renderer.shadowMap.type = T.PCFShadowMap
    const light = this.sun
    light.castShadow = true
    const sh = light.shadow
    const shadowSize = matchMedia('(pointer:coarse)').matches ? 1024 : 2048
    sh.mapSize.set(shadowSize, shadowSize)
    Object.assign(sh.camera, { left: -26, right: 26, bottom: -26, top: 26, near: 0.5, far: 65 })
    sh.camera.updateProjectionMatrix()
    sh.normalBias = 0.026
    sh.bias = -0.0003
    sh.radius = 1.5
    this.scene.add(
      light,
      light.target,
      new T.HemisphereLight(0xfff6e8, 0x9fa9c8, 1.65),
      this.terrain.root,
      this.ring
    )
    this.resize()
  }
  resize() {
    this.width = innerWidth
    this.height = innerHeight
    const dpr = Math.min(devicePixelRatio, 1.8, Math.sqrt(2950000 / (innerWidth * innerHeight)))
    this.renderer.setPixelRatio(dpr)
    this.renderer.setSize(this.width, this.height, false)
    this.unit = Math.min(this.height / 20.5, this.width / 18) * this.zoom
    const w = this.width / this.unit / 2,
      h = this.height / this.unit / 2
    Object.assign(this.camera, { left: -w, right: w, top: h, bottom: -h })
    this.camera.updateProjectionMatrix()
  }
  screen(p: Vec, y = 0) {
    return {
      x: this.width / 2 + (wx(p) - this.cx) * this.unit,
      y: this.height / 2 + ((wz(p) - this.cz) * tilt - y * rise) * this.unit,
    }
  }
  ground(x: number, y: number): Vec {
    const dx = this.cx + (x - this.width / 2) / this.unit,
      dz = this.cz + (y - this.height / 2) / this.unit / tilt
    return { s: 0.8 * dx - 0.6 * dz, t: 0.6 * dx + 0.8 * dz }
  }
  private addModel(u: Unit) {
    const key = u.kind + u.team
    let m = this.pools.get(key)?.pop()
    if (!m) {
      m =
        u.kind === 'tower' || u.kind === 'core'
          ? makeTower(u.team, u.kind === 'core')
          : makeActor(u.kind, u.team)
      const sh = new T.Mesh(this.shadowGeo, this.shadowMat)
      const width = building(u.kind) ? 6.9 : hero(u.kind) ? 3.6 : 2.22
      sh.scale.set(width, width * 0.93, 1)
      sh.rotation.x = -Math.PI / 2
      sh.position.y = 0.045
      sh.renderOrder = -1
      m.root.add(sh)
      m.root.userData.pool = key
    }
    m.root.position.set(wx(u), 0, wz(u))
    if (!building(u.kind)) m.root.rotation.y = Math.atan2(wx(u.dir), wz(u.dir))
    this.scene.add(m.root)
    this.models.set(u.id, m)
    return m
  }
  private recycle(id: number, m: Model) {
    m.root.removeFromParent()
    const key = m.root.userData.pool
    if (!this.pools.has(key)) this.pools.set(key, [])
    this.pools.get(key)!.push(m)
    this.models.delete(id)
  }
  reset() {
    for (const [id, m] of this.models) this.recycle(id, m)
    this.look = null
    this.shake = 0
    this.firstFrame = true
  }
  render(game: Match, time: number, dt: number) {
    const player = game.player
    const target = this.look || player
    const rate = this.firstFrame || game.time === 0 || this.look ? 1 : 1 - Math.exp(-dt * 10)
    this.firstFrame = false
    const advance = this.look ? 0 : player.team ? -2.08 : 2.08
    this.cx += (wx(target) + 0.8 * advance - this.cx) * rate
    this.cz += (wz(target) - 0.6 * advance - this.cz) * rate
    if (this.shake > 0.001) {
      this.cx += this.shake * (Math.random() - 0.5)
      this.cz += this.shake * (Math.random() - 0.5)
      this.shake *= Math.exp(-dt * 14)
    }
    const { cx, cz } = this
    this.camera.position.set(cx, 32, cz + 22)
    this.camera.lookAt(cx, 0, cz)
    // Keep shadow texels steady during slow camera pans.
    const sx = Math.round(cx * 8) / 8,
      sz = Math.round(cz * 8) / 8
    this.sun.position.set(sx - 15, 27, sz - 12)
    this.sun.target.position.set(sx, 0, sz)
    this.terrain.animate(time)
    if (player.team && !this.redRing) {
      this.redRing = makeRing(true)
      this.scene.add(this.redRing)
    }
    this.ring.visible = !player.team && player.hp > 0
    if (this.redRing) this.redRing.visible = !!player.team && player.hp > 0
    const marker = player.team ? this.redRing! : this.ring
    marker.position.set(wx(player), 0.084, wz(player))
    marker.rotation.z = 0.16 * time
    const active = new Set<number>()
    for (const u of game.units) {
      if (u.hp <= 0) continue
      const x = wx(u),
        z = wz(u)
      if (
        Math.abs(x - cx) > this.width / this.unit / 2 + 5 ||
        Math.abs(z - cz) > this.height / this.unit / tilt / 2 + 6
      )
        continue
      active.add(u.id)
      const m = this.models.get(u.id) ?? this.addModel(u)
      m.root.position.set(x, 0.04, z)
      if (!building(u.kind)) {
        const theta = Math.atan2(wx(u.dir), wz(u.dir)) - m.root.rotation.y
        m.root.rotation.y += Math.atan2(Math.sin(theta), Math.cos(theta)) * (1 - Math.exp(-dt * 22))
      }
      m.animate(time + u.id * 1.27, u.moving ? 1 : 0, u.attack, u.cast)
    }
    for (const [id, m] of this.models) if (!active.has(id)) this.recycle(id, m)
    this.renderer.render(this.scene, this.camera)
  }
}
