/**
 * hornetVoice.ts - the Cyber Hornet's sound: one recorded loop, pitched and filtered by speed, and one-shots for what
 * happens on the bike (owner, 2026-12-29: engine B "Turbine"; onosendai/cyber-hornet-2026-12-29/sound/NOTES.md).
 *
 * It is the only vehicle whose engine is recordings (public/audio/hornet, CREDITS.md), so it is not a definition on the
 * synthesised voice graph the ships share (lib/ships/sound/shipVoice.ts): it is a sound of its own behind the same
 * ShipSound the flight side calls, and behind the same gates (shipSoundAllowed: MUTE ALL, Sound effects off, TV, a
 * hidden page).
 *
 * | Part | What |
 * |---|---|
 * | the loop | `loop.file`, looped between `loopStart` and `loopEnd` seconds; its rate, a two-stage low-pass's cutoff and its gain each a curve of x = speed / top (HORNET_TURBINE) |
 * | ACCEL | the loop spooled up while it is held (`spool`): higher, brighter, a touch louder; its press one-shot is off |
 * | the one-shots | `shots[name]`: a file each, played once when that happens: ACCEL pressed (off), the fans opening and folding, a jump, and a landing after AIR_MIN_S or more off the ground (public/audio/hornet, CREDITS.md: recordings with a little Mixkit and one quiet synthesised thump) |
 *
 * A failure is silent: a sound never stops the bike.
 */

import { audioContext, wantSound } from '../../audioContext'
import { wakeAudio } from '../../audioWake'
import { shipFlight } from '../flight'
import type { ShipFlightState } from '../look/shipFlightState'
import { shipSoundAllowed, type ShipSound } from '../sound/shipSound'

/** What happens on the bike that may have a one-shot of its own. */
export type HornetShot = 'accelPress' | 'fansOpen' | 'fansFold' | 'jump' | 'land' | 'start'

export interface LoopVoiceDef {
  /** The loop: its file, and the stretch of it that loops, seconds. */
  loop: { file: string; loopStart: number; loopEnd: number }
  /** Its playback rate, the low-pass's cutoff (Hz) and its gain, each for x = speed / top, 0 to 1. */
  rate: (x: number) => number
  cutoff: (x: number) => number
  gain: (x: number) => number
  /** How loud it is at a gain of 1. */
  level: number
  /** The one-shots, a file each; one left out, or `off`, is not heard (`off` keeps its file and wiring to bring back). */
  shots: Partial<Record<HornetShot, { file: string; level: number; off?: boolean }>>
  /**
   * ACCEL held spools the loop up on top of the speed's own curve: its rate times (1 + `rate`), its cutoff times
   * (1 + `cutoff`), its gain times (1 + `gain`), eased in over `riseS` seconds and out over `fallS`.
   */
  spool?: { rate: number; cutoff: number; gain: number; riseS: number; fallS: number }
  /**
   * Getting on (lib/ships/ignition.ts): the `start` one-shot once, and the loop rising under it from `from` seconds over
   * `s` (its gain from nothing, its rate from 55%), so the engine comes to life rather than being there.
   */
  startRise?: { from: number; s: number }
}

/** Engine B "Turbine", as the sound designer's notes give its curves (sound/NOTES.md, "B"). */
export const HORNET_TURBINE: LoopVoiceDef = {
  loop: { file: '/audio/hornet/engine-loop.mp3', loopStart: 3, loopEnd: 9 },
  rate: (x) => 0.5 * Math.pow(4, Math.pow(x, 0.85)),
  cutoff: (x) => 700 * Math.pow(18000 / 700, Math.pow(x, 0.9)),
  gain: (x) => 0.32 + 0.68 * Math.pow(x, 0.6),
  level: 0.42,
  // Each at the level its notes give it, over the loop (sound/NOTES.md: the lock in fans-open is the loudest moment).
  shots: {
    // Off (owner, 2026-12-31: "the sound I get when I press shift is annoying too when I do it a lot... maybe remove
    // that sound for now"): ACCEL is carried by the loop's spool-up alone (spool). The file stays, to bring back.
    accelPress: { file: '/audio/hornet/accel-press.mp3', level: 0.5, off: true },
    fansOpen: { file: '/audio/hornet/fans-open.mp3', level: 0.6 },
    fansFold: { file: '/audio/hornet/fans-fold.mp3', level: 0.55 },
    jump: { file: '/audio/hornet/jump-launch.mp3', level: 0.55 },
    land: { file: '/audio/hornet/landing-thump.mp3', level: 0.7 },
    // The start on getting on (owner, 2026-12-31): key, button, starter, turbine spooling up (all CC0 recordings).
    start: { file: '/audio/hornet/engine-start.mp3', level: 0.75 },
  },
  startRise: { from: 0.75, s: 0.55 },
  // ACCEL heard as the turbine winding up: a little higher, a good deal brighter, a touch louder.
  spool: { rate: 0.14, cutoff: 1.2, gain: 0.15, riseS: 0.12, fallS: 0.3 },
}

/**
 * How quickly the loop follows the speed, seconds: rising as before, falling slower and smoother, so letting go of
 * ACCEL winds the engine down on the loop alone (owner, 2026-12-30).
 */
export const RISE_S = 0.06
export const FALL_S = 0.22

/** Off the ground at least this long, seconds, for its landing to be heard: a step down is no landing. */
export const AIR_MIN_S = 0.18

/** Which one-shots a frame calls for, from what the flight was last frame (`was`) and is now, `dt` seconds on. Plain, for tests. */
export function shotsFor(was: { accel: number; fans: number; air: boolean; airS: number }, now: { accel: number; fans: number; air: boolean; leapt: boolean }, dt: number): { shots: HornetShot[]; next: { accel: number; fans: number; air: boolean; airS: number } } {
  const shots: HornetShot[] = []
  if (now.accel > 0.5 && was.accel <= 0.5) shots.push('accelPress') // off in HORNET_TURBINE
  // Letting go has no one-shot (owner, 2026-12-30: "I don't like the SFX when you let go of the accel"): the loop's
  // own fall in pitch and filter carries it (RISE_S, FALL_S).
  if (now.fans > 0 && was.fans === 0) shots.push('fansOpen')
  if (now.fans === 0 && was.fans > 0) shots.push('fansFold')
  if (now.air && !was.air && now.leapt) shots.push('jump')
  if (!now.air && was.air && was.airS >= AIR_MIN_S) shots.push('land')
  return { shots, next: { accel: now.accel, fans: now.fans, air: now.air, airS: now.air ? (was.air ? was.airS + Math.max(0, dt) : 0) : 0 } }
}

/** ACCEL's spool a frame on: toward 1 while held, 0 when let go, over the def's riseS and fallS. Plain, for tests. */
export function spoolStep(was: number, held: boolean, dt: number, def: LoopVoiceDef): number {
  const sp = def.spool
  if (!sp || !(dt > 0)) return sp ? was : 0
  const tau = held ? sp.riseS : sp.fallS
  return was + ((held ? 1 : 0) - was) * (1 - Math.exp(-dt / Math.max(1e-3, tau)))
}

const clamp01 = (n: number): number => (Number.isFinite(n) ? Math.min(1, Math.max(0, n)) : 0)

/** Decoded files, by path, per context. */
const decoded = new WeakMap<AudioContext, Map<string, Promise<AudioBuffer | null>>>()
function bufferOf(ac: AudioContext, file: string): Promise<AudioBuffer | null> {
  let m = decoded.get(ac)
  if (!m) decoded.set(ac, (m = new Map()))
  let p = m.get(file)
  if (!p) {
    p = fetch(file).then((r) => (r.ok ? r.arrayBuffer() : Promise.reject(new Error(String(r.status))))).then((b) => ac.decodeAudioData(b)).catch(() => null)
    m.set(file, p)
  }
  return p
}

interface Live { ac: AudioContext; out: GainNode; gate: GainNode; f1: BiquadFilterNode; f2: BiquadFilterNode; src: AudioBufferSourceNode | null; open: boolean; timer: ReturnType<typeof setTimeout> | null; gone: boolean }

/** A sound of one pitched, filtered loop and its one-shots, for the flight side (lib/ships/flight.ts ShipSound). */
export function makeLoopSound(def: LoopVoiceDef): ShipSound & { shot(name: HornetShot): boolean } {
  let live: Live | null = null
  let was = { accel: 0, fans: 0, air: false, airS: 0 }
  let lastX = 0
  /** ACCEL's spool, 0 to 1, eased (def.spool). */
  let spool = 0
  /** When this seat's start began, on the audio clock; -Infinity with none. */
  let startAt = Number.NEGATIVE_INFINITY

  const gate = (l: Live): void => {
    const open = shipSoundAllowed()
    if (open === l.open) return
    l.open = open
    const t = l.ac.currentTime
    l.gate.gain.cancelScheduledValues(t)
    l.gate.gain.setTargetAtTime(open ? 1 : 0, t, 0.05)
  }
  const end = (): void => {
    const l = live
    if (!l) return
    live = null
    l.gone = true
    if (l.timer) clearTimeout(l.timer)
    try { l.src?.stop() } catch { /* stopped */ }
    try { l.gate.disconnect() } catch { /* gone */ }
  }
  const set = (l: Live, x: number, at: number): void => {
    const t = l.ac.currentTime, sp = def.spool, a = sp ? spool : 0
    const r = def.startRise, life = r ? Math.min(1, Math.max(0, (t - startAt - r.from) / r.s)) : 1
    if (l.src) l.src.playbackRate.setTargetAtTime(def.rate(x) * (1 + a * (sp?.rate ?? 0)) * (0.55 + 0.45 * life), t, at)
    const c = Math.min(def.cutoff(x) * (1 + a * (sp?.cutoff ?? 0)), l.ac.sampleRate / 2 - 100)
    l.f1.frequency.setTargetAtTime(c, t, at)
    l.f2.frequency.setTargetAtTime(c, t, at)
    l.out.gain.setTargetAtTime(def.gain(x) * def.level * (1 + a * (sp?.gain ?? 0)) * life, t, at)
  }
  const shot = (name: HornetShot): boolean => {
    const l = live, s = def.shots[name]
    if (!l || !s || s.off || !l.open || l.ac.state !== 'running') return false
    void bufferOf(l.ac, s.file).then((buf) => {
      if (!buf || live !== l || l.gone) return
      const src = l.ac.createBufferSource(), g = l.ac.createGain()
      src.buffer = buf
      g.gain.value = s.level
      src.connect(g); g.connect(l.gate)
      src.start()
    })
    return true
  }

  return {
    enter(state?: ShipFlightState) {
      end()
      const ac = audioContext()
      if (!ac || ac.state === 'closed') return
      try {
        wantSound()
        wakeAudio(ac)
        const gateNode = ac.createGain(), out = ac.createGain(), f1 = ac.createBiquadFilter(), f2 = ac.createBiquadFilter()
        gateNode.gain.value = 0
        f1.type = f2.type = 'lowpass'
        f1.Q.value = 1.1
        f2.Q.value = 0.707
        out.gain.value = 0
        f1.connect(f2); f2.connect(out); out.connect(gateNode); gateNode.connect(ac.destination)
        const l: Live = { ac, out, gate: gateNode, f1, f2, src: null, open: false, timer: null, gone: false }
        live = l
        gate(l)
        // Getting on: the start, once (never by a hold: only here), the loop rising under it.
        if (def.shots.start && !def.shots.start.off) { startAt = ac.currentTime; shot('start') }
        was = { accel: 0, fans: 0, air: false, airS: 0 }
        const x = state ? clamp01(state.topSpeed > 0 ? Math.abs(state.speed) / state.topSpeed : 0) : 0
        void bufferOf(ac, def.loop.file).then((buf) => {
          if (!buf || live !== l || l.gone) return
          const src = ac.createBufferSource()
          src.buffer = buf
          src.loop = true
          src.loopStart = def.loop.loopStart
          src.loopEnd = Math.min(def.loop.loopEnd, buf.duration)
          src.connect(f1)
          l.src = src
          set(l, x, 0.01)
          src.start(0, def.loop.loopStart)
        })
        set(l, x, 0.01)
      } catch { end() }
    },
    update(state: ShipFlightState, dt = 0) {
      const l = live
      if (!l || l.timer) return
      try {
        gate(l)
        const x = clamp01(state.topSpeed > 0 ? Math.abs(state.speed) / state.topSpeed : 0)
        spool = spoolStep(spool, (shipFlight.accel ?? 0) > 0.5, dt, def)
        set(l, x, x < lastX ? FALL_S : RISE_S)
        lastX = x
        // What happened since the last frame, from the flight (lib/ships/flight.ts): a one-shot each.
        const r = shotsFor(was, { accel: shipFlight.accel ?? 0, fans: shipFlight.fansTo ?? shipFlight.fans ?? 0, air: shipFlight.air === true, leapt: shipFlight.leapt === true }, dt)
        for (const name of r.shots) shot(name)
        was = r.next
      } catch { /* never in the bike's way */ }
    },
    exit() {
      const l = live
      if (!l || l.timer) return
      if (l.ac.state !== 'running') { end(); return }
      // It winds down: falls to idle and fades out over half a second.
      set(l, 0, 0.15)
      l.gate.gain.setTargetAtTime(0, l.ac.currentTime + 0.2, 0.12)
      l.timer = setTimeout(() => { if (live === l) end() }, 900)
    },
    dispose() { end() },
    nodeCount() { return live ? 4 + (live.src ? 1 : 0) : 0 },
    meter() { return 0 },
    shot,
  }
}

/** The Cyber Hornet's sound. */
export const hornetSound = makeLoopSound(HORNET_TURBINE)
