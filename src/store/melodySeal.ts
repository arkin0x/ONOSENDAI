/**
 * melodySeal.ts: making a lock that opens to a melody, for a chest or a door
 * of yours. The lock is made at its place (lib/melody/format.ts), and the
 * melody is kept on this device before the lock is handed back
 * (store/melodyKept.ts), so nothing sealed to it can go out first.
 *
 * LIVE since the owner tried it (2026-12-22): MELODY_RELAY_READY is the one
 * switch. This is the one place a melody lock is made.
 *
 * SWITCHED OFF, one is made on a preview alone and stays on its device: no bag
 * holding a melody lock of yours goes to a relay, LIVE or not
 * (store/useShards.ts melodyBags), nor the record of your melodies
 * (store/melodySync.ts). Reading one, keeping its tag and playing it open work
 * everywhere, on or off.
 */

import { previewHost } from '../lib/blueprint/devGrant'
import type { MelodyAsk } from '../lib/melody/format'
import { newMelodyLock } from '../lib/melody/keyClient'
import { commitMelodies } from './melodyKept'

/** The notes of a melody and the time between them, as the maker played it. */
export interface Tune { notes: number[]; gaps: number[] }

/** Whether melody locks are on: made on every page, and sent to the relays as any chest is. */
export const MELODY_RELAY_READY: boolean = true

let relayForced: boolean | null = null
/** For tests: whether melody locks are on; null is as shipped. */
export function forceMelodyRelay(on: boolean | null): void { relayForced = on }
export function melodyGoesOut(): boolean { return relayForced ?? MELODY_RELAY_READY }

// Said only while they are off.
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
  return forced ?? (melodyGoesOut() || previewHost())
}

export const MELODY_NOT_YET = 'Melody locks are not open yet.'

/** A new lock for this tune at a place, kept on disk for `owner` already. */
export async function makeMelodyLock(tune: Tune, locationKey: Uint8Array, owner: string): Promise<MelodyAsk> {
  if (!melodySealing()) throw new Error(MELODY_NOT_YET)
  const made = await newMelodyLock(tune.notes, locationKey)
  await commitMelodies(owner, { [made.lock.pubkey]: { key: made.keyHex, salt: made.salt, notes: [...tune.notes], ...(tune.gaps.length === tune.notes.length - 1 ? { gaps: tune.gaps.map((g) => Math.round(g)) } : {}), at: Math.floor(Date.now() / 1000) } })
  return { count: tune.notes.length, salt: made.salt, lock: made.lock.pubkey }
}
