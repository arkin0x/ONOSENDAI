/**
 * switch.ts - the test course's switch: `?track=1` on a preview build or localhost (lib/blueprint/devGrant.ts
 * previewHost: never the production host, in any build), the same gate as `?ship=1` (lib/ships/shipGrant.ts). Read
 * from the address when the page loads and kept for that page only: nothing is stored, so a reload without it is the
 * game as it was (owner, 2026-12-30; coordinator's call: LOCAL ONLY, TRACK-KIT-BRIEF.md "A test course to ride").
 */

import { previewHost } from '../blueprint/devGrant'
import { undertowOn } from '../ships/undertow/flag'
import { trackBuilderOn } from './builder/flag'

let on = false
let braidIn = false
let startOn: string | null = null

/** Whether a `track` query value asks for the course. */
export const trackAsked = (value: string | null): boolean => value === '1' || value === 'on'

if (typeof window !== 'undefined') {
  try {
    const q = new URLSearchParams(location.search)
    // UNDERTOW's preview (`?undertow=1`) lays its own course, THE TIDEWAY (lib/track/hoverKit.ts), with or without `track`.
    // The track builder's (`?trackbuilder=1`, lib/track/builder/flag.ts): the track you build is the course.
    on = previewHost() && (trackAsked(q.get('track')) || undertowOn() || trackBuilderOn())
    braidIn = q.get('braid') === 'in'
    startOn = q.get('course')
  } catch { on = false }
}

/** The Glassworks with THE BRAID (INSIDE) swapped in for the outside one: `&braid=in` (the same length, the same ends). */
export function trackBraidInside(): boolean {
  return braidIn
}

/**
 * Which course of the stack starts under you: `&course=glassworks` (the level above THE MERIDIAN) or `&course=gauntlet`
 * (the level below); anything else, THE MERIDIAN. Only where the stack is laid: all three are there either way.
 * UNDERTOW's preview: `&course=wrackline` (the level over THE TIDEWAY), otherwise THE TIDEWAY.
 */
export function trackStartCourse(): string {
  if (undertowOn()) return startOn === 'wrackline' ? 'wrackline' : 'tideway'
  return startOn === 'glassworks' || startOn === 'gauntlet' ? startOn : 'meridian'
}

/** Whether this page draws the test course (never on production). */
export function trackOn(): boolean {
  return on && previewHost()
}

/** For tests. */
export function setTrackForTest(v: boolean): void {
  on = v
}
