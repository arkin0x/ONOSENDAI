/**
 * useRelayPlacement.ts - where a speakeasy's relay places you now
 * (lib/relayPlacement.ts), from the published part of your chain, and only
 * while LIVE: the relay judges the chain it holds. It is what decides which
 * speakeasies you are inside (hud/SpeakeasyChip.tsx): a frozen chain is
 * admitted where it froze, wherever its head has moved since, and a head
 * inside a region the relay stopped the chain short of is not.
 *
 * Read off the chain's stops as they are kept for the whole app
 * (lib/chainStop.ts relayPlacementOf), so it runs mounted all the time: a
 * move reads only the rows it appended, and the published part's length is
 * read off the kept backlog (lib/speakeasy.ts ownPublishedLength).
 *
 * Undefined while it cannot be said yet: a chain with version 1 hops waits for
 * the 5.13 list (lib/v1HopList), which this loads; the list is the app's one
 * copy, so a component mounted again has it on its first render. Null when
 * nothing is published or not LIVE.
 *
 * A fork the relays cannot see is not the relay's stop: a branch still held
 * or on its way never reached them. buildChain marks the fork from every
 * event this device has, so it counts only when two branches are published;
 * otherwise this says nothing (null), rather than place you on a guess.
 */

import { useEffect, useMemo } from 'react'
import { useCyberspace } from '../store/useCyberspace'
import { ownPublishedLength } from '../lib/speakeasy'
import { type RelayPlacement } from '../lib/relayPlacement'
import { ensureV1HopList, relayPlacementOf } from '../lib/chainStop'
import { useV1HopList } from './useChainStop'

export function useRelayPlacement(): RelayPlacement | null | undefined {
  // Each a stable value out of the store: the chain array (kept per events), a count and a flag.
  const actions = useCyberspace((s) => (s.live ? s.actions() : null))
  const n = useCyberspace((s) => (s.live ? ownPublishedLength(s.actions(), s.events, s.published) : 0))
  const unseenFork = useCyberspace((s) => {
    const fork = s.live ? s.actions()[0]?.fork : undefined
    return !!fork && fork.branchIds.filter((id) => s.published[id] === 'ok').length < 2
  })
  const list = useV1HopList()
  // The list is read inside relayPlacementOf; it is a dependency so its arrival places the chain again.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const placement = useMemo(() => (!actions || n === 0 || unseenFork ? null : relayPlacementOf(actions, n)), [actions, n, unseenFork, list])
  useEffect(() => { if (placement === undefined) ensureV1HopList() }, [placement])
  return placement
}
