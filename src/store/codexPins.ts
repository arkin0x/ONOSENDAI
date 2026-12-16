/**
 * codexPins.ts - the CODEX entries pinned to your profile (owner, 2026-12-14: the codex is private by default, with
 * pin-to-profile).
 *
 * WHERE A PIN LIVES. Your profile, the kind 0 every client already reads (no new kind, no claim event): its content
 * gets one more field, lib/codex.ts PIN_FIELD, a list of entry ids. Everything else in it is kept exactly as found,
 * tags included (lib/profileEdit.ts profileTemplate), as the profile editor keeps it. It is published to the main
 * relay alone (CYBERSPACE_RELAY), never to a speakeasy, and counts as saved only when that relay took it.
 *
 * A PIN, STEP BY STEP. Your newest kind 0 is read from the relays profiles live on (as the editor reads it); the pin
 * is added to or taken from its list; it is signed (one signature) and sent; the signed one is kept in this device's
 * profile cache (store/useProfiles.ts), so the next read can tell an older copy from it. Nothing is sent:
 * - in LOCAL (PIN is not offered there);
 * - when the main relay did not answer the read, or none of the general relays did (a profile edited in another
 *   client may live only there: a read that heard none of them could put an old profile back; a speakeasy or a
 *   relay you added does not count, as it may be the main relay's own server);
 * - when the copy read is older than the one this device already holds (the cache: the newest one seen or sent);
 * - when no kind 0 of yours was found at all: a profile is never made from nothing here, so a read that missed it
 *   can never put an empty profile over your real one;
 * - when the profile would be over the main relay's size for a kind 0;
 * - while another pin is still on its way.
 * The pinned list is written back as it was but for the one id added or taken: entries this version does not know
 * (a later version's, another client's), repeats and all, and a list already past MAX_PINS (the cap only stops a new
 * pin). The result of a send is dropped when another identity came on screen meanwhile.
 * Reading your pins (when the CODEX opens) costs no signature.
 */

import { create } from 'zustand'
import type { EventTemplate, NostrEvent } from '../lib/events'
import type { PublishResult } from '../lib/relay'
import { MAX_PINS, pinListOf, pinsOf, togglePinIn, withPins } from '../lib/codex'
import { parseContent, profileTemplate } from '../lib/profileEdit'

export interface PinDeps {
  self: () => string
  live: () => boolean
  /**
   * Your newest kind 0 on the profile relays; whether the main relay failed to answer (`trouble`); whether any of the
   * general relays answered (`heard`).
   */
  readProfile: (me: string) => Promise<{ event: NostrEvent | null; trouble: boolean; heard: boolean }>
  /** The kind 0 of yours this device holds (store/useProfiles.ts): its created_at and id. */
  cached: (me: string) => { at: number; id?: string } | null
  /** Keep a kind 0 just published in that cache. */
  remember: (event: NostrEvent) => void
  sign: (template: EventTemplate) => Promise<NostrEvent>
  /** To the main relay only. */
  publish: (event: NostrEvent) => Promise<PublishResult>
  /** Milliseconds. */
  now: () => number
}

const offline: PinDeps = {
  self: () => '',
  live: () => false,
  readProfile: async () => ({ event: null, trouble: true, heard: false }),
  cached: () => null,
  remember: () => {},
  sign: async () => { throw new Error('no signer') },
  publish: async () => ({ ok: false, reason: 'offline' }),
  now: () => Date.now(),
}

let deps: PinDeps = offline

/** Lend the live deps (store/codexPinsLive.ts) or a test's; null for none. Returns the ones before. */
export function setPinDeps(next: Partial<PinDeps> | null): PinDeps {
  const prev = deps
  deps = next ? { ...offline, ...next } : offline
  return prev
}

/** What the CODEX says, for a moment, in the line over its entries, when a pin did not go: what happened, no more. */
export const PIN_WORDS = {
  unread: 'Your profile could not be read',
  stale: 'Your newest profile was not found',
  noProfile: 'No profile to pin it to',
  full: `${MAX_PINS} pinned already`,
  tooBig: 'Your profile is too large for the relay',
  refused: 'The relay did not take it',
  unsigned: 'Not signed, so nothing changed',
  foreign: 'Your profile\'s pins were saved in another format',
} as const

/** The most a kind 0 may weigh on the main relay, signed (its limit, 8 KB). */
export const KIND0_MAX_BYTES = 8 * 1024
/** What a signature adds to a template: id, pubkey and sig, with their keys. */
const SIGNED_EXTRA = '"id":"","pubkey":"","sig":"",'.length + 64 + 64 + 128
/** A relay's refusal for size. */
const SIZE_REFUSAL = /too (?:large|big|long)|size|exceed/i

/** How many bytes `template` weighs once signed. */
export function signedBytes(template: EventTemplate): number {
  return new TextEncoder().encode(JSON.stringify(template)).length + SIGNED_EXTRA
}

/** Whether the copy this device holds (`cached`) is newer than `event` (NIP-01: the later; on a tie, the lowest id). */
function heldNewer(cached: { at: number; id?: string } | null, event: NostrEvent): boolean {
  if (!cached) return false
  if (cached.at !== event.created_at) return cached.at > event.created_at
  return !!cached.id && cached.id < event.id
}

interface PinsState {
  /** Whose pins these are. */
  owner: string
  /** The ids pinned, as your profile last said. */
  pins: string[]
  /** Read from the relay this visit (a pin is only offered once they are). */
  loaded: boolean
  /** A pin on its way: its id. */
  busy: string | null
  /** Why the last pin did not go, for a moment. */
  said: string | null
}

export const useCodexPins = create<PinsState>(() => ({ owner: '', pins: [], loaded: false, busy: null, said: null }))

/** How long a refusal stays in the line. */
export const SAID_MS = 3200
let saidTimer: ReturnType<typeof setTimeout> | undefined

function say(words: string | null): void {
  clearTimeout(saidTimer)
  useCodexPins.setState({ said: words })
  if (words) saidTimer = setTimeout(() => useCodexPins.setState({ said: null }), SAID_MS)
}

/** For tests. */
export function forgetPins(): void {
  clearTimeout(saidTimer)
  useCodexPins.setState({ owner: '', pins: [], loaded: false, busy: null, said: null })
}

/** Read your pins from your profile (the CODEX opening): no signature. Kept as they were when the read fails. */
export async function loadPins(): Promise<void> {
  const me = deps.self()
  if (!me) return
  if (useCodexPins.getState().owner !== me) useCodexPins.setState({ owner: me, pins: [], loaded: false, busy: null, said: null })
  if (!deps.live()) return
  try {
    const { event, trouble } = await deps.readProfile(me)
    if (deps.self() !== me || (trouble && !event)) return
    useCodexPins.setState({ owner: me, pins: pinsOf(event ? parseContent(event.content) : null), loaded: true })
  } catch { /* the relays did not answer: nothing pinned is shown as changed */ }
}

/** Pin `id` to your profile, or take it off when it is pinned. Resolves once it is published, refused or let go. */
export async function togglePin(id: string): Promise<void> {
  const D = deps
  const me = D.self()
  const st = useCodexPins.getState()
  if (!me || st.busy || !D.live()) return
  useCodexPins.setState({ busy: id, said: null })
  try {
    const { event, trouble, heard } = await D.readProfile(me)
    if (D.self() !== me) return
    if (trouble || !heard) { say(PIN_WORDS.unread); return }
    if (!event) { say(PIN_WORDS.noProfile); return }
    if (heldNewer(D.cached(me), event)) { say(PIN_WORDS.stale); return }
    const content = parseContent(event.content)
    if (!content) { say(PIN_WORDS.unread); return }
    const was = pinListOf(content)
    if (!was) { say(PIN_WORDS.foreign); return }
    const shown = pinsOf(content)
    if (!was.includes(id) && was.length >= MAX_PINS) { useCodexPins.setState({ pins: shown, loaded: true }); say(PIN_WORDS.full); return }
    const written = withPins(content, togglePinIn(was, id))
    const template = profileTemplate(written, Math.floor(D.now() / 1000), event)
    if (signedBytes(template) > KIND0_MAX_BYTES) { say(PIN_WORDS.tooBig); return }
    let signed: NostrEvent
    try { signed = await D.sign(template) } catch { say(PIN_WORDS.unsigned); return }
    if (D.self() !== me) return
    const res = await D.publish(signed)
    if (D.self() !== me) return
    if (!res.ok) { useCodexPins.setState({ pins: shown, loaded: true }); say(SIZE_REFUSAL.test(res.reason) ? PIN_WORDS.tooBig : PIN_WORDS.refused); return }
    D.remember(signed)
    useCodexPins.setState({ owner: me, pins: pinsOf(written), loaded: true })
  } catch {
    say(PIN_WORDS.unread)
  } finally {
    if (useCodexPins.getState().busy === id) useCodexPins.setState({ busy: null })
  }
}
