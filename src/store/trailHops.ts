/**
 * trailHops.ts - the public hops this device holds, for the sprites' trail followers (lib/sprites/trailFollower.ts).
 *
 * Only other people's hops make routes: the chains read of people nearby (lib/neighborChains.ts), never your own
 * (owner, 2026-12-25: one person travelling alone never makes Stirrings). Your own chain gives only two things: where
 * you spawned and loaded in, where none is drawn, and now and then one leg of this session's that a Stirring follows
 * (trailFollower.ts trailOwnHop). Nothing is asked of a relay for this: only what the page already holds goes in. The
 * list is built again when anything held changes (a cheap signature, asked every few seconds by the sprite engine), when
 * the day changes, and at least every ten minutes, as the day's window moves on.
 */

import { TRAIL_DAY_S } from '../lib/sprites/constants'
import { setTrailSource, trailDay, trailHopsOf, trailOwnHop, type HeldHops, type TrailHop } from '../lib/sprites/trailFollower'
import type { Plane } from 'cyberspace-core'
import type { Position } from '../lib/space'
import { parseAction, type ActionEvent, type NostrEvent } from '../lib/events'
import { heldChains } from '../lib/neighborChains'
import { parsedActions, useCyberspace } from './useCyberspace'

/** How long a built list stands with nothing held changed, seconds: the day's window moves on. */
export const TRAIL_REBUILD_S = 10 * 60

let built: { sig: string; at: number; held: HeldHops } = { sig: '', at: -Infinity, held: { version: 0, hops: [] } }

/** When this session began (Unix seconds): only legs made since then can be followed (trailOwnHop). */
let sessionS = Math.floor(Date.now() / 1000)
/** Where you loaded in, per identity: the first place you stood once your chain was in hand. */
let arrival: { pubkey: string; at: Position; plane: Plane } | null = null

/** A new session from `nowS` (a test's; the page's begins when it loads). */
export function startTrailSession(nowS: number): void {
  sessionS = nowS
  arrival = null
  built = { sig: '', at: -Infinity, held: { version: built.held.version + 1, hops: [] } }
}

/**
 * Someone else's actions of the last day, read one event at a time (parseAction): a held chain may not reach back to
 * its spawn, and each leg carries its own start (trailHopsOf), so no order is needed.
 */
function recentActions(events: readonly NostrEvent[], nowS: number): ActionEvent[] {
  const from = nowS - TRAIL_DAY_S
  const out: ActionEvent[] = []
  for (const e of events) {
    if (e.created_at < from) continue
    const a = parseAction(e)
    if (a) out.push(a)
  }
  return out
}

/**
 * Where you loaded in: where you stand the first time your chain is in hand (a new identity, or another, starts
 * again). Noted as the chain comes in (startTrailHops), whether or not sprites are drawn yet, and again when asked.
 */
function noteArrival(): void {
  const st = useCyberspace.getState()
  const me = st.identity.pubkey
  if (st.events.length > 0 && me && arrival?.pubkey !== me) arrival = { pubkey: me, at: { ...st.position }, plane: st.headPlane }
}

/** The hops held now (`nowS` seconds), built again only when something held changed, the day did, or the list is old. */
export function heldHopsNow(nowS: number): HeldHops {
  noteArrival()
  const st = useCyberspace.getState()
  const mine = st.events, me = st.identity.pubkey
  // The day is in the signature: a route's roll is per day, so every device turns over at the same moment.
  let sig = `${trailDay(nowS)}:${me.slice(0, 8)}:${mine.length}:${mine[mine.length - 1]?.id ?? ''}:${arrival ? 'a' : ''}`
  const chains: Array<[string, NostrEvent[]]> = []
  for (const [pubkey, events] of heldChains()) {
    // Never your own, read back as someone nearby's (another of your devices).
    if (pubkey === me) continue
    chains.push([pubkey, events])
    sig += `|${pubkey.slice(0, 8)}${events.length}`
  }
  if (sig === built.sig && nowS - built.at < TRAIL_REBUILD_S) return built.held
  const hops: TrailHop[] = []
  for (const [, events] of chains) hops.push(...trailHopsOf(recentActions(events, nowS), nowS))
  const clear: Array<{ at: Position; plane: Plane }> = []
  let own: TrailHop | null = null
  if (mine.length > 0 && me) {
    const acts = parsedActions(mine)
    const spawn = acts.find((a) => a.type === 'spawn')
    if (spawn) clear.push({ at: spawn.position, plane: spawn.plane })
    own = trailOwnHop(trailHopsOf(acts, nowS), me, sessionS)
  }
  if (arrival && arrival.pubkey === me) clear.push({ at: arrival.at, plane: arrival.plane })
  built = { sig, at: nowS, held: { version: built.held.version + 1, hops, nowS, me, clear, own } }
  return built.held
}

/** The sprite engine reads the page's held hops from here from now on. */
let following = false
export function startTrailHops(): void {
  setTrailSource(() => heldHopsNow(Math.floor(Date.now() / 1000)))
  if (following) return
  following = true
  noteArrival()
  useCyberspace.subscribe((s, p) => { if (s.events !== p.events || s.identity.pubkey !== p.identity.pubkey) noteArrival() })
}
