/**
 * FolderChips.tsx - a read-only filter by the workshop's folders: ALL, then one chip per folder, its path written out.
 * Nothing is made, renamed, moved or deleted here (that is ShardFolders' work, in the workshop's MENU).
 *
 * One component for every picker that filters by folder: the blueprint tool's prize (hud/blueprint/BlueprintTool.tsx)
 * and the BAG's SHARDS (terrain/BagShards.tsx; owner, 2026-12-05: "the folder tabs in the blueprint selector would be
 * handy"). Each caller keeps its own look through the class names.
 */

import { useEffect, useMemo } from 'react'
import { useShardFolders } from '../store/useShardFolders'
import { flatFolders, folderOf, isWithin, pathOf, type FolderTree } from '../lib/shardFolders'

/** Whether the shard `ref` shows under the chip `folder` (null: ALL, everything shows). */
export function inFolder(tree: FolderTree, ref: string, folder: string | null): boolean {
  return folder === null || isWithin(tree, folderOf(tree, ref), folder)
}

export function FolderChips({ value, onChange, rowClass = 'bpt-chips', chipClass = 'bpt-chip' }: {
  /** The chip chosen: a folder's id, or null for ALL. */
  value: string | null
  onChange: (folder: string | null) => void
  rowClass?: string
  chipClass?: string
}): JSX.Element | null {
  const tree = useShardFolders((s) => s.tree)
  useEffect(() => { if (useShardFolders.getState().storage === 'loading') void useShardFolders.getState().load() }, [])
  const folders = useMemo(() => flatFolders(tree), [tree])
  if (folders.length === 0) return null
  const chip = (id: string | null, word: string): JSX.Element => (
    <button key={id ?? ''} type="button" role="tab" aria-selected={value === id} className={`${chipClass}${value === id ? ' is-on' : ''}`} onClick={() => onChange(id)}>{word}</button>
  )
  return (
    <div className={rowClass} role="tablist" aria-label="Folders">
      {chip(null, 'ALL')}
      {folders.map(({ folder: f }) => chip(f.id, pathOf(tree, f.id).join(' / ')))}
    </div>
  )
}
