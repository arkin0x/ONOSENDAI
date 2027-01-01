/**
 * markerModel.ts - the Region Marker's look, one model for each of its seven tiers (owner, 2026-12-30: Chunk h5,
 * Quarter h8, Grid h12, Strata h16, Lattice h20, Nexus h24, Sector h30; the sheet approved as drawn, 2027-01-01). The
 * Grid's is the Tablet Disc (owner's pick of round 2, variation 3, 2026-12-28, its crest seated on the pediment in the
 * final): one slab of Voidpearl marble, a pedimented tablet with circuit runes carved into its face, on a graduated
 * bench-mark disc with heavy chrome petals behind, the Lens at its foot and the Struts as a mast flying a pennant. The
 * others are the same kit at their own size, one carved rune a rank: the Chunk's plain bench disc and stake, up to the
 * Sector's four-step amber plinth, eight pylons, three halos and twin masts (amber is the public class, Lattice and up).
 * Drawn on the Marker's blueprint card, standing as its prize toy, in your hand (terrain/HeldMarker.tsx) and at each
 * placed Marker's coordinate (scene/RegionMarkers.tsx); each hotbar picture (lib/marker/markerIcons.ts) is the
 * designer's render of its model.
 *
 * Original models made for the app (region-marker-design-2026-12-28 and regions/tier-markers-2026-12-31, Fable), bundled
 * as built-in objects like the Aurora's Sky Projector (lib/aurora/auroraModel.ts), never one of the owner's private
 * kits. Each model's lights travel inside it (DECK-0003 §1.10: its glow points are parts in its own `objects` table),
 * keyed under the zero pubkey, so it draws with no fetch. Each tier's model is a chunk of its own, read only when first
 * drawn, and a read that failed is forgotten, so the next use tries again.
 */

import { useEffect, useState } from 'react'
import { fromPayload, type ShardModel } from 'sno-core/shards'
import { keepOwnTable } from '../carried'

/** The key its carried parts are filed under. */
export const MARKER_AUTHOR = '0'.repeat(64)

/** The Grid's tier, today's Marker: what a Marker with no tier, or one not known here, is drawn as. */
export const MARKER_MODEL_TIER = 12
/** The tiers with a model, smallest to largest: the height of the region each names. */
export const MARKER_MODEL_TIERS = [5, 8, 12, 16, 20, 24, 30] as const

/** A model's box in its own units (120 ticks a unit): the disc's foot at y = 0, the tallest mast at the top. */
export interface MarkerBox { readonly min: readonly [number, number, number]; readonly max: readonly [number, number, number] }

/** Every tier's box, as its generator measured it (regions/tier-markers-2026-12-31/models/*.box.json). */
export const MARKER_BOXES: Readonly<Record<number, MarkerBox>> = {
  5: { min: [-1.967, 0, -1.967], max: [1.967, 5.183, 1.967] },
  8: { min: [-2.375, 0, -2.375], max: [2.375, 6.608, 2.375] },
  12: { min: [-2.733, 0, -2.733], max: [2.733, 9, 2.733] },
  16: { min: [-3.6, 0, -3.65], max: [3.667, 11.867, 3.65] },
  20: { min: [-4.425, 0, -4.425], max: [4.425, 16, 4.425] },
  24: { min: [-6.7, 0, -6.25], max: [6.7, 22.317, 6.25] },
  30: { min: [-8.725, 0, -8.783], max: [8.8, 31.45, 8.792] },
}

/** The Grid's box (the Tablet Disc). */
export const MARKER_BOX = MARKER_BOXES[MARKER_MODEL_TIER]!

/** Each tier's model: the name it is read under, and the chunk it comes in. */
const SOURCES: Readonly<Record<number, { id: string; read: () => Promise<unknown> }>> = {
  5: { id: 'region-marker-chunk', read: () => import('./tiers/chunk.sno.json') },
  8: { id: 'region-marker-quarter', read: () => import('./tiers/quarter.sno.json') },
  12: { id: 'region-marker-tablet-disc', read: () => import('./regionMarker.sno.json') },
  16: { id: 'region-marker-strata', read: () => import('./tiers/strata.sno.json') },
  20: { id: 'region-marker-lattice', read: () => import('./tiers/lattice.sno.json') },
  24: { id: 'region-marker-nexus', read: () => import('./tiers/nexus.sno.json') },
  30: { id: 'region-marker-sector', read: () => import('./tiers/sector.sno.json') },
}

/** `tier` as one with a model: itself, or the Grid's for a missing, malformed or unknown one. */
export function markerModelTier(tier: unknown = MARKER_MODEL_TIER): number {
  return typeof tier === 'number' && Object.prototype.hasOwnProperty.call(SOURCES, tier) ? tier : MARKER_MODEL_TIER
}

/** A tier's box (the Grid's for one not known). */
export const markerBoxOf = (tier: number = MARKER_MODEL_TIER): MarkerBox => MARKER_BOXES[markerModelTier(tier)]!

const reading = new Map<number, Promise<ShardModel | null>>()
const ready = new Map<number, ShardModel>()

/** A tier's model, read once (the Grid's with no tier). */
export function markerModel(tier: number = MARKER_MODEL_TIER): Promise<ShardModel | null> {
  const t = markerModelTier(tier)
  const was = reading.get(t)
  if (was) return was
  const src = SOURCES[t]!
  const p = src.read().then((m) => {
    const s = fromPayload((m as { default: unknown }).default, src.id)
    const kept = s ? keepOwnTable(s, MARKER_AUTHOR) : null
    if (kept) ready.set(t, kept)
    else reading.delete(t)
    return kept
  }).catch(() => { reading.delete(t); return null })
  reading.set(t, p)
  return p
}

/** A tier's model already read, or null (it starts the read). */
export function markerModelNow(tier: number = MARKER_MODEL_TIER): ShardModel | null {
  const t = markerModelTier(tier)
  const m = ready.get(t) ?? null
  if (!m) void markerModel(t)
  return m
}

/** A tier's model for a component: null until it is read; nothing is read while `on` is false. */
export function useMarkerModel(on = true, tier: number = MARKER_MODEL_TIER): ShardModel | null {
  const t = markerModelTier(tier)
  const [got, setGot] = useState<{ tier: number; m: ShardModel | null }>(() => ({ tier: t, m: on ? ready.get(t) ?? null : null }))
  useEffect(() => {
    if (!on) return
    let live = true
    void markerModel(t).then((m) => { if (live) setGot({ tier: t, m }) })
    return () => { live = false }
  }, [on, t])
  if (!on) return null
  // The tier just changed: the other tier's model is never shown in its place.
  return got.tier === t && got.m ? got.m : ready.get(t) ?? null
}
