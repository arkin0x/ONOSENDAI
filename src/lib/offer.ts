/**
 * offer.ts - when to offer HOSAKA, and what to say.
 *
 * The offer appears the moment the cursor is lined up somewhere this machine
 * cannot hop to. It is decided from the same numbers the store routes with
 * (calibrated ceilings, HOSAKA's caps when known), so the offer and the
 * commit never disagree about what is possible.
 */

import { estimateHopCost, type Plane } from 'cyberspace-core'
import { planSummary, type Ceilings } from './movePlan'
import type { Position } from './space'

export type OfferTier = 'machine' | 'cloud' | 'cloud-unknown' | 'impossible'

export interface OfferVerdict {
  /** Tallest per-axis LCA height of the lined-up move. */
  tallestWall: number
  /** Who can do it: this machine (no offer), HOSAKA, HOSAKA once its caps are known, or nobody. */
  tier: OfferTier
  /** Steps HOSAKA would do, when the route is feasible with the cloud on. */
  cloudSteps: number
  /** The route's step count, when feasible. */
  steps: number
}

/**
 * Null when this machine hops there itself (nothing to offer). Otherwise the
 * verdict for the offer card. `ceilings.cloudHop` of 0 means the cloud is off
 * or unknown; `cloudKnown` tells the two apart for the wording.
 */
export function offerVerdict(
  position: Position,
  cursor: Position,
  plane: Plane,
  ceilings: Ceilings,
  cloudKnown: boolean,
): OfferVerdict | null {
  if (position.x === cursor.x && position.y === cursor.y && position.z === cursor.z) return null
  const hop = estimateHopCost(position.x, position.y, position.z, cursor.x, cursor.y, cursor.z, plane, ceilings.hop)
  if (!hop.exceedsLimit) return null
  const tallestWall = hop.maxHeight
  if (!cloudKnown) return { tallestWall, tier: 'cloud-unknown', cloudSteps: 0, steps: 0 }
  // Plan with HOSAKA's caps even when the mode is off: the offer is about
  // what HOSAKA could do, and the mode control on the card turns it on.
  const s = planSummary(position, cursor, ceilings, 20_000)
  if (s.infeasibleAt !== null) return { tallestWall, tier: 'impossible', cloudSteps: s.cloudSteps, steps: s.steps }
  return { tallestWall, tier: 'cloud', cloudSteps: s.cloudSteps, steps: s.steps }
}

/** The card's lead when no local route exists: a wall taller than this machine sidesteps. */
export const OFFER_LEAD_BEYOND = "Your machine does not have the capacity to calculate this action. HOSAKA can help. Offload your work to HOSAKA's compute and get the result in seconds to minutes. Paid via bitcoin lightning."

/**
 * The card's lead. When this machine can walk the move itself (hops to each
 * wall, a sidestep through it) it says so and how many steps that is, rather
 * than claiming it lacks the capacity (owner, 2026-12-09); `localSteps` null
 * means no local route, `capped` that the count stopped short.
 */
export function offerLead(localSteps: number | null, capped = false): string {
  if (localSteps === null) return OFFER_LEAD_BEYOND
  const n = capped ? `over ${localSteps}` : String(localSteps)
  return `Your machine can make this move itself in ${n} steps, walking to the wall and sidestepping across. HOSAKA can hop it directly in seconds to minutes. Paid via bitcoin lightning.`
}

/** "1 of 1 action", "1 of 3 actions": the count the card and the invoice give, singular when the total is one. */
export function actionsOf(part: number, total: number): string {
  return `${part} of ${total} ${total === 1 ? 'action' : 'actions'}`
}
