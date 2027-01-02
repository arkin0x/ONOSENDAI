/**
 * switch.ts - the `?wellbuild=1` sandbox: building on a gravity well's curved surface (WELL-BUILDING-SHEET.md §9 step
 * 1; the owner's ruling of 2026-12-29). Preview hosts only (a preview build, localhost, a dev server), as `?wildwells=1`
 * is: never on the live site, which never reads it.
 *
 * `?wellbuild=1` turns it on for this origin and keeps it on; `?wellbuild=0` turns it off. Switched on once, the origin
 * is a sandbox for good (lib/wildWells/switch.ts wildSandbox): nothing at all is sent from it, so nothing of the builds,
 * nor the blocks they take from the bag, ever reaches a relay. The builds themselves are kept on this device only
 * (store/wellBuilds.ts): publishing waits for the owner's ruling on the spec section (WELL-SURFACE-SPEC-DRAFT.md).
 *
 * Read once, as the page loads.
 */

import { previewHost } from '../blueprint/devGrant'

const KEY = 'onosendai:well-build'

let on = false

/** Whether this page load asks for it (`?wellbuild=1`), on a preview host. Read before the sandbox mark is (wildSandbox). */
export function wellBuildAsked(): boolean {
  if (typeof window === 'undefined' || !previewHost()) return false
  try { return new URLSearchParams(location.search).get('wellbuild') === '1' } catch { return false }
}

/** The switch as the page asks it, read once as it loads (and again by tests). */
export function readWellBuildSwitch(): void {
  on = false
  if (typeof window === 'undefined' || !previewHost()) return
  let asked: string | null = null
  try { asked = new URLSearchParams(location.search).get('wellbuild') } catch { /* no location */ }
  try {
    if (asked === '1') localStorage.setItem(KEY, '1')
    else if (asked === '0') localStorage.removeItem(KEY)
    on = localStorage.getItem(KEY) === '1'
  } catch { on = asked === '1' }
}
readWellBuildSwitch()

let forced: boolean | null = null
/** For tests: the switch as given (null: as the page asked). */
export function setWellBuildForTest(v: boolean | null): void { forced = v }

/** Whether the well building sandbox is on: a preview host that asked for it. */
export const wellBuildOn = (): boolean => forced ?? on
