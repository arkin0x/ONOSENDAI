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
 * | proof:start | the proof asked of the worker | the worker starting it (a worker still loading, or busy, waits here) |
 * | proof:back | the worker done | its answer handled on the page (a busy page waits here) |
 * | proof:h | (not a time) the step's tallest axis height: n steps, ms their sum, max the tallest |
 * | proof:K | (not a time) the step's K at its destination, the same way |
 * | proof:slow:hH:KK | a step whose proof took the worker SLOW_PROOF_MS or more, by its height and K | its worker time |
 * | proof:sidestep:hH | a step signed as a sidestep (lib/walkSidestep.ts: a hop above h12 in WALK), by its height, lanes or route | its worker time |
 * | proof:slow:sidestep:hH:KK | a sidestep step of SLOW_PROOF_MS or more | its worker time |
 * | check | the look at this device's saved chain before a proof (headCheckedHere) | its answer |
 * | turn | a proved step ready for its look at the relays | the step before it done with its own look (one at a time) |
 * | look | its look at the relays (confirmHead) | the answer |
 * | look:why | (not a time) why a look asked the relays or not, by standingHead's reason: holds, first-look, moves-not-in-hand, pinned-not-current>holds and so on | n looks |
 * | sign | the signer asked | the signature back |
 * | wait | the step proved | the step on your chain |
 * | commit | a save of the chain asked of the store's worker | its answer |
 * | ahead | (not a time) the events ahead each time a step lands: n steps, ms their sum, max the most |
 *
 * Nothing is kept until a capture asks (countLanes), and then only counts
 * and sums: never a coordinate, an id or a key.
 *
 * 2026-12-06 (his phone at block 101, ?diag=1): one step's proof took the
 * worker 16,456 ms where they take 10 to 30. The step crossed a 2^17 line on
 * one axis, so its hop was an h17 one. The height, K and the wait before the
 * worker took it are counted now, so the next capture says which it was.
 * Since the ruling of the same day, such a step sidesteps instead, and is
 * listed as proof:sidestep:h17.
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

/** A step's proof at least this long to the worker is listed on its own, by its height and K. */
export const SLOW_PROOF_MS = 1000

/** What a local proof's answer says of itself (workers/proof.worker.ts ProofResponse 'done'). */
export interface LaneProofDone {
  /** What the step signs: a hop when absent. */
  mode?: 'hop' | 'sidestep'
  elapsedMs: number
  /** performance.timeOrigin + performance.now() in the worker as it began. */
  startedAt?: number
  lca: { x: number; y: number; z: number }
  terrainK: number
}

/**
 * A WALK step's proof answered: the worker's own time, the wait before it
 * began and the wait after it ended, its height and its K. `askedAt` is the
 * laneNow() the proof was asked at (0 when nothing counted then), `now` the
 * page's performance.now() as the answer is handled.
 */
export function laneProofDone(done: LaneProofDone, askedAt: number, now: number = performance.now()): void {
  if (askedAt === 0 || !stats) return
  laneRecord('proof:worker', done.elapsedMs)
  const h = Math.max(done.lca.x, done.lca.y, done.lca.z)
  laneRecord('proof:h', h)
  laneRecord('proof:K', done.terrainK)
  if (done.mode === 'sidestep') laneSidestepDone(done)
  else if (done.elapsedMs >= SLOW_PROOF_MS) laneRecord(`proof:slow:h${h}:K${done.terrainK}`, done.elapsedMs)
  if (done.startedAt === undefined || !Number.isFinite(done.startedAt)) return
  // Both clocks as times since the epoch: the worker's time origin is its own.
  const origin = performance.timeOrigin
  laneRecord('proof:start', Math.max(0, done.startedAt - (origin + askedAt)))
  laneRecord('proof:back', Math.max(0, origin + now - (done.startedAt + done.elapsedMs)))
}

/**
 * A WALK step signed as a sidestep: its worker time under proof:sidestep:hH.
 * The lanes count it through laneProofDone; a route's sidestep (several
 * events, store/useCyberspace.ts finishProof) is counted here directly. A
 * slow one is listed as proof:slow:sidestep:hH:KK either way.
 */
export function laneSidestepDone(done: Pick<LaneProofDone, 'elapsedMs' | 'lca' | 'terrainK'>): void {
  if (!stats) return
  const h = Math.max(done.lca.x, done.lca.y, done.lca.z)
  laneRecord(`proof:sidestep:h${h}`, done.elapsedMs)
  if (done.elapsedMs >= SLOW_PROOF_MS) laneRecord(`proof:slow:sidestep:h${h}:K${done.terrainK}`, done.elapsedMs)
}
