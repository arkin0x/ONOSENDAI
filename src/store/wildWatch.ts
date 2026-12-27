/**
 * wildWatch.ts - the wild wells you WATCH, on this device (lib/wildWells/watch.ts), and the wild wells whose pull
 * reaches you now, for the room chip (hud/AuroraChip.tsx).
 *
 * DEVICE-LOCAL. One record per identity, `onosendai:wildwatch:<pubkey>`, through lib/kvStore.ts (the prefix is in its
 * MOVED_PREFIXES). Nothing is published: no event of any kind. A change is made to the record as stored at that moment
 * (kvUpdate), so another tab's watches are never written away.
 *
 * HERE. Wild wells drift, so which reach you is asked again once a second while the chip is mounted, from the wells
 * looked up round you (store/useWildWells.ts) and the world clock: the store changes only when that list does.
 */

import { create } from 'zustand'
import { kvGet, kvUpdate } from '../lib/kvStore'
import {
  NO_WILD_WATCH, WILD_WATCH_PREFIX, readWildWatch, wildWellsHere, withWildWatch, withoutWildWatch, writeWildWatch, type WildWatchRecord,
} from '../lib/wildWells/watch'
import type { WildWell } from '../lib/wildWells/wildWells'
import { wildWellsOn } from '../lib/wildWells/switch'
import { useCyberspace } from './useCyberspace'
import { useTutorial } from './useTutorial'
import { useWildWells } from './useWildWells'
import { useHyperspace } from './useHyperspace'
import { wildClock } from './wildClock'

interface WildWatchState {
  /** Whose record this is: the identity on screen. */
  owner: string
  record: WildWatchRecord
}

export const useWildWatch = create<WildWatchState>(() => ({ owner: '', record: NO_WILD_WATCH }))

const me = (): string => useCyberspace.getState().identity.pubkey

/** The record of the identity on screen, as stored. */
export function loadWildWatch(): void {
  const owner = me()
  useWildWatch.setState({ owner, record: owner ? readWildWatch(kvGet(WILD_WATCH_PREFIX + owner)) : NO_WILD_WATCH })
}

/** Watched now, or watched no more: shown at once, and saved on top of what is stored. */
export function setWildWatch(id: string, on: boolean, now: number = wildClock.now()): Promise<void> {
  const owner = me()
  if (!owner) return Promise.resolve()
  const block = useHyperspace.getState().tipHeight ?? -1
  const change = (r: WildWatchRecord): WildWatchRecord => (on ? withWildWatch(r, id, { at: now, block }) : withoutWildWatch(r, id))
  const s = useWildWatch.getState()
  useWildWatch.setState({ owner, record: change(s.owner === owner ? s.record : readWildWatch(kvGet(WILD_WATCH_PREFIX + owner))) })
  return kvUpdate(WILD_WATCH_PREFIX + owner, (stored) => writeWildWatch(change(readWildWatch(stored)))).then((text) => {
    if (me() === owner && text !== null) useWildWatch.setState({ owner, record: readWildWatch(text) })
  }, () => { /* kept on the page; saved with the next change */ })
}

interface WildHereState {
  /** The wild wells whose pull reaches you now. */
  wells: readonly WildWell[]
}

export const useWildHere = create<WildHereState>(() => ({ wells: [] }))

/** How often which wild wells reach you is asked again, ms. */
export const WILD_HERE_MS = 1000

/** Which wild wells reach you now, into the store when that changed. */
export function checkWildHere(): void {
  const cs = useCyberspace.getState()
  const at = cs.cursor ?? cs.position
  const wells = !wildWellsOn() || useTutorial.getState().active || !at ? [] : wildWellsHere(useWildWells.getState().wells, at, cs.plane, wildClock.now())
  const was = useWildHere.getState().wells
  if (wells.length === was.length && wells.every((w, i) => w.id === was[i].id)) return
  useWildHere.setState({ wells })
}

/** Keep asking while something shows it; the returned function stops. */
export function followWildHere(): () => void {
  checkWildHere()
  const t = setInterval(checkWildHere, WILD_HERE_MS)
  const stop = useWildWells.subscribe(checkWildHere)
  return () => { clearInterval(t); stop() }
}
