/**
 * paidRide.ts - the app asks before a step gives up a ride or a hop you paid for (2026-12-22).
 *
 * A HOSAKA ride's proof is bound to the chain head it was bought from (DECK-0001 §5.3), and so is a hop's or a
 * sidestep's. While a paid one is kept for where you stand, the first move that would sign something else waits for one
 * question, "You have a paid ride from here." or "You have a paid hop from here.":
 *
 * | Answer | What happens |
 * |---|---|
 * | RESUME | the ride or hop goes on; the move is let go |
 * | FORFEIT | it is given up, and the move goes on |
 * | Esc, the ✕, a tap outside | nothing is signed and nothing given up; the next move asks again |
 * | answered in another tab | the question closes here, and the move is let go |
 *
 * No mode and no button refuses: only the signing waits. It asks only while what you paid for is worth something
 * (`paidHere`): bought by you, past its payment, bound to the head you stand at, and your chain can still go from there. HOSAKA is
 * asked about the job first, for LOOK_MS at most: one that failed (HOSAKA refunds those) or is gone is dropped without a
 * word, and when HOSAKA does not answer the question comes up all the same, FORFEIT with it. In every view, the newcomer
 * view and the tour included; never in /demo, whose chain is not yours.
 *
 * useCyberspace.ts asks through `setRideGate`; the question is drawn by hud/PaidRideAsk.tsx, which App mounts.
 */

import { create } from 'zustand'
import { askingRelays } from '../lib/chainStore'
import { clearCloudJob, loadCloudJob, providerOf, type PendingCloudJob } from '../lib/cloud'
import { HosakaError } from '../lib/hosaka'
import { lineStateOf } from '../lib/hyperspace/ride'
import { awaitsKeptJob, cloudBusy, cloudClient, paidMoveKept, rideOrderOut, setRideGate, useCyberspace, whyNoMove, type RideAnswer } from './useCyberspace'
import { useDemo } from './useDemo'
import { CHECK_BALANCE, RIDE_FAILED, useToast } from './useToast'
import { useWalk } from './useWalk'

/** How long HOSAKA has to say what became of the job before the question comes up without it, ms. */
export const LOOK_MS = 1500

export type PaidRideAnswer = 'resume' | 'leave' | 'aside'

/** What the question is about: a hop is a paid sidestep too. */
export type PaidWhat = 'ride' | 'hop'

/** The question on screen: what was paid for, a ride's block and the price when known, and its answer; or null. */
export const usePaidRideAsk = create<{ ask: { id: number; what: PaidWhat; toHeight: number | null; costMsats: number | null; answer: (a: PaidRideAnswer) => void } | null }>(() => ({ ask: null }))

/** On your own chain, with a head a ride can still be signed from: that head. */
function rideableHead(): string | null {
  const s = useCyberspace.getState()
  if (s.spectate !== null || !s.prevEventId || useDemo.getState().active) return null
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

/** A paid ride kept for where you stand, or an order for one that is not answered yet. */
export const paidRideKept = (): boolean => paidRideHere() !== null || orderHere() !== null

/** The paid hop or sidestep kept, or under way, for where you stand, or null. */
export function paidHopHere(): PendingCloudJob | null {
  if (!paidMoveKept()) return null
  const s = useCyberspace.getState()
  if (s.spectate !== null || !s.prevEventId || useDemo.getState().active || whyNoMove(s.actions()) !== null) return null
  return loadCloudJob(s.identity.pubkey) ?? s.cloud.job
}

/** What you paid for from where you stand, whichever it is. */
const paidHere = (): PendingCloudJob | null => paidRideHere() ?? paidHopHere()
const paidKept = (): boolean => paidRideKept() || paidHopHere() !== null

/** Forget the ride or the hop: its record, whatever still follows it, and the route a hop was a part of. */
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
  if (job.action !== 'ride' && routeStopped()) useCyberspace.getState().cancelPlan()
}

/** The route a hop was a part of has stopped: paused on a signature or on HOSAKA, or failed. */
const routeStopped = (): boolean => ['paused', 'failed'].includes(useCyberspace.getState().plan?.status ?? '')

/**
 * It goes on: nothing to do while it is still under way, else the kept job is picked up again. A hop whose own signature
 * was declined is asked for it again, its route with it; any other route that stopped is over first, or it would hold
 * the walk after the hop has landed.
 */
function resume(): void {
  if (paidHopHere() && routeStopped()) {
    if (awaitsKeptJob()) { useCyberspace.getState().resumePlan(); return }
    useCyberspace.getState().cancelPlan()
  }
  const order = orderHere()
  if (order) {
    const me = useCyberspace.getState().identity.pubkey
    void order.settled.then(() => {
      // Given up before HOSAKA answered (FORFEIT): nothing to go on with, and nothing failed.
      if (order.abort.signal.aborted) return
      // Kept, though another line is in hand while the relays are asked which goes on: RESUME says so.
      if (paidRideHere() || (askingRelays(me) && loadCloudJob(me)?.action === 'ride')) void useCyberspace.getState().resumeCloudJob(true)
      else if (useCyberspace.getState().identity.pubkey === me) useToast.getState().fail({ about: 'ride', label: RIDE_FAILED, meta: `HOSAKA did not finish it. ${CHECK_BALANCE}`, mark: 'hosaka' })
    })
    return
  }
  if (!cloudBusy(useCyberspace.getState())) void useCyberspace.getState().resumeCloudJob(true)
}

/** RESUME on the ride's bar (hud/HyperspaceBar.tsx): the kept ride goes on. */
export const resumePaidRide = (): void => { if (paidRideKept()) resume() }

/** FORFEIT on the ride's bar, its second press: the kept ride is given up, here and in the other tabs. */
export function forfeitPaidRide(): void {
  if (!paidRideKept()) return
  const { identity, prevEventId } = useCyberspace.getState()
  if (prevEventId) tellTabs(identity.pubkey, prevEventId)
  giveUp(paidRideHere())
}

/** What HOSAKA says of the job: gone (failed and refunded, or no such job), or still worth something. An answer that never comes is no reason to drop it. */
async function gone(job: PendingCloudJob, signal: AbortSignal): Promise<boolean> {
  try {
    // At the HOSAKA the ride was bought from, whichever is set now; one that names none is asked only while the default is set.
    const at = providerOf(job, useCyberspace.getState().cloudPrefs.apiUrl)
    if (at === null) return false
    return (await cloudClient(at).getJob(job.jobId, job.pollToken, signal)).status === 'failed'
  } catch (err) {
    return err instanceof HosakaError && (err.status === 404 || err.status === 410)
  }
}

const wait = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms))

/** Said to the other tabs when RESUME or FORFEIT is pressed here: whose ride, and from where. Set and taken away at once. */
const ANSWERED_KEY = 'onosendai:paidRideAnswer'
function tellTabs(pubkey: string, head: string): void {
  try {
    localStorage.setItem(ANSWERED_KEY, JSON.stringify({ pubkey, head, at: Date.now() }))
    localStorage.removeItem(ANSWERED_KEY)
  } catch { /* private mode: no other tab to tell */ }
}

/** The question this tab is asking, from its first look at the ride: `elsewhere` when another tab has answered it. */
let up: { pubkey: string; head: string; onDisk: string | null; elsewhere: () => void } | null = null
/** The ride asked about is no longer on this device's record: another tab landed it or gave it up. */
const takenElsewhere = (): boolean => up !== null && up.onDisk !== null && loadCloudJob(up.pubkey)?.jobId !== up.onDisk

let asked = 0

/** Ask, once whatever asks meanwhile. */
async function question(): Promise<RideAnswer> {
  const { prevEventId: head, identity: { pubkey } } = useCyberspace.getState()
  let elsewhere = false
  let close: ((a: RideAnswer) => void) | null = null
  const mine = { pubkey, head: head!, onDisk: null as string | null, elsewhere: (): void => { elsewhere = true; close?.('drop') } }
  up = mine
  const samePlayer = (): boolean => useCyberspace.getState().identity.pubkey === pubkey
  /** Given up here, or worth nothing any more: the move goes on, from the head it was made at. */
  const sameHere = (): boolean => samePlayer() && useCyberspace.getState().prevEventId === head
  const go = (): RideAnswer => elsewhere ? 'drop' : sameHere() ? 'go' : 'stay'
  /** The move is let go, and with it the steps waiting behind it: they are for here. */
  const letGo = (a: 'stay' | 'drop'): RideAnswer => {
    if (samePlayer() && useCyberspace.getState().walking && !cloudBusy(useCyberspace.getState())) useWalk.getState().stop()
    return a
  }
  const note = (job: PendingCloudJob | null): void => { mine.onDisk = job !== null && loadCloudJob(pubkey)?.jobId === job.jobId ? job.jobId : null }
  const look = new AbortController()
  try {
    note(paidHere())
    const order = orderHere()
    if (order) await Promise.race([order.settled, wait(LOOK_MS)])
    if (elsewhere) return letGo('drop')
    const job = paidHere()
    if (!job && !orderHere()) {
      // Kept all the same, only not asked about now (a spectation began while the order was out).
      const still = loadCloudJob(pubkey)
      return still !== null && still.stage !== 'awaiting_payment' && still.prevEventId === head ? letGo('stay') : go()
    }
    note(job)
    const looked = job ? gone(job, look.signal) : new Promise<boolean>(() => {})
    const dead = job !== null && await Promise.race([looked, wait(LOOK_MS).then(() => false)])
    if (elsewhere) return letGo('drop')
    if (dead) { giveUp(job); return go() }
    if (!sameHere() || !paidKept()) return letGo('stay')
    const said = await new Promise<RideAnswer>((resolve) => {
      let over = false
      const end = (a: RideAnswer): void => {
        if (over) return
        over = true
        off()
        close = null
        usePaidRideAsk.setState({ ask: null })
        resolve(a)
      }
      const answer = (a: PaidRideAnswer): void => {
        if (over) return
        // Answered in another tab a moment ago, not heard of yet: that answer stands.
        if (takenElsewhere()) { mine.elsewhere(); return }
        if (a === 'aside') { end('stay'); return }
        // From here on this tab decides: what giving it up or taking it up changes is not news.
        off()
        tellTabs(pubkey, mine.head)
        if (a === 'leave') { giveUp(paidHere()); end(go()); return }
        // The steps waiting are let go before the ride goes on.
        letGo('stay')
        resume()
        end('stay')
      }
      // Landed, or no longer what was asked about (another identity, another head, each perhaps with a ride of its own):
      // the question goes, and nobody has said the move may go on.
      const off = useCyberspace.subscribe(() => { if (!sameHere() || !paidKept()) end('stay') })
      close = end
      usePaidRideAsk.setState({ ask: { id: ++asked, what: job !== null && job.action !== 'ride' ? 'hop' : 'ride', toHeight: job?.ride?.toHeight ?? null, costMsats: job?.costMsats ?? null, answer } })
      // HOSAKA answered late that it failed: the question goes, and the move goes on.
      void looked.then((failed) => { if (failed && !over && job) { off(); giveUp(job); end(go()) } })
    })
    return said === 'go' ? said : letGo(said)
  } finally {
    look.abort()
    if (up === mine) up = null
  }
}

let out: Promise<RideAnswer> | null = null
/** The question, one at a time: a second move that asks while it is up gets the same answer. */
export function askPaidRide(): Promise<RideAnswer> {
  out ??= question().finally(() => { out = null })
  return out
}

setRideGate({ here: paidKept, ask: askPaidRide })

/**
 * Another tab landed the ride (or the hop) kept here or gave it up: this one lets go of it too, and never asks about it again. One
 * under way here goes on (the other tab may only have read an older chain): it still lands only from the head it was
 * bought at.
 */
function heardJob(): void {
  const { cloud, identity } = useCyberspace.getState()
  if (cloudBusy({ cloud })) return
  if (!cloud.job || cloud.job.pubkey !== identity.pubkey || loadCloudJob(identity.pubkey)?.jobId === cloud.job.jobId) return
  giveUp(cloud.job)
}
function heardAnswer(value: string | null): void {
  if (value === null || up === null) return
  try {
    const said = JSON.parse(value) as { pubkey?: unknown; head?: unknown }
    if (said.pubkey === up.pubkey && said.head === up.head) up.elsewhere()
  } catch { /* not ours */ }
}
if (typeof window !== 'undefined' && typeof window.addEventListener === 'function') {
  window.addEventListener('storage', (e: StorageEvent) => {
    if (e.key === ANSWERED_KEY) { heardAnswer(e.newValue); return }
    if (e.key !== null && !e.key.startsWith('onosendai:cloudJob')) return
    if (takenElsewhere()) up?.elsewhere()
    heardJob()
  })
}
