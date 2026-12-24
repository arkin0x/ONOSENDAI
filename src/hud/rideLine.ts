/**
 * rideLine.ts - what a ride of yours says and how it ends, past the tour (hud/HyperspaceBar.tsx draws it; the ride
 * screen: store/rideScreen.ts). The tour's bar keeps its own words, which its steps teach.
 */

import { formatMs } from '../lib/space'
import { rideFraction } from '../lib/hyperspace/ridePool'
import { useCyberspace } from '../store/useCyberspace'
import { hosakaRideUnderWay, useRideRun, type RideRun } from '../store/rideRun'
import { abortRide } from './HyperspacePanel'
import { forfeitPaidRide } from '../store/paidRide'
import { rideKept } from '../store/rideScreen'

/** What the ride's bar shows, what is said of it, and its way out. */
export interface RideLine {
  /** One short name: HOSAKA, the block ridden to, RIDE PAID, or BOARDED. */
  name: string
  /** How far it is, 0 to 1; null when that is not known. */
  share: number | null
  /** Riding, so there is a progress bar: with no share known, a light runs along it. */
  moving: boolean
  /** The whole sentence, for a screen reader. */
  said: string
  end: 'CANCEL' | 'EXIT' | 'FORFEIT'
}

/** What the bar says, from the identity's cloud state and the ride this device runs. Pure. */
export function rideLineOf(
  cs: { transit: unknown | null; cloud: { status: string; progress: number | null; job: { action: string } | null } },
  run: Pick<RideRun, 'progress' | 'path' | 'hosaka'>,
  kept = false,
): RideLine {
  if (hosakaRideUnderWay(cs) || run.hosaka) {
    const { status, progress } = cs.cloud
    const share = status === 'computing' && progress !== null ? Math.max(0, Math.min(1, progress)) : null
    const meta = status === 'awaiting_payment' ? 'awaiting payment'
      : status === 'verifying' ? 'checking the proof here'
        : status === 'computing' ? 'HOSAKA is computing the proof'
          : 'starting'
    return {
      // An invoice waiting is the one thing here that is yours to do.
      name: status === 'awaiting_payment' ? 'PAY HOSAKA' : 'HOSAKA',
      share,
      moving: true,
      said: `Riding via HOSAKA${share === null ? '' : ` ${Math.round(share * 100)}%`}: ${meta}`,
      end: 'CANCEL',
    }
  }
  const { progress, path } = run
  if (progress !== null) {
    // Every block first, then the re-roll price (§5.5): attempts against the expected count, which an unlucky search can pass.
    const share = Math.max(0, Math.min(1, rideFraction(progress)))
    const eta = progress.etaMs != null ? `, ${formatMs(progress.etaMs)} left` : ''
    const meta = progress.price === null ? `block ${progress.done} of ${progress.total}${eta}` : `price ${progress.price.attempts} of about ${progress.price.expected}${eta}`
    return { name: path ? `#${path.toHeight}` : 'RIDE', share, moving: true, said: `Riding${path ? ` to block ${path.toHeight}` : ''} ${Math.round(share * 100)}%: ${meta}`, end: 'CANCEL' }
  }
  if (kept) return { name: 'RIDE PAID', share: null, moving: false, said: 'Your ride is paid for and waits here', end: 'FORFEIT' }
  return { name: 'BOARDED', share: null, moving: false, said: 'Boarded on the hyperspace line', end: 'EXIT' }
}

/**
 * The ride's way out: HOSAKA's job let go, a ride proved here stopped, one still being planned never begun, and the
 * boarding forgotten, so the mode you rode from goes on where you stand (store/rideScreen.ts). The wire needs nothing:
 * the next ordinary hop cancels a boarding there (§3.3).
 *
 * A HOSAKA ride that is paid for, or was sent and may be (the balance pays on arrival), is kept: the bar says RIDE PAID,
 * RESUME finishes it from where you stand, FORFEIT (a second way out, of its own two presses) gives it up, and the first
 * step asks before it would waste it (store/paidRide.ts).
 */
export function endRide(): void {
  const cs = useCyberspace.getState()
  if (rideKept()) forfeitPaidRide()
  else if (hosakaRideUnderWay(cs) || useRideRun.getState().hosaka) cs.cancelCloud()
  abortRide()
  useCyberspace.getState().cancelTransit()
}
