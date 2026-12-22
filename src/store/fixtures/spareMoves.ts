/**
 * spareMoves.ts - for tests: every move the spare key holds for an identity, read straight from localStorage, whichever
 * tab wrote it and in either shape (lib/spareKey.ts).
 */

import type { NostrEvent } from '../../lib/events'

export function spareMoves(pubkey: string): NostrEvent[] {
  const out: NostrEvent[] = []
  for (let i = 0; i < localStorage.length; i++) {
    const key = localStorage.key(i)
    if (key === `onosendai:chain-unsaved:${pubkey}` || key?.startsWith(`onosendai:chain-unsaved:${pubkey}:`)) out.push(...JSON.parse(localStorage.getItem(key) ?? '[]') as NostrEvent[])
  }
  return out
}
