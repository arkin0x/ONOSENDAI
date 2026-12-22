/**
 * wellCore.test.ts - a gravity well's core as drawn (scene/wellCore.ts, scene/wellSurface.ts; owner, 2026-12-22: "the
 * speckles move much slower than you do walking, so it makes you feel like youre not moving ... we need some texture
 * when near the surface that shows how fast youre moving"): a mesh fine enough that what is drawn is what you stand on,
 * at any size; marks measured in gibsons on the ball, each inside its own cell of a lattice that is even all over;
 * none on a small core; and a shader that keeps to the phones' rules. That a mark passes exactly as fast as the walker
 * is measured on the drawn picture (scripts/well-surface-shots.mjs speed).
 */
import { describe, expect, it } from 'vitest'
import { Vector3 } from 'three'
import { CORE_FAR, CORE_MESH_STEPS, CORE_VERTEX, coreFragment, coreGeometry, coreMesh, coreMeshInset, coreQuads, coreQuadsSeen, latticeAt, surfaceAmount } from '../wellCore'
import {
  GRAIN_JITTER, GRAIN_REACH, MARK_CELL, MARK_FADE, MARK_KEEP, ROSE_CELL, ROSE_FADE, ROSE_JITTER, ROSE_REACH, ROSE_SMALL, STAR_JITTER, STAR_REACH, STAR_SHARE, WELL_SURFACE, latticeOf,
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

describe('the mesh far off', () => {
  /** A core's radius in drawn pixels from `off` gibsons over it, on a screen `focal` pixels deep. */
  const px = (rc: number, off: number, focal = 1100): number => (rc / Math.sqrt((rc + off) ** 2 - rc * rc)) * focal
  it('is the core\'s own while any mark may show, however small it is on screen', () => {
    for (const rc of SIZES) for (const off of [0, 0.875, 10, 41.9]) expect(coreQuadsSeen(rc, off, 1, 12)).toBe(coreQuads(rc))
    // Not known how large it is: its own.
    expect(coreQuadsSeen(32, 100, NaN, 48)).toBe(48)
  })
  it('further out it is coarser step by step, never more than the allowed part of a pixel inside the ball, and a small dot is the least', () => {
    for (const rc of SIZES) {
      let had = coreQuads(rc)
      for (let off = 42; off < 20000; off *= 1.05) {
        const n = coreQuadsSeen(rc, off, px(rc, off), had)
        expect(n).toBeLessThanOrEqual(had)
        if (n < coreQuads(rc)) expect(coreMeshInset(n) * px(rc, off)).toBeLessThanOrEqual(CORE_FAR.deepPx * CORE_FAR.keep)
        had = n
      }
      expect(had).toBe(CORE_FAR.least)
    }
  })
  it('does not go to and fro on the spot: back to the finer mesh only a little nearer in', () => {
    let off = 42
    while (off < 5000 && coreQuadsSeen(32, off, px(32, off), 48) === 48) off += 0.5
    expect(coreQuadsSeen(32, off, px(32, off), 48)).toBe(24)
    expect(coreQuadsSeen(32, off - 1, px(32, off - 1), 48)).toBe(48)
    expect(coreQuadsSeen(32, off - 1, px(32, off - 1), 24)).toBe(24)
    expect(coreQuadsSeen(32, off * 0.7, px(32, off * 0.7), 24)).toBe(48)
  })
  it('its corners are corners of the finer one, so nothing slides', () => {
    const corners = (n: number): string[] => {
      const a = coreMesh(n).getAttribute('position').array
      return Array.from({ length: a.length / 3 }, (_, i) => [0, 1, 2].map((k) => Math.round(a[i * 3 + k] * 1e5) + 0).join())
    }
    const fine = new Set(corners(48))
    expect(corners(24).filter((c) => !fine.has(c))).toEqual([])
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
      const [r, marks, roses, share] = latticeOf(rc)
      expect(r).toBe(rc)
      for (const c of [marks, roses]) { expect(Number.isInteger(c)).toBe(true); expect(c).toBeGreaterThanOrEqual(1) }
      expect(share).toBe(rc <= ROSE_SMALL[0] ? 0 : rc >= ROSE_SMALL[1] ? 1 : share)
      expect(share).toBeGreaterThanOrEqual(0)
      expect(share).toBeLessThanOrEqual(1)
    }
    expect(latticeOf(32)[1]).toBe(Math.floor((32 * Math.PI) / 2 / MARK_CELL + 0.5))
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
  it('are measured truly: the flat measure a pixel takes of its place from a mark is the distance on the ball, to a fiftieth for a grain or star and a twentieth for a rose', () => {
    for (const rc of [2.5, 3, 4, 8, 16, 32, 64, 128]) {
      expect(flatError(rc, MARK_CELL, GRAIN_JITTER, STAR_REACH[1] * 1.06)).toBeLessThan(rc < 4 ? 0.02 : 0.013)
      if (rc >= ROSE_SMALL[0]) expect(flatError(rc, ROSE_CELL, ROSE_JITTER, ROSE_REACH)).toBeLessThan(rc < ROSE_SMALL[1] ? 0.05 : 0.03)
    }
    expect(flatError(32, MARK_CELL, GRAIN_JITTER, STAR_REACH[1] * 1.06)).toBeLessThan(0.002)
    expect(flatError(32, ROSE_CELL, ROSE_JITTER, ROSE_REACH)).toBeLessThan(0.01)
    // The lattice's coordinates are even by angle, as the mesh is cut.
    const at = way(0.3, -0.7)
    expect(latticeAt(at.x, at.y, at.z, 0, 1).s).toBeCloseTo(0.3, 9)
    expect(latticeAt(at.x, at.y, at.z, 0, 1).t).toBeCloseTo(-0.7, 9)
    // The shader's own: the measure it is handed, how wsFlat applies it, and the skips that lean on it.
    expect(WELL_SURFACE).toContain('vec3 met = vec3(vMeasure.xy, vMeasure.z * uLattice.x);')
    expect(WELL_SURFACE).toContain('return (met.z / count) * vec2(met.x * d.x + met.y * d.y, d.y);')
    expect(WELL_SURFACE).toContain('aa >= L || max(abs(q.x), abs(q.y)) > L * 1.06 + aa) return;')
    expect(WELL_SURFACE).toContain('if (r2 > (1.5 + aa) * (1.5 + aa)) return;')
  })

  it('each stays inside its own cell, so no edge of the lattice ever cuts one: cores of every size that show them', () => {
    for (const rc of [2.5, 3, 3.5, 4, 5, 6, 8, 11, 16, 23, 32, 64, 128]) {
      // Its long arm and the dark seat round it (6% of the arm).
      expect(leastRoom(rc, MARK_CELL, GRAIN_JITTER)).toBeGreaterThan(GRAIN_REACH[1] * 1.06)
      expect(leastRoom(rc, MARK_CELL, STAR_JITTER)).toBeGreaterThan(STAR_REACH[1] * 1.06)
      if (rc >= ROSE_SMALL[0]) expect(leastRoom(rc, ROSE_CELL, ROSE_JITTER)).toBeGreaterThan(ROSE_REACH)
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

  it('a core of one or two gibsons is plain silver, one of four or more carries them all; a rose only from five up', () => {
    expect(surfaceAmount(1)).toBe(0)
    expect(surfaceAmount(2)).toBe(0)
    expect(surfaceAmount(4)).toBe(1)
    expect(surfaceAmount(32)).toBe(1)
    expect(surfaceAmount(3)).toBeGreaterThan(0)
    expect(surfaceAmount(3)).toBeLessThan(1)
    expect(ROSE_SMALL[0]).toBeGreaterThan(4)
    expect(ROSE_SMALL[1]).toBeLessThan(16)
  })

  it('show close and are gone far off: the fine ones first', () => {
    expect(MARK_FADE[1]).toBeLessThan(ROSE_FADE[1])
    expect(ROSE_FADE[1]).toBeLessThan(60)
    for (const [from, to] of [MARK_FADE, ROSE_FADE, ROSE_SMALL, GRAIN_REACH, STAR_REACH]) expect(from).toBeLessThan(to)
    // Each mark goes as a pixel nears its own width, so the small grains go first.
    expect(WELL_SURFACE).toContain('1.0 - smoothstep(0.35, 1.0, aa * iL)')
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
    expect([...WELL_SURFACE.matchAll(/[^/*]\/ [a-zA-Z(]/g)].map((m) => m[0].slice(1))).toEqual(['/ c', '/ L', '/ a'])
    expect(WELL_SURFACE).toContain('float ia = 1.0 / aa;')
    expect(WELL_SURFACE).toContain('float iL = 1.0 / L;')
    expect(frag).toContain('float px = clamp(sqrt(max(dot(px1, px1), dot(px2, px2))), 1e-5, 1e4);')
    expect(WELL_SURFACE).toContain('float r = r2 * inversesqrt(max(r2, 1e-8));')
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
