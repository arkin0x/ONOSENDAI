/**
 * rideLook.ts - LOOK while riding a ground vehicle (owner, 2026-12-31: "The look sphere does not work and I think it
 * should when I'm on the bike"): a drag on the LOOK ball turns the view round the bike, never the bike. From behind
 * the camera orbits the bike; from the seat the head turns. Let go and the view eases back behind the bike.
 *
 * | Part | What |
 * |---|---|
 * | the turn | yaw (right positive) and pitch (up positive), radians, at the ball's own rate (lib/walkLook.ts sphereRadPerPx) |
 * | held | while the finger is on the ball: the turn stays where it is |
 * | let go | eases back to nothing, RIDE_LOOK_BACK_S to two thirds |
 * | where it is applied | scene/trackRide.ts on the course, scene/Scene.tsx elsewhere: rideLookApply, last of the frame's camera |
 */

import { Quaternion, Vector3, type Camera } from 'three'
import { shipFlight } from './flight'
import type { GroundRide } from './ground/ride'

/** How quickly the view eases back behind the bike once the finger lifts, seconds to two thirds. */
export const RIDE_LOOK_BACK_S = 0.35
/** The most the head turns from the seat, radians up or down; round the bike it may go all the way. */
const PITCH_MAX = 1.2

export const rideLook = { yaw: 0, pitch: 0, held: false }

/** A drag on the ball: `yaw` and `pitch` radians more (right and up positive). */
export function rideLookBy(yaw: number, pitch: number): void {
  rideLook.held = true
  rideLook.yaw += yaw
  rideLook.pitch = Math.max(-PITCH_MAX, Math.min(PITCH_MAX, rideLook.pitch + pitch))
}

/** The finger lifted. */
export function rideLookLet(): void {
  rideLook.held = false
}

/** Drop it at once (out of the seat). */
export function rideLookReset(): void {
  rideLook.yaw = 0; rideLook.pitch = 0; rideLook.held = false
}

/** Eases back by `dt` seconds while let go; true while there is any turn. */
export function rideLookStep(dt: number): boolean {
  if (!rideLook.held && dt > 0) {
    const k = Math.exp(-dt / RIDE_LOOK_BACK_S)
    rideLook.yaw *= k; rideLook.pitch *= k
    if (Math.abs(rideLook.yaw) < 1e-4 && Math.abs(rideLook.pitch) < 1e-4) { rideLook.yaw = 0; rideLook.pitch = 0 }
  }
  return rideLook.yaw !== 0 || rideLook.pitch !== 0
}

/**
 * What the turn goes round this frame, render space: the bike's eye and its up, set by whoever placed the camera
 * (scene/Scene.tsx from the follow camera, scene/trackRide.ts on the course); `orbit` while the camera is behind it.
 */
/**
 * `own`: `up` is the vehicle's own up, the surface it rides (a course: scene/trackRide.ts), not the camera's; whatever
 * the camera's way against it is, is the look's own pitch (hornet/hornetCockpit.ts reads it so).
 */
export const rideLookAbout = { valid: false, orbit: false, own: false, pivot: new Vector3(), up: new Vector3(0, 1, 0), seat: 1 }

const saved = { on: false, pos: new Vector3(), quat: new Quaternion() }
/** The camera back as it was placed, before the look turned it (the start of the next frame). */
export function rideLookRestore(camera: Camera): void {
  if (!saved.on) return
  camera.position.copy(saved.pos)
  camera.quaternion.copy(saved.quat)
  camera.updateMatrixWorld()
  saved.on = false
}

/** The frame's end: eased back by `dt` while let go, then the camera turned by what is left (rideLookAbout). */
export function rideLookFrame(camera: Camera, dt: number, seated: boolean, feel?: GroundRide['seat']): void {
  if (!seated) { rideLookReset(); seatFeelReset(); return }
  const looking = rideLookStep(dt)
  // The saddle's feel by `seat` (1 in it, 0 from behind): faded on the way between them, never cut.
  const felt = !!feel && rideLookAbout.valid && rideLookAbout.seat > 0 && seatFeelStep(dt, feel, still())
  if (!felt) seatFeelReset()
  if ((!looking && !felt) || !rideLookAbout.valid) return
  saved.pos.copy(camera.position); saved.quat.copy(camera.quaternion); saved.on = true
  if (felt) seatFeelApply(camera, rideLookAbout.seat)
  if (looking) rideLookApply(camera, rideLookAbout.up, rideLookAbout.orbit ? rideLookAbout.pivot : null)
}

/** Under the reduced-motion setting (prefers-reduced-motion) the saddle keeps its eye and none of its feel. */
const still = (): boolean => { try { return typeof window !== 'undefined' && !!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches } catch { return false } }

/**
 * The saddle's feel (lib/ships/ground/ride.ts GroundRide seat), radians: `roll` the camera's share of the lean, `pitch`
 * ACCEL's tip back and braking's forward, `nod` a landing's, `buzz` the speed's shake; `on` false until the saddle's
 * first frame, which starts settled (owner, 2026-12-31: nothing animates in on a switch).
 */
export const seatFeel = { on: false, roll: 0, pitch: 0, nod: 0, nodT: 0, nodA: 0, buzz: 0, t: 0, air: false, airS: 0 }

export function seatFeelReset(): void {
  seatFeel.on = false; seatFeel.nod = 0; seatFeel.nodA = 0; seatFeel.buzz = 0
}

const D2R = Math.PI / 180
const ease = (from: number, to: number, dt: number, tau: number): number => from + (to - from) * (1 - Math.exp(-dt / Math.max(1e-3, tau)))

/** A frame of the feel from the flight (lib/ships/flight.ts). True when there is any. Plain, for tests. */
export function seatFeelStep(dt: number, f: NonNullable<GroundRide['seat']>, calm: boolean, flight: typeof shipFlight = shipFlight): boolean {
  if (calm) { seatFeelReset(); return false }
  const step = Math.min(0.1, Math.max(0, dt))
  const top = flight.top > 0 ? flight.top : 1
  const roll = f.roll * (flight.lean ?? 0)
  const braking = (flight.asked ?? 0) < Math.abs(flight.speed) - 1 && Math.abs(flight.speed) > 1
  const pitch = (flight.accel ?? 0) > 0.5 ? f.accelDeg * D2R : braking ? -f.brakeDeg * D2R : 0
  if (!seatFeel.on) {
    // The first frame in the saddle: settled where the bike is now, never easing in.
    seatFeel.on = true; seatFeel.roll = roll; seatFeel.pitch = pitch; seatFeel.nod = 0; seatFeel.nodA = 0
    seatFeel.air = flight.air === true; seatFeel.airS = 0
  } else {
    seatFeel.roll = ease(seatFeel.roll, roll, step, f.rollTau)
    seatFeel.pitch = ease(seatFeel.pitch, pitch, step, f.pitchTau)
  }
  // A landing: a nod as deep as the time in the air asks, its depth at `tau`, settling after (t/tau e^(1 - t/tau)).
  const air = flight.air === true
  if (air) seatFeel.airS += step
  else if (seatFeel.air) { seatFeel.nodA = Math.min(f.land.most, f.land.degPerS * seatFeel.airS) * D2R; seatFeel.nodT = 0; seatFeel.airS = 0 }
  seatFeel.air = air
  if (seatFeel.nodA > 0) {
    seatFeel.nodT += step
    const u = seatFeel.nodT / f.land.tau
    seatFeel.nod = seatFeel.nodA * u * Math.exp(1 - u)
    if (u > 8) { seatFeel.nodA = 0; seatFeel.nod = 0 }
  }
  // The buzz: two close high sines, as deep as the speed's share of the top.
  seatFeel.t += step
  const k = Math.min(1, Math.abs(flight.speed) / top)
  seatFeel.buzz = k * f.buzz.deg * D2R * (0.6 * Math.sin(2 * Math.PI * f.buzz.hz * seatFeel.t) + 0.4 * Math.sin(2 * Math.PI * f.buzz.hz * 1.37 * seatFeel.t + 1.1))
  return seatFeel.roll !== 0 || seatFeel.pitch !== 0 || seatFeel.nod !== 0 || seatFeel.buzz !== 0
}

const fwd = new Vector3(), qa = new Quaternion()
/** The feel on the camera: rolled about where it looks, pitched about its right (back up is positive). */
export function seatFeelApply(camera: Camera, share = 1): void {
  fwd.set(0, 0, -1).applyQuaternion(camera.quaternion)
  right.set(1, 0, 0).applyQuaternion(camera.quaternion)
  const pitch = (seatFeel.pitch - seatFeel.nod + seatFeel.buzz) * share
  if (seatFeel.roll !== 0) camera.quaternion.premultiply(qa.setFromAxisAngle(fwd, seatFeel.roll * share))
  if (pitch !== 0) camera.quaternion.premultiply(qa.setFromAxisAngle(right, pitch))
  camera.updateMatrixWorld()
}

const qYaw = new Quaternion(), qPitch = new Quaternion(), q = new Quaternion(), right = new Vector3(), off = new Vector3()

/**
 * The camera as placed this frame, turned by the look: about `up` (render space, the bike's up) and the camera's own
 * right. With `pivot` (render space, the bike's eye) the camera orbits it; without, it turns where it stands.
 */
export function rideLookApply(camera: Camera, up: Vector3, pivot: Vector3 | null): void {
  if (rideLook.yaw === 0 && rideLook.pitch === 0) return
  right.set(1, 0, 0).applyQuaternion(camera.quaternion)
  qYaw.setFromAxisAngle(up, -rideLook.yaw)
  qPitch.setFromAxisAngle(right, rideLook.pitch)
  q.multiplyQuaternions(qYaw, qPitch)
  if (pivot) camera.position.copy(off.copy(camera.position).sub(pivot).applyQuaternion(q).add(pivot))
  camera.quaternion.premultiply(q)
  camera.updateMatrixWorld()
}

/**
 * How far a seat's own display on the screen turns with the bike, radians, positive clockwise (owner, 2026-12-31: "in
 * first person the hud should lean with the bike, not stay upright"): as if mounted on the cowl, the bike's own lean on
 * the screen, the share the camera does not take, eased as the camera's roll is. 0 with no feel (reduced motion).
 */
export function seatHudRoll(f: GroundRide['seat'] | undefined): number {
  if (!f || !seatFeel.on || !(f.roll > 0)) return 0
  // Faded with the saddle's feel on the way to and from behind (rideLookAbout seat).
  return (seatFeel.roll / f.roll) * (1 - f.roll) * rideLookAbout.seat
}
