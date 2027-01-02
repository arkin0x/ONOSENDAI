/**
 * orbit.ts - the track builder's camera turned and tilted round the piece about to be laid (owner, 2027-01-02: "in the
 * track builder I need to be able to right-click-drag (two-finger drag) and tilt (not just pan) so I can see track
 * pieces I'm about to add at different angles"). The numbers and the pure math; scene/trackBuilderCam.ts puts them on
 * the camera and hears the pointer. LOCAL ONLY, behind a preview's `?trackbuilder=1`.
 *
 * | Gesture (CLOSE UP) | What it does |
 * |---|---|
 * | drag with any mouse button, one finger, or two fingers together | sideways turns round the ghost, up and down tilts |
 * | pinch, the wheel | nearer or farther |
 * | a tap or left click on a placed piece | picks it (a right click never picks) |
 * | RECENTER (C on a desk) | glides back to the default view |
 *
 * The tilt is the camera's height over the open end's deck, as an angle: PITCH_MAX is nearly straight down, PITCH_MIN
 * just under the deck's level, and never under the ground where the track was begun (orbitEye's floor).
 */

import { Vector3 } from 'three'

export interface Orbit { yaw: number; pitch: number; zoom: number }

/** The default view: behind the open end, 0.8 rad (46 degrees) over its deck, at the ghost's own reach. */
export const ORBIT_HOME: Readonly<Orbit> = { yaw: 0, pitch: 0.8, zoom: 1 }
/** Nearly straight down (86 degrees): never over the top, where the view would flip. */
export const PITCH_MAX = 1.5
/** Just under the deck's level (about 9 degrees below it), to see a piece's underside and a jump's lip side on. */
export const PITCH_MIN = -0.15
export const ZOOM_MIN = 0.35
export const ZOOM_MAX = 6
/** Radians of turn and of tilt a CSS pixel of drag gives. */
export const TURN_PER_PX = 0.006
export const TILT_PER_PX = 0.005
/** How far a press moves, CSS pixels, before it is a drag and no longer a tap. */
export const DRAG_PX = 8
/** How far two fingers' middle is carried, CSS pixels, before they turn the camera (a pinch alone only zooms). */
export const TWO_FINGER_PX = 10
/** Gibsons at the kit's size (times its scale) the camera keeps over the ground where the track was begun. */
export const FLOOR_CLEAR = 4

export const clampPitch = (p: number): number => Math.max(PITCH_MIN, Math.min(PITCH_MAX, p))
export const clampZoom = (z: number): number => Math.max(ZOOM_MIN, Math.min(ZOOM_MAX, z))

/** A drag of (dx, dy) CSS pixels: right turns the camera left round the target, down lifts it toward straight above. */
export function turnBy(o: Orbit, dx: number, dy: number): void {
  o.yaw -= dx * TURN_PER_PX
  o.pitch = clampPitch(o.pitch + dy * TILT_PER_PX)
}

/** The zoom a pinch gives: fingers apart by `d0` at its start with the zoom at `zoom0`, apart by `d` now. */
export function pinchZoom(zoom0: number, d0: number, d: number): number {
  if (!(d0 > 0) || !(d > 0)) return zoom0
  return clampZoom(zoom0 * (d0 / d))
}

/** What a press on the scene does: which presses may pick a piece when they lift without a drag. */
export function picksOnLift(p: { pointerType: string; button: number }): boolean {
  // The primary press only: a right (or middle) click is for the camera and never picks.
  return p.button === 0
}

/**
 * Two fingers on the scene, from their last positions to these: how far their middle moved (a turn and tilt, as one
 * finger's drag) and their spread now (a pinch).
 */
export function twoFingerStep(a0: readonly [number, number], b0: readonly [number, number], a: readonly [number, number], b: readonly [number, number]): { dx: number; dy: number; spread: number } {
  return {
    dx: (a[0] + b[0]) / 2 - (a0[0] + b0[0]) / 2,
    dy: (a[1] + b[1]) / 2 - (a0[1] + b0[1]) / 2,
    spread: Math.hypot(a[0] - b[0], a[1] - b[1]),
  }
}

interface Press { x: number; y: number; x0: number; y0: number; button: number; pointerType: string }

/**
 * The presses on the scene while building, and what they do to the camera (`o`): the gestures table above. The scene
 * module feeds it the pointer's events; `lift` says whether that lift was a tap that picks a piece.
 */
export class OrbitGestures {
  private readonly presses = new Map<number, Press>()
  /** The press has moved far enough to be a drag (never a tap), or a second finger came down. */
  private dragged = false
  private spread0 = 0
  private zoom0 = 1
  /** Where two fingers' middle was when they came down, and whether their moving together is now a turn. */
  private mid0: [number, number] = [0, 0]
  private turning = false

  constructor(private readonly o: Orbit) {}

  get count(): number { return this.presses.size }
  has(id: number): boolean { return this.presses.has(id) }

  down(id: number, x: number, y: number, button: number, pointerType: string): void {
    this.presses.set(id, { x, y, x0: x, y0: y, button, pointerType })
    if (this.presses.size === 1) this.dragged = false
    if (this.presses.size === 2) this.pair()
  }

  /** Two fingers down (or left of three): the pinch and the move together start from here. */
  private pair(): void {
    const [a, b] = [...this.presses.values()]
    this.spread0 = Math.hypot(a.x - b.x, a.y - b.y)
    this.zoom0 = this.o.zoom
    this.mid0 = [(a.x + b.x) / 2, (a.y + b.y) / 2]
    this.turning = false
    this.dragged = true
  }

  /** A press moved: true when the camera changed. */
  move(id: number, x: number, y: number): boolean {
    const pt = this.presses.get(id)
    if (!pt) return false
    if (this.presses.size === 2) {
      const [a, b] = [...this.presses.values()]
      const other = a === pt ? b : a
      const st = twoFingerStep([pt.x, pt.y], [other.x, other.y], [x, y], [other.x, other.y])
      pt.x = x; pt.y = y
      this.o.zoom = pinchZoom(this.zoom0, this.spread0, st.spread)
      // A pinch's middle wanders a little as each finger moves in turn: only the middle carried away from where the
      // fingers came down turns the camera, from there on.
      const away = Math.hypot((x + other.x) / 2 - this.mid0[0], (y + other.y) / 2 - this.mid0[1])
      if (!this.turning && away > TWO_FINGER_PX) this.turning = true
      else if (this.turning) turnBy(this.o, st.dx, st.dy)
      return true
    }
    const dx = x - pt.x, dy = y - pt.y
    pt.x = x; pt.y = y
    // Three fingers or more: nothing.
    if (this.presses.size > 2) return false
    if (!this.dragged && Math.hypot(x - pt.x0, y - pt.y0) > DRAG_PX) this.dragged = true
    if (!this.dragged) return false
    turnBy(this.o, dx, dy)
    return true
  }

  /** A press lifted (`cancel`, taken away): true when it was a tap that picks a piece. */
  lift(id: number, cancel = false): boolean {
    const pt = this.presses.get(id)
    if (!pt) return false
    this.presses.delete(id)
    if (this.presses.size === 2) this.pair()
    else if (this.presses.size < 2) { this.spread0 = 0; this.turning = false }
    return this.presses.size === 0 && !this.dragged && !cancel && picksOnLift(pt)
  }

  /** Every press forgotten (the builder closed, the page hidden). */
  clear(): void {
    this.presses.clear()
    this.dragged = false
    this.spread0 = 0
    this.turning = false
  }
}

/** Whether the view is the default one (RECENTER is shown only when it is not). */
export function isHome(o: Orbit): boolean {
  return Math.abs(wrapYaw(o.yaw)) < 1e-3 && Math.abs(o.pitch - ORBIT_HOME.pitch) < 1e-3 && Math.abs(o.zoom - ORBIT_HOME.zoom) < 1e-3
}

/** A yaw brought into (-PI, PI], the same way round. */
export function wrapYaw(y: number): number {
  const t = Math.PI * 2
  let w = ((y % t) + t) % t
  if (w > Math.PI) w -= t
  return w
}

/** How quickly RECENTER glides back, seconds. */
export const GLIDE_TAU = 0.12

/**
 * One frame of RECENTER's glide: the turn the short way round, the tilt and the zoom (by ratio) eased toward the
 * default. True once there, and then exactly there.
 */
export function glideHome(o: Orbit, dt: number): boolean {
  const k = 1 - Math.exp(-Math.max(0, dt) / GLIDE_TAU)
  o.yaw = wrapYaw(o.yaw) * (1 - k)
  o.pitch += (ORBIT_HOME.pitch - o.pitch) * k
  o.zoom = Math.exp(Math.log(o.zoom) * (1 - k))
  if (Math.abs(o.yaw) < 2e-3 && Math.abs(o.pitch - ORBIT_HOME.pitch) < 2e-3 && Math.abs(o.zoom - 1) < 2e-3) {
    o.yaw = ORBIT_HOME.yaw; o.pitch = ORBIT_HOME.pitch; o.zoom = ORBIT_HOME.zoom
    return true
  }
  return false
}

/**
 * Where the camera looks (course space): the middle of the open end `p` and the ghost's far end `g`, or ahead of the
 * open end along its way `T` when nothing is ghosted there (`ahead`, gibsons).
 */
export function orbitTarget(out: Vector3, p: Vector3, g: Vector3, T: Vector3, ahead: number): Vector3 {
  out.copy(p).lerp(g, 0.5)
  if (g.distanceTo(p) < 1) out.addScaledVector(T, ahead)
  return out
}

const dir = new Vector3()
/**
 * Where the camera stands (course space): `d` from `look`, behind the open end's way `T` turned by `yaw` round its up
 * `U` (`R` its right), and `pitch` over its deck. Never lower than `floorY` (course +Y is up where the track was
 * begun): raised straight up to it, still looking at `look`.
 */
export function orbitEye(out: Vector3, look: Vector3, T: Vector3, R: Vector3, U: Vector3, o: Pick<Orbit, 'yaw' | 'pitch'>, d: number, floorY = -Infinity): Vector3 {
  const cp = Math.cos(o.pitch), sp = Math.sin(o.pitch)
  dir.copy(T).multiplyScalar(-cp * Math.cos(o.yaw)).addScaledVector(R, cp * Math.sin(o.yaw)).addScaledVector(U, sp)
  out.copy(look).addScaledVector(dir, d)
  if (out.y < floorY) out.y = floorY
  return out
}
