/**
 * switch.ts - the test course's switch: `?track=1` on a preview build or localhost (lib/blueprint/devGrant.ts
 * previewHost: never the production host, in any build), the same gate as `?ship=1` (lib/ships/shipGrant.ts). Read
 * from the address when the page loads and kept for that page only: nothing is stored, so a reload without it is the
 * game as it was (owner, 2026-12-30; coordinator's call: LOCAL ONLY, TRACK-KIT-BRIEF.md "A test course to ride").
 */

import { previewHost } from '../blueprint/devGrant'

let on = false

/** Whether a `track` query value asks for the course. */
export const trackAsked = (value: string | null): boolean => value === '1' || value === 'on'

if (typeof window !== 'undefined') {
  try { on = previewHost() && trackAsked(new URLSearchParams(location.search).get('track')) } catch { on = false }
}

/** Whether this page draws the test course (never on production). */
export function trackOn(): boolean {
  return on && previewHost()
}

/** For tests. */
export function setTrackForTest(v: boolean): void {
  on = v
}
