/**
 * hotbarPlace.ts - PLACE from a typed hotbar slot (the hotbar takes anything:
 * unified inventory step 3, PROPOSAL-v2.md 1.1, 1.2 and 2).
 *
 * A slot can point at a shard you made, an item of your own make (a key, a
 * letter, a sound), one of SEED's DNAs or a blueprint card (lib/terrain/
 * hotbarSlots.ts). PLACE (E, a right click, the PLACE button) with one in hand
 * opens its cards through the entries that already exist (useShards
 * startDeployShard, placeFromItems, lib/blueprint/place.ts
 * startPlaceBlueprint; a seed opens SEED's composer on its DNA, which plants
 * through startDeploySeed).
 *
 * In MAIN (TERRAIN, first person) the cards come up over MAIN at the spot the
 * crosshair points at, and MAIN stays: nothing leaves TERRAIN, so no pending
 * block change is sent, no ride stops and the zoom stays (store/mainPlace.ts;
 * owner, 2026-12-05: "view mode is for VIEWING"). CANCEL or Esc closes them,
 * MAIN as it was; nothing is sent unless the placement is confirmed.
 *
 * From a VIEW opened from MAIN they open at the view's cursor at any distance
 * (PLACE HERE, or E). VIEW goes on into a placing session where it looks
 * (store/placeSession.ts; padMode viewToBuild); after a placement the same
 * thing is lined up again with ×N (useShards `placedLast`): that is AGAIN,
 * the cards stay docked. DONE, CANCEL or Esc end it, and you are back in
 * VIEW where the cursor stands, its hotbar up, to place the next piece
 * (owner, 2026-12-09; backFromPlacing); VIEW's button goes back to MAIN,
 * TERRAIN's own way back kept.
 *
 * In that VIEW (store/viewToggle.ts) the hotbar stays; a block slot is
 * greyed with an amber slash; VIEW goes back to MAIN, where blocks place
 * (placeHeldFromView still takes a block or a tool back there when called).
 */

import { create } from 'zustand'
import { useTerrain } from './useTerrain'
import { TOUR_BUILDS_NOTHING, onTourStandDown, tourBuildsNothing } from './tourBuilds'
import { useCyberspace, VIEW_FOCUS_LABEL } from './useCyberspace'
import { useBuilder } from './useBuilder'
import { copyLinedUp, pendingEdited, useShards, type DeployPending } from './useShards'
import { useWorkshop } from './useWorkshop'
import { useInventory } from './useInventory'
import { useBlueprints } from './useBlueprints'
import { currentPadMode, enterTerrainMode, switchMode, type PadMode } from './padMode'
import { pressView, useViewToggle } from './viewToggle'
import { rideScreenOn } from './rideScreen'
import { customModesApply } from './modeOrder'
import { buildAt, buildPlane, placedCursor } from '../lib/buildCursor'
import { useStash } from '../hud/stash'
import { startPlaceBlueprint } from '../lib/blueprint/place'
import { readRecord } from '../lib/blueprint/format'
import { SEED_DNAS } from '../lib/seeds/seedDnas'
import { heldDnaById, isDnaId } from '../lib/seeds/heldDna'
import { heldAt, heldInHand, slotEmpty, type HeldEntry } from '../lib/terrain/hotbarSlots'
import { placeCrossing, usePlaceCrossing } from './placeCrossing'
import type { Inventory } from '../lib/terrain/terrainDb'
import type { Position } from '../lib/space'
import type { Plane } from 'cyberspace-core'
import { acrossSwap, beginMainPlacing, endMainPlacing, mainPlacing, pressPlaced } from './mainPlace'


/** What a typed slot points at, resolved: its name, and whether it is still there to place. */
export interface HeldThing {
  name: string
  /** Gone from where it was kept (deleted, archived away, another identity's): the slot stays, PLACE says so. */
  missing: boolean
}

/** The DNA a seed slot names, by its listed name. */
export function seedIndex(name: string): number {
  return SEED_DNAS.findIndex((d) => d.name === name)
}

/** The shard a slot points at, by id, from the workshop's state; null when it is gone. */
export function heldShard<T extends { id: string }>(w: { shards: readonly T[] }, id: string): T | null {
  return w.shards.find((x) => x.id === id) ?? null
}

/** A typed entry, looked up where its thing is kept. */
export function resolveHeld(e: HeldEntry): HeldThing {
  switch (e.kind) {
    case 'shard': {
      const s = heldShard(useWorkshop.getState(), e.id)
      return { name: s?.name?.trim() || e.name || 'Shard', missing: !s }
    }
    case 'item': {
      const it = useInventory.getState().items[e.id]
      return { name: it?.name?.trim() || e.name || 'Item', missing: !it }
    }
    case 'seed': {
      // A listed DNA by its name, or a DNA held in ITEMS by its event id (lib/seeds/heldDna.ts).
      const i = seedIndex(e.id)
      if (i >= 0) return { name: SEED_DNAS[i].name, missing: false }
      const held = heldDnaById(useInventory.getState().items, e.id)
      return { name: held?.name || e.name || (isDnaId(e.id) ? 'DNA' : e.id), missing: !held }
    }
    case 'blueprint': {
      const c = useBlueprints.getState().cards.find((x) => x.rowKey === e.id)
      return { name: (c ? readRecord(c.record)?.title : undefined) || e.name || 'Blueprint', missing: !c }
    }
  }
}

/** Why it is gone, said once PLACE is pressed. */
export function missingWords(e: HeldEntry): string {
  switch (e.kind) {
    case 'shard': return 'That shard is no longer in your workshop.'
    case 'item': return 'That is no longer in your ITEMS.'
    case 'seed': return isDnaId(e.id) ? 'That DNA is no longer in your ITEMS.' : 'That DNA is not listed here.'
    case 'blueprint': return 'That blueprint is no longer held.'
  }
}

/**
 * The placement the hotbar's PLACE lined up, and the slot's entry it came from: only that one crosses between GO and
 * VIEW (store/placeToggle.ts), never a message, key or chest lined up from MAKE, the workshop or ITEMS (review of the
 * layout PR: the toggle cancelled those and put the hand's piece up). AGAIN's copy of it carries the mark on.
 */
let heldLined: { key: string; pending: DeployPending } | null = null

/** A slot entry as one string, to tell whether the hand still holds what was lined up. */
export function heldKey(e: HeldEntry): string {
  return `${e.kind}:${e.id}`
}

/**
 * What the bag lined up for a thing the hotbar can hold, other than through startHeld (BLUEPRINTS' PUT IN A CHEST:
 * hud/blueprint/BlueprintsModal.tsx), marked as the hand's as a shard placed from the bag is: a slot chosen over it
 * swaps it as it did before (review of #1348). Nothing when nothing is lined up.
 */
export function markLinedUpFromBag(e: HeldEntry): void {
  const p = useShards.getState().pending
  if (p !== null) heldLined = { key: heldKey(e), pending: p }
}

/** Whether what is lined up now is the hotbar's own placement of `e` (the piece in hand), or AGAIN's copy of it. */
export function linedUpFromHand(e: HeldEntry): boolean {
  const p = useShards.getState().pending
  return p !== null && heldLined !== null && heldLined.pending === p && heldLined.key === heldKey(e)
}

/**
 * Whether what is lined up now is the hotbar's own placement (or AGAIN's copy of it), whatever is in hand: an empty
 * slot chosen under the cards, to fill from the bag, leaves it lined up (owner, 2026-12-11).
 */
export function linedUpHeld(): boolean {
  const p = useShards.getState().pending
  return p !== null && heldLined !== null && heldLined.pending === p
}

useShards.subscribe((s, prev) => {
  if (heldLined === null || s.pending === prev.pending) return
  // AGAIN (the placement went out and the same thing is lined up again, useShards copyLinedUp), or the cards editing it
  // in place (useShards pendingEdited): still the hand's. Anything else that takes its place (FEED's PLACE A COPY or
  // the workshop's PLACE over AGAIN's copy) lets the mark go (review of the layout PR).
  const kept = s.pending !== null && prev.pending !== null && heldLined.pending === prev.pending && (copyLinedUp(s) || pendingEdited())
  if (kept && s.pending) heldLined = { key: heldLined.key, pending: s.pending }
  else if (s.pending !== heldLined.pending) heldLined = null
})

/**
 * Line the entry up on the deploy cards at the build cursor (BUILD mode is
 * already on, aimed). Null when it went, else why not.
 */
export function startHeld(e: HeldEntry): string | null {
  if (tourBuildsNothing()) return TOUR_BUILDS_NOTHING
  const thing = resolveHeld(e)
  if (thing.missing) return missingWords(e)
  let shards = useShards.getState()
  // The last placement lined up again is no work of yours to lose: it stands down, as CANCEL would.
  if (copyLinedUp(shards)) { shards.cancelDeploy(); shards = useShards.getState() }
  if (shards.pending || shards.deployStatus === 'working') return 'Finish or cancel what is lined up first.'
  const mark = (refused: string | null): string | null => {
    const p = useShards.getState().pending
    if (!refused && p !== null) heldLined = { key: heldKey(e), pending: p }
    return refused
  }
  switch (e.kind) {
    case 'shard': shards.startDeployShard(e.id); return mark(null)
    case 'item': return mark(shards.placeFromItems(e.id))
    case 'blueprint': {
      const card = useBlueprints.getState().cards.find((x) => x.rowKey === e.id)
      return card ? mark(startPlaceBlueprint(card, 'here')) : missingWords(e)
    }
    case 'seed': {
      // A seed's size and how far its bloom reaches are worked out in SEED's composer (its preview): it opens on this DNA.
      useStash.getState().openSeed(e.id)
      return null
    }
  }
}

/** Where to go back to once a placement from VIEW's hotbar ends: VIEW at the cursor, with TERRAIN's own way back as it was (backFromPlacing). */
interface HotbarReturn {
  /** True while a BUILD session that PLACE from the hotbar began is on. */
  on: boolean
  /** TERRAIN's way back (useTerrain `from`) when PLACE was pressed, restored on the way home. */
  terrainFrom: PadMode | null
}

export const useHotbarReturn = create<HotbarReturn>(() => ({ on: false, terrainFrom: null }))

// The tour starting or ending (store/tourBuilds.ts): no way home is kept for a placement it stood down.
onTourStandDown(() => {
  if (!useHotbarReturn.getState().on) return false
  useHotbarReturn.setState({ on: false, terrainFrom: null })
  return true
})

/** Whether a deploy is lined up, or a hide still running, that PLACE must not stand on (the bag's PLACE asks too). */
export function busy(): string | null {
  // The tour builds nothing (store/tourBuilds.ts): the hotbar's PLACE lines nothing up.
  if (tourBuildsNothing()) return TOUR_BUILDS_NOTHING
  const sh = useShards.getState()
  if (sh.deployStatus === 'working') return 'Still sending. Try again in a moment.'
  if (sh.pending && !copyLinedUp(sh)) return 'Finish or cancel what is lined up first.'
  return null
}

/**
 * Back to VIEW after a placement from VIEW's hotbar ended (DONE, CANCEL, Esc, SEED closed): the view where the build
 * cursor stands, the cursor where it was, VIEW's hotbar up and its VIEW button still the way back to MAIN, with
 * TERRAIN's way back as it was (owner, 2026-12-09: "when you exit hide overlay with DONE, your cursor should not move
 * and it should not automatically go back to first person. this will make it easier to continue building with other
 * pieces"). `where`: the cursor read while BUILD's view still stood, when BUILD ended first.
 */
export function backFromPlacing(where?: { at: Position; plane: Plane }): void {
  const r = useHotbarReturn.getState()
  if (!r.on) return
  // Something lined up again since (a copy stood down, then a new deploy): its cards are up, and DONE or CANCEL still comes home.
  if (useShards.getState().pending !== null) return
  useHotbarReturn.setState({ on: false, terrainFrom: null })
  const cs = useCyberspace.getState()
  const at = where?.at ?? { ...placedCursor(cs) }
  const plane = where?.plane ?? buildPlane(cs)
  if (useBuilder.getState().active) useBuilder.getState().exit()
  queueMicrotask(() => {
    const now = useCyberspace.getState()
    // Something else took over meanwhile (MAIN again: VIEW pressed with the copy docked, the tutorial's next step; a
    // spectate, a hyperspace transit, BUILD or SCAN again): left to it. Never a view over MAIN, whose cursor is the walker
    // (review of the placing PR).
    if (currentPadMode() === 'terrain' || useTerrain.getState().active || now.walking) return
    // Mid-ride past the tour VIEW is open over the ride (store/rideScreen.ts), so a placement from it comes back to it.
    if (now.spectate !== null || (now.transit !== null && !rideScreenOn()) || useBuilder.getState().active || currentPadMode() === 'scan') return
    if (!now.viewing()) now.viewAt(at, plane, VIEW_FOCUS_LABEL)
    if (useCyberspace.getState().viewing()) useViewToggle.setState({ fromMain: true, terrainFrom: r.terrainFrom })
  })
}

/**
 * PLACE (E, a right click, the PLACE button) in MAIN. With the cards up over
 * MAIN already, E and the button press their main button and a right click at
 * a point does nothing (store/mainPlace.ts). With a typed slot in hand, its
 * cards come up over MAIN at the crosshair (or SEED's composer on its DNA).
 * True when it was handled, so no block is placed in its stead; false for a
 * block slot, the Quarry Charges included, which place as ever.
 */
export function placeHeldFromMain(atPoint = false): boolean {
  if (mainPlacing()) { if (!atPoint) pressPlaced(); return true }
  const st = useTerrain.getState()
  const e = heldInHand(st.inventory)
  if (!e) return false
  if (resolveHeld(e).missing) { st.say(missingWords(e)); return true }
  const why = busy()
  if (why) { st.say(why); return true }
  // Aimed first: SEED's composer measures its seed for the spot it will land on.
  const close = beginMainPlacing()
  if (close) { st.say(close); return true }
  const refused = startHeld(e)
  if (refused) {
    if (useShards.getState().pending !== null) useShards.getState().cancelDeploy()
    endMainPlacing()
    st.say(refused)
  }
  return true
}

/**
 * PLACE HERE in a VIEW opened from MAIN: a typed slot at the view's cursor,
 * at any distance; a block or a tool in hand goes back to MAIN, where it
 * works. True when it was handled.
 */
export function placeHeldFromView(say: (words: string) => void): boolean {
  const st = useTerrain.getState()
  const inv = st.inventory
  const e = heldInHand(inv)
  if (!e) { if (inv.hotbar[inv.slot]) pressView(); return !!inv.hotbar[inv.slot] }
  if (resolveHeld(e).missing) { say(missingWords(e)); return true }
  const why = busy()
  if (why) { say(why); return true }
  const cs = useCyberspace.getState()
  if (!cs.viewing()) return false
  const terrainFrom = useViewToggle.getState().terrainFrom ?? st.from
  // VIEW to BUILD keeps where the view is looking (padMode viewToBuild): the cursor is where it lands.
  switchMode('build')
  if (!useBuilder.getState().active) return true
  useViewToggle.setState({ fromMain: false, terrainFrom: null })
  useHotbarReturn.setState({ on: true, terrainFrom })
  const refused = startHeld(e)
  if (refused) {
    useShards.getState().cancelDeploy()
    backFromPlacing()
    say(refused)
  }
  return true
}

// A placement from the hotbar ends (DONE, CANCEL, Esc: nothing lined up any more, nothing hiding): back to VIEW. A
// placement that hid lines the same thing up again (placedLast), so `pending` stays and the cards stay docked: AGAIN.
useShards.subscribe((s, prev) => {
  if (!useHotbarReturn.getState().on) return
  if (s.pending !== null || prev.pending === null || s.deployStatus === 'working') return
  // SEED's composer is up on its DNA: the deploy has not begun yet.
  if (useStash.getState().seed) return
  queueMicrotask(() => backFromPlacing())
})

/** Whether the BUILD session on now began in a VIEW (its view kept: useBuilder `enter`), for the way out below. */
let buildFromView = false

// BUILD ended some other way (EXIT, B, the mode ring, the view moving away): forget the way home unless nothing else
// took over, in which case MAIN is where it began.
//
// Any other BUILD session past the tour ends in MAIN, or in VIEW at the build cursor when it began in VIEW (review
// of #1093: EXIT BUILD in CREATE, the bar's EXIT, Escape and a finished deploy left you in the old HOP, where a tap on
// the pad committed a hop). Only when nothing else took over (the pad is in HOP); a hand-off (SCAN, MOVE) puts its own
// view up. The teaching list keeps BUILD's way back to HOP.
useBuilder.subscribe((b, prev) => {
  if (b.active && !prev.active) { buildFromView = useCyberspace.getState().focus?.view === true; return }
  if (b.active || !prev.active) return
  const fromView = buildFromView
  buildFromView = false
  // The GO/VIEW toggle over the cards ends VIEW's session itself, on its way into GO (store/placeToggle.ts).
  if (placeCrossing()) return
  if (useHotbarReturn.getState().on) {
    // Read now, while BUILD's view still stands: VIEW comes back where the cursor is.
    const cs = useCyberspace.getState()
    const where = { at: { ...placedCursor(cs) }, plane: buildPlane(cs) }
    queueMicrotask(() => {
      // A quiet session's end leaves VIEW standing (pad 'view'), an older BUILD's leaves HOP: either way nothing else
      // took over, so the way back runs here, whichever of this and the useShards subscriber above runs first.
      const mode = currentPadMode()
      if (mode === 'hop' || mode === 'view') backFromPlacing(where)
      // Lined up again at once (another slot chosen under VIEW's cards, above): that session's way home stays.
      else if (!useBuilder.getState().active) useHotbarReturn.setState({ on: false, terrainFrom: null })
    })
    return
  }
  if (!customModesApply()) return
  // Read now, while BUILD's view still stands (the mode goes off before its view settles).
  const cs = useCyberspace.getState()
  const at = { ...placedCursor(cs) }
  const plane = buildPlane(cs)
  queueMicrotask(() => {
    const now = useCyberspace.getState()
    // Mid-ride MAIN waits for the landing: VIEW over the ride comes back instead (store/rideScreen.ts).
    const riding = rideScreenOn()
    if (currentPadMode() !== 'hop' || now.spectate !== null || (now.transit !== null && !riding)) return
    if (fromView || riding) { now.viewAt(at, plane, VIEW_FOCUS_LABEL); if (riding && useCyberspace.getState().viewing()) useViewToggle.setState({ fromMain: true, terrainFrom: null }) }
    else enterTerrainMode()
  })
})

// SEED's composer, opened by MAIN's PLACE, closed without planting (its ✕): nothing was lined up, MAIN as it was.
useStash.subscribe((s, prev) => {
  if (s.seed || !prev.seed || !mainPlacing()) return
  queueMicrotask(() => { if (useShards.getState().pending === null) endMainPlacing() })
})

// SEED's composer closed without planting (its ✕): nothing was lined up, so back to VIEW.
useStash.subscribe((s, prev) => {
  if (!useHotbarReturn.getState().on || s.seed || !prev.seed) return
  queueMicrotask(() => { if (useShards.getState().pending === null) backFromPlacing() })
})

/** The slice of the cyberspace store the MOVE card reads: the build cursor (MAIN's aim while placing there) and you. */
type Reach = { cursor: Position; position: Position; placeAim?: Position | null }

/** How far the build cursor (lib/buildCursor.ts buildAt: MAIN's aim over MAIN) is from your avatar, in whole gibsons (the MOVE card's number). */
export function cursorDistance(cs: Reach = useCyberspace.getState()): number {
  const at = buildAt(cs)
  const d = (['x', 'y', 'z'] as const).map((a) => Number(at[a] - cs.position[a]))
  const n = Math.round(Math.hypot(d[0], d[1], d[2]))
  return Number.isFinite(n) ? n : 0
}

/** The MOVE card's number: exact up to a million gibsons, then as a power of two (a VIEW can look very far off). */
export function distanceWords(n: number): string {
  return n < 1_000_000 ? String(n) : `2^${Math.round(Math.log2(n))}`
}

/** What is in hand now, as one word: the block's id and the typed thing's kind and id in the chosen slot. */
function inHandKey(inv: Inventory): string {
  const e = heldInHand(inv)
  return `${inv.hotbar[inv.slot] ?? 0}|${e ? `${e.kind}:${e.id}` : ''}`
}

// Something else in hand while the cards are up over MAIN, by another slot or by EQUIP from the BAG into the chosen one
// (review of #1135: PLACE then placed the old one): what was lined up goes, and a typed thing now in hand comes up in its
// place; a block leaves MAIN as it was. The same thing in another slot (MOVE) changes nothing. Never while it is being
// sent. The mouse captured before the cards is taken back when the last of them closes (mainPlace acrossSwap). An empty
// slot chosen (to fill from the bag), or the piece lined up back in hand: it stays lined up as it is (owner, 2026-12-11:
// "tapping an empty hotbar item should simply open the bag so you can put an item in, not end place mode").
// Only the hand's own placement (linedUpHeld, AGAIN's copy of it included): anything else lined up over MAIN (MAKE's
// message, cashu, key or chest, the workshop's PLACE IT, MOVE, EDIT, ADD, a seed, a portal) is never ended by a slot,
// which would lose what was typed into it (review of #1348).
useTerrain.subscribe((s, prev) => {
  if (s.inventory === prev.inventory || !mainPlacing() || !linedUpHeld() || inHandKey(s.inventory) === inHandKey(prev.inventory)) return
  const sh = useShards.getState()
  if (sh.pending === null || sh.deployStatus === 'working' || stillLinedUp(s.inventory)) return
  acrossSwap(() => {
    sh.cancelDeploy()
    if (heldInHand(s.inventory)) placeHeldFromMain()
  })
})

// The same under VIEW's cards from its hotbar, which stays up under them (terrain/TerrainDock.tsx useViewBag; owner,
// 2026-12-09): what was lined up goes, and a typed thing now in hand is lined up at the same cursor; a block ends the
// placement, VIEW staying where it is (backFromPlacing). An empty slot chosen, or the piece lined up back in hand,
// leaves it as it is (above). Never while it is being sent. Only the hotbar's own placement: the hotbar stands under
// any VIEW placement now, but a slot never ends one lined up elsewhere (review of #1348), as over MAIN.
useTerrain.subscribe((s, prev) => {
  if (s.inventory === prev.inventory || !useHotbarReturn.getState().on || !useBuilder.getState().active || placeCrossing() || !linedUpHeld() || inHandKey(s.inventory) === inHandKey(prev.inventory)) return
  const sh = useShards.getState()
  if (sh.pending === null || sh.deployStatus === 'working' || stillLinedUp(s.inventory)) return
  sh.cancelDeploy()
  const e = heldInHand(s.inventory)
  if (e && useCyberspace.getState().viewing()) placeHeldFromView((w) => useTerrain.getState().say(w))
})

/** Whether what is in hand leaves the hotbar's placement lined up: an empty slot (to fill from the bag), or that very piece. */
function stillLinedUp(inv: Inventory): boolean {
  if (slotEmpty(inv, inv.slot)) return true
  const e = heldInHand(inv)
  return !!e && linedUpHeld() && heldLined !== null && heldLined.key === heldKey(e)
}

/**
 * Whether the placing cards are up over a hotbar: over MAIN, or VIEW's placing session, whatever lined it up (which
 * keeps its hotbar under them: terrain/TerrainDock.tsx useViewBag), or the GO/VIEW toggle between the two.
 */
export function placingOverBar(): boolean {
  if (useShards.getState().pending === null) return false
  const b = useBuilder.getState()
  return placeCrossing() || mainPlacing() || (b.active && (b.quiet || useHotbarReturn.getState().on))
}

/** placingOverBar, for a component. */
export function usePlacingOverBar(): boolean {
  const lined = useShards((s) => s.pending !== null)
  const overMain = useCyberspace(mainPlacing)
  const fromBar = useHotbarReturn((r) => r.on)
  const session = useBuilder((b) => b.active)
  const quiet = useBuilder((b) => b.quiet)
  const crossing = usePlaceCrossing((c) => c.on)
  return lined && (crossing || overMain || (session && (quiet || fromBar)))
}

/**
 * Whether slot `i` stands down while the placing cards are up: anything but a shard or an empty slot (owner,
 * 2026-12-11: "id prefer it ignore or cross out non-shards"), unless it is the one in hand.
 */
export function slotOffWhilePlacing(inv: Inventory, i: number): boolean {
  return i !== inv.slot && !slotEmpty(inv, i) && heldAt(inv, i)?.kind !== 'shard'
}
