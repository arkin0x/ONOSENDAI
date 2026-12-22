/**
 * SlotStrip.tsx - getting things into hotbar slots (the hotbar takes anything:
 * lib/terrain/hotbarSlots.ts, store/hotbarPlace.ts).
 *
 * How a shard, an item, a seed or a blueprint gets onto the bar, as planned
 * with the owner (2026-12-03):
 * - Its card or row says EQUIP, into slot n. In the BAG the real hotbar under the card is
 *   the row of slots: a tap on one of its slots changes n (useSlotPick;
 *   terrain/Hotbar.tsx pressSlot). PLACE OBJECT still draws a small strip of
 *   the nine slots for it, whose tap does the same. n is the first slot holding nothing, from the
 *   left; a slot that holds something is only ever replaced when the player
 *   taps it. The tap counts for one TO SLOT: after it (and when the list
 *   closes) n is the next free slot again.
 * - With a mouse: a number key with the pointer over a tile sends it to that
 *   slot (useSlotKeys), and a tile dragged onto a slot of the strip, or of the
 *   hotbar itself, goes there (slotDragProps, readSlotDrag).
 * - Things picked up fill from the left (hotbarSlots.ts carriedHeld). Any
 *   slot takes anything, the Compiler's and the charges' too (owner,
 *   2026-12-05): the tool leaves the bar and stays yours.
 * - A long press on a hotbar slot offers EMPTY SLOT and MOVE (TerrainView's
 *   Hotbar); the thing stays where it is kept, nothing is lost.
 *
 * The strip and the hotbar draw a slot the same way (SlotFace).
 */

import { useEffect, useRef, useState, type DragEvent } from 'react'
import { create } from 'zustand'
import quarryIcon from '../assets/quarry-charge.png'
import auroraIcon from '../assets/aurora.png'
import voidsirenIcon from '../assets/voidsiren.png'
import { compilerArt, podArt } from './salvageArt'
import { MessageFace } from '../hud/MessageThumb'
import { fieldLoaded, terrainSession, useTerrain } from '../store/useTerrain'
import { useWorkshop } from '../store/useWorkshop'
import { useInventory } from '../store/useInventory'
import { isAurora, isCompiler, isPod, isQuarry, isShip, type Inventory } from '../lib/terrain/terrainDb'
import { shipByItem } from '../lib/ships/shipDef'
import { ShipFace } from './ShipFace'
import { flareBlockOfSlot, isFlareSlot } from '../lib/flare/flareItem'
import { isVoidsiren } from '../lib/voidsiren/item'
import { blockName } from '../lib/terrain/blocks'
import { FlareFace } from '../hud/flare/FlareFace'
import { freeSlot, heldAt, slotOf, tidyHeldEntry, type HeldEntry } from '../lib/terrain/hotbarSlots'
import { heldShard, resolveHeld } from '../store/hotbarPlace'
import { slotKey } from './terrainInput'
import { useSlotArt } from './bagPanels'
import { fitStyle, useSlotFit } from './slotFit'
import { Swatch } from './Swatch'
import { ShardThumb } from '../hud/ShardThumb'
import { ownThumbKey } from '../store/localObjects'
import { ItemIcon } from '../hud/ItemIcon'
import type { HiddenType } from '../lib/hidden'
import { needWorkshop } from '../store/workshopStorage'

/** The drag's own type, so nothing else dropped on a slot is read as one of ours. */
export const SLOT_DRAG_TYPE = 'application/x-onosendai-slot'

/** The slot the player tapped on a strip, for the next TO SLOT only; null follows the suggestion (suggestSlot). */
export const useSlotPick = create<{ slot: number | null }>(() => ({ slot: null }))

/** The tapped slot is spent: the next TO SLOT goes to the next free slot again. */
export function forgetSlotPick(): void {
  if (useSlotPick.getState().slot !== null) useSlotPick.setState({ slot: null })
}

/**
 * Where TO SLOT sends `e` when no slot was tapped: the slot it is in already;
 * else the first slot holding nothing, from the left; else -1 (the bar is
 * full: a slot is only replaced when the player taps it).
 */
export function suggestSlot(inv: Pick<Inventory, 'hotbar' | 'held' | 'slot'>, e?: Pick<HeldEntry, 'kind' | 'id'>): number {
  const at = e ? slotOf(inv, e) : -1
  if (at >= 0) return at
  return freeSlot(inv)
}

/** The receiving slot for `e`: the one tapped on the strip (any slot), else suggestSlot; -1 when the bar is full and none was tapped. */
export function useReceivingSlot(e?: Pick<HeldEntry, 'kind' | 'id'>): number {
  const inv = useTerrain((s) => s.inventory)
  const picked = useSlotPick((s) => s.slot)
  return picked !== null ? picked : suggestSlot(inv, e)
}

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

/** What slot `i` shows: a block's swatch, the Compiler's head, the charges, a typed thing's face, or nothing. */
export function SlotFace({ inv, i, size }: { inv: Inventory; i: number; size?: number }): JSX.Element | null {
  const id = inv.hotbar[i]
  // The Compiler's head close up, filling the slot inside its line, the handle running down and to the left out of the
  // frame (owner, 2026-12-06): a picture drawn once from its model, as the charges' is (styles.css .terrain-slot__compiler).
  if (isCompiler(id)) return <img className="terrain-slot__compiler" src={compilerArt(inv)} alt="" aria-hidden draggable={false} />
  if (isQuarry(id)) return <img className="terrain-slot__charge" src={quarryIcon} alt="" aria-hidden draggable={false} />
  // The Hex Hive launcher, drawn once from the pod's model (assets/swarm-pod.png, by scripts/swarm-pod-icon.mjs), as the charges' picture is.
  if (isPod(id)) return <img className="terrain-slot__pod-art" src={podArt(inv)} alt="" aria-hidden draggable={false} />
  if (isShip(id)) return <ShipFace id={id} />
  if (isFlareSlot(id)) return <FlareFace block={flareBlockOfSlot(id)} size={size ?? 34} />
  // The Aurora: the Sky Projector, drawn once from its model (assets/aurora.png, by scripts/aurora-icon.mjs), as the pod's picture is.
  if (isAurora(id)) return <img className="terrain-slot__aurora-art" src={auroraIcon} alt="" aria-hidden draggable={false} />
  // The Voidsiren, drawn once from its model (assets/voidsiren.png, by scripts/voidsiren-icon.mjs).
  if (isVoidsiren(id)) return <img className="terrain-slot__aurora-art" src={voidsirenIcon} alt="" aria-hidden draggable={false} />
  if (id) return <Swatch id={id} />
  const e = heldAt(inv, i)
  return e ? <HeldFace e={e} size={size} /> : null
}

/** What slot `i` holds, in words, for a title or a label. */
export function slotWords(inv: Inventory, i: number): string {
  const id = inv.hotbar[i]
  if (isCompiler(id)) return 'the Compiler'
  if (isQuarry(id)) return 'the Quarry Charges'
  if (isPod(id)) return 'the Swarm Pod'
  if (isShip(id)) return shipByItem(id)?.name ?? 'a ship'
  if (isAurora(id)) return 'the Aurora'
  if (isVoidsiren(id)) return 'the Voidsiren'
  if (isFlareSlot(id)) return `the ${blockName(flareBlockOfSlot(id))} Beacon Flare`
  if (id) return 'blocks'
  const e = heldAt(inv, i)
  return e ? resolveHeld(e).name : 'nothing'
}

/** Drag props for a tile: a mouse drags it onto a slot (the strip's, or the hotbar's). `extra` runs first (a folder drag of its own). */
export function slotDragProps(e: HeldEntry, extra?: (ev: DragEvent) => void): { draggable: true; onDragStart: (ev: DragEvent) => void } {
  return {
    draggable: true,
    onDragStart: (ev) => {
      extra?.(ev)
      try { ev.dataTransfer.setData(SLOT_DRAG_TYPE, JSON.stringify(e)) } catch { /* a browser that refuses a custom type: the tile still drags for its folder */ }
      ev.dataTransfer.effectAllowed = 'copyMove'
    },
  }
}

/** The entry a drop carries, or null when it is not one of ours. */
export function readSlotDrag(ev: Pick<DragEvent, 'dataTransfer'>): HeldEntry | null {
  try {
    const raw = ev.dataTransfer?.getData(SLOT_DRAG_TYPE)
    return raw ? tidyHeldEntry(JSON.parse(raw)) : null
  } catch { return null }
}

/** Whether a drag over a slot is one of ours (the payload cannot be read until the drop). */
export function carriesSlotDrag(ev: Pick<DragEvent, 'dataTransfer'>): boolean {
  return !!ev.dataTransfer && Array.from(ev.dataTransfer.types ?? []).includes(SLOT_DRAG_TYPE)
}

/** Drop props for slot `i`: one of ours dropped there goes into it (useTerrain toSlot). */
export function slotDropProps(i: number, onOver?: (over: boolean) => void): { onDragOver: (ev: DragEvent) => void; onDragLeave: () => void; onDrop: (ev: DragEvent) => void } {
  return {
    onDragOver: (ev) => { if (carriesSlotDrag(ev)) { ev.preventDefault(); ev.dataTransfer.dropEffect = 'copy'; onOver?.(true) } },
    onDragLeave: () => onOver?.(false),
    onDrop: (ev) => {
      onOver?.(false)
      const e = readSlotDrag(ev)
      if (!e) return
      ev.preventDefault()
      useTerrain.getState().toSlot(e, i)
      forgetSlotPick()
    },
  }
}

/** A key pressed over a tile: 1 to 9 send `e` to that slot. True when it was one of those and was taken. */
export function sendByKey(e: HeldEntry | null, ev: Pick<KeyboardEvent, 'code' | 'metaKey' | 'ctrlKey' | 'altKey' | 'repeat' | 'target' | 'preventDefault' | 'stopImmediatePropagation'>): boolean {
  if (!e || ev.metaKey || ev.ctrlKey || ev.altKey || ev.repeat) return false
  const t = ev.target as HTMLElement | null
  if (t?.closest?.('input, textarea, select, [contenteditable="true"]')) return false
  const i = slotKey(ev.code)
  if (i === null) return false
  ev.preventDefault()
  ev.stopImmediatePropagation()
  useTerrain.getState().toSlot(e, i)
  forgetSlotPick()
  return true
}

/**
 * With a mouse, a number key while the pointer is over a tile sends it to that
 * slot. Returns the props for the tile. Keys are heard only while hovered, and
 * never while typing in a field.
 */
export function useSlotKeys(e: HeldEntry | null): { onPointerEnter: () => void; onPointerLeave: () => void } {
  const [over, setOver] = useState(false)
  const entry = useRef(e)
  entry.current = e
  useEffect(() => {
    if (!over || typeof window === 'undefined') return
    const down = (ev: KeyboardEvent): void => { sendByKey(entry.current, ev) }
    window.addEventListener('keydown', down, true)
    return () => window.removeEventListener('keydown', down, true)
  }, [over])
  return { onPointerEnter: () => setOver(true), onPointerLeave: () => setOver(false) }
}

/** Whether the hotbar has been read from this device yet: before, a slot set would be overwritten by the read. */
export function useHotbarReady(): boolean {
  useTerrain((s) => s.inventory)
  return fieldLoaded(terrainSession)
}

/**
 * The nine slots, small: the receiving slot lit; a tap on another changes it
 * (useSlotPick); a tile dragged onto one goes there. Every slot is offered, the
 * Compiler's and the charges' too.
 */
export function SlotStrip({ entry }: { entry?: HeldEntry }): JSX.Element {
  const inv = useTerrain((s) => s.inventory)
  const at = useReceivingSlot(entry)
  const [over, setOver] = useState<number | null>(null)
  // The list or card closing spends a tapped slot too.
  useEffect(() => forgetSlotPick, [])
  return (
    <div className="slotstrip" role="group" aria-label="Hotbar slots: tap one to send it there">
      {inv.hotbar.map((_, i) => {
        return (
          <button
            key={i}
            type="button"
            className={`slotstrip__slot${i === at ? ' is-on' : ''}${over === i ? ' is-over' : ''}`}
            aria-pressed={i === at}
            aria-label={`Slot ${i + 1}: ${slotWords(inv, i)}`}
            title={`Slot ${i + 1}: ${slotWords(inv, i)}`}
            onClick={(ev) => { ev?.currentTarget?.blur?.(); useSlotPick.setState({ slot: i }) }}
            {...slotDropProps(i, (o) => setOver(o ? i : null))}
          >
            {/* The picture small in a 36 by 44 tap area: the chamfer is the face's, so the whole area takes the tap. */}
            <span className="slotstrip__face chamfered">
              <span className="slotstrip__num">{i + 1}</span>
              <SlotFace inv={inv} i={i} size={16} />
            </span>
          </button>
        )
      })}
    </div>
  )
}

/**
 * EQUIP: `entry` into the receiving slot; EQUIPPED once it is there. Its words never name the slot (owner,
 * 2026-12-05 evening: "The 'EQUIP 5' when slot 5 is selected is confusing. Just say 'EQUIP'"): the slot's outline
 * closes in on it as it goes in (terrain/SlotPulse.tsx), and the title still names it for a mouse.
 * `act`: drawn as one of a row's actions (chest__act, like the rest of its line).
 */
export function ToSlotButton({ entry, className = '', act = false, onEquipped }: { entry: HeldEntry; className?: string; act?: boolean; onEquipped?: () => void }): JSX.Element {
  const inv = useTerrain((s) => s.inventory)
  const at = useReceivingSlot(entry)
  const ready = useHotbarReady()
  const there = at >= 0 && slotOf(inv, entry) === at
  const full = at < 0
  return (
    <button
      type="button"
      className={act ? `chest__act${there ? ' is-on' : ''} ${className}` : `toslot chamfered${there ? ' is-there' : ''} ${className}`}
      disabled={!ready || there || full}
      title={!ready ? 'Your hotbar is still loading' : there ? `In slot ${at + 1}` : full ? 'Every slot holds something: tap the one to equip it in' : `Equip it in hotbar slot ${at + 1}`}
      onClick={(ev) => { ev?.currentTarget?.blur?.(); if (at >= 0 && useTerrain.getState().toSlot(entry, at)) onEquipped?.(); forgetSlotPick() }}
    >{there ? 'EQUIPPED' : full ? 'PICK A SLOT' : 'EQUIP'}</button>
  )
}

