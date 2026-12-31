/**
 * hornetRecipe.test.ts - the Cyber Hornet's blueprint (owner, 2026-12-31: proposal 1, its heart a Well Core 2): 49
 * blocks, mirrored, one exact build per colorway in the rear hub, each making its own Hornet, its own item and stack,
 * synced as every ship is; an empty hub the yellow one; a wrong block, or a plain Singularity core for its heart, nothing.
 */

import '../../../test/materialsOn'
import 'fake-indexeddb/auto'
import { afterEach, describe, expect, it } from 'vitest'
import { cellIndex } from '../../blueprint/format'
import { compile, type SmashDeps } from '../../blueprint/smash'
import { GAME_BUILDS, CARD_BUILDS, gameBuilds, knownName } from '../../blueprint/knownBuilds'
import { SHIP_GIFTS } from '../../blueprint/gameBlueprint'
import { keyOf } from '../../blueprint/keyClient'
import { sameArrangement } from '../../blueprint/recipes'
import { bytesToHex } from '../../events'
import { CORE_BLOCK } from '../../gravityWell/wellRules'
import { WELL_CORE_2 } from '../../gravityWell/wellCore'
import { CHROMEBLADE, COIL, DARKGLASS, LENS, MATERIAL_RECIPES, THRUSTER } from '../../materials/materialRecipes'
import { deltaOf, emptyRecord, inventoryFrom, withDelta } from '../../inventoryRecord'
import { emptyInventory, withShip } from '../../terrain/terrainDb'
import { HORNET_COLOURS, hornetKindId } from '../hornet/palette'
import { HORNET_ANY_RARE, HORNET_BUILD, HORNET_CORE_AT, HORNET_NEEDS, HORNET_NO_BLOCK, HORNET_RECIPES, HORNET_SLOT_AT, HORNET_SLOT_BLOCKS, hornetRecipeOf } from '../hornetRecipe'
import { setShipReleasedForTest, shipOpen, shipReleased } from '../released'
import { setShipGrantForTest } from '../shipGrant'
import { BLUEPRINT_SHIPS, HORNET, HORNET_KINDS, HORNET_PAINTED, SHIP_KINDS, shipByItem, shipKind, shipToolName } from '../shipDef'

const asked: string[] = []
const deps = (): SmashDeps => ({
  known: async (l) => { asked.push(l); return [] }, relay: async (l) => { asked.push(l); return [] }, remember: () => {},
  me: () => 'a'.repeat(64), follows: () => new Set(), muted: () => new Set(), lockHeights: () => [], regionKey: () => null,
})

afterEach(() => { setShipGrantForTest(false); setShipReleasedForTest(); asked.length = 0 })

/** The ships a build compiles into. */
const shipsOf = async (a: ReturnType<typeof hornetRecipeOf>): Promise<string[]> =>
  (await compile(a, deps())).found.flatMap((f) => (f.prize.type === 'tool' && f.prize.tool === 'ship' ? [f.prize.ship] : []))

/** The yellow Hornet's build with one cell changed. */
function changed(at: readonly [number, number, number], id: number, slot = HORNET_NO_BLOCK): ReturnType<typeof hornetRecipeOf> {
  const a = hornetRecipeOf(slot), cells = Uint16Array.from(a.cells)
  cells[cellIndex(a.size, at[0], at[1], at[2])] = id
  return { size: a.size, cells }
}

describe('the blueprint', () => {
  it('is 48 blocks round a Well Core 2, 3 wide, 4 high and 11 long, mirrored, with one slot in the rear hub', () => {
    const a = hornetRecipeOf(HORNET_NO_BLOCK)
    expect(a.size).toEqual([3, 4, 11])
    const count: Record<number, number> = {}
    for (const c of a.cells) if (c) count[c] = (count[c] ?? 0) + 1
    expect(count).toEqual({ ...HORNET_NEEDS })
    expect(count).toEqual({ [CHROMEBLADE]: 24, [DARKGLASS]: 18, [COIL]: 3, [LENS]: 1, [THRUSTER]: 1, [WELL_CORE_2]: 1 })
    expect(count[CORE_BLOCK]).toBeUndefined()
    expect(a.cells[cellIndex(a.size, ...HORNET_CORE_AT)]).toBe(WELL_CORE_2)
    expect(a.cells[cellIndex(a.size, ...HORNET_SLOT_AT)]).toBe(0)
    for (let y = 0; y < 4; y++) for (let z = 0; z < 11; z++) expect(a.cells[cellIndex(a.size, 0, y, z)]).toBe(a.cells[cellIndex(a.size, 2, y, z)])
    // The guide on its card: the same with the unknown block in the slot.
    expect(HORNET_BUILD.cells[cellIndex(HORNET_BUILD.size, ...HORNET_SLOT_AT)]).toBe(HORNET_ANY_RARE)
    expect(HORNET.recipe).toBe(HORNET_BUILD)
  })

  it('has the guide\'s key and lookup the format derives, and is no other recipe the game holds, built right or wrong', async () => {
    const k = await keyOf(HORNET_BUILD)
    expect([bytesToHex(k.key), k.lookup]).toEqual([HORNET.keyHex, HORNET.lookup])
    const others = [...GAME_BUILDS.map((b) => b.arrangement), ...CARD_BUILDS.map((b) => b.arrangement), ...MATERIAL_RECIPES.map((m) => m.recipe)]
    for (const r of HORNET_RECIPES.values()) for (const o of others) expect(sameArrangement(r, o)).toBe(false)
    expect(BLUEPRINT_SHIPS).toContain(HORNET)
    expect(SHIP_GIFTS.find((g) => g.cardId === HORNET.cardId)?.prize).toEqual({ type: 'tool', tool: 'ship', ship: 'hornet' })
  }, 60_000)

  it('takes nine colorways: none, and the eight rare blocks of the Hornet\'s own table', () => {
    expect(HORNET_SLOT_BLOCKS).toEqual([42, 43, 192, 193, 194, 195, 196, 197])
    expect([...HORNET_RECIPES.keys()]).toEqual([0, 42, 43, 192, 193, 194, 195, 196, 197])
    expect(HORNET.builds?.map((b) => b.ship)).toEqual(['hornet', 'hornetglow', 'hornetgibson', 'hornetrelic', 'hornetvoid', 'hornetaurora', 'hornetchrono', 'hornetchrome', 'hornetgenesis'])
  })
})

describe('the colorways', () => {
  it('are each a kind of their own: the Hornet in all but color, its own item and name, no blueprint of its own', () => {
    expect(HORNET_KINDS.map((k) => k.id)).toEqual(HORNET.builds!.map((b) => b.ship))
    expect(new Set(SHIP_KINDS.map((k) => k.itemId)).size).toBe(SHIP_KINDS.length)
    for (const [i, k] of HORNET_PAINTED.entries()) {
      expect(k.paint).toBe(HORNET_SLOT_BLOCKS[i])
      expect(k.itemId).toBe(1104 + i)
      expect(shipByItem(k.itemId)).toBe(k)
      expect(shipKind(k.id)).toBe(k)
      expect(k.recipe).toBeUndefined()
      expect(k.steps).toEqual(HORNET.steps)
      expect(k.ground).toBe(HORNET.ground)
      expect(k.name).toMatch(/^The [A-Z][a-z]+ Cyber Hornet$/)
      // Its names in the synced record fit (lib/inventoryRecord.ts NAME_KEY: 32 at most).
      expect(`taken_${k.id}_0123456789ab`.length).toBeLessThanOrEqual(32)
    }
    expect(HORNET_PAINTED.map((k) => k.name)).toContain('The Genesis Cyber Hornet')
    expect(BLUEPRINT_SHIPS.filter((k) => HORNET_KINDS.includes(k))).toEqual([HORNET])
  })

  it('are out when the Hornet is: out for everyone now, the grant or not; shut with its word off', () => {
    for (const k of HORNET_KINDS) { expect(shipReleased(k.id)).toBe(true); expect(shipOpen(k.id)).toBe(true) }
    for (const k of HORNET_KINDS) setShipReleasedForTest(k.id, false)
    for (const k of HORNET_KINDS) expect(shipOpen(k.id)).toBe(false)
    setShipGrantForTest(true)
    for (const k of HORNET_KINDS) expect(shipOpen(k.id)).toBe(true)
  })

  it('each syncs as its own ship, and another device has that one', () => {
    setShipReleasedForTest('hornetvoid')
    const k = shipKind('hornetvoid')!
    const made = deltaOf(emptyInventory(), withShip(emptyInventory(), k, 'made'))
    expect(made.tools).toEqual([shipToolName(k)])
    const there = inventoryFrom(emptyInventory(), withDelta(emptyRecord(), 'dev1', made, 1000))
    expect(there.ships).toEqual({ hornetvoid: 'made' })
    expect(there.hotbar).toContain(k.itemId)
  })
})

describe('building it', () => {
  it('while the Hornet is shut, makes nothing of it', async () => {
    for (const k of HORNET_KINDS) setShipReleasedForTest(k.id, false)
    expect(await shipsOf(hornetRecipeOf(HORNET_NO_BLOCK))).toEqual([])
    expect(await shipsOf(hornetRecipeOf(193))).toEqual([])
  })

  it('on a preview with the grant, each colorway makes its own Hornet; the empty hub the yellow one', async () => {
    setShipGrantForTest(true)
    expect(await shipsOf(hornetRecipeOf(HORNET_NO_BLOCK))).toEqual(['hornet'])
    for (const b of HORNET_SLOT_BLOCKS) {
      expect(await shipsOf(hornetRecipeOf(b)), HORNET_COLOURS[b].name).toEqual([hornetKindId(b)])
      expect(knownName(hornetRecipeOf(b))).toBe(shipKind(hornetKindId(b))!.name)
    }
    expect(knownName(hornetRecipeOf(HORNET_NO_BLOCK))).toBe('The Cyber Hornet')
    expect(gameBuilds().filter((g) => g.name.endsWith('Cyber Hornet'))).toHaveLength(9)
    expect(asked).toEqual([])
  }, 60_000)

  it('with a wrong block in the hub, or a plain Singularity core for its heart, makes no Hornet', async () => {
    setShipGrantForTest(true)
    // Prismite and Gridstone are no colorway.
    expect(await shipsOf(changed(HORNET_SLOT_AT, 8))).toEqual([])
    expect(await shipsOf(changed(HORNET_SLOT_AT, 1))).toEqual([])
    // Its heart a Singularity core, the rule the starter ships keep (owner, 2026-12-31: "lets do Well Core 2").
    expect(await shipsOf(changed(HORNET_CORE_AT, CORE_BLOCK))).toEqual([])
    expect(await shipsOf(changed(HORNET_CORE_AT, CORE_BLOCK, 193))).toEqual([])
    // Another size of Well Core is not it either.
    expect(await shipsOf(changed(HORNET_CORE_AT, 74))).toEqual([])
    // The guide itself, the unknown block in the slot, is never matched.
    expect(await shipsOf(HORNET_BUILD)).toEqual([])
    // One block short.
    expect(await shipsOf(changed([1, 3, 2], 0))).toEqual([])
  }, 60_000)
})
