import type { HarborPhase } from '../components/LivingHarborCanvas'

/**
 * The harbor, in sound.
 *
 * Everything here is synthesised at runtime with WebAudio: one noise buffer is
 * the sea, filters shape it into swell and foam, and a scheduler drops gulls,
 * a buoy bell, hull creaks and a foghorn on top. No audio files, so nothing to
 * ship, nothing to buffer, and the mix can follow the same dawn → night clock
 * the hero canvas is running.
 *
 * Rules it has to keep:
 *  - Never starts by itself. Browsers block it and, more importantly, a landing
 *    page that makes noise on load is hostile. `start()` is only ever called
 *    from a click.
 *  - Every gain change is a ramp. A layer that starts at its target volume
 *    clicks; a layer that fades in over 1.5s sounds like weather.
 *  - Stops clean. `stop()` ramps the master down and closes the context, so a
 *    paused harbor does not hold a suspended AudioContext forever.
 */

/** Base gain of each continuous layer at full mix, before the phase scaling. */
const BASE = { sea: 0.3, foam: 0.1, wind: 0.05 } as const

type LayerName = keyof typeof BASE

/** How loud each layer sits in each phase. 0 means the layer is silent. */
const MIX: Record<HarborPhase, {
  sea: number; foam: number; wind: number; gull: number; bell: number; creak: number; horn: number
}> = {
  dawn: { sea: 0.5, foam: 0.22, wind: 0.1, gull: 0.5, bell: 0.12, creak: 0.1, horn: 0.05 },
  day: { sea: 0.62, foam: 0.3, wind: 0.16, gull: 0.62, bell: 0.1, creak: 0.14, horn: 0.02 },
  dusk: { sea: 0.55, foam: 0.2, wind: 0.12, gull: 0.18, bell: 0.42, creak: 0.2, horn: 0.16 },
  night: { sea: 0.7, foam: 0.12, wind: 0.22, gull: 0.0, bell: 0.55, creak: 0.26, horn: 0.3 },
}

export class HarborAudio {
  private ctx: AudioContext | null = null
  private master: GainNode | null = null
  private layers = new Map<LayerName, GainNode>()
  private timer: number | null = null
  private noise: AudioBuffer | null = null
  private phase: HarborPhase = 'day'
  private nextEvent = { gull: 0, bell: 0, creak: 0, horn: 0 }

  get playing(): boolean {
    return this.ctx !== null && this.ctx.state === 'running'
  }

  start(phase: HarborPhase): void {
    if (this.ctx) { void this.ctx.resume(); this.setPhase(phase); return }

    const Ctx = window.AudioContext
      ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext
    if (!Ctx) return

    const ctx = new Ctx()
    this.ctx = ctx
    this.phase = phase

    const master = ctx.createGain()
    master.gain.value = 0
    master.connect(ctx.destination)
    this.master = master

    this.noise = this.makeNoise(ctx)
    this.buildSea(ctx, master)
    this.applyMix(1.8)

    // Fade the master up rather than switching it on.
    master.gain.cancelScheduledValues(ctx.currentTime)
    master.gain.setValueAtTime(0, ctx.currentTime)
    master.gain.linearRampToValueAtTime(0.9, ctx.currentTime + 1.8)

    const now = ctx.currentTime
    this.nextEvent = {
      gull: now + 6,
      bell: now + 12,
      creak: now + 20,
      horn: now + 30,
    }
    this.timer = window.setInterval(() => this.tick(), 500)
  }

  stop(): void {
    const ctx = this.ctx
    const master = this.master
    if (!ctx || !master) return
    if (this.timer !== null) { window.clearInterval(this.timer); this.timer = null }

    const t = ctx.currentTime
    master.gain.cancelScheduledValues(t)
    master.gain.setValueAtTime(master.gain.value, t)
    master.gain.linearRampToValueAtTime(0, t + 0.8)

    this.ctx = null
    this.master = null
    this.layers.clear()
    window.setTimeout(() => { void ctx.close() }, 1000)
  }

  setPhase(phase: HarborPhase): void {
    this.phase = phase
    this.applyMix(1.6)
  }

  /* ------------------------------------------------------------- internals */

  private applyMix(ramp: number): void {
    const ctx = this.ctx
    if (!ctx) return
    const mix = MIX[this.phase]
    const t = ctx.currentTime
    // Only the continuous layers have gain nodes; one-shots are scaled by the
    // same mix table at the moment they are scheduled.
    for (const [name, gain] of this.layers) {
      const target = mix[name] * BASE[name]
      gain.gain.cancelScheduledValues(t)
      gain.gain.setValueAtTime(gain.gain.value, t)
      gain.gain.linearRampToValueAtTime(target, t + ramp)
    }
  }

  /** Two seconds of noise, looped forever. Cheap and enough for wind and sea. */
  private makeNoise(ctx: AudioContext): AudioBuffer {
    const length = Math.floor(ctx.sampleRate * 2)
    const buffer = ctx.createBuffer(1, length, ctx.sampleRate)
    const data = buffer.getChannelData(0)
    // Brown-ish: integrate white noise and keep it bounded. Flat white noise
    // hisses like a broken speaker; this leans low the way water does.
    let last = 0
    for (let i = 0; i < length; i++) {
      const white = Math.random() * 2 - 1
      last = (last + 0.02 * white) / 1.02
      data[i] = last * 3.2
    }
    return buffer
  }

  private buildSea(ctx: AudioContext, master: GainNode): void {
    const noise = this.noise!

    // Swell: low-passed noise, slowly breathing.
    const seaSrc = ctx.createBufferSource()
    seaSrc.buffer = noise
    seaSrc.loop = true
    const seaLp = ctx.createBiquadFilter()
    seaLp.type = 'lowpass'
    seaLp.frequency.value = 520
    seaLp.Q.value = 0.6
    const seaGain = ctx.createGain()
    seaGain.gain.value = 0
    seaSrc.connect(seaLp).connect(seaGain)
    seaGain.connect(master)
    this.layers.set('sea', seaGain)

    const swell = ctx.createOscillator()
    swell.frequency.value = 0.07
    const swellDepth = ctx.createGain()
    swellDepth.gain.value = 0.07
    swell.connect(swellDepth).connect(seaGain.gain)
    swell.start()

    // Foam: the hiss on the break, higher and quieter.
    const foamSrc = ctx.createBufferSource()
    foamSrc.buffer = noise
    foamSrc.loop = true
    const foamBp = ctx.createBiquadFilter()
    foamBp.type = 'bandpass'
    foamBp.frequency.value = 1500
    foamBp.Q.value = 0.8
    const foamGain = ctx.createGain()
    foamGain.gain.value = 0
    foamSrc.connect(foamBp).connect(foamGain)
    foamGain.connect(master)
    this.layers.set('foam', foamGain)

    // Wind: thin, high, barely there.
    const windSrc = ctx.createBufferSource()
    windSrc.buffer = noise
    windSrc.loop = true
    const windHp = ctx.createBiquadFilter()
    windHp.type = 'highpass'
    windHp.frequency.value = 2600
    const windGain = ctx.createGain()
    windGain.gain.value = 0
    windSrc.connect(windHp).connect(windGain)
    windGain.connect(master)
    this.layers.set('wind', windGain)

    const windLfo = ctx.createOscillator()
    windLfo.frequency.value = 0.045
    const windDepth = ctx.createGain()
    windDepth.gain.value = 0.008
    windLfo.connect(windDepth).connect(windGain.gain)
    windLfo.start()

    seaSrc.start()
    foamSrc.start()
    windSrc.start()
  }

  private tick(): void {
    const ctx = this.ctx
    if (!ctx || ctx.state !== 'running') return
    const now = ctx.currentTime
    const mix = MIX[this.phase]

    if (mix.gull > 0 && now > this.nextEvent.gull) {
      this.gull()
      this.nextEvent.gull = now + (8 + Math.random() * 16) / Math.max(0.25, mix.gull)
    }
    if (mix.bell > 0 && now > this.nextEvent.bell) {
      this.bell(mix.bell)
      this.nextEvent.bell = now + (10 + Math.random() * 12) / Math.max(0.25, mix.bell)
    }
    if (mix.creak > 0 && now > this.nextEvent.creak) {
      this.creak(mix.creak)
      this.nextEvent.creak = now + (16 + Math.random() * 22)
    }
    if (mix.horn > 0 && now > this.nextEvent.horn) {
      this.horn(mix.horn)
      this.nextEvent.horn = now + (38 + Math.random() * 30)
    }
  }

  /** A gull: two quick FM calls, high and thin. */
  private gull(): void {
    const ctx = this.ctx
    if (!ctx || !this.master) return
    const t0 = ctx.currentTime + 0.05
    const pan = ctx.createStereoPanner()
    pan.pan.value = Math.random() * 1.6 - 0.8
    const g = ctx.createGain()
    g.gain.value = 0
    pan.connect(g).connect(this.master)

    const osc = ctx.createOscillator()
    osc.type = 'sine'
    const calls = 2 + Math.floor(Math.random() * 2)
    for (let i = 0; i < calls; i++) {
      const s = t0 + i * 0.22
      osc.frequency.setValueAtTime(760 + Math.random() * 160, s)
      osc.frequency.exponentialRampToValueAtTime(1420 + Math.random() * 220, s + 0.09)
      osc.frequency.exponentialRampToValueAtTime(680, s + 0.19)
      g.gain.setValueAtTime(0, s)
      g.gain.linearRampToValueAtTime(0.05, s + 0.02)
      g.gain.exponentialRampToValueAtTime(0.0001, s + 0.2)
    }
    osc.connect(pan)
    osc.start(t0)
    osc.stop(t0 + calls * 0.22 + 0.1)
  }

  /** A buoy bell: a struck metal tone with a short, inharmonic tail. */
  private bell(intensity: number): void {
    const ctx = this.ctx
    if (!ctx || !this.master) return
    const t0 = ctx.currentTime + 0.05
    const pan = ctx.createStereoPanner()
    pan.pan.value = Math.random() * 1.4 - 0.7
    const out = ctx.createGain()
    out.gain.value = 0.1 * intensity
    pan.connect(out).connect(this.master)

    for (const [freq, amp] of [[612, 1], [1408, 0.35], [2090, 0.16]] as const) {
      const osc = ctx.createOscillator()
      osc.type = 'sine'
      osc.frequency.value = freq * (0.99 + Math.random() * 0.02)
      const env = ctx.createGain()
      env.gain.setValueAtTime(0, t0)
      env.gain.linearRampToValueAtTime(amp, t0 + 0.008)
      env.gain.exponentialRampToValueAtTime(0.0001, t0 + 1.1)
      osc.connect(env).connect(pan)
      osc.start(t0)
      osc.stop(t0 + 1.2)
    }
  }

  /** Hull creak: a narrow noise burst that bends slightly. */
  private creak(intensity: number): void {
    const ctx = this.ctx
    if (!ctx || !this.master || !this.noise) return
    const t0 = ctx.currentTime + 0.05
    const src = ctx.createBufferSource()
    src.buffer = this.noise
    const bp = ctx.createBiquadFilter()
    bp.type = 'bandpass'
    bp.frequency.setValueAtTime(320 + Math.random() * 120, t0)
    bp.frequency.linearRampToValueAtTime(180 + Math.random() * 80, t0 + 0.45)
    bp.Q.value = 7
    const env = ctx.createGain()
    env.gain.setValueAtTime(0, t0)
    env.gain.linearRampToValueAtTime(0.05 * intensity, t0 + 0.06)
    env.gain.exponentialRampToValueAtTime(0.0001, t0 + 0.6)
    src.connect(bp).connect(env).connect(this.master)
    src.start(t0)
    src.stop(t0 + 0.7)
  }

  /** Foghorn: a low fifth, swelling and settling. */
  private horn(intensity: number): void {
    const ctx = this.ctx
    if (!ctx || !this.master) return
    const t0 = ctx.currentTime + 0.05
    const lp = ctx.createBiquadFilter()
    lp.type = 'lowpass'
    lp.frequency.value = 380
    const env = ctx.createGain()
    env.gain.setValueAtTime(0, t0)
    env.gain.linearRampToValueAtTime(0.09 * intensity, t0 + 1.1)
    env.gain.setValueAtTime(0.09 * intensity, t0 + 2.1)
    env.gain.linearRampToValueAtTime(0.0001, t0 + 4.2)
    lp.connect(env).connect(this.master)

    for (const [freq, amp] of [[74, 1], [111, 0.5]] as const) {
      const osc = ctx.createOscillator()
      osc.type = 'sine'
      osc.frequency.value = freq
      const g = ctx.createGain()
      g.gain.value = amp
      osc.connect(g).connect(lp)
      osc.start(t0)
      osc.stop(t0 + 4.4)
    }
  }
}
