/**
 * shardFolders.ts: the folder tree your shard lists are sorted into, as pure
 * data. Local only: nothing here is ever published, and the tree belongs to
 * the device, as the workshop library does: every identity on it sees the
 * same folders (store/useShardFolders.ts keeps one tree, in IndexedDB
 * through lib/shardFoldersDb.ts; owner ruling, 2026-11-19).
 *
 * A folder is a name and a parent; a shard is filed by its ref (a workshop
 * model's id, which is also the `d` of the object it publishes as) pointing at
 * a folder. Folders are only ever a view over the lists: deleting one never
 * touches a shard. Its shards and subfolders move up to its parent, or to the
 * top when it had none, and a shard whose folder is gone for any reason is
 * shown at the top (folderOf). The one exception is asked for by name:
 * 'purge' takes a folder and every folder under it out of the tree, with the
 * filings and deploy times of the shards that were in them, for a caller that
 * has deleted those shards itself, and saved that, first (the workshop's
 * DELETE CONTENTS).
 * The tree never deletes a shard. A tree read back damaged (a parent that is
 * missing, a loop of parents) is drawn with the broken folders at the top
 * rather than lost (parentOf).
 *
 * Every change is an op applied by applyOp, a pure function of the tree.
 * The store applies an op to the tree in memory at once and to the stored
 * tree inside one IndexedDB transaction, so two tabs changing the same tree
 * are applied one after the other to whatever the other left, not one
 * overwriting the other. That is why each op is checked against the tree it
 * lands on (a move into a folder another tab has since moved under it is
 * refused there), and why createFolderPath carries the ids it would create:
 * when the folder already exists in the tree it lands on, its new id becomes
 * an alias for the existing one, so a shard filed under it right after still
 * lands in the folder that was there.
 */

/** One folder. `parent` null is the top of the list. */
export interface Folder {
  id: string
  name: string
  parent: string | null
  /** When it was made, ms. */
  at: number
}

export interface FolderTree {
  folders: Record<string, Folder>
  /** Shard ref to the folder it is in. A ref absent here is at the top. */
  assign: Record<string, string>
  /** Folders shown folded. */
  collapsed: Record<string, true>
  /** A createFolderPath id that found its folder already made, to that folder. */
  alias: Record<string, string>
  /**
   * Shard ref to when it was last deployed from here, ms: the lists count a
   * deploy as an edit (newestFirst; arkinox, 2026-10-23). Nothing is published
   * and the shard's own event is not touched.
   */
  used?: Record<string, number>
}

/**
 * A folder path to make or find, with the shards to file in its last folder
 * when they sit at the top ('fileLoose'). Its ids work as a 'path' op's do.
 */
export interface LoosePath { ids: string[]; names: string[]; refs: string[] }

export type FolderOp = (
  | { op: 'create'; id: string; name: string; parent: string | null; at: number }
  | { op: 'path'; ids: string[]; names: string[]; at: number }
  | { op: 'rename'; id: string; name: string }
  | { op: 'move'; id: string; parent: string | null }
  | { op: 'delete'; id: string }
  | { op: 'purge'; id: string }
  | { op: 'assign'; refs: string[]; folder: string | null }
  | { op: 'collapse'; id: string; collapsed: boolean }
  | { op: 'use'; refs: string[]; at: number }
  /**
   * File each shard named here in its path's last folder, making the path
   * when needed, but only a shard that sits at the top in the tree it lands
   * on: one already filed is never moved. For an import that finds a shard
   * it skips or updates loose at the top, and for REBUILD FOLDERS FROM SHARD
   * PATHS, which also asks for a backup first (`backup`).
   */
  | { op: 'fileLoose'; paths: LoosePath[]; at: number; backup?: true }
) & {
  /**
   * The user asked for this drop: DELETE on a folder, DELETE CONTENTS, or a
   * move of shards to the top. Without it an op that would take away any
   * folder, or more than DROP_GUARD_FILINGS filings, is refused (guardOp).
   */
  confirmed?: true
}

/** The longest folder name kept, as a shard's name is capped (useWorkshop rename). */
export const MAX_NAME = 64

export const EMPTY_TREE: FolderTree = Object.freeze({ folders: {}, assign: {}, collapsed: {}, alias: {} }) as FolderTree

/** A folder name as kept: trimmed, inner runs of space made one, capped. Empty means no name. */
export function cleanName(name: string): string {
  return name.replace(/\s+/g, ' ').trim().slice(0, MAX_NAME)
}

/** A fresh folder id. */
export function newFolderId(): string {
  const c = (globalThis as { crypto?: Crypto }).crypto
  if (c?.randomUUID) return `f-${c.randomUUID()}`
  return `f-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`
}

/** The folder an id names now: itself, or what its alias found; null when there is none. */
export function canonical(tree: FolderTree, id: string | null | undefined): string | null {
  let at = id ?? null
  for (let hops = 0; at !== null && hops < 8; hops += 1) {
    if (tree.folders[at]) return at
    at = tree.alias[at] ?? null
  }
  return null
}

/**
 * The parent a folder is drawn under: its own when that exists and the chain
 * above it reaches the top without coming back round, else the top. A stored
 * tree should never hold a loop (move refuses one), but a damaged one is
 * drawn rather than lost.
 */
export function parentOf(tree: FolderTree, id: string): string | null {
  const parent = tree.folders[id]?.parent ?? null
  if (parent === null || !tree.folders[parent]) return null
  // Only a loop back to this folder lifts it; a loop higher up lifts the
  // folders in that loop, and this one stays under its parent.
  const seen = new Set<string>()
  for (let at: string | null = parent; at !== null; at = tree.folders[at]?.parent ?? null) {
    if (at === id) return null
    if (seen.has(at) || !tree.folders[at]) return parent
    seen.add(at)
  }
  return parent
}

/** Whether `id` is `ancestor` or sits anywhere under it. */
export function isWithin(tree: FolderTree, id: string | null, ancestor: string): boolean {
  const seen = new Set<string>()
  for (let at = id; at !== null && !seen.has(at); at = parentOf(tree, at)) {
    if (at === ancestor) return true
    seen.add(at)
  }
  return false
}

/** The folder a shard is shown in: the one it was filed in when that still exists, else the top (null). */
export function folderOf(tree: FolderTree, ref: string): string | null {
  const id = tree.assign[ref]
  return id && tree.folders[id] ? id : null
}

/** A folder's names from the top down. */
export function pathOf(tree: FolderTree, id: string | null): string[] {
  const out: string[] = []
  const seen = new Set<string>()
  for (let at = id; at !== null && tree.folders[at] && !seen.has(at); at = parentOf(tree, at)) {
    seen.add(at)
    out.unshift(tree.folders[at].name)
  }
  return out
}

/** The folders directly under `parent`, by name. */
export function childrenOf(tree: FolderTree, parent: string | null): Folder[] {
  return childIndex(tree).get(parent) ?? []
}

/**
 * Every folder's children, sorted, worked out once per tree: the lists ask
 * for children folder by folder, and scanning every folder each time grew
 * with the square of the folder count (review of PR 449).
 */
const indexes = new WeakMap<FolderTree, Map<string | null, Folder[]>>()
function childIndex(tree: FolderTree): Map<string | null, Folder[]> {
  let index = indexes.get(tree)
  if (index) return index
  index = new Map()
  for (const f of Object.values(tree.folders)) {
    const p = parentOf(tree, f.id)
    const list = index.get(p)
    if (list) list.push(f)
    else index.set(p, [f])
  }
  // Frozen: childrenOf hands these out, and they are shared by every caller of the same tree.
  for (const [p, list] of index) index.set(p, Object.freeze(list.sort(byName)) as Folder[])
  indexes.set(tree, index)
  return index
}

function byName(a: Folder, b: Folder): number {
  return a.name.localeCompare(b.name, undefined, { numeric: true, sensitivity: 'base' }) || a.id.localeCompare(b.id)
}

/** Every folder in drawing order with its depth, for a chooser. `skip` leaves out a folder and everything under it. */
export function flatFolders(tree: FolderTree, skip?: string): Array<{ folder: Folder; depth: number }> {
  const out: Array<{ folder: Folder; depth: number }> = []
  const walk = (parent: string | null, depth: number): void => {
    for (const f of childrenOf(tree, parent)) {
      if (f.id === skip) continue
      out.push({ folder: f, depth })
      walk(f.id, depth + 1)
    }
  }
  walk(null, 0)
  return out
}

/** A folder in a drawn list: what is in it, folders first. */
export interface FolderNode<T> {
  folder: Folder
  folders: FolderNode<T>[]
  items: T[]
  /** Every item in it and under it. */
  count: number
}

/** What a drawn folder holds at any depth: every item, and how many folders are under it (itself left out). */
export function contentsOf<T>(node: FolderNode<T>): { items: T[]; folders: number } {
  const items: T[] = []
  let folders = 0
  const walk = (n: FolderNode<T>): void => {
    for (const i of n.items) items.push(i)
    for (const f of n.folders) { folders += 1; walk(f) }
  }
  walk(node)
  return { items, folders }
}

/**
 * The list as drawn: the folders at the top with what is in each, and the
 * items in no folder (or in one that is gone). Items keep the order they
 * came in, inside each folder, so a list sorted newest first stays so.
 */
export function buildTree<T>(tree: FolderTree, items: readonly T[], refOf: (item: T) => string): { folders: FolderNode<T>[]; items: T[] } {
  const inFolder = new Map<string | null, T[]>()
  for (const item of items) {
    const at = folderOf(tree, refOf(item))
    const list = inFolder.get(at)
    if (list) list.push(item)
    else inFolder.set(at, [item])
  }
  const node = (folder: Folder): FolderNode<T> => {
    const folders = childrenOf(tree, folder.id).map(node)
    const own = inFolder.get(folder.id) ?? []
    return { folder, folders, items: own, count: own.length + folders.reduce((n, f) => n + f.count, 0) }
  }
  return { folders: childrenOf(tree, null).map(node), items: inFolder.get(null) ?? [] }
}

/**
 * The tree after one op, or the same tree when the op changes nothing or is
 * refused (an empty name, a folder that is not there, a move into itself or
 * under itself).
 */
export function applyOp(tree: FolderTree, op: FolderOp): FolderTree {
  // An id createFolderPath handed out may be an alias of the folder it found:
  // every op on a folder acts on that folder.
  if (op.op === 'rename' || op.op === 'move' || op.op === 'delete' || op.op === 'purge' || op.op === 'collapse') {
    const id = canonical(tree, op.id)
    if (id === null) return tree
    if (id !== op.id) return applyOp(tree, { ...op, id })
  }
  switch (op.op) {
    case 'create': {
      const name = cleanName(op.name)
      if (!name || tree.folders[op.id]) return tree
      return { ...tree, folders: { ...tree.folders, [op.id]: { id: op.id, name, parent: canonical(tree, op.parent), at: op.at } } }
    }
    case 'path': {
      let folders = tree.folders
      let alias = tree.alias
      let parent: string | null = null
      const n = Math.min(op.ids.length, op.names.length)
      for (let i = 0; i < n; i += 1) {
        const name = cleanName(op.names[i])
        if (!name) continue
        const id = op.ids[i]
        const view: FolderTree = { ...tree, folders, alias }
        const have: Folder | undefined = folders[id] ? folders[id] : childrenOf(view, parent).find((f) => f.name === name)
        if (have) {
          if (have.id !== id) alias = { ...alias, [id]: have.id }
          parent = have.id
        } else {
          folders = { ...folders, [id]: { id, name, parent, at: op.at } }
          parent = id
        }
      }
      return folders === tree.folders && alias === tree.alias ? tree : { ...tree, folders, alias }
    }
    case 'rename': {
      const f = tree.folders[op.id]
      const name = cleanName(op.name)
      if (!f || !name || name === f.name) return tree
      return { ...tree, folders: { ...tree.folders, [op.id]: { ...f, name } } }
    }
    case 'move': {
      const f = tree.folders[op.id]
      if (!f) return tree
      const parent = op.parent === null ? null : canonical(tree, op.parent)
      // A named parent that is not there is refused, not read as the top.
      if (op.parent !== null && parent === null) return tree
      if (parent !== null && isWithin(tree, parent, op.id)) return tree
      if (parent === f.parent) return tree
      return { ...tree, folders: { ...tree.folders, [op.id]: { ...f, parent } } }
    }
    case 'delete': {
      if (!tree.folders[op.id]) return tree
      const up = parentOf(tree, op.id)
      const folders: Record<string, Folder> = {}
      for (const f of Object.values(tree.folders)) {
        if (f.id === op.id) continue
        folders[f.id] = f.parent === op.id ? { ...f, parent: up } : f
      }
      const assign: Record<string, string> = {}
      for (const [ref, at] of Object.entries(tree.assign)) {
        if (at !== op.id) assign[ref] = at
        else if (up !== null) assign[ref] = up
      }
      const alias: Record<string, string> = {}
      for (const [from, to] of Object.entries(tree.alias)) {
        if (to !== op.id) alias[from] = to
        else if (up !== null) alias[from] = up
      }
      const { [op.id]: _gone, ...collapsed } = tree.collapsed
      return { ...tree, folders, assign, collapsed, alias }
    }
    case 'purge': {
      if (!tree.folders[op.id]) return tree
      const gone = new Set(Object.keys(tree.folders).filter((id) => isWithin(tree, id, op.id)))
      const folders: Record<string, Folder> = {}
      for (const f of Object.values(tree.folders)) if (!gone.has(f.id)) folders[f.id] = f
      const assign: Record<string, string> = {}
      const refs = new Set<string>()
      for (const [ref, at] of Object.entries(tree.assign)) {
        if (gone.has(at)) refs.add(ref)
        else assign[ref] = at
      }
      const alias: Record<string, string> = {}
      for (const [from, to] of Object.entries(tree.alias)) if (!gone.has(to)) alias[from] = to
      const collapsed: Record<string, true> = {}
      for (const id of Object.keys(tree.collapsed)) if (!gone.has(id)) collapsed[id] = true
      let used = tree.used
      if (used && [...refs].some((r) => r in used!)) {
        const kept: Record<string, number> = {}
        for (const [ref, at] of Object.entries(used)) if (!refs.has(ref)) kept[ref] = at
        used = kept
      }
      return { ...tree, folders, assign, collapsed, alias, used }
    }
    case 'assign': {
      const to = canonical(tree, op.folder)
      // A named folder that is not there is refused, not read as the top, as a move is.
      if (op.folder !== null && to === null) return tree
      let assign = tree.assign
      for (const ref of op.refs) {
        if (!ref) continue
        if (to === null) {
          if (ref in assign) { const { [ref]: _out, ...rest } = assign; assign = rest }
        } else if (assign[ref] !== to) {
          assign = { ...assign, [ref]: to }
        }
      }
      return assign === tree.assign ? tree : { ...tree, assign }
    }
    case 'collapse': {
      if (!tree.folders[op.id] || !!tree.collapsed[op.id] === op.collapsed) return tree
      if (op.collapsed) return { ...tree, collapsed: { ...tree.collapsed, [op.id]: true } }
      const { [op.id]: _open, ...collapsed } = tree.collapsed
      return { ...tree, collapsed }
    }
    case 'use': {
      // The later time wins, so the same op landing twice (another tab, a replay) changes nothing.
      let used = tree.used
      for (const ref of op.refs) if (ref && Number.isFinite(op.at) && !((used?.[ref] ?? 0) >= op.at)) used = { ...used, [ref]: op.at }
      return used === tree.used ? tree : { ...tree, used }
    }
    case 'fileLoose': {
      let t = tree
      for (const p of op.paths) {
        // Only what sits at the top here; a path is made only for a shard that goes in it.
        const refs = p.refs.filter((r) => r && folderOf(t, r) === null)
        if (refs.length === 0) continue
        let last: string | null = null
        const n = Math.min(p.ids.length, p.names.length)
        for (let i = 0; i < n; i += 1) if (cleanName(p.names[i])) last = p.ids[i]
        if (last === null) continue
        t = applyOp(t, { op: 'path', ids: p.ids, names: p.names, at: op.at })
        t = applyOp(t, { op: 'assign', refs, folder: last })
      }
      return t
    }
  }
}

/**
 * The most filings one op may take away without the user asking for it
 * (FolderOp `confirmed`). Any folder taken away needs the ask too.
 */
export const DROP_GUARD_FILINGS = 5

/** What an op takes away from a tree: folders gone, shards no longer filed, and whether every folder gone held nothing. */
export function dropsOf(before: FolderTree, after: FolderTree): { folders: number; filings: number; emptyOnly: boolean } {
  const gone = Object.keys(before.folders).filter((id) => !after.folders[id])
  let filings = 0
  const held = new Set<string>()
  for (const ref of Object.keys(before.assign)) {
    const at = folderOf(before, ref)
    if (at === null) continue
    held.add(at)
    if (folderOf(after, ref) === null) filings += 1
  }
  const emptyOnly = gone.every((id) => !held.has(id) && childrenOf(before, id).length === 0)
  return { folders: gone.length, filings, emptyOnly }
}

/** Why a backup of the tree is kept: the op that dropped from it, the first merge of the old rows, or a rebuild. */
export type BackupReason = 'delete' | 'purge' | 'assign' | 'merge' | 'rebuild'

/**
 * An op as the store and the database apply it: the tree after it, whether
 * it was refused, and whether the tree before it should be kept as a backup.
 * Refused: it would take away a folder, or more than DROP_GUARD_FILINGS
 * filings, and the user did not ask for that (`confirmed`). This is what
 * keeps a tree read wrong, or a stale tab, from wiping the stored folders.
 * A confirmed drop is backed up first, unless all it takes away is folders
 * with nothing in them (those are not worth one of the few backups kept).
 */
export function guardOp(tree: FolderTree, op: FolderOp): { tree: FolderTree; refused: boolean; backup: BackupReason | null } {
  const next = applyOp(tree, op)
  if (next === tree) return { tree, refused: false, backup: null }
  if (op.op === 'fileLoose') return { tree: next, refused: false, backup: op.backup ? 'rebuild' : null }
  // Only these can take a folder or a filing away; every other op only adds or moves.
  if (op.op !== 'delete' && op.op !== 'purge' && !(op.op === 'assign' && op.folder === null)) return { tree: next, refused: false, backup: null }
  const d = dropsOf(tree, next)
  if (d.folders === 0 && d.filings <= DROP_GUARD_FILINGS) return { tree: next, refused: false, backup: null }
  if (!op.confirmed) return { tree, refused: true, backup: null }
  return { tree: next, refused: false, backup: d.filings === 0 && d.emptyOnly ? null : op.op }
}

/**
 * The folder path a zip import filed a shard in, read back from its id, as
 * far as the id can say it (lib/shardZip.ts kitIds). A zip whose every file
 * sits under a top folder gives each piece its path without the extension
 * ('maze-kit/forest/oak'), and the import files it in that path's folders, so
 * the folders are every part of the id but the last. A zip with files at its
 * top puts the zip's own name in front instead ('trees/oak'), and files a
 * piece in its folder inside the zip without that name: none at all for a
 * file at the top. One slash can be either ('trees/oak' is a file in the top
 * folder trees, or oak.json at the top of trees.zip), so an id with a single
 * slash names no path here: a folder named after a zip is never made where
 * the import made none (review of #1151). Two or more slashes name the path
 * of the first kind; rebuildable leaves out the kits that show the second.
 */
export function pathFromRef(ref: string): string[] {
  const parts = ref.split('/')
  if (parts.length < 3) return []
  return parts.slice(0, -1).map(cleanName).filter((n) => n !== '')
}

/**
 * The shards REBUILD FOLDERS FROM SHARD PATHS would file: at the top, with a
 * zip path for an id (pathFromRef), and not of a kit whose ids show a zip
 * with files at its top. `refs` is the whole list, which is what shows that:
 * such a zip always brings at least one piece with a single slash in its id,
 * and under it a piece's id carries the zip's name the import never filed
 * under, so none of that kit's shards is offered.
 */
export function rebuildable(tree: FolderTree, refs: readonly string[]): string[] {
  const loose = new Set<string>()
  for (const r of refs) { const parts = r.split('/'); if (parts.length === 2) loose.add(parts[0]) }
  return refs.filter((r) => folderOf(tree, r) === null && !loose.has(r.split('/')[0]) && pathFromRef(r).length > 0)
}

/**
 * A list of shards newest first, as every list of them is sorted: by when each
 * was last edited or last deployed from here, whichever is later. Ties keep the
 * order they came in. `editedAt` is in ms.
 */
export function newestFirst<T>(items: readonly T[], refOf: (item: T) => string, editedAt: (item: T) => number, used: Readonly<Record<string, number>> | undefined): T[] {
  const at = (item: T): number => Math.max(editedAt(item) || 0, used?.[refOf(item)] ?? 0)
  return items.map((item) => ({ item, at: at(item) })).sort((a, b) => b.at - a.at).map((x) => x.item)
}

/** The ops in order. */
export function applyOps(tree: FolderTree, ops: readonly FolderOp[]): FolderTree {
  return ops.reduce(applyOp, tree)
}

/**
 * A tree read back from storage, as this app can use it: anything that is
 * not a folder, a filing, a fold or a deploy time is dropped, never the whole tree.
 */
export function normalizeTree(raw: unknown): FolderTree {
  const r = raw as Partial<Record<keyof FolderTree, unknown>> | null
  if (!r || typeof r !== 'object') return EMPTY_TREE
  const folders: Record<string, Folder> = {}
  if (r.folders && typeof r.folders === 'object') {
    for (const [id, v] of Object.entries(r.folders as Record<string, unknown>)) {
      const f = v as Partial<Folder> | null
      if (!f || typeof f !== 'object' || f.id !== id || typeof f.name !== 'string') continue
      const name = cleanName(f.name)
      if (!name) continue
      // Whatever a later build keeps on a folder is kept as it was.
      folders[id] = { ...f, id, name, parent: typeof f.parent === 'string' ? f.parent : null, at: typeof f.at === 'number' ? f.at : 0 }
    }
  }
  const strings = (v: unknown): Record<string, string> => {
    const out: Record<string, string> = {}
    if (v && typeof v === 'object') for (const [k, s] of Object.entries(v as Record<string, unknown>)) if (typeof s === 'string') out[k] = s
    return out
  }
  const collapsed: Record<string, true> = {}
  if (r.collapsed && typeof r.collapsed === 'object') for (const [k, v] of Object.entries(r.collapsed as Record<string, unknown>)) if (v === true) collapsed[k] = true
  const used: Record<string, number> = {}
  if (r.used && typeof r.used === 'object') for (const [k, v] of Object.entries(r.used as Record<string, unknown>)) if (typeof v === 'number' && Number.isFinite(v)) used[k] = v
  return { folders, assign: strings(r.assign), collapsed, alias: strings(r.alias), used }
}

/** How many shards a tree files in a folder that still exists. */
export function filingCount(tree: FolderTree): number {
  let n = 0
  for (const ref of Object.keys(tree.assign)) if (folderOf(tree, ref) !== null) n += 1
  return n
}

/**
 * One tree out of several, losing no folder and no filing: how the folders
 * each identity kept on this device became the device's one tree (owner
 * ruling, 2026-11-19: the workshop is a local repository of SNO on the
 * device, and its folders must not disappear on a switch).
 *
 * The rule, in order:
 * 1. Start from the tree that files the most shards (filingCount); on a tie,
 *    the one with more folders, then the earlier in `trees`.
 * 2. Take each other tree in the same order. Each of its folders, parents
 *    first, joins the folder already there by the same path (the same names
 *    from the top), or is added under its parent's place, with its own id
 *    (a new one only if that id is taken) and its fold.
 * 3. A shard keeps the filing of the first tree, in that order, that files
 *    it: a shard filed in different folders by different identities stays
 *    where the identity with the most filings put it.
 * 4. When each shard was last deployed (sorting only): the latest of any tree.
 * Nothing is dropped: every folder of every tree is in the result, by its
 * own id or joined to one of the same path (its old id then an alias of
 * that folder, when free), and every filing names a folder of the result.
 */
export function mergeTrees(trees: readonly FolderTree[]): FolderTree {
  const order = trees
    .map((tree, index) => ({ tree, index, filings: filingCount(tree), folders: Object.keys(tree.folders).length }))
    .sort((a, b) => b.filings - a.filings || b.folders - a.folders || a.index - b.index)
    .map((t) => t.tree)
  if (order.length === 0) return EMPTY_TREE
  const base = order[0]
  const folders: Record<string, Folder> = { ...base.folders }
  const assign: Record<string, string> = { ...base.assign }
  const collapsed: Record<string, true> = { ...base.collapsed }
  const alias: Record<string, string> = { ...base.alias }
  const used: Record<string, number> = { ...(base.used ?? {}) }
  /** The merged folder under `parent` named `name`, as the merged tree stands now. */
  const childNamed = (parent: string | null, name: string): string | null => {
    const view: FolderTree = { folders, assign, collapsed, alias }
    for (const f of Object.values(folders)) if (f.name === name && parentOf(view, f.id) === parent) return f.id
    return null
  }
  for (const tree of order.slice(1)) {
    const map = new Map<string, string>()
    // Parents first: a folder's path is one longer than its parent's.
    const theirs = Object.values(tree.folders).sort((a, b) => pathOf(tree, a.id).length - pathOf(tree, b.id).length)
    for (const f of theirs) {
      const up = parentOf(tree, f.id)
      const parent = up === null ? null : map.get(up) ?? null
      const same = childNamed(parent, f.name)
      const id = same ?? (folders[f.id] || alias[f.id] ? newFolderId() : f.id)
      if (same === null) {
        folders[id] = { ...f, id, parent }
        if (tree.collapsed[f.id]) collapsed[id] = true
      }
      // Its old id still names it, when that id is free (review of #822).
      if (id !== f.id && !folders[f.id] && !alias[f.id]) alias[f.id] = id
      map.set(f.id, id)
    }
    for (const [from, to] of Object.entries(tree.alias)) {
      const target = canonical(tree, to)
      const mapped = target === null ? undefined : map.get(target)
      if (mapped && !folders[from] && !alias[from]) alias[from] = mapped
    }
    const merged: FolderTree = { folders, assign, collapsed, alias }
    for (const ref of Object.keys(tree.assign)) {
      const at = folderOf(tree, ref)
      if (at === null || folderOf(merged, ref) !== null) continue
      const mapped = map.get(at)
      if (mapped) assign[ref] = mapped
    }
    for (const [ref, at] of Object.entries(tree.used ?? {})) if (!(used[ref] >= at)) used[ref] = at
  }
  return { folders, assign, collapsed, alias, used }
}
