/**
 * FolderChips.tsx - a read-only filter by the workshop's folders: ALL, then one chip per folder, its path written out.
 * Nothing is made, renamed, moved or deleted here (that is ShardFolders' work, in the workshop's MENU).
 *
 * One component for every picker that filters by folder: the blueprint tool's prize (hud/blueprint/BlueprintTool.tsx)
 * and the BAG's SHARDS (terrain/BagShards.tsx; owner, 2026-12-05: "the folder tabs in the blueprint selector would be
 * handy"). Each caller keeps its own look through the class names.
 *
 * Folders not read are never drawn as none: when they take longer than
 * LOADING_SHOWN_AFTER_MS to load the row says "Folders loading" (so it never
 * flashes up and away for someone with no folders), and when they could not
 * be read it says so with RETRY
 * (hud/ShardFolders.tsx FolderNotice), before the chips peeked at on disk, if any.
 */

import { useEffect, useMemo, useState } from 'react'
import { useShardFolders, type FolderStorage } from '../store/useShardFolders'
import { flatFolders, folderOf, isWithin, pathOf, type FolderTree } from '../lib/shardFolders'
import { FolderNotice } from './ShardFolders'

/** Whether the shard `ref` shows under the chip `folder` (null: ALL, everything shows). */
export function inFolder(tree: FolderTree, ref: string, folder: string | null): boolean {
  return folder === null || isWithin(tree, folderOf(tree, ref), folder)
}

/** How long the folders may take to load before the row says so. */
export const LOADING_SHOWN_AFTER_MS = 400

/** The chip a list filters by: none while the folders are not read, so a chip kept from before never hides every shard. */
export function chipWhileRead(storage: FolderStorage, folder: string | null): string | null {
  return storage === 'loading' || storage === 'failed' ? null : folder
}

export function FolderChips({ value, onChange, rowClass = 'bpt-chips', chipClass = 'bpt-chip' }: {
  /** The chip chosen: a folder's id, or null for ALL. */
  value: string | null
  onChange: (folder: string | null) => void
  rowClass?: string
  chipClass?: string
}): JSX.Element | null {
  const tree = useShardFolders((s) => s.tree)
  const storage = useShardFolders((s) => s.storage)
  useEffect(() => { if (useShardFolders.getState().storage === 'loading') void useShardFolders.getState().load() }, [])
  const folders = useMemo(() => flatFolders(tree), [tree])
  // "Folders loading" only once the load has taken a while: most loads answer first, and nothing flashes.
  const [slow, setSlow] = useState(false)
  useEffect(() => {
    if (storage !== 'loading') { setSlow(false); return }
    const t = setTimeout(() => setSlow(true), LOADING_SHOWN_AFTER_MS)
    return () => clearTimeout(t)
  }, [storage])
  const notRead = (storage === 'loading' && slow) || storage === 'readonly' || storage === 'failed'
  if (!notRead && (folders.length === 0 || storage === 'loading')) return null
  const on = chipWhileRead(storage, value)
  const chip = (id: string | null, word: string): JSX.Element => (
    <button key={id ?? ''} type="button" role="tab" aria-selected={on === id} className={`${chipClass}${on === id ? ' is-on' : ''}`} onClick={() => onChange(id)}>{word}</button>
  )
  return (
    <div className={rowClass} role="tablist" aria-label="Folders">
      {notRead && <FolderNotice storage={storage} className="sfold__status--chips" />}
      {storage !== 'loading' && storage !== 'failed' && folders.length > 0 && (
        <>
          {chip(null, 'ALL')}
          {folders.map(({ folder: f }) => chip(f.id, pathOf(tree, f.id).join(' / ')))}
        </>
      )}
    </div>
  )
}
