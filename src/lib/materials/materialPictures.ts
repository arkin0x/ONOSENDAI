/**
 * materialPictures.ts - the two flat looks of a material, and nothing else: PLACEHOLDERS, to be swapped for the
 * designer's (ideation/materials-lab/). Replace a line of PICTURES to change what the hotbar, the bag, cards and the
 * blueprint grid show; replace a line of TILES to change the block in the world.
 *
 * PICTURES: a small square picture, drawn as lines and shapes (SVG) so it is sharp at any size. All seven share one
 * frame, a near-black square with a lighter edge on the top and left; each has one bold mark in one colour, and looks
 * the same from every side.
 *
 * TILES: the block's 16 by 16 tile in the terrain atlas (lib/terrain/tiles.ts), plain metal in straight lines, no grain.
 */

type Px = [number, number, number, number]
type Rgb = readonly [number, number, number]

const PICTURES: Readonly<Record<number, string>> = {
  // Hullplate: two panels split by one diagonal seam.
  64: '<path d="M5 5H20L11 28H5Z" fill="#56606b"/><path d="M23 5H28V28H14Z" fill="#8f9aa6"/>',
  // Chromeblade: a bright square, one white streak across it.
  65: '<path d="M5 5H28V28H5Z" fill="#b4c8d8"/><path d="M5 5H15L5 17Z" fill="#8fb4d0"/><path d="M20 5H27L12 28H5Z" fill="#fff"/>',
  // Darkglass: an empty dark square, a thin bright frame, a corner glint.
  66: '<path d="M6 6H27V27H6Z" fill="#0a1830" stroke="#9cc2f0" stroke-width="2"/><path d="M9.5 9.5H16L9.5 16Z" fill="#dcecff"/>',
  // Strut: an X of two bars.
  67: '<path d="M6.5 6.5 26.5 26.5M26.5 6.5 6.5 26.5" stroke="#a9b5c1" stroke-width="4"/>',
  // Coil: three level bars.
  68: '<path d="M5 8H28M5 16.5H28M5 25H28" stroke="#3f74ff" stroke-width="5"/>',
  // Thruster: a ring, its centre hot.
  69: '<circle cx="16.5" cy="16.5" r="9.5" fill="none" stroke="#ff6a1f" stroke-width="4"/><circle cx="16.5" cy="16.5" r="3.6" fill="#ffe6c4"/>',
  // Lens: a small diamond.
  70: '<path d="M16.5 6 27 16.5 16.5 27 6 16.5Z" fill="#ffb52e"/><path d="M16.5 6 27 16.5H6Z" fill="#ffd98c"/>',
}

const FRAME = '<path d="M0 0H32V32H0Z" fill="#0a0d12"/><path d="M1 32V1H32" fill="none" stroke="#5a6777" stroke-width="2"/>'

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
