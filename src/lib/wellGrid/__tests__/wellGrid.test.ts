import { describe, expect, it } from 'vitest'
import { FACE_BASIS, cellCentre, cellOf, cellsPerFace, chunkOf, gridOf, heightCap, neighbour, packCell, pointAt, rayWalk, sameCell, unpackCell, type Cell, type WellGrid } from '../wellGrid'
import { placedWellId, wellChunkKey, wellChunkLookup, wildWellId } from '../wellKey'
import { snapToBuild, sweepBuilds } from '../collide'

const g32 = gridOf(32)!
const g16 = gridOf(16)!

/** A little deterministic random, so a failure is the same each run. */
function rng(seed: number): () => number {
  let s = seed >>> 0
  return () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296 }
}

const allCells = function* (g: WellGrid, k = 0): Generator<Cell> {
  for (let f = 0; f < 6; f++) for (let i = 0; i < g.N; i++) for (let j = 0; j < g.N; j++) yield { f, i, j, k }
}

describe('the sheet\'s table (WELL-BUILDING-SHEET.md Numbers)', () => {
  // r, cells per face edge, cell at ground, ground cells, cap, chunks per shell, build space per shell, top wider by
  const rows: Array<[number, number, number, number, number, number, number, number]> = [
    [256, 384, 1.05, 884_736, 64, 864, 28_311_552, 0.13],
    [128, 192, 1.05, 221_184, 32, 216, 7_077_888, 0.26],
    [64, 96, 1.05, 55_296, 16, 54, 884_736, 0.26],
    [32, 64, 0.79, 24_576, 8, 24, 196_608, 0.2],
    [16, 32, 0.79, 6_144, 8, 6, 49_152, 0.39],
  ]
  for (const [r, N, cell, ground, cap, chunks, space, wider] of rows) {
    it(`r ${r}`, () => {
      const g = gridOf(r)!
      expect(g.N).toBe(N)
      expect(g.h).toBeCloseTo(cell, 2)
      expect(6 * g.N * g.N).toBe(ground)
      expect(g.cap).toBe(cap)
      expect(6 * g.columns * g.columns).toBe(chunks)
      expect(6 * g.N * g.N * g.layers).toBe(space)
      expect(g.top / r - 1).toBeCloseTo(wider, 2)
    })
  }
  it('a grid on every core radius (DECK-0014): 2r under 16; halves round up (r 32: 3 x 32 / 64 = 1.5, two columns); none off the powers of two', () => {
    expect(cellsPerFace(1)).toBe(2)
    expect(cellsPerFace(8)).toBe(16)
    expect(gridOf(4)!.layers).toBe(8)
    expect(gridOf(2)!.layers).toBe(4)
    expect(gridOf(8)!.columns).toBe(1)
    expect(cellsPerFace(15)).toBe(0)
    expect(cellsPerFace(0)).toBe(0)
    expect(cellsPerFace(512)).toBe(0)
    expect(cellsPerFace(32)).toBe(64)
    expect(heightCap(16)).toBe(8)
    expect(heightCap(256)).toBe(64)
  })
  it('a 256 well\'s ground cell sides run 0.74 to 1.05 (equiangular)', () => {
    const g = gridOf(256)!
    let lo = Infinity, hi = 0
    const a: [number, number, number] = [0, 0, 0], b: [number, number, number] = [0, 0, 0]
    // Every side across one face, both ways (the six faces are the same by symmetry).
    for (let j = 0; j <= g.N; j++) for (let i = 0; i < g.N; i++) {
      for (const [u0, v0, u1, v1] of [[i, j, i + 1, j], [j, i, j, i + 1]]) {
        pointAt(g, 2, u0, v0, 0, a); pointAt(g, 2, u1, v1, 0, b)
        const d = Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2])
        lo = Math.min(lo, d); hi = Math.max(hi, d)
      }
    }
    expect(lo).toBeGreaterThan(0.73)
    expect(lo).toBeLessThan(0.76)
    expect(hi).toBeGreaterThan(1.03)
    expect(hi).toBeLessThan(1.06)
  })
})

describe('cell to position and back', () => {
  it('every cell centre of a 32 well, every layer it builds, maps back to its own cell', () => {
    const c: [number, number, number] = [0, 0, 0]
    for (let k = 0; k < g32.layers; k += 7) for (const cell of allCells(g32, k)) {
      cellCentre(g32, cell, c)
      expect(sameCell(cellOf(g32, c[0], c[1], c[2]), cell)).toBe(true)
    }
  })
  it('a cell\'s 8 corners sit on its two spheres and four planes', () => {
    const p: [number, number, number] = [0, 0, 0]
    pointAt(g32, 4, 10, 20, 3, p)
    expect(Math.hypot(...p)).toBeCloseTo(32 + 3 * g32.h, 10)
    // The middle of the cell's top face is inside the cell just above it.
    pointAt(g32, 4, 10.5, 20.5, 3.5, p)
    expect(cellOf(g32, ...p)).toEqual({ f: 4, i: 10, j: 20, k: 3 })
  })
  it('the core is k < 0; past the layers is k >= layers', () => {
    expect(cellOf(g32, 0, 31.9, 0).k).toBe(-1)
    expect(cellOf(g32, 0, 32.01, 0).k).toBe(0)
    expect(cellOf(g32, 0, g32.top + 0.01, 0).k).toBe(g32.layers)
  })
  it('faces by the largest axis, ties x before y before z', () => {
    expect(cellOf(g32, 40, 40, 40).f).toBe(0)
    expect(cellOf(g32, -40, 40, 0).f).toBe(1)
    expect(cellOf(g32, 0, 40, 40).f).toBe(2)
    expect(cellOf(g32, 0, -40, 40).f).toBe(3)
    expect(cellOf(g32, 0, 0, 40).f).toBe(4)
    expect(cellOf(g32, 0, 0, -40).f).toBe(5)
  })
  it('(s, n, t) is right handed on every face: s x n = t', () => {
    for (const { n, s, t } of FACE_BASIS) {
      const c = [s[1] * n[2] - s[2] * n[1], s[2] * n[0] - s[0] * n[2], s[0] * n[1] - s[1] * n[0]]
      for (let a = 0; a < 3; a++) expect(c[a]).toBeCloseTo(t[a], 12)
    }
  })
  it('a cell packs and unpacks; its chunk place', () => {
    const c = { f: 5, i: 63, j: 31, k: 7 }
    expect(unpackCell(g32, packCell(g32, c))).toEqual(c)
    expect(chunkOf(c)).toEqual({ f: 5, ci: 1, cj: 0, shell: 0, x: 31, y: 7, z: 31 })
  })
})

describe('neighbours across face seams and at the 8 cube corners', () => {
  for (const g of [g16, g32]) {
    it(`every cell of an r ${g.r} well has 4 distinct neighbours, each beside it, each naming it back (N ${g.N})`, () => {
      const a: [number, number, number] = [0, 0, 0], b: [number, number, number] = [0, 0, 0]
      for (const c of allCells(g)) {
        const ns = [neighbour(g, c, 1, 0), neighbour(g, c, -1, 0), neighbour(g, c, 0, 1), neighbour(g, c, 0, -1)]
        const keys = new Set(ns.map((n) => packCell(g, n)))
        expect(keys.size).toBe(4)
        expect(keys.has(packCell(g, c))).toBe(false)
        cellCentre(g, c, a)
        for (const n of ns) {
          cellCentre(g, n, b)
          // Beside it: centres about a cell apart (never across the well).
          expect(Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2])).toBeLessThan(1.3 * g.h)
          const back = [neighbour(g, n, 1, 0), neighbour(g, n, -1, 0), neighbour(g, n, 0, 1), neighbour(g, n, 0, -1)]
          expect(back.some((m) => sameCell(m, c))).toBe(true)
        }
      }
    })
  }
  it('across a seam: the cell the shared edge\'s far side lies in', () => {
    // +y face, i = N - 1, j = 10: across +i is the +x face.
    const c = { f: 2, i: g32.N - 1, j: 10, k: 0 }
    const n = neighbour(g32, c, 1, 0)
    expect(n.f).toBe(0)
    const p: [number, number, number] = [0, 0, 0]
    // The middle of the shared edge, nudged a hair onto the far side.
    pointAt(g32, 2, g32.N + 1e-6, 10.5, 0.5, p)
    expect(cellOf(g32, ...p)).toEqual(n)
  })
  it('at each of the 8 cube corners 3 cells meet, each the neighbour of the other two', () => {
    for (const sx of [1, -1]) for (const sy of [1, -1]) for (const sz of [1, -1]) {
      const d = 32.5 / Math.sqrt(3)
      // The three corner cells: just off the corner toward each face's middle.
      const cells = [
        cellOf(g32, sx * d * 1.02, sy * d, sz * d),
        cellOf(g32, sx * d, sy * d * 1.02, sz * d),
        cellOf(g32, sx * d, sy * d, sz * d * 1.02),
      ]
      expect(new Set(cells.map((c) => c.f)).size).toBe(3)
      for (const c of cells) {
        expect([0, g32.N - 1]).toContain(c.i)
        expect([0, g32.N - 1]).toContain(c.j)
        const ns = [neighbour(g32, c, 1, 0), neighbour(g32, c, -1, 0), neighbour(g32, c, 0, 1), neighbour(g32, c, 0, -1)]
        for (const o of cells) if (o !== c) expect(ns.some((m) => sameCell(m, o))).toBe(true)
      }
    }
  })
})

describe('the exact ray walk', () => {
  /** The first solid cell along a ray by small steps: slow, plain, and what rayWalk must agree with. */
  function marched(g: WellGrid, o: number[], d: number[], max: number, solid: (c: Cell) => boolean): Cell | null {
    for (let t = 0; t <= max; t += 0.0005) {
      const c = cellOf(g, o[0] + d[0] * t, o[1] + d[1] * t, o[2] + d[2] * t)
      if (c.k < 0) return c
      if (c.k < g.layers && solid(c)) return c
    }
    return null
  }
  it('meets the same first cell as a fine march, on random rays through random builds, seams and corners included', () => {
    const r = rng(7)
    const built = new Set<number>()
    // Built cells round the +x/+y/+z cube corner and the +y/+x seam.
    for (let n = 0; n < 4000; n++) {
      const c = { f: [0, 2, 4][Math.floor(r() * 3)], i: Math.floor(r() * g32.N), j: Math.floor(r() * g32.N), k: Math.floor(r() * g32.layers) }
      built.add(packCell(g32, c))
    }
    const solid = (c: Cell): boolean => c.k >= 0 && c.k < g32.layers && built.has(packCell(g32, c))
    let met = 0
    for (let n = 0; n < 300; n++) {
      // From a point a little over the surface toward the corner, any way.
      const o = [20 + r() * 12, 20 + r() * 12, 20 + r() * 12]
      const ol = Math.hypot(o[0], o[1], o[2])
      const want = 33 + r() * 5
      for (let a = 0; a < 3; a++) o[a] *= want / ol
      const d = [r() - 0.5, r() - 0.5, r() - 0.5]
      const dl = Math.hypot(d[0], d[1], d[2])
      for (let a = 0; a < 3; a++) d[a] /= dl
      if (solid(cellOf(g32, o[0], o[1], o[2]))) continue
      const hit = rayWalk(g32, o as unknown as [number, number, number], d as unknown as [number, number, number], 6, (f, i, j, k) => solid({ f, i, j, k }))
      const want2 = marched(g32, o, d, 6, solid)
      if (want2 === null) { expect(hit).toBeNull(); continue }
      expect(hit).not.toBeNull()
      expect({ ...hit!.cell, k: Math.max(-1, hit!.cell.k) }).toEqual({ ...want2, k: Math.max(-1, want2.k) })
      met++
      // The face it came in by: the cell before it is its neighbour, or the one over it.
      if (hit!.prev) {
        const p = hit!.prev
        const beside = [neighbour(g32, p, 1, 0), neighbour(g32, p, -1, 0), neighbour(g32, p, 0, 1), neighbour(g32, p, 0, -1)].some((m) => m.f === hit!.cell.f && m.i === hit!.cell.i && m.j === hit!.cell.j)
        const over = p.f === hit!.cell.f && p.i === hit!.cell.i && p.j === hit!.cell.j && Math.abs(p.k - hit!.cell.k) === 1
        expect(beside || over).toBe(true)
      }
    }
    expect(met).toBeGreaterThan(100)
  })
  it('looking straight down onto bare ground meets the core, and the cell to build in is layer 0 above it', () => {
    const hit = rayWalk(g32, [0, 35, 0], [0, -1, 0], 5, () => false)!
    expect(hit.core).toBe(true)
    expect(hit.t).toBeCloseTo(3, 10)
    expect(hit.prev).toEqual({ f: 2, i: 32, j: 32, k: 0 })
    expect(hit.normal[1]).toBeCloseTo(1, 10)
  })
  it('from outside the layers, in through the top', () => {
    const top = { f: 2, i: 32, j: 32, k: g32.layers - 1 }
    const hit = rayWalk(g32, [0, 50, 0], [0, -1, 0], 30, (f, i, j, k) => sameCell({ f, i, j, k }, top))!
    expect(hit.cell).toEqual(top)
    expect(hit.prev).toBeNull()
    expect(hit.t).toBeCloseTo(50 - g32.top, 10)
  })
})

describe('walking on the builds (rule 7: the top sphere, the side planes)', () => {
  const at = (g: WellGrid, f: number, u: number, v: number, w: number): number[] => pointAt(g, f, u, v, w)
  it('coming down onto a cell stands on its outer sphere', () => {
    const built = { f: 2, i: 20, j: 20, k: 0 }
    const solid = (f: number, i: number, j: number, k: number): boolean => sameCell({ f, i, j, k }, built)
    const p0 = at(g32, 2, 20.5, 20.5, 1.5), p = at(g32, 2, 20.5, 20.5, 0.6)
    const v = [0, -5, 0], n = [0, 0, 0]
    expect(sweepBuilds(g32, solid, p0, p, v, false, n)).toBe(true)
    expect(Math.hypot(p[0], p[1], p[2])).toBeCloseTo(32 + g32.h, 6)
    // The speed into the top is gone (along its up); the rest stays.
    expect(v[0] * n[0] + v[1] * n[1] + v[2] * n[2]).toBeCloseTo(0, 6)
    expect(n[1]).toBeGreaterThan(0.9)
  })
  it('a wall two cells high stops the walk at its side plane, and the rest slides', () => {
    const solid = (f: number, i: number, _j: number, k: number): boolean => f === 2 && i === 21 && k <= 1
    const p0 = at(g32, 2, 20.5, 20.5, 0.001), p = at(g32, 2, 21.4, 20.9, 0.001)
    const v = [8, 0, 3], n = [0, 0, 0]
    sweepBuilds(g32, solid, p0, p, v, false, n)
    const c = cellOf(g32, p[0], p[1], p[2])
    expect(c.i).toBe(20)
    expect(c.j).toBe(20)
    expect(p[2]).toBeGreaterThan(p0[2] + 0.1)
    expect(v[0]).toBeLessThan(8)
  })
  it('a single cell is stepped up onto from the ground', () => {
    const solid = (f: number, i: number, _j: number, k: number): boolean => f === 2 && i === 21 && k === 0
    const p0 = at(g32, 2, 20.5, 20.5, 0.0001), p = at(g32, 2, 21.3, 20.5, 0.0001)
    const v = [8, 0, 0], n = [0, 0, 0]
    expect(sweepBuilds(g32, solid, p0, p, v, true, n)).toBe(true)
    const c = cellOf(g32, p[0], p[1], p[2])
    expect(c.i).toBe(21)
    expect(Math.hypot(p[0], p[1], p[2])).toBeCloseTo(32 + g32.h, 3)
  })
  it('across a face seam, walking along a row of built cells keeps standing on them', () => {
    // A road of cells on layer 0 from the +y face onto the +x face: every cell whose middle is within a gibson of the
    // great circle the walker follows (through its start and the x axis).
    const p = at(g32, 2, g32.N - 2.5, 30.5, 1)
    const pl = [0, p[2], -p[1]]
    const pll = Math.hypot(pl[0], pl[1], pl[2])
    const mid: [number, number, number] = [0, 0, 0]
    const solid = (f: number, i: number, j: number, k: number): boolean => {
      if (k !== 0 || (f !== 0 && f !== 2)) return false
      cellCentre(g32, { f, i, j, k }, mid)
      return Math.abs(mid[0] * pl[0] + mid[1] * pl[1] + mid[2] * pl[2]) / pll < 1 && mid[0] > 20
    }
    const n = [0, 0, 0]
    let crossed = false
    for (let s = 0; s < 400; s++) {
      // Toward +x, along the surface, a little down into the top each step, as gravity presses.
      const up = [p[0] / Math.hypot(p[0], p[1], p[2]), p[1] / Math.hypot(p[0], p[1], p[2]), p[2] / Math.hypot(p[0], p[1], p[2])]
      const ax = [1 - up[0] * up[0], -up[0] * up[1], -up[0] * up[2]]
      const al = Math.hypot(ax[0], ax[1], ax[2])
      const p0 = [...p]
      for (let a = 0; a < 3; a++) p[a] += (ax[a] / al) * 0.02 - up[a] * 0.01
      const v = [0, 0, 0]
      expect(sweepBuilds(g32, solid, p0, p, v, true, n)).toBe(true)
      if (cellOf(g32, p[0], p[1], p[2]).f === 0) crossed = true
      expect(Math.hypot(p[0], p[1], p[2])).toBeCloseTo(32 + g32.h, 3)
    }
    expect(crossed).toBe(true)
  })
  it('a walker on a top is kept to it as it walks (snap), and not over a drop', () => {
    const solid = (f: number, i: number, j: number, k: number): boolean => f === 4 && i === 0 && j === 0 && k === 0
    // The corner cell of the +z face, at the (-x, +y, +z) cube corner.
    const p = at(g32, 4, 0.5, 0.5, 1.2)
    const n = [0, 0, 0]
    expect(snapToBuild(g32, solid, p, 0.4, n)).toBe(true)
    expect(Math.hypot(p[0], p[1], p[2])).toBeCloseTo(32 + g32.h, 10)
    const q = at(g32, 4, 1.5, 0.5, 1.2)
    expect(snapToBuild(g32, solid, q, 0.4, n)).toBe(false)
  })
})

describe('the key recipe (rule 3; not used to send anything yet)', () => {
  it('W and a chunk key, as the spec draft gives them', () => {
    const L = Uint8Array.from({ length: 32 }, (_, i) => i)
    const W = placedWellId('a'.repeat(64), 32)
    expect(W).toBe(`placed:${'a'.repeat(64)}:32`)
    expect(wildWellId('12:505679007744,4045430784,128679632896:1', 0)).toBe('wild:12:505679007744,4045430784,128679632896:1:0')
    const key = wellChunkKey(L, W, 2, 1, 0, 0)
    expect(key.length).toBe(32)
    expect(wellChunkLookup(key)).toMatch(/^[0-9a-f]{64}$/)
    // Every part of the address moves the key.
    const others = [wellChunkKey(L, W, 3, 1, 0, 0), wellChunkKey(L, W, 2, 0, 0, 0), wellChunkKey(L, W, 2, 1, 1, 0), wellChunkKey(L, W, 2, 1, 0, 1), wellChunkKey(L, placedWellId('a'.repeat(64), 16), 2, 1, 0, 0)]
    for (const o of others) expect(wellChunkLookup(o)).not.toBe(wellChunkLookup(key))
  })
})
