/**
 * useTvFlares.ts - beacon flares on Cyberspace TV (owner's rulings of
 * 2026-12-11: "lighting a flare is a TV event").
 *
 * Once TV's first shot is up (store/useTv.ts, beside the upgrade
 * announcements): the flare listener (store/useFlares.ts startFlares: every
 * flare of the last ten minutes, then each as it is lit), and each flare
 * heard that still burns cued next (useTv cueItem), once: framed where it
 * burns, its chiron "<name> / HAS LIT A FLARE" with TV's LIVE mark. A flare
 * its lighter asked TV not to show (`no-broadcast`) is never cued, nor one
 * from someone muted on this screen.
 */

import { burning, type Flare } from '../lib/flare/flareEvent'
import type { TapeItem } from '../lib/tv/director'
import { onFlareLit, startFlares, useFlares } from './useFlares'
import { useMutes } from './useMutes'
import { tvIsOn } from './tvOn'
import { cueItem } from './useTv'

/** The flares cued this visit, by event id: each once. */
const cued = new Set<string>()
let stop: (() => void) | null = null

/** A flare as TV's tape item. */
export function flareTapeItem(f: Flare): TapeItem {
  return { kind: 'flare', id: f.id, pubkey: f.pubkey, at: f.createdAt, position: f.at, plane: f.plane, block: f.block }
}

/** Whether TV cues a flare now: on, burning, not asked off TV, not muted, not cued before. */
export function cuesFlare(f: Flare, nowS: number, muted: ReadonlySet<string>): boolean {
  return tvIsOn() && burning(f, nowS) && !f.noBroadcast && !muted.has(f.pubkey) && !cued.has(f.id)
}

function take(f: Flare): void {
  if (!cuesFlare(f, Math.floor(Date.now() / 1000), useMutes.getState().muted.pubkeys)) return
  cued.add(f.id)
  cueItem(flareTapeItem(f))
}

/** Listen for flares while TV is on: those burning now, then each as it is lit. */
export function listenForFlares(): void {
  if (stop) return
  startFlares()
  stop = onFlareLit(take)
  for (const f of useFlares.getState().live) take(f)
}

/** Stop (tests). */
export function stopTvFlares(): void {
  stop?.()
  stop = null
  cued.clear()
}
