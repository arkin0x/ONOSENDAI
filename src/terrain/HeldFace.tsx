/**
 * HeldFace.tsx - the picture a typed thing (a shard, an item, a blueprint, a seed) has in its hotbar slot. On its own,
 * without the hotbar's rules and drags (SlotStrip.tsx), so a chest's or a list's row that shows a blueprint's icon
 * (PrizeIcon.tsx) stays as light as it was.
 */

import { useEffect, useRef } from 'react'
import { MessageFace } from '../hud/MessageThumb'
import { useWorkshop } from '../store/useWorkshop'
import { useInventory } from '../store/useInventory'
import { heldShard, type HeldEntry } from '../lib/terrain/hotbarSlots'
import { useSlotArt } from './bagPanels'
import { fitStyle, useSlotFit } from './slotFit'
import { ShardThumb } from '../hud/ShardThumb'
import { ownThumbKey } from '../store/localObjects'
import { ItemIcon } from '../hud/ItemIcon'
import type { HiddenType } from '../lib/hidden'
import { needWorkshop } from '../store/workshopStorage'

/** The kind an ITEMS row's icon is drawn as. */
function itemType(id: string): HiddenType {
  return (useInventory.getState().items[id]?.type ?? 'key') as HiddenType
}

/** The side, in CSS pixels, a typed slot's picture is drawn at (sharp in the largest slot on a 2x screen); the stylesheet fits it to the slot's art area. */
export const SLOT_ART_PX = 64

/**
 * A typed slot's picture, the one its row shows (owner, 2026-12-05): a shard's own thumbnail; an item's or a
 * blueprint's picture as its ITEMS or BLUEPRINTS row draws it, lent by that row's module (terrain/bagPanels.ts
 * lendSlotArt), so the hotbar loads no renderer of its own; a seed, or anything before its picture is lent, the kind's
 * icon (lucide, never an emoji). Drawn inside .terrain-slot__art, the block tile's box (styles.css).
 */
export function HeldFace({ e, size = SLOT_ART_PX }: { e: HeldEntry; size?: number }): JSX.Element {
  // One shard looked up by id for its picture (never a list of them, which draws through ShardFolders).
  const shard = useWorkshop((s) => (e.kind === 'shard' ? heldShard(s, e.id) : null))
  // The picture's key follows your pieces' versions (store/localObjects.ts ownThumbKey): read here, as a string, so a
  // piece edited in the workshop draws the slot again, not only the shard itself (review, 2026-12-16).
  useWorkshop(() => (shard ? ownThumbKey(shard) : ''))
  // The library is read when something shows it: this slot's picture (boot.tsx).
  useEffect(() => { if (e.kind === 'shard') needWorkshop() }, [e.kind])
  const Art = useSlotArt((s) => (e.kind === 'item' || e.kind === 'blueprint' ? s[e.kind] : undefined))
  const type: HiddenType = e.kind === 'item' ? itemType(e.id) : e.kind === 'seed' ? 'seed' : e.kind === 'blueprint' ? 'blueprint' : 'shard'
  // A shard's picture is fitted by the shape's longest side once its picture is in (slotFit.ts).
  const box = useRef<HTMLSpanElement>(null)
  const fit = useSlotFit(box, shard)
  // A message: the world's sealed letter, the small one (the letter alone: a slot is small whatever size it is drawn
  // at), as ITEMS' rows show it (hud/MessageThumb.tsx, #1156); a coin is drawn by the lent picture, as its row is.
  const icon = type === 'message' ? <MessageFace size={size} small className="terrain-slot__thumb" /> : <ItemIcon type={type} size={size} className="terrain-slot__icon" />
  // Your own shard, so its pieces come from your workshop first, as the workshop's MENU draws them: a composite whose
  // pieces no relay holds showed only placeholder boxes here (owner, 2026-12-15).
  const face = shard ? <ShardThumb shard={shard} size={size} className="terrain-slot__thumb" own />
    : Art ? <Art id={e.id} size={size} fallback={icon} />
      : icon
  return <span ref={box} className={fit ? 'terrain-slot__art is-fitted' : 'terrain-slot__art'} data-art={e.kind} style={fitStyle(fit)}>{face}</span>
}
