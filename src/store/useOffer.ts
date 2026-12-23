/**
 * useOffer.ts - whether the HOSAKA offer card is on screen, and whether the
 * COMMIT button should read OFFLOAD.
 *
 * The card used to appear on its own the moment the cursor needed the cloud,
 * and stood between the person and the cursor they were still adjusting. Now
 * it appears only for the cursor OFFLOAD was pressed for: the verdict (this
 * machine, HOSAKA, HOSAKA once its caps are known, nobody) is computed here
 * from the main store and calibration, the button reads it to change its
 * label and colour, and the card reads it once asked for. NOT NOW, a moved
 * cursor, or a running flow put the card away.
 */

import { create } from 'zustand'
import { useCalibration } from '../lib/calibration'
import { offloadFrom } from '../lib/crossover'
import { ratioOf, useExperience } from '../lib/experience'
import { localOnly, nextStep, planSummary, routeFeasible, routeNeedsCloud, type Ceilings, type PlanStep, type RouteProfile } from '../lib/movePlan'
import { cloudHopsSold } from '../lib/hosaka'
import { offerVerdict, type OfferVerdict } from '../lib/offer'
import type { Plane } from 'cyberspace-core'
import type { Position } from '../lib/space'
import { cloudBusy, hopHome, hopPlane, MAX_COMPUTE_HEIGHT, routeStands, useCyberspace, shownProof, shownPlan } from './useCyberspace'

interface OfferState {
  dismissedFor: string | null
  /** The cursor OFFLOAD was pressed for: the card shows for it, and for nothing else. */
  requestedFor: string | null
  dismiss: (cursorKey: string) => void
  request: (cursorKey: string) => void
}

export const useOffer = create<OfferState>((set) => ({
  dismissedFor: null,
  requestedFor: null,
  dismiss: (cursorKey) => set({ dismissedFor: cursorKey, requestedFor: null }),
  request: (cursorKey) => set({ requestedFor: cursorKey, dismissedFor: null }),
}))

// A paid move that failed puts the card away: it is asked for again by the next press, never back up by itself.
const failedNow = (s: Pick<ReturnType<typeof useCyberspace.getState>, 'plan' | 'cloud'>): boolean => s.plan?.status === 'failed' || s.cloud.status === 'error'
useCyberspace.subscribe((s, prev) => {
  if (failedNow(s) && !failedNow(prev) && useOffer.getState().requestedFor !== null) useOffer.setState({ requestedFor: null })
})

export interface OfferView {
  verdict: OfferVerdict
  cursorKey: string
  machineCeiling: number
  /**
   * This machine can walk it without the cloud: hops to each wall and a
   * Merkle sidestep through it. False only when some wall is taller than the
   * machine's sidestep ceiling, which is the one case nothing local crosses.
   */
  localFeasible: boolean
  /** That local walk's step count when `localFeasible`, else null; a floor when `localStepsCapped`. */
  localSteps: number | null
  localStepsCapped: boolean
}

type CloudLimits = { max_hop_height: number; max_sidestep_height: number; hop_proof_version?: number } | null

/**
 * The ceilings the COMMIT button and the HOSAKA card both plan with, so the
 * card's count is the route the button named (owner, 2026-12-09: OFFLOAD,
 * then a card reading "0 of 3 actions would offload to HOSAKA", because the
 * card planned without `offloadFrom` and so walked the slow local way).
 * HOSAKA's caps are used whatever the cloud mode, as nextActionFor says.
 */
export function routeCeilings(hopCeil: number, sidestepCeil: number, limits: CloudLimits, offloadFromHeight: number = Infinity): Ceilings {
  return { hop: Math.min(MAX_COMPUTE_HEIGHT, hopCeil), sidestep: sidestepCeil, cloudHop: cloudHopsSold(limits), cloudSidestep: limits?.max_sidestep_height ?? 0, offloadFrom: offloadFromHeight }
}

/**
 * Where HOSAKA takes over for the button and the card, from the same inputs
 * the commit uses (useCyberspace cloudCeilings, lib/crossover.ts): the hop
 * ceiling capped at MAX_COMPUTE_HEIGHT, and this identity's experience of
 * HOSAKA's estimates, which moves the TIME crossover.
 */
export function offloadFromFor(
  profile: RouteProfile,
  hopCeil: number,
  sidestepCeil: number,
  limits: CloudLimits,
  rest: Pick<Parameters<typeof offloadFrom>[1], 'provider' | 'signerKind' | 'cantorMsByHeight' | 'sha256PerSec' | 'experience'>,
): number {
  return offloadFrom(profile, { hopCeiling: Math.min(MAX_COMPUTE_HEIGHT, hopCeil), sidestepCeiling: sidestepCeil, cloudHop: cloudHopsSold(limits), ...rest })
}

const cursorKeyOf = (c: { x: bigint; y: bigint; z: bigint }, plane: number): string => `${c.x}:${c.y}:${c.z}:${plane}`

/** The local walk's length is counted this far and no further, as the card's route is. */
const OFFER_STEPS_CAP = 20_000

/**
 * The card's view of a lined-up move, or null when this machine hops there
 * itself. Pure: planned with routeCeilings, as nextActionFor is.
 */
export function offerViewFor(position: Position, cursor: Position, plane: Plane, hopCeil: number, sidestepCeil: number, limits: CloudLimits, offloadFromHeight: number = Infinity): OfferView | null {
  const ceilings = routeCeilings(hopCeil, sidestepCeil, limits, offloadFromHeight)
  const verdict = offerVerdict(position, cursor, plane, ceilings, limits !== null)
  if (!verdict) return null
  const local = localOnly(ceilings.hop, sidestepCeil)
  const localFeasible = routeFeasible(position, cursor, local)
  const walk = localFeasible ? planSummary(position, cursor, local, OFFER_STEPS_CAP) : null
  return { verdict, cursorKey: cursorKeyOf(cursor, plane), machineCeiling: ceilings.hop, localFeasible, localSteps: walk ? walk.steps : null, localStepsCapped: walk ? walk.capped : false }
}

/** What the lined-up move needs, or null when this machine can do it. Not a hook: for the keyboard. */
export function offerNeed(): OfferView | null {
  const s = useCyberspace.getState()
  // Only a move from your head or your own VIEW is anyone's to make (hopHome).
  if (!hopHome(s)) return null
  const cal = useCalibration.getState()
  const from = offloadFromFor(s.cloudPrefs.profile, cal.hopHeight, cal.sidestepHeight, s.cloud.limits, {
    provider: s.cloud.provider ?? null, signerKind: s.signerKind, cantorMsByHeight: cal.cantorMsByHeight, sha256PerSec: cal.sha256PerSec,
    experience: ratioOf(useExperience.getState().samples),
  })
  // The plane the hop lands in: in a VIEW of the other plane, that one (hopPlane).
  return offerViewFor(s.position, s.cursor, hopPlane(s), cal.hopHeight, cal.sidestepHeight, s.cloud.limits, from)
}

/**
 * The same, for a component: recomputed as the cursor, the caps or the
 * ceilings change. With `on` false it reads none of them and answers null,
 * so a component that has no use for the verdict now is not re-rendered at
 * every cursor move (useOfferView).
 */
export function useOfferNeed(on = true): OfferView | null {
  const home = useCyberspace((s) => on && hopHome(s))
  const position = useCyberspace((s) => (on ? s.position : null))
  const cursor = useCyberspace((s) => (on ? s.cursor : null))
  const plane = useCyberspace((s) => (on ? hopPlane(s) : 0))
  const limits = useCyberspace((s) => (on ? s.cloud.limits : null))
  const profile = useCyberspace((s) => (on ? s.cloudPrefs.profile : null))
  const provider = useCyberspace((s) => (on ? s.cloud.provider : null))
  const signerKind = useCyberspace((s) => (on ? s.signerKind : null))
  const hopCeil = useCalibration((s) => (on ? s.hopHeight : 0))
  const sidestepCeil = useCalibration((s) => (on ? s.sidestepHeight : 0))
  const cantorMsByHeight = useCalibration((s) => (on ? s.cantorMsByHeight : null))
  const sha256PerSec = useCalibration((s) => (on ? s.sha256PerSec : null))
  const experience = useExperience((s) => (on ? ratioOf(s.samples) : 1))
  if (!home || !position || !cursor || profile === null || signerKind === null) return null
  const from = offloadFromFor(profile, hopCeil, sidestepCeil, limits, { provider: provider ?? null, signerKind, cantorMsByHeight, sha256PerSec, experience })
  return offerViewFor(position, cursor, plane, hopCeil, sidestepCeil, limits, from)
}

/**
 * The one action the next commit would take toward the cursor, which is what
 * the COMMIT button names:
 *
 * - `hop`: this machine hops to the cursor.
 * - `hop-to-boundary`: this machine hops to the leaf touching the boundary
 *   it cannot hop across; the cursor stays where it is.
 * - `sidestep`: this machine sidesteps one gibson through that boundary.
 * - `offload`: the step is HOSAKA's (a hop or a sidestep past this machine),
 *   or might be, until HOSAKA's caps are known.
 * - `too-far`: some boundary on the way is higher than anyone computes.
 *
 * HOSAKA's caps are used whatever the cloud mode: what the move needs does
 * not depend on a setting, and the card's mode control turns the cloud on.
 */
export type NextAction = 'hop' | 'hop-to-boundary' | 'sidestep' | 'offload' | 'too-far'

export interface NextActionView {
  action: NextAction
  /** The step itself, for local actions and HOSAKA's; null when too far. */
  step: PlanStep | null
  cursorKey: string
}

export function nextActionFor(position: Position, cursor: Position, plane: number, hopCeil: number, sidestepCeil: number, limits: CloudLimits, offloadFromHeight: number = Infinity, headPlane: number = plane): NextActionView | null {
  const cursorKey = cursorKeyOf(cursor, plane)
  if (position.x === cursor.x && position.y === cursor.y && position.z === cursor.z) {
    // The cursor on your avatar in the other plane: a plane switch, one hop of height 0 on every axis, whose only work is
    // the destination's temporal tree (CYBERSPACE_V2 8.7.1; K from the destination's plane bit). Always this machine's.
    if (plane === headPlane) return null
    return { action: 'hop', step: { kind: 'hop', from: position, to: { ...cursor }, maxHeight: 0, heights: { x: 0, y: 0, z: 0 }, source: 'local' }, cursorKey }
  }
  // Local first, per step (lib/movePlan.ts): the next step is this machine's
  // whenever it has one. HOSAKA enters only at a boundary this machine cannot
  // cross, which is when it is actually needed; a route with such a boundary
  // anywhere on it reads OFFLOAD from the start. A cursor no one reaches is
  // TOO FAR as soon as HOSAKA's caps are known; until they are, OFFLOAD asks.
  const ceilings = routeCeilings(hopCeil, sidestepCeil, limits, offloadFromHeight)
  if (limits !== null && !routeFeasible(position, cursor, ceilings)) return { action: 'too-far', step: null, cursorKey }
  const step = nextStep(position, cursor, ceilings)
  if (!step) return null
  // OFFLOAD whenever any step of the way is HOSAKA's, not only when the next
  // one is: the button names what the route costs. The step is still the
  // next one, local or not, so the ghost stands where this commit lands.
  if (step.source === 'infeasible') return { action: 'offload', step: null, cursorKey }
  if (routeNeedsCloud(position, cursor, ceilings)) return { action: 'offload', step, cursorKey }
  if (step.kind === 'sidestep') return { action: 'sidestep', step, cursorKey }
  const lands = step.to.x === cursor.x && step.to.y === cursor.y && step.to.z === cursor.z
  return { action: lands ? 'hop' : 'hop-to-boundary', step, cursorKey }
}

/** The next action, read from the stores. Not a hook: for the keyboard. */
export function nextAction(): NextActionView | null {
  const s = useCyberspace.getState()
  if (!hopHome(s)) return null
  const cal = useCalibration.getState()
  const from = offloadFromFor(s.cloudPrefs.profile, cal.hopHeight, cal.sidestepHeight, s.cloud.limits, {
    provider: s.cloud.provider ?? null, signerKind: s.signerKind, cantorMsByHeight: cal.cantorMsByHeight, sha256PerSec: cal.sha256PerSec,
    experience: ratioOf(useExperience.getState().samples),
  })
  return nextActionFor(s.position, s.cursor, hopPlane(s), cal.hopHeight, cal.sidestepHeight, s.cloud.limits, from, s.headPlane)
}

/**
 * The same, for a component. `to`, when given, stands in for the cursor: where a press of HOP HERE would bring it
 * (lib/viewFly.ts bringTo; owner item 58), so the button says TOO FAR for where the hop would go. Null `to`: nothing.
 */
export function useNextAction(to?: Position | null): NextActionView | null {
  // A move is yours to make only from your head or your own VIEW, where HOP goes to the view's cursor (hopHome).
  const home = useCyberspace((s) => hopHome(s))
  const position = useCyberspace((s) => s.position)
  const cursor = useCyberspace((s) => s.cursor)
  // The plane the hop lands in: in a VIEW of the other plane, that one (hopPlane).
  const plane = useCyberspace(hopPlane)
  const headPlane = useCyberspace((s) => s.headPlane)
  const limits = useCyberspace((s) => s.cloud.limits)
  const hopCeil = useCalibration((s) => s.hopHeight)
  const sidestepCeil = useCalibration((s) => s.sidestepHeight)
  const profile = useCyberspace((s) => s.cloudPrefs.profile)
  const provider = useCyberspace((s) => s.cloud.provider)
  const signerKind = useCyberspace((s) => s.signerKind)
  const cantorMsByHeight = useCalibration((s) => s.cantorMsByHeight)
  const sha256PerSec = useCalibration((s) => s.sha256PerSec)
  const experience = useExperience((s) => ratioOf(s.samples))
  const from = offloadFromFor(profile, hopCeil, sidestepCeil, limits, { provider: provider ?? null, signerKind, cantorMsByHeight, sha256PerSec, experience })
  if (to === null) return null
  return home ? nextActionFor(position, to ?? cursor, plane, hopCeil, sidestepCeil, limits, from, headPlane) : null
}

/** What the COMMIT button says for each next action. */
export const ACTION_LABEL: Record<NextAction, string> = {
  hop: 'COMMIT',
  'hop-to-boundary': 'HOP TO BOUNDARY',
  sidestep: 'SIDESTEP',
  offload: 'OFFLOAD',
  'too-far': 'TOO FAR',
}

/** The offer to show right now, or null. `hidden` is the caller's veto (a menu, a secret). */
export function useOfferView(hidden: boolean): OfferView | null {
  // At your head or in your own VIEW, where HOP's OFFLOAD asks for the card too (hopHome).
  const atHead = useCyberspace((s) => hopHome(s))
  // A route being quoted or funded keeps the card up (its ESTIMATE is what started it);
  // anything running takes the screen.
  const busy = useCyberspace((s) => { const stands = routeStands(s); return (stands && shownPlan(s)?.status !== 'funding') || (!stands && cloudBusy(s)) || shownProof(s).status === 'computing' })
  const dismissedFor = useOffer((s) => s.dismissedFor)
  const requestedFor = useOffer((s) => s.requestedFor)
  // The card shows only for the cursor OFFLOAD was pressed for, so until the
  // cursor is that one the verdict is not worked out, and a cursor moving
  // anywhere else (a WALK, about nine times a second) re-renders nothing
  // here. Only this flag follows the cursor; it changes when the cursor
  // arrives at or leaves the asked-for one.
  const asked = useCyberspace((s) => requestedFor !== null && requestedFor === cursorKeyOf(s.cursor, hopPlane(s)))
  const need = useOfferNeed(asked)

  // The cloud mode is not a veto here: the card appears only when asked for,
  // and its mode control is how the cloud is turned on when a move needs it.
  if (hidden || !atHead || busy || need === null) return null
  if (dismissedFor === need.cursorKey) return null
  // Only for the cursor OFFLOAD was pressed for: a moved cursor puts it away.
  if (requestedFor !== need.cursorKey) return null
  return need
}
