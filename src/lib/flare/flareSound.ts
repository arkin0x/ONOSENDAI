/**
 * flareSound.ts - a beacon flare's sounds (owner, 2026-12-11: "place it and
 * have it fizz with a sound ... and then a big sci-fi sizzle sound as it goes
 * off and displays its full display, and the sound gradually fades out after
 * it happens. a baseline flare sound while near should happen"; and "the 10
 * second countdown doesnt make sense with the POW": it fizzes for as long as
 * its work runs):
 *
 *   the fuse      a sputtering fizz from the moment it is placed until its
 *                 work is done (fuseFizz);
 *   the ignition  as it goes off, a big sci-fi sizzle: a rush of noise sweeping up, a
 *                 falling zap, a low thump and a ringing shimmer, all fading
 *                 out over IGNITE_FADE_S (igniteSizzle);
 *   the burn      a quiet crackling hum while you are near a lit flare, yours
 *                 or anyone's: louder nearer, silent from HUM_RANGE gibsons
 *                 (flareHum, humLevel). It stops when the flare ends.
 *
 * All synthesised on the spot, as the smash's charge and the quarry's beeps
 * are (lib/blueprint/smashSound.ts): no file to fetch, nothing to license.
 * Through the one audio context (lib/audioContext.ts) and the smash's
 * limiter (smashOut), and only past the sound-effect gates (lib/sfx.ts
 * sfxAllowed: not TV, a visible page, Sound effects on, MUTE ALL off). The
 * app has no volume of its own; the levels sit with its other effects. The
 * hum's level is set a few times a second (scene/Flares.tsx), never per
 * frame, and it falls silent and lets its nodes go the moment a gate closes.
 */

import { audioContext } from '../audioContext'
import { wakeAudio, whenRunning } from '../audioWake'
import { sfxAllowed } from '../sfx'
import { smashOut } from '../blueprint/smashSound'

/** How long the ignition's sizzle takes to fade out, seconds. */
export const IGNITE_FADE_S = 4.5
/** Beyond this many gibsons from a lit flare's column its hum is silent (owner, 2026-12-11: "audible in a 64 gibson radius"). */
export const HUM_RANGE = 64
/** The hum's level right at a flare: quieter than a footstep. */
export const HUM_PEAK = 0.05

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

/** Two seconds of white noise, made once for a context. */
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

/** Two seconds of crackle, made once for a context: silence broken by short pops of noise, as a flare spits. */
const crackles = new WeakMap<BaseAudioContext, AudioBuffer>()
function crackleOf(ac: BaseAudioContext): AudioBuffer {
  let b = crackles.get(ac)
  if (!b) {
    const n = ac.sampleRate * 2
    b = ac.createBuffer(1, n, ac.sampleRate)
    const d = b.getChannelData(0)
    // About 34 pops a second, each a few milliseconds of noise dying away, some louder than the rest.
    for (let k = 0; k < 68; k++) {
      const at = Math.floor(Math.random() * n)
      const len = Math.floor(ac.sampleRate * (0.002 + Math.random() * 0.006))
      const amp = 0.25 + Math.random() * Math.random() * 0.75
      for (let i = 0; i < len && at + i < n; i++) d[at + i] += (Math.random() * 2 - 1) * amp * (1 - i / len) ** 2
    }
    crackles.set(ac, b)
  }
  return b
}


/** A looping noise source through a filter into a gain, started at `t0`. */
function noiseVoice(ac: BaseAudioContext, buf: AudioBuffer, type: BiquadFilterType, freq: number, q: number, t0: number): { src: AudioBufferSourceNode; filter: BiquadFilterNode; gain: GainNode } {
  const src = ac.createBufferSource()
  src.buffer = buf
  src.loop = true
  const filter = ac.createBiquadFilter()
  filter.type = type
  filter.frequency.setValueAtTime(freq, t0)
  filter.Q.setValueAtTime(q, t0)
  const gain = ac.createGain()
  gain.gain.setValueAtTime(0.0001, t0)
  src.connect(filter); filter.connect(gain)
  src.start(t0, Math.random() * 1.5)
  return { src, filter, gain }
}

/**
 * The fuse's fizz, from now until it is stopped (the flare's work done, or it
 * goes out): a hiss that sputters, with the flare's crackle over it. Returns
 * how to stop it; stopping twice does nothing. Silent, with a stop that does
 * nothing, while a gate is closed.
 */
export function fuseFizz(): () => void {
  const ac = ctx()
  if (!ac) return () => {}
  const srcs: AudioScheduledSourceNode[] = []
  let bus: GainNode | null = null
  let stopped = false
  // While the browser holds the context back it waits for it (lib/audioWake), however long, until the fuse is stopped:
  // stopped meanwhile, it never starts.
  try { whenRunning(ac, (c, t) => { if (!stopped) bus = fizzAt(c, t + 0.01, srcs) }, { lateMs: Infinity, still: () => !stopped && sfxAllowed() }) } catch { /* silent */ }
  return () => {
    if (stopped) return
    stopped = true
    const t = ac.currentTime
    try { bus?.gain.setTargetAtTime(0.0001, t, 0.03) } catch { /* gone */ }
    for (const s of srcs) { try { s.stop(t + 0.2) } catch { /* already done */ } }
    // Its bus let go once the voices have stopped, so a fuse a minute is not one more node on the limiter each time.
    const b = bus
    if (b) setTimeout(() => { try { b.disconnect() } catch { /* already gone */ } }, FUSE_LET_GO_MS)
  }
}

/** The fizz's voices from `t0` into `srcs`; its bus, or null where it could not be made. */
function fizzAt(ac: AudioContext, t0: number, srcs: AudioScheduledSourceNode[]): GainNode | null {
  let bus: GainNode | null = null
  try {
    bus = ac.createGain()
    bus.gain.setValueAtTime(0.0001, t0)
    bus.gain.exponentialRampToValueAtTime(1, t0 + 0.15)
    bus.connect(smashOut(ac))
    const hiss = noiseVoice(ac, noiseOf(ac), 'bandpass', 3800, 1.3, t0)
    hiss.gain.gain.setValueAtTime(0.016, t0)
    // Sputters: two slow wobbles a little out of step shake the hiss's level, so it never holds steady.
    for (const [hz, depth] of [[6.3, 0.007], [10.9, 0.005]] as const) {
      const w = ac.createOscillator()
      w.type = 'sine'
      w.frequency.setValueAtTime(hz, t0)
      const d = ac.createGain()
      d.gain.setValueAtTime(depth, t0)
      w.connect(d); d.connect(hiss.gain.gain)
      w.start(t0)
      srcs.push(w)
    }
    hiss.gain.connect(bus)
    srcs.push(hiss.src)
    const spit = noiseVoice(ac, crackleOf(ac), 'highpass', 1800, 0.7, t0)
    spit.gain.gain.setValueAtTime(0.07, t0)
    spit.gain.connect(bus)
    srcs.push(spit.src)
  } catch { /* silent */ }
  return bus
}

/** How long after a fuse stops its bus is disconnected, ms: past its voices' stop and fade. */
export const FUSE_LET_GO_MS = 400

/** The ignition: a big sci-fi sizzle, fading out over IGNITE_FADE_S. Silent while a gate is closed. */
export function igniteSizzle(): void {
  soon((ac, t) => sizzleAt(ac, t + 0.01))
}
function sizzleAt(ac: AudioContext, t0: number): void {
  const fade = t0 + IGNITE_FADE_S
  try {
    const out = smashOut(ac)
    // The rush: noise sweeping up through a band as it catches, then a bright hiss dying away slowly.
    const rush = noiseVoice(ac, noiseOf(ac), 'bandpass', 500, 1.1, t0)
    rush.filter.frequency.exponentialRampToValueAtTime(7000, t0 + 0.4)
    rush.filter.frequency.exponentialRampToValueAtTime(3200, fade)
    rush.gain.gain.exponentialRampToValueAtTime(0.16, t0 + 0.06)
    rush.gain.gain.exponentialRampToValueAtTime(0.08, t0 + 0.6)
    rush.gain.gain.exponentialRampToValueAtTime(0.0001, fade)
    rush.gain.connect(out)
    rush.src.stop(fade + 0.05)
    // The sizzle: crackle on top, thick at first and thinning out.
    const spit = noiseVoice(ac, crackleOf(ac), 'highpass', 2200, 0.7, t0)
    spit.gain.gain.exponentialRampToValueAtTime(0.32, t0 + 0.05)
    spit.gain.gain.exponentialRampToValueAtTime(0.12, t0 + 1.2)
    spit.gain.gain.exponentialRampToValueAtTime(0.0001, fade)
    spit.gain.connect(out)
    spit.src.stop(fade + 0.05)
    // The zap: a saw falling from high to low, through a closing lowpass.
    const zap = ac.createOscillator()
    zap.type = 'sawtooth'
    zap.frequency.setValueAtTime(2200, t0)
    zap.frequency.exponentialRampToValueAtTime(70, t0 + 0.7)
    const zf = ac.createBiquadFilter()
    zf.type = 'lowpass'
    zf.frequency.setValueAtTime(6000, t0)
    zf.frequency.exponentialRampToValueAtTime(300, t0 + 0.8)
    const zg = ac.createGain()
    zg.gain.setValueAtTime(0.0001, t0)
    zg.gain.exponentialRampToValueAtTime(0.07, t0 + 0.01)
    zg.gain.exponentialRampToValueAtTime(0.0001, t0 + 0.9)
    zap.connect(zf); zf.connect(zg); zg.connect(out)
    zap.start(t0); zap.stop(t0 + 0.95)
    // The thump: a low sine dropping, for weight.
    const sub = ac.createOscillator()
    sub.type = 'sine'
    sub.frequency.setValueAtTime(120, t0)
    sub.frequency.exponentialRampToValueAtTime(38, t0 + 0.5)
    const sg = ac.createGain()
    sg.gain.setValueAtTime(0.0001, t0)
    sg.gain.exponentialRampToValueAtTime(0.2, t0 + 0.012)
    sg.gain.exponentialRampToValueAtTime(0.0001, t0 + 0.7)
    sub.connect(sg); sg.connect(out)
    sub.start(t0); sub.stop(t0 + 0.75)
    // The shimmer: a high ringing tone, warbling fast, that rings on and fades with the rush.
    const ring = ac.createOscillator()
    ring.type = 'sine'
    ring.frequency.setValueAtTime(1660, t0)
    ring.frequency.exponentialRampToValueAtTime(1240, fade)
    const wob = ac.createOscillator()
    wob.type = 'sine'
    wob.frequency.setValueAtTime(23, t0)
    const depth = ac.createGain()
    depth.gain.setValueAtTime(90, t0)
    wob.connect(depth); depth.connect(ring.frequency)
    const rg = ac.createGain()
    rg.gain.setValueAtTime(0.0001, t0)
    rg.gain.exponentialRampToValueAtTime(0.018, t0 + 0.15)
    rg.gain.exponentialRampToValueAtTime(0.0001, fade)
    ring.connect(rg); rg.connect(out)
    ring.start(t0); ring.stop(fade + 0.05)
    wob.start(t0); wob.stop(fade + 0.05)
  } catch { /* silent */ }
}

/**
 * How loud the hum is `d` gibsons from the nearest lit flare's column: HUM_PEAK
 * at it, falling off smoothly, 0 from HUM_RANGE.
 */
export function humLevel(d: number): number {
  if (!Number.isFinite(d) || d >= HUM_RANGE) return 0
  const p = 1 - Math.max(0, d) / HUM_RANGE
  return HUM_PEAK * p * p
}

/** The hum's nodes while it sounds. */
interface Hum { ac: AudioContext; bus: GainNode; srcs: AudioScheduledSourceNode[] }
let hum: Hum | null = null
let letGo: ReturnType<typeof setTimeout> | null = null

/** How long the hum stays built at no level before its nodes are let go, ms. */
const HUM_LET_GO_MS = 1500

function buildHum(ac: AudioContext): Hum {
  const t0 = ac.currentTime
  const bus = ac.createGain()
  bus.gain.setValueAtTime(0.0001, t0)
  bus.connect(smashOut(ac))
  const srcs: AudioScheduledSourceNode[] = []
  // A low hum: two soft tones a fifth apart, breathing slowly.
  const breathe = ac.createOscillator()
  breathe.type = 'sine'
  breathe.frequency.setValueAtTime(0.35, t0)
  const bd = ac.createGain()
  bd.gain.setValueAtTime(0.25, t0)
  breathe.connect(bd)
  for (const [f, level] of [[98, 0.5], [147, 0.28]] as const) {
    const o = ac.createOscillator()
    o.type = 'triangle'
    o.frequency.setValueAtTime(f, t0)
    const g = ac.createGain()
    g.gain.setValueAtTime(level, t0)
    bd.connect(g.gain)
    o.connect(g); g.connect(bus)
    o.start(t0)
    srcs.push(o)
  }
  breathe.start(t0)
  srcs.push(breathe)
  // A soft hiss and the flare's crackle over it.
  const hiss = noiseVoice(ac, noiseOf(ac), 'bandpass', 3400, 0.8, t0)
  hiss.gain.gain.setValueAtTime(0.12, t0)
  hiss.gain.connect(bus)
  srcs.push(hiss.src)
  const spit = noiseVoice(ac, crackleOf(ac), 'highpass', 1500, 0.7, t0)
  spit.gain.gain.setValueAtTime(0.9, t0)
  spit.gain.connect(bus)
  srcs.push(spit.src)
  return { ac, bus, srcs }
}

function dropHum(): void {
  if (letGo !== null) { clearTimeout(letGo); letGo = null }
  const h = hum
  hum = null
  if (!h) return
  for (const s of h.srcs) { try { s.stop() } catch { /* already done */ } }
  try { h.bus.disconnect() } catch { /* already gone */ }
}

/**
 * The burn's hum at `level` (humLevel), eased there. Built the first time it
 * is above 0 and a gate is open; at 0 it fades out and its nodes are let go
 * HUM_LET_GO_MS later unless it is wanted again; a gate closing silences it
 * at once.
 */
function setHum(level: number): void {
  if (!sfxAllowed()) { dropHum(); return }
  if (level <= 0) {
    if (!hum) return
    try { hum.bus.gain.setTargetAtTime(0.0001, hum.ac.currentTime, 0.2) } catch { /* gone */ }
    if (letGo === null) letGo = setTimeout(() => { letGo = null; dropHum() }, HUM_LET_GO_MS)
    return
  }
  if (letGo !== null) { clearTimeout(letGo); letGo = null }
  if (!hum) {
    const ac = ctx()
    if (!ac) return
    try { hum = buildHum(ac) } catch { hum = null; return }
  }
  try { hum.bus.gain.setTargetAtTime(level, hum.ac.currentTime, 0.25) } catch { /* gone */ }
}

/** The burn's hum: set its level a few times a second; stop lets it go at once. */
export const flareHum = {
  set: setHum,
  stop: dropHum,
  /** Whether it is sounding (built), for tests. */
  on: (): boolean => hum !== null,
}
