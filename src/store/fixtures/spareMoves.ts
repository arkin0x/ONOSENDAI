/**
 * spareMoves.ts - for tests: every move the spare key holds for an identity, read straight from localStorage, whichever
 * tab wrote it and in every shape (lib/spareKey.ts).
 */

import type { NostrEvent } from '../../lib/events'

export function spareMoves(pubkey: string): NostrEvent[] {
  const out: NostrEvent[] = []
  for (let i = 0; i < localStorage.length; i++) {
    const key = localStorage.key(i)
    if (key !== `onosendai:chain-unsaved:${pubkey}` && !key?.startsWith(`onosendai:chain-unsaved:${pubkey}:`)) continue
    if (key.startsWith(`onosendai:chain-unsaved:${pubkey}:sent.`)) continue
    const parsed = JSON.parse(localStorage.getItem(key) ?? '[]') as NostrEvent[] | { moves?: NostrEvent[] } | number
    out.push(...(Array.isArray(parsed) ? parsed : (parsed as { moves?: NostrEvent[] }).moves ?? []))
  }
  return out
}

let made = 0
/** A record as a page that is gone left it (lib/spareKey.ts): `sent` 1 when it was handed to a relay, 4 when one has it. */
export function spareRecord(pubkey: string, moves: NostrEvent[], sent: 0 | 1 | 2 | 3 | 4): void {
  localStorage.setItem(`onosendai:chain-unsaved:${pubkey}:gone.${++made}`, JSON.stringify({ sent, moves }))
}
