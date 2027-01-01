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
  /** The split ring, its own link from the key's bow (owner, 2026-12-31: "they move as 1 piece right now"): short and
   *  heavy for its size, so it swings faster than the tag and settles flopped the other way, at an odd angle to it. */
  ring: { hz: 3.3, zeta: 0.2, flop: -0.42, pull: 0.6, lowest: -0.3 },
  /** Each link's twist about its own length (radians), its own spring: the ring quick, the tag slow; rest a little off. */
  twist: { ringHz: 2.6, tagHz: 1.05, zeta: 0.18, ringRest: 0.22, tagRest: -0.16, most: 0.9, lean: 2.4, key: 0.25, land: 3 },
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

/**
 * `d` and `v`: the tag (the grommet to its far end) and how fast it turns. `r` and `rv`: the ring (the key's bow to its
 * lowest wire), its own pendulum pulled down and along the tag hanging from it. `tw`: the ring's and the tag's twists
 * about their own lengths, and `tv` how fast. Two links that swing at their own rates, never one piece.
 */
export interface TagState { d: V3; v: V3; r: V3; rv: V3; tw: [number, number]; tv: [number, number]; leanSlow: number; speedWas: number; airWas: boolean; keyWas: number; fresh: boolean }

/** The ring's rest with `g` pulling and the tag hanging along `d`: between them, flopped off square the other way. */
export function ringRest(g: V3, d: V3): V3 {
  const R = TAG.ring
  const u = unit(add(unit(g), scale(d, R.pull)))
  const c = Math.cos(R.flop), s = Math.sin(R.flop)
  return keepRing([u[0] * c - u[1] * s, u[0] * s + u[1] * c, u[2]])
}
/** Kept off the key: the ring never folds back down into the key's head and shank under the bow (an angle limit). */
export function keepRing(r: V3): V3 {
  const u = unit(r), m = TAG.ring.lowest
  if (u[2] >= m) return u
  const flat = Math.hypot(u[0], u[1]) || 1, k = Math.sqrt(1 - m * m) / flat
  return [u[0] * k, u[1] * k, m]
}

export function tagState(tip: Tip): TagState {
  const g = toPlate([0, -1, 0], tip), d = restDir(g)
  return { d, v: [0, 0, 0], r: ringRest(g, d), rv: [0, 0, 0], tw: [TAG.twist.ringRest, TAG.twist.tagRest], tv: [0, 0], leanSlow: 0, speedWas: 0, airWas: false, keyWas: 0, fresh: true }
}

/** A damped spring toward `rest` on the unit sphere, kept by `keep`, at `hz`: the direction and its speed after `h`. */
function swingTo(d: V3, v: V3, rest: V3, hz: number, zeta: number, h: number, keep: (x: V3) => V3): [V3, V3] {
  const w = 2 * Math.PI * hz
  const acc = add(scale(add(rest, scale(d, -1)), w * w), scale(v, -2 * zeta * w))
  let nv = add(v, scale(acc, h))
  const nd = keep(add(d, scale(nv, h)))
  nv = add(nv, scale(nd, -dot(nv, nd)))
  return [nd, nv]
}

export interface TagFeel { lean: number; speed: number; air: boolean; key: number }

/** One step: the pull (gravity, the lean's lag, ACCEL's trail) as a spring toward its rest, kicks on landing and key. */
export function tagStep(s: TagState, dt: number, f: TagFeel, tip: Tip): TagState {
  if (s.fresh || !(dt > 0)) return { ...s, leanSlow: f.lean, speedWas: f.speed, airWas: f.air, keyWas: f.key, fresh: false }
  const h = Math.min(dt, 0.05)
  const leanSlow = s.leanSlow + (f.lean - s.leanSlow) * (1 - Math.exp(-h / 0.35))
  const accel = Math.max(-TAG.accelMost, Math.min(TAG.accelMost, ((f.speed - s.speedWas) / h) * TAG.accel))
  // In bike space: down, pushed across by the lean changing and back (+Z) under ACCEL.
  const leanPush = Math.max(-0.9, Math.min(0.9, -TAG.lean * (f.lean - leanSlow)))
  const pull = toPlate([leanPush, -1, accel], tip)
  let v = s.v, rv = s.rv
  const tv: [number, number] = [s.tv[0], s.tv[1]]
  const T = TAG.twist
  // Landing: both flick up off the face, the ring harder (it is lighter); the key's turn swings and twists them.
  const landed = s.airWas && !f.air
  if (landed) { const up = toPlate([0, 1, 0], tip); v = add(v, scale(up, TAG.land)); rv = add(rv, scale(up, TAG.land * 1.7)); tv[0] += T.land; tv[1] -= T.land * 0.6 }
  const keyRate = (f.key - s.keyWas) / h
  if (keyRate) { v = add(v, [keyRate * TAG.key, 0, 0]); rv = add(rv, [keyRate * TAG.key * 1.6, 0, 0]); tv[0] += keyRate * T.key * h * 10; tv[1] -= keyRate * T.key * h * 4 }
  // The tag swings to its rest; the ring to its own, which the tag hanging from it pulls along.
  const [d, nv] = swingTo(s.d, v, restDir(pull), TAG.hz, TAG.zeta, h, keepOut)
  if (d[2] <= minOut() + 1e-6 && nv[2] < 0) nv[2] = 0
  const [r, nrv] = swingTo(s.r, rv, ringRest(pull, d), TAG.ring.hz, TAG.ring.zeta, h, keepRing)
  // Twists: each its own spring, the lean's rate setting them going the opposite ways.
  const leanRate = (f.lean - leanSlow) * T.lean
  const tw: [number, number] = [s.tw[0], s.tw[1]]
  const rests = [T.ringRest, T.tagRest], hzs = [T.ringHz, T.tagHz], drive = [leanRate, -leanRate * 0.5]
  for (let k = 0; k < 2; k++) {
    const w = 2 * Math.PI * hzs[k]
    tv[k] += ((rests[k] + drive[k] - tw[k]) * w * w - 2 * T.zeta * w * tv[k]) * h
    tw[k] = Math.max(-T.most, Math.min(T.most, tw[k] + tv[k] * h))
  }
  return { d, v: nv, r, rv: nrv, tw, tv, leanSlow, speedWas: f.speed, airWas: f.air, keyWas: f.key, fresh: false }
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

const basis = new Matrix4(), bx = new Vector3(), by = new Vector3(), bz = new Vector3(), qd = new Quaternion(), qr = new Quaternion()
const qInv = new Quaternion(), qTw = new Quaternion(), dl = new Vector3(), tan = new Vector3(), ax = new Vector3()
/** How far the tag's face may lean off the ring's wire through its grommet (radians): the hole holds the wire. */
const GROMMET_TILT = 0.95
/**
 * The ring and the tag posed, two links (owner, 2026-12-31: "disconnect the keyring from the 'remove' tag so they jingle
 * jangle together at odd angles"): the ring (`swing`, pivoting on the key's bow) hangs down `s.r` twisted `s.tw[0]`; the
 * tag's link (`swing.userData.tag`, visor.ts) sits where its grommet has slid round the ring's wire (toward the way the
 * tag hangs, `swing.userData.ring`: the wire's centre and radius), hangs down `s.d` twisted `s.tw[1]`, its face kept
 * across the wire so the wire always runs through the hole. Given a bare direction, the whole pivot hangs down it.
 */
export function hangTag(swing: Object3D, st: TagState | V3): void {
  const s = Array.isArray(st) ? null : (st as TagState)
  const d = s ? s.d : (st as V3)
  const tag = swing.userData.tag as Object3D | undefined, ring = swing.userData.ring as { c: number; r: number } | undefined
  const a = tagAxes(d)
  if (!s || !tag || !ring) {
    qd.setFromRotationMatrix(basis.makeBasis(bx.set(...a.x), by.set(...a.y), bz.set(...a.z)))
    swing.quaternion.copy(qd)
    return
  }
  // The ring: its length down s.r, its plane holding the dash's out (+Z) as near as it can, twisted about its length.
  const ra = tagAxes(s.r)
  qr.setFromRotationMatrix(basis.makeBasis(bx.set(...ra.x), by.set(...ra.y), bz.set(...ra.z)))
  qr.multiply(qTw.setFromAxisAngle(ax.set(0, 1, 0), s.tw[0]))
  swing.quaternion.copy(qr)
  // Where the grommet rests on the wire: the ring's circle (its plane the pivot's Y and Z) toward the tag's way.
  qInv.copy(qr).invert()
  dl.set(...d).applyQuaternion(qInv)
  let ny = dl.y, nz = dl.z
  const n = Math.hypot(ny, nz)
  if (n < 1e-6) { ny = -1; nz = 0 } else { ny /= n; nz /= n }
  tag.position.set(0, ring.c + ring.r * ny, ring.r * nz)
  // The tag: its length down d, its face out of the dash, twisted, then kept within GROMMET_TILT of the wire's way.
  by.set(...a.y)
  bz.set(...a.z).applyAxisAngle(by, s.tw[1])
  tan.set(0, -nz, ny).applyQuaternion(qr)
  tan.addScaledVector(by, -tan.dot(by))
  if (tan.lengthSq() > 1e-10) {
    tan.normalize()
    if (tan.dot(bz) < 0) tan.negate()
    const off = Math.acos(Math.max(-1, Math.min(1, bz.dot(tan))))
    if (off > GROMMET_TILT) { ax.crossVectors(tan, bz).normalize(); bz.copy(tan).applyAxisAngle(ax, GROMMET_TILT) }
  }
  bx.crossVectors(by, bz).normalize()
  bz.crossVectors(bx, by).normalize()
  qd.setFromRotationMatrix(basis.makeBasis(bx, by, bz))
  tag.quaternion.copy(qInv).multiply(qd)
}
