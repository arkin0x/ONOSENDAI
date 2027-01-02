/**
 * flag.ts - UNDERTOW's preview switch: `?undertow=1` on a preview build or localhost (lib/blueprint/devGrant.ts
 * previewHost: never the production host, in any build). Read once when the page loads and kept for that page only.
 * With it on, the craft is a kind of ship on this page (shipDef.ts SHIP_KINDS), `?ship=1` grants it as it grants every
 * kind, and the hovercraft course is laid at your feet (lib/track/switch.ts). Without it, nothing of UNDERTOW exists.
 */

import { previewHost } from '../../blueprint/devGrant'

let on = false
if (typeof window !== 'undefined') {
  try {
    const v = new URLSearchParams(location.search).get('undertow')
    on = previewHost() && (v === '1' || v === 'on')
  } catch { on = false }
}

/** Whether this page has UNDERTOW (never on production). */
export const undertowOn = (): boolean => on && previewHost()

/** For tests. */
export function setUndertowForTest(v: boolean): void {
  on = v
}
