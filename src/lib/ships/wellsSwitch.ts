/**
 * wellsSwitch.ts - whether gravity wells act on ships here (lib/ships/wells.ts, store/shipWells.ts): ON, everywhere
 * (owner, 2026-12-31: "ship it and we can tweak it later", 2.67.0). Only a preview build, localhost or a dev server
 * opened with `?shipwells=0` turns it off, kept on the device, to fly beside a well as before; `?shipwells=1` puts it
 * back. The production host has no off switch.
 */

import { previewHost } from '../blueprint/devGrant'
import { shipAsked } from './shipGrant'

const KEY = 'onosendai:ship-wells-off'
let on = true

if (typeof window !== 'undefined' && previewHost()) {
  try {
    const asked = shipAsked(new URLSearchParams(location.search).get('shipwells'))
    if (asked === false) localStorage.setItem(KEY, '1')
    else if (asked === true) localStorage.removeItem(KEY)
    on = localStorage.getItem(KEY) !== '1'
  } catch { /* no location or no storage: on */ }
}

/** Whether wells act on ships here (always on production). */
export const shipWellsOn = (): boolean => on

/** For tests: the switch as given. */
export function setShipWellsSwitchForTest(v: boolean): void { on = v }
