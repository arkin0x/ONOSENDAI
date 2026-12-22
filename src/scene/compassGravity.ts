/**
 * compassGravity.ts - what the 3D compass shows of gravity (owner, 2026-12-18: "an animated indicator in the 3D compass
 * that shows what direction gravity is flowing for you would be very helpful... something subtly animated, and maybe
 * show the gravity well represented by a silver ball in the 3D compass too if it's near enough to affect you").
 *
 * | Part | Shown while | Which way |
 * |---|---|---|
 * | the flow: a few faint dashes drifting through the compass | WALK at your head with GRAVITY on | the way gravity pulls you: away from the walker's up while a well has turned it (store/wellHold.ts wellView), else the walk's own down (store/useWalk.ts walkDown) |
 * | a silver ball for each well whose field reaches you (owner, 2026-12-18: "make sure the 3d compass supports multiple wells") | that, and the wells hold you (store/wellHold.ts wellHold.active); the nearest BALLS_MAX | where the well is: toward its centre from you (lib/gravityWell/wellField.ts reachingWells), and in TERRAIN's chunk cube at its own place in the chunk, as the red dot is yours |
 *
 * Each ball's strength (ballWeight, 0 to 1: brightness and a little size) follows the well's pull on you, the strongest
 * brightest; standing on a core, that well's ball is the brightest of all (BALL_LOCKED) and the others dimmer, still shown
 * while their fields reach you (owner's ruling of the core lock, 2026-12-18: they do not pull you then, but they are
 * there to jump to).
 *
 * All in cyberspace's axes; scene/Compass3D.tsx turns them into its own frame as it turns the arrows and places the
 * red dot (compassLocal, dotAt). Read once a compass frame into one object, written in place: nothing allocated.
 */

import type { AxisDirection } from '../lib/space'
import { vec3, WellsSeen, type V3 } from '../lib/gravityWell/wellField'
import { useCyberspace } from '../store/useCyberspace'
import { useWalk, walkDown } from '../store/useWalk'
import { wellField, wellHold, wellView, wellWalker } from '../store/wellHold'

/** What the compass reads to decide. */
export interface CompassGravityIn {
  /** WALK on, at your own head (not looking back, not spectating, not in transit). */
  walking: boolean
  /** GRAVITY on. */
  gravity: boolean
  /** The walker's up is turned off the world's by a well (wellView.turned), and is `up`. */
  turned: boolean
  up: ArrayLike<number>
  /** The walk's own down. */
  down: Readonly<AxisDirection>
  /** The wells hold the walker, and `wells` are those whose fields reach it, nearest first; `locked` the slot of the core it stands on (-1: none). */
  held: boolean
  wells: WellsSeen | null
  locked: number
}

/** At most this many balls: the nearest wells. */
export const BALLS_MAX = 8
/** The locked well's ball's strength, and the others' range then (they do not pull you while you stand on a core). */
export const BALL_LOCKED = 1
const OTHERS_LOCKED = [0.4, 0.75] as const
/** Not standing on a core: from the weakest pull's strength up to the strongest's. */
const FREE = [0.55, 1] as const

/**
 * What the compass shows: the flow's way (a unit vector) and whether it shows; `balls` balls, ball i's unit way from
 * you (ballDir[3i..]), its well's centre from the anchor gibson in gibsons (ballAt[3i..]), its strength (ballWeight[i])
 * and whether you stand on its core (ballLocked[i]). `point` is where you are in your gibson while the wells hold you,
 * gibsons from its middle (0 otherwise): the red dot and the balls are placed from it, so going round a core they
 * turn smoothly, never a whole gibson at a time. Cyberspace axes.
 */
export interface CompassGravity {
  flow: boolean
  dir: V3
  point: V3
  balls: number
  ballDir: Float64Array
  ballAt: Float64Array
  ballWeight: Float64Array
  ballLocked: Uint8Array
}

export function noCompassGravity(): CompassGravity {
  return {
    flow: false, dir: vec3(0, -1, 0), point: vec3(), balls: 0,
    ballDir: new Float64Array(BALLS_MAX * 3), ballAt: new Float64Array(BALLS_MAX * 3), ballWeight: new Float64Array(BALLS_MAX), ballLocked: new Uint8Array(BALLS_MAX),
  }
}

const AX = { x: 0, y: 1, z: 2 } as const

/** The rule (the table above), written into `out`. */
export function compassGravityFrom(i: CompassGravityIn, out: CompassGravity): CompassGravity {
  out.flow = i.walking && i.gravity
  out.balls = 0
  if (!out.flow) return out
  const d = out.dir
  if (i.turned) {
    d[0] = -i.up[0]; d[1] = -i.up[1]; d[2] = -i.up[2]
  } else {
    d[0] = 0; d[1] = 0; d[2] = 0
    d[AX[i.down.axis]] = i.down.dir
  }
  const w = i.wells
  if (!i.held || !w || w.n === 0) return out
  const n = Math.min(w.n, BALLS_MAX)
  let most = 0
  let locked = false
  for (let k = 0; k < n; k++) { if (w.pull[k] > most) most = w.pull[k]; if (w.slot[k] === i.locked) locked = true }
  const range = locked ? OTHERS_LOCKED : FREE
  const lo = range[0]
  const hi = range[1]
  for (let k = 0; k < n; k++) {
    for (let c = 0; c < 3; c++) { out.ballDir[3 * k + c] = w.dir[3 * k + c]; out.ballAt[3 * k + c] = w.at[3 * k + c] }
    const share = most > 0 ? w.pull[k] / most : 1
    const mine = locked && w.slot[k] === i.locked
    out.ballLocked[k] = mine ? 1 : 0
    out.ballWeight[k] = mine ? BALL_LOCKED : lo + (hi - lo) * share
  }
  out.balls = n
  return out
}

/**
 * How far out of the chunk cube, in gibsons, you may go before it becomes the next chunk's, while the wells hold you
 * (Compass3D.tsx seeHere): a walk round a core that straddles two chunks crosses their border twice a turn, and the
 * dot and the ball each jumped to the far side of the cube each time. As far as the radius of an 8-core well's core, so the cube settles
 * on one chunk for every well up to that; round a larger core you are walking through chunks.
 */
export const CHUNK_KEEP = 8
/** The keep now: CHUNK_KEEP while the wells hold you, else none (your own chunk, always). */
export const chunkKeep = (): number => (wellHold.active ? CHUNK_KEEP : 0)

const seen = new WellsSeen(BALLS_MAX)
const input: CompassGravityIn = { walking: false, gravity: false, turned: false, up: wellView.up, down: { axis: 'y', dir: -1 }, held: false, wells: seen, locked: -1 }

/** The stores' state now, through compassGravityFrom, into `out`. */
export function readCompassGravity(out: CompassGravity): CompassGravity {
  const cs = useCyberspace.getState()
  input.walking = cs.walking && cs.atHead()
  input.gravity = useWalk.getState().gravity
  input.turned = wellView.turned
  input.up = wellView.up
  input.down = walkDown()
  const held = wellHold.active
  input.held = held
  for (let c = 0; c < 3; c++) out.point[c] = held ? wellWalker.p[c] : 0
  if (held) {
    // The walker's point is measured from the gibson it is in now. The field's centres are measured from the one its last
    // step began in, a gibson off just after a crossing: half way round a small core. Both from the same one here.
    wellField.setAnchor(cs.cursor)
    wellField.reachingWells(wellWalker.p, cs.plane, seen)
  } else seen.n = 0
  input.locked = wellWalker.onCore ? wellWalker.core : -1
  return compassGravityFrom(input, out)
}

/**
 * The flow's frame rate (review of #1345: a subtle drift, half the cost of 30): the compass draws for the flow at most
 * this many frames a second.
 */
export const FLOW_FPS = 15

/**
 * Whether the flow moves on this frame: never while the page is hidden or the compass is off screen (nothing drawn
 * for it then), else once 1 / FLOW_FPS seconds have passed since it last moved.
 */
export function flowFrameDue(now: number, lastAt: number, pageHidden: boolean, onScreen: boolean): boolean {
  return !pageHidden && onScreen && now - lastAt >= 1000 / FLOW_FPS
}
