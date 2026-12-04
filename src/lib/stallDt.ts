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
 * With nothing to compare it with, the first frame is spent whole (up to
 * STALL_DT_MAX), as before, and starts the average.
 */

/** The least a frame may spend, in seconds: three frames at 60 a second, so a 30 fps screen is never cut. */
export const STALL_DT_MIN = 0.05
/** The most a frame may spend, in seconds, however slow the frames are: a hidden tab coming back. */
export const STALL_DT_MAX = 0.25
/** A frame may spend this many times the running average of the frames before it. */
const STALL_DT_TIMES = 2.5
/** How fast the running average follows the frames: a tenth of the way each frame. */
const FOLLOW = 0.1

/** One driver's running average of what its frames spent, in seconds: null before its first frame. */
export interface StallClamp { avg: number | null }

export function stallClamp(): StallClamp {
  return { avg: null }
}

/** What a frame `dt` seconds after the last may spend: `dt`, cut after a stall. */
export function clampStall(c: StallClamp, dt: number): number {
  if (!(dt > 0)) return 0
  if (c.avg === null) {
    c.avg = Math.min(dt, STALL_DT_MAX)
    return c.avg
  }
  const cap = Math.min(STALL_DT_MAX, Math.max(STALL_DT_MIN, STALL_DT_TIMES * c.avg))
  const spent = Math.min(dt, cap)
  c.avg += (spent - c.avg) * FOLLOW
  return spent
}
