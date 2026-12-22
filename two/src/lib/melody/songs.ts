/**
 * songs.ts: the public songs of Ditto and Oota (kind 1853). A lock can take
 * one as its melody, by the song's link, and a tune played by hand may turn
 * out to be one. Anyone can read them all, so either way the composer says so
 * in one line.
 *
 * YOUR MELODY IS NEVER SENT, NOR WHICH SONG YOU CHOSE. Every posted song is
 * fetched by its kind alone, the same request for everyone who picks MELODY,
 * and a link is looked up among them here. A relay is never asked for one song.
 */

import { nip19 } from 'nostr-tools'
import { melodyText, songGaps, songMelody, SONG_KIND } from './format'
import { queryAny } from '../relay'

/** Where Ditto and Oota keep them. */
export const SONG_RELAYS: readonly string[] = ['wss://relay.ditto.pub', 'wss://relay.dreamith.to']
const LIMIT = 1000

export interface Song {
  notes: number[]
  /** Its own rhythm, for hearing it. */
  gaps: number[]
}

let known: Promise<ReadonlyMap<string, Song>> | null = null

/** Every posted song by its id, fetched once a visit; empty when no relay answers, and then asked again next time. */
export function publicSongs(): Promise<ReadonlyMap<string, Song>> {
  known ??= queryAny([...SONG_RELAYS], { kinds: [SONG_KIND], limit: LIMIT }).then((events) => {
    const out = new Map<string, Song>()
    for (const ev of events) {
      const notes = songMelody(ev)
      if (notes) out.set(ev.id, { notes, gaps: songGaps(ev) })
    }
    if (out.size === 0) known = null
    return out
  }, () => { known = null; return new Map<string, Song>() })
  return known
}

/** Their notes, to compare a tune with. */
export const melodiesOf = (songs: ReadonlyMap<string, Song>): ReadonlySet<string> => new Set([...songs.values()].map((s) => melodyText(s.notes)))

/** The event a pasted link names: a nevent or a note, in any page's address or alone. */
export function songIdIn(text: string): string | null {
  for (const [bech] of text.toLowerCase().matchAll(/(?:nevent|note)1[02-9ac-hj-np-z]+/g)) {
    try {
      const d = nip19.decode(bech)
      if (d.type === 'nevent') return d.data.id
      if (d.type === 'note') return d.data
    } catch { /* cut short, or not one */ }
  }
  return null
}

/** For tests. */
export function forgetPublicSongs(): void { known = null }
