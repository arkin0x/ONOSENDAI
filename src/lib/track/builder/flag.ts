/**
 * flag.ts - the track builder's switch: `?trackbuilder=1` on a preview build or localhost (lib/blueprint/devGrant.ts
 * previewHost: never the production host, in any build), as `?track=1` and `?undertow=1` are (owner, 2027-01-01: "it
 * doesn't have to be a live feature, we can just run it locally with a flag"). Read once when the page loads and kept
 * for that page only. With it on, the course is the track you build (lib/track/stack.ts), not the test courses.
 */

import { previewHost } from '../../blueprint/devGrant'

let on = false
if (typeof window !== 'undefined') {
  try {
    const v = new URLSearchParams(location.search).get('trackbuilder')
    on = previewHost() && (v === '1' || v === 'on')
  } catch { on = false }
}

/** Whether this page has the track builder (never on production). */
export const trackBuilderOn = (): boolean => on && previewHost()

/** For tests. */
export function setTrackBuilderForTest(v: boolean): void {
  on = v
}
