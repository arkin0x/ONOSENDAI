/**
 * blocks.test.ts - placed materials read as blocks (owner, 2026-12-31: "having blocks be blocks helps with spatial
 * awareness"; the design sheet he approved that day). Every material fills its own cell whatever is round it, is walked
 * on as a whole cell, keeps to a chunk's limit, and the ships built of them still compile. The shapes that change with
 * the arrangement stay in the code behind cells.ts CONNECT, off (craft.test.ts, limits.test.ts and moss.test.ts turn it
 * on to keep testing them).
 */

import '../../../../test/materialsOn'
import { afterEach, describe, expect, it, vi } from 'vitest'

vi.hoisted(() => {
  const m = new Map<string, string>()
  ;(globalThis as { localStorage?: Storage }).localStorage = {
    get length() { return m.size }, clear: () => m.clear(), getItem: (k: string) => m.get(k) ?? null, key: (i: number) => [...m.keys()][i] ?? null,
    removeItem: (k: string) => { m.delete(k) }, setItem: (k: string, v: string) => { m.set(k, String(v)) },
  }
})

import { BLOCK_RUN, buildCraft, WELL_HOUSING, wellHeart, type CraftPiece } from '../build'
import { Cells, CHROME, COIL, CONNECT, crafted, fieldOf, GLASS, HULL, LENS, MOSS, STRUT, THRUSTER, WELL_HI, WELL_ITEM_HI, WELL_ITEM_LO, WELL_LO, type CraftField } from '../cells'
import { BYTES, CUBE, EMIT_SCALE, FLOATS, Kit, SHADE, SIGNED, STEEL, type CraftFacets } from '../kit'
import { askOf, CORNERS_CHUNK, CORNERS_VIEW, planOf } from '../limit'
import { solidBoxes } from '../solid'
import { chunksOf, HANGAR, readOf, TOWN } from './builds'
import { clearTable } from '../../../terrain/blocks'
import { craftLooks } from '../../../../terrain/craftBudget'
import { encodeArrangement, type Arrangement } from '../../../blueprint/format'
import { gather } from '../../../blueprint/arrangement'
import { SAILFIN_BUILD } from '../../../ships/sailfinRecipe'
import { BRAWLER_BUILD } from '../../../ships/brawlerRecipe'

const see = clearTable()
const ALL = [HULL, CHROME, GLASS, STRUT, COIL, THRUSTER, LENS, MOSS]
const STONE = 1, GLOW = 42
type Read = (x: number, y: number, z: number) => number
const built = (p: CraftPiece | 'blocks' | null): CraftPiece => { if (!p || p === 'blocks') throw new Error(`not built: ${p}`); return p }
const corners = (p: CraftPiece | 'blocks' | null): number => (p && p !== 'blocks' ? (p.solid.bytes.length + p.glass.bytes.length) / BYTES : 0)

/** Cells from boxes, as a read. */
function cells(fill: (box: (x0: number, y0: number, z0: number, x1: number, y1: number, z1: number, v: number) => void) => void): Map<string, number> {
  const m = new Map<string, number>()
  fill((x0, y0, z0, x1, y1, z1, v) => { for (let y = y0; y <= y1; y++) for (let z = z0; z <= z1; z++) for (let x = x0; x <= x1; x++) { if (v) m.set(`${x},${y},${z}`, v); else m.delete(`${x},${y},${z}`) } })
  return m
}
/** Every arrangement the old shapes told apart: one alone, a row, a 3 by 3 wall, a post, a cube of 27, and one on glowing rock. */
const arrangements = (id: number): Map<string, number> => cells((box) => {
  box(-9, -1, -9, 14, -1, 9, STONE)
  box(0, 0, 4, 0, 0, 4, id); box(2, 0, 2, 6, 0, 2, id); box(1, 0, -2, 3, 2, -2, id); box(8, 0, 1, 8, 2, 1, id); box(10, 0, -6, 12, 2, -4, id)
  box(-4, -1, 0, -4, -1, 0, GLOW); box(-4, 0, 0, -4, 0, 0, id)
})
/** The field round the origin a build stands in (it fits one chunk). */
const fieldAt = (read: Read): CraftField => fieldOf(32, [0, 0, 0], (x, y, z) => read(x - 16, y - 8, z - 16))
const placesOf = (m: Map<string, number>, id: number): number[][] => [...m].filter(([, v]) => v === id).map(([k]) => k.split(',').map(Number)).map(([x, y, z]) => [x + 16, y + 8, z + 16])

/** The box round a piece's corners, but the dusk a Darkglass cube lays on the rock round it. */
function boxOf(...fs: CraftFacets[]): { lo: number[]; hi: number[] } {
  const lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity]
  for (const f of fs) for (let c = 0; c < f.floats.length / FLOATS; c++) {
    if (f === fs[1] && (f.bytes[c * BYTES + 5] & 7) === SHADE) continue
    for (let a = 0; a < 3; a++) { lo[a] = Math.min(lo[a], f.floats[c * FLOATS + a]); hi[a] = Math.max(hi[a], f.floats[c * FLOATS + a]) }
  }
  return { lo, hi }
}
/** Every corner of a piece, but the dusk a Darkglass cube lays on the rock round it. */
function pointsOf(...fs: CraftFacets[]): number[][] {
  const out: number[][] = []
  for (const f of fs) for (let c = 0; c < f.floats.length / FLOATS; c++) {
    if (f === fs[1] && (f.bytes[c * BYTES + 5] & 7) === SHADE) continue
    out.push([0, 1, 2].map((a) => f.floats[c * FLOATS + a]))
  }
  return out
}
/** The area of a piece's triangles. */
function areaOf(f: CraftFacets): number {
  let s = 0
  for (let t = 0; t < f.indices.length; t += 3) {
    const [a, b, c] = [0, 1, 2].map((i) => [0, 1, 2].map((k) => f.floats[f.indices[t + i] * FLOATS + k]))
    const u = [0, 1, 2].map((k) => b[k] - a[k]), v = [0, 1, 2].map((k) => c[k] - a[k])
    s += Math.hypot(u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]) / 2
  }
  return s
}
const one = (f: CraftField, p: number[]): CraftPiece => built(buildCraft(f, see, (q) => q[0] === p[0] && q[1] === p[1] && q[2] === p[2]))

afterEach(() => { CONNECT.on = false; BLOCK_RUN.on = true })

describe('placed materials read as blocks', () => {
  it('the switch is off: the app draws blocks', () => {
    expect(CONNECT.on).toBe(false)
  })

  it('every one fills its own cell and no more, in every arrangement: a lone block, a row, a wall, a post, a cube, on glowing rock', () => {
    for (const id of ALL) {
      const m = arrangements(id), f = fieldAt(readOf(m)), mine = placesOf(m, id)
      for (const p of mine) {
        const pc = one(f, p)
        if (id === HULL || id === CHROME || id === STRUT) {
          // Like faces side by side are drawn as one, and Struts in a line share one beam, by the first cell (build.ts
          // blockRect, strutBlock): its corners may lie in the next few cells of the same block, never outside them, and
          // never past its own 4-cell group.
          for (const q of pointsOf(pc.solid, pc.glass)) {
            const where = `${id} at ${p}: corner ${q.map((v) => v.toFixed(3))}`
            expect(mine.some((c) => [0, 1, 2].every((a) => q[a] >= c[a] - 0.03 && q[a] <= c[a] + 1.03)), where).toBe(true)
            for (let a = 0; a < 3; a++) {
              const g0 = p[a] & ~3
              expect(q[a], where).toBeGreaterThanOrEqual(g0 - 0.03)
              expect(q[a], where).toBeLessThanOrEqual(g0 + 4.03)
            }
          }
          continue
        }
        const { lo, hi } = boxOf(pc.solid, pc.glass)
        for (let a = 0; a < 3; a++) {
          // Nothing reaches out of its cell past a Hullplate boss's height (0.03).
          expect(lo[a], `${id} at ${p} axis ${a}`).toBeGreaterThanOrEqual(p[a] - 0.03)
          expect(hi[a], `${id} at ${p} axis ${a}`).toBeLessThanOrEqual(p[a] + 1.03)
        }
      }
    }
  })

  it('Hullplate and Chromeblade faces joined in short lines cover just what they cover one by one: no face left out, none drawn twice', () => {
    for (const id of [HULL, CHROME]) {
      const fields = [fieldAt(readOf(arrangements(id))), fieldOf(32, [0, 0, 0], (x, y, z) => (z === 5 && x >= 2 && x < 12 && y >= 2 && y < 12 ? id : (x === 6 && z === 6 && y >= 2 && y < 7) ? id : 0))]
      for (const f of fields) {
        const joined = built(buildCraft(f, see))
        BLOCK_RUN.on = false
        const single = built(buildCraft(f, see))
        BLOCK_RUN.on = true
        expect(joined.solid.indices.length, `${id}`).toBeLessThan(single.solid.indices.length)
        expect(areaOf(joined.solid), `${id}`).toBeCloseTo(areaOf(single.solid), 6)
      }
    }
  })

  it('a lone block reads as a block: it reaches out to its cell on every side (the Darkglass cube stands a hair inside it)', () => {
    for (const id of ALL) {
      const m = cells((box) => box(0, 0, 0, 0, 0, 0, id)), f = fieldAt(readOf(m)), [p] = placesOf(m, id), pc = one(f, p)
      const { lo, hi } = boxOf(pc.solid, pc.glass)
      for (let a = 0; a < 3; a++) {
        expect(hi[a] - lo[a], `${id} axis ${a}`).toBeGreaterThan(0.9)
        expect(lo[a] - p[a], `${id} axis ${a}`).toBeLessThan(0.06)
      }
    }
  })

  it('a Strut is its icon whatever it touches: six arms out to the six faces of its cell, alone, in a lattice, between two Hullplates or on a glowing block', () => {
    const cases = [
      cells((box) => box(0, 0, 0, 0, 0, 0, STRUT)),
      cells((box) => box(-1, -1, -1, 1, 1, 1, STRUT)),
      cells((box) => { box(-1, 0, 0, -1, 0, 0, HULL); box(0, 0, 0, 0, 0, 0, STRUT); box(1, 0, 0, 1, 0, 0, HULL) }),
      cells((box) => { box(0, -1, 0, 0, -1, 0, GLOW); box(0, 0, 0, 0, 0, 0, STRUT) }),
    ]
    let arms: number | null = null
    for (const m of cases) {
      // The lattice's Struts share their beams (a line of them, one beam): built whole, it reaches the faces of all 27 cells.
      const f = fieldAt(readOf(m)), lattice = m.size === 27, { lo, hi } = boxOf(lattice ? built(buildCraft(f, see)).solid : one(f, [16, 8, 16]).solid)
      for (let a = 0; a < 3; a++) {
        expect(lo[a] - [16, 8, 16][a] + (lattice ? 1 : 0)).toBeCloseTo(0.002, 3)
        expect(hi[a] - lo[a]).toBeCloseTo(lattice ? 2.996 : 0.996, 3)
      }
      if (lattice) continue
      const pc = one(f, [16, 8, 16])
      // The same piece each time but its ends: a steel face in the open, a flared foot against a block.
      const n = pc.solid.indices.length / 3
      arms ??= n
      expect(Math.abs(arms - n)).toBeLessThanOrEqual(32)
    }
    // The loose piece (the hotbar, the hand, the prize): a flared foot at every end, as on the approved sheet.
    const loose = built(buildCraft(fieldOf(1, [0, 0, 0], (x, y, z) => (x === 0 && y === 0 && z === 0 ? STRUT : 0)), see)).solid.indices.length / 3
    expect(loose - arms!).toBe(6 * 8)
  })

  it('a lone Mossweave is the same full green block as joined Mossweave: no pad', () => {
    const m = cells((box) => { box(-2, -1, -2, 2, -1, 2, STONE); box(0, 0, 0, 0, 0, 0, MOSS) }), f = fieldAt(readOf(m)), g = new Cells(f, see)
    expect(g.mossAlone([16, 8, 16])).toBeNull()
    const { lo, hi } = boxOf(one(f, [16, 8, 16]).solid)
    expect(lo).toEqual([16, 8, 16])
    expect(hi).toEqual([17, 9, 17])
  })

  it('Darkglass: touching blocks join into one body, and every block keeps its cut corner, in a row and in a 3 by 3 wall', () => {
    /** The cells with a cut corner: a polished facet of the cube, its cell in its colour bytes. */
    const cuts = (p: CraftPiece): Set<string> => {
      const out = new Set<string>(), b = p.glass.bytes
      for (let i = 0; i < b.length; i += BYTES) if ((b[i + 5] & 7) === CUBE && b[i + 4] === EMIT_SCALE) out.add(`${b[i]},${b[i + 1]},${b[i + 2]}`)
      return out
    }
    const row = cells((box) => box(0, 0, 0, 3, 0, 0, GLASS)), wall = cells((box) => box(0, 0, 0, 2, 2, 0, GLASS)), mass = cells((box) => box(0, 0, 0, 2, 2, 2, GLASS))
    expect(cuts(built(buildCraft(fieldAt(readOf(row)), see))).size).toBe(4)
    expect(cuts(built(buildCraft(fieldAt(readOf(wall)), see))).size).toBe(9)
    // In a cube of 27 the corner of a block closed in on all three sides is never seen, and is not drawn.
    expect(cuts(built(buildCraft(fieldAt(readOf(mass)), see))).size).toBe(19)
    // Joined: no face of the cube between two blocks of the wall but the walls of the cut corners (three corners each).
    const p = built(buildCraft(fieldAt(readOf(wall)), see)), f = p.glass
    let inner = 0
    for (let t = 0; t < f.indices.length; t += 3) {
      const at = (i: number): number[] => [0, 1, 2].map((a) => f.floats[f.indices[t + i] * FLOATS + a])
      const [a, b, c] = [at(0), at(1), at(2)]
      // A triangle lying on x = 17 or 18, or y = 9 or 10 (between two blocks of the wall).
      for (const [ax, v] of [[0, 17], [0, 18], [1, 9], [1, 10]] as const) if ([a, b, c].every((q) => Math.abs(q[ax] - v) < 1e-6)) inner++
    }
    // The cut corners' walls: on each of the six cells with a joined block to its left, and each of the six with one under
    // it; four of them two triangles, where the block's own bevel takes the wall's corner.
    expect(inner).toBe(16)
  })

  it('a Lens is a cut glass diamond with a lens in each open face, lit by any glowing block it touches, dark without one', () => {
    const alone = cells((box) => box(0, 0, 0, 0, 0, 0, LENS)), lit = cells((box) => { box(0, 0, 0, 0, 0, 0, LENS); box(1, 0, 0, 1, 0, 0, GLOW) })
    const glows = (p: CraftPiece): number => { let n = 0; for (let i = 0; i < p.solid.bytes.length; i += BYTES) if (p.solid.bytes[i + 4] > 0.5 * EMIT_SCALE) n++; return n }
    expect(glows(one(fieldAt(readOf(alone)), [16, 8, 16]))).toBe(0)
    expect(glows(one(fieldAt(readOf(lit)), [16, 8, 16]))).toBeGreaterThan(0)
  })

  it('a Coil block lies along its row, and a Thruster fires out of a bank, as before', () => {
    const row = cells((box) => box(0, 0, 0, 3, 0, 0, COIL)), g = new Cells(fieldAt(readOf(row)), see)
    expect(g.coilAxis([17, 8, 16])).toBe(0)
    const bank = cells((box) => { box(0, 0, 0, 2, 0, 0, HULL); box(0, 1, 0, 2, 1, 0, THRUSTER) }), h = new Cells(fieldAt(readOf(bank)), see)
    expect(h.fires([17, 9, 16])).toEqual([0, 1, 0])
  })
})

describe('walking on them', () => {
  it('every one stops you as a whole cell in every arrangement, the Strut too', () => {
    for (const id of ALL) {
      const m = arrangements(id), g = new Cells(fieldAt(readOf(m)), see)
      for (const p of placesOf(m, id)) expect(solidBoxes(g, p as [number, number, number]), `${id} at ${p}`).toEqual([[-0.5, -0.5, -0.5, 0.5, 0.5, 0.5]])
    }
  })
})

describe('their cost', () => {
  it('is priced at no less than they are built at, in every arrangement and mixed together', () => {
    const h = (x: number, y: number, z: number, s: number): number => { const r = Math.imul((x * 374761393 + y * 668265263 + z * 2147483647 + s * 1442695041) | 0, 1274126177); return ((r ^ (r >>> 16)) >>> 0) / 4294967296 }
    for (const id of ALL) {
      const fields = [
        fieldAt(readOf(arrangements(id))),
        fieldOf(32, [0, 0, 0], (x, y, z) => (z === 5 && x >= 2 && x < 12 && y >= 2 && y < 12 ? id : 0)),
        fieldOf(32, [0, 0, 0], (x, y, z) => (y === 5 && x >= 2 && x < 9 && z === 5 ? id : y === 4 ? GLOW : 0)),
        fieldOf(32, [0, 0, 0], (x, y, z) => (x < 10 && y < 10 && z < 10 ? [0, 0, id, id, HULL, GLASS, STRUT, LENS, STONE, GLOW][Math.floor(h(x, y, z, id) * 10)] : 0)),
      ]
      for (const f of fields) expect(corners(buildCraft(f, see)), `${id}`).toBeLessThanOrEqual(askOf(f, see).near)
    }
  }, 60_000)

  it('ten gateways and a ship\'s hangar of over 4,000 pieces keep every shape, within one chunk\'s limit', () => {
    const most = (fields: CraftField[]): number => Math.max(...fields.map((f) => { expect(planOf(f, see)).toBeNull(); return corners(buildCraft(f, see)) }))
    expect(most(chunksOf(TOWN))).toBeLessThan(0.4 * CORNERS_CHUNK)
    expect(most(chunksOf(HANGAR))).toBeLessThan(0.9 * CORNERS_CHUNK)
  }, 60_000)

  it('leaves a town and a hangar in sight together whole', () => {
    const all = [...chunksOf(TOWN), ...chunksOf(HANGAR), ...chunksOf(TOWN), ...chunksOf(HANGAR)]
    const m = new Map(all.map((f, k) => [k, { ...askOf(f, see), away: k, look: null }] as const))
    expect(new Set(craftLooks(m).values())).toEqual(new Set(['near']))
    expect([...m.values()].reduce((s, a) => s + a.near, 0)).toBeLessThanOrEqual(CORNERS_VIEW)
  }, 60_000)
})

describe('the old shapes', () => {
  it('are kept behind the switch: on, a lone Strut is a needle again and a lone Mossweave a pad; off, blocks', () => {
    const strut = fieldAt(readOf(cells((box) => box(0, 0, 0, 0, 0, 0, STRUT)))), moss = fieldAt(readOf(cells((box) => { box(-1, -1, -1, 1, -1, 1, STONE); box(0, 0, 0, 0, 0, 0, MOSS) })))
    const width = (f: CraftField): number => { const { lo, hi } = boxOf(one(f, [16, 8, 16]).solid); return hi[0] - lo[0] }
    CONNECT.on = true
    expect(width(strut)).toBeLessThan(0.3)
    expect(new Cells(moss, see).mossAlone([16, 8, 16])).not.toBeNull()
    expect(solidBoxes(new Cells(strut, see), [16, 8, 16])).not.toEqual([[-0.5, -0.5, -0.5, 0.5, 0.5, 0.5]])
    CONNECT.on = false
    expect(width(strut)).toBeGreaterThan(0.99)
    expect(new Cells(moss, see).mossAlone([16, 8, 16])).toBeNull()
  })
})

describe('the ships built of them', () => {
  /** A recipe placed in open space, then struck at each of its blocks with the Compiler's reach: it must compile to itself every time. */
  const compiles = (a: Arrangement): void => {
    const m = new Map<string, number>()
    for (let y = 0; y < a.size[1]; y++) for (let z = 0; z < a.size[2]; z++) for (let x = 0; x < a.size[0]; x++) { const id = a.cells[x + a.size[0] * (z + a.size[2] * y)]; if (id) m.set(`${x},${y},${z}`, id) }
    const read = readOf(m), want = encodeArrangement(a)
    for (const k of m.keys()) {
      const g = gather(read, k.split(',').map(Number) as [number, number, number], 16)
      expect(g.arrangement, k).not.toBeNull()
      expect(encodeArrangement(g.arrangement!), k).toEqual(want)
    }
    // And built as blocks: whole (no cube drawn plain), each crafted cell a block you stand on.
    for (const f of chunksOf(m)) {
      expect(planOf(f, see)).toBeNull()
      built(buildCraft(f, see))
      const g = new Cells(f, see)
      g.each(0, Uint8Array.from({ length: 256 }, (_, id) => Number(crafted(id))), (p) => expect(solidBoxes(g, p)).toEqual([[-0.5, -0.5, -0.5, 0.5, 0.5, 0.5]]))
    }
  }

  it('the Sailfin still compiles from its blocks, every one of them a block', () => {
    compiles(SAILFIN_BUILD)
  })

  it('the Brawler still compiles from its blocks, every one of them a block', () => {
    compiles(BRAWLER_BUILD)
  })
})

describe('facing out (the field draws the solid pieces front faces only)', () => {
  /** Each triangle's normal as stored, and as its corners wind. */
  const tris = (f: CraftFacets): { stored: number[]; wound: number[]; mid: number[]; pts: number[][] }[] => {
    const out = []
    for (let t = 0; t < f.indices.length; t += 3) {
      const [a, b, c] = [0, 1, 2].map((i) => [0, 1, 2].map((k) => f.floats[f.indices[t + i] * FLOATS + k]))
      const u = [0, 1, 2].map((k) => b[k] - a[k]), v = [0, 1, 2].map((k) => c[k] - a[k])
      out.push({ stored: [0, 1, 2].map((k) => f.signed[f.indices[t] * SIGNED + k]), wound: [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]], mid: [0, 1, 2].map((k) => (a[k] + b[k] + c[k]) / 3), pts: [a, b, c] })
    }
    return out
  }
  const dot = (p: number[], q: number[]): number => p[0] * q[0] + p[1] * q[1] + p[2] * q[2]

  it('a facet is turned to face away from the point or line it is given, toward it when inward, and drawn twice when both', () => {
    const k = new Kit()
    // Wound to face -z, at z = 1: away from the origin it must face +z.
    k.facing({ at: [0, 0, 0] }, () => k.quad([0, 0, 1], [0, 1, 1], [1, 1, 1], [1, 0, 1], STEEL))
    // At x = 2, wound to face +x: into a line along z through x = 5, so turned to -x; inward, toward the line, +x.
    k.facing({ line: [[5, 0, 0], [0, 0, 1]] }, () => k.quad([2, 0, 0], [2, 1, 0], [2, 1, 1], [2, 0, 1], STEEL))
    k.facing({ line: [[5, 0, 0], [0, 0, 1]], inward: true }, () => k.quad([2, 0, 0], [2, 1, 0], [2, 1, 1], [2, 0, 1], STEEL))
    k.facing({ both: true }, () => k.tri([0, 0, 3], [1, 0, 3], [0, 1, 3], STEEL))
    // In a frame the facing is the frame's: the point (0, 0, 0) of a frame at z = 9 is below a facet at z = 10.
    k.in({ o: [0, 0, 9], x: [1, 0, 0], y: [0, 1, 0], z: [0, 0, 1] }, () => k.facing({ at: [0, 0, 0] }, () => k.quad([0, 0, 1], [0, 1, 1], [1, 1, 1], [1, 0, 1], STEEL)))
    const t = tris(k.done())
    expect(t.length).toBe(2 + 2 + 2 + 2 + 2)
    for (const q of t) expect(dot(q.stored, q.wound)).toBeGreaterThan(0)
    expect(Math.sign(t[0].stored[2])).toBe(1)
    expect(Math.sign(t[2].stored[0])).toBe(-1)
    expect(Math.sign(t[4].stored[0])).toBe(1)
    expect([Math.sign(t[6].stored[2]), Math.sign(t[7].stored[2])].sort()).toEqual([-1, 1])
    expect(Math.sign(t[8].stored[2])).toBe(1)
  })

  it('every solid facet of every material, in every arrangement, winds the way its normal points', () => {
    for (const id of [HULL, CHROME, STRUT, COIL, THRUSTER, LENS, MOSS]) {
      const pc = built(buildCraft(fieldAt(readOf(arrangements(id))), see))
      for (const q of tris(pc.solid)) expect(dot(q.stored, q.wound)).toBeGreaterThan(0)
    }
  })

  it('a lone block in the open faces out of its cell: no solid facet of its outside looks into it', () => {
    // Its outermost facets (those out at its cell's faces) face out; inner ones are judged by the pictures (design/sheet.entry.ts
    // front=1). Not the Thruster: its bell's inside, out to the lip, faces in.
    for (const id of [HULL, CHROME, STRUT, COIL, LENS, MOSS]) {
      const pc = built(buildCraft(fieldOf(32, [0, 0, 0], (x, y, z) => (x === 5 && y === 5 && z === 5 ? id : x === 20 && y === 20 && z === 20 ? 1 : 0)), see))
      // Drawn both sides (a Lens's bezel, seen through its glass from across): its plane faces both ways.
      const all = tris(pc.solid), ways = new Map<string, Set<number>>()
      const plane = (q: { stored: number[]; mid: number[] }): [string, number] => {
        const l = Math.hypot(...q.stored), n = q.stored.map((v) => v / l), s = Math.sign(n.find((v) => Math.abs(v) > 0.01) ?? 1)
        return [`${n.map((v) => (v * s).toFixed(2))} ${(dot(n, q.mid) * s).toFixed(3)}`, s]
      }
      for (const q of all) { const [k, s] = plane(q); ways.set(k, (ways.get(k) ?? new Set()).add(s)) }
      for (const q of all) {
        if (ways.get(plane(q)[0])!.size > 1) continue
        const w = q.mid.map((v) => v - 5.5), far = Math.max(...w.map(Math.abs))
        // Out at its faces, and not edge on to the middle.
        if (far < 0.46 || Math.abs(dot(q.stored, w)) < 0.05 * Math.hypot(...q.stored) * Math.hypot(...w)) continue
        expect(dot(q.stored, w), `${id} at ${q.mid.map((v) => v.toFixed(3))}`).toBeGreaterThan(0)
      }
    }
  })
  it('a Well Core in the blocks look is drawn, wound the way its normals point, its heart facing out', () => {
    for (let id = WELL_LO; id <= WELL_HI; id++) {
      const pc = built(buildCraft(fieldOf(32, [0, 0, 0], (x, y, z) => (x === 5 && y === 5 && z === 5 ? id : x === 20 && y === 20 && z === 20 ? 1 : 0)), see))
      const all = tris(pc.solid), r = wellHeart(id - WELL_LO)
      expect(all.length).toBeGreaterThan(50)
      for (const q of all) {
        expect(dot(q.stored, q.wound)).toBeGreaterThan(0)
        // The heart's facets: all three corners on its ball.
        const w = q.mid.map((v) => v - 5.5)
        if (q.pts.every((t) => Math.abs(Math.hypot(...t.map((v) => v - 5.5)) - r) < 2e-4)) expect(dot(q.stored, w)).toBeGreaterThan(0)
      }
    }
  })
  it('a Well in the blocks look is drawn, wound the way its normals point, its housing facing out', () => {
    for (let id = WELL_ITEM_LO; id <= WELL_ITEM_HI; id++) {
      const pc = built(buildCraft(fieldOf(32, [0, 0, 0], (x, y, z) => (x === 5 && y === 5 && z === 5 ? id : x === 20 && y === 20 && z === 20 ? 1 : 0)), see))
      const all = tris(pc.solid)
      expect(all.length).toBeGreaterThan(100)
      for (const q of all) {
        expect(dot(q.stored, q.wound)).toBeGreaterThan(0)
        // The housing's frame on each face: all three corners on the face's plane.
        const w = q.mid.map((v) => v - 5.5)
        for (let a = 0; a < 3; a++) if (q.pts.every((t) => Math.abs(Math.abs(t[a] - 5.5) - WELL_HOUSING) < 1e-4 && Math.sign(t[a] - 5.5) === Math.sign(w[a]))) expect(Math.sign(q.stored[a])).toBe(Math.sign(w[a]))
      }
      expect(solidBoxes(new Cells(fieldOf(32, [0, 0, 0], (x, y, z) => (x === 5 && y === 5 && z === 5 ? id : 0)), see), [5, 5, 5])[0][3]).toBeCloseTo(WELL_HOUSING + 0.02, 5)
    }
  })
})
