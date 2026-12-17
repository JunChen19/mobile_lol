import type { Effect, Unit } from './contract'

type Cue = 'buy' | 'click' | 'win' | 'lose' | 'recall'

const volume = 0.46
const variation = () => 0.93 + Math.random() * 0.14

// All layers of one sound share the same start time and stereo position.
class Voice {
  private start: number
  private ctx: AudioContext
  private out: AudioNode
  private noise: AudioBuffer
  private gain: number
  constructor(ctx: AudioContext, out: AudioNode, noise: AudioBuffer, gain: number) {
    this.ctx = ctx
    this.out = out
    this.noise = noise
    this.gain = gain
    this.start = ctx.currentTime + 0.005
  }

  private envelope(t: number, d: number, level: number, attack: number) {
    const env = this.ctx.createGain()
    const peak = Math.max(0.0001, this.gain * level)
    env.gain.setValueAtTime(0, t)
    env.gain.linearRampToValueAtTime(peak, t + attack)
    env.gain.exponentialRampToValueAtTime(0.00005, t + d)
    env.gain.linearRampToValueAtTime(0, t + d + 0.01)
    env.connect(this.out)
    return env
  }

  tone(
    hz: number,
    end: number,
    d: number,
    level: number,
    delay = 0,
    shape: OscillatorType = 'sine',
    attack = 0.006
  ) {
    const t = this.start + delay
    const osc = this.ctx.createOscillator()
    osc.type = shape
    osc.frequency.setValueAtTime(hz, t)
    osc.frequency.exponentialRampToValueAtTime(end, t + Math.min(d * 0.68, 0.28))
    const env = this.envelope(t, d, level, attack)
    osc.connect(env)
    osc.onended = () => {
      osc.disconnect()
      env.disconnect()
    }
    osc.start(t)
    osc.stop(t + d + 0.012)
  }

  air(hz: number, end: number, d: number, level: number, delay = 0, attack = 0.012) {
    const t = this.start + delay
    const src = this.ctx.createBufferSource()
    src.buffer = this.noise
    const band = this.ctx.createBiquadFilter()
    band.type = 'bandpass'
    band.Q.value = 0.86
    band.frequency.setValueAtTime(hz, t)
    band.frequency.exponentialRampToValueAtTime(end, t + Math.min(d * 0.7, 0.45))
    const env = this.envelope(t, d, level, attack)
    src.connect(band).connect(env)
    src.onended = () => {
      src.disconnect()
      band.disconnect()
      env.disconnect()
    }
    src.start(t, Math.random() * 0.6, d + 0.012)
  }

  chime(notes: number[], spacing: number, level: number, duration = 0.72) {
    notes.forEach((f, i) => {
      this.tone(f, f, duration, level, i * spacing, 'sine', 0.012)
      this.tone(f * 2.013, f * 2.008, duration * 0.45, level * 0.22, i * spacing)
    })
  }
}

export class Sound {
  enabled = true
  private ctx?: AudioContext
  private master?: GainNode
  private noise?: AudioBuffer
  private channels: AudioNode[] = []
  private last = new Map<string, number>()

  private setup() {
    const Audio =
      globalThis.AudioContext ??
      (globalThis as typeof globalThis & { webkitAudioContext?: typeof AudioContext }).webkitAudioContext
    if (!Audio) return
    const c = new Audio()
    const source = c.createGain()
    const compressor = c.createDynamicsCompressor()
    compressor.threshold.value = -16
    compressor.knee.value = 9
    compressor.ratio.value = 5
    compressor.attack.value = 0.004
    compressor.release.value = 0.15
    const master = c.createGain()
    master.gain.value = this.enabled ? volume : 0
    source.connect(compressor).connect(master).connect(c.destination)

    // Short, dark early reflections. No feedback loop or continuously playing sources.
    const wall = c.createBiquadFilter()
    wall.type = 'lowpass'
    wall.frequency.value = 2200
    source.connect(wall)
    for (const [seconds, level] of [
      [0.055, 0.13],
      [0.116, 0.065],
    ]) {
      const delay = c.createDelay(0.2)
      const wet = c.createGain()
      delay.delayTime.value = seconds
      wet.gain.value = level
      wall.connect(delay).connect(wet).connect(compressor)
    }
    const noise = c.createBuffer(1, c.sampleRate * 2, c.sampleRate)
    const data = noise.getChannelData(0)
    for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1
    this.channels = Array.from({ length: 11 }, (_, i) => {
      if (!c.createStereoPanner || i === 5) return source
      const pan = c.createStereoPanner()
      pan.pan.value = (i - 5) * 0.14
      pan.connect(source)
      return pan
    })
    this.noise = noise
    this.master = master
    this.ctx = c
    this.last.clear()
  }

  unlock() {
    if (!this.enabled) return
    try {
      if (!this.ctx || this.ctx.state === 'closed') this.setup()
      if (this.ctx && this.ctx.state !== 'running') void this.ctx.resume().catch(() => {})
    } catch {
      // Playback is optional, including in browsers with audio disabled.
    }
  }

  toggle() {
    this.enabled = !this.enabled
    if (this.enabled) this.unlock()
    if (!this.ctx || !this.master) return
    const t = this.ctx.currentTime
    this.master.gain.cancelScheduledValues(t)
    this.master.gain.setTargetAtTime(this.enabled ? volume : 0, t, 0.012)
  }

  private allow(id: string, gap: number) {
    const now = this.ctx!.currentTime
    if (now - (this.last.get(id) ?? -Infinity) < gap) return false
    this.last.set(id, now)
    return true
  }

  private voice(gain = 1, x = 0) {
    const channel = Math.max(0, Math.min(10, Math.round(5 + x / 2.5)))
    return new Voice(this.ctx!, this.channels[channel], this.noise!, gain)
  }

  ui(kind: Cue) {
    if (!this.enabled || !this.ctx || this.ctx.state === 'closed' || !this.allow(kind, 0.08)) return
    const v = this.voice()
    switch (kind) {
      case 'click':
        v.tone(740, 520, 0.09, 0.075)
        v.air(3200, 1300, 0.07, 0.085)
        break
      case 'buy':
        v.chime([1046.5, 1568], 0.06, 0.1, 0.48)
        v.air(3600, 1100, 0.11, 0.13)
        break
      case 'recall':
        v.air(350, 2650, 0.85, 0.18, 0, 0.22)
        v.chime([392, 587.33], 0.13, 0.095)
        break
      case 'win':
        v.tone(132, 130.81, 1.3, 0.23, 0, 'triangle')
        v.chime([392, 523.25, 659.25, 783.99, 1046.5], 0.105, 0.126, 1.35)
        v.air(720, 4600, 1.1, 0.14, 0.14, 0.32)
        break
      case 'lose':
        v.air(860, 165, 1.2, 0.32)
        v.tone(147, 73, 1.25, 0.21, 0, 'triangle', 0.04)
        v.chime([293.66, 220, 146.83], 0.18, 0.13, 1.2)
        break
    }
  }

  effect(e: Effect, player: Unit) {
    if (!this.enabled || !this.ctx || this.ctx.state !== 'running') return
    const own = e.src.id === player.id
    const taken = e.dst?.id === player.id
    if (e.kind === 'gold' || e.kind === 'death') return
    if (e.kind === 'hit' && !taken && !own) return
    if ((e.kind === 'swing' && !own) || (e.kind === 'kill' && !taken && !own)) return
    if (e.kind === 'shot' && !own && (!taken || (e.src.kind !== 'tower' && e.src.kind !== 'core'))) return
    if ((e.kind === 'level' || e.kind === 'respawn' || e.kind === 'recall') && !own) return
    const impact = e.kind === 'bolt' || e.kind === 'hit' || e.kind === 'destroy' || e.kind === 'storm'
    const p = impact ? e.to : e.from
    const ds = p.s - player.s,
      side = p.t - player.t
    const distance = Math.hypot(ds, side)
    const nearby = !own && !taken
    if (nearby && (distance > 13 || !player.hp)) return
    if (nearby && e.kind !== 'destroy' && !this.allow('ambience', 0.48)) return
    const gain = nearby ? 0.34 * (1 - distance / 15) : 1
    const centered = e.kind === 'recall' || e.kind === 'respawn' || e.kind === 'kill'
    const v = this.voice(gain, centered ? 0 : ds * 0.8 + side * 0.6)
    const pitch = variation()
    switch (e.kind) {
      case 'swing':
        if (!this.allow('blade', 0.18)) break
        v.air(2700 * pitch, 380, 0.3, 0.32, 0, 0.036)
        v.tone(1270 * pitch, 1160 * pitch, 0.22, 0.038, 0.035)
        break
      case 'shot':
        if (own) {
          if (!this.allow('launch', 0.16)) break
          if (player.kind === 'bow') {
            v.air(3200 * pitch, 760, 0.22, 0.22)
            v.tone(470 * pitch, 250, 0.16, 0.075, 0, 'triangle')
          } else {
            v.air(620, 2200, 0.26, 0.18)
            v.tone(560 * pitch, 180, 0.27, 0.08)
          }
          break
        }
        if (!this.allow('tower', 0.6)) break
        v.tone(360, 125, 0.33, 0.15, 0, 'triangle')
        v.air(1850, 440, 0.31, 0.24)
        break
      case 'hit':
        if (!this.allow(taken ? 'hurt' : 'impact', taken ? 0.22 : 0.14)) break
        v.tone((taken ? 144 : 195) * pitch, 64, 0.21, taken ? 0.16 : 0.11, 0.02, 'triangle')
        v.air(taken ? 870 : 1850, 320, 0.14, 0.24, 0.024, 0.004)
        break
      case 'wave':
        if (e.src.kind === 'bow') {
          v.tone(960, 420, 0.21, 0.095, 0, 'triangle')
          v.air(4200, 580, 0.43, 0.38, 0, 0.026)
          break
        }
        if (e.src.kind === 'mage') {
          v.air(430, 3000, 0.42, 0.34, 0, 0.055)
          v.tone(210, 730, 0.49, 0.14, 0, 'triangle', 0.04)
          v.tone(625, 120, 0.43, 0.093, 0.07)
          break
        }
        v.air(600, 3800, 0.38, 0.34, 0, 0.068)
        v.air(2600, 260, 0.49, 0.36, 0.07)
        v.tone(540, 125, 0.53, 0.11, 0.04, 'triangle', 0.034)
        v.tone(1490, 1210, 0.39, 0.052, 0.05)
        break
      case 'dash':
        v.air(4600, 170, 0.44, 0.46, 0, 0.022)
        v.tone(260, 62, 0.38, 0.18, 0.015, 'triangle')
        v.air(850, 210, 0.24, 0.28, 0.13)
        break
      case 'heal':
        v.air(540, 3700, 0.55, 0.17, 0, 0.11)
        v.chime([587.33, 783.99, 1174.66], 0.085, 0.078)
        break
      case 'shield':
        v.air(440, 2600, 0.46, 0.29, 0, 0.095)
        v.chime([659.25, 987.77, 1318.51], 0.042, 0.082)
        v.tone(200, 329.63, 0.5, 0.094)
        break
      case 'storm':
        v.air(220, 2800, 0.73, 0.53, 0, 0.14)
        v.tone(98, 49, 1.15, 0.29, 0, 'triangle', 0.064)
        v.tone(294, 1175, 0.48, 0.093, 0, 'sine', 0.07)
        break
      case 'bolt':
        if ((e.radius ?? 0) < 1) {
          if (this.allow('chain', 0.24)) v.air(3900, 820, 0.16, 0.22)
          break
        }
        if (!this.allow(own ? 'thunder' : 'distant', 0.24)) break
        if (e.src.kind === 'bow') {
          for (let i = 0; i < 3; i++) v.air(3200 * variation(), 410, 0.23, 0.21, i * 0.055)
          break
        }
        if (e.src.kind === 'mage') v.tone(460 * pitch, 115, 0.38, 0.1, 0, 'triangle')
        v.air(4200 * pitch, 430, 0.18, 0.24, 0, 0.003)
        v.air(730, 170, 0.55, 0.36, 0.026)
        v.tone(145 * pitch, 48, 0.53, 0.185, 0.02, 'triangle')
        break
      case 'kill':
        if (!this.allow('kill', 0.34)) break
        if (taken) {
          v.tone(230, 62, 0.84, 0.23, 0, 'triangle')
          v.air(1200, 155, 0.93, 0.38)
        } else if (own) {
          v.chime([587.33, 880], 0.095, 0.12)
        }
        break
      case 'level':
        if (this.allow('level', 0.55)) v.chime([523.25, 659.25, 1046.5], 0.075, 0.08)
        break
      case 'respawn':
      case 'recall':
        v.air(1200, 400, 0.6, 0.15, 0, 0.12)
        v.chime([392, 587.33, 783.99], 0.08, 0.085)
        break
      case 'destroy':
        v.tone(142, 44, 0.98, 0.28, 0, 'triangle')
        v.air(1800, 120, 1.14, 0.53, 0, 0.035)
        v.air(770, 180, 0.66, 0.35, 0.17)
        break
    }
  }
}
