/**
 * format.ts: a melody lock, as bytes and as a tag (DECK-0004 §3.8.7, draft;
 * plan of 2026-12-21).
 *
 * A melody is 3 to 16 notes, in order, each a MIDI note number from 72 (C5)
 * to 96 (C7): the notes of the Voidsiren it is played on. A kind 1853 song
 * goes a note lower, so one with that note is no melody. Only which notes, in which order. Rhythm, tempo and sound are never
 * part of it, and two notes an octave apart are two different notes.
 *
 *   melody_key = PBKDF2-HMAC-SHA256(
 *     password = the notes, one byte each,
 *     salt     = "cyberspace:melody:1" || location_key || tag salt,
 *     rounds   = 500,000, output 32 bytes )
 *   lock       = lib/locks.ts lockOf(melody_key), as for a region key
 *
 * The location key is that of the region holding the chest's `C`, at the
 * height of the bag that holds the chest; in a room bag, the region's, never
 * the room's key. So the same melody opens nothing anywhere else.
 *
 * The tag, `["melody", "1", "<count>", "<salt>"]`, says what a reader needs to
 * try one: how many notes, and the lock's own salt. Never a note.
 *
 * Pure: if the spec's final text differs, this file is the one to change.
 */

import { bytesToHex, hexToBytes } from '../events'
import { lockOf, type Lock } from '../locks'

/** The tag of a lock that opens to a melody. It holds the salt the lock was made with, so without it nobody can open that lock again. */
export const MELODY_TAG = 'melody'
/** The label a melody lock carries in a draft, and the `requires` line it suggests. */
export const MELODY_REQUIRES = 'a melody'
export const MIN_NOTES = 3
export const MAX_NOTES = 16
/** C5 and C7, the Voidsiren's own (lib/voidsiren/notes.ts). */
export const LOWEST = 72
export const HIGHEST = 96
export const MELODY_VERSION = '1'
export const MELODY_DOMAIN = 'cyberspace:melody:1'
export const MELODY_ROUNDS = 500_000
const SALT_BYTES = 16

/** What a chest's `melody` tag says, and the lock it was read beside: under any other lock it means nothing. */
export interface MelodyAsk { count: number; salt: string; lock: string }

/** A song's kind (Ditto, Oota). */
export const SONG_KIND = 1853

export const isNote = (n: unknown): n is number => typeof n === 'number' && Number.isInteger(n) && n >= LOWEST && n <= HIGHEST

/** Whether these notes can be a lock's melody. */
export function isMelody(notes: readonly number[]): boolean {
  return notes.length >= MIN_NOTES && notes.length <= MAX_NOTES && notes.every(isNote)
}

/** Whether a lock's key can be made of them: the notes of a melody, and the one below, which locks made before had. */
export function makesKey(notes: readonly unknown[]): notes is number[] {
  return notes.length >= MIN_NOTES && notes.length <= MAX_NOTES && notes.every((n) => n === LOWEST - 1 || isNote(n))
}

/** What a chest's tags ask for: exactly one well-formed `melody` tag of the version known here, else null. */
export function melodyAskOf(tags: readonly unknown[], lock: string): MelodyAsk | null {
  const found = tags.filter((t): t is unknown[] => Array.isArray(t) && t[0] === MELODY_TAG)
  if (found.length !== 1) return null
  const [, version, count, salt] = found[0]
  if (version !== MELODY_VERSION || typeof count !== 'string' || !/^(?:[3-9]|1[0-6])$/.test(count)) return null
  if (typeof salt !== 'string' || !/^[0-9a-f]{32}$/.test(salt)) return null
  return { count: Number(count), salt, lock }
}

export function melodyTag(ask: Pick<MelodyAsk, 'count' | 'salt'>): string[] {
  return [MELODY_TAG, MELODY_VERSION, String(ask.count), ask.salt]
}

/** 16 fresh random bytes, as hex: one for every lock made. */
export function newMelodySalt(): string {
  return bytesToHex(crypto.getRandomValues(new Uint8Array(SALT_BYTES)))
}

/** What the slow derivation is given. */
export function melodyInputs(notes: readonly number[], locationKey: Uint8Array, saltHex: string): { password: Uint8Array; salt: Uint8Array } {
  if (!makesKey(notes)) throw new Error('A melody is 3 to 16 notes, from C5 to C7.')
  const own = hexToBytes(saltHex)
  if (locationKey.length !== 32 || own.length !== SALT_BYTES) throw new Error('A melody lock needs a 32-byte location key and a 16-byte salt.')
  const domain = new TextEncoder().encode(MELODY_DOMAIN)
  const salt = new Uint8Array(domain.length + 32 + SALT_BYTES)
  salt.set(domain, 0)
  salt.set(locationKey, domain.length)
  salt.set(own, domain.length + 32)
  return { password: Uint8Array.from(notes), salt }
}

/** The melody key. Slow on purpose: keyClient.ts runs it off the page. */
export async function deriveMelodyKey(password: Uint8Array, salt: Uint8Array, rounds: number = MELODY_ROUNDS): Promise<Uint8Array> {
  const subtle = globalThis.crypto.subtle
  const base = await subtle.importKey('raw', new Uint8Array(password), 'PBKDF2', false, ['deriveBits'])
  return new Uint8Array(await subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt: new Uint8Array(salt), iterations: rounds }, base, 256))
}

/** The lock of a melody key; null (about one in 2^128) means draw another salt. */
export function melodyLockOf(key: Uint8Array): Lock | null {
  return lockOf(key)
}

/** The melody of a kind 1853 song: the pitch of each `note` tag, in order; null when it is not a valid one. */
export function songMelody(ev: { kind: number; tags: readonly (readonly string[])[] }): number[] | null {
  if (ev.kind !== SONG_KIND || !Array.isArray(ev.tags)) return null
  const notes = ev.tags.filter((t) => t[0] === 'note').map((t) => (/^\d{2}$/.test(t[1] ?? '') ? Number(t[1]) : NaN))
  return isMelody(notes) ? notes : null
}

/** The beat lengths a song's note may have, and its speed when it says none (kind 1853). */
const SONG_BEATS: ReadonlySet<number> = new Set([0.5, 1, 1.5, 2, 3, 4])
const SONG_BPM = 100

/** A song's own rhythm, ms from each note to the next: heard when it is played back, never part of the lock. */
export function songGaps(ev: { tags: readonly (readonly string[])[] }): number[] {
  const said = Number(ev.tags.find((t) => t[0] === 'bpm')?.[1] || NaN)
  const bpm = Number.isFinite(said) ? Math.min(220, Math.max(40, said)) : SONG_BPM
  const beats = ev.tags.filter((t) => t[0] === 'note').map((t) => (SONG_BEATS.has(Number(t[2])) ? Number(t[2]) : 1))
  return beats.slice(0, -1).map((b) => Math.round((b * 60_000) / bpm))
}

/** One melody as a string, to compare on this device alone. */
export const melodyText = (notes: readonly number[]): string => notes.join(' ')
