/**
 * wellsSwitch.ts - whether gravity wells act on ships here (lib/ships/wells.ts, store/shipWells.ts): OFF, and on only
 * where a preview build, localhost or a dev server was opened with `?shipwells=1` (kept on the device; `?shipwells=0`
 * puts it back). Never on the production host, in any build, exactly as `?ship=1` (shipGrant.ts).
 */

import { previewHost } from '../blueprint/devGrant'
import { shipAsked } from './shipGrant'

const KEY = 'onosendai:ship-wells'
let on = false

if (typeof window !== 'undefined' && previewHost()) {
  try {
    const asked = shipAsked(new URLSearchParams(location.search).get('shipwells'))
    if (asked === true) localStorage.setItem(KEY, '1')
    else if (asked === false) localStorage.removeItem(KEY)
    on = localStorage.getItem(KEY) === '1'
  } catch { /* no location or no storage: off */ }
}

/** Whether wells act on ships here (never on production, whatever was asked or kept). */
export const shipWellsOn = (): boolean => on && previewHost()

/** For tests: the switch as given (still never on production). */
export function setShipWellsSwitchForTest(v: boolean): void { on = v }
