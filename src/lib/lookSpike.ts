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
 * before (so the moves a stall heaped into one event, at the speed the hand
 * really went, pass), against the recent run of moves. One that is far faster
 * than the run AND past a speed no hand reaches is held, not turned. If the
 * next move carries on that fast in the same direction it was a real flick,
 * and the held move is turned with it (one event late); if not, or if nothing
 * follows soon, the held move was a spike and is let go. A flick that builds
 * up, as a hand's does, passes untouched: each move is only a few times the
 * run before it. A held move nothing follows is never turned.
 *
 * Pure, so every row is a test.
 */

/** The run a move is measured against: the moves of the last this many ms. */
export const RUN_MS = 250
/** How many of the newest moves runSpeed also looks at. */
const LAST_FEW = 3
/** Fewer moves than this in the run is no run: a move is judged on its own (SPIKE_ALONE_*). */
const RUN_MIN = 3
/** A move this many times the run's speed (runSpeed), or more, may be a spike. */
export const SPIKE_TIMES = 10
/** ... and only past this many CSS pixels in the one event. A fast flick at 60 events a second moves about 100. */
export const SPIKE_MIN_PX = 250
/** ... and only past this speed, CSS px a second: across a 1440 px screen in a tenth of a second. */
export const SPIKE_MIN_RATE = 15_000
/** With no run to compare with (the mouse was still), only a move past both of these is held. */
export const SPIKE_ALONE_PX = 500
export const SPIKE_ALONE_RATE = 40_000
/** Speeds are taken over at least this long, ms: two events in the same millisecond are not infinitely fast. */
const MIN_GAP_MS = 4
/** A held move whose follower comes later than this, ms, was a spike. */
export const HOLD_MS = 100
/** A follower this share of the held move's speed or more, the same way, makes it a real flick. */
const CARRY_ON = 0.3

interface Held { dx: number; dy: number; rate: number; at: number }

export interface LookSpikeGuard {
  /** The recent moves' speeds and times. */
  run: Array<{ at: number; rate: number }>
  /** When the last move came, ms. */
  last: number | null
  /** A move held as a possible spike. */
  held: Held | null
  /** Moves let go as spikes, for the diagnostics. */
  dropped: number
}

export function lookSpikeGuard(): LookSpikeGuard {
  return { run: [], last: null, held: null, dropped: 0 }
}

/** Start again (the capture ended or began): nothing before it is the run. */
export function resetLookSpikeGuard(g: LookSpikeGuard): void {
  g.run = []
  g.last = null
  g.held = null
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
  const gap = g.last === null ? Infinity : Math.max(MIN_GAP_MS, at - g.last)
  g.last = at
  const rate = gap === Infinity ? 0 : (px * 1000) / gap
  let outX = 0
  let outY = 0
  // A move held before this one: a real flick if this one carries on as fast, the same way.
  const held = g.held
  let confirmed = false
  if (held) {
    g.held = null
    const carries = at - held.at <= HOLD_MS && rate >= held.rate * CARRY_ON && dx * held.dx + dy * held.dy > 0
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
    : px > SPIKE_ALONE_PX && rate > SPIKE_ALONE_RATE)
  if (spike) {
    g.held = { dx, dy, rate, at }
    return [outX, outY]
  }
  if (gap !== Infinity && px > 0) g.run.push({ at, rate })
  return [outX + dx, outY + dy]
}

