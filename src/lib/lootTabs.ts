/**
 * lootTabs.ts: the tabs of OTHER LOOT (owner, 2026-12-05: "other loot modal
 * needs a tab for each item type to keep them separate. first tab should be
 * ALL which has everything as is currently").
 *
 * ALL first, always, with every row in the list's own order. Then one tab
 * per kind held, in DISCOVERED NEARBY's order and with its words
 * (lib/nearbyTabs.ts, the one place a kind gets its tab): CHESTS, DOORS,
 * MESSAGES (a Cashu coin is a message, as it is there), SOUNDS, SHARDS,
 * SEEDS, then DNA, which DISCOVERED NEARBY never lists on its own, then
 * BLUEPRINTS. A kind with nothing in it has no tab. Last, MELODY: the melodies
 * saved from playing the Voidsiren (owner, 2026-12-25), which are not items
 * and so are listed there alone, not under ALL.
 *
 * Pure and light: no store, no React.
 */

import { NEARBY_TABS, tabOf, type NearbyTab } from './nearbyTabs'

/** A kind's tab in OTHER LOOT. Key items are never OTHER LOOT, so DISCOVERED NEARBY's ITEMS is not one. */
export type LootKind = Exclude<NearbyTab, 'items'> | 'dna'
export type LootTab = 'all' | LootKind | 'melody'

/** The kinds, left to right after ALL. */
export const LOOT_KINDS: ReadonlyArray<{ id: LootKind; label: string }> = NEARBY_TABS.flatMap(({ id, label }) => {
  if (id === 'items') return []
  const tab = { id, label }
  return id === 'seeds' ? [tab, { id: 'dna' as const, label: 'DNA' }] : [tab]
})

/** The kind a held row is listed under, beside ALL. */
export function lootKindOf(item: { type: string; event?: { tags?: readonly unknown[] } }): LootKind | null {
  if (item.type === 'dna') return 'dna'
  const tab = tabOf(item)
  return tab === 'items' ? null : tab
}

/** One tab as the tab strip draws it: its words and how many rows it has. */
export interface LootTabEntry { id: LootTab; label: string; count: number }

/** ALL with every row, then each kind with one row or more, then MELODY when `melodies` were saved. */
export function lootTabs(list: ReadonlyArray<{ type: string; event?: { tags?: readonly unknown[] } }>, melodies = 0): LootTabEntry[] {
  const counts = new Map<LootKind, number>()
  for (const item of list) {
    const kind = lootKindOf(item)
    if (kind) counts.set(kind, (counts.get(kind) ?? 0) + 1)
  }
  return [
    { id: 'all', label: 'ALL', count: list.length },
    ...LOOT_KINDS.filter(({ id }) => (counts.get(id) ?? 0) > 0).map(({ id, label }) => ({ id, label, count: counts.get(id)! })),
    ...(melodies > 0 ? [{ id: 'melody' as const, label: 'MELODY', count: melodies }] : []),
  ]
}

/** The rows a tab shows, in the list's order: every one under ALL, none under MELODY. */
export function inLootTab<T extends { type: string; event?: { tags?: readonly unknown[] } }>(list: readonly T[], tab: LootTab): readonly T[] {
  return tab === 'all' ? list : tab === 'melody' ? [] : list.filter((item) => lootKindOf(item) === tab)
}
