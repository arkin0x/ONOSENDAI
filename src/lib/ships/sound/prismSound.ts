/**
 * prismSound.ts - TRIARCH's dual PRISM laser, heard: recordings, driven by how far the fans have closed (the design's
 * sound note, cruiser-design-2027-01-02 round 2 lasers/00-dual-prism.png; owner's standing rule, 2026-12-29: layered
 * real recordings, never a synth-only final). The files are public/audio/triarch (CREDITS.md there; sound/triarchFiles.ts).
 *
 * | When | What |
 * |---|---|
 * | the fan opens (a tap, or the start of a hold) | five struck bowls in a wide open chord, one note for each color: G3 red, D4 yellow, A4 green, E5 blue, B5 violet (a stack of fifths), strummed from the red up, under a shimmer of wind chimes |
 * | the rays close (held) | the five notes slide toward each other, onto the green ray's A4: each bowl's recording played faster or slower, never synthesised. The chimes thin out. Each pulse strikes one of the five again, softly, at where its note has slid to: an arpeggio that tightens into one note |
 * | locked (3 s) | one bowed-glass note an octave over the unison, still rising a little, over a low transformer hum; an arc welder's crackle while the beam is landing on something |
 * | let go | a glass tapped, softly, as the fans open; a tap's chord rings out by itself |
 *
 * How far the fans have closed is the laser's own number (triarch/prism.ts prismAt: the fan's angle, 36 degrees to 0),
 * read from what the firing writes (prismFx) while it is held. Through the same gate and bus as every other sound
 * effect (lib/sfx.ts sfxAllowed, smashSound.ts smashOut). A failure is silent.
 */

import { audioContext } from '../../audioContext'
import { wakeAudio } from '../../audioWake'
import { sfxAllowed } from '../../sfx'
import { smashOut } from '../../blueprint/smashSound'
import { PRISM_FOCUS_S, PRISM_STEPS, prismAt, prismFx } from '../triarch/prism'
import { LOOP_PAD_S, PRISM_ARC_LOOP_S, PRISM_FILES, PRISM_LOOP_S, triarchFile, triarchFileNow, type PrismFile } from './triarchFiles'

/** How loud the laser is, and the parts of it against each other. */
export const PRISM_LEVEL = 0.72
export const PRISM_PARTS = { bowl: 0.5, chimes: 1, pulse: 0.3, glass: 0.6, hum: 0.6, arc: 0.4, release: 0.6 }

/**
 * The five rays' notes, inboard to outboard as the spectrum runs (prism.ts PRISM_SPECTRUM: violet, blue, green, yellow,
 * red): which bowl, how fast it is played with the fan wide open, how fast once the rays have met (every one on A4),
 * where it sits left to right, and how loud it is against the others (the low bowl rings loudest).
 * bowlA is on A3 at its own speed, bowlB on E5.
 */
export const PRISM_NOTES: ReadonlyArray<{ file: 'bowlA' | 'bowlB'; open: number; lock: number; pan: number; level: number }> = [
  { file: 'bowlB', open: 987.77 / 659.26, lock: 440 / 659.26, pan: 0, level: 1.3 },
  { file: 'bowlB', open: 1, lock: 440 / 659.26, pan: -0.25, level: 1.2 },
  { file: 'bowlA', open: 2, lock: 2, pan: 0.25, level: 0.9 },
  { file: 'bowlA', open: 293.66 / 220, lock: 2, pan: -0.5, level: 0.8 },
  { file: 'bowlA', open: 196 / 220, lock: 2, pan: 0.5, level: 0.7 },
]
/** The chord is strummed from the red ray up: this long between one note and the next, s. */
export const PRISM_STRUM_S = 0.016
/** Held less than this, s, letting go has no sound of its own: a tap is its chord alone. */
export const PRISM_TAP_S = 0.35
/** How long after a ray last landed the arc still crackles, ms. */
export const PRISM_HIT_MS = 350
/** How often the sound reads the laser while it is held, ms. */
const TICK_MS = 40

const clamp01 = (n: number): number => (Number.isFinite(n) ? Math.min(1, Math.max(0, n)) : 0)
const ease = (a: number, b: number, x: number): number => { const k = clamp01((x - a) / (b - a)); return k * k * (3 - 2 * k) }

/** How far the fans have closed `held` seconds into a hold, 0 (wide open) to 1 (the rays are one). */
export const prismClosed = (held: number): number => 1 - prismAt(held).fan / PRISM_STEPS[0].fan

/** How fast ray `i`'s bowl is played with the fans closed by `k`: its own note sliding evenly (in pitch) onto the unison. */
export const prismRate = (i: number, k: number): number => { const n = PRISM_NOTES[i]; return n.open * Math.pow(n.lock / n.open, clamp01(k)) }

/** Every part's level, and the glass's speed, with the fans closed by `k`, locked for `lockedS` seconds, a ray landing or not. Plain, for the checks. */
export function prismMix(k: number, lockedS: number, hit: boolean): { bowls: number; chimes: number; glass: number; glassRate: number; hum: number; arc: number } {
  const c = clamp01(k), lock = ease(0.8, 1, c)
  return {
    bowls: 1 - 0.8 * lock,
    chimes: Math.pow(1 - c, 1.5),
    glass: lock,
    // The one note rises into place as the rays meet (three semitones), and goes on rising a semitone over the next eight seconds.
    glassRate: Math.pow(2, (-3 * (1 - ease(0.6, 1, c)) + clamp01(lockedS / 8)) / 12),
    hum: lock,
    arc: c >= 1 && hit ? 1 : 0,
  }
}

export type PrismBuffers = Partial<Record<PrismFile, AudioBuffer | null>>

/** One hold's sound as a graph: what the calls below drive in the app, and what the checks render offline. */
export interface PrismVoice {
  /** The fans closed by `k`, locked for `lockedS` s, a ray landing or not, from `t` on the context's clock. */
  set(k: number, lockedS: number, hit: boolean, t: number): void
  /** The `n`th pulse of the hold: one of the five notes struck again, softly, at where it has slid to. */
  pulse(k: number, n: number, t: number): void
  /** Let go after `heldS` seconds with the fans closed by `k`. Gives the seconds until it is silent; stop() after that. */
  release(k: number, heldS: number, t: number): number
  stop(): void
}

/** Build one hold's sound on `ac`, its chord struck at `t0`, into `dest`. A part whose file has not come is left out. */
export function buildPrismVoice(ac: BaseAudioContext, bufs: PrismBuffers, dest: AudioNode, t0: number): PrismVoice {
  const nodes: AudioNode[] = [], sources: AudioBufferSourceNode[] = []
  const keep = <T extends AudioNode>(n: T): T => { nodes.push(n); return n }
  const gain = (v: number, to: AudioNode): GainNode => { const g = keep(ac.createGain()); g.gain.value = v; g.connect(to); return g }
  const play = (file: PrismFile, to: AudioNode, at: number, loopS = 0): AudioBufferSourceNode | null => {
    const buf = bufs[file]
    if (!buf) return null
    const src = keep(ac.createBufferSource())
    src.buffer = buf
    if (loopS > 0) { src.loop = true; src.loopStart = LOOP_PAD_S; src.loopEnd = Math.min(LOOP_PAD_S + loopS, buf.duration) }
    src.connect(to)
    src.start(at, loopS > 0 ? LOOP_PAD_S : 0)
    sources.push(src)
    return src
  }
  const out = gain(PRISM_LEVEL, dest)
  const bowlBus = gain(1, out)
  const bowls = PRISM_NOTES.map((n, i) => {
    const where = keep(ac.createStereoPanner())
    where.pan.value = n.pan
    where.connect(gain(PRISM_PARTS.bowl * n.level, bowlBus))
    const src = play(n.file, where, t0 + (PRISM_NOTES.length - 1 - i) * PRISM_STRUM_S)
    if (src) src.playbackRate.value = n.open
    return src
  })
  const chimeOut = gain(PRISM_PARTS.chimes, out)
  play('chimes', chimeOut, t0 + 0.02)
  const glassOut = gain(0, out), humOut = gain(0, out), arcOut = gain(0, out)
  const glass = play('glass', glassOut, t0, PRISM_LOOP_S)
  play('hum', humOut, t0, PRISM_LOOP_S)
  play('arc', arcOut, t0, PRISM_ARC_LOOP_S)
  let stopped = false, released = false
  /** The pulses still sounding: each one's own end. */
  const pulses = new Set<() => void>()
  const set = (p: AudioParam, v: number, t: number, tc: number): void => { p.setTargetAtTime(v, t, tc) }

  return {
    set(k, lockedS, hit, t) {
      if (stopped || released) return
      const m = prismMix(k, lockedS, hit)
      bowls.forEach((src, i) => { if (src) set(src.playbackRate, prismRate(i, k), t, 0.05) })
      set(bowlBus.gain, m.bowls, t, 0.1)
      set(chimeOut.gain, PRISM_PARTS.chimes * m.chimes, t, 0.1)
      set(glassOut.gain, PRISM_PARTS.glass * m.glass, t, 0.09)
      if (glass) set(glass.playbackRate, m.glassRate, t, 0.08)
      set(humOut.gain, PRISM_PARTS.hum * m.hum, t, 0.09)
      set(arcOut.gain, PRISM_PARTS.arc * m.arc, t, m.arc > 0 ? 0.015 : 0.09)
    },
    pulse(k, n, t) {
      if (stopped || released) return
      const i = PRISM_NOTES.length - 1 - (((n % PRISM_NOTES.length) + PRISM_NOTES.length) % PRISM_NOTES.length)
      const buf = bufs[PRISM_NOTES[i].file]
      if (!buf) return
      const src = ac.createBufferSource(), g = ac.createGain()
      src.buffer = buf
      src.playbackRate.value = prismRate(i, k)
      const level = PRISM_PARTS.pulse * PRISM_NOTES[i].level * (1 - 0.55 * clamp01(k))
      g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(level, t + 0.004); g.gain.exponentialRampToValueAtTime(0.0008, t + 0.75)
      src.connect(g); g.connect(out)
      // Let go of when it ends, so a long hold never gathers them.
      const done = (): void => { if (!pulses.delete(done)) return; try { src.stop() } catch { /* ended */ } try { src.disconnect(); g.disconnect() } catch { /* gone */ } }
      pulses.add(done)
      src.onended = done
      src.start(t); src.stop(t + 0.8)
    },
    release(k, heldS, t) {
      if (stopped || released) return 0
      released = true
      const tap = clamp01(k) < 0.5
      // A tap's chord rings out; a held beam opens again quickly.
      for (const g of [bowlBus, chimeOut]) { g.gain.cancelScheduledValues(t); g.gain.setTargetAtTime(0, t, tap ? 0.55 : 0.12) }
      for (const g of [glassOut, humOut, arcOut]) { g.gain.cancelScheduledValues(t); g.gain.setTargetAtTime(0, t, 0.05) }
      if (heldS >= PRISM_TAP_S) play('release', gain(PRISM_PARTS.release * (0.5 + 0.5 * clamp01(k)), out), t)
      const tail = tap ? 2.6 : 2
      for (const src of sources) { try { src.stop(t + tail) } catch { /* ended */ } }
      return tail
    },
    stop() {
      if (stopped) return
      stopped = true
      for (const src of sources) { try { src.stop() } catch { /* ended, or never started */ } }
      for (const n of nodes) { try { n.disconnect() } catch { /* gone */ } }
      nodes.length = 0; sources.length = 0
      for (const done of [...pulses]) done()
    },
  }
}

interface Live { ac: AudioContext; voice: PrismVoice; timer: ReturnType<typeof setInterval>; pulses: number; k: number; held: number }
let live: Live | null = null
/** Holds let go and still ringing: each stops itself; a new hold hurries them out. */
const ringing = new Set<{ voice: PrismVoice; timer: ReturnType<typeof setTimeout> }>()

function ctx(): AudioContext | null {
  if (!sfxAllowed()) return null
  try {
    const ac = audioContext()
    if (!ac) return null
    wakeAudio(ac)
    return ac.state === 'running' ? ac : null
  } catch { return null }
}

/** The laser's files on `ac`, as far as they have come; the rest are asked for. */
function buffersNow(ac: AudioContext): PrismBuffers {
  const bufs: PrismBuffers = {}
  for (const k of Object.keys(PRISM_FILES) as PrismFile[]) {
    bufs[k] = triarchFileNow(ac, PRISM_FILES[k])
    if (!bufs[k]) void triarchFile(ac, PRISM_FILES[k])
  }
  return bufs
}

function letGo(): void {
  const l = live
  live = null
  if (!l) return
  clearInterval(l.timer)
  try {
    const tail = l.voice.release(l.k, l.held, l.ac.currentTime)
    const r = { voice: l.voice, timer: setTimeout(() => { ringing.delete(r); l.voice.stop() }, Math.ceil(tail * 1000) + 100) }
    ringing.add(r)
    // Never a pile of them: past four still ringing (taps as fast as they come), the oldest is cut.
    while (ringing.size > 4) { const old = ringing.values().next().value!; clearTimeout(old.timer); ringing.delete(old); old.voice.stop() }
  } catch { l.voice.stop() }
}

/** One look at the laser while it is held: the sound follows how far the fans have closed. Exported for tests. */
export function prismSoundTick(now: number = performance.now()): void {
  const l = live
  if (!l) return
  try {
    if (!sfxAllowed() || l.ac.state !== 'running') { letGo(); return }
    if (!prismFx.held) return
    l.held = prismFx.t
    l.k = prismClosed(l.held)
    l.voice.set(l.k, Math.max(0, l.held - PRISM_FOCUS_S), now - prismFx.hitAt < PRISM_HIT_MS, l.ac.currentTime)
  } catch { /* silent */ }
}

/** LASER taken hold of (`on`): the open chord, and the sound follows the hold from there. Let go: the fans open. */
export function prismHold(on: boolean): void {
  try {
    if (!on) { letGo(); return }
    if (live) return
    const ac = ctx()
    if (!ac) return
    const bufs = buffersNow(ac)
    // Until the bowls have come there is no chord to slide: silent, as any sound that fails.
    if (!bufs.bowlA && !bufs.bowlB) return
    const voice = buildPrismVoice(ac, bufs, smashOut(ac), ac.currentTime)
    live = { ac, voice, timer: setInterval(() => prismSoundTick(), TICK_MS), pulses: 0, k: 0, held: 0 }
  } catch { live = null }
}

/** One pulse at `held` seconds into the hold. The first is the chord itself. */
export function prismPulseSound(held: number): void {
  const l = live
  if (!l) return
  try {
    l.held = held
    l.k = prismClosed(held)
    if (held < 0.12) return
    l.voice.pulse(l.k, l.pulses++, l.ac.currentTime)
  } catch { /* silent */ }
}

/** For tests: nothing held, nothing ringing. */
export function resetPrismSoundForTest(): void {
  if (live) { clearInterval(live.timer); live.voice.stop(); live = null }
  for (const r of ringing) { clearTimeout(r.timer); r.voice.stop() }
  ringing.clear()
}
