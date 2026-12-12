/**
 * flareClock.ts - how long a beacon flare has left to burn, as mm:ss (owner,
 * 2026-12-11: "it might be nice to have a small 10:00 countdown timer in the
 * flare notification").
 *
 * Worked from the event's own created_at plus FLARE_LIFE_S (its expiration,
 * as every reader holds it), never from when this device heard of it, so
 * every device shows the same time. Pure.
 */

import { FLARE_LIFE_S } from './flareEvent'

/** Whole seconds left at `nowMs` for a flare expiring at `expiresAt` (unix s): FLARE_LIFE_S at most, 0 at least. */
export function secondsLeftOf(expiresAt: number, nowMs: number): number {
  return Math.max(0, Math.min(FLARE_LIFE_S, Math.ceil(expiresAt - nowMs / 1000)))
}

/** Seconds as m:ss: 600 is 10:00, 59 is 0:59, 0 is 0:00. */
export function mmss(s: number): string {
  const t = Math.max(0, Math.floor(s))
  return `${Math.floor(t / 60)}:${String(t % 60).padStart(2, '0')}`
}

/** What a flare's countdown reads at `nowMs`. */
export function flareClock(expiresAt: number, nowMs: number): string {
  return mmss(secondsLeftOf(expiresAt, nowMs))
}
