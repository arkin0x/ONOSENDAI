/**
 * namingPage.worker.ts - reads a builder key's naming walk's pages off the
 * main thread (lib/terrain/namingPage.ts): parses each relay's frames and
 * hands back only the actions that name or retire a key, whole, and of the
 * rest their id and created_at. Requests are answered in the order they come.
 */

import type { Filter } from 'nostr-tools/filter'
import type { NostrEvent } from '../lib/events'
import { thinFrames } from '../lib/terrain/namingPage'

export interface NamingPageRequest {
  seq: number
  /** Each relay's event frames, unparsed (lib/relay.ts queryAnyFrames). */
  frames: string[][]
  filter: Filter
  author: string
}

export interface NamingPageResponse {
  seq: number
  /** Each relay's events, thinned (namingPage.ts thinFrames), in the order asked. */
  events: NostrEvent[][]
}

self.onmessage = (message: MessageEvent<NamingPageRequest>): void => {
  const { seq, frames, filter, author } = message.data
  const reply: NamingPageResponse = { seq, events: frames.map((f) => thinFrames(f, [filter], author)) }
  self.postMessage(reply)
}
