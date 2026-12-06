/**
 * lanes.ts - the queue each database call waits in, the same in the event
 * worker (workers/events.worker.ts) and on the main thread (client.ts). A
 * module of its own, so both, and the tests that replace the ops with fakes,
 * read one table.
 *
 * | Lane | Ops | Why |
 * |---|---|---|
 * | `now` | chainHead | one small record, read: a move's look never waits out a long commit |
 * | `background` | markChainVerdicts, slimChainRows, checkChainRows, flagRows, markSeen, rehydrateRows, chainBuilderTags | whole-chain passes, each in small transactions that check what they change as they change it, so they may run beside a commit; on a 20,000-move chain a verdict pass took 50 s, and every WALK step's commit waited behind it (2026-11-30) |
 * | `main` | everything else | in the order asked, one at a time, so a tab's writes land in the order it made them |
 */
export type EventDbLane = 'now' | 'background' | 'main'
const BACKGROUND: ReadonlySet<string> = new Set(['markChainVerdicts', 'slimChainRows', 'checkChainRows', 'flagRows', 'markSeen', 'rehydrateRows', 'chainBuilderTags'])
export function laneOf(op: string): EventDbLane {
  return op === 'chainHead' ? 'now' : BACKGROUND.has(op) ? 'background' : 'main'
}
