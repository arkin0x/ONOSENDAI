/**
 * chunkCube.ts - a side x side x side block of chunks drawn as cubes seen from above at an angle (isometric), one
 * shape for every picture of it: ULTRASURVEY's cluster on the HUD (hud/UltraHud.tsx) and the ULTRASURVEY report's
 * cubes (terrain/UltraReport.tsx). Each cube is its cell (store/useSeatUtility.ts cellIndex: x, then y, then z), its
 * three faces seen (top, +x, +z) as SVG points, and they come back to front, so later ones draw over earlier ones.
 */

const COS = 0.866, SIN = 0.5

/** A point (x, y up, z) on the page. */
const pt = (x: number, y: number, z: number): string => `${((x - z) * COS).toFixed(2)},${((x + z) * SIN - y).toFixed(2)}`

/** One cube's three faces seen (top, +x, +z), corner at (x, y, z), side `u`. */
function faces(x: number, y: number, z: number, u: number): string[] {
  return [
    [pt(x, y + u, z), pt(x + u, y + u, z), pt(x + u, y + u, z + u), pt(x, y + u, z + u)].join(' '),
    [pt(x + u, y, z), pt(x + u, y + u, z), pt(x + u, y + u, z + u), pt(x + u, y, z + u)].join(' '),
    [pt(x, y, z + u), pt(x + u, y, z + u), pt(x + u, y + u, z + u), pt(x, y + u, z + u)].join(' '),
  ]
}

/** A cube: its cell, its shell (how many axes from the middle), its faces (top, +x, +z). */
export interface ChunkCube { i: number; shell: number; faces: string[] }

/** The cubes of a side x side x side block, each side `u` and `step` apart, back to front, centred on the middle one. */
export function cubesOf(side: number, u = 14, step = 19): ChunkCube[] {
  const r = Math.floor(side / 2)
  const out: Array<ChunkCube & { depth: number }> = []
  for (let a = -r; a <= r; a++) for (let b = -r; b <= r; b++) for (let c = -r; c <= r; c++) {
    const x = a * step - u / 2, y = b * step - u / 2, z = c * step - u / 2
    out.push({ i: ((a + r) * side + (b + r)) * side + (c + r), shell: Math.abs(a) + Math.abs(b) + Math.abs(c), faces: faces(x, y, z, u), depth: a + b + c })
  }
  return out.sort((p, q) => p.depth - q.depth)
}

/** The SVG viewBox that holds such a block exactly, with `pad` round it. */
export function cubesBox(side: number, u = 14, step = 19, pad = 2): string {
  const e = Math.floor(side / 2) * step + u / 2
  // Across, (x - z) cos: 2e each way. Up and down, (x + z) sin - y: 2e sin + e each way.
  const w = 2 * e * COS, h = 2 * e * SIN + e
  return `${(-w - pad).toFixed(2)} ${(-h - pad).toFixed(2)} ${(2 * w + 2 * pad).toFixed(2)} ${(2 * h + 2 * pad).toFixed(2)}`
}
