/**
 * stallDt.ts: how much of a long frame what your hands drive (WALK's look,
 * fluid WALK's motion, the camera's follow) may spend at once.
 *
 * A frame after a main-thread stall comes 0.3 to 0.6 s after the one before
 * (owner's desktop diag, 2026-12-04: the hedge maze, a stall every 5 to 15 s).
 * Spent whole, that one frame turned your head by everything the mouse did in
 * the stall and walked you up to a quarter of a second at once: "my rotation
 * suddenly accelerated, putting me looking far further than expected ... a
 * sudden movement jump where I feel like I glitched in a direction". Now a
 * frame far longer than the frames before it is cut to a few of theirs. The
 * look still spends every pixel, over the next frames; fluid WALK walks a
 * little less, as a game does through a hitch. The chain is untouched: a
 * move is signed where the walker really crosses, and nothing signed is
 * hidden or undone.
 *
 * A device that is simply slow is not cut: its frames are all long, the
 * running average follows them, and up to STALL_DT_MAX it keeps real time.
 * One that turns slow all at once (a phone throttling) is caught up with
 * after STALL_ADAPT_FRAMES frames over the cut, or STALL_ADAPT_S seconds of
 * them, whichever comes first. With nothing to compare it with, the first
 * frame is spent whole (up to STALL_DT_MAX), as before, and starts the average.
 *
 * The walk's own clock (walkNow) is real time less what stalls cut, so a fall
 * or a jump (store/useWalk.ts) and the walk across (store/walkFluid.ts) lose
 * the same stretch of a stall: a running jump that stalls in the air lands
 * where it would have, not short with the fall signed.
 */

/** The least a frame may spend, in seconds: three frames at 60 a second, so a 30 fps screen is never cut. */
export const STALL_DT_MIN = 0.05
/** The most a frame may spend, in seconds, however slow the frames are: a hidden tab coming back. */
export const STALL_DT_MAX = 0.25
/** A frame may spend this many times the running average of the frames before it. */
const STALL_DT_TIMES = 2.5
/** How fast the running average follows the frames: a tenth of the way each frame. */
const FOLLOW = 0.1

/** Frames over the cut in a row after which the frames are taken to be this slow now, not stalled. */
export const STALL_ADAPT_FRAMES = 3
/** ... or this many seconds of them in a row. */
export const STALL_ADAPT_S = 1

/** One driver's running average of what its frames spent, in seconds (null before its first frame), and the frames over the cut in a row. */
export interface StallClamp { avg: number | null; over: number; overS: number }

export function stallClamp(): StallClamp {
  return { avg: null, over: 0, overS: 0 }
}

/** The most a frame may spend now, in seconds. */
export function stallCap(c: StallClamp): number {
  return c.avg === null ? STALL_DT_MAX : Math.min(STALL_DT_MAX, Math.max(STALL_DT_MIN, STALL_DT_TIMES * c.avg))
}

/** What a frame `dt` seconds after the last may spend: `dt`, cut after a stall. */
export function clampStall(c: StallClamp, dt: number): number {
  if (!(dt > 0)) return 0
  if (c.avg === null) {
    c.avg = Math.min(dt, STALL_DT_MAX)
    return c.avg
  }
  let cap = stallCap(c)
  if (dt > cap) {
    c.over++
    c.overS += dt
    // Long frame after long frame: the device is this slow now, not stalled.
    if (c.over >= STALL_ADAPT_FRAMES || c.overS >= STALL_ADAPT_S) {
      c.avg = Math.min(dt, STALL_DT_MAX)
      cap = stallCap(c)
      c.over = 0
      c.overS = 0
    }
  } else {
    c.over = 0
    c.overS = 0
  }
  const spent = Math.min(dt, cap)
  c.avg += (spent - c.avg) * FOLLOW
  return spent
}

/** The walk's clock: its frames' clamp, the last frame (real ms), and the real ms stalls cut so far. */
const clock = { clamp: stallClamp(), last: null as number | null, lost: 0 }

/**
 * One rig frame at `real` ms (performance.now): what it may spend, in
 * seconds, after a stall a few frames' worth. Called once a frame, first, by
 * the rig (scene/Scene.tsx).
 */
export function tickWalkClock(real: number = performance.now()): number {
  if (clock.last === null) { clock.last = real; return 0 }
  const dt = (real - clock.last) / 1000
  clock.last = real
  if (!(dt > 0)) return 0
  const spent = clampStall(clock.clamp, dt)
  clock.lost += (dt - spent) * 1000
  return spent
}

/**
 * The walk's time, ms: real time less what stalls cut. Between frames it
 * runs with real time up to the cut the next frame will make, so it never
 * goes back. With no frames ticked (a test) it is real time.
 */
export function walkNow(real: number = performance.now()): number {
  if (clock.last === null) return real - clock.lost
  const beyond = Math.max(0, real - clock.last - stallCap(clock.clamp) * 1000)
  return real - clock.lost - beyond
}

/** For tests: the walk's clock as at load. */
export function resetWalkClock(): void {
  clock.clamp = stallClamp()
  clock.last = null
  clock.lost = 0
}
