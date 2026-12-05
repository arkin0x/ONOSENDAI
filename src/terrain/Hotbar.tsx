/**
 * Hotbar.tsx - the nine slots, in MAIN and in a VIEW opened from MAIN (the
 * hotbar takes anything: lib/terrain/hotbarSlots.ts).
 *
 * Each slot holds a block, a tool (the Compiler in slot 1 once made, its
 * charges after it) or a typed thing: a shard you made, an item of your own
 * make, a seed's DNA, a blueprint card. 1 to 9, the wheel or a tap choose a
 * slot. A long press (or a right click) on a slot that is not a tool's opens
 * its two actions over the bar: EMPTY SLOT (the thing stays where it is kept,
 * nothing is lost) and MOVE (then tap the slot it goes to; the two swap). A
 * tile dragged here from a list goes into the slot it is dropped on
 * (terrain/SlotStrip.tsx), and so does a BAG tile held and dragged here
 * (terrain/bagDrag.ts): the slot under it lights when it would take it.
 *
 * In VIEW the bar stays with the same slots, in the same places (`view`):
 * blocks place and tools (the Compiler, the Quarry Charges) work in first
 * person only, so their slots are greyed with a thin amber slash, nothing
 * moving, and choosing one says TOOLS AND BLOCKS WORK IN FIRST PERSON in the
 * line over the bar (store/hotbarPlace.ts). A tool's slot is not even chosen
 * there: nothing is armed from VIEW.
 */

import { useEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from 'react'
import { create } from 'zustand'
import { ArrowLeftRight, Eraser } from 'lucide-react'
import { useTerrain } from '../store/useTerrain'
import { isCompiler, isQuarry } from '../lib/terrain/terrainDb'
import { heldAt, slotEmpty, toolSlot } from '../lib/terrain/hotbarSlots'
import { blockName } from '../lib/terrain/blocks'
import { resolveHeld, BLOCKS_FIRST_PERSON, placeHeldFromView } from '../store/hotbarPlace'
import { useWorkshop } from '../store/useWorkshop'
import { slotKey } from './terrainInput'
import { Key } from './TerrainKey'
import { SlotFace, slotDropProps, slotWords } from './SlotStrip'
import { useGuard } from '../hooks/useCover'
import { noCallout } from '../hooks/useRepeatable'
import { escapeTop, modalUp, useEscape } from '../hooks/useEscape'
import { InventorySheet, LONG_PRESS_MS, SlotCount } from './TerrainView'
import { useViewBag } from './TerrainDock'
import { aimBagAtEmpty } from './bagOpen'
import { closeCrewLayer } from './CrewPanel'
import { bagDropTakes, escapeBagDrag, useBagDrag } from './bagDrag'

/** A slot's long-press menu: which slot it is open on, and a MOVE waiting for the slot it goes to. */
export const useSlotMenu = create<{ open: number | null; moving: number | null }>(() => ({ open: null, moving: null }))

/** How far a press may wander, CSS pixels, and still be a long press. */
const PRESS_SLOP = 8

/** The words a VIEW's line says (store/hotbarPlace.ts), kept for a moment. */
export const useViewLine = create<{ words: string | null; at: number }>(() => ({ words: null, at: 0 }))
let viewLineTimer: ReturnType<typeof setTimeout> | undefined
/** Say something in the line over the bar in VIEW for a few seconds. */
export function sayInView(words: string): void {
  clearTimeout(viewLineTimer)
  useViewLine.setState({ words, at: Date.now() })
  viewLineTimer = setTimeout(() => useViewLine.setState({ words: null }), 3200)
}

/**
 * A tap on slot `i`: a MOVE waiting goes there; otherwise the slot is chosen. In VIEW a block slot says why it will not
 * place, and a tool's slot (the Compiler, the Quarry Charges) says so and is not chosen, so nothing is armed from VIEW.
 */
export function tapSlot(i: number, view = false): void {
  const m = useSlotMenu.getState()
  if (m.moving !== null) {
    useSlotMenu.setState({ open: null, moving: null })
    if (m.moving !== i) useTerrain.getState().moveSlot(m.moving, i)
    return
  }
  if (m.open !== null) useSlotMenu.setState({ open: null })
  const st = useTerrain.getState()
  const id = st.inventory.hotbar[i]
  if (view && id) {
    sayInView(BLOCKS_FIRST_PERSON)
    if (isCompiler(id) || isQuarry(id)) return
  }
  st.selectSlot(i)
}

/**
 * A tap (or a click) on slot `i`, not a number key: as tapSlot, and an empty slot also opens the bag for it, to pick
 * what goes in (owner, 2026-12-05: "tapping an empty hotbar slot should open the bag to pick something to put into
 * it"; terrain/bagOpen.ts). A slot that holds something is only chosen, as ever; a MOVE waiting goes there.
 */
export function pressSlot(i: number, view = false): void {
  const st = useTerrain.getState()
  const opens = useSlotMenu.getState().moving === null && slotEmpty(st.inventory, i)
  tapSlot(i, view)
  if (!opens || st.sheet) return
  aimBagAtEmpty()
  useTerrain.getState().setSheet(true)
}

/** One slot's button, with its long press. */
function Slot({ i, view }: { i: number; view: boolean }): JSX.Element {
  const inv = useTerrain((s) => s.inventory)
  const menuOpen = useSlotMenu((s) => s.open === i)
  const moving = useSlotMenu((s) => s.moving)
  const [over, setOver] = useState(false)
  // A BAG tile up over this slot (terrain/bagDrag.ts): lit when the slot would take it.
  const bagLoad = useBagDrag((d) => (d.phase === 'dragging' && d.over === i ? d.load : null))
  const press = useRef<{ x: number; y: number; timer: ReturnType<typeof setTimeout>; long: boolean } | null>(null)
  useEffect(() => () => { if (press.current) clearTimeout(press.current.timer) }, [])
  const id = inv.hotbar[i]
  const e = heldAt(inv, i)
  const tool = toolSlot(inv, i)
  const n = id && !tool ? inv.counts[id] ?? 0 : null
  const left = isQuarry(id) ? inv.charges ?? 0 : null
  const thing = e ? resolveHeld(e) : null
  // Blocks place and tools work in first person only: in VIEW their slots are greyed with the slash, in place.
  const offInView = view && !!id
  // Only a slot holding something has the menu: an empty one has nothing to empty or move.
  const menuable = !tool && (!!id || !!e)
  const label = isCompiler(id) ? `The Compiler, slot ${i + 1}`
    : isQuarry(id) ? `Quarry Charges, ${left} left, slot ${i + 1}`
      : id ? `${blockName(id)}, ${n} carried, slot ${i + 1}`
        : thing ? `${thing.name}, slot ${i + 1}` : `Empty slot ${i + 1}: open the bag to equip something`
  const title = offInView && tool ? `${isCompiler(id) ? 'The Compiler' : 'Quarry Charges'}: tools work in first person (${i + 1})`
    : isCompiler(id) ? `The Compiler: hold SMASH (${i + 1})`
    : isQuarry(id) ? (left ? `Quarry Charges: ${left}. PLACE one to loosen a 7x7x7 area (${i + 1})` : `No Quarry Charges left: compile more (${i + 1})`)
      : offInView ? `${blockName(id)}: blocks place in first person (${i + 1})`
        : id ? `${blockName(id)}: ${n} (${i + 1})`
          : thing ? `${thing.name}${thing.missing ? ': gone from where it was kept' : ''}. PLACE puts it where you aim (${i + 1}). Hold for EMPTY SLOT or MOVE`
            : `Empty slot: tap to equip something from your bag (${i + 1})`
  const startPress = (ev: ReactPointerEvent): void => {
    if (!menuable || (ev.pointerType === 'mouse' && ev.button !== 0)) return
    const p = { x: ev.clientX, y: ev.clientY, long: false, timer: setTimeout(() => { p.long = true; useSlotMenu.setState({ open: i, moving: null }) }, LONG_PRESS_MS) }
    press.current = p
  }
  const movePress = (ev: ReactPointerEvent): void => {
    const p = press.current
    if (p && Math.hypot(ev.clientX - p.x, ev.clientY - p.y) > PRESS_SLOP) { clearTimeout(p.timer); press.current = null }
  }
  const endPress = (): void => { if (press.current && !press.current.long) clearTimeout(press.current.timer) }
  const cls = ['terrain-slot']
  if (isCompiler(id)) cls.push('terrain-slot--compiler')
  if (isQuarry(id)) cls.push('terrain-slot--quarry')
  if (e) cls.push('terrain-slot--held')
  if (i === inv.slot) cls.push('is-on')
  if ((id && !tool && n === 0) || (isQuarry(id) && left === 0) || thing?.missing) cls.push('is-out')
  if (offInView) cls.push('is-view-off')
  if (menuOpen) cls.push('is-menu')
  if (moving !== null) cls.push(moving === i ? 'is-moving' : 'is-move-target')
  if (over || (bagLoad && bagDropTakes(bagLoad, inv, i))) cls.push('is-over')
  return (
    <button
      className={cls.join(' ')}
      {...noCallout}
      disabled={isQuarry(id) && left === 0 && moving === null}
      onPointerDown={startPress}
      onPointerMove={movePress}
      onPointerUp={endPress}
      onPointerCancel={endPress}
      onPointerLeave={endPress}
      onContextMenu={(ev) => { ev.preventDefault(); if (menuable) useSlotMenu.setState({ open: i, moving: null }) }}
      onClick={(ev) => {
        ev?.currentTarget?.blur?.()
        // The click a long press ends in is the menu's, not a choice.
        if (press.current?.long) { press.current = null; return }
        press.current = null
        pressSlot(i, view)
      }}
      aria-label={label}
      aria-pressed={i === inv.slot}
      aria-haspopup={menuable ? 'menu' : undefined}
      title={title}
      data-hotbar-slot={i}
      {...slotDropProps(i, setOver)}
    >
      <span className="terrain-slot__num">{i + 1}</span>
      <SlotFace inv={inv} i={i} />
      <SlotCount id={id} n={id ? left ?? n : null} />
      {offInView && <span className="terrain-slot__slash" aria-hidden />}
    </button>
  )
}

/** EMPTY SLOT and MOVE over the bar, for the slot long-pressed; a MOVE then waits for the slot it goes to. */
function SlotMenu(): JSX.Element | null {
  const open = useSlotMenu((s) => s.open)
  const moving = useSlotMenu((s) => s.moving)
  const inv = useTerrain((s) => s.inventory)
  const shown = open !== null || moving !== null
  useEscape('chip', shown, () => useSlotMenu.setState({ open: null, moving: null }))
  if (moving !== null) {
    return (
      <div className="slotmenu chamfered" role="status">
        <span className="slotmenu__words">Tap the slot it goes to</span>
        <button type="button" className="slotmenu__btn" onClick={() => useSlotMenu.setState({ open: null, moving: null })}>CANCEL</button>
      </div>
    )
  }
  if (open === null) return null
  const empty = !inv.hotbar[open] && !heldAt(inv, open)
  return (
    <div className="slotmenu chamfered" role="menu" aria-label={`Slot ${open + 1}: ${slotWords(inv, open)}`} style={{ ['--slot-at' as string]: open }}>
      <span className="slotmenu__words">SLOT {open + 1}</span>
      <button type="button" role="menuitem" className="slotmenu__btn" disabled={empty} title="Take it off the bar. It stays in your inventory." onClick={() => { useTerrain.getState().emptySlot(open); useSlotMenu.setState({ open: null, moving: null }) }}>
        <Eraser size={13} strokeWidth={2.25} aria-hidden />EMPTY SLOT
      </button>
      <button type="button" role="menuitem" className="slotmenu__btn" disabled={empty} title="Move it to another slot: tap that slot next" onClick={() => useSlotMenu.setState({ open: null, moving: open })}>
        <ArrowLeftRight size={13} strokeWidth={2.25} aria-hidden />MOVE
      </button>
    </div>
  )
}

/** The bar: nine slots, the slot menu over it, and whatever sits beside it (`after`: GRAVITY in MAIN). */
export function HotbarSlots({ view = false, after }: { view?: boolean; after?: JSX.Element }): JSX.Element {
  const n = useTerrain((s) => s.inventory.hotbar.length)
  // A target marker on the screen's edge stands clear of the hotbar (hooks/useCover useGuard).
  const guardRef = useGuard()
  // A long press's menu, or a MOVE waiting, goes with its bar (TERRAIN left, VIEW shut): never a stale prompt on the next.
  useEffect(() => () => useSlotMenu.setState({ open: null, moving: null }), [])
  return (
    <div ref={guardRef} className={`terrain-hotbar${view ? ' terrain-hotbar--view' : ''}`} role="toolbar" aria-label="What you carry" data-chat-avoid>
      <SlotMenu />
      {Array.from({ length: n }, (_, i) => <Slot key={i} i={i} view={view} />)}
      {after}
    </div>
  )
}

/** The line over the bar in VIEW (its slot always there, so nothing moves), and the key that places. */
export function ViewLine(): JSX.Element {
  const words = useViewLine((s) => s.words)
  return <div className="terrain-viewline" role="status" aria-live="polite">{words ? <span className="terrain-viewline__text">{words}</span> : null}</div>
}

/** PLACE HERE beside the bar in VIEW: a typed slot at the view's cursor, at any distance (E). Dim with a block or nothing in hand. */
function PlaceHere(): JSX.Element {
  const typed = useTerrain((s) => heldAt(s.inventory, s.inventory.slot) !== null)
  return (
    <button
      type="button"
      className={`terrain-placehere chamfered${typed ? '' : ' is-dim'}`}
      aria-keyshortcuts="E"
      title={typed ? 'Place it at the cursor: the cards open there (E)' : 'Choose a shard, an item, a seed or a blueprint to place it here'}
      onClick={(e) => { e?.currentTarget?.blur?.(); placeHeldFromView(sayInView) }}
    >PLACE HERE<Key desktop>E</Key></button>
  )
}

/**
 * The hotbar in a VIEW opened from MAIN (store/viewToggle.ts): the same nine
 * slots in the same places, 1 to 9 choosing, E placing a typed slot at the
 * cursor; a block or tool slot greyed in place (TOOLS AND BLOCKS WORK IN FIRST PERSON).
 */
export function ViewHotbar(): JSX.Element | null {
  const shown = useViewBag()
  const bag = useTerrain((s) => s.sheet)
  // The bag goes with VIEW's hotbar: leaving it (MAIN opens its own, shut), placing or SCAN puts it away.
  useEffect(() => { if (!shown && !useTerrain.getState().active && useTerrain.getState().sheet) useTerrain.getState().setSheet(false) }, [shown])
  useEffect(() => {
    if (!shown || typeof window === 'undefined') return
    const down = (ev: KeyboardEvent): void => {
      // The workshop open over the view: 1 to 6 and E are the bench's (as useKeyboard steps aside for it).
      if (ev.metaKey || ev.ctrlKey || ev.altKey || useWorkshop.getState().open) return
      const t = ev.target as HTMLElement | null
      if (t?.closest?.('input, textarea, select, [contenteditable="true"]')) return
      // I opens the bag and shuts it, as in MAIN (the BAG button prints it); Esc shuts it.
      const sheet = useTerrain.getState().sheet
      if (ev.code === 'KeyI' && (sheet || (!modalUp() && !document.querySelector('[aria-modal="true"]')))) {
        ev.preventDefault(); ev.stopImmediatePropagation()
        if (!ev.repeat) useTerrain.getState().setSheet(!sheet)
        return
      }
      // Esc closes what is on top first (the Crew picker, a search's text), then the bag, as in MAIN.
      // Esc with a bag tile up puts it down, and only that: the bag stays open (terrain/bagDrag.ts).
      if (ev.code === 'Escape' && escapeBagDrag()) { ev.preventDefault(); ev.stopImmediatePropagation(); return }
      if (ev.code === 'Escape' && sheet) { ev.preventDefault(); ev.stopImmediatePropagation(); if (!closeCrewLayer() && !escapeTop()) useTerrain.getState().setSheet(false); return }
      if (document.querySelector('[aria-modal="true"]')) return
      const i = slotKey(ev.code)
      if (i !== null) { ev.preventDefault(); ev.stopImmediatePropagation(); if (!ev.repeat) tapSlot(i, true); return }
      // E places a typed slot at the cursor; with a block or nothing in hand it is left to VIEW's zoom, as before.
      if (ev.code === 'KeyE' && heldAt(useTerrain.getState().inventory, useTerrain.getState().inventory.slot)) {
        ev.preventDefault(); ev.stopImmediatePropagation()
        if (!ev.repeat) placeHeldFromView(sayInView)
      }
    }
    window.addEventListener('keydown', down, true)
    return () => window.removeEventListener('keydown', down, true)
  }, [shown])
  if (!shown) return null
  return (
    <>
      <div className="terrain-viewbar">
        <ViewLine />
        <HotbarSlots view after={<PlaceHere />} />
      </div>
      {/* The bag in VIEW: MAIN's own (TerrainView.tsx InventorySheet), in a room of its own over VIEW's HUD. */}
      {bag && <div className="terrain-bagroom"><InventorySheet /></div>}
    </>
  )
}
