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
 * MAIN, TERRAIN's own way back kept.
 *
 * In that VIEW (store/viewToggle.ts) the hotbar stays; a block slot is
 * greyed with an amber slash; VIEW goes back to MAIN, where blocks place
 * (placeHeldFromView still takes a block or a tool back there when called).
 */

import { create } from 'zustand'
import { AXIS_MAX } from 'cyberspace-core'
import { useTerrain } from './useTerrain'
import { TOUR_BUILDS_NOTHING, onTourStandDown, tourBuildsNothing } from './tourBuilds'
import { useCyberspace, VIEW_FOCUS_LABEL } from './useCyberspace'
import { useBuilder } from './useBuilder'
import { copyLinedUp, useShards } from './useShards'
import { useWorkshop } from './useWorkshop'
import { useInventory } from './useInventory'
import { useBlueprints } from './useBlueprints'
import { currentPadMode, enterTerrainMode, switchMode, type PadMode } from './padMode'
import { pressView, useViewToggle } from './viewToggle'
import { customModesApply } from './modeOrder'
import { buildAt, buildPlane, placedCursor } from '../lib/buildCursor'
import { useStash } from '../hud/stash'
import { startPlaceBlueprint } from '../lib/blueprint/place'
import { readRecord } from '../lib/blueprint/format'
import { SEED_DNAS } from '../lib/seeds/seedDnas'
import { heldInHand, type HeldEntry } from '../lib/terrain/hotbarSlots'
import type { Inventory } from '../lib/terrain/terrainDb'
import type { Position } from '../lib/space'
import { acrossSwap, beginMainPlacing, endMainPlacing, mainPlacing, pressPlaced } from './mainPlace'
import { canStepDir, stepBuildCursor } from './cursorStep'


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
      const i = seedIndex(e.id)
      return { name: i >= 0 ? SEED_DNAS[i].name : e.name || e.id, missing: i < 0 }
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
    case 'seed': return 'That DNA is not listed here.'
    case 'blueprint': return 'That blueprint is no longer held.'
  }
}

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
  switch (e.kind) {
    case 'shard': shards.startDeployShard(e.id); return null
    case 'item': return shards.placeFromItems(e.id)
    case 'blueprint': {
      const card = useBlueprints.getState().cards.find((x) => x.rowKey === e.id)
      return card ? startPlaceBlueprint(card, 'here') : missingWords(e)
    }
    case 'seed': {
      // A seed's size and how far its bloom reaches are worked out in SEED's composer (its preview): it opens on this DNA.
      useStash.getState().openSeed(e.id)
      return null
    }
  }
}

/** Where to go back to once a placement from the hotbar ends: MAIN, with TERRAIN's own way back as it was. */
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

/** Back to MAIN after a placement from the hotbar ended: TERRAIN again, its way back as it was. */
export function backToMain(): void {
  const r = useHotbarReturn.getState()
  if (!r.on) return
  // Something lined up again since (a copy stood down, then a new deploy): its cards are up, and DONE or CANCEL still comes home.
  if (useShards.getState().pending !== null) return
  useHotbarReturn.setState({ on: false, terrainFrom: null })
  if (currentPadMode() === 'terrain') return
  if (!enterTerrainMode()) return
  if (r.terrainFrom && r.terrainFrom !== 'build') useTerrain.setState({ from: r.terrainFrom })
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
    useBuilder.getState().exit()
    backToMain()
    say(refused)
  }
  return true
}

// A placement from the hotbar ends (DONE, CANCEL, Esc: nothing lined up any more, nothing hiding): back to MAIN. A
// placement that hid lines the same thing up again (placedLast), so `pending` stays and the cards stay docked: AGAIN.
useShards.subscribe((s, prev) => {
  if (!useHotbarReturn.getState().on) return
  if (s.pending !== null || prev.pending === null || s.deployStatus === 'working') return
  // SEED's composer is up on its DNA: the deploy has not begun yet.
  if (useStash.getState().seed) return
  queueMicrotask(backToMain)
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
  if (useHotbarReturn.getState().on) {
    queueMicrotask(() => {
      if (currentPadMode() === 'hop') backToMain()
      else useHotbarReturn.setState({ on: false, terrainFrom: null })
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
    if (currentPadMode() !== 'hop' || now.spectate !== null || now.transit !== null) return
    if (fromView) now.viewAt(at, plane, VIEW_FOCUS_LABEL)
    else enterTerrainMode()
  })
})

// SEED's composer, opened by MAIN's PLACE, closed without planting (its ✕): nothing was lined up, MAIN as it was.
useStash.subscribe((s, prev) => {
  if (s.seed || !prev.seed || !mainPlacing()) return
  queueMicrotask(() => { if (useShards.getState().pending === null) endMainPlacing() })
})

// SEED's composer closed without planting (its ✕): nothing was lined up, so back to MAIN.
useStash.subscribe((s, prev) => {
  if (!useHotbarReturn.getState().on || s.seed || !prev.seed) return
  queueMicrotask(() => { if (useShards.getState().pending === null) { useBuilder.getState().exit(); backToMain() } })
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

/** The axis NEAR and FAR move along: the one the cursor is farthest from your avatar on, and which way is away. Null with the cursor on your avatar. */
function awayAxis(cs: Reach): { axis: 'x' | 'y' | 'z'; sign: 1 | -1 } | null {
  const axes = ['x', 'y', 'z'] as const
  const at = buildAt(cs)
  const d = axes.map((a) => at[a] - cs.position[a])
  const abs = d.map((v) => (v < 0n ? -v : v))
  const i = abs[0] >= abs[1] && abs[0] >= abs[2] ? 0 : abs[1] >= abs[2] ? 1 : 2
  if (d[i] === 0n) return null
  return { axis: axes[i], sign: d[i] > 0n ? 1 : -1 }
}

/**
 * Whether NEAR (-1) or FAR (1) can move the cursor: not with it on your
 * avatar, and FAR not with it against the wall at the axis's end (0 or
 * AXIS_MAX), where moveCursor's clamp would leave it where it is.
 */
export function canNudge(dir: 1 | -1, cs: Reach = useCyberspace.getState()): boolean {
  const way = awayAxis(cs)
  if (!way) return false
  // Over MAIN, only where the crosshair could aim (store/cursorStep.ts canStepDir: never into you or a solid block).
  if (cs.placeAim && !canStepDir({ axis: way.axis, dir: (way.sign * dir) as 1 | -1 }, cs as Parameters<typeof canStepDir>[1])) return false
  if (dir === -1) return true
  const at = buildAt(cs)[way.axis]
  return way.sign > 0 ? at < AXIS_MAX : at > 0n
}

/**
 * NEAR and FAR on the MOVE card: the build cursor one STEP toward your avatar
 * or away from it, along the axis it is farthest along (the cursor moves on
 * the grid, as every other move of it does: store/cursorStep.ts, MAIN's aim
 * over MAIN). Nothing where canNudge says no.
 */
export function nudgeAway(dir: 1 | -1): void {
  const cs = useCyberspace.getState()
  const way = awayAxis(cs)
  if (!way || !canNudge(dir, cs)) return
  stepBuildCursor({ axis: way.axis, dir: (way.sign * dir) as 1 | -1 })
}

/** What is in hand now, as one word: the block's id and the typed thing's kind and id in the chosen slot. */
function inHandKey(inv: Inventory): string {
  const e = heldInHand(inv)
  return `${inv.hotbar[inv.slot] ?? 0}|${e ? `${e.kind}:${e.id}` : ''}`
}

// Something else in hand while the cards are up over MAIN, by another slot or by EQUIP from the BAG into the chosen one
// (review of #1135: PLACE then placed the old one): what was lined up goes, and a typed thing now in hand comes up in its
// place; a block or nothing leaves MAIN as it was. The same thing in another slot (MOVE) changes nothing. Never while it
// is being sent. The mouse captured before the cards is taken back when the last of them closes (mainPlace acrossSwap).
useTerrain.subscribe((s, prev) => {
  if (s.inventory === prev.inventory || !mainPlacing() || inHandKey(s.inventory) === inHandKey(prev.inventory)) return
  const sh = useShards.getState()
  if (sh.pending === null || sh.deployStatus === 'working') return
  acrossSwap(() => {
    sh.cancelDeploy()
    if (heldInHand(s.inventory)) placeHeldFromMain()
  })
})
