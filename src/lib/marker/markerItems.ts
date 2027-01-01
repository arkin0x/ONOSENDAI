/**
 * markerItems.ts - which Region Markers of which size are free in your bag (owner, 2026-12-31: one item per size, one more
 * Voidpearl each rank; "a marker names its own tier or any smaller one"). Pure over the inventory and your own entries
 * (store/markerOwn.ts), so the hotbar's face, the held model, the placing card and the store all count the same way.
 *
 * A placed Marker is never spent (DECK-0010 §8.19): it stands in its region and is back in the bag when picked up. So a
 * size's free count is how many of that size you hold, less those of that size standing somewhere. A Marker standing
 * names its own tier, or a smaller one when you placed a bigger Marker there: the row keeps which size it was
 * (OwnMarker.item), and picking it up gives that size back.
 */

import { MARKER_ITEM_TIERS, markersOfTier, type Inventory } from '../terrain/terrainDb'
import { ownMarkers, type OwnMarker } from '../../store/markerOwn'

/** The tier an entry of yours names: its `tier` tag, 12 when it has none (every entry before the tiers). */
export function entryTier(e: { tags: string[][] }): number {
  const t = Number(e.tags.find((x) => x[0] === 'tier')?.[1])
  return MARKER_ITEM_TIERS.includes(t) ? t : 12
}

/** Whether an entry of yours stands (is not picked up). */
const standingEntry = (e: { tags: string[][] }): boolean => !e.tags.some((t) => t[0] === 'status' && t[1] === 'out')

/** The size of Marker a row of yours holds down: the one kept with it, else the tier it names. */
export const rowItem = (row: OwnMarker): number => (row.item !== undefined && MARKER_ITEM_TIERS.includes(row.item) ? row.item : entryTier(row.entry))

/** How many of each size stand somewhere, by size. */
export function markersStandingBySize(me: string): Record<number, number> {
  const out: Record<number, number> = {}
  for (const row of Object.values(ownMarkers(me))) if (standingEntry(row.entry)) out[rowItem(row)] = (out[rowItem(row)] ?? 0) + 1
  return out
}

/** How many of each size are free in the bag: held, less those standing. */
export function markerFreeBySize(inv: Pick<Inventory, 'markers' | 'markerTiers'>, me: string): Record<number, number> {
  const standing = markersStandingBySize(me)
  return Object.fromEntries(MARKER_ITEM_TIERS.map((t) => [t, Math.max(0, markersOfTier(inv, t) - (standing[t] ?? 0))]))
}

/** The size a placing of tier `tier` takes from the bag: the smallest free size as big as it, or null when none is. */
export function sizeForTier(free: Readonly<Record<number, number>>, tier: number): number | null {
  for (const t of MARKER_ITEM_TIERS) if (t >= tier && (free[t] ?? 0) > 0) return t
  return null
}

/** The size the hotbar shows and the hand holds: the biggest free, else the biggest held, else the Grid's. */
export function markerSlotSize(inv: Pick<Inventory, 'markers' | 'markerTiers'>, me: string): number {
  const free = markerFreeBySize(inv, me)
  for (let i = MARKER_ITEM_TIERS.length - 1; i >= 0; i--) if ((free[MARKER_ITEM_TIERS[i]] ?? 0) > 0) return MARKER_ITEM_TIERS[i]
  for (let i = MARKER_ITEM_TIERS.length - 1; i >= 0; i--) if (markersOfTier(inv, MARKER_ITEM_TIERS[i]) > 0) return MARKER_ITEM_TIERS[i]
  return 12
}
