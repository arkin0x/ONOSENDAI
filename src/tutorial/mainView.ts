/**
 * mainView.ts: the tutorial's engine pieces for MAIN and VIEW (plan
 * tour-main-view 2.3). Past the tour there is only MAIN, which walks, and VIEW,
 * which looks from above with HOP HERE (owner, 2026-12-03). The tour is to
 * stand on the same two; this is what its script will need, registered here.
 * Past the basics the tour uses the MAIN home already (the choices and BUILD
 * SOMETHING: tutorial/script.ts, 2026-12-08); the rest is used by no step yet:
 *
 *   - waits: 'main' (in MAIN at your own head), 'view' (in VIEW; SCAN, VIEW's
 *     visor, counts), 'saved-chunk' (the dig chunk saved: store/starredChunks.ts),
 *     'scan-on' (SCAN's visor on). Each counts at once when already true;
 *   - homes (TutorialStep `home`): MAIN at your head, VIEW at your avatar;
 *   - MAIN as the engine reads it for `needsMain` (senseTutorialMain);
 *   - the VIEW aim (aimInView, effects 'view-aim-chunk' and 'view-aim-plot'):
 *     VIEW opens on the place with the cursor there at 2^0, so holding HOP
 *     HERE (or Enter) hops there, under the same rule as the old aim
 *     (director.ts aimAt): only from inside the tutorial's covering region,
 *     in its plane, so the hop it lines up is a short one;
 *   - 'face-box': MAIN's first-person view turned toward the green box once,
 *     as the step comes up (lib/walkLook.ts faceWalkToward).
 *
 * The engine (store/useTutorial.ts) imports none of the mode stores, which
 * read it; they are reached through what is registered here.
 */

import { registerTutorialEffect, registerTutorialHome, registerTutorialWatcher, senseTutorialMain, useTutorial } from '../store/useTutorial'
import { currentPadMode, enterTerrainMode, switchMode } from '../store/padMode'
import { openFreeView, openViewAt, pressView } from '../store/viewToggle'
import { closeFollow } from '../store/followView'
import { samePosition, useCyberspace, VIEW_FOCUS_LABEL, shownProof } from '../store/useCyberspace'
import { useTerrain } from '../store/useTerrain'
import { useScan } from '../store/useScan'
import { useBuilder } from '../store/useBuilder'
import { useShards } from '../store/useShards'
import { exitHyperspaceView, useHyperspace } from '../store/useHyperspace'
import { useStarredChunks } from '../store/starredChunks'
import { chunkKey, chunkOf } from '../lib/terrain/coords'
import { faceWalkToward, walkFacePending } from '../lib/walkLook'
import type { Position } from '../lib/space'
import { useTutorialStage } from './director'
import { PLOT_STAND } from './course'
import { chestCell, digChunk, inRegion, toWorld, type TutorialLayout } from './layout'

// --- where the player stands -----------------------------------------------------------------------------------

/** In MAIN at your own head: TERRAIN on (MAIN is the pad mode `terrain`), nobody watched, no history, no ride. */
export function inMain(): boolean {
  const cs = useCyberspace.getState()
  return currentPadMode() === 'terrain' && cs.spectate === null && cs.exploreIndex === null && cs.transit === null
}

/** In VIEW: the pad mode `view`, or `scan`, which is VIEW with its visor on. */
export function inView(): boolean {
  const mode = currentPadMode()
  return mode === 'view' || mode === 'scan'
}

/** Call `l` on any change of the stores the pad's mode is read from (padMode currentPadMode). */
function onModes(l: () => void): () => void {
  const offs = [useCyberspace.subscribe(l), useTerrain.subscribe(l), useScan.subscribe(l), useBuilder.subscribe(l)]
  return () => { for (const off of offs.splice(0)) off() }
}

const onStage = (l: () => void): (() => void) => useTutorialStage.subscribe(l)

/** Run `check` now and on every change of what `subscribe` watches, until it says done; then `onDone` once. */
function watchUntil(check: () => boolean, onDone: () => void, subscribe: Array<(l: () => void) => () => void>): () => void {
  let fired = false
  const offs: Array<() => void> = []
  const run = (): void => {
    if (fired || !check()) return
    fired = true
    for (const off of offs.splice(0)) off()
    onDone()
  }
  for (const sub of subscribe) offs.push(sub(run))
  run()
  return () => { for (const off of offs.splice(0)) off() }
}

senseTutorialMain({ inMain, subscribe: onModes })

// --- the waits -------------------------------------------------------------------------------------------------

registerTutorialWatcher('main', (onDone) => watchUntil(inMain, onDone, [onModes]))

registerTutorialWatcher('view', (onDone) => watchUntil(inView, onDone, [onModes]))

/** The dig chunk's key (tutorial/layout.ts digChunk, in the layout's plane), or null before the stage is in or for a layout with none. */
export function digChunkKey(layout: TutorialLayout | null = useTutorialStage.getState().layout): string | null {
  const dig = layout ? digChunk(layout) : null
  return layout && dig ? chunkKey(chunkOf(dig.base.x, dig.base.y, dig.base.z, layout.plane)) : null
}

registerTutorialWatcher('saved-chunk', (onDone) => watchUntil(() => {
  const key = digChunkKey()
  return key !== null && useStarredChunks.getState().keys.has(key)
}, onDone, [onStage, (l) => useStarredChunks.subscribe((s, prev) => { if (s.keys !== prev.keys) l() })]))

registerTutorialWatcher('scan-on', (onDone) => watchUntil(
  () => useScan.getState().active,
  onDone,
  [(l) => useScan.subscribe((s, prev) => { if (s.active !== prev.active) l() })],
))

// --- the homes -------------------------------------------------------------------------------------------------

/** Out of whatever holds the scene off your head: a friend watched, the chain's history, the hyperspace stop view, a plain look. */
function leaveLooks(): void {
  const cs = useCyberspace.getState()
  if (cs.spectate) cs.endSpectate()
  if (useCyberspace.getState().exploreIndex !== null) useCyberspace.getState().explore(null)
  if (useHyperspace.getState().viewOwned) exitHyperspaceView()
  const now = useCyberspace.getState()
  if (now.focus !== null && !now.viewing()) now.clearFocus(true)
}

/**
 * MAIN at your head: from VIEW as its lit VIEW goes back (viewToggle
 * pressView), from anywhere else the pad's own way into MAIN (padMode
 * enterTerrainMode, which says why in a toast when it cannot). Whether the
 * player stands in MAIN afterwards.
 */
export function standInMain(): boolean {
  closeFollow()
  if (inMain()) return true
  leaveLooks()
  if (inView()) pressView()
  if (currentPadMode() !== 'terrain') enterTerrainMode()
  return inMain()
}

/**
 * VIEW at your avatar: from MAIN as its VIEW button opens it, so VIEW again
 * goes back to MAIN; a VIEW looking elsewhere comes back to your avatar; from
 * the in-between state (the old HOP) VIEW opens at your head. Whether the
 * player is in VIEW afterwards.
 */
export function standInView(): boolean {
  leaveLooks()
  const cs = useCyberspace.getState()
  const mode = currentPadMode()
  if (mode === 'terrain') openFreeView()
  else if (mode === 'view' || mode === 'scan') {
    const f = cs.focus
    if (f && (!samePosition(f.position, cs.position) || f.plane !== cs.headPlane)) cs.viewAt({ ...cs.position }, cs.headPlane, VIEW_FOCUS_LABEL)
  } else if (mode === 'hop') cs.viewHere()
  else switchMode('view')
  return inView()
}

/**
 * What keeps MAIN shut that only time or the player ends: a ride under way, or something lined up to place (useTerrain
 * terrainRefusal). A friend watched, a look back or the Earth view standInMain ends itself.
 */
function mainWaits(): boolean {
  return useCyberspace.getState().transit !== null || useShards.getState().pending !== null
}

/**
 * The MAIN home: MAIN at once, or, while a ride or something lined up keeps it shut (NEXT pressed mid-ride, BACK with
 * the cards up), as soon as that ends, if the same step is still up and the player is in neither MAIN nor VIEW then
 * (review of the 2026-12-08 tour fix: the home ran once and left the player in the old HOP). Never tried while it
 * would only be refused, so no TERRAIN toast comes up over the card.
 */
function homeInMain(): void {
  if (!mainWaits()) { standInMain(); return }
  const index = useTutorial.getState().index
  const offs: Array<() => void> = []
  const stop = (): void => { for (const off of offs.splice(0)) off() }
  const check = (): void => {
    const t = useTutorial.getState()
    if (!t.active || t.index !== index || inMain() || inView()) { stop(); return }
    if (mainWaits()) return
    stop()
    // After the change that cleared it has run its course (a landing, a placement), never inside it; and only if the
    // step is still up and the player went nowhere meanwhile.
    queueMicrotask(() => {
      const now = useTutorial.getState()
      if (!now.active || now.index !== index || inMain() || inView()) return
      // Shut again meanwhile (a copy lined up anew, another ride): waited out again.
      if (mainWaits()) homeInMain()
      else standInMain()
    })
  }
  offs.push(
    useTutorial.subscribe((s, prev) => { if (s.index !== prev.index || s.active !== prev.active) check() }),
    useCyberspace.subscribe((s, prev) => { if (s.transit !== prev.transit) check() }),
    useShards.subscribe((s, prev) => { if (s.pending !== prev.pending) check() }),
  )
}

registerTutorialHome('main', homeInMain)
registerTutorialHome('view', () => { standInView() })

// --- the VIEW aim ----------------------------------------------------------------------------------------------

/**
 * VIEW on a place of the layout, the cursor on it at 2^0, so holding HOP HERE
 * (or Enter) hops there; from MAIN as its VIEW button opens it (viewToggle
 * openViewAt), so VIEW again goes back. Only from your own head (nobody
 * watched, no history, no ride, no proof running), and only from inside the
 * tutorial's covering region in its plane (director.ts aimAt's rule): a
 * player who wandered off is not handed a long route. Whether VIEW holds the
 * cursor there.
 */
export function aimInView(at: Position, layout: TutorialLayout): boolean {
  const cs = useCyberspace.getState()
  if (cs.spectate !== null || cs.exploreIndex !== null || cs.transit !== null || shownProof(cs).status === 'computing') return false
  if (cs.headPlane !== layout.plane || !inRegion(cs.position, layout.cover.base, layout.cover.height)) return false
  const mode = currentPadMode()
  if (mode !== 'terrain' && mode !== 'view' && mode !== 'scan' && mode !== 'hop') return false
  openViewAt({ ...at }, layout.plane, VIEW_FOCUS_LABEL, 0)
  if (useCyberspace.getState().plane !== layout.plane) useCyberspace.setState({ plane: layout.plane })
  const now = useCyberspace.getState()
  return now.viewing() && samePosition(now.cursor, at) && now.focus?.plane === layout.plane
}

/** A step effect that aims VIEW once at a place of the layout, as soon as it can: the stage in, and the player at their head in the cover (aimInView). */
export function aimViewOnce(place: (layout: TutorialLayout) => Position | null): () => (() => void) | void {
  return () => {
    let aimed = false
    const aim = (): void => {
      const layout = useTutorialStage.getState().layout
      if (aimed || !layout) return
      const at = place(layout)
      if (!at) return
      aimed = aimInView(at, layout)
      if (aimed) off()
    }
    const offs = [
      onStage(aim),
      useCyberspace.subscribe((s, prev) => {
        if (shownProof(s).status !== shownProof(prev).status || s.position !== prev.position || s.headPlane !== prev.headPlane || s.spectate !== prev.spectate || s.exploreIndex !== prev.exploreIndex || s.transit !== prev.transit) aim()
      }),
    ]
    const off = (): void => { for (const o of offs.splice(0)) o() }
    aim()
    return off
  }
}

/** The hop out to the dig chunk, through VIEW: where the player lands in it (layout.ts digChunk `stand`); a layout with none aims nothing. */
registerTutorialEffect('view-aim-chunk', aimViewOnce((layout) => digChunk(layout)?.stand ?? null))

/** Back to the course, through VIEW: the plot beside it. */
registerTutorialEffect('view-aim-plot', aimViewOnce((layout) => toWorld(layout.frame, PLOT_STAND.f, PLOT_STAND.r, PLOT_STAND.u)))

// --- facing the box --------------------------------------------------------------------------------------------

/** MAIN's view turned toward `at` from where you stand (lib/walkLook.ts faceWalkToward); false when you stand on it. */
export function faceToward(at: Position): boolean {
  const p = useCyberspace.getState().position
  const dir = { x: Number(at.x - p.x), y: Number(at.y - p.y), z: Number(at.z - p.z) }
  if (dir.x === 0 && dir.y === 0 && dir.z === 0) return false
  faceWalkToward(dir)
  return walkFacePending()
}

/**
 * The box step on MAIN (plan 2.3, "Face the box"): as the step comes up, once
 * the stage is in and the player stands in MAIN at their head in the layout's
 * plane, the first-person view turns toward the green box (the welcome
 * chest's cell, layout.ts chestCell), as the old box step's camera framed it.
 * Once only: the look is the player's from then on. A facing still not taken
 * by WALK when the step goes is asked away.
 */
registerTutorialEffect('face-box', () => {
  let faced = false
  const face = (): void => {
    const layout = useTutorialStage.getState().layout
    if (faced || !layout || !inMain() || useCyberspace.getState().headPlane !== layout.plane) return
    const c = chestCell(layout)
    faced = faceToward(toWorld(layout.frame, c.f, c.r, c.u))
    if (faced) off()
  }
  const offs = [onStage(face), onModes(face)]
  const off = (): void => { for (const o of offs.splice(0)) o() }
  face()
  return () => { off(); if (faced && walkFacePending()) faceWalkToward(null) }
})
