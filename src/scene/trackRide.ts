/**
 * trackRide.ts - riding the test course (lib/track/; owner, 2026-12-30: "I can't really test the hornet without a
 * road"), behind a preview's `?track=1` (lib/track/switch.ts). LOCAL ONLY: the course is drawn on this device and
 * nothing of it, or of riding it, is published or stored, but the best lap (lib/track/lap.ts).
 *
 * | Part | What |
 * |---|---|
 * | where the course is | laid once, the first time you walk with the switch on: its start gate 64 g above where you stand, over you, running the way you face, so it never cuts the ground under you |
 * | getting on | sit in a vehicle that rides surfaces (the Cyber Hornet): you start on the start line, mounted and still |
 * | riding | the course's own surface follow (lib/track/follow.ts), at the throttle's speed, steered by the bike's own steering and held by LANE at speed; JUMP is the walk's own jump |
 * | your published place | held where you sat down (lib/track/hold.ts): the walk asks for nothing while you ride, so not one hop is published for a road that is not in the world |
 * | what you see | the bike drawn on the course (scene/ships/ShipOutside.tsx asks placeTrackBike), and the camera behind it or in its seat, its up easing round loops and walls in time, never in frames |
 * | getting off | out of the seat, or a fall with nothing to catch you (the standard failsafe: out of the bike); you are where you sat down |
 * | laps | crossing the start gate's line starts and ends a lap; the checkpoints must be passed in order (terrain/TrackLapHud.tsx shows them) |
 *
 * The camera is put back as the rig left it at the start of the rig's next frame (trackRestore), as followCam's view
 * behind you is: this is a picture of the frame, never a change to where the rig thinks you are.
 */

import { Matrix4, Quaternion, Vector3, type Camera, type Object3D } from 'three'
import { meridianCourse, type Course } from '../lib/track/course'
import { CourseIndex } from '../lib/track/surface'
import { freshRider, placeRider, stepRider, type Rider } from '../lib/track/follow'
import { crossCheck, crossStart, dropLap, freshLaps, loadBest, saveBest, type LapState } from '../lib/track/lap'
import { trackHold } from '../lib/track/hold'
import { trackOn } from '../lib/track/switch'
import { itemCentre, renderDirection, type AxisName, type Position } from '../lib/space'
import { upOf } from '../lib/walkDown'
import { walkFacing, walkFall } from '../lib/walkEye'
import { shipDrive } from '../lib/ships/drive'
import { shipFlight } from '../lib/ships/flight'
import { steerRate } from '../lib/ships/ground/ride'
import { MARKER_EYE } from '../lib/avatarEye'
import { alignedOrigin, useCyberspace } from '../store/useCyberspace'
import { exitShip, useShip } from '../store/useShip'
import { walkDown } from '../store/useWalk'
import { walkInputOpen } from '../store/walkInput'
import { JUMP_SPEED } from '../store/walkGravity'
import { followCam } from './followCam'

/** How high over where you stand the course is laid, gibsons (the coordinator's brief: about 64 g above the local ground). */
export const COURSE_LIFT = 64

/** The course as laid in the world: its start's gibson and its two axes, by cyberspace axis. */
interface Laid { origin: Position; up: { axis: AxisName; dir: 1 | -1 }; fwd: { axis: AxisName; dir: 1 | -1 } }

const AXES: readonly AxisName[] = ['x', 'y', 'z']

export const track = {
  course: null as Course | null,
  index: null as CourseIndex | null,
  laid: null as Laid | null,
  /** Course space to render space, this frame, and back. */
  M: new Matrix4(),
  inv: new Matrix4(),
  valid: false,
  /** On the course now. */
  riding: false,
  rider: freshRider(),
  laps: freshLaps(),
  /** The ride's own clock, seconds: what laps are timed by. */
  clock: 0,
  /**
   * For the pictures only (scripts/track-course-shots.mjs): a camera of its own in course space, where it stands and
   * what it looks at, instead of the one behind you; and every piece held at one level. Null in play.
   */
  shot: null as { at: [number, number, number]; look: [number, number, number]; up?: [number, number, number]; level?: 'near' | 'mid' | 'far' } | null,
  /** For the pictures only: the ride paused where it is (the camera still follows it). */
  paused: false,
}

function course(): Course {
  if (!track.course) { track.course = meridianCourse(); track.index = new CourseIndex(track.course.placed); track.laps = freshLaps(loadBest(track.course.def.id)) }
  return track.course
}

/** Lay the course where you stand, once: the gate over you, the way you face (snapped to an axis across your up). */
function lay(): boolean {
  if (track.laid) return true
  const cs = useCyberspace.getState()
  if (!cs.walking || !cs.anchor) return false
  const up = upOf(walkDown())
  const f = walkFacing.valid ? walkFacing.forward : { x: 0, y: 0, z: -1 }
  let best: AxisName = up.axis === 'z' ? 'x' : 'z', bestV = -1
  for (const a of AXES) { if (a === up.axis) continue; const v = Math.abs(f[a]); if (v > bestV) { bestV = v; best = a } }
  const fwd = { axis: best, dir: (f[best] < 0 ? -1 : 1) as 1 | -1 }
  const c = course()
  // The start's bays over you: the gate's entry is the start's distance behind you.
  const origin: Position = { ...cs.anchor }
  origin[up.axis] += BigInt(COURSE_LIFT * up.dir)
  origin[fwd.axis] -= BigInt(Math.round(c.def.startS) * fwd.dir)
  track.laid = { origin, up, fwd }
  return true
}

const vUp = new Vector3(), vFwd = new Vector3(), vRight = new Vector3(), vBack = new Vector3(), vAt = new Vector3()

/** The course's place in render space this frame (track.M), or false while it is not laid. */
export function placeCourse(): boolean {
  track.valid = false
  if (!trackOn() || !lay() || !track.laid) return false
  const cs = useCyberspace.getState()
  const axes = cs.axes()
  const l = track.laid
  const u = renderDirection(axes, l.up.axis), f = renderDirection(axes, l.fwd.axis)
  vUp.set(u[0], u[1], u[2]).multiplyScalar(l.up.dir)
  vFwd.set(f[0], f[1], f[2]).multiplyScalar(l.fwd.dir)
  vRight.crossVectors(vFwd, vUp)
  vBack.copy(vFwd).negate()
  const at = itemCentre(l.origin, alignedOrigin(cs.anchor, cs.scaleExp), cs.scaleExp, axes)
  const k = 1 / 2 ** cs.scaleExp
  track.M.makeBasis(vRight, vUp, vBack).scale(vAt.set(k, k, k)).setPosition(at[0], at[1], at[2])
  track.inv.copy(track.M).invert()
  track.valid = true
  return true
}

// ---------------------------------------------------------------- getting on and off

function startRide(): void {
  const c = course()
  placeRider(c, track.rider, c.gate, c.def.startS)
  dropLap(track.laps)
  track.riding = true
  trackHold.on = true
  trackHold.speed = 0
  cam.fresh = true
}

function endRide(): void {
  if (!track.riding) return
  track.riding = false
  trackHold.on = false
  trackHold.speed = 0
  dropLap(track.laps)
}

if (typeof window !== 'undefined') {
  useShip.subscribe((s, prev) => {
    if (!trackOn() || s.seated === prev.seated) return
    if (s.seated?.ground && useCyberspace.getState().walking) { if (lay()) startRide() }
    else endRide()
  })
}

/** What a lap shows now: the running lap, the last and the best (seconds or null), whether the lane holds you. */
export function trackLapNow(): { riding: boolean; now: number | null; last: number | null; best: number | null; lane: number } {
  const l = track.laps
  return { riding: track.riding, now: l.startedAt === null ? null : Math.max(0, track.clock - l.startedAt), last: l.last, best: l.best, lane: track.rider.lane }
}

// ---------------------------------------------------------------- each frame

let fellBefore = false

function stepRide(dt: number): void {
  const c = course()
  const k = useShip.getState().seated
  const g = k?.ground
  if (!g || !track.index) return
  const open = walkInputOpen()
  const speed = track.rider.v
  // JUMP is the walk's own: the walker, held where it sat, leaps in place, and the bike leaps off the course.
  const jumped = walkFall.active && !fellBefore
  fellBefore = walkFall.active
  const events = stepRider(c, track.index, track.rider, dt, {
    target: open ? Math.max(0, Math.min(shipDrive.cruise, shipDrive.cap)) : 0,
    accel: Math.max(1, shipDrive.accel),
    decel: Math.max(1, shipDrive.decel),
    yawRate: steerRate(shipFlight.strafe, speed, g),
    push: shipFlight.strafe,
    laneOn: !!g.lane,
    laneStrength: g.lane?.strength ?? 1,
    jump: jumped && open ? JUMP_SPEED : 0,
  }, track.clock)
  track.clock += Math.max(0, Math.min(0.25, dt))
  for (const e of events) {
    if (e.kind === 'line') {
      if (e.line === 'start') {
        const done = crossStart(track.laps, e.at, c.checks.length, e.forward)
        if (done !== null && track.laps.best === done) saveBest(c.def.id, done)
      } else crossCheck(track.laps, c.checks.indexOf(e.piece), e.forward)
    }
    if (e.kind === 'lost') {
      // Nothing caught you: the standard failsafe takes you out of the bike, where you sat down.
      endRide()
      queueMicrotask(() => { if (useShip.getState().seated) exitShip() })
      return
    }
  }
  trackHold.speed = track.rider.v
}

// The camera behind you on the course, eased in time.
const cam = { fresh: true, up: new Vector3(0, 1, 0), fwd: new Vector3(0, 0, -1), savedPos: new Vector3(), savedQuat: new Quaternion(), saved: false }
const cEye = new Vector3(), cPos = new Vector3(), cLook = new Vector3(), cRight = new Vector3(), cUp = new Vector3(), basisM = new Matrix4(), rollQ = new Quaternion(), courseQ = new Quaternion(), localQ = new Quaternion()
const Z = new Vector3(0, 0, 1)
/** How the chase camera looks down on you, radians, and how quickly its up and its way follow yours, seconds. */
const CAM_DOWN = (11 * Math.PI) / 180
const UP_TAU = 0.22
const FWD_TAU = 0.07

/**
 * The ride's frame and the camera on the course: at the end of the rig's frame (scene/Scene.tsx), after followCam.
 * `dt` seconds. Does nothing off the course.
 */
export function trackFrame(camera: Camera, dt: number): void {
  if (!trackOn()) return
  if (!placeCourse() || !track.riding) return
  const cs = useCyberspace.getState()
  if (!cs.walking) return
  if (!track.paused) stepRide(dt)
  if (!track.riding) return
  const r = track.rider
  const kUp = cam.fresh ? 1 : 1 - Math.exp(-Math.max(0, dt) / UP_TAU)
  const kF = cam.fresh ? 1 : 1 - Math.exp(-Math.max(0, dt) / FWD_TAU)
  cam.fresh = false
  cam.up.lerp(vAt.set(r.up[0], r.up[1], r.up[2]), kUp).normalize()
  cam.fwd.lerp(vAt.set(r.fwd[0], r.fwd[1], r.fwd[2]), kF).normalize()
  const behind = followCam.applied ? followCam.distance * 2 ** cs.scaleExp : 0
  cEye.set(r.at[0], r.at[1], r.at[2]).addScaledVector(vAt.set(r.up[0], r.up[1], r.up[2]), MARKER_EYE)
  // Square the camera's frame: its way, then its up.
  cRight.crossVectors(cam.fwd, cam.up).normalize()
  cUp.crossVectors(cRight, cam.fwd).normalize()
  if (behind > 0.5) {
    cPos.copy(cEye).addScaledVector(cam.fwd, -behind * Math.cos(CAM_DOWN)).addScaledVector(cUp, behind * Math.sin(CAM_DOWN) + 0.4)
    cLook.copy(cEye).addScaledVector(cam.fwd, 6).sub(cPos).normalize()
  } else {
    cPos.copy(cEye)
    cLook.copy(cam.fwd)
  }
  if (track.shot) {
    cPos.set(...track.shot.at)
    cLook.set(...track.shot.look).sub(cPos).normalize()
    cUp.set(...(track.shot.up ?? [0, 1, 0]))
  }
  cRight.crossVectors(cLook, cUp).normalize()
  cUp.crossVectors(cRight, cLook).normalize()
  basisM.makeBasis(cRight, cUp, vAt.copy(cLook).negate())
  localQ.setFromRotationMatrix(basisM)
  // The lean's share in the camera's roll (lib/ships/ground/ride.ts camRoll).
  if (shipFlight.camRoll && !track.shot) localQ.multiply(rollQ.setFromAxisAngle(Z, -shipFlight.camRoll))
  // Into render space.
  if (!cam.saved) { cam.savedPos.copy(camera.position); cam.savedQuat.copy(camera.quaternion); cam.saved = true }
  track.M.decompose(vAt, courseQ, cRight)
  camera.position.copy(cPos).applyMatrix4(track.M)
  camera.quaternion.copy(courseQ).multiply(localQ)
  camera.updateMatrixWorld()
}

/** The camera as the rig left it, before the rig's next frame (scene/Scene.tsx, first thing). */
export function trackRestore(camera: Camera): void {
  if (!cam.saved) return
  camera.position.copy(cam.savedPos)
  camera.quaternion.copy(cam.savedQuat)
  camera.updateMatrixWorld()
  cam.saved = false
}

// ---------------------------------------------------------------- the bike on the course

const bP = new Vector3(), bUp = new Vector3(), bFwd = new Vector3(), bRight = new Vector3(), bBack = new Vector3(), bQ = new Quaternion(), bLean = new Quaternion()
const pw = new Matrix4(), pwInv = new Matrix4(), want = new Matrix4(), pScale = new Vector3(), pPos = new Vector3(), pQuat = new Quaternion()
let moved = false

/**
 * The bike you ride drawn on the course (scene/ships/ShipOutside.tsx, at the end of its frame): its pivot (the rider's
 * eye) on the course and the bike turned to it, rolled about its nose by `roll` (radians, as ShipOutside leans it). Off the course it puts the
 * pivot back as ShipOutside keeps it and says false.
 */
export function placeTrackBike(pivot: Object3D, bike: Object3D, eye: number, roll: number): boolean {
  if (!track.riding || !track.valid || !useCyberspace.getState().walking) {
    if (moved) { pivot.quaternion.identity(); pivot.scale.set(1, 1, 1); moved = false }
    return false
  }
  const r = track.rider
  track.M.decompose(pPos, courseQ, pScale)
  bP.set(r.at[0], r.at[1], r.at[2]).applyMatrix4(track.M)
  bUp.set(r.up[0], r.up[1], r.up[2]).applyQuaternion(courseQ).normalize()
  bFwd.set(r.fwd[0], r.fwd[1], r.fwd[2]).applyQuaternion(courseQ).normalize()
  bRight.crossVectors(bFwd, bUp).normalize()
  bFwd.crossVectors(bUp, bRight).normalize()
  bBack.copy(bFwd).negate()
  bQ.setFromRotationMatrix(basisM.makeBasis(bRight, bUp, bBack)).multiply(bLean.setFromAxisAngle(Z, roll))
  const parent = pivot.parent
  if (!parent) return false
  parent.updateWorldMatrix(true, false)
  pw.copy(parent.matrixWorld)
  pw.decompose(pPos, pQuat, pScale)
  bP.addScaledVector(bUp, eye * pScale.x)
  want.compose(bP, bQ, pScale)
  pwInv.copy(pw).invert()
  want.premultiply(pwInv)
  want.decompose(pivot.position, pivot.quaternion, pivot.scale)
  bike.quaternion.identity()
  moved = true
  return true
}
