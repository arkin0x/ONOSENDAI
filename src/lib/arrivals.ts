/**
 * arrivals.ts: how much a question to the relays may bring back.
 *
 * A bag's references are asked for by name, and how large each one is is
 * known only once it is here. One of these goes with the questions of one
 * reading (lib/hidden.ts fetchOnce, lib/references.ts, lib/relay.ts askOne):
 * it counts each event as it lands, once however many relays send it, and
 * past its limit every question that carries it is closed at once.
 */

import type { NostrEvent } from './events'

export class Arrivals {
  private readonly over = new AbortController()
  private readonly seen = new Set<string>()
  private left: number

  constructor(chars: number) { this.left = chars }

  /** Closes the questions that carry this. */
  get signal(): AbortSignal { return this.over.signal }
  /** Whether they were closed: a missing event may only have been cut off. */
  get spent(): boolean { return this.over.signal.aborted }

  /** One event landed. */
  count(ev: Pick<NostrEvent, 'id' | 'content' | 'tags'>): void {
    if (this.spent || this.seen.has(ev.id)) return
    this.seen.add(ev.id)
    this.left -= ev.content.length
    for (const t of ev.tags) for (const v of t) this.left -= v.length
    if (this.left < 0) this.end()
  }

  /** No more is wanted. */
  end(): void { if (!this.spent) this.over.abort() }
}
