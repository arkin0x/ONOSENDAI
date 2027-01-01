/**
 * flareRecipe.test.ts - the beacon flare's recipes (owner's rulings of
 * 2026-12-11, and the simplification after them): one exact game recipe per
 * centre block, each its own item in its block's colour; the guide on the
 * blueprint (the unknown block in the centre) is never matched; the near-miss
 * hint reads the guide's centre as any block; the blueprint is revealed by one
 * of the recipe's known blocks only.
 */

import '../../../test/materialsOn'
import { describe, expect, it } from 'vitest'
import { ANY_BLOCK, ANY_INDEX, CANOPY_GLASS, COBALTINE, FLARE_BLOCKS, FLARE_RECIPE, FLARE_RECIPES, GLOWCORE, LUMENWOOD, fitsGuide, flareOf, flareRecipeOf } from '../flareRecipe'
import { FLARE_LOOKS, flareLook } from '../flareLook'
import { flareItem, flareItemBlock, flareSlotOf, flareBlockOfSlot, isFlareSlot } from '../flareItem'
import { compile, type SmashDeps } from '../../blueprint/smash'
import { knownName } from '../../blueprint/knownBuilds'
import { arrangementMiss, recipeOf } from '../../blueprint/nearMiss'
import { FLARE_GIFT, FLARE_TYPES, giftRecord, holdsTypeOf } from '../../blueprint/gameBlueprint'
import { isPrize } from '../../blueprint/format'
import { KINDS } from '../../terrain/blocks'
import { isWellCore } from '../../gravityWell/wellCore'
import { isWellItem } from '../../gravityWell/wellItem'
import { arrangementFrom } from '../../blueprint/arrangement'
import type { Arrangement } from '../../blueprint/format'

const deps = (): SmashDeps => ({
  known: async () => [], relay: async () => null, remember: () => {}, me: () => 'a'.repeat(64), follows: () => new Set(), muted: () => new Set(), lockHeights: () => [], regionKey: () => null,
})

/** The arrangement with cell `i` set to `id` (0 empties it). */
function withCell(a: Arrangement, i: number, id: number): Arrangement {
  const cells = [...a.cells]
  cells[i] = id
  const out: Array<{ at: [number, number, number]; id: number }> = []
  cells.forEach((c, k) => {
    if (!c) return
    const x = k % a.size[0], z = Math.floor(k / a.size[0]) % a.size[2], y = Math.floor(k / (a.size[0] * a.size[2]))
    out.push({ at: [x, y, z], id: c })
  })
  return arrangementFrom(out)!
}

describe('the beacon flare recipes', () => {
  // A material's flare is made only where materials are (lib/materials/released.ts).

  it('is the 3x3x3 build: 8 Cobaltine round the centre, 8 Lumenwood round a Glowcore, 9 Canopy glass', () => {
    expect([LUMENWOOD, CANOPY_GLASS, COBALTINE, GLOWCORE]).toEqual([13, 14, 41, 42])
    const r = flareRecipeOf(40)
    expect(r.size).toEqual([3, 3, 3])
    expect(r.cells.filter(Boolean)).toHaveLength(27)
    const count = (id: number): number => r.cells.filter((c) => c === id).length
    expect([count(COBALTINE), count(LUMENWOOD), count(GLOWCORE), count(CANOPY_GLASS), count(40)]).toEqual([8, 8, 1, 9, 1])
    expect(r.cells[ANY_INDEX]).toBe(40)
  })

  it('has one recipe per block of the colour table, every known block, never the unknown one', () => {
    expect(FLARE_BLOCKS).toEqual(Object.keys(FLARE_LOOKS).map(Number).sort((a, b) => a - b))
    expect(FLARE_BLOCKS).not.toContain(ANY_BLOCK)
    // A Well Core (lib/gravityWell/wellCore.ts) is a well's heart, never a flare's colour: a flare built round one is no recipe.
    // A Well (lib/gravityWell/wellItem.ts) likewise.
    for (const k of KINDS) if (k.id !== ANY_BLOCK && !isWellCore(k.id) && !isWellItem(k.id)) expect(FLARE_BLOCKS).toContain(k.id)
    for (const k of KINDS) if (isWellCore(k.id) || isWellItem(k.id)) expect(FLARE_BLOCKS).not.toContain(k.id)
    expect(FLARE_RECIPES.size).toBe(FLARE_BLOCKS.length)
  })

  it('matches each centre block exactly, and the item it makes carries that block and its colour', () => {
    for (const b of FLARE_BLOCKS) {
      expect(flareOf(flareRecipeOf(b))).toBe(b)
      expect(knownName(flareRecipeOf(b))).toBe('The Beacon Flare')
      expect(flareItem(b)).toBe(`flare_${b}`)
      expect(flareItemBlock(flareItem(b))).toBe(b)
      expect(isFlareSlot(flareSlotOf(b))).toBe(true)
      expect(flareBlockOfSlot(flareSlotOf(b))).toBe(b)
      expect(flareLook(b).color).toBe(FLARE_LOOKS[b].color)
      expect(isPrize({ type: 'tool', tool: 'beacon-flare', block: b })).toBe(true)
    }
  })

  it('never matches the guide, a wrong ring, an empty centre, or a block no table row names', () => {
    expect(flareOf(FLARE_RECIPE)).toBeNull()
    expect(flareOf(withCell(flareRecipeOf(40), ANY_INDEX, 0))).toBeNull()
    // A Lumenwood swapped for a Cobaltine in the middle layer.
    const mid = FLARE_RECIPE.cells.findIndex((c, i) => c === LUMENWOOD && i > 0)
    expect(flareOf(withCell(flareRecipeOf(40), mid, COBALTINE))).toBeNull()
    expect(flareOf(withCell(flareRecipeOf(40), ANY_INDEX, 99))).toBeNull()
    expect(isPrize({ type: 'tool', tool: 'beacon-flare', block: 255 })).toBe(false)
  })

  it('compiles each of two variants into its own flare, from the client\'s copy', async () => {
    for (const b of [40, 197]) {
      const out = await compile(flareRecipeOf(b), deps())
      expect(out.found.map((f) => f.prize)).toEqual([{ type: 'tool', tool: 'beacon-flare', block: b }])
      expect(out.found[0].maker).toBe('game')
      expect(out.lookup).toMatch(/^[0-9a-f]{64}$/)
    }
  }, 120_000)

  it('reads the guide\'s centre as any block for the near-miss hint only', () => {
    expect(fitsGuide(ANY_BLOCK, 7)).toBe(true)
    expect(fitsGuide(ANY_BLOCK, 0)).toBe(false)
    expect(fitsGuide(COBALTINE, 7)).toBe(false)
    // A whole variant is a recipe, not a miss.
    expect(recipeOf(flareRecipeOf(7))).toBe('flare')
    expect(arrangementMiss(flareRecipeOf(7))).toBeNull()
    // One Canopy glass missing: a near miss of the flare, whatever its centre.
    const glass = flareRecipeOf(7).cells.lastIndexOf(CANOPY_GLASS)
    const miss = arrangementMiss(withCell(flareRecipeOf(7), glass, 0))
    expect(miss?.recipe).toBe('flare')
    expect(miss?.wrong).toEqual([])
    expect(miss?.missing).toBe(1)
  })
})

describe('the flare blueprint', () => {
  it('is revealed by one of the recipe\'s known blocks, never by any other block', () => {
    expect([...FLARE_TYPES].sort((a, b) => a - b)).toEqual([13, 14, 41, 42])
    for (const id of FLARE_TYPES) expect(holdsTypeOf(FLARE_GIFT, { [id]: 1 })).toBe(true)
    for (const k of KINDS) if (!FLARE_TYPES.includes(k.id)) expect(holdsTypeOf(FLARE_GIFT, { [k.id]: 5 })).toBe(false)
    expect(holdsTypeOf(FLARE_GIFT, { [ANY_BLOCK]: 3 })).toBe(false)
  })

  it('shows the guide, the unknown block in the centre, with its prize hidden', async () => {
    expect(FLARE_GIFT.recipe.cells[ANY_INDEX]).toBe(ANY_BLOCK)
    const rec = await giftRecord(FLARE_GIFT, {})
    const sheet = JSON.parse(rec.content) as { prize?: { reveal?: string; text?: string; views?: unknown } }
    expect(sheet.prize?.reveal).toBe('hidden')
    expect(sheet.prize?.text).toBeUndefined()
    expect(sheet.prize?.views).toBeUndefined()
  })
})
