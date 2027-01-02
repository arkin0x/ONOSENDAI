/**
 * walkFluid.ts: fluid WALK's frame (arkinox, 2026-11-16; the numbers and the
 * math are lib/fluidWalk.ts, the switch store/fluidSwitch.ts).
 *
 * The walker is a smooth position, `frac` steps from the middle of its
 * anchor gibson (the walk's cursor), moving at `v` steps a second. Each
 * frame (scene/Scene.tsx Rig, before the fall's frame):
 *
 * | Part | What happens |
 * |---|---|
 * | input | what is held (store/walkHold.ts heldNow, its level push analog by heldLevel so the phone's stick goes as far and as fast as it is pushed), or a tap's short nudge, is the way to go: forward and the sides along the way you face, laid flat across gravity; with gravity off, forward and back go along the whole look (pitch included; the stick's forward too), the sides stay level, and JUMP and DOWN push up and down |
 * | speed | it picks up toward FLUID_WALK_SPEED, or FLUID_RUN_SPEED while it runs (SHIFT, or the stick at its edge: store/walkHold.ts runHeld), the cap easing between the two over RUN_EASE_S; it slows to a stop when let go; the parked slowdown (store/walkLimits.ts SYNC_SLOWDOWN_ON, off since 2026-11-22) would ease the cap from 15 events ahead of the chain (store/walkAhead.ts eventsAhead, lib/fluidWalk.ts syncSpeedFactor) |
 * | the fluid pause | 21 events ahead of the chain fluid WALK switches itself off and the walk goes on as the step WALK; at 15 or fewer it comes back on (store/fluidSwitch.ts fluidPauseCheck, checked here whenever the count can change) |
 * | the anchor | when the smooth position passes half a step from its gibson's middle, the walk takes one legal step there (store/useWalk.ts fluidCross): a straight step, or a diagonal near a corner; the step goes to the chain as a press's would, so the chain only ever sees whole gibsons |
 * | walls | a step a wall holds keeps the smooth position in its gibson, FLUID_WALL_REACH from the middle at most (and FLUID_FACE_GAP short of a nearer face), and stops its speed that way only: the rest goes on, which is sliding along the wall |
 * | the eye ahead | when the WALK camera's eye is ahead of the avatar's centre line the way you go (lib/walkEye.ts walkEyeLead), it is what meets a face in front: the walker goes no nearer than leaves the eye FLUID_EYE_GAP short of it (eyeLimit), measured at the eye's height, so the camera's walls never pull the view back inside the avatar (arkinox, 2026-12-11); it only ever stops a move, never shoves the walker back |
 * | floors, stairs, gravity | the step does what a press does (under GRAVITY the stair step-up and step-down, the fall off a ledge, the bounce pads; with it off the walls alone, at your height); the anchor's change of height is eased into the eye, and the ground (below) stands the drawn walker on the surface itself; jumps, double jumps and falls are the walk's own arcs (store/useWalk.ts), unchanged |
 * | the eye | the camera and your avatar are drawn at the anchor plus `frac` (lib/walkEye.ts walkGlide), every frame, never snapped to the grid while in WALK |
 * | the ground | after the fall's frame (groundFluid), the drawn walker's height is the surface under it, wherever it is between gibsons (store/walkWalls.ts groundUnder), never the gibson's: it stands on the geometry, and its feet are never drawn below it |
 * | leaving WALK, a STOP, a step that did not land | the anchor moves without the smooth position: the eye glides from where it was to the new anchor (GLIDE_TAU_S) and the speed is dropped |
 *
 * Module state, as the fall's is: it is read every frame and nothing should
 * re-render for it.
 */

import { type AxisDirection, type AxisName, type Position, stepFor } from '../lib/space'
import {
  AXES, FLUID_ACCEL, FLUID_AIR_ACCEL, FLUID_AIR_DECEL, FLUID_DECEL, FLUID_EDGE_REACH, FLUID_EYE_GAP, FLUID_FACE_GAP, FLUID_RUN_SPEED, MOSS_WALK_SPEED, mossCap,
  FLUID_WALL_REACH, accelerate, capFor, dueCrossing, easeRun, len, wishOf, zero, type Vec,
} from '../lib/fluidWalk'
import { moveDirection } from '../lib/moves'
import { verticalAlong } from '../lib/walkKeys'
import { walkNow } from '../lib/stallDt'
import { walkEyeLead, walkFacing, walkFall, walkFallUp, walkGlide, walkFrac, walkRide, walkRise } from '../lib/walkEye'
import { WORLD_DOWN, heightOf, raised, sameDir, upOf } from '../lib/walkDown'
import { useCyberspace } from './useCyberspace'
import { fluidCross, fallState, setWalkerMoving, clearOver, standsAlong, useWalk, walkDown, walkPressed, wellsLetGo, wellsTakeHold } from './useWalk'
import { NOW, UP_TAU_S, W_OUT, easeUp, vec3, type V3 } from '../lib/gravityWell/wellField'
import { UP_HOLD } from '../lib/gravityWell/wellRules'
import { GRIP_STATIC, wellDoubleJump, wellJump, wellScratch, wellStandOn, wellStep, wishAcross, type WellStepEnv, type WishInput } from '../lib/gravityWell/wellWalk'
import { wellField, wellHold, wellView, wellWalker } from './wellHold'
import { noPull, tellPull, useWellPull } from './wellPull'
import { armLanding, forgetCore, hearCore } from './wellSounds'
import { clearFluidPause, fluidNudge, fluidOn, fluidPauseCheck, useFluidWalk } from './fluidSwitch'
import { heldLevel, heldNow, runHeld } from './walkHold'
import { stickShipShare } from '../lib/walkStick'
import { aheadOfState, eventsAhead } from './walkAhead'
import { walkLimitsOn, walkSpeedFactor } from './walkLimits'
import { useLayers } from './useLayers'
import { walkInputOpen } from './walkInput'
import { FOOT_SLOPE, REST_FLOOR, bodyWalls, clearShare, faceDistance, footGround, groundUnder, restDrop, steepGround, wallItemsAt, motionKeyAt, type WallItem } from './walkWalls'
import { STEP_DOWN_MAX, STEP_UP_MAX, standing, stepUpMax, walkStep } from './walkStep'
import { walkerBody } from './walkBody'
import { DOUBLE_JUMP_SPEED, JUMP_SPEED, WALK_GRAVITY } from './walkGravity'
import { groundFacing, shipDrive } from '../lib/ships/drive'
import { shipAtt, shipAttBegin, shipAttEnd, shipAttFollow, shipAttStep } from './shipAttitude'
import { rightShipFrame, shipAttParked } from './rightShip'
import { trackHold } from '../lib/track/hold'
import { shipWellsAfter, shipWellsBefore, shipWellsDone, shipWellsFrame, shipWellsOff, shipWellsPush, shipWellsWall } from './shipWells'
import { orbitEasesPull, orbitFrame, orbitOff, orbitSubstep } from './shipOrbit'
import { rollOver } from '../lib/materials/mossCorner'
import { mossUnderfoot } from '../lib/materials/mossSteps'
import { WILD_GAP_MS } from '../lib/gravityWell/wellField'
import { wildWellsOn } from '../lib/wildWells/switch'
import { wildClock } from './wildClock'

/** How long the eye takes to glide onto a new anchor, in seconds (the time constant): about a third of a second to settle. */
export const GLIDE_TAU_S = 0.09

/** Past this many steps the anchor jumped too far to glide (a respawn, a hyperjump): the eye cuts. */
const GLIDE_MAX = 64

/** The longest frame walked, in seconds; a longer gap (a hidden tab) is cut to it. A stall is cut further: the walk runs on walkNow (lib/stallDt.ts). */
const MAX_DT = 0.25

/** A frame is walked in steps of at most this, in seconds. */
const SUB_DT = 1 / 60
/** The longest substep fluid WALK takes, seconds (each checks at most four gibson crossings): for a ground vehicle's no-tunnel check (lib/ships/ground/ride.ts noTunnel). */
export const FLUID_SUB_DT = SUB_DT
/** Gibson crossings a substep may check (store/useWalk.ts fluidCross, a few at most), one kept for a diagonal's second step. */
export const FLUID_CROSSINGS = 4
/**
 * The substep for a walk going `speed` gibsons a second: SUB_DT, or shorter, so a substep crosses at most three gibsons
 * (lib/ships/ground/ride.ts noTunnel). Only a ground vehicle past 180 g/s (the Cyber Hornet's preview 256: shipDef.ts
 * HORNET_TOP) is ever shorter.
 */
export function fluidSubDt(speed: number): number {
  const v = Math.abs(Number.isFinite(speed) ? speed : 0)
  return v > 0 ? Math.min(SUB_DT, (FLUID_CROSSINGS - 1.01) / v) : SUB_DT
}

/** In the air a held face is asked again this often, in ms: the arc's height changes under it (a held key pressed every 110 ms). */
const AIR_RECHECK_MS = 100

/** How far from the middle, in steps, the smooth position asks whether the next gibson its way can be entered. */
const PROBE_FROM = 0.05

/** A held face is asked again this often while you push on it, in ms (a door opens, a wall arrives). */
const RECHECK_MS = 1000

/** Under GRAVITY a crossing is a drift, never taken off a ledge, when the way you push leans less than this off its axis: sin(22.5 degrees), the 8-direction walk's snap. */
const DRIFT = Math.sin((22.5 * Math.PI) / 180)

/** A face or an edge that held a crossing: how far the smooth position may go that way, in steps, when it was asked, and whether it was the edge safety. */
interface Held { limit: number; at: number; edge: boolean }

const st = {
  /** Velocity, steps per second, by cyberspace axis. */
  v: zero(),
  /** The run's share of the speed cap, 0 walking to 1 running, eased (lib/fluidWalk.ts easeRun, capFor). */
  run: 0,
  /** Mossweave underfoot's share of the speed cap: 0 off it, 1 on it, eased as the run is (lib/fluidWalk.ts mossCap). */
  moss: 0,
  /** The smooth position, in steps from the anchor's middle. */
  frac: zero(),
  /** The eye's glide onto a new anchor (and a stair's rise), in steps: decays to nothing. */
  glide: zero(),
  /** The anchor as the last frame left it, or null when fluid WALK is not running. */
  anchor: null as Position | null,
  /** The zoom the steps were measured at. */
  scaleExp: 0,
  /** The last frame, ms, on the walk's clock (lib/stallDt.ts walkNow). */
  last: null as number | null,
  /** The last frame, ms, on real time (performance.now): what the stillness check reads (setWalkerMoving). */
  lastReal: null as number | null,
  /** A fall was in the air at the last frame: its landing's change of height is the fall's, not a jump of the anchor. */
  wasFalling: false,
  /** Faces and edges that held a crossing from this anchor, by `axis` and sign. */
  held: new Map<string, Held>(),
  /** Ways out of this anchor already asked and found open, by `axis` and sign. */
  open: new Set<string>(),
  /** The gravity the asking was done under ('' with it off). */
  down: '',
}

/**
 * A walker whose last frame is older than this, in ms, is not moving, whatever
 * speed that frame left it: the frames have stopped (a hidden tab), and the
 * open segment closes as it would at rest. A slow device's frames, about a
 * second apart at worst, are well inside it.
 */
const MOVING_FRAME_MS = 2500

// The open segment's stillness timer (store/useWalk.ts armSettle) waits while
// the walker moves: a held walk is not still, however far apart its frames.
// Real time, never the walk's clock: with no frames (a hidden tab, a locked
// phone) the walk's clock stops at its stall cut, so the last frame would never
// grow old, the timer would wait forever, and the segment would not close and
// go out until the tab came back (review of #1121).
setWalkerMoving(() => st.anchor !== null && st.lastReal !== null && performance.now() - st.lastReal <= MOVING_FRAME_MS && len(st.v) > 0 && fluidWalking())

/** How the crossings went, for the headless recording and tests: plain counters. */
export const fluidCounts = { moved: 0, held: 0, wait: 0 }

/** Each face's key, made once: a frame asks for them often, and a string built each time is a string allocated. */
const KEYS: Readonly<Record<AxisName, readonly [string, string]>> = { x: ['x-', 'x+'], y: ['y-', 'y+'], z: ['z-', 'z+'] }
const key = (axis: AxisName, dir: number): string => KEYS[axis][dir > 0 ? 1 : 0]
/** The wells' substep's numbers (wellSubstep): its length (s), the time (ms), gibsons a step, and what is left of the frame. */
const subIo = new Float64Array(5)
const SUB_DT_I = 0
const SUB_NOW = 1
const SUB_K = 2
const SUB_LEFT = 3
/** The speed the walker last came onto a face at, in the wells' air, gibsons a second: what the drawn feet come down the rest of the way at (footLands). */
const SUB_LAND = 4
/** A probe that found the next gibson not loaded yet, by face: asked again after AIR_RECHECK_MS, not every substep. */
const probeWait = new Map<string, number>()

/** Each face as a direction, made once (the wells' substep asks with these: wellSubstep). Never changed. */
const FACES: Readonly<Record<AxisName, readonly [AxisDirection, AxisDirection]>> = {
  x: [Object.freeze({ axis: 'x', dir: -1 }), Object.freeze({ axis: 'x', dir: 1 })],
  y: [Object.freeze({ axis: 'y', dir: -1 }), Object.freeze({ axis: 'y', dir: 1 })],
  z: [Object.freeze({ axis: 'z', dir: -1 }), Object.freeze({ axis: 'z', dir: 1 })],
}

/**
 * Fluid WALK's movement, the stable surface for features built on it (a
 * game riding the walk, a probe): where the walker is (its anchor gibson,
 * which the chain holds or will, plus `offset` steps from that gibson's
 * middle, by cyberspace axis, the glide onto a new anchor included), how
 * fast it goes (`velocity`, steps per second), and how many gibsons a step
 * is (2^zoom). `anchor` is null while fluid WALK is not running. Plain
 * copies: changing them changes nothing. The look direction is
 * walkLookDirection; the input is store/walkHold.ts (holdStart, holdEnd,
 * heldNow), the same for the keys and the pad.
 */
export interface FluidMotion { anchor: Position | null; offset: Vec; velocity: Vec; stepGibsons: number }
export function fluidMotion(): FluidMotion {
  return {
    anchor: st.anchor ? { ...st.anchor } : null,
    offset: { x: st.frac.x + st.glide.x, y: st.frac.y + st.glide.y, z: st.frac.z + st.glide.z },
    velocity: { ...st.v },
    stepGibsons: 2 ** st.scaleExp,
  }
}

/** Which way the WALK camera looks, in cyberspace axes (unit vectors): `valid` false until the scene has written it this WALK. A copy. */
export function walkLookDirection(): { valid: boolean; forward: Vec; right: Vec } {
  return { valid: walkFacing.valid, forward: { ...walkFacing.forward }, right: { ...walkFacing.right } }
}

/**
 * The way the walk is pushed now, in cyberspace axes: what is held (or a tap's nudge), as this frame read it; all zeros
 * with nothing held. Read by Mossweave's edges (store/mossCaught.ts): walked at more than along, an edge takes you over.
 */
export const fluidWish: Vec = zero()

/** Fluid WALK's state, for tests and the DEV handle: read only. */
export function fluidState(): Readonly<typeof st> {
  return st
}

/** Whether fluid WALK's feet are falling onto ground that dropped away under GRAVITY (dropTo): in the air, not walking. */
export function fluidFeetFalling(): boolean {
  return foot.dropping
}

/** Forget everything: the next frame starts at the anchor's middle, at rest. */
export function resetFluid(): void {
  resetFoot()
  if (wellHold.active) wellHold.active = false
  noPull()
  wellHold.stand = null
  wellSettle.axis = -1
  wildCarry.key = ''
  carryFrom.key = ''
  walkRise.offset = 0
  walkRise.well.on = false
  st.v = zero()
  st.run = 0
  st.moss = 0
  st.frac = zero()
  st.glide = zero()
  st.anchor = null
  st.last = null
  st.lastReal = null
  st.wasFalling = false
  // Nor a hand-over from contact that ended with the walk before (handOver): it would glide from where that walk left the walker.
  drawnWas.anchor = null
  drawnWas.riding = false
  clearAsked()
  writeEye(false)
}

/** Whether fluid WALK is running now: walking, at your own head, with the switch on. */
export function fluidWalking(): boolean {
  const cs = useCyberspace.getState()
  return cs.walking && fluidOn() && cs.atHead()
}

/** The eye's offset from the anchor (lib/walkEye.ts walkGlide), and whether the rig follows it exactly (`exact`, while fluid WALK runs). */
function writeEye(exact: boolean): void {
  walkGlide.x = st.frac.x + st.glide.x
  walkGlide.y = st.frac.y + st.glide.y
  walkGlide.z = st.frac.z + st.glide.z
  walkFrac.x = st.frac.x
  walkFrac.y = st.frac.y
  walkFrac.z = st.frac.z
  walkGlide.exact = exact
  walkGlide.active = exact || Math.abs(walkGlide.x) + Math.abs(walkGlide.y) + Math.abs(walkGlide.z) > 1e-4
}

/** The anchor moved without the smooth position (`delta` steps, old minus new): the eye glides onto it from where it was, at rest. */
function glideOnto(delta: Vec): void {
  if (AXES.some((a) => !(Math.abs(delta[a] + st.frac[a] + st.glide[a]) < GLIDE_MAX))) {
    st.glide = zero()
  } else {
    for (const a of AXES) st.glide[a] += delta[a] + st.frac[a]
  }
  st.frac = zero()
  st.v = zero()
  clearAsked()
}

/** `a` minus `b`, in steps of `length` gibsons. */
function stepsBetween(a: Position, b: Position, length: bigint): Vec {
  const n = Number(length)
  return { x: Number(a.x - b.x) / n, y: Number(a.y - b.y) / n, z: Number(a.z - b.z) / n }
}

/**
 * One frame of fluid WALK at `now` (ms). Called by the rig before the fall's
 * frame (tickFall), so a crossing that walks off a ledge starts its fall in
 * the same frame. A long frame is walked in steps of at most SUB_DT, so the
 * walk keeps real time on a slow device, as the fall does. True while it is
 * running.
 */
export function tickFluid(now: number = walkNow()): boolean {
  const cs = useCyberspace.getState()
  const dt = st.last === null ? 0 : Math.min(MAX_DT, Math.max(0, (now - st.last) / 1000))
  st.last = now
  const real = performance.now()
  st.lastReal = real
  // The fluid pause, every frame too: a fall's mid-air hops are module
  // state, which no store change reports. Real time, as its other callers.
  fluidPauseCheck(eventsAhead(), walkLimitsOn(), real, cs.walking)
  if (!fluidWalking()) {
    // Just left (leaving WALK, the switch, a VIEW taking the head): the
    // smooth position glides onto wherever the anchor is now.
    if (st.anchor !== null) {
      if (cs.scaleExp === st.scaleExp) glideOnto(stepsBetween(st.anchor, cs.cursor, stepFor(cs.scaleExp)))
      else st.glide = zero()
      st.anchor = null
      st.frac = zero()
    }
    // Out of fluid WALK the wells hold nothing, and an up they turned eases home.
    wellHold.active = false
    wellHold.stand = null
    // Seated: what a well lent is let go too, never kept for when the walk is fluid again (store/shipWells.ts).
    shipWellsOff()
    orbitOff()
    noPull()
    wellHome(walkDown(), dt)
    decay(dt)
    writeEye(false)
    return false
  }
  const length = stepFor(cs.scaleExp)
  // A ship that flies is one whole attitude (store/shipAttitude.ts): taken up as soon as there is a facing to start
  // from, and the walk's facing is always its nose and right.
  if (shipDrive.seated && !shipDrive.ground) {
    // LOCK UPRIGHT parks it (store/rightShip.ts shipAttParked): the walk's upright look flies the ship, and unlocked
    // again the attitude is taken up from that look as it is.
    if (shipAtt.on) shipAttFollow(upOf(walkDown()))
    else if (walkFacing.valid && !shipAttParked()) shipAttBegin(walkFacing.forward, walkFacing.right, upOf(walkDown()))
  } else if (shipAtt.on) shipAttEnd(upOf(walkDown()))
  shipAttStep(dt)
  rightShipFrame(upOf(walkDown()))
  const gravity = useWalk.getState().gravity
  const g: AxisDirection = gravity ? walkDown() : WORLD_DOWN
  const falling = fallState() !== null
  // Gravity switched, or turned with the view: what was asked was asked of another down.
  const down = gravity ? `${g.axis}${g.dir}` : ''
  if (down !== st.down) { st.down = down; clearAsked() }
  // The anchor moved without a crossing: a STOP, a step that did not land, a
  // move from another device, a fall's height. A fall's own change of
  // height (an arc, a landing, a bounce) is the fall's eye, not a glide.
  if (st.anchor === null || st.scaleExp !== cs.scaleExp) {
    st.frac = zero()
    st.v = zero()
    st.glide = zero()
    clearAsked()
  } else if (!same(st.anchor, cs.cursor)) {
    const delta = stepsBetween(st.anchor, cs.cursor, length)
    if (falling || st.wasFalling) delta[g.axis] = 0
    // Carried by a moving object (store/useWalk.ts tickRide): the body's own point (walkRide) went across the gibson's edge with it, so the eye has nothing to glide.
    if (!walkRide.active && AXES.some((a) => delta[a] !== 0)) glideOnto(delta)
    clearAsked()
  }
  // Contact with a moving object began with the body where this walk drew the walker (store/useWalk.ts tickRide): the body has the smooth
  // position now, so it is let go here, never drawn twice.
  if (walkRide.took) { walkRide.took = false; st.frac = zero(); st.v = zero(); clearAsked() }
  st.anchor = { ...cs.cursor }
  st.scaleExp = cs.scaleExp
  // Gravity wells (DECK-0010 §8.12.7): where their field reaches the walker, under gravity, their own step moves it.
  // Never a ship that flies: its own hold is below (store/shipWells.ts), where the pull and all that tells of it (the
  // streaks, the red triangle, the chip's pulse) go on together, never one without the other. With gravity off, walking,
  // the triangle still says which wells would pull you if it were on (an outline, store/wellPull.ts), and nothing else.
  // A ground vehicle rides the wells as a walker does (lib/ships/ground/ride.ts).
  const flies = shipDrive.seated && !shipDrive.ground
  if (wellFrame(gravity && !flies, !gravity && !flies, g, cs.plane, length, real, dt)) {
    wellWalk(dt, now, length, cs.plane)
    decay(dt)
    st.wasFalling = false
    writeEye(true)
    return true
  }
  // Under gravity, up and down are the fall's: nothing smooth along it.
  if (gravity) {
    st.glide[g.axis] += st.frac[g.axis]
    st.frac[g.axis] = 0
    st.v[g.axis] = 0
  }
  const wish = wishNow(now, gravity, g)
  fluidWish.x = wish.x; fluidWish.y = wish.y; fluidWish.z = wish.z
  const level = gravity ? LEVEL[g.axis] : AXES
  // A parking orbit round a gravity well (store/shipOrbit.ts, on unless orbitSwitch.ts says off): held, the orbit flies the ship, no other well
  // pulls it and it burns no fuel (ruling 4). Switched off, or with no tube, nothing here changes.
  orbiting = shipDrive.seated && !gravity && orbitFrame(st.anchor, st.frac, st.v, Number(length), cs.plane, dt)
  orbitPlane = cs.plane
  if (orbiting) { shipDrive.asking = 0; shipWellsOff() }
  // The tube showing (not yet held): no well pulls the ship, so its line can be followed straight in.
  const eased = !orbiting && orbitEasesPull()
  if (eased) shipWellsOff()
  // Gravity wells on a ship (store/shipWells.ts): switched off, or with none near and nothing lent, nothing here changes.
  shipPull = !orbiting && !eased && shipDrive.seated && !shipDrive.ground && !gravity && shipWellsFrame(st.anchor, st.frac, Number(length), cs.plane, shipAsk.speed)
  // A crossing that pauses fluid (FLUID_PAUSE_AT) ends the frame's walking there: the next frame glides onto the anchor.
  // Over a Mossweave edge (rolledOver) down has turned: the rest of the frame's walking was asked of the old down, and is left.
  // Shorter substeps while a ground vehicle goes past what one checks safely (fluidSubDt): never through a thin surface.
  const sub = shipDrive.ground ? fluidSubDt(Math.max(shipDrive.cruise, shipAsk.speed)) : SUB_DT
  for (let left = dt; left > 1e-9 && fluidOn() && !(gravity && !sameDir(walkDown(), g)); left -= sub) substep(Math.min(sub, left), now, wish, gravity, g, level, length)
  if (dt === 0) substep(0, now, wish, gravity, g, level, length)
  if (shipPull) { shipWellsDone(dt); shipPull = false }
  orbiting = false
  decay(dt)
  st.wasFalling = fallState() !== null
  writeEye(true)
  return true
}

/**
 * How fast the drawn feet may come down onto a lower surface, in steps a
 * second: a tenth faster than walking down the steepest slope the stair
 * step-up climbs (STEP_UP_MAX a step at FLUID_RUN_SPEED, the top speed: 25 at
 * 12.5 steps a second, so 27.5), so a slope is followed exactly, at a run or
 * a walk, and only a ledge's drop is eased, over a few frames. It was 20 at
 * the old 9.09 steps a second.
 */
export const FOOT_DROP_SPEED = Number(STEP_UP_MAX) * FLUID_RUN_SPEED * 1.1

/**
 * Under GRAVITY, the most the ground may drop away under the feet and still
 * be stepped down onto, in steps: half a gibson, a usual stair's riser,
 * eased down at FOOT_DROP_SPEED as before; or more, when a walkable slope (FOOT_SLOPE)
 * drops more than that over the frame's way across. Ground dropping away
 * further than that (a ledge, a riser of a gibson, a dip) is fallen to at
 * WALK_GRAVITY, from rest, while the walk's level speed carries the walker
 * on (arkinox, 2026-11-24: "Can we make it so if you fall, it falls with
 * gravity speed? Right now, if I walk over a 1 block dip, my avatar sticks
 * to the bottom of the dip almost instantly and it feels unnatural"): a dip
 * a gibson across is crossed with little drop: about a fifth of a gibson at
 * a run (12.5 a second, 60 fps), about two fifths at a walk (9.5), which is
 * over it longer (store/__tests__/walkGround.test.ts).
 */
export const FOOT_SNAP = 0.5

/**
 * The most a walkable slope's drop over one frame may stretch FOOT_SNAP to,
 * in steps: under a gibson, so a dip or a ledge a gibson deep is always
 * fallen to, at 24 fps or through a long frame alike (review of the fall).
 */
export const FOOT_FOLLOW_MAX = 0.75

/**
 * How fast the drawn feet may rise with the camera following them exactly,
 * in steps a second: a rise faster than this in a frame is a riser, and the
 * camera climbs the rest of it over GLIDE_TAU_S (lib/walkEye.ts walkRise).
 * It is about the camera, not the walk, so it stays 20 (what FOOT_DROP_SPEED
 * was at 9.09 steps a second) whatever FLUID_RUN_SPEED is: a riser never
 * lifts the camera more than a third of a gibson in a 60 fps frame. The
 * steepest slope at a run (25 a second at 12.5) eases by its
 * last fifth, never below the feet (scene/Scene.tsx keeps EYE_ROOM).
 */
export const RISE_FOLLOW_SPEED = 20

/** How long the walls under the walker are kept before they are listed again, in ms (as scene/walkEyeRig.ts keeps the eye's). */
const FOOT_ITEMS_MS = 300

/** A face under the walker's own gibson nearer than this, in gibsons, is one it stands on (store/walkStep.ts standing: less than a gibson below). */
const STAND_REACH = 1 + 1e-9

/**
 * The drawn walker's feet (groundFluid). `h` is their height along up, in
 * gibsons from the anchor's middle, kept where it is in the world when the
 * anchor moves; null while fluid WALK is not running.
 */
const foot = {
  h: null as number | null,
  anchor: null as Position | null,
  scaleExp: 0,
  down: '',
  last: null as number | null,
  /** A fall was being drawn at the last frame. */
  falling: false,
  /** Under GRAVITY, the feet falling onto ground that dropped away (FOOT_SNAP): their speed down, gibsons a second, 0 when they stand. */
  vy: 0,
  dropping: false,
  /** How far under the fall's own point the feet were when it began: kept through the arc, so a jump leaves from the feet. */
  lift: 0,
  /** What the feet added to the drawn height at the last frame, gibsons along `upAxis` and `upDir`. */
  extra: 0,
  /** How far the drawn point was held back from a face at the feet's height at the last frame, cyberspace gibsons (clearShare). */
  pull: [0, 0, 0] as [number, number, number],
  upAxis: 'y' as AxisName,
  upDir: 1 as 1 | -1,
  /** The walls near the walker, listed every FOOT_ITEMS_MS or on a new gibson. */
  items: [] as WallItem[],
  itemsKey: '',
  itemsAt: -Infinity,
  /** The surface under the anchor's own middle, kept for this gibson and these walls. */
  under: null as number | null,
  underKey: '',
  /** The surface under the drawn point, kept for this gibson, these walls and this point (groundAt). */
  col: null as number | null,
  colKey: '',
  /** The ground under the footprint there, kept the same way (footAt). */
  print: 0,
  printKey: '',
  pending: { pending: false },
}

function resetFoot(): void {
  foot.h = null
  foot.anchor = null
  foot.last = null
  foot.falling = false
  foot.vy = 0
  foot.dropping = false
  foot.lift = 0
  foot.extra = 0
  foot.pull = [0, 0, 0]
  foot.items = []
  foot.itemsKey = ''
  foot.itemsAt = -Infinity
  foot.underKey = ''
  foot.colKey = ''
  foot.printKey = ''
}

/** The drawn feet's height along up, gibsons from the anchor's middle, or null while fluid WALK is not running: for tests and the DEV handle. */
export function footHeight(): number | null {
  return foot.h
}

/**
 * The ground's frame, after the fall's (scene/Scene.tsx Rig: tickFluid,
 * tickFall, then this): the drawn walker stands on the surface under it
 * (arkinox, 2026-11-17: "my avatar doesn't seem to stand on the geometry, it
 * stands on the nearest gibson"; "sometimes for a frame i'll dip under the
 * floor"). Display only: the anchor, the chain and every step are whole
 * gibsons as before, and walls and floors are still measured from the
 * walker's point at the middle of its gibson (DECK-0003 §1.12, §1.17).
 *
 * | Case | The drawn height |
 * |---|---|
 * | standing (a face less than a gibson under the anchor's middle) | the highest walkable ground under the footprint at the drawn point (store/walkWalls.ts groundUnder, then footGround), followed exactly up a slope and down one; a riser it passes over is stood on at once, and the camera follows it up over GLIDE_TAU_S (lib/walkEye.ts walkRise); under GRAVITY ground that drops away faster than a slope (a ledge, a riser, a dip) is fallen to at WALK_GRAVITY (dropTo, FOOT_SNAP); with gravity off the walker flies and keeps its height (store/walkStep.ts), so the feet never go below the ground under the anchor's own middle, and a drop of that ground (a new anchor) is eased down at FOOT_DROP_SPEED at least |
 * | gravity off, rising off the floor | from the surface to the anchor's own height by the time the walker is half a step up, where it leaves the gibson, so the hand-over is seamless |
 * | in the air (a jump, a fall) | the fall's own arc, from where the feet were when it began, easing onto the arc's point (GLIDE_TAU_S) |
 * | a shard in reach still being built | where the feet were, until it is |
 * | not standing (gravity off, floating) | the anchor plus the glide, as before |
 * | a drawn point inside the foot of a wall, or up its side (a culvert's, a cliff's: the wall leans nearer the walker at the feet than at its middle, where fluid WALK keeps its gap) | drawn short of it, toward the anchor, on the floor before it (holdBack, offWallSide) |
 * | always | never under the highest walkable ground under the footprint at the drawn point |
 *
 * It adds to walkGlide along up only, so the rig draws it with no change.
 * Leaving fluid WALK, what it added glides off with the rest (GLIDE_TAU_S).
 */
export function groundFluid(now: number = walkNow()): void {
  const cs = useCyberspace.getState()
  // Held by gravity wells: standing on a face, the feet are on that ground as on any (its own down, wellHold.stand);
  // in the air or on a core, the walker is drawn at its own point, which the wells' step moves.
  if (wellHold.active) {
    const d = wellHold.stand
    if (d) {
      if (foot.h === null) footLands(cs, d, now)
      groundWalker(now, d)
    } else { footLetGo(); resetFoot(); if (!walkRise.well.on) walkRise.offset = 0 }
    handOver(cs, false)
    return
  }
  const riding = cs.walking && walkRide.active
  if (riding) {
    // In contact with a moving object, the rig draws the body's own feet (walkRide, store/useWalk.ts drawBody): nothing for the ground under the cursor.
    resetFoot()
    walkRise.offset = 0
  } else groundWalker(now)
  handOver(cs, riding)
}

/** The drawn walker's offset from the anchor at the end of the last frame (walkGlide plus walkRide, in steps), the anchor it was from, and whether it was riding then. */
const drawnWas = { x: 0, y: 0, z: 0, anchor: null as Position | null, scaleExp: 0, riding: false }

/**
 * Contact with a moving object beginning or ending: the eye glides from
 * where the walker was drawn (GLIDE_TAU_S), whichever of the body's feet
 * (walkRide) and the ground under the cursor (groundWalker) drew it the
 * frame before, so the hand-over never pops it.
 */
function handOver(cs: ReturnType<typeof useCyberspace.getState>, riding: boolean): void {
  const k = 1 / 2 ** cs.scaleExp
  const now = { x: walkGlide.x + (riding ? walkRide.x * k : 0), y: walkGlide.y + (riding ? walkRide.y * k : 0), z: walkGlide.z + (riding ? walkRide.z * k : 0) }
  const was = drawnWas
  if (riding !== was.riding && was.anchor && was.scaleExp === cs.scaleExp && cs.walking) {
    const d = stepsBetween(was.anchor, cs.cursor, stepFor(cs.scaleExp))
    const off = { x: was.x + d.x - now.x, y: was.y + d.y - now.y, z: was.z + d.z - now.z }
    if (AXES.every((a) => Math.abs(off[a]) < GLIDE_MAX)) {
      for (const a of AXES) { st.glide[a] += off[a]; walkGlide[a] += off[a]; now[a] += off[a] }
      walkGlide.active = true
    }
  }
  was.x = now.x
  was.y = now.y
  was.z = now.z
  was.anchor = cs.walking ? { ...cs.cursor } : null
  was.scaleExp = cs.scaleExp
  was.riding = riding
}

/**
 * What the feet added to the drawn walker at the last frame (groundWalker: its height, less any hold back from a face)
 * goes into the eye's glide, so a walker the ground lets go of is drawn on from where it was.
 */
function footLetGo(): void {
  if (foot.h === null) return
  const k = 1 / 2 ** foot.scaleExp
  const up = foot.extra * foot.upDir * k
  st.glide[foot.upAxis] += up
  walkGlide[foot.upAxis] += up
  for (const a of AXES) { const p = foot.pull[AXIS_INDEX[a]] * k; st.glide[a] -= p; walkGlide[a] -= p }
  walkGlide.active = true
}

/** Landing out of the wells' air: the feet are where the walker is drawn, coming down onto the ground under it at the speed it landed at. */
function footLands(cs: ReturnType<typeof useCyberspace.getState>, d: Readonly<AxisDirection>, now: number): void {
  foot.h = -walkGlide[d.axis] * d.dir * 2 ** cs.scaleExp
  foot.anchor = { ...cs.cursor }
  foot.scaleExp = cs.scaleExp
  foot.down = `${d.axis}${d.dir}`
  foot.last = now
  foot.dropping = true
  foot.vy = subIo[SUB_LAND]
}

/** groundFluid out of contact with a moving object: the feet on the ground under the cursor, along `face` (a well's walker's ground) or the walk's own down. */
function groundWalker(now: number, face: Readonly<AxisDirection> | null = null): void {
  const dt = foot.last === null ? 0 : Math.min(MAX_DT, Math.max(0, (now - foot.last) / 1000))
  foot.last = now
  const cs = useCyberspace.getState()
  if (!walkGlide.exact || !fluidWalking()) {
    // The step WALK (the switch off): the walker drawn with its origin on
    // the surface under its gibson's centre, else on its gibson's floor, as
    // every avatar out of WALK is (restDrop); the rig eases onto it as it
    // eases onto a step.
    const sg = cs.walking && useWalk.getState().gravity ? walkDown() : WORLD_DOWN
    const su = upOf(sg)
    const stepDrop = cs.walking ? stepWalkDrop(cs.cursor, cs.plane, cs.scaleExp, sg, now) : 0
    // Just left fluid WALK: the eye glides off the feet's height (and onto the step WALK's), as off the smooth position.
    if (foot.h !== null && cs.scaleExp === foot.scaleExp) {
      const stepG = 2 ** cs.scaleExp
      footLetGo()
      st.glide[su.axis] += (stepDrop * su.dir) / stepG
      walkGlide[su.axis] += (stepDrop * su.dir) / stepG
      walkGlide.active = true
    }
    resetFoot()
    if (stepDrop !== 0) {
      walkGlide[su.axis] -= (stepDrop * su.dir) / 2 ** cs.scaleExp
      walkGlide.active = true
    }
    // A stair's trail fades as it would have, so leaving WALK just after a riser never pops the camera.
    walkRise.offset = walkRise.offset > -1e-4 ? 0 : walkRise.offset * Math.exp(-dt / GLIDE_TAU_S)
    return
  }
  const gravity = useWalk.getState().gravity
  const g = face ?? (gravity ? walkDown() : WORLD_DOWN)
  const up = upOf(g)
  const ui = up.axis
  const stepG = 2 ** cs.scaleExp
  const downKey = `${g.axis}${g.dir}`
  const fall = fallState()
  const falling = fall !== null && walkFall.active
  // The height the rig would draw without the feet, gibsons along up from the anchor's middle.
  const fallH = falling && walkFallUp.axis === ui ? walkFall.offset * walkFallUp.dir * up.dir : 0
  const base = fallH + walkGlide[ui] * up.dir * stepG
  // A first frame (fluid WALK just began, or the anchor jumped too far to
  // follow): the feet go straight onto the ground, as they stood out of it.
  let fresh = false
  if (foot.h !== null && foot.anchor && foot.scaleExp === cs.scaleExp && foot.down === downKey) {
    // The anchor moved: the feet stay where they are in the world.
    foot.h -= Number(heightOf(cs.cursor, g) - heightOf(foot.anchor, g))
    if (!(Math.abs(foot.h - base) < GLIDE_MAX * stepG)) { foot.h = base; fresh = true }
  } else {
    fresh = true
    foot.h = base
    foot.falling = falling
    foot.lift = 0
    walkRise.offset = 0
  }
  foot.anchor = { ...cs.cursor }
  foot.scaleExp = cs.scaleExp
  foot.down = downKey
  const items = fall ? fall.items : itemsNear(cs.plane, cs.cursor, now, stepG)
  const lead: [number, number, number] = [walkGlide.x * stepG, walkGlide.y * stepG, walkGlide.z * stepG]
  const rise = Number(stepUpMax()) * stepG
  const drop = Number(STEP_DOWN_MAX + 1n) * stepG
  const was = foot.h
  let h = was
  const decayK = Math.exp(-dt / GLIDE_TAU_S)
  const pull: [number, number, number] = [0, 0, 0]
  if (!falling) {
    lead[AXIS_INDEX[ui]] = 0
    foot.pending.pending = false
    const under = underAnchor(cs.cursor, items, g, rise, drop, downKey)
    const stood = under !== null && under > -STAND_REACH && !foot.pending.pending
    let col = groundAt(cs.cursor, lead, items, g, rise, drop, downKey)
    // No way to the drawn point at all, a riser's lift included: it is inside the foot of a wall. Drawn short of it (holdBack).
    if (stood && col === null && holdBack(cs.cursor, lead, under, items, g, pull)) col = groundAt(cs.cursor, lead, items, g, rise, drop, downKey)
    // Up the side of a wall the search's lifts climbed onto (higher than any walkable slope rises that far out): drawn nearer the anchor until it stands on ground.
    if (stood && col !== null && col > under + STEEP_RISE + FOOT_SLOPE * Math.hypot(lead[0], lead[1], lead[2])) col = offWallSide(cs.cursor, lead, col, under, items, g, rise, drop, pull)
    // A shard in reach still being built: the feet stay where they are until it is.
    if (!foot.pending.pending) {
      const standing = under !== null && under > -STAND_REACH
      // Not standing on anything: on the floor of the gibson it is drawn in.
      let target = base - REST_FLOOR * stepG
      if (standing) {
        // Past a rim with nothing near under the drawn point: still on the rim the anchor stands on. Else on the highest ground under the footprint (footAt).
        const ground = col === null || col < under - stepG ? under : footAt(cs.cursor, lead, col, items, g, downKey)
        // Gravity off, the walk keeps its height (store/walkStep.ts): the feet never go down past the rim into a hole the anchor will not settle into.
        const s = gravity ? ground : Math.max(ground, under)
        // Gravity off, pushing up off the floor: up to the next gibson's floor by half a step up, where it leaves this one.
        const r = gravity ? 0 : Math.max(0, st.frac[ui] * up.dir * stepG)
        const off = r - REST_FLOOR * stepG
        target = r > 0 ? s + (off - s) * Math.min(1, (2 * r) / stepG) : s
      }
      if (fresh) h = target
      else if (h < target) h = standing ? target : h + (target - h) * (1 - decayK)
      else if (h > target && gravity && standing) h = dropTo(h, target, stepG, dt)
      else if (h > target) h = Math.max(target, Math.min(h - FOOT_DROP_SPEED * stepG * dt, target + (h - target) * decayK))
      if (col !== null) {
        const floor = footAt(cs.cursor, lead, col, items, g, downKey)
        if (h < floor) h = floor
      }
      // On the ground: the feet's fall, if any, is over.
      if (h <= target + 1e-9 || !gravity || !standing) { foot.vy = 0; foot.dropping = false }
    }
    foot.falling = false
  } else {
    // A jump leaves from the feet, and the arc takes them over: how far
    // under the arc's point they were when it began fades (GLIDE_TAU_S), so
    // they land where the arc lands, on its whole gibson's standing height.
    // In the air the origin rides the arc on the floor of the gibson it is drawn in.
    const air = base - REST_FLOOR * stepG
    // The walk's own arc takes over from a drop of the feet.
    foot.vy = 0
    foot.dropping = false
    if (fresh) foot.lift = 0
    else if (!foot.falling) foot.lift = h - air
    else foot.lift *= decayK
    foot.falling = true
    h = air + foot.lift
    // The ground under the arc, searched from the arc's own point (never
    // from the gibson the fall left, which can be far above or below it), in open air: the drawn origin, half a gibson under it, may be inside a slope.
    // Or from where the feet were the frame before, when that is higher: the
    // frame a fall reaches a floor draws its arc a little past it, and a
    // search from there, under the floor, would miss the floor it went through.
    const from = Math.max(h, base, fresh ? -Infinity : was)
    lead[AXIS_INDEX[ui]] = from * up.dir
    let col = groundUnder(cs.cursor, lead, items, g, rise, drop)
    // Falling past the foot of a wall, inside it: drawn short of it at the search's height, as standing.
    if (col === null && holdBack(cs.cursor, lead, from, items, g, pull)) col = groundUnder(cs.cursor, lead, items, g, rise, drop)
    if (col !== null) {
      const floor = footGround(cs.cursor, lead, col, items, g, undefined, undefined, footStill())
      if (h < floor) h = floor
    }
  }
  // A riser stood on at once (a rise faster than RISE_FOLLOW_SPEED): the
  // feet are on it, and the camera follows them up over GLIDE_TAU_S (walkRise).
  const jump = h - was - RISE_FOLLOW_SPEED * stepG * dt
  walkRise.offset = walkRise.offset * decayK - (!falling && !fresh && jump > 0 ? jump : 0)
  if (walkRise.offset > -1e-4 * stepG) walkRise.offset = 0
  walkRise.up.axis = ui
  walkRise.up.dir = up.dir
  walkRise.well.on = false
  foot.h = h
  foot.extra = h - base
  foot.upAxis = ui
  foot.upDir = up.dir
  if (foot.extra !== 0) {
    walkGlide[ui] += (foot.extra * up.dir) / stepG
    walkGlide.active = true
  }
  foot.pull = pull
  if (pull[0] !== 0 || pull[1] !== 0 || pull[2] !== 0) {
    for (const a of AXES) walkGlide[a] -= pull[AXIS_INDEX[a]] / stepG
    walkGlide.active = true
  }
}

/**
 * Under GRAVITY, the feet at `h` over ground at `target` below them (gibsons
 * along up), one frame of `dt` on: stepping down onto it, eased at
 * FOOT_DROP_SPEED as before (a slope is followed exactly), when it dropped
 * away by no more than FOOT_SNAP, or than a walkable slope drops over the
 * way walked this frame; else falling onto it at WALK_GRAVITY from rest,
 * the walk going on across as it does (fluid WALK's speed is level under
 * gravity, so it carries the walker over a dip). Display only, as all of
 * groundFluid: the anchor still takes the step down, and the chain gets the
 * same steps.
 */
function dropTo(h: number, target: number, stepG: number, dt: number): number {
  const level = Math.hypot(st.v.x, st.v.y, st.v.z) * stepG
  // A slow frame walks further, but never so far that a gibson's drop reads as a slope: under FOOT_FOLLOW_MAX at any frame rate.
  const follow = Math.min(FOOT_FOLLOW_MAX, Math.max(FOOT_SNAP, (FOOT_SLOPE * level * dt) / stepG)) * stepG
  if (!foot.dropping && h - target <= follow + 1e-9) return Math.max(target, h - FOOT_DROP_SPEED * stepG * dt)
  foot.dropping = true
  // The arc itself over the frame, whatever the frame rate: v t + g t^2 / 2.
  const fell = foot.vy * dt + (WALK_GRAVITY * dt * dt) / 2
  foot.vy += WALK_GRAVITY * dt
  return Math.max(target, h - fell)
}

/** The step WALK's drop under the cursor (restDrop, along its gravity), in gibsons: kept for this gibson, asked again every FOOT_ITEMS_MS (walls arriving). */
let stepKept = { key: '', at: -Infinity, drop: REST_FLOOR }
function stepWalkDrop(at: Position, plane: number, scaleExp: number, g: AxisDirection, now: number): number {
  // Zoomed out past a gibson: the cell's floor, as everywhere (scene/useRestDrop.ts).
  if (scaleExp !== 0) return REST_FLOOR * 2 ** scaleExp
  // A moving shard's walls moving (walkWalls motionKeyAt) asks again.
  const k = `${plane}|${at.x},${at.y},${at.z}|${g.axis}${g.dir}|${motionKeyAt(at, plane, keyReach(0, 1))}`
  if (k === stepKept.key && now - stepKept.at <= FOOT_ITEMS_MS) return stepKept.drop
  const r = restDrop(at, plane, g)
  stepKept = { key: k, at: now, drop: r.drop }
  return r.drop
}

/** The step WALK's floor under the eased walker point (stepFloor): the walls near it, and what it lifted the point by at the last frame. */
const stepKeep = { key: '', at: -Infinity, items: [] as WallItem[], lift: 0, last: null as number | null, floorKey: '', floor: null as number | null }

/**
 * The step WALK's walker point, as the rig eases it from one gibson to the
 * next (scene/Scene.tsx Rig): how far, in gibsons along up, to lift it onto
 * the ground under its footprint, 0 when it is already on or above it
 * (arkinox, 2026-11-23: "I am dipping under the floor"). The rig eases the
 * point along a straight line toward the next standing place, which on a
 * hill's crown or over a stair's nosing runs
 * under the ground; and a walker point even a hair under the ground holds
 * the camera at the feet (store/walkWalls.ts eyeReach: inside a solid), so
 * the whole view dropped into the hill for those frames. `lead` is the eased
 * point, cyberspace gibsons from the middle of the cursor's gibson. The
 * ground is found the way fluid WALK finds it (groundUnder from the
 * cursor's middle, then footGround), at a gibson's zoom only. In a fall
 * the height is the fall's, which the rig follows exactly, but the way
 * across still lags, so a fall off a slope is lifted out of the slope behind
 * it too. A lift that comes on faster than RISE_FOLLOW_SPEED (a stair's
 * nosing), out of a fall, is followed by the camera over GLIDE_TAU_S, as
 * fluid WALK's riser is (lib/walkEye.ts walkRise). Display only: nothing
 * moves and nothing is published.
 */
export function stepFloor(lead: readonly [number, number, number], now: number = walkNow()): number {
  const dt = stepKeep.last === null ? 0 : Math.min(MAX_DT, Math.max(0, (now - stepKeep.last) / 1000))
  stepKeep.last = now
  const cs = useCyberspace.getState()
  if (!cs.walking || walkGlide.exact || cs.scaleExp !== 0) { stepKeep.lift = 0; return 0 }
  // In a fall the height is the fall's own (the rig follows it exactly), and only the eased way across lags it.
  const falling = fallState() !== null || walkFall.active
  const g = useWalk.getState().gravity ? walkDown() : WORLD_DOWN
  const up = upOf(g)
  const ui = AXIS_INDEX[up.axis]
  const k = `${cs.plane}|${cs.cursor.x},${cs.cursor.y},${cs.cursor.z}|${motionKeyAt(cs.cursor, cs.plane, keyReach(Math.max(Math.abs(lead[0]), Math.abs(lead[1]), Math.abs(lead[2])), 1))}`
  if (k !== stepKeep.key || now - stepKeep.at > FOOT_ITEMS_MS) {
    stepKeep.items = wallItemsAt(cs.plane, cs.cursor)
    stepKeep.key = k
    stepKeep.at = now
    stepKeep.floorKey = ''
  }
  const height = lead[ui] * up.dir
  // Kept while the point across (to GROUND_QUANT gibsons), the walls and their down stay put: a walker
  // at rest asks nothing. Its height matters only to a search that starts under the middle (below).
  const low = height + 1 < 0
  const q = (v: number): number => Math.round(v / GROUND_QUANT)
  const fk = `${k}|${stepUpMax()}|${walkRide.active ? 'ride' : ''}|${g.axis}${g.dir}|${ui === 0 ? '' : q(lead[0])},${ui === 1 ? '' : q(lead[1])},${ui === 2 ? '' : q(lead[2])}|${low ? q(height) : ''}`
  if (fk !== stepKeep.floorKey) {
    // Searched from the cursor's middle, which is clear: the eased point may be under the ground.
    const flat: [number, number, number] = [lead[0], lead[1], lead[2]]
    flat[ui] = 0
    const pending = { pending: false }
    let col = groundUnder(cs.cursor, flat, stepKeep.items, g, Number(stepUpMax()), Number(STEP_DOWN_MAX + 1n), pending)
    // Far under the middle (a fall's last frame, drawn a little past the floor it reaches): searched from a gibson over the point.
    if (col === null && low) {
      flat[ui] = (height + 1) * up.dir
      col = groundUnder(cs.cursor, flat, stepKeep.items, g, Number(stepUpMax()), Number(STEP_DOWN_MAX + 1n), pending)
    }
    stepKeep.floor = col === null ? null : footGround(cs.cursor, flat, col, stepKeep.items, g, pending, undefined, footStill())
    // A shard still being built is asked about again next frame.
    stepKeep.floorKey = pending.pending ? '' : fk
  }
  const floor = stepKeep.floor
  const lift = floor === null ? 0 : Math.max(0, floor - height)
  // A nosing met at once: the camera trails it up (walkRise), as fluid WALK's riser. The rig keeps
  // each lift in the eased point, so `lift` is this frame's rise alone, measured as fluid WALK measures one.
  const jump = lift - RISE_FOLLOW_SPEED * dt
  if (jump > 0 && !falling) {
    walkRise.offset -= jump
    walkRise.up.axis = up.axis
    walkRise.up.dir = up.dir
    walkRise.well.on = false
  }
  stepKeep.lift = lift
  return lift
}

/** The ground under the drawn point (groundUnder), kept while the anchor, the walls and the drawn point (to GROUND_QUANT gibsons) stay put. */
function groundAt(at: Position, lead: readonly [number, number, number], items: readonly WallItem[], g: AxisDirection, rise: number, drop: number, downKey: string): number | null {
  const q = (v: number): number => Math.round(v / GROUND_QUANT)
  const k = `${foot.itemsKey}|${at.x},${at.y},${at.z}|${downKey}|${rise}|${q(lead[0])},${q(lead[1])},${q(lead[2])}`
  if (k === foot.colKey) return foot.col
  const out = { pending: false }
  foot.col = groundUnder(at, lead, items, g, rise, drop, out)
  if (out.pending) foot.pending.pending = true
  foot.colKey = out.pending ? '' : k
  return foot.col
}

/**
 * The drawn point `lead` (cyberspace gibsons from the anchor's middle), which
 * the ground search could not reach by any lift (groundUnder's null), held
 * back toward the anchor, level, HOLD_MARGIN short of the first face the
 * level line at the feet's height, `height` gibsons up from the middle,
 * meets on its way out to it (store/walkWalls.ts clearShare). Fluid WALK
 * holds the smooth position short of a wall at the walker's middle
 * (FLUID_FACE_GAP), but the feet stand lower, where a steep slope's foot (a
 * culvert's side, a cliff's toe) leans further toward the walker: drawn the
 * whole way out, they were inside it, and the camera with them. `lead` is
 * moved and `pull` says by how much, cyberspace gibsons. True when it moved.
 */
function holdBack(at: Position, lead: [number, number, number], height: number, items: readonly WallItem[], g: AxisDirection, pull: [number, number, number]): boolean {
  const f = clearShare(at, lead, height, items, g, HOLD_MARGIN)
  if (!(f < 1)) return false
  const ui = AXIS_INDEX[upOf(g).axis]
  for (let q = 0; q < 3; q++) {
    if (q === ui) continue
    pull[q] += lead[q] * (1 - f)
    lead[q] *= f
  }
  return true
}

/** How far above the anchor's floor, beyond what a walkable slope rises out to the drawn point (FOOT_SLOPE), its ground must be before offWallSide asks whether it is a wall's side, in gibsons. */
const STEEP_RISE = 1 / 16

/** How many halvings offWallSide makes to find where the ground stops being a wall's side: to a 64th of the way. */
const OFF_WALL_STEPS = 6

/**
 * The drawn point `lead` stood on `col`, `under` being the anchor's floor:
 * when `col` is the side of a wall (store/walkWalls.ts steepGround), which the
 * ground search's lifts climb onto beside a steep face, the point is drawn
 * nearer the anchor, as far out as it still stands on ground, found to a
 * 64th of the way (OFF_WALL_STEPS), so it slides along the wall's foot
 * rather than jumping (`lead` and `pull` updated); the ground there comes
 * back. The anchor's own middle (none of the way) always stands.
 */
function offWallSide(at: Position, lead: [number, number, number], col: number, under: number, items: readonly WallItem[], g: AxisDirection, rise: number, drop: number, pull: [number, number, number]): number | null {
  if (!steepGround(at, lead, col, items, g)) return col
  const ui = AXIS_INDEX[upOf(g).axis]
  const was: [number, number, number] = [lead[0], lead[1], lead[2]]
  const groundAtShare = (f: number): number | null => {
    for (let q = 0; q < 3; q++) if (q !== ui) lead[q] = was[q] * f
    return groundUnder(at, lead, items, g, rise, drop)
  }
  const stands = (gr: number | null): boolean => gr !== null && (gr <= under + STEEP_RISE || !steepGround(at, lead, gr, items, g))
  let lo = 0, hi = 1
  let ground = groundAtShare(0)
  for (let n = 0; n < OFF_WALL_STEPS; n++) {
    const mid = (lo + hi) / 2
    const gr = groundAtShare(mid)
    if (stands(gr)) { lo = mid; ground = gr } else hi = mid
  }
  groundAtShare(lo)
  // A side all but upright is edge-on to the ground search's line down, which finds the floor under its foot:
  // the point is held short of the side at the floor's height too (holdBack's line), and the ground found again.
  const f = clearShare(at, lead, under, items, g, HOLD_MARGIN)
  if (f < 1) ground = groundAtShare(lo * f)
  for (let q = 0; q < 3; q++) if (q !== ui) pull[q] += was[q] - lead[q]
  return ground
}

/** How far short of a face holdBack holds the drawn point, in gibsons. */
const HOLD_MARGIN = 1 / 32

/**
 * Whether the footprint stands the drawn walker on still walls only
 * (footGround `still`): out of contact, never on a moving object, a moving
 * shard's own faces or a moving part placed inside a still shard. One that
 * comes into the footprint pushes the walker (store/useWalk.ts bodyPushes)
 * or is stood on once it is under the walker's middle; it never lifts the
 * drawing onto itself first (a ring's rim swept in beside the feet). In
 * contact the ride draws the walker (lib/walkEye.ts walkRide), on what it
 * stands on.
 */
function footStill(): boolean {
  return !walkRide.active
}

/** The ground under the footprint at the drawn point (store/walkWalls.ts footGround), kept while the anchor, the walls, the drawn point and the ground under it stay put. */
function footAt(at: Position, lead: readonly [number, number, number], ground: number, items: readonly WallItem[], g: AxisDirection, downKey: string): number {
  const q = (v: number): number => Math.round(v / GROUND_QUANT)
  const k = `${foot.itemsKey}|${walkRide.active ? 'ride' : ''}|${at.x},${at.y},${at.z}|${downKey}|${q(lead[0])},${q(lead[1])},${q(lead[2])}|${q(ground)}`
  if (k === foot.printKey) return foot.print
  const out = { pending: false }
  foot.print = footGround(at, lead, ground, items, g, out, undefined, footStill())
  // A shard still being built is asked about again next frame.
  foot.printKey = out.pending ? '' : k
  return foot.print
}

/** How finely groundAt's key tells one drawn point from another, in gibsons: far under a pixel. */
const GROUND_QUANT = 1 / 4096

const AXIS_INDEX: Record<AxisName, 0 | 1 | 2> = { x: 0, y: 1, z: 2 }

/**
 * How far from the walker's gibson, in gibsons, the ground answers kept under a motion key reach (walkWalls
 * motionKeyAt): the drawn point (`lead`, gibsons) and KEY_REACH of the zoom's cells round it (`stepG` gibsons each),
 * and a few gibsons more. A moving shard whose walls never come that near moves none of those answers.
 */
function keyReach(lead: number, stepG: number): number {
  return lead + KEY_REACH * stepG + 4
}

/** How many of the zoom's cells round the drawn point a kept ground answer looks: the step up and down, the footprint, its slopes and the pulls back (all a few), with room to spare. */
const KEY_REACH = 8

/** The walls near the walker at `at`, listed again every FOOT_ITEMS_MS or on a new gibson. */
function itemsNear(plane: number, at: Position, now: number, stepG: number): WallItem[] {
  // A moving shard's walls moving (walkWalls motionKeyAt) near enough to meet what is asked asks every kept answer again.
  const reach = keyReach(Math.max(Math.abs(walkGlide.x), Math.abs(walkGlide.y), Math.abs(walkGlide.z)) * stepG, stepG)
  const k = `${plane}|${at.x},${at.y},${at.z}|${motionKeyAt(at, plane, reach)}`
  if (k !== foot.itemsKey || now - foot.itemsAt > FOOT_ITEMS_MS) {
    foot.items = wallItemsAt(plane, at)
    foot.itemsKey = k
    foot.itemsAt = now
    foot.underKey = ''
    foot.colKey = ''
    foot.printKey = ''
  }
  return foot.items
}

/** The surface under the anchor's own middle (groundUnder), kept until the anchor, its gravity or its walls change; never kept while a wall is on its way. */
function underAnchor(at: Position, items: readonly WallItem[], g: AxisDirection, rise: number, drop: number, downKey: string): number | null {
  const k = `${foot.itemsKey}|${at.x},${at.y},${at.z}|${downKey}|${rise}`
  if (k === foot.underKey) return foot.under
  foot.under = groundUnder(at, [0, 0, 0], items, g, rise, drop, foot.pending)
  foot.underKey = foot.pending.pending ? '' : k
  return foot.under
}

/** The axes across each gravity axis, and so the ones a diagonal may use: kept, so a frame allocates no list. */
const LEVEL: Record<AxisName, readonly AxisName[]> = { x: ['y', 'z'], y: ['x', 'z'], z: ['x', 'y'] }

/** One step of the walk's motion, `dt` seconds: the speed, the smooth position, what holds it, and the crossings due. */
function substep(dt: number, now: number, wish: Vec, gravity: boolean, g: AxisDirection, level: readonly AxisName[], length: bigint): void {
  const falling = fallState() !== null
  // Events ahead of the chain (store/walkAhead.ts): with the parked
  // slowdown on (store/walkLimits.ts SYNC_SLOWDOWN_ON) the speed eases from
  // FLUID_EASE_FROM to its slowest at FLUID_HOLD_AT; off (as now), and with
  // the sync limit off in Settings, it is 1.
  const factor = walkSpeedFactor(eventsAhead())
  // SHIFT or the stick's edge: the cap eases up to the run and back down,
  // never a snap. Only on the ground: a running jump keeps its speed to the
  // landing, whatever is let go in the air (and a run begun in the air
  // begins as it lands).
  if (!falling) st.run = easeRun(st.run, runHeld(), dt)
  // In a ship (lib/ships/drive.ts): the speed is the ship's own, in gibsons a second, and so are its push and its brakes.
  const ship = shipDrive.seated
  // On Mossweave the walk is slower and there is no run (lib/fluidWalk.ts MOSS_WALK_SPEED): eased on and off as the
  // run is, and as the run, only on the ground, so a jump keeps the speed it left with.
  if (!falling) st.moss = easeRun(st.moss, !ship && mossUnderfoot(), dt)
  const max = ship ? shipAsk.speed / Number(length) : mossCap(capFor(st.run), st.moss) * factor
  // Gravity wells on the ship (store/shipWells.ts): the push aims for the throttle's way and speed plus what the wells
  // lend, and may pick up as fast as they lend it; then the ship is kept off their cores.
  const pulled = shipPull && dt > 0 && st.anchor !== null
  // Held in an orbit (store/shipOrbit.ts): the speed is the circle's, set here; let go (a wall, the thrusters), the ship flies on as ever.
  if (orbiting && dt > 0 && st.anchor !== null && !orbitSubstep(st.anchor, st.frac, st.v, Number(length), orbitPlane, shipAsk.side, shipAsk.lift, dt)) orbiting = false
  if (orbiting) { /* the orbit set the speed */ } else if (pulled) {
    const most = shipWellsBefore(st.anchor!, st.frac, st.v, wish, shipAsk.speed, shipAsk.raw, Number(length), dt, shipAim)
    accelerate(st.v, shipAim, most, shipWellsPush.accel, shipWellsPush.decel, dt)
  } else if (ship) accelerate(st.v, wish, max, shipDrive.accel / Number(length), shipDrive.decel / Number(length), dt)
  else if (falling) accelerate(st.v, wish, max, FLUID_AIR_ACCEL, FLUID_AIR_DECEL, dt)
  else accelerate(st.v, wish, max, FLUID_ACCEL, FLUID_DECEL, dt)
  if (gravity) st.v[g.axis] = 0
  for (const a of AXES) { prevFrac[a] = st.frac[a]; st.frac[a] += st.v[a] * dt }
  if (pulled) shipWellsAfter(st.anchor!, st.frac, st.v, Number(length))
  const going = pulled ? len(st.v) : 0

  // A drift off the way you push (under 22.5 degrees of it), or a coast with
  // nothing held, never walks off a ledge.
  const w = len(wish)
  const edgeSafe = (a: AxisName): boolean => gravity && !falling && (w <= 1e-9 || Math.abs(wish[a]) < DRIFT * w)
  // In the air the height changes under a held face: asked again as often as a held key pressed.
  const recheck = falling ? AIR_RECHECK_MS : RECHECK_MS

  // Heading out of the middle along an axis not yet asked from this anchor:
  // ask now whether the next gibson that way can be entered, so a wall is
  // met at its face (the eye slows to it) instead of passed and put back. A
  // step a wall cuts short (a coarse zoom) is a wall too.
  for (const a of AXES) {
    if (Math.abs(st.frac[a]) < PROBE_FROM || st.frac[a] * st.v[a] <= 0) continue
    const dir: 1 | -1 = st.frac[a] > 0 ? 1 : -1
    const k = key(a, dir)
    if (st.held.has(k) || st.open.has(k)) continue
    if (ship && shipWall({ axis: a, dir }, null, length)) { holdAt({ axis: a, dir }, FLUID_WALL_REACH, now, false); shipDrive.onWall?.(); continue }
    const res = fluidCross({ axis: a, dir }, null, edgeSafe(a), true)
    if (res.kind === 'moved' && whole(res, a, length)) st.open.add(k)
    else if (res.kind === 'moved') holdAt({ axis: a, dir }, wallLimit({ axis: a, dir }, length), now, false)
    else if (res.kind === 'held') holdAt({ axis: a, dir }, res.by ? wallLimit({ axis: a, dir }, length) : FLUID_EDGE_REACH, now, !res.by)
  }

  // Faces and edges already known to hold: the smooth position stays inside, and the speed into them stops.
  for (const a of AXES) {
    if (st.frac[a] === 0) continue
    const dir: 1 | -1 = st.frac[a] > 0 ? 1 : -1
    const h = st.held.get(key(a, dir))
    if (!h) continue
    // An edge held only a drift: turned to walk that way on purpose, it lets go.
    if (h.edge && !edgeSafe(a)) { st.held.delete(key(a, dir)); continue }
    if (Math.abs(st.frac[a]) <= h.limit) continue
    // Pushing on it a while: asked again where it stands (a door opened, a
    // wall went, the arc rose over it), so the eye never drifts off the face
    // and back. Not while the walk waits for the chain.
    if (factor > 0 && now - h.at >= recheck && st.v[a] * dir > 0 && !(ship && shipWall({ axis: a, dir }, null, length))) {
      const res = fluidCross({ axis: a, dir }, null, edgeSafe(a))
      if (res.kind === 'moved' && res.rolled) { rolledOver(res.rolled); return }
      if (res.kind === 'moved') { moved(res, { axis: a, dir }, null, length, falling ? g.axis : null); continue }
      h.at = now
    }
    st.frac[a] = dir * h.limit
    stopSpeed(a, dir, now)
  }

  // The eye ahead (eyeLimit): a move that would take it nearer a face in front than FLUID_EYE_GAP goes no nearer than that, or than it was.
  if (walkEyeLead.valid) {
    const eyeUp = upOf(walkDown())
    for (const a of AXES) {
      if (a === eyeUp.axis) continue
      const went = st.frac[a] - prevFrac[a]
      if (went === 0) continue
      const dir: 1 | -1 = went > 0 ? 1 : -1
      const ahead = walkEyeLead[a] * dir
      if (!(ahead > EYE_LEAD_MIN)) continue
      // No further than EYE_LEAD_CAP: an eye further out is the camera's walls' to keep out, as before.
      const limit = eyeLimit({ axis: a, dir }, Math.min(ahead, EYE_LEAD_CAP * Number(length)), eyeUp, length, now)
      if (limit === null || st.frac[a] * dir <= limit) continue
      st.frac[a] = dir * Math.min(st.frac[a] * dir, Math.max(limit, prevFrac[a] * dir))
      if (st.v[a] * dir > 0) st.v[a] = 0
    }
  }

  // The crossings due, a few at most.
  for (let n = 0; n < 4; n++) {
    const due = dueCrossing(st.frac, st.v, level)
    if (!due) break
    const { main, side } = due
    // Stopped: no new gibson. The slowdown never stops now (its slowest is
    // FLUID_SLOWEST, and the fluid pause at FLUID_PAUSE_AT took the stop's
    // place), so this holds only if a factor of 0 ever comes back.
    if (factor === 0) { holdEdges(); break }
    // Fluid paused itself on the last crossing (FLUID_PAUSE_AT): no more.
    if (!fluidOn()) break
    const known = st.held.get(key(main.axis, main.dir))
    if (known && now - known.at < recheck) { holdAt(main, known.limit, known.at, known.edge); continue }
    // A ship meets a grid line this machine cannot cross as a wall, before the step: nothing is walked past it to be put back.
    if (ship && shipWall(main, side, length)) { holdAt(main, FLUID_WALL_REACH, now, false); shipDrive.onWall?.(); continue }
    const res = fluidCross(main, side, edgeSafe(main.axis))
    fluidCounts[res.kind]++
    if (res.kind === 'moved' && res.rolled) { rolledOver(res.rolled); return }
    if (res.kind === 'moved') { moved(res, main, side, length, falling ? g.axis : null); continue }
    if (res.kind === 'wait') { holdEdges(); break }
    // Held: by a wall, measured to its face; by the edge safety, near the edge.
    holdAt(main, res.by ? wallLimit(main, length) : FLUID_EDGE_REACH, now, !res.by)
  }
  if (pulled) shipWellsWall(going, len(st.v))
}

/** Whether a step went its whole length along `a`. */
function whole(res: { from: Position; to: Position }, a: AxisName, length: bigint): boolean {
  const d = res.to[a] - res.from[a]
  return d === length || d === -length
}

/** What is held now (or a tap's nudge), as the way to go. */
function wishNow(now: number, gravity: boolean, g: AxisDirection): Vec {
  if (!walkInputOpen()) { shipAsk.speed = 0; shipAsk.side = 0; shipAsk.lift = 0; shipDrive.asking = 0; return zero() }
  // A ship whose WORK PAD is set down (store/workPadStore.ts): it asks for nothing until the pad is stowed.
  if (shipDrive.seated && shipDrive.frozen) { shipAsk.speed = 0; shipAsk.side = 0; shipAsk.lift = 0; shipDrive.asking = 0; return zero() }
  if (shipDrive.seated) return shipWish(gravity, g)
  // The level push is analog (walkHold heldLevel): the keys as -1, 0 or 1, the phone's stick as far as it is pushed.
  const level = heldLevel()
  let d: { fwd: number; strafe: number; vert: number; view?: boolean } = { ...heldNow(), fwd: level.fwd, strafe: level.strafe }
  const pushes = (x: { fwd: number; strafe: number; vert: number }): boolean => x.fwd !== 0 || x.strafe !== 0 || (!gravity && x.vert !== 0)
  if (!pushes(d) && now < fluidNudge.until) d = { fwd: sgn(fluidNudge.fwd), strafe: sgn(fluidNudge.strafe), vert: sgn(fluidNudge.vert), view: fluidNudge.view }
  if (!pushes(d)) return zero()
  walkPressed()
  const cs = useCyberspace.getState()
  const axes = cs.screenAxes ?? cs.axes()
  const up: AxisName = gravity ? g.axis : axes.up.axis
  // Gravity off, Space and C, R and F push along the view's up (against
  // walkDown, which follows the view whether gravity is on or not;
  // lib/walkKeys.ts).
  const vertical = gravity ? null : verticalAlong('up', d.view === true, axes, walkDown())
  // With no facing to go by (the first frame), the screen's axes, as a press took.
  const forward: Vec = walkFacing.valid ? walkFacing.forward : axisVec(moveDirection(axes, 'away'))
  const right: Vec = walkFacing.valid ? walkFacing.right : axisVec(moveDirection(axes, 'right'))
  // Gravity off, forward and back follow the whole look, pitch and all (arkinox, 2026-11-27); under gravity they stay on the ground.
  return wishOf(forward, right, up, d.fwd, d.strafe, vertical, gravity ? 0 : d.vert, !gravity)
}

const sgn = (n: number): -1 | 0 | 1 => (n > 0 ? 1 : n < 0 ? -1 : 0)

/** What a ship asks of this frame (shipWish): how fast, gibsons a second, along the way wishNow returned. */
const shipAsk = { speed: 0, raw: 0, side: 0, lift: 0 }

/** Whether gravity wells act on the ship this frame (store/shipWells.ts), and where its push aims under them. */
let shipPull = false
/** Whether an orbit holds the ship this frame (store/shipOrbit.ts), and in which plane. */
let orbiting = false
let orbitPlane = 0
const shipAim: Vec = zero()

/**
 * The way a seated ship goes (lib/ships/drive.ts), as WALK goes with gravity off: forward along the whole look, pitch
 * included, at the throttle's speed with nothing held; the sides level, across the screen's up, and up and down along
 * it, at the thrusters' speed, from WALK's own holds (A and D, Space and C, the pad's JUMP and DOWN: store/walkHold.ts)
 * and the throttle's side push. W and S never reach the holds in a ship (hooks/useKeyboard.ts): a forward or back
 * hold is not read here. The speed asked is kept in shipAsk for substep.
 */
function shipWish(gravity = false, g: AxisDirection | null = null): Vec {
  const cs = useCyberspace.getState()
  const axes = cs.screenAxes ?? cs.axes()
  // A ground vehicle under GRAVITY (lib/ships/ground/ride.ts): forward along the look laid flat on the surface under
  // it, at the throttle's speed, and nothing else: its sides steer (store/useShip.ts), JUMP is the walk's own.
  // On the test course (lib/track/hold.ts, ?track=1): the course carries you; the walk asks for nothing of its own (the
  // course sets the walker down where the bike is: scene/trackRide.ts followWalker).
  if (shipDrive.ground && trackHold.on) { shipAsk.speed = 0; shipDrive.asking = 0; return zero() }
  if (shipDrive.ground && gravity && g) {
    // The way it faces; for a frame the scene has not yet read a wrap's new view in, the way it faced, turned with the wrap (store/groundGrip.ts).
    const look: Vec = walkFacing.valid ? walkFacing.forward : groundFacing.valid ? groundFacing : axisVec(moveDirection(axes, 'away'))
    const flat = unitOf({ x: look.x, y: look.y, z: look.z, [g.axis]: 0 })
    const speed = Math.max(0, shipDrive.cruise)
    // Held short of ground still on its way (store/groundAhead.ts).
    shipAsk.speed = Math.min(speed, shipDrive.cap, shipDrive.ahead)
    shipDrive.asking = shipAsk.speed
    return shipAsk.speed > 1e-9 && len(flat) > 1e-9 ? flat : zero()
  }
  const up = axes.up
  const held = heldNow()
  const level = heldLevel(stickShipShare)
  const forward: Vec = walkFacing.valid ? walkFacing.forward : axisVec(moveDirection(axes, 'away'))
  const right: Vec = walkFacing.valid ? walkFacing.right : axisVec(moveDirection(axes, 'right'))
  const f = unitOf(forward)
  // Flying as one attitude (store/shipAttitude.ts): the side thrusters push along the ship's own right and the vertical
  // ones along its own up, upside down or not; else level across the screen's up, as ever.
  const att = shipAtt.on
  const r = att ? { x: shipAtt.right[0], y: shipAtt.right[1], z: shipAtt.right[2] } : unitOf({ ...right, [up.axis]: 0 })
  const side = shipDrive.analogSide !== null ? Math.max(-1, Math.min(1, shipDrive.analogSide)) * shipDrive.sideTop : Math.max(-1, Math.min(1, level.strafe + shipDrive.side)) * shipDrive.thrust
  const lift = held.vert * shipDrive.thrust
  // The side and vertical thrusters as asked, for an orbit's push across its tube (store/shipOrbit.ts).
  shipAsk.side = side
  shipAsk.lift = lift
  const t: Vec = { x: f.x * shipDrive.cruise + r.x * side, y: f.y * shipDrive.cruise + r.y * side, z: f.z * shipDrive.cruise + r.z * side }
  if (att) { t.x += shipAtt.up[0] * lift; t.y += shipAtt.up[1] * lift; t.z += shipAtt.up[2] * lift } else t[up.axis] += up.dir * lift
  const n = len(t)
  shipAsk.speed = Math.min(n, shipDrive.cap)
  // Before the cap: a sling under way holds the throttle's speed through a tank that runs dry (store/shipWells.ts).
  shipAsk.raw = n
  shipDrive.asking = shipAsk.speed
  return n > 1e-9 ? { x: t.x / n, y: t.y / n, z: t.z / n } : zero()
}

function unitOf(v: Vec): Vec {
  const n = len(v)
  return n > 1e-9 ? { x: v.x / n, y: v.y / n, z: v.z / n } : zero()
}

/** Whether the step a seated ship is about to take along `main` (and `side`) crosses a grid line this machine cannot cross (lib/ships/drive.ts wall). */
function shipWall(main: AxisDirection, side: AxisDirection | null, length: bigint): boolean {
  if (!shipDrive.seated || !shipDrive.wall) return false
  const from = useCyberspace.getState().cursor
  const to = { ...from }
  to[main.axis] += BigInt(main.dir) * length
  if (side) to[side.axis] += BigInt(side.dir) * length
  return shipDrive.wall(from, to)
}

function axisVec(d: AxisDirection): Vec {
  const v = zero()
  v[d.axis] = d.dir
  return v
}

/** How far toward a wall along `d` the smooth position may go, in steps: FLUID_WALL_REACH, or FLUID_FACE_GAP short of a nearer face. */
function wallLimit(d: AxisDirection, length: bigint): number {
  const cs = useCyberspace.getState()
  const fall = fallState()
  const items = fall ? fall.items : wallItemsAt(cs.plane, cs.cursor)
  // In the air, measured at the height the eye is at, not where the hop began.
  const from = fall && walkFall.active ? raised(cs.cursor, fall.down, BigInt(Math.round(walkFall.offset))) : cs.cursor
  // Measured with the walker's width, as its steps are (store/walkWalls.ts WALKER_HALF_WIDTH): the smooth position stops at the face the step would.
  const up = upOf(wellHold.stand ?? (useWalk.getState().gravity ? walkDown() : WORLD_DOWN))
  const face = faceDistance(from, d.axis, d.dir, items, length, up)
  const n = Number(length)
  // The face is measured from the anchor, where the eye is at the middle.
  if (face === null) return FLUID_WALL_REACH
  return Math.max(0, Math.min(FLUID_WALL_REACH, (face - FLUID_FACE_GAP) / n))
}

/** The smooth position before this substep moved it, by axis (substep's scratch). */
const prevFrac = zero()

/** An eye less than this far ahead of the walker's point the way it goes, in gibsons, is on its centre line: the walls are the body's alone, as before. */
const EYE_LEAD_MIN = 1e-6

/**
 * The furthest ahead the eye is taken to be by eyeLimit, in steps: half a
 * step less FLUID_EYE_GAP, about 0.33 (review of #1249, ruled A). Then a
 * gibson whose far wall is any distance past its middle (a corridor's
 * corner, a stair's landing, a wall off the grid) can still be entered, as
 * a walker with no eye ahead enters it: from the gibson before, the eye's
 * limit is half a step past the far wall's distance beyond the middle, so
 * always past the crossing. An eye further out than this is taken to be
 * here; past it, as before #1249, the camera's walls (store/walkWalls.ts
 * eyePlace) pull the rest of it back when it meets a face.
 */
export const EYE_LEAD_CAP = 0.5 - FLUID_EYE_GAP

/** How long an eyeLimit answer is kept for one anchor, way, eye height and lead, in ms: as long as the walls are (FOOT_ITEMS_MS). */
const EYE_KEEP_MS = FOOT_ITEMS_MS

/** eyeLimit's answers for this anchor (cleared with clearAsked), by way, eye height and lead. */
const eyeKept = new Map<string, { limit: number | null; at: number }>()

/** The most eyeLimit answers kept at once: a long turn at one anchor asks for many leads, and the oldest go first. */
const EYE_KEPT_MAX = 64

/**
 * How far toward a face in front along `d` the smooth position may go, in
 * steps from the anchor's middle, when the WALK camera's eye is `lead`
 * gibsons ahead of the walker's point that way (lib/walkEye.ts walkEyeLead;
 * arkinox, 2026-12-11: "consider the eye as the forward collision point"):
 * as far as leaves the eye FLUID_EYE_GAP short of the first face it would
 * meet, or null when no face is near enough to matter before the next
 * crossing.
 *
 * The eye meets only what the walker itself would be held by. The walker's
 * own way along `d` is walked first, a step at a time, as a press walks it
 * (store/walkStep.ts walkStep: under GRAVITY the stair step-up and
 * step-down, the body held under a low face), over every gibson the eye
 * spans; then the face is measured from where that way ends, at the eye's
 * height over it. Anything the way climbs onto or passes (a stair's risers,
 * at any lead) is never a wall to the eye: on a stair the eye may still
 * touch the next step, as it did before, and the camera's walls keep it
 * out (scene/walkEyeRig.ts), so a stair climbs exactly as before. A wall, a
 * slab or lintel at head height that holds the body, or the wall at a
 * stair's top is met by the eye.
 *
 * The face is measured as wallLimit measures the walker's (faceDistance,
 * with the walker's width), against the faces that hold a body (bodyWalls),
 * as the camera's walls are. The eye's height over the walker's point is
 * the smooth position and its glide, the drawn feet (groundFluid), the
 * fall's arc, and the eye over the feet. In the air the way is not walked:
 * the face is measured from the anchor at the arc's height. The answer may
 * be less than 0 (the eye is further ahead than the face is from the
 * middle): substep then keeps the walker where it is, never shoving it.
 *
 * Not measured: an eye further ahead than EYE_LEAD_CAP is taken to be at
 * it (the camera's walls take the rest, as before); the eye's offset across
 * the way (an eye off to one side, or the side of an eye ahead when walking
 * at an angle) is measured on the walker's own line; the step WALK (fluid paused or off) is unchanged, its
 * walker at a gibson's middle and the camera's walls as before.
 */
function eyeLimit(d: AxisDirection, lead: number, up: AxisDirection, length: bigint, now: number): number | null {
  const cs = useCyberspace.getState()
  const fall = fallState()
  const n = Number(length)
  // The eye's height over the anchor's middle, gibsons along `up`: the smooth position and its glide, the drawn feet (groundFluid), the fall's arc, then the eye over them.
  const fallH = fall && walkFall.active && walkFallUp.axis === up.axis ? walkFall.offset * walkFallUp.dir * up.dir : 0
  const feet = foot.h !== null && foot.upAxis === up.axis ? foot.extra * foot.upDir * up.dir : 0
  const h = (st.frac[up.axis] + st.glide[up.axis]) * up.dir * n + feet + fallH + walkEyeLead[up.axis] * up.dir
  const c = cs.cursor
  const k = `${cs.plane}|${c.x},${c.y},${c.z}|${d.axis}${d.dir}|${up.axis}${up.dir}|${Math.round(h * 64)}|${Math.round(lead * 64)}|${n}`
  const kept = eyeKept.get(k)
  if (kept && now - kept.at <= EYE_KEEP_MS) return kept.limit
  const all = fall ? fall.items : wallItemsAt(cs.plane, cs.cursor)
  const down: AxisDirection = { axis: up.axis, dir: up.dir > 0 ? -1 : 1 }
  // The steps the eye spans before this anchor's crossing: past them a face is too far off to hold the eye here.
  const span = Math.ceil(0.5 + FLUID_EYE_GAP + lead / n)
  // The walker's own way along `d`, a whole step at a time, until it is held, leaves the ground, or passes the eye's span.
  let end: Position = cs.cursor
  let walked = 0
  if (!fall) {
    const gravity = useWalk.getState().gravity
    const body = walkerBody()
    while (walked < span) {
      const step = walkStep(end, d.axis, d.dir, length, all, gravity, down, body)
      if (step.to[d.axis] - end[d.axis] !== BigInt(d.dir) * length) break
      end = step.to
      walked++
      if (gravity && !standing(end, all, true, down)) break
    }
  }
  let limit: number | null = null
  if (walked < span) {
    // From the whole gibson nearest the eye's height over where the way ends, and the rest of it as faceDistance's rise (under half a gibson either way).
    const whole = Math.round(h)
    const from = raised(end, down, BigInt(whole))
    // Far enough for the eye at this anchor's edge (half a step), its lead and its gap.
    const reach = BigInt(Math.max(1, Math.ceil((0.5 + FLUID_EYE_GAP - walked) * n + lead))) + 1n
    const face = faceDistance(from, d.axis, d.dir, bodyWalls(all), reach, up, false, h - whole)
    if (face !== null) limit = (walked * n + face - lead) / n - FLUID_EYE_GAP
  }
  if (eyeKept.size >= EYE_KEPT_MAX) eyeKept.delete(eyeKept.keys().next().value as string)
  eyeKept.set(k, { limit, at: now })
  return limit
}

/** Waiting (walls on their way, or the chain to catch up): the smooth position stays in its gibson, at its edge, and the speed out of it stops. */
function holdEdges(): void {
  for (const a of AXES) {
    // Past the edge and still going out (a diagonal's second axis, already crossed, is coming back in: left alone).
    if (Math.abs(st.frac[a]) <= 0.5 || st.frac[a] * st.v[a] < 0) continue
    const dir = st.frac[a] > 0 ? 1 : -1
    st.frac[a] = dir * (0.5 - 1e-3)
    if (st.v[a] * dir > 0) st.v[a] = 0
  }
}

/**
 * The anchor took a step (`res`), crossing along `main` (and `side`): along
 * the way it crossed, the smooth position is now that much nearer the new
 * middle; across it (a stair's rise, a settle), the eye stays where it was
 * and glides up or down onto it.
 */
function moved(res: { from: Position; to: Position }, main: AxisDirection, side: AxisDirection | null, length: bigint, fallAxis: AxisName | null): void {
  const d = stepsBetween(res.to, res.from, length)
  for (const a of AXES) {
    // In the air the height is the fall's own eye (walkFall), never a glide.
    if (d[a] === 0 || a === fallAxis) continue
    // The eye ahead's move this substep (eyeLimit) is measured across the crossing, not as a step back.
    if (a === main.axis || (side && a === side.axis)) { st.frac[a] -= d[a]; prevFrac[a] -= d[a] }
    else st.glide[a] -= d[a]
  }
  st.anchor = { ...useCyberspace.getState().cursor }
  clearAsked()
}

/**
 * The anchor went over a Mossweave edge (store/useWalk.ts fluidCross, lib/materials/mossCorner.ts): one gibson along
 * the way walked and one down, and down has turned onto the face round the edge. The drawn point stays where it was
 * and the speed carries on round the edge, so the walk never stops for it.
 */
function rolledOver(r: { along: AxisDirection; down: AxisDirection }): void {
  rollOver(st.frac, st.glide, st.v, r.along, r.down)
  for (const a of AXES) prevFrac[a] = st.frac[a]
  st.anchor = { ...useCyberspace.getState().cursor }
  clearAsked()
}

/** Bring the smooth position inside its gibson along `a`, no nearer than `limit` to the way `d`: the eye stays where it was and glides there. */
function within(a: AxisName, d = 1, limit = 0.5 - 1e-3): void {
  let to = Math.max(-(0.5 - 1e-3), Math.min(0.5 - 1e-3, st.frac[a]))
  if (to * d > limit) to = d * limit
  st.glide[a] += st.frac[a] - to
  st.frac[a] = to
}

/** Keep the smooth position within `limit` steps of the middle along `d`, stop the speed that way, and remember it for this anchor (`edge`: the edge safety held it, not a wall). */
function holdAt(d: AxisDirection, limit: number, now: number, edge: boolean): void {
  const a = d.axis
  if (st.frac[a] * d.dir > limit) st.frac[a] = d.dir * limit
  stopSpeed(a, d.dir, now)
  st.held.set(key(a, d.dir), { limit, at: now, edge })
}

/** The speed a face last stopped: which way it was going, how fast, and when. Kept a moment, for a face that turns the walk onto itself (fluidCarry). */
const stopped = { axis: 'x' as AxisName, dir: 1 as 1 | -1, speed: 0, at: -Infinity }
/** How long a stopped speed is still the speed you came with, in ms: the frame of the stop and a few after. */
const CARRY_MS = 120

/** The speed along `a` the way `dir` stops, as at a face. */
function stopSpeed(a: AxisName, dir: 1 | -1, now: number): void {
  if (!(st.v[a] * dir > 0)) return
  const speed = Math.abs(st.v[a])
  // Still pushing at the same face, the little speed picked up between two stops is not the speed you came with.
  if (speed > stopped.speed || now - stopped.at > CARRY_MS || stopped.axis !== a || stopped.dir !== dir) { stopped.axis = a; stopped.dir = dir; stopped.speed = speed; stopped.at = now }
  st.v[a] = 0
}

/**
 * A face you walked `into` has turned the walk onto itself (store/mossCaught.ts: a Mossweave wall met on foot): the
 * speed it stopped a moment ago carries on the way `to`, where the turn takes the way you were going, so meeting the
 * wall is no stop (the owner, 2026-12-26: "walking face first into a mossweave isn't smooth").
 */
export function fluidCarry(into: Readonly<AxisDirection>, to: Readonly<AxisDirection>, now: number = walkNow(), most: number = MOSS_WALK_SPEED): void {
  if (stopped.axis !== into.axis || stopped.dir !== into.dir || now - stopped.at > CARRY_MS || stopped.speed <= 0) return
  // Onto Mossweave: no faster than you walk on it, from the first frame. A ground vehicle's seat (store/groundGrip.ts)
  // asks for all of it (`most`), and is no walker on Mossweave.
  st.v[to.axis] = to.dir * Math.min(stopped.speed, most)
  if (most === MOSS_WALK_SPEED) st.moss = 1
  stopped.speed = 0
}

/** The glide fades toward nothing (GLIDE_TAU_S), whatever the frame rate. */
function decay(dt: number): void {
  if (dt <= 0) return
  const k = Math.exp(-dt / GLIDE_TAU_S)
  for (const a of AXES) st.glide[a] = Math.abs(st.glide[a] * k) < 1e-4 ? 0 : st.glide[a] * k
}

/** Forget what was asked from the old anchor. */
function clearAsked(): void {
  st.held.clear()
  st.open.clear()
  probeWait.clear()
  eyeKept.clear()
}

function same(a: Position, b: Position): boolean {
  return a.x === b.x && a.y === b.y && a.z === b.z
}

// ---------------------------------------------------------------------------
// GRAVITY WELLS (DECK-0010 §8.12.7): the walker under their field.
//
// | Part | What happens |
// |---|---|
// | taking hold | under gravity, fluid WALK, the field reaching the walker's point: a fall ends where it is (store/useWalk.ts wellsTakeHold), the drawn walker glides from where it was |
// | the step | lib/gravityWell/wellWalk.ts wellStep, in gibsons: G pulls whichever way it points, the walk's own speeds across the plane square to up, a core holds the walker on its surface |
// | the ground | standing on a face (wellHold.stand, its own down), a crossing goes up a riser and down one as an ordinary step does (store/walkStep.ts), and the drawn feet follow the ground as everywhere (groundFluid): only which way is up has changed (owner, 2026-12-20: "I should be able to step-up on a mostly-flat plane") |
// | the air | walls alone, no stairs, and no grip: the whole of G moves the walker (wellWalk.ts wellStep) |
// | blocks | a face G presses the walker against is stood on, and grips it until the pull along it passes 3 times the press into it (wellWalk.ts GRIP_STATIC) |
// | up | eased toward -G over about 0.4 s, held under 1/16 g; eased home to the walk's own up once the wells let go |
// | letting go | the field no longer reaches the walker (it walked out, the well went), or gravity went off: the walk's own gravity again, a fall if in the air |
// | what it changes | nothing published: the walk records the gibsons it crosses as it records every walk (§8.12.10) |

/** The step's inputs, made once (no allocation in a frame). */
const wellEnv: WellStepEnv = { field: wellField, plane: 0, dt: 0, down: vec3(0, -1, 0), g: WALK_GRAVITY, wish: vec3(), accel: 0, decel: 0, airAccel: 0, airDecel: 0 }
const wellWish: WishInput = { forward: vec3(0, 0, -1), right: vec3(1, 0, 0), up: wellWalker.up, fwd: 0, strafe: 0, speed: 0 }
const wellEase = { dt: 0, tau: UP_TAU_S }
/** The world's own gravity, 1 g along the walk's down: what the up eases home to. */
const homeG = vec3(0, -1, 0)
const AX_I: Record<AxisName, 0 | 1 | 2> = { x: 0, y: 1, z: 2 }

/** What outpullsWorld measures. */
const pullNow = vec3()
/** Whether the wells' own pull at the walker is stronger than what they leave of the world's (wellFrame, before a first press). */
function outpullsWorld(plane: number): boolean {
  const d = wellEnv.down
  wellField.gravityAt(wellWalker.p, plane, d, pullNow)
  const world = 1 - wellField.io[W_OUT]
  const x = pullNow[0] - d[0] * world
  const y = pullNow[1] - d[1] * world
  const z = pullNow[2] - d[2] * world
  return x * x + y * y + z * z > world * world
}

/** How hard each well would pull the walker were gravity on, and where it is, for the warning alone (wellFrame). */
const wouldPull = new Float64Array(wellField.pulls.length)
const wouldAt = vec3()
const wouldG = vec3()

/**
 * Whether the wells hold the walker this frame: taking hold, keeping it, or letting go. The walk's down is `g`.
 * `idle`: gravity is off, walking; the wells whose pull reaches the walker are told to the warning as ones that would
 * pull it, and nothing else is done with them.
 */
function wellFrame(gravity: boolean, idle: boolean, g: AxisDirection, plane: number, length: bigint, realNow: number, dt: number): boolean {
  const field = wellField
  field.io[NOW] = realNow
  // Wild wells (behind ?wildwells=1) to where they are now, by the world clock; off, nothing.
  if (wildWellsOn()) field.tick(wildClock.now())
  const d = wellEnv.down
  d[0] = 0; d[1] = 0; d[2] = 0
  d[AX_I[g.axis]] = g.dir
  const k = Number(length)
  const b = wellWalker
  let reach = false
  if (gravity && field.any() && st.anchor) {
    field.setAnchor(st.anchor)
    b.p[0] = st.frac.x * k; b.p[1] = st.frac.y * k; b.p[2] = st.frac.z * k
    reach = field.reaches(b.p, plane)
    if (reach && !wellHold.active && wellHold.opening !== null) {
      if (field.easing(realNow) || (wellHold.opening === 'still' && !outpullsWorld(plane))) reach = false
      else wellHold.opening = null
    }
  }
  if (reach && !wellHold.active) {
    // Taken hold of standing (no fall, no jump): it stands on the same ground, its feet where they were; else the drawn
    // walker is where the eye glides from.
    const standing = fallState() === null && !fluidFeetFalling()
    if (!standing) for (const a of AXES) st.glide[a] += walkGlide[a] - (st.frac[a] + st.glide[a])
    const was = st.anchor ? { ...st.anchor } : null
    wellHold.active = true
    // Taken by the wells in the air: the next time it comes to stand on a core may be a landing (store/wellSounds.ts).
    // Taken standing (gravity turned on where it stands), it is no landing.
    if (!standing) armLanding()
    clearAsked()
    wellsTakeHold()
    const cs = useCyberspace.getState()
    if (was && !same(was, cs.cursor)) glideOnto(stepsBetween(was, cs.cursor, length))
    st.anchor = { ...cs.cursor }
    b.grounded = false
    b.onCore = false
    b.core = -1
    b.sliding = false
    b.contact.fill(0)
    if (!standing) resetFoot()
    wellSettle.axis = standing ? AX_I[g.axis] : -1
    wellSettle.dir = g.dir
    wellSettle.left = SETTLE_SUBSTEPS
    standOn(standing ? FACES[g.axis][g.dir > 0 ? 1 : 0] : null)
    // The double jump is not given back by entering a field: only by standing (on a core below, or on the ground
    // outside every field, further down), so one already used in this air stays used (review of #1345).
  } else if (!reach && wellHold.active) {
    // Letting go: the walk's own gravity again; in the air, a fall, at the speed it had up (store/useWalk.ts wellsLetGo).
    wellHold.active = false
    wildCarry.key = ''
    carryFrom.key = ''
    walkRise.well.on = false
    noPull()
    // Its landings start again from nothing the next time the wells take it: nothing heard while they did not.
    forgetCore()
    wellSettle.axis = -1
    clearAsked()
    // Standing on ground that is the walk's own too: the feet stay on it.
    if (!wellHold.stand || !sameDir(wellHold.stand, g)) { footLetGo(); resetFoot() }
    wellHold.stand = null
    const up = -(st.v[g.axis] * g.dir) * k
    wellsLetGo(up)
    wellAir.groundAt = -1
  }
  if (!wellHold.active) {
    if (idle && field.any() && st.anchor) {
      field.setAnchor(st.anchor)
      wouldAt[0] = st.frac.x * k; wouldAt[1] = st.frac.y * k; wouldAt[2] = st.frac.z * k
      field.gravityAt(wouldAt, plane, d, wouldG, wouldPull)
      if (field.io[W_OUT] > 0) tellPull(dt, wouldPull, false)
      else noPull()
    } else if (!useWellPull.getState().on) noPull()
    wellHome(g, dt)
    // Standing on the ground outside every field (no fall in the air for a moment): the next well's air has its double jump.
    if (fallState() !== null) wellAir.groundAt = -1
    else if (wellAir.groundAt < 0) wellAir.groundAt = realNow
    else if (realNow - wellAir.groundAt >= GROUND_SETTLE_MS) wellAir.spent = false
  }
  return wellHold.active
}

/**
 * Taking hold of a walker standing on the floor: its point starts at its gibson's middle and the face it stands on is
 * found as it comes down onto it, a few substeps in the air. Until that face is found (or SETTLE_SUBSTEPS pass, or
 * it jumps) it is held as standing on the walk's down (`axis`, `dir`; -1: not settling), so the grip
 * (lib/gravityWell/wellWalk.ts GRIP_STATIC) holds it from the first substep and a well beside it does not drag it
 * along the floor while it settles.
 */
const wellSettle = { axis: -1, dir: -1, left: 0 }
/** The most substeps a walker settles onto the floor for: half a second. */
const SETTLE_SUBSTEPS = 30

/** Not held: the walker's up eases home to the walk's own (the world's gravity), and is world up again once there. */
function wellHome(g: AxisDirection, dt: number): void {
  if (!wellView.turned) return
  homeG[0] = 0; homeG[1] = 0; homeG[2] = 0
  homeG[AX_I[g.axis]] = g.dir
  wellEase.dt = dt
  wellEase.tau = UP_TAU_S
  const up = wellWalker.up
  easeUp(up, homeG, wellEase)
  const home = -g.dir * up[AX_I[g.axis]]
  if (home > 1 - 1e-7) {
    up[0] = 0; up[1] = 0; up[2] = 0
    up[AX_I[g.axis]] = -g.dir
    wellView.turned = false
  }
  wellView.up.set(up)
}

/**
 * A ground vehicle's turn on a well's core (store/groundWell.ts): its speed `v` turned by `a` radians about the up `n`,
 * positive to the right (right = forward x up), as the heading turns by it (lib/walkLook.ts walkSteerBy). On a flat
 * floor the speed follows the heading through the grip; on a small core at speed the grip could follow no turn
 * tighter than a few degrees of tilt of the circle ridden (lib/ships/ground/ride.ts wellSteerRate), so there it turns
 * with it. Rodrigues, in place.
 */
function carveOnCore(v: V3, n: Readonly<V3>, a: number): void {
  const c = Math.cos(a), s = Math.sin(a)
  // v x n is the right of the way v goes.
  const rx = v[1] * n[2] - v[2] * n[1], ry = v[2] * n[0] - v[0] * n[2], rz = v[0] * n[1] - v[1] * n[0]
  const d = (v[0] * n[0] + v[1] * n[1] + v[2] * n[2]) * (1 - c)
  v[0] = v[0] * c + rx * s + n[0] * d
  v[1] = v[1] * c + ry * s + n[1] * d
  v[2] = v[2] * c + rz * s + n[2] * d
}

/** The frame held by the wells: the wish, the steps, the up. */
function wellWalk(dt: number, now: number, length: bigint, plane: number): void {
  const k = Number(length)
  const b = wellWalker
  const env = wellEnv
  env.plane = plane
  // The builds on wells' surfaces (`?wellbuild=1`, store/wellBuilds.ts), when there are any.
  env.builds = wellHold.builds
  env.carrier = wildCarry.key
  const factor = walkSpeedFactor(eventsAhead())
  if (b.grounded) st.run = easeRun(st.run, runHeld(), dt)
  // A ground vehicle's seat: its own speed and brakes, gibsons a second (lib/ships/drive.ts).
  const ride = shipDrive.seated && shipDrive.ground !== null
  env.accel = ride ? shipDrive.accel : FLUID_ACCEL * k
  env.decel = ride ? shipDrive.decel : FLUID_DECEL * k
  env.airAccel = FLUID_AIR_ACCEL * k
  env.airDecel = FLUID_AIR_DECEL * k
  env.carry = ride
  wellWishNow(now, ride ? Math.min(Math.max(0, shipDrive.cruise), shipDrive.cap, shipDrive.ahead) : capFor(st.run) * factor * k)
  // The substep's numbers go in subIo, not as arguments: a double handed to a call is a number boxed on the heap.
  subIo[SUB_NOW] = now
  subIo[SUB_K] = k
  bodyFromWalk(k)
  if (ride && b.onCore && b.grounded && shipDrive.turn !== 0) carveOnCore(b.v, b.up, shipDrive.turn * dt)
  // Its speed down along its up coming in: whether coming to stand on a core is a landing, and how hard (store/wellSounds.ts).
  const down = -(b.v[0] * b.up[0] + b.v[1] * b.up[1] + b.v[2] * b.up[2])
  carryOn(dt)
  // Standing on a well (its core or a build's top): how high over its centre, for a step up's trail (wellRise).
  const riseCore = b.grounded ? b.core : -1
  const riseFrom = riseCore >= 0 ? radiusOn(riseCore) : NaN
  for (subIo[SUB_LEFT] = dt; subIo[SUB_LEFT] > 1e-9 && fluidOn() && wellHold.active; subIo[SUB_LEFT] -= SUB_DT) {
    subIo[SUB_DT_I] = Math.min(SUB_DT, subIo[SUB_LEFT])
    wellSubstep(length, plane)
  }
  walkFromBody(k)
  // The field's centres from the gibson the walker ends the frame in, as its point is: a crossing in the last substep
  // moved the point into the next gibson while the centres stayed measured from the one that substep began in, so
  // anything reading both between frames (a probe, the compass: scene/compassGravity.ts) saw the walker up to a gibson
  // in or out of the surface and its up tipped by as much (the UNDERTOW builder's browser probe, 2027-01-01: 0.9 in to
  // 1.1 out, up 7 degrees off, where the ride itself held the surface to a hair). The next substep anchors here anyway.
  if (st.anchor) wellField.setAnchor(st.anchor)
  wellRise(riseCore, riseFrom, dt, k)
  carryNext()
  // Standing again: the double jump is back.
  if (b.grounded) wellAir.spent = false
  // The up, once a frame, toward -G (§8.12.7). A ground vehicle standing on a core takes the core's own normal where it
  // stands, at once (store/groundWell.ts): eased, it lagged the surface turning under it at speed (22 degrees at 128 on
  // a 32-core well), and the bike was drawn and driven nose down into the core. Everywhere else, eased as ever.
  wellEase.dt = dt
  wellEase.tau = UP_TAU_S
  if (ride && b.onCore && b.grounded) { const n = wellScratch.n; b.up[0] = n[0]; b.up[1] = n[1]; b.up[2] = n[2] }
  else easeUp(b.up, wellScratch.G, wellEase)
  wellView.up.set(b.up)
  wellView.turned = true
  tellPull(dt)
  hearCore(b.onCore, b.onCore && b.core >= 0 && wellField.isMoving(b.core), down, now, b.grounded)
}

/** Where the well's centre is, for radiusOn. */
const riseC = vec3()

/** The walker's distance from the centre of the well in slot `core`, gibsons, or NaN when it is not known. */
function radiusOn(core: number): number {
  if (st.anchor) wellField.setAnchor(st.anchor)
  if (!wellField.centreOf(core, riseC)) return NaN
  const p = wellWalker.p
  return Math.hypot(p[0] - riseC[0], p[1] - riseC[1], p[2] - riseC[2])
}

/**
 * A step up on a well's curved surface (a build's layer, `?wellbuild=1`; owner, 2027-01-01: "should feel like anywhere
 * else in cyberspace: a smooth step-up"), as fluid WALK's riser (groundWalker, RISE_FOLLOW_SPEED): the feet are on the
 * step at once, and whatever they rose faster than RISE_FOLLOW_SPEED the camera trails, fading over GLIDE_TAU_S, along
 * the step's own up (lib/walkEye.ts walkRise.well). `core` is the slot of the well the walker stood on as the frame's
 * steps began (-1: none) and `from` its distance from that centre then. Standing on a world face under the wells,
 * groundWalker trails it as everywhere.
 */
function wellRise(core: number, from: number, dt: number, k: number): void {
  const b = wellWalker
  if (wellHold.stand) return
  let off = walkRise.well.on ? walkRise.offset * Math.exp(-dt / GLIDE_TAU_S) : 0
  if (core >= 0 && b.grounded && b.core === core) {
    const to = radiusOn(core)
    const jump = to - from - RISE_FOLLOW_SPEED * k * dt
    if (jump > 0) off -= jump
    if (to > 1e-9) {
      const u = walkRise.well.up
      u[0] = (b.p[0] - riseC[0]) / to; u[1] = (b.p[1] - riseC[1]) / to; u[2] = (b.p[2] - riseC[2]) / to
    }
  }
  if (off > -1e-4 * k) off = 0
  walkRise.offset = off
  walkRise.well.on = off < 0
}

// ---------------------------------------------------------------------------
// A WILD WELL'S CORE CARRIES YOU (WILD-WELLS-PLAN.md §4; owner, 2026-12-25: "jumping should keep you relative to it
// until you turn off gravity"). Behind ?wildwells=1: placed wells never move, so none of this happens without it.
//
// | When | What |
// |---|---|
// | standing on a moving core | the core's own move each frame is the walker's too, before its steps: it rides along, its walking and jumping its own on top |
// | jumping, or walking off it | still carried: the jump goes up and comes down where it would on a still core, and lands on the same spot of it |
// | landing on another core | that one carries it, or none if it is a placed well's |
// | standing on a block or a shard | blocks win where you stand: nothing carries it |
// | gravity off, or out of every well's reach | the wells let go, and so does the carry |
//
// Nothing published by it: the walk records the gibsons crossed, as it records every walk under the wells.

/** The wild well carrying the walker: its key in the field ('' for none). */
const wildCarry = { key: '' }
/** The carry's move this frame, gibsons. */
const carryBy = vec3()

/**
 * Where the carrying core's centre was when the walker was last carried (the end of the last frame's steps): its key,
 * the anchor gibson it was measured from, and the centre from that anchor's middle. The next frame carries the walker
 * by exactly how far the centre went since, however the frames and the field's ticks fell in between (owner's sandbox,
 * 2026-12-30: a slow drift across the surface while carried). The field's own last move (movedBy) is only the last
 * tick's, and another caller ticking between frames (useWildWells lookAround, the sandbox's planting), or a hitch past
 * WILD_GAP_MS answered by the speed times the walk's own frame, each left a little of the move behind.
 */
const carryFrom = { key: '', ax: 0n, ay: 0n, az: 0n, c: vec3() }
/** The centre now, for the carry. */
const carryAt = vec3()
/** A carry longer than this many seconds of the core's own speed (and a gibson) is a gap (a hidden tab): not followed whole. */
const CARRY_GAP_S = 2

/** The carrying core's move this frame onto the walker's point (gibsons), before its steps. */
function carryOn(dt: number): void {
  if (wildCarry.key === '') return
  const i = wellField.slotOf(wildCarry.key)
  // Gone from the field, or going (ramping out: its core no longer solid), it carries nothing.
  if (i < 0 || !wellField.isMoving(i) || !wellField.standing(i)) { wildCarry.key = ''; carryFrom.key = ''; return }
  wellField.velocityOf(i, carryBy)
  const speed = Math.sqrt(carryBy[0] * carryBy[0] + carryBy[1] * carryBy[1] + carryBy[2] * carryBy[2])
  const a = st.anchor
  if (a) wellField.setAnchor(a)
  let exact = false
  if (carryFrom.key === wildCarry.key && a && a.x === carryFrom.ax && a.y === carryFrom.ay && a.z === carryFrom.az && wellField.centreOf(i, carryAt)) {
    // Exactly as far as the centre went since the walker was last carried.
    const x = carryAt[0] - carryFrom.c[0], y = carryAt[1] - carryFrom.c[1], z = carryAt[2] - carryFrom.c[2]
    if (Math.sqrt(x * x + y * y + z * z) <= speed * CARRY_GAP_S + 1) { carryBy[0] = x; carryBy[1] = y; carryBy[2] = z; exact = true }
  }
  // Not known since the last frame (the carry just began, or the anchor moved under it): the last tick's move; after a
  // gap (a hidden tab), as far as this frame's own length.
  if (!exact) {
    if (wellField.tickGap <= WILD_GAP_MS) wellField.movedBy(i, carryBy)
    else { carryBy[0] *= dt; carryBy[1] *= dt; carryBy[2] *= dt }
  }
  const p = wellWalker.p
  p[0] += carryBy[0]; p[1] += carryBy[1]; p[2] += carryBy[2]
}

/** After the frame's steps: what carries the walker next frame. */
function carryNext(): void {
  const b = wellWalker
  if (!wildWellsOn()) wildCarry.key = ''
  else if (b.onCore && b.core >= 0) wildCarry.key = wellField.isMoving(b.core) ? wellField.keyOf(b.core) : ''
  else if (b.grounded) wildCarry.key = ''
  // Where its centre is now, against the anchor the steps left: the next frame's carry is measured from here.
  const i = wildCarry.key === '' ? -1 : wellField.slotOf(wildCarry.key)
  const a = st.anchor
  // The field measured from that anchor: the steps' last crossing may have moved it after their last setAnchor.
  if (a) wellField.setAnchor(a)
  if (i >= 0 && a && wellField.centreOf(i, carryFrom.c)) { carryFrom.key = wildCarry.key; carryFrom.ax = a.x; carryFrom.ay = a.y; carryFrom.az = a.z }
  else carryFrom.key = ''
}

/** The wild well carrying the walker now ('' for none): for tests and the look. */
export function wildCarryKey(): string {
  return wildCarry.key
}

/** What is held now (or a tap's nudge), laid across the walker's up, gibsons a second, into the step's wish. */
function wellWishNow(now: number, speed: number): void {
  const w = wellWish
  w.fwd = 0
  w.strafe = 0
  w.speed = speed
  if (shipDrive.seated && shipDrive.ground) {
    // A ground vehicle: forward at its throttle's speed (`speed`), steered by the look; nothing held walks it.
    w.fwd = walkInputOpen() && !shipDrive.frozen && !trackHold.on && speed > 1e-9 ? 1 : 0
    shipDrive.asking = w.fwd ? speed : 0
  } else if (walkInputOpen()) {
    const level = heldLevel()
    w.fwd = level.fwd
    w.strafe = level.strafe
    if (w.fwd === 0 && w.strafe === 0 && now < fluidNudge.until) { w.fwd = sgn(fluidNudge.fwd); w.strafe = sgn(fluidNudge.strafe) }
    if (w.fwd !== 0 || w.strafe !== 0) walkPressed()
  }
  // The way you look (scene/Scene.tsx ScreenAxes), turned with the up the camera follows.
  if (walkFacing.valid) {
    const f = walkFacing.forward
    const r = walkFacing.right
    w.forward[0] = f.x; w.forward[1] = f.y; w.forward[2] = f.z
    w.right[0] = r.x; w.right[1] = r.y; w.right[2] = r.z
  }
  wishAcross(w, wellEnv.wish)
}

/**
 * The walker's smooth position and speed between the walk's own (st.frac, st.v: steps) and the wells' body (gibsons).
 * The substeps work on the body's arrays alone and the walk's are written once a frame, or when a crossing or a new
 * hold needs them: a number written into st.frac is boxed on the heap every time (its shape is every Position's).
 */
function bodyFromWalk(k: number): void {
  const b = wellWalker
  b.p[0] = st.frac.x * k; b.p[1] = st.frac.y * k; b.p[2] = st.frac.z * k
  b.v[0] = st.v.x * k; b.v[1] = st.v.y * k; b.v[2] = st.v.z * k
}
function walkFromBody(k: number): void {
  const b = wellWalker
  st.frac.x = b.p[0] / k; st.frac.y = b.p[1] / k; st.frac.z = b.p[2] / k
  st.v.x = b.v[0] / k; st.v.y = b.v[1] / k; st.v.z = b.v[2] / k
}

/**
 * One step under the wells (subIo: its length, the time, gibsons a step): their step, then the blocks' faces and the
 * crossings, as with gravity off. The walker is the body's arrays here (bodyFromWalk before the frame's substeps,
 * walkFromBody after). Nothing is allocated in a step that crosses nothing and asks nothing new: the faces and their
 * keys are made once (FACES, KEYS), a face known to hold is kept on the arrays, and a probe answered "not loaded" is
 * asked again later, not every substep. Only a crossing, or a first look at a face, asks the walk (fluidCross).
 */
function wellSubstep(length: bigint, plane: number): void {
  const dt = subIo[SUB_DT_I]
  const now = subIo[SUB_NOW]
  const k = subIo[SUB_K]
  const b = wellWalker
  if (st.anchor) wellField.setAnchor(st.anchor)
  wellEnv.dt = dt
  wellEnv.plane = plane
  if (wellSettle.axis >= 0) {
    if (wellSettle.left-- > 0 && !b.onCore) wellStandOn(b, wellSettle.axis, wellSettle.dir)
    else wellSettle.axis = -1
  }
  wellStep(b, wellEnv)
  // Faces known to hold: kept inside, the speed into them stopped.
  for (let i = 0; i < 3; i++) {
    const a = AXES[i]
    const j = AX_I[a]
    const at = b.p[j] / k
    if (at === 0) continue
    const side = at > 0 ? 1 : 0
    const h = st.held.get(KEYS[a][side])
    if (!h || Math.abs(at) <= h.limit) continue
    const dir = side === 1 ? 1 : -1
    b.p[j] = dir * h.limit * k
    if (b.v[j] * dir > 0) { if (!wellHold.stand) subIo[SUB_LAND] = b.v[j] * dir; b.v[j] = 0 }
  }
  // Heading out of the middle: is the next gibson that way open? (as substep, with no edge safety: no ledges here)
  for (let i = 0; i < 3; i++) {
    const a = AXES[i]
    const j = AX_I[a]
    const at = b.p[j] / k
    if (Math.abs(at) < PROBE_FROM || at * b.v[j] <= 0) continue
    const side = at > 0 ? 1 : 0
    const kk = KEYS[a][side]
    if (st.held.has(kk) || st.open.has(kk)) continue
    const waitUntil = probeWait.get(kk)
    if (waitUntil !== undefined && now < waitUntil) continue
    const face = FACES[a][side]
    const res = fluidCross(face, null, false, true)
    if (res.kind === 'wait') { probeWait.set(kk, now + AIR_RECHECK_MS); continue }
    probeWait.delete(kk)
    if (res.kind === 'moved' && whole(res, a, length)) { st.open.add(kk); continue }
    // Held with no wall (an edge: what is past it is open air): nothing to hold here, as a well's walker has no ledge
    // to keep back from. Left to the crossing, as before the probe moved onto the body; asked again a little later.
    if (res.kind === 'held' && !res.by) { probeWait.set(kk, now + AIR_RECHECK_MS); continue }
    // A wall, or a step that is not whole: held at the wall, released as the walk's own holds are.
    if (!wellHold.stand) subIo[SUB_LAND] = Math.abs(b.v[j])
    walkFromBody(k)
    holdAt(face, wallLimit(face, length), now, false)
    bodyFromWalk(k)
  }
  // The crossings due: only past a half step on some axis is one due at all (dueCrossing).
  if (Math.abs(b.p[0]) > 0.5 * k || Math.abs(b.p[1]) > 0.5 * k || Math.abs(b.p[2]) > 0.5 * k) {
    walkFromBody(k)
    const frac = st.frac
    const v = st.v
    for (let n = 0; n < 4; n++) {
      const due = dueCrossing(frac, v, AXES)
      if (!due) break
      if (!fluidOn()) break
      const { main, side } = due
      const known = st.held.get(key(main.axis, main.dir))
      if (known && now - known.at < RECHECK_MS) { holdAt(main, known.limit, known.at, false); continue }
      const res = fluidCross(main, side, false)
      fluidCounts[res.kind]++
      if (res.kind === 'moved') {
        moved(res, main, side, length, null)
        forgetOvers(length)
        if (!plant(length, now)) roundEdge(main, side, length, now)
        continue
      }
      if (res.kind === 'wait') { holdEdges(); break }
      holdAt(main, res.by ? wallLimit(main, length) : FLUID_EDGE_REACH, now, false)
    }
    bodyFromWalk(k)
  }
  // A face G presses the walker against is stood on: it can walk and jump from it as from a core, and the next step
  // grips it there unless the pull along the face is strong enough (lib/gravityWell/wellWalk.ts GRIP_STATIC). One of
  // them is its ground (wellHold.stand): the one it stood on, else the walk's own ground (ownGround), else the one it is pressed into hardest.
  const G = wellScratch.G
  const was = wellHold.stand
  let on: Readonly<AxisDirection> | null = null
  let most = 0
  let stay = false
  for (let i = 0; i < 3; i++) {
    const a = AXES[i]
    const j = AX_I[a]
    const gd = G[j]
    if (Math.abs(gd) < 1e-9) continue
    const dir = gd > 0 ? 1 : -1
    const h = st.held.get(KEYS[a][dir > 0 ? 1 : 0])
    if (h && (b.p[j] / k) * dir >= h.limit - 1e-6) {
      wellStandOn(b, j, dir)
      wellSettle.axis = -1
      const face = FACES[a][dir > 0 ? 1 : 0]
      if (gd * dir > most) { most = gd * dir; on = face }
      // The ground stays the ground while the pull still presses the walker into it: a riser it is pressed against
      // harder is a riser to climb, not a floor to lie on.
      if (face === was && gd * dir >= UP_HOLD) stay = true
    }
  }
  if (b.onCore) on = null
  else if (wellSettle.axis >= 0 || stay) on = was
  else if (on && on !== was) on = ownGround(length, now) ?? on
  const still = deadStop()
  if (on) on = pushedDown(on, length, now) ?? (still ? letGo(on, length, now) : on)
  standOn(on)
}

/** Where the walker was when deadStop began to count, in its gibson. */
const stillAt = vec3()
/** Further than this from there, gibsons, it is getting on, however slowly and whichever way: no dead stop. */
const STILL_REACH = 0.06
/** Substeps on end the walker has stood still on the ground with a push held (deadStop). */
let stillSteps = 0
/** This many of them, 100 ms, are a dead stop: a walker that gets on by itself is never touched by pushOff. */
const DEAD_STOP = 6
/** Under this speed, gibsons a second, it stands still. */
const STILL_SPEED = 0.25
/** And under this one when none of it is along the push: swaying in a corner it is pushed out of. */
const SWAY_SPEED = 1.5

/** Whether the walker, pushed, has stood still for a moment (DEAD_STOP). Asked once a substep. */
function deadStop(): boolean {
  const v = wellWalker.v
  const w = wellEnv.wish
  const push = Math.sqrt(w[0] * w[0] + w[1] * w[1] + w[2] * w[2])
  const fast = v[0] * v[0] + v[1] * v[1] + v[2] * v[2]
  const still = push > 0 && (fast < STILL_SPEED * STILL_SPEED || (fast < SWAY_SPEED * SWAY_SPEED && Math.abs(v[0] * w[0] + v[1] * w[1] + v[2] * w[2]) < STILL_SPEED * push))
  if (push === 0) overs.length = 0
  const p = wellWalker.p
  // Swaying, it stays where it is. Sliding aside to an open way it does not, and would be taken off its ground there.
  if (!still || stillSteps === 0 || Math.abs(p[0] - stillAt[0]) + Math.abs(p[1] - stillAt[1]) + Math.abs(p[2] - stillAt[2]) > STILL_REACH) {
    stillAt[0] = p[0]; stillAt[1] = p[1]; stillAt[2] = p[2]
    stillSteps = 0
  }
  if (still) stillSteps = Math.min(stillSteps + 1, 2 * DEAD_STOP)
  return stillSteps >= DEAD_STOP
}

/** When pushedDown last looked for another face, on the walk's clock: asked again AIR_RECHECK_MS later, not every substep. */
let downAsked = -Infinity
/** Pushed this much of its whole push into its ground, the walker is going down and nowhere else. */
const STRAIGHT_DOWN = 0.9
/** And pushed this much of it into a riser, the riser would soon be handed back so: the push turns a little with the ground. */
const NEARLY_DOWN = 0.8

/**
 * Pushed straight into the face it stands on, with the pull pressing harder some other way: that face is a riser, not
 * its ground. Where a face stands the harder way too, less than a gibson off, and the push gets on from it (opens), that
 * is its ground, and it walks on over it. (Beside a face running aslant, its width keeps the walker from stepping out
 * along either axis.) Null when there is none.
 */
function pushedDown(on: Readonly<AxisDirection>, length: bigint, now: number): Readonly<AxisDirection> | null {
  const G = wellScratch.G
  const w = wellEnv.wish
  const o = AX_I[on.axis]
  const full = Math.sqrt(w[0] * w[0] + w[1] * w[1] + w[2] * w[2])
  if (full === 0 || w[o] * on.dir <= STRAIGHT_DOWN * full) return null
  if (now >= downAsked && now - downAsked < AIR_RECHECK_MS) return null
  downAsked = now
  // The other two ways, the harder pull first.
  const p = (o + 1) % 3
  const q = (o + 2) % 3
  const first = Math.abs(G[p]) >= Math.abs(G[q]) ? p : q
  for (let n = 0; n < 2; n++) {
    const j = n === 0 ? first : p + q - first
    if (Math.abs(G[j]) <= Math.abs(G[o])) return null
    const face = FACES[AXES[j]][G[j] > 0 ? 1 : 0]
    if (!standsAlong(face) || !opens(face)) continue
    standOn(face)
    walkFromBody(subIo[SUB_K])
    plantGliding(length, now)
    bodyFromWalk(subIo[SUB_K])
    wellStandOn(wellWalker, j, face.dir)
    wellWalker.sliding = false
    return face
  }
  return null
}

/**
 * At a dead stop: the ways out in turn (pushOff), and where they change nothing, another ground the push gets on from
 * (wayOn). So whichever way it is pushed, no ground holds the walker where another face lets it go. Standing there as
 * long `again`, what pushOff let go of was no help: a face pushed off by next to nothing beside an edge, say.
 */
function letGo(on: Readonly<AxisDirection>, length: bigint, now: number): Readonly<AxisDirection> | null {
  const c = wellWalker.contact
  const x = c[0], y = c[1], z = c[2]
  const again = stillSteps === 2 * DEAD_STOP
  let next = pushOff(on, length, again)
  if (next === on && c[0] === x && c[1] === y && c[2] === z) next = wayOn(on, length, now)
  // Then every way out has its turn anew: the push may have turned since, off the very face it stood against.
  if (again || next !== on) stillSteps = 0
  return next
}

/** Of its whole push, this much along an axis is a push that way: the step lays less of it on no ground (lib/gravityWell/wellWalk.ts wellStep). */
const PUSH_PART = 0.1

/** Standing on `face`, whether the way the walker is pushed is open: one of its axes, by the walk's own step (fluidCross, asked and not taken). */
function opens(face: Readonly<AxisDirection>): boolean {
  const w = wellEnv.wish
  const full = Math.sqrt(w[0] * w[0] + w[1] * w[1] + w[2] * w[2])
  const was = wellHold.stand
  let open = false
  wellHold.stand = face
  for (let i = 0; i < 3 && !open; i++) {
    if (AXES[i] === face.axis || Math.abs(w[i]) < PUSH_PART * full) continue
    open = fluidCross(FACES[AXES[i]][w[i] > 0 ? 1 : 0], null, false, true).kind === 'moved'
  }
  wellHold.stand = was
  return open
}

/**
 * At a dead stop nothing else ended: another face the pull presses the walker against, that it would grip on and that
 * the push gets on from (opens), is its ground now, the one pressed hardest first. Off the walk's own ground only to a
 * face pressed harder than it, or pushed off it more than any other way (stepping back out of a pocket): there a wall
 * ahead is a wall. Each tried once for each place while the push stays, as a step
 * over is (triedOver). It walks on from there by the walk's own steps, so no wall is passed.
 */
function wayOn(on: Readonly<AxisDirection>, length: bigint, now: number): Readonly<AxisDirection> {
  const G = wellScratch.G
  const o = AX_I[on.axis]
  const w = wellEnv.wish
  const off = -w[o] * on.dir
  const own = wellEnv.down[o] * on.dir > 0 && off <= Math.max(Math.abs(w[(o + 1) % 3]), Math.abs(w[(o + 2) % 3]))
  const all = G[0] * G[0] + G[1] * G[1] + G[2] * G[2]
  const p = (o + 1) % 3
  const q = (o + 2) % 3
  const first = Math.abs(G[p]) >= Math.abs(G[q]) ? p : q
  for (let n = 0; n < 2; n++) {
    const j = n === 0 ? first : p + q - first
    const g = Math.abs(G[j])
    if (g < UP_HOLD || (own && g <= Math.abs(G[o])) || all - g * g > GRIP_STATIC * GRIP_STATIC * g * g) return on
    const face = FACES[AXES[j]][G[j] > 0 ? 1 : 0]
    if (triedOver(on, face, true) || !standsAlong(face) || !opens(face)) continue
    tried(useCyberspace.getState().cursor, on, face, true)
    standOn(face)
    walkFromBody(subIo[SUB_K])
    plantGliding(length, now)
    bodyFromWalk(subIo[SUB_K])
    wellWalker.contact.fill(0)
    wellStandOn(wellWalker, j, face.dir)
    wellWalker.sliding = false
    return face
  }
  return on
}

/** What pushOff finds of the push along each face it touches: its part into that face, above 0, or off it. */
const pushInto = vec3()

/**
 * At a dead stop (deadStop) in the corner of a step, touching the face it stands on (`on`) and a riser, and pushed
 * off the riser: the way down a steep side, or away from a wall the pull leans you on, however lightly (the step never
 * lets go of a face the pull presses you into, lib/gravityWell/wellWalk.ts wellStep). Held by both the walker would stand
 * there for good (laps round a ball, 2026-12-22). Two ways out, by which face holds it:
 *
 * | The ground is | What happens |
 * |---|---|
 * | pressed harder than the riser, or it is the walk's own ground and grips on its own once every riser pushed off is let go (GRIP_STATIC) | it lets go of them and walks off it along the ground |
 * | anything else | the riser is its ground now, and the old ground a step to climb |
 *
 * Gives the ground it stands on now. Pushed any other way, or `again` with the risers let go of to no end, it is the
 * edge or the riser ahead that holds it (overLip, overRiser); else nothing changes.
 */
function pushOff(on: Readonly<AxisDirection>, length: bigint, again: boolean): Readonly<AxisDirection> | null {
  const c = wellWalker.contact
  const G = wellScratch.G
  const w = wellEnv.wish
  const o = AX_I[on.axis]
  let n2 = 0
  let wn = 0
  let faces = 0
  for (let j = 0; j < 3; j++) if (c[j] !== 0) { faces++; n2 += G[j] * G[j]; wn += w[j] * G[j] }
  if (c[o] === 0) return on
  const own = wellEnv.down[o] * c[o] > 0
  if (faces < 2) return own ? on : overLip(on, length)
  // The push laid flat on the faces it touches, as the step lays it (lib/gravityWell/wellWalk.ts wellStep).
  let riser = -1
  for (let j = 0; j < 3; j++) {
    pushInto[j] = c[j] === 0 ? 0 : (w[j] - (wn * G[j]) / n2) * c[j]
    if (!again && j !== o && pushInto[j] < 0 && (riser < 0 || Math.abs(G[j]) > Math.abs(G[riser]))) riser = j
  }
  if (riser < 0) return own ? on : pushInto[o] < 0 ? overRiser(on, length) : overLip(on, length)
  const N = Math.abs(G[o])
  if (Math.abs(G[riser]) > N) {
    // Its own ground grips, unless what is left to pull along it, every riser let go, drags the walker back (wellStep).
    let along = 0
    let held = N * N
    for (let j = 0; j < 3; j++) if (j !== o) { if (c[j] !== 0 && pushInto[j] >= 0) held += G[j] * G[j]; else along += G[j] * G[j] }
    if (!own || along > GRIP_STATIC * GRIP_STATIC * held) return FACES[AXES[riser]][c[riser] > 0 ? 1 : 0]
  }
  for (let j = 0; j < 3; j++) if (j !== o && pushInto[j] < 0) c[j] = 0
  wellWalker.sliding = false
  return on
}

/**
 * The other way about: at a dead stop on a steep side, pushed off its ground (`on`) and into a riser its step does not
 * climb. Never off the walk's own ground: there a wall is a wall.
 *
 * | The riser | What happens |
 * |---|---|
 * | the pull presses the walker into it, and it would grip there | it is its ground now, and the walker goes up it. Not when pushed straight into it with the pull harder on the old ground: there the next row, or it stands still |
 * | it would slide off, or is pushed into straight, and a gibson over its ground the way is clear | it steps over: a lip whose far side lies a little over a gibson down is no step to stand on, so the stair refused it. It lands there by the pull |
 *
 * Gives the ground it stands on now, null in the air over a lip.
 */
function overRiser(on: Readonly<AxisDirection>, length: bigint): Readonly<AxisDirection> | null {
  const o = AX_I[on.axis]
  const c = wellWalker.contact
  const G = wellScratch.G
  let j = -1
  let all = 0
  for (let i = 0; i < 3; i++) {
    all += G[i] * G[i]
    if (i !== o && c[i] !== 0 && pushInto[i] > 0 && (j < 0 || Math.abs(G[i]) > Math.abs(G[j]))) j = i
  }
  if (j < 0) return on
  const face = FACES[AXES[j]][c[j] > 0 ? 1 : 0]
  const n2 = G[j] * G[j]
  const grips = all - n2 <= GRIP_STATIC * GRIP_STATIC * n2
  // Pushed straight into it, it would be handed back for this ground at the next look (pushedDown), and so on for good.
  const w = wellEnv.wish
  const into = G[o] * G[o] > n2 ? w[j] * c[j] / Math.sqrt(w[0] * w[0] + w[1] * w[1] + w[2] * w[2]) : 0
  const back = into > NEARLY_DOWN
  if ((!grips || back) && triedOver(on, face)) return on
  const clear = (!grips || back) && clearOver(on, face)
  if (grips && !clear) {
    if (into > STRAIGHT_DOWN || !opens(face)) return on
    c[o] = 0
    wellWalker.sliding = false
    return face
  }
  return clear ? stepOver(on, face, length) : on
}

/**
 * At a dead stop held by a riser the pull does not press the walker into, but its push does: up a flare, against the
 * raised edge of a rim. No step climbs it when its far side lies a little over a gibson down. Where a gibson over the
 * ground the way is clear, it steps over (clearOver). Never off the walk's own ground.
 */
function overLip(on: Readonly<AxisDirection>, length: bigint): Readonly<AxisDirection> | null {
  const o = AX_I[on.axis]
  const c = wellWalker.contact
  const w = wellEnv.wish
  const k = subIo[SUB_K]
  let face: Readonly<AxisDirection> | null = null
  let most = 0
  for (let j = 0; j < 3; j++) {
    if (j === o || c[j] !== 0 || Math.abs(w[j]) <= most) continue
    const dir = w[j] > 0 ? 1 : -1
    const h = st.held.get(KEYS[AXES[j]][dir > 0 ? 1 : 0])
    if (!h || (wellWalker.p[j] / k) * dir < h.limit - 1e-6) continue
    most = Math.abs(w[j])
    face = FACES[AXES[j]][dir > 0 ? 1 : 0]
  }
  return face && !triedOver(on, face) && clearOver(on, face) ? stepOver(on, face, length) : on
}

/** Where the walker stepped over an edge (stepOver), or took another face for its ground (wayOn, `turned`), since its push last turned: the gibson, the ground, the way or the face. */
const overs: { at: Position; on: Readonly<AxisDirection>; face: Readonly<AxisDirection>; turned: boolean }[] = []
/** Its push then, along x, y and z. */
const overPush = vec3()
/** The push turned further than this from it, as a cosine (about 25 degrees), is another try. */
const SAME_PUSH = 0.9
/** So is this many gibsons from where it began, along x, y or z. */
const OVER_NEAR = 6n

/** Whether a step over this edge was tried from here already, and the pull brought the walker back: a second one would end the same, so it stands still, as at a wall. */
function triedOver(on: Readonly<AxisDirection>, face: Readonly<AxisDirection>, turned = false): boolean {
  if (overs.length === 0) return false
  const w = wellEnv.wish
  const u = overPush
  const cos = w[0] * u[0] + w[1] * u[1] + w[2] * u[2]
  if (cos < SAME_PUSH * Math.sqrt((w[0] * w[0] + w[1] * w[1] + w[2] * w[2]) * (u[0] * u[0] + u[1] * u[1] + u[2] * u[2]))) overs.length = 0
  for (const t of overs) if (t.on === on && t.face === face && t.turned === turned && st.anchor && same(t.at, st.anchor)) return true
  return false
}

/** One more try from `at` (triedOver), with the push it was made with. */
function tried(at: Position, on: Readonly<AxisDirection>, face: Readonly<AxisDirection>, turned: boolean): void {
  if (overs.length === 0) { const w = wellEnv.wish; overPush[0] = w[0]; overPush[1] = w[1]; overPush[2] = w[2] }
  overs.push({ at: { ...at }, on, face, turned })
}

/** The walker crossed into another gibson: far enough from where it stepped over, it may again (a second lap of a ball, the key still held). */
function forgetOvers(length: bigint): void {
  const at = st.anchor
  if (overs.length === 0 || !at) return
  for (const a of AXES) {
    const d = at[a] - overs[0].at[a]
    if ((d < 0n ? -d : d) > OVER_NEAR * length) { overs.length = 0; return }
  }
}

/**
 * Up a gibson off the ground `on` and over `face`, into the air: it lands there by the pull. Once for each place while
 * the push stays (triedOver). Null: it stands on nothing.
 */
function stepOver(on: Readonly<AxisDirection>, face: Readonly<AxisDirection>, length: bigint): Readonly<AxisDirection> | null {
  const at = { ...useCyberspace.getState().cursor }
  standOn(null)
  walkFromBody(subIo[SUB_K])
  for (const d of [upOf(on), face]) {
    const res = fluidCross(d, null, false, false, on)
    // Walls on their way: no step was made, so this is no try.
    if (res.kind === 'wait' && d !== face) { standOn(on); return on }
    if (d !== face) tried(at, on, face, false)
    if (res.kind !== 'moved') break
    moved(res, d, null, length, null)
    // Over the edge, clear of its far side, where the next step would put it at once.
    if (d === face) within(d.axis, -d.dir, wallLimit(upOf(face), length))
    else within(d.axis)
  }
  bodyFromWalk(subIo[SUB_K])
  wellWalker.contact.fill(0)
  return null
}

/**
 * Come out of the air against a face: when there is ground under the walker the walk's own way down (the landscape),
 * and the pull presses it there too, that is what it stands on, not the slope or the riser it was pulled against. Null
 * when there is none.
 */
function ownGround(length: bigint, now: number): Readonly<AxisDirection> | null {
  const down = wellEnv.down
  for (let i = 0; i < 3; i++) {
    const a = AXES[i]
    const d = down[AX_I[a]]
    if (d === 0) continue
    if (wellScratch.G[AX_I[a]] * d < UP_HOLD) return null
    const face = FACES[a][d > 0 ? 1 : 0]
    if (!standsAlong(face)) return null
    standOn(face)
    walkFromBody(subIo[SUB_K])
    plant(length, now)
    bodyFromWalk(subIo[SUB_K])
    wellStandOn(wellWalker, AX_I[a], d > 0 ? 1 : -1)
    return face
  }
  return null
}

/**
 * The ground the walker stands on (its down), or null. What the other faces answered was asked of another ground, or
 * of the air: asked again, so a riser met in a jump is climbed once the walker is down.
 */
function standOn(d: Readonly<AxisDirection> | null): void {
  if (wellHold.stand === d) return
  wellHold.stand = d
  const k = d ? key(d.axis, d.dir) : ''
  const kept = st.held.get(k)
  clearAsked()
  if (kept) st.held.set(k, kept)
}

/**
 * A walker standing on a face took a step across it: it stands on the ground of its new gibson at once, up a riser, down
 * one or along a slope, never a few substeps in the air over it with nothing gripping it. Past a ledge there is none:
 * it is in the air.
 */
function plant(length: bigint, now: number): boolean {
  const d = wellHold.stand
  if (!d) return true
  if (!standsAlong(d)) return false
  const limit = wallLimit(d, length)
  st.held.set(key(d.axis, d.dir), { limit, at: now, edge: false })
  st.frac[d.axis] = d.dir * limit
  if (st.v[d.axis] * d.dir > 0) st.v[d.axis] = 0
  return true
}

/** plant, on ground that has just turned to another side: up to half a gibson off, so the eye stays where it was and glides there. */
function plantGliding(length: bigint, now: number): boolean {
  const d = wellHold.stand
  if (!d) return plant(length, now)
  const was = st.frac[d.axis]
  const on = plant(length, now)
  st.glide[d.axis] += was - st.frac[d.axis]
  return on
}

/**
 * Walked past the edge of its ground, with the pull drawing it back over that edge harder than down past it: a steep
 * side, whose steps are deeper than one. In the air it would be back on the ledge before it had fallen past it, and
 * walk off again, for good (steered laps round a ball, 2026-12-22). It goes round the edge instead: the side of what
 * it stood on is its ground now, a gibson further down, and its speed turns with it.
 */
function roundEdge(main: Readonly<AxisDirection>, side: Readonly<AxisDirection> | null, length: bigint, now: number): void {
  const d = wellHold.stand
  if (!d || wellWalker.onCore) return
  const G = wellScratch.G
  const back = -G[AX_I[main.axis]] * main.dir
  const backSide = side ? -G[AX_I[side.axis]] * side.dir : 0
  const over = side && backSide > back ? side : main
  if (Math.max(back, backSide) <= G[AX_I[d.axis]] * d.dir) return
  const face = FACES[over.axis][over.dir > 0 ? 0 : 1]
  const speed = Math.abs(st.v[over.axis])
  standOn(face)
  const res = fluidCross(d, null, false)
  if (res.kind !== 'moved') { standOn(d); return }
  moved(res, d, null, length, null)
  if (!plantGliding(length, now)) { standOn(null); return }
  within(d.axis)
  st.v[over.axis] = 0
  st.v[d.axis] = d.dir * Math.max(speed, st.v[d.axis] * d.dir)
  wellStandOn(wellWalker, AX_I[face.axis], face.dir)
  wellWalker.sliding = false
}

/**
 * For tests: `n` substeps under the wells of `dtMs` each, from `now`, as tickFluid runs them while they hold the walker.
 * `after`, when given, runs inside this call once they are done (an allocation test's marker that this frame was seen).
 */
export function wellSubstepsForTest(n: number, dtMs: number, now: number, after?: () => void): void {
  const cs = useCyberspace.getState()
  const length = stepFor(cs.scaleExp)
  const plane = cs.plane
  subIo[SUB_K] = Number(length)
  subIo[SUB_DT_I] = dtMs / 1000
  subIo[SUB_NOW] = now
  bodyFromWalk(subIo[SUB_K])
  for (let i = 0; i < n; i++) {
    subIo[SUB_NOW] += dtMs
    wellSubstep(length, plane)
  }
  walkFromBody(subIo[SUB_K])
  after?.()
}

/** A jump pressed while the wells hold the walker: along its up, from what it stands on (store/useWalk.ts press). */
function wellJumpNow(): void {
  if (!wellHold.active) return
  const k = 2 ** st.scaleExp
  const b = wellWalker
  b.v[0] = st.v.x * k; b.v[1] = st.v.y * k; b.v[2] = st.v.z * k
  if (!wellJump(b, JUMP_SPEED)) return
  armLanding()
  wellSettle.axis = -1
  standOn(null)
  st.v.x = b.v[0] / k; st.v.y = b.v[1] / k; st.v.z = b.v[2] / k
}
wellHold.jump = wellJumpNow

/**
 * The double jump in the wells is spent: once per time in the air, back as soon as the walker stands, on a core
 * (wellWalk) or on the ground outside every field for GROUND_SETTLE_MS with no fall (groundAt: since when, -1 not yet).
 */
const wellAir = { spent: false, groundAt: -1 }
/** Outside every field, how long with no fall in the air counts as standing (a fall can wait a frame or two for walls). */
const GROUND_SETTLE_MS = 250

/**
 * A fresh JUMP press in the air while the wells hold the walker (owner, 2026-12-18: "double jump doesnt work in a
 * gravity well with gravity on"): the walk's double jump (store/useWalk.ts (F)) along the walker's up, away from the
 * pull, at DOUBLE_JUMP_SPEED, never lowering a faster rise; once until it stands again. False on the ground (the press
 * is the jump there), spent, or not held.
 */
function wellDoubleJumpNow(): boolean {
  if (!wellHold.active || !useWalk.getState().gravity || wellAir.spent) return false
  const k = 2 ** st.scaleExp
  const b = wellWalker
  if (b.grounded) return false
  b.v[0] = st.v.x * k; b.v[1] = st.v.y * k; b.v[2] = st.v.z * k
  if (!wellDoubleJump(b, DOUBLE_JUMP_SPEED)) return false
  armLanding()
  st.v.x = b.v[0] / k; st.v.y = b.v[1] / k; st.v.z = b.v[2] / k
  wellAir.spent = true
  return true
}
wellHold.doubleJump = wellDoubleJumpNow

/** Whether the room's wells reach the walker where it stands now (fluid WALK only): store/wellHold.ts `reaches`. */
const reachP = vec3()
function wellsReachNow(): boolean {
  if (!wellField.any() || !fluidWalking()) return false
  // The field's clock is the last frame wells were walked under: 0 on the first WALK of a page load, or from before a
  // well was placed. WALK asks before its own first frame, so the time is now.
  wellField.io[NOW] = performance.now()
  const cs = useCyberspace.getState()
  const k = Number(stepFor(cs.scaleExp))
  wellField.setAnchor(cs.cursor)
  const here = st.anchor && same(st.anchor, cs.cursor)
  reachP[0] = here ? st.frac.x * k : 0; reachP[1] = here ? st.frac.y * k : 0; reachP[2] = here ? st.frac.z * k : 0
  return wellField.reaches(reachP, cs.plane)
}
wellHold.reaches = wellsReachNow

/**
 * Whether a well's field reaches where you are, in WALK at your own head, whether or not the walk is fluid just now
 * (paused for the chain, or seated in a ship): what getting out of a ship asks (store/useShip.ts exitShip). Paused, the
 * walk has settled on its gibson, so the place asked about is the cursor's.
 */
function wellsReachHere(): boolean {
  const cs = useCyberspace.getState()
  if (!wellField.any() || !cs.walking || !cs.atHead()) return false
  wellField.io[NOW] = performance.now()
  const k = Number(stepFor(cs.scaleExp))
  wellField.setAnchor(cs.cursor)
  const here = fluidOn() && st.anchor && same(st.anchor, cs.cursor)
  reachP[0] = here ? st.frac.x * k : 0; reachP[1] = here ? st.frac.y * k : 0; reachP[2] = here ? st.frac.z * k : 0
  return wellField.reaches(reachP, cs.plane)
}
wellHold.reachesHere = wellsReachHere

// The switch turned while walking, by hand or by the fluid pause: the open
// segment closes (a step WALK press would grow it by heading, a fluid
// crossing by line, and the two must not share one), and the smooth
// position glides onto its anchor.
useFluidWalk.subscribe((s, prev) => {
  if ((s.on && !s.paused) !== (prev.on && !prev.paused) && useCyberspace.getState().walking) useWalk.getState().settle()
})

// The fluid pause (store/fluidSwitch.ts fluidPauseCheck) goes by the events
// ahead: asked whenever the walk's store changes (a move made, a proof
// landed, the queue dropped), whenever the sync limit is switched, and every
// frame in tickFluid. An identity switch forgets a pause: the walk stops
// with it, and the next identity's walk starts from the saved choice.
useWalk.subscribe((s) => { fluidPauseCheck(aheadOfState(s), walkLimitsOn(), performance.now(), useCyberspace.getState().walking) })
useLayers.subscribe((s, prev) => { if (s.walkLimits !== prev.walkLimits) fluidPauseCheck(eventsAhead(), s.walkLimits, performance.now(), useCyberspace.getState().walking) })
useCyberspace.subscribe((s, prev) => {
  if (s.identity.pubkey !== prev.identity.pubkey) clearFluidPause()
  // Into or out of WALK: a "back on" from the walk before is not this walk's
  // (leaving WALK drops the queue, which ends a pause before WALK is off).
  else if (s.walking !== prev.walking && useFluidWalk.getState().resumedAt !== 0) useFluidWalk.setState({ resumedAt: 0 })
})

// DEV window handle, the house pattern: fluid WALK's state for the headless recording.
if (import.meta.env.DEV && typeof window !== 'undefined') {
  ;(window as unknown as { __fluid?: unknown }).__fluid = fluidState
}
