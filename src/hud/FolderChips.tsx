/**
 * FolderChips.tsx - a read-only filter by the workshop's folders, walked one level at a time. Nothing is made, renamed,
 * moved or deleted here (that is ShardFolders' work, in the workshop's MENU).
 *
 * At the top the row is ALL and the top folders only. A folder tapped is gone into: the row is then a back chevron, that
 * folder's name (the chip on, so you always see where you are) and the folders directly in it, while the list shows
 * everything in it and under it. Back is one level up, and from a top folder to ALL. A folder with nothing under it is
 * the chevron and its name. The back chevron and the chip on stand still while the rest of the row scrolls (owner,
 * 2026-12-10: "I have like 80 folders and it's useless at the moment").
 *
 * Where you are is the chip chosen itself (`value`): its level follows from the tree, so each caller remembers its
 * place for as long as it keeps its value, and nothing else is stored.
 *
 * One component for every picker that filters by folder: the blueprint tool's prize (hud/blueprint/BlueprintTool.tsx)
 * and the BAG's SHARDS (terrain/BagShards.tsx; owner, 2026-12-05: "the folder tabs in the blueprint selector would be
 * handy"). Each caller keeps its own look through the class names. The workshop's own lists (MENU, stamps, the chest,
 * the look picker) draw the whole tree as folding rows (hud/ShardFolders.tsx), not chips.
 *
 * Folders not read are never drawn as none: when they take longer than
 * LOADING_SHOWN_AFTER_MS (hud/ShardFolders.tsx) to load the row says "Folders loading" (so it never
 * flashes up and away for someone with no folders), and when they could not
 * be read it says so with RETRY
 * (hud/ShardFolders.tsx FolderNotice), before the chips peeked at on disk, if any.
 */

import { useEffect, useMemo, useRef } from 'react'
import { ChevronLeft } from 'lucide-react'
import { foldersWritable, useShardFolders, type FolderStorage } from '../store/useShardFolders'
import { childrenOf, folderOf, parentOf, pathOf, type FolderTree } from '../lib/shardFolders'
import { FolderNotice, useSlowLoading } from './ShardFolders'

/** The folder a chip names while it is in the tree, else null (ALL): a chip kept from before its folder went shows everything. */
export function folderHere(tree: FolderTree, folder: string | null): string | null {
  return folder !== null && tree.folders[folder] ? folder : null
}

/**
 * Whether a shard filed in a folder shows under the chip `folder`, as a test of the shard's folder (folderOf), worked
 * out once for the chip and the tree: the folder and every folder under it, so a list of hundreds of shards asks a set,
 * never the tree, per shard.
 */
export function folderFilter(tree: FolderTree, folder: string | null): (ref: string) => boolean {
  const top = folderHere(tree, folder)
  if (top === null) return () => true
  const within = new Set<string>()
  const walk = (id: string): void => {
    if (within.has(id)) return
    within.add(id)
    for (const c of childrenOf(tree, id)) walk(c.id)
  }
  walk(top)
  return (ref) => { const at = folderOf(tree, ref); return at !== null && within.has(at) }
}

/** Whether the shard `ref` shows under the chip `folder` (null, or a folder gone: ALL, everything shows). */
export function inFolder(tree: FolderTree, ref: string, folder: string | null): boolean {
  return folderFilter(tree, folder)(ref)
}

/** The chip a list filters by: none while the folders are not read, so a chip kept from before never hides every shard. */
export function chipWhileRead(storage: FolderStorage, folder: string | null): string | null {
  return storage === 'loading' || storage === 'failed' ? null : folder
}

/** What the row shows for the chip on: where back goes (undefined at the top, where there is no back), and the chips past the one on. */
export function folderLevel(tree: FolderTree, folder: string | null): { here: string | null; up: string | null | undefined; inside: Array<{ id: string; name: string }> } {
  const here = folderHere(tree, folder)
  return {
    here,
    up: here === null ? undefined : parentOf(tree, here),
    inside: childrenOf(tree, here).map((f) => ({ id: f.id, name: f.name })),
  }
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
  const on = chipWhileRead(storage, value)
  // Once per tree and chip: the children are indexed once per tree (lib/shardFolders.ts childIndex).
  const level = useMemo(() => folderLevel(tree, on), [tree, on])
  const any = Object.keys(tree.folders).length > 0
  const change = useRef(onChange)
  change.current = onChange
  // A folder chosen that is gone from the tree read (deleted, here or in another tab): the caller's chip goes back to
  // ALL, not only the row, so nothing kept points at a folder that is not there. Only once the folders are truly read:
  // while they could not be (`readonly`: what was peeked at), a folder not seen is not known to be gone.
  const gone = value !== null && foldersWritable(storage) && !tree.folders[value]
  useEffect(() => { if (gone) change.current(null) }, [gone])
  // A step in or out redraws the row: focus goes to back, or to ALL at the top, so a keyboard is never dropped to the page.
  const backRef = useRef<HTMLButtonElement>(null)
  const hereRef = useRef<HTMLButtonElement>(null)
  const stepped = useRef(false)
  useEffect(() => {
    if (!stepped.current) return
    stepped.current = false
    ;(backRef.current ?? hereRef.current)?.focus?.()
  }, [level.here])
  const go = (id: string | null): void => {
    if (id !== level.here) stepped.current = true
    onChange(id)
  }
  // "Folders loading" only once the load has taken a while: most loads answer first, and nothing flashes.
  const slow = useSlowLoading(storage)
  const notRead = slow || storage === 'readonly' || storage === 'failed'
  if (!notRead && (!any || storage === 'loading')) return null
  if (storage === 'loading' || storage === 'failed' || !any) {
    return <div className={rowClass} role="tablist" aria-label="Folders">{notRead && <FolderNotice storage={storage} className="sfold__status--chips" />}</div>
  }
  const chip = (id: string | null, word: string, extra = '', title?: string, key: string = id ?? ''): JSX.Element => (
    <button key={key} ref={key === 'here' ? hereRef : undefined} type="button" role="tab" aria-selected={level.here === id} title={title} className={`${chipClass}${extra}${level.here === id ? ' is-on' : ''}`} onClick={() => go(id)}>{word}</button>
  )
  const upName = level.up === undefined ? '' : level.up === null ? 'ALL' : tree.folders[level.up]?.name ?? 'ALL'
  return (
    <div className="folderchips">
      {notRead && <FolderNotice storage={storage} className="sfold__status--chips" />}
      {/* Back and where you are stand still; only the folders past them scroll. Back is a way out of the tabs, not
          one of them, so it stands just outside the tab list. */}
      {level.up !== undefined && (
        <button ref={backRef} type="button" className={`${chipClass} folderchips__back`} aria-label={`Back to ${upName}`} title={`Back to ${upName}`} onClick={() => go(level.up ?? null)}>
          <ChevronLeft size={16} strokeWidth={2.5} aria-hidden />
        </button>
      )}
      <div className="folderchips__tabs" role="tablist" aria-label="Folders">
        {/* One chip in one place for where you are, ALL or a folder's name, so it never jumps. */}
        {level.here === null ? chip(null, 'ALL', ' folderchips__here', undefined, 'here') : chip(level.here, tree.folders[level.here].name, ' folderchips__here', pathOf(tree, level.here).join(' / '), 'here')}
        {/* Keyed on the level, so a new level starts scrolled to its first folder. */}
        {level.inside.length > 0 && (
          <div key={level.here ?? ''} className={`${rowClass} folderchips__inside`}>
            {level.inside.map((f) => chip(f.id, f.name))}
          </div>
        )}
      </div>
    </div>
  )
}
