/**
 * shardFoldersSafety.test.ts: folders not read are never taken for no
 * folders (owner, 2026-12-05: every folder gone on his laptop, 1000+ shards
 * at the top, after the folder database did not open in time and the store
 * fell back to an empty tree for the session, with no retry).
 *
 * What these prove: an open that fails is tried again (load, RETRY, the tab
 * shown, a timer) and recovers; a read that hangs shows the tree peeked at on
 * disk, read only, and keeps trying; a stored row survives a failed open with
 * nothing written over it; the commit transaction refuses a mass drop unless
 * the user asked for it, and keeps the tree before an asked drop as a backup;
 * the database's upgrade to version 2 keeps every tree and adds the backups,
 * which are never merged as an identity's old row; fileLoose and REBUILD
 * FOLDERS FROM SHARD PATHS file only what sits at the top.
 */

import 'fake-indexeddb/auto'
import { IDBFactory } from 'fake-indexeddb'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { EMPTY_TREE, folderOf, pathOf, type FolderTree } from '../../lib/shardFolders'

vi.mock('../useCyberspace', () => ({
  useCyberspace: {
    getState: () => ({ identity: { pubkey: 'ee'.repeat(32), npub: '' } }),
    subscribe: () => () => undefined,
  },
}))

type Mod = typeof import('../useShardFolders')
type Db = typeof import('../../lib/shardFoldersDb')

const booted: Mod[] = []

/**
 * Every store's BroadcastChannel, closed after each test. Left open, a store
 * from an earlier test hears this test's saves and reads again, opening the
 * database while this test counts its connections.
 */
const channels: BroadcastChannel[] = []
const RealChannel = globalThis.BroadcastChannel
globalThis.BroadcastChannel = class extends RealChannel {
  constructor(name: string) { super(name); channels.push(this) }
}

/** The store module fresh (a page load), not yet loaded. */
async function fresh(): Promise<Mod> {
  vi.resetModules()
  const mod = await import('../useShardFolders')
  booted.push(mod)
  mod.folderTiming.readMs = 200
  mod.folderTiming.peekMs = 200
  mod.folderTiming.openMs = 500
  mod.folderTiming.retryMs = 60_000
  return mod
}

/** A page load: the module fresh, then the store's load. */
async function boot(): Promise<Mod> {
  const mod = await fresh()
  await mod.useShardFolders.getState().load()
  return mod
}

async function dbMod(): Promise<Db> {
  return import('../../lib/shardFoldersDb')
}

/** The device's row as stored, read straight from the database. */
async function storedRow(): Promise<unknown> {
  const { openShardFoldersDb, TREES_STORE, DEVICE_OWNER } = await dbMod()
  const db = await openShardFoldersDb()
  const row = await new Promise<unknown>((resolve, reject) => {
    const req = db.transaction(TREES_STORE, 'readonly').objectStore(TREES_STORE).get(DEVICE_OWNER)
    req.onsuccess = () => resolve(req.result)
    req.onerror = () => reject(req.error)
  })
  db.close()
  return row
}

/** Put rows straight into a store. */
async function seed(store: 'trees' | 'backups', rows: unknown[]): Promise<void> {
  const { openShardFoldersDb } = await dbMod()
  const db = await openShardFoldersDb()
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(store, 'readwrite')
    for (const r of rows) tx.objectStore(store).put(r)
    tx.oncomplete = () => resolve()
    tx.onerror = () => reject(tx.error)
  })
  db.close()
}

async function backups(): Promise<Awaited<ReturnType<Db['readBackups']>>> {
  const { openShardFoldersDb, readBackups } = await dbMod()
  const db = await openShardFoldersDb()
  const out = await readBackups(db)
  db.close()
  return out
}

/** A device tree with kit/forest holding eight shards and props holding one. */
async function seedDevice(): Promise<{ forest: string; kit: string }> {
  const a = await boot()
  const forest = a.createFolderPath(['kit', 'forest'])!
  const kit = a.useShardFolders.getState().tree.folders[forest].parent!
  a.assignToFolder(['s1', 's2', 's3', 's4', 's5', 's6', 's7', 's8'], forest)
  a.assignToFolder('lamp', a.createFolderPath(['props'])!)
  await a.useShardFolders.getState().flush()
  return { forest, kit }
}

/** The same database, through an IndexedDB whose open fails while `fail(true)`. */
function flakyIndexedDb(): { fail: (on: boolean) => void; opens: () => number } {
  const real = (globalThis as { indexedDB?: IDBFactory }).indexedDB!
  let failing = true
  let tries = 0
  ;(globalThis as { indexedDB?: unknown }).indexedDB = {
    open: (name: string, version?: number) => {
      tries += 1
      if (failing) throw new Error('UnknownError: the database could not be opened')
      return real.open(name, version)
    },
  }
  return { fail: (on) => { failing = on }, opens: () => tries }
}

/**
 * The same database, through an IndexedDB whose opens connect but do not
 * answer until `release()`: the success event is held, then handed to the
 * caller's onsuccess. A timeout set for such an open always fires first,
 * whatever the load, so the late connection is a fact, not a race.
 */
function heldIndexedDb(): { release: () => void; opens: () => number; closed: () => number } {
  const real = (globalThis as { indexedDB?: IDBFactory }).indexedDB!
  let released = false
  let opens = 0
  let closed = 0
  const waiting: Array<() => void> = []
  ;(globalThis as { indexedDB?: unknown }).indexedDB = {
    open: (name: string, version?: number) => {
      opens += 1
      const req = real.open(name, version)
      let handler: ((ev: Event) => void) | null = null
      // The caller's onsuccess is kept here, not on the request, so the
      // database does not call it; the listener below does, once released.
      Object.defineProperty(req, 'onsuccess', { configurable: true, get: () => null, set: (fn) => { handler = fn } })
      req.addEventListener('success', (ev) => {
        const db = req.result
        const close = db.close.bind(db)
        db.close = () => { closed += 1; close() }
        const answer = (): void => handler?.call(req, ev)
        if (released) answer(); else waiting.push(answer)
      })
      return req
    },
  }
  return {
    release: () => { released = true; for (const answer of waiting.splice(0)) answer() },
    opens: () => opens,
    closed: () => closed,
  }
}

const names = (t: FolderTree): string[] => Object.values(t.folders).map((f) => f.name).sort()

beforeEach(() => {
  ;(globalThis as { indexedDB?: unknown }).indexedDB = new IDBFactory()
  vi.spyOn(console, 'warn').mockImplementation(() => { /* the tests check what happened */ })
})

afterEach(async () => {
  // A read already going when the retries stop schedules the next one when it
  // fails, so a store would go on opening the database in later tests. Stop,
  // let what is going finish (each read and peek has its own deadline), stop again.
  const mods = booted.splice(0)
  for (const m of mods) m.stopFolderRetries()
  await Promise.all(mods.map((m) => m.useShardFolders.getState().flush()))
  for (const m of mods) m.stopFolderRetries()
  for (const c of channels.splice(0)) c.close()
  vi.doUnmock('../../lib/shardFoldersDb')
  vi.restoreAllMocks()
})

describe('an open that fails', () => {
  it('says the folders could not be read, refuses changes, and recovers on RETRY', async () => {
    await seedDevice()
    const flaky = flakyIndexedDb()
    const b = await boot()
    expect(b.useShardFolders.getState().storage).toBe('failed')
    expect(b.foldersWritable(b.useShardFolders.getState().storage)).toBe(false)
    expect(b.useShardFolders.getState().tree).toEqual(EMPTY_TREE)
    expect(b.createFolderPath(['new'])).toBeNull()
    // RETRY is load(): the open is tried again, not the failure kept.
    flaky.fail(false)
    const before = flaky.opens()
    await b.useShardFolders.getState().load()
    expect(flaky.opens()).toBeGreaterThan(before)
    const s = b.useShardFolders.getState()
    expect(s.storage).toBe('indexeddb')
    expect(names(s.tree)).toEqual(['forest', 'kit', 'props'])
    expect(pathOf(s.tree, folderOf(s.tree, 's1'))).toEqual(['kit', 'forest'])
  })

  it('tries again on its own, and when the tab is shown', async () => {
    await seedDevice()
    const real = (globalThis as { indexedDB?: IDBFactory }).indexedDB!
    let failing = true
    ;(globalThis as { indexedDB?: unknown }).indexedDB = { open: (name: string, version?: number) => { if (failing) throw new Error('blocked'); return real.open(name, version) } }
    const b = await fresh()
    b.folderTiming.retryMs = 20
    await b.useShardFolders.getState().load()
    expect(b.useShardFolders.getState().storage).toBe('failed')
    failing = false
    await vi.waitFor(() => expect(b.useShardFolders.getState().storage).toBe('indexeddb'), { timeout: 2000 })
    expect(names(b.useShardFolders.getState().tree)).toEqual(['forest', 'kit', 'props'])

    // Shown again after a failure: read at once, no timer needed.
    const page = Object.assign(new EventTarget(), { visibilityState: 'visible' })
    ;(globalThis as { document?: unknown }).document = page
    try {
      failing = true
      const c = await boot()
      expect(c.useShardFolders.getState().storage).toBe('failed')
      c.stopFolderRetries()
      failing = false
      page.dispatchEvent(new Event('visibilitychange'))
      await vi.waitFor(() => expect(c.useShardFolders.getState().storage).toBe('indexeddb'), { timeout: 2000 })
    } finally {
      delete (globalThis as { document?: unknown }).document
    }
  })

  it('a stored row survives it: nothing is written, and no empty tree is committed', async () => {
    await seedDevice()
    const row = await storedRow()
    const real = (globalThis as { indexedDB?: IDBFactory }).indexedDB!
    let failing = true
    ;(globalThis as { indexedDB?: unknown }).indexedDB = { open: (name: string, version?: number) => { if (failing) throw new Error('blocked'); return real.open(name, version) } }
    const b = await boot()
    expect(b.useShardFolders.getState().storage).toBe('failed')
    const s = b.useShardFolders.getState()
    s.createFolder('new')
    s.createFolderPath(['other'])
    s.assignToFolder(['s1', 's2', 's3', 's4', 's5', 's6', 's7'], null, true)
    s.markUsed('s1', 99)
    s.fileLoose([{ ref: 'loose', path: ['kit'] }])
    expect(s.rebuildFromPaths(['zip/a'])).toBe(0)
    await s.flush()
    expect(b.useShardFolders.getState().tree).toEqual(EMPTY_TREE)
    failing = false
    await b.useShardFolders.getState().flush()
    ;(globalThis as { indexedDB?: unknown }).indexedDB = real
    expect(await storedRow()).toEqual(row)
  })

  it('a change queued while loading is dropped, not written, when the open then fails', async () => {
    await seedDevice()
    const row = await storedRow()
    const real = (globalThis as { indexedDB?: IDBFactory }).indexedDB!
    ;(globalThis as { indexedDB?: unknown }).indexedDB = { open: () => { throw new Error('blocked') } }
    const b = await fresh()
    const p = b.useShardFolders.getState().load()
    b.createFolderPath(['early'])
    await p
    await b.useShardFolders.getState().flush()
    expect(b.useShardFolders.getState().storage).toBe('failed')
    ;(globalThis as { indexedDB?: unknown }).indexedDB = real
    expect(await storedRow()).toEqual(row)
  })
})

describe('a save whose reopen fails (review of #1151)', () => {
  it('drops the change from the screen too, goes read only, and tries again', async () => {
    await seedDevice()
    const real = await dbMod()
    let fail = false
    let conn: IDBDatabase | null = null
    vi.resetModules()
    vi.doMock('../../lib/shardFoldersDb', async () => ({
      ...real,
      openShardFoldersDb: async (ms?: number) => { if (fail) throw new Error('UnknownError: the database could not be opened'); conn = await real.openShardFoldersDb(ms); return conn },
      peekStored: (ms?: number) => (fail ? Promise.reject(new Error('UnknownError')) : real.peekStored(ms)),
    }))
    const b = await import('../useShardFolders')
    booted.push(b)
    b.folderTiming.retryMs = 20
    await b.useShardFolders.getState().load()
    expect(b.useShardFolders.getState().storage).toBe('indexeddb')
    // The browser closes the connection (a tab long in the background), and opening again now fails.
    conn!.onclose?.(new Event('close'))
    fail = true
    b.createFolderPath(['unsaved'])
    expect(names(b.useShardFolders.getState().tree)).toContain('unsaved')
    await b.useShardFolders.getState().flush()
    await b.useShardFolders.getState().flush()
    const s = b.useShardFolders.getState()
    expect(b.foldersWritable(s.storage)).toBe(false)
    expect(s.storage).toBe('readonly')
    // The screen is what is on disk: the change that was never saved is gone from it.
    expect(names(s.tree)).toEqual(['forest', 'kit', 'props'])
    expect(b.createFolderPath(['refused'])).toBeNull()
    // And a retry was set: once the open works again, the folders come back writable.
    fail = false
    await vi.waitFor(() => expect(b.useShardFolders.getState().storage).toBe('indexeddb'), { timeout: 2000 })
    expect(names(b.useShardFolders.getState().tree)).toEqual(['forest', 'kit', 'props'])
  })
})

describe('a read that hangs', () => {
  it('shows the tree peeked at on disk, read only, and keeps trying', async () => {
    await seedDevice()
    const row = await storedRow()
    const real = await dbMod()
    let reads = 0
    vi.resetModules()
    vi.doMock('../../lib/shardFoldersDb', async () => ({ ...real, readTree: () => { reads += 1; return new Promise(() => { /* never answers */ }) } }))
    const b = await import('../useShardFolders')
    booted.push(b)
    b.folderTiming.readMs = 30
    b.folderTiming.retryMs = 20
    await b.useShardFolders.getState().load()
    const s = b.useShardFolders.getState()
    expect(s.storage).toBe('readonly')
    expect(names(s.tree)).toEqual(['forest', 'kit', 'props'])
    expect(folderOf(s.tree, 's1')).not.toBeNull()
    // Read only: no change lands, in memory or on disk.
    const kit = Object.values(s.tree.folders).find((f) => f.name === 'kit')!.id
    s.deleteFolder(kit, true)
    s.createFolderPath(['new'])
    s.assignToFolder('s1', null, true)
    expect(names(b.useShardFolders.getState().tree)).toEqual(['forest', 'kit', 'props'])
    // A fold is only how it is drawn: it holds for the session.
    s.setCollapsed(kit, true)
    expect(b.useShardFolders.getState().tree.collapsed[kit]).toBe(true)
    // And it keeps trying.
    await vi.waitFor(() => expect(reads).toBeGreaterThan(2), { timeout: 2000 })
    expect(b.useShardFolders.getState().storage).toBe('readonly')
    b.stopFolderRetries()
    await b.useShardFolders.getState().flush()
    vi.doUnmock('../../lib/shardFoldersDb')
    expect(await storedRow()).toEqual(row)
  })

  it('says the folders could not be read when the peek hangs too, never an empty writable tree', async () => {
    await seedDevice()
    const real = await dbMod()
    vi.resetModules()
    vi.doMock('../../lib/shardFoldersDb', async () => ({ ...real, readTree: () => new Promise(() => undefined), peekStored: () => new Promise(() => undefined) }))
    const b = await import('../useShardFolders')
    booted.push(b)
    b.folderTiming.readMs = 20
    b.folderTiming.peekMs = 20
    await b.useShardFolders.getState().load()
    expect(b.useShardFolders.getState().storage).toBe('failed')
    expect(b.foldersWritable(b.useShardFolders.getState().storage)).toBe(false)
    expect(b.createFolderPath(['new'])).toBeNull()
  })

  it('read only from a peek, a retry whose read and peek both fail still shows the folders (re-review of #1151)', async () => {
    await seedDevice()
    const real = await dbMod()
    let peekWorks = true
    vi.resetModules()
    vi.doMock('../../lib/shardFoldersDb', async () => ({
      ...real,
      readTree: () => new Promise(() => undefined),
      peekStored: (ms?: number) => (peekWorks ? real.peekStored(ms) : Promise.reject(new Error('UnknownError'))),
    }))
    const b = await import('../useShardFolders')
    booted.push(b)
    b.folderTiming.readMs = 20
    await b.useShardFolders.getState().load()
    expect(b.useShardFolders.getState().storage).toBe('readonly')
    expect(names(b.useShardFolders.getState().tree)).toEqual(['forest', 'kit', 'props'])
    // RETRY, and this time nothing answers: never every shard back at the top.
    peekWorks = false
    await b.useShardFolders.getState().load()
    const s = b.useShardFolders.getState()
    expect(s.storage).toBe('readonly')
    expect(names(s.tree)).toEqual(['forest', 'kit', 'props'])
    expect(folderOf(s.tree, 's1')).not.toBeNull()
  })

  it('a peek leaves no connection open, when it answers and when it does not', async () => {
    await seedDevice()
    const { peekStored } = await dbMod()
    expect(names(await peekStored(500))).toEqual(['forest', 'kit', 'props'])
    // A peek that times out closes its connection when it arrives. The open
    // is held until after the timeout, so the connection always arrives late.
    const realIdb = (globalThis as { indexedDB?: IDBFactory }).indexedDB!
    const held = heldIndexedDb()
    await expect(peekStored(0)).rejects.toThrow()
    expect(held.opens()).toBe(1)
    expect(held.closed()).toBe(0)
    held.release()
    await vi.waitFor(() => expect(held.closed()).toBe(1))
    ;(globalThis as { indexedDB?: unknown }).indexedDB = realIdb
    // A newer version opens with nothing blocking it: neither peek left a connection open.
    const upgrade = (version: number): Promise<'opened' | 'blocked'> => new Promise((resolve, reject) => {
      const req = indexedDB.open('sno:shard-folders', version)
      req.onblocked = () => resolve('blocked')
      req.onsuccess = () => { req.result.close(); resolve('opened') }
      req.onerror = () => reject(req.error)
    })
    expect(await upgrade(3)).toBe('opened')
  })

  it('a read that fails after the folders were read keeps them on screen, read only', async () => {
    await seedDevice()
    const real = await dbMod()
    let hang = false
    vi.resetModules()
    vi.doMock('../../lib/shardFoldersDb', async () => ({
      ...real,
      readTree: (d: IDBDatabase) => (hang ? new Promise(() => undefined) : real.readTree(d)),
      peekStored: (ms?: number) => (hang ? new Promise(() => undefined) : real.peekStored(ms)),
    }))
    const b = await import('../useShardFolders')
    booted.push(b)
    b.folderTiming.readMs = 20
    b.folderTiming.peekMs = 20
    await b.useShardFolders.getState().load()
    expect(b.useShardFolders.getState().storage).toBe('indexeddb')
    hang = true
    await b.useShardFolders.getState().load()
    expect(b.useShardFolders.getState().storage).toBe('readonly')
    expect(names(b.useShardFolders.getState().tree)).toEqual(['forest', 'kit', 'props'])
  })
})

describe('the drop guard in the commit transaction', () => {
  it('refuses taking more than five shards to the top unasked, and allows it asked, with a backup first', async () => {
    const { forest } = await seedDevice()
    const b = await boot()
    const six = ['s1', 's2', 's3', 's4', 's5', 's6']
    b.assignToFolder(six, null)
    await b.useShardFolders.getState().flush()
    expect(six.every((r) => folderOf(b.useShardFolders.getState().tree, r) === forest)).toBe(true)
    expect(await backups()).toHaveLength(0)
    // Five is within the guard.
    b.assignToFolder(['s1', 's2', 's3', 's4', 's5'], null)
    await b.useShardFolders.getState().flush()
    expect(folderOf(b.useShardFolders.getState().tree, 's5')).toBeNull()
    b.assignToFolder(['s1', 's2', 's3', 's4', 's5'], forest)
    // Asked (the user moved them to the top).
    b.useShardFolders.getState().assignToFolder(six, null, true)
    await b.useShardFolders.getState().flush()
    const t = (await boot()).useShardFolders.getState().tree
    expect(six.every((r) => folderOf(t, r) === null)).toBe(true)
    const kept = await backups()
    expect(kept).toHaveLength(1)
    expect(kept[0].reason).toBe('assign')
    expect(six.every((r) => folderOf(kept[0].tree, r) === forest)).toBe(true)
  })

  it('refuses dropping any folder unasked, and allows DELETE and DELETE CONTENTS asked', async () => {
    const { forest, kit } = await seedDevice()
    const b = await boot()
    b.useShardFolders.getState().deleteFolder(forest)
    b.useShardFolders.getState().purgeFolder(kit)
    await b.useShardFolders.getState().flush()
    expect(names((await boot()).useShardFolders.getState().tree)).toEqual(['forest', 'kit', 'props'])
    b.useShardFolders.getState().deleteFolder(forest, true)
    await b.useShardFolders.getState().flush()
    let t = (await boot()).useShardFolders.getState().tree
    expect(names(t)).toEqual(['kit', 'props'])
    expect(folderOf(t, 's1')).toBe(kit)
    b.useShardFolders.getState().purgeFolder(kit, true)
    await b.useShardFolders.getState().flush()
    t = (await boot()).useShardFolders.getState().tree
    expect(names(t)).toEqual(['props'])
    expect((await backups()).map((x) => x.reason)).toEqual(['delete', 'purge'])
  })

  it('refuses in the transaction what a tab that has not read the tree asks for', async () => {
    const { forest } = await seedDevice()
    // A tab still loading sees no filings: in memory the op drops nothing, on disk it would drop eight.
    const b = await fresh()
    b.assignToFolder(['s1', 's2', 's3', 's4', 's5', 's6', 's7', 's8'], null)
    await b.useShardFolders.getState().load()
    await b.useShardFolders.getState().flush()
    const t = (await boot()).useShardFolders.getState().tree
    expect(['s1', 's8'].map((r) => folderOf(t, r))).toEqual([forest, forest])
  })

  it('refuses straight through commitOps too, and takes no backup for an empty folder deleted alone', async () => {
    const { forest } = await seedDevice()
    const db = await (await dbMod()).openShardFoldersDb()
    const { commitOps } = await dbMod()
    let t = await commitOps(db, [{ op: 'purge', id: forest }])
    expect(t.folders[forest]).toBeDefined()
    t = await commitOps(db, [{ op: 'create', id: 'empty', name: 'empty', parent: null, at: 1 }])
    t = await commitOps(db, [{ op: 'delete', id: 'empty' }])
    expect(t.folders.empty).toBeDefined()
    t = await commitOps(db, [{ op: 'delete', id: 'empty', confirmed: true }])
    expect(t.folders.empty).toBeUndefined()
    db.close()
    expect(await backups()).toHaveLength(0)
  })
})

describe('the backups store and the upgrade to version 2', () => {
  const ME = 'ee'.repeat(32)
  const old = { folders: { k: { id: 'k', name: 'kit', parent: null, at: 1 } }, assign: { oak: 'k' }, collapsed: {}, alias: {} }

  /** The database as a version 1 build left it: one store, trees. */
  async function seedV1(rows: unknown[]): Promise<void> {
    await new Promise<void>((resolve, reject) => {
      const req = indexedDB.open('sno:shard-folders', 1)
      req.onupgradeneeded = () => { req.result.createObjectStore('trees', { keyPath: 'owner' }) }
      req.onsuccess = () => {
        const db = req.result
        const tx = db.transaction('trees', 'readwrite')
        for (const r of rows) tx.objectStore('trees').put(r)
        tx.oncomplete = () => { db.close(); resolve() }
        tx.onerror = () => reject(tx.error)
      }
      req.onerror = () => reject(req.error)
    })
  }

  it('keeps every tree row exactly as it was, and adds an empty backups store', async () => {
    const device = { owner: 'device', mergedFrom: [ME], tree: { ...old, later: 'kept' } }
    await seedV1([device, { owner: ME, tree: old }])
    const { openShardFoldersDb, DB_VERSION, readIdentityTree } = await dbMod()
    const db = await openShardFoldersDb()
    expect(db.version).toBe(DB_VERSION)
    expect(DB_VERSION).toBe(2)
    expect([...db.objectStoreNames].sort()).toEqual(['backups', 'trees'])
    expect((await readIdentityTree(db, ME)).assign).toEqual({ oak: 'k' })
    db.close()
    expect(await storedRow()).toEqual(device)
    expect(await backups()).toEqual([])
    const a = await boot()
    expect(folderOf(a.useShardFolders.getState().tree, 'oak')).toBe('k')
  })

  it('backs up the merge before the first write of a merged row', async () => {
    await seedV1([{ owner: ME, tree: old }])
    const a = await boot()
    expect(folderOf(a.useShardFolders.getState().tree, 'oak')).toBe('k')
    const kept = await backups()
    expect(kept).toHaveLength(1)
    expect(kept[0].reason).toBe('merge')
    expect(folderOf(kept[0].tree, 'oak')).toBe('k')
    expect(Object.keys(kept[0].sources ?? {})).toEqual([ME])
    // Merged once: a second load keeps no second backup.
    await boot()
    expect(await backups()).toHaveLength(1)
  })

  it('never reads a backup as an identity\'s old row, in the merge or in peekTree', async () => {
    await seedV1([{ owner: ME, tree: old }])
    const ghost = { folders: { g: { id: 'g', name: 'ghost', parent: null, at: 1 } }, assign: { boo: 'g' }, collapsed: {}, alias: {} }
    await seed('backups', [{ id: '000000000000001-000001', at: 1, reason: 'delete', tree: ghost, owner: 'ff'.repeat(32) }])
    const { openShardFoldersDb, peekTree } = await dbMod()
    const db = await openShardFoldersDb()
    expect(names(await peekTree(db))).toEqual(['kit'])
    db.close()
    const a = await boot()
    expect(names(a.useShardFolders.getState().tree)).toEqual(['kit'])
    expect(folderOf(a.useShardFolders.getState().tree, 'boo')).toBeNull()
  })

  it('keeps the last five backups', async () => {
    const a = await boot()
    for (let i = 0; i < 7; i += 1) {
      const id = a.createFolderPath([`f${i}`])!
      a.assignToFolder(`s${i}`, id)
      a.useShardFolders.getState().deleteFolder(id, true)
    }
    await a.useShardFolders.getState().flush()
    const kept = await backups()
    expect(kept).toHaveLength(5)
    // The newest five, oldest first: the tree before f2's delete held f2, and so on.
    expect(kept.map((k) => names(k.tree).join(','))).toEqual(['f2', 'f3', 'f4', 'f5', 'f6'])
  })
})

describe('filing only what sits at the top', () => {
  it('fileLoose files a loose shard at its path and never moves a filed one', async () => {
    const { forest } = await seedDevice()
    const b = await boot()
    b.fileLoose([{ ref: 's1', path: ['elsewhere'] }, { ref: 'loose', path: ['kit', 'forest'] }, { ref: 'new', path: ['maze', 'hall'] }])
    await b.useShardFolders.getState().flush()
    const t = (await boot()).useShardFolders.getState().tree
    expect(folderOf(t, 's1')).toBe(forest)
    expect(folderOf(t, 'loose')).toBe(forest)
    expect(pathOf(t, folderOf(t, 'new'))).toEqual(['maze', 'hall'])
    // A path is made only for a shard that goes in it.
    expect(names(t)).not.toContain('elsewhere')
  })

  it('REBUILD FOLDERS FROM SHARD PATHS files loose zip-path shards, leaves filed and plain ones, and backs up first', async () => {
    const { forest } = await seedDevice()
    const b = await boot()
    const refs = ['maze-kit/forest/oak', 'maze-kit/forest/pine', 'maze-kit/water/pond', 'kit/forest/s1', 's2', 'a1b2c3d4-uuid']
    // s2 is filed; kit/forest/s1 is filed too, elsewhere than its path says.
    b.assignToFolder('kit/forest/s1', b.createFolderPath(['props'])!)
    expect(b.useShardFolders.getState().rebuildFromPaths(refs)).toBe(3)
    await b.useShardFolders.getState().flush()
    const t = (await boot()).useShardFolders.getState().tree
    expect(pathOf(t, folderOf(t, 'maze-kit/forest/oak'))).toEqual(['maze-kit', 'forest'])
    expect(folderOf(t, 'maze-kit/forest/pine')).toBe(folderOf(t, 'maze-kit/forest/oak'))
    expect(pathOf(t, folderOf(t, 'maze-kit/water/pond'))).toEqual(['maze-kit', 'water'])
    expect(pathOf(t, folderOf(t, 'kit/forest/s1'))).toEqual(['props'])
    expect(folderOf(t, 's2')).toBe(forest)
    expect(folderOf(t, 'a1b2c3d4-uuid')).toBeNull()
    const kept = await backups()
    expect(kept.map((k) => k.reason)).toEqual(['rebuild'])
    expect(folderOf(kept[0].tree, 'maze-kit/forest/oak')).toBeNull()
    // Nothing left to rebuild: nothing done, no second backup.
    expect((await boot()).useShardFolders.getState().rebuildFromPaths(refs)).toBe(0)
    expect(await backups()).toHaveLength(1)
  })
})

describe('the import waits for the folders', () => {
  it('whenFoldersLoaded answers true once read, false when they could not be', async () => {
    const a = await fresh()
    expect(await a.whenFoldersLoaded()).toBe(true)
    ;(globalThis as { indexedDB?: unknown }).indexedDB = { open: () => { throw new Error('blocked') } }
    const b = await fresh()
    expect(await b.whenFoldersLoaded()).toBe(false)
  })
})
