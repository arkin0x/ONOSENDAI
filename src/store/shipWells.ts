/**
 * shipWells.ts - gravity wells on the ship you fly (owner, RULED 2026-12-22; 12-26: a well's pull carries a ship past
 * its top speed for a few seconds, then it eases back): the room's wells, placed and wild alike, from the field the
 * walker feels (lib/gravityWell/wellField.ts), handed to the rule (lib/ships/wells.ts) in each step of fluid WALK.
 *
 * ON everywhere since 2.67.0 (a preview's `?shipwells=0` turns it off: lib/ships/wellsSwitch.ts). Off, or with no well reaching the ship
 * and nothing lent left over from one, `shipWellsFrame` says no and WALK flies the ship exactly as it does without this
 * file. On foot nothing here is asked: a walker's wells are walkFluid's own.
 *
 * WHAT PULLS YOU IS SHOWN, and nothing else is: the streaks (scene/WellCurrent.tsx, by wellHold.ship) and the room
 * chip's warning (wellPull.ts) go on in the very frame a well acts on the ship, and go out with it: the throttle at
 * zero, backing up, out of its reach, out of the seat. Switched off, a seated ship is neither pulled nor told so.
 *
 * | Step of WALK (store/walkFluid.ts) | Here |
 * |---|---|
 * | a frame begins | `shipWellsFrame`: which wells reach the ship, what the throttle asks |
 * | each substep, before the push | `shipWellsBefore`: the pull, the slingshot, the swing; what the push aims for and how fast |
 * | after the move | `shipWellsAfter`: kept off the cores |
 * | after the walls | `shipWellsWall`: speed a wall took is taken from what was lent too |
 * | the frame's steps done | `shipWellsDone`: the swing to the view (lib/walkLook.ts walkTurnBy), the warning |
 */

import { WellsSeen } from '../lib/gravityWell/wellField'
import type { Vec } from '../lib/fluidWalk'
import { shipDrive } from '../lib/ships/drive'
import type { ShipKind } from '../lib/ships/shipDef'
import { setShipWellsSwitchForTest, shipWellsOn } from '../lib/ships/wellsSwitch'
import { HULL, UNTOUCHED_STOP_S, capPull, endRide, keepLevel, keepOff, lend, newRide, shipPull, skim, swing, turnBy } from '../lib/ships/wells'
import { orbitsOn } from '../lib/ships/orbitSwitch'
import { driftSpeed, orbitPace, ringRadius, settleAt } from '../lib/ships/orbit'
import { orbitSeat } from './shipOrbit'
import { walkInputOpen } from './walkInput'
import type { Position } from '../lib/space'
import { upOf } from '../lib/walkDown'
import { walkFacing } from '../lib/walkEye'
import { walkTurnBy } from '../lib/walkLook'
import { walkDown } from './useWalk'
import { wellField, wellHold, wellWalker } from './wellHold'
import { noPull, tellPull } from './wellPull'

export function setShipWellsForTest(v: boolean): void { setShipWellsSwitchForTest(v); endShipWells() }

/** The most wells asked at once: all a room can hold. */
const MOST = 64
const seen = new WellsSeen(MOST)
/** The wells acting on the ship this frame: their field slots, their cores' radii, and how hard each pulled (g, for the warning). */
let count = 0
const slots = new Int32Array(MOST)
const cores = new Float64Array(MOST)
const pulled = new Float64Array(MOST)
const coreAt = new Float64Array(4)

const ride = newRide()
let kind: ShipKind | null = null
let plane = 0
/** The forward speed the throttle asks for this frame, gibsons a second: 0 at zero, backing, or with WALK's input closed. */
let asked = 0
/** A well reaches the ship and the throttle asks for speed: what the warning and the streaks say. */
let acting = false
/**
 * Parked at zero throttle with parking orbits on (orbitSwitch.ts; owner, RULED 2026-12-31, ruling 6: "PULL IT"): the nearest
 * well draws the seated ship in, gently, past the orbit's layer, until it rests on its surface, following the well (lib/ships/orbit.ts settleAt).
 * Each move is WALK's, signed as any; the 10-minute untouched stop ends it; a WORK PAD set down, or a ship you stepped
 * out of, is never moved. Switched off, a parked ship never moves, as before.
 */
let drifting = false
/**
 * The forward speed the throttle gets while a sling lasts, gibsons a second. A tank that runs dry mid-sling (the crawl,
 * shipDrive.cap) waits for the ease back to end before it takes the ship down to its crawl, so the ease is never fought
 * by the empty tank's brake (coordinator, review of #1686: gravity is free, but it never looks or sounds like braking).
 * Lowering the throttle lowers it at once. With nothing lent, the throttle's own, capped as ever.
 */
let hold = 0

const nose = new Float64Array(3)
const up = new Float64Array(3)
const p = new Float64Array(3)
const v = new Float64Array(3)
const G = new Float64Array(3)
const one = new Float64Array(3)
const turn = new Float64Array(3)
/** This substep's turn, the nose and the wish as the frame's turn so far has left them. */
const dturn = new Float64Array(3)
const nz = new Float64Array(3)
const wz = new Float64Array(3)
const axis = [0, 0, 0]

/** The ship sat in, or none: nothing carried from one to another. */
export function shipWellsSeat(k: ShipKind | null): void { kind = k; endShipWells(); orbitSeat(k) }

/** Everything a well gave, let go. */
export function endShipWells(): void {
  endRide(ride)
  count = 0
  acting = false
  drifting = false
  asked = 0
  hold = 0
  turn.fill(0)
  showPull(false, 0)
}

/** The speed the wells lend now, gibsons a second (0 switched off). */
export const lentNow = (): number => ride.lent

/**
 * What the ship asks for as the cockpit and the voice read it (store/useShip.ts writeFlight), from what the throttle
 * asks, `capped`: with a sling on, what the throttle gets meanwhile plus what is lent, so falling past a well and easing
 * back never reads as braking. With nothing lent (always, switched off), `capped` as it is.
 */
export const slingAsked = (capped: number): number => (ride.lent > 0 ? Math.max(capped, asked) + ride.lent : capped)

/** The walk stopped being fluid while seated (store/walkFluid.ts): nothing lent is kept for later. Nothing at all with nothing lent. */
export function shipWellsOff(): void { if (ride.lent > 0 || wellHold.ship) endShipWells() }

/** Say that the wells pull the ship, as hard as they did in its last step, or that none does. */
function showPull(on: boolean, dt: number): void {
  if (!on) {
    if (wellHold.ship) { wellHold.ship = false; wellField.pulls.fill(0); noPull() }
    return
  }
  // Whatever core you stood on before you sat down, you are off it.
  wellWalker.onCore = false
  wellWalker.core = -1
  wellHold.ship = true
  wellField.pulls.fill(0)
  for (let i = 0; i < count; i++) wellField.pulls[slots[i]] = pulled[i]
  tellPull(dt)
}

const set = (to: Float64Array, x: number, y: number, z: number): void => { to[0] = x; to[1] = y; to[2] = z }

/**
 * A frame of the ship's flight from `anchor`, `frac` steps of `step` gibsons off its middle, in `pl`, the walk asking for
 * `speed` gibsons a second all told (its wish, under shipDrive.cap): whether wells have anything to do with it this frame.
 */
export function shipWellsFrame(anchor: Position, frac: Vec, step: number, pl: number, speed: number): boolean {
  if (!shipWellsOn() || !kind || !shipDrive.seated) { if (wellHold.ship || ride.lent > 0) endShipWells(); return false }
  plane = pl
  count = 0
  if (wellField.any()) {
    wellField.setAnchor(anchor)
    set(p, frac.x * step, frac.y * step, frac.z * step)
    const n = wellField.reachingWells(p, pl, seen)
    for (let i = 0; i < n && count < MOST; i++) {
      // One being picked up (ramping out) lets go of a ship at once: its core is gone already.
      if (!wellField.coreFrom(seen.slot[i], anchor, pl, coreAt)) continue
      slots[count] = seen.slot[i]
      cores[count] = coreAt[3]
      pulled[count] = seen.pull[i]
      count++
    }
  }
  const capped = shipDrive.cruise > 0 ? Math.min(shipDrive.cruise, shipDrive.cap) : 0
  hold = ride.lent > 0 && shipDrive.cruise > 0 ? Math.min(shipDrive.cruise, Math.max(capped, hold)) : capped
  asked = speed > 0 && shipDrive.cruise > 0 ? hold : 0
  acting = asked > 0 && count > 0
  // Ruling 6: parked (nothing asked: no throttle, no thrusters), at the controls, somebody there.
  drifting = orbitsOn() && count > 0 && !(speed > 0) && shipDrive.cruise === 0 && !shipDrive.frozen && walkInputOpen() && !shipForgotten()
  if (count === 0 && !(ride.lent > 0)) { endRide(ride); showPull(false, 0); return false }
  const f = walkFacing.forward
  const fl = Math.hypot(f.x, f.y, f.z)
  if (fl > 1e-9) set(nose, f.x / fl, f.y / fl, f.z / fl)
  else set(nose, 0, 0, -1)
  const u = upOf(walkDown())
  set(up, 0, 0, 0)
  up[u.axis === 'x' ? 0 : u.axis === 'y' ? 1 : 2] = u.dir
  turn.fill(0)
  return true
}

/**
 * How fast the push may pick up and slow in the last shipWellsBefore, steps a second per second: the ship's own, plus how
 * fast what the wells lend rose or eased back in that step, so the speed follows the sling and never lags it as braking.
 */
export const shipWellsPush = { accel: 0, decel: 0 }

/**
 * Before a substep's push, `dt` seconds, at `frac` steps off `anchor`'s middle going `vel` (steps a second), the walk
 * asking for `wish` (a unit vector, or none) at `speed` gibsons a second: into `aim` the way to push (a unit vector), and
 * returns how fast to go that way, steps a second; shipWellsPush.accel how fast it may pick up.
 */
export function shipWellsBefore(anchor: Position, frac: Vec, vel: Vec, wish: Vec, speed: number, raw: number, step: number, dt: number, aim: Vec): number {
  const k = kind as ShipKind
  set(p, frac.x * step, frac.y * step, frac.z * step)
  set(v, vel.x * step, vel.y * step, vel.z * step)
  G.fill(0)
  if (count > 0) {
    wellField.setAnchor(anchor)
    for (let i = 0; i < count; i++) {
      pulled[i] = 0
      if (!wellField.pullOf(slots[i], p, plane, one)) continue
      const g = Math.hypot(one[0], one[1], one[2])
      if (!(g > 1e-12)) continue
      pulled[i] = g
      const a = shipPull(g, cores[i]) / g
      G[0] += one[0] * a; G[1] += one[1] * a; G[2] += one[2] * a
    }
    capPull(G)
  }
  // The nose and the wish as the turn so far this frame has left them (the view takes the whole turn after the frame).
  nz.set(nose)
  turnBy(turn, nz)
  set(wz, wish.x, wish.y, wish.z)
  turnBy(turn, wz)
  const s = Math.hypot(v[0], v[1], v[2])
  const fwd = v[0] * nz[0] + v[1] * nz[1] + v[2] * nz[2]
  // Along the way it goes; from rest, the nose.
  const along = s > 1e-6 ? (G[0] * v[0] + G[1] * v[1] + G[2] * v[2]) / s : G[0] * nz[0] + G[1] * nz[1] + G[2] * nz[2]
  const low = k.steps[1] ?? 1
  const before = ride.lent
  const rise = lend(ride, acting ? along : 0, fwd / low, asked, k.burn, shipDrive.decel, dt)
  // Easing back (the throttle still asking): as fast as the ease, on top of its own brakes.
  const ease = asked > 0 && dt > 0 ? Math.max(0, (before - ride.lent) / dt) : 0
  // A tank run dry mid-sling: the throttle's speed (`raw`, before the crawl) held until the ease back is over.
  const push = speed > 0 && hold > speed ? Math.min(raw, hold) : speed
  if (acting) {
    // Near a core the swing lets go, and the nose turns along its surface: a dive at the middle goes round it.
    dturn.fill(0)
    let left = 1
    for (let i = 0; i < count; i++) if (wellField.coreFrom(slots[i], anchor, plane, coreAt)) left = Math.min(left, skim(p, nz, coreAt, coreAt[3], s, dt, dturn))
    if (left > 0) {
      one.fill(0)
      swing(G, nz, fwd, low, dt, one)
      dturn[0] += one[0] * left; dturn[1] += one[1] * left; dturn[2] += one[2] * left
    }
    // The well bends the way the ship goes with its nose: its engine never has to win the speed back from a turn.
    turn[0] += dturn[0]; turn[1] += dturn[1]; turn[2] += dturn[2]
    turnBy(dturn, nz); turnBy(dturn, wz); turnBy(dturn, v)
    vel.x = v[0] / step; vel.y = v[1] / step; vel.z = v[2] / step
  }
  if (drifting && wellField.coreFrom(slots[0], anchor, plane, coreAt)) {
    // The nearest well (reachingWells lists them nearest first) draws it in as hard as the wells pull it, toward where it
    // settles, slowing gently to rest there, never faster than that well's calm pace (lib/ships/orbit.ts).
    const rx = p[0] - coreAt[0], ry = p[1] - coreAt[1], rz = p[2] - coreAt[2]
    const d = Math.hypot(rx, ry, rz)
    const most = driftSpeed(d - settleAt(d, coreAt[3], HULL), orbitPace(ringRadius(coreAt[3]), k.steps[1] ?? 1))
    if (d > 1e-9 && most > 0) { aim.x = -rx / d; aim.y = -ry / d; aim.z = -rz / d } else { aim.x = 0; aim.y = 0; aim.z = 0 }
    shipWellsPush.accel = Math.max(0.05, Math.hypot(G[0], G[1], G[2])) / step
    shipWellsPush.decel = Math.max(shipDrive.decel, 1) / step
    return (d > 1e-9 ? most : 0) / step
  }
  const lent = ride.lent
  const x = wz[0] * push + nz[0] * lent, y = wz[1] * push + nz[1] * lent, z = wz[2] * push + nz[2] * lent
  const n = Math.hypot(x, y, z)
  aim.x = n > 1e-9 ? x / n : 0; aim.y = n > 1e-9 ? y / n : 0; aim.z = n > 1e-9 ? z / n : 0
  shipWellsPush.accel = (shipDrive.accel + rise) / step
  shipWellsPush.decel = (shipDrive.decel + ease) / step
  return n / step
}

/** After it moved, before the walls: kept off the cores. `frac` and `vel` written in place. */
export function shipWellsAfter(anchor: Position, frac: Vec, vel: Vec, step: number): void {
  // Throttle at zero, a parked ship never moves: no core pushes it, even one that moves over it (a wild well's), which
  // is then as it is with the switch off.
  // Moving at all, on the throttle, the side or vertical thrusters or adrift, it is kept off every core the same way
  // (owner, 2026-12-31: "I can strafe inside the gravity well but I can't throttle into it").
  if (count === 0) return
  const moving = Math.hypot(vel.x, vel.y, vel.z) > 1e-12
  if (!(asked > 0) && !drifting && !moving) return
  set(p, frac.x * step, frac.y * step, frac.z * step)
  set(v, vel.x * step, vel.y * step, vel.z * step)
  const x = p[0], y = p[1], z = p[2]
  const was = Math.hypot(v[0], v[1], v[2])
  let touched = false
  for (let i = 0; i < count; i++) {
    if (!wellField.coreFrom(slots[i], anchor, plane, coreAt)) continue
    // Its brakes, or harder where the skim (shipWellsBefore) has not turned it aside yet: only its last HULL is braked then.
    if (keepOff(p, v, coreAt, coreAt[3], Math.max(shipDrive.decel, (was * was) / (2 * HULL)))) touched = true
  }
  const now = Math.hypot(v[0], v[1], v[2])
  if (touched) { frac.x += (p[0] - x) / step; frac.y += (p[1] - y) / step; frac.z += (p[2] - z) / step }
  if (now < was - 1e-12) {
    vel.x = v[0] / step; vel.y = v[1] / step; vel.z = v[2] / step
    shipWellsWall(was, now)
  }
}

/** The speed the walls (or a core) left, against what it was before them: the wells' part goes with it. */
export function shipWellsWall(before: number, after: number): void {
  if (!(before > 1e-9) || after >= before - 1e-9) return
  const k = Math.max(0, after / before)
  ride.lent *= k
  ride.peak *= k
}

/** The frame's steps are done, `dt` seconds: the swing to the view, and the warning. */
export function shipWellsDone(dt: number): void {
  if (acting) {
    keepLevel(turn, nose, up)
    const th = Math.hypot(turn[0], turn[1], turn[2])
    if (th > 1e-9) { axis[0] = turn[0] / th; axis[1] = turn[1] / th; axis[2] = turn[2] / th; walkTurnBy(th, axis) }
  }
  turn.fill(0)
  showPull(acting || drifting, dt)
}

// ---------------------------------------------------------------------------
// A ship nobody has touched (owner, RULED 2026-12-22: it stops by itself after 10 minutes): a well can keep a ship
// circling with nobody at the controls, and a forgotten circle would sign moves all night.

let touchedAt = 0
/** A key, a finger, the mouse: somebody is there. */
export function shipTouched(now: number = performance.now()): void { touchedAt = now }
/** Whether a flying ship has been left alone too long (never with the switch off). */
export function shipForgotten(now: number = performance.now()): boolean { return shipWellsOn() && now - touchedAt > UNTOUCHED_STOP_S * 1000 }

if (shipWellsOn() && typeof window !== 'undefined' && typeof window.addEventListener === 'function') {
  const touched = (): void => shipTouched()
  for (const e of ['pointerdown', 'pointermove', 'keydown', 'wheel', 'touchstart', 'touchmove']) window.addEventListener(e, touched, { capture: true, passive: true })
}
