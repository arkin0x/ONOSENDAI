/**
 * wildClock.ts - the clock wild gravity wells move by (lib/wildWells; owner, 2026-12-25): the world clock, Unix ms,
 * the device's corrected by the relay's time as every moving object's is (lib/worldClock.ts). A module of its own,
 * with no store in it, so the walk (store/walkFluid.ts) and the scene can both read it; a test sets its own.
 */

import { worldNow } from '../lib/worldClock'

export const wildClock = { now: (): number => worldNow() * 1000 }

/** For tests: the clock as given (null: the world clock again). */
export function setWildClockForTest(now: (() => number) | null): void {
  wildClock.now = now ?? ((): number => worldNow() * 1000)
}
