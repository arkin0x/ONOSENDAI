/**
 * lookCentre.ts - where the camera looks, as a second centre for your field
 * (owner, 2026-12-03: "if I rotate a very zoomed out view, I can see the
 * back of a chunk where blocks aren't loaded. Should we dynamically load
 * chunks where the camera is looking instead of just where the player is?").
 *
 * The field holds the chunks round your head (store/useTerrain.ts DRAW_RING)
 * and its blocks drop out at the edge of them (terrain/terrainMaterial.ts
 * EDGE_NEAR to EDGE_FAR). A third-person camera (VIEW, HOP, BUILD, zoomed
 * out) can look somewhere else: the cursor (VIEW's, where you aim: HOP
 * HERE goes there) when it is out of your chunk, else the orbit's target. When
 * that is LOOK_FAR_CHUNKS chunks or more from your head's chunk, it becomes
 * the look centre: the chunks round it with blocks to draw are held too
 * (nearest it first, made and meshed in the blocks worker after the ones
 * round you), and the edge is measured from the nearer of the two centres, so the blocks
 * round what you look at draw fully and the edge forms at the edge of both.
 * It is let go once the target is back in your head's chunk (one chunk of
 * give, so a target on a chunk line never flickers it on and off), and
 * always in first-person WALK, where the camera is your eye. It is taken, or
 * moved to another chunk, only once the target has rested in that chunk for
 * LOOK_REST_MS: a hop's glide (the camera's target sliding up to 300 cells
 * behind your head, which has already landed) or a fast fly of the view
 * loads nothing along the way.
 *
 * They load from the device, never the relay (owner, 2026-12-03: "chunks
 * should load from memory, not relays ... or rather, from disk"): the ground
 * from the generator, your own blocks from the device, and others' layers
 * from what this page holds or the device kept of them (store/terrainShare.ts
 * drawLook). A chunk the device never kept shows only that; others' builds
 * there come once the chunks round you reach it, or a subscription already
 * open brings them.
 *
 * Claims, SURVEY and DEVELOP never read it: they act on your own chunk.
 */

import type { Position } from '../lib/space'

/** The look centre is taken once the target's chunk is this many chunks from your head's (Chebyshev), or more. */
export const LOOK_FAR_CHUNKS = 2
/** And let go once it is back within this many (your head's own chunk). */
export const LOOK_NEAR_CHUNKS = 0
/**
 * How many chunks out from the look centre's chunk are held, on each axis: the
 * ring your head has (terrain/fieldRing.ts fieldRing), so the edge band sits as
 * far out round it. This is the old ring of two; lookRing and lookKeeps take
 * the device's.
 */
export const LOOK_RING = 2
/**
 * The most chunks held for the look centre beyond those round your head: the
 * whole ring round it. Fewer would leave chunks inside the edge band round
 * the look centre unloaded, and the hard faces of the ones held would show
 * there (the owner's very complaint). Only chunks with blocks to draw are
 * held (surveyed by you, or others' layers): in most of cyberspace a handful.
 */
export const LOOK_MAX_CHUNKS = (2 * LOOK_RING + 1) ** 3 - 1
/** LOOK_MAX_CHUNKS for a ring of `ring` chunks. */
export const lookMaxChunks = (ring: number): number => (2 * ring + 1) ** 3 - 1
/** How long the camera's target rests in a chunk before the look centre is taken there or moves there (ms). */
export const LOOK_REST_MS = 400
/** A chunk held for the look centre is let go once the centre has been elsewhere this long (ms) and it is more than one chunk past the ring round it. */
export const LOOK_LINGER_MS = 30_000
/** Held past the ring round the look centre by this many chunks before it can go (the give on the way out). */
export const LOOK_KEEP_CHUNKS = 1
/**
 * Never more chunks held for the look centre than this, lingering ones
 * included (the longest unwanted go first): a whole ring and a few dozen
 * more, so flying the view far keeps memory bounded.
 */
export const LOOK_KEPT_MAX = LOOK_MAX_CHUNKS + 36
/** LOOK_KEPT_MAX for a ring of `ring` chunks. */
export const lookKeptMax = (ring: number): number => lookMaxChunks(ring) + 36

/** Chebyshev distance between the chunks holding two places, in chunks. */
export function chunksApart(a: Position, b: Position): number {
  const d = (u: bigint, v: bigint): bigint => { const x = (u >> 5n) - (v >> 5n); return x < 0n ? -x : x }
  const m = [d(a.x, b.x), d(a.y, b.y), d(a.z, b.z)].reduce((p, q) => (q > p ? q : p), 0n)
  return m > 1_000_000n ? 1_000_000 : Number(m)
}

interface Centre { at: Position; plane: number }

let centre: Centre | null = null
/** A chunk the target moved into, waiting LOOK_REST_MS before the centre goes there (or comes or goes). */
let pending: { at: Position; plane: number; since: number; next: boolean } | null = null

/**
 * What the scene sees this frame: the camera's target as a gibson (null in
 * first-person WALK, with no field drawn, or with no orbit), your head, your
 * plane and the time (ms). Takes or lets go the look centre (LOOK_FAR_CHUNKS,
 * LOOK_NEAR_CHUNKS), once the target has rested LOOK_REST_MS where it is
 * (let go at once with no target), and moves it with the target within its
 * chunk. True when the chunk it is in changed, or it came or went: the field
 * and the reads follow it then.
 */
export function noteLook(target: Position | null, head: Position, plane: number, now: number): boolean {
  const was = centre
  if (!target) {
    pending = null
    centre = null
    return was !== null
  }
  const apart = chunksApart(target, head)
  const wants = apart >= LOOK_FAR_CHUNKS || (was !== null && was.plane === plane && apart > LOOK_NEAR_CHUNKS)
  // Within the chunk it is in: it follows the target there (the edge is measured from the target's own gibson).
  if (was && wants && was.plane === plane && chunksApart(was.at, target) === 0) {
    pending = null
    if (was.at !== target) centre = { at: target, plane }
    return false
  }
  // Nothing to change (none wanted, none held).
  if (!was && !wants) { pending = null; return false }
  // Another chunk, or coming or going: once the target has rested there.
  if (!pending || pending.plane !== plane || pending.next !== wants || chunksApart(pending.at, target) !== 0) {
    pending = { at: target, plane, since: now, next: wants }
    return false
  }
  pending.at = target
  if (now - pending.since < LOOK_REST_MS) return false
  pending = null
  centre = wants ? { at: target, plane } : null
  return true
}

/** Whether a change of the look centre waits on the target's rest (the scene asks noteLook again though nothing moved). */
export function lookPending(): boolean {
  return pending !== null
}

/** Whether the cursor leads where you look (VIEW's cursor, what HOP HERE goes to): once it is out of your head's chunk; else the orbit's target does. */
export function cursorLeads(cursor: Position | null, head: Position): boolean {
  return cursor !== null && chunksApart(cursor, head) > 0
}

/** The look centre in `plane`, or null (none, or another plane's). The gibson the target is in; its chunk is the middle of the ring held round it. */
export function lookCentre(plane: number): Position | null {
  return centre && centre.plane === plane ? centre.at : null
}

/** A chunk's offset in the field (chunks from its origin). */
export type ChunkOff = readonly [number, number, number]

/** Chebyshev distance between two chunk offsets, in chunks. */
export const offApart = (a: ChunkOff, b: ChunkOff): number => Math.max(Math.abs(a[0] - b[0]), Math.abs(a[1] - b[1]), Math.abs(a[2] - b[2]))

/**
 * The chunks to hold for the look centre: those within LOOK_RING of its chunk
 * `lc` that are not already round your head's chunk `hc` (within `headRing`)
 * and that `has` says have blocks to draw (surveyed by you, or others'
 * layers), nearest `lc` first, lookMaxChunks(ring) at most. `ring` is the
 * look centre's own (the device's, terrain/fieldRing.ts; LOOK_RING if not given).
 */
export function lookRing(lc: ChunkOff, hc: ChunkOff, headRing: number, has: (off: ChunkOff) => boolean, ring: number = LOOK_RING): Array<[number, number, number]> {
  const near: Array<{ off: [number, number, number]; d: number }> = []
  for (let cy = -ring; cy <= ring; cy++) for (let cz = -ring; cz <= ring; cz++) for (let cx = -ring; cx <= ring; cx++) {
    const off: [number, number, number] = [lc[0] + cx, lc[1] + cy, lc[2] + cz]
    if (offApart(off, hc) <= headRing || !has(off)) continue
    // By ring, then straight-line within it: the nearest built first, the same on every side.
    near.push({ off, d: offApart(off, lc) + (cx * cx + cy * cy + cz * cz) / 100 })
  }
  near.sort((a, b) => a.d - b.d)
  return near.slice(0, lookMaxChunks(ring)).map((n) => n.off)
}

/** A chunk held for the look centre: when it was last wanted (ms) and where it is. */
export interface LookHeld { at: number; off: ChunkOff }

/**
 * Which chunks held for the look centre stay though not wanted now (the give
 * on the way out): within `ring` + LOOK_KEEP_CHUNKS of the look centre's
 * chunk `lc`, or wanted less than LOOK_LINGER_MS ago; never more than
 * lookKeptMax(ring) held in all, the longest unwanted going first. The rest are
 * taken out of `held` (let go). `wanted` are the keys wanted now.
 */
export function lookKeeps(held: Map<string, LookHeld>, wanted: ReadonlySet<string>, lc: ChunkOff | null, now: number, ring: number = LOOK_RING): Set<string> {
  const keep = new Set<string>()
  const max = lookKeptMax(ring)
  for (const [key, h] of held) {
    if (wanted.has(key)) continue
    if ((lc !== null && offApart(h.off, lc) <= ring + LOOK_KEEP_CHUNKS) || now - h.at < LOOK_LINGER_MS) keep.add(key)
    else held.delete(key)
  }
  if (held.size > max) {
    const old = [...keep].sort((a, b) => held.get(a)!.at - held.get(b)!.at)
    for (const key of old) {
      if (held.size <= max) break
      held.delete(key)
      keep.delete(key)
    }
  }
  return keep
}

/** No look centre (the field gone from the scene, and tests): true when there was one. */
export function resetLook(): boolean {
  const had = centre !== null
  centre = null
  pending = null
  return had
}
