/**
 * flag.ts - whether TRIARCH is here at all (owner's go, 2027-01-02: "lets get it flying and shooting", in a preview
 * only). It is held back from production altogether: without this switch it is no kind of ship (shipDef.ts SHIP_KINDS
 * has no entry for it), so there is no item, no card, no recipe and no picture of it anywhere in the game.
 *
 * On a preview build (or localhost) `?triarch=1` turns it on for this device and `?triarch=0` off; with `?ship=1`
 * (shipGrant.ts) the ship is then on the bar. Never on the production host, in any build (devGrant.ts previewHost).
 * Read once a page, before the kinds are listed.
 */

import { previewHost } from '../../blueprint/devGrant'

const KEY = 'onosendai:triarch'

function read(): boolean {
  if (!previewHost()) return false
  try {
    const asked = typeof location !== 'undefined' ? new URLSearchParams(location.search).get('triarch') : null
    if (asked === '1' || asked === 'on') localStorage.setItem(KEY, '1')
    else if (asked === '0' || asked === 'off') localStorage.removeItem(KEY)
    return localStorage.getItem(KEY) === '1'
  } catch { return false }
}

/** Whether TRIARCH is a kind of ship on this page. */
export const TRIARCH_ON: boolean = read()
