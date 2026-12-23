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
 * chosen, and then a ship shows no mark at all. Only what they chose (lib/targets.ts `chosen`): the saved chunk set as
 * the HUD target first, else the nearest player on their targets list. Never Earth, YOU, a stranger in the sector or a
 * flare (owner, 2026-12-22: the mark pointed at Earth and nobody could tell what it meant).
 *
 * Read from what the scene's projector wrote this frame (lib/targets.ts targetScreens); a record it did not write
 * again since the last look is one whose target is gone.
 */
export function nearestTarget(screens: Record<string, TargetScreen>, last: Map<string, TargetScreen>): number | null {
  let chunk: TargetScreen | null = null, player: TargetScreen | null = null
  for (const id in screens) {
    const s = screens[id]
    const fresh = last.get(id) !== s
    last.set(id, s)
    if (!fresh || !s.chosen || s.distance <= 1n) continue
    if (!Number.isFinite(s.vx) || !Number.isFinite(s.vz) || (s.vx === 0 && s.vz === 0)) continue
    if (s.chosen === 'chunk') { if (!chunk || s.distance < chunk.distance) chunk = s }
    else if (!player || s.distance < player.distance) player = s
  }
  const best = chunk ?? player
  return best ? (Math.atan2(best.vx, -best.vz) * 180) / Math.PI : null
}

/** Something that keeps a ship's senses: call it each frame with the camera, and it writes the state's heading and target. */
export function makeSenses(): (state: ShipFlightState, camera: Camera) => void {
  const last = new Map<string, TargetScreen>()
  return (state, camera) => {
    const e = camera.matrixWorld.elements
    state.heading = headingOf(-e[8], -e[10])
    const t = nearestTarget(targetScreens, last)
    state.target = t === null || !Number.isFinite(t) ? null : Math.min(180, Math.max(-180, t))
  }
}
