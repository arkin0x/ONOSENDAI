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
import { applyPose, type Pose } from 'sno-core/pose'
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

/**
 * Where `m` puts the object at Unix time `t`, in cyberspace gibsons from its
 * rest pose, as floats: the motions' offsets added in order (none of them
 * turns, so they compose by adding), from the model frame (DECK-0003 §2,
 * +Z toward the viewer: cyberspace Z flipped) into cyberspace axes, through
 * the pose the walls stand in, and from ticks into gibsons at the object's
 * unit. Zero under reduced motion.
 */
export function motionOffset(m: WallMotion, t: number, reduced: boolean = reducedMotionNow()): [number, number, number] {
  if (reduced) return [0, 0, 0]
  let x = 0, y = 0, z = 0
  for (let i = 0; i < m.motions.length; i++) {
    const p = (scratch[i] ??= newPose())
    motionPose(m.motions[i], phaseAt(m.motions[i], t), p)
    x += p.t[0]; y += p.t[1]; z += p.t[2]
  }
  // Model frame to cyberspace axes: Z flips.
  let v: [number, number, number] = [x / TICKS, y / TICKS, -z / TICKS]
  if (m.pose) v = applyPose(m.pose, v) as [number, number, number]
  const g = 2 ** m.unit
  return [v[0] * g, v[1] * g, v[2] * g]
}

/** motionOffset in whole gibsons: the nearest gibson on each axis (the walls' shift). */
export function motionShift(m: WallMotion, t: number, reduced?: boolean): Position {
  const o = motionOffset(m, t, reduced)
  const r = (v: number): bigint => BigInt(Math.round(v))
  return { x: r(o[0]), y: r(o[1]), z: r(o[2]) }
}

/**
 * The moment WALK's walls are asked at, Unix seconds: set once a frame
 * (store/useWalk.ts tickRide) and by tests. Before any frame, the world
 * clock now.
 */
export const wallClock = { t: worldNow() }
