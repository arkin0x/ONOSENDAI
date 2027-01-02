/**
 * Hotbar.tsx - the nine slots, in MAIN and in a VIEW opened from MAIN (the
 * hotbar takes anything: lib/terrain/hotbarSlots.ts).
 *
 * Each slot holds a block, a tool (the Compiler, the Quarry Charges) or a
 * typed thing: a shard you made, an item of your own make, a seed's DNA, a
 * blueprint card. Any slot takes anything (owner, 2026-12-05: "we should be
 * able to put anything in hotbar slot 1 and 2"): the tools join slots 1 and 2
 * when first made, and from then on move, leave and come back as anything
 * else. 1 to 9, the wheel or a tap choose a slot. A long press (or a right
 * click) on a slot holding something opens its two actions over the bar:
 * EMPTY SLOT (the thing stays where it is kept, a tool yours: nothing is
 * lost) and MOVE (then tap the slot it goes to; the two swap). A
 * tile dragged here from a list goes into the slot it is dropped on
 * (terrain/SlotStrip.tsx), and so does a BAG tile held and dragged here
 * (terrain/bagDrag.ts): the slot under it lights when it would take it.
 *
 * In VIEW the bar stays with the same slots, in the same places (`view`):
 * blocks place and tools (the Compiler, the Quarry Charges) work in first
 * person only, so their slots are greyed with a thin amber slash, nothing
 * moving, and choosing one says nothing (owner, 2026-12-05: no line explaining a
 * dead end a button can fix); VIEW goes back to MAIN, where they work. PLACE HERE
 * shows only with something VIEW places in hand (owner, 2026-12-07). Everything
 * else places from VIEW too, at the cursor.
 */

import { useEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from 'react'
import { create } from 'zustand'
import { ArrowLeftRight, Eraser, LogOut } from 'lucide-react'
import { useTerrain } from '../store/useTerrain'
import { QUARRY_NAME, QUARRY_PLUS_NAME } from '../lib/blueprint/gameCard'
import { HAMMER_ID, QUARRY_PLUS_ID, aurorasHeld, markersHeld, isMarker, chargesOf, isAurora, isCompiler, isHammer, isPod, isQuarry, isShip, missilesHeld, shipsHeld, voidsirensHeld } from '../lib/terrain/terrainDb'
import { shipByItem } from '../lib/ships/shipDef'
import { toggleShip, useShip } from '../store/useShip'
import { playVoidsiren } from '../store/useVoidsiren'
import { following } from '../store/followView'
import { aurorasFree, useAuroras } from '../store/useAuroras'
import { markersFree, useMarkers } from '../store/useMarkers'
import { flareBlockOfSlot, isFlareSlot } from '../lib/flare/flareItem'
import { VOIDSIREN_NAME, isVoidsiren } from '../lib/voidsiren/item'
import { flaresHeld } from '../lib/flare/flareGrant'
import { flareWorking, useFlares } from '../store/useFlares'
import { FlareWork } from '../hud/flare/FlareWork'
import { useCyberspace } from '../store/useCyberspace'
import { hammerGlows, noteSlotChosen, useHammerGlow } from '../store/hammerGlow'
import { heldAt, isTool, slotEmpty } from '../lib/terrain/hotbarSlots'
import { blockName } from '../lib/terrain/blocks'
import { resolveHeld, placeHeldFromView, placingOverBar, slotOffWhilePlacing, useHotbarReturn, usePlacingOverBar } from '../store/hotbarPlace'
import { useShards } from '../store/useShards'
import { useWorkshop } from '../store/useWorkshop'
import { slotKey } from './terrainInput'
import { Key } from './TerrainKey'
import { slotKind } from './ItemFace'
import { SlotFace, slotDropProps, slotWords, useSlotPick } from './SlotStrip'
import { useGuard } from '../hooks/useCover'
import { noCallout } from '../hooks/useRepeatable'
import { escapeTop, modalUp, useEscape } from '../hooks/useEscape'
import { InventorySheet, LONG_PRESS_MS, SlotCount, overBag } from './TerrainView'
import { buildKey, closeBagByHand as closeBag } from './openBag'
import { HudLine } from './HudLine'
import { useViewBag, useViewSays } from './TerrainDock'
import { aimBagAtEmpty, aimOpenBagAtEmpty } from './bagOpen'
import { closeCrewLayer } from './CrewPanel'
import { SlotName, hideSlotName, showSlotName } from './SlotName'
import { bagDropTakes, escapeBagDrag, useBagDrag } from './bagDrag'
import { useNudge } from '../store/nudge'
import { useFreshPress } from '../hooks/usePressGuard'

/** A slot's long-press menu: which slot it is open on, and a MOVE waiting for the slot it goes to. */
export const useSlotMenu = create<{ open: number | null; moving: number | null }>(() => ({ open: null, moving: null }))

/** How far a press may wander, CSS pixels, and still be a long press. */
const PRESS_SLOP = 8

/** Say something in VIEW: the same line MAIN says things in (terrain/HudLine.tsx), for a moment. */
export function sayInView(words: string): void {
  useTerrain.getState().say(words)
}

/**
 * A tap on slot `i`: a MOVE waiting goes there; otherwise the slot is chosen, in MAIN and in VIEW alike. Nothing is
 * armed from VIEW: a tool or a block only works once PLACE HERE has taken it back to MAIN. While the placing cards are
 * up, a slot holding anything but a shard does nothing, crossed out in its place (owner, 2026-12-11: "id prefer it
 * ignore or cross out non-shards"). The number keys come here too. A slot chosen shows its thing's name over the bar for
 * a moment (terrain/SlotName.tsx).
 */
export function tapSlot(i: number, view = false, repeat = false): void {
  if (placingOverBar() && slotOffWhilePlacing(useTerrain.getState().inventory, i)) return
  const m = useSlotMenu.getState()
  if (m.moving !== null) {
    useSlotMenu.setState({ open: null, moving: null })
    hideSlotName()
    if (m.moving !== i) useTerrain.getState().moveSlot(m.moving, i)
    return
  }
  if (m.open !== null) useSlotMenu.setState({ open: null })
  const behind = following()
  useTerrain.getState().selectSlot(i)
  showSlotName(i)
  // A ship's slot (store/useShip.ts; owner, 2026-12-21: "getting in and out of a ship will be a simple tapping the hotbar
  // slot"): the tap that chooses it sits you in it, and a tap on it while you sit gets you out. From behind you in VIEW too
  // (store/followView.ts), which is still at the controls, never from a free VIEW or with
  // the bag open (the tap picks a slot there), and never a held key's repeats.
  const t = useTerrain.getState()
  if ((!view || following()) && !repeat && !t.sheet && isShip(t.inventory.hotbar[i]) && t.inventory.slot === i) toggleShip()
  // The Voidsiren's slot: it is in hand and opens to be played at once (owner, 2026-12-23: "I would like it to go straight
  // into play mode. And then when you exit, it can remain in your hand"). Never from a VIEW, but out of a ship seen from
  // behind. The wheel, a reload or a new slot only put it in hand.
  if ((!view || (behind && !following())) && !repeat && !t.sheet && t.inventory.slot === i && isVoidsiren(t.inventory.hotbar[i])) playVoidsiren()
}

/**
 * A tap (or a click) on slot `i`, not a number key: as tapSlot, and an empty slot also opens the bag for it, to pick
 * what goes in (owner, 2026-12-05: "tapping an empty hotbar slot should open the bag to pick something to put into
 * it"; terrain/bagOpen.ts). A slot that holds something is only chosen, as ever; a MOVE waiting goes there.
 *
 * With the bag open the hotbar under it is the bag's row of slots (unified BAG plan, PR 5, in place of the strips of
 * nine slots the lists drew): the slot tapped is the one EQUIP n fills next (terrain/SlotStrip.tsx useSlotPick), and
 * an empty one makes the bag for that slot, a tap on a tile equipping straight into it.
 */
export function pressSlot(i: number, view = false): void {
  const st = useTerrain.getState()
  // While placing: a crossed-out slot does nothing (tapSlot); an empty one opens the bag on SHARDS, the placement
  // going on under it (store/hotbarPlace.ts keeps it lined up with nothing typed in hand).
  const placing = placingOverBar()
  if (placing && slotOffWhilePlacing(st.inventory, i)) return
  const moving = useSlotMenu.getState().moving !== null
  const opens = !moving && slotEmpty(st.inventory, i)
  tapSlot(i, view)
  if (st.sheet) {
    if (!moving) useSlotPick.setState({ slot: i })
    if (opens) aimOpenBagAtEmpty()
    return
  }
  if (!opens) return
  aimBagAtEmpty(placing)
  useTerrain.getState().setSheet(true)
}

/** One slot's button, with its long press. */
function Slot({ i, view }: { i: number; view: boolean }): JSX.Element {
  const inv = useTerrain((s) => s.inventory)
  // The Hammer's slot glows from its find until it is first picked (store/hammerGlow.ts).
  const owner = useCyberspace((s) => s.identity.pubkey || 'local')
  useHammerGlow((s) => s.version)
  const glows = hammerGlows(owner, inv)
  const menuOpen = useSlotMenu((s) => s.open === i)
  const moving = useSlotMenu((s) => s.moving)
  const [over, setOver] = useState(false)
  // A BAG tile up over this slot (terrain/bagDrag.ts): lit when the slot would take it.
  const bagLoad = useBagDrag((d) => (d.phase === 'dragging' && d.over === i ? d.load : null))
  const press = useRef<{ x: number; y: number; timer: ReturnType<typeof setTimeout>; long: boolean } | null>(null)
  useEffect(() => () => { if (press.current) clearTimeout(press.current.timer) }, [])
  const id = inv.hotbar[i]
  const e = heldAt(inv, i)
  const tool = isTool(id)
  const n = id && !tool ? inv.counts[id] ?? 0 : null
  // A beacon flare's slot: how many of that colour are free, one fewer while one burns (it is back when it goes out).
  const flareBlock = isFlareSlot(id) ? flareBlockOfSlot(id) : null
  const burningNow = useFlares((s) => (flareBlock !== null && s.own?.owner === useCyberspace.getState().identity.pubkey ? s.own.block : null))
  // Its work still running (the fuse): a thin arc turns round the slot until it goes off (hud/flare/FlareWork.tsx).
  const working = useFlares((s) => flareBlock !== null && flareWorking(s.own, useCyberspace.getState().identity.pubkey, flareBlock))
  // An Aurora's slot: how many are in the bag, those standing in a room not counted (store/useAuroras.ts).
  useAuroras((s) => (isAurora(id) ? s.version : 0))
  const aurora = isAurora(id)
  // A Region Marker's the same (store/useMarkers.ts).
  useMarkers((s) => (isMarker(id) ? s.version : 0))
  const marker = isMarker(id)
  const left = isQuarry(id) ? chargesOf(inv, id) : isPod(id) ? missilesHeld(inv) : aurora ? aurorasFree(aurorasHeld(inv), useCyberspace.getState().identity.pubkey) : marker ? markersFree(markersHeld(inv), useCyberspace.getState().identity.pubkey) : flareBlock !== null ? Math.max(0, flaresHeld(inv, flareBlock) - (burningNow === flareBlock ? 1 : 0)) : null
  const thing = e ? resolveHeld(e) : null
  const plus = id === QUARRY_PLUS_ID
  const charges = plus ? QUARRY_PLUS_NAME : QUARRY_NAME
  // A ship's slot says how many of it are yours, from two on; so does the Voidsiren's (owner, 2026-12-25).
  const ship = shipByItem(id)
  const fleet = ship ? shipsHeld(inv, ship.id) : isVoidsiren(id) ? voidsirensHeld(inv) : 0
  // Blocks place and tools work in first person only: in VIEW their slots are greyed with the slash, in place. While the
  // placing cards are up, in GO as in VIEW, anything but a shard is (tapSlot).
  const placing = usePlacingOverBar()
  // A ship's slot is worked from behind you in VIEW, where every other tool rests (store/followView.ts).
  const offInView = view && !!id && !(isShip(id) && following())
  const crossed = placing ? slotOffWhilePlacing(inv, i) : offInView
  // Only a slot holding something has the menu: an empty one has nothing to empty or move. A tool's has it too.
  const menuable = !!id || !!e
  const flareName = flareBlock !== null ? `${blockName(flareBlock)} Beacon Flare` : ''
  const seated = useShip((s) => !!ship && s.seated?.id === ship.id)
  // A ship's slot says what its tap does: get out while you sit in it, get in otherwise (where the tap works at all).
  const label = ship ? (seated ? `Get out of ${ship.name}, slot ${i + 1}` : `${offInView ? '' : 'Get in '}${ship.name}${fleet > 1 ? `, ${fleet} of them` : ''}, slot ${i + 1}`)
    : isCompiler(id) ? `The Compiler, slot ${i + 1}`
    : isHammer(id) ? `The Hammer, slot ${i + 1}`
    : isQuarry(id) ? `${charges}, ${left} left, slot ${i + 1}`
    : isPod(id) ? `The Swarm Pod, ${left} missiles, slot ${i + 1}`
    : aurora ? `The Aurora, ${left} free, slot ${i + 1}`
    : marker ? `The Region Marker, ${left} free, slot ${i + 1}`
    : isVoidsiren(id) ? `${VOIDSIREN_NAME}${fleet > 1 ? `, ${fleet} of them` : ''}, slot ${i + 1}`
    : flareBlock !== null ? `${flareName}, ${left === 0 ? 'lit' : `${left} free`}, slot ${i + 1}`
      : id ? `${blockName(id)}, ${n} carried, slot ${i + 1}`
        : thing ? `${thing.name}, slot ${i + 1}` : `Empty slot ${i + 1}: open the bag to equip something`
  const title = ship && !offInView ? `${ship.name}: ${seated ? 'tap to get out' : 'tap to get in'} (${i + 1}). Hold for EMPTY SLOT or MOVE`
    : offInView && tool ? `${ship ? ship.name : isCompiler(id) ? 'The Compiler' : isHammer(id) ? 'The Hammer' : isPod(id) ? 'The Swarm Pod' : aurora ? 'The Aurora' : marker ? 'The Region Marker' : isVoidsiren(id) ? VOIDSIREN_NAME : flareBlock !== null ? flareName : charges}: works in MAIN, VIEW takes you back there (${i + 1})`
    : flareBlock !== null ? `${flareName} (${i + 1}). Hold for EMPTY SLOT or MOVE`
    : isCompiler(id) ? `The Compiler: hold SMASH (${i + 1}). Hold for EMPTY SLOT or MOVE`
    : isHammer(id) ? `The Hammer: hold SMASH (${i + 1}). Hold for EMPTY SLOT or MOVE`
    : isPod(id) ? `The Swarm Pod: ${left} missiles (${i + 1}). Hold for EMPTY SLOT or MOVE`
    : aurora ? `The Aurora: ${left} free (${i + 1}). Hold for EMPTY SLOT or MOVE`
    : marker ? `The Region Marker: ${left} free (${i + 1}). Hold for EMPTY SLOT or MOVE`
    : isVoidsiren(id) ? `${VOIDSIREN_NAME}: play it with E (${i + 1}). Hold for EMPTY SLOT or MOVE`
    : isQuarry(id) ? (left ? `${charges}: ${left}. PLACE one to loosen a ${plus ? '15x15x15' : '7x7x7'} area (${i + 1}). Hold for EMPTY SLOT or MOVE` : `No ${charges} left: compile more (${i + 1}). Hold for EMPTY SLOT or MOVE`)
      : offInView ? `${blockName(id)}: places in MAIN, VIEW takes you back there (${i + 1})`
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
  const cls = ['terrain-slot', ...slotKind(id)]
  if (e) cls.push('terrain-slot--held')
  if (i === inv.slot) cls.push('is-on')
  if (seated) cls.push('is-seated')
  if ((id && !tool && n === 0) || ((isQuarry(id) || isPod(id) || aurora || marker || flareBlock !== null) && left === 0) || thing?.missing) cls.push('is-out')
  if (crossed) cls.push('is-view-off')
  if (menuOpen) cls.push('is-menu')
  if (moving !== null) cls.push(moving === i ? 'is-moving' : 'is-move-target')
  if (over || (bagLoad && bagDropTakes(bagLoad, inv, i))) cls.push('is-over')
  if (glows && isHammer(id)) cls.push('is-new')
  return (
    <button
      className={cls.join(' ')}
      {...noCallout}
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
      {working && <FlareWork />}
      <SlotCount id={id} n={fleet > 1 ? fleet : id ? left ?? n : null} />
      {/* Seated: the way out, marked in the slot's free corner (the number and the count keep theirs). */}
      {seated && <LogOut className="terrain-slot__out" size={11} strokeWidth={2.5} aria-hidden />}
      {crossed && <span className="terrain-slot__slash" aria-hidden />}
    </button>
  )
}

/** EMPTY SLOT and MOVE over the bar, for the slot long-pressed; a MOVE then waits for the slot it goes to. */
function SlotMenu(): JSX.Element | null {
  const open = useSlotMenu((s) => s.open)
  const moving = useSlotMenu((s) => s.moving)
  const inv = useTerrain((s) => s.inventory)
  const shown = open !== null || moving !== null
  // The menu stands where a slot's name does.
  useEffect(() => { if (shown) hideSlotName() }, [shown])
  useEscape('chip', shown, () => useSlotMenu.setState({ open: null, moving: null }))
  // A long press opens it with the finger still down: that finger's lift never empties or moves the slot (hooks/usePressGuard.ts
  // useFreshPress; owner, 2026-12-19).
  useFreshPress('.slotmenu', shown)
  // The bag opening puts the menu (or a MOVE waiting) away: it is hidden under the bag, and in VIEW it would hold the
  // bar's layer at the menu's height, under the bag (styles.css .terrain-viewbar:has(.slotmenu)).
  const bag = useTerrain((s) => s.sheet)
  useEffect(() => { if (bag && shown) useSlotMenu.setState({ open: null, moving: null }) }, [bag, shown])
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

/**
 * The tutorial's ring round the slot of the ship you sit in (hud/TutorialCoach.tsx inSeat): the slot's cut corners would
 * cut it away, so it is drawn by a box of its own over the slot, unseen until the slot is pointed at (styles.css). Last in
 * the bar: the tutorial counts the slots by their place in it.
 */
function SeatRing(): JSX.Element | null {
  const seat = useShip((s) => s.seated?.id ?? null)
  const i = useTerrain((s) => s.inventory.slot)
  const here = useTerrain((s) => shipByItem(s.inventory.hotbar[s.inventory.slot])?.id ?? null)
  if (seat === null || here !== seat) return null
  return <span className="terrain-seatring" style={{ ['--seat' as string]: i }} aria-hidden />
}

/** The bar: nine slots, the slot menu over it, and whatever sits beside it (`after`: GRAVITY in MAIN). */
export function HotbarSlots({ view = false, after }: { view?: boolean; after?: JSX.Element }): JSX.Element {
  const n = useTerrain((s) => s.inventory.hotbar.length)
  // The Hammer's slot picked for the first time, however it was picked (a tap, its number key): its glow ends for good.
  const owner = useCyberspace((s) => s.identity.pubkey || 'local')
  const hammerChosen = useTerrain((s) => s.inventory.hotbar[s.inventory.slot] === HAMMER_ID)
  useEffect(() => { if (hammerChosen) noteSlotChosen(owner, useTerrain.getState().inventory) }, [hammerChosen, owner])
  // A target marker on the screen's edge stands clear of the hotbar (hooks/useCover useGuard).
  const guardRef = useGuard()
  // A long press's menu, or a MOVE waiting, goes with its bar (TERRAIN left, VIEW shut): never a stale prompt on the next.
  useEffect(() => () => useSlotMenu.setState({ open: null, moving: null }), [])
  return (
    <div ref={guardRef} className={`terrain-hotbar${view ? ' terrain-hotbar--view' : ''}`} role="toolbar" aria-label="What you carry" data-chat-avoid>
      <SlotMenu />
      <SlotName />
      {Array.from({ length: n }, (_, i) => <Slot key={i} i={i} view={view} />)}
      {after}
      <SeatRing />
    </div>
  )
}

/**
 * PLACE HERE beside the bar in VIEW: a typed slot at the view's cursor, at any distance (E). Shown only while the slot
 * chosen holds something it places (owner, 2026-12-07: "PLACE HERE only when placeable"): with nothing, a block or a
 * tool in hand it is hidden in its place, so nothing beside it moves (terrain/HudLine.tsx keeps its spot clear).
 * Hidden the same way while NUDGE is open (owner, 2026-12-15: "the place button should not show when nudge is open"):
 * the arrows move the cursor then, and E only zooms.
 */
function PlaceHere(): JSX.Element {
  const held = useTerrain((s) => heldAt(s.inventory, s.inventory.slot) !== null)
  const nudging = useNudge((s) => s.open)
  const typed = held && !nudging
  return (
    <button
      type="button"
      className={`terrain-placehere chamfered${typed ? '' : ' is-hidden'}`}
      aria-hidden={typed ? undefined : true}
      tabIndex={typed ? undefined : -1}
      aria-keyshortcuts="E"
      title="Place it at the cursor: the cards open there (E)"
      onClick={(e) => { e?.currentTarget?.blur?.(); placeHeldFromView(sayInView) }}
    >PLACE HERE<Key desktop>E</Key></button>
  )
}

/** The hotbar's and the bag's keys outside MAIN: in VIEW (ViewHotbar) and mid-ride (hud/RideDock.tsx). True when it took the key. */
export function barKey(ev: KeyboardEvent): boolean {
  const take = (): true => { ev.preventDefault(); ev.stopImmediatePropagation(); return true }
  // I opens the bag and shuts it, as in MAIN (the BAG button prints it); Esc shuts it.
  const sheet = useTerrain.getState().sheet
  if (ev.code === 'KeyI' && (sheet || (!modalUp() && !document.querySelector('[aria-modal="true"]')))) {
    take()
    if (!ev.repeat) { if (sheet) closeBag(); else useTerrain.getState().setSheet(true) }
    return true
  }
  // Esc, as in MAIN: a bag tile up is put down first, and only that (terrain/bagDrag.ts); then what is on top (a row's
  // ACTIONS, the Crew picker, what is picked); then the bag.
  if (ev.code === 'Escape' && escapeBagDrag()) return take()
  if (ev.code === 'Escape' && sheet) { take(); if (!closeCrewLayer() && !escapeTop()) closeBag(); return true }
  // B with the bag open: MAKE shown, or the bag closed from MAKE, as in MAIN (terrain/openBag.ts buildKey); not
  // under a window opened over the bag. Shut, B is hooks/useKeyboard.ts's, which opens the bag on MAKE.
  if (ev.code === 'KeyB' && sheet) { take(); if (!ev.repeat && !overBag()) buildKey(); return true }
  const i = slotKey(ev.code)
  if (i === null || document.querySelector('[aria-modal="true"]')) return false
  take()
  if (!ev.repeat) tapSlot(i, true)
  return true
}

/**
 * The hotbar in a VIEW opened from MAIN (store/viewToggle.ts): the same nine
 * slots in the same places, 1 to 9 choosing, E placing a typed slot at the
 * cursor; a block or tool slot greyed in place (VIEW goes back to MAIN, where it works).
 */
export function ViewHotbar(): JSX.Element | null {
  const shown = useViewBag()
  const says = useViewSays()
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
      if (barKey(ev)) return
      if (document.querySelector('[aria-modal="true"]')) return
      // E places a typed slot at the cursor; with a block or nothing in hand it is left to VIEW's zoom, as before.
      // With cards up, E is VIEW's zoom again (owner, 2026-12-20). With NUDGE open E only zooms, never
      // places (owner, 2026-12-15: "if the nudge panel is open, E should only reduce zoom, not activate PLACE").
      // In a hovercraft's seat E is its right airbrake (hooks/useKeyboard.ts), never PLACE (owner, 2027-01-02: Q and E by
      // hand, AUTO AIRBRAKE off on a desk; E was eaten here, the racer's own slot being the one in hand).
      if (ev.code === 'KeyE' && !useShip.getState().seated?.ground?.hover && !useNudge.getState().open && !useHotbarReturn.getState().on && useShards.getState().pending === null && heldAt(useTerrain.getState().inventory, useTerrain.getState().inventory.slot)) {
        ev.preventDefault(); ev.stopImmediatePropagation()
        if (!ev.repeat) placeHeldFromView(sayInView)
      }
    }
    window.addEventListener('keydown', down, true)
    return () => window.removeEventListener('keydown', down, true)
  }, [shown])
  // In SCAN the hotbar steps down for SCAN's controls; the line stays, clear of them.
  if (!shown) return says ? <HudLine /> : null
  return (
    <>
      {/* The one line MAIN and VIEW say things in (terrain/HudLine.tsx), outside the bar: the bar's centring transform
          would carry a fixed line with it. */}
      <HudLine />
      <div className="terrain-viewbar">
        {/* The line's old slot, kept so the bar stays where it was. */}
        <div className="terrain-viewline" aria-hidden />
        <HotbarSlots view after={<PlaceHere />} />
      </div>
      {/* The bag in VIEW: MAIN's own (TerrainView.tsx InventorySheet), in a room of its own over VIEW's HUD. */}
      {bag && <div className="terrain-bagroom"><InventorySheet /></div>}
    </>
  )
}
