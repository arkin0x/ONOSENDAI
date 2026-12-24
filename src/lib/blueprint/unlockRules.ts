/**
 * unlockRules.ts - what earns a game blueprint, as data, so a recipe states its own condition where it is written.
 *
 * | rule | earned when |
 * |---|---|
 * | `obtained` | any one of `blocks` was ever collected, on any device |
 * | `crafted` | any one of `blocks`, all materials, was ever made. Nobody can mine another player's block into their bag, so a material collected is one crafted |
 * | `card` | the blueprint `card` is held |
 * | `counted` | MINING's total of `stat` (lib/miningRecord.ts COUNTERS), over all your devices, is at least `min` |
 * | `found` | never by itself: its card is hidden in cyberspace (hiddenRecipes.ts) |
 *
 * A material's blueprint is `obtainAny(its recipe)` (owner, 2026-12-21).
 */

import type { Arrangement } from './format'
import type { Counter } from '../miningRecord'
import { isMade } from '../terrain/blocks'

export type UnlockRule =
  | { kind: 'obtained'; blocks: readonly number[] }
  | { kind: 'crafted'; blocks: readonly number[] }
  | { kind: 'card'; card: string }
  | { kind: 'counted'; stat: Counter; min: number }
  | { kind: 'found' }

/** What a player has done, as the rules ask it. */
export interface Earned {
  /** Every block kind ever collected, on any device, with what is held now. */
  collected: Readonly<Record<number, number>>
  holdsCard: (card: string) => boolean
  /** MINING's total of one thing done, on every device. */
  counted: (stat: Counter) => number
}

const kindsOf = (recipe: Arrangement): number[] => [...new Set(recipe.cells)].filter((id) => id > 0)

/** Any block the recipe uses. */
export const obtainAny = (recipe: Arrangement): UnlockRule => ({ kind: 'obtained', blocks: kindsOf(recipe) })
/** Any material the recipe uses. */
export const craftAny = (recipe: Arrangement): UnlockRule => ({ kind: 'crafted', blocks: kindsOf(recipe).filter(isMade) })

export function unlocked(rule: UnlockRule, earned: Earned): boolean {
  switch (rule.kind) {
    case 'obtained': return rule.blocks.some((id) => (earned.collected[id] ?? 0) > 0)
    case 'crafted': return rule.blocks.some((id) => isMade(id) && (earned.collected[id] ?? 0) > 0)
    case 'card': return earned.holdsCard(rule.card)
    case 'counted': return earned.counted(rule.stat) >= rule.min
    case 'found': return false
  }
}
