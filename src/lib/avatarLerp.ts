/**
 * avatarLerp.ts: how every avatar gets from where it was to where it is.
 *
 * One duration and one helper for all of them (arkinox, 2026-10-12: "All
 * avatar movement should LERP. Also, slow down the lerp a bit and tie it to a
 * single constant we can adjust to taste"). Your own avatar (and a spectated
 * one, which is drawn in its place) glides through scene/Travel.tsx; everyone
 * else, targets and passers-by, through scene/OtherAvatar.tsx. Both use
 * AvatarLerp, so nobody can move at a different pace from anybody else.
 *
 * What is animated is an OFFSET from where the avatar now really stands, in
 * render cells, never the position itself: the store moves in one step, the
 * avatar is drawn at its new place plus this offset, and the offset decays to
 * zero. On the frame a move lands the offset is exactly "where it was minus
 * where it is", so the avatar is drawn where it was and nowhere else; it then
 * travels, and is at the destination only when it arrives (arkinox,
 * 2026-10-12: "The avatar shouldn't be at the destination until it LERPS
 * there"). An offset is also blind to the render frame shifting under it
 * (your own hop moves everyone's render coordinates), so another avatar's
 * glide survives you moving mid-flight.
 */

import { ANCHOR_EVERY_MS } from './walkAnchor'
import { FLUID_RUN_SPEED } from './fluidWalk'
import { SHIP_CRUISE_MAX } from './ships/shipDef'
import { MAX_SCALE_EXP } from './space'

/**
 * How long one avatar move takes to draw, in milliseconds. The knob to turn.
 *
 * Before 2026-10-12 only your own avatar moved, and its duration scaled with
 * distance: 220 ms plus 45 ms per render cell, capped at 900 ms (a one-cell
 * hop 265 ms, a five-cell hop 445 ms). Now it is one fixed duration for
 * every avatar and every distance, about twice the short hops a sweep is made
 * of, so a moving avatar can be followed by eye (arkinox, 2026-10-12).
 */
export const AVATAR_LERP_MS = 600

/**
 * A move longer than this many render cells is drawn as a cut, not a glide:
 * its start is outside the drawn world, so nobody would see the flight.
 */
export const AVATAR_SNAP_CELLS = 400

/**
 * The most of a glide one drawn frame may cover, in milliseconds, for a lerp
 * made with `catchUp` (your own avatar's, scene/Travel.tsx): a sixth of it,
 * so that glide is always drawn in at least six frames. It runs on the clock,
 * so at ten frames a second or more it takes AVATAR_LERP_MS; but a frame that
 * comes late (a shader compiling, a bag opening, the tab hidden) no longer
 * spends the whole glide unseen. Everyone else's glides stay on the clock
 * alone, so Cyberspace TV's avatars keep tape time. The owner's first hop drew no glide frame at
 * all: the frames around the landing took 280 to 1,050 ms (owner, 2026-11-12:
 * "I never see the animation it seems to just freeze for a second").
 */
export const MAX_GLIDE_STEP_MS = 100

export type Vec3 = [number, number, number]

/**
 * The longest a glide is drawn over, ms: the time between two movement
 * actions of a walk that keeps moving (lib/walkAnchor.ts ANCHOR_EVERY_MS,
 * 10 s) and a little more, since a walk's actions are signed to the second.
 */
export const AVATAR_GLIDE_MAX_MS = ANCHOR_EVERY_MS + 1_000

/**
 * How long another avatar's move is drawn over, ms (movement anchoring,
 * arkinox, RULED 2026-12-18). A walk publishes a movement action when it
 * stops, every 10 s while it keeps moving and at walls, so a walk seen from
 * outside is a few long moves instead of a hop every second and a half.
 * Drawn in AVATAR_LERP_MS each, a walker would dash 10 s of walking in 0.6 s
 * and stand still for nine: a move that follows the one before it within
 * AVATAR_GLIDE_MAX_MS is drawn over the time between the two (`sinceMs`,
 * their signing times apart), at an even pace, so the walk is seen at about
 * the pace it was walked and arrives as the next comes in. Anything else,
 * a hop after a while standing still or the first move seen, is the usual
 * AVATAR_LERP_MS glide.
 */
export function glideMsFor(sinceMs: number | null, steps: number | null = null, kind: string | null = null): number {
  if (sinceMs === null || !Number.isFinite(sinceMs) || sinceMs <= AVATAR_LERP_MS || sinceMs > AVATAR_GLIDE_MAX_MS) return AVATAR_LERP_MS
  // Only a move that looks like a walk's: a hop or a sidestep (what WALK publishes), no faster than a walk goes. Two
  // quick long HOPs are placed as they always were, not crawled across the screen.
  if (kind !== null && !WALK_KINDS.has(kind)) return AVATAR_LERP_MS
  if (steps !== null && !(steps / (sinceMs / 1000) <= WALK_GLIDE_MAX_SPEED)) return AVATAR_LERP_MS
  return sinceMs
}

/**
 * How long a move is, in the walker's own steps (null past what a float holds
 * well: never a walk). A walker zoomed out steps 2^scaleExp gibsons at a time
 * (store/walkFluid.ts stepGibsons), so every move it makes is a whole number
 * of those on each axis: the step is read off the move as the largest power
 * of two dividing all of it (stepOf), and a walk zoomed out glides as one at
 * zoom 0 does (glideMsFor's speed is in steps a second). No coarser than
 * `maxStep`, the step the same avatar's move before read as: a walker's
 * moves all read as its step or coarser, so a walk zoomed out keeps its
 * step from move to move, while a HOP whose length happens to be a large
 * power of two, after a move that was not, reads in the earlier, finer step
 * and is far too fast to glide.
 */
export function walkStepsBetween(dx: bigint, dy: bigint, dz: bigint, maxStep: number = Number.POSITIVE_INFINITY): number | null {
  const d = Math.hypot(Number(dx), Number(dy), Number(dz))
  if (!Number.isFinite(d)) return null
  return d / Math.min(stepOf(dx, dy, dz), Math.max(1, maxStep))
}

/** The largest power of two dividing every component (up to 2^MAX_SCALE_EXP, WALK's farthest zoom): the walker's step, gibsons. */
export function stepOf(dx: bigint, dy: bigint, dz: bigint): number {
  let k = 0
  while (k < MAX_SCALE_EXP) {
    const m = 1n << BigInt(k + 1)
    if (dx % m !== 0n || dy % m !== 0n || dz % m !== 0n) break
    k++
  }
  return 2 ** k
}

/** The action types a walk publishes (store/useWalk.ts): only these glide at a walk's pace. */
const WALK_KINDS: ReadonlySet<string> = new Set(['hop', 'sidestep'])

/**
 * The fastest a move may go and still glide at a walk's pace, in the
 * walker's own steps a second (walkStepsBetween; gibsons at zoom 0): twice the run (lib/fluidWalk.ts FLUID_RUN_SPEED), room for a
 * running jump or a fall closing a segment early; or, when it is more, a
 * ship's fastest throttle step and a tenth (lib/ships/shipDef.ts
 * SHIP_CRUISE_MAX): a ship is a walk that goes faster, publishing the same
 * actions 10 s apart, so its cruise is seen as a flight and not a dash every
 * 10 s. A ship's afterburner is faster than this, and 10 s of it is longer
 * than AVATAR_SNAP_CELLS: seen from outside it is a HOP. Anything faster is a HOP.
 */
export const WALK_GLIDE_MAX_SPEED = Math.max(2 * FLUID_RUN_SPEED, SHIP_CRUISE_MAX * 1.1)

/**
 * The share of a move still to go at `t` (0 at the start, 1 at the end):
 * 1 down to 0, eased out (cubic), so the avatar leaves briskly and settles
 * onto its destination rather than stopping dead on it.
 */
export function lerpRemaining(t: number): number {
  if (t <= 0) return 1
  if (t >= 1) return 0
  const k = 1 - t
  return k * k * k
}

/** One avatar's glide: the offset from its true place to where it is drawn. */
export class AvatarLerp {
  private from: Vec3 = [0, 0, 0]
  private startedAt: number | null = null
  /** How long this glide takes, ms: AVATAR_LERP_MS, or longer for a walk seen from outside (glideMsFor), drawn at an even pace. */
  private ms = AVATAR_LERP_MS
  /** When the glide was last looked at (a frame drew it), to tell a late frame (MAX_GLIDE_STEP_MS). */
  private lastAt: number | null = null
  /** Whether a late frame holds the glide back (MAX_GLIDE_STEP_MS) rather than skipping it. */
  private readonly catchUp: boolean

  /** `catchUp`: a late frame never covers more than MAX_GLIDE_STEP_MS of the glide (your own avatar's). */
  constructor(opts: { catchUp?: boolean } = {}) {
    this.catchUp = opts.catchUp === true
  }

  /**
   * The avatar just moved. `was` is where it was drawn before, as an offset
   * from where it now truly stands (old place minus new place, in render
   * cells). A move that lands mid-glide starts from wherever the avatar is
   * drawn right now, so a quick run of moves never jumps. `startAt`, when
   * later than `now`, holds the avatar where it was until then (the camera is
   * still easing into place for it: lib/hopStage.ts holdGlide). `ms`, how
   * long it takes (glideMsFor): past AVATAR_LERP_MS it goes at an even pace,
   * as a walk does, rather than eased out.
   */
  move(was: Vec3, now: number, startAt: number = now, ms: number = AVATAR_LERP_MS): void {
    const cur = this.offset(now)
    const x = cur[0] + was[0], y = cur[1] + was[1], z = cur[2] + was[2]
    if ((x === 0 && y === 0 && z === 0) || Math.hypot(x, y, z) > AVATAR_SNAP_CELLS) { this.clear(); return }
    this.from = [x, y, z]
    this.startedAt = Math.max(now, startAt)
    this.lastAt = now
    this.ms = Math.max(AVATAR_LERP_MS, ms)
  }

  /**
   * Note a look at the glide at `now`. Of the time since the last look, only
   * MAX_GLIDE_STEP_MS counts toward the glide: the rest of a late frame's
   * wait is held back, so the glide picks up where it was last drawn.
   */
  private advance(now: number): void {
    if (!this.catchUp || this.startedAt === null) return
    if (this.lastAt !== null && now > this.lastAt) {
      const glided = now - Math.max(this.lastAt, this.startedAt)
      if (glided > MAX_GLIDE_STEP_MS) this.startedAt += glided - MAX_GLIDE_STEP_MS
    }
    if (this.lastAt === null || now > this.lastAt) this.lastAt = now
  }

  /**
   * The zoom changed mid-glide by `factor` (2^(old - new) exponents): the
   * offset is in render cells, so it is the same journey only rescaled by
   * that much. Cyberspace TV zooms while its avatars move (lib/tv/zoom.ts).
   */
  rescale(factor: number): void {
    if (this.startedAt === null || !Number.isFinite(factor) || factor <= 0) return
    this.from = [this.from[0] * factor, this.from[1] * factor, this.from[2] * factor]
  }

  /** Stop wherever it is: a cut (another chain, a scrub), not a journey. */
  clear(): void {
    this.from = [0, 0, 0]
    this.startedAt = null
    this.lastAt = null
  }

  /** Whether a glide is under way, or held to start, at `now`. */
  moving(now: number): boolean {
    this.advance(now)
    return this.startedAt !== null && now - this.startedAt < this.ms
  }

  /**
   * The offset to draw at `now`, written into `out` (allocation free, since
   * this runs every frame for every avatar) and returned. Zero once arrived.
   */
  offset(now: number, out: Vec3 = [0, 0, 0]): Vec3 {
    if (this.startedAt === null) { out[0] = 0; out[1] = 0; out[2] = 0; return out }
    this.advance(now)
    const t = (now - this.startedAt) / this.ms
    // An even pace for a long glide (a walk seen from outside), eased out for the usual one.
    const k = this.ms > AVATAR_LERP_MS ? Math.max(0, Math.min(1, 1 - t)) : lerpRemaining(t)
    if (k === 0) this.clear()
    out[0] = this.from[0] * k + 0
    out[1] = this.from[1] * k + 0
    out[2] = this.from[2] * k + 0
    return out
  }
}
