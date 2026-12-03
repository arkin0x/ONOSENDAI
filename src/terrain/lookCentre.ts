/**
 * lookCentre.ts - where the camera looks, as a second centre for your field
 * (owner, 2026-12-03: "if I rotate a very zoomed out view, I can see the
 * back of a chunk where blocks aren't loaded. Should we dynamically load
 * chunks where the camera is looking instead of just where the player is?").
 *
 * The field holds the chunks round your head (store/useTerrain.ts DRAW_RING)
 * and its blocks drop out at the edge of them (terrain/terrainMaterial.ts
 * EDGE_NEAR to EDGE_FAR). A third-person camera (VIEW, HOP, BUILD, zoomed
 * out) can look somewhere else: the orbit's target, the VIEW cursor. When
 * that is LOOK_FAR_CHUNKS chunks or more from your head's chunk, it becomes
 * the look centre: the chunks round it are held too (a few at most,
 * LOOK_MAX_CHUNKS, nearest it first), others' layers there are read from the
 * relay (LOOK_READ_GAP_MS apart at most) or drawn from the device's copy,
 * and the edge is measured from the nearer of the two centres, so the blocks
 * round what you look at draw fully and the edge forms at the edge of both.
 * It is let go once the target is back in your head's chunk (one chunk of
 * give, so a target on a chunk line never flickers it on and off), and
 * always in first-person WALK, where the camera is your eye.
 *
 * Claims, SURVEY and DEVELOP never read it: they act on your own chunk.
 */

import type { Position } from '../lib/space'

/** The look centre is taken once the target's chunk is this many chunks from your head's (Chebyshev), or more. */
export const LOOK_FAR_CHUNKS = 2
/** And let go once it is back within this many (your head's own chunk). */
export const LOOK_NEAR_CHUNKS = 0
/** How many chunks out from the look centre's chunk are held, on each axis: the ring your head has (store/useTerrain.ts DRAW_RING), so the edge band sits as far out round it. */
export const LOOK_RING = 2
/** The most chunks held for the look centre beyond those round your head: the surveyed and others' chunks nearest it first. */
export const LOOK_MAX_CHUNKS = 48
/** A chunk held for the look centre is let go once the centre has been elsewhere this long (ms) and it is more than one chunk past the ring round it. */
export const LOOK_LINGER_MS = 30_000
/** Held past the ring round the look centre by this many chunks before it can go (the give on the way out). */
export const LOOK_KEEP_CHUNKS = 1
/** Never more chunks held for the look centre than this, lingering ones included (the longest unwanted go first). */
export const LOOK_KEPT_MAX = 2 * LOOK_MAX_CHUNKS
/** Others' layers round the look centre are asked of the relay at most this often (ms); the device's copy draws them at once. */
export const LOOK_READ_GAP_MS = 6_000

/** Chebyshev distance between the chunks holding two places, in chunks. */
export function chunksApart(a: Position, b: Position): number {
  const d = (u: bigint, v: bigint): bigint => { const x = (u >> 5n) - (v >> 5n); return x < 0n ? -x : x }
  const m = [d(a.x, b.x), d(a.y, b.y), d(a.z, b.z)].reduce((p, q) => (q > p ? q : p), 0n)
  return m > 1_000_000n ? 1_000_000 : Number(m)
}

interface Centre { at: Position; plane: number }

let centre: Centre | null = null

/**
 * What the scene sees this frame: the camera's target as a gibson (null in
 * first-person WALK, with no field drawn, or with no orbit), your head and
 * your plane. Takes or lets go the look centre (LOOK_FAR_CHUNKS,
 * LOOK_NEAR_CHUNKS) and moves it with the target. True when the chunk it is
 * in changed, or it came or went: the field and the reads follow it then.
 */
export function noteLook(target: Position | null, head: Position, plane: number): boolean {
  const was = centre
  let next: Centre | null = null
  if (target) {
    const apart = chunksApart(target, head)
    if (apart >= LOOK_FAR_CHUNKS || (was && was.plane === plane && apart > LOOK_NEAR_CHUNKS)) next = { at: target, plane }
  }
  centre = next
  if (!was || !next) return was !== next
  return was.plane !== next.plane || chunksApart(was.at, next.at) !== 0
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
 * layers), nearest `lc` first, LOOK_MAX_CHUNKS at most.
 */
export function lookRing(lc: ChunkOff, hc: ChunkOff, headRing: number, has: (off: ChunkOff) => boolean): Array<[number, number, number]> {
  const near: Array<{ off: [number, number, number]; d: number }> = []
  for (let cy = -LOOK_RING; cy <= LOOK_RING; cy++) for (let cz = -LOOK_RING; cz <= LOOK_RING; cz++) for (let cx = -LOOK_RING; cx <= LOOK_RING; cx++) {
    const off: [number, number, number] = [lc[0] + cx, lc[1] + cy, lc[2] + cz]
    if (offApart(off, hc) <= headRing || !has(off)) continue
    near.push({ off, d: offApart(off, lc) })
  }
  near.sort((a, b) => a.d - b.d)
  return near.slice(0, LOOK_MAX_CHUNKS).map((n) => n.off)
}

/** A chunk held for the look centre: when it was last wanted (ms) and where it is. */
export interface LookHeld { at: number; off: ChunkOff }

/**
 * Which chunks held for the look centre stay though not wanted now (the give
 * on the way out): within LOOK_RING + LOOK_KEEP_CHUNKS of the look centre's
 * chunk `lc`, or wanted less than LOOK_LINGER_MS ago; never more than
 * LOOK_KEPT_MAX held in all, the longest unwanted going first. The rest are
 * taken out of `held` (let go). `wanted` are the keys wanted now.
 */
export function lookKeeps(held: Map<string, LookHeld>, wanted: ReadonlySet<string>, lc: ChunkOff | null, now: number): Set<string> {
  const keep = new Set<string>()
  for (const [key, h] of held) {
    if (wanted.has(key)) continue
    if ((lc !== null && offApart(h.off, lc) <= LOOK_RING + LOOK_KEEP_CHUNKS) || now - h.at < LOOK_LINGER_MS) keep.add(key)
    else held.delete(key)
  }
  if (held.size > LOOK_KEPT_MAX) {
    const old = [...keep].sort((a, b) => held.get(a)!.at - held.get(b)!.at)
    for (const key of old) {
      if (held.size <= LOOK_KEPT_MAX) break
      held.delete(key)
      keep.delete(key)
    }
  }
  return keep
}

/** For tests: no look centre. */
export function resetLook(): void {
  centre = null
}
