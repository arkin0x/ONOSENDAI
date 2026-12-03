/**
 * hotbarPlace.ts - PLACE from a typed hotbar slot (the hotbar takes anything:
 * unified inventory step 3, PROPOSAL-v2.md 1.1, 1.2 and 2).
 *
 * A slot can point at a shard you made, an item of your own make (a key, a
 * letter, a sound), one of SEED's DNAs or a blueprint card (lib/terrain/
 * hotbarSlots.ts). In MAIN (TERRAIN, first person) the thing ghosts where the
 * cross meets a block face within HELD_REACH gibsons (scene/HeldGhost.tsx,
 * the aim worked out with the blocks' own ray in scene/TerrainLayer.tsx), or
 * at arm's length in open air; past HELD_REACH the ghost goes, PLACE dims in
 * place and the line over the hotbar says PAST_REACH.
 *
 * PLACE opens the deploy cards through the entries that already exist
 * (useShards startDeployShard, placeFromItems, lib/blueprint/place.ts
 * startPlaceBlueprint; a seed opens SEED's composer on its DNA, which plants
 * through startDeploySeed), with the build cursor where the ghost was. A
 * deploy happens in BUILD mode (store/useBuilder.ts), so PLACE goes from MAIN
 * into BUILD on that spot at a gibson's zoom; after a placement the same thing
 * is lined up again with ×N (useShards `placedLast`): that is AGAIN, the cards
 * stay docked. DONE, CANCEL or Esc end it, and you are back in MAIN where you
 * were, TERRAIN's own way back kept.
 *
 * In a VIEW opened from MAIN (store/viewToggle.ts) the hotbar stays: a typed
 * slot places at the view's cursor at any distance (PLACE HERE), the same
 * cards; a block slot is greyed with an amber slash, and choosing it says
 * BLOCKS_FIRST_PERSON.
 */

import { create } from 'zustand'
import type { Plane } from 'cyberspace-core'
import { cellInReach, fieldLoaded, offsetOf, terrainSession, useTerrain } from './useTerrain'
import { useCyberspace } from './useCyberspace'
import { BUILD_FOCUS_LABEL, useBuilder } from './useBuilder'
import { copyLinedUp, useShards } from './useShards'
import { useWorkshop } from './useWorkshop'
import { useInventory } from './useInventory'
import { useBlueprints } from './useBlueprints'
import { currentPadMode, enterTerrainMode, switchMode, type PadMode } from './padMode'
import { useViewToggle } from './viewToggle'
import { useStash } from '../hud/stash'
import { startPlaceBlueprint } from '../lib/blueprint/place'
import { readRecord } from '../lib/blueprint/format'
import { SEED_DNAS } from '../lib/seeds/seedDnas'
import { heldAt, heldInHand, type HeldEntry } from '../lib/terrain/hotbarSlots'
import { isCompiler, isQuarry } from '../lib/terrain/terrainDb'
import { buildPlane, type BuildCursorSource } from '../lib/buildCursor'
import { effectiveModes, TEACHING_MODES } from './modeOrder'
import type { Position } from '../lib/space'

/** How far a shard or anything else that is not a block places from MAIN, in gibsons (owner, 2026-12-01: 16; also DECK-0009 §6.2's chunk reach). */
export const HELD_REACH = 16
/** The line over the hotbar while a typed slot aims past HELD_REACH. */
export const PAST_REACH = 'PAST 16 · PLACE FARTHER IN VIEW'
/** The line over the hotbar when a block slot is chosen in VIEW. */
export const BLOCKS_FIRST_PERSON = 'BLOCKS PLACE IN FIRST PERSON'
/** The line when there is nothing to aim at yet (the field still loading). */
export const AIM_FIRST = 'Aim where it goes.'

/** Where a typed slot would land now (written by scene/TerrainLayer.tsx each frame): a gibson and its distance, or past reach, or nothing. */
export interface HeldAim {
  state: 'ok' | 'far' | 'off'
  at: Position | null
  /** Whole gibsons from your eye to the spot, for the line and the MOVE card. */
  distance: number
}

/** The aim, read by PLACE and the ghost every frame without a render. */
export const heldAim: HeldAim = { state: 'off', at: null, distance: 0 }

/** The aim's state and whole distance, for the HUD: written only when either changes. */
export const useHeldAim = create<{ state: HeldAim['state']; distance: number }>(() => ({ state: 'off', distance: 0 }))

/** The aim, set by the scene. Cheap to call every frame: the store hears only a change. */
export function setHeldAim(state: HeldAim['state'], at: Position | null, distance: number): void {
  heldAim.state = state
  heldAim.at = at
  heldAim.distance = distance
  const d = Math.round(distance)
  const now = useHeldAim.getState()
  if (now.state !== state || now.distance !== d) useHeldAim.setState({ state, distance: d })
}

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

/** A typed entry, looked up where its thing is kept. */
export function resolveHeld(e: HeldEntry): HeldThing {
  switch (e.kind) {
    case 'shard': {
      const s = useWorkshop.getState().shards.find((x) => x.id === e.id)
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

/** Whether a deploy is lined up, or a hide still running, that PLACE must not stand on. */
function busy(): string | null {
  const sh = useShards.getState()
  if (sh.deployStatus === 'working') return 'Still sending. Try again in a moment.'
  if (sh.pending && !copyLinedUp(sh)) return 'Finish or cancel what is lined up first.'
  return null
}

/** BUILD on `at`, in `plane`, at a gibson's zoom when `fine`: the build cursor is where the ghost was. True when the mode is on there. */
function buildAt(at: Position, plane: Plane, fine: boolean): boolean {
  const cs = useCyberspace.getState()
  cs.focusOn(at, plane, BUILD_FOCUS_LABEL, fine ? 0 : undefined, true)
  useBuilder.getState().enter('build')
  return useBuilder.getState().active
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
 * PLACE (E, a right click, the PLACE button) with a typed slot in hand in
 * MAIN: at the ghost within HELD_REACH, the deploy cards open there. True
 * when it was a typed slot's (handled, placed or refused with a word).
 */
export function placeHeldFromMain(): boolean {
  const st = useTerrain.getState()
  const e = heldInHand(st.inventory)
  if (!e) return false
  const thing = resolveHeld(e)
  if (thing.missing) { st.say(missingWords(e)); return true }
  if (heldAim.state === 'far') { st.say(PAST_REACH); return true }
  if (heldAim.state !== 'ok' || !heldAim.at) { st.say(AIM_FIRST); return true }
  const why = busy()
  if (why) { st.say(why); return true }
  const at = { ...heldAim.at }
  const plane = useCyberspace.getState().plane
  const terrainFrom = st.from
  // Out of TERRAIN (the walk's steps go on being proved), into BUILD on the ghost's gibson.
  switchMode('hop')
  if (currentPadMode() !== 'hop') return true
  if (!buildAt(at, plane, true)) { enterTerrainMode(); return true }
  useHotbarReturn.setState({ on: true, terrainFrom })
  const refused = startHeld(e)
  if (refused) {
    useShards.getState().cancelDeploy()
    useBuilder.getState().exit()
    backToMain()
    useTerrain.getState().say(refused)
  }
  return true
}

/**
 * PLACE HERE in a VIEW opened from MAIN: a typed slot at the view's cursor,
 * at any distance; a block slot is refused with BLOCKS_FIRST_PERSON. True
 * when it was handled.
 */
export function placeHeldFromView(say: (words: string) => void): boolean {
  const st = useTerrain.getState()
  const inv = st.inventory
  const e = heldInHand(inv)
  if (!e) { if (inv.hotbar[inv.slot]) say(BLOCKS_FIRST_PERSON); return !!inv.hotbar[inv.slot] }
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

// BUILD ended some other way (EXIT, B, the mode ring, the view moving away): forget the way home unless nothing else
// took over, in which case MAIN is where it began.
useBuilder.subscribe((b, prev) => {
  if (!useHotbarReturn.getState().on || b.active || !prev.active) return
  queueMicrotask(() => {
    if (currentPadMode() === 'hop') backToMain()
    else useHotbarReturn.setState({ on: false, terrainFrom: null })
  })
})

// SEED's composer closed without planting (its ✕): nothing was lined up, so back to MAIN.
useStash.subscribe((s, prev) => {
  if (!useHotbarReturn.getState().on || s.seed || !prev.seed) return
  queueMicrotask(() => { if (useShards.getState().pending === null) { useBuilder.getState().exit(); backToMain() } })
})

/** How far the build cursor is from your avatar, in whole gibsons (the MOVE card's number). Capped, for a cursor taken far off. */
export function cursorDistance(cs: { cursor: Position; position: Position } = useCyberspace.getState()): number {
  const d = (['x', 'y', 'z'] as const).map((a) => Number(cs.cursor[a] - cs.position[a]))
  const n = Math.round(Math.hypot(d[0], d[1], d[2]))
  return Number.isFinite(n) ? Math.min(n, 999_999) : 999_999
}

/**
 * NEAR and FAR on the MOVE card: the build cursor one STEP toward your avatar
 * or away from it, along the axis it is farthest along (the cursor moves on
 * the grid, as every other move of it does). With the cursor on your avatar,
 * FAR goes nowhere.
 */
export function nudgeAway(dir: 1 | -1): void {
  const cs = useCyberspace.getState()
  const d = (['x', 'y', 'z'] as const).map((a) => cs.cursor[a] - cs.position[a])
  const abs = d.map((v) => (v < 0n ? -v : v))
  const i = abs[0] >= abs[1] && abs[0] >= abs[2] ? 0 : abs[1] >= abs[2] ? 1 : 2
  if (d[i] === 0n) return
  const sign: 1 | -1 = d[i] > 0n ? 1 : -1
  cs.moveCursor({ axis: (['x', 'y', 'z'] as const)[i], dir: (sign * dir) as 1 | -1 })
}

// ---- The same hotbar in BUILD (build plan step 4) ----

/** BUILD's line when a block slot cannot place at the build cursor: past reach (DECK-0009 §6.2), or another zoom. */
export const BLOCKS_IN_REACH = 'BLOCKS within 16 of you'
export const BLOCKS_AT_ZERO = 'BLOCKS PLACE AT 2^0'
export const BLOCKS_OWN_PLANE = 'BLOCKS PLACE IN THE PLANE YOU STAND IN'
/** Space or PLACE in BUILD with nothing in hand. */
export const CHOOSE_FIRST = 'Choose a slot, or a maker in TOOLS.'

/**
 * Why a block will not go at the build cursor, or null when it can: blocks
 * are gibsons, so only at 2^0; only in the plane of the ground round you; and
 * only in a chunk within 16 of you, as in first person. The block's own
 * checks (a block already there, your own body, a chunk not surveyed) are
 * TERRAIN's, asked when it is placed (useTerrain `place`).
 */
export function buildBlockWhy(cs: BuildCursorSource & { scaleExp: number; cursor: Position } = useCyberspace.getState()): string | null {
  if (cs.scaleExp !== 0) return BLOCKS_AT_ZERO
  const s = terrainSession
  if (!s) return BLOCKS_IN_REACH
  if (buildPlane(cs) !== s.plane) return BLOCKS_OWN_PLANE
  return cellInReach(s, offsetOf(s, cs.cursor)) ? null : BLOCKS_IN_REACH
}

/**
 * Space, or PLACE, in BUILD with nothing lined up: what is in hand goes at
 * the build cursor. A typed slot opens its deploy cards there, at any
 * distance; a block goes straight in, within 16 of you, as TERRAIN places
 * one in open air. Returns true when something was placed or lined up.
 */
export function placeHeldInBuild(say: (words: string) => void): boolean {
  const t = useTerrain.getState()
  const inv = t.inventory
  const e = heldAt(inv, inv.slot)
  if (e) {
    const refused = startHeld(e)
    if (refused) { say(refused); return false }
    return true
  }
  const id = inv.hotbar[inv.slot]
  if (!id) { say(CHOOSE_FIRST); return false }
  if (isCompiler(id)) { say('The Compiler works in first person.'); return false }
  // A charge's fuse and blast are first person's, never one Space away in BUILD.
  if (isQuarry(id)) { say('Quarry Charges go in first person.'); return false }
  const why = buildBlockWhy()
  const s = terrainSession
  if (why || !s) { say(why ?? BLOCKS_IN_REACH); return false }
  // TERRAIN's own words for a refusal (a block there, a chunk to survey) come back through its message, and none is left
  // for TERRAIN to show later. The build cursor is an explicit aim, so a block goes in open air there even with first
  // person's air placing switched off (store/airSwitch.ts): that switch is about the ghost at arm's length.
  t.say(null)
  const ok = t.place(null, { cell: offsetOf(s, useCyberspace.getState().cursor), eye: null })
  const words = useTerrain.getState().message
  if (!ok && words) say(words)
  useTerrain.getState().say(null)
  return ok
}

/** Whether the hotbar is offered in BUILD and HOP: blocks are TERRAIN's, which the teaching list leaves out (newcomers, the tour, /demo, TV). */
export function hotbarOffered(): boolean {
  return effectiveModes() !== TEACHING_MODES && fieldLoaded(terrainSession)
}

/** 1 to 9 in HOP: BUILD opens at the hop cursor with that slot in hand. */
export function hopToBuildWith(slot: number): void {
  if (useShards.getState().pending) return
  useTerrain.getState().selectSlot(slot)
  switchMode('build')
}
