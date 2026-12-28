/**
 * compassGravity.ts - what the 3D compass shows of gravity (owner, 2026-12-18: "an animated indicator in the 3D compass
 * that shows what direction gravity is flowing for you would be very helpful... something subtly animated, and maybe
 * show the gravity well represented by a silver ball in the 3D compass too if it's near enough to affect you").
 *
 * | Part | Shown while | Which way |
 * |---|---|---|
 * | the flow: a few faint dashes drifting through the compass | WALK at your head with GRAVITY on | the way gravity pulls you: away from the walker's up while a well has turned it (store/wellHold.ts wellView), else the walk's own down (store/useWalk.ts walkDown) |
 * | a silver ball for each well whose field reaches you (owner, 2026-12-18: "make sure the 3d compass supports multiple wells") | that, and the wells hold you (store/wellHold.ts wellHold.active); the nearest BALLS_MAX | where the well is: toward its centre from you (lib/gravityWell/wellField.ts reachingWells), and in TERRAIN's chunk cube at its own place in the chunk, as the red dot is yours; at a well the cube shows that well's chunk (wellChunk) |
 *
 * Each ball's strength (ballWeight, 0 to 1: brightness and a little size) follows the well's pull on you, the strongest
 * brightest; standing on a core, that well's ball is the brightest of all (BALL_LOCKED) and the others dimmer, still shown
 * while their fields reach you (owner's ruling of the core lock, 2026-12-18: they do not pull you then, but they are
 * there to jump to).
 *
 * All in cyberspace's axes; scene/Compass3D.tsx turns them into its own frame as it turns the arrows and places the
 * red dot (compassLocal, dotAt). Read once a compass frame into one object, written in place: nothing allocated.
 */

import type { AxisDirection, Position } from '../lib/space'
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
  /** Ball i's well's slot in the field (wellField), for what kind of well it is (scene/compassWell.ts). */
  ballSlot: Int32Array
}

export function noCompassGravity(): CompassGravity {
  return {
    flow: false, dir: vec3(0, -1, 0), point: vec3(), balls: 0,
    ballDir: new Float64Array(BALLS_MAX * 3), ballAt: new Float64Array(BALLS_MAX * 3), ballWeight: new Float64Array(BALLS_MAX), ballLocked: new Uint8Array(BALLS_MAX),
    ballSlot: new Int32Array(BALLS_MAX).fill(-1),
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
    out.ballSlot[k] = w.slot[k]
    out.ballWeight[k] = mine ? BALL_LOCKED : lo + (hi - lo) * share
  }
  out.balls = n
  return out
}

/**
 * The chunk the cube shows while you are at a well: the one its core is in, whichever chunk you came from (Compass3D.tsx
 * seeHere). A walk round a core near a chunk's border crosses that border twice a turn; with your own chunk shown the
 * dot and the ball each jumped to the far side of the cube each time, and with the chunk you came from the ball lay on
 * your dot for the half of the turn nearest it. In the well's own chunk the well stands still, and you go round it.
 *
 * | | At a well once | No longer once |
 * |---|---|---|
 * | from its core's surface | WELL_NEAR gibsons or less | more than WELL_LEFT |
 * | you are out of its chunk, on any axis, by | CHUNK_NEAR cells or fewer | more than CHUNK_LEFT |
 *
 * Every core up to 8 gibsons in radius is gone round so; round a larger one you are walking through chunks.
 */
export const WELL_NEAR = 10
export const WELL_LEFT = 14
export const CHUNK_NEAR = 8
export const CHUNK_LEFT = 10
/** The low five bits: a cell's place in its chunk. */
const IN_CHUNK = 31

const away = new Float64Array(4)

/**
 * The low corner of the chunk of the well you are at, seen from your cell `p`, or null for your own chunk (no well holds
 * you, or you are at none). The core you stand on first, then the chunk shown now (`was`), then the nearest core.
 */
export function wellChunk(p: Position, was: Position | null): Position | null {
  if (!wellHold.active) return null
  const plane = useCyberspace.getState().plane
  const on = wellWalker.onCore ? wellWalker.core : -1
  let least = Infinity
  let x = 0, y = 0, z = 0
  for (let i = 0; i < wellField.n; i++) {
    if (!wellField.coreFrom(i, p, plane, away)) continue
    // The gibson its centre is in, from yours: a placed well's is whole already; a wild well's centre moves smoothly
    // (lib/wildWells), so its chunk is the one the gibson under its centre is in.
    const gx = Math.floor(away[0] + 0.5), gy = Math.floor(away[1] + 0.5), gz = Math.floor(away[2] + 0.5)
    // Your place in its chunk, from its low corner: exact, all of it within one room.
    const cx = (Number(p.x & 4095n) + gx & IN_CHUNK) - gx
    const cy = (Number(p.y & 4095n) + gy & IN_CHUNK) - gy
    const cz = (Number(p.z & 4095n) + gz & IN_CHUNK) - gz
    const out = Math.max(-cx, -cy, -cz, cx - IN_CHUNK, cy - IN_CHUNK, cz - IN_CHUNK)
    const gap = Math.hypot(away[0], away[1], away[2]) - away[3]
    const shown = was !== null && was.x === p.x - BigInt(cx) && was.y === p.y - BigInt(cy) && was.z === p.z - BigInt(cz)
    const kept = shown || i === on
    if (gap > (kept ? WELL_LEFT : WELL_NEAR) || out > (kept ? CHUNK_LEFT : CHUNK_NEAR)) continue
    const rank = i === on ? -2 : shown ? -1 : Math.max(0, gap)
    if (rank < least) { least = rank; x = cx; y = cy; z = cz }
  }
  if (least === Infinity) return null
  if (least === -1) return was
  return { x: p.x - BigInt(x), y: p.y - BigInt(y), z: p.z - BigInt(z) }
}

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
