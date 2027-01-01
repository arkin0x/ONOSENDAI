/**
 * boost.ts - a BOOST strip's push (hovercraft-2026-12-31/TRACK-KIT.md section 2: "about 2 s of free ACCEL"), for any
 * craft riding a course: crossing a boost strip on the road, the ride runs as if ACCEL were held for BOOST.seconds,
 * up to BOOST.over past the craft's own top speed, whatever the craft. LOCAL ONLY, with the course (lib/track/switch.ts).
 */

import type { Stack } from './stack'

/** The push, tunable: how long it lasts after the strip, and how far past the craft's top it may carry you, g/s. */
export const BOOST = { seconds: 2, over: 32 }

let left = 0

/** This frame's boost on the ride: seconds of it left (0: none). Refilled while on a boost strip's road. */
export function boostStep(c: Stack, piece: number, onRoad: boolean, dt: number): number {
  if (onRoad && c.placed[piece]?.def.strip === 'boost') left = BOOST.seconds
  else left = Math.max(0, left - Math.max(0, Math.min(0.25, dt)))
  return left
}

/** A new ride starts with none. */
export function boostReset(): void {
  left = 0
}
