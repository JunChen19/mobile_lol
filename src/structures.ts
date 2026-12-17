import * as T from 'three'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'
import type { Team } from './contract'

// Sloping facets and stepped metal trim keep the silhouette legible from above.
function solid(rings: [number, number][], n = 8, turn = 0) {
  const pos: number[] = []
  function p(i: number, j: number) {
    const [y, r] = rings[i],
      a = (j * Math.PI * 2) / n + turn
    return [Math.sin(a) * r, y, Math.cos(a) * r]
  }
  for (let i = 1; i < rings.length; i++)
    for (let j = 0; j < n; j++)
      pos.push(...p(i - 1, j), ...p(i - 1, j + 1), ...p(i, j), ...p(i - 1, j + 1), ...p(i, j + 1), ...p(i, j))
  const geo = new T.BufferGeometry()
  geo.setAttribute('position', new T.Float32BufferAttribute(pos, 3))
  geo.computeVertexNormals()
  return geo
}
let halo: T.CanvasTexture
export function glowMap() {
  if (halo) return halo
  const cv = document.createElement('canvas')
  cv.width = cv.height = 128
  const c = cv.getContext('2d')!,
    grad = c.createRadialGradient(64, 64, 0, 64, 64, 64)
  for (const [offset, alpha] of [
    [0, 1],
    [0.18, 0.74],
    [0.45, 0.32],
    [0.75, 0.07],
    [1, 0],
  ])
    grad.addColorStop(offset, 'rgba(255,255,255,' + alpha + ')')
  c.fillStyle = grad
  c.fillRect(0, 0, 128, 128)
  return (halo = new T.CanvasTexture(cv))
}
export function makeTower(team: Team, core: boolean) {
  const root = new T.Group(),
    gem = new T.Group()
  const cyan = team ? 0xff3048 : 0x00dfff,
    light = team ? 0xffb392 : 0xbdffff
  const base = 0x323d53,
    dark = 0x1e2b3d,
    brim = 0x657791,
    stone = 0x9caabe,
    gold = 0xc99747,
    gild = 0xffdb82,
    flag = team ? 0x9c1830 : 0x124898
  const groups = new Map<number, T.BufferGeometry[]>()
  function part(g: T.BufferGeometry, col: number) {
    g.deleteAttribute('uv')
    if (!groups.has(col)) groups.set(col, [])
    groups.get(col)!.push(g)
  }
  function layer(col: number, ...rings: [number, number][]) {
    part(solid(rings, 8, Math.PI / 8), col)
  }
  function block(
    col: number,
    a: number,
    d: number,
    h: number,
    w: number,
    l: number,
    thick: number,
    slope = 0
  ) {
    part(new T.BoxGeometry(w, l, thick).toNonIndexed().rotateX(slope).translate(0, h, d).rotateY(a), col)
  }
  const n = core ? 12 : 8
  part(
    solid(
      [
        [-0.1, 1.98],
        [0.09, 1.98],
        [0.18, 1.85],
        [0.18, 0],
      ],
      n,
      Math.PI / n
    ),
    dark
  )
  part(
    solid(
      [
        [0.15, 1.91],
        [0.24, 1.91],
        [0.29, 1.84],
        [0.29, 1.67],
        [0.25, 1.65],
        [0.25, 0],
      ],
      n,
      Math.PI / n
    ),
    brim
  )
  for (let i = 0; i < n; i++) {
    const a = (2 * Math.PI * i) / n
    block(i % 2 ? stone : gold, a, 1.6, 0.298, 0.08, 0.04, 0.32)
    block(cyan, a, 1.49, 0.304, 0.14, 0.026, 0.13)
  }
  layer(gold, [0.28, 1.37], [0.36, 1.41], [0.45, 1.36], [0.45, 0])
  layer(base, [0.44, 1.34], [0.65, 1.23], [0.69, 1.16], [0.73, 1.16], [0.79, 1.22], [0.79, 0])
  layer(gild, [0.75, 1.25], [0.84, 1.25], [0.88, 1.13], [0.88, 0.01])
  const h = core ? 1.06 : 2.05
  if (!core) {
    layer(base, [0.86, 1.13], [1.14, 0.91], [1.86, 0.75], [2.04, 0.98])
    layer(dark, [0.87, 1.08], [1.06, 0.99], [1.12, 0.97])
    for (let i = 0; i < 8; i++) {
      const a = (i * Math.PI) / 4
      block(brim, a, 0.8, 1.48, 0.57, 1.17, 0.23, -0.16)
      block(flag, a, 0.925, 1.49, 0.4, 0.91, 0.05, -0.16)
      block(gold, a, 0.96, 1.48, 0.094, 0.72, 0.04, -0.16)
      block(cyan, a, 0.99, 1.5, 0.045, 0.58, 0.04, -0.16)
    }
  }
  layer(gold, [h - 0.13, 0.94], [h, 1.17], [h + 0.13, 1.17], [h + 0.16, 0])
  layer(dark, [h + 0.13, 1.12], [h + 0.25, 1.02], [h + 0.32, 1.11], [h + 0.36, 0])
  layer(cyan, [h + 0.35, 1.07], [h + 0.4, 1.07], [h + 0.41, 0])
  layer(gild, [h + 0.41, 1.07], [h + 0.52, 1.13], [h + 0.54, 0.89])
  layer(flag, [h + 0.54, 0.89], [h + 0.47, 0])
  for (let i = 0; i < 4; i++) {
    const a = (i * Math.PI) / 2 + 0.24
    // Four outward raking spires, each with a luminous enamel inset.
    const tip = h + 1.59 + (core ? 0.3 : 0)
    part(
      solid(
        [
          [0.55, 0.4],
          [h + 0.27, 0.37],
          [h + 0.6, 0.3],
          [tip, 0],
        ],
        4
      )
        .translate(0, 0, 1.05)
        .rotateY(a),
      gold
    )
    part(
      solid(
        [
          [0.67, 0.33],
          [h + 0.35, 0.31],
          [tip - 0.14, 0],
        ],
        4
      )
        .translate(0, 0, 1.16)
        .rotateY(a),
      dark
    )
    part(
      solid(
        [
          [h - 0.18, 0],
          [h + 0.23, 0.165],
          [tip - 0.35, 0],
        ],
        4
      )
        .translate(0, 0, 1.39)
        .rotateY(a),
      cyan
    )
    block(gild, a, 1.06, h + 0.24, 0.63, 0.1, 0.79)
    part(
      solid(
        [
          [tip - 0.44, 0.14],
          [tip + 0.06, 0],
        ],
        4
      )
        .translate(0, 0, 1.05)
        .rotateY(a),
      gild
    )
  }
  const mat = (color: number) =>
    new T.MeshStandardMaterial({
      color,
      roughness: 0.71,
      metalness: 0.15,
      flatShading: true,
      emissive: color === cyan ? cyan : 0,
      emissiveIntensity: 1.55,
    })
  for (const [col, geos] of groups) {
    const mesh = new T.Mesh(mergeGeometries(geos), mat(col))
    mesh.castShadow = mesh.receiveShadow = true
    root.add(mesh)
    geos.forEach((g) => g.dispose())
  }
  const crystal = solid(
    [
      [-1.11, 0],
      [0.22, 0.72],
      [0.53, 0.56],
      [1.18, 0],
    ],
    6
  )
  const colors: number[] = []
  const palette = team
    ? [0xfa2643, 0xff8678, 0xffc7a6, 0xc61154, 0xff4229, 0xff638e]
    : [0x01b9fc, 0x33eafe, 0xbcffff, 0x1350d7, 0x007afa, 0x8cfff9]
  for (let i = 0; i < crystal.attributes.position.count; i++) {
    const n = Math.floor(i / 6),
      col = new T.Color(palette[(n * 5 + Math.floor(n / 6) * 3) % 6])
    colors.push(col.r, col.g, col.b)
  }
  crystal.setAttribute('color', new T.Float32BufferAttribute(colors, 3))
  const spire = new T.Mesh(crystal, new T.MeshBasicMaterial({ vertexColors: true }))
  gem.add(
    spire,
    new T.LineSegments(
      new T.EdgesGeometry(crystal),
      new T.LineBasicMaterial({ color: light, transparent: true, opacity: 0.75 })
    )
  )
  if (core) gem.scale.setScalar(1.38)
  const aura = new T.Sprite(
    new T.SpriteMaterial({
      map: glowMap(),
      color: cyan,
      blending: T.AdditiveBlending,
      opacity: 0.55,
      depthWrite: false,
    })
  )
  aura.scale.setScalar(3.9)
  gem.add(aura)
  const orbit = new T.Group()
  for (let i = 0; i < 3; i++) {
    const mesh = new T.Mesh(
      new T.TorusGeometry(1.01, 0.026, 5, 20, 1.66),
      new T.MeshBasicMaterial({ color: light })
    )
    mesh.rotation.z = (i * Math.PI * 2) / 3
    orbit.add(mesh)
  }
  orbit.rotation.x = 1.27
  gem.add(orbit)
  root.add(gem)
  if (core) root.scale.setScalar(1.38)
  return {
    root,
    animate(time: number) {
      gem.position.y = h + (core ? 2.16 : 1.73) + 0.14 * Math.sin(time * 2.7)
      gem.rotation.y = time * 0.73
      orbit.rotation.z = -time * 1.7
      aura.material.opacity = 0.55 + 0.16 * Math.sin(time * 3)
    },
  }
}
