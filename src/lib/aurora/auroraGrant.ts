/**
 * auroraGrant.ts - Auroras to test with, on preview builds only, as the beacon flare's grant is
 * (lib/flare/flareGrant.ts; lib/blueprint/devGrant.ts previewHost: a Vercel preview build or localhost, never the
 * production host in any build).
 *
 * `?aurora=<n>` (1 to 9) gives this device that many Auroras; `?aurora=0` takes them away. Kept on this device only
 * (localStorage), never counted in the synced inventory, so nothing granted here reaches the production app. They
 * place as a real one does: the entry and the bag are the same.
 */

import { previewHost } from '../blueprint/devGrant'

const KEY = 'onosendai:aurora-grant'

let granted = 0

function read(): number {
  if (!previewHost()) return 0
  try {
    const n = Number(localStorage.getItem(KEY) ?? '0')
    return Number.isInteger(n) && n > 0 && n <= 9 ? n : 0
  } catch { return 0 }
}

/** The count a query value asks for: 0 to 9, or null when it names nothing usable. */
export function auroraGrantAsked(value: string | null): number | null {
  if (value === null || !/^\d$/.test(value.trim())) return null
  return Number(value.trim())
}

if (typeof window !== 'undefined') {
  try {
    if (previewHost()) {
      const asked = auroraGrantAsked(new URLSearchParams(location.search).get('aurora'))
      if (asked === 0) localStorage.removeItem(KEY)
      else if (asked !== null) localStorage.setItem(KEY, String(asked))
    }
  } catch { /* no location or no storage: nothing granted */ }
  granted = read()
}

/** How many Auroras this device was granted to test with (never on production). */
export function aurorasGranted(): number {
  return granted
}

/** For tests: the grant as given. */
export function setAuroraGrantForTest(n: number): void {
  granted = Math.max(0, Math.floor(n))
}
