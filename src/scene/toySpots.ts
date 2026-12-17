/**
 * toySpots.ts - where each prize toy stands this frame, in the TERRAIN
 * field's frame (scene/PrizeToys.tsx writes them), so a tap can pick a toy
 * before it mines (scene/TerrainLayer.tsx) without the blocks' layer
 * loading the toys' drawing.
 */

import { Vector3 } from 'three'
import { terrainCursor } from '../lib/terrain/terrainCursor'

/** Toys farther than this from you (gibsons, on any axis) are not drawn, so a tap never meets one past it (only drawn toys are in `spots`). */
export const TOY_NEAR = 64

/** The toy's size, in gibsons across. */
export const TOY_SIDE = 0.62

/** Where each toy stands now, in the field's frame, for taps and walking (terrain input asks pickToy). */
export const spots = new Map<string, Vector3>()
/** Each toy's colour and name, for its flight to ITEMS. */
export const looks = new Map<string, { colour: string; name: string }>()
const d = new Vector3()
const v = new Vector3()

/**
 * The toy a ray (the field's frame) meets first, or null: TERRAIN asks this before a press mines
 * (scene/TerrainLayer.tsx), and every frame to leave the cursor's cell unoutlined over a toy, so it makes nothing.
 *
 * Any toy the ray crosses, whatever stands in front: a toy is drawn in front of blocks (toyOverlay.ts), so a press goes
 * to what you see (review of #1327: a tap on the glowing missiles broke the wall in front of them). `before`, how far
 * the block hit or the ghost stands, no longer limits it; it is kept for the callers that pass it. Nor does a distance
 * along the ray: `spots` holds only the toys drawn (within TOY_NEAR of you on every axis), and a drawn toy off the
 * axes, (45, 45, 20) away, is farther than TOY_NEAR along the ray yet shows (review of #1327).
 */
export function pickToy(from: Vector3, dir: Vector3, _before?: number): string | null {
  if (spots.size === 0) return null
  let best: string | null = null, bestT = Infinity
  d.copy(dir).normalize()
  for (const [key, at] of spots) {
    v.copy(at).sub(from)
    const t = v.dot(d)
    if (t < 0 || t > bestT) continue
    const miss = v.addScaledVector(d, -t).length()
    if (miss <= TOY_SIDE * 0.75) { best = key; bestT = t }
  }
  return best
}

const eye = new Vector3()
const look = new Vector3()

/** The toy under the cross as this frame left it (terrainCursor's eye and look), for SMASH and the smash preview. */
export function crossToy(): string | null {
  const e = terrainCursor.eye, l = terrainCursor.look
  if (!e || !l || spots.size === 0) return null
  // The eye is kept with the field's cell centres at whole numbers; a toy's spot with them at halves (PrizeToys.tsx).
  eye.set(e[0] + 0.5, e[1] + 0.5, e[2] + 0.5)
  look.set(l[0], l[1], l[2])
  return pickToy(eye, look)
}
