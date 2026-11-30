/**
 * chainDiet.test.ts - a long chain kept compact (lib/slimEvent.ts; owner,
 * 2026-11-30: his 20,000-move chain crashed the tab). Every action checked and
 * on a relay, all but the newest 64, drops its openings, in the tab and in its
 * rows; the next load reads the compact form, checks nothing again, and moves
 * are proved and signed from it as before. The chip says the chain is coming
 * from the first moment. Fake-indexeddb, no network.
 */

import { provedHop } from '../fixtures/provedHop'
import 'fake-indexeddb/auto'
import { IDBFactory } from 'fake-indexeddb'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const schnorr = vi.hoisted(() => ({ n: 0 }))
vi.hoisted(() => {
  const m = new Map<string, string>()
  const storage: Storage = {
    get length() { return m.size },
    clear: () => m.clear(),
    getItem: (k: string) => m.get(k) ?? null,
    key: (i: number) => [...m.keys()][i] ?? null,
    removeItem: (k: string) => { m.delete(k) },
    setItem: (k: string, v: string) => { m.set(k, String(v)) },
  }
  ;(globalThis as { localStorage?: Storage }).localStorage = storage
})
vi.mock('nostr-tools/pure', async (importOriginal) => {
  const actual = await importOriginal<typeof import('nostr-tools/pure')>()
  return { ...actual, verifyEvent: (e: Parameters<typeof actual.verifyEvent>[0]) => { schnorr.n++; return actual.verifyEvent(e) } }
})
/** How many events were handed to the signature worker (lib/sigCheck.ts). */
const sigWorker = vi.hoisted(() => ({ events: 0 }))
vi.mock('../../lib/sigCheck', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../lib/sigCheck')>()
  return { ...actual, checkSignatures: (...x: Parameters<typeof actual.checkSignatures>) => { sigWorker.events += x[0].length; return actual.checkSignatures(...x) } }
})
vi.mock('../../lib/workers', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../lib/workers')>()
  return { ...actual, postProof: vi.fn(), cancelProof: vi.fn() }
})
vi.mock('../../lib/chains', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../lib/chains')>()
  return { ...actual, fetchChainEvents: vi.fn(async () => []), confirmChainEvents: vi.fn(async () => []) }
})

import { finalizeEvent, generateSecretKey, getPublicKey } from 'nostr-tools/pure'
import { nip19 } from 'nostr-tools'
import { coordToXyz, hexToCoord } from 'cyberspace-core'
import { hopTemplate, positionHex, spawnTemplate, type NostrEvent } from '../../lib/events'
import { isSlim } from '../../lib/slimEvent'

const sk = generateSecretKey()
const pk = getPublicKey(sk)
const home = coordToXyz(hexToCoord(pk))
const hex = (n: number, seed: number): string => { let s = ''; let x = seed; while (s.length < n) { x = (x * 1103515245 + 12345) >>> 0; s += x.toString(16).padStart(8, '0') } return s.slice(0, n) }
const at = (k: number): { x: bigint; y: bigint; z: bigint } => ({ x: home.x + BigInt(k), y: home.y, z: home.z })

function chainOf(n: number): NostrEvent[] {
  const out: NostrEvent[] = [finalizeEvent(spawnTemplate(pk, 1_000), sk) as NostrEvent]
  for (let k = 1; k < n; k++) {
    out.push(finalizeEvent(hopTemplate({
      createdAt: 1_000 + k, genesisId: out[0].id, previousId: out[k - 1].id,
      prevCoordHex: k === 1 ? pk : positionHex(at(k - 1), home.plane), to: at(k), plane: home.plane, proofHash: '0'.repeat(64), mn: '0'.repeat(16), mp: hex(8_192, k),
    }), sk) as NostrEvent)
  }
  return out
}

/** The stores a test loaded: the checks they started are let finish before the next test's database. */
const loaded: Array<typeof import('../useCyberspace')> = []

async function load() {
  vi.resetModules()
  const store = await import('../useCyberspace')
  loaded.push(store)
  await store.savedChainLoaded()
  store.useCyberspace.setState({ selfCheck: { pubkey: pk, status: 'none' } })
  return store
}

/** The chain's actions checked (signaturesChecked), through what a move waits on. */
const settled = async (store: Awaited<ReturnType<typeof load>>): Promise<void> => {
  await vi.waitFor(() => expect(performance.getEntriesByName('onosendai:chain-verified').length).toBeGreaterThan(0))
  // The mark can come from the load's first, empty check: what a move waits on is the rows' check itself.
  await store.useCyberspace.getState().confirmHeadNow()
  await new Promise((r) => setTimeout(r, 30))
}

const flags = async (): Promise<Array<{ id: string; nip01: number; chainOf?: string }>> => {
  const { withEventDb, closeEventDb } = await import('../../lib/eventDb/connection')
  const rows = await withEventDb((db) => new Promise<Array<{ id: string; nip01: number; chainOf?: string }>>((resolve) => {
    const r = db.transaction('events').objectStore('events').getAll()
    r.onsuccess = () => resolve(r.result as Array<{ id: string; nip01: number; chainOf?: string }>)
  }))
  closeEventDb()
  return rows
}

beforeEach(async () => {
  schnorr.n = 0
  performance.clearMarks()
  localStorage.clear()
  ;(globalThis as { indexedDB?: IDBFactory }).indexedDB = new IDBFactory()
  localStorage.setItem('onosendai:nsec', nip19.nsecEncode(sk))
  localStorage.setItem('onosendai:live', '0')
  vi.spyOn(console, 'warn').mockImplementation(() => {})
  // The deploy says yes, so a chain moves into rows (lib/chainStore.ts deployAllowsMove).
  vi.stubGlobal('fetch', async () => ({ ok: true, json: async () => ({ build: 'deployed', minChainEpoch: 2, chainStore: 2 }) }))
})
afterEach(async () => {
  // A check a load started (its signatures, its flags) ends in this test's database, not the next test's.
  for (const store of loaded.splice(0)) {
    await Promise.race([store.useCyberspace.getState().confirmHeadNow().catch(() => null), new Promise((r) => setTimeout(r, 3_000))])
  }
  await new Promise((r) => setTimeout(r, 30))
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

async function seed(events: NostrEvent[]): Promise<void> {
  vi.resetModules()
  const db = await import('../../lib/chainDb')
  // Every action on a relay already: what the diet waits for.
  db.writeStoredChain(pk, { events, published: events.map((e) => e.id), stats: {}, held: false, savedAt: 1 }, false)
  await db.chainWritesSettled()
  db.closeChainDb()
}


const rowsOf = async (): Promise<Array<{ id: string; tags: string[][]; nip01: number; chainOf?: string; bytes: number }>> => (await flags()) as unknown as Array<{ id: string; tags: string[][]; nip01: number; chainOf?: string; bytes: number }>

/** A chain moved to rows, checked and flagged, then dieted and its rows written compact. */
async function dieted(n: number): Promise<NostrEvent[]> {
  const chain = chainOf(n)
  await seed(chain)
  await settled(await load())
  performance.clearMarks()
  const second = await load()
  await settled(second)
  second.dietNow()
  await vi.waitFor(async () => expect((await rowsOf()).filter((r) => r.chainOf === pk && isSlim(r as unknown as NostrEvent)).length).toBe(n - 1 - 64), { timeout: 10_000 })
  return chain
}

describe('the chain diet', () => {
  it('slims every action checked and on a relay, all but the newest 64, in the tab and in its rows', { timeout: 30_000 }, async () => {
    const chain = chainOf(100)
    await seed(chain)
    await settled(await load())
    performance.clearMarks()
    const second = await load()
    await settled(second)
    second.dietNow()
    const events = second.useCyberspace.getState().events
    expect(events.map((e) => e.id)).toEqual(chain.map((e) => e.id))
    // The spawn has no openings; the newest 64 stay whole.
    expect(events.slice(1, 100 - 64).every((e) => isSlim(e))).toBe(true)
    expect(events.slice(100 - 64).every((e) => !isSlim(e))).toBe(true)
    expect(second.useCyberspace.getState().prevEventId).toBe(chain[99].id)
    await vi.waitFor(async () => expect((await rowsOf()).filter((r) => r.chainOf === pk && isSlim(r as unknown as NostrEvent)).length).toBe(35), { timeout: 10_000 })
    const rows = (await rowsOf()).filter((r) => r.chainOf === pk && r.id !== chain[0].id)
    const avg = (rs: typeof rows) => rs.reduce((t, r) => t + r.bytes, 0) / rs.length
    const slim = rows.filter((r) => isSlim(r as unknown as NostrEvent))
    const whole = rows.filter((r) => !isSlim(r as unknown as NostrEvent))
    expect(avg(whole)).toBeGreaterThan(8_500)
    expect(avg(slim)).toBeLessThan(1_200)
  })

  it('the next load reads the compact form: the same chain, no Schnorr check, nothing cut', { timeout: 30_000 }, async () => {
    const chain = await dieted(100)
    performance.clearMarks()
    schnorr.n = 0
    const third = await load()
    await settled(third)
    const s = third.useCyberspace.getState()
    expect(s.events.map((e) => e.id)).toEqual(chain.map((e) => e.id))
    expect(s.events.slice(1, 36).every((e) => isSlim(e))).toBe(true)
    expect(s.prevEventId).toBe(chain[99].id)
    expect(schnorr.n).toBe(0)
    expect(s.proof.message ?? '').not.toMatch(/failed the signature check|set aside/)
  })

  it('a move is proved, signed and saved from the compact chain', { timeout: 30_000 }, async () => {
    const chain = await dieted(80)
    performance.clearMarks()
    const third = await load()
    await settled(third)
    const S = third.useCyberspace.getState
    third.useCyberspace.setState({ pendingTarget: { ...S().position, x: S().position.x + 1n } })
    await S().applyProofMessage({ type: 'done', id: 0, mode: 'hop', elapsedMs: 1, ...provedHop(S()), terrainK: 8, lca: { x: 1, y: 0, z: 0 }, totalOps: 1, prevEventId: S().prevEventId })
    expect(S().events).toHaveLength(81)
    const head = S().events[80]
    expect(head.tags.find((t) => t[0] === 'e' && t[3] === 'previous')?.[1]).toBe(chain[79].id)
    expect(isSlim(head)).toBe(false)
    const { chainRowsSettled } = await import('../../lib/chainStore')
    await chainRowsSettled()
    const row = (await rowsOf()).find((r) => r.id === head.id)
    expect(row?.nip01).toBe(1)
    expect(row?.chainOf).toBe(pk)
  })

  it('when the worker\'s check gives out, the check here trusts a flagged compact row and cuts nothing', { timeout: 30_000 }, async () => {
    const chain = await dieted(80)
    performance.clearMarks()
    vi.resetModules()
    const cs = await import('../../lib/chainStore')
    cs.setRowsPatience({ check: 0 })
    const store = await import('../useCyberspace')
    loaded.push(store)
    await store.savedChainLoaded()
    store.useCyberspace.setState({ selfCheck: { pubkey: pk, status: 'none' } })
    await settled(store)
    expect(store.useCyberspace.getState().events.map((e) => e.id)).toEqual(chain.map((e) => e.id))
  })

  it('the chip says LOADING CHAIN from the first moment of a load, then VERIFYING CHAIN, then the usual chip', { timeout: 30_000 }, async () => {
    await dieted(80)
    performance.clearMarks()
    vi.resetModules()
    // The read held a moment, as a long chain's is, so the first moment can be looked at.
    vi.doMock('../../lib/chainStore', async (importOriginal) => {
      const actual = await importOriginal<typeof import('../../lib/chainStore')>()
      return { ...actual, readRows: (...x: Parameters<typeof actual.readRows>) => new Promise((r) => setTimeout(r, 2_500)).then(() => actual.readRows(...x)) }
    })
    const store = await import('../useCyberspace')
    loaded.push(store)
    const phases: string[] = []
    const chips: string[] = []
    const { chainChipState, loadingWords } = await import('../../hud/ChainExplorer')
    const note = (s: ReturnType<typeof store.useCyberspace.getState>): void => {
      const p = s.chainLoad ? `${s.chainLoad.phase}:${s.chainLoad.total ?? ''}` : 'none'
      if (phases[phases.length - 1] !== p) phases.push(p)
      const c = chainChipState(s)
      if (chips[chips.length - 1] !== c) chips.push(c)
    }
    await vi.waitFor(() => expect(store.useCyberspace.getState().chainLoad?.phase).toBe('reading'))
    // Nothing in hand yet: this is what the chip draws instead of a blank.
    expect(store.useCyberspace.getState().events).toHaveLength(0)
    note(store.useCyberspace.getState())
    store.useCyberspace.subscribe(note)
    await store.savedChainLoaded()
    store.useCyberspace.setState({ selfCheck: { pubkey: pk, status: 'none' } })
    await settled(store)
    const said = phases.filter((p) => p !== 'none')
    expect(said[0]).toMatch(/^reading:/)
    expect(said).toContain('reading:80')
    expect(said).toContain('checking:80')
    expect(phases[phases.length - 1]).toBe('none')
    expect(chips).toContain('verifying')
    expect(loadingWords(20_028)).toBe('LOADING CHAIN · 20,028')
    expect(loadingWords(null)).toBe('LOADING CHAIN')
    vi.doUnmock('../../lib/chainStore')
  })
})
