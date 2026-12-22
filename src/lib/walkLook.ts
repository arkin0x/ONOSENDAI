/**
 * WALK's look: how far a drag turns your head, and the short coast after it.
 *
 * In WALK the camera sits in the avatar (scene/Scene.tsx Rig), so a drag is
 * turning your head, not orbiting. It used to go through OrbitControls, which
 * scales a drag by the canvas HEIGHT and was updated twice a frame (by drei
 * and by the rig) while the rig put the line of sight back after one of them:
 * most of every drag was thrown away. Measured 2026-10-23, a drag across the
 * whole screen turned about 199 degrees on a 1280x720 desktop and only 59 on
 * a 412x915 phone (arkinox: "it takes wayyyy to much dragging to look around
 * while in WALK mode. We need to turn up the sensitivity about 10x").
 *
 * Now the rig owns WALK's look outright. Every drag, from the scene or from
 * anything else that turns the view (walkLookBy), lands here in CSS pixels,
 * and the rig spends it frame by frame. The gain is set per screen WIDTH, so
 * a swipe across the screen turns the same on a phone and on a desktop, and
 * one pixel turns the same up and down as across.
 */

import type { ViewAxes } from './space'

/** A drag across the whole screen turns your head this far. The one number to tune. */
export const WALK_LOOK_DEG_PER_WIDTH = 360

/**
 * The look's coast, in seconds: what is left of a drag halves about every
 * 45 ms, near the coast OrbitControls' damping gave WALK before. Exponential,
 * so it never passes where the drag was going and does not change with frame
 * rate; every pixel dragged is spent in the end.
 */
export const WALK_LOOK_TAU_S = 0.065

/** Radians of turn per CSS pixel of drag on a screen `widthPx` wide. */
export function lookRadPerPx(widthPx: number): number {
  return (WALK_LOOK_DEG_PER_WIDTH * Math.PI) / 180 / Math.max(1, widthPx)
}

/**
 * LOOK, the ball in WALK's corner (hud/WalkLookSphere.tsx): a drag across
 * the ball turns your head this far, on every screen (arkinox, 2026-11-02:
 * "more sensitive than normal dragging on the screen, or it is only an
 * affordance"). Set per ball width, not per screen width as the scene's
 * drag is, because the ball is the same size on every screen: a gain per
 * screen pixel turned a drag across it 336 degrees on a 360px phone and 111
 * on a phone on its side (review of #588). 300 was about what a 412px phone
 * had, and it was too touchy (arkinox, 2026-11-13: "needs its sensitivity
 * reduced by about 50% ... hopefully its still higher than the default"), so
 * 150: on the 112px ball about 1.3 degrees a pixel, still more than a drag on
 * the scene on any screen 360px wide or more (1 degree a pixel there, less on
 * anything wider). The drag can carry on past the ball for more.
 */
export const WALK_LOOK_SPHERE_DEG_PER_BALL = 150

/** Radians of turn per CSS pixel of drag on a LOOK ball `ballPx` wide. */
export function sphereRadPerPx(ballPx: number): number {
  return (WALK_LOOK_SPHERE_DEG_PER_BALL * Math.PI) / 180 / Math.max(1, ballPx)
}

/** Below this much left to turn, the coast ends and the rest is spent at once: pixels for the scene's drag, radians for LOOK's. */
const SPENT_PX = 0.01
const SPENT_RAD = 1e-5

/** A drag still to be spent, coasting out (WALK_LOOK_TAU_S). */
interface Pending { x: number; y: number; spent: number }
/** The scene's drags, in CSS pixels the rig turns at the screen's width. */
const scenePending: Pending = { x: 0, y: 0, spent: SPENT_PX }
/** LOOK's drags, already in radians. */
const spherePending: Pending = { x: 0, y: 0, spent: SPENT_RAD }

function add(p: Pending, dx: number, dy: number): void {
  if (!Number.isFinite(dx) || !Number.isFinite(dy)) return
  p.x += dx
  p.y += dy
}

/**
 * The part of a drag still to come that this frame turns, `dt` seconds
 * after the last: a share that only grows with dt and never passes one.
 */
function take(p: Pending, dt: number): [number, number] {
  if (p.x === 0 && p.y === 0) return [0, 0]
  const k = dt > 0 ? 1 - Math.exp(-dt / WALK_LOOK_TAU_S) : 0
  let x = p.x * k
  let y = p.y * k
  if (k > 0 && Math.abs(p.x) < p.spent && Math.abs(p.y) < p.spent) { x = p.x; y = p.y }
  p.x -= x
  p.y -= y
  return [x, y]
}

/** Turn WALK's view by a drag of dx, dy CSS pixels, in the senses a drag on the scene has always turned it. */
export function walkLookBy(dx: number, dy: number): void {
  add(scenePending, dx, dy)
}

/**
 * How long a finger that is turning the view keeps the turn after its last
 * move, in ms (owner, 2026-12-17: a finger holding SURVEY, SMASH, JUMP or
 * DOWN drags to look too; terrain/holdLook.ts). Two fingers turning at once
 * would add up and turn twice as far, so one finger turns at a time: the one
 * already turning keeps it while it moves, and another finger's drag turns
 * nothing until that one lifts or rests this long. Short enough that a
 * thumb taking over never waits, long enough to span a moving finger's
 * pointermoves (about 8 to 17 ms apart).
 */
export const LOOK_FINGER_KEEP_MS = 120

/** The pointer turning the view now (walkLookByPointer; null for none) and when it last moved: updated in place, every move. */
const looker: { id: number | null; at: number } = { id: null, at: 0 }

/**
 * Turn WALK's view by pointer `id`'s drag of dx, dy CSS pixels, as
 * walkLookBy, unless another pointer is turning it (LOOK_FINGER_KEEP_MS).
 * Returns whether it turned. The caller keeps its own last position either
 * way, so a finger that takes the turn over goes on from where it is, no jump.
 */
export function walkLookByPointer(id: number, dx: number, dy: number, now: number = performance.now()): boolean {
  if (looker.id !== null && looker.id !== id && now - looker.at < LOOK_FINGER_KEEP_MS) return false
  looker.id = id
  looker.at = now
  walkLookBy(dx, dy)
  return true
}

/** Pointer `id` lifted (or its drag ended): another finger may turn the view at once. */
export function walkLookPointerDone(id: number): void {
  if (looker.id === id) looker.id = null
}

/** This frame's share of the scene's drags, in CSS pixels (lookRadPerPx turns them). */
export function takeWalkLook(dt: number): [number, number] {
  return take(scenePending, dt)
}

/**
 * Turn WALK's view by a drag of dx, dy CSS pixels on a LOOK ball `ballPx`
 * wide, in the scene's senses: across the whole ball is
 * WALK_LOOK_SPHERE_DEG_PER_BALL, whatever the screen.
 */
export function walkLookSphereBy(dx: number, dy: number, ballPx: number): void {
  const k = sphereRadPerPx(ballPx)
  add(spherePending, dx * k, dy * k)
}

/** Turn WALK's view by `rad`, positive to the right: the stick steering behind you (store/followView.ts steerNow). */
export function walkSteerBy(rad: number): void {
  add(spherePending, rad, 0)
}

/** This frame's share of LOOK's drags, in radians. */
export function takeWalkLookRad(dt: number): [number, number] {
  return take(spherePending, dt)
}

/**
 * A turn of the walker's facing about its up, in radians, by a moving object
 * that carries it (store/useWalk.ts, the ride: a turntable turns you with
 * it), not yet taken by the rig: right-handed about `axis` in cyberspace
 * axes (any length; a turn about another up than the last one asked
 * replaces it). The rig turns the line it looks down by it, all at once, in
 * the frame it takes it (takeWalkTurn).
 */
const turnPending = { rad: 0, axis: [0, 1, 0] as [number, number, number] }

/** Turn WALK's facing by `rad` about the cyberspace vector `axis` (the walker's up). */
export function walkTurnBy(rad: number, axis: readonly number[]): void {
  if (!Number.isFinite(rad)) return
  const same = axis[0] === turnPending.axis[0] && axis[1] === turnPending.axis[1] && axis[2] === turnPending.axis[2]
  if (!same) { turnPending.rad = 0; turnPending.axis = [axis[0], axis[1], axis[2]] }
  turnPending.rad += rad
}

/** The turn asked since the last frame (walkTurnBy), once: radians and the cyberspace axis, or null for none. */
export function takeWalkTurn(): { rad: number; axis: readonly [number, number, number] } | null {
  if (turnPending.rad === 0) return null
  const out = { rad: turnPending.rad, axis: turnPending.axis }
  turnPending.rad = 0
  return out
}

/** Forget a drag not yet spent: leaving WALK must not turn the view outside it. */
export function clearWalkLook(): void {
  scenePending.x = 0
  scenePending.y = 0
  spherePending.x = 0
  spherePending.y = 0
  turnPending.rad = 0
  looker.id = null
}

/**
 * A way to face, asked for by something that stages the scene (the tour's
 * green box: tutorial/mainView.ts face-box), in cyberspace axes, any length:
 * the next frame of WALK turns your head that way at once (scene/Scene.tsx
 * Rig takes it with takeWalkFace), and from then on the look is yours again.
 * Kept until a frame of WALK takes it or it is asked away (null), so one asked
 * a moment before WALK opens (MAIN opening) is not lost to the walk's own
 * start, which forgets drags (clearWalkLook) but not this.
 */
let faceAsk: { x: number; y: number; z: number } | null = null

/** Face along `dir` (cyberspace x, y, z) on the next frame of WALK; null asks nothing. A zero or non-finite direction asks nothing. */
export function faceWalkToward(dir: { x: number; y: number; z: number } | null): void {
  if (dir === null) { faceAsk = null; return }
  const len = Math.hypot(dir.x, dir.y, dir.z)
  faceAsk = Number.isFinite(len) && len > 0 ? { x: dir.x / len, y: dir.y / len, z: dir.z / len } : null
}

/** Whether a facing is asked and not yet taken. */
export function walkFacePending(): boolean {
  return faceAsk !== null
}

/**
 * The asked facing, once, as the rig's line of sight wants it: render space
 * through `axes` (the view's right, up and out), pointing from the eye back
 * to the camera (the camera looks along its negation). Null when nothing is asked.
 */
export function takeWalkFace(axes: ViewAxes): [number, number, number] | null {
  const f = faceAsk
  if (!f) return null
  faceAsk = null
  const out: [number, number, number] = [0, 0, 0]
  const basis = [axes.right, axes.up, axes.out]
  for (let i = 0; i < 3; i++) out[i] = -basis[i].dir * f[basis[i].axis] || 0
  return out
}
