/**
 * shipRoll.ts - the view swings with a ship a gravity well turns (owner, RULED 2026-12-22; store/shipWells.ts).
 *
 * The rig (scene/Scene.tsx Rig) keeps your look upright: a heading and a pitch, never straight up or down. A well may
 * swing the nose any way, over the top too, so the turn is made on the camera as it stands, roll and all, and split:
 * the look takes all an upright camera can hold, and `turn` holds the rest, put on at the end of the rig's frame and
 * taken off before the next, as a walker's roll near a well is (scene/wellRoll.ts). Past a well level with you `turn`
 * is nothing, and this is a plain turn of the head.
 *
 * What is left of a roll eases out about the NOSE, gently and mostly once the well has let go, so levelling never
 * turns the ship: the way it was thrown is the way it goes.
 *
 * Display and look only. Nothing allocated in a frame.
 */

import { Matrix4, Quaternion, Vector3, type Camera } from 'three'
import type { ViewAxes } from '../lib/space'

/** How fast a roll eases out: the share of it a second, and the fastest, radians a second. */
const LEVEL_RATE = 1.6
const LEVEL_MAX = (50 * Math.PI) / 180
/** A well turning the ship this fast, radians a second, stops the levelling. */
const LEVEL_UNDER = 0.35
/** On foot, or away from the controls, nothing holds the roll. */
const LEVEL_OUT = 5
/** An upright look holds a nose this near straight up or down, no nearer (its cosine). */
const POLE = 0.985

const Y = new Vector3(0, 1, 0)

export class ShipRoll {
  private readonly turn = new Quaternion()
  private rolling = false
  private readonly kept = { applied: false, pos: new Vector3(), quat: new Quaternion() }
  private readonly q = new Quaternion()
  private readonly world = new Quaternion()
  private readonly m = new Matrix4()
  private readonly nose = new Vector3()
  private readonly up = new Vector3()
  private readonly level = new Vector3()
  private readonly v = new Vector3()
  private swing = 0

  /** Whether the camera holds a roll of the ship's. */
  get held(): boolean { return this.rolling }

  /** First in the rig's frame: the rig's own camera back. */
  restore(camera: Camera): void {
    if (!this.kept.applied) return
    camera.position.copy(this.kept.pos)
    camera.quaternion.copy(this.kept.quat)
    this.kept.applied = false
  }

  /** The upright camera that looks along `-along`, into `out`. */
  private upright(along: Vector3, out: Quaternion): Quaternion {
    return out.setFromRotationMatrix(this.m.lookAt(along, this.v.set(0, 0, 0), Y))
  }

  /**
   * This frame's turn (`by`, cyberspace axes, or null) put into the look: `along` (render space, from what is looked at
   * back to the camera) is changed in place, and what it cannot hold stays here. `out`: not in a ship's seat now.
   */
  step(along: Vector3, by: Quaternion | null, axes: ViewAxes, dt: number, out: boolean): void {
    if (!by && !this.rolling) { this.swing = 0; return }
    along.normalize()
    this.world.copy(this.turn).multiply(this.upright(along, this.q))
    if (by) {
      // The turn's axis from cyberspace into the view's right, up and out.
      const c = { x: by.x, y: by.y, z: by.z }
      // A view whose three axes are mirrored would turn the other way round.
      const hand = handOf(axes)
      this.q.set(c[axes.right.axis] * axes.right.dir * hand, c[axes.up.axis] * axes.up.dir * hand, c[axes.out.axis] * axes.out.dir * hand, by.w)
      this.world.premultiply(this.q).normalize()
      this.swing = dt > 0 ? (2 * Math.acos(Math.min(1, Math.abs(by.w)))) / dt : 0
    } else this.swing = 0
    this.nose.set(0, 0, 1).applyQuaternion(this.world)
    this.up.set(0, 1, 0).applyQuaternion(this.world)
    // The roll: how far about the nose the up is from the uprightest it could be.
    const flat = Math.abs(this.nose.y)
    let roll = 0
    if (flat < 0.9999) {
      this.level.copy(Y).addScaledVector(this.nose, -this.nose.y).normalize()
      roll = Math.atan2(this.v.crossVectors(this.up, this.level).dot(this.nose), this.up.dot(this.level))
      const free = out ? 1 : Math.max(0, 1 - this.swing / LEVEL_UNDER)
      const most = (out ? LEVEL_OUT : LEVEL_MAX * free) * dt
      const back = Math.max(-most, Math.min(most, roll * (1 - Math.exp(-(out ? LEVEL_OUT : LEVEL_RATE * free) * dt))))
      if (back !== 0) { this.world.premultiply(this.q.setFromAxisAngle(this.nose, back)).normalize(); roll -= back }
    }
    if (flat < POLE && Math.abs(roll) < 0.002) {
      // Upright again: all of it is the look's.
      along.copy(this.nose)
      this.turn.identity()
      this.rolling = false
      return
    }
    // The look keeps the heading and pitch nearest the nose that it can hold, and `turn` is the rest.
    if (flat < POLE) along.copy(this.nose)
    this.turn.copy(this.world).multiply(this.upright(along, this.q).invert()).normalize()
    this.rolling = true
  }

  /** Last in the rig's frame: what the look could not hold, about `pivot`, on the camera and the body with it. */
  apply(camera: Camera, pivot: Vector3, body: Quaternion): void {
    if (!this.rolling) return
    this.kept.pos.copy(camera.position)
    this.kept.quat.copy(camera.quaternion)
    this.kept.applied = true
    this.v.copy(camera.position).sub(pivot).applyQuaternion(this.turn)
    camera.position.copy(pivot).add(this.v)
    camera.quaternion.premultiply(this.turn)
    camera.updateMatrixWorld()
    body.premultiply(this.turn)
  }

  /** Your up with the roll on it, in place. */
  tilt(up: Vector3): Vector3 { return this.rolling ? up.applyQuaternion(this.turn) : up }

  /** Out of WALK: nothing kept. */
  reset(): void { this.turn.identity(); this.rolling = false; this.swing = 0 }
}

/** 1 when the view's right, up and out are right-handed in cyberspace, -1 when mirrored. */
export function handOf(axes: ViewAxes): 1 | -1 {
  const i = { x: 0, y: 1, z: 2 } as const
  const [a, b, c] = [i[axes.right.axis], i[axes.up.axis], i[axes.out.axis]]
  const even = (b - a + 3) % 3 === 1 && (c - b + 3) % 3 === 1
  return (axes.right.dir * axes.up.dir * axes.out.dir * (even ? 1 : -1)) as 1 | -1
}
