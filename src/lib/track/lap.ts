/**
 * lap.ts - the lap timer for a test course (owner, 2026-12-30: "a closed circuit so I can race laps"): crossing the
 * start gate's lit line starts a lap and ends the one before. Plain numbers; the best lap is kept on this device only
 * (localStorage), never published and never synced (TRACK-KIT.md section 7, item 5: published lap times wait for a
 * ruling).
 *
 * | Event | What happens |
 * |---|---|
 * | the start line, forward, no lap running | a lap starts |
 * | a checkpoint, forward, the next one due | it is passed |
 * | the start line, forward, every checkpoint passed | the lap ends: it is the last lap, and the best if it beats it; the next lap starts there |
 * | the start line, forward, a checkpoint missed | the lap is thrown away; a new one starts there |
 * | any line crossed backwards | the lap is thrown away; nothing runs until the start line is crossed forward |
 * | leaving the course (out of the seat, a fall) | the lap is thrown away |
 */

export interface LapState {
  /** When the running lap started, on the ride's clock (seconds), or null with none running. */
  startedAt: number | null
  /** How many of the course's checkpoints this lap has passed, in order. */
  passed: number
  /** The last lap and the best, seconds, or null. */
  last: number | null
  best: number | null
}

export const freshLaps = (best: number | null = null): LapState => ({ startedAt: null, passed: 0, last: null, best })

/** The start line crossed at `t`: returns the lap just finished, seconds, or null. */
export function crossStart(l: LapState, t: number, checks: number, forward: boolean): number | null {
  if (!forward) { l.startedAt = null; l.passed = 0; return null }
  let done: number | null = null
  if (l.startedAt !== null && l.passed >= checks && t > l.startedAt) {
    done = t - l.startedAt
    l.last = done
    if (l.best === null || done < l.best) l.best = done
  }
  l.startedAt = t
  l.passed = 0
  return done
}

/** The checkpoint numbered `k` (0 first, in course order) crossed. */
export function crossCheck(l: LapState, k: number, forward: boolean): void {
  if (!forward) { l.startedAt = null; l.passed = 0; return }
  if (l.startedAt !== null && k === l.passed) l.passed++
}

/** Off the course: the running lap is thrown away. */
export function dropLap(l: LapState): void {
  l.startedAt = null
  l.passed = 0
}

/** The running lap's time at `t`, seconds, or null. */
export const lapNow = (l: LapState, t: number): number | null => (l.startedAt === null ? null : Math.max(0, t - l.startedAt))

/** A lap's time as m:ss.cc, or the empty pattern when there is none. */
export function lapText(s: number | null): string {
  if (s === null || !Number.isFinite(s)) return '-:--.--'
  const cs = Math.floor(s * 100 + 1e-6)
  const m = Math.floor(cs / 6000), sec = Math.floor((cs % 6000) / 100), c = cs % 100
  return `${m}:${String(sec).padStart(2, '0')}.${String(c).padStart(2, '0')}`
}

const KEY = (course: string): string => `onosendai:track-best:${course}`

/** The best lap kept on this device for a course, seconds, or null. */
export function loadBest(course: string): number | null {
  try {
    const v = Number(localStorage.getItem(KEY(course)))
    return Number.isFinite(v) && v > 0 ? v : null
  } catch { return null }
}

/** Keep a best lap on this device (and nowhere else). */
export function saveBest(course: string, s: number): void {
  try { localStorage.setItem(KEY(course), s.toFixed(3)) } catch { /* no storage: it lasts the session */ }
}
