/**
 * markerRecipe.test.ts - the Region Marker's recipe (owner, 2026-12-27; read as drawn, 2026-12-28) and its switch
 * (lib/marker/markerFlag.ts): 22 blocks, 3 by 5 by 3, the Compiler's to compile; its real key and lookup; and OFF means
 * nothing changes: no blueprint, no compile, no slot, no Markers held.
 */

import { bytesToHex } from '@noble/hashes/utils.js'
import { afterEach, describe, expect, it } from 'vitest'
import { isPrize } from '../../blueprint/format'
import { MARKER_GIFT, gameGifts, giftDue } from '../../blueprint/gameBlueprint'
import { MARKER_CARD_ID, MARKER_NO_DEPLOY, MARKER_PRIZE_NAME, TOOL_CARD_ORDER, gameNoDeploy, gamePrizeName, toolName, toolWhat } from '../../blueprint/gameCard'
import { keyOf } from '../../blueprint/keyClient'
import { CARD_BUILDS, GAME_BUILDS } from '../../blueprint/knownBuilds'
import { sameArrangement } from '../../blueprint/recipes'
import { isHiddenLookup } from '../../blueprint/hiddenRecipes'
import { CHROMEBLADE, LENS, STRUT } from '../../materials/materialRecipes'
import { VOIDPEARL } from '../../voidsiren/recipe'
import { MARKER_ID, emptyInventory, markersHeld, markersOfTier, placeable, withMarkerTier, withMarkers } from '../../terrain/terrainDb'
import { keptTools, ownsTool } from '../../terrain/hotbarSlots'
import { MARKER_BUILD_TIERS, MARKER_KEY_HEX, MARKER_LOOKUP, MARKER_RECIPE, MARKER_TIER_RECIPES, MARKER_TYPES, markerItemName, markerVoidpearls } from '../markerRecipe'
import { MARKER_RELEASED, markerAsked, markerOn, markersGranted, setMarkerGrantForTest, setMarkerOnForTest } from '../markerFlag'

afterEach(() => { setMarkerOnForTest(null); setMarkerGrantForTest(0) })

describe('the Region Marker recipe', () => {
  it('is 22 blocks in 3 by 5 by 3: one Lens, three Voidpearl, two Struts and sixteen Chromeblade', () => {
    const n: Record<number, number> = {}
    for (const id of MARKER_RECIPE.cells) if (id) n[id] = (n[id] ?? 0) + 1
    expect(MARKER_RECIPE.size).toEqual([3, 5, 3])
    expect(n).toEqual({ [CHROMEBLADE]: 16, [LENS]: 1, [VOIDPEARL]: 3, [STRUT]: 2 })
    expect([...MARKER_TYPES].sort()).toEqual([CHROMEBLADE, LENS, STRUT, VOIDPEARL].sort())
  })
  it('its key and lookup are the real ones, and no other recipe is it', async () => {
    const k = await keyOf(MARKER_RECIPE)
    expect([bytesToHex(k.key), k.lookup]).toEqual([MARKER_KEY_HEX, MARKER_LOOKUP])
    expect(isHiddenLookup(MARKER_LOOKUP)).toBe(false)
    for (const b of [...GAME_BUILDS, ...CARD_BUILDS]) expect(sameArrangement(b.arrangement, MARKER_RECIPE)).toBe(b.name === MARKER_PRIZE_NAME)
  }, 30_000)
  it('its card and its prize say its name', () => {
    const { prize } = MARKER_GIFT
    expect([isPrize(prize), gamePrizeName(MARKER_CARD_ID), gameNoDeploy({ record: { id: MARKER_CARD_ID } }), toolName(prize as never)]).toEqual([true, MARKER_PRIZE_NAME, MARKER_NO_DEPLOY, MARKER_PRIZE_NAME])
    expect(toolWhat(prize as never)).toContain('takes the name you give it')
    expect(TOOL_CARD_ORDER).toContain(MARKER_CARD_ID)
  })
})

describe('the switch', () => {
  it('is on for everyone (released 2027-01-01), grants nothing off a preview, and reads only 0 to 9', () => {
    expect(MARKER_RELEASED).toBe(true)
    expect(markerOn()).toBe(true)
    expect(markersGranted()).toBe(0)
    expect([markerAsked('3'), markerAsked('0'), markerAsked('10'), markerAsked('x'), markerAsked(null)]).toEqual([3, 0, null, null, null])
  })

  it('off: no blueprint, no compile, no slot and none held, the count kept', async () => {
    setMarkerOnForTest(false)
    expect(gameGifts()).not.toContain(MARKER_GIFT)
    // Its build, smashed while off, is a build like any other: no Region Marker comes of it.
    const { compile } = await import('../../blueprint/smash')
    const deps = { known: async () => [], relay: async () => [], remember: () => {}, me: () => 'a'.repeat(64), follows: () => new Set<string>(), muted: () => new Set<string>(), lockHeights: () => [], regionKey: () => null }
    expect((await compile(MARKER_RECIPE, deps)).found).toEqual([])
    setMarkerOnForTest(true)
    expect((await compile(MARKER_RECIPE, deps)).found.map((f) => f.prize)).toEqual([{ type: 'tool', tool: 'region-marker' }])
    setMarkerOnForTest(false)
    const inv = withMarkers(emptyInventory(), 2)
    expect(inv.markers).toBe(2)
    expect(inv.hotbar).not.toContain(MARKER_ID)
    expect(markersHeld(inv)).toBe(0)
    expect(ownsTool(inv, MARKER_ID)).toBe(false)
    expect(placeable({ ...inv, hotbar: [MARKER_ID, ...inv.hotbar.slice(1)], slot: 0 })).toBeNull()
    expect(keptTools([MARKER_ID], { compiler: false, charges: false, marker: false })[0]).toBe(0)
  }, 30_000)

  it('the blueprint is due with any of its four blocks, or at once where Markers are granted to test with (a preview\'s ?marker=<n>)', () => {
    const pk = 'b'.repeat(64)
    expect(giftDue(MARKER_GIFT, pk, {})).toBe(false)
    for (const id of MARKER_TYPES) expect(giftDue(MARKER_GIFT, pk, { [id]: 1 })).toBe(true)
    setMarkerGrantForTest(2)
    // Granted only where the page may grant (lib/blueprint/devGrant.ts previewHost): never on the production host.
    expect(giftDue(MARKER_GIFT, pk, {})).toBe(markersGranted() > 0)
  })

  it('on: the blueprint is given, the slot joins the bar once, and placing never spends one', () => {
    setMarkerOnForTest(true)
    expect(gameGifts()).toContain(MARKER_GIFT)
    const inv = withMarkers(emptyInventory(), 1)
    expect(inv.hotbar[0]).toBe(MARKER_ID)
    expect(markersHeld(inv)).toBe(1)
    expect(placeable(inv)).toBe(MARKER_ID)
    expect(withMarkers(inv, 3).hotbar.filter((h) => h === MARKER_ID)).toHaveLength(1)
    expect(withMarkers(inv, 0).hotbar).not.toContain(MARKER_ID)
  })
})

describe('the sizes (owner, 2026-12-31: one more Voidpearl each rank)', () => {
  it('are seven builds, one blueprint, Voidpearl 1 to 7 in the column over the Lens, the rest the Grid\'s', () => {
    const builds = CARD_BUILDS.filter((b) => b.cardId === MARKER_CARD_ID)
    expect(builds.map((b) => b.name)).toEqual(MARKER_BUILD_TIERS.map(markerItemName))
    expect(new Set(builds.map((b) => b.lookup))).toEqual(new Set([MARKER_LOOKUP]))
    for (const [i, t] of MARKER_BUILD_TIERS.entries()) {
      const r = MARKER_TIER_RECIPES[t]
      const n: Record<number, number> = {}
      for (const id of r.cells) if (id) n[id] = (n[id] ?? 0) + 1
      expect(n).toEqual({ [CHROMEBLADE]: 16, [LENS]: 1, [VOIDPEARL]: i + 1, [STRUT]: 2 })
      expect(markerVoidpearls(t)).toBe(i + 1)
      // Never taller than the Compiler reaches (16).
      expect(r.size[1]).toBeLessThanOrEqual(16)
    }
    expect(MARKER_TIER_RECIPES[30].size).toEqual([3, 8, 3])
    // No two sizes build alike, so a build yields exactly one size.
    for (const a of MARKER_BUILD_TIERS) for (const b of MARKER_BUILD_TIERS) if (a !== b) expect(sameArrangement(MARKER_TIER_RECIPES[a], MARKER_TIER_RECIPES[b])).toBe(false)
  })
  it('are called by their tier, the Grid still The Region Marker, and each prize names its size', () => {
    expect(markerItemName(12)).toBe('The Region Marker')
    expect(markerItemName(5)).toBe('The Chunk Region Marker')
    expect(markerItemName(30)).toBe('The Sector Region Marker')
    const prize = { type: 'tool', tool: 'region-marker', tier: 20 }
    expect(isPrize(prize)).toBe(true)
    expect(isPrize({ ...prize, tier: 13 })).toBe(false)
    expect(toolName(prize as never)).toBe('The Lattice Region Marker')
  })
  it('are held apart in the bag, one slot for them all', () => {
    setMarkerOnForTest(true)
    let inv = withMarkerTier(emptyInventory(), 5, 2)
    expect(inv.hotbar.filter((h) => h === MARKER_ID)).toHaveLength(1)
    inv = withMarkerTier(inv, 20, 1)
    expect([markersOfTier(inv, 5), markersOfTier(inv, 20), markersOfTier(inv, 12), markersHeld(inv)]).toEqual([2, 1, 0, 3])
    // The Grid's count gone, the slot stays while other sizes are held.
    expect(withMarkers(inv, 0).hotbar).toContain(MARKER_ID)
    expect(withMarkerTier(withMarkerTier(inv, 5, 0), 20, 0).hotbar).not.toContain(MARKER_ID)
  })
})
