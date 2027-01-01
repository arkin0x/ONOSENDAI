/**
 * moss.test.ts - Mossweave in the world (owner, 2026-12-25: needle velvet, cheap to draw): a sheet is flat panels with
 * the pile drawn on them, a lit bevel where it ends and no points anywhere (owner, later that day: "i dont like the
 * polygonal spikes"), one alone a low pad; and a sheet is walked on as whole cells.
 */
import '../../../../test/materialsOn'
import { CONNECT } from '../cells'

// The shapes that change with the arrangement, kept behind the switch (cells.ts CONNECT; the app draws blocks: blocks.test.ts).
CONNECT.on = true
import { describe, expect, it } from 'vitest'
import { clearTable } from '../../../terrain/blocks'
import { buildCraft } from '../build'
import { Cells, fieldOf, MOSS, type CraftField } from '../cells'
import { BYTES, FLOATS, VELVET, type V } from '../kit'
import { askOf, CORNERS_CHUNK } from '../limit'
import { solidBoxes } from '../solid'
import { VINE_FLOATS } from '../vines'

const see = clearTable(), ROCK = 1
type Read = (x: number, y: number, z: number) => number
const field = (read: Read, look?: 'far'): CraftField => ({ ...fieldOf(32, [0, 0, 0], read), ...(look ? { look } : {}) })
const corners = (f: CraftField): number => { const p = buildCraft(f, see); return p && p !== 'blocks' ? (p.solid.bytes.length + p.glass.bytes.length) / BYTES : 0 }
/** How many corners carry the pile's pattern. */
const pile = (f: CraftField): number => { const p = buildCraft(f, see); if (!p || p === 'blocks') return 0; let n = 0; for (let i = 5; i < p.solid.bytes.length; i += BYTES) if ((p.solid.bytes[i] & 7) === VELVET) n++; return n }
/** The box everything drawn fits in: [least x, y, z, most x, y, z]. */
const reach = (f: CraftField): number[] => {
  const p = buildCraft(f, see), b = [Infinity, Infinity, Infinity, -Infinity, -Infinity, -Infinity]
  if (!p || p === 'blocks') return b
  for (let i = 0; i < p.solid.floats.length; i += FLOATS) for (let a = 0; a < 3; a++) { const v = p.solid.floats[i + a]; b[a] = Math.min(b[a], v); b[a + 3] = Math.max(b[a + 3], v) }
  return b
}

/** A sheet 10 by 10 lying in a rock floor, flush with it: only its top shows. */
const inlaid: Read = (x, y, z) => (y < 10 ? ROCK : y === 10 ? (x >= 10 && x < 20 && z >= 10 && z < 20 ? MOSS : ROCK) : 0)
/** The same sheet standing free as a wall one cell thick. */
const wall: Read = (x, y, z) => (z === 15 && x >= 10 && x < 20 && y >= 10 && y < 20 ? MOSS : 0)
/** A room 16 by 16 by 16 cut in rock and lined on all six sides. */
const room: Read = (x, y, z) => { const inside = (v: number, pad: number): boolean => v >= 8 - pad && v < 24 + pad; return [x, y, z].every((v) => inside(v, 0)) ? 0 : [x, y, z].every((v) => inside(v, 1)) ? MOSS : ROCK }

describe('Mossweave in the world', () => {
  it('grows vines from the faces open to the air and from no other', () => {
    const vines = (f: CraftField, only?: (p: V) => boolean): number[][] => { const p = buildCraft(f, see, only), v = p && p !== 'blocks' ? p.vines : undefined; return v ? Array.from({ length: v.length / VINE_FLOATS }, (_, i) => Array.from(v.subarray(i * VINE_FLOATS, (i + 1) * VINE_FLOATS))) : [] }
    // Set in the ground only its top shows: dozens a face, every one rooted on the top plane and looking up, none on the sides the rock covers.
    const top = vines(field(inlaid))
    expect(top.length).toBeGreaterThan(100 * 40); expect(top.length).toBeLessThanOrEqual(100 * 60)
    for (const a of top) { expect(a[1]).toBeCloseTo(11, 5); expect(a[18]).toBe(2) }
    // A wall standing free: both sides, its ends and its top, and nothing hanging under it.
    const dirs = new Set(vines(field(wall)).map((a) => a[18]))
    expect([...dirs].sort()).toEqual([0, 1, 2, 4, 5])
    // None from far off, and none when only some cells are asked for.
    expect(vines(field(inlaid, 'far'))).toEqual([])
    expect(vines(field(inlaid), () => true)).toEqual([])
  })

  it('a sheet set in the ground is one flat panel a cell with the pile drawn on it, and a lit seam where it meets the rock', () => {
    const f = field(inlaid)
    expect(pile(f)).toBe(400)
    // Forty edges against the rock, a narrow bevel each, and no points into the rock.
    expect(corners(f)).toBe(400 + 4 * 40)
  })

  it('a wall 10 by 10 standing free is its panels and a lit bevel round its rim, and nothing more', () => {
    const f = field(wall)
    // Two sides of 100 panels with a bevel at each of their 40 rim edges; the rim's own 40 faces with a bevel along both
    // long edges; and at the wall's four corners, where two rim faces meet, a bevel on each.
    expect(corners(f)).toBe(4 * (200 + 80 + 40 + 80 + 8))
    // From far off the bevels are left out.
    expect(corners(field(wall, 'far'))).toBe(4 * (200 + 40))
  })

  it('has no points: nothing of a free wall reaches past its own cells', () => {
    const b = reach(field(wall)), far = reach(field(wall, 'far'))
    // Flat panels alone (far off) fill the wall's cells exactly; near, with the bevels, it is the same box. A point leaned 0.1 to 0.2 of a cell out of it.
    for (let a = 0; a < 6; a++) expect(b[a]).toBeCloseTo(far[a], 5)
    expect([far[3] - far[0], far[4] - far[1], far[5] - far[2]].map((v) => Math.round(v * 1e4) / 1e4)).toEqual([10, 10, 1])
  })

  it('a room lined on all six sides is under a tenth of what one chunk may ask for', () => {
    const n = corners(field(room))
    expect(n).toBe(4 * 6 * 16 * 16)
    expect(n).toBeLessThan(CORNERS_CHUNK / 10)
  })

  it('is priced at no less than it costs, so the limit holds', () => {
    for (const read of [inlaid, wall, room]) { const f = field(read); expect(askOf(f, see).near).toBeGreaterThanOrEqual(corners(f)) }
  })

  it('one alone is a low six-sided pad with a lit bevel round its foot, no points, on what it leans on', () => {
    const on: Read = (x, y, z) => (y === 10 && x === 15 && z === 15 ? MOSS : y < 10 ? ROCK : 0)
    // Six bevel faces of four corners and six of the pile's of three.
    expect(corners(field(on))).toBe(6 * 4 + 6 * 3)
    // Low: under a tenth of a cell high (the points stood a third of a cell), and inside its own cell.
    const b = reach(field(on))
    expect(b[4] - b[1]).toBeGreaterThan(0.05)
    expect(b[4] - b[1]).toBeLessThan(0.1)
    expect(Math.max(b[3] - b[0], b[5] - b[2])).toBeLessThan(0.7)
    const g = new Cells(field(on), see), p: V = [15, 10, 15]
    expect(g.mossAlone(p)).toEqual([0, -1, 0])
    const [box] = solidBoxes(g, p)
    expect([box[1], box[4]]).toEqual([-0.5, -0.3])
  })

  it('a sheet is walked on as whole cells', () => {
    const g = new Cells(field(wall), see)
    expect(solidBoxes(g, [12, 12, 15])).toEqual([[-0.5, -0.5, -0.5, 0.5, 0.5, 0.5]])
    expect(solidBoxes(g, [10, 10, 15])).toEqual([[-0.5, -0.5, -0.5, 0.5, 0.5, 0.5]])
  })

  it('is the same however often it is asked', () => {
    const a = buildCraft(field(wall), see), b = buildCraft(field(wall), see)
    expect(a && a !== 'blocks' && b && b !== 'blocks' && Buffer.from(a.solid.bytes).equals(Buffer.from(b.solid.bytes)) && Buffer.from(a.solid.floats.buffer).equals(Buffer.from(b.solid.floats.buffer))).toBe(true)
  })
})
