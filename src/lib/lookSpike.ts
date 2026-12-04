/**
 * lookSpike.ts: a lone, impossible jump in a captured mouse's movement is not
 * a turn of your head.
 *
 * With the mouse captured (hooks/useMouseLock.ts), Chromium on Windows now and
 * then reports one pointermove whose movementX/Y is hundreds or thousands of
 * pixels while the mouse moved a few, often the wrong way. Turned as given,
 * the view whips round in one frame. Owner, 2026-12-04, in the hedge maze on
 * a Windows desktop: "my rotation suddenly accelerated, putting me looking far
 * further than expected", at moments (:24, 1:24 of his clip) when the page did
 * not stall at all (the stall catch-ups are lib/stallDt.ts's).
 *
 * A move is judged by its speed, its pixels over the time since the move
 * before, against the recent run of moves. That time is cut to about two
 * frames, so a pause before a jump does not water it down (a 1000 px jump the
 * wrong way after 100 ms still is one), unless the frames themselves stalled:
 * then the time is the stall's too, and the moves a stall heaped into one
 * event, at the speed the hand really went, pass. With a still or nearly still
 * mouse (no run to compare with, as at the first move of a capture, where
 * Chromium's own jump on taking the mouse lands) the test is only the size of
 * the move: more than SPIKE_ALONE_PX in one event. Otherwise a move far
 * faster than the run AND past a speed no hand reaches is held, not turned. If the
 * next move carries on in the same direction at a tenth of its speed or more,
 * it was a real flick, and the held move is turned with it (one event late);
 * if not, or if nothing follows soon, the held move was a spike and is let go.
 * "Soon" and the follower's speed are on the frames' time: a stall between the
 * two does not count against a real whip. A flick that builds
 * up, as a hand's does, passes untouched: each move is only a few times the
 * run before it. A held move nothing follows is never turned.
 *
 * Pure, so every row is a test.
 */

/** The run a move is measured against: the moves of the last this many ms. */
export const RUN_MS = 250
/** How many of the newest moves runSpeed also looks at. */
const LAST_FEW = 3
/** Fewer moves than this in the run is no run: a move is judged on its own (SPIKE_ALONE_PX). */
const RUN_MIN = 3
/** A move this many times the run's speed (runSpeed), or more, may be a spike. */
export const SPIKE_TIMES = 10
/** ... and only past this many CSS pixels in the one event. A fast flick at 60 events a second moves about 100. */
export const SPIKE_MIN_PX = 250
/** ... and only past this speed, CSS px a second: across a 1440 px screen in a tenth of a second. */
export const SPIKE_MIN_RATE = 15_000
/**
 * With no run to compare with (the mouse still or nearly so, or the capture
 * just begun), a move of more than this many CSS px in one event is held,
 * whatever the time before it: a hand starting from still does not cover it in
 * one event, and a speed taken over a pause would let a far bigger jump pass
 * (review of #1122: -1200 px after 40 ms of 1 px jitter was turned).
 */
export const SPIKE_ALONE_PX = 500
/** Speeds are taken over at least this long, ms: two events in the same millisecond are not infinitely fast. */
const MIN_GAP_MS = 4
/**
 * The time a move's speed is taken over is at most two frames, and never less
 * than this, ms (two frames at 60 a second): a pause before a move is not time
 * the move took.
 */
export const SPEED_MAX_MS = 34
/** A frame's length when none has been seen yet, ms. */
const FRAME_MS = 1000 / 60
/** Frames this far apart or more are a stall, not a slow device, and do not set the frame length: ms. */
const FRAME_MAX_MS = 100
/** A held move whose follower comes later than this, ms of the frames' time, was a spike. */
export const HOLD_MS = 100
/** A follower this share of the held move's speed or more, the same way, makes it a real flick. */
export const CARRY_ON = 0.1

interface Held { dx: number; dy: number; rate: number; at: number }

export interface LookSpikeGuard {
  /** The recent moves' speeds and times. */
  run: Array<{ at: number; rate: number }>
  /** When the last move came, ms. */
  last: number | null
  /** A move held as a possible spike. */
  held: Held | null
  /** When the last frame was drawn (noteLookFrame), ms; null when none has been seen. */
  frameAt: number | null
  /** A frame's length lately, ms. */
  frameMs: number
  /** Moves let go as spikes, for the diagnostics: all of them, never reset. */
  dropped: number
  /** `dropped` at the last takeLookSpikeStats. */
  droppedTaken: number
  /** The largest raw move since the last takeLookSpikeStats, CSS px. */
  maxPx: number
}

export function lookSpikeGuard(): LookSpikeGuard {
  return { run: [], last: null, held: null, frameAt: null, frameMs: FRAME_MS, dropped: 0, droppedTaken: 0, maxPx: 0 }
}

/** The guard for the captured mouse (hooks/useMouseLock.ts), which the diagnostics read (lib/diag.ts). */
export const mouseLookGuard = lookSpikeGuard()

/** Start again (the capture ended or began): nothing before it is the run. The diagnostics' counts go on. */
export function resetLookSpikeGuard(g: LookSpikeGuard): void {
  g.run = []
  g.last = null
  g.held = null
}

/** A frame was drawn at `at` ms (a requestAnimationFrame time): how a move tells a stall from a pause. */
export function noteLookFrame(g: LookSpikeGuard, at: number): void {
  if (g.frameAt !== null) {
    const gap = at - g.frameAt
    if (gap > 0 && gap < FRAME_MAX_MS) g.frameMs += (gap - g.frameMs) * 0.1
  }
  g.frameAt = at
}

/** The moves let go as spikes and the largest raw move since the last take, for one window of the diagnostics. */
export function takeLookSpikeStats(g: LookSpikeGuard): { dropped: number; maxPx: number } {
  const out = { dropped: g.dropped - g.droppedTaken, maxPx: Math.round(g.maxPx) }
  g.droppedTaken = g.dropped
  g.maxPx = 0
  return out
}

/**
 * The run's speed: its median, or its last few moves' fastest when that is
 * more, so a flick building up is measured against where it has got to, not
 * against the slow moves before it.
 */
function runSpeed(run: Array<{ rate: number }>): number {
  return Math.max(median(run.map((m) => m.rate)), ...run.slice(-LAST_FEW).map((m) => m.rate))
}

function median(xs: number[]): number {
  const s = [...xs].sort((a, b) => a - b)
  const m = s.length >> 1
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2
}

/**
 * What a captured mouse's move of `dx`, `dy` CSS pixels at `at` ms
 * (the event's timeStamp) turns the view by now: the move itself, nothing
 * (held as a possible spike), or a held move and this one together.
 */
export function guardLookMove(g: LookSpikeGuard, dx: number, dy: number, at: number): [number, number] {
  if (!Number.isFinite(dx) || !Number.isFinite(dy)) return [0, 0]
  const px = Math.hypot(dx, dy)
  if (px > g.maxPx) g.maxPx = px
  const first = g.last === null
  const gap = first ? Infinity : Math.max(MIN_GAP_MS, at - (g.last as number))
  g.last = at
  // About two frames, and how far the frames are behind that: a stall, during which the hand went on and its moves were heaped.
  const twoFrames = Math.max(SPEED_MAX_MS, 2 * g.frameMs)
  const stall = g.frameAt === null ? 0 : Math.max(0, at - g.frameAt - twoFrames)
  const rate = (px * 1000) / Math.max(MIN_GAP_MS, Math.min(gap, twoFrames + stall))
  let outX = 0
  let outY = 0
  // A move held before this one: a real flick if this one carries on the same way, on the frames' time.
  const held = g.held
  let confirmed = false
  if (held) {
    g.held = null
    const since = at - held.at - stall
    const followRate = (px * 1000) / Math.max(MIN_GAP_MS, Math.min(since, twoFrames))
    const carries = since <= HOLD_MS && followRate >= held.rate * CARRY_ON && dx * held.dx + dy * held.dy > 0
    if (carries) {
      confirmed = true
      outX += held.dx
      outY += held.dy
      g.run.push({ at: held.at, rate: held.rate })
    } else {
      g.dropped++
    }
  }
  g.run = g.run.filter((m) => at - m.at <= RUN_MS)
  // A move that just confirmed a held one is part of that flick, never held itself.
  const spike = !confirmed && (g.run.length >= RUN_MIN
    ? px > SPIKE_MIN_PX && rate > SPIKE_MIN_RATE && rate > SPIKE_TIMES * runSpeed(g.run)
    : px > SPIKE_ALONE_PX)
  if (spike) {
    g.held = { dx, dy, rate, at }
    return [outX, outY]
  }
  if (!first && px > 0) g.run.push({ at, rate })
  return [outX + dx, outY + dy]
}
