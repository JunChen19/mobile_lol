import { building, hero, indexOf, type World } from './world'
import type { Match, Vec } from './contract'
import atlas from './atlas.webp'
import extra from './skills.webp'

const size = 180
const xy = (p: Vec) => ({ x: 90 + 1.55 * p.s + 1.53 * p.t, y: 90 - 1.55 * p.s + 1.53 * p.t })
// A single URL for HUD and minimap saves duplicating the embedded atlas.
const icons = document.createElement('style')
icons.textContent =
  '.art{background-image:url("' +
  atlas +
  '")}.art.extra{background-image:url("' +
  extra +
  '");background-size:400% 300%}'
document.head.append(icons)
const faces = new Image()
faces.src = atlas
export function mapPoint(cx: number, cy: number, rect: DOMRect) {
  const x = ((cx - rect.left) * size) / rect.width - 90,
    y = ((cy - rect.top) * size) / rect.height - 90
  return { s: Math.max(-48, Math.min(48, (x - y) / 3.1)), t: Math.max(-8, Math.min(8, (x + y) / 3.06)) }
}
let terrain: HTMLCanvasElement
function landscape() {
  const c = document.createElement('canvas')
  c.width = c.height = 420
  const g = c.getContext('2d')!
  g.scale(420 / size, 420 / size)
  g.fillStyle = '#061a24'
  g.fillRect(0, 0, size, size)
  let seed = 812
  function rnd() {
    return (seed = (seed * 16807) % 2147483647) / 2147483647
  }
  const tree = ['#174443', '#13443b', '#133834', '#184840', '#285849', '#113534']
  for (let i = 0; i < 620; i++) {
    const x = rnd() * 180,
      y = rnd() * 180,
      r = rnd() * 7 + 3
    g.fillStyle = tree[Math.floor(rnd() * tree.length)]
    g.beginPath()
    g.moveTo(x, y - r)
    for (let a = 1; a < 6; a++) g.lineTo(x + r * Math.sin(a * 1.047), y - r * Math.cos(a * 1.047))
    g.fill()
  }
  g.lineJoin = 'round'
  g.lineCap = 'round'
  function path(d: string, stroke: string, width: number) {
    g.strokeStyle = stroke
    g.lineWidth = width
    g.stroke(new Path2D(d))
  }
  const river = 'M-10 -5 L21 27 50 42 58 61 86 90 114 114 127 136 153 145 190 185'
  path(river, '#1c5f5e', 20)
  path(river, '#13758b', 12)
  path(river, '#16899d', 7)
  const lane = 'M19 161L161 19'
  path(lane, '#0c292e', 46)
  path(lane, '#48735c', 42)
  path(lane, '#6e7359', 30)
  path(lane, '#92866b', 19)
  path('M82 98L98 82', '#d2bc87', 23)
  path('M82 98L98 82', '#746f5f', 20)
  for (const d of [1, -1]) {
    const x = 90 + 70 * d,
      y = 90 - 70 * d
    g.fillStyle = d < 0 ? '#16537b' : '#712e3b'
    g.beginPath()
    g.arc(x, y, 21, 0, Math.PI * 2)
    g.fill()
    g.strokeStyle = d < 0 ? '#41b1cb' : '#d56b69'
    g.lineWidth = 1
    g.stroke()
    for (let i = 0; i < 65; i++) {
      const s = (rnd() - 0.5) * 95,
        t = (9.9 + rnd() * 17) * d
      const { x, y } = xy({ s, t })
      if (Math.abs(s) < 5) continue
      g.fillStyle = i % 3 ? '#1e453e' : '#46745a'
      g.beginPath()
      g.arc(x, y, rnd() * 3 + 1, 0, Math.PI * 2)
      g.fill()
    }
  }
  const edge = g.createRadialGradient(90, 90, 44, 90, 90, 113)
  edge.addColorStop(0, '#05101c00')
  edge.addColorStop(1, '#03141cca')
  g.fillStyle = edge
  g.fillRect(0, 0, 180, 180)
  return c
}
export function minimap(canvas: HTMLCanvasElement, game: Match, world: World) {
  const c = canvas.getContext('2d')!
  terrain ??= landscape()
  c.setTransform(1, 0, 0, 1, 0, 0)
  c.drawImage(terrain, 0, 0)
  c.scale(canvas.width / size, canvas.width / size)
  const circ = (x: number, y: number, r: number) => {
    c.beginPath()
    c.arc(x, y, r, 0, 2 * Math.PI)
  }
  const cam = xy(world.ground(world.width / 2, world.height / 2)),
    w = (world.width / world.unit) * 2.15,
    h = (world.height / world.unit) * 2.1
  c.strokeStyle = '#e7ffffc5'
  c.lineWidth = 1.1
  c.fillStyle = '#cdffff19'
  c.fillRect(cam.x - w / 2, cam.y - h / 2, w, h)
  c.strokeRect(cam.x - w / 2, cam.y - h / 2, w, h)
  for (const u of game.units) {
    if (u.hp <= 0 || hero(u.kind)) continue
    const { x, y } = xy(u),
      col = u.team ? '#ff5362' : '#24cffd'
    c.fillStyle = col
    c.strokeStyle = '#09162b'
    c.lineWidth = 1.55
    if (building(u.kind)) {
      const core = u.kind === 'core',
        r = core ? 10 : 6
      c.save()
      c.translate(x, y)
      c.beginPath()
      for (let i = 0; i < 4; i++) {
        c.lineTo(0, r)
        c.rotate(Math.PI / 2)
      }
      c.closePath()
      c.stroke()
      c.fill()
      c.fillStyle = '#fff7e0'
      c.fillRect(-r * 0.34, -r * 0.32, r * 0.68, r * 0.64)
      c.restore()
    } else {
      circ(x, y, 2.1)
      c.stroke()
      c.fill()
    }
  }
  // Keep the controlled marker visible when multiple heroes overlap.
  for (const u of [...game.units.filter((u) => u.id !== game.player.id), game.player]) {
    if (u.hp <= 0 || !hero(u.kind)) continue
    const { x, y } = xy(u),
      me = u.id === game.player.id,
      r = me ? 8.1 : 6.4,
      k = indexOf(u)
    circ(x, y, r)
    c.lineWidth = 4
    c.strokeStyle = '#08152c'
    c.stroke()
    c.save()
    c.clip()
    if (faces.naturalWidth)
      c.drawImage(
        faces,
        ((k % 4) * faces.width) / 4,
        (Math.floor(k / 4) * faces.height) / 4,
        faces.width / 4,
        faces.height / 4,
        x - r,
        y - r,
        r * 2,
        r * 2
      )
    c.restore()
    c.lineWidth = 1.8
    c.strokeStyle = me ? '#fff08c' : u.team ? '#ff5261' : '#62eaff'
    c.stroke()
    if (me && game.online) {
      const { x: dx, y: dy } = xy({ s: u.s + u.dir.s, t: u.t + u.dir.t })
      c.save()
      c.translate(x, y)
      c.rotate(Math.atan2(dy - y, dx - x))
      c.beginPath()
      c.moveTo(r + 7, 0)
      c.lineTo(r + 2, 3.8)
      c.lineTo(r + 2, -3.8)
      c.closePath()
      c.lineWidth = 2
      c.strokeStyle = '#08152c'
      c.stroke()
      c.fillStyle = '#fff08c'
      c.fill()
      c.restore()
    }
  }
}
