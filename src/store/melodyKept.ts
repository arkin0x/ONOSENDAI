/**
 * melodyKept.ts: the melodies this identity keeps, by the lock each one opens,
 * so nobody can lock themselves out by forgetting a tune (plan of 2026-12-21).
 *
 * Two kinds. One you made (`own`): its notes and the rhythm you played them
 * in, for HEAR IT, and its key, for EDIT, ADD, MOVE and CONVERT. One you
 * played open on somebody else's chest: its key alone, so that chest is read
 * again after a reload like any other you opened. Neither opens another chest:
 * a key is made with its place and its lock's own salt.
 *
 * KEPT BEFORE ANYTHING GOES OUT. commitMelody resolves once the record is on
 * disk (lib/kvStore.ts kvUpdate, one IndexedDB transaction) and rejects, in
 * words, when it is not; whoever seals waits for it, as a door waits for its
 * secret (store/doorSecrets.ts).
 *
 * One record per identity, on this device. It goes to your other devices in a
 * private record sealed to you (store/melodySync.ts). Never in a chest.
 */

import { create } from 'zustand'
import { kvGet, kvUpdate } from '../lib/kvStore'
import { isMelody } from '../lib/melody/format'
import { lockOfHex } from '../lib/locks'
import type { OpeningKey } from '../lib/chests'
import { useCyberspace } from './useCyberspace'

export const MELODIES_PREFIX = 'onosendai:melodies:'

export interface KeptMelody {
  /** The melody key, 64 hex: what the lock is made from. */
  key: string
  /** The lock's own salt, 32 hex. */
  salt: string
  /** Made by you: its notes, and the time between them in ms, one fewer than the notes. */
  notes?: number[]
  gaps?: number[]
  /** When it was kept, unix seconds. */
  at: number
}

export const NOT_KEPT = 'This device could not save your melody, so nothing was sent. Free some space and try again.'
export const NOT_READ = 'This device could not read the melodies it keeps, so it left them as they are and nothing was sent.'

const HEX64 = /^[0-9a-f]{64}$/

/** One kept melody, as read: anything malformed is dropped. */
export function validMelody(lock: string, raw: unknown): KeptMelody | null {
  if (!HEX64.test(lock) || !raw || typeof raw !== 'object') return null
  const r = raw as Record<string, unknown>
  if (typeof r.key !== 'string' || !HEX64.test(r.key) || typeof r.salt !== 'string' || !/^[0-9a-f]{32}$/.test(r.salt)) return null
  const notes = Array.isArray(r.notes) && isMelody(r.notes as number[]) ? (r.notes as number[]) : undefined
  const gaps = notes && Array.isArray(r.gaps) && r.gaps.length === notes.length - 1 && r.gaps.every((g) => typeof g === 'number' && g >= 0 && g < 60_000) ? (r.gaps as number[]) : undefined
  return { key: r.key, salt: r.salt, at: typeof r.at === 'number' && r.at > 0 ? r.at : 0, ...(notes ? { notes } : {}), ...(gaps ? { gaps } : {}) }
}

export type Melodies = Record<string, KeptMelody>

/** The format this build reads and writes. Anything added to it takes the next number, so this build leaves that list alone. */
const VERSION = 1
export const melodiesText = (m: Melodies): string => JSON.stringify({ v: VERSION, m })

/** A list of melodies, or null when it cannot be read: then nobody may write over it. */
export function readMelodies(text: string): Melodies | null {
  try {
    const { v, m } = JSON.parse(text) as { v?: unknown; m?: unknown }
    if (v !== VERSION || !m || typeof m !== 'object' || Array.isArray(m)) return null
    return Object.fromEntries(Object.entries(m as Record<string, unknown>).flatMap(([lock, raw]) => { const one = validMelody(lock, raw); return one ? [[lock, one]] : [] }))
  } catch { return null }
}

/** Two copies as one. A lock's key and salt never change; the copy that knows the notes keeps them. */
export function mergeMelodies(a: Melodies, b: Melodies): Melodies {
  const out: Melodies = { ...a }
  for (const [lock, one] of Object.entries(b)) {
    const had = out[lock]
    out[lock] = had && (had.notes || !one.notes) ? had : one
  }
  return out
}

/** Moves with every change, so what shows a kept melody draws again. */
export const useMelodyKept = create<{ version: number }>(() => ({ version: 0 }))
const bump = (): void => { useMelodyKept.setState((s) => ({ version: s.version + 1 })) }
if (typeof window !== 'undefined' && typeof window.addEventListener === 'function') {
  window.addEventListener('storage', (e: StorageEvent) => { if (e.key?.startsWith(MELODIES_PREFIX)) bump() })
}

let read: { text: string | null; owner: string; melodies: Melodies } | null = null
export function melodiesOf(me: string): Melodies {
  const text = kvGet(MELODIES_PREFIX + me)
  if (!read || read.owner !== me || read.text !== text) read = { owner: me, text, melodies: (text && readMelodies(text)) || {} }
  return read.melodies
}

export function keptMelody(me: string, lock: string): KeptMelody | null {
  return melodiesOf(me)[lock] ?? null
}

/** Keep melodies, on disk, before anything that needs them goes out. Rejects with NOT_KEPT, or NOT_READ: a list that cannot be read is never replaced. */
export async function commitMelodies(me: string, more: Melodies): Promise<void> {
  if (Object.keys(more).length === 0) return
  let unread = false
  try {
    await kvUpdate(MELODIES_PREFIX + me, (stored) => {
      const had = stored ? readMelodies(stored) : {}
      unread = !had
      return had ? melodiesText(mergeMelodies(had, more)) : stored
    })
    const now = melodiesOf(me)
    if (unread || !Object.keys(more).every((lock) => now[lock])) throw new Error('not kept')
  } catch {
    throw new Error(unread ? NOT_READ : NOT_KEPT)
  }
  bump()
}

/** A kept melody as the opener takes a key. */
const openingKey = (lock: string, kept: KeptMelody): OpeningKey | undefined => {
  const made = lockOfHex(kept.key)
  return made && made.pubkey === lock ? { id: `melody:${lock}`, itemPubkey: lock, secretHex: made.secretHex } : undefined
}

export const isMelodyKey = (key: Pick<OpeningKey, 'id'>): boolean => key.id.startsWith('melody:')

/** The signed-in identity's kept key for a lock, if it has one. */
export function melodyKeyFor(lock: string): OpeningKey | undefined {
  const kept = keptMelody(useCyberspace.getState().identity.pubkey, lock)
  return kept ? openingKey(lock, kept) : undefined
}

/** Every melody key an identity keeps, for the bag's guard against carrying a chest's contents in the open. */
export function melodyKeys(me: string): OpeningKey[] {
  return Object.entries(melodiesOf(me)).flatMap(([lock, kept]) => openingKey(lock, kept) ?? [])
}
