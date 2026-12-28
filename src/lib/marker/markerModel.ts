/**
 * markerModel.ts - the Region Marker's look: the Tablet Disc (owner's pick of round 2, variation 3, 2026-12-28, its
 * crest seated on the pediment in the final). One slab of Voidpearl marble, a pedimented tablet with circuit runes
 * carved into its face, on a graduated bench-mark disc with heavy chrome petals behind, the Lens at its foot and the
 * Struts as a mast flying a pennant. Drawn on the Marker's blueprint card, standing as its prize toy, in your hand
 * (terrain/HeldMarker.tsx) and at each placed Marker's coordinate (scene/RegionMarkers.tsx); the hotbar's picture
 * (assets/region-marker.png) is the designer's render of it.
 *
 * An original model made for the app (region-marker-design-2026-12-28, Fable), bundled as a built-in object like the
 * Aurora's Sky Projector (lib/aurora/auroraModel.ts), never one of the owner's private kits. Its lights travel inside it
 * (DECK-0003 §1.10), keyed under the zero pubkey, so it draws with no fetch; read only when first drawn, and a read
 * that failed is forgotten, so the next use tries again.
 */

import { useEffect, useState } from 'react'
import { fromPayload, type ShardModel } from 'sno-core/shards'
import { keepOwnTable } from '../carried'

/** The key its carried parts are filed under. */
export const MARKER_AUTHOR = '0'.repeat(64)

/** The model's box in its own units (120 ticks a unit): the disc's foot at y = 0, the pennant's mast at the top. */
export const MARKER_BOX = { min: [-2.733, 0, -2.733], max: [2.733, 9, 2.733] } as const

let model: Promise<ShardModel | null> | null = null
let ready: ShardModel | null = null

/** The Marker's model, read once. */
export function markerModel(): Promise<ShardModel | null> {
  const p = model ??= import('./regionMarker.sno.json').then((m) => {
    const s = fromPayload((m as { default: unknown }).default, 'region-marker-tablet-disc')
    const kept = s ? keepOwnTable(s, MARKER_AUTHOR) : null
    ready = kept
    if (!kept) model = null
    return kept
  }).catch(() => { model = null; return null })
  return p
}

/** The model already read, or null (it starts the read). */
export function markerModelNow(): ShardModel | null {
  if (!ready) void markerModel()
  return ready
}

/** The model for a component: null until it is read; nothing is read while `on` is false. */
export function useMarkerModel(on = true): ShardModel | null {
  const [m, setM] = useState<ShardModel | null>(() => (on ? ready : null))
  useEffect(() => {
    if (!on) return
    let live = true
    void markerModel().then((x) => { if (live) setM(x) })
    return () => { live = false }
  }, [on])
  return on ? m : null
}
