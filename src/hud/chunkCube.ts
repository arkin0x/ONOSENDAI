/**
 * chunkCube.ts - a side x side x side block of chunks drawn as cubes seen from above at an angle, one shape for every
 * picture of it: ULTRASURVEY's cluster on the HUD (hud/UltraHud.tsx) and the ULTRASURVEY report's cubes
 * (terrain/UltraReport.tsx). Each cube is its cell (store/useSeatUtility.ts cellIndex: x, then y, then z), its three
 * faces seen (top, +x, +z) as SVG points, and they come back to front, so later ones draw over earlier ones.
 *
 * Two views. The HUD's cluster is isometric, as it has always been. The report's is turned and tipped off the cube's
 * diagonal (REPORT_VIEW): seen isometric, the chunk in a far corner sits exactly behind the middle one and the near
 * corner, so a FIND's small picture could not say which of the three it is. Turned 21 degrees and tipped 34, every one
 * of the 27 stands apart.
 */

const COS = 0.866, SIN = 0.5

/** A view other than the isometric: turned `yaw` degrees about the up axis, tipped `pitch` degrees down. */
export interface CubeView { yaw: number; pitch: number }

/** The report's view: every one of the 27 cells apart on the page (lib/terrain/ultraReport.ts). */
export const REPORT_VIEW: CubeView = { yaw: 21, pitch: 34 }

type Project = (x: number, y: number, z: number) => [number, number]
type Depth = (x: number, y: number, z: number) => number

/** A view's projection to the page (y down) and its depth (larger is nearer). Isometric when no view is given. */
function projection(view?: CubeView): { at: Project; depth: Depth } {
  if (!view) return { at: (x, y, z) => [(x - z) * COS, (x + z) * SIN - y], depth: (x, y, z) => x + y + z }
  const t = (view.yaw * Math.PI) / 180, f = (view.pitch * Math.PI) / 180
  const ct = Math.cos(t), st = Math.sin(t), cf = Math.cos(f), sf = Math.sin(f)
  return {
    at: (x, y, z) => [x * ct - z * st, x * st * sf - y * cf + z * ct * sf],
    depth: (x, y, z) => x * st * cf + y * sf + z * ct * cf,
  }
}

/** A cube: its cell, its shell (how many axes from the middle), its faces (top, +x, +z). */
export interface ChunkCube { i: number; shell: number; faces: string[] }

/** The cubes of a side x side x side block, each side `u` and `step` apart, back to front, centred on the middle one. */
export function cubesOf(side: number, u = 14, step = 19, view?: CubeView): ChunkCube[] {
  const { at, depth } = projection(view)
  const p = (x: number, y: number, z: number): string => at(x, y, z).map((n) => n.toFixed(2)).join(',')
  const r = Math.floor(side / 2)
  const out: Array<ChunkCube & { depth: number }> = []
  for (let a = -r; a <= r; a++) for (let b = -r; b <= r; b++) for (let c = -r; c <= r; c++) {
    const x = a * step - u / 2, y = b * step - u / 2, z = c * step - u / 2
    const faces = [
      [p(x, y + u, z), p(x + u, y + u, z), p(x + u, y + u, z + u), p(x, y + u, z + u)].join(' '),
      [p(x + u, y, z), p(x + u, y + u, z), p(x + u, y + u, z + u), p(x + u, y, z + u)].join(' '),
      [p(x, y, z + u), p(x + u, y, z + u), p(x + u, y + u, z + u), p(x, y + u, z + u)].join(' '),
    ]
    out.push({ i: ((a + r) * side + (b + r)) * side + (c + r), shell: Math.abs(a) + Math.abs(b) + Math.abs(c), faces, depth: depth(a, b, c) })
  }
  return out.sort((p, q) => p.depth - q.depth)
}

/** The SVG viewBox that holds such a block exactly, with `pad` round it. */
export function cubesBox(side: number, u = 14, step = 19, pad = 2, view?: CubeView): string {
  const { at } = projection(view)
  const e = Math.floor(side / 2) * step + u / 2
  const xs: number[] = [], ys: number[] = []
  for (const x of [-e, e]) for (const y of [-e, e]) for (const z of [-e, e]) { const [px, py] = at(x, y, z); xs.push(px); ys.push(py) }
  const x0 = Math.min(...xs) - pad, y0 = Math.min(...ys) - pad
  return `${x0.toFixed(2)} ${y0.toFixed(2)} ${(Math.max(...xs) + pad - x0).toFixed(2)} ${(Math.max(...ys) + pad - y0).toFixed(2)}`
}
