/**
 * swarmGrant.ts - a swarm pod and missiles to test with, on preview builds
 * only, as the Compiler's and the flares' grants are (lib/blueprint/
 * devGrant.ts previewHost: a Vercel preview build, localhost or a dev
 * server; never the production host, in any build, and never a production
 * deployment's own *.vercel.app address).
 *
 * The pod costs a Chronite, about eight hours of surveying, so the owner
 * cannot reach one to test with. `?swarm=1` gives this device the pod
 * (marked 'granted' in the inventory, never synced: lib/inventoryRecord.ts
 * counts only a pod made from its recipe) and TEST_MISSILES test missiles,
 * spent before any real ones and never counted in the synced inventory
 * either; `?swarm=1` again tops them up. `?swarm=0` takes the grant away.
 *
 * The address that asks for the grant also switches the app to LOCAL for
 * that visit (`switchToLocal`), so a test barrage stays on the device; LIVE
 * is the owner's own switch from there. The preview's tuning panel
 * (terrain/SwarmTuning.tsx) shows only while this grant is on.
 */

import { previewHost } from '../blueprint/devGrant'

const KEY = 'onosendai:swarm-grant'
/** How many test missiles a grant gives (and tops back up to). */
export const TEST_MISSILES = 300

let granted = false
/** Whether this page's address asked for the grant (and so for LOCAL). */
let askedNow = false

/** What a `swarm` query value asks: true to grant, false to take it away, null for nothing usable. */
export function swarmAsked(value: string | null): boolean | null {
  if (value === '1' || value === 'on' || value === 'all') return true
  if (value === '0' || value === 'off') return false
  return null
}

function read(): boolean {
  if (!previewHost()) return false
  try { return localStorage.getItem(KEY) === '1' } catch { return false }
}

function fromUrl(): void {
  if (!previewHost()) return
  try {
    const asked = swarmAsked(new URLSearchParams(location.search).get('swarm'))
    if (asked === null) return
    if (asked) { localStorage.setItem(KEY, '1'); askedNow = true } else localStorage.removeItem(KEY)
  } catch { /* no location or no storage: nothing granted */ }
}

if (typeof window !== 'undefined') {
  fromUrl()
  granted = read()
}

/** Whether this device holds the test grant (never on production). */
export function swarmGranted(): boolean {
  return granted && previewHost()
}

/** Whether this page's address asked for the grant: the app goes LOCAL once for it (store/useTerrain.ts). */
export function swarmAskedThisVisit(): boolean {
  return askedNow && previewHost()
}

/** The LOCAL switch was made for this visit: never again on this page. */
export function swarmLocalDone(): void {
  askedNow = false
}

/** For tests: the grant as given. */
export function setSwarmGrantForTest(on: boolean, asked = false): void {
  granted = on
  askedNow = asked
}
