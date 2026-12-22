/**
 * viewCamera.ts - the camera's own offset from its orbit about the cursor
 * (arkinox, 2026-11-09):
 *
 *   "I want the cursor to instead stay where it is until you stop moving for
 *   2 seconds and then have the cursor box LERP to the nearest cell, but only
 *   when you are stopped. [...] Two finger drag should drag the camera as one
 *   would expect; I'd actually like two finger panning to work in any 3rd
 *   person mode (not WALK). When you pan, the view stays where you move it
 *   until you move the cursor, at which point the camera smoothly does back
 *   to spectating the cursor. The cursor should not change position due to a
 *   pan. A pan only moves the camera away from its typical orbit."
 *
 * The rig (Scene.tsx, through scene/ViewFly.ts) frames what it orbits plus
 * one offset, in render cells, made of three parts:
 *
 * - FLOWN: VIEW's fly (lib/viewFly.ts). Held, the view glides along its line
 *   of sight, linear and frame-rate independent; the cursor waits. Once the
 *   coast has stopped the view's centre comes in to just ahead of the camera
 *   (nearShift), and after LAND_IDLE_MS more with nothing moving the cursor
 *   box glides (LAND_LERP_MS) there, and only when it gets there does the
 *   cursor itself (what BUILD, DEPLOY and the coordinates read) move. That
 *   landing is off now (owner item 58, 2026-12-10; lib/viewFly.ts viewFollow):
 *   the view stays flown, like a pan, until Space or HOP HERE brings the
 *   cursor to it, a recentre takes it back, or the cursor moves.
 * - PANNED: a two-finger drag (PanGesture), or a right or Shift drag of the
 *   mouse. It never moves the cursor and never lands, and it stays: the
 *   cursor moving, a fly, a hop landing all keep it (arkinox, 2026-12-03:
 *   "id like to keep my pan, be able to move, and maybe have a button to
 *   return the view back to the default"). Only recentre (the button and the
 *   0 key), WALK, TV, a zoom and a cut take it away.
 * - KEPT: what a fly's own landing left over, the view's centre less the
 *   cell the cursor landed in (keep). Held like a pan, so the camera stays
 *   where the flight stopped; the next fly folds it back into FLOWN, so short
 *   taps of a fly key add up rather than each sliding back.
 * - EASING: what is left of the others once the cursor has moved, eased
 *   to nothing over EASE_BACK_MS, so the camera goes back to its orbit about
 *   the cursor smoothly rather than jumping.
 *
 * Any move of the cursor (a pad press, a tap, a jump, a hop) turns what is
 * flown, kept or still easing into EASING, re-expressed against the moved
 * cursor so the camera does not jump on the frame it moves (rebase); the pan
 * is left as it is, and the camera follows the cursor with it, keeping the
 * user's view (2026-12-03). The fly's own landing is the one move that does
 * not ease: what is left over is KEPT, so the camera stays exactly where the
 * flight stopped.
 *
 * Plain numbers, no three.js, nothing allocated per frame; the scene feeds it
 * render-space vectors and reads the sum back (offset).
 */

import { create } from 'zustand'
import { FLY_CELLS_PER_SECOND, FLY_MAX_DT, PINCH_SLOP_PX, PINCH_SLOP_SHARE, viewFollow } from './viewFly'
import type { Position } from './space'

/**
 * How long nothing must move, once a fly's coast has stopped, before the
 * cursor box starts for where the view now is, in ms. Was 2000, counted from
 * letting go (arkinox, 2026-11-09); short now that the view's centre comes in
 * to just ahead of the camera as the coast stops (arkinox, 2026-11-12: "when
 * I fly in View mode, I expect the cursor to appear directly in front of me
 * or right around where the camera is"). Only long enough that a turn's last
 * frames, or another tap of a fly key, are not taken for rest.
 */
export const LAND_IDLE_MS = 150
/** How long the cursor box takes to glide there, in ms. */
export const LAND_LERP_MS = 300
/** How long the camera takes to ease back onto its orbit about the cursor once the cursor moves, in ms. */
export const EASE_BACK_MS = 400
/** Smaller than this, in render cells, an offset is none. */
export const OFFSET_EPS = 1e-6
/** How far two fingers' midpoint must travel, in CSS pixels, before their drag is a pan and not yet a pinch. */
export const PAN_SLOP_PX = 10
/** A finger that has moved less than this, in CSS pixels, since the pair formed is standing still. */
export const PAIR_STILL_PX = 4
/**
 * How far the spread must change, in CSS pixels, before one finger moving
 * while the other stands still is a pinch (a thumb held down and a finger
 * drawn toward it). Larger than PINCH_SLOP_PX: the first finger of a pan is
 * often still drifting from its own drag when the second lands, and that
 * drift alone used to read as a pinch, so a pan only worked when both
 * fingers landed and moved at the same instant (arkinox, 2026-12-03).
 */
export const LONE_PINCH_PX = 24
/**
 * A second finger landing within this many ms of the first takes back what
 * the first finger's orbit did meanwhile (PanGesture.takeUndo): the two
 * fingers meant a pan or a pinch, never a turn.
 */
export const STAGGER_UNDO_MS = 500
/** A pan smaller than this, in render cells, is no pan: the view is centred (useViewPan). */
export const PANNED_EPS = 0.05

/**
 * The flight's speed envelope (arkinox, 2026-11-11): from a standstill it eases
 * in quadratically, reaching peak over FLY_RAMP_S; let go, it eases out
 * exponentially, coasting to a stop over about FLY_DECAY_TAU, so a fly starts
 * and ends soft rather than snapping on and off.
 */
export const FLY_RAMP_S = 0.45
export const FLY_DECAY_TAU = 0.13
/** Below this many of the zoom's cells a second, a coasting fly has stopped. */
export const FLY_MIN_VEL = 0.06

/** Smooth in and out over 0..1 (zero slope at both ends). */
export function ease(t: number): number {
  const u = t <= 0 ? 0 : t >= 1 ? 1 : t
  return u * u * (3 - 2 * u)
}

/** What a frame of the offset asks of the scene. */
export type OffsetEvent = 'none' | 'glide-start' | 'land'

/** A render-space vector to write into, so nothing is allocated. */
export interface Vec3Out { x: number; y: number; z: number }

export class ViewOffset {
  /** FLOWN: the fly's travel from the cursor, render cells. */
  fx = 0; fy = 0; fz = 0
  /** PANNED. */
  px = 0; py = 0; pz = 0
  /** KEPT: the fly's landing's remainder, render cells (keep). */
  kx = 0; ky = 0; kz = 0
  /** EASING: the offset left when the cursor moved, scaled down to nothing over EASE_BACK_MS. */
  rx = 0; ry = 0; rz = 0
  private easeMs = EASE_BACK_MS
  /** Since anything last moved the view, in ms. */
  private idleMs = 0
  /** The flight's speed envelope: cells a second, how far up the quadratic ramp, the unit line it flies, and its sign. */
  private vel = 0
  private rampT = 0
  private ux = 0; private uy = 0; private uz = 0
  private dirSign: 1 | -1 = 1
  /** The cursor box's glide: how far along (0..1) and which way it is heading (1 to the landing, 0 back). */
  private glideAt = 0
  private glideTo: 0 | 1 = 0
  private flying = false
  /**
   * Whether the cursor follows the view here, so a fly at rest lands it: the rig says each frame (scene/ViewFly.ts
   * follows: lib/viewFly.ts viewFollow, or a placement under way, which keeps the old way). Unset, viewFollow says.
   */
  follow: boolean | null = null

  private get follows(): boolean {
    return this.follow ?? viewFollow.cursor
  }

  /** Whether the view has flown from the cursor and not yet landed. */
  get flown(): boolean {
    return Math.abs(this.fx) > OFFSET_EPS || Math.abs(this.fy) > OFFSET_EPS || Math.abs(this.fz) > OFFSET_EPS
  }

  /** Whether a fly, a pan or a landing's remainder holds the camera off its orbit (not merely easing back). */
  get held(): boolean {
    return this.flown || this.kept || Math.abs(this.px) > OFFSET_EPS || Math.abs(this.py) > OFFSET_EPS || Math.abs(this.pz) > OFFSET_EPS
  }

  /** Whether a pan holds the camera off its orbit about the cursor (PANNED_EPS): the view is not the default one. */
  get panned(): boolean {
    return Math.hypot(this.px, this.py, this.pz) > PANNED_EPS
  }

  /** Whether a fly's landing left a remainder held (KEPT). */
  get kept(): boolean {
    return Math.abs(this.kx) > OFFSET_EPS || Math.abs(this.ky) > OFFSET_EPS || Math.abs(this.kz) > OFFSET_EPS
  }

  /** Whether the camera is off its orbit at all, or still easing back onto it. */
  get active(): boolean {
    if (this.flown || this.kept) return true
    if (Math.abs(this.px) > OFFSET_EPS || Math.abs(this.py) > OFFSET_EPS || Math.abs(this.pz) > OFFSET_EPS) return true
    return this.easeMs < EASE_BACK_MS && (Math.abs(this.rx) > OFFSET_EPS || Math.abs(this.ry) > OFFSET_EPS || Math.abs(this.rz) > OFFSET_EPS)
  }

  /** Whether a fly is under way: held, or still coasting out after it was let go (FLY_MIN_VEL). */
  get moving(): boolean {
    return this.flying || this.vel > FLY_MIN_VEL
  }

  /**
   * The view slid by `(dx, dy, dz)` render cells as the camera turned in
   * place in flight (FlightPivot): part of where the view has flown, so the
   * cursor lands where the view now centres. Only asked while flown.
   */
  slide(dx: number, dy: number, dz: number): void {
    this.fx += dx
    this.fy += dy
    this.fz += dz
  }

  /** The cursor box's glide toward the landing, eased, 0..1. */
  get glide(): number {
    return ease(this.glideAt)
  }

  /**
   * One frame of flight: `(ux, uy, uz)` the unit line of sight in render
   * space, `sign` forward or back, `dt` seconds (at most FLY_MAX_DT).
   * FLY_CELLS_PER_SECOND render cells a second, which is the same number of
   * the zoom's cells at every zoom: 2^scaleExp times as many gibsons.
   */
  fly(ux: number, uy: number, uz: number, sign: 1 | -1, dt: number): void {
    if (!this.flying) {
      this.flying = true
      // A pan stays through a fly, as it stays through any move of the cursor (2026-12-03).
      // The last landing's remainder goes on as flown, the camera staying put:
      // taps too short to leave the cursor's cell add up (review of #690, 1).
      this.fx += this.kx; this.fy += this.ky; this.fz += this.kz
      this.kx = this.ky = this.kz = 0
    }
    this.dirSign = sign
    if (ux !== 0 || uy !== 0 || uz !== 0) { this.ux = ux; this.uy = uy; this.uz = uz }
    const cdt = Math.min(Math.max(dt, 0), FLY_MAX_DT)
    // Quadratic ease-in: the ramp fills over FLY_RAMP_S, speed its square.
    this.rampT = Math.min(1, this.rampT + cdt / FLY_RAMP_S)
    this.vel = FLY_CELLS_PER_SECOND * this.rampT * this.rampT
    const d = this.vel * cdt * sign
    this.fx += this.ux * d
    this.fy += this.uy * d
    this.fz += this.uz * d
    this.moved()
  }

  /**
   * The camera moved by the user's hand without the offset changing (an
   * orbit, a pinch, a wheel): that is not rest either, so no landing comes
   * while it goes on, and a glide under way goes back.
   */
  hold(): void {
    this.moved()
  }

  /** A frame with no fly asked for: the next fly is a new one. */
  rest(): void {
    this.flying = false
  }

  /** A pan by `(dx, dy, dz)` render cells. A pan under way stops an ease where it is and goes on from there. */
  pan(dx: number, dy: number, dz: number): void {
    this.bakeEasing()
    this.px += dx
    this.py += dy
    this.pz += dz
    this.moved()
  }

  /**
   * The cursor moved by `(dx, dy, dz)` in render space. A pan stays as it is
   * (arkinox, 2026-12-03: "if I pan the camera to get a better look at
   * something, it snaps back to the center view if i nudge anything one
   * unit"): the camera follows the cursor with the pan kept, so nothing here
   * changes for it. What is flown, kept or still easing, less that move,
   * eases out from here, so the camera starts exactly where it is and goes
   * back to its orbit (plus the pan) about the moved cursor; the landing it
   * might have made is moot. Returns whether it took the move, which is
   * whether the rig owes the camera that move back (ViewFly.ts apply).
   */
  rebase(dx: number, dy: number, dz: number): boolean {
    const t = this.share()
    const easing = this.easeMs < EASE_BACK_MS && (Math.abs(this.rx) > OFFSET_EPS || Math.abs(this.ry) > OFFSET_EPS || Math.abs(this.rz) > OFFSET_EPS)
    if (!this.flown && !this.kept && !easing) return false
    this.rx = this.fx + this.kx + this.rx * t - dx
    this.ry = this.fy + this.ky + this.ry * t - dy
    this.rz = this.fz + this.kz + this.rz * t - dz
    this.fx = this.fy = this.fz = 0
    this.kx = this.ky = this.kz = 0
    this.easeMs = 0
    this.glideAt = 0
    this.glideTo = 0
    this.vel = 0
    this.rampT = 0
    return true
  }

  /** Ease the whole offset back from where it is, the pan too: WALK began, or TV, both first person or watching. */
  release(): void {
    this.foldPan()
    this.rebase(0, 0, 0)
  }

  /** Ease what is flown or kept back from where it is, the pan left alone: a fly that may no longer land. */
  releaseFly(): void {
    this.rebase(0, 0, 0)
  }

  /**
   * Back to the default view (the recentre button, the 0 key): the pan, and
   * what a fly's landing kept, ease out over EASE_BACK_MS, so the camera
   * glides back onto its orbit about the cursor. The orbit's angle and
   * distance stay. Returns whether there was anything to take back.
   */
  recentre(): boolean {
    // With the cursor no longer following the view (lib/viewFly.ts viewFollow), what is flown stays until something
    // takes it: recentre does, so the camera glides back to the cursor wherever it was left (owner item 58).
    const fly = !this.follows && this.flown
    const off = this.panned || this.kept || fly
    this.bakeEasing()
    if (fly) {
      this.px += this.fx; this.py += this.fy; this.pz += this.fz
      this.fx = this.fy = this.fz = 0
      this.stopCoast()
    }
    this.px += this.kx; this.py += this.ky; this.pz += this.kz
    this.kx = this.ky = this.kz = 0
    this.foldPan()
    return off
  }

  /**
   * The fly's own landing (arkinox, 2026-11-12): the camera stays exactly
   * where the flight stopped. What is still flown becomes KEPT, not EASING:
   * the rig takes the landing's move of the cursor off it (keptMove), leaving
   * the view's centre less the cell the cursor landed in, under a cell, held
   * so neither the camera nor what it orbits drifts.
   */
  keep(stop = true): void {
    this.kx += this.fx
    this.ky += this.fy
    this.kz += this.fz
    this.fx = this.fy = this.fz = 0
    this.glideAt = 0
    this.glideTo = 0
    // A held Space or HOP HERE keeps every frame of a fly (scene/ViewFly.ts bring, `stop` false): the fly flies on at
    // its speed rather than starting its ease-in again each frame.
    if (!stop) return
    this.vel = 0
    this.rampT = 0
  }

  /**
   * What a landing kept goes back into what is flown, the camera staying put, as the next fly takes it up (fly): the
   * cursor brought along by a held Space or HOP HERE lands from all of it, not just this frame's flight (scene/ViewFly.ts
   * bring).
   */
  foldKept(): void {
    this.fx += this.kx; this.fy += this.ky; this.fz += this.kz
    this.kx = this.ky = this.kz = 0
  }

  /**
   * What is flown, set outright (render cells): a zoom carries the view's centre to the new zoom rather than landing
   * the cursor there (scene/ViewFly.ts, owner item 58). The fly's speed is left alone.
   */
  setFlown(x: number, y: number, z: number): void {
    this.fx = x
    this.fy = y
    this.fz = z
  }

  /** The fly's landing moved the cursor by `(dx, dy, dz)` render cells: taken off KEPT, so nothing on screen moves. */
  keptMove(dx: number, dy: number, dz: number): void {
    this.kx -= dx
    this.ky -= dy
    this.kz -= dz
  }

  /** A fly let go and still coasting stops where it is (a press, a zoom or BUILD that will not wait for the tail; only asked with no fly key held). */
  stopCoast(): void {
    this.flying = false
    this.vel = 0
    this.rampT = 0
  }

  /** Back on the orbit at once: the rig framed the camera itself (a cut, a re-frame, a zoom). */
  clear(): void {
    this.fx = this.fy = this.fz = 0
    this.px = this.py = this.pz = 0
    this.kx = this.ky = this.kz = 0
    this.rx = this.ry = this.rz = 0
    this.easeMs = EASE_BACK_MS
    this.idleMs = 0
    this.glideAt = 0
    this.glideTo = 0
    this.flying = false
    this.vel = 0
    this.rampT = 0
  }

  /**
   * A zoom (the rig framed the camera itself on the new zoom): everything
   * back on the orbit at once but the pan, which stays as it was in render
   * cells, so the cursor keeps its place off the centre of the screen and
   * the view does not snap back to it (2026-12-03); and an ease back under
   * way (a recentre's glide), which goes on from where it is rather than
   * finishing in one frame.
   */
  clearKeepPan(): void {
    const { px, py, pz, rx, ry, rz, easeMs } = this
    this.clear()
    this.px = px; this.py = py; this.pz = pz
    this.rx = rx; this.ry = ry; this.rz = rz
    this.easeMs = easeMs
  }

  /** A landing the scene cannot make now (the view is no longer one that flies): the box goes back. */
  cancelGlide(): void {
    this.glideTo = 0
  }

  /**
   * Time passes, `dtMs`. Says when the cursor box should start for the
   * landing (LAND_IDLE_MS after anything last moved, only if the view has
   * flown) and when it has got there (LAND_LERP_MS later). A glide that new
   * movement called off goes back the way it came.
   */
  step(dtMs: number): OffsetEvent {
    const dt = Math.max(0, dtMs)
    this.easeMs = Math.min(EASE_BACK_MS, this.easeMs + dt)
    // Let go with speed still on it, the fly coasts: exponential ease-out,
    // moving on down the last line it flew for a short tail. The coast is not
    // rest: the landing's wait starts once it has stopped, which is when the
    // view's centre comes in to just ahead of the camera (ViewFly.ts).
    const coasting = !this.flying && this.vel > FLY_MIN_VEL
    if (coasting) {
      const cdt = Math.min(dt / 1000, FLY_MAX_DT)
      this.vel *= Math.exp(-(dt / 1000) / FLY_DECAY_TAU)
      const d = this.vel * cdt * this.dirSign
      this.fx += this.ux * d
      this.fy += this.uy * d
      this.fz += this.uz * d
      this.idleMs = 0
    } else if (!this.flying && this.vel !== 0) {
      this.vel = 0
      this.rampT = 0
    }
    // A frame that flew or coasted is not rest, however long it took.
    if (!this.flying && !coasting) this.idleMs += dt
    if (this.glideTo === 1) {
      this.glideAt = Math.min(1, this.glideAt + dt / LAND_LERP_MS)
      return this.glideAt >= 1 ? 'land' : 'none'
    }
    if (this.glideAt > 0) {
      this.glideAt = Math.max(0, this.glideAt - dt / LAND_LERP_MS)
      return 'none'
    }
    // Only while the cursor follows the view (lib/viewFly.ts viewFollow; owner item 58 turned it off): else the view
    // stays flown, however long it rests, and the cursor waits where it was left.
    if (this.follows && this.flown && !this.flying && this.idleMs >= LAND_IDLE_MS) {
      this.glideTo = 1
      return 'glide-start'
    }
    return 'none'
  }

  /** The offset to frame now, written into `out`. */
  offset(out: Vec3Out): Vec3Out {
    const t = this.share()
    out.x = this.fx + this.px + this.kx + this.rx * t
    out.y = this.fy + this.py + this.ky + this.ry * t
    out.z = this.fz + this.pz + this.kz + this.rz * t
    return out
  }

  /** How much of EASING is still owed. */
  private share(): number {
    return 1 - ease(this.easeMs / EASE_BACK_MS)
  }

  private moved(): void {
    this.idleMs = 0
    this.glideTo = 0
  }

  private bakeEasing(): void {
    if (this.easeMs >= EASE_BACK_MS) return
    const t = this.share()
    this.px += this.rx * t
    this.py += this.ry * t
    this.pz += this.rz * t
    this.rx = this.ry = this.rz = 0
    this.easeMs = EASE_BACK_MS
  }

  private foldPan(): void {
    this.bakeEasing()
    if (Math.abs(this.px) <= OFFSET_EPS && Math.abs(this.py) <= OFFSET_EPS && Math.abs(this.pz) <= OFFSET_EPS) return
    this.rx = this.px
    this.ry = this.py
    this.rz = this.pz
    this.px = this.py = this.pz = 0
    this.easeMs = 0
  }
}

/** How long a drag's pivot takes to slide between the camera and the view's centre as a fly starts or ends, in ms. */
export const PIVOT_EASE_MS = 300

/**
 * Where a stopped fly's view centre comes in to (arkinox, 2026-11-12: "it
 * tends to appear at the same distance from the camera that it was before
 * the flight. [...] I often fly into a room that I want to look around, but
 * my orbit takes me out of the room immediately"): the slide, into `out`,
 * that brings the target in along the line of sight to `near` ahead of the
 * camera, given `camLessTarget` (the camera less its target). Added to the
 * target alone, the camera stays put and the line it looks down is the same
 * line, so nothing on screen moves. Never pushes a nearer target out.
 */
export function nearShift(camLessTarget: Vec3Out, near: number, out: Vec3Out): Vec3Out {
  const d = Math.hypot(camLessTarget.x, camLessTarget.y, camLessTarget.z)
  const k = d > near ? 1 - near / d : 0
  out.x = camLessTarget.x * k
  out.y = camLessTarget.y * k
  out.z = camLessTarget.z * k
  return out
}

/**
 * What a drag turns the camera about (arkinox, 2026-11-12): "During flight,
 * the center of orbit for the camera should be the camera itself. Make sure
 * it transitions from this to the cursor smoothly without camera jumps."
 *
 * OrbitControls (and drag-to-steer) always turn the camera about its target,
 * the view's centre: the cursor, or in a fly the point as far ahead of the
 * camera as the cursor was when the fly began (until the coast stops and it
 * comes in close: nearShift). In flight that swung the camera round a point
 * out in front. So the rig lets the turn happen, then slides the camera and
 * its target together by `shift`: the camera ends exactly where it started
 * and only the line it looks down has turned, a turn of the head. The target
 * goes round the camera at its same distance, and the fly follows the new
 * line of sight.
 *
 * `weight` is how much of the slide is made: 1 in flight (the pivot is the
 * camera), 0 at rest (the pivot is the view's centre, which a stopped fly has
 * brought in to just ahead of the camera: nearShift), and in between the
 * pivot is that share of the way from the target to the camera, along the
 * line of sight. It eases over PIVOT_EASE_MS as a fly starts and
 * once its coast has stopped, so a drag held across the end of a fly feels
 * its pivot glide out to the cursor rather than switch. Nothing here moves
 * the camera of its own accord: the slide only ever answers a turn, so the
 * frame the weight changes draws exactly what the frame before it would have.
 */
export class FlightPivot {
  private t = 0

  /** A frame of `dtMs`: `moving` while a fly is under way (ViewOffset.moving). Returns the weight. */
  step(moving: boolean, dtMs: number): number {
    const k = Math.max(0, dtMs) / PIVOT_EASE_MS
    this.t = moving ? Math.min(1, this.t + k) : Math.max(0, this.t - k)
    return this.weight
  }

  /** How much of a turn is made about the camera rather than the target, 0..1. */
  get weight(): number {
    return ease(this.t)
  }

  /** Back to turning about the target at once (the rig re-framed the camera). */
  clear(): void {
    this.t = 0
  }

  /**
   * The camera less its target went from `before` to `now` by a turn about
   * the target: the slide, into `out`, that moves the turn's pivot `weight`
   * of the way to the camera when added to both. Only the turn is answered:
   * a change of distance (a pinch, a wheel) is left as OrbitControls made it.
   */
  shift(before: Vec3Out, now: Vec3Out, out: Vec3Out): Vec3Out {
    const w = this.weight
    const lb = Math.hypot(before.x, before.y, before.z)
    const ln = Math.hypot(now.x, now.y, now.z)
    if (w === 0 || lb === 0 || ln === 0) { out.x = 0; out.y = 0; out.z = 0; return out }
    // `now` at the old distance is the turn alone; the slide undoes the
    // camera's swing by `weight` of it.
    const k = lb / ln
    out.x = w * (before.x - now.x * k)
    out.y = w * (before.y - now.y * k)
    out.z = w * (before.z - now.z * k)
    return out
  }
}

/**
 * The cursor box's glide to a fly's landing, as the scene's cursor reads it
 * every frame (Cursor.tsx): while the store's cursor is still `from`, the box
 * is drawn `share` of the way along `(dx, dy, dz)` render cells (the landing
 * cell less the cursor's cell). Once the cursor is anything else, which is
 * the landing, or a move that called the landing off, the box is the
 * cursor's own: the same frame the cursor lands, the box stops being pushed,
 * whichever of the two frame callbacks runs first.
 */
export const cursorGlide: { from: Position | null; dx: number; dy: number; dz: number; share: number } = {
  from: null, dx: 0, dy: 0, dz: 0, share: 0,
}

/**
 * How far the view centres off the cursor, in whole render cells: the
 * terrain window follows the view, not the cursor, while it is flown or
 * panned away (hooks/useViewWindow.ts). Written only when a whole cell
 * changes, so nothing hears it every frame.
 */
interface ViewCentreState { right: number; up: number; out: number }
export const useViewCentre = create<ViewCentreState>(() => ({ right: 0, up: 0, out: 0 }))
export function setViewCentre(right: number, up: number, out: number): void {
  const r = Math.round(right) + 0
  const u = Math.round(up) + 0
  const o = Math.round(out) + 0
  const s = useViewCentre.getState()
  if (s.right !== r || s.up !== u || s.out !== o) useViewCentre.setState({ right: r, up: u, out: o })
}

/**
 * Whether the view is off its default, centred on the cursor: a pan holds it
 * (ViewOffset.panned). The recentre button shows only then (hud/RecentreButton.tsx).
 * Written only when it changes, so nothing re-renders per frame.
 */
interface ViewPanState { panned: boolean }
export const useViewPan = create<ViewPanState>(() => ({ panned: false }))
export function setViewPanned(panned: boolean): void {
  if (useViewPan.getState().panned !== panned) useViewPan.setState({ panned })
}

/**
 * A touch on the scene that has had two fingers on it since its first
 * finger landed: none of its fingers is a tap (scene/sceneEvents.ts drops the
 * scene's clicks), whichever lifts first. Set when the second finger lands,
 * cleared when the first finger of the next touch (or a mouse press) lands
 * (scene/ViewFly.ts installFlyTouches).
 */
export const sceneTouch = { multi: false }

/**
 * Two fingers on the scene: a pinch (their spread changes) is the camera's
 * zoom, which OrbitControls already does; a drag (their midpoint moves) is
 * a pan. Which one is decided from how each finger has moved since the pair
 * formed, and holds for the rest of that pair's touch, so a pan's fingers
 * drifting apart never zoom and a pinch's midpoint drifting never pans:
 *
 * - Both fingers moving (each at least PAIR_STILL_PX): the same way, a pan
 *   once the midpoint has gone PAN_SLOP_PX; otherwise a pinch once the
 *   spread has changed by PINCH_SLOP_PX (or PINCH_SLOP_SHARE of it). When the
 *   second begins well behind the first, the pair is judged afresh from that
 *   moment, once, so the first finger's earlier drift counts for nothing.
 * - One moving, the other still: a pinch only once the spread has changed by
 *   LONE_PINCH_PX, and never a pan. The first finger of a pan is often still
 *   moving from its own drag when the second lands, a beat later; that drift
 *   used to decide a pinch at 8 px, so the pan only came when both fingers
 *   landed and moved at the same instant (arkinox, 2026-12-03: "its so hard
 *   to perfectly time a two finger touch to pan the camera, it always takes
 *   multiple tries"). Now the second finger may land any time while the
 *   first is down.
 *
 * Until it is decided the pair neither pans nor zooms (`undecided`; the rig
 * holds OrbitControls' zoom off), so nothing is done that a pan would have to
 * take back; a pinch, once decided, catches up with the spread since the pair
 * formed. A second finger that lands within STAGGER_UNDO_MS of the first asks
 * the rig to take back the first finger's orbit (takeUndo). One finger is
 * the orbit, three or more are nothing. A mouse drags a pan too (`drag`),
 * with the right button or with Shift held.
 *
 * The drag gathers in CSS pixels until the rig takes it (take), once a frame.
 */
export class PanGesture {
  private points = new Map<number, { x: number; y: number }>()
  /** Where each finger of the pair was when the pair formed (or was judged afresh: judge). */
  private starts = new Map<number, { x: number; y: number }>()
  /** Whether the pair has been judged afresh once already (judge). */
  private rebased = false
  private mode: 'idle' | 'open' | 'pan' | 'pinch' = 'idle'
  private spread0 = 0
  private cx0 = 0
  private cy0 = 0
  private cx = 0
  private cy = 0
  private dx = 0
  private dy = 0
  private mouse = false
  /** The finger that has moved since the pair was last judged, if one has. */
  private fresh: number | null = null
  /** When the touch's first finger landed (ms), for a second that comes a beat later. */
  private firstAt = 0
  /** A second finger came within STAGGER_UNDO_MS: the first finger's orbit is to be taken back. */
  private undoOwed = false
  /** Asked once this touch already: a finger lifted and put back is not a second finger a beat late. */
  private undoAsked = false

  /** A finger lands at (x, y), at `now` ms (only compared with the touch's other landings). */
  down(id: number, x: number, y: number, now = 0): void {
    const was = this.points.size
    this.points.set(id, { x, y })
    if (was === 0) { this.firstAt = now; this.undoOwed = false; this.undoAsked = false }
    else if (was === 1 && this.points.size === 2 && !this.undoAsked && now - this.firstAt <= STAGGER_UNDO_MS) { this.undoOwed = true; this.undoAsked = true }
    this.reopen()
  }

  /** Whether a second finger has just come soon after the first (STAGGER_UNDO_MS): true once, then forgotten. */
  takeUndo(): boolean {
    const owed = this.undoOwed
    this.undoOwed = false
    return owed
  }

  move(id: number, x: number, y: number): void {
    const p = this.points.get(id)
    if (!p) return
    p.x = x
    p.y = y
    if (this.points.size !== 2 || this.mode === 'idle' || this.mode === 'pinch') return
    // A frame's moves come one finger at a time: judge the pair once both
    // have moved (or one twice, the other standing still), so a fast swipe's
    // first finger, a frame ahead of the second, is not read as a spread.
    if (this.fresh === null) { this.fresh = id; return }
    this.fresh = null
    const [a, b] = this.pair()
    const mx = (a.x + b.x) / 2
    const my = (a.y + b.y) / 2
    if (this.mode === 'open') {
      const judged = this.judge(a, b, mx, my)
      if (judged === 'pinch') { this.mode = 'pinch'; return }
      if (judged !== 'pan') return
      // A pan from where the fingers landed: the slop is not lost, so the
      // world stays under them.
      this.mode = 'pan'
      this.cx = this.cx0
      this.cy = this.cy0
    }
    this.dx += mx - this.cx
    this.dy += my - this.cy
    this.cx = mx
    this.cy = my
  }

  up(id: number): void {
    if (!this.points.delete(id)) return
    this.reopen()
  }

  /** Every finger gone at once (the page lost focus, a lost lift). */
  clear(): void {
    this.points.clear()
    this.starts.clear()
    this.mode = 'idle'
    this.dx = this.dy = 0
    this.mouse = false
    this.undoOwed = false
  }

  /** The page says this many fingers are still down after a lift: fewer than counted means a lift was lost. */
  touchesLeft(onScreen: number): void {
    if (onScreen < this.points.size) this.clear()
  }

  /** A mouse pan begins (right button, or Shift with the left) or ends. */
  setMouse(on: boolean): void {
    this.mouse = on
  }

  /** A mouse pan's movement, in CSS pixels. */
  drag(dx: number, dy: number): void {
    if (!this.mouse) return
    this.dx += dx
    this.dy += dy
  }

  /** Two fingers decided on a pan, or the mouse is panning: the zoom stands aside. */
  get panning(): boolean {
    return this.mode === 'pan' || this.mouse
  }

  /** Fingers on the scene now. */
  get fingers(): number {
    return this.points.size
  }

  /** Two fingers decided on a pinch. */
  get pinching(): boolean {
    return this.mode === 'pinch'
  }

  /** How far apart the two fingers are now, in CSS pixels; 0 with any other number down. */
  get spreadNow(): number {
    if (this.points.size !== 2) return 0
    const [a, b] = this.pair()
    return Math.hypot(a.x - b.x, a.y - b.y)
  }

  /** Two fingers down that have not yet shown a pan or a pinch: the zoom waits. */
  get undecided(): boolean {
    return this.mode === 'open'
  }

  /** The pan gathered since the last take, in CSS pixels, into `out`; true if there was any. */
  take(out: { x: number; y: number }): boolean {
    out.x = this.dx
    out.y = this.dy
    this.dx = this.dy = 0
    return out.x !== 0 || out.y !== 0
  }

  /** A pair landing (or what is left after a lift) starts undecided; anything but two fingers is nothing. */
  private reopen(): void {
    this.fresh = null
    this.starts.clear()
    this.rebased = false
    if (this.points.size !== 2) { this.mode = 'idle'; return }
    const [a, b] = this.pair()
    this.spread0 = Math.hypot(a.x - b.x, a.y - b.y)
    this.cx0 = (a.x + b.x) / 2
    this.cy0 = (a.y + b.y) / 2
    for (const [id, p] of this.points) this.starts.set(id, { x: p.x, y: p.y })
    this.mode = 'open'
  }

  /** The undecided pair `a`, `b` (midpoint mx, my) as it stands: a pan, a pinch, or not yet (see the class). */
  private judge(a: { x: number; y: number }, b: { x: number; y: number }, mx: number, my: number): 'pan' | 'pinch' | null {
    const [sa, sb] = [...this.starts.values()]
    if (!sa || !sb) return null
    const ax = a.x - sa.x, ay = a.y - sa.y
    const bx = b.x - sb.x, by = b.y - sb.y
    const ta = Math.hypot(ax, ay)
    const tb = Math.hypot(bx, by)
    const change = Math.abs(Math.hypot(a.x - b.x, a.y - b.y) - this.spread0)
    const slow = Math.min(ta, tb)
    const fast = Math.max(ta, tb)
    if (slow < PAIR_STILL_PX) return change > LONE_PINCH_PX ? 'pinch' : null
    // The still finger has just begun to move, well behind the other: what
    // the other did alone (the first finger's drift from its own drag) is
    // forgotten, once, and the pair is judged from here. Nothing was done
    // meanwhile (undecided), so there is nothing to take back.
    if (!this.rebased && fast > 2 * slow) {
      this.rebased = true
      this.spread0 = Math.hypot(a.x - b.x, a.y - b.y)
      this.cx0 = mx
      this.cy0 = my
      this.starts.clear()
      for (const [id, p] of this.points) this.starts.set(id, { x: p.x, y: p.y })
      return null
    }
    // Both moving: the same way is a pan, apart or together a pinch.
    if (ax * bx + ay * by > 0) return Math.hypot(mx - this.cx0, my - this.cy0) > PAN_SLOP_PX ? 'pan' : null
    return change > Math.max(PINCH_SLOP_PX, this.spread0 * PINCH_SLOP_SHARE) ? 'pinch' : null
  }

  private pair(): [{ x: number; y: number }, { x: number; y: number }] {
    const it = this.points.values()
    return [it.next().value!, it.next().value!]
  }
}
