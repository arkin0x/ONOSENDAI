/**
 * terrainLoadParts.test.ts - the parts that make a heavily changed chunk
 * load faster draw exactly what they drew before:
 *
 * - the Stack per cell (blockLayer.ts resolveStack) gives what the per-cell
 *   Map it replaced gave (kept here as the reference), over layers with
 *   ranks, follows, a home and Crew lists;
 * - a chunk drawn again (world.ts setBlocks) marks for a new mesh the chunks
 *   changing its cells one by one would (setCs), and for new light at least
 *   those; drawn again unchanged, nothing;
 * - the field's blocks client (blocksClient.ts) makes a chunk's ground once
 *   and gives every caller its own copy.
 */

import { describe, expect, it, vi } from 'vitest'

const made = { n: 0 }
vi.mock('../makeBlocksClient', async (orig) => {
  const real = await orig<typeof import('../makeBlocksClient')>()
  return {
    ...real,
    makeBlocksClient: () => {
      const c = real.makeBlocksClient()
      return { ...c, generateChunk: (...a: Parameters<typeof c.generateChunk>) => { made.n++; return c.generateChunk(...a) } }
    },
  }
})

import { CELLS, type ChunkBase } from '../coords'
import { ownRank, resolveStack, withinRank, type DecodedPlane, type StackLayer, type StackView } from '../blockLayer'
import { TerrainWorld } from '../world'
import { generate } from '../generate'
import { generateChunk } from '../blocksClient'
import type { ViewAxes } from '../../space'

let seed = 99
const rnd = (): number => { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return seed / 0x7fffffff }
const hex = (n: number): string => n.toString(16).padStart(64, '0')

/** The Stack per cell as it was worked out before (a Map of the layers that changed each cell): the reference. */
function referenceStack(layers: readonly StackLayer[], plane: 0 | 1, v: StackView): { values: Int32Array; from: Int32Array; rank: Int8Array } {
  const values = new Int32Array(CELLS).fill(-1)
  const from = new Int32Array(CELLS).fill(-1)
  const rank = new Int8Array(CELLS)
  const planes = layers.map((l) => l.planes.find((p) => p.plane === plane) ?? null)
  const own = layers.map((l) => ownRank(l.author, v))
  const lists = new Map<string, Set<string>>()
  const newestOf = new Map<string, StackLayer>()
  for (const l of layers) { const n = newestOf.get(l.author); if (!n || withinRank(l, n) < 0) newestOf.set(l.author, l) }
  for (const [a, l] of newestOf) lists.set(a, new Set(l.cobuilders.filter((c) => c !== a)))
  const touching = new Map<number, number[]>()
  planes.forEach((pl, i) => { if (pl) for (const c of pl.changed) { const t = touching.get(c); if (t) t.push(i); else touching.set(c, [i]) } })
  for (const [c, list] of touching) {
    let best = -1
    let bestRank = 9
    for (const i of list) {
      let r = own[i]
      for (const j of list) {
        const a = layers[j].author
        if (a !== layers[i].author && own[j] < r && lists.get(a)?.has(layers[i].author)) r = own[j]
      }
      if (best < 0 || r < bestRank || (r === bestRank && withinRank(layers[i], layers[best]) < 0)) { best = i; bestRank = r }
    }
    values[c] = planes[best]!.values[c]
    from[c] = best
    rank[c] = bestRank
  }
  return { values, from, rank }
}

function randomLayer(i: number, author: string, cobuilders: string[], changes: number, createdAt: number): StackLayer {
  const values = new Int32Array(CELLS)
  const changed = new Set<number>()
  while (changed.size < changes) changed.add(Math.floor(rnd() * CELLS))
  for (const c of changed) values[c] = 1 + Math.floor(rnd() * 40)
  const pl: DecodedPlane = { plane: 0, survey: rnd() < 0.5, ground: 2, surveyed: createdAt, values, changed: [...changed].sort((a, b) => a - b) }
  return { id: hex(1000 + i), author, builder: hex(2000 + i), createdAt, cobuilders, planes: [pl] }
}

describe('the Stack per cell', () => {
  it('gives the same values, layers and ranks as the per-cell Map it replaced', { timeout: 30_000 }, () => {
    for (let round = 0; round < 12; round++) {
      const authors = Array.from({ length: 2 + Math.floor(rnd() * 6) }, (_, i) => hex(1 + i + 10 * round))
      const me = authors[0]
      const v: StackView = { me, follows: new Set(authors.filter(() => rnd() < 0.4)), home: (a) => a === authors[1] && round % 3 === 0 }
      const layers: StackLayer[] = []
      const n = 2 + Math.floor(rnd() * 8)
      for (let i = 0; i < n; i++) {
        const author = authors[Math.floor(rnd() * authors.length)]
        const crew = authors.filter((a) => a !== author && rnd() < 0.5)
        // Same dates now and then, so the order within a rank falls to author, key and id.
        layers.push(randomLayer(i + 100 * round, author, crew, 200 + Math.floor(rnd() * 4000), 1_790_000_000 + Math.floor(rnd() * 4)))
      }
      const got = resolveStack(layers, 0, v)
      const want = referenceStack(layers, 0, v)
      // Cell by cell (a deep compare of three 32,768-cell arrays a round is slow on a busy machine).
      let differ = 0
      for (let c = 0; c < CELLS; c++) if (got.values[c] !== want.values[c] || got.from[c] !== want.from[c] || got.rank[c] !== want.rank[c]) differ++
      expect(differ).toBe(0)
    }
  })
})

const AXES: ViewAxes = { right: { axis: 'x', dir: 1 }, up: { axis: 'y', dir: 1 }, out: { axis: 'z', dir: 1 } }
const ORIGIN: ChunkBase = { x: 1n << 40n, y: 1n << 40n, z: 1n << 40n, plane: 0 }

/** A world with a 3 by 4 by 3 block of chunks, each holding random blocks, every mark taken. */
function worldOf(): { w: TerrainWorld; blocks: Map<string, Uint8Array> } {
  const w = new TerrainWorld(ORIGIN, AXES)
  const blocks = new Map<string, Uint8Array>()
  for (let y = -2; y <= 1; y++) for (let z = -1; z <= 1; z++) for (let x = -1; x <= 1; x++) {
    const slot = w.slotAt(x, y, z, true)!
    const b = new Uint8Array(CELLS)
    for (let c = 0; c < CELLS; c += 7) b[c] = 1 + (c % 5)
    blocks.set(slot.key, b)
    w.setBlocks(slot.key, new Uint8Array(CELLS), b.slice())
  }
  for (const s of w.slots) { s.dirty = false; s.lightDirty = false }
  return { w, blocks }
}

const marks = (w: TerrainWorld): { mesh: string[]; light: string[] } => ({
  mesh: w.slots.filter((s) => s.dirty).map((s) => s.key).sort(),
  light: w.slots.filter((s) => s.lightDirty).map((s) => s.key).sort(),
})

describe('a chunk drawn again', () => {
  it('drawn again unchanged marks nothing and keeps its version', () => {
    const { w, blocks } = worldOf()
    const slot = w.slotAt(0, 0, 0)!
    const v = slot.version
    w.setBlocks(slot.key, slot.generated!, blocks.get(slot.key)!.slice())
    expect(marks(w)).toEqual({ mesh: [], light: [] })
    expect(slot.version).toBe(v)
  })

  it('marks for a new mesh exactly what changing its cells one by one would, and for light at least that', { timeout: 30_000 }, () => {
    for (let round = 0; round < 25; round++) {
      const a = worldOf(), b = worldOf()
      const slotA = a.w.slotAt(0, 0, 0)!
      const next = a.blocks.get(slotA.key)!.slice()
      // A few cells here and there, or a cluster, now on a wall and now inside.
      const cells: number[] = []
      const k = round % 5 === 0 ? 1 : 1 + Math.floor(rnd() * 30)
      const inside = round % 2 === 0
      for (let i = 0; i < k; i++) {
        const p = (): number => (inside ? 1 + Math.floor(rnd() * 30) : Math.floor(rnd() * 32))
        cells.push(p() + 32 * p() + 1024 * p())
      }
      for (const c of new Set(cells)) next[c] = next[c] === 9 ? 10 : 9
      const v = slotA.version
      a.w.setBlocks(slotA.key, slotA.generated!, next)
      expect(slotA.version).toBe(v + 1)
      for (const c of new Set(cells)) b.w.setCs(c & 31, c >> 10, (c >> 5) & 31, next[c])
      const got = marks(a.w), want = marks(b.w)
      expect(got.mesh).toEqual(want.mesh)
      for (const key of want.light) expect(got.light).toContain(key)
      expect(Buffer.from(a.w.slotAt(0, 0, 0)!.blocks!).equals(Buffer.from(b.w.slotAt(0, 0, 0)!.blocks!))).toBe(true)
    }
  })

  it('drawn for the first time marks it, its neighbours and the light round it, as before', () => {
    const w = new TerrainWorld(ORIGIN, AXES)
    for (let y = -2; y <= 1; y++) for (let z = -1; z <= 1; z++) for (let x = -1; x <= 1; x++) {
      if (x || y || z) w.setBlocks(w.slotAt(x, y, z, true)!.key, new Uint8Array(CELLS), new Uint8Array(CELLS))
    }
    for (const s of w.slots) { s.dirty = false; s.lightDirty = false }
    const slot = w.slotAt(0, 0, 0, true)!
    w.setBlocks(slot.key, new Uint8Array(CELLS), new Uint8Array(CELLS).fill(3))
    const m = marks(w)
    // Itself and its six neighbours to mesh; light in its column of 3 by 3, one above and every one below.
    expect(m.mesh).toHaveLength(7)
    expect(m.light).toHaveLength(9 * 4)
  })
})

describe('the field\'s grounds', () => {
  it('a chunk\'s ground at a revision is made once; every caller gets its own copy', async () => {
    const base: ChunkBase = { x: 1n << 50n, y: 1n << 41n, z: 1n << 52n, plane: 0 }
    made.n = 0
    const [a, b] = await Promise.all([generateChunk(base, 3), generateChunk(base, 3)])
    const c = await generateChunk(base, 3)
    expect(made.n).toBe(1)
    expect(a.blocks).toEqual(generate(base, null, 3).blocks)
    expect(b.blocks).toEqual(a.blocks)
    expect(c.blocks).toEqual(a.blocks)
    expect(a.blocks).not.toBe(b.blocks)
    a.blocks[0] = 250
    expect((await generateChunk(base, 3)).blocks[0]).toBe(b.blocks[0])
    // Another revision is another ground.
    await generateChunk(base, 2)
    expect(made.n).toBe(2)
  })
})
