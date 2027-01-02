/**
 * useKeyboard.ts - the whole control scheme.
 *
 * Movement keys drive the *cursor*, expressed in screen directions and
 * resolved to world axes through the current view, so W is always "away from
 * you" in any of the 24 axis-aligned orientations. Nothing costs a proof
 * until HOP HERE commits the hop (past the tour Space held in VIEW, or Shift+Space at once; on the teaching list Enter
 * held, or Shift+Enter).
 *
 * The keys past the tour (owner, 2026-12-15: "F should be smash. C should be down. R - unmapped. Enter should be
 * Chat. Instead of Enter for HOP, hold SPACE to HOP in VIEW mode ... SPACE should still do up in GO mode"):
 * - MAIN (GO): WALK's W A S D, Space up, C down (a quick double C switches GRAVITY, as F's did from 2026-12-12),
 *   F held is SMASH (terrain/TerrainView.tsx, heard first), R does nothing, Enter opens the CHAT.
 * - VIEW: W A S D fly, R up, F and C down (with a shard lined up each steps it a cell the same way), the arrows step the cursor,
 *   with NUDGE open W S A D step it up, down, left and right, R and F into the screen and out of it (NUDGE_STEPS),
 *   Space held is HOP HERE (Shift+Space at once), Enter opens the CHAT.
 * The teaching list keeps its own: Enter held is HOP HERE and Space flies forward in VIEW, R and F are FAR and NEAR
 * off WALK, C is the black sun's view, and SMASH is F there too.
 *
 * WALK has its own keys, first-person style (lib/walkKeys.ts): W forward,
 * S back, A and D sideways, Space up, C down, every press a step, up and down as you see the world. On the
 * teaching list R and F are up and down too, but on its TERRAIN steps F is SMASH; past the tour R and F are no WALK
 * keys (walkStep).
 * W or S with A or D held steps diagonally, 45 degrees to that side. Shift
 * held runs (store/walkHold.ts setRunKey; owner, 2026-12-01: "remap SHIFT so
 * that it actually makes you run. SHIFT's current function of re-orienting
 * the world doesn't need a keyboard shortcut"), in WALK and TERRAIN alike,
 * GRAVITY on or off. Shift with W A S D no longer turns the world 90 degrees
 * in any mode: the arrow keys do in the tour's HOP, VIEW and SCAN only, never in BUILD, WALK or TERRAIN
 * (lib/rotateKeys.ts), and the compass's ROT arrows (hud/ViewMenu.tsx) everywhere. A held
 * key walks from the press on (store/walkHold.ts): the keyboard's own
 * repeats, which came after a pause, are ignored. They are answered before anything else, so in WALK Space never
 * commits, scrolls or presses a focused button. Z switches WALK's GRAVITY
 * (store/useWalk.ts); the workshop bench's own Z (undo) is never reached
 * from here, since nothing of WALK's is answered with the workshop open.
 *
 * BUILD's Z turns what is lined up a quarter about Y (store/buildTurnKey.ts).
 * The arrow keys turn the view 90 degrees where nothing else owns them (the
 * teaching list's modes), but not in its BUILD, WALK or TERRAIN (MAIN's look
 * back along the chain included) or with a deploy lined up; in VIEW past the
 * tour they step the cursor on screen, Shift held or not. Past the tour Shift
 * has no meaning in VIEW (owner, 2026-12-04): W A S D with Shift are W A S D,
 * the arrows with Shift are the arrows,
 * the deploy bar pages with PageUp and PageDown and picks with - and =
 * (hud/deploy/DeployCards.tsx), and Shift+Space is HOP HERE at once (Shift+Enter on the teaching list).
 */

import { escapeSeatMenu } from '../store/useSeatWeapon'
import { rideUnderWay } from '../store/rideRun'
import { rideScreenOn } from '../store/rideScreen'
import { recentreView } from '../hud/RecentreButton'
import { useEffect } from 'react'
import { escapeTop, modalUp } from './useEscape'
import { escFreedMouse, mouseInUse, mouseLocked } from './useMouseLock'
import { hopLinedUp, useCyberspace, shownProof, ownStand, samePosition, shownPlan } from '../store/useCyberspace'
import { closeScrubber, useHyperspace } from '../store/useHyperspace'
import { useTv } from '../store/useTv'
import { useWorkshop } from '../store/useWorkshop'
import { useGame } from '../store/useGame'
import { useDemo } from '../store/useDemo'
import { placingChest, useShards } from '../store/useShards'
import { stepChain, useBuilder, walkChain } from '../store/useBuilder'
import { useChat } from '../store/useChat'
import { nextAction, useOffer } from '../store/useOffer'
import { moveDirection, type MoveName } from '../lib/moves'
import { ARROW_OWNERS, ROTATE_ARROWS, inScroller } from '../lib/rotateKeys'
import { stepBuild } from '../store/buildStep'
import { turnByKey } from '../store/buildTurnKey'
import { useWalk } from '../store/useWalk'
import { viewVerticalKey, walkHeldDir, walkMove, type WalkKeyEvent } from '../lib/walkKeys'
import { otherPadPress, pressDown, pressDownUnderGravity } from '../store/downGravity'
import { mossLetGo } from '../store/mossCaught'
import { holdEnd, holdReleaseAll, holdStart, setRunKey } from '../store/walkHold'
import { addWalkInputCloser, setWalkMenuCovering, walkInputOpen, walkMenuCovering } from '../store/walkInput'
import { allStop, gravityChoice, holdAccel, holdBurn, holdReverse, useShip, shipParked, shipKeysReleased, throttleDown, throttleHeld, throttleUp, throttleUpLet } from '../store/useShip'
import { refuel, useFuelPlate } from '../store/shipFuel'
import { hoverKeys } from '../lib/ships/undertow/hover'
import { heightIn, hoverJumps } from '../lib/ships/hover/technique'
import { HOVER } from '../lib/ships/hover/profile'
import { AUTO_AIRBRAKE_CODE, toggleAutoAirbrake } from '../store/autoAirbrake'
import { canFly, stopFlyHere, useViewFly, type FlyDir } from '../lib/viewFly'
import { useRegion } from '../store/useRegion'
import { buildToScan, currentPadMode, hotkeyMode, inRing, leaveWalk, MODE_HOTKEYS, viewToAvatar } from '../store/padMode'
import { toggleMenuOpen } from './useMenuOpen'
import { scanBuying, scanSpace, useScan } from '../store/useScan'
import { useTerrain } from '../store/useTerrain'
import { backToLatest, inMainHistory } from '../store/mainHistory'
import { enterTerrainMode } from '../store/padMode'
import { toggleScanVisor, viewKey } from '../store/viewToggle'
import { buildKey } from '../terrain/openBag'
import { savedByKey } from '../terrain/savedActs'
import { customModesApply } from '../store/modeOrder'
import { revealedNow } from '../newcomer/useNewcomer'
import { commitHopHoldNow, liftHopHold, pressHopHold, useHopHold } from '../store/hopHold'
import { chipsFoldOffered, toggleChipsFolded } from '../store/chipsFold'
import { showRoomHere } from '../store/useRoomOutline'
import { toggleNudge, useNudge } from '../store/nudge'
import { VIEW_ARROW_KEYS } from './viewArrows'
import { resetScale, xResetsScale } from '../store/nudgeReset'
import { viewDockNow } from './useViewTouch'
import { toggleRoutePlan } from '../store/routePlan'
import { isShardOfferKey } from '../hud/shardOffer'
import { openOfferedByKey } from '../hud/blueprintUnlockKey'

// Cyberspace TV is watching only: WALK's input is closed while it is on (store/walkInput.ts).
addWalkInputCloser(() => useTv.getState().on)

const MOVE_KEYS: Record<string, MoveName> = {
  KeyW: 'up',
  KeyS: 'down',
  KeyA: 'left',
  KeyD: 'right',
  KeyR: 'away',
  KeyF: 'toward',
}

/** What the pointer last pressed: a press inside a panel that scrolls leaves the arrows to it (lib/rotateKeys.ts inScroller). */
let lastPress: Element | null = null

/** The controls that keep their own Space and Enter when focused (a press of the control), but see below. */
const CONTROLS = 'button, a[href], select, summary, [role="switch"], [role="checkbox"], [role="button"], [role="menuitem"], [role="tab"]'

/**
 * The control the pointer last pressed, so focused by a click: it keeps no Enter past the tour, which opens the CHAT
 * (review of #1297: a clicked CHAT chip or panel title held the focus and ate the Enter). A control reached from the
 * keyboard (Tab) keeps its Enter: Tab forgets this one.
 */
let clickFocused: Element | null = null
const notePress = (e: Event): void => {
  const t = e.target as Element | null
  lastPress = t && typeof t.closest === 'function' ? t : null
  clickFocused = lastPress?.closest(CONTROLS) ?? null
}

/**
 * A Space that went down outside any field is still held (a hop's hold, a walk's up): if the focus lands in a field
 * meanwhile (Enter opening the CHAT with the caret in its line), its repeats would type spaces there, so they are
 * swallowed until it comes up (review of #1297).
 */
let spaceHeldOutside = false

/**
 * Whether the menu covers the scene (a phone with the panels open). The
 * on-screen pad and scene taps already step aside then; the keys follow
 * (arkinox, 2026-10-01: "turn off the cyberspace controls while the menu is
 * open"). Set by App, which knows; Escape still works.
 */
export function setMenuCovering(covering: boolean): void {
  setWalkMenuCovering(covering)
}

/**
 * Escape closes one thing: the topmost modal, else the menu, else the most
 * recent chip (useEscape; arkinox, 2026-10-01). It no longer resets the view
 * to top down when nothing is open: that mapping predated the menu and the
 * chips, and was not useful (arkinox, 2026-10-01). TOP in the view menu still
 * does it. An Escape something else already handled (preventDefault) is left
 * alone. True when the key was Escape.
 */
export function escapeKey(event: Pick<KeyboardEvent, 'code' | 'defaultPrevented' | 'metaKey' | 'ctrlKey' | 'altKey' | 'preventDefault'>): boolean {
  if (event.code !== 'Escape') return false
  if (event.defaultPrevented || event.metaKey || event.ctrlKey || event.altKey) return true
  event.preventDefault()
  // The Esc that frees a captured mouse (hooks/useMouseLock.ts) only frees it: nothing closes with it.
  if (mouseLocked() || escFreedMouse()) return true
  escapeTop()
  return true
}

/**
 * The Enter that opened the CHAT with the caret in its line is still down (hooks/useKeyboard.ts, its Enter): its
 * repeats are swallowed until it comes up, or the window loses the focus (no keyup comes then), so none of them sends
 * the line. It was C's until C became down (owner, 2026-12-15).
 */
let chatByEnter = false
const forgetChatByEnter = (): void => { chatByEnter = false; spaceHeldOutside = false }

/** Whether a key event is Enter (either Enter key). */
const isEnter = (event: Pick<KeyboardEvent, 'code' | 'key'>): boolean => event.key === 'Enter' || event.code === 'Enter' || event.code === 'NumpadEnter'

/**
 * The key now holding HOP HERE ('Space' past the tour, 'Enter' on the teaching list), or null: its keyup lets the hold
 * go, and no other key's does.
 */
let hopKey: 'Space' | 'Enter' | null = null

/** Whether `code` is either Shift key. */
const isShift = (code: string): boolean => code === 'ShiftLeft' || code === 'ShiftRight'

/**
 * Past the tour R and F are no WALK keys (owner, 2026-12-15: "F should be smash. C should be down. R - unmapped."): F
 * is SMASH (terrain/TerrainView.tsx, heard first) and R does nothing; Space is up and C down. On the teaching list they
 * stay up and down, except F wherever TERRAIN is on (its tour steps): there TERRAIN hears F first, as SMASH, and it
 * never reaches WALK.
 */
const MAIN_NOT_WALK: ReadonlySet<string> = new Set(['KeyR', 'KeyF'])

/** The WALK step a keydown asks for here, or null (lib/walkKeys.ts walkMove, less R and F past the tour). */
function walkStep(event: WalkKeyEvent): MoveName | null {
  if (MAIN_NOT_WALK.has(event.code) && customModesApply()) return null
  return walkMove(event)
}

/**
 * WALK's own keys (lib/walkKeys.ts), answered before anything else: true
 * when the key was one of them. Only while walking, with the scene not
 * covered and the workshop shut, so the bench keeps its own Z (undo).
 * Shift is the run (store/walkHold.ts setRunKey), read from every key
 * going down, so a Shift let go unheard (a lost keyup) ends at the next key.
 */
export function walkKeyDown(event: Pick<KeyboardEvent, 'code' | 'ctrlKey' | 'shiftKey' | 'altKey' | 'metaKey' | 'preventDefault'> & { repeat?: boolean }): boolean {
  if (walkMenuCovering() || useWorkshop.getState().open || useGame.getState().session) return false
  // Looking back along your chain from MAIN (store/mainHistory.ts): WALK's keys come back to the latest, and only that.
  // The next press walks, from your head.
  if (inMainHistory()) {
    const plainZ = event.code === 'KeyZ' && !event.ctrlKey && !event.metaKey && !event.altKey && !event.shiftKey
    if (!walkStep(event) && event.code !== 'Space' && !plainZ) return false
    event.preventDefault()
    if (!event.repeat) backToLatest()
    return true
  }
  if (!useCyberspace.getState().walking) return false
  // In a ship (store/useShip.ts) W and S are the throttle, a step a press, and Shift is the afterburner while held;
  // S held at a standstill is back thrust. A and D, Space and C are the thrusters, as WALK's own keys below.
  if (useShip.getState().seated && !event.ctrlKey && !event.metaKey && !event.altKey) {
    setRunKey(false)
    // A ground vehicle (lib/ships/ground/ride.ts; the Cyber Hornet): Shift and C are ACCEL while held, in the
    // afterburner's and DOWN's places; Z is nothing, its GRAVITY being the seat's. A and D steer (WALK's side holds,
    // store/useShip.ts groundFrame), and Space is the walk's own jump.
    if (useShip.getState().seated?.ground) {
      // APSIS (lib/ships/hover/technique.ts FLOAT HEIGHT): Space raises its float and C lowers it while held (owner,
      // 2027-01-01), before C's ACCEL and Space's jump.
      if (useShip.getState().seated?.ground?.hover && HOVER.height && (event.code === 'Space' || event.code === 'KeyC')) {
        event.preventDefault()
        if (walkInputOpen(true)) { if (event.code === 'Space') heightIn.up = true; else heightIn.down = true }
        return true
      }
      if (isShift(event.code) || event.code === 'KeyC') { event.preventDefault(); if (!event.repeat && walkInputOpen(true)) holdAccel(true); return true }
      if (event.code === 'KeyZ') { event.preventDefault(); return true }
      // AUTO AIRBRAKE's switch (store/autoAirbrake.ts AUTO_AIRBRAKE_CODE): H flips it, as a click on it does, kept the same.
      if (event.code === AUTO_AIRBRAKE_CODE && useShip.getState().seated?.ground?.hover) {
        event.preventDefault()
        if (!event.repeat && walkInputOpen(true)) toggleAutoAirbrake()
        return true
      }
      // A hovercraft has no JUMP (its profile's jump, lib/ships/hover/technique.ts hoverJumps): Space does nothing in its seat, never the walk's own jump.
      if (event.code === 'Space' && useShip.getState().seated?.ground?.hover && !hoverJumps()) { event.preventDefault(); return true }
      // A hovercraft (UNDERTOW, lib/ships/undertow/hover.ts): Q and E are its left and right airbrakes while held, both the
      // full brake; S (or the down arrow) is both at once, the full brake, as DRIVE pulled down on a phone (owner,
      // 2027-01-01: "S on WASD does not deploy double air brake"). Never back thrust here.
      // W (or the up arrow) is its drive, held: as DRIVE pushed all the way up, no stages; let go, it coasts (owner,
      // 2027-01-01: "I guess the undertow does have stages on desktop... maybe it shouldn't though").
      const hoverKey = event.code === 'KeyQ' || event.code === 'KeyE' || event.code === 'KeyS' || event.code === 'ArrowDown' || event.code === 'KeyW' || event.code === 'ArrowUp'
      if (useShip.getState().seated?.ground?.hover && hoverKey) {
        event.preventDefault()
        if (walkInputOpen(true)) {
          if (event.code === 'KeyQ') hoverKeys.left = true
          else if (event.code === 'KeyE') hoverKeys.right = true
          else if (event.code === 'KeyW' || event.code === 'ArrowUp') hoverKeys.up = true
          else hoverKeys.both = true
        }
        return true
      }
    }
    if (isShift(event.code)) { event.preventDefault(); if (!event.repeat && walkInputOpen(true)) holdBurn(true); return true }
    const up = event.code === 'KeyW' || event.code === 'ArrowUp', down = event.code === 'KeyS' || event.code === 'ArrowDown'
    if (up || down) {
      event.preventDefault()
      if (!walkInputOpen(true)) return true
      // W's repeats while held: on a kind with an analog band a hold whose first press was missed begins; else nothing.
      if (event.repeat) { if (up) throttleHeld(); return true }
      // W on a kind with an analog band (lib/ships/analogThrottle.ts): a nudge up the band, easing on while held.
      if (up) throttleUp()
      else if (useShip.getState().step === 0) holdReverse(true)
      else throttleDown()
      return true
    }
    if (event.code === 'KeyX') { event.preventDefault(); if (!event.repeat) allStop(); return true }
    // R, which does nothing else in MAIN: a Glowcore into the tank of a ship that has one (hud/ShipRefuel.tsx). Never a held key's repeats.
    if (event.code === 'KeyR' && useFuelPlate.getState().on && !shipParked()) { event.preventDefault(); if (!event.repeat && walkInputOpen(true)) void refuel(); return true }
  }
  // Not with Cmd: that lets everything go (walkMetaRelease), the run too. Never in a ship: it has no run.
  if (!event.metaKey && !useShip.getState().seated) setRunKey(event.shiftKey || isShift(event.code))
  // Shift itself: the run, and nothing else (never VIEW's fly back or a turn of the view).
  if (isShift(event.code)) { event.preventDefault(); return true }
  const step = walkStep(event)
  if (step) {
    event.preventDefault()
    // C past the tour, DOWN's double press on the keyboard (store/downGravity.ts, as the pad's DOWN; owner, 2026-12-12,
    // on F; C is down since 2026-12-15, and the double press went with it): gravity off, C steps down and a quick
    // second C turns gravity on instead of stepping; gravity on, a quick double C turns it off. A single C under
    // gravity steps nothing, as down never does there; held just before landing on a bounce it still absorbs it
    // (store/useWalk.ts (E)).
    if (event.code === 'KeyC' && customModesApply() && !event.repeat) {
      if (useWalk.getState().gravity ? pressDownUnderGravity() : pressDown() === 'gravity') return true
    } else if (event.code === 'Space' && !event.repeat) otherPadPress()
    // Held, the key walks from the press on (store/walkHold.ts), so the
    // keyboard's repeats, which begin after a pause, add nothing. With the
    // input closed (a modal up) the key is still WALK's, and holds nothing.
    // Space and C (and on the teaching list R and F) go up and down as you see the world (lib/walkKeys.ts).
    if (!event.repeat) holdStart(`key:${event.code}`, walkHeldDir(step, viewVerticalKey(event.code)))
    return true
  }
  // Space is WALK's up even when it is not a step (a modifier held):
  // never a commit, a scroll or a press of whatever has focus.
  if (event.code === 'Space') { event.preventDefault(); return true }
  // GRAVITY on or off, running or not. A modifier makes it something else
  // (Ctrl+Z); a held Z switches it once, not once per repeat.
  if (event.code === 'KeyZ' && !event.ctrlKey && !event.metaKey && !event.altKey) {
    event.preventDefault()
    if (event.repeat) return true
    // Z breaks a C double press, as Space does: C, Z, C is two Cs apart, never a second gravity switch.
    otherPadPress()
    // Caught by Mossweave, Z lets go and gravity stays on, as a tap on CAUGHT (store/mossCaught.ts).
    if (mossLetGo()) return true
    const walk = useWalk.getState()
    // In a ship gravity is held off, so the switch turns the choice kept for getting out (store/useShip.ts).
    walk.setGravity(!gravityChoice())
    return true
  }
  return false
}

/**
 * A key let go: it stops walking, and is no longer held into a diagonal
 * (store/walkHold.ts). Shift let go, or any key let go without Shift held,
 * ends the run.
 */
export function walkKeyUp(code: string, shiftKey = false): void {
  if (code === 'KeyQ') hoverKeys.left = false
  if (code === 'KeyE') hoverKeys.right = false
  if (code === 'KeyS' || code === 'ArrowDown') hoverKeys.both = false
  if (code === 'KeyW' || code === 'ArrowUp') hoverKeys.up = false
  if (code === 'Space') heightIn.up = false
  if (code === 'KeyC') heightIn.down = false
  if (useShip.getState().seated) {
    if (isShift(code)) holdBurn(false)
    if (isShift(code) || code === 'KeyC') holdAccel(false)
    if (code === 'KeyS' || code === 'ArrowDown') holdReverse(false)
    if (code === 'KeyW' || code === 'ArrowUp') throttleUpLet()
  }
  holdEnd(`key:${code}`)
  if (isShift(code) || !shiftKey) setRunKey(false)
}

/**
 * Everything held let go, keys and pad alike: the window lost focus or the
 * page was hidden, so no keyup or pointerup will come for what was held.
 */
export function walkKeysReleased(): void {
  holdReleaseAll()
  // A ship's keys too: W's hold, the afterburner and back thrust (round 9: a throttle left stuck after the keys came up unheard).
  shipKeysReleased()
}

/**
 * Meta (Cmd) down or up, or any key with it held: everything held is let go
 * (review of #651). macOS sends no keyup for a key let go while Cmd is down,
 * so W held through Cmd+Tab would otherwise walk on forever. True when it let go.
 */
export function walkMetaRelease(event: Pick<KeyboardEvent, 'code' | 'metaKey'> & { key?: string }): boolean {
  if (!(event.metaKey || event.code === 'MetaLeft' || event.code === 'MetaRight' || event.key === 'Meta')) return false
  holdReleaseAll()
  shipKeysReleased()
  // VIEW's held flying keys too (review of #1118, 1): W held through Cmd would fly on forever.
  clearFlyKeys()
  return true
}

/** The page hidden: no keyup or pointerup will come for what was held. */
function pageHidden(): void {
  if (typeof document !== 'undefined' && document.hidden) { holdReleaseAll(); shipKeysReleased(); clearFlyKeys(); hopKey = null; liftHopHold('key') }
}

/**
 * X in WALK: stop the steps still to prove (a fall still in the air is some),
 * or with none, back to the mode WALK came from (padMode `leaveWalk`).
 * Riding, X cancels the ride: back where you got on, nothing of it
 * published, the steps that brought you there still landing (useWalk
 * stopPressed). When
 * MODES puts WALK in the mode button's ring (store/modeOrder.ts), WALK came
 * from nowhere to go back to: X stops, and otherwise stays in WALK, as RECALL
 * at home stays in its mode.
 */
export function walkCancel(): void {
  const walk = useWalk.getState()
  // Mid-ride, STOP cancels the ride: back on the boarding spot (useWalk stopPressed).
  if (walk.behind > 0 || walk.open !== null || walk.falling || walk.riding || useCyberspace.getState().proof.status === 'computing') walk.stopPressed()
  // With nothing to stop: on the teaching list back to HOP, its way out of WALK; past the tour there is no HOP to drop
  // into (owner, 2026-12-03: only MAIN and VIEW), so X stays where you are.
  else if (!customModesApply() && !inRing('walk')) leaveWalk()
}

/**
 * VIEW's flying keys past the tour (owner, 2026-12-04: "WASD should move the camera forward left backward right
 * respectively, and SPACE should move UP and C should move DOWN. This is identical to the MAIN mode movement"; R and F
 * up and down as Space and C, owner, 2026-12-11), and
 * what each steps what is lined up by while placing (placingInView): W FAR and S NEAR, R up and F down. With NUDGE open and
 * nothing lined up they step the cursor by NUDGE_STEPS instead.
 * Space is no flying key now: it holds HOP HERE (owner, 2026-12-15: "hold SPACE to HOP in VIEW mode because R/F
 * already do up/down so we don't need SPACE to do up in VIEW mode"), NUDGE open or shut.
 */
export const VIEW_FLY_KEYS: Readonly<Record<string, { axis: 'key' | 'strafe' | 'vert'; dir: 1 | -1; step: MoveName }>> = {
  KeyW: { axis: 'key', dir: 1, step: 'away' },
  KeyS: { axis: 'key', dir: -1, step: 'toward' },
  KeyA: { axis: 'strafe', dir: -1, step: 'left' },
  KeyD: { axis: 'strafe', dir: 1, step: 'right' },
  // R and F are screen-up and screen-down (owner, 2026-12-11: "R and F should do screen-UP and screen-DOWN just like
  // Space and C (respectively) in both modes, Go and View"; 2026-12-15: "R/F already do up/down"). C is down again
  // (owner, 2026-12-15: "C should be down"), as F.
  KeyR: { axis: 'vert', dir: 1, step: 'up' },
  KeyF: { axis: 'vert', dir: -1, step: 'down' },
  KeyC: { axis: 'vert', dir: -1, step: 'down' },
}

/**
 * What VIEW's flying keys step the cursor by with NUDGE open (owner, 2026-12-04: "if you open it, WASDC Space will move
 * 1 unit at a time instead of continuous"), each the pad's arrow that prints it (hud/cursorMoves.tsx VIEW_PAD_KEYS): W up,
 * S down, R into the screen (FAR) and F out of it (NEAR) (owner, 2026-12-20: "R should go into the screen, and F should
 * come out of the screen"), C down as S.
 */
export const NUDGE_STEPS: Readonly<Record<string, MoveName>> = {
  KeyW: 'up',
  KeyS: 'down',
  KeyA: 'left',
  KeyD: 'right',
  KeyR: 'away',
  KeyF: 'toward',
  KeyC: 'down',
}

export { VIEW_ARROW_KEYS }

/** The tour's Space (forward) or Shift (back) let go in VIEW: the fly that key drove stops, unless W or S holds it. */
export function tourFlyUp(dir: 1 | -1): void {
  const f = useViewFly.getState()
  if (f.key === dir && !flyHeld.has('KeyW') && !flyHeld.has('KeyS')) f.setKey(0)
}

/** VIEW's flying keys held now: held W and S together cancel, as A and D, R and F (F with C is still one down). */
const flyHeld = new Set<string>()
/**
 * Flying keys a switch stopped while they were down (NUDGE opened, SCAN turned on or off, VIEW left; review of #1118,
 * 5 and 6): their repeats neither fly nor step until they come up and are pressed again.
 */
const flyDead = new Set<string>()
/**
 * E went down as VIEW's zoom, and is held: its repeats zoom on. The E that pressed PLACE HERE (terrain/Hotbar.tsx, which
 * keeps that press from here) is still down as the cards come up, and its repeats must not zoom what it just lined up.
 */
let zoomInHeld = false
/** Space was VIEW's (HOP HERE's hold) on its way down: its keyup is no press of a focused button. */
let spaceTaken = false

/** The view's fly from the keys held (lib/viewFly.ts setKeys). */
function applyFlyKeys(): void {
  const sum = { key: 0, strafe: 0, vert: 0 }
  for (const code of flyHeld) { const k = VIEW_FLY_KEYS[code]; if (k) sum[k.axis] += k.dir }
  // C and F held together are one down, not two.
  useViewFly.getState().setKeys(Math.sign(sum.key) as FlyDir, Math.sign(sum.strafe) as FlyDir, Math.sign(sum.vert) as FlyDir)
}

/** A flying key let go in VIEW: its part of the fly stops; the others held keep theirs. */
export function flyKeyUp(code: string): void {
  flyDead.delete(code)
  stepHeld.delete(code)
  if (!flyHeld.delete(code)) return
  applyFlyKeys()
}

/**
 * Every held flying key let go with no keyup to come: Cmd on macOS, a lost focus, the page hidden, another identity
 * (review of #1118, 1). `dead`: the keys may still be down (a switch stopped them), so their repeats wait for a new press.
 */
export function clearFlyKeys(dead = false): void {
  if (dead) for (const code of flyHeld) flyDead.add(code)
  else { flyDead.clear(); stepHeld.clear() }
  flyHeld.clear()
  useViewFly.getState().setKeys(0, 0, 0)
}

/**
 * Whether VIEW's keys hold now: past the tour, a free view that flies (VIEW, SCAN's visor on it, a placing session in
 * it), not TV. A placing session is VIEW's, its keys too (review of #1118, 3): only the teaching list's BUILD moves
 * its build cursor with W A S D.
 */
export function viewKeysApply(): boolean {
  const b = useBuilder.getState()
  return customModesApply() && !useTv.getState().on && canFly(useCyberspace.getState(), b.active && !b.quiet)
}

/**
 * Whether a placement is lined up in VIEW's keys (the placing cards up in VIEW): W A S D, R, F and C move it, a STEP a
 * press as the cards' own NUDGE pad and the MOVE card's six arrows do, never the camera (owner, 2026-12-18: "when i'm trying to
 * place a shard in VIEW mode, my WASDRF moves the camera instead of the object in view flight mode"). Nothing lined up,
 * they fly again.
 */
export function placingInView(): boolean {
  return viewKeysApply() && shardLinedUp()
}

/**
 * A placement the keys step (placingInView): anything lined up, a portal's SELECT step included, where the same keys
 * step the endpoint the cursor picks (owner, 2026-12-18: "When you pick where a portal leads it should just have the
 * same controls as placing a shard or a portal in the first place. It should be consistent").
 */
function shardLinedUp(): boolean {
  return useShards.getState().pending !== null
}

/**
 * Stepping keys held now (NUDGE open, or a shard lined up): a switch while one is down (the shard placed or canceled)
 * makes it dead until it comes up, so a held key never turns from stepping to flying mid-hold.
 */
const stepHeld = new Set<string>()

/** The window lost focus: no keyup will come for a held flying key. */
function flyKeysReleased(): void {
  clearFlyKeys()
  zoomInHeld = false
  // A held Space's (or Enter's) hop: no keyup will come, so the hold ends with nothing sent, and the cursor stays where it
  // was left.
  hopKey = null
  liftHopHold('key')
}

/**
 * Stop VIEW's key fly on a switch while keys are down (review of #1118, 5 and 6): NUDGE opened or shut, SCAN on or
 * off, a shard lined up or done (placingInView), VIEW left (Tab to MAIN, Esc, a hop's mode change), another identity. Returns the unsubscribe.
 */
function watchFlySwitches(): () => void {
  const placing = shardLinedUp
  let last = { nudge: useNudge.getState().open, scan: useScan.getState().active, placing: placing(), who: useCyberspace.getState().identity.pubkey }
  const check = (): void => {
    const now = { nudge: useNudge.getState().open, scan: useScan.getState().active, placing: placing(), who: useCyberspace.getState().identity.pubkey }
    // A shard lining up (or done) switches the keys as NUDGE does (placingInView).
    const switched = now.nudge !== last.nudge || now.scan !== last.scan || now.placing !== last.placing
    const other = now.who !== last.who
    last = now
    // A stepping key held through a switch waits for its keyup (stepHeld).
    if (switched || other) { for (const code of stepHeld) flyDead.add(code); stepHeld.clear() }
    if (flyHeld.size === 0 && !other) return
    if (other) clearFlyKeys()
    else if (switched || !viewKeysApply()) clearFlyKeys(true)
  }
  const offs = [useNudge.subscribe(check), useScan.subscribe(check), useCyberspace.subscribe(check), useBuilder.subscribe(check), useTv.subscribe(check), useShards.subscribe(check)]
  return () => { for (const off of offs) off() }
}

/**
 * A modal dialog over the scene (the focus need not be in it): what keeps a lined-up shard's keys from moving it. Not
 * any role="dialog": the placing cards are one themselves (hud/DeployBar.tsx).
 */
function placingCovered(): boolean {
  if (typeof document === 'undefined' || typeof document.querySelector !== 'function') return false
  return document.querySelector('[aria-modal="true"]') !== null
}

/** Whether something covers VIEW's hop panel: a dialog or sheet over the scene, or NO HUD hiding the HUD. */
export function hopHoldCovered(): boolean {
  if (modalUp() || useTerrain.getState().sheet) return true
  if (typeof document === 'undefined' || typeof document.querySelector !== 'function') return false
  return document.querySelector('[aria-modal="true"], .app--nohud') !== null
}

export function useKeyboard(): void {
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      // Cmd swallows keyups on macOS: let go of every held walk first.
      walkMetaRelease(event)
      // The Enter that opened the CHAT with the caret in its line, still held: its repeats land in the line, which never
      // reaches the field check below in time, so they are kept from sending it until the Enter comes up (review of
      // #1278, when it was C). Its repeats only: a fresh Enter goes on as ever, so a keyup macOS never sent (Enter let go
      // with Cmd held) cannot eat the next Enter.
      if (isEnter(event) && event.repeat && chatByEnter) { event.preventDefault(); return }
      // Tab moves the focus by keyboard: the control it reaches keeps its Enter (clickFocused).
      if (event.code === 'Tab') clickFocused = null
      const inField = (() => {
        const t = event.target as HTMLElement | null
        return t?.tagName === 'INPUT' || t?.tagName === 'TEXTAREA' || t?.tagName === 'SELECT' || Boolean(t?.isContentEditable)
      })()
      // A Space held from outside a field, its repeats now landing in one: swallowed (spaceHeldOutside).
      if (event.code === 'Space') {
        if (event.repeat && spaceHeldOutside && inField) { event.preventDefault(); return }
        if (!event.repeat) spaceHeldOutside = !inField
      }
      // Escape closes the top layer even from a field: a modal that focuses
      // its own input (ITEM FEED's search, a chest's name, the login box)
      // otherwise could not be closed from the keyboard at all (pre-class
      // smoke test, 2026-10-16). A field that uses Escape itself (the chat
      // line's mention list) says so with preventDefault, and keeps it.
      // In a game nothing of cyberspace's is on screen, so Escape closes none of it out of sight.
      if (useGame.getState().session) return
      // An open seat menu (HARDPOINT's) folds first, and Esc does nothing else (store/useSeatWeapon.ts escapeSeatMenu).
      if (event.code === 'Escape' && !event.metaKey && !event.ctrlKey && !event.altKey && escapeSeatMenu()) { event.preventDefault(); return }
      if (escapeKey(event)) return
      // A key that needs its password (hud/KeyLock.tsx): no key moves or
      // commits behind the gate, to be signed all at once when it opens.
      if (useCyberspace.getState().keyLock) return
      // Cyberspace TV is watching only: no key moves, zooms or commits.
      if (useTv.getState().on) return
      // Typing into a field, or building on the bench: not ours.
      if (inField) return
      // WALK's keys first, so Space and the letters it takes over never reach
      // their HOP meanings below.
      if (walkKeyDown(event)) return
      // Let the browser keep its own shortcuts.
      if (event.metaKey || event.ctrlKey || event.altKey) return
      // M: the menu open or shut (owner, 2026-11-24), also while it covers
      // the scene, where it is the way to shut it; not over the workshop.
      if (event.code === 'KeyM' && !useWorkshop.getState().open) {
        event.preventDefault()
        if (!event.repeat) toggleMenuOpen()
        return
      }
      if (walkMenuCovering()) return
      // Space and Enter on a focused control press that control. Space is
      // COMMIT here, a proof and possibly a paid one, so a Space meant for a
      // focused switch, checkbox or button used to try to move instead
      // (found adding the trail switch, arkinox 2026-10-01). Other keys keep
      // their shortcuts with a control focused.
      // VIEW's Space is HOP HERE's hold past the tour (owner, 2026-12-15), whatever button has the focus (review of
      // #1118, 8, when it was VIEW's up); a field never gets here (above). Its keyup is kept from the button too (onKeyUp).
      // Enter past the tour is the CHAT's on a control the pointer focused (a click leaves the focus there), as VIEW's
      // Space is; a control reached by Tab keeps its Enter (review of #1297; clickFocused).
      const control = (event.target as HTMLElement | null)?.closest?.(CONTROLS) ?? null
      // A dialog's own buttons keep their Space and Enter: a modal up, or the focus in a dialog, menu or tab row (review
      // of #1118 round 2, A), so Space never hops and Enter never opens the CHAT behind a dialog.
      const outsideDialogs = (): boolean => !modalUp() && !(event.target as HTMLElement | null)?.closest?.('[role="dialog"], [aria-modal="true"], [role="menu"], [role="tablist"]')
      const spaceIsView = event.code === 'Space' && viewKeysApply() && !useShards.getState().pending && !useScan.getState().active && outsideDialogs()
      const enterIsChat = isEnter(event) && customModesApply() && control !== null && control === clickFocused && outsideDialogs()
      if ((event.code === 'Space' || isEnter(event)) && control && !spaceIsView && !enterIsChat) return
      if (useWorkshop.getState().open) return
      // In a game its own keys answer (game/GameView.tsx): nothing here moves you in cyberspace meanwhile.
      if (useGame.getState().session) return

      // U: the top-left chips put away or brought back, as the arrow chip
      // under them does (hud/ChipFold.tsx; owner, 2026-11-26). Not in the
      // tutorial or the /demo tour, where there is no arrow, and not over a
      // dialog: one drawn inside a chip (the CHAIN chip's fork notice) would
      // go with it.
      if (event.code === 'KeyU' && !event.shiftKey) {
        event.preventDefault()
        if (!event.repeat && chipsFoldOffered() && !modalUp()) toggleChipsFolded()
        return
      }

      // O: the outline of the room you stand in breathes once more, as SHOW
      // on the ROOM chip (hud/RoomChip.tsx), wherever the chip is offered: not
      // in BUILD or region mode, nor over a dialog; nothing outside a room you opened.
      if (event.code === 'KeyO' && !event.shiftKey && !useBuilder.getState().active && !useRegion.getState().active && !modalUp()) {
        if (!event.repeat && showRoomHere()) event.preventDefault()
        return
      }

      const store = useCyberspace.getState()
      // What is on screen, which under free orbit is not the snapped frame.
      // Without this, orbiting 180 degrees leaves WASD inverted.
      const axes = store.screenAxes ?? store.axes()
      // BUILD mode (store/useBuilder.ts): the same keys move the build cursor,
      // and the few that would reach the movement chain are answered here.
      const building = useBuilder.getState().active
      // SCAN mode (store/useScan.ts): VIEW's view, made SCAN's. In the tour Space scans
      // there, and neither Space nor Shift flies.
      const scanning = !building && useScan.getState().active && store.viewing()
      const flies = canFly(store, building) && !scanning
      // VIEW's keys past the tour, in VIEW, SCAN's visor on it and a placing session in it (viewKeysApply): W A S D,
      // R, F and C fly the camera, or with NUDGE open step the cursor a cell; the arrows step it on screen; Space holds
      // HOP HERE. A tour run,
      // the newcomer view and its BUILD and SCAN keep the cursor keys they had (TV hears no keys; /demo has VIEW's).
      const viewKeys = viewKeysApply()
      // NUDGE open, or a shard lined up in VIEW (placingInView): VIEW's flying keys step the cursor, which is where the
      // shard stands, instead of flying the camera.
      const nudging = viewKeys && (useNudge.getState().open || placingInView())

      // N: into SCAN, from HOP, VIEW or BUILD (where BUILD's cursor was), or
      // out of it to HOP, as the mode button does from SCAN.
      if (event.code === 'KeyN') {
        event.preventDefault()
        // N from anywhere (owner, 2026-12-03; PROPOSAL-v2.md 2.2): from MAIN it opens VIEW with SCAN on; in VIEW it
        // turns SCAN's visor on or off and VIEW stays (store/viewToggle.ts toggleScanVisor).
        if (useTerrain.getState().active || scanning) { if (!event.repeat) toggleScanVisor(); return }
        // Past the tour N is only VIEW's visor (owner, 2026-12-03: "there should only be 2 modes"): in a VIEW (a placing
        // session's included) it turns SCAN on or off, and anywhere else it does nothing, never a SCAN mode of its own.
        if (customModesApply()) { if (!event.repeat && store.viewing() && !building) toggleScanVisor(); return }
        // WALK is left by its own keys and buttons, back to the mode it came from.
        if (store.walking) return
        if (building) buildToScan()
        // From HOP only where the mode button stands: nothing lined up, placing or proving.
        else if (store.viewing()) toggleScanVisor()
        else if ((store.atHead() && shownPlan(store) === null && shownProof(store).status !== 'computing'
          && !useShards.getState().pending && samePosition(store.cursor, ownStand(store)))) useScan.getState().enter()
        return
      }

      // B: on the teaching list into BUILD mode, or out of it, like the BUILD control. Leaving is refused while a deploy
      // is lined up (useBuilder `exit`): that is CANCEL's (or Escape's) to end, not a letter's.
      if (event.code === 'KeyB') {
        event.preventDefault()
        // Past the tour there is no BUILD mode (owner, 2026-12-03): B opens BUILD, the BAG on MAKE, from MAIN or VIEW
        // (unified BAG plan, PR 6; terrain/openBag.ts buildKey), never over another window. With the bag open, MAIN's
        // and VIEW's own keys hear B first (terrain/TerrainView.tsx terrainKeys, terrain/Hotbar.tsx).
        if (customModesApply()) { if (!event.repeat && !modalUp() && !useShards.getState().pending) buildKey(); return }
        useBuilder.getState().toggle()
        return
      }

      // Z in BUILD: what is lined up turns a quarter about Y, as the TURN
      // card's Y button (store/buildTurnKey.ts; owner, 2026-12-03). A held Z
      // turns once; nothing lined up, or nothing to turn, and Z does nothing.
      if (event.code === 'KeyZ' && building && !event.shiftKey) {
        event.preventDefault()
        if (!event.repeat && !modalUp()) turnByKey()
        return
      }

      // Z in VIEW: NUDGE's arrows open or shut, as the NUDGE button does (owner, 2026-12-10). Only where the button
      // stands: VIEW's row up (useViewTouch viewDockNow), past the tour. A held Z switches once; Shift, Ctrl, Cmd and Alt
      // make it something else (the browser's undo above), a dialog up keeps it, and a field never gets here. Z stays
      // GRAVITY while walking in MAIN (walkKeyDown, above) and TURN in BUILD and a placing session (just above).
      if (event.code === 'KeyZ' && !event.shiftKey && viewKeys && viewDockNow()) {
        event.preventDefault()
        if (!event.repeat && !modalUp()) toggleNudge()
        return
      }

      // G in VIEW: ROUTE, the route plan on or off, while ROUTE stands (a hop lined up, nothing being proved; review of
      // #1212: a key printed on it). G is MAIN's SURVEY, heard by TERRAIN's own keys there (terrain/TerrainView.tsx),
      // which are off in VIEW: nothing else in VIEW hears it.
      if (event.code === 'KeyG' && !event.shiftKey && viewKeys && viewDockNow() && !building && !scanning) {
        // Mid-ride ROUTE is hidden (nothing moves you until the ride lands), and so is its key.
        if (!hopLinedUp(store) || shownProof(store).status === 'computing' || rideUnderWay(store) || modalUp()) return
        event.preventDefault()
        if (!event.repeat) toggleRoutePlan()
        return
      }

      // T past the tour: SAVED, the saved chunks and places, open or shut (owner, 2026-12-03: "We
      // need a keyboard shortcut for SAVED modal ... I suggest T"; terrain/savedActs.ts savedByKey). TERRAIN's own keys
      // leave T to this past the tour, unless a blueprint is recording (terrain/TerrainView.tsx terrainKeys).
      if (event.code === 'KeyT' && customModesApply()) {
        // In MAIN and VIEW it is SAVED, and on the ride screen, whose row has the star (hud/RideDock.tsx); caught anywhere
        // else (the old HOP for a moment, WALK left by a portal) it is MAIN.
        event.preventDefault()
        if (event.repeat) return
        const now = currentPadMode()
        if (now === 'terrain' || now === 'view' || now === 'scan' || rideScreenOn()) savedByKey()
        else enterTerrainMode()
        return
      }
      // On the teaching list, T is TERRAIN, as every mode's key (store/padMode.ts enterTerrainMode); not for newcomers or in a tour run (/demo and TV are off the list).
      if (event.code === 'KeyT' && !useTerrain.getState().active) {
        event.preventDefault()
        if (!event.repeat) enterTerrainMode()
        return
      }

      // Y with a shard offered: its OPEN chip's shard opens, as the chip's click does (owner, 2026-12-14: "let's do Y to
      // open the shard chip toast"; hud/ShardOfferChip.tsx openOfferByKey). MAIN hears it first (terrain/TerrainView.tsx
      // terrainKeys); here VIEW and WALK. A mode's card or a modal up, or nothing offered, and Y goes on as before (the
      // menu open beside the scene leaves the offers drawn, so it leaves Y to them).
      // Past the tour only: on the teaching list Y is still WALK's (store/padMode.ts MODE_HOTKEYS).
      // With no shard offered and a NEW BLUEPRINT chip up, that blueprint opens in the bag (hud/BlueprintUnlockChip.tsx
      // openOfferedByKey: the shard first).
      if (isShardOfferKey(event.code) && customModesApply() && openOfferedByKey(event.repeat)) {
        event.preventDefault()
        return
      }

      // H, V, Y: straight into HOP, VIEW or WALK (owner, 2026-11-24), turned
      // off in MODES or not, as B and N go (store/padMode.ts hotkeyMode,
      // modeKeyAllowed). A held key goes once.
      const hotkey = MODE_HOTKEYS[event.code]
      // Past the tour H and Y do nothing at all (owner, 2026-12-12: "Y and H don't actually do anything useful, so we
      // can unmap those"): no mode, no VIEW, no toast. V stays VIEW's key.
      if (hotkey && hotkey !== 'view' && customModesApply()) return
      // V with Shift held is V (Shift is WALK's run, so V pressed while running still opens VIEW); H and Y want no Shift.
      if (hotkey && (!event.shiftKey || hotkey === 'view')) {
        event.preventDefault()
        // V in a VIEW opened from MAIN goes back to MAIN, as the lit VIEW does (store/viewToggle.ts viewKey). H in MAIN
        // opens VIEW too: HOP is VIEW's button now, not a mode to go to from MAIN (owner, 2026-12-03).
        const asView = hotkey === 'view' || (hotkey === 'hop' && useTerrain.getState().active)
        if (!event.repeat) { if (asView) viewKey(hotkeyMode); else hotkeyMode(hotkey) }
        return
      }

      if (event.code === 'Tab') {
        // Inside the deploy bar Tab walks its controls, bringing each card into view (hud/deploy/DeployCards.tsx).
        if ((event.target as HTMLElement | null)?.closest?.('.deploybar')) return
        // A dialog or sheet open (the BAG, a modal), or the focus inside a dialog, menu or tab row: Tab is the
        // browser's, walking the focus, and changes no mode (as U and O step aside: modalUp).
        if (modalUp() || (event.target as HTMLElement | null)?.closest?.('[role="dialog"], [aria-modal="true"], [role="menu"], [role="tablist"]')) return
        event.preventDefault()
        // Tab is VIEW's key with V (owner, 2026-12-03, PROPOSAL-v2 "TAB or VIEW"): MAIN into VIEW and any VIEW back to
        // MAIN. Elsewhere it steps the view back, as the view menu's BACK does.
        const now = currentPadMode()
        if (now === 'terrain' || now === 'view' || now === 'scan') { if (!event.repeat) viewKey(hotkeyMode); return }
        store.popView()
        return
      }

      // The chain explorer: one action back or forward, held keys repeat
      // through the keyboard's own repeat; Home and End are the spawn and the
      // head. These work wherever the scene is anchored, head included.
      // While building they aim the build cursor at the action instead of
      // going into history, as the CHAIN chip does (useBuilder walkChain).
      if (event.code === 'BracketLeft' || event.code === 'BracketRight') {
        event.preventDefault()
        stepChain(event.code === 'BracketLeft' ? -1 : 1)
        return
      }
      if (event.code === 'Home') {
        event.preventDefault()
        walkChain(0)
        return
      }
      if (event.code === 'End') {
        event.preventDefault()
        walkChain(null)
        return
      }

      // The chat: / unfolds it with the caret in the line. Escape inside the
      // line is handled by the line itself, which is an INPUT and never gets
      // here; with the caret elsewhere the unfolded dock is a chip on the
      // Escape stack.
      if (event.code === 'Slash') {
        event.preventDefault()
        useChat.setState({ open: true, unread: 0, focusOnOpen: true })
        return
      }
      // Enter past the tour opens the CHAT, as its button does (owner, 2026-12-15: "Enter should be Chat"; C's since
      // 2026-12-12, until C became down), in MAIN and VIEW alike, Shift held or not (Enter pressed while running is
      // still the CHAT). A field and a focused control kept Enter above (the line's send, a dialog's button), the Crew
      // chip's ADD hears it first while it asks (terrain/TerrainCrew.tsx), and with a dialog up it is the dialog's: the
      // CHAT never opens behind one. On the teaching list Enter keeps HOP HERE (below).
      // With a mouse the caret goes into the line at once, so you can start typing (owner, 2026-12-14: "focus the
      // message field immediately ... Not on mobile/touch"): this Enter is prevented here, so it never sends the line.
      // With a finger the line waits for its tap, as ever, so no phone keyboard springs up.
      if (isEnter(event) && customModesApply()) {
        // Nor before the tutorial has brought the CHAT in: it would stand open, unseen, until then.
        if (modalUp() || !revealedNow('chat')) return
        event.preventDefault()
        if (!event.repeat) {
          // Already open with nothing typed (the caret out of its line): Enter folds it, its toggle (owner, 2026-12-16:
          // "ENTER is a toggle switch for it"; in the line, the line's own Enter does, hud/ChatDock.tsx).
          const chat = useChat.getState()
          if (chat.open && chat.draft.trim() === '') { chat.setOpen(false); return }
          const focus = mouseInUse()
          chatByEnter = focus
          useChat.setState({ open: true, unread: 0, mentionsUnread: 0, focusOnOpen: focus })
        }
        return
      }

      // HOP HERE's hold (store/hopHold.ts; PROPOSAL-v2.md 2.1): held in VIEW, the bar fills over two seconds and a full
      // bar hops to the cursor (or opens HOSAKA's card for a paid route); let go early and nothing happens. With Shift it
      // commits at once, through the same checks: the bar taken as full, held or not. Its press brings the cursor to
      // where the view is first, and holds it there until the key comes up (owner item 58, store/hopHold.ts
      // pressHopHold). A fly still coasting stops where it is on the commit at once, so it never settles after the hop
      // and lands the cursor (review of #1110, 3). Nothing while a dialog or sheet is over the scene, under NO HUD,
      // while something is being placed, in BUILD or with SCAN's visor on.
      const holdHop = (key: 'Space' | 'Enter'): void => {
        if (event.repeat || hopHoldCovered()) return
        // The press brings the cursor down whether the bar starts or not (a refusal): this key's keyup lets it go.
        hopKey = key
        if (event.shiftKey) {
          if (pressHopHold(Date.now(), 'key')) { stopFlyHere(); commitHopHoldNow() }
          return
        }
        pressHopHold(Date.now(), 'key')
      }

      // On the teaching list HOP HERE is Enter held (owner, 2026-12-03: "the hold-to-hop key should be ENTER and
      // spacebar can be the forward key for VIEW mode"), and Shift+Enter at once; the tour's Space still flies forward.
      if (isEnter(event)) {
        if (!store.viewing() || building || scanning || useShards.getState().pending) return
        event.preventDefault()
        holdHop('Enter')
        return
      }

      // Past the tour HOP HERE is Space held in VIEW (owner, 2026-12-15: "Instead of Enter for HOP, hold SPACE to HOP in
      // VIEW mode because R/F already do up/down so we don't need SPACE to do up in VIEW mode; SPACE should still do up
      // in GO mode"), NUDGE open or shut, and Shift+Space at once. SCAN keeps Space for its scan and a deploy lined up
      // keeps it to place (below); in a placing session with nothing lined up Space does nothing, as Enter did.
      const spaceElsewhere = event.code === 'Space' && (Boolean(useShards.getState().pending) || scanning)
      if (viewKeys && event.code === 'Space' && !spaceElsewhere) {
        event.preventDefault()
        spaceTaken = true
        if (!store.viewing() || building) return
        holdHop('Space')
        return
      }

      // VIEW past the tour: W A S D, R, F and C fly the camera while held, from the press (the keyboard's repeats
      // add nothing), as MAIN's walk goes from the press; with NUDGE open, or a shard lined up (placingInView), each
      // press steps the cursor a cell, and a held key steps on with the keyboard's repeat, as a held pad arrow repeats
      // (hooks/useRepeatable.ts).
      // Shift has no meaning of its own in VIEW (owner, 2026-12-04), so with Shift each is itself, a deploy lined up
      // included: its cards page with PageUp and PageDown and its options take - and = (hud/deploy/DeployCards.tsx
      // deckKey).
      // A key already down when VIEW's keys began (W held into VIEW from MAIN, D held as Shift came up) flies from its
      // first repeat: only a key already counted ignores its repeats (review of #1118, 2). One a switch stopped waits
      // for its next press (flyDead).
      const flyKey = VIEW_FLY_KEYS[event.code]
      if (viewKeys && flyKey) {
        event.preventDefault()
        if (event.repeat && flyDead.has(event.code)) return
        flyDead.delete(event.code)
        if (nudging) {
          // A shard lined up under a dialog, a modal or the bag: no hidden moves behind it.
          const placing = placingInView()
          if (placing && (modalUp() || useTerrain.getState().sheet || placingCovered())) return
          stepHeld.add(event.code)
          store.moveCursor(moveDirection(axes, placing ? flyKey.step : NUDGE_STEPS[event.code]))
          return
        }
        if (flyHeld.has(event.code)) return
        flyHeld.add(event.code)
        applyFlyKeys()
        return
      }
      // Shift has no meaning in VIEW past the tour (owner, 2026-12-04): Shift with an arrow steps the cursor as the
      // arrow does, and never turns the world.
      const arrow = VIEW_ARROW_KEYS[event.code]
      if (viewKeys && arrow) {
        event.preventDefault()
        store.moveCursor(moveDirection(axes, arrow))
        return
      }

      // Commit the cursor's hop: the only key that costs a proof. While
      // deploying, Space places the shard at the cursor instead of moving.
      if (event.code === 'Space') {
        event.preventDefault()
        const sh = useShards.getState()
        // As the cards' main button, which prints SPACE in VIEW: a chest or a door not placed yet is placed (PLACE CHEST,
        // which fills after), anything else goes.
        if (placingChest(sh.pending)) { if (!event.repeat) sh.placeChest(); return }
        if (sh.pending) { void sh.deploy(); return }
        // In the tour's VIEW Space flies the view forward (owner, 2026-12-03), and HOP HERE is Enter held (above); past
        // the tour Space held in VIEW is HOP HERE (above).
        if (flies) { useViewFly.getState().setKey(1); return }
        // In SCAN, Space is a tap of the SCAN button; a HOSAKA height takes
        // two presses, CONFIRM with the price and then pay (store/useScan.ts scanSpace).
        if (scanning) { scanSpace(event.repeat); return }
        // Building never moves you: with nothing to place, Space does nothing.
        if (building) return
        // Past the tour there is no one-tap commit (review of #1093): the hop is Space held in VIEW. In MAIN Space is
        // WALK's up, answered first.
        if (customModesApply()) return
        // The next action, as the button names it: HOSAKA's step brings up the
        // card first (Space again goes); too far does nothing; the rest commit.
        const next = nextAction()
        if (next?.action === 'too-far') return
        if (next?.action === 'offload' && useOffer.getState().requestedFor !== next.cursorKey) useOffer.getState().request(next.cursorKey)
        else store.commit()
        return
      }

      // Cancel an in-flight proof, or recall the cursor when idle.
      // While building, X stops a move or a route from before, running,
      // paused or failed (that is stopping a move, not making one), and
      // otherwise brings the build cursor back to your avatar, the builder's
      // own recall. In VIEW, X brings the cursor and the view home and VIEW
      // stays, as the pad's RECALL does (store/padMode.ts viewToAvatar;
      // arkinox, 2026-11-12); Esc is VIEW's RETURN.
      if (event.code === 'KeyX') {
        event.preventDefault()
        if (store.walking) { walkCancel(); return }
        // A held X with NUDGE open in VIEW does one thing, on the press: its repeats would reset the zoom, then recall the
        // cursor, then put you behind yourself.
        if (event.repeat && useNudge.getState().open && store.viewing()) return
        // In VIEW with NUDGE open and the scale above 2^0, X sets it back to 2^0 (owner, 2026-12-20), unless there is
        // something to stop, a region or a placement, which keep the X below; at 2^0 X recalls (owner, 2026-12-31;
        // store/nudgeReset.ts).
        if (xResetsScale()) { resetScale(); return }
        // In region mode, X resets the cursor to where region mode started and
        // collapses the region to that one cell at the zoom you are now at
        // (store/useRegion.ts; arkinox, 2026-11-11).
        if (useRegion.getState().active) { useRegion.getState().collapseToEntry(); return }
        // In SCAN, X stops a scan under way first, as STOP stops a proof.
        if (scanning && (useScan.getState().job || useScan.getState().confirm)) { useScan.getState().cancel(); return }
        // A SCAN's HOSAKA purchase is no move: X leaves it to finish (store/useScan.ts).
        // A ride's work is the ride's own: X never cancels it (its bar's CANCEL takes two presses, hud/HyperspaceBar.tsx).
        const ride = rideUnderWay(store)
        const idle = ride || (shownProof(store).status !== 'computing' && (store.cloud.status === 'idle' || scanBuying()) && shownPlan(store) === null)
        if (building && idle) useBuilder.getState().toAvatar()
        else if (idle && store.viewing()) viewToAvatar()
        else if (!ride) store.cancel()
        return
      }

      // 0: back to the default view after a pan, as the recentre button under
      // the compass does (hud/RecentreButton.tsx; arkinox, 2026-12-03). A pan
      // stays while the cursor moves now, so this is the way back. WALK has
      // no pan and never gets here.
      if (event.code === 'Digit0' || event.code === 'Numpad0') {
        event.preventDefault()
        if (!event.repeat) recentreView()
        return
      }

      // The spec-canonical "facing the black sun" orientation (section 11.3), on the teaching list only.
      // In WALK there C is down (answered above); past the tour C is down too (WALK's in MAIN, VIEW's in VIEW, above),
      // and does nothing anywhere else.
      if (event.code === 'KeyC') {
        event.preventDefault()
        if (customModesApply()) return
        store.canonicalView()
        return
      }

      if (event.code === 'KeyP') {
        event.preventDefault()
        // A held P repeats: a held switch says why once, on the press.
        store.togglePlane({ quiet: event.repeat })
        return
      }

      // The hyperspace line scrubber: L opens it at the tip of the line, L
      // again puts it away. It was H until H became HOP (owner, 2026-11-24).
      // The camera fly-to and its clearing live in LineScrubber's effect, so
      // the key and the chip drive one mechanism.
      if (event.code === 'KeyL') {
        event.preventDefault()
        const hs = useHyperspace.getState()
        if (hs.scrubHeight === null) hs.setScrubHeight(hs.viewedStop ?? hs.tipHeight ?? 0)
        else closeScrubber()
        return
      }

      // The build STEP while a deploy is lined up (store/buildStep.ts): comma
      // is finer, period coarser, the < and > on the same keys.
      if (event.code === 'Comma' || event.code === 'Period') {
        // In SCAN they step the scan height, down and up.
        if (scanning && !useShards.getState().pending) {
          event.preventDefault()
          useScan.getState().stepHeight(event.code === 'Comma' ? -1 : 1)
          return
        }
        if (!useShards.getState().pending) return
        event.preventDefault()
        stepBuild(event.code === 'Comma' ? -1 : 1)
        return
      }

      if (event.code === 'KeyQ' || event.code === 'KeyE') {
        event.preventDefault()
        if (event.code === 'KeyE') {
          if (event.repeat && !zoomInHeld && useShards.getState().pending) return
          zoomInHeld = true
        }
        store.adjustScale(event.code === 'KeyQ' ? 1 : -1)
        return
      }

      // R and F travel along the axis perpendicular to the screen, which is
      // otherwise unreachable without rotating the view first. FAR and NEAR,
      // one cell at a time (arkinox, 2026-11-11: "R = FAR, F = NEAR again"), on the teaching list only: past the tour
      // they are VIEW's screen-up and screen-down (owner, 2026-12-11; VIEW_FLY_KEYS, answered above), FAR and NEAR
      // again with NUDGE open (NUDGE_STEPS, above), and in MAIN F is SMASH and R nothing (owner, 2026-12-15: "F should be smash ... R -
      // unmapped"): neither moves a cursor there.
      if (event.code === 'KeyR' || event.code === 'KeyF') {
        event.preventDefault()
        // In WALK R and F are up and down, answered above.
        if (store.walking || customModesApply()) return
        store.moveCursor(moveDirection(axes, MOVE_KEYS[event.code]))
        return
      }

      // Shift pressed while Enter holds HOP HERE: Shift+Enter, the hop at once (review of #1110, 1). A keyboard sends
      // only Enter's repeats while it is down, never a second Enter with Shift, so the Shift press is the commit
      // itself.
      if ((event.code === 'ShiftLeft' || event.code === 'ShiftRight') && !event.repeat) {
        const hold = useHopHold.getState()
        if (hold.phase === 'holding' && hold.via === 'key') {
          event.preventDefault()
          commitHopHoldNow()
          return
        }
      }

      // Shift alone flies nothing (owner, 2026-12-04: "SHIFT doesnt have a purpose in VIEW mode anymore"): S flies
      // back past the tour. In the tour's VIEW it still flies back while held, as the Back button does, the first
      // press only (Windows and Linux repeat a held Shift; review of #1110, round 2). Shift with W A S D no longer
      // rotates anywhere (owner, 2026-12-01: the arrows do), so no rotate key holds the fly off. In WALK Shift is the
      // run, answered first (walkKeyDown).
      if ((event.code === 'ShiftLeft' || event.code === 'ShiftRight') && (flies || viewKeys)) {
        event.preventDefault()
        if (event.repeat || viewKeys || customModesApply()) return
        useViewFly.getState().setKey(-1)
        return
      }

      // The arrows turn the world 90 degrees, as the compass's ROT arrows do
      // (lib/rotateKeys.ts); not in WALK or TERRAIN, not in the /demo tour
      // (a presenter's clicker sends arrows), not from a control that steps
      // with them, and not after a press in a panel they scroll. A held
      // arrow turns once. Only in the tour: past it they never turn the world
      // (VIEW's arrows step its cursor, above), wherever the pad is, so a look
      // back along the chain from VIEW or MAIN, a spectation or any other
      // state off the tour never tips GRAVITY's down (hud/ViewMenu.tsx
      // arrowsTurn). TERRAIN on is enough in the tour: looking back along the
      // chain from MAIN (store/mainHistory.ts) walks nothing.
      const rotation = ROTATE_ARROWS[event.code]
      if (rotation) {
        if (customModesApply() || store.walking || useTerrain.getState().active || useDemo.getState().active || event.defaultPrevented) return
        const target = event.target as HTMLElement | null
        if (target?.closest?.(ARROW_OWNERS) || lastPress?.closest?.(ARROW_OWNERS) || inScroller(lastPress)) return
        event.preventDefault()
        // Not in BUILD, nor with a deploy lined up (owner, 2026-12-03: "Shift+WASD
        // still rotates the world in BUILD. Remove it in BUILD"; the arrows took
        // over the turn from Shift+WASD, so the ruling holds for them).
        if (building || useShards.getState().pending) return
        // Starting a rotate ends any backward fly Shift had begun in the tour, so you steer
        // by rotation without the view sliding back under you.
        useViewFly.getState().setKey(0)
        if (!event.repeat) store.rotate(rotation)
        return
      }

      // Shift is VIEW's fly back and WALK's run: with W A S D it no longer
      // turns the world (the arrows do), and the letters go on as themselves,
      // but not in BUILD or with a deploy lined up, where Shift with W A S D
      // never moves the build cursor (#1082; the deploy bar's keys took it).
      const screenDir = MOVE_KEYS[event.code]
      if (!screenDir) return
      event.preventDefault()
      if (event.shiftKey && (building || useShards.getState().pending)) return
      // WALK's own letters were answered above; nothing else moves a walk.
      if (store.walking) return
      store.moveCursor(moveDirection(axes, screenDir))
    }

    const onKeyUp = (event: KeyboardEvent) => {
      if (isEnter(event)) chatByEnter = false
      if (event.code === 'Space') spaceHeldOutside = false
      if (event.code === 'KeyE') zoomInHeld = false
      walkKeyUp(event.code, event.shiftKey)
      walkMetaRelease(event)
      // A flying key let go: its part of VIEW's fly stops.
      flyKeyUp(event.code)
      // VIEW's Space came up: a focused button activates on Space's keyup, and that Space was VIEW's (review of #1118, 8).
      if (event.code === 'Space' && spaceTaken) { spaceTaken = false; event.preventDefault() }
      // The tour's Space (forward) or Shift (back) let go: the fly from that key stops.
      if (event.code === 'Space') tourFlyUp(1)
      // The key holding HOP HERE let go (Space past the tour, Enter on the teaching list): the hold ends, and before a
      // full bar nothing happens. Another key's keyup (the Enter that opened the CHAT) leaves it held.
      const up = event.code === 'Space' ? 'Space' : isEnter(event) ? 'Enter' : null
      if (up !== null && up === hopKey) { hopKey = null; liftHopHold('key') }
      if (event.code === 'ShiftLeft' || event.code === 'ShiftRight') tourFlyUp(-1)
      // A button with focus activates on Space's keyup: in WALK that Space
      // was a step up, not a press of the button.
      if (event.code === 'Space' && useCyberspace.getState().walking) event.preventDefault()
    }
    window.addEventListener('keydown', onKeyDown)
    window.addEventListener('keyup', onKeyUp)
    window.addEventListener('pointerdown', notePress, { capture: true, passive: true })
    window.addEventListener('blur', walkKeysReleased)
    window.addEventListener('blur', forgetChatByEnter)
    window.addEventListener('blur', flyKeysReleased)
    const unwatch = watchFlySwitches()
    // A page hidden (a tab switch, a phone's home button) sends no keyup.
    const doc = typeof document === 'undefined' ? null : document
    doc?.addEventListener('visibilitychange', pageHidden)
    return () => {
      doc?.removeEventListener('visibilitychange', pageHidden)
      unwatch()
      window.removeEventListener('blur', flyKeysReleased)
      window.removeEventListener('keydown', onKeyDown)
      window.removeEventListener('keyup', onKeyUp)
      window.removeEventListener('pointerdown', notePress, { capture: true })
      lastPress = null; clickFocused = null
      window.removeEventListener('blur', walkKeysReleased)
      window.removeEventListener('blur', forgetChatByEnter)
    }
  }, [])
}
