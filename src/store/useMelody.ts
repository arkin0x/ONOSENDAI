/**
 * useMelody.ts: the melody lock being played at, if any: OPEN on such a chest
 * or door puts its card away and brings the notes up (hud/melody/MelodyBar.tsx).
 *
 * What is played there stays there. Nothing in this file, the bar or the keys
 * sends an event, and the notes are not kept unless they open the lock.
 */

import { create } from 'zustand'
import type { MelodyAsk } from '../lib/melody/format'
import type { OpeningKey } from '../lib/chests'

export interface MelodyAt {
  /** The chest's or door's event id. */
  id: string
  name: string
  ask: MelodyAsk
  /** Yours: its melody can be heard again, and a melody that opens it is kept with its notes. */
  mine: boolean
  /** The key its lock is made with, of the region it stands in. */
  locationKey: () => Promise<Uint8Array>
  /** Whether you stand where it answers. Asked before every try. */
  here: () => boolean
  /** The time between its notes, ms, from inside what it seals, for the secret the melody made; null when it holds none. */
  rhythm?: (secretHex: string) => number[] | null
  /** A door's: its room's key, found with the secret the melody made, saved before the door opens. Rejects when it is not. */
  keep?: (secretHex: string) => Promise<void>
  /** Open it with the key the melody made. */
  open: (key: OpeningKey) => Promise<void>
  /** Its card, to come back to when the notes are put away unplayed. */
  back?: () => void
}

interface MelodyState {
  at: MelodyAt | null
  play: (at: MelodyAt) => void
  close: () => void
}

export const useMelody = create<MelodyState>((set) => ({
  at: null,
  play: (at) => set({ at }),
  close: () => set({ at: null }),
}))
