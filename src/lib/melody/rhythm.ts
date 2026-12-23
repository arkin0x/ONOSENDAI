/**
 * rhythm.ts: the time between a melody's notes, as its maker played them: how the place plays them back.
 *
 * It is no part of the lock (lib/melody/format.ts): any rhythm opens it. It lies inside what is sealed to the lock,
 * beside a chest's contents or a door's secret, so only somebody who has the notes can read it:
 *
 *   ["rhythm", 320, 320, 480, 0, ... ]   always 15 whole numbers, ms from each note to the next, 0 past the last
 *
 * Every melody lock is sealed with one, even steps where nothing better is known, and it always takes the same room
 * (rhythmText), so how large the sealed text is says nothing of it. A reader that does not know it skips it, as any
 * entry it cannot read. None, or a damaged one: even steps.
 */

import { MAX_NOTES } from './format'

export const RHYTHM = 'rhythm'
const VALUES = MAX_NOTES - 1
/** A note's length when no rhythm was kept, and the bounds a kept one is played within: a long think is not a rest. */
export const EVEN_MS = 300
export const MIN_GAP_MS = 90
export const MAX_GAP_MS = 1200
/** The longest one ever is, as text. */
const ROOM = JSON.stringify([RHYTHM, ...new Array<number>(VALUES).fill(MAX_GAP_MS)]).length

/** How much longer a sealed list is with one in it, bytes: itself and the comma before it (rhythmText). */
export const RHYTHM_BYTES = ROOM + 1

export const isRhythm = (e: unknown): boolean => Array.isArray(e) && e[0] === RHYTHM
const bounded = (ms: number): number => Math.round(Math.min(MAX_GAP_MS, Math.max(MIN_GAP_MS, ms)))

/** The entry for a melody of `count` notes with these times between them; even steps when there are not that many. */
export function rhythmEntry(count: number, gaps?: readonly number[] | null): [string, ...number[]] {
  const known = gaps && gaps.length === count - 1 && gaps.every(Number.isFinite)
  return [RHYTHM, ...Array.from({ length: VALUES }, (_, i) => (i >= count - 1 ? 0 : known ? bounded(gaps[i]) : EVEN_MS))]
}

/** A sealed list with its rhythm last, as text: spaces after it, which mean nothing in JSON, bring it to the same size whatever the numbers. */
export function rhythmText(entries: readonly unknown[], entry: readonly unknown[]): string {
  return JSON.stringify([...entries, entry]) + ' '.repeat(Math.max(0, ROOM - JSON.stringify(entry).length))
}

/** The times between a melody's `count` notes in an opened list, or null: none there, more than one, or not as it should be. */
export function rhythmIn(list: unknown, count: number): number[] | null {
  if (!Array.isArray(list)) return null
  const found = list.filter(isRhythm) as unknown[][]
  if (found.length !== 1 || found[0].length !== VALUES + 1) return null
  const all = found[0].slice(1)
  if (!all.every((v): v is number => typeof v === 'number' && Number.isInteger(v) && v >= 0 && v < 60_000)) return null
  const gaps = all.slice(0, count - 1)
  return gaps.length === count - 1 && gaps.every((g) => g > 0) ? gaps.map(bounded) : null
}
