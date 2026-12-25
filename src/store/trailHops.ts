/**
 * trailHops.ts - the public hops this device holds, for the sprites' trail followers (lib/sprites/trailFollower.ts).
 *
 * Two places hold hops: your own chain (useCyberspace) and the chains read of people nearby (lib/neighborChains.ts).
 * Nothing is asked of a relay for this: only what the page already holds goes in, so a follower appears where this
 * device has heard people travel. The list is built again when either changes (a cheap signature, asked every few
 * seconds by the sprite engine) and at least every ten minutes, as the day's window moves on.
 */

import { TRAIL_DAY_S } from '../lib/sprites/constants'
import { setTrailSource, trailHopsOf, type HeldHops, type TrailHop } from '../lib/sprites/trailFollower'
import { parseAction, type ActionEvent, type NostrEvent } from '../lib/events'
import { heldChains } from '../lib/neighborChains'
import { parsedActions, useCyberspace } from './useCyberspace'

/** How long a built list stands with nothing held changed, seconds: the day's window moves on. */
export const TRAIL_REBUILD_S = 10 * 60

let built: { sig: string; at: number; held: HeldHops } = { sig: '', at: -Infinity, held: { version: 0, hops: [] } }

/**
 * Someone else's actions of the last day, oldest first, and the one before them (where the first leg starts from).
 * Read one event at a time (parseAction): a held chain may not reach back to its spawn.
 */
function recentActions(events: readonly NostrEvent[], nowS: number): ActionEvent[] {
  const from = nowS - TRAIL_DAY_S
  const sorted = events.filter((e) => e.created_at >= from - 6 * 60 * 60).sort((a, b) => a.created_at - b.created_at || (a.id < b.id ? -1 : 1))
  const out: ActionEvent[] = []
  for (const e of sorted) {
    const a = parseAction(e)
    if (a) out.push(a)
  }
  return out
}

/** The hops held now (`nowS` seconds), built again only when something held changed or the list is old. */
export function heldHopsNow(nowS: number): HeldHops {
  const mine = useCyberspace.getState().events
  let sig = `${mine.length}:${mine[mine.length - 1]?.id ?? ''}`
  const chains: Array<[string, NostrEvent[]]> = []
  for (const [pubkey, events] of heldChains()) {
    chains.push([pubkey, events])
    sig += `|${pubkey.slice(0, 8)}${events.length}`
  }
  if (sig === built.sig && nowS - built.at < TRAIL_REBUILD_S) return built.held
  const hops: TrailHop[] = []
  if (mine.length > 0) hops.push(...trailHopsOf(parsedActions(mine), nowS))
  for (const [, events] of chains) hops.push(...trailHopsOf(recentActions(events, nowS), nowS))
  built = { sig, at: nowS, held: { version: built.held.version + 1, hops } }
  return built.held
}

/** The sprite engine reads the page's held hops from here from now on. */
export function startTrailHops(): void {
  setTrailSource(() => heldHopsNow(Math.floor(Date.now() / 1000)))
}
