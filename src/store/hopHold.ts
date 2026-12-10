/**
 * hopHold.ts - HOP HERE, a press and hold in VIEW (owner, 2026-12-01 and
 * 2026-12-02; PROPOSAL-v2.md 2.1 and 8 phase 6): there is no HOP mode, the
 * hop is an action inside VIEW.
 *
 * 1. The press (HOP HERE held on touch, Enter held on a keyboard: owner, 2026-12-03, "the hold-to-hop key should be
 *    ENTER and spacebar can be the forward key for VIEW mode") works the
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
 *    proof already running, nothing yours to hop from) opens the panel with
 *    the reason and no bar. A view turned to the other plane is no reason: the
 *    hop goes to the cursor in the plane the view shows (useCyberspace.ts
 *    hopPlane; owner, 2026-12-06), and the cursor on your avatar there is a
 *    plane switch.
 *
 * The press first brings the cursor to where the view is (owner item 58, 2026-12-10: the cursor "should only go to
 * where the VIEW camera is when you hit enter or the HOP HERE button, for however long you touch it"; lib/viewFly.ts
 * bringCursorDown), so the route is worked out for the cursor as brought. While held the cursor stays with the view,
 * so a fly drags it: a move of the cursor still ends the bar at once with nothing sent, and once the cursor has rested
 * REARM_MS with the press still down the bar starts again where it now is (pressHopHold, liftHopHold).
 *
 * The hold is timed here, not by the component, so a key and a finger share
 * it and a test can drive it with fake timers.
 */

import { create } from 'zustand'
import { hopHome, hopLinedUp, hopPlane, samePosition, useCyberspace } from './useCyberspace'
import type { Position } from '../lib/space'
import { nextAction, useOffer } from './useOffer'
import { bringCursorDown, bringCursorUp, bringingCursor, cursorBringVia, flyAsked } from '../lib/viewFly'

/**
 * How long the hold lasts before the hop goes, ms. Was about a second (PROPOSAL-v2.md 7, small choice 1); the owner,
 * 2026-12-03: at least three seconds, starting slow; then 2026-12-04: "the hold enter to hop delay is too long. I was
 * wrong. Let's do 2 seconds, not 3." The Enter hold and HOP HERE's button hold both, still starting slow.
 */
export const HOP_HOLD_MS = 2000

/**
 * How full the bar is `elapsed` ms into the hold: a quadratic ease-in, (t / HOP_HOLD_MS)^2, so it starts slow and
 * speeds up (owner, 2026-12-03). The panel's CSS fill uses HOP_HOLD_EASE, the same curve.
 */
export function hopHoldProgress(elapsed: number): number {
  const t = Math.min(1, Math.max(0, elapsed / HOP_HOLD_MS))
  return t * t
}

/** y = x^2 exactly as a CSS cubic-bezier: control points (1/3, 0) and (2/3, 1/3) make x(t) = t and y(t) = t^2. */
export const HOP_HOLD_EASE = 'cubic-bezier(0.3333, 0, 0.6667, 0.3333)'

/** Where the hold came from: Enter on a keyboard, or HOP HERE pressed (a finger or a mouse). */
export type HopVia = 'key' | 'pointer'
/** How long the panel says HOP COMMITTED (or its reason) after the bar or a refusal, ms. */
export const HOP_AFTER_MS = 1600

export type HopRoute = 'free' | 'paid'

/** Why a hold cannot hop, in the panel's words. */
export type HopRefusal = 'home' | 'far' | 'busy' | 'none'

export const HOP_REFUSAL_WORDS: Readonly<Record<HopRefusal, string>> = {
  home: 'MOVE THE CURSOR OFF YOUR AVATAR FIRST',
  far: 'TOO FAR FOR ANYONE · BRING THE CURSOR NEARER',
  busy: 'A MOVE IS BEING PROVED · X STOPS IT',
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
  /** Enter or the button: the panel offers Shift+Enter only to a keyboard (HopHoldPanel). */
  via: HopVia | null
}

const IDLE: HopHoldState = { phase: null, route: null, refusal: null, startedAt: 0, cursorKey: null, message: null, via: null }

/** The cursor the bar started on: moving it while held cancels the hold at once, nothing sent. */
let heldCursor: Position | null = null
/** The plane the bar started for (hopPlane): the view turned while held cancels the hold the same way. */
let heldPlane: number | null = null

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
  if (!hopHome(s)) return 'none'
  if (!hopLinedUp(s)) return 'home'
  const next = nextAction()
  if (!next) return 'home'
  if (next.action === 'too-far') return 'far'
  return null
}

/** The press: the route worked out once, and the bar starts (or the reason shows). True when the bar started. */
export function startHopHold(now: number = Date.now(), via: HopVia = 'pointer'): boolean {
  if (useHopHold.getState().phase === 'holding') return true
  clearTimers()
  const why = hopRefusal()
  if (why) {
    useHopHold.setState({ ...IDLE, phase: 'refused', refusal: why })
    downLater()
    return false
  }
  const next = nextAction()!
  heldCursor = { ...useCyberspace.getState().cursor }
  heldPlane = hopPlane(useCyberspace.getState())
  useHopHold.setState({ phase: 'holding', route: next.action === 'offload' ? 'paid' : 'free', refusal: null, startedAt: now, cursorKey: next.cursorKey, message: null, via })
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
  // A paid route: today's HOSAKA card is what a full bar opens, and the panel goes down at once, never over the card
  // (owner, 2026-12-07: "HOSAKA OPENED" stayed over the HOSAKA modal).
  if (next.action === 'offload') {
    useHopHold.setState({ ...IDLE })
    bringCursorUp()
    cancelRearm()
    useOffer.getState().request(next.cursorKey)
    return
  }
  useHopHold.setState({ phase: 'done' })
  // The hop goes to the cursor as it stands now: a press still held drags it no further (lib/viewFly.ts).
  bringCursorUp()
  cancelRearm()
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
  if (useHopHold.getState().phase === 'done') downLater()
}

/**
 * Shift+Enter (owner, 2026-12-03: first "Press enter to commit immediately", then Enter became the hold and Shift+Enter
 * the commit at once): the bar is taken as full now, through the same checks and the same commit a full bar makes
 * (fillHopHold). Nothing when no hold is running. True when it went.
 */
export function commitHopHoldNow(): boolean {
  if (useHopHold.getState().phase !== 'holding') return false
  if (fillTimer) { clearTimeout(fillTimer); fillTimer = null }
  fillHopHold()
  return true
}

/**
 * How long the cursor, dragged by a held Enter or HOP HERE, must rest before the bar starts again where it is, ms:
 * long enough that a fly's crossing from one cell to the next is not taken for rest.
 */
export const REARM_MS = 300

let rearmTimer: ReturnType<typeof setTimeout> | null = null

function cancelRearm(): void {
  if (rearmTimer) { clearTimeout(rearmTimer); rearmTimer = null }
}

/** The held press dragged the cursor: the bar starts again once it has rested REARM_MS, if the press is still down. */
function rearmLater(): void {
  cancelRearm()
  rearmTimer = setTimeout(() => {
    rearmTimer = null
    const via = cursorBringVia()
    if (!via || useHopHold.getState().phase === 'holding') return
    // Still flying: not rest yet.
    if (flyAsked()) { rearmLater(); return }
    startHopHold(Date.now(), via)
  }, REARM_MS)
}

/**
 * Enter or HOP HERE pressed: the cursor comes to the view (lib/viewFly.ts bringCursorDown) and stays with it while
 * held, then the hold starts on the cursor as brought (startHopHold). True when the bar started.
 */
export function pressHopHold(now: number = Date.now(), via: HopVia = 'pointer'): boolean {
  bringCursorDown(via)
  // The bring's own move of the cursor is not a drag.
  cancelRearm()
  return startHopHold(now, via)
}

/** Enter or HOP HERE let go: the cursor stays where it was left, and before a full bar nothing happens. */
export function liftHopHold(via?: HopVia): void {
  bringCursorUp(via)
  if (!bringingCursor()) cancelRearm()
  releaseHopHold()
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
  cancelRearm()
  bringCursorUp()
  useHopHold.setState({ ...IDLE })
}

// VIEW left while held (VIEW pressed, Escape, an identity switch): the hold ends with nothing sent.
// viewing() reads the live state (get()), so the last answer is kept here rather than asked of `prev`.
// The cursor moved while held (a key, a tap, a fly's landing), or the view turned to the other plane (P): the hold ends
// at once with nothing sent, rather than a refusal at the end of a full bar.
// A press still held (Enter or HOP HERE, lib/viewFly.ts bringingCursor) that drags the cursor starts the bar again once
// the cursor rests (rearmLater).
let wasViewing = false
useCyberspace.subscribe((s, prev) => {
  const now = s.viewing()
  const holding = useHopHold.getState().phase === 'holding'
  if (wasViewing && !now && (holding || bringingCursor())) resetHopHold()
  else if (holding && heldCursor && (!samePosition(heldCursor, s.cursor) || hopPlane(s) !== heldPlane)) {
    releaseHopHold()
    if (bringingCursor()) rearmLater()
  } else if (bringingCursor() && now && s.cursor !== prev.cursor && useHopHold.getState().phase !== 'done') rearmLater()
  wasViewing = now
})
