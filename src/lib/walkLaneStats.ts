/**
 * walkLaneStats.ts: for the diagnostics (lib/diag.ts), where a WALK step's
 * time goes on its way to the chain (store/useCyberspace.ts, the lanes).
 *
 * arkinox, 2026-11-30: with his key on his laptop "my chain gets backed up
 * pretty easily. It NEVER gets backed up on my phone." Measured here
 * (walk-backlog-probe), a step's proof takes 2 to 20 ms and its signature
 * 2 to 3 ms, and the lanes keep up with 20 to 30 turns a second, where a
 * walk makes 1 to 3. So a backlog means something on that machine adds a
 * third of a second or more to every step, and only a capture there can say
 * which stage. Each is timed here, per step:
 *
 * | Label | From | To |
 * |---|---|---|
 * | proof | the proof asked of the worker | its answer handled on the page (the worker's own time, plus the wait for the page to take it) |
 * | proof:worker | the worker starting the proof | the worker done (its own time) |
 * | check | the look at this device's saved chain before a proof (headCheckedHere) | its answer |
 * | turn | a proved step ready for its look at the relays | the step before it done with its own look (one at a time) |
 * | look | its look at the relays (confirmHead) | the answer |
 * | sign | the signer asked | the signature back |
 * | wait | the step proved | the step on your chain |
 * | commit | a save of the chain asked of the store's worker | its answer |
 * | ahead | (not a time) the events ahead each time a step lands: n steps, ms their sum, max the most |
 *
 * Nothing is kept until a capture asks (countLanes), and then only counts
 * and sums: never a coordinate, an id or a key.
 */

export interface LaneStat { n: number; ms: number; max: number }

let stats: Map<string, LaneStat> | null = null

/** Start counting, and get the window's counts with `take` (each take starts a fresh window). */
export function countLanes(): { take: () => Map<string, LaneStat> } {
  stats ??= new Map()
  return { take: () => { const out = stats ?? new Map(); stats = new Map(); return out } }
}

/** Whether a capture counts now: callers may skip their timing otherwise. */
export function countingLanes(): boolean {
  return stats !== null
}

/** One measurement under `label`: ms for a time, or a count for `ahead`. */
export function laneRecord(label: string, ms: number): void {
  if (!stats || !Number.isFinite(ms)) return
  let s = stats.get(label)
  if (!s) { s = { n: 0, ms: 0, max: 0 }; stats.set(label, s) }
  s.n++
  s.ms += ms
  if (ms > s.max) s.max = ms
}

/** Now, in ms, for a stage's start: 0 when nothing counts, so the timing costs nothing then. */
export function laneNow(): number {
  return stats !== null ? performance.now() : 0
}

/** The time since `t0` (from laneNow) under `label`. Nothing when nothing counted at the start. */
export function laneSince(label: string, t0: number): void {
  if (t0 === 0 || !stats) return
  laneRecord(label, performance.now() - t0)
}
