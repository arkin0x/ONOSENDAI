/**
 * released.ts - whether materials can be made and placed on this page.
 *
 * Until the owner says so, only on a preview build or localhost (lib/blueprint/devGrant.ts previewHost). The production
 * host, in any build, draws a material someone placed but compiles none, grants none of their blueprints, offers none
 * in the BLUEPRINT tool and places none. Turning them on for everyone is MATERIALS_RELEASED, one word.
 *
 * And until then a preview that holds any publishes nothing of its own any more: no block layer, inventory or MINING
 * record (store/useTerrain.ts holdMade, lib/swarm/swarmGrant.ts), so no made id reaches the relays the live app reads.
 */

import { previewHost } from '../blueprint/devGrant'

export const MATERIALS_RELEASED: boolean = false

export function materialsOn(): boolean {
  return MATERIALS_RELEASED || previewHost()
}
