/**
 * chainProofs.ts - the proofs of work in another player's chain, checked in the background after a chain read (trust
 * then verify, design step 5, "proofs by size of move"; ideation/TRUST-THEN-VERIFY.md).
 *
 * A chain read (lib/neighborChains.ts) judges each step's shape and the relay's rules, which look at a proof's form and
 * not its work, so a hop whose tags are well formed but whose work is wrong reads as valid. Here every hop and sidestep
 * on the valid stretch of the chain is checked at Level 1, exactly as the head check checks a newest action
 * (lib/headCheck.ts checkHeadClaim: a hop first with no exemptions and, only when that fails, with the version 1 hops
 * exempt under spec 5.13; a sidestep in full). A step whose proof fails is a proven break: the chain stops there, and
 * presence sends the player back to their spawn (store/usePresence.ts).
 *
 * ORDER. Within a player, the biggest claimed moves first (moveSize: the tallest Cantor height the move crosses), so a
 * forger's big jump is found before the many small steps around it; equal sizes newest first. Stops at the first
 * failure. Not newest-first sampling: every step is checked in the end.
 *
 * REMEMBERED. Per player, the steps that passed under their current spawn, and the one that failed, for the
 * PROOFS_KEPT players seen most recently. A later read checks only the steps not yet passed. A new spawn starts again.
 * A step the head check already passed is not checked again.
 *
 * NOT KNOWN YET. A check that could not answer (the exemption list did not load, or a slice ran past
 * PROOF_SLICE_TIMEOUT_MS) stops that player's checks as not known yet, never broken. They are asked again after a
 * backoff (lib/neighborChains.ts, PROOF_RETRY_MS) or by the next read, never before PROOF_COOLDOWN_MS when a slice ran
 * out of time (proofsCoolUntil), so a step too slow for this device is not retried on every read.
 *
 * SLICES. The checks run in one worker kept for the page (workers/chainProof.worker.ts), in slices of about
 * PROOF_SLICE_MS, one player per slice. Between slices the player asked for most recently goes next, so someone who just
 * moved near you takes over from a long history at once. One waiting job per player (a newer read takes its place), at
 * most PROOF_JOBS_CAP waiting (past it the oldest is let go). A job let go answers `busy`: nothing is known, and it is
 * asked again when the queue drains (onProofQueueIdle), or by the next read.
 */

import { coordToXyz, findLcaHeight, hexToCoord } from 'cyberspace-core'
import type { ActionEvent } from './events'
import { checkHeadClaim, headVerdictOf, type HeadClaim, type HeadVerdict } from './headCheck'

/** One step to check: its event id, its size, and its claim (or the verdict when it needs none: headClaimOf). */
export interface ProofItem {
  id: string
  size: number
  claim: HeadClaim | HeadVerdict
}

/** What checking a chain's proofs found: the id of the first step whose proof fails, every step held, not known yet, or let go. */
export type ProofOutcome = { broken: string } | 'held' | 'unknown' | 'busy'

/** About how long one slice runs, ms, before the next player can take over. */
export const PROOF_SLICE_MS = 50
/** Most steps sent in one slice; the worker stops sooner when the slice's time is up. */
export const PROOF_SLICE_MAX = 64
/** A slice still running after this long, ms, is not known yet, and its worker is restarted. */
export const PROOF_SLICE_TIMEOUT_MS = 8_000
/** Most players waiting for their proofs to be checked. */
export const PROOF_JOBS_CAP = 64
/** How many players' passed steps are remembered: the most recently seen. */
export const PROOFS_KEPT = 500
/** After a slice of a player's ran past its time limit, ms: their checks wait this long, so a slow phone does not restart the worker on every read of them. */
export const PROOF_COOLDOWN_MS = 10 * 60_000

/** The tallest Cantor height a hop or sidestep crosses, from its `c` to its `C`: the bigger the move, the sooner it is checked. */
export function moveSize(a: ActionEvent): number {
  if (!a.prevCoordHex) return 0
  let f
  try { f = coordToXyz(hexToCoord(a.prevCoordHex)) } catch { return 0 }
  return Math.max(findLcaHeight(f.x, a.position.x), findLcaHeight(f.y, a.position.y), findLcaHeight(f.z, a.position.z))
}

/**
 * Check `items` in order until the first that does not pass, or until `budgetMs` is spent after at least one: the
 * verdicts of those checked. Wherever it runs (the worker, or the page without one).
 */
export async function checkSlice(
  items: Array<{ id: string; claim: HeadClaim }>,
  budgetMs: number,
  loadList: () => Promise<ReadonlySet<string>>,
  now: () => number = () => performance.now(),
): Promise<HeadVerdict[]> {
  const start = now()
  const out: HeadVerdict[] = []
  for (const item of items) {
    const v = await checkHeadClaim(item.claim, loadList).catch((): HeadVerdict => 'unknown')
    out.push(v)
    if (v !== 'pass' || now() - start >= budgetMs) break
  }
  return out
}

/** Where a slice is checked, and how a stuck worker is shut. Swapped in tests. */
export const chainProofDeps: {
  run: (items: Array<{ id: string; claim: HeadClaim }>, budgetMs: number) => Promise<HeadVerdict[]>
  restart: () => void
} = {
  run: (items, budgetMs) => runInWorker(items, budgetMs),
  restart: () => restartWorker(),
}

type Memory = { spawnId: string; passed: Set<string>; failed: string | null; coolUntil: number }
/** Per player, what is known under their current spawn, least recently seen first. */
const memory = new Map<string, Memory>()

function memoryOf(pubkey: string, spawnId: string): Memory {
  let m = memory.get(pubkey)
  if (!m || m.spawnId !== spawnId) m = { spawnId, passed: new Set(), failed: null, coolUntil: 0 }
  memory.delete(pubkey)
  memory.set(pubkey, m)
  while (memory.size > PROOFS_KEPT) memory.delete(memory.keys().next().value as string)
  return m
}

/** Until when `pubkey`'s checks under `spawnId` wait after a slice ran out of time, ms since the epoch (0: they do not). */
export function proofsCoolUntil(pubkey: string, spawnId: string): number {
  const m = memory.get(pubkey)
  return m && m.spawnId === spawnId ? m.coolUntil : 0
}

/** The id of the step whose proof failed under this spawn, if one did. */
export function proofFailureOf(pubkey: string, spawnId: string): string | null {
  const m = memory.get(pubkey)
  return m && m.spawnId === spawnId ? m.failed : null
}

type Job = { pubkey: string; mem: Memory; todo: ProofItem[]; seq: number; done: (o: ProofOutcome) => void }
const jobs = new Map<string, Job>()
let current: Job | null = null
let seq = 0

/**
 * Check the proofs of `items`, steps of `pubkey`'s chain under `spawnId`, biggest first, skipping what is already known.
 * Resolves when one fails, when all hold, when one cannot be known yet, or when the job is let go (`busy`).
 */
export function proveChain(pubkey: string, spawnId: string, items: ProofItem[]): Promise<ProofOutcome> {
  const mem = memoryOf(pubkey, spawnId)
  if (mem.failed) return Promise.resolve({ broken: mem.failed })
  if (Date.now() < mem.coolUntil) return Promise.resolve('unknown')
  const todo: ProofItem[] = []
  for (const item of items) {
    if (mem.passed.has(item.id)) continue
    if (item.claim === 'pass' || headVerdictOf(item.id) === 'pass') { mem.passed.add(item.id); continue }
    todo.push(item)
  }
  // Biggest first; equal sizes newest first (items come in chain order).
  const order = todo.map((item, i) => ({ item, i })).sort((a, b) => b.item.size - a.item.size || b.i - a.i).map((x) => x.item)
  if (order.length === 0) return Promise.resolve('held')
  return new Promise<ProofOutcome>((done) => {
    const before = jobs.get(pubkey)
    if (before) { jobs.delete(pubkey); before.done('busy') }
    jobs.set(pubkey, { pubkey, mem, todo: order, seq: ++seq, done })
    if (jobs.size > PROOF_JOBS_CAP) {
      let oldest: Job | null = null
      for (const j of jobs.values()) if (j !== current && (!oldest || j.seq < oldest.seq)) oldest = j
      if (oldest) { jobs.delete(oldest.pubkey); oldest.done('busy') }
    }
    pump()
  })
}

/** Settle `job`: it leaves the queue with `o`. */
function finish(job: Job, o: ProofOutcome): void {
  if (jobs.get(job.pubkey) === job) jobs.delete(job.pubkey)
  job.done(o)
}

/** Told each time the queue drains: nothing waiting, nothing running. */
const idleListeners = new Set<() => void>()

/** Call `fn` each time the queue drains, so a job let go while it was full can be asked again then. Returns the way to stop. */
export function onProofQueueIdle(fn: () => void): () => void {
  idleListeners.add(fn)
  return () => { idleListeners.delete(fn) }
}

function pump(): void {
  if (current) return
  if (jobs.size === 0) {
    for (const fn of [...idleListeners]) fn()
    return
  }
  let job: Job | null = null
  for (const j of jobs.values()) if (!job || j.seq > job.seq) job = j
  const next = job!
  current = next
  // A step whose claim is already a verdict needs no slice.
  while (next.todo.length > 0 && typeof next.todo[0].claim === 'string') {
    const item = next.todo.shift()!
    const v = item.claim as HeadVerdict
    if (v !== 'pass') {
      current = null
      if (v === 'broken') { next.mem.failed = item.id; finish(next, { broken: item.id }) } else finish(next, 'unknown')
      pump()
      return
    }
    next.mem.passed.add(item.id)
  }
  if (next.todo.length === 0) { current = null; finish(next, 'held'); pump(); return }
  const slice: Array<{ id: string; claim: HeadClaim }> = []
  for (const item of next.todo) {
    if (typeof item.claim === 'string' || slice.length >= PROOF_SLICE_MAX) break
    slice.push({ id: item.id, claim: item.claim })
  }
  let timer: ReturnType<typeof setTimeout> | null = null
  const late = new Promise<HeadVerdict[]>((resolve) => {
    timer = setTimeout(() => {
      next.mem.coolUntil = Date.now() + PROOF_COOLDOWN_MS
      resolve([])
      chainProofDeps.restart()
    }, PROOF_SLICE_TIMEOUT_MS)
  })
  let ran: Promise<HeadVerdict[]>
  try { ran = chainProofDeps.run(slice, PROOF_SLICE_MS) } catch { ran = Promise.resolve([]) }
  void Promise.race([ran.catch((): HeadVerdict[] => []), late]).then((verdicts) => {
    if (timer) clearTimeout(timer)
    if (current === next) current = null
    // A job that was let go or replaced meanwhile: what passed still counts for this spawn, nothing else is told.
    const live = jobs.get(next.pubkey) === next
    let outcome: ProofOutcome | null = verdicts.length === 0 ? 'unknown' : null
    for (let i = 0; i < verdicts.length && !outcome; i++) {
      const id = slice[i].id
      if (verdicts[i] === 'pass') { next.mem.passed.add(id); continue }
      if (verdicts[i] === 'broken') { next.mem.failed = id; outcome = { broken: id } } else outcome = 'unknown'
    }
    if (live) {
      next.todo = next.todo.filter((item) => !next.mem.passed.has(item.id))
      if (!outcome && next.todo.length === 0) outcome = 'held'
      if (outcome) finish(next, outcome)
    }
    pump()
  })
}

/** For tests: forget what is known, drop the queue, and shut the worker. */
export function resetChainProofs(): void {
  memory.clear()
  for (const j of jobs.values()) j.done('busy')
  jobs.clear()
  current = null
  restartWorker()
  workerBroken = false
}

let worker: Worker | null = null
let workerBroken = false
let nextId = 0
const waiting = new Map<number, (v: HeadVerdict[]) => void>()

async function loadListHere(): Promise<ReadonlySet<string>> {
  return (await import('./v1HopList')).loadV1HopList()
}

/** Shut the worker, if any: what it was asked is not known, and the next slice starts a fresh one. */
function restartWorker(): void {
  const w = worker
  worker = null
  if (w) {
    w.onmessage = null
    w.onerror = null
    w.terminate()
  }
  for (const done of waiting.values()) done([])
  waiting.clear()
}

function runInWorker(items: Array<{ id: string; claim: HeadClaim }>, budgetMs: number): Promise<HeadVerdict[]> {
  if (typeof Worker === 'undefined' || workerBroken) return checkSlice(items, budgetMs, loadListHere)
  if (!worker) {
    let w: Worker
    try {
      w = new Worker(new URL('../workers/chainProof.worker.ts', import.meta.url), { type: 'module' })
    } catch {
      workerBroken = true
      return checkSlice(items, budgetMs, loadListHere)
    }
    w.onmessage = (e: MessageEvent<{ id: number; verdicts: HeadVerdict[] }>) => {
      const done = waiting.get(e.data.id)
      waiting.delete(e.data.id)
      done?.(e.data.verdicts)
    }
    // A worker whose file could not load: what it was asked is not known, and every later slice runs here.
    w.onerror = () => {
      workerBroken = true
      restartWorker()
    }
    worker = w
  }
  const id = ++nextId
  const w = worker
  return new Promise<HeadVerdict[]>((resolve) => {
    waiting.set(id, resolve)
    w.postMessage({ id, items, budgetMs })
  })
}
