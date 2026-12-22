/**
 * one.ts - a crafted material on its own: the loose piece you hold, that floats as a prize, and that its blueprint
 * pictures. The same shape one placed alone in the open has (build.ts).
 */

import { clearTable } from '../../terrain/blocks'
import { buildCraft, type CraftPiece } from './build'
import { crafted, fieldOf, RUN_REACH } from './cells'
import { AX, FLOATS } from './kit'

const pieces = new Map<number, CraftPiece>()
/** A build no limit applies to: one cell's, and those round it. */
const built = (p: CraftPiece | 'blocks' | null): CraftPiece | null => (p === 'blocks' ? null : p)

/** The loose piece of a material, its cell from 0 to 1 on each axis; null for any other block. Made once. */
export function onePiece(id: number): CraftPiece | null {
  if (!crafted(id)) return null
  let p = pieces.get(id)
  if (!p) pieces.set(id, p = built(buildCraft(fieldOf(1, [0, 0, 0], (x, y, z) => (x === 0 && y === 0 && z === 0 ? id : 0)), clearTable()))!)
  return p
}

/** The cells whose pieces can reach into the one at `r`: a piece begins at its low end, but the point at a row's far end, up to 2.2 blocks long, is its last cell's. */
const reaches = (r: number) => (p: readonly number[]): boolean => p[0] <= r + 2 && p[1] <= r + 2 && p[2] <= r + 2

/**
 * What a material would look like in a cell, joined to what is round it, for the placing ghost: the pieces, and where
 * the cell's low corner is in them. `blockAt` reads the blocks by their offset from the cell, and `at` is the cell's
 * place modulo 256. Beside another crafted block a piece may begin in one of them, so theirs are made too and the
 * caller shows only the cell (`whole` false); alone, it is all its own (`whole` true).
 */
export function pieceAt(id: number, at: readonly [number, number, number], blockAt: (x: number, y: number, z: number) => number, see: Uint8Array): { piece: CraftPiece | null; corner: number; whole: boolean } {
  const whole = !AX.some((d) => crafted(blockAt(d[0], d[1], d[2])) || crafted(blockAt(-d[0], -d[1], -d[2])))
  const r = whole ? 0 : RUN_REACH
  const place = at.map((v) => (v - r) & 255) as [number, number, number]
  return { piece: built(buildCraft(fieldOf(2 * r + 1, place, (x, y, z) => (x === r && y === r && z === r ? id : blockAt(x - r, y - r, z - r))), see, reaches(r))), corner: r, whole }
}

/** The middle of a piece's box and every corner of it, for framing it. */
export function pieceCorners(p: CraftPiece): { centre: [number, number, number]; corners: Array<[number, number, number]> } {
  const corners: Array<[number, number, number]> = [], lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity]
  for (const f of [p.solid.floats, p.glass.floats]) for (let i = 0; i < f.length; i += FLOATS) {
    corners.push([f[i], f[i + 1], f[i + 2]])
    for (let a = 0; a < 3; a++) { lo[a] = Math.min(lo[a], f[i + a]); hi[a] = Math.max(hi[a], f[i + a]) }
  }
  return { centre: [0, 1, 2].map((a) => (lo[a] + hi[a]) / 2) as [number, number, number], corners }
}
