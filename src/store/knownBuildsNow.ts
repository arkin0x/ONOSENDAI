/**
 * knownBuildsNow.ts - the builds this player knows now (lib/blueprint/knownBuilds.ts), from their cards, mutes, follows
 * and identity, with every build their blueprints show (heldBuildsOf: never named), worked out again only when one of those changes. The list itself is the answer's identity: the smash
 * preview works itself out again when it changes (lib/blueprint/smashPreview.ts PreviewTracker `known`).
 */

import { cardBuildsOf, heldBuildsOf, knownBuildsOf, type KnownBuild } from '../lib/blueprint/knownBuilds'
import { useBlueprints } from './useBlueprints'
import { useMutes } from './useMutes'
import { useCyberspace } from './useCyberspace'
import { followsSnapshot } from './terrainShare'

let memo: { cards: unknown; muted: unknown; follows: unknown; me: string; list: KnownBuild[] } | null = null

/**
 * The known builds now, the same array until the cards, the mutes, the follows or the identity change. Called every
 * frame by the smash preview (scene/SmashPreview.tsx previewAim): it compares references only and allocates nothing
 * until one of them changes.
 */
export function knownNow(): KnownBuild[] {
  const cards = useBlueprints.getState().cards
  const muted = useMutes.getState().muted.pubkeys
  const me = useCyberspace.getState().identity.pubkey
  const follows = followsSnapshot()
  if (memo && memo.cards === cards && memo.muted === muted && memo.follows === follows && memo.me === me) return memo.list
  const list = [...knownBuildsOf(cards, muted, me, new Set(follows && follows.me === me ? follows.list : [])), ...heldBuildsOf(cards, muted), ...cardBuildsOf(cards)]
  memo = { cards, muted, follows, me, list }
  return list
}
