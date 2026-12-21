/**
 * materialGifts.ts - the materials' blueprints as the game's own gifts (lib/blueprint/gameBlueprint.ts gameGifts), each
 * earned by obtaining any block its recipe uses (owner, 2026-12-21).
 */

import type { GameGift } from '../blueprint/gameBlueprint'
import { obtainAny } from '../blueprint/unlockRules'
import { blockName } from '../terrain/blocks'
import { MATERIAL_RECIPES } from './materialRecipes'
import { materialShape } from './materialShape'

export const MATERIAL_GIFTS: readonly GameGift[] = MATERIAL_RECIPES.map((m) => {
  const unlock = obtainAny(m.recipe)
  return {
    cardId: m.cardId, title: m.title, text: `${m.count} ${blockName(m.id)}.`,
    recipe: m.recipe, keyHex: m.keyHex, lookup: m.lookup, prize: { type: 'block' as const, block: m.id, count: m.count },
    types: unlock.kind === 'obtained' ? unlock.blocks : [], unlock, found: `You found the ${m.title} blueprint`,
    // Moved on when the designer's shapes come, so cards already granted are drawn again (redrawIfStale).
    lookAt: 1_795_000_007,
    draw: async () => {
      const shape = materialShape(m.id)
      return shape ? (await import('../blueprint/prizeViews')).geometryImages(shape, 'render', ['iso', 'z', 'y', 'x']) : {}
    },
  }
})
