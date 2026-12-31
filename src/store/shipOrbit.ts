/**
 * shipOrbit.ts - parking a ship round a gravity well (owner, RULED 2026-12-31; onosendai/orbits-2026-12-31/RULES.md),
 * behind `?orbits=1` (lib/ships/orbitSwitch.ts). The rules are lib/ships/orbit.ts; this is where they meet fluid WALK
 * (store/walkFluid.ts), the wells' field (store/wellHold.ts) and the scene (scene/OrbitTube.tsx, scene/orbitRoll.ts).
 *
 * | When | What |
 * |---|---|
 * | lowest gear, near a well | the tube (orbitTube) fades in (1 s, eased) round the well whose ring you are nearest, from lib/ships/orbit.ts tubeShowAt of its centre, and fades out (1.5 s) only past tubeHideAt, a quarter further; in the plane of your path and its centre; while it shows, no well pulls a ship inside the tube or flying straight into it (orbitEasesPull), so flying down its line is never bent off it; anywhere else the wells pull as ever |
 * | showing, not held | a soft beep, slow far out, quicker as you close on the tube's edge (store/orbitSounds.ts) |
 * | inside the tube, the nose within 35 degrees of the lane | held, docked (useOrbitDocked: the well chip's mark), the beeping stops and the lock sounds: eased onto the exact circle, the nose onto the lane, the belly to the core; the pace eases in over 2 s |
 * | held | a perfect circle in fixed steps (WALK's own moves carry it: nothing here is published); no other well pulls you; no fuel burns; the 10-minute untouched stop leaves it be (parking is for leaving alone) |
 * | dragging the view while held | turns the ship, which stays turned; 5 minutes with no turn and it goes home over 10 (ruling 3) |
 * | the throttle, any step, zero, back thrust | nothing: the orbit carries the ship (owner, 2026-12-31); the engine falls silent and the orbit's bed plays (store/orbitSounds.ts) |
 * | the afterburner | out along where the nose points, turned as it was |
 * | the side or vertical thrusters | across the tube; out once past its edge, nose and speed as they were; the well pulls it back and it is held again a second later |
 * | a wall | out where it holds you, as any flight is held |
 * | the well gone | out, flying on as you were |
 *
 * Switched off, out of the seat, or with the WORK PAD set down, nothing here does anything and WALK flies as it did.
 * Nothing allocated in a frame once held.
 */

import { Quaternion } from 'three'
import { create } from 'zustand'
import type { Vec } from '../lib/fluidWalk'
import { shipDrive } from '../lib/ships/drive'
import type { ShipKind } from '../lib/ships/shipDef'
import { orbitsOn, setOrbitsSwitchForTest } from '../lib/ships/orbitSwitch'
import {
  ORBIT_CATCH, ORBIT_RECATCH_S, ORBIT_FADE_IN_S, ORBIT_FADE_OUT_S, ORBIT_PLANE_TAU_S, ORBIT_SLIP, advanceHold, angleIn, attitudeCaught, attitudeOff, attitudeRight, attitudeFrom, attitudeStep, attitudeTurn, attitudeWorld,
  buildTop, catches, distanceToRing, easeNormal, holdLane, holdOut, holdPoint, holdSpeed, newAttitude, newHold, orbitPace, planeNormal, pushAcross,
  ringFrame, ringInRoom, ringRadius, startHold, triangleCount, tubeHalfWidth, tubeHideAt, tubeShowAt,
} from '../lib/ships/orbit'
import type { Position } from '../lib/space'
import { upOf } from '../lib/walkDown'
import { walkFacing } from '../lib/walkEye'
import { shipAtt, shipAttSet } from './shipAttitude'
import { walkDown } from './useWalk'
import { wellField } from './wellHold'
import { hearBed, hearLock, hearNear, quietOrbit } from './orbitSounds'

/** The tube as the scene draws it (scene/OrbitTube.tsx): written once a frame, read once a frame. */
export const orbitTube = {
  /** How much of it shows, 0 to 1 (its fade in over ORBIT_FADE_IN_S, out over ORBIT_FADE_OUT_S). */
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
  /** How far outside the tube's edge the ship is, gibsons (0 at it or inside), and the well's core radius: the beep's pace. */
  edge: 0,
  cores: 0,
}

/** Docked in an orbit, for the HUD (hud/AuroraChip.tsx: the well chip's triangle becomes the orbit mark). Written only as it changes. */
export const useOrbitDocked = create<{ docked: boolean }>(() => ({ docked: false }))
function dockedNow(on: boolean): void { if (useOrbitDocked.getState().docked !== on) useOrbitDocked.setState({ docked: on }) }

/** The ship's turn while held, for the camera (scene/orbitRoll.ts): its nose and up, cyberspace axes. */
export const orbitShip = { held: false, nose: Float64Array.of(0, 0, -1), up: Float64Array.of(0, 1, 0) }

/** A tube showing is kept over another well's unless that one's ring is this much nearer, gibsons. */
const STICK = 8
/** Heading away from the well, outside its ring: the tube hides past 135 degrees off it and shows again inside 110. */
const AWAY_HIDE = Math.cos((135 * Math.PI) / 180)
const AWAY_SHOW = Math.cos((110 * Math.PI) / 180)
const coreAt = new Float64Array(4)
const other = new Float64Array(4)
const hold = newHold()
const att = newAttitude()
let kind: ShipKind | null = null
let held = false
/** After a wall or the thrusters let you go: not held again until you have been out of the tube. */
let needOut = false
/** Seconds left before a ship the thrusters pushed out of the tube may be held again (ORBIT_RECATCH_S). */
let cool = 0
/** The tube shows this frame (not yet held): the wells' pull on the ship is set aside. */
let easing = false
/** The tube showed last frame (not held): its own hide distance and turn-away angle hold it (hysteresis). */
let showing = false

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
 * Whether the wells leave the ship alone this frame because the tube shows (the lowest gear, facing the well, the ring
 * offered): the tube is where to park, so following its line must never be bent across it by the pull.
 */
export const orbitEasesPull = (): boolean => easing

/** The ship sat in, or none. */
export function orbitSeat(k: ShipKind | null): void { kind = k; endOrbit() }

/** Everything let go: no tube, not held. */
export function endOrbit(): void {
  held = false
  needOut = false
  cool = 0
  easing = false
  showing = false
  dockedNow(false)
  quietOrbit()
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
  // The ship's attitude at once, so the picture this frame has the turn.
  shipFrame()
  return true
}

/** RIGHT SHIP while held: home now, over `s` seconds (lib/ships/orbit.ts attitudeRight). False when not held. */
export function orbitRight(s: number): boolean {
  if (!held) return false
  attitudeRight(att, s)
  return true
}

/** How far the ship held is turned from home (belly to the core, nose along the lane), radians; 0 easing home or not held. */
export const orbitTilt = (): number => (held && !att.ease ? attitudeOff(att) : 0)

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
  // Cyberspace is LEFT-handed (lib/space.ts flipHandedness): the screen's right is up x nose. (nose x up, the
  // right-handed habit, is the screen's LEFT: drags and the side thrusters came out mirrored while held.)
  crossInto(up, nose, right)
  orbitShip.nose.set(nose)
  orbitShip.up.set(up)
  // The ship's one attitude (store/shipAttitude.ts) is the orbit's while held, and stays as it is when it lets go: no
  // world up anywhere in an orbit. The walk goes by where the ship points (lib/walkEye.ts walkFacing), so the throttle
  // sends it along its nose the moment it leaves.
  if (shipAtt.on) shipAttSet(nose, up)
  else {
    walkFacing.forward = { x: nose[0], y: nose[1], z: nose[2] }
    walkFacing.right = { x: right[0], y: right[1], z: right[2] }
    walkFacing.valid = true
  }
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

/**
 * Flying straight on along `v` (its path; from rest, its nose), the ship comes into the tube: its line's nearest pass to the well's centre, ahead, is within the
 * ring and the tube's half width, and in the ring's plane within that width.
 */
function intoTube(rel: Float64Array, v: Float64Array, n: Float64Array, R: number, w: number): boolean {
  const s = Math.hypot(v[0], v[1], v[2])
  if (!(s > 1e-9)) return false
  const t = -(rel[0] * v[0] + rel[1] * v[1] + rel[2] * v[2]) / s
  if (!(t > 0)) return false
  const x = rel[0] + (v[0] / s) * t, y = rel[1] + (v[1] / s) * t, z = rel[2] + (v[2] / s) * t
  return Math.hypot(x, y, z) <= R + w && Math.abs(x * n[0] + y * n[1] + z * n[2]) <= w
}

/**
 * Let go. `stop`: stopped dead where it is (`vel` zeroed); else flying on as it goes. `wall`: not held again until out of
 * the tube. `pushed` (the thrusters took it out across the tube): not held again for ORBIT_RECATCH_S, then at once.
 */
function release(vel: Vec, stop: boolean, wall: boolean, pushed = false): void {
  if (pushed) cool = ORBIT_RECATCH_S
  held = false
  orbitTube.held = false
  orbitTube.heldFor = 0
  orbitShip.held = false
  dockedNow(false)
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
  const low = kind.steps[1] ?? 1
  easing = false
  if (cool > 0) cool = Math.max(0, cool - dt)
  if (held) {
    const slot = wellField.slotOf(orbitTube.key)
    if (slot < 0 || !wellField.coreFrom(slot, anchor, pl, coreAt)) { release(vel, false, false); return false }
    // The orbit carries the ship whatever the throttle says (owner, 2026-12-31: "we need to stay in throttle stage 1 to
    // stay in orbit it seems"): any step, zero, back thrust, the untouched stop's zero, all leave it held. The afterburner
    // takes it out, up and away along its nose; the side and vertical thrusters push it out across the tube (below).
    if (shipDrive.gear === -1 && shipDrive.cruise > 0) {
      shipFrame()
      release(vel, false, false)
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
    orbitTube.fade = Math.min(1, orbitTube.fade + dt / ORBIT_FADE_IN_S)
    hearBed(true)
    return true
  }
  // The nearest ring among the wells near you: every well in the field (in your room, or a wild one near), not only those
  // whose pull reaches you, so a small well's tube is seen from well outside its pull. The one showing is kept until it
  // is a little further than it shows (tubeHideAt), and kept over another unless that one's ring is clearly nearer.
  let best = -1, bestGap = Infinity, bestR = 0, bestD = 0
  for (let i = 0; i < wellField.n; i++) {
    // A well taken away offers no tube while its pull ramps out.
    if (wellField.going(i) || !wellField.coreFrom(i, anchor, pl, coreAt)) continue
    const r = coreAt[3]
    if (!(r > 0)) continue
    const d = Math.hypot(p[0] - coreAt[0], p[1] - coreAt[1], p[2] - coreAt[2])
    const mine = orbitTube.key !== '' && wellField.keyOf(i) === orbitTube.key && showing
    if (d > (mine ? tubeHideAt(r) : tubeShowAt(r))) continue
    const gap = Math.abs(d - ringRadius(r)) - (mine ? STICK : 0)
    if (gap < bestGap) { best = i; bestGap = gap; bestR = r; bestD = d }
  }
  const lowest = shipDrive.gear === 1 && shipDrive.cruise > 0
  let show = false
  // Another well's tube: the one showing fades out where it is first, then the new one fades in (never one tube jumping
  // to another well).
  if (best >= 0 && orbitTube.fade > 0 && orbitTube.key !== '' && wellField.keyOf(best) !== orbitTube.key) best = -1
  if (best >= 0 && wellField.coreFrom(best, anchor, pl, coreAt)) {
    const slot = best
    const key = wellField.keyOf(slot)
    const R = ringRadius(bestR), w = tubeHalfWidth(R)
    set(rel, p[0] - coreAt[0], p[1] - coreAt[1], p[2] - coreAt[2])
    const s = Math.hypot(v[0], v[1], v[2])
    const f = walkFacing.valid ? walkFacing.forward : null
    // The plane: of your path; from rest, of your nose.
    if (s > 0.5 || !f) way.set(v)
    else set(way, f.x, f.y, f.z)
    const fresh = key !== orbitTube.key
    if (fresh) showing = false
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
    const d = bestD
    const toRing = distanceToRing(rel, orbitTube.n, R)
    orbitTube.edge = Math.max(0, toRing - w)
    orbitTube.cores = bestR
    // Let go by a wall or the thrusters: held again only once clear of the tube by half its width again.
    if (toRing > w * 1.5 + 1) needOut = false
    // Turned away from the well (outside its ring): it fades past 135 degrees off it, and shows again inside 110.
    const toward = s <= 0.5 ? 1 : -(v[0] * rel[0] + v[1] * rel[1] + v[2] * rel[2]) / (s * Math.max(d, 1e-9))
    const facing = d <= R + w || toward >= (showing ? AWAY_HIDE : AWAY_SHOW)
    show = lowest && facing && offered(slot, anchor, pl, coreAt, orbitTube.n, R, w)
    if (show && !needOut && cool <= 0) {
      if (f) set(nose, f.x, f.y, f.z)
      else if (s > 1e-6) set(nose, v[0] / s, v[1] / s, v[2] / s)
      else set(nose, orbitTube.e2[0], orbitTube.e2[1], orbitTube.e2[2])
      if (catches(rel, orbitTube.n, orbitTube.e1, orbitTube.e2, R, w, nose)) {
        startHold(hold, rel, orbitTube.n, orbitTube.e1, R, orbitPace(R, low), s)
        // As it is caught: its nose and its level up, in the lane's frame, eased home (belly to the core) from there.
        holdLane(hold, lane)
        holdOut(hold, out)
        // The ship's own up as it flies (store/shipAttitude.ts), upside down or not; without one, the walk's facing's.
        if (shipAtt.on) { nose.set(shipAtt.nose); up.set(shipAtt.up) }
        else {
          const u = upOf(walkDown())
          set(up, 0, 0, 0)
          up[u.axis === 'x' ? 0 : u.axis === 'y' ? 1 : 2] = u.dir
          if (walkFacing.valid) { const r = walkFacing.right; crossInto(nose, [r.x, r.y, r.z], want); if (Math.hypot(want[0], want[1], want[2]) > 1e-3) up.set(want) }
        }
        crossInto(nose, up, right)
        if (Math.hypot(right[0], right[1], right[2]) < 1e-3) up.set(out)
        attitudeFrom(nose, up, lane, out, q0)
        attitudeCaught(att, q0)
        held = true
        orbitTube.held = true
        orbitTube.heldFor = 0
        orbitShip.held = true
        shipFrame()
        dockedNow(true)
        hearLock()
      }
    }
    // The pull set aside only inside the tube, or flying straight into it (aimed down its line, as from where it first
    // shows: pulled there, the ship was bent round into a loose circle and never reached it). Anywhere else the wells pull
    // as ever: a ship pushed out across the tube on its side thrusters, flying on beside it, is pulled back in and caught
    // again, never left hanging (owner, 2026-12-31: "I end up not being in orbit, but also not being pulled").
    easing = show && !held && (toRing <= w || intoTube(rel, way, orbitTube.n, R, w))
  }
  showing = show && !held
  orbitTube.fade = show || held ? Math.min(1, orbitTube.fade + dt / ORBIT_FADE_IN_S) : Math.max(0, orbitTube.fade - dt / ORBIT_FADE_OUT_S)
  if (!held) hearNear(showing && orbitTube.fade > 0.3 && !needOut, orbitTube.edge, orbitTube.cores, dt)
  hearBed(held)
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
    release(vel, false, false, true)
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
