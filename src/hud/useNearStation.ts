/**
 * useNearStation.ts - the station nearest a place (lib/hyperspace/nearStation.ts), kept current as the line syncs, and
 * what to say while it is not known.
 */

import { useMemo } from 'react'
import type { Plane } from 'cyberspace-core'
import type { Position } from '../lib/space'
import { nearStation, type NearStation } from '../lib/hyperspace/nearStation'
import { getStopIndex, useHyperspace } from '../store/useHyperspace'
import { syncPercentOf } from './LineScrubber'

/** The line's state while it cannot name a nearest station: until it is synced, a nearer one may not be loaded yet. */
export function lineWait(status: string, percent: number): string {
  if (status === 'error') return 'line retrying'
  return `line ${status === 'loading-cache' ? 'loading' : 'syncing'} ${percent}%`
}

/** The station nearest `place` (null: none asked), or null with the reason in `wait`. */
export function useNearStation(place: Position | null, plane: Plane): { near: NearStation | null; wait: string } {
  const ready = useHyperspace((s) => s.sync.status === 'ready' && s.tipHeight !== null)
  const wait = useHyperspace((s) => lineWait(s.sync.status, syncPercentOf(s.sync.loaded, s.sync.total)))
  const version = useHyperspace((s) => s.indexVersion)
  const near = useMemo(() => {
    void version
    return ready && place !== null ? nearStation(getStopIndex(), place, plane) : null
  }, [ready, version, place, plane])
  return { near, wait }
}
