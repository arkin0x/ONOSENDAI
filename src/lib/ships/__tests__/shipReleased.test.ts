/**
 * shipReleased.test.ts - a kind of ship has one word that lets it out (lib/ships/released.ts), both written off.
 *
 * Closed, its recipe is any unknown build: the smash gives what it gives for a build nobody ever listed, nothing names
 * it, and no blueprint of it is given or counted. Out, or on a device that holds the grant, its recipe yields the ship.
 * Either way a hidden recipe's record never leaves the device. No real hidden recipe is built here: a stand-in is
 * listed in its place.
 */

import '../../../test/materialsOn'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { arrangementFrom } from '../../blueprint/arrangement'
import { gameGifts, SHIP_GIFTS } from '../../blueprint/gameBlueprint'
import { hiddenRecipeOf, isHiddenLookup, setHiddenRecipesForTest } from '../../blueprint/hiddenRecipes'
import { keyOf } from '../../blueprint/keyClient'
import { gameBuilds, knownName } from '../../blueprint/knownBuilds'
import { neverSent } from '../../blueprint/neverSent'
import { compile, type SmashDeps } from '../../blueprint/smash'
import { COIL, HULLPLATE, STRUT } from '../../materials/materialRecipes'
import { materialsOn } from '../../materials/released'
import { BRAWLER_RELEASED, HORNET_RELEASED, SAILFIN_RELEASED, SKIFF_RELEASED, setShipReleasedForTest, shipOpen, shipReleased } from '../released'
import { BLUEPRINT_SHIPS, BRAWLER, HORNET, SAILFIN, SHIP_KINDS, SKIFF, shipBuildsOf, shipByCard } from '../shipDef'
import { setShipGrantForTest } from '../shipGrant'
import { AMMO_CAN_CARD_ID } from '../ammoCan'

const SKIFF_LOOKUP = '06b068d717d87fb5185396abe77ea387c12c74641f1af7eb3aad045cd9f23293'
const deps = (): SmashDeps => ({
  known: async () => [], relay: async () => [], remember: () => {},
  me: () => 'a'.repeat(64), follows: () => new Set(), muted: () => new Set(), lockHeights: () => [], regionKey: () => null,
})
// A stand-in for a hidden ship's recipe: the real one is never written here (lib/blueprint/hiddenRecipes.ts).
const standIn = arrangementFrom([{ at: [0, 0, 0], id: COIL }, { at: [0, 1, 0], id: HULLPLATE }, { at: [1, 1, 0], id: STRUT }, { at: [1, 2, 0], id: STRUT }])!

/** Both words off, whatever is written: each test here names the state it means. */
const shutAll = (): void => { for (const k of SHIP_KINDS) setShipReleasedForTest(k.id, false) }
beforeEach(shutAll)
afterEach(() => { setShipReleasedForTest(); setShipGrantForTest(false) })

describe('each ship\'s word', () => {
  it('as written: the Sailfin, the Brawler and the Cyber Hornet are out and the Skiff is not', () => {
    // The words as the file has them, not as the tests around this one set them.
    setShipReleasedForTest(undefined)
    expect([SAILFIN_RELEASED, SKIFF_RELEASED, BRAWLER_RELEASED]).toEqual([true, false, true])
    expect([shipReleased(SAILFIN.id), shipOpen(SAILFIN.id), shipReleased(SKIFF.id), shipOpen(SKIFF.id), shipReleased(BRAWLER.id), shipOpen(BRAWLER.id)]).toEqual([true, true, false, false, true, true])
    // Out, the game gives its blueprint and knows its build; the Skiff's lookup still answers nothing.
    expect(HORNET_RELEASED).toBe(true)
    expect(gameGifts().filter((g) => shipByCard(g.cardId)).map((g) => g.cardId)).toEqual([SAILFIN.cardId, BRAWLER.cardId, HORNET.cardId])
    expect(gameBuilds().filter((b) => BLUEPRINT_SHIPS.some((k) => shipBuildsOf(k).some((x) => x.arrangement === b.arrangement))).map((b) => b.name).slice(0, 3)).toEqual([SAILFIN.name, BRAWLER.name, HORNET.name])
    // The Hornet's nine: the yellow one and the eight colorways.
    expect(gameBuilds().filter((b) => b.name.endsWith('Cyber Hornet'))).toHaveLength(9)
    expect(hiddenRecipeOf(SKIFF_LOOKUP)).toBeNull()
  })

  it('off for both, nothing else lets a ship out but the grant', () => {
    expect(materialsOn()).toBe(true)
    for (const k of SHIP_KINDS) expect([k.id, shipReleased(k.id), shipOpen(k.id)]).toEqual([k.id, false, false])
    expect(shipOpen('nosuchship')).toBe(false)
    setShipGrantForTest(true)
    for (const k of SHIP_KINDS) expect([k.id, shipReleased(k.id), shipOpen(k.id)]).toEqual([k.id, false, true])
    setShipGrantForTest(false)
    setShipReleasedForTest(SAILFIN.id)
    expect([shipOpen(SAILFIN.id), shipOpen(SKIFF.id)]).toEqual([true, false])
  })
})

describe('the Skiff, listed by its lookup alone', () => {
  it('closed: the lookup answers nothing, as any lookup nobody listed; its record is still never sent', () => {
    expect(hiddenRecipeOf(SKIFF_LOOKUP)).toBeNull()
    expect(hiddenRecipeOf('e'.repeat(64))).toBeNull()
    expect(isHiddenLookup(SKIFF_LOOKUP)).toBe(true)
    expect(neverSent(SKIFF_LOOKUP)).toBe(true)
  })

  it('out, or with the grant: the lookup yields the ship, and its record is never sent then either', () => {
    const ship = { title: SKIFF.name, prize: { type: 'tool', tool: 'ship', ship: SKIFF.id } }
    setShipGrantForTest(true)
    expect(hiddenRecipeOf(SKIFF_LOOKUP)).toEqual(ship)
    setShipGrantForTest(false)
    expect(hiddenRecipeOf(SKIFF_LOOKUP)).toBeNull()
    setShipReleasedForTest(SKIFF.id)
    expect(hiddenRecipeOf(SKIFF_LOOKUP)).toEqual(ship)
    expect(neverSent(SKIFF_LOOKUP)).toBe(true)
    // The Sailfin's word says nothing about the Skiff.
    setShipReleasedForTest(SKIFF.id, false)
    setShipReleasedForTest(SAILFIN.id)
    expect(hiddenRecipeOf(SKIFF_LOOKUP)).toBeNull()
  })

  it('closed, a build of a listed ship\'s recipe is smashed exactly as a build nobody listed: the same answer, nothing named', async () => {
    const { lookup } = await keyOf(standIn)
    try {
      setHiddenRecipesForTest([])
      const unlisted = await compile(standIn, deps())
      setHiddenRecipesForTest([{ title: 'The Test Ship', prizes: { [lookup]: { type: 'tool', tool: 'ship', ship: SKIFF.id } } }])
      expect(await compile(standIn, deps())).toEqual(unlisted)
      expect(unlisted.found).toEqual([])
      expect(knownName(standIn, [])).toBeNull()
      expect(neverSent(lookup)).toBe(true)
      // Out: the ship, from the app's own copy.
      setShipReleasedForTest(SKIFF.id)
      expect((await compile(standIn, deps())).found).toEqual([{ prize: { type: 'tool', tool: 'ship', ship: SKIFF.id }, name: 'The Test Ship', maker: 'game', lookup, record: null }])
      // And with the grant alone.
      shutAll()
      setShipGrantForTest(true)
      expect((await compile(standIn, deps())).found).toHaveLength(1)
    } finally { setHiddenRecipesForTest([]) }
  }, 120_000)
})

describe('a ship whose recipe the code holds', () => {
  it('closed: the game gives, lists and counts no blueprint of it, and knows no build of it; out, it does', () => {
    const shipGifts = (): string[] => gameGifts().filter((g) => shipByCard(g.cardId)).map((g) => g.cardId)
    const shipBuilds = (): number => gameBuilds().filter((b) => BLUEPRINT_SHIPS.some((k) => shipBuildsOf(k).some((x) => x.arrangement === b.arrangement))).length
    expect(shipGifts()).toEqual([])
    expect(shipBuilds()).toBe(0)
    const closed = gameGifts().length
    // The Ammo Can's is given only once a ship with a gatling is out (lib/blueprint/gameBlueprint.ts ammoGifts).
    expect(gameGifts().map((g) => g.cardId)).not.toContain(AMMO_CAN_CARD_ID)
    for (const k of BLUEPRINT_SHIPS) setShipReleasedForTest(k.id)
    expect(shipGifts()).toEqual(SHIP_GIFTS.map((g) => g.cardId))
    expect(shipBuilds()).toBe(BLUEPRINT_SHIPS.reduce((n, k) => n + shipBuildsOf(k).length, 0))
    expect(gameGifts().map((g) => g.cardId)).toContain(AMMO_CAN_CARD_ID)
    expect(gameGifts().length).toBe(closed + BLUEPRINT_SHIPS.length + 1)
    shutAll()
    setShipGrantForTest(true)
    expect(shipGifts()).toEqual(SHIP_GIFTS.map((g) => g.cardId))
  })

  it('closed, its recipe built is smashed as an unknown build; out, it yields the ship', async () => {
    // Each build of it (a blueprint with a slot of your choice has several: shipBuildsOf), each making its own kind.
    for (const k of BLUEPRINT_SHIPS) for (const b of shipBuildsOf(k)) {
      const made = SHIP_KINDS.find((s) => s.id === b.ship)!
      expect((await compile(b.arrangement, deps())).found, b.ship).toEqual([])
      expect(knownName(b.arrangement, []), b.ship).toBeNull()
      setShipReleasedForTest(k.id)
      setShipReleasedForTest(b.ship)
      expect((await compile(b.arrangement, deps())).found, b.ship).toEqual([{ prize: { type: 'tool', tool: 'ship', ship: b.ship }, name: made.name, maker: 'game', lookup: k.lookup, record: null }])
      expect(knownName(b.arrangement, []), b.ship).toBe(made.name)
      shutAll()
    }
  }, 120_000)
})
