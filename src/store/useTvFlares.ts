/**
 * useTvFlares.ts - beacon flares on Cyberspace TV (owner's rulings of
 * 2026-12-11: "lighting a flare is a TV event").
 *
 * Once TV's first shot is up (store/useTv.ts, beside the upgrade
 * announcements): the flare listener (store/useFlares.ts startFlares: every
 * flare of the last ten minutes, then each as it is lit), and a flare heard
 * that still burns played next (useTv queueFlare): after the shot on screen,
 * never cutting it, a commercial or a break. Framed where it burns, its
 * chiron "<name> / HAS LIT A FLARE" with TV's LIVE mark.
 *
 * At most one flare every FLARE_CUT_GAP_MS (review of #1250, M3): one heard
 * sooner waits, the newest only, and plays when the gap is up if it still
 * burns; the rest go by unshown. When TV starts, only the newest flare
 * burning is played, not every one of the last ten minutes. A flare its
 * lighter asked TV not to show (`no-broadcast`) is never played, nor one
 * from someone muted on this screen.
 */

import { burning, type Flare } from '../lib/flare/flareEvent'
import type { TapeItem } from '../lib/tv/director'
import { onFlareLit, startFlares, useFlares } from './useFlares'
import { useMutes } from './useMutes'
import { tvIsOn } from './tvOn'
import { queueFlare } from './useTv'

/** The least time between two flares played on TV. */
export const FLARE_CUT_GAP_MS = 5 * 60_000

/** The flares played this visit, by event id: each once. */
const played = new Set<string>()
let stop: (() => void) | null = null
/** When the last flare was played (performance-free ms: Date.now), or null for none yet. */
let lastAt: number | null = null
/** The newest flare heard inside the gap, played when it is up if it still burns. */
let waiting: Flare | null = null
let waitTimer: ReturnType<typeof setTimeout> | null = null

type Queue = (item: TapeItem & { kind: 'flare' }) => boolean
let queue: Queue = queueFlare
/** For tests: where a flare is played (null for TV's own queue). */
export function setTvFlareQueueForTest(q: Queue | null): void { queue = q ?? queueFlare }
let clock = (): number => Date.now()
/** For tests: the clock (ms; null for the real one). */
export function setTvFlareClockForTest(c: (() => number) | null): void { clock = c ?? ((): number => Date.now()) }

/** A flare as TV's tape item. */
export function flareTapeItem(f: Flare): TapeItem & { kind: 'flare' } {
  return { kind: 'flare', id: f.id, pubkey: f.pubkey, at: f.createdAt, position: f.at, plane: f.plane, block: f.block }
}

/** Whether TV may show a flare now: on, burning, not asked off TV, not muted, not played before. */
export function cuesFlare(f: Flare, nowS: number, muted: ReadonlySet<string>): boolean {
  return tvIsOn() && burning(f, nowS) && !f.noBroadcast && !muted.has(f.pubkey) && !played.has(f.id)
}

/** Whether the gap since the last flare played is up at `nowMs` (null: none played yet). */
export function flareCutDue(last: number | null, nowMs: number): boolean {
  return last === null || nowMs - last >= FLARE_CUT_GAP_MS
}

function shows(f: Flare): boolean {
  return cuesFlare(f, Math.floor(clock() / 1000), useMutes.getState().muted.pubkeys)
}

function play(f: Flare): void {
  if (!queue(flareTapeItem(f))) return
  played.add(f.id)
  lastAt = clock()
}

/** When the gap is up: the flare that waited, if it still may be shown. */
function playWaiting(): void {
  waitTimer = null
  const f = waiting
  waiting = null
  if (f && shows(f)) play(f)
}

function take(f: Flare): void {
  if (!shows(f)) return
  const now = clock()
  if (flareCutDue(lastAt, now)) { play(f); return }
  // Inside the gap: the newest waits, once.
  if (waiting && waiting.createdAt >= f.createdAt) return
  waiting = f
  if (waitTimer === null) waitTimer = setTimeout(playWaiting, Math.max(0, (lastAt ?? now) + FLARE_CUT_GAP_MS - now))
}

/** Listen for flares while TV is on: the newest burning now, then each as it is lit, one every FLARE_CUT_GAP_MS. */
export function listenForFlares(): void {
  if (stop) return
  startFlares()
  stop = onFlareLit(take)
  // useFlares keeps them newest first: only the newest that may be shown.
  const newest = useFlares.getState().live.find((f) => shows(f))
  if (newest) take(newest)
}

/** Stop (TV off, and tests). */
export function stopTvFlares(): void {
  stop?.()
  stop = null
  played.clear()
  lastAt = null
  waiting = null
  if (waitTimer !== null) clearTimeout(waitTimer)
  waitTimer = null
}
