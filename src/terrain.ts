import * as T from 'three'
import ground from './terrain-ground.webp'
import detail from './terrain-mottle.webp'

type Point = [s: number, y: number, t: number]
const { sin, cos, abs, PI } = Math
const tau = PI * 2
const rgb = new T.Color()

// Work in lane coordinates. Bake the forest in strips, culling strips outside the view.
class Strip {
  xyz: number[] = []
  colors: number[] = []

  vertex(v: Point, color: number, light: number) {
    this.xyz.push(v[0], v[1], v[2])
    rgb.setHex(color)
    this.colors.push(rgb.r * light, rgb.g * light, rgb.b * light)
  }
  tri(a: Point, b: Point, c: Point, color: number, la = 1, lb = la, lc = la) {
    this.vertex(a, color, la)
    this.vertex(b, color, lb)
    this.vertex(c, color, lc)
  }
  wall(a: Point, b: Point, c: Point, d: Point, color: number, low = 1, high = low) {
    this.tri(a, b, c, color, low, high, high)
    this.tri(c, d, a, color, high, low, low)
  }
  // Polygonal columns with a little light bouncing up the sides.
  frustum(
    s: number,
    t: number,
    y: number,
    Y: number,
    r: number,
    R: number,
    color: number,
    n = 8,
    turn = PI / 8
  ) {
    const p = (angle: number, h: number, l: number): Point => [s + cos(angle) * l, h, t + sin(angle) * l]
    for (let i = 0; i < n; i++) {
      const a = (i * tau) / n + turn,
        b = a + tau / n
      this.wall(p(a, y, r), p(a, Y, R), p(b, Y, R), p(b, y, r), color, 0.67, 1)
      if (R) this.tri(p(a, Y, R), [s, Y, t], p(b, Y, R), color, 1.08)
    }
  }
  build(root: T.Group, material: T.Material, shadows: boolean) {
    if (!this.xyz.length) return
    const geo = new T.BufferGeometry()
    geo.setAttribute('position', new T.Float32BufferAttribute(this.xyz, 3))
    geo.setAttribute('color', new T.Float32BufferAttribute(this.colors, 3))
    if (material instanceof T.MeshLambertMaterial && material.map) {
      // Project a brush texture onto the cliffs and crowns at an oblique angle.
      const uv = new Float32Array((this.xyz.length / 3) * 2)
      for (let i = 0, j = 0; i < this.xyz.length; i += 3) {
        uv[j++] = (this.xyz[i] - 0.24 * this.xyz[i + 1]) * 0.087
        uv[j++] = (this.xyz[i + 2] + 0.43 * this.xyz[i + 1]) * 0.087
      }
      geo.setAttribute('uv', new T.BufferAttribute(uv, 2))
    }
    geo.computeVertexNormals()
    const mesh = new T.Mesh(geo, material)
    mesh.castShadow = shadows
    mesh.receiveShadow = true
    root.add(mesh)
    this.xyz.length = this.colors.length = 0
  }
}

// Contact shading is independent of the quality and distance of the directional shadow.
class Contacts {
  xyz: number[] = []
  colors: number[] = []
  uv: number[] = []
  place(s: number, t: number, w: number, h: number, alpha: number) {
    for (const [u, v] of [
      [0, 0],
      [0, 1],
      [1, 1],
      [1, 1],
      [1, 0],
      [0, 0],
    ]) {
      this.xyz.push(s + w * (2 * u - 1), -0.013, t + h * (2 * v - 1))
      this.colors.push(0.001, 0.008, 0.013, alpha)
      this.uv.push(u, v)
    }
  }
  build(root: T.Group, gradient: T.Texture) {
    const geo = new T.BufferGeometry()
    geo.setAttribute('position', new T.Float32BufferAttribute(this.xyz, 3))
    geo.setAttribute('color', new T.Float32BufferAttribute(this.colors, 4))
    geo.setAttribute('uv', new T.Float32BufferAttribute(this.uv, 2))
    const material = new T.MeshBasicMaterial({
      map: gradient,
      transparent: true,
      vertexColors: true,
      depthWrite: false,
    })
    const shade = new T.Mesh(geo, material)
    shade.renderOrder = -5
    root.add(shade)
  }
}

function softDisk() {
  const c = document.createElement('canvas')
  c.width = c.height = 64
  const p = c.getContext('2d')!
  const g = p.createRadialGradient(32, 32, 1, 32, 32, 32)
  for (const [d, a] of [
    [0, 1],
    [0.25, 0.84],
    [0.5, 0.43],
    [0.75, 0.11],
    [1, 0],
  ])
    g.addColorStop(d, 'rgba(255,255,255,' + a + ')')
  p.fillStyle = g
  p.fillRect(0, 0, 64, 64)
  return new T.CanvasTexture(c)
}

// A low contrast canopy continues beyond the navigable ledge. Painting it on the
// valley floor avoids drawing hundreds of extra trees around the map boundaries.
function canopy() {
  const c = document.createElement('canvas')
  const size = 768
  c.width = c.height = size
  const p = c.getContext('2d')!
  let seed = 4444
  const rand = () => (seed = Math.imul(seed, 16807) >>> 0) / 4294967296
  p.fillStyle = '#102e32'
  p.fillRect(0, 0, size, size)
  const trees = Array.from({ length: 260 }, () => {
    const x = rand() * size,
      y = rand() * size,
      r = rand() * 31 + 33
    return { x, y, r, k: rand() }
  })
  trees.sort((a, b) => a.y - b.y)
  // Wrap trees touching the edge for an invisible repeat.
  for (const z of [-size, 0, size])
    for (const { x, y, r, k } of trees) {
      for (const offset of [-size, 0, size]) {
        if (x + offset < -r || x + offset > size + r || y + z < -r || y + z > size + 2 * r) continue
        p.save()
        p.translate(x + offset, y + z)
        p.rotate(0.6435)
        p.fillStyle = '#0a2125'
        p.beginPath()
        p.ellipse(0, 0, r, r * 0.83, 0, 0, tau)
        p.fill()
        for (let j = 0; j < 3; j++) {
          const w = r * (1 - j * 0.21),
            q = -j * r * 0.49
          for (let i = 0; i < 14; i++) {
            const a = (i / 14) * tau + k,
              b = a + tau / 14
            const v = 0.43 + 0.19 * j + 0.21 * k + 0.14 * sin(i * 1.6) - 0.18 * cos(a)
            p.fillStyle = 'rgb(' + 23 * v + ',' + 64 * v + ',' + 57 * v + ')'
            p.beginPath()
            p.moveTo(0, q - w)
            p.lineTo(cos(a) * w * (i % 2 ? 0.83 : 1), q + sin(a) * w * (i % 2 ? 0.73 : 0.85))
            p.lineTo(cos(b) * w * (i % 2 ? 1 : 0.83), q + sin(b) * w * (i % 2 ? 0.85 : 0.73))
            p.closePath()
            p.fill()
          }
        }
        p.restore()
      }
    }
  const tex = new T.CanvasTexture(c)
  tex.colorSpace = T.SRGBColorSpace
  tex.wrapS = tex.wrapT = T.RepeatWrapping
  tex.repeat.set(190 / 25, 112 / 25)
  return tex
}

function makeGround(root: T.Group) {
  const bed = new T.Mesh(new T.PlaneGeometry(190, 112), new T.MeshLambertMaterial({ map: canopy() }))
  bed.rotation.x = -PI / 2
  bed.position.y = -0.09
  bed.receiveShadow = true
  root.add(bed)

  const tex = new T.TextureLoader().load(ground)
  tex.colorSpace = T.SRGBColorSpace
  tex.anisotropy = 4
  const floor = new T.Mesh(new T.PlaneGeometry(112, 28), new T.MeshLambertMaterial({ map: tex }))
  floor.rotation.x = -PI / 2
  floor.position.y = -0.025
  floor.receiveShadow = true
  root.add(floor)

  // A continuous shimmer over the painted river bed. Same surface height as the ford.
  const wave = new T.ShaderMaterial({
    uniforms: { time: { value: 0 } },
    transparent: true,
    blending: T.AdditiveBlending,
    depthWrite: false,
    vertexShader: `
      varying vec2 coord;
      void main() {
        coord=position.xy;
        gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.0);
      }`,
    fragmentShader: `
      varying vec2 coord;
      uniform float time;
      void main(){
        vec2 p=coord*vec2(2.9,6.6);
        float q=time*.85;
        vec2 m=vec2(sin(p.y*.35+p.x*.87-q),cos(p.x*.62+q+p.y*.41));
        vec2 u=p+m*.67;
        float light=sin(u.y+q)+cos(u.x-u.y*.49-q)+sin(u.x*.75+.75*q+sin(u.y*2.+q));
        float fade=(1.-smoothstep(2.25,3.55,abs(coord.x)))*smoothstep(4.24,4.7,abs(coord.y));
        float caustic=.26*smoothstep(2.22,2.77,light)+.05*smoothstep(.70,1.1,light);
        gl_FragColor=vec4(.45,.94,1.,fade*caustic);
      }`,
  })
  const stream = new T.Mesh(new T.PlaneGeometry(7.5, 28), wave)
  stream.rotation.x = -PI / 2
  stream.position.y = -0.019
  stream.renderOrder = -6
  root.add(stream)
  return wave.uniforms.time
}

export function makeTerrain() {
  const root = new T.Group()
  root.rotation.y = Math.atan2(0.6, 0.8)
  const flow = makeGround(root)
  const gradient = softDisk()
  const hard = new Strip(),
    leaves = new Strip(),
    lit = new Strip(),
    ao = new Contacts()
  const rockMat = new T.MeshLambertMaterial({ vertexColors: true, side: T.DoubleSide })
  const flecks = new T.TextureLoader().load(detail)
  flecks.wrapS = flecks.wrapT = T.RepeatWrapping
  const stoneMat = new T.MeshLambertMaterial({
    map: flecks,
    vertexColors: true,
    side: T.DoubleSide,
    color: new T.Color(1.65, 1.6, 1.56),
  })
  const litMat = new T.MeshBasicMaterial({ vertexColors: true, side: T.DoubleSide })
  let seed = 5941234
  function rnd(a = 0, b = 1) {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0
    return a + ((b - a) * seed) / 4294967296
  }
  function pick(palette: number[]) {
    return palette[Math.floor(rnd(0, palette.length))]
  }
  const granite = [0x697f88, 0x59707c, 0x485d69, 0x435865, 0x586e6e, 0x566776]
  const moss = [0x41733f, 0x4d8245, 0x769541, 0x557c3f]
  const fern = [0x57a53f, 0x467e37, 0x278969, 0x6aac3b, 0x2d875c]
  const flowers = [0xe476cf, 0xffaf68, 0x98baff, 0x997dff, 0xffe6ad, 0x6fd4ed]

  function boulder(s: number, t: number, w: number, h: number, z: number, green = false, y = -0.086) {
    const color = pick(granite),
      cap = pick(moss)
    const n = w > 1 ? 7 : 5,
      turn = rnd(0, tau),
      lean = rnd(-0.3, 0.3),
      tilt = rnd(-0.17, 0.17)
    const low: Point[] = [],
      rim: Point[] = [],
      top: Point[] = []
    for (let i = 0; i < n; i++) {
      const a = ((i + rnd(-0.17, 0.17)) * tau) / n + turn,
        dx = cos(a) * rnd(0.79, 1.16),
        dz = sin(a) * rnd(0.81, 1.16)
      const mid = rnd(0.7, 0.98)
      const lift = 1 + dx * tilt + rnd(-0.07, 0.06)
      low.push([s + w * dx, y, t + z * dz])
      rim.push([s + w * (dx * mid + lean * 0.8), y + h * (lift - rnd(0.09, 0.24)), t + z * dz * mid])
      top.push([s + w * (dx * mid * 0.8 + lean), y + h * lift, t + z * dz * mid * 0.8])
    }
    const crown: Point = [s + w * lean, y + h * 1.04, t]
    for (let i = 0; i < n; i++) {
      const j = (i + 1) % n,
        q = rnd(0.76, 1.15)
      const mossy = green && rnd() < 0.41
      if (w < 0.46) {
        hard.wall(low[i], rim[i], rim[j], low[j], color, 0.31 * q, q)
        hard.tri(rim[i], crown, rim[j], green ? cap : color, 0.89 * q, 1.18 * q, 0.97 * q)
        continue
      }
      hard.wall(low[i], rim[i], rim[j], low[j], color, 0.24 * q, q)
      hard.wall(rim[i], top[i], top[j], rim[j], mossy ? cap : color, 0.98 * q, 1.33 * q)
      hard.tri(top[i], crown, top[j], green ? cap : color, 1.16 * q, 1.26 * q, 1.08 * q)
    }
    if (y < 0) ao.place(s + 0.09 * h, t + 0.1 * h, w * 1.7, z * 1.65, 0.85)
  }

  // Leaf clumps with a crease along each blade. Small grasses use single triangles.
  function plant(s: number, t: number, h: number, n: number, tint: number, base = -0.02, broad = false) {
    const start = rnd(0, tau)
    for (let i = 0; i < n; i++) {
      const a = start + i * 2.4
      const r = h * rnd(0.04, 0.4),
        l = h * rnd(0.41, 1.14),
        w = h * rnd(0.042, 0.103)
      const x = cos(a),
        z = sin(a)
      const lean = (h * 1.3 - l) * (broad ? 1.12 : 0.64)
      const lo: Point = [s + r * x, base, t + r * z]
      const tip: Point = [lo[0] + x * lean + h * 0.12, base + l, lo[2] + z * lean]
      const q = rnd(0.69, 1.25)
      if (!broad) {
        leaves.tri(
          [lo[0] - z * w, base, lo[2] + x * w],
          tip,
          [lo[0] + z * w, base, lo[2] - x * w],
          tint,
          0.21,
          q * 1.85,
          0.29
        )
        continue
      }
      const m: Point = [lo[0] + x * lean * 0.51, base + l * 0.74, lo[2] + z * lean * 0.51]
      const left: Point = [m[0] - z * w * 1.7, m[1] - w, m[2] + x * w * 1.7]
      const right: Point = [m[0] + z * w * 1.7, m[1] - w, m[2] - x * w * 1.7]
      leaves.tri(lo, left, m, tint, 0.16, 0.71 * q, q)
      leaves.tri(lo, m, right, tint, 0.22, q * 1.37, 0.96 * q)
      leaves.tri(m, left, tip, tint, q, 0.77 * q, 1.3 * q)
      leaves.tri(m, tip, right, tint, q * 1.34, 1.82 * q, q)
    }
    if (base < 0) ao.place(s, t, h * 1.44, h * 1.21, 0.56)
  }

  function bloom(s: number, t: number, color: number, w: number, h: number) {
    for (let i = 0; i < 5; i++) {
      const a = (i * tau) / 5,
        x = cos(a) * w,
        z = sin(a) * w
      leaves.tri(
        [s + x - z * 0.52, h + w * 0.48, t + z + x * 0.52],
        [s, h, t],
        [s + x + z * 0.52, h + w * 0.48, t + z - x * 0.52],
        color,
        1.72,
        0.45,
        1.37
      )
    }
    leaves.tri(
      [s + w * 0.4, h + 0.03, t],
      [s - w * 0.24, h + 0.03, t - w * 0.36],
      [s - w * 0.24, h + 0.03, t + w * 0.36],
      0xffcc48,
      1.6
    )
  }

  function conifer(s: number, t: number, h: number, distant: boolean) {
    const color = pick([0x197567, 0x236b5c, 0x207262, 0x2f8062, 0x1e5856, 0x3e8355])
    const w = h * rnd(0.26, 0.39)
    const trunk = h * 0.065
    if (!distant) hard.frustum(s, t, -0.09, 0.53 * h, trunk, trunk * 0.47, 0x584336, 5)
    const tiers = distant ? 3 : 4
    for (let i = 0; i < tiers; i++) {
      const k = i / (tiers - 1),
        radius = w * (1 - 0.44 * k),
        y = h * (0.12 + k * 0.54)
      const n = distant ? 6 : 9,
        turn = rnd(0, tau)
      const tip: Point = [s + trunk * 0.64, y + h * 0.34, t - trunk * 0.63]
      const q = (0.43 + k * 0.8) * (distant ? 0.64 : 1)
      for (let j = 0; j < n; j++) {
        const a = (tau * j) / n + turn,
          b = a + tau / n
        const base = (angle: number, l: number, v: number): Point => [
          s + radius * l * cos(angle),
          y + v * radius,
          t + radius * l * sin(angle),
        ]
        const p = base(a, 0.76, 0.14),
          m = base((a + b) * 0.5, rnd(0.85, 1.12), rnd(-0.11, 0.04)),
          o = base(b, 0.76, 0.14)
        const light = q * rnd(0.8, 1.27)
        hard.tri(p, tip, m, color, 0.32 * light, 1.76 * light, light)
        hard.tri(m, tip, o, color, light, 1.4 * light, 0.39 * light)
      }
    }
    if (!distant) ao.place(s, t, w * 1.64, w * 1.58, 0.91)
  }

  function crown(s: number, t: number, y: number, w: number, h: number, color: number, light = 1) {
    const n = 7,
      turn = rnd(0, tau)
    const rim: Point[] = [],
      top: Point[] = []
    for (let i = 0; i < n; i++) {
      const a = (i * tau) / n + turn
      rim.push([s + w * cos(a) * rnd(0.81, 1.08), y + h * rnd(-0.19, 0.15), t + w * sin(a) * rnd(0.81, 1.08)])
      top.push([s + w * cos(a + 0.29) * 0.59, y + h * rnd(0.49, 0.81), t + w * sin(a + 0.29) * 0.59])
    }
    for (let i = 0; i < n; i++) {
      const j = (i + 1) % n,
        q = rnd(0.74, 1.3) * light
      hard.tri(rim[i], [s, y - h * 0.79, t], rim[j], color, 0.49 * q, 0.18 * q, 0.45 * q)
      hard.wall(rim[i], top[i], top[j], rim[j], color, 0.48 * q, q)
      hard.tri(top[i], [s, y + h, t], top[j], color, q, 1.25 * q, q)
    }
  }

  function grove(start: number, end: number, side: number) {
    for (let s = start; s < end; s += rnd(1.7, 2.9)) {
      if (abs(s) < 3.54) continue
      const t = side * rnd(10.47, 11.67),
        w = rnd(1.29, 2.46),
        height = rnd(1.07, 2.93)
      boulder(s, t, w, height, rnd(1.29, 1.91), rnd() < 0.41)
      if (rnd() < 0.48) boulder(s + 0.58, t + side * 0.31, w * 0.62, height * 0.62, 1.3, true, height * 0.57)
      for (let j = 0; j < 4; j++) {
        const r = rnd(0.25, 0.79)
        boulder(
          s + rnd(-1.04, 1.04),
          side * rnd(8.82, 9.78),
          r,
          r * rnd(0.58, 1.62),
          r * rnd(0.77, 1.38),
          rnd() < 0.36
        )
      }
      if (rnd() < 0.57) plant(s, t - side * 1.19, height * 0.53, 12, pick(fern), 0.46 * height, true)
      plant(s, t - side * 2.15, rnd(0.55, 1.11), 10, pick(fern), -0.024, true)
    }
    for (let s = start; s < end; s += rnd(1.62, 2.51)) {
      if (abs(s) < 2.57) continue
      const t = rnd(11.9, 14.4) * side
      if (rnd() < 0.56) conifer(s, t, rnd(3.43, 6.33), false)
      else {
        const h = rnd(2.5, 4.3)
        hard.frustum(s, t, -0.1, h, 0.36, 0.25, 0x563e32, 6)
        for (let i = 0; i < 5; i++) {
          const a = (i * tau) / 5
          crown(
            s + 1.16 * cos(a),
            t + 0.93 * sin(a),
            h + rnd(-1.38, -0.24),
            rnd(0.98, 1.75),
            1.26,
            pick([0x367f53, 0x276e4f, 0x3d874e, 0x248250])
          )
        }
        crown(s, t, h, 1.53, 1.41, pick([0x50964f, 0x398959, 0x659947]))
      }
    }
    for (let s = start; s < end; s += rnd(1.64, 2.41)) {
      const t = rnd(14.98, 17.53) * side
      conifer(s, t, rnd(4.25, 7.23), true)
      conifer(s + 0.68, t + side * 3.94, rnd(5.1, 7.62), true)
    }
  }

  function meadow(start: number, end: number, side: number) {
    for (let j = 0; j < 108; j++) {
      const s = rnd(start, end),
        t = side * rnd(4.14, 8.57)
      if (abs(s) < 3.81) continue
      const h = rnd(0.15, 0.55) * (abs(t) < 5 ? 0.53 : 1)
      plant(s, t, h, 9, pick(fern))
      if (j % 4 === 0) {
        const tint = pick(flowers)
        for (let i = 0; i < 6; i++)
          bloom(s + rnd(-0.33, 0.33), t + rnd(-0.25, 0.25), tint, rnd(0.048, 0.116), rnd(0.34, 0.8) * h)
      }
      if (j % 7 === 0) {
        const r = rnd(0.126, 0.4)
        boulder(s, t, r, r * 0.79, r * 0.78)
      }
    }
    for (const patch of [7.6, 20.5, 36.8, 43.7]) {
      for (const dir of [-1, 1]) {
        const mid = dir * patch
        if (mid < start || mid >= end) continue
        const t = side * (7.56 + 0.31 * sin(mid))
        ao.place(mid, t, 3.87, 1.62, 0.65)
        for (let i = 0; i < 35; i++) {
          const v = rnd(0, tau),
            k = Math.sqrt(rnd())
          const s = mid + cos(v) * k * 2.27
          plant(
            s,
            t + k * sin(v) * 0.77,
            rnd(0.74, 1.31) - k * 0.29,
            17,
            pick([0x89b648, 0x66ac4b, 0x4f9846, 0x489c63])
          )
        }
      }
    }
  }

  const bronze = 0xad7339,
    pale = 0xffdb89,
    slate = 0x465b68,
    basalt = 0x243849
  const glows: T.Sprite[] = []
  function lantern(s: number, t: number) {
    const y = 2.16
    hard.frustum(s, t, -0.09, 0.32, 1.08, 0.96, slate)
    hard.frustum(s, t, 0.32, 0.49, 0.97, 0.94, bronze)
    hard.frustum(s, t, 0.49, 1.46, 0.86, 0.54, basalt)
    hard.frustum(s, t, 1.46, 1.56, 0.54, 0.67, bronze)
    hard.frustum(s, t, 1.56, 1.95, 0.57, 0.88, slate)
    hard.frustum(s, t, 1.95, 2.1, 0.89, 0.95, bronze)
    hard.frustum(s, t, 2.1, y, 0.94, 0.87, basalt)
    lit.frustum(s, t, y, 2.32, 0.68, 0.44, 0xff8429)
    for (let i = 0; i < 5; i++) {
      const a = (i * tau) / 5,
        x = s + 0.32 * cos(a),
        z = t + 0.32 * sin(a)
      lit.frustum(x, z, y + 0.03, rnd(2.62, 3.05), 0.28, 0, 0xffab29, 5)
    }
    lit.frustum(s, t, y + 0.09, 2.44, 0.37, 0.31, 0xffffbd, 6)
    lit.frustum(s, t, 2.44, 3.39, 0.31, 0, 0xffde55, 6)
    const glow = new T.Sprite(
      new T.SpriteMaterial({
        map: gradient,
        blending: T.AdditiveBlending,
        depthWrite: false,
        color: 0xff7c1d,
      })
    )
    glow.scale.setScalar(4.1)
    glow.position.set(s, 2.66, t)
    root.add(glow)
    glows.push(glow)
    ao.place(s, t, 1.72, 1.72, 0.92)
  }

  function banner(s: number, t: number) {
    const dark = s < 0 ? 0x113778 : 0x912136,
      bright = s < 0 ? 0x148ede : 0xed3a36
    hard.frustum(s, t, -0.12, 1.44, 0.69, 0.36, slate, 6)
    hard.frustum(s, t, 1.44, 4.35, 0.098, 0.065, bronze, 6)
    hard.frustum(s, t, 4.35, 4.91, 0.13, 0, pale, 5)
    // Let the pennant fall toward the lane, with a folded cloth silhouette.
    const facing = (u: number, v: number, z = -0.26): Point => [
      s + 0.79 * u + 0.57 * (z + 0.145 * sin(5 * u + 0.44 * v)),
      4.27 - v + 0.13 * sin(3 * u),
      t + 0.6 * u - 0.8 * (z + 0.145 * sin(5 * u + 0.44 * v)),
    ]
    for (let i = -4; i < 4; i++) {
      const x = i * 0.225,
        X = x + 0.225
      const fall = (d: number) => 2.04 - abs(d) * 0.8
      const q = 1 + 0.38 * sin(i * 1.6)
      const band = (l: number, r: number, c: number) =>
        hard.wall(
          facing(x, fall(x) * l),
          facing(x, fall(x) * r),
          facing(X, fall(X) * r),
          facing(X, fall(X) * l),
          c,
          q,
          q * 0.69
        )
      band(0, 0.06, bronze)
      band(0.06, 0.88, i === -4 || i === 3 ? dark : bright)
      band(0.88, 0.94, pale)
      band(0.94, 1, dark)
    }
    const p = (u: number, v: number) => facing(u, v, -0.41)
    lit.tri(p(0, 0.22), p(-0.36, 0.71), p(0, 1.48), pale)
    lit.tri(p(0, 0.22), p(0.36, 0.71), p(0, 1.48), bronze)
    lit.tri(facing(-0.103, 0.69, -0.47), facing(0.103, 0.69, -0.47), facing(0, 1.19, -0.47), dark)
  }

  function bridge(side: number) {
    for (let i = -4; i <= 4; i++) {
      const s = i * 0.86,
        t = side * 4.12,
        h = rnd(0.066, 0.14)
      const p = (u: number, v: number, y: number): Point => [s + u, y, t + v]
      const w = 0.413,
        z = 0.235
      const color = pick([0x657783, 0x899691, 0x7f9193])
      hard.wall(p(-w, -z, h), p(-w, z, h), p(w, z, h), p(w, -z, h), color)
      if (i % 2 === 0) {
        hard.wall(
          p(-0.245, 0, h + 0.006),
          p(0, 0.162, h + 0.006),
          p(0.245, 0, h + 0.006),
          p(0, -0.162, h + 0.006),
          bronze
        )
        hard.wall(
          p(-0.158, 0, h + 0.01),
          p(0, 0.096, h + 0.01),
          p(0.158, 0, h + 0.01),
          p(0, -0.096, h + 0.01),
          pale
        )
      }
      if (abs(i) === 4) {
        hard.frustum(s, t, -0.03, 0.22, 0.46, 0.39, slate)
        hard.frustum(s, t, 0.22, 0.285, 0.37, 0.31, bronze)
        hard.frustum(s, t, 0.285, 0.332, 0.31, 0.25, basalt)
        lit.frustum(s, t, 0.332, 0.38, 0.16, 0.13, s > 0 ? 0xff684e : 0x47dcff)
      }
      for (const sign of [-1, 1]) {
        hard.wall(p(-w, z * sign, -0.04), p(-w, z * sign, h), p(w, z * sign, h), p(w, z * sign, -0.04), slate)
        hard.wall(
          p(-w, z * 0.79 * sign, h + 0.003),
          p(-w, z * 0.91 * sign, h + 0.003),
          p(w, z * 0.91 * sign, h + 0.003),
          p(w, z * 0.79 * sign, h + 0.003),
          bronze
        )
      }
    }
    // A rocky break at the end of the stream and some pools of water lilies.
    for (let i = 0; i < 11; i++) {
      const r = rnd(0.53, 1.52)
      boulder(rnd(-2.87, 2.87), side * rnd(10.49, 11.67), r, r * rnd(0.47, 1.24), r * 0.86, true)
    }
    for (const dir of [-1, 1]) {
      for (let j = 0; j < 20; j++) {
        const s = dir * rnd(3.21, 4.24),
          t = side * rnd(4.59, 9.79),
          r = rnd(0.15, 0.43)
        boulder(s, t, r, r * 0.79, r * 0.89, rnd() < 0.48)
        plant(s, t, rnd(0.24, 0.63), 9, pick(fern))
      }
      for (let j = 0; j < 13; j++) {
        const s = dir * rnd(1.71, 2.85),
          t = side * rnd(5.3, 9.49),
          r = rnd(0.09, 0.27),
          a = rnd(0, tau)
        for (let i = 0; i < 8; i++) {
          const p = (angle: number): Point => [s + r * cos(angle), 0.019, t + r * sin(angle)]
          leaves.tri(p(a + i * 0.69), [s, 0.005, t], p(a + (i + 1) * 0.69), 0x579f47, 1.06, 0.51, 1.22)
        }
        if (j % 5 === 0) bloom(s, t, 0xff96c2, 0.16, 0.038)
        ao.place(s, t, r * 1.46, r * 1.46, 0.53)
      }
      lantern(dir * 3.22, side * 9.39)
    }
  }

  for (const side of [-1, 1]) {
    bridge(side)
    for (const dir of [-1, 1]) {
      banner(dir * 13.4, side * 9.42)
      banner(dir * 31.7, side * 9.42)
      hard.build(root, stoneMat, true)
      for (let i = 0; i < 12; i++) {
        const t = rnd(0, 10.8) * side
        boulder(dir * rnd(53.46, 55.7), t, rnd(1.2, 2.16), rnd(1.22, 3.05), rnd(0.87, 2.0), rnd() < 0.59)
        conifer(dir * rnd(55.42, 57.4), t, rnd(3.2, 6.6), false)
        conifer(dir * rnd(58, 61), t, rnd(4.3, 7.3), true)
      }
      hard.build(root, stoneMat, true)
    }
  }
  lit.build(root, litMat, false)
  for (let i = -3; i < 3; i++) {
    for (const side of [-1, 1]) {
      grove(18 * i, 18 * i + 18, side)
      meadow(18 * i, 18 * i + 18, side)
      hard.build(root, stoneMat, true)
      leaves.build(root, rockMat, false)
    }
  }
  ao.build(root, gradient)
  // Embers and wisps use a shared point buffer. Position and color follow a
  // continuous phase so that the resets happen at zero brightness.
  const sparks = new T.BufferGeometry()
  const embers = 8 * glows.length
  const motes = Array.from({ length: embers + 96 }, (_, i) => {
    const flame = i < embers ? glows[i % glows.length].position : null
    return {
      s: flame?.x ?? rnd(-50, 50),
      t: flame?.z ?? (i % 2 ? 1 : -1) * rnd(7.7, 11.3),
      phase: rnd(),
      rate: flame ? rnd(0.45, 0.92) : rnd(0.12, 0.25),
    }
  })
  const pos = new T.BufferAttribute(new Float32Array(motes.length * 3), 3)
  const tint = new T.BufferAttribute(new Float32Array(motes.length * 3), 3)
  sparks.setAttribute('position', pos)
  sparks.setAttribute('color', tint)
  const lights = new T.Points(
    sparks,
    new T.PointsMaterial({
      size: 5,
      map: gradient,
      sizeAttenuation: false,
      vertexColors: true,
      transparent: true,
      blending: T.AdditiveBlending,
      depthWrite: false,
    })
  )
  lights.frustumCulled = false
  root.add(lights)
  function flicker(time: number) {
    for (let i = 0; i < motes.length; i++) {
      const { s, t, phase, rate } = motes[i]
      const f = (phase + time * rate) % 1.0,
        alpha = sin(f * PI)
      if (i < embers) {
        pos.setXYZ(
          i,
          s + 0.31 * cos(i + 6 * f) + 0.36 * f,
          2.77 + 2.03 * f,
          t + 0.22 * sin(42 * phase - 5 * f)
        )
        tint.setXYZ(i, alpha, alpha * 0.4, alpha * 0.012)
      } else {
        pos.setXYZ(i, s + cos(i + f * 7), 1.5 + f * 0.79, t + sin(i + 5 * f))
        tint.setXYZ(i, alpha * 0.41, alpha * 0.56, alpha * 0.054)
      }
    }
    pos.needsUpdate = tint.needsUpdate = true
  }

  return {
    root,
    animate(time: number) {
      flow.value = time
      flicker(time)
      glows.forEach((g, i) => {
        const x = time + i * 17
        g.material.opacity = 0.68 + 0.12 * sin(x * 9) + 0.09 * sin(x * 21)
        g.scale.setScalar(4.17 + 0.28 * sin(x * 13))
      })
    },
  }
}
