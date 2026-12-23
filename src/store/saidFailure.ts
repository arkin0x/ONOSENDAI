/**
 * saidFailure.ts - a ride or a paid move that did not happen is always said, on a line of its own (hud/ToastChip.tsx
 * FailureLine), whatever ended it. Read from the state every ending leaves, so an ending added later is said as well:
 *
 * | What stopped | Read from |
 * |---|---|
 * | a ride, HOSAKA's or this device's | `cloud.rideError`, or the ride run's `error` |
 * | a route with a step HOSAKA computes: failed, or paused until you do something | `plan.status` and its message |
 * | a paid move picked up again by RESUME | `cloud.status` |
 *
 * Where the store can say more shortly why, and where the money is, it does so right after (useCyberspace sayUnfinished),
 * in place of these words. A new try, or another identity, takes the line away.
 */

import { rideUnderWay, useRideRun } from './rideRun'
import { useCyberspace, type MovePlan } from './useCyberspace'
import { useToast } from './useToast'

const say = (what: 'RIDE' | 'MOVE', why: string): void => useToast.getState().fail({ label: `YOUR ${what} DID NOT HAPPEN`, meta: why, mark: 'hosaka' })

/** Why a route with a paid step stands still, or null while it goes. */
const stopped = (p: MovePlan | null): string | null =>
  p && !p.walk && p.summary.cloudSteps > 0 && (p.status === 'failed' || p.status === 'paused') ? p.message ?? 'The route stopped.' : null

useCyberspace.subscribe((s, was) => {
  if (s.cloud === was.cloud && s.plan === was.plan && s.identity === was.identity) return
  if (s.identity.pubkey !== was.identity.pubkey) { useToast.getState().dismissFailure(); return }
  if (s.cloud.status === 'quoting' && was.cloud.status !== 'quoting') useToast.getState().dismissFailure()
  if (s.cloud.rideError !== null) {
    if (s.cloud.rideError !== was.cloud.rideError) say('RIDE', s.cloud.rideError)
    return
  }
  const why = stopped(s.plan)
  if (why !== null) { if (why !== stopped(was.plan)) say('MOVE', why); return }
  if (s.plan === null && s.cloud.status === 'error' && was.cloud.status !== 'error' && s.cloud.message) say('MOVE', s.cloud.message)
})

useRideRun.subscribe((s, was) => {
  if (rideUnderWay(useCyberspace.getState(), s) && !rideUnderWay(useCyberspace.getState(), was)) useToast.getState().dismissFailure()
  // Why BOARD did not board is said where BOARD is.
  if (s.error !== null && s.error !== was.error && !was.boarding) say('RIDE', s.error)
})
