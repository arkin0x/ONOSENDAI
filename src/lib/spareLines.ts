/**
 * spareLines.ts - which moves go on when what the rows hold and what the spare key kept (lib/spareKey.ts) are not one
 * line: two tabs each signed from the same move. Pure: the store acts on the answer (store/useCyberspace.ts takeRows).
 *
 * The chain's rules decide it: two moves from one point that are both on the relays are a fork, and a fork ends the
 * chain (CYBERSPACE_V2.md §8.7.3). So a move that was handed to a relay decides, with or without its OK, because it may
 * have arrived.
 *
 * | What went out | Goes on |
 * |---|---|
 * | moves of one line | that line, however short or old |
 * | moves of two lines | neither: a fork |
 * | cannot be told, for a move off the line that would go on | nothing yet: the relays are asked |
 * | none | the rows; past their head the longest line, and of two as long the one begun first |
 */

import { actionLink, type NostrEvent } from './events'
import { lineFrom } from './spareKey'

/** What this device knows of a move: handed to a relay, never handed to one, cannot tell, or set aside for good. */
export type MoveState = 'sent' | 'unsent' | 'unknown' | 'aside'

export type LineChoice =
  /** `events` is the whole chain that goes on; `aside` is every move that is not in it. */
  | { kind: 'line'; events: NostrEvent[]; aside: NostrEvent[] }
  /** The relays are asked which of `ids` they hold, from the end of `shared` on. */
  | { kind: 'ask'; shared: NostrEvent[]; ids: string[] }
  /** `events` holds both sides. */
  | { kind: 'fork'; events: NostrEvent[]; aside: NostrEvent[] }

/** `chain` is one line from its spawn, `tail` every other move, each after the one it follows (readSpare). */
export function chooseLine(chain: readonly NostrEvent[], tail: readonly NostrEvent[], state: (id: string) => MoveState): LineChoice {
  // What was set aside never goes on, nor does what follows it.
  const cut = chain.findIndex((e) => state(e.id) === 'aside')
  const rows = cut < 0 ? chain.slice() : chain.slice(0, cut)
  const all = [...chain, ...tail]
  const place = new Map(rows.map((e, i) => [e.id, i]))
  const from = new Map<string, string>()
  const tree = new Map<string, NostrEvent>()
  for (const e of tail) {
    const prev = actionLink(e)?.previousId
    if (prev === undefined || state(e.id) === 'aside' || (!place.has(prev) && !tree.has(prev))) continue
    tree.set(e.id, e)
    from.set(e.id, prev)
  }
  /** The moves of the tail down to `id`, and where they leave the rows. */
  const pathTo = (id: string): { moves: NostrEvent[]; at: number } => {
    const moves: NostrEvent[] = []
    let at = id
    while (!place.has(at)) { moves.unshift(tree.get(at)!); at = from.get(at)! }
    return { moves, at: place.get(at)! }
  }
  const rest = (on: readonly NostrEvent[]): NostrEvent[] => { const ids = new Set(on.map((e) => e.id)); return all.filter((e) => !ids.has(e.id)) }

  let sentRow = -1
  for (let i = rows.length - 1; i >= 0 && sentRow < 0; i--) if (state(rows[i].id) === 'sent') sentRow = i
  const out = [...tree.values()].filter((e) => state(e.id) === 'sent')
  // Every line of the tail that went out, and where it leaves the rows.
  const paths = out.map((e) => ({ id: e.id, ...pathTo(e.id) }))
  const longest = paths.reduce<(typeof paths)[number] | null>((a, p) => (a === null || p.at + p.moves.length > a.at + a.moves.length ? p : a), null)
  const onLongest = new Set(longest?.moves.map((e) => e.id))
  if (longest && (longest.at < sentRow || paths.some((p) => !onLongest.has(p.id)))) {
    const both = new Set(paths.flatMap((p) => p.moves.map((e) => e.id)))
    const events = [...rows, ...[...tree.values()].filter((e) => both.has(e.id))]
    return { kind: 'fork', events, aside: rest(events) }
  }

  const base = longest ? [...rows.slice(0, longest.at + 1), ...longest.moves] : rows
  const events = base.length === 0 ? [] : [...base, ...lineFrom(base[base.length - 1].id, [...tree.values()].filter((e) => !onLongest.has(e.id))).line]
  const on = new Set(events.map((e) => e.id))
  const doubt = [...rows, ...tree.values()].filter((e) => !on.has(e.id) && state(e.id) === 'unknown')
  if (doubt.length > 0) {
    // They leave the line that would go on at the earliest of these.
    let at = longest ? longest.at : rows.length - 1
    for (const e of doubt) if (tree.has(e.id)) at = Math.min(at, pathTo(e.id).at)
    return { kind: 'ask', shared: rows.slice(0, at + 1), ids: doubt.map((e) => e.id) }
  }
  return { kind: 'line', events, aside: rest(events) }
}
