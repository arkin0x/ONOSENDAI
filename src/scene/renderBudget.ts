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
 * multisampled work. So a touch screen starts at 1.5 with 2 samples, and when
 * frames stay slow the ratio steps down, a quarter at a time, to 1; when they
 * come back fast for a while it steps up again, never past 1.5.
 *
 * A desktop is left as it was: a ratio of 1 to 2 and the composer's own samples.
 *
 * No browser here, so a test can hold the rules. scene/frameDriver.tsx feeds
 * the frames in and applies the ratio; Scene.tsx and composerBudget.ts read the
 * starting values.
 */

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
/** Slow windows in a row before a step down: 3 s of slow frames. */
export const SLOW_WINDOWS = 2
/** Fast windows in a row before a step up: 6 s of fast frames. */
export const FAST_WINDOWS = 4
/** No step up for this long after a step down, so the ratio does not see-saw. */
export const HOLD_AFTER_DROP_MS = 20_000
/** A gap longer than this is not a frame (a hidden tab, a pause, the view not drawing): it ends the window unread. */
export const GAP_MS = 250

/** Whether this is a touch-first screen: a phone or a tablet. Read once, at first use. */
let touchSeen: boolean | null = null
export function touchScreen(): boolean {
  if (touchSeen !== null) return touchSeen
  try {
    touchSeen = typeof window !== 'undefined' && typeof window.matchMedia === 'function' && window.matchMedia('(pointer: coarse)').matches
  } catch {
    touchSeen = false
  }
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
 * each drawn frame; answers the new ratio when it changes, else null.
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

  /** `start`: the ratio the canvas draws at now (already clamped to the range). */
  constructor(start: number, min = TOUCH_MIN_DPR, max = TOUCH_MAX_DPR) {
    this.min = min
    this.max = max
    this.dpr = Math.min(max, Math.max(min, start))
  }

  get ratio(): number {
    return this.dpr
  }

  /** The view was not drawn for a while (covered, hidden): the next frame starts afresh. */
  reset(): void {
    this.last = NaN
    this.windowStart = NaN
    this.frames.length = 0
  }

  /** A frame was drawn at `now` (ms). Returns the new ratio when it changes. */
  frame(now: number): number | null {
    const gap = now - this.last
    this.last = now
    if (!(gap >= 0) || gap > GAP_MS) {
      this.windowStart = now
      this.frames.length = 0
      return null
    }
    this.frames.push(gap)
    if (now - this.windowStart < WINDOW_MS) return null
    const mid = middle(this.frames)
    this.frames.length = 0
    this.windowStart = now
    if (mid > SLOW_MS) {
      this.fastRun = 0
      if (++this.slowRun < SLOW_WINDOWS || this.dpr <= this.min) return null
      this.slowRun = 0
      this.droppedAt = now
      return this.set(this.dpr - DPR_STEP)
    }
    this.slowRun = 0
    if (mid < FAST_MS) {
      if (++this.fastRun < FAST_WINDOWS || this.dpr >= this.max || now - this.droppedAt < HOLD_AFTER_DROP_MS) return null
      this.fastRun = 0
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

/** The middle value of a list (sorts it in place). */
function middle(list: number[]): number {
  list.sort((a, b) => a - b)
  return list[Math.floor(list.length / 2)]
}
