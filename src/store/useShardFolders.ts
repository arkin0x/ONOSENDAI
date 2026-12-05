/**
 * useShardFolders.ts: the folders your shard lists are sorted into, the
 * device's, kept on this device only.
 *
 * The workshop is a local repository of SNO on the device, the same for
 * every identity, and so are its folders and when each shard was last
 * deployed (which only sorts the lists): a switch of identity never changes
 * them (owner ruling, 2026-11-19, after every folder vanished on a NEW
 * RANDOM KEY). Builds before kept one tree per identity; the first read
 * merges them into the device's (lib/shardFoldersDb.ts, mergeTrees).
 *
 * Every shard list (the workshop MENU, PLACE OBJECT's MINE, STAMP's objects)
 * draws through hud/ShardFolders.tsx over this store, so they all show the
 * same folders. The tree is pure data with pure ops (lib/shardFolders.ts),
 * one row in IndexedDB (lib/shardFoldersDb.ts). Nothing is published.
 *
 * A change shows at once: the op is applied to the tree in memory and queued
 * for the database, where it is applied to the stored tree in one
 * transaction (commitOps). What the database answers is the tree with every
 * op still queued applied on top (replay), so a slow write never makes an
 * earlier change flicker back. Another tab's commit is announced on a
 * BroadcastChannel, and this tab reads the stored tree again.
 *
 * Not read is never shown as no folders (owner, 2026-12-05: every folder gone
 * on his laptop, 1000+ shards at the top, after the database did not open in
 * time and the store fell back to an empty tree for the session). `storage`
 * says where the tree stands: 'loading' until the first read answers;
 * 'indexeddb' read and kept; 'readonly' when the read did not answer but the
 * row on disk could still be peeked at, shown and never written; 'failed'
 * when nothing could be read; and 'memory' only where the browser has no
 * IndexedDB at all, so no stored tree can exist. A failure is never kept: the
 * store opens again on the next load(), when the tab is shown, on RETRY, and
 * on its own every little while (folderTiming) until a read answers. While
 * the tree is not read (foldersWritable false), every change is refused, a
 * fold excepted (kept for the session), and the lists say so
 * (hud/ShardFolders.tsx).
 *
 * A deploy is kept here too (markUsed): when each shard was last deployed,
 * which the lists sort by as they sort by an edit.
 *
 * For code that files shards (the zip import): createFolderPath(['maze-kit',
 * 'forest']) makes or finds that path and returns the last folder's id, and
 * assignToFolder(ref, id) files a shard by its workshop model id. Both act at
 * once; flush() resolves when they have reached the database. fileLoose files
 * shards only where they sit at the top, and whenFoldersLoaded() says when
 * the tree is read and may be changed (the import holds its filing until then).
 */

import { create } from 'zustand'
import { describeError } from '../lib/secrets/db'
import { EMPTY_TREE, applyOp, canonical, childrenOf, cleanName, folderOf, guardOp, newFolderId, pathFromRef, rebuildable, type Folder, type FolderOp, type FolderTree, type LoosePath } from '../lib/shardFolders'
import { OPEN_TIMEOUT_MS, commitOps, openShardFoldersDb, peekStored, readTree } from '../lib/shardFoldersDb'
import { fileCopiesWith, readLastUsedFrom } from './useWorkshop'

export type FolderStorage = 'loading' | 'indexeddb' | 'readonly' | 'failed' | 'memory'

/** Whether the folders may be changed: read from the database, or kept in memory where the browser has none. */
export function foldersWritable(storage: FolderStorage): boolean {
  return storage === 'indexeddb' || storage === 'memory'
}

/** How long each step may take, ms, and how often a failed read is tried again. Mutable for tests. */
export const folderTiming = {
  openMs: OPEN_TIMEOUT_MS,
  readMs: 5000,
  peekMs: 3000,
  writeMs: 10000,
  /** The first try again after a failure; each next waits twice as long, up to retryMaxMs. */
  retryMs: 2000,
  retryMaxMs: 30000,
}

/** A shard to file at a folder path, by ref. */
export interface Placement { ref: string; path: readonly string[] }

interface ShardFoldersState {
  tree: FolderTree
  storage: FolderStorage
  /** Read the device's tree (again), and start following other tabs' changes. RETRY is this. */
  load: () => Promise<void>
  /** A new folder; returns its id, or null for an empty name. */
  createFolder: (name: string, parent?: string | null) => string | null
  /** Make or find each folder of a path from the top; returns the last one's id, or null for an empty path. */
  createFolderPath: (path: readonly string[]) => string | null
  renameFolder: (id: string, name: string) => void
  /** Into another folder, or to the top with null; false when refused (itself, under itself, or gone). */
  moveFolder: (id: string, parent: string | null) => boolean
  /**
   * The folder goes; its shards and folders move up to its parent. No shard
   * is touched. `confirmed`: the user asked (DELETE); without it the change is
   * refused, as every drop of a folder is (lib/shardFolders.ts guardOp).
   */
  deleteFolder: (id: string, confirmed?: boolean) => void
  /**
   * The folder and every folder under it go, with the filings of the shards
   * in them. For the workshop's DELETE CONTENTS, which deletes those shards
   * itself first (useWorkshop removeMany) and calls this only once that is
   * saved (hud/ShardFolders deleteFolderNow); this deletes no shard.
   * `confirmed` as for deleteFolder.
   */
  purgeFolder: (id: string, confirmed?: boolean) => void
  /**
   * File shards (by ref) in a folder, or at the top with null. Taking more
   * than DROP_GUARD_FILINGS shards to the top needs `confirmed` (the user
   * moved them there).
   */
  assignToFolder: (ref: string | readonly string[], folder: string | null, confirmed?: boolean) => void
  /** File each shard at its path, making the path as needed, only where it sits at the top; a filed shard is never moved. */
  fileLoose: (placements: readonly Placement[]) => void
  /**
   * REBUILD FOLDERS FROM SHARD PATHS: every shard of `refs` at the top whose
   * id is a zip path goes in that path's folders (lib/shardFolders.ts
   * pathFromRef), the tree kept as a backup first. Returns how many it files.
   */
  rebuildFromPaths: (refs: readonly string[]) => number
  setCollapsed: (id: string, collapsed: boolean) => void
  /** A deploy of these shards (by ref) went through: every list puts them first in their folder (lib/shardFolders.ts newestFirst). */
  markUsed: (ref: string | readonly string[], at?: number) => void
  /** Resolves once every change so far has reached the database, or failed and been said. */
  flush: () => Promise<void>
  /** Resolves once the tree is read (loading it if need be): true when it may be changed. */
  whenLoaded: () => Promise<boolean>
  /** REBUILD FOLDERS FROM SHARD PATHS put away with its ✕, for this session (shards left at the top on purpose). */
  rebuildHidden: boolean
  hideRebuild: () => void
}

interface Queued { op: FolderOp }

/** Ops applied in memory and not yet committed, oldest first. */
const queued: Queued[] = []

function drop(entry: Queued): void {
  const at = queued.indexOf(entry)
  if (at >= 0) queued.splice(at, 1)
}

/** The tree the database holds with what is still queued on top. */
function replay(tree: FolderTree): FolderTree {
  let t = tree
  for (const q of queued) t = guardOp(t, q.op).tree
  return t
}

/** Whether this browser has IndexedDB at all; without it no tree can be stored, so folders last the session. */
function hasIndexedDb(): boolean {
  try { return typeof indexedDB !== 'undefined' && indexedDB !== null } catch { return false }
}

/**
 * The open connection: null where there is no IndexedDB at all; a rejection
 * when opening failed or did not answer in time. A failure is never kept:
 * the next call opens again.
 */
let db: Promise<IDBDatabase | null> | null = null

function database(): Promise<IDBDatabase | null> {
  if (!db) {
    if (!hasIndexedDb()) {
      db = Promise.resolve(null)
      return db
    }
    const opening: Promise<IDBDatabase | null> = openShardFoldersDb(folderTiming.openMs).then((d) => {
      // A newer build upgrading the database in another tab: step aside, and
      // open again on the next change.
      d.onversionchange = () => { d.close(); if (db === opening) db = null }
      // A connection the browser closed (a tab long in the background): open again next time.
      d.onclose = () => { if (db === opening) db = null }
      return d
    })
    db = opening
    opening.catch((err: unknown) => {
      console.warn(`[folders] could not open the folders: ${describeError(err)}`)
      if (db === opening) db = null
    })
  }
  return db
}

/** Let go of a connection that failed or did not answer, so the next try opens a fresh one. */
function forget(d: IDBDatabase): void {
  try { d.close() } catch { /* already closed */ }
  db = null
}

/** A step that must answer within `ms`, or is treated as failed (a hung read must not hold every later one). */
function within<T>(p: Promise<T>, ms: number, what: string): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined
  p.catch(() => { /* answered after the wait, or failed: the race says it */ })
  const late = new Promise<never>((_, reject) => { timer = setTimeout(() => reject(new Error(`${what} did not answer in ${ms} ms`)), ms) })
  return Promise.race([p, late]).finally(() => clearTimeout(timer))
}

/** The next try after a failed read, and how long it waits. */
let retryTimer: ReturnType<typeof setTimeout> | null = null
let retryDelay = 0

/** Stop trying again on a timer (a read answered; and for tests, between page loads). */
export function stopFolderRetries(): void {
  if (retryTimer !== null) clearTimeout(retryTimer)
  retryTimer = null
  retryDelay = 0
}

/** Reads and writes, one after another, so a read never lands between a write and its answer. */
let chain: Promise<void> = Promise.resolve()
function then(step: () => Promise<void>): Promise<void> {
  chain = chain.then(step).catch((err: unknown) => { console.warn(`[folders] ${describeError(err)}`) })
  return chain
}

const CHANNEL = 'sno:shard-folders'
let channel: BroadcastChannel | null = null
function announce(): void {
  try { channel?.postMessage({ changed: true }) } catch { /* closed */ }
}

/** The tree as the database last answered it (a read or a commit), for what is shown when a later one fails. */
let lastStored: FolderTree | null = null

/** The last load's read, for whenLoaded to wait on. */
let reading: Promise<void> | null = null

let watching = false
/** Another tab changed the tree while this one was hidden: read it once shown. */
let rereadWhenShown = false
function folderTabHidden(): boolean {
  try { return typeof document !== 'undefined' && document.visibilityState === 'hidden' } catch { return false }
}

/** A path's ids: the folders already in `tree` by their own ids, a new id from the first part not there. */
function pathIds(tree: FolderTree, names: readonly string[]): string[] {
  const ids: string[] = []
  let parent: string | null = null
  let known = true
  for (const name of names) {
    const have: Folder | undefined = known ? childrenOf(tree, parent).find((f) => f.name === name) : undefined
    if (have) { ids.push(have.id); parent = have.id } else { ids.push(newFolderId()); known = false }
  }
  return ids
}

/** Placements grouped by path into a fileLoose op's paths. */
function loosePaths(tree: FolderTree, placements: readonly Placement[]): LoosePath[] {
  const byPath = new Map<string, { names: string[]; refs: string[] }>()
  for (const { ref, path } of placements) {
    const names = path.map(cleanName).filter((n) => n !== '')
    if (!ref || names.length === 0) continue
    const key = JSON.stringify(names)
    const at = byPath.get(key)
    if (at) at.refs.push(ref)
    else byPath.set(key, { names, refs: [ref] })
  }
  return [...byPath.values()].map(({ names, refs }) => ({ ids: pathIds(tree, names), names, refs }))
}

export const useShardFolders = create<ShardFoldersState>((set, get) => {
  /** Try the read again later, each wait twice the last, until one answers. */
  const retryLater = (): void => {
    if (retryTimer !== null) return
    retryDelay = retryDelay ? Math.min(retryDelay * 2, folderTiming.retryMaxMs) : folderTiming.retryMs
    retryTimer = setTimeout(() => {
      retryTimer = null
      // Not while hidden (a frozen tab's read would hold the store from the tab
      // writing it): the tab tries once it is shown (load's visibilitychange).
      if (!folderTabHidden()) void reread()
    }, retryDelay)
  }

  /**
   * The read did not answer. Show what was peeked at on disk, read only; or
   * keep what was read before, read only; or say nothing could be read. Never
   * an empty tree that could be written over a stored one.
   */
  const unreadable = (seen: FolderTree | null): void => {
    const was = get().storage
    if (seen) set({ storage: 'readonly', tree: seen })
    // Read only already: what is drawn came from disk (a peek, or the last
    // answer), never from an unsaved change, so it stays; a retry that fails
    // must not turn it back into every shard at the top (re-review of #1151).
    else if (was === 'readonly') set({ storage: 'readonly' })
    // What the database last answered, not what is on screen: a change that
    // was never saved does not stay drawn as if it were (review of #1151).
    else if (lastStored && was === 'indexeddb') set({ storage: 'readonly', tree: lastStored })
    else set({ storage: 'failed', tree: EMPTY_TREE })
    retryLater()
  }

  /** Read the stored tree and show it. */
  const reread = (): Promise<void> => then(async () => {
    let d: IDBDatabase | null
    try { d = await database() } catch {
      unreadable(null)
      return
    }
    if (!d) {
      set({ storage: 'memory' })
      stopFolderRetries()
      return
    }
    let stored: FolderTree
    try { stored = await within(readTree(d), folderTiming.readMs, 'Reading the folders') } catch (err) {
      console.warn(`[folders] could not read folders: ${describeError(err)}`)
      // Shown from what is on disk, read only, rather than none.
      // A connection that did not answer is not trusted with the next try, nor
      // with the peek: that opens one of its own, so it never waits behind the
      // hung read on this one (review of #1151).
      forget(d)
      let seen: FolderTree | null = null
      // peekStored keeps its own deadline and closes its connection; this one only makes sure the read goes on.
      try { seen = await within(peekStored(folderTiming.peekMs), folderTiming.peekMs + 50, 'Peeking at the folders') } catch { /* nothing readable either */ }
      unreadable(seen)
      return
    }
    lastStored = stored
    stopFolderRetries()
    set({ tree: replay(stored), storage: 'indexeddb' })
  })

  /** Apply an op now and queue it for the database; returns the tree it made. */
  const commit = (op: FolderOp): FolderTree => {
    const entry: Queued = { op }
    const storage = get().storage
    if (storage === 'readonly' || storage === 'failed') {
      // Not read: nothing is written. A fold is only how the list is drawn, so it holds for the session.
      if (op.op === 'collapse') {
        const folded = applyOp(get().tree, op)
        if (folded !== get().tree) set({ tree: folded })
        return folded
      }
      console.warn(`[folders] the folders are not read, so a change was refused (${op.op})`)
      return get().tree
    }
    const step = guardOp(get().tree, op)
    if (step.refused) {
      console.warn(`[folders] refused a change that would drop folders or filings unasked (${op.op})`)
      return get().tree
    }
    const tree = step.tree
    // Refused or already so in the tree as loaded: nothing to write. While it
    // loads, the stored tree may differ, so the op goes to it regardless; and
    // a path, a filing or a fold always goes, since another tab may have
    // changed what this one still shows: a path this tab sees whole may have
    // been deleted there, and goes to the stored tree to be made again under
    // the same ids (review of PR 449).
    const always = op.op === 'path' || op.op === 'assign' || op.op === 'collapse' || op.op === 'fileLoose'
    if (tree === get().tree && get().storage !== 'loading' && !(always && get().storage === 'indexeddb')) return tree
    queued.push(entry)
    if (tree !== get().tree) set({ tree })
    void then(async () => {
      let d: IDBDatabase | null = null
      let failed = false
      try {
        // Not read (an open or a read that failed while this waited): nothing is written.
        if (get().storage === 'readonly' || get().storage === 'failed') { console.warn(`[folders] the folders are not read, so a change was not saved (${op.op})`); return }
        // An open that fails goes to the catch below like a write that fails:
        // the change is dropped and the stored tree read again, so the folders
        // go read only (or not read) and a retry is set (review of #1151).
        d = await database()
        if (!d) return
        const stored = await within(commitOps(d, [op]), folderTiming.writeMs, 'Saving a folder change')
        lastStored = stored
        drop(entry)
        // What the database answered is the whole stored tree: read, as a read is.
        if (get().storage !== 'memory') set({ tree: replay(stored), storage: 'indexeddb' })
        announce()
      } catch (err) {
        console.warn(`[folders] could not save a folder change: ${describeError(err)}`)
        // Show what is stored rather than a change that was not kept, and
        // open the database again for the next one.
        if (d) forget(d)
        failed = true
      } finally {
        // Committed, failed, or memory only: either way it is not waiting any more.
        drop(entry)
      }
      if (failed) void reread()
    })
    return tree
  }

  return {
    tree: EMPTY_TREE,
    storage: 'loading',
    rebuildHidden: false,
    hideRebuild: () => set({ rebuildHidden: true }),

    load: async () => {
      if (!watching) {
        watching = true
        if (typeof BroadcastChannel !== 'undefined') {
          try {
            channel = new BroadcastChannel(CHANNEL)
            // Any tab's change, of any build: read the stored tree again. Not
            // while hidden: a hidden tab may be frozen mid-read, and its open
            // read would hold the folders' store from the tab writing it; it
            // reads once shown (store/workshopStorage.ts listen, 2026-11-22).
            channel.onmessage = () => {
              // Another tab saved: this one reads again, and one that could not read tries again.
              if (get().storage === 'memory' || get().storage === 'loading') return
              if (folderTabHidden()) { rereadWhenShown = true; return }
              void reread()
            }
          } catch { channel = null }
        }
        try {
          if (typeof document !== 'undefined') {
            document.addEventListener('visibilitychange', () => {
              if (folderTabHidden()) return
              // Shown again: folders that could not be read are tried at once.
              const s = get().storage
              if (s === 'readonly' || s === 'failed') { rereadWhenShown = false; void reread(); return }
              if (!rereadWhenShown) return
              rereadWhenShown = false
              if (s === 'indexeddb') void reread()
            })
          }
        } catch { /* no document */ }
      }
      const read = reread()
      reading = read
      await read
    },

    createFolder: (name, parent = null) => {
      if (!cleanName(name)) return null
      const id = newFolderId()
      const tree = commit({ op: 'create', id, name, parent, at: Date.now() })
      return tree.folders[id] ? id : null
    },

    createFolderPath: (path) => {
      const names = path.map(cleanName).filter((n) => n !== '')
      if (names.length === 0) return null
      // The folders already there go by their own ids, so finding a path
      // writes no alias; only a segment this tab has not seen gets a new id
      // (review of PR 449: 200 calls left 398 aliases).
      const ids = pathIds(get().tree, names)
      const tree = commit({ op: 'path', ids, names, at: Date.now() })
      return canonical(tree, ids[ids.length - 1])
    },

    renameFolder: (id, name) => { commit({ op: 'rename', id, name }) },

    moveFolder: (id, parent) => {
      const tree = commit({ op: 'move', id, parent })
      const to = parent === null ? null : canonical(tree, parent)
      return !!tree.folders[id] && (parent === null || to !== null) && tree.folders[id].parent === to
    },

    deleteFolder: (id, confirmed = false) => { commit(confirmed ? { op: 'delete', id, confirmed: true } : { op: 'delete', id }) },

    purgeFolder: (id, confirmed = false) => { commit(confirmed ? { op: 'purge', id, confirmed: true } : { op: 'purge', id }) },

    assignToFolder: (ref, folder, confirmed = false) => {
      const refs = typeof ref === 'string' ? [ref] : [...ref]
      if (refs.length) commit(confirmed ? { op: 'assign', refs, folder, confirmed: true } : { op: 'assign', refs, folder })
    },

    fileLoose: (placements) => {
      const paths = loosePaths(get().tree, placements)
      if (paths.length) commit({ op: 'fileLoose', paths, at: Date.now() })
    },

    rebuildFromPaths: (refs) => {
      const before = get().tree
      const loose = rebuildable(before, refs)
      const paths = loosePaths(before, loose.map((ref) => ({ ref, path: pathFromRef(ref) })))
      if (paths.length === 0) return 0
      const after = commit({ op: 'fileLoose', paths, at: Date.now(), backup: true })
      return loose.filter((r) => folderOf(after, r) !== null).length
    },

    setCollapsed: (id, collapsed) => { commit({ op: 'collapse', id, collapsed }) },

    markUsed: (ref, at = Date.now()) => {
      const refs = (typeof ref === 'string' ? [ref] : [...ref]).filter((r) => r !== '')
      if (refs.length) commit({ op: 'use', refs, at })
    },

    flush: () => then(async () => undefined),

    whenLoaded: async () => {
      // The read already going, when there is one (App starts it), rather than a second behind it.
      if (get().storage === 'loading') await (reading ?? get().load())
      return foldersWritable(get().storage)
    },
  }
})

// The workshop opens the top of its list, deploys counted (useWorkshop newestId).
readLastUsedFrom(() => useShardFolders.getState().tree.used)

// A duplicate lands in its source's folder (useWorkshop duplicate); a source
// at the top files nothing. While the tree is still being read, every shard
// looks to be at the top, so the copy is filed once it has been read.
fileCopiesWith((copy, source) => {
  const file = (): void => {
    const at = folderOf(useShardFolders.getState().tree, source)
    if (at !== null) useShardFolders.getState().assignToFolder(copy, at)
  }
  if (useShardFolders.getState().storage === 'loading') void useShardFolders.getState().load().then(file)
  else file()
})

/** Make or find a folder path from the top, for code outside React: returns the last folder's id. */
export function createFolderPath(path: readonly string[]): string | null {
  return useShardFolders.getState().createFolderPath(path)
}

/** File a shard (its workshop model id) in a folder, or at the top with null. */
export function assignToFolder(ref: string | readonly string[], folder: string | null): void {
  useShardFolders.getState().assignToFolder(ref, folder)
}

/** File shards at their paths only where they sit at the top (an import's SKIP or UPDATE of a shard you have). */
export function fileLoose(placements: readonly Placement[]): void {
  useShardFolders.getState().fileLoose(placements)
}

/** Resolves once the folders are read: true when they may be changed. */
export function whenFoldersLoaded(): Promise<boolean> {
  return useShardFolders.getState().whenLoaded()
}
