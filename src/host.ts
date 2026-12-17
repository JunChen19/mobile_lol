import { createTeamMatch } from './sim.ts'
import type { Hero, Input, Unit, Vec } from './contract'
import type { Frame, FromClient, FromServer, Seat, Summary, WireUnit } from './wire'

// Transport-specific liveness (WebSocket ping/pong, RTC connection state, etc.)
// stays with the adapter. An observed remote close must call disconnect().
export interface HostTransport {
  send(text: string): void
  close(): void
  bufferedAmount(): number
}

interface Peer {
  transport: HostTransport
  user?: User
  handshake?: ReturnType<typeof setTimeout>
}

interface User {
  id: string
  name: string
  token: string
  room: HostedRoom | null
  peer?: Peer
  expiry?: ReturnType<typeof setTimeout>
}

interface HostedRoom {
  id: string
  name: string
  host: string
  seats: (Seat & { temporary?: boolean })[]
  inputs: Map<number, { input: Input; at: number }>
  matchId: number
  revision: number
  game: ReturnType<typeof createTeamMatch> | null
  startAt: number
  lastTick: number
  lastFrame: number
}

const kinds: Hero[] = ['blade', 'bow', 'mage']
const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_'
const encoder = new TextEncoder()

// Each independent 6-bit sample gives one URL-safe character.
function randomID(length = 12) {
  const bytes = globalThis.crypto.getRandomValues(new Uint8Array(length))
  return Array.from(bytes, (b) => alphabet[b & 63]).join('')
}

function randomInt(min: number, max: number) {
  const span = max - min
  const limit = Math.floor(2 ** 32 / span) * span
  const sample = new Uint32Array(1)
  do {
    globalThis.crypto.getRandomValues(sample)
  } while (sample[0] >= limit)
  return min + (sample[0] % span)
}

const round = (x: number) => Math.round(x * 1000) / 1000
const validSlot = (n: number) => Number.isInteger(n) && n >= 0 && n < 6
function clean(value: unknown, max: number) {
  return typeof value === 'string'
    ? Array.from(
        value
          .normalize('NFKC')
          .replace(/[\p{C}<>]/gu, '')
          .replace(/\s+/gu, ' ')
          .trim()
      )
        .slice(0, max)
        .join('')
    : ''
}

function vector(v?: Vec) {
  if (!v || !Number.isFinite(v.s) || !Number.isFinite(v.t)) return
  const n = Math.max(1, Math.hypot(v.s, v.t))
  return { s: v.s / n, t: v.t / n }
}
// Explicitly serialize display data only. AI targets and damage maps can form cycles.
function packUnit(u: Unit) {
  const row: WireUnit = [
    u.id,
    u.kind,
    u.team,
    round(u.s),
    round(u.t),
    round(u.dir.s),
    round(u.dir.t),
    Math.ceil(u.hp),
    u.maxHp,
    +u.moving,
    round(u.attack),
    round(u.cast),
  ]
  if (kinds.includes(u.kind as Hero))
    row.push(
      Math.floor(u.mana),
      u.maxMana,
      u.shield,
      u.level,
      u.xp,
      u.nextXp,
      u.gold,
      u.kills,
      u.deaths,
      u.assists,
      u.cs,
      round(u.respawn),
      round(u.recall),
      u.items,
      round(u.cd.q),
      round(u.cd.w),
      round(u.cd.e),
      round(u.cd.r)
    )
  return row
}
const summary = (room: HostedRoom): Summary => ({
  id: room.id,
  name: room.name,
  hostName: room.seats.find((s) => s.id === room.host)?.name ?? '',
  phase: room.game ? 'playing' : 'waiting',
  players: room.seats.filter((s) => !s.bot).length,
  bots: room.seats.filter((s) => s.bot).length,
  blue: room.seats.filter((s) => s.slot < 3).length,
  red: room.seats.filter((s) => s.slot >= 3).length,
})
const details = (r: HostedRoom) => ({ ...summary(r), seats: r.seats, host: r.host, matchId: r.matchId })

export function createHost() {
  const rooms = new Map<string, HostedRoom>()
  const users = new Map<string, User>()
  const tokens = new Map<string, User>()
  const peers = new Set<Peer>()
  let closed = false
  let serial = 0
  let listRevision = 0

  function send(user: User | undefined, data: FromServer | string, skippable = false) {
    const peer = user?.peer
    if (!peer || closed) return
    try {
      const queued = peer.transport.bufferedAmount()
      if (queued > 1024 * 1024) return terminate(peer)
      // Each frame is self-contained, so a slow link can skip stale animation data.
      if (skippable && queued >= 128 * 1024) return
      peer.transport.send(typeof data === 'string' ? data : JSON.stringify(data))
    } catch {
      // A broken peer must not stop other games on the same host.
      terminate(peer)
    }
  }

  const error = (user: User, message: string) => send(user, { type: 'error', message })
  function lobby(to?: User) {
    const packet = JSON.stringify({
      type: 'list',
      rooms: Array.from(rooms.values(), summary),
      online: peers.size,
    })
    if (to) return send(to, packet)
    const revision = ++listRevision
    for (const user of users.values()) {
      if (revision !== listRevision) return
      if (!user.room) send(user, packet)
    }
  }
  function broadcast(room: HostedRoom) {
    // Local transports can send a command or disconnect inside send(). A
    // nested broadcast supersedes this packet for everyone still waiting.
    const revision = ++room.revision
    const packet = JSON.stringify({ type: 'room', room: details(room) })
    for (const seat of room.seats) {
      if (room.revision !== revision || room !== rooms.get(room.id)) return
      if (!seat.bot) send(users.get(seat.id), packet)
    }
    lobby()
  }
  function freeSlot(room: HostedRoom) {
    const { blue, red } = summary(room)
    const start = blue <= red ? 0 : 3
    return [start, start + 1, start + 2].find((i) => !room.seats.some((s) => s.slot === i))
  }
  function availableKind(room: HostedRoom, slot: number) {
    const team = room.seats.filter((s) => (s.slot < 3) === (slot < 3))
    return kinds.find((k) => !team.some((s) => s.kind === k)) ?? kinds[slot % 3]
  }
  function join(user: User, room?: HostedRoom) {
    if (!room) return error(user, '房间已关闭，请选择其他房间')
    if (room.game) return error(user, '这间房正在对战')
    const slot = freeSlot(room)
    if (slot === undefined) return error(user, '房间已满')
    user.room = room
    room.seats.push({
      slot,
      kind: availableKind(room, slot),
      id: user.id,
      name: user.name,
      bot: false,
      online: true,
    })
    broadcast(room)
  }
  function bot(room: HostedRoom, slot: number): Seat {
    return {
      slot,
      id: randomID(),
      kind: availableKind(room, slot),
      name: '人机 ' + (slot + 1),
      online: true,
      bot: true,
    }
  }
  function leave(user: User) {
    const room = user.room
    if (!room) return
    const seat = room.seats.find((s) => s.id === user.id)!
    user.room = null
    room.inputs.delete(seat.slot)
    room.seats = room.seats.filter((s) => s !== seat)
    const humans = room.seats.filter((s) => !s.bot)
    if (!humans.length) {
      rooms.delete(room.id)
      room.game = null
    } else {
      if (room.game) {
        room.seats.push({ ...bot(room, seat.slot), kind: seat.kind, temporary: true })
        room.game.setBot(seat.slot, true)
      }
      if (room.host === user.id) room.host = (humans.find((s) => s.online) ?? humans[0]).id
    }
    send(user, { type: 'room', room: null })
    if (humans.length) broadcast(room)
    else lobby()
  }
  function snapshot(room: HostedRoom, now: number) {
    const game = room.game!
    const packet = JSON.stringify({
      type: 'frame',
      matchId: room.matchId,
      time: round(game.time),
      countdown: Math.max(0, Math.ceil((room.startAt - now) / 1000)),
      units: game.units.map(packUnit),
      score: game.score,
      winner: game.winner,
      events: game.events.splice(0).map((e) => ({ ...e, src: e.src.id, dst: e.dst?.id })),
    } satisfies Frame)
    for (const seat of room.seats) {
      if (seat.bot) continue
      send(users.get(seat.id), packet, game.winner === null)
    }
    if (game.winner !== null) {
      room.game = null
      room.inputs.clear()
      room.seats = room.seats.filter((s) => !s.temporary)
      broadcast(room)
    }
  }
  function command(user: User, msg: FromClient) {
    const { type } = msg,
      room = user.room
    if (type === 'list') return lobby(user)
    if (type === 'leave') return leave(user)
    if (type === 'name') {
      if (room?.game) return error(user, '战斗中不能修改昵称')
      user.name = clean(msg.name, 10) || user.name
      if (room) room.seats.find((s) => s.id === user.id)!.name = user.name
      send(user, { type: 'hello', id: user.id, name: user.name, token: user.token })
      if (room && room === user.room) broadcast(room)
      return
    }
    if (!room) {
      if (type === 'join') return join(user, rooms.get(msg.id))
      if (type === 'create') {
        if (rooms.size >= 64) return error(user, '房间数量已达上限')
        let id
        do {
          id = String(randomInt(100000, 1000000))
        } while (rooms.has(id))
        const next: HostedRoom = {
          id,
          name: clean(msg.name, 18) || user.name + '的房间',
          host: user.id,
          seats: [],
          inputs: new Map(),
          matchId: 0,
          revision: 0,
          game: null,
          startAt: 0,
          lastTick: 0,
          lastFrame: 0,
        }
        rooms.set(id, next)
        return join(user, next)
      }
      return error(user, '请先加入房间')
    }
    const mine = room.seats.find((s) => s.id === user.id)!
    if (room.game) {
      const game = room.game
      if (type === 'input') {
        const v = vector(msg.input?.move)
        if (!v) return
        const input: Input = { move: v, attack: msg.input.attack === true }
        if (Number.isSafeInteger(msg.input.target)) input.target = msg.input.target
        room.inputs.set(mine.slot, { input, at: performance.now() })
        return
      }
      if (type === 'buy') {
        if (!Number.isInteger(msg.index) || !game.buyFor(mine.slot, msg.index))
          error(user, '暂时无法购买这件装备')
        return
      }
      if (type === 'recall' || type === 'use') {
        if (performance.now() < room.startAt) return error(user, '倒计时结束后可施放技能')
        if (msg.type !== 'use') {
          room.inputs.delete(mine.slot)
          game.recallFor(mine.slot)
          return
        }
        if (!['q', 'w', 'e', 'r'].includes(msg.key)) return
        const dir = vector(msg.dir)
        if (msg.dir !== undefined && !dir) return
        if (!game.useFor(mine.slot, msg.key, dir)) error(user, '技能尚未就绪')
        return
      }
      return error(user, '战斗已经开始')
    }
    if (['input', 'recall', 'use', 'buy'].includes(type)) return
    const host = user.id === room.host
    if (type === 'seat') {
      const { slot } = msg
      if (!validSlot(slot) || room.seats.some((s) => s.slot === slot)) return error(user, '座位已被占用')
      mine.slot = slot
    } else if (type === 'hero') {
      const { slot, kind } = msg
      const seat = slot === undefined ? mine : room.seats.find((s) => s.slot === slot)
      if (!seat || !kinds.includes(kind)) return error(user, '请选择可用的英雄')
      if (seat !== mine && !(host && seat.bot)) return error(user, '无法选择其他玩家的英雄')
      seat.kind = kind
    } else if (!host) return error(user, '仅房主可操作')
    else if (type === 'addBot') {
      const { slot } = msg
      if (!validSlot(slot) || room.seats.some((s) => s.slot === slot)) return error(user, '座位已被占用')
      room.seats.push(bot(room, slot))
    } else if (type === 'fill') {
      for (let i = 0; i < 6; i++) if (!room.seats.some((s) => s.slot === i)) room.seats.push(bot(room, i))
    } else if (type === 'removeBot') {
      const { slot } = msg
      if (!validSlot(slot) || !room.seats.some((s) => s.slot === slot && s.bot))
        return error(user, '请选择人机位置')
      room.seats = room.seats.filter((s) => s.slot !== slot)
    } else if (type === 'start') {
      const counts = summary(room)
      if (!counts.blue || !counts.red) return error(user, '双方至少各有一名玩家或机器人')
      if (room.seats.some((s) => !s.online)) return error(user, '请等待掉线玩家重连')
      room.game = createTeamMatch(room.seats.map((s) => ({ ...s })))
      room.matchId = ++serial
      room.inputs.clear()
      room.startAt = performance.now() + 3000
      room.lastTick = room.startAt
      room.lastFrame = 0
    } else return error(user, '无效操作')
    broadcast(room)
  }

  function hello(peer: Peer, msg: Extract<FromClient, { type: 'hello' }>) {
    let user = msg.token ? tokens.get(msg.token) : undefined
    // A duplicated tab must not take control of a live player's seat.
    if (!user || user.peer) {
      const id = randomID()
      const token = randomID(32)
      user = { id, token, name: clean(msg.name, 10) || '旅人' + randomInt(1000, 10000), room: null }
      tokens.set(token, user)
      users.set(id, user)
    }
    clearTimeout(peer.handshake)
    clearTimeout(user.expiry)
    user.peer = peer
    peer.user = user
    const room = user.room
    if (room) {
      const seat = room.seats.find((s) => s.id === user.id)!
      seat.online = true
      room.game?.setBot(seat.slot, false)
    }
    send(user, { type: 'hello', name: user.name, id: user.id, token: user.token })
    if (!peers.has(peer)) return
    if (room) broadcast(room)
    else lobby()
  }

  function disconnect(peer: Peer) {
    if (!peers.delete(peer)) return
    clearTimeout(peer.handshake)
    const user = peer.user
    if (closed) return
    if (!user) return lobby()
    if (user.peer !== peer) return
    user.peer = undefined
    const room = user.room
    if (room) {
      const seat = room.seats.find((s) => s.id === user.id)!
      seat.online = false
      room.inputs.delete(seat.slot)
      room.game?.setBot(seat.slot, true)
      user.expiry = setTimeout(() => {
        if (user.peer || closed) return
        leave(user)
        users.delete(user.id)
        tokens.delete(user.token)
      }, 20000)
      broadcast(room)
    } else {
      users.delete(user.id)
      tokens.delete(user.token)
      lobby()
    }
  }

  function terminate(peer: Peer) {
    if (!peers.has(peer)) return
    disconnect(peer)
    try {
      peer.transport.close()
    } catch {
      // The transport may already have closed independently.
    }
  }

  function connect(transport: HostTransport) {
    const peer: Peer = { transport }
    peers.add(peer)
    if (closed) terminate(peer)
    else peer.handshake = setTimeout(() => terminate(peer), 7000)
    let available = 100
    let last = performance.now()
    function receive(text: string) {
      if (closed || !peers.has(peer) || typeof text !== 'string') return
      if (text.length > 4096 || (text.length > 1365 && encoder.encode(text).length > 4096))
        return terminate(peer)
      const now = performance.now()
      available = Math.min(100, available + (now - last) * 0.07)
      last = now
      if (available < 1) return
      available--
      let msg: FromClient
      try {
        msg = JSON.parse(text)
      } catch {
        return
      }
      if (typeof msg?.type !== 'string') return
      if (peer.user) command(peer.user, msg)
      else if (msg.type === 'hello') hello(peer, msg)
    }
    return { receive, disconnect: () => disconnect(peer) }
  }

  const timer = setInterval(() => {
    const now = performance.now()
    for (const room of rooms.values()) {
      if (!room.game) continue
      if (now > room.lastTick) {
        const inputs = new Map<number, Input>()
        for (const [slot, state] of room.inputs) {
          if (now - state.at > 650) room.inputs.delete(slot)
          else inputs.set(slot, state.input)
        }
        // Fixed steps keep both teams on the same timeline regardless of client FPS.
        room.lastTick = Math.max(room.lastTick, now - 200)
        while (now - room.lastTick >= 1000 / 60 && room.game.winner === null) {
          room.game.stepTeam(1 / 60, inputs)
          room.lastTick += 1000 / 60
        }
      }
      if (now - room.lastFrame >= 48 || room.game.winner !== null) {
        snapshot(room, now)
        room.lastFrame = now
      }
    }
  }, 1000 / 60)

  function stats() {
    let playing = 0
    let players = 0
    for (const room of rooms.values()) {
      if (room.game) playing++
      for (const seat of room.seats) if (!seat.bot) players++
    }
    return { online: peers.size, rooms: rooms.size, playing, players }
  }

  function close() {
    if (closed) return
    closed = true
    clearInterval(timer)
    for (const user of users.values()) clearTimeout(user.expiry)
    for (const peer of peers) terminate(peer)
    rooms.clear()
    users.clear()
    tokens.clear()
  }

  return { connect, stats, close }
}
