/**
 * shipBodies.ts - how each kind of ship looks from outside, by its id
 * (lib/ships/shipDef.ts). The one place a new hull goes: nothing that draws
 * other people's ships knows more of one than this.
 */

import { firstShipGeometry } from '../../lib/ships/look/shipItem'
import { SKIFF } from '../../lib/ships/shipDef'

export interface ShipBodyLook {
  /** Triangles in render axes, the nose toward -Z, each corner coloured (sRGB 0..1), about the middle of the hull. */
  geometry: () => { positions: Float32Array; colors: Float32Array; index: number[] }
  /** How wide it is drawn, gibsons. */
  width: number
  /** Where its engine's fire leaves it, as shares of its width from its middle, and how wide the fire is. */
  engine: { at: readonly [number, number, number]; radius: number }
}

/** The Skiff as its blocks make it, brought down to 3 gibsons: at its full 9 it would go through walls its pilot fits past. */
const SKIFF_BODY: ShipBodyLook = { geometry: firstShipGeometry, width: 3, engine: { at: [0, 0, 0.45], radius: 0.055 } }

const BODIES: Readonly<Record<string, ShipBodyLook>> = { [SKIFF.id]: SKIFF_BODY }

/** The body of a ship kind; one this client does not know is drawn as the first ship. */
export const shipBodyOf = (kind: string | undefined): ShipBodyLook => (kind !== undefined && BODIES[kind]) || SKIFF_BODY
