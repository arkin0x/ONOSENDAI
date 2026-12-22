/**
 * codexPlaces.ts - where a player's pinned landfalls are, for their profile's CODEX strip (hud/ProfileCodex.tsx). A
 * pin carries the height alone (lib/codex.ts PIN_FIELD), so the place is read back from the player's own public
 * chain: their hyperjumps to those heights, found by the ride's destination tag (`B`, one indexed tag), on the main
 * relay. Only rides on the player's CURRENT chain count: the chain their newest action belongs to (its genesis, or the
 * newest action itself when it is a spawn). Their own CODEX counts every chain of theirs since 2026-12-21
 * (store/codexPast.ts), so a pinned landfall found on an earlier one has no point here. Of those rides, the
 * earliest ride to each height that came down in dataspace (plane 0) gives its place; a height with none has no
 * place, and its tile shows no point.
 *
 * Not checked here, unlike the player's own CODEX: whether the chain breaks before the ride (a verifier's whole
 * read). A ride after a break would still give its place on the profile.
 */

import { ACTION_KIND, parseAction, type ActionEvent, type NostrEvent } from './events'
import type { Filter } from 'nostr-tools/filter'
import { CYBERSPACE_RELAY, queryAny } from './relay'

/** How long the main relay is given to answer, as the profile's own read. */
const PLACES_WAIT_MS = 5000
/**
 * The most rides asked for, per height (one request each). A relay answers newest first under a limit, so a player
 * who rode to the same height more often than this could have their earliest ride there cut off, and the point would
 * be a later landfall at that height (on the current chain, so on Earth all the same). Enough for any player so far.
 */
export const RIDES_PER_HEIGHT = 50
/** The most heights asked about (a profile shows at most 12 pins), and how many requests are open at once. */
export const MAX_HEIGHTS = 12
const AT_ONCE = 3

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

/** What a read found: each height's place, and whether the read was whole (worth keeping for the session). */
export interface LandfallPlaces { at: Record<number, string>; complete: boolean }

/** One request to the main relay, with whether it answered whole (answersWhole), not only what came back. */
async function ask(filter: Filter): Promise<{ events: NostrEvent[]; whole: boolean }> {
  let whole = false
  const events = await queryAny([CYBERSPACE_RELAY], filter, PLACES_WAIT_MS, { onAnswers: (_answers, w) => { whole = w } })
  return { events, whole }
}

/**
 * The places of `pubkey`'s landfalls at `heights` (the first MAX_HEIGHTS) on their current chain, asked of the main
 * relay: their newest action, and one request per height for their rides there, AT_ONCE at a time. `complete` only
 * when the player's chain was found and every request answered whole; otherwise the caller asks again another time.
 */
export async function readLandfallPlaces(pubkey: string, heights: readonly number[]): Promise<LandfallPlaces> {
  const asked = [...new Set(heights)].slice(0, MAX_HEIGHTS)
  if (!asked.length) return { at: {}, complete: false }
  const newest = await ask({ kinds: [ACTION_KIND], authors: [pubkey], limit: 1 })
  const chain = chainOf(newestAction(newest.events, pubkey))
  if (!chain) return { at: {}, complete: false }
  const rides: NostrEvent[] = []
  let whole = newest.whole
  for (let i = 0; i < asked.length; i += AT_ONCE) {
    const answers = await Promise.all(asked.slice(i, i + AT_ONCE).map((h) =>
      ask({ kinds: [ACTION_KIND], authors: [pubkey], '#B': [String(h)], limit: RIDES_PER_HEIGHT })))
    for (const a of answers) { rides.push(...a.events); whole &&= a.whole }
  }
  return { at: placesOf(rides, pubkey, asked, chain), complete: whole }
}
