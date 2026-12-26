/**
 * switch.ts - whether wild gravity wells are here at all: OFF, and on only where a preview build, localhost or a dev
 * server was opened with `?wildwells=1` (kept on the device; `?wildwells=0` puts it back). Never on the production
 * host, in any build, exactly as `?ship=1` (lib/ships/shipGrant.ts). Off, nothing of them is looked up, drawn or felt.
 */

import { previewHost } from '../blueprint/devGrant'
import { shipAsked } from '../ships/shipGrant'

const KEY = 'onosendai:wild-wells'
let on = false

if (typeof window !== 'undefined' && previewHost()) {
  try {
    const asked = shipAsked(new URLSearchParams(location.search).get('wildwells'))
    if (asked === true) localStorage.setItem(KEY, '1')
    else if (asked === false) localStorage.removeItem(KEY)
    on = localStorage.getItem(KEY) === '1'
  } catch { /* no location or no storage: off */ }
}

/** A test's own answer, whatever the host (null: as the page asked). */
let forced: boolean | null = null

/** Whether wild wells are here (never on production, whatever was asked). */
export const wildWellsOn = (): boolean => forced ?? (on && previewHost())

/** For tests: the switch as given, on any host (null: as the page asked). */
export function setWildWellsSwitchForTest(v: boolean | null): void { forced = v }
