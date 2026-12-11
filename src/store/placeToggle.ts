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
 * GO, VIEW stands on the aim as nudged; from VIEW, the aim stands as far off the cross as VIEW's cursor was moved
 * since the piece came over or was lined up there (viewBase). VIEW's STEP and zoom come back as they were, the next
 * time across. Only for the piece in hand on the hotbar, and never while it is being sent: anything else lined up
 * keeps the toggle off.
 */

import { create } from 'zustand'
import { useCyberspace } from './useCyberspace'
import { useShards } from './useShards'
import { headNow, letPlacementCross, useTerrain } from './useTerrain'
import { useBuilder } from './useBuilder'
import { currentPadMode } from './padMode'
import { pressView, useViewToggle } from './viewToggle'
import { tourBuildsNothing } from './tourBuilds'
import { beginMainPlacing, mainPlacing } from './mainPlace'
import { linedUpHeld, useHotbarReturn } from './hotbarPlace'
import { aimOffsetNow, holdAimOffset } from './cursorStep'
import { buildAt, buildPlane } from '../lib/buildCursor'
import type { Position } from '../lib/space'
import type { Plane } from 'cyberspace-core'

/** Which way the toggle goes now: to VIEW (from MAIN's cards), to GO (from VIEW's hotbar cards), or nowhere. */
export function placeToggleWay(): 'view' | 'go' | null {
  const sh = useShards.getState()
  if (crossing || sh.pending === null || sh.deployStatus === 'working' || tourBuildsNothing()) return null
  // The hotbar's own placement, nothing else lined up (hotbarPlace.ts linedUpHeld): the piece in hand, or the one
  // lined up before an empty slot was chosen to fill from the bag.
  if (!linedUpHeld()) return null
  if (mainPlacing()) return 'view'
  return useHotbarReturn.getState().on && useBuilder.getState().active ? 'go' : null
}

/** True from the toggle's press until the other side's cards are up: the cards keep the one placing layout meanwhile. */
let crossing = false

/** The same, for the bar to read (hud/DeployBar.tsx): it keeps the layout and the MOVE card while the modes change. */
export const usePlaceCrossing = create<{ on: boolean }>(() => ({ on: false }))

function setCrossing(on: boolean): void {
  crossing = on
  if (usePlaceCrossing.getState().on !== on) usePlaceCrossing.setState({ on })
}

/** Whether the toggle is taking the cards across now. */
export function placeCrossing(): boolean {
  return crossing
}

// TERRAIN refuses to open while something is lined up (useTerrain terrainRefusal), except under the toggle's crossing.
letPlacementCross(placeCrossing)

/**
 * Where VIEW's cursor stood when the piece came into VIEW (from GO: the cross it was nudged from; lined up in VIEW: the
 * cursor it was lined up at), so what it moved since is the nudge GO takes back.
 */
let viewBase: { at: Position; plane: Plane } | null = null

/** VIEW's STEP and zoom as the piece left VIEW, put back when it comes into VIEW again. */
let viewScale: { scaleExp: number; buildStep: number | null } | null = null

useShards.subscribe((s, prev) => {
  if (s.pending === prev.pending) return
  if (s.pending === null) { if (!crossing) { viewBase = null; viewScale = null } return }
  // A placement lined up in VIEW's session (not over MAIN, not AGAIN's copy, which goes on from where the last stood).
  if (prev.pending === null && !crossing && !mainPlacing() && useBuilder.getState().active) {
    const cs = useCyberspace.getState()
    viewBase = { at: { ...buildAt(cs) }, plane: buildPlane(cs) }
    viewScale = null
  }
})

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
  setCrossing(true)
  try {
    if (way === 'view') await toView()
    else await toGo()
  } finally {
    setCrossing(false)
  }
}

/** Whether what was lined up is still lined up (nothing sent, nothing ended it meanwhile). */
function stillLined(p: unknown): boolean {
  const sh = useShards.getState()
  return sh.pending !== null && (sh.pending === p || sh.placedLast?.pending === sh.pending)
}

/** GO to VIEW: VIEW on the aim, as nudged, and VIEW's placing session there, the placement as it stood. */
async function toView(): Promise<void> {
  const cs = useCyberspace.getState()
  const aim = cs.placeAim ? { ...cs.placeAim } : null
  const d = aimOffsetNow(cs)
  const plane = cs.plane
  const p = useShards.getState().pending
  const say = (w: string): void => useTerrain.getState().say(w)
  // MAIN goes (store/placeSession.ts lets the cards go on: the aim goes with MAIN, what is lined up stays).
  pressView()
  if (!(await until(() => useCyberspace.getState().viewing() || !stillLined(p), 1500)) || !stillLined(p)) {
    backOverMain(p, aim, d)
    say(NOT_ACROSS)
    return
  }
  if (aim) useCyberspace.getState().aimView(aim, plane)
  // VIEW's STEP and zoom as they were the last time this piece was in VIEW.
  if (viewScale) {
    const now = useCyberspace.getState()
    if (now.scaleExp !== viewScale.scaleExp) now.adjustScale(viewScale.scaleExp - now.scaleExp)
  }
  // The session on VIEW's cursor, as the hotbar's PLACE in VIEW opens it (hotbarPlace.ts placeHeldFromView), with
  // TERRAIN's way back kept for the way home.
  const terrainFrom = useViewToggle.getState().terrainFrom ?? useTerrain.getState().from
  if (!useBuilder.getState().active) useBuilder.getState().enter('deploy')
  if (!useBuilder.getState().active || !stillLined(p)) { say(NOT_ACROSS); return }
  useViewToggle.setState({ fromMain: false, terrainFrom: null })
  useHotbarReturn.setState({ on: true, terrainFrom })
  if (viewScale?.buildStep != null) useCyberspace.getState().setBuildStep(viewScale.buildStep)
  if (aim) viewBase = { at: { x: aim.x - BigInt(Math.round(d.x)), y: aim.y - BigInt(Math.round(d.y)), z: aim.z - BigInt(Math.round(d.z)) }, plane }
  await frame()
}

/** VIEW never came: the cards over MAIN again where they stood, if MAIN is still there; else nothing is lined up. */
function backOverMain(p: unknown, aim: Position | null, d: { x: number; y: number; z: number }): void {
  if (!stillLined(p)) return
  if (currentPadMode() === 'terrain' && aim && !beginMainPlacing()) {
    holdAimOffset(d, { x: aim.x - BigInt(Math.round(d.x)), y: aim.y - BigInt(Math.round(d.y)), z: aim.z - BigInt(Math.round(d.z)) })
    return
  }
  useShards.getState().cancelDeploy()
}

/** VIEW to GO: VIEW's session stands down with the placement still lined up, MAIN, then its cards at the crosshair. */
async function toGo(): Promise<void> {
  const cs = useCyberspace.getState()
  const at = buildAt(cs)
  const plane = buildPlane(cs)
  const d = viewBase && viewBase.plane === plane
    ? { x: Number(at.x - viewBase.at.x), y: Number(at.y - viewBase.at.y), z: Number(at.z - viewBase.at.z) }
    : { x: 0, y: 0, z: 0 }
  viewScale = { scaleExp: cs.scaleExp, buildStep: cs.buildStep }
  const p = useShards.getState().pending
  const r = useHotbarReturn.getState()
  const say = (w: string): void => useTerrain.getState().say(w)
  // The session off as its exit would turn it off, but with the placement kept (useBuilder `exit` waits on what is
  // lined up, and the view ending under a live session would cancel it): no way home runs, MAIN is where this goes.
  useHotbarReturn.setState({ on: false, terrainFrom: null })
  useBuilder.setState({ active: false, quiet: false, via: null, leftAvatar: false, scrub: null })
  // VIEW from MAIN, so VIEW again is MAIN, with TERRAIN's way back as it was (viewToggle.ts pressView).
  useViewToggle.setState({ fromMain: true, terrainFrom: r.terrainFrom })
  pressView()
  const came = await until(() => (currentPadMode() === 'terrain' && useTerrain.getState().active) || !stillLined(p), 3000)
  if (!came || !stillLined(p) || currentPadMode() !== 'terrain') {
    // Still in VIEW: its session back, the placement as it was. Anywhere else: nothing lined up, the piece on the hotbar.
    if (stillLined(p) && useCyberspace.getState().viewing()) {
      useBuilder.getState().enter('deploy')
      useHotbarReturn.setState({ on: true, terrainFrom: r.terrainFrom })
    } else if (stillLined(p)) useShards.getState().cancelDeploy()
    say(NOT_ACROSS)
    return
  }
  // Once TERRAIN stands and its crosshair has looked (two frames), so the aim starts at the cross, not your head.
  await frame()
  await frame()
  if (!stillLined(p) || currentPadMode() !== 'terrain') return
  const refused = beginMainPlacing()
  if (refused) { useShards.getState().cancelDeploy(); say(refused); return }
  const cross = useCyberspace.getState().placeAim ?? headNow()
  holdAimOffset(d, cross)
}
