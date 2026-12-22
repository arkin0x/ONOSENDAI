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
 * | SELECT (first, and the default) | where you point: HIDE holds the portal where it is aimed, the cursor goes on to pick the endpoint with a shimmering arrow from the portal to it (scene/PortalArrow.tsx), and CONFIRM, in HIDE's place, sets the endpoint and hides the portal as HIDE would; CANCEL goes back to aiming the portal (owner, 2026-11-30) |
 * | AVATAR | where your avatar is (place a portal over there that brings people to you) |
 * | NONE | nowhere: a window with the shimmer, never entered |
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
import { settledPayload, usePartsSettled } from '../lib/parts'
import { useMemo } from 'react'
import type { Plane } from 'cyberspace-core'
import { containsPortal, portalIn, portalTo, readPortalTag, type PortalTo } from '../lib/portal'
import { positionHex } from '../lib/events'
import { deployPoint, MAX_SCALE_EXP, type Position } from '../lib/space'
import { buildCursorOf, buildStepOf, type BuildCursorSource } from '../lib/buildCursor'
import { useWorkshop } from './useWorkshop'

export type PortalSource = 'select' | 'avatar' | 'pick' | 'paste' | 'none' | 'return'

/** SELECT under way: where the portal is held while the cursor picks its endpoint, and what to put back. */
export interface PortalSelecting {
  /** The deploy point the portal lands on (lib/space.ts deployPoint), and its plane. */
  at: Position
  plane: Plane
  /** The build cursor and STEP, and the height, when HIDE was pressed: put back for CONFIRM's hide, and for CANCEL. */
  cursor: Position
  buildStep: number | null
  height: number
  heightAuto: boolean
}

interface PortalDraftState {
  /** The deploy the draft was set for (draftKey), so a new deploy starts clean. */
  key: string | null
  to: PortalTo | null
  source: PortalSource
  /** What the destination is called (the tag's label). */
  label: string
  /** Lined up by RETURN for the next portal placed: taken by the next deploy that holds a portal. */
  prefill: { to: PortalTo; label: string } | null
  /** SELECT under way, or null. */
  selecting: PortalSelecting | null
  /**
   * Where CONFIRM's hide lands: the point and plane the portal was held at
   * when HIDE was pressed, whatever a zoom did to the cursor meanwhile. Kept
   * for a retry after a refusal or a price to accept; gone once the cursor
   * moves, another choice is made, or the deploy ends.
   */
  spot: { at: Position; plane: Plane } | null
  /** RETURN as lined up for this deploy: its toggle stays in the row for the whole deploy, so it can be chosen again. */
  returnTo: { to: PortalTo; label: string } | null
  /**
   * PASTE's field holds text that is not a coordinate: HIDE is off and the
   * status line says NOT A COORDINATE, so a typo never hides a portal that
   * leads nowhere. Gone with another choice or a new deploy.
   */
  pasteBad: boolean
  set: (patch: Partial<Pick<PortalDraftState, 'to' | 'source' | 'label'>>) => void
}

export const usePortalDraft = create<PortalDraftState>((set) => ({
  key: null,
  to: null,
  source: 'select',
  label: '',
  prefill: null,
  selecting: null,
  spot: null,
  returnTo: null,
  pasteBad: false,
  // Another choice ends a SELECT under way (its cursor stays where it went), and
  // a new destination is no longer CONFIRM's: the portal goes where the ghost now is.
  set: (patch) => set({ ...patch, ...(patch.source && patch.source !== 'select' ? { selecting: null } : {}), ...(patch.source !== undefined || patch.to !== undefined ? { spot: null } : {}), ...(patch.source && patch.source !== 'paste' ? { pasteBad: false } : {}) }),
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
 * placesPortal for a view: asked again as the objects a build places arrive
 * (a relay's answer, your own changed here, your workshop), so a part that
 * makes it a portal is seen once it is in hand (the deploy bar's PORTAL cards).
 */
export function usePlacesPortal(shard: ShardModel | null | undefined, asked: boolean): boolean {
  const settled = usePartsSettled()
  const models = useWorkshop((w) => w.shards)
  // eslint-disable-next-line react-hooks/exhaustive-deps
  return useMemo(() => asked && placesPortal(shard), [asked, shard, settled, models])
}

/** Whether a build is known to hold no portal surface: every object it places in hand, none a portal. */
export function holdsNoPortal(shard: ShardModel): boolean {
  return portalIn(shard, portalLookup) === false
}

/**
 * Start the draft for a deploy, once per deploy (`key`): from RETURN's
 * prefill when one is lined up, else from the tag of the item an EDIT moves,
 * else none.
 */
export function seedPortalDraft(key: string, editedTags?: readonly (readonly string[])[]): void {
  const s = usePortalDraft.getState()
  // RETURN's prefill first, whatever was set before: the same shard placed
  // again has the same key, and its old destination must not take the place of
  // the way back (owner's test, 2026-11-30: MAKE led where the first went).
  if (s.prefill) {
    usePortalDraft.setState({ key, to: s.prefill.to, label: s.prefill.label, source: 'return', prefill: null, selecting: null, spot: null, returnTo: s.prefill, pasteBad: false })
    return
  }
  if (s.key === key) return
  const had = readPortalTag(editedTags)
  usePortalDraft.setState({ key, to: had, label: had?.label ?? '', source: had ? 'paste' : 'select', selecting: null, spot: null, returnTo: null, pasteBad: false })
}

/** A deploy ended (placed or cancelled): the next one seeds afresh, even of the same shard. */
export function endPortalDraft(): void {
  usePortalDraft.setState({ key: null, selecting: null, spot: null, returnTo: null, pasteBad: false })
}

/**
 * A portal placed and its copy lined up after it: placed on SELECT, the copy
 * picks its own endpoint and starts with no name.
 */
export function portalPlaced(): void {
  const s = usePortalDraft.getState()
  if (s.source === 'select') usePortalDraft.setState({ to: null, label: '', selecting: null, spot: null })
  else if (s.spot) usePortalDraft.setState({ spot: null })
}

/** RETURN lined up and not yet placed is forgotten (BUILD ended, another identity). */
export function dropPortalPrefill(): void {
  if (usePortalDraft.getState().prefill) usePortalDraft.setState({ prefill: null })
}

/** The endpoint SELECT would CONFIRM now: the centre of the cursor's cell, in the plane the build view shows. */
export function selectEndpoint(cs: BuildCursorSource & { scaleExp: number; buildStep: number | null; buildExact?: boolean }): { point: Position; plane: Plane } {
  const built = buildCursorOf(cs)
  return { point: deployPoint(built.position, buildStepOf(cs), MAX_SCALE_EXP), plane: built.plane }
}

/** Whether CONFIRM now would make a portal lead to itself: the cursor's cell is the one the portal is held in. */
export function leadsToItself(cs: BuildCursorSource & { scaleExp: number; buildStep: number | null; buildExact?: boolean }, held: Pick<PortalSelecting, 'at' | 'plane'>): boolean {
  const end = selectEndpoint(cs)
  if (end.plane !== held.plane) return false
  const home = deployPoint(held.at, buildStepOf(cs), MAX_SCALE_EXP)
  return home.x === end.point.x && home.y === end.point.y && home.z === end.point.z
}

/**
 * Whether HIDE should start SELECT instead of hiding: the deploy's draft,
 * SELECT chosen, no endpoint picked yet, and a build that holds a window.
 */
export function selectWaits(key: string, shard: ShardModel | null | undefined): boolean {
  const s = usePortalDraft.getState()
  return s.key === key && s.source === 'select' && s.to === null && s.selecting === null && placesPortal(shard)
}

/** HIDE with SELECT: hold the portal where it is aimed; the cursor now picks its endpoint. */
export function beginSelect(held: PortalSelecting): void {
  usePortalDraft.setState({ selecting: { ...held, at: { ...held.at }, cursor: { ...held.cursor } }, spot: null })
}

/**
 * CONFIRM: the endpoint is the centre of the cursor's cell (`point`, in
 * `plane`); the draft leads there and the caller puts the cursor back and
 * hides the portal. Returns what was held, or null with no SELECT under way.
 */
export function confirmSelect(point: Position, plane: Plane): PortalSelecting | null {
  const held = usePortalDraft.getState().selecting
  if (!held) return null
  usePortalDraft.setState({ to: portalTo(positionHex(point, plane)), selecting: null })
  return held
}

/** CANCEL during SELECT: back to aiming the portal. Returns what was held, for the caller to put back. */
export function cancelSelect(): PortalSelecting | null {
  const held = usePortalDraft.getState().selecting
  if (held) usePortalDraft.setState({ selecting: null, spot: null })
  return held
}

/** Whether this deploy's PASTE field holds text that is not a coordinate (`pasteBad`): nothing is hidden until it is fixed. */
export function pasteRefused(key: string): boolean {
  const s = usePortalDraft.getState()
  return s.key === key && s.source === 'paste' && s.pasteBad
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
