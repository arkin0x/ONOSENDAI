/**
 * knownBuildsNow.ts - the builds this player knows now (lib/blueprint/knownBuilds.ts), from their cards, mutes, follows
 * and identity, worked out again only when one of those changes. The list itself is the answer's identity: the smash
 * preview works itself out again when it changes (lib/blueprint/smashPreview.ts PreviewTracker `known`).
 */

import { knownBuildsOf, type KnownBuild } from '../lib/blueprint/knownBuilds'
import { useBlueprints } from './useBlueprints'
import { useMutes } from './useMutes'
import { useCyberspace } from './useCyberspace'
import { followsKnown } from './terrainShare'

let memo: { cards: unknown; muted: unknown; follows: string; me: string; list: KnownBuild[] } | null = null

/** The known builds now, the same array until the cards, the mutes, the follows or the identity change. */
export function knownNow(): KnownBuild[] {
  const cards = useBlueprints.getState().cards
  const muted = useMutes.getState().muted.pubkeys
  const me = useCyberspace.getState().identity.pubkey
  const follows = followsKnown(me)
  // Whom you follow is read fresh each time: compared by its members, not by the set.
  const seen = [...follows].sort().join(',')
  if (!memo || memo.cards !== cards || memo.muted !== muted || memo.follows !== seen || memo.me !== me) memo = { cards, muted, follows: seen, me, list: knownBuildsOf(cards, muted, me, follows) }
  return memo.list
}
