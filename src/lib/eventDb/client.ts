/**
 * client.ts - how the page reaches the database: through the event worker
 * where there is one, and otherwise right here, running the same code on the
 * main thread (the fallback lib/sigCheck.ts takes). A worker that cannot
 * start, fails, or does not answer in time is given up for the rest of the
 * page, and what it had not answered runs here instead, in order. Every op is
 * safe to run twice, so a call the worker finished without saying so does no harm.
 */

import { answer, type EventDbOp, type EventDbOps, type EventDbRequest, type EventDbResponse } from './ops'
import { laneOf } from './lanes'
import { onNote, type EventDbNote } from './channel'
import { countingTasks, timeRestOfTask } from '../taskStats'

/** Who this tab is, in the notes every committed write posts. */
export const TAB_ID = `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`

/** How long the worker gets to answer an ordinary call before it is given up. */
export const WORKER_PATIENCE_MS = 10_000

interface Waiting { request: EventDbRequest; settle: (response: EventDbResponse) => void; timer: ReturnType<typeof setTimeout> | null; patienceMs: number }

let worker: Worker | null = null
/** True once the worker is given up, or was never there to begin with. */
let here = typeof Worker === 'undefined'
let calls = 0
const waiting = new Map<number, Waiting>()
/** Calls made on the main thread run one at a time per lane, in the order made, as the worker's do (lanes.ts). */
const hereQueues: Record<'main' | 'background' | 'scan', Promise<unknown>> = { main: Promise.resolve(), background: Promise.resolve(), scan: Promise.resolve() }

/**
 * The worker answers each lane's calls one at a time, in order (lanes.ts),
 * so a call's patience runs only while it is the one being answered in its
 * lane: the oldest call of each lane has a timer, and the ones behind it start
 * theirs when it answers. A call queued behind a whole chain's commit (two
 * minutes' patience) is waiting its turn, not ignored, and must not give the
 * worker up mid-commit (2026-11-30). A call of the `now` lane has its own timer
 * from the start.
 */
function armTimers(): void {
  const armed = new Set<string>()
  const queued = [...waiting.values()].sort((a, b) => a.request.call - b.request.call)
  // The main lane's call being answered, when it is a long one (a whole chain's
  // commit, two minutes): the worker is busy with it, not gone, and a look or a
  // background pass answered slowly meanwhile must not give it up mid-commit
  // (review of #1033). Their patience is at least the long call's.
  const mainHead = queued.find((w) => laneOf(w.request.op) === 'main')
  const floor = mainHead?.patienceMs ?? 0
  for (const w of queued) {
    const lane = laneOf(w.request.op)
    if (lane === 'now' || !armed.has(lane)) {
      armed.add(lane)
      w.timer ??= setTimeout(() => giveUp('did not answer'), lane === 'main' ? w.patienceMs : Math.max(w.patienceMs, floor))
    } else if (w.timer) { clearTimeout(w.timer); w.timer = null }
  }
}

/**
 * An op on the main thread, within `patienceMs` of when it starts (its turn in its lane), as the worker's calls are
 * (armTimers). Past that it answers TimeoutError and its lane moves on: IndexedDB that hangs here (2026-12-19: a
 * commit that never answered held every move after it until a reload) costs a caller its patience, never the page.
 * The op itself is not stopped, and what it answers late is dropped: every op is safe to run twice, and a commit
 * that lands late is one the next commit finds (lib/chainStore.ts run, `maybeLanded`).
 */
function runHere(request: EventDbRequest, patienceMs: number = WORKER_PATIENCE_MS): Promise<EventDbResponse> {
  const lane = laneOf(request.op)
  const limited = (): Promise<EventDbResponse> => {
    let timer: ReturnType<typeof setTimeout> | undefined
    const late = new Promise<EventDbResponse>((resolve) => {
      timer = setTimeout(() => resolve({ call: request.call, ok: false, name: 'TimeoutError', message: `${request.op} did not answer in ${patienceMs} ms` }), patienceMs)
    })
    return Promise.race([answer(request), late]).finally(() => clearTimeout(timer))
  }
  if (lane === 'now') return limited()
  const next = hereQueues[lane].then(limited)
  hereQueues[lane] = next
  return next
}

/** Give up the worker: what it has not answered runs here, in the order it was asked. */
function giveUp(why: string): void {
  if (here) return
  here = true
  console.warn(`[events] the event worker ${why}: the database runs on the main thread for this page`)
  try { worker?.terminate() } catch { /* already gone */ }
  worker = null
  const orphans = [...waiting.values()].sort((a, b) => a.request.call - b.request.call)
  waiting.clear()
  for (const w of orphans) {
    if (w.timer) clearTimeout(w.timer)
    void runHere(w.request, w.patienceMs).then(w.settle)
  }
}

function started(): Worker | null {
  if (here) return null
  if (worker) return worker
  try {
    const w = new Worker(new URL('../../workers/events.worker.ts', import.meta.url), { type: 'module' })
    w.onmessage = (message: MessageEvent<EventDbResponse>) => {
      // For the diagnostics (lib/taskStats.ts): which call's answer this was, from before its copy is read here. The
      // owner's diag of 2026-12-03 could say only that this handler took 425 ms while he walked, and 625 ms at load:
      // an answer as big as a whole chain is copied on the main thread when first read, then handed to its awaiters.
      const t0 = countingTasks() ? performance.now() : 0
      const entry = waiting.get(message.data.call)
      if (t0 && entry) timeRestOfTask(`eventdb:${entry.request.op}`, t0)
      // A worker that cannot do what it was asked is given up, as one that went
      // quiet is, and the same call runs here with what it had not answered. A
      // full disk is the disk's doing, and would be just as full here.
      if (entry && !message.data.ok && message.data.name !== 'QuotaExceededError') {
        giveUp(`answered ${message.data.name}`)
        return
      }
      if (entry) {
        waiting.delete(message.data.call)
        if (entry.timer) clearTimeout(entry.timer)
        entry.settle(message.data)
      }
      // A worker answering is a worker alive: it runs one request at a time, so
      // what waits behind a long one has only been waiting its turn. The call
      // now at the head of the queue starts its patience afresh.
      if (entry && laneOf(entry.request.op) !== 'now') {
        const lane = laneOf(entry.request.op)
        for (const w2 of waiting.values()) if (w2.timer && laneOf(w2.request.op) === lane) { clearTimeout(w2.timer); w2.timer = null }
      }
      armTimers()
    }
    w.onerror = () => giveUp('failed')
    worker = w
    return w
  } catch {
    giveUp('could not start')
    return null
  }
}

/** Run an op. Rejects with what stopped it, by name, so a caller can tell a full disk from the rest. */
export function callEventDb<K extends EventDbOp>(op: K, args: Parameters<EventDbOps[K]>, patienceMs = WORKER_PATIENCE_MS): Promise<Awaited<ReturnType<EventDbOps[K]>>> {
  const request: EventDbRequest = { call: ++calls, op, args }
  return new Promise<EventDbResponse>((settle) => {
    const w = started()
    if (!w) { void runHere(request, patienceMs).then(settle); return }
    waiting.set(request.call, { request, settle, timer: null, patienceMs })
    armTimers()
    try {
      w.postMessage(request)
    } catch {
      giveUp('refused a message')
    }
  }).then((response) => {
    if (response.ok) return response.value as Awaited<ReturnType<EventDbOps[K]>>
    throw Object.assign(new Error(response.message), { name: response.name })
  })
}

/** How long the store gets to show it works, wherever it is tried. No answer in time means it does not. */
export const PROBE_PATIENCE_MS = 3_000

/**
 * Whether the store works where it will run. The worker is asked first. One that
 * fails or does not answer in time is given up, and the same probe runs on the
 * main thread, where the database then lives for this page.
 */
export async function probeWhereItRuns(patienceMs = PROBE_PATIENCE_MS): Promise<boolean> {
  const within = (p: Promise<boolean>): Promise<boolean> => {
    let timer: ReturnType<typeof setTimeout> | undefined
    return Promise.race([p, new Promise<boolean>((resolve) => { timer = setTimeout(() => resolve(false), patienceMs) })]).finally(() => clearTimeout(timer))
  }
  if (started()) {
    if (await within(callEventDb('probeStore', []).catch(() => false))) return true
    giveUp('failed the store probe')
  }
  return within(runHere({ call: ++calls, op: 'probeStore', args: [] }, patienceMs).then((r) => r.ok && r.value === true))
}

/** Hear what other tabs committed: this tab's own writes are left out. The returned function stops listening. */
export function onOtherTab(listen: (note: EventDbNote) => void): () => void {
  return onNote((note) => { if (note.by !== TAB_ID) listen(note) })
}

/** Whether this browser has IndexedDB at all (node under the tests has none unless a test installs one). */
export function eventDbAvailable(): boolean {
  return typeof indexedDB !== 'undefined'
}
