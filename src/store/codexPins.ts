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
 * is added to or taken from its list; it is signed (one signature) and sent. Nothing is sent:
 * - in LOCAL;
 * - when the main relay did not answer the read;
 * - when no kind 0 of yours was found at all: a profile is never made from nothing here, so a read that missed it
 *   can never put an empty profile over your real one;
 * - while another pin is still on its way.
 * Reading your pins (when the CODEX opens) costs no signature.
 */

import { create } from 'zustand'
import type { EventTemplate, NostrEvent } from '../lib/events'
import type { PublishResult } from '../lib/relay'
import { MAX_PINS, pinsOf, withPins } from '../lib/codex'
import { parseContent, profileTemplate } from '../lib/profileEdit'

export interface PinDeps {
  self: () => string
  live: () => boolean
  /** Your newest kind 0 on the profile relays, and whether the main relay failed to answer. */
  readProfile: (me: string) => Promise<{ event: NostrEvent | null; trouble: boolean }>
  sign: (template: EventTemplate) => Promise<NostrEvent>
  /** To the main relay only. */
  publish: (event: NostrEvent) => Promise<PublishResult>
  /** Milliseconds. */
  now: () => number
}

const offline: PinDeps = {
  self: () => '',
  live: () => false,
  readProfile: async () => ({ event: null, trouble: true }),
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

/** What the CODEX says about pinning, for a moment, in the line over its entries. */
export const PIN_WORDS = {
  local: 'Switch to LIVE to pin',
  unread: 'Your profile could not be read. Try again in a moment.',
  noProfile: 'You have no profile to pin it to yet',
  full: `${MAX_PINS} pins at most`,
  refused: 'The relay did not take it. Try again in a moment.',
  unsigned: 'Not signed, so nothing changed',
} as const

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
  if (!me || st.busy) return
  if (!D.live()) { say(PIN_WORDS.local); return }
  useCodexPins.setState({ busy: id, said: null })
  try {
    const { event, trouble } = await D.readProfile(me)
    if (D.self() !== me) return
    if (trouble) { say(PIN_WORDS.unread); return }
    if (!event) { say(PIN_WORDS.noProfile); return }
    const content = parseContent(event.content)
    if (!content) { say(PIN_WORDS.unread); return }
    const was = pinsOf(content)
    const pinned = was.includes(id)
    if (!pinned && was.length >= MAX_PINS) { useCodexPins.setState({ pins: was, loaded: true }); say(PIN_WORDS.full); return }
    const next = pinned ? was.filter((p) => p !== id) : [...was, id]
    const template = profileTemplate(withPins(content, next), Math.floor(D.now() / 1000), event)
    let signed: NostrEvent
    try { signed = await D.sign(template) } catch { say(PIN_WORDS.unsigned); return }
    if (D.self() !== me) return
    const res = await D.publish(signed)
    if (!res.ok) { useCodexPins.setState({ pins: was, loaded: true }); say(PIN_WORDS.refused); return }
    useCodexPins.setState({ owner: me, pins: next, loaded: true })
  } catch {
    say(PIN_WORDS.unread)
  } finally {
    if (useCodexPins.getState().busy === id) useCodexPins.setState({ busy: null })
  }
}
