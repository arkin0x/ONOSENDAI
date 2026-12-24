/**
 * saidFailure.ts - a paid route or a ride proved here that stops is always said (hud/FailureLine.tsx), whatever stopped
 * it: read from the state every ending leaves, so an ending added later is said as well. In plain words: the panels keep
 * the technical ones. HOSAKA's rides, moves and keys say it where they end (useCyberspace sayUnfinished), over these.
 *
 * A new ride, hop or key takes the card away as it begins, RESUME included, whether HOSAKA or this device computes it; a
 * step of a walk does not. Another identity takes it away too.
 */

import { useRideRun, type RideRun } from './rideRun'
import { cloudBusy, useCyberspace, type MovePlan } from './useCyberspace'
import { MOVE_FAILED, NOT_SIGNED, PAID_KEPT, QUIET_MS, RIDE_FAILED, UNUSED_SATS, useToast, type FailureWords } from './useToast'

/** A route with a step HOSAKA computes that stands still, or null. */
const stopped = (p: MovePlan | null): MovePlan | null => (p && !p.walk && p.summary.cloudSteps > 0 && (p.status === 'failed' || p.status === 'paused') ? p : null)

/** What to say of it. `paid`: it had been paid for or was running, so what it needed is on the balance. */
export function routeWords(p: MovePlan, paid: boolean): FailureWords {
  if (p.awaiting) {
    const kept = p.awaiting.type === 'done' && p.awaiting.source === 'cloud' ? PAID_KEPT : 'Your move is kept.'
    return /^Signature declined/.test(p.message ?? '')
      ? { about: 'move', label: NOT_SIGNED, meta: kept, mark: 'hosaka', ms: QUIET_MS, resume: true }
      : { about: 'move', label: MOVE_FAILED, meta: `It could not be signed. ${kept}`, mark: 'hosaka' }
  }
  const why = /chain moved/i.test(p.message ?? '') ? 'Your chain moved first.' : /HOSAKA reopens/.test(p.message ?? '') ? 'HOSAKA takes no hops right now.' : 'It could not go on from here.'
  return { about: 'move', label: MOVE_FAILED, meta: `${why} ${paid ? UNUSED_SATS : 'Nothing was charged.'}`, mark: 'hosaka' }
}

/** A ride proved on this device that stopped: nothing was paid for it, and a whole proof is signed by RIDE. */
export const RIDE_STOPPED: Record<NonNullable<RideRun['stopped']>, FailureWords> = {
  device: { about: 'ride', label: RIDE_FAILED, meta: 'This device did not finish it. Nothing was charged.', mark: 'block' },
  moved: { about: 'ride', label: RIDE_FAILED, meta: 'Your chain moved first. Nothing was charged.', mark: 'block' },
  kept: { about: 'ride', label: RIDE_FAILED, meta: 'It could not be signed yet. Your ride is kept.', mark: 'block' },
  unsigned: { about: 'ride', label: NOT_SIGNED, meta: 'Your ride is kept.', mark: 'block', ms: QUIET_MS },
}

useCyberspace.subscribe((s, was) => {
  if (s.cloud === was.cloud && s.plan === was.plan && s.proof === was.proof && s.identity === was.identity) return
  const { failure, fail, dismissFailure } = useToast.getState()
  if (s.identity.pubkey !== was.identity.pubkey) { if (failure) dismissFailure(); return }
  // THE DRAIN's own step, and the route from before it put back: nothing of yours stopped.
  if (s.quietProof !== null || was.quietProof !== null) return
  const now = stopped(s.plan), before = stopped(was.plan)
  if (now && !before) { fail(routeWords(now, !now.requote && (was.plan?.status === 'running' || was.plan?.status === 'funding'))); return }
  const begins = (cloudBusy(s) && !cloudBusy(was)) || (!s.walking && s.proof.status === 'computing' && was.proof.status !== 'computing')
  if (failure && (begins || (before && !now && s.plan))) dismissFailure()
})

useRideRun.subscribe((s, was) => {
  const { failure, fail, dismissFailure } = useToast.getState()
  // The ride itself, not the boarding: on the line a ride counts as under way before RIDE is pressed.
  if (failure && ((s.progress !== null && was.progress === null) || (s.hosaka && !was.hosaka))) dismissFailure()
  // Only one that had begun: why RIDE did not start is said beside RIDE.
  if (s.stopped !== null && s.stopped !== was.stopped) fail(RIDE_STOPPED[s.stopped])
})
