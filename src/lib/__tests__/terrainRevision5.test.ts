/**
 * terrainRevision5.test.ts - ground revision 5 (DECK-0009 §3.9 and §3.10,
 * the owner's rulings of 2026-12-16 on the edge bias: fair ties, and the
 * chunk's outer layer at half weight).
 *
 * Revision 5 is revision 4 with two placements changed, each a weighted draw
 * over the cells of tied cubes, a cell on the chunk's outer layer weighing 1
 * and any other 2: the rare band's cell, over the rock of every most extreme
 * cube; and Glowcore's start, whose vein's cube is drawn once over every
 * costliest cube and each try's start then inside that cube. Gates, chances,
 * thresholds, sizes and the vein walk are revision 4's.
 *
 * - Old revisions never move: 64 chunks at revisions 2, 3 and 4, and 32 of
 *   them with Glowcore and every rare row forced to fire, against outputs
 *   recorded from origin/v2 at 4a2e6e23, before revision 5 touched
 *   generate.ts (fixtures/terrain-old-revisions.json).
 * - The spec's vectors (fixtures/deck0009-blocks-vectors.json, cyberspace
 *   master 65481cc's decks/blocks-vectors.json byte for byte, #149): every revision
 *   5 chunk, its ground, its draws and the cells where it differs from
 *   revision 4.
 * - Revision 5 differs from revision 4 only in Glowcore and rare cells.
 * - Release 1 (#1339) read revision 5 and still wrote 4 (read before write);
 *   this release (release 2) writes 5.
 */

import { describe, expect, it } from 'vitest'
import { sha256 } from '@noble/hashes/sha2.js'
import { idx, type ChunkBase } from '../terrain/coords'
import { B, FEATURES_R3, RARE_ODDS_R4, RARE_TARGET_R4, featuresOf, generate, hardnessFolded, isGroundRevision, onOuterLayer, rareOddsOf, rareTargetOf, type GroundRevision, type Odds } from '../terrain/generate'
import { GROUND_WRITE_REVISION, isBaseGround, storedRevision } from '../terrain/groundRevision'
import { planeGroundRevision } from '../terrain/blockLayer'
import { applyLayer, encodeLayer, layerRevision } from '../terrain/layer'
import M from './fixtures/deck0009-blocks-vectors.json'
import OLD from './fixtures/terrain-old-revisions.json'

const hex = (b: Uint8Array): string => Array.from(b, (x) => x.toString(16).padStart(2, '0')).join('')
const base = (c: { X: string; Y: string; Z: string; plane: number }): ChunkBase => ({ x: BigInt(c.X), y: BigInt(c.Y), z: BigInt(c.Z), plane: c.plane })
const counts = (b: Uint8Array): Record<string, number> => {
  const out: Record<string, number> = {}
  for (const id of b) out[String(id)] = (out[String(id)] ?? 0) + 1
  return out
}
/** A revision's own odds with Glowcore and every rare row forced to fire wherever their gates allow (as the recording did). */
const raised = (rev: GroundRevision): Odds => {
  const f = featuresOf(rev)
  return { features: { ...f, glowcore: { ...f.glowcore, t: 2 ** 32 } }, rare: rareOddsOf(rev).map(([id, least]) => [id, least, 2 ** 32] as const) }
}
const RARE_IDS = new Set(RARE_ODDS_R4.map(([id]) => id))
const GLOW_OR_RARE = (id: number): boolean => id === B.GLOWCORE || RARE_IDS.has(id)

describe('older revisions are made exactly as before revision 5 (recorded outputs)', () => {
  type Rec = { x: string; y: string; z: string; plane: number } & Record<string, string | number>
  const recs = OLD as Rec[]
  it('the recording covers 64 chunks, the origin first (its revision 2 ground is the pinned one)', () => {
    expect(recs.length).toBe(64)
    expect(recs[0].r2).toBe('e5ff10f286cb54015644230673f999ace28fb000cb268aacce577323efe96f16')
    expect(recs.filter((r) => 'r4_raised' in r).length).toBe(32)
  })
  for (const rev of [2, 3, 4] as GroundRevision[]) {
    it(`revision ${rev}: every recorded chunk, with its own odds and with Glowcore and the rare band forced`, () => {
      for (const r of recs) {
        const b: ChunkBase = { x: BigInt(r.x), y: BigInt(r.y), z: BigInt(r.z), plane: r.plane as 0 | 1 }
        expect(hex(sha256(generate(b, null, rev).blocks)), `${r.x} at ${rev}`).toBe(r['r' + rev])
        if ('r4_raised' in r) expect(hex(sha256(generate(b, raised(rev), rev).blocks)), `${r.x} raised at ${rev}`).toBe(r[`r${rev}_raised`])
      }
    })
  }
})

describe('revision 5 (DECK-0009 §3.9: fair ties, the outer layer at half weight)', () => {
  const V5 = M.revision_5

  it('keeps revision 4\'s gates and thresholds and revision 3\'s Glowcore roll, and reads hardness folded', () => {
    expect(rareOddsOf(5)).toBe(RARE_ODDS_R4)
    expect(V5.RARE).toEqual(RARE_ODDS_R4.map((r) => [...r]))
    expect(rareTargetOf(5)).toBe(RARE_TARGET_R4)
    expect(featuresOf(5)).toBe(FEATURES_R3)
    expect({ t: FEATURES_R3.glowcore.t, minK: FEATURES_R3.glowcore.minK }).toEqual(V5.glowcore)
    expect(FEATURES_R3.glowcore.size).toBe(V5.glowcore_size_modulus)
    expect(hardnessFolded(5)).toBe(true)
    expect([V5.outer_layer_weight, V5.inner_weight]).toEqual([1, 2])
  })

  it('the outer layer is every cell with a local coordinate of 0 or 31', () => {
    let n = 0
    for (let o = 0; o < 32768; o++) if (onOuterLayer(o)) n++
    expect(n).toBe(32768 - 30 ** 3)
    expect([idx(0, 5, 5), idx(5, 31, 5), idx(5, 5, 31), idx(1, 1, 1), idx(30, 30, 30)].map(onOuterLayer)).toEqual([true, true, true, false, false])
  })

  for (const c of V5.chunks) {
    it(`the ${c.name} chunk at revision 5, with its revision 4 ground beside it`, () => {
      const b = base(c)
      expect(c.revision).toBe(5)
      const g5 = generate(b, null, 5)
      const g4 = generate(b, null, 4)
      expect(hex(sha256(g5.blocks))).toBe(c.ground_sha256)
      expect(hex(sha256(g4.blocks))).toBe(c.revision_4_ground_sha256)
      expect(counts(g5.blocks)).toEqual(c.counts)
      expect([g5.family, g5.maxK, g5.maxHardness, g5.treeSites]).toEqual([c.family, c.max_K, c.max_hardness, c.tree_sites])
      for (const s of c.samples) expect(g5.blocks[idx(s.x, s.y, s.z)], `${c.name} at ${s.x},${s.y},${s.z}`).toBe(s.id)
      // Every draw's cell holds what it drew: Glowcore's accepted start, or the rare row's block.
      for (const p of c.picks) {
        if (!p.cell) continue
        const at = g5.blocks[idx(p.cell.x, p.cell.y, p.cell.z)]
        expect(onOuterLayer(idx(p.cell.x, p.cell.y, p.cell.z))).toBe(p.cell.outer_layer)
        if (p.what.startsWith('rare:')) expect(at, `${c.name} ${p.what}`).toBe(Number(p.what.slice(5)))
      }
      // Only Glowcore and the rare band move: a cell that differs holds one of them under one revision or the other.
      expect(c.rock_same_as_revision_4).toBe(true)
      const differ: Array<{ x: number; y: number; z: number; revision_4: number; revision_5: number }> = []
      for (let o = 0; o < g5.blocks.length; o++) if (g5.blocks[o] !== g4.blocks[o]) {
        expect(GLOW_OR_RARE(g5.blocks[o]) || GLOW_OR_RARE(g4.blocks[o]), `${c.name} cell ${o}`).toBe(true)
        differ.push({ x: o & 31, y: o >> 10, z: (o >> 5) & 31, revision_4: g4.blocks[o], revision_5: g5.blocks[o] })
      }
      expect(differ).toEqual(c.cells_differing_from_revision_4)
    })
  }

  it('the low-relic chunk: the Relic shard on the outer layer, a candidate of weight 1, at the cheap end of K', () => {
    const c = V5.chunks.find((v) => v.name === 'low-relic')!
    const p = c.picks.find((q) => q.what === `rare:${B.RELIC}`)!
    expect(p.cell).toMatchObject({ x: 1, y: 3, z: 31, outer_layer: true })
    expect(c.extreme_K).toBe(2)
    expect(generate(base(c), null, 5).blocks[idx(1, 3, 31)]).toBe(B.RELIC)
  })

  it('the glowcore-other-cube chunk: the vein\'s cube is not the first costliest; a try on the outer layer fails, the next starts it', () => {
    const c = V5.chunks.find((v) => v.name === 'glowcore-other-cube')!
    expect(c.picks.map((p) => p.what)).toEqual(['glowcore:cube', 'glowcore:start', 'glowcore:start'])
    const [cubePick, failed, start] = c.picks.map((p) => p.cell!)
    const cube = (start.x >> 3) + 4 * ((start.z >> 3) + 4 * (start.y >> 3))
    expect(c.costliest_cubes.length).toBeGreaterThan(1)
    expect(cube).toBe(cubePick.cube)
    expect(c.costliest_cubes).toContain(cube)
    expect(cube).not.toBe(c.costliest_cubes[0])
    const g5 = generate(base(c), null, 5).blocks
    expect(failed.outer_layer).toBe(true)
    expect(g5[idx(failed.x, failed.y, failed.z)]).toBe(0)
    expect(g5[idx(start.x, start.y, start.z)]).toBe(B.GLOWCORE)
  })

  it('differs from revision 4 only in Glowcore and rare cells, on the recorded chunks, forced or not', () => {
    for (const r of (OLD as Array<{ x: string; y: string; z: string; plane: number }>).slice(0, 24)) {
      const b: ChunkBase = { x: BigInt(r.x), y: BigInt(r.y), z: BigInt(r.z), plane: r.plane as 0 | 1 }
      for (const [o4, o5] of [[null, null], [raised(4), raised(5)]] as const) {
        const g4 = generate(b, o4, 4).blocks, g5 = generate(b, o5, 5).blocks
        for (let o = 0; o < g5.length; o++) if (g5[o] !== g4[o]) expect(GLOW_OR_RARE(g5[o]) || GLOW_OR_RARE(g4[o]), `${r.x} cell ${o}`).toBe(true)
      }
    }
  })
})

describe('this release reads and writes revision 5 (§3.10: it was read a release before it was written)', () => {
  it('makes and reads revision 5, and writes it', () => {
    expect(isGroundRevision(5)).toBe(true)
    expect(isBaseGround(5)).toBe(true)
    expect(storedRevision(5)).toBe(5)
    expect(planeGroundRevision({ survey: true, ground: 5 })).toBe(5)
    expect(GROUND_WRITE_REVISION).toBe(5)
  })

  it('a layer written against revision 5 is read against revision 5\'s ground', () => {
    const c = M.revision_5.chunks.find((v) => v.name === 'two-rare')!
    const g5 = generate(base(c), null, 5).blocks
    const cur = g5.slice()
    const at = g5.indexOf(B.VOIDPEARL)
    expect(at).toBeGreaterThanOrEqual(0)
    cur[at] = 0 // the Voidpearl, mined
    const l = encodeLayer(g5, cur, 0, 5)
    expect(layerRevision(l)).toBe(5)
    expect(applyLayer(g5, l, 5)).toEqual(cur)
  })
})
