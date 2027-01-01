/**
 * materialsOff.test.ts - with materials switched off again (released.ts), their seven ids are blocks this client has no
 * kind for: whatever is asked of one is answered as for any other id it does not know.
 */

import 'fake-indexeddb/auto'
import { describe, expect, it, vi } from 'vitest'
import { MATERIALS_RELEASED, materialsOn } from '../released'
import { MATERIAL_RECIPES, HULLPLATE } from '../materialRecipes'
import { crafted, STRUT } from '../craft/cells'
import { hasCraft } from '../craft/field'
import { onePiece } from '../craft/one'
import { blockKind, blockName, clearTable, isMade, KINDS, kindId, seeThroughTable, solid, tileTable, UNKNOWN_KIND } from '../../terrain/blocks'
import { handleBlocks, type BlocksRequest } from '../../terrain/blocksJob'
import { aroundIndex, lightTables } from '../../terrain/light'
import { borderSlab } from '../../terrain/mesh'
import { assayBlocks, surveyCard } from '../../terrain/assay'
import { GAME_GIFTS, MARKER_GIFT, QUARRY_PLUS_GIFT, SALVAGE_GIFTS, VOIDSIREN_GIFT, gameGifts } from '../../blueprint/gameBlueprint'
import { markerOn } from '../../marker/markerFlag'
// The Region Marker's gift rides on its own switch (released), not on materials'.
const markerGift = () => (markerOn() ? [MARKER_GIFT] : [])
import { gameBuilds, knownBuildsOf, knownName, GAME_BUILDS } from '../../blueprint/knownBuilds'
import { hiddenRecipeOf, setHiddenRecipesForTest } from '../../blueprint/hiddenRecipes'
import { compile, type SmashDeps } from '../../blueprint/smash'
import { isPrize } from '../../blueprint/format'
import { flareRecipeOf } from '../../flare/flareRecipe'
import { nearMiss, posesOf } from '../../blueprint/nearMiss'
import { MADE_ENTRIES } from '../../codex'

vi.mock('../released', async (real) => ({ ...(await real<typeof import('../released')>()), MATERIALS_RELEASED: false, materialsOn: () => false, materialsSwitched: () => false }))

const MADE = [64, 65, 66, 67, 68, 69, 70, 71]
/** An id nobody has given a meaning, in the same range. */
const OTHER = 72

/** A chunk of ground with `id` built into it. */
function chunk(id: (k: number) => number): Uint8Array {
  const b = new Uint8Array(32768)
  for (let c = 0; c < b.length; c++) if (c >> 10 < 12) b[c] = 1
  for (let k = 0; k < 900; k++) b[(k * 37) % 32768] = id(k)
  return b
}
const mine = chunk((k) => MADE[k % MADE.length]), other = chunk(() => OTHER)
const ask = (r: BlocksRequest) => { const { answer: a } = handleBlocks(r); return a.type === 'mesh' ? { mesh: a.mesh, craft: a.craft } : a.type === 'light' ? a.light : a.type }
const around = (b: Uint8Array): Array<Uint8Array | null> => { const a: Array<Uint8Array | null> = new Array(27).fill(null); a[aroundIndex(0, 0, 0)] = b.slice(); a[aroundIndex(1, 0, 0)] = b.slice(); return a }

describe('materials off', () => {
  it('is how this build is', () => { expect([MATERIALS_RELEASED, materialsOn()]).toEqual([false, false]) })

  it('their ids are unknown blocks: one neutral look and name, carried as themselves', () => {
    expect(KINDS).toHaveLength(24)
    expect(UNKNOWN_KIND.index).toBe(24)
    for (const id of MADE) {
      expect([blockKind(id), blockName(id), solid(id)]).toEqual([blockKind(OTHER), blockName(OTHER), solid(OTHER)])
      expect([kindId(id), isMade(id), crafted(id), onePiece(id)]).toEqual([id, false, false, null])
    }
    expect(MADE_ENTRIES).toEqual([])
    for (const table of [tileTable(), clearTable(), seeThroughTable(), lightTables().pass, lightTables().emit.slice(0, 256)]) for (const id of MADE) expect(table[id]).toBe(table[OTHER])
  })

  it('a chunk of them is meshed and lit as one of any unknown block, with no shapes made', () => {
    expect(hasCraft(mine)).toBe(false)
    const mesh = (b: Uint8Array) => ask({ type: 'mesh', id: 1, blocks: b.slice(), borders: [borderSlab(b, 1), null, null, null, null, borderSlab(b, 4)] as never })
    // One id where there were seven joins into larger faces: compared one id at a time.
    for (const id of MADE) {
      const b = chunk(() => id)
      expect(mesh(b)).toEqual(mesh(other))
    }
    expect(ask({ type: 'light', id: 1, around: around(mine), skyTop: null, crafted: false })).toEqual(ask({ type: 'light', id: 1, around: around(other), skyTop: null, crafted: false }))
  }, 60_000)

  it('a survey counts them as it does any unknown block', () => {
    const card = (b: Uint8Array) => { const a = assayBlocks(b); return surveyCard({ ...a, counts: a.counts.map((n, id) => (id === OTHER ? n : n)) }, null) }
    for (const id of MADE) {
      const a = JSON.stringify(card(chunk(() => id))).replaceAll(`"id":${id}`, `"id":${OTHER}`)
      expect(a).toBe(JSON.stringify(card(other)))
    }
  })

  it('nothing makes one: no blueprint, no name before the smash, no blocks after, no flare, no hidden recipe', async () => {
    const deps: SmashDeps = { known: async () => [], relay: async () => [], remember: () => {}, me: () => 'a'.repeat(64), follows: () => new Set(), muted: () => new Set(), lockHeights: () => [], regionKey: () => null }
    expect(gameGifts()).toEqual([...GAME_GIFTS, VOIDSIREN_GIFT, ...markerGift(), QUARRY_PLUS_GIFT, ...SALVAGE_GIFTS])
    expect(gameBuilds()).toBe(GAME_BUILDS)
    // A ship built of the materials: out or not, its blueprint and its build are on no list while the materials are off.
    // One somebody already has is still theirs, on the bar.
    const { setShipReleasedForTest, shipOpen } = await import('../../ships/released'), { SAILFIN } = await import('../../ships/shipDef'), { ownsShip, tidyInventory } = await import('../../terrain/terrainDb')
    for (const out of [false, true]) {
      setShipReleasedForTest('sailfin', out)
      expect(shipOpen('sailfin')).toBe(out)
      expect(gameGifts(), `out ${out}`).toEqual([...GAME_GIFTS, VOIDSIREN_GIFT, ...markerGift(), QUARRY_PLUS_GIFT, ...SALVAGE_GIFTS])
      expect(gameBuilds(), `out ${out}`).toBe(GAME_BUILDS)
    }
    const kept = tidyInventory({ counts: {}, hotbar: [SAILFIN.itemId, 0, 0, 0, 0, 0, 0, 0, 0], slot: 0, ships: { sailfin: 'made' } })
    expect([kept.ships, kept.hotbar[0], ownsShip(kept, 'sailfin')]).toEqual([{ sailfin: 'made' }, SAILFIN.itemId, true])
    setShipReleasedForTest()
    for (const m of MATERIAL_RECIPES) expect(knownName(m.recipe)).toBeNull()
    expect((await compile(MATERIAL_RECIPES[0].recipe, deps)).found).toEqual([])
    const turned = posesOf(MATERIAL_RECIPES[0].recipe).find((p) => p.turned)!, [x, y, z] = turned.blocks[0]
    expect(nearMiss((i, j, k) => turned.blocks.find((b) => b[0] === i && b[1] === j && b[2] === k)?.[3] ?? 0, [x, y, z])).toBeNull()
    expect(isPrize({ type: 'block', block: HULLPLATE, count: 8 })).toBe(false)
    expect(knownName(flareRecipeOf(STRUT))).toBe(knownName(flareRecipeOf(OTHER)))
    setHiddenRecipesForTest([{ title: 'A stand-in', prizes: { [MATERIAL_RECIPES[1].lookup]: { type: 'tool', tool: 'compiler' } } }])
    expect(hiddenRecipeOf(MATERIAL_RECIPES[1].lookup)).toBeNull()
    expect((await compile(MATERIAL_RECIPES[1].recipe, deps)).found).toEqual([])
    expect(knownBuildsOf([], new Set())).toEqual([])
    setHiddenRecipesForTest([])
  }, 60_000)
})
