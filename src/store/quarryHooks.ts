/**
 * quarryHooks.ts - where TERRAIN (store/useTerrain.ts) hands a Quarry Charge
 * to its store (store/useQuarry.ts), which sets these. A module of its own
 * with nothing imported, so the two stores load in either order: useTerrain
 * never imports useQuarry, and neither waits on the other to exist.
 *
 * `arm` arms one of a kind in a cell (cs offsets) and says whether it did, its price
 * stored in the same step as the charge (`stored` once it is, or once it is
 * known it cannot be); `chargeAt`
 * says whether one is armed there; `fieldReady` hears each field once what
 * it kept is read (its owner and database); `burning` names where the charges
 * of the identity on screen stand and how far each blasts, so the chunks their blasts reach stay loaded; `leftDrops`
 * names what floats for an identity no longer on screen whose late changes are stored, to go in with its bag in one
 * step, and `stored` is told once they are.
 */

import type { TerrainSession } from './useTerrain'
import type { BlastBox, ChargeKind, Spot } from '../lib/terrain/quarry'
import type { InventoryDelta } from '../lib/inventoryRecord'

/** What a charge costs the bag. */
export interface ChargePrice { delta: InventoryDelta; stored: boolean }

export const quarryHooks: {
  arm: ((cell: readonly [number, number, number], price?: ChargePrice, kind?: ChargeKind) => boolean) | null
  chargeAt: ((cell: readonly [number, number, number]) => boolean) | null
  fieldReady: Array<(s: TerrainSession) => void>
  burning: (() => ReadonlyArray<Spot & { box: BlastBox }>) | null
  leftDrops: ((owner: string) => { drops: ReadonlyArray<{ key: string; id: number; expires: number }>; stored: () => void }) | null
} = { arm: null, chargeAt: null, fieldReady: [], burning: null, leftDrops: null }
