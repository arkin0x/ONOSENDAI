/**
 * envelope.ts - a live message as it travels (the draft DECK "Live state" §1
 * and §3): its text sealed with the key of the room it happens in, in an
 * ephemeral event signed by a session key.
 *
 * The identity is nowhere on the outside. Its one signature, the voucher,
 * says "this key speaks for me until tomorrow" and rides inside the seal. A
 * voucher is never published alone: bare, it would name whose key it is.
 */

import { getPublicKey } from 'nostr-tools/pure'
import type { EventTemplate, NostrEvent } from '../events'
import { decryptForRegion, encryptForRegion } from '../shardCrypto'
import { EVENT_MAX_BYTES, LIVE_KIND, VOUCHER_KIND } from './tuning'

export { LIVE_KIND, VOUCHER_KIND }
/** How long a session key speaks for its identity, seconds. */
export const VOUCHER_S = 86_400
/** How far a message's time may be from yours, seconds. */
export const CLOCK_S = 30

const HEX64 = /^[0-9a-f]{64}$/

/** A room as live state needs it: what it is filed under, and what it is sealed with. */
export interface RoomKey { lookupId: string; key: Uint8Array }

/** Signs with the session key, never the identity's, and adds the client tag every event of this app carries (lib/signers.ts signLive). */
export type SessionSign = (t: EventTemplate, secret: Uint8Array) => NostrEvent

/** `text` sealed to `room` and signed by the session key. Its outside says the room, and the app that made it. */
export async function sealLive(room: RoomKey, text: string, secret: Uint8Array, atS: number, sign: SessionSign): Promise<NostrEvent> {
  const content = await encryptForRegion(room.key, text)
  return sign({ kind: LIVE_KIND, created_at: Math.floor(atS), tags: [['d', room.lookupId]], content }, secret)
}

/** What a sealed message says, or null when this key does not open it. */
export function openLive(ev: NostrEvent, key: Uint8Array): Promise<string | null> {
  return decryptForRegion(key, ev.content)
}

/** The room an event is filed under, when its outside is that of a live message: one room, and any other tags, which are not read. Else null. Costs nothing: asked before any key is used. */
export function roomOfLive(ev: NostrEvent, nowS: number): string | null {
  if (ev.kind !== LIVE_KIND || typeof ev.content !== 'string' || ev.content.length > EVENT_MAX_BYTES) return null
  if (!Number.isInteger(ev.created_at) || Math.abs(ev.created_at - nowS) > CLOCK_S) return null
  if (!Array.isArray(ev.tags) || !ev.tags.every(Array.isArray)) return null
  const rooms = ev.tags.filter((t) => t[0] === 'd')
  if (rooms.length !== 1 || !HEX64.test(rooms[0][1])) return null
  return JSON.stringify(ev).length <= EVENT_MAX_BYTES ? rooms[0][1] : null
}

/** What the identity signs, once for a session. The words are for whoever is asked to approve it. */
export function voucherTemplate(session: string, nowS: number): EventTemplate {
  const at = Math.floor(nowS)
  return {
    kind: VOUCHER_KIND,
    created_at: at,
    tags: [['session', session], ['expiration', String(at + VOUCHER_S)]],
    content: 'Lets this device show your movement to people near you in cyberspace for one day. It can do nothing else as you.',
  }
}

export interface Voucher { identity: string; at: number; until: number }

/** What a voucher says of `session`, or null when it says nothing of it or no longer does. Its signature is `verify`'s to check. */
export function readVoucher(k: unknown, session: string, nowS: number, verify: (ev: NostrEvent) => boolean): Voucher | null {
  const v = k as Partial<NostrEvent> | null
  if (!v || v.kind !== VOUCHER_KIND || typeof v.pubkey !== 'string' || !HEX64.test(v.pubkey) || !Number.isInteger(v.created_at) || !Array.isArray(v.tags)) return null
  const only = (name: string): string | null => {
    const all = v.tags!.filter((t) => Array.isArray(t) && t[0] === name)
    return all.length === 1 && typeof all[0][1] === 'string' ? all[0][1] : null
  }
  if (only('session') !== session) return null
  const until = Number(only('expiration') ?? Number.NaN), at = v.created_at!
  if (!Number.isInteger(until) || until <= nowS || until <= at || until - at > VOUCHER_S || at > nowS + CLOCK_S) return null
  return verify(v as NostrEvent) ? { identity: v.pubkey, at, until } : null
}

export const sessionOf = (secret: Uint8Array): string => getPublicKey(secret)
