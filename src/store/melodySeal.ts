/**
 * melodySeal.ts: making a lock that opens to a melody, for a chest or a door
 * of yours. The lock is made at its place (lib/melody/format.ts), and the
 * melody is kept on this device before the lock is handed back
 * (store/melodyKept.ts), so nothing sealed to it can go out first.
 *
 * PREVIEW ONLY, for now. The `melody` tag is not in the spec until the owner
 * has tried it and merged its text, so no production page writes one: this is
 * the one place a melody lock is made, and it refuses off a preview. Reading
 * one, keeping its tag and playing it open work everywhere.
 */

import { previewHost } from '../lib/blueprint/devGrant'
import type { MelodyAsk } from '../lib/melody/format'
import { newMelodyLock } from '../lib/melody/keyClient'
import { commitMelodies } from './melodyKept'

/** The notes of a melody and the time between them, as the maker played it. */
export interface Tune { notes: number[]; gaps: number[] }

let forced: boolean | null = null
/** For tests: whether a melody lock can be made; null asks the page again. */
export function forceMelodySealing(on: boolean | null): void { forced = on }

/** Whether this page may make a melody lock. */
export function melodySealing(): boolean {
  return forced ?? previewHost()
}

export const MELODY_NOT_YET = 'Melody locks are not open yet.'

/** A new lock for this tune at a place, kept on disk for `owner` already. */
export async function makeMelodyLock(tune: Tune, locationKey: Uint8Array, owner: string): Promise<MelodyAsk> {
  if (!melodySealing()) throw new Error(MELODY_NOT_YET)
  const made = await newMelodyLock(tune.notes, locationKey)
  await commitMelodies(owner, { [made.lock.pubkey]: { key: made.keyHex, salt: made.salt, notes: [...tune.notes], ...(tune.gaps.length === tune.notes.length - 1 ? { gaps: tune.gaps.map((g) => Math.round(g)) } : {}), at: Math.floor(Date.now() / 1000) } })
  return { count: tune.notes.length, salt: made.salt, lock: made.lock.pubkey }
}
