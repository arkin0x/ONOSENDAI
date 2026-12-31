/**
 * wellCore.test.ts - a gravity well's core as drawn (scene/wellCore.ts, scene/wellSurface.ts; owner, 2026-12-22: "the
 * speckles move much slower than you do walking, so it makes you feel like youre not moving ... we need some texture
 * when near the surface that shows how fast youre moving"): a mesh fine enough that what is drawn is what you stand on,
 * at any size; marks measured in gibsons on the ball, each inside its own cell of a lattice that is even all over; the
 * panels' seams, as fine and as true in gibsons wherever they run; none on a small core; and a shader that keeps to the phones' rules. That a mark passes exactly as fast as the walker
 * is measured on the drawn picture (scripts/well-surface-shots.mjs speed).
 */
import { describe, expect, it } from 'vitest'
import { Vector3 } from 'three'
import { CORE_MESH_STEPS, CORE_VERTEX, SUN_OWN, coreFragment, coreGeometry, coreMeshInset, coreQuads, latticeAt, surfaceAmount } from '../wellCore'
import { SUN_OUTER, SUN_ROUGH_DARK, SUN_ROUGH_HALO } from '../goldEnv'
import {
  GRAIN_JITTER, GRAIN_REACH, MARK_CELL, MARK_FADE, MARK_KEEP, PANEL_CELL, PANEL_CROSS, PANEL_CUT, PANEL_DIAMOND, PANEL_DIAMOND_SHARE, PANEL_FADE, PANEL_GLOW_ENDS, PANEL_GLOW_LINE,
  PANEL_GLOW_SHARE, PANEL_GROOVE, PANEL_INSET, PANEL_JOG, PANEL_JOG_AT, PANEL_LEAST, PANEL_LINE, PANEL_REACH, PANEL_SMALL, PANEL_TICKS, PANEL_TICK_REACH, PANEL_TICK_STEP, STAR_JITTER, STAR_REACH,
  STAR_SHARE, WELL_SURFACE, latticeOf,
} from '../wellSurface'
import { CORE_STEPS, coreRadiusOf } from '../../lib/gravityWell/wellRules'

const SIZES = [...CORE_STEPS.map(coreRadiusOf), 128]

describe('the mesh', () => {
  it('lies on the unit sphere, faces out everywhere, and is shared by every core of its step', () => {
    for (const rc of [1, 32]) {
      const g = coreGeometry(rc)
      expect(coreGeometry(rc)).toBe(g)
      const pos = g.getAttribute('position')
      const index = g.getIndex()!
      const n = coreQuads(rc)
      expect(pos.count).toBe(6 * (n + 1) * (n + 1))
      expect(pos.count).toBeLessThan(65536)
      expect(index.count).toBe(6 * n * n * 6)
      const a = new Vector3(), b = new Vector3(), c = new Vector3(), mid = new Vector3()
      for (let i = 0; i < pos.count; i++) expect(a.fromBufferAttribute(pos, i).length()).toBeCloseTo(1, 6)
      for (let t = 0; t < index.count; t += 3) {
        a.fromBufferAttribute(pos, index.getX(t)); b.fromBufferAttribute(pos, index.getX(t + 1)); c.fromBufferAttribute(pos, index.getX(t + 2))
        mid.copy(a).add(b).add(c)
        // Counter clockwise seen from outside: its normal points the way its middle does.
        expect(b.clone().sub(a).cross(c.clone().sub(a)).dot(mid)).toBeGreaterThan(0)
      }
    }
    expect(coreGeometry(3)).toBe(coreGeometry(8))
    expect(coreGeometry(1)).not.toBe(coreGeometry(4))
  })

  it('is never more than a hundredth of a gibson inside the ball you stand on, at 1 to 32 gibsons, and two hundredths at 128', () => {
    for (const rc of SIZES) {
      const g = coreGeometry(rc)
      const pos = g.getAttribute('position')
      const index = g.getIndex()!
      // The deepest point of a flat triangle is the middle of its longest side.
      let deepest = 1
      const a = new Vector3(), b = new Vector3()
      for (let t = 0; t < index.count; t += 3) for (let e = 0; e < 3; e++) {
        a.fromBufferAttribute(pos, index.getX(t + e)); b.fromBufferAttribute(pos, index.getX(t + ((e + 1) % 3)))
        deepest = Math.min(deepest, a.add(b).multiplyScalar(0.5).length())
      }
      const inset = (1 - deepest) * rc
      expect(inset).toBeLessThan(rc <= 32 ? 0.01 : 0.02)
      // Its own measure of itself is right (the mesh keeps single precision).
      expect(inset).toBeCloseTo(coreMeshInset(coreQuads(rc)) * rc, 4)
    }
    // The 40 by 20 ball it replaces was a fifth of a gibson inside a core of 32.
    expect((1 - Math.cos(Math.PI / 40) * Math.cos(Math.PI / 40)) * 32).toBeGreaterThan(0.19)
    expect(CORE_MESH_STEPS[CORE_MESH_STEPS.length - 1].upTo).toBe(Infinity)
  })
})

describe('the lattice the mesh carries', () => {
  it('is right at every corner, one face number to a triangle, and spread over a triangle is off by under a hundredth of a gibson and three thousandths of the measure', () => {
    // The largest core of each step of the mesh: where a triangle is widest in gibsons.
    for (const rc of [8, 32, 128]) {
      const g = coreGeometry(rc)
      const pos = g.getAttribute('position'), lat = g.getAttribute('lattice'), mea = g.getAttribute('measure')
      const index = g.getIndex()!
      expect(lat.count).toBe(pos.count)
      expect(mea.count).toBe(pos.count)
      const P = [new Vector3(), new Vector3(), new Vector3()], mid = new Vector3()
      let off = 0, offMeasure = 0, wrongFace = 0
      // Every fifth triangle (every thirteenth of the finest mesh): each face's corner, edge and middle are among them.
      const step = 3 * (index.count > 200000 ? 13 : 5)
      for (let t = 0; t < index.count; t += step) {
        const ids = [index.getX(t), index.getX(t + 1), index.getX(t + 2)]
        ids.forEach((id, k) => P[k].fromBufferAttribute(pos, id))
        const seed = lat.getZ(ids[0])
        const axis = Math.abs(seed) - 1, sign = Math.sign(seed)
        // One whole face number to a triangle, and the face is the one the triangle lies on.
        if (lat.getZ(ids[1]) !== seed || lat.getZ(ids[2]) !== seed || !Number.isInteger(seed) || axis < 0 || axis > 2) wrongFace++
        for (const p of P) if (!(sign * p.getComponent(Math.min(2, Math.max(0, axis))) > 0.57)) wrongFace++
        // Inside the triangle: its middle and the middle of each side, where a flat spread is furthest from the truth.
        for (const w of [[1 / 3, 1 / 3, 1 / 3], [0.5, 0.5, 0], [0, 0.5, 0.5], [0.5, 0, 0.5]]) {
          mid.set(0, 0, 0)
          let s = 0, u = 0
          const m = [0, 0, 0]
          ids.forEach((id, k) => { mid.addScaledVector(P[k], w[k]); s += lat.getX(id) * w[k]; u += lat.getY(id) * w[k]; m[0] += mea.getX(id) * w[k]; m[1] += mea.getY(id) * w[k]; m[2] += mea.getZ(id) * w[k] })
          mid.normalize()
          const truth = latticeAt(mid.x, mid.y, mid.z, axis, sign)
          off = Math.max(off, Math.hypot(s - truth.s, u - truth.t) * (Math.PI / 4) * rc)
          offMeasure = Math.max(offMeasure, Math.abs(m[0] - truth.measure[0]), Math.abs(m[1] - truth.measure[1]), Math.abs(m[2] - truth.measure[2]) / (Math.PI / 2))
        }
      }
      expect(wrongFace, `core of ${rc}`).toBe(0)
      expect(off, `core of ${rc}`).toBeLessThan(0.01)
      expect(offMeasure, `core of ${rc}`).toBeLessThan(0.003)
    }
  })

  it('a core\'s counts are whole, at least 1, and its own: the shader is handed them, it does not work them out a pixel at a time', () => {
    for (const rc of SIZES) {
      const [r, marks, panels, share] = latticeOf(rc)
      expect(r).toBe(rc)
      for (const c of [marks, panels]) { expect(Number.isInteger(c)).toBe(true); expect(c).toBeGreaterThanOrEqual(1) }
      expect(share).toBe(rc <= PANEL_SMALL[0] ? 0 : rc >= PANEL_SMALL[1] ? 1 : share)
      expect(share).toBeGreaterThanOrEqual(0)
      expect(share).toBeLessThanOrEqual(1)
    }
    expect(latticeOf(32)[1]).toBe(Math.floor((32 * Math.PI) / 2 / MARK_CELL + 0.5))
    expect(latticeOf(32)[2]).toBe(Math.floor((32 * Math.PI) / 2 / PANEL_CELL + 0.5))
    expect(WELL_SURFACE).toContain('max(uLattice.y, 1.0)')
    expect(WELL_SURFACE).toContain('max(uLattice.z, 1.0)')
    expect(WELL_SURFACE).toContain('float seed = floor(vLattice.z + 0.5);')
    expect(WELL_SURFACE).not.toMatch(/floor\(rc/)
  })
})

/** The way out of the ball at a face's coordinates s, t (-1 to 1, even by angle), as latticeAt and coreGeometry both cut it. */
const way = (s: number, t: number): Vector3 => new Vector3(1, Math.tan((s * Math.PI) / 4), Math.tan((t * Math.PI) / 4)).normalize()

/** The least room, in gibsons, between a mark's middle and its cell's border, over every cell of a face and every place the jitter may set it. */
function leastRoom(rc: number, cell: number, jitter: number): number {
  const count = Math.max(1, Math.floor((rc * Math.PI) / 2 / cell + 0.5))
  let least = Infinity
  // By symmetry a quarter of the face is enough.
  for (let i = Math.floor(count / 2); i < count; i++) for (let j = Math.floor(count / 2); j < count; j++) {
    for (const ji of [-0.5, 0.5]) for (const jj of [-0.5, 0.5]) {
      const at = way(((i + 0.5 + ji * jitter) / count) * 2 - 1, ((j + 0.5 + jj * jitter) / count) * 2 - 1)
      for (let k = 0; k <= 16; k++) {
        const u = k / 16
        for (const [s, t] of [[i + u, j], [i + u, j + 1], [i, j + u], [i + 1, j + u]]) {
          least = Math.min(least, at.distanceTo(way((s / count) * 2 - 1, (t / count) * 2 - 1)) * rc)
        }
      }
    }
  }
  return least
}

/**
 * How far off the shader's flat measure of a step from a mark (the mesh's measure, wellCore latticeAt, and wsFlat) is from the true distance on the
 * ball, as a share of it, at most: steps of `reach` gibsons and half of it, every way round, from marks in the cells of
 * a face's corner, edge and middle.
 */
function flatError(rc: number, cell: number, jitter: number, reach: number): number {
  const count = Math.max(1, Math.floor((rc * Math.PI) / 2 / cell + 0.5))
  const size = (rc * Math.PI) / 2 / count
  let worst = 0
  const cells = count > 12 ? [0, 1, Math.floor(count / 2), count - 2, count - 1] : [...Array(count).keys()]
  for (const i of cells) for (const j of cells) for (const ji of [-0.5, 0.5]) for (const jj of [-0.5, 0.5]) {
    const ci = i + 0.5 + ji * jitter, cj = j + 0.5 + jj * jitter
    const at = way((ci / count) * 2 - 1, (cj / count) * 2 - 1)
    for (let e = 0; e < 32; e++) for (const k of [0.5, 1]) {
      const dx = (Math.cos((e / 16) * Math.PI) * reach * k) / size, dy = (Math.sin((e / 16) * Math.PI) * reach * k) / size
      const s = ((ci + dx) / count) * 2 - 1, t = ((cj + dy) / count) * 2 - 1
      if (Math.abs(s) > 1 || Math.abs(t) > 1) continue
      const truth = at.distanceTo(way(s, t)) * rc
      // The measure the mesh carries there (latticeAt) and wsFlat, as the shader has them.
      const p = way(s, t)
      const met = latticeAt(p.x, p.y, p.z, 0, 1).measure
      const q = Math.hypot(((met[2] * rc) / count) * (met[0] * dx + met[1] * dy), ((met[2] * rc) / count) * dy)
      worst = Math.max(worst, Math.abs(q / truth - 1))
    }
  }
  return worst
}

describe('the marks', () => {
  it('are measured truly: the flat measure a pixel takes of its place from a mark is the distance on the ball, to a fiftieth for a grain or star', () => {
    for (const rc of [2.5, 3, 4, 8, 16, 32, 64, 128]) {
      expect(flatError(rc, MARK_CELL, GRAIN_JITTER, STAR_REACH[1] * 1.06)).toBeLessThan(rc < 4 ? 0.02 : 0.013)
    }
    expect(flatError(32, MARK_CELL, GRAIN_JITTER, STAR_REACH[1] * 1.06)).toBeLessThan(0.002)
    // The lattice's coordinates are even by angle, as the mesh is cut.
    const at = way(0.3, -0.7)
    expect(latticeAt(at.x, at.y, at.z, 0, 1).s).toBeCloseTo(0.3, 9)
    expect(latticeAt(at.x, at.y, at.z, 0, 1).t).toBeCloseTo(-0.7, 9)
    // The shader's own: the measure it is handed, how wsFlat applies it, and the skips that lean on it.
    expect(WELL_SURFACE).toContain('vec3 met = vec3(vMeasure.xy, vMeasure.z * uLattice.x);')
    expect(WELL_SURFACE).toContain('return (met.z / count) * vec2(met.x * d.x + met.y * d.y, d.y);')
    expect(WELL_SURFACE).toContain('aa >= L || max(abs(q.x), abs(q.y)) > L * 1.06 + aa) return;')
  })

  it('each stays inside its own cell, so no edge of the lattice ever cuts one: cores of every size that show them', () => {
    for (const rc of [2.5, 3, 3.5, 4, 5, 6, 8, 11, 16, 23, 32, 64, 128]) {
      // Its long arm and the dark seat round it (6% of the arm).
      expect(leastRoom(rc, MARK_CELL, GRAIN_JITTER)).toBeGreaterThan(GRAIN_REACH[1] * 1.06)
      expect(leastRoom(rc, MARK_CELL, STAR_JITTER)).toBeGreaterThan(STAR_REACH[1] * 1.06)
    }
  })

  it('keep their size in gibsons: the cell is the same on a core of 4 as of 128, within the rounding to a whole number a face', () => {
    for (const rc of [4, 8, 16, 32, 128]) {
      const count = Math.max(1, Math.floor((rc * Math.PI) / 2 / MARK_CELL + 0.5))
      const cell = (rc * Math.PI) / 2 / count
      expect(cell).toBeGreaterThan(MARK_CELL * 0.93)
      expect(cell).toBeLessThan(MARK_CELL * 1.07)
    }
    // Nothing in the shader scales a mark by the ball: arms are plain gibsons, from the least to the most.
    expect(WELL_SURFACE).toContain(`float L = ${GRAIN_REACH[0]} + `)
    const L = (size: number, big: number): number => {
      const m = WELL_SURFACE.match(/float L = ([0-9.-]+) \+ ([0-9.-]+) \* size \+ big \* \(([0-9.-]+) \+ ([0-9.-]+) \* size\);/)!
      return Number(m[1]) + Number(m[2]) * size + big * (Number(m[3]) + Number(m[4]) * size)
    }
    expect(L(0, 0)).toBeCloseTo(GRAIN_REACH[0], 5)
    expect(L(1, 0)).toBeCloseTo(GRAIN_REACH[1], 5)
    expect(L(0, 1)).toBeCloseTo(STAR_REACH[0], 5)
    expect(L(1, 1)).toBeCloseTo(STAR_REACH[1], 5)
    expect(GRAIN_REACH[0]).toBeGreaterThan(0.01)
    expect(STAR_SHARE).toBeLessThan(MARK_KEEP)
  })

  it('a core of one or two gibsons is plain silver, one of four or more carries them all; panels only from five up', () => {
    expect(surfaceAmount(1)).toBe(0)
    expect(surfaceAmount(2)).toBe(0)
    expect(surfaceAmount(4)).toBe(1)
    expect(surfaceAmount(32)).toBe(1)
    expect(surfaceAmount(3)).toBeGreaterThan(0)
    expect(surfaceAmount(3)).toBeLessThan(1)
    expect(PANEL_SMALL[0]).toBeGreaterThan(4)
    expect(PANEL_SMALL[1]).toBeLessThan(16)
  })

  it('show close and are gone far off: the fine ones first', () => {
    expect(MARK_FADE[1]).toBeLessThan(PANEL_FADE[1])
    expect(PANEL_FADE[1]).toBeLessThan(60)
    for (const [from, to] of [MARK_FADE, PANEL_FADE, PANEL_SMALL, GRAIN_REACH, STAR_REACH]) expect(from).toBeLessThan(to)
    // Each mark goes as a pixel nears its own width, so the small grains go first.
    expect(WELL_SURFACE).toContain('1.0 - smoothstep(0.35, 1.0, aa * iL)')
  })
})

/** The shader's measures at a place of a face (wsPanels: `k`, `across`, `kSlant`): gibsons to a step of the lattice across a seam along each way, and across a slant either way. */
function seamMeasures(rc: number, count: number, s: number, t: number): { k: number; x: number; lean: number; across: [number, number]; slant: [number, number] } {
  const p = way(s, t)
  const met = latticeAt(p.x, p.y, p.z, 0, 1).measure
  const k = (met[2] * rc) / count
  const slant = (sg: number): number => (k * met[0]) / Math.hypot(met[0] * sg + met[1], 1)
  return { k, x: met[0], lean: Math.hypot(1, met[1]), across: [(k * met[0]) / Math.hypot(1, met[1]), k], slant: [slant(-1), slant(1)] }
}

/**
 * How far off the shader's measure of a pixel's distance from a seam is from the true distance on the ball, as a share
 * of it, at most: seams along each way of the lattice and on a slant either way, through places in cells of a face's
 * corner, edge and middle, from pixels PANEL_REACH and half of it off, on both sides.
 */
function seamError(rc: number): number {
  const count = latticeOf(rc)[2]
  const at = (x: number, y: number): Vector3 => way((x / count) * 2 - 1, (y / count) * 2 - 1)
  let worst = 0
  const cells = count > 5 ? [0, 1, Math.floor(count / 2), count - 2, count - 1] : [...Array(count).keys()]
  // A seam through (cx, cy) that runs the way (ux, uy), in steps of the lattice.
  for (const i of cells) for (const j of cells) for (const [fx, fy] of [[0.31, 0.47], [0.62, 0.74]]) {
    const cx = i + fx, cy = j + fy
    for (const [ux, uy, kind] of [[0, 1, 0], [1, 0, 1], [-1, 1, 2], [1, 1, 3]] as const) {
      for (const reach of [PANEL_REACH, PANEL_REACH / 2]) for (const side of [-1, 1]) {
        // The shader steps off the seam across it: along the lattice's other way, by what its measure says is `reach` gibsons.
        const m0 = seamMeasures(rc, count, (cx / count) * 2 - 1, (cy / count) * 2 - 1)
        const scale = kind === 0 ? m0.across[0] : kind === 1 ? m0.across[1] : m0.slant[kind - 2]
        const off = (side * reach) / scale
        const px = kind === 1 ? cx : cx + off, py = kind === 1 ? cy + off : cy
        const m = seamMeasures(rc, count, (px / count) * 2 - 1, (py / count) * 2 - 1)
        const said = Math.abs(off) * (kind === 0 ? m.across[0] : kind === 1 ? m.across[1] : m.slant[kind - 2])
        // The truth: the least distance to the seam's curve, walked finely either way from beside the pixel.
        const p = at(px, py)
        let truth = Infinity
        const step = 0.002 / m.k
        for (let n = -150; n <= 150; n++) truth = Math.min(truth, p.distanceTo(at(cx + ux * n * step, cy + uy * n * step)) * rc)
        worst = Math.max(worst, Math.abs(said / truth - 1))
      }
    }
  }
  return worst
}

describe('the panels', () => {
  const SHOWN = [5, 5.8, 6, 8, 9, 11, 16, 23, 32, 64, 128]

  it('a seam is measured truly: what a pixel takes for its distance from one, along the lattice or on a slant, is the distance on the ball to a hundredth', () => {
    for (const rc of SHOWN) expect(seamError(rc), `core of ${rc}`).toBeLessThan(rc < 9 ? 0.012 : 0.006)
    expect(seamError(32)).toBeLessThan(0.002)
    // The shader's own: the measures, and the skip that leans on them.
    expect(WELL_SURFACE).toContain('float lean = inversesqrt(1.0 + met.y * met.y);')
    expect(WELL_SURFACE).toContain('vec2 across = vec2(k * met.x * lean, k);')
    expect(WELL_SURFACE).toContain('float dA = abs(e) * (slant ? k * met.x * inversesqrt((met.x * s + met.y) * (met.x * s + met.y) + 1.0) : ku.x);')
    expect(WELL_SURFACE).toContain('bool slant = jog > 0.0 && jogAt < jog + 1e-6;')
  })

  it('a pixel is let go early only when it is truly out of reach: by the true measure of every seam but the slant, and for the slant by one never over the true', () => {
    let least = Infinity
    for (let a = -40; a <= 40; a++) for (let b = -40; b <= 40; b++) {
      const m = seamMeasures(1, 1, a / 40, b / 40)
      least = Math.min(least, m.slant[0] / m.k, m.slant[1] / m.k)
    }
    expect(least).toBeGreaterThan(PANEL_LEAST)
    expect(least).toBeLessThan(PANEL_LEAST + 0.05)
    expect(WELL_SURFACE).toContain(`if (min(min(dE, o.x * across.x + o.y * across.y - ${PANEL_DIAMOND}), min(abs(e) * (slant ? k * ${PANEL_LEAST} : ku.x), eB * ku.y)) > ${PANEL_REACH} + aa) return;`)
    expect(WELL_SURFACE).toContain('float dE = min(o.x * across.x, o.y * across.y);')
    // No pixel of a diamond is let go: the diamond's own measure along each seam is never under the measure across the other, which the test takes.
    for (const [u, v] of [[0, 0], [0.5, -0.5], [1, 1], [-1, 0.3], [0.9, -1]]) {
      const m = seamMeasures(1, 1, u, v)
      expect(m.k * m.x).toBeGreaterThanOrEqual(m.across[0] - 1e-12)
      expect(m.k * m.lean).toBeGreaterThanOrEqual(m.across[1] - 1e-12)
    }
    expect(WELL_SURFACE.indexOf('float sd = 1000.0;')).toBeGreaterThan(WELL_SURFACE.indexOf(`> ${PANEL_REACH} + aa) return;`))
  })

  it('a diamond\'s points lie on the seams, PANEL_DIAMOND gibsons from its heart to a twentieth, and never on a face\'s own edge', () => {
    for (const rc of SHOWN) {
      const count = latticeOf(rc)[2]
      const at = (x: number, y: number): Vector3 => way((x / count) * 2 - 1, (y / count) * 2 - 1)
      for (let i = 1; i < count; i++) for (let j = 1; j < count; j++) for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        // The point where the shader's measure along that seam (o.x * k * met.x, or o.y * k * the lean) comes to PANEL_DIAMOND: found by stepping to it.
        let o = 0
        for (let n = 0; n < 8; n++) {
          const m = seamMeasures(rc, count, ((i + dx * o) / count) * 2 - 1, ((j + dy * o) / count) * 2 - 1)
          o = PANEL_DIAMOND / (dx !== 0 ? m.k * m.x : m.k * m.lean)
        }
        expect(o).toBeLessThan(0.5)
        expect(Math.abs((at(i, j).distanceTo(at(i + dx * o, j + dy * o)) * rc) / PANEL_DIAMOND - 1), `core of ${rc}`).toBeLessThan(rc < 9 ? 0.05 : 0.03)
      }
    }
    expect(WELL_SURFACE).toContain('if (min(vi.x, vi.y) > 0.5 && max(vi.x, vi.y) < count - 0.5 && ')
    expect(WELL_SURFACE).toContain(`sd = (o.x * k * met.x + o.y * k * (1.0 + met.y * met.y) * lean - ${PANEL_DIAMOND}) * 0.70711;`)
    expect(PANEL_DIAMOND_SHARE).toBeLessThan(0.5)
  })

  it('a cell\'s own cuts stay well inside it, clear of its corners\' diamonds, on a core of any size that shows them; and its edges meet the next face\'s', () => {
    for (const rc of [5, 5.4, 5.8, 6, 7, 8, 9, 11, 16, 23, 32, 64, 128]) {
      const count = latticeOf(rc)[2]
      // The least a step of the lattice comes to, gibsons, across a seam either way: over a whole face.
      let least = Infinity
      for (let a = -20; a <= 20; a++) for (let b = -20; b <= 20; b++) least = Math.min(least, ...seamMeasures(rc, count, a / 20, b / 20).across)
      // No cell is ever a sliver: at least half of PANEL_CELL across.
      expect(least).toBeGreaterThan(PANEL_CELL * 0.5)
      const room = PANEL_DIAMOND + PANEL_REACH
      // The first seam, jogged its furthest either way, and each cross cut, from the cell's edges.
      expect((PANEL_CUT[0] - PANEL_JOG[1]) * least).toBeGreaterThan(room)
      expect((1 - PANEL_CUT[1] - PANEL_JOG[1]) * least).toBeGreaterThan(room)
      expect(Math.min(PANEL_CROSS[0], 1 - PANEL_CROSS[1]) * least).toBeGreaterThan(room)
      // The comb of ticks lies beyond the jog, between it and the cell's edge, and a tick is finer than the gap to the next.
      expect(0.07 * least).toBeGreaterThan(PANEL_REACH)
      expect(0.07 + PANEL_TICKS * PANEL_TICK_STEP).toBeLessThan(PANEL_JOG_AT[0])
      expect(0.93 - PANEL_TICKS * PANEL_TICK_STEP).toBeGreaterThan(PANEL_JOG_AT[1] + PANEL_JOG[1])
      expect(PANEL_TICK_STEP * least).toBeGreaterThan(PANEL_LINE * 6)
    }
    // Each face has the same count, and along the edge two faces share their lattices agree: a seam runs on across it.
    for (const v of [-0.9, -0.31, 0, 0.5, 0.77]) {
      const p = new Vector3(1, 1, v).normalize()
      const a = latticeAt(p.x, p.y, p.z, 0, 1), b = latticeAt(p.x, p.y, p.z, 1, 1)
      expect(Math.max(Math.abs(a.s), Math.abs(a.t))).toBeCloseTo(1, 9)
      expect(Math.max(Math.abs(b.s), Math.abs(b.t))).toBeCloseTo(1, 9)
      expect(Math.min(Math.abs(a.s), Math.abs(a.t))).toBeCloseTo(Math.min(Math.abs(b.s), Math.abs(b.t)), 9)
    }
    for (const [from, to] of [PANEL_CUT, PANEL_JOG, PANEL_JOG_AT, PANEL_CROSS, PANEL_GLOW_ENDS]) expect(from).toBeLessThan(to)
  })

  it('are engraved as fine as the roses were, a few of the seams lit and steady, and everything of them lies within PANEL_REACH of a seam', () => {
    expect(PANEL_LINE).toBe(0.009)
    expect(WELL_SURFACE).toContain(`float cov = clamp((${PANEL_LINE} - d) * ia + 0.5, 0.0, 1.0);`)
    expect(WELL_SURFACE).toContain(`cov *= min(1.0, ${PANEL_LINE * 2} * ia);`)
    for (const reach of [PANEL_INSET + PANEL_LINE, PANEL_TICK_REACH, PANEL_GROOVE]) expect(reach).toBeLessThan(PANEL_REACH)
    expect(PANEL_GLOW_LINE).toBeLessThan(PANEL_GROOVE)
    // A minority of the cells carry a lit seam, by the cell's own number: nothing in the surface moves with time.
    expect(PANEL_GLOW_SHARE).toBeLessThan(0.34)
    expect(PANEL_GLOW_SHARE).toBeGreaterThan(0.1)
    expect(WELL_SURFACE).toContain(`float lit = step(fract(h3 * 19.0), ${PANEL_GLOW_SHARE}) * `)
    expect(WELL_SURFACE).not.toMatch(/\buTime\b|\btime\b/)
    // They go as a pixel nears a seam's width, the light a little later, and all with distance; the grains and stars keep off them.
    expect(WELL_SURFACE).toContain('float fine = (1.0 - smoothstep(0.03, 0.12, px)) * amount;')
    expect(WELL_SURFACE).toContain('float broad = (1.0 - smoothstep(0.2, 0.5, px)) * amount;')
    expect(WELL_SURFACE).toContain(`float panels = clamp(uLattice.w, 0.0, 1.0) * (1.0 - smoothstep(${PANEL_FADE[0]}.0, ${PANEL_FADE[1]}.0, dist));`)
    expect(WELL_SURFACE).toContain(`clear = clamp((min(dl, abs(sd)) - ${(PANEL_REACH - 0.035).toFixed(3)}) * `)
  })
})

describe('the shader keeps to the phones\' rules', () => {
  const frag = coreFragment(WELL_SURFACE)

  it('no smoothstep with its edges reversed or equal', () => {
    const found = [...frag.matchAll(/smoothstep\(\s*(-?[0-9.]+)\s*,\s*(-?[0-9.]+)\s*,/g)]
    expect(found.length).toBeGreaterThan(6)
    for (const m of found) expect(Number(m[1]), m[0]).toBeLessThan(Number(m[2]))
    // Every smoothstep of the surface has plain numbers for edges, so the check above sees them all.
    expect([...WELL_SURFACE.matchAll(/smoothstep\(/g)].length).toBe([...WELL_SURFACE.matchAll(/smoothstep\(\s*-?[0-9.]+\s*,\s*-?[0-9.]+\s*,/g)].length)
  })

  it('no pow, no trigonometry, no bare sqrt or division by a pixel size in the surface', () => {
    expect(WELL_SURFACE).not.toMatch(/\bpow\(/)
    expect(WELL_SURFACE).not.toMatch(/\b(acos|asin|atan|sin|cos|tan|sqrt)\(/)
    expect(WELL_SURFACE).toContain('inversesqrt(max(dot(t, t), 0.25))')
    // Each pixel size is held away from zero before anything is divided by it.
    expect(WELL_SURFACE).not.toMatch(/\/ px\b/)
    for (const m of WELL_SURFACE.matchAll(/float aa = ([^;]+);/g)) expect(m[1]).toBe('max(px, 1e-5)')
    expect([...WELL_SURFACE.matchAll(/float aa = /g)].length).toBe(1)
    // Every division: by the pixel size held off zero, by an arm never under GRAIN_REACH[0], by a count never under 1.
    expect([...WELL_SURFACE.matchAll(/[^/*]\/ [a-zA-Z(]/g)].map((m) => m[0].slice(1))).toEqual(['/ c', '/ L', '/ c', '/ a'])
    expect(WELL_SURFACE).toContain('float k = met.z / count;')
    expect(WELL_SURFACE).toContain('float ia = 1.0 / aa;')
    expect(WELL_SURFACE).toContain('float iL = 1.0 / L;')
    expect(frag).toContain('float px = clamp(sqrt(max(dot(px1, px1), dot(px2, px2))), 1e-5, 1e4);')
    // Each inverse square root: of a mark's turn held at a quarter or more, and of 1 and more (a lean, a slant).
    expect([...WELL_SURFACE.matchAll(/inversesqrt\(/g)].length).toBe(3)
    for (const of of ['max(dot(t, t), 0.25)', '1.0 + met.y * met.y', '(met.x * s + met.y) * (met.x * s + met.y) + 1.0']) expect(WELL_SURFACE).toContain(`inversesqrt(${of})`)
    expect(frag).toContain('highp float pl = max(length(P), 1e-6);')
    expect(frag).toContain('highp float el = max(length(toEye), 1e-6);')
  })

  it('positions are highp, the marks are weighed by uDetail, and the colour is clamped last', () => {
    expect(CORE_VERTEX).toContain('varying highp vec3 vWorld;')
    expect(frag).toContain('varying highp vec3 vWorld;')
    expect(frag).toContain('float amount = clamp(uDetail, 0.0, 1.0);')
    expect(frag.indexOf('c = clamp(c, 0.0, 1.0);')).toBeGreaterThan(frag.indexOf('wellSurface(p, out3'))
    expect(frag).toContain('if (amount > 0.0) wellSurface(p, out3, rc, el * uGib, px, -I, shade, light);')
    expect(frag.indexOf('gl_FragColor')).toBeGreaterThan(frag.indexOf('c = clamp(c, 0.0, 1.0);'))
    // The surface is called inside a branch and has branches of its own: it takes no derivative.
    expect(WELL_SURFACE).not.toMatch(/fwidth|dFdx|dFdy/)
    expect(frag.indexOf('float px = clamp(')).toBeLessThan(frag.indexOf('if (amount > 0.0) wellSurface('))
  })
})

describe('one black sun in the silver (owner, 2026-12-25: "i see 2 black sun reflections")', () => {
  const frag = coreFragment(WELL_SURFACE)

  it('the silver\'s own sun is whole under the live reflection over its disc and ring, and the reflection is back over its soft halo', () => {
    // Whole out past the ring's soft edge (scene/silverEnv.ts: SUN_OUTER and SUN_SOFT, 0.004), gone a little further out.
    expect(SUN_OWN[0]).toBeGreaterThan(SUN_OUTER + 0.004)
    expect(SUN_OWN[1]).toBeGreaterThan(SUN_OWN[0] + 0.02)
    // No wider than that: past the halo the silver draws round its sun (SUN_ROUGH_DARK, SUN_ROUGH_HALO) the reflection
    // is whole again, so no patch of plain silver shows about the sun.
    expect(SUN_OWN[0]).toBeLessThan(SUN_ROUGH_DARK[1])
    expect(SUN_OWN[1]).toBeLessThan(SUN_ROUGH_HALO[0] + 2 * SUN_ROUGH_HALO[1])
    // By the cosine of the angle from the sun, no trigonometry in a pixel: 1 on the sun, 0 away from it.
    expect(frag).toContain(`float sun = smoothstep(${Math.cos(SUN_OWN[1]).toFixed(5)}, ${Math.cos(SUN_OWN[0]).toFixed(5)}, normalize(goldSkyFrame * R).z);`)
    // On the sun: the silver alone, as a core with no reflection shows it. Away from it: the reflection over a sheen of the silver, as before.
    expect(frag).toContain('c = mix(c, min(c * mix(0.3, 1.0, sun) + mirror * (1.0 - sun), vec3(0.95)), uReflOn);')
    expect(frag.indexOf('float sun = ')).toBeLessThan(frag.indexOf('c = mix(c, min(c * mix(0.3, 1.0, sun)'))
  })
})
