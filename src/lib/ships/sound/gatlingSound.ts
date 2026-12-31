/**
 * gatlingSound.ts - the Brawler's gatling heard (store/seatGun.ts plays it). Since the owner's "sound demo A is good"
 * (2026-12-28) it is recordings (lib/sfxFiles.ts GUN_FILES, public/audio/brawler; made from a real GAU-8 and a Phalanx,
 * public/audio/brawler/CREDITS.md):
 *
 *   FIRE held   the spin-up (2 s, GUN_SPINUP_MS), crossfaded over GUN_XFADE_S into the fire loop, which runs
 *               seamlessly while it is held and is never started again during one hold;
 *   let go      the loop fades over GUN_LETGO_S as the spin-down comes in and the thunder tail starts, the tail as loud
 *               as the burst was long (none under TAIL_FROM_S of fire, full from TAIL_FULL_S); let go during the
 *               spin-up, the spin-down only, as loud as the barrels had come up, and no tail;
 *   a hit       a round on a block: one of three hits, a little detuned, at most one every GUN_HIT_GAP_MS, quieter
 *               further away;
 *   run dry     the rounds out and no Ammo Can (owner, 2026-12-29, round 11: "it should change to a rapid metallic
 *               spinning noise, indicating its out of ammo. then the normal spindown noise when the user lets go"):
 *               the fire loop out and the tail, the bolt closing on nothing, then the dry spin (the owner's pick, A;
 *               lib/sfxFiles.ts DRY_SPIN_SET) for as long as FIRE is held; let go, the spin-down and no tail. FIRE
 *               taken hold of with nothing to fire: the spin-up into the dry spin;
 *   a reload    an Ammo Can opening by itself (round 11: "might need to interrupt the BRRRRRRR sound while it plays so
 *               users notice the reload"; the designer's notes: cut, not ducked): the fire loop CUT for GUN_RELOAD_S,
 *               the bolt's clack and the dry spin low under the can loading (store/seatGun.ts plays that), then the
 *               fire loop back.
 *
 * Every sound goes through one gate on the app's one audio context, into the shared smash output: closed under MUTE
 * ALL, with Sound effects off, under TV or while the page is hidden (lib/sfx.ts sfxAllowed), asked again while anything
 * sounds and when the page is shown or hidden. Until the files have come, the synthesised gun the files replace plays
 * in their place (a whine and a crack each round). The ship's engine voice is its own and is not touched. A failure is
 * silent.
 */

import { audioContext } from '../../audioContext'
import { wakeAudio } from '../../audioWake'
import { sfxAllowed } from '../../sfx'
import { smashOut } from '../../blueprint/smashSound'
import { BRAWLER_MORE_FILES, GUN_FILES, preloadSfxFiles, sfxBuffer } from '../../sfxFiles'
import { GATLING_RANGE } from '../gatling'
import { GUN_SPINDOWN_MS, GUN_SPINUP_MS } from '../seatWeapon'

/** The fire loop's file holds the 3 s loop twice: it loops from here to GUN_LOOP_END, s, away from the file's ends. */
export const GUN_LOOP_START = 1.5
export const GUN_LOOP_END = 4.5
/** Where the loop is started from: the loop's own first sample, which the spin-up was made to lead into. */
export const GUN_LOOP_AT = 3
/** The spin-up into the loop: an equal-power crossfade this long, s, ending as the first round leaves. */
export const GUN_XFADE_S = 0.05
/** Let go: how fast the loop and the spin-up fade, and the spin-down comes in, s. */
export const GUN_LETGO_S = 0.04
/** The least time between two hits heard, ms: at this rate of fire they are a texture. */
export const GUN_HIT_GAP_MS = 80
/** Fire shorter than this gets no tail, s; from TAIL_FULL_S the full tail. */
export const TAIL_FROM_S = 0.3
export const TAIL_FULL_S = 1
/** The dry spin's file holds its 3 s loop three times: it loops the middle one, s, and is started there. */
export const GUN_DRY_LOOP: readonly [number, number] = [3, 6]
/** Run dry: the clack this long after the fire stops, the dry spin this long after, fading in over GUN_DRY_IN_S. */
export const DRY_CLACK_AT_S = 0.03
export const DRY_SPIN_AT_S = 0.09
export const GUN_DRY_IN_S = 0.06
/** A reload: how long the fire loop is cut (the rounds stop as long: store/seatGun.ts), the dry spin's share under the load, and the loop's way back in, s. */
export const GUN_RELOAD_S = 1.0
export const RELOAD_DRY_SHARE = 0.35
export const RELOAD_BACK_S = 0.03
/** When the can's load sound starts into a reload, s (store/seatGun.ts plays it at GUN_LEVEL: here it is the thing to hear). */
export const RELOAD_LOAD_AT_S = 0.1
/** Levels into the smash output (the loop is mastered loud, RMS about -10 dBFS; the hits peak at -6 dBFS). */
export const GUN_LEVEL = 0.6
export const GUN_HIT_LEVEL = 0.5

/** How loud the tail is after `fired` seconds of fire, 0 to 1. */
export const tailShare = (fired: number): number => Math.max(0, Math.min(1, (fired - TAIL_FROM_S) / (TAIL_FULL_S - TAIL_FROM_S)))

function ctx(): AudioContext | null {
  if (!sfxAllowed()) return null
  try { const ac = audioContext(); if (!ac) return null; wakeAudio(ac); return ac.state === 'running' ? ac : null } catch { return null }
}

/** Fetch the gun's files, while a sound may be heard: when you sit in a seat with FIRE, and on each press. */
export function preloadGunSounds(): void {
  if (sfxAllowed()) preloadSfxFiles(Date.now(), 'brawler')
}

/** A recording playing: its source, its own level (`level`: the crossfade) and its let-go fade (`fade`). */
interface Voice { src: AudioBufferSourceNode; level: GainNode; fade: GainNode }

/**
 * FIRE held: the spin-up (until the loop is in), the fire loop (null once run dry), the dry spin (run dry, or low under
 * a reload), when the first round left, the tail already played (run dry), and a reload's end on the context's clock.
 */
interface Hold { ac: AudioContext; up: Voice | null; loop: Voice | null; dry: Voice | null; firesAt: number; tailed: boolean; reloadEnd: number }

/** The one gate every recorded gun sound goes through, per context. */
let gate: { ac: AudioContext; gain: GainNode } | null = null
let hold: Hold | null = null
/** The spin-down playing (a new press fades it). */
let down: Voice | null = null
/** Until when (the context's clock) a recorded sound may still be heard: the gate is watched until then. */
let liveUntil = 0
let watch: ReturnType<typeof setInterval> | null = null
let lastHit = -Infinity
let listening = false

function gateOf(ac: AudioContext): GainNode {
  if (gate && gate.ac === ac) return gate.gain
  const g = ac.createGain()
  g.gain.setValueAtTime(1, ac.currentTime)
  g.connect(smashOut(ac))
  gate = { ac, gain: g }
  return g
}

/** Open or close the gate to the app's switches now; stop watching once nothing sounds. */
function regate(): void {
  const g = gate
  if (!g) return
  try { g.gain.gain.setTargetAtTime(sfxAllowed() ? 1 : 0, g.ac.currentTime, 0.015) } catch { /* gone */ }
  if (!hold && g.ac.currentTime > liveUntil && watch !== null) { clearInterval(watch); watch = null }
}

function watchGate(until: number): void {
  liveUntil = Math.max(liveUntil, until)
  if (!listening && typeof document !== 'undefined') { listening = true; document.addEventListener('visibilitychange', regate) }
  if (watch === null) watch = setInterval(regate, 200)
}

const FIRE_LOOP: readonly [number, number] = [GUN_LOOP_START, GUN_LOOP_END]

/** Start `buf` at `t` (from `offset`) at `level` through the gate; `loop` loops between its two times, s. */
function voice(ac: AudioContext, buf: AudioBuffer, t: number, level: number, offset = 0, rate = 1, loop: readonly [number, number] | null = null): Voice {
  const src = ac.createBufferSource()
  src.buffer = buf
  if (loop) { src.loop = true; src.loopStart = loop[0]; src.loopEnd = loop[1] }
  if (rate !== 1) src.playbackRate.setValueAtTime(rate, t)
  // Set now, before anything scheduled at `t` (a crossfade's curve may not share its start with another event).
  const now = ac.currentTime
  const lv = ac.createGain(); lv.gain.setValueAtTime(level, now)
  const fade = ac.createGain(); fade.gain.setValueAtTime(1, now)
  src.connect(lv); lv.connect(fade); fade.connect(gateOf(ac))
  src.start(t, offset)
  return { src, level: lv, fade }
}

/** Fade a voice out from `t` over `len` and stop it. */
function fadeOut(v: Voice | null, t: number, len = GUN_LETGO_S): void {
  if (!v) return
  try {
    v.fade.gain.cancelScheduledValues(t); v.fade.gain.setValueAtTime(v.fade.gain.value, t); v.fade.gain.linearRampToValueAtTime(0, t + len)
    v.src.stop(t + len + 0.01)
  } catch { /* gone */ }
}

/** A voice's level from 0 at `t` up to `level` over `len`. */
function fadeIn(v: Voice, t: number, level: number, len: number): void {
  v.level.gain.setValueAtTime(0, t); v.level.gain.linearRampToValueAtTime(level, t + len)
}

/** The bolt closing on nothing, at `t`, up to half a semitone either way. */
function clack(ac: AudioContext, t: number, random: () => number = Math.random): void {
  const buf = sfxBuffer(GUN_FILES.dryClack[0])
  if (buf) voice(ac, buf, t, GUN_LEVEL, 0, Math.pow(2, ((random() * 2 - 1) * 0.5) / 12))
}

/** The dry spin from `t`, fading in to `level`; null until its file has come. */
function drySpin(ac: AudioContext, t: number, level: number): Voice | null {
  const buf = sfxBuffer(GUN_FILES.drySpin[0])
  if (!buf) return null
  const v = voice(ac, buf, t, 0, GUN_DRY_LOOP[0], 1, GUN_DRY_LOOP)
  fadeIn(v, t, level, GUN_DRY_IN_S)
  return v
}

/** A reload over: the fire loop is the sound again. */
function settle(h: Hold): void {
  if (h.reloadEnd > 0 && h.ac.currentTime >= h.reloadEnd) { h.dry = null; h.reloadEnd = 0 }
}

/** An equal-power half curve up to `peak`: rising (sin) or falling (cos). */
function xfade(rising: boolean, peak: number): Float32Array {
  const n = 32, c = new Float32Array(n)
  for (let i = 0; i < n; i++) { const a = (i / (n - 1)) * Math.PI / 2; c[i] = peak * (rising ? Math.sin(a) : Math.cos(a)) }
  return c
}

/**
 * The barrels taken hold of (`on`), from `speed` (0 to 1, where they are now), or let go at `speed`. `empty`: taken hold
 * of with no round and no can, so the spin-up goes into the dry spin, with the clack where the first round would have left.
 */
export function gunHold(on: boolean, speed = 0, empty = false): void {
  const s = Math.max(0, Math.min(1, speed))
  if (on) {
    if (hold || synth) return
    preloadGunSounds()
    const ac = ctx()
    if (!ac) return
    const upBuf = sfxBuffer('gun-spin-up'), loopBuf = sfxBuffer(empty ? GUN_FILES.drySpin[0] : 'gun-fire-loop')
    if (!upBuf || !loopBuf) { synthWhine(ac, s); return }
    try {
      const t = ac.currentTime
      fadeOut(down, t); down = null
      // The first round leaves when the barrels are up to speed (lib/ships/seatWeapon.ts turnGun): the loop is in by then.
      const left = (1 - s) * GUN_SPINUP_MS / 1000
      const into = Math.max(t, t + left - GUN_XFADE_S)
      let up: Voice | null = null
      const loop = empty ? voice(ac, loopBuf, into, 0, GUN_DRY_LOOP[0], 1, GUN_DRY_LOOP) : voice(ac, loopBuf, into, 0, GUN_LOOP_AT, 1, FIRE_LOOP)
      if (empty) clack(ac, t + left)
      if (left > GUN_XFADE_S) {
        up = voice(ac, upBuf, t, GUN_LEVEL, s * GUN_SPINUP_MS / 1000)
        try {
          up.level.gain.setValueCurveAtTime(xfade(false, GUN_LEVEL), into, GUN_XFADE_S)
          loop.level.gain.setValueCurveAtTime(xfade(true, GUN_LEVEL), into, GUN_XFADE_S)
        } catch {
          up.level.gain.setValueAtTime(GUN_LEVEL, into); up.level.gain.linearRampToValueAtTime(0, into + GUN_XFADE_S)
          loop.level.gain.setValueAtTime(0, into); loop.level.gain.linearRampToValueAtTime(GUN_LEVEL, into + GUN_XFADE_S)
        }
      } else loop.level.gain.linearRampToValueAtTime(GUN_LEVEL, t + GUN_LETGO_S)
      hold = empty ? { ac, up, loop: null, dry: loop, firesAt: t + left, tailed: true, reloadEnd: 0 } : { ac, up, loop, dry: null, firesAt: t + left, tailed: false, reloadEnd: 0 }
      watchGate(Infinity)
      regate()
    } catch { hold = null }
    return
  }
  if (synth) { stopSynth(GUN_SPINDOWN_MS / 1000); return }
  const h = hold
  hold = null
  if (!h) return
  try {
    const ac = h.ac, t = ac.currentTime
    // Let go during a reload: the fire loop due back never comes, the can's load plays on (store/seatGun.ts).
    const reloading = h.reloadEnd > t
    settle(h)
    fadeOut(h.up, t)
    fadeOut(h.loop, t)
    fadeOut(h.dry, t)
    const fired = t - h.firesAt
    const downBuf = sfxBuffer('gun-spin-down'), tailBuf = sfxBuffer('gun-tail')
    // Let go before the loop came in: the barrels only wind down, from as far as they had come.
    const level = fired >= -GUN_XFADE_S ? GUN_LEVEL : GUN_LEVEL * s
    let end = t
    if (downBuf && sfxAllowed()) {
      down = voice(ac, downBuf, t, level)
      down.fade.gain.setValueAtTime(0, t); down.fade.gain.linearRampToValueAtTime(1, t + GUN_LETGO_S)
      end = Math.max(end, t + downBuf.duration)
    }
    // No tail from the dry spin (it played as the rounds ran out) nor from a reload's break.
    const share = h.tailed || h.dry || reloading ? 0 : tailShare(fired)
    if (tailBuf && share > 0 && sfxAllowed()) {
      voice(ac, tailBuf, t, GUN_LEVEL * share)
      end = Math.max(end, t + tailBuf.duration)
    }
    liveUntil = end
    watchGate(end)
  } catch { /* silent */ }
}

/**
 * FIRE still held and the rounds out with no can (`on`): the fire loop out over GUN_LETGO_S and the tail as for letting
 * go, the clack DRY_CLACK_AT_S later, the dry spin in at DRY_SPIN_AT_S for as long as it is held (the designer's notes,
 * brawler-dry-spin-sound-2026-12-29 A). Rounds back while still held (`on` false): the fire loop again. Nothing without
 * a hold, or with its files not come yet.
 */
export function gunDry(on: boolean, random: () => number = Math.random): void {
  const h = hold
  if (!h) return
  settle(h)
  try {
    const ac = h.ac, t = ac.currentTime
    if (on) {
      if (!h.loop || h.reloadEnd > 0) return
      const tailBuf = sfxBuffer('gun-tail')
      fadeOut(h.up, t); h.up = null
      fadeOut(h.loop, t); h.loop = null
      const share = tailShare(t - h.firesAt)
      if (tailBuf && share > 0) { voice(ac, tailBuf, t, GUN_LEVEL * share); liveUntil = Math.max(liveUntil, t + tailBuf.duration) }
      h.tailed = true
      clack(ac, t + DRY_CLACK_AT_S, random)
      h.dry = drySpin(ac, t + DRY_SPIN_AT_S, GUN_LEVEL)
      return
    }
    if (h.loop || !h.dry) return
    const loopBuf = sfxBuffer('gun-fire-loop')
    if (!loopBuf) return
    fadeOut(h.dry, t); h.dry = null
    h.loop = voice(ac, loopBuf, t, 0, GUN_LOOP_AT, 1, FIRE_LOOP)
    fadeIn(h.loop, t, GUN_LEVEL, RELOAD_BACK_S)
    h.firesAt = t; h.tailed = false
  } catch { /* silent */ }
}

/**
 * An Ammo Can opened by itself while FIRE is held (the designer's notes: "Cut the fire loop, do not duck it. The
 * interruption is 1.0 s"): the fire loop out over GUN_LETGO_S with no tail, the clack, the dry spin low
 * (RELOAD_DRY_SHARE) while the can feeds, and at GUN_RELOAD_S the fire loop back over RELOAD_BACK_S as the dry spin goes.
 * The can's own sound is store/seatGun.ts's (at RELOAD_LOAD_AT_S). Whether the break began.
 */
export function gunReload(random: () => number = Math.random): boolean {
  const h = hold
  if (!h) return false
  settle(h)
  if (!h.loop || h.reloadEnd > 0) return false
  const loopBuf = sfxBuffer('gun-fire-loop')
  if (!loopBuf) return false
  try {
    const ac = h.ac, t = ac.currentTime, back = t + GUN_RELOAD_S
    fadeOut(h.up, t); h.up = null
    fadeOut(h.loop, t)
    clack(ac, t + DRY_CLACK_AT_S, random)
    const dry = drySpin(ac, t + DRY_SPIN_AT_S, GUN_LEVEL * RELOAD_DRY_SHARE)
    if (dry) fadeOut(dry, back, GUN_DRY_IN_S)
    h.loop = voice(ac, loopBuf, back, 0, GUN_LOOP_AT, 1, FIRE_LOOP)
    fadeIn(h.loop, back, GUN_LEVEL, RELOAD_BACK_S)
    h.dry = dry
    h.reloadEnd = back
    return true
  } catch { return false }
}

/** A round on a block `distance` cells away: one of the hits, at most one every GUN_HIT_GAP_MS. Whether one sounded. */
export function gunHit(distance: number, now: number = performance.now(), random: () => number = Math.random): boolean {
  if (now - lastHit < GUN_HIT_GAP_MS) return false
  const ac = ctx()
  if (!ac) return false
  const have = GUN_FILES.hit.map((n) => sfxBuffer(n)).filter((b): b is AudioBuffer => !!b)
  if (!have.length) { preloadGunSounds(); return false }
  try {
    const buf = have[Math.min(have.length - 1, Math.floor(random() * have.length))]
    // Up to a semitone either way.
    const rate = Math.pow(2, (random() * 2 - 1) / 12)
    const near = Math.max(0.25, 1 - Math.max(0, distance) / GATLING_RANGE)
    voice(ac, buf, ac.currentTime, GUN_HIT_LEVEL * near, 0, rate)
    lastHit = now
    watchGate(ac.currentTime + buf.duration / rate)
    return true
  } catch { return false }
}

/** At most one block-break sound every this many ms (the sound designer's notes, 2026-12-29). */
export const BLOCK_BREAK_GAP_MS = 90
/** How loud a block breaking loose is: on top of the fire loop, past the gun's own gate (notes: level with the gun). */
export const BLOCK_BREAK_LEVEL = GUN_LEVEL
let lastBreak = -Infinity
let lastBreakFile = -1

/**
 * A block breaks loose under the gatling (owner, 2026-12-29: a gravel spill, set C): one of five at random, never the same twice in
 * a row, up to a semitone either way, at most one every BLOCK_BREAK_GAP_MS; several at once sound as one, 2 dB louder.
 * A confirmation: not quieter with distance, not panned, sent past the gun's gate. Whether one sounded.
 */
export function blockBreak(count = 1, now: number = performance.now(), random: () => number = Math.random): boolean {
  if (count <= 0 || now - lastBreak < BLOCK_BREAK_GAP_MS) return false
  const ac = ctx()
  if (!ac) return false
  const files = BRAWLER_MORE_FILES.blockBreak
  let i = Math.min(files.length - 1, Math.floor(random() * files.length))
  if (i === lastBreakFile) i = (i + 1) % files.length
  const buf = sfxBuffer(files[i]) ?? files.map((n) => sfxBuffer(n)).find((b): b is AudioBuffer => !!b) ?? null
  if (!buf) { preloadGunSounds(); return false }
  try {
    const src = ac.createBufferSource(), g = ac.createGain()
    src.buffer = buf
    src.playbackRate.setValueAtTime(Math.pow(2, (random() * 2 - 1) / 12), ac.currentTime)
    g.gain.setValueAtTime(BLOCK_BREAK_LEVEL * (count > 1 ? Math.pow(10, 2 / 20) : 1), ac.currentTime)
    src.connect(g); g.connect(smashOut(ac))
    src.start()
    lastBreak = now; lastBreakFile = i
    return true
  } catch { return false }
}

/** One round leaves: heard on its own only from the stand-in (the recordings' loop is every round). */
export function gunRound(): void {
  if (synth) synthShot()
}

// ---- the stand-in until the files have come: the synthesised gun (owner, 2026-12-28: "excellent sound design") ----

let synth: { gain: GainNode; oscs: OscillatorNode[] } | null = null
let noiseBuf: AudioBuffer | null = null

function noiseOf(ac: AudioContext): AudioBuffer {
  if (noiseBuf && noiseBuf.sampleRate === ac.sampleRate) return noiseBuf
  const b = ac.createBuffer(1, Math.floor(ac.sampleRate * 0.12), ac.sampleRate)
  const d = b.getChannelData(0)
  for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1
  noiseBuf = b
  return b
}

/** The barrels' whine climbing over the spin-up from `speed`, held while they turn. */
function synthWhine(ac: AudioContext, speed: number): void {
  try {
    const t = ac.currentTime
    const left = Math.max(0.05, (1 - speed) * GUN_SPINUP_MS / 1000)
    const gain = ac.createGain()
    gain.gain.setValueAtTime(0.0001, t)
    gain.gain.exponentialRampToValueAtTime(0.16, t + left)
    const lp = ac.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.setValueAtTime(260, t); lp.frequency.exponentialRampToValueAtTime(1900, t + left)
    lp.connect(gain); gain.connect(smashOut(ac))
    const oscs: OscillatorNode[] = []
    for (const [type, from, to, detune] of [['sawtooth', 38, 150, -5], ['triangle', 76, 300, 4], ['sine', 19, 75, 0]] as const) {
      const o = ac.createOscillator(); o.type = type; o.detune.setValueAtTime(detune, t)
      o.frequency.setValueAtTime(from + (to - from) * speed, t); o.frequency.exponentialRampToValueAtTime(to, t + left)
      o.connect(lp); o.start(t); oscs.push(o)
    }
    synth = { gain, oscs }
  } catch { synth = null }
}

function stopSynth(fall: number): void {
  const w = synth
  synth = null
  if (!w) return
  try {
    const ac = w.gain.context, t = ac.currentTime
    w.gain.gain.cancelScheduledValues(t); w.gain.gain.setValueAtTime(Math.max(0.0001, w.gain.gain.value), t)
    w.gain.gain.exponentialRampToValueAtTime(0.0001, t + Math.max(0.02, fall))
    for (const o of w.oscs) { o.frequency.cancelScheduledValues(t); o.frequency.setValueAtTime(o.frequency.value, t); o.frequency.exponentialRampToValueAtTime(Math.max(10, o.frequency.value * 0.3), t + Math.max(0.02, fall)); o.stop(t + Math.max(0.02, fall) + 0.05) }
  } catch { /* gone */ }
}

/** One round: a crack and a thump. */
function synthShot(): void {
  const ac = ctx()
  if (!ac) return
  try {
    const t = ac.currentTime, v = 0.85 + Math.random() * 0.3
    const out = smashOut(ac)
    const src = ac.createBufferSource(); src.buffer = noiseOf(ac)
    const bp = ac.createBiquadFilter(); bp.type = 'bandpass'; bp.Q.setValueAtTime(0.9, t)
    bp.frequency.setValueAtTime(2400 * v, t); bp.frequency.exponentialRampToValueAtTime(380, t + 0.06)
    const g = ac.createGain(); g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(0.32 * v, t + 0.002); g.gain.exponentialRampToValueAtTime(0.0001, t + 0.07)
    src.connect(bp); bp.connect(g); g.connect(out); src.start(t); src.stop(t + 0.08)
    const o = ac.createOscillator(); o.type = 'sine'
    o.frequency.setValueAtTime(110 * v, t); o.frequency.exponentialRampToValueAtTime(42, t + 0.07)
    const og = ac.createGain(); og.gain.setValueAtTime(0.0001, t); og.gain.exponentialRampToValueAtTime(0.38, t + 0.003); og.gain.exponentialRampToValueAtTime(0.0001, t + 0.09)
    o.connect(og); og.connect(out); o.start(t); o.stop(t + 0.1)
  } catch { /* silent */ }
}

/** For tests: everything back to rest. */
export function resetGatlingSoundForTest(): void {
  hold = null; down = null; synth = null; gate = null; liveUntil = 0; lastHit = -Infinity
  if (watch !== null) { clearInterval(watch); watch = null }
}
