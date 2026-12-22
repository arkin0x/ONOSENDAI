/**
 * shipWells.ts - gravity wells on the ship you fly (owner, RULED 2026-12-22): the room's wells handed to the rule
 * (lib/ships/wells.ts) in each step of fluid WALK, and the ship's turn handed to the view.
 *
 * OFF unless a preview is opened with `?shipwells=1` (lib/ships/wellsSwitch.ts). Off, or with no well reaching the ship
 * and nothing left over from one, `shipWellsFrame` says no and WALK flies the ship exactly as it does without this file.
 * On foot nothing here is asked: a walker's wells are lib/gravityWell's.
 *
 * WHAT PULLS YOU IS SHOWN, and nothing else is: the streaks (scene/WellCurrent.tsx, by wellHold.ship) and the room
 * chip's warning (wellPull.ts) go on in the very frame a well acts on the ship, and go out with it: the throttle at
 * zero, backing up, out of its reach, out of the seat. Switched off, a seated ship is neither pulled nor told so.
 *
 * | Step of WALK (store/walkFluid.ts) | Here |
 * |---|---|
 * | a frame begins | `shipWellsFrame`: which wells reach the ship, and how far the pilot turned the nose since the last |
 * | each substep, before the push | `shipWellsBefore`: lent speed, half the turn, and what the push aims for |
 * | after the move | `shipWellsAfter`: kept off the cores, the other half of the turn |
 * | after the walls | `shipWellsWall`: speed a wall took is taken from the lent too |
 * | the camera's frame | `takeShipTurn`: the turn, for the look and its roll (scene/shipRoll.ts) |
 */

import { Quaternion, Vector3 } from 'three'
import { NOW, WellsSeen } from '../lib/gravityWell/wellField'
import { radiusOf } from '../lib/gravityWell/wellRules'
import type { Vec } from '../lib/fluidWalk'
import { shipDrive } from '../lib/ships/drive'
import type { ShipKind } from '../lib/ships/shipDef'
import { setShipWellsSwitchForTest, shipWellsOn } from '../lib/ships/wellsSwitch'
import { UNTOUCHED_STOP_S, endRide, land, lend, newRide, swing, turnBy, type ShipWell, type WellAsk } from '../lib/ships/wells'
import type { Position } from '../lib/space'
import { walkFacing } from '../lib/walkEye'
import { walkDown } from './useWalk'
import { wellField, wellHold, wellWalker } from './wellHold'
import { noPull, tellPull } from './wellPull'

export function setShipWellsForTest(v: boolean, asked = false): void { setShipWellsSwitchForTest(v, asked); endShipWells() }

/** The most wells asked at once: all a room can hold. */
const seen = new WellsSeen(64)
const list: ShipWell[] = []
const spare: ShipWell[] = []
const ride = newRide()
const p = new Float64Array(3)
const v = new Float64Array(3)
const turn = new Float64Array(3)
const push = new Float64Array(3)
const core = new Float64Array(4)
const ask: WellAsk & { steered: number } = { nose: new Float64Array(3), up: new Float64Array(3), asked: 0, low: 1, burn: 1, decel: 1, steered: 0 }
/** The nose as the last frame left it: what differs from it now is the pilot's own turn. */
const last = { nose: new Float64Array(3), valid: false }
let kind: ShipKind | null = null
let start: Position | null = null

/** The turn not yet taken by the view, cyberspace axes. */
const pending = new Quaternion()
let turned = false
const stepQ = new Quaternion()
const axis = new Vector3()

/** The ship sat in, or none: nothing carried from one to another. */
export function shipWellsSeat(k: ShipKind | null): void { kind = k; endShipWells() }

/** Everything a well gave or still owes, let go. */
export function endShipWells(): void {
  endRide(ride)
  last.valid = false
  turned = false
  pending.identity()
  list.length = 0
  showPull(false, 0)
}

/** Say that the wells pull the ship, as hard as their field pulls there (`seen`), or that none does. */
function showPull(pulled: boolean, dt: number): void {
  if (!pulled) {
    if (wellHold.ship) { wellHold.ship = false; wellField.pulls.fill(0); noPull() }
    return
  }
  // Whatever core you stood on before you sat down, you are off it.
  wellWalker.onCore = false
  wellWalker.core = -1
  wellHold.ship = true
  wellField.pulls.fill(0)
  // One being picked up lets go of a ship at once (shipWellsFrame).
  for (let i = 0; i < seen.n; i++) if (wellField.standing(seen.slot[i])) wellField.pulls[seen.slot[i]] = seen.pull[i]
  tellPull(dt)
}

/** The speed the wells have lent, gibsons a second. */
export const lentNow = (): number => ride.lent

const size = (a: Float64Array): number => Math.hypot(a[0], a[1], a[2])
const set = (to: Float64Array, x: number, y: number, z: number): void => { to[0] = x; to[1] = y; to[2] = z }
const fromVec = (a: Vec, k: number, to: Float64Array): void => set(to, a.x * k, a.y * k, a.z * k)

/**
 * A frame of the ship's flight from `anchor`, `frac` steps of `step` gibsons off its middle, asking for `wish` (a unit
 * vector) at `speed` gibsons a second, `dt` seconds long: whether wells have anything to do with it.
 */
export function shipWellsFrame(anchor: Position, frac: Vec, step: number, plane: number, wish: Vec, speed: number, now: number, dt: number): boolean {
  if (!shipWellsOn() || !kind || !walkFacing.valid) return false
  list.length = 0
  if (wellField.any()) {
    wellField.io[NOW] = now
    wellField.setAnchor(anchor)
    fromVec(frac, step, p)
    const n = wellField.reachingWells(p, plane, seen)
    for (let i = 0; i < n; i++) {
      // One being picked up lets go of a ship at once: its core is gone already.
      if (!wellField.coreFrom(seen.slot[i], anchor, plane, core)) continue
      const w = (spare[list.length] ??= { x: 0, y: 0, z: 0, reach: 0, core: 0, strength: 0 })
      w.x = seen.at[3 * i]; w.y = seen.at[3 * i + 1]; w.z = seen.at[3 * i + 2]
      w.core = core[3]
      w.reach = radiusOf(core[3]) // a core's radius is its cores (wellRules.ts coreRadiusOf)
      const d = seen.dist[i]
      const fall = d <= w.core ? 1 : (w.reach - d) / (w.reach - w.core)
      w.strength = fall > 1e-9 ? seen.pull[i] / fall : 0
      list.push(w)
    }
  }
  if (list.length === 0 && ride.lent < 0.05 && size(ride.round) < 0.002 && size(ride.rate) < 0.01) {
    endRide(ride)
    last.valid = false
    showPull(false, 0)
    return false
  }
  start = anchor
  const f = walkFacing.forward, r = walkFacing.right
  set(ask.nose, f.x, f.y, f.z)
  // Up is the right hand turned onto the nose: r x f.
  set(ask.up, r.y * f.z - r.z * f.y, r.z * f.x - r.x * f.z, r.x * f.y - r.y * f.x)
  // In a mirrored view that is down: the way against the walk's own down it is.
  const g = walkDown()
  const rise = -(g.axis === 'x' ? ask.up[0] : g.axis === 'y' ? ask.up[1] : ask.up[2]) * g.dir
  if (rise < 0) set(ask.up, -ask.up[0], -ask.up[1], -ask.up[2])
  const c = last.valid ? ask.nose[0] * last.nose[0] + ask.nose[1] * last.nose[1] + ask.nose[2] * last.nose[2] : 1
  ask.steered = c < 1 - 1e-9 ? Math.acos(Math.max(-1, c)) : 0
  ask.asked = shipDrive.cruise > 0 ? Math.min(shipDrive.cruise, shipDrive.cap) : 0
  ask.low = kind.steps[1]; ask.burn = kind.burn; ask.decel = kind.decel
  fromVec(wish, speed, push)
  showPull(ask.asked > 0 && list.length > 0, dt)
  return true
}

function half(dt: number): void {
  swing(ride, p, v, list, ask, dt / 2, turn)
  ask.steered = 0
  const th = Math.hypot(turn[0], turn[1], turn[2])
  if (th < 1e-12) return
  turnBy(turn, ask.nose); turnBy(turn, ask.up); turnBy(turn, v); turnBy(turn, push)
  pending.premultiply(stepQ.setFromAxisAngle(axis.set(turn[0] / th, turn[1] / th, turn[2] / th), th))
  turned = true
}

const place = (anchor: Position, frac: Vec, step: number): void => {
  const s = start ?? anchor
  set(p, Number(anchor.x - s.x) + frac.x * step, Number(anchor.y - s.y) + frac.y * step, Number(anchor.z - s.z) + frac.z * step)
}

/** Before a substep's push: `vel` turned (steps a second), and into `aim` the way to push, a unit vector. Returns how fast to go that way, steps a second. */
export function shipWellsBefore(anchor: Position, frac: Vec, vel: Vec, step: number, dt: number, aim: Vec): number {
  place(anchor, frac, step)
  fromVec(vel, step, v)
  lend(ride, p, v, list, ask, dt)
  half(dt)
  vel.x = v[0] / step; vel.y = v[1] / step; vel.z = v[2] / step
  const lent = ask.asked > 0 ? ride.lent : 0
  const x = push[0] + ask.nose[0] * lent, y = push[1] + ask.nose[1] * lent, z = push[2] + ask.nose[2] * lent
  const n = Math.hypot(x, y, z)
  aim.x = n > 1e-9 ? x / n : 0; aim.y = n > 1e-9 ? y / n : 0; aim.z = n > 1e-9 ? z / n : 0
  return n / step
}

/** After it moved, before the walls: kept off the cores, and the other half of the turn. */
export function shipWellsAfter(anchor: Position, frac: Vec, vel: Vec, step: number, dt: number): void {
  place(anchor, frac, step)
  fromVec(vel, step, v)
  const x = p[0], y = p[1], z = p[2]
  if (land(p, v, list, ask)) { frac.x += (p[0] - x) / step; frac.y += (p[1] - y) / step; frac.z += (p[2] - z) / step }
  half(dt)
  vel.x = v[0] / step; vel.y = v[1] / step; vel.z = v[2] / step
}

/** The speed the walls left, against what it was before them: the wells' part goes with it. */
export function shipWellsWall(before: number, after: number): void {
  if (!(before > 1e-9) || after >= before - 1e-9) return
  const k = after / before
  ride.lent *= k
  for (let c = 0; c < 3; c++) ride.round[c] *= k
}

/** The frame's steps are done: where the nose points now, for telling the pilot's turn from the wells'. */
export function shipWellsDone(): void {
  last.nose.set(ask.nose)
  last.valid = true
}

/** The turn the wells made since the last frame, once, into `out` (cyberspace axes). False for none. */
export function takeShipTurn(out: Quaternion): boolean {
  if (!turned) return false
  out.copy(pending).normalize()
  pending.identity()
  turned = false
  return true
}

// ---------------------------------------------------------------------------
// A ship nobody has touched (owner, RULED 2026-12-22: it stops by itself after 10 minutes).

let touchedAt = 0
/** A key, a finger, the mouse: somebody is there. */
export function shipTouched(now: number = performance.now()): void { touchedAt = now }
/** Whether a flying ship has been left alone too long. */
export function shipForgotten(now: number = performance.now()): boolean { return shipWellsOn() && now - touchedAt > UNTOUCHED_STOP_S * 1000 }

if (shipWellsOn() && typeof window !== 'undefined' && typeof window.addEventListener === 'function') {
  const touched = (): void => shipTouched()
  for (const e of ['pointerdown', 'pointermove', 'keydown', 'wheel', 'touchstart', 'touchmove']) window.addEventListener(e, touched, { capture: true, passive: true })
}
