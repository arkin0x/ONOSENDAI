/**
 * orbitSwitch.ts - whether parking orbits round gravity wells are here (lib/ships/orbit.ts, store/shipOrbit.ts; owner,
 * RULED 2026-12-31, onosendai/orbits-2026-12-31/RULES.md). On for everyone (owner, 2026-12-31: "ship orbit. nice work",
 * released in 2.71.0). ORBITS_KILLED turns them off everywhere in one line; on a preview build, localhost or a dev server
 * `?orbits=0` turns them off on that device for debugging, kept until `?orbits=1`. The production host never reads the
 * URL or the stored mark.
 *
 * On, it brings the tube, the hold, the roll and the owner's ruling 6: a well pulls a seated ship whose engine is off
 * down to its surface (store/shipWells.ts).
 */

import { previewHost } from '../blueprint/devGrant'
import { shipAsked } from './shipGrant'

/** The kill switch: true takes parking orbits away from everyone. */
export const ORBITS_KILLED = false

const KEY = 'onosendai:orbits-off'
let on = !ORBITS_KILLED

if (on && typeof window !== 'undefined' && previewHost()) {
  try {
    const asked = shipAsked(new URLSearchParams(location.search).get('orbits'))
    if (asked === false) localStorage.setItem(KEY, '1')
    else if (asked === true) localStorage.removeItem(KEY)
    on = localStorage.getItem(KEY) !== '1'
  } catch { /* no location or no storage: as they are */ }
}

/** Whether parking orbits are on here. */
export const orbitsOn = (): boolean => on

/** For tests: the switch as given. */
export function setOrbitsSwitchForTest(v: boolean): void { on = v }
