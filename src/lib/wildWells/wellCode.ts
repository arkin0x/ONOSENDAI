/**
 * wellCode.ts - a short name for each well, four uppercase hex digits (coordinator, 2026-12-27: a name per wild well,
 * deterministic from its id, so a well you watch can be told apart from the ones round it).
 *
 * A wild well's code is the first two bytes of the SHA-256 of its id: every client works out the same code from the same
 * id, nothing is stored or published. A nearer copy (wildWells.ts recentred, "near:<id>@...") has its original's code,
 * as it has its original's look (scene/WildWells.tsx cragIdOf).
 *
 * A placed well's code is the first four hex digits of the id of the event that placed it: already a hash, so nothing
 * to work out.
 *
 * Four digits are 65,536 codes. The wild wells loaded round you at once are about 14 (19 for one place in 20, 24 at the
 * most in a sample of 400 places), so two of them share a code in about one place in 400. A code tells wells apart at a
 * glance; it is not an address, and nothing looks a well up by it.
 */

import { sha256 } from '@noble/hashes/sha2.js'

/** How many hex digits a code has. */
export const CODE_DIGITS = 4

const enc = new TextEncoder()
const NEAR = /^near:(.*)@[^@]*$/

/** A wild well's code: "3F9A". */
export function wildCode(id: string): string {
  const real = NEAR.exec(id)?.[1] ?? id
  const d = sha256(enc.encode(real))
  return ((d[0] << 8) | d[1]).toString(16).toUpperCase().padStart(CODE_DIGITS, '0')
}

/** A placed well's code, from the id of the event that placed it (64 hex digits): "1A2B". */
export function placedCode(eventId: string): string {
  return eventId.slice(0, CODE_DIGITS).toUpperCase().padEnd(CODE_DIGITS, '0')
}
