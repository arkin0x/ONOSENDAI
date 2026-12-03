/**
 * hopHold.ts - HOP HERE, a press and hold in VIEW (owner, 2026-12-01 and
 * 2026-12-02; PROPOSAL-v2.md 2.1 and 8 phase 6): there is no HOP mode, the
 * hop is an action inside VIEW.
 *
 * 1. The press (HOP HERE held on touch, Space held on a keyboard) works the
 *    route out once (store/useOffer.ts nextAction, the same call that named
 *    the old COMMIT button), so the panel already knows a free route from a
 *    paid one, and the bar starts to fill.
 * 2. Let go before the bar is full: nothing happens. No proof, no event.
 * 3. The bar is full: a free route commits (store/useCyberspace.ts `commit`,
 *    which hops from your own VIEW to the view's cursor and leaves VIEW up,
 *    hopHome); a route with a HOSAKA step anywhere on it opens today's
 *    HOSAKA card (useOffer `request`, as OFFLOAD and Space at your head did),
 *    and the existing flow takes it from there (HosakaOffer, CloudApproval,
 *    InvoiceModal, PaidModal, CreditedModal). Nothing is paid by the hold.
 * 4. A hop that cannot go (the cursor on your avatar, too far for anyone, a
 *    proof already running, the view turned to the other plane, nothing yours
 *    to hop from) opens the panel with the reason and no bar.
 *
 * The hold is timed here, not by the component, so a key and a finger share
 * it and a test can drive it with fake timers.
 */

import { create } from 'zustand'
import { hopHome, samePosition, useCyberspace } from './useCyberspace'
import { nextAction, useOffer } from './useOffer'

/** How long the hold lasts before the hop goes, ms (PROPOSAL-v2.md 7, small choice 1: about a second). */
export const HOP_HOLD_MS = 1000
/** How long the panel says HOP COMMITTED (or its reason) after the bar or a refusal, ms. */
export const HOP_AFTER_MS = 1600

export type HopRoute = 'free' | 'paid'

/** Why a hold cannot hop, in the panel's words. */
export type HopRefusal = 'home' | 'far' | 'busy' | 'plane' | 'none'

export const HOP_REFUSAL_WORDS: Readonly<Record<HopRefusal, string>> = {
  home: 'MOVE THE CURSOR OFF YOUR AVATAR FIRST',
  far: 'TOO FAR FOR ANYONE · BRING THE CURSOR NEARER',
  busy: 'A MOVE IS BEING PROVED · X STOPS IT',
  plane: 'THE VIEW LOOKS AT THE OTHER PLANE · P TO FLIP BACK',
  none: 'NOTHING HERE TO HOP FROM',
}

interface HopHoldState {
  /** 'holding' while the bar fills; 'done' just after it filled; 'refused' with a reason; null when the panel is down. */
  phase: 'holding' | 'done' | 'refused' | null
  route: HopRoute | null
  refusal: HopRefusal | null
  /** When the bar started (performance-free: Date.now), for the panel's fill. */
  startedAt: number
  /** The cursor the route was worked out for: the HOSAKA card opens for it. */
  cursorKey: string | null
  /**
   * Why the commit a full bar sent was refused once it looked (a chain on the relays to choose first, a game holding
   * the avatar, a head check that failed: useCyberspace commit's own words), shown in place of HOP COMMITTED.
   */
  message: string | null
}

const IDLE: HopHoldState = { phase: null, route: null, refusal: null, startedAt: 0, cursorKey: null, message: null }

export const useHopHold = create<HopHoldState>(() => ({ ...IDLE }))

let fillTimer: ReturnType<typeof setTimeout> | null = null
let afterTimer: ReturnType<typeof setTimeout> | null = null

function clearTimers(): void {
  if (fillTimer) { clearTimeout(fillTimer); fillTimer = null }
  if (afterTimer) { clearTimeout(afterTimer); afterTimer = null }
}

function downLater(ms: number = HOP_AFTER_MS): void {
  if (afterTimer) clearTimeout(afterTimer)
  afterTimer = setTimeout(() => { afterTimer = null; useHopHold.setState({ ...IDLE }) }, ms)
}

/** How long a refusal the commit gave stays up: long enough to read a sentence. */
export const HOP_REFUSED_MS = 5000

/** Why a hop from here cannot go now, or null when it can (read from the stores). */
export function hopRefusal(): HopRefusal | null {
  const s = useCyberspace.getState()
  if (s.proof.status === 'computing' || s.plan !== null) return 'busy'
  if (s.anchorPlane !== s.plane) return 'plane'
  if (!hopHome(s)) return 'none'
  if (samePosition(s.cursor, s.position)) return 'home'
  const next = nextAction()
  if (!next) return 'home'
  if (next.action === 'too-far') return 'far'
  return null
}

/** The press: the route worked out once, and the bar starts (or the reason shows). True when the bar started. */
export function startHopHold(now: number = Date.now()): boolean {
  if (useHopHold.getState().phase === 'holding') return true
  clearTimers()
  const why = hopRefusal()
  if (why) {
    useHopHold.setState({ ...IDLE, phase: 'refused', refusal: why })
    downLater()
    return false
  }
  const next = nextAction()!
  useHopHold.setState({ phase: 'holding', route: next.action === 'offload' ? 'paid' : 'free', refusal: null, startedAt: now, cursorKey: next.cursorKey })
  fillTimer = setTimeout(() => { fillTimer = null; fillHopHold() }, HOP_HOLD_MS)
  return true
}

/** The bar is full: a free route commits, a paid one opens today's HOSAKA card. */
export function fillHopHold(): void {
  const h = useHopHold.getState()
  if (h.phase !== 'holding') return
  // The cursor moved, a proof began or the view changed while held: no hop, the reason instead.
  const why = hopRefusal()
  const next = why ? null : nextAction()
  if (why || !next || next.cursorKey !== h.cursorKey) {
    useHopHold.setState({ ...IDLE, phase: 'refused', refusal: why ?? 'home' })
    downLater()
    return
  }
  useHopHold.setState({ phase: 'done' })
  if (next.action === 'offload') useOffer.getState().request(next.cursorKey)
  else {
    // The commit says no in its own words (proof 'infeasible'), at once or after its look at the relays: the panel
    // shows that instead of HOP COMMITTED and PROVING (review of #1093), even if it had already gone down.
    const before = useCyberspace.getState().proof
    const said = (): void => {
      const p = useCyberspace.getState().proof
      if (p === before || p.status !== 'infeasible' || !p.message) return
      if (useHopHold.getState().phase === 'holding') return
      useHopHold.setState({ ...IDLE, phase: 'refused', message: p.message })
      downLater(HOP_REFUSED_MS)
    }
    const run = useCyberspace.getState().commit()
    said()
    void run.then(said, () => {})
  }
  if (useHopHold.getState().phase === 'done') downLater()
}

/** The finger or the key let go: before the bar is full, nothing happens. */
export function releaseHopHold(): void {
  if (useHopHold.getState().phase !== 'holding') return
  clearTimers()
  useHopHold.setState({ ...IDLE })
}

/** Put the panel down at once (VIEW left, a test's reset). */
export function resetHopHold(): void {
  clearTimers()
  useHopHold.setState({ ...IDLE })
}

// VIEW left while held (VIEW pressed, Escape, an identity switch): the hold ends with nothing sent.
// viewing() reads the live state (get()), so the last answer is kept here rather than asked of `prev`.
let wasViewing = false
useCyberspace.subscribe((s) => {
  const now = s.viewing()
  if (wasViewing && !now && useHopHold.getState().phase === 'holding') resetHopHold()
  wasViewing = now
})
