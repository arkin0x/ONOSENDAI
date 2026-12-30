/**
 * utilitySounds.ts - the sounds of a seat's UTILITY and WORK PAD, one hook a sound (store/useSeatUtility.ts calls them),
 * from the recordings the owner approved (2026-12-29: "these sound great"; public/audio/brawler, CREDITS.md). Played as
 * the sound designer's notes say (onosendai/brawler-slice2-sounds-2026-12-29/NOTES.md):
 *   gatherHum(on)       GATHER: tractor-start, then at 1.1 s the seamless loop with a 100 ms equal-power crossfade (the
 *                       start's last 100 ms are the loop's first); let go, the loop fades over 60 ms into tractor-stop
 *                       (let go during the start: the stop at a gain for how far it got)
 *   gatherCatch()       a block docks: one of three at random, up to a semitone either way, at most one every 90 ms
 *   ultraCharge(on)     ULTRASURVEY's 10 s charge, from the hold's first moment; let go early, a 150 ms fade and the
 *                       tractor's stop at half gain as the power-down
 *   ultraDone()         the burst, no fade, everything else ducked 6 dB for 1.5 s. No ticks per chunk, no completion
 *                       sound (owner: "just take the plinks out of the ultra survey")
 *   padSound(on)        the WORK PAD set down, or folded; toggled again while one plays, it fades over 80 ms
 */

import { audioContext } from '../../audioContext'
import { wakeAudio } from '../../audioWake'
import { sfxAllowed } from '../../sfx'
import { smashOut } from '../../blueprint/smashSound'
import { BRAWLER_MORE_FILES, preloadSfxFiles, sfxBuffer, type BrawlerMoreFile } from '../../sfxFiles'

/** The tractor loop's own 4 s inside its file (three times over, so the seam is never at the file's edge), s. */
export const TRACTOR_LOOP_START = 4, TRACTOR_LOOP_END = 8
/** When the loop takes over from the start, and the crossfade, s. */
export const TRACTOR_JOIN_S = 1.1, TRACTOR_XFADE_S = 0.1
/** Levels: the loop is mastered 7 dB under the gun on purpose, so these are near unity. */
export const TRACTOR_LEVEL = 0.8, CATCH_LEVEL = 0.8, ULTRA_LEVEL = 0.9, PAD_LEVEL = 0.8
export const CATCH_GAP_MS = 90

function ctx(): AudioContext | null {
  if (!sfxAllowed()) return null
  try { const ac = audioContext(); if (!ac) return null; wakeAudio(ac); return ac.state === 'running' ? ac : null } catch { return null }
}

/** Fetch the Brawler's sounds while one may be heard (the seat's own bank: the gatling's and these). */
export function preloadUtilitySounds(): void { if (sfxAllowed()) preloadSfxFiles(Date.now(), 'brawler') }

/** Ducks everything this module plays (the burst ducks the rest by 6 dB): one bus per context. */
let bus: { ac: BaseAudioContext; rest: GainNode; top: GainNode } | null = null
function busOf(ac: AudioContext): { rest: GainNode; top: GainNode } {
  if (!bus || bus.ac !== ac) {
    const rest = ac.createGain(), top = ac.createGain()
    rest.connect(smashOut(ac)); top.connect(smashOut(ac))
    bus = { ac, rest, top }
  }
  return bus
}

interface Play { src: AudioBufferSourceNode; gain: GainNode; at: number }

/** Play a file now (or at `when`), at `level`, through the ducked bus unless `top`. Null when it cannot. */
function play(ac: AudioContext, name: BrawlerMoreFile, level: number, opts: { when?: number; rate?: number; loop?: boolean; fadeIn?: number; top?: boolean } = {}): Play | null {
  const buf = sfxBuffer(name)
  if (!buf) { preloadUtilitySounds(); return null }
  try {
    const src = ac.createBufferSource(), gain = ac.createGain()
    const at = opts.when ?? ac.currentTime
    src.buffer = buf
    if (opts.rate) src.playbackRate.setValueAtTime(opts.rate, at)
    if (opts.loop) { src.loop = true; src.loopStart = TRACTOR_LOOP_START; src.loopEnd = TRACTOR_LOOP_END }
    if (opts.fadeIn) { gain.gain.setValueAtTime(0, at); gain.gain.linearRampToValueAtTime(level, at + opts.fadeIn) } else gain.gain.setValueAtTime(level, at)
    src.connect(gain); gain.connect(opts.top ? busOf(ac).top : busOf(ac).rest)
    src.start(at, opts.loop ? TRACTOR_LOOP_START : 0)
    return { src, gain, at }
  } catch { return null }
}

function fadeOut(p: Play | null, s: number): void {
  if (!p) return
  try {
    const t = p.src.context.currentTime
    p.gain.gain.cancelScheduledValues(t)
    p.gain.gain.setValueAtTime(p.gain.gain.value, t)
    p.gain.gain.linearRampToValueAtTime(0, t + s)
    p.src.stop(t + s + 0.02)
  } catch { /* gone */ }
}

/** An equal-power crossfade in over `s` from `at` (the loop's side), and out (the start's side). */
function equalPower(g: GainNode, at: number, s: number, level: number, rising: boolean): void {
  const n = 16, curve = new Float32Array(n)
  for (let i = 0; i < n; i++) { const x = i / (n - 1); curve[i] = level * (rising ? Math.sin((x * Math.PI) / 2) : Math.cos((x * Math.PI) / 2)) }
  g.gain.setValueCurveAtTime(curve, at, s)
}

// ---- GATHER ----

let tractor: { start: Play | null; loop: Play | null; began: number } | null = null

/** GATHER's beam sound: on while held. */
export function gatherHum(on: boolean): void {
  const ac = ctx()
  if (on) {
    if (tractor || !ac) return
    const start = play(ac, 'tractor-start', TRACTOR_LEVEL)
    if (!start) return
    const join = start.at + TRACTOR_JOIN_S - TRACTOR_XFADE_S
    const loop = play(ac, 'tractor-loop', 0, { when: join, loop: true })
    try {
      if (loop) equalPower(loop.gain, join, TRACTOR_XFADE_S, TRACTOR_LEVEL, true)
      equalPower(start.gain, join, TRACTOR_XFADE_S, TRACTOR_LEVEL, false)
      start.src.stop(join + TRACTOR_XFADE_S + 0.02)
    } catch { /* fine */ }
    tractor = { start, loop, began: start.at }
    return
  }
  const t = tractor
  tractor = null
  if (!t || !ac) return
  const ran = ac.currentTime - t.began
  // Let go during the start: the stop at a gain for how far it got.
  const share = ran >= TRACTOR_JOIN_S ? 1 : Math.max(0.2, ran / TRACTOR_JOIN_S)
  fadeOut(t.start, 0.06); fadeOut(t.loop, 0.06)
  play(ac, 'tractor-stop', TRACTOR_LEVEL * share, { fadeIn: 0.06 })
}

let lastCatch = -Infinity
/** A block docks in GATHER's beam. Whether one sounded. */
export function gatherCatch(now: number = performance.now(), random: () => number = Math.random): boolean {
  if (now - lastCatch < CATCH_GAP_MS) return false
  const ac = ctx()
  if (!ac) return false
  const files = BRAWLER_MORE_FILES.tractorCatch
  const p = play(ac, files[Math.min(files.length - 1, Math.floor(random() * files.length))], CATCH_LEVEL, { rate: Math.pow(2, (random() * 2 - 1) / 12) })
  if (p) lastCatch = now
  return !!p
}

// ---- ULTRASURVEY ----

let charge: Play | null = null

/** ULTRASURVEY's charge: on with the hold; let go before it is full, a 150 ms fade and a power-down. */
export function ultraCharge(on: boolean): void {
  const ac = ctx()
  if (on) {
    if (charge || !ac) return
    charge = play(ac, 'ultrasurvey-charge', ULTRA_LEVEL)
    return
  }
  const c = charge
  charge = null
  if (!c || !ac) return
  fadeOut(c, 0.15)
  play(ac, 'tractor-stop', TRACTOR_LEVEL * 0.5)
}

let burstUntil = 0
/** ULTRASURVEY charged: the burst (the charge has emptied itself), the rest ducked 6 dB for its first 1.5 s. */
export function ultraDone(): void {
  const ac = ctx()
  if (charge) { try { charge.src.stop() } catch { /* gone */ } charge = null }
  if (!ac || ac.currentTime < burstUntil) return
  const p = play(ac, 'ultrasurvey-burst', ULTRA_LEVEL, { top: true })
  if (!p) return
  burstUntil = p.at + (p.src.buffer?.duration ?? 5.6)
  try {
    const g = busOf(ac).rest.gain, t = p.at
    g.cancelScheduledValues(t)
    g.setValueAtTime(g.value, t)
    g.linearRampToValueAtTime(0.5, t + 0.05)
    g.setValueAtTime(0.5, t + 1.5)
    g.linearRampToValueAtTime(1, t + 1.8)
  } catch { /* fine */ }
}

// ---- WORK PAD ----

let pad: Play | null = null
/** The WORK PAD set down (`on`) or folded away. */
export function padSound(on: boolean): void {
  const ac = ctx()
  if (!ac) return
  fadeOut(pad, 0.08)
  pad = play(ac, on ? 'workpad-on' : 'workpad-off', PAD_LEVEL)
}

/** For tests. */
export function resetUtilitySoundsForTest(): void { tractor = null; charge = null; pad = null; bus = null; burstUntil = 0; lastCatch = -Infinity }
