/**
 * buildRoute.ts: "Build something" on the hotbar (owner, 2026-12-08: "This could be simplified by putting an owned
 * shard into the hotbar to place, and showing the right interface").
 *
 * The step stands the player in MAIN (TutorialStep `home`), where the hotbar is, and EQUIPs a shard of theirs into it,
 * chosen: then PLACE puts it in the world where they look, as it does for any shard on the hotbar (store/
 * hotbarPlace.ts placeHeldFromMain; in VIEW, PLACE HERE at the cursor). Which shard: one already in hand or on the
 * hotbar; else the course piece the workshop step opened on (the Trampoline: director.ts copyTutorialShards, the
 * player's own local copy); else the first shard in the workshop. Its slot: the one it is in already, else the first
 * empty one, else where EQUIP from the bag would put it (lib/terrain/hotbarSlots.ts equipTarget). Nothing is placed
 * or sent here: PLACE and the cards' own PLACE are the player's presses.
 *
 * One step whose next press is worked out again from what the player has really done each time anything changes
 * (buildStage), so going off script never strands them. The stage's line stands in place of the step's hint and its
 * control pulses (the step note and highlight; the pulse survives a control's class changing, hud/TutorialCoach.tsx
 * markPulse):
 *
 *   menu      the menu open over the scene: its ✕;
 *   bag       the BAG open over the hotbar: its ✕;
 *   ready     the shard not on the hotbar yet (the saved hotbar still being read): nothing to press, a moment;
 *   slot      another slot chosen: the shard's slot;
 *   place     the shard in hand in MAIN: PLACE on a touch screen; E or a right click with a mouse (no button there);
 *   placehere the shard in hand in VIEW: PLACE HERE (E);
 *   main      neither MAIN nor VIEW (watching someone, a ride): nothing to press, the way back is the player's;
 *   confirm   the cards up: their main button (HIDE; LEAVE for a blueprint), aimed with the arrows.
 *
 * Placed, the same thing is lined up again (AGAIN, useShards `placedLast`): leaving the step stands that copy down as
 * the cards' DONE does, so the choices are not left over docked cards. Anything else lined up is the player's, kept.
 *
 * The step waits for 'placed' (something placed since it came up) and stays on its ✓ with FINISH (TutorialStep
 * stay); BACK and SKIP stay as on every step.
 */

import { registerTutorialEffect, registerTutorialWatcher, useTutorial } from '../store/useTutorial'
import { copyLinedUp, useShards } from '../store/useShards'
import { donePlacing } from '../hud/stash'
import { useWorkshop } from '../store/useWorkshop'
import { needWorkshop } from '../store/workshopStorage'
import { useMenuIsOpen } from '../hooks/useMenuOpen'
import { fieldLoaded, terrainSession, useTerrain } from '../store/useTerrain'
import { useCyberspace } from '../store/useCyberspace'
import { resolveHeld } from '../store/hotbarPlace'
import { equipTarget, freeSlot, heldAt, heldInHand, slotOf, type HeldEntry } from '../lib/terrain/hotbarSlots'
import type { Inventory } from '../lib/terrain/terrainDb'
import { copyTutorialShards } from './director'
import { inMain, inView } from './mainView'
import { touchCapable } from '../terrain/TerrainDock'

/** Where the player is in placing the shard. */
export type BuildStage = 'menu' | 'bag' | 'ready' | 'slot' | 'place' | 'placehere' | 'main' | 'confirm'

/** Every stage, in the order a run on script meets them. */
export const BUILD_STAGE_IDS: readonly BuildStage[] = ['ready', 'slot', 'place', 'confirm', 'placehere', 'menu', 'bag', 'main']

/** What buildStage reads: the player's real state, nothing the tour keeps. */
export interface BuildFacts {
  menuOpen: boolean
  /** The BAG open (over the hotbar). */
  bagOpen: boolean
  /** The slot the step's shard is in, or null while it is not on the hotbar yet. */
  slot: number | null
  /** The slot chosen now. */
  chosen: number
  /** In MAIN, at your own head; or in VIEW. */
  main: boolean
  view: boolean
  /** Something lined up to place: the cards are up. */
  lined: boolean
}

/** The next press, from what the player has done, the latest first so any order of doing it lands right. Pure. */
export function buildStage(f: BuildFacts): BuildStage {
  if (f.lined) return 'confirm'
  if (f.menuOpen) return 'menu'
  if (f.bagOpen) return 'bag'
  if (!f.main && !f.view) return 'main'
  if (f.slot === null) return 'ready'
  if (f.chosen !== f.slot) return 'slot'
  return f.view ? 'placehere' : 'place'
}

/** The cards' main button (hud/DeployBar.tsx): never NOT NOW, which shares its class on HOSAKA's ask. */
export const CARDS_PLACE = '.deploybar__deploy:not(.deploybar__decline)'

/**
 * Each stage's line, in place of the step's hint, and the control it pulses. `name` is the shard's, `slot` its slot
 * (from 0), `verb` the word on the cards' main button (hud/DeployBar.tsx: HIDE for a shard or an item, LEAVE for a
 * blueprint).
 */
export function buildPointer(stage: BuildStage, name: string, slot: number | null, touch = touchCapable(), verb = 'HIDE'): { note: string; glow: string | null } {
  switch (stage) {
    case 'menu': return { note: 'Close the menu.', glow: '.hamburger-menu[aria-expanded="true"]' }
    case 'bag': return { note: 'Close the bag.', glow: '.terrain-sheet .modal-close' }
    case 'ready': return { note: 'Putting a shard in your hotbar.', glow: null }
    case 'main': return { note: 'Back to your avatar to place it.', glow: null }
    case 'slot': return { note: `Your ${name} is in slot ${(slot ?? 0) + 1}. Tap it.`, glow: slot === null ? null : `.terrain-hotbar [data-hotbar-slot="${slot}"]` }
    // With a mouse MAIN has no PLACE button: E, or a right click, where the cross looks (store/hotbarPlace.ts placeHeldFromMain).
    case 'place': return touch
      ? { note: `Your ${name} is in your hotbar. Look where it should go, then tap PLACE.`, glow: '.terrain-act--place' }
      : { note: `Your ${name} is in your hotbar. Look where it should go, then press E (or right click).`, glow: null }
    case 'placehere': return { note: `Your ${name} is in your hotbar. Tap PLACE HERE to put it at the cursor.`, glow: '.terrain-placehere' }
    case 'confirm': return { note: `Move it with the arrows if you like, then tap ${verb}.`, glow: CARDS_PLACE }
  }
}

/** A typed entry PLACE can put in the world now: there, and not a seed (whose composer comes first). */
function placeable(e: HeldEntry | null): e is HeldEntry {
  return e !== null && e.kind !== 'seed' && !resolveHeld(e).missing
}

/**
 * The shard the step places, and the slot it goes to: one in hand already; else one on the hotbar; else the course
 * piece the workshop step opened on (copied in now if it is not yet); else the workshop's first. Null when there is
 * none at all. Pure but for the copy.
 */
export function shardToPlace(inv: Inventory): { entry: HeldEntry; slot: number } | null {
  const inHand = heldInHand(inv)
  if (placeable(inHand)) return { entry: inHand, slot: inv.slot }
  for (let i = 0; i < inv.hotbar.length; i++) {
    const e = heldAt(inv, i)
    if (e?.kind === 'shard' && placeable(e)) return { entry: e, slot: i }
  }
  const shards = useWorkshop.getState().shards
  const id = copyTutorialShards() ?? shards[0]?.id ?? null
  const shard = id ? useWorkshop.getState().shards.find((s) => s.id === id) : undefined
  if (!shard) return null
  const entry: HeldEntry = { kind: 'shard', id: shard.id, name: shard.name }
  const on = slotOf(inv, entry)
  const free = freeSlot(inv)
  return { entry, slot: on >= 0 ? on : free >= 0 ? free : equipTarget(inv, entry, null) }
}

/**
 * The build step's effect: the shard put on the hotbar and chosen once MAIN's saved hotbar is read, and the stage
 * worked out again on every change. Returns what takes it all away.
 */
registerTutorialEffect('teach-build', () => {
  const index = useTutorial.getState().index
  // The workshop's shards are read when something needs them (#1180): this step may.
  needWorkshop()
  // The step's own shard once it is on the hotbar: its slot is looked up again on every change (MOVE can carry it).
  let mine: HeldEntry | null = null
  const equip = (): void => {
    if (mine !== null) return
    const t = useTerrain.getState()
    // Not before the saved hotbar is read: the read would put it back as it was (useTerrain toSlot).
    if (!t.active || !fieldLoaded(terrainSession)) return
    const pick = shardToPlace(t.inventory)
    if (!pick) return
    const on = slotOf(t.inventory, pick.entry)
    if (on !== pick.slot || t.inventory.slot !== pick.slot) {
      if (on === pick.slot) t.selectSlot(pick.slot)
      else if (!t.toSlot(pick.entry, pick.slot)) return
    }
    mine = pick.entry
  }
  const point = (): void => {
    equip()
    const t = useTerrain.getState()
    const slot = mine ? slotOf(t.inventory, mine) : -1
    const facts: BuildFacts = {
      menuOpen: useMenuIsOpen.getState().open,
      bagOpen: t.sheet,
      slot: slot >= 0 ? slot : null,
      chosen: t.inventory.slot,
      main: inMain(),
      view: inView(),
      lined: useShards.getState().pending !== null,
    }
    // Taken off the hotbar by hand: put back on the next change.
    if (mine && slot < 0) mine = null
    const name = mine ? resolveHeld(mine).name : 'shard'
    const at = buildPointer(buildStage(facts), name, facts.slot, touchCapable(), mine?.kind === 'blueprint' ? 'LEAVE' : 'HIDE')
    useTutorial.getState().noteStep(index, at.note)
    useTutorial.getState().highlightStep(index, at.glow)
  }
  point()
  const offs = [
    useMenuIsOpen.subscribe(point),
    useTerrain.subscribe((s, prev) => { if (s.active !== prev.active || s.inventory !== prev.inventory || s.sheet !== prev.sheet) point() }),
    useCyberspace.subscribe((s, prev) => { if (s.walking !== prev.walking || s.spectate !== prev.spectate || s.transit !== prev.transit || s.focus !== prev.focus) point() }),
    useShards.subscribe((s, prev) => { if (s.pending !== prev.pending) point() }),
    useWorkshop.subscribe((s, prev) => { if (s.shards !== prev.shards) point() }),
  ]
  // The saved hotbar is read a moment after MAIN opens, with no change of its own to hear: looked at again until then.
  const poll = setInterval(() => { if (mine === null) point() }, 400)
  return () => {
    clearInterval(poll)
    for (const off of offs) off()
    if (copyLinedUp(useShards.getState())) donePlacing()
  }
})

/** Something placed in the world since the step came up (useShards placedLast, set on every placement). */
registerTutorialWatcher('placed', (onDone) => {
  const before = useShards.getState().placedLast
  let fired = false
  return useShards.subscribe((s) => {
    if (fired || s.placedLast === null || s.placedLast === before) return
    fired = true
    onDone()
  })
})
