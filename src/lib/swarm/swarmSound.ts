/**
 * swarmSound.ts - the swarm pod's sounds (owner, 2026-12-16: "don't forget to
 * have sound effects for the launching and flight and impact slash
 * explosion"; the held panel's cover: "a sound effect for when the switch
 * cover opens and closes. Make the sound effect different for each").
 *
 *   spin-up     a servo whine rising over the 3 s hold, wound down if let go;
 *   cover open  a light hinge flip, then a bright latch click;
 *   cover close a heavier snap shut: a low knock and a dull clack;
 *   arm         a small double toggle click as the pod arms;
 *   launch      per missile, a short thump and a rush, panned to its shoulder;
 *   flight      per missile, a thin hiss panned from its shoulder toward where
 *               it lands, its pitch rising as it closes in; at most
 *               FLIGHT_VOICES at once, pooled (the oldest gives way);
 *   impact      a crack and a boom (the smash's CC0 recordings,
 *               public/audio/smash/CREDITS.md: rubberduck's "75 CC0 breaking /
 *               falling / hit sfx" and "25 CC0 bang / firework SFX"), each
 *               strike at its own pitch and level, now and then a glass break
 *               under it, panned to where it lands; at most IMPACT_VOICES
 *               sounding together. A burst in the air is a higher, lighter
 *               boom with no crack.
 *
 * Everything but the crack and the boom is synthesised here through the one
 * audio context (lib/audioContext.ts), as the smash's charge is: nothing new
 * to download or license. The timing never varies (owner, 2026-12-16): only
 * pitch, level and which layer sounds change from one missile to the next, so
 * a barrage never sounds like one sample on a loop. Every sound passes the
 * Sound effects gates (lib/sfx.ts sfxAllowed: the switch, MUTE ALL, TV, a
 * hidden page) and fails silent. Nodes are made per sound, never per frame.
 */

import { audioContext } from '../audioContext'
import { wakeAudio, whenRunning } from '../audioWake'
import { sfxAllowed } from '../sfx'
import { preloadSmashSounds, smashBuffersNow, smashOut } from '../blueprint/smashSound'
import { decodeAudio } from '../decodeAudio'

/** The most flight hisses at once, and impacts sounding together. */
export const FLIGHT_VOICES = 6
export const IMPACT_VOICES = 4

function ctx(): AudioContext | null {
  if (!sfxAllowed()) return null
  try {
    const ac = audioContext()
    if (!ac) return null
    // Held back ('suspended', or 'interrupted' on iOS Safari): asked to run again (lib/audioWake).
    wakeAudio(ac)
    return ac
  } catch { return null }
}

/**
 * A one-shot sound, at `t` on the context's clock: now if the context runs, or the moment a held-back one runs
 * again, never lost after a quiet spell; dropped if that is past SFX_LATE_MS, or a gate closed meanwhile (lib/audioWake).
 */
function soon(play: (ac: AudioContext, t: number) => void): void {
  const ac = ctx()
  if (!ac) return
  try { whenRunning(ac, play, { still: sfxAllowed }) } catch { /* silent */ }
}

/**
 * A fixed set of voices: `take` gives a free one, or the one taken longest ago when all are busy (it gives way), and
 * `free` hands one back. Pure, so the caps are tested without sound.
 */
export class VoicePool {
  private busy: Array<number | null>
  private stamp = 0
  constructor(readonly size: number) { this.busy = new Array(size).fill(null) }
  /** A voice to use now, and whether it was taken from one still sounding. */
  take(): { voice: number; stolen: boolean } {
    let free = this.busy.indexOf(null)
    let stolen = false
    if (free < 0) {
      let oldest = 0
      for (let i = 1; i < this.size; i++) if ((this.busy[i] as number) < (this.busy[oldest] as number)) oldest = i
      free = oldest
      stolen = true
    }
    this.busy[free] = ++this.stamp
    return { voice: free, stolen }
  }
  free(voice: number): void { if (voice >= 0 && voice < this.size) this.busy[voice] = null }
  /** How many sound now. */
  get active(): number { return this.busy.filter((b) => b !== null).length }
}

export const flightPool = new VoicePool(FLIGHT_VOICES)
/** Launch thumps sounding at once: at 20 a second each is short, so three is plenty. */
export const LAUNCH_VOICES = 3
export const launchPool = new VoicePool(LAUNCH_VOICES)
const launchStops: Array<(() => void) | null> = new Array(LAUNCH_VOICES).fill(null)
export const impactPool = new VoicePool(IMPACT_VOICES)
const flightStops: Array<(() => void) | null> = new Array(FLIGHT_VOICES).fill(null)
const impactStops: Array<(() => void) | null> = new Array(IMPACT_VOICES).fill(null)

const noises = new WeakMap<BaseAudioContext, AudioBuffer>()
function noiseOf(ac: BaseAudioContext): AudioBuffer {
  let b = noises.get(ac)
  if (!b) {
    b = ac.createBuffer(1, ac.sampleRate * 2, ac.sampleRate)
    const d = b.getChannelData(0)
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1
    noises.set(ac, b)
  }
  return b
}

const between = (a: number, b: number): number => a + Math.random() * (b - a)

/** A panned bus into the limiter. */
function bus(ac: AudioContext, pan: number, level: number): GainNode {
  const g = ac.createGain()
  g.gain.setValueAtTime(level, ac.currentTime)
  if (typeof ac.createStereoPanner === 'function') {
    const p = ac.createStereoPanner()
    p.pan.setValueAtTime(Math.max(-1, Math.min(1, pan)), ac.currentTime)
    g.connect(p); p.connect(smashOut(ac))
  } else g.connect(smashOut(ac))
  return g
}

/** Filtered noise from `t0` for `dur`, its filter sweeping `from` to `to`, up to `peak`. */
function noise(ac: BaseAudioContext, out: AudioNode, t0: number, dur: number, from: number, to: number, peak: number, type: BiquadFilterType = 'bandpass', attack = 0.004, q = 1): AudioBufferSourceNode {
  const src = ac.createBufferSource()
  src.buffer = noiseOf(ac)
  src.loop = true
  const f = ac.createBiquadFilter()
  f.type = type
  f.Q.setValueAtTime(q, t0)
  f.frequency.setValueAtTime(from, t0)
  f.frequency.exponentialRampToValueAtTime(to, t0 + dur)
  const g = ac.createGain()
  g.gain.setValueAtTime(0.0001, t0)
  g.gain.exponentialRampToValueAtTime(peak, t0 + Math.min(attack, dur * 0.8))
  g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur)
  src.connect(f); f.connect(g); g.connect(out)
  src.start(t0, Math.random() * 1.5)
  src.stop(t0 + dur + 0.02)
  return src
}

/** A tone from `t0`: its pitch from `from` to `to` Hz, up to `peak`, gone by `dur`. */
function tone(ac: BaseAudioContext, out: AudioNode, t0: number, dur: number, from: number, to: number, peak: number, type: OscillatorType = 'sine', attack = 0.003): OscillatorNode {
  const o = ac.createOscillator()
  o.type = type
  o.frequency.setValueAtTime(from, t0)
  o.frequency.exponentialRampToValueAtTime(Math.max(20, to), t0 + dur)
  const g = ac.createGain()
  g.gain.setValueAtTime(0.0001, t0)
  g.gain.exponentialRampToValueAtTime(peak, t0 + attack)
  g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur)
  o.connect(g); g.connect(out)
  o.start(t0); o.stop(t0 + dur + 0.02)
  return o
}

/* ---- the spin-up ---- */

let spin: { bus: GainNode; oscs: OscillatorNode[] } | null = null

/** The warm-up recording's length, s (public/audio/swarm/pod-warmup.mp3): the whine steps aside for it. */
export const WARMUP_S = 1.24
/** The whine's level: as it starts, while it steps aside for the warm-up, and at the salvo. */
export const SPIN_LEVELS = { start: 0.028, aside: 0.008, top: 0.06 } as const

/**
 * The spin-up's whine, rising over `ms` (owner, 2026-12-17: "the startup sound needs work still"): a soft turbine, two
 * triangles a few cents apart and a sine an octave over, through a gentle lowpass, climbing 70 to 440 Hz. It no
 * longer doubles the warm-up recording: from `asideAtMs` (the toggle) it drops to a murmur under the recording for
 * its WARMUP_S, then swells into the salvo. With no recording to hand (not fetched yet) it stays as it is.
 */
export function spinStart(ms: number, asideAtMs: number | null = null): void {
  spinStop(false)
  const ac = ctx()
  if (!ac) return
  preloadSmashSounds()
  // While the browser holds the context back it waits for it (lib/audioWake), laid out from the moment the hold began
  // so it climbs with the pod, for as long as the hold lasts. A spinStop meanwhile keeps it from starting.
  const hold = spins
  try {
    whenRunning(ac, (c, now, late) => { if (late * 1000 < ms) spinAt(c, now - late, ms, asideAtMs, now) }, { lateMs: ms, still: () => hold === spins && sfxAllowed() })
  } catch { spin = null }
}

/** Spin-ups begun or stopped: one waiting for the context starts only if it is still the latest. */
let spins = 0

/** A spin-up starting this late, s, comes in over SPIN_LATE_FADE_S, not at once mid-climb. */
export const SPIN_LATE_S = 0.3
export const SPIN_LATE_FADE_S = 0.03

/** The whine laid out from `t` (when the hold began), sounding from `now`. */
function spinAt(ac: AudioContext, t: number, ms: number, asideAtMs: number | null, now: number = t): void {
  try {
    const end = t + ms / 1000
    const b = bus(ac, 0, 0.5)
    if (now - t > SPIN_LATE_S) {
      b.gain.setValueAtTime(0.0001, now)
      b.gain.exponentialRampToValueAtTime(0.5, now + SPIN_LATE_FADE_S)
    }
    const lp = ac.createBiquadFilter()
    lp.type = 'lowpass'
    lp.Q.setValueAtTime(1.2, t)
    lp.frequency.setValueAtTime(320, t)
    lp.frequency.exponentialRampToValueAtTime(2800, end)
    const g = ac.createGain()
    const L = SPIN_LEVELS
    g.gain.setValueAtTime(0.0001, t)
    g.gain.exponentialRampToValueAtTime(L.start, t + 0.3)
    const aside = asideAtMs !== null && warmBuf ? t + asideAtMs / 1000 : null
    if (aside !== null && aside > t + 0.35 && aside + WARMUP_S < end - 0.1) {
      // Under the warm-up: down as it begins, back up as it ends, then the climb.
      g.gain.setValueAtTime(L.start, aside - 0.05)
      g.gain.exponentialRampToValueAtTime(L.aside, aside + 0.1)
      g.gain.setValueAtTime(L.aside, aside + WARMUP_S - 0.25)
      g.gain.exponentialRampToValueAtTime(L.start, aside + WARMUP_S)
    }
    g.gain.exponentialRampToValueAtTime(L.top, end)
    lp.connect(g); g.connect(b)
    const oscs: OscillatorNode[] = []
    for (const [type, mul, detune] of [['triangle', 1, -6], ['triangle', 1, 6], ['sine', 2, 0]] as const) {
      const o = ac.createOscillator()
      o.type = type
      o.detune.setValueAtTime(detune, t)
      o.frequency.setValueAtTime(70 * mul, t)
      o.frequency.exponentialRampToValueAtTime(440 * mul, end)
      o.connect(lp)
      o.start(t)
      oscs.push(o)
    }
    spin = { bus: b, oscs }
  } catch { spin = null }
}

/** The whine stops: cut as the pod arms, or wound down (let go early). */
export function spinStop(letGo: boolean): void {
  spins++
  const s = spin
  spin = null
  if (!s) return
  try {
    const t = s.bus.context.currentTime, fall = letGo ? 0.45 : 0.08
    s.bus.gain.cancelScheduledValues(t)
    s.bus.gain.setValueAtTime(Math.max(0.0001, s.bus.gain.value), t)
    s.bus.gain.exponentialRampToValueAtTime(0.0001, t + fall)
    for (const o of s.oscs) {
      if (letGo) { o.frequency.cancelScheduledValues(t); o.frequency.setValueAtTime(Math.max(20, o.frequency.value), t); o.frequency.exponentialRampToValueAtTime(Math.max(20, o.frequency.value * 0.25), t + fall) }
      o.stop(t + fall + 0.03)
    }
  } catch { /* already stopped */ }
}

/* ---- the held panel's cover and toggle ---- */

/** The cover flips open over `ms`: a light hinge swish, then a bright latch click as it seats. */
export function coverOpen(ms = 120): void {
  soon((ac, t) => {
    const b = bus(ac, 0.15, 0.7)
    const seat = Math.max(0.1, ms / 1000 - 0.03)
    noise(ac, b, t, Math.min(0.6, Math.max(0.11, seat)), 900, 3800, 0.06, 'bandpass', 0.03, 2)
    tone(ac, b, t + seat, 0.018, 4200, 2600, 0.09, 'square', 0.001)
    noise(ac, b, t + seat, 0.03, 6000, 3000, 0.12, 'highpass', 0.001)
  })
}

/** The cover snaps shut: heavier and lower than the open, a knock and a dull clack. */
export function coverClose(): void {
  soon((ac, t) => {
    const b = bus(ac, 0.15, 0.85)
    tone(ac, b, t, 0.12, 190, 70, 0.32, 'sine', 0.002)
    noise(ac, b, t, 0.07, 1400, 500, 0.2, 'lowpass', 0.001)
    tone(ac, b, t + 0.004, 0.025, 1300, 800, 0.06, 'triangle', 0.001)
  })
}

/** The toggle under the lid flips on (a second into the hold): two small clicks. */
export function armClick(): void {
  soon((ac, t) => {
    const b = bus(ac, 0.15, 0.6)
    noise(ac, b, t, 0.012, 7000, 4000, 0.14, 'highpass', 0.001)
    noise(ac, b, t + 0.028, 0.014, 5000, 2500, 0.1, 'highpass', 0.001)
    tone(ac, b, t + 0.03, 0.05, 880, 880, 0.02, 'sine', 0.002)
  })
}

/* ---- the pod warming up: a recording (public/audio/swarm/CREDITS.md) ---- */

/** The warm-up's level into the pod's bus. */
export const WARMUP_LEVEL = 0.5
let warmBuf: AudioBuffer | null = null
let warmLoading: Promise<void> | null = null
let warm: { src: AudioBufferSourceNode; gain: GainNode } | null = null

function warmUpUrl(): string {
  return `${import.meta.env.BASE_URL}audio/swarm/pod-warmup.mp3`
}

/** Fetch the warm-up once (the panel in hand, a hold): a failure is asked again the next time. */
export function preloadWarmUp(): void {
  if (warmBuf || warmLoading) return
  // Only where a sound may play (ctx: mute all, Sound effects, TV, a hidden page): elsewhere nothing is fetched.
  const into = ctx()
  if (!into) return
  warmLoading = (async () => {
    try {
      const res = await fetch(warmUpUrl())
      if (res.ok) warmBuf = await decodeAudio(into, await res.arrayBuffer())
    } catch { /* left out: the click alone */ } finally { if (!warmBuf) warmLoading = null }
  })()
}

/**
 * The pod warming up, with the toggle's click (owner, 2026-12-17): 1.24 s, so begun at 1 s it is over before the
 * salvo; cut short by a let-go or the salvo (warmUpStop). Through the same gates as every sound here (ctx).
 */
export function warmUp(): void {
  warmUpStop(0.03)
  const ac = ctx()
  if (!ac) return
  preloadWarmUp()
  if (!warmBuf) return
  const buf = warmBuf
  // While the browser holds the context back it waits for it (lib/audioWake) and starts as far in as it is late, so
  // it ends with the salvo; past the cap it is left out. A warmUpStop meanwhile keeps it from starting.
  const hold = warms
  try {
    whenRunning(ac, (c, t, late) => {
      if (late >= buf.duration) return
      try {
        const b = bus(c, 0.1, WARMUP_LEVEL)
        const src = c.createBufferSource()
        src.buffer = buf
        src.connect(b)
        src.onended = () => { if (warm?.src === src) warm = null }
        src.start(t, late)
        warm = { src, gain: b }
      } catch { warm = null }
    }, { still: () => hold === warms && sfxAllowed() })
  } catch { warm = null }
}

/** Warm-ups begun or stopped: one waiting for the context starts only if it is still the latest. */
let warms = 0

/** The warm-up faded out over `fall` s, if it still plays. */
export function warmUpStop(fall = 0.12): void {
  warms++
  const w = warm
  warm = null
  if (!w) return
  try {
    const t = w.gain.context.currentTime
    w.gain.gain.cancelScheduledValues(t)
    w.gain.gain.setValueAtTime(Math.max(0.0001, w.gain.gain.value), t)
    w.gain.gain.exponentialRampToValueAtTime(0.0001, t + fall)
    w.src.stop(t + fall + 0.02)
  } catch { /* already over */ }
}

/* ---- launch, flight, impact ---- */

/** A missile leaves its shoulder (`side` 1 right, -1 left): a thump and a rush, at its own pitch. */
export function launch(side: 1 | -1): void {
  soon((ac, t) => launchAt(ac, t, side))
}
function launchAt(ac: AudioContext, t: number, side: 1 | -1): void {
  // At 20 a second (owner, 2026-12-16): a short, light thump each, LAUNCH_VOICES at most sounding, so the barrage is a
  // run of distinct knocks, never a machine gun's roar; the rush of air only every RUSH_EVERY missiles.
  const { voice, stolen } = launchPool.take()
  if (stolen) { const old = launchStops[voice]; launchStops[voice] = null; old?.() }
  try {
    const b = bus(ac, side * 0.65, 0.55), k = between(0.92, 1.1)
    const srcs: AudioScheduledSourceNode[] = [tone(ac, b, t, 0.05, 150 * k, 70, 0.22, 'sine', 0.001), noise(ac, b, t, 0.03, 4200, 2600, 0.035, 'highpass', 0.001)]
    if (++launches % RUSH_EVERY === 0) srcs.push(noise(ac, b, t, 0.16, 700 * k, 3200 * k, 0.07, 'bandpass', 0.01, 1.2))
    const done = (): void => { if (launchStops[voice] === stop) { launchStops[voice] = null; launchPool.free(voice) } }
    const stop = (): void => { for (const x of srcs) { try { x.stop() } catch { /* over */ } } done() }
    launchStops[voice] = stop
    let left = srcs.length
    for (const x of srcs) x.onended = () => { if (--left <= 0) done() }
  } catch { launchPool.free(voice) }
}

/** Missiles a launch's rush of air waits for: one in four, five a second at 50 ms. */
export const RUSH_EVERY = 4
let launches = 0

/** A missile's hiss for its flight of `tf` s, panned from its shoulder toward `endPan`, rising as it closes in. */
export function flight(side: 1 | -1, endPan: number, tf: number): void {
  soon((ac, t) => flightAt(ac, t, side, endPan, tf))
}
function flightAt(ac: AudioContext, t: number, side: 1 | -1, endPan: number, tf: number): void {
  const { voice, stolen } = flightPool.take()
  // The oldest gives way: let go of first, so its stop does not free the voice the new one now holds.
  if (stolen) { const old = flightStops[voice]; flightStops[voice] = null; old?.() }
  try {
    const end = t + tf
    const g = ac.createGain()
    g.gain.setValueAtTime(0.0001, t)
    g.gain.exponentialRampToValueAtTime(0.035, t + 0.08)
    g.gain.exponentialRampToValueAtTime(0.022, t + tf * 0.6)
    g.gain.exponentialRampToValueAtTime(0.0001, end)
    let tail: AudioNode = g
    if (typeof ac.createStereoPanner === 'function') {
      const p = ac.createStereoPanner()
      p.pan.setValueAtTime(side * 0.8, t)
      p.pan.linearRampToValueAtTime(Math.max(-1, Math.min(1, endPan)), end)
      g.connect(p)
      tail = p
    }
    tail.connect(smashOut(ac))
    const src = ac.createBufferSource()
    src.buffer = noiseOf(ac)
    src.loop = true
    const f = ac.createBiquadFilter()
    f.type = 'bandpass'
    f.Q.setValueAtTime(3, t)
    const k = between(0.92, 1.1)
    f.frequency.setValueAtTime(1800 * k, t)
    f.frequency.exponentialRampToValueAtTime(4800 * k, end)
    src.connect(f); f.connect(g)
    src.start(t, Math.random() * 1.5)
    src.stop(end + 0.03)
    const done = (): void => { if (flightStops[voice] === stop) { flightStops[voice] = null; flightPool.free(voice) } }
    const stop = (): void => { try { g.gain.cancelScheduledValues(ac.currentTime); g.gain.setValueAtTime(0.0001, ac.currentTime); src.stop() } catch { /* over */ } done() }
    flightStops[voice] = stop
    src.onended = done
  } catch { flightPool.free(voice) }
}

/** The least time between two whole impacts, s. */
export const IMPACT_GAP_S = 0.09
let lastImpact = -Infinity

const BREAKS = ['shatter-1', 'shatter-2', 'shatter-3', 'shatter-4', 'shatter-5', 'shatter-6'] as const

/** A strike lands (`burst`: in the air, nothing hit): a crack and a boom at its own pitch and level, panned to `pan`. */
export function impact(burst: boolean, pan: number): void {
  soon((ac, t) => impactAt(ac, t, burst, pan))
}
function impactAt(ac: AudioContext, t: number, burst: boolean, pan: number): void {
  // Strikes land up to 20 a second: one whole impact per IMPACT_GAP_S at most, the rest left to the flashes, so the
  // recordings never smear into noise (owner, 2026-12-16).
  if (t - lastImpact < IMPACT_GAP_S) return
  lastImpact = t
  const { voice, stolen } = impactPool.take()
  // The oldest gives way: let go of first, so its stop does not free the voice the new one now holds.
  if (stolen) { const old = impactStops[voice]; impactStops[voice] = null; old?.() }
  try {
    const b = bus(ac, pan * 0.85, burst ? 0.55 : 0.8)
    const bufs = smashBuffersNow()
    const srcs: AudioScheduledSourceNode[] = []
    const play = (name: keyof typeof bufs, at: number, gain: number, rate: number): void => {
      const buf = bufs[name]
      if (!buf) return
      const s = ac.createBufferSource()
      s.buffer = buf
      s.playbackRate.setValueAtTime(rate, at)
      const g = ac.createGain()
      g.gain.setValueAtTime(gain, at)
      s.connect(g); g.connect(b)
      s.start(at)
      srcs.push(s)
    }
    if (!burst) play('crack', t, between(0.35, 0.55), between(0.85, 1.3))
    play('boom', t + 0.004, between(0.55, 0.85) * (burst ? 0.7 : 1), burst ? between(1.15, 1.45) : between(0.78, 1.12))
    if (!burst && Math.random() < 0.35) play(BREAKS[Math.floor(Math.random() * BREAKS.length)], t + between(0.01, 0.05), between(0.14, 0.24), between(0.9, 1.4))
    // Synthesised under it, so it lands even before the recordings have come: a thump and a burst of grit.
    srcs.push(tone(ac, b, t, 0.22, between(110, 150), 38, burst ? 0.2 : 0.38, 'sine', 0.003))
    srcs.push(noise(ac, b, t, burst ? 0.18 : 0.3, between(2200, 3400), 300, burst ? 0.12 : 0.18, 'lowpass', 0.002))
    const done = (): void => { if (impactStops[voice] === stop) { impactStops[voice] = null; impactPool.free(voice) } }
    const stop = (): void => { for (const s of srcs) { try { s.stop() } catch { /* over */ } } done() }
    impactStops[voice] = stop
    let left = srcs.length
    for (const s of srcs) s.onended = () => { if (--left <= 0) done() }
  } catch { impactPool.free(voice) }
}
