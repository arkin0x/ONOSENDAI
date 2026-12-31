/**
 * craftMarks.ts - things made that leave no mark of their own anywhere else, kept per identity on this device with when
 * each was first made: for the milestone ladder (store/useLadder.ts), whose triggers read only state the client keeps.
 *
 * The Missile Battery (DECK-0010 §8.13) is the first: its prize is 400 missiles, `{ tool: 'missile', count: 400 }`,
 * which the inventory counts as missiles like any other compile's, so nothing else says the battery itself was built.
 * Its prize taken (lib/blueprint/smashRun.ts takeToy) marks it here, `missile_battery`.
 *
 * A shard made in the workshop is the second (`shard`, lib/ladder/worldFacts.ts SHARD_MARK): the workshop's library is
 * the browser's, not an identity's, and saving sends nothing, so an edit growing a shard into a real shape marks it for
 * the identity on screen (store/shardMark.ts).
 *
 * KEPT PER IDENTITY IN INDEXEDDB through lib/kvStore.ts (`onosendai:craft-marks:<pubkey>`, in its MOVED_PREFIXES), read
 * synchronously from memory; never deleted. A mark keeps its first time. Your other devices get them in your private
 * player record (store/playerSync.ts, sealed to you).
 */

import { kvGet, kvSet } from '../lib/kvStore'

export const CRAFT_MARKS_PREFIX = 'onosendai:craft-marks:'
/** The Missile Battery's mark. */
export const MISSILE_BATTERY_MARK = 'missile_battery'

const listeners = new Set<() => void>()

/** Every mark of `owner`, by name, with when it was first made (unix seconds). */
export function craftMarks(owner: string): Record<string, number> {
  if (!owner) return {}
  try {
    const v = JSON.parse(kvGet(CRAFT_MARKS_PREFIX + owner) ?? 'null') as unknown
    if (!v || typeof v !== 'object') return {}
    const out: Record<string, number> = {}
    for (const [k, t] of Object.entries(v as Record<string, unknown>)) if (typeof t === 'number' && Number.isFinite(t) && t > 0) out[k] = Math.floor(t)
    return out
  } catch { return {} }
}

/** `owner` made `item` now: kept with its first time. */
export function noteCraft(owner: string, item: string, at: number = Math.floor(Date.now() / 1000)): void {
  if (!owner) return
  const had = craftMarks(owner)
  if (had[item] !== undefined) return
  try { kvSet(CRAFT_MARKS_PREFIX + owner, JSON.stringify({ ...had, [item]: at })) } catch { /* refused: not kept */ }
  for (const fn of [...listeners]) { try { fn() } catch { /* a listener's own trouble */ } }
}

/** Marks another device of `owner`'s made (the player record): each by its earliest time. */
export function adoptCraftMarks(owner: string, other: Readonly<Record<string, number>>): void {
  if (!owner) return
  const had = craftMarks(owner)
  const next = { ...had }
  let fresh = false
  for (const [k, t] of Object.entries(other)) if (next[k] === undefined || t < next[k]) { next[k] = t; fresh = true }
  if (!fresh) return
  try { kvSet(CRAFT_MARKS_PREFIX + owner, JSON.stringify(next)) } catch { return }
  for (const fn of [...listeners]) { try { fn() } catch { /* a listener's own trouble */ } }
}

/** Hear every new mark. Returns how to stop. */
export function onCraftMarks(fn: () => void): () => void {
  listeners.add(fn)
  return () => { listeners.delete(fn) }
}
