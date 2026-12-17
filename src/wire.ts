import type { Effect, Hero, Input, Key, Team, Unit, Vec } from './contract'

export type Seat = {
  id: string
  slot: number // 0..2 blue, 3..5 red
  name: string
  kind: Hero
  bot: boolean
  online: boolean
}
export type Summary = {
  id: string
  name: string
  phase: 'waiting' | 'playing'
  hostName: string
  players: number
  bots: number
  blue: number
  red: number
}
export type Room = Summary & { host: string; seats: Seat[]; matchId: number }
export type FromClient =
  | { type: 'hello'; name?: string; token?: string }
  | { type: 'name'; name: string }
  | { type: 'list' | 'leave' | 'start' | 'fill' | 'recall' }
  | { type: 'create'; name?: string }
  | { type: 'join'; id: string }
  | { type: 'seat' | 'addBot' | 'removeBot'; slot: number }
  | { type: 'hero'; kind: Hero; slot?: number }
  | { type: 'input'; input: Input; seq?: number }
  | { type: 'use'; key: Key; dir?: Vec }
  | { type: 'buy'; index: number }
// Shared snapshot for all clients. slot + 1 gives the controlled hero id.
// A compact tuple avoids repeating property names up to 60 times per second.
export type WireUnit = [
  id: number,
  kind: Unit['kind'],
  team: Team,
  s: number,
  t: number,
  ds: number,
  dt: number,
  hp: number,
  maxHp: number,
  moving: number,
  attack: number,
  cast: number,
  mana?: number,
  maxMana?: number,
  shield?: number,
  level?: number,
  xp?: number,
  nextXp?: number,
  gold?: number,
  kills?: number,
  deaths?: number,
  assists?: number,
  cs?: number,
  respawn?: number,
  recall?: number,
  items?: number[],
  q?: number,
  w?: number,
  e?: number,
  r?: number,
  speed?: number,
]
export type WireEffect = Omit<Effect, 'src' | 'dst'> & { src: number; dst?: number }
export type Frame = {
  type: 'frame'
  matchId: number
  time: number
  countdown: number
  ack?: number[] // Last input processed in a simulation step per slot. Zero means none.
  units: WireUnit[]
  events: WireEffect[]
  score: [number, number]
  winner: Team | null
}
export type FromServer =
  | { type: 'hello'; id: string; name: string; token: string }
  | { type: 'list'; rooms: Summary[]; online: number }
  | { type: 'room'; room: Room | null }
  | { type: 'error'; message: string }
  | Frame
