/**
 * walkIdle.ts: whether a move is on its way, and whether WALK has anything left to land. Read by portals
 * (store/usePortals.ts, which exports them as before) and by Cyberspace TV's start (store/useTv.ts tvBlocked), which
 * loads with the app's lightest modules and so may not load the portals' module, with its watchers, for two reads.
 */

import { useCyberspace } from './useCyberspace'
import { useWalk } from './useWalk'

/**
 * A move on its way: a proof computing, a route running, paused for a
 * signature or being paid for, or a HOSAKA movement job. Not a route that
 * failed or a HOSAKA error, which wait on screen until X and move nothing,
 * and not a balance top-up's invoice (as useCyberspace planeSwitchHold reads
 * HOSAKA): either would leave portals off for good after one failed route
 * (review of #1013).
 */
export function moveInFlight(cs = useCyberspace.getState()): boolean {
  if (cs.proof.status === 'computing') return true
  if (cs.plan !== null && cs.plan.status !== 'failed') return true
  return cs.cloud.status !== 'idle' && cs.cloud.status !== 'error' && (cs.cloud.job !== null || cs.cloud.quote !== null)
}

/** Whether WALK has nothing left to land: no queue, no open segment, no fall or ride, nothing proving. */
export function walkIdle(): boolean {
  const wk = useWalk.getState()
  const cs = useCyberspace.getState()
  return wk.queue.length === 0 && wk.open === null && wk.running === null && !wk.falling && !wk.riding && !moveInFlight(cs)
}
