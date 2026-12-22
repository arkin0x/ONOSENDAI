/**
 * ShardFolders.tsx - the folders every shard list is sorted into: the
 * workshop MENU's SHARDS, PLACE OBJECT's MINE, the chest composer's + SHARD
 * and STAMP's objects. One component over one store (store/useShardFolders.ts),
 * so the lists show the same folders and behave the same.
 *
 * It renders into the caller's own <ul>: a bar (+ FOLDER, SELECT), then the
 * folders, then the shards in no folder. Each shard row is still the
 * caller's own <li>, drawn by `row`; the kit it is handed adds what a row
 * needs to be filed: drag props for its <li> and one small tool, MOVE TO
 * FOLDER, or a checkbox while SELECT is on. Dragging is for a mouse; the
 * tool works everywhere, phones included.
 *
 * A folder's head folds it (the fold is kept), and holds RENAME, NEW FOLDER
 * inside it, MOVE and DELETE. Deleting never touches a shard: what was in
 * the folder moves up to its parent. The one exception is the workshop's own
 * list, which hands in `deleteContents`: there DELETE's confirmation has one
 * switch, off each time it opens, that deletes the folder's contents too,
 * every shard and folder under it at any depth, in one step (arkinox,
 * 2026-10-25: "i need an option to actually delete a folder and everything
 * in it"). The pickers never get it.
 *
 * A list with a search box hands in what is typed (`query`): the list then
 * shows only the matches and the folders on the way to them, opened for the
 * search alone, and the row kit's `mark` marks the matched part of a name
 * (lib/shardSearch.ts; arkinox, 2026-11-16).
 *
 * Folders not read are never drawn as no folders (owner, 2026-12-05: every
 * folder gone, 1000+ shards at the top, when the database did not answer).
 * While they load, the bar says "Folders loading" over the shards drawn flat,
 * so a list is usable at once (review of #1151); when they could not be read
 * it says so, with RETRY, over the tree peeked at on disk or over the shards
 * alone. Either way every tool that changes a folder or a filing is off
 * (store/useShardFolders.ts foldersWritable). The workshop's own list
 * (`rebuild`) also offers REBUILD FOLDERS FROM SHARD PATHS while shards that
 * came from a zip sit at the top, with a ✕ that puts it away for the session.
 */

import { Fragment, useEffect, useMemo, useRef, useState, type DragEvent, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { ChevronDown, ChevronRight, ChevronsDownUp, ChevronsUpDown, Folder as FolderIcon, FolderInput, FolderPlus, FolderTree as FolderTreeIcon, Pencil, RotateCw, X } from 'lucide-react'
import { EMPTY_TREE, buildTree, canonical, contentsOf, flatFolders, newestFirst, parentOf, folderOf, isWithin, pathOf, rebuildable, type FolderNode, type FolderTree } from '../lib/shardFolders'
import { foldersWritable, useShardFolders, type FolderStorage } from '../store/useShardFolders'
import { useEscape } from '../hooks/useEscape'
import { ConfirmModal } from './ConfirmModal'
import { Field, Switch } from './ui/Switch'
import { ModalClose } from './ui/ModalClose'
import { Highlight, highlighter } from './ui/SearchField'
import { NO_FOLDS, filterTree, searchKey, type SearchFolds } from '../lib/shardSearch'

/** The drag payload's type, so a file dragged onto the workshop is never read as a shard. */
const DRAG_TYPE = 'application/x-onosendai-folder-item'

type Dragged = { kind: 'shards'; refs: string[] } | { kind: 'folder'; id: string }

/** What a shard row is handed to be filed. */
export interface RowKit {
  /** Spread on the row's <li>. */
  drag: {
    draggable?: boolean
    onDragStart?: (e: DragEvent) => void
    onDragEnd?: () => void
  }
  /** MOVE TO FOLDER, or the row's checkbox while selecting. */
  tool: JSX.Element
  /**
   * Whether SELECT is on. A tap on the row itself should then pick it or let
   * it go (`toggle`), as its checkbox does, and not open it: opening may take
   * the list away, and the picks with it (review of PR 631).
   */
  selecting: boolean
  /** Whether the row is picked, while selecting. */
  picked: boolean
  /** Pick the row, or let it go. */
  toggle: () => void
  /** The row's name with the part the search matched marked (the name as it is with no search). */
  mark: (text: string) => ReactNode
}

interface Props<T> {
  items: readonly T[]
  refOf: (item: T) => string
  nameOf: (item: T) => string
  /** The caller's own row, an <li>; put kit.drag on it and kit.tool inside it. */
  row: (item: T, kit: RowKit) => JSX.Element
  /**
   * Where the list's own shards can be deleted (the workshop's MENU, and
   * nowhere else): a folder's DELETE then offers to delete what is in it too.
   */
  deleteContents?: DeleteContents
  /**
   * The search typed under the list (ui/SearchField). While it holds text the
   * list shows only what matches and the folders on the way to it, opened
   * for the search alone (lib/shardSearch.ts): the folds kept in the store are
   * never touched, so clearing it puts every folder back as it was.
   */
  query?: string
  /**
   * The folds tapped while a search is on, kept by the caller rather than
   * here, so they outlive the list (PLACE OBJECT, hud/stash.ts `pickFolds`).
   * Without it they are the list's own, dropped when it unmounts.
   */
  keptFolds?: { folds: SearchFolds; set: (folds: SearchFolds) => void }
  /**
   * The workshop's own list: REBUILD FOLDERS FROM SHARD PATHS shows while
   * shards whose ids are zip paths sit at the top (store/useShardFolders.ts
   * rebuildFromPaths).
   */
  rebuild?: boolean
}

/** What a list says in place of its folders while they are not read; null once they are. */
export function folderNotice(storage: FolderStorage): { text: string; retry: boolean } | null {
  if (storage === 'loading') return { text: 'Folders loading', retry: false }
  if (storage === 'readonly' || storage === 'failed') return { text: 'Folders could not be read', retry: true }
  return null
}

/** How long the folders may take to load before a list or a chip row says so. */
export const LOADING_SHOWN_AFTER_MS = 400

/** Whether the folders have been loading for longer than LOADING_SHOWN_AFTER_MS: most loads answer first, and nothing flashes. */
export function useSlowLoading(storage: FolderStorage): boolean {
  const [slow, setSlow] = useState(false)
  useEffect(() => {
    if (storage !== 'loading') { setSlow(false); return }
    const t = setTimeout(() => setSlow(true), LOADING_SHOWN_AFTER_MS)
    return () => clearTimeout(t)
  }, [storage])
  return storage === 'loading' && slow
}

/**
 * The line that says so, chamfered, the height of the bar's buttons, so nothing moves when it goes.
 * `quiet`: there, holding its place, but not shown (a load not yet slow).
 */
export function FolderNotice({ storage, className = '', quiet = false }: { storage: FolderStorage; className?: string; quiet?: boolean }): JSX.Element | null {
  const notice = folderNotice(storage)
  if (!notice) return null
  return (
    <>
      <span className={['sfold__status', 'chamfered', className, quiet ? 'is-quiet' : ''].filter(Boolean).join(' ')} role="status" aria-hidden={quiet || undefined}>{notice.text}</span>
      {notice.retry && (
        <button type="button" className="sfold__retry chamfered" onClick={() => { void useShardFolders.getState().load() }}>
          <RotateCw size={12} strokeWidth={2.25} aria-hidden /> RETRY
        </button>
      )}
    </>
  )
}

/** How a list deletes its shards, for DELETE CONTENTS. Local only: nothing is retracted. */
export interface DeleteContents {
  /** Delete these shards (by ref) in one step; resolves true once that is saved, false when the write failed. */
  remove: (refs: string[]) => Promise<boolean>
  /** How many of these are published (the publish ledger), for the note that they stay on relays. */
  published: (refs: readonly string[]) => number
}

/** A workshop model's ref and name, for the lists of models (stable, so the tree is not rebuilt every render). */
export const modelRef = (s: { id: string }): string => s.id
export const modelName = (s: { name: string }): string => s.name
export const modelEditedAt = (s: { updatedAt?: number }): number => s.updatedAt ?? 0

/**
 * `useNewestFirst`'s stability key, pure so a test can pin it down: equal
 * for two calls whose items carry the same ref and edited time in the same
 * order and whose `used` map holds the same entries, however different the
 * `items` array or the `used` object's own reference.
 *
 * JSON-encoded rather than joined with a plain separator: a ref is free text
 * in general (a folder path, a found object's address), so a separator
 * character inside one ref can read as the boundary between two items.
 * `["a@1|b",2]` and `["a",1],["b",2]`, joined on `@`/`|`, both read back as
 * `a@1|b@2`; JSON.stringify keeps the two apart because only it, not the
 * ref text, ever contributes an unescaped `"`, `[` or `,`.
 */
export function newestFirstKey<T>(items: readonly T[], refOf: (item: T) => string, editedAt: (item: T) => number, used: Readonly<Record<string, number>> | undefined): string {
  const usedKey = used ? Object.keys(used).sort().map((k) => [k, used[k]]) : []
  return JSON.stringify([items.map((i) => [refOf(i), editedAt(i)]), usedKey])
}

/**
 * A shard list in the order every one of them is drawn: last edited or last
 * deployed first, whichever is later (lib/shardFolders.ts newestFirst), so
 * the lists cannot drift apart. `refOf` and `editedAt` should be stable.
 *
 * Steadied against a re-render that hands back a fresh-but-equal `items`
 * array or `used` map (newestFirstKey, above): keyed on content rather than
 * on `items` and `used`'s own identity, a render that changed neither
 * reuses the exact array `newestFirst` returned last time, so nothing kept
 * in a list keyed on this array's identity (ShardFolders' rows, a parent's
 * memo) re-renders either, however often the caller itself re-renders
 * (arkinox, 2026-10-23: opening the workshop bench on a Maze Kit Basilica
 * piece and tapping it once, with a 138-shard library, re-sorted the whole
 * library on every one of ~280 re-renders that single tap set off in
 * Workshop.tsx, for seconds of blocked main thread, though neither a shard
 * nor a folder had changed).
 */
export function useNewestFirst<T>(items: readonly T[], refOf: (item: T) => string, editedAt: (item: T) => number, held: readonly string[] | null = null): T[] {
  const used = useShardFolders((s) => s.tree.used)
  const prev = useRef<{ key: string; held: readonly string[] | null; result: T[] } | null>(null)
  const key = newestFirstKey(items, refOf, editedAt, used)
  if (!prev.current || prev.current.key !== key || prev.current.held !== held) {
    const newest = newestFirst(items, refOf, editedAt, used)
    prev.current = { key, held, result: held ? heldOrder(newest, held, refOf) : newest }
  }
  return prev.current.result
}

/**
 * `items` in the order `order` names them (`held` above: PLACE OBJECT on the
 * way back from a pick, hud/stash.ts `pickOrder`); any not in it, a model
 * made since, go first as they came. One named there and since gone is not drawn.
 */
export function heldOrder<T>(items: readonly T[], order: readonly string[], refOf: (item: T) => string): T[] {
  const at = new Map(order.map((r, i) => [r, i]))
  const fresh = items.filter((s) => !at.has(refOf(s)))
  const kept = items.filter((s) => at.has(refOf(s))).sort((a, b) => at.get(refOf(a))! - at.get(refOf(b))!)
  return [...fresh, ...kept]
}

/** Whether there is a mouse to drag with: phones get the tool alone, so a long press stays a press. */
function canDrag(): boolean {
  return typeof window !== 'undefined' && typeof window.matchMedia === 'function' && window.matchMedia('(hover: hover) and (pointer: fine)').matches
}

function readDrag(e: DragEvent): Dragged | null {
  try {
    const d = JSON.parse(e.dataTransfer.getData(DRAG_TYPE)) as Dragged
    if (d.kind === 'shards' && Array.isArray(d.refs)) return d
    if (d.kind === 'folder' && typeof d.id === 'string') return d
  } catch { /* not ours */ }
  return null
}

/**
 * The folder being dragged, if one is: a drop target cannot read the drag's
 * data until the drop, and it needs to know sooner whether to light up.
 */
let draggingFolder: string | null = null

const ours = (e: DragEvent): boolean => Array.from(e.dataTransfer.types).includes(DRAG_TYPE)

/** What the chooser is moving: shards, or one folder. */
type Moving = { kind: 'shards'; refs: string[]; label: string } | { kind: 'folder'; id: string; label: string }

/** Open a folder and every folder above it, so a new folder is in sight to be named. */
function unfold(id: string | null): void {
  const f = useShardFolders.getState
  const t = f().tree
  for (let at = canonical(t, id), n = 0; at !== null && n < 64; at = parentOf(t, at), n += 1) if (t.collapsed[at]) f().setCollapsed(at, false)
}

/** Make a folder in `parent`, opening the way to it; its id, or null. */
export function makeFolder(parent: string | null): string | null {
  const f = useShardFolders.getState
  const id = f().createFolder(`Folder ${Object.keys(f().tree.folders).length + 1}`, parent)
  if (id) unfold(parent)
  return id
}

/**
 * Move what the chooser holds into `to`. A folded folder stays folded (arkinox, 2026-10-23).
 * Shards taken to the top are the user's ask (the drop guard's `confirmed`).
 */
export function moveTo(moving: Moving, to: string | null): void {
  if (moving.kind === 'shards') useShardFolders.getState().assignToFolder(moving.refs, to, to === null)
  else useShardFolders.getState().moveFolder(moving.id, to)
}

export function ShardFolders<T>({ items, refOf, nameOf, row, deleteContents, query = '', keptFolds, rebuild = false }: Props<T>): JSX.Element {
  const storage = useShardFolders((s) => s.storage)
  // Loading: the shards drawn flat, read only, under the bar's line (not a tree half made by early changes).
  const stored = useShardFolders((s) => s.tree)
  const tree = storage === 'loading' ? EMPTY_TREE : stored
  const writable = foldersWritable(storage)
  // "Folders loading" holds its place in the bar from the start, and shows once the load is slow.
  const slowLoad = useSlowLoading(storage)
  const rebuildHidden = useShardFolders((s) => s.rebuildHidden)
  // The device's folders, the same whoever is signed in (store/useShardFolders.ts).
  useEffect(() => {
    if (useShardFolders.getState().storage === 'loading') void useShardFolders.getState().load()
  }, [])
  const f = useShardFolders.getState

  const built = useMemo(() => buildTree(tree, items, refOf), [tree, items, refOf])
  const [selecting, setSelecting] = useState(false)
  const [picked, setPicked] = useState<ReadonlySet<string>>(new Set())
  const [moving, setMoving] = useState<Moving | null>(null)
  const [renaming, setRenaming] = useState<string | null>(null)
  const [deleting, setDeleting] = useState<string | null>(null)
  const [over, setOver] = useState<string | null>(null)
  const drag = useMemo(canDrag, [])

  // The search: what it shows, which folders it opens, and the folds tapped
  // while it is on, kept apart from the stored ones and dropped when the
  // search changes. A folder being named is kept in sight whatever its name.
  const key = searchKey(query)
  const searching = key !== ''
  const filtered = useMemo(() => (searching ? filterTree(built, key, nameOf, renaming) : null), [searching, built, key, nameOf, renaming])
  const [ownFolds, setOwnFolds] = useState<SearchFolds>(NO_FOLDS)
  const searchFolds = keptFolds?.folds ?? ownFolds
  const setSearchFolds = keptFolds?.set ?? setOwnFolds
  const folds = searchFolds.key === key ? searchFolds.open : {}
  const isOpen = (id: string): boolean => (filtered ? folds[id] ?? filtered.open.has(id) : !tree.collapsed[id])
  const setOpen = (id: string, open: boolean): void => {
    if (filtered) setSearchFolds({ key, open: { ...folds, [id]: open } })
    else f().setCollapsed(id, !open)
  }
  // COLLAPSE ALL / EXPAND ALL: one button over the folders shown (the search's matches while
  // it is on). Any folder drawn open makes it fold them all; otherwise it opens them all.
  // The fold goes where each tap on a folder's head goes (stored, or the search's own).
  const shown = (filtered ?? built).folders
  const everyShown = (nodes: FolderNode<T>[]): string[] => nodes.flatMap((n) => [n.folder.id, ...everyShown(n.folders)])
  // A nested folder is drawn only inside an open one, so the top ones decide.
  const anyOpen = shown.some((n) => isOpen(n.folder.id))
  const foldAll = (): void => {
    const ids = everyShown(shown)
    const open = !anyOpen
    if (filtered) setSearchFolds({ key, open: Object.fromEntries(ids.map((id) => [id, open])) })
    else for (const id of ids) if (!tree.collapsed[id] !== open) f().setCollapsed(id, !open)
  }
  const mark = useMemo(() => (searching ? highlighter(key) : (text: string): ReactNode => text), [searching, key])

  // A picked shard that left the list is no longer picked.
  const present = useMemo(() => new Set(items.map(refOf)), [items, refOf])
  const pickedNow = [...picked].filter((r) => present.has(r))

  const stopSelecting = (): void => { setSelecting(false); setPicked(new Set()) }
  const newFolder = (parent: string | null): void => {
    const id = makeFolder(parent)
    if (id) setRenaming(id)
  }
  // Folders that stop being writable (a read that failed) close whatever was changing them.
  useEffect(() => {
    if (writable) return
    setMoving(null); setDeleting(null); setRenaming(null); setSelecting(false); setPicked(new Set())
  }, [writable])
  // REBUILD FOLDERS FROM SHARD PATHS: only in the workshop's list, only while it would file something.
  const loose = useMemo(() => (rebuild && writable && !rebuildHidden ? rebuildable(tree, items.map(refOf)) : []), [rebuild, writable, rebuildHidden, tree, items, refOf])

  const dropOn = (folder: string | null) => (!writable ? {} : {
    onDragOver: (e: DragEvent) => {
      if (!ours(e)) return
      // A folder is never dropped into itself or under itself: no highlight, no drop.
      if (draggingFolder !== null && folder !== null && isWithin(f().tree, folder, draggingFolder)) return
      e.preventDefault()
      e.dataTransfer.dropEffect = 'move'
      if (over !== (folder ?? '')) setOver(folder ?? '')
    },
    onDragLeave: (e: DragEvent) => { if (!(e.currentTarget as Node).contains(e.relatedTarget as Node | null)) setOver(null) },
    onDrop: (e: DragEvent) => {
      if (!ours(e)) return
      e.preventDefault()
      e.stopPropagation()
      setOver(null)
      const d = readDrag(e)
      if (!d) return
      // Dropped on the bar: taken to the top, the user's ask.
      if (d.kind === 'shards') f().assignToFolder(d.refs, folder, folder === null)
      else if (d.id !== folder) f().moveFolder(d.id, folder)
    },
  })

  const startDrag = (e: DragEvent, d: Dragged): void => {
    e.stopPropagation()
    draggingFolder = d.kind === 'folder' ? d.id : null
    e.dataTransfer.setData(DRAG_TYPE, JSON.stringify(d))
    e.dataTransfer.effectAllowed = 'move'
  }

  const kitFor = (item: T): RowKit => {
    const ref = refOf(item)
    const toggle = (): void => setPicked((cur) => { const next = new Set(cur); if (next.has(ref)) next.delete(ref); else next.add(ref); return next })
    const tool = selecting ? (
      <input
        type="checkbox"
        className="sfold__check"
        checked={picked.has(ref)}
        onChange={(e) => { const next = new Set(picked); if (e.target.checked) next.add(ref); else next.delete(ref); setPicked(next) }}
        aria-label={`Select ${nameOf(item)}`}
      />
    ) : (
      <button className="sfold__mini" title={writable ? 'Move to a folder' : 'Folders could not be read'} aria-label={`Move ${nameOf(item)} to a folder`} disabled={!writable} onClick={() => setMoving({ kind: 'shards', refs: [ref], label: nameOf(item) })}>
        <FolderInput size={13} strokeWidth={2.25} aria-hidden />
      </button>
    )
    const kit = { tool, selecting, picked: selecting && picked.has(ref), toggle, mark }
    if (!drag || !writable) return { drag: {}, ...kit }
    return {
      ...kit,
      drag: {
        draggable: true,
        onDragStart: (e) => startDrag(e, { kind: 'shards', refs: selecting && picked.has(ref) ? pickedNow : [ref] }),
        onDragEnd: () => { draggingFolder = null; setOver(null) },
      },
    }
  }

  const rows = (list: readonly T[]): JSX.Element[] => list.map((item) => <Fragment key={refOf(item)}>{row(item, kitFor(item))}</Fragment>)

  const folderRow = (node: FolderNode<T>): JSX.Element => {
    const { folder } = node
    const open = isOpen(folder.id)
    const Chevron = open ? ChevronDown : ChevronRight
    return (
      <li key={folder.id} className={`sfold ${over === folder.id ? 'is-over' : ''}`}>
        <div
          className="sfold__head"
          draggable={drag && writable && renaming !== folder.id ? true : undefined}
          onDragStart={drag && writable ? (e) => startDrag(e, { kind: 'folder', id: folder.id }) : undefined}
          onDragEnd={() => { draggingFolder = null; setOver(null) }}
          {...dropOn(folder.id)}
        >
          {renaming === folder.id ? (
            <RenameField name={folder.name} onDone={(name) => { if (name !== null) f().renameFolder(folder.id, name); setRenaming(null) }} />
          ) : (
            <button className="sfold__toggle" aria-expanded={open} onClick={() => setOpen(folder.id, !open)} title={open ? 'Fold' : 'Unfold'}>
              <Chevron size={12} strokeWidth={2.25} aria-hidden />
              <FolderIcon size={12} strokeWidth={2.25} aria-hidden />
              <span className="sfold__name">{searching ? <Highlight text={folder.name} query={key} /> : folder.name}</span>
              <span className="sfold__count">{node.count}</span>
            </button>
          )}
          {renaming !== folder.id && (
            <>
              <button className="sfold__mini" title="Rename" aria-label={`Rename ${folder.name}`} disabled={!writable} onClick={() => setRenaming(folder.id)}><Pencil size={12} strokeWidth={2.25} aria-hidden /></button>
              <button className="sfold__mini" title="New folder inside" aria-label={`New folder inside ${folder.name}`} disabled={!writable} onClick={() => newFolder(folder.id)}><FolderPlus size={13} strokeWidth={2.25} aria-hidden /></button>
              <button className="sfold__mini" title="Move this folder" aria-label={`Move ${folder.name}`} disabled={!writable} onClick={() => setMoving({ kind: 'folder', id: folder.id, label: folder.name })}><FolderInput size={13} strokeWidth={2.25} aria-hidden /></button>
              <button
                className="sfold__mini sfold__mini--danger"
                title={deleteContents ? 'Delete folder' : 'Delete folder; what is in it moves up'}
                aria-label={`Delete ${folder.name}`}
                disabled={!writable}
                onClick={() => {
                  // Whether it is empty is asked of the whole folder, not of what a search shows of it.
                  const whole = filtered ? findNode(built.folders, folder.id) ?? node : node
                  if (whole.count === 0 && whole.folders.length === 0) f().deleteFolder(folder.id, true); else setDeleting(folder.id)
                }}
              ><X size={14} strokeWidth={2.25} aria-hidden /></button>
            </>
          )}
        </div>
        {open && (node.folders.length > 0 || node.items.length > 0) && (
          <ul className="sfold__kids">
            {node.folders.map(folderRow)}
            {rows(node.items)}
          </ul>
        )}
      </li>
    )
  }

  const asked = deleting ? tree.folders[deleting] : undefined
  const askedUp = asked ? (pathOf(tree, asked.parent).pop() ?? 'the top') : ''
  const askedNode = asked && deleteContents ? findNode(built.folders, asked.id) : undefined

  return (
    <>
      <li className={`sfold__bar ${over === '' ? 'is-over' : ''}`} {...dropOn(null)} title={drag && writable ? 'Drop here to take it out of its folder' : undefined}>
        {writable
          ? <button className="sfold__btn" onClick={() => newFolder(null)}><FolderPlus size={12} strokeWidth={2.25} aria-hidden /> FOLDER</button>
          : <FolderNotice storage={storage} quiet={storage === 'loading' && !slowLoad} />}
        {shown.length > 0 && (
          <button className="sfold__btn sfold__foldall" onClick={foldAll} title={anyOpen ? 'Collapse all folders' : 'Expand all folders'} aria-label={anyOpen ? 'Collapse all folders' : 'Expand all folders'}>
            {anyOpen ? <ChevronsDownUp size={13} strokeWidth={2.25} aria-hidden /> : <ChevronsUpDown size={13} strokeWidth={2.25} aria-hidden />}
          </button>
        )}
        {selecting ? (
          <>
            <button className="sfold__btn" disabled={pickedNow.length === 0} onClick={() => setMoving({ kind: 'shards', refs: pickedNow, label: `${pickedNow.length} shard${pickedNow.length === 1 ? '' : 's'}` })}>MOVE ({pickedNow.length})</button>
            <button className="sfold__btn" onClick={stopSelecting}>DONE</button>
          </>
        ) : (
          writable && items.length > 1 && <button className="sfold__btn" onClick={() => setSelecting(true)} title="Pick several to move together">SELECT</button>
        )}
      </li>
      {loose.length > 0 && !searching && (
        <li className="sfold__bar sfold__bar--rebuild">
          <button
            className="sfold__btn"
            title={`Files ${loose.length === 1 ? 'the 1 shard' : `the ${loose.length} shards`} at the top that came from a zip into the zip's folders. Shards already in a folder stay where they are.`}
            onClick={() => { f().rebuildFromPaths(items.map(refOf)) }}
          >
            <FolderTreeIcon size={12} strokeWidth={2.25} aria-hidden /> REBUILD FOLDERS FROM SHARD PATHS
          </button>
          <ModalClose className="sfold__rebuild-x" label="Hide for now" title="Hide this until the app is opened again" onClose={() => f().hideRebuild()} />
        </li>
      )}
      {(filtered ?? built).folders.map(folderRow)}
      {rows((filtered ?? built).items)}
      {filtered && filtered.folders.length === 0 && filtered.items.length === 0 && <li className="sfold__none" role="status">No matches</li>}
      {moving && (
        <FolderChooser
          tree={tree}
          moving={moving}
          current={moving.kind === 'folder' ? tree.folders[moving.id]?.parent ?? null : moving.refs.length === 1 ? folderOf(tree, moving.refs[0]) : undefined}
          onPick={(to) => {
            moveTo(moving, to)
            if (moving.kind === 'shards') stopSelecting()
            setMoving(null)
          }}
          onClose={() => setMoving(null)}
        />
      )}
      {asked && askedNode && deleteContents && (
        <DeleteFolder
          key={asked.id}
          node={askedNode}
          up={askedUp === 'the top' ? 'the top' : `"${askedUp}"`}
          refOf={refOf}
          deleteContents={deleteContents}
          onDone={() => setDeleting(null)}
        />
      )}
      {asked && !askedNode && (
        <ConfirmModal
          title={`Delete folder "${asked.name}"?`}
          body={<>No shard is deleted. What is in it moves up to {askedUp === 'the top' ? 'the top' : `"${askedUp}"`}.</>}
          confirmLabel="DELETE FOLDER"
          onConfirm={() => { f().deleteFolder(asked.id, true); setDeleting(null) }}
          onCancel={() => setDeleting(null)}
        />
      )}
    </>
  )
}

/** A folder drawn in the list, by id. */
function findNode<T>(nodes: readonly FolderNode<T>[], id: string): FolderNode<T> | undefined {
  for (const n of nodes) {
    if (n.folder.id === id) return n
    const under = findNode(n.folders, id)
    if (under) return under
  }
  return undefined
}

const counted = (n: number, one: string): string => `${n} ${one}${n === 1 ? '' : 's'}`

/** What DELETE's confirmation says, switch off or on. Pure, so a test can read it. */
export function deleteFolderCopy(all: boolean, up: string, shards: number, folders: number, published: number): { label: string; notes: string[]; confirmLabel: string; danger: boolean } {
  if (!all) return { label: `Preserve contents and expand to ${up}.`, notes: [], confirmLabel: 'DELETE FOLDER', danger: false }
  const notes = ['This cannot be undone.']
  if (published > 0) notes.push(published === 1 ? '1 is published: it stays on relays; RETRACT it separately.' : `${published} are published: they stay on relays; RETRACT them separately.`)
  return { label: `Delete contents: ${counted(shards, 'shard')} and ${counted(folders, 'folder')}`, notes, confirmLabel: 'DELETE FOLDER AND CONTENTS', danger: true }
}

/**
 * DELETE's yes. Off: the folder goes and what is in it moves up. On: the
 * shards in it at any depth go in one step, and only once that is saved do
 * the folder and every folder under it go, in one folder op. Shards and
 * folders live in two stores; were the folders taken first and the shard
 * write then failed with the tab closed before a retry, the shards would come
 * back on reload with their folders gone, hundreds loose at the top (review
 * of PR 509). A failed write leaves the folders, empty in this tab, and the
 * storage warning says why. Nothing is retracted or published. Resolves
 * whether the folders went.
 */
export async function deleteFolderNow<T>(node: FolderNode<T>, all: boolean, refOf: (item: T) => string, deleteContents: DeleteContents): Promise<boolean> {
  // Both are the user's ask, from the confirmation (the drop guard's `confirmed`).
  if (!all) { useShardFolders.getState().deleteFolder(node.folder.id, true); return true }
  // Folders not read: no shard is deleted either, so the two never come apart.
  if (!foldersWritable(useShardFolders.getState().storage)) return false
  let saved = false
  try { saved = await deleteContents.remove(contentsOf(node).items.map(refOf)) } catch { saved = false }
  if (saved) useShardFolders.getState().purgeFolder(node.folder.id, true)
  return saved
}

/**
 * DELETE on a folder of the workshop's own list: one confirmation with one
 * switch, off whenever it opens (it is remounted for each ask). Off, the
 * folder goes and what is in it moves up, as everywhere. On, the folder and
 * everything in it at any depth go (deleteFolderNow), and the button turns
 * red. The switch is never the focus, so it takes a deliberate tap. Wording
 * as arkinox gave it, 2026-10-25, his dash a colon.
 */
export function DeleteFolder<T>({ node, up, refOf, deleteContents, onDone }: {
  node: FolderNode<T>
  /** Where the contents move up to: a quoted folder name, or the top. */
  up: string
  refOf: (item: T) => string
  deleteContents: DeleteContents
  onDone: () => void
}): JSX.Element {
  const [all, setAll] = useState(false)
  const { items, folders } = useMemo(() => contentsOf(node), [node])
  const published = useMemo(() => (all ? deleteContents.published(items.map(refOf)) : 0), [all, items, refOf, deleteContents])
  const copy = deleteFolderCopy(all, up, items.length, folders, published)
  const id = `sfold-delete-contents-${node.folder.id}`
  return (
    <ConfirmModal
      title={`Delete folder "${node.folder.name}"?`}
      cardClassName="sfold__confirm"
      body={
        <Field id={id} label={copy.label} hint={copy.notes.length ? <>{copy.notes.map((n) => <span key={n} className="modal__line">{n}</span>)}</> : undefined}>
          <Switch id={id} checked={all} onCheckedChange={setAll} aria-label="Delete contents" />
        </Field>
      }
      confirmLabel={copy.confirmLabel}
      danger={copy.danger}
      onConfirm={() => { void deleteFolderNow(node, all, refOf, deleteContents); onDone() }}
      onCancel={onDone}
    />
  )
}

/** The name in place, typed over; Enter or leaving keeps it, Escape keeps the old one. */
function RenameField({ name, onDone }: { name: string; onDone: (name: string | null) => void }): JSX.Element {
  const [value, setValue] = useState(name)
  const ref = useRef<HTMLInputElement>(null)
  const done = useRef(false)
  const finish = (v: string | null): void => { if (done.current) return; done.current = true; onDone(v) }
  useEffect(() => { ref.current?.focus(); ref.current?.select() }, [])
  // Escape puts the old name back, and closes nothing behind it.
  useEscape('modal', true, () => finish(null))
  return (
    <input
      ref={ref}
      className="sfold__rename"
      value={value}
      maxLength={64}
      spellCheck={false}
      aria-label="Folder name"
      onChange={(e) => setValue(e.target.value)}
      onKeyDown={(e) => { if (e.key === 'Enter') finish(value) }}
      onBlur={() => finish(value)}
    />
  )
}

/**
 * MOVE TO FOLDER: every folder, indented, and the top; a folder being moved
 * leaves itself and everything under it out. A new folder can be made here
 * and the move goes into it.
 */
function FolderChooser({ tree, moving, current, onPick, onClose }: {
  tree: FolderTree
  moving: Moving
  /** Where it is now: null the top, undefined when several shards may be in several places. */
  current: string | null | undefined
  onPick: (folder: string | null) => void
  onClose: () => void
}): JSX.Element {
  useEscape('modal', true, onClose)
  const skip = moving.kind === 'folder' ? moving.id : undefined
  const list = flatFolders(tree, skip)
  const [name, setName] = useState('')
  const make = (): void => {
    const id = useShardFolders.getState().createFolder(name, null)
    if (id) onPick(id)
  }
  return createPortal(
    <div className="modal" role="dialog" aria-modal="true" aria-label="Move to a folder" onPointerDown={onClose}>
      <div className="modal__card sfold__chooser" onPointerDown={(e) => e.stopPropagation()}>
        <div className="login__head">
          <h2 className="modal__title">Move &quot;{moving.label}&quot;</h2>
          <ModalClose onClose={onClose} />
        </div>
        <ul className="sfold__choices">
          <li>
            <button className={`sfold__choice ${current === null ? 'is-on' : ''}`} disabled={current === null} onClick={() => onPick(null)}>TOP</button>
          </li>
          {list.map(({ folder, depth }) => {
            const here = current === folder.id
            const refused = moving.kind === 'folder' && isWithin(tree, folder.id, moving.id)
            return (
              <li key={folder.id}>
                <button className={`sfold__choice ${here ? 'is-on' : ''}`} style={{ paddingLeft: 10 + depth * 14 }} disabled={here || refused} onClick={() => onPick(folder.id)}>
                  <FolderIcon size={12} strokeWidth={2.25} aria-hidden /> {folder.name}
                </button>
              </li>
            )
          })}
        </ul>
        <div className="sfold__new">
          <input className="avatars__input login__input" value={name} maxLength={64} spellCheck={false} placeholder="New folder" aria-label="New folder name" onChange={(e) => setName(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') make() }} />
          <button className="secret__act login__act" disabled={!name.trim()} onClick={make}>MAKE AND MOVE</button>
        </div>
      </div>
    </div>,
    document.body,
  )
}
