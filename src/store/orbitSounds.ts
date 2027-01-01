/**
 * orbitSounds.ts - what a parking orbit sounds like (owner, 2026-12-31: "There should be a sound when you are near the
 * orbit like a soft slow beeping, and as you get closer the beeping gets faster, and when you are successfully in the
 * orbit docked the beeping should stop and give you a success noise"). The sounds are recordings (public/audio/orbit,
 * lib/sfxFiles.ts ORBIT_FILES) played through lib/sfx.ts, the one door, so MUTE ALL, Sound effects off, TV and a hidden
 * page keep them quiet; store/shipOrbit.ts says when.
 *
 * | Sound | When |
 * |---|---|
 * | the guidance beep ('orbitBeep') | the tube shows round you, in the lowest gear, not yet held: one every lib/ships/orbit.ts beepGap, slow where the tube first shows (1.6 s), quickening as you close on its edge, fastest at it and inside it (0.2 s) |
 * | the lock ('orbitLock') | the orbit takes hold of the ship: the beeping stops, this plays once |
 * | the bed (public/audio/orbit/orbit-bed.mp3) | held: a soft, deep, breathing bed of air, looped, fading in over a second or two as the engine falls silent (lib/ships/sound/shipSound.ts), out as it leaves (owner, 2026-12-31: "so it feels like the orbit is carrying you") |
 *
 * Only your own ship. Nothing is published.
 */

import { audioContext } from '../lib/audioContext'
import { sfx, sfxAllowed } from '../lib/sfx'
import { preloadSfxFiles } from '../lib/sfxFiles'
import { beepGap } from '../lib/ships/orbit'

/** Seconds since the last beep while beeping; the first comes at once when the tube first shows. */
let since = Infinity
let beeping = false

/** For tests: the beeps and the lock as they play, in place of lib/sfx.ts. */
let heard: ((name: 'orbitBeep' | 'orbitLock') => void) | null = null
export function hearOrbitForTest(fn: ((name: 'orbitBeep' | 'orbitLock') => void) | null): void { heard = fn; quietOrbit() }

function play(name: 'orbitBeep' | 'orbitLock'): void {
  if (heard) { heard(name); return }
  sfx.play(name)
}

/** Ask for the files while they may be heard (the first time a tube shows, or a seat with orbits on). */
export function preloadOrbitSounds(): void {
  if (sfxAllowed()) preloadSfxFiles(Date.now(), 'orbit')
}

/**
 * A frame, `dt` seconds, not held: `near` the tube shows round you; `edge` gibsons outside its edge (0 at it or inside)
 * of a well of core radius `cores`. Beeps on the gap for where you are.
 */
export function hearNear(near: boolean, edge: number, cores: number, dt: number): void {
  if (!near) { beeping = false; since = Infinity; return }
  if (!beeping) { beeping = true; preloadOrbitSounds() }
  since += Math.max(0, dt)
  if (since >= beepGap(edge, cores)) { since = 0; play('orbitBeep') }
}

/** The orbit took hold: the beeping stops and the lock sounds, once. */
export function hearLock(): void {
  beeping = false
  since = Infinity
  play('orbitLock')
}

/** Quiet: nothing more beeps until a tube shows again, and the bed fades out. */
export function quietOrbit(): void {
  beeping = false
  since = Infinity
  hearBed(false)
}

// ---------------------------------------------------------------------------
// The bed: one recorded loop while held, through the same gates as every sound effect (lib/sfx.ts sfxAllowed).

/** The bed's file and the stretch of it that loops, seconds (public/audio/orbit/CREDITS.md). */
export const ORBIT_BED = { file: '/audio/orbit/orbit-bed.mp3', loopStart: 0.5, loopEnd: 24.5 }
/** How loud the bed plays: quiet, under nothing (the engine is silent while held). */
export const ORBIT_BED_LEVEL = 0.35
/** Its fade in and out, the time constant in seconds (about three of these to settle). */
const BED_TAU_S = 0.6

let bedWanted = false
let bed: { ac: AudioContext; gain: GainNode; src: AudioBufferSourceNode | null; stopAt: ReturnType<typeof setTimeout> | null } | null = null
const bedBuffers = new WeakMap<AudioContext, Promise<AudioBuffer | null>>()

/** Whether the bed is asked for now (held, and a sound may be heard). For tests and the checks. */
export const orbitBedOn = (): boolean => bedWanted

function bedBuffer(ac: AudioContext): Promise<AudioBuffer | null> {
  let p = bedBuffers.get(ac)
  if (!p) {
    p = fetch(ORBIT_BED.file).then((r) => (r.ok ? r.arrayBuffer() : Promise.reject(new Error(String(r.status))))).then((b) => ac.decodeAudioData(b)).catch(() => null)
    bedBuffers.set(ac, p)
  }
  return p
}

/** Each frame: the bed `on` while the orbit holds the ship. Fades in and out; never throws. */
export function hearBed(on: boolean): void {
  const want = on && !heard && sfxAllowed()
  if (want === bedWanted) return
  bedWanted = want
  try {
    if (want) {
      const ac = audioContext()
      if (!ac) return
      if (!bed || bed.ac !== ac) {
        const gain = ac.createGain()
        gain.gain.value = 0
        gain.connect(ac.destination)
        bed = { ac, gain, src: null, stopAt: null }
      }
      const b = bed
      if (b.stopAt) { clearTimeout(b.stopAt); b.stopAt = null }
      b.gain.gain.cancelScheduledValues(ac.currentTime)
      b.gain.gain.setTargetAtTime(ORBIT_BED_LEVEL, ac.currentTime, BED_TAU_S)
      if (!b.src) {
        void bedBuffer(ac).then((buf) => {
          if (!buf || bed !== b || b.src || !bedWanted) return
          const src = ac.createBufferSource()
          src.buffer = buf
          src.loop = true
          src.loopStart = Math.min(ORBIT_BED.loopStart, buf.duration)
          src.loopEnd = Math.min(ORBIT_BED.loopEnd, buf.duration)
          src.connect(b.gain)
          src.start(ac.currentTime, src.loopStart)
          b.src = src
        })
      }
    } else if (bed) {
      const b = bed
      const t = b.ac.currentTime
      b.gain.gain.cancelScheduledValues(t)
      b.gain.gain.setTargetAtTime(0, t, BED_TAU_S)
      if (!b.stopAt) b.stopAt = setTimeout(() => { b.stopAt = null; if (bedWanted) return; try { b.src?.stop() } catch { /* already stopped */ } b.src?.disconnect(); b.src = null }, BED_TAU_S * 6 * 1000)
    }
  } catch { /* a sound that fails never stops the orbit */ }
}

// A hidden page goes on playing a loop that was started: the bed fades out there, and comes back with the next frame.
if (typeof document !== 'undefined' && typeof document.addEventListener === 'function') {
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden') hearBed(false) })
}
