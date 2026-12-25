/**
 * shardsKept.ts - the BAG's SHARDS tab stays how it was left (owner, 2026-12-21: "I want this to stay how I left it in
 * the bag modal - no matter what. Search stays, picked folder stays. Until I reset it."): MINE or FEED, the search's
 * text and the folder picked, through closing the bag, another tab, another mode, a placement and a reload.
 *
 * They live in terrain/bagOpen.ts (`source`, `query`, `folder`), which nothing but the player's own hand changes: the
 * two chips, the search and its clear, the folder chips. This keeps them in step with one record per pubkey,
 * `onosendai:bag-shards:<pubkey>`, in IndexedDB through lib/kvStore.ts (the prefix is in its MOVED_PREFIXES), read
 * synchronously from memory. Another identity finds its own, or a plain tab when it has none, and nothing is deleted.
 * A folder that is gone goes back to ALL once the folders are read (hud/FolderChips.tsx). The keeping itself is
 * lib/keptAsLeft.ts, shared with the workshop's MENU (workshop/menuKept.ts).
 */

import { keepAsLeft } from '../lib/keptAsLeft'
import { useBagOpen, type ShardsSource } from './bagOpen'

/** The record's prefix; the pubkey follows. */
export const SHARDS_KEPT_PREFIX = 'onosendai:bag-shards:'

export interface ShardsKept {
  source: ShardsSource
  query: string
  folder: string | null
}

/** The settings a record held, or a plain tab's where it held none or something else. */
function read(record: unknown): ShardsKept {
  const r = record && typeof record === 'object' ? record as Partial<ShardsKept> : null
  return {
    source: r?.source === 'feed' ? 'feed' : 'mine',
    query: typeof r?.query === 'string' ? r.query : '',
    folder: typeof r?.folder === 'string' ? r.folder : null,
  }
}

const kept = keepAsLeft<ShardsKept>({
  prefix: SHARDS_KEPT_PREFIX,
  read,
  shown: () => useBagOpen.getState(),
  show: (k) => useBagOpen.setState(k),
  onChange: (changed) => { useBagOpen.subscribe(changed) },
})

/** What `pubkey` left, or a plain tab where there is no record or it does not read. */
export const shardsKeptFor = kept.keptFor

/** Show what the identity on screen left. */
export const showShardsKept = kept.show
