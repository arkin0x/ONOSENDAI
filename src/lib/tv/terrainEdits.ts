/**
 * terrainEdits.ts: what changes on screen when a TERRAIN layer reaches tape
 * time on Cyberspace TV, and what shows before it does (the TERRAIN plan,
 * step 6; the owner ruled A: a ghost until the burst).
 *
 * A layer is published in bursts (on leaving the chunk, after a pause, at so
 * many changes), so the tape knows when a burst went out, not when each
 * block was placed or mined. Until its publish is reached, the cells it
 * places show in the world as a GHOST: see-through blocks, so a builder at
 * work is seen building. When tape time reaches it, the BURST plays: the
 * blocks it placed drop into their cells (DROP_MS), and as they land the
 * blocks it took shatter (SHATTER_MS); a mined-out box the size of a Quarry
 * blast (BLAST_MIN cells or more within BLAST_SPAN on every axis) shatters
 * harder, with a flash.
 *
 * Which layers ghost: those published after tape time by no more than
 * GHOST_AHEAD_S (the reader's own look-back, lib/tv/terrainReader.ts
 * NB_LOOKBACK_S), every one the reader counts (its builder key valid, no
 * no-broadcast stretch, nobody muted), and only by an author a BUILDING beat
 * of theirs could show then (store/useTvTerrain.ts ghost rule, lib/tv/
 * director.ts mayShow: the tape has shown them, and no move of theirs left
 * off the tape since). Relays keep only an author's newest
 * layer per chunk, so a later layer holds all of that author's cells there,
 * the old with the new: that is the ghost's honest meaning, cells whose time
 * the tape cannot tell, and why it is only a ghost.
 *
 * Pure, and bounded: at most BURST_CELLS placed and removed cells in a
 * burst and GHOST_CELLS in a chunk's ghost, sampled evenly past that.
 */

import { idx } from '../terrain/coords'
import type { StackLayer } from '../terrain/blockLayer'
import { NB_LOOKBACK_S } from './terrainReader'

/** How long placed blocks take to drop into their cells, ms; the removed shatter as they land. */
export const DROP_MS = 450
/** How high above its cell a placed block starts, blocks. */
export const DROP_H = 2.5
/** How long the shatter flies, ms. */
export const SHATTER_MS = 900
/** A burst's last frame: the drop, then the shatter, ms. */
export const BURST_MS = DROP_MS + SHATTER_MS
/** Fragments each removed block breaks into. */
export const FRAGMENTS = 3
/** The most placed or removed cells one burst draws. */
export const BURST_CELLS = 256
/** The most cells one chunk's ghost draws. */
export const GHOST_CELLS = 512
/** How far after tape time a layer's cells ghost, seconds: the reader's own look-back. */
export const GHOST_AHEAD_S = NB_LOOKBACK_S
/** A mined-out box this big or bigger, within BLAST_SPAN cells on every axis, plays as a Quarry blast; so does PLUS_BLAST_MIN of them within a Quarry Charge+'s box. */
export const BLAST_MIN = 120
export const BLAST_SPAN = 9
export const PLUS_BLAST_MIN = 600
export const PLUS_BLAST_SPAN = 14

/** Cells as packed pairs: (cell index, block id), `count` of them. */
export interface CellList {
  cells: Int32Array
  count: number
}

/** A chunk's change, as the burst draws it. */
export interface BlockDiff {
  placed: CellList
  removed: CellList
  /** Every cell that changed, before sampling. */
  placedAll: number
  removedAll: number
  /** A mined-out box the size of a Quarry blast. */
  blast: boolean
}

/** At most `cap` of `n` items, evenly: the step between kept ones. */
function stride(n: number, cap: number): number {
  return n <= cap ? 1 : n / cap
}

/** Keep every `step`-th of a list of indices (evenly, at most `cap`) as packed pairs with their ids. */
function sample(list: number[], ids: ArrayLike<number>, cap: number): CellList {
  const step = stride(list.length, cap)
  const n = Math.min(list.length, cap)
  const cells = new Int32Array(n * 2)
  for (let k = 0; k < n; k++) {
    const c = list[Math.floor(k * step)]
    cells[2 * k] = c
    cells[2 * k + 1] = ids[c]
  }
  return { cells, count: n }
}

/**
 * What changed in a chunk between two stackings of its blocks: the cells
 * that became solid (placed, with their new block) and the ones that went
 * empty (removed, with the block they had). A block changed into another is
 * both. Liquids count as blocks.
 */
export function diffBlocks(before: Uint8Array, after: Uint8Array): BlockDiff {
  const placed: number[] = []
  const removed: number[] = []
  let x0 = 32, y0 = 32, z0 = 32, x1 = -1, y1 = -1, z1 = -1
  let cleared = 0
  for (let c = 0; c < before.length; c++) {
    const a = before[c], b = after[c]
    if (a === b) continue
    if (b !== 0) placed.push(c)
    if (a !== 0) {
      removed.push(c)
      if (b === 0) {
        cleared++
        const x = c & 31, z = (c >> 5) & 31, y = c >> 10
        if (x < x0) x0 = x
        if (x > x1) x1 = x
        if (y < y0) y0 = y
        if (y > y1) y1 = y
        if (z < z0) z0 = z
        if (z > z1) z1 = z
      }
    }
  }
  const within = (span: number): boolean => x1 - x0 < span && y1 - y0 < span && z1 - z0 < span
  const blast = (cleared >= BLAST_MIN && within(BLAST_SPAN)) || (cleared >= PLUS_BLAST_MIN && within(PLUS_BLAST_SPAN))
  return { placed: sample(placed, after, BURST_CELLS), removed: sample(removed, before, BURST_CELLS), placedAll: placed.length, removedAll: removed.length, blast }
}

/**
 * A chunk's ghost at tape time `t`: the cells that layers published in
 * (t, t + GHOST_AHEAD_S] place in `plane` where the blocks as of `t` (`now`)
 * hold something else, with the block each places (the latest such layer's,
 * when two place the same cell). Sampled to GHOST_CELLS.
 */
export function ghostCells(later: readonly StackLayer[], plane: 0 | 1, now: Uint8Array, t: number): CellList {
  const ids = new Int32Array(now.length)
  const list: number[] = []
  const soon = later.filter((l) => l.createdAt > t && l.createdAt <= t + GHOST_AHEAD_S).sort((a, b) => a.createdAt - b.createdAt)
  for (const l of soon) {
    const p = l.planes.find((q) => q.plane === plane)
    if (!p) continue
    for (const c of p.changed) {
      const v = p.values[c]
      if (v <= 0 || v > 255 || now[c] === v) continue
      if (ids[c] === 0) list.push(c)
      ids[c] = v
    }
  }
  return sample(list, ids, GHOST_CELLS)
}

/** The cell index of local (x, y, z) (lib/terrain/coords.ts idx), and back. */
export function cellOf(x: number, y: number, z: number): number {
  return idx(x, y, z)
}
export function cellXyz(c: number, out: [number, number, number]): [number, number, number] {
  out[0] = c & 31
  out[1] = c >> 10
  out[2] = (c >> 5) & 31
  return out
}
