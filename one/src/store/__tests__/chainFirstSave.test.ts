/**
 * chainFirstSave.test.ts - a fresh device taking in a chain from the relays
 * (2026-11-30: "chain stopped", then on refresh "SAVED CHAIN CLEARED · This
 * device lost its copy of your chain"). The rows marker goes up only once the
 * first commit has landed, so a full disk or a reload mid-commit is a first
 * load again, never CLEARED; a move made while that first commit runs is not
 * held as if the store had stopped answering; the spare key keeps only unsent
 * moves. From the storage investigation's repro (zzChainClearRepro), turned
 * around to what must hold now. Fake-indexeddb, no network.
 */

import { provedHop } from '../fixtures/provedHop'
import 'fake-indexeddb/auto'
import { IDBFactory } from 'fake-indexeddb'
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const version = vi.hoisted(() => ({ v: 2 as 1 | 2 }))
const posted = vi.hoisted(() => [] as unknown[])
const sent = vi.hoisted(() => [] as Array<{ id: string }>)
const quota = vi.hoisted(() => ({ chainChars: Infinity }))
/** What the deploy's /version.json answers: a value, or nothing at all (offline). */
const deploy = vi.hoisted(() => ({ answer: null as unknown }))
/** What the relays answer a head confirmation: the events, or null when nobody counted. */
const relays = vi.hoisted(() => ({ confirm: [] as unknown, asked: 0 }))
vi.hoisted(() => {
  const m = new Map<string, string>()
  const storage: Storage = {
    get length() { return m.size },
    clear: () => m.clear(),
    getItem: (k: string) => m.get(k) ?? null,
    key: (i: number) => [...m.keys()][i] ?? null,
    removeItem: (k: string) => { m.delete(k) },
    setItem: (k: string, v: string) => {
      if (k.startsWith('onosendai:chain:') && String(v).length > quota.chainChars) throw new DOMException('The quota has been exceeded.', 'QuotaExceededError')
      m.set(k, String(v))
    },
  }
  ;(globalThis as { localStorage?: Storage }).localStorage = storage
})
const hang = vi.hoisted(() => ({ on: false }))
vi.mock('../../lib/eventDb/chainRows', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../lib/eventDb/chainRows')>()
  // The first commit of a whole chain, still running (on his chain: 150 MB in one transaction).
  return { ...actual, commitChain: (db: IDBDatabase, c: { rows: unknown[] }, now?: number) => (hang.on && c.rows.length > 10 ? new Promise(() => {}) : actual.commitChain(db, c as never, now)) }
})
vi.mock('../../lib/chainStoreVersion', () => ({ get CHAIN_STORE_VERSION() { return version.v }, CHAIN_ROWS_ON_WEBKIT: false }))
vi.mock('../../lib/workers', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../lib/workers')>()
  return { ...actual, postProof: vi.fn((m: unknown) => { posted.push(m) }), cancelProof: vi.fn() }
})
vi.mock('../../lib/chains', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../lib/chains')>()
  return { ...actual, fetchChainEvents: vi.fn(async () => []), confirmChainEvents: vi.fn(async () => { relays.asked++; return relays.confirm }) }
})
/** What the relays were sent, by id: every publish is taken. */
vi.mock('../../lib/relay', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../lib/relay')>()),
  publish: (e: { id: string }) => { sent.push({ id: e.id }); return Promise.resolve({ ok: true as const }) },
  publishMany: (urls: string[]) => Promise.resolve({ ok: true as const, accepted: urls }),
}))

import { finalizeEvent, generateSecretKey, getPublicKey } from 'nostr-tools/pure'
import { nip19 } from 'nostr-tools'
import { coordToXyz, hexToCoord } from 'cyberspace-core'
import { hopTemplate, positionHex, spawnTemplate, type NostrEvent } from '../../lib/events'

const sk = generateSecretKey()
const pk = getPublicKey(sk)
const home = coordToXyz(hexToCoord(pk))
const at = (k: number): { x: bigint; y: bigint; z: bigint } => ({ x: home.x + BigInt(k), y: home.y, z: home.z })

function chainOf(n: number): NostrEvent[] {
  const out: NostrEvent[] = [finalizeEvent(spawnTemplate(pk, 1_000), sk) as NostrEvent]
  for (let k = 1; k < n; k++) {
    out.push(finalizeEvent(hopTemplate({
      createdAt: 1_000 + k, genesisId: out[0].id, previousId: out[k - 1].id,
      prevCoordHex: k === 1 ? pk : positionHex(at(k - 1), home.plane), to: at(k), plane: home.plane, proofHash: '0'.repeat(64), mn: '0'.repeat(16), mp: '00',
    }), sk) as NostrEvent)
  }
  return out
}

interface Tab {
  store: typeof import('../useCyberspace')
  rows: typeof import('../../lib/chainStore')
  S: () => ReturnType<typeof import('../useCyberspace')['useCyberspace']['getState']>
}

/** The tabs a test opened: their background work (a rows check, its flags) is let finish before the next test's database. */
const opened: Tab[] = []

async function openTab(): Promise<Tab> {
  vi.resetModules()
  const store = await import('../useCyberspace')
  const rows = await import('../../lib/chainStore')
  await store.savedChainLoaded()
  store.useCyberspace.setState({ selfCheck: { pubkey: pk, status: 'none' } })
  const tab = { store, rows, S: store.useCyberspace.getState }
  opened.push(tab)
  return tab
}

/** A proof landing in `tab`: signed from the head it holds, saved at once. */
async function signMove(tab: Tab, axis: 'x' | 'y' = 'x'): Promise<string> {
  const S = tab.S
  // Two tabs moving the same way in one second sign one event, with one id: no race at all. A race is two different moves.
  tab.store.useCyberspace.setState({ pendingTarget: { ...S().position, [axis]: S().position[axis] + 1n } })
  await S().applyProofMessage({ type: 'done', id: 0, mode: 'hop', elapsedMs: 1, ...provedHop(S()), terrainK: 8, lca: { x: 1, y: 0, z: 0 }, totalOps: 1, prevEventId: S().prevEventId })
  return S().prevEventId
}

/** The rows, read directly, with no tab in between. */
async function rowsNow(): Promise<{ events: NostrEvent[]; published: string[]; generation: number } | null> {
  const { withEventDb, closeEventDb } = await import('../../lib/eventDb/connection')
  const { readChain } = await import('../../lib/eventDb/chainRows')
  const r = await withEventDb((db) => readChain(db, pk))
  closeEventDb()
  return r
}

const tick = (ms = 0): Promise<void> => new Promise((r) => setTimeout(r, ms))

/*
 * Every test here loads one or more fresh copies of the store (openTab: the
 * whole module graph evaluated again after vi.resetModules), the genuinely
 * slow part: 0.6 to 1.4 s a test alone, 5 to 7 times that under a loaded
 * parallel suite, where tests passed 5 s at random (2026-11-12). The first
 * test also pays the graph's cold transform, over 4 s alone. So 20 s for this
 * file, as closedDoorsStorage.test.ts has; the tests that had 30 s keep it. A warm-up in
 * beforeAll is not used instead: a store loaded there keeps working (its
 * probe, its version look) into the first test.
 */
vi.setConfig({ testTimeout: 20_000 })
afterAll(() => { vi.resetConfig() })

beforeEach(() => {
  posted.length = 0
  sent.length = 0
  relays.confirm = []
  version.v = 2
  deploy.answer = { build: 'deployed', minChainEpoch: 2, chainStore: 2 }
  vi.stubGlobal('fetch', async (url: unknown) => {
    if (!String(url).includes('version.json') || deploy.answer === null) throw new Error('no network')
    return { ok: true, json: async () => deploy.answer }
  })
  quota.chainChars = Infinity
  localStorage.clear()
  ;(globalThis as { indexedDB?: IDBFactory }).indexedDB = new IDBFactory()
  localStorage.setItem('onosendai:nsec', nip19.nsecEncode(sk))
  localStorage.setItem('onosendai:live', '0')
  vi.spyOn(console, 'warn').mockImplementation(() => {})
})
/** What a test broke on purpose and must put back even when it fails part way. */
const putBack: Array<() => void> = []
afterEach(async () => {
  while (putBack.length > 0) putBack.pop()!()
  // A check a tab started (its signatures, its flags, what follows them) ends
  // in this test's database, not in the next test's fresh one. Bounded: a tab
  // a test left without relays or rows answers within its own patience.
  for (const t of opened.splice(0)) {
    await Promise.race([t.S().confirmHeadNow().catch(() => null).then(() => t.rows.chainRowsSettled()), tick(3_000)])
    // LOCAL again: a publisher a test started stops retrying, so nothing of it runs on into the next file.
    t.store.useCyberspace.setState({ live: false })
  }
  await tick(30)
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})


const MARKER = 'onosendai:chain-rows:' + pk

/** Every write to the `events` store refused, as a full disk refuses it. Returns what puts it back. */
function diskFull(): () => void {
  const proto = IDBObjectStore.prototype as unknown as { put: (...x: unknown[]) => unknown }
  const real = proto.put
  proto.put = function (this: IDBObjectStore, ...x: unknown[]) {
    if (this.name === 'events' && this.transaction.objectStoreNames.contains('chains')) throw new DOMException('The quota has been exceeded.', 'QuotaExceededError')
    return real.apply(this, x)
  }
  return () => { proto.put = real }
}

/** The commit's transaction ends before it completes, as a page reloaded mid-commit ends it. */
function reloadMidCommit(): () => void {
  const proto = IDBDatabase.prototype as unknown as { transaction: (...x: unknown[]) => IDBTransaction }
  const real = proto.transaction
  proto.transaction = function (this: IDBDatabase, ...x: unknown[]) {
    const tx = real.apply(this, x)
    const names = x[0]
    if (x[1] === 'readwrite' && Array.isArray(names) && names.includes('chains') && names.includes('events')) {
      tx.objectStore('events').put = () => { tx.abort(); throw new DOMException('The transaction was aborted.', 'AbortError') }
    }
    return tx
  }
  return () => { proto.transaction = real }
}


const toast = async (): Promise<{ label?: string; meta?: string } | null> => (await import('../useToast')).useToast.getState().toast as { label?: string; meta?: string } | null

describe('a fresh device takes in a chain from the relays', () => {
  it('the commit lands: the marker goes up only then, and the reload reads the rows', async () => {
    const chain = chainOf(40)
    const a = await openTab()
    expect(a.rows.inRows(pk)).toBe(true)
    a.S().applySelfCheck(pk, { status: 'found', events: chain })
    expect(a.S().events).toHaveLength(40)
    await a.rows.chainRowsSettled()
    expect(localStorage.getItem(MARKER)).not.toBeNull()
    expect((await rowsNow())!.events).toHaveLength(40)
    ;(await import('../../lib/eventDb/connection')).closeEventDb()
    const b = await openTab()
    expect(b.S().events).toHaveLength(40)
    expect((await toast())?.label).not.toBe('SAVED CHAIN CLEARED')
  })

  it('a full disk refuses the commit: STORAGE FULL, no marker, and the reload is a first load, never CLEARED', async () => {
    const chain = chainOf(40)
    const a = await openTab()
    putBack.push(diskFull())
    a.S().applySelfCheck(pk, { status: 'found', events: chain })
    await a.rows.chainRowsSettled()
    expect((await toast())).toMatchObject({ label: 'STORAGE FULL' })
    expect(localStorage.getItem(MARKER)).toBeNull()
    // The chain stays in the tab, from the relays.
    expect(a.S().events).toHaveLength(40)
    expect(await rowsNow()).toBeNull()
    putBack.pop()!()
    ;(await import('../../lib/eventDb/connection')).closeEventDb()
    relays.confirm = null
    await openTab()
    expect((await toast())?.label).not.toBe('SAVED CHAIN CLEARED')
  })

  it('a reload cuts the commit short: no marker, and the reload is a first load, never CLEARED', async () => {
    const chain = chainOf(40)
    const a = await openTab()
    putBack.push(reloadMidCommit())
    a.S().applySelfCheck(pk, { status: 'found', events: chain })
    await a.rows.chainRowsSettled()
    expect(localStorage.getItem(MARKER)).toBeNull()
    expect(await rowsNow()).toBeNull()
    putBack.pop()!()
    ;(await import('../../lib/eventDb/connection')).closeEventDb()
    relays.confirm = null
    await openTab()
    expect((await toast())?.label).not.toBe('SAVED CHAIN CLEARED')
  })

  it('a move while the first commit is still running is not held as a store that stopped answering', { timeout: 30_000 }, async () => {
    const chain = chainOf(40)
    const a = await openTab()
    a.rows.setRowsPatience({ land: 300, stuck: 1_000 })
    hang.on = true
    putBack.push(() => { hang.on = false })
    a.S().applySelfCheck(pk, { status: 'found', events: chain })
    ;(await import('../../lib/publisher')).startPublisher()
    a.store.useCyberspace.setState({ live: true })
    relays.confirm = chain
    const head = await signMove(a)
    expect(a.S().events).toHaveLength(41)
    // Long past the stuck patience: the move went out, and nothing said the store stopped answering.
    await vi.waitFor(() => expect(sent.map((e) => e.id)).toContain(head), { timeout: 8_000, interval: 50 })
    await tick(1_500)
    expect((await toast())?.label ?? '').not.toBe('SAVING LOCALLY PAUSED')
    expect(a.rows.chainStuck(pk)).toBe(false)
    // The move is in the spare key (a save this small goes whole; past 200, only unsent moves: chainStoreMarker.test.ts).
    a.rows.flushRowsToTail()
    const tail = JSON.parse(localStorage.getItem(`onosendai:chain-unsaved:${pk}`) ?? '[]') as NostrEvent[]
    expect(tail.map((e) => e.id)).toContain(head)
  })
})
