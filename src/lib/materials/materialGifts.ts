/**
 * materialGifts.ts - the materials' blueprints as the game's own gifts (lib/blueprint/gameBlueprint.ts gameGifts), each
 * earned by obtaining any block its recipe uses (owner, 2026-12-21).
 */

import type { GameGift } from '../blueprint/gameBlueprint'
import { obtainAny, type UnlockRule } from '../blueprint/unlockRules'
import { blockName } from '../terrain/blocks'
import { MATERIAL_RECIPES, WELL_CORE_MATERIALS, type MaterialRecipe } from './materialRecipes'
import { WELL_8, WELL_BLUEPRINT_ABOUT, WELL_BLUEPRINT_NAME, WELL_CARD_ID, WELL_CARD_KEY_HEX, WELL_CARD_LOOKUP, WELL_GUIDE, WELL_ITEMS } from '../gravityWell/wellItem'
import { materialShape } from './materialShape'

/**
 * The look of the materials' blueprint pictures: `pictures`, the look the made-by-script tables carry
 * (scripts/material-pictures.mjs, piecePrize.gen.ts PRIZE_LOOK; checked by test), and `at`, when it came, as the cards'
 * records' created_at. A card already granted with an older record is drawn again (gameBlueprint.ts redrawIfStale), so
 * every new set of pictures takes a later `at`. 2.73.0 (materials as blocks) redrew the pictures and kept the date, so
 * the cards already held went on showing the old pieces (owner, 2027-01-01: "make sure they are all using the NEW
 * material icons").
 */
export const MATERIAL_LOOK = { at: 1_798_700_000, pictures: '2b65def93256431b' } as const

const giftOf = (m: MaterialRecipe, unlock: UnlockRule = obtainAny(m.recipe)): GameGift => {
  return {
    cardId: m.cardId, title: m.title, text: `${m.count} ${blockName(m.id)}.`,
    recipe: m.recipe, keyHex: m.keyHex, lookup: m.lookup, prize: { type: 'block' as const, block: m.id, count: m.count },
    types: unlock.kind === 'obtained' ? unlock.blocks : [], unlock, found: `You found the ${m.title} blueprint`,
    // The designer's shapes, then the piece in its own dark metal and glass (2026-12-22), then the block (2.73.0): cards already granted are drawn again (redrawIfStale).
    lookAt: MATERIAL_LOOK.at,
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
 * The Gravity Well's blueprint (lib/gravityWell/wellItem.ts): ONE for the six Wells (owner, 2026-12-31: "there's only one
 * gravity well recipe and you can just swap in any well core size you want"), its middle "Any Well Core" (WELL_GUIDE).
 * Taught by compiling any Well Core: due once any Well Core was ever collected, on any device, so it follows you as your
 * collected blocks do. Its prize is drawn as a Well 8 (the size the owner first placed); the Well a smash makes is the
 * core's in the middle (smash.ts compile, wellItemOf), never this card's sealed prize. Listed only where they are open
 * (gameBlueprint.ts gameGifts).
 */
export const WELL_GIFT: GameGift = {
  cardId: WELL_CARD_ID, title: WELL_BLUEPRINT_NAME, text: WELL_BLUEPRINT_ABOUT,
  recipe: WELL_GUIDE, keyHex: WELL_CARD_KEY_HEX, lookup: WELL_CARD_LOOKUP, prize: { type: 'block', block: WELL_8, count: 1 },
  types: [], unlock: { kind: 'crafted', blocks: WELL_ITEMS.map((w) => w.core.id) }, found: `You found the ${WELL_BLUEPRINT_NAME} blueprint`,
  lookAt: MATERIAL_LOOK.at,
  draw: async () => (await import('./prizePictures')).materialPrizeViews(WELL_8),
}
