/**
 * A first visit's line, faster: the relay reads for the heights past the header
 * files run while the files download, and the next file downloads while one is
 * verified. What would go wrong without these: the phases take turns again
 * (about 135 s to HYPERSPACE READY on a throttled phone instead of about 60),
 * the relay is asked for heights a file gives, or a file that fails leaves a
 * hole the relay never fills. The line must come out the same either way.
 * Everything is answered here: a fake fetch, a fake relay, nothing sent.
 */
import 'fake-indexeddb/auto'
import { IDBFactory } from 'fake-indexeddb'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { sha256Hex } from 'cyberspace-core'
import { IDS, realBlob, HEADERS, recordFromWireHex, packBlob } from './mainnetHeaders'
import { rowByHeight, type StopIndex } from '../compactIndex'
import type { HeadersManifest } from '../headerSync'
import type { HeadersRequest, HeadersResponse } from '../../../workers/headers.worker'

const MANIFEST_URL = 'https://headers.example.test/manifest.json'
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

/** Port anchors past the file, heights 6 to 9: M odd in its last digit, C the same. */
const RELAY_HEIGHTS = [6, 7, 8, 9]
const anchorAt = (h: number): { kind: number; tags: string[][]; content: string; created_at: number; pubkey: string; id: string; sig: string } => {
  const m = h.toString(16).padStart(63, 'a') + '1'
  return { kind: 321, tags: [['B', String(h)], ['M', m], ['C', m]], content: '', created_at: 1, pubkey: '0'.repeat(64), id: h.toString(16).padStart(64, '0'), sig: '' }
}
const relay = vi.hoisted(() => ({ asked: [] as Array<{ heights: number[]; headersPending: boolean }>, headersPending: false }))
vi.mock('../../relay', async (orig) => ({
  ...(await orig<typeof import('../../relay')>()),
  query: async () => RELAY_HEIGHTS.map(anchorAt),
  queryChecked: async (filter: { '#B'?: string[] }) => {
    const heights = (filter['#B'] ?? []).map(Number)
    relay.asked.push({ heights, headersPending: relay.headersPending })
    return { events: heights.filter((h) => RELAY_HEIGHTS.includes(h)).map(anchorAt), trouble: null }
  },
  subscribe: () => () => {},
}))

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

/** A fetch held until `release`, answering `bytes` or failing. */
function heldFetch(bytes: Uint8Array | null): { release: () => void } {
  let release!: () => void
  const gate = new Promise<void>((resolve) => { release = resolve })
  relay.headersPending = true
  vi.stubGlobal('fetch', (async () => {
    await gate
    relay.headersPending = false
    if (!bytes) return new Response('gone', { status: 404 })
    return new Response(bytes.slice() as BufferSource, { status: 200 })
  }) as unknown as typeof fetch)
  return { release }
}

const until = async (ok: () => boolean, what: string): Promise<void> => {
  for (let i = 0; i < 400; i++) {
    if (ok()) return
    await new Promise((resolve) => setTimeout(resolve, 5))
  }
  throw new Error(`timed out waiting for ${what}`)
}

async function boot(): Promise<{ anchors: typeof import('../anchors'); done: Promise<void> }> {
  vi.resetModules()
  const anchors = await import('../anchors')
  const done = anchors.runAnchorSync({ onStatus: () => {}, onSource: () => {}, onLoaded: () => {}, onTip: () => {}, onIndexChanged: () => {} })
  return { anchors, done }
}

/** Each height's stop as the index holds it. */
const stopsOf = (index: StopIndex): Record<number, { kind: number; key: string; merkle: string }> => {
  const out: Record<number, { kind: number; key: string; merkle: string }> = {}
  for (let h = 0; h <= index.maxHeight; h++) {
    const row = rowByHeight(index, h)
    if (row === -1) continue
    const hex = (a: Uint8Array): string => Array.from(a.subarray(row * 32, row * 32 + 32), (b) => b.toString(16).padStart(2, '0')).join('')
    out[h] = { kind: index.kinds[row], key: hex(index.keys), merkle: hex(index.merkles) }
  }
  return out
}

beforeEach(() => {
  vi.stubGlobal('indexedDB', new IDBFactory())
  vi.stubGlobal('caches', undefined)
  inProcessWorkers()
  relay.asked = []
  vi.spyOn(console, 'info').mockImplementation(() => {})
  vi.spyOn(console, 'warn').mockImplementation(() => {})
})
afterEach(() => {
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

describe('the relay beside the header files', { timeout: 20_000 }, () => {
  it('reads the heights past the files while they download, never a height a file gives, and ends with the whole line', async () => {
    const held = heldFetch(blob)
    const { anchors, done } = await boot()
    await until(() => relay.asked.some((a) => a.heights.length > 0), 'the relay read')
    // Asked while the file was still on its way, and only for heights past it.
    const early = relay.asked.filter((a) => a.heights.length > 0)
    expect(early.every((a) => a.headersPending)).toBe(true)
    expect(early.flatMap((a) => a.heights)).toEqual(RELAY_HEIGHTS)
    held.release()
    await done
    expect(anchors.anchorIndex.size).toBe(10)
    // Nothing asked twice once the file came.
    expect(relay.asked.filter((a) => !a.headersPending).flatMap((a) => a.heights)).toEqual([])
    const line = stopsOf(anchors.anchorIndex)
    expect(Object.keys(line).map(Number)).toEqual([0, 1, 2, 3, 4, 5, 6, 7, 8, 9])
    // Every relay stop is the anchor's own.
    for (const h of RELAY_HEIGHTS) expect(line[h].merkle).toBe(anchorAt(h).tags[1][1])
  })

  it('gives a file that fails to the relay once the header phase ends', async () => {
    const held = heldFetch(null)
    const { anchors, done } = await boot()
    await until(() => relay.asked.length > 0, 'the relay read')
    held.release()
    await done
    const late = relay.asked.filter((a) => !a.headersPending).flatMap((a) => a.heights)
    expect(late).toEqual([0, 1, 2, 3, 4, 5])
    // The relay here has none of those: the line holds what it has.
    expect(anchors.anchorIndex.size).toBe(4)
  })

  it('finishes the merge before READY even when the browser is never idle', async () => {
    // A phone busy drawing every frame: idle callbacks come only on their timeout (here: never).
    vi.stubGlobal('requestIdleCallback', () => 0)
    vi.stubGlobal('fetch', (async () => new Response(blob.slice() as BufferSource, { status: 200 })) as unknown as typeof fetch)
    const { anchors, done } = await boot()
    await done
    expect(anchors.anchorIndex.size).toBe(10)
    expect(anchors.anchorIndex.permCount).toBe(10)
  })

  it('makes the same line as when the phases took turns', async () => {
    // Turns: the file first, then the relay (the fetch answers at once).
    vi.stubGlobal('fetch', (async () => new Response(blob.slice() as BufferSource, { status: 200 })) as unknown as typeof fetch)
    const turns = await boot()
    await turns.done
    const before = stopsOf(turns.anchors.anchorIndex)
    vi.stubGlobal('indexedDB', new IDBFactory())
    relay.asked = []
    const held = heldFetch(blob)
    const beside = await boot()
    await until(() => relay.asked.length > 0, 'the relay read')
    held.release()
    await beside.done
    expect(stopsOf(beside.anchors.anchorIndex)).toEqual(before)
  })
})

describe('header file lookahead', () => {
  /** Six real headers as three files of two. */
  const records = HEADERS.map(recordFromWireHex)
  const files = [0, 2, 4].map((start) => packBlob(records.slice(start, start + 2)))
  const three: HeadersManifest = {
    formatVersion: 1,
    network: 'mainnet',
    blobSize: 2,
    generatedAtHeight: 5,
    blobs: files.map((f, i) => ({ ordinal: i, startHeight: i * 2, count: 2, sha256: sha256Hex(f), file: `h-${i}.bin` })),
    checkpoints: [1, 3, 5].map((h) => ({ height: h, blockHash: IDS[h] })),
  }

  async function runWorker(fetchImpl: typeof fetch, m: HeadersManifest = three): Promise<HeadersResponse[]> {
    vi.stubGlobal('fetch', fetchImpl)
    const posted: HeadersResponse[] = []
    const self = { onmessage: null as ((e: MessageEvent<HeadersRequest>) => Promise<void>) | null, postMessage: (m: HeadersResponse) => { posted.push(m) } }
    vi.stubGlobal('self', self)
    vi.resetModules()
    await import('../../../workers/headers.worker')
    await self.onmessage!({ data: { type: 'sync', manifest: m, manifestUrl: MANIFEST_URL, cache: 'off' } } as MessageEvent<HeadersRequest>)
    return posted
  }

  it('downloads the next file while one is verified, two at most, and delivers them in order', async () => {
    let inFlight = 0
    let most = 0
    const log: string[] = []
    const posted = await runWorker((async (url: string) => {
      const i = Number(String(url).match(/h-(\d)/)![1])
      log.push(`fetch ${i}`)
      inFlight++
      most = Math.max(most, inFlight)
      await new Promise((resolve) => setTimeout(resolve, 5))
      inFlight--
      return new Response(files[i].slice() as BufferSource, { status: 200 })
    }) as unknown as typeof fetch)
    const blobs = posted.filter((m) => m.type === 'blob')
    expect(blobs.map((m) => (m.type === 'blob' ? m.columns.startHeight : -1))).toEqual([0, 2, 4])
    expect(posted.some((m) => m.type === 'blob-failed')).toBe(false)
    expect(most).toBe(2)
    // The second file was asked for before the first was done.
    expect(log.slice(0, 2)).toEqual(['fetch 0', 'fetch 1'])
  })

  it('gives the same rows as the six headers in one file', async () => {
    const answer = (async (url: string) => {
      const i = Number(String(url).match(/h-(\d)/)![1])
      return new Response(files[i].slice() as BufferSource, { status: 200 })
    }) as unknown as typeof fetch
    const cols = (await runWorker(answer)).flatMap((m) => (m.type === 'blob' ? [m.columns] : []))
    expect(cols.map((c) => c.count)).toEqual([2, 2, 2])
    const one = (await runWorker((async () => new Response(blob.slice() as BufferSource, { status: 200 })) as unknown as typeof fetch, manifest))
      .flatMap((m) => (m.type === 'blob' ? [m.columns] : []))
    expect(one.map((c) => c.count)).toEqual([6])
    for (const name of ['keys', 'coords', 'merkles', 'hashes', 'kinds'] as const) {
      expect(cols.flatMap((c) => [...c[name]])).toEqual([...one[0][name]])
    }
  })

  it('fails only the file whose download fails, and goes on with the next', async () => {
    const posted = await runWorker((async (url: string) => {
      const i = Number(String(url).match(/h-(\d)/)![1])
      if (i === 1) return new Response('gone', { status: 404 })
      return new Response(files[i].slice() as BufferSource, { status: 200 })
    }) as unknown as typeof fetch)
    expect(posted.filter((m) => m.type === 'blob-failed').map((m) => (m.type === 'blob-failed' ? m.startHeight : -1))).toEqual([2])
    expect(posted.filter((m) => m.type === 'blob').map((m) => (m.type === 'blob' ? m.columns.startHeight : -1))).toEqual([0, 4])
  })
})
