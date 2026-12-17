/**
 * panelPose.ts - where the held launch panel is (owner, 2026-12-17: "make it behave exactly like the hammer: a default
 * consistent position, but when you hold launch, the pad move upward and tilts to face the user more directly ... when
 * you let go of launch, it returns downward to its resting position"). Pure: the hold's state and the time in, a pose
 * out; terrain/HeldLaunchPanel.tsx puts the panel there in front of its camera.
 *
 * One rest pose and one lifted pose, the same rule at every size, as the held Compiler's (lib/blueprint/hammerAnim.ts
 * POSE_IDLE): no breakpoints, no media queries, nothing that looks for the buttons. Its place is measured from the
 * screen's bottom right corner in its own widths, and its width is a share of the screen's height, so a resize slides
 * it smoothly or not at all; on a phone held upright it stands a little higher (narrowness), eased with the
 * window's shape. The panel is low in the bottom
 * right corner, about the carried block's size, lying back so its light, its switch and its button face up at you; its
 * foot may go past the screen's edge. While LAUNCH is held it comes up a little, nearer, and turns a little more
 * toward you, never square to the screen; let go, it goes back down. Up eases out with a small overshoot, as the
 * hammer comes forward for a smash (easeOutBack); down eases out, as the hammer goes back after a let-go
 * (easeOutCubic, CANCEL_MS). With reduced motion, up and down are both smooth, with no overshoot.
 *
 * The rest place keeps the light and the switch clear of JUMP, DOWN and LAUNCH on a phone (390x844, 412x915), the
 * unfolded foldable (884x925) and a laptop (1440x900); scripts/swarm-panel-layout.mjs checks it in the real app, at
 * rest and lifted.
 */

import { CANCEL_MS, easeOutBack, easeOutCubic, smooth } from '../blueprint/hammerAnim'

/**
 * The panel's pose. `right` and `up`: its plate's middle, in from the screen's right edge and up from its foot, in
 * plate widths, and `narrowUp` more on a phone held upright, where the hotbar runs the whole width under it. `size`:
 * the plate's width on the screen, as a share of the screen's height (the hammer's size is a
 * share of the height too), held between SIZE_MIN and SIZE_MAX px. Angles in radians: `pitch` lays its top away from
 * you (negative: lying back), `yaw` turns it about its upright, `roll` leans it in the plane of the screen.
 */
export interface PodPose {
  right: number
  up: number
  /** On a tall narrow screen (a phone upright), this much higher, in plate widths (NARROW_FROM). */
  narrowUp: number
  size: number
  pitch: number
  yaw: number
  roll: number
}

const DEG = Math.PI / 180

/** At rest: low in the corner, its foot past the screen's edge, lying back so its light, switch and button face up at you. */
export const POD_REST: Readonly<PodPose> = { right: 0.8, up: 0.36, narrowUp: 0.38, size: 0.125, pitch: -48 * DEG, yaw: -8 * DEG, roll: 4 * DEG }
/** LAUNCH held: up a little, a little larger (nearer), turned more toward you, never square to the screen. */
export const POD_LIFTED: Readonly<PodPose> = { right: 0.74, up: 0.7, narrowUp: 0.38, size: 0.138, pitch: -22 * DEG, yaw: -5 * DEG, roll: 2 * DEG }

/**
 * How narrow the screen is, 1 on a phone held upright (as wide as NARROW_FROM of its height, or narrower) down to 0 on
 * a screen NARROW_TO of its height wide or wider, eased between: a smooth slide with the window's shape, as the
 * hammer's forward poses keep to a column on a wide screen (HeldCompiler.tsx COLUMN), never a step.
 */
export const NARROW_FROM = 0.55
export const NARROW_TO = 0.85
export function narrowness(w: number, h: number): number {
  return 1 - smooth((w / h - NARROW_FROM) / (NARROW_TO - NARROW_FROM))
}

/** The plate's width on the screen is never under or over these, px. */
export const SIZE_MIN = 112
export const SIZE_MAX = 176

/** How long the lift takes, and the way back down (the hammer's own let-go, CANCEL_MS). */
export const LIFT_MS = 420
export const DROP_MS = CANCEL_MS
/** The lift's overshoot (easeOutBack's): a touch, as something light comes up into your view. */
export const LIFT_OVER = 1.1

/** The lift's state: where it is going (1 up, 0 down), when it set off, from how far up. */
export interface LiftTrack {
  to: 0 | 1
  at: number
  from: number
}

export const newLift = (): LiftTrack => ({ to: 0, at: -Infinity, from: 0 })

/** How far up the panel is at `now`, 0 at rest and 1 lifted (a little past 1 in the overshoot). */
export function liftAt(t: LiftTrack, now: number, calm: boolean): number {
  if (t.to === 1) {
    const k = (now - t.at) / LIFT_MS
    return t.from + (1 - t.from) * (calm ? smooth(k) : easeOutBack(k, LIFT_OVER))
  }
  const k = (now - t.at) / DROP_MS
  return t.from * (1 - (calm ? smooth(k) : easeOutCubic(k)))
}

/** Whether the lift is still moving at `now`. */
export function liftMoving(t: LiftTrack, now: number): boolean {
  return now - t.at < (t.to === 1 ? LIFT_MS : DROP_MS)
}

/** Sets the lift going to `to` at `now`, from wherever it is; nothing when it is already going there. */
export function liftToward(t: LiftTrack, to: 0 | 1, now: number, calm: boolean): void {
  if (t.to === to) return
  t.from = Math.min(1, Math.max(0, liftAt(t, now, calm)))
  t.to = to
  t.at = now
}

/** The pose `lift` of the way from rest to lifted, written into `out`. */
export function podPose(lift: number, out: PodPose): PodPose {
  const a = POD_REST, b = POD_LIFTED
  out.right = a.right + (b.right - a.right) * lift
  out.up = a.up + (b.up - a.up) * lift
  out.narrowUp = a.narrowUp + (b.narrowUp - a.narrowUp) * lift
  out.size = a.size + (b.size - a.size) * lift
  out.pitch = a.pitch + (b.pitch - a.pitch) * lift
  out.yaw = a.yaw + (b.yaw - a.yaw) * lift
  out.roll = a.roll + (b.roll - a.roll) * lift
  return out
}

/** The plate's width on a screen `h` px tall, px. */
export function podSize(pose: PodPose, h: number): number {
  return Math.min(SIZE_MAX, Math.max(SIZE_MIN, pose.size * h))
}

/** Where the plate's middle is on a `w` by `h` screen, px from its top left corner, written into `out` when given. */
export function podSpot(pose: PodPose, w: number, h: number, out: [number, number] = [0, 0]): [number, number] {
  const s = podSize(pose, h)
  out[0] = w - pose.right * s
  out[1] = h - (pose.up + pose.narrowUp * narrowness(w, h)) * s
  return out
}

/** podPlace's own spot, written every call: a frame makes no object. */
const SPOT: [number, number] = [0, 0]

/** The panel in its camera's space: its middle and its scale (the plate is one unit wide). */
export interface PodPlace { x: number; y: number; z: number; scale: number }

/**
 * The panel placed for a camera at the origin looking down -z with an upright field of view whose half tangent is
 * `halfTan`, on a canvas reaching `bleed` px past every edge of a `w` by `h` screen (styles.css .terrain-held--pod),
 * `depth` in front of the eye. Its middle lands on podSpot, its plate podSize wide.
 */
export function podPlace(pose: PodPose, w: number, h: number, bleed: number, halfTan: number, depth: number, out: PodPlace): PodPlace {
  const cw = w + 2 * bleed, ch = h + 2 * bleed
  const perUnit = ch / (2 * depth * halfTan)
  podSpot(pose, w, h, SPOT)
  const sx = SPOT[0], sy = SPOT[1]
  out.x = (sx + bleed - cw / 2) / perUnit
  out.y = (ch / 2 - (sy + bleed)) / perUnit
  out.z = -depth
  out.scale = podSize(pose, h) / perUnit
  return out
}
