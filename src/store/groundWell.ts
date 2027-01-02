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
import { wellHold, wellView } from './wellHold'

/** Whether a ground vehicle's seat is held by the wells now: its up is the well's, not the walk's six-way down. */
export function groundOnWell(): boolean {
  return shipDrive.seated && shipDrive.ground !== null && wellHold.active && wellView.turned
}

/** A ground vehicle's up on a well, cyberspace axes, a unit vector (live: read it, never keep or write it); null off every well. */
export function groundWellUp(): Readonly<V3> | null {
  return groundOnWell() ? wellView.up : null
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

/**
 * Whether the rig follows the walker's point exactly this frame although it moved 3 cells or more (scene/Scene.tsx, the
 * follow; L1 distances, render cells): `gap`, from the point followed to the walker's, and `moved`, how far the walker's
 * point moved since the last frame. Off a well: never (the follow eases a jump of 3 or more, as ever). On a well, in
 * the seat: when the gap is the walk's own move (no more than it, and a cell): at 128 g/s a frame's move is over 3
 * cells, and eased, the point followed cut across the core's curve every frame and sank toward its centre.
 */
export function groundWellFollows(gap: number, moved: number): boolean {
  return groundOnWell() && Number.isFinite(moved) && gap <= moved + 1
}
