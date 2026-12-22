/**
 * one.ts - a crafted material on its own: the loose piece you hold, that floats as a prize, and that its blueprint
 * pictures. The same shape one placed alone in the open has (build.ts).
 */

import { clearTable } from '../../terrain/blocks'
import { buildCraft, type CraftPiece } from './build'
import { crafted, fieldOf } from './cells'
import { FLOATS } from './kit'

const pieces = new Map<number, CraftPiece>()

/** The loose piece of a material, its cell from 0 to 1 on each axis; null for any other block. Made once. */
export function onePiece(id: number): CraftPiece | null {
  if (!crafted(id)) return null
  let p = pieces.get(id)
  if (!p) pieces.set(id, p = buildCraft(fieldOf(1, [0, 0, 0], (x, y, z) => (x === 0 && y === 0 && z === 0 ? id : 0)), clearTable())!)
  return p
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
