/**
 * materialGrant.ts - every ingredient of the materials, to test with, on preview builds only, with the
 * switch that turns the materials on there (released.ts; never the production host in any build).
 *
 * `?materials=1` tops this device up to KIT on each load, `?materials=0` stops. The blocks are ordinary ones, placed,
 * mined and smashed like any; so an origin that was ever given them publishes nothing of its own from then on, as one
 * that held the swarm grant does (lib/swarm/swarmGrant.ts markSwarmHeld), and none reaches your real inventory. Turning
 * it off leaves the blocks and the hold; clearing the site's data clears both.
 */

import { markSwarmHeld } from '../swarm/swarmGrant'
import { carriedInto, type Inventory } from '../terrain/terrainDb'
import { materialsSwitched } from './released'

/** The first Hullplate's blocks, put on the hotbar; the rest wait in the bag, so what is crafted finds a free slot. */
const ON_BAR: ReadonlySet<number> = new Set([1, 40, 2])
/** How many of each block. */
export const KIT: ReadonlyArray<readonly [block: number, count: number]> = [
  [1, 99], [40, 128], [2, 99], // Gridstone, Ferrovein, Umberslate
  [41, 32], [7, 32], [42, 8], // Cobaltine, Cinderrock, Glowcore
  [14, 32], [8, 16], [6, 32], [10, 32], // Canopy glass, Prismite, Frostshale, Rimeglass
  [4, 32], // Mossveil
]

if (materialsSwitched()) markSwarmHeld()

/** The inventory with at least KIT of each ingredient; the same one when it has them, or where nothing is granted. */
export function withMaterialKit(inv: Inventory): Inventory {
  if (!materialsSwitched()) return inv
  return KIT.reduce((out, [id, n]) => {
    const short = n - (out.counts[id] ?? 0)
    return short <= 0 ? out : ON_BAR.has(id) ? carriedInto(out, id, short) : { ...out, counts: { ...out.counts, [id]: n } }
  }, inv)
}
