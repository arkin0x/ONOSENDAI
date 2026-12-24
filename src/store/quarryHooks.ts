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
 * of the identity on screen stand and how far each blasts, so the chunks their blasts reach stay loaded; `leftStored`
 * hears that the late changes of an identity no longer on screen are stored, with its database, before that closes.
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
  leftStored: ((owner: string, db: IDBDatabase) => Promise<void>) | null
} = { arm: null, chargeAt: null, fieldReady: [], burning: null, leftStored: null }
