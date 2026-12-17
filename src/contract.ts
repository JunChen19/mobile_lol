export type Team = 0 | 1
export type Hero = 'blade' | 'bow' | 'mage'
export type Kind = Hero | 'melee' | 'ranged' | 'tower' | 'core'
export type Key = 'q' | 'w' | 'e' | 'r'
export type Vec = { s: number; t: number }
export interface Unit extends Vec {
  id: number
  nickname?: string
  kind: Kind
  team: Team
  dir: Vec // unit length, facing
  hp: number
  maxHp: number
  mana: number
  maxMana: number
  shield: number
  level: number
  xp: number
  nextXp: number
  gold: number
  kills: number
  deaths: number
  assists: number
  cs: number
  respawn: number // seconds remaining for dead hero
  cd: Record<Key, number> // remaining seconds
  moving: boolean
  speed?: number // world units/sec at full input after items and movement modifiers
  attack: number
  cast: number // 1 down to 0 over ~0.4s
  recall: number // 0 inactive, otherwise elapsed seconds of a 3s channel
  items: number[] // indices in ITEMS, 6 slots
}
export type EventKind =
  | 'hit'
  | 'death'
  | 'kill'
  | 'gold'
  | 'level'
  | 'respawn'
  | 'swing'
  | 'shot'
  | 'wave'
  | 'dash'
  | 'shield'
  | 'storm'
  | 'bolt'
  | 'recall'
  | 'heal'
  | 'destroy'
export interface Effect {
  kind: EventKind
  src: Unit
  dst?: Unit
  from: Vec
  to: Vec
  amount?: number
  duration?: number
  radius?: number // positions as copies, seconds
}
export interface Input {
  move: Vec
  attack: boolean
  target?: number
} // move 0..1, optional focus id
export interface Match {
  online?: boolean
  diagnostics?: { fps: number; response: number }
  time: number
  units: Unit[]
  player: Unit
  score: [number, number]
  winner: Team | null
  events: Effect[] // UI drains via splice(0) after each step or cast
  step(dt: number, input: Input): void
  use(key: Key, dir?: Vec): boolean // autoaim on undefined, dir gives aim, length selects storm range up to 1
  recall(): void
  buy(index: number): boolean // shop allowed anywhere, instant
}
export type Item = { name: string; cost: number; desc: string }
export type Skill = { name: string; cd: number; mana: number; range: number; radius: number; desc: string }
