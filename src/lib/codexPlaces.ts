/**
 * codexPlaces.ts - where a player's pinned landfalls are, for their profile's CODEX strip (hud/ProfileCodex.tsx). A
 * pin carries the height alone (lib/codex.ts PIN_FIELD), so the place is read back from the player's own public
 * chain: their hyperjumps to those heights, found by the ride's destination tag (`B`, one indexed tag, one request
 * to the main relay). The earliest ride to each height that came down in dataspace (plane 0) gives its place, as
 * their own CODEX takes it (lib/codex.ts readFinds); a height with none has no place, and its tile shows no point.
 */

import { ACTION_KIND, parseAction, type NostrEvent } from './events'
import { CYBERSPACE_RELAY, queryAny } from './relay'

/** How long the main relay is given to answer, as the profile's own read. */
const PLACES_WAIT_MS = 5000

/** Each height's place (its arrival's coordinate), from `pubkey`'s own hyperjumps among `events`. */
export function placesOf(events: readonly NostrEvent[], pubkey: string, heights: readonly number[]): Record<number, string> {
  const want = new Set(heights)
  const best = new Map<number, { at: number; coordHex: string }>()
  for (const ev of events) {
    if (ev.pubkey !== pubkey) continue
    const a = parseAction(ev)
    if (!a || a.type !== 'hyperjump' || a.toHeight === undefined || a.plane !== 0 || !want.has(a.toHeight)) continue
    const was = best.get(a.toHeight)
    if (!was || a.createdAt < was.at) best.set(a.toHeight, { at: a.createdAt, coordHex: a.coordHex })
  }
  return Object.fromEntries([...best].map(([h, b]) => [h, b.coordHex]))
}

/** The places of `pubkey`'s landfalls at `heights`, asked of the main relay; none known when it does not answer. */
export async function readLandfallPlaces(pubkey: string, heights: readonly number[]): Promise<Record<number, string>> {
  if (!heights.length) return {}
  const events = await queryAny([CYBERSPACE_RELAY], { kinds: [ACTION_KIND], authors: [pubkey], '#B': heights.map(String) }, PLACES_WAIT_MS)
  return placesOf(events, pubkey, heights)
}
