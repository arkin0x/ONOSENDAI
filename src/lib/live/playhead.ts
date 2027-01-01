/**
 * playhead.ts - which moment of the sender's time is drawn now.
 *
 * A viewer plays what it is sent a fixed delay behind: the length of a
 * message and SPARE_MS. The two clocks need not agree: the quickest arrival
 * of the last while says how far apart they are. The delay is changed only by
 * playing a tenth faster or slower. When what it holds runs out it brakes to
 * a stop on the path; when more comes it runs a little fast until it has
 * caught up. It never goes past what it holds, and never backwards.
 *
 * The draft design had half a second to spare and a brake over the last
 * quarter of a second, which cannot both be true: a message 450 ms late would
 * already have been braked for. The brake is added to the spare here.
 *
 * On a network that is late again and again, the spare grows to the second
 * latest arrival of the last while (one alone is an accident), so it settles
 * into playing smoothly a little farther behind, instead of stopping every
 * few seconds.
 */

import { ARRIVALS_KEPT_MS, BRAKE_MS, CATCH_UP_MAX, CATCH_UP_PER_S, DRIFT, GAP_MS, RESUME_MS, SKIP_BEHIND_MS, SPARE_MAX_MS, SPARE_MS, SPAN_MAX_MS, STALE_MS } from './tuning'
import { clamp } from './turn'

/** The arrivals the length of a message is taken from: the longest of these. */
const GAPS_KEPT = 3
/** So many arrivals in a row, over STALE_MS, say that the clock they are told by has changed. */
const SET_BACK = 3
const DRIFT_FULL_MS = DRIFT * 1_000

export class Playhead {
  /** Arrivals of the last while: when, and how long after the end of what it covers (the trip and the clocks' difference). */
  private readonly heardAt: number[] = []
  private readonly took: number[] = []
  private readonly gaps: number[] = []
  /** The quickest trip, and how much later the second latest was. */
  private quickest = 0
  private late = 0
  private at = Number.NaN
  private stepped = 0
  private pace = 1

  get started(): boolean { return this.heardAt.length > 0 }
  /** The moment drawn, sender's ms. */
  get time(): number { return this.at }
  /** How fast it is playing: 1 is the sender's own pace. */
  get speed(): number { return this.pace }
  /** How far behind the sender's now it means to play, ms, the trip not counted. */
  get delay(): number {
    let gap = 0
    for (const g of this.gaps) if (g > gap) gap = g
    return (gap || GAP_MS) + clamp(this.late + BRAKE_MS, SPARE_MS, SPARE_MAX_MS)
  }

  /** A message came at `now`: it covers up to `end`, `span` ms of it, and promises the next within `next`. */
  heard(now: number, end: number, span: number, next: number): void {
    this.heardAt.push(now)
    this.took.push(now - end)
    if (next <= SPAN_MAX_MS) {
      this.gaps.push(Math.max(span, next))
      if (this.gaps.length > GAPS_KEPT) this.gaps.shift()
    }
    this.measure(now)
  }

  /** Their clock was put back: the arrivals so far were told by another one. */
  forget(): void { this.heardAt.length = this.took.length = this.gaps.length = 0 }

  private measure(now: number): void {
    while (this.heardAt.length > 1 && now - this.heardAt[0] > ARRIVALS_KEPT_MS) { this.heardAt.shift(); this.took.shift() }
    // Several in a row, each later than any spare makes up for: their clock was put back, and the trips before that say nothing any more.
    const n = this.took.length - SET_BACK
    if (n > 0 && now - this.heardAt[n] >= STALE_MS) {
      const since = Math.min(...this.took.slice(n))
      if (since - Math.min(...this.took.slice(0, n)) > SPARE_MAX_MS) { this.heardAt.splice(0, n); this.took.splice(0, n) }
    }
    let least = Infinity, most = -Infinity, second = -Infinity
    for (const d of this.took) {
      if (d < least) least = d
      if (d > most) { second = most; most = d } else if (d > second) second = d
    }
    this.quickest = least
    this.late = second > least ? second - least : 0
  }

  /** The moment to draw at `now` when nothing is in the way. */
  aim(now: number): number { return now - this.quickest - this.delay }

  /** Go straight there, or as far as there is something to draw: the first message, a long silence, a tab that was away. */
  snap(now: number, horizon = Infinity): void {
    this.at = Math.min(horizon, this.aim(now))
    this.stepped = now
    this.pace = 1
  }

  /** Go back to a moment not drawn yet (they set off while a rest was being played, and it was heard late). */
  rewind(to: number): void { if (to < this.at) this.at = to }

  /** Whether it is so far behind what it holds (up to `horizon`) that playing fast would be a rush. */
  lost(now: number, horizon: number): boolean {
    return this.aim(now) - this.at > SKIP_BEHIND_MS && horizon - this.at > SKIP_BEHIND_MS / 2
  }

  /** One frame on, never past `horizon`, the last moment it has something to draw for. */
  step(now: number, horizon: number): number {
    const dt = Math.max(0, now - this.stepped)
    this.stepped = now
    if (Number.isNaN(this.at)) { this.snap(now, horizon); return this.at }
    const behind = this.aim(now) - this.at
    let want = 1
    if (behind < 0) want = 1 - Math.min(DRIFT, -behind / 1_000)
    else if (behind <= DRIFT_FULL_MS) want = 1 + behind / 1_000
    else want = 1 + clamp((behind / 1_000) * CATCH_UP_PER_S, DRIFT, CATCH_UP_MAX)
    const left = horizon - this.at
    // An even braking: the speed falls with the root of what is left, so it comes to rest in good time and not by halves for ever.
    if (left < BRAKE_MS) want = Math.min(want, Math.sqrt(Math.max(0, left) / BRAKE_MS))
    this.pace = Math.min(want, this.pace + dt / RESUME_MS)
    if (left < 0.5) { this.pace = 0; if (left > 0) this.at = horizon; return this.at }
    this.at = Math.min(horizon, this.at + dt * this.pace)
    return this.at
  }
}
