/**
 * paidHead.ts - whether the move a paid HOSAKA job was bought from has lost its place for good (2026-12-24).
 *
 * A job's proof is bound to the move it was bought from (DECK-0001 §5.3). A tab that stands somewhere else says nothing
 * about that move: another tab may hold it, a reload may have the relays' answer still to come, and a chain that may
 * have forked can still go on from it. So a paid record goes only when one of these is known:
 *
 * | What a relay has | Why it is lost |
 * |---|---|
 * | the move that follows it | your chain went on |
 * | a newer spawn than its chain's | that chain ended |
 * | another move from the same place, or from one before it on its line | sent now it would fork the chain, and if a relay has it too the chain has forked: nothing goes on from it either way |
 *
 * Anything else, a relay's silence above all, proves nothing, and the record waits. "One before it" is a move no relay
 * had yet when the job was bought: those go together with it. Pure: what the relays have is handed in.
 */

import { actionLink, newestSpawn, type NostrEvent } from './events'

/** Where a job was bought, kept with its record, so a tab that never saw the move can judge it. */
export interface BoughtAt {
  /** Its chain's spawn. */
  genesisId: string
  /** The move's own created_at. */
  at: number
  /** The move, then each one before it that no relay had yet, and last the one those follow. */
  line: string[]
}

/** More moves than this without a relay's answer are not listed: such a record waits. */
const LINE_MAX = 200

export function boughtAt(events: readonly NostrEvent[], head: string, onRelay: (id: string) => boolean): BoughtAt | undefined {
  const byId = new Map(events.map((e) => [e.id, e]))
  const move = byId.get(head)
  if (!move) return undefined
  const line = [head]
  for (let e: NostrEvent | undefined = move; e && line.length <= LINE_MAX; e = byId.get(line[line.length - 1])) {
    if (e.id !== head && onRelay(e.id)) break
    const previous = actionLink(e)?.previousId
    if (previous === undefined) break
    line.push(previous)
  }
  return { genesisId: actionLink(move)?.genesisId ?? move.id, at: move.created_at, line }
}

export function headLost(pubkey: string, head: string, bought: BoughtAt | undefined, events: readonly NostrEvent[], onRelay: (id: string) => boolean): boolean {
  const line = bought?.line ?? [head]
  return events.some((e) => {
    if (e.pubkey !== pubkey) return false
    const previous = actionLink(e)?.previousId
    if (previous === undefined) return bought !== undefined && e.id !== bought.genesisId && e.created_at > bought.at && newestSpawn([e], pubkey) !== null && onRelay(e.id)
    const at = line.indexOf(previous)
    // The move after it, or after one of its line, that is not the line's own next one.
    return at >= 0 && (at === 0 || e.id !== line[at - 1]) && onRelay(e.id)
  })
}

/** A record's own copy, read back from the device. */
export function readBoughtAt(r: unknown): BoughtAt | undefined {
  const b = r as Partial<BoughtAt> | null | undefined
  if (!b || typeof b.genesisId !== 'string' || typeof b.at !== 'number' || !Array.isArray(b.line)) return undefined
  if (b.line.length === 0 || !b.line.every((id) => typeof id === 'string')) return undefined
  return { genesisId: b.genesisId, at: b.at, line: b.line }
}
