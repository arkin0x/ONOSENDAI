/**
 * director.ts: what runs the tutorial's staged things while it is up
 * (first-arrival tutorial design, 2026-11-10, Track A2).
 *
 * As the tutorial comes up for a player (store/useTutorial.ts lifecycle), the
 * director lays it out from the run's anchor (tutorial/layout.ts): their spawn
 * for a first arrival, or where they stood when /tutorial or RESTART started
 * it (useTutorial anchor, kept with the progress), and stages it under
 * this device's guide key (tutorial/stage.ts, loaded only now, so its pieces
 * stay out of the page everyone loads), and hands the guide's bags to
 * discovery (tutorial/guideBags.ts). As it goes away, the bags go with it.
 *
 * It also registers the waits the steps use for what it staged:
 *   - 'see-chest': the treasure chest has been found (the scan revealed it,
 *     which it does by itself as the player enters the blue box);
 *   - 'open-chest': the player opened it, by hand (useOpenedChests);
 *   - 'take': the tutorial tree's DNA from it is in their ITEMS;
 *   - 'at-target': the player stands on the hop target over the course's
 *     start square (where they stand, as their chain's head says);
 *   - 'gravity': WALK with GRAVITY on;
 *   - 'see-finish': landed on the finish deck; 'take-finish': something
 *     from the finish chest taken (the scan finds the chest as they land,
 *     and the card waits with a spinner until it is drawn: finishChestWaiting);
 *   - 'workshop': the workshop opened and closed again;
 *   - 'at-chunk' and 'at-plot': in the dig chunk (tutorial/layout.ts
 *     digChunk), where the blocks steps survey, mine and place
 *     (tutorial/terrainRoute.ts), and back on the plot by the course.
 * Nothing here opens or takes anything (owner, 2026-10-26).
 */

import { create } from 'zustand'
import { coordToXyz, hexToCoord, type Plane } from 'cyberspace-core'
import { onTutorialLifecycle, registerTutorialEffect, registerTutorialWatcher, useTutorial } from '../store/useTutorial'
import { MAX_COMPUTE_HEIGHT, samePosition, useCyberspace, shownProof } from '../store/useCyberspace'
import { spawnPlace, useDemo } from '../store/useDemo'
import { useTv } from '../store/useTv'
import { useShards } from '../store/useShards'
import { useBuilder } from '../store/useBuilder'
import { useOpenedChests, openedKey } from '../store/useOpenedChests'
import { useInventory } from '../store/useInventory'
import { useWalk } from '../store/useWalk'
import { useWorkshop } from '../store/useWorkshop'
import { TUTORIAL_DNA_EVENT } from './dna'
import type { NostrEvent } from '../lib/events'
import { exitHyperspaceView, useHyperspace, viewHyperspace } from '../store/useHyperspace'
import { EARTH_SCALE_EXP, earthFrameDistance } from '../lib/hyperspace/interest'
import { sceneFov, useSceneSize } from '../store/portraitFov'
import { currentPadMode } from '../store/padMode'
import { openFreeView } from '../store/viewToggle'
import { useFollowView } from '../store/followView'
import { useNudge } from '../store/nudge'
import { useTerrain } from '../store/useTerrain'
import { useShip } from '../store/useShip'
import { FINISH_CHEST, atStart, courseToFrame, onDeck, onPlot, onTarget, targetAt } from './course'
import { regionKeyOffThread } from '../lib/regionKeyOffThread'
import type { Position } from '../lib/space'
import { holdGuideBags, setGuideBags } from './guideBags'
import { readProgress, type TutorialAnchor } from './gate'
import { OWNER_PUBKEY } from './script'
import { CONTROLS, FINER_KEY, FREE_MOUSE, FREE_MOUSE_NEXT, KEEP_HOLDING, PAD_ARROWS } from './controls'
// A cycle with mainView.ts, which reads the stage from here: each reads the other only once the app runs, never as it loads.
import { hopFromMain, inMain, keepChestInSight, lineUpInView, onFoot, ownEyes, saysOwnEyes, watchShortHolds } from './mainView'
import { BOX_HEIGHT, arrivalCell, chestCell, digChunk, inDigChunk, inRegion, regionBase, toWorld, type TutorialLayout } from './layout'
import type { Stage } from './stage'
import { HOP_FRAME_MS, setTutorialFrame, setTutorialRestore, setTutorialShot, setTutorialSpin, setTutorialZoom, useTutorialCam, type HopFrame, type TutorialShot } from '../store/useTutorialCam'
import { afterHop, holdGlide } from '../lib/hopStage'
import { setMenuOpen } from '../hooks/useMenuOpen'
import { useMouseLock } from '../hooks/useMouseLock'
import { usePanelLayout } from '../store/usePanelLayout'
import { useAgentInviteCopies } from '../store/agentInvite'
import { assignToFolder, createFolderPath } from '../store/useShardFolders'
import type { ShardModel } from 'sno-core/shards'

/**
 * A comfortable orbit distance (render cells) to ease in to once the player
 * HOPs onto the course, so the platform is not looked at from far away
 * (feedback item 6). START_DISTANCE is 26; this is closer.
 */
const COURSE_ZOOM = 12


interface StageState {
  /** What is staged for the run on screen, once it is. */
  stage: Stage | null
  layout: TutorialLayout | null
  /** Staging failed: the sentence why, for the coach. */
  error: string | null
}

export const useTutorialStage = create<StageState>(() => ({ stage: null, layout: null, error: null }))

/** Which staging is current: a newer start (or a stop) makes an older one's answer moot. */
let run = 0

/**
 * Where `player`'s run is laid out: the running run's anchor, else the one
 * kept with their progress (a FINISHed run put back on a load), else null,
 * the spawn.
 */
function anchorFor(player: string): TutorialAnchor | null {
  const t = useTutorial.getState()
  if (t.active && t.pubkey === player) return t.anchor
  return readProgress(player)?.anchor ?? null
}

/** The stager, the layout from `anchor` (or `player`'s spawn) and the guide key, loaded only when the tutorial needs them. */
async function setupFor(player: string, anchor: TutorialAnchor | null): Promise<{ st: typeof import('./stage'); layout: TutorialLayout; guide: { pubkey: string; secret: Uint8Array } }> {
  const [{ tutorialLayout }, st, { guideKey }] = await Promise.all([import('./layout'), import('./stage'), import('./guide')])
  const at = anchor ?? spawnPlace(player)
  return { st, layout: tutorialLayout({ x: at.x, y: at.y, z: at.z }, at.plane as Plane), guide: guideKey() }
}

/**
 * The staged shards that let a tap through to what is behind them: the blue
 * box around the welcome chest, and the finish deck's wall behind the finish
 * chest (tutorial/course.ts WALL).
 */
export function passTapsOf(stage: Pick<Stage, 'ids'>): string[] {
  return [stage.ids.blueBox, ...(stage.ids.walls ?? [])]
}

/** Stage the tutorial for `player` and hand its bags to discovery; a restart stages anew. */
async function stageFor(player: string, restart: boolean): Promise<void> {
  const mine = ++run
  // Read now, as the run starts: a later start's anchor is that start's.
  const anchor = anchorFor(player)
  useTutorialStage.setState({ stage: null, layout: null, error: null })
  try {
    const { st, layout, guide } = await setupFor(player, anchor)
    // A RESTART after a FINISH that kept its finds local (stop keeps them):
    // drop the old run's before staging a new chest, so none are orphaned.
    if (restart) dropGuideFinds(guide.pubkey)
    const current = (): boolean => mine === run && useTutorial.getState().active && useTutorial.getState().pubkey === player
    let stage = restart ? null : st.readStage(player, guide.pubkey, st.stageKey(layout))
    if (!stage) {
      stage = await st.buildStage(guide.secret, player, layout, (at, h) => regionKeyOffThread(at, h, MAX_COMPUTE_HEIGHT))
      // Kept only by the staging still current: one a RESTART overtook never overwrites what replaced it.
      if (!current()) return
      st.writeStage(stage, player)
    }
    if (!current()) return
    // The blue box lets taps through to the chest inside it, and the deck's wall to the finish chest before it.
    setGuideBags(stage.bags, { passTaps: passTapsOf(stage), drawnByMark: [stage.ids.blueBox] })
    useTutorialStage.setState({ stage, layout })
  } catch (err) {
    if (mine !== run) return
    console.warn('[tutorial] staging failed:', err)
    useTutorialStage.setState({ error: 'The chest could not be placed. Try RESTART TUTORIAL in the menu.' })
  }
}

/**
 * A load for a player who FINISHed (feedback item 9): the stage the run kept
 * on this device goes back to discovery, so what FINISH left on screen is
 * still there after a reload. Local only, as it always was; nothing is staged
 * anew, and a run starting meanwhile wins.
 */
async function restoreKept(player: string): Promise<void> {
  const mine = ++run
  try {
    const { st, layout, guide } = await setupFor(player, anchorFor(player))
    const stage = st.readStage(player, guide.pubkey, st.stageKey(layout))
    if (!stage || mine !== run || useTutorial.getState().active || useCyberspace.getState().identity.pubkey !== player) return
    setGuideBags(stage.bags, { passTaps: passTapsOf(stage), drawnByMark: [stage.ids.blueBox] })
    // The stage and its layout too, so step 1's box is drawn by its mark (scene/TutorialTarget.tsx) in place of the shard hidden above.
    useTutorialStage.setState({ stage, layout, error: null })
  } catch (err) {
    console.warn('[tutorial] could not put the kept stage back:', err)
  }
}

/** The tutorial went away: its bags, and everything they gave, go with it. */
function unstage(): void {
  run++
  const guide = useTutorialStage.getState().stage?.guide
  setGuideBags(null)
  useTutorialStage.setState({ stage: null, layout: null, error: null })
  if (guide) dropGuideFinds(guide)
}

/** Take every find the guide sealed off the screen (the blue box, the chest and what came out of it). */
function dropGuideFinds(guide: string): void {
  const discovered = useShards.getState().discovered
  if (!Object.values(discovered).some((h) => h.author === guide)) return
  useShards.setState({ discovered: Object.fromEntries(Object.entries(discovered).filter(([, h]) => h.author !== guide)) })
}

/** Run `check` now and on every change of the stores it reads, until it says done; then `onDone` once. */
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

const onStage = (l: () => void): (() => void) => useTutorialStage.subscribe(l)

registerTutorialWatcher('see-chest', (onDone) => watchUntil(() => {
  const id = useTutorialStage.getState().stage?.ids.chest
  return !!id && !!useShards.getState().discovered[id]
}, onDone, [onStage, (l) => useShards.subscribe((s, prev) => { if (s.discovered !== prev.discovered) l() })]))

registerTutorialWatcher('open-chest', (onDone) => watchUntil(() => {
  const id = useTutorialStage.getState().stage?.ids.chest
  const me = useTutorial.getState().pubkey
  return !!id && !!me && !!useOpenedChests.getState().opened[openedKey(me, id)]
}, onDone, [onStage, (l) => useOpenedChests.subscribe(l)]))

/**
 * The tutorial tree's DNA as this identity holds it, taken from the welcome
 * chest (tutorial feedback 2026-11-12, item 8): the owner's signed event, in
 * ITEMS (archived counts, cleared off the list does not), or null.
 */
export function heldTutorialDna(): NostrEvent | null {
  const it = useInventory.getState().items[TUTORIAL_DNA_EVENT.id]
  return it && !it.cleared && it.type === 'dna' ? it.event : null
}

/** Taken: the moon blossom's DNA from the welcome chest is in ITEMS (item 8; TAKE ALL takes it with the rest). */
registerTutorialWatcher('take', (onDone) => watchUntil(
  () => heldTutorialDna() !== null,
  onDone,
  [(l) => useInventory.subscribe((s, prev) => { if (s.items !== prev.items) l() })],
))

onTutorialLifecycle({
  start: (player, restart) => { void stageFor(player, restart) },
  // FINISH keeps what was staged on screen, local only (feedback item 9): the
  // course, the chests and what was taken stay. A skip or a pause takes it all
  // away. The spin and the zoom are the run's either way.
  stop: (how) => {
    setTutorialSpin(false)
    setTutorialZoom(null)
    // Skipped, paused or finished on the box card: the camera goes back out to where it was before that card's zoom
    // (review of #1226), so play after the tutorial does not start close in. Not when the /demo tour or Cyberspace TV
    // paused it: their own camera has the screen, and an ease back would run over it.
    const camTaken = useDemo.getState().active || useTv.getState().on
    setTutorialRestore(camTaken ? null : boxRestore)
    boxRestore = null
    setTutorialFrame(null)
    setTutorialShot(null)
    if (how !== 'finished') unstage()
  },
  restore: (player) => { void restoreKept(player) },
})

/** Whether the player stands in the green box: the welcome chest's own region. */
function inBox(): boolean {
  const layout = useTutorialStage.getState().layout
  const cs = useCyberspace.getState()
  if (!layout || cs.headPlane !== layout.plane) return false
  const c = chestCell(layout)
  return inRegion(cs.position, regionBase(toWorld(layout.frame, c.f, c.r, c.u), BOX_HEIGHT), BOX_HEIGHT)
}

/** The chest is found by being in the box, not by VIEW looking into it: its bag is kept back until the player is there. */
function findByBeingThere(): () => void {
  if (inBox()) return () => {}
  let off = (): void => {}
  const release = (): void => { off(); off = () => {}; holdGuideBags(null) }
  holdGuideBags((lookupId) => lookupId === useTutorialStage.getState().stage?.ids.boxLookup)
  const look = (): void => { if (inBox()) release() }
  // The stage coming in counts too: a reload after the hop comes back with the player already there.
  const offs = [useTutorialStage.subscribe(look), useCyberspace.subscribe((s, prev) => { if (s.position !== prev.position || s.headPlane !== prev.headPlane) look() })]
  off = () => { for (const o of offs) o() }
  return release
}

/**
 * The box step lines the cursor up level with the chest, two gibsons in front
 * of it with one empty gibson between (tutorial feedback 2026-11-12, item 1):
 * the chest stands in line with the run's anchor (layout.ts chestCell; the
 * spawn, or where /tutorial or RESTART found the player), in VIEW with HOP
 * HERE ready (tutorial/mainView.ts lineUpInView), so one hold from there runs straight at it at its own height, and the avatar,
 * which turns to face the way it moved (lib/facing.ts), ends looking at it;
 * from anywhere else, the chest's side nearest the player. While the step is
 * up the camera idles a slow spin around the cursor (feedback item 14); it
 * stops when the step moves on.
 */
registerTutorialEffect('aim-box', () => {
  const found = findByBeingThere()
  setTutorialSpin(true)
  const arrival = (layout: TutorialLayout): Position => { const a = arrivalCell(layout, useCyberspace.getState().position); return toWorld(layout.frame, a.f, a.r, a.u) }
  const off = lineUpInView(arrival)()
  // In close enough that the box and the chest fill the screen below the card (owner item #53, 2026-12-10: "the first
  // step of the tutorial is too zoomed out"): asked as the stage comes in, and again once the first move is lined up
  // (the orbit turns about the cursor, so the box is then nearer the middle). Eased, as the course's zoom is; the
  // player's own zoom (2^0) is untouched.
  let asked: number | null = null
  const frameBox = (): boolean => {
    const layout = useTutorialStage.getState().layout
    if (!layout) return false
    const cs = useCyberspace.getState()
    const d = boxFrameDistance(sceneFov(), screenAspect(), COACH_COVER, boxReach(layout, cs.cursor, cs.position))
    if (asked === null || Math.abs(d - asked) >= 0.5) { asked = d; setTutorialZoom(d) }
    return samePosition(cs.cursor, arrival(layout))
  }
  const offs: Array<() => void> = []
  const stopFraming = (): void => { for (const o of offs.splice(0)) o() }
  const check = (): void => { if (frameBox()) stopFraming() }
  /** The zoom this card asked, if the rig has not eased to it yet: gone. */
  const dropZoom = (): void => { const cam = useTutorialCam.getState(); if (asked !== null && cam.zoom === asked && cam.from === null) setTutorialZoom(null) }
  // A cursor move asks again only as the aim lines the first move up: the player's own moves (a player who wandered
  // off is never aimed) leave the camera alone.
  const onAim = (): void => { const layout = useTutorialStage.getState().layout; if (layout && samePosition(useCyberspace.getState().cursor, arrival(layout))) check() }
  offs.push(useTutorialStage.subscribe(check), useCyberspace.subscribe((st, prev) => { if (st.cursor !== prev.cursor) onAim() }))
  check()
  // Where the camera stood as the rig took up this card's first zoom: where a skip or a pause puts it back.
  let before: number | null = null
  // A phone turned while the card is up: the framing fitted again to the new shape (review of #1226).
  let live = true
  const offSize = useSceneSize.subscribe(() => { queueMicrotask(() => { if (live) frameBox() }) })
  const offCam = useTutorialCam.subscribe((cam, prev) => {
    if (before === null && asked !== null && cam.zoom === asked && cam.zoomFrom !== null) before = cam.zoomFrom
    // HOP HERE: the first hop's frame takes the camera from here (showFirstHop), and the box's zoom never comes back
    // after it, nor is the old distance put back once the player has moved.
    if (cam.frame !== null && prev.frame === null) { stopFraming(); offSize(); live = false; before = null; dropZoom() }
  })
  // HOP HERE frames the hop; the landing eases in over the shoulder toward the chest where the stage put it.
  const offHop = showFirstHop((layout) => { const c = chestCell(layout); return toWorld(layout.frame, c.f, c.r, c.u) })
  return () => {
    setTutorialSpin(false)
    stopFraming()
    offSize()
    live = false
    offCam()
    // An ease still under way goes with the card; one that arrived is the player's camera now.
    dropZoom()
    // Handed to the lifecycle's stop, which runs straight after when the card goes with the tutorial (a skip, a pause,
    // a finish); on to another card, nothing takes it.
    boxRestore = before
    queueMicrotask(() => { boxRestore = null })
    off()
    offHop()
    found()
  }
})

/** The distance the box card found the camera at, for the stop that follows its cleanup (aim-box, onTutorialLifecycle). */
let boxRestore: number | null = null

/**
 * How far the box step's framing must reach from the cursor, the orbit's
 * centre, in cells: to the green box's farthest corner (8 gibsons on a side)
 * and to the player. The chest is inside the box. About 10 once the first
 * move is lined up (the cursor just inside the box's near side), about 15
 * before (the cursor on the player beside the box).
 */
export function boxReach(layout: Pick<TutorialLayout, 'frame'>, cursor: Position, avatar: Position): number {
  // A gibson's outer edge, `pad` past its centre on each axis, away from the cursor.
  const far = (p: Position, pad: number): number => Math.hypot(...[p.x - cursor.x, p.y - cursor.y, p.z - cursor.z].map((d) => Number(d) + (d < 0n ? -pad : pad)))
  let reach = far(avatar, 0)
  for (const f of [0, 7]) for (const r of [0, 7]) for (const u of [0, 7]) reach = Math.max(reach, far(toWorld(layout.frame, f, r, u), 0.5))
  return reach
}

/**
 * How far out the camera stands on the box step, in cells (owner item #53):
 * `reach` (boxReach) fits the narrower half of what the card leaves
 * (earthFrameDistance's rule), never farther than the scene's usual 26. On a
 * phone held upright the wide portrait angle made those 26 cells show the box
 * as a speck; a wide screen keeps them.
 */
export function boxFrameDistance(fovDeg: number, aspect: number, cover: number, reach: number): number {
  const tall = Math.tan((fovDeg * Math.PI) / 360)
  const free = Math.max(0.1, 1 - 2 * Math.min(0.45, Math.max(0, cover)))
  const half = Math.atan(Math.min(tall * free, tall * (aspect > 0 ? aspect : 1)))
  return Math.min(BOX_START, reach / Math.sin(half))
}

/** The scene's own starting distance (scene/Scene.tsx START_DISTANCE): the box step never stands farther out than it did. */
const BOX_START = 26

/**
 * The first hop, shown so a newcomer sees it (owner, 2026-11-12: "when they
 * hit commit we pre-position the camera ... so that the user can tell oh I
 * just moved and this red ball is me"). The first hop while the box step
 * is up (the cursor is lined up for it) stops the spin and frames that hop,
 * start and end from the side, while the proof is made; the avatar waits
 * where it is until the camera is there (HOP_FRAME_MS), then glides. Once it
 * has arrived (lib/hopStage.ts afterHop), the camera takes the chest shot
 * (welcomeChestShot; owner, 2026-11-23): the chest, its loot and the avatar
 * from below and to the right, clear of the tour card, where the shoulder
 * shot (`chest` names the chest the hop is toward) used to stand; discovery, which reveals the chest, runs
 * then too. A hop that does not land puts the spin back. A player who takes
 * the camera meanwhile (a press, a pinch, the wheel: scene/Scene.tsx ends the
 * framing) keeps it: no shot follows. Returns the stop.
 */
export function showFirstHop(_chest: (layout: TutorialLayout) => Position): () => void {
  let live = true
  let to: Position | null = null
  let framed: HopFrame | null = null
  const offStore = useCyberspace.subscribe((s, prev) => {
    if (to === null) {
      // HOP HERE's bar full: a hop's proof has started, from where you stand to its target.
      if (!s.pendingTarget || prev.pendingTarget || s.walking) return
      to = { ...s.pendingTarget }
      framed = { from: { ...s.position }, to }
      setTutorialSpin(false)
      setTutorialFrame(framed)
      holdGlide(performance.now() + HOP_FRAME_MS)
      return
    }
    if (s.position !== prev.position && s.position.x === to.x && s.position.y === to.y && s.position.z === to.z) {
      // Landed: the shot over the shoulder, once the avatar has arrived, and
      // only while the hop is still framed (nobody took the camera).
      const landed = { ...s.position }
      const mine = framed
      to = null
      offStore()
      afterHop(() => {
        if (!live || useTutorialCam.getState().frame !== mine) return
        setTutorialFrame(null)
        const layout = useTutorialStage.getState().layout
        if (!layout) return
        // The chest shot (owner, 2026-11-23): the chest, its loot and the avatar, from below and to the right, clear of the tour card.
        setTutorialShot(welcomeChestShot(layout, landed))
      })
      return
    }
    if (!s.pendingTarget) {
      // The hop did not land (refused, cancelled, or the chain replaced under
      // it): the box step as it was, and the avatar is not held for it.
      to = null
      holdGlide(0)
      if (useTutorialCam.getState().frame === framed) {
        setTutorialFrame(null)
        setTutorialSpin(true)
      }
      framed = null
    }
  })
  return () => { live = false; offStore(); if (useTutorialCam.getState().frame === framed) setTutorialFrame(null) }
}

/** How high over the chest's gibson its floating loot reaches, in gibsons (scene/ChestLoot.tsx HOVER_Y plus a loot object's reach, rounded up). */
const LOOT_TOP = 2
/** Room past the farthest framed point, in gibsons: half the loot row's width (ChestLoot LOOT_GAP and LOOT_SIDE for four, rounded up). */
const LOOT_MARGIN = 1.3

/** A chest shot: the chest at `c` (a layout cell), the top of its loot, and the avatar at `at`; keyed by the chest and where the avatar stands, so a step asking again from the same place keeps it. */
function chestShot(key: string, layout: TutorialLayout, c: { f: number; r: number; u: number }, at: Position): TutorialShot {
  const chest = toWorld(layout.frame, c.f, c.r, c.u)
  const top = toWorld(layout.frame, c.f, c.r, c.u + LOOT_TOP)
  return { key: `${key}@${at.x},${at.y},${at.z}`, chest, points: [chest, top, { ...at }], margin: LOOT_MARGIN, ease: true }
}

/** The welcome chest's shot, from where the player stands. */
export function welcomeChestShot(layout: TutorialLayout, at: Position): TutorialShot {
  return chestShot('welcome-chest', layout, chestCell(layout), at)
}

/** The finish chest's shot, from where the player stands. */
export function finishChestShot(layout: TutorialLayout, at: Position): TutorialShot {
  return chestShot('finish-chest', layout, courseToFrame(FINISH_CHEST), at)
}

/** At your own head, or in VIEW on it: where a shot from the player's own place makes sense. */
function lookingFromSelf(cs: ReturnType<typeof useCyberspace.getState>): boolean {
  return cs.atHead() || (cs.viewing() && samePosition(cs.anchor, cs.position))
}

/** The cursor is the player's to move toward a hop: at their own head, or in VIEW, and not walking. */
function aiming(cs: ReturnType<typeof useCyberspace.getState>): boolean {
  return !cs.walking && (cs.atHead() || cs.viewing())
}

/** Steps that want a shot have asked since the last one let go: a step handing over to another that wants the same shot keeps it. */
let shotClaims = 0

/**
 * A step effect that frames a chest (OPEN, TAKE, the finish chest): asked
 * as the step comes up, from where the player stands, only at their own head
 * or in VIEW on it, and out of WALK (the rig ignores it in WALK anyway). Let go a moment after
 * the step goes, unless the next step asks for a shot too, so OPEN to TAKE
 * neither moves nor eases again.
 */
function shotEffect(shotOf: (layout: TutorialLayout, at: Position) => TutorialShot): () => () => void {
  return () => {
    const mine = ++shotClaims
    // The player moved the cursor off their avatar: they are off to move, and the camera is theirs until they stand somewhere new.
    let released = false
    const ask = (): void => {
      const layout = useTutorialStage.getState().layout
      const cs = useCyberspace.getState()
      if (released || !layout || cs.walking || !lookingFromSelf(cs) || cs.headPlane !== layout.plane) return
      setTutorialShot(shotOf(layout, cs.position))
    }
    ask()
    const off = onStage(ask)
    const offMoves = useCyberspace.subscribe((s, prev) => {
      // Out of WALK, a hop landed, the head confirmed: framed again from where they stand now (a new key, eased again).
      if ((s.walking !== prev.walking && !s.walking) || s.position !== prev.position) { released = false; ask(); return }
      if (s.cursor !== prev.cursor && !samePosition(s.cursor, s.position) && useTutorialCam.getState().shot !== null) {
        released = true
        setTutorialShot(null)
      }
    })
    return () => {
      off()
      offMoves()
      queueMicrotask(() => { if (shotClaims === mine) setTutorialShot(null) })
    }
  }
}

const chestShotEffect = shotEffect(welcomeChestShot)
registerTutorialEffect('chest-shot', () => {
  const offs = [chestShotEffect(), keepChestInSight()]
  return () => { for (const off of offs) off() }
})
const finishShot = shotEffect(finishChestShot)
registerTutorialEffect('finish-shot', () => {
  const { index } = useTutorial.getState()
  const say = (): void => { if (!saysOwnEyes(index)) useTutorial.getState().noteStep(index, null) }
  say()
  const off = useFollowView.subscribe(say)
  const offShot = finishShot()
  return () => { off(); if (offShot) offShot() }
})

/**
 * Arrival (T7): `inside` is true of where the player stands, their chain's
 * head, in the plane they stand in. One mechanism for the start square and
 * anything else a step waits to be reached.
 */
function watchArrival(inside: (at: Position, layout: TutorialLayout) => boolean, onDone: () => void): () => void {
  return watchUntil(() => {
    const layout = useTutorialStage.getState().layout
    const cs = useCyberspace.getState()
    return !!layout && cs.events.length > 0 && cs.headPlane === layout.plane && inside(cs.position, layout)
  }, onDone, [onStage, (l) => useCyberspace.subscribe((s, prev) => { if (s.position !== prev.position || s.headPlane !== prev.headPlane) l() })])
}

registerTutorialWatcher('at-target', (onDone) => watchArrival((at, layout) => onTarget(layout.frame, at), onDone))

registerTutorialWatcher('gravity', (onDone) => watchUntil(
  () => useCyberspace.getState().walking && useWalk.getState().gravity,
  onDone,
  [(l) => useCyberspace.subscribe((s, prev) => { if (s.walking !== prev.walking) l() }), (l) => useWalk.subscribe(l)],
))

/**
 * The finish (T7): standing on the deck. Not the finish chest found as well,
 * as it was until 2026-12-03: on the owner's old iPad finding the chest (the
 * deck region's key, the bag opened) and drawing it took long enough that the
 * player stood on the deck under "Run it" with no chest. "You made it!" now
 * comes up as they land, with a spinner in place of its words until the chest
 * is found and drawn (finishChestWaiting). Found alone was never enough: a
 * boosted bounce can fly through the deck's region and come down past it,
 * which reveals the chest to a player who did not finish.
 *
 * Standing, too: the walk has landed, stopped, and has nothing left to
 * prove. A jump's hops are made when it comes down (store/useWalk.ts), so a
 * bounce that overshoots the deck lands first and its head then passes
 * through the deck on the way to where it came down, on the floor below or
 * past it; and a walker still running lands on the deck's edge and runs on
 * off it. "You made it" came up there, with the chest twelve gibsons
 * overhead and behind the coach (arkinox, 2026-11-13: "having a lot of
 * trouble tapping on the chest"). And on foot: flown there, the card waits for you to get out.
 */
registerTutorialWatcher('see-finish', (onDone) => watchUntil(() => {
  const { stage, layout } = useTutorialStage.getState()
  const walk = useWalk.getState()
  const landed = !walk.falling && walk.behind === 0 && walk.running === null && walk.open === null
  return !!stage && landed && onFoot() && headOnDeck(useCyberspace.getState(), layout)
}, onDone, [onStage, (l) => useShip.subscribe((s, prev) => { if (s.seated !== prev.seated) l() }), (l) => useCyberspace.subscribe((s, prev) => { if (s.position !== prev.position || s.headPlane !== prev.headPlane) l() }), (l) => useWalk.subscribe((s, prev) => { if (s.falling !== prev.falling || s.behind !== prev.behind || s.running !== prev.running || s.open !== prev.open) l() })]))

/** Whether the player's head stands on the finish deck, in the layout's plane: pure, so a store selector can use it. */
export function headOnDeck(cs: { events: readonly unknown[]; headPlane: Plane; position: Position }, layout: TutorialLayout | null): boolean {
  return !!layout && cs.events.length > 0 && cs.headPlane === layout.plane && onDeck(layout.frame, cs.position)
}

/**
 * How long the finish card waits for its chest before it shows its words
 * anyway, ms: a chest that never comes (a scan that failed) must never leave
 * the player with a spinner and nothing to read.
 */
export const FINISH_WAIT_MAX_MS = 20_000

/**
 * Whether the finish card ("You made it!") shows a spinner in place of its
 * words: its step up and not yet done, the player on the deck, the finish
 * chest not yet both found (the scan opened the deck region's bag) and drawn
 * (scene/ChestLooks draws it as its look: store/useOpenCeremony lookDrawn),
 * and not yet FINISH_WAIT_MAX_MS since the step came up. Off the deck (a run
 * resumed somewhere else) the words show at once: nothing would come.
 */
export function finishChestWaiting(s: { step: string | undefined; done: boolean; staged: boolean; onDeck: boolean; found: boolean; drawn: boolean; waitedMs: number }): boolean {
  return s.step === 'finish' && !s.done && s.staged && s.onDeck && !(s.found && s.drawn) && s.waitedMs < FINISH_WAIT_MAX_MS
}

registerTutorialWatcher('take-finish', (onDone) => watchUntil(() => {
  const ids = useTutorialStage.getState().stage?.ids.finishContents ?? []
  const items = useInventory.getState().items
  return ids.some((id) => { const it = items[id]; return !!it && !it.cleared })
}, onDone, [onStage, (l) => useInventory.subscribe((s, prev) => { if (s.items !== prev.items) l() })]))

/**
 * Whether the cursor is on the hop target (course.ts TARGET), lined up for a
 * HOP there from the player's own head or VIEW: in the layout's plane, at 2^0, not in
 * WALK. HOP HERE held from here lands on it.
 */
export function cursorOnTarget(): boolean {
  const layout = useTutorialStage.getState().layout
  const cs = useCyberspace.getState()
  return !!layout && aiming(cs) && cs.scaleExp === 0 && cs.plane === layout.plane && onTarget(layout.frame, cs.cursor)
}

/** Gibsons the course step's shot reaches past each end of the hop, so the target's rings clear the screen's edge. */
const COURSE_FRAME_PAD = 3

/**
 * The course step's shot: the hop from `from` to the target `to`, reached
 * COURSE_FRAME_PAD gibsons past each end along its line, so the camera
 * (which fits the hop's ends on screen, lib/hopFraming.ts) stands back far
 * enough that the player and the whole target show, clear of the edges.
 */
export function courseFrame(from: Position, to: Position): HopFrame {
  const d = [Number(to.x - from.x), Number(to.y - from.y), Number(to.z - from.z)]
  const len = Math.hypot(...d)
  const pad = d.map((v) => BigInt(Math.round(len > 0 ? (v / len) * COURSE_FRAME_PAD : 0)))
  return {
    from: { x: from.x - pad[0], y: from.y - pad[1], z: from.z - pad[2] },
    to: { x: to.x + pad[0], y: to.y + pad[1], z: to.z + pad[2] },
  }
}

/**
 * The course step (owner, 2026-11-13): the player moves the cursor onto the
 * target over the start square with NUDGE's arrows (or a tap) themselves; nothing
 * aims it. The step comes up at 2^0 (each arrow press one gibson), with the
 * cursor home in VIEW (its home). NUDGE glows while it is shut, its arrows
 * while the cursor is off the target, HOP HERE while it is on it (useTutorial
 * stepHighlight), and the finer-scale key while the pad is at a coarser
 * scale than 2^0, the way back to one gibson a press. In MAIN, GO glows. The step waits for the
 * HOP to land there ('at-target').
 * As it comes up, the camera frames the player and the target together, from
 * the side, as the first hop is framed (useTutorialCam frame): whichever way
 * the layout faces, the target is on screen, and the hop is framed as it
 * goes. Only from the player's own head inside the cover; a grab of the
 * camera ends the shot and it is not asked again. Once they land, the frame
 * lets go and the orbit camera eases in close, so the platform is not looked
 * at from far away (feedback item 6).
 */
registerTutorialEffect('to-course', () => {
  const index = useTutorial.getState().index
  const cs = useCyberspace.getState()
  if (aiming(cs) && shownProof(cs).status !== 'computing' && cs.scaleExp !== 0) cs.adjustScale(-cs.scaleExp)
  let short = false
  const point = (): void => {
    const now = useCyberspace.getState()
    const main = inMain()
    const coarse = aiming(now) && now.scaleExp !== 0
    const glow = main ? (ownEyes() ? CONTROLS.go.at : null)
      : cursorOnTarget() ? CONTROLS.hop.at
      : !useNudge.getState().open ? CONTROLS.nudge.at
      : coarse ? FINER_KEY : PAD_ARROWS
    useTutorial.getState().highlightStep(index, glow)
    useTutorial.getState().noteStep(index, main ? hopFromMain() : short ? KEEP_HOLDING : null)
  }
  let zoomed = false
  let framed: HopFrame | null = null
  // Where the shot was framed from, and whether it is over for this step (the player took the camera, or left 2^0).
  let framedFrom: Position | null = null
  let shotOver = false
  const letGo = (): void => { if (framed && useTutorialCam.getState().frame === framed) setTutorialFrame(null) }
  const check = (): void => {
    point()
    if (zoomed) return
    const { layout } = useTutorialStage.getState()
    const now = useCyberspace.getState()
    if (!layout) return
    if (now.events.length > 0 && now.headPlane === layout.plane && atStart(layout.frame, now.position)) {
      zoomed = true
      letGo()
      setTutorialZoom(COURSE_ZOOM)
      return
    }
    if (shotOver) return
    // The rig stood the shot down (a grab of the camera, WALK): theirs now, not asked again this step.
    if (framed && useTutorialCam.getState().frame !== framed) { shotOver = true; return }
    // Off 2^0 each press moves further than the shot holds, and the rig follows the cursor again only once the shot lets go.
    if (framed && now.scaleExp !== 0) { letGo(); shotOver = true; return }
    // Framed first as the player stands at their head in the cover, and again from wherever a hop that missed the target landed.
    const moved = framedFrom !== null && !samePosition(framedFrom, now.position)
    if ((!framed || moved) && aiming(now) && now.headPlane === layout.plane && inRegion(now.position, layout.cover.base, layout.cover.height)) {
      framedFrom = { ...now.position }
      framed = courseFrame(now.position, targetAt(layout.frame))
      setTutorialFrame(framed)
    }
  }
  const offs = [
    onStage(check),
    useNudge.subscribe(point),
    useFollowView.subscribe(point),
    useTerrain.subscribe((s, prev) => { if (s.active !== prev.active) point() }),
    watchShortHolds((is) => { short = is; point() }),
    useCyberspace.subscribe((s, prev) => {
      if (s.cursor !== prev.cursor || s.position !== prev.position || s.headPlane !== prev.headPlane || s.plane !== prev.plane || s.scaleExp !== prev.scaleExp || s.walking !== prev.walking || s.exploreIndex !== prev.exploreIndex || s.spectate !== prev.spectate || s.focus !== prev.focus || s.transit !== prev.transit) check()
    }),
  ]
  check()
  // The zoom outlives the step, which moves on before the ease ends; WALK or
  // a grab of the camera ends it (scene/Scene.tsx), as does the run's end.
  return () => { for (const off of offs.splice(0)) off(); letGo() }
})

/**
 * The inventory step opens the menu (feedback item 2). It no longer moves
 * ITEMS: from 2026-11-11 it lifted ITEMS above IDENTITY and saved that as the
 * player's order, where the caption panel covered it (owner, 2026-11-15).
 * ITEMS is right under IDENTITY by default, and the coach scrolls it into view
 * and keeps out of its way (hud/TutorialCoach.tsx, tutorial/coachPlace.ts).
 */
registerTutorialEffect('teach-inventory', () => { setMenuOpen(true); return sayFreeMouse(FREE_MOUSE_NEXT) })

/**
 * The AI step (owner, 2026-11-23): the menu opens with AGENTS first in it
 * (usePanelLayout front, never written to the saved order), and COPY under
 * Invite an agent pulses (the step's highlight). Taken away as the step goes.
 */
registerTutorialEffect('teach-agents', () => {
  setMenuOpen(true)
  usePanelLayout.getState().setFront('agents')
  return () => { if (usePanelLayout.getState().front === 'agents') usePanelLayout.getState().setFront(null) }
})

/** COPY under Invite an agent pressed since the step came up (hud/AgentsPanel.tsx useAgentInviteCopies). */
registerTutorialWatcher('agent-copy', (onDone) => {
  const before = useAgentInviteCopies.getState().presses
  let fired = false
  return useAgentInviteCopies.subscribe((s) => { if (!fired && s.presses > before) { fired = true; onDone() } })
})

/** NEXT on the inventory step closes the menu again, as the hamburger does (feedback 2026-11-12, item 15). */
registerTutorialEffect('close-menu', () => { setMenuOpen(false) })

/**
 * The friend step adds the owner as a TARGET and opens the menu with TARGETS first in it (usePanelLayout front, never
 * written to the saved order), so SPECTATE on his row is in view (feedback item 11a; owner, 2026-12-08: the panel sat
 * far down the menu). Once his moves are being watched the menu shuts, so they can be seen. Taken away as the step goes;
 * the choices stand the player back in MAIN, which ends the watching (tutorial/mainView.ts standInMain).
 */
registerTutorialEffect('add-friend', () => {
  setMenuOpen(true)
  usePanelLayout.getState().setFront('targets')
  try { useCyberspace.getState().addTarget(OWNER_PUBKEY, 'arkinox') } catch (err) { console.warn('[tutorial] add friend failed:', err) }
  const off = useCyberspace.subscribe((s, prev) => { if (s.spectate?.pubkey === OWNER_PUBKEY && prev.spectate?.pubkey !== OWNER_PUBKEY) setMenuOpen(false) })
  return () => {
    off()
    if (usePanelLayout.getState().front === 'targets') usePanelLayout.getState().setFront(null)
  }
})

/** SPECTATE on the owner's row pressed since the step came up: his moves are being watched. */
registerTutorialWatcher('spectate-friend', (onDone) => {
  let fired = false
  const check = (): void => { if (!fired && useCyberspace.getState().spectate?.pubkey === OWNER_PUBKEY) { fired = true; onDone() } }
  const off = useCyberspace.subscribe((s, prev) => { if (s.spectate !== prev.spectate) check() })
  check()
  return off
})

/**
 * The workshop opened, and closed again: the player has been in it (the next
 * step comes up as they come out). DEPLOY closes the workshop and lines the
 * shard up to place: the step waits until that is placed or dropped, so the
 * next card never comes up over a placement and takes its keys.
 */
registerTutorialWatcher('workshop', (onDone) => {
  let been = useWorkshop.getState().open
  return watchUntil(() => {
    if (useWorkshop.getState().open) { been = true; return false }
    return been && useShards.getState().pending === null
  }, onDone, [(l) => useWorkshop.subscribe((s, prev) => { if (s.open !== prev.open) l() }), (l) => useShards.subscribe((s, prev) => { if (s.pending !== prev.pending) l() })])
})

/** The folder the tutorial files its copies in, and the prefix of their ids: how a copy is told from the player's own shards. */
export const TUTORIAL_FOLDER = 'Tutorial'
export const TUTORIAL_SHARD_ID = 'tutorial-'

/** The course piece the workshop opens on: one the player ran across. */
const OPEN_ON = 'Trampoline'

/**
 * Every shard the player found in this run, copied into the workshop
 * (tutorial feedback 2026-11-12, item 10; never done outside the tutorial, so
 * the workshop is not empty on its first visit): what the guide sealed in the
 * world that the scan revealed (the green box, the course, the dirt), and what
 * the player took out of the tutorial's chests. One copy per name, under an id
 * made from it (TUTORIAL_SHARD_ID), so running this again adds nothing
 * (useWorkshop addShard refuses an id it has), filed in the Tutorial folder.
 * Local only: nothing is published. The copy to open the workshop on, or null.
 */
export function copyTutorialShards(): string | null {
  const stage = useTutorialStage.getState().stage
  if (!stage) return null
  const found = new Map<string, ShardModel>()
  for (const h of Object.values(useShards.getState().discovered)) {
    if (h.author === stage.guide && h.type === 'shard' && h.shard && !found.has(h.shard.name)) found.set(h.shard.name, h.shard)
  }
  const chests = new Set([stage.ids.chest, stage.ids.finishChest])
  for (const it of Object.values(useInventory.getState().items)) {
    if (it.cleared || it.type !== 'shard' || !it.shard || !it.from || !chests.has(it.from.chestId) || found.has(it.shard.name)) continue
    found.set(it.shard.name, it.shard)
  }
  if (found.size === 0) return null
  const ws = useWorkshop.getState()
  const ids: string[] = []
  for (const [name, model] of found) {
    const id = TUTORIAL_SHARD_ID + name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '')
    ws.addShard(model, name, id)
    if (useWorkshop.getState().shards.some((m) => m.id === id)) ids.push(id)
  }
  const folder = createFolderPath([TUTORIAL_FOLDER])
  if (folder && ids.length > 0) assignToFolder(ids, folder)
  // The Trampoline, copied now or on an earlier run; else a piece found this run other than the green box.
  const open = TUTORIAL_SHARD_ID + OPEN_ON.toLowerCase()
  if (useWorkshop.getState().shards.some((m) => m.id === open)) return open
  return ids.find((id) => id !== `${TUTORIAL_SHARD_ID}green-box`) ?? ids[0] ?? null
}

/**
 * The workshop as the tutorial opens it (item 10): the shards found copied in,
 * one of the course's on the bench, and its MENU open so the player sees
 * their stuff. `opening` opens it too (OPEN WORKSHOP); otherwise the workshop
 * was just opened some other way (the menu's button) and is pointed at it.
 */
function tutorialWorkshop(opening: boolean): void {
  const id = copyTutorialShards()
  const ws = useWorkshop.getState()
  if (opening) ws.openWorkshop(id ?? undefined, 'menu')
  else { if (id) ws.select(id); useWorkshop.setState({ openPanel: 'menu' }) }
}

/**
 * Whether this workshop step has set the workshop up already: only its first
 * opening is pointed at a course piece with the MENU up, never a later one
 * (back from a DEPLOY's CANCEL, a REMIX), which keeps the shard it names.
 */
let setUp = false

/** MAIN holds the mouse to look with, and this step's button is pressed with the pointer: `words` say the way to it while it is held. */
function sayFreeMouse(words: string): () => void {
  const { index } = useTutorial.getState()
  const say = (): void => useTutorial.getState().noteStep(index, useMouseLock.getState().locked ? words : null)
  say()
  return useMouseLock.subscribe((s, prev) => { if (s.locked !== prev.locked) say() })
}

/** OPEN WORKSHOP in the coach: the same workshop the menu's button opens, set up for the tutorial the first time (item 10). */
registerTutorialEffect('open-workshop', () => {
  if (setUp) { useWorkshop.getState().openWorkshop(); return }
  setUp = true
  tutorialWorkshop(true)
})

/**
 * The workshop step: the found shards are copied in as it comes up (again as
 * the workshop opens, by then all found), and its first opening by any way is
 * set up the same (item 10).
 */
registerTutorialEffect('workshop-step', () => {
  setUp = false
  copyTutorialShards()
  const offMouse = sayFreeMouse(FREE_MOUSE)
  const offWorkshop = useWorkshop.subscribe((s, prev) => {
    if (!s.open || prev.open || setUp) return
    setUp = true
    tutorialWorkshop(false)
  })
  return () => { offMouse(); offWorkshop() }
})

/**
 * Out of MAIN before a card opens a look, as the pad's VIEW leaves it
 * (store/viewToggle.ts openViewAt), so VIEW again comes back to MAIN. The
 * choices card stands the player in MAIN, which walks at 2^0; a look opened
 * on top of it ended the walk, and MAIN closing then gave back the zoom from
 * before it, 2^0, over the look's own: TRAVEL TO EARTH opened at Earth's
 * core, the planet out of sight (owner item #53, 2026-12-10).
 */
function outOfMain(): void {
  if (currentPadMode() === 'terrain') openFreeView()
}

/**
 * Earth through the free view, as the view menu's EARTH shows it
 * (hud/HyperspacePanel.tsx viewEarth): the view shows Earth's plane by itself
 * and the plane the player lined up stays, so RETURN puts the scene back in
 * theirs and a newcomer in ideaspace comes back from the tutorial with what
 * they know around them. Looking costs nothing; only a ride does (T9).
 */
registerTutorialEffect('view-earth', () => {
  outOfMain()
  viewHyperspace({ x: 1n << 84n, y: 1n << 84n, z: 1n << 84n }, 0, 'EARTH', EARTH_SCALE_EXP, null)
  // Out far enough for the whole planet, on a phone held upright too: the
  // orbit was left where the course or the workshop had it (owner, 2026-11-13).
  // The camera's angle now: a portrait field of view chosen in Settings changes it (store/portraitFov.ts).
  setTutorialZoom(earthFrameDistance(sceneFov(), screenAspect(), COACH_COVER))
})

/**
 * The Cyber City (owner, 2026-12-10: "the cyber city is an incredible sight
 * to behold. make sure its in the tutorial"): 497 shards XOR placed at the
 * port of block 500,000, the middle of hyperspace. A port is its block's
 * merkle root read as a coordinate, so the city's place is fixed and needs no
 * stops synced. Looked at through the free view, as Earth is: nothing moves
 * and nothing is spent, and the choices card after it brings the player home
 * (its MAIN home leaves the view).
 */
export const CITY_HEIGHT = 500_000
/** Block 500,000's merkle root: its port, in ideaspace (the root's plane bit, its last, is 1). */
export const CITY_COORD = '31951c69428a95a46b517ffb0de12fec1bd0b2392aec07b64573e03ded31621f'
/** The view's zoom: one cell is 8 gibsons, so the city's 176 gibsons are 22 cells across. */
export const CITY_SCALE_EXP = 3
/** Where the camera stands from the city (cyberspace axes): out along the avenue that runs into the plaza, raised as the rig raises a side (about 29 degrees). */
export const CITY_FROM = { x: 0, y: 0, z: -1 } as const
/**
 * How much room the framing gives the city, in cells each way from the
 * screen's middle: across (its 176 gibsons seen corner to corner from 29
 * degrees up) and up (the towers, under the tutorial's card). Tuned on
 * screenshots at 390 by 844 and 1440 by 900.
 */
const CITY_HALF_ACROSS = 18
const CITY_HALF_UP = 20

/**
 * How far out the camera stands, in cells, so the whole city is in view: on
 * a wide screen its height decides, on a phone held upright (a wide angle
 * across, CITY_HALF_ACROSS) its width does.
 */
export function cityFrameDistance(fovDeg: number, aspect: number): number {
  const up = Math.tan((fovDeg * Math.PI) / 360)
  const across = up * (aspect > 0 ? aspect : 1)
  return Math.max(CITY_HALF_ACROSS / across, CITY_HALF_UP / up)
}

/**
 * How far above the port the view looks, in gibsons: about the middle of the
 * towers (they stand up to 96 above the street), so the skyline sits in the
 * middle of the screen rather than above it. Inside the city's height-11
 * region, so the scan there opens the city's bag as one at the port does.
 */
export const CITY_LOOK_UP = 32n

/** The port of block 500,000, where a ride there lands (the arrival dais). */
export function cityPort(): { position: Position; plane: Plane } {
  const { x, y, z, plane } = coordToXyz(hexToCoord(CITY_COORD))
  return { position: { x, y, z }, plane }
}

/** Where the city's view looks: CITY_LOOK_UP above the port. */
export function cityPlace(): { position: Position; plane: Plane } {
  const { position, plane } = cityPort()
  return { position: { ...position, y: position.y + CITY_LOOK_UP }, plane }
}

/** The city's view is up: the hyperspace view this card opened, on block 500,000. */
export function cityViewUp(): boolean {
  const hs = useHyperspace.getState()
  return hs.viewOwned && hs.viewedStop === CITY_HEIGHT
}

/** The label the city's view carries, which a BUILD started from it keeps. */
export const CITY_LABEL = `BLOCK ${CITY_HEIGHT} · PORT`

/**
 * The card's look, and its undo. A free view carries the cursor, and BUILD
 * and every placement aim where the view looks (lib/buildCursor.ts,
 * useBuilder enter), so while this card is up nothing is ever built or
 * placed from the city (reviews of #1218: a newcomer's shard would land in
 * XOR's city). Not by where the cursor is, which NUDGE moves, but by what
 * happens: whenever BUILD turns on (B, or a placement lined up from ITEMS)
 * or a placement is lined up, the build cursor is sent home to the player
 * (useBuilder toAvatar), wherever it was. BUILD is not refused: a placement
 * lined up keeps BUILD on and cannot be stood down without cancelling it, so
 * sending the cursor home is the one way that loses nothing. With BUILD on
 * or a placement lined up as the card comes up, the view waits until both
 * are done; the view comes back after one that took it away. Whatever takes
 * the card away (NEXT, BACK, the ✕, a pause) ends the view it opened, and a
 * BUILD look still on the city.
 */
registerTutorialEffect('view-city', () => {
  // This card's view is up as it opened it: the effect's own word, not a position or an ownership BUILD clears.
  let shown = false
  // Held off for BUILD or a placement: shown again once neither is on. A view the player left by hand (RETURN) is not put back.
  let held = false
  const busy = (): boolean => useShards.getState().pending !== null || useBuilder.getState().active
  const onCity = (): boolean => useCyberspace.getState().focus?.label === CITY_LABEL
  const show = (): void => {
    if (busy()) { held = true; return }
    held = false
    const { position, plane } = cityPlace()
    // From MAIN (the course and the workshop leave the player there): out of it first, or MAIN closing under the look puts its own 2^0 back.
    outOfMain()
    viewHyperspace(position, plane, CITY_LABEL, CITY_SCALE_EXP, CITY_HEIGHT)
    // The camera's angle now: a portrait field of view chosen in Settings changes it (store/portraitFov.ts).
    setTutorialZoom(cityFrameDistance(sceneFov(), screenAspect()), { ...CITY_FROM })
    shown = true
  }
  /** The city's look ended, BUILD's with it: BUILD stays on (a placement may be lined up), its cursor at the player. */
  const endLook = (): void => {
    if (useBuilder.getState().active) useBuilder.getState().toAvatar()
    else if (cityViewUp()) exitHyperspaceView()
    else if (onCity()) useCyberspace.getState().clearFocus()
    if (shown) setTutorialZoom(null)
  }
  /** BUILD turned on, or a placement was lined up, while the card is up: home, wherever the cursor was. */
  const sendHome = (): void => {
    if (shown) held = true
    endLook()
    shown = false
  }
  let live = true
  // After the change that ended BUILD or the placement has run its course (BUILD's exit brings its own look home
  // after it turns off), never inside it; and only while the card is still up.
  const again = (): void => { queueMicrotask(() => { if (live && held && !busy() && !cityViewUp()) show() }) }
  const offShards = useShards.subscribe((st, prev) => {
    if (st.pending === prev.pending) return
    if (st.pending !== null) sendHome()
    else again()
  })
  const offBuilder = useBuilder.subscribe((st, prev) => {
    if (st.active === prev.active) return
    if (st.active) sendHome()
    else again()
  })
  show()
  return () => {
    live = false
    offShards()
    offBuilder()
    if (shown || cityViewUp() || onCity()) endLook()
    shown = false
  }
})

/** About how much of the screen's height the coach's card covers at its top (a fifth on a desktop, a quarter on a phone). */
const COACH_COVER = 0.2

/** The window's width over its height; 1 where there is no window. */
function screenAspect(): number {
  if (typeof window === 'undefined' || !(window.innerHeight > 0)) return 1
  return window.innerWidth / window.innerHeight
}

/** At the dirt plot by the course: standing on it, as the chain's head says. */
registerTutorialWatcher('at-plot', (onDone) => watchArrival((at, layout) => onPlot(layout.frame, at), onDone))

/** In the dig chunk: standing in it, as the chain's head says. */
registerTutorialWatcher('at-chunk', (onDone) => watchArrival((at, layout) => { const dig = digChunk(layout); return !!dig && inDigChunk(dig, at) }, onDone))
