/**
 * splitMenu.ts - what a seat's cluster buttons share (owner, 2026-12-28): WEAPON (store/useSeatWeapon.ts) and UTILITY
 * (store/useSeatUtility.ts) each split where they stand when tapped, their holds fading in in their place, and a tap
 * anywhere else folds them back, never while one of their holds is held.
 */

/** The class every split hold carries: a tap on one never folds anything. */
export const SPLIT_HOLD_CLASS = 'terrain-act--split'

/** Whether a tap (pointerdown) on `target` folds an open split back: not on a split hold, and nothing of it held. */
export function tapFolds(target: EventTarget | null, held: boolean): boolean {
  if (held) return false
  const el = target as { closest?: (s: string) => unknown } | null
  return !(el && typeof el.closest === 'function' && el.closest(`.${SPLIT_HOLD_CLASS}`))
}
