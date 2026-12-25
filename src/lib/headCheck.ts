/**
 * headCheck.ts - the head check: another player's newest action, checked on its own before anything counts them
 * (trust then verify, design step 2, ruled 12-25; ideation/TRUST-THEN-VERIFY.md).
 *
 * Another player is drawn at their newest action the moment it arrives, as before; drawing never waits on this. But
 * the sector chip and the arrival chime count a player only once their newest action holds up by itself: its signature,
 * and the proof of work it carries. A fresh key that posts a forged hop beside you is drawn, and never counted or
 * chimed for. Nothing here touches your own chain, which keeps its own checks exactly as before.
 *
 * WHAT IS CHECKED. Only the action itself, never its history (that is the background verifier's, a later step):
 * - its signature (verifiedSigs verifyOnce; the relay pool has checked it already, so this is a compare);
 * - a hop's Level 1 proof from its own `c` to its `C` (cyberspace-core verifyHopLevel1), first with no exemptions and,
 *   only when that fails, again with the version 1 hops exempt under spec 5.13 (lib/v1HopList), so the common case
 *   never loads the list;
 * - a sidestep's Level 1 proof (lib/sidestepLevel1).
 * A spawn carries no work. A boarding, a ride and a game's enter or exit carry none this check can see on its own: a
 * ride's path check needs the action before it, and comes with the background verifier (design step 6).
 *
 * VERDICTS. `pass`: it holds. `broken`: validly signed and its own proof fails, or a proof-carrying action without one,
 * a proven break. `junk`: its signature fails; anyone can post junk in someone's name, so junk is missing, never a
 * break (design step 5). `unknown`: the exemption list could not load, or the check gave no answer within
 * HEAD_CHECK_TIMEOUT_MS of starting to run, so nothing is known yet; never kept, so the next ask checks again
 * (store/usePresence.ts asks again after a short wait, and counts the player as before if no verdict comes in time).
 * Apart from verdicts, a check that never ran answers `busy` (THE QUEUE below).
 *
 * COST. A hop is about 5 ms at 4x throttle (worst seen 43 ms) and a sidestep about 0.3 s (ideation benchmark), so both
 * run in one worker kept for the page (workers/head.worker.ts), one at a time through the queue below, here only where
 * no worker can start.
 */

import { coordToXyz, hexToCoord, verifyHopLevel1, type HopClaim, type SidestepClaim } from 'cyberspace-core'
import type { ActionEvent, NostrEvent } from './events'
import { parseAction } from './events'
import { checkSidestepClaim, sidestepClaimOf } from './sidestepLevel1'
import { verifyOnce } from './verifiedSigs'

export type HeadVerdict = 'pass' | 'broken' | 'junk' | 'unknown'

/** What the worker is asked: a hop's claim (no exemption list: the worker loads it when needed) or a sidestep's. */
export type HeadClaim = { kind: 'hop'; claim: Omit<HopClaim, 'grandfathered'> } | { kind: 'sidestep'; claim: SidestepClaim }

const HEX64 = /^[0-9a-f]{64}$/

/**
 * The claim the head check runs for this action, or its verdict when none is needed: `pass` for an action that carries
 * no work this check can see, `broken` for a hop or sidestep missing what its proof needs.
 */
export function headClaimOf(ev: NostrEvent, action: ActionEvent): HeadClaim | HeadVerdict {
  if (action.type !== 'hop' && action.type !== 'sidestep') return 'pass'
  const from = action.prevCoordHex
  const prev = action.previousId
  if (!from || !HEX64.test(from) || !prev || !HEX64.test(prev)) return 'broken'
  if (action.type === 'sidestep') {
    const claim = sidestepClaimOf(ev, from, action.position, action.plane, prev)
    return Array.isArray(claim) ? 'broken' : { kind: 'sidestep', claim }
  }
  const tagOf = (name: string): string | undefined => ev.tags.find((t) => t[0] === name)?.[1]
  const f = coordToXyz(hexToCoord(from))
  return {
    kind: 'hop',
    claim: {
      from: { x: f.x, y: f.y, z: f.z, plane: f.plane },
      to: { x: action.position.x, y: action.position.y, z: action.position.z, plane: action.plane },
      previousEventIdHex: prev,
      proof: tagOf('proof'),
      nonce: tagOf('mn'),
      openings: tagOf('mp'),
      eventId: ev.id,
    },
  }
}

/** A hop's Level 1 under `grandfathered`, a throw counted as a failure. */
function hopFails(claim: Omit<HopClaim, 'grandfathered'>, grandfathered: ReadonlySet<string>): boolean {
  try { return verifyHopLevel1({ ...claim, grandfathered }).length > 0 } catch { return true }
}

const NONE: ReadonlySet<string> = new Set()

/**
 * The verdict on a claim, wherever it runs (the worker, or the page without one). `loadList`: the version 1 hops exempt
 * under spec 5.13, asked for only when a hop fails without them.
 */
export async function checkHeadClaim(c: HeadClaim, loadList: () => Promise<ReadonlySet<string>>): Promise<HeadVerdict> {
  if (c.kind === 'sidestep') {
    try { return checkSidestepClaim(c.claim).length === 0 ? 'pass' : 'broken' } catch { return 'broken' }
  }
  if (!hopFails(c.claim, NONE)) return 'pass'
  let list: ReadonlySet<string>
  try { list = await loadList() } catch { return 'unknown' }
  return hopFails(c.claim, list) ? 'broken' : 'pass'
}

/**
 * Where a claim is checked: the page's worker, or here when none can start; and how a worker stuck on a check is shut
 * so the next check gets a fresh one. Swapped in tests.
 */
export const headCheckDeps: { run: (c: HeadClaim) => Promise<HeadVerdict>; restart: () => void } = {
  run: (c) => runInWorker(c),
  restart: () => restartWorker(),
}

/** A check still running after this long, ms, is not known yet, and its worker is restarted for the next check. */
export const HEAD_CHECK_TIMEOUT_MS = 8_000

/**
 * What a check answers: a verdict, or `busy`: it never ran, because a newer action of the same player took its place,
 * or it was the oldest waiting when the queue was full. Busy is not a verdict and is never kept; ask again later.
 */
export type HeadAnswer = HeadVerdict | 'busy'

/**
 * THE QUEUE. One check runs at a time, as in the one worker, and a sidestep takes about 0.3 s, so a crowd of fresh keys
 * posting sidesteps could otherwise hold everyone else's check up for minutes. Waiting checks go:
 * - cheapest first: a hop (milliseconds) before a sidestep;
 * - then newest first, by when they were asked (not by the time an event claims, which its author chooses);
 * - one per player: a newer action takes the place of the one waiting before it;
 * - at most HEAD_QUEUE_CAP waiting: past it the oldest of the dearest kind is let go.
 * Waiting is not hanging: a check's time limit starts when it runs.
 */
export const HEAD_QUEUE_CAP = 32

type Job = { id: string; pubkey: string; claim: HeadClaim; dear: boolean; seq: number; done: (v: HeadAnswer) => void }
const waitingJobs = new Map<string, Job>()
let current: Job | null = null
let seq = 0

/** Where the check of this event stands: waiting its turn, running, or neither (answered, let go, or never asked). */
export function headCheckState(id: string): 'queued' | 'running' | undefined {
  if (current?.id === id) return 'running'
  for (const j of waitingJobs.values()) if (j.id === id) return 'queued'
  return undefined
}

/** Ahead in the queue: a hop before a sidestep, then the newer. */
const ahead = (a: Job, b: Job): boolean => (a.dear !== b.dear ? !a.dear : a.seq > b.seq)

function enqueue(pubkey: string, id: string, claim: HeadClaim): Promise<HeadAnswer> {
  return new Promise<HeadAnswer>((done) => {
    const before = waitingJobs.get(pubkey)
    if (before) { waitingJobs.delete(pubkey); before.done('busy') }
    waitingJobs.set(pubkey, { id, pubkey, claim, dear: claim.kind === 'sidestep', seq: ++seq, done })
    if (waitingJobs.size > HEAD_QUEUE_CAP) {
      let last: Job | null = null
      for (const j of waitingJobs.values()) if (!last || ahead(last, j)) last = j
      if (last) { waitingJobs.delete(last.pubkey); last.done('busy') }
    }
    pump()
  })
}

/** Told each time the queue drains: nothing waiting, nothing running. */
const idleListeners = new Set<() => void>()

/**
 * Call `fn` each time the queue drains, so a check let go while it was full can be asked again then (a crowd that
 * outlasts its retries would otherwise leave a real player uncounted until they move). Returns the way to stop.
 */
export function onHeadQueueIdle(fn: () => void): () => void {
  idleListeners.add(fn)
  return () => { idleListeners.delete(fn) }
}

function pump(): void {
  if (current) return
  if (waitingJobs.size === 0) {
    for (const fn of [...idleListeners]) fn()
    return
  }
  let next: Job | null = null
  for (const j of waitingJobs.values()) if (!next || ahead(j, next)) next = j
  const job = next!
  waitingJobs.delete(job.pubkey)
  current = job
  let timer: ReturnType<typeof setTimeout> | null = null
  const late = new Promise<HeadVerdict>((resolve) => {
    timer = setTimeout(() => {
      // Stuck: let it go, and shut the worker so the checks behind it get a fresh one.
      resolve('unknown')
      headCheckDeps.restart()
    }, HEAD_CHECK_TIMEOUT_MS)
  })
  let ran: Promise<HeadVerdict>
  try { ran = headCheckDeps.run(job.claim) } catch { ran = Promise.resolve('unknown') }
  void Promise.race([ran.catch((): HeadVerdict => 'unknown'), late]).then((v) => {
    if (timer) clearTimeout(timer)
    if (current === job) current = null
    job.done(v)
    pump()
  })
}

/** Verdicts by event id, the most recent kept, and the checks still waiting or running. */
export const HEAD_VERDICTS_KEPT = 2000
const verdicts = new Map<string, HeadVerdict>()
const running = new Map<string, Promise<HeadAnswer>>()

function keep(id: string, v: HeadAnswer): void {
  // Not known yet, and busy, are not kept: the next ask checks again.
  if (v === 'unknown' || v === 'busy') return
  verdicts.delete(id)
  verdicts.set(id, v)
  while (verdicts.size > HEAD_VERDICTS_KEPT) verdicts.delete(verdicts.keys().next().value as string)
}

/** The verdict already reached on this event, if any. */
export function headVerdictOf(id: string): HeadVerdict | undefined {
  return verdicts.get(id)
}

/**
 * The head check of another player's newest action: once per event, every caller sharing the one check. The signature
 * and the action's form are checked here at once; a proof waits its turn in the queue.
 */
export function headCheck(ev: NostrEvent): Promise<HeadAnswer> {
  const known = verdicts.get(ev.id)
  if (known) return Promise.resolve(known)
  const on = running.get(ev.id)
  if (on) return on
  let p: Promise<HeadAnswer>
  const action = parseAction(ev)
  if (!action || !verifyOnce(ev)) p = Promise.resolve('junk')
  else {
    const claim = headClaimOf(ev, action)
    p = typeof claim === 'string' ? Promise.resolve(claim) : enqueue(ev.pubkey, ev.id, claim)
  }
  const shared = p.then((v) => { keep(ev.id, v); running.delete(ev.id); return v })
  running.set(ev.id, shared)
  return shared
}

/** For tests: forget every verdict, drop the queue, and shut the worker. */
export function resetHeadChecks(): void {
  verdicts.clear()
  running.clear()
  waitingJobs.clear()
  current = null
  restartWorker()
  workerBroken = false
}

let worker: Worker | null = null
let workerBroken = false
let nextId = 0
const waiting = new Map<number, (v: HeadVerdict) => void>()

async function loadListHere(): Promise<ReadonlySet<string>> {
  return (await import('./v1HopList')).loadV1HopList()
}

/** Shut the worker, if any: what it was asked is not known, and the next check starts a fresh one. */
function restartWorker(): void {
  const w = worker
  worker = null
  if (w) {
    w.onmessage = null
    w.onerror = null
    w.terminate()
  }
  for (const done of waiting.values()) done('unknown')
  waiting.clear()
}

function runInWorker(c: HeadClaim): Promise<HeadVerdict> {
  if (typeof Worker === 'undefined' || workerBroken) return checkHeadClaim(c, loadListHere)
  if (!worker) {
    let w: Worker
    try {
      w = new Worker(new URL('../workers/head.worker.ts', import.meta.url), { type: 'module' })
    } catch {
      workerBroken = true
      return checkHeadClaim(c, loadListHere)
    }
    w.onmessage = (e: MessageEvent<{ id: number; verdict: HeadVerdict }>) => {
      const done = waiting.get(e.data.id)
      waiting.delete(e.data.id)
      done?.(e.data.verdict)
    }
    // A worker whose file could not load: what it was asked is not known, and every later check runs here.
    w.onerror = () => {
      workerBroken = true
      restartWorker()
    }
    worker = w
  }
  const id = ++nextId
  const w = worker
  return new Promise<HeadVerdict>((resolve) => {
    waiting.set(id, resolve)
    w.postMessage({ id, claim: c })
  })
}
