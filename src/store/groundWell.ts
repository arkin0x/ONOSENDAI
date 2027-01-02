/**
 * groundWell.ts - a ground vehicle on a gravity well's curved surface (owner, 2027-01-01: "driving the hornet on a well
 * kinda works but when you leave the y+ orientation, the bike starts to sink into the well because it doesn't really
 * know how to orient itself on the surface"). Any kind with `ground` (lib/ships/ground/ride.ts: the Cyber Hornet, and
 * the racers after it) reads its up here while the wells hold it.
 *
 * Blocks, shards, Mossweave and the courses give a ground vehicle its up as one of cyberspace's six ways (the walk's
 * down, lib/walkDown.ts) or as the course's own frame (scene/trackRide.ts), and none of that is touched here. A well's
 * core is a sphere: the up there is its normal at the point, which turns continuously as you ride on. Everything that
 * read the walk's six-way down for the vehicle (the look's pitch, the rider's lift, the ground ahead) read the world's
 * up on a well, so off its top the bike was drawn pitched, lifted the wrong way and finally sunk into the core.
 *
 * | | Off every well | On a well (the wells hold the walker, the seat is a ground vehicle's) |
 * |---|---|---|
 * | up | the walk's down, one of six ways (null here) | the walker's up (store/wellHold.ts wellView.up): on a core, the core's normal at the point, exact (walkFluid.ts wellWalk) |
 *
 * Read-only: nothing here moves the walker or is published.
 */

import { shipDrive } from '../lib/ships/drive'
import type { V3 } from '../lib/gravityWell/wellField'
import { renderDirection, type ViewAxes } from '../lib/space'
import { wellField, wellHold, wellView, wellWalker } from './wellHold'

/** Whether a ground vehicle's seat is held by the wells now: its up is the well's, not the walk's six-way down. */
export function groundOnWell(): boolean {
  return shipDrive.seated && shipDrive.ground !== null && wellHold.active && wellView.turned
}

/** A ground vehicle's up on a well, cyberspace axes, a unit vector (live: read it, never keep or write it); null off every well. */
export function groundWellUp(): Readonly<V3> | null {
  return groundOnWell() ? wellView.up : null
}

/**
 * The radius of the core a ground vehicle stands on, gibsons: how tight its full turn goes there
 * (lib/ships/ground/ride.ts wellSteerRate). 0 off every well and in the air over one: the flat turn.
 */
export function groundWellRadius(): number {
  return groundOnWell() && wellWalker.onCore && wellWalker.grounded ? wellField.coreRadius(wellWalker.core) : 0
}

const CS_AXES = ['x', 'y', 'z'] as const

/**
 * A ground vehicle's up on a well in render axes (`axes`, the view's), into `out`: what the rider is lifted along and the
 * vehicle drawn square to (scene/Avatar.tsx). False, and `out` untouched, off every well: the walk's own down stands.
 */
export function groundWellUpRender(axes: ViewAxes, out: { x: number; y: number; z: number }): boolean {
  const u = groundWellUp()
  if (!u) return false
  let x = 0, y = 0, z = 0
  for (let i = 0; i < 3; i++) { const r = renderDirection(axes, CS_AXES[i]); x += r[0] * u[i]; y += r[1] * u[i]; z += r[2] * u[i] }
  out.x = x; out.y = y; out.z = z
  return true
}

/** A frame's move round a well's core that is still the walk's own, not a jump: L1, render cells (groundWellFollows). */
export const WELL_FOLLOW_CELLS = 48

/**
 * Whether the rig follows the walker's point exactly this frame although it is `gap` (L1, render cells) from the point
 * followed, 3 or more (scene/Scene.tsx, the follow, which eases a gap that big as a jump). On a well, in the seat: yes,
 * up to WELL_FOLLOW_CELLS. The avatar is drawn at the point followed (lib/walkEye.ts walkEye): eased, a point lapping a
 * small core fast is followed round a smaller circle, inside the core, and the further it lags the slower the ease, so
 * it ran on down to the core's centre (owner, 2027-01-01: "above stage 1 throttle, the hornet starts going under the
 * surface until it's in the center of the well spinning. Faster = closer to center"). At 64 g/s a frame at 30 frames a
 * second is a move of over 3 cells. Off a well: never, as ever.
 */
export function groundWellFollows(gap: number): boolean {
  return groundOnWell() && gap < WELL_FOLLOW_CELLS
}
