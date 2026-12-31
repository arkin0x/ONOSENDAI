/**
 * orbitSwitch.ts - whether parking orbits round gravity wells are here (lib/ships/orbit.ts, store/shipOrbit.ts; owner,
 * RULED 2026-12-31, onosendai/orbits-2026-12-31/RULES.md). A preview switch for now: only a preview build, localhost or a
 * dev server opened with `?orbits=1` turns it on, kept on the device; `?orbits=0` takes it away. The production host
 * never reads the switch or its stored mark: off there, and every ship flies exactly as it did.
 *
 * On, it brings the tube, the hold, the roll and the owner's ruling 6: a well pulls a seated ship parked at zero throttle
 * (store/shipWells.ts).
 */

import { previewHost } from '../blueprint/devGrant'
import { shipAsked } from './shipGrant'

const KEY = 'onosendai:orbits'
let on = false

if (typeof window !== 'undefined' && previewHost()) {
  try {
    const asked = shipAsked(new URLSearchParams(location.search).get('orbits'))
    if (asked === true) localStorage.setItem(KEY, '1')
    else if (asked === false) localStorage.removeItem(KEY)
    on = localStorage.getItem(KEY) === '1'
  } catch { /* no location or no storage: off */ }
}

/** Whether parking orbits are on here (never on production). */
export const orbitsOn = (): boolean => on

/** For tests: the switch as given. */
export function setOrbitsSwitchForTest(v: boolean): void { on = v }
