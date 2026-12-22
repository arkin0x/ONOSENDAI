/**
 * walkMotion.ts: where a moving object's walls are in WALK (DECK-0003 §1.14
 * "Walkers": "§1.12 tests an object's faces where the object is drawn. For a
 * moving object, that is where it is drawn at the moment of the step").
 *
 * Every motion holds a walker (arkinox, 2026-12-13: "shards with motion don't
 * support collision?!"): `turn`, `swing`, `slide`, `orbit`, `lift` and
 * `path`, a facing path included, and any of them together. An object's
 * walls are built once, at rest, and put where it is drawn each frame by one
 * matrix (motionMatrix): its motions composed by lib/anim.ts composeRender,
 * the very function the scene draws it with (scene/animMotion.ts), about its
 * own origin, through the frame it is placed in. A part placed in another
 * object (DECK-0003 §1.9) is carried by every moving part above it too
 * (store/walkWalls.ts). Nothing is rebuilt per frame: a placement's corners
 * are put where they stand only when a question comes near them
 * (lib/walkConstrain.ts firstHit).
 *
 * The moment is the world clock's (lib/worldClock.ts, Unix time corrected
 * against the relay's), the clock the scene draws every `anim` by, read once
 * a frame from the same reading (scene/Scene.tsx Rig hands tickRide the
 * scene's own clock reading): a step, a fall and a ride within one frame all
 * see the walls where that frame drew them. Under reduced motion every object
 * is met at its rest pose, as it is drawn (§1.14 "Reduced motion").
 *
 * motionOffset and its kin below are the translation alone (no turn), kept
 * for what reads an offset and not a pose.
 */

import type { ShardModel } from 'sno-core/shards'
import type { Pose } from 'sno-core/pose'
import { animOf, composeRender, motionPose, newPose, phaseAt, type Motion, type MotionPose } from './anim'
import { reducedMotionNow } from './reducedMotion'
import { worldNow } from './worldClock'
import type { Position } from './space'

/** A model unit in ticks (sno-core TICKS_PER_UNIT). */
const TICKS = 120

/**
 * Whether WALK holds and carries a walker on an object with these motions:
 * every motion it can read does (any non-empty list). The name is kept from
 * when only the motions that move without turning did.
 */
export function carriesWalkers(motions: readonly Motion[]): boolean {
  return motions.length > 0
}

/** A model's motions when it moves at all, else null. */
export function walkMotionOf(s: Pick<ShardModel, 'extra'>): readonly Motion[] | null {
  const motions = animOf(s)
  return carriesWalkers(motions) ? motions : null
}

/**
 * One object's motion as its walls need it: the motions, its unit, and the
 * pose its walls were built with (null for none). For a part placed inside
 * another shard (DECK-0003 §1.9), `unit` is the unit of the shard placed in
 * the world, `frame` is where the part is placed in that shard at rest, and
 * `outer` is the motion of a moving part that places it, if any: it moves
 * with that one too.
 */
export interface WallMotion {
  motions: readonly Motion[]
  unit: number
  pose: Pose | null
  /**
   * A part's rest frame: column-major 4x4, from the part's render frame in
   * its own model units to the world shard's render frame in that shard's
   * model units (walkConstrain wallMesh), the pose of the world shard
   * included. Its linear part carries the part's motion, as the scene draws
   * it (scene/ShardMesh.tsx Placements, then animMotion.ts AnimGroups).
   */
  frame?: ArrayLike<number>
  /** The motion of the moving part that places this one, added to its own (none of them turns, so they add). */
  outer?: WallMotion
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
 * unit. A part's goes through its rest frame instead (WallMotion `frame`),
 * and adds the offsets of the moving parts that place it (`outer`). Zero
 * under reduced motion. Written into `out` (by default one shared array, so
 * read it before the next call).
 */
export function motionOffset(m: WallMotion, t: number, reduced: boolean = reducedMotionNow(), out: [number, number, number] = offsetOut): [number, number, number] {
  out[0] = 0; out[1] = 0; out[2] = 0
  if (reduced) return out
  // A part moves with every moving part that places it: their offsets add.
  for (let q: WallMotion | undefined = m; q; q = q.outer) addOffset(q, t, out)
  return out
}

/** One motion's offset at `t` (motionOffset), in cyberspace gibsons, added into `out`. */
function addOffset(m: WallMotion, t: number, out: [number, number, number]): void {
  let x = 0, y = 0, z = 0
  for (let i = 0; i < m.motions.length; i++) {
    const p = (scratch[i] ??= newPose())
    motionPose(m.motions[i], phaseAt(m.motions[i], t), p)
    x += p.t[0]; y += p.t[1]; z += p.t[2]
  }
  const f = m.frame
  if (f) {
    // A part: its model frame is its render frame times TICKS (lib/anim.ts
    // composeRender), turned and scaled by its rest frame into the world
    // shard's render frame, then into gibsons at that shard's unit, with Z
    // flipped into cyberspace.
    const g = 2 ** m.unit / TICKS
    out[0] += (f[0] * x + f[4] * y + f[8] * z) * g
    out[1] += (f[1] * x + f[5] * y + f[9] * z) * g
    out[2] -= (f[2] * x + f[6] * y + f[10] * z) * g
    return
  }
  // Model frame to cyberspace axes: Z flips.
  const g = 2 ** m.unit / TICKS
  const vx = x * g, vy = y * g, vz = -z * g
  const q = m.pose
  // The pose, as sno-core applyPose turns a vector: out[j] = sum_i v[i] pose[i * 3 + j].
  if (q) {
    out[0] += vx * q[0] + vy * q[3] + vz * q[6]
    out[1] += vx * q[1] + vy * q[4] + vz * q[7]
    out[2] += vx * q[2] + vy * q[5] + vz * q[8]
  } else { out[0] += vx; out[1] += vy; out[2] += vz }
}

/** motionOffset in whole gibsons: the nearest gibson on each axis (for tests and the DEV handle; the walls themselves stand where the object is drawn). */
export function motionShift(m: WallMotion, t: number, reduced?: boolean): Position {
  const o = motionOffset(m, t, reduced)
  return { x: BigInt(Math.round(o[0])), y: BigInt(Math.round(o[1])), z: BigInt(Math.round(o[2])) }
}

/** One cycle of the slowest of `m`'s motions, seconds: how long a held ride waits for its platform to come back, capped by store/useWalk.ts HELD_WAIT_MAX_S. */
export function longestCycle(m: Pick<WallMotion, 'motions'> & { outer?: WallMotion }): number {
  let s = 0
  for (let q: (Pick<WallMotion, 'motions'> & { outer?: WallMotion }) | undefined = m; q; q = q.outer) for (const x of q.motions) s = Math.max(s, x.b / Math.abs(x.c))
  return s
}

/**
 * The moment WALK's walls are asked at, Unix seconds: set once a frame
 * (store/useWalk.ts tickRide) and by tests. Before any frame, the world
 * clock now.
 */
export const wallClock = { t: worldNow() }

const poseScratch: MotionPose[] = []
const aScratch = new Float64Array(16)
const fInv = new Float64Array(16)
const mScratch = new Float64Array(16)

/** c = a · b, 4x4 column-major, into `out` (which may not alias a or b). */
export function mul4(a: ArrayLike<number>, b: ArrayLike<number>, out: Float64Array): Float64Array {
  for (let c = 0; c < 4; c++) for (let r = 0; r < 4; r++) {
    out[c * 4 + r] = a[r] * b[c * 4] + a[4 + r] * b[c * 4 + 1] + a[8 + r] * b[c * 4 + 2] + a[12 + r] * b[c * 4 + 3]
  }
  return out
}

/** The inverse of an affine 4x4 (column-major, last row 0 0 0 1), into `out`; the identity for a singular one. */
export function invAffine(m: ArrayLike<number>, out: Float64Array): Float64Array {
  const a = m[0], b = m[4], c = m[8], d = m[1], e = m[5], f = m[9], g = m[2], h = m[6], i = m[10]
  const A = e * i - f * h, B = -(d * i - f * g), C = d * h - e * g
  const det = a * A + b * B + c * C
  if (!(Math.abs(det) > 0) || !Number.isFinite(det)) { out.fill(0); out[0] = out[5] = out[10] = out[15] = 1; return out }
  const k = 1 / det
  const r00 = A * k, r01 = -(b * i - c * h) * k, r02 = (b * f - c * e) * k
  const r10 = B * k, r11 = (a * i - c * g) * k, r12 = -(a * f - c * d) * k
  const r20 = C * k, r21 = -(a * h - b * g) * k, r22 = (a * e - b * d) * k
  const tx = m[12], ty = m[13], tz = m[14]
  out[0] = r00; out[4] = r01; out[8] = r02
  out[1] = r10; out[5] = r11; out[9] = r12
  out[2] = r20; out[6] = r21; out[10] = r22
  out[3] = 0; out[7] = 0; out[11] = 0; out[15] = 1
  out[12] = -(r00 * tx + r01 * ty + r02 * tz)
  out[13] = -(r10 * tx + r11 * ty + r12 * tz)
  out[14] = -(r20 * tx + r21 * ty + r22 * tz)
  return out
}

/**
 * Where `m`'s own motions move its walls at Unix time `t`, as a column-major
 * 4x4 in the world shard's render frame and model units, into `out`:
 * F · A(t) · F⁻¹, where A(t) is the motions composed exactly as the scene
 * draws them (lib/anim.ts phaseAt, motionPose and composeRender, the scene's
 * own functions: scene/animMotion.ts animMatrix) and F is the frame the
 * object is placed in at rest (WallMotion `frame`: for the shard itself, its
 * pose and the corner shift; for a part, its placement). So a point of the
 * object at rest goes to where the scene draws it, turned about the object's
 * own origin. The motion of the parts that carry it is not included (the
 * walls compose that, store/walkWalls.ts). The identity under reduced motion,
 * or without a frame.
 */
export function motionMatrix(m: WallMotion, t: number, reduced: boolean = reducedMotionNow(), out: Float64Array = new Float64Array(16)): Float64Array {
  out.fill(0); out[0] = out[5] = out[10] = out[15] = 1
  const f = m.frame
  if (reduced || !f || m.motions.length === 0) return out
  for (let i = 0; i < m.motions.length; i++) motionPose(m.motions[i], phaseAt(m.motions[i], t), (poseScratch[i] ??= newPose()))
  composeRender(poseScratch, m.motions.length, aScratch)
  mul4(f, aScratch, mScratch)
  mul4(mScratch, invAffine(f, fInv), out)
  return out
}
