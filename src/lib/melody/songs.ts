/**
 * songs.ts: the public songs a melody may be one of (kind 1853, Ditto and
 * Oota). Anyone can read them all, so a lock whose melody is a posted song is
 * known to whoever has them. The composer says so in one line.
 *
 * YOUR MELODY IS NEVER SENT. Every posted song is fetched by its kind alone,
 * the same request for everyone who picks MELODY, and compared here.
 */

import { melodyText, songMelody, SONG_KIND } from './format'
import { queryAny } from '../relay'

/** Where Ditto and Oota keep them. */
export const SONG_RELAYS: readonly string[] = ['wss://relay.ditto.pub', 'wss://relay.dreamith.to']
const LIMIT = 1000

let known: Promise<ReadonlySet<string>> | null = null

/** Every posted song's notes, fetched once a visit; empty when no relay answers, and then asked again next time. */
export function publicMelodies(): Promise<ReadonlySet<string>> {
  known ??= queryAny([...SONG_RELAYS], { kinds: [SONG_KIND], limit: LIMIT }).then((events) => {
    const out = new Set<string>()
    for (const ev of events) {
      const notes = songMelody(ev)
      if (notes) out.add(melodyText(notes))
    }
    if (out.size === 0) known = null
    return out
  }, () => { known = null; return new Set<string>() })
  return known
}

/** For tests. */
export function forgetPublicMelodies(): void { known = null }
