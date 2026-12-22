/**
 * viewTap.ts - VIEW on a touch screen: a tap puts the cursor where you tap
 * (owner, 2026-12-03, the touch cursor in VIEW: "drag orbits, pinch zooms,
 * two-finger drag pans; tap a block or shard to put the cursor there").
 *
 * In empty cyberspace there is nothing under the finger, so the tap lands on
 * an invisible plane through the cursor (owner: "it probably has to hit an
 * invisible plane, and which plane you are looking at depends on the angle of
 * the camera"; ruled: the snapped work plane, the way level editors and 3D
 * builders aim a click in open space):
 *
 * | The camera | The plane |
 * |---|---|
 * | looking steeply down or up (past STEEP_PITCH_DEG) | flat, at the cursor's height |
 * | nearer level | upright, through the cursor, facing the camera, snapped to the nearest axis |
 *
 * While the finger is down the plane shows as a faint grid patch with a ghost
 * cursor where the tap will land (scene/ViewTapLayer.tsx); on the lift the
 * cursor goes there, cell by cell. A tap far off is held to MAX_TAP_CELLS from
 * the cursor, along the finger's ray, so a tap near the horizon never throws
 * the cursor a thousand cells away.
 *
 * Telling a tap from the camera's gestures (ViewTapGesture):
 *
 * | The finger | What it is |
 * |---|---|
 * | lifts within TAP_SLOP_PX of where it landed, before AIM_HOLD_MS | a tap |
 * | moves past TAP_SLOP_PX first | an orbit (the camera's, as before) |
 * | stays still AIM_HOLD_MS, then slides | aiming: the ghost follows a point AIM_LIFT_PX above the finger (aimPoint), the camera stays still; the lift places there (owner: "slide to adjust, lift to place") |
 * | a second finger lands | a pan or a pinch (the camera's) |
 * | lands while another finger is held on the HUD | a stray: nothing (a NUDGE arrow held, a palm on the glass) |
 *
 * Render space here is the scene's: x, y and z are the view's right, up and
 * out axes (lib/space.ts ViewAxes), one unit a cell of the zoom. Pure numbers,
 * no three.js; the scene feeds it the camera and reads the answer back.
 */

import { aimCentres, alignTo, clampAxis, type AxisName, type Position, type ViewAxes } from './space'

/** How far a finger may move, in CSS pixels, and still be a tap; past it the press is the camera's orbit. */
export const TAP_SLOP_PX = 8
/** How long a finger held still waits, in ms, before it aims (slides the ghost) instead of orbiting. */
export const AIM_HOLD_MS = 350
/** The camera's pitch, in degrees from level, past which the work plane lies flat (owner's ruling: about 45). */
export const STEEP_PITCH_DEG = 45
/** The farthest a tap moves the cursor, in cells of the zoom; beyond, it is held along the finger's ray. */
export const MAX_TAP_CELLS = 64
/** The grid patch's reach each way from the ghost, in cells. */
export const GRID_PATCH_CELLS = 4
/**
 * How far above the finger a held aim points, in CSS pixels (owner, 2026-12-03: "offset it upward about 50 or 75
 * pixels so that my thumb isn't in the way"). A held touch only: a quick tap still lands exactly under the finger.
 */
export const AIM_LIFT_PX = 64
/** The nearest a lifted aim comes to the top of the scene, in CSS pixels: near the edge the lift shrinks, never past it. */
export const AIM_EDGE_PX = 8

/**
 * Where a finger at (x, y) aims (see AIM_LIFT_PX): a held aim, AIM_LIFT_PX above it, held AIM_EDGE_PX inside the
 * scene's top (`top`, the canvas's top edge on the page) and never below the finger itself; a tap or a press not yet
 * held, the finger's own point. Pure.
 */
export function aimPoint(x: number, y: number, held: boolean, top = 0): { x: number; y: number } {
  if (!held) return { x, y }
  return { x, y: Math.min(y, Math.max(top + AIM_EDGE_PX, y - AIM_LIFT_PX)) }
}

export type Vec3 = readonly [number, number, number]
/** A render axis: 0 right (x), 1 up (y), 2 out (z). */
export type RenderAxis = 0 | 1 | 2

/**
 * The work plane's normal for a camera looking along `forward` (render
 * space, any length): up (1, a flat plane) when the view is steep, else the
 * level axis the camera faces most (0 or 2), so the upright plane is the one
 * most square to the eye.
 */
export function workPlaneAxis(forward: Vec3, steepDeg: number = STEEP_PITCH_DEG): RenderAxis {
  const len = Math.hypot(forward[0], forward[1], forward[2])
  if (!(len > 0)) return 1
  if (Math.abs(forward[1]) / len > Math.sin((steepDeg * Math.PI) / 180)) return 1
  return Math.abs(forward[0]) >= Math.abs(forward[2]) ? 0 : 2
}

const sub = (a: Vec3, b: Vec3): [number, number, number] => [a[0] - b[0], a[1] - b[1], a[2] - b[2]]
const at = (o: Vec3, d: Vec3, t: number): [number, number, number] => [o[0] + d[0] * t, o[1] + d[1] * t, o[2] + d[2] * t]
const len = (v: Vec3): number => Math.hypot(v[0], v[1], v[2])

/**
 * Where the finger's ray (from `origin` along `dir`) meets the work plane
 * through `centre` with normal `axis`, held to `max` cells from `centre`.
 * A hit farther than `max`, or no hit ahead of the eye (the ray parallel to
 * the plane, or leaving it behind), is held along the ray: the farthest point
 * of the ray within `max` of the centre, so the ghost stays under the finger.
 * A ray that never comes within `max` (the camera itself further off than
 * that) but meets the plane ahead is held on the plane instead, `max` from
 * the centre toward the hit. Null when neither is possible.
 */
export function workPlanePoint(origin: Vec3, dir: Vec3, centre: Vec3, axis: RenderAxis, max: number = MAX_TAP_CELLS): [number, number, number] | null {
  const d = dir[axis]
  const t = Math.abs(d) > 1e-9 ? (centre[axis] - origin[axis]) / d : NaN
  if (t > 0 && Number.isFinite(t)) {
    const hit = at(origin, dir, t)
    const off = sub(hit, centre)
    const r = len(off)
    if (r <= max) return hit
    const held = heldAlongRay(origin, dir, centre, max, t)
    if (held) return held
    const k = max / r
    return [centre[0] + off[0] * k, centre[1] + off[1] * k, centre[2] + off[2] * k]
  }
  return heldAlongRay(origin, dir, centre, max, Infinity)
}

/** The farthest point of the ray, no further than `tMax` along it, within `max` of `centre`; null if none is. */
export function heldAlongRay(origin: Vec3, dir: Vec3, centre: Vec3, max: number, tMax: number): [number, number, number] | null {
  // |o + t d - c|^2 = max^2: a t^2 + b t + c0 = 0.
  const oc = sub(origin, centre)
  const a = dir[0] * dir[0] + dir[1] * dir[1] + dir[2] * dir[2]
  if (!(a > 0)) return null
  const b = 2 * (oc[0] * dir[0] + oc[1] * dir[1] + oc[2] * dir[2])
  const c0 = oc[0] * oc[0] + oc[1] * oc[1] + oc[2] * oc[2] - max * max
  const disc = b * b - 4 * a * c0
  if (disc < 0) return null
  const far = (-b + Math.sqrt(disc)) / (2 * a)
  if (far <= 0) return null
  return at(origin, dir, Math.min(far, tMax))
}

/** A point in render space as whole cells from `centre`, each axis rounded to the nearest cell. */
export function cellsFrom(point: Vec3, centre: Vec3): [number, number, number] {
  return [Math.round(point[0] - centre[0]) + 0, Math.round(point[1] - centre[1]) + 0, Math.round(point[2] - centre[2]) + 0]
}

/** How far short of a surface a hit on it is taken, in render cells: a point on a cell's face counts as the cell in front. */
export const SURFACE_BACKOFF = 1e-3

/**
 * The cell a tap's ray hit a shard's surface in (owner, 2026-12-05: "tapping should always go to where you tapped for
 * the cursor not to the shard's origin"), as the cursor would stand there: the hit `point` (render space, the frame
 * anchored at `anchor`'s aligned cell at `scaleExp`, turned to `axes`), taken SURFACE_BACKOFF back toward the eye along
 * `dir` so a point on a face between two cells is the cell in front of it (the cell a block placed there would fill, as
 * a tap on a block gives), in whole cells from the cursor's own and snapped to the cursor's step, as a tap on open
 * space is (cursorMovedBy).
 */
export function surfaceCell(point: Vec3, dir: Vec3, cursor: Position, anchor: Position, scaleExp: number, axes: ViewAxes, stepExp: number = scaleExp): Position {
  const n = len(dir) || 1
  const back: Vec3 = [point[0] - (dir[0] / n) * SURFACE_BACKOFF, point[1] - (dir[1] / n) * SURFACE_BACKOFF, point[2] - (dir[2] / n) * SURFACE_BACKOFF]
  const origin = { x: alignTo(anchor.x, scaleExp), y: alignTo(anchor.y, scaleExp), z: alignTo(anchor.z, scaleExp) }
  const centre = aimCentres(cursor, origin, scaleExp, axes).cell
  return cursorMovedBy(cursor, cellsFrom(back, centre), axes, scaleExp, stepExp)
}

/**
 * The cursor moved by `cells` render cells (right, up, out) at the zoom
 * `scaleExp`, snapped to `stepExp` (the cursor's step, never coarser than
 * the zoom): each axis clamped to the axis's range, as a pad press is.
 */
export function cursorMovedBy(cursor: Position, cells: Vec3, axes: ViewAxes, scaleExp: number, stepExp: number = scaleExp): Position {
  const out: Position = { ...cursor }
  const per = 2 ** Math.max(0, scaleExp - stepExp)
  const step = 1n << BigInt(Math.max(0, Math.min(stepExp, scaleExp)))
  const add = (a: { axis: AxisName; dir: 1 | -1 }, n: number): void => {
    const steps = Math.round(n * per)
    if (steps === 0) return
    out[a.axis] = clampAxis(out[a.axis] + BigInt(steps * a.dir) * step)
  }
  add(axes.right, cells[0])
  add(axes.up, cells[1])
  add(axes.out, cells[2])
  return out
}

/** What a finger on the scene is, so far (see the file's head). */
export type ViewTapPhase = 'idle' | 'press' | 'aim' | 'orbit'

/** What a lift ended: a tap (placed after the scene's own click has had its say), an aim (placed at once), or nothing. */
export type ViewTapEnd = 'tap' | 'aim' | null

/**
 * One finger's tap, aim or orbit, from its pointer events (see the file's
 * head). A second finger ends it as nothing: two fingers are the camera's.
 */
export class ViewTapGesture {
  phase: ViewTapPhase = 'idle'
  /** The finger, where it landed and when, and where it is now (CSS pixels). */
  private id = -1
  private x0 = 0
  private y0 = 0
  private t0 = 0
  x = 0
  y = 0
  /** Fingers held on the HUD (a NUDGE arrow, a button), not the scene. */
  private hudFingers = new Set<number>()

  /**
   * A finger lands. The first starts a press; any other ends what was under
   * way as nothing. A finger held on the HUD makes it a stray: nothing.
   * `primary`, the only finger on the glass (the pointer's isPrimary): no
   * other finger can be down, so whatever was kept of earlier fingers is
   * forgotten first. A lift the page swallowed before it reached here (a
   * modal's backdrop, lib/tapGuard.ts) never leaves a finger held for good.
   */
  down(id: number, x: number, y: number, now: number, primary = false): void {
    if (primary) this.reset()
    if (this.hudFingers.size > 0) { this.clear(); return }
    if (this.phase !== 'idle' && id !== this.id) { this.phase = 'orbit'; return }
    this.id = id
    this.x0 = this.x = x
    this.y0 = this.y = y
    this.t0 = now
    this.phase = 'press'
  }

  /**
   * The finger moves, `now` the move's own time (the event's stamp). A move
   * past the slop stamped before AIM_HOLD_MS is a drag even when a frame in
   * between already took the press for an aim (tick): a page busy for a
   * moment hands the first moves over late, and they are still the drag.
   */
  move(id: number, x: number, y: number, now: number): void {
    if (id !== this.id || this.phase === 'idle' || this.phase === 'orbit') return
    this.x = x
    this.y = y
    const far = Math.hypot(x - this.x0, y - this.y0) > TAP_SLOP_PX
    if (far && now - this.t0 < AIM_HOLD_MS) { this.phase = 'orbit'; return }
    this.tick(now)
    if (this.phase === 'press' && far) this.phase = 'orbit'
  }

  /** Whether the finger is (or lifted) within the slop of where it landed. */
  get still(): boolean {
    return Math.hypot(this.x - this.x0, this.y - this.y0) <= TAP_SLOP_PX
  }

  /** Time passing with the finger still: a press held AIM_HOLD_MS aims. */
  tick(now: number): void {
    if (this.phase === 'press' && now - this.t0 >= AIM_HOLD_MS) this.phase = 'aim'
  }

  /** The finger lifts (or is cancelled, `cancel`): what it was. */
  up(id: number, x: number, y: number, now: number, cancel = false): ViewTapEnd {
    if (id !== this.id) return null
    this.tick(now)
    // Held long enough by the events' own times: the frames tick on the page's clock, which a stall leaves behind the
    // lift, so a quick tap could read as an aim and its click be dropped (owner, 2026-12-07: a star tapped only moved
    // the cursor). An aim the frames saw on a quick press is a tap.
    const held = now - this.t0 >= AIM_HOLD_MS
    const was = this.phase === 'aim' && !held ? 'press' : this.phase
    this.phase = 'idle'
    this.id = -1
    if (cancel) return null
    this.x = x
    this.y = y
    if (was === 'aim') return 'aim'
    if (was === 'press' && Math.hypot(x - this.x0, y - this.y0) <= TAP_SLOP_PX) return 'tap'
    return null
  }

  /** A finger lands on the HUD instead: a press on the scene meanwhile places nothing, nor does one already down. */
  hudDown(id: number): void {
    this.hudFingers.add(id)
    this.clear()
  }

  /** A finger lifts off the HUD (or anywhere: an id it never held is no matter). */
  hudUp(id: number): void {
    this.hudFingers.delete(id)
  }

  /** Everything let go (the page lost focus, VIEW ended). */
  clear(): void {
    this.phase = 'idle'
    this.id = -1
  }

  /** The page lost focus: every finger counts as lifted. */
  reset(): void {
    this.clear()
    this.hudFingers.clear()
  }

  /** The grid and the ghost show while the finger is down and still a tap or aiming. */
  get showing(): boolean {
    return this.phase === 'press' || this.phase === 'aim'
  }

  get aiming(): boolean {
    return this.phase === 'aim'
  }
}

/**
 * A mouse's click on the scene in VIEW (owner, 2026-12-18: "in VIEW mode, clicking somewhere with the mouse does not
 * put my cursor there. it should, just like tapping does"): the left button let go within TAP_SLOP_PX of where it went
 * down on the scene, however long it was held, since a mouse never aims (no grid, no ghost: the finger's alone). Moved
 * past the slop, it was the camera's orbit; the right and middle buttons are the pan and the zoom.
 */
export class MouseClickGesture {
  /** Where the left button went down on the scene, or null. */
  private at: { x: number; y: number } | null = null

  /** A button went down on the scene. */
  down(x: number, y: number, button: number): void {
    this.at = button === 0 ? { x, y } : null
  }

  /** A button let go anywhere (or the press cancelled): whether that was a click. */
  up(x: number, y: number, button: number, cancel = false): boolean {
    const at = this.at
    if (button !== 0) return false
    this.at = null
    return !!at && !cancel && Math.hypot(x - at.x, y - at.y) <= TAP_SLOP_PX
  }

  /** Everything let go (the page lost focus). */
  clear(): void {
    this.at = null
  }
}

/**
 * The tap's shared state between the scene, which works out where a finger
 * points (scene/ViewTapLayer.tsx), and the page's tap on the scene, which
 * places it once no shard or other thing has claimed the click (App.tsx
 * onSceneTap). Not a store: nothing renders from it.
 */
export const viewTap = {
  gesture: new ViewTapGesture(),
  /** A mouse's click (MouseClickGesture): its cell waits in `pending` as a finger's tap does. */
  mouse: new MouseClickGesture(),
  /** Where a tap that has lifted will put the cursor, until the click places it (takeViewTap) or the next press forgets it. */
  pending: null as Position | null,
  /** An aim just placed on its lift: the click after it is no tap on whatever lies under the finger (scene/sceneEvents.ts). */
  aimed: false,
}

/** Whether a finger is down as a tap or an aim: the scene draws every frame meanwhile (scene/frameDriver.tsx). */
export function viewTapShowing(): boolean {
  return viewTap.gesture.showing
}

/** The tap waiting for its click, taken: the cursor goes there (or null, nothing waited). */
export function takeViewTap(): Position | null {
  const p = viewTap.pending
  viewTap.pending = null
  return p
}

/**
 * Whether a tap on the scene moves the cursor (see the file's head): VIEW,
 * the cursor free to drive, with a finger, outside BUILD, SCAN, WALK and
 * region picking (whose pad grows the region instead).
 */
export function viewTapOn(s: { walking: boolean; viewing: () => boolean; canDrive: () => boolean }, o: { finger: boolean; building: boolean; scanning: boolean; region: boolean; tv: boolean }): boolean {
  // SCAN is VIEW's visor (PROPOSAL-v2.md 2.2): a tap puts its cube where you tap, as it puts the cursor (o.scanning kept for callers).
  return o.finger && !o.building && !o.region && !o.tv && !s.walking && s.viewing() && s.canDrive()
}
