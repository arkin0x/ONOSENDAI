/**
 * renderBudget.ts: how many pixels the main view draws on a touch screen, and
 * how that follows the frames it manages (owner's Android diag, 2026-12-03).
 *
 * The owner's phone (Android 10, 4 cores, dpr 2.625) drew the view at a ratio
 * of 2: 737 by 1433, about 1.06 million pixels, each with 4 samples of
 * half-float colour, depth and stencil, resolved every frame, then bloomed.
 * It managed 30 frames a second at best and often 9 to 20, standing still as
 * much as walking. On a phone's screen a ratio of 1.5 is hard to tell from 2,
 * and it is 44% fewer pixels; 2 samples instead of 4 halve what is left of the
 * multisampled work. So a touch screen starts at 1.5 (or its own ratio, if
 * lower) with 2 samples. When full-rate frames stay slow for 6 s, with the
 * main thread's own stalls left out, the ratio steps down a quarter at a time,
 * to 1; when they come back fast for a while it steps up again, never past
 * where it started, and a step up that fails waits twice as long next time.
 *
 * A desktop is left as it was: a ratio of 1 to 2 and the composer's own samples.
 *
 * No browser here, so a test can hold the rules. scene/frameDriver.tsx feeds
 * the frames in and applies the ratio; Scene.tsx and composerBudget.ts read the
 * starting values.
 */

import { touchFirst } from '../lib/frameGate'

/** The most a touch screen's view draws at: device pixels per CSS pixel. */
export const TOUCH_MAX_DPR = 1.5
/** The least: one device pixel per CSS pixel. */
export const TOUCH_MIN_DPR = 1
/** One step down or up. */
export const DPR_STEP = 0.25
/** The composer's samples on a touch screen (composerBudget.ts). */
export const TOUCH_SAMPLES = 2

/** A window of frames is this long, in ms of drawn frames. */
export const WINDOW_MS = 1500
/** Slow: the window's middle frame took longer than this (under about 36 a second). */
export const SLOW_MS = 28
/** Fast: the window's middle frame took less than this (about 55 a second or more). */
export const FAST_MS = 18
/** Slow windows in a row before a step down: 6 s of slow full-rate frames. A ratio of 1.5 is kept unless frames are truly slow for long. */
export const SLOW_WINDOWS = 4
/** Fast windows in a row before a step up: 6 s of fast frames. */
export const FAST_WINDOWS = 4
/** No step up for this long after a step down, so the ratio does not see-saw. */
export const HOLD_AFTER_DROP_MS = 20_000
/** A step down this soon after a step up means the step up failed: the hold doubles each time (up to HOLD_MAX_MS). */
export const FAILED_UP_MS = 30_000
/** The longest hold: a ratio that keeps failing is tried again at most every 10 minutes. */
export const HOLD_MAX_MS = 10 * 60_000
/** A gap longer than this is not a frame (a hidden tab, a pause, the view not drawing): it ends the window unread. */
export const GAP_MS = 250

/** Whether this is a touch-first screen: a phone or a tablet (lib/frameGate.ts touchFirst, the one test). Read once, at first use. */
let touchSeen: boolean | null = null
export function touchScreen(): boolean {
  if (touchSeen === null) touchSeen = touchFirst()
  return touchSeen
}

/** The ratio a touch screen starts at: its own, within 1 to 1.5. */
export function touchStartDpr(device: number): number {
  return Math.min(TOUCH_MAX_DPR, Math.max(TOUCH_MIN_DPR, device || 1))
}

/**
 * The held Compiler's and Quarry Charge's canvases (terrain/HeldCompiler.tsx, HeldCharge.tsx): a touch screen's at
 * no more than the view's most. The Compiler's reaches past every edge of the screen, so at a ratio of 2 it was a
 * second canvas larger than the view itself (801 by 1497 on the owner's phone), composited over it every frame.
 */
export function heldDpr(touch: boolean = touchScreen()): [number, number] {
  return touch ? [TOUCH_MIN_DPR, TOUCH_MAX_DPR] : [1, 2]
}

/** The touch screen's ratio as last set by the governor (frameDriver.tsx), so a new render of the canvas keeps it. */
let governed: number | null = null
export function setGovernedDpr(dpr: number): void {
  governed = dpr
}

/**
 * The main view's `dpr` prop: a desktop's 1 to 2 as ever; a touch screen's ratio
 * as governed, from its start. A number, so R3F takes it as it is.
 */
export function viewDpr(touch: boolean = touchScreen()): number | [number, number] {
  if (!touch) return [1, 2]
  return governed ?? touchStartDpr(typeof window === 'undefined' ? 1 : window.devicePixelRatio)
}

/**
 * Follows the frames and says when the ratio should change. Fed the time of
 * each full-rate drawn frame (never an idle one: frameDriver.tsx resets it
 * instead); answers the new ratio when it changes, else null.
 */
export class DprGovernor {
  private dpr: number
  private readonly max: number
  private readonly min: number
  private last = NaN
  private windowStart = NaN
  private frames: number[] = []
  private slowRun = 0
  private fastRun = 0
  private droppedAt = -Infinity
  private raisedAt = -Infinity
  private hold = HOLD_AFTER_DROP_MS

  /** `start`: the ratio the canvas draws at now; `max`: the screen's own ratio up to TOUCH_MAX_DPR. */
  constructor(start: number, min = TOUCH_MIN_DPR, max = TOUCH_MAX_DPR) {
    this.min = min
    this.max = Math.max(min, max)
    this.dpr = Math.min(this.max, Math.max(min, start))
  }

  get ratio(): number {
    return this.dpr
  }

  /** How long a step up waits after the last step down now (it doubles after each failed step up). */
  get holdMs(): number {
    return this.hold
  }

  /** The view went idle, covered or hidden: the next frame starts a new window. Runs of slow or fast windows are kept. */
  reset(): void {
    this.last = NaN
    this.windowStart = NaN
    this.frames.length = 0
  }

  /**
   * A full-rate frame was drawn at `now` (ms). `stalled`: a long task ran in
   * its gap, the main thread's doing and not the GPU's, so the gap is not read.
   * Returns the new ratio when it changes.
   */
  frame(now: number, stalled = false): number | null {
    const gap = now - this.last
    this.last = now
    if (!(gap >= 0) || gap > GAP_MS) {
      this.windowStart = now
      this.frames.length = 0
      return null
    }
    if (!stalled) this.frames.push(gap)
    if (now - this.windowStart < WINDOW_MS) return null
    this.windowStart = now
    // A window that was mostly stalls says nothing about the GPU.
    if (this.frames.length < 10) { this.frames.length = 0; return null }
    const mid = middle(this.frames)
    this.frames.length = 0
    if (mid > SLOW_MS) {
      this.fastRun = 0
      if (++this.slowRun < SLOW_WINDOWS || this.dpr <= this.min) return null
      this.slowRun = 0
      // Down again soon after a step up: that step up failed, so the next one waits twice as long.
      if (now - this.raisedAt < FAILED_UP_MS) this.hold = Math.min(HOLD_MAX_MS, this.hold * 2)
      this.droppedAt = now
      return this.set(this.dpr - DPR_STEP)
    }
    this.slowRun = 0
    if (mid < FAST_MS) {
      if (++this.fastRun < FAST_WINDOWS || this.dpr >= this.max || now - this.droppedAt < this.hold) return null
      this.fastRun = 0
      this.raisedAt = now
      return this.set(this.dpr + DPR_STEP)
    }
    this.fastRun = 0
    return null
  }

  private set(next: number): number | null {
    const v = Math.min(this.max, Math.max(this.min, Math.round(next / DPR_STEP) * DPR_STEP))
    if (v === this.dpr) return null
    this.dpr = v
    return v
  }
}

/**
 * The end of the last long task the browser saw (PerformanceObserver
 * 'longtask'), for the governor's `stalled`: `since(now)` says whether one
 * ended after the previous call, that is, in this frame's gap. Where the
 * browser has no such observer it never says so.
 */
export function watchLongTasks(): { since: (now: number) => boolean; stop: () => void } {
  let lastEnd = -Infinity
  let asked = -Infinity
  let observer: PerformanceObserver | null = null
  try {
    observer = new PerformanceObserver((list) => {
      for (const e of list.getEntries()) lastEnd = Math.max(lastEnd, e.startTime + e.duration)
    })
    observer.observe({ type: 'longtask', buffered: false })
  } catch {
    observer = null
  }
  return {
    since: (now: number): boolean => {
      const hit = lastEnd > asked
      asked = now
      return hit
    },
    stop: () => observer?.disconnect(),
  }
}

/** The middle value of a list (sorts it in place). */
function middle(list: number[]): number {
  list.sort((a, b) => a - b)
  return list[Math.floor(list.length / 2)]
}
