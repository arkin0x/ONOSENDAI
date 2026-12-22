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
 * main thread's own stalls left out (and a screen held to 30 a second judged
 * against its cap, not as slow), the ratio steps down a quarter at a time,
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
/**
 * A long task is reported after it ends, often after the next frame has
 * drawn: a window reads only the frames that ended this long before it closes,
 * and the newer ones wait for the next window, by when any long task in their
 * gaps has been told.
 */
export const REPORT_LAG_MS = 200
/**
 * A screen held to 30 frames a second (iOS Low Power Mode, an Android battery
 * saver): when the fastest tenth of a window's frames take between these, the
 * frames are paced by that cap, not slowed by the work. Then a frame is slow
 * only past CAP_SLOW times the cap (about 24 a second), and fast at up to
 * CAP_FAST times it (running at the cap).
 */
export const CAP_MIN_MS = 30
export const CAP_MAX_MS = 36
export const CAP_SLOW = 1.25
export const CAP_FAST = 1.1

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
 * The held Compiler's, Quarry Charge's and shard's canvases (terrain/HeldCompiler.tsx, HeldCharge.tsx,
 * HeldShard.tsx): a touch screen's at a ratio of 1. The Compiler's reaches past every edge of the screen, so at a
 * ratio of 2 it was a second canvas larger than the view itself (801 by 1497 on the owner's phone), composited over it
 * every frame; at 1.5 it was still 601 by 1123, more pixels than the view's own 460 by 896 (?diag=1, 2026-12-06).
 */
export function heldDpr(touch: boolean = touchScreen()): number | [number, number] {
  return touch ? TOUCH_MIN_DPR : [1, 2]
}

/**
 * The working previews, asked for by name at their own canvas: the forge's item model (scene/ItemModelPreview.tsx)
 * and the workshop's eye (workshop/EyePreview.tsx). A touch screen's at a ratio of 1, a desktop's 1 to 2 as ever.
 * Never a card's turning shard (scene/ShardSpin.tsx, through CardSpin): bloom cards, chests, prizes and key items
 * are showcase art, and keep the ratio they had.
 */
export function previewDpr(touch: boolean = touchScreen()): number | [number, number] {
  return touch ? TOUCH_MIN_DPR : [1, 2]
}

/**
 * The compass (scene/Compass3D.tsx), a HUD plate on screen the whole time: a touch screen's at no more than the
 * view's most, 1.5, not its own 2 or more. It drew 256 by 256 at the phone's ratio of 2 for a 128 px plate
 * (?diag=1, 2026-12-06); at 1.5, 192 by 192.
 */
export function compassDpr(touch: boolean = touchScreen()): number | [number, number] {
  return touch ? [TOUCH_MIN_DPR, TOUCH_MAX_DPR] : [1, 2]
}

/** The touch screen's ratio as last drawn at (frameDriver.tsx: the governor's, softened while many chunks are drawn), so a new render of the canvas keeps it. */
let governed: number | null = null
export function setGovernedDpr(dpr: number): void {
  governed = dpr
}

/** The governor's own ratio, before any softening, so a governor made again (the bench closed) starts from its own and not the softened one. */
let governorOwn: number | null = null
export function rememberGovernorDpr(dpr: number | null): void {
  governorOwn = dpr
}
export function rememberedGovernorDpr(): number | null {
  return governorOwn
}

/*
 * Many surveyed chunks drawn (owner, 2026-12-10: "perf took a hit when I went from 3 > 4 surveyed chunks in my local
 * area visible (on my phone)"). Each chunk in front of the camera adds ground drawn through many hidden layers, and
 * that cost is per pixel: at a ratio of 1 the blocks took about half the GPU time they took at 1.5
 * (research/perf-surveyed-chunks-2026-12-10.md). So on a touch screen, once SOFT_AT_CHUNKS or more chunks are drawn,
 * the view draws at no more than SOFT_DPR, and goes back to the governor's ratio when fewer are. The governor's own
 * steps down still count: the view draws at the lower of the two, never above what the governor chose. A desktop is
 * never softened. Ruled 2026-12-10 ("we can always adjust it right?"): both numbers are here to adjust.
 */
/** Drawn chunks at which a touch screen's view softens. */
export const SOFT_AT_CHUNKS = 4
/** The most a touch screen's view draws at while softened: one governor step under TOUCH_MAX_DPR, about 31% fewer pixels. */
export const SOFT_DPR = 1.25
/** The count must stay at SOFT_AT_CHUNKS or more this long before the view softens: a chunk meshed again never blinks it. */
export const SOFT_ON_MS = 500
/** And under it this long before the view sharpens again, so a count that wavers at the line never flickers the picture. */
export const SOFT_OFF_MS = 4000

/**
 * Whether a touch screen's view is softened, from the chunks drawn: softens only once SOFT_AT_CHUNKS or more have been
 * drawn for SOFT_ON_MS, sharpens only once fewer have been for SOFT_OFF_MS. Fed every drawn frame; nothing is made.
 */
export class ChunkSoftener {
  private soft = false
  /** When the count first disagreed with the state, or NaN while it agrees. */
  private since = NaN

  get on(): boolean {
    return this.soft
  }

  update(chunks: number, now: number): boolean {
    const want = chunks >= SOFT_AT_CHUNKS
    if (want === this.soft) {
      this.since = NaN
      return this.soft
    }
    if (Number.isNaN(this.since)) this.since = now
    if (now - this.since >= (want ? SOFT_ON_MS : SOFT_OFF_MS)) {
      this.soft = want
      this.since = NaN
    }
    return this.soft
  }
}

/** The ratio a touch screen draws at: the governor's, or SOFT_DPR while softened if that is lower. Never above the governor's. */
export function softDpr(governor: number, soft: boolean): number {
  return soft ? Math.min(governor, SOFT_DPR) : governor
}

/** What countDrawnChunks reads of the terrain's group (scene/TerrainLayer.tsx, "terrain-chunks"): no three.js needed. */
export interface ChunkGroup {
  visible: boolean
  children: ReadonlyArray<{ visible: boolean; renderOrder: number; name: string }>
}

/**
 * The chunks the terrain draws now, each shown chunk once (TerrainLayer.tsx names its solid mesh terrain-chunk-<key>,
 * at render order 0, and adds its see-through pass, terrain-chunk-<key>-clear at order 1, right after it). A
 * see-through pass counts only where it has no solid mesh before it: a chunk all water or glass. None while the whole
 * field is hidden. Not cut to the camera's view: a turn of the camera would change the ratio, and every change resizes
 * the canvas.
 */
export function countDrawnChunks(group: ChunkGroup | null): number {
  if (!group || !group.visible) return 0
  const list = group.children
  let n = 0
  for (let i = 0; i < list.length; i++) {
    const m = list[i]
    if (!m.visible || !m.name.startsWith('terrain-chunk-')) continue
    if (m.renderOrder === 0) { n++; continue }
    // Its own chunk's solid mesh just before it (its name, then -clear): that chunk is counted already.
    const prev = i > 0 ? list[i - 1] : null
    if (!(prev && prev.renderOrder === 0 && m.name.length === prev.name.length + 6 && m.name.startsWith(prev.name))) n++
  }
  return n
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
  /** The window's frames, each as the gap it closed: from its start to its end (ms). */
  private gaps: Array<{ a: number; b: number }> = []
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

  /**
   * Nothing left to give: at the lowest ratio, and SLOW_WINDOWS windows in a row were still slow. What else can be
   * dropped then is not this class's to say (frameDriver.tsx: Far terrain falls back, terrain/farTerrain.ts farFallBack).
   */
  get spent(): boolean {
    return this.dpr <= this.min && this.slowRun >= SLOW_WINDOWS
  }

  /** Something else was dropped for it: the slow windows are counted afresh, so the next drop waits as long again. */
  eased(): void {
    this.slowRun = 0
  }

  /** The view went idle, covered or hidden: the next frame starts a new window. Runs of slow or fast windows are kept. */
  reset(): void {
    this.last = NaN
    this.windowStart = NaN
    this.gaps.length = 0
  }

  /**
   * A full-rate frame was drawn at `now` (ms). `stalls`: the long tasks the
   * browser has told of (watchLongTasks); a gap that held one is the main
   * thread's doing and not the GPU's, so it is not read. `upTo`: no step up
   * at or past this (the view softened for many chunks draws at no more than
   * SOFT_DPR, so a step past it would never be tried on real frames). Returns
   * the new ratio when it changes.
   */
  frame(now: number, stalls?: StallLog, upTo = Infinity): number | null {
    const gap = now - this.last
    const from = this.last
    this.last = now
    if (!(gap >= 0) || gap > GAP_MS) {
      this.windowStart = now
      this.gaps.length = 0
      return null
    }
    this.gaps.push({ a: from, b: now })
    if (now - this.windowStart < WINDOW_MS) return null
    this.windowStart = now
    // Only the frames old enough that a long task in their gap has been told; the newer ones wait for the next window.
    const ready = now - REPORT_LAG_MS
    const frames: number[] = []
    let keep = 0
    for (const g of this.gaps) {
      if (g.b > ready) this.gaps[keep++] = g
      else if (!stalls?.overlaps(g.a, g.b)) frames.push(g.b - g.a)
    }
    this.gaps.length = keep
    // A window that was mostly stalls says nothing about the GPU.
    if (frames.length < 10) return null
    const mid = middle(frames)
    // Held to 30 a second: paced by the cap, so slow and fast are measured against it.
    const cap = frames[Math.floor(frames.length / 10)]
    const capped = cap >= CAP_MIN_MS && cap <= CAP_MAX_MS
    const slowMs = capped ? Math.max(SLOW_MS, cap * CAP_SLOW) : SLOW_MS
    const fastMs = capped ? Math.max(FAST_MS, cap * CAP_FAST) : FAST_MS
    if (mid > slowMs) {
      this.fastRun = 0
      if (++this.slowRun < SLOW_WINDOWS || this.dpr <= this.min) return null
      this.slowRun = 0
      // Down again soon after a step up: that step up failed, so the next one waits twice as long.
      if (now - this.raisedAt < FAILED_UP_MS) this.hold = Math.min(HOLD_MAX_MS, this.hold * 2)
      this.droppedAt = now
      return this.set(this.dpr - DPR_STEP)
    }
    this.slowRun = 0
    if (mid < fastMs) {
      if (++this.fastRun < FAST_WINDOWS || this.dpr >= Math.min(this.max, upTo) || now - this.droppedAt < this.hold) return null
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

/** The long tasks told so far: whether one overlapped the time from `a` to `b` (ms). */
export interface StallLog { overlaps: (a: number, b: number) => boolean }

/** Long tasks kept: the last few seconds' worth, more than a window waits for. */
const STALLS_KEPT = 64

/**
 * The long tasks the browser saw (PerformanceObserver 'longtask'), for the
 * governor: each kept as when it started and ended, so a frame's gap is
 * checked against them once they have been told, however late. Where the
 * browser has no such observer none is ever told.
 */
export function watchLongTasks(): StallLog & { stop: () => void } {
  const tasks: Array<{ a: number; b: number }> = []
  let observer: PerformanceObserver | null = null
  try {
    observer = new PerformanceObserver((list) => {
      for (const e of list.getEntries()) {
        tasks.push({ a: e.startTime, b: e.startTime + e.duration })
        if (tasks.length > STALLS_KEPT) tasks.shift()
      }
    })
    observer.observe({ type: 'longtask', buffered: false })
  } catch {
    observer = null
  }
  return {
    overlaps: (a, b) => tasks.some((t) => t.a < b && t.b > a),
    stop: () => observer?.disconnect(),
  }
}

/** The middle value of a list (sorts it in place). */
function middle(list: number[]): number {
  list.sort((a, b) => a - b)
  return list[Math.floor(list.length / 2)]
}
