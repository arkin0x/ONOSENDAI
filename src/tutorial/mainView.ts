/**
 * mainView.ts: the tutorial's engine pieces for MAIN and VIEW (plan
 * tour-main-view 2.3). There is only MAIN, which walks, and VIEW, which looks
 * from above with HOP HERE (owner, 2026-12-03), and the tour stands on the
 * same two from its first card (2026-12-22). 'saved-chunk', 'scan-on' and
 * 'face-box' are used by no step yet:
 *
 *   - waits: 'main' (in MAIN at your own head), 'view' (in VIEW; SCAN, VIEW's
 *     visor, counts), 'saved-chunk' (the dig chunk saved: store/starredChunks.ts),
 *     'scan-on' (SCAN's visor on). Each counts at once when already true;
 *   - homes (TutorialStep `home`): MAIN at your head, VIEW at your avatar;
 *   - MAIN as the engine reads it for `needsMain` (senseTutorialMain);
 *   - the VIEW aim (aimInView, effects 'view-aim-chunk' and 'view-aim-plot'):
 *     VIEW opens on the place with the cursor there at 2^0, so holding HOP
 *     HERE (or Space) hops there, only from inside the tutorial's covering
 *     region, in its plane, so the hop it lines up is a short one. It is kept lined
 *     up while the step waits (lineUpInView), so a hop that landed elsewhere,
 *     or RECALL, never leaves a hop step with no HOP HERE;
 *   - 'back-to-main': RECALL brings the camera behind you and VIEW goes on to
 *     first person (store/followView.ts), so once behind the card says VIEW;
 *   - 'face-box': MAIN's first-person view turned toward the green box once,
 *     as the step comes up (lib/walkLook.ts faceWalkToward); 'face-course':
 *     the same down the course, as the gravity step comes up.
 *
 * The engine (store/useTutorial.ts) imports none of the mode stores, which
 * read it; they are reached through what is registered here.
 */

import { registerTutorialEffect, registerTutorialHome, registerTutorialWatcher, senseTutorialMain, useTutorial } from '../store/useTutorial'
import { currentPadMode, enterTerrainMode, switchMode } from '../store/padMode'
import { openFreeView, openViewAt, pressView } from '../store/viewToggle'
import { closeFollow, following, useFollowView } from '../store/followView'
import { ownStand, samePosition, useCyberspace, VIEW_FOCUS_LABEL, shownProof } from '../store/useCyberspace'
import { useTerrain } from '../store/useTerrain'
import { useShip } from '../store/useShip'
import { useScan } from '../store/useScan'
import { useBuilder } from '../store/useBuilder'
import { useShards } from '../store/useShards'
import { exitHyperspaceView, useHyperspace } from '../store/useHyperspace'
import { HOP_HOLD_MS, useHopHold } from '../store/hopHold'
import { useStarredChunks } from '../store/starredChunks'
import { chunkKey, chunkOf } from '../lib/terrain/coords'
import { generateChunk } from '../lib/terrain/blocksClient'
import { groundWriteRevision } from '../lib/terrain/groundRevision'
import { digPocket } from './digPocket'
import { faceWalkToward, walkFacePending } from '../lib/walkLook'
import type { Position } from '../lib/space'
import { create } from 'zustand'
import { useTutorialStage } from './director'
import { courseToWorld, PLOT_STAND } from './course'
import { backToChestNote, CONTROLS, HOP_FROM_BEHIND, hopFromMainNote, KEEP_HOLDING, ownEyesNote, viewNextNote } from './controls'
import { touchCapable } from '../terrain/TerrainDock'
import { chestCell, digChunk, inRegion, regionBase, toWorld, type TutorialLayout } from './layout'

// --- where the player stands -----------------------------------------------------------------------------------

/** In MAIN at your own head: TERRAIN on (MAIN is the pad mode `terrain`), nobody watched, no history, no ride. */
export function inMain(): boolean {
  const cs = useCyberspace.getState()
  return currentPadMode() === 'terrain' && cs.spectate === null && cs.exploreIndex === null && cs.transit === null
}

/** In MAIN through your own eyes, where its tools work: not with VIEW behind you (store/followView.ts), which MAIN goes on under. */
export const ownEyes = (): boolean => inMain() && !following()

/** On foot, not in a ship: MAIN's arrows are the ship's throttle in the seat, so a card about walking waits for you to get out. */
export const onFoot = (): boolean => useShip.getState().seated === null

/** In a free VIEW: the pad mode `view`, or `scan`, which is VIEW with its visor on. */
export function inView(): boolean {
  const mode = currentPadMode()
  return mode === 'view' || mode === 'scan'
}

/** Call `l` on any change of the stores the pad's mode is read from (padMode currentPadMode). */
function onModes(l: () => void): () => void {
  const offs = [useCyberspace.subscribe(l), useTerrain.subscribe(l), useScan.subscribe(l), useBuilder.subscribe(l), useFollowView.subscribe(l)]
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

/**
 * Calls `then` once the player is in first person on foot, now or later. RECALL opens MAIN and only then puts VIEW behind you
 * (store/viewToggle.ts recallBehindYou), so a change is read once the press that made it is over.
 */
export function whenOwnEyes(then: () => void): () => void {
  let over = false
  const check = (): void => { if (!over && ownEyes() && onFoot()) { over = true; off(); then() } }
  const later = (): void => queueMicrotask(check)
  const offs = [onModes(later), useShip.subscribe((s, prev) => { if (s.seated !== prev.seated) later() })]
  const off = (): void => { for (const o of offs.splice(0)) o() }
  check()
  return () => { over = true; off() }
}

registerTutorialWatcher('main', whenOwnEyes)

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
  } else if (mode === 'hop') openViewAt({ ...cs.position }, cs.headPlane, VIEW_FOCUS_LABEL)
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
 * How far off a hop is still lined up for a player who landed outside the tutorial's covering region: within one aligned
 * cube of this height of the place, a hop anyone's device proves in seconds. Past it they have gone travelling.
 */
const LINE_UP_HEIGHT = 16
/**
 * How long after a hop is lined up a move of the cursor is a tap meant for the step before, ms (the view has just
 * changed under the finger). Counted from when the new view is first drawn: a slow phone shows it late.
 */
export const STRAY_TAP_MS = 3000

/**
 * VIEW on a place of the layout, the cursor on it at 2^0, so holding HOP HERE
 * (or Enter) hops there; from MAIN as its VIEW button opens it (viewToggle
 * openViewAt), so VIEW again goes back. Only from your own head (nobody
 * watched, no history, no ride, no proof running), and only from inside the
 * tutorial's covering region in its plane, or near enough to the place (LINE_UP_HEIGHT): a
 * player who wandered off is not handed a long route. Whether VIEW holds the
 * cursor there.
 */
export function aimInView(at: Position, layout: TutorialLayout): boolean {
  const cs = useCyberspace.getState()
  if (cs.spectate !== null || cs.exploreIndex !== null || cs.transit !== null || shownProof(cs).status === 'computing') return false
  if (cs.headPlane !== layout.plane) return false
  if (!inRegion(cs.position, layout.cover.base, layout.cover.height) && !inRegion(cs.position, regionBase(at, LINE_UP_HEIGHT), LINE_UP_HEIGHT)) return false
  const mode = currentPadMode()
  if (mode !== 'terrain' && mode !== 'view' && mode !== 'scan' && mode !== 'hop') return false
  openViewAt({ ...at }, layout.plane, VIEW_FOCUS_LABEL, 0)
  if (useCyberspace.getState().plane !== layout.plane) useCyberspace.setState({ plane: layout.plane })
  const now = useCyberspace.getState()
  return now.viewing() && samePosition(now.cursor, at) && now.focus?.plane === layout.plane
}

/**
 * Whether HOP HERE was let go before its bar was full, told to `tell` as it happens, and false again as the next hold
 * starts or a hop goes. The finger, the mouse and Space all hold the same bar (store/hopHold.ts).
 */
export function watchShortHolds(tell: (short: boolean) => void): () => void {
  return useHopHold.subscribe((s, prev) => {
    if (s.phase === prev.phase) return
    if (s.phase === 'holding' || s.phase === 'done') { tell(false); return }
    // Let go: from the bar filling straight to nothing. A free route's full bar goes on to 'done', so however long it was
    // held (a slow page fills the bar late) no hop went. A paid route's full bar goes to HOSAKA's card the same way, so
    // there it is the time that tells.
    if (prev.phase === 'holding' && s.phase === null && (prev.route === 'free' || Date.now() - prev.startedAt < HOP_HOLD_MS - 20)) tell(true)
  })
}

/** The way to HOP HERE from MAIN, in first person or with VIEW behind you. */
export const hopFromMain = (): string => (following() ? HOP_FROM_BEHIND : hopFromMainNote(touchCapable()))

/** Once what has just changed is on the screen: the frame after the next one. At once where nothing draws. */
function onceDrawn(then: () => void): void {
  if (typeof requestAnimationFrame !== 'function') { then(); return }
  requestAnimationFrame(() => requestAnimationFrame(then))
}

/**
 * A hop step's effect: VIEW opens on a place of the layout as soon as it can (the stage in, the player at their head in
 * the cover: aimInView), and HOP HERE is kept ready there for as long as the step waits. The cursor back on the avatar
 * (a hop that landed somewhere else, RECALL) lines it up again; a cursor the player put elsewhere is theirs, but for a
 * tap just as the step comes up (STRAY_TAP_MS). In MAIN,
 * once it has been lined up, the player is left there (they may walk) and the card says how to get to HOP HERE. A tap,
 * or a hold let go early, is answered with a kind word (watchShortHolds).
 */
export function lineUpInView(place: (layout: TutorialLayout) => Position | null, onPlace?: (l: () => void) => () => void): () => () => void {
  return () => {
    const { index } = useTutorial.getState()
    let live = true
    let aimed = false
    /** Where it was lined up: a place found better since (`onPlace`) lines it up again, while the cursor is still there. */
    let aimedTo: { at: Position; layout: TutorialLayout } | null = null
    let aimedAt = 0
    let short = false
    let queued = false
    const up = (): boolean => live && useTutorial.getState().active && useTutorial.getState().index === index
    const say = (): void => {
      if (!up()) return
      const main = inMain()
      useTutorial.getState().noteStep(index, main ? hopFromMain() : short ? KEEP_HOLDING : null)
      useTutorial.getState().highlightStep(index, ownEyes() ? CONTROLS.go.at : null)
    }
    const look = (): void => {
      queued = false
      if (!up() || useTutorial.getState().done) return
      const layout = useTutorialStage.getState().layout
      const at = layout ? place(layout) : null
      const cs = useCyberspace.getState()
      const home = samePosition(cs.cursor, ownStand(cs))
      // Never under a placement, a BUILD or a hold under way: those are the player's.
      const busy = useShards.getState().pending !== null || useBuilder.getState().active || useHopHold.getState().phase === 'holding'
      // The step before ends by itself (the third block down), and its button's next tap finds the scene there instead.
      const stray = aimed && inView() && !samePosition(cs.cursor, at ?? cs.cursor) && Date.now() - aimedAt < STRAY_TAP_MS
      if (layout && at && !busy && !samePosition(at, cs.position) && (!aimed || stray || (aimedTo?.layout === layout && inView() && !samePosition(aimedTo.at, at) && samePosition(cs.cursor, aimedTo.at)) || (home && !inMain())) && aimInView(at, layout)) {
        if (!aimed || home) { aimedAt = Infinity; onceDrawn(() => { aimedAt = Date.now() }) }
        aimed = true
        aimedTo = { at, layout }
      }
      say()
    }
    // After the change has run its course (VIEW opening passes through a cursor at home), once for a run of them.
    const later = (): void => { if (!queued) { queued = true; queueMicrotask(look) } }
    const offs = [
      onStage(later),
      onModes(later),
      useShards.subscribe((s, prev) => { if (s.pending !== prev.pending) later() }),
      watchShortHolds((is) => { short = is; say() }),
      ...(onPlace ? [onPlace(later)] : []),
    ]
    look()
    return () => { live = false; for (const off of offs.splice(0)) off() }
  }
}

/**
 * Where the hop lands in the dig chunk (tutorial/digPocket.ts): the lit, colorful place in its ground, and the way to
 * face there, once that ground is made; by the chunk's key. A chunk with none, or whose ground could not be made, has
 * null, and the landing is digChunk `stand`.
 */
export const useDigLanding = create<{ key: string | null; at: Position | null; face: { x: number; z: number } | null }>(() => ({ key: null, at: null, face: null }))

/** Make the dig chunk's ground and find the landing in it, once a layout: from the first chest on, so it is ready by the hop. */
export async function findDigLanding(): Promise<void> {
  const layout = useTutorialStage.getState().layout
  const dig = layout ? digChunk(layout) : null
  const key = digChunkKey(layout)
  if (!layout || !dig || !key || useDigLanding.getState().key === key) return
  useDigLanding.setState({ key, at: null, face: null })
  try {
    const { blocks } = await generateChunk(chunkOf(dig.base.x, dig.base.y, dig.base.z, layout.plane), groundWriteRevision())
    const p = digPocket(blocks)
    if (!p || useDigLanding.getState().key !== key) return
    useDigLanding.setState({ at: { x: dig.base.x + BigInt(p.cell[0]), y: dig.base.y + BigInt(p.cell[1]), z: dig.base.z + BigInt(p.cell[2]) }, face: p.face })
  } catch { /* the landing it always had */ }
}

const BEFORE_CHEST = new Set(['welcome', 'box'])
/** The stage's watch, from the first run on: director.ts, which has the stage, and this file import each other. */
let stageWatched = false
useTutorial.subscribe((s, prev) => {
  if (!s.active || (s.index === prev.index && prev.active)) return
  const look = (): void => {
    const t = useTutorial.getState()
    if (t.active && !BEFORE_CHEST.has(t.script.steps[t.index]?.id ?? '')) void findDigLanding()
  }
  if (!stageWatched) { stageWatched = true; useTutorialStage.subscribe((now, was) => { if (now.layout !== was.layout) look() }) }
  look()
})

/** Where the hop out lands. */
export function digLanding(layout: TutorialLayout): Position | null {
  const found = useDigLanding.getState()
  return (found.key === digChunkKey(layout) ? found.at : null) ?? digChunk(layout)?.stand ?? null
}

/** Through your own eyes where the hop landed: turned to the blocks the survey will show. Anywhere else the look is the player's. */
export function faceDig(): void {
  const { at, face } = useDigLanding.getState()
  if (at && face && samePosition(ownStand(useCyberspace.getState()), at)) faceWalkToward({ x: face.x, y: 0, z: face.z })
}

/** The hop out to the dig chunk, through VIEW: where the player lands in it (digLanding); a layout with none aims nothing. */
registerTutorialEffect('view-aim-chunk', lineUpInView(digLanding, (l) => useDigLanding.subscribe(l)))

/** Back to the course, through VIEW: the plot beside it. */
registerTutorialEffect('view-aim-plot', lineUpInView((layout) => toWorld(layout.frame, PLOT_STAND.f, PLOT_STAND.r, PLOT_STAND.u)))

// --- back to MAIN ----------------------------------------------------------------------------------------------

/** On a step that goes back to first person: RECALL and VIEW are both in its hint, and behind you only VIEW is left to press. */
export function sayViewNext(): () => void {
  const { index } = useTutorial.getState()
  const say = (): void => useTutorial.getState().noteStep(index, following() ? viewNextNote(touchCapable()) : null)
  say()
  return useFollowView.subscribe(say)
}

registerTutorialEffect('back-to-main', sayViewNext)

/**
 * On a step done through your own eyes (the blocks, the finish chest): while VIEW stands behind the player the tools and
 * the cross rest, so the card says VIEW and the button glows. True while it does; the step says its own line otherwise.
 */
export function saysOwnEyes(index: number): boolean {
  const behind = following()
  if (behind) useTutorial.getState().noteStep(index, ownEyesNote(touchCapable()))
  useTutorial.getState().highlightStep(index, behind ? CONTROLS.view.at : null)
  return behind
}

// --- facing the box --------------------------------------------------------------------------------------------

/** A place down the course, at its deck's height, seen from the start. */
const COURSE_AHEAD: [number, number, number] = [0, 1, 20]

/** MAIN's view turned toward `at` from where you stand (lib/walkLook.ts faceWalkToward); false when you stand on it. */
export function faceToward(at: Position, up = 0): boolean {
  const p = useCyberspace.getState().position
  const dir = { x: Number(at.x - p.x), y: Number(at.y - p.y) + up, z: Number(at.z - p.z) }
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
const faceOnce = (aim: (layout: TutorialLayout) => Position) => (): (() => void) => {
  let faced = false
  const face = (): void => {
    const layout = useTutorialStage.getState().layout
    if (faced || !layout || !inMain() || useCyberspace.getState().headPlane !== layout.plane) return
    faced = faceToward(aim(layout))
    if (faced) off()
  }
  const offs = [onStage(face), onModes(face)]
  const off = (): void => { for (const o of offs.splice(0)) o() }
  face()
  return () => { off(); if (faced && walkFacePending()) faceWalkToward(null) }
}
registerTutorialEffect('face-box', faceOnce((layout) => { const c = chestCell(layout); return toWorld(layout.frame, c.f, c.r, c.u) }))
/** Gibsons the cursor can stand from the player with the first chest still in sight: past them the view has gone with it. */
const CHEST_IN_SIGHT = 2
/** A chest's body stands above the middle of its cell. */
const CHEST_UP = 0.6

/**
 * The way back to the first chest (OPEN, TAKE): in VIEW a tap beside it takes the cursor, and the view, to whatever is
 * behind it, and TAKE has no SKIP. So with the view gone the card says RECALL, behind you it says VIEW, and through your
 * own eyes the look goes to the chest, where a tap or a click opens it too.
 */
export function keepChestInSight(): () => void {
  const { index } = useTutorial.getState()
  let wasOwn = false
  const look = (): void => {
    const own = ownEyes()
    const layout = useTutorialStage.getState().layout
    if (own && !wasOwn && layout) {
      const c = chestCell(layout)
      faceToward(toWorld(layout.frame, c.f, c.r, c.u), CHEST_UP)
    }
    // Not before the stage is in (a reload lands in MAIN first on a slow device): the turn is still owed then.
    wasOwn = own && layout !== null
    if (saysOwnEyes(index)) return
    const { cursor, position } = useCyberspace.getState()
    const gone = inView() && [cursor.x - position.x, cursor.y - position.y, cursor.z - position.z].some((d) => Math.abs(Number(d)) > CHEST_IN_SIGHT)
    useTutorial.getState().noteStep(index, gone ? backToChestNote(touchCapable()) : null)
    useTutorial.getState().highlightStep(index, gone ? CONTROLS.recall.at : null)
  }
  look()
  // Once the press is over: RECALL passes through MAIN on its way behind you (whenOwnEyes).
  let live = true
  const later = (): void => queueMicrotask(() => { if (live) look() })
  const offs = [onStage(later), onModes(later)]
  return () => { live = false; for (const off of offs.splice(0)) off() }
}

/** The gravity step the same, down the course's line: the way out of VIEW can leave the look on open space, and the run comes next. */
registerTutorialEffect('face-course', faceOnce((layout) => courseToWorld(layout.frame, COURSE_AHEAD)))
