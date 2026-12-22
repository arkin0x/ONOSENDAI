/**
 * lanes.ts - the queue each database call waits in, the same in the event
 * worker (workers/events.worker.ts) and on the main thread (client.ts). A
 * module of its own, so both, and the tests that replace the ops with fakes,
 * read one table.
 *
 * | Lane | Ops | Why |
 * |---|---|---|
 * | `now` | chainHead | one small record, read: a move's look never waits out a long commit |
 * | `background` | markChainVerdicts, slimChainRows, checkChainRows, flagRows, markSeen, rehydrateRows | whole-chain passes, each in small transactions that check what they change as they change it, so they may run beside a commit; on a 20,000-move chain a verdict pass took 50 s, and every WALK step's commit waited behind it (2026-11-30) |
 * | `scan` | chainBuilderTags | a read of a whole chain in small read-only transactions, writing nothing, so it may run beside a commit and beside the passes: behind a verdict pass (every row again whenever the head moved, as after any session) your own builder keys' check missed its 10 s and read 20 pages of the relay instead (review of #1165) |
 * | `main` | everything else, unpinRetired among it: a part at a time, never beside this tab's own long commit, whose rows wait at places it would empty | in the order asked, one at a time, so a tab's writes land in the order it made them |
 */
export type EventDbLane = 'now' | 'background' | 'scan' | 'main'
const BACKGROUND: ReadonlySet<string> = new Set(['markChainVerdicts', 'slimChainRows', 'checkChainRows', 'flagRows', 'markSeen', 'rehydrateRows'])
export function laneOf(op: string): EventDbLane {
  return op === 'chainHead' ? 'now' : op === 'chainBuilderTags' ? 'scan' : BACKGROUND.has(op) ? 'background' : 'main'
}
