/**
 * materialPictures.ts - the two flat looks of a material: the hotbar's, the bag's, the cards' and the blueprint grid's
 * (PICTURES, the designer's, 2026-12-22), and its tile (TILES), which only the few places that draw every block as a
 * cube still show. In the world a material has a shape of its own (craft/build.ts).
 *
 * PICTURES: a small square picture, drawn as lines and shapes (SVG) so it is sharp at any size. All seven share one
 * frame, a near-black square with a lighter edge on the top and left; each has one bold mark in one colour, and looks
 * the same from every side.
 *
 * TILES: the block's 16 by 16 tile in the terrain atlas (lib/terrain/tiles.ts), plain metal in straight lines, no grain.
 */

type Px = [number, number, number, number]
type Rgb = readonly [number, number, number]

/** A straight blend between two corners of the 32 square, by its name. */
const blend = (name: string, x1: number, y1: number, x2: number, y2: number, stops: ReadonlyArray<readonly [number, string]>): string =>
  `<linearGradient id="${name}" gradientUnits="userSpaceOnUse" x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}">${stops.map(([t, c]) => `<stop offset="${t}" stop-color="${c}"/>`).join('')}</linearGradient>`

const PICTURES: Readonly<Record<number, string>> = {
  // Hullplate: two panels split by one diagonal seam, a bright chamfer along the cut.
  64: blend('a', 4.5, 4.5, 21.1, 27.5, [[0, '#7d858f'], [1, '#4f565f']]) + blend('b', 21.1, 4.5, 27.5, 27.5, [[0, '#2b3037'], [1, '#1a1d22']]) +
    '<path d="M4.5 4.5H19.4L9.1 27.5H4.5Z" fill="url(#a)"/><path d="M22.9 4.5H27.5V27.5H12.6Z" fill="url(#b)"/><path d="M19.4 4.5 9.1 27.5" stroke="#c3cad3" stroke-width="1.2"/>',
  // Chromeblade: a bright mirror square with one white streak across it.
  65: blend('a', 4.5, 4.5, 27.5, 27.5, [[0, '#f6faff'], [0.45, '#a9c3dc'], [0.55, '#dcecff'], [1, '#8ea6bf']]) +
    '<path d="M4.5 4.5H27.5V27.5H4.5Z" fill="url(#a)"/><path d="M4.5 17.8 17.8 4.5H23.8L4.5 23.8Z" fill="#fff"/>',
  // Darkglass: an empty blue-black square in a thin bright frame, a glint in one corner.
  66: blend('a', 4.5, 4.5, 27.5, 27.5, [[0, '#14244a'], [1, '#070c1c']]) +
    '<path d="M5.3 5.3H26.7V26.7H5.3Z" fill="url(#a)" stroke="#7fa6e6" stroke-width="1.6"/><path d="M25.9 6.1V13.9L18.1 6.1Z" fill="#d9e8ff"/>',
  // Strut: an X of two bars, a bright stud where they cross.
  67: '<path d="M4.5 4.5 27.5 27.5M27.5 4.5 4.5 27.5" stroke="#aab3bf" stroke-width="3.8"/><path d="M16 11.8 20.2 16 16 20.2 11.8 16Z" fill="#eef1f5"/>',
  // Coil: three level bars.
  68: [8.3, 16, 23.7].map((y, i) => blend(`c${i}`, 4.5, y - 2.1, 4.5, y + 2.1, [[0, '#9fc0f2'], [1, '#3f69b8']]) + `<path d="M4.5 ${y - 2.1}H27.5V${y + 2.1}H4.5Z" fill="url(#c${i})"/>`).join(''),
  // Thruster: a ring with a hot centre.
  69: '<radialGradient id="a"><stop offset="0" stop-color="#fff6e0"/><stop offset=".6" stop-color="#ffb04a"/><stop offset="1" stop-color="#ff6a1a"/></radialGradient>' +
    '<circle cx="16" cy="16" r="9.3" fill="none" stroke="#ff6a1a" stroke-width="3.2"/><circle cx="16" cy="16" r="4.5" fill="url(#a)"/>',
  // Lens: a small bright diamond in its own glow.
  70: '<radialGradient id="a"><stop offset="0" stop-color="#ffaa28" stop-opacity=".5"/><stop offset="1" stop-color="#ffaa28" stop-opacity="0"/></radialGradient>' +
    '<circle cx="16" cy="16" r="13.4" fill="url(#a)"/><path d="M16 9.6 22.4 16 16 22.4 9.6 16Z" fill="#ffb32e"/><path d="M16 13.1 18.9 16 16 18.9 13.1 16Z" fill="#fff1c9"/>',
}

const FRAME = '<path d="M0 0H32V32H0Z" fill="#0a0c10"/><path d="M0 32V0H32V1.6H1.6V32Z" fill="#39414c"/><path d="M32 0V32H0V30.4H30.4V0Z" fill="#000"/>'

const urls = new Map<number, string>()

/** A material's picture as a data URL, or null for a block that has none. */
export function materialPicture(id: number): string | null {
  const mark = PICTURES[id]
  if (!mark) return null
  let url = urls.get(id)
  if (!url) urls.set(id, url = `data:image/svg+xml;base64,${btoa(`<svg xmlns="http://www.w3.org/2000/svg" width="128" height="128" viewBox="0 0 32 32">${FRAME}${mark}</svg>`)}`)
  return url
}

const flat = (c: Rgb, k = 1, glow = 0): Px => [Math.min(255, c[0] * k), Math.min(255, c[1] * k), Math.min(255, c[2] * k), glow]
/** How far a pixel is from the tile's edge: 0 on it. */
const inset = (x: number, y: number): number => Math.min(x, y, 15 - x, 15 - y)

const TILES: Readonly<Record<number, (x: number, y: number) => Px>> = {
  64: (x) => (x === 9 ? flat([14, 17, 21]) : x < 9 ? flat([74, 83, 94]) : flat([104, 114, 126])),
  // A mirror's bands: sky over a dark horizon over ground.
  65: (_x, y) => (y < 8 ? flat([150 + y * 12, 180 + y * 9, 206 + y * 6]) : y === 8 ? flat([72, 88, 104]) : flat([120 + (y - 8) * 14, 136 + (y - 8) * 13, 150 + (y - 8) * 12])),
  66: (x, y) => (inset(x, y) === 0 ? flat([143, 182, 230]) : flat([14, 30, 58])),
  67: (x, y) => (inset(x, y) < 2 || x === 7 || x === 8 || y === 7 || y === 8 ? flat([150, 162, 174]) : flat([26, 31, 37])),
  68: (_x, y) => (y % 5 === 2 ? flat([79, 128, 255], 1, 0.3) : y % 5 === 0 ? flat([12, 18, 40]) : flat([30, 52, 120])),
  69: (x, y) => { const d = inset(x, y); return d >= 6 ? flat([255, 206, 150], 1, 1) : d >= 4 ? flat([255, 106, 31], 1, 0.8) : d === 3 ? flat([20, 14, 12]) : flat([58, 50, 48]) },
  70: (x, y) => (inset(x, y) >= 3 ? flat([255, 190, 80], 1, 0.9) : inset(x, y) === 2 ? flat([20, 15, 8]) : flat([66, 58, 46])),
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
