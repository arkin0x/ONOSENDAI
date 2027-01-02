/**
 * useShip.ts - sitting in a ship and its throttle (owner, 2026-12-21:
 * "getting in and out of a ship will be a simple tapping the hotbar slot for
 * where that ship is equipped ... the ship exposes a new throttle UI ...
 * the listed throttle continue moving you at that speed without any input").
 *
 * A ship is WALK with a throttle (RULED 2026-12-21: "exactly the same as walk
 * movement mechanically speaking and protocol wise. just faster with automove
 * settings"). This store only says what is asked: which ship, which throttle
 * step, the afterburner, back thrust. lib/ships/drive.ts carries it to fluid
 * WALK (store/walkFluid.ts), which moves, collides, anchors and publishes
 * exactly as it does on foot.
 *
 * | Asked | What flies |
 * |---|---|
 * | a throttle step | forward along the whole look at the step's speed, with nothing held, until the step changes |
 * | the afterburner held | the kind's top speed while it is held; let go, back to the step it was on |
 * | back thrust held | backward at the thrusters' speed while held |
 * | A and D, Space and C, the pad's JUMP and DOWN, the throttle's side push | the side and vertical thrusters, at the thrusters' speed, on top of the cruise |
 *
 * GRAVITY is held off while seated and given back on getting out (store/useWalk.ts shipGravityHold): a ship flies as
 * WALK does with gravity off, held by walls alone, so it neither falls nor is taken by a gravity well. One thing more
 * on getting out: inside a gravity well's field, gravity that was off comes back by itself (exitShip's table).
 *
 * THE WAYS OUT. Nobody is left seated without a way out, or cruising unseen:
 *
 * | What happens | The ship |
 * |---|---|
 * | its slot tapped again (or its number key) | out |
 * | another slot chosen, its slot emptied or moved off, the ship no longer yours (a grant taken away) | out |
 * | VIEW behind you (store/followView.ts) | nothing: seated, at the controls, cruising |
 * | the camera lets go of you, or a VIEW of somewhere else | the throttle goes to zero; still seated, parked where you are until RECALL or GO (`parked`) |
 * | TERRAIN left, WALK ended, a spectation, history, a ride: anything else that takes your head or the hotbar away | out |
 * | BOARD or RIDE pressed | the throttle goes to zero, so nothing flies on from where you ride; out once the ride is under way, still seated if it is refused |
 * | a derez or another identity | out |
 * | nobody touches anything for 10 minutes, with gravity wells on ships (store/shipWells.ts) | the throttle goes to zero; still seated |
 * | the device goes offline | out |
 * | the page hidden, the window loses focus, WALK's input closes (a modal, the menu) | the throttle goes to zero; still seated |
 * | the walk stops (a step that did not land, STOP) or meets a grid line this machine cannot cross | the throttle goes to zero; still seated |
 * | a reload | not seated: the seat is never saved |
 *
 * A VEHICLE THAT RIDES SURFACES (a kind with `ground`: lib/ships/ground/ride.ts; the Cyber Hornet). The same seat,
 * with these differences:
 *
 * | | A ground vehicle |
 * |---|---|
 * | GRAVITY | held ON in the seat (a ship's is held off), and given back as you had it on getting out |
 * | ACCEL held (Shift, C, the pad's ACCEL in DOWN's place) | the speed climbs faster and faster to the top; let go, it eases back to the next lower stage, where the throttle then sits |
 * | A and D, the throttle's side push | steering: the heading turns, softened at speed (walkSteerBy) |
 * | Z | nothing: GRAVITY is the seat's |
 * | gravity off over nothing (the walk's failsafe: store/useWalk.ts gravityOffOverVoid) | out of the seat, gravity off |
 */

import { keySteerOut, keySteerStep, wellKeySteer, type KeySteerState } from '../lib/ships/ground/keySteer'
import { create } from 'zustand'
import { pullOut } from './wellPull'
import { forgetCore } from './wellSounds'
import { shipDrive, resetShipDrive } from '../lib/ships/drive'
import { trackHold } from '../lib/track/hold'
import { groundAir, shipFlight, shipLook } from '../lib/ships/flight'
import { engineRunning, ignite } from '../lib/ships/ignition'
import { EMPTY_CRAWL, EMPTY_DECEL } from '../lib/ships/fuel'
import { askedSpeed, bandEase, bandLocks, springEase, axisFrame, newAxis } from '../lib/ships/analogThrottle'
import { hover, hoverKeys } from '../lib/ships/undertow/hover'
import { heightIn, hoverAccelShare } from '../lib/ships/hover/technique'
import { hoverDrive, hoverLockFrame, hoverPad, padAsk, padDrives } from '../lib/ships/undertow/pad'
import { undertowLive } from '../lib/ships/undertow/state'
import { accelFrame, chaseStep, fanOpen, fansStep, freshAccel, freshChase, leanStep, leanTarget, ridePitch, steerRate, tanHalfFor, wellSteerRate } from '../lib/ships/ground/ride'
import { faceWalkToward, walkSteerBy } from '../lib/walkLook'
import { FOV } from '../scene/camera'
import type { ShipKind } from '../lib/ships/shipDef'
import type { Position } from '../lib/space'
import { walkFacing } from '../lib/walkEye'
import { upOf } from '../lib/walkDown'
import { shipAtt, shipAttBegin, shipAttEnd } from './shipAttitude'
import { lockUprightOn } from './lockUpright'
import { useCyberspace } from './useCyberspace'
import { rideUnderWay } from './rideRun'
import { fallState, shipGravityHold, useWalk, walkDown } from './useWalk'
import { shipInHand, useTerrain } from './useTerrain'
import { fluidMotion } from './walkFluid'
import { heldLevel, heldNow, holdReleaseAll } from './walkHold'
import { stickShipShare } from '../lib/walkStick'
import { crossingNow, onCrossed } from './followView'
import { walkInputOpen } from './walkInput'
import { fuelEnter, fuelExit, fuelFrame, fuelNews, fuelStop, shipFuel } from './shipFuel'
import { BRIEF_TOAST_MS, useToast } from './useToast'
import { endShipWells, shipForgotten, shipTouched, shipWellsSeat, slingAsked } from './shipWells'
import { wellHold } from './wellHold'
import { groundWellRadius, groundWellUp } from './groundWell'
import { orbitHeld, orbitTube } from './shipOrbit'
import { useFluidWalk } from './fluidSwitch'
import { saveGravity } from './walkGravity'
import { groundAheadFrame } from './groundAhead'
import { groundGripFrame } from './groundGrip'

export interface ShipState {
  /** The ship you sit in, or null. */
  seated: ShipKind | null
  /** The throttle's step: an index into the kind's steps, 0 stationary. */
  step: number
  /** The afterburner held. */
  burn: boolean
  /** Back thrust held. */
  reverse: boolean
  /** The tank is empty (store/shipFuel.ts): the throttle's steps go dark, though the step asked for is kept. */
  empty: boolean
  /**
   * A kind with an analog band (shipDef.ts ShipKind analog; lib/ships/analogThrottle.ts): the lever's share of the band
   * below the first step, 0 to 1, while the step is 0. Always 0 for every other kind.
   */
  ease: number
}

export const useShip = create<ShipState>(() => ({ seated: null, step: 0, burn: false, reverse: false, empty: false, ease: 0 }))

/** A ground vehicle's ACCEL held (holdAccel), for the button that shows it. */
export const useShipAccel = create<{ on: boolean }>(() => ({ on: false }))
/** ACCEL as it stands between frames (lib/ships/ground/ride.ts accelFrame). */
const accel = freshAccel()
/** A ground vehicle's steering as eased, -1 (left) to 1 (right). */
let steer = 0
/** How quickly the steering follows what is held, seconds: about two frames, only against jitter (owner, 2026-12-31: never laggy). */
const STEER_TAU_S = 0.03
/** The turn the steering asks now, radians a second, positive to the right: what a ground vehicle leans by. */
let steerYaw = 0
const clearGround = (): void => { hoverPad.locked = false; accel.asked = null; accel.heldS = null; steer = 0; steerYaw = 0; shipDrive.turn = 0; if (useShipAccel.getState().on) useShipAccel.setState({ on: false }) }

/** W held up the band (its press time, ms), and the lever let go (when, and from where), for an analog band. */
const band = { heldAt: null as number | null, springAt: null as number | null, springFrom: 0, letAt: null as number | null, letHeldAt: null as number | null }
/**
 * A key let go and pressed again within this many ms is still held: some keyboards and remote desktops send a held key's
 * repeats as a let go and a press each (owner, 2026-12-28: "with the keyboard I can't get the throttle to stage 1").
 */
export const REPEAT_GAP_MS = 150
/** A press held at least this long before such a let go is a hold, not a tap: a quick second tap is still a tap. */
export const REPEAT_AFTER_MS = 200
/** W on the keyboard: since when it is held (the first press of a hold), and when it was last let go. */
const wKey = { since: null as number | null, upAt: null as number | null }
/** The Brawler's sides and back thrust on the band's curve (lib/ships/analogThrottle.ts axisFrame). */
const sides = newAxis(), back = newAxis()
const clearAxes = (): void => { Object.assign(sides, newAxis()); Object.assign(back, newAxis()); shipDrive.analogSide = useShip.getState().seated?.analog ? 0 : null }
const clearBand = (): void => { band.heldAt = null; band.springAt = null; band.springFrom = 0; band.letAt = null; band.letHeldAt = null }

/** GRAVITY as it was when you sat down (or as switched since): given back on getting out. */
let gravityWas = false
/**
 * Whether GRAVITY was switched in this seat (yours, or a hold's: setGravityChoice). Not switched, and off, it comes
 * back by itself where you get out inside a gravity well's field (exitShip); switched off here, it stays off. Kept
 * from one seat straight into another (justOut).
 */
let gravitySwitched = false
/**
 * Out inside a well's field, gravity to come back by itself (exitShip's table), not given yet. It is given a moment
 * after getting out (payOwedGravity), never in the same breath: choosing another ship's slot gets you out of this one
 * and into that one at once, and nothing may come back between the two seats. While the walk is paused for the chain
 * (store/fluidSwitch.ts) wells hold nobody, so it waits for the walk to be fluid again. Dropped once you sit down,
 * switch gravity yourself, leave WALK, or another identity takes over.
 */
let gravityOwed = false
/** Just out of a seat, in this same breath: a seat taken now is a change of ships. */
let justOut = false
/** What else holds GRAVITY off on purpose (the tutorial's cards: tutorial/terrainRoute.ts): held, it never comes back by itself. */
export const shipGravityHolds = { held: null as (() => boolean) | null }

/** Owed gravity given, where it still should be (exitShip's table): on, kept, and said, as the switch's own. Paused, it goes on waiting. */
function payOwedGravity(): void {
  if (!gravityOwed) return
  const fluid = useFluidWalk.getState()
  if (fluid.paused && fluid.on) return
  gravityOwed = false
  if (!fluid.on || useShip.getState().seated || useWalk.getState().gravity || shipGravityHolds.held?.() || !wellHold.reachesHere?.()) return
  shipGravityHold(false, true)
  saveGravity(true)
  useToast.getState().show({ label: 'GRAVITY', meta: 'ON', mark: 'walk', ms: BRIEF_TOAST_MS })
}

/** GRAVITY as you chose it: the walk's own, or in a ship (where it is held off) the choice kept for getting out. */
export function gravityChoice(): boolean {
  return useShip.getState().seated ? gravityWas : useWalk.getState().gravity
}

/** GRAVITY switched by what is not the player's switch (the tutorial's hold: tutorial/terrainRoute.ts): in a ship the choice kept for getting out, so it never pulls the ship. */
export function setGravityChoice(on: boolean): void {
  if (useShip.getState().seated) { gravityWas = on; gravitySwitched = true }
  else useWalk.setState({ gravity: on })
}

/** What the store asks, written to the drive. */
function apply(): void {
  const s = useShip.getState()
  const k = s.seated
  if (!k) return
  shipDrive.cruise = k.analog ? analogCruise() : s.reverse ? -k.thrust : s.burn ? k.burn : askedSpeed(k.steps, s.step, s.ease, false)
  shipDrive.gear = s.burn || s.reverse ? -1 : s.step
  shipDrive.thrust = k.thrust
  // The sides of a kind with an analog band: on the band's curve, to the band's top (bandFrame).
  shipDrive.analogSide = k.analog ? sides.value : null
  shipDrive.sideTop = k.analog ? k.steps[1] ?? 0 : k.thrust
  shipDrive.accel = k.ground && accel.asked !== null ? Math.max(k.accel, k.ground.accel.to) : k.accel
  shipDrive.decel = k.decel
  shipDrive.ground = k.ground ?? null
  // A ground vehicle steers with its sides: it has no side thrust.
  if (k.ground) { shipDrive.analogSide = k.analog ? 0 : null; shipDrive.thrust = 0 }
  if (!shipFuel.empty) return
  // Dry (lib/ships/fuel.ts): it slows gently to a crawl, never all at once; asked to stop, it brakes as ever.
  shipDrive.cap = EMPTY_CRAWL
  if (shipDrive.cruise !== 0) shipDrive.decel = Math.min(k.decel, EMPTY_DECEL)
}

/**
 * Whether the step from `from` to `to` crosses a grid line WALK cannot cross on this machine: WALK would stop there
 * (store/useCyberspace.ts walkCrosses, the commit's own planner), so the ship holds before it.
 */
export function shipLineHolds(from: Position, to: Position): boolean {
  return !useCyberspace.getState().walkCrosses(from, to)
}

/**
 * What a ship's WORK PAD asks of the seat (store/workPadStore.ts answers; this store imports nothing of it). With its
 * pad set down a ship stays where it is (owner, 2026-12-29): sitting in it puts you back in its cockpit, and getting out
 * puts you back on its pad; walked away from it, sitting in it stows the pad and brings the ship to you, or says why not.
 */
export const seatHooks = {
  /** Before sitting in `kind`: false keeps you out (and has said why). */
  mayBoard: null as ((kind: ShipKind) => boolean) | null,
  /** Just sat in `kind`. */
  boarded: null as ((kind: ShipKind) => void) | null,
  /** Just got out of `kind`. */
  left: null as ((kind: ShipKind) => void) | null,
}

/** Whether the ship you sit in may not move: its WORK PAD is set down (lib/ships/drive.ts frozen). Nothing asks the throttle then, so nothing flies on once it is stowed. */
const frozen = (): boolean => shipDrive.seated && shipDrive.frozen

/**
 * Thrust asked (W or S) while the ship may not move: counted, so whatever stands in the throttle's place then (STOW
 * WORKPAD, hud/ShipThrottle.tsx and terrain/TerrainView.tsx ShipKeysChip) gives a short pulse and the player sees why
 * (owner, 2026-12-29: throttle "no longer works with the keyboard" with the pad set down).
 */
export const useThrustBlocked = create<{ n: number }>(() => ({ n: 0 }))
const thrustBlocked = (): void => { useThrustBlocked.setState((b) => ({ n: b.n + 1 })) }

/** Whether a ship can be sat in now: TERRAIN open, walking, at your own head. */
export function canSit(): boolean {
  const cs = useCyberspace.getState()
  return useTerrain.getState().active && cs.walking && cs.atHead()
}

/** Sit in the ship `kind` (the one in the chosen slot). True when seated. */
export function enterShip(kind: ShipKind): boolean {
  if (useShip.getState().seated) exitShip()
  if (!canSit() || shipInHand()?.id !== kind.id) return false
  if (seatHooks.mayBoard && !seatHooks.mayBoard(kind)) return false
  // Nothing held on foot is flown on: a W still down would otherwise be read as a push.
  holdReleaseAll()
  gravityWas = useWalk.getState().gravity
  // From one seat straight into another: nothing comes back in between, and what was switched in the first is kept.
  if (!justOut) gravitySwitched = false
  gravityOwed = false
  // A ship flies with gravity held off; a ground vehicle rides with it held on, and where nothing below would ever catch
  // you (store/useWalk.ts gravityOffOverVoid, which says so) it is not sat in at all.
  if (kind.ground) {
    shipGravityHold(false, true)
    if (!useWalk.getState().gravity) return false
  } else shipGravityHold(true)
  pullOut()
  forgetCore()
  resetShipDrive()
  shipDrive.seated = true
  shipDrive.ground = kind.ground ?? null
  clearBand()
  clearGround()
  // Its start, every time you get on (lib/ships/ignition.ts).
  ignite(kind.ignition)
  useShip.setState({ seated: kind, step: 0, burn: false, reverse: false, ease: 0 })
  shipWellsSeat(kind)
  shipTouched()
  fuelEnter(kind, useCyberspace.getState().identity.pubkey)
  apply()
  last.at = null
  last.valid = false
  writeFlight(0)
  if (kind.ground?.view) tipLook(kind.ground.view)
  // A ship that flies turns as one whole attitude from here, starting as you looked (store/shipAttitude.ts); a ground
  // vehicle keeps the walk's own frame.
  // LOCK UPRIGHT on (store/lockUpright.ts): the walk's upright look flies it instead.
  if (!kind.ground && walkFacing.valid && !lockUprightOn()) shipAttBegin(walkFacing.forward, walkFacing.right, upOf(walkDown()))
  try { shipLook(kind.id).sound?.enter() } catch { /* a sound that fails never keeps you out */ }
  startFrames()
  seatHooks.boarded?.(kind)
  return true
}

/**
 * A ground vehicle's seat taken: the look tipped down so the horizon sits where the kind's view says (a third of the way
 * down the screen), the way you face kept. Its forward is the look laid flat (store/walkFluid.ts shipWish), so this
 * changes where it goes not at all; the look stays yours to turn after.
 */
function tipLook(view: { horizon: number; crown: number }): void {
  const aspect = typeof window !== 'undefined' && window.innerHeight > 0 ? window.innerWidth / window.innerHeight : 16 / 9
  const p = ridePitch(tanHalfFor(FOV, aspect), view.horizon)
  const g = walkDown()
  const f = walkFacing.valid ? walkFacing.forward : null
  if (!f) return
  const flat = { x: f.x, y: f.y, z: f.z }
  flat[g.axis] = 0
  const n = Math.hypot(flat.x, flat.y, flat.z)
  if (!(n > 1e-6)) return
  const dir = { x: (flat.x / n) * Math.cos(p), y: (flat.y / n) * Math.cos(p), z: (flat.z / n) * Math.cos(p) }
  dir[g.axis] += g.dir * Math.sin(p)
  faceWalkToward(dir)
}

/**
 * Get out. The walk goes on from where you are, on foot: what it owes lands as any walk's does.
 *
 * Out inside a gravity well's field with GRAVITY off since before you sat down (the void turns it off: store/useWalk.ts
 * gravityOffOverVoid), it comes back by itself, so the well has you and you do not hang beside it (owner, 2026-12-25):
 *
 * | | Gravity |
 * |---|---|
 * | switched in this seat, or held off by the tutorial | as it was: your choice, or the hold's, stands |
 * | fluid WALK switched off by you | as it was: wells hold nobody on foot then |
 * | straight into another ship | as it was: nothing comes back between two seats |
 * | the walk paused for the chain | as it was for now, and back when the walk is fluid again |
 * | else | on a moment after you are out, kept and said as the switch's own (gravityOwed) |
 */
export function exitShip(): void {
  const kind = useShip.getState().seated
  parked = false
  if (!kind) return
  // The button's light goes out; the key stays in.
  ignite(undefined)
  // Asked before the drive is reset: seated, the walk is fluid whatever your switch says (store/fluidSwitch.ts fluidOn).
  const fluid = useFluidWalk.getState()
  // Upright again on the walk's own up, facing the nose laid flat (store/shipAttitude.ts).
  shipAttEnd(upOf(walkDown()))
  const forWell = !gravityWas && !gravitySwitched && !shipGravityHolds.held?.() && fluid.on && !!wellHold.reachesHere?.()
  fuelExit()
  shipWellsSeat(null)
  pushSide(0)
  resetShipDrive()
  clearBand()
  clearGround()
  useShip.setState({ seated: null, step: 0, burn: false, reverse: false, ease: 0 })
  // Out of a ground vehicle's seat on a wall or a ceiling: upright again at once (store/groundGrip.ts).
  groundGripFrame()
  // Out of a ground vehicle's seat, where gravity was held on: off again if you had it off.
  if (kind.ground && !gravityWas) shipGravityHold(true)
  else shipGravityHold(false, gravityWas)
  gravityOwed = forWell
  justOut = true
  queueMicrotask(() => { justOut = false; payOwedGravity() })
  stopFrames()
  writeFlight(0)
  try { shipLook(kind.id).sound?.exit() } catch { /* nothing to do */ }
  seatHooks.left?.(kind)
}

/** The ship in the chosen slot: out if you sit in it, else in. What a tap on its slot does (terrain/Hotbar.tsx tapSlot). */
export function toggleShip(): void {
  const kind = shipInHand()
  const seated = useShip.getState().seated
  if (seated && (!kind || kind.id === seated.id)) { exitShip(); return }
  if (kind) enterShip(kind)
}

/** The throttle to step `n` (kept inside the kind's steps). The afterburner and back thrust are let go. */
export function setThrottle(n: number): void {
  const s = useShip.getState()
  if (!s.seated || frozen()) return
  const step = Math.max(0, Math.min(s.seated.steps.length - 1, Math.round(n)))
  // A step set lets go of the analog band: the lever is on the step (lib/ships/analogThrottle.ts).
  clearBand()
  if (step === s.step && !s.burn && !s.reverse && s.ease === 0) return
  useShip.setState({ step, burn: false, reverse: false, ease: 0 })
  apply()
}

/** One step up or down. */
export function stepThrottle(by: 1 | -1): void {
  const s = useShip.getState()
  if (s.seated) setThrottle(s.step + by)
}

/** The analog lever to `ease` (0 to 1 of the band under the first step), at step 0. Only a kind with a band. */
export function setEase(ease: number): void {
  const s = useShip.getState()
  if (!s.seated?.analog || frozen()) return
  const e = Number.isFinite(ease) ? Math.max(0, Math.min(1, ease)) : 0
  if (s.step === 0 && !s.burn && !s.reverse && Math.abs(e - s.ease) < 1e-4) return
  useShip.setState({ step: 0, burn: false, reverse: false, ease: e })
  apply()
}

/**
 * W (or up) pressed, at `now` ms: one step up, or on a kind with an analog band below its first step, a nudge up the
 * band that keeps easing up while held and locks the first step after its lockMs (lib/ships/analogThrottle.ts).
 */
export function throttleUp(now: number = performance.now()): void {
  if (frozen()) { thrustBlocked(); return }
  const s = useShip.getState()
  const a = s.seated?.analog
  // Let go a moment ago from a hold: a repeat sent as a let go and a press, the same hold going on.
  const pair = !!a && wKey.since !== null && wKey.upAt !== null && now - wKey.upAt >= 0 && now - wKey.upAt <= REPEAT_GAP_MS && wKey.upAt - wKey.since >= REPEAT_AFTER_MS
  if (!pair) wKey.since = now
  wKey.upAt = null
  if (!a || s.step > 0) { if (!pair) stepThrottle(1); return }
  // On the afterburner below the first step (Shift held first): the band's hold begins under it, never a step up, so
  // W and Shift together in either order end the same way, and the lever goes on easing or springs back once Shift is
  // let go (round 9, owner: "the throttle sometimes stays stuck after W is released").
  if (s.burn) { if (!pair || band.heldAt === null) { band.heldAt = now; band.springAt = null } return }
  if (s.reverse) holdReverse(false)
  if (pair && band.letAt !== null && band.letHeldAt !== null) {
    band.heldAt = band.letHeldAt; band.springAt = null; band.letAt = null; band.letHeldAt = null
    return
  }
  band.heldAt = now; band.springAt = null
  setEase(Math.max(useShip.getState().ease, bandEase(0, a)))
}

/**
 * S (or down) pressed, at `now` ms: one step down. On a kind with an analog band, from the first step back into the
 * band: the lever drops from the band's top and springs back to 0.
 */
export function throttleDown(now: number = performance.now()): void {
  if (frozen()) { thrustBlocked(); return }
  const s = useShip.getState()
  if (!s.seated?.analog || s.step !== 1 || s.burn || s.reverse) { stepThrottle(-1); return }
  setThrottle(0)
  setEase(1)
  letBandGo(now)
}

/** W (or up) let go: below the first step, the analog lever springs back to 0. */
export function throttleUpLet(now: number = performance.now()): void {
  wKey.upAt = now
  if (band.heldAt === null) return
  const held = band.heldAt
  band.heldAt = null
  letBandGo(now)
  band.letAt = now; band.letHeldAt = held
}

/**
 * W's repeat while held (the keyboard's own): on a kind with an analog band, a hold that never began (its first press
 * fell while the input was shut) begins now; one under way goes on. Nothing on a step.
 */
export function throttleHeld(now: number = performance.now()): void {
  const s = useShip.getState()
  if (!s.seated?.analog || s.step > 0 || s.burn || band.heldAt !== null) return
  throttleUp(now)
}

/** The lever let go below the first step (a key or a thumb): it springs back to 0 from where it is. */
export function letBandGo(now: number = performance.now()): void {
  const s = useShip.getState()
  band.heldAt = null
  if (!s.seated?.analog || s.step > 0 || s.ease <= 0) { band.springAt = null; return }
  band.springAt = now; band.springFrom = s.ease
}

/** The analog band, a frame at `now`: W held eases up and locks the first step; a lever let go springs back. */
export function bandFrame(now: number = performance.now()): void {
  axesFrame(now)
  const s = useShip.getState()
  const a = s.seated?.analog
  if (!a || s.step > 0 || s.burn || s.reverse) { band.springAt = null; if (!a || s.step > 0) band.heldAt = null; return }
  if (band.heldAt !== null) {
    const held = now - band.heldAt
    if (bandLocks(held, a)) { setThrottle(1); return }
    setEase(Math.max(s.ease, bandEase(held, a)))
  } else if (band.springAt !== null) {
    const e = springEase(band.springFrom, now - band.springAt, a)
    if (e <= 0) band.springAt = null
    setEase(e)
  }
}

/** Forward asked on a kind with an analog band: the step's, the afterburner's, or the band's lever less the back thrust. */
function analogCruise(): number {
  const s = useShip.getState()
  const k = s.seated
  if (!k) return 0
  // ACCEL asking (a ground vehicle): its speed, whatever the lever says.
  if (k.ground && accel.asked !== null) return accel.asked
  if (s.burn) return k.burn
  if (s.step > 0) return k.steps[s.step] ?? 0
  return (k.steps[1] ?? 0) * (Math.max(0, Math.min(1, s.ease)) - back.value)
}

/** The sides and the back thrust of a kind with an analog band, a frame: eased while held, sprung back once let go. */
function axesFrame(now: number): void {
  const s = useShip.getState()
  const a = s.seated?.analog
  if (!a) { if (shipDrive.analogSide !== null) clearAxes(); shipDrive.analogSide = null; return }
  // A ground vehicle's sides steer (groundFrame): nothing of them thrusts.
  if (s.seated!.ground) { sides.value = 0; axisFrame(back, 0, now, a); back.value = 0; shipDrive.analogSide = 0; shipDrive.sideTop = 0; shipDrive.cruise = analogCruise(); return }
  axisFrame(sides, Math.max(-1, Math.min(1, heldLevel(stickShipShare).strafe + push)), now, a)
  axisFrame(back, s.reverse && s.step === 0 && !s.burn ? 1 : 0, now, a)
  if (back.value < 0) back.value = 0
  shipDrive.analogSide = sides.value
  shipDrive.sideTop = s.seated!.steps[1] ?? 0
  shipDrive.cruise = analogCruise()
}

/** The afterburner held or let go: let go, the throttle is the step it was on. */
export function holdBurn(on: boolean, now: number = performance.now()): void {
  const s = useShip.getState()
  if (!s.seated || s.burn === on || (on && (shipFuel.empty || frozen()))) return
  useShip.setState({ burn: on, reverse: on ? false : s.reverse })
  apply()
  if (!on) bandAfterHold(now)
}

/** Back thrust held or let go. */
export function holdReverse(on: boolean, now: number = performance.now()): void {
  const s = useShip.getState()
  if (s.seated && on && frozen()) { thrustBlocked(); return }
  if (!s.seated || s.reverse === on) return
  useShip.setState({ reverse: on, burn: on ? false : s.burn })
  apply()
  if (!on) bandAfterHold(now)
}

/**
 * ACCEL held or let go (a ground vehicle's, in DOWN's place: Shift, C, the pad's ACCEL). Held, the speed climbs faster
 * and faster to the top; let go, it eases back to the next lower stage, and the throttle sits there (groundFrame).
 */
export function holdAccel(on: boolean): void {
  const s = useShip.getState()
  const want = on && !!s.seated?.ground && !frozen()
  if (on && s.seated?.ground && frozen()) thrustBlocked()
  if (useShipAccel.getState().on !== want) useShipAccel.setState({ on: want })
}

/**
 * A ground vehicle's frame (lib/ships/ground/ride.ts), `dt` seconds: ACCEL, and the steering. The throttle's side push
 * and A and D (WALK's side holds) turn the heading, eased in, softened at speed.
 */
/** A hovercraft's drive now, -1 to 1 (lib/ships/undertow/pad.ts hoverDrive), Shift (ACCEL) held counting as W. */
function hoverDriveNow(): number {
  const d = hoverDrive()
  return !padDrives() && d === 0 && useShipAccel.getState().on ? 1 : d
}

/** The keys' steer wound up (lib/ships/ground/keySteer.ts). */
const keyWind: KeySteerState = { wind: 0 }

function groundFrame(dt: number): void {
  const s = useShip.getState()
  const k = s.seated
  const g = k?.ground
  if (!k || !g) return
  const speed = shipFlight.speed
  const open = walkInputOpen() && !frozen()
  const before = accel.asked
  // ACCEL waits for the engine to run (lib/ships/ignition.ts); the throttle never does.
  // UNDERTOW's drive pad on a touch screen (lib/ships/undertow/pad.ts): the thumb's slide is the speed asked, its own way.
  // On every input the same drive, with no stages (lib/ships/undertow/pad.ts hoverDrive): the pad's slide, or W (all the
  // way up) and S (all the way down, both airbrakes) on the keys; Shift (ACCEL) is W's too.
  const padded = !!g.hover
  if (padded) {
    accel.heldS = null
    // The top detent (lib/ships/undertow/pad.ts hoverLock): W or Shift held at full long enough locks; S lets go.
    if (open) hoverLockFrame(dt, useShipAccel.getState().on)
    const d = hoverDriveNow()
    // APSIS's FLOAT HEIGHT climbs slower high (hover/technique.ts heightAccel); 1 on the others.
    accel.asked = padAsk(accel.asked, open && engineRunning() ? d : Math.min(0, d), dt, speed, k.burn, hoverAccelShare())
  }
  const stage = padded ? null : accelFrame(accel, open && useShipAccel.getState().on && engineRunning(), dt, speed, askedSpeed(k.steps, s.step, s.ease, !!k.analog), k.steps, g)
  if (stage !== null) {
    clearBand()
    if (stage !== s.step || s.ease !== 0 || s.burn || s.reverse) useShip.setState({ step: stage, burn: false, reverse: false, ease: 0 })
  }
  if (before !== accel.asked || stage !== null) apply()
  // Keys (A and D) through the kind's key filter when it has one (lib/ships/ground/keySteer.ts): wound up, let back;
  // the stick and the thumb are analog already.
  const all = open ? heldLevel(stickShipShare).strafe : 0, keys = open ? heldLevel(() => 0).strafe : 0
  let fromKeys = keys
  // On a well's core the turn goes as tight as the core (lib/ships/ground/ride.ts wellSteerRate), the keys wound up as
  // fast as the lap asks (lib/ships/ground/keySteer.ts wellKeySteer); everywhere else flat.
  const R = groundWellRadius()
  if (g.steer.keys) {
    const ks = R > 0 ? wellKeySteer(g.steer.keys, speed, R) : g.steer.keys
    keySteerStep(keyWind, keys, dt, ks); fromKeys = keySteerOut(keyWind, ks)
  }
  const input = open ? Math.max(-1, Math.min(1, all - keys + fromKeys + push)) : 0
  const k2 = dt > 0 ? 1 - Math.exp(-dt / STEER_TAU_S) : 0
  steer += (input - steer) * k2
  if (Math.abs(steer) < 1e-4 && input === 0) steer = 0
  steerYaw = R > 0 ? wellSteerRate(steer, speed, g, R) : steerRate(steer, speed, g)
  shipDrive.turn = steerYaw
  const turn = steerYaw * dt
  if (turn !== 0) walkSteerBy(turn)
}

/**
 * The afterburner or back thrust let go on a kind with an analog band: a lever left up the band with W no longer held
 * springs back to 0 from now, whatever happened to W meanwhile (round 9, owner: hold W and Shift, let go of W, then of
 * Shift, and the throttle stayed stuck: the band's spring was dropped while the afterburner burned).
 */
function bandAfterHold(now: number): void {
  const s = useShip.getState()
  if (!s.seated?.analog || s.step > 0 || s.burn || s.reverse || band.heldAt !== null) return
  if (s.ease > 0) letBandGo(now)
}

/**
 * Every ship key let go at once (the window lost focus, the page was hidden, Cmd swallowed the keyups): W's hold ends
 * (the band springs back), the afterburner and back thrust stop. A thumb on the throttle lets go on its own.
 */
export function shipKeysReleased(now: number = performance.now()): void {
  if (!useShip.getState().seated) { wKey.since = null; wKey.upAt = null; return }
  if (band.heldAt !== null || wKey.since !== null) throttleUpLet(now)
  wKey.since = null; wKey.upAt = null; band.letAt = null; band.letHeldAt = null
  holdBurn(false, now)
  holdReverse(false, now)
  holdAccel(false)
  // A hovercraft's Q, E and S (hooks/useKeyboard.ts): no keyup will come for them either.
  hoverKeys.left = false; hoverKeys.right = false; hoverKeys.both = false; hoverKeys.up = false; hoverKeys.release = false
  // APSIS's Space and C (FLOAT HEIGHT): no keyup will come for them either.
  heightIn.up = false; heightIn.down = false
}

/** The thumb's sideways push as it stands, before anything made of it. */
let push = 0
/** A finger is on the throttle (hud/ShipThrottle.tsx): another's stray on the scene lets go of you less easily (scene/Scene.tsx). */
export const shipThumb = { on: false }

/**
 * The throttle's side push, -1 (left) to 1 (right): a phone's thumb. Always the side thrusters, from the seat and from
 * behind the ship in VIEW alike (owner, 2026-12-22: "pulling the throttle left and right only turns, it doesnt
 * strafe"). LOOK, or the mouse, turns the ship. So a thumb held through a press of VIEW goes on sliding, unchanged.
 */
export function pushSide(x: number): void {
  push = useShip.getState().seated && !frozen() ? Math.max(-1, Math.min(1, x)) : 0
  shipDrive.side = push
}

/** All stop: the throttle to zero, everything held let go. Still seated. */
export function allStop(): void {
  const s = useShip.getState()
  if (!s.seated) return
  pushSide(0)
  clearBand()
  clearAxes()
  clearGround()
  if (s.step !== 0 || s.burn || s.reverse || s.ease !== 0) { useShip.setState({ step: 0, burn: false, reverse: false, ease: 0 }); apply() }
}

/**
 * The ship you sit in stopped, and standing still: resolves then (at once with none), or after `ms` whatever happens. It
 * brakes for up to half a second, and what it still flies is a move of yours like any other: what must be signed from
 * where you stand waits for it. Until then the throttle stays at zero; got out of meanwhile, you slow down on foot first.
 */
export function shipAtRest(ms = 5000): Promise<void> {
  if (!useShip.getState().seated) return Promise.resolve()
  const till = performance.now() + ms
  return new Promise((resolve) => {
    const look = (): void => {
      allStop()
      const { anchor, velocity: v } = fluidMotion()
      if (!anchor || (v.x === 0 && v.y === 0 && v.z === 0) || performance.now() >= till) { resolve(); return }
      setTimeout(look, 16)
    }
    look()
  })
}

/** What a ship that met a grid line it cannot cross says (the toast's second line). */
export const SHIP_LINE_MESSAGE = 'A grid line this device cannot cross. HOP takes you over it.'

// The drive's questions and news, answered here (lib/ships/drive.ts imports nothing).
shipDrive.wall = (from, to) => shipLineHolds(from, to)
shipDrive.onStop = () => allStop()
shipDrive.onWall = () => {
  const moving = useShip.getState().step !== 0 || useShip.getState().burn || useShip.getState().reverse || useShip.getState().ease > 0
  allStop()
  if (moving) useToast.getState().show({ label: 'SHIP STOPPED', meta: SHIP_LINE_MESSAGE, mark: 'walk', ms: BRIEF_TOAST_MS * 2 })
}
/** The tank ran dry, or has fuel again (store/shipFuel.ts): the afterburner goes out, and what the drive may ask for changes. */
fuelNews.onEmpty = (empty) => {
  if (empty) holdBurn(false)
  else shipDrive.cap = Infinity
  apply()
}
// Owed gravity (gravityOwed) that waited for a pause: given when the pause ends; never once you have switched it
// yourself, left WALK, or another identity took over. Given a moment after the pause ends, never in the same breath:
// leaving WALK drops the queue, which ends the pause while you still count as walking (store/useWalk.ts exit).
useFluidWalk.subscribe((s, prev) => { if (gravityOwed && prev.paused && !s.paused) queueMicrotask(payOwedGravity) })
useWalk.subscribe((s, prev) => { if (gravityOwed && s.gravity !== prev.gravity) gravityOwed = false })
useCyberspace.subscribe((s, prev) => {
  if (gravityOwed && ((prev.walking && !s.walking) || s.identity.pubkey !== prev.identity.pubkey)) gravityOwed = false
})

// A ground vehicle's failsafe: gravity gone off in its seat (nothing below to catch you: store/useWalk.ts
// gravityOffOverVoid) takes you out of it, gravity off, as the walk had it. A moment after, never inside the walk's step.
useWalk.subscribe((s, prev) => {
  const k = useShip.getState().seated
  if (!k?.ground || !prev.gravity || s.gravity) return
  queueMicrotask(() => {
    if (useShip.getState().seated !== k || useWalk.getState().gravity) return
    gravityWas = false
    gravitySwitched = true
    exitShip()
  })
})

shipDrive.onGravity = (on) => {
  // A ground vehicle's GRAVITY is its seat's: the switch does nothing there.
  if (useShip.getState().seated?.ground) return
  gravityWas = on
  gravitySwitched = true
  useToast.getState().show({ label: 'GRAVITY', meta: on ? 'ON WHEN YOU GET OUT' : 'OFF', mark: 'walk', ms: BRIEF_TOAST_MS })
}

// ---------------------------------------------------------------------------
// The flight as LOOK reads it (lib/ships/flight.ts), written every frame while seated.

const last = { at: null as number | null, valid: false, pitch: 0, fx: 0, fy: 0, fz: 0, rx: 0, ry: 0, rz: 0, ux: 0, uy: 1, uz: 0, att: false }
let frame: number | null = null

/** One frame: the flight state, the sound, and the throttle let go when WALK's input closes. */
export function tickShip(now: number = performance.now()): void {
  const s = useShip.getState()
  // A ground vehicle's hold on what it rides (store/groundGrip.ts): a wall pushed into is ridden up; out of the seat, upright.
  groundGripFrame()
  if (!s.seated) return
  const dt = last.at === null ? 0 : Math.min(0.25, Math.max(0, (now - last.at) / 1000))
  last.at = now
  // A modal or the menu up: nothing flies under it, and nothing flies on when it closes.
  if (!walkInputOpen()) allStop()
  // A finger resting on the afterburner or back thrust sends nothing, and is still somebody (store/shipWells.ts).
  if (s.burn || s.reverse) shipTouched(now)
  // Parked in an orbit (store/shipOrbit.ts) it is meant to be left alone: the untouched stop leaves it be.
  else if ((s.step !== 0 || s.ease !== 0) && shipForgotten(now) && !orbitHeld()) allStop()
  bandFrame(now)
  groundFrame(dt)
  groundAheadFrame(now)
  fuelFrame(dt)
  writeFlight(dt)
  try { shipLook(s.seated.id).sound?.update(shipFlight, dt) } catch { /* a sound that fails never stops the ship */ }
}

/** How fast the fans are moving now (lib/ships/ground/ride.ts fansStep). */
let fansRate = 0
/** The chase camera's eased distance and widening (lib/ships/ground/ride.ts chaseStep). */
let chase = freshChase()

function writeFlight(dt: number): void {
  const s = useShip.getState()
  const k = s.seated
  const f = shipFlight
  if (!k) {
    f.seated = false; f.parked = false; f.docked = false; f.kind = ''; f.step = 0; f.speed = 0; f.forward = 0; f.asked = 0; f.ease = 0; f.top = 0; f.burn = 0; f.yawRate = 0; f.pitchRate = 0; f.strafe = 0; f.lift = 0; f.reverse = false
    f.fuel = 1; f.fuelLow = false; f.fuelEmpty = false; f.thrustShare = 1
    fansRate = 0
    chase = freshChase()
    f.accel = 0; f.lean = 0; f.fans = 0; f.fansTo = 0; f.camRoll = 0; f.chase = 1; f.chaseFov = 0; f.pitch = 0; f.air = false; f.leapt = false
    if (s.empty) useShip.setState({ empty: false })
    return
  }
  const m = fluidMotion()
  f.seated = true
  f.parked = parked
  f.docked = orbitHeld()
  f.kind = k.id
  f.step = s.step
  // On the test course (lib/track/hold.ts, ?track=1) the course's speed: the walk under you holds still.
  f.speed = trackHold.on ? trackHold.speed : Math.hypot(m.velocity.x, m.velocity.y, m.velocity.z) * m.stepGibsons
  // What a gravity well lends counts as asked for (none, or switched off: as it is): falling past one and easing back
  // must not look or sound like braking (store/shipWells.ts slingAsked).
  f.asked = slingAsked(Math.min(shipDrive.cap, k.ground && accel.asked !== null ? accel.asked : s.reverse ? 0 : s.burn ? k.burn : askedSpeed(k.steps, s.step, s.ease, !!k.analog)))
  // Held in a parking orbit (store/shipOrbit.ts) the engine settles to a low idle: it asks only for the calm pace.
  if (orbitHeld()) f.asked = Math.min(f.asked, orbitTube.speed)
  f.ease = k.analog && s.step === 0 ? s.ease : 0
  f.top = k.burn
  const toward = s.burn ? 1 : 0
  const ease = k.burnEase > 0 && dt > 0 ? dt / k.burnEase : 1
  f.burn = toward === 1 ? Math.min(1, f.burn + ease) : Math.max(0, f.burn - ease)
  f.strafe = k.ground ? steer : k.analog ? sides.value : Math.max(-1, Math.min(1, heldLevel(stickShipShare).strafe + shipDrive.side))
  f.lift = heldNow().vert
  f.reverse = s.reverse
  f.fuel = shipFuel.gauge
  f.fuelLow = shipFuel.low
  f.fuelEmpty = shipFuel.empty
  // For the throttle's drawing, which reads the store: set only when it changes.
  if (s.empty !== shipFuel.empty) useShip.setState({ empty: shipFuel.empty })
  f.thrustShare = Math.min(1, shipDrive.cap / k.burn)
  // The look's turn, read off the walk's own facing (lib/walkEye.ts): how far the level right vector swung since the
  // last frame (yaw, positive to the right), and the nose's rise (pitch), both against the walker's up (the view's,
  // lib/walkDown.ts), the one the eye and the body turn about. Not the screen's up: looking down more steeply than 45
  // degrees the screen's up is a level axis, and which one changes every quarter turn, so the turn read jumped about
  // and the ship leaned left and right on its own in a dive (owner, 2026-12-25: "my sail fin seems to want to lean to
  // the left or the right and I can't get it to just seem level"). The yaw is the turn about the ship's own up, the
  // share of the turn about up that is not a spin about the nose: all of it level, none looking straight down or up.
  const up = upOf(walkDown())
  const fw = walkFacing.forward, rt = walkFacing.right
  // A ground vehicle on a gravity well (store/groundWell.ts): against the well's up where it rides, never the world's.
  // Read against the world's, off the well's top the surface's own curve was read as the look's pitch, and the bike
  // drawn from the saddle was swung up into the eye, as up a course's loop before (owner, 2027-01-01).
  const onWell = k.ground ? groundWellUp() : null
  const upDot = (v: { x: number; y: number; z: number }): number => (onWell ? v.x * onWell[0] + v.y * onWell[1] + v.z * onWell[2] : v[up.axis] * up.dir)
  const pitch = walkFacing.valid ? Math.asin(Math.max(-1, Math.min(1, upDot(fw)))) : 0
  // A ship that flies as one attitude (store/shipAttitude.ts): its turn rates are about its OWN axes, the yaw about its
  // up and the pitch about its right, whichever way up it is. Read against the world's up, a loop or an orbit round a
  // well read as wild yaws as the nose passed straight up, and the ship leaned hard over on its own (owner, 2026-12-31:
  // "when the ship is in the orbit, it's angled at a weird angle").
  const own = shipAtt.on
  if (own && dt > 0 && walkFacing.valid && last.valid && last.att) {
    const sin = -(rt.x * last.fx + rt.y * last.fy + rt.z * last.fz)
    const cos = rt.x * last.rx + rt.y * last.ry + rt.z * last.rz
    f.yawRate = Math.atan2(sin, cos) / dt
    f.pitchRate = Math.asin(Math.max(-1, Math.min(1, fw.x * last.ux + fw.y * last.uy + fw.z * last.uz))) / dt
  } else if (own) { f.yawRate = 0; f.pitchRate = 0 }
  else if (dt > 0 && walkFacing.valid && last.valid) {
    // Right swings toward the old back when turning right: the old forward's share of the new right, negated.
    const sin = -(rt.x * last.fx + rt.y * last.fy + rt.z * last.fz)
    const cos = rt.x * last.rx + rt.y * last.ry + rt.z * last.rz
    f.yawRate = (Math.atan2(sin, cos) / dt) * Math.cos(pitch)
    f.pitchRate = (pitch - last.pitch) / dt
  } else { f.yawRate = 0; f.pitchRate = 0 }
  last.valid = walkFacing.valid
  // How fast along the nose, negative backing: what the rear view asks (lib/ships/rearView.ts).
  f.forward = trackHold.on ? trackHold.speed : walkFacing.valid ? (m.velocity.x * fw.x + m.velocity.y * fw.y + m.velocity.z * fw.z) * m.stepGibsons : 0
  // The level forward (the nose's pitch taken out), so a pitch alone reads as no yaw.
  const lv = { x: fw.x, y: fw.y, z: fw.z }
  if (onWell) { const d = upDot(fw); lv.x -= d * onWell[0]; lv.y -= d * onWell[1]; lv.z -= d * onWell[2] } else lv[up.axis] = 0
  const ln = Math.hypot(lv.x, lv.y, lv.z) || 1
  last.fx = lv.x / ln; last.fy = lv.y / ln; last.fz = lv.z / ln
  last.rx = rt.x; last.ry = rt.y; last.rz = rt.z
  last.pitch = pitch
  // Flying as one attitude, the old forward unlevelled and the old up are what the next frame's turn is read against.
  last.att = own
  if (own) { last.fx = fw.x; last.fy = fw.y; last.fz = fw.z; last.ux = shipAtt.up[0]; last.uy = shipAtt.up[1]; last.uz = shipAtt.up[2] }
  f.pitch = pitch
  // A ground vehicle: ACCEL, the lean into the turn, its fans and the chase camera's roll (lib/ships/ground/ride.ts).
  const g = k.ground
  if (!g) return
  // A hovercraft's thrusters burn with the drive asked on every input (owner, 2027-01-01: "on mobile I have to hold the
  // throttle, and therefore the thrusters are going full tilt the whole time, which feels awesome"): DRIVE as far as it
  // is slid, W (or Shift) held full tilt. Only coasting (let go) or braking (S, both airbrakes out) dims them.
  const braking = !!g.hover && (hoverKeys.both && !hoverKeys.release || Math.min(undertowLive.brakeL, undertowLive.brakeR) > 0.5)
  const held = braking ? 0 : Math.max(useShipAccel.getState().on ? 1 : 0, g.hover ? Math.max(0, hoverDriveNow()) : 0)
  const ak = dt > 0 ? Math.min(1, dt / 0.15) : 1
  f.accel = (f.accel ?? 0) + (held - (f.accel ?? 0)) * ak
  // Leaned by the turn the steering asks (the look takes it a frame later, wherever the camera is).
  // A hovercraft banks into its airbrake's turn too (lib/ships/undertow/hover.ts).
  f.lean = dt > 0 ? leanStep(f.lean ?? 0, leanTarget(f.forward ?? f.speed, steerYaw + (g.hover ? hover.yawAdd : 0), g), dt, g) : 0
  f.fansTo = fanOpen(f.speed, g)
  const fan = fansStep(f.fans ?? 0, fansRate, f.fansTo, dt, g)
  f.fans = fan.open
  fansRate = fan.rate
  f.camRoll = f.lean * g.camRoll
  chase = chaseStep(chase, f.forward ?? f.speed, f.top || k.burn, dt, g)
  f.chase = chase.share
  f.chaseFov = chase.fov
  const fall = fallState()
  const air = groundAir(fall)
  f.air = air.air
  f.leapt = air.leapt
}

function startFrames(): void {
  if (frame !== null || typeof requestAnimationFrame === 'undefined') return
  const loop = (): void => {
    frame = useShip.getState().seated ? requestAnimationFrame(loop) : null
    tickShip()
  }
  frame = requestAnimationFrame(loop)
}

function stopFrames(): void {
  if (frame !== null && typeof cancelAnimationFrame !== 'undefined') cancelAnimationFrame(frame)
  frame = null
}

// ---------------------------------------------------------------------------
// The ways out (the table above).

/** Seated with the camera away from you in a free VIEW, the throttle at zero: at the controls again on RECALL or GO. */
let parked = false
export function shipParked(): boolean {
  return parked
}

/** Whether you may stay in the seat, away from the controls: in a VIEW of your own, nobody watched, no history, no ride. */
function mayPark(): boolean {
  const cs = useCyberspace.getState()
  // A ride chained from a stop has no boarding, so it is asked by name (store/rideRun.ts).
  return cs.viewing() && cs.spectate === null && cs.exploreIndex === null && !rideUnderWay(cs)
}

/** At the controls, parked, or out: asked at every change that could take you from them, and as a crossing ends. */
function settleSeat(): void {
  if (!useShip.getState().seated || crossingNow()) return
  if (canSit()) { parked = false; return }
  if (!mayPark()) { exitShip(); return }
  if (!parked) { parked = true; allStop(); endShipWells() }
}
onCrossed(settleSeat)

useTerrain.subscribe((t) => {
  const seated = useShip.getState().seated
  if (!seated) return
  if (shipInHand(t.inventory)?.id !== seated.id) exitShip()
  else if (!t.active) settleSeat()
})

useCyberspace.subscribe((s, prev) => {
  if (!useShip.getState().seated) return
  // Another chain (a derez), never a first chain being born: a newcomer's spawn is signed with their first move, which
  // a first flight is, and that takes nobody out of the seat.
  // (WALK's own rule: store/useWalk.ts.)
  const derez = prev.events.length > 0 && s.genesisId !== prev.genesisId
  if (s.identity.pubkey !== prev.identity.pubkey || derez) { exitShip(); return }
  if (crossingNow()) { if (!s.walking || !s.atHead()) allStop(); return }
  if (parked || !s.walking || !s.atHead()) settleSeat()
})

/** The page is hidden or the window lost focus: nothing cruises unseen. Still seated. */
export function shipPageAway(): void { allStop(); fuelStop() }
/** The device went offline: out, on foot, where WALK's own offline handling takes over. */
export function shipOffline(): void { exitShip() }

if (typeof window !== 'undefined' && typeof window.addEventListener === 'function') {
  window.addEventListener('blur', shipPageAway)
  window.addEventListener('pagehide', shipPageAway)
  window.addEventListener('offline', shipOffline)
  if (typeof document !== 'undefined') document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden') shipPageAway() })
}
