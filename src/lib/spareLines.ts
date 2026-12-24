/**
 * spareLines.ts - which moves go on when what the rows hold and what the spare key kept (lib/spareKey.ts) are not one
 * line: two tabs each signed from the same move. Pure: the store acts on the answer (store/useCyberspace.ts takeRows).
 *
 * The chain's rules decide it: two moves from one point that are both on the relays are a fork, and a fork ends the
 * chain (CYBERSPACE_V2.md §8.7.3), which only a respawn answers. So it is called one only when a relay is known to have
 * both. A move that was handed over with no OK may have arrived or not: its line goes on over one that was never sent,
 * and otherwise the relays are asked, for as long as it takes. Waiting can be undone.
 *
 * | One line has a move that is | The other line has one that is | Goes on |
 * |---|---|---|
 * | confirmed | confirmed | neither: a fork |
 * | confirmed | handed or unknown | nothing yet: the relays are asked |
 * | handed | handed or unknown | nothing yet: the relays are asked |
 * | confirmed, handed or refused | less than that | the first line, however short or old |
 * | refused, or never sent | the same | the rows; past their head the longest line, and of two as long the one begun first |
 */

import { actionLink, type NostrEvent } from './events'
import { lineFrom } from './spareKey'

/**
 * What this device knows of a move. `confirmed`: a relay has it. `handed`: handed to one, no OK heard. `refused`: handed,
 * and the relays, asked since, do not have it. `unknown`: nothing says whether it went out. `aside`: for good, unless a
 * relay turns out to have it.
 */
export type MoveState = 'confirmed' | 'handed' | 'refused' | 'unsent' | 'unknown' | 'aside'

export type LineChoice =
  /** `events` is the whole chain that goes on; `aside` is every move that is not in it. */
  | { kind: 'line'; events: NostrEvent[]; aside: NostrEvent[] }
  /** The relays are asked which of `moves` they hold, from the end of `shared` on. */
  | { kind: 'ask'; shared: NostrEvent[]; moves: NostrEvent[] }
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

  /** The one line through every move `known` picks, or that there are two. */
  const lineOfAll = (known: (s: MoveState) => boolean): { to: { at: number; moves: NostrEvent[] } | null; two: boolean; paths: NostrEvent[][] } => {
    let lastRow = -1
    for (let i = rows.length - 1; i >= 0 && lastRow < 0; i--) if (known(state(rows[i].id))) lastRow = i
    const paths = [...tree.values()].filter((e) => known(state(e.id))).map((e) => ({ id: e.id, ...pathTo(e.id) }))
    const to = paths.reduce<(typeof paths)[number] | null>((a, p) => (a === null || p.at + p.moves.length > a.at + a.moves.length ? p : a), null)
    const on = new Set(to?.moves.map((e) => e.id))
    return { to, two: to !== null && (to.at < lastRow || paths.some((p) => !on.has(p.id))), paths: paths.map((p) => p.moves) }
  }
  const confirmed = lineOfAll((s) => s === 'confirmed')
  if (confirmed.two) {
    const both = new Set(confirmed.paths.flatMap((moves) => moves.map((e) => e.id)))
    const events = [...rows, ...[...tree.values()].filter((e) => both.has(e.id))]
    return { kind: 'fork', events, aside: rest(events) }
  }
  // A move that was handed over carries its line, and one the relays say they lack does too, a little less: they may be
  // wrong. On two lines alike it carries neither: then the relays are asked, below, or have been.
  const over = [lineOfAll((s) => s === 'confirmed' || s === 'handed' || s === 'refused'), lineOfAll((s) => s === 'confirmed' || s === 'handed'), confirmed]
  const { to } = over.find((l) => !l.two)!

  const base = to ? [...rows.slice(0, to.at + 1), ...to.moves] : rows
  const onBase = new Set(to?.moves.map((e) => e.id))
  const events = base.length === 0 ? [] : [...base, ...lineFrom(base[base.length - 1].id, [...tree.values()].filter((e) => !onBase.has(e.id))).line]
  const on = new Set(events.map((e) => e.id))
  const open = (e: NostrEvent): boolean => { const s = state(e.id); return s === 'unknown' || s === 'handed' }
  const doubt = [...rows, ...tree.values()].filter((e) => !on.has(e.id) && open(e))
  if (doubt.length > 0) {
    // They leave the line that would go on at the earliest of these. Every move after it is asked about, on both sides.
    let at = to ? to.at : rows.length - 1
    for (const e of doubt) if (tree.has(e.id)) at = Math.min(at, pathTo(e.id).at)
    return { kind: 'ask', shared: rows.slice(0, at + 1), moves: [...rows.slice(at + 1), ...tree.values()].filter(open) }
  }
  return { kind: 'line', events, aside: rest(events) }
}
