/**
 * slimEvent.ts - a chain action kept without its openings, once this device
 * has checked it and a relay holds it (2026-11-30).
 *
 * The owner's chain, 2026-11-30: about 20,000 moves, 140 MB of events, 88% of
 * it the `mp` tag (a v2 hop's sixteen openings, 8,192 hex characters). The whole
 * chain was held in the tab, in the event database and in every copy between
 * them, and the tab crashed while he walked. Nothing on this device reads an
 * old action's openings: they are what a verifier reads (spec 5.11), and a
 * move is proved from the head's id and coordinate alone. So an action that is
 * checked and on a relay keeps everything else, and its `mp` becomes a placeholder
 * of 64 hex characters, about a tenth of the bytes.
 *
 * | Rule | Why |
 * |---|---|
 * | the placeholder is the SHA-256 of the action with its `mp` emptied | it names itself: an action is slim exactly when its `mp` is that hash, and a damaged one is not slim, so it is checked in full and fails, as a damaged row's id does |
 * | only an `mp` whose form the placeholder keeps | a hop's `mp` must be lowercase hex (spec 8.4), so only a hex one is slimmed; a sidestep's and a ride's are only read as there; any other is kept whole, and the chain rules read every slim action as they read it whole |
 * | one `mp` tag, of exactly two entries, at least SLIM_MIN_CHARS long | a doubled tag breaks an action (spec 8.8), and is kept whole for the rules to say so |
 *
 * What a slim action can no longer do: hash to its id, so its signature cannot
 * be checked again, and be sent to a relay. Both are this module's callers'
 * rules: an action is slimmed only after its signature was checked and a relay
 * has it, a slim one is trusted only when it comes from this device's own
 * store (the NIP-01 flag's trust, lib/eventDb/chainRows.ts checkChainRows),
 * and it is never sent. Anyone can make a slim-shaped event, so nothing that
 * comes from a relay is ever taken as slim.
 */

import { sha256 } from '@noble/hashes/sha2.js'
import { bytesToHex, utf8ToBytes } from '@noble/hashes/utils.js'
import { getEventHash, verifiedSymbol } from 'nostr-tools/pure'
import type { NostrEvent } from './events'
import { knownPrefix } from './appendLineage'

/** An `mp` shorter than this is kept as it is: the placeholder would save nothing. */
export const SLIM_MIN_CHARS = 256

const ACTION_KIND = 3333
const HEX = /^[0-9a-f]+$/
const HEX_64 = /^[0-9a-f]{64}$/
/** A sidestep's three openings, colon-joined; an axis that did not move is empty. */
const SPLIT_HEX = /^[0-9a-f]*(?::[0-9a-f]*)+$/

/** The index of the action's one `mp` tag, or -1 when it has none or more than one. */
function mpAt(ev: Pick<NostrEvent, 'tags'>): number {
  let at = -1
  const tags = ev.tags
  for (let i = 0; i < tags.length; i++) {
    if (tags[i][0] !== 'mp') continue
    if (at >= 0) return -1
    at = i
  }
  return at
}

/** The placeholder for the `mp` at `at`: the hash of everything the event says, that tag emptied. */
function placeholderOf(ev: NostrEvent, at: number): string {
  const tags = ev.tags.map((t, i) => (i === at ? ['mp', ''] : t))
  return bytesToHex(sha256(utf8ToBytes(JSON.stringify([ev.id, ev.pubkey, ev.created_at, ev.kind, tags, ev.content, ev.sig]))))
}

/** Whether the placeholder reads, to every chain rule, as this `mp` does (the table above). */
function formKept(ev: NostrEvent, mp: string): boolean {
  if (HEX.test(mp)) return true
  // A hop's `mp` must be hex: one that is not breaks the hop, and must stay to break it.
  if (ev.tags.some((t) => t[0] === 'A' && t[1] === 'hop')) return false
  return SPLIT_HEX.test(mp)
}

/** Answers by event object: a signed event is never changed in place (lib/events.ts actionLink says the same). */
const slimMemo = new WeakMap<NostrEvent, NostrEvent>()
const isSlimMemo = new WeakMap<NostrEvent, boolean>()

/**
 * The action without its openings, or the action itself when it has none to
 * drop (not an action, no single long `mp`, a form the placeholder would change,
 * or slim already). Never checks a signature: the caller has, and a relay has
 * the whole action (above).
 */
export function slimOf(ev: NostrEvent): NostrEvent {
  if (ev.kind !== ACTION_KIND || !Array.isArray(ev.tags)) return ev
  const memo = slimMemo.get(ev)
  if (memo) return memo
  const at = mpAt(ev)
  const tag = at >= 0 ? ev.tags[at] : null
  if (!tag || tag.length !== 2 || typeof tag[1] !== 'string' || tag[1].length < SLIM_MIN_CHARS || !formKept(ev, tag[1])) {
    slimMemo.set(ev, ev)
    return ev
  }
  const tags = ev.tags.slice()
  tags[at] = ['mp', placeholderOf(ev, at)]
  const slim: NostrEvent = { id: ev.id, pubkey: ev.pubkey, created_at: ev.created_at, kind: ev.kind, tags, content: ev.content, sig: ev.sig }
  // A check this page made of the whole holds for its slim copy in this page,
  // as verifyEvent marks it: only in memory, never in anything stored or sent.
  if ((ev as unknown as Record<symbol, unknown>)[verifiedSymbol] === true) (slim as unknown as Record<symbol, boolean>)[verifiedSymbol] = true
  slimMemo.set(ev, slim)
  slimMemo.set(slim, slim)
  isSlimMemo.set(slim, true)
  return slim
}

/**
 * Whether slimOf(ev) is already known to be `ev` itself: slim already, or
 * nothing to drop. A WeakMap read, for a pass over a whole chain that skips
 * what is settled before asking anything costly about it (the diet, every
 * couple of seconds of a walk: owner's frame drops, 2026-12-03).
 */
export function slimSettled(ev: NostrEvent): boolean {
  return slimMemo.get(ev) === ev
}

/**
 * Whether this is a slim action whose bytes are as they were slimmed: its one
 * `mp` is the hash of the rest. A damaged one, or any ordinary event, is not.
 * Says nothing about its signature: only this device's own store may vouch for
 * that (above).
 */
export function isSlim(ev: NostrEvent): boolean {
  if (!ev || ev.kind !== ACTION_KIND || !Array.isArray(ev.tags)) return false
  const memo = isSlimMemo.get(ev)
  if (memo !== undefined) return memo
  const at = mpAt(ev)
  const tag = at >= 0 ? ev.tags[at] : null
  let slim = false
  if (tag && tag.length === 2 && typeof tag[1] === 'string' && HEX_64.test(tag[1])) {
    try { slim = placeholderOf(ev, at) === tag[1] } catch { slim = false }
  }
  isSlimMemo.set(ev, slim)
  return slim
}

/**
 * Settle `ev` when slimOf would hand it back as it is for want of a long `mp`
 * (slim already, or never long): what slimOf notes for it, without the rest of
 * slimOf. True when it is settled now. A load reads every action back as a
 * new object, none of them settled yet; the diet settles them with this a
 * slice at a time (store dietOnce), rather than in one pass inside its first.
 */
export function settleIfShort(ev: NostrEvent): boolean {
  const memo = slimMemo.get(ev)
  if (memo) return memo === ev
  if (ev.kind !== ACTION_KIND || !Array.isArray(ev.tags)) return false
  const at = mpAt(ev)
  const tag = at >= 0 ? ev.tags[at] : null
  if (tag && tag.length === 2 && typeof tag[1] === 'string' && tag[1].length >= SLIM_MIN_CHARS) return false
  slimMemo.set(ev, ev)
  return true
}

/** The last chain settledLead read, and how many of its first actions are settled. */
let lead: { events: WeakRef<readonly NostrEvent[]>; length: number; settled: number } | null = null

/**
 * How many of a chain's first actions are settled (slimSettled), counted
 * from where the last count of a chain it grew from stopped
 * (lib/appendLineage.ts). An action once settled stays so, so the count
 * only ever moves on. The diet passes over the whole chain every couple of
 * seconds of a walk; on a chain of thousands, all but the newest few are
 * settled, and this is where those passes start instead of at the spawn.
 */
export function settledLead(events: readonly NostrEvent[]): number {
  const before = lead?.events.deref()
  let n = before && lead!.length === before.length && knownPrefix(before, events) ? Math.min(lead!.settled, events.length) : 0
  while (n < events.length && slimSettled(events[n])) n++
  lead = { events: new WeakRef(events), length: events.length, settled: n }
  return n
}

/**
 * The chain with every action due slimmed, and the ids slimmed; the same array
 * when none is due. Due: a relay has it (`onRelay`), this page has checked it
 * (`checked`), and it is not among the newest `fullTail`, which stay whole for
 * whatever a fold, a take-back or the publisher may still do with them.
 */
export function slimmedChain(events: NostrEvent[], onRelay: (id: string) => boolean, checked: (e: NostrEvent) => boolean, fullTail: number): { events: NostrEvent[]; ids: string[] } {
  let out: NostrEvent[] | null = null
  const ids: string[] = []
  for (let i = settledLead(events); i < events.length - fullTail; i++) {
    const e = events[i]
    // Settled first: on a long chain all but the newest few are, and slimOf would hand them back unchanged anyway.
    if (slimSettled(e) || !onRelay(e.id) || !checked(e) || !soundId(e)) continue
    const slim = slimOf(e)
    if (slim === e) continue
    out ??= events.slice()
    out[i] = slim
    ids.push(e.id)
  }
  return { events: out ?? events, ids }
}

/** What still needs an action whole, by id: the publisher's re-sends to the canonical relay (lib/publisher.ts). */
const wholeWanted: Array<(id: string) => boolean> = []

/** Say that some part of this page may still send actions it names, so the diet leaves them whole. */
export function keepWholeWhile(wanted: (id: string) => boolean): void {
  wholeWanted.push(wanted)
}

/** Whether any part of this page may still send this action, so it stays whole (keepWholeWhile). */
export function wantedWhole(id: string): boolean {
  for (const w of wholeWanted) if (w(id)) return true
  return false
}

const sound = new WeakSet<NostrEvent>()

/**
 * Whether these very bytes hash to the event's id: an object verifyEvent (or a
 * worker's check, lib/verifiedSigs.ts checkedElsewhere) marked, or one hashed
 * here, once. A signature remembered by id and signature alone (a store's memo)
 * says nothing about another copy's bytes, and a compact copy keeps no way back
 * to them, so nothing is compacted on that alone (review of #1033, F2).
 */
export function soundId(e: NostrEvent): boolean {
  if ((e as unknown as Record<symbol, unknown>)[verifiedSymbol] === true || sound.has(e)) return true
  let ok = false
  try { ok = getEventHash(e) === e.id } catch { ok = false }
  if (ok) sound.add(e)
  return ok
}

/**
 * The page answers of a catch-up made compact as they land (review of #1033,
 * F7: the whole stretch was held whole until it was adopted, about 850 MB of
 * heap at its peak on a phone's 20,000 moves). Only `pubkey`'s actions in the
 * canonical relay's answers, which it holds by sending them, and only ones the
 * pool checked (marked); replaced in place, so the catch-up holds the compact
 * copies from here on. `keepWhole`: ids left whole (the newest of the stretch).
 * The caller asks the compaction switch first.
 */
export function compactAnswers(answers: Array<{ url: string; outcome: string; events: NostrEvent[] }>, pubkey: string, canonicalUrl: string, normalize: (url: string) => string, keepWhole: ReadonlySet<string> = new Set()): number {
  let n = 0
  for (const a of answers) {
    if (a.outcome !== 'answered') continue
    let url: string
    try { url = normalize(a.url) } catch { continue }
    if (url !== canonicalUrl) continue
    for (let i = 0; i < a.events.length; i++) {
      const e = a.events[i]
      if (e.pubkey !== pubkey || keepWhole.has(e.id) || (e as unknown as Record<symbol, unknown>)[verifiedSymbol] !== true) continue
      const slim = slimOf(e)
      if (slim !== e) { a.events[i] = slim; n++ }
    }
  }
  return n
}

/** About how many bytes an event's JSON takes: what the probes and the tests count. */
export function eventBytes(ev: NostrEvent): number {
  let n = 160 + ev.id.length + ev.pubkey.length + ev.sig.length + ev.content.length
  for (const t of ev.tags) for (const v of t) n += v.length + 3
  return n
}
