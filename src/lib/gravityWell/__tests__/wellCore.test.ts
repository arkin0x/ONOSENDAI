/**
 * wellCore.test.ts - the Well Cores (owner's design, 2026-12-31: onosendai/well-blueprint-2026-12-31/DESIGN.md, step 1):
 * each a box of Singularity cores standing upright (+Y), turned about that axis any way, compiling into one block-sized Well Core of its own, its own stack; a
 * sculpted piece with a picture, never a cube; behind the preview's grant until released.
 */

import '../../../test/materialsOn'
import 'fake-indexeddb/auto'
import { afterEach, describe, expect, it } from 'vitest'
import { arrangementFrom } from '../../blueprint/arrangement'
import { compile, type SmashDeps } from '../../blueprint/smash'
import { gameBuilds, knownName } from '../../blueprint/knownBuilds'
import { gameGifts } from '../../blueprint/gameBlueprint'
import { gameNoDeploy, gamePrizeName, makesOf } from '../../blueprint/gameCard'
import { keyOf } from '../../blueprint/keyClient'
import { isPrize } from '../../blueprint/format'
import { bytesToHex } from '../../events'
import { setShipGrantForTest } from '../../ships/shipGrant'
import { materialPicture, materialTile } from '../../materials/materialPictures'
import { onePiece } from '../../materials/craft/one'
import { KINDS, blockName, isMade } from '../../terrain/blocks'
import { CORE_BLOCK } from '../wellRules'
import { WELL_CORES, WELL_CORE_RELEASED, coreBox, wellCoreOf, wellCoreTurns, wellCoresOpen } from '../wellCore'

const asked: string[] = []
const deps = (): SmashDeps => ({
  known: async (l) => { asked.push(l); return [] }, relay: async (l) => { asked.push(l); return [] }, remember: () => {},
  me: () => 'a'.repeat(64), follows: () => new Set(), muted: () => new Set(), lockHeights: () => [], regionKey: () => null,
})

afterEach(() => { setShipGrantForTest(false); asked.length = 0 })

describe('the six Well Cores', () => {
  it('are made blocks 72 to 77, named by their size, each with a picture, a tile and a sculpted piece', () => {
    expect(WELL_CORES.map((w) => [w.x, w.id, blockName(w.id)])).toEqual([
      [1, 72, 'Well Core 1'], [2, 73, 'Well Core 2'], [4, 74, 'Well Core 4'], [8, 75, 'Well Core 8'], [16, 76, 'Well Core 16'], [32, 77, 'Well Core 32'],
    ])
    KINDS.forEach((k, i) => expect(k.index).toBe(i))
    for (const w of WELL_CORES) {
      expect(isMade(w.id)).toBe(true)
      expect(materialPicture(w.id)).toMatch(/^data:image\/webp;base64,/)
      expect(materialTile(w.id)).toHaveLength(256)
      // A piece of facets, never a cube: more of them as it grows.
      expect(onePiece(w.id)!.solid.indices.length / 3).toBeGreaterThan(500)
    }
    const tris = WELL_CORES.map((w) => onePiece(w.id)!.solid.indices.length)
    expect([...tris].sort((a, b) => a - b)).toEqual(tris)
  })

  it('each needs its own count of Singularity cores, in the design\'s box, and has the key and lookup the format derives', async () => {
    for (const w of WELL_CORES) {
      const a = coreBox(w.box)
      expect(a.cells.filter((c) => c === CORE_BLOCK)).toHaveLength(w.x)
      expect(a.cells.every((c) => c === CORE_BLOCK)).toBe(true)
      const k = await keyOf(a)
      expect([bytesToHex(k.key), k.lookup], w.name).toEqual([w.keyHex, w.lookup])
    }
    expect(new Set(WELL_CORES.map((w) => w.lookup)).size).toBe(6)
    expect(WELL_CORES.map((w) => w.box)).toEqual([[1, 1, 1], [1, 2, 1], [2, 1, 2], [2, 2, 2], [2, 4, 2], [4, 2, 4]])
  }, 60_000)

  it('stand upright (+Y) on a square footprint, so a quarter turn about +Y is the same recipe; lying on a side is none', () => {
    // Owner, 2026-12-31: "Well Core 16 should be standing upright in 4 columns of 4, not laying on its side."
    for (const w of WELL_CORES) expect(w.box[0], w.name).toBe(w.box[2])
    expect(WELL_CORES.map((w) => wellCoreTurns(w).length)).toEqual([1, 1, 1, 1, 1, 1])
    for (const w of WELL_CORES) for (const box of wellCoreTurns(w)) expect(wellCoreOf(coreBox(box))?.x, `${w.x} as ${box.join('x')}`).toBe(w.x)
    // Four columns of four: upright compiles; lying along X or along Z does not.
    expect(wellCoreOf(coreBox([2, 4, 2]))?.x).toBe(16)
    expect(wellCoreOf(coreBox([2, 2, 4]))).toBeNull()
    expect(wellCoreOf(coreBox([4, 2, 2]))).toBeNull()
    // Two stacked, not two side by side; a flat quad, not one on its edge; the slab flat, not on its side.
    expect(wellCoreOf(coreBox([2, 1, 1]))).toBeNull()
    expect(wellCoreOf(coreBox([1, 1, 2]))).toBeNull()
    expect(wellCoreOf(coreBox([2, 2, 1]))).toBeNull()
    expect(wellCoreOf(coreBox([1, 2, 2]))).toBeNull()
    expect(wellCoreOf(coreBox([2, 4, 4]))).toBeNull()
    expect(wellCoreOf(coreBox([4, 4, 2]))).toBeNull()
  })

  it('a quarter turn about +Y, built cell by cell turned, still compiles (the black sun on any side)', () => {
    for (const w of WELL_CORES) {
      const [X, Y, Z] = w.box
      const turned: Array<{ at: [number, number, number]; id: number }> = []
      // (x, z) -> (z, X - 1 - x): a quarter turn about +Y.
      for (let y = 0; y < Y; y++) for (let z = 0; z < Z; z++) for (let x = 0; x < X; x++) turned.push({ at: [z + 7, y + 3, X - 1 - x - 5], id: CORE_BLOCK })
      expect(wellCoreOf(arrangementFrom(turned))?.x, w.name).toBe(w.x)
    }
  })

  it('a box with a hole, another block in it, or a size no Well Core has, is no Well Core', () => {
    const quad = [[0, 0, 0], [1, 0, 0], [0, 0, 1], [1, 0, 1]] as const
    expect(wellCoreOf(arrangementFrom(quad.map((at) => ({ at: [...at] as [number, number, number], id: CORE_BLOCK }))))?.x).toBe(4)
    // Three of the four.
    expect(wellCoreOf(arrangementFrom(quad.slice(0, 3).map((at) => ({ at: [...at] as [number, number, number], id: CORE_BLOCK }))))).toBeNull()
    // A Glowcore in place of one.
    expect(wellCoreOf(arrangementFrom(quad.map((at, i) => ({ at: [...at] as [number, number, number], id: i === 3 ? 42 : CORE_BLOCK }))))).toBeNull()
    // Three in a row, and a 2 by 2 by 3.
    expect(wellCoreOf(coreBox([1, 3, 1]))).toBeNull()
    expect(wellCoreOf(coreBox([2, 3, 2]))).toBeNull()
    expect(wellCoreOf(coreBox([4, 4, 4]))).toBeNull()
  })
})

describe('compiling one', () => {
  it('is out for everyone: open with no grant', () => {
    expect(WELL_CORE_RELEASED).toBe(true)
    expect(wellCoresOpen()).toBe(true)
  })

  it.skipIf(WELL_CORE_RELEASED)('is off for everyone until released: the smash yields nothing of it and no blueprint is listed', async () => {
    expect(wellCoresOpen()).toBe(false)
    const { found } = await compile(coreBox([1, 2, 1]), deps())
    expect(found.some((f) => f.prize.type === 'block' && f.prize.block === 73)).toBe(false)
    expect(gameGifts().some((g) => g.cardId.startsWith('game:well-core'))).toBe(false)
    expect(knownName(coreBox([1, 2, 1]))).toBeNull()
  })

  it('on a preview with the grant, each box standing upright yields one of its Well Core, without reading a record', async () => {
    setShipGrantForTest(true)
    for (const w of WELL_CORES) for (const box of wellCoreTurns(w)) {
      const { found, lookup } = await compile(coreBox(box), deps())
      expect(found.map((f) => f.prize), `${w.name} as ${box.join('x')}`).toEqual([{ type: 'block', block: w.id, count: 1 }])
      expect(isPrize(found[0].prize)).toBe(true)
      expect(found[0].name).toBe(w.name)
      expect(lookup).toBe(w.lookup)
      expect(knownName(coreBox(box))).toBe(w.name)
    }
    expect(asked).toEqual([])
    expect(gameBuilds().filter((b) => b.name.startsWith('Well Core'))).toHaveLength(6)
  }, 60_000)

  it('each has its blueprint among the materials, shown once you hold a Singularity core, its prize one Well Core', () => {
    setShipGrantForTest(true)
    const gifts = gameGifts().filter((g) => g.cardId.startsWith('game:well-core'))
    expect(gifts.map((g) => g.title)).toEqual(WELL_CORES.map((w) => w.name))
    for (const [i, g] of gifts.entries()) {
      expect(g.prize).toEqual({ type: 'block', block: WELL_CORES[i].id, count: 1 })
      expect(g.unlock).toEqual({ kind: 'obtained', blocks: [CORE_BLOCK] })
      expect(gamePrizeName(g.cardId)).toBe(WELL_CORES[i].name)
      expect(gameNoDeploy({ record: { id: g.cardId } })).toMatch(/gravity well/)
      expect(makesOf({ source: 'game', rowKey: `game/${g.cardId}`, record: { id: g.cardId } })).toBe('materials')
    }
  })
})
