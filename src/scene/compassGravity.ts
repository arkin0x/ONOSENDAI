/**
 * compassGravity.ts - what the 3D compass shows of gravity (owner, 2026-12-18: "an animated indicator in the 3D compass
 * that shows what direction gravity is flowing for you would be very helpful... something subtly animated, and maybe
 * show the gravity well represented by a silver ball in the 3D compass too if it's near enough to affect you").
 *
 * | Part | Shown while | Which way |
 * |---|---|---|
 * | the flow: a few faint dashes drifting through the compass | WALK at your head with GRAVITY on | the way gravity pulls you: away from the walker's up while a well has turned it (store/wellHold.ts wellView), else the walk's own down (store/useWalk.ts walkDown) |
 * | the silver ball | that, and a well holds you (store/wellHold.ts wellHold.active) and its field reaches you | toward the centre of the well pulling you hardest (lib/gravityWell/wellField.ts strongestToward) |
 *
 * Both in cyberspace's axes; scene/Compass3D.tsx turns them into its own frame as it turns the arrows. Read once a
 * compass frame into one object, written in place: nothing allocated.
 */

import type { AxisDirection } from '../lib/space'
import { vec3, type V3 } from '../lib/gravityWell/wellField'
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
  /** A well holds the walker, and `toWell` is the way to the one pulling hardest (null: none reaches it). */
  held: boolean
  toWell: ArrayLike<number> | null
}

/** What the compass shows: the flow's way and whether it shows; the ball's way and whether it shows. Unit vectors, cyberspace axes. */
export interface CompassGravity {
  flow: boolean
  dir: V3
  ball: boolean
  ballDir: V3
}

export function noCompassGravity(): CompassGravity {
  return { flow: false, dir: vec3(0, -1, 0), ball: false, ballDir: vec3(0, -1, 0) }
}

const AX = { x: 0, y: 1, z: 2 } as const

/** The rule (the table above), written into `out`. */
export function compassGravityFrom(i: CompassGravityIn, out: CompassGravity): CompassGravity {
  out.flow = i.walking && i.gravity
  out.ball = out.flow && i.held && i.toWell !== null
  if (!out.flow) return out
  const d = out.dir
  if (i.turned) {
    d[0] = -i.up[0]; d[1] = -i.up[1]; d[2] = -i.up[2]
  } else {
    d[0] = 0; d[1] = 0; d[2] = 0
    d[AX[i.down.axis]] = i.down.dir
  }
  if (out.ball && i.toWell) { out.ballDir[0] = i.toWell[0]; out.ballDir[1] = i.toWell[1]; out.ballDir[2] = i.toWell[2] }
  return out
}

const input: CompassGravityIn = { walking: false, gravity: false, turned: false, up: wellView.up, down: { axis: 'y', dir: -1 }, held: false, toWell: null }
const toWell = vec3()

/** The stores' state now, through compassGravityFrom, into `out`. */
export function readCompassGravity(out: CompassGravity): CompassGravity {
  const cs = useCyberspace.getState()
  input.walking = cs.walking && cs.atHead()
  input.gravity = useWalk.getState().gravity
  input.turned = wellView.turned
  input.up = wellView.up
  input.down = walkDown()
  input.held = wellHold.active
  input.toWell = wellHold.active && wellField.strongestToward(wellWalker.p, cs.plane, toWell) ? toWell : null
  return compassGravityFrom(input, out)
}
