/**
 * shipAttitude.ts - the turn of the ship you fly, one whole attitude (owner, 2026-12-31: "while in a ship we should have
 * a full Quaternion based rotation approach so that you can rotate all the way around fully upside down and you aren't
 * capped at looking straight up or straight down while in a ship").
 *
 * | | |
 * |---|---|
 * | what it is | the ship's nose, up and right, cyberspace axes, unit and square; cyberspace is LEFT-handed (lib/space.ts flipHandedness), so right = up x nose |
 * | when | from the moment you sit in a ship that flies (store/useShip.ts enterShip) until you get out; never a ground vehicle (the Cyber Hornet keeps the walk's own frame, lib/ships/ground/ride.ts) |
 * | a drag, LOOK, the stick | turns it about its OWN axes: across is a yaw about its up, up and down a pitch about its right (shipTurn); no limit, so it loops and flies upside down |
 * | the world's up | plays no part while you fly: nothing levels it |
 * | the camera | the seat and VIEW behind you go by it (scene/orbitRoll.ts orbitCamera, scene/followCam.ts with its up) |
 * | the walk | walkFacing is its nose and right (the throttle along the nose; the side and vertical thrusters along its right and up: store/walkFluid.ts shipWish) |
 * | held in an orbit | the orbit turns it with the lane (store/shipOrbit.ts shipFrame writes it here) |
 * | getting out | you stand upright on the walk's own up, facing the nose laid flat (or, nose straight up or down, the way the ship's top was), and the picture eases there (shipAttEnd) |
 *
 * Plain numbers, nothing allocated in a turn.
 */

import { Matrix4, Quaternion, Vector3 } from 'three'
import { faceWalkToward, walkFacePending } from '../lib/walkLook'
import { walkFacing } from '../lib/walkEye'
import type { AxisDirection } from '../lib/space'

export const shipAtt = {
  /** A flying ship's attitude rules the look now. */
  on: false,
  nose: Float64Array.of(0, 0, -1),
  up: Float64Array.of(0, 1, 0),
  right: Float64Array.of(-1, 0, 0),
}

const t = new Float64Array(3)

/** right = up x nose, then up = nose x right, all unit: square again after any turn (left-handed cyberspace). */
function square(): void {
  const n = shipAtt.nose, u = shipAtt.up, r = shipAtt.right
  let k = Math.hypot(n[0], n[1], n[2])
  if (!(k > 1e-12)) { n[0] = 0; n[1] = 0; n[2] = -1; k = 1 }
  n[0] /= k; n[1] /= k; n[2] /= k
  r[0] = u[1] * n[2] - u[2] * n[1]; r[1] = u[2] * n[0] - u[0] * n[2]; r[2] = u[0] * n[1] - u[1] * n[0]
  k = Math.hypot(r[0], r[1], r[2])
  if (!(k > 1e-9)) {
    // Up along the nose: any square right will do.
    const a = Math.abs(n[1]) < 0.9 ? [0, 1, 0] : [1, 0, 0]
    r[0] = a[1] * n[2] - a[2] * n[1]; r[1] = a[2] * n[0] - a[0] * n[2]; r[2] = a[0] * n[1] - a[1] * n[0]
    k = Math.hypot(r[0], r[1], r[2])
  }
  r[0] /= k; r[1] /= k; r[2] /= k
  u[0] = n[1] * r[2] - n[2] * r[1]; u[1] = n[2] * r[0] - n[0] * r[2]; u[2] = n[0] * r[1] - n[1] * r[0]
}

/** What face() last wrote into walkFacing: a facing written by anything else since is taken up (shipAttFollow). */
const wrote = { fx: 0, fy: 0, fz: -1, rx: -1, ry: 0, rz: 0 }

/** The walk's facing from the attitude (lib/walkEye.ts walkFacing): what the throttle and the thrusters go by. */
export function face(): void {
  const n = shipAtt.nose, r = shipAtt.right
  walkFacing.forward = { x: n[0], y: n[1], z: n[2] }
  walkFacing.right = { x: r[0], y: r[1], z: r[2] }
  walkFacing.valid = true
  wrote.fx = n[0]; wrote.fy = n[1]; wrote.fz = n[2]
  wrote.rx = r[0]; wrote.ry = r[1]; wrote.rz = r[2]
}

/**
 * Seated in a ship that flies: its attitude starts as you looked, `forward` and `right` (cyberspace, the walk's facing,
 * the picture as it was drawn, a well's roll and all), so nothing turns as you sit, its top on the side of `upHint` (the
 * walker's up: a look on foot is never upside down). False when there is no facing yet.
 */
export function shipAttBegin(forward: { x: number; y: number; z: number }, right: { x: number; y: number; z: number }, upHint?: AxisDirection): boolean {
  const f = [forward.x, forward.y, forward.z], r = [right.x, right.y, right.z]
  if (!(Math.hypot(f[0], f[1], f[2]) > 1e-9) || !(Math.hypot(r[0], r[1], r[2]) > 1e-9)) return false
  shipAtt.nose.set(f)
  // up = nose x right (left-handed: right = up x nose).
  const u = shipAtt.up
  u[0] = f[1] * r[2] - f[2] * r[1]; u[1] = f[2] * r[0] - f[0] * r[2]; u[2] = f[0] * r[1] - f[1] * r[0]
  if (upHint) {
    const i = upHint.axis === 'x' ? 0 : upHint.axis === 'y' ? 1 : 2
    if (u[i] * upHint.dir < 0) { u[0] = -u[0]; u[1] = -u[1]; u[2] = -u[2] }
  }
  square()
  shipAtt.on = true
  righting.on = false
  face()
  return true
}

/**
 * Each frame of the walk while flying: the walk's facing is the attitude's, unless something else wrote another facing
 * since (a stager, or a test steering the old way): that one is taken up, upright on `upHint`.
 */
export function shipAttFollow(upHint: AxisDirection): void {
  const f = walkFacing.forward, r = walkFacing.right
  const off = Math.abs(f.x - wrote.fx) + Math.abs(f.y - wrote.fy) + Math.abs(f.z - wrote.fz) + Math.abs(r.x - wrote.rx) + Math.abs(r.y - wrote.ry) + Math.abs(r.z - wrote.rz)
  if (walkFacing.valid && off > 1e-4) shipAttBegin(f, r, upHint)
  else face()
}

/**
 * Turn the whole ship by `rad` about the cyberspace `axis` (unit), as the walk's facing is turned (lib/walkLook.ts
 * walkTurnBy: a well's pull swinging the nose round with the path, a ride carrying you).
 */
export function shipAttRotate(axis: readonly number[], rad: number): void {
  if (!shipAtt.on || !(Math.abs(rad) > 0) || !Number.isFinite(rad)) return
  const c = Math.cos(rad), s = Math.sin(rad), k = axis
  for (const v of [shipAtt.nose, shipAtt.up]) {
    const d = (k[0] * v[0] + k[1] * v[1] + k[2] * v[2]) * (1 - c)
    const x = k[1] * v[2] - k[2] * v[1], y = k[2] * v[0] - k[0] * v[2], z = k[0] * v[1] - k[1] * v[0]
    v[0] = v[0] * c + x * s + k[0] * d; v[1] = v[1] * c + y * s + k[1] * d; v[2] = v[2] * c + z * s + k[2] * d
  }
  square()
  face()
}

/** Point the ship along `nose`, its top on the side of `upHint` (upright on it), as far as the nose allows. */
export function shipAttAim(nose: ArrayLike<number>, upHint: AxisDirection): void {
  const n = [nose[0], nose[1], nose[2]]
  const l = Math.hypot(n[0], n[1], n[2])
  if (!(l > 1e-9)) return
  const u = [0, 0, 0]
  u[upHint.axis === 'x' ? 0 : upHint.axis === 'y' ? 1 : 2] = upHint.dir
  // Nose straight along the up: the top stays where it was, as near as it can.
  const d = (u[0] * n[0] + u[1] * n[1] + u[2] * n[2]) / l
  if (Math.abs(d) > 0.999) u.splice(0, 3, shipAtt.up[0], shipAtt.up[1], shipAtt.up[2])
  shipAttSet(n.map((x) => x / l), u)
  if (shipAtt.on) face()
}

/** Set whole, nose and up (cyberspace, any length): an orbit turning the ship with its lane (store/shipOrbit.ts). */
export function shipAttSet(nose: ArrayLike<number>, up: ArrayLike<number>): void {
  righting.on = false
  shipAtt.nose[0] = nose[0]; shipAtt.nose[1] = nose[1]; shipAtt.nose[2] = nose[2]
  shipAtt.up[0] = up[0]; shipAtt.up[1] = up[1]; shipAtt.up[2] = up[2]
  square()
  if (shipAtt.on) face()
}

/**
 * Turn the ship `yaw` radians to its right, `pitch` radians nose down and `roll` radians right wing down, each about
 * its own axes as it is now (the senses a drag on the scene has: right turns right, down tips the nose down). Nothing
 * limits any of them: past straight up it goes on over onto its back.
 */
export function shipTurn(yaw: number, pitch: number, roll = 0): void {
  if (!(Number.isFinite(yaw) && Number.isFinite(pitch) && Number.isFinite(roll))) return
  // Never stops RIGHT SHIP: the mouse or the finger on its way to the button turns the view a little, and a press that
  // undid itself would be no button at all (pictures, 2026-12-31). For its 0.8 s the righting has the attitude.
  const n = shipAtt.nose, u = shipAtt.up, r = shipAtt.right
  if (yaw !== 0) {
    const c = Math.cos(yaw), s = Math.sin(yaw)
    for (let i = 0; i < 3; i++) { t[i] = n[i] * c + r[i] * s; r[i] = r[i] * c - n[i] * s; n[i] = t[i] }
  }
  if (pitch !== 0) {
    const c = Math.cos(pitch), s = Math.sin(pitch)
    for (let i = 0; i < 3; i++) { t[i] = n[i] * c - u[i] * s; u[i] = u[i] * c + n[i] * s; n[i] = t[i] }
  }
  if (roll !== 0) {
    const c = Math.cos(roll), s = Math.sin(roll)
    for (let i = 0; i < 3; i++) { t[i] = u[i] * c + r[i] * s; r[i] = r[i] * c - u[i] * s; u[i] = t[i] }
  }
  square()
  if (shipAtt.on) face()
}

/** Whether a drag turns the ship you fly (its attitude rules the look). */
export const shipAttFlying = (): boolean => shipAtt.on

/**
 * Out of the seat: the attitude lets go, and you stand upright on the walk's own up `g` (lib/walkDown.ts upOf), facing the nose
 * laid flat across it; with the nose straight up or down, the way the ship's top pointed laid flat (the way your head
 * was). The rig takes that facing on its next frame (lib/walkLook.ts faceWalkToward) and the picture eases from the
 * ship's turn to it (scene/orbitRoll.ts).
 */
export function shipAttEnd(g: AxisDirection): void {
  if (!shipAtt.on) return
  shipAtt.on = false
  righting.on = false
  const ax = g.axis === 'x' ? 0 : g.axis === 'y' ? 1 : 2
  const flat = (v: Float64Array): number[] => { const o = [v[0], v[1], v[2]]; o[ax] = 0; return o }
  let f = flat(shipAtt.nose)
  if (Math.hypot(f[0], f[1], f[2]) < 0.2) f = flat(shipAtt.up)
  const k = Math.hypot(f[0], f[1], f[2])
  // A facing already asked as you get out (the Brawler's work pad faces you into it) is the one kept.
  if (k > 1e-9 && !walkFacePending()) faceWalkToward({ x: f[0] / k, y: f[1] / k, z: f[2] / k })
}

// ---------------------------------------------------------------------------
// RIGHT SHIP (owner, 2026-12-31: "a button ... that rights your ship to a Y up orientation"): a smooth turn, over
// RIGHT_SHIP_S, to upright on the world's up, the heading kept.

/** How long righting the ship takes, seconds. */
export const RIGHT_SHIP_S = 0.8
/** RIGHT SHIP shows once the ship's top is more than this far off upright, radians (15 degrees). */
export const RIGHT_SHIP_TILT = (15 * Math.PI) / 180

const righting = { on: false, t: 0, from: new Quaternion(), to: new Quaternion() }
const m4 = new Matrix4()
const vr = new Vector3(), vu = new Vector3(), vn = new Vector3()
const qt = new Quaternion()

/** The attitude as a turn: the columns right, up, nose (a proper rotation: right = up x nose). */
function toQuat(n: ArrayLike<number>, u: ArrayLike<number>, r: ArrayLike<number>, out: Quaternion): Quaternion {
  return out.setFromRotationMatrix(m4.makeBasis(vr.set(r[0], r[1], r[2]), vu.set(u[0], u[1], u[2]), vn.set(n[0], n[1], n[2]))).normalize()
}

/** How far the ship's top is off `up` (the world's), radians. */
export function shipTilt(up: AxisDirection): number {
  const i = up.axis === 'x' ? 0 : up.axis === 'y' ? 1 : 2
  return Math.acos(Math.max(-1, Math.min(1, shipAtt.up[i] * up.dir)))
}

/**
 * Right the ship: upright on `up` (the world's), facing the nose laid flat; with the nose straight up or down, the way
 * its belly faced laid flat. Eased over RIGHT_SHIP_S (shipAttStep). False when not flying.
 */
export function shipRightStart(up: AxisDirection): boolean {
  if (!shipAtt.on) return false
  const i = up.axis === 'x' ? 0 : up.axis === 'y' ? 1 : 2
  const flat = (v: ArrayLike<number>, k: number): number[] => { const o = [v[0] * k, v[1] * k, v[2] * k]; o[i] = 0; return o }
  let f = flat(shipAtt.nose, 1)
  if (Math.hypot(f[0], f[1], f[2]) < 0.2) f = flat(shipAtt.up, -1)
  const fl = Math.hypot(f[0], f[1], f[2])
  if (!(fl > 1e-9)) return false
  const n = [f[0] / fl, f[1] / fl, f[2] / fl]
  const u = [0, 0, 0]
  u[i] = up.dir
  const r = [u[1] * n[2] - u[2] * n[1], u[2] * n[0] - u[0] * n[2], u[0] * n[1] - u[1] * n[0]]
  toQuat(shipAtt.nose, shipAtt.up, shipAtt.right, righting.from)
  toQuat(n, u, r, righting.to)
  righting.t = 0
  righting.on = true
  return true
}

/** Being righted now. */
export const shipRighting = (): boolean => righting.on

/** `dt` seconds of RIGHT SHIP's turn, while one is under way. */
export function shipAttStep(dt: number): void {
  if (!righting.on || !shipAtt.on || !(dt > 0)) return
  righting.t += dt
  const x = Math.min(1, righting.t / RIGHT_SHIP_S)
  qt.slerpQuaternions(righting.from, righting.to, x * x * (3 - 2 * x))
  vn.set(0, 0, 1).applyQuaternion(qt)
  vu.set(0, 1, 0).applyQuaternion(qt)
  shipAtt.nose[0] = vn.x; shipAtt.nose[1] = vn.y; shipAtt.nose[2] = vn.z
  shipAtt.up[0] = vu.x; shipAtt.up[1] = vu.y; shipAtt.up[2] = vu.z
  square()
  face()
  if (x >= 1) righting.on = false
}

// ---------------------------------------------------------------------------
// LOCK UPRIGHT (owner, 2027-01-01: "while locked, we go back to non-quaternion Y+ rotation"; store/lockUpright.ts):
// the ship is eased level with RIGHT SHIP's own turn, the heading and climb kept, and then the attitude is parked
// (shipAttPark): the ship flies by the walk's upright look again, as before the whole attitude came (#1691), a yaw
// about the world's up and a pitch no further than straight up or down. Turning the lock off takes the attitude up
// again from that look as it is (shipAttBegin), so nothing turns.

/** How close to straight up or down the level nose comes, radians: the walk's own look (workshop/benchAxes.ts orbitOffset, POLE_MARGIN). */
export const GIMBAL_POLE = 0.02
/** The most the nose climbs or dives as it is levelled, radians from level. */
export const GIMBAL_LIMIT = Math.PI / 2 - GIMBAL_POLE
/** Off level by more than this (radians), the lock eases the ship level over RIGHT_SHIP_S rather than at once. */
export const LEVEL_EASE = (2 * Math.PI) / 180

const lv = { h: [0, 0, 0], n: [0, 0, 0], u: [0, 0, 0] }

/**
 * The level attitude nearest the ship as it is, into lv: the heading the nose laid flat on `up` (straight up or down,
 * the belly's way as the nose came there), the climb held inside GIMBAL_LIMIT, the wings level. False when not flying.
 */
function levelOf(up: AxisDirection): boolean {
  if (!shipAtt.on) return false
  const i = up.axis === 'x' ? 0 : up.axis === 'y' ? 1 : 2, d = up.dir
  const N = shipAtt.nose, U = shipAtt.up
  const h = lv.h
  h[0] = N[0]; h[1] = N[1]; h[2] = N[2]; h[i] = 0
  if (!(Math.hypot(h[0], h[1], h[2]) > 1e-6)) {
    // Straight up: the top faces back, so the heading is against it; straight down, along it.
    const s = N[i] * d > 0 ? -1 : 1
    h[0] = U[0] * s; h[1] = U[1] * s; h[2] = U[2] * s; h[i] = 0
  }
  const k = Math.hypot(h[0], h[1], h[2])
  if (!(k > 1e-9)) return false
  h[0] /= k; h[1] /= k; h[2] /= k
  const e = Math.max(-GIMBAL_LIMIT, Math.min(GIMBAL_LIMIT, Math.asin(Math.max(-1, Math.min(1, N[i] * d)))))
  const c = Math.cos(e), s = Math.sin(e)
  for (let j = 0; j < 3; j++) { lv.n[j] = h[j] * c; lv.u[j] = -h[j] * s }
  lv.n[i] += d * s
  lv.u[i] += d * c
  return true
}

const qa = new Quaternion(), qb = new Quaternion()

/**
 * Bring the ship level on `up`, the heading and climb kept: at once when it is off by LEVEL_EASE or less, else eased
 * there with RIGHT SHIP's turn (shipAttStep). True once it is level and no turn runs.
 */
export function shipLevelStep(up: AxisDirection): boolean {
  if (righting.on || !levelOf(up)) return false
  toQuat(shipAtt.nose, shipAtt.up, shipAtt.right, qa)
  const r = [lv.u[1] * lv.n[2] - lv.u[2] * lv.n[1], lv.u[2] * lv.n[0] - lv.u[0] * lv.n[2], lv.u[0] * lv.n[1] - lv.u[1] * lv.n[0]]
  toQuat(lv.n, lv.u, r, qb)
  const off = 2 * Math.acos(Math.min(1, Math.abs(qa.dot(qb))))
  if (off > LEVEL_EASE) {
    righting.from.copy(qa)
    righting.to.copy(qb)
    righting.t = 0
    righting.on = true
    return false
  }
  shipAtt.nose[0] = lv.n[0]; shipAtt.nose[1] = lv.n[1]; shipAtt.nose[2] = lv.n[2]
  shipAtt.up[0] = lv.u[0]; shipAtt.up[1] = lv.u[1]; shipAtt.up[2] = lv.u[2]
  square()
  face()
  return true
}

/**
 * Locked and level: the attitude lets go while you stay seated, and the walk's upright look (the nose, as face() last
 * wrote it) flies the ship. Unlike getting out (shipAttEnd) nothing is laid flat or faced again.
 */
export function shipAttPark(): void {
  shipAtt.on = false
  righting.on = false
}

/** For tests: forget it. */
export function resetShipAttForTest(): void {
  righting.on = false
  shipAtt.on = false
  shipAtt.nose.set([0, 0, -1])
  shipAtt.up.set([0, 1, 0])
  shipAtt.right.set([-1, 0, 0])
}
