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
type Model = {
  root: T.Group
  animate: (time: number, move: number, attack: number, cast: number) => void
  parts?: { source: T.Mesh; batch: T.InstancedMesh }[]
}
export class World {
  scene = new T.Scene()
  camera = new T.OrthographicCamera(-18, 18, 10, -10, 0.1, 110)
  renderer: T.WebGLRenderer
  sun = new T.DirectionalLight(0xfff1d2, 2)
  terrain = makeTerrain()
  ring = makeRing()
  private redRing?: ReturnType<typeof makeRing>
  private firstFrame = true
  private readonly mobile = matchMedia('(pointer:coarse)').matches
  private readonly active = new Set<number>()
  private readonly batches = new Map<T.BufferGeometry, T.InstancedMesh>()
  private shadowTime = -1
  private resolution = 1
  private sampleTime = 0
  private samples = 0
  private missed = 0
  private fast = 0
  private stable = 0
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
      // High-density touch screens already supersample the CSS viewport.
      antialias: !this.mobile || devicePixelRatio < 2,
      powerPreference: 'high-performance',
      alpha: false,
    })
    this.renderer.setClearColor(0x244444)
    this.renderer.shadowMap.enabled = true
    this.renderer.shadowMap.autoUpdate = !this.mobile
    this.renderer.shadowMap.type = T.PCFShadowMap
    const light = this.sun
    light.castShadow = true
    const sh = light.shadow
    const shadowSize = this.mobile ? 1024 : 2048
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
    // Only the glow sprites change transform in the terrain. The stream and
    // fireflies animate through shader uniforms and vertex attributes.
    this.terrain.root.traverse((object) => {
      if (object instanceof T.Mesh) {
        object.updateMatrix()
        object.matrixAutoUpdate = false
      }
    })
    this.resize()
  }
  private setResolution() {
    const dpr = Math.min(devicePixelRatio, 1.8, Math.sqrt(2950000 / (this.width * this.height)))
    this.renderer.setDrawingBufferSize(this.width, this.height, dpr * this.resolution)
  }
  // Estimate frame pressure over a whole window. A single missed refresh,
  // shader warm-up or tab switch should never trigger a canvas reallocation.
  private adapt(dt: number) {
    if (!this.mobile || devicePixelRatio < 2 || dt >= 0.08) return
    this.samples++
    this.sampleTime += dt
    if (dt > 0.021) this.missed++
    if (dt < 0.014) this.fast++
    if (this.sampleTime < 1.5) return
    const slow = this.missed / this.samples
    const fast = this.fast / this.samples
    const next = slow > 0.15 || (fast > 0.55 && fast < 0.81)
    this.stable = slow < 0.035 && (fast < 0.1 || fast > 0.93) ? this.stable + 1 : 0
    const scale = next
      ? Math.max(0.7, this.resolution - 0.15)
      : this.stable >= 5
        ? Math.min(1, this.resolution + 0.15)
        : this.resolution
    this.sampleTime = this.samples = this.missed = this.fast = 0
    if (scale !== this.resolution) {
      this.resolution = scale
      this.stable = 0
      this.setResolution()
    }
  }
  resize() {
    const el = this.renderer.domElement
    this.width = el.clientWidth || innerWidth
    this.height = el.clientHeight || innerHeight
    this.shadowTime = -1
    this.setResolution()
    // Keep the lane readable on both halves of a foldable without distorting
    // models or changing touch-to-ground projection.
    const minWidth = this.width >= this.height ? Math.min(34, (24 * this.width) / this.height) : 18
    this.unit = Math.min(this.height / 20.5, this.width / minWidth) * this.zoom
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
  // Minions of one type share geometry but keep their own animated joints.
  // Submit each rigid part once for the wave, including the shadow pass.
  private batchMinion(model: Model) {
    const parts: NonNullable<Model['parts']> = []
    model.root.traverse((source) => {
      if (!(source instanceof T.Mesh)) return
      let batch = this.batches.get(source.geometry)
      if (!batch) {
        batch = new T.InstancedMesh(source.geometry, source.material, 32)
        batch.count = 0
        batch.castShadow = source.castShadow
        batch.receiveShadow = source.receiveShadow
        batch.renderOrder = source.renderOrder
        batch.frustumCulled = false // Culling is performed once per unit.
        batch.instanceMatrix.setUsage(T.DynamicDrawUsage)
        this.scene.add(batch)
        this.batches.set(source.geometry, batch)
      }
      parts.push({ source, batch })
    })
    model.parts = parts
  }
  private drawMinion(model: Model) {
    const parts = model.parts!
    for (const { batch } of parts) {
      // If waves ever exceed the buffer, draw surplus actors normally.
      if (batch.count >= batch.instanceMatrix.count) {
        if (!model.root.parent) this.scene.add(model.root)
        return
      }
    }
    if (model.root.parent) model.root.removeFromParent()
    model.root.updateMatrixWorld()
    for (const { source, batch } of parts) batch.setMatrixAt(batch.count++, source.matrixWorld)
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
      if (this.mobile && (u.kind === 'melee' || u.kind === 'ranged')) this.batchMinion(m)
    }
    m.root.position.set(wx(u), 0, wz(u))
    if (!building(u.kind)) m.root.rotation.y = Math.atan2(wx(u.dir), wz(u.dir))
    if (!m.parts) this.scene.add(m.root)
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
    this.shadowTime = -1
  }
  render(game: Match, time: number, dt: number) {
    this.adapt(dt)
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
    // Share shadow passes across display frames. Refresh immediately on a
    // minimap jump, so an old shadow atlas is never projected over a new area.
    if (
      !this.mobile ||
      time - this.shadowTime >= 0.032 ||
      Math.abs(sx - this.sun.target.position.x) > 2 ||
      Math.abs(sz - this.sun.target.position.z) > 2
    ) {
      this.shadowTime = time
      this.sun.position.set(sx - 15, 27, sz - 12)
      this.sun.target.position.set(sx, 0, sz)
      this.renderer.shadowMap.needsUpdate = true
    }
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
    const active = this.active
    active.clear()
    for (const batch of this.batches.values()) batch.count = 0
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
      if (m.parts) this.drawMinion(m)
    }
    for (const batch of this.batches.values()) {
      batch.visible = batch.count > 0
      if (!batch.visible) continue
      batch.instanceMatrix.clearUpdateRanges()
      batch.instanceMatrix.addUpdateRange(0, batch.count * 16)
      batch.instanceMatrix.needsUpdate = true
    }
    for (const [id, m] of this.models) if (!active.has(id)) this.recycle(id, m)
    this.renderer.render(this.scene, this.camera)
  }
}
