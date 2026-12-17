import './style.css'
import { DefaultLoadingManager } from 'three'
import { World, building, hero, direction } from './world'
import { Overlay } from './fx'
import { $, HUD, keys, type Modal } from './hud'
import { minimap, mapPoint } from './minimap'
import { Sound } from './audio'
import { createMatch, skillsFor } from './sim'
import { Lobby } from './lobby'
import { portal } from './portal'
import { invite, validCode } from './peer'
import { RemoteMatch } from './remote'
import type { Input, Vec, Key, Hero, Match } from './contract'

function init(link?: string, code?: string) {
  let ready = false
  DefaultLoadingManager.onLoad = () => {
    ready = true
    dirty = true
  }
  const view = $('world') as HTMLCanvasElement
  const scene = new World(view),
    fx = new Overlay($('effects') as HTMLCanvasElement, scene)
  const hud = new HUD(),
    sound = new Sound()
  let lobby: Lobby | undefined
  let match = createMatch(),
    started = false
  const held = new Set<string>()
  let target: number | undefined, goal: Vec | undefined
  let joyId: number | undefined, hitId: number | undefined, lookId: number | undefined
  let stickX = 0,
    stickY = 0,
    tap = 0
  let aim: { id: number; key: Key; x: number; y: number; dir?: Vec; cancel: boolean } | undefined
  let time = 0,
    last = performance.now(),
    lastMap = 0,
    lastHud = 0,
    dirty = true
  function reset() {
    held.clear()
    stickX = stickY = tap = 0
    joyId = hitId = lookId = target = goal = aim = undefined
    fx.aim = undefined
    fx.mark = undefined
    fx.target = undefined
    scene.look = null
    $('knob').style.transform = ''
    $('stick').classList.remove('on')
    $('cancel').hidden = true
    for (const k of [...keys, 'attack']) $(k).classList.remove('keydown')
    dirty = true
  }
  function show(modal: Modal | null) {
    if (match.winner !== null && modal !== 'result') {
      if (!match.online) return
      if (modal !== 'leave') modal = 'result'
    }
    reset()
    if (match instanceof RemoteMatch) match.stop()
    hud.show(modal, match)
    last = performance.now()
  }
  function dialog(k: Modal) {
    sound.ui('click')
    show(hud.modal === k ? null : k)
  }
  function restart(kind = match.player.kind as Hero) {
    const keep = match.time === 0 ? match.player.items : []
    const next = createMatch(kind)
    for (const item of keep) next.buy(item)
    begin(next)
  }
  function begin(next: Match) {
    match = next
    hud.select(match.player)
    scene.reset()
    fx.list = []
    fx.hurt = 0
    started = !!next.online
    lastMap = 0
    hud.newsUntil = hud.until = 0
    $('feed').innerHTML = ''
    show(null)
    hud.update(match)
  }
  function cast(k: Key, dir?: Vec) {
    if (hud.modal || match.player.hp <= 0) return
    started = true
    const p = match.player
    if (!match.use(k, dir)) hud.notice(p.cd[k] > 0 ? skillsFor(p.kind)[k].name + '　冷却中' : '法力不足')
    else if (k === 'w') goal = undefined
    $(k).classList.add('keydown')
    window.setTimeout(() => {
      if (aim?.key !== k) $(k).classList.remove('keydown')
    }, 130)
  }
  function recall() {
    if (match.player.hp <= 0 || match.player.recall) return
    reset()
    started = true
    match.recall()
    sound.ui('recall')
  }
  function audioButton() {
    sound.toggle()
    $('waves').setAttribute('d', sound.enabled ? 'M15.5 8q4 4 0 8m3-11q7 7 0 14' : 'M16 9l6 6m0-6-6 6')
    if (sound.enabled) sound.ui('click')
  }
  async function fullscreen() {
    try {
      if (document.fullscreenElement) await document.exitFullscreen()
      else await document.documentElement.requestFullscreen()
    } catch {
      hud.notice('当前浏览器暂不支持全屏')
    }
  }
  $('shop').onclick = () => dialog('shop')
  $('score').onclick = $('kda').onclick = () => dialog('board')
  $('pause').onclick = () => dialog('pause')
  $('head').onclick = () => dialog(started ? 'pause' : 'pick')
  $('full').onclick = fullscreen
  $('sound').onclick = audioButton
  $('b').onclick = recall
  $('shade').addEventListener('click', (e) => {
    if (e.target === $('shade')) {
      show(null)
      return
    }
    const button = (e.target as HTMLElement).closest('button')
    if (!button) return
    const { action, buy, hero: choice } = button.dataset
    if (!lobby && action === 'lobby') return location.reload()
    if (lobby) {
      if (action === 'room' || action === 'lobby') {
        lobby.home()
        return
      }
      if (action === 'exit') {
        lobby.leave()
        return
      }
    }
    if (choice && !match.online) {
      sound.ui('click')
      restart(choice as Hero)
      return
    }
    if (buy !== undefined) {
      if (match.buy(Number(buy))) {
        sound.ui('buy')
        hud.update(match)
        hud.show('shop', match)
      }
    } else if (action === 'new' && !match.online) restart()
    else if (action === 'close') show(null)
    else if (action) dialog(action as Modal)
  })
  const movement = ['KeyA', 'KeyS', 'KeyD', 'KeyW', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight']
  const hotkeys: Record<string, Key> = {
    KeyQ: 'q',
    ShiftLeft: 'w',
    ShiftRight: 'w',
    KeyE: 'e',
    KeyR: 'r',
    Digit1: 'q',
    Digit2: 'w',
    Digit3: 'e',
    Digit4: 'r',
  }
  function keydown(e: KeyboardEvent) {
    if (lobby?.visible || e.altKey || e.ctrlKey || e.metaKey) return
    const k = e.code
    if (['Space', 'Tab', 'ArrowDown', 'ArrowUp', 'ArrowLeft', 'ArrowRight'].includes(k)) e.preventDefault()
    if (e.repeat) return
    sound.unlock()
    if (k === 'Escape' || k === 'KeyH') {
      show(hud.modal ? null : 'pause')
      return
    }
    if (k === 'Tab') {
      dialog('board')
      return
    }
    if (k === 'KeyP') {
      dialog('shop')
      return
    }
    if (k === 'KeyM') {
      audioButton()
      return
    }
    if (k === 'KeyF') {
      fullscreen()
      return
    }
    if (hud.modal) return
    if (k === 'KeyB') {
      recall()
      return
    }
    if (hotkeys[k]) {
      cast(hotkeys[k])
      return
    }
    if (k === 'Space' || movement.includes(k)) {
      started = true
      goal = target = undefined
      if (k === 'Space') tap = 0.15
      held.add(k)
      sendControls()
    }
  }
  addEventListener('keydown', keydown)
  addEventListener('keyup', (e) => {
    if (held.delete(e.code)) sendControls()
  })
  addEventListener('contextmenu', (e) => e.preventDefault())
  addEventListener('pointerdown', () => sound.unlock(), { capture: true })
  const stick = $('stick')
  let stickBounds: DOMRect | undefined
  function sendControls() {
    if (match instanceof RemoteMatch && !hud.modal && !lobby?.visible) match.push(readInput(0))
  }
  function joystick(e: PointerEvent) {
    const r = (stickBounds ??= stick.getBoundingClientRect())
    const dx = e.clientX - r.left - r.width / 2,
      dy = e.clientY - r.top - r.height / 2
    const radius = r.width * 0.33,
      len = Math.max(radius, Math.hypot(dx, dy))
    stickX = dx / len
    stickY = dy / len
    if (Math.hypot(stickX, stickY) < 0.09) stickX = stickY = 0
    sendControls()
    $('knob').style.transform = 'translate(' + stickX * radius + 'px,' + stickY * radius + 'px)'
  }
  function look(e: PointerEvent) {
    scene.look = mapPoint(e.clientX, e.clientY, $('map').getBoundingClientRect())
  }
  function updateAim(e: PointerEvent) {
    if (!aim) return
    const dx = e.clientX - aim.x,
      dy = e.clientY - aim.y,
      d = Math.hypot(dx, dy)
    const r = $('cancel').getBoundingClientRect()
    aim.cancel =
      Math.hypot(e.clientX - r.left - r.width / 2, e.clientY - r.top - r.height / 2) < r.width * 0.62
    $('cancel').style.background = aim.cancel ? '#fa4959' : ''
    aim.dir = d > 11 ? direction(dx, dy) : undefined
    if (aim.dir && (aim.key === 'r' || (aim.key === 'w' && match.player.kind !== 'blade'))) {
      const factor = Math.min(1, d / ($(aim.key).getBoundingClientRect().width * 0.88))
      aim.dir = { s: aim.dir.s * factor, t: aim.dir.t * factor }
    }
    fx.aim = aim.cancel ? undefined : aim
  }
  function clickMap(e: PointerEvent) {
    if (match.player.hp <= 0) return
    let best = Infinity,
      chosen: number | undefined
    for (const v of match.units) {
      if (v.team === match.player.team || v.hp <= 0) continue
      const { x, y } = scene.screen(v, building(v.kind) ? 1.9 : hero(v.kind) ? 1 : 0.63)
      const dist = Math.hypot(x - e.clientX, y - e.clientY)
      if (
        dist < best &&
        dist < Math.max(19, scene.unit * (building(v.kind) ? 1.9 : hero(v.kind) ? 1.05 : 0.75))
      ) {
        chosen = v.id
        best = dist
      }
    }
    started = true
    target = chosen
    if (target) {
      const v = match.units.find((u) => u.id === target)!
      if (
        building(v.kind) &&
        match.units.some(
          (u) => u.team !== match.player.team && building(u.kind) && u.hp > 0 && Math.abs(u.s) < Math.abs(v.s)
        )
      ) {
        hud.notice('先摧毁前方防御塔')
        target = undefined
      }
      goal = undefined
    } else {
      const g = scene.ground(e.clientX, e.clientY)
      goal = { s: Math.max(-51, Math.min(51, g.s)), t: Math.max(-9, Math.min(9, g.t)) }
    }
  }
  function bindPointer(id: string, onDown: (e: PointerEvent) => void) {
    $(id).onpointerdown = (e) => {
      if (lobby?.visible || hud.modal) return
      e.preventDefault()
      $(id).setPointerCapture(e.pointerId)
      onDown(e)
    }
  }
  bindPointer('world', (e) => {
    clickMap(e)
    sendControls()
  })
  bindPointer('mapBox', (e) => {
    lookId = e.pointerId
    look(e)
  })
  bindPointer('stick', (e) => {
    if (joyId !== undefined) return
    joyId = e.pointerId
    goal = target = undefined
    started = true
    stickBounds = stick.getBoundingClientRect()
    stick.classList.add('on')
    joystick(e)
  })
  bindPointer('attack', (e) => {
    started = true
    goal = target = undefined
    hitId = e.pointerId
    tap = 0.17
    sendControls()
  })
  for (const key of keys)
    bindPointer(key, (e) => {
      if (aim || match.player.hp <= 0) return
      aim = { id: e.pointerId, x: e.clientX, y: e.clientY, key, cancel: false }
      fx.aim = aim
      $('cancel').hidden = false
      $(key).classList.add('keydown')
    })
  addEventListener('pointermove', (e) => {
    if (e.pointerId === joyId) joystick(e)
    if (e.pointerId === lookId) look(e)
    if (e.pointerId === aim?.id) updateAim(e)
  })
  function end(e: PointerEvent) {
    const release = e.pointerId === joyId || e.pointerId === hitId
    if (e.pointerId === joyId) {
      stick.classList.remove('on')
      stickX = stickY = 0
      joyId = undefined
      $('knob').style.transform = ''
    }
    if (e.pointerId === lookId) {
      lookId = undefined
      scene.look = null
    }
    if (e.pointerId === hitId) hitId = undefined
    if (release) sendControls()
    if (aim?.id === e.pointerId) {
      updateAim(e)
      const { key, cancel, dir } = aim
      $(key).classList.remove('keydown')
      $('cancel').hidden = true
      aim = fx.aim = undefined
      if (e.type === 'pointerup' && !cancel) cast(key, dir)
    }
  }
  addEventListener('pointerup', end)
  addEventListener('pointercancel', end)
  function readInput(dt: number): Input {
    const p = match.player
    if (p.hp <= 0) {
      target = goal = undefined
    }
    if (target !== undefined && !match.units.some((u) => u.id === target && u.hp > 0)) target = undefined
    const has = (a: string, b: string) => Number(held.has(a) || held.has(b))
    const dx = stickX + has('KeyD', 'ArrowRight') - has('KeyA', 'ArrowLeft')
    const dy = stickY + has('KeyS', 'ArrowDown') - has('KeyW', 'ArrowUp')
    const len = Math.min(1, Math.hypot(dx, dy)),
      move = direction(dx, dy)
    move.s *= len
    move.t *= len
    const attack = held.has('Space') || hitId !== undefined || tap > 0 || target !== undefined
    if (len || attack) goal = undefined
    if (goal) {
      const s = goal.s - p.s,
        t = goal.t - p.t,
        dist = Math.hypot(s, t)
      if (dist < 0.18) goal = undefined
      else {
        move.s = s / Math.max(0.5, dist)
        move.t = t / Math.max(0.5, dist)
      }
    }
    $('attack').classList.toggle('keydown', attack)
    tap = Math.max(0, tap - dt)
    fx.mark = goal
    fx.target = target
    return { move, attack, target }
  }
  function frame(now: number) {
    const dt = Math.max(0.001, Math.min(0.083, (now - last) / 1000))
    last = now
    if (ready && !$('loading').hidden) $('loading').hidden = true
    // Network matches keep advancing while a player shops or reads the scoreboard.
    const liveMenu =
      match.online && (match.winner === null || (hud.modal !== 'leave' && hud.modal !== 'result'))
    if (!lobby?.visible && (!hud.modal || dirty || liveMenu)) {
      const refreshHud = dirty || match.events.length > 0 || now - lastHud >= 32
      dirty = false
      if (!hud.modal || match.online) {
        time += dt
        if (started) match.step(dt, hud.modal ? { move: { s: 0, t: 0 }, attack: false } : readInput(dt))
        for (const e of match.events) {
          fx.add(e, match)
          hud.event(e, match)
          sound.effect(e, match.player)
          if (e.src === match.player && (e.kind === 'recall' || e.kind === 'respawn')) {
            goal = target = undefined
          }
        }
        match.events.length = 0
      }
      scene.render(match, time, dt)
      fx.draw(match, dt, time)
      // Labels, inventory and cooldown text don't need to repaint at 120 Hz.
      if (refreshHud) {
        hud.update(match)
        lastHud = now
      }
      const low = match.player.hp > 0 && match.player.hp / match.player.maxHp < 0.22
      $('damage').style.opacity = String(Math.max(fx.hurt, low ? 0.24 + 0.09 * Math.sin(time * 5) : 0))
      if (now - lastMap >= 60 || !lastMap) {
        minimap($('map') as HTMLCanvasElement, match, scene)
        lastMap = now
      }
      if (match.winner !== null && hud.modal !== 'result' && hud.modal !== 'leave') {
        sound.ui(match.winner === match.player.team ? 'win' : 'lose')
        show('result')
      }
    }
    requestAnimationFrame(frame)
  }
  if (location.protocol !== 'file:') hud.enableLobby()
  if (link) {
    lobby = new Lobby(
      link,
      {
        start: (next) => begin(next ?? createMatch()),
        home: () => {
          reset()
          hud.show(null, match)
          started = false
        },
        reset: () => reset(),
      },
      code
    )
  }
  addEventListener('blur', () => {
    if (lobby?.visible) return
    if (match instanceof RemoteMatch) {
      reset()
      match.stop()
    } else if (started && !hud.modal) show('pause')
    else reset()
  })
  document.addEventListener('visibilitychange', () => {
    if (document.hidden && !lobby?.visible && started && !hud.modal) {
      if (match instanceof RemoteMatch) {
        reset()
        match.stop()
      } else show('pause')
    }
  })
  function resize() {
    stickBounds = undefined
    scene.resize()
    fx.resize()
    dirty = true
  }
  addEventListener('resize', resize)
  // Browser chrome and fold/unfold can change 100dvh without an orientation event.
  if ('ResizeObserver' in window) {
    new ResizeObserver(() => {
      if (view.clientWidth && (view.clientWidth !== scene.width || view.clientHeight !== scene.height))
        resize()
    }).observe(view)
  }
  requestAnimationFrame(frame)
}
// Only players need a 3D context. A browser without WebGL can still host the whole match.
const file = location.protocol === 'file:'
const lan = file ? undefined : document.querySelector<HTMLMetaElement>('meta[name="star-lobby"]')?.content
const startGame = (code?: string) => {
  $('game').hidden = false
  try {
    init(code ? invite(code) : lan, code)
  } catch (e) {
    console.error(e)
    $('loading').innerHTML =
      '<strong>未能加载 3D 战场</strong><small>请在支持 WebGL 2 的浏览器中打开，并启用硬件加速。</small>' +
      (file || lan ? '' : '<button id="back-home">返回首页</button>')
    if (!file && !lan)
      $('back-home').onclick = () => {
        history.replaceState(null, '', location.pathname + '#home')
        location.reload()
      }
  }
}
if (file || lan) startGame()
else {
  const code = new URLSearchParams(location.hash.slice(1)).get('s')?.toUpperCase()
  if (code && validCode(code)) startGame(code)
  else {
    $('game').hidden = true
    portal(startGame, location.hash === '#home')
  }
  addEventListener('hashchange', () => location.reload())
  addEventListener('pageshow', (e) => {
    if (e.persisted) location.reload()
  })
}
