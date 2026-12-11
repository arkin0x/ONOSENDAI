/**
 * placeToggle.ts - GO and VIEW while the placing cards are up (owner, 2026-12-09: "both GO and VIEW mode should look
 * the same ... put the GO/VIEW toggle button top right-aligned above the hide panel"). The toggle over the cards
 * (hud/DeployBar.tsx PlacingTop) takes the piece in hand across to the other side, the same way both ways, so either
 * side is the one placing layout, with its hotbar and its toggle back (review of the layout PR: carrying MAIN's
 * placement into VIEW, store/placeSession.ts, left the layout and had no way back):
 *
 *   - GO (MAIN) to VIEW: VIEW, looking where MAIN aimed, and the placing session there, as the hotbar's PLACE in VIEW.
 *   - VIEW to GO: the session stands down without ending the placement, MAIN, then the cards over MAIN at the crosshair
 *     once TERRAIN stands.
 *
 * Nothing is lined up again: the very placement stays lined up the whole way (owner, 2026-12-11, from his phone: "the
 * hide setting cards reset completely when switching views ... these should not reset and the card scroll position
 * should not even change"), so every card keeps its setting, the cards stay mounted on the card they were on, and
 * the MOVE offset goes with it (owner: "going from VIEW to GO will reset any nudges you adjusted the shard by"): from
 * GO, VIEW stands on the aim as nudged; from VIEW, the aim stands as far off the cross as the placement was moved in
 * VIEW since the piece came over or was lined up there (viewBase). VIEW's STEP and zoom come back as they were, the
 * next time across, and in VIEW the placement is held on its point exactly (`buildExact`), so no zoom on either side
 * snaps it to a coarser grid (review of #1202). Esc or CANCEL mid-way is a cancel, and nothing is said; a GO that MAIN
 * refuses ("Too close") goes back to VIEW with the placement as it stood, and says why. Only for the piece in hand on the hotbar, and never while it is being sent: anything else lined up
 * keeps the toggle off.
 */

import { useCyberspace } from './useCyberspace'
import { useShards } from './useShards'
import { headNow, useTerrain } from './useTerrain'
import { useBuilder } from './useBuilder'
import { currentPadMode, type PadMode } from './padMode'
import { pressView, useViewToggle } from './viewToggle'
import { tourBuildsNothing } from './tourBuilds'
import { beginMainPlacing, mainPlacing } from './mainPlace'
import { linedUpHeld, useHotbarReturn } from './hotbarPlace'
import { aimOffsetNow, holdAimOffset } from './cursorStep'
import { buildAt, buildPlane, buildStepOf } from '../lib/buildCursor'
import { deployPoint } from '../lib/space'
import { placeCrossing, setPlaceCrossing } from './placeCrossing'
import type { Position } from '../lib/space'
import type { Plane } from 'cyberspace-core'

/** Which way the toggle goes now: to VIEW (from MAIN's cards), to GO (from VIEW's hotbar cards), or nowhere. */
export function placeToggleWay(): 'view' | 'go' | null {
  const sh = useShards.getState()
  if (placeCrossing() || sh.pending === null || sh.deployStatus === 'working' || tourBuildsNothing()) return null
  // The hotbar's own placement, nothing else lined up (hotbarPlace.ts linedUpHeld): the piece in hand, or the one
  // lined up before an empty slot was chosen to fill from the bag.
  if (!linedUpHeld()) return null
  if (mainPlacing()) return 'view'
  return useHotbarReturn.getState().on && useBuilder.getState().active ? 'go' : null
}

// Whether the toggle is taking the cards across, and which way: store/placeCrossing.ts, read by the bar, the hotbar
// and TERRAIN's refusal too.
export { placeCrossing, usePlaceCrossing } from './placeCrossing'

/**
 * Where the placement stood when the piece came into VIEW (from GO: the cross it was nudged from; lined up in VIEW:
 * the point it was lined up at), so what it moved since is the nudge GO takes back. A placed point, not the cursor:
 * at a zoom past 2^0 the two differ (lib/space.ts deployPoint).
 */
let viewBase: { at: Position; plane: Plane } | null = null

/** VIEW's STEP and zoom as the piece left VIEW, put back when it comes into VIEW again. */
let viewScale: { scaleExp: number; buildStep: number | null } | null = null

/** Where what is lined up is placed now, on either side: the build cursor at the STEP in force (lib/space.ts). */
export function placedPointNow(): Position {
  const cs = useCyberspace.getState()
  return deployPoint(buildAt(cs), buildStepOf(cs), useShards.getState().deployHeight)
}

useShards.subscribe((s, prev) => {
  if (s.pending === prev.pending) return
  if (s.pending === null) { if (!placeCrossing()) { viewBase = null; viewScale = null } return }
  // A placement lined up in VIEW's session (not over MAIN, not AGAIN's copy, which goes on from where the last stood).
  if (prev.pending === null && !placeCrossing() && !mainPlacing() && useBuilder.getState().active) {
    viewBase = { at: placedPointNow(), plane: buildPlane(useCyberspace.getState()) }
    viewScale = null
  }
})

/** TERRAIN's way back (viewToggle.ts, hotbarPlace.ts useHotbarReturn). */
type TerrainFrom = PadMode | null

/** Said when the other side never came: nothing is lost, the piece is still on the hotbar. */
export const NOT_ACROSS = "Couldn't switch. It's still in your hotbar."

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

/** The toggle pressed: across to the other mode, the very placement still lined up (see the file's head). */
export async function togglePlacing(): Promise<void> {
  const way = placeToggleWay()
  if (way === null) return
  setPlaceCrossing(way)
  try {
    if (way === 'view') await toView()
    else await toGo()
  } finally {
    setPlaceCrossing(null)
  }
}

/** Whether what was lined up is still lined up (nothing sent, nothing ended it meanwhile: Esc and CANCEL end it). */
function stillLined(p: unknown): boolean {
  const sh = useShards.getState()
  return sh.pending !== null && (sh.pending === p || sh.placedLast?.pending === sh.pending)
}

/** `at` less `d` (gibsons), rounded to whole gibsons. */
function less(at: Position, d: { x: number; y: number; z: number }): Position {
  return { x: at.x - BigInt(Math.round(d.x)), y: at.y - BigInt(Math.round(d.y)), z: at.z - BigInt(Math.round(d.z)) }
}

/** GO to VIEW: VIEW on the aim, as nudged, and VIEW's placing session there, the placement as it stood. */
async function toView(): Promise<void> {
  const cs = useCyberspace.getState()
  const aim = cs.placeAim ? placedPointNow() : null
  const d = aimOffsetNow(cs)
  const plane = cs.plane
  const p = useShards.getState().pending
  // Said only while the placement is still lined up: Esc or CANCEL meanwhile ended it, and that is no failure.
  const say = (w: string): void => { if (stillLined(p)) useTerrain.getState().say(w) }
  // MAIN goes (store/placeSession.ts lets the cards go on: the aim goes with MAIN, what is lined up stays).
  pressView()
  if (!(await until(() => useCyberspace.getState().viewing() || !stillLined(p), 1500)) || !stillLined(p)) {
    say(NOT_ACROSS)
    backOverMain(p, aim, d)
    return
  }
  const terrainFrom = useViewToggle.getState().terrainFrom ?? useTerrain.getState().from
  if (!holdInView(aim, plane, terrainFrom) || !stillLined(p)) { say(NOT_ACROSS); return }
  if (aim) viewBase = { at: less(aim, d), plane }
  await frame()
}

/**
 * VIEW's placing session, as the hotbar's PLACE in VIEW opens it (hotbarPlace.ts placeHeldFromView), with TERRAIN's way
 * back kept for the way home, and VIEW's STEP and zoom as they were the last time this piece was in VIEW. The placement
 * stands on `at` exactly, at whatever zoom VIEW is at: the build cursor is the placement itself (`buildExact`, as
 * useBuilder holds it on a zoom), so no zoom, before or after, snaps it to that zoom's grid. False if no session came.
 */
function holdInView(at: Position | null, plane: Plane, terrainFrom: TerrainFrom): boolean {
  if (at) useCyberspace.getState().aimView(at, plane)
  if (viewScale) {
    const now = useCyberspace.getState()
    if (now.scaleExp !== viewScale.scaleExp) now.adjustScale(viewScale.scaleExp - now.scaleExp)
  }
  if (!useBuilder.getState().active) useBuilder.getState().enter('deploy')
  if (!useBuilder.getState().active) return false
  useViewToggle.setState({ fromMain: false, terrainFrom: null })
  useHotbarReturn.setState({ on: true, terrainFrom })
  if (viewScale?.buildStep != null) useCyberspace.getState().setBuildStep(viewScale.buildStep)
  if (at) useCyberspace.setState({ cursor: { ...at }, buildExact: true, buildSettle: null })
  return true
}

/** VIEW never came: the cards over MAIN again where they stood, if MAIN is still there; else nothing is lined up. */
function backOverMain(p: unknown, aim: Position | null, d: { x: number; y: number; z: number }): void {
  if (!stillLined(p)) return
  if (currentPadMode() === 'terrain' && aim && !beginMainPlacing()) {
    holdAimOffset(d, less(aim, d))
    return
  }
  useShards.getState().cancelDeploy()
}

/** VIEW to GO: VIEW's session stands down with the placement still lined up, MAIN, then its cards at the crosshair. */
async function toGo(): Promise<void> {
  const cs = useCyberspace.getState()
  const point = placedPointNow()
  const plane = buildPlane(cs)
  const d = viewBase && viewBase.plane === plane
    ? { x: Number(point.x - viewBase.at.x), y: Number(point.y - viewBase.at.y), z: Number(point.z - viewBase.at.z) }
    : { x: 0, y: 0, z: 0 }
  viewScale = { scaleExp: cs.scaleExp, buildStep: cs.buildStep }
  const p = useShards.getState().pending
  const r = useHotbarReturn.getState()
  const say = (w: string): void => { if (stillLined(p)) useTerrain.getState().say(w) }
  // The session off as its exit would turn it off, but with the placement kept (useBuilder `exit` waits on what is
  // lined up, and the view ending under a live session would cancel it): no way home runs, MAIN is where this goes.
  useHotbarReturn.setState({ on: false, terrainFrom: null })
  useBuilder.setState({ active: false, quiet: false, via: null, leftAvatar: false, scrub: null })
  // VIEW from MAIN, so VIEW again is MAIN, with TERRAIN's way back as it was (viewToggle.ts pressView).
  useViewToggle.setState({ fromMain: true, terrainFrom: r.terrainFrom })
  pressView()
  const came = await until(() => (currentPadMode() === 'terrain' && useTerrain.getState().active) || !stillLined(p), 3000)
  if (!came || !stillLined(p) || currentPadMode() !== 'terrain') {
    // Still in VIEW: its session back, the placement where it stood. Anywhere else: nothing lined up, the piece on
    // the hotbar. Ended meanwhile (Esc, CANCEL): nothing said.
    say(NOT_ACROSS)
    if (stillLined(p) && useCyberspace.getState().viewing()) {
      if (!holdInView(point, plane, r.terrainFrom)) useShards.getState().cancelDeploy()
    } else if (stillLined(p)) useShards.getState().cancelDeploy()
    return
  }
  // Once TERRAIN stands and its crosshair has looked (two frames), so the aim starts at the cross, not your head.
  await frame()
  await frame()
  if (!stillLined(p) || currentPadMode() !== 'terrain') return
  const refused = beginMainPlacing()
  if (refused) {
    // MAIN will not have it here ("Too close", back at the latest): VIEW again, the placement where it stood with
    // every setting, and the word why.
    await backIntoView(p, point, plane, r.terrainFrom)
    say(refused)
    return
  }
  const cross = useCyberspace.getState().placeAim ?? headNow()
  holdAimOffset(d, cross)
}

/** GO refused the placement: back into VIEW with it, as it stood; if VIEW does not come, nothing is lined up. */
async function backIntoView(p: unknown, point: Position, plane: Plane, terrainFrom: TerrainFrom): Promise<void> {
  setPlaceCrossing('view')
  pressView()
  const came = await until(() => useCyberspace.getState().viewing() || !stillLined(p), 1500)
  if (!stillLined(p)) return
  if (!came || !holdInView(point, plane, terrainFrom)) useShards.getState().cancelDeploy()
}
