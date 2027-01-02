/**
 * TerrainDock.tsx - MAIN's bottom row and a desktop's key line (owner,
 * 2026-12-03: the decluttered layout, "build it as mocked").
 *
 * The row sits under the hotbar on the hotbar's own slot rhythm (owner: "their
 * spacing must match the hotbar's item row above them (same gaps and slot
 * rhythm)"), nine columns of a slot's width:
 *
 * | Column | What | Where it comes from |
 * |---|---|---|
 * | 1 | MENU | App's own menu button, moved here in TERRAIN by styles.css; this row draws its plate |
 * | 2 | CHAT | ChatDock's folded chip, moved here likewise; this row draws its plate |
 * | 3 | the star: SAVED (T), gold while where you are is saved | terrain/savedChunksUi.ts (T, G + Space) |
 * | 4 | empty, kept so nothing moves: GO (was VIEW) is MAIN's only mode button (owner, 2026-12-03) | |
 * | 5 | STOP, only while the walk is still being proved; VIEW's STOP and RESET in the same column | the pad's STOP (store/useWalk.ts stopPressed); hud/TouchControls.tsx |
 * | 6 | the pinned blueprint (`), only while one is pinned | store/pinnedBlueprint.ts |
 * | 7 | BAG (I), out of the hotbar; VIEW's row has it in the same column | the inventory sheet (useTerrain setSheet) |
 * | 8 and 9 | GO, the mode you are in, lit; a tap goes to VIEW | store/viewToggle.ts: the pad's TERRAIN mode block is gone from MAIN |
 *
 * MENU and CHAT stay the elements they always were (the tour, the newcomer
 * view and the prize flights find them by class), so only their plates are
 * drawn here: a plate is the house chamfer (hud/ui/chamfer.css), which may not
 * sit on an element with a border of its own.
 *
 * Each part is its own small component reading one boolean, so a step, a
 * count or a gravity change renders only the part it changes, never the row.
 */

import { Backpack, Eye, Octagon, Pin, Star } from 'lucide-react'
import { PersonEllipse } from '../hud/ui/PersonEllipse'
import { useTerrain } from '../store/useTerrain'
import { useWalk } from '../store/useWalk'
import { useCyberspace } from '../store/useCyberspace'
import { pressViewInGo, useViewToggle } from '../store/viewToggle'
import { useFollowView } from '../store/followView'
import { useBuilder } from '../store/useBuilder'
import { useScan } from '../store/useScan'
import { useHotbarReturn } from '../store/hotbarPlace'
import { useShards } from '../store/useShards'
import { usePlacingLayout } from './placingLayout'
import { toggleSavedChunks, useSavedChunksUi } from './savedChunksUi'
import { useHereSaved } from './savedHere'
import { useRevealClass } from '../newcomer/useNewcomer'
import { noCallout } from '../hooks/useRepeatable'
import { Key } from './TerrainKey'
import { useGuard } from '../hooks/useCover'
import { closePinned, togglePinned, usePinnedBlueprint } from '../store/pinnedBlueprint'
import { useBlueprints } from '../store/useBlueprints'

/** STOP's slot: the walk still being proved (the pad's own rule, hud/TouchControls.tsx `stopping`). */
function useStopping(): boolean {
  const behind = useWalk((s) => s.behind > 0 || s.open !== null || s.falling || s.riding)
  const computing = useCyberspace((s) => s.proof.status === 'computing')
  return behind || computing
}

/** STOP, in its own column, there only while the walk is still being proved: the slot stays, so nothing moves. */
function DockStop(): JSX.Element {
  const stopping = useStopping()
  return (
    <span className="terraindock__cell terraindock__cell--stop">
      {stopping && (
        <button
          type="button"
          className="terraindock__btn terraindock__btn--stop chamfered"
          title="Stop the walk where the chain is now (X)"
          aria-label="Stop the walk (X)"
          {...noCallout}
          onPointerDown={(e) => { e.preventDefault(); e.stopPropagation(); useWalk.getState().stopPressed() }}
        >
          <Octagon size={16} strokeWidth={2.25} aria-hidden />
          <span className="terraindock__word">STOP</span>
        </button>
      )}
    </span>
  )
}

/**
 * Columns 4 and 5, kept empty so nothing moves (owner, 2026-12-03: "there's a hop button at the bottom of the screen in
 * main mode. We don't need this. The view button is all we need"). The dim way back to the ring that stood here went:
 * VIEW is MAIN's only mode button. STOP stands in column 5 while the walk is proved (DockStop), over this cell.
 */
function DockBack(): JSX.Element {
  return <span className="terraindock__cell terraindock__cell--back" aria-hidden />
}

/**
 * The star: SAVED open or shut (T), outlined while open (terrain/SavedChunks.tsx). Gold only while the chunk you are
 * in or the gibson you stand on is saved (owner, 2026-12-03: "The STAR button in MAIN should only be yellow if the
 * chunk you are in or the coordinate you are on is saved"; terrain/savedHere.ts useHereSaved).
 */
export function DockStar(): JSX.Element {
  const open = useSavedChunksUi((s) => s.open)
  // Again whenever where you are moves, or a chunk or place is saved or removed (one rule for every star).
  const { saved } = useHereSaved()
  return (
    <button
      type="button"
      className={`terraindock__btn terraindock__btn--star chamfered${open ? ' is-on' : ''}${saved ? ' is-saved' : ''}`}
      aria-pressed={open}
      title={saved ? 'Saved: where you are is saved. Saved chunks and places (T)' : 'Saved chunks and places (T)'}
      aria-label={saved ? 'Saved, where you are is saved (T)' : 'Saved (T)'}
      onClick={(e) => { e.currentTarget.blur(); toggleSavedChunks() }}
    >
      <Star size={18} strokeWidth={2} fill={saved ? 'currentColor' : 'none'} aria-hidden />
      <Key desktop>T</Key>
    </button>
  )
}

/**
 * Whether a VIEW opened from MAIN is up with its hotbar (terrain/Hotbar.tsx ViewHotbar): the hotbar, the BAG button in
 * the row and the bag itself go together (owner, 2026-12-05: "view mode needs the bag button too"). Not while placing
 * or with SCAN on, where the hotbar stands down.
 */
export function useViewBag(): boolean {
  const fromMain = useViewToggle((v) => v.fromMain)
  const viewing = useCyberspace((s) => s.viewing())
  const building = useBuilder((b) => b.active)
  const scanning = useScan((s) => s.active)
  const layout = usePlacingLayout()
  // Placing in VIEW, its cards up: the hotbar stays under them, as MAIN's does (owner, 2026-12-09: "can we show the
  // hotbar in VIEW hide mode?"), whatever lined the placement up (owner, 2026-12-18: "PLACE should be the same for all
  // things"); from the hotbar, another slot chosen swaps what is lined up (store/hotbarPlace.ts). The one placing layout
  // only (hud/DeployBar.tsx deploybar--placing), which every screen has but a short one on its side.
  const fromBar = useHotbarReturn((r) => r.on)
  const quiet = useBuilder((b) => b.quiet)
  const lined = useShards((s) => s.pending !== null)
  const placingFromBar = building && layout && (fromBar || (quiet && lined))
  return (fromMain && viewing && !building && !scanning) || placingFromBar
}

/** Whether VIEW from MAIN says things on the one line (terrain/HudLine.tsx): with its hotbar, and in SCAN too, where the
 * line stands clear of SCAN's controls (review of #1137 against #1132). Not while placing (the Builder's own HUD). */
export function useViewSays(): boolean {
  const fromMain = useViewToggle((v) => v.fromMain)
  const viewing = useCyberspace((s) => s.viewing())
  const building = useBuilder((b) => b.active)
  return fromMain && viewing && !building
}

/** BAG, the inventory (I), lit while it is open: MAIN's row, and VIEW's in the same column (hud/TouchControls.tsx). */
export function DockBag(): JSX.Element {
  const open = useTerrain((s) => s.sheet)
  return (
    <button
      type="button"
      className={`terraindock__btn terraindock__btn--bag chamfered${open ? ' is-on' : ''}`}
      aria-pressed={open}
      title="Inventory (I)"
      aria-label="Open the inventory (I)"
      onClick={(e) => { e.currentTarget.blur(); useTerrain.getState().setSheet(true) }}
    >
      <Backpack size={18} strokeWidth={2} aria-hidden />
      <Key desktop>I</Key>
    </button>
  )
}

/**
 * The pinned blueprint (`), just left of BAG, there only while a blueprint is pinned (owner, 2026-12-17: "the pinned
 * blueprint button can go left of the bag button under the hotbar when it is present"), lit while its sheet is up
 * (store/pinnedBlueprint.ts). Column 6 is its own: STOP stands in column 5, pin or no pin (styles.css), so neither
 * covers the other and nothing moves when the pin comes or goes, STOP up or not. MAIN's row and VIEW's alike
 * (hud/TouchControls.tsx).
 */
export function DockPinned(): JSX.Element | null {
  const rowKey = usePinnedBlueprint((s) => s.rowKey)
  const open = usePinnedBlueprint((s) => s.open)
  const held = useBlueprints((s) => !!rowKey && s.cards.some((c) => c.rowKey === rowKey && !c.archived))
  if (!held) return null
  return (
    <button
      type="button"
      className={`terraindock__btn terraindock__btn--pinned chamfered${open ? ' is-on' : ''}`}
      aria-pressed={open}
      title="Pinned blueprint (`)"
      aria-label="Pinned blueprint (`)"
      aria-keyshortcuts="`"
      {...noCallout}
      onClick={(e) => { e.currentTarget.blur(); if (open) closePinned(); else togglePinned() }}
    >
      <Pin size={17} strokeWidth={2} aria-hidden />
      <Key desktop>`</Key>
    </button>
  )
}

/**
 * GO, the mode button: it says the mode you are in, lit in TERRAIN's mint, and a tap goes into VIEW at your avatar,
 * where VIEW's own lit button (hud/TouchControls.tsx) is the way back (store/viewToggle.ts). Owner, 2026-12-11: "while
 * in GO mode the VIEW button was supposed to be GO with an appropriate icon that is not footsteps. probably a person
 * silhouette. and green, like the gravity on button color. pressing GO goes to VIEW mode". Its column and the
 * `terraindock__btn--view` class are VIEW's as before, so the tour and the newcomer view still find it.
 *
 * VIEW opens behind you with MAIN's controls still up (store/followView.ts; owner, 2026-12-21), so this button is VIEW's
 * then, in the same place and size, lit in VIEW's yellow, and a tap is GO. Once a drag lets go of you the button there is
 * RECALL (hud/TouchControls.tsx).
 */
function DockView({ veil }: { veil: string }): JSX.Element {
  return <ModeButton veil={veil} behind={useFollowView((s) => s.on)} press={pressViewInGo} />
}

/** The mode button's two faces in GO's row, GO and VIEW behind you: GO's own (DockView), a ride's (hud/RideDock.tsx), and a vehicle's (hud/VehicleHud.tsx). */
export function ModeButton({ veil, behind, press }: { veil: string; behind: boolean; press: () => void }): JSX.Element {
  if (behind) {
    return (
      <button
        type="button"
        className={`terraindock__btn terraindock__btn--view terraindock__btn--viewing chamfered${veil}`}
        aria-pressed
        title="VIEW. Press for GO (V)"
        aria-label="VIEW is on. Press to go back to GO (V)"
        aria-keyshortcuts="V"
        {...noCallout}
        onPointerDown={(e) => { e.preventDefault(); e.stopPropagation(); press() }}
      >
        <Eye size={16} strokeWidth={2} aria-hidden />
        <span className="terraindock__word">VIEW</span>
        <Key desktop>V</Key>
      </button>
    )
  }
  return (
    <button
      type="button"
      className={`terraindock__btn terraindock__btn--view terraindock__btn--go chamfered${veil}`}
      // The VIEW toggle, not pressed while in GO, as VIEW's lit button there is pressed (hud/TouchControls.tsx): the
      // name leads with what a press does and still holds the word on it (review of #1240).
      aria-pressed={false}
      title="GO. Press for VIEW (V)"
      aria-label="VIEW (V). In GO now"
      aria-keyshortcuts="V"
      {...noCallout}
      onPointerDown={(e) => { e.preventDefault(); e.stopPropagation(); press() }}
    >
      <PersonEllipse size={16} strokeWidth={2} aria-hidden />
      <span className="terraindock__word">GO</span>
      <Key desktop>V</Key>
    </button>
  )
}

/**
 * A screen fingers can reach, whatever its main pointer: a phone, a tablet, or a laptop with a touch screen as well as
 * its trackpad. With a mouse as the main pointer the thumb buttons give way to the key line (styles.css), but not
 * here, where a finger may still want them. Read once: a device does not grow a touch screen.
 */
export function touchCapable(): boolean {
  try {
    if (typeof navigator !== 'undefined' && (navigator.maxTouchPoints ?? 0) > 0) return true
    return typeof window !== 'undefined' && !!window.matchMedia?.('(any-pointer: coarse)').matches
  } catch { return false }
}
const TOUCH = touchCapable()

// Whether the one placing layout applies: its own module (terrain/placingLayout.ts), so the cards (hud/DeployBar.tsx)
// and the hotbar under them (useViewBag, above) read the same answer, and a test can stand in for the screen in both.
export { usePlacingLayout }

/**
 * MAIN's bottom row (see the file's head). `ride`: mid-ride (hud/RideDock.tsx), its mode button the ride's, and no STOP:
 * the ride's CANCEL is its bar's.
 */
export function TerrainDock({ ride }: { ride?: { behind: boolean; press: () => void } } = {}): JSX.Element {
  const veil = useRevealClass()
  // HUD that a marker on the screen's edge and a scene label keep clear of (hooks/useCover useGuard, scene/WorldLabel.tsx):
  // each cell, not the empty columns between them, where the strip over the tools may stand on a short screen.
  const guardRef = useGuard(true, true)
  return (
    <div ref={guardRef} className={`terraindock${TOUCH ? ' terraindock--touch' : ''}`} role="toolbar" aria-label="Menu, chat, saved chunks, bag and view">
      <span className={`terraindock__plate terraindock__plate--menu chamfered${veil('menu')}`} aria-hidden />
      <span className="terraindock__plate terraindock__plate--chat chamfered" aria-hidden />
      <DockStar />
      <DockBack />
      {!ride && <DockStop />}
      <DockPinned />
      <DockBag />
      {ride ? <ModeButton veil={veil('pad.modes')} {...ride} /> : <DockView veil={veil('pad.modes')} />}
    </div>
  )
}
