/**
 * walkMotion.ts: where a moving object's walls are in WALK (DECK-0003 §1.14
 * "Walkers": "§1.12 tests an object's faces where the object is drawn. For a
 * moving object, that is where it is drawn at the moment of the step").
 *
 * WALK holds a walker at a moving object's faces, and carries a walker that
 * rides one (store/useWalk.ts, the ride), only for an object whose motions
 * all MOVE it without turning it: `slide`, `orbit`, `lift` and `path`
 * (lib/anim.ts). Such an object's pose at any moment is its rest pose
 * shifted, so its walls are built once, at rest, and every question asks
 * them from the walker's point shifted back by the same amount
 * (store/walkWalls.ts). An object that turns (`turn`, `swing`, alone or with
 * the others) still stops no walker, as §1.14 asks of a client that does not
 * test its faces: "rather than hold its walker at faces where it does not
 * draw them".
 *
 * The shift is taken in whole gibsons, the nearest to where the object is
 * drawn: the walker is a point at the centre of a whole gibson and every
 * step is one, so a face on the lattice at rest stays on it, and WALK's
 * exact questions stay exact (bigint gibsons first, lib/walkConstrain.ts).
 * The object as drawn is within half a gibson of its walls.
 *
 * The moment is the world clock's (lib/worldClock.ts, Unix time corrected
 * against the relay's), the clock the scene draws every `anim` by, so every
 * viewer whose clock agrees puts a platform at the same height. WALK reads
 * it once a frame (setWallTime, from the ride's frame): a step, a fall and
 * a ride within one frame all see the walls where that frame drew them.
 * Under reduced motion every object is met at its rest pose, as it is drawn
 * (§1.14 "Reduced motion").
 */

import type { ShardModel } from 'sno-core/shards'
import type { Pose } from 'sno-core/pose'
import { animOf, motionPose, newPose, phaseAt, type Motion, type MotionPose } from './anim'
import { reducedMotionNow } from './reducedMotion'
import { worldNow } from './worldClock'
import type { Position } from './space'

/** The motions that move an object without turning it: its walls are its rest walls, shifted. */
const CARRY_WORDS: ReadonlySet<string> = new Set(['slide', 'orbit', 'lift', 'path'])

/** A model unit in ticks (sno-core TICKS_PER_UNIT). */
const TICKS = 120

/** Whether every motion moves without turning (so WALK can hold and carry a walker on it); false for none. */
export function carriesWalkers(motions: readonly Motion[]): boolean {
  return motions.length > 0 && motions.every((m) => CARRY_WORDS.has(m.word))
}

/** A model's motions when WALK can stand a walker on them (carriesWalkers), else null. */
export function walkMotionOf(s: Pick<ShardModel, 'extra'>): readonly Motion[] | null {
  const motions = animOf(s)
  return carriesWalkers(motions) ? motions : null
}

/** One object's motion as its walls need it: the motions, its unit, and the pose its walls were built with (null for none). */
export interface WallMotion {
  motions: readonly Motion[]
  unit: number
  pose: Pose | null
}

const scratch: MotionPose[] = []
/** motionOffset's answer when no `out` is given: one array, reused (a frame of WALK allocates nothing for it). */
const offsetOut: [number, number, number] = [0, 0, 0]

/**
 * Where `m` puts the object at Unix time `t`, in cyberspace gibsons from its
 * rest pose, as floats: the motions' offsets added in order (none of them
 * turns, so they compose by adding), from the model frame (DECK-0003 §2,
 * +Z toward the viewer: cyberspace Z flipped) into cyberspace axes, through
 * the pose the walls stand in, and from ticks into gibsons at the object's
 * unit. Zero under reduced motion. Written into `out` (by default one shared
 * array, so read it before the next call).
 */
export function motionOffset(m: WallMotion, t: number, reduced: boolean = reducedMotionNow(), out: [number, number, number] = offsetOut): [number, number, number] {
  if (reduced) { out[0] = 0; out[1] = 0; out[2] = 0; return out }
  let x = 0, y = 0, z = 0
  for (let i = 0; i < m.motions.length; i++) {
    const p = (scratch[i] ??= newPose())
    motionPose(m.motions[i], phaseAt(m.motions[i], t), p)
    x += p.t[0]; y += p.t[1]; z += p.t[2]
  }
  // Model frame to cyberspace axes: Z flips.
  const g = 2 ** m.unit / TICKS
  const vx = x * g, vy = y * g, vz = -z * g
  const q = m.pose
  // The pose, as sno-core applyPose turns a vector: out[j] = sum_i v[i] pose[i * 3 + j].
  if (q) {
    out[0] = vx * q[0] + vy * q[3] + vz * q[6]
    out[1] = vx * q[1] + vy * q[4] + vz * q[7]
    out[2] = vx * q[2] + vy * q[5] + vz * q[8]
  } else { out[0] = vx; out[1] = vy; out[2] = vz }
  return out
}

/** motionOffset in whole gibsons: the nearest gibson on each axis (the walls' shift). */
export function motionShift(m: WallMotion, t: number, reduced?: boolean): Position {
  const o = motionOffset(m, t, reduced)
  return { x: BigInt(Math.round(o[0])), y: BigInt(Math.round(o[1])), z: BigInt(Math.round(o[2])) }
}

/**
 * Whether `shift` is already where `m` puts the object at `t` (motionShift),
 * asked without making anything: a frame of a still or resting platform
 * allocates nothing.
 */
export function shiftHolds(m: WallMotion, t: number, shift: Position, reduced?: boolean): boolean {
  const o = motionOffset(m, t, reduced)
  return Math.round(o[0]) === Number(shift.x) && Math.round(o[1]) === Number(shift.y) && Math.round(o[2]) === Number(shift.z)
}

/** One cycle of the slowest of `m`'s motions, seconds: how long a held ride waits for its platform to come back, capped by store/useWalk.ts HELD_WAIT_MAX_S. */
export function longestCycle(m: Pick<WallMotion, 'motions'>): number {
  let s = 0
  for (const x of m.motions) s = Math.max(s, x.b / Math.abs(x.c))
  return s
}

/**
 * The moment WALK's walls are asked at, Unix seconds: set once a frame
 * (store/useWalk.ts tickRide) and by tests. Before any frame, the world
 * clock now.
 */
export const wallClock = { t: worldNow() }
