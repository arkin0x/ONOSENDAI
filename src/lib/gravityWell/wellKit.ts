/**
 * wellKit.ts - the Wells' test kit (wellGrant.ts), on a preview build with `?wells=1` only: kept apart from the grant
 * so that the switch itself imports nothing of the inventory's.
 */

import { carriedInto, type Inventory } from '../terrain/terrainDb'
import { wellsGranted } from './wellGrant'

/** The kit, topped up to on each load: a Well of each size (78 to 83), then one Well's shell: 6 Coil, 20 Cobaltine, 90 Chromeblade. */
export const WELL_KIT: ReadonlyArray<readonly [block: number, count: number]> = [
  [78, 1], [79, 1], [80, 1], [81, 1], [82, 1], [83, 1],
  [68, 6], [41, 20], [65, 90],
]
/** The Well 8 goes on the bar; the rest wait in the bag. */
const ON_BAR: ReadonlySet<number> = new Set([81])

/** The inventory with at least WELL_KIT of each; the same one when it has them, or where nothing is granted. */
export function withWellKit(inv: Inventory): Inventory {
  if (!wellsGranted()) return inv
  return WELL_KIT.reduce((out, [id, n]) => {
    const short = n - (out.counts[id] ?? 0)
    return short <= 0 ? out : ON_BAR.has(id) ? carriedInto(out, id, short) : { ...out, counts: { ...out.counts, [id]: n } }
  }, inv)
}
