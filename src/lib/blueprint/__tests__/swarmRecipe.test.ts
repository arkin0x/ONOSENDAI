/**
 * swarmRecipe.test.ts - the swarm pod's and the missile's game recipes
 * (owner, 2026-12-14; DESIGN-2026-12-16 §1.1): their shapes and counts,
 * their keys and lookups by the real derivation (the values computed with
 * cyberspace/decks/blueprints-reference.mjs), each compiling with the
 * Compiler into its own prize, never bare-handed, and when each blueprint
 * shows: the pod's once you hold a Chronite, the missile's once you hold a pod.
 */

import 'fake-indexeddb/auto'
import { describe, expect, it } from 'vitest'

if (typeof localStorage === 'undefined') {
  const mem = new Map<string, string>()
  ;(globalThis as { localStorage?: unknown }).localStorage = {
    getItem: (k: string) => mem.get(k) ?? null, setItem: (k: string, v: string) => { mem.set(k, String(v)) },
    removeItem: (k: string) => { mem.delete(k) }, clear: () => { mem.clear() }, key: () => null, get length() { return mem.size },
  }
}
import { arrangementFrom } from '../arrangement'
import { BASALTINE, CHRONITE, CINDERROCK, COBALTINE, FROSTSHALE, GLOWCORE, GRIDSTONE, MAGMAFLOW, MISSILE_RECIPE, PRISMITE, SWARM_POD_RECIPE, sameArrangement } from '../recipes'
import { compile, compiles, smashGroup, type SmashDeps } from '../smash'
import { MISSILE_CARD_ID, MISSILE_KEY_HEX, MISSILE_LOOKUP, gamePrizeName, POD_KEY_HEX, POD_LOOKUP, isMissilePrize, isPodPrize, toolName, toolWhat } from '../gameCard'
import { MISSILE_GIFT, POD_GIFT, giftRecord, grantGiftIfDue, holdsTypeOf, redrawIfStale, staleLook } from '../gameBlueprint'
import { isPrize, openPrize, readRecord } from '../format'
import { useBlueprints } from '../../../store/useBlueprints'
import { useCyberspace } from '../../../store/useCyberspace'
import { keyOf } from '../keyClient'
import { bytesToHex, hexToBytes } from '../../events'
import { MISSILE_COUNT } from '../../swarm/swarmRules'
import { PIC } from '../../../test/pictures'

const deps = (): SmashDeps => ({
  known: async () => [], relay: async () => null, remember: () => {}, me: () => 'a'.repeat(64), follows: () => new Set(), muted: () => new Set(), lockHeights: () => [], regionKey: () => null,
})

const cellsOf = (a: typeof SWARM_POD_RECIPE): Array<{ at: [number, number, number]; id: number }> => {
  const out: Array<{ at: [number, number, number]; id: number }> = []
  const [sx, sy, sz] = a.size
  for (let y = 0; y < sy; y++) for (let z = 0; z < sz; z++) for (let x = 0; x < sx; x++) {
    const id = a.cells[x + sx * (z + sz * y)]
    if (id) out.push({ at: [x, y, z], id })
  }
  return out
}

function world(cells: ReadonlyArray<{ at: readonly number[]; id: number }>, at = [100, 50, 70]): (x: number, y: number, z: number) => number {
  const m = new Map(cells.map((c) => [`${c.at[0] + at[0]},${c.at[1] + at[1]},${c.at[2] + at[2]}`, c.id]))
  return (x, y, z) => m.get(`${x},${y},${z}`) ?? 0
}

describe('the swarm pod recipe (v2)', () => {
  it('is 11 by 4 by 5, 44 blocks: Gridstone 14, Basaltine 13, Prismite 10, Magmaflow 4, Chronite, Cobaltine and Glowcore one each', () => {
    expect(SWARM_POD_RECIPE.size).toEqual([11, 4, 5])
    const ids = Array.from(SWARM_POD_RECIPE.cells).filter(Boolean)
    expect(ids).toHaveLength(44)
    const n = (id: number) => ids.filter((v) => v === id).length
    expect([n(GRIDSTONE), n(BASALTINE), n(PRISMITE), n(MAGMAFLOW), n(CHRONITE), n(COBALTINE), n(GLOWCORE)]).toEqual([14, 13, 10, 4, 1, 1, 1])
  })

  it('its key and lookup are the reference\'s, by the real derivation', async () => {
    const k = await keyOf(SWARM_POD_RECIPE)
    expect(bytesToHex(k.key)).toBe(POD_KEY_HEX)
    expect(k.lookup).toBe(POD_LOOKUP)
    expect(POD_KEY_HEX).toBe('0a11c4a3c3ccf8a26f11b0052c00f01d2e98633fc3030cfab84183d6676d7be0')
    expect(POD_LOOKUP).toBe('11f9dfe72b4f154e3a4164cc76d3d311be0e85bb111fa660022351e98546baaf')
  }, 60_000)

  it('compiles with the Compiler, struck at its Chronite, into the Swarm Pod; never bare-handed', async () => {
    const cells = cellsOf(SWARM_POD_RECIPE)
    expect(sameArrangement(arrangementFrom(cells)!, SWARM_POD_RECIPE)).toBe(true)
    const read = world(cells)
    const chronite = cells.find((c) => c.id === CHRONITE)!
    const hit: [number, number, number] = [chronite.at[0] + 100, chronite.at[1] + 50, chronite.at[2] + 70]
    const g = smashGroup(read, hit, false)
    expect(sameArrangement(g.arrangement!, SWARM_POD_RECIPE)).toBe(true)
    expect(compiles(g.arrangement)).toBe(true)
    const out = await compile(g.arrangement!, deps())
    expect(out.lookup).toBe(POD_LOOKUP)
    expect(out.found.map((f) => f.prize)).toEqual([{ type: 'tool', tool: 'swarm-pod' }])
    expect(isPodPrize(out.found[0].prize)).toBe(true)
    expect(isPrize(out.found[0].prize)).toBe(true)
    const bare = smashGroup(read, hit, true)
    expect(bare.arrangement === null || !sameArrangement(bare.arrangement, SWARM_POD_RECIPE)).toBe(true)
  })
})

describe('the missile recipe', () => {
  it('is a column of four, bottom to top Cinderrock, Basaltine, Frostshale, Prismite', () => {
    expect(MISSILE_RECIPE.size).toEqual([1, 4, 1])
    expect(Array.from(MISSILE_RECIPE.cells).filter(Boolean)).toEqual([CINDERROCK, BASALTINE, FROSTSHALE, PRISMITE])
  })

  it('its key and lookup are the reference\'s, by the real derivation', async () => {
    const k = await keyOf(MISSILE_RECIPE)
    expect(bytesToHex(k.key)).toBe(MISSILE_KEY_HEX)
    expect(k.lookup).toBe(MISSILE_LOOKUP)
    expect(MISSILE_KEY_HEX).toBe('2cfd6f4babc465db642c975cfd16507997958dbfc588cd6108a013ce02b29530')
    expect(MISSILE_LOOKUP).toBe('7130c1f0776a53730dfb8961e1269a6d0078008679ee5e57d540eeea0f6b02ae')
  }, 60_000)

  it('compiles with the Compiler into fifty missiles (owner, 2026-12-17); bare hands reach 3, so never bare-handed', async () => {
    const cells = cellsOf(MISSILE_RECIPE)
    const read = world(cells)
    for (const c of cells) {
      const hit: [number, number, number] = [c.at[0] + 100, c.at[1] + 50, c.at[2] + 70]
      const g = smashGroup(read, hit, false)
      expect(sameArrangement(g.arrangement!, MISSILE_RECIPE)).toBe(true)
      const out = await compile(g.arrangement!, deps())
      expect(out.found.map((f) => f.prize)).toEqual([{ type: 'tool', tool: 'missile', count: MISSILE_COUNT }])
      expect(isMissilePrize(out.found[0].prize)).toBe(true)
      const bare = smashGroup(read, hit, true)
      expect(bare.arrangement === null || !sameArrangement(bare.arrangement, MISSILE_RECIPE)).toBe(true)
    }
    expect(MISSILE_COUNT).toBe(50)
    expect(toolName({ type: 'tool', tool: 'missile' })).toBe('Missiles')
    expect(gamePrizeName(MISSILE_CARD_ID)).toBe('50 Missiles')
    expect(toolWhat({ type: 'tool', tool: 'missile', count: 50 })).toContain('Fifty missiles')
    // A card saved before the owner's 50 (2026-12-17) still carries 10: it says what a compile makes now.
    expect(toolWhat({ type: 'tool', tool: 'missile', count: 10 })).toContain('Fifty missiles')
  })

  it('a missile card saved when a compile made ten is made again once, with the missile\'s pictures, its prize 50 (owner, 2026-12-17)', async () => {
    const pk = 'cd'.repeat(32)
    const pic = PIC
    useCyberspace.setState({ identity: { ...useCyberspace.getState().identity, pubkey: pk } })
    await useBlueprints.getState().load(pk)
    const old = await giftRecord({ ...MISSILE_GIFT, lookAt: undefined, text: 'Ten missiles for the Swarm Pod.', prize: { type: 'tool', tool: 'missile', count: 10 } }, {})
    expect(staleLook(MISSILE_GIFT, old)).toBe(true)
    useBlueprints.getState().addGame({ lookup: MISSILE_GIFT.lookup, record: old as never })
    // No pictures (no canvas): kept as it is, tried again later.
    expect(await redrawIfStale(MISSILE_GIFT, pk, async () => ({}))).toBe(false)
    expect(await redrawIfStale(MISSILE_GIFT, pk, async () => ({ iso: pic, z: pic, y: pic, x: pic }))).toBe(true)
    const card = useBlueprints.getState().cards.find((c) => c.rowKey === `${pk}/${MISSILE_GIFT.cardId}`)!
    expect(staleLook(MISSILE_GIFT, card.record)).toBe(false)
    const view = readRecord(card.record)!
    expect(view.sheet.prize).toMatchObject({ reveal: 'render', name: 'Missiles' })
    expect(Object.keys(view.views).sort()).toEqual(['iso', 'x', 'y', 'z'])
    expect(await openPrize(hexToBytes(MISSILE_GIFT.keyHex), view.sealed)).toEqual({ type: 'tool', tool: 'missile', count: 50 })
    // Once.
    expect(await redrawIfStale(MISSILE_GIFT, pk, async () => ({ iso: pic }))).toBe(false)
  })
})

describe('when the blueprints show', () => {
  it('the pod\'s once you hold a Chronite (Gridstone alone, everywhere, does not)', () => {
    expect(holdsTypeOf(POD_GIFT, { [GRIDSTONE]: 50, [BASALTINE]: 9 })).toBe(false)
    expect(holdsTypeOf(POD_GIFT, { [CHRONITE]: 1 })).toBe(true)
  })

  it('the missile\'s once you hold any one of its four blocks, with no pod (owner, 2026-12-17: "just like any other blueprint")', () => {
    for (const id of [CINDERROCK, BASALTINE, FROSTSHALE, PRISMITE]) expect(holdsTypeOf(MISSILE_GIFT, { [id]: 1 })).toBe(true)
    expect(holdsTypeOf(MISSILE_GIFT, {})).toBe(false)
    expect(holdsTypeOf(MISSILE_GIFT, { [GRIDSTONE]: 50, [CHRONITE]: 3, [GLOWCORE]: 2, [MAGMAFLOW]: 4, [CINDERROCK]: 0 })).toBe(false)
  })

  it('the missile\'s is granted by the grant check on one of its blocks, with no pod held, and only once', async () => {
    const pk = 'e1'.repeat(32)
    useCyberspace.setState({ identity: { ...useCyberspace.getState().identity, pubkey: pk } })
    await useBlueprints.getState().load(pk)
    expect(await grantGiftIfDue(MISSILE_GIFT, pk, { [GRIDSTONE]: 9 }, async () => ({}))).toBe(false)
    expect(await grantGiftIfDue(MISSILE_GIFT, pk, { [FROSTSHALE]: 1 }, async () => ({}))).toBe(true)
    expect(useBlueprints.getState().cards.filter((c) => c.rowKey === `${pk}/${MISSILE_GIFT.cardId}`)).toHaveLength(1)
    expect(await grantGiftIfDue(MISSILE_GIFT, pk, { [FROSTSHALE]: 1 }, async () => ({}))).toBe(false)
  })
})
