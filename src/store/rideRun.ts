/**
 * rideRun.ts - a ride started from this device, as the Hyperspace panel runs it (hud/HyperspacePanel.tsx startRide and
 * startHosakaRide). A store of its own so the stores that decide the screen (store/rideScreen.ts) can read it without
 * loading the panel. HyperspacePanel re-exports it, so every reader of the panel's useRideRun keeps working.
 */

import { create } from 'zustand'
import type { RideProgress } from '../lib/hyperspace/ridePool'

export interface RideRun {
  /** Non-null while the worker pool is computing a ride proof. */
  progress: RideProgress | null
  /**
   * True while a ride via HOSAKA is being planned and submitted from this
   * panel, before the store holds its job (arkinox, 2026-10-11). After that
   * the store's cloud state says where it is.
   */
  hosaka: boolean
  /** The endpoints of the ride being proven, for the scene's transit ghost. */
  path: { fromHeight: number; toHeight: number } | null
  /** Why the last attempt did not produce a signed hyperjump, or a BOARD that did not board. */
  error: string | null
  /** What stopped a ride proved here once it had begun (store/saidFailure.ts), or null. `kept`: its proof is whole, and RIDE signs it. */
  stopped: 'device' | 'moved' | 'unsigned' | 'kept' | null
  /** True from a press of BOARD until it boarded or said why not. */
  boarding: boolean
}

export const useRideRun = create<RideRun>(() => ({ progress: null, hosaka: false, path: null, error: null, stopped: null, boarding: false }))

/** The parts of the identity's state a ride under way is read from (store/useCyberspace.ts). */
export interface RideSource {
  transit: unknown | null
  cloud: { status: string; job: { action: string } | null }
}

/** A ride via HOSAKA still going: its job is a ride, and it has not ended (idle) or failed (error). Pure. */
export function hosakaRideUnderWay(cs: RideSource): boolean {
  return cs.cloud.job?.action === 'ride' && cs.cloud.status !== 'idle' && cs.cloud.status !== 'error'
}

/**
 * A ride of yours under way: boarded (or riding from the boarding), a ride proved on this device, or one HOSAKA works
 * on, chained from a stop included (no boarding then). Until it lands, nothing may move your avatar: every ride's proof
 * is bound to the chain head it started from (DECK-0001 §5.3), so a move would waste it.
 */
export function rideUnderWay(cs: RideSource, run: Pick<RideRun, 'progress' | 'hosaka'> = useRideRun.getState()): boolean {
  return cs.transit !== null || run.progress !== null || run.hosaka || hosakaRideUnderWay(cs)
}
