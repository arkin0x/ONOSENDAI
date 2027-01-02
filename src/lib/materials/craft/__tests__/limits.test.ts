/**
 * limits.test.ts - what one chunk of crafted blocks, and the whole view, may ask for (limit.ts, terrain/craftBudget.ts):
 * builds somebody would make keep every shape, and nothing goes past the limit however the blocks lie.
 */

import '../../../../test/materialsOn'
import { CONNECT } from '../cells'

// The shapes that change with the arrangement, kept behind the switch (cells.ts CONNECT; the app draws blocks: blocks.test.ts).
CONNECT.on = true
import { describe, expect, it, vi } from 'vitest'

vi.hoisted(() => {
  const m = new Map<string, string>()
  ;(globalThis as { localStorage?: Storage }).localStorage = {
    get length() { return m.size }, clear: () => m.clear(), getItem: (k: string) => m.get(k) ?? null, key: (i: number) => [...m.keys()][i] ?? null,
    removeItem: (k: string) => { m.delete(k) }, setItem: (k: string, v: string) => { m.set(k, String(v)) },
  }
})

import { buildCraft } from '../build'
import { CHROME, COIL, GLASS, HULL, LENS, MOSS, STRUT, THRUSTER, type CraftField } from '../cells'
import { BYTES, FLOATS, SIGNED } from '../kit'
import { askOf, BOXES_CUBE, CORNERS_CHUNK, CORNERS_HARD, CORNERS_VIEW, planOf } from '../limit'
import { checkered, chunksOf, full, HANGAR, jumble, TOWN } from './builds'
import { clearTable } from '../../../terrain/blocks'
import { handleBlocks } from '../../../terrain/blocksJob'
import { chunkOf } from '../../../terrain/coords'
import { craftWallItems } from '../../../terrain/walls'
import { CHUNK_CELLS, TerrainWorld } from '../../../terrain/world'
import { craftLooks, CRAFT_FAR, type CraftAsk } from '../../../../terrain/craftBudget'

const see = clearTable()
const ALL = [HULL, CHROME, GLASS, STRUT, COIL, THRUSTER, LENS, MOSS]
/** Corners a build comes to: 0 where it is drawn as other blocks are. */
const corners = (f: CraftField): number => { const p = buildCraft(f, see); return p && p !== 'blocks' ? (p.solid.bytes.length + p.glass.bytes.length) / BYTES : 0 }
/** The longest one chunk's shapes may take here, on a busy machine: well under a second on a phone's worker once warm. */
const MOST_MS = 6000

/** What the facets of a piece enclose, each turned outward: the cells inside, when it is closed. */
function volume(p: { floats: Float32Array; indices: ArrayLike<number> }): number {
  const at = (i: number): number[] => [0, 1, 2].map((a) => p.floats[p.indices[i] * FLOATS + a])
  let six = 0
  for (let t = 0; t < p.indices.length; t += 3) {
    const [u, v, w] = [at(t), at(t + 1), at(t + 2)]
    six += u[0] * (v[1] * w[2] - v[2] * w[1]) + u[1] * (v[2] * w[0] - v[0] * w[2]) + u[2] * (v[0] * w[1] - v[1] * w[0])
  }
  return six / 6
}

describe('one chunk', () => {
  it('a corner is 48 bytes, so the most a chunk can hold is 12.5 MB', () => {
    expect(4 * FLOATS + SIGNED + BYTES).toBe(48)
    expect(CORNERS_HARD * 48).toBeLessThan(12.5e6)
  })

  it('ten gateways and a ship\'s hangar of over 4,000 pieces keep every shape, with room to spare', () => {
    expect([TOWN.size, HANGAR.size]).toEqual([1960, 4257])
    const most = (fields: CraftField[]): number => Math.max(...fields.map((f) => { expect(planOf(f, see)).toBeNull(); return corners(f) }))
    expect(most(chunksOf(TOWN))).toBe(22612)
    expect(most(chunksOf(HANGAR))).toBe(76928)
    expect(2.5 * 76928).toBeLessThan(CORNERS_CHUNK)
  })

  it('full of any one of them, with full neighbours, stays under the limit, and quickly', () => {
    for (const id of ALL) {
      const t = performance.now()
      expect(corners(full(id)), `${id}`).toBeLessThanOrEqual(CORNERS_CHUNK)
      expect(performance.now() - t, `${id}`).toBeLessThan(MOST_MS)
    }
  }, 60_000)

  it('full of holes, or of everything at once, stays under it too: dearest first in plain blocks, or as other blocks are', () => {
    for (const id of ALL) expect(buildCraft(checkered(id), see), `${id}`).toBe('blocks')
    for (let k = 1; k <= 24; k++) {
      const f = jumble(k, 0.04 * k), n = corners(f)
      expect(n, `${k}`).toBeLessThanOrEqual(CORNERS_HARD)
      // The price is near what is built, so no build meets the hard stop.
      expect(buildCraft(f, see) === 'blocks', `${k}`).toBe(planOf(f, see) === 'blocks')
    }
  }, 120_000)

  it('is the same however often it is asked: every device draws one chunk alike', () => {
    const f = jumble(5), a = buildCraft(f, see), b = buildCraft(jumble(5), see)
    expect(a).toEqual(b)
  }, 60_000)

  it('asked for plain is sealed blocks alone, closed on every side that shows', () => {
    const f = chunksOf(HANGAR)[0], p = buildCraft({ ...f, look: 'plain' }, see)
    if (!p || p === 'blocks') throw new Error('not drawn')
    expect(p.glass.indices.length).toBe(0)
    expect((p.solid.bytes.length) / BYTES).toBeLessThanOrEqual(askOf(f, see).plain)
    // Every corner on a cell's own corner, and every facet turned outward: the volume inside comes to the cells it stands for.
    expect(p.solid.floats.filter((_, i) => i % FLOATS < 3).every(Number.isInteger)).toBe(true)
    // The hangar runs on into the next chunks, whose own cubes close it there.
    expect(volume(p.solid)).toBeGreaterThan(0)
  })

  it('asked for plain, a lone block of them holds exactly the cells it stands for', () => {
    const m = new Map<string, number>()
    for (let x = 3; x < 12; x++) for (let y = 5; y < 11; y++) for (let z = -3; z < 14; z++) m.set(`${x},${y},${z}`, HULL)
    const [f] = chunksOf(m), p = buildCraft({ ...f, look: 'plain' }, see)
    if (!p || p === 'blocks') throw new Error('not drawn')
    expect(volume(p.solid)).toBeCloseTo(9 * 6 * 17, 3)
  })

  it('past the limit even plain, its cells are left to the ordinary block mesh', () => {
    const f = checkered(STRUT), blocks = new Uint8Array(CHUNK_CELLS), borders = [null, null, null, null, null, null] as never
    for (let c = 0; c < CHUNK_CELLS; c++) blocks[c] = ((c & 31) + ((c >> 5) & 31) + (c >> 10)) & 1 ? STRUT : 0
    const quads = (craft?: CraftField): number => { const { answer: a } = handleBlocks({ type: 'mesh', id: 1, blocks: blocks.slice(), borders, craft }); if (a.type !== 'mesh') throw new Error('no mesh'); expect(a.craft).toBeNull(); return a.mesh.quads }
    expect(quads(f)).toBe(quads())
    expect(quads(f)).toBeGreaterThan(0)
  })
})

describe('the whole view', () => {
  const ask = (away: number, look: CraftAsk['look'] = null, near = CORNERS_CHUNK): CraftAsk => ({ near, plain: near / 4, away, look })
  const spent = (m: Map<number, CraftAsk>): number => [...craftLooks(m)].reduce((n, [k, l]) => n + (l === 'blocks' ? 0 : l === 'plain' ? m.get(k)!.plain : m.get(k)!.near), 0)

  it('stays under its own limit with every chunk of the field full, the nearest drawn whole', () => {
    const m = new Map(Array.from({ length: 125 }, (_, k) => [k, ask(k, null, 90_000)] as const)), looks = craftLooks(m)
    expect(spent(m)).toBeLessThanOrEqual(CORNERS_VIEW)
    expect(looks.get(0)).toBe('near')
    expect(looks.get(124)).toBe('blocks')
    expect(new Set(looks.values())).toEqual(new Set(['near', 'plain', 'blocks']))
    expect(CORNERS_VIEW * 48).toBeLessThan(60e6)
  })

  it('leaves a town and a hangar in sight together whole', () => {
    const all = [...chunksOf(TOWN), ...chunksOf(HANGAR), ...chunksOf(TOWN), ...chunksOf(HANGAR)]
    const m = new Map(all.map((f, k) => [k, { ...askOf(f, see), away: k, look: null }] as const))
    expect(new Set(craftLooks(m).values())).toEqual(new Set(['near']))
  })

  it('does not flicker: neither at the middle distance nor between two chunks after the same room', () => {
    const [near, far] = CRAFT_FAR, mid = (near + far) / 2
    expect(craftLooks(new Map([[0, ask(mid, 'near')]])).get(0)).toBe('near')
    expect(craftLooks(new Map([[0, ask(mid, 'far')]])).get(0)).toBe('far')
    const two = (a: CraftAsk['look'], b: CraftAsk['look'], d: number): Map<number, CraftAsk> => new Map([[0, { near: CORNERS_VIEW, plain: 1000, away: 10 + d, look: a }], [1, { near: CORNERS_VIEW, plain: 1000, away: 10, look: b }]])
    expect(craftLooks(two('near', 'blocks', 4)).get(0)).toBe('near')
    expect(craftLooks(two('near', 'blocks', 12)).get(1)).toBe('near')
  })
})

describe('walking on them', () => {
  const AXES = { right: { axis: 'x', dir: 1 }, up: { axis: 'y', dir: 1 }, out: { axis: 'z', dir: 1 } } as const
  /** A field of 27 chunks, each cell what `id` says. */
  const worldOf = (id: (x: number, y: number, z: number) => number): TerrainWorld => {
    const w = new TerrainWorld(chunkOf(0x1234560n, 0x2345670n, 0x3456780n, 0) as never, AXES as never)
    for (const cx of [-1, 0, 1]) for (const cy of [-1, 0, 1]) for (const cz of [-1, 0, 1]) {
      const s = w.slotAt(cx, cy, cz, true)!, b = new Uint8Array(CHUNK_CELLS)
      for (let c = 0; c < CHUNK_CELLS; c++) b[c] = id((c & 31) + 32 * cx, (c >> 10) + 32 * cy, ((c >> 5) & 31) + 32 * cz)
      w.setBlocks(s.key, b, b.slice())
    }
    return w
  }
  const boxes = (w: TerrainWorld): number[] => craftWallItems(w, w.slotAt(0, 0, 0)!).map((i) => i.shard.vertices.length / 8)

  it('a cube has a few boxes however full it is, and is made on the page quickly', () => {
    for (const id of ALL) for (const holes of [false, true]) {
      const w = worldOf((x, y, z) => (holes && (x + y + z) & 1 ? 0 : id)), t = performance.now(), all = boxes(w)
      expect(performance.now() - t, `${id}`).toBeLessThan(MOST_MS)
      expect(Math.max(...all), `${id}`).toBeLessThanOrEqual(BOXES_CUBE)
      // Struts through and through are walked on as the plain blocks they are drawn as: one box a cube.
      if (id === STRUT && !holes) expect(Math.min(...all)).toBe(1)
    }
  }, 60_000)

  it('a town\'s pieces keep their own boxes', () => {
    const w = worldOf((x, y, z) => TOWN.get(`${x},${y},${z}`) ?? 0)
    expect(Math.max(...boxes(w))).toBeLessThan(BOXES_CUBE / 2)
  })

  it('one block changed in a full chunk makes only the cubes near it again', () => {
    const w = worldOf(() => STRUT), slot = w.slotAt(0, 0, 0)!, before = craftWallItems(w, slot)
    w.setCs(4, 4, 4, 0)
    const after = craftWallItems(w, slot), kept = new Set(before)
    expect(after.filter((i) => !kept.has(i)).length).toBeLessThanOrEqual(8)
    expect(after).not.toEqual(before)
    expect(craftWallItems(w, slot)).toBe(after)
  })
})
