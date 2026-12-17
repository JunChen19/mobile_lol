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
  inputs: Map<number, Input>
  expires: number[]
  sequence: number[]
  frame: Frame & { ack: number[] }
  matchId: number
  revision: number
  game: ReturnType<typeof createTeamMatch> | null
  startAt: number
  lastTick: number
  ticks: number
  nextCountdown: number
}

const stepMs = 1000 / 60
const slots = () => [0, 0, 0, 0, 0, 0]
function createFrame(matchId: number): HostedRoom['frame'] {
  // Keep the frame prefix and the final winner/events fields stable so the
  // Android transport can recognize and replace superseded visual updates.
  return {
    type: 'frame',
    matchId,
    time: 0,
    countdown: 0,
    ack: slots(),
    units: [],
    score: [0, 0],
    winner: null,
    events: [],
  }
}

function resetSlot(room: HostedRoom, slot: number) {
  room.inputs.delete(slot)
  room.sequence[slot] = 0
  room.frame.ack[slot] = 0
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
// Keep one dense tuple per live unit instead of allocating them at refresh rate.
// IDs 1..6 are reserved for players, including vacant seats.
function packUnits(rows: WireUnit[], units: Unit[]) {
  for (let i = 0; i < units.length; i++) {
    const u = units[i]
    let row = rows[i]
    if (!row || row[0] !== u.id) {
      row = [u.id, u.kind, u.team, 0, 0, 0, 0, 0, u.maxHp, 0, 0, 0]
      rows[i] = row
    }
    row[3] = round(u.s)
    row[4] = round(u.t)
    row[5] = round(u.dir.s)
    row[6] = round(u.dir.t)
    row[7] = Math.ceil(u.hp)
    row[9] = +u.moving
    row[10] = round(u.attack)
    row[11] = round(u.cast)
    if (u.id > 6) continue
    row[8] = u.maxHp
    row[12] = Math.floor(u.mana)
    row[13] = u.maxMana
    row[14] = u.shield
    row[15] = u.level
    row[16] = u.xp
    row[17] = u.nextXp
    row[18] = u.gold
    row[19] = u.kills
    row[20] = u.deaths
    row[21] = u.assists
    row[22] = u.cs
    row[23] = round(u.respawn)
    row[24] = round(u.recall)
    row[25] = u.items
    row[26] = round(u.cd.q)
    row[27] = round(u.cd.w)
    row[28] = round(u.cd.e)
    row[29] = round(u.cd.r)
    row[30] = u.hp > 0 ? round(u.speed ?? 0) : 0
  }
  rows.length = units.length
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

export function createHost({ manual = false } = {}) {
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
      if (skippable && queued >= 12 * 1024) return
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
    const team = room.seats.filter((s) => s.slot < 3 === slot < 3)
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
    resetSlot(room, seat.slot)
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
    const frame = room.frame
    frame.time = round(game.time)
    frame.countdown = Math.max(0, Math.ceil((room.startAt - now) / 1000))
    frame.score = game.score
    frame.winner = game.winner
    const skippable = game.winner === null && game.events.length === 0
    let packet: string | undefined
    for (const seat of room.seats) {
      if (seat.bot || !seat.online) continue
      if (!packet) {
        packUnits(frame.units, game.units)
        // Only send public fields. Fighter references can contain cycles.
        for (let i = 0; i < game.events.length; i++) {
          const e = game.events[i]
          frame.events[i] = {
            kind: e.kind,
            src: e.src.id,
            dst: e.dst?.id,
            from: e.from,
            to: e.to,
            amount: e.amount,
            duration: e.duration,
            radius: e.radius,
          }
        }
        packet = JSON.stringify(frame)
        frame.events.length = 0
        game.events.length = 0
      }
      send(users.get(seat.id), packet, skippable)
    }
    if (!packet) game.events.length = 0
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
          expires: slots(),
          sequence: slots(),
          frame: createFrame(0),
          matchId: 0,
          revision: 0,
          game: null,
          startAt: 0,
          lastTick: 0,
          ticks: 0,
          nextCountdown: 0,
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
        const slot = mine.slot
        const seq = msg.seq
        if (seq !== undefined && (!Number.isSafeInteger(seq) || seq <= room.sequence[slot])) return
        const v = vector(msg.input?.move)
        if (!v) return
        const input: Input = {
          move: v,
          attack: msg.input.attack === true,
          target: Number.isSafeInteger(msg.input.target) ? msg.input.target : undefined,
        }
        room.inputs.set(slot, input)
        room.expires[slot] = performance.now() + 650
        room.sequence[slot] = seq ?? room.frame.ack[slot]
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
      room.sequence.fill(0)
      room.frame = createFrame(room.matchId)
      room.startAt = performance.now() + 3000
      room.lastTick = room.startAt
      room.ticks = room.nextCountdown = 0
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
      resetSlot(room, seat.slot)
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
      // Input is latest-state only. Allow high-refresh controls without starving
      // ability presses, while keeping the lower lobby command rate.
      if (msg.type === 'input' && peer.user?.room?.game) available += 0.5
      if (peer.user) command(peer.user, msg)
      else if (msg.type === 'hello') hello(peer, msg)
    }
    return { receive, disconnect: () => disconnect(peer) }
  }

  function tick(now = performance.now()) {
    // Android schedules its next wake at the earliest room deadline. This
    // avoids a 24 ms gap every few frames from rounding 60 Hz to 8 ms polls.
    let wake = now + 40
    if (closed || rooms.size === 0) return wake
    for (const room of rooms.values()) {
      const game = room.game
      if (!game) continue
      if (now < room.startAt) {
        wake = Math.min(wake, room.startAt)
        if (now >= room.nextCountdown) {
          room.nextCountdown = now + 100
          snapshot(room, now)
        }
        continue
      }
      // Keep fractional time, even when the polling interval doesn't divide 60 Hz.
      // Never replay a queue of frames after a long scheduling pause.
      // A 16 ms wake can run the 16.67 ms step. Advancing lastTick by exact
      // step lengths keeps the phase adjustment from changing simulation speed.
      const due = Math.floor((now - room.lastTick + 0.75) / stepMs)
      wake = Math.min(wake, room.lastTick + (due + 1) * stepMs)
      if (due <= 0 && game.winner === null) continue
      room.lastTick += due * stepMs
      const before = room.ticks
      for (const slot of room.inputs.keys()) {
        if (now > room.expires[slot]) room.inputs.delete(slot)
      }
      const steps = Math.min(6, due)
      for (let i = 0; i < steps && game.winner === null; i++) {
        game.stepTeam(1 / 60, room.inputs)
        room.ticks++
      }
      // Inputs superseded or cancelled before a step must never be acknowledged.
      if (room.ticks !== before) {
        for (const slot of room.inputs.keys()) room.frame.ack[slot] = room.sequence[slot]
      }
      // Duels publish every step. Larger rooms share one snapshot per two steps.
      if (game.winner !== null || room.seats.length <= 2 || before >> 1 !== room.ticks >> 1)
        snapshot(room, now)
    }
    return wake
  }

  const timer = manual ? undefined : setInterval(tick, 8)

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

  return { connect, stats, tick, close }
}
