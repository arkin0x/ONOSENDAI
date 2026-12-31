/**
 * shipOrbit.ts - parking a ship round a gravity well (owner, RULED 2026-12-31; onosendai/orbits-2026-12-31/RULES.md),
 * behind `?orbits=1` (lib/ships/orbitSwitch.ts). The rules are lib/ships/orbit.ts; this is where they meet fluid WALK
 * (store/walkFluid.ts), the wells' field (store/wellHold.ts) and the scene (scene/OrbitTube.tsx, scene/orbitRoll.ts).
 *
 * | When | What |
 * |---|---|
 * | lowest gear, moving, near a well | the tube (orbitTube) fades in round the well whose ring you are nearest, in the plane of your path and its centre; while it shows no well pulls the ship (orbitEasesPull), so flying down its line is never bent across it |
 * | inside the tube, the nose within 35 degrees of the lane | held: eased onto the exact circle, the nose onto the lane, the belly to the core; the pace eases in over 2 s |
 * | held | a perfect circle in fixed steps (WALK's own moves carry it: nothing here is published); no other well pulls you; no fuel burns; the 10-minute untouched stop leaves it be (parking is for leaving alone) |
 * | dragging the view while held | turns the ship, which stays turned; 5 minutes with no turn and it goes home over 10 (ruling 3) |
 * | a gear up, the afterburner | out along where the nose points, at that gear's speed; the scene rolls it level over a second |
 * | the side or vertical thrusters | across the tube; out once past its edge, nose and speed as they were |
 * | the throttle to zero, back thrust | out, stopped dead where you are |
 * | a wall | out where it holds you, as any flight is held |
 * | the well gone | out, flying on as you were |
 *
 * Switched off, out of the seat, or with the WORK PAD set down, nothing here does anything and WALK flies as it did.
 * Nothing allocated in a frame once held.
 */

import { Quaternion } from 'three'
import { WellsSeen } from '../lib/gravityWell/wellField'
import type { Vec } from '../lib/fluidWalk'
import { shipDrive } from '../lib/ships/drive'
import type { ShipKind } from '../lib/ships/shipDef'
import { orbitsOn, setOrbitsSwitchForTest } from '../lib/ships/orbitSwitch'
import {
  ORBIT_CATCH, ORBIT_FADE_S, ORBIT_PLANE_TAU_S, ORBIT_SLIP, advanceHold, angleIn, attitudeCaught, attitudeFrom, attitudeStep, attitudeTurn, attitudeWorld,
  buildTop, catches, distanceToRing, easeNormal, holdLane, holdOut, holdPoint, holdSpeed, newAttitude, newHold, orbitPace, planeNormal, pushAcross,
  ringFrame, ringInRoom, ringRadius, startHold, triangleCount, tubeHalfWidth, tubeReach,
} from '../lib/ships/orbit'
import type { Position } from '../lib/space'
import { upOf } from '../lib/walkDown'
import { walkFacing } from '../lib/walkEye'
import { faceWalkToward } from '../lib/walkLook'
import { walkDown } from './useWalk'
import { wellField } from './wellHold'

/** The tube as the scene draws it (scene/OrbitTube.tsx): written once a frame, read once a frame. */
export const orbitTube = {
  /** How much of it shows, 0 to 1 (its fade over ORBIT_FADE_S). */
  fade: 0,
  /** The well it is round (its field key), '' for none. */
  key: '',
  /** The gibson its centre is measured from, and the centre from that gibson's middle, gibsons. */
  anchor: null as Position | null,
  c: new Float64Array(3),
  /** Its plane's normal and the ring's frame in it (e2 = n x e1: the way round). */
  n: Float64Array.of(0, 1, 0),
  e1: Float64Array.of(1, 0, 0),
  e2: Float64Array.of(0, 0, -1),
  R: 0,
  w: 0,
  count: 0,
  /** The ship's angle round it (e1 toward e2), and its speed, gibsons a second. */
  ship: 0,
  speed: 0,
  /** Held now, and for how long (the lock's flash). */
  held: false,
  heldFor: 0,
}

/** The ship's turn while held, for the camera (scene/orbitRoll.ts): its nose and up, cyberspace axes. */
export const orbitShip = { held: false, nose: Float64Array.of(0, 0, -1), up: Float64Array.of(0, 1, 0) }

const MOST = 64
const seen = new WellsSeen(MOST)
const coreAt = new Float64Array(4)
const other = new Float64Array(4)
const hold = newHold()
const att = newAttitude()
let kind: ShipKind | null = null
let held = false
/** After a wall or the thrusters let you go: not held again until you have been out of the tube. */
let needOut = false
/** The tube shows this frame (not yet held): the wells' pull on the ship is set aside. */
let easing = false

const p = new Float64Array(3)
const v = new Float64Array(3)
const q = new Float64Array(3)
const rel = new Float64Array(3)
const want = new Float64Array(3)
const lane = new Float64Array(3)
const out = new Float64Array(3)
const nose = new Float64Array(3)
const up = new Float64Array(3)
const right = new Float64Array(3)
const push = new Float64Array(3)
const way = new Float64Array(3)
const was = new Float64Array(3)
const q0 = new Quaternion()

export function setOrbitsForTest(on: boolean): void { setOrbitsSwitchForTest(on); endOrbit() }

/** Held in an orbit now. */
export const orbitHeld = (): boolean => held

/**
 * Whether the wells leave the ship alone this frame because the tube shows (the lowest gear, inside its reach, the ring
 * offered): the tube is where to park, so following its line must never be bent across it by the pull.
 */
export const orbitEasesPull = (): boolean => easing

/** The ship sat in, or none. */
export function orbitSeat(k: ShipKind | null): void { kind = k; endOrbit() }

/** Everything let go: no tube, not held. */
export function endOrbit(): void {
  held = false
  needOut = false
  easing = false
  orbitTube.fade = 0
  orbitTube.key = ''
  orbitTube.held = false
  orbitTube.heldFor = 0
  orbitShip.held = false
}

/** The walk stopped being fluid: let go. */
export function orbitOff(): void { if (held || orbitTube.fade > 0) endOrbit() }

/** The player turns the ship while held (ruling 3), radians right and down. False when not held: the look is the walk's. */
export function orbitLookBy(yaw: number, pitch: number): boolean {
  if (!held) return false
  attitudeTurn(att, yaw, pitch)
  return true
}

/** Whether a drag turns the ship rather than the view: held. */
export const orbitTakesLook = (): boolean => held

const set = (to: Float64Array, x: number, y: number, z: number): void => { to[0] = x; to[1] = y; to[2] = z }
const crossInto = (a: ArrayLike<number>, b: ArrayLike<number>, o: Float64Array): void => {
  set(o, a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0])
}

/** The ship's nose and up in the world, from the turn held, into nose, up and right, and the walk's facing with them. */
function shipFrame(): void {
  holdLane(hold, lane)
  holdOut(hold, out)
  attitudeWorld(att.q, lane, out, nose, up)
  crossInto(nose, up, right)
  orbitShip.nose.set(nose)
  orbitShip.up.set(up)
  // The walk and the rig go by where the ship points (lib/walkEye.ts walkFacing, lib/walkLook.ts faceWalkToward), so the
  // throttle sends it along its nose the moment it leaves.
  walkFacing.forward = { x: nose[0], y: nose[1], z: nose[2] }
  walkFacing.right = { x: right[0], y: right[1], z: right[2] }
  walkFacing.valid = true
  faceWalkToward({ x: nose[0], y: nose[1], z: nose[2] })
}

/** Dead at the centre on first sight: a plane through the line to the centre, any will do (as level as can be). */
function anyPlane(r: Float64Array, n: Float64Array): void {
  const l = Math.hypot(r[0], r[1], r[2])
  if (l > 1e-9 && Math.abs(r[1]) < 0.9 * l) set(want, 0, 1, 0)
  else set(want, 1, 0, 0)
  crossInto(r, want, n)
  const k = Math.hypot(n[0], n[1], n[2])
  if (k > 1e-9) { n[0] /= k; n[1] /= k; n[2] /= k } else set(n, 0, 1, 0)
}

/** Let go. `stop`: stopped dead where it is (`vel` zeroed); else flying on as it goes. `wall`: not held again until out of the tube. */
function release(vel: Vec, stop: boolean, wall: boolean): void {
  held = false
  orbitTube.held = false
  orbitTube.heldFor = 0
  orbitShip.held = false
  if (wall) needOut = true
  if (stop) { vel.x = 0; vel.y = 0; vel.z = 0 }
}

/** Whether the well in slot `i` (core `c`, radius `R` round it in the plane `n`) has room for its ring: in its room if placed, clear of other wells. */
function offered(i: number, anchor: Position, plane: number, c: Float64Array, n: Float64Array, R: number, w: number): boolean {
  if (!wellField.isMoving(i)) {
    // A placed well pulls only inside its room (the 4,096 cube its centre is in): the ring must stay in it.
    const room = (x: number, a: bigint): number => Number(BigInt.asUintN(12, a + BigInt(Math.round(x)))) + 0.5
    want[0] = room(c[0], anchor.x); want[1] = room(c[1], anchor.y); want[2] = room(c[2], anchor.z)
    if (!ringInRoom(want, n, R)) return false
  }
  // Every well in the field, not only those that reach you: one far from you may sit on the ring.
  for (let s = 0; s < wellField.n; s++) {
    if (s === i || !wellField.coreFrom(s, anchor, plane, other)) continue
    set(want, other[0] - c[0], other[1] - c[1], other[2] - c[2])
    if (distanceToRing(want, n, R) < buildTop(other[3]) + w) return false
  }
  return true
}

/**
 * A frame of the ship's flight from `anchor`, `frac` steps of `step` gibsons off its middle, going `vel` (steps a second),
 * in `pl`, `dt` seconds: the tube, and whether the orbit holds the ship this frame. `vel` is written when it lets go
 * stopped.
 */
export function orbitFrame(anchor: Position, frac: Vec, vel: Vec, step: number, pl: number, dt: number): boolean {
  if (!orbitsOn() || !kind || !shipDrive.seated || shipDrive.frozen) { if (held || orbitTube.fade > 0 || orbitTube.key !== '') endOrbit(); return false }
  wellField.setAnchor(anchor)
  set(p, frac.x * step, frac.y * step, frac.z * step)
  set(v, vel.x * step, vel.y * step, vel.z * step)
  const n = wellField.reachingWells(p, pl, seen)
  const low = kind.steps[1] ?? 1
  easing = false
  if (held) {
    const slot = wellField.slotOf(orbitTube.key)
    if (slot < 0 || !wellField.coreFrom(slot, anchor, pl, coreAt)) { release(vel, false, false); return false }
    // Out of the lowest gear: up and away along the nose, or stopped dead.
    if (shipDrive.gear !== 1 || !(shipDrive.cruise > 0)) {
      shipFrame()
      release(vel, !(shipDrive.cruise > 0), false)
      return false
    }
    attitudeStep(att, dt)
    shipFrame()
    orbitTube.anchor = anchor
    orbitTube.c[0] = coreAt[0]; orbitTube.c[1] = coreAt[1]; orbitTube.c[2] = coreAt[2]
    holdPoint(hold, q)
    orbitTube.ship = angleIn(q, orbitTube.e1, orbitTube.e2)
    orbitTube.speed = holdSpeed(hold)
    orbitTube.heldFor += dt
    orbitTube.fade = Math.min(1, orbitTube.fade + dt / ORBIT_FADE_S)
    return true
  }
  // The nearest ring among the wells that reach you.
  let best = -1, bestGap = Infinity, bestR = 0
  for (let i = 0; i < n; i++) {
    const r = wellField.coreFrom(seen.slot[i], anchor, pl, coreAt) ? coreAt[3] : 0
    if (!(r > 0)) continue
    const R = ringRadius(r)
    if (seen.dist[i] > tubeReach(r)) continue
    const gap = Math.abs(seen.dist[i] - R)
    if (gap < bestGap) { best = i; bestGap = gap; bestR = r }
  }
  const lowest = shipDrive.gear === 1 && shipDrive.cruise > 0
  let show = false
  if (best >= 0 && wellField.coreFrom(seen.slot[best], anchor, pl, coreAt)) {
    const slot = seen.slot[best]
    const key = wellField.keyOf(slot)
    const R = ringRadius(bestR), w = tubeHalfWidth(R)
    set(rel, p[0] - coreAt[0], p[1] - coreAt[1], p[2] - coreAt[2])
    const s = Math.hypot(v[0], v[1], v[2])
    const f = walkFacing.valid ? walkFacing.forward : null
    // The plane: of your path; from rest, of your nose.
    if (s > 0.5 || !f) way.set(v)
    else set(way, f.x, f.y, f.z)
    const fresh = key !== orbitTube.key
    if (planeNormal(rel, way, want)) {
      if (fresh) orbitTube.n.set(want)
      else easeNormal(orbitTube.n, want, dt, ORBIT_PLANE_TAU_S)
    } else if (fresh) anyPlane(rel, orbitTube.n)
    ringFrame(orbitTube.n, orbitTube.e1, orbitTube.e2)
    orbitTube.key = key
    orbitTube.anchor = anchor
    orbitTube.c[0] = coreAt[0]; orbitTube.c[1] = coreAt[1]; orbitTube.c[2] = coreAt[2]
    orbitTube.R = R
    orbitTube.w = w
    orbitTube.count = triangleCount(R)
    orbitTube.ship = angleIn(rel, orbitTube.e1, orbitTube.e2)
    orbitTube.speed = s
    const d = Math.hypot(rel[0], rel[1], rel[2])
    // Let go by a wall or the thrusters: held again only once clear of the tube by half its width again.
    if (distanceToRing(rel, orbitTube.n, R) > w * 1.5 + 1) needOut = false
    // Turned away from the well (outside its ring, heading more than 120 degrees off it): it fades.
    const facing = d <= R + w || s <= 0.5 || -(v[0] * rel[0] + v[1] * rel[1] + v[2] * rel[2]) / (s * d) >= -0.5
    show = lowest && facing && offered(slot, anchor, pl, coreAt, orbitTube.n, R, w)
    if (show && !needOut) {
      if (f) set(nose, f.x, f.y, f.z)
      else if (s > 1e-6) set(nose, v[0] / s, v[1] / s, v[2] / s)
      else set(nose, orbitTube.e2[0], orbitTube.e2[1], orbitTube.e2[2])
      if (catches(rel, orbitTube.n, orbitTube.e1, orbitTube.e2, R, w, nose)) {
        startHold(hold, rel, orbitTube.n, orbitTube.e1, R, orbitPace(R, low), s)
        // As it is caught: its nose and its level up, in the lane's frame, eased home (belly to the core) from there.
        holdLane(hold, lane)
        holdOut(hold, out)
        const u = upOf(walkDown())
        set(up, 0, 0, 0)
        up[u.axis === 'x' ? 0 : u.axis === 'y' ? 1 : 2] = u.dir
        crossInto(nose, up, right)
        if (Math.hypot(right[0], right[1], right[2]) < 1e-3) up.set(out)
        attitudeFrom(nose, up, lane, out, q0)
        attitudeCaught(att, q0)
        held = true
        orbitTube.held = true
        orbitTube.heldFor = 0
        orbitShip.held = true
        shipFrame()
      }
    }
  }
  easing = show && !held
  orbitTube.fade = show || held ? Math.min(1, orbitTube.fade + dt / ORBIT_FADE_S) : Math.max(0, orbitTube.fade - dt / ORBIT_FADE_S)
  return held
}

/**
 * Before a substep's move while held, `dt` seconds, at `frac` steps off `anchor`'s middle: `vel` (steps a second) set so
 * the move lands on the circle; the thrusters (`side` and `lift`, gibsons a second along the ship's right and up) push
 * across the tube. False once it lets go (a wall held the ship off its circle, the thrusters took it out of the tube):
 * the walk then flies the ship as ever, from where and how it goes.
 */
export function orbitSubstep(anchor: Position, frac: Vec, vel: Vec, step: number, pl: number, side: number, lift: number, dt: number): boolean {
  if (!held || !(dt > 0)) return held
  const slot = wellField.slotOf(orbitTube.key)
  wellField.setAnchor(anchor)
  if (slot < 0 || !wellField.coreFrom(slot, anchor, pl, coreAt)) { release(vel, false, false); return false }
  set(p, frac.x * step, frac.y * step, frac.z * step)
  // Where the circle had it: a wall that held it further off than ORBIT_SLIP ends the orbit there.
  holdPoint(hold, q)
  if (Math.hypot(p[0] - coreAt[0] - q[0], p[1] - coreAt[1] - q[1], p[2] - coreAt[2] - q[2]) > ORBIT_SLIP) {
    holdLane(hold, lane)
    const sp = holdSpeed(hold)
    vel.x = (lane[0] * sp) / step; vel.y = (lane[1] * sp) / step; vel.z = (lane[2] * sp) / step
    release(vel, false, true)
    return false
  }
  for (let i = 0; i < 3; i++) push[i] = right[i] * side + up[i] * lift
  if (pushAcross(hold, push, dt)) {
    holdLane(hold, lane)
    const sp = holdSpeed(hold)
    vel.x = (lane[0] * sp + push[0]) / step; vel.y = (lane[1] * sp + push[1]) / step; vel.z = (lane[2] * sp + push[2]) / step
    release(vel, false, true)
    return false
  }
  was.set(q)
  advanceHold(hold, dt)
  holdPoint(hold, q)
  let x = (coreAt[0] + q[0] - p[0]) / dt, y = (coreAt[1] + q[1] - p[1]) / dt, z = (coreAt[2] + q[2] - p[2]) / dt
  // Held back a moment (a crossing that waited): caught up a little faster than the circle itself goes (the settle onto it
  // included), never in one jump.
  const goes = Math.hypot(q[0] - was[0], q[1] - was[1], q[2] - was[2]) / dt
  const most = goes + ORBIT_CATCH + Math.hypot(push[0], push[1], push[2])
  const s = Math.hypot(x, y, z)
  if (s > most) { const k = most / s; x *= k; y *= k; z *= k }
  vel.x = x / step; vel.y = y / step; vel.z = z / step
  return true
}
