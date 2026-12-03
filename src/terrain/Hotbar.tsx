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
 * (terrain/SlotStrip.tsx).
 *
 * In VIEW the bar stays with the same slots, in the same places (`view`):
 * blocks place in first person only, so a block slot is greyed with a thin
 * amber slash, nothing moving, and choosing it says BLOCKS PLACE IN FIRST
 * PERSON in the line over the bar (store/hotbarPlace.ts).
 */

import { useEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from 'react'
import { create } from 'zustand'
import { ArrowLeftRight, Eraser } from 'lucide-react'
import { useTerrain } from '../store/useTerrain'
import { isCompiler, isQuarry } from '../lib/terrain/terrainDb'
import { heldAt, toolSlot } from '../lib/terrain/hotbarSlots'
import { blockName } from '../lib/terrain/blocks'
import { resolveHeld, BLOCKS_FIRST_PERSON, buildBlockWhy, placeHeldFromView } from '../store/hotbarPlace'
import { useViewToggle } from '../store/viewToggle'
import { useCyberspace } from '../store/useCyberspace'
import { useBuilder } from '../store/useBuilder'
import { useScan } from '../store/useScan'
import { slotKey } from './terrainInput'
import { Key } from './TerrainKey'
import { SlotFace, slotDropProps, slotWords } from './SlotStrip'
import { useGuard } from '../hooks/useCover'
import { noCallout } from '../hooks/useRepeatable'
import { useEscape } from '../hooks/useEscape'
import { LONG_PRESS_MS, SlotCount } from './TerrainView'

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

/** Where the bar is: MAIN (first person), a VIEW opened from MAIN, or BUILD's bar. */
export type HotbarWhere = 'main' | 'view' | 'build'

/**
 * A tap on slot `i`: a MOVE waiting goes there; otherwise the slot is chosen.
 * In VIEW a block slot says why it will not place; in BUILD a block slot says
 * so when the build cursor is past its reach.
 */
export function tapSlot(i: number, where: HotbarWhere = 'main'): void {
  const m = useSlotMenu.getState()
  if (m.moving !== null) {
    useSlotMenu.setState({ open: null, moving: null })
    if (m.moving !== i) useTerrain.getState().moveSlot(m.moving, i)
    return
  }
  if (m.open !== null) useSlotMenu.setState({ open: null })
  const st = useTerrain.getState()
  st.selectSlot(i)
  const id = st.inventory.hotbar[i]
  const block = !!id && !isCompiler(id) && !isQuarry(id)
  if (where === 'view' && block) sayInView(BLOCKS_FIRST_PERSON)
  if (where === 'build' && block) { const why = buildBlockWhy(); if (why) sayInView(why) }
}

/** One slot's button, with its long press. */
function Slot({ i, where }: { i: number; where: HotbarWhere }): JSX.Element {
  const view = where === 'view'
  const inv = useTerrain((s) => s.inventory)
  const menuOpen = useSlotMenu((s) => s.open === i)
  const moving = useSlotMenu((s) => s.moving)
  const [over, setOver] = useState(false)
  const press = useRef<{ x: number; y: number; timer: ReturnType<typeof setTimeout>; long: boolean } | null>(null)
  useEffect(() => () => { if (press.current) clearTimeout(press.current.timer) }, [])
  const id = inv.hotbar[i]
  const e = heldAt(inv, i)
  const tool = toolSlot(inv, i)
  const n = id && !tool ? inv.counts[id] ?? 0 : null
  const left = isQuarry(id) ? inv.charges ?? 0 : null
  const thing = e ? resolveHeld(e) : null
  // Blocks place in first person only: in VIEW a block slot is greyed with its slash, in place.
  const blockInView = view && !!id && !tool
  // In BUILD a block slot past reach (or at another zoom) is dimmed with an amber dot, in place.
  const buildWhy = useCyberspace((cs) => (where === 'build' && !!id && !tool ? buildBlockWhy(cs) : null))
  const blockFar = where === 'build' && !!id && !tool && buildWhy !== null
  // Only a slot holding something has the menu: an empty one has nothing to empty or move.
  const menuable = !tool && (!!id || !!e)
  const label = isCompiler(id) ? `The Compiler, slot ${i + 1}`
    : isQuarry(id) ? `Quarry Charges, ${left} left, slot ${i + 1}`
      : id ? `${blockName(id)}, ${n} carried, slot ${i + 1}`
        : thing ? `${thing.name}, slot ${i + 1}` : `Empty slot ${i + 1}`
  const title = isCompiler(id) ? `The Compiler: hold SMASH (${i + 1})`
    : isQuarry(id) ? (left ? `Quarry Charges: ${left}. PLACE one to loosen a 7x7x7 area (${i + 1})` : `No Quarry Charges left: compile more (${i + 1})`)
      : blockInView ? `${blockName(id)}: blocks place in first person (${i + 1})`
        : id ? `${blockName(id)}: ${n} (${i + 1})`
          : thing ? `${thing.name}${thing.missing ? ': gone from where it was kept' : ''}. PLACE puts it where you aim (${i + 1}). Hold for EMPTY SLOT or MOVE`
            : `Empty slot (${i + 1})`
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
  if (blockInView) cls.push('is-view-off')
  if (blockFar) cls.push('is-build-far')
  if (menuOpen) cls.push('is-menu')
  if (moving !== null) cls.push(moving === i ? 'is-moving' : 'is-move-target')
  if (over) cls.push('is-over')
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
        tapSlot(i, where)
      }}
      aria-label={label}
      aria-pressed={i === inv.slot}
      aria-haspopup={menuable ? 'menu' : undefined}
      title={title}
      {...slotDropProps(i, setOver)}
    >
      <span className="terrain-slot__num">{i + 1}</span>
      <SlotFace inv={inv} i={i} />
      <SlotCount id={id} n={id ? left ?? n : null} />
      {blockInView && <span className="terrain-slot__slash" aria-hidden />}
      {blockFar && <span className="terrain-slot__dot" aria-hidden />}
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
export function HotbarSlots({ view = false, build = false, after }: { view?: boolean; build?: boolean; after?: JSX.Element }): JSX.Element {
  const n = useTerrain((s) => s.inventory.hotbar.length)
  const where: HotbarWhere = build ? 'build' : view ? 'view' : 'main'
  // A target marker on the screen's edge stands clear of the hotbar at the bottom (hooks/useCover useGuard); BUILD's is in its top bar, which covers the scene already.
  const guardRef = useGuard(!build)
  // A long press's menu, or a MOVE waiting, goes with its bar (TERRAIN left, VIEW shut): never a stale prompt on the next.
  useEffect(() => () => useSlotMenu.setState({ open: null, moving: null }), [])
  return (
    <div ref={guardRef} className={`terrain-hotbar${where === 'main' ? '' : ` terrain-hotbar--${where}`}`} role="toolbar" aria-label="What you carry" data-chat-avoid={build ? undefined : true}>
      <SlotMenu />
      {Array.from({ length: n }, (_, i) => <Slot key={i} i={i} where={where} />)}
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
 * cursor; a block slot greyed in place (BLOCKS PLACE IN FIRST PERSON).
 */
export function ViewHotbar(): JSX.Element | null {
  const fromMain = useViewToggle((v) => v.fromMain)
  const viewing = useCyberspace((s) => s.viewing())
  const building = useBuilder((b) => b.active)
  const scanning = useScan((s) => s.active)
  const shown = fromMain && viewing && !building && !scanning
  useEffect(() => {
    if (!shown || typeof window === 'undefined') return
    const down = (ev: KeyboardEvent): void => {
      if (ev.metaKey || ev.ctrlKey || ev.altKey) return
      const t = ev.target as HTMLElement | null
      if (t?.closest?.('input, textarea, select, [contenteditable="true"]') || document.querySelector('[aria-modal="true"]')) return
      const i = slotKey(ev.code)
      if (i !== null) { ev.preventDefault(); ev.stopImmediatePropagation(); if (!ev.repeat) tapSlot(i, 'view'); return }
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
    <div className="terrain-viewbar">
      <ViewLine />
      <HotbarSlots view after={<PlaceHere />} />
    </div>
  )
}
