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
/**
 * The Brawler's own switch (owner's brief, 2026-12-28): `?brawler=1` on a preview build gives this device the Brawler to
 * fly and its seat's WEAPON and UTILITY; `?brawler=0` takes it away. `?ship=1` alone does not give it, so a preview
 * opened for the other ships is the same as it was. Never on the production host.
 */
const BRAWLER_KEY = 'onosendai:brawler-grant'
/** The Brawler's id (lib/ships/shipDef.ts BRAWLER), here so this file needs nothing else. */
export const BRAWLER_ID = 'brawler'

let granted = false
let brawler = false

/** What a `ship` query value asks: true to grant, false to take it away, null for nothing usable. */
export function shipAsked(value: string | null): boolean | null {
  if (value === '1' || value === 'on') return true
  if (value === '0' || value === 'off') return false
  return null
}

function fromUrl(param: string, key: string): void {
  if (!previewHost()) return
  try {
    const asked = shipAsked(new URLSearchParams(location.search).get(param))
    if (asked === null) return
    if (asked) localStorage.setItem(key, '1'); else localStorage.removeItem(key)
  } catch { /* no location or no storage: nothing granted */ }
}

function read(key: string): boolean {
  if (!previewHost()) return false
  try { return localStorage.getItem(key) === '1' } catch { return false }
}

if (typeof window !== 'undefined') {
  fromUrl('ship', KEY)
  fromUrl('brawler', BRAWLER_KEY)
  granted = read(KEY)
  brawler = read(BRAWLER_KEY)
}

/** Whether this device holds the test grant (never on production). */
export function shipGranted(): boolean {
  return granted && previewHost()
}

/** For tests: the grant as given. */
export function setShipGrantForTest(on: boolean): void {
  granted = on
}

/** Whether this device holds the Brawler's own switch (never on production). */
export function brawlerGranted(): boolean {
  return brawler && previewHost()
}

/** For tests: the Brawler's switch as given. */
export function setBrawlerGrantForTest(on: boolean): void {
  brawler = on
}

/** Whether this device holds the grant for the kind `id`: the Brawler its own switch, every other kind `?ship=1`. */
export function shipGrantedKind(id: string): boolean {
  return id === BRAWLER_ID ? brawlerGranted() : shipGranted()
}

/**
 * Whether a ship of the kind `id` marked granted in the inventory may be flown here: on a preview build, and for the
 * Brawler only while its switch is on.
 */
export function grantHolds(id: string): boolean {
  return id === BRAWLER_ID ? brawlerGranted() : previewHost()
}
