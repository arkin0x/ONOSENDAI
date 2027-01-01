/**
 * solid.ts - what of a crafted cell stops a walker: boxes that match the drawn piece (build.ts), so a thin plate has no
 * invisible block round it and a wall of them has no gap. A box is [x0, y0, z0, x1, y1, z1] from the cell's middle.
 */

import { Cells, CHROME, COIL, CONNECT, GLASS, HULL, isWellCell, isWellItemCell, LENS, MOSS, STRUT, THRUSTER, WELL_LO } from './cells'
import { AX, add, axisOf, neg, sub, type V } from './kit'
import { PLATE_HALF, sideHalf, THRUSTER_TOP, WELL_HOUSING, wellHeart } from './build'

export type SolidBox = [number, number, number, number, number, number]

const FULL: SolidBox = [-0.5, -0.5, -0.5, 0.5, 0.5, 0.5]
const box = (lo: V, hi: V): SolidBox => [lo[0], lo[1], lo[2], hi[0], hi[1], hi[2]]
/** A box standing on the face toward -d, `h` high along d, `w` either way across. */
function standing(d: V, h: number, w: number, from = -0.5): SolidBox {
  const a = axisOf(d), lo: V = [-w, -w, -w], hi: V = [w, w, w]
  lo[a] = d[a] > 0 ? from : -(from + h); hi[a] = d[a] > 0 ? from + h : -from
  return box(lo, hi)
}
/** A bar along axis a the whole of the cell, `w` across and from y0 to y1 (`w` both ways where it stands upright). */
function bar(a: number, w: number, y0: number, y1: number): SolidBox {
  return a === 1 ? [-w, -0.5, -w, w, 0.5, w] : a === 0 ? [-0.5, y0, -w, 0.5, y1, w] : [-w, y0, -0.5, w, y1, 0.5]
}
/** A sheet square to axis t, from h0 to h1 along it, the whole of the cell the other ways unless half of one is asked for: from `core` past the middle out to the side d. */
function sheet(t: number, h0: number, h1: number, d?: V, core = 0): SolidBox {
  const lo: V = [-0.5, -0.5, -0.5], hi: V = [0.5, 0.5, 0.5]
  lo[t] = h0; hi[t] = h1
  if (d) { const a = axisOf(d); if (d[a] > 0) lo[a] = -core; else hi[a] = core }
  return box(lo, hi)
}

/** The boxes of the crafted cell at p. */
export function solidBoxes(g: Cells, p: V): SolidBox[] {
  const v = g.id(p)
  // A Well Core: its heart stops you; its points and rings are light (in either look: always a piece alone).
  if (isWellCell(v)) { const r = wellHeart(v - WELL_LO) + 0.04; return [[-r, -r, -r, r, r, r]] }
  // A Well: its housing stops you; its blades and rings are light (in either look: always a piece alone).
  if (isWellItemCell(v)) { const r = WELL_HOUSING + 0.02; return [[-r, -r, -r, r, r, r]] }
  // Blocks look: every material is a block, the Strut's cell too (owner's pick, 2026-12-31), so each stops you as a whole cell.
  if (!CONNECT.on) return v >= HULL && v <= MOSS ? [FULL] : []
  switch (v) {
    case HULL: case CHROME: {
      const c = g.clsOf(p)
      if (c.kind === 'alone') return [standing(neg(c.attach), v === HULL ? 0.19 : 0.2, 0.25)]
      if (c.kind === 'row') return [v === HULL ? (c.axis === 1 ? bar(1, 0.36, 0, 0) : bar(c.axis, 0.4, -0.5, -0.1)) : c.axis === 1 ? bar(1, 0.25, 0, 0) : bar(c.axis, 0.13, -0.5, 0.3)]
      const s = g.shapeOf(p)
      if (s.kind === 'slab') return [sheet(s.t, -sideHalf(g, p, s.t, -1), sideHalf(g, p, s.t, 1))]
      if (s.kind === 'joint') return s.arms.map((d) => sheet([0, 1, 2].find((q) => q !== axisOf(d) && q !== s.r)!, -PLATE_HALF, PLATE_HALF, d, PLATE_HALF))
      return [FULL]
    }
    case GLASS: {
      const a = g.paneAxis(p)
      if (a >= 0) return [sheet(a, -0.05, 0.05)]
      const ax = g.sameAxes(p, GLASS)
      if (ax.includes(0) && ax.includes(2)) {
        const x: V = g.id(add(p, AX[0])) === GLASS ? [1, 0, 0] : [-1, 0, 0], z: V = g.id(add(p, AX[2])) === GLASS ? [0, 0, 1] : [0, 0, -1]
        return [sheet(2, -0.05, 0.05, x, 0.05), sheet(0, -0.05, 0.05, z, 0.05)]
      }
      return [ax.length === 1 ? bar(ax[0], 0.28, -0.47, 0.09) : bar(1, 0.25, 0, 0)]
    }
    case STRUT: {
      const out: SolidBox[] = [[-0.1, -0.1, -0.1, 0.1, 0.1, 0.1]], arms = g.arms(p)
      if (!arms.length) return [bar(1, 0.08, 0, 0)]
      for (const d of arms) { const a = axisOf(d), lo: V = [-0.06, -0.06, -0.06], hi: V = [0.06, 0.06, 0.06]; if (d[a] > 0) hi[a] = 0.5; else lo[a] = -0.5; out.push(box(lo, hi)) }
      return out
    }
    case COIL: return [bar(g.coilAxis(p), 0.17, -0.17, 0.17)]
    case THRUSTER: { const d = g.fires(p); return [standing(d, 0.5 + THRUSTER_TOP, 0.5), standing(d, 0.12, 0.4, THRUSTER_TOP)] }
    case LENS: {
      const { ways, thru } = g.shines(p), n = ways[0], a = axisOf(n)
      if (thru) return [sheet(a, -PLATE_HALF, PLATE_HALF)]
      if (g.flush(p, n)) return [FULL]
      const r = g.longest(p, LENS)
      if (r >= 0 && r !== a) {
        const b = standing(n, 0.1, 0.17)
        if (g.solid(sub(p, AX[r]))) b[r] = -0.5
        if (g.solid(add(p, AX[r]))) b[r + 3] = 0.5
        return [b]
      }
      return [standing(n, 0.2, 0.2)]
    }
    // A sheet of it fills its cells; one alone is a low burr on what it leans on.
    case MOSS: { const d = g.mossAlone(p); return [d ? standing(neg(d), 0.2, 0.3) : FULL] }
  }
  return []
}
