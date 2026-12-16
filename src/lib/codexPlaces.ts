/**
 * codexPlaces.ts - where a player's pinned landfalls are, for their profile's CODEX strip (hud/ProfileCodex.tsx). A
 * pin carries the height alone (lib/codex.ts PIN_FIELD), so the place is read back from the player's own public
 * chain: their hyperjumps to those heights, found by the ride's destination tag (`B`, one indexed tag), on the main
 * relay. Only rides on the player's CURRENT chain count, as in their own CODEX (lib/codex.ts readFinds): the chain
 * their newest action belongs to (its genesis, or the newest action itself when it is a spawn). Of those, the
 * earliest ride to each height that came down in dataspace (plane 0) gives its place; a height with none has no
 * place, and its tile shows no point.
 *
 * Not checked here, unlike the player's own CODEX: whether the chain breaks before the ride (a verifier's whole
 * read). A ride after a break would still give its place on the profile.
 */

import { ACTION_KIND, parseAction, type ActionEvent, type NostrEvent } from './events'
import { CYBERSPACE_RELAY, queryAny } from './relay'

/** How long the main relay is given to answer, as the profile's own read. */
const PLACES_WAIT_MS = 5000
/**
 * The most rides asked for, per height. A relay answers newest first under a limit, so a player who rode to the same
 * height more often than this could have their earliest ride there cut off, and the point would be a later landfall
 * at that height (on the same chain, so on Earth all the same). Enough for any player so far.
 */
export const RIDES_PER_HEIGHT = 50

/** The chain an action belongs to: its genesis, or itself when it is the spawn that begins one. */
export function chainOf(a: ActionEvent | null): string | null {
  if (!a) return null
  return a.type === 'spawn' ? a.id : a.genesisId
}

/** Each height's place (its arrival's coordinate), from `pubkey`'s own hyperjumps on the chain `genesis` among `events`. */
export function placesOf(events: readonly NostrEvent[], pubkey: string, heights: readonly number[], genesis: string | null): Record<number, string> {
  if (!genesis) return {}
  const want = new Set(heights)
  const best = new Map<number, { at: number; coordHex: string }>()
  for (const ev of events) {
    if (ev.pubkey !== pubkey) continue
    const a = parseAction(ev)
    if (!a || a.type !== 'hyperjump' || a.genesisId !== genesis || a.toHeight === undefined || a.plane !== 0 || !want.has(a.toHeight)) continue
    const was = best.get(a.toHeight)
    if (!was || a.createdAt < was.at) best.set(a.toHeight, { at: a.createdAt, coordHex: a.coordHex })
  }
  return Object.fromEntries([...best].map(([h, b]) => [h, b.coordHex]))
}

/** The newest of `pubkey`'s actions among `events`, parsed. */
function newestAction(events: readonly NostrEvent[], pubkey: string): ActionEvent | null {
  let best: ActionEvent | null = null
  for (const ev of events) {
    if (ev.pubkey !== pubkey) continue
    const a = parseAction(ev)
    if (a && (!best || a.createdAt > best.createdAt)) best = a
  }
  return best
}

/** The places of `pubkey`'s landfalls at `heights` on their current chain, asked of the main relay; none known when it does not answer. */
export async function readLandfallPlaces(pubkey: string, heights: readonly number[]): Promise<Record<number, string>> {
  if (!heights.length) return {}
  const [newest, rides] = await Promise.all([
    queryAny([CYBERSPACE_RELAY], { kinds: [ACTION_KIND], authors: [pubkey], limit: 1 }, PLACES_WAIT_MS),
    queryAny([CYBERSPACE_RELAY], { kinds: [ACTION_KIND], authors: [pubkey], '#B': heights.map(String), limit: RIDES_PER_HEIGHT * heights.length }, PLACES_WAIT_MS),
  ])
  return placesOf(rides, pubkey, heights, chainOf(newestAction(newest, pubkey)))
}
