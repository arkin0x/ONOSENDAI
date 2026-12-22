/**
 * wellsSwitch.ts - whether gravity wells act on ships here: OFF, and on only where a preview build, localhost or a dev
 * server was opened with `?shipwells=1` (kept on the device; `?shipwells=0` puts it back). Never on the production host,
 * in any build, exactly as `?ship=1` (shipGrant.ts).
 */

import { previewHost } from '../blueprint/devGrant'
import { shipAsked } from './shipGrant'

const KEY = 'onosendai:ship-wells'
let on = false
/** Whether this very page was opened with it, not only kept from an earlier one. */
let here = false

if (typeof window !== 'undefined' && previewHost()) {
  try {
    const asked = shipAsked(new URLSearchParams(location.search).get('shipwells'))
    if (asked === true) localStorage.setItem(KEY, '1')
    else if (asked === false) localStorage.removeItem(KEY)
    here = asked === true
    on = localStorage.getItem(KEY) === '1'
  } catch { /* no location or no storage: off */ }
}

/** Whether wells act on ships here (never on production, whatever was asked). */
export const shipWellsOn = (): boolean => on && previewHost()

/** Whether this page's own address asked for it: two wells to try stand ahead of the ship you sit in (wellsTry.ts). */
export const shipWellsAsked = (): boolean => here && shipWellsOn()

/** For tests: the switch as given, and whether the page's own address asked. */
export function setShipWellsSwitchForTest(v: boolean, asked = false): void { on = v; here = asked }
