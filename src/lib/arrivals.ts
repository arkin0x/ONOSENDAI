/**
 * arrivals.ts: how much a question to the relays may bring back.
 *
 * A bag's references are asked for by name, and how large each one is is
 * known only once it is here. One of these goes with the questions of one
 * reading (lib/hidden.ts fetchOnce, lib/references.ts, lib/relay.ts askOne):
 * it counts each event as it lands, once however many relays send it, and an
 * object with an address once however many versions of it they hold, at its
 * largest. Past its limit every question that carries it is closed at once.
 */

import type { NostrEvent } from './events'

export class Arrivals {
  private readonly over = new AbortController()
  /** What each is counted at. */
  private readonly sizes = new Map<string, number>()
  /** How much landed, as counted. */
  landed = 0

  constructor(private readonly chars: number) {}

  /** Closes the questions that carry this. */
  get signal(): AbortSignal { return this.over.signal }
  /** Whether they were closed: a missing event may only have been cut off. */
  get spent(): boolean { return this.over.signal.aborted }

  /** One event landed. */
  count(ev: Pick<NostrEvent, 'id' | 'kind' | 'pubkey' | 'content' | 'tags'>): void {
    if (this.spent) return
    const name = ev.kind >= 30000 && ev.kind < 40000 ? `${ev.kind}:${ev.pubkey}:${ev.tags.find((t) => t[0] === 'd')?.[1] ?? ''}` : ev.id
    let size = ev.content.length
    for (const t of ev.tags) for (const v of t) size += v.length
    const was = this.sizes.get(name) ?? 0
    if (size <= was) return
    this.sizes.set(name, size)
    this.landed += size - was
    if (this.landed > this.chars) this.end()
  }

  /** No more is wanted. */
  end(): void { if (!this.spent) this.over.abort() }
}
