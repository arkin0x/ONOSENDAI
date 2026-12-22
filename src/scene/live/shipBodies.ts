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

/** The kind every ship this client does not know is drawn as. No ship may have it for its id. */
export const PLAIN = 'plain'

/**
 * By kind. A Map and not an object: the name comes out of a stranger's
 * message, and an object has a `constructor` and a `toString` of its own.
 * PLAIN has the first ship's blocks until it has a hull of its own.
 */
const BODIES: ReadonlyMap<string, ShipBodyLook> = new Map([[SKIFF.id, SKIFF_BODY], [PLAIN, SKIFF_BODY]])

/** The kind drawn for a name out of a message: itself when there is a body for it, else PLAIN. Asked before the name is the key of anything, so a stranger's words never are. */
export const bodyKind = (name: unknown): string => (typeof name === 'string' && BODIES.has(name) ? name : PLAIN)

/** The body of a ship kind. */
export const shipBodyOf = (kind: unknown): ShipBodyLook => BODIES.get(bodyKind(kind))!
