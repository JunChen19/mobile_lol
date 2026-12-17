import * as THREE from 'three'
import type { Hero, Team } from './contract'

type Kind = Hero | 'melee' | 'ranged'
type P = [number, number, number]
type Ring = [y: number, width: number, depth: number, x?: number, z?: number]

const ink = 0x101930,
  leather = 0x3e2530,
  bronze = 0x93511e,
  gold = 0xffb636,
  pale = 0xffe6a1,
  steel = 0x586884,
  silver = 0xc6e2fc,
  skin = 0xffc399
const colors = [
  {
    black: 0x101b47,
    dark: 0x163483,
    mid: 0x175acf,
    light: 0x239fff,
    edge: 0x50e4ff,
    magic: 0x10deff,
    hot: 0xe9ffff,
  },
  {
    black: 0x371329,
    dark: 0x8c1126,
    mid: 0xd1192c,
    light: 0xff3635,
    edge: 0xff9652,
    magic: 0xff4928,
    hot: 0xffe095,
  },
]
type Palette = (typeof colors)[number]

const armor = new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide, flatShading: true })
const energy = new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.DoubleSide, toneMapped: false })
const glow = new THREE.MeshBasicMaterial({
  vertexColors: true,
  transparent: true,
  depthWrite: false,
  opacity: 0.72,
  blending: THREE.AdditiveBlending,
  toneMapped: false,
  side: THREE.DoubleSide,
  forceSinglePass: true,
})

// Bake all facets of a rigid part into a single draw per material.
class Facets {
  xyz: number[] = []
  rgb: number[] = []
  triangle(c: number, a: P, b: P, d: P) {
    const { r, g, b: blue } = new THREE.Color(c)
    this.xyz.push(...a, ...b, ...d)
    this.rgb.push(r, g, blue, r, g, blue, r, g, blue)
  }
  quad(c: number, a: P, b: P, d: P, e: P) {
    this.triangle(c, a, b, d)
    this.triangle(c, a, d, e)
  }
  fade(c: number, a: P, b: P, outerB: P, outerA: P) {
    const color = new THREE.Color(c).toArray()
    // Interpolate alpha in screen space; the color attributes are linear RGB.
    const vertex = (from: P, to: P, t: number) => {
      for (let i = 0; i < 3; i++) this.xyz.push(from[i] + (to[i] - from[i]) * t)
      this.rgb.push(...color, (1 - t) ** 2)
    }
    for (let i = 0; i < 4; i++) {
      const start = i / 4,
        end = (i + 1) / 4
      vertex(a, outerA, start)
      vertex(b, outerB, start)
      vertex(b, outerB, end)
      vertex(a, outerA, start)
      vertex(b, outerB, end)
      vertex(a, outerA, end)
    }
  }
  // Polygonal cross-sections with a separate color for each step of the profile.
  loft(rings: Ring[], shades: number[], n = 8) {
    const layers = rings.map(([y, w, d, x = 0, z = 0]) =>
      Array.from({ length: n }, (_, i): P => {
        const t = (i * Math.PI * 2) / n
        return [x + w * Math.sin(t), y, z + d * Math.cos(t)]
      })
    )
    for (let j = 1; j < layers.length; j++) {
      const a = layers[j - 1],
        b = layers[j]
      for (let i = 0; i < n; i++) {
        const k = (i + 1) % n
        const c = shades[j - 1] ?? shades[0]
        if (rings[j - 1][1]) this.triangle(c, a[i], a[k], b[k])
        if (rings[j][1]) this.triangle(c, a[i], b[k], b[i])
      }
    }
    for (let i = 1; i < n - 1; i++) {
      const last = layers.length - 1
      if (rings[0][1]) this.triangle(shades[0], layers[0][0], layers[0][i + 1], layers[0][i])
      if (rings[last][1])
        this.triangle(shades[last - 1], layers[last][0], layers[last][i], layers[last][i + 1])
    }
  }
  rod(c: number, a: P, b: P, r: number, end = r, n = 6) {
    const axis = new THREE.Vector3(b[0] - a[0], b[1] - a[1], b[2] - a[2]).normalize()
    const u = new THREE.Vector3(0, 1, 0)
    if (Math.abs(axis.y) > 0.96) u.set(0, 0, 1)
    u.cross(axis).normalize()
    const v = new THREE.Vector3().crossVectors(axis, u)
    const ring = (p: P, radius: number) =>
      Array.from({ length: n }, (_, i): P => {
        const t = (i * Math.PI * 2) / n
        return new THREE.Vector3(...p)
          .addScaledVector(u, radius * Math.cos(t))
          .addScaledVector(v, radius * Math.sin(t))
          .toArray()
      })
    const start = ring(a, r),
      finish = ring(b, end)
    for (let i = 0; i < n; i++) {
      const j = (i + 1) % n
      this.triangle(c, start[i], start[j], finish[j])
      if (end) this.triangle(c, start[i], finish[j], finish[i])
    }
    for (let i = 1; i < n - 1; i++) {
      this.triangle(c, start[0], start[i + 1], start[i])
      if (end) this.triangle(c, finish[0], finish[i], finish[i + 1])
    }
  }
  jewel(c: number, x: number, y: number, z: number, w: number, h = w, d = w) {
    this.loft(
      [
        [y - h, 0, 0, x, z],
        [y, w, d, x, z],
        [y + h, 0, 0, x, z],
      ],
      [c, c],
      4
    )
  }
  bake(parent: THREE.Group, material: THREE.Material, pivot?: P) {
    if (!this.xyz.length) return
    const g = new THREE.BufferGeometry()
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.xyz, 3))
    g.setAttribute('color', new THREE.Float32BufferAttribute(this.rgb, material === glow ? 4 : 3))
    if (material === armor) g.computeVertexNormals()
    if (pivot) g.translate(-pivot[0], -pivot[1], -pivot[2])
    const mesh = new THREE.Mesh(g, material)
    mesh.castShadow = material === armor
    mesh.receiveShadow = material === armor
    parent.add(mesh)
  }
}

class Part extends Facets {
  light = new Facets()
  halo = new Facets()
  build(pivot?: P) {
    const group = new THREE.Group()
    this.bake(group, armor, pivot)
    this.light.bake(group, energy, pivot)
    this.halo.bake(group, glow, pivot)
    return group
  }
}

function face(p: Part, hair: number) {
  p.loft(
    [
      [1.79, 0.11, 0.11, 0, 0.22],
      [1.94, 0.265, 0.255, 0, 0.16],
      [2.12, 0.28, 0.255, 0, 0.135],
      [2.23, 0.17, 0.16, 0, 0.115],
    ],
    [skin, skin, skin]
  )
  for (const s of [-1, 1]) {
    p.rod(ink, [s * 0.05, 2.007, 0.413], [s * 0.202, 2.046, 0.341], 0.018, 0.027, 4)
    p.rod(0x297488, [s * 0.12, 1.936, 0.382], [s * 0.124, 1.998, 0.384], 0.022, 0.03, 4)
    p.rod(hair, [s * 0.23, 2.14, 0.255], [s * 0.28, 1.85, 0.244], 0.105, 0, 5)
  }
}

function swordsman(p: Part, c: Palette, blue: boolean) {
  if (blue) {
    // Layered, windswept silver hair, with a cool shadow at the nape.
    face(p, silver)
    p.loft(
      [
        [1.84, 0.21, 0.23, 0, 0.03],
        [2.06, 0.36, 0.33, 0, 0.056],
        [2.27, 0.33, 0.31, 0, 0.085],
        [2.395, 0.16, 0.17, 0, 0.03],
      ],
      [0x789bc7, 0xb7d8f6, 0xf6fdff]
    )
    for (const s of [-1, 1]) {
      p.rod(0x9bc3e6, [s * 0.14, 2.04, -0.01], [s * 0.35, 1.95, -0.41], 0.195, 0, 5)
      p.rod(0xd0ebff, [s * 0.22, 2.17, 0.085], [s * 0.44, 2.23, -0.315], 0.172, 0, 5)
      p.rod(0xe2f3ff, [s * 0.14, 2.29, 0.135], [s * 0.31, 2.44, -0.308], 0.168, 0, 5)
      p.rod(0xf6fdff, [s * 0.165, 2.26, 0.24], [s * 0.245, 2.03, 0.407], 0.135, 0, 5)
    }
    p.rod(0xbfd9f9, [0.015, 2.16, -0.125], [-0.12, 2.195, -0.572], 0.218, 0, 5)
    p.rod(0xecfcff, [0.032, 2.29, 0.028], [-0.095, 2.474, -0.413], 0.187, 0, 5)
    p.rod(0xffffff, [0.095, 2.295, 0.239], [-0.115, 1.99, 0.445], 0.155, 0, 5)
    p.rod(0xffffff, [-0.068, 2.34, 0.154], [0.102, 2.55, -0.202], 0.123, 0, 5)
  } else {
    p.loft(
      [
        [1.785, 0.21, 0.24, 0, 0.16],
        [1.95, 0.31, 0.32, 0, 0.12],
        [2.13, 0.345, 0.33, 0, 0.1],
        [2.24, 0.357, 0.351, 0, 0.082],
        [2.41, 0.2, 0.24, 0, 0.054],
        [2.49, 0.045, 0.093, 0, 0.035],
      ],
      [steel, ink, bronze, 0x443545, ink]
    )
    for (const s of [-1, 1]) {
      p.rod(steel, [s * 0.265, 2.174, 0.032], [s * 0.496, 2.226, -0.093], 0.18, 0.143)
      p.rod(0x331937, [s * 0.496, 2.226, -0.093], [s * 0.628, 2.422, -0.158], 0.153, 0.103)
      p.rod(0x5e3453, [s * 0.628, 2.422, -0.158], [s * 0.673, 2.53, -0.093], 0.104, 0.081)
      p.rod(ink, [s * 0.673, 2.53, -0.093], [s * 0.565, 2.762, 0.135], 0.085, 0)
      p.light.rod(c.magic, [s * 0.034, 2.015, 0.481], [s * 0.253, 2.083, 0.346], 0.046, 0.039)
      p.rod(steel, [s * 0.03, 2.107, 0.464], [s * 0.31, 2.185, 0.239], 0.045, 0.04)
    }
    p.rod(steel, [0, 1.84, 0.438], [0, 2.153, 0.432], 0.035, 0.066, 4)
    p.light.rod(c.magic, [0, 1.84, 0.478], [0, 2.04, 0.499], 0.011, 0.029, 4)
    p.rod(c.mid, [0, 2.35, 0.17], [0, 2.58, -0.38], 0.14, 0)
    p.light.jewel(c.magic, 0, 2.227, 0.449, 0.076, 0.139, 0.058)
  }
  for (const s of [-1, 1]) {
    // Overlapping beveled pauldrons.
    const x = s * 0.565
    p.loft(
      [
        [1.367, 0.245, 0.242, x, 0.045],
        [1.49, 0.362, 0.344, x, 0.045],
        [1.55, 0.364, 0.35, x, 0.045],
        [1.737, 0.292, 0.307, x, 0.038],
        [1.784, 0.271, 0.283, x, 0.033],
        [1.909, 0.093, 0.132, x, 0.007],
      ],
      [c.black, gold, blue ? c.dark : ink, gold, blue ? steel : 0x68474c],
      6
    )
    p.rod(bronze, [x, 1.767, 0.025], [s * 0.91, 1.812, -0.156], 0.161, 0, 5)
    p.rod(gold, [x, 1.827, 0.047], [s * 0.91, 1.844, -0.159], 0.115, 0, 5)
    p.light.jewel(c.magic, x, 1.878, 0.053, 0.098, 0.079, 0.153)
  }
}

function ranger(p: Part, c: Palette, blue: boolean) {
  const hair = blue ? 0x027679 : 0xb51b1c,
    shine = blue ? 0x20c7b1 : 0xf84430
  face(p, hair)
  p.loft(
    [
      [1.809, 0.269, 0.274, 0, 0.015],
      [2.045, 0.327, 0.326, 0, 0.037],
      [2.276, 0.309, 0.301, 0, 0.073],
      [2.372, 0.164, 0.173, 0, -0.061],
    ],
    [c.black, hair, hair]
  )
  // Tied hair and feathered crown above the quiver.
  p.rod(gold, [0, 2.214, -0.155], [0, 2.273, -0.29], 0.134, 0.148, 7)
  p.rod(shine, [0, 2.294, -0.248], [-0.16, 2.324, -0.564], 0.14, 0.239)
  p.rod(hair, [-0.16, 2.324, -0.564], [-0.315, 1.963, -0.926], 0.239, 0.136)
  p.rod(shine, [-0.315, 1.963, -0.926], [-0.233, 1.686, -1.318], 0.138, 0, 5)
  p.rod(hair, [-0.166, 2.345, -0.505], [-0.026, 1.858, -1.021], 0.162, 0, 5)
  p.rod(shine, [0.081, 2.296, 0.166], [-0.278, 2.056, 0.325], 0.14, 0, 5)
  p.rod(gold, [0.043, 2.124, 0.421], [-0.111, 2.16, 0.393], 0.073, 0.023, 4)
  p.light.jewel(blue ? 0x36ffab : 0xff9d14, 0, 2.133, 0.466, 0.044, 0.075, 0.039)
  for (const s of [-1, 1]) {
    p.rod(skin, [s * 0.254, 1.991, 0.105], [s * 0.501, 2.122, -0.119], 0.079, 0, 5)
    p.rod(gold, [s * 0.295, 2.175, 0.226], [0, 2.119, 0.433], 0.035, 0.029)
    p.rod(shine, [s * 0.21, 2.201, 0.248], [s * 0.35, 1.472, 0.297], 0.094, 0)
    p.rod(gold, [s * 0.253, 2.111, 0.128], [s * 0.51, 2.328, -0.184], 0.083, 0, 5)
    p.rod(gold, [s * 0.32, 1.533, 0.016], [s * 0.67, 1.536, 0.062], 0.227, 0.145)
    p.rod(hair, [s * 0.358, 1.592, 0.016], [s * 0.716, 1.664, 0.025], 0.231, 0.073)
  }
  p.rod(leather, [0.039, 0.924, -0.272], [0.45, 1.765, -0.34], 0.113, 0.149)
  p.rod(gold, [0.432, 1.723, -0.337], [0.463, 1.802, -0.344], 0.153)
  for (const s of [-1, 0, 1]) {
    const x = 0.442 + s * 0.084
    p.rod(ink, [x, 1.75, -0.345], [x + 0.151 + s * 0.044, 2.062, -0.35], 0.018)
    p.rod(c.light, [x + 0.1 + s * 0.04, 1.956, -0.35], [x + 0.185 + s * 0.052, 2.14, -0.35], 0.026, 0.061, 4)
  }
}

function mystic(p: Part, c: Palette, blue: boolean) {
  const hair = blue ? 0x6631b4 : 0xd11963,
    shine = blue ? 0xa476fd : 0xff679d,
    trim = blue ? silver : gold
  face(p, hair)
  p.loft(
    [
      [1.264, 0.309, 0.151, 0, -0.374],
      [1.759, 0.378, 0.235, 0, -0.189],
      [2.117, 0.343, 0.337, 0, 0.053],
      [2.28, 0.302, 0.303, 0, 0.052],
      [2.409, 0.141, 0.151, 0, 0.048],
    ],
    [hair, hair, hair, hair]
  )
  for (const s of [-1, 1]) {
    p.rod(shine, [s * 0.201, 2.198, 0.219], [s * 0.269, 1.482, 0.346], 0.119, 0.038, 5)
    p.rod(shine, [s * 0.147, 2.253, 0.041], [s * 0.41, 1.688, -0.423], 0.187, 0, 5)
    p.rod(hair, [s * 0.209, 2.076, -0.104], [s * 0.398, 1.346, -0.9], 0.191, 0, 5)
    p.rod(trim, [0, 2.128, 0.414], [s * 0.307, 2.139, 0.165], 0.038)
    p.rod(trim, [s * 0.227, 2.114, 0.149], [s * 0.499, 2.324, -0.129], 0.097, 0, 5)
    p.rod(trim, [s * 0.054, 2.205, 0.395], [s * 0.228, 2.391, 0.321], 0.057, 0.05, 5)
    p.rod(trim, [s * 0.228, 2.391, 0.321], [s * 0.217, 2.538, 0.215], 0.049, 0, 5)
    p.rod(c.dark, [s * 0.316, 1.542, 0.033], [s * 0.61, 1.535, 0.015], 0.207, 0.167)
    p.rod(gold, [s * 0.322, 1.597, -0.019], [s * 0.715, 1.75, -0.139], 0.169, 0, 5)
  }
  p.light.jewel(blue ? 0xe9c1ff : 0xff639a, 0, 2.178, 0.417, 0.086, 0.129, 0.054)
  p.rod(shine, [0, 2.26, 0.029], [0.082, 1.507, -0.963], 0.174, 0, 5)
}

function heroBody(kind: Hero, c: Palette, blue: boolean) {
  const p = new Part(),
    blade = kind === 'blade'
  const plate = blade ? steel : c.mid,
    w = blade ? 0.51 : 0.41
  p.loft(
    [
      [0.678, 0.498, 0.387, 0, -0.056],
      [0.727, 0.492, 0.378, 0, -0.054],
      [0.975, 0.348, 0.318],
      [1.136, 0.318, 0.261],
      [1.24, 0.364, 0.289],
      [1.544, w, 0.36],
      [1.653, 0.376, 0.32],
    ],
    [gold, c.dark, ink, c.black, plate, c.black]
  )
  p.loft(
    [
      [0.953, 0.374, 0.313],
      [1.028, 0.376, 0.316],
      [1.077, 0.364, 0.309],
    ],
    [leather, gold]
  )
  p.jewel(gold, 0, 1.018, 0.323, 0.127, 0.117, 0.052)
  for (const s of [-1, 1]) {
    p.rod(gold, [s * 0.388, 1.548, 0.147], [0, 1.296, 0.333], 0.063, 0.041, 4)
    p.rod(c.black, [s * 0.268, 0.955, 0.008], [s * 0.432, 0.677, -0.098], 0.157, 0.19)
    p.rod(gold, [s * 0.403, 0.72, -0.083], [s * 0.434, 0.665, -0.098], 0.193, 0.181)
  }
  if (kind === 'blade') swordsman(p, c, blue)
  if (kind === 'bow') ranger(p, c, blue)
  if (kind === 'mage') mystic(p, c, blue)
  // High scarf collar, clasp and free arm.
  p.loft(
    [
      [1.568, 0.318, 0.327, 0, 0.058],
      [1.686, 0.455, 0.438, 0, 0.048],
      [1.798, 0.395, 0.393, 0, 0.048],
      [1.866, 0.366, 0.338, 0, 0.05],
    ],
    [c.dark, c.mid, c.light]
  )
  p.jewel(gold, 0, 1.613, 0.447, 0.113, 0.148, 0.055)
  p.light.jewel(c.magic, 0, 1.613, 0.495, 0.061, 0.101, 0.027)
  const elbow: P = [blade ? 0.8 : 0.59, 1.126, -0.035]
  const hand: P = kind === 'bow' ? [0.136, 1.461, 0.57] : [blade ? 0.863 : 0.71, 1.08, 0.389]
  p.rod(ink, [blade ? 0.595 : 0.445, 1.539, 0.012], elbow, 0.179, 0.137)
  p.rod(gold, elbow, hand, 0.184, 0.131)
  p.rod(plate, elbow, [hand[0], hand[1], hand[2] - 0.059], 0.195, 0.132)
  p.rod(ink, hand, [hand[0], hand[1] - 0.036, hand[2] + 0.16], 0.14, 0.113)
  if (kind === 'mage') p.light.jewel(c.edge, hand[0], hand[1] + 0.213, hand[2], 0.109, 0.185, 0.109)
  return p.build()
}

function leg(c: Palette, side: number, hero: boolean) {
  const p = new Part()
  const x = side * 0.139,
    z = side * 0.132
  p.rod(ink, [0, 0, 0], [x, -0.477, z + 0.07], 0.198, 0.155)
  p.loft(
    [
      [-0.955, 0.177, 0.297, x, z + 0.067],
      [-0.83, 0.183, 0.264, x, z + 0.108],
      [-0.742, 0.138, 0.141, x, z],
      [-0.475, 0.186, 0.177, x, z + 0.061],
      [-0.412, 0.186, 0.17, x, z + 0.068],
    ],
    [ink, c.black, hero ? steel : c.dark, hero ? gold : c.dark],
    6
  )
  if (hero) p.jewel(gold, x, -0.485, z + 0.225, 0.118, 0.15, 0.043)
  return p.build()
}

// Three tapered panels. Each side varies in length for an asymmetric silhouette.
function mantle(kind: Hero, c: Palette) {
  const p = new Part()
  const blade = kind === 'blade',
    mage = kind === 'mage'
  const length = blade ? 1.64 : mage ? 0.956 : 1.174
  const anchor = (j: number, t: number): P => {
    const k = j / 3
    const hem = 1 - 0.32 * Math.abs(k) + (j % 2 === 0 ? 0.025 : -0.062)
    const y =
      -0.125 - t * (mage ? 1.29 : 0.84) + t * t * 0.12 + Math.abs(k) * 0.058 + (j % 2 === 0 ? 0.048 : -0.012)
    return [k * (0.343 + t * 0.42) + t * t * 0.215, y, -0.18 - t * length * hem]
  }
  for (let j = -3; j < 3; j++) {
    for (const [a, b, col] of [
      [0, 0.58, j % 2 === 0 ? c.mid : c.dark],
      [0.58, 0.85, j % 2 === 0 ? c.light : c.mid],
      [0.85, 0.916, gold],
      [0.916, 1, c.mid],
    ]) {
      p.quad(col, anchor(j, a), anchor(j + 1, a), anchor(j + 1, b), anchor(j, b))
    }
  }
  if (blade) {
    for (const s of [-1, 1]) {
      const x = s * 0.171
      p.quad(
        c.light,
        [x, -0.048, -0.255],
        [x + s * 0.246, -0.05, -0.228],
        [x + s * 0.609, -0.217, -1.167],
        [x + s * 0.349, -0.203, -1.236]
      )
      p.quad(
        c.mid,
        [x + s * 0.349, -0.203, -1.236],
        [x + s * 0.609, -0.217, -1.167],
        [x + s * 0.694, -0.271, -1.635],
        [x + s * 0.487, -0.254, -1.78]
      )
      p.triangle(
        c.light,
        [x + s * 0.487, -0.254, -1.78],
        [x + s * 0.694, -0.271, -1.635],
        [x + s * 0.537, -0.176, -2.059]
      )
    }
  }
  // Sine and cosine blend shapes send a travelling fold towards the hem.
  // Each actor has its own weights, while sharing the same two displacement fields.
  const cloth = p.build(),
    mesh = cloth.children[0] as THREE.Mesh
  const geo = mesh.geometry,
    positions = geo.getAttribute('position')
  geo.morphTargetsRelative = true
  geo.morphAttributes.position = [0, Math.PI / 2].map((phase) => {
    const shifts: number[] = []
    for (let i = 0; i < positions.count; i++) {
      const x = positions.getX(i),
        depth = -positions.getZ(i)
      const angle = depth * 4.3 + x * 1.6 + phase,
        amount = Math.max(0, depth - 0.22)
      shifts.push(
        0.074 * amount * Math.cos(angle),
        0.126 * amount * Math.sin(angle),
        0.034 * amount * Math.cos(angle)
      )
    }
    return new THREE.Float32BufferAttribute(shifts, 3)
  })
  mesh.updateMorphTargets()
  return cloth
}

function minionBody(c: Palette, melee: boolean) {
  const p = new Part()
  p.loft(
    [
      [0.708, 0.544, 0.477],
      [0.835, 0.529, 0.446],
      [1.04, 0.421, 0.357],
      [1.396, 0.602, 0.482],
      [1.604, 0.457, 0.408],
    ],
    [gold, c.mid, c.dark, c.mid],
    6
  )
  p.loft(
    [
      [1.373, 0.412, 0.398, 0, 0.117],
      [1.723, 0.483, 0.489, 0, 0.161],
      [1.996, 0.475, 0.449, 0, 0.152],
    ],
    [ink, ink],
    6
  )
  if (melee) {
    p.loft(
      [
        [1.822, 0.587, 0.569, 0, 0.106],
        [1.925, 0.599, 0.579, 0, 0.106],
        [2.12, 0.526, 0.511, 0, 0.095],
        [2.31, 0.27, 0.325, 0, 0.08],
        [2.349, 0.078, 0.099, 0, 0.064],
      ],
      [gold, steel, silver, steel],
      8
    )
    p.rod(gold, [0, 1.563, 0.614], [0, 2.184, 0.568], 0.056, 0.088, 4)
    p.rod(c.mid, [0, 2.18, 0.288], [0, 2.497, 0.065], 0.142, 0.164, 5)
    p.rod(c.light, [0, 2.48, 0.073], [0, 2.402, -0.61], 0.177, 0.075, 5)
    p.rod(c.mid, [0, 2.429, -0.504], [0, 2.037, -0.669], 0.12, 0, 5)
    // Shield faces slightly outwards.
    p.rod(ink, [0.436, 1.379, 0.023], [0.549, 1.217, 0.365], 0.201)
    p.rod(bronze, [0.546, 1.13, 0.296], [0.667, 1.13, 0.571], 0.507, 0.531, 8)
    p.rod(gold, [0.665, 1.13, 0.567], [0.696, 1.13, 0.634], 0.516, 0.488, 8)
    p.rod(c.mid, [0.696, 1.13, 0.634], [0.745, 1.13, 0.751], 0.434, 0.372, 8)
    p.rod(pale, [0.745, 1.13, 0.751], [0.795, 1.13, 0.855], 0.202, 0.162, 4)
  } else {
    p.loft(
      [
        [1.46, 0.591, 0.399, 0, -0.035],
        [1.805, 0.616, 0.539, 0, 0.023],
        [2.108, 0.516, 0.505, 0, 0.038],
        [2.361, 0.336, 0.362, 0, -0.044],
        [2.483, 0.219, 0.235, 0, -0.196],
        [2.53, 0, 0, 0, -0.617],
      ],
      [c.dark, c.mid, c.light, gold, c.mid]
    )
    for (const s of [-1, 1]) {
      p.rod(c.mid, [s * 0.407, 1.498, 0.021], [s * 0.505, 1.168, 0.346], 0.241, 0.198, 5)
      p.rod(gold, [s * 0.344, 1.653, 0.454], [s * 0.355, 1.941, 0.439], 0.043, 0.051, 4)
      p.rod(gold, [s * 0.355, 1.941, 0.439], [0, 2.055, 0.621], 0.052, 0.051, 4)
    }
  }
  for (const s of [-1, 1]) {
    p.light.rod(c.edge, [s * 0.131, 1.645, 0.647], [s * 0.186, 1.759, 0.59], 0.047, 0.062, 5)
  }
  return p.build()
}

function sword(p: Part, c: Palette, blue: boolean) {
  // The blade is a faceted diamond section, banked to catch the overhead light.
  const at = (d: number, x = 0, h = 0): P => [
    -0.942 - 0.176 * d + 0.962 * x - 0.182 * h,
    1.135 + 0.184 * d + 0.223 * x + 0.951 * h,
    0.782 + 0.964 * d + 0.138 * x - 0.211 * h,
  ]
  p.rod(leather, at(-0.784), at(0), 0.064)
  p.rod(gold, at(-0.827), at(-0.688), 0.047, 0.119)
  p.rod(bronze, at(-0.167), at(0.069), 0.119, 0.17)
  p.rod(gold, at(0, -0.439), at(0, 0.439), 0.083, 0.084)
  for (const s of [-1, 1]) {
    p.rod(gold, at(-0.072), at(0.078, s * 0.374), 0.144, 0.103, 5)
    p.rod(pale, at(0.078, s * 0.374), at(0.299, s * 0.555), 0.107, 0, 5)
    p.rod(blue ? c.dark : ink, at(0, s * 0.105), at(0.459, s * 0.259), 0.124, 0, 5)
    p.rod(gold, at(0.04, s * 0.123, 0.065), at(0.395, s * 0.244, 0.086), 0.073, 0, 5)
    if (!blue) p.rod(ink, at(0.57, s * 0.133), at(0.268, s * 0.398), 0.148, 0, 5)
  }
  p.jewel(gold, ...at(0.04, 0, 0.1), 0.177, 0.092, 0.259)
  p.light.jewel(c.edge, ...at(0.034, 0, 0.164), 0.109, 0.078, 0.148)
  const blade = blue
    ? [
        [0, 0.148],
        [0.37, 0.253],
        [1.702, 0.17],
        [2.414, 0],
      ]
    : [
        [0, 0.132],
        [0.41, 0.295],
        [1.782, 0.251],
        [2.242, 0],
      ]
  for (let i = 1; i < blade.length; i++) {
    const [a, u] = blade[i - 1],
      [b, v] = blade[i]
    for (const s of [-1, 1]) {
      const appear = blue ? c.edge : 0xff9a38
      const x = u * s,
        y = v * s
      p.light.quad(appear, at(a, x), at(a, x * 0.68, u * 0.187), at(b, y * 0.68, v * 0.187), at(b, y))
      p.light.quad(
        blue ? 0x069fff : c.dark,
        at(a, x * 0.68, u * 0.187),
        at(a, 0, u * 0.407),
        at(b, 0, v * 0.407),
        at(b, y * 0.68, v * 0.187)
      )
      p.light.quad(c.magic, at(a, 0, -u * 0.35), at(a, x), at(b, y), at(b, 0, -v * 0.35))
      p.halo.fade(c.magic, at(a, 0, u * 0.485), at(b, 0, v * 0.485), at(b, y * 2.95), at(a, x * 2.95))
    }
    p.light.quad(
      c.hot,
      at(a, -u * 0.225, u * 0.426),
      at(a, u * 0.225, u * 0.426),
      at(b, v * 0.225, v * 0.426),
      at(b, -v * 0.225, v * 0.426)
    )
  }
  for (const [d, r] of [
    [0.583, 0.117],
    [0.862, 0.069],
  ]) {
    p.light.quad(
      blue ? c.dark : ink,
      at(d - r * 1.55, 0, 0.108),
      at(d, r, 0.108),
      at(d + r * 1.55, 0, 0.108),
      at(d, -r, 0.108)
    )
    p.light.quad(
      c.edge,
      at(d - r * 0.838, 0, 0.116),
      at(d, r * 0.521, 0.116),
      at(d + r * 0.838, 0, 0.116),
      at(d, -r * 0.521, 0.116)
    )
  }
}

function bow(p: Part, c: Palette) {
  const arrow = c === colors[0] ? 0x77ffa7 : c.edge
  const center: P = [-0.303, 1.461, 0.927],
    draw: P = [0.134, 1.461, 0.48]
  for (const s of [-1, 1]) {
    const grip: P = [center[0] + s * 0.312, center[1] + s * 0.173, 0.925]
    const bend: P = [center[0] + s * 0.845, center[1] + s * 0.469, 0.734]
    const tip: P = [center[0] + s * 1.167, center[1] + s * 0.644, 0.464]
    p.rod(leather, center, grip, 0.065)
    p.rod(gold, grip, bend, 0.116, 0.085)
    p.rod(c.mid, bend, tip, 0.086, 0.041)
    p.rod(pale, tip, [tip[0] + s * 0.19, tip[1] + s * 0.121, 0.568], 0.073, 0)
    p.rod(gold, grip, [bend[0] - s * 0.125, bend[1], 1.064], 0.122, 0)
    p.light.rod(arrow, grip, [bend[0] - s * 0.16, bend[1] - 0.017, 1.138], 0.073, 0)
    p.light.rod(c.hot, tip, draw, 0.016, 0.016, 3)
  }
  p.rod(gold, draw, [-0.464, 1.468, 1.734], 0.032)
  p.light.rod(arrow, [-0.464, 1.468, 1.734], [-0.58, 1.468, 2.053], 0.129, 0, 4)
}

function staff(p: Part, c: Palette, hero: boolean) {
  const at = (h: number, x = 0, z = 0): P => [-0.738 - 0.193 * (h - 1) + x, h, 0.566 + (h - 1) * 0.233 + z]
  const top = hero ? 2.398 : 2.021
  p.rod(leather, at(0.14), at(top - 0.306), 0.061, 0.084)
  p.rod(gold, at(0.411), at(0.067), 0.084, 0)
  p.rod(gold, at(top - 0.501), at(top - 0.242), 0.084, 0.166)
  for (const s of [-1, 1]) {
    p.rod(gold, at(top - 0.335), at(top - 0.024, s * 0.312), 0.127, 0.074)
    p.rod(pale, at(top - 0.024, s * 0.312), at(top + 0.332, s * 0.299), 0.082, 0)
    if (hero) {
      p.rod(c.mid, at(top - 0.158, s * 0.21), at(top + 0.059, s * 0.583), 0.146, 0)
      p.rod(gold, at(top - 0.116, s * 0.231), at(top + 0.237, s * 0.49), 0.087, 0)
    }
  }
  const crystal = hero ? (c === colors[0] ? 0xb670ff : 0xff2788) : c.magic
  p.light.jewel(crystal, ...at(top, 0.031), 0.225, 0.356, 0.237)
  p.light.jewel(c.hot, ...at(top + 0.027, 0.045, 0.099), 0.115, 0.268, 0.169)
  if (hero) {
    for (let i = 0; i < 8; i++) {
      const a = (i * Math.PI) / 4,
        b = a + Math.PI / 4
      const point = (t: number, d: number): P =>
        at(top + 0.154 + d * Math.sin(t), 0.056 + d * Math.cos(t), 0.099)
      p.halo.fade(crystal, point(a, 0.072), point(b, 0.072), point(b, 0.572), point(a, 0.572))
    }
  }
}

const shoulder: P = [-0.473, 1.504, 0.028]
function weapon(kind: Kind, c: Palette, blue: boolean) {
  const p = new Part()
  const elbow: P = kind === 'bow' ? [-0.624, 1.245, 0.314] : [-0.751, 1.149, 0.021]
  const hand: P =
    kind === 'bow'
      ? [-0.303, 1.461, 0.927]
      : kind === 'blade'
        ? [-0.89, 1.076, 0.482]
        : [-0.764, 1.116, 0.591]
  p.rod(ink, shoulder, elbow, 0.187, 0.156)
  p.rod(gold, elbow, hand, 0.187, 0.133)
  p.rod(kind === 'blade' ? steel : c.mid, elbow, [hand[0], hand[1], hand[2] - 0.064], 0.201, 0.131)
  p.rod(ink, [hand[0], hand[1], hand[2] - 0.039], [hand[0], hand[1], hand[2] + 0.106], 0.151, 0.146)
  if (kind === 'blade') sword(p, c, blue)
  else if (kind === 'bow') bow(p, c)
  else if (kind === 'melee') {
    p.rod(leather, [-0.722, 1.051, 0.445], [-0.868, 1.34, 0.891], 0.068)
    p.rod(gold, [-1.137, 1.321, 0.781], [-0.561, 1.313, 0.864], 0.068)
    p.rod(silver, [-0.846, 1.301, 0.816], [-1.094, 1.959, 1.372], 0.198, 0.132, 4)
    p.rod(pale, [-1.094, 1.959, 1.372], [-1.15, 2.102, 1.51], 0.132, 0, 4)
  } else staff(p, c, kind === 'mage')
  return p.build(shoulder)
}

// Templates share geometry, material and bounds across respawns and minion waves.
function forge(kind: Kind, team: Team) {
  const hero = kind !== 'melee' && kind !== 'ranged'
  const c = colors[team]
  return {
    armor: hero ? heroBody(kind, c, team === 0) : minionBody(c, kind === 'melee'),
    arm: weapon(kind, c, team === 0),
    cape: hero ? mantle(kind, c) : null,
    left: leg(c, 1, hero),
    right: leg(c, -1, hero),
  }
}
const templates = new Map<string, ReturnType<typeof forge>>()
let instance = 0

export function makeActor(kind: Kind, team: Team) {
  const key = kind + team
  if (!templates.has(key)) templates.set(key, forge(kind, team))
  const model = templates.get(key)!
  const root = new THREE.Group(),
    rig = new THREE.Group(),
    trunk = model.armor.clone()
  const left = model.left.clone(),
    right = model.right.clone(),
    arm = model.arm.clone()
  const cape = model.cape?.clone()
  const folds = (cape?.children[0] as THREE.Mesh | undefined)?.morphTargetInfluences
  const hero = !!cape,
    blade = kind === 'blade',
    ranged = kind === 'mage' || kind === 'ranged',
    archer = kind === 'bow'
  root.add(rig)
  rig.scale.setScalar(blade ? 1 : hero ? 0.93 : kind === 'melee' ? 0.58 : 0.535)
  rig.add(left, right, trunk)
  left.position.set(0.126, 0.971, 0.022)
  right.position.set(-0.126, 0.971, -0.022)
  arm.position.set(...shoulder)
  trunk.add(arm)
  if (cape) {
    cape.position.set(0, 1.72, -0.175)
    trunk.add(cape)
  }
  const phase = (instance++ * 2.39996) % (2 * Math.PI)
  function animate(time: number, move: number, attack: number, cast: number) {
    const pulse = Math.sin(time * 2.83 + phase),
      wind = Math.sin(time * 4.137 + phase)
    const gait = time * (hero ? 12.4 : 15.7) + phase,
      stride = Math.sin(gait) * move
    const action = Math.max(attack, cast)
    const swing = action > 0 ? Math.sin(Math.PI * (1 - action) ** 0.71) : 0
    const pull = action > 0.785 ? Math.sin((Math.PI * (1 - action)) / 0.215) : 0
    const spell = cast > 0 ? Math.sin(Math.PI * cast) : 0
    const bob = Math.abs(stride)
    rig.position.y = (hero ? 0.012 : 0.006) + pulse * 0.01 + move * 0.043 - bob * 0.082
    left.rotation.x = stride * 0.707
    right.rotation.x = -stride * 0.707
    left.position.y = 0.971 + Math.max(0, Math.cos(gait)) * 0.132 * move
    right.position.y = 0.971 + Math.max(0, -Math.cos(gait)) * 0.132 * move
    trunk.position.y = 0.025 * pulse - 0.052 * bob + 0.075 * spell
    trunk.rotation.x = 0.025 + 0.098 * move + 0.092 * swing - 0.053 * pull
    trunk.rotation.y =
      (archer ? -0.236 : 0) + stride * 0.1 + wind * 0.027 + swing * (ranged ? 0.103 : 0.336) - pull * 0.157
    trunk.rotation.z = wind * 0.012 + stride * 0.031 - 0.074 * spell
    if (cape) {
      cape.rotation.x = wind * 0.065 + 0.217 * move + 0.13 * spell
      cape.rotation.y = pulse * 0.103 - stride * 0.119 - swing * 0.139
      cape.rotation.z = wind * 0.133 + stride * 0.136
    }
    if (folds) {
      const wave = time * 5.73 + phase,
        force = 0.62 + 0.52 * move
      folds[0] = force * Math.cos(wave)
      folds[1] = -force * Math.sin(wave)
    }
    arm.position.y = shoulder[1] + 0.035 * wind + 0.047 * spell
    arm.position.z = shoulder[2] + (archer ? 0.248 : 0.168) * swing - 0.096 * pull
    arm.rotation.x =
      pulse * 0.042 +
      stride * 0.064 -
      (ranged ? 0.38 : 0.539) * pull +
      (ranged ? 0.523 : archer ? -0.085 : 0.104) * swing -
      0.41 * spell
    arm.rotation.y =
      (blade ? 0.098 : 0) +
      wind * 0.031 +
      stride * 0.07 +
      (ranged ? 0.31 : archer ? -0.129 : 1.021) * swing -
      0.516 * pull +
      0.279 * spell
    arm.rotation.z = wind * 0.026 + 0.077 * stride - (ranged ? 0.303 : 0.082) * swing - 0.108 * spell
  }
  animate(0, 0, 0, 0)
  return { root, animate }
}
