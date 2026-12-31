/**
 * menuKept.ts - the workshop's MENU stays how it was left (owner, 2026-12-25: "the bag > shards search/folders do a
 * great job of staying how you left them. we need this in the workshop menu!"): the search's text, and the folders
 * opened or folded under that search, through closing MENU, leaving the workshop and a reload. Only clearing the
 * search resets it, never Escape.
 *
 * Kept the way the BAG's SHARDS tab is (lib/keptAsLeft.ts, terrain/shardsKept.ts): one record per pubkey,
 * `onosendai:workshop-menu:<pubkey>`, in IndexedDB through lib/kvStore.ts (the prefix is in its MOVED_PREFIXES).
 * The folds with no search on are the device's folders' own and were always kept (store/useShardFolders.ts), and
 * where MENU was scrolled to is hooks/useScrollMemory's.
 */

import { create } from 'zustand'
import { keepAsLeft } from '../lib/keptAsLeft'
import { NO_FOLDS, type SearchFolds } from '../lib/shardSearch'

/** The record's prefix; the pubkey follows. */
export const MENU_KEPT_PREFIX = 'onosendai:workshop-menu:'

export interface MenuKept {
  /** MENU's search; the player's until the player clears it. */
  query: string
  /** The folders tapped open or folded while that search is on (hud/ShardFolders `keptFolds`). */
  folds: SearchFolds
}

export const useMenuKept = create<MenuKept>(() => ({ query: '', folds: NO_FOLDS }))

/** The folds a record held, or none where it held something else. */
function readFolds(f: unknown): SearchFolds {
  const r = f && typeof f === 'object' ? f as { key?: unknown; open?: unknown } : null
  const open = r?.open
  if (typeof r?.key !== 'string' || !open || typeof open !== 'object' || Array.isArray(open)) return NO_FOLDS
  if (Object.values(open).some((v) => typeof v !== 'boolean')) return NO_FOLDS
  return { key: r.key, open: { ...(open as Record<string, boolean>) } }
}

/** The settings a record held, or a plain MENU's where it held none or something else. */
function read(record: unknown): MenuKept {
  const r = record && typeof record === 'object' ? record as { query?: unknown; folds?: unknown } : null
  return { query: typeof r?.query === 'string' ? r.query : '', folds: readFolds(r?.folds) }
}

const kept = keepAsLeft<MenuKept>({
  prefix: MENU_KEPT_PREFIX,
  read,
  shown: () => useMenuKept.getState(),
  show: (k) => useMenuKept.setState(k),
  onChange: (changed) => { useMenuKept.subscribe(changed) },
})

/** What `pubkey` left, or a plain MENU where there is no record or it does not read. */
export const menuKeptFor = kept.keptFor

/** Show what the identity on screen left. */
export const showMenuKept = kept.show
