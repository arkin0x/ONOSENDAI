/**
 * paidHead.ts - whether the move a paid HOSAKA job was bought from has lost its place for good (2026-12-24).
 *
 * A job's proof is bound to the move it was bought from (DECK-0001 §5.3). A tab that stands somewhere else says nothing
 * about that move: another tab may hold it, a reload may have the relays' answer still to come, and a chain that may
 * have forked can still go on from it. So a paid record goes only when one of these is known:
 *
 * | What a relay has | Verdict |
 * |---|---|
 * | the move that follows it | lost: your chain went on |
 * | a newer spawn than its chain's | lost: that chain ended |
 * | another move from the same place, and this one too | lost: the chain forked there, and nothing goes on from it |
 * | another move from the same place, and none of them has this one | lost, once every relay has said so (lib/relayLacks.ts) and this device will not send it any more |
 * | anything else | open: the record waits |
 *
 * "This one" is the move itself or one before it that no relay had when the job was bought: all of those go together.
 * Pure: who asks the relays, and what they have, is handed in.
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

/** 'open', 'lost', or the moves no relay may have for it to be lost: the one another move took the place of last. */
export type HeadFate = 'open' | 'lost' | { ask: string[] }

export function headFate(pubkey: string, head: string, bought: BoughtAt | undefined, events: readonly NostrEvent[], onRelay: (id: string) => boolean): HeadFate {
  const line = bought?.line ?? [head]
  /** Per move of the line, whether a relay has another one from the same place. */
  const taken = new Set<number>()
  const spawns: NostrEvent[] = []
  for (const e of events) {
    if (e.pubkey !== pubkey) continue
    const previous = actionLink(e)?.previousId
    if (previous === undefined) { if (bought && e.id !== bought.genesisId && e.created_at > bought.at) spawns.push(e); continue }
    if (previous === head) { if (onRelay(e.id)) return 'lost'; continue }
    const at = line.indexOf(previous) - 1
    if (at >= 0 && e.id !== line[at] && onRelay(e.id)) taken.add(at)
  }
  if (spawns.some((e) => newestSpawn([e], pubkey) !== null && onRelay(e.id))) return 'lost'
  if (taken.size === 0) return 'open'
  for (const at of taken) if (onRelay(line[at])) return 'lost'
  // The oldest place taken says the most: all after it goes with it, and fewest relays can have had it.
  return { ask: line.slice(0, Math.min(...taken) + 1) }
}

/** A record's own copy, read back from the device. */
export function readBoughtAt(r: unknown): BoughtAt | undefined {
  const b = r as Partial<BoughtAt> | null | undefined
  if (!b || typeof b.genesisId !== 'string' || typeof b.at !== 'number' || !Array.isArray(b.line)) return undefined
  if (b.line.length === 0 || !b.line.every((id) => typeof id === 'string')) return undefined
  return { genesisId: b.genesisId, at: b.at, line: b.line }
}
