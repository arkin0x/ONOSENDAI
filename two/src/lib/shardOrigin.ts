/**
 * shardOrigin.ts - a shard's `origin` field (DECK-0003 §1.21): which point of
 * the gibson it is hidden at its origin is drawn at.
 *
 * The owner's go, 2026-11-30: the corner origin is ADDITIVE. Moving every
 * shard's origin from its gibson's centre to its low corner would have moved
 * every object already hidden, in every reader at once, and readers we do
 * not control would have drawn old and new objects in different places. So
 * the payload says which rule it was built for:
 *
 * - absent, or any value but the exact word "corner": the gibson's centre,
 *   cut half a gibson outside its region's walls, exactly where every shard
 *   was drawn before the field existed. Old shards never move.
 * - "corner": the gibson's low corner in Cyberspace's axes, (x, y, z)
 *   (space.ts shardOriginPoint), cut at its region's walls. A shard built on
 *   whole units then lines up with the blocks.
 *
 * Read forgiving, never a rejection: the field only says where a shape is
 * drawn, never what shape it is. sno-core carries a field it does not know in
 * `extra`, through every edit, so an older editor keeps the word as found.
 *
 * Only an object hidden at a coordinate reads it: a shard, a chest's or a
 * door's look. A placed object (a part) ignores it, as it ignores `up` and
 * `spin`: its parent's placement says where its origin goes. An avatar and a
 * key's model ignore it too: an avatar's origin is on the ground, and a
 * model is placed by its centre (DECK-0004 §2.5).
 *
 * The workshop writes "corner" on a new shard by default (LINE UP WITH
 * BLOCKS, on), keeps whatever an existing shard says, and lets its author
 * switch it.
 */

import type { ShardModel } from 'sno-core/shards'

/** The payload field (DECK-0003 §1.21). */
export const ORIGIN_FIELD = 'origin'

/** The one word the field has today. */
export const ORIGIN_CORNER = 'corner'

/** The raw field, top level first, for a sno-core that has learned the field and lifted it out of `extra` (as walkConstrain.ts reads `constrain`). */
function rawOrigin(s: Pick<ShardModel, 'extra'>): unknown {
  const top = (s as { origin?: unknown }).origin
  return top !== undefined ? top : s.extra?.[ORIGIN_FIELD]
}

/**
 * Whether a shard's origin is drawn at its gibson's low corner: only when
 * its payload says exactly "corner". Absent, null, "Corner", "centre", a
 * number, an array, a word a later revision may add: the centre, as before.
 */
export function originIsCorner(s: Pick<ShardModel, 'extra'> | null | undefined): boolean {
  return !!s && rawOrigin(s) === ORIGIN_CORNER
}

/**
 * `s` with its origin at the corner (`corner` true: the field written as
 * "corner") or at the centre (false: the field taken away, which is what
 * every reader reads as the centre). The same object when it already says
 * so, so an untouched shard stays untouched. Turning the corner off drops
 * whatever the field held, a word a later revision may add included, since
 * the author has just chosen the centre; a field a later sno-core lifts to
 * the top level is cleared there too, and the corner is written in `extra`.
 */
export function withOrigin<T extends ShardModel>(s: T, corner: boolean): T {
  const top = (s as { origin?: unknown }).origin
  const raw = s.extra?.[ORIGIN_FIELD]
  // Already so: the corner read as the corner (top level or `extra`), or the centre with the field in neither place.
  if (corner ? rawOrigin(s) === ORIGIN_CORNER : top === undefined && raw === undefined) return s
  // A top-level field goes too (review of #988, L5): read first (rawOrigin), it would outvote what is written here.
  const { extra, origin: _lifted, ...rest } = s as T & { origin?: unknown }
  void _lifted
  const kept: Array<[string, unknown]> = extra ? Object.entries(extra).filter(([k]) => k !== ORIGIN_FIELD) : []
  if (corner) kept.push([ORIGIN_FIELD, ORIGIN_CORNER])
  return (kept.length ? { ...rest, extra: Object.fromEntries(kept) } : rest) as T
}
