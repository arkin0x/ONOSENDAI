/**
 * cameraFollow.ts - how the third-person camera goes with the cursor
 * (arkinox, 2026-12-03):
 *
 *   "i hate how when im moving the cursor or trying to place a shard, the
 *   camera doesnt move equally with my cursor movements; the angle of the
 *   camera changes as it stays stationary and follows the cursor [...] also
 *   i hate how if i am looking toward Y-, which is very useful for placing
 *   shards, the camera often flips 180 suddenly when i move the cursor [...]
 *   every cursor movement should equally (and smoothly) move the camera so it
 *   isnt jarring but so the camera doesnt swing to watch the cursor."
 *
 * The rig (scene/Scene.tsx) eases its follow point onto the cursor. Until
 * now the camera only went with it while "locked"; any orbit, pinch or wheel
 * unlocked it, and from then on the camera stood still and turned to watch
 * the cursor go by. Looking down toward Y-, the camera stands almost straight
 * above what it looks at, so a step of the cursor passed under it and the
 * line of sight swung through the pole: the view spun half a turn and the
 * keys swapped with it (they follow the screen, Scene.tsx ScreenAxes).
 *
 * Now the camera always moves by exactly what the follow point moves
 * (followBy): the same eased step, so the angle and the distance never
 * change and the keys keep their screen directions. The orbit also stops a
 * hair short of the poles (POLE_MARGIN), so the line of sight never lies
 * along the up the controls turn about.
 *
 * The follow's time constant grows with the distance still to go
 * (followTau), so a step of a cell is crisp and a jump of a hundred cells
 * glides rather than whipping across.
 *
 * OrbitUndo and DollyEase are the two-finger half of the same request: a
 * second finger that lands a beat after the first (lib/viewCamera.ts
 * PanGesture.takeUndo) takes back the turn the first finger's drag made
 * meanwhile, eased, along the path it turned; and a pinch decided late
 * catches up with the fingers over a few frames, not in one.
 */

import { Spherical, Vector3 } from 'three'

/**
 * How near the orbit may come to looking straight down or straight up, in
 * radians (OrbitControls' minPolarAngle, and PI less its maxPolarAngle).
 * About a third of a degree: looking down onto a placement still looks
 * straight down, and the line of sight never lies along the controls' up,
 * where the way the camera is turned about it is undefined.
 */
export const POLE_MARGIN = 0.006

/**
 * The follow's time constant for a step of a cell or two, in seconds: small
 * enough that driving still feels direct, large enough that a keypress glides
 * rather than steps. Only real motion is eased; a change of render frame is
 * applied whole (Scene.tsx).
 */
export const FOLLOW_TAU = 0.09
/** The follow's time constant for a far jump, in seconds: the hyperspace glide's (Scene.tsx GLIDE_TAU). */
export const FAR_FOLLOW_TAU = 0.45
/** Up to this many render cells still to go, the follow is crisp (FOLLOW_TAU). */
export const CRISP_CELLS = 3
/** From this many render cells still to go, the follow glides (FAR_FOLLOW_TAU). */
export const FAR_CELLS = 64

/**
 * The follow's time constant with `cells` still to go: FOLLOW_TAU up to
 * CRISP_CELLS, FAR_FOLLOW_TAU from FAR_CELLS, smoothly between on a log
 * scale. Read every frame from what is left, so a far jump starts gliding
 * and its speed only ever falls as it comes in (the distance falls faster
 * than the time constant does).
 *
 * `tracking`: the cursor is following a moving sprite (store/spriteFollow.ts), which sets it ahead of the sprite by
 * FOLLOW_TAU so a crisp ease arrives with it. A gliding ease there would leave a fast sprite a third of the screen off
 * the middle, so short of a far jump the ease stays crisp.
 */
export function followTau(cells: number, tracking = false): number {
  if (!(cells > CRISP_CELLS) || (tracking && cells < FAR_CELLS)) return FOLLOW_TAU
  if (cells >= FAR_CELLS) return FAR_FOLLOW_TAU
  const t = Math.log(cells / CRISP_CELLS) / Math.log(FAR_CELLS / CRISP_CELLS)
  const e = t * t * (3 - 2 * t)
  return FOLLOW_TAU + (FAR_FOLLOW_TAU - FOLLOW_TAU) * e
}

/** A position in render space, written in place. */
export interface Vec3Like { x: number; y: number; z: number }

/**
 * One frame of the follow: the follow point steps by (dx, dy, dz) toward the
 * cursor, and the camera by exactly the same, so it translates with the
 * cursor and never turns to watch it.
 */
export function followBy(camera: Vec3Like, follow: Vec3Like, dx: number, dy: number, dz: number): void {
  camera.x += dx; camera.y += dy; camera.z += dz
  follow.x += dx; follow.y += dy; follow.z += dz
}

/** The time constant of OrbitUndo's ease back, in seconds. */
export const UNDO_TAU = 0.06
/** OrbitUndo gives up after this long, in seconds, wherever it has got to. */
export const UNDO_MAX_S = 0.4
/**
 * A turn bigger than this, in radians (yaw or pitch), is a turn the hand
 * meant, a flick round, and OrbitUndo leaves it: only the small turn a first
 * finger makes while the second is on its way is taken back.
 */
export const UNDO_MAX_TURN = Math.PI / 2

const sph = new Spherical()
const scratch = new Vector3()

/** The shortest signed difference of two angles, in (-PI, PI]. */
function angleDelta(to: number, from: number): number {
  let d = (to - from) % (2 * Math.PI)
  if (d > Math.PI) d -= 2 * Math.PI
  else if (d <= -Math.PI) d += 2 * Math.PI
  return d
}

/**
 * Takes back the turn a touch's first finger made before its second landed,
 * along the way it turned.
 *
 * With no finger on the scene, `note` keeps the camera's offset from its
 * target as a turn about render +Y (the controls' up): yaw and pitch. While
 * a finger is down, `track` adds up the yaw it turns frame by frame (each
 * frame's shortest step, so a flick past half a turn is a turn past half a
 * turn, not a short way back the other side) and reads the pitch. When a
 * second finger lands within STAGGER_UNDO_MS, `begin` takes the turn owed
 * and `step` eases it back, yaw and pitch together, at whatever distance the
 * camera is (a pinch under way keeps its zoom). It never cuts across: it
 * unwinds the path the finger took. A turn past UNDO_MAX_TURN was a flick
 * the hand meant, and stays.
 */
export class OrbitUndo {
  private yaw = 0
  private pitch = 0
  private has = false
  private turned = 0
  private owedYaw = 0
  private owedPitch = 0
  private left = 0

  /** Whether the way back is under way. */
  get active(): boolean {
    return this.left > 0
  }

  /** The camera less its target, while nothing is pressed on the scene. */
  note(camLessTarget: Vector3): void {
    if (this.left > 0) return
    if (camLessTarget.lengthSq() < 1e-18) return
    sph.setFromVector3(camLessTarget)
    this.yaw = sph.theta
    this.pitch = sph.phi
    this.turned = 0
    this.has = true
  }

  /** The camera less its target, a frame with a finger on the scene: the yaw turned since the last frame is added up. */
  track(camLessTarget: Vector3): void {
    if (!this.has || this.left > 0 || camLessTarget.lengthSq() < 1e-18) return
    sph.setFromVector3(camLessTarget)
    this.turned += angleDelta(sph.theta, this.yaw + this.turned)
  }

  /** A second finger came in time: start back along the turn, `camLessTarget` the camera now. */
  begin(camLessTarget: Vector3): void {
    if (!this.has) return
    this.track(camLessTarget)
    sph.setFromVector3(camLessTarget)
    this.owedYaw = this.turned
    this.owedPitch = sph.phi - this.pitch
    this.turned = 0
    const big = Math.abs(this.owedYaw) > UNDO_MAX_TURN || Math.abs(this.owedPitch) > UNDO_MAX_TURN
    const some = Math.abs(this.owedYaw) > 1e-6 || Math.abs(this.owedPitch) > 1e-6
    this.left = some && !big ? UNDO_MAX_S : 0
    if (this.left === 0) { this.owedYaw = 0; this.owedPitch = 0 }
  }

  /** Stop where it is (the rig framed the camera itself). */
  cancel(): void {
    this.left = 0
  }

  /**
   * One frame, `dt` seconds: the camera turns about its target back along
   * the turn owed, its distance kept. Returns whether it moved it.
   */
  step(camera: Vector3, target: Vector3, dt: number): boolean {
    if (this.left <= 0) return false
    this.left = Math.max(0, this.left - Math.max(0, dt))
    const off = scratch.copy(camera).sub(target)
    if (off.lengthSq() < 1e-18) { this.left = 0; return false }
    sph.setFromVector3(off)
    // Close enough, or out of time: the rest at once, and stop.
    const done = this.left === 0 || (Math.abs(this.owedYaw) < 1e-4 && Math.abs(this.owedPitch) < 1e-4)
    const k = done ? 1 : 1 - Math.exp(-Math.max(0, dt) / UNDO_TAU)
    const dy = this.owedYaw * k
    const dp = this.owedPitch * k
    sph.theta -= dy
    sph.phi -= dp
    sph.makeSafe()
    this.owedYaw -= dy
    this.owedPitch -= dp
    off.setFromSpherical(sph)
    camera.copy(target).add(off)
    if (done) this.left = 0
    return true
  }
}

/** The time constant of a late pinch's catch-up, in seconds. */
export const DOLLY_EASE_TAU = 0.08

/**
 * A pinch decided late catches up with the fingers over a few frames.
 *
 * While two fingers are undecided the zoom waits (Scene.tsx enableZoom), so
 * the first move once a pinch is decided carries the whole change of spread
 * since the fingers landed: 10 or 15 percent of the distance in one frame
 * for a thumb held while a finger draws in. `arm` as the zoom comes back on;
 * the next frame whose distance has changed has that change taken back and
 * owed, and the owed share goes in eased (DOLLY_EASE_TAU), as a factor, so
 * the fingers' own pinch on top of it goes on as ever.
 */
export class DollyEase {
  private armed = false
  private owed = 1
  private last = 0

  /** The zoom has just come back on for a decided pinch. */
  arm(): void {
    this.armed = true
  }

  /** The pinch ended before it moved: nothing to catch. */
  disarm(): void {
    this.armed = false
  }

  /** Whether a catch-up is owed or waited for. */
  get busy(): boolean {
    return this.armed || this.owed !== 1
  }

  /** The camera's distance from its target as the frame leaves it. */
  mark(distance: number): void {
    this.last = distance
  }

  /**
   * The frame's distance as the controls left it (`distance`): the distance
   * to draw, `dt` seconds after the last frame.
   */
  step(distance: number, dt: number): number {
    let d = distance
    if (this.armed && this.last > 0 && d > 0 && Math.abs(d / this.last - 1) > 1e-9) {
      this.owed *= d / this.last
      d = this.last
      this.armed = false
    }
    if (this.owed !== 1) {
      const k = 1 - Math.exp(-Math.max(0, dt) / DOLLY_EASE_TAU)
      const f = this.owed ** k
      d *= f
      this.owed /= f
      if (Math.abs(this.owed - 1) < 1e-4) { d *= this.owed; this.owed = 1 }
    }
    return d
  }
}
