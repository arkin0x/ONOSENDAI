/**
 * lanes.ts - which line a database call waits in, in the worker and on the
 * main thread alike (workers/events.worker.ts, client.ts). Its own module, so
 * they and the tests that stand in for the ops all read one table.
 *
 * | Lane | Ops | Why |
 * |---|---|---|
 * | `now` | chainHead | one small record, read: a move's look never waits out a long commit |
 * | `background` | markChainVerdicts, slimChainRows, checkChainRows, flagRows | whole-chain passes, each in small transactions that check what they change as they change it, so they may run beside a commit; on a 20,000-move chain a verdict pass took 50 s, and every WALK step's commit waited behind it (2026-11-30) |
 * | `main` | everything else | in the order asked, one at a time, so a tab's writes land in the order it made them |
 */
export type EventDbLane = 'now' | 'background' | 'main'
const BACKGROUND: ReadonlySet<string> = new Set(['markChainVerdicts', 'slimChainRows', 'checkChainRows', 'flagRows'])
export function laneOf(op: string): EventDbLane {
  return op === 'chainHead' ? 'now' : BACKGROUND.has(op) ? 'background' : 'main'
}
