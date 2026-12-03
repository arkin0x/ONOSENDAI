/**
 * SlotStrip.tsx - getting things into hotbar slots (the hotbar takes anything:
 * lib/terrain/hotbarSlots.ts, store/hotbarPlace.ts).
 *
 * How a shard, an item, a seed or a blueprint gets onto the bar, as planned
 * with the owner (2026-12-03):
 * - Its card or row says TO SLOT n, with the receiving slot lit on a small
 *   strip of the nine slots beside it; a tap on another slot of the strip
 *   changes n (useSlotPick).
 * - With a mouse: a number key with the pointer over a tile sends it to that
 *   slot (useSlotKeys), and a tile dragged onto a slot of the strip, or of the
 *   hotbar itself, goes there (slotDragProps, readSlotDrag).
 * - Things picked up fill from the left (hotbarSlots.ts carriedHeld); the
 *   Compiler keeps slot 1 and its charges the slot after (their slots are
 *   never offered here).
 * - A long press on a hotbar slot offers EMPTY SLOT and MOVE (TerrainView's
 *   Hotbar); the thing stays where it is kept, nothing is lost.
 *
 * The strip and the hotbar draw a slot the same way (SlotFace).
 */

import { useEffect, useRef, useState, type DragEvent } from 'react'
import { create } from 'zustand'
import { Hammer } from 'lucide-react'
import quarryIcon from '../assets/quarry-charge.png'
import { fieldLoaded, terrainSession, useTerrain } from '../store/useTerrain'
import { useWorkshop } from '../store/useWorkshop'
import { useInventory } from '../store/useInventory'
import { HOTBAR_SLOTS, isCompiler, isQuarry, type Inventory } from '../lib/terrain/terrainDb'
import { freeSlot, heldAt, slotEmpty, slotOf, tidyHeldEntry, toolSlot, type HeldEntry } from '../lib/terrain/hotbarSlots'
import { resolveHeld } from '../store/hotbarPlace'
import { slotKey } from './terrainInput'
import { Swatch } from './Swatch'
import { ShardThumb } from '../hud/ShardThumb'
import { ItemIcon } from '../hud/ItemIcon'
import type { HiddenType } from '../lib/hidden'

/** The drag's own type, so nothing else dropped on a slot is read as one of ours. */
export const SLOT_DRAG_TYPE = 'application/x-onosendai-slot'

/** The slot the strip offers when the player tapped one; null follows the suggestion (suggestSlot). */
export const useSlotPick = create<{ slot: number | null }>(() => ({ slot: null }))

/**
 * Where TO SLOT sends `e` when no slot was tapped: the slot it is in already;
 * else the chosen slot when it holds nothing; else the first slot holding
 * nothing; else the chosen slot, unless it is a tool's; else the first slot
 * that is not a tool's.
 */
export function suggestSlot(inv: Pick<Inventory, 'hotbar' | 'held' | 'slot'>, e?: Pick<HeldEntry, 'kind' | 'id'>): number {
  const at = e ? slotOf(inv, e) : -1
  if (at >= 0) return at
  if (slotEmpty(inv, inv.slot)) return inv.slot
  const free = freeSlot(inv)
  if (free >= 0) return free
  if (!toolSlot(inv, inv.slot)) return inv.slot
  for (let i = 0; i < HOTBAR_SLOTS; i++) if (!toolSlot(inv, i)) return i
  return 0
}

/** The receiving slot for `e`: the one tapped on the strip (when it is not a tool's), else suggestSlot. */
export function useReceivingSlot(e?: Pick<HeldEntry, 'kind' | 'id'>): number {
  const inv = useTerrain((s) => s.inventory)
  const picked = useSlotPick((s) => s.slot)
  return picked !== null && !toolSlot(inv, picked) ? picked : suggestSlot(inv, e)
}

/** The kind an ITEMS row's icon is drawn as. */
function itemType(id: string): HiddenType {
  return (useInventory.getState().items[id]?.type ?? 'key') as HiddenType
}

/** A typed slot's picture: the shard's own thumbnail, else the kind's icon (lucide, never an emoji). */
export function HeldFace({ e, size = 22 }: { e: HeldEntry; size?: number }): JSX.Element {
  const shard = useWorkshop((s) => (e.kind === 'shard' ? s.shards.find((x) => x.id === e.id) ?? null : null))
  if (shard) return <ShardThumb shard={shard} size={size} className="terrain-slot__thumb" />
  const type: HiddenType = e.kind === 'item' ? itemType(e.id) : e.kind === 'seed' ? 'seed' : e.kind === 'blueprint' ? 'blueprint' : 'shard'
  return <ItemIcon type={type} size={Math.round(size * 0.72)} className="terrain-slot__icon" />
}

/** What slot `i` shows: a block's swatch, the Compiler's hammer, the charges, a typed thing's face, or nothing. */
export function SlotFace({ inv, i, size = 22 }: { inv: Inventory; i: number; size?: number }): JSX.Element | null {
  const id = inv.hotbar[i]
  if (isCompiler(id)) return <Hammer size={Math.round(size * 0.8)} strokeWidth={2} aria-hidden />
  if (isQuarry(id)) return <img className="terrain-slot__charge" src={quarryIcon} alt="" aria-hidden draggable={false} />
  if (id) return <Swatch id={id} />
  const e = heldAt(inv, i)
  return e ? <HeldFace e={e} size={size} /> : null
}

/** What slot `i` holds, in words, for a title or a label. */
export function slotWords(inv: Inventory, i: number): string {
  const id = inv.hotbar[i]
  if (isCompiler(id)) return 'the Compiler'
  if (isQuarry(id)) return 'the Quarry Charges'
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
      if (useTerrain.getState().toSlot(e, i)) useSlotPick.setState({ slot: i })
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
  if (useTerrain.getState().toSlot(e, i)) useSlotPick.setState({ slot: i })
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
 * (useSlotPick); a tile dragged onto one goes there. The Compiler's and the
 * charges' slots are drawn but never offered.
 */
export function SlotStrip({ entry }: { entry?: HeldEntry }): JSX.Element {
  const inv = useTerrain((s) => s.inventory)
  const at = useReceivingSlot(entry)
  const [over, setOver] = useState<number | null>(null)
  return (
    <div className="slotstrip" role="group" aria-label="Hotbar slots: tap one to send it there">
      {inv.hotbar.map((_, i) => {
        const tool = toolSlot(inv, i)
        return (
          <button
            key={i}
            type="button"
            className={`slotstrip__slot chamfered${i === at ? ' is-on' : ''}${tool ? ' is-tool' : ''}${over === i ? ' is-over' : ''}`}
            disabled={tool}
            aria-pressed={i === at}
            aria-label={`Slot ${i + 1}: ${slotWords(inv, i)}`}
            title={tool ? `Slot ${i + 1} keeps ${slotWords(inv, i)}` : `Slot ${i + 1}: ${slotWords(inv, i)}`}
            onClick={(ev) => { ev?.currentTarget?.blur?.(); useSlotPick.setState({ slot: i }) }}
            {...slotDropProps(i, (o) => setOver(o ? i : null))}
          >
            <span className="slotstrip__num">{i + 1}</span>
            <SlotFace inv={inv} i={i} size={16} />
          </button>
        )
      })}
    </div>
  )
}

/** TO SLOT n: `entry` into the receiving slot; says IN SLOT n once it is there. */
export function ToSlotButton({ entry, className = '' }: { entry: HeldEntry; className?: string }): JSX.Element {
  const inv = useTerrain((s) => s.inventory)
  const at = useReceivingSlot(entry)
  const ready = useHotbarReady()
  const there = slotOf(inv, entry) === at
  return (
    <button
      type="button"
      className={`toslot chamfered${there ? ' is-there' : ''} ${className}`}
      disabled={!ready || there}
      title={!ready ? 'Your hotbar is still loading' : there ? `In slot ${at + 1}` : `Put it in hotbar slot ${at + 1}`}
      onClick={(ev) => { ev?.currentTarget?.blur?.(); if (useTerrain.getState().toSlot(entry, at)) useSlotPick.setState({ slot: at }) }}
    >{there ? `IN SLOT ${at + 1}` : `TO SLOT ${at + 1}`}</button>
  )
}

/** TO SLOT with its strip, for a card or a row's actions. */
export function ToSlot({ entry }: { entry: HeldEntry }): JSX.Element {
  return (
    <div className="toslot-wrap">
      <ToSlotButton entry={entry} />
      <SlotStrip entry={entry} />
    </div>
  )
}
