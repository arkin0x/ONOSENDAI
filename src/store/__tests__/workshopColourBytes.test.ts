/**
 * workshopColourBytes.test.ts: workshop schema 3, colours stored as whole
 * numbers 0..255 (lib/workshopColours.ts, lib/workshopDb.ts convertColours,
 * store/workshopStorage.ts smallerColours).
 *
 * What would go wrong silently, on the one device that holds the work: a
 * library half converted and read in the wrong form (every colour white, or
 * black); a conversion that fails and leaves neither the old copy nor a new
 * one; a reload mid-way that leaves a mix nothing can read; an older tab
 * writing floats over bytes. So, through the store over a (fake) IndexedDB
 * an older build left: what is written and read back, the conversion and its
 * backup, a conversion that fails or does not verify (nothing changes), one
 * cut short (the next load does it), an empty library, two tabs at once, and
 * the gate that keeps an older bundle out.
 *
 * A page load is a fresh copy of the store's modules over the same IndexedDB
 * and localStorage, as in workshopIdbStorage.test.ts.
 */
import 'fake-indexeddb/auto'
import { IDBFactory } from 'fake-indexeddb'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { newShard, vertexAt, type ShardModel } from 'sno-core/shards'
import { coloursFromBytes, coloursToBytes, fromByte, parseStored, snapped, toByte } from '../../lib/workshopColours'
import { versionFileOf } from '../../lib/chainRulesEpoch'
import { savesBlockedBy } from '../../lib/versionGate'
import { WORKSHOP_SCHEMA } from '../../lib/workshopSchema'

const WORKSHOP_DB = 'onosendai:workshop'
const MOVED_KEY = 'onosendai:shards:moved'
const FAILED_KEY = 'onosendai:workshop:coloursFailed'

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

type WorkshopMod = typeof import('../useWorkshop')
type StorageMod = typeof import('../workshopStorage')
interface Tab { ws: WorkshopMod; st: StorageMod; notices: string[] }

const openTabs: Tab[] = []
async function openTab(): Promise<Tab> {
  vi.resetModules()
  const ws = await import('../useWorkshop')
  const st = await import('../workshopStorage')
  const t: Tab = { ws, st, notices: [] }
  ws.useWorkshop.subscribe((s, prev) => { if (s.notice && s.notice !== prev.notice) t.notices.push(s.notice) })
  openTabs.push(t)
  return t
}
let lastTab: Tab | null = null
async function boot(): Promise<Tab> {
  lastTab?.st.closeForTests()
  const t = await openTab()
  await t.ws.hydrateWorkshop()
  lastTab = t
  return t
}

/** A shard with vertex colours and face colours: on 1/255 steps unless `offStep`, as a kit import or a clipped cut can leave them. */
function painted(name: string, seed: number, offStep = false): ShardModel {
  const s = newShard(name)
  const ch = (i: number): number => (offStep ? ((i * 37 + seed) % 1000) / 999.7 : ((i * 37 + seed) % 256) / 255)
  const vertices = Array.from({ length: 30 }, (_, i) => vertexAt([i % 5, Math.floor(i / 5) % 3, i % 2], [ch(i), ch(i + 1), ch(i + 2)]))
  const faces = Array.from({ length: 20 }, (_, i) => [i, i + 1, i + 2] as [number, number, number])
  const facecolors = faces.map((_, i) => [ch(i + 3), ch(i * 2), ch(i * 5)] as [number, number, number])
  return { ...s, vertices, faces, facecolors, palette: [[255, 0, 0], [0, 0, 255]], updatedAt: 1_700_000_000_000 + seed }
}

interface OldRecord { id: string; seq: number; updatedAt: number; json: string }

/**
 * The database as a schema 2 build left it: version 1, three stores, the
 * move's mark, and each shard as JSON with float colours.
 */
async function seedOld(list: unknown[], extra: OldRecord[] = []): Promise<OldRecord[]> {
  const recs: OldRecord[] = list.map((m, i) => ({ id: (m as ShardModel).id, seq: i, updatedAt: (m as ShardModel).updatedAt ?? 0, json: JSON.stringify(m) }))
  const all = [...recs, ...extra]
  const d = await new Promise<IDBDatabase>((resolve, reject) => {
    const req = indexedDB.open(WORKSHOP_DB, 1)
    req.onupgradeneeded = () => {
      req.result.createObjectStore('shards', { keyPath: 'id' })
      req.result.createObjectStore('tombstones', { keyPath: 'id' })
      req.result.createObjectStore('meta', { keyPath: 'key' })
    }
    req.onsuccess = () => resolve(req.result)
    req.onerror = () => reject(req.error)
  })
  await new Promise<void>((resolve, reject) => {
    const tx = d.transaction(['shards', 'meta'], 'readwrite')
    for (const r of all) tx.objectStore('shards').put(r)
    tx.objectStore('meta').put({ key: 'migrated', value: { gen: 'old-gen', at: 1_700_000_000_000, count: all.length, lsLength: 0, lsHash: 0 } })
    tx.oncomplete = () => resolve()
    tx.onerror = () => reject(tx.error)
  })
  d.close()
  mem.set(MOVED_KEY, 'yes')
  return all
}

type Row = { id: unknown } & Record<string, unknown>
/** Every row of a store, as stored. */
async function rows(store: string): Promise<Row[]> {
  const { openWorkshopDb } = await import('../../lib/workshopDb')
  const d = await openWorkshopDb()
  try {
    return await new Promise((resolve, reject) => {
      const q = d.transaction(store, 'readonly').objectStore(store).getAll()
      q.onsuccess = () => resolve(q.result as Row[])
      q.onerror = () => reject(q.error)
    })
  } finally { d.close() }
}
async function coloursMark(): Promise<unknown> {
  return (await rows('meta')).find((r) => r.key === 'colours')?.value ?? null
}
/** What a shard reads back as after the move to bytes: the store's own read of a model, with every colour round(x * 255) / 255. */
const expectedAfter = (st: StorageMod, m: ShardModel): ShardModel => st.normalizeOne(snapped(JSON.parse(JSON.stringify(m))))!
const sortById = <T extends { id: unknown }>(xs: T[]): T[] => xs.slice().sort((a, b) => String(a.id).localeCompare(String(b.id)))

beforeEach(() => {
  for (const t of openTabs.splice(0)) t.st.closeForTests()
  lastTab = null
  ;(globalThis as { indexedDB: IDBFactory }).indexedDB = new IDBFactory()
  mem.clear()
})

afterEach(() => {
  vi.doUnmock('../../lib/workshopColours')
  vi.restoreAllMocks()
})

describe('colours as bytes, and back', () => {
  it('every colour on a 1/255 step comes back bit for bit', () => {
    for (let n = 0; n <= 255; n++) {
      expect(toByte(n / 255)).toBe(n)
      expect(fromByte(toByte(n / 255))).toBe(n / 255)
    }
  })

  it('rounds a colour off the steps as publishing does, clamps one out of range, and leaves anything not a number', () => {
    expect(toByte(0.5)).toBe(128)
    expect(toByte(0.123456)).toBe(31)
    expect(toByte(1.2)).toBe(255)
    expect(toByte(-0.1)).toBe(0)
    expect(toByte(null)).toBeNull()
    expect(snapped({ vertices: [{ p: [0, 0, 0], c: [0.123456, 1.2, null] }] })).toEqual({ vertices: [{ p: [0, 0, 0], c: [31 / 255, 1, null] }] })
  })

  it('touches only vertex and face colours, and keeps every field in its place', () => {
    const m = { ...painted('p', 3), objects: { 'a:b:c': { colors: [0.5, 2] } }, extra: { c: [0.5] } }
    const b = coloursToBytes(m)
    expect(Object.keys(b)).toEqual(Object.keys(m))
    expect(b.vertices.map((v) => Object.keys(v))).toEqual(m.vertices.map((v) => Object.keys(v)))
    expect(b.palette).toBe(m.palette)
    expect(b.objects).toBe(m.objects)
    expect(b.extra).toBe(m.extra)
    expect(b.vertices[0].p).toEqual(m.vertices[0].p)
    for (const v of b.vertices) for (const c of v.c) expect(Number.isInteger(c)).toBe(true)
    for (const f of b.facecolors!) for (const c of f) expect(Number.isInteger(c)).toBe(true)
    expect(coloursFromBytes(b)).toEqual(m)
    // The read's own path (decoded in place after the parse) gives the same, bit for bit.
    expect(parseStored(JSON.stringify(b), 'bytes')).toEqual(JSON.parse(JSON.stringify(m)))
    // A record without the mark is floats, read as they are.
    expect(parseStored(JSON.stringify(m), undefined)).toEqual(JSON.parse(JSON.stringify(m)))
  })
})

describe('the store writes bytes and reads them back', () => {
  it('a saved shard is stored with byte colours, marked, and reloads exactly as it was', async () => {
    const { ws } = await boot()
    const m = painted('saved', 1)
    const id = ws.useWorkshop.getState().addShard(m, 'saved')!.id
    expect(await ws.useWorkshop.getState().saveNow()).toBe(true)
    const before = ws.useWorkshop.getState().shards.find((s) => s.id === id)!
    const [r] = (await rows('shards')).filter((x) => x.id === id)
    expect(r.colours).toBe('bytes')
    const stored = JSON.parse(r.json as string) as ShardModel
    expect(stored.vertices[1].c).toEqual(m.vertices[1].c.map((x) => Math.round(x * 255)))
    expect(stored.facecolors![2]).toEqual(m.facecolors![2].map((x) => Math.round(x * 255)))
    expect((r.json as string).length).toBeLessThan(JSON.stringify(before).length * 0.75)
    const again = await boot()
    expect(again.ws.useWorkshop.getState().shards.find((s) => s.id === id)).toEqual(before)
  })

  it('a fresh device starts in bytes: an empty library is converted at once, with nothing to back up', async () => {
    const { st } = await boot()
    expect(st.storageMode()).toBe('indexeddb')
    expect(await coloursMark()).toMatchObject({ count: 0, converted: 0, asIs: 0 })
    expect(await rows('shardsSchema2')).toEqual([])
  })
})

describe('the conversion of a library an older build left', () => {
  it('backs up every record exactly, converts, verifies, and switches: the library reads the same', async () => {
    const list = Array.from({ length: 90 }, (_, i) => painted(`piece ${i}`, i))
    const old = await seedOld(list)
    const { ws, st } = await boot()
    expect(st.storageMode()).toBe('indexeddb')
    const shards = ws.useWorkshop.getState().shards
    expect(shards.map((s) => s.id)).toEqual(list.map((s) => s.id))
    // Every colour here is on a step: the library reads exactly as the float records did.
    shards.forEach((s, i) => expect(s).toEqual(st.normalizeOne(JSON.parse(old[i].json))))
    // The backup is every record as it was, byte for byte.
    expect(sortById(await rows('shardsSchema2'))).toEqual(sortById(old as unknown as Row[]))
    // The library is all bytes, with seq and updatedAt as they were.
    const now = sortById(await rows('shards'))
    for (const [i, r] of now.entries()) {
      const was = sortById(old)[i]
      expect(r.colours).toBe('bytes')
      expect([r.id, r.seq, r.updatedAt]).toEqual([was.id, was.seq, was.updatedAt])
    }
    expect(await coloursMark()).toMatchObject({ count: 90, converted: 90, asIs: 0 })
    expect(mem.has(FAILED_KEY)).toBe(false)
    // Converted once: the next load finds the mark and reads, nothing more.
    const again = await boot()
    expect(again.ws.useWorkshop.getState().shards).toEqual(shards)
  })

  it('a kit shard with colours off the 1/255 steps reads back as round(x * 255) / 255, everything else identical', async () => {
    const kit = painted('kit piece', 7, true)
    expect(kit.vertices.some((v) => v.c.some((x) => Math.round(x * 255) / 255 !== x))).toBe(true)
    await seedOld([kit])
    const { ws, st } = await boot()
    const got = ws.useWorkshop.getState().shards[0]
    expect(got).toEqual(expectedAfter(st, kit))
    // Worked out here too, apart from any helper: each colour is round(x * 255) / 255.
    got.vertices.forEach((v, i) => expect(v.c).toEqual(kit.vertices[i].c.map((x) => Math.round(x * 255) / 255)))
    got.facecolors!.forEach((c, i) => expect(c).toEqual(kit.facecolors![i].map((x) => Math.round(x * 255) / 255)))
    for (const [i, v] of got.vertices.entries()) {
      expect(v.p).toEqual(kit.vertices[i].p)
      v.c.forEach((x, k) => expect(Math.abs(x - kit.vertices[i].c[k])).toBeLessThanOrEqual(0.5 / 255 + 1e-12))
    }
    expect(got.faces).toEqual(kit.faces)
  })

  it('a record that does not parse is backed up and left exactly as it is; one already in bytes is not converted twice', async () => {
    const good = painted('good', 1)
    const already = painted('already bytes', 2)
    const broken: OldRecord = { id: 'zz-broken', seq: 9, updatedAt: 0, json: '{"id":"zz-broken", not json' }
    const old = await seedOld([good], [broken, { id: already.id, seq: 3, updatedAt: already.updatedAt!, json: JSON.stringify(coloursToBytes(already)), colours: 'bytes' } as OldRecord])
    const { ws, st } = await boot()
    expect(ws.useWorkshop.getState().shards.map((s) => s.name).sort()).toEqual(['already bytes', 'good'])
    expect(st.skippedRecords()).toBe(1)
    const now = await rows('shards')
    expect(now.find((r) => r.id === 'zz-broken')).toEqual(broken)
    expect(now.find((r) => r.id === already.id)).toEqual(old[2])
    expect(sortById(await rows('shardsSchema2'))).toEqual(sortById(old as unknown as Row[]))
    expect(await coloursMark()).toMatchObject({ count: 3, converted: 1, asIs: 1 })
  })

  it('a conversion that fails (the backup does not fit) changes nothing, says so once, and the workshop works as before', async () => {
    const list = Array.from({ length: 12 }, (_, i) => painted(`piece ${i}`, i))
    const old = await seedOld(list)
    // QuotaExceededError on the backup's write, as a phone with no room left would answer.
    const put = IDBObjectStore.prototype.put
    const spy = vi.spyOn(IDBObjectStore.prototype, 'put').mockImplementation(function (this: IDBObjectStore, ...args: Parameters<IDBObjectStore['put']>) {
      if (this.name === 'shardsSchema2') throw new DOMException('full', 'QuotaExceededError')
      return put.apply(this, args)
    })
    const t = await boot()
    expect(t.st.storageMode()).toBe('indexeddb')
    // Nothing changed: every record exactly as the older build left it, no backup, no mark.
    expect(sortById(await rows('shards'))).toEqual(sortById(old as unknown as Row[]))
    expect(await rows('shardsSchema2')).toEqual([])
    expect(await coloursMark()).toBeNull()
    expect(Number(mem.get(FAILED_KEY)!.split(':')[0])).toBeGreaterThan(0)
    expect(t.notices.some((n) => n.includes('did not finish'))).toBe(true)
    // The library reads as it did, and an edit saves (in bytes, marked, beside the float records).
    const shards = t.ws.useWorkshop.getState().shards
    shards.forEach((s, i) => expect(s).toEqual(t.st.normalizeOne(JSON.parse(old[i].json))))
    t.ws.useWorkshop.getState().rename(list[0].id, 'renamed after the failure')
    expect(await t.ws.useWorkshop.getState().saveNow()).toBe(true)
    const edited = (await rows('shards')).find((r) => r.id === list[0].id)!
    expect(edited.colours).toBe('bytes')
    spy.mockRestore()
    // The next load within the wait does not try again, and reads the mixed library right.
    const again = await boot()
    expect(await coloursMark()).toBeNull()
    const read = again.ws.useWorkshop.getState().shards
    expect(read[0]).toEqual({ ...shards[0], name: 'renamed after the failure', updatedAt: read[0].updatedAt })
    read.slice(1).forEach((s, i) => expect(s).toEqual(shards[i + 1]))
    // Past the wait, it tries again and converts everything.
    mem.set(FAILED_KEY, String(Date.now() - 7 * 60 * 60_000))
    const later = await boot()
    expect(await coloursMark()).toMatchObject({ count: 12, converted: 11 })
    expect(later.ws.useWorkshop.getState().shards).toEqual(read)
    expect(mem.has(FAILED_KEY)).toBe(false)
  })

  it('a conversion that does not read back the same is undone whole: the old records stay, and the backup is not left half made', async () => {
    const list = Array.from({ length: 5 }, (_, i) => painted(`piece ${i}`, i))
    const old = await seedOld(list)
    // A converter with a bug: one channel of one shard off by one.
    vi.doMock('../../lib/workshopColours', async (importOriginal) => {
      const real = await importOriginal<typeof import('../../lib/workshopColours')>()
      return {
        ...real,
        coloursToBytes: <T,>(m: T): T => {
          const b = real.coloursToBytes(m) as unknown as ShardModel
          if (b.name === 'piece 3') b.vertices[4].c[1] = (b.vertices[4].c[1] + 1) % 256
          return b as unknown as T
        },
      }
    })
    const t = await boot()
    expect(sortById(await rows('shards'))).toEqual(sortById(old as unknown as Row[]))
    expect(await rows('shardsSchema2')).toEqual([])
    expect(await coloursMark()).toBeNull()
    expect(t.notices.some((n) => n.includes('did not finish'))).toBe(true)
    t.ws.useWorkshop.getState().shards.forEach((s, i) => expect(s).toEqual(t.st.normalizeOne(JSON.parse(old[i].json))))
  })

  it('a reload in the middle leaves the database as it was, and the next load converts it all', async () => {
    const list = Array.from({ length: 100 }, (_, i) => painted(`piece ${i}`, i))
    const old = await seedOld(list)
    const { openWorkshopDb, convertColours } = await import('../../lib/workshopDb')
    const d = await openWorkshopDb()
    // The page goes away after the second page of the first pass: its transaction never commits.
    let pages = 0
    await expect(convertColours(d, () => { if (++pages === 3) throw new Error('the page went away') })).rejects.toThrow()
    d.close()
    expect(sortById(await rows('shards'))).toEqual(sortById(old as unknown as Row[]))
    expect(await rows('shardsSchema2')).toEqual([])
    expect(await coloursMark()).toBeNull()
    const { ws, st } = await boot()
    expect(await coloursMark()).toMatchObject({ count: 100, converted: 100 })
    ws.useWorkshop.getState().shards.forEach((s, i) => expect(s).toEqual(st.normalizeOne(JSON.parse(old[i].json))))
    expect(sortById(await rows('shardsSchema2'))).toEqual(sortById(old as unknown as Row[]))
  })

  it('two tabs loading at once: converted once, both read the same library', async () => {
    const list = Array.from({ length: 50 }, (_, i) => painted(`piece ${i}`, i))
    const old = await seedOld(list)
    const a = await openTab()
    const b = await openTab()
    await Promise.all([a.ws.hydrateWorkshop(), b.ws.hydrateWorkshop()])
    expect(a.st.storageMode()).toBe('indexeddb')
    expect(b.st.storageMode()).toBe('indexeddb')
    expect(a.ws.useWorkshop.getState().shards).toEqual(b.ws.useWorkshop.getState().shards)
    a.ws.useWorkshop.getState().shards.forEach((s, i) => expect(s).toEqual(a.st.normalizeOne(JSON.parse(old[i].json))))
    expect(await coloursMark()).toMatchObject({ count: 50, converted: 50 })
    expect(sortById(await rows('shardsSchema2'))).toEqual(sortById(old as unknown as Row[]))
  })

  it('a shard an older build wrote to localStorage after the move is carried in as bytes', async () => {
    const list = [painted('a', 1), painted('b', 2)]
    await seedOld(list)
    await boot()
    const newer = { ...painted('b', 2), name: 'b edited in an old tab', updatedAt: 1_900_000_000_000 }
    mem.set('onosendai:shards', JSON.stringify([list[0], newer]))
    const { ws } = await boot()
    expect(ws.useWorkshop.getState().shards.find((s) => s.id === newer.id)?.name).toBe('b edited in an old tab')
    const r = (await rows('shards')).find((x) => x.id === newer.id)!
    expect(r.colours).toBe('bytes')
    expect(JSON.parse(r.json as string).vertices[0].c).toEqual(newer.vertices[0].c.map((x) => Math.round(x * 255)))
  })
})

describe('the conversion, at its edges', () => {
  it('a failure at commit, after the mark was put, changes nothing', async () => {
    const list = Array.from({ length: 8 }, (_, i) => painted(`piece ${i}`, i))
    const old = await seedOld(list)
    // The browser refuses the whole transaction as it commits (a real QuotaExceededError arrives this way, not from put()).
    const put = IDBObjectStore.prototype.put
    const spy = vi.spyOn(IDBObjectStore.prototype, 'put').mockImplementation(function (this: IDBObjectStore, ...args: Parameters<IDBObjectStore['put']>) {
      const req = put.apply(this, args)
      if (this.name === 'meta' && (args[0] as { key?: unknown }).key === 'colours') {
        const tx = this.transaction
        req.addEventListener('success', () => { try { tx.abort() } catch { /* over */ } })
      }
      return req
    })
    const t = await boot()
    spy.mockRestore()
    expect(t.st.storageMode()).toBe('indexeddb')
    expect(sortById(await rows('shards'))).toEqual(sortById(old as unknown as Row[]))
    expect(await rows('shardsSchema2')).toEqual([])
    expect(await coloursMark()).toBeNull()
    t.ws.useWorkshop.getState().shards.forEach((s, i) => expect(s).toEqual(t.st.normalizeOne(JSON.parse(old[i].json))))
  })

  it('a reload during the check pass leaves the database as it was, and the next load converts it all', async () => {
    const list = Array.from({ length: 100 }, (_, i) => painted(`piece ${i}`, i))
    const old = await seedOld(list)
    const { openWorkshopDb, convertColours } = await import('../../lib/workshopDb')
    const d = await openWorkshopDb()
    // Past the first pass (100 of 200 steps), mid-check: the page goes away.
    await expect(convertColours(d, (done, total) => { if (done > total / 2 && done < total) throw new Error('the page went away') })).rejects.toThrow()
    d.close()
    expect(sortById(await rows('shards'))).toEqual(sortById(old as unknown as Row[]))
    expect(await rows('shardsSchema2')).toEqual([])
    expect(await coloursMark()).toBeNull()
    await boot()
    expect(await coloursMark()).toMatchObject({ count: 100, converted: 100 })
  })

  it('a channel that is not a number (NaN saved as null) is carried as it is', async () => {
    const m = painted('with a hole', 4)
    const raw = JSON.parse(JSON.stringify(m)) as { vertices: Array<{ c: unknown[] }>; facecolors: unknown[][] }
    raw.vertices[2].c[1] = null
    raw.facecolors[3][0] = null
    await seedOld([raw])
    const { ws, st } = await boot()
    expect(await coloursMark()).toMatchObject({ converted: 1 })
    const got = ws.useWorkshop.getState().shards[0]
    expect(got).toEqual(st.normalizeOne(snapped(raw)))
    expect(got.vertices[2].c[1]).toBeNull()
  })

  it('a record in a form this build does not know is skipped, never read as floats, and left exactly as it is', async () => {
    const strange = { id: 'zz-later', seq: 5, updatedAt: 0, json: JSON.stringify(painted('later form', 5)), colours: 'packed' }
    await seedOld([painted('a', 1)], [strange as unknown as OldRecord])
    const { ws, st } = await boot()
    expect(ws.useWorkshop.getState().shards.map((s) => s.name)).toEqual(['a'])
    expect(st.skippedRecords()).toBe(1)
    expect((await rows('shards')).find((r) => r.id === 'zz-later')).toEqual(strange)
    expect(await coloursMark()).toMatchObject({ count: 2, converted: 1, asIs: 1 })
  })

  it('a shard off the steps, carried in from localStorage after the move, is stored rounded', async () => {
    await seedOld([painted('a', 1)])
    await boot()
    const kit = { ...painted('kit', 6, true), updatedAt: 1_900_000_000_000 }
    mem.set('onosendai:shards', JSON.stringify([kit]))
    const { ws } = await boot()
    const got = ws.useWorkshop.getState().shards.find((s) => s.id === kit.id)!
    got.vertices.forEach((v, i) => expect(v.c).toEqual(kit.vertices[i].c.map((x) => Math.round(x * 255) / 255)))
    expect((await rows('shards')).find((r) => r.id === kit.id)!.colours).toBe('bytes')
  })

  it('a failure that will come again waits longer each time; a passing one is tried again at once, unsaid', async () => {
    await seedOld([painted('a', 1)])
    const put = IDBObjectStore.prototype.put
    let refuse: 'quota' | 'closed' | null = 'quota'
    vi.spyOn(IDBObjectStore.prototype, 'put').mockImplementation(function (this: IDBObjectStore, ...args: Parameters<IDBObjectStore['put']>) {
      if (this.name === 'shardsSchema2' && refuse) throw new DOMException('no', refuse === 'quota' ? 'QuotaExceededError' : 'InvalidStateError')
      return put.apply(this, args)
    })
    await boot()
    const first = mem.get(FAILED_KEY)!
    expect(first.split(':')[1]).toBe('1')
    // Seven hours on (past the first wait of six): tried, fails again, now waits a day.
    mem.set(FAILED_KEY, `${Date.now() - 7 * 60 * 60_000}:1`)
    await boot()
    expect(mem.get(FAILED_KEY)!.split(':')[1]).toBe('2')
    // Seven hours after that: still inside the day, so not tried (the count stays).
    const inside = `${Date.now() - 7 * 60 * 60_000}:2`
    mem.set(FAILED_KEY, inside)
    await boot()
    expect(mem.get(FAILED_KEY)).toBe(inside)
    expect(await coloursMark()).toBeNull()
    // A passing failure past the wait: not counted, not said, tried next load.
    mem.delete(FAILED_KEY)
    refuse = 'closed'
    const t = await boot()
    expect(mem.has(FAILED_KEY)).toBe(false)
    expect(t.notices).toEqual([])
    refuse = null
    await boot()
    expect(await coloursMark()).toMatchObject({ converted: 1 })
  })

  it('with localStorage full, the wait is kept in a cookie', async () => {
    await seedOld([painted('a', 1)])
    const jar = new Map<string, string>()
    vi.stubGlobal('document', {
      get cookie() { return [...jar].map(([k, v]) => `${k}=${v}`).join('; ') },
      set cookie(text: string) {
        const [pair, ...attrs] = text.split(';')
        const [k, v] = pair.split('=')
        if (attrs.some((a) => a.trim() === 'max-age=0')) jar.delete(k.trim())
        else jar.set(k.trim(), v)
      },
      visibilityState: 'visible',
      addEventListener: () => {},
    })
    const setItem = localStorage.setItem
    vi.spyOn(localStorage, 'setItem').mockImplementation((k: string, v: string) => {
      if (k === FAILED_KEY) throw new DOMException('full', 'QuotaExceededError')
      setItem(k, v)
    })
    const put = IDBObjectStore.prototype.put
    const spy = vi.spyOn(IDBObjectStore.prototype, 'put').mockImplementation(function (this: IDBObjectStore, ...args: Parameters<IDBObjectStore['put']>) {
      if (this.name === 'shardsSchema2') throw new DOMException('full', 'QuotaExceededError')
      return put.apply(this, args)
    })
    await boot()
    expect(mem.has(FAILED_KEY)).toBe(false)
    expect(jar.get('onosendai_colours_failed')).toMatch(/^\d+:1$/)
    // Within the wait: not tried again, though localStorage says nothing.
    spy.mockRestore()
    await boot()
    expect(await coloursMark()).toBeNull()
    vi.unstubAllGlobals()
  })

  it('says how far the conversion has got as a share', async () => {
    const { shrinkingLine, SHRINKING } = await import('../workshopStorage')
    expect(shrinkingLine(0, null)).toBe(SHRINKING)
    expect(shrinkingLine(1181, 2362)).toBe(`${SHRINKING} · 50%`)
    expect(shrinkingLine(2362, 2362)).toBe(`${SHRINKING} · 100%`)
  })
})

describe('an older bundle cannot write over bytes', () => {
  it('the deploy asks for schema 3, which stops every schema 2 tab saving', () => {
    expect(WORKSHOP_SCHEMA).toBe(3)
    expect(versionFileOf('b').minWorkshopSchema).toBe(3)
    expect(savesBlockedBy(versionFileOf('b'), 2)).toBe(true)
    expect(savesBlockedBy(versionFileOf('b'), 3)).toBe(false)
  })

  it('an older tab open on the database lets go when this build upgrades it, and can never open it again', async () => {
    await seedOld([painted('a', 1)])
    // The older tab: version 1 open, closing on versionchange as every build since the move does.
    const older = await new Promise<IDBDatabase>((resolve, reject) => {
      const q = indexedDB.open(WORKSHOP_DB, 1)
      q.onsuccess = () => resolve(q.result)
      q.onerror = () => reject(q.error)
    })
    let askedToGo = false
    older.onversionchange = () => { askedToGo = true; older.close() }
    const { st } = await boot()
    expect(askedToGo).toBe(true)
    expect(st.storageMode()).toBe('indexeddb')
    const again = await new Promise<string>((resolve) => {
      const q = indexedDB.open(WORKSHOP_DB, 1)
      q.onsuccess = () => { q.result.close(); resolve('opened') }
      q.onerror = () => resolve(q.error?.name ?? 'error')
    })
    expect(again).toBe('VersionError')
  })
})
