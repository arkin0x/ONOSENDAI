/**
 * quarryHooks.ts - where TERRAIN (store/useTerrain.ts) hands a Quarry Charge
 * to its store (store/useQuarry.ts), which sets these. A module of its own
 * with nothing imported, so the two stores load in either order: useTerrain
 * never imports useQuarry, and neither waits on the other to exist.
 *
 * `arm` arms one of a kind in a cell (cs offsets) and says whether it did; `chargeAt`
 * says whether one is armed there; `fieldReady` hears each field once what
 * it kept is read (its owner and database); `burning` names where the charges
 * of the identity on screen stand and how far each blasts, so the chunks their blasts reach stay loaded.
 */

import type { TerrainSession } from './useTerrain'
import type { BlastBox, ChargeKind, Spot } from '../lib/terrain/quarry'

export const quarryHooks: {
  arm: ((cell: readonly [number, number, number], kind: ChargeKind) => boolean) | null
  chargeAt: ((cell: readonly [number, number, number]) => boolean) | null
  fieldReady: Array<(s: TerrainSession) => void>
  burning: (() => ReadonlyArray<Spot & { box: BlastBox }>) | null
} = { arm: null, chargeAt: null, fieldReady: [], burning: null }
