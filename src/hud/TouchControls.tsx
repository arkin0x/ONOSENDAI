/**
 * TouchControls.tsx - cyberspace operations for touch, as an overlay.
 *
 * The camera is untouched: OrbitControls already handles touch on the canvas,
 * and orbiting is the one thing that already worked on a phone. What was
 * missing is everything else, because every other control was a key. Without
 * these you can look around a phone screen and do nothing at all.
 *
 * These are DOM buttons sitting above the canvas, so a press here never reaches
 * OrbitControls and a drag on open space still orbits. `touch-action: none`
 * stops the browser treating a press as a scroll or a double-tap zoom.
 *
 * Directions resolve through `moveDirection` against the axes currently on
 * screen, exactly as the keyboard does, so the pad obeys a free orbit the same
 * way WASD does and the two can never disagree about which way is up.
 *
 * The LOCAL/LIVE switch that stood under COMMIT is in the chain chip's open
 * body now (hud/LiveSwitch.tsx; owner, 2026-12-02 and 2026-12-03), with its
 * confirm, and the chain status strip under it is a notice under the status
 * row (hud/ChainStatus.tsx ChainStatusNotice).
 *
 * The commit slot is also the pad's mode switch (arkinox, 2026-10-13,
 * 2026-11-02 and 2026-11-11; store/padMode.ts): HOP, the resting state,
 * where the pad lines up a move and COMMIT sends it; VIEW, a free look from
 * your head; BUILD, placing things at a build cursor (store/useBuilder.ts);
 * SCAN, looking for hidden things in a cube at the cursor (store/useScan.ts).
 * HOP turns VIEW on, VIEW turns BUILD on where it was looking, BUILD turns
 * SCAN on where its cursor was, SCAN goes back to HOP. The mode button is
 * lit while its mode is the one the pad is in, HOP as lit as COMMIT.
 *
 * WALK, first person, where every press is a step (store/useWalk.ts), is a
 * toggle in RECALL's slot (arkinox, 2026-11-12): with the cursor on your
 * avatar and nothing under way, in HOP, VIEW or BUILD, the slot is WALK,
 * dim. Pressed, WALK lights and the mode button dims, still naming the mode
 * WALK came from; pressing either goes back to that mode, the colors
 * crossing over in 400 ms. While steps wait on their proofs the lit WALK is
 * STOP, as before. With the cursor off your avatar the slot is RECALL, which
 * brings the cursor home and stays in the mode (store/padMode.ts recall).
 * Each mode tints the pad's keys its own color, blue, yellow, red, white,
 * purple, so
 * the hand knows what a press will do before it presses.
 *
 * WALK's pad is its own (arkinox, 2026-11-02): no scale keys, one large
 * FORWARD where FAR, up and NEAR were, BACKWARD where down was, JUMP where
 * + and the scale readout were, and DOWN where - was. The keys are the same
 * as before (lib/walkKeys.ts): W, S, A, D, Space, C (and R and F on the teaching list only).
 *
 * WALK's keys walk while held, from the press on, and what is held
 * combines (store/walkHold.ts; play test of 2026-11-10): FORWARD or BACK
 * held with a side arrow goes 45 degrees to that side. FORWARD itself is
 * plain forward (its diagonal end zones went after the next play test, the
 * same day). Each key is its own hold: JUMP pressed with FORWARD held is a
 * running jump, and FORWARD walks on.
 *
 * JUMP and DOWN stand apart from the pad (arkinox, 2026-11-10). Since the
 * owner's swap (2026-11-14: "Movement should be on the left, and look/jump
 * should be on the right") the walk is the left thumb's, the look and the
 * jump the right's. Only WALK's pad moves (styles.css "WALK's controls,
 * mirrored").
 *
 * The stick (owner, 2026-11-28; hud/WalkStick.tsx): on a phone the left
 * thumb walks with a floating stick, where FORWARD, BACK and the side keys
 * were. The walk pad's box is its resting place (a faint ring with MOVE in
 * it), and a finger landing anywhere in the lower left takes it there and
 * then. With a mouse or keys the box prints W A S D instead
 * (hooks/useFingerInput.ts). The stick is level only: JUMP and DOWN are
 * the right thumb's, two round buttons set on a thumb's arc over the commit
 * block, JUMP higher and inboard, DOWN lower and outboard (owner,
 * 2026-11-28: "make them larger and round, like a game controller, and
 * angle them for comfort (down button slightly lower than jump)"). DOWN
 * doubles as GRAVITY (owner, 2026-12-03: store/downGravity.ts), so the
 * GRAVITY chip that stood over the commit block is gone and JUMP and DOWN
 * keep their places.
 *
 * VIEW on a touch screen (owner, 2026-12-03, the touch cursor in VIEW;
 * hooks/useViewTouch.ts): a tap on the scene puts the cursor where you tap
 * (lib/viewTap.ts), so the 3 by 3 pad no longer stands open. NUDGE, at the
 * left thumb over the bottom row, opens it (the same keys: the six arrows,
 * the step and its reset, the region, Earth and cube jumps) and shuts it
 * again. MAIN's BAG and the lit VIEW stand in the bottom row on MAIN's slot
 * rhythm (BAG in BAG's column, STOP or RESET in STOP's while there is one; MAIN's HOP and the
 * mode button are gone: owner, 2026-12-03, "VIEW is the only mode button
 * there"), the lit VIEW in the very slot MAIN's VIEW button has
 * (terrain/TerrainDock.tsx), with MENU and CHAT on their plates as in MAIN,
 * so switching between MAIN and VIEW moves none of them. A mouse keeps VIEW
 * as it was.
 *
 * VIEW's top bar and RECALL (owner, 2026-12-07, items 18 to 20): over the hotbar, left to right, NUDGE, PLACE HERE
 * (terrain/Hotbar.tsx), SCAN, ROUTE (the route plan on or off: store/routePlan.ts, hud/RouteOverlay.tsx) and HOP HERE.
 * ROUTE and HOP HERE show while a hop is lined up and are hidden in their places otherwise. With the cursor off your
 * avatar RECALL stands in VIEW's slot, and VIEW is back once it is home, so VIEW always goes straight to MAIN. RECALL
 * is instant: the camera cuts home (lib/cameraSnap.ts).
 */

import { useEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react'
import { ArrowBigDownDash, ArrowBigUpDash, ArrowDownToLine, Box, ChevronsUp, Eye, Fingerprint, Globe, Move, Octagon, RotateCcw, Route, Scan, ScanSearch, Star, Undo2 } from 'lucide-react'
import { Key } from '../terrain/TerrainKey'
import { holdLook, holdLookHeld } from '../terrain/holdLook'
import { toggleSavedChunks, useSavedChunksUi } from '../terrain/savedChunksUi'
import { useHereSaved } from '../terrain/savedHere'
import { useViewDock } from '../hooks/useViewTouch'
import { DockBag, DockPinned, useViewBag } from '../terrain/TerrainDock'
import { nudgeOwnClick, shutNudge, toggleNudge, useNudge } from '../store/nudge'
import { resetScale, useXResetsScale } from '../store/nudgeReset'
import { usePlacingLayout } from '../terrain/placingLayout'
import { usePlaceCrossing } from '../store/placeCrossing'
import { downFace, otherPadPress, pressDown, pressGravityOff } from '../store/downGravity'
import { useMossCaught } from '../store/mossCaught'
import { mossWallsOn } from '../lib/materials/mossWalls'
import { MossVines } from './MossVines'
import { mainReachable, notePadMode, pressView, recallsBehind, toggleScanVisor, useViewToggle } from '../store/viewToggle'
import { HOP_HOLD_EASE, HOP_HOLD_MS, liftHopHold, pressHopHold, useHopHold } from '../store/hopHold'
import { mainPlacing } from '../store/mainPlace'
import { toggleRoutePlan, useRoutePlan } from '../store/routePlan'
import { useRideNow } from '../store/rideScreen'
import { busyLabel, hopLinedUp, samePosition, useCyberspace, walkBusyLabel, shownProof, shownPlan } from '../store/useCyberspace'
import type { MoveName } from '../lib/moves'
import { MAX_SCALE_EXP } from '../lib/space'
import { EARTH_SCALE_EXP } from '../lib/hyperspace/interest'
import { useShards } from '../store/useShards'
import { leadsToItself, usePortalDraft } from '../store/portalDraft'
import { useAtLastSpot } from './DeployBar'
import { ACTION_LABEL, useNextAction, useOffer } from '../store/useOffer'
import { useUiHints } from '../store/useUiHints'
import { noCallout, useRepeatable } from '../hooks/useRepeatable'
import { moveUnderWay } from '../lib/buildCursor'
import { useTerrain } from '../store/useTerrain'
import { useDemo } from '../store/useDemo'
import { backToLatest, useMainHistory } from '../store/mainHistory'
import { useWalk } from '../store/useWalk'
import { onAvatar, useBuilder } from '../store/useBuilder'
import { buildHeld, commitSettling, cycleMode, goBack, leaveWalk, padMode, pressSecond, recall, wayBack, type PadMode } from '../store/padMode'
import { DEFAULT_MODES, MAIN_VIEW_MODES, customModesApply, modeInfo, nextInRing, useEffectiveModes, useModeRoles, useModes } from '../store/modeOrder'
import { useCover, useGuard, type GuardFolds } from '../hooks/useCover'
import { VIEW_PAD_KEYS, cursorMoveKeys } from './cursorMoves'
import { stepCursor } from '../store/cursorStep'
import { pressNearestKey } from './padGap'
import { WalkStickHome, WalkStickZone } from './WalkStick'
import { ShipThrottle } from './ShipThrottle'
import { HoverDrivePad, HoverSteerPad, HoverUnder } from './HoverPads'
import { HOVER } from '../lib/ships/hover/profile'
import { RacerLook, RacerMiddle, RacerSpeedSlot, RacerSteerPad } from './RacerPads'
import { VehicleRow } from './VehicleHud'
import { ShipRefuel } from './ShipRefuel'
import { holdAccel, useShip, useShipAccel } from '../store/useShip'
import { padKeyStyle, rgbOf } from '../lib/ships/padKeys'
import { useFingerInput } from '../hooks/useFingerInput'
import { regionAtOriginalSize, toggleRegion, useRegion } from '../store/useRegion'
import { holdEnd, holdEndAll, holdStart } from '../store/walkHold'
import { bringCursorUp, flyAsked, useViewFly, viewFollow } from '../lib/viewFly'
import { walkHeldDir, type HeldDir } from '../lib/walkKeys'
import { scanBuying, useScan } from '../store/useScan'
import { useNewcomerView, useRevealClass } from '../newcomer/useNewcomer'
import { say } from '../newcomer/names'
import type { RevealId } from '../newcomer/reveal'

/** arkinox's go-LIVE words, with the switch in the chain chip now (hud/LiveSwitch.tsx); kept here for the tour's import. */
export { GO_LIVE_BODY } from './LiveSwitch'

/** The mode button's word for each mode it can name. The terrain mode is MAIN, whose button reads GO (terrain/TerrainDock.tsx). */
const MODE_WORD: Record<PadMode, string> = { hop: 'HOP', view: 'VIEW', walk: 'WALK', build: 'BUILD', scan: 'SCAN', terrain: 'GO' }

/**
 * The lit mode button's title with the default ring, word for word as it
 * was before MODES: used whenever the next mode is the default ring's next.
 */
const DEFAULT_RING_TITLE: Partial<Record<PadMode, string>> = {
  hop: 'Hop: the pad lines up a move and COMMIT sends it. Press for VIEW, a free look that moves nothing',
  view: 'Viewing: the pad moves the cursor without planning a hop. Press for BUILD here; RECALL brings the cursor home and stays in VIEW',
  build: 'Building: the pad moves the build cursor and never you. Press for SCAN here',
  scan: 'Scanning: the pad moves the cursor, SCAN looks inside the purple cube. Press to go back to HOP',
}

/** What each mode does, the start of the lit mode button's title. */
const MODE_TITLE: Record<PadMode, string> = {
  hop: 'Hop: the pad lines up a move and COMMIT sends it',
  view: 'Viewing: the pad moves the cursor without planning a hop; RECALL brings the cursor home and stays in VIEW',
  walk: 'Walking: every press is a step, proved behind you',
  terrain: 'GO: walk the blocks, mine and place them; every step goes to your chain',
  build: 'Building: the pad moves the build cursor and never you',
  scan: 'Scanning: the pad moves the cursor, SCAN looks inside the purple cube',
}

/**
 * Which part of the newcomer view a pad key belongs to (newcomer/reveal.ts):
 * the cursor keys come with the course step, the zoom with "Where next?".
 * Every key keeps its cell while it waits, so nothing moves when it arrives.
 */
/** Whether a pad key carries Mossweave's vines: DOWN in WALK, with walls and ceilings on (lib/materials/mossWalls.ts). */
function hasVines(b: Pick<PadKey, 'cell'>, walking: boolean): boolean {
  return b.cell === 'down' && walking && mossWallsOn()
}

/** What the vines add to a pad key's classes: room for them, and the caught look while Mossweave has you. */
export function padVinesClass(b: Pick<PadKey, 'cell' | 'caught'>, walking: boolean): string {
  return hasVines(b, walking) ? ` has-vines${b.caught ? ' is-caught' : ''}` : ''
}

/** Mossweave's vines round DOWN (hud/MossVines.tsx): in the key whether or not it has you, grown while it does. */
export function PadVines({ b, walking }: { b: Pick<PadKey, 'cell' | 'caught'>; walking: boolean }): JSX.Element | null {
  return hasVines(b, walking) ? <MossVines on={!!b.caught} round /> : null
}

export function padKeyReveal(cell: string): RevealId {
  return cell === 'zoomout' || cell === 'zoomin' ? 'pad.zoom' : 'pad.arrows'
}


/** One key of the pad: the grid cell it stands in, what it shows, and what a press does. */
export interface PadKey {
  cell: string
  /** Mossweave has you: DOWN's CAUGHT face (its vines are grown, hud/MossVines.tsx). */
  caught?: boolean
  glyph: ReactNode
  sub?: string
  title: string
  act: () => void
  disabled?: boolean
  hint?: boolean
  scale?: boolean
  /** The keyboard key for this button, drawn tiny at its bottom centre (per mode, since the keys differ). */
  keyHint?: string
  /** WALK: the direction this key holds while pressed (store/walkHold.ts). */
  hold?: HeldDir
  /** The aria-label, when it says more than the title. */
  label?: string
  /** A state class on the button, as `is-<tone>` (DOWN's GRAVITY face: 'gravity'). */
  tone?: string
  /** WALK: heard first on a press; true when it took the press, and the key then holds nothing (DOWN's double press). */
  onPress?: () => boolean
  /** One press, one act: never repeated while held (DOWN's GRAVITY face, padTap). */
  single?: boolean
  /** aria-pressed, for a key that is a switch (DOWN's GRAVITY face: true, gravity is on). */
  pressed?: boolean
  /** Held for as long as the finger is down, wherever it slides, and nothing else (a ground vehicle's ACCEL, padPress). */
  press?: { down: () => void; up: () => void }
}

/**
 * WALK's keys on the right (arkinox, 2026-11-02), each the same step its key
 * on the keyboard takes (lib/walkKeys.ts), so the pad and the keys never
 * disagree. The level walk is the stick's (hud/WalkStick.tsx; owner,
 * 2026-11-28), in place of FORWARD, BACK and the side keys:
 *
 * | Key | Keyboard |
 * |---|---|
 * | JUMP | Space |
 * | DOWN | C (past the tour a quick double press of C switches gravity, as DOWN's) |
 *
 * (owner, 2026-12-15: "F should be smash. C should be down. R - unmapped."
 * Past the tour F is SMASH and R nothing; on the teaching list R and F are up
 * and down too, except F on its TERRAIN steps, where it is SMASH.)
 *
 * Under GRAVITY JUMP is a jump, and DOWN's button is GRAVITY: a single tap
 * (no repeat) turns gravity off (store/downGravity.ts). Absorbing a bounce is
 * the keyboard's alone now (C held, store/useWalk.ts (E), ruled D5). JUMP
 * pressed again in the air is a double jump (store/useWalk.ts (F)). With
 * gravity off, JUMP and DOWN are one cell up and down, and a quick double
 * press of DOWN turns gravity on. Both stand on the right of the screen
 * (.walkside), round, on a thumb's arc.
 *
 * Each key holds its direction while pressed (store/walkHold.ts).
 */
export function walkPad(gravity: boolean, move: (name: MoveName) => () => void, cTwice: boolean = customModesApply(), caught = false, ground = false): PadKey[] {
  // The keyboard's C twice switches gravity past the tour only (hooks/useKeyboard.ts walkKeyDown): on the teaching list C
  // is a plain step, so the hint names Z alone there.
  const keys = cTwice ? '(Z, or C twice)' : '(Z)'
  // JUMP and DOWN are Space and C: up and down as you see the world, not tipped by LOOK (lib/walkKeys.ts). C is down on
  // the teaching list too, so DOWN prints C everywhere (owner, 2026-12-15: "C should be down").
  const key = (name: MoveName, view = false): Pick<PadKey, 'act' | 'hold'> => ({ act: move(name), hold: walkHeldDir(name, view) })
  return [
    { cell: 'jump', glyph: <ArrowBigUpDash size={24} strokeWidth={2} aria-hidden />, sub: 'JUMP', title: gravity ? 'Jump (Space). Press again in the air to double jump.' : 'Jump: up one cell (Space)', keyHint: 'SPACE', ...key('up', true) },
    // DOWN doubles as GRAVITY (store/downGravity.ts, owner 2026-12-03): GRAVITY while gravity is on, a tap turns it
    // off; DOWN while it is off, a quick double press turns it on.
    // Caught by Mossweave (owner, 2026-12-25): the same button reads CAUGHT, and a tap lets go; gravity stays on.
    // In a ground vehicle's seat (lib/ships/ground/ride.ts) DOWN is ACCEL: held, the speed climbs (Shift on the keyboard).
    ground
      ? { cell: 'down', tone: 'accel', glyph: <ChevronsUp size={22} strokeWidth={2} aria-hidden />, sub: 'ACCEL', title: 'Accelerate while held (Shift)', label: 'Accelerate while held', keyHint: 'SHIFT', act: () => { holdAccel(true) }, press: { down: () => holdAccel(true), up: () => holdAccel(false) } }
      : downFace(gravity, caught) === 'caught'
      ? { cell: 'down', tone: 'gravity', glyph: <ArrowDownToLine size={20} strokeWidth={2} aria-hidden />, sub: 'CAUGHT', title: `Mossweave has you. Tap to let go ${keys}`, label: 'Mossweave has you. Tap to let go', keyHint: 'Z', act: () => { pressGravityOff() }, single: true, pressed: true, caught: true }
      : downFace(gravity) === 'gravity'
      ? { cell: 'down', tone: 'gravity', glyph: <ArrowDownToLine size={20} strokeWidth={2} aria-hidden />, sub: 'GRAVITY', title: `Gravity is on. Tap to turn it off ${keys}`, label: 'Gravity is on. Tap to turn it off', keyHint: 'Z', act: () => { pressGravityOff() }, single: true, pressed: true }
      : { cell: 'down', glyph: <ArrowBigDownDash size={20} strokeWidth={2} aria-hidden />, sub: 'DOWN', title: `Down one cell (C). Double press to turn gravity on ${keys}`, label: 'Down. Double press to turn gravity on', keyHint: 'C', onPress: () => pressDown() === 'gravity', ...key('down', true) },
  ]
}

/** A held key's handlers (PadKey.press): down on pointerdown, up on its lift or a cancel; sliding off it is no let-go. */
export function padPress(b: PadKey): {
  onPointerDown: (e: React.PointerEvent) => void
  onPointerUp: () => void
  onPointerCancel: () => void
  onLostPointerCapture: () => void
  onContextMenu: (e: React.MouseEvent) => void
} {
  const up = (): void => b.press?.up()
  return {
    onPointerDown: (e) => {
      e.preventDefault()
      e.stopPropagation()
      try { e.currentTarget.setPointerCapture(e.pointerId) } catch { /* not every pointer can be held */ }
      b.press?.down()
    },
    onPointerUp: up,
    onPointerCancel: up,
    onLostPointerCapture: up,
    ...noCallout,
  }
}

/**
 * A one-press key's handlers (PadKey.single): the act once on pointerdown and
 * never again while held, so no timer runs that a face swap could strand
 * (review of #1083: GRAVITY through the repeat re-fired every 110 ms). The
 * lift also ends any hold of this cell, in case the face changed under the
 * finger (Z turned gravity on while DOWN was held: DOWN's hold ends here).
 */
export function padTap(b: PadKey): {
  onPointerDown: (e: React.PointerEvent) => void
  onPointerUp: () => void
  onPointerCancel: () => void
  onPointerLeave: () => void
  onLostPointerCapture: () => void
  onContextMenu: (e: React.MouseEvent) => void
} {
  const end = (): void => holdEnd(`pad:${b.cell}`)
  return {
    onPointerDown: (e) => {
      e.preventDefault()
      e.stopPropagation()
      // In MAIN's history a press comes back to the latest, and only that (store/mainHistory.ts).
      if (backToLatest()) return
      b.act()
    },
    onPointerUp: end,
    onPointerCancel: end,
    onPointerLeave: end,
    onLostPointerCapture: end,
    ...noCallout,
  }
}

/**
 * A WALK key's handlers: held from pointerdown to pointerup, pointercancel
 * or leave, walking all the while (store/walkHold.ts). In TERRAIN a finger
 * on JUMP or DOWN holds it till it lifts, wherever it slides, and drags to
 * look meanwhile (terrain/holdLook.ts; owner, 2026-12-17): its leave and the
 * capture it keeps are no let-go; its lift and a pointercancel are.
 */
export function padHold(b: PadKey): {
  onPointerDown: (e: React.PointerEvent) => void
  onPointerUp: () => void
  onPointerCancel: () => void
  onPointerLeave: (e?: { pointerId: number }) => void
  onLostPointerCapture: (e?: { pointerId: number }) => void
  onContextMenu: (e: React.MouseEvent) => void
} {
  const source = `pad:${b.cell}`
  const hold = b.hold ?? { fwd: 0, strafe: 0, vert: 0 }
  const end = (): void => holdEnd(source)
  return {
    onPointerDown: (e) => {
      // Keeps the press off the canvas, and off a scroll or a synthetic click.
      e.preventDefault()
      e.stopPropagation()
      // In MAIN's history a press comes back to the latest, and only that (store/mainHistory.ts).
      if (backToLatest()) return
      // Any other key of the pad is no half of DOWN's double press (store/downGravity.ts).
      if (b.cell !== 'down') otherPadPress()
      if (b.onPress?.()) return
      // Followed before the hold starts, so a missed lift's hold ends first (terrain/holdLook.ts).
      if (useTerrain.getState().active) holdLook(e, e.currentTarget, { up: end })
      holdStart(source, hold)
    },
    onPointerUp: end,
    onPointerCancel: end,
    onPointerLeave: (e) => { if (!e || !holdLookHeld(e.pointerId)) end() },
    onLostPointerCapture: (e) => { if (!e || !holdLookHeld(e.pointerId)) end() },
    ...noCallout,
  }
}

/** The pad and the block under it unmount as they fold: their unfolded boxes are kept under these names (hooks/useCover). */
const PAD_FOLDS: GuardFolds = { kind: 'keep', slot: 'pad' }
const OPS_FOLDS: GuardFolds = { kind: 'keep', slot: 'ops' }

/**
 * HOP HERE's press ends when its pointer lifts or is cancelled anywhere on the page, not only on the button (owner item
 * 58): the bring never outlives the finger, whatever the button does meanwhile. Once per press.
 */
function liftOnPage(pointerId: number): void {
  if (typeof window === 'undefined') return
  const end = (ev: Event): void => {
    if ((ev as PointerEvent).pointerId !== pointerId) return
    window.removeEventListener('pointerup', end, true)
    window.removeEventListener('pointercancel', end, true)
    liftHopHold('pointer')
  }
  window.addEventListener('pointerup', end, true)
  window.addEventListener('pointercancel', end, true)
}

/** HOP HERE's foot bar fills over the hold, in the hold panel's own time and ease (store/hopHold.ts). */
const HOLD_FILL = { '--hold-ms': `${HOP_HOLD_MS}ms`, '--hold-ease': HOP_HOLD_EASE } as CSSProperties

/** Whether a click on NUDGE is the end of the press that already toggled it (store/nudge.ts, shared with the cards' NUDGE). */
export { nudgeOwnClick }

export function TouchControls(): JSX.Element {
  // The pad and the block under it cover the scene from below: BUILD frames
  // the cursor above them (hooks/useCover). The target markers do not dodge
  // them: they fold with a tap on the scene, and the markers would jump.
  // A target marker behind you stands clear of them at their unfolded size,
  // kept while they are folded away, so a tap never moves it (hooks/useCover GuardFolds).
  const padRef = useCover('bottom', true, { markers: false, guard: true, folds: PAD_FOLDS })
  const opsRef = useCover('bottom', true, { markers: false, guard: true, folds: OPS_FOLDS })
  // JUMP and DOWN, and VIEW's bottom row: HUD a scene label fades against and an edge marker keeps clear of (useGuard).
  const sideGuard = useGuard()
  const viewRowGuard = useGuard(true, true)
  const proof = useCyberspace(shownProof)
  const position = useCyberspace((s) => s.position)
  const cursor = useCyberspace((s) => s.cursor)
  const scaleExp = useCyberspace((s) => s.scaleExp)
  const deploying = useShards((s) => s.pending !== null)
  // A copy on the spot the last one landed on: PLACE is refused there.
  const placedHere = useAtLastSpot()
  // A portal's SELECT (store/portalDraft.ts): PLACE is CONFIRM, off while the cursor is on the portal itself.
  const selecting = usePortalDraft((s) => s.selecting !== null)
  const selfLoop = useCyberspace((s) => { const held = usePortalDraft.getState().selecting; return held ? leadsToItself(s, held) : false })
  const bind = useRepeatable()
  // The scene's covering box reports when the region it draws is a clipped
  // stand-in; the zoom-out key is the remedy, so it echoes that (useUiHints).
  const coveringClipped = useUiHints((s) => s.coveringClipped)
  // Off your own head there is nothing to drive: spectating, viewing a block
  // and viewing Earth all anchor the scene somewhere that is not you. The six
  // directions and the commit row stand down, but scale still decides how much
  // of the line the field draws and which regime owns the frame, so the pad
  // stays, at its own size and in its own place, with those cells emptied.
  // Hiding the whole pad instead left EARTH opening at 2^52 with no way down.
  // MAIN looking back along your chain (store/mainHistory.ts): the walk has stopped, but MAIN's controls stand exactly
  // as at your head, and a press of one comes back to the latest first. So the layout below reads WALK and your head.
  const mainBack = useMainHistory()
  const atHead = useCyberspace((s) => s.canDrive()) || mainBack
  // The commit row is for a move of your own: only at your head, and while
  // the pad's VIEW is on, where it holds RECALL and the lit VIEW.
  const home = useCyberspace((s) => s.atHead()) || mainBack
  const viewing = useCyberspace((s) => s.viewing())
  const walking = useCyberspace((s) => s.walking) || mainBack
  // No move planned or under way, and no cloud job: with the cursor home, RECALL's slot is WALK.
  const resting = useCyberspace((s) => shownPlan(s) === null && !moveUnderWay(s) && s.cloud.status === 'idle')
  // Your own head is there to walk from once VIEW or BUILD's view lets go of it (padMode enterWalk).
  const ownHead = useCyberspace((s) => s.spectate === null && s.exploreIndex === null && s.transit === null)
  // BUILD's build cursor on your avatar (useBuilder onAvatar): the slot is WALK there.
  const buildHome = useCyberspace((s) => onAvatar(s))
  // VIEW's camera away from your avatar while its cursor still says home: a
  // fly not yet landed (lib/viewFly.ts), or a long one that moved the view's
  // anchor. RECALL then, not WALK (review of #683).
  const viewAway = useCyberspace((s) => !samePosition(s.anchor, s.standing ?? s.position))
  const flown = useViewFly((s) => s.flown || flyAsked(s))
  // A WALK key held as the pad goes away (the menu covers it, an offer comes
  // up) or WALK ends gets no pointerup: let go of it here.
  useEffect(() => { if (!walking || mainBack) holdEndAll('pad:') }, [walking, mainBack])
  useEffect(() => () => holdEndAll('pad:'), [])
  // Steps pressed in WALK and not yet proven, queued or still being walked:
  // STOP has something to stop.
  const behind = useWalk((s) => s.behind + (s.open ? 1 : 0) + (s.falling ? 1 : 0) + (s.riding ? 1 : 0))
  // The mode WALK was entered from: the dim mode button names it (wayBack), and goes back to it.
  const walkFrom = useWalk((s) => s.from)
  // Riding a moving object: STOP goes back to where you got on (store/useWalk.ts stopPressed).
  const riding = useWalk((s) => s.riding)
  // GRAVITY in WALK (store/useWalk.ts): JUMP jumps, and DOWN's button reads GRAVITY (store/downGravity.ts).
  const gravity = useWalk((s) => s.gravity)
  // Caught by Mossweave: the same button reads CAUGHT (store/mossCaught.ts).
  const caught = useMossCaught((s) => s.caught)
  // A finger on a touch screen: the stick; a mouse: W A S D printed in its place (hooks/useFingerInput.ts).
  const finger = useFingerInput()
  // The stick held: its resting ring steps back (hud/WalkStick.tsx).
  const [stickHeld, setStickHeld] = useState(false)
  // In a ship the throttle stands where the stick does (hud/ShipThrottle.tsx).
  const seated = useShip((st) => st.seated !== null)
  // A ground vehicle's seat: DOWN is ACCEL (walkPad), lit while held.
  const groundSeat = useShip((st) => !!st.seated?.ground)
  // UNDERTOW's seat under a finger: a steering pad on the left and the drive pad on the right (hud/HoverPads.tsx).
  const hoverSeat = useShip((st) => !!st.seated?.ground?.hover)
  const accelOn = useShipAccel((st) => st.on)
  // The seat's own colours on JUMP and ACCEL (lib/ships/padKeys.ts), asked as the seat changes; on foot, the controls' own.
  const shipKeys = useShip((st) => st.seated?.padKeys)
  const keyStyle = padKeyStyle(shipKeys?.())
  // A racer's seat (ShipKind racerPads, the Cyber Hornet): the shared pads (hud/RacerPads.tsx), in its own colors; a
  // hovercraft's (hoverSeat) its own STEER and DRIVE (hud/HoverPads.tsx) with the shared LOOK, in the seat's colors
  // (shipDef.ts padKeys accent: UNDERTOW's violet, each entrant its own).
  const racerSeat = useShip((st) => !!st.seated?.racerPads)
  const racerRgb = racerSeat || hoverSeat ? rgbOf(shipKeys?.().accent ?? '') ?? undefined : undefined
  const seatKind = useShip((st) => st.seated?.id ?? null)
  const building = useBuilder((s) => s.active)
  // A placing session past the tour (store/placeSession.ts): the Builder works under the cards, but the pad is VIEW's.
  const placing = useBuilder((s) => s.active && s.quiet)
  const buildMode = building && !placing
  // Region mode, a tool inside VIEW (store/useRegion.ts): the Region button
  // turns it on, RECALL becomes RESET once the region has grown, and the pad
  // grows the region instead of lining up a move.
  const regionActive = useRegion((s) => s.active)
  const regionGrown = useRegion((s) => !regionAtOriginalSize(s))
  // A deploy lined up that leaving BUILD would cancel: BUILD and WALK wait
  // for PLACE or CANCEL (store/padMode.ts buildHeld).
  const held = useShards((s) => buildHeld(s))
  // SCAN mode (store/useScan.ts): VIEW's view, made SCAN's.
  const scanning = useScan((s) => s.active)
  // TERRAIN is WALK with block tools (store/useTerrain.ts): WALK's pad, and its own mode on the mode button.
  const terrainOn = useTerrain((t) => t.active)
  // Where TERRAIN goes back to, which the dim mode button names (store/padMode.ts leaveTerrain).
  const terrainFrom = useTerrain((t) => t.from)
  const mode = padMode(walking, buildMode, viewing, scanning)
  // VIEW: the pad behind NUDGE, the row on MAIN's slots (see the file's head), with a finger and with a mouse alike
  // (owner, 2026-12-03: VIEW's layout is MAIN's; hooks/useViewTouch.ts useViewDock).
  const viewDock = useViewDock()
  const viewBag = useViewBag()
  const nudgeOpen = useNudge((n) => n.open)
  // NUDGE open with the scale above 2^0: X resets the zoom, and RECALL's button reads RESET ZOOM and does the same; at
  // 2^0 it is RECALL again (store/nudgeReset.ts; owner, 2026-12-31). X stays printed on that one button.
  const xIsScale = useXResetsScale()
  // The pointer that last pressed NUDGE (and toggled it), so that press's own click is not a second toggle.
  const nudgePressId = useRef<number | null>(null)
  // While placing, NUDGE is the cards' own, at their top left (hud/PlaceNudge.tsx; owner, 2026-12-18: "This nudge button
  // needs to be on the top left of the place panel in any place mode"), so VIEW's NUDGE over the hotbar, its pad and
  // SCAN's visor stand down until the cards close.
  const cardsUp = placing && deploying
  const placingOverMain = useCyberspace(mainPlacing)
  const nudgeShown = viewDock && !cardsUp
  // While the cards are up in the one placing layout NUDGE is theirs (hud/PlaceNudge.tsx), open or shut across GO and
  // VIEW, shut when they close. The old dock (a short screen on its side, or the tour's BUILD) has no NUDGE: shut there
  // as the cards come up, as before.
  const layoutFits = usePlacingLayout()
  const crossing = usePlaceCrossing((c) => c.on)
  const cardsNudge = deploying && layoutFits && (placing || crossing || placingOverMain)
  useEffect(() => { if (!nudgeShown && !cardsNudge) shutNudge() }, [nudgeShown, cardsNudge])
  // The row's buttons wear the house chamfer there, as MAIN's row does (styles.css "hud-style-3").
  const plated = viewDock
  const cham = plated ? ' chamfered' : ''
  // Any VIEW whose VIEW again goes to MAIN (owner, 2026-12-03: "pressing VIEW again always returns to MAIN"), opened from
  // MAIN or reached another way (a saved place); SCAN is a visor of VIEW's (PROPOSAL-v2.md 2.2), so a VIEW stays one with
  // SCAN on. A newcomer's VIEW on the teaching list keeps its mode button.
  const viewFromMain = (useViewToggle((v) => v.fromMain) || mainReachable()) && viewing && !buildMode
  const ringMode: PadMode = terrainOn ? 'terrain' : mode
  // Out of VIEW and MAIN, a VIEW opened from MAIN is forgotten (store/viewToggle.ts).
  const lastMode = useRef<PadMode | null>(null)
  useEffect(() => { notePadMode(lastMode.current, ringMode); lastMode.current = ringMode }, [ringMode])
  // The commit block under the pad: at your head, in VIEW, and in BUILD, but
  // not while spectating, where the SPECTATING bar holds that corner (BUILD
  // is left there by EXIT, B or Esc, as before). Whenever it is drawn with
  // the chain status strip it is a row taller, and the pad is lifted by that
  // row, or RECALL and the mode button stand over the pad's bottom row
  // (review of #588: in BUILD a low tap on a scale key left BUILD).
  const spectating = useCyberspace((s) => s.spectate !== null)
  // The newcomer view (newcomer/useNewcomer.ts): plain names, and each part
  // hidden in its place until the tour reaches it, then arriving calmly.
  const plain = useNewcomerView()
  const veil = useRevealClass()
  // A slot's word, with its key printed under it in the newcomer view; outside it the word alone, as it always was.
  const withKey = (word: string, key: string): ReactNode => (plain ? <>{word}<span className="touchops__keyhint" aria-hidden>{key}</span></> : word)
  // A mode's own key (store/modeOrder.ts MODES: H, Y, V, B, N) in the corner
  // of a button that goes to it (the dim way back and the Toggle Mode, not
  // the lit ring button, which goes on to the next mode): `data-key`, drawn
  // by styles.css with a mouse only, so it is no part of the button's words.
  const modeKey = (m: PadMode): { 'data-key'?: string } => { const k = modeInfo(m).key; return k ? { 'data-key': k } : {} }
  const opsUp = home || viewing || (building && !spectating)

  // Mid-ride (store/rideScreen.ts) the proof running is the ride's, HOSAKA's included: its CANCEL is its bar's,
  // two presses (hud/HyperspaceBar.tsx), so nothing here shows STOP for it; and nothing here moves you (HOP HERE, ROUTE).
  const rideOn = useRideNow()
  const computing = proof.status === 'computing' && !rideOn
  const armed = !(position.x === cursor.x && position.y === cursor.y && position.z === cursor.z)
  // RECALL's slot (arkinox, 2026-11-12; store/padMode.ts): WALK, dim, with
  // the cursor on your avatar and nothing under way, in HOP, VIEW (not over a
  // grown region, which is RESET's) and BUILD (where a deploy lined up holds
  // it, disabled); lit in WALK; STOP in WALK while steps wait on their
  // proofs; RECALL with the cursor off your avatar.
  //
  // MODES (store/modeOrder.ts) makes WALK the default list's Toggle Mode:
  // the slot holds whichever mode the player's list puts in the toggle slot,
  // the same way, dim to go in and lit to go back, and RECALL or STOP
  // otherwise. With the toggle switched off there is no second button, and
  // the slot is RECALL's.
  const stopping = walking && (computing || behind > 0)
  const roles = useModeRoles()
  const modes = useEffectiveModes()
  const second = roles.second
  const inSecond = second !== null && ringMode === second
  const atRest = walking ? !stopping : resting && !computing && (
    mode === 'hop' ? home && !armed && !deploying
    : mode === 'view' || mode === 'scan' ? ownHead && !armed && !deploying && !viewAway && !flown && !(regionActive && regionGrown)
    : ownHead && buildHome
  )
  const walkSlot = second !== null && atRest
  // Leaving BUILD waits for PLACE or CANCEL: the second button, lit or dim, too.
  const walkHeld = building && held
  // A mode not in the ring (the second button's, or one MODES switched off
  // and asked for by name): the mode button is the way back, dim, naming
  // where it goes (padMode backOf), as it has been in WALK.
  const visiting = !roles.ring.includes(ringMode)
  // padMode backOf's rule (wayBack), from what this render already reads (no store read during render):
  // the word on the dim button is always where its press, X, EXIT and Esc go.
  const back = useModes((s) => s.back)
  const lastRing = useModes((s) => s.lastRing)
  const backMode: PadMode = wayBack(ringMode, { walkFrom, terrainFrom, back, lastRing, roles })
  // The button names the one action the next commit takes: COMMIT for a hop
  // to the cursor, HOP TO BOUNDARY or SIDESTEP for a step of the way, OFFLOAD
  // in blue when the step is HOSAKA's (pressing it brings up the card;
  // pressing again goes), TOO FAR in red, disabled, when nobody computes it.
  const next = useNextAction()
  const action = armed && !deploying && !computing ? next?.action ?? null : null
  const offload = action === 'offload'
  const tooFar = action === 'too-far'

  const move = (name: MoveName) => () => {
    // In MAIN's history a press comes back to the latest, and only that (store/mainHistory.ts).
    if (backToLatest()) return
    const s = useCyberspace.getState()
    // In WALK a press is a step, committed now (store/useWalk.ts).
    if (s.walking) { useWalk.getState().press(name); return }
    stepCursor(name)
  }
  const scale = (delta: number) => () => useCyberspace.getState().adjustScale(delta)

  // Six directions plus the two scale steps: exactly nine things, which is
  // exactly how many cells a 3x3 pad has. WALK's are its own (walkPad).
  // VIEW past the tour, SCAN's visor and a placing session in it too: W A S D, R, F and C fly the camera (with NUDGE
  // open they step these same arrows), so the four screen arrows print the arrow keys that always step them
  // (hooks/useKeyboard.ts VIEW_ARROW_KEYS). There W and S step up and down (C down too), and R and F FAR and NEAR, into
  // the screen and out of it (owner, 2026-12-20), so up and down print W and S and FAR and NEAR R and F, each in its own
  // place: FAR, up, NEAR over left, down, right (owner, 2026-12-19, #1263's swap undone). The tour's BUILD and SCAN, and /demo, keep the letters,
  // which still step the cursor there, and R and F on FAR and NEAR.
  const arrowKeys = modes === MAIN_VIEW_MODES && viewing && !buildMode
  const padHint = (letter: string, arrow: string): string => (arrowKeys ? arrow : letter)
  // The six arrows are the MOVE card's too (hud/cursorMoves.tsx): one list, one step (store/cursorStep.ts stepCursor).
  const six = Object.fromEntries(cursorMoveKeys(padHint, arrowKeys ? VIEW_PAD_KEYS : {}).map((k) => [k.cell, { ...k, act: move(k.cell) }])) as Record<MoveName, PadKey>
  // A racer's seat has no ACCEL button: its throttle lever is its speed (hud/RacerPads.tsx). JUMP stays.
  const pad: PadKey[] = walking ? walkPad(gravity, move, customModesApply(), caught, groundSeat).filter((k) => !(racerSeat && k.cell === 'down')) : [
    six.away,
    six.up,
    six.toward,
    six.left,
    six.right,
    // Left is Q and right is E, matching where those keys sit on a keyboard.
    // Q raises the exponent and E lowers it, so the left button is the plus.
    // Putting the minus on the left made the pad and the keys disagree about
    // which way out is.
    //
    // adjustScale already clamps, but a key that silently does nothing reads as
    // broken rather than as the end of the range.
    //
    // Glows while the covering box is clipped, because coarser scale is the
    // fix the scene is asking for. Not while disabled: a glowing dead key
    // would promise a remedy it cannot deliver.
    { cell: 'zoomout', glyph: '+', title: 'Coarser scale (Q)', keyHint: 'Q', act: scale(1), disabled: scaleExp >= MAX_SCALE_EXP,
      hint: coveringClipped && scaleExp < MAX_SCALE_EXP, scale: true },
    six.down,
    { cell: 'zoomin', glyph: '−', title: 'Finer scale (E)', keyHint: 'E', act: scale(-1), disabled: scaleExp <= 0, scale: true },
  ]

  const padKey = (b: PadKey): JSX.Element => (
    <button
      key={b.cell}
      className={
        `touchpad__key touchpad__key--${b.cell}${b.hint ? ' is-zoomhint' : ''}${b.tone ? ` is-${b.tone}` : ''}${b.press && accelOn ? ' is-held' : ''}${plated && !walking ? ' chamfered' : ''}` +
        // Mossweave's vines round DOWN (hud/MossVines.tsx), with walls and ceilings on.
        padVinesClass(b, walking) +
        // Emptied rather than removed: the cell keeps its place in the
        // grid, so the scale keys and the readout stay exactly where the
        // hand already knows to find them.
        (!atHead && !b.scale ? ' is-standdown' : '') + veil(padKeyReveal(b.cell))
      }
      title={b.title}
      aria-label={b.label ?? b.title}
      disabled={b.disabled}
      aria-pressed={b.press ? (b.cell === 'down' && accelOn) : b.pressed}
      {...(b.press ? padPress(b) : b.single ? padTap(b) : walking && b.hold ? padHold(b) : bind(b.act))}
    >
      <PadVines b={b} walking={walking} />
      {b.glyph}
      {b.sub && <span className="touchpad__sub">{b.sub}</span>}
      {b.keyHint && <span className="touchpad__keyhint" aria-hidden>{b.keyHint}</span>}
    </button>
  )
  // The mode button: lit while its mode is on (a press goes round the ring),
  // dim in a mode not in the ring (WALK with the default list) naming the
  // mode it goes back to (a press goes back to it).
  const modeButton = (m: PadMode, on: boolean): JSX.Element => {
    const wait = building && held
    const next = nextInRing(modes, m)
    // A WALK step that takes long to prove (a tall grid line crossed) says how far it has got, as HOP's button does.
    const stepBusy = m === 'walk' && on && walking ? walkBusyLabel(proof) : null
    const title = stepBusy !== null ? 'A long step is being proved: the walk goes on when it is done'
      : !on ? `Leave ${MODE_WORD[mode]} and go back to ${MODE_WORD[m]}`
      : wait ? 'Place or cancel what is lined up first'
      : next === m ? `${MODE_TITLE[m]}. Only this mode takes turns on this button`
      : next === nextInRing(DEFAULT_MODES, m) && DEFAULT_RING_TITLE[m] ? DEFAULT_RING_TITLE[m]
      : `${MODE_TITLE[m]}. Press for ${MODE_WORD[next]}`
    return (
      <button
        key={`mode-${m}`}
        className={`touchops__commit is-${m}${on ? ' is-on' : ''}${cham}`}
        aria-pressed={on}
        disabled={wait}
        title={title}
        {...noCallout}
        onPointerDown={(e) => { e.preventDefault(); e.stopPropagation(); if (wait) return; if (on) cycleMode(); else goBack() }}
        {...(on ? {} : modeKey(m))}
      >{stepBusy !== null ? stepBusy : m === roles.start ? <>{say(MODE_WORD[m], plain)}<span className="touchops__sub">(MODES)</span></> : say(MODE_WORD[m], plain)}</button>
    )
  }

  // A VIEW opened from MAIN's VIEW button or V (store/viewToggle.ts; MAIN's own mode block is gone, styles.css and
  // terrain/TerrainDock.tsx). The VIEW button stays VIEW, lit, in the very slot of MAIN's VIEW, and one press goes back
  // to MAIN, every time (owner, 2026-12-03: "All you do is you press View again to go back"). HOP stands where MAIN's
  // HOP stood (hopButton, below); BUILD and SCAN are in the view menu (hud/ViewMenu.tsx) and on B and N.
  // With a placement lined up VIEW cannot go back (place or cancel it first), so it stands hidden in its place (owner,
  // 2026-12-07: "remove view from the hide overlay. It doesn't work there"), nothing beside it moving.
  const viewGone = placing && held
  // RECALL over the cards with the cursor on you has nothing to bring back: hidden in its place too (owner, 2026-12-07).
  const cursorOnYou = useCyberspace((s) => samePosition(s.cursor, s.standing ?? s.position))
  const recallAway = cardsUp && cursorOnYou && resting && !computing && !stopping && !viewAway && !(regionActive && regionGrown)
  // A VIEW opened from MAIN: with the cursor (or the view) off your avatar, RECALL stands in VIEW's slot, and VIEW is
  // back once the cursor is home (owner, 2026-12-07, item 20). While a hop is proved, a route runs or HOSAKA works, the
  // same button there is STOP (RESET over a grown region), so the slot a thumb goes to for RECALL never turns into VIEW
  // mid-hop (review of #1212). MAIN's STOP column holds STOP or RESET only with the cursor home, where VIEW's slot is
  // VIEW's.
  // With the cursor staying where it was left (owner item 58, lib/viewFly.ts viewFollow), only the cursor counts: a view
  // flown off with the cursor still on you keeps VIEW in its slot, and RECENTER under the compass takes the camera back
  // (owner phone test of #1230, 2026-12-11: "the recall button blocks the view toggle button"). A placement still lands
  // the cursor where the view flew (scene/ViewFly.ts follows), so there the view counts as before.
  const cursorStays = !viewFollow.cursor && !building
  const cursorHome = !armed && (cursorStays || (!viewAway && !flown))
  // Past the tour the slot is RECALL's in every free VIEW, wherever its cursor and camera are (owner, 2026-12-21: a drag
  // "will change the VIEW button to RECALL"): with the cursor off your avatar it brings the cursor home and VIEW stays
  // (owner, 2026-12-27); with it on you it takes the camera back behind you, where the button is VIEW and one press is GO
  // (store/followView.ts, store/padMode.ts viewToAvatar). A placement's cards keep the rule above.
  const touring = useDemo((s) => s.active)
  const recallInViewSlot = viewFromMain && !walking && (!cursorHome || (!building && !touring && recallsBehind()))
  const stopInView = !recallInViewSlot && (computing || stopping || (!resting && !rideOn) || (regionActive && regionGrown))
  // RESET ZOOM's X lives on RECALL's button; only where that button is not on screen (a tour's VIEW with the cursor home)
  // is it printed on the 2^x, as before.
  const xOnHub = xIsScale && viewFromMain && !walking && !recallInViewSlot && !stopInView
  const viewOnButton = (
    <button
      key="mode-view"
      className={`touchops__commit is-view is-on is-back${viewGone ? ' touchops__away' : ''}${cham}`}
      aria-hidden={viewGone || undefined}
      tabIndex={viewGone ? -1 : undefined}
      aria-pressed
      title={placing && held ? 'Place or cancel what is lined up first' : 'View. Press to go back to MAIN (V or Tab)'}
      aria-label="View. Press to go back to MAIN"
      aria-keyshortcuts="V"
      disabled={placing && held}
      {...noCallout}
      onPointerDown={(e) => { e.preventDefault(); e.stopPropagation(); pressView() }}
    >{/* In MAIN's GO button's slot (terrain/TerrainDock.tsx DockView), lit in VIEW's yellow: the eye, the word, the boxed V. */}
      {viewDock ? <><Eye size={16} strokeWidth={2} aria-hidden /><span className="touchops__word">VIEW</span><Key desktop>V</Key></> : say('VIEW', plain)}</button>
  )
  // HOP HERE (owner, 2026-12-03: "Hop mode shouldn't be a separate mode. It should just be the current view mode, but
  // there's a commit button to travel to where that view cursor is"; PROPOSAL-v2.md 2.1, a press and hold): where
  // MAIN's HOP stood. Held, the hop panel opens with its distance, cost and time and the bar fills (store/hopHold.ts); a
  // full bar hops to the view's cursor and VIEW stays, before, during and after (store/useCyberspace.ts hopHome), or for
  // a route with a HOSAKA step opens today's HOSAKA card; let go early and nothing happens. Never disabled: a press where
  // no hop can go shows why in the panel. The proof's progress while it runs (RECALL beside it is STOP then).
  // Its corner mark: with a mouse or a trackpad its key (SPACE past the tour, ↵ on the teaching list, as RECALL's X and
  // VIEW's V), with a finger a press glyph in the same spot and box (owner, 2026-12-10: no HOLD word under it; no
  // instruction word anywhere). One signal picks between them (the last input, hooks/useFingerInput.ts), never a media
  // query, so an iPad with a trackpad shows the key and exactly one of the two always shows. Held, a bar along its foot fills over the hold (HOP_HOLD_MS, the panel's
  // own ease), as MAIN's SURVEY and SMASH fill theirs.
  const hopInView = viewing && !building && !scanning && !spectating && !rideOn
  // Lined up: the cursor off your avatar, or on it in the other plane (a plane switch: the view turned with P hops to
  // the plane it shows, store/useCyberspace.ts hopPlane).
  const hopArmed = useCyberspace(hopLinedUp)
  // The view a cell or more off the cursor (owner item 58: the cursor no longer follows it, lib/viewFly.ts bringTo): a
  // press brings the cursor there first (store/hopHold.ts pressHopHold), so HOP HERE stands ready for it, and says TOO
  // FAR or HOSAKA for where the hop would then go, not for the cursor left behind.
  const bringTo = useViewFly((s) => s.bringTo)
  const bringNext = useNextAction(computing ? null : bringTo)
  const hopTooFar = bringNext ? bringNext.action === 'too-far' : tooFar
  const hopOffload = bringNext ? bringNext.action === 'offload' : offload
  // Pressed (Enter or HOP HERE holding the cursor with the view): it keeps its look, wherever the cursor lands.
  const pressed = useViewFly((s) => s.bring !== null)
  const holding = useHopHold((h) => h.phase === 'holding')
  const hopReady = (hopArmed || bringTo !== null || pressed) && !hopTooFar && !computing
  // On VIEW's top bar, at its right end (owner, 2026-12-07, item 19: "HOP moves into the top bar when the cursor is off
  // your position"; left to right NUDGE, PLACE HERE, SCAN, ROUTE, HOP): shown while a hop is lined up, or one is being
  // proved (its progress), and hidden in its place otherwise, so nothing on the bar moves when it comes or goes.
  const hopShown = hopArmed || bringTo !== null || pressed || holding || computing
  // HOP HERE gone from under a finger (SCAN on, BUILD, VIEW left): its press ends there too.
  useEffect(() => { if (!hopInView) bringCursorUp('pointer') }, [hopInView])
  // Its key: Space held past the tour and in /demo (owner, 2026-12-15: "hold SPACE to HOP in VIEW mode"), printed SPACE
  // as SCAN's orb prints its Space; Enter held, printed ↵, on the teaching list, whose Space still flies forward.
  const hopBySpace = modes === MAIN_VIEW_MODES
  const hopKeyWord = hopBySpace ? 'Space' : 'Enter'
  const hopButton = hopInView ? (
    <button
      key="view-hop"
      type="button"
      className={`viewhop touchops__hop is-hop${hopReady ? ' is-armed' : ' is-dim'}${hopTooFar ? ' is-too-far' : hopOffload ? ' is-offload' : computing ? ' is-busy' : ''}${holding ? ' is-holding' : ''}${hopShown ? '' : ' touchops__away'}${veil('pad.modes')} chamfered`}
      aria-hidden={hopShown ? undefined : true}
      tabIndex={hopShown ? undefined : -1}
      style={HOLD_FILL}
      aria-label={computing ? 'A move is being proved' : 'Hop here: press and hold'}
      aria-keyshortcuts={hopKeyWord}
      title={computing ? 'A move is being proved: RECALL stops it (X)'
        : hopTooFar ? 'Higher than anyone computes: bring the cursor nearer, or ride hyperspace'
        : hopOffload ? `This route needs HOSAKA: hold, and a full bar opens its card (hold ${hopKeyWord})`
        : `Hold to hop to the cursor, still in VIEW (hold ${hopKeyWord}, or Shift+${hopKeyWord} at once)`}
      {...noCallout}
      onPointerDown={(e) => {
        e.preventDefault(); e.stopPropagation()
        // The hold first, the cursor brought to the view before it (pressHopHold): a capture the browser refuses (a
        // pointer it no longer tracks) never stops the press.
        pressHopHold(Date.now(), 'pointer')
        try { (e.currentTarget as Element & { setPointerCapture?: (id: number) => void }).setPointerCapture?.(e.pointerId) } catch { /* the hold goes on */ }
        // The lift ends the bring however it comes: on the page too, should the button lose the pointer unheard.
        liftOnPage(e.pointerId)
      }}
      onPointerUp={() => liftHopHold('pointer')}
      onPointerCancel={() => liftHopHold('pointer')}
      onLostPointerCapture={() => liftHopHold('pointer')}
    >{computing ? busyLabel(proof) : <><span className="touchops__hop-word">{say('HOP HERE', plain)}</span>{finger ? <span className="viewhop__mark" aria-hidden><Fingerprint size={9} strokeWidth={2.25} /></span> : <Key>{hopBySpace ? 'SPACE' : '↵'}</Key>}<span className="viewhop__bar" aria-hidden /></>}</button>
  ) : null

  // ROUTE, left of HOP (owner, 2026-12-07, items 11 and 18; store/routePlan.ts): a toggle. On, the route plan stands
  // over the bar (hud/RouteOverlay.tsx), every hop and sidestep to the cursor, as it used to come up by itself whenever
  // the cursor moved. With HOP: shown while a hop is lined up, hidden in its place otherwise. Its icon the size of
  // NUDGE's and SCAN's. Not in the newcomer view, which has no route plan (newcomer/reveal.ts 'route').
  const routeOn = useRoutePlan((r) => r.on)
  const routeShown = hopArmed && !computing
  // Lit only while its plan is on screen: HOP HERE's hold and a HOSAKA job put the plan aside, and ROUTE goes dim with it
  // (review of #1212; hud/RouteOverlay.tsx).
  const holdUp = useHopHold((h) => h.phase !== null)
  const cloudBusy = useCyberspace((s) => s.cloud.status !== 'idle')
  const routeLit = routeOn && !holdUp && !cloudBusy
  const routeButton = hopInView ? (
    <button
      key="route"
      type="button"
      className={`routebtn chamfered${routeLit ? ' is-on' : ''}${routeShown ? '' : ' touchops__away'}${veil('route')}`}
      aria-pressed={routeOn}
      aria-keyshortcuts="G"
      aria-hidden={routeShown ? undefined : true}
      tabIndex={routeShown ? undefined : -1}
      title={routeOn ? 'Hide the route plan (G)' : 'Show the route plan: every hop and sidestep to the cursor (G)'}
      aria-label={routeOn ? 'Route plan is on. Press to hide it' : 'Show the route plan'}
      {...noCallout}
      onClick={(e) => { e.currentTarget.blur(); toggleRoutePlan() }}
    >
      <Route size={16} strokeWidth={2} aria-hidden />
      <Key desktop>G</Key>
    </button>
  ) : null

  // RECALL's button (STOP while a proof runs or steps wait, RESET over a grown region). `inViewSlot`: in VIEW's own slot
  // (owner, 2026-12-07, item 20: "While the cursor is not on your avatar, the recall button replaces VIEW. You must
  // recall first; VIEW then returns you to GO"), its icon, its word and X, VIEW's size; otherwise in MAIN's STOP column,
  // its icon and X.
  const cancelButton = (inViewSlot: boolean): JSX.Element => (
    <button
      key={inViewSlot ? 'recall-view' : 'cancel'}
      className={`touchops__cancel${inViewSlot ? ' touchops__recall' : ''}${xIsScale ? ' is-zoomreset' : ''}${veil('pad.recall')}${recallAway ? ' touchops__away' : ''}${cham}`}
      aria-hidden={recallAway || undefined}
      tabIndex={recallAway ? -1 : undefined}
      title={walking && riding ? 'Stop the ride and go back to where you got on (X)'
        : walking ? 'Stop the walk where the chain is now (X)'
        : computing ? 'Cancel proof (X)'
        : xIsScale ? 'Reset the zoom to 2^0 (X)'
        : !resting && scanning && scanBuying() ? 'Recall the cursor and the view to your avatar, still in SCAN. HOSAKA keeps scanning (X)'
        : !resting ? 'Cancel the route or the HOSAKA job (X)'
        : regionActive && regionGrown ? 'Reset the region to its size when region mode started (RECALL)'
        : building ? 'Bring the build cursor back to your avatar, still in BUILD (X)'
        : regionActive ? 'Recall the cursor to where region mode started; there already, end region mode and recall it home, still in VIEW'
        : viewing && recallsBehind() && cursorOnYou ? 'Recall: the camera back behind you (X)'
        : scanning ? 'Recall the cursor and the view to your avatar, still in SCAN (X)'
        : viewing ? 'Recall the cursor and the view to your avatar, still in VIEW (X)' : 'Recall cursor (X)'}
      {...noCallout}
      onPointerDown={(e) => {
        e.preventDefault(); e.stopPropagation()
        if (walking) {
          // Mid-ride, STOP cancels the ride: back on the boarding spot (useWalk stopPressed).
          if (computing || behind > 0) useWalk.getState().stopPressed()
          // WALK in the ring (MODES) has nowhere to go back to: RECALL at home stays.
          else if (!roles.ring.includes('walk')) leaveWalk()
          return
        }
        // NUDGE open above 2^0: RESET ZOOM, as X and the 2^x do (store/nudgeReset.ts).
        if (xIsScale) { resetScale(); return }
        recall()
      }}
    >
      {viewDock && !walking
        // On VIEW's row, one column wide (MAIN's STOP column): its icon and its key, as BAG and the star beside it
        // show theirs; the word stays for a screen reader (review of #1133). In VIEW's slot, VIEW's face: the icon at
        // the eye's size, the word and the key.
        // RECALL brings the cursor back to you: an undo arrow (owner, 2026-12-05: "the return icon is a person. it should
        // be like an undo arrow"), not LocateFixed, which the recentre button uses (review 2 of #1133).
        ? <>{computing || stopping ? <Octagon size={17} strokeWidth={2} aria-hidden /> : (regionActive && regionGrown) || xIsScale ? <RotateCcw size={inViewSlot ? 16 : 17} strokeWidth={2} aria-hidden /> : <Undo2 size={inViewSlot ? 16 : 17} strokeWidth={2} aria-hidden />}<span className={inViewSlot ? 'touchops__word' : 'touchops__sr'}>{computing || stopping ? 'STOP' : regionActive && regionGrown ? 'RESET' : xIsScale ? (inViewSlot ? <span className="touchops__fit">RESET ZOOM</span> : 'RESET ZOOM') : 'RECALL'}</span></>
        : withKey(computing || stopping ? 'STOP' : regionActive && regionGrown ? 'RESET' : xIsScale ? say('RESET ZOOM', plain) : say('RECALL', plain), 'X')}
      {/* Its key boxed, as MAIN prints keys (terrain/TerrainKey.tsx), on VIEW's row with a mouse: X, RESET ZOOM or RECALL alike.
          RESET ZOOM sits on one line in RECALL's own room (styles.css .is-zoomreset), so the icon and the key never move. */}
      {viewDock && !walking && <Key desktop>X</Key>}
    </button>
  )

  // SCAN, VIEW's visor (owner, 2026-12-03: "SCAN UI is missing in VIEW", then "I still don't see scan controls": N was a
  // desktop's only way in; PROPOSAL-v2.1 "VIEW in the same slots": B becomes SCAN). It stands over the row's right end,
  // across from NUDGE, with a finger and with a mouse alike (VIEW's layout is MAIN's for every pointer, hud-style-3).
  // While on, SCAN's cube sits on the cursor, its height and SCAN button stand in the hotbar's band on the row's columns
  // (hud/ScanControls.tsx), the SCAN button under this visor, and Space scans; VIEW stays up.
  const scanVisor = viewFromMain ? (
    <button
      key="scan-visor"
      type="button"
      className={`scanvisor chamfered${scanning ? ' is-on' : ''}`}
      aria-pressed={scanning}
      title={scanning ? 'SCAN off: back to the cursor (N)' : 'SCAN: look for hidden things at the cursor (N)'}
      aria-label={scanning ? 'Scan is on. Press to turn it off' : 'Scan: look for hidden things at the cursor'}
      {...noCallout}
      onPointerDown={(e) => { e.preventDefault(); e.stopPropagation(); toggleScanVisor() }}
    >
      <ScanSearch size={16} strokeWidth={2} aria-hidden />
      <span className="scanvisor__word">SCAN</span>
      <Key desktop>N</Key>
    </button>
  ) : null

  // WALK's JUMP and DOWN (DOWN doubles as GRAVITY), on the right over the
  // commit block. Not while placing, nor off your head, where the pad stands
  // its direction keys down.
  // While the cards are up over MAIN they stay, beside the cards (owner, 2026-12-09: "in GO mode (main mode) we should
  // retain our move and jump controls"; styles.css "One placing layout" says where there is room).
  const sideKeys = walking && (!deploying || placingOverMain) && atHead ? pad : []
  // The ring stays out of the newcomer view until the tour reaches BUILD:
  // its slot holds a resting GO instead, so the slot never empties or moves.
  const ringShown = veil('pad.modes') !== ' nc-veiled'
  // Only HOP's: in VIEW, BUILD or SCAN the mode button is the way back to HOP, so it always shows.
  const ringButton = (m: PadMode): JSX.Element => ringShown || m !== 'hop' ? modeButton(m, true) : (
    <button key="commit" className={`touchops__commit${veil('pad.go')}${cham}`} disabled title="Move the cursor somewhere first">
      {withKey(say('COMMIT', plain), 'SPACE')}
    </button>
  )
  // The commit slot for the mode the pad is in: the ring's button, lit, or in
  // a mode not in the ring the dim way back (backMode).
  const ring = (m: PadMode): JSX.Element => (m === 'view' || m === 'scan') && viewFromMain ? (recallInViewSlot ? cancelButton(true) : viewOnButton) : visiting ? modeButton(backMode, false) : ringButton(m)

  return (
    <>
      <div ref={padRef} className={`touchpad touchpad--mode-${mode}${terrainOn ? ' touchpad--terrain' : ''}${atHead ? '' : ' touchpad--scale'}${viewDock ? ` touchpad--nudge${nudgeOpen && nudgeShown ? ' is-open' : ''}` : ''}`} role="group" aria-label={walking ? 'Walk' : 'Move cursor and change scale'}
        // NUDGE's pad: a press between its keys, or on a key's cut corner, lands on the nearest key (hud/padGap.ts).
        onPointerDown={viewDock && !walking ? pressNearestKey : undefined}>
        {/* The purple cube: the scale key taken to its end, 2^84, in one press.
            It changes the scale and nothing else, so whatever you are looking
            at stays what you are looking at, only seen from the top of the
            ladder. Viewing cyberspace itself is the CYBERSPACE button in the
            view menu, which is a different thing and stays where it is.
            On every pad, at your head or off it. */}
        {/* The planet at 2^52, the scale the view menu's EARTH
            button means, through the same function so the two can never
            drift: dataspace lined up, no viewed stop, the planet's centre.
            Beside the cube, which is the other one-press view. */}
        {/* Zoom only, like the cube beside it: it takes you to the scale the
            planet is legible at and leaves what you are looking at alone.
            It used to call viewEarth, which also re-targets the planet's
            centre, so pressing it while looking at a place threw the place
            away (arkinox, 2026-09-14). adjustScale takes a delta, so the
            delta is whatever gets this view to EARTH_SCALE_EXP. */}
        {/* WALK has no one-press zoom: the owner removed both (2026-11-01). */}
        {!walking && (
          <>
            {/* Region (lucide scan): picks a speakeasy region, VIEW only, left
                of the globe. On turns region mode on and opens the REGION chip
                (store/useRegion.ts, hud/RegionChip.tsx). The pin cell is its
                own: REMOVE PIN is gone with the cross marker (arkinox, 2026-11-11).
                On a /C/ region link's view it starts on the link's region
                (useRegion toggleRegion; owner, 2026-11-13). */}
            {viewing && !building && !scanning && (
              <button
                className={`touchpad__key touchpad__key--region${plated ? ' chamfered' : ''}${regionActive ? ' is-on' : ''}${veil('pad.jumps')}`}
                title="Region: pick a region for a private speakeasy"
                aria-label="Region selector"
                aria-pressed={regionActive}
                {...noCallout}
                onPointerDown={(e) => { e.preventDefault(); e.stopPropagation(); toggleRegion() }}
              >
                <Scan size={16} strokeWidth={2.25} aria-hidden />
              </button>
            )}
            <button className={`touchpad__key touchpad__key--earth${plated ? ' chamfered' : ''}${veil('pad.jumps')}`} title="Zoom to Earth's scale (2^52)" aria-label="Zoom to 2^52" {...noCallout} onPointerDown={(e) => { e.preventDefault(); e.stopPropagation(); const s = useCyberspace.getState(); s.adjustScale(EARTH_SCALE_EXP - s.scaleExp) }}>
              <Globe size={16} strokeWidth={2.25} aria-hidden />
            </button>
            <button className={`touchpad__key touchpad__key--cube${plated ? ' chamfered' : ''}${veil('pad.jumps')}`} title="Zoom all the way out (2^84)" aria-label="Zoom out to 2^84" {...noCallout} onPointerDown={(e) => { e.preventDefault(); e.stopPropagation(); useCyberspace.getState().adjustScale(MAX_SCALE_EXP) }}>
              <Box size={16} strokeWidth={2.25} aria-hidden />
            </button>
          </>
        )}
        {/* WALK's left: the stick's resting place, or W A S D with a mouse or keys (hud/WalkStick.tsx). */}
        {walking && atHead && <span className={`walkstick-slot${veil('pad.arrows')}`}>{seated ? (hoverSeat ? <HoverSteerPad finger={finger} rgb={racerRgb} /> : racerSeat ? <RacerSteerPad finger={finger} rgb={racerRgb} /> : <><ShipThrottle finger={finger} terrain={terrainOn} />{finger && <ShipRefuel />}</>) : <WalkStickHome finger={finger} held={stickHeld} terrain={terrainOn} />}</span>}
        {!walking && pad.map(padKey)}
        {/* The hub doubles as the scale readout and its reset: a tap returns
            to 2^0, the finest scale. Hiding the pad lives on the canvas tap,
            where it always also lived, so nothing is lost to the reset.
            Not in WALK, where JUMP has its cell (walkPad). */}
        {!walking && <button
          className={`touchpad__hub${plated ? ' chamfered' : ''}${veil('pad.zoom')}`}
          aria-label={`Scale 2^${scaleExp}. Tap to reset scale to 2^0.`}
          title={xOnHub ? 'Reset scale to 2^0 (X)' : 'Reset scale to 2^0'}
          aria-keyshortcuts={xOnHub ? 'X' : undefined}
          {...noCallout}
          onPointerDown={(e) => { e.preventDefault(); e.stopPropagation(); resetScale() }}
        >2^{scaleExp}{xOnHub && <span className="touchpad__keyhint" aria-hidden>X</span>}</button>}
      </div>

      {/* The stick's zone: the lower left, under every button, a finger's only (hud/WalkStick.tsx). With the menu
          open on a wide screen it works too (owner, 2026-11-29: "the move joystick doesnt work with the menu open"),
          kept to the scene between the panels (styles.css .walkstick); on a phone the open menu hides the pad and this. */}
      {walking && atHead && finger && !seated && <WalkStickZone terrain={terrainOn} onHeld={setStickHeld} veil={veil('pad.arrows')} onLand={backToLatest} />}

      {/* WALK's right: JUMP and DOWN, round, on a thumb's arc (owner, 2026-11-28), where they always stood. GRAVITY is
          DOWN's other face now (owner, 2026-12-03: store/downGravity.ts), so the chip that stood under them is gone and
          they keep their places. */}
      {/* A racer's cluster on every device (hud/RacerPads.tsx): its own throttle lever on the right, LOOK inboard of it, a
          craft's own middle control over LOOK; JUMP (the walkside's) inboard of LOOK. */}
      {walking && atHead && racerSeat && <RacerSpeedSlot rgb={racerRgb}><ShipThrottle finger={finger} terrain={terrainOn} racer /></RacerSpeedSlot>}
      {walking && atHead && racerSeat && <RacerLook rgb={racerRgb} />}
      {walking && atHead && racerSeat && <RacerMiddle kind={seatKind} rgb={racerRgb} />}
      {/* A hovercraft's (hud/HoverPads.tsx): DRIVE on the right where the Hornet's lever stands, its own control (AUTO
          AIRBRAKE) right under it, and the shared LOOK in the compass's place. */}
      {walking && atHead && hoverSeat && <HoverDrivePad finger={finger} rgb={racerRgb} />}
      {walking && atHead && hoverSeat && <RacerLook rgb={racerRgb} />}
      {walking && atHead && hoverSeat && <HoverUnder kind={seatKind} rgb={racerRgb} />}
      {/* A vehicle's way out at the bottom's middle, with the hotbar gone (hud/VehicleHud.tsx). */}
      {walking && atHead && groundSeat && <VehicleRow />}
      {/* No JUMP in a hovercraft's seat (lib/ships/undertow/tune.ts jump), nor ACCEL: DRIVE is both. */}
      {walking && !(hoverSeat && HOVER.jump === false) && (
        <div ref={sideGuard} className={`walkside${racerSeat ? ' walkside--racer vslot-under' : ''}`} data-ship-keys={keyStyle ? '' : undefined} style={keyStyle as CSSProperties | undefined} role="group" aria-label="Jump and down">
          {sideKeys.map(padKey)}
        </div>
      )}

      {/* VIEW with a finger: MENU and CHAT's plates in the bottom row, as MAIN draws them (terrain/TerrainDock.tsx), and
          NUDGE over the row's left end, which opens the pad above it (see the file's head). */}
      {viewDock && (
        <div ref={viewRowGuard} className={`terraindock terraindock--touch terraindock--view${cardsUp ? ' terraindock--placing' : ''}`}>
          <span className={`terraindock__plate terraindock__plate--menu chamfered${veil('menu')}`} aria-hidden />
          <span className="terraindock__plate terraindock__plate--chat chamfered" aria-hidden />
          <span className="terraindock__plate terraindock__plate--star chamfered" aria-hidden />
          {/* MAIN's BAG (I), in MAIN's column 7, while VIEW's hotbar is up (owner, 2026-12-05: "view mode needs the bag
              button too"); RECALL in column 5, where MAIN's STOP stands; the pinned blueprint in column 6. */}
          {/* The pinned blueprint (`) just left of BAG, as in MAIN's row, while one is pinned (terrain/TerrainDock.tsx). */}
          {viewBag && <DockPinned />}
          {viewBag && <DockBag />}
        </div>
      )}
      {/* The star in column 3 at all times, as MAIN's row has it (no slot that comes and goes). Off your avatar the
          bottom star (hud/StarChip.tsx, SAVE THIS COORD for the spot) stands in its place instead. */}
      {viewDock && <ViewStar />}
      {nudgeShown && (
        <button
          type="button"
          className={`nudgebtn chamfered${nudgeOpen ? ' is-on' : ''}${veil('pad.arrows')}`}
          aria-pressed={nudgeOpen}
          aria-expanded={nudgeOpen}
          title={nudgeOpen ? 'Shut the cursor arrows (Z)' : 'Nudge the cursor: the six arrows and the step (Z)'}
          aria-label={nudgeOpen ? 'Shut the cursor arrows' : 'Nudge the cursor'}
          aria-keyshortcuts="Z"
          {...noCallout}
          onPointerDown={(e) => { e.preventDefault(); e.stopPropagation(); nudgePressId.current = e.pointerId; toggleNudge() }}
          // A click of its own (a keyboard, TalkBack, Switch Access) toggles too; the click a press ends in, however long
          // the press was held, does nothing: same pointer, or any pointer's click (nudgeOwnClick).
          onClick={(e) => { if (!nudgeOwnClick(nudgePressId.current, e.nativeEvent as { pointerId?: number }, e.detail)) toggleNudge(); nudgePressId.current = null }}
        >
          <Move size={16} strokeWidth={2} aria-hidden />
          <span className="nudgebtn__word">NUDGE</span>
          {/* Its key, Z, boxed as every key on the row (owner, 2026-12-10). W A S D fly the camera with it shut (W and S
              printed on the fly buttons); open, the six arrows print the keys that always step them. */}
          <Key desktop>Z</Key>
        </button>
      )}

      {/* SCAN, VIEW's visor (owner, 2026-12-03: "SCAN UI is missing in VIEW"; PROPOSAL-v2.1 "VIEW in the same slots": B
          becomes SCAN): on and off over the row's right end, across from NUDGE. While on, SCAN's cube sits on the cursor,
          its height and SCAN button stand in the hotbar's band under it (hud/ScanControls.tsx) and Space scans; VIEW stays up. With a
          mouse too: VIEW's layout is MAIN's for every pointer (hud-style-3). */}
      {nudgeShown && scanVisor}
      {/* ROUTE and HOP HERE at the top bar's right end (owner, 2026-12-07, items 18 and 19). */}
      {nudgeShown && routeButton}
      {hopButton}

      {opsUp && <div ref={opsRef} className={`touchops touchops--mode-${mode}${terrainOn ? ' touchops--terrain' : ''}${plain && !viewDock && !terrainOn ? ' touchops--plain' : ''}${viewDock ? ' touchops--viewdock' : ''}`}>
        {/* RECALL is RESET while a grown region is up (store/useRegion.ts): it
            returns the region to the size it had when region mode started.
            With the cursor on your avatar the slot is WALK, dim, and lit in
            WALK (arkinox, 2026-11-12): pressing it goes in, or back to the
            mode WALK came from. Keyed apart from RECALL and STOP, so only
            WALK's own dim to lit (and back) eases (.touchops__walk). */}
        {viewFromMain && !walking ? (
          // In a VIEW opened from MAIN, MAIN's STOP column holds STOP or RESET only, while there is one to press; RECALL
          // stands in VIEW's slot (recallInViewSlot), and HOP HERE on the top bar.
          stopInView ? cancelButton(false) : null
        ) : walkSlot && viewFromMain ? (
          // In a VIEW opened from MAIN the lit VIEW is the way back to TERRAIN: no second TERRAIN button beside it
          // (owner, 2026-12-03: "there's two terrain buttons... Those can be eliminated"). The slot stays, empty, and
          // holds RECALL while the cursor is off your avatar, which brings it home still in VIEW.
          null
        ) : walkSlot && second === 'walk' ? (
          <button
            key="walk"
            className={`touchops__cancel touchops__walk ${walking && !terrainOn ? 'is-on' : 'is-dim'}${veil('pad.recall')}${cham}`}
            aria-pressed={walking && !terrainOn}
            title={walking
              ? `Walking: every press is a step, proved behind you. Keys: W forward, S back, A and D sideways, Space jump, C down. Press to go back to ${MODE_WORD[backMode]} (X)`
              : walkHeld ? 'Place or cancel what is lined up first'
              : 'Walk: first person, every press a step'}
            aria-label={walking ? `Walking. Press to go back to ${MODE_WORD[backMode]}` : 'Walk: first person, every press a step'}
            disabled={walkHeld}
            {...noCallout}
            onPointerDown={(e) => { e.preventDefault(); e.stopPropagation(); if (walkHeld) return; pressSecond() }}
            {...modeKey('walk')}
          >WALK</button>
        ) : walkSlot && second !== null ? (
          // Another mode as the second button (MODES): the same slot, dim to
          // go in and lit to go back, in that mode's own color.
          <button
            key={`second-${second}`}
            className={`touchops__cancel touchops__second is-${second} ${inSecond ? 'is-on' : 'is-dim'}${veil('pad.recall')}${cham}`}
            aria-pressed={inSecond}
            title={inSecond ? `${MODE_TITLE[second]}. Press to go back to ${MODE_WORD[backMode]}`
              : walkHeld ? 'Place or cancel what is lined up first'
              : `${MODE_WORD[second]}: ${modeInfo(second).what}`}
            aria-label={inSecond ? `${MODE_WORD[second]}. Press to go back to ${MODE_WORD[backMode]}` : `${MODE_WORD[second]}: ${modeInfo(second).what}`}
            disabled={walkHeld}
            {...noCallout}
            onPointerDown={(e) => { e.preventDefault(); e.stopPropagation(); if (walkHeld) return; pressSecond() }}
            {...modeKey(second)}
          >{say(MODE_WORD[second], plain)}</button>
        ) : cancelButton(false)}
        {/* The mode switch, in the commit slot while there is nothing to
            commit: HOP to VIEW to BUILD to SCAN and back to HOP
            (store/padMode.ts, arkinox 2026-11-11 and 2026-11-14), lit, HOP as lit as COMMIT (2026-11-12). In
            WALK it names the mode WALK came from, dim, and goes back to it.
            VIEW (arkinox, 2026-10-10) is a free view from your head, the pad
            moving the cursor to look around without planning a hop; BUILD
            (2026-11-02 in the ring) places things and never moves you. Keyed
            by the mode it names, so only its own dim to lit eases. */}
        {terrainOn ? ring('terrain')
          : walking ? ring('walk')
          : buildMode ? ring('build')
          : viewing && scanning ? ring('scan')
          : viewing ? ring('view')
          // Past the tour there is no one-tap COMMIT (review of #1093): the hop is HOP HERE's hold in VIEW.
          : (!deploying && !computing && (!armed || modes === MAIN_VIEW_MODES)) ? ring('hop')
          : (
        <button
          key="commit"
          className={`touchops__commit ${deploying ? 'is-armed' : computing ? 'is-busy' : tooFar ? 'is-too-far' : offload ? 'is-offload' : armed ? 'is-armed' : ''}${veil('pad.go')}${cham}`}
          disabled={(!deploying && !armed && !computing) || tooFar || (deploying && (selecting ? selfLoop : placedHere))}
          title={deploying && selecting ? (selfLoop ? 'Move the cursor off the portal to pick where it leads' : 'Lead the portal here') : deploying ? (placedHere ? 'The last one stands here. Move to place another' : 'Place shard here') : tooFar ? 'Higher than anyone computes: bring the cursor nearer, or ride hyperspace' : offload ? 'This step needs HOSAKA: see the offer (Space)' : action === 'hop-to-boundary' ? 'Hop to the boundary on the way (Space)' : action === 'sidestep' ? 'Sidestep one gibson through the boundary (Space)' : 'Commit hop (Space)'}
          {...noCallout}
          onPointerDown={(e) => {
            e.preventDefault(); e.stopPropagation()
            // Just switched into HOP with the cursor kept off your avatar: a
            // second tap meant for the mode button is not a commit (padMode commitSettling).
            if (!deploying && commitSettling()) return
            if (deploying) void useShards.getState().deploy()
            else if (offload && next && useOffer.getState().requestedFor !== next.cursorKey) useOffer.getState().request(next.cursorKey)
            else useCyberspace.getState().commit()
          }}
        >
          {deploying ? (selecting ? 'CONFIRM' : placedHere ? 'PLACED' : 'PLACE') : computing ? busyLabel(proof) : withKey(say(action ? ACTION_LABEL[action] : 'COMMIT', plain), 'SPACE')}
        </button>
        )}
      </div>}

    </>
  )
}

/**
 * VIEW's star, MAIN's star's rule (terrain/TerrainDock.tsx DockStar; one rule for every star, terrain/savedHere.ts):
 * SAVED open or shut, as T, on the tab for where you are; gold only while the chunk or the spot there is saved.
 */
export function ViewStar(): JSX.Element {
  const open = useSavedChunksUi((s) => s.open)
  const { saved } = useHereSaved()
  return (
    <button
      type="button"
      className={`viewstar${open ? ' is-on' : ''}${saved ? ' is-saved' : ''}`}
      aria-pressed={open}
      title={saved ? 'Saved: where you are is saved. Saved chunks and places (T)' : 'Saved chunks and places (T)'}
      aria-label={saved ? 'Saved, where you are is saved (T)' : 'Saved (T)'}
      {...noCallout}
      onClick={(e) => { e.currentTarget.blur(); toggleSavedChunks() }}
    >
      <Star size={18} strokeWidth={2} fill={saved ? 'currentColor' : 'none'} aria-hidden />
      <Key desktop>T</Key>
    </button>
  )
}
