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
 * - **On foot it stays third person** (owner, 2026-12-21): with less room behind you than just past your avatar, it
 *   climbs over you or goes round your shoulder by the least turn that is clear (`findClear`), and comes back by itself.
 *   Walled in with nothing clear, the near plane (`near`) comes out to just behind your back, so whatever stands between
 *   the camera and you is cut away, block and shard alike. `slidesIn` (a ship) goes to your eye instead, and comes back
 *   out when there is room.
 *
 * Every number is lib/followSettings.ts's. Render space throughout; nothing is allocated in a frame.
 */

import { Quaternion, Vector3, type Camera } from 'three'
import { CAMERA_NEAR } from './camera'
import { followLook } from '../lib/followLook'
import {
  FOLLOW_AIM_DEG, FOLLOW_CLEAR_KEEP_DEG, FOLLOW_CLEAR_S, FOLLOW_CLEAR_STEP_DEG, FOLLOW_CLOSER, FOLLOW_SWING_MAX_DEG,
  FOLLOW_DISTANCE, FOLLOW_DISTANCE_PER_CELL, FOLLOW_DUCK_S, FOLLOW_MOVE_LAG_MAX, FOLLOW_MOVE_LAG_S, FOLLOW_NEAREST, FOLLOW_OPEN_MS, FOLLOW_OUT_S,
  FOLLOW_RISE, FOLLOW_ROOM, FOLLOW_TILT_DEG, FOLLOW_TURN_LAG_MAX_DEG, FOLLOW_TURN_LAG_S,
} from '../lib/followSettings'

const RAD = Math.PI / 180
const X = new Vector3(1, 0, 0)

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
/** `v` on its way to `to`: by `turned` of it at once (you turned, and the camera stays put meanwhile), the share `k` of the rest. */
const toward = (v: number, to: number, turned: number, k: number): number => {
  const at = v + clamp(turned, Math.min(0, to - v), Math.max(0, to - v))
  return Math.abs(to - at) < 1e-4 ? to : at + (to - at) * k
}

export class FollowCam {
  /** The camera is drawn away from your eye this frame. */
  applied = false
  /** Your eye's own camera as of the last frame drawn, while applied: what the keys go by. */
  readonly head = new Quaternion()
  headValid = false
  /** Your eye now, render space, while applied. */
  readonly eye = new Vector3()
  /** How far behind you the camera is drawn, in cells: 0 at your eye. */
  distance = 0
  /** The near plane this frame asks for. */
  near = CAMERA_NEAR

  private readonly keptQuat = new Quaternion()
  private open = 0
  private arm = 0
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
  /** How far the camera has climbed over you and gone round your shoulder for want of room behind you, radians; where to. */
  private climb = 0
  private swing = 0
  private climbTo = 0
  private swingTo = 0
  private wasLook = 0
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
    this.climb = this.swing = this.climbTo = this.swingTo = 0
    this.lookYaw = this.lookPitch = 0
    this.from = false
    this.distance = 0
    this.near = CAMERA_NEAR
  }

  /** The camera's turn (`q`), the point it looks at (`pivot`) and its arm's way (`back`), ducked by `duck`; returns how
   * long the arm may be. `rise` and `room` from an earlier cast at the same `duck` this frame: stood there again, nothing cast.
   * `climb` and `swing` turn the arm up over you, never past straight down, and round you. */
  private place(f: FollowFrame, lookPitch: number, duck: number, want: number, rise = NaN, room = NaN, climb = 0, swing = 0): number {
    const tilt = Math.min(FOLLOW_TILT_DEG * RAD * (1 - duck) * Math.cos(clamp(lookPitch, -Math.PI / 2, Math.PI / 2)), Math.max(0, lookPitch + Math.PI / 2 - 0.05))
    this.q.copy(this.keptQuat).multiply(this.turn.setFromAxisAngle(X, -this.lagPitch - tilt - this.lookPitch - clamp(climb, 0, Math.max(0, lookPitch - tilt - this.lookPitch + Math.PI / 2 - 0.05))))
    this.q.premultiply(this.turn.setFromAxisAngle(f.up, -this.lagYaw - this.lookYaw - swing)).normalize()
    this.back.set(0, 0, 1).applyQuaternion(this.q)
    this.right.set(1, 0, 0).applyQuaternion(this.q)
    this.v.set(0, 1, 0).applyQuaternion(this.q)
    // The point it looks at, a little over your eye and never through a ceiling, then the arm back from it.
    const up = FOLLOW_RISE * (1 - duck)
    this.rise = rise === rise ? rise : up > 0 ? clamp(f.free(this.eye, f.up, up + FOLLOW_ROOM, this.right, this.back) - FOLLOW_ROOM, 0, up) : 0
    this.pivot.copy(this.eye).addScaledVector(f.up, this.rise).sub(this.lag)
    return room === room ? room : f.free(this.pivot, this.back, want + FOLLOW_ROOM, this.right, this.v) - FOLLOW_ROOM
  }

  /**
   * The least turn of the arm that leaves `nearest` clear (asked for all of `want`, as the arm itself is), into climbTo
   * and swingTo: up over you, or round either shoulder with the arm brought level. Failing that the turn with the most
   * room, if that is little less. False: walled in.
   */
  private findClear(f: FollowFrame, lookPitch: number, nearest: number, want: number): boolean {
    const was = this.swingTo > 0 ? 1 : this.swingTo < 0 ? 2 : 0
    const level = Math.max(0, lookPitch - this.lookPitch)
    const step = FOLLOW_CLEAR_STEP_DEG * RAD, rise = this.rise
    let least = Infinity, most = nearest - FOLLOW_CLOSER, found = false
    let climbTo = 0, swingTo = 0
    for (let way = 0; way < 3; way++) {
      // What a way costs besides its own turn: the climb it begins with, and changing to it.
      const keep = (way === was ? 0 : FOLLOW_CLEAR_KEEP_DEG * RAD) + (way === 0 ? 0 : level)
      const max = way === 0 ? lookPitch - this.lookPitch + Math.PI / 2 : FOLLOW_SWING_MAX_DEG * RAD
      for (let a = step; a < max + step && a - step + keep < least; a += step) {
        let hi = Math.min(a, max), lo = a - step
        const room = this.turned(f, lookPitch, want, rise, way, hi, level)
        if (room < nearest) {
          if (least === Infinity && room > most) { most = room; found = true; climbTo = way === 0 ? hi : level; swingTo = way === 0 ? 0 : way === 1 ? hi : -hi }
          continue
        }
        for (let n = 0; n < 6; n++) {
          const mid = (lo + hi) / 2
          if (this.turned(f, lookPitch, want, rise, way, mid, level) < nearest) lo = mid; else hi = mid
        }
        if (hi + keep < least) { least = hi + keep; found = true; climbTo = way === 0 ? hi : level; swingTo = way === 0 ? 0 : way === 1 ? hi : -hi }
        break
      }
    }
    this.climbTo = climbTo; this.swingTo = swingTo
    return found
  }

  private turned(f: FollowFrame, lookPitch: number, want: number, rise: number, way: number, by: number, level: number): number {
    // Asked a hair farther than needed: the room comes back less what is kept, and must not fall short by a rounding.
    return this.place(f, lookPitch, this.duck, want + 0.01, rise, NaN, way === 0 ? by : level, way === 0 ? 0 : way === 1 ? by : -by)
  }

  /** A drag that waits for you to land turns the camera about you, up and down no further than straight; done, it swings back behind you. */
  private lookRound(f: FollowFrame, lookPitch: number): void {
    if (followLook.asked) {
      const most = Math.PI / 2 - 0.05 - FOLLOW_TILT_DEG * RAD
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
    if (!f.on && this.open === 0 && !this.from) { if (this.started) this.reset(); return }
    this.eye.copy(camera.position)
    this.keptQuat.copy(camera.quaternion)
    this.right.set(1, 0, 0).applyQuaternion(camera.quaternion)
    this.fwd.set(0, 0, -1).applyQuaternion(camera.quaternion)
    const pitch = Math.asin(clamp(this.fwd.dot(f.up), -1, 1))
    const first = !this.started
    let turnedBy = 0
    if (first || f.shift === null) { this.lagYaw = this.lagPitch = 0; this.lag.set(0, 0, 0) } else {
      // How far you turned about your up since the last frame, read off your right, which is square to it at any pitch.
      const yaw = Math.atan2(this.v.crossVectors(this.wasRight, this.right).dot(f.up), this.wasRight.dot(this.right))
      turnedBy = yaw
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
    const nearest = f.body + FOLLOW_NEAREST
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
    let cut = false
    if (!f.slidesIn) {
      const short = Math.min(want, room) < nearest
      const straightRise = this.rise, straight = room
      if (!short || flat >= nearest) this.climbTo = this.swingTo = 0
      else cut = !this.findClear(f, lookPitch, nearest, want)
      const k = first ? 1 : 1 - Math.exp(-f.dt / FOLLOW_CLEAR_S)
      this.climb = toward(this.climb, this.climbTo, lookPitch - this.wasLook, k)
      this.swing = toward(this.swing, this.swingTo, turnedBy, k)
      if (this.climb !== 0 || this.swing !== 0) room = this.place(f, lookPitch, this.duck, want, NaN, NaN, this.climb, this.swing)
      else if (short) this.place(f, lookPitch, this.duck, want, straightRise, straight)
    }
    this.wasLook = lookPitch
    let goal = Math.min(want, room)
    const tight = goal < nearest
    if (f.slidesIn) this.squeezed = this.squeezed ? goal < nearest * 1.35 : tight
    else { this.squeezed = false; if (tight) goal = nearest }
    goal = Math.max(goal, 0)
    // On its way to where it is clear: nearer than the nearest meanwhile, never through anything.
    if (tight && !f.slidesIn && !cut) goal = Math.max(0, room)
    // In at once, out slowly.
    this.arm = first || goal < this.arm ? goal : this.arm + (goal - this.arm) * (1 - Math.exp(-f.dt / FOLLOW_OUT_S))

    const to = f.on && !this.squeezed ? 1 : 0
    const step = (f.dt * 1000) / FOLLOW_OPEN_MS
    if (this.from) {
      // Turned round on the way (VIEW pressed during RECALL's glide): on from the camera as drawn, never from where the
      // glide had begun.
      if (this.outward !== (to === 1)) { this.outward = to === 1; this.glide = 0; this.fromPos.copy(this.shownPos); this.fromQuat.copy(this.shownQuat) }
      this.glide = Math.min(1, this.glide + step)
      if (this.glide >= 1) { this.from = false; this.open = to }
    } else this.open = to === 1 ? Math.min(1, this.open + step) : Math.max(0, this.open - step)
    const s = smooth01(this.from ? this.glide : this.open)
    this.distance = this.arm * s
    if (s === 0 && !this.from) { this.distance = 0; if (!f.on) this.reset(); return }

    this.applied = true
    // From your eye, or on RECALL from where the free camera was, to behind you.
    this.pivot.addScaledVector(this.back, this.arm)
    // Having climbed, it looks on up over you, as far as leaves you in the picture.
    if (this.climb > 0) this.q.multiply(this.turn.setFromAxisAngle(X, Math.min(this.climb, FOLLOW_AIM_DEG * RAD)))
    if (this.from) {
      camera.position.copy(this.eye).add(this.fromPos).lerp(this.outward ? this.pivot : this.eye, s)
      camera.quaternion.copy(this.fromQuat).slerp(this.outward ? this.q : this.keptQuat, s)
      this.shownPos.copy(camera.position).sub(this.eye)
      this.shownQuat.copy(camera.quaternion)
      this.distance = this.shownPos.length()
    } else {
      camera.position.copy(this.eye).lerp(this.pivot, s)
      camera.quaternion.copy(this.keptQuat).slerp(this.q, s)
    }
    // No room even for the nearest: what stands between it and your back is not drawn.
    if (cut) this.near = Math.max(CAMERA_NEAR, this.distance - f.body - 0.1)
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

/** Your eye, render space: the camera's own place unless VIEW is behind you. */
export function eyePoint(camera: Camera): Vector3 {
  return followCam.applied ? followCam.eye : camera.position
}
