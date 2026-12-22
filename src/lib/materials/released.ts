/**
 * released.ts - whether there are materials on this page at all.
 *
 * Until the owner says so, only on a preview build or localhost (lib/blueprint/devGrant.ts previewHost) opened with
 * `?materials=1`, which this device then remembers; `?materials=0` turns it off. A preview shares your real bag, and what
 * is made there never leaves it, so without the switch it is as the live site: nothing real can be spent on a material.
 * With it, nothing the device does is published any more (materialGrant.ts), so nothing real is spent either.
 *
 * OFF IS OFF: the seven ids are blocks this client has no kind for (lib/terrain/blocks.ts), drawn, lit, carried, named,
 * surveyed and placed back as any other unknown block is, and nothing of theirs is built, baked or compiled. So it is
 * settled once, as the page loads, and never changes while it runs. Turning them on for everyone is
 * MATERIALS_RELEASED, one word.
 *
 * And until then a preview that holds any publishes nothing of its own any more: no block layer, inventory or MINING
 * record (store/useTerrain.ts holdMade, lib/swarm/swarmGrant.ts), so no made id reaches the relays the live app reads.
 */

import { previewHost } from '../blueprint/devGrant'

export const MATERIALS_RELEASED: boolean = false

const KEY = 'onosendai:materials-grant'
/** The blocks worker has no address or storage to read the switch from: the page gives it this name (lib/terrain/makeBlocksClient.ts). */
export const MATERIALS_WORKER = 'materials'

function switchedHere(): boolean {
  try {
    if (!previewHost()) return false
    if (typeof document === 'undefined') return (globalThis as { name?: unknown }).name === MATERIALS_WORKER
    const asked = new URLSearchParams(location.search).get('materials')
    if (asked === '1') localStorage.setItem(KEY, '1')
    else if (asked === '0') localStorage.removeItem(KEY)
    return localStorage.getItem(KEY) === '1'
  } catch { return false }
}
const switched = switchedHere()
const on = MATERIALS_RELEASED || switched

/** Whether this preview was opened with the switch (never on production). */
export const materialsSwitched = (): boolean => switched

export const materialsOn = (): boolean => on
