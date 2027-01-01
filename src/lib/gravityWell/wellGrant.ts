/**
 * wellGrant.ts - the Wells (lib/gravityWell/wellItem.ts) to try before they are out, on preview builds only, as the
 * ships' grant is (lib/ships/shipGrant.ts; lib/blueprint/devGrant.ts previewHost: a Vercel preview build, localhost or a
 * dev server; never the production host, in any build, and never a production deployment's own *.vercel.app address).
 *
 * `?wells=1` opens the Wells' recipes and blueprints on this device and tops it up to a test kit on each load
 * (wellKit.ts withWellKit): one Well of each size to place, and the Coil, Cobaltine and Chromeblade of one Well's shell, so a Well
 * Core compiled from the preview's test Singularity cores can be built into its Well. `?wells=0` closes them again.
 *
 * The kit's blocks are ordinary ones, so an origin given them publishes nothing of its own from then on, as one given
 * the materials' kit (lib/materials/materialGrant.ts) or the swarm grant (lib/swarm/swarmGrant.ts markSwarmHeld), and
 * every well placed there is a test well, kept on that preview only (store/wellTest.ts). Turning it off leaves the
 * blocks and the hold; clearing the site's data clears both.
 */

import { previewHost } from '../blueprint/devGrant'
import { markSwarmHeld } from '../swarm/swarmGrant'

const KEY = 'onosendai:wells-grant'

let granted = false

/** What a `wells` query value asks: true to grant, false to take it away, null for nothing usable. */
export function wellsAsked(value: string | null): boolean | null {
  if (value === '1' || value === 'on') return true
  if (value === '0' || value === 'off') return false
  return null
}

function fromUrl(): void {
  if (!previewHost()) return
  try {
    const asked = wellsAsked(new URLSearchParams(location.search).get('wells'))
    if (asked === null) return
    if (asked) localStorage.setItem(KEY, '1'); else localStorage.removeItem(KEY)
  } catch { /* no location or no storage: nothing granted */ }
}

function read(): boolean {
  if (!previewHost()) return false
  try { return localStorage.getItem(KEY) === '1' } catch { return false }
}

if (typeof window !== 'undefined' && typeof document !== 'undefined') {
  fromUrl()
  granted = read()
  if (granted) markSwarmHeld()
}

/** Whether this device holds the Wells' test grant (never on production). */
export function wellsGranted(): boolean {
  return granted && previewHost()
}

/** For tests: the grant as given. */
export function setWellsGrantForTest(on: boolean): void {
  granted = on
}
