/**
 * farLod.test.ts - a chunk's far copy (lib/terrain/farLod.ts) and where it is
 * drawn (terrain/farTerrain.ts):
 *
 * - the copy is the commonest block of each 4-block cell, the same blocks always the same copy, and a cell with under
 *   an eighth of its blocks stands for nothing;
 * - its rectangles cover exactly the faces where a cell with blocks meets one without, merged or cell by cell, each
 *   wound to face outward;
 * - a held chunk's cell is drawn exactly when its group of real blocks is dropped (terrain/terrainMaterial.ts
 *   groupDropped): never both, never neither;
 * - the one setting: `?far=N`, the kept choice, the device's default, and 0 for off;
 * - what a copy costs, measured on one core with real generated ground (the numbers the design quotes).
 */
import { describe, expect, it } from 'vitest'
import { CELLS, idx, type ChunkBase } from '../coords'
import { generate } from '../generate'
import { FACE_AXES, LOD_CELL, LOD_CELLS, LOD_MIN, LOD_SIDE, QUAD_BYTES, lodColour, lodEmpty, lodIdx, lodOf, lodQuads, quadCorners, quadCount } from '../farLod'
import { meshChunk, SHADE } from '../mesh'
import { clearTable, seeThroughTable, tileTable } from '../blocks'
import { edgeHash, groupDropped } from '../../../terrain/terrainMaterial'
import { fieldEdge, setFieldRing, BASE_RING } from '../../../terrain/fieldRing'
import { farLevels } from '../../../hooks/useNebulaFar'
import {
  AHEAD_BIAS, NEBULA_USUAL_REACH, nebulaExtraLevels, FAR_REACH_MAX, FAR_REACH_PILOT, FAR_REACH_TOUCH, LODS_KEPT, LodMemory, aheadRank, farAsked, farOn, farReach, inFarReach, reachFor, setFarReach, startFarTerrain,
} from '../../../terrain/farTerrain'

const solidChunk = (id: number): Uint8Array => new Uint8Array(CELLS).fill(id)

describe('a chunk\'s far copy', () => {
  it('is the commonest block of each 4-block cell', () => {
    const blocks = solidChunk(5)
    // One cell mostly another block, one cell emptied, one cell an even split (the lower id wins).
    for (let y = 0; y < 4; y++) for (let z = 0; z < 4; z++) for (let x = 0; x < 4; x++) {
      blocks[idx(4 + x, y, z)] = x < 3 ? 12 : 5
      blocks[idx(8 + x, y, z)] = 0
      blocks[idx(12 + x, y, z)] = x < 2 ? 9 : 7
    }
    const lod = lodOf(blocks)
    expect(lod.length).toBe(LOD_CELLS)
    expect(lod[lodIdx(0, 0, 0)]).toBe(5)
    expect(lod[lodIdx(1, 0, 0)]).toBe(12)
    expect(lod[lodIdx(2, 0, 0)]).toBe(0)
    expect(lod[lodIdx(3, 0, 0)]).toBe(7)
    expect(lod[lodIdx(7, 7, 7)]).toBe(5)
    // The same blocks, the same copy.
    expect(Array.from(lodOf(blocks))).toEqual(Array.from(lod))
    expect(lodEmpty(lod)).toBe(false)
    expect(lodEmpty(lodOf(new Uint8Array(CELLS)))).toBe(true)
  })

  it('a cell with under an eighth of its blocks stands for nothing; a floor one block thick stands', () => {
    const blocks = new Uint8Array(CELLS)
    for (let i = 0; i < LOD_MIN - 1; i++) blocks[idx(i % 4, Math.floor(i / 4), 0)] = 5
    expect(lodOf(blocks)[lodIdx(0, 0, 0)]).toBe(0)
    blocks[idx(3, 3, 3)] = 5
    expect(lodOf(blocks)[lodIdx(0, 0, 0)]).toBe(5)
    const floor = new Uint8Array(CELLS)
    for (let z = 0; z < 32; z++) for (let x = 0; x < 32; x++) floor[idx(x, 0, z)] = 6
    const lod = lodOf(floor)
    for (let z = 0; z < LOD_SIDE; z++) for (let x = 0; x < LOD_SIDE; x++) expect(lod[lodIdx(x, 0, z)]).toBe(6)
    expect(lod[lodIdx(0, 1, 0)]).toBe(0)
  })

  it('never changes the blocks it is made from', () => {
    const blocks = generate({ x: 0n, y: 0n, z: 0n, plane: 0 }, null, 5).blocks
    const before = blocks.slice()
    lodQuads(lodOf(blocks), true)
    expect(Array.from(blocks)).toEqual(Array.from(before))
  })
})

describe('its rectangles', () => {
  const area = (q: Uint8Array): number => { let a = 0; for (let i = 0; i < quadCount(q); i++) a += q[i * QUAD_BYTES + 4] * q[i * QUAD_BYTES + 5]; return a }

  it('a chunk of one block is 6 rectangles merged, and 6 by 64 cell by cell: the same faces', () => {
    const lod = lodOf(solidChunk(5))
    const merged = lodQuads(lod, true), cells = lodQuads(lod, false)
    expect(quadCount(merged)).toBe(6)
    expect(quadCount(cells)).toBe(6 * LOD_SIDE * LOD_SIDE)
    expect(area(merged)).toBe(area(cells))
    expect(area(cells)).toBe(6 * 64)
  })

  it('cover exactly the faces between a cell with blocks and one without, whatever the ground', () => {
    const lod = lodOf(generate({ x: 320n, y: 64n, z: 960n, plane: 0 }, null, 5).blocks)
    let faces = 0
    const at = (x: number, y: number, z: number): number => (x < 0 || y < 0 || z < 0 || x >= LOD_SIDE || y >= LOD_SIDE || z >= LOD_SIDE ? 0 : lod[lodIdx(x, y, z)])
    for (let y = 0; y < LOD_SIDE; y++) for (let z = 0; z < LOD_SIDE; z++) for (let x = 0; x < LOD_SIDE; x++) {
      if (!at(x, y, z)) continue
      for (const [dx, dy, dz] of [[-1, 0, 0], [1, 0, 0], [0, -1, 0], [0, 1, 0], [0, 0, -1], [0, 0, 1]]) if (!at(x + dx, y + dy, z + dz)) faces++
    }
    expect(area(lodQuads(lod, false))).toBe(faces)
    expect(area(lodQuads(lod, true))).toBe(faces)
    expect(quadCount(lodQuads(lod, true))).toBeLessThanOrEqual(quadCount(lodQuads(lod, false)))
  })

  it('each is wound to face outward, in blocks from the chunk\'s corner', () => {
    const lod = new Uint8Array(LOD_CELLS)
    lod[lodIdx(2, 3, 4)] = 5
    const q = lodQuads(lod, true)
    expect(quadCount(q)).toBe(6)
    for (let i = 0; i < 6; i++) {
      const c = quadCorners(q, i)
      const face = q[i * QUAD_BYTES], n = face >> 1, dir = face & 1 ? 1 : -1
      const e1 = [c[3] - c[0], c[4] - c[1], c[5] - c[2]], e2 = [c[9] - c[0], c[10] - c[1], c[11] - c[2]]
      const normal = [e1[1] * e2[2] - e1[2] * e2[1], e1[2] * e2[0] - e1[0] * e2[2], e1[0] * e2[1] - e1[1] * e2[0]]
      expect(Math.sign(normal[n])).toBe(dir)
      expect(normal[FACE_AXES[n][0]]).toBe(0)
      expect(normal[FACE_AXES[n][1]]).toBe(0)
      // On the cell's own face: 4 blocks a cell.
      const lo = [2, 3, 4].map((v) => v * LOD_CELL), hi = lo.map((v) => v + LOD_CELL)
      for (let k = 0; k < 4; k++) for (let a = 0; a < 3; a++) { expect(c[k * 3 + a]).toBeGreaterThanOrEqual(lo[a]); expect(c[k * 3 + a]).toBeLessThanOrEqual(hi[a]) }
      for (let k = 0; k < 4; k++) expect(c[k * 3 + n]).toBe(dir > 0 ? hi[n] : lo[n])
    }
  })

  it('a block\'s colour is its own tile\'s, shaded by the face as the real blocks are', () => {
    const top = lodColour(5, 3), side = lodColour(5, 1), down = lodColour(5, 2)
    for (const c of [top, side, down]) for (const v of c) { expect(v).toBeGreaterThanOrEqual(0); expect(v).toBeLessThanOrEqual(1) }
    expect(Math.max(...top)).toBeGreaterThan(0.05)
    // The top is fully lit; the bottom the darkest (lib/terrain/mesh.ts SHADE).
    expect(SHADE[3]).toBe(1)
    expect(Math.max(...down)).toBeLessThan(Math.max(...top) + 0.3)
    expect(lodColour(5, 0)).not.toEqual(lodColour(6, 0))
  })
})

describe('where a held chunk\'s cell is drawn', () => {
  it('exactly where its group of real blocks is dropped: never both, never neither', () => {
    setFieldRing(BASE_RING)
    const [near, far] = fieldEdge()
    const you: [number, number, number] = [3.5, 17.5, -9.5]
    let dropped = 0, kept = 0
    for (let gz = -20; gz <= 20; gz++) for (let gy = -3; gy <= 3; gy++) for (let gx = -20; gx <= 20; gx++) {
      // The shader's rule (scene/FarCopies.tsx): the cell's middle, Chebyshev from you, against the band by its hash.
      const centre = [(gx + 0.5) * LOD_CELL, (gy + 0.5) * LOD_CELL, (gz + 0.5) * LOD_CELL]
      const d = Math.max(Math.abs(centre[0] - you[0]), Math.abs(centre[1] - you[1]), Math.abs(centre[2] - you[2]))
      const drawn = d > near + (far - near) * edgeHash(gx, gy, gz)
      expect(drawn).toBe(groupDropped([gx, gy, gz], you))
      if (drawn) dropped++; else kept++
    }
    expect(dropped).toBeGreaterThan(100)
    expect(kept).toBeGreaterThan(100)
  })
})

describe('the one setting', () => {
  it('reads ?far=N, keeps it, and falls back to the device\'s default', () => {
    expect(farAsked('16')).toBe(16)
    expect(farAsked('0')).toBe(0)
    expect(farAsked('999')).toBe(FAR_REACH_MAX)
    expect(farAsked('-1')).toBeNull()
    expect(farAsked('abc')).toBeNull()
    expect(farAsked(null)).toBeNull()
    expect(reachFor(true)).toBe(FAR_REACH_TOUCH)
    expect(reachFor(false)).toBe(FAR_REACH_PILOT)
    const mem = new Map<string, string>()
    ;(globalThis as { localStorage?: unknown }).localStorage = { getItem: (k: string) => mem.get(k) ?? null, setItem: (k: string, v: string) => { mem.set(k, v) }, removeItem: (k: string) => { mem.delete(k) } }
    startFarTerrain(true, '')
    expect(farReach()).toBe(FAR_REACH_TOUCH)
    startFarTerrain(true, '?far=24')
    expect(farReach()).toBe(24)
    // Kept: the next visit, with nothing on the address.
    startFarTerrain(true, '')
    expect(farReach()).toBe(24)
    startFarTerrain(false, '?x=1&far=0')
    expect(farReach()).toBe(0)
    expect(farOn()).toBe(false)
    // A reach inside the field's own ring draws nothing either.
    setFarReach(2)
    expect(farOn()).toBe(false)
    setFarReach(8)
    expect(farOn()).toBe(true)
    setFarReach(0)
  })

  it('a chunk counts inside the reach by its nearest corner, and one dead ahead counts nearer than one behind', () => {
    expect(inFarReach([8, 0, 0], 8)).toBe(true)
    expect(inFarReach([9, 0, 0], 8)).toBe(true)
    expect(inFarReach([10, 0, 0], 8)).toBe(false)
    expect(inFarReach([7, 7, 7], 8)).toBe(false)
    expect(aheadRank([5, 0, 0], null)).toBe(5)
    expect(aheadRank([5, 0, 0], [1, 0, 0])).toBe(5 - AHEAD_BIAS)
    expect(aheadRank([-5, 0, 0], [1, 0, 0])).toBe(5 + AHEAD_BIAS)
    expect(aheadRank([0, 5, 0], [1, 0, 0])).toBe(5)
  })

  it('the nebulas get enough levels past their usual four to pass the reach, and none while it is off', () => {
    expect([0, 2, 8, 16, 24, 32].map((c) => nebulaExtraLevels(c))).toEqual([0, 0, 1, 2, 3, 3])
    for (const c of [8, 16]) expect(NEBULA_USUAL_REACH * 2 ** nebulaExtraLevels(c)).toBeGreaterThanOrEqual(c * 32)
    setFarReach(0)
    expect(farLevels(0)).toEqual([1, 2, 3, 4])
    setFarReach(16)
    expect(farLevels(0)).toEqual([1, 2, 3, 4, 5, 6])
    setFarReach(0)
  })

  it('the page keeps a bounded number of copies, the least recently noted let go first', () => {
    const m = new LodMemory()
    for (let i = 0; i < LODS_KEPT + 10; i++) m.note(`k${i}`, null, 1)
    expect(m.size).toBe(LODS_KEPT)
    expect(m.get('k0')).toBeUndefined()
    expect(m.get(`k${LODS_KEPT + 9}`)).toBeDefined()
    expect(m.fresh('k20', 1)).toBe(true)
    expect(m.fresh('k20', 2)).toBe(false)
  })
})

describe('what a copy costs (measured, one core)', () => {
  it('real generated ground: the ground, the copy, its rectangles, against the chunk in full', () => {
    const bases: ChunkBase[] = []
    for (let i = 0; i < 24; i++) bases.push({ x: BigInt(32 * (1000 + i * 7)), y: BigInt(32 * (40 + (i % 5))), z: BigInt(32 * (2000 + i * 3)), plane: 0 })
    const tiles = tileTable(), clear = clearTable(), see = seeThroughTable()
    let genMs = 0, lodMs = 0, quadMs = 0, merged = 0, cells = 0, fullQuads = 0, fullMs = 0, held = 0
    for (const b of bases) {
      let t = performance.now()
      const g = generate(b, null, 5)
      genMs += performance.now() - t
      t = performance.now()
      const lod = lodOf(g.blocks)
      lodMs += performance.now() - t
      t = performance.now()
      const q = lodQuads(lod, true)
      quadMs += performance.now() - t
      merged += quadCount(q)
      cells += quadCount(lodQuads(lod, false))
      for (let i = 0; i < CELLS; i++) if (g.blocks[i]) held++
      t = performance.now()
      const m = meshChunk(g.blocks, [null, null, null, null, null, null], tiles, clear, see)
      fullMs += performance.now() - t
      fullQuads += m.quads
    }
    const n = bases.length
    const line = `FAR TERRAIN, MEASURED over ${n} generated chunks (revision 5), one core: ground ${(genMs / n).toFixed(1)} ms a chunk, copy ${(lodMs / n).toFixed(2)} ms, rectangles ${(quadMs / n).toFixed(2)} ms; `
      + `${(merged / n).toFixed(0)} rectangles a chunk merged (${(2 * merged / n).toFixed(0)} triangles), ${(cells / n).toFixed(0)} cell by cell; the chunk in full ${(fullQuads / n).toFixed(0)} rectangles (${(2 * fullQuads / n).toFixed(0)} triangles) and ${(fullMs / n).toFixed(1)} ms to mesh; `
      + `${(100 * held / n / CELLS).toFixed(0)}% of cells hold a block; a copy is ${LOD_CELLS} bytes kept and ${((merged / n) * 184 / 1024).toFixed(1)} KB drawn, the chunk's blocks are ${CELLS} bytes.`
    console.log(`\n${line}\n`)
    expect(merged).toBeGreaterThan(0)
    // Far cheaper to draw than the chunk in full.
    expect(merged).toBeLessThan(fullQuads)
    expect(lodMs / n).toBeLessThan(genMs / n)
  }, 120_000)
})
