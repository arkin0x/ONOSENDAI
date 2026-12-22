/**
 * canonicalHeld.ts - which of your chain's actions the canonical relay is known
 * to hold (review of #1033, M1).
 *
 * An action is kept compact (lib/slimEvent.ts) only on positive evidence that
 * the canonical relay has it whole. Any relay's OK marks an action published,
 * and that is not enough: the canonical relay is where every other device
 * looks, and an action it lacks is sent to it again (lib/publisher.ts), which
 * a compact action can never be.
 *
 * | Evidence | Where it is noted |
 * |---|---|
 * | the canonical relay said OK to a send, or a check found it there | lib/publisher.ts |
 * | the canonical relay sent the action in an answer (a catch-up, the self-check, a head check) | noteCanonicalAnswers, from lib/chains.ts and lib/selfSync.ts |
 * | a COUNT of the action's id at the canonical relay came back whole | auditCanonical |
 * | an earlier page noted it in the action's row (`seen`) | readChain's `canonical`, taken in by the store |
 *
 * What this page learns goes to the rows' `seen` (markSeen), so the next page
 * knows it too. Nothing here ever says the canonical relay lacks something:
 * no evidence only keeps an action whole.
 */

import { normalizeURL } from 'nostr-tools/utils'
import { DEFAULT_RELAY } from '../store/useRelays'
import type { RelayAnswer } from './relayOutcome'
import type { NostrEvent } from './events'
import { callEventDb } from './eventDb/client'

/** The canonical relay, as rows and answers name it. */
export const CANONICAL_URL = normalizeURL(DEFAULT_RELAY)

const held = new Set<string>()
/** Noted here and not yet written to the rows' `seen`, by author. */
const unwritten = new Map<string, Set<string>>()
let writeTimer: ReturnType<typeof setTimeout> | null = null
/** How long notes gather before they go to the rows. */
const WRITE_AFTER_MS = 5_000

/** Whether the canonical relay is known to hold this action whole. */
export function canonicalHolds(id: string): boolean {
  return held.has(id)
}

/** The canonical relay holds these: noted, and written to their rows soon (markSeen). */
export function noteCanonicalHolds(events: ReadonlyArray<Pick<NostrEvent, 'id' | 'pubkey'>>, write = true): void {
  for (const e of events) {
    // A chain this page never keeps in rows (WebKit on the old stores, the rows off by the deploy) is never compacted: nothing to note.
    if (writable(e.pubkey) === 'drop') continue
    if (held.has(e.id)) continue
    held.add(e.id)
    if (!write) continue
    let set = unwritten.get(e.pubkey)
    if (!set) { set = new Set(); unwritten.set(e.pubkey, set) }
    set.add(e.id)
  }
  if (write && unwritten.size > 0 && writeTimer === null) writeTimer = setTimeout(flushCanonicalNotes, WRITE_AFTER_MS)
}

/** Every action the canonical relay sent in these answers (it holds what it sends). */
export function noteCanonicalAnswers(answers: readonly RelayAnswer[]): void {
  for (const a of answers) {
    if (a.outcome !== 'answered' || a.events.length === 0) continue
    let url: string
    try { url = normalizeURL(a.url) } catch { continue }
    if (url === CANONICAL_URL) noteCanonicalHolds(a.events)
  }
}

/** How many flushes a note waits for its row (a catch-up not adopted yet) before it is let go; the commit marks a row it writes anyway. */
const NOTE_TRIES = 40
const tries = new Map<string, number>()

/**
 * Write what was noted to the rows. A note whose row is not there yet (a
 * catch-up's moves, before they are adopted) is kept and tried again, and the
 * commit that writes the row marks it too (lib/chainStore.ts commitFor):
 * dropped, it left compact rows with no mark (review of #1033, N1). Never rejects.
 */
export async function flushCanonicalNotes(): Promise<void> {
  if (writeTimer !== null) { clearTimeout(writeTimer); writeTimer = null }
  const batches = [...unwritten]
  unwritten.clear()
  for (const [pubkey, ids] of batches) {
    // The chain not in rows yet (a fresh device mid catch-up): nothing to mark,
    // and the commit writes each row's mark as it writes the row. Kept, not
    // counted as a try. A chain that never will be in rows on this page: let go.
    const can = writable(pubkey)
    if (can === 'drop') { for (const id of ids) tries.delete(id); continue }
    if (can === 'wait') { keepPending(pubkey, ids); continue }
    const all = [...ids]
    const missing = new Set<string>()
    for (let i = 0; i < all.length; i += MARK_CALL_IDS) {
      const part = all.slice(i, i + MARK_CALL_IDS)
      try {
        for (const id of (await callEventDb('markSeen', [pubkey, part, CANONICAL_URL], MARK_PATIENCE_MS)).missing) missing.add(id)
      } catch { for (const id of part) missing.add(id) }
    }
    const keep: string[] = []
    for (const id of all) {
      if (!missing.has(id)) { tries.delete(id); continue }
      const n = (tries.get(id) ?? 0) + 1
      if (n > NOTE_TRIES) { tries.delete(id); continue }
      tries.set(id, n)
      keep.push(id)
    }
    keepPending(pubkey, keep)
  }
  if (unwritten.size > 0 && writeTimer === null) writeTimer = setTimeout(flushCanonicalNotes, WRITE_AFTER_MS)
}

/** How many ids one markSeen call writes, and its patience: a long list never holds the worker in one call. */
const MARK_CALL_IDS = 1_000
const MARK_PATIENCE_MS = 30_000

function keepPending(pubkey: string, ids: Iterable<string>): void {
  let set = unwritten.get(pubkey)
  for (const id of ids) {
    if (!set) { set = new Set(); unwritten.set(pubkey, set) }
    set.add(id)
  }
}

/**
 * Whether `pubkey`'s rows can take marks on this page (set by the store:
 * setCanonicalWritable): `write`, in rows with a commit landed; `wait`, on its
 * way into rows; `drop`, never in rows on this page (WebKit on the old stores,
 * the rows off by the deploy), so nothing is noted or kept for it.
 */
export type CanonicalWritable = 'write' | 'wait' | 'drop'
let writable: (pubkey: string) => CanonicalWritable = () => 'write'

/** The store says when a chain's rows can take marks. */
export function setCanonicalWritable(test: (pubkey: string) => CanonicalWritable): void {
  writable = test
}

/** How many ids one COUNT asks about; a relay answers at most 500 to a filter. */
const AUDIT_BATCH = 250
/** The most COUNTs one audit sends: a batch the relay does not hold whole is split, down to one id, within it. */
const AUDIT_MAX_ASKS = 300
let auditing: Promise<number> | null = null
/** Ids the canonical relay was found to lack, and when each may be asked again: a diet does not ask about them every pass (review of #1033, F-a). */
const lacking = new Map<string, { at: number; wait: number }>()
const LACKING_FIRST_MS = 60_000
const LACKING_MAX_MS = 30 * 60_000
/** No answer to an audit: none is asked again before this. */
let auditQuietUntil = 0
const AUDIT_QUIET_MS = 60_000

/**
 * Ask the canonical relay, by COUNT, whether it holds these actions (an old
 * stretch whose evidence no row kept): a batch whose count comes back whole is
 * held, one that does not is split in two and asked again, down to one id,
 * within AUDIT_MAX_ASKS COUNTs.
 * One audit at a time per page; resolves to how many were found held. Never
 * rejects: no answer is no evidence.
 */
export function auditCanonical(pubkey: string, ids: string[], count?: (ids: string[]) => Promise<number | null>): Promise<number> {
  if (auditing) return auditing
  const ask = count ?? (async (batch: string[]): Promise<number | null> => {
    const { countRelay, CYBERSPACE_RELAY } = await import('./relay')
    return countRelay(CYBERSPACE_RELAY, { ids: batch, authors: [pubkey], kinds: [3333] }, 8_000)
  })
  const run = (async (): Promise<number> => {
    let found = 0
    const now = Date.now()
    if (now < auditQuietUntil) return 0
    const queue: string[][] = []
    const todo = ids.filter((id) => !held.has(id) && !(lacking.has(id) && now < lacking.get(id)!.at))
    for (let i = 0; i < todo.length; i += AUDIT_BATCH) queue.push(todo.slice(i, i + AUDIT_BATCH))
    let asks = 0
    while (queue.length > 0 && asks++ < AUDIT_MAX_ASKS) {
      const batch = queue.shift()!
      let n: number | null = null
      try { n = await ask(batch) } catch { n = null }
      if (n === null) { auditQuietUntil = Date.now() + AUDIT_QUIET_MS; return found }
      if (n === batch.length) {
        noteCanonicalHolds(batch.map((id) => ({ id, pubkey })))
        found += batch.length
        for (const id of batch) lacking.delete(id)
      } else if (batch.length > 1 && n > 0) {
        const half = Math.ceil(batch.length / 2)
        queue.unshift(batch.slice(0, half), batch.slice(half))
      } else {
        // None of the batch, or the one id: lacking, asked again later and later.
        for (const id of batch) {
          const wait = Math.min((lacking.get(id)?.wait ?? LACKING_FIRST_MS / 2) * 2, LACKING_MAX_MS)
          lacking.set(id, { at: Date.now() + wait, wait })
        }
      }
    }
    return found
  })()
  auditing = run.finally(() => { auditing = null })
  return auditing
}

/** For tests: how many notes wait to be written, and how many of them have been tried. */
export function pendingNotes(): { waiting: number; tried: number } {
  let waiting = 0
  for (const set of unwritten.values()) waiting += set.size
  return { waiting, tried: tries.size }
}

/** For tests. */
export function resetCanonicalHeld(): void {
  writable = () => 'write'
  held.clear()
  unwritten.clear()
  tries.clear()
  lacking.clear()
  auditQuietUntil = 0
  if (writeTimer !== null) { clearTimeout(writeTimer); writeTimer = null }
  auditing = null
}
