/**
 * raycast.ts - which block a look or a tap points at, and which face.
 *
 * A voxel walk along the ray (Amanatides and Woo, 1987): cell to cell, never
 * missing a corner, up to `max` blocks. In the TERRAIN view's frame, a block
 * at integer cell (i, j, k) spanning [i - 0.5, i + 0.5]. The face is the one
 * the ray came in through, as the cell beside it that a placed block fills.
 */

import { EMPTY, liquid } from './blocks'

export interface RayHit {
  /** The block hit. */
  cell: [number, number, number]
  /** The face's outward direction, one axis: where a placed block goes is cell + normal. */
  normal: [number, number, number]
  distance: number
}

/**
 * The first cell along the ray for which `solid` is true, within `max` blocks, or null.
 *
 * `fromInside` is what a ray that starts inside a block does: 'hit' (the
 * default, the cursor's) takes that block at distance 0; 'skip' (the blocks
 * that hide a shard, scene/TerrainLayer.tsx blockOcclusion) walks on out of
 * it and takes the first block after open space, since a block's faces are
 * drawn on the outside only and from within a mass of them nothing is seen.
 */
export function raycast(
  origin: readonly [number, number, number],
  dir: readonly [number, number, number],
  max: number,
  solid: (i: number, j: number, k: number) => boolean,
  fromInside: 'hit' | 'skip' = 'hit',
): RayHit | null {
  const len = Math.hypot(dir[0], dir[1], dir[2])
  if (!(len > 0)) return null
  const d = [dir[0] / len, dir[1] / len, dir[2] / len]
  // Shifted half a block, so a cell is [n, n + 1) and its index is a floor.
  const p = [origin[0] + 0.5, origin[1] + 0.5, origin[2] + 0.5]
  const c = [Math.floor(p[0]), Math.floor(p[1]), Math.floor(p[2])]
  const step = [0, 0, 0], tMax = [Infinity, Infinity, Infinity], tDelta = [Infinity, Infinity, Infinity]
  for (let a = 0; a < 3; a++) {
    if (d[a] > 0) { step[a] = 1; tMax[a] = (c[a] + 1 - p[a]) / d[a]; tDelta[a] = 1 / d[a] }
    else if (d[a] < 0) { step[a] = -1; tMax[a] = (p[a] - c[a]) / -d[a]; tDelta[a] = 1 / -d[a] }
  }
  let normal: [number, number, number] = [0, 0, 0]
  let t = 0
  // Starting inside a block: that block, with no face to place on (or, skipping, every block until open space).
  let inside = solid(c[0], c[1], c[2])
  if (inside && fromInside === 'hit') return { cell: [c[0], c[1], c[2]], normal, distance: 0 }
  // Enough steps to cross `max` blocks on the longest diagonal, and never fewer than the cursor's 64.
  const steps = Math.max(64, Math.ceil(3 * max) + 3)
  for (let n = 0; n < steps; n++) {
    const a = tMax[0] < tMax[1] ? (tMax[0] < tMax[2] ? 0 : 2) : (tMax[1] < tMax[2] ? 1 : 2)
    t = tMax[a]
    if (t > max) return null
    c[a] += step[a]
    tMax[a] += tDelta[a]
    normal = [0, 0, 0]
    normal[a] = -step[a]
    const here = solid(c[0], c[1], c[2])
    if (here && !inside) return { cell: [c[0], c[1], c[2]], normal, distance: t }
    if (!here) inside = false
  }
  return null
}

/**
 * How far along the ray the first cell `solid` is true for lies, up to `max` when there is none: raycast's walk and its
 * very distances ('hit'), for what only needs the distance and asks many times a frame (scene/followRoom.ts). Plain
 * numbers all the way through, so nothing is made.
 */
export function openLength(
  ox: number, oy: number, oz: number, dx: number, dy: number, dz: number, max: number,
  solid: (i: number, j: number, k: number) => boolean,
): number {
  const len = Math.hypot(dx, dy, dz)
  if (!(len > 0)) return max
  const ux = dx / len, uy = dy / len, uz = dz / len
  const px = ox + 0.5, py = oy + 0.5, pz = oz + 0.5
  let i = Math.floor(px), j = Math.floor(py), k = Math.floor(pz)
  if (solid(i, j, k)) return 0
  const si = Math.sign(ux), sj = Math.sign(uy), sk = Math.sign(uz)
  let tx = si > 0 ? (i + 1 - px) / ux : si < 0 ? (px - i) / -ux : Infinity
  let ty = sj > 0 ? (j + 1 - py) / uy : sj < 0 ? (py - j) / -uy : Infinity
  let tz = sk > 0 ? (k + 1 - pz) / uz : sk < 0 ? (pz - k) / -uz : Infinity
  const ex = si === 0 ? Infinity : Math.abs(1 / ux), ey = sj === 0 ? Infinity : Math.abs(1 / uy), ez = sk === 0 ? Infinity : Math.abs(1 / uz)
  for (;;) {
    let t: number
    if (tx < ty && tx < tz) { t = tx; i += si; tx += ex } else if (ty < tz && !(tx < ty)) { t = ty; j += sj; ty += ey } else { t = tz; k += sk; tz += ez }
    if (!(t <= max)) return max
    if (solid(i, j, k)) return t
  }
}

/**
 * What the cursor's ray stops at (owner, 2026-11-28: "I still can't pick up
 * tide water"): every block, a liquid included, so Tidewater and Magmaflow
 * can be aimed at, mined and carried like any other. A liquid is walked
 * through (blocks.ts solid), which is WALK's business, not the aim's.
 *
 * Except the liquid the eye is in: from inside a pool the ray passes through
 * cells of that same liquid (it would otherwise always take the cell you swim
 * in) and stops at the first other block past them, a different liquid
 * included (Magmaflow beside the Tidewater you are in), until it reaches open
 * space; any liquid after that is aimed at again. `fromOpen` is a ray that
 * starts in open space whatever its first cell holds (blockOcclusion's, cast
 * from where it enters the blocks, the eye outside them). One predicate per
 * cast: it remembers the eye's liquid and whether the ray has left it, and
 * raycast asks the cells in order, the eye's first.
 */
export function aimTest(blockAt: (i: number, j: number, k: number) => number, fromOpen = false): (i: number, j: number, k: number) => boolean {
  let first = true
  let out = fromOpen
  let eye = EMPTY
  return (i, j, k) => {
    const id = blockAt(i, j, k)
    if (first) {
      first = false
      if (!out && liquid(id)) { eye = id; return false }
    }
    if (id === EMPTY) { out = true; return false }
    if (liquid(id)) return out || id !== eye
    return true
  }
}
