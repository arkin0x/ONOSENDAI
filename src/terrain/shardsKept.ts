/**
 * shardsKept.ts - the BAG's SHARDS tab stays how it was left (owner, 2026-12-21: "I want this to stay how I left it in
 * the bag modal - no matter what. Search stays, picked folder stays. Until I reset it."): MINE or FEED, the search's
 * text and the folder picked, through closing the bag, another tab, another mode, a placement and a reload.
 *
 * They live in terrain/bagOpen.ts (`source`, `query`, `folder`), which nothing but the player's own hand changes: the
 * two chips, the search and its clear, the folder chips. This keeps them in step with one record per pubkey,
 * `onosendai:bag-shards:<pubkey>`, in IndexedDB through lib/kvStore.ts (the prefix is in its MOVED_PREFIXES), read
 * synchronously from memory. Another identity finds its own, or a plain tab when it has none, and nothing is deleted.
 * A folder that is gone goes back to ALL once the folders are read (hud/FolderChips.tsx).
 */

import { kvGet, kvSet } from '../lib/kvStore'
import { useCyberspace } from '../store/useCyberspace'
import { useBagOpen, type ShardsSource } from './bagOpen'

/** The record's prefix; the pubkey follows. */
export const SHARDS_KEPT_PREFIX = 'onosendai:bag-shards:'

export interface ShardsKept {
  source: ShardsSource
  query: string
  folder: string | null
}

const PLAIN: ShardsKept = { source: 'mine', query: '', folder: null }

/** What `pubkey` left, or a plain tab where there is no record or it does not read. */
export function shardsKeptFor(pubkey: string): ShardsKept {
  try {
    const r = JSON.parse(kvGet(SHARDS_KEPT_PREFIX + pubkey) ?? 'null') as Partial<ShardsKept> | null
    return {
      source: r?.source === 'feed' ? 'feed' : 'mine',
      query: typeof r?.query === 'string' ? r.query : '',
      folder: typeof r?.folder === 'string' ? r.folder : null,
    }
  } catch { return { ...PLAIN } }
}

const me = (): string => useCyberspace.getState().identity.pubkey

/** Whose the tab on screen is: a change is written under that pubkey and no other. */
let owner = ''

/** Show what the identity on screen left. */
export function showShardsKept(): void {
  owner = me()
  useBagOpen.setState(shardsKeptFor(owner))
}

showShardsKept()

useCyberspace.subscribe((s) => { if (s.identity.pubkey !== owner) showShardsKept() })

useBagOpen.subscribe((s, prev) => {
  if (s.source === prev.source && s.query === prev.query && s.folder === prev.folder) return
  const now = JSON.stringify({ source: s.source, query: s.query, folder: s.folder })
  if (now === JSON.stringify(shardsKeptFor(owner))) return
  // Refused (storage full, private mode): it still stands for this page.
  try { kvSet(SHARDS_KEPT_PREFIX + owner, now) } catch { /* as above */ }
})
