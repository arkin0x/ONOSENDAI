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
 * Presses in one direction make one move, not one each (arkinox,
 * 2026-10-13). While you keep walking the same way, each press extends one
 * open segment and the view goes to its new end at once; the segment closes,
 * and is queued to be proved, when you turn, when you have been still for
 * WALK_SETTLE_MS, or when one more step would make it cost more than about
 * WALK_SEGMENT_BUDGET_MS of this machine's compute (segmentAffordable). A
 * hop's cost is path-independent (the per-axis LCA of its two ends), so the
 * one straight hop is never dearer than the steps it replaces, and a long
 * straight walk is a few hops instead of a proof per press.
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
 * | a press walks you off a floor (higher than a step-down) | that press's segment closes where you step off, a normal hop, proved now; the fall starts there |
 * | the fall | nothing: an animation on this device at WALK_GRAVITY, with the geometry the walls knew when it began |
 * | (A) it lands on a floor that holds you | one hop, from where it left off to the landing |
 * | (B) a press moves you in mid-air, the way you face as on the ground (a diagonal included) | one hop to that mid-air point; the fall goes on from there |
 * | (C) it reaches the last gibson a hop can afford | one hop there, and you hover (Hard Mode Gravity only: see below) |
 * | (D) gravity goes off mid-fall | one hop to where you are, and you float |
 * | Up (Space, R, the pad's JUMP) standing | a jump of 5 (JUMP_HEIGHT): back where it left, nothing; anywhere else, as a fall |
 * | (F) a fresh JUMP press in the air: falling, after a jump, or in a bounce's arc | a double jump of 3 (DOUBLE_JUMP_HEIGHT) from where you are, never lowering the arc, once until the next landing (a bounce's included): nothing of its own, the arc just goes on; where it comes down is published as any fall's landing |
 * | Down, or a held Up off a floor | nothing: no flying |
 * | (E) a landing on a face with `bounce` (EXPERIMENTAL, lib/walkBounce.ts) | the landing's hop, only when it is somewhere new: one hop straight from the landing before it, however you steered in the air, while that hop is affordable (else the steer points, as (B)); the launch is the next arc of the same fall, so bouncing in place makes nothing. Down just before the landing absorbs it: it lands as (A) |
 * | riding a moving object (an `anim` that moves without turning: the ride, below) | nothing while in contact; ONE hop from the boarding spot when contact ends; nothing at all when STOP or a switch out of WALK cancels it (back on the boarding spot) |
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

import { create } from 'zustand'
import { estimateHopCost } from 'cyberspace-core'
import { HOP_AXIS_BUDGET_MS, projectCantorMs, recommendedHopHeight, useCalibration } from '../lib/calibration'
import { withinWalkHop } from '../lib/walkSidestep'
import { moveDirection, type MoveName } from '../lib/moves'
import { verticalAlong } from '../lib/walkKeys'
import { clampAxis, stepFor, type AxisDirection, type AxisName, type Position } from '../lib/space'
import { WORLD_DOWN, atHeight, heightOf, raised, sameDir, upOf, viewDown } from '../lib/walkDown'
import { AIM_CHANGED_MESSAGE, MAX_COMPUTE_HEIGHT, PLANE_WAITS_FALL, PLANE_WAITS_STEP, checkWalkLanes, dropWalkLanes, samePosition, setPlaneGuard, setWalkLaneHooks, useCyberspace } from './useCyberspace'
import { BRIEF_TOAST_MS, useToast } from './useToast'
import { bodyRise, standing, walkStep, type WalkStep } from './walkStep'
import { walkerBody } from './walkBody'
import { planWalkMove, walkHeading, type Stepper, type WalkHeading } from '../lib/walkSlide'
import { anyBounce, carMotion, carOf, floorPad, movesWalkers, movingNear, setWallTime, stepLimit, takeWallWait, wallBoxes, wallItemsAt, wallMotionGen, wallShift, wallsBuilt, wallsMove, warmWalls, type WallItem } from './walkWalls'
import { worldNow } from '../lib/worldClock'
import { longestCycle } from '../lib/walkMotion'
import { DOUBLE_JUMP_SPEED, JUMP_HEIGHT, JUMP_SPEED, WALK_GRAVITY, arcApex, arcHeight, arcPeak, arcSpeed, fallLimit, fallReach, jumpRise, launchSpeed, loadGravity, loadHardGravity, nothingCatches, canStillLand, reachedHeight, saveGravity, saveHardGravity, type FallLimit, type RescueBox } from './walkGravity'
import { bounceStrength, launchHeight } from '../lib/walkBounce'
import { sfx } from '../lib/sfx'
import { walkFacing, walkFall, walkFallUp } from '../lib/walkEye'
import { heldNow, holdReleaseAll } from './walkHold'
import { noteWallContact } from './wallHint'
import { noteHeldAtEdge } from '../terrain/stayLock'
import { FLUID_EASE_FROM, FLUID_LINE_SLACK, onLine } from '../lib/fluidWalk'
import { countingLanes, laneRecord } from '../lib/walkLaneStats'
import { walkNow } from '../lib/stallDt'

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
   * Fluid WALK (store/walkFluid.ts): the gibsons walked since `from`, in
   * order. The segment grows while one straight hop stays within
   * FLUID_LINE_SLACK of all of them (lib/fluidWalk.ts onLine), instead of
   * while the heading stays the same. Absent in the step WALK.
   */
  cells?: Position[]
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
   * store/startMode.ts) never falls, makes a hop or turns gravity off
   * before the player does anything.
   */
  enter: (opts?: { noFall?: boolean }) => void
  /** Stop the walk and go back to HOP. The pad's way out, back to the mode WALK came from, is padMode `leaveWalk`. */
  exit: () => void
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
   * off go along the view's up when `view` (Space, C, the pad's JUMP and
   * DOWN), else the camera's own (R, F): lib/walkKeys.ts verticalAlong.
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

/** Why WALK stopped when the plane on screen changed before a step was signed: nothing was sent. */
export const WALK_AIM_CHANGED_MESSAGE = 'WALK stopped: the plane on screen changed before that step was signed, so it was not sent. Step again to walk on from here.'

/** Something of the store's is still working on a move: a proof, a route, a cloud job. */
function moveBusy(): boolean {
  const s = useCyberspace.getState()
  return s.proof.status === 'computing' || s.plan?.status === 'running' || s.cloud.status !== 'idle'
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
    if (get().gravity === on) return
    saveGravity(on)
    set({ gravity: on })
    if (!useCyberspace.getState().walking) return
    useToast.getState().show({ label: 'GRAVITY', meta: on ? 'ON' : 'OFF', mark: 'walk', ms: BRIEF_TOAST_MS })
    // (D): the fall ends where it is, one hop there.
    // Gravity off while riding: contact ends, one hop to where you are (the ride, below).
    if (!on) { if (fall) endFall(reachedPoint(fall, nowMs())); else if (ride) endRide(useCyberspace.getState().cursor); return }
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
    set({ queue: [], open: null, running: null, handed: 0, behind: 0, from: 'hop' })
    refreshDown()
    if (get().gravity && !opts?.noFall) fallIfAirborne()
  },

  exit: () => {
    if (!useCyberspace.getState().walking) return
    forgetWaitingMove()
    get().stop()
    useCyberspace.setState({ walking: false })
  },

  stop: (message = null) => {
    const cs = useCyberspace.getState()
    // A press waiting for walls on their way (waitedForWalls) is never made after a STOP.
    forgetWaitingMove()
    clearSettle()
    // Whatever is held stops walking too (review of #651): a STOP, or a step
    // that did not land, is never walked on by a held key or pad key.
    holdReleaseAll()
    // A fall not yet resolved has made nothing: it goes with the queue. So
    // does a ride: you are back where the chain has you, the boarding spot.
    dropFall()
    dropRide()
    set({ queue: [], open: null, running: null, handed: 0, behind: 0 })
    // Whatever is in flight goes too: the lanes, a proof is killed, a route
    // abandoned, a cloud flow ended the way X ends it (cancel). What was
    // signed and landed stays.
    dropWalkLanes()
    if (moveBusy() || cs.plan) cs.cancel()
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
    // A press waiting for walls on their way (waitedForWalls) goes first; a
    // held key's repeats meanwhile are not stacked behind it.
    if (againWhenBuilt) return
    const axes = cs.screenAxes ?? cs.axes()
    // Space and C go along the view's up, R and F the camera's (lib/walkKeys.ts).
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
      if (gravity) fallIfAirborne()
      if (gravity && !fall && !ride) padLaunch(next, heightOf(next, g) > heightOf(from, g), items)
      return
    }
    // A segment is one heading: a step up or down a stair keeps it open, so
    // a flight is one hop (the same work per axis as its steps, in fewer
    // events). A diagonal heading is two axes, still one hop; a slide along a
    // wall is a heading of its own, so a long slide is one hop too.
    // A segment never grows across a line above h12: the press that crosses it is a step of its own, which a
    // 1-gibson step signs as one sidestep down the lanes (lib/walkSidestep.ts; arkinox, RULED 2026-12-06).
    if (open && sameHeading(open, move.along, side) && segmentAffordable(open.from, next, cs.plane) && withinWalkHop(open.from, next)) {
      // On the same way: the open segment grows.
      set({ open: { ...open, end: next } })
    } else {
      // A turn, or one step more than a segment may cost: the open one goes to
      // be proved and this step starts the next.
      if (open) closeOpen()
      set({ open: { axis: move.along.axis, dir: sign, ...(side ? { side } : {}), from, end: next } })
      if (open) pump()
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

/**
 * What a fluid WALK crossing did (fluidCross): moved one step, from where
 * to where; held by a wall (`by`) or by the edge safety; or waiting for
 * walls on their way, to be asked again next frame.
 */
export type FluidCross = { kind: 'moved'; from: Position; to: Position } | { kind: 'held'; by: boolean } | { kind: 'wait' }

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
 */
export function fluidCross(main: AxisDirection, side: AxisDirection | null, edgeSafe = false, probe = false): FluidCross {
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
  const gravity = useWalk.getState().gravity
  const g = gravity ? down : WORLD_DOWN
  const { open } = useWalk.getState()
  const from = walkFrom()
  const items = wallItemsAt(cs.plane, from)
  takeWallWait()
  const stands = gravity ? (at: Position): boolean => standing(at, items, true, g) : undefined
  const move = planWalkMove(from, heading, stepFor(cs.scaleExp), stepperFor(items, gravity, g), { stands, down: g })
  if (takeWallWait()) return { kind: 'wait' }
  if (!move.along || samePosition(move.to, from)) {
    if (move.by) wallChip(move.by)
    return { kind: 'held', by: move.by !== null }
  }
  if (edgeSafe && stands && !stands(move.to) && stands(from)) return { kind: 'held', by: false }
  if (probe) return { kind: 'moved', from, to: move.to }
  if (move.by) wallChip(move.by)
  const next: Position = { ...move.to }
  // Riding: as a press's step (rideStep).
  if (ride) {
    rideStep(next, items)
    if (gravity) fallIfAirborne()
    if (gravity && !fall && !ride) padLaunch(next, heightOf(next, g) > heightOf(from, g), items)
    return { kind: 'moved', from, to: next }
  }
  // Never across a line above h12, as for a press (lib/walkSidestep.ts).
  const budget = open !== null && segmentAffordable(open.from, next, cs.plane) && withinWalkHop(open.from, next)
  if (open && open.cells && budget && onLine(open.from, open.cells, next)) {
    setOpen({ ...open, end: next, cells: [...open.cells, next] })
  } else {
    if (open) closeOpen()
    setOpen({ axis: move.along.axis, dir: move.along.dir, ...(move.side ? { side: move.side } : {}), from, end: next, cells: [next] })
    if (open) pump()
  }
  useCyberspace.setState({ cursor: { ...next } })
  armSettle()
  if (gravity) fallIfAirborne()
  if (gravity && !fall) padLaunch(next, heightOf(next, g) > heightOf(from, g), items)
  return { kind: 'moved', from, to: next }
}

function setOpen(open: WalkSegment): void {
  useWalk.setState({ open })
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
  saveGravity(false)
  useWalk.setState({ gravity: false })
  useToast.getState().show({ ...GRAVITY_OFF_VOID, mark: 'walk', ms: BRIEF_TOAST_MS * 2 })
  return true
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
  const hadOpen = useWalk.getState().open !== null
  if (hadOpen) closeOpen()
  fall = { down: g, anchor: { ...from }, waypoints: [], h0: heightOf(from, g), t0: nowMs(), v0, top, bottom, lands, peak: arcPeak(v0, Number(top)), topN: 0, bottomN: 0, base: 0, topSince: 0, air: null, items, plane, launch: null, doubled: false, unsure: false, rescue: null, rescuedAt: Number.NEGATIVE_INFINITY, moving: items.some(wallsMove), gen: wallMotionGen() }
  syncFall(fall)
  walkFall.active = true
  walkFall.offset = 0
  eyeAlong(g)
  useWalk.setState({ falling: true })
  useCyberspace.setState({ cursor: { ...from } })
  if (hadOpen) pump()
}

/** Under gravity, off a floor with somewhere to fall: the fall begins from the walk's end. */
function fallIfAirborne(): void {
  const cs = useCyberspace.getState()
  const walk = useWalk.getState()
  if (!cs.walking || fall || !walk.gravity) return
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
  if (nothingCatches(limit) && !walk.hardGravity && !rescuable(from, items, g, 0, 0, true, -limit.drop) && gravityOffOverVoid()) return
  beginFall(from, 0, 0n, -limit.drop, limit.lands, items, cs.plane, g)
}

/** Up under gravity: a jump of JUMP_HEIGHT from the floor you stand on, against gravity, under any ceiling. Off a floor, nothing. */
function jump(from: Position): void {
  const cs = useCyberspace.getState()
  const items = wallItemsAt(cs.plane, from)
  const g = down
  takeWallWait()
  const stands = standing(from, items, true, g)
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
  if (!f.lands && !f.unsure && now - f.rescuedAt >= RESCUE_MS && !useWalk.getState().hardGravity && lostInAir(f, now, r, t) && gravityOffOverVoid()) {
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
  if (f.launch && (f.waypoints.length === 0 || segmentAffordable(f.launch, final, f.plane))) return samePosition(final, f.launch) ? [] : [{ ...final }]
  const hops = f.waypoints.slice()
  if (!samePosition(final, f.anchor)) hops.push({ ...final })
  return hops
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
 * until you lose contact with the moving object. simple as that"). Under
 * GRAVITY, a walker on a face of an object that moves without turning
 * (lib/walkMotion.ts: `slide`, `orbit`, `lift`, `path`) goes where it goes,
 * whether it is a shard placed on its own or a part of one, beside a still
 * base (DECK-0003 §1.9; walkWalls WallItem `host`): the same rules hold for
 * both, and the car is the moving part, never its host:
 *
 * | What happens | What the chain gets |
 * |---|---|
 * | contact: a step, a landing, or the object coming up under you | the segment that brought you closes there, a normal hop (the boarding spot) |
 * | riding: the object moves, and steps that keep you on it | nothing: the cursor (and the eye) go with it, whole gibson by whole gibson, from the frame's walls (walkWalls setWallTime) |
 * | contact ends: a step off, the object going from under you, a jump, a launch, gravity off, a turn of the view that changes down | ONE hop, from the boarding spot to where contact ended, proved and signed as any step; a fall that follows publishes its landing as any fall does |
 * | a ride long enough that its one hop would cost more than the walk's segment budget (segmentAffordable) | nothing yet: the last point that was affordable is held as a waypoint on this device, and the ride goes on from there (one waypoint per segment budget, never one per gibson; a ride back within reach of an earlier waypoint forgets the ones after it). Contact ending publishes them in order, then the hop to where it ended |
 * | STOP (X, the pad's STOP) | the ride is cancelled (arkinox, 2026-12-02: "if you press stop, you should return to your pre ride position"): nothing for it is published, and you are back on the boarding spot. The steps that brought you there go on and land; a second STOP stops them as any STOP does |
 * | leaving WALK or TERRAIN for another mode: the pad's way, a mode key, the mode button's ring (arkinox, 2026-12-02: "if you switch to VIEW, that should be like pressing stop") | a STOP first (store/padMode.ts rideOff): back on the boarding spot, and the switch goes on, unless the steps that brought you there are still landing: then WALK stays for that press so they can land, and the next press leaves as it always does |
 * | closing the tab, BUILD, an identity switch, another device moving you, anything else that ends WALK | the ride goes with the queue, as a fall in the air does: nothing of it was published, so you are back on the chain's spot (the boarding spot once the steps there have landed) |
 *
 * After a STOP you stand where you boarded, where the object was then: with
 * it gone on, nothing holds you there until your next press (which falls,
 * as off any edge) or the object comes back to you and carries you again,
 * as after a reload mid-ride.
 *
 * A step on the object is planned against its walls where they are this
 * frame, so you walk about on a moving floor as on a still one. A face of a
 * still wall over you holds the carry where it is (a ceiling): the object
 * goes on through you (DECK-0003 §1.14: motion never shuts a walker in), and
 * you wait there, publishing nothing, until it comes back to you and carries
 * you again; only if it has not come back within one cycle of its slowest
 * motion, or HELD_WAIT_MAX_S, whichever is shorter, does contact end there,
 * and you fall. A wall beside you that holds
 * a sideways carry ends contact once the object is out from under you, as
 * any edge. Your facing never turns with
 * it, and leaving it keeps no speed (§1.14 note). Others see you where your
 * last hop put you until the ride's hop lands, as during a fall.
 */
interface Ride {
  /** The object carrying you. */
  item: WallItem
  /** Where its walls stood when it last carried you, whole gibsons from rest (walkWalls wallShift). */
  shift: Position
  /** The boarding spot: where a STOP puts you back (cancelRide). */
  start: Position
  /** A long ride's waypoints, oldest first, held on this device (not queued, not published) until contact ends: each within the segment budget of the one before it, from `start`. */
  hops: Position[]
  /** Where the ride's hop starts: the boarding spot, or the last waypoint. */
  anchor: Position
  /** The last point of the ride, which the hop from `anchor` could afford. */
  last: Position
  /**
   * When a still face over you held the carry (Unix seconds), or null: the
   * ride waits where it held you, publishing nothing, while the object goes
   * on through you, and carries you again when it comes back to you; after
   * one cycle of its slowest motion without it (HELD_WAIT_MAX_S at most),
   * contact ends there.
   */
  held: number | null
  /** Contact just began or came back (boarding, or the object back after a hold): whether you are on its face's own plane is asked at the next frame. */
  settle: boolean
}

let ride: Ride | null = null

/**
 * The longest a ride held under a ceiling waits for its object to come back,
 * seconds, however slow its cycle: past it, contact ends where you are.
 */
export const HELD_WAIT_MAX_S = 20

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
  const under = stepLimit(at, g.axis, g.dir, 1n, items, g)
  return under.reach === 0n && under.by !== null && movesWalkers(under.by) ? under.by : null
}

/** Contact: the segment that brought you closes at `at`, and the ride begins there. */
function board(item: WallItem, at: Position): void {
  clearSettle()
  const hadOpen = useWalk.getState().open !== null
  if (hadOpen) closeOpen()
  ride = { item, shift: wallShift(item), start: { ...at }, hops: [], anchor: { ...at }, last: { ...at }, held: null, settle: true }
  useWalk.setState({ riding: true })
  useCyberspace.setState({ cursor: { ...at } })
  if (hadOpen) pump()
}

/**
 * The ride moved you to `to`, still on a moving object. Past the segment
 * budget, the last affordable point is held as a waypoint (published only
 * when contact ends, endRide). Back within reach of an earlier waypoint, or
 * of the boarding spot, the ones after it are forgotten: an elevator ridden
 * up and down holds none for long.
 */
function carried(r: Ride, to: Position, plane: number): void {
  if (samePosition(to, r.last)) return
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
 * already queued, and proved now. None when it ends where it began.
 */
function endRide(final: Position): void {
  const r = ride
  if (!r) return
  ride = null
  useWalk.setState({ riding: false, rideHops: 0 })
  // Past the segment budget, as a long ride's waypoints are: the last affordable point first.
  carried(r, final, useCyberspace.getState().plane)
  if (r.hops.length > 0 || !samePosition(final, r.anchor)) {
    const next = [...useWalk.getState().queue, ...r.hops]
    if (!samePosition(final, r.anchor)) next.push({ ...final })
    useWalk.setState({ queue: next, behind: next.length })
  }
  useCyberspace.setState({ cursor: { ...final } })
  pump()
}

/** Forget a ride: it has made nothing (STOP, leaving WALK, a new WALK). */
function dropRide(): void {
  ride = null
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
 * A step (a press, or a fluid crossing) taken while riding, to `next`: on a
 * moving object still, the ride goes on with nothing published (onto another
 * moving object too: contact never broke); off it, contact ends there.
 */
function rideStep(next: Position, items: readonly WallItem[]): void {
  const r = ride
  if (!r) return
  const cs = useCyberspace.getState()
  takeWallWait()
  const on = standingOnMoving(next, items, down)
  takeWallWait()
  if (!on) { endRide(next); return }
  onto(r, on)
  r.held = null
  carried(r, next, cs.plane)
  useCyberspace.setState({ cursor: { ...next } })
}

/**
 * The ride is on `on` now (the face under you is its). The same object by
 * key, a fresh copy from a refresh of the world's shards included, carries on
 * as it was; another moving object is boarded from where its walls are.
 */
function onto(r: Ride, on: WallItem): void {
  if (on.key !== r.item.key) r.shift = wallShift(on)
  r.item = on
}

/**
 * `at` moved by `d` gibsons along each axis, as far as the walls among
 * `items` other than `car`'s own let it go, up and down first when it rises, last when it sinks;
 * `ceiling` when a face held the rise.
 */
function carry(at: Position, d: Position, items: readonly WallItem[], g: AxisDirection, car: WallItem): { to: Position; ceiling: boolean } {
  const lift = upOf(g)
  const rising = d[lift.axis] * BigInt(lift.dir) > 0n
  const order: AxisName[] = rising ? [lift.axis, ...(['x', 'y', 'z'] as const).filter((a) => a !== lift.axis)] : [...(['x', 'y', 'z'] as const).filter((a) => a !== lift.axis), lift.axis]
  let p = at
  let ceiling = false
  for (const a of order) {
    const n = d[a] < 0n ? -d[a] : d[a]
    if (n === 0n) continue
    const sign: 1 | -1 = d[a] > 0n ? 1 : -1
    const stop = stepLimit(p, a, sign, n, items, false, car)
    if (stop.reach > 0n) p = { ...p, [a]: p[a] + BigInt(sign) * stop.reach }
    if (a === lift.axis && rising && stop.reach < n) ceiling = true
  }
  return { to: p, ceiling }
}

/**
 * One frame of the ride, at `t` Unix seconds (the world clock). Every
 * moving shard's walls go to where the scene draws it now (walkWalls
 * setWallTime), so a step, a fall and a ride in this frame all meet them
 * there; then, riding, the walker goes with the object, and not riding,
 * a walker on a moving object boards it. Called by the rig before fluid
 * WALK and the fall take their frames (scene/Scene.tsx). True while riding.
 */
export function tickRide(t: number = rideClock.now()): boolean {
  const cs = useCyberspace.getState()
  // Outside WALK nothing of this is asked: no moving walls are moved, every frame.
  if (!cs.walking) return ride !== null
  setWallTime(t)
  const walk = useWalk.getState()
  if (!cs.atHead() || !walk.gravity || fall || againWhenBuilt) return ride !== null
  const r = ride
  if (r) {
    const at = cs.cursor
    const items = wallItemsAt(cs.plane, at)
    // The object by its key in the walls now: a refresh of the world's shards hands a fresh copy of it.
    const fresh = carOf(items, r.item)
    if (fresh) r.item = fresh
    let to = at
    if (fresh) {
      takeWallWait()
      const now = wallShift(fresh)
      if (now.x !== r.shift.x || now.y !== r.shift.y || now.z !== r.shift.z) {
        // Held under a ceiling: the object goes on through you, and you wait for it.
        if (r.held === null) {
          const d = { x: now.x - r.shift.x, y: now.y - r.shift.y, z: now.z - r.shift.z }
          // The object itself never holds its own rider; every other wall does.
          const c = carry(at, d, items, down, r.item)
          to = c.to
          if (c.ceiling) r.held = t
        }
        r.shift = now
      }
      if (takeWallWait()) return true
    }
    takeWallWait()
    const on = standingOnMoving(to, items, down)
    const onStill = !on && standing(to, items, true, down)
    if (takeWallWait()) return true
    if (!on) {
      // Held under a ceiling, with nothing still under you: wait for the object to come back, one cycle at most, and never past HELD_WAIT_MAX_S.
      const motion = carMotion(r.item)
      if (!onStill && r.held !== null && motion && t - r.held <= Math.min(longestCycle(motion), HELD_WAIT_MAX_S)) {
        if (!samePosition(to, at)) { carried(r, to, cs.plane); useCyberspace.setState({ cursor: { ...to } }) }
        return true
      }
      // Contact ended: the object went from under you, a wall held you as it went on, or it never came back.
      endRide(to)
      fallIfAirborne()
      return false
    }
    onto(r, on)
    if (r.held !== null) r.settle = true
    r.held = null
    // On its top face's own plane (it came to you from above, through you): up onto it, a gibson over its face, where a step puts you, when nothing holds you there.
    // Asked only when contact began or came back, or the ride moved you: a frame at rest asks nothing more.
    if (r.settle || !samePosition(to, at)) {
      r.settle = false
      const over = raised(to, down, 1n)
      takeWallWait()
      const lift = upOf(down)
      if (stepLimit(to, lift.axis, lift.dir, 1n, items, false, r.item).reach === 1n && standingOnMoving(over, items, down)?.key === r.item.key) to = over
      if (takeWallWait()) { r.settle = true; return true }
    }
    if (!samePosition(to, at)) {
      carried(r, to, cs.plane)
      useCyberspace.setState({ cursor: { ...to } })
    }
    return true
  }
  // Not riding: only near a moving shard's walls is anything asked.
  const at = walkFrom()
  if (!movingNear(at, cs.plane)) return false
  const items = wallItemsAt(cs.plane, at)
  takeWallWait()
  const on = standingOnMoving(at, items, down)
  if (takeWallWait() || !on) return false
  board(on, at)
  return true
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
  if (!f) { if (ride) endRide(useCyberspace.getState().cursor); fallIfAirborne(); return }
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
  if (limit.drop > 0n && nothingCatches(limit) && !useWalk.getState().hardGravity && !rescuable(at, f.items, g, 0, 0, !f.doubled, -limit.drop) && gravityOffOverVoid()) { endFall(at); return }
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
    if (moveBusy()) return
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
    if (w.handed === 0 && !moveBusy() && samePosition(useCyberspace.getState().position, target) && useCyberspace.getState().plane === useCyberspace.getState().headPlane) {
      const rest = w.queue.slice(1)
      useWalk.setState({ queue: rest, behind: rest.length })
      continue
    }
    const lane = useCyberspace.getState().walkLane(target)
    if (lane === 'taken') { useWalk.setState({ handed: w.handed + 1 }); continue }
    if (lane === 'serial' && w.handed === 0 && !moveBusy()) break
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
    useCyberspace.setState({ walking: false })
    clearSettle()
    dropFall()
    dropRide()
    useWalk.setState({ queue: [], open: null, running: null, handed: 0, behind: 0 })
    dropWalkLanes()
    if (moveBusy() || useCyberspace.getState().plan) useCyberspace.getState().cancelPlan()
    return
  }
  // An identity switch or a respawn is a different chain: nothing queued
  // belongs to it. A first move's spawn is not: it starts the chain the walk
  // is taking its first step on.
  if (s.identity.pubkey !== prev.identity.pubkey || (prev.events.length > 0 && s.genesisId !== prev.genesisId)) {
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
