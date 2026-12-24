/**
 * useBuilder.ts - BUILD mode: placing things anywhere in cyberspace without
 * going there.
 *
 * arkinox, 2026-10-07 (R5, R6): "deploying shards and messages should now use
 * the builder system instead [of piggybacking on the avatar position]. Deploy
 * will center the builder at the avatar's position but the position should be
 * easily changeable." and "you can exit build mode like you exit the
 * workshop; exiting leaves the view where it is (does not snap back to
 * avatar)." The view half of R6 is superseded (arkinox, 2026-11-17): exiting
 * goes back to HOP, below.
 *
 * What the mode is made of:
 *
 * - The build cursor is the free view's cursor (lib/buildCursor.ts). Entering
 *   starts a free view, so the pad, W A S D, R and F, + and - and the Position
 *   panel's VIEW all move the build cursor with no new wiring, and the zoom
 *   sets its step and the cell a placement is centered in: zoom out to 2^6 and
 *   every step is 2^6 gibsons and a dropped shard is centered in a 2^6 cell.
 *   No second cursor, no second camera.
 * - Building never moves you and never signs a move. A free view is not your
 *   head (`atHead` is false), and every path to a movement action (COMMIT,
 *   the route overlay, the next-action button, the HOSAKA offer, the tether
 *   and its landing ghost) is taken only from your head. The keyboard's Space
 *   and X are routed here too (useKeyboard), so neither reaches the movement
 *   store while building.
 * - DEPLOY happens in BUILD mode. Any deploy that starts while the mode is off
 *   turns it on (the subscription at the bottom), with the build cursor where
 *   you are looking if a view is up and on your avatar if not, and the deploy
 *   lands at the build cursor (useShards `deploy`). A deploy started while
 *   building leaves the cursor where you put it.
 * - Leaving goes back to HOP (arkinox, 2026-11-17: "I don't like how exiting
 *   build mode goes into a nonstandard VIEW mode. It should just go back to
 *   HOP."). This replaces R6's "exiting leaves the view where it is": the
 *   free view BUILD rode used to stay up, labeled BUILD but not the
 *   standard VIEW, with the cursor off your head, COMMIT hidden and a
 *   RETURN TO AVATAR to get out of it. Now every way out (EXIT, Esc, B, the
 *   mode ring, a DEPLOY's end, the workshop's CANCEL, PLACE OBJECT's
 *   workshop) ends that view, so the cursor and the camera are home at your
 *   head and the movement controls are back. The zoom is the one you had
 *   before BUILD (or the view it started from) began, as the old EXIT then
 *   RETURN TO AVATAR left it, so a zoom the view chose (a /C/ region's, a
 *   pin's, an item's) is not carried into HOP; a build cursor already on
 *   your avatar keeps the zoom you are at, since the picture is the same.
 *   Nothing the view came from (a Nearby list, a door's card, the Secrets
 *   list) reopens, as when the ring leaves VIEW for BUILD (#675). A caller
 *   that puts a view of its own up at once (SCAN, MOVE, ADD) hands over
 *   instead (`exit` with `handoff`), and its view replaces BUILD's.
 * - Escape leaves the mode, like the workshop's close. The mode is a chip on
 *   the Escape stack (hooks/useEscape.ts), registered here when it turns on
 *   rather than by a component, because the mode outlives its bar: the bar
 *   steps aside while a deploy is lined up, and the mode does not. A deploy's
 *   bar, opened later, is the more recent chip and closes first; a modal or
 *   the menu closes before either.
 * - A session that began from DEPLOY and never moved the build cursor off
 *   your avatar ends with that deploy, hidden or canceled: it was only ever
 *   a deploy at your avatar, and staying in BUILD mode afterwards left COMMIT
 *   and the phone's COMMIT and RECALL hidden until EXIT (found in review,
 *   2026-10-07). Once the cursor has left your avatar, you are building
 *   somewhere, and the mode stays for the next placement.
 * - A placement lines the same thing up again (arkinox, 2026-10-23: "after I
 *   place something, I'd actually like build to default to that same object
 *   so I can place another one. Switching the object should be a choice"),
 *   with every setting it went out with (useShards `placedLast`, which says
 *   which types repeat and why the others do not). Move and press again for
 *   the next copy. CANCEL stands it down where a placement used to leave
 *   you, in BUILD mode with this bar, never back in the Models modal or the
 *   workshop; PLACE OBJECT switches; PLACE AGAIN brings the last one back.
 *   Where the mode ends with the placement (the DEPLOY above), nothing is
 *   lined up again.
 * - Entering takes the camera back from a hyperspace view (EARTH, a stop, the
 *   scrubber), the way starting to spectate does, so the gibson field comes
 *   back and no second bar offers a RETURN that would end the mode.
 * - The chain explorer aims the build cursor (arkinox, 2026-10-08: "Chain ui
 *   chip comes back; scrubbing a chain moves the build cursor to that chain
 *   position"). In BUILD mode a step along a chain, yours or a spectated
 *   avatar's, by the CHAIN chip or [ ] Home End, puts the build cursor on
 *   that action's place in that action's plane (`scrubTo`) and nothing else:
 *   the scene does not go into history (`exploreIndex` stays null), your
 *   head, chain and lined-up plane are untouched, and nothing is signed. The
 *   explorer's mark is `scrub`, the action last aimed at; the cursor stays
 *   where that action put it until you move it some other way, and the mark
 *   stays too, so ] carries on from there. Every other way of opening an
 *   action (the Chain panel, a notification, a broken chain's SHOW THE ROW)
 *   goes through `walkChain` and aims the same way.
 * - Spectating does not end the mode (arkinox, 2026-10-08: "Spectating
 *   should be allowed in build mode and shouldnt end it. Then you can scrub
 *   thru other avatars chains and build near them."). The driven view stays
 *   up beside the spectation (useCyberspace `beginSpectate` with keepView):
 *   the build cursor goes to their spawn, then to their head when the chain
 *   arrives, the pad keeps driving it, and END SPECTATION leaves it where it
 *   is. Spectating stays read-only: your head is not on screen, so nothing
 *   can commit. Entering BUILD while spectating or in history starts the
 *   build cursor on what is on screen and keeps the spectation. Leaving
 *   BUILD while spectating goes back to plain spectating, at the action
 *   last aimed at, since a free view does not stand beside a spectation
 *   outside the mode.
 * - The mode ends by itself when the view it rides ends some other way
 *   (Earth, a stop, a deployment, an identity switch), or when your
 *   position is replaced under it (a respawn, a ride arriving, the relays'
 *   version of your chain chosen), which carries the cursor off to your
 *   new head. A deploy still lined up then cannot stay, since a
 *   deploy happens only at a build cursor, but the work is not lost: a
 *   message's text waits in the composer (`messageDraft`), a model is still
 *   in the workshop, and a toast says what happened and why.
 *
 * Room for the next PRs. Build regions and drafts (PR 2, ruling B2: a cube
 * per room, one bag per region, one region key per region at COMMIT) belong
 * in this store beside `active`: a list of regions, each a cube at a chosen
 * height around a corner the build cursor picks, and a list of drafts, each a
 * placement inside one region. Both read the cursor and plane through
 * lib/buildCursor.ts, as a single deploy does now, and both are local until a
 * grouped COMMIT, which is why nothing here touches the chain.
 */

import { create } from 'zustand'
import { placeCrossing, usePlaceCrossing } from './placeCrossing'
import { cancelWaitingMoves, ownStand, samePosition, useCyberspace, VIEW_FOCUS_LABEL } from './useCyberspace'
import { copyLinedUp, movable, movingId, onSwitchHandBack, pendingCorner, placingCopy, positionOf, useShards, type DeployPending } from './useShards'
import { useWorkshop } from './useWorkshop'
import { deployPoint, placedStep, placedStepOf, shardDeployPoint } from '../lib/space'
import { originIsCorner } from '../lib/shardOrigin'
import { lookOf } from '../lib/looks'
import { useHyperspace } from './useHyperspace'
import { BRIEF_TOAST_MS, useToast } from './useToast'
import { depName, useStash } from '../hud/stash'
import { registerEscape } from '../hooks/useEscape'
import { buildPlane, buildStepOf, placedCursor } from '../lib/buildCursor'
import type { Plane } from 'cyberspace-core'
import type { Position } from '../lib/space'
import { landFly } from '../lib/viewFly'
import { askCameraSnap } from '../lib/cameraSnap'
import { positionHex } from '../lib/events'
import { useRegion } from './useRegion'
import { useSecrets } from './useSecrets'
import { resetDoorReturn } from '../lib/doorReturn'

/**
 * Whether BUILD is retired as a mode for the player on screen (past the tour: store/modeOrder.ts customModesApply),
 * and how a placing session opens its VIEW on a place. Both are handed in by store/placeSession.ts, which can read the
 * mode list and VIEW's toggle; this store cannot import them without a cycle. Until then, BUILD is a mode as before.
 */
let buildRetired: () => boolean = () => false
let openPlaceView: ((at: Position, plane: Plane, label: string, scaleExp?: number) => void) | null = null
let keepPlacingView: () => void = () => {}
export function setPlacingHooks(h: { retired: () => boolean; openView: (at: Position, plane: Plane, label: string, scaleExp?: number) => void; ended: () => void }): void {
  buildRetired = h.retired
  openPlaceView = h.openView
  keepPlacingView = h.ended
}

/** Look at a placed thing before moving or adding to it: VIEW on it past the tour (a placing session), else a plain look. */
function lookAtPlaced(at: Position, plane: Plane, label: string, scaleExp: number): void {
  if (buildRetired() && openPlaceView) openPlaceView(at, plane, label, scaleExp)
  else useCyberspace.getState().focusItem(at, plane, label, scaleExp)
}

/** How a session of BUILD mode began: the BUILD control (or B), or a DEPLOY. */
export type BuildEntry = 'build' | 'deploy'

/** The label the free view carries while it is the build cursor. */
export const BUILD_FOCUS_LABEL = 'BUILD'

export interface BuilderState {
  /** BUILD mode is on: the free view is the build cursor and placements land there. */
  active: boolean
  /**
   * A placing session, not a mode (owner, 2026-12-03: only MAIN and VIEW; PROPOSAL-v2.md phase 5): past the tour the
   * Builder still does the work under the deploy cards (the cursor, STEP, rooms, AGAIN), but nothing names it BUILD.
   * It begins in VIEW (store/placeSession.ts opens one at MAIN's crosshair first), shows VIEW's pad and the PLACE
   * chooser in place of the BUILD bar, ends when what it placed is done, and leaves VIEW standing.
   */
  quiet: boolean
  /** How this session began; null while the mode is off. */
  via: BuildEntry | null
  /**
   * The build cursor has been somewhere other than your avatar (in your
   * plane) during this session. A session from DEPLOY that never has ends
   * when its deploy does.
   */
  leftAvatar: boolean
  /**
   * A message whose deploy was ended under it (the view moved away, or your
   * position was replaced): the composer starts with it, so nothing written
   * is lost. Taken, and cleared, by the next composer that opens.
   */
  messageDraft: string | null
  /** The same for HIDE CASHU (its message's text, note and token), apart from MESSAGE's so neither overwrites the other. */
  cashuDraft: string | null
  /**
   * A key, a chest or hidden audio whose deploy BUILD mode had to end, kept
   * whole the way a message's text is: the composer that opens next starts
   * from it (audio's file is already uploaded, so it is not uploaded again).
   */
  itemDraft: DeployPending | null
  /**
   * The action of the chain on show (yours, or the spectated avatar's) that
   * the build cursor was last aimed at by the chain explorer; null for the
   * head, or before any scrub. The explorer's mark in BUILD mode, in place
   * of `exploreIndex`, which stays null so the scene never goes into history.
   */
  scrub: number | null
  /**
   * Aim the build cursor at action `index` of the chain on show, in its
   * plane; null or past the end is the head. Moves nothing else.
   */
  scrubTo: (index: number | null) => void
  /** Step the aimed action; clamps at both ends. */
  scrubStep: (delta: number) => void
  /**
   * Turn BUILD mode on. From the BUILD control and from DEPLOY alike, the
   * build cursor starts where you are looking when a view is up (a place you
   * went to see, the Earth pin, a stop), and on your avatar otherwise,
   * including in a view of the whole cube (EARTH, CYBERSPACE, THE RIDE) (R5,
   * and ruling A, 2026-10-07). Already on, this changes nothing, so a deploy
   * started while building lands where the cursor already is.
   */
  enter: (via?: BuildEntry) => void
  /**
   * Leave BUILD mode, back to HOP: the build view ends, so the cursor and
   * the camera are home at your head, at the zoom you had before it began
   * (or, on your avatar, the zoom you are at) (arkinox, 2026-11-17). Spectating, there is no HOP: the scene goes back to watching
   * them. With `handoff` the build view is left for the caller, which puts a
   * view of its own up at once (SCAN, MOVE, ADD). Refused while a deploy is
   * lined up: leaving would cancel it, which is CANCEL's (or Escape's) to
   * do, so the B key, EXIT BUILD and EXIT all agree. A copy lined up after a
   * placement (useShards `copyLinedUp`) is stood down instead. With
   * `keepCursor` (a switch of mode: the pad, B) the build cursor stays where
   * it is as HOP's cursor (useCyberspace `clearFocus`); EXIT and Esc still
   * bring it home.
   */
  exit: (opts?: { handoff?: boolean; keepCursor?: boolean }) => void
  /** On, or off. The B key and the BUILD control: off is a switch into HOP, keeping the cursor. */
  toggle: () => void
  /** Bring the build cursor, and the view with it, back to your avatar. Still building. */
  toAvatar: () => void
  /** The composer took the kept message. */
  takeMessageDraft: () => string | null
  /** HIDE CASHU took its kept text. */
  takeCashuDraft: () => string | null
  /** The kept key, chest or audio draft of that type, taken: the composer owns it now. */
  takeItemDraft: (type: 'key' | 'chest' | 'audio') => DeployPending | null
}

/**
 * The free view the build cursor rides is standing: driven, and not in
 * history. A spectation may stand beside it (arkinox, 2026-10-08).
 */
function viewStands(s: ReturnType<typeof useCyberspace.getState>): boolean {
  return s.focus?.drive === true && s.exploreIndex === null
}

/** The center of all cyberspace, where HyperspacePanel's EARTH, CYBERSPACE and THE RIDE views point. */
const CUBE_CENTER = 1n << 84n

/**
 * The looks at the whole cube, by their labels: HyperspacePanel's EARTH and CYBERSPACE, and THE RIDE (store/rideScreen.ts
 * RIDE_LOOK_LABEL; not imported, which would be a cycle: rideScreen imports this file).
 */
const WHOLE_CUBE_LOOKS: ReadonlySet<string> = new Set(['EARTH', 'CYBERSPACE', 'THE RIDE'])

/**
 * A view of the whole cube (EARTH, CYBERSPACE, THE RIDE), not of a place in it: one of those looks, its cursor, or a
 * plain look, still on the centre. A VIEW that came to the centre as a place (the View panel's coordinate, a /C/ link,
 * VIEW HERE, a drag, a nudge) is a view of that place like any other: PLACE HERE places there (owner, 2026-12-24: "the
 * PLACE HERE should always place at the currently viewed coord").
 */
function wholeCube(s: ReturnType<typeof useCyberspace.getState>): boolean {
  if (!s.focus || !WHOLE_CUBE_LOOKS.has(s.focus.label)) return false
  const at = s.focus.drive ? s.cursor : s.focus.position
  return at.x === CUBE_CENTER && at.y === CUBE_CENTER && at.z === CUBE_CENTER
}

/** The build cursor sits on your avatar, in the plane your head shows: the pad's RECALL slot is WALK then (hud/TouchControls). */
export function onAvatar(s: ReturnType<typeof useCyberspace.getState>): boolean {
  return samePosition(placedCursor(s), s.standing ?? s.position) && buildPlane(s) === s.plane
}

/**
 * A view left for a mode, not for a RETURN: the Nearby list, a door's card
 * or the Secrets list it came from stays shut (#675). The ring's VIEW to
 * BUILD does this (padMode leaveViewForMode), and so does leaving BUILD for
 * HOP, whichever way BUILD was entered.
 */
export function dropViewReturns(): void {
  useShards.getState().setNearbyReturn(null)
  resetDoorReturn()
  useSecrets.getState().focus(null)
}

/**
 * What the free view becomes once the mode is off. One kept through a
 * spectation cannot stand without the mode, so it ends and the scene goes
 * back to watching them, at the action last aimed at (`scrub`). A free view
 * on your avatar shows what your head shows: it ends, keeping the zoom.
 * Left the usual way (`home`), any other ends too, back at the zoom you had
 * before it began: HOP at your head, the cursor kept where it is when
 * `keepCursor` (a switch of mode). Otherwise (a hand-off, or the mode ended
 * under it) it stays for whatever comes next.
 */
function settleView(scrub: number | null, home = false, keepCursor = false): void {
  const cs = useCyberspace.getState()
  if (!cs.focus?.drive) return
  if (home) dropViewReturns()
  if (cs.spectate) {
    cs.clearFocus(true)
    if (scrub !== null) useCyberspace.getState().explore(scrub)
    return
  }
  if (onAvatar(cs)) cs.clearFocus(true)
  else if (home) cs.clearFocus(false, keepCursor)
}

export const useBuilder = create<BuilderState>((set, get) => ({
  active: false,
  quiet: false,
  via: null,
  leftAvatar: false,
  messageDraft: null,
  cashuDraft: null,
  itemDraft: null,
  scrub: null,

  scrubTo: (index) => {
    if (!get().active) return
    const cs = useCyberspace.getState()
    const chain = cs.focusChain()
    const last = chain.length - 1
    // A spectated pubkey with no chain on the relay: nothing to aim at.
    if (last < 0) return
    const i = index === null || index >= last ? null : Math.max(0, Math.floor(index))
    const action = cs.focusStand(i ?? last) ?? chain[i ?? last]
    // Its place, in its plane, as history would show it: the coordinate the
    // chain stands on there (a game's entry point, a broken chain's last
    // valid place, the last action that counts from a proof the relay's
    // rules reject on: store focusStand). Only the view's cursor moves (aimView).
    cs.aimView(action.position, action.plane)
    set({ scrub: i })
  },

  scrubStep: (delta) => {
    const last = useCyberspace.getState().focusChain().length - 1
    const from = get().scrub ?? last
    get().scrubTo(Math.min(last, Math.max(0, from + delta)))
  },

  enter: (via = 'build') => {
    // Into BUILD: a move of yours waiting on THE DRAIN is called off, as it is entering a VIEW.
    cancelWaitingMoves()
    if (get().active) return
    // Region mode is a VIEW tool: BUILD ends it (arkinox, 2026-11-11).
    useRegion.getState().exit()
    // The camera back from a hyperspace view first, as spectating does
    // (useHyperspace.ts): its ownership hides the gibson field and stands a
    // second bar up whose RETURN would end the mode.
    const hs = useHyperspace.getState()
    if (hs.viewOwned || hs.scrubHeight !== null) {
      useHyperspace.setState({ scrubHeight: null, viewOwned: false, viewedStop: null })
    }
    // VIEW's fly not yet landed lands now: the cursor below, and whether it
    // has left your avatar, are where the view has flown (lib/viewFly.ts).
    landFly()
    const cs = useCyberspace.getState()
    // Where you are looking is where building starts, from BUILD and from
    // DEPLOY alike (arkinox, 2026-10-07, ruling A on review finding 3): a
    // view you drove somewhere (VIEW, the Earth pin, a recent or starred
    // place) keeps its cursor; a plain view (a stop, a tapped block, a
    // deployment) starts the cursor on what it frames. With no view up, at
    // your head, it starts on your avatar in the plane your head shows.
    // EARTH, CYBERSPACE and THE RIDE look at the whole cube from its center:
    // there is no place in them to build, and the center is Earth's core at
    // 2^52 and up. They count as no view (found in review, 2026-10-07).
    // Spectating or in history, what is on screen is an avatar at an action:
    // the build cursor starts there, the spectation stays, and the action in
    // history becomes the explorer's mark (arkinox, 2026-10-08).
    if (cs.spectate !== null || cs.exploreIndex !== null) {
      const scrub = cs.exploreIndex
      cs.driveHere(BUILD_FOCUS_LABEL)
      set({ active: true, quiet: buildRetired(), via, scrub, leftAvatar: !onAvatar(useCyberspace.getState()) })
      return
    }
    const looking = cs.focus !== null && !wholeCube(cs)
    // A placing session past the tour is VIEW to the player (store/placeSession.ts): what it starts on is a VIEW, so
    // VIEW stands when it ends, never a plain look the old HOP would be left under.
    const quiet = buildRetired()
    if (!looking) { if (quiet) cs.viewAt({ ...cs.position }, cs.plane, VIEW_FOCUS_LABEL); else cs.focusOn(cs.position, cs.plane, BUILD_FOCUS_LABEL, undefined, true) }
    else if (!cs.focus?.drive) { if (quiet) cs.viewAt({ ...cs.anchor }, cs.anchorPlane, VIEW_FOCUS_LABEL); else cs.focusOn(cs.anchor, cs.anchorPlane, BUILD_FOCUS_LABEL, undefined, true) }
    else if (quiet && !cs.focus.view) useCyberspace.setState({ focus: { ...cs.focus, view: true } })
    // A VIEW framed on the thing frames the build cursor's cell, as BUILD always has.
    else if (cs.focus.fit || cs.focus.item) useCyberspace.setState({ focus: { ...cs.focus, fit: undefined, item: undefined } })
    set({ active: true, quiet: buildRetired(), via, scrub: null, leftAvatar: !onAvatar(useCyberspace.getState()) })
  },

  exit: (opts) => {
    if (!get().active) return
    // A copy lined up after a placement is not a deploy to wait on: leaving
    // stands it down, so B and EXIT end the mode right after a placement as
    // they always did (Esc is DONE there, hud/stash.ts donePlacing).
    if (copyLinedUp(useShards.getState())) useShards.getState().cancelDeploy()
    if (!get().active || useShards.getState().pending) return
    const scrub = get().scrub
    // A placing session leaves VIEW standing where it was: it was never a mode of its own.
    const quiet = get().quiet
    // Off first, so the view change below is not read as the view ending
    // under a live build mode.
    set({ active: false, quiet: false, via: null, leftAvatar: false, scrub: null })
    if (quiet) { keepPlacingView(); return }
    settleView(scrub, opts?.handoff !== true, opts?.keepCursor === true)
  },

  toggle: () => { if (get().active) get().exit({ keepCursor: true }); else get().enter('build') },

  toAvatar: () => {
    if (!get().active) return
    const cs = useCyberspace.getState()
    // The mark goes with it: back at your avatar, the CHAIN chip and the
    // trail are at your head again, not at the action last aimed at (review
    // of #235: the chip read 2/4 and the trail split at 2 after RETURN).
    set({ scrub: null })
    // While spectating, aimed rather than re-focused, which would end the
    // spectation: you are still watching them.
    if (cs.spectate) cs.aimView(cs.position, cs.plane)
    // A placing session (quiet) rides VIEW: home is VIEW's own RECALL (padMode viewToAvatar), a fly landed first, VIEW,
    // its row and the cards staying (owner, 2026-12-05: "if i press the person button, the old controls and layout
    // return. this should not happen"). A BUILD focus here ended VIEW, and the old HOP pad came back.
    // As VIEW's RECALL does (padMode viewToAvatar), the queued RETURN views and the pin go too (review of #1149).
    else if (get().quiet) {
      // As VIEW's RECALL, instant (lib/cameraSnap.ts).
      askCameraSnap()
      landFly(true)
      dropViewReturns()
      const v = useCyberspace.getState()
      v.clearPin()
      v.focusOn(ownStand(v), v.plane, VIEW_FOCUS_LABEL, undefined, true, false, { view: true })
    }
    else cs.focusOn(ownStand(cs), cs.plane, BUILD_FOCUS_LABEL, undefined, true)
  },

  takeMessageDraft: () => {
    const draft = get().messageDraft
    if (draft !== null) set({ messageDraft: null })
    return draft
  },

  takeCashuDraft: () => {
    const draft = get().cashuDraft
    if (draft !== null) set({ cashuDraft: null })
    return draft
  },

  takeItemDraft: (type) => {
    const draft = get().itemDraft
    if (!draft || draft.type !== type) return null
    set({ itemDraft: null })
    return draft
  },
}))

/**
 * BUILD mode ended by something other than EXIT: the view moved somewhere
 * you cannot build from, your avatar was moved under it, or you switched
 * identity. The deploy lined up at the build cursor cannot stay, but what
 * went into it is kept for the composer that opens next. The toast says
 * only BUILD MODE ENDED (arkinox, 2026-11-02: "none of the other text"),
 * except when a placement already on its way still lands where it was aimed:
 * then one line says so, so nobody places it again and makes two.
 */
/**
 * What a placement stood down before it went out leaves for its composer: a message's text, or an item, a chest or
 * hidden audio whole; nothing for a move, a copy, a door or a shard.
 */
function draftOf(pending: DeployPending): Pick<BuilderState, 'messageDraft'> | Pick<BuilderState, 'cashuDraft'> | Pick<BuilderState, 'itemDraft'> | null {
  if (movingId(pending) !== null || placingCopy(pending)) return null
  if (pending.type === 'message') return pending.cashu ? { cashuDraft: pending.text } : { messageDraft: pending.text }
  if (pending.type === 'audio' || pending.type === 'key' || (pending.type === 'chest' && !pending.door)) return { itemDraft: pending }
  return null
}

function endUnder(switched = false): void {
  // A copy lined up after a placement was placed already: asked before the
  // mode goes off, which forgets `placedLast`. It stands down quietly, with
  // no draft kept.
  const copy = copyLinedUp(useShards.getState())
  useBuilder.setState({ active: false, via: null, leftAvatar: false, scrub: null })
  if (copy) useShards.getState().cancelDeploy()
  const shards = useShards.getState()
  const pending = shards.pending
  // Already hiding (deployStatus working): the key is being computed for the
  // place it was aimed at, and it finishes there, so nothing is kept or
  // canceled (found in review, 2026-10-07: it used to say "kept" and publish).
  const working = pending !== null && shards.deployStatus === 'working'
  if (pending && !working) {
    // A message, a key, a chest or hidden audio is kept whole for the
    // composer that opens next (audio's file is uploaded already). A door
    // holds nothing yet; a chest's move leaves it where it stood; a shard
    // aimed into a chest gives the chest back through cancelDeploy
    // (chestBack); a shard's deploy leaves its model unchanged in the
    // workshop. The deploy's height and bag settings go with it.
    // A move of anything leaves it where it stood: it is placed already, and
    // a draft of it would hide a second copy. PLACE from ITEMS is the same:
    // the item is still in ITEMS, one tap from PLACE again.
    const draft = draftOf(pending)
    if (draft) useBuilder.setState(draft)
    // Not back to the chest composer: the view went somewhere on purpose.
    useStash.setState({ returnToChest: false })
    shards.cancelDeploy()
  }
  // A shard being signed into a chest publishes nothing: it goes back to the
  // chest composer. After an identity switch the hide is refused unless its bag
  // was signed already (useShards signBag), so nothing is promised then.
  const lands = !switched && pending !== null && working && !(pending.type === 'shard' && pending.intoChest)
  useToast.getState().show({ label: 'BUILD MODE ENDED', meta: lands ? STILL_LANDS : '', mark: 'build', ms: BRIEF_TOAST_MS })
}

/** BUILD MODE ENDED's one extra line, while a placement already on its way finishes where it was aimed. */
export const STILL_LANDS = 'It still lands where you aimed it.'

useCyberspace.subscribe((s, prev) => {
  const b = useBuilder.getState()
  if (!b.active) return
  // Why the mode ends is asked in order, most particular first, since an
  // identity switch and a chain chosen from the relays also clear the view:
  // reading them as the view moving away gave the wrong reason (review of
  // #235). Another identity first: everything about the old one is gone.
  if (s.identity.pubkey !== prev.identity.pubkey) { endUnder(true); settleView(null); return }
  // Your position replaced under the mode, carrying the cursor to the new
  // head: a new chain head that also wrote the cursor. Only a respawn, a ride
  // arriving and a chain chosen from the relays do both. A move committed
  // before building lands without touching the cursor, and the mode stays.
  const headChanged = s.prevEventId !== prev.prevEventId || s.genesisId !== prev.genesisId
  if (headChanged && s.cursor !== prev.cursor) {
    endUnder()
    settleView(null)
    return
  }
  // The view the build cursor rides ended some other way.
  if (!viewStands(s)) { endUnder(); return }
  // The mark is an index into the chain on show; it stands only while that
  // index is still the same action. Another chain on show (a spectation
  // begun, switched or ended), or the same avatar's chain replaced (they
  // respawned), drops it, as history's `keep` does outside the mode
  // (setSpectateChain). The cursor stays where it was aimed.
  if (b.scrub !== null) {
    const same = s.spectate?.pubkey === prev.spectate?.pubkey
      && (s.spectate === null || s.spectate.actions === prev.spectate?.actions
        || s.spectate.actions[b.scrub]?.id === prev.spectate?.actions[b.scrub]?.id)
    // A chain still being read grows at its old end (SpectateState `stretch`): the same action, at the index it has now.
    const mark = !same && s.spectate && s.spectate.pubkey === prev.spectate?.pubkey && prev.spectate.stretch ? prev.spectate.actions[b.scrub]?.id : undefined
    const at = mark === undefined ? -1 : s.spectate!.actions.findIndex((a) => a.id === mark)
    if (!same) useBuilder.setState({ scrub: at >= 0 ? at : null })
  }
  if (!b.leftAvatar && !onAvatar(s)) useBuilder.setState({ leftAvatar: true })
})

/**
 * Each identity's composer drafts (`messageDraft`, `cashuDraft`, `itemDraft`), filed by pubkey (review of #1147: an item's draft
 * holds its forged keypair, which must never reach another identity). They live in this tab's memory only, as they
 * always did, so nothing stored is touched: a switch files the old identity's away and brings back the new one's, and
 * switching back finds them again.
 */
type Drafts = Pick<BuilderState, 'messageDraft' | 'cashuDraft' | 'itemDraft'>
const NO_DRAFTS: Drafts = { messageDraft: null, cashuDraft: null, itemDraft: null }
const draftsByOwner = new Map<string, Drafts>()

/** File `owner`'s draft of a placement stood down under another identity (useShards onSwitchHandBack). */
function fileDraftFor(owner: string, pending: DeployPending): void {
  // A shard aimed into a chest leaves the chest's draft, as its CANCEL does (useShards chestBack).
  const draft = pending.type === 'shard' && pending.intoChest ? { itemDraft: { type: 'chest' as const, ...pending.intoChest.draft } } : draftOf(pending)
  if (!draft || !owner) return
  if (owner === useCyberspace.getState().identity.pubkey) { useBuilder.setState(draft); return }
  draftsByOwner.set(owner, { ...(draftsByOwner.get(owner) ?? NO_DRAFTS), ...draft })
}
onSwitchHandBack(fileDraftFor)

// After the session's own ending above (endUnder, which drafts what was lined up): a placement still lined up with no
// session (over MAIN, or one refused earlier) is the old identity's too, drafted for it and stood down; a composer
// open on it closes; then the drafts change hands. A placement on its way finishes, or is refused and handed back.
useCyberspace.subscribe((s, prev) => {
  const from = prev.identity.pubkey
  const to = s.identity.pubkey
  if (to === from) return
  const sh = useShards.getState()
  if (sh.pending !== null && sh.deployStatus !== 'working') {
    const draft = draftOf(sh.pending)
    if (draft) useBuilder.setState(draft)
    sh.cancelDeploy()
  }
  useStash.getState().close()
  const b = useBuilder.getState()
  if (from && (b.messageDraft !== null || b.cashuDraft !== null || b.itemDraft !== null)) draftsByOwner.set(from, { messageDraft: b.messageDraft, cashuDraft: b.cashuDraft, itemDraft: b.itemDraft })
  const back = draftsByOwner.get(to) ?? NO_DRAFTS
  draftsByOwner.delete(to)
  useBuilder.setState({ messageDraft: back.messageDraft, cashuDraft: back.cashuDraft, itemDraft: back.itemDraft })
})

useShards.subscribe((s, prev) => {
  // A chest handed back by a shard aimed into it (useShards `chestBack`,
  // set when PUT IN CHEST signs the shard and when the aim is canceled) is
  // kept here as `itemDraft`, the one place the chest composer restores
  // from, whether the Stash reopens the composer at once or the user opens
  // SEAL A CHEST later. useShards cannot write it: it would have to import
  // this store, which imports it.
  if (s.chestBack !== null && s.chestBack !== prev.chestBack) {
    const draft = useShards.getState().takeChestBack()
    if (draft) useBuilder.setState({ itemDraft: { type: 'chest', ...draft } })
  }
  // A door sealed: "then build" (chest and door design, 4.2). The mode stays on
  // however it started, the red cube up, and the next placement starts at the
  // door's height, so what is placed next is sealed to it.
  if (s.pending === null && prev.pending?.type === 'chest' && prev.pending.door && !prev.pending.move && s.deployStatus === 'done' && prev.deployStatus !== 'idle') {
    const height = s.mine[s.mine.length - 1]?.chest?.door
    if (useBuilder.getState().active) useBuilder.setState({ via: 'build' })
    if (height !== undefined) useShards.setState({ deployInto: height })
  }
  // A placement lines the same thing up again (useShards `placedLast`) only
  // where BUILD mode goes on after it. Where the mode ends with the placement
  // (a DEPLOY that never left your avatar), or already ended while it hid,
  // the copy stands down as the placement used to leave it, and the rest of
  // this reads that as the deploy ending.
  if (s.pending !== null && s.deployStatus === 'done' && prev.deployStatus === 'working') {
    const w = useBuilder.getState()
    // Over MAIN no session runs (store/mainPlace.ts), and the copy stays under its cards as it does in VIEW: AGAIN
    // is the deploy's own there, until DONE (found in review of #1147: a real HIDE over MAIN stood it down).
    const overMain = useCyberspace.getState().placeAim !== null
    if ((!w.active && !overMain) || (w.active && w.via === 'deploy' && !w.leftAvatar && !w.quiet)) {
      useShards.setState({ pending: null, placedLast: null })
      return
    }
  }
  // Every deploy happens in BUILD mode (R5): one that starts with the mode
  // off turns it on, at the place you are looking or else your avatar, so
  // the deploy lands at the build cursor and never at a cursor lined up for
  // a move.
  // A new deploy, not only the first: one lined up while an earlier one is
  // still hiding after the mode ended starts the mode again too.
  // Past the tour the placing session opens VIEW first, at MAIN's crosshair when it starts there (store/placeSession.ts).
  // Never under cards up over MAIN (store/mainPlace.ts `placeAim`): MAIN has no view for a session to ride.
  if (s.pending !== null && s.pending !== prev.pending && !useBuilder.getState().active && !buildRetired() && useCyberspace.getState().placeAim === null) useBuilder.getState().enter('deploy')
  // CANCEL on a deploy from the workshop goes back to the workshop, not to
  // BUILD mode and then the view (arkinox, 2026-10-16): the mode the deploy
  // turned on ends with it, wherever the cursor went, and the bench reopens
  // on the model. A BUILD session you started yourself stays on under it.
  if (s.workshopBack !== null && s.workshopBack !== prev.workshopBack) {
    const id = useShards.getState().takeWorkshopBack()
    const w = useBuilder.getState()
    if (w.active && w.via === 'deploy') w.exit()
    if (id) useWorkshop.getState().openWorkshop(id)
    return
  }
  // A DEPLOY that never left your avatar was only ever a deploy at your
  // avatar: when it ends, hidden or canceled, so does the mode.
  const b = useBuilder.getState()
  if (s.pending === null && prev.pending !== null && b.active && b.via === 'deploy' && !b.leftAvatar) b.exit()
})

/**
 * EDIT on a shard you hid (SecretModal): BUILD mode on the shard itself, its
 * deploy lined up as it stands (useShards startEditShard), so the ghost sits
 * exactly on it until you move it. The view goes to the shard first, at the
 * zoom it was placed at or its own size, whichever is coarser, and BUILD
 * starts on what the view frames (`enter`); the STEP is the cell it was
 * snapped to (lib/space.ts placedStep), so nothing shifts before you aim. A
 * BUILD session already on is ended first: its cursor is somewhere else.
 */
export function editPlaced(eventId: string): void {
  if (useShards.getState().mine.find((m) => m.eventId === eventId)?.shard) movePlaced(eventId)
}

/**
 * MOVE on anything of yours that can move (useShards movable), from its card
 * or its DEPLOYED row (arkinox, 2026-11-02: "need to be able to move placed
 * items"): EDIT's way for every kind. BUILD mode comes up on the thing
 * itself with its deploy lined up as it stands, so the ghost sits exactly
 * on it until you aim it; PLACE puts it at the new place and only then
 * takes it from the old one (useShards deploy). A shard goes at the zoom it
 * was placed at or its own size, whichever is coarser; anything else at the
 * cell it was snapped to. The STEP is that cell (lib/space.ts placedStep),
 * so nothing shifts before you aim. A BUILD session already on is ended
 * first: its cursor is somewhere else.
 */
export function movePlaced(eventId: string): void {
  let shards = useShards.getState()
  const d = shards.mine.find((m) => m.eventId === eventId)
  if (!d || !movable(d, useCyberspace.getState().identity.pubkey)) return
  // A copy lined up again after a placement (useShards `placedLast`) is no
  // work of yours to lose: EDIT stands it down, as CANCEL would. Any other
  // deploy lined up still refuses.
  if (copyLinedUp(shards)) {
    shards.cancelDeploy()
    shards = useShards.getState()
  }
  if (shards.pending) return
  const b = useBuilder.getState()
  if (b.active) b.exit({ handoff: true })
  const at = positionOf(d)
  // A "corner" shard, or a chest whose custom look says corner, was snapped the corner way (DECK-0003 §1.21): its
  // step is the one whose corner snap is its own point, so EDIT's ghost starts exactly on it and PLACE moves nothing.
  const look = d.type === 'chest' ? lookOf(d) : null
  const corner = d.type === 'shard' ? originIsCorner(d.shard) : !!look && look.name === 'custom' && originIsCorner(look.closed)
  const step = placedStepOf(at, d.height, corner)
  const zoom = Math.max(d.shard?.unit ?? 0, step)
  lookAtPlaced(at, d.plane, d.type === 'shard' ? d.shard?.name || 'shard' : depName(d), zoom)
  if (d.type === 'shard') shards.startEditShard(eventId)
  else if (d.type === 'chest') shards.startMoveChest(eventId)
  else shards.startMoveItem(eventId)
  if (step < useCyberspace.getState().scaleExp) useCyberspace.getState().setBuildStep(step)
}

/**
 * Go to action `index` of the chain on show, from the CHAIN chip, [ ] Home
 * End, the Chain panel, a notification or a broken chain's row: in BUILD
 * mode it aims the build cursor there (`scrubTo`), and otherwise the scene
 * goes there in history (useCyberspace `explore`), as it always has.
 */
export function walkChain(index: number | null): void {
  if (useBuilder.getState().active) useBuilder.getState().scrubTo(index)
  else useCyberspace.getState().explore(index)
}

/** One action back or forward along the chain on show: `walkChain` by a step. */
export function stepChain(delta: number): void {
  if (useBuilder.getState().active) useBuilder.getState().scrubStep(delta)
  else useCyberspace.getState().exploreStep(delta)
}

// Escape leaves BUILD mode: on the stack from the moment the mode turns on
// until it turns off, however it turns off.
let offEscape: (() => void) | null = null
useBuilder.subscribe((s, prev) => {
  if (s.active === prev.active) return
  offEscape?.()
  offEscape = s.active ? registerEscape('chip', () => useBuilder.getState().exit()) : null
  // What PLACE AGAIN would place belongs to one BUILD mode session: each starts fresh. A quiet placing session past
  // the tour (store/placeSession.ts) is no mode: it starts and ends with each placement, and AGAIN outlives it, as it
  // does in MAIN, where no session runs, so MAKE shows AGAIN in VIEW exactly as in MAIN (review of #1147).
  if (s.quiet || prev.quiet) return
  if (useShards.getState().placedLast !== null) useShards.setState({ placedLast: null })
})

/**
 * ADD on a door of yours (chest and door design, 4.8): BUILD with the cursor
 * inside its red cube and the next placement starting at the door's height,
 * so what you place is sealed to it; the bar's place actions are ready.
 */
export function addToRoom(eventId: string): void {
  let shards = useShards.getState()
  const d = shards.mine.find((m) => m.eventId === eventId)
  const height = d?.chest?.door
  if (!d || height === undefined) return
  if (copyLinedUp(shards)) {
    shards.cancelDeploy()
    shards = useShards.getState()
  }
  if (shards.pending) return
  const b = useBuilder.getState()
  if (b.active) b.exit({ handoff: true })
  const at = positionOf(d)
  lookAtPlaced(at, d.plane, d.chest?.name || 'door', placedStep(at, height))
  useBuilder.getState().enter('build')
  useShards.setState({ deployInto: height })
}

// ADD's height lasts as long as the BUILD it started, the placement it lined up included. The GO/VIEW toggle over the
// cards (store/placeToggle.ts) stands the session down for GO while the placement goes on over MAIN, its height with it:
// the height is then that placement's, and goes when it ends there, placed (and DONE on AGAIN's copy) or canceled, so
// the next placement in MAIN starts at its own height again (review of #1348). Back in VIEW, the session holds it again.
let roomCrossed = false
useBuilder.subscribe((s, prev) => {
  if (!prev.active && s.active) { roomCrossed = false; return }
  if (!prev.active || s.active || useShards.getState().deployInto === null) return
  if (placeCrossing()) roomCrossed = true
  else useShards.setState({ deployInto: null })
})
useShards.subscribe((s, prev) => {
  if (!roomCrossed || placeCrossing() || useBuilder.getState().active) return
  if (s.pending !== null || prev.pending === null || s.deployStatus === 'working') return
  roomCrossed = false
  // A door sealed there: its own room takes what goes next (above), as a door sealed in MAIN always has.
  const p = prev.pending
  if (p.type === 'chest' && p.door && !p.move && s.deployStatus === 'done') return
  if (s.deployInto !== null) useShards.setState({ deployInto: null })
})
// Ended while it crossed (CANCEL or Esc as GO waited for MAIN, or the toggle's own fallback cancel): nothing lined up
// and no session once the crossing is over, so the height goes with it (review of #1348).
usePlaceCrossing.subscribe((c, prev) => {
  if (c.on || !prev.on || !roomCrossed || useBuilder.getState().active) return
  const sh = useShards.getState()
  if (sh.pending !== null || sh.deployStatus === 'working') return
  roomCrossed = false
  if (sh.deployInto !== null) useShards.setState({ deployInto: null })
})

// BUILD mode ending takes STEP with it, whatever is still lined up: a hide
// running when the view moved away keeps its bar, and its STEP must not step
// the cursor at your head. Here, with the mode, so it holds wherever the mode
// is loaded (it lived in store/buildStep.ts, loaded only with the deploy bar).
useBuilder.subscribe((s, prev) => {
  if (!prev.active || s.active) return
  useCyberspace.setState({ buildExact: false })
  useCyberspace.getState().setBuildStep(null)
})

// arkinox, 2026-11-11: "if I position a shard for placement in build, and
// then I zoom out, when I zoom back in sometimes the shard has changed
// position." The placement was the cursor's cell at a STEP that follows the
// zoom (lib/space.ts deployPoint), so a zoom moved it: out, to the coarse
// cell's center, and a center at one size is never a center at another.
// The first zoom while anything is lined up puts the build cursor on the
// placement as it stands, and from then on the placement is the cursor
// itself (useCyberspace `buildExact`): no zoom moves it, each move steps it
// one cell of the zoom you are at, and the camera and the cursor cube sit on
// it. A zoom that came with a new cursor (a place gone to at its own zoom:
// VIEW, a starred place, the pin) is aim, not zoom: the placement is held on
// that cursor exactly (review of #676). On your avatar, putting the cursor
// there is not a move of yours (`buildSettle`), as with lowering STEP, so it
// still counts as being on your avatar; anywhere else nothing is kept to go
// back to, or ending the deploy would throw the cursor back across the
// magnified view (review of #676).
useCyberspace.subscribe((s, prev) => {
  if (s.scaleExp === prev.scaleExp || s.buildExact || !useBuilder.getState().active) return
  const sh = useShards.getState()
  if (sh.pending === null) return
  const was = buildStepOf({ ...s, scaleExp: prev.scaleExp })
  // Held where the placement stands: for a "corner" shard or look, its block's low corner (lib/space.ts
  // shardDeployPoint), which every finer step keeps, so its ghost does not jump half a block (review of #988).
  const at = s.cursor !== prev.cursor ? { ...s.cursor } : shardDeployPoint(s.cursor, was, sh.deployHeight, pendingCorner(sh))
  const onAvatar = samePosition(placedCursor(s), s.position)
  useCyberspace.setState({ cursor: at, buildExact: true, buildSettle: onAvatar ? { at, from: { ...s.position } } : null })
  // A seed's hide height was measured for the cursor and STEP it was composed
  // at (plant.ts seedDraftHeight). Where that is the very point now held, the
  // measure is kept for it, at the held point and 2^0, so the zoom does not
  // send the seed to SEED_HIDE_MAX. After the hold above, never before it:
  // useShards keeps the deploy only because the fit now matches the held
  // cursor and 2^0 (its `measured`). A copy lined up again stays that copy
  // (`placedLast`), or AGAIN and its same-spot refusal would be lost.
  const p = sh.pending
  const plane = buildPlane(s)
  const fit = p.type === 'seed' ? p.seed.fit : undefined
  if (p.type === 'seed' && fit && fit.step === was && fit.cursor === positionHex(s.cursor, plane) && samePosition(deployPoint(s.cursor, was, fit.height), at)) {
    const next = { ...p, seed: { ...p.seed, fit: { ...fit, cursor: positionHex(at, plane), step: 0 } } }
    const last = sh.placedLast
    useShards.setState({ pending: next, ...(last?.pending === p ? { placedLast: { ...last, pending: next } } : {}) })
  }
})
