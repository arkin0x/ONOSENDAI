/**
 * wellSounds.ts - when a gravity well sounds (owner, 2026-12-27: "gravity wells, especially wild ones, need sound
 * effects: one when you enter their pull, one when you land on their surface"). The sounds are lib/sfxWell.ts's,
 * played through lib/sfx.ts, the one door, so MUTE ALL, Sound effects off, TV and a hidden page keep them quiet.
 *
 * | Sound | When | Not again |
 * |---|---|---|
 * | entering the pull ('wellEnter', a wild well's 'wellEnterWild') | a well starts to pull you (store/wellPull.ts `wells` with gravity on, the same signal as the gravity chip's warning): falling into its reach, or turning gravity on inside it | for that well, until you have been out of its pull for REENTER_MS: jittering at the edge of its reach, or gravity off and on again, is one entry |
 * | landing on the core ('wellLand', a wild core's 'wellLandWild') | your walker comes to stand on a core (lib/gravityWell/wellWalk.ts onCore) after LAND_AIR_MS or more off it, coming down onto it at LAND_MIN_SPEED or faster | within LAND_GAP_MS of the last: walking over a core, its small hops off the curve (slow onto it, however long they float on a weak well), is no landing |
 *
 * Only your own walker: nobody else's well sounds, as no other sound effect does. Nothing is published.
 */

import { sfx } from '../lib/sfx'
import { useWellPull } from './wellPull'
import { wellField } from './wellHold'

/** Out of a well's pull at least this long, ms, before entering it again sounds again. */
export const REENTER_MS = 4000
/** Off the core at least this long, ms, for coming to stand on it to be a landing. */
export const LAND_AIR_MS = 180
/** Two landings at least this far apart, ms. */
export const LAND_GAP_MS = 1200
/**
 * The least speed down onto the core, gibsons a second, for a landing: a jump comes down at about 26 (JUMP_SPEED), a
 * fall of a gibson or two at 12 to 16; walking over the curve of a small core, or of a weak wild one, leaves it and
 * comes back at a few.
 */
export const LAND_MIN_SPEED = 8
/** The speed down onto the core, gibsons a second, that lands at full strength (a jump's); slower is softer. */
export const LAND_HARD = 26

const NONE: ReadonlySet<string> = new Set()

/** Whether the well of field key `key` is a wild one (its centre moves). */
function wildByKey(key: string): boolean {
  const i = wellField.slotOf(key)
  return i >= 0 && wellField.isMoving(i)
}

const heard = {
  /** The wells pulling you as last heard. */
  pulled: NONE,
  /** When each well that pulled you stopped, ms: kept REENTER_MS. */
  left: new Map<string, number>(),
  /** Whether the walker stood on a core when last told, since when it has not, and when it last landed with a sound. */
  onCore: false,
  offAt: -Infinity,
  landedAt: -Infinity,
}

/**
 * The wells pulling you are now `wells` (with gravity `on`; off, none pulls you), at `now` ms: plays the entering
 * sound once for a well that starts to pull you, unless it let you go less than REENTER_MS ago. A wild well among
 * those new plays the wild one. Returns the sound played, or null.
 */
export function hearPull(wells: ReadonlySet<string>, on: boolean, now: number, wild: (key: string) => boolean = wildByKey): 'wellEnter' | 'wellEnterWild' | null {
  const next = on ? wells : NONE
  const was = heard.pulled
  if (next === was) return null
  for (const k of was) if (!next.has(k)) heard.left.set(k, now)
  let fresh = false
  let wildOne = false
  for (const k of next) {
    if (was.has(k)) continue
    const out = heard.left.get(k)
    heard.left.delete(k)
    if (out !== undefined && now - out < REENTER_MS) continue
    fresh = true
    if (wild(k)) wildOne = true
  }
  heard.pulled = next
  for (const [k, at] of heard.left) if (now - at >= REENTER_MS) heard.left.delete(k)
  if (!fresh) return null
  const name = wildOne ? 'wellEnterWild' : 'wellEnter'
  sfx.play(name)
  return name
}

/**
 * The walker under the wells, once a frame (store/walkFluid.ts): standing on a core or not (`onCore`, the core a wild
 * well's: `wild`), and its speed down along its up, gibsons a second, before the frame's steps. Plays the landing once
 * it comes to stand on a core after LAND_AIR_MS or more off it, at LAND_MIN_SPEED or faster, and LAND_GAP_MS or more
 * since the last. Returns whether it played.
 */
export function hearCore(onCore: boolean, wild: boolean, down: number, now: number): boolean {
  const h = heard
  let landed = false
  if (onCore && !h.onCore && down >= LAND_MIN_SPEED && now - h.offAt >= LAND_AIR_MS && now - h.landedAt >= LAND_GAP_MS) {
    h.landedAt = now
    sfx.play(wild ? 'wellLandWild' : 'wellLand', Math.min(1, Math.max(0, down / LAND_HARD)))
    landed = true
  }
  if (!onCore && h.onCore) h.offAt = now
  h.onCore = onCore
  return landed
}

/** For tests: forget what was heard. */
export function resetWellSounds(): void {
  heard.pulled = NONE
  heard.left.clear()
  heard.onCore = false
  heard.offAt = -Infinity
  heard.landedAt = -Infinity
}

// The pull's store changes only when a well starts or stops pulling you, or gravity turns on or off: heard then.
useWellPull.subscribe((s) => { hearPull(s.wells, s.on, typeof performance !== 'undefined' ? performance.now() : Date.now()) })
