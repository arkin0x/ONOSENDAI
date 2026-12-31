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
 *
 * Only your own ship. Nothing is published.
 */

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

/** Quiet: nothing more beeps until a tube shows again. */
export function quietOrbit(): void {
  beeping = false
  since = Infinity
}
