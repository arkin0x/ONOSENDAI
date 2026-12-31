/**
 * padMode.ts - the pad's modes, the one ring the mode button turns, and the
 * WALK toggle beside it.
 *
 * HOP plans a move and COMMIT sends it; VIEW is a free look from your head;
 * WALK is first person, every press a step (store/useWalk.ts); BUILD places
 * things at a build cursor and never moves you (store/useBuilder.ts).
 *
 * The mode button in the commit slot goes HOP, VIEW, BUILD, SCAN and back to
 * HOP (arkinox, 2026-11-11; SCAN between BUILD and HOP, 2026-11-14). BUILD
 * starts where VIEW was looking (useBuilder `enter` keeps a driven view's
 * cursor), and SCAN where BUILD's cursor was (buildToScan). B, the Stash
 * panel's BUILD, a DEPLOY, EXIT and Esc go in and out of BUILD as they
 * always have, and out of BUILD is HOP (arkinox, 2026-11-17; useBuilder
 * `exit`); N goes in and out of SCAN (store/useScan.ts).
 *
 * WALK is not in the ring: it is a toggle in RECALL's slot (arkinox,
 * 2026-11-12). With the cursor on your avatar and nothing under way, in HOP,
 * VIEW or BUILD alike, that slot is WALK, dim, and the mode button is lit.
 * Pressing WALK lights it and dims the mode button, which keeps the mode
 * WALK was entered from (enterWalk). In WALK, the lit WALK or the dim mode
 * button goes back to that mode (leaveWalk), VIEW and BUILD at your avatar.
 * While steps wait on their proofs the slot is STOP, as before. With the
 * cursor off your avatar the slot is RECALL, which brings it home and stays
 * in the mode: VIEW (viewToAvatar), BUILD (useBuilder `toAvatar`), HOP
 * (useCyberspace `cancel`), and then WALK is back (`recall`).
 *
 * MODES (owner, 2026-11-24; store/modeOrder.ts) makes all of this the
 * default list: the player can put the modes in any order and switch some
 * off. The first place is the Toggle Mode, the second button in RECALL's
 * slot (WALK's place above). Below it is the ring: the Default Mode, where
 * the app starts (watchStartMode), and every other mode on after it, which
 * the mode button goes down through. A mode not in the ring (the toggle's,
 * or one switched off and asked for by name, as B asks for
 * BUILD) is a visit: the mode button is the way back, dim, as in WALK.
 * Going between two modes keeps the hand-offs above where the default ring
 * has them (BUILD where VIEW looked, SCAN where BUILD's cursor was), and
 * otherwise leaves the one mode for HOP at your head and enters the other
 * from there (switchMode). With the default list every press does exactly
 * what it did before.
 *
 * A switch into HOP keeps the cursor where it is, as every other switch does
 * (owner, 2026-11-24). It used to come home, a leftover of RETURN ending the
 * free view (#102), which the ring took over when it ended VIEW, BUILD and
 * SCAN for HOP. RECALL (or X) brings it home on demand.
 */

import { rideUnderWay } from './rideRun'
import { ownStand, samePosition, useCyberspace, VIEW_FOCUS_LABEL, shownProof, shownPlan } from './useCyberspace'
import { dropViewReturns, useBuilder } from './useBuilder'
import { copyLinedUp, useShards } from './useShards'
import { useWalk } from './useWalk'
import { regionAtOriginalSize, useRegion } from './useRegion'
import { landFly, useViewFly, viewFollow } from '../lib/viewFly'
import { askCameraSnap } from '../lib/cameraSnap'
import { buildPlane, placedCursor } from '../lib/buildCursor'
import { SCAN_FOCUS_LABEL, scanBuying, useScan } from './useScan'
import { customModesApply, effectiveModes, terrainTaught, modeInfo, modeRoles, nextInRing, useModes, type ModeId, type ModeRoles } from './modeOrder'
import { refuseTerrain, terrainRefusal, useTerrain } from './useTerrain'

export type PadMode = 'hop' | 'view' | 'walk' | 'build' | 'scan' | 'terrain'

/**
 * The mode the pad is in. WALK and BUILD never stand together: BUILD's view
 * takes you off your head, which ends WALK. SCAN is the standard VIEW made
 * SCAN's (store/useScan.ts), so it counts only while that view is up.
 */
export function padMode(walking: boolean, building: boolean, viewing: boolean, scanning = false, terrain = false): PadMode {
  // TERRAIN walks under WALK (store/useTerrain.ts): it is TERRAIN while it is on.
  if (terrain) return 'terrain'
  if (walking) return 'walk'
  if (building) return 'build'
  if (viewing && scanning) return 'scan'
  if (viewing) return 'view'
  return 'hop'
}

/** The pad's mode now, read from the stores. */
export function currentPadMode(): PadMode {
  const cs = useCyberspace.getState()
  // A placing session past the tour is VIEW to the player (store/placeSession.ts): the Builder works, no BUILD mode shows.
  const b = useBuilder.getState()
  return padMode(cs.walking, b.active && !b.quiet, cs.viewing(), useScan.getState().active, useTerrain.getState().active)
}

/**
 * A deploy lined up that leaving BUILD would cancel: that is CANCEL's (or
 * Escape's) to end (useBuilder `exit`), so the ring and WALK wait for it.
 * A copy lined up again after a placement is not one: leaving stands it down.
 */
export function buildHeld(shards = useShards.getState()): boolean {
  return shards.pending !== null && !copyLinedUp(shards)
}

/**
 * Out of BUILD and back to HOP: the mode ends, and the view it rode ends too,
 * so the camera is at your head (arkinox, 2026-11-17; useBuilder `exit`).
 * The build cursor stays where it is as HOP's cursor, as every other switch
 * of mode leaves it (owner, 2026-11-24: "when I switch to hop mode, the
 * cursor is recalled, but that isn't helpful"); RECALL brings it home.
 * Spectating, there is no HOP to go to: the scene goes back to watching
 * them. Nothing while a deploy is lined up.
 */
export function buildToHop(): void {
  useBuilder.getState().exit({ keepCursor: true })
}

/**
 * BUILD to SCAN (arkinox, 2026-11-14): BUILD ends, and SCAN starts where the
 * build cursor was, in its plane, at the zoom you are at: the standard VIEW
 * on that spot, made SCAN's. Nothing while a deploy is lined up (buildHeld).
 * Spectating, the spectation ends, as VIEW HERE ends it.
 */
export function buildToScan(): void {
  const b = useBuilder.getState()
  if (!b.active) return
  const before = useCyberspace.getState()
  const at = { ...placedCursor(before) }
  const plane = buildPlane(before)
  b.exit({ handoff: true })
  if (useBuilder.getState().active) return
  useCyberspace.getState().focusOn(at, plane, SCAN_FOCUS_LABEL, undefined, true, false, { view: true })
  useScan.getState().enter()
}

/**
 * SCAN to HOP: the mode ends, and the view it rode ends too, at the zoom you
 * are at, so the camera is at your head and the cursor stays where it is, as
 * BUILD's turn of the ring leaves it. A scan under way keeps running
 * (store/useScan.ts).
 */
export function scanToHop(): void {
  if (!useScan.getState().active) return
  useScan.getState().exit(false, true)
}

/**
 * VIEW left for a mode, not for a RETURN: a Nearby list, a door's card or
 * the Secrets list it came from stays shut (#675).
 */
function leaveViewForMode(): void {
  dropViewReturns()
}

/** VIEW to BUILD: BUILD starts where the view is looking (useBuilder `enter` keeps a driven view's cursor). */
function viewToBuild(): void {
  leaveViewForMode()
  useBuilder.getState().enter('build')
}

/**
 * BUILD to VIEW, for a list that puts VIEW after BUILD: BUILD ends, and VIEW
 * starts where the build cursor was, as SCAN does (buildToScan).
 */
function buildToView(): void {
  const b = useBuilder.getState()
  if (!b.active) return
  const before = useCyberspace.getState()
  const at = { ...placedCursor(before) }
  const plane = buildPlane(before)
  b.exit({ handoff: true })
  if (useBuilder.getState().active) return
  useCyberspace.getState().focusOn(at, plane, VIEW_FOCUS_LABEL, undefined, true, false, { view: true })
}

/**
 * VIEW ended, back to HOP at your head at the zoom you are at, the cursor
 * kept where it is (and where a fly not yet landed has taken it), as VIEW to
 * BUILD keeps it. With the cursor staying where it was left (owner item 58,
 * lib/viewFly.ts viewFollow) a fly takes it nowhere: the view comes home as
 * RECALL brings it (landFly home: the orbit restored, a pan recentred), and the
 * cursor never passes through the flown spot (review of #1230's phone fixes:
 * VIEW pressed with the view flown off and the cursor on you).
 */
function viewToHop(): void {
  const cs = useCyberspace.getState()
  if (!cs.viewing()) return
  landFly(!viewFollow.cursor && !useBuilder.getState().active && useViewFly.getState().flown)
  leaveViewForMode()
  useRegion.getState().exit()
  useCyberspace.getState().clearFocus(true, true)
}

/**
 * How long COMMIT ignores a press after a switch into HOP. The cursor is kept
 * now, so a switch into HOP with it off your avatar puts COMMIT in the slot
 * the mode button just stood in (hud/TouchControls.tsx). A quick second tap
 * meant to go on round the ring would land on COMMIT and sign a hop nobody
 * asked for; for this long it lands on nothing.
 */
export const HOP_COMMIT_SETTLE_MS = 600

/** When the pad last switched into HOP (switchMode). */
let hopAt = -Infinity

/** Whether a switch into HOP was too recent for a press on COMMIT to be meant for it (HOP_COMMIT_SETTLE_MS). */
export function commitSettling(now: number = Date.now()): boolean {
  return now - hopAt < HOP_COMMIT_SETTLE_MS
}

/** Out of `from` to HOP at your head. False when it could not (a deploy lined up in BUILD). `keepZoom`: TERRAIN leaves the zoom at its 2^0. */
function toHop(from: PadMode, keepZoom = false): boolean {
  // Mid-ride, out of WALK or TERRAIN (which walks under WALK) is a STOP first (rideOff).
  if ((from === 'walk' || from === 'terrain') && !rideOff()) return false
  if (from !== 'hop') hopAt = Date.now()
  switch (from) {
    case 'hop': return true
    case 'walk':
      leaves++
      useWalk.getState().exit({ land: true })
      return !useCyberspace.getState().walking
    case 'build':
      if (buildHeld()) return false
      buildToHop()
      return !useBuilder.getState().active
    case 'scan': scanToHop(); return !useScan.getState().active
    case 'view': viewToHop(); return !useCyberspace.getState().viewing()
    case 'terrain':
      void useTerrain.getState().exit(keepZoom ? { keepZoom } : undefined)
      return !useTerrain.getState().active && !useCyberspace.getState().walking
  }
}

/** Into `to` from HOP, the way each mode is entered from there. */
function fromHop(to: PadMode): void {
  switch (to) {
    case 'hop': return
    case 'view': useCyberspace.getState().viewHere(); return
    case 'build': useBuilder.getState().enter('build'); return
    case 'scan': useScan.getState().enter(); return
    case 'walk': enterWalk(); return
    case 'terrain': openTerrain('hop'); return
  }
}

/**
 * From the mode the pad is in to `to`. The default ring's hand-offs are kept
 * (HOP to VIEW, VIEW to BUILD where it looked, BUILD to SCAN at its cursor,
 * SCAN to HOP), as are the ones a list can add between the views (VIEW and
 * SCAN share their view; BUILD to VIEW at its cursor). Anything else leaves
 * the mode for HOP at your head and enters `to` from there. Nothing while a
 * deploy is lined up in BUILD (buildHeld). WALK is entered the pad's way
 * (enterWalk), so it remembers where it came from. `keepZoom`: out of
 * TERRAIN at the zoom on screen, not the one from before it (VIEW letting go
 * of you, store/viewToggle.ts openFreeView: the picture must not jump).
 */
export function switchMode(to: PadMode, opts?: { noFall?: boolean; keepZoom?: boolean }): void {
  const from = currentPadMode()
  if (from === to) return
  if (from === 'build' && buildHeld()) return
  if (to === 'walk') { enterWalk(opts); return }
  if (to === 'terrain') { enterTerrainMode(opts); return }
  if (from === 'walk' || from === 'terrain') {
    if (!toHop(from, opts?.keepZoom)) return
    fromHop(to)
    return
  }
  if (from === 'hop') { fromHop(to); return }
  if (from === 'view' && to === 'build') { viewToBuild(); return }
  if (from === 'view' && to === 'scan') { useScan.getState().enter(); return }
  if (from === 'build' && to === 'scan') { buildToScan(); return }
  if (from === 'build' && to === 'view') { buildToView(); return }
  if (from === 'scan' && to === 'view') { useScan.getState().exit(true); return }
  if (from === 'scan' && to === 'build') {
    useScan.getState().exit(true)
    if (useCyberspace.getState().viewing()) viewToBuild()
    else useBuilder.getState().enter('build')
    return
  }
  if (!toHop(from)) return
  fromHop(to)
}

/** What the way back is worked out from: the stores' memories and the list's roles (wayBack). */
export interface WayBackFacts {
  /** The mode WALK was entered from (useWalk `from`). */
  walkFrom: ModeId
  /** The mode TERRAIN was entered from (useTerrain `from`). */
  terrainFrom: ModeId
  /** The mode the second button was pressed from (useModes `back`). */
  back: ModeId | null
  /** The last ring mode the pad was in (useModes `lastRing`). */
  lastRing: ModeId | null
  roles: ModeRoles
}

/**
 * Where the way back from `current` goes, the one rule the dim mode button's
 * word and every way out (goBack, leaveWalk, leaveTerrain) follow, so the
 * word and the press never disagree (owner, 2026-11-30: TERRAIN the default
 * mode, WALK entered from it named HOP and went back to HOP).
 *
 * WALK goes back to the mode it was entered from, TERRAIN to the one it was
 * entered from, any other mode to the one the second button was pressed
 * from. A way back must be a mode the list has on: in the ring, or the
 * second button's own mode. One switched off (or never there) is passed
 * over for the last ring mode the pad was in, then the first ring mode that
 * is not `current`, the default mode first. A mode switched off in MODES
 * never shows on the pad as a way back.
 */
export function wayBack(current: PadMode, f: WayBackFacts): ModeId {
  const { ring, second, start } = f.roles
  const open = (m: ModeId | null): m is ModeId => m !== null && m !== current && (ring.includes(m) || m === second)
  const first = current === 'walk' ? f.walkFrom
    : current === 'terrain' ? f.terrainFrom
    // The second button's way back is a ring mode it was pressed from (pressSecond).
    : f.back && ring.includes(f.back) ? f.back : null
  if (open(first)) return first
  if (f.lastRing && f.lastRing !== current && ring.includes(f.lastRing)) return f.lastRing
  return ring.find((m) => m !== current) ?? start
}

/**
 * Where the dim mode button goes back to from a mode not in the ring, and
 * where EXIT, X or Esc leave WALK or TERRAIN for (wayBack, from the stores).
 */
export function backOf(current: PadMode = currentPadMode()): ModeId {
  const { back, lastRing } = useModes.getState()
  return wayBack(current, { walkFrom: useWalk.getState().from, terrainFrom: useTerrain.getState().from, back, lastRing, roles: modeRoles() })
}

/** Whether `mode` is in the ring the pad follows now. */
export function inRing(mode: PadMode = currentPadMode()): boolean {
  return modeRoles().ring.includes(mode)
}

/**
 * The mode button. In a ring mode, one step round the ring (with the
 * default list: HOP, VIEW, BUILD, SCAN, HOP). In any other mode, the dim
 * mode button: back to where that mode was entered from (backOf), as WALK
 * has gone back since 2026-11-12.
 */
export function cycleMode(): void {
  const cur = currentPadMode()
  const s = effectiveModes()
  if (!inRing(cur)) { goBack(); return }
  // WALK or TERRAIN in the ring, mid-ride: a STOP first (rideOff), once, before the ring is tried mode by mode.
  if ((cur === 'walk' || cur === 'terrain') && !rideOff()) return
  // A mode that will not open here (WALK while spectating, in history or in
  // transit) is passed over for the one after it, so the ring never sticks.
  let next = nextInRing(s, cur)
  for (let i = 0; i < s.order.length && next !== cur; i++) {
    switchMode(next)
    if (currentPadMode() !== cur) return
    next = nextInRing(s, next)
  }
}

/**
 * Out of a mode not in the ring, back to where it came from (backOf). WALK
 * the pad's way (leaveWalk). A way back that will not open here falls back
 * to the default mode, then to HOP, so the dim button never does nothing.
 */
export function goBack(): void {
  const cur = currentPadMode()
  if (cur === 'walk') { leaveWalk(); return }
  if (cur === 'terrain') { leaveTerrain(); return }
  const back = backOf(cur)
  useModes.setState({ back: null })
  for (const to of [back, modeRoles().start, 'hop' as const]) {
    if (to === cur) continue
    switchMode(to)
    if (currentPadMode() !== cur) return
  }
}

/**
 * The second button (RECALL's slot at rest): into its mode, remembering the
 * mode it was pressed from (WALK keeps it in useWalk `from`). In that mode,
 * the lit second button goes back (goBack).
 */
export function pressSecond(): void {
  const { second } = modeRoles()
  if (!second) return
  const cur = currentPadMode()
  if (cur === second) { goBack(); return }
  if (second === 'walk') { enterWalk(); return }
  // TERRAIN keeps its own way back (useTerrain `from`, set on the way in), which the mode button names.
  if (second === 'terrain') { enterTerrainMode(); return }
  // The way back is a ring mode: from a mode outside it, where that one goes back to.
  const back = inRing(cur) ? cur : backOf(cur)
  switchMode(second)
  if (currentPadMode() === second) useModes.setState({ back })
}

/**
 * Keep the last ring mode the pad was in (backOf), as the pad changes mode.
 * Returns what stops it (App).
 */
export function watchLastRing(): () => void {
  let was: PadMode | null = null
  const note = (): void => {
    const now = currentPadMode()
    if (now === was || enteringTerrain) return
    was = now
    if (inRing(now) && useModes.getState().lastRing !== now) useModes.setState({ lastRing: now })
    // The second button's way back lasts only while its mode does: left another way (N, B, Esc), it is forgotten.
    if (useModes.getState().back !== null && now !== modeRoles().second) useModes.setState({ back: null })
  }
  const offs = [useCyberspace.subscribe(note), useBuilder.subscribe(note), useScan.subscribe(note), useTerrain.subscribe(note)]
  note()
  return () => { for (const off of offs) off() }
}

/**
 * The keys that go straight to a mode (owner, 2026-11-24: "H = HOP, V = VIEW,
 * Y = WALK"), beside B (BUILD) and N (SCAN). By event code, so a keyboard
 * layout's letters do not move them.
 */
export const MODE_HOTKEYS: Readonly<Record<string, ModeId>> = { KeyH: 'hop', KeyV: 'view', KeyY: 'walk' }

/**
 * Whether a key may open `to` by name now. A mode the player switched off in
 * MODES is only out of the turns (owner, 2026-11-24: "so they aren't part of
 * the rotation"), so its key still opens it, as B and N always have. Only
 * where the player's list does not apply (the newcomer view, a tour run) does
 * the list taught there decide: a mode off in it is not yet allowed. /demo is
 * not one of them (store/modeOrder.ts customModesApply): it runs on MAIN and
 * VIEW. TV hears no keys at all.
 */
export function modeKeyAllowed(to: ModeId): boolean {
  return customModesApply() || !effectiveModes().off.includes(to)
}

/**
 * H, V or Y: straight into that mode, switched off in MODES or not, as B and
 * N go (modeKeyAllowed). In it already: nothing.
 * WALK goes in the pad's way (enterWalk, which keeps where it came from),
 * the others through switchMode, so the ring and the toggle slot are moved
 * no more than B or N moves them: the dim way back is what watchLastRing
 * kept. Into VIEW or WALK only at rest, as the pad offers them and N goes;
 * out of WALK with steps still to prove, the first press stops them and the
 * second leaves, as X does. True when the pad is in that mode after.
 */
export function hotkeyMode(to: ModeId): boolean {
  if (!modeKeyAllowed(to)) return false
  const cur = currentPadMode()
  if (cur === to) return true
  const cs = useCyberspace.getState()
  // Out of WALK as X leaves it: steps still to prove (or a fall in the air)
  // are stopped by the first press, and the second leaves; a slip of a key
  // never drops a walk's unproved steps.
  if (cur === 'walk') {
    // Mid-ride, the switch is a STOP first, and goes on when nothing else of the walk is left to land (rideOff).
    if (!rideOff()) return false
    const walk = useWalk.getState()
    if (walk.behind > 0 || walk.open !== null || walk.falling || cs.proof.status === 'computing') { walk.stop(); return false }
  }
  // Into a mode other than HOP only at rest, as the pad offers it and N goes:
  // nothing being placed, no proof computing, and from HOP nothing lined up
  // and the cursor on your avatar. HOP itself is always the way back.
  if (to !== 'hop') {
    if (useShards.getState().pending || shownProof(cs).status === 'computing') return false
    if (cur === 'hop' && !(cs.atHead() && shownPlan(cs) === null && samePosition(cs.cursor, ownStand(cs)))) return false
  }
  if (to === 'walk') enterWalk()
  else switchMode(to)
  return currentPadMode() === to
}

/**
 * WALK from the pad (arkinox, 2026-11-12), from HOP, VIEW, BUILD or SCAN, kept as
 * the mode to go back to. WALK is first person at your head, so VIEW's view
 * ends (useWalk `enter`) and BUILD ends as the ring ends it (buildToHop).
 * Nothing while a deploy is lined up in BUILD, which is PLACE's or CANCEL's
 * to settle (buildHeld), nor off your own head (spectating, in history, in
 * hyperspace transit), where there is no head to walk from.
 */
export function enterWalk(opts?: { noFall?: boolean }): void {
  const from = currentPadMode()
  if (from === 'walk') return
  const cs = useCyberspace.getState()
  if (cs.spectate !== null || cs.exploreIndex !== null || rideUnderWay(cs)) return
  // From TERRAIN (which walks under WALK): TERRAIN ends first, and WALK goes back to TERRAIN, as it goes
  // back to any mode it was entered from (owner, 2026-11-30: it went back to HOP, which was not even on).
  if (from === 'terrain') {
    if (!toHop('terrain')) return
    useWalk.getState().enter(opts)
    if (useCyberspace.getState().walking) useWalk.setState({ from })
    return
  }
  if (from === 'build') {
    if (buildHeld()) return
    buildToHop()
    if (useBuilder.getState().active) return
  }
  if (from === 'view' || from === 'scan') leaveViewForMode()
  if (from === 'scan') useScan.getState().exit(true)
  useWalk.getState().enter(opts)
  if (useCyberspace.getState().walking) useWalk.setState({ from })
}

/**
 * Leaving WALK mid-ride is a STOP first (arkinox, 2026-12-02: "if you
 * switch to VIEW, that should be like pressing stop"): the ride is
 * cancelled, nothing of it published, and you are back on the boarding
 * spot (useWalk stopPressed). True when the way out may go on: no ride, or
 * a ride cancelled with nothing else of the walk left to land. While the
 * steps that brought you to the boarding spot are still landing, WALK
 * stays for this press so they can land; the next press leaves as it would
 * have without a ride (a mode key stops steps still to prove first, the
 * pad's way out drops them).
 */
export function rideOff(): boolean {
  const walk = useWalk.getState()
  if (!walk.riding) return true
  walk.stopPressed()
  const w = useWalk.getState()
  return w.behind === 0 && w.open === null && w.running === null && !w.falling && useCyberspace.getState().proof.status !== 'computing'
}

/** How many times WALK has been left the pad's way (leaveWalk), so SET EYE's TRY WALK can tell that from any other end (store/tryEye.ts). */
let leaves = 0
export const walkLeaves = (): number => leaves

/**
 * Out of WALK, back to the mode it was entered from (backOf, the mode the
 * dim mode button names), at once, every time: the walk ends, and its
 * moves not yet on the chain land behind the switch (useWalk exit, THE
 * DRAIN; movement anchoring, 2026-12-18), then VIEW, BUILD, SCAN or
 * TERRAIN comes back on at your avatar. TERRAIN keeps its own way back
 * from before the walk.
 */
export function leaveWalk(): void {
  if (!rideOff()) return
  leaves++
  const back = backOf('walk')
  const terrainFrom = useTerrain.getState().from
  useWalk.getState().exit({ land: true })
  if (useCyberspace.getState().walking) return
  if (back === 'terrain') openTerrain(terrainFrom === 'walk' || terrainFrom === 'terrain' ? 'hop' : terrainFrom)
  else if (back !== 'hop') fromHop(back)
}

/** RECALL's way back behind you, handed in by store/viewToggle.ts (which loads this module): whether it took you there. */
let recallBehind: () => boolean = () => false
export function setRecallBehind(f: () => boolean): void {
  recallBehind = f
}

/**
 * RECALL in VIEW (arkinox, 2026-11-12): the cursor, and the view with it,
 * home to your avatar, still in VIEW and at the zoom you are at; from a far
 * look (useCyberspace farLook), at the zoom from before it (owner,
 * 2026-12-11). BUILD's
 * is useBuilder `toAvatar`, the same move. A fly not yet landed lands
 * first, so it cannot carry the cursor off again. What the view was a look
 * at goes as the old RECALL's RETURN let it go: the pin, and the Nearby
 * list, door card or Secrets list a later RETURN would have reopened.
 *
 * Past the tour, with the cursor already on your avatar, home is behind
 * you (owner, 2026-12-21: "VIEW should open behind you always";
 * setRecallBehind), at the controls again. With the cursor off your avatar
 * the cursor comes home first and VIEW stays (owner, 2026-12-27: "when my
 * cursor is not on my avatar, pressing recall should return my cursor to my
 * avatar, not exit cursor mode back to 3rd person"); the next RECALL goes
 * behind you. SCAN, a placing session and region mode keep the RECALL they had.
 */
export function viewToAvatar(): void {
  const cs = useCyberspace.getState()
  if (!cs.viewing()) return
  if (cursorOnAvatar(cs) && recallBehind()) return
  viewHome()
}

/** Whether the cursor stands on your avatar: RECALL in VIEW goes behind you from there, and brings it home from anywhere else. */
export function cursorOnAvatar(cs: Parameters<typeof ownStand>[0] = useCyberspace.getState()): boolean {
  return samePosition(cs.cursor, ownStand(cs))
}

/** VIEW and its cursor home to your avatar, still free: viewToAvatar's move, and a ride's landing in VIEW (store/rideScreen.ts). */
export function viewHome(): void {
  // Instant: the next frame cuts the camera home, no glide from where the cursor was (lib/cameraSnap.ts; owner, item 20).
  askCameraSnap()
  landFly(true)
  leaveViewForMode()
  const cs = useCyberspace.getState()
  cs.clearPin()
  // From a far look (EARTH, CYBERSPACE, a block from a number: a look that changed the zoom itself, useCyberspace
  // farLook), home at the zoom you had before the look (owner, 2026-12-11: "recall from a far look like earth brings
  // you home at the zoom you had before the look, the way X does"). Otherwise at the zoom you are at, a hand zoom kept.
  const back = cs.farLook ?? undefined
  cs.focusOn(ownStand(cs), cs.plane, VIEW_FOCUS_LABEL, back, true, false, { view: true })
  // Home: no far look any more (focusOn would have kept the one going on).
  useCyberspace.setState({ farLook: null })
}

/**
 * RECALL on the pad, outside WALK. A proof, a route or a cloud job is
 * stopped first (useCyberspace `cancel`), as the STOP on the button says;
 * not a SCAN's HOSAKA purchase, which is no move and finishes (useScan).
 * A grown region is RESET (useRegion `resetSize`). Otherwise the cursor comes home and the mode stays: BUILD's
 * build cursor (`toAvatar`), VIEW's (viewToAvatar), HOP's (`cancel`). In
 * region mode, as X: the cursor back to where region mode started
 * (`collapseToEntry`); already there, region mode ends and the cursor comes
 * home, still in VIEW, so RECALL never stands on screen doing nothing.
 */
export function recall(): void {
  const cs = useCyberspace.getState()
  const region = useRegion.getState()
  // A SCAN's HOSAKA purchase is not a move: RECALL leaves it to finish (store/useScan.ts).
  const cloudBusy = cs.cloud.status !== 'idle' && !scanBuying()
  // A ride's work is not RECALL's (nor X's) to stop: the ride's bar has its own CANCEL, two presses (hud/HyperspaceBar.tsx).
  const ride = rideUnderWay(cs)
  if (!ride && (shownProof(cs).status === 'computing' || cloudBusy || shownPlan(cs) !== null)) { cs.cancel(); return }
  if (region.active && !regionAtOriginalSize(region)) { region.resetSize(); return }
  if (useBuilder.getState().active) { useBuilder.getState().toAvatar(); return }
  if (cs.viewing()) {
    if (region.active && region.entry && !samePosition(cs.cursor, region.entry)) { region.collapseToEntry(); return }
    region.exit()
    viewToAvatar()
    return
  }
  if (ride) return
  cs.cancel()
}

/**
 * TERRAIN on, remembering `from` (useTerrain `from`): where EXIT, T, Esc and
 * the lit second button go back to (leaveTerrain), and what the dim mode
 * button names meanwhile, as WALK keeps its own `from`.
 */
function openTerrain(from: PadMode, opts?: { noFall?: boolean }): void {
  useTerrain.setState({ from })
  void useTerrain.getState().enter(opts)
}

/**
 * TERRAIN from anywhere: the pad's ring or second button, the build bar's
 * TERRAIN, T while building, MODES. The mode you are in ends the way the
 * ring ends it (BUILD to HOP, VIEW and SCAN let their view go), and is kept
 * as the way back. Refused in a short toast where there is no head of yours
 * to walk from (spectating, in history, in transit) or while something is
 * lined up to place. `noFall`: in the air under GRAVITY you hang there until
 * the first press, so opening it moves nobody (useWalk `enter`).
 */
export function enterTerrainMode(opts?: { noFall?: boolean }): boolean {
  const from = currentPadMode()
  if (from === 'terrain') return true
  // The newcomer view and a tour run keep to the teaching list, which has TERRAIN off: not by its key or button either,
  // except on a tour step that teaches it (the blocks steps, tutorial/terrainRoute.ts). /demo and TV are off the list.
  if (!customModesApply() && !terrainTaught()) return false
  const why = terrainRefusal()
  if (why) { refuseTerrain(why); return false }
  if (from === 'build' && buildHeld()) return false
  // The modes passed through on the way in (HOP, WALK under TERRAIN) are not stops of the ring's (watchLastRing).
  enteringTerrain = true
  try {
    // From WALK the walk goes on (TERRAIN is WALK with tools): its steps waiting on proofs are kept, not dropped.
    if (from !== 'walk' && !toHop(from)) return false
    openTerrain(from, opts)
    return true
  } finally {
    enteringTerrain = false
  }
}

/** True while TERRAIN is being entered: the pad passes through HOP and WALK, which are not the ring's stops. */
let enteringTerrain = false

/**
 * EXIT, T, Esc or the lit second button in TERRAIN: back to the mode it was
 * entered from, never HOP in its place (owner, 2026-11-24: "the main mode
 * button turns to hop even when it wasnt hop before. it should remain what it
 * was before"). From WALK the walk goes on, with WALK's own way back intact;
 * from VIEW, BUILD or SCAN that mode opens again at your avatar.
 */
export function leaveTerrain(): void {
  // The mode the dim mode button names (backOf): where TERRAIN was entered from, while the list has it on.
  const back = backOf('terrain')
  if (back === 'walk') { void useTerrain.getState().exit({ keepWalking: true }); return }
  if (!toHop('terrain')) return
  if (back !== 'hop' && back !== 'terrain') fromHop(back)
}

/** The word of the mode the mode button goes to from TERRAIN: the next in the ring, or the way back when TERRAIN is not in it. */
export function nextModeWord(): string {
  const cur: PadMode = 'terrain'
  const next = inRing(cur) ? nextInRing(effectiveModes(), cur) : backOf(cur)
  return modeInfo(next).word
}
