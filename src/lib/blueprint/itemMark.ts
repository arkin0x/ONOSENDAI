/**
 * itemMark.ts - item blueprints wear an orange mark (owner, 2026-11-27: "can
 * we mark a blueprint with a special colored mark to designate it as an item
 * blueprint?"). An item blueprint is one whose prize is an item or a tool
 * (today the game's Compiler blueprint; later key items, maybe) rather than a
 * shard. Driven by the prize's kind, never a name, so a new item blueprint
 * gets the mark by itself. A found card's prize is sealed until it is built,
 * so only what this device knows can be marked: the game's own, and your own.
 * A material's prize is blocks, not an item: its blueprint wears a mark of its
 * own the same way (owner, 2026-12-23: "I'd like to do something similar for
 * materials, but maybe do that with a different color and icon").
 * BLUEPRINT_MARKS is the one place that says each mark's colour, icon and word.
 */

import { Hammer, Layers, type LucideIcon } from 'lucide-react'
import type { BlueprintCard } from './blueprintDb'
import { wellItemByCard } from '../gravityWell/wellItem'

/** The Compiler's orange: its ring glows (compilerBreaker.sno.json, built-in palette 117), Rustband's edge too. */
export const ITEM_ORANGE = '#f47000'

/** What a blueprint can be marked as making: a tool (any item) or a material. */
export type BlueprintMark = 'tool' | 'material'

/** Each mark: its colour, the icon on its tab, the chip beside its name on a card and on EXAMINE, and how it is said aloud. */
export const BLUEPRINT_MARKS: Readonly<Record<BlueprintMark, { color: string; Icon: LucideIcon; chip: string; said: string; title: string }>> = {
  tool: { color: ITEM_ORANGE, Icon: Hammer, chip: 'ITEM', said: 'an item blueprint', title: 'An item blueprint: its prize is an item, not a shard' },
  material: { color: '#dfe8f0', Icon: Layers, chip: 'MATERIAL', said: 'a material blueprint', title: 'A material blueprint: its prize is blocks to build with' },
}

/**
 * Whether a card is an item blueprint, by its prize's kind (a tool or an item). A Well's prize is a block (made block 78
 * to 83), but it is an object you place, as the Aurora is, so the game's Well cards are items too (lib/gravityWell/wellItem.ts).
 */
export function isItemBlueprint(card: Pick<BlueprintCard, 'prizeKind' | 'source'> & { record?: { id?: string } }): boolean {
  if (card.source === 'game' && wellItemByCard(card.record?.id)) return true
  return card.prizeKind === 'tool' || card.prizeKind === 'item' || (card.source === 'game' && card.prizeKind !== 'block')
}

/** The mark a card wears, or none: only the game makes materials, so a material's is always the game's own. */
export function blueprintMark(card: Pick<BlueprintCard, 'prizeKind' | 'source'> & { record?: { id?: string } }): BlueprintMark | null {
  return isItemBlueprint(card) ? 'tool' : card.source === 'game' && card.prizeKind === 'block' ? 'material' : null
}

/** Whether a prize is an item (not a shard): for prizes already opened, as the smash's reveal shows them. */
export function isItemPrize(prize: { type: string }): boolean {
  return prize.type === 'tool' || prize.type === 'item'
}
