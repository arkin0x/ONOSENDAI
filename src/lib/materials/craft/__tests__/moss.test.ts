/**
 * moss.test.ts - Mossweave in the world (owner, 2026-12-25: needle velvet, cheap to draw): a sheet is flat panels with
 * the pile drawn on them, real points only where it ends, one alone a low burr; and a sheet is walked on as whole cells.
 */
import '../../../../test/materialsOn'
import { describe, expect, it } from 'vitest'
import { clearTable } from '../../../terrain/blocks'
import { buildCraft } from '../build'
import { Cells, fieldOf, MOSS, type CraftField } from '../cells'
import { BYTES, VELVET, type V } from '../kit'
import { askOf, CORNERS_CHUNK } from '../limit'
import { solidBoxes } from '../solid'

const see = clearTable(), ROCK = 1
type Read = (x: number, y: number, z: number) => number
const field = (read: Read, look?: 'far'): CraftField => ({ ...fieldOf(32, [0, 0, 0], read), ...(look ? { look } : {}) })
const corners = (f: CraftField): number => { const p = buildCraft(f, see); return p && p !== 'blocks' ? (p.solid.bytes.length + p.glass.bytes.length) / BYTES : 0 }
/** How many corners carry the pile's pattern. */
const pile = (f: CraftField): number => { const p = buildCraft(f, see); if (!p || p === 'blocks') return 0; let n = 0; for (let i = 5; i < p.solid.bytes.length; i += BYTES) if ((p.solid.bytes[i] & 7) === VELVET) n++; return n }

/** A sheet 10 by 10 lying in a rock floor, flush with it: only its top shows. */
const inlaid: Read = (x, y, z) => (y < 10 ? ROCK : y === 10 ? (x >= 10 && x < 20 && z >= 10 && z < 20 ? MOSS : ROCK) : 0)
/** The same sheet standing free as a wall one cell thick. */
const wall: Read = (x, y, z) => (z === 15 && x >= 10 && x < 20 && y >= 10 && y < 20 ? MOSS : 0)
/** A room 16 by 16 by 16 cut in rock and lined on all six sides. */
const room: Read = (x, y, z) => { const inside = (v: number, pad: number): boolean => v >= 8 - pad && v < 24 + pad; return [x, y, z].every((v) => inside(v, 0)) ? 0 : [x, y, z].every((v) => inside(v, 1)) ? MOSS : ROCK }

describe('Mossweave in the world', () => {
  it('a sheet set in the ground is one flat panel a cell with the pile drawn on it, and a lit seam where it meets the rock', () => {
    const f = field(inlaid)
    expect(pile(f)).toBe(400)
    // Forty edges against the rock, a narrow bevel each, and no points into the rock.
    expect(corners(f)).toBe(400 + 4 * 40)
  })

  it('a wall 10 by 10 standing free has points only round its rim, and costs about what the plan said', () => {
    const f = field(wall), n = corners(f)
    // Two sides of 100 panels, the rim's own faces, and at each of the rim's edges a bevel and two points.
    expect(n).toBeGreaterThan(800)
    expect(n).toBeLessThan(6000)
    // From far off the rim's points and bevels are left out.
    expect(corners(field(wall, 'far'))).toBe(4 * (200 + 40))
  })

  it('a room lined on all six sides is under a tenth of what one chunk may ask for', () => {
    const n = corners(field(room))
    expect(n).toBe(4 * 6 * 16 * 16)
    expect(n).toBeLessThan(CORNERS_CHUNK / 10)
  })

  it('is priced at no less than it costs, so the limit holds', () => {
    for (const read of [inlaid, wall, room]) { const f = field(read); expect(askOf(f, see).near).toBeGreaterThanOrEqual(corners(f)) }
  })

  it('one alone is a low burr of points, about 140 corners, on what it leans on', () => {
    const on: Read = (x, y, z) => (y === 10 && x === 15 && z === 15 ? MOSS : y < 10 ? ROCK : 0)
    const n = corners(field(on))
    expect(n).toBeGreaterThan(60)
    expect(n).toBeLessThanOrEqual(140)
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
