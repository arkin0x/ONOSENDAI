/**
 * placeToggle.ts - GO and VIEW while the placing cards are up (owner, 2026-12-09: "both GO and VIEW mode should look
 * the same ... put the GO/VIEW toggle button top right-aligned above the hide panel"). The toggle over the cards
 * (hud/DeployBar.tsx PlacingTop) takes the placement across to the other side, the same way both ways, so either side
 * is the one placing layout, with its hotbar and its toggle back.
 *
 * Nothing is lined up again (owner, 2026-12-11: "the hide setting cards reset completely when switching views ...
 * these should not reset and the card scroll position should not even change"): the very placement stays lined up the
 * whole way, so the cards stay up on the card they were on, with every setting. The placed point stays where it is
 * (owner: "going from VIEW to GO will reset any nudges you adjusted the shard by", "the object did not stay where it
 * was when going from VIEW to GO mode"):
 *
 *   - GO (MAIN) to VIEW: VIEW, and its placing session as the hotbar's PLACE opens it, with the build cursor on the
 *     placed point exactly (`buildExact`), so no zoom snaps it to a coarser grid.
 *   - VIEW to GO: the session stands down without ending the placement, MAIN, then the cards over MAIN with the aim on
 *     the placed point exactly, following the look from there at that offset (store/mainPlace.ts placeMainAt). Never
 *     refused (owner: "if I go into VIEW from GO (first person) then I can't go back into first person because it
 *     gives me an error 'too close to you'. this should never happen"): where MAIN could not aim there, the placement
 *     stays lined up where it was.
 *
 * For anything lined up (owner, 2026-12-18: "PLACE should be the same for all things"): the hotbar's own, the bag's, what
 * MAKE and the composers make, the workshop's PLACE IT, a MOVE, EDIT or ADD, a shard aimed into a chest, a seed, a
 * portal. Each one's way back on CANCEL or DONE is in the placement and the stores around it (the workshop, the bag, the
 * chest's composer), which the crossing never touches. Off, never a refusal, only while it is being sent, on a ride, or
 * while SELECT picks a portal's far end (the cursor is the pick then, not the placement). Watching someone, or looking
 * back along a chain, VIEW to GO comes back to your own head first.
 */

import { useCyberspace } from './useCyberspace'
import { pendingCorner, useShards } from './useShards'
import { useTerrain } from './useTerrain'
import { useBuilder } from './useBuilder'
import { currentPadMode, switchMode } from './padMode'
import { openFreeView, pressView, useViewToggle } from './viewToggle'
import { tourBuildsNothing } from './tourBuilds'
import { mainPlacing, placeMainAt } from './mainPlace'
import { linedUpHeld, useHotbarReturn } from './hotbarPlace'
import { placeCrossing, setPlaceCrossing } from './placeCrossing'
import { usePortalDraft } from './portalDraft'
import { usePlacing } from './placeSession'
import { rideUnderWay } from './rideRun'
import { buildAt, buildPlane, buildStepOf } from '../lib/buildCursor'
import { shardDeployPoint, type Position } from '../lib/space'

/** Which way the toggle goes now: to VIEW (from MAIN's cards), to GO (from VIEW's hotbar cards), or nowhere. */
export function placeToggleWay(): 'view' | 'go' | null {
  const sh = useShards.getState()
  if (placeCrossing() || sh.pending === null || sh.deployStatus === 'working' || tourBuildsNothing()) return null
  // On a ride there is no head of yours to walk from, and a ride cannot be ended: the toggle is off until it lands,
  // never a press that is refused (TERRAIN's "Wait until the ride lands", useTerrain.ts terrainRefusal). Any ride of
  // yours, a ride proved here or HOSAKA's included (store/rideRun.ts rideUnderWay): VIEW over the ride places, GO waits.
  if (rideUnderWay(useCyberspace.getState())) return null
  // SELECT picking where a portal leads: the cursor is the pick; CONFIRM or CANCEL first.
  if (usePortalDraft.getState().selecting !== null) return null
  if (mainPlacing()) return 'view'
  // VIEW's placing session, whatever lined it up (store/placeSession.ts): the hotbar's PLACE HERE, the bag, MAKE, MOVE.
  const b = useBuilder.getState()
  return b.active && b.quiet ? 'go' : null
}

/**
 * A placement whose VIEW was opened for it from MAIN (store/placeSession.ts usePlacing `fromMain`: a MOVE, EDIT or ADD
 * begun in MAIN) taken to GO: its session ends there, and with it that way back, which comes back with the session when
 * it is taken to VIEW again, so CANCEL there still goes back to MAIN (review of #1348). Forgotten when it ends.
 */
let fromMainKept = false
useShards.subscribe((s) => { if (s.pending === null && fromMainKept && !placeCrossing()) fromMainKept = false })

/** Why the toggle is off now, in a few words for its tooltip, or null when it is on. */
export function placeToggleOff(): string | null {
  if (placeToggleWay() !== null) return null
  const sh = useShards.getState()
  if (sh.deployStatus === 'working') return 'Sending. It finishes where you placed it'
  if (rideUnderWay(useCyberspace.getState())) return 'Wait until the ride lands'
  if (usePortalDraft.getState().selecting !== null) return 'Pick where the portal leads first'
  return null
}

/** Where what is lined up lands now, on either side: the build cursor at the STEP in force (as the deploy reads it). */
export function placedPointNow(): Position {
  const cs = useCyberspace.getState()
  const sh = useShards.getState()
  return shardDeployPoint(buildAt(cs), buildStepOf(cs), sh.deployHeight, pendingCorner(sh))
}

/** The next frame drawn, or a moment where none are (a test). */
const frame = (): Promise<void> => new Promise((r) => (typeof requestAnimationFrame === 'function' ? requestAnimationFrame(() => r()) : setTimeout(r, 16)))

/** Until `ok`, a frame at a time, for `ms` at most: whether it came. */
async function until(ok: () => boolean, ms: number): Promise<boolean> {
  const end = Date.now() + ms
  while (!ok()) {
    if (Date.now() > end) return false
    await frame()
  }
  return true
}

/** Whether `p` is still what is lined up (CANCEL or Esc meanwhile ended it; AGAIN's copy of it counts). */
function stillLined(p: unknown): boolean {
  const sh = useShards.getState()
  return sh.pending !== null && (sh.pending === p || sh.placedLast?.pending === sh.pending)
}

/** The toggle pressed: across to the other side, the very placement still lined up (see the file's head). */
export async function togglePlacing(): Promise<void> {
  const way = placeToggleWay()
  if (way === null) return
  setPlaceCrossing(way)
  try {
    if (way === 'view') await toView()
    else await toGo()
  } finally {
    setPlaceCrossing(null)
    // Ended while it crossed (CANCEL or Esc as it waited, or the fallback's cancel): MAIN's way back goes with it.
    if (useShards.getState().pending === null) fromMainKept = false
  }
}

/**
 * VIEW's placing session on `at` exactly, as the hotbar's PLACE in VIEW opens it (hotbarPlace.ts placeHeldFromView), with
 * TERRAIN's way back kept for the way home. False if no session came.
 */
function sessionInView(at: Position, plane: ReturnType<typeof buildPlane>, terrainFrom: ReturnType<typeof useViewToggle.getState>['terrainFrom'], held: boolean): boolean {
  useCyberspace.getState().aimView(at, plane)
  if (!useBuilder.getState().active) switchMode('build')
  if (!useBuilder.getState().active) return false
  // The hotbar's own placement goes home its way once it ends (hotbarPlace.ts backFromPlacing: VIEW, its hotbar, MAIN's
  // way back). Anything else keeps the VIEW the toggle opened from MAIN, with its hotbar, and its own way back.
  if (held) {
    useViewToggle.setState({ fromMain: false, terrainFrom: null })
    useHotbarReturn.setState({ on: true, terrainFrom })
  }
  // The placement is the cursor itself from here (useCyberspace `buildExact`): no zoom moves it.
  useCyberspace.setState({ cursor: { ...at }, buildExact: true, buildSettle: null })
  return true
}

/** GO to VIEW: VIEW on the placed point, and VIEW's placing session there, the placement as it stood. */
async function toView(): Promise<void> {
  const cs = useCyberspace.getState()
  const at = placedPointNow()
  const plane = cs.plane
  const terrainFrom = useTerrain.getState().from
  const p = useShards.getState().pending
  const held = linedUpHeld()
  openFreeView()
  const came = await until(() => useCyberspace.getState().viewing() || !stillLined(p), 1500)
  if (!stillLined(p)) return
  if (!came || !sessionInView(at, plane, terrainFrom, held)) {
    // VIEW never came (MAIN still up: the cards stay over it, where they were); anywhere else, nothing is lined up.
    if (currentPadMode() === 'terrain') placeMainAt(at)
    else useShards.getState().cancelDeploy()
    return
  }
  // A MOVE, EDIT or ADD begun in MAIN: back to MAIN again when it ends here.
  if (fromMainKept) { fromMainKept = false; usePlacing.setState({ fromMain: true }) }
}

/** VIEW to GO: VIEW's session stands down with the placement still lined up, MAIN, then its cards on the placed point. */
async function toGo(): Promise<void> {
  const cs = useCyberspace.getState()
  const at = placedPointNow()
  const plane = buildPlane(cs)
  const terrainFrom = useHotbarReturn.getState().terrainFrom
  const p = useShards.getState().pending
  const held = useHotbarReturn.getState().on
  fromMainKept = fromMainKept || usePlacing.getState().fromMain
  // The session off as its exit turns it off, but with the placement kept (useBuilder `exit` waits on what is lined up),
  // off first, so VIEW going is not read as the view ending under a live session.
  useHotbarReturn.setState({ on: false, terrainFrom: null })
  useBuilder.setState({ active: false, quiet: false, via: null, leftAvatar: false, scrub: null })
  // Watching someone, or looking back along a chain, since the session began: back to your own live head first, the
  // view staying where it is (useCyberspace endSpectate under a driven view), so TERRAIN never refuses with "Stop
  // watching first" or "Back to your live head first" (useTerrain.ts terrainRefusal).
  const now = useCyberspace.getState()
  if (now.spectate !== null || now.exploreIndex !== null) now.endSpectate()
  // VIEW from MAIN, so VIEW again is MAIN, with TERRAIN's way back as it was (viewToggle.ts pressView).
  useViewToggle.setState({ fromMain: true, terrainFrom })
  pressView()
  const came = await until(() => (currentPadMode() === 'terrain' && useTerrain.getState().active) || !stillLined(p), 3000)
  if (!stillLined(p)) return
  if (came) { placeMainAt(at); return }
  // MAIN never came: VIEW's session again, the placement where it stood; with no VIEW either, nothing is lined up.
  if (!useCyberspace.getState().viewing() || !sessionInView(at, plane, terrainFrom, held)) useShards.getState().cancelDeploy()
}
