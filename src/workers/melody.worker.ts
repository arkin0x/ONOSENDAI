/**
 * melody.worker.ts - makes a melody's key off the page (PBKDF2-SHA256,
 * 500,000 rounds, lib/melody/format.ts), so playing at a lock never stutters.
 * Holds no state and talks to nobody but the page.
 */

import { deriveMelodyKey } from '../lib/melody/format'

export interface MelodyRequest { id: number; password: Uint8Array; salt: Uint8Array; rounds?: number }
export type MelodyAnswer = { id: number; key: Uint8Array } | { id: number; error: string }

self.onmessage = async (event: MessageEvent<MelodyRequest>) => {
  const { id, password, salt, rounds } = event.data
  try {
    ;(self as unknown as Worker).postMessage({ id, key: await deriveMelodyKey(password, salt, rounds) } satisfies MelodyAnswer)
  } catch (e) {
    ;(self as unknown as Worker).postMessage({ id, error: String((e as Error)?.message ?? e) } satisfies MelodyAnswer)
  }
}
