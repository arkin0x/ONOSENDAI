/**
 * shipGrant.ts - a ship to fly without building it, on preview builds only,
 * as the Compiler's and the swarm pod's grants are (lib/blueprint/devGrant.ts
 * previewHost: a Vercel preview build, localhost or a dev server; never the
 * production host, in any build, and never a production deployment's own
 * *.vercel.app address).
 *
 * A ship costs a Singularity core, the rarest band's block, so the owner
 * cannot reach one to test with. `?ship=1` gives this device every kind of
 * ship (marked 'granted' in the inventory, never synced:
 * lib/inventoryRecord.ts counts only a ship made from its recipe);
 * `?ship=0` takes them away again. A ship made from its recipe is never
 * touched by either.
 *
 * Unlike the pod's grant this one switches nothing to LOCAL and holds no
 * publishing: flying a ship is WALK, and what it publishes are WALK's own
 * movement actions, the same ones walking there would have made.
 */

import { previewHost } from '../blueprint/devGrant'

const KEY = 'onosendai:ship-grant'

let granted = false

/** What a `ship` query value asks: true to grant, false to take it away, null for nothing usable. */
export function shipAsked(value: string | null): boolean | null {
  if (value === '1' || value === 'on') return true
  if (value === '0' || value === 'off') return false
  return null
}

function fromUrl(): void {
  if (!previewHost()) return
  try {
    const asked = shipAsked(new URLSearchParams(location.search).get('ship'))
    if (asked === null) return
    if (asked) localStorage.setItem(KEY, '1'); else localStorage.removeItem(KEY)
  } catch { /* no location or no storage: nothing granted */ }
}

function read(): boolean {
  if (!previewHost()) return false
  try { return localStorage.getItem(KEY) === '1' } catch { return false }
}

if (typeof window !== 'undefined') {
  fromUrl()
  granted = read()
}

/** Whether this device holds the test grant (never on production). */
export function shipGranted(): boolean {
  return granted && previewHost()
}

/** For tests: the grant as given. */
export function setShipGrantForTest(on: boolean): void {
  granted = on
}
