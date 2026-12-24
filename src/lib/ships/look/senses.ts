/**
 * senses.ts - what a ship knows of the world besides its own flight, the same for every kind (look/shipFlightState.ts
 * heading, target): which way the nose points and the way to the nearest marked thing, read from the camera and from
 * what the scene's projector wrote this frame. A ship's own display and lights read them from the state; none of them
 * reads the camera or a store itself.
 */

import type { Camera } from 'three'
import { targetScreens, type TargetScreen } from '../../targets'
import type { ShipFlightState } from './shipFlightState'

/** The heading, degrees 0 to 360, of a nose pointing along (x, z) in the scene: 0 toward the Black Sun (the scene's -Z), turning right as it grows. */
export function headingOf(x: number, z: number): number {
  if (!Number.isFinite(x) || !Number.isFinite(z) || (x === 0 && z === 0)) return 0
  const deg = (Math.atan2(x, -z) * 180) / Math.PI
  return ((deg % 360) + 360) % 360
}

/**
 * The way from the nose to what the player chose to be pointed at, degrees, above zero to the right; null with nothing
 * chosen, and then a ship shows no mark at all. Only what they chose (lib/targets.ts `chosen`): the saved chunk or place
 * set as the HUD target first, else the nearest player on their targets list. Never Earth, YOU, a stranger in the sector or a
 * flare (owner, 2026-12-22: the mark pointed at Earth and nobody could tell what it meant).
 *
 * Read from what the scene's projector wrote this frame (lib/targets.ts targetScreens); a record it did not write
 * again since the last look is one whose target is gone.
 */
export function nearestTarget(screens: Record<string, TargetScreen>, last: Map<string, TargetScreen>): number | null {
  const way = targetWay(screens, last)
  return way ? way.turn : null
}

/**
 * How far above the nose a target stands, degrees, below zero under it: 0 level with the nose, 90 straight overhead.
 * In the ship's own frame as it is tilted, as the turn to it is (the camera's: lib/targets.ts vx, vy, vz), so the two
 * are followed the same way: turn until the mark is in the middle, pitch until it is level, and the target is dead ahead.
 */
export function aboveOf(s: Pick<TargetScreen, 'vx' | 'vy' | 'vz'>): number {
  const level = Math.hypot(s.vx, s.vz)
  if (!Number.isFinite(s.vy) || !Number.isFinite(level) || (level === 0 && s.vy === 0)) return 0
  return (Math.atan2(s.vy, level) * 180) / Math.PI
}

/**
 * The way to what the player chose, as nearestTarget picks it: the `turn` from the nose (degrees, above zero to the
 * right) and how far `above` it (aboveOf); null with nothing chosen. A saved place set as the HUD target ranks as the
 * saved chunk does: there is one of the two at most (store/starredChunks.ts).
 */
export function targetWay(screens: Record<string, TargetScreen>, last: Map<string, TargetScreen>): { turn: number; above: number } | null {
  let chunk: TargetScreen | null = null, player: TargetScreen | null = null
  for (const id in screens) {
    const s = screens[id]
    const fresh = last.get(id) !== s
    last.set(id, s)
    if (!fresh || !s.chosen || s.distance <= 1n) continue
    if (!Number.isFinite(s.vx) || !Number.isFinite(s.vz) || (s.vx === 0 && s.vz === 0)) continue
    if (s.chosen === 'chunk' || s.chosen === 'place') { if (!chunk || s.distance < chunk.distance) chunk = s }
    else if (!player || s.distance < player.distance) player = s
  }
  const best = chunk ?? player
  return best ? { turn: (Math.atan2(best.vx, -best.vz) * 180) / Math.PI, above: aboveOf(best) } : null
}

/**
 * How a ship's display says the target is above or below the nose. Two were drawn for the owner to pick from
 * (2026-12-24): the pointer, a mark on the target's own that points up or down and grows with the angle, and the
 * ladder, a short scale beside it with a bar that slides. Each ship draws either in its own style; this says which.
 */
export const aboveMark: { ladder: boolean } = { ladder: false }

/** The share of the steepest a display tells, 0 level to 1 at 45 degrees and beyond; and under how many degrees it reads as level and shows nothing. */
export const ABOVE_FULL = 45, ABOVE_LEVEL = 2

/** Something that keeps a ship's senses: call it each frame with the camera, and it writes the state's heading and target. */
export function makeSenses(): (state: ShipFlightState, camera: Camera) => void {
  const last = new Map<string, TargetScreen>()
  return (state, camera) => {
    const e = camera.matrixWorld.elements
    state.heading = headingOf(-e[8], -e[10])
    const way = targetWay(targetScreens, last)
    const t = way ? way.turn : null
    state.target = t === null || !Number.isFinite(t) ? null : Math.min(180, Math.max(-180, t))
    state.targetAbove = state.target === null || !way || !Number.isFinite(way.above) ? null : Math.min(90, Math.max(-90, way.above))
  }
}
