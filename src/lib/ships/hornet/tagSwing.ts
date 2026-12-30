/**
 * tagSwing.ts - the REMOVE BEFORE FLIGHT tag on the Hornet's key (owner, 2026-12-31: "it looks like it's T-posing - not
 * natural at all"): it hangs from the split ring under the bike's down, its long body lying back against the dash
 * face where it can't hang lower, a little off square, and swings about the ring as a damped pendulum on two axes. It
 * lags a lean and settles, flicks on a landing, trails back under ACCEL, and the key's turn sets it swinging.
 *
 * All in the key plate's frame (visor.ts ignition): +Z out of the dash face, +Y up the face, +X across. The plate is
 * laid flush on the tank (visor.ts gives its turn). The direction is the ring to the tag's far end, a unit vector.
 */

import { Matrix4, Quaternion, Vector3, type Object3D } from 'three'

export type V3 = [number, number, number]

export const TAG = {
  /** The tag from the ring to its far end, and the ring's height above the dash face (m). */
  length: 0.125,
  ringUp: 0.058,
  /** How far off square it rests (radians about the face normal): never perfectly square. */
  restYaw: 0.3,
  /** Its lie back down the panel toward the rider (a share of gravity), as a tag drapes from a key: so a little lean
   *  swings it a little, never all the way round. */
  lie: 0.4,
  /** The pendulum: about 1.4 swings a second, lightly damped. */
  hz: 1.4,
  zeta: 0.16,
  /** The lean lag (per radian of lean change), ACCEL's trail (share of gravity per g/s per s, and its most), a
   *  landing's flick (per second, at the far end), the key's turn (per radian a second). */
  lean: 1.2,
  accel: 0.004,
  accelMost: 0.45,
  land: 2.2,
  key: 0.035,
}

const dot = (a: V3, b: V3): number => a[0] * b[0] + a[1] * b[1] + a[2] * b[2]
const len = (a: V3): number => Math.hypot(a[0], a[1], a[2])
const scale = (a: V3, k: number): V3 => [a[0] * k, a[1] * k, a[2] * k]
const add = (a: V3, b: V3): V3 => [a[0] + b[0], a[1] + b[1], a[2] + b[2]]
const unit = (a: V3): V3 => { const l = len(a) || 1; return scale(a, 1 / l) }

/** The plate's lie: tipped back `tip` radians from upright, or any turn as the nine numbers taking bike space to it. */
export type Tip = number | readonly number[]

/** A bike-space vector (+Y up, +Z back) in the plate's frame. */
export function toPlate(v: V3, tip: Tip): V3 {
  if (typeof tip !== 'number') return [tip[0] * v[0] + tip[1] * v[1] + tip[2] * v[2], tip[3] * v[0] + tip[4] * v[1] + tip[5] * v[2], tip[6] * v[0] + tip[7] * v[1] + tip[8] * v[2]]
  const c = Math.cos(tip), s = Math.sin(tip)
  return [v[0], v[1] * c - v[2] * s, v[1] * s + v[2] * c]
}

/** The lowest the tag can point: its far end on the dash face (the Z it stays at or above). */
export const minOut = (): number => -TAG.ringUp / TAG.length

/** Kept above the dash face: a direction pointing into it is laid back onto it. */
export function keepOut(d: V3): V3 {
  const m = minOut(), u = unit(d)
  if (u[2] >= m) return u
  const flat = Math.hypot(u[0], u[1])
  if (flat < 1e-6) return [0, -Math.sqrt(1 - m * m), m]
  const k = Math.sqrt(1 - m * m) / flat
  return [u[0] * k, u[1] * k, m]
}

/** Where it settles with `g` pulling (a plate-frame direction): along the pull, laid onto the face, turned off square. */
export function restDir(g: V3): V3 {
  const d = keepOut(add(unit(g), [0, -TAG.lie, 0]))
  const c = Math.cos(TAG.restYaw), s = Math.sin(TAG.restYaw)
  return keepOut([d[0] * c - d[1] * s, d[0] * s + d[1] * c, d[2]])
}

export interface TagState { d: V3; v: V3; leanSlow: number; speedWas: number; airWas: boolean; keyWas: number; fresh: boolean }

export function tagState(tip: Tip): TagState {
  return { d: restDir(toPlate([0, -1, 0], tip)), v: [0, 0, 0], leanSlow: 0, speedWas: 0, airWas: false, keyWas: 0, fresh: true }
}

export interface TagFeel { lean: number; speed: number; air: boolean; key: number }

/** One step: the pull (gravity, the lean's lag, ACCEL's trail) as a spring toward its rest, kicks on landing and key. */
export function tagStep(s: TagState, dt: number, f: TagFeel, tip: Tip): TagState {
  if (s.fresh || !(dt > 0)) return { ...s, leanSlow: f.lean, speedWas: f.speed, airWas: f.air, keyWas: f.key, fresh: false }
  const h = Math.min(dt, 0.05)
  const leanSlow = s.leanSlow + (f.lean - s.leanSlow) * (1 - Math.exp(-h / 0.35))
  const accel = Math.max(-TAG.accelMost, Math.min(TAG.accelMost, ((f.speed - s.speedWas) / h) * TAG.accel))
  // In bike space: down, pushed across by the lean changing and back (+Z) under ACCEL.
  const pull = toPlate([Math.max(-0.9, Math.min(0.9, -TAG.lean * (f.lean - leanSlow))), -1, accel], tip)
  const rest = restDir(pull)
  const w = 2 * Math.PI * TAG.hz
  let v = s.v
  // Landing: the far end flicks up off the face; the key's turn swings it across.
  if (s.airWas && !f.air) v = add(v, scale(toPlate([0, 1, 0], tip), TAG.land))
  const keyRate = (f.key - s.keyWas) / h
  if (keyRate) v = add(v, [keyRate * TAG.key, 0, 0])
  const acc = add(scale(add(rest, scale(s.d, -1)), w * w), scale(v, -2 * TAG.zeta * w))
  v = add(v, scale(acc, h))
  const d = keepOut(add(s.d, scale(v, h)))
  // Only the part of the speed along the sphere stays; against the face it stops dead.
  v = add(v, scale(d, -dot(v, d)))
  if (d[2] <= minOut() + 1e-6 && v[2] < 0) v = [v[0], v[1], 0]
  return { d, v, leanSlow, speedWas: f.speed, airWas: f.air, keyWas: f.key, fresh: false }
}

/** The tag's axes for a direction: its length along -Y down `d`, its face out of the dash (+Z) as near as it can. */
export function tagAxes(d: V3): { x: V3; y: V3; z: V3 } {
  const y = scale(d, -1)
  let z: V3 = add([0, 0, 1], scale(y, -y[2]))
  if (len(z) < 1e-4) z = [0, 1, 0]
  z = unit(z)
  const x: V3 = [y[1] * z[2] - y[2] * z[1], y[2] * z[0] - y[0] * z[2], y[0] * z[1] - y[1] * z[0]]
  return { x, y, z }
}

const basis = new Matrix4(), bx = new Vector3(), by = new Vector3(), bz = new Vector3(), qd = new Quaternion()
/** The tag's pivot turned to hang down `d`. */
export function hangTag(swing: Object3D, d: V3): void {
  const a = tagAxes(d)
  qd.setFromRotationMatrix(basis.makeBasis(bx.set(...a.x), by.set(...a.y), bz.set(...a.z)))
  // Two links (owner, 2026-12-31: "disconnect the REMOVE BEFORE FLIGHT tag from the keyring itself"): the split ring
  // hangs from the key's bow and turns part of the way, the tag hangs from the ring's wire through its grommet and turns
  // the rest (`swing.userData.tag`, visor.ts); a pivot with no tag link turns whole, as before.
  const tag = swing.userData.tag as Object3D | undefined
  if (!tag) { swing.quaternion.copy(qd); return }
  swing.quaternion.identity().slerp(qd, TAG_RING_SHARE)
  tag.quaternion.copy(swing.quaternion).invert().multiply(qd)
}
/** How much of the tag's swing its ring takes (the rest is the tag about the ring's wire). */
export const TAG_RING_SHARE = 0.55
