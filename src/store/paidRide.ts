/**
 * paidRide.ts - the app asks before a move gives up a ride you paid for (owner's side, 2026-12-22).
 *
 * A ride's proof is bound to the chain head it was bought from (DECK-0001 §5.3), so once HOSAKA is paid, the first move
 * signed from there makes it worthless. That used to happen without a word: CANCEL, a declined signature or a proof that
 * could not be checked keeps the job for RESUME, and the next step, hop or BOARD, or steps still owed from a walk
 * (useWalk.ts THE DRAIN), threw it away. Now that move waits for one question, "You have a paid ride from here.":
 *
 * | Answer | What happens |
 * |---|---|
 * | RESUME | the ride goes on; the move is let go |
 * | LEAVE | the ride is given up, and the move goes on |
 * | Esc, the ✕, a tap outside | nothing is signed and nothing given up; the next move asks again |
 *
 * No mode and no button refuses: only the signing waits. It asks only while the ride is worth something (`paidRideHere`):
 * bought by you, past its payment, bound to the head you stand at, and your chain can still ride from there. HOSAKA is
 * asked about the job first, for LOOK_MS at most: one that failed (HOSAKA refunds those) or is gone is dropped without a
 * word, and when HOSAKA does not answer the question comes up all the same, LEAVE with it. Never on the teaching list,
 * the tour or /demo.
 *
 * useCyberspace.ts asks through `setRideGate`; the question is drawn by hud/PaidRideAsk.tsx, which App mounts.
 */

import { create } from 'zustand'
import { clearCloudJob, loadCloudJob, type PendingCloudJob } from '../lib/cloud'
import { HosakaError } from '../lib/hosaka'
import { lineStateOf } from '../lib/hyperspace/ride'
import { cloudBusy, cloudClient, rideOrderOut, setRideGate, useCyberspace } from './useCyberspace'
import { customModesApply } from './modeOrder'
import { useDemo } from './useDemo'
import { useWalk } from './useWalk'

/** How long HOSAKA has to say what became of the job before the question comes up without it, ms. */
export const LOOK_MS = 1500

export type PaidRideAnswer = 'resume' | 'leave' | 'aside'

/** The question on screen: the ride's block and price when known, and its answer; or null. */
export const usePaidRideAsk = create<{ ask: { id: number; toHeight: number | null; costMsats: number | null; answer: (a: PaidRideAnswer) => void } | null }>(() => ({ ask: null }))

/** Past the tour, on your own chain, with a head a ride can still be signed from. */
function rideableHead(): string | null {
  const s = useCyberspace.getState()
  if (s.spectate !== null || !s.prevEventId || useDemo.getState().active || !customModesApply()) return null
  return lineStateOf(s.actions())?.previousId ?? null
}

/** The paid ride kept, or under way, for where you stand, or null. The record on the device first: another tab may have bought it. */
export function paidRideHere(): PendingCloudJob | null {
  const { identity, cloud, prevEventId } = useCyberspace.getState()
  const job = loadCloudJob(identity.pubkey) ?? cloud.job
  if (!job || job.action !== 'ride' || job.pubkey !== identity.pubkey || job.stage === 'awaiting_payment' || job.prevEventId !== prevEventId) return null
  return rideableHead() === job.prevEventId ? job : null
}

/** An order for a ride from here that left for HOSAKA, let go before its answer: it may be paid. */
function orderHere(): ReturnType<typeof rideOrderOut> {
  const { identity, prevEventId } = useCyberspace.getState()
  const out = rideOrderOut(identity.pubkey, prevEventId)
  return out && rideableHead() === prevEventId ? out : null
}

const here = (): boolean => paidRideHere() !== null || orderHere() !== null

/** Forget the ride: its record, and whatever still follows it. */
function giveUp(job: PendingCloudJob | null): void {
  orderHere()?.abort.abort()
  if (!job) return
  const cs = useCyberspace.getState()
  const mine = cs.cloud.job?.jobId === job.jobId
  if (mine && cloudBusy(cs)) cs.cancelCloud()
  clearCloudJob(job.pubkey, job.jobId)
  if (mine) {
    useCyberspace.getState().discardCloudJob()
    useCyberspace.setState({ cloud: { ...useCyberspace.getState().cloud, rideError: null } })
  }
}

/** The ride goes on: nothing to do while it is still under way, else the kept job is picked up again. */
function resume(): void {
  const order = orderHere()
  if (order) { void order.settled.then(() => { if (paidRideHere()) void useCyberspace.getState().resumeCloudJob() }); return }
  if (!cloudBusy(useCyberspace.getState())) void useCyberspace.getState().resumeCloudJob()
}

/** What HOSAKA says of the job: gone (failed and refunded, or no such job), or still worth something. An answer that never comes is no reason to drop it. */
async function gone(job: PendingCloudJob, signal: AbortSignal): Promise<boolean> {
  try {
    return (await cloudClient(useCyberspace.getState().cloudPrefs.apiUrl).getJob(job.jobId, job.pollToken, signal)).status === 'failed'
  } catch (err) {
    return err instanceof HosakaError && (err.status === 404 || err.status === 410)
  }
}

const wait = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms))

let asked = 0

/** Ask, once whatever asks meanwhile; true when the move may go on. */
async function question(): Promise<boolean> {
  const { prevEventId, identity } = useCyberspace.getState()
  const sameHead = (): boolean => { const s = useCyberspace.getState(); return s.prevEventId === prevEventId && s.identity.pubkey === identity.pubkey }
  const order = orderHere()
  if (order) await Promise.race([order.settled, wait(LOOK_MS)])
  const job = paidRideHere()
  if (!job && !orderHere()) return sameHead()
  const look = new AbortController()
  const looked = job ? gone(job, look.signal) : new Promise<boolean>(() => {})
  try {
    if (job && await Promise.race([looked, wait(LOOK_MS).then(() => false)])) { giveUp(job); return sameHead() }
    if (!here()) return sameHead()
    return await new Promise<boolean>((resolve) => {
      let over = false
      const end = (go: boolean): void => {
        if (over) return
        over = true
        off()
        usePaidRideAsk.setState({ ask: null })
        resolve(go)
      }
      const answer = (a: PaidRideAnswer): void => {
        if (over) return
        if (a === 'leave') { giveUp(paidRideHere()); end(sameHead()); return }
        // The steps waiting are let go before the ride goes on: it lands you somewhere else, and they are for here.
        if (useCyberspace.getState().walking && !cloudBusy(useCyberspace.getState())) useWalk.getState().stop()
        if (a === 'resume') resume()
        end(false)
      }
      // Landed, given up or moved past in another tab, another identity: nothing left to ask.
      const off = useCyberspace.subscribe(() => { if (!here()) end(sameHead()) })
      usePaidRideAsk.setState({ ask: { id: ++asked, toHeight: job?.ride?.toHeight ?? null, costMsats: job?.costMsats ?? null, answer } })
      // HOSAKA answered late that it failed: the question goes, and the move goes on.
      void looked.then((dead) => { if (dead && !over && job) { giveUp(job); end(sameHead()) } })
    })
  } finally {
    look.abort()
  }
}

let out: Promise<boolean> | null = null
/** The question, one at a time: a second move that asks while it is up gets the same answer. */
export function askPaidRide(): Promise<boolean> {
  out ??= question().finally(() => { out = null })
  return out
}

setRideGate({ here, ask: askPaidRide })

/**
 * Another tab landed the ride kept here or gave it up: this one lets go of it too, and never asks about it again. One
 * under way here goes on (the other tab may only have read an older chain): it still lands only from the head it was
 * bought at.
 */
function heardJob(): void {
  const { cloud, identity } = useCyberspace.getState()
  if (cloudBusy({ cloud })) return
  if (cloud.job?.action !== 'ride' || cloud.job.pubkey !== identity.pubkey || loadCloudJob(identity.pubkey)?.jobId === cloud.job.jobId) return
  giveUp(cloud.job)
}
if (typeof window !== 'undefined' && typeof window.addEventListener === 'function') {
  window.addEventListener('storage', (e: StorageEvent) => { if (e.key === null || e.key.startsWith('onosendai:cloudJob')) heardJob() })
}
