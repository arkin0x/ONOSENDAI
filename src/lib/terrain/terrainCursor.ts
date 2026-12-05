/**
 * terrainCursor.ts - what MAIN's crosshair points at now (scene/TerrainLayer.tsx writes it every frame), kept in its
 * own module so a store can read it without importing the scene: the block hit, or with no block in reach the ghost
 * at arm's length PLACE would fill (`air`, lib/terrain/airPlace.ts), while a block is in hand.
 *
 * `crosshairSpot` turns it into a place in cyberspace: the cell a block would go into (the hit's cell plus its face's
 * normal), else the air ghost's cell, else the cell as far along the look as the ghost would stand (`ahead`, written
 * whatever is in hand), else null. Placing from MAIN opens the cards there (store/mainPlace.ts).
 */

import type { RayHit } from './raycast'
import type { AirAim } from '../../store/useTerrain'
import type { Position } from '../space'

export const terrainCursor: { hit: RayHit | null; air: AirAim | null; ahead?: readonly [number, number, number] | null } = { hit: null, air: null, ahead: null }

/** The field's origin, in gibsons: where a cell's cs offsets count from. */
type Origin = { x: bigint; y: bigint; z: bigint }

/** The gibson MAIN's crosshair points at, from the field's origin; null when it points at nothing in reach. */
export function crosshairSpot(origin: Origin | null, cursor: Pick<typeof terrainCursor, 'hit' | 'air' | 'ahead'> = terrainCursor): Position | null {
  if (!origin) return null
  const at = (c: readonly [number, number, number]): Position => ({ x: origin.x + BigInt(c[0]), y: origin.y + BigInt(c[1]), z: origin.z + BigInt(c[2]) })
  const h = cursor.hit
  if (h) return at([h.cell[0] + h.normal[0], h.cell[1] + h.normal[1], h.cell[2] + h.normal[2]])
  if (cursor.air) return at(cursor.air.cell)
  if (cursor.ahead) return at(cursor.ahead)
  return null
}
