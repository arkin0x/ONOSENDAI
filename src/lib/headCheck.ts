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
 * HEAD_CHECK_TIMEOUT_MS, so nothing is known yet; never kept, so the next ask checks again (store/usePresence.ts asks
 * again after a short wait, and counts the player as before if no verdict comes in time).
 *
 * COST. A hop is about 5 ms at 4x throttle (worst seen 43 ms) and a sidestep about 0.3 s (ideation benchmark), so both
 * run in one worker kept for the page (workers/head.worker.ts), here only where no worker can start.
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

/** Where a claim is checked: the page's worker, or here when none can start. Swapped in tests. */
export const headCheckDeps: { run: (c: HeadClaim) => Promise<HeadVerdict> } = { run: (c) => runInWorker(c) }

/** A check with no answer after this long, ms, is not known yet: its callers are not kept waiting for good. */
export const HEAD_CHECK_TIMEOUT_MS = 8_000

/** Verdicts by event id, the most recent kept, and the checks still running. */
export const HEAD_VERDICTS_KEPT = 2000
const verdicts = new Map<string, HeadVerdict>()
const running = new Map<string, Promise<HeadVerdict>>()

function keep(id: string, v: HeadVerdict): void {
  // Not known yet is not kept: the next ask checks again.
  if (v === 'unknown') return
  verdicts.delete(id)
  verdicts.set(id, v)
  while (verdicts.size > HEAD_VERDICTS_KEPT) verdicts.delete(verdicts.keys().next().value as string)
}

/** The verdict already reached on this event, if any. */
export function headVerdictOf(id: string): HeadVerdict | undefined {
  return verdicts.get(id)
}

/** The head check of another player's newest action: once per event, every caller sharing the one check. */
export function headCheck(ev: NostrEvent): Promise<HeadVerdict> {
  const known = verdicts.get(ev.id)
  if (known) return Promise.resolve(known)
  const on = running.get(ev.id)
  if (on) return on
  const p = (async (): Promise<HeadVerdict> => {
    const action = parseAction(ev)
    if (!action) return 'junk'
    if (!verifyOnce(ev)) return 'junk'
    const claim = headClaimOf(ev, action)
    if (typeof claim === 'string') return claim
    let timer: ReturnType<typeof setTimeout> | null = null
    const late = new Promise<HeadVerdict>((resolve) => { timer = setTimeout(() => resolve('unknown'), HEAD_CHECK_TIMEOUT_MS) })
    try { return await Promise.race([headCheckDeps.run(claim), late]) } catch { return 'unknown' } finally { if (timer) clearTimeout(timer) }
  })().then((v) => { keep(ev.id, v); running.delete(ev.id); return v })
  running.set(ev.id, p)
  return p
}

/** For tests: forget every verdict. */
export function resetHeadChecks(): void {
  verdicts.clear()
  running.clear()
}

let worker: Worker | null = null
let workerBroken = false
let nextId = 0
const waiting = new Map<number, (v: HeadVerdict) => void>()

async function loadListHere(): Promise<ReadonlySet<string>> {
  return (await import('./v1HopList')).loadV1HopList()
}

function runInWorker(c: HeadClaim): Promise<HeadVerdict> {
  if (typeof Worker === 'undefined' || workerBroken) return checkHeadClaim(c, loadListHere)
  if (!worker) {
    try {
      worker = new Worker(new URL('../workers/head.worker.ts', import.meta.url), { type: 'module' })
    } catch {
      workerBroken = true
      return checkHeadClaim(c, loadListHere)
    }
    worker.onmessage = (e: MessageEvent<{ id: number; verdict: HeadVerdict }>) => {
      const done = waiting.get(e.data.id)
      waiting.delete(e.data.id)
      done?.(e.data.verdict)
    }
    // A worker whose file could not load: what it was asked is not known, and every later check runs here.
    worker.onerror = () => {
      workerBroken = true
      worker?.terminate()
      worker = null
      for (const done of waiting.values()) done('unknown')
      waiting.clear()
    }
  }
  const id = ++nextId
  return new Promise<HeadVerdict>((resolve) => {
    waiting.set(id, resolve)
    worker!.postMessage({ id, claim: c })
  })
}
