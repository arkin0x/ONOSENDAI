/**
 * materialPictures.ts - the two flat looks of a material: its picture for the hotbar, the bag, the cards and the
 * blueprint's lists (PIECE_PICTURES: the real piece, drawn by scripts/material-pictures.mjs from the piece itself and
 * kept in piecePictures.gen.ts; clear behind, so each place stands it on the material's tint, materialTints.ts, or on
 * its own ground), and its tile (TILES), which only the few places that draw every block as a cube still show. In the
 * world a material has a shape of its own (craft/build.ts).
 *
 * TILES: the block's 16 by 16 tile in the terrain atlas (lib/terrain/tiles.ts), plain metal in straight lines, no grain.
 */

import { PIECE_PICTURES } from './piecePictures.gen'

type Px = [number, number, number, number]
type Rgb = readonly [number, number, number]

/** A material's picture as a data URL, or null for a block that has none. */
export function materialPicture(id: number): string | null {
  return PIECE_PICTURES[id] ?? null
}

const flat = (c: Rgb, k = 1, glow = 0): Px => [Math.min(255, c[0] * k), Math.min(255, c[1] * k), Math.min(255, c[2] * k), glow]
/** How far a pixel is from the tile's edge: 0 on it. */
const inset = (x: number, y: number): number => Math.min(x, y, 15 - x, 15 - y)

/** A Well Core's tile: a black heart, a lit violet ring round it, violet-black beyond. */
function wellTile(x: number, y: number): Px {
  const d = Math.hypot(x - 7.5, y - 7.5)
  return d < 3.2 ? flat([4, 2, 8]) : d < 4.6 ? flat([200, 160, 255], 1, 0.9) : flat([22, 11, 42])
}

/** A Well's tile: a steel plate with its corners cut, a blue Coil bezel and the violet glow of its vent in the middle. */
function wellItemTile(x: number, y: number): Px {
  const d = Math.hypot(x - 7.5, y - 7.5), corner = Math.min(x, 15 - x) + Math.min(y, 15 - y)
  if (corner < 3) return flat([30, 52, 86], 1, 0.2)
  return d < 2.2 ? flat([4, 2, 8]) : d < 3.6 ? flat([170, 110, 255], 1, 0.9) : d < 4.8 ? flat([36, 58, 140], 1, 0.2) : flat([200, 206, 216])
}

const TILES: Readonly<Record<number, (x: number, y: number) => Px>> = {
  64: (x) => (x === 9 ? flat([14, 17, 21]) : x < 9 ? flat([74, 83, 94]) : flat([104, 114, 126])),
  // A mirror's bands: sky over a dark horizon over ground.
  65: (_x, y) => (y < 8 ? flat([150 + y * 12, 180 + y * 9, 206 + y * 6]) : y === 8 ? flat([72, 88, 104]) : flat([120 + (y - 8) * 14, 136 + (y - 8) * 13, 150 + (y - 8) * 12])),
  66: (x, y) => (inset(x, y) === 0 ? flat([143, 182, 230]) : flat([14, 30, 58])),
  67: (x, y) => (inset(x, y) < 2 || x === 7 || x === 8 || y === 7 || y === 8 ? flat([150, 162, 174]) : flat([26, 31, 37])),
  68: (_x, y) => (y % 5 === 2 ? flat([79, 128, 255], 1, 0.3) : y % 5 === 0 ? flat([12, 18, 40]) : flat([30, 52, 120])),
  69: (x, y) => { const d = inset(x, y); return d >= 6 ? flat([255, 206, 150], 1, 1) : d >= 4 ? flat([255, 106, 31], 1, 0.8) : d === 3 ? flat([20, 14, 12]) : flat([58, 50, 48]) },
  70: (x, y) => (inset(x, y) >= 3 ? flat([255, 190, 80], 1, 0.9) : inset(x, y) === 2 ? flat([20, 15, 8]) : flat([66, 58, 46])),
  // Fine needles brushed one way: slanted hairlines of mint on deep green.
  71: (x, y) => ((x + 2 * y) % 5 === 0 ? flat([70, 190, 140]) : (x + 2 * y) % 5 === 1 ? flat([4, 40, 24]) : flat([6, 78, 46])),
  // The Well Cores: a black heart in a lit violet ring, on violet-black.
  ...Object.fromEntries([72, 73, 74, 75, 76, 77].map((id) => [id, wellTile])),
  // The Wells: a steel plate, corners cut, its violet vent.
  ...Object.fromEntries([78, 79, 80, 81, 82, 83].map((id) => [id, wellItemTile])),
}

/** A material's tile, row by row, or null: lit from the top left, a bevel on every edge. */
export function materialTile(id: number): Px[] | null {
  const at = TILES[id]
  if (!at) return null
  return Array.from({ length: 256 }, (_, i) => {
    const x = i % 16, y = i >> 4
    const [r, g, b, e] = at(x, y)
    const k = e > 0.5 ? 1 : y === 15 || x === 15 ? 0.6 : y === 0 || x === 0 ? 1.35 : 1
    return flat([r, g, b], k, e)
  })
}
