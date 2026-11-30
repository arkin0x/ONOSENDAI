/**
 * portalDraft.ts - where the portal being placed leads (the deploy bar's
 * PORTAL row; DECK-0003 §3.6).
 *
 * A shard whose build holds a portal surface (the workshop's PORTAL switch,
 * on the shard itself or on a part it places) gets the row when it is
 * placed. The row sets one destination, written as the hidden item's
 * `portal` tag, sealed in the bag with everything else:
 *
 * | Choice | Leads to |
 * |---|---|
 * | NONE | nowhere: a window with the shimmer, never entered |
 * | HERE | where your avatar is (place a portal over there that brings people to you) |
 * | a starred place, or one of your portals | that place |
 * | PASTE | a coordinate typed or pasted: its 64 hex, or a /C/ link |
 * | RETURN | where you came from, after arriving through a portal (usePortals `returnOffer`) |
 *
 * A portal is one way (owner, 2026-11-30): a way back is a second portal,
 * placed at the far end and leading here, which RETURN offers on arrival
 * and nothing requires.
 *
 * A draft is per deploy: a new deploy starts with none, unless RETURN lined
 * it up, and an EDIT starts from the tag its item has. Kept in memory only.
 */

import { create } from 'zustand'
import type { Ref, ShardModel } from 'sno-core/shards'
import { fromPayload } from 'sno-core/shards'
import { parseAddress } from 'sno-core/parts'
import { settledPayload } from '../lib/parts'
import { containsPortal, readPortalTag, type PortalTo } from '../lib/portal'
import { useWorkshop } from './useWorkshop'

export type PortalSource = 'none' | 'here' | 'pick' | 'paste' | 'return'

interface PortalDraftState {
  /** The deploy the draft was set for (draftKey), so a new deploy starts clean. */
  key: string | null
  to: PortalTo | null
  source: PortalSource
  /** What the destination is called (the tag's label). */
  label: string
  /** Lined up by RETURN for the next portal placed: taken by the next deploy that holds a portal. */
  prefill: { to: PortalTo; label: string } | null
  set: (patch: Partial<Pick<PortalDraftState, 'to' | 'source' | 'label'>>) => void
}

export const usePortalDraft = create<PortalDraftState>((set) => ({
  key: null,
  to: null,
  source: 'none',
  label: '',
  prefill: null,
  set: (patch) => set(patch),
}))

/**
 * An object a build places, without waiting: carried in it (containsPortal
 * reads the table itself), your own in the workshop, or what a relay already
 * answered.
 */
export function portalLookup(ref: Ref): ShardModel | null {
  if (ref[0] === 'a') {
    const a = parseAddress(ref[1])
    if (a) {
      const own = useWorkshop.getState().shards.find((s) => s.id === a.d && (!s.author || s.author === a.pubkey))
      if (own) return own
    }
  }
  const payload = settledPayload(ref, true)
  if (payload == null || typeof payload !== 'object') return null
  const raw = (payload as { payload?: unknown }).payload ?? payload
  return fromPayload(raw, ref[1])
}

/** Whether a shard being placed holds a portal surface anywhere in its build. */
export function placesPortal(shard: ShardModel | null | undefined): boolean {
  return !!shard && containsPortal(shard, portalLookup)
}

/**
 * Start the draft for a deploy, once per deploy (`key`): from RETURN's
 * prefill when one is lined up, else from the tag of the item an EDIT moves,
 * else none.
 */
export function seedPortalDraft(key: string, editedTags?: readonly (readonly string[])[]): void {
  const s = usePortalDraft.getState()
  if (s.key === key) return
  if (s.prefill) {
    usePortalDraft.setState({ key, to: s.prefill.to, label: s.prefill.label, source: 'return', prefill: null })
    return
  }
  const had = readPortalTag(editedTags)
  usePortalDraft.setState({ key, to: had, label: had?.label ?? '', source: had ? 'paste' : 'none' })
}

/** The destination a deploy writes, with its label, or null for none. */
export function draftDestination(): PortalTo | null {
  const { to, label } = usePortalDraft.getState()
  return to ? { ...to, label } : null
}

/** The deploy a draft belongs to: its kind, the shard and the item an EDIT moves. */
export function portalDraftKey(pending: { type: string; shardId?: string; edit?: { eventId: string } } | null): string {
  if (!pending) return ''
  return `${pending.type}:${pending.shardId ?? ''}:${pending.edit?.eventId ?? ''}`
}
