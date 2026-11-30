/**
 * prizeGuard.ts - what the prize picker says about an object. It guards
 * nothing: any workshop object, and any shard in ITEMS, may be a blueprint's
 * prize.
 *
 * The owner ruled on 2026-11-30 that the client gives no object special
 * protection. A client-side bar is DRM anyone can break, and his own pieces
 * should get nothing that others' do not. Once someone has an object's data,
 * they can do what they want with it; finding it in cyberspace is the moat,
 * and the prize is full autonomy. He expects to choose imported kit pieces as
 * prizes, often.
 *
 * Before that ruling this module barred kit pieces (a zip import with PUBLISH
 * off) by id and by shape fingerprint, left out anything never published
 * unless included by name, and barred objects carrying such pieces. All of it
 * is gone. The two lists it kept on the device (kvStore keys
 * 'onosendai:kit-pieces' and 'onosendai:prize-include') are left as they are
 * and no longer read.
 *
 * What remains is a note: an object never published under the identity on
 * screen says so when it is picked, since the prize is the only way it
 * leaves this device. That is the maker's intent, not a risk to warn about:
 * the prize is sealed into the record with the key only the finished build
 * gives (DECK-0010 §5, lib/blueprint/make.ts sealPrize), so only a finder
 * ever reads it. The pieces a prize places from your workshop go inside it
 * at SEAL (store/useShards.ts chestModelOf, as a chest carries them), so a
 * finder gets the whole object; a placed piece of yours that is neither
 * here nor published gets a note at SEAL (MISSING_NOTE), and SEAL goes ahead.
 */

import type { ShardModel } from 'sno-core/shards'
import type { Ledger } from '../published'

/** The note on a picked prize never published under the identity on screen, as its tile shows it: a line each, so the tile never grows. */
export const UNPUBLISHED_LINES = ['Unpublished.', 'Finders get a copy.'] as const

/** The same note as one sentence pair, for a screen reader and for tests. */
export const UNPUBLISHED_NOTE = UNPUBLISHED_LINES.join(' ')

/** At SEAL, when the prize places a piece of yours that is neither in the workshop nor published (store/useShards.ts prizeModelOf): it seals anyway. */
export const MISSING_NOTE = 'A piece is missing. Finders get the rest.'

/** Whether `shard` was published under `me` (the publish ledger, lib/published.ts). */
export function publishedByMe(shard: Pick<ShardModel, 'id'>, me: string, ledger: Ledger): boolean {
  return !!me && ledger[shard.id]?.pubkey === me
}
