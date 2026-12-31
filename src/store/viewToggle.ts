/**
 * viewToggle.ts - VIEW, one button at the bottom right of MAIN (owner,
 * 2026-12-01 and the decluttered layout of 2026-12-03: "TAB, or a VIEW button
 * at the bottom right that toggles on and off"). MAIN is TERRAIN: the VIEW
 * button there takes the place of TERRAIN's mode block on the pad
 * (terrain/TerrainDock.tsx), and pressing it opens VIEW at your avatar.
 *
 * In a VIEW opened that way the lit VIEW button goes back to MAIN, one press,
 * every time, on touch and with V (owner, 2026-12-03: "pressing the view
 * button doesn't go back to main mode. But it should"; pressView). No mode
 * button stands beside it (owner, 2026-12-03: "There is only MAIN and VIEW
 * and every mode folds into these"): the slot where MAIN's HOP and VIEW's
 * TERRAIN buttons stood is held empty for HOP HERE (hud/TouchControls.tsx).
 * The lit VIEW is the way back.
 *
 * VIEW opened from MAIN by its keys (V or Tab) counts the same (viewKey). A
 * VIEW opened any other way (the ring, the menu, from another mode) is the
 * ring's: its pad button goes on round the ring, but V, Tab and Escape go back
 * to MAIN there too, wherever MAIN opens (pressView).
 * Leaving VIEW for anything but MAIN forgets where it was opened from, so a
 * later VIEW from the ring never claims to go back to MAIN. Going back to
 * MAIN keeps the mode TERRAIN was entered from (useTerrain `from`): a VIEW in
 * between is not where TERRAIN came from.
 *
 * Since 2026-12-21 VIEW opened from MAIN is behind you (owner: "VIEW should
 * open behind you always"; store/followView.ts): MAIN goes on underneath, with
 * its controls, and VIEW again is first person. A drag on the scene lets go
 * of you, and VIEW is from then on the one described above (openFreeView): the
 * walk stopped, NUDGE and SCAN shown. In a free VIEW the mode button is RECALL,
 * always, and takes the camera back behind you (recallBehindYou).
 *
 * | Asked for | VIEW |
 * |---|---|
 * | the mode button, V, Tab in MAIN; ?mode=view; RECALL, X, V, Tab in a free VIEW | behind you |
 * | a drag, a zoom far out, an arrow key, SCAN (N), something lined up to place, the cards' GO/VIEW toggle, ?mode=region | free, at your avatar |
 * | a saved place, GOAL, a link, Earth, a stop, a target | free, there |
 * | the tutorial's and /demo's steps | free, with the buttons they teach |
 */

import { create } from 'zustand'
import { buildHeld, currentPadMode, enterTerrainMode, recall, setRecallBehind, switchMode, type PadMode } from './padMode'
import { useBuilder } from './useBuilder'
import { customModesApply, terrainTaught, type ModeId } from './modeOrder'
import { lookingBack, refuseTerrain, terrainRefusal, useTerrain } from './useTerrain'
import { exitHyperspaceView, useHyperspace } from './useHyperspace'
import { useScan } from './useScan'
import { samePosition, useCyberspace, VIEW_FOCUS_LABEL, type ViewHow, ownStand, shownPlan, shownProof } from './useCyberspace'
import { flyAsked, useViewFly, viewFollow } from '../lib/viewFly'
import type { Position } from '../lib/space'
import type { Plane } from 'cyberspace-core'
import { setDemoPadHooks, useDemo } from './useDemo'
import { clearFollowLook, followLook } from '../lib/followLook'
import { aloft, closeFollow, crossing, following, followOffered, openFollow, useFollowView } from './followView'
import { useRegion } from './useRegion'
import { useShards } from './useShards'
import { rideLook, rideLookUp, rideNow, rideScreenOn, useRideFrom } from './rideScreen'
import { rideUnderWay, useRideRun } from './rideRun'

interface ViewToggle {
  /** True while the VIEW on screen was opened from MAIN's VIEW button (or V there). */
  fromMain: boolean
  /** The mode TERRAIN had been entered from when VIEW opened from it, kept for the way back. */
  terrainFrom: PadMode | null
}

export const useViewToggle = create<ViewToggle>(() => ({ fromMain: false, terrainFrom: null }))

/** Into a VIEW opened from MAIN: remembered, with where TERRAIN came from. */
function rememberMain(): void {
  useViewToggle.setState({ fromMain: true, terrainFrom: useTerrain.getState().from })
}

/** Back in MAIN from a VIEW opened there: TERRAIN's own way back as it was, the VIEW forgotten. */
function backInMain(): void {
  const { terrainFrom } = useViewToggle.getState()
  if (terrainFrom && terrainFrom !== 'view') useTerrain.setState({ from: terrainFrom })
  useViewToggle.setState({ fromMain: false, terrainFrom: null })
}

/**
 * VIEW free of you, at your avatar (the file's head): from MAIN, first person or behind you, whatever you were moving
 * stopped first as MAIN ends (padMode toHop). From behind you the zoom stays the one on screen, so the camera goes on
 * from where it was (scene/Scene.tsx). Anywhere else nothing changes. Returns the mode the pad is in afterwards: still
 * MAIN when it could not leave yet (a moving object's steps landing: padMode rideOff).
 */
export function openFreeView(): PadMode {
  if (currentPadMode() !== 'terrain') return currentPadMode()
  const from = useTerrain.getState().from
  crossing(() => switchMode('view', following() ? { keepZoom: true } : undefined))
  if (currentPadMode() === 'view') useViewToggle.setState({ fromMain: true, terrainFrom: from })
  return currentPadMode()
}

/**
 * A gesture from behind you that lets go of you: a drag, two fingers, a zoom far out, an arrow, Q. `then` is what it goes
 * on to do in the free VIEW. Returns whether VIEW is free now.
 *
 * Never at the cost of a ride or a jump, which a stray gesture must not end: carried or in the air, GO goes on. A drag
 * (`held`) turns the camera about you meanwhile (lib/followLook.ts) and lets go if it is still held as you land
 * (letGoLanded); any other gesture does nothing there, and nothing is kept of it for later. What is pressed on purpose
 * (SCAN, a place, STOP) ends them as it always has.
 */
export function letGo(then: (() => void) | null = null, held = false): boolean {
  if (following() && aloft()) {
    if (held) followLook.asked = true
    return false
  }
  if (openFreeView() === 'terrain') return false
  then?.()
  return true
}

/**
 * Every frame (scene/Scene.tsx): the drag that waited for you to land lets go once you have, while it is `held`. The
 * finger lifted, or VIEW behind you gone meanwhile, and it is forgotten: nothing lets go later. Returns whether it let go.
 */
export function letGoLanded(held: boolean): boolean {
  if (!followLook.asked) return false
  if (!held || !following()) { clearFollowLook(); return false }
  if (aloft()) return false
  clearFollowLook()
  return letGo()
}

/** Past the tour and outside /demo a free VIEW's mode button is RECALL, and RECALL is the way back behind you. */
export function recallsBehind(): boolean {
  return customModesApply() && !useDemo.getState().active
}

/**
 * RECALL in a free VIEW: MAIN again with VIEW behind you, SCAN's visor off (a scan under way keeps running). The walk
 * hangs where you stand until you press (noFall), so RECALL still moves nobody and publishes nothing. False where MAIN
 * would not open (a ride, somebody watched) or something is being placed or a region picked: RECALL is what it was.
 */
function recallBehindYou(): boolean {
  if (!recallsBehind() || useBuilder.getState().active || useRegion.getState().active) return false
  // Over a ride: back to the ride, under VIEW-behind-you's HUD (store/rideScreen.ts). Never refused.
  if (rideScreenOn()) { backToRide('view'); return true }
  const why = terrainRefusal()
  if (why !== null) {
    // Mid-ride the button says why it is not GO yet, as VIEW did there; the cursor still comes home.
    if (useCyberspace.getState().transit !== null) refuseTerrain(why)
    return false
  }
  if (currentPadMode() === 'scan') useScan.getState().exit(true)
  if (currentPadMode() !== 'view') return false
  const { fromMain } = useViewToggle.getState()
  const cs = useCyberspace.getState()
  cs.clearPin()
  // A far look's own zoom (EARTH) goes with it: what GO gives back when it closes is the zoom from before the look.
  if (cs.farLook !== null) useCyberspace.setState({ scaleExp: cs.farLook, farLook: null })
  if (!crossing(() => enterTerrainMode({ noFall: true }))) return false
  if (fromMain) backInMain()
  return openFollow(true)
}
setRecallBehind(recallBehindYou)

/**
 * The VIEW button, MAIN's and the lit one in VIEW, and V: from MAIN into VIEW behind you (store/followView.ts; free
 * where that is not offered), from behind you back to first person, from a free VIEW opened from MAIN back to MAIN.
 * Returns the mode the pad is in afterwards: behind you that is still MAIN's. Where TERRAIN will not open again (the teaching list off a
 * blocks step), the VIEW is just a VIEW: its BACK goes.
 */
export function pressView(): string {
  // A placing session (store/placeSession.ts) is VIEW to the player: VIEW again ends it and goes on as from VIEW, but
  // never while something is lined up (CANCEL, or Escape, ends that first).
  const b = useBuilder.getState()
  if (b.active && b.quiet) {
    if (buildHeld()) return currentPadMode()
    b.exit()
    if (useBuilder.getState().active) return currentPadMode()
  }
  // SCAN is VIEW's visor (PROPOSAL-v2.md 2.2): VIEW again turns it off with VIEW, and a scan under way keeps running.
  if (currentPadMode() === 'scan') useScan.getState().exit(true)
  const cur = currentPadMode()
  // Mid-ride past the tour (store/rideScreen.ts): the mode button's round as it always goes, GO to VIEW, RECALL to VIEW
  // behind you, that to GO. There is no behind-you to walk in, so from GO VIEW opens free, over the ride.
  if (rideScreenOn()) {
    if (cur === 'view') backToRide('go')
    else if (cur === 'hop') { if (useRideFrom.getState().from === 'view') useRideFrom.setState({ from: 'go' }); else openRideView() }
    return currentPadMode()
  }
  // The ride is over and GO has not opened yet (the field not in): the press asks again.
  if (cur === 'hop' && useRideFrom.getState().over) { viewOrMain(); return currentPadMode() }
  if (cur === 'terrain') {
    if (useFollowView.getState().on) { closeFollow(); return cur }
    if (openFollow()) return cur
    return openFreeView()
  }
  if (cur === 'view' && useViewToggle.getState().fromMain) {
    if (crossing(() => enterTerrainMode())) backInMain()
    else if (currentPadMode() === 'view') useViewToggle.setState({ fromMain: false, terrainFrom: null })
    return currentPadMode()
  }
  // A VIEW reached another way (the ring, a saved place): VIEW again is MAIN too, wherever MAIN opens (owner,
  // 2026-12-03: "pressing VIEW again always returns to MAIN"). Where it will not (the teaching list), nothing changes.
  if (cur === 'view') {
    if (crossing(() => enterTerrainMode())) useViewToggle.setState({ fromMain: false, terrainFrom: null })
    return currentPadMode()
  }
  return cur
}

/**
 * GO's mode button (terrain/TerrainDock.tsx DockView) and V in GO: VIEW behind you and back, mid-step too, since nothing
 * of the walk ends. Never while something is lined up to place: PLACE or CANCEL ends that first.
 */
export function pressViewInGo(): void {
  if ((useFollowView.getState().on || followOffered()) && useShards.getState().pending) return
  pressView()
}

/** Whether VIEW again goes to MAIN from here: past the tour, or on a tour step that teaches TERRAIN (enterTerrainMode). */
export function mainReachable(): boolean {
  return customModesApply() || terrainTaught()
}

/** Whether something under way makes VIEW's slot STOP (hud/TouchControls.tsx): a proof, a route, a HOSAKA job. */
export function viewSlotStops(): boolean {
  const cs = useCyberspace.getState()
  // A ride's work is the ride's own: its CANCEL is on the ride's bar (hud/HyperspaceBar.tsx), never VIEW's slot.
  if (rideNow()) return false
  // THE DRAIN's move (quietProof) never makes it STOP: it is not yours to stop, and nothing of it is on screen.
  return shownProof(cs).status === 'computing' || shownPlan(cs) !== null || cs.cloud.status !== 'idle'
}

/**
 * Whether VIEW's slot holds RECALL rather than VIEW (hud/TouchControls.tsx recallInViewSlot): in a VIEW MAIN goes back
 * from (a placing session in it included), not walking, with the cursor or the view off your avatar, or flown. With the
 * cursor staying where it was left (owner item 58, lib/viewFly.ts viewFollow), only the cursor counts outside a
 * placement: a view flown off with the cursor still on you keeps VIEW, and V, as the button (owner phone test of #1230).
 */
export function viewSlotRecalls(): boolean {
  const cs = useCyberspace.getState()
  if (cs.walking || !cs.viewing()) return false
  if (!useViewToggle.getState().fromMain && !mainReachable()) return false
  const b = useBuilder.getState()
  if (b.active && !b.quiet) return false
  // Past the tour a free VIEW is RECALL's, wherever its cursor and camera are (owner, 2026-12-21).
  if (!b.active && recallsBehind()) return true
  const cursorOff = !samePosition(cs.cursor, ownStand(cs))
  if (!viewFollow.cursor && !b.active) return cursorOff
  const f = useViewFly.getState()
  return cursorOff || !samePosition(cs.anchor, ownStand(cs)) || f.flown || flyAsked(f)
}

/**
 * The pad went from `was` to `mode`: straight from MAIN into VIEW (the button
 * or V) remembers MAIN; back into MAIN by another way (T) keeps TERRAIN's way
 * back; anything but VIEW or MAIN forgets it.
 */
export function notePadMode(was: string | null, mode: string): void {
  const { fromMain } = useViewToggle.getState()
  const inView = (m: string | null): boolean => m === 'view' || m === 'scan'
  if (was === 'terrain' && inView(mode)) { if (!fromMain) rememberMain(); return }
  if (inView(was) && mode === 'terrain' && fromMain) { backInMain(); return }
  if (!inView(mode) && mode !== 'terrain' && fromMain) useViewToggle.setState({ fromMain: false, terrainFrom: null })
}

/**
 * V and Tab, VIEW's keys (hooks/useKeyboard.ts): in any VIEW, back to MAIN,
 * as the lit VIEW goes (pressView); from MAIN, into VIEW as any mode's key goes
 * (padMode hotkeyMode, its guards and all), remembered as opened from MAIN
 * whether or not the pad is mounted to see it. Elsewhere, the key as it was.
 */
export function viewKey(hotkey: (to: ModeId) => boolean): void {
  const cur = currentPadMode()
  // RECALL in VIEW's slot (the cursor or the view off your avatar): V and Tab press it, an instant recall, as the button
  // does; VIEW, and MAIN, come after it (owner, 2026-12-07: "You must recall first; VIEW then returns you to GO"; review
  // of #1212). While a hop is proved, a route runs or HOSAKA works, the slot is STOP, and V and Tab do nothing: a reflex
  // key never ends a long proof; STOP is the button's own press, or X (review 2 of #1212). Mid-fly (W and the rest held)
  // is no move under way: V and Tab leave VIEW as before and the fly goes with it (hooks/useKeyboard.ts). With NUDGE open
  // above 2^0 the button reads RESET ZOOM and X resets the zoom (store/nudgeReset.ts), but V and Tab still recall here.
  if ((cur === 'view' || cur === 'scan') && viewSlotRecalls()) {
    if (viewSlotStops()) return
    if (recallsBehind() || !flyAsked(useViewFly.getState())) { recall(); return }
  }
  if (cur === 'view' || cur === 'scan') { pressView(); return }
  // A look with the CHAIN chip stepped back under it (VIEW, a block view, the ride's look): the pad is the old HOP's
  // there, and V did nothing, so GO could not be reached (owner, 2026-12-14). V goes back as from any VIEW: RETURN TO
  // AVATAR, MAIN.
  if (cur === 'hop' && lookOverHistory()) { returnToAvatar(); return }
  // The ride screen: V opens VIEW over the ride (pressView).
  if (cur === 'hop' && rideScreenOn()) { pressView(); return }
  // Behind you and back there is no rest to wait for (hotkeyMode's guards).
  if (cur === 'terrain' && (useFollowView.getState().on || followOffered())) { pressViewInGo(); return }
  hotkey('view')
  if (cur === 'terrain' && currentPadMode() === 'view') notePadMode('terrain', 'view')
}

/**
 * SCAN, VIEW's visor (owner, 2026-12-03; PROPOSAL-v2.md 2.2): the SCAN button in VIEW and N. In VIEW it turns SCAN on
 * or off and VIEW stays (useScan `enter` rides the view up, `exit(true)` keeps it). From MAIN, N opens VIEW, remembered
 * as opened from MAIN so VIEW again goes back, with SCAN on. Elsewhere (the old modes), SCAN as its key always went.
 * Returns whether SCAN is on afterwards.
 */
export function toggleScanVisor(): boolean {
  const scan = useScan.getState()
  if (scan.active) { scan.exit(true); return useScan.getState().active }
  const cur = currentPadMode()
  if (cur === 'terrain') {
    if (openFreeView() !== 'view') return false
  }
  useScan.getState().enter()
  return useScan.getState().active
}

/**
 * Past the tour, where the old HOP would be left standing (a RETURN, the ride's look ended, a goal lined up): VIEW on
 * the cursor when it is off your avatar, so HOP HERE is ready there, and MAIN when it is on you (owner, 2026-12-03:
 * only MAIN and VIEW). Nothing while spectating, riding, walking or under a look, which own the screen, and
 * nothing on the teaching list, whose HOP is a mode. Returns the pad's mode after, or null when it did nothing.
 *
 * Your own history with nothing else on screen (useTerrain lookingBack) is MAIN's alone (store/mainHistory.ts): past
 * the tour it is never the old HOP's. Left standing with MAIN shut (a look ended under it, TV put it back), it had no
 * mode bar and no way back but the CHAIN chip's RETURN TO LATEST, which nobody saw (owner, 2026-12-14: only a reload
 * got out). So it comes back to the latest first, and MAIN or VIEW opens there.
 */
export function viewOrMain(opts?: { noFall?: boolean }): PadMode | null {
  if (!customModesApply() || currentPadMode() !== 'hop') return null
  let cs = useCyberspace.getState()
  if (cs.exploreIndex !== null && lookingBack(cs)) {
    cs.explore(null)
    cs = useCyberspace.getState()
  }
  if (cs.spectate !== null || rideUnderWay(cs) || cs.walking || cs.exploreIndex !== null) return null
  const home = samePosition(cs.cursor, ownStand(cs)) && cs.plane === cs.headPlane
  // After a ride, the mode it was ridden from: VIEW behind you opens behind you again (store/rideScreen.ts).
  const { from, over } = useRideFrom.getState()
  if (home) { if (enterTerrainMode(opts) && over && from === 'view') openFollow() }
  else { cs.viewAt({ ...cs.cursor }, cs.plane, VIEW_FOCUS_LABEL); claimMainView() }
  return currentPadMode()
}

/**
 * Past the tour, a VIEW opened from the old HOP (a ride's last mile, a goal lined up from a look, the watcher's VIEW on
 * a cursor left off you) is MAIN's VIEW like any other: its VIEW again already goes to MAIN (pressView), and it has the
 * hotbar and the BAG too (terrain/TerrainDock.tsx useViewBag). Without this it had neither, and nothing could be placed
 * or built there (owner, 2026-12-18: "I have no hotbar ... The bag is also gone").
 */
function claimMainView(): void {
  // Mid-ride too (a saved place's VIEW from the ride screen): it has the hotbar and the BAG, and VIEW again comes back
  // to the ride screen until the ride lands (pressView), then to MAIN.
  if (customModesApply() && currentPadMode() === 'view' && !useViewToggle.getState().fromMain) useViewToggle.setState({ fromMain: true, terrainFrom: null })
}

/**
 * VIEW HERE, on the SPECTATING bar and on an action in the CHAIN chip (hud/SpectateBar.tsx, hud/ChainExplorer.tsx): that
 * place becomes your VIEW (useCyberspace viewHere). Watching someone closes MAIN, so the pad is the old HOP's when it is
 * pressed there, and the VIEW it opens is MAIN's VIEW all the same, with its hotbar, BAG and PLACE HERE (claimMainView;
 * owner, 2026-12-24: "when i slectated an avatar then pressed "view here" my ui did not have the hotbar or bag or a
 * "place here" button"). From MAIN's own history MAIN's VIEW is remembered as it always was (notePadMode).
 */
export function viewHere(): void {
  const fromMain = currentPadMode() === 'terrain'
  useCyberspace.getState().viewHere()
  if (!fromMain) claimMainView()
}

/**
 * RETURN TO AVATAR, the one way back from any look (owner, 2026-12-14: "RETURN TO AVATAR from ANY view state always
 * restores the full interface and the mode the player was in"): the VIEWING bar's RETURN and its Escape, the ride's
 * look's RETURN, and V under a look over your history (viewKey). A hyperspace view lets go, the look ends with any history
 * stepped to under it (useCyberspace clearFocus), and past the tour MAIN or VIEW opens (viewOrMain). Returns the pad's
 * mode after.
 */
export function returnToAvatar(): PadMode {
  return crossing(backToAvatar)
}

function backToAvatar(): PadMode {
  if (rideScreenOn() && !rideLookUp()) { backToRide('go'); return currentPadMode() }
  if (useHyperspace.getState().viewOwned) exitHyperspaceView()
  const cs = useCyberspace.getState()
  if (cs.focus !== null) cs.clearFocus()
  viewOrMain()
  return currentPadMode()
}

/**
 * VIEW over the ride (owner, 2026-12-18: "while you are on a ride, which may take hours, it would be nice if you were
 * still able to go VIEW other stuff, just not be able to move"): from the ride screen, VIEW at your avatar as MAIN's VIEW
 * opens, with its hotbar and BAG. The ride's own look lets go first. Nothing in it moves you (store/rideScreen.ts).
 */
export function openRideView(): void {
  crossing(rideView)
}

function rideView(): void {
  if (useHyperspace.getState().viewOwned) exitHyperspaceView()
  let cs = useCyberspace.getState()
  if (cs.focus !== null) cs.clearFocus()
  cs = useCyberspace.getState()
  cs.viewAt({ ...ownStand(cs) }, cs.headPlane, VIEW_FOCUS_LABEL)
  if (useCyberspace.getState().viewing()) { useViewToggle.setState({ fromMain: true, terrainFrom: null }); useRideFrom.setState({ from: 'free' }) }
}

/**
 * Out of VIEW over the ride, back to the ride screen, under `face`'s HUD: the avatar on the line, or the ride's own look
 * for a ride proved here.
 */
export function backToRide(face: 'go' | 'view'): void {
  const b = useBuilder.getState()
  if (b.active && b.quiet && !buildHeld()) b.exit()
  if (useScan.getState().active) useScan.getState().exit(true)
  if (useHyperspace.getState().viewOwned) exitHyperspaceView()
  const cs = useCyberspace.getState()
  if (cs.focus !== null) cs.clearFocus()
  useViewToggle.setState({ fromMain: false, terrainFrom: null })
  useRideFrom.setState({ from: face })
  if (useRideRun.getState().progress !== null) rideLook()
}

/** Past the tour, a look standing over your own history: the CHAIN chip stepped back under a VIEW, a block view or a look. */
export function lookOverHistory(): boolean {
  const cs = useCyberspace.getState()
  return customModesApply() && cs.exploreIndex !== null && cs.spectate === null && (cs.focus !== null || useHyperspace.getState().viewOwned)
}

/**
 * The cursor onto `target` for a hop there: past the tour VIEW opens on it (from MAIN as the bottom row's VIEW does),
 * so holding HOP HERE or Space (owner, 2026-12-15) hops there; on the teaching list the cursor moves at your head,
 * HOP's way. Returns whether VIEW holds it.
 */
export function lineUpHop(target: Position, plane: Plane): boolean {
  if (!customModesApply()) return false
  const mode = currentPadMode()
  if (mode !== 'terrain' && mode !== 'view' && mode !== 'scan' && mode !== 'hop') return false
  openViewAt({ ...target }, plane, VIEW_FOCUS_LABEL)
  return useCyberspace.getState().viewing()
}

/**
 * VIEW there, the cursor on it and HOP HERE ready (owner, 2026-12-03: only MAIN and VIEW; a saved chunk, a GOAL or a
 * place you go to opens VIEW with the cursor set, and holding HOP HERE or Space hops there; Enter on the teaching
 * list). From MAIN, VIEW opens as the bottom row's VIEW does, so VIEW again comes back; from the old HOP past the tour
 * it is MAIN's VIEW all the same, with its hotbar and BAG (claimMainView). Nothing is signed.
 */
export function openViewAt(position: Position, plane: Plane, label: string, scaleExp?: number, how?: ViewHow): void {
  const fromMain = currentPadMode() === 'terrain'
  if (fromMain) openFreeView()
  useCyberspace.getState().viewAt(position, plane, label, scaleExp, how)
  if (!fromMain) claimMainView()
}

// The tour's pad (store/useDemo.ts setDemoPadHooks): handed in from here, so useDemo never loads padMode.
setDemoPadHooks({ mode: currentPadMode, pressView: () => { openFreeView() } })
