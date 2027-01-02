/**
 * One big copy of the line per device, and none on a preview (lineStore.ts).
 *
 * What would go wrong without these: every player keeps the raw header files
 * (about 47 MB) beside the built snapshot that already holds every height they
 * give (about 125 MB); a snapshot that is lost or corrupt leaves a boot with no
 * way back but the relay; a preview deployment leaves 171 MB behind at every
 * address the owner opens. Each boot here is a reload: the anchors module is
 * loaded fresh over the same IndexedDB and Cache API. The header worker runs
 * in-process over a counted fake fetch; no test touches the network or a relay.
 */
import 'fake-indexeddb/auto'
import { IDBFactory } from 'fake-indexeddb'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { sha256Hex } from 'cyberspace-core'
import { IDS, realBlob } from './mainnetHeaders'
import { serializeIndex, type StopIndex } from '../compactIndex'
import { HEADERS_CACHE_NAME, lineInMemory } from '../lineStore'
import { SNAPSHOT_COLUMNS, SNAPSHOT_KEY, verifySnapshotRecord } from '../snapshotRecord'
import type { HeadersManifest } from '../headerSync'
import { openDb } from '../idb'
import type { HeadersRequest, HeadersResponse } from '../../../workers/headers.worker'

const MANIFEST_URL = 'https://headers.example.test/manifest.json'
const BLOB_URL = 'https://headers.example.test/headers-000.bin'
const blob = realBlob()
const manifest: HeadersManifest = {
  formatVersion: 1,
  network: 'mainnet',
  blobSize: 50000,
  generatedAtHeight: 5,
  blobs: [{ ordinal: 0, startHeight: 0, count: 6, sha256: sha256Hex(blob), file: 'headers-000.bin' }],
  checkpoints: [{ height: 5, blockHash: IDS[5] }],
}

vi.mock('../headerSync', async (orig) => ({
  ...(await orig<typeof import('../headerSync')>()),
  fetchManifest: async () => ({ manifest, url: MANIFEST_URL }),
}))

/** A Cache API stand-in: stores by name, files by URL. */
function fakeCaches(): Map<string, Map<string, Uint8Array>> {
  const stores = new Map<string, Map<string, Uint8Array>>()
  const handle = (files: Map<string, Uint8Array>) => ({
    match: async (url: string) => (files.has(url) ? new Response(files.get(url) as BufferSource) : undefined),
    delete: async (url: string) => files.delete(url),
    put: async (url: string, res: Response) => { files.set(url, new Uint8Array(await res.arrayBuffer())) },
  })
  vi.stubGlobal('caches', {
    open: async (name: string) => {
      if (!stores.has(name)) stores.set(name, new Map())
      return handle(stores.get(name)!)
    },
    has: async (name: string) => stores.has(name),
    delete: async (name: string) => stores.delete(name),
  })
  return stores
}

/**
 * Worker, with the header worker run in-process: the real runHeaderSync drives
 * it. Any other worker (the snapshot's) cannot be made, so that one is done on
 * this thread, as the app does where workers are missing.
 */
function inProcessWorkers(): void {
  class FakeWorker {
    onmessage: ((e: MessageEvent<HeadersResponse>) => void) | null = null
    onerror: ((e: ErrorEvent) => void) | null = null
    private loaded: Promise<(e: MessageEvent<HeadersRequest>) => Promise<void>>
    constructor(url: URL | string) {
      if (!String(url).includes('headers.worker')) throw new Error('no worker here')
      const self = {
        onmessage: null as ((e: MessageEvent<HeadersRequest>) => Promise<void>) | null,
        postMessage: (msg: HeadersResponse) => { queueMicrotask(() => this.onmessage?.({ data: msg } as MessageEvent<HeadersResponse>)) },
      }
      vi.stubGlobal('self', self)
      this.loaded = import('../../../workers/headers.worker').then(() => self.onmessage!)
    }
    postMessage(req: HeadersRequest): void { void this.loaded.then((run) => run({ data: req } as MessageEvent<HeadersRequest>)) }
    terminate(): void { /* nothing to stop */ }
  }
  vi.stubGlobal('Worker', FakeWorker)
}

let downloads = 0
function countedFetch(): void {
  vi.stubGlobal('fetch', (async (url: string) => {
    if (String(url) !== BLOB_URL) throw new Error(`unexpected fetch ${String(url)}`)
    downloads++
    return new Response(blob.slice() as BufferSource, { status: 200 })
  }) as unknown as typeof fetch)
}

const until = async (ok: () => boolean, what: string): Promise<void> => {
  for (let i = 0; i < 400; i++) {
    if (ok()) return
    await new Promise((resolve) => setTimeout(resolve, 5))
  }
  throw new Error(`timed out waiting for ${what}`)
}

type Anchors = typeof import('../anchors')
/** A reload: the anchors module fresh, run until ready and its storage settled. */
async function boot(): Promise<{ anchors: Anchors; downloaded: number }> {
  vi.resetModules()
  const before = downloads
  const anchors = await import('../anchors')
  let status = ''
  await anchors.runAnchorSync({ onStatus: (s) => { status = s }, onSource: () => {}, onLoaded: () => {}, onTip: () => {}, onIndexChanged: () => {} })
  expect(status).toBe('ready')
  const s = anchors.syncStats
  // The snapshot write and the cache drop run behind ready; wait for them to settle.
  if (!s.inMemory && !s.snapshotAdopted) await until(() => s.headerCacheDropped, 'the snapshot write')
  if (s.snapshotAdopted) await until(() => s.headerCacheDropped, 'the cache drop')
  return { anchors, downloaded: downloads - before }
}

/** The app's own database, made with its stores if no boot has yet. */
const openHyperspace = (): Promise<IDBDatabase> => openDb()

/** The meta keys of the snapshot now stored. */
async function storedSnapshotKeys(): Promise<string[]> {
  const database = await openHyperspace()
  const keys = await new Promise<IDBValidKey[]>((resolve, reject) => {
    const q = database.transaction('meta', 'readonly').objectStore('meta').getAllKeys()
    q.onsuccess = () => resolve(q.result)
    q.onerror = () => reject(q.error)
  })
  database.close()
  return keys.map(String).filter((k) => k.startsWith(SNAPSHOT_KEY)).sort()
}

async function putMetaValue(key: string, value: unknown): Promise<void> {
  const database = await openHyperspace()
  await new Promise<void>((resolve, reject) => {
    const tx = database.transaction('meta', 'readwrite')
    tx.objectStore('meta').put({ key, value })
    tx.oncomplete = () => resolve()
    tx.onerror = () => reject(tx.error)
  })
  database.close()
}

const lineOf = (index: StopIndex): unknown => {
  const s = serializeIndex(index)!
  return Object.fromEntries(Object.entries(s).map(([k, v]) => [k, v instanceof ArrayBuffer ? [...new Uint8Array(v)] : v]))
}
const ALL_SNAPSHOT_KEYS = [SNAPSHOT_KEY, ...SNAPSHOT_COLUMNS.map((c) => `${SNAPSHOT_KEY}:${c}`)].sort()

let stores: Map<string, Map<string, Uint8Array>>
beforeEach(() => {
  vi.stubGlobal('indexedDB', new IDBFactory())
  stores = fakeCaches()
  inProcessWorkers()
  countedFetch()
  vi.spyOn(console, 'info').mockImplementation(() => {})
  vi.spyOn(console, 'warn').mockImplementation(() => {})
})
afterEach(() => {
  vi.unstubAllGlobals()
  vi.unstubAllEnvs()
  vi.restoreAllMocks()
})

describe('one copy of the line', () => {
  it('keeps only the snapshot after a first visit: the header files go once it reads back', async () => {
    const { anchors, downloaded } = await boot()
    expect(downloaded).toBe(1)
    expect(anchors.anchorIndex.size).toBe(6)
    expect(anchors.syncStats.snapshotVerified).toBe(true)
    expect(await storedSnapshotKeys()).toEqual(ALL_SNAPSHOT_KEYS)
    expect(stores.has(HEADERS_CACHE_NAME)).toBe(false)
  })

  it('boots the second time from the snapshot alone: no header download, no cache made again, the same line', async () => {
    const first = await boot()
    const second = await boot()
    expect(second.downloaded).toBe(0)
    expect(second.anchors.syncStats.snapshotAdopted).toBe(true)
    expect(second.anchors.syncStats.blobsSkipped).toBe(1)
    expect(stores.has(HEADERS_CACHE_NAME)).toBe(false)
    expect(lineOf(second.anchors.anchorIndex)).toEqual(lineOf(first.anchors.anchorIndex))
  })

  it('lets go of the header files a player from before one copy still keeps beside a snapshot', async () => {
    const first = await boot()
    // What every existing player has: both copies.
    const kept = await (caches as CacheStorage).open(HEADERS_CACHE_NAME)
    await kept.put(BLOB_URL, new Response(blob.slice() as BufferSource))
    expect(stores.has(HEADERS_CACHE_NAME)).toBe(true)
    const second = await boot()
    expect(second.downloaded).toBe(0)
    expect(second.anchors.syncStats.snapshotAdopted).toBe(true)
    expect(stores.has(HEADERS_CACHE_NAME)).toBe(false)
    expect(await storedSnapshotKeys()).toEqual(ALL_SNAPSHOT_KEYS)
    expect(lineOf(second.anchors.anchorIndex)).toEqual(lineOf(first.anchors.anchorIndex))
  })

  it('rebuilds from the header files when the snapshot is corrupt, and stores a good one', async () => {
    const first = await boot()
    await putMetaValue(`${SNAPSHOT_KEY}:perm`, new ArrayBuffer(3))
    const second = await boot()
    expect(second.downloaded).toBe(1)
    expect(second.anchors.syncStats.snapshotAdopted).toBe(false)
    expect(second.anchors.syncStats.snapshotVerified).toBe(true)
    expect(lineOf(second.anchors.anchorIndex)).toEqual(lineOf(first.anchors.anchorIndex))
    expect(stores.has(HEADERS_CACHE_NAME)).toBe(false)
    const third = await boot()
    expect(third.downloaded).toBe(0)
    expect(third.anchors.syncStats.snapshotAdopted).toBe(true)
  })

  it('rebuilds from the header files when the snapshot is missing', async () => {
    const first = await boot()
    const database = await openHyperspace()
    await new Promise<void>((resolve) => {
      const tx = database.transaction('meta', 'readwrite')
      for (const k of ALL_SNAPSHOT_KEYS) tx.objectStore('meta').delete(k)
      tx.oncomplete = () => resolve()
    })
    database.close()
    const second = await boot()
    expect(second.downloaded).toBe(1)
    expect(second.anchors.syncStats.snapshotVerified).toBe(true)
    expect(lineOf(second.anchors.anchorIndex)).toEqual(lineOf(first.anchors.anchorIndex))
    expect(await storedSnapshotKeys()).toEqual(ALL_SNAPSHOT_KEYS)
    expect(stores.has(HEADERS_CACHE_NAME)).toBe(false)
  })

  it('reads a file the snapshot does not reach from the kept copy, not the network, then drops the copy', async () => {
    // A stored snapshot that holds less than the files (here: nothing), beside the old cache.
    await putMetaValue(SNAPSHOT_KEY, { split: 1, version: 1, count: 0, maxHeight: -1, coveredAtSnapshot: [] })
    for (const c of SNAPSHOT_COLUMNS) await putMetaValue(`${SNAPSHOT_KEY}:${c}`, new ArrayBuffer(0))
    const kept = await (caches as CacheStorage).open(HEADERS_CACHE_NAME)
    await kept.put(BLOB_URL, new Response(blob.slice() as BufferSource))
    const { downloaded, anchors } = await boot()
    expect(anchors.syncStats.snapshotAdopted).toBe(true)
    expect(downloaded).toBe(0)
    expect(anchors.syncStats.blobsVerified).toBe(1)
    expect(stores.has(HEADERS_CACHE_NAME)).toBe(false)
    // The bigger line is stored again, so the next boot needs no file at all.
    await until(() => anchors.syncStats.snapshotVerified, 'the new snapshot')
    const next = await boot()
    expect(next.downloaded).toBe(0)
    expect(next.anchors.anchorIndex.size).toBe(6)
  })

  it('uses the kept header files, not the network, while no snapshot is stored', async () => {
    const kept = await (caches as CacheStorage).open(HEADERS_CACHE_NAME)
    await kept.put(BLOB_URL, new Response(blob.slice() as BufferSource))
    const { downloaded, anchors } = await boot()
    expect(downloaded).toBe(0)
    expect(anchors.syncStats.blobsVerified).toBe(1)
    expect(stores.has(HEADERS_CACHE_NAME)).toBe(false)
  })
})

describe('a preview host', () => {
  function onPreview(): void {
    vi.stubEnv('VITE_VERCEL_ENV', 'preview')
    vi.stubGlobal('location', { hostname: 'onosendai-git-hyperspace-one-copy.vercel.app', search: '' })
  }

  it('keeps nothing big: no snapshot, no header files, and lets go of any an earlier build left', async () => {
    const production = await boot()
    const kept = await (caches as CacheStorage).open(HEADERS_CACHE_NAME)
    await kept.put(BLOB_URL, new Response(blob.slice() as BufferSource))
    onPreview()
    const first = await boot()
    expect(first.anchors.syncStats.inMemory).toBe(true)
    expect(first.downloaded).toBe(1)
    expect(lineOf(first.anchors.anchorIndex)).toEqual(lineOf(production.anchors.anchorIndex))
    // Give any write that would have followed ready its chance.
    await new Promise((resolve) => setTimeout(resolve, 50))
    expect(await storedSnapshotKeys()).toEqual([])
    expect(stores.has(HEADERS_CACHE_NAME)).toBe(false)
    const second = await boot()
    expect(second.downloaded).toBe(1)
    expect(lineOf(second.anchors.anchorIndex)).toEqual(lineOf(production.anchors.anchorIndex))
    await new Promise((resolve) => setTimeout(resolve, 50))
    expect(await storedSnapshotKeys()).toEqual([])
    expect(stores.has(HEADERS_CACHE_NAME)).toBe(false)
  })

  it('is only a Vercel preview build: never the production host or a production deployment', () => {
    vi.stubEnv('VITE_VERCEL_ENV', 'preview')
    vi.stubGlobal('location', { hostname: 'onosendai-abc.vercel.app' })
    expect(lineInMemory()).toBe(true)
    vi.stubGlobal('location', { hostname: 'www.onosendai.tech' })
    expect(lineInMemory()).toBe(false)
    vi.stubGlobal('location', { hostname: 'localhost' })
    expect(lineInMemory()).toBe(false)
    vi.stubEnv('VITE_VERCEL_ENV', 'production')
    vi.stubGlobal('location', { hostname: 'onosendai-abc.vercel.app' })
    expect(lineInMemory()).toBe(false)
  })
})

describe('reading a snapshot back', () => {
  it('says no when the header does not match or a column is missing', async () => {
    await boot()
    const database = await openHyperspace()
    expect(await verifySnapshotRecord(database, { version: 1, count: 6, maxHeight: 5 })).toBe(true)
    expect(await verifySnapshotRecord(database, { version: 1, count: 7, maxHeight: 5 })).toBe(false)
    await new Promise<void>((resolve) => {
      const tx = database.transaction('meta', 'readwrite')
      tx.objectStore('meta').delete(`${SNAPSHOT_KEY}:kinds`)
      tx.oncomplete = () => resolve()
    })
    expect(await verifySnapshotRecord(database, { version: 1, count: 6, maxHeight: 5 })).toBe(false)
    database.close()
  })
})
