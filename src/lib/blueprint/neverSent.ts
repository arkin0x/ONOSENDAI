/**
 * neverSent.ts - blueprint records that stay on the device that sealed them, by lookup.
 *
 * A record (kind 33343) shows the blocks of its build to anyone who asks a relay. One listed here is refused at the one
 * door every event leaves by (lib/relay.ts), LIVE or not, however it came to be sent. So is any hidden recipe's (hiddenRecipes.ts).
 */

import { isHiddenLookup } from './hiddenRecipes'

const NEVER_SENT: ReadonlySet<string> = new Set([
  '06b068d717d87fb5185396abe77ea387c12c74641f1af7eb3aad045cd9f23293',
])

export const neverSent = (lookup: string | undefined): boolean => lookup !== undefined && (NEVER_SENT.has(lookup) || isHiddenLookup(lookup))
