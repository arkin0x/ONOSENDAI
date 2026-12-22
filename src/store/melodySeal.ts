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
 *
 * AND IT STAYS ON THE DEVICE. A preview talks to the real relays, and an app
 * from before melody locks would drop the tag the next time it signed such a
 * chest again, which shuts it for good. So until MELODY_RELAY_READY no bag
 * holding a melody lock of yours goes to a relay, LIVE or not
 * (store/useShards.ts melodyBags), nor the record of your melodies
 * (store/melodySync.ts).
 */

import { previewHost } from '../lib/blueprint/devGrant'
import type { MelodyAsk } from '../lib/melody/format'
import { newMelodyLock } from '../lib/melody/keyClient'
import { commitMelodies } from './melodyKept'

/** The notes of a melody and the time between them, as the maker played it. */
export interface Tune { notes: number[]; gaps: number[] }

/** Whether a melody lock may go to the relays: not until the app that keeps its tag has been live for a while, and the owner says so. */
export const MELODY_RELAY_READY: boolean = false

let relayForced: boolean | null = null
/** For tests: whether a melody lock may go to the relays; null is as shipped. */
export function forceMelodyRelay(on: boolean | null): void { relayForced = on }
export function melodyGoesOut(): boolean { return relayForced ?? MELODY_RELAY_READY }

/** What the composer and the bars say of a melody lock that stays on this device. */
export const MELODY_LOCAL_NOTE = 'Kept on this device until melody locks go live.'
/** Why a melody lock cannot join things that are on the relays. */
export const MELODY_LIVE_BAG = 'You have things here on the relays, and melody locks stay on this device until they go live. Leave it somewhere else.'
/** Why something on its way to the relays cannot join a melody lock. */
export const MELODY_KEEPS_BAG = 'Something here opens to a melody, and stays on this device until melody locks go live. Leave it somewhere else.'
/** Why a chest or door on the relays cannot take a melody. */
export const MELODY_NOT_ON_RELAYS = 'This is on the relays, and melody locks stay on this device until they go live.'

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
