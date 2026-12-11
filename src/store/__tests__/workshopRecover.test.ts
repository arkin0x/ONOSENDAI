/**
 * workshopRecover.test.ts: the workshop never shows an unfinished read as an
 * empty library, RECOVER SHARDS puts back every copy the library lacks, and
 * a tab killed in the middle of a write leaves each shard whole
 * (store/workshopStorage.ts, lib/workshopDb.ts, lib/kvStore.ts).
 *
 * arkinox, 2026-11-22: "i force closed the app while the import was stuck
 * and it corrupted my whole workshop. no shards show anymore."
 *
 * A page load is a fresh copy of the store's modules over the same (fake)
 * IndexedDB and the same localStorage, as in workshopIdbStorage.test.ts.
 * Shard names here are synthetic.
 */
import 'fake-indexeddb/auto'
import { IDBFactory } from 'fake-indexeddb'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { newShard, vertexAt, type ShardModel } from 'sno-core/shards'

const LOCAL_KEY = 'onosendai:shards'

const mem = new Map<string, string>()
;(globalThis as { localStorage?: unknown }).localStorage = {
  getItem: (k: string) => mem.get(k) ?? null,
  setItem: (k: string, v: string) => { mem.set(k, String(v)) },
  removeItem: (k: string) => { mem.delete(k) },
  clear: () => { mem.clear() },
  key: (i: number) => [...mem.keys()][i] ?? null,
  get length() { return mem.size },
}

vi.mock('../../lib/relay', () => ({
  publishMany: vi.fn(async () => ({ ok: true, accepted: ['wss://relay.test'] })),
  query: vi.fn(async () => []),
  queryAny: vi.fn(async () => []),
  queryEach: vi.fn(async () => [{ url: 'wss://relay.test', outcome: 'answered', events: [] }]),
  relaySet: () => ['wss://relay.test'],
  connectRelay: vi.fn(async () => true),
  authForRead: vi.fn(async () => {}),
  subscribeOne: vi.fn(() => ({ close: () => {} })),
}))

vi.mock('../../lib/importFolders', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../lib/importFolders')>()),
  folderApi: vi.fn(() => null),
}))

type WorkshopMod = typeof import('../useWorkshop')
type StorageMod = typeof import('../workshopStorage')
interface Tab { ws: WorkshopMod; st: StorageMod }

const openTabs: Tab[] = []
let lastTab: Tab | null = null
async function openTab(): Promise<Tab> {
  vi.resetModules()
  const ws = await import('../useWorkshop')
  const st = await import('../workshopStorage')
  st.loadTiming.slowMs = 20
  st.loadTiming.stallMs = 150
  const t = { ws, st }
  openTabs.push(t)
  return t
}
/** A page load: the page before it gone, the modules fresh, then the read before the app draws. */
async function boot(): Promise<Tab> {
  lastTab?.st.closeForTests()
  const t = await openTab()
  await t.ws.hydrateWorkshop()
  lastTab = t
  return t
}

function shard(name: string, seed: number, at = 1_700_000_000_000 + seed): ShardModel {
  const s = newShard(name)
  const vertices = Array.from({ length: 12 }, (_, i) => vertexAt([((i + seed) % 9) - 4, (i % 5) - 2, seed % 7 - 3], [128 / 255, 128 / 255, 128 / 255]))
  return { ...s, id: `test-kit/${name}`, vertices, updatedAt: at }
}

/** Every record, its JSON with the colours as the model holds them (stored as bytes since schema 3, lib/workshopColours.ts): every colour here is on a 1/255 step, so this is the JSON that was saved. */
async function records(): Promise<Array<{ id: string; json: string }>> {
  const { openWorkshopDb, readAll } = await vi.importActual<typeof import('../../lib/workshopDb')>('../../lib/workshopDb')
  const { parseStored } = await vi.importActual<typeof import('../../lib/workshopColours')>('../../lib/workshopColours')
  const d = await openWorkshopDb()
  try { return (await readAll(d)).records.map((r) => ({ ...r, json: JSON.stringify(parseStored(r.json, r.colours)) })) } finally { d.close() }
}

/** A library in the database, as a load leaves it: moved and marked. */
async function library(list: ShardModel[]): Promise<Tab> {
  mem.set(LOCAL_KEY, JSON.stringify(list))
  const t = await boot()
  expect(t.st.storageMode()).toBe('indexeddb')
  // The backup stays as it was; these tests put their own in its place.
  mem.delete(LOCAL_KEY)
  return t
}

beforeEach(() => {
  for (const t of openTabs.splice(0)) t.st.closeForTests()
  lastTab = null
  ;(globalThis as { indexedDB: IDBFactory }).indexedDB = new IDBFactory()
  mem.clear()
})

afterEach(() => {
  vi.doUnmock('../../lib/workshopDb')
  vi.restoreAllMocks()
})

describe('a load that does not finish', () => {
  it('is never shown as an empty library: it says so, saves nothing, and the next load has every shard', async () => {
    const list = Array.from({ length: 6 }, (_, i) => shard(`piece-${i}`, i))
    await library(list)
    // The database opens, but its read never answers (a lock held elsewhere).
    vi.doMock('../../lib/workshopDb', async (orig) => ({
      ...(await orig<typeof import('../../lib/workshopDb')>()),
      readAll: () => new Promise(() => {}),
    }))
    const t = await openTab()
    const seen: Array<string | null> = []
    t.ws.useWorkshop.subscribe((s) => seen.push(s.storageError))
    const mode = await t.ws.hydrateWorkshop()
    expect(mode).toBe('unavailable')
    // Said while it waited, and said when it gave up.
    expect(seen.some((m) => /^LOADING SHARDS/.test(m ?? ''))).toBe(true)
    expect(t.ws.useWorkshop.getState().storageError).toMatch(/did not load.*not gone/)
    // Nothing is written over the library from this session.
    t.ws.useWorkshop.getState().addShard(newShard('made meanwhile'), 'made meanwhile')
    expect(await t.ws.useWorkshop.getState().saveNow()).toBe(false)
    // Import refuses to start against a list that is not the library.
    const { useShardImport } = await import('../useShardImport')
    await useShardImport.getState().openZip(new File([new Uint8Array([1, 2, 3])], 'kit.zip'))
    expect(useShardImport.getState().error).toMatch(/not loaded/)
    t.st.closeForTests()
    vi.doUnmock('../../lib/workshopDb')
    expect((await records()).map((r) => r.id).sort()).toEqual(list.map((s) => s.id).sort())
    const again = await boot()
    expect(again.st.storageMode()).toBe('indexeddb')
    expect(again.ws.useWorkshop.getState().shards.map((s) => s.id).sort()).toEqual(list.map((s) => s.id).sort())
    expect(again.ws.useWorkshop.getState().storageError).toBeNull()
  }, 30_000)

  it('a read that lands after the give-up is taken in place: no reload, saving back on, changes made meanwhile kept', async () => {
    const list = [shard('piece-a', 1), shard('piece-b', 2), shard('piece-c', 3)]
    await library(list)
    // The backup a load shows when it gives up: an older copy of the library.
    const older = { ...list[0], name: 'piece-a (old)', updatedAt: list[0].updatedAt - 1000 }
    mem.set(LOCAL_KEY, JSON.stringify([older, list[1], list[2]]))
    let release: () => void = () => {}
    const gate = new Promise<void>((r) => { release = r })
    vi.doMock('../../lib/workshopDb', async (orig) => {
      const real = await orig<typeof import('../../lib/workshopDb')>()
      return { ...real, readAll: async (d: IDBDatabase) => { await gate; return real.readAll(d) } }
    })
    const t = await openTab()
    const S = () => t.ws.useWorkshop.getState()
    // A change before the give-up, and changes after it, on the copy shown.
    S().addShard(newShard('made while loading'), 'made while loading')
    expect(await t.ws.hydrateWorkshop()).toBe('unavailable')
    expect(S().storageError).toMatch(/did not load.*not gone/)
    S().addShard(newShard('made after'), 'made after')
    S().rename(list[1].id, 'piece-b edited on the old copy')
    S().remove(list[2].id)
    // On the bench with an undo step from the old copy.
    t.ws.useWorkshop.setState({ open: true, currentId: list[0].id, past: [older] })
    const filed: Array<[string, string]> = []
    t.ws.fileCopiesWith((copy, source) => { filed.push([copy, source]) })
    expect(await S().saveNow()).toBe(false)
    release()
    await vi.waitFor(() => expect(t.st.storageMode()).toBe('indexeddb'), { timeout: 3000 })
    expect(S().storageError).toBeNull()
    const names = S().shards.map((s) => s.name)
    // The library as stored, not the old copy: piece-a at its newest, piece-c not deleted by a delete made on the old copy.
    expect(names).toEqual(expect.arrayContaining(['piece-a', 'piece-b', 'piece-c', 'made while loading', 'made after', 'piece-b edited on the old copy (unsaved edit)']))
    expect(names).not.toContain('piece-a (old)')
    expect(S().shards).toHaveLength(6)
    expect(S().notice).toMatch(/kept as copies/)
    // The copy is filed in the folder its shard is in.
    const copy = S().shards.find((m) => m.name === 'piece-b edited on the old copy (unsaved edit)')!
    expect(filed).toEqual([[copy.id, list[1].id]])
    // An undo can never put the old copy back over the library's.
    expect(S().past).toEqual([])
    expect(S().currentId).toBe(list[0].id)
    expect(await S().saveNow()).toBe(true)
    t.st.closeForTests()
    vi.doUnmock('../../lib/workshopDb')
    const rows = await records()
    expect(rows).toHaveLength(6)
    // Every stored shard is byte for byte what it was.
    for (const s of list) expect(rows.find((r) => r.id === s.id)?.json).toBe(JSON.stringify(s))
    const again = await boot()
    expect(again.ws.useWorkshop.getState().shards.map((s) => s.name).sort()).toEqual(names.slice().sort())
  })

  it('a late read keeps the shard on the bench, lets go of the old copy\'s undo at every level, and a shard only touched makes no copy', async () => {
    const list = [shard('piece-a', 1), shard('piece-b', 2)]
    await library(list)
    const olderB = { ...list[1], vertices: list[1].vertices.slice(0, 6), updatedAt: list[1].updatedAt - 1000 }
    mem.set(LOCAL_KEY, JSON.stringify([list[0], olderB]))
    let release: () => void = () => {}
    const gate = new Promise<void>((r) => { release = r })
    vi.doMock('../../lib/workshopDb', async (orig) => {
      const real = await orig<typeof import('../../lib/workshopDb')>()
      return { ...real, readAll: async (d: IDBDatabase) => { await gate; return real.readAll(d) } }
    })
    const t = await openTab()
    const S = () => t.ws.useWorkshop.getState()
    expect(await t.ws.hydrateWorkshop()).toBe('unavailable')
    // Touched, not edited: the old copy of piece-b as a new object with the same content (a settle, an unmark).
    const touched = S().shards.map((m) => (m.id === list[1].id ? { ...m } : m))
    t.ws.useWorkshop.setState({ shards: touched })
    t.st.persist(touched)
    // A new shard on the bench, opened from piece-b, whose own level holds an undo step of the old copy.
    const fresh = { ...newShard('made on the old copy'), id: 'fresh-one' }
    expect(S().addShard(fresh, fresh.name, 'fresh-one')?.id).toBe('fresh-one')
    t.ws.useWorkshop.setState({ open: true, currentId: 'fresh-one', backStack: [{ id: list[1].id, child: 'fresh-one', past: [olderB], future: [] }] })
    release()
    await vi.waitFor(() => expect(t.st.storageMode()).toBe('indexeddb'), { timeout: 3000 })
    expect(S().currentId).toBe('fresh-one')
    expect(S().backStack[0].past).toEqual([])
    expect(S().shards.map((m) => m.name).sort()).toEqual(['made on the old copy', 'piece-a', 'piece-b'])
    expect(S().shards.find((m) => m.id === list[1].id)?.vertices).toHaveLength(12)
    expect(await S().saveNow()).toBe(true)
    t.st.closeForTests()
    vi.doUnmock('../../lib/workshopDb')
    const rows = await records()
    expect(rows.find((r) => r.id === list[1].id)?.json).toBe(JSON.stringify(list[1]))
    expect(rows.map((r) => r.id)).toContain('fresh-one')
  })

  it('RECOVER SHARDS while a given-up read is out: what it puts back is read in once the read lands', async () => {
    const list = [shard('piece-a', 1), shard('piece-b', 2)]
    await library(list)
    let release: () => void = () => {}
    const gate = new Promise<void>((r) => { release = r })
    vi.doMock('../../lib/workshopDb', async (orig) => {
      const real = await orig<typeof import('../../lib/workshopDb')>()
      let first = true
      // The load's read is a snapshot from before the recovery; only its answer is late. RECOVER's own read is not held.
      return { ...real, readAll: async (d: IDBDatabase, ...rest: unknown[]) => { const res = await (real.readAll as (...a: unknown[]) => ReturnType<typeof real.readAll>)(d, ...rest); if (first) { first = false; await gate } return res } }
    })
    const t = await openTab()
    expect(await t.ws.hydrateWorkshop()).toBe('unavailable')
    const newerA = { ...list[0], name: 'piece-a recovered', updatedAt: Date.now() + 60_000 }
    mem.set(LOCAL_KEY, JSON.stringify([newerA]))
    expect(await t.st.recoverShards()).toEqual({ ok: true, copies: 1, restored: 1, reload: true })
    release()
    await vi.waitFor(() => expect(t.ws.useWorkshop.getState().shards.map((m) => m.name)).toContain('piece-a recovered'), { timeout: 3000 })
    expect(t.st.storageMode()).toBe('indexeddb')
  })

  it('a late read drops a shard added meanwhile under an id the library holds (a TAKE, OPEN IN WORKSHOP): the library\'s stays, no copy', async () => {
    const list = [shard('piece-a', 1), shard('piece-b', 2)]
    await library(list)
    // The backup is older than piece-a: it holds only piece-b.
    mem.set(LOCAL_KEY, JSON.stringify([list[1]]))
    let release: () => void = () => {}
    const gate = new Promise<void>((r) => { release = r })
    vi.doMock('../../lib/workshopDb', async (orig) => {
      const real = await orig<typeof import('../../lib/workshopDb')>()
      return { ...real, readAll: async (d: IDBDatabase) => { await gate; return real.readAll(d) } }
    })
    const t = await openTab()
    const S = () => t.ws.useWorkshop.getState()
    expect(await t.ws.hydrateWorkshop()).toBe('unavailable')
    // A copy of piece-a comes in under its own id (a published version, older than the library's).
    const taken = { ...list[0], name: 'piece-a as published', vertices: list[0].vertices.slice(0, 4) }
    expect(S().addShard(taken, taken.name, list[0].id)?.id).toBe(list[0].id)
    release()
    await vi.waitFor(() => expect(t.st.storageMode()).toBe('indexeddb'), { timeout: 3000 })
    expect(S().shards.map((m) => m.name).sort()).toEqual(['piece-a', 'piece-b'])
    expect(S().shards.find((m) => m.id === list[0].id)?.vertices).toHaveLength(12)
    expect(await S().saveNow()).toBe(true)
    t.st.closeForTests()
    vi.doUnmock('../../lib/workshopDb')
    expect((await records()).find((r) => r.id === list[0].id)?.json).toBe(JSON.stringify(list[0]))
  })

  describe('a shard added under an id the library holds, then really worked on, is never dropped', () => {
    /** piece-b as OPEN IN WORKSHOP or a TAKE brings it in: the published version, under its own id. */
    const bring = (b: ShardModel): ShardModel => ({ ...b, name: 'piece-b as published', vertices: b.vertices.slice(0, 4) })
    async function landsWithWork(when: 'after the give-up' | 'before the give-up', backup: 'with piece-b' | 'without piece-b'): Promise<void> {
      const list = [shard('piece-a', 1), shard('piece-b', 2)]
      await library(list)
      mem.set(LOCAL_KEY, JSON.stringify(backup === 'with piece-b' ? list : [list[0]]))
      let release: () => void = () => {}
      const gate = new Promise<void>((r) => { release = r })
      vi.doMock('../../lib/workshopDb', async (orig) => {
        const real = await orig<typeof import('../../lib/workshopDb')>()
        return { ...real, readAll: async (d: IDBDatabase) => { await gate; return real.readAll(d) } }
      })
      const t = await openTab()
      const S = () => t.ws.useWorkshop.getState()
      const work = (): void => {
        expect(S().addShard(bring(list[1]), 'piece-b as published', list[1].id)?.id).toBe(list[1].id)
        S().rename(list[1].id, 'piece-b REAL WORK')
      }
      if (when === 'before the give-up') {
        const loading = t.ws.hydrateWorkshop()
        work()
        expect(await loading).toBe('unavailable')
      } else {
        expect(await t.ws.hydrateWorkshop()).toBe('unavailable')
        work()
      }
      release()
      await vi.waitFor(() => expect(t.st.storageMode()).toBe('indexeddb'), { timeout: 3000 })
      const names = S().shards.map((m) => m.name)
      expect(names).toContain('piece-b REAL WORK (unsaved edit)')
      expect(S().shards.find((m) => m.id === list[1].id)?.name).toBe('piece-b')
      expect(await S().saveNow()).toBe(true)
      t.st.closeForTests()
      vi.doUnmock('../../lib/workshopDb')
      const rows = await records()
      expect(rows.find((r) => r.id === list[1].id)?.json).toBe(JSON.stringify(list[1]))
      expect(rows.filter((r) => (JSON.parse(r.json) as ShardModel).name === 'piece-b REAL WORK (unsaved edit)')).toHaveLength(1)
    }
    it('added after the give-up, renamed: a copy with the work', () => landsWithWork('after the give-up', 'without piece-b'))
    it('added before the give-up (while loading), renamed, the backup without it: a copy with the work', () => landsWithWork('before the give-up', 'without piece-b'))
    it('added before the give-up (while loading), renamed, the backup with it: a copy with the work', () => landsWithWork('before the give-up', 'with piece-b'))

    it('added while loading and renamed, on a load that finishes in time: a copy with the work', async () => {
      const list = [shard('piece-a', 1), shard('piece-b', 2)]
      await library(list)
      vi.doMock('../../lib/workshopDb', async (orig) => {
        const real = await orig<typeof import('../../lib/workshopDb')>()
        return { ...real, readAll: async (d: IDBDatabase) => { await new Promise((r) => setTimeout(r, 60)); return real.readAll(d) } }
      })
      const t = await openTab()
      const S = () => t.ws.useWorkshop.getState()
      const loading = t.ws.hydrateWorkshop()
      expect(S().addShard(bring(list[1]), 'piece-b as published', list[1].id)?.id).toBe(list[1].id)
      S().rename(list[1].id, 'piece-b REAL WORK')
      // And one only brought in, never touched: dropped, the library's stays.
      expect(S().addShard({ ...list[0], name: 'piece-a as published', vertices: list[0].vertices.slice(0, 3) }, 'piece-a as published', list[0].id)?.id).toBe(list[0].id)
      expect(await loading).toBe('indexeddb')
      expect(S().shards.map((m) => m.name).sort()).toEqual(['piece-a', 'piece-b', 'piece-b REAL WORK (unsaved edit)'])
      expect(await S().saveNow()).toBe(true)
      t.st.closeForTests()
      vi.doUnmock('../../lib/workshopDb')
      const rows = await records()
      expect(rows).toHaveLength(3)
      for (const s of list) expect(rows.find((r) => r.id === s.id)?.json).toBe(JSON.stringify(s))
    })
  })

  it('RECOVER SHARDS while a given-up read is out, and the read lands before RECOVER ends: read in at once, no reload', async () => {
    const list = [shard('piece-a', 1), shard('piece-b', 2)]
    await library(list)
    let releaseLoad: () => void = () => {}
    const loadGate = new Promise<void>((r) => { releaseLoad = r })
    vi.doMock('../../lib/workshopDb', async (orig) => {
      const real = await orig<typeof import('../../lib/workshopDb')>()
      let calls = 0
      return {
        ...real,
        readAll: async (d: IDBDatabase, ...rest: unknown[]) => {
          const n = ++calls
          // The load's read: a snapshot from before the recovery, its answer late.
          const res = await (real.readAll as (...a: unknown[]) => ReturnType<typeof real.readAll>)(d, ...rest)
          if (n === 1) await loadGate
          // RECOVER's own read: the load lands, and is taken in place, while RECOVER is still running.
          if (n === 2) { releaseLoad(); await new Promise((r) => setTimeout(r, 50)) }
          return res
        },
      }
    })
    const t = await openTab()
    expect(await t.ws.hydrateWorkshop()).toBe('unavailable')
    const newerA = { ...list[0], name: 'piece-a recovered', updatedAt: Date.now() + 60_000 }
    mem.set(LOCAL_KEY, JSON.stringify([newerA]))
    expect(await t.st.recoverShards()).toEqual({ ok: true, copies: 1, restored: 1, reload: false })
    expect(t.st.storageMode()).toBe('indexeddb')
    expect(t.ws.useWorkshop.getState().shards.map((m) => m.name).sort()).toEqual(['piece-a recovered', 'piece-b'])
  })

  it('a read that is slow but moving is never given up', async () => {
    const list = Array.from({ length: 12 }, (_, i) => shard(`piece-${i}`, i))
    await library(list)
    vi.doMock('../../lib/workshopDb', async (orig) => {
      const real = await orig<typeof import('../../lib/workshopDb')>()
      // Each record arrives 60 ms after the last: 720 ms in all, past the 150 ms stall clock, never 150 ms without one.
      return {
        ...real,
        readAll: async (d: IDBDatabase, onPage?: (r: import('../../lib/workshopDb').ShardRecord[]) => void, opts?: import('../../lib/workshopDb').ReadOptions) => {
          const { records, malformed } = await real.readAll(d)
          ;(opts as { onTotal?: (n: number) => void } | undefined)?.onTotal?.(records.length)
          for (const r of records) { await new Promise((res) => setTimeout(res, 60)); onPage?.([r]) }
          return { records: [], malformed }
        },
      }
    })
    const t = await openTab()
    const seen: Array<string | null> = []
    t.ws.useWorkshop.subscribe((s) => seen.push(s.storageError))
    expect(await t.ws.hydrateWorkshop()).toBe('indexeddb')
    expect(t.ws.useWorkshop.getState().shards.map((s) => s.id)).toEqual(list.map((s) => s.id))
    expect(t.ws.useWorkshop.getState().storageError).toBeNull()
    expect(seen.some((m) => /did not load/.test(m ?? ''))).toBe(false)
    // The line counts up as it reads.
    expect(seen).toContain('LOADING SHARDS · 12 / 12')
    expect(seen.some((m) => /^LOADING SHARDS · [1-9] \/ 12$/.test(m ?? ''))).toBe(true)
  })

  it('what another tab commits while a given-up read is out is read in once it lands', async () => {
    const list = [shard('piece-a', 1), shard('piece-b', 2)]
    await library(list)
    let release: () => void = () => {}
    const gate = new Promise<void>((r) => { release = r })
    vi.doMock('../../lib/workshopDb', async (orig) => {
      const real = await orig<typeof import('../../lib/workshopDb')>()
      // The read itself is done at once, a snapshot from before the other tab's commit; only its answer is late.
      return { ...real, readAll: async (d: IDBDatabase, ...rest: unknown[]) => { const res = await (real.readAll as (...a: unknown[]) => ReturnType<typeof real.readAll>)(d, ...rest); await gate; return res } }
    })
    const slow = await openTab()
    expect(await slow.ws.hydrateWorkshop()).toBe('unavailable')
    vi.doUnmock('../../lib/workshopDb')
    // Another tab, loaded normally, adds a shard and edits one.
    const other = await openTab()
    expect(await other.ws.hydrateWorkshop()).toBe('indexeddb')
    other.ws.useWorkshop.getState().addShard(shard('from the other tab', 9), 'from the other tab')
    other.ws.useWorkshop.getState().rename(list[0].id, 'piece-a renamed elsewhere')
    expect(await other.ws.useWorkshop.getState().saveNow()).toBe(true)
    release()
    await vi.waitFor(() => {
      const names = slow.ws.useWorkshop.getState().shards.map((s) => s.name)
      expect(names).toContain('from the other tab')
      expect(names).toContain('piece-a renamed elsewhere')
    }, { timeout: 3000 })
    expect(slow.st.storageMode()).toBe('indexeddb')
  })

  it('RECOVER SHARDS waits for a load still reading', async () => {
    await library([shard('piece-a', 1)])
    vi.doMock('../../lib/workshopDb', async (orig) => {
      const real = await orig<typeof import('../../lib/workshopDb')>()
      return { ...real, readAll: async (d: IDBDatabase) => { await new Promise((r) => setTimeout(r, 100)); return real.readAll(d) } }
    })
    const t = await openTab()
    const loading = t.ws.hydrateWorkshop()
    expect(await t.st.recoverShards()).toEqual({ ok: false, error: expect.stringMatching(/still loading/) })
    expect(await loading).toBe('indexeddb')
  })

  it('a load that is only slow clears its line once it lands', async () => {
    const list = [shard('piece-a', 1)]
    await library(list)
    vi.doMock('../../lib/workshopDb', async (orig) => {
      const real = await orig<typeof import('../../lib/workshopDb')>()
      return { ...real, readAll: async (d: IDBDatabase) => { await new Promise((r) => setTimeout(r, 60)); return real.readAll(d) } }
    })
    const t = await openTab()
    expect(await t.ws.hydrateWorkshop()).toBe('indexeddb')
    expect(t.ws.useWorkshop.getState().storageError).toBeNull()
    expect(t.ws.useWorkshop.getState().shards).toHaveLength(1)
  })
})

describe('a list that cannot be read', () => {
  it('is never taken for an empty library and written over', async () => {
    const torn = '[{"id":"test-kit/piece-a","name":"piece-a","vertices":[{"p":[0,'
    mem.set(LOCAL_KEY, torn)
    vi.doMock('../../lib/workshopDb', async (orig) => ({
      ...(await orig<typeof import('../../lib/workshopDb')>()),
      openWorkshopDb: () => Promise.reject(new Error('no database here')),
      databaseExists: async () => false,
    }))
    const t = await openTab()
    expect(await t.ws.hydrateWorkshop()).toBe('unavailable')
    expect(t.ws.useWorkshop.getState().storageError).toMatch(/could not be read/)
    t.ws.useWorkshop.getState().addShard(newShard('made meanwhile'), 'made meanwhile')
    expect(await t.ws.useWorkshop.getState().saveNow()).toBe(false)
    expect(mem.get(LOCAL_KEY)).toBe(torn)
  })
})

describe('RECOVER SHARDS', () => {
  it('puts back what every kept copy has and the library lacks; never deletes, never makes a shard older, never brings back a deleted one', async () => {
    const a1 = shard('piece-a', 1, 1000)
    const b = shard('piece-b', 2, 1000)
    const gone = shard('piece-gone', 3, 1000)
    const t = await library([a1, b, gone])
    t.ws.useWorkshop.getState().rename(a1.id, 'piece-a edited')
    t.ws.useWorkshop.getState().remove(gone.id)
    expect(await t.ws.useWorkshop.getState().saveNow()).toBe(true)
    // Copies kept elsewhere: an older build's localStorage list, and the kv backup with a copy set aside beside it.
    // Work done since the move, kept only in an older copy; and a shard deleted long before it, which left no tombstone.
    const later = Date.now() + 60_000
    const extraLocal = shard('piece-only-in-local', 4, later)
    const longGone = shard('piece-deleted-before-the-move', 6, 1500)
    mem.set(LOCAL_KEY, JSON.stringify([a1, gone, extraLocal]))
    const extraKv = shard('piece-only-in-kv', 5, later)
    const { openDatabase } = await import('../../lib/idb')
    const kv = await openDatabase('onosendai:kv', 1, [['entries', 'key']], (tx) => {
      if (!tx.db.objectStoreNames.contains('superseded')) tx.db.createObjectStore('superseded', { autoIncrement: true })
    })
    await new Promise<void>((resolve, reject) => {
      const tx = kv.transaction(['entries', 'superseded'], 'readwrite')
      tx.objectStore('entries').put({ key: LOCAL_KEY, value: JSON.stringify([a1, b]), seen: 'x', at: 1 })
      tx.objectStore('superseded').add({ key: LOCAL_KEY, value: JSON.stringify([extraKv, longGone]), at: 2, why: 'test' })
      tx.oncomplete = () => resolve()
      tx.onerror = () => reject(tx.error)
    })
    kv.close()

    const r = await t.st.recoverShards()
    expect(r).toEqual({ ok: true, copies: 3, restored: 2, reload: false })
    const names = t.ws.useWorkshop.getState().shards.map((s) => s.name).sort()
    expect(names).toEqual(['piece-a edited', 'piece-b', 'piece-only-in-kv', 'piece-only-in-local'])
    // And it is the library, not only this tab's list.
    const again = await boot()
    expect(again.ws.useWorkshop.getState().shards.map((s) => s.name).sort()).toEqual(names)
    // Every copy it read from is as it was.
    expect(mem.get(LOCAL_KEY)).toBe(JSON.stringify([a1, gone, extraLocal]))
    // A second run finds nothing more.
    expect(await again.st.recoverShards()).toEqual({ ok: true, copies: 3, restored: 0, reload: false })
  })

  it('in a tab whose load did not finish, merges into the database and asks for a reload', async () => {
    const list = [shard('piece-a', 1), shard('piece-b', 2)]
    await library(list)
    const extra = shard('piece-extra', 3, Date.now() + 60_000)
    vi.doMock('../../lib/workshopDb', async (orig) => ({
      ...(await orig<typeof import('../../lib/workshopDb')>()),
      readAll: (() => {
        let first = true
        return async (d: IDBDatabase) => {
          if (first) { first = false; return new Promise(() => {}) }
          const real = await vi.importActual<typeof import('../../lib/workshopDb')>('../../lib/workshopDb')
          return real.readAll(d)
        }
      })(),
    }))
    const t = await openTab()
    expect(await t.ws.hydrateWorkshop()).toBe('unavailable')
    // A copy only an older build's localStorage list holds, written after this load read it.
    mem.set(LOCAL_KEY, JSON.stringify([extra]))
    const r = await t.st.recoverShards()
    expect(r).toEqual({ ok: true, copies: 1, restored: 1, reload: true })
    t.st.closeForTests()
    vi.doUnmock('../../lib/workshopDb')
    const again = await boot()
    expect(again.ws.useWorkshop.getState().shards.map((s) => s.name).sort()).toEqual(['piece-a', 'piece-b', 'piece-extra'])
  })
})

describe('a hidden tab', () => {
  it('does not read the shards another tab wrote until it is shown, so a frozen read can never hold their store', async () => {
    const list = [shard('piece-a', 1), shard('piece-b', 2)]
    await library(list)
    const listeners: Array<() => void> = []
    const doc = { visibilityState: 'visible', cookie: '', addEventListener: (ev: string, f: () => void) => { if (ev === 'visibilitychange') listeners.push(f) } }
    ;(globalThis as { document?: unknown }).document = doc
    try {
      const a = await openTab()
      await a.ws.hydrateWorkshop()
      const b = await openTab()
      await b.ws.hydrateWorkshop()
      doc.visibilityState = 'hidden'
      a.ws.useWorkshop.getState().rename(list[0].id, 'renamed in tab one')
      expect(await a.ws.useWorkshop.getState().saveNow()).toBe(true)
      await new Promise((r) => setTimeout(r, 80))
      // Hidden: tab two has not read it.
      expect(b.ws.useWorkshop.getState().shards.find((s) => s.id === list[0].id)!.name).toBe('piece-a')
      doc.visibilityState = 'visible'
      for (const f of listeners) f()
      await vi.waitFor(() => expect(b.ws.useWorkshop.getState().shards.find((s) => s.id === list[0].id)!.name).toBe('renamed in tab one'))
    } finally {
      delete (globalThis as { document?: unknown }).document
    }
  })
})

describe('a tab killed in the middle of a write', () => {
  it('leaves every shard whole, old or new, at every step of an import write', async () => {
    const N = 6
    const old = Array.from({ length: N }, (_, i) => shard(`piece-${i}`, i, 1000))
    const fresh = old.map((s, i) => ({ ...s, vertices: s.vertices.slice(0, 3 + i), updatedAt: 9000 }))
    for (let killAt = 0; killAt <= N; killAt++) {
      ;(globalThis as { indexedDB: IDBFactory }).indexedDB = new IDBFactory()
      mem.clear()
      const t = await library(old)
      // The process dies at the killAt-th record of the commit: the transaction never completes.
      const realPut = IDBObjectStore.prototype.put
      let puts = 0
      const spy = vi.spyOn(IDBObjectStore.prototype, 'put').mockImplementation(function (this: IDBObjectStore, ...args: Parameters<IDBObjectStore['put']>) {
        // From that record on, every write fails, the retry's too: the commit never lands.
        if (this.name === 'shards' && puts++ >= killAt) throw new DOMException('killed', 'UnknownError')
        return realPut.apply(this, args)
      })
      for (const s of fresh) void t.ws.useWorkshop.getState().replaceShard(s.id, s)
      const saved = await t.ws.useWorkshop.getState().saveNow()
      spy.mockRestore()
      t.st.closeForTests()
      const again = await boot()
      const shards = again.ws.useWorkshop.getState().shards
      expect(shards).toHaveLength(N)
      for (let i = 0; i < N; i++) {
        const got = shards.find((s) => s.id === old[i].id)!
        expect([old[i].vertices.length, fresh[i].vertices.length]).toContain(got.vertices.length)
      }
      // One transaction: every new version or none, and saveNow said which.
      expect(saved).toBe(killAt === N)
      for (let i = 0; i < N; i++) expect(shards.find((s) => s.id === old[i].id)!.vertices.length).toBe((saved ? fresh : old)[i].vertices.length)
    }
  })
})
