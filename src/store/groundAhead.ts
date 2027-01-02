/**
 * groundAhead.ts - a ground vehicle and the ground ahead of it (the Cyber Hornet, slice 2, item 1: "terrain loading
 * ahead at 128 g/s ... never drop the rider"). Data-driven: only a kind whose GroundRide has `ahead`
 * (lib/ships/ground/ride.ts).
 *
 * | Part | What |
 * |---|---|
 * | asked ahead | groundPath: the way it rides, its speed's `seconds` ahead, which the field asks for with the rest it holds (store/useTerrain.ts syncOnce, terrain/ahead.ts pathOffsets) |
 * | held short | groundAheadFrame, each frame: the nearest ground still on its way along that way (useTerrain groundPending: surveyed or someone's, not built yet or its walls not made), and shipDrive.ahead the speed it can brake to a stop from `margin` short of it (aheadCap). Nothing on its way, no limit |
 * | never given up | held short for as long as the ground takes to come, the field asked again meanwhile: let go after a while (as it once was, at 5 s), the bike rode on into ground not yet there, fell, and the void took its gravity and the rider out of the seat (a 1440x900 browser ride, 2026-12-30). Turned another way, it goes on at once |
 *
 * It never moves the bike itself: it only lowers the most it asks for, and the walk brakes as it always does.
 */

import { shipDrive } from '../lib/ships/drive'
import { aheadCap } from '../lib/ships/ground/ride'
import { walkFacing } from '../lib/walkEye'
import { ahead } from '../terrain/ahead'
import { walkDown } from './useWalk'
import { groundWellUp } from './groundWell'
import { fluidMotion } from './walkFluid'

type V3 = [number, number, number]
type Pending = (dir: readonly number[], down: readonly number[], reach: number) => number | null

/** The field's answer (store/useTerrain.ts groundPending), and its sync, handed over by it, so this file never loads the field. */
let pendingOf: Pending | null = null
let askField: (() => void) | null = null
export function setGroundPending(f: Pending | null, ask: (() => void) | null = null): void { pendingOf = f; askField = ask }

/** While ground is on its way, the field is asked again this often, ms: a bike held short crosses no chunk, which is what asks it otherwise. */
export const AHEAD_ASK_MS = 250
let askedAt = -Infinity

/** What the last frame found: the nearest ground on its way (gibsons ahead; null: none), since when, and the speed it allowed. */
export const groundAheadState = { clear: null as number | null, since: null as number | null, most: Infinity }

const AXIS = { x: 0, y: 1, z: 2 } as const

/** The way it rides now (cs axes, laid flat across down), down, and its speed, gibsons a second; null out of such a seat. */
function way(): { dir: V3; down: V3; speed: number } | null {
  const ride = shipDrive.seated ? shipDrive.ground : null
  if (!ride?.ahead) return null
  const g = walkDown()
  const down: V3 = [0, 0, 0]
  down[AXIS[g.axis]] = g.dir
  const m = fluidMotion()
  const v = m.velocity
  const speed = Math.hypot(v.x, v.y, v.z) * m.stepGibsons
  const raw: V3 = speed > 1 ? [v.x, v.y, v.z] : walkFacing.valid ? [walkFacing.forward.x, walkFacing.forward.y, walkFacing.forward.z] : [0, 0, 0]
  // On a gravity well (store/groundWell.ts): laid flat across the well's up where it rides, its down the well's.
  const wu = groundWellUp()
  if (wu) {
    const d = raw[0] * wu[0] + raw[1] * wu[1] + raw[2] * wu[2]
    for (let i = 0; i < 3; i++) { raw[i] -= d * wu[i]; down[i] = -wu[i] }
  } else raw[AXIS[g.axis]] = 0
  const n = Math.hypot(raw[0], raw[1], raw[2])
  if (!(n > 1e-6)) return null
  return { dir: [raw[0] / n, raw[1] / n, raw[2] / n], down, speed }
}

/** The way to ask the field for (in chunks from its origin), or null: not in such a seat, or not going anywhere. */
export function groundPath(): { at: V3; dir: V3; down: V3; reach: number } | null {
  const w = way()
  const ride = shipDrive.ground
  if (!w || !ride?.ahead) return null
  return { at: [ahead.at[0], ahead.at[1], ahead.at[2]], dir: w.dir, down: w.down, reach: Math.max(1.5, (w.speed * ride.ahead.seconds) / 32) }
}

/** How far ahead to look for ground on its way at `speed`: its stop, its margin, a chunk more, and never less than its speed's `seconds`. */
export function aheadReach(speed: number, decel: number, margin: number, seconds: number): number {
  const stop = decel > 0 ? (speed * speed) / (2 * decel) : 0
  return Math.max(48, stop + margin + 32, speed * seconds)
}

/** One frame (`now` ms): shipDrive.ahead, the most it may ask for with what is still on its way. */
export function groundAheadFrame(now: number): void {
  const ride = shipDrive.seated ? shipDrive.ground : null
  const w = ride?.ahead && pendingOf ? way() : null
  if (!ride?.ahead || !pendingOf || !w) {
    shipDrive.ahead = Infinity
    groundAheadState.clear = null; groundAheadState.since = null; groundAheadState.most = Infinity
    return
  }
  const clear = pendingOf(w.dir, w.down, aheadReach(w.speed, shipDrive.decel, ride.ahead.margin, ride.ahead.seconds))
  if (clear === null) groundAheadState.since = null
  else if (groundAheadState.since === null) groundAheadState.since = now
  if (clear !== null && askField && now - askedAt >= AHEAD_ASK_MS) { askedAt = now; askField() }
  const most = aheadCap(clear, shipDrive.decel, ride.ahead.margin)
  groundAheadState.clear = clear
  groundAheadState.most = most
  shipDrive.ahead = most
}
