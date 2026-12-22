/**
 * rideLine.ts - what a ride of yours says and how it ends, past the tour (hud/HyperspaceBar.tsx draws it; the ride
 * screen: store/rideScreen.ts). The tour's bar keeps its own words, which its steps teach.
 */

import { formatMs } from '../lib/space'
import { rideFraction } from '../lib/hyperspace/ridePool'
import { useCyberspace } from '../store/useCyberspace'
import { hosakaRideUnderWay, type RideRun } from '../store/rideRun'
import { abortRide } from './HyperspacePanel'

/** The ride's words and its way out. */
export interface RideLine {
  label: string
  meta: string
  end: 'CANCEL' | 'EXIT'
}

/** What the bar says, from the identity's cloud state, the ride proved here and the boarding. Pure. */
export function rideLineOf(
  cs: { transit: unknown | null; cloud: { status: string; progress: number | null; job: { action: string } | null } },
  progress: RideRun['progress'],
): RideLine {
  if (hosakaRideUnderWay(cs)) {
    const status = cs.cloud.status
    const meta = status === 'awaiting_payment' ? 'AWAITING PAYMENT'
      : status === 'verifying' ? 'CHECKING THE PROOF HERE'
        : status === 'computing' ? 'HOSAKA IS COMPUTING THE PROOF'
          : 'STARTING'
    const pct = status === 'computing' && cs.cloud.progress !== null ? ` ${Math.round(cs.cloud.progress * 100)}%` : ''
    return { label: `RIDING VIA HOSAKA${pct}`, meta, end: 'CANCEL' }
  }
  if (progress !== null) {
    // Every block first, then the re-roll price (§5.5): attempts against the expected count, which an unlucky search can pass.
    const eta = progress.etaMs != null ? ` · ETA ${formatMs(progress.etaMs)}` : ''
    const meta = progress.price === null ? `BLOCK ${progress.done}/${progress.total}${eta}` : `PRICE ${progress.price.attempts}/~${progress.price.expected}${eta}`
    return { label: `RIDING ${Math.round(rideFraction(progress) * 100)}%`, meta, end: 'CANCEL' }
  }
  return { label: 'HYPERSPACE', meta: 'BOARDED', end: 'EXIT' }
}

/**
 * The ride's way out: HOSAKA's job let go (unpaid, nothing is charged; paid, the job is kept for RESUME in the Cloud
 * compute panel), a ride proved here stopped, and the boarding forgotten, so the mode you rode from goes on where you
 * stand (store/rideScreen.ts). The wire needs nothing: the next ordinary hop cancels a boarding there (§3.3).
 */
export function endRide(): void {
  const cs = useCyberspace.getState()
  if (hosakaRideUnderWay(cs)) cs.cancelCloud()
  abortRide()
  useCyberspace.getState().cancelTransit()
}
