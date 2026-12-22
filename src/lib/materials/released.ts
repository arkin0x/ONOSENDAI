/**
 * released.ts - whether materials can be made and placed on this page.
 *
 * Until the owner says so, only on a preview build or localhost (lib/blueprint/devGrant.ts previewHost) opened with
 * `?materials=1`, which this device then remembers; `?materials=0` turns it off. A preview shares your real bag, and what
 * is made there never leaves it, so without the switch it is as the live site: nothing real can be spent on a material.
 * With it, nothing the device does is published any more (materialGrant.ts), so nothing real is spent either. The production
 * host, in any build, draws a material someone placed but compiles none, grants none of their blueprints, offers none
 * in the BLUEPRINT tool and places none. Turning them on for everyone is MATERIALS_RELEASED, one word.
 *
 * And until then a preview that holds any publishes nothing of its own any more: no block layer, inventory or MINING
 * record (store/useTerrain.ts holdMade, lib/swarm/swarmGrant.ts), so no made id reaches the relays the live app reads.
 */

import { previewHost } from '../blueprint/devGrant'

export const MATERIALS_RELEASED: boolean = false

const KEY = 'onosendai:materials-grant'

let switched = false

if (typeof window !== 'undefined' && previewHost()) {
  try {
    const asked = new URLSearchParams(location.search).get('materials')
    if (asked === '1') localStorage.setItem(KEY, '1')
    else if (asked === '0') localStorage.removeItem(KEY)
    switched = localStorage.getItem(KEY) === '1'
  } catch { /* no location or no storage: off */ }
}

/** Whether this preview was opened with the switch (never on production). */
export const materialsSwitched = (): boolean => switched && previewHost()

export function materialsOn(): boolean {
  return MATERIALS_RELEASED || materialsSwitched()
}

/** For tests: the switch as given. */
export function setMaterialsSwitchForTest(on: boolean): void { switched = on }
