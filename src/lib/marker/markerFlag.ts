/**
 * markerFlag.ts - whether the Region Marker is on this page at all (DECK-0010 §8.19, draft; the owner's rulings of
 * 2026-12-28), and Markers to test with.
 *
 * OFF by default, everywhere. MARKER_RELEASED, one word, turns it on for everyone once the owner has felt it. Until
 * then a preview build or localhost (lib/blueprint/devGrant.ts previewHost) opened with `?marker=<n>`, n from 1 to 9,
 * turns it on for that device and gives it n Markers to test with; the device remembers both until `?marker=0`. The
 * production host never reads the switch.
 *
 * OFF IS OFF: no blueprint, no slot, no read of a room's Markers, no chip, no wall, no sync. A bag that already holds a
 * Marker entry is carried as it is by every rewrite (store/useShards.ts gatherInners), so nothing anyone placed is lost.
 *
 * Granted Markers are kept on this device only (localStorage), never counted in the synced inventory, as the Aurora's
 * grant (lib/aurora/auroraGrant.ts). They place as a real one does: the entry and the bag are the same.
 *
 * Read once, as the page loads: a session is all one or all the other.
 */

import { previewHost } from '../blueprint/devGrant'

/** The one switch that turns the Region Marker on for everyone. */
export const MARKER_RELEASED: boolean = false

const KEY = 'onosendai:marker-grant'

/** The count a `marker` query value asks for: 0 to 9, or null when it names nothing usable. */
export function markerAsked(value: string | null): number | null {
  if (value === null || !/^\d$/.test(value.trim())) return null
  return Number(value.trim())
}

let granted = 0
let switched = false

/** The switch and the grant as the page asks them (read once as it loads, and again by tests). */
export function readMarkerSwitch(): void {
  granted = 0
  switched = false
  if (typeof window === 'undefined' || !previewHost()) return
  try {
    const asked = markerAsked(new URLSearchParams(location.search).get('marker'))
    if (asked === 0) localStorage.removeItem(KEY)
    else if (asked !== null) localStorage.setItem(KEY, String(asked))
    const n = Number(localStorage.getItem(KEY) ?? '0')
    granted = Number.isInteger(n) && n > 0 && n <= 9 ? n : 0
    switched = granted > 0
  } catch { /* no location or no storage: off */ }
}
readMarkerSwitch()

let forced: boolean | null = null

/** Whether the Region Marker is on this page. */
export const markerOn = (): boolean => forced ?? (MARKER_RELEASED || (switched && previewHost()))

/** How many Markers this device was granted to test with (never on production, never while off). */
export function markersGranted(): number {
  return markerOn() && previewHost() ? granted : 0
}

/** For tests: the switch as given (null: as the page asked). */
export function setMarkerOnForTest(v: boolean | null): void { forced = v }

/** For tests: the grant as given. */
export function setMarkerGrantForTest(n: number): void { granted = Math.max(0, Math.floor(n)) }
