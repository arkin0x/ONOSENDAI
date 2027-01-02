/**
 * useWalk.ts: WALK, the pad's third mode (arkinox, 2026-10-13).
 *
 * HOP plans a move and commits it; VIEW looks around without moving; WALK
 * moves on every press. A direction in WALK commits one step of the zoom
 * (2^scaleExp gibsons) that way at once, and the view goes there before the
 * proof does: the cursor, which the camera and your avatar follow in WALK, is
 * set to where the step will land, so the press feels like a step and not
 * like a wait.
 *
 * Presses make one move, not one each (arkinox, 2026-10-13). While you keep
 * walking, each press extends one open segment, a straight hop from where the
 * walk was last published to where you are, and the view goes to its new end
 * at once. MOVEMENT ANCHORING (arkinox, RULED 2026-12-18, D1 and D3; until
 * then a turn closed the segment too, an action every 1.3 to 1.8 s): the
 * segment closes, and is queued to be proved, only
 *
 * | When | Where it closes |
 * |---|---|
 * | you have been still for WALK_SETTLE_MS (a stop) | where you stand |
 * | it has been open ANCHOR_EVERY_MS (10 s) of walking | where you were at the step before |
 * | the straight line from its start to the next step would cross a wall (store/walkWalls.ts sightLine, DECK-0003 §1.12) | at the last point the line still reached clear: the step before |
 * | one more step would make it cost more than about WALK_SEGMENT_BUDGET_MS of this machine's compute (segmentAffordable), or past h12 (withinWalkHop) | the step before |
 *
 * A single step whose own line is not clear (a diagonal past a wall's corner,
 * a stair's riser, off a ledge's edge) is published round the corner, one
 * axis at a time (lib/walkAnchor.ts splitStep). A fall and a ride are
 * published the same way at their end, as few hops as clear lines allow
 * along the way they went (anchorPath). A hop's cost is path-independent
 * (the per-axis LCA of its two ends), so the one straight hop is never dearer
 * than the steps it replaces. Ten seconds of walking are never dropped:
 *
 * | Way out | What the walk owes |
 * |---|---|
 * | a mode switch, the pad's way back, TERRAIN (exit with land) | the switch is made at once, every time (#1202); the open segment closes where you stand and lands behind it (THE DRAIN), kept as THE TAIL until it has; your own screen keeps you where you stood meanwhile (store standing, ownStand), and the landing comes there |
 * | BOARD (flushWalk) | lands first, then the boarding is signed from where you stand; only the BOARD button reads BOARDING meanwhile, as it does while the boarding itself is signed |
 * | LOG OUT, another identity | kept as THE TAIL under the key that walked it, landed by its next WALK; nothing waits |
 * | a VIEW, a spectation, history | kept as THE TAIL, landed by the next WALK from your head |
 * | the page hidden or closed (flushOnHide) | the open segment closes and starts now, and is kept as THE TAIL in case the page goes first |
 * | a portal | as before: it lands first, then the portal hop (store/usePortals.ts) |
 *
 * Closed segments queue. Each is proved from where the one before it will
 * land, naming that one's event as its previous, and they go down the store's
 * lanes (useCyberspace walkLane, 2026-11-18): the next is proved while the
 * ones before it wait on the relays and the signer, several signatures are
 * out at once, and they land on the chain, and go to the relays, strictly in
 * order. Each is checked and signed exactly like a COMMIT. A step that would
 * need a hop above h12 signs a sidestep instead (lib/walkSidestep.ts; arkinox,
 * RULED 2026-12-06), down the lanes when one sidestep is the whole step. One
 * that needs several events, or a first move, waits for the lanes to empty
 * and goes through the store's own commit (walkTo), a route run as one move.
 *
 * The walk stops, all of it, the moment a step does not land: refused,
 * infeasible, a signature declined, a step only HOSAKA could sell (a walk
 * never pays on its own), or STOP. What is queued is dropped and the cursor
 * comes back to where you really stand, so the view eases back with it.
 * Steps already signed stay on the chain: they are real moves.
 *
 * A shard can hold the walk (DECK-0003 §1.12, store/walkWalls.ts): a press
 * whose step would cross a face of a shard set to constrain WALK stops short
 * of the face (one gibson short at a fine zoom, at least the measure's error
 * at a coarse one), or, with no room left, does not step at all. Only a press asks; HOP, VIEW and BUILD never do, and nothing about
 * a move that is proved or signed changes.
 *
 * Under GRAVITY, standing on such a shard, a level press climbs a riser of up to 2
 * gibsons and settles onto a floor up to 2 below (store/walkStep.ts, arkinox
 * 2026-10-23), so a stair is one press per gibson forward. The segment is
 * then one heading that rises and falls, still published as one straight
 * hop: a flight of stairs is one event instead of one per turn, at the same
 * work per axis (spec §4.8). Off a floor, nothing changes. With gravity off
 * you fly and keep your height: no climb and no settle, only the walls
 * (arkinox, 2026-11-28).
 *
 * Forward and backward go the way you face, snapped to 8 directions
 * (arkinox, RULED 2026-11-03; lib/walkSlide.ts, where the whole decision
 * is), and so do the sides, along the facing's right (play test of
 * 2026-11-10: they went along the screen's nearest axis), on the ground and
 * in the air alike: from 22.5 to 67.5 degrees a press is one diagonal step,
 * both axes in one hop, round whichever side of its square is open (refused
 * only by a wall on both sides or in the diagonal cell; under GRAVITY the
 * side cells need no floor, so a diagonal walkway is walked, play test of
 * 2026-11-10; it steps down onto a floor 1 or 2 below, and one that would
 * land with no floor takes a straight step onto a floor instead, if there
 * is one); blocked ahead while angled to a side, it slides one step along
 * the wall to that side, and under GRAVITY only onto a floor. Each piece is a
 * walkStep, so stairs, walls and gravity hold exactly as for a straight step.
 * A diagonal heading is one segment like any other: a run of diagonal steps
 * is one hop, and a run of slides along one wall is one hop.
 *
 * GRAVITY (arkinox, rulings of 2026-10-24; store/walkGravity.ts): off by
 * default and kept on this device, switched by Z, the pad's GRAVITY chip or
 * the View panel. With it on, down is the axis nearest the screen's down
 * (lib/walkDown.ts; arkinox, 2026-11-10: "gravity always needs to be up and
 * down relative to how the user is seeing the world"): cyberspace -Y in the
 * default view and any view turned only left or right, along X or Z once the
 * compass's view controls tip the view. Up, the floor, a jump, a bounce and
 * the corner rule all go by it; a level press is in the plane across it. A
 * turn of the view that changes it holds at once (turnGravity). Under it:
 *
 * | What happens | What the chain gets |
 * |---|---|
 * | a press walks you off a floor (higher than a step-down), or a jump | the open segment closes where you leave the floor, a normal hop, proved now; the fall starts there |
 * | the fall | nothing: an animation on this device at WALK_GRAVITY, with the geometry the walls knew when it began |
 * | (A) it lands on a floor that holds you | as few hops as clear lines allow from where it left off, along the way it went (anchorPath; movement anchoring): one, while the straight line to the landing is clear |
 * | (B) a press moves you in mid-air, the way you face as on the ground (a diagonal included) | nothing of its own: a point the fall went by, a hop's end only where the line past it is not clear |
 * | (C) it reaches the last gibson a hop can afford | one hop there, and you hover (Hard Mode Gravity only: see below) |
 * | (D) gravity goes off mid-fall | one hop to where you are, and you float |
 * | Up (Space, R, the pad's JUMP) standing | a jump of 5 (JUMP_HEIGHT): back where it left, nothing; anywhere else, as a fall |
 * | (F) a fresh JUMP press in the air: falling, after a jump, or in a bounce's arc | a double jump of 3 (DOUBLE_JUMP_HEIGHT) from where you are, never lowering the arc, once until the next landing (a bounce's included): nothing of its own, the arc just goes on; where it comes down is published as any fall's landing |
 * | Down, or a held Up off a floor | nothing: no flying |
 * | (E) a landing on a face with `bounce` (EXPERIMENTAL, lib/walkBounce.ts) | the landing's hop, only when it is somewhere new: one hop straight from the landing before it, however you steered in the air, while that hop is affordable (else the steer points, as (B)); the launch is the next arc of the same fall, so bouncing in place makes nothing. Down just before the landing absorbs it: it lands as (A) |
 * | riding a moving object (an `anim` that moves without turning: the ride, below) | nothing while in contact; from the boarding spot when contact ends, as few hops as clear lines allow along the way it carried you (one, unless the straight line crosses a still wall); nothing at all when STOP or a switch out of WALK cancels it (back on the boarding spot) |
 * | (E) a step up onto a fixed-height bounce pad, or any arrival onto a springboard (a level walk onto a flush pad included) | the walk segment closes there, a normal hop, and the launch is a jump from it: bouncing back onto the pad makes nothing more. A "reflect" pad does nothing on arrival, springboard or not: it fell from nowhere. Down just before absorbs it |
 *
 * NOTHING TO CATCH YOU (arkinox, 2026-11-22: "when you have gravity on, and
 * you make a move where you would fall until you reached an LCA you couldn't
 * cross, let's automatically turn gravity off so you don't fall forever";
 * and "you should be able to jump across a gap without gravity turning off.
 * it should only turn off when you're definitely about to fall forever"). A
 * fall that would never land, (C) with nothing straight below it before a
 * grid boundary no hop from here can afford, turns gravity off, but only at
 * the first moment no input left could save you ("we don't want to turn off
 * gravity if the user jumping or double jumping would save them"): the
 * double jump if it is not spent, and steering in the air, best case
 * (walkGravity canStillLand), can no longer bring you over any wall's box
 * while you are still above it. So a jump across a gap, or a fall past a
 * ledge a double jump can still reach, keeps gravity; a step off into the
 * void with nothing in reach turns it off at once, and the step stays where
 * it put you. It is asked as the fall goes (tickFall, every RESCUE_MS, and
 * again after every move in the air), and a fall it gives up on ends where it
 * is, as (D), with the GRAVITY OFF chip to say why. Gravity stays off until
 * you switch it on. Hard Mode Gravity (a Settings switch, off
 * by default, kept on this device) keeps today's fall to the invisible floor.
 * The search for that floor (walkGravity fallReach, 85 asks of the budget) is
 * kept per height and region (fallReachAt), so a walk along it asks once.
 *
 * The hops a fall makes are queued only when it resolves (A, C or D) or
 * bounces somewhere new (E), so none is proved or published while you are
 * still falling, and a reload or a STOP mid-fall leaves you where the chain
 * is, the step-off point once its hop has landed. Gravity off, a press is exactly what it was.
 *
 * Under gravity a floor in your own plane holds you: a HOP, a VIEW, a BUILD
 * or a floor deployed at your height can leave you exactly on one, and a fall
 * can come to rest on one at the height it is passing (a WALK stop never
 * ends there). You stand on it instead of falling through it when the space
 * just above you is open: a single-plane floor or the top of a solid, never
 * the underside of a solid, from under which you fall away (arkinox,
 * 2026-10-25: floors only). It is how the walls are asked (store/walkWalls.ts
 * stepLimit, `stand`): nothing moves and nothing is published for it.
 *
 * `behind` is the walk's lag: the closed segments not yet proven, the one
 * computing included, and never the open one, which is still being walked.
 * With the open segment and a fall's hops it makes the events ahead
 * (store/walkAhead.ts), which the LOSING SYNC warning and fluid WALK's
 * slowdown count, so they come up only for turns made faster than they can
 * be proved. Leaving WALK or STOP drops the
 * open segment with the queue.
 */

import { askJump } from '../lib/ships/ground/jumpAsk'
import { rideUnderWay } from './rideRun'
import { create } from 'zustand'
import { estimateHopCost } from 'cyberspace-core'
import { HOP_AXIS_BUDGET_MS, projectCantorMs, recommendedHopHeight, useCalibration } from '../lib/calibration'
import { withinWalkHop } from '../lib/walkSidestep'
import { moveDirection, type MoveName } from '../lib/moves'
import { verticalAlong } from '../lib/walkKeys'
import { clampAxis, stepFor, type AxisDirection, type AxisName, type Position } from '../lib/space'
import { WORLD_DOWN, atHeight, heightOf, raised, sameDir, upOf, viewDown } from '../lib/walkDown'
import { cloudBusy, mayLeaveRide, paidMoveBusy, paidWaits, SIGNER_ASKS_SPENT_MESSAGE, abortQuietStep, cancelWaitingMoves, capSignerAsks, drainShouldYield, drainSignerAsks, drainYieldOver, lastSigningFailure, quietStepAborts, type MovePlan } from './useCyberspace'
import { AIM_CHANGED_MESSAGE, CATCHING_UP_MESSAGE, CATCH_UP_STUCK_MESSAGE, CHAIN_SYNC_MESSAGE, CHECKING_RELAYS_MESSAGE, HEAD_RETRYING_MESSAGE, HEAD_UNCONFIRMED_MESSAGE, HEAD_UNCONFIRMED_SIGNER_MESSAGE, MAX_COMPUTE_HEIGHT, OTHER_TAB_SAVING_MESSAGE, PLANE_WAITS_FALL, PLANE_WAITS_STEP, ROWS_DOWN_MESSAGE, ROWS_WIPED_MESSAGE, WAITING_SIGNER_MESSAGE, checkWalkLanes, dropWalkLanes, samePosition, setPlaneGuard, setWalkLaneHooks, useCyberspace, type ProofState } from './useCyberspace'
import { SIGNER_GONE_MESSAGE, SIGNER_STUCK_MESSAGE, SIGNING_FAILED_PREFIX, bigSilenceWords, signerOtherAccount, signerRefused } from '../lib/signWithin'
import { BRIEF_TOAST_MS, useToast } from './useToast'
import { STEP_DOWN_MAX, bodyRise, standing, stepUpMax, walkStep, type WalkStep } from './walkStep'
import { walkerBody } from './walkBody'
import { planWalkMove, walkHeading, type Stepper, type WalkHeading } from '../lib/walkSlide'
import { WALKER_HALF_WIDTH, anyBounce, bodyItems, bodySweep, sightLine, carEncloses, carMatrix, carMatrixAt, carMotion, carMove, carNear, carOf, carPrevMatrix, floorPad, movesWalkers, movingEncloses, movingNear, onExtraWallsChanged, pushesAt, setWallTime, stepLimit, takeWallWait, wallBoxes, wallItemsAt, wallMotionGen, wallsBuilt, wallsMove, warmWalls, type Push, type WallItem, type WallSkip } from './walkWalls'
import { worldNow } from '../lib/worldClock'
import { longestCycle, wallClock } from '../lib/walkMotion'
import { DOUBLE_JUMP_SPEED, JUMP_HEIGHT, JUMP_SPEED, WALK_GRAVITY, arcApex, arcHeight, arcPeak, arcSpeed, fallLimit, fallReach, jumpRise, launchSpeed, loadGravity, loadHardGravity, nothingCatches, canStillLand, reachedHeight, saveGravity, saveHardGravity, type FallLimit, type RescueBox } from './walkGravity'
import { bounceStrength, launchHeight } from '../lib/walkBounce'
import { sfx } from '../lib/sfx'
import { walkFacing, walkFall, walkFallUp, walkFrac, walkGlide, walkRide } from '../lib/walkEye'
import { walkTurnBy } from '../lib/walkLook'
import { heldLevel, heldNow, holdReleaseAll, runHeld } from './walkHold'
import { noteWallContact } from './wallHint'
import { noteHeldAtEdge } from '../terrain/stayLock'
import { FLUID_EASE_FROM, FLUID_LINE_SLACK, FLUID_RUN_SPEED, FLUID_WALK_SPEED, onLine } from '../lib/fluidWalk'
import { countingLanes, laneRecord } from '../lib/walkLaneStats'
import { walkNow } from '../lib/stallDt'
import { RAMP_MS } from '../lib/gravityWell/wellField'
import { wellHold } from './wellHold'
import { trackHold } from '../lib/track/hold'
import { ANCHOR_EVERY_MS, anchorPath, noteAnchorMiss, splitStep, type Clear } from '../lib/walkAnchor'
import { shipDrive } from '../lib/ships/drive'

/**
 * The first count of events ahead (store/walkAhead.ts) at which the LOSING
 * SYNC warning shows at all: one past FLUID_EASE_FROM, where fluid WALK
 * starts to slow, and it fades in with the slowdown to fully shown at
 * FLUID_HOLD_AT (lib/fluidWalk.ts syncWarnOpacity; arkinox, 2026-11-17). It
 * was 10 closed segments (2026-11-14), and 3 before that.
 */
export const SYNC_WARN_AT = FLUID_EASE_FROM + 1

/** Still this long, in ms, and the open segment closes and goes to be proved (armSettle: a fluid walker still moving is not still). */
export const WALK_SETTLE_MS = 600

/**
 * The most one segment may cost to prove, in ms of this machine's compute: a
 * fifth of the budget the hop ceiling is measured against (lib/calibration.ts
 * HOP_AXIS_BUDGET_MS), about a second. Past it the segment closes and the
 * next press starts another, so a long straight walk at a large scale never
 * waits on one huge proof.
 */
export const WALK_SEGMENT_BUDGET_MS = HOP_AXIS_BUDGET_MS / 5

/** The open segment: still being walked, not yet queued. */
export interface WalkSegment {
  /** Its heading. A level heading may rise and fall as it climbs or settles (store/walkStep.ts). */
  axis: AxisName
  dir: 1 | -1
  /** A diagonal heading's second axis (lib/walkSlide.ts): each step changes both, and the segment is still one hop. */
  side?: AxisDirection
  /** Where it starts: the end of the move before it, or your head. */
  from: Position
  /** Where it ends now: the view is here. */
  end: Position
  /**
   * When it began, ms of the walk's own clock (lib/stallDt walkNow): it
   * closes once it is ANCHOR_EVERY_MS old (lib/walkAnchor.ts, movement
   * anchoring).
   */
  since: number
}

/**
 * Whether a straight hop from `from` to `to` costs no more than
 * WALK_SEGMENT_BUDGET_MS here. A proof computes a Cantor tree for every axis
 * the hop changes, at that axis's LCA of the two ends, so the cost is their
 * sum: one tree for a level step, two for a diagonal (review of #594), and
 * the rise's too on a stair. Measured times project each tree when
 * calibration has run, and before that each height is taken to double the
 * time of the one under it from the conservative hop ceiling.
 */
export function segmentAffordable(from: Position, to: Position, plane: number): boolean {
  const est = estimateHopCost(from.x, from.y, from.z, to.x, to.y, to.z, plane as 0 | 1, MAX_COMPUTE_HEIGHT)
  const lca: Record<AxisName, number> = { x: est.lcaX, y: est.lcaY, z: est.lcaZ }
  const heights = (['x', 'y', 'z'] as const).filter((a) => from[a] !== to[a]).map((a) => lca[a])
  if (heights.length === 0) return true
  const measured = useCalibration.getState().cantorMsByHeight
  if (measured && Object.keys(measured).length > 0) {
    const ms = heights.reduce((sum, h) => sum + projectCantorMs(measured, h), 0)
    if (Number.isFinite(ms)) return ms <= WALK_SEGMENT_BUDGET_MS
  }
  return Math.log2(heights.reduce((sum, h) => sum + 2 ** h, 0)) <= recommendedHopHeight() - Math.log2(HOP_AXIS_BUDGET_MS / WALK_SEGMENT_BUDGET_MS)
}

/**
 * MOVEMENT ANCHORING (arkinox, RULED 2026-12-18; lib/walkAnchor.ts). The open
 * segment is one hop from where the walk last published to where you are,
 * and it grows with every step, whatever way you turn, while that one
 * straight hop is still:
 *
 * | Still true | Else |
 * |---|---|
 * | younger than ANCHOR_EVERY_MS (10 s) of walking | it closes where you are: a movement action every 10 s while you keep moving |
 * | clear of every wall that holds a walker (walkWalls sightLine; DECK-0003 §1.12, D3 line-of-sight anchors only) | it closes at the step before, the last place the straight line still reached clear: an early anchor before the line would cross a wall |
 * | within the segment budget and under h12 (segmentAffordable, withinWalkHop) | it closes at the step before, as it always did |
 *
 * and it closes when you stop (WALK_SETTLE_MS still). Until 2026-12-18 a turn
 * closed it too (the step WALK's heading, fluid WALK's FLUID_LINE_SLACK), and
 * a walk published every 1.3 to 1.8 s. Nothing about how you walk changed:
 * every step is still taken at once, through the walls, here; only how often
 * a hop is published did.
 */
function segmentGrows(open: WalkSegment, next: Position, plane: number, items: readonly WallItem[]): boolean {
  if (nowMs() - open.since >= ANCHOR_EVERY_MS) return false
  if (!segmentAffordable(open.from, next, plane) || !withinWalkHop(open.from, next)) return false
  return sightLine(open.from, next, items) === null
}

/**
 * A new open segment for the step from `from` to `next`, the open one (if
 * any) already closed. When the straight step is not clear itself (a
 * diagonal past a wall's corner, a stair's riser climbed), it is published
 * round the corner (lib/walkAnchor.ts splitStep): the corners are queued, and
 * the segment opens at the last of them. `up` is the axis a way round climbs
 * or drops along first (gravity's), so a stair is climbed and then stepped
 * onto.
 */
function openSegment(from: Position, next: Position, along: AxisDirection, side: AxisDirection | null | undefined, items: readonly WallItem[], up: AxisName | null): void {
  let start = from
  if (sightLine(from, next, items) !== null) {
    const legs = splitStep(from, next, (a, b) => sightLine(a, b, items) === null, up ?? 'y')
    if (legs && legs.length > 1) {
      const corners = legs.slice(0, -1)
      const queue = [...useWalk.getState().queue, ...corners]
      useWalk.setState({ queue, behind: queue.length })
      start = corners[corners.length - 1]
    } else if (!legs) noteAnchorMiss()
  }
  useWalk.setState({ open: { axis: along.axis, dir: along.dir, ...(side ? { side } : {}), from: { ...start }, end: { ...next }, since: nowMs() } })
}

/**
 * Whether a step keeps to the open segment's heading: the same axis the same
 * way, and for a diagonal the same two axes, in either order (review of
 * #594: facing 50 and then 40 is one diagonal, and one hop).
 */
function sameHeading(open: Pick<WalkSegment, 'axis' | 'dir' | 'side'>, along: AxisDirection, side: AxisDirection | null): boolean {
  const same = (a: AxisDirection, b: AxisDirection): boolean => a.axis === b.axis && a.dir === b.dir
  const was = { axis: open.axis, dir: open.dir }
  if (!open.side || !side) return !open.side && !side && same(was, along)
  return (same(was, along) && same(open.side, side)) || (same(was, side) && same(open.side, along))
}

/** The stillness timer that closes the open segment. */
let settleTimer: ReturnType<typeof setTimeout> | null = null
function clearSettle(): void {
  if (settleTimer !== null) clearTimeout(settleTimer)
  settleTimer = null
}

/**
 * Whether fluid WALK's walker is still moving (store/walkFluid.ts sets it;
 * nothing moves without it, as in the step WALK).
 */
let walkerMoving: () => boolean = () => false
export function setWalkerMoving(moving: () => boolean): void {
  walkerMoving = moving
}

/**
 * The open segment closes after WALK_SETTLE_MS of stillness. A step arms the
 * timer; when it runs out while fluid WALK's walker is still moving, it is
 * armed again instead (walk-snapback investigation, 2026-11-17): on a device
 * whose frames come further apart than WALK_SETTLE_MS (a loaded machine, a
 * slow phone) it ran out between every two frames of a held walk, so a long
 * straight walk was a hop a frame instead of one, and with slow proofs those
 * piled up toward the LOSING SYNC warning and the stop at FLUID_HOLD_AT.
 */
function armSettle(): void {
  clearSettle()
  settleTimer = setTimeout(() => {
    settleTimer = null
    if (walkerMoving()) armSettle()
    else useWalk.getState().settle()
  }, WALK_SETTLE_MS)
}

/** The pad modes WALK can be entered from and goes back to (store/padMode.ts). */
export type WalkFrom = 'hop' | 'view' | 'build' | 'scan' | 'terrain'

export interface WalkState {
  /** Closed segments not yet landed, by their ends, oldest first. The first is the one in flight. */
  queue: Position[]
  /** The segment still being walked, or null. */
  open: WalkSegment | null
  /** The step handed to the store the old way (walkTo), until it lands or the walk stops. */
  running: Position | null
  /** How many of the queue, from the front, are down the store's lanes (useCyberspace walkLane): proved, signed and landed in order. */
  handed: number
  /** Closed segments not yet proven, the one in flight included. */
  behind: number
  /** GRAVITY in WALK, kept on this device (store/walkGravity.ts). Off by default. */
  gravity: boolean
  /** A fall or a jump is in the air: its hops are made when it resolves. */
  falling: boolean
  /** Riding a moving object (the ride, below): nothing is published until contact ends. */
  riding: boolean
  /** A long ride's waypoints held until contact ends (the ride, below): events ahead (store/walkAhead.ts). */
  rideHops: number
  /**
   * The pad mode WALK was entered from, and goes back to when it is left
   * (store/padMode.ts enterWalk and leaveWalk; arkinox, 2026-11-12). HOP
   * unless the pad's WALK button said otherwise.
   */
  from: WalkFrom
  /** GRAVITY on or off. Off mid-fall ends the fall where it is (one hop there). */
  setGravity: (on: boolean) => void
  /**
   * Hard Mode Gravity, kept on this device, off by default (arkinox,
   * 2026-11-22): on, gravity never turns itself off over nothing (gravityOffOverVoid).
   */
  hardGravity: boolean
  setHardGravity: (on: boolean) => void
  /**
   * Turn WALK on. Only at your own head; a VIEW in progress ends first.
   * `noFall`: GRAVITY waits for the first press before it asks for a floor,
   * so WALK started by the app itself (MODES' default mode at load,
   * store/startMode.ts; MAIN on a page load, or put back into it,
   * store/mainOrView.ts) never falls, makes a hop or turns gravity off
   * before the player does anything (Opening).
   */
  enter: (opts?: { noFall?: boolean }) => void
  /**
   * Stop the walk and go back to HOP. The pad's way out, back to the mode WALK came from, is padMode `leaveWalk`.
   * `land`: a mode switch (padMode, TERRAIN): what the walk owes lands behind it (THE DRAIN). Without it, what has not
   * landed is dropped, as leaving WALK always did: a portal, a goal or the demo moves the chain on at once itself.
   */
  exit: (opts?: { land?: boolean }) => void
  /** Stop the walk where the chain is now, and stay in WALK. */
  stop: (message?: string | null) => void
  /**
   * STOP pressed (X, the pad's STOP): mid-ride, the ride is cancelled and
   * you are back on the boarding spot, nothing of it published, while the
   * steps that brought you there go on (arkinox, 2026-12-02). Otherwise `stop`.
   */
  stopPressed: () => void
  /**
   * A direction press: one step that way, shown at once, added to the open
   * segment or starting one. Forward and backward go the way you face,
   * diagonally or sliding along a wall (lib/walkSlide.ts); `strafe` is a
   * side key held with them (+1 right, -1 left). Up and down with gravity
   * off go along the view's up when `view` (Space, C, R, F, the pad's JUMP
   * and DOWN), else the camera's own: lib/walkKeys.ts verticalAlong.
   */
  press: (name: MoveName, strafe?: -1 | 0 | 1, view?: boolean) => void
  /**
   * (F) JUMP freshly pressed (store/walkHold.ts holdStart, the keyboard's or
   * the pad's): in the air, the double jump, once per time in the air. A held
   * JUMP's beats press `up` and never come here. True when it jumped.
   */
  doubleJump: () => boolean
  /** Close the open segment and queue it to be proved (stillness, a turn, the cost cap). */
  settle: () => void
}

/**
 * GRAVITY held off while you sit in a ship (store/useShip.ts), and given back when you get out, without changing what
 * this device saved (as the tutorial's blocks cards hold it: tutorial/terrainRoute.ts). A ship flies as WALK does
 * with gravity off: the way you look, held by walls alone. `hold`: off now, a fall or a ride ended where it is, as
 * the switch ends them. Not `hold`, with `back` true: on again, and a walker in the air falls, as the switch does.
 */
export function shipGravityHold(hold: boolean, back = false): void {
  if (hold) {
    // Sitting down is a press: the wait before a first press (walkPressed) is over, or getting out in the air would hang there.
    walkPressed()
    if (!useWalk.getState().gravity) return
    useWalk.setState({ gravity: false })
    if (!useCyberspace.getState().walking) return
    if (fall) endFall(reachedPoint(fall, nowMs())); else if (ride) endRide(bodyCell(ride))
    return
  }
  if (!back || useWalk.getState().gravity) return
  useWalk.setState({ gravity: true })
  if (!useCyberspace.getState().walking) return
  refreshDown()
  fallIfAirborne()
}

/** Why WALK stopped when the plane on screen changed before a step was signed: nothing was sent. */
export const WALK_AIM_CHANGED_MESSAGE = 'WALK stopped: the plane on screen changed before that step was signed, so it was not sent. Step again to walk on from here.'

/** Something of the store's is still working on a move: a proof, a route, a cloud job. */
function moveBusy(): boolean {
  const s = useCyberspace.getState()
  return s.proof.status === 'computing' || s.plan?.status === 'running' || s.cloud.status !== 'idle'
}

/**
 * The walk is over: what is under way ends with it, but never a ride's work. GO ends as a ride chained from a stop begins
 * or a kept one goes on (store/mainOrView.ts), and that ride is HOSAKA's by then, or still being planned. A proof or a
 * route with no HOSAKA flow behind it is the walk's own step: it ends too, or nobody would be left to answer it.
 */
function endWalkMove(how: 'cancel' | 'cancelPlan'): void {
  const cs = useCyberspace.getState()
  if (!rideUnderWay(cs)) cs[how]()
  else if (!cloudBusy(cs) && cs.quietProof === null && (cs.plan || cs.proof.status === 'computing')) cs.cancelPlan()
}

/**
 * moveBusy for a step that waits its turn. A HOSAKA job that failed is over (its words stay in the panel): counted as
 * busy, a walk after it queued steps that never went, with nothing said. One kept for where you stand is asked about
 * by the step's own commit (mayLeaveRide).
 */
function stepWaits(): boolean {
  const s = useCyberspace.getState()
  return s.proof.status === 'computing' || s.plan?.status === 'running' || cloudBusy(s)
}

export const useWalk = create<WalkState>((set, get) => ({
  queue: [],
  open: null,
  running: null,
  handed: 0,
  behind: 0,
  gravity: loadGravity(),
  hardGravity: loadHardGravity(),
  falling: false,
  riding: false,
  rideHops: 0,
  from: 'hop',

  setGravity: (on) => {
    walkPressed()
    // In a ship gravity is held off (shipGravityHold): the switch is kept for when you get out, and nothing falls now.
    if (shipDrive.seated && shipDrive.onGravity) { saveGravity(on); shipDrive.onGravity(on); return }
    if (get().gravity === on) return
    saveGravity(on)
    set({ gravity: on })
    if (!useCyberspace.getState().walking) return
    useToast.getState().show({ label: 'GRAVITY', meta: on ? 'ON' : 'OFF', mark: 'walk', ms: BRIEF_TOAST_MS })
    // (D): the fall ends where it is, one hop there.
    // Gravity off while riding: contact ends, one hop to where you are (the ride, below).
    if (!on) { if (fall) endFall(reachedPoint(fall, nowMs())); else if (ride) endRide(bodyCell(ride)); return }
    refreshDown()
    fallIfAirborne()
  },

  setHardGravity: (on) => {
    if (get().hardGravity === on) return
    saveHardGravity(on)
    set({ hardGravity: on })
  },

  enter: (opts) => {
    const cs = useCyberspace.getState()
    if (cs.walking) return
    forgetWaitingMove()
    // A drain still landing what the last walk owed stops here; the tail it keeps is landed by this walk (resumeTail, below).
    if (abortDrain() && moveBusy()) cs.cancel()
    // VIEW is a focus, and WALK is taken from your head: the view ends first,
    // which brings the cursor home. The zoom stays as it is (arkinox,
    // 2026-11-02: entering WALK must not reset the zoom to 2^0); without
    // keepScale it went back to the one VIEW began at.
    if (cs.viewing()) cs.clearFocus(true)
    if (!useCyberspace.getState().atHead()) return
    const { position } = useCyberspace.getState()
    useCyberspace.setState({ walking: true, cursor: { ...position } })
    // Moving walls where they are drawn now, before anything asks for a floor:
    // outside WALK they stood still (tickRide), so a car that went away while
    // you were out lets you fall instead of holding you where it was.
    setWallTime(rideClock.now())
    // The shards' walls, and the objects they place, ready before the first step.
    warmWalls(useCyberspace.getState().plane, useCyberspace.getState().position)
    clearSettle()
    dropFall()
    dropRide()
    dropWalkLanes()
    // What a page closed mid-walk, or a drain cut short, still owed this chain lands now (THE TAIL), so the reset
    // below does not let it go first.
    tailHeld = true
    try {
      set({ queue: [], open: null, running: null, handed: 0, behind: 0, from: 'hop' })
      resumeTail()
    } finally { tailHeld = false }
    refreshDown()
    wellHold.opening = get().gravity && opts?.noFall === true ? 'still' : null
    opening = wellHold.opening ? { waited: 0, last: null, looked: 0, pressed: null } : null
    if (get().gravity) fallIfAirborne()
  },

  exit: (opts) => {
    if (!useCyberspace.getState().walking) return
    opening = null
    wellHold.opening = null
    forgetWaitingMove()
    // A mode switch, at once, every time (#1202): what the walk owes, closed
    // where you stand, lands behind the switch (THE DRAIN), never before it.
    const owed = opts?.land ? owedNow() : null
    get().stop()
    // You stay where you stood on your own screen (store standing): the avatar, the scene's anchor and the cursor
    // there, as the walk drew you, until the drain lands there too. Others see your published head meanwhile.
    const stood = owed ? { ...owed.targets[owed.targets.length - 1] } : null
    useCyberspace.setState({ walking: false, ...(stood ? { standing: stood, anchor: { ...stood }, cursor: { ...stood } } : {}) })
    if (owed) drainOwed(owed)
  },

  stop: (message = null) => {
    const cs = useCyberspace.getState()
    // A press waiting for walls on their way (waitedForWalls) is never made after a STOP.
    forgetWaitingMove()
    clearSettle()
    // Whatever is held stops walking too (review of #651): a STOP, or a step
    // that did not land, is never walked on by a held key or pad key.
    holdReleaseAll()
    // Nor flown on by a ship's throttle (lib/ships/drive.ts): it goes to zero.
    shipDrive.onStop?.()
    // A fall not yet resolved has made nothing: it goes with the queue. So
    // does a ride: you are back where the chain has you, the boarding spot.
    dropFall()
    dropRide()
    set({ queue: [], open: null, running: null, handed: 0, behind: 0 })
    // Whatever is in flight goes too: the lanes, a proof is killed, a route
    // abandoned, a cloud flow ended the way X ends it (cancel). What was
    // signed and landed stays.
    dropWalkLanes()
    if (moveBusy() || cs.plan) endWalkMove('cancel')
    const now = useCyberspace.getState()
    useCyberspace.setState({
      cursor: { ...now.position },
      pendingTarget: null,
      ...(message ? { proof: { ...now.proof, status: 'infeasible' as const, message } } : {}),
    })
    // The reason on screen, not only in the menu's proof panel: on a phone
    // that panel is behind the menu, and a walk that stops for no visible
    // reason reads as the pad breaking. A STOP of your own has no message
    // and needs no word.
    if (message) useToast.getState().show({ label: 'WALK STOPPED', meta: message, mark: 'walk', ms: BRIEF_TOAST_MS * 2 })
  },

  stopPressed: () => {
    if (!cancelRide()) get().stop()
  },

  press: (name, strafe = 0, view = false) => {
    const cs = useCyberspace.getState()
    if (!cs.walking || !cs.atHead()) return
    walkPressed()
    // JUMP, heard by a ground vehicle's ride before anything here can refuse it (lib/ships/ground/jumpAsk.ts): the bike
    // leaps for the press even while the walker is still in the air or waits for walls.
    if (name === 'up' && get().gravity) askJump()
    // A press waiting for walls on their way (waitedForWalls) goes first; a
    // held key's repeats meanwhile are not stacked behind it.
    if (againWhenBuilt) return
    // Held by gravity wells (store/wellHold.ts): Up is their jump, Down nothing, and the level walk is fluid WALK's. On a
    // course, Up is the course's jump (lib/track/hold.ts jump), the wells' pull acting on as ever.
    if (wellHold.active && get().gravity) { if (name === 'up') { if (trackHold.on) trackHold.jump = true; else wellHold.jump?.() } return }
    const axes = cs.screenAxes ?? cs.axes()
    // Space and C, R and F go along the view's up (lib/walkKeys.ts).
    const dir = name === 'up' || name === 'down' ? verticalAlong(name, view, axes, down) : moveDirection(axes, name)
    const gravity = get().gravity
    // Under gravity, down is the axis nearest the screen's down (lib/walkDown.ts).
    const g = gravity ? down : WORLD_DOWN
    // Under gravity Up and Down are JUMP and DOWN, whatever axis gravity is
    // on; off, they are a step along the screen's up, as always.
    const vertical = gravity ? name === 'up' || name === 'down' : dir.axis === 'y'
    const rising = gravity ? name === 'up' : dir.dir > 0
    // A level press goes the way you face, snapped to 8 directions: a
    // diagonal, or a slide along a wall you are angled into (lib/walkSlide.ts).
    // With no facing to go by, the screen's axis, as always. Under gravity
    // it is in the plane across gravity.
    const heading = facingHeading(name, gravity ? g.axis : axes.up.axis, strafe)
    // A level press with no facing that the screen's axes put along gravity: no flying.
    if (gravity && !vertical && !heading && dir.axis === g.axis) return
    // In the air: a level press is a move in mid-air (B), the same heading;
    // up and down do nothing, except just before landing on a bounce (E):
    // Up adds a jump, Down absorbs it.
    if (fall) {
      if (!vertical) airPress(fall, heading ?? { main: dir, side: null, lean: null })
      else if (rising) upInAirAt = nowMs()
      else downInAirAt = nowMs()
      return
    }
    const { open } = get()
    const from = walkFrom()
    // Under gravity Up is a jump, and Down does nothing: no flying (it only
    // keeps a springboard from launching you as you walk on, (E)).
    if (gravity && vertical) { if (rising) jump(from); else downInAirAt = nowMs(); return }
    const length = stepFor(cs.scaleExp)
    const items = wallItemsAt(cs.plane, from)
    // A shard that constrains WALK (DECK-0003 §1.12, store/walkWalls.ts):
    // the step stops short of its face (a gibson short at a fine zoom), or does not go.
    // Under gravity, standing on such a shard, a level step also climbs what is in its way
    // (2 gibsons at most) and settles onto a floor up to 2 below (store/walkStep.ts).
    const stepAlong = stepperFor(items, gravity, g)
    takeWallWait()
    // Under gravity a diagonal ends where it walks off a floor, and a slide is taken only onto one (lib/walkSlide.ts).
    const stands = gravity ? (at: Position): boolean => standing(at, items, true, g) : undefined
    const move = planWalkMove(from, heading ?? { main: dir, side: null, lean: null }, length, stepAlong, { stands, down: g })
    if (waitedForWalls(() => get().press(name, strafe, view))) return
    if (move.by) wallChip(move.by)
    if (!move.along || samePosition(move.to, from)) return
    const next: Position = { ...move.to }
    const sign = move.along.dir
    const side = move.side
    // Riding: a step on the moving object is no move of the chain's; a step off it ends the ride (rideStep).
    if (ride) {
      rideStep(next, items)
      // Still in contact, the body stands on the object (rideStep): only a step off it can fall.
      if (gravity && !ride) fallIfAirborne()
      if (gravity && !fall && !ride) padLaunch(next, heightOf(next, g) > heightOf(from, g), items)
      return
    }
    // A segment is one heading: a step up or down a stair keeps it open, so
    // a flight is one hop (the same work per axis as its steps, in fewer
    // events). A diagonal heading is two axes, still one hop; a slide along a
    // wall is a heading of its own, so a long slide is one hop too.
    // A segment never grows across a line above h12: the press that crosses it is a step of its own, which a
    // 1-gibson step signs as one sidestep down the lanes (lib/walkSidestep.ts; arkinox, RULED 2026-12-06).
    // Movement anchoring (segmentGrows): any way you turn, while one straight hop from where it began is young, clear and affordable.
    if (open && segmentGrows(open, next, cs.plane, items)) {
      set({ open: { ...open, end: next } })
    } else {
      // Ten seconds of walking, a wall the straight line would cross, or one
      // step more than a segment may cost: the open one goes to be proved and
      // this step starts the next.
      if (open) closeOpen()
      openSegment(from, next, { axis: move.along.axis, dir: sign }, side, items, gravity ? g.axis : null)
      pump()
    }
    // The view and the avatar go now; the proof catches up.
    useCyberspace.setState({ cursor: { ...next } })
    armSettle()
    // Off a floor under gravity: this segment ends here, and the fall begins.
    if (gravity) fallIfAirborne()
    // Onto a bounce pad: a step up onto a fixed height, or any arrival onto a springboard, launches (E).
    if (gravity && !fall) padLaunch(next, heightOf(next, g) > heightOf(from, g), items)
  },

  settle: () => {
    clearSettle()
    if (!get().open) return
    closeOpen()
    pump()
  },

  doubleJump: () => {
    const cs = useCyberspace.getState()
    // As a press is (press above): only walking at your own head, and not
    // while a move waits for walls on their way.
    if (!fall || !cs.walking || !cs.atHead() || againWhenBuilt || !get().gravity) return false
    return airJump(fall, nowMs())
  },
}))

/** A hop WALK itself would make from `a` to `b`: within h12, within this machine's segment budget, and one the commit's planner crosses (no cloud, nothing infeasible). */
function walkHopOk(a: Position, b: Position, plane: number): boolean {
  return withinWalkHop(a, b) && segmentAffordable(a, b, plane) && useCyberspace.getState().walkCrosses(a, b)
}

/**
 * How placeWalker would set the walker down at `to`: 'back' to where the open segment began (nothing owed), 'grow' the
 * open segment to it, 'open' a new segment from where the walk is, or 'no': the hop it would publish is one a WALK step
 * would not make (walkHopOk: past h12, past this machine's budget, or across a line the planner refuses), so nothing
 * moves. Asked before a WORK PAD moves you (store/workPadStore.ts), which refuses with its own line.
 */
function walkerPlace(to: Position): 'back' | 'grow' | 'open' | 'no' {
  const cs = useCyberspace.getState()
  const from = walkFrom()
  const { open } = useWalk.getState()
  if (open && samePosition(open.from, to)) return 'back'
  if (open && segmentGrows(open, to, cs.plane, wallItemsAt(cs.plane, to)) && cs.walkCrosses(open.from, to)) return 'grow'
  return walkHopOk(from, to, cs.plane) ? 'open' : 'no'
}

/** Whether placeWalker can set the walker down at `to` now (walking at your own head, and a hop WALK would make). */
export function walkerPlaceable(to: Position): boolean {
  const cs = useCyberspace.getState()
  if (!cs.walking || !cs.atHead()) return false
  return samePosition(walkFrom(), to) || walkerPlace(to) !== 'no'
}

/**
 * The walker set down at `to` at once, on this screen (a ship's WORK PAD: store/workPadStore.ts; owner, 2026-12-29:
 * "deploying the workpad ... puts your avatar on the workpad"): the view glides there as onto any new anchor
 * (store/walkFluid.ts glideOnto), and the chain catches up through the walk's own open segment, as any step does
 * (movement anchoring). The segment is not closed for stillness: it goes out with the next step you take (the owner,
 * 2026-12-29: "publish that hop once the avatar starts moving"), or the next closing of the walk's (a switch out of
 * WALK, the page hidden). Set down where the open segment began, nothing is owed: it goes. No new kind of event: a
 * hop like any walk's. False when not walking at your own head, or when that hop is one a WALK step would not make
 * (walkerPlace): then the walker stays where it is.
 */
export function placeWalker(to: Position): boolean {
  const cs = useCyberspace.getState()
  if (!cs.walking || !cs.atHead()) return false
  const from = walkFrom()
  if (samePosition(from, to)) return true
  const fit = walkerPlace(to)
  if (fit === 'no') return false
  forgetWaitingMove()
  clearSettle()
  dropFall()
  dropRide()
  const items = wallItemsAt(cs.plane, to)
  const { open } = useWalk.getState()
  if (fit === 'back') useWalk.setState({ open: null })
  else if (fit === 'grow') useWalk.setState({ open: { ...open!, end: { ...to } } })
  else {
    if (open) closeOpen()
    const d = { x: to.x - from.x, y: to.y - from.y, z: to.z - from.z }
    const abs = (v: bigint): bigint => (v < 0n ? -v : v)
    const axis: AxisName = abs(d.x) >= abs(d.y) && abs(d.x) >= abs(d.z) ? 'x' : abs(d.y) >= abs(d.z) ? 'y' : 'z'
    openSegment(from, to, { axis, dir: d[axis] < 0n ? -1 : 1 }, null, items, null)
    pump()
  }
  useCyberspace.setState({ cursor: { ...to } })
  return true
}

/**
 * What a fluid WALK crossing did (fluidCross): moved one step, from where
 * to where; held by a wall (`by`) or by the edge safety; or waiting for
 * walls on their way, to be asked again next frame.
 */
export type FluidCross = { kind: 'moved'; from: Position; to: Position; rolled?: { along: AxisDirection; down: AxisDirection } } | { kind: 'held'; by: boolean } | { kind: 'wait' }

/**
 * Mossweave's corners (lib/materials/mossCorner.ts; store/mossCaught.ts sets this, so the walk knows nothing of what has
 * you). Asked of every step on foot on the ground under GRAVITY, from `from` to `to` with down `g`; `floored`: the walk
 * stands at `to`; `main`: of a slanted step's two ways, the one that came due. `go`: the walk's own step. `stop`: held
 * where you are. `{ along, turn }`: over the edge, one gibson level the way `along` (whatever the walk's own step would
 * have settled onto) and one down, and `turn` is called once you are there, to turn down onto the face round the edge.
 */
export type CornerHook = (from: Position, to: Position, g: Readonly<AxisDirection>, floored: boolean, main: Readonly<AxisDirection>) => 'go' | 'stop' | { along: AxisDirection; turn: () => void }
let cornerHook: CornerHook | null = null
export function setCornerHook(hook: CornerHook | null): void {
  cornerHook = hook
}

/** How many times a store listener threw on a fluid crossing's cursor (crossingCursor): for tests and the console. */
export const crossingListenerErrors = { count: 0 }
/** The errors already logged, by message: one that keeps throwing at every crossing is logged once a page load. */
const crossingLogged = new Set<string>()

/**
 * A fluid crossing's cursor into the store. The store tells every listener as it is set, inside the walk's frame: one
 * that throws (a wild well's compass once did) would otherwise unwind the frame mid-crossing, so the walk's own record
 * of the step never ran, the next frame took the move for a jump, stopped the walker dead and eased the eye onto it.
 * Logged instead (each kind of error once), and the crossing stands; the listeners after it hear of the cursor at the
 * next change.
 */
function crossingCursor(at: Position): void {
  try {
    useCyberspace.setState({ cursor: { ...at } })
  } catch (e) {
    crossingListenerErrors.count++
    const kind = e instanceof Error ? `${e.name}: ${e.message}` : String(e)
    if (crossingLogged.has(kind)) return
    crossingLogged.add(kind)
    console.error('[walk] a store listener threw on a crossing; the crossing stands (logged once)', e)
  }
}

/**
 * Fluid WALK (store/walkFluid.ts, lib/fluidWalk.ts): the smooth position's
 * nearest gibson changed, so the anchor takes one legal step there, along
 * `main` (and `side` too, for a diagonal), exactly as a press would take
 * it: through planWalkMove and walkStep, so the walls, the stairs, the
 * corner rule, the floors and the bounce pads all hold as they do for a
 * press; in the air, as a mid-air press (B). The step is queued the way a
 * press's is: the open segment grows to it while one straight hop stays in
 * line with every gibson walked since the segment began (lib/fluidWalk.ts
 * onLine) and within the segment budget, else that segment goes to be
 * proved and this step starts the next. Nothing published is ever anything
 * but a whole gibson.
 *
 * `edgeSafe` (under GRAVITY, on the ground): the step is a drift off the
 * way you are walking, so it is never taken off a ledge, as the 8-direction
 * walk's snapping never let a slight angle walk you off a walkway.
 *
 * `probe`: only ask whether the step would go, and change nothing (the
 * WALL chip aside, which is the walker reaching the wall): the smooth
 * position asks before it gets near the edge of its gibson, so it slows to a
 * wall's face instead of passing it and being put back.
 *
 * `off`: under the wells, the ground the walker just stepped up off
 * (store/walkFluid.ts stepOver): its body stays along that ground's own down,
 * as clearOver asked it, not the world's.
 */
export function fluidCross(main: AxisDirection, side: AxisDirection | null, edgeSafe = false, probe = false, off: Readonly<AxisDirection> | null = null): FluidCross {
  const cs = useCyberspace.getState()
  if (!cs.walking || !cs.atHead()) return { kind: 'held', by: false }
  if (againWhenBuilt) return { kind: 'wait' }
  const heading: WalkHeading = { main, side, lean: null }
  if (fall && probe) {
    const at = reachedPoint(fall, nowMs())
    takeWallWait()
    const air = planWalkMove(at, heading, stepFor(cs.scaleExp), stepperFor(fall.items, true, fall.down), { down: fall.down })
    if (takeWallWait()) return { kind: 'wait' }
    if (!air.along || samePosition(air.to, at)) { if (air.by) wallChip(air.by); return { kind: 'held', by: air.by !== null } }
    return { kind: 'moved', from: at, to: air.to }
  }
  if (fall) return airStep(fall, heading, true)
  // Held by gravity wells, a crossing is as with gravity off, walls alone, but for a walker standing on a face: its
  // step climbs and settles along that face's own down (store/wellHold.ts stand). Falls, pads and moving objects stay the walk's own.
  const gravity = useWalk.getState().gravity && !wellHold.active
  const stand = wellHold.active ? wellHold.stand : null
  const stairs = gravity || stand !== null
  const g = off ?? stand ?? (gravity ? down : WORLD_DOWN)
  const { open } = useWalk.getState()
  const from = walkFrom()
  const items = wallItemsAt(cs.plane, from)
  takeWallWait()
  const stands = stairs ? (at: Position): boolean => standing(at, items, true, g) : undefined
  const move = planWalkMove(from, heading, stepFor(cs.scaleExp), stepperFor(items, stairs, g), { stands, down: g })
  if (takeWallWait()) return { kind: 'wait' }
  if (!move.along || samePosition(move.to, from)) {
    if (move.by) wallChip(move.by)
    return { kind: 'held', by: move.by !== null }
  }
  if (edgeSafe && stands && !stands(move.to) && stands(from)) return { kind: 'held', by: false }
  // Mossweave that has you on a wall or a ceiling: its edge is gone over, and where it ends you stop (the owner, 2026-12-25).
  const corner = gravity && !ride && stands && cornerHook ? cornerHook(from, move.to, g, stands(move.to), main) : 'go'
  if (corner === 'stop') return { kind: 'held', by: true }
  // Over an edge: the step is one gibson level the way of the edge, never the settle the walk's own step would have made.
  const over = typeof corner === 'object' ? corner : null
  const rollTo = over ? { ...from, [over.along.axis]: from[over.along.axis] + BigInt(over.along.dir) * stepFor(cs.scaleExp) } as Position : null
  // A moving object across the way from where the walker is drawn to the gibson it crosses into: held, as by a wall, whatever the frame's
  // length (a run in a long frame crosses several gibsons at once, and a thin bar between two middles is met by no gibson's own check).
  // In contact at its side (pushed or stuck, not standing on it): from the body, as the ride has it.
  const atSide = ride && !ride.on ? [Number(ride.start.x - from.x) + ride.q[0], Number(ride.start.y - from.y) + ride.q[1], Number(ride.start.z - from.z) + ride.q[2]] : null
  // Asked only with a moving object near the way (movingNear, nothing but a look at the moving shards' swept boxes): with none, a crossing
  // costs nothing more than it did before contact with moving objects was asked here.
  let to = rollTo ?? move.to
  if (gravity && (!ride || atSide) && movingNear(from, cs.plane, acrossMargin(from, to))) {
    const qd = atSide ?? drawnOffset(g, true)
    if (moverAcross(from, to, items, g, qd)) {
      // Held by a moving riser the walk's stair climbs (its top in reach, the gibson over it free to stand in): the step goes up onto it, as
      // it would onto a still one the plan had met. Gibson plans meet a moving top only once it is in the gibson ahead; the body meets it first.
      const up = climbOnto(from, to, items, g, qd, stands)
      if (!up) return { kind: 'held', by: true }
      to = up
    }
  }
  if (probe) return { kind: 'moved', from, to }
  if (move.by) wallChip(move.by)
  const next: Position = { ...to }
  // Riding: as a press's step (rideStep).
  if (ride) {
    // Held by the face the body is stuck to (rideStep): a wall to fluid WALK.
    if (!rideStep(next, items)) return { kind: 'held', by: true }
    if (gravity && !ride) fallIfAirborne()
    if (gravity && !fall && !ride) padLaunch(next, heightOf(next, g) > heightOf(from, g), items)
    return { kind: 'moved', from, to: next }
  }
  // Movement anchoring, as for a press (segmentGrows): never across a line above h12 (lib/walkSidestep.ts).
  if (open && segmentGrows(open, next, cs.plane, items)) {
    useWalk.setState({ open: { ...open, end: next } })
  } else {
    if (open) closeOpen()
    openSegment(from, next, over ? over.along : move.along, over ? null : move.side, items, stairs ? g.axis : null)
    pump()
  }
  if (over) {
    // Over the edge: one more gibson, the way that was down, as a step of its own; then down turns onto the face round
    // the edge (the hook turns the view, and down follows it: refreshDown), so nothing falls in between.
    const round = raised(next, g, -1n)
    const along: AxisDirection = { axis: over.along.axis, dir: over.along.dir }
    const now = useWalk.getState().open
    if (now && segmentGrows(now, round, cs.plane, items)) {
      useWalk.setState({ open: { ...now, end: round } })
    } else {
      if (now) closeOpen()
      openSegment(next, round, { axis: g.axis, dir: g.dir }, null, items, null)
      pump()
    }
    crossingCursor(round)
    armSettle()
    over.turn()
    return { kind: 'moved', from, to: round, rolled: { along, down: { axis: g.axis, dir: g.dir } } }
  }
  crossingCursor(next)
  armSettle()
  if (gravity) fallIfAirborne()
  if (gravity && !fall) padLaunch(next, heightOf(next, g) > heightOf(from, g), items)
  return { kind: 'moved', from, to: next }
}

/** Whether a gibson off its ground `d` the way along `main` is clear for the walker: up and over, whatever it lands on. Asked, nothing changed. */
export function clearOver(d: Readonly<AxisDirection>, main: AxisDirection): boolean {
  const cs = useCyberspace.getState()
  const from = walkFrom()
  const length = stepFor(cs.scaleExp)
  takeWallWait()
  const step = stepperFor(wallItemsAt(cs.plane, from), false, d)
  const up = planWalkMove(from, { main: upOf(d), side: null, lean: null }, length, step, { down: d })
  const over = up.along && planWalkMove(up.to, { main, side: null, lean: null }, length, step, { down: d }).along
  return !takeWallWait() && !!over
}

/** Whether the walker's gibson stands on a face less than a gibson along `d` (store/walkStep.ts standing): asked, nothing changed. */
export function standsAlong(d: Readonly<AxisDirection>): boolean {
  const cs = useCyberspace.getState()
  const from = walkFrom()
  takeWallWait()
  const on = standing(from, wallItemsAt(cs.plane, from), true, d)
  return !takeWallWait() && on
}

/**
 * A move that met a shard whose walls are on their way (store/walkWalls.ts
 * stepLimit: a step that could enter a shard still waiting for its first
 * build waits for it), made again as soon as they are built, which is within
 * the task for what a shard carries. One at a time.
 */
let againWhenBuilt: (() => void) | null = null
/** Let go of a move waiting for walls: WALK ends or begins, and an old press is never made in a new WALK. */
function forgetWaitingMove(): void {
  againWhenBuilt = null
}
function waitedForWalls(again: () => void): boolean {
  if (!takeWallWait()) return false
  if (!againWhenBuilt) {
    againWhenBuilt = again
    // Only this wait's own move: one let go (forgetWaitingMove) and replaced by a newer is not this one's to make.
    const mine = again
    void wallsBuilt().then(() => {
      if (againWhenBuilt !== mine) return
      againWhenBuilt = null
      if (!useCyberspace.getState().walking) return
      mine()
      // A fall that waited behind this move (one waits at a time: a turn of
      // the view while a press waited) is asked for now too. Off a floor it
      // begins; anywhere else it does nothing.
      fallIfAirborne()
    })
  }
  return true
}

/**
 * A level press's heading from the way you face (lib/walkSlide.ts
 * walkHeading): forward and back along the facing, `strafe` a side held with
 * them; a side alone along the facing's right, in the plane across `up`.
 * Null for up and down, and with no facing to go by, when a press takes the
 * screen's axis.
 */
function facingHeading(name: MoveName, up: AxisName, strafe: -1 | 0 | 1): WalkHeading | null {
  if (!walkFacing.valid) return null
  if (name === 'away' || name === 'toward') return walkHeading(walkFacing.forward, walkFacing.right, up, name === 'away' ? 1 : -1, strafe)
  if (name === 'right' || name === 'left') return walkHeading(walkFacing.right, walkFacing.forward, up, name === 'right' ? 1 : -1)
  return null
}

/**
 * WALK's straight step among `items`, as planWalkMove asks it: walkStep,
 * with its stairs and walls, its floors under gravity `g`, and the walker's
 * body (`body`, the avatar's height: store/walkBody.ts). Against the axis
 * wall: nowhere to step.
 */
/** What held a step: the wall, and whether the face it met is of an object no one can see, from that same stop. */
interface WallContact { item: WallItem; unseen?: boolean }

function stepperFor(items: readonly WallItem[], gravity: boolean, g: AxisDirection, body: number = walkerBody()): Stepper<WallContact> {
  return (at: Position, axis: AxisName, sign: 1 | -1, want: bigint) => {
    const edge = clampAxis(at[axis] + want * BigInt(sign))
    const n = sign > 0 ? edge - at[axis] : at[axis] - edge
    if (n === 0n) return { to: at, by: null }
    const s: WalkStep = walkStep(at, axis, sign, n, items, gravity, g, body)
    return { to: s.to, by: s.by ? { item: s.by, ...(s.unseen !== undefined ? { unseen: s.unseen } : {}) } : null }
  }
}

/** The open segment onto the queue. */
function closeOpen(): void {
  const { open, queue } = useWalk.getState()
  if (!open) return
  const next = [...queue, open.end]
  useWalk.setState({ open: null, queue: next, behind: next.length })
  // Kept on this device at once, every segment (THE TAIL): a page that dies without a pagehide loses nothing walked.
  saveTail()
}

/** The WALL chip, one per wall: a held key's repeats do not churn the one toast slot. */
function wallChip(contact: WallContact): void {
  const by = contact.item
  // A wall you cannot see (opacity 0, or bare points) flashes its outline (store/wallHint.ts), judged by the face this stop met.
  // A moving part's outline is its host shard's, the one the world draws.
  noteWallContact(by.host !== undefined ? { key: by.host, shard: by.shard } : by, performance.now(), contact.unseen)
  // STAY IN THIS CHUNK's wall (the only one that holds just the feet): pressed against the chunk's edge (CHUNK LOCK brightens).
  if (by.feet) noteHeldAtEdge()
  const shown = useToast.getState().toast
  if (!(shown?.label === 'WALL' && shown.meta === by.shard.name)) useToast.getState().show({ label: 'WALL', meta: by.shard.name, mark: 'walk', ms: BRIEF_TOAST_MS })
}

// ---------------------------------------------------------------------------
// GRAVITY: the fall (store/walkGravity.ts).

/**
 * A fall, or a jump, in the air. Module state, like the walls: it is read
 * every frame, and only its start and its end are the store's (`falling`).
 * Heights are whole gibsons up from h0, where the arc started, along its
 * gravity `down` (lib/walkDown.ts heightOf).
 */
interface Fall {
  /** Which way it falls: the walker's gravity, from when the arc began or the view last turned it (turnGravity). */
  down: AxisDirection
  /** Where the hop being fallen starts: the step-off point, the jump's floor, or the last mid-air move. */
  anchor: Position
  /** Mid-air moves so far (B), in order: one hop each, made when the fall resolves. */
  waypoints: Position[]
  /** The arc: from height h0 at t0 (ms), upward at v0 gibsons/s, down at WALK_GRAVITY. */
  h0: bigint
  t0: number
  v0: number
  /** Its ceiling, and where it comes to rest: a floor (lands) or the last gibson a hop can afford. */
  top: bigint
  bottom: bigint
  lands: boolean
  /** The highest whole gibson it rises to. */
  peak: number
  /** top, bottom, and the anchor's height above h0, as numbers: what a frame reads, so it does no bigint arithmetic. */
  topN: number
  bottomN: number
  base: number
  /** Seconds into the arc when `top` was set: a ceiling is met no earlier than that. */
  topSince: number
  /** The last mid-air press's heading and where its hop starts: a press the same way after it grows that hop. Fluid WALK keeps the gibsons that hop has crossed (`cells`), as a segment does. */
  air: { axis: AxisName; dir: 1 | -1; side?: AxisDirection; from: Position; cells?: Position[] } | null
  /** The walls known when it began, or at its last bounce: the only geometry it meets. */
  items: WallItem[]
  plane: number
  /** Where its arc was launched from by a bounce (E), or null: the landing its next hop goes straight from. */
  launch: Position | null
  /** Where its hops start (hopsOf): where it began, or the landing a bounce launched it from. */
  start: Position
  /** The double jump (F) is spent: once per time in the air, back with every landing, a bounce's included. */
  doubled: boolean
  /** Where it comes to rest was asked while walls under it were still on their way: no rescue is given up on until it is asked again. */
  unsure: boolean
  /** The walls' boxes from the anchor (rescueBoxes), for the anchor and walls they were measured from; null until asked, or with walls on their way. */
  rescue: { from: Position; items: WallItem[]; boxes: RescueBox[] } | null
  /** When the rescue was last asked (ms): every RESCUE_MS at most, unless the anchor moved. */
  rescuedAt: number
  /** Its walls include a moving object (lib/walkMotion.ts): where it comes to rest is asked again whenever they move (fallMoved). */
  moving: boolean
  /** The walls' motion (walkWalls wallMotionGen) its rest was last asked at. */
  gen: number
  /** It began going up (a jump, a bounce): kept, where `v0` is not (a ceiling met sets that to rest). */
  rose: boolean
  /** Where its rise last met a ceiling, or null: read by store/mossCaught.ts, which may see no frame of the rise itself. */
  met: Position | null
}

/** Keep a fall's numbers in step with its bigints. */
function syncFall(f: Fall): void {
  f.topN = Number(f.top)
  f.bottomN = Number(f.bottom)
  f.base = Number(heightOf(f.anchor, f.down) - f.h0)
}

let fall: Fall | null = null

/**
 * GRAVITY's down now: the axis nearest the screen's down, from the view
 * (lib/walkDown.ts viewDown), kept up to date with every change of view
 * (refreshDown, in the store's listener below). -Y in the default view.
 */
let down: AxisDirection = viewDown(useCyberspace.getState().view)

/** GRAVITY's down now (lib/walkDown.ts), for the scene: read only. */
export function walkDown(): Readonly<AxisDirection> {
  return down
}

/** Read down from the view again; a tie keeps the one it had. True when it changed. */
function refreshDown(): boolean {
  const next = viewDown(useCyberspace.getState().view, down)
  if (sameDir(next, down)) return false
  down = next
  return true
}

/** The walk's time (lib/stallDt.ts walkNow): a stall cuts a fall and a jump as it cuts the walk across. */
const nowMs = (): number => walkNow()

/** When Up was last pressed in the air (ms), or null: within BOUNCE_BOOST_MS before a bounce's landing it adds JUMP_HEIGHT. */
let upInAirAt: number | null = null
/** When Down was last pressed (ms), or null: within BOUNCE_BOOST_MS before a bounce's landing, or a walk onto a springboard, it absorbs it (ruled D5: "Down absorbs"). */
let downInAirAt: number | null = null

/**
 * How long before a bounce's landing an Up or Down press in the air still
 * counts, in ms, measured from when the arc reached the floor (worked out
 * from the arc, not from the frame that saw it), so the window is the same
 * at any frame rate. Up or Down held as it lands (store/walkHold.ts, the
 * keyboard's or the pad's) counts as pressed at the landing, so a held Down
 * absorbs every landing while it is held. Of the two, the later wins.
 */
export const BOUNCE_BOOST_MS = 250

/** The walk's segment budget in `plane`, as the fall asks it. */
function affordIn(plane: number): (from: Position, to: Position) => boolean {
  return (from, to) => segmentAffordable(from, to, plane)
}

/**
 * fallReach (store/walkGravity.ts), kept: the search for the last gibson a
 * fall from here can afford is 85 asks of the segment budget, and with
 * nothing below it was asked again on every crossing of a walk under
 * gravity. Its answer depends only on the place along `g` (a straight hop
 * changes one axis), the plane, and the budget (the calibration and the hop
 * ceiling), so it is kept by those: a walk along one height in one region
 * asks once. A new calibration or ceiling forgets them all.
 */
const reachKept = new Map<string, bigint>()
let reachKeptFor: { ms: unknown; hop: number } = { ms: undefined, hop: Number.NaN }
/** How many answers are kept before they are all forgotten: each is a few dozen bytes. */
const REACH_KEPT_MAX = 512

function fallReachAt(from: Position, plane: number, g: AxisDirection): bigint {
  const ms = useCalibration.getState().cantorMsByHeight
  const hop = recommendedHopHeight()
  if (reachKeptFor.ms !== ms || reachKeptFor.hop !== hop) {
    reachKept.clear()
    reachKeptFor = { ms, hop }
  }
  const key = `${plane}:${g.axis}${g.dir}:${from[g.axis]}`
  let reach = reachKept.get(key)
  if (reach === undefined) {
    reach = fallReach(from, affordIn(plane), g)
    if (reachKept.size >= REACH_KEPT_MAX) reachKept.clear()
    reachKept.set(key, reach)
  }
  return reach
}

/** Where a fall from `at` along `g` comes to rest (walkGravity fallLimit), with its reach kept (fallReachAt). */
function limitAt(at: Position, items: readonly WallItem[], plane: number, g: AxisDirection): FallLimit {
  return fallLimit(at, items, affordIn(plane), g, fallReachAt(at, plane, g))
}

/** Calm, and long enough to read: why gravity went off. */
export const GRAVITY_OFF_VOID = { label: 'GRAVITY OFF', meta: 'nothing below to catch you' } as const

/**
 * A move whose fall would never land (walkGravity nothingCatches): unless
 * Hard Mode Gravity is on, gravity goes off, kept on this device as Z would
 * keep it, and the GRAVITY OFF chip says why. It never comes back on by
 * itself. The caller ends a fall in the air where it is, as (D). True when
 * gravity went off.
 */
function gravityOffOverVoid(): boolean {
  const walk = useWalk.getState()
  if (walk.hardGravity || !walk.gravity) return false
  // A gravity well reaching the walker: its core is ground to fall onto, so gravity stays on (store/wellHold.ts).
  if (wellHold.active || wellHold.reaches?.()) return false
  saveGravity(false)
  useWalk.setState({ gravity: false })
  useToast.getState().show({ ...GRAVITY_OFF_VOID, mark: 'walk', ms: BRIEF_TOAST_MS * 2 })
  return true
}

/** The longest, in ms of frames drawn since WALK began, the wells where it began are waited for. */
export const WELLS_WAIT_MS = 4000
/** How often, in ms of those, that wait looks again. */
const OPENING_LOOK_MS = 100

/**
 * WALK begun without a press of yours (enter `noFall`: a page load, put back into MAIN, back from your chain's history).
 *
 * THE RULE: nobody is moved before their first press. Gravity stays on, and you stay where you are, whatever is under
 * you: a floor right under the feet holds you, a floor lower down does not make you fall (your own things load before
 * other people's, so the floor you stood on may still be on its way), and over nothing gravity does not switch itself
 * off. Two exceptions:
 *
 * - a gravity well at its full strength takes you, where its own pull is stronger than what is left of the world's
 *   (store/walkFluid.ts wellFrame). One still easing in does not, whenever it arrives, nor its outer edge: the world's
 *   own gravity would have you there, past the well or through a floor still to load;
 * - a moving object carries you, as it always has, when you are on it as WALK opens or it comes to touch you (the ride,
 *   below): a lift would leave without you (ruling of 2026-12-22).
 *
 * Your first press starts the walk as it always was. Only "nothing below, gravity goes off" waits a little longer, when
 * the wells here are not read yet or one that reaches you is easing in (waitsForWells).
 *
 * It lives in the frames (tickFall), never on a timer: a page in a hidden tab has begun nothing by the time it is seen.
 */
interface Opening {
  /** Frames drawn since WALK began, ms (a frame counts 100 at most), the last frame, and when it last looked. */
  waited: number
  last: number | null
  looked: number
  /** `waited` at your first press; null before it. */
  pressed: number | null
}
let opening: Opening | null = null

/** You pressed something (press, setGravity, fluid WALK's push): from here the walk falls as it always has. */
export function walkPressed(): void {
  if (opening && opening.pressed === null) { opening.pressed = opening.waited; opening.looked = -OPENING_LOOK_MS }
}

/** Whether the wells where you are are still to be read, and worth waiting for. */
function wellsUnread(o: Opening): boolean {
  return wellHold.known !== null && o.waited < WELLS_WAIT_MS && !wellHold.known(useCyberspace.getState().cursor)
}

/** Whether "nothing below, gravity goes off" is held still: the wells here are not read yet, or one reaches you and is easing in. */
function waitsForWells(): boolean {
  const o = opening
  if (!o || o.pressed === null) return false
  const waits = wellHold.known !== null && (wellHold.reaches?.() ? o.waited < Math.max(WELLS_WAIT_MS, o.pressed) + RAMP_MS : wellsUnread(o))
  wellHold.opening = waits ? 'waiting' : null
  return waits
}

/** One frame of a WALK begun without a press. */
function openingFrame(now: number): void {
  const o = opening
  if (!o) return
  o.waited += o.last === null ? 0 : Math.min(100, Math.max(0, now - o.last))
  o.last = now
  if (o.pressed === null) { wellHold.opening = 'still'; return }
  if (o.waited - o.looked < OPENING_LOOK_MS) return
  o.looked = o.waited
  wellHold.opening = null
  // The first press starts the fall, whatever it was; then again while "nothing below" is held (waitsForWells). Never off
  // a moving object carrying you: between two whole gibsons on a lift there is no floor at the feet, and the ride holds you.
  if (!ride) fallIfAirborne()
  if (!wellHold.opening && !wellsUnread(o) && !againWhenBuilt) opening = null
}

/** How often, in ms, a fall with nothing below asks again whether any input could still land it (tickFall). */
export const RESCUE_MS = 50

/**
 * The walls' boxes as the rescue check reads them (walkGravity RescueBox):
 * from the column and height of `at`, across and along gravity `g`. Null
 * while a wall is still on its way: nothing is given up on until it stands.
 */
function rescueBoxes(at: Position, items: readonly WallItem[], g: AxisDirection): RescueBox[] | null {
  const { boxes, pending } = wallBoxes(items, at)
  if (pending) return null
  const across = (['x', 'y', 'z'] as const).filter((a) => a !== g.axis)
  const h0 = heightOf(at, g)
  return boxes.map(({ lo, hi }) => {
    let d = 0n
    for (const a of across) {
      const gap = at[a] < lo[a] ? lo[a] - at[a] : at[a] > hi[a] ? at[a] - hi[a] : 0n
      if (gap > d) d = gap
    }
    const a = heightOf(lo, g) - h0
    const b = heightOf(hi, g) - h0
    return { d: Number(d), lo: Number(a < b ? a : b), top: Number(a > b ? a : b) }
  })
}

/**
 * Whether any input left could still land a walker at `at` (height `h` above
 * it, moving up at `v`, the double jump in hand when `canDouble`) on a wall
 * among `items` before `bottom` (walkGravity canStillLand). True while a wall
 * is on its way.
 */
function rescuable(at: Position, items: readonly WallItem[], g: AxisDirection, h: number, v: number, canDouble: boolean, bottom: bigint): boolean {
  const boxes = rescueBoxes(at, items, g)
  return boxes === null || canStillLand(h, v, canDouble, Number(bottom), boxes, stepGibsons())
}

/** A walk step now, in gibsons (lib/space.ts stepFor): how far each steer in the air goes. */
function stepGibsons(): number {
  return Number(stepFor(useCyberspace.getState().scaleExp))
}

/**
 * A fall whose rest was asked while walls under it were on their way
 * (Fall `unsure`): asked again, every RESCUE_MS, until they stand, and then
 * its rest is what they say, so it can be judged.
 */
function settleUnsure(f: Fall, now: number): void {
  f.rescuedAt = now
  takeWallWait()
  const limit = limitAt(f.anchor, f.items, f.plane, f.down)
  if (takeWallWait()) return
  f.bottom = heightOf(f.anchor, f.down) - f.h0 - limit.drop
  f.lands = limit.lands
  f.unsure = false
  syncFall(f)
}

/**
 * tickFall's question, for a fall with nothing below it: true when no input
 * left could land it (canStillLand), from where the arc is now (`r` above h0,
 * `t` s in). The boxes are measured once per anchor and walls, so a frame
 * that asks does arithmetic only.
 */
function lostInAir(f: Fall, now: number, r: number, t: number): boolean {
  f.rescuedAt = now
  if (!f.rescue || f.rescue.from !== f.anchor || f.rescue.items !== f.items) {
    const boxes = rescueBoxes(f.anchor, f.items, f.down)
    if (!boxes) { f.rescue = null; return false }
    f.rescue = { from: f.anchor, items: f.items, boxes }
  }
  return !canStillLand(r - f.base, arcSpeed(f.v0, t), !f.doubled, f.bottomN - f.base, f.rescue.boxes, stepGibsons())
}

/** The fall in the air, for tests and the DEV handle: read only. */
export function fallState(): Readonly<Fall> | null {
  return fall
}

/**
 * Start a fall or a jump from `from`. The segment that brought you here
 * closes where the fall begins: a normal hop, proved now, like any other.
 */
function beginFall(from: Position, v0: number, top: bigint, bottom: bigint, lands: boolean, items: WallItem[], plane: number, g: AxisDirection): void {
  clearSettle()
  // Leaving a moving object (a jump, a step off, a launch): contact ends here, one hop to where the fall starts.
  if (ride) endRide(from)
  // The walk up to here is closed and proved now, as ever: a fall dropped unresolved (a STOP, another device) never takes it with it.
  const hadOpen = useWalk.getState().open !== null
  if (hadOpen) closeOpen()
  fall = { down: g, anchor: { ...from }, waypoints: [], h0: heightOf(from, g), t0: nowMs(), v0, top, bottom, lands, peak: arcPeak(v0, Number(top)), topN: 0, bottomN: 0, base: 0, topSince: 0, air: null, items, plane, launch: null, start: { ...from }, doubled: false, unsure: false, rescue: null, rescuedAt: Number.NEGATIVE_INFINITY, moving: items.some(wallsMove), gen: wallMotionGen(), rose: v0 > 0, met: null }
  syncFall(fall)
  walkFall.active = true
  walkFall.offset = 0
  eyeAlong(g)
  useWalk.setState({ falling: true })
  useCyberspace.setState({ cursor: { ...from } })
  if (hadOpen) pump()
}

/**
 * Under gravity, off a floor with somewhere to fall: the fall begins from the
 * walk's end, at `v0` gibsons a second up (0 from rest; negative already
 * falling, as a body leaving contact in the air does).
 */
function fallIfAirborne(v0 = 0): void {
  const cs = useCyberspace.getState()
  const walk = useWalk.getState()
  if (!cs.walking || fall || !walk.gravity || wellHold.active) return
  // Nobody falls before their first press (Opening).
  if (opening && opening.pressed === null) return
  const from = walkFrom()
  const items = wallItemsAt(cs.plane, from)
  const g = down
  takeWallWait()
  const stands = standing(from, items, true, g)
  const limit = stands ? null : limitAt(from, items, cs.plane, g)
  // A floor on its way: no fall through it; asked again once it is built.
  if (waitedForWalls(fallIfAirborne)) return
  if (stands || !limit) return
  // Hovering already: over a floor no hop from here can afford to reach.
  if (limit.drop === 0n) return
  // Nothing below to catch you, and nothing a double jump or steering could
  // reach either: gravity off, and you stay where the step put you.
  if (nothingCatches(limit) && !walk.hardGravity && !rescuable(from, items, g, 0, 0, true, -limit.drop) && (waitsForWells() || gravityOffOverVoid())) return
  beginFall(from, Math.min(0, v0), 0n, -limit.drop, limit.lands, items, cs.plane, g)
}

// EXTRA SOLIDS changed (store/walkWalls.ts setExtraWalls: a WORK PAD stowed, a block of it taken): standing on what
// went away, the fall begins from where you stand, as off any edge. Riding, the ride's own contact decides.
onExtraWallsChanged(() => { if (!ride) fallIfAirborne() })

/** Up under gravity: a jump of JUMP_HEIGHT from the floor you stand on, against gravity, under any ceiling. Off a floor, nothing. */
function jump(from: Position): void {
  const cs = useCyberspace.getState()
  const items = wallItemsAt(cs.plane, from)
  const g = down
  takeWallWait()
  // Carried on a moving object, the feet are on it wherever it is within its gibson (between two whole gibsons on a lift): a jump always
  // escapes it, never refused for the gibson's floor not being where the object is.
  const stands = (ride !== null && ride.on && ride.held === null) || standing(from, items, true, g)
  if (waitedForWalls(() => jump(from))) return
  if (!stands) return
  const afford = affordIn(cs.plane)
  const { rise, by, unseen } = jumpRise(from, items, afford, JUMP_HEIGHT, g, walkerBody())
  if (rise === 0n) { if (by) wallChip({ item: by, unseen }); return }
  const limit = limitAt(from, items, cs.plane, g)
  if (waitedForWalls(() => jump(from))) return
  beginFall(from, JUMP_SPEED, rise, -limit.drop, limit.lands, items, cs.plane, g)
}

/**
 * (E) A press that brought you onto `at`, standing on a bounce pad there:
 * launched as if you had landed on it when it stepped you up onto it (`rose`,
 * the stair step-up, store/walkStep.ts; ruling of 2026-11-10) or the pad is
 * a springboard, which launches on any arrival, a level walk onto a pad flush
 * with the floor included (arkinox, 2026-11-10). A fixed height launches;
 * "reflect" reflects a fall of 0, which is no launch, springboard or not. A
 * Down press within BOUNCE_BOOST_MS before the arrival, or Down held
 * (store/walkHold.ts), absorbs it: you stand.
 * Asked on every press under gravity, so it costs nothing until some wall
 * built has a bounce (walkWalls anyBounce), and it reads the walls the press
 * already gathered (`items`).
 * The launch is a jump of that height from `at`, so the walk segment that
 * brought you here closes there as a normal hop (beginFall) and every bounce
 * after it, back onto the same pad, makes nothing.
 */
function padLaunch(at: Position, rose: boolean, items: WallItem[]): void {
  if (!anyBounce()) return
  if ((downInAirAt !== null && nowMs() - downInAirAt <= BOUNCE_BOOST_MS) || heldNow().vert < 0) return
  const cs = useCyberspace.getState()
  const g = down
  takeWallWait()
  const pad = floorPad(at, items, g)
  const h = rose || pad.springboard ? launchHeight(pad.bounce, 0, false, JUMP_HEIGHT) : 0
  if (takeWallWait() || h === 0) return
  const afford = affordIn(cs.plane)
  const { rise } = jumpRise(at, items, afford, h, g, walkerBody())
  const limit = limitAt(at, items, cs.plane, g)
  if (takeWallWait() || rise === 0n) return
  beginFall(at, launchSpeed(h), rise, -limit.drop, limit.lands, items, cs.plane, g)
  if (fall) {
    fall.launch = { ...at }
    // The bounce's sound (lib/sfx.ts): the default bounce until DECK-0003 SFX.
    sfx.play('bounce', bounceStrength(Math.min(h, Number(rise))))
  }
}

/**
 * A ceiling the arc has met by `now`: from the moment it met it, the arc
 * starts again there, at rest. Worked out from the arc itself, not from the
 * frames, so a long gap between frames never carries it past the ceiling.
 */
function meetCeiling(f: Fall, now: number): void {
  if (f.v0 <= 0 || arcApex(f.v0) <= f.topN) return
  // When the rise reaches the ceiling (v0 t - g t^2 / 2 = top), and never
  // before the ceiling was there: one met over a new column is met now.
  const hit = Math.max(f.topSince, (f.v0 - Math.sqrt(Math.max(0, f.v0 * f.v0 - 2 * WALK_GRAVITY * f.topN))) / WALK_GRAVITY)
  if ((now - f.t0) / 1000 < hit) return
  f.h0 += f.top
  f.bottom -= f.top
  f.top = 0n
  f.t0 += hit * 1000
  f.v0 = 0
  f.peak = 0
  f.topSince = 0
  f.met = atHeight(f.anchor, f.down, f.h0)
  syncFall(f)
}

/** The arc's height `now`, held between its ceiling and its rest, and whether it is still rising. */
function arcAt(f: Fall, now: number): { r: number; rising: boolean } {
  const t = Math.max(0, (now - f.t0) / 1000)
  const rising = arcSpeed(f.v0, t) > 0
  const r = arcHeight(f.v0, t)
  if (rising) return { r: Math.min(r, f.topN), rising }
  return { r: Math.max(r, f.bottomN), rising }
}

/** The whole gibson the fall has actually been at, `now`: never one it is yet to reach. */
function reachedPoint(f: Fall, now: number): Position {
  meetCeiling(f, now)
  const { r, rising } = arcAt(f, now)
  let h = f.h0 + BigInt(reachedHeight(r, rising, f.peak))
  if (h < f.h0 + f.bottom) h = f.h0 + f.bottom
  if (h > f.h0 + f.top) h = f.h0 + f.top
  return atHeight(f.anchor, f.down, h)
}

/**
 * One frame of the fall: where the eye is (walkFall.offset), a ceiling met,
 * and the landing or the last affordable gibson reached, which resolves it.
 * Called by the rig before it reads the cursor. Arithmetic only, so a frame
 * of a fall allocates nothing; it touches the store only when it resolves.
 * True while there was a fall to draw.
 */
export function tickFall(now: number = nowMs()): boolean {
  openingFrame(now)
  const f = fall
  if (!f) return false
  meetCeiling(f, now)
  // A moving object among its walls moved: it may have come up under the walker, or gone from under it.
  if (f.moving && f.gen !== wallMotionGen() && fallMoved(f, now)) return true
  const t = Math.max(0, (now - f.t0) / 1000)
  const r = Math.min(arcHeight(f.v0, t), f.topN)
  if (f.unsure && now - f.rescuedAt >= RESCUE_MS) settleUnsure(f, now)
  // Nothing below to catch it, and no input left could land it anywhere: it
  // would fall forever, so gravity goes off here (D).
  if (!f.lands && !f.unsure && now - f.rescuedAt >= RESCUE_MS && !useWalk.getState().hardGravity && lostInAir(f, now, r, t) && (waitsForWells() || gravityOffOverVoid())) {
    endFall(reachedPoint(f, now))
    return true
  }
  if (t > 0 && arcSpeed(f.v0, t) <= 0 && r <= f.bottomN) {
    // (E) on a floor that bounces: the fall goes on, launched.
    if (f.lands && bounceOff(f, now)) return true
    // (A) on the floor, or (C) at the last gibson a hop can afford.
    endFall(atHeight(f.anchor, f.down, f.h0 + f.bottom), !f.lands)
    return true
  }
  walkFall.offset = r - f.base
  return true
}

/**
 * (E) BOUNCE, EXPERIMENTAL (lib/walkBounce.ts): the fall has come down on a
 * floor whose face has `bounce`. The landing is published (hopsOf), only
 * when it is somewhere new, and then, instead of ending, the fall starts its
 * next arc from the landing, upward at launchSpeed of the launch height,
 * under any ceiling and no higher than a hop can afford, with the walls as
 * they are now at the landing, which it keeps until the next. A bounce in
 * place therefore lands where its arc left and makes nothing, like a jump in
 * place, however many times it bounces; leaving the pad in the air (B) or
 * switching gravity off (D) makes the hops, as for any fall.
 *
 * The arc restarts at the moment it reached the floor, worked out from the
 * arc and not the frame, so a frame's lateness never shortens the bounce,
 * and the Up and Down windows count back from that moment too. False, and
 * the fall lands as (A), when Down absorbs it, the face has no bounce, the
 * launch is under BOUNCE_MIN, a ceiling leaves no room, or a wall is still
 * on its way.
 */
function bounceOff(f: Fall, now: number): boolean {
  const g = f.down
  const final: Position = atHeight(f.anchor, g, f.h0 + f.bottom)
  // When the arc reached the floor: the descending root of v0 t - g t^2 / 2 = bottom.
  const landAt = f.t0 + ((f.v0 + Math.sqrt(f.v0 * f.v0 - 2 * WALK_GRAVITY * f.bottomN)) / WALK_GRAVITY) * 1000
  const recent = (at: number | null): at is number => at !== null && at >= landAt - BOUNCE_BOOST_MS
  // Up or Down held now (store/walkHold.ts): pressed at the landing.
  const held = heldNow().vert
  const up = held > 0 ? landAt : recent(upInAirAt) ? upInAirAt : null
  const down = held < 0 ? landAt : recent(downInAirAt) ? downInAirAt : null
  // Down absorbs (D5): it lands, as (A). The later of Up and Down wins.
  if (down !== null && (up === null || down >= up)) return false
  // The walls where it landed, fresh: a bounce can go on for minutes, and its
  // arcs meet what has loaded since the fall began. One still on its way: it lands.
  const items = wallItemsAt(f.plane, final)
  takeWallWait()
  const b = floorPad(final, items, g).bounce
  // How far the fall came down: its arc's top, under any ceiling, above the landing.
  const fell = Math.min(arcApex(f.v0), f.topN) - f.bottomN
  const h = launchHeight(b, fell, up !== null, JUMP_HEIGHT)
  if (takeWallWait() || h === 0) return false
  const afford = affordIn(f.plane)
  const { rise } = jumpRise(final, items, afford, h, g, walkerBody())
  const limit = limitAt(final, items, f.plane, g)
  if (takeWallWait() || rise === 0n) return false
  upInAirAt = null
  downInAirAt = null
  const hops = hopsOf(f, final)
  const v0 = launchSpeed(h)
  let t0 = landAt
  // A gap longer than the whole bounce (a hidden tab): it leaves now instead.
  if (!(now - t0 <= (2 * v0 / WALK_GRAVITY) * 1000)) t0 = now
  f.anchor = final
  f.waypoints = []
  f.h0 = heightOf(final, g)
  f.t0 = t0
  f.v0 = v0
  f.top = rise
  f.bottom = -limit.drop
  f.lands = limit.lands
  f.peak = arcPeak(v0, Number(rise))
  f.topSince = 0
  f.air = null
  f.items = items
  f.launch = final
  f.start = final
  f.doubled = false
  f.unsure = false
  f.rescuedAt = Number.NEGATIVE_INFINITY
  syncFall(f)
  walkFall.offset = Math.min(arcHeight(v0, Math.max(0, (now - t0) / 1000)), f.topN) - f.base
  // The bounce's sound (lib/sfx.ts): the default bounce until DECK-0003 SFX.
  sfx.play('bounce', bounceStrength(Math.min(h, Number(rise))))
  // In place the cursor is already here: a bounce in place touches no store.
  if (!samePosition(useCyberspace.getState().cursor, final)) useCyberspace.setState({ cursor: { ...final } })
  if (hops.length > 0) {
    const next = [...useWalk.getState().queue, ...hops]
    useWalk.setState({ queue: next, behind: next.length })
    pump()
  }
  return true
}

/**
 * The hops a fall coming down at `final` makes. A plain fall: each mid-air
 * point (B), then the landing, each only when it goes somewhere. An arc a
 * bounce launched (E): one hop straight from the landing it left, however it
 * was steered in the air, so steering across a pad is a hop a bounce and not
 * two (a fall's hop is any straight move the walk can afford, and the chain
 * sees only where you were, not how you flew); the mid-air points only when
 * that one hop would cost more than a segment may. Nothing when it came back
 * to where it left.
 */
function hopsOf(f: Fall, final: Position): Position[] {
  // Movement anchoring (lib/walkAnchor.ts anchorPath): from where the fall's hops start, each hop to the furthest point of the
  // way it went (its mid-air points, then the landing) that one straight hop reaches affordably and clear of every wall
  // (DECK-0003 §1.12, D3), so a jump onto a ledge is never one hop through the ledge's edge. A bounce's arc is still one hop
  // straight from the landing it left, whenever that hop is affordable and clear; a plain fall's points are kept only where
  // the line past them is not.
  const items = f.items
  const clear: Clear = (a, b) => segmentAffordable(a, b, f.plane) && sightLine(a, b, items) === null
  return anchorPath(f.start, [...f.waypoints, final], clear, f.down.axis)
}

/**
 * (B) A level press in the air: one step from the whole gibson you have
 * been at, the way you face as on the ground (a diagonal, or a slide along
 * a wall you are angled into: lib/walkSlide.ts), held by the walls as any
 * step is. Until the play test of 2026-11-10 it went along the screen's
 * nearest axis, so a bounce course, walked mostly in the air, never went
 * diagonally. That point is a hop of its own when the fall resolves, and
 * the fall goes on from it as it was going. Presses the same way, one after
 * another, make one hop, as they do on the ground (a held direction's
 * presses are one move, not one each), while that hop stays within the
 * walk's budget.
 */
function airPress(f: Fall, heading: WalkHeading): void {
  airStep(f, heading, false)
}

/**
 * airPress's step, for a press (`fluid` false, exactly as it was) or for a
 * fluid WALK crossing (store/walkFluid.ts): then a wall still on its way is
 * not waited for here (the frame asks again), and the hop grows while it
 * stays in line with the gibsons it has crossed, across gravity (the arc is
 * the fall's), instead of while the heading stays the same.
 */
function airStep(f: Fall, heading: WalkHeading, fluid: boolean): FluidCross {
  const scaleExp = useCyberspace.getState().scaleExp
  const now = nowMs()
  const at = reachedPoint(f, now)
  takeWallWait()
  const g = f.down
  const move = planWalkMove(at, heading, stepFor(scaleExp), stepperFor(f.items, true, g), { down: g })
  if (fluid) {
    if (takeWallWait()) return { kind: 'wait' }
  } else if (waitedForWalls(() => { if (fall && sameDir(fall.down, g)) airPress(fall, heading) })) {
    // Made again once the walls are built, only under the same gravity: a turn
    // of the view meanwhile can put the heading along the new down (review).
    return { kind: 'wait' }
  }
  if (move.by) wallChip(move.by)
  if (!move.along || samePosition(move.to, at)) return { kind: 'held', by: move.by !== null }
  const { axis, dir: sign } = move.along
  const side = move.side
  const p = { ...move.to }
  const afford = affordIn(f.plane)
  const rel = heightOf(p, g) - f.h0
  const limit = limitAt(p, f.items, f.plane, g)
  // A floor below still on its way is no void: the fall is not judged on it (tickFall).
  const floorComing = takeWallWait()
  const { r, rising } = arcAt(f, now)
  if (rising) {
    // What is left of the rise, under any ceiling over the new column, the head kept under it (walkStep bodyRise).
    const left = Math.ceil(arcApex(f.v0) - Number(rel) - 1e-6)
    const lift = upOf(g)
    const up = left > 0 ? bodyRise(p, stepLimit(p, lift.axis, lift.dir, BigInt(left), f.items).reach, f.items, g, walkerBody()).rise : 0n
    f.top = rel + (up > 0n ? affordableRise(p, up, afford, g) : 0n)
    f.topSince = Math.max(0, (now - f.t0) / 1000)
    f.peak = arcPeak(f.v0, Number(f.top))
  } else {
    // Past the top: in this column you have been at this point and below it
    // only. The arc goes on falling as it was; its ceiling no longer matters.
    f.peak = Number(rel)
  }
  f.bottom = rel - limit.drop
  f.lands = limit.lands
  f.unsure = floorComing
  f.rescuedAt = Number.NEGATIVE_INFINITY
  const air = f.air
  const grows = fluid
    ? air !== null && air.cells !== undefined && f.waypoints.length > 0 && onLine(air.from, air.cells, p, FLUID_LINE_SLACK, g.axis) && segmentAffordable(air.from, p, f.plane)
    : air !== null && sameHeading(air, move.along, side) && f.waypoints.length > 0 && segmentAffordable(air.from, p, f.plane)
  if (air && grows) {
    // The same way again: the hop from where the last one started grows to here.
    f.waypoints[f.waypoints.length - 1] = p
    if (fluid) air.cells = [...(air.cells ?? []), p]
  } else {
    f.air = { axis, dir: sign, ...(side ? { side } : {}), from: f.anchor, ...(fluid ? { cells: [p] } : {}) }
    f.waypoints.push(p)
  }
  f.anchor = p
  syncFall(f)
  // The eye stays where the arc is: its offset now counts from the new point, with the cursor.
  walkFall.offset = r - f.base
  useCyberspace.setState({ cursor: { ...p } })
  return { kind: 'moved', from: at, to: p }
}

/**
 * (F) The double jump (arkinox's play test of 2026-11-10: "press jump while
 * in the air to do another jump from where you are"): JUMP pressed fresh in
 * the air, falling, after a jump or in a bounce's arc, sets the arc's upward
 * speed to DOUBLE_JUMP_SPEED, not adding to it, so it rises
 * DOUBLE_JUMP_HEIGHT above where it was pressed, under any ceiling and no
 * higher than a hop can afford. It never lowers the arc (ruled in review of
 * #654): still rising faster than that, early in a jump, the speed is kept,
 * so a quick double tap is never worse than one tap. Once per time in the
 * air: a landing gives it back, a bounce's landing included, so every bounce
 * arc has its own.
 *
 * It is only the arc going on, so it makes nothing of its own: no hop, no
 * waypoint, and the anchor stays. A double jump in place comes down where
 * the fall would have and publishes what that landing publishes; one that
 * lifts you onto a ledge (with a press in the air, (B)) publishes the ledge
 * as any fall's landing.
 *
 * The arc restarts from the whole gibson under the eye, already moving, so
 * the eye goes on from where it is without a jump of its own: launched
 * earlier, from that gibson, at the speed that reaches the press height
 * moving at that speed. Within BOUNCE_BOOST_MS of landing on a
 * bounce, a press is that bounce's Up (E), as it always was, and not a
 * double jump. False when it did not jump: spent, that bounce, a ceiling
 * right over you, or walls still on their way.
 */
function airJump(f: Fall, now: number): boolean {
  if (f.doubled) return false
  meetCeiling(f, now)
  if (bounceDue(f, now)) return false
  const { r, rising } = arcAt(f, now)
  // Never lower than the arc already goes: the faster of the two upward.
  const speed = Math.max(rising ? arcSpeed(f.v0, (now - f.t0) / 1000) : 0, DOUBLE_JUMP_SPEED)
  // The whole gibson under the eye, as a height above h0, and how far over it the eye is.
  const base = Math.max(f.bottomN, Math.floor(r + 1e-6))
  const over = Math.max(0, r - base)
  const v0 = Math.sqrt(speed * speed + 2 * WALK_GRAVITY * over)
  const t0 = now - ((v0 - speed) / WALK_GRAVITY) * 1000
  const h0 = f.h0 + BigInt(base)
  const from: Position = atHeight(f.anchor, f.down, h0)
  takeWallWait()
  const { rise, by, unseen } = jumpRise(from, f.items, affordIn(f.plane), Math.ceil(arcApex(v0) - 1e-6), f.down, walkerBody())
  if (takeWallWait()) return false
  if (rise === 0n) { if (by) wallChip({ item: by, unseen }); return false }
  f.bottom = f.h0 + f.bottom - h0
  f.h0 = h0
  f.t0 = t0
  f.v0 = v0
  f.top = rise
  f.peak = arcPeak(v0, Number(rise))
  f.topSince = (now - t0) / 1000
  f.doubled = true
  f.rescuedAt = Number.NEGATIVE_INFINITY
  syncFall(f)
  walkFall.offset = Math.min(arcHeight(v0, f.topSince), f.topN) - f.base
  return true
}

/** Whether the fall comes down on a bounce within BOUNCE_BOOST_MS of `now`: a press now is that bounce's Up (E). */
function bounceDue(f: Fall, now: number): boolean {
  if (!f.lands || !anyBounce()) return false
  const d = f.v0 * f.v0 - 2 * WALK_GRAVITY * f.bottomN
  if (d < 0) return false
  const landAt = f.t0 + ((f.v0 + Math.sqrt(d)) / WALK_GRAVITY) * 1000
  if (landAt - now > BOUNCE_BOOST_MS) return false
  const final: Position = atHeight(f.anchor, f.down, f.h0 + f.bottom)
  takeWallWait()
  const b = floorPad(final, wallItemsAt(f.plane, final), f.down).bounce
  takeWallWait()
  return b !== 0
}

/** How much of a rise of `up` from `p`, against gravity `g`, a hop can afford. */
function affordableRise(p: Position, up: bigint, afford: (from: Position, to: Position) => boolean, g: AxisDirection): bigint {
  let n = up
  while (n > 0n && !afford(p, raised(p, g, n))) n--
  return n
}

/**
 * The fall resolves at `final`: its hops, each from where the one before it
 * left off, go to be proved now, in order, after anything already queued. A
 * jump that came back to where it left makes none.
 */
function endFall(final: Position, hovering = false): void {
  const f = fall
  if (!f) return
  fall = null
  upInAirAt = null
  downInAirAt = null
  walkFall.active = false
  walkFall.offset = 0
  const hops = hopsOf(f, final)
  const next = [...useWalk.getState().queue, ...hops]
  useWalk.setState({ falling: false, queue: next, behind: next.length })
  useCyberspace.setState({ cursor: { ...final } })
  if (hovering && !standing(final, f.items, true, f.down)) useToast.getState().show({ label: 'HOVERING', meta: 'a hop past here is over the walk budget', mark: 'walk', ms: BRIEF_TOAST_MS * 2 })
  pump()
}

/**
 * Gravity wells take hold of the walker (store/walkFluid.ts): a fall ends where it is, one hop there, and contact
 * with a moving object ends, as when gravity goes off (D). Their own step moves the walker from here.
 */
export function wellsTakeHold(): void {
  if (fall) endFall(reachedPoint(fall, nowMs()))
  else if (ride) endRide(bodyCell(ride))
}

/** Gravity wells let go of the walker: under gravity, off a floor, the fall begins, at `v0` gibsons a second up. */
export function wellsLetGo(v0 = 0): void {
  if (useWalk.getState().gravity) fallIfAirborne(v0)
}

/** Forget a fall not yet resolved: it has made nothing. */
function dropFall(): void {
  fall = null
  upInAirAt = null
  downInAirAt = null
  walkFall.active = false
  walkFall.offset = 0
  if (useWalk.getState().falling) useWalk.setState({ falling: false })
}

// ---------------------------------------------------------------------------
// RIDING: a moving object carries the walker (DECK-0003 §1.14 "Walkers").

/**
 * Riding a moving object (arkinox, 2026-11-29: "after you make contact with
 * the moving object, you dont have to worry about publishing a movement
 * until you lose contact with the moving object. simple as that"; and
 * 2026-12-13: "the purpose of that contact strategy is to ensure that the
 * moving pieces can push you around without worrying about the protocol, its
 * just collision physics, and the result settles to the movement protocol").
 * Under GRAVITY, a walker in contact with an object that moves (every motion
 * of lib/anim.ts: `turn`, `swing`, `slide`, `orbit`, `lift`, `path`, alone
 * or together), whether it stands on it or the object pushes it, and whether
 * the object is a shard placed on its own or a part of one (DECK-0003 §1.9;
 * walkWalls WallItem `host`), is a body moved by collision physics alone:
 * free and continuous, never a gibson at a time, with no hop, no cost and no
 * route asked while contact lasts. The cursor is the whole gibson nearest
 * the body, and the eye draws the body itself (lib/walkEye.ts walkRide).
 *
 * | What happens | What the chain gets |
 * |---|---|
 * | contact: a step or a landing onto the object, the object coming up under you, or a face of it sweeping into you (a push) | the segment that brought you closes there, a normal hop (the boarding spot) |
 * | carried: the point of the object under your feet moves (rides up, down and sideways; round a turntable, your facing turning with it; along the top of a turning cylinder; up and down a tilting plank) | nothing |
 * | touched at your side: a moving face sweeps into you, or you walk into it (a moving bar, a sliding block, an arm with a ball at its end): you are stuck to the point of it you touched and carried with it, never pushed or touched again (Stick), until gravity takes you off it, you walk or jump away, its motion takes the face off you, or still geometry is in the way; then you go on at the speed you were carried. A lift from below is stood on | nothing |
 * | standing on it: a tilt up to STICK_TILT_MAX holds you where you stand on it; steeper slides you down it | nothing |
 * | steps while in contact | nothing: each moves the body a gibson, on the object as it is this frame |
 * | contact ends: you step, are carried, slide or are shoved off onto a still floor or into the air (once a shove has coasted out, SHOVE_AIR_S at most), jump, gravity goes off, the view changes down | ONE hop, from the boarding spot to the whole gibson where contact ended, proved and signed as any step, in the background; a fall that follows publishes its landing as any fall does, taking the body's speed down |
 * | a contact long enough that its one hop would cost more than the walk's segment budget (segmentAffordable) | nothing yet: the last point that was affordable is held as a waypoint on this device, and contact goes on from there (one waypoint per segment budget, never one per gibson; back within reach of an earlier waypoint forgets the ones after it). Contact ending publishes them in order, then the hop to where it ended |
 * | STOP (X, the pad's STOP) | contact is cancelled (arkinox, 2026-12-02: "if you press stop, you should return to your pre ride position"): nothing for it is published, and you are back on the boarding spot. The steps that brought you there go on and land; a second STOP stops them as any STOP does |
 * | leaving WALK or TERRAIN for another mode: the pad's way, a mode key, the mode button's ring (arkinox, 2026-12-02: "if you switch to VIEW, that should be like pressing stop") | a STOP first (store/padMode.ts rideOff): back on the boarding spot, and the switch goes on, unless the steps that brought you there are still landing: then WALK stays for that press so they can land, and the next press leaves as it always does |
 * | closing the tab, BUILD, an identity switch, another device moving you, anything else that ends WALK | contact goes with the queue, as a fall in the air does: nothing of it was published, so you are back on the chain's spot (the boarding spot once the steps there have landed) |
 *
 * A still wall holds the body (it is never moved into one), and a moving
 * face never shuts it in (DECK-0003 §1.14): pressed between a moving face
 * and a still wall, the face goes on through it. A still face over you holds
 * a rise (a ceiling): the object goes on through you, and you wait there,
 * publishing nothing, until it comes back under you and carries you again;
 * only if it has not come back within one cycle of its slowest motion, or
 * HELD_WAIT_MAX_S, whichever is shorter, does contact end there, and you
 * fall. Others see you where your last hop put you until contact's hop
 * lands, as during a fall.
 */
interface Ride {
  /** The object in contact: the one you stand on, or the last one that pushed you. */
  item: WallItem
  /** Whether you stand on `item` (it carries you), rather than being pushed or coasting. */
  on: boolean
  /** The boarding spot: where a STOP puts you back (cancelRide), and where the body is measured from. */
  start: Position
  /** A long contact's waypoints, oldest first, held on this device (not queued, not published) until contact ends: each within the segment budget of the one before it, from `start`. */
  hops: Position[]
  /**
   * The whole gibsons the contact has been at, oldest first, at most
   * RIDE_TRAIL_MAX (thinned by half past it): what its hops are pulled along
   * when contact ends (endRide; lib/walkAnchor.ts anchorPath), so none goes
   * through a still wall the ride carried you round.
   */
  trail: Position[]
  /** Where the contact's hop starts: the boarding spot, or the last waypoint. */
  anchor: Position
  /** The last whole gibson of the contact, which the hop from `anchor` could afford. */
  last: Position
  /**
   * When a still face over you held a rise (Unix seconds), or null: the
   * body waits where it is, publishing nothing, while the object goes on
   * through you, and is carried again when the object comes back under it;
   * after one cycle of its slowest motion without it (HELD_WAIT_MAX_S at
   * most), contact ends there.
   */
  held: number | null
  /** The body: `start` plus these cyberspace gibsons, floats. */
  q: [number, number, number]
  /** The body's speed, cyberspace gibsons a second: a push's, or a slide's down a tilt. */
  v: [number, number, number]
  /** `item`'s walls at the last frame (walkWalls carMatrix): what this frame's carry is measured from. */
  mat: Float64Array
  /** How far over the face under it the body's middle rides, gibsons: as far as it stood when contact began (BODY_STAND at most). */
  stand: number
  /** The world clock at the last frame, Unix seconds. */
  t: number
  /** Seconds in the air while still in contact: a shove's coast (SHOVE_AIR_S at most). */
  air: number
  /** When a moving face last pushed the body (Unix seconds), or -Infinity: a body a face keeps pushing has not come to rest. */
  pushed: number
  /** Whether `mat` is the object's walls at the last frame: false until they are built (nothing is carried before). */
  matOk: boolean
  /** The eye's lag behind the body after a step (cyberspace gibsons), easing to nothing (STEP_EASE_S): a step on a moving object is drawn as a step, not a jump. */
  lag: [number, number, number]
  /** The last whole gibson (from `start`) the body could reach without crossing a still face (bodyCell): where contact ends when it can reach none nearer. */
  cell: [number, number, number]
  /** A face of `item` the body is stuck to at its side (Stick), or null: standing on it (`on`), or free after a release. */
  stick: Stick | null
}

/**
 * The body stuck to the point of a moving object's face it touched at its
 * side (a bar sweeping into it, a wall of it pushing it, or the walker
 * walking into it; arkinox, 2026-12-14: "i should make contact and not
 * publish any events until I leave contact; my avatar should basically be
 * stuck to the point it touched until gravity would make me lose contact, I
 * move away, or the motion causes the shard to lose contact with me").
 * Every frame the body is put where that point of the object, carried
 * rigidly from where the object stood when contact began, puts it (carMove
 * from `mat`): never pushed again, never touching it anew. Released
 * (stuckFrame) when:
 *
 * | What | How it is told |
 * |---|---|
 * | gravity takes the body off it | nothing under the body holds it up (no floor within its riding height and BODY_GLUE): a face at the side never holds a walker up |
 * | you move away | the walk pushed with any part away from the face (a push into it is held by it; a jump leaves it, as off any floor) |
 * | the object's motion takes the face off you | the touched point moves away from the body along the face's normal (STICK_LEAVE_SPEED) |
 * | still geometry is in the way | the carry is held by a still wall, floor or ceiling: the body stays at it and the object goes on through (passedThrough) |
 *
 * Released, the body goes on at the speed it was carried, by the ride's own
 * physics (friction on a floor, a fall in the air), and contact ends when it
 * comes to rest or falls: one hop for the whole contact (endRide).
 */
interface Stick {
  /** The object's walls when the body stuck to it (carMatrix). */
  mat: Float64Array
  /** The body then: `start` plus these gibsons. */
  q: [number, number, number]
  /** The face's normal then, toward the body, cyberspace axes, level (across up). */
  n: [number, number, number]
  /** The point of the face the body touched, then. */
  at: [number, number, number]
  /** Where that point was at the last frame, and the normal now: what the face is doing (stuckFrame) and which way a step leaves it (rideStep). */
  atWas: [number, number, number]
  nNow: [number, number, number]
  /** How fast the face comes on toward the body along nNow at the last frame, gibsons a second (none if it goes from it). */
  follows: number
}

/** How fast the touched point must move away from the body, along its face's normal, for the face to have left it (gibsons a second): a face turning past the body at a standstill holds it no longer. */
export const STICK_LEAVE_SPEED = 0.05
/** How near the body's line, across up, a moving face is touching the walker (gibsons): nearer than fluid WALK stops a walker short of a face (FLUID_FACE_GAP and the walker's half-width), so walking up to a face at rest is no contact, and a face coming any nearer is. */
export const TOUCH_REACH = 0.2
/** The steepest a moving floor under the body may tilt and still hold it where it stands, degrees (arkinox: stuck "until gravity would make me lose contact"): steeper, it slides off (SLIDE_ANGLE holds a still floor). */
export const STICK_TILT_MAX = 35

let ride: Ride | null = null

/**
 * The moving object whose face last went on through the walker, pressed
 * against a still wall (bodyPushed), or null. Until the body is clear of its
 * bounds again (PASSED_CLEAR) it neither pushes the body nor holds it: the
 * walker is inside it, and its far face going back past the walker, or the
 * inside of its floor, never drags the walker back with it (DECK-0003
 * §1.14: motion never shuts a walker in). Kept past the end of contact, so
 * a walker left inside it is not taken up again as it pulls back.
 */
let passedThrough: WallItem | null = null
/** How far clear of a passed-through object's bounds, gibsons, the body must be for it to push and hold the body again: a gibson, the body's height. */
const PASSED_CLEAR = 1

/**
 * The longest a ride held under a ceiling waits for its object to come back,
 * seconds, however slow its cycle: past it, contact ends where you are.
 */
export const HELD_WAIT_MAX_S = 20

/** How far over the face under it the body's middle rides, gibsons: a walker stands a gibson over its floor. */
export const BODY_STAND = 1
/** How far from the body, gibsons, a frame of it looks for walls it could meet (walkWalls bodyItems): its height, its riding height and a gibson to spare, besides its speed. */
const BODY_REACH = 4
/** How far short of a face the body stops, gibsons: it is never moved onto a face, so the next frame knows which side it is on. */
export const BODY_SKIN = 0.02
/** How far under the body's riding height the face under it may drop in a frame and still carry it (it is followed down): beyond, the body is in the air. */
export const BODY_GLUE = 0.6
/** The longest frame the body is moved by at once, seconds: a stalled tab does not throw it. A longer gap's carry is taken in steps this long (CATCH_UP_MAX_S). */
const BODY_MAX_DT = 0.1
/**
 * The longest gap between two frames, seconds, whose carry the ride catches
 * up on: the object's walls are put where they stood at each BODY_MAX_DT of
 * the gap (walkWalls carMatrixAt) and the body is carried step by step, each
 * step held by the still walls on its way. Past it (a tab put to sleep, a
 * phone locked) the path is not replayed, which would be a guess at a path
 * nobody saw: the point under the feet goes straight to where the object
 * has taken it by its whole move (sleepCarry), so the body is where it was
 * on the object, never inside it; held short of that by a still wall, it
 * stays where it was, set on the object's top if the object rose into it.
 */
const CATCH_UP_MAX_S = 1
/** Below this speed across up, gibsons a second, a body on a still floor has come to rest: contact ends. */
export const BODY_REST_SPEED = 0.4
/** A body in the air coasts on, still in contact, while faster than this across up (gibsons a second)... */
export const SHOVE_COAST_SPEED = 1
/** ...and for at most this long, seconds; then contact ends and it falls. */
export const SHOVE_AIR_S = 0.5
/** How fast friction takes a body's speed away on a floor: e-folding time, seconds. */
export const BODY_FRICTION_S = 0.35
/** And in the air. */
const BODY_DRAG_S = 2
/** A push gives the body the face's own speed times this, so it comes away from the face that pushed it. */
export const PUSH_GAIN = 1.6
/** The fastest a push sends a body, gibsons a second. */
export const PUSH_MAX_SPEED = 16
/** A floor tilted more than this, degrees, slides the body down it (friction holds it below). */
export const SLIDE_ANGLE = 8

/** A face that pushed the body this recently, seconds, keeps contact going though the body is slow: a slow steady pusher makes one contact, not one a frame. */
export const PUSH_GRACE_S = 0.4
/** How fast the eye catches up a step taken on a moving object: e-folding time, seconds. */
const STEP_EASE_S = 0.06

/** The clock the ride and WALK's moving walls read, Unix seconds: the world clock (lib/worldClock.ts). Tests stand in their own. */
export const rideClock = { now: (): number => worldNow() }

/** The ride under way, for tests and the DEV handle: read only. */
export function rideState(): Readonly<Ride> | null {
  return ride
}

/** Where the walker is for the next step: riding, the cursor (the ride moves it); else the end of the walk. */
function walkFrom(): Position {
  const cs = useCyberspace.getState()
  if (ride) return cs.cursor
  const { open, queue } = useWalk.getState()
  return open?.end ?? queue[queue.length - 1] ?? cs.position
}

/** The moving object you stand on at `at` (gravity `g`): the face under you is its; null for a still floor or none. */
function standingOnMoving(at: Position, items: readonly WallItem[], g: AxisDirection): WallItem | null {
  const under = stepLimit(at, g.axis, g.dir, 1n, items, g, passedThrough)
  return under.reach === 0n && under.by !== null && movesWalkers(under.by) ? under.by : null
}

const AXIS_I: Record<AxisName, 0 | 1 | 2> = { x: 0, y: 1, z: 2 }

/** The walker's up as a cyberspace vector (against gravity `g`). */
function upVec(g: AxisDirection): [number, number, number] {
  const u: [number, number, number] = [0, 0, 0]
  u[AXIS_I[g.axis]] = -g.dir
  return u
}

/** The face under the body (r.q) along `g`, within its riding height and BODY_GLUE: how far under the body, its normal, and whose. Null for none so near. */
function bodyGround(r: Ride, items: readonly WallItem[], g: AxisDirection, skip: WallSkip = passedThrough, lift = 0.05): { dist: number; n: [number, number, number]; by: WallItem } | null {
  const u = upVec(g)
  // From a hair over the body (`lift`), so a face the body is exactly on is under it.
  const from = [r.q[0] + u[0] * lift, r.q[1] + u[1] * lift, r.q[2] + u[2] * lift]
  const len = r.stand + BODY_GLUE + lift
  const h = bodySweep(r.start, from, [-u[0] * len, -u[1] * len, -u[2] * len], items, skip)
  if (!h) return null
  return { dist: h.s * len - lift, n: h.n, by: h.by }
}

/**
 * The face under the body (bodyGround), but never another moving object's
 * part up in its legs (a ring's rim swept in at the waist, which pushes it):
 * under that, it stands on what is under its knees. The object it stands on
 * is its ground at any height (a car rising into it under a ceiling holds
 * it there, as before), and so is a still face.
 */
function kneeGround(r: Ride, items: readonly WallItem[], g: AxisDirection): ReturnType<typeof bodyGround> {
  const h = bodyGround(r, items, g)
  if (!h || h.dist >= r.stand - BODY_KNEE || !movesWalkers(h.by) || (r.on && h.by.key === r.item.key)) return h
  return bodyGround(r, items, g, passedThrough, -Math.max(0, r.stand - BODY_KNEE))
}

/** The top of the body over its middle, gibsons: a still face over it holds it there (the walker fills its gibson and the one under it, as a step does). */
export const BODY_HEAD = 0.95
/** The lowest point of the body asked against walls, over its feet, gibsons: a lip lower than this is stepped over. */
const BODY_KNEE = 0.3

/** Where along up, from the body's middle, the body is asked against walls (bodyPoints): knee to head, never more than half a gibson apart, so no bar or ledge slips between them. */
function bodyPoints(r: Ride): number[] {
  const knee = Math.min(0, -r.stand + BODY_KNEE)
  return knee < 0 ? [knee, knee / 2, 0, BODY_HEAD / 2, BODY_HEAD] : [0, BODY_HEAD / 2, BODY_HEAD]
}

/** The first face the body meets moved by `d`: the earliest over its points from knee to head (bodyPoints). */
function sweepBody(r: Ride, d: readonly number[], items: readonly WallItem[], skip: WallSkip): ReturnType<typeof bodySweep> {
  const u = upVec(down)
  let best: ReturnType<typeof bodySweep> = null
  for (const k of bodyPoints(r)) {
    const h = bodySweep(r.start, [r.q[0] + u[0] * k, r.q[1] + u[1] * k, r.q[2] + u[2] * k], d, items, skip ?? passedThrough)
    if (h && (best === null || h.s < best.s)) best = h
  }
  return best
}

/**
 * The moving faces that swept across the body this frame (walkWalls
 * pushesAt), over its points from knee to head: the furthest push of each.
 * `q0` is where the body was when the frame began (before it was carried),
 * so a face that moved with the body, as the one it stands on did, never
 * counts as sweeping across it.
 */
function bodyPushes(r: Ride, at: Position, q0: readonly number[], items: readonly WallItem[], t: number, skip: WallItem | null): Push[] {
  const u = upVec(down)
  // The furthest push of each object, in the reused list (a frame of contact asks this every frame).
  const out = pushBest
  out.length = 0
  const take = (list: Push[]): void => {
    for (const p of list) {
      if (passedThrough !== null && p.by.key === passedThrough.key) continue
      const n = out.findIndex((w) => w.by.key === p.by.key)
      if (n < 0) out.push(p)
      else if (Math.hypot(p.d[0], p.d[1], p.d[2]) > Math.hypot(out[n].d[0], out[n].d[1], out[n].d[2])) out[n] = p
    }
    list.length = 0
  }
  for (const k of bodyPoints(r)) {
    for (let c = 0; c < 3; c++) { pushFrom[c] = q0[c] + u[c] * k; pushTo[c] = r.q[c] + u[c] * k }
    take(pushesAt(at, pushFrom, pushTo, items, t, skip, null, pushFound))
  }
  // And the whole body, from just over its feet to its head, down its middle and round its sides (the footprint the walker is drawn standing
  // on, store/walkWalls.ts FOOT_RADIUS): a part thinner than the points' spacing (a thin bar at the knees, a ring's rim over the head), or one
  // that comes in at its side, pushes it too, never passing through its legs or drawn under its feet.
  const lo = -r.stand + BODY_FOOT
  const ui = u[0] !== 0 ? 0 : u[1] !== 0 ? 1 : 2
  const a = (ui + 1) % 3, b = (ui + 2) % 3
  pushSpan.u = u
  pushSpan.len = BODY_HEAD - lo
  for (const [da, db] of BODY_SIDES) {
    for (let c = 0; c < 3; c++) {
      const o = c === a ? da : c === b ? db : 0
      pushFrom[c] = q0[c] + o + u[c] * lo
      pushTo[c] = r.q[c] + o + u[c] * lo
    }
    take(pushesAt(at, pushFrom, pushTo, items, t, skip, pushSpan, pushFound))
  }
  return out
}

/** Working space for bodyPushes, reused: the furthest push of each object (what it returns, good until it is asked again), what one line found, the line's two ends, and the body along up. */
const pushBest: Push[] = []
const pushFound: Push[] = []
const pushFrom = [0, 0, 0], pushTo = [0, 0, 0]
const pushSpan: { u: readonly number[]; len: number } = { u: [0, 1, 0], len: 1 }

/** How far over the feet the body begins for a push (bodyPushes), gibsons: just clear of the floor it stands on. */
const BODY_FOOT = 0.05
/** How far round its middle the body's sides are asked for a push (bodyPushes), gibsons: just inside the footprint it is drawn standing on (FOOT_RADIUS). */
const BODY_SIDE = 0.45
/** The body's lines for a push, across up: its middle, and eight round it at BODY_SIDE. */
const BODY_SIDES: ReadonlyArray<readonly [number, number]> = [[0, 0], ...Array.from({ length: 8 }, (_, n) => [BODY_SIDE * Math.cos((n * Math.PI) / 4), BODY_SIDE * Math.sin((n * Math.PI) / 4)] as const)]

/**
 * Move the body by `d` (cyberspace gibsons) among `items` without `skip`,
 * stopping short of a face (bodyStop), then sliding once along it with what
 * is left; the speed into the face is taken away. The share of `d` it went.
 */
function moveBody(r: Ride, d: readonly number[], items: readonly WallItem[], skip: WallSkip): number {
  const len = Math.hypot(d[0], d[1], d[2])
  if (!(len > 1e-9)) return 1
  let rest: number[] = [d[0], d[1], d[2]]
  let went = 0
  for (let pass = 0; pass < 2; pass++) {
    const l = Math.hypot(rest[0], rest[1], rest[2])
    if (!(l > 1e-9)) break
    const h = bodyStop(r, rest, l, items, skip)
    const s = h ? h.s : 1
    for (let k = 0; k < 3; k++) r.q[k] += rest[k] * s
    if (pass === 0) went = s
    if (!h) break
    // Along the face with what is left, and no speed into it (the way the move went into it).
    const n = h.n
    const toward = rest[0] * n[0] + rest[1] * n[1] + rest[2] * n[2]
    const left = [rest[0] * (1 - s), rest[1] * (1 - s), rest[2] * (1 - s)]
    const into = left[0] * n[0] + left[1] * n[1] + left[2] * n[2]
    rest = [left[0] - n[0] * into, left[1] - n[1] * into, left[2] - n[2] * into]
    const vin = r.v[0] * n[0] + r.v[1] * n[1] + r.v[2] * n[2]
    if (vin * toward > 0) for (let k = 0; k < 3; k++) r.v[k] -= n[k] * vin
  }
  return went
}

/** How far past a move's end bodyStop looks for a still face, gibsons: twice what it keeps from one square on, so many short moves never creep up to it. */
const STOP_AHEAD = 2 * (BODY_SKIN + WALKER_HALF_WIDTH)
/** Working space for bodyStop: the move, reaching STOP_AHEAD further. */
const stopWay = [0, 0, 0]

/**
 * Where the body moved by `d` (`l` gibsons long) among `items` without
 * `skip` stops: the share of `d` it goes, and the face it stops at. A moving
 * face stops it BODY_SKIN short; a still one a walker's half-width across up
 * short as well (WALKER_HALF_WIDTH, the width step WALK gives a walker), so
 * a body pressed against a still wall is never on its face and the whole
 * gibson it rounds to is on its own side (bodyCell). Both are measured along
 * the face's normal, however slant the move meets it, and the move looks
 * STOP_AHEAD past its end so a still face just past it holds it too. Null
 * when nothing stops it.
 */
function bodyStop(r: Ride, d: readonly number[], l: number, items: readonly WallItem[], skip: WallSkip): { s: number; n: [number, number, number] } | null {
  const ext = (l + STOP_AHEAD) / l
  for (let k = 0; k < 3; k++) stopWay[k] = d[k] * ext
  const u = upVec(down)
  const share = (h: NonNullable<ReturnType<typeof bodySweep>>): number => {
    const cos = Math.max(0.05, Math.abs(d[0] * h.n[0] + d[1] * h.n[1] + d[2] * h.n[2]) / l)
    const nu = h.n[0] * u[0] + h.n[1] * u[1] + h.n[2] * u[2]
    const short = movesWalkers(h.by) ? BODY_SKIN : BODY_SKIN + WALKER_HALF_WIDTH * Math.sqrt(Math.max(0, 1 - nu * nu))
    return Math.max(0, (h.s * l * ext - short / cos) / l)
  }
  const h = sweepBody(r, stopWay, items, skip)
  if (!h) return null
  const s = share(h)
  if (s < 1) return { s, n: h.n }
  // The first face is a moving one past the move's end: a still one behind it, within STOP_AHEAD, still holds the body.
  if (!movesWalkers(h.by)) return null
  const still = sweepBody(r, stopWay, items, 'moving')
  if (!still) return null
  const ss = share(still)
  return ss < 1 ? { s: ss, n: still.n } : null
}

/** A turn (3x3, cyberspace axes, row-major) about the walker's up `u`: its angle, radians, by where it takes the next axis across up. */
function yawOf(turn: readonly number[], u: readonly number[]): number {
  const ui = u[0] !== 0 ? 0 : u[1] !== 0 ? 1 : 2
  const h = [0, 0, 0]
  h[(ui + 1) % 3] = 1
  const t = [turn[0] * h[0] + turn[1] * h[1] + turn[2] * h[2], turn[3] * h[0] + turn[4] * h[1] + turn[5] * h[2], turn[6] * h[0] + turn[7] * h[1] + turn[8] * h[2]]
  const along = t[0] * u[0] + t[1] * u[1] + t[2] * u[2]
  for (let k = 0; k < 3; k++) t[k] -= u[k] * along
  const cx = h[1] * t[2] - h[2] * t[1], cy = h[2] * t[0] - h[0] * t[2], cz = h[0] * t[1] - h[1] * t[0]
  return Math.atan2(cx * u[0] + cy * u[1] + cz * u[2], h[0] * t[0] + h[1] * t[1] + h[2] * t[2])
}

/** The 26 whole gibsons round one, for bodyCell. */
const CELL_ROUND: ReadonlyArray<readonly [number, number, number]> = (() => {
  const out: Array<[number, number, number]> = []
  for (const x of [-1, 0, 1]) for (const y of [-1, 0, 1]) for (const z of [-1, 0, 1]) if (x !== 0 || y !== 0 || z !== 0) out.push([x, y, z])
  return out
})()
/** Working space for bodyCell: the way from the body to a gibson's middle. */
const cellWay = [0, 0, 0]

/**
 * The cursor for the body, and the gibson contact ends on (keepBody, leave):
 * the whole gibson nearest the body that it can reach without crossing a
 * still face, its middle on the body's own side of every still wall. The
 * nearest by rounding first; pressed against a still wall, rounding can pick
 * a gibson whose middle is inside it, so then the nearest of the 26 round it
 * that the body reaches; and with none, the last one it could (Ride `cell`),
 * the boarding spot at first. Moving faces are not asked: they pass through
 * a walker (DECK-0003 §1.14).
 */
function bodyCell(r: Ride): Position {
  const cs = useCyberspace.getState()
  const items = bodyItems(wallItemsAt(cs.plane, cs.cursor), r.start, r.q, 3)
  const reaches = (x: number, y: number, z: number): boolean => {
    cellWay[0] = x - r.q[0]; cellWay[1] = y - r.q[1]; cellWay[2] = z - r.q[2]
    return bodySweep(r.start, r.q, cellWay, items, 'moving') === null
  }
  const cx = Math.round(r.q[0]), cy = Math.round(r.q[1]), cz = Math.round(r.q[2])
  let best: [number, number, number] | null = reaches(cx, cy, cz) ? [cx, cy, cz] : null
  if (!best) {
    let near = Infinity
    for (const [ox, oy, oz] of CELL_ROUND) {
      const x = cx + ox, y = cy + oy, z = cz + oz
      const dd = (x - r.q[0]) ** 2 + (y - r.q[1]) ** 2 + (z - r.q[2]) ** 2
      if (dd < near && reaches(x, y, z)) { near = dd; best = [x, y, z] }
    }
  }
  if (best) { r.cell[0] = best[0]; r.cell[1] = best[1]; r.cell[2] = best[2] }
  return { x: r.start.x + BigInt(r.cell[0]), y: r.start.y + BigInt(r.cell[1]), z: r.start.z + BigInt(r.cell[2]) }
}

/** The eye's share of the body (lib/walkEye.ts walkRide): where its feet are from the middle of its gibson. */
function drawBody(r: Ride | null): void {
  if (!r) { walkRide.active = false; walkRide.x = 0; walkRide.y = 0; walkRide.z = 0; return }
  // The feet, as the step WALK draws a walker (its origin on the floor under it), plus the eye's lag after a step.
  const u = upVec(down)
  walkRide.active = true
  walkRide.x = r.q[0] - Math.round(r.q[0]) - u[0] * r.stand + r.lag[0]
  walkRide.y = r.q[1] - Math.round(r.q[1]) - u[1] * r.stand + r.lag[1]
  walkRide.z = r.q[2] - Math.round(r.q[2]) - u[2] * r.stand + r.lag[2]
}

/** Contact with `item`: the segment that brought you closes at `at`, and the ride begins there; `on` when you stand on it, not pushed by it. */
function board(item: WallItem, at: Position, on = true): Ride {
  clearSettle()
  const hadOpen = useWalk.getState().open !== null
  if (hadOpen) closeOpen()
  const mat = new Float64Array(16)
  const matOk = carMatrix(item, mat)
  const r: Ride = { item, on, start: { ...at }, hops: [], trail: [], anchor: { ...at }, last: { ...at }, held: null, q: [0, 0, 0], v: [0, 0, 0], mat, stand: BODY_STAND, t: wallClock.t, air: 0, pushed: -Infinity, matOk, lag: [0, 0, 0], cell: [0, 0, 0], stick: null }
  // It rides as high over the face under it as it stands now: a gibson over a floor at a shard's centre origin, half a gibson at a corner origin (BODY_STAND at most).
  // Boarded with that face already up in its body (it came up under you), it rides a gibson over it, put on top of it at once.
  const items = wallItemsAt(useCyberspace.getState().plane, at)
  // Pushed into contact, the face that pushed is not the one it stands on: it is measured over what is under it besides (a thin bar at the knees never sets how high it rides).
  const under = bodyGround(r, items, down, on ? passedThrough : item, BODY_HEAD)
  if (under && under.dist >= BODY_KNEE && under.dist <= BODY_STAND) r.stand = under.dist
  else if (on && under && under.dist < BODY_KNEE && movesWalkers(under.by)) {
    // Its riding height over that face, a gibson: up by what the face is short of it (never down onto the face itself, its feet a gibson
    // inside the object: a top just under the gibson's middle, a block to the waist, is stood on as fluid WALK draws the walker on it).
    const u = upVec(down)
    const by = r.stand - under.dist
    for (let k = 0; k < 3; k++) r.q[k] += u[k] * by
  }
  ride = r
  drawBody(r)
  useWalk.setState({ riding: true })
  useCyberspace.setState({ cursor: { ...at } })
  if (hadOpen) pump()
  return r
}

/** The most whole gibsons a ride keeps for its hops (Ride `trail`): past it, every other one goes. */
const RIDE_TRAIL_MAX = 256

/**
 * The ride moved you to `to`, still in contact. Past the segment budget, the
 * last affordable point is held as a waypoint (published only when contact
 * ends, endRide). Back within reach of an earlier waypoint, or of the
 * boarding spot, the ones after it are forgotten: an elevator ridden up and
 * down, or a turntable ridden round, holds none for long.
 */
function carried(r: Ride, to: Position, plane: number): void {
  if (samePosition(to, r.last)) return
  r.trail.push({ ...to })
  if (r.trail.length > RIDE_TRAIL_MAX) r.trail = r.trail.filter((_, n) => n % 2 === 1 || n === r.trail.length - 1)
  for (let n = 0; n < r.hops.length; n++) {
    const from = n === 0 ? r.start : r.hops[n - 1]
    if (!segmentAffordable(from, to, plane)) continue
    r.hops.length = n
    r.anchor = { ...from }
    r.last = { ...from }
    break
  }
  if (!segmentAffordable(r.anchor, to, plane) && !samePosition(r.last, r.anchor)) {
    r.hops.push({ ...r.last })
    r.anchor = { ...r.last }
  }
  r.last = { ...to }
  if (ride === r && useWalk.getState().rideHops !== r.hops.length) useWalk.setState({ rideHops: r.hops.length })
}

/**
 * Contact ends at `final`: the ride's waypoints, then one hop to `final`
 * from the last of them (or the boarding spot), queued after anything
 * already queued, and proved now, in the background (pump). None when it
 * ends where it began.
 */
function endRide(final: Position): void {
  const r = ride
  if (!r) return
  ride = null
  drawBody(null)
  useWalk.setState({ riding: false, rideHops: 0 })
  const plane = useCyberspace.getState().plane
  carried(r, final, plane)
  // Movement anchoring (lib/walkAnchor.ts anchorPath): along the gibsons the contact was at, each hop as far as one
  // straight hop reaches affordably and clear of every still wall (DECK-0003 §1.12, D3; the moving objects that carried
  // you are left out, as stepLimit's skip leaves them), so a ride round a wall is never published through it.
  const items = wallItemsAt(plane, r.start)
  const clear: Clear = (a, b) => segmentAffordable(a, b, plane) && sightLine(a, b, items, 'moving') === null
  const hops = anchorPath(r.start, r.trail, clear, down.axis)
  if (hops.length > 0) {
    const next = [...useWalk.getState().queue, ...hops]
    useWalk.setState({ queue: next, behind: next.length })
  }
  useCyberspace.setState({ cursor: { ...final } })
  pump()
}

/** Forget a ride: it has made nothing (STOP, leaving WALK, a new WALK). */
function dropRide(): void {
  ride = null
  passedThrough = null
  drawBody(null)
  if (useWalk.getState().riding || useWalk.getState().rideHops !== 0) useWalk.setState({ riding: false, rideHops: 0 })
}

/**
 * STOP mid-ride (arkinox, 2026-12-02): the ride is cancelled. Nothing of it
 * is published, its waypoints included, and you are back on the boarding
 * spot, the end of what the walk has queued (walkFrom). The steps that
 * brought you there stay queued and land. False when there was no ride.
 */
function cancelRide(): boolean {
  if (!ride) return false
  // A press waiting for walls on their way is never made from the boarding spot.
  forgetWaitingMove()
  clearSettle()
  // Whatever is held stops walking too, as for any STOP (review of #651).
  holdReleaseAll()
  dropRide()
  useCyberspace.setState({ cursor: { ...walkFrom() } })
  return true
}

/**
 * A step (a press, or a fluid crossing) taken while in contact, to `next`
 * (a whole gibson from the cursor): the body moves by the same whole gibsons,
 * keeping where it is within its gibson. Onto a moving object still, contact
 * goes on with nothing published (onto another moving object too: contact
 * never broke); off it, contact ends there.
 */
function rideStep(next: Position, items: readonly WallItem[]): boolean {
  const r = ride
  if (!r) return false
  const cs = useCyberspace.getState()
  const u = upVec(down)
  const was = [r.q[0], r.q[1], r.q[2]]
  // The step as planned, gibson to gibson (planWalkMove): taken from where the body is in its gibson, not from its middle, so a step against a
  // carry (running against a turning cylinder) gains a whole gibson on it.
  const cur = cs.cursor
  const step = [Number(next.x - cur.x), Number(next.y - cur.y), Number(next.z - cur.z)]
  const rise = step[0] * u[0] + step[1] * u[1] + step[2] * u[2]
  // Stuck to a face at its side (Stick): held by it while the walk pushes into it, unless the step climbs it (the step as planned goes up onto
  // a riser's top: a raised platform's); let go when the walk pushes with any part away from it. Asked of the push (levelWish), as stuckFrame asks it,
  // never of the step: fluid WALK crosses a gibson an axis at a time, and on a face at a slant one axis's step goes along it or off it while
  // the push still goes into it.
  let kept = false
  const stickWas = r.stick
  if (r.stick && !r.on) {
    const n = r.stick.nNow
    const w = levelWish(down)
    const into = w ? w[0] * n[0] + w[1] * n[1] + w[2] * n[2] < 0 || walksInto(r, r.item, w, items, u) : step[0] * n[0] + step[1] * n[1] + step[2] * n[2] < 0
    // The climb goes ahead only onto a riser (the face reaches down to the feet, lipAt): never up over a bar with room under it.
    // Asked the way the face was met and the way the walk goes into it: a face that pushed the body is stuck to by the way it moved, which
    // on a turning corner is along the face, not into it.
    if (into && !(rise > 0 && (lipAt(r, r.start, [-n[0], -n[1], -n[2]], r.item, items, u) || (w !== null && lipAt(r, r.start, unitOf(w), r.item, items, u))))) return false
    // A walk along the face that it keeps up with (keptBy): the step goes, but never off contact (below), which would only be met again.
    kept = w !== null && rise <= 0 && keptBy(r, r.stick, w, r.item, items, u)
    r.stick = null
  }
  const across = [step[0] - u[0] * rise, step[1] - u[1] * rise, step[2] - u[2] * rise]
  // Over what is in the way as a step climbs (up to a gibson over the planned rise, never through a ceiling), across, then down onto what is
  // under it, as far as a step settles (STEP_DOWN_MAX): a lower or higher part of the same object, at whatever height, is still the object.
  const lift = Math.max(0, rise) + 1
  // The walls asked here were built for the step's plan (planWalkMove waited for them): nothing waits again.
  takeWallWait()
  const up = moveBody(r, [u[0] * lift, u[1] * lift, u[2] * lift], items, null) * lift
  // Held on its way across (a moving bar in the way, at any height the step goes over): the step is held, as by a wall, never taken through.
  // Across the top of what it stands on, that top is no wall: a ride low on a top under its gibson's middle has its knees in it.
  if (moveBody(r, across, items, r.on ? r.item : null) < 1 - 1e-6) {
    for (let k = 0; k < 3; k++) r.q[k] = was[k]
    return false
  }
  const reach = up + Number(STEP_DOWN_MAX) + r.stand + BODY_GLUE
  const h = bodySweep(r.start, [r.q[0], r.q[1], r.q[2]], [-u[0] * reach, -u[1] * reach, -u[2] * reach], items, passedThrough)
  takeWallWait()
  if (!h || !movesWalkers(h.by)) {
    // Off it (onto a still floor, or over nothing): contact ends where the step goes, as any step there would. A level step along the still
    // floor that leaves the body beside the object it touched (besideMover) keeps contact: the walk moves the body there, and contact ends
    // once it is clear, one hop for the whole of it, never a hop and a new contact each step along the object.
    for (let k = 0; k < 3; k++) r.q[k] = was[k]
    if (rise === 0 && !r.on) {
      moveBody(r, across, items, null)
      if (besideMover(r, items, down)) {
        for (let k = 0; k < 3; k++) r.lag[k] += was[k] - r.q[k]
        r.held = null
        const cell = bodyCell(r)
        carried(r, cell, cs.plane)
        drawBody(r)
        useCyberspace.setState({ cursor: cell })
        return true
      }
      for (let k = 0; k < 3; k++) r.q[k] = was[k]
    }
    if (kept) { r.stick = stickWas; return false }
    // Stepped off it: it does not catch the walker coming down off it again (tickRide's landing), a fresh contact each step off its edge.
    steppedOff = { key: r.item.key, t: wallClock.t }
    endRide(next)
    return true
  }
  const drop = h.s * reach - r.stand
  for (let k = 0; k < 3; k++) r.q[k] -= u[k] * drop
  // Never set down inside a moving part (a long frame's step into a corner swept over the body, its floor met from within): held there.
  if (stepInside(r, items, u)) {
    for (let k = 0; k < 3; k++) r.q[k] = was[k]
    return false
  }
  // The cursor moves the whole gibsons with it, so the eye keeps all of where the body was: it eases across, never pops a gibson.
  for (let k = 0; k < 3; k++) r.lag[k] += was[k] - r.q[k]
  onto(r, h.by)
  r.held = null
  const cell = bodyCell(r)
  carried(r, cell, cs.plane)
  drawBody(r)
  useCyberspace.setState({ cursor: cell })
  return true
}

/**
 * The body stands on `on` now (the face under it is its). The same object
 * by key, a fresh copy from a refresh of the world's shards included,
 * carries on as it was; another moving object carries it from where its
 * walls are now.
 */
function onto(r: Ride, on: WallItem): void {
  if (on.key !== r.item.key || !r.on) carMatrix(on, r.mat)
  r.item = on
  r.on = true
}

/** The least a face's sweep across the body must move for a still wall that holds the body against it to let it through (bodyPushed), gibsons. */
const PASS_MIN = 0.05

/**
 * A body a push left inside a moving part (a corner swept across it in a long frame carries it along the corner's way, never out of the
 * solid): set just clear of it, where touchingMover finds the way out, and stuck to it there.
 */
function clearOf(r: Ride, items: readonly WallItem[], g: AxisDirection): void {
  const u = upVec(g)
  if (!stepInside(r, items, u)) return
  const out = touchingMover(r, r.start, items, g, null)
  if (!out) return
  moveBody(r, out.out, items, out.by)
  if (!r.on) stickTo(r, out.by, out.n)
}

/** How far the feet of a walker coming down a step go into a moving object's top under them before it lands on it (tickRide), gibsons. */
const LAND_SINK = 0.05

/**
 * The normal toward the body, across up, of `by`'s face that pushed the body the way `dir` (across up, a unit long): found back along the
 * push, from the knees to the head. A turning corner pushes along its face as much as out of it, so the way it pushed is no normal; the face
 * is. The way it pushed when no face is found.
 */
function faceNormal(r: Ride, by: WallItem, dir: readonly number[], items: readonly WallItem[], u: readonly number[]): number[] {
  const back = [-dir[0] * FACE_BACK, -dir[1] * FACE_BACK, -dir[2] * FACE_BACK]
  let best: ReturnType<typeof bodySweep> = null
  for (const k of bodyPoints(r)) {
    for (let n = 0; n < 3; n++) insideQ[n] = r.q[n] + u[n] * k
    const h = bodySweep(r.start, insideQ, back, items, null, by)
    if (h && (best === null || h.s < best.s)) best = h
  }
  if (!best) return [dir[0], dir[1], dir[2]]
  const along = best.n[0] * u[0] + best.n[1] * u[1] + best.n[2] * u[2]
  const n = [best.n[0] - u[0] * along, best.n[1] - u[1] * along, best.n[2] - u[2] * along]
  const l = Math.hypot(n[0], n[1], n[2])
  if (!(l > 1e-6)) return [dir[0], dir[1], dir[2]]
  const sign = n[0] * dir[0] + n[1] * dir[1] + n[2] * dir[2] < 0 ? -1 / l : 1 / l
  return [n[0] * sign, n[1] * sign, n[2] * sign]
}

/** Whether the walk `w` (across up) goes into `car` from the body: met within WALKS_INTO along it, from the knees to the head. */
function walksInto(r: Ride, car: WallItem, w: readonly number[], items: readonly WallItem[], u: readonly number[]): boolean {
  const l = Math.hypot(w[0], w[1], w[2])
  if (!(l > 1e-9)) return false
  const way = [(w[0] / l) * WALKS_INTO, (w[1] / l) * WALKS_INTO, (w[2] / l) * WALKS_INTO]
  for (const k of bodyPoints(r)) {
    for (let n = 0; n < 3; n++) insideQ[n] = r.q[n] + u[n] * k
    if (bodySweep(r.start, insideQ, way, items, null, car)) return true
  }
  return false
}

/** How far along the walk walksInto looks for the object the body is stuck to, gibsons: its skin and a hair. */
const WALKS_INTO = 0.15

/** How far back along a push faceNormal looks for the face that pushed, gibsons. */
const FACE_BACK = 0.6

/** The moving object the walker last stepped off (rideStep) and when, wall-clock seconds: tickRide's landing never takes it straight back on. */
let steppedOff: { key: string; t: number } | null = null
/** How long after stepping off a moving object a walker coming down is not landed back on it, seconds. */
const STEPPED_OFF_S = 0.5

/**
 * Whether the walker coming down at `qd` (from `at`) just stepped off `by` (rideStep, STEPPED_OFF_S ago at most) and its gibson's middle is
 * off it: then it is not landed back on it (tickRide), a new contact for each step off its edge. A gibson whose middle is still over it
 * (a top too narrow to step off whole) is landed on as before, never fallen through.
 */
function justOff(by: WallItem, at: Position, qd: readonly number[], items: readonly WallItem[], g: AxisDirection): boolean {
  if (steppedOff === null || steppedOff.key !== by.key || wallClock.t - steppedOff.t >= STEPPED_OFF_S) return false
  const u = upVec(g)
  const ui = AXIS_I[g.axis]
  const mid = [0, 0, 0]
  mid[ui] = qd[ui]
  const reach = BODY_STAND + BODY_GLUE + 0.5
  return bodySweep(at, mid, [-u[0] * reach, -u[1] * reach, -u[2] * reach], items, null, by) === null
}

/** Working space for stepInside: a height of the body. */
const insideQ = [0, 0, 0]

/** Whether the body (r.q) has a moving part's solid at its knees, middle or chest (movingEncloses): a step must not put it there. */
function stepInside(r: Ride, items: readonly WallItem[], u: readonly number[]): boolean {
  for (const k of [-r.stand + BODY_KNEE, 0, BODY_HEAD / 2]) {
    for (let n = 0; n < 3; n++) insideQ[n] = r.q[n] + u[n] * k
    if (movingEncloses(items, r.start, insideQ)) return true
  }
  return false
}

/** Working space for a frame of the body: the car's matrix now, before a step of the carry and after it (a long frame's), its carry, and its turn. */
const carNow = new Float64Array(16)
const carFrom = new Float64Array(16)
const carMid = new Float64Array(16)
const carryBy: [number, number, number] = [0, 0, 0]
const carTurn = [1, 0, 0, 0, 1, 0, 0, 0, 1]

/**
 * The pushes of this frame on the body (walkWalls pushesAt): it goes with
 * each face that swept into it, BODY_SKIN past where the face passed it,
 * never into a still wall (pressed against one, the face goes on through
 * it), and takes the face's speed across up, PUSH_GAIN of it. A face that
 * lifts it is one it now stands on. True when anything pushed it.
 */
function bodyPushed(r: Ride, pushes: readonly Push[], items: readonly WallItem[], g: AxisDirection): boolean {
  const u = upVec(g)
  let any = false
  for (const p of pushes) {
    const len = Math.hypot(p.d[0], p.d[1], p.d[2])
    if (!(len > 0)) continue
    const want = [p.d[0] + (p.d[0] / len) * BODY_SKIN, p.d[1] + (p.d[1] / len) * BODY_SKIN, p.d[2] + (p.d[2] / len) * BODY_SKIN]
    if (!drives(p, u)) continue
    const went = moveBody(r, want, items, p.by)
    // Pressed against a still wall: the face goes on through the body (DECK-0003 §1.14: motion never shuts a walker in), and the object neither
    // pushes nor holds it until it is clear of it again (passedThrough).
    // A sweep of a hair (a slow turn near its pivot) is no press: held by the floor's skin it is nothing, never a reason to let the object
    // through the walker.
    if (went < 0.5) { if (len > PASS_MIN) passedThrough = p.by; continue }
    any = true
    const rise = p.d[0] * u[0] + p.d[1] * u[1] + p.d[2] * u[2]
    // Its speed across up, as a push's momentum.
    const vx = (p.d[0] - u[0] * rise) / p.dt, vy = (p.d[1] - u[1] * rise) / p.dt, vz = (p.d[2] - u[2] * rise) / p.dt
    const sp = Math.hypot(vx, vy, vz)
    if (sp > 0) {
      const k = Math.min(PUSH_GAIN, PUSH_MAX_SPEED / sp)
      const cur = Math.hypot(r.v[0], r.v[1], r.v[2])
      if (sp * k > cur) { r.v[0] = vx * k; r.v[1] = vy * k; r.v[2] = vz * k }
    }
    if (rise > 0 && rise > len * 0.5) { r.item = p.by; r.on = true; r.stick = null; carMatrix(p.by, r.mat) }
    else if (!r.on) {
      r.item = p.by
      carMatrix(p.by, r.mat)
      // Touched at its side: stuck to the point it touched from now on (Stick), the face's normal the way it pushed, across up.
      const nx = p.d[0] - u[0] * rise, ny = p.d[1] - u[1] * rise, nz = p.d[2] - u[2] * rise
      const nl = Math.hypot(nx, ny, nz)
      if (nl > 1e-9) stickTo(r, p.by, faceNormal(r, p.by, [nx / nl, ny / nl, nz / nl], items, u))
    }
  }
  if (any) clearOf(r, items, g)
  return any
}

/**
 * Whether push `p` moves the body: a face coming down onto it from over it
 * (mostly against up `u`) goes on through it instead, never driving a walker
 * down (an elevator coming back down takes you on its top).
 */
function drives(p: Push, u: readonly number[]): boolean {
  const len = Math.hypot(p.d[0], p.d[1], p.d[2])
  return len > 0 && p.d[0] * u[0] + p.d[1] * u[1] + p.d[2] * u[2] >= -0.7 * len
}

/**
 * One frame of the ride, at `t` Unix seconds (the world clock, the scene's
 * own reading of it: scene/Scene.tsx Rig). Every moving shard near the
 * walker has its walls put where the scene draws it now (walkWalls
 * setWallTime), so a step, a fall and a ride in this frame all meet them
 * there; then, in contact, the body is carried, pushed, slid and kept on the
 * face under it (the ride, above); and not in contact, a walker on a moving
 * object, or swept by one, comes into contact. Called by the rig before
 * fluid WALK and the fall take their frames. True while in contact.
 */
export function tickRide(t: number = rideClock.now()): boolean {
  const cs = useCyberspace.getState()
  // Outside WALK nothing of this is asked: no moving walls are moved, every frame.
  if (!cs.walking) return ride !== null
  // The broad phase round the walker where it is: in a fall, the point it has fallen to, never the gibson it fell from (a moving floor it
  // falls toward is moved every frame it could be met, so the fall asks again where it lands as it moves: tickFall).
  setWallTime(t, undefined, { at: fall ? reachedPoint(fall, nowMs()) : cs.cursor, plane: cs.plane })
  const walk = useWalk.getState()
  if (!cs.atHead() || !walk.gravity || fall || againWhenBuilt) return ride !== null
  const g = down
  const r = ride
  // Clear of the object that went on through the walker: it pushes and holds it again.
  if (passedThrough !== null && !carNear(passedThrough, r ? r.start : walkFrom(), r ? r.q : NO_Q, PASSED_CLEAR)) passedThrough = null
  if (r) {
    const gap = Math.max(0, t - r.t)
    const dt = Math.min(BODY_MAX_DT, gap)
    const t0 = r.t
    r.t = t
    const ease = Math.exp(-dt / STEP_EASE_S)
    for (let k = 0; k < 3; k++) r.lag[k] = Math.abs(r.lag[k] * ease) < 1e-4 ? 0 : r.lag[k] * ease
    const q0 = [r.q[0], r.q[1], r.q[2]]
    const all = wallItemsAt(cs.plane, cs.cursor)
    // The object in contact by its key in the walls now (all of them: it may have gone far off), and the few walls this frame's body can meet.
    const reach = BODY_REACH + Math.hypot(r.v[0], r.v[1], r.v[2]) * dt
    let items = bodyItems(all, r.start, r.q, reach)
    // The object by its key in the walls now: a refresh of the world's shards hands a fresh copy of it.
    const fresh = carOf(all, r.item)
    if (fresh) r.item = fresh
    const u = upVec(g)
    // Walls on their way (a refresh of the world's shards builds them again): the body waits where it is, still in contact.
    takeWallWait()
    bodyGround(r, items, g)
    if (takeWallWait()) { if (fresh) carMatrix(fresh, r.mat); return keepBody(r, cs.plane) }
    // Stuck to a face at its side (Stick): carried as the point it touched, and nothing else this frame, until something releases it.
    let released: WallItem | null = null
    if (r.stick && !r.on && fresh) {
      if (stuckFrame(r, fresh, all, reach, g, dt, gap, t)) { carMatrix(fresh, r.mat); return keepBody(r, cs.plane) }
      // Released this frame: the face it left is not felt again this frame (moving away, the body has not gone yet).
      released = fresh
    }
    // Carried: the point under the feet goes where the object takes it, and the facing turns with it about up.
    if (fresh && carMatrix(fresh, carNow)) {
      // Its walls first built this frame: carried from here on, never by the whole way from rest.
      if (!r.matOk) { r.mat.set(carNow); r.matOk = true }
      // A long frame's carry is taken BODY_MAX_DT at a time, each step held by the walls on its way; past CATCH_UP_MAX_S (a tab asleep), its whole move at once (sleepCarry).
      if (r.on && r.held === null && gap <= CATCH_UP_MAX_S) {
        const steps = Math.max(1, Math.ceil(gap / BODY_MAX_DT - 1e-9))
        carFrom.set(r.mat)
        let near = [r.q[0], r.q[1], r.q[2]]
        // The point under the feet, carried as a point of the object through every step (the object's walls stand where they are now, so the
        // steps between ask nothing of the face under it: they carry that point, held only by the walls on the way).
        const ground = bodyGround(r, items, g)
        const feet = ground && ground.by.key === fresh.key ? ground.dist : r.stand
        for (let k = 0; k < 3; k++) sleepWas[k] = r.q[k]
        for (let n = 1; n <= steps; n++) {
          const to = n < steps && carMatrixAt(fresh, t0 + (gap * n) / steps, carMid) ? carMid : carNow
          const at = [r.q[0] - u[0] * feet, r.q[1] - u[1] * feet, r.q[2] - u[2] * feet]
          let held = false
          if (carMove(fresh, carFrom, to, r.start, at, carryBy, carTurn)) {
            // Every wall the carry can meet on its way: its own length past the frame's reach.
            const len = Math.hypot(carryBy[0], carryBy[1], carryBy[2])
            held = len > 1e-9 && moveBody(r, carryBy, len > 1 ? bodyItems(all, r.start, r.q, reach + len) : items, fresh) < 1 - 1e-9
            const yaw = yawOf(carTurn, u)
            if (Math.abs(yaw) > 1e-9) walkTurnBy(yaw, u)
          }
          carFrom.set(to)
          // Carried more than a gibson from where its walls were picked: picked again round where it is.
          if (Math.hypot(r.q[0] - near[0], r.q[1] - near[1], r.q[2] - near[2]) > 1) { items = bodyItems(all, r.start, r.q, reach); near = [r.q[0], r.q[1], r.q[2]] }
          // A wall held the carry: the object goes on without the body, which is carried no further this frame.
          if (held) break
        }
        // Carried inside the object (it turned over onto the body between frames): back where it was, as sleepCarry does.
        if (bodyInside(r, fresh, g)) {
          for (let k = 0; k < 3; k++) { r.q[k] = sleepWas[k]; r.v[k] = 0 }
          reseat(r, fresh, all, reach, g, t)
          items = bodyItems(all, r.start, r.q, reach)
        }
      } else if (r.on && r.held === null) {
        // Past CATCH_UP_MAX_S (a tab asleep) the path the object took is not replayed: the point under the feet goes, as a point of the
        // object, by its whole move since the last frame, straight there and held by the still walls on the way (sleepCarry).
        const ground = bodyGround(r, items, g)
        sleepCarry(r, fresh, ground && ground.by.key === fresh.key ? ground.dist : r.stand, all, reach, g, t)
        items = bodyItems(all, r.start, r.q, reach)
      }
      r.mat.set(carNow)
    }
    // Pushed: a moving face swept into the body (not the one it stands on, which carries it).
    const pushes = bodyPushes(r, r.start, q0, items, t, r.on ? r.item : released)
    if (pushes.length && bodyPushed(r, pushes, items, g)) r.pushed = t
    // The face it left came on faster than the walk took the body away (an arm swinging after a walker who let go): it is never inside it.
    else if (released) clearOf(r, items, g)
    // Coasting: its speed, into walls never.
    if (dt > 0 && (r.v[0] !== 0 || r.v[1] !== 0 || r.v[2] !== 0)) moveBody(r, [r.v[0] * dt, r.v[1] * dt, r.v[2] * dt], items, null)
    // The ground is what is under its knees: a moving part up in its body (a ring's rim swept in at the waist, pushing it) is never stood on.
    const ground = kneeGround(r, items, g)
    if (r.held !== null) {
      // Under a ceiling: the object went on through you. It is back when its face is under you again, at your riding height or lower.
      // Never a face of it the body is inside (the inside of a thick floor that rose through it): that is not its top.
      const back = ground && ground.by.key === r.item.key && ground.dist >= r.stand - 0.05 && !bodyInside(r, r.item, g)
      const motion = carMotion(r.item)
      if (!back && !(ground && !movesWalkers(ground.by)) && motion && t - r.held <= Math.min(longestCycle(motion), HELD_WAIT_MAX_S)) return keepBody(r, cs.plane)
      r.held = null
      if (!back && !(ground && !movesWalkers(ground.by))) return leave(r, 0)
    }
    if (ground && ground.dist <= r.stand + BODY_GLUE) {
      r.air = 0
      // Kept at its riding height over the face: lifted (a still face over it holds the rise), or followed down.
      const gap = r.stand - ground.dist
      if (gap > 1e-6) {
        const went = moveBody(r, [u[0] * gap, u[1] * gap, u[2] * gap], items, ground.by)
        if (went < 1 && gap - went * gap > 0.25 && movesWalkers(ground.by)) r.held = t
      } else if (gap < -1e-6) for (let k = 0; k < 3; k++) r.q[k] += u[k] * gap
      // No speed along up on a floor.
      const vu = r.v[0] * u[0] + r.v[1] * u[1] + r.v[2] * u[2]
      for (let k = 0; k < 3; k++) r.v[k] -= u[k] * vu
      // A tilt steeper than SLIDE_ANGLE slides the body down it; friction under that.
      const n = ground.n
      const cos = Math.abs(n[0] * u[0] + n[1] * u[1] + n[2] * u[2])
      const sin = Math.sqrt(Math.max(0, 1 - cos * cos))
      // A moving floor stood on holds the body where it stands up to STICK_TILT_MAX (Stick); a still one, and steeper, slides it.
      const mu = Math.tan(((r.on && movesWalkers(ground.by) ? STICK_TILT_MAX : SLIDE_ANGLE) * Math.PI) / 180)
      const a = WALK_GRAVITY * (sin - mu * cos)
      if (a > 0 && sin > 1e-6) {
        // Downhill: down's part along the face.
        const sn = n[0] * u[0] + n[1] * u[1] + n[2] * u[2] < 0 ? -1 : 1
        const nx = n[0] * sn, ny = n[1] * sn, nz = n[2] * sn
        const dn = -(nx * u[0] + ny * u[1] + nz * u[2])
        const hx = -u[0] - nx * dn, hy = -u[1] - ny * dn, hz = -u[2] - nz * dn
        const hl = Math.hypot(hx, hy, hz)
        if (hl > 0) { r.v[0] += (hx / hl) * a * dt; r.v[1] += (hy / hl) * a * dt; r.v[2] += (hz / hl) * a * dt }
      }
      const f = Math.exp(-dt / BODY_FRICTION_S)
      for (let k = 0; k < 3; k++) r.v[k] *= f
      if (movesWalkers(ground.by)) {
        if (ground.by.key !== r.item.key || !r.on) onto(r, ground.by)
      } else {
        // On a still floor, come to rest: contact ends there (never while stuck to a face at its side).
        r.on = false
        if (!r.stick && Math.hypot(r.v[0], r.v[1], r.v[2]) < BODY_REST_SPEED && t - r.pushed > PUSH_GRACE_S && !besideMover(r, items, g)) return leave(r, 0)
      }
      return keepBody(r, cs.plane)
    }
    // In the air: a shove coasts on, still in contact, for a moment; then contact ends and the body falls with its speed down.
    r.on = false
    const across = Math.hypot(r.v[0] - u[0] * (r.v[0] * u[0] + r.v[1] * u[1] + r.v[2] * u[2]), r.v[1] - u[1] * (r.v[0] * u[0] + r.v[1] * u[1] + r.v[2] * u[2]), r.v[2] - u[2] * (r.v[0] * u[0] + r.v[1] * u[1] + r.v[2] * u[2]))
    if (across > SHOVE_COAST_SPEED && r.air < SHOVE_AIR_S) {
      r.air += dt
      for (let k = 0; k < 3; k++) r.v[k] -= u[k] * WALK_GRAVITY * dt
      const f = Math.exp(-dt / BODY_DRAG_S)
      for (let k = 0; k < 3; k++) r.v[k] *= f
      return keepBody(r, cs.plane)
    }
    return leave(r, r.v[0] * u[0] + r.v[1] * u[1] + r.v[2] * u[2])
  }
  // Not in contact: only near a moving shard's walls is anything asked.
  const at = walkFrom()
  if (!movingNear(at, cs.plane)) return false
  const items = wallItemsAt(cs.plane, at)
  // A face of a moving object swept into you: contact begins, and it pushes you (a bar at your knees shoves you; it never picks you up onto it).
  // The body where the walker is drawn: fluid WALK's smooth position, across up (drawnOffset).
  const qd = drawnOffset(g, true)
  const probe = { q: qd, stand: BODY_STAND, start: at } as unknown as Ride
  // The moving object under the body's middle, its feet on it, is stood on, never a push: its top beside the feet (a turning cylinder's curve)
  // is the ground it carries the walker on.
  const under = kneeGround(probe, items, g)
  // Never one the body is inside (coming down beside it, or a long frame's step into it): that one sets it clear (touchingMover).
  const stood = under && movesWalkers(under.by) && under.dist <= BODY_STAND + STOOD_ON && !stepInside(probe, items, upVec(g)) ? under.by : null
  const pushes = bodyPushes(probe, at, probe.q, bodyItems(items, at, probe.q, BODY_REACH), t, stood).filter((p) => drives(p, upVec(g)))
  if (pushes.length > 0) {
    const nr = board(pushes[0].by, at, false)
    nr.t = t
    nr.pushed = t
    takeDrawn(nr, qd)
    bodyPushed(nr, pushes, items, g)
    return keepBody(nr, cs.plane)
  }
  // A moving face touching the body, or the body inside a moving object (walked into it, or come into it with no face swept across it this
  // frame): contact begins, the body set just clear of it and stuck to it there.
  const touch = touchingMover(probe, at, bodyItems(items, at, qd, BODY_REACH), g, stood)
  if (touch) {
    const nr = board(touch.by, at, false)
    nr.t = t
    nr.pushed = t
    takeDrawn(nr, qd)
    moveBody(nr, touch.out, items, touch.by)
    stickTo(nr, touch.by, touch.n)
    return keepBody(nr, cs.plane)
  }
  // Coming down a step it walked off with its feet still over the moving object's top (its gibson's middle off it, the body not) and already
  // going down into it (LAND_SINK, the object come under it): it lands there, on the object, never down through it.
  if (stood && under && qd[AXIS_I[g.axis]] > 0 && under.dist < BODY_STAND - LAND_SINK && !justOff(stood, at, qd, items, g)) {
    const nr = board(stood, at)
    takeDrawn(nr, qd)
    const u = upVec(g)
    nr.stand = BODY_STAND
    for (let k = 0; k < 3; k++) nr.q[k] -= u[k] * (under.dist - BODY_STAND)
    drawBody(nr)
    return keepBody(nr, cs.plane)
  }
  takeWallWait()
  const on = standingOnMoving(at, items, g)
  if (takeWallWait()) return false
  // On it only once it is under the body itself, its first face under the knees down the body's middle: a moving part in the walker's gibson
  // beside the body or up in its legs, as a bar coming in at the knees is, is not one to stand on (it pushes when it reaches it, above).
  if (on && under?.by.key === on.key) { board(on, at); return true }
  return false
}

/**
 * The body now stuck to `car`'s face at its side, whose normal toward the
 * body is `n` (cyberspace axes, across up): it stays at the point it touched
 * as the object moves (Stick). The object is the one in contact.
 */
function stickTo(r: Ride, car: WallItem, n: readonly number[]): void {
  const mat = new Float64Array(16)
  if (!carMatrix(car, mat)) return
  r.item = car
  r.on = false
  r.held = null
  const at: [number, number, number] = [r.q[0] - n[0] * BODY_SIDE, r.q[1] - n[1] * BODY_SIDE, r.q[2] - n[2] * BODY_SIDE]
  r.stick = { mat, q: [r.q[0], r.q[1], r.q[2]], n: [n[0], n[1], n[2]], at, atWas: [at[0], at[1], at[2]], nNow: [n[0], n[1], n[2]], follows: 0 }
}

/** Working space for stuckFrame: the object's walls now, the touched point's move, the body's, and the turn since contact. */
const stuckNow = new Float64Array(16)
const stuckAt: [number, number, number] = [0, 0, 0]
const stuckBy: [number, number, number] = [0, 0, 0]
const stuckTurn = [1, 0, 0, 0, 1, 0, 0, 0, 1]

/**
 * A frame of the body stuck to a face at its side (Stick): released (false,
 * the body as it was, at the speed it was carried) by gravity, a walk away
 * from the face, the face leaving it, or still geometry in the carry's way;
 * else carried to where the point it touched puts it (true). Nothing is
 * published either way.
 */
function stuckFrame(r: Ride, car: WallItem, all: readonly WallItem[], reach: number, g: AxisDirection, dt: number, gap: number, t: number): boolean {
  const s = r.stick
  if (!s || !carMatrix(car, stuckNow)) { r.stick = null; return false }
  const u = upVec(g)
  // Where the touched point is now, and the face's normal, carried rigidly from where the object stood when contact began.
  if (!carMove(car, s.mat, stuckNow, r.start, s.at, stuckAt) || !carMove(car, s.mat, stuckNow, r.start, s.q, stuckBy, stuckTurn)) { r.stick = null; return false }
  const T = stuckTurn
  const n = [T[0] * s.n[0] + T[1] * s.n[1] + T[2] * s.n[2], T[3] * s.n[0] + T[4] * s.n[1] + T[5] * s.n[2], T[6] * s.n[0] + T[7] * s.n[1] + T[8] * s.n[2]]
  const nu = n[0] * u[0] + n[1] * u[1] + n[2] * u[2]
  for (let k = 0; k < 3; k++) n[k] -= u[k] * nu
  const nl = Math.hypot(n[0], n[1], n[2])
  if (nl > 1e-9) for (let k = 0; k < 3; k++) s.nNow[k] = n[k] / nl
  const at = [s.at[0] + stuckAt[0], s.at[1] + stuckAt[1], s.at[2] + stuckAt[2]]
  const moved = [at[0] - s.atWas[0], at[1] - s.atWas[1], at[2] - s.atWas[2]]
  for (let k = 0; k < 3; k++) s.atWas[k] = at[k]
  const items = bodyItems(all, r.start, r.q, reach + Math.hypot(moved[0], moved[1], moved[2]))
  // The object's motion takes the face off the body: the touched point goes away from it along the face's normal.
  // `moved` spans the whole gap since the last frame (a hitch, a catch-up), so the speed is asked over that gap.
  const span = Math.max(gap, dt)
  if (span > 0 && moved[0] * s.nNow[0] + moved[1] * s.nNow[1] + moved[2] * s.nNow[2] < -STICK_LEAVE_SPEED * span) { r.stick = null; return false }
  // The walker moves away: the walk pushed with any part away from the face.
  const w = levelWish(g)
  // Asked of the face's normal and of the object itself: a walk still going into it (a turning corner's face met at a slant) is no walk away,
  // nor is a walk the face keeps up with (keptBy).
  s.follows = span > 0 ? Math.max(0, (moved[0] * s.nNow[0] + moved[1] * s.nNow[1] + moved[2] * s.nNow[2]) / span) : 0
  if (w && !keptBy(r, s, w, car, items, u) && !walksInto(r, car, w, items, u)) { r.stick = null; return false }
  // Gravity: a face at the side never holds a walker up, so with nothing under the body it falls away from it.
  const ground = bodyGround(r, items, g, car)
  if (!ground || ground.dist > r.stand + BODY_GLUE) { r.stick = null; return false }
  // Carried: to where the point it touched puts it. Never down into what holds it up (the floor holds the body; the carry goes along it).
  const d = [s.q[0] + stuckBy[0] - r.q[0], s.q[1] + stuckBy[1] - r.q[1], s.q[2] + stuckBy[2] - r.q[2]]
  const du = d[0] * u[0] + d[1] * u[1] + d[2] * u[2]
  if (du < 0) for (let k = 0; k < 3; k++) d[k] -= u[k] * du
  const len = Math.hypot(d[0], d[1], d[2])
  const went = moveBody(r, d, items, car)
  // The carried speed: this frame's move over the time it spans (the whole gap, never the capped step), at most PUSH_MAX_SPEED; none after a
  // tab asleep (past CATCH_UP_MAX_S), as sleepCarry leaves it, so a release after a phone lock flings nothing.
  if (gap > CATCH_UP_MAX_S || span <= 0) { r.v[0] = 0; r.v[1] = 0; r.v[2] = 0 }
  else {
    for (let k = 0; k < 3; k++) r.v[k] = (d[k] * went) / span
    const sp = Math.hypot(r.v[0], r.v[1], r.v[2])
    if (sp > PUSH_MAX_SPEED) for (let k = 0; k < 3; k++) r.v[k] *= PUSH_MAX_SPEED / sp
  }
  // Still geometry in the way: it wins. The body stays at it, and the object goes on through (passedThrough) without it.
  if (len > 1e-6 && went < 1 - 1e-6) { r.stick = null; passedThrough = car; return false }
  // Kept at its riding height over the floor under it, as on any floor.
  const rise = r.stand - ground.dist
  if (rise > 1e-6) moveBody(r, [u[0] * rise, u[1] * rise, u[2] * rise], items, ground.by)
  else if (rise < -1e-6) for (let k = 0; k < 3; k++) r.q[k] += u[k] * rise
  r.pushed = t
  r.air = 0
  return true
}

/** `v` made a unit long. */
function unitOf(v: readonly number[]): number[] {
  const l = Math.hypot(v[0], v[1], v[2])
  return [v[0] / l, v[1] / l, v[2] / l]
}

/** The way the walk is pushed now, across up `g`, as a cyberspace direction (lib/walkHold.ts heldLevel, by the facing), or null when nothing is held. */
function levelWish(g: AxisDirection): [number, number, number] | null {
  const lv = heldLevel()
  if (lv.fwd === 0 && lv.strafe === 0) return null
  const cs = useCyberspace.getState()
  const axes = cs.screenAxes ?? cs.axes()
  const vec = (d: AxisDirection): [number, number, number] => { const v: [number, number, number] = [0, 0, 0]; v[AXIS_I[d.axis]] = d.dir; return v }
  const f = walkFacing.valid ? [walkFacing.forward.x, walkFacing.forward.y, walkFacing.forward.z] : vec(moveDirection(axes, 'away'))
  const rt = walkFacing.valid ? [walkFacing.right.x, walkFacing.right.y, walkFacing.right.z] : vec(moveDirection(axes, 'right'))
  const u = upVec(g)
  const w = [f[0] * lv.fwd + rt[0] * lv.strafe, f[1] * lv.fwd + rt[1] * lv.strafe, f[2] * lv.fwd + rt[2] * lv.strafe]
  const wu = w[0] * u[0] + w[1] * u[1] + w[2] * u[2]
  const out: [number, number, number] = [w[0] - u[0] * wu, w[1] - u[1] * wu, w[2] - u[2] * wu]
  return Math.hypot(out[0], out[1], out[2]) > 1e-9 ? out : null
}

/** Where fluid WALK has the walker from the middle of its gibson (lib/walkEye.ts walkFrac: its smooth position, not the eye's glide), cyberspace gibsons across up `g`; none for the step WALK. */
function drawnOffset(g: AxisDirection, high = false): number[] {
  if (!walkGlide.exact) return [0, 0, 0]
  const k = Number(stepFor(useCyberspace.getState().scaleExp))
  const q = [walkFrac.x * k, walkFrac.y * k, walkFrac.z * k]
  const ui = AXIS_I[g.axis]
  // Up (`high`): the body over where it stands at rest, a gibson over its gibson's floor, by how much higher its feet are drawn (walkGlide is
  // the drawn feet): still coming down a step it walked off, it is that high, never put down into the side of what it stepped off.
  q[ui] = high ? Math.max(0, -g.dir * walkGlide[g.axis] * k + BODY_STAND) : 0
  return q
}

/** Contact began with the body where fluid WALK drew the walker (`qd`): the body takes it, and fluid WALK lets its own go (lib/walkEye.ts walkRide `took`). */
function takeDrawn(r: Ride, qd: readonly number[]): void {
  if (qd[0] === 0 && qd[1] === 0 && qd[2] === 0) return
  r.q[0] = qd[0]; r.q[1] = qd[1]; r.q[2] = qd[2]
  walkRide.took = true
  drawBody(r)
}

/** The eight ways round the body across up, as unit vectors, for touchingMover (by the axis of up). */
const roundWays = new Map<string, Array<[number, number, number]>>()
function roundBody(g: AxisDirection): Array<[number, number, number]> {
  const had = roundWays.get(g.axis)
  if (had) return had
  const ui = AXIS_I[g.axis]
  const a = (ui + 1) % 3, b = (ui + 2) % 3
  const ways = Array.from({ length: 8 }, (_, n) => {
    const v: [number, number, number] = [0, 0, 0]
    v[a] = Math.cos((n * Math.PI) / 4); v[b] = Math.sin((n * Math.PI) / 4)
    return v
  })
  roundWays.set(g.axis, ways)
  return ways
}

/** Working space for touchingMover: an object's walls at the last frame and now, and how a point of it moved between. */
const touchWas = new Float64Array(16), touchNow = new Float64Array(16)
const touchBy: [number, number, number] = [0, 0, 0]

/**
 * Whether touchingMover leaves `w` out: not a moving object; the one stood on (`stood`) or the floor under the middle (`floor`);
 * passedThrough; or one coming down onto the body from over it (a point of it at the body went mostly down since the last frame), which goes
 * on through the walker, never driving it down (drives), and takes it on its top.
 */
function touchSkips(w: WallItem, stood: WallItem | null, floor: WallItem | null, at: Position, q: readonly number[], u: readonly number[]): boolean {
  if (!movesWalkers(w) || (stood !== null && w.key === stood.key) || (floor !== null && w.key === floor.key) || (passedThrough !== null && w.key === passedThrough.key)) return true
  if (!carPrevMatrix(w, touchWas) || !carMatrix(w, touchNow) || !carMove(w, touchWas, touchNow, at, q, touchBy)) return false
  const l = Math.hypot(touchBy[0], touchBy[1], touchBy[2])
  return l > 1e-9 && touchBy[0] * u[0] + touchBy[1] * u[1] + touchBy[2] * u[2] < -0.7 * l
}

/** Working space for lipAt: a point at the feet. */
const lipFoot = [0, 0, 0]

/** How high over the feet lipAt asks, gibsons: under any bar with room under it worth the name, over the floor's own top. */
const LIP_FOOT = 0.1

/** How far past TOUCH_REACH lipAt looks at the feet for the same object: a platform's side may lean back a little. */
const LIP_REACH = 0.5

/** Whether `by`, met beside the body of `probe` along `v` at or under its middle (`near` away, TOUCH_REACH at most), reaches down to its feet there: a lip the walk climbs (touchingMover, moverAcross). */
function lipAt(probe: Ride, at: Position, v: readonly number[], by: WallItem, items: readonly WallItem[], u: readonly number[], near: number = TOUCH_REACH): boolean {
  const k = -probe.stand + LIP_FOOT
  for (let n = 0; n < 3; n++) lipFoot[n] = probe.q[n] + u[n] * k
  const r = near + LIP_REACH
  return bodySweep(at, lipFoot, [v[0] * r, v[1] * r, v[2] * r], items, null, by) !== null
}

/**
 * Whether `by`, met `dist` along the level way `v` from the body of `probe`, is a riser the walk's stair climbs onto: it reaches down to
 * the feet (lipAt) and its top is no higher than the stair climbs over them (STEP_UP_MAX).
 */
function climbable(probe: Ride, at: Position, v: readonly number[], by: WallItem, items: readonly WallItem[], u: readonly number[], dist: number): boolean {
  if (!lipAt(probe, at, v, by, items, u, dist)) return false
  const over = -probe.stand + Number(stepUpMax()) + RISER_OVER
  for (let n = 0; n < 3; n++) { acrossBody.q[n] = probe.q[n] + u[n] * over; acrossWay[n] = v[n] * (dist + LIP_REACH) }
  const top = bodySweep(at, acrossBody.q as number[], acrossWay, items, null)
  return !top || top.by.key !== by.key
}

/** How far out of a moving object a body inside it looks for the way out, gibsons. */
const INSIDE_REACH = 16

/**
 * A moving object touching the body of `probe` (not `stood`, the one under
 * its feet; not passedThrough): one of its faces within TOUCH_REACH of the
 * body's line across up, from knee to head, or the body inside one of its
 * solids. Whose, the move that sets the body just clear of it (`out`), and
 * the face's normal toward the body (`n`). Null when none touches.
 */
function touchingMover(probe: Ride, at: Position, items: readonly WallItem[], g: AxisDirection, stood: WallItem | null): { by: WallItem; out: number[]; n: number[] } | null {
  const u = upVec(g)
  const ways = roundBody(g)
  const wish = levelWish(g)
  // Not what the feet stand on, by the face under the body's middle or under its knees (a floor up to the knees, as a corner origin's is).
  // A floor is under the middle: one with the middle or anything over it inside is not the floor but something the body is inside (an arm
  // that came across it in one long frame finds its own underside under the middle).
  const under = bodyGround(probe, items, g)
  let floor = under && movesWalkers(under.by) && under.dist <= BODY_STAND + STOOD_ON ? under.by : null
  if (floor !== null) {
    for (const k of bodyPoints(probe)) {
      if (k < 0) continue
      const inside = movingEncloses(items, at, [probe.q[0] + u[0] * k, probe.q[1] + u[1] * k, probe.q[2] + u[2] * k])
      if (inside !== null && inside.key === floor.key) { floor = null; break }
    }
  }
  // What it leaves out: touchSkips.
  // The way out of a moving object the body is inside, the shortest across up; else the nearest face touching it.
  let out: { by: WallItem; out: number[]; n: number[]; d: number } | null = null
  let touch: { by: WallItem; out: number[]; n: number[]; d: number } | null = null
  for (const k of bodyPoints(probe)) {
    const p = [probe.q[0] + u[0] * k, probe.q[1] + u[1] * k, probe.q[2] + u[2] * k]
    const inside = movingEncloses(items, at, p)
    if (inside && !touchSkips(inside, stood, floor, at, probe.q, u)) {
      for (const v of ways) {
        const h = bodySweep(at, p, [v[0] * INSIDE_REACH, v[1] * INSIDE_REACH, v[2] * INSIDE_REACH], items, null, inside)
        if (!h) continue
        const d = h.s * INSIDE_REACH + TOUCH_REACH + BODY_SKIN
        if (out === null || d < out.d) out = { by: inside, out: [v[0] * d, v[1] * d, v[2] * d], n: [v[0], v[1], v[2]], d }
      }
      continue
    }
    for (const v of ways) {
      const h = bodySweep(at, p, [v[0] * TOUCH_REACH, v[1] * TOUCH_REACH, v[2] * TOUCH_REACH], items, null)
      if (!h || touchSkips(h.by, stood, floor, at, probe.q, u)) continue
      // Met at the middle or under it by a part that reaches down to the feet there (a raised platform's side, a lift beside the walker): a
      // lip the walk climbs, never a touch; met over the middle, so is one whose top the walk's stair climbs onto (climbable). A bar with room
      // under it is no lip: a touch, at any height.
      if (k <= 0 ? lipAt(probe, at, v, h.by, items, u) : climbable(probe, at, v, h.by, items, u, h.s * TOUCH_REACH)) continue
      // A face the walk goes along or away from is no touch: walking off it is what lets a stuck walker go (stuckFrame), so touching it again
      // as the walk leaves would begin contact again every frame.
      if (wish && wish[0] * v[0] + wish[1] * v[1] + wish[2] * v[2] <= 0) continue
      const near = h.s * TOUCH_REACH
      if (touch !== null && touch.d <= near) continue
      const back = TOUCH_REACH - near + BODY_SKIN
      touch = { by: h.by, out: [-v[0] * back, -v[1] * back, -v[2] * back], n: [-v[0], -v[1], -v[2]], d: near }
    }
  }
  const best = out ?? touch
  return best ? { by: best.by, out: best.out, n: best.n } : null
}

/**
 * The heights of the body moverAcross asks, gibsons from its middle: from the knees (useWalk bodyPoints at a riding height of a gibson) to
 * the head. A part met there that reaches down to the feet (lipAt) is a riser the walk's own stair climbs, never across the way, at the
 * middle or under it, or wherever the step rises onto it.
 */
const ACROSS_POINTS = [-BODY_STAND + BODY_KNEE, (-BODY_STAND + BODY_KNEE) / 2, 0.1, BODY_HEAD / 2, BODY_HEAD]

/**
 * The gibson up to STEP_UP_MAX over `to` that the walker stands in (`stands`) and reaches from `from` with no moving object across the way
 * (moverAcross): a step held by a moving riser goes up onto it. Null when none.
 */
function climbOnto(from: Position, to: Position, items: readonly WallItem[], g: AxisDirection, qd: readonly number[], stands: ((at: Position) => boolean) | undefined): Position | null {
  if (!stands) return null
  for (let rise = 1n, most = stepUpMax(); rise <= most; rise++) {
    const at = { ...to }
    at[g.axis] = clampAxis(at[g.axis] - BigInt(g.dir) * rise)
    if (stands(at) && !moverAcross(from, at, items, g, qd)) return at
  }
  return null
}

/** How far from `from` a moving object can be and still stand across the way to `to` (moverAcross): the crossing's length and two gibsons, whole gibsons. */
function acrossMargin(from: Position, to: Position): bigint {
  const dx = to.x - from.x, dy = to.y - from.y, dz = to.z - from.z
  const a = (v: bigint): bigint => (v < 0n ? -v : v)
  return 2n + a(dx) + a(dy) + a(dz)
}

/** Working space for moverAcross: the walker as a body for lipAt, and the level way. */
const acrossBody = { q: [0, 0, 0], stand: BODY_STAND } as unknown as Ride
const acrossWay = [0, 0, 0]

/** Working space for moverAcross: a height of the body, and the way from it. */
const acrossQ = [0, 0, 0], acrossD = [0, 0, 0]

/**
 * Whether a moving object (not passedThrough) stands across the way from
 * the body `qd` from `from` (where fluid WALK draws the walker, drawnOffset with its feet's height, or
 * the body in contact at a side) to the middle of `to`, at the heights ACROSS_POINTS, its walls where they stand this frame,
 * with TOUCH_REACH more past the middle (fluidCross). Asked level first, at
 * the height the walker stands now, then straight to `to`: a step up a
 * stair goes level into the stair before it rises onto it, so a bar at the
 * chest is met there, never stepped up over.
 */
function moverAcross(from: Position, to: Position, items: readonly WallItem[], g: AxisDirection, qd: readonly number[]): boolean {
  const u = upVec(g)
  const d = [Number(to.x - from.x) - qd[0], Number(to.y - from.y) - qd[1], Number(to.z - from.z) - qd[2]]
  const du = d[0] * u[0] + d[1] * u[1] + d[2] * u[2]
  const len = Math.hypot(d[0], d[1], d[2])
  if (!(len > 1e-9)) return false
  const near = bodyItems(items, from, qd, len + TOUCH_REACH + BODY_REACH)
  for (const level of [true, false]) {
    for (let n = 0; n < 3; n++) acrossD[n] = level ? d[n] - u[n] * du : d[n]
    const l = Math.hypot(acrossD[0], acrossD[1], acrossD[2])
    if (!(l > 1e-9)) continue
    const k = (l + TOUCH_REACH) / l
    for (let n = 0; n < 3; n++) acrossD[n] *= k
    for (const h of ACROSS_POINTS) {
      for (let n = 0; n < 3; n++) acrossQ[n] = qd[n] + u[n] * h
      const hit = bodySweep(from, acrossQ, acrossD, near, null)
      if (!hit || !movesWalkers(hit.by) || (passedThrough !== null && hit.by.key === passedThrough.key)) continue
      // A riser (it reaches down to the feet) whose top is no higher than the move rises to: the stair's to climb, never held.
      if ((h <= 0 || du > 0) && riserAcross(from, qd, d, du, u, hit.by, near, hit.s * Math.hypot(acrossD[0], acrossD[1], acrossD[2]))) continue
      return true
    }
    // A move down (the gibson it goes to lower than where the feet are drawn: off a low top) goes across, then down onto what is under it as
    // any step settles: only the level way is asked.
    if (du < 1e-9) break
  }
  return false
}

/** Whether `by`, met `dist` along the way `d` (rising `du`) from the drawn body `qd` at `from`, reaches down to the feet along its level way (lipAt) with its top no higher than the move rises to (RISER_OVER). */
function riserAcross(from: Position, qd: readonly number[], d: readonly number[], du: number, u: readonly number[], by: WallItem, items: readonly WallItem[], dist: number): boolean {
  for (let n = 0; n < 3; n++) acrossWay[n] = d[n] - u[n] * du
  const l = Math.hypot(acrossWay[0], acrossWay[1], acrossWay[2])
  if (!(l > 1e-9)) return false
  for (let n = 0; n < 3; n++) { acrossWay[n] /= l; acrossBody.q[n] = qd[n] }
  if (!lipAt(acrossBody, from, acrossWay, by, items, u, dist)) return false
  // Its top no higher than the move rises to, or than the walk's stair climbs from a level step (STEP_UP_MAX, the next step goes up onto
  // it): over that, it is a wall, met there.
  const over = -BODY_STAND + Math.max(du, Number(stepUpMax())) + RISER_OVER
  for (let n = 0; n < 3; n++) { acrossBody.q[n] = qd[n] + u[n] * over; acrossWay[n] *= dist + LIP_REACH }
  const top = bodySweep(from, acrossBody.q as number[], acrossWay, items, null)
  return !top || top.by.key !== by.key
}

/** How far over what a move rises to (riserAcross) a riser's top may be and still be climbed, gibsons: a hair, for a top flush with it. */
const RISER_OVER = 0.05

/** No offset from a whole gibson's middle. */
const NO_Q: readonly number[] = [0, 0, 0]

/** Working space for the carry after a long frame (tickRide, sleepCarry): where the body was before it. */
const sleepWas = [0, 0, 0]

/**
 * The carry after a gap longer than CATCH_UP_MAX_S (tickRide): the point
 * under the feet, `feet` gibsons under the body, goes as a point of `car`
 * by the car's whole move since the last frame (r.mat to carNow), so the
 * body ends where it was on the object, on its top or beside one of its
 * posts as before, never inside it. The straight way there is held by the
 * still walls; held short of it, the body stays where it was instead, and is
 * set on the object's top if the object has come up into it, waiting under
 * a still ceiling as any rise held there does (Ride `held`). The facing
 * turns with the object's whole turn.
 */
function sleepCarry(r: Ride, car: WallItem, feet: number, all: readonly WallItem[], reach: number, g: AxisDirection, t: number): void {
  const u = upVec(g)
  const at = [r.q[0] - u[0] * feet, r.q[1] - u[1] * feet, r.q[2] - u[2] * feet]
  if (!carMove(car, r.mat, carNow, r.start, at, carryBy, carTurn)) return
  const len = Math.hypot(carryBy[0], carryBy[1], carryBy[2])
  for (let k = 0; k < 3; k++) sleepWas[k] = r.q[k]
  if (len > 1e-9) moveBody(r, carryBy, bodyItems(all, r.start, r.q, reach + len), car)
  const short = Math.hypot(sleepWas[0] + carryBy[0] - r.q[0], sleepWas[1] + carryBy[1] - r.q[1], sleepWas[2] + carryBy[2] - r.q[2]) > 1e-6
  // Carried the whole way and not inside the object: kept. An object that turned over about a level axis (a bar turning over, a swing past level)
  // takes the point under the feet round to its underside, and the upright body there is inside it: that carry is not kept.
  if (!short && !bodyInside(r, car, g)) {
    const yaw = yawOf(carTurn, u)
    if (Math.abs(yaw) > 1e-9) walkTurnBy(yaw, u)
    return
  }
  // Held short, or inside it: back where it was, its speed gone, and onto the object's top if the object is up in the body now.
  for (let k = 0; k < 3; k++) { r.q[k] = sleepWas[k]; r.v[k] = 0 }
  reseat(r, car, all, reach, g, t)
}

/**
 * The body back where it was before a carry that did not hold (sleepCarry,
 * and the catch-up's carry ending inside the object in tickRide), against
 * `car` where it stands now: inside it (it rose through the body), the body
 * waits there as under a ceiling until the object comes back under it (Ride
 * `held`); with the object's top up in the body, lifted onto it, a still
 * ceiling holding the lift as any rise held there does.
 */
function reseat(r: Ride, car: WallItem, all: readonly WallItem[], reach: number, g: AxisDirection, t: number): void {
  const u = upVec(g)
  const near = bodyItems(all, r.start, r.q, reach)
  if (bodyInside(r, car, g)) { r.held = t; return }
  // The object's top up in the body, from over its head down to its feet.
  const len2 = BODY_HEAD + r.stand
  const h = bodySweep(r.start, [r.q[0] + u[0] * BODY_HEAD, r.q[1] + u[1] * BODY_HEAD, r.q[2] + u[2] * BODY_HEAD], [-u[0] * len2, -u[1] * len2, -u[2] * len2], near, null, car)
  if (!h) return
  const lift = r.stand - (h.s * len2 - BODY_HEAD)
  if (!(lift > 1e-6)) return
  const went = moveBody(r, [u[0] * lift, u[1] * lift, u[2] * lift], near, car)
  if (went < 1 && lift * (1 - went) > 0.25) r.held = t
}

/** Working space for bodyInside: the body's middle. */
const insideAt = [0, 0, 0]

/**
 * Whether the body's middle, halfway from its feet to its head, is inside
 * one of `car`'s closed solids (carEncloses): the first face of it overhead
 * is met from its inner side. The body is then inside the object (a thick
 * floor that rose through it, a bar turned over onto it), so what is under
 * it is the object's inside, never its top. A face of it met from outside
 * (a cabin's roof, a turntable's canopy) is never this.
 */
function bodyInside(r: Ride, car: WallItem, g: AxisDirection): boolean {
  const u = upVec(g)
  const mid = (BODY_HEAD - r.stand) / 2
  for (let k = 0; k < 3; k++) insideAt[k] = r.q[k] + u[k] * mid
  return carEncloses(car, r.start, insideAt)
}

/** How far under the feet a moving object's top still has the walker standing on it as contact begins (tickRide), gibsons. */
const STOOD_ON = 0.25

/**
 * Whether the object last in contact (`r.item`) is still beside the body,
 * within BESIDE_GAP across up: contact goes on while it is (a slow pusher
 * catching up again is the same contact, and contact never ends with the
 * whole gibson it rounds to inside it).
 */
function besideMover(r: Ride, items: readonly WallItem[], g: AxisDirection): boolean {
  if (!movesWalkers(r.item)) return false
  const u = upVec(g)
  const ui = u[0] !== 0 ? 0 : u[1] !== 0 ? 1 : 2
  for (const k of bodyPoints(r)) {
    const from = [r.q[0] + u[0] * k, r.q[1] + u[1] * k, r.q[2] + u[2] * k]
    for (const a of [(ui + 1) % 3, (ui + 2) % 3]) for (const sgn of [1, -1]) {
      const d = [0, 0, 0]
      d[a] = sgn * BESIDE_GAP
      if (bodySweep(r.start, from, d, items, null, r.item)) return true
    }
  }
  return false
}

/**
 * Whether the walk `w` (levelWish) keeps the body on the face it is stuck to: it goes into the face, or the face comes on along its normal
 * faster than the walk goes from it (an arm sweeping after a walker who walks along it), which would only meet the walker again, a new
 * contact each time; not a face down to the feet, which the walk climbs. The walk's speed is fluid WALK's top speed, walking or running.
 */
function keptBy(r: Ride, s: Stick, w: readonly number[], by: WallItem, items: readonly WallItem[], u: readonly number[]): boolean {
  const away = w[0] * s.nNow[0] + w[1] * s.nNow[1] + w[2] * s.nNow[2]
  if (away < 0) return true
  if (!(s.follows > 0 && away * (runHeld() ? FLUID_RUN_SPEED : FLUID_WALK_SPEED) <= s.follows)) return false
  // A face down to the feet (a platform's side, lipAt) is one the walk climbs onto as it lets go, never one it is held to.
  // Asked the way the face was met and the way the walk goes, as rideStep's climb asks it.
  return !lipAt(r, r.start, [-s.nNow[0], -s.nNow[1], -s.nNow[2]], by, items, u) && !lipAt(r, r.start, unitOf(w), by, items, u)
}

/** How near across up, gibsons, the object last in contact keeps contact going (besideMover): more than the half gibson the body rounds by when it ends. */
const BESIDE_GAP = 0.75

/** The body's whole gibson to the cursor, as a waypoint when the budget asks (carried), and its place within it to the eye. True: still in contact. */
function keepBody(r: Ride, plane: number): boolean {
  const cell = bodyCell(r)
  if (!samePosition(cell, useCyberspace.getState().cursor)) {
    carried(r, cell, plane)
    useCyberspace.setState({ cursor: cell })
  }
  drawBody(r)
  return true
}

/**
 * Contact ends where the body is: one hop there (endRide), and a fall from
 * there if nothing holds it, starting at the body's speed along up `vUp`
 * when that is down (gibsons a second; a fall's own speed takes over from
 * it). False: no longer in contact.
 */
function leave(r: Ride, vUp: number): false {
  const cell = bodyCell(r)
  endRide(cell)
  fallIfAirborne(Math.min(0, vUp))
  return false
}

/** How far above the walker a moving floor that passed it within a frame is still taken as caught under it, in gibsons. */
const CATCH_RISE = 2n

/**
 * A fall whose walls include a moving object, when they moved (tickFall).
 * Descending, a moving floor right under the walker lands it there (A); a
 * moving floor that came up to it or past it within CATCH_RISE, with
 * nothing still in between, lands it on top (a floor arriving from below).
 * Otherwise where it comes to rest is asked again from where it is, since
 * the floor it was falling to may have moved. True when it landed.
 */
function fallMoved(f: Fall, now: number): boolean {
  f.gen = wallMotionGen()
  const at = reachedPoint(f, now)
  const { rising } = arcAt(f, now)
  const lift = upOf(f.down)
  takeWallWait()
  for (let k = rising ? 1n : 0n; k <= CATCH_RISE; k++) {
    const p = raised(at, f.down, k)
    // Only still walls hold the catch: the moving ones, shards and parts, are what is being caught.
    if (k > 0n && stepLimit(at, lift.axis, lift.dir, k, f.items, false, 'moving').reach < k) break
    if (standingOnMoving(p, f.items, f.down)) {
      if (takeWallWait()) return false
      endFall(p)
      return true
    }
  }
  const limit = limitAt(at, f.items, f.plane, f.down)
  if (takeWallWait()) return false
  f.bottom = heightOf(at, f.down) - f.h0 - limit.drop
  f.lands = limit.lands
  syncFall(f)
  return false
}

/** The eye's fall (lib/walkEye.ts walkFallUp) runs up along the opposite of `g`. */
function eyeAlong(g: AxisDirection): void {
  walkFallUp.axis = g.axis
  walkFallUp.dir = g.dir < 0 ? 1 : -1
}

/**
 * The view turned (arkinox, 2026-11-10: gravity follows the view, not the
 * world). When that changes down (lib/walkDown.ts) under gravity, the new
 * down holds from now:
 *
 * | Where you are | What a turn of the view does |
 * |---|---|
 * | in the air (a fall, a jump, a bounce's arc) | the arc ends at the whole gibson it has reached, and a fall from rest along the new down starts there; that point is a hop of its own when the fall resolves, as a mid-air press (B) is. A spent double jump stays spent |
 * | in the air, with a floor right under you along the new down | you land there, as (A) |
 * | standing, or walking | a floor is asked for along the new down; with none under you the fall begins, as off any edge |
 * | in the air, with walls along the new down still on their way | the fall ends at the bend, a hop like any landing, and the fall along the new down begins once they are built: never through walls about to stand (review) |
 *
 * The speed the arc had is dropped: it was along the old down, and WALK has
 * no sideways speed to carry it as. Called when down has changed (refreshDown).
 */
function turnGravity(): void {
  if (!useWalk.getState().gravity) return
  const f = fall
  // Riding: contact ends with the old down (one hop to where you are); the new down may board you again.
  if (!f) { if (ride) endRide(bodyCell(ride)); fallIfAirborne(); return }
  const now = nowMs()
  const at = reachedPoint(f, now)
  const g = down
  takeWallWait()
  const limit = limitAt(at, f.items, f.plane, g)
  // The walls along the new down that are still on their way: asked again once built.
  const waits = waitedForWalls(fallIfAirborne)
  // Where the path bends: a hop of its own when the fall resolves.
  if (!samePosition(at, f.anchor)) { f.waypoints.push(at); f.air = null }
  f.anchor = at
  f.down = g
  upInAirAt = null
  downInAirAt = null
  if (waits) { endFall(at); return }
  // Nothing along the new down to catch you: gravity off, and the fall ends at the bend, as (D).
  if (limit.drop > 0n && nothingCatches(limit) && !useWalk.getState().hardGravity && !rescuable(at, f.items, g, 0, 0, !f.doubled, -limit.drop) && (waitsForWells() || gravityOffOverVoid())) { endFall(at); return }
  if (limit.drop === 0n) { endFall(at, !limit.lands); return }
  f.h0 = heightOf(at, g)
  f.t0 = now
  f.v0 = 0
  f.top = 0n
  f.bottom = -limit.drop
  f.lands = limit.lands
  f.peak = 0
  f.topSince = 0
  f.unsure = false
  f.rescuedAt = Number.NEGATIVE_INFINITY
  syncFall(f)
  walkFall.offset = 0
  eyeAlong(g)
  useCyberspace.setState({ cursor: { ...at } })
}

/**
 * A walkTo that has not returned: its checks are still waiting on the relays
 * or the signer. Module state rather than walk state because a STOP does not
 * end it: the call runs on until its own checks refuse it (stillAimed), and
 * a second step started beside it would race it for the same proof slot.
 */
let walkInFlight = false

/** A pump is running: a store change it makes (a hand-off sets the store) pumps again after it, never inside it, or one step could be handed twice. */
let pumping = false
let pumpAgain = false

/**
 * Move the walk along. Queued steps go down the store's lanes in order
 * (useCyberspace walkLane: proved ahead, signed several at once, landed in
 * chain order), so a remote signer's round trip no longer holds every step
 * behind the one before it (arkinox, 2026-11-18: "I can't explore for more
 * than a few seconds ... I'm using bunker"). A step that cannot go down a
 * lane (a route past the ceiling, a first move) waits for the lanes to empty
 * and goes the old way, one at a time: when the one in flight has finished,
 * it is taken off the queue (it landed) or the walk stops (it did not). Runs
 * on every store change while walking, so it needs no timer and cannot miss a
 * landing.
 */
function pump(): void {
  if (pumping) { pumpAgain = true; return }
  pumping = true
  try {
    do {
      pumpAgain = false
      pumpOnce()
    } while (pumpAgain)
  } finally {
    pumping = false
  }
}

function pumpOnce(): void {
  if (!useCyberspace.getState().walking) return
  // Lanes something else ended (an X, a HOSAKA flow) are dropped here, and the walk hears of it.
  checkWalkLanes()
  const walk = useWalk.getState()
  const cs = useCyberspace.getState()
  if (!cs.walking) return
  if (walkInFlight) return

  if (walk.running) {
    if (stepWaits()) return
    const ran = walk.running
    // Landed: at the step's cell, in the plane on screen, the one it was planned in.
    if (samePosition(cs.position, ran) && cs.headPlane === cs.plane) {
      const rest = walk.queue.slice(1)
      useWalk.setState({ queue: rest, running: null, behind: rest.length })
      pumpAgain = true
      return
    }
    // The plane on screen changed before it was signed (WALK holds a switch
    // then, planeHeld, so this is a backstop): nothing was sent, and the walk
    // says that, not that the step failed or that a cursor should be committed.
    if (cs.proof.message === AIM_CHANGED_MESSAGE) { walk.stop(WALK_AIM_CHANGED_MESSAGE); return }
    // It ended without landing. A route paused on a declined signature, or
    // failed, keeps its own words; everything else left them on the proof.
    const message = cs.plan?.message ?? cs.proof.message ?? 'WALK stopped: that step did not land.'
    walk.stop(message)
    return
  }

  for (;;) {
    const w = useWalk.getState()
    const target = w.queue[w.handed]
    if (!target) return
    // Already there with nothing down the lanes: nothing to prove (a step that undid the one before it lands on your head).
    // Only in the plane on screen: the same cell in the other plane is a move there, the next action after a switch.
    if (w.handed === 0 && !stepWaits() && samePosition(useCyberspace.getState().position, target) && useCyberspace.getState().plane === useCyberspace.getState().headPlane) {
      const rest = w.queue.slice(1)
      useWalk.setState({ queue: rest, behind: rest.length })
      continue
    }
    const lane = useCyberspace.getState().walkLane(target)
    if (lane === 'taken') { useWalk.setState({ handed: w.handed + 1 }); continue }
    if (lane === 'serial' && w.handed === 0 && !stepWaits()) break
    return
  }

  const target = useWalk.getState().queue[0]
  useWalk.setState({ running: target })
  walkInFlight = true
  const stillAimed = (): boolean => {
    const w = useWalk.getState()
    return useCyberspace.getState().walking && w.running === target && w.queue[0] === target
  }
  void cs.walkTo(target, stillAimed).finally(() => {
    walkInFlight = false
    pump()
  })
}

// The lanes report back in order: a step landed (the front of the queue), or
// the walk stops with the reason (what was signed before it stays).
setWalkLaneHooks({
  landed: () => {
    const w = useWalk.getState()
    const rest = w.queue.slice(1)
    // The events still ahead as each step lands (store/walkAhead.ts, counted here: walkAhead imports this file), for ?diag=1 (lib/walkLaneStats.ts).
    if (countingLanes()) laneRecord('ahead', rest.length + (w.open ? 1 : 0) + (fall ? fall.waypoints.length + 1 : 0) + w.rideHops)
    useWalk.setState({ queue: rest, handed: Math.max(0, w.handed - 1), behind: rest.length })
    pump()
  },
  failed: (message) => {
    if (useCyberspace.getState().walking) useWalk.getState().stop(message)
  },
  // A respawn or a switch ended them: the walk goes back to the head without a word.
  dropped: () => {
    if (useCyberspace.getState().walking && useWalk.getState().handed > 0) useWalk.getState().stop()
  },
})

// The walk follows the store: a landing, a failure, or leaving your head
// (a spectation, a respawn, an identity switch, history) all arrive here.
useCyberspace.subscribe((s, prev) => {
  // Down follows the view whether or not you walk, so it is never stale.
  const turned = s.view !== prev.view && refreshDown()
  if (!s.walking) return
  if (!s.atHead()) {
    // Off first, so nothing below comes back through here. The queue goes
    // and a step in flight is cancelled, but the cursor is left alone: it
    // belongs to whatever took the scene (a VIEW, a spectation, BUILD).
    // What the walk owed lands once you are back at your head (THE DRAIN, kept as THE TAIL meanwhile), and your own
    // avatar stands where you stood until it has (`standing`), as after a mode switch: never back at the chain head.
    const owed = owedOf(s)
    clearSettle()
    const stood = owed ? { ...owed.targets[owed.targets.length - 1] } : null
    useCyberspace.setState({ walking: false, ...(stood ? { standing: stood } : {}) })
    dropFall()
    dropRide()
    useWalk.setState({ queue: [], open: null, running: null, handed: 0, behind: 0 })
    dropWalkLanes()
    if (moveBusy() || useCyberspace.getState().plan) endWalkMove('cancelPlan')
    if (owed) drainOwed(owed)
    return
  }
  // An identity switch or a respawn is a different chain: nothing queued
  // belongs to it. A first move's spawn is not: it starts the chain the walk
  // is taking its first step on.
  if (s.identity.pubkey !== prev.identity.pubkey || (prev.events.length > 0 && s.genesisId !== prev.genesisId)) {
    // A key switched or logged out of keeps what its walk owed (THE TAIL), for its next WALK: nothing waits on it here.
    if (s.identity.pubkey !== prev.identity.pubkey) { const owed = owedOf(prev); if (owed) writeTail(owed) }
    useWalk.getState().stop()
    return
  }
  // Under gravity, down follows the view: a turn that changes it holds from now.
  if (turned) turnGravity()
  const w = useWalk.getState()
  // A switch is only for looking (owner, 2026-11-29): nothing is queued. The
  // next step lands in the plane on screen, so its walls are made ready now.
  if (s.plane !== prev.plane) warmWalls(s.plane, s.position)
  // Your head moved mid-fall with none of the walk's own hops in flight:
  // another device's move, or a chain cut short. The fall's hops would start
  // from a place you never were, so it goes, with the walk, back to the head.
  if ((fall !== null || ride !== null) && w.running === null && w.handed === 0 && !samePosition(s.position, prev.position)) {
    w.stop()
    return
  }
  // Your head moved with nothing of the walk's queued: another device's move
  // folded in (the fold leaves a walk's cursor alone). The eye goes to it.
  if (s.position !== prev.position && fall === null && ride === null && w.queue.length === 0 && w.open === null && w.running === null && w.handed === 0 && !samePosition(s.cursor, s.position)) {
    useCyberspace.setState({ cursor: { ...s.position } })
    return
  }
  pump()
})

/**
 * Whether WALK holds a plane switch now (useCyberspace setPlaneGuard). A
 * switch is only for looking, and the next step lands in the plane on screen,
 * whose walls, floors and gravity WALK walks by. Steps already planned, an
 * open segment, a queue, a step on its way, or a fall in the air, were
 * planned on the plane on screen when they were made, and land there: a
 * switch in the middle of them would leave a step landing in a plane other
 * than the one on screen (a jump with P at its height did: the review of
 * #997). So it waits until they are down, as a proof holds it. Then the plane
 * on screen and your head's agree again, and the next step crosses.
 */
export function planeHeld(): boolean {
  return planeHeldWhy() !== null
}

/** planeHeld, in the words the switch shows when it waits: a fall comes down first, steps land first. */
export function planeHeldWhy(): string | null {
  const w = useWalk.getState()
  if (fall !== null) return PLANE_WAITS_FALL
  if (ride !== null) return PLANE_WAITS_STEP
  return w.open !== null || w.queue.length > 0 || w.running !== null || w.handed > 0 ? PLANE_WAITS_STEP : null
}
setPlaneGuard(planeHeldWhy)

// ---------------------------------------------------------------------------
// FLUSH: nothing walked is dropped when the walk ends (movement anchoring, 2026-12-18).

/**
 * Whether the walk has moves of yours not yet on the chain: the open segment
 * (up to ANCHOR_EVERY_MS of walking, now that a walk publishes only on a
 * stop, every 10 s and at walls), closed ones queued or on their way. A fall
 * or a ride still in the air is not counted: it resolves on its own, and
 * leaving WALK ends it as it always has.
 */
export function walkUnlanded(): boolean {
  const w = useWalk.getState()
  return useCyberspace.getState().walking && (w.open !== null || w.queue.length > 0 || w.running !== null || w.handed > 0)
}

/** How long BOARD's flush waits for the walk's last anchor to land, ms (a slow signer included), before boarding regardless. */
export const WALK_FLUSH_MS = 20_000

/**
 * Close the open segment now and wait until everything the walk owes has
 * landed (walkUnlanded false), the walk stopped (a refusal, STOP, an identity
 * switch), or `ms` passed. True when nothing was left unlanded. What BOARD
 * waits on, inside its own press (hud/HyperspacePanel.tsx boardFromAnywhere),
 * THE DRAIN's landing included, so a BOARD just after leaving WALK boards from
 * where you stood: a mode switch never waits (exit, THE DRAIN).
 */
export function flushWalk(ms: number = WALK_FLUSH_MS): Promise<boolean> {
  const owing = (): boolean => walkUnlanded() || draining
  if (!owing()) return Promise.resolve(true)
  if (walkUnlanded()) useWalk.getState().settle()
  return new Promise((resolve) => {
    let finished = false
    const finish = (): void => {
      if (finished) return
      finished = true
      clearTimeout(timer)
      offWalk()
      offCs()
      drainWatchers.delete(look)
      resolve(!owing())
    }
    const look = (): void => { if (!owing()) finish() }
    const timer = setTimeout(finish, ms)
    const offWalk = useWalk.subscribe(look)
    const offCs = useCyberspace.subscribe(look)
    drainWatchers.add(look)
    look()
  })
}

/**
 * THE DRAIN: what the walk still owed when WALK was left by a mode switch
 * (the mode button or ring, the pad's way back, TERRAIN), landed behind it. A mode toggle
 * never refuses or waits (#1202): the switch is made at once, every time, and
 * the walk's moves not yet on the chain, closed where you stood (exit), are
 * proved, signed and published here afterwards, one after another, by the
 * serial way a step takes when the lanes are empty (walkTo). They are kept as
 * THE TAIL first, and the tail follows each landing, so a page closed
 * meanwhile, a refusal, a declined signature or a move of your own that gets
 * there first loses nothing: the next WALK on this chain lands what is left
 * (resumeTail). Nothing is said on screen.
 *
 * | The drain meets | It |
 * |---|---|
 * | everything landed | drops the tail, done |
 * | a step that did not land (refused, declined, cancelled) | stops; the tail keeps the rest |
 * | WALK entered again | stops; WALK lands the rest from the tail (enter, resumeTail) |
 * | a VIEW, BUILD, a spectation, history, the other plane | waits until you are back at your head in the plane it was walked in |
 * | another identity or chain, or a move of the store's that does not settle | stops; the tail keeps the rest |
 * | the head moved elsewhere (another move of yours, another device) | stops and drops the tail: it no longer follows on |
 */
interface Owed { pubkey: string; genesisId: string; plane: number; head: string; targets: Position[] }

/** The drain running now, if any: a newer drain, or WALK entered, ends the one before. */
let drainEpoch = 0
let draining = false
/** Told when a drain ends (flushWalk): its last landing comes before it is over. */
const drainWatchers = new Set<() => void>()

function drainOver(restore = true): void {
  draining = false
  const cs = useCyberspace.getState()
  const st = cs.standing
  if (st !== null) {
    // Landed, it is where you stand already. Not landed (refused, another key, the tail keeps it): your own screen
    // goes back to your chain head, where the chain still has you. WALK entered again takes over from the tail, and
    // draws you where it walks.
    const back = restore && !cs.walking && cs.atHead() && samePosition(cs.anchor, st) && !samePosition(st, cs.position)
    useCyberspace.setState({
      standing: null,
      ...(back ? { anchor: { ...cs.position }, ...(samePosition(cs.cursor, st) ? { cursor: { ...cs.position } } : {}) } : {}),
    })
  }
  for (const w of [...drainWatchers]) w()
}

/** How long a drain step waits for a move of the store's to finish (a cancel settling) before it looks again, ms. */
const DRAIN_IDLE_WAIT_MS = 5_000

// Held where you stood while the drain lands (store standing): what brings the scene home to your head (a landing,
// RETURN out of a VIEW or BUILD, history left) brings it to where you stand instead, before anything is drawn.
useCyberspace.subscribe((s) => {
  const st = s.standing
  if (st === null || s.walking || !draining || !s.atHead() || samePosition(s.anchor, st)) return
  useCyberspace.setState({ anchor: { ...st }, ...(samePosition(s.cursor, s.position) ? { cursor: { ...st } } : {}) })
})

/** Whether the walk's moves are still landing behind a switch (THE DRAIN). */
export function walkDraining(): boolean {
  return draining
}

/**
 * What the walk owes, with the open segment closed where you stand: the
 * queue, in order, from the head it was walked from. Null when nothing.
 */
function owedNow(): Owed | null {
  if (!walkUnlanded()) return null
  clearSettle()
  if (useWalk.getState().open !== null) closeOpen()
  const cs = useCyberspace.getState()
  const targets = useWalk.getState().queue.map((p) => ({ ...p }))
  if (targets.length === 0 || !cs.genesisId || !cs.prevEventId) return null
  return { pubkey: cs.identity.pubkey, genesisId: cs.genesisId, plane: cs.headPlane, head: cs.prevEventId, targets }
}

/** Whether the drain may take its next step: out of WALK, on the chain and plane it was walked in, at your head. */
function drainMayGo(owed: Owed): boolean {
  const cs = useCyberspace.getState()
  return !cs.walking && cs.identity.pubkey === owed.pubkey && cs.genesisId === owed.genesisId &&
    cs.headPlane === owed.plane && cs.plane === owed.plane && cs.atHead() && cs.spectate === null && cs.exploreIndex === null
}

/** Resolves true once nothing of the store's is working on a move, false after `ms` (null: no limit) or once `alive` goes false. */
function moveIdle(ms: number | null, alive: () => boolean): Promise<boolean> {
  if (!stepWaits()) return Promise.resolve(true)
  return new Promise((resolve) => {
    const finish = (v: boolean): void => { if (timer !== null) clearTimeout(timer); off(); resolve(v) }
    const timer = ms === null ? null : setTimeout(() => finish(false), ms)
    const off = useCyberspace.subscribe(() => {
      if (!alive()) finish(false)
      else if (!stepWaits()) finish(true)
    })
  })
}

/** Land `owed` behind the switch (THE DRAIN). Kept as the tail first, so nothing is lost if it never gets to run. */
function drainOwed(owed: Owed): void {
  const my = ++drainEpoch
  draining = true
  writeTail(owed)
  void runDrain(owed, my).finally(() => { if (my === drainEpoch) drainOver() })
}

/** Resolves true once `ready`, false once `gone` (or after `ms`, when given). */
function storeUntil(ready: () => boolean, gone: () => boolean, ms: number | null = null): Promise<boolean> {
  if (gone()) return Promise.resolve(false)
  if (ready()) return Promise.resolve(true)
  return new Promise((resolve) => {
    const finish = (v: boolean): void => { if (timer !== null) clearTimeout(timer); off(); resolve(v) }
    const timer = ms === null ? null : setTimeout(() => finish(false), ms)
    const off = useCyberspace.subscribe(() => {
      if (gone()) finish(false)
      else if (ready()) finish(true)
    })
  })
}

async function runDrain(start: Owed, my: number): Promise<void> {
  let owed = start
  // This step's tries: passing failures, signer failures, and the remote signer's asks for it (DRAIN_STEP_ASKS at
  // most), counted afresh for each step and each time the drain resumes.
  let retry = 0
  let signerRetry = 0
  let asks = 0
  // Quiet timed tries while parked (DRAIN_PARK_TRIES at most), counted afresh as the others are.
  let parked = 0
  const nextStep = (): void => { retry = 0; signerRetry = 0; asks = 0; parked = 0 }
  const alive = (): boolean => my === drainEpoch && drainMayGo(owed)
  // Another key, another chain, or WALK again: the drain is over, and the tail keeps what is left.
  const over = (): boolean => {
    const cs = useCyberspace.getState()
    return my !== drainEpoch || cs.walking || cs.identity.pubkey !== owed.pubkey || cs.genesisId !== owed.genesisId
  }
  for (;;) {
    // Away from your head (a VIEW, BUILD, a spectation, history) or in the other plane: it waits until you are back,
    // however long that is, and you stand where you stood all the while. Only the drain being over ends the wait.
    // Back from away (or from parked), the drain resumes: this step's tries are counted afresh.
    if (!alive()) {
      if (!(await storeUntil(alive, over))) return
      nextStep()
    }
    if (over()) return
    let cs = useCyberspace.getState()
    // Your head moved on: a step of the lanes' that was on its way when WALK was left landed after all, and the drain
    // goes on after it. Or a move of your own went ahead of it (afterDrainStep) to somewhere the walk does not pass:
    // the rest of the walk, from a head that is gone, is let go (never signed on top of your move, never a fork),
    // and you are drawn where your move landed (drainOver).
    if (cs.prevEventId !== owed.head) {
      const at = owed.targets.findIndex((p) => samePosition(p, cs.position))
      if (at < 0) { dropTail(tailKey(owed.pubkey, owed.genesisId)); return }
      owed = { ...owed, head: cs.prevEventId!, targets: owed.targets.slice(at + 1) }
      writeTail(owed)
      nextStep()
    }
    const target = owed.targets[0]
    if (!target) { dropTail(tailKey(owed.pubkey, owed.genesisId)); return }
    if (!(await moveIdle(DRAIN_IDLE_WAIT_MS, alive))) { if (over()) return; continue }
    if (!alive()) continue
    // A move of yours waiting on it or going ahead of it (afterDrainStep): it goes first, and the drain after.
    if (drainShouldYield()) { await drainYieldOver(); continue }
    // Waited: what it waited on may have moved your head (a move of yours landed). Looked at again from the top.
    if (useCyberspace.getState().prevEventId !== owed.head) continue
    // Another tab of this key took the tail over (this one was taken for closed): it lands it, and this tab stops.
    if (!tailMine(owed)) return
    // Never quiet over a move already under way: that one is yours, and shows.
    if (stepWaits()) continue
    // A paid ride or hop is kept for where you stand (store/paidRide.ts): asked first. Resumed, the drain waits for it
    // as for any move; put aside, it waits until you have been away and come back, or what was paid for is gone
    // (signed, or discarded); answered in another tab, the rest of the walk is let go.
    const may = mayLeaveRide()
    if (may !== true) {
      const said = await may
      if (over()) return
      if (said === 'drop') { if (tailMine(owed)) dropTail(tailKey(owed.pubkey, owed.genesisId)); return }
      if (said === 'stay' && !stepWaits()) await storeUntil(() => !alive() || stepWaits() || !paidWaits() || useCyberspace.getState().prevEventId !== owed.head, over)
      continue
    }
    cs = useCyberspace.getState()
    const from = cs.position
    const before = cs.prevEventId
    // Quiet (store quietProof, quietPlan): what the HUD and the pad show stays what it was, so nothing dims, no STOP
    // stands in VIEW's slot, and no word of the drain's proof is said. Put back as it was once the move is over.
    const shown = cs.proof
    const shownRoute = cs.plan
    useCyberspace.setState({ quietProof: shown, quietPlan: shownRoute })
    quietBy = my
    const step = watchStep()
    const abortsAt = quietStepAborts()
    const askedAt = drainSignerAsks()
    capSignerAsks(Math.max(0, DRAIN_STEP_ASKS - asks))
    let stalled = false
    try {
      await cs.walkTo(target, alive)
      // walkTo is back once the proof is under way: its landing (proof, signature, relays) is waited for here, with a
      // backstop: a step that shows no progress for DRAIN_STALL_MS is let go, so nothing of yours waits behind it.
      stalled = !(await stepSettles(my))
      if (stalled) abortQuietStep()
    } finally {
      capSignerAsks(null)
      asks += drainSignerAsks() - askedAt
      step.off()
      endQuiet(my, shown, shownRoute, before)
    }
    const now = useCyberspace.getState()
    if (now.prevEventId === before || !samePosition(now.position, target)) {
      if (over()) return
      // Called off for a move of yours (afterDrainStep) or a plane switch: no failure, taken again after it.
      if (quietStepAborts() !== abortsAt && !stalled) continue
      // Left your head while it was checked (a VIEW, BUILD): tried again once you are back.
      if (!alive()) { retry = 0; continue }
      const said = step.said()
      const verdict = stalled ? 'park' : drainVerdict(said, signerRetry, asks, retry)
      if (verdict === 'declined') {
        // You turned the signature down: the walk is let go, so it is never asked for again hours later.
        dropTail(tailKey(owed.pubkey, owed.genesisId))
        return
      }
      if (verdict === 'refused') return
      if (verdict === 'park') {
        // Nothing more to ask of the signer now (its asks spent, a stuck bunker, a step that hung): you keep standing
        // where you stood, the tail keeps the walk, and the drain tries again on the next natural turn: once you have
        // been away from your head and come back, or WALK again. A move of yours in the meantime goes ahead (above).
        // And quietly on a timer, a few times (nothing said, no toast), so a walk parked in a tab left open still
        // lands: never past a remote signer's two asks for the step (DRAIN_STEP_ASKS), which only a natural turn
        // starts afresh.
        const timed = asks < DRAIN_STEP_ASKS && parked < DRAIN_PARK_TRIES
        const turned = await storeUntil(() => !alive() || useCyberspace.getState().prevEventId !== owed.head, over, timed ? DRAIN_PARK_RETRY_MS : null)
        if (over()) return
        if (!turned) { parked++; retry = 0; signerRetry = 0 }
        continue
      }
      if (isSignerWord(said)) signerRetry++
      await pause(Math.min(DRAIN_RETRY_MAX_MS, DRAIN_RETRY_MS * 2 ** retry), over)
      retry++
      continue
    }
    nextStep()
    if (my !== drainEpoch) return
    // The cursor left at your head (stop) follows you on, so HOP aims from where you stand; one aimed meanwhile stays.
    if (samePosition(now.cursor, from)) useCyberspace.setState({ cursor: { ...now.position } })
    owed = { ...owed, head: now.prevEventId!, targets: owed.targets.slice(1) }
    if (owed.targets.length === 0) { dropTail(tailKey(owed.pubkey, owed.genesisId)); return }
    writeTail(owed)
  }
}

/**
 * What one drain step came to, as the step itself said it: the signing
 * failure it met (lastSigningFailure), else the words its proof or its route
 * ended with, else null (cancelled, or nothing said). Undefined when it never
 * got going (walkTo turned it away before a proof: another move under way,
 * not at your head, the chain in doubt): that is "later", not a refusal.
 * Never a leftover from before the step.
 */
function watchStep(): { said: () => string | null | undefined; off: () => void } {
  const signedAt = lastSigningFailure().seq
  let started = false
  let ended = false
  let words: string | null = null
  const off = useCyberspace.subscribe((s, prev) => {
    if (ended || (s.proof === prev.proof && s.plan === prev.plan)) return
    if (s.proof.status === 'computing') { started = true; return }
    if (!started) return
    ended = true
    const route = s.plan !== null && s.plan.status !== 'running' ? s.plan.message : null
    words = s.proof.message ?? route
  })
  return {
    said: () => {
      const failed = lastSigningFailure()
      if (failed.seq !== signedAt) return failed.message
      return started ? words : undefined
    },
    off,
  }
}

/**
 * The signer not there, as opposed to saying no: its timeouts (a NIP-46 one
 * is SIGNER_STUCK_MESSAGE, one on a big request bigSilenceWords), a head it
 * could not confirm, and any signing failure that is not its explicit
 * refusal (signerRefused): a request lost in transit, a reconnect that
 * failed, a session gone. Tried again once at most, never a snap back.
 */
function isSignerWord(said: string | null | undefined): boolean {
  if (said === SIGNER_GONE_MESSAGE || said === SIGNER_STUCK_MESSAGE || said === HEAD_UNCONFIRMED_SIGNER_MESSAGE) return true
  if (typeof said !== 'string') return false
  if (said.startsWith(BIG_SILENCE_START)) return true
  return said.startsWith(SIGNING_FAILED_PREFIX) && !signerRefused(said)
}
/** How bigSilenceWords begins: a signer that did not answer a big request. */
const BIG_SILENCE_START = bigSilenceWords('it').slice(0, bigSilenceWords('it').indexOf('.') + 1)

/** How many remote signature requests one drain step may make, all its tries together: an Amber or bunker user is asked twice at most. */
export const DRAIN_STEP_ASKS = 2

/** What the drain does after a step that did not land (drainVerdict). */
export type DrainVerdict = 'retry' | 'park' | 'declined' | 'refused'

/**
 * What the drain does after a step that did not land, from what the step
 * itself said (watchStep), the signer's own failures and asks so far for it,
 * and its tries:
 * - `retry`: a passing failure, or a step that never got going, after a
 *   while that doubles (DRAIN_RETRY_MS); the signer not there (isSignerWord:
 *   its timeouts, SIGNER_STUCK_MESSAGE included, a request lost in transit,
 *   a reconnect that failed) once.
 * - `park`: nothing more to ask now (tries or the signer's asks spent,
 *   DRAIN_STEP_ASKS): you keep standing, the tail keeps the walk, and the
 *   drain goes again on the next natural turn, or quietly on a timer
 *   (DRAIN_PARK_RETRY_MS). Never a snap back.
 * - `declined`: the signer's explicit refusal (signerRefused): you turned
 *   the signature down, and the walk is let go.
 * - `refused`: a real refusal (the step does not hold): the tail keeps the
 *   walk for the next WALK, and your screen goes back to the chain head.
 */
export function drainVerdict(said: string | null | undefined, signerRetries: number, asks: number, retries: number): DrainVerdict {
  if (said === SIGNER_ASKS_SPENT_MESSAGE || said === `${SIGNING_FAILED_PREFIX}${SIGNER_ASKS_SPENT_MESSAGE}`) return 'park'
  if (typeof said === 'string' && said.startsWith(SIGNING_FAILED_PREFIX) && signerRefused(said)) return 'declined'
  // The signer on another account: a second ask would only be refused the same way. Parked until it is switched back.
  if (typeof said === 'string' && signerOtherAccount(said)) return 'park'
  if (isSignerWord(said)) return signerRetries >= 1 || asks >= DRAIN_STEP_ASKS ? 'park' : 'retry'
  if (said !== undefined && !passing(said)) return 'refused'
  if (asks >= DRAIN_STEP_ASKS || retries >= DRAIN_RETRY_LIMIT) return 'park'
  return 'retry'
}

/** How long a parked drain waits before it quietly tries its step again on its own, ms (DRAIN_PARK_TRIES times at most). */
export const DRAIN_PARK_RETRY_MS = 2 * 60 * 1000
/** How many quiet timed tries a parked drain makes before only a natural turn (away and back, WALK again) wakes it. */
export const DRAIN_PARK_TRIES = 3

/** How long a drain step may show no progress at all (no change to its proof or its route) before it is let go, ms. */
export const DRAIN_STALL_MS = 2 * 60 * 1000

/**
 * Resolves true once the drain's step is over (nothing of the store's busy on
 * a move), or the drain itself is; false when the step shows no progress for
 * DRAIN_STALL_MS (a signer that never answers, a proof that never comes).
 */
function stepSettles(my: number): Promise<boolean> {
  if (!moveBusy()) return Promise.resolve(true)
  return new Promise((resolve) => {
    let timer = setTimeout(() => finish(false), DRAIN_STALL_MS)
    const finish = (v: boolean): void => { clearTimeout(timer); off(); resolve(v) }
    const off = useCyberspace.subscribe((s, prev) => {
      if (my !== drainEpoch || !moveBusy()) { finish(true); return }
      if (s.proof !== prev.proof || s.plan !== prev.plan) {
        clearTimeout(timer)
        timer = setTimeout(() => finish(false), DRAIN_STALL_MS)
      }
    })
  })
}

/** Which drain made the store quiet (quietProof), so only it ends that. */
let quietBy = -1

/** The drain's move is over: what the HUD and the pad show is what they showed before it, and nothing of it is said. */
function endQuiet(my: number, shown: ProofState, route: MovePlan | null, head: string | null): void {
  if (quietBy !== my) return
  quietBy = -1
  const cs = useCyberspace.getState()
  if (cs.quietProof === null) return
  // A route from before the step is put back only from the head it was planned at: one the step landed under is
  // for a head that is gone, and is cleared.
  const keep = cs.prevEventId === head ? route : null
  useCyberspace.setState({ quietProof: null, quietPlan: null, ...(moveBusy() ? {} : { proof: shown, plan: keep, pendingTarget: null }) })
}

/** The first wait before a drain step that failed for a passing reason is tried again, ms; it doubles each time up to DRAIN_RETRY_MAX_MS. */
export const DRAIN_RETRY_MS = 2_000
export const DRAIN_RETRY_MAX_MS = 60_000
/** How many times a passing failure is tried again (about 8 minutes in all) before the tail keeps it for the next WALK. */
export const DRAIN_RETRY_LIMIT = 12

/**
 * Whether a drain step failed for a reason that passes (the store's words for
 * it, or none): the relays could not confirm the head, the chain was being
 * read or caught up, another tab was saving, the signer did not answer in
 * time (SIGNER_GONE_MESSAGE, once: drainTriesAgain). Anything else (a stuck
 * bunker, a declined signature, a refusal, a proof that did not check) is not
 * tried again.
 */
export function passing(message: string | null): boolean {
  return message === null || PASSING_WORDS.has(message)
}
const PASSING_WORDS: ReadonlySet<string> = new Set([
  HEAD_RETRYING_MESSAGE, HEAD_UNCONFIRMED_MESSAGE, HEAD_UNCONFIRMED_SIGNER_MESSAGE, CATCHING_UP_MESSAGE, CATCH_UP_STUCK_MESSAGE,
  ROWS_DOWN_MESSAGE, ROWS_WIPED_MESSAGE, OTHER_TAB_SAVING_MESSAGE, CHAIN_SYNC_MESSAGE, CHECKING_RELAYS_MESSAGE, WAITING_SIGNER_MESSAGE,
  SIGNER_GONE_MESSAGE,
])

/** Resolves after `ms`, or as soon as `gone` (looked at on every store change). */
function pause(ms: number, gone: () => boolean): Promise<void> {
  return new Promise((resolve) => {
    const finish = (): void => { clearTimeout(timer); off(); resolve() }
    const timer = setTimeout(finish, ms)
    const off = useCyberspace.subscribe(() => { if (gone()) finish() })
  })
}

/** The drain stops where it is (WALK entered again): what it had not landed is in the tail. True when one was running. */
function abortDrain(): boolean {
  const was = draining
  // A move of yours waiting on the drain's signature goes with it: entering WALK calls it off, as it does a move
  // of yours under way (enter, cs.cancel).
  cancelWaitingMoves()
  drainEpoch++
  capSignerAsks(null)
  // Quiet no more: what comes next (WALK) shows its own steps.
  if (quietBy !== -1) { quietBy = -1; useCyberspace.setState({ quietProof: null, quietPlan: null }) }
  if (was) drainOver(false)
  return was
}

/**
 * The page put away (hidden, or closing): the open segment closes now, so its
 * proof starts at once instead of after WALK_SETTLE_MS of stillness, and a
 * tab that stays alive in the background lands it (THE TAIL, below, keeps
 * what is still owed for the next visit, in case it does not).
 */
export function flushOnHide(): void {
  if (!useCyberspace.getState().walking) return
  if (useWalk.getState().open !== null) useWalk.getState().settle()
  saveTail()
}

/**
 * THE TAIL: what the walk still owed when the page was put away, when WALK
 * was left (THE DRAIN keeps it as it lands), or when its key was switched or
 * logged out of, kept on this device, so a page closed before its last
 * anchor landed (a proof takes a moment; a closing page gives none), or a
 * drain that could not finish, loses no movement. The next WALK on this
 * chain, from where it stood, queues those anchors again and lands them
 * (resumeTail), as if the page had stayed open. Each was a clear,
 * affordable hop from the one before it when it was walked.
 *
 * One record, the newest, for one chain: its key, its spawn, its plane, the
 * head it was walked from, and the anchors in order. Kept in localStorage
 * because a closing page can still write that, and only that, for certain.
 * Gone once it is resumed by WALK under its own key, once the walk or the
 * drain that wrote it has landed everything, or when it is older than
 * TAIL_RESUME_MS when WALK is entered. One record a key and chain (tailKey),
 * stamped with the tab that wrote it and when: another tab of the same key
 * leaves a tail alone while the tab that wrote it is alive (TAB_ALIVE_MS).
 */
export const TAIL_PREFIX = 'onosendai:walk-tail:'
/** Where the tail of `pubkey`'s chain `genesisId` is kept: one record a key and chain, so one key's never overwrites another's. */
export function tailKey(pubkey: string, genesisId: string): string {
  return `${TAIL_PREFIX}${pubkey}:${genesisId}`
}
/**
 * How long a tail outlives the tab that held it and still lands when WALK
 * is entered, ms, counted from the last time that tab stamped it (it does so
 * while alive, every TAB_BEAT_MS, and when it closes). Older, it is let go and
 * the chain head stands: no move walked long ago comes back to be signed out
 * of the blue. A tail this tab holds never ages out. It is on this device by
 * being in localStorage.
 */
export const TAIL_RESUME_MS = 10 * 60 * 1000

/** This page's own name, so another tab with the same key can tell a tail this page is still landing (TAB_ALIVE_MS). */
export const TAB_ID = Math.random().toString(36).slice(2, 10) + Date.now().toString(36)
/** Where each tab with a tail says it is alive, and when it last said so. */
export const TAB_BEAT_PREFIX = 'onosendai:walk-tab:'
/** How often a tab with a tail of its own says it is alive, ms. */
export const TAB_BEAT_MS = 5_000
/**
 * How long after it last said so a tab is taken as alive, ms: past a hidden
 * tab's slowest timers (a browser runs them once a minute after a while), so a
 * tab in the background is never taken for gone. A closed page says it is gone.
 */
export const TAB_ALIVE_MS = 90_000

interface Tail { pubkey: string; genesisId: string; plane: number; head: string; targets: Array<[string, string, string]>; t: number; tab: string }

/** The tails this page wrote (their keys) and has not let go: only those does its landing clear. */
const written = new Set<string>()
/** WALK entering, about to resume the tail: its reset of the queue is not the walk landing everything. */
let tailHeld = false
let beatTimer: ReturnType<typeof setInterval> | null = null

function tailStorage(): Storage | null {
  try { return typeof localStorage !== 'undefined' ? localStorage : null } catch { return null }
}

/** This tab says it is alive, and keeps saying so while it holds a tail or drains one. */
function beat(): void {
  try { tailStorage()?.setItem(TAB_BEAT_PREFIX + TAB_ID, String(Date.now())) } catch { /* nothing to say it with */ }
  if (beatTimer === null && typeof setInterval === 'function') {
    beatTimer = setInterval(() => {
      if (written.size === 0 && !draining) { quietBeat(); return }
      try { tailStorage()?.setItem(TAB_BEAT_PREFIX + TAB_ID, String(Date.now())) } catch { /* as above */ }
      touchTails()
    }, TAB_BEAT_MS)
  }
}

/**
 * This tab's tails are still this tab's, now: each is stamped with the time
 * again, so a tail's age is from the last time the tab holding it was alive
 * (a page that closes or dies stops stamping), never from when it was walked.
 * A drain that waits an hour in VIEW never ages out from under its tab.
 */
function touchTails(): void {
  const store = tailStorage()
  if (!store) return
  for (const key of written) {
    try {
      const raw = store.getItem(key)
      if (raw === null) continue
      const tail = JSON.parse(raw) as Tail
      if (tail.tab !== TAB_ID) continue
      tail.t = Date.now()
      store.setItem(key, JSON.stringify(tail))
    } catch { /* kept as it was */ }
  }
}

/** Nothing of this tab's to land: it stops saying it is alive, and says it is gone. */
function quietBeat(): void {
  if (beatTimer !== null) { clearInterval(beatTimer); beatTimer = null }
  try { tailStorage()?.removeItem(TAB_BEAT_PREFIX + TAB_ID) } catch { /* nothing to remove */ }
}

/** Whether tab `tab` (another page with the same key) is alive and landing its tail: it said so within TAB_ALIVE_MS. */
function tabAlive(tab: string): boolean {
  if (tab === TAB_ID) return true
  let raw: string | null = null
  try { raw = tailStorage()?.getItem(TAB_BEAT_PREFIX + tab) ?? null } catch { raw = null }
  const at = raw === null ? NaN : Number(raw)
  return Number.isFinite(at) && Date.now() - at < TAB_ALIVE_MS
}

function writeTail(owed: Owed): void {
  const store = tailStorage()
  if (!store || owed.targets.length === 0) return
  const key = tailKey(owed.pubkey, owed.genesisId)
  const tail: Tail = { pubkey: owed.pubkey, genesisId: owed.genesisId, plane: owed.plane, head: owed.head, targets: owed.targets.map((p) => [p.x.toString(), p.y.toString(), p.z.toString()]), t: Date.now(), tab: TAB_ID }
  try { store.setItem(key, JSON.stringify(tail)); written.add(key); beat() } catch { /* full or refused: nothing kept, as before */ }
}

/** Whether the tail of `owed`'s chain on record is still this page's: another tab that took it over lands it, and this one stops. */
function tailMine(owed: Owed): boolean {
  let raw: string | null = null
  try { raw = tailStorage()?.getItem(tailKey(owed.pubkey, owed.genesisId)) ?? null } catch { return true }
  if (raw === null) return true
  try { return (JSON.parse(raw) as Tail).tab === TAB_ID } catch { return true }
}

/** What the walk owes now, as `cs` has the chain (walkUnlanded): the queue and the open segment's end. */
function owedOf(cs: { identity: { pubkey: string }; genesisId: string | null; prevEventId: string | null; headPlane: number }): Owed | null {
  const w = useWalk.getState()
  const targets = [...w.queue, ...(w.open ? [w.open.end] : [])].map((p) => ({ ...p }))
  if (targets.length === 0 || !cs.genesisId || !cs.prevEventId) return null
  return { pubkey: cs.identity.pubkey, genesisId: cs.genesisId, plane: cs.headPlane, head: cs.prevEventId, targets }
}

/** Keep what the walk owes now (walkUnlanded), or nothing. */
export function saveTail(): void {
  if (!walkUnlanded()) return
  const owed = owedOf(useCyberspace.getState())
  if (owed) writeTail(owed)
}

function dropTail(key: string): void {
  written.delete(key)
  try { tailStorage()?.removeItem(key) } catch { /* nothing to drop */ }
  if (written.size === 0 && !draining) quietBeat()
}

/** Tails no tab is landing and too old to land (TAIL_RESUME_MS), of any key: let go, so none piles up on this device. */
function pruneTails(store: Storage): void {
  const keys: string[] = []
  const beats: string[] = []
  try {
    for (let n = 0; n < store.length; n++) {
      const k = store.key(n)
      if (k === null) continue
      if (k.startsWith(TAIL_PREFIX)) keys.push(k)
      else if (k.startsWith(TAB_BEAT_PREFIX) && k !== TAB_BEAT_PREFIX + TAB_ID) beats.push(k)
    }
  } catch { return }
  for (const k of keys) {
    let tail: Tail | null = null
    try { tail = JSON.parse(store.getItem(k) ?? 'null') as Tail | null } catch { tail = null }
    // A tab alive holds its own (this one included): never aged out from under it.
    if (tail !== null && typeof tail.tab === 'string' && tabAlive(tail.tab)) continue
    if (tail !== null && typeof tail.t === 'number' && Date.now() - tail.t <= TAIL_RESUME_MS) continue
    dropTail(k)
  }
  // A tab that died without saying so (no pagehide) leaves its heartbeat: let go once it is past TAB_ALIVE_MS.
  for (const k of beats) if (!tabAlive(k.slice(TAB_BEAT_PREFIX.length))) { try { store.removeItem(k) } catch { /* left */ } }
}

/**
 * WALK entered: the tail kept for this key and chain, walked from where it
 * stands now (its head, or one of the tail's own anchors that landed before
 * the page closed), is queued again from there and lands, when it is recent
 * (TAIL_RESUME_MS) and no other tab alive is landing it (TAB_ALIVE_MS).
 * Anything else is let go, and the chain head stands.
 */
function resumeTail(): void {
  const store = tailStorage()
  if (!store) return
  pruneTails(store)
  const cs = useCyberspace.getState()
  if (!cs.genesisId) return
  const key = tailKey(cs.identity.pubkey, cs.genesisId)
  let raw: string | null = null
  try { raw = store.getItem(key) } catch { raw = null }
  if (!raw) return
  let tail: Tail
  try { tail = JSON.parse(raw) as Tail } catch { dropTail(key); return }
  if (!Array.isArray(tail?.targets) || typeof tail.t !== 'number') { dropTail(key); return }
  // Another tab of this key, alive, is landing it: left to that tab, never landed twice (a fork).
  if (typeof tail.tab === 'string' && tail.tab !== TAB_ID && tabAlive(tail.tab)) return
  // A paid hop is under way from here: what was owed stays kept beside it, for if it does not land.
  if (paidMoveBusy()) return
  dropTail(key)
  // Held by a tab that is gone, and not stamped by it for long (TAIL_RESUME_MS): the chain head stands, and no move
  // comes back to be signed out of the blue. This tab's own is never too old: it was alive all along.
  if (tail.tab !== TAB_ID && Date.now() - tail.t > TAIL_RESUME_MS) return
  if (tail.pubkey !== cs.identity.pubkey || tail.genesisId !== cs.genesisId || tail.plane !== cs.headPlane || cs.plane !== cs.headPlane) return
  let targets: Position[]
  try { targets = tail.targets.map(([x, y, z]) => ({ x: BigInt(x), y: BigInt(y), z: BigInt(z) })) } catch { return }
  const landed = cs.prevEventId === tail.head ? -1 : targets.findIndex((p) => samePosition(p, cs.position))
  if (cs.prevEventId !== tail.head && landed < 0) return
  const rest = targets.slice(landed + 1)
  if (rest.length === 0) return
  useWalk.setState({ queue: rest, behind: rest.length })
  useCyberspace.setState({ cursor: { ...rest[rest.length - 1] } })
  // This tab's now: another tab of the key sees it is being landed here.
  writeTail({ pubkey: cs.identity.pubkey, genesisId: cs.genesisId, plane: cs.headPlane, head: cs.prevEventId!, targets: rest })
  pump()
}

// The page that wrote the tail landed everything after all (it stayed open in the background): it is not owed any more.
// Only the walk of the key that wrote it, and never while THE DRAIN carries it (it drops it itself).
useWalk.subscribe(() => {
  if (written.size === 0 || draining || tailHeld) return
  const cs = useCyberspace.getState()
  if (!cs.walking || !cs.genesisId || walkUnlanded()) return
  const key = tailKey(cs.identity.pubkey, cs.genesisId)
  if (written.has(key) && !paidMoveBusy()) dropTail(key)
})

if (typeof document !== 'undefined' && typeof document.addEventListener === 'function') {
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden') flushOnHide() })
}
if (typeof window !== 'undefined' && typeof window.addEventListener === 'function') {
  // Closing: this tab says it is gone, so another tab of the key may land what it kept. Back from the cache: alive again.
  window.addEventListener('pagehide', () => {
    flushOnHide()
    // Its tails stamped now, the last time this tab was alive: they age from here.
    touchTails()
    try { tailStorage()?.removeItem(TAB_BEAT_PREFIX + TAB_ID) } catch { /* nothing to remove */ }
  })
  window.addEventListener('pageshow', (e) => { if ((e as PageTransitionEvent).persisted && (written.size > 0 || draining)) beat() })
}

/** Whether `ahead` events ahead (store/walkAhead.ts) shows the LOSING SYNC warning at all. */
export function losingSync(ahead: number): boolean {
  return ahead >= SYNC_WARN_AT
}

// DEV window handle, the house pattern (__store): how far behind the walk
// is, for the headless measurement of WALK (scene/WalkProbe.tsx).
if (import.meta.env.DEV && typeof window !== 'undefined') {
  ;(window as unknown as { __walkBehind?: () => number; __walk?: unknown }).__walkBehind = () => useWalk.getState().behind
  ;(window as unknown as { __walk?: unknown }).__walk = useWalk
  ;(window as unknown as { __walkFall?: unknown }).__walkFall = fallState
}
