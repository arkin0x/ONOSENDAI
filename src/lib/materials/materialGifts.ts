/**
 * materialGifts.ts - the materials' blueprints as the game's own gifts (lib/blueprint/gameBlueprint.ts gameGifts), each
 * earned by obtaining any block its recipe uses (owner, 2026-12-21).
 */

import type { GameGift } from '../blueprint/gameBlueprint'
import { obtainAny, type UnlockRule } from '../blueprint/unlockRules'
import { blockName } from '../terrain/blocks'
import { MATERIAL_RECIPES, WELL_CORE_MATERIALS, WELL_ITEM_MATERIALS, type MaterialRecipe } from './materialRecipes'
import { WELL_ITEMS } from '../gravityWell/wellItem'
import { materialShape } from './materialShape'

const giftOf = (m: MaterialRecipe, unlock: UnlockRule = obtainAny(m.recipe)): GameGift => {
  return {
    cardId: m.cardId, title: m.title, text: `${m.count} ${blockName(m.id)}.`,
    recipe: m.recipe, keyHex: m.keyHex, lookup: m.lookup, prize: { type: 'block' as const, block: m.id, count: m.count },
    types: unlock.kind === 'obtained' ? unlock.blocks : [], unlock, found: `You found the ${m.title} blueprint`,
    // The designer's shapes, then the piece in its own dark metal and glass (2026-12-22): cards already granted are drawn again (redrawIfStale).
    lookAt: 1_797_900_002,
    draw: async () => {
      // The real piece's pictures (prizePictures.ts); the flat facets only where those cannot be made.
      const real = await (await import('./prizePictures')).materialPrizeViews(m.id)
      if (real.iso) return real
      const shape = materialShape(m.id)
      return shape ? (await import('../blueprint/prizeViews')).geometryImages(shape, 'render', ['iso', 'z', 'y', 'x']) : {}
    },
  }
}

export const MATERIAL_GIFTS: readonly GameGift[] = MATERIAL_RECIPES.map((m) => giftOf(m))
/** The Well Cores' blueprints (lib/gravityWell/wellCore.ts), each shown once you hold a Singularity core; listed only where they are open (gameBlueprint.ts gameGifts). */
export const WELL_CORE_GIFTS: readonly GameGift[] = WELL_CORE_MATERIALS.map((m) => giftOf(m))
/**
 * The Wells' blueprints (lib/gravityWell/wellItem.ts), each taught by compiling the Well Core of its size (owner,
 * 2026-12-31: "When you build a Well Core x, you should get the recipe for Well x"): due once that Well Core was ever
 * collected, on any device, so it follows you as your collected blocks do. Listed only where they are open
 * (gameBlueprint.ts gameGifts).
 */
export const WELL_ITEM_GIFTS: readonly GameGift[] = WELL_ITEM_MATERIALS.map((m, i) => giftOf(m, { kind: 'crafted', blocks: [WELL_ITEMS[i].core.id] }))
