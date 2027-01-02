/**
 * followCam.ts - the camera of VIEW behind you (store/followView.ts), put over WALK's own.
 *
 * The rig (scene/Scene.tsx Rig) works out WALK's first person as ever, every frame. Last thing in its frame `apply`
 * moves the camera from your eye to behind you, and before the next frame `restore` puts the eye's camera back, as a
 * gravity well's roll is (scene/wellRoll.ts). So the look, the walk, the facing the keys go by (`head`) and the walls
 * never see this camera: what you do and what is published are first person's to the bit.
 *
 * - **Behind and a little above**, looking where you look. Turns and starts are caught up with over a short lag, worked
 *   out from how fast you turn and go, not per frame, so 20 frames a second lag exactly as far as 60 do.
 * - **Never through what is behind you**: `free` says how far back is open, and the camera comes in at once and goes
 *   back out slowly.
 * - **On foot it stays third person** (owner, 2026-12-21): never nearer than just past your avatar. With less room than
 *   that, the near plane (`near`) comes out to just behind your back, so whatever stands between the camera and you is
 *   cut away, block and shard alike. `slidesIn` (a ship) goes to your eye instead, and comes back out when there is room.
 *
 * Every number is lib/followSettings.ts's. Render space throughout; nothing is allocated in a frame.
 */

import { Quaternion, Vector3, type Camera } from 'three'
import { CAMERA_NEAR } from './camera'
import { followLook } from '../lib/followLook'
import { surveyCam } from './surveyCamState'
import {
  FOLLOW_DISTANCE, FOLLOW_DISTANCE_PER_CELL, FOLLOW_DUCK_S, FOLLOW_MOVE_LAG_MAX, FOLLOW_MOVE_LAG_S, FOLLOW_NEAREST, FOLLOW_OPEN_MS, FOLLOW_OUT_S,
  FOLLOW_RISE, FOLLOW_ROOM, FOLLOW_TILT_DEG, FOLLOW_TURN_LAG_MAX_DEG, FOLLOW_TURN_LAG_S,
} from '../lib/followSettings'

const RAD = Math.PI / 180
const X = new Vector3(1, 0, 0)
const Y = new Vector3(0, 1, 0)
const Z_AXIS = new Vector3(0, 0, 1)

/** What one frame needs to know. */
export interface FollowFrame {
  /** Whether VIEW is behind you; false eases back into your eye. */
  on: boolean
  dt: number
  /** How far the render frame moved since the last frame, or null when there is no path (a cut, a zoom): no lag across it. */
  shift: readonly number[] | null
  /** Up for you, render space, unit. */
  up: Vector3
  /** How far what is drawn of you reaches from its middle, in cells (0.5: the icosahedron). */
  body: number
  /** The wheel's share of the distance (store/followView.ts followZoom). */
  zoom: number
  /** A ship: with no room behind, the camera slides to your eye instead of cutting through. */
  slidesIn: boolean
  /** How far from `from` along the unit `dir` is open, up to `length`. */
  free: (from: Vector3, dir: Vector3, length: number, right: Vector3, up: Vector3) => number
  /**
   * The rear view (lib/ships/rearView.ts), eased, 0 to 1: the arm turned about the pilot's up by half a turn times it, so
   * at 1 the camera stands in front of the ship looking back past it. Left out, 0. The turn is the arm's own, so its
   * cast (`free`) keeps it out of walls all the way round, and the look and the keys never see it (`head`).
   */
  swing?: number
  /**
   * How far the camera rolls about its own forward, radians, positive to the right: a ground vehicle's share of its lean
   * into a turn (lib/ships/ground/ride.ts camRoll; owner, 2026-12-29: "roll the camera like a third"). Left out, 0.
   */
  roll?: number
  /**
   * How far over your eye the point the camera looks at is, in cells, in place of FOLLOW_RISE: a ground vehicle's chase
   * camera (lib/ships/ground/ride.ts chase) stands higher so the road shows over it. Left out, FOLLOW_RISE.
   */
  rise?: number
  /**
   * How far over level the camera looks, radians, from your up, in place of the look's pitch tipped FOLLOW_TILT_DEG
   * further down: a ground vehicle's chase camera looks level, the horizon and the road's vanishing point at the middle
   * of the screen whatever the seat's look is pitched to (owner, 2026-12-30). Left out, VIEW's own.
   */
  level?: number
  /**
   * How far down the camera looks on top of where you look, degrees, in place of FOLLOW_TILT_DEG: a tall ship's
   * (lib/ships/outside.ts ShipOutsideLook tilt: TRIARCH is seen from over its top engine pod). Left out, VIEW's own.
   */
  tilt?: number
  /** The nearest the camera may come, cells from your eye, in place of the body's reach plus FOLLOW_NEAREST: a ground vehicle's chase camera comes in closer (lib/ships/ground/ride.ts chase nearest). */
  nearest?: number
  /**
   * Between the seat and behind over `ms`, eased in and out, the camera lifted `arc` cells over the straight way at its
   * middle, along your up: up and over the tail, never through the canopy or the seat (a ground vehicle's chase.glide;
   * owner, 2026-12-31: "the transition between first and third person is not smooth"). Left out, FOLLOW_OPEN_MS and
   * the straight way.
   */
  glide?: { ms: number; arc: number }
}

/** The share of a lag left after `dt`, and how much a steady move of `d` in that time adds to it: exact for any dt. */
export function lagStep(lag: number, d: number, dt: number, tau: number): number {
  if (!(tau > 0)) return 0
  if (!(dt > 0)) return lag + d
  const a = Math.exp(-dt / tau)
  return lag * a + d * (tau / dt) * (1 - a)
}

const smooth01 = (t: number): number => t * t * (3 - 2 * t)
const clamp = (v: number, lo: number, hi: number): number => Math.min(hi, Math.max(lo, v))

export class FollowCam {
  /** The camera is drawn away from your eye this frame. */
  applied = false
  /** Your eye's own camera as of the last frame drawn, while applied: what the keys go by. */
  readonly head = new Quaternion()
  headValid = false
  /** Where you look this frame, while applied: a ship's nose (scene/ships/ShipOutside.tsx). */
  get pilot(): Quaternion { return this.keptQuat }
  /** Your eye now, render space, while applied. */
  readonly eye = new Vector3()
  /** Up for you, render space, as of the last frame applied: what a ground vehicle seen from outside stands on. */
  readonly up = new Vector3(0, 1, 0)
  /** How far behind you the camera is drawn, in cells: 0 at your eye. */
  distance = 0
  /** The near plane this frame asks for. */
  near = CAMERA_NEAR
  /** How far along the way from your eye to behind you the camera is, eased, 0 to 1: what fades with it reads this. */
  share = 0
  /** How far the glide lifts the camera over the straight way this frame, cells (and `arm`, the arm's whole length). */
  lift = 0
  /** How far the camera is drawn from your eye, cells, the lift and all. */
  offset = 0

  private readonly keptQuat = new Quaternion()
  private open = 0
  /** The arm's whole length behind you this frame, cells. */
  arm = 0
  private started = false
  private squeezed = false
  /** How much of its height the camera has given up, 0 to 1. */
  private duck = 0
  private lagYaw = 0
  private lagPitch = 0
  /** How far a drag has turned the camera about you mid-ride or mid-jump (lib/followLook.ts), and how much of it is left after. */
  private lookYaw = 0
  private lookPitch = 0
  /** The last cast's rise over your eye (place), to stand there again without casting. */
  private rise = 0
  private readonly lag = new Vector3()
  private readonly wasEye = new Vector3()
  private readonly wasRight = new Vector3()
  private wasPitch = 0
  /** On its way from a camera of its own (RECALL's) and not along the arm: that camera from your eye, how far along it is
   * (0 to 1), and whether the way is out behind you or, VIEW pressed meanwhile, into your eye. */
  private from = false
  private readonly fromPos = new Vector3()
  private readonly fromQuat = new Quaternion()
  private glide = 0
  private outward = true
  /** The camera as drawn last on that way, from your eye. */
  private readonly shownPos = new Vector3()
  private readonly shownQuat = new Quaternion()

  private readonly right = new Vector3()
  private readonly fwd = new Vector3()
  private readonly v = new Vector3()
  private readonly pivot = new Vector3()
  private readonly back = new Vector3()
  private readonly q = new Quaternion()
  private readonly turn = new Quaternion()

  /** First thing in the rig's frame: your eye's camera back where the rig left it. */
  restore(camera: Camera): void {
    this.headValid = this.applied
    if (!this.applied) return
    this.head.copy(this.keptQuat)
    camera.position.copy(this.eye)
    camera.quaternion.copy(this.keptQuat)
    this.applied = false
  }

  /** RECALL: come back behind you from a camera at `pos` (from your eye) turned `quat`, or be there at once (null). */
  recall(pos: Vector3 | null, quat?: Quaternion): void {
    this.reset()
    if (!pos || !quat) { this.open = 1; return }
    this.from = this.outward = true
    this.glide = 0
    this.shownPos.copy(this.fromPos.copy(pos))
    this.shownQuat.copy(this.fromQuat.copy(quat))
  }

  /** At your eye, nothing kept. */
  reset(): void {
    this.open = 0
    this.started = false
    this.squeezed = false
    this.duck = 0
    this.lookYaw = this.lookPitch = 0
    this.from = false
    this.distance = 0
    this.share = this.lift = this.offset = 0
    this.near = CAMERA_NEAR
  }

  /** The camera's turn (`q`), the point it looks at (`pivot`) and its arm's way (`back`), ducked by `duck`; returns how
   * long the arm may be. `rise` and `room` from an earlier cast at the same `duck` this frame: stood there again, nothing cast. */
  private place(f: FollowFrame, lookPitch: number, duck: number, want: number, rise = NaN, room = NaN): number {
    // The rear view's half turn about the pilot's up (FollowFrame swing): the look's pitch as the swung camera sees it,
    // so its tilt down never takes it past straight down.
    const swing = Math.PI * clamp(f.swing ?? 0, 0, 1)
    const seen = swing > 0 ? Math.asin(clamp(Math.sin(clamp(lookPitch, -Math.PI / 2, Math.PI / 2)) * Math.cos(swing), -1, 1)) : lookPitch
    const tilt = f.level !== undefined && swing === 0 ? seen - f.level : Math.min((f.tilt ?? FOLLOW_TILT_DEG) * RAD * (1 - duck) * Math.cos(clamp(seen, -Math.PI / 2, Math.PI / 2)), Math.max(0, seen + Math.PI / 2 - 0.05))
    // The turn's lag about your own up (the look's), so it swings the camera out to the side at any pitch and never
    // rolls the picture about your nose; a drag looking round you turns it about up, as a free camera turns. The rear
    // view's turn comes after the lags, so they still lag behind the ship as it turns, and before the tilt, so the
    // camera in front still looks a little down onto it.
    if (swing > 0) this.q.copy(this.keptQuat).multiply(this.turn.setFromAxisAngle(Y, -this.lagYaw)).multiply(this.turn.setFromAxisAngle(X, -this.lagPitch)).multiply(this.turn.setFromAxisAngle(Y, -swing)).multiply(this.turn.setFromAxisAngle(X, -tilt - this.lookPitch))
    else this.q.copy(this.keptQuat).multiply(this.turn.setFromAxisAngle(Y, -this.lagYaw)).multiply(this.turn.setFromAxisAngle(X, -this.lagPitch - tilt - this.lookPitch))
    this.q.premultiply(this.turn.setFromAxisAngle(f.up, -this.lookYaw)).normalize()
    this.back.set(0, 0, 1).applyQuaternion(this.q)
    this.right.set(1, 0, 0).applyQuaternion(this.q)
    this.v.set(0, 1, 0).applyQuaternion(this.q)
    // The point it looks at, a little over your eye and never through a ceiling, then the arm back from it.
    const up = (f.rise ?? FOLLOW_RISE) * (1 - duck)
    this.rise = room === room ? rise : up > 0 ? clamp(f.free(this.eye, f.up, up + FOLLOW_ROOM, this.right, this.back) - FOLLOW_ROOM, 0, up) : 0
    this.pivot.copy(this.eye).addScaledVector(f.up, this.rise).sub(this.lag)
    return room === room ? room : f.free(this.pivot, this.back, want + FOLLOW_ROOM, this.right, this.v) - FOLLOW_ROOM
  }

  /** A drag that waits for you to land turns the camera about you, up and down no further than straight; done, it swings back behind you. */
  private lookRound(f: FollowFrame, lookPitch: number): void {
    if (followLook.asked) {
      const most = Math.PI / 2 - 0.05 - (f.tilt ?? FOLLOW_TILT_DEG) * RAD
      followLook.pitch = clamp(followLook.pitch, lookPitch - most, lookPitch + most)
      this.lookYaw = followLook.yaw
      this.lookPitch = followLook.pitch
    } else if (this.lookYaw !== 0 || this.lookPitch !== 0) {
      const left = Math.exp(-f.dt / FOLLOW_TURN_LAG_S)
      this.lookYaw = Math.atan2(Math.sin(this.lookYaw), Math.cos(this.lookYaw)) * left
      this.lookPitch *= left
      if (Math.abs(this.lookYaw) + Math.abs(this.lookPitch) < 1e-4) this.lookYaw = this.lookPitch = 0
    }
  }

  /** Last thing in the rig's frame. The camera is your eye's; it leaves behind you. */
  apply(camera: Camera, f: FollowFrame): void {
    this.near = CAMERA_NEAR
    // Your eye and its way, every frame, from the seat too: where a ground vehicle seen from outside points, and its
    // trail is laid from, whichever view (scene/ships/ShipOutside.tsx).
    this.eye.copy(camera.position)
    this.keptQuat.copy(camera.quaternion)
    this.up.copy(f.up)
    if (!f.on && this.open === 0 && !this.from) { if (this.started) this.reset(); return }
    this.right.set(1, 0, 0).applyQuaternion(camera.quaternion)
    this.fwd.set(0, 0, -1).applyQuaternion(camera.quaternion)
    const pitch = Math.asin(clamp(this.fwd.dot(f.up), -1, 1))
    const first = !this.started
    if (first || f.shift === null) { this.lagYaw = this.lagPitch = 0; this.lag.set(0, 0, 0) } else {
      // How far you turned about your up since the last frame, read off your right, which is square to it at any pitch;
      // only its share about your own up lags (cos pitch): looking straight down or up, a turn about up is a spin about
      // your nose, and the camera turns with it at once, so you are never seen rolled (owner, 2026-12-25).
      const yaw = Math.atan2(this.v.crossVectors(this.wasRight, this.right).dot(f.up), this.wasRight.dot(this.right)) * Math.cos(pitch)
      const max = FOLLOW_TURN_LAG_MAX_DEG * RAD
      this.lagYaw = clamp(lagStep(this.lagYaw, yaw, f.dt, FOLLOW_TURN_LAG_S), -max, max)
      this.lagPitch = clamp(lagStep(this.lagPitch, pitch - this.wasPitch, f.dt, FOLLOW_TURN_LAG_S), -max, max)
      this.lag.set(
        lagStep(this.lag.x, this.eye.x - this.wasEye.x - f.shift[0], f.dt, FOLLOW_MOVE_LAG_S),
        lagStep(this.lag.y, this.eye.y - this.wasEye.y - f.shift[1], f.dt, FOLLOW_MOVE_LAG_S),
        lagStep(this.lag.z, this.eye.z - this.wasEye.z - f.shift[2], f.dt, FOLLOW_MOVE_LAG_S),
      ).clampLength(0, FOLLOW_MOVE_LAG_MAX)
    }
    this.started = true
    this.wasEye.copy(this.eye)
    this.wasRight.copy(this.right)
    this.wasPitch = pitch

    // Where it looks: where you look, less the lag, and a little further down (never past straight down) from a point a
    // little over your eye, both less while a roof is close (`duck`).
    const nearest = f.nearest ?? f.body + FOLLOW_NEAREST
    const want = Math.max(nearest, (FOLLOW_DISTANCE + FOLLOW_DISTANCE_PER_CELL * Math.max(0, f.body - 0.5)) * f.zoom)
    const lookPitch = pitch - this.lagPitch
    this.lookRound(f, lookPitch)
    let room = this.place(f, lookPitch, 0, want)
    const high = room, rise = this.rise
    let flat = NaN
    if (room < want) {
      // Straight behind you may be open where behind and above is not: a tunnel you look along.
      flat = this.place(f, lookPitch, 1, want)
      this.duck += ((flat > room + 0.5 ? 1 : 0) - this.duck) * (first ? 1 : 1 - Math.exp(-f.dt / FOLLOW_DUCK_S))
    } else this.duck *= first ? 0 : Math.exp(-f.dt / FOLLOW_DUCK_S)
    // All but there is there: a quarter of a second's ease would otherwise cast for ever after.
    if (this.duck < 0.002) this.duck = 0; else if (this.duck > 0.998) this.duck = 1
    // Asked already at this height: stood there, not asked again.
    room = this.duck === 0 ? this.place(f, lookPitch, 0, want, rise, high) : this.duck === 1 && flat === flat ? this.place(f, lookPitch, 1, want, 0, flat) : this.place(f, lookPitch, this.duck, want)
    let goal = Math.min(want, room)
    const tight = goal < nearest
    // Out again with some room to spare, but never more than is asked for: zoomed in close, that is all the room there will be.
    if (f.slidesIn) this.squeezed = this.squeezed ? goal < Math.min(want, nearest * 1.35) : tight
    else { this.squeezed = false; if (tight) goal = nearest }
    goal = Math.max(goal, 0)
    // In at once, out slowly.
    this.arm = first || goal < this.arm ? goal : this.arm + (goal - this.arm) * (1 - Math.exp(-f.dt / FOLLOW_OUT_S))

    const to = f.on && !this.squeezed ? 1 : 0
    const step = (f.dt * 1000) / (f.glide?.ms ?? FOLLOW_OPEN_MS)
    if (this.from) {
      // Turned round on the way (VIEW pressed during RECALL's glide): on from the camera as drawn, never from where the
      // glide had begun.
      if (this.outward !== (to === 1)) { this.outward = to === 1; this.glide = 0; this.fromPos.copy(this.shownPos); this.fromQuat.copy(this.shownQuat) }
      this.glide = Math.min(1, this.glide + step)
      if (this.glide >= 1) { this.from = false; this.open = to }
    } else this.open = to === 1 ? Math.min(1, this.open + step) : Math.max(0, this.open - step)
    const s = smooth01(this.from ? this.glide : this.open)
    this.distance = this.arm * s
    this.share = s
    // Lifted over the straight way, most a little before its middle: it leaves the eye rising steeply (s to the 0.75,
    // still eased from rest), so up over the canopy's crown and the tail at once, and comes down onto the end as it slows.
    this.lift = this.from ? 0 : (f.glide?.arc ?? 0) * Math.sin(Math.PI * s ** 0.75)
    if (s === 0 && !this.from) { this.distance = 0; this.share = this.lift = this.offset = 0; if (!f.on) this.reset(); return }

    this.applied = true
    // From your eye, or on RECALL from where the free camera was, to behind you.
    this.pivot.addScaledVector(this.back, this.arm)
    if (this.from) {
      camera.position.copy(this.eye).add(this.fromPos).lerp(this.outward ? this.pivot : this.eye, s)
      camera.quaternion.copy(this.fromQuat).slerp(this.outward ? this.q : this.keptQuat, s)
      this.shownPos.copy(camera.position).sub(this.eye)
      this.shownQuat.copy(camera.quaternion)
      this.distance = this.shownPos.length()
    } else {
      camera.position.copy(this.eye).lerp(this.pivot, s)
      if (this.lift) camera.position.addScaledVector(f.up, this.lift)
      // The shortest turn between the eye's and the camera's behind, both worked out from the eye this frame: on a loop
      // or upside down in a tube the way between stays the bike's, never swung round the world.
      camera.quaternion.copy(this.keptQuat).slerp(this.q, s)
    }
    this.offset = camera.position.distanceTo(this.eye)
    // A ground vehicle's lean, a share of it, about the camera's own forward (FollowFrame roll).
    if (f.roll) camera.quaternion.multiply(this.turn.setFromAxisAngle(Z_AXIS, -f.roll * s))
    // No room even for the nearest: what stands between it and your back is not drawn.
    if (tight && !f.slidesIn) this.near = Math.max(CAMERA_NEAR, this.distance - f.body - 0.1)
    camera.updateMatrixWorld()
  }
}

/**
 * The free camera glides away from where the one behind you stood, over FOLLOW_OPEN_MS, where the orbit cannot simply
 * begin there: near a gravity well, whose turn of the picture (scene/wellRoll.ts) ends with the walk. Display only, put
 * over the rig's own camera and taken off again as followCam is.
 */
export class FreeGlide {
  private left = 0
  private readonly fromPos = new Vector3()
  private readonly fromQuat = new Quaternion()
  private readonly keptPos = new Vector3()
  private readonly keptQuat = new Quaternion()
  private readonly shownPos = new Vector3()
  private applied = false

  /** From the camera as it was drawn: `pos` from the point the view stands on, turned `quat`. */
  begin(pos: Vector3, quat: Quaternion): void {
    this.fromPos.copy(pos)
    this.fromQuat.copy(quat)
    this.left = 1
  }

  end(): void { this.left = 0 }

  /** First thing in the rig's frame. A hand that took the camera meanwhile keeps it, from where it was drawn. */
  restore(camera: Camera): void {
    if (!this.applied) return
    this.applied = false
    if (!camera.position.equals(this.shownPos)) { this.left = 0; return }
    camera.position.copy(this.keptPos)
    camera.quaternion.copy(this.keptQuat)
  }

  /** Last thing in the rig's frame; `at` is the point the view stands on. */
  apply(camera: Camera, at: Vector3, dt: number): void {
    if (this.left <= 0) return
    this.left -= (dt * 1000) / FOLLOW_OPEN_MS
    if (this.left <= 0) return
    this.keptPos.copy(camera.position)
    this.keptQuat.copy(camera.quaternion)
    const s = smooth01(1 - this.left)
    this.shownPos.copy(at).add(this.fromPos).lerp(this.keptPos, s)
    camera.position.copy(this.shownPos)
    camera.quaternion.copy(this.fromQuat).slerp(this.keptQuat, s)
    camera.updateMatrixWorld()
    this.applied = true
  }
}

/** The one there is. */
export const followCam = new FollowCam()

/** Your eye, render space: the camera's own place unless VIEW is behind you, or the Region Marker's size survey has it (surveyCam.ts). */
export function eyePoint(camera: Camera): Vector3 {
  if (surveyCam.applied) return surveyCam.eye
  return followCam.applied ? followCam.eye : camera.position
}
