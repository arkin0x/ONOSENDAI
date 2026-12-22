/**
 * chainDiet.test.ts - a long chain kept compact (lib/slimEvent.ts; owner,
 * 2026-11-30: his 20,000-move chain crashed the tab). Every action checked and
 * on a relay, all but the newest 64, drops its openings, in the tab and in its
 * rows; the next load reads the compact form, checks nothing again, and moves
 * are proved and signed from it as before. The chip says the chain is coming
 * from the first moment. Fake-indexeddb, no network.
 */

import '../../test/quietClock'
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
/** The canonical relay, as the audit and the publisher's re-sends reach it: what it lacks, and what was sent to it. */
const canon = vi.hoisted(() => ({ lacks: new Set<string>(), sent: [] as Array<{ id: string; slim: boolean }>, whole: new Map<string, NostrEvent>(), offline: false, asks: 0 }))
vi.mock('../../lib/relay', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../lib/relay')>()
  const { isSlim } = await import('../../lib/slimEvent')
  return {
    ...actual,
    countRelay: async (_url: string, f: { ids?: string[] }) => (f.ids ?? []).filter((id) => !canon.lacks.has(id)).length,
    askRelay: async () => ({ url: actual.CYBERSPACE_RELAY, outcome: 'answered', events: [] }),
    publishOnceTo: async (_url: string, e: NostrEvent) => { canon.sent.push({ id: e.id, slim: isSlim(e) }); return { ok: true } },
    // A read by id: the whole copies the relays hold (repairCompact), or no relay answering at all (offline).
    queryEach: async (f: { ids?: string[] }) => {
      canon.asks++
      if (canon.offline) return [{ url: actual.CYBERSPACE_RELAY, outcome: 'unreachable', reason: 'offline', events: [] }]
      return [{ url: actual.CYBERSPACE_RELAY, outcome: 'answered', events: (f.ids ?? []).map((id) => canon.whole.get(id)).filter((e): e is NostrEvent => !!e).map((e) => JSON.parse(JSON.stringify(e)) as NostrEvent) }]
    },
  }
})
/** How many times isSlim was asked: it hashes an action it has not seen, so a pass over the whole chain is costly. */
const slimAsks = vi.hoisted(() => ({ n: 0 }))
vi.mock('../../lib/slimEvent', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../lib/slimEvent')>()
  return { ...actual, isSlim: (e: Parameters<typeof actual.isSlim>[0]) => { slimAsks.n++; return actual.isSlim(e) } }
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
  canon.lacks.clear()
  canon.sent.length = 0
  canon.whole.clear()
  canon.offline = false
  canon.asks = 0
  // CHAIN_COMPACT ships 0: these tests turn compaction on as the owner's preview test does (?compact=1), on a local host.
  vi.stubGlobal('location', { hostname: 'localhost', search: '', pathname: '/', href: 'http://localhost/', origin: 'http://localhost', hash: '' })
  localStorage.setItem('onosendai:chain-compact-force', '1')
  vi.stubGlobal('fetch', async () => ({ ok: true, json: async () => ({ build: 'deployed', minChainEpoch: 2, chainStore: 2, chainCompact: 1 }) }))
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
/** The diet as its timer runs it, with the canonical relay's audit (a COUNT here) let finish, and once more after. */
async function diet(store: Awaited<ReturnType<typeof load>>): Promise<void> {
  await store.dietNow()
  await (await import('../../lib/canonicalHeld')).auditCanonical(pk, [])
  await store.dietNow()
}

async function dieted(n: number, lacking = 0): Promise<NostrEvent[]> {
  const chain = chainOf(n)
  await seed(chain)
  await settled(await load())
  performance.clearMarks()
  const second = await load()
  await settled(second)
  await diet(second)
  await vi.waitFor(async () => expect((await rowsOf()).filter((r) => r.chainOf === pk && isSlim(r as unknown as NostrEvent)).length).toBe(n - 1 - 64 - lacking), { timeout: 10_000 })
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
    await diet(second)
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

  it('the chip says LOADING SAVED CHAIN from the first moment of a load, then CHECKING SIGNATURES, then the usual chip', { timeout: 30_000 }, async () => {
    await dieted(80)
    performance.clearMarks()
    vi.resetModules()
    // The read held, as a long chain's is, until the test lets it go: on a busy
    // machine a timer ran out while the modules below were still importing, and
    // the first moment was over before anything looked at it.
    let letRead!: () => void
    const held = new Promise<void>((resolve) => { letRead = resolve })
    vi.doMock('../../lib/chainStore', async (importOriginal) => {
      const actual = await importOriginal<typeof import('../../lib/chainStore')>()
      return { ...actual, readRows: (...x: Parameters<typeof actual.readRows>) => held.then(() => actual.readRows(...x)) }
    })
    try {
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
      // The head record says how long the chain is while the read is still out.
      await vi.waitFor(() => expect(store.useCyberspace.getState().chainLoad?.total).toBe(80), { timeout: 10_000 })
      letRead()
      await store.savedChainLoaded()
      store.useCyberspace.setState({ selfCheck: { pubkey: pk, status: 'none' } })
      await settled(store)
      const said = phases.filter((p) => p !== 'none')
      expect(said[0]).toMatch(/^reading:/)
      expect(said).toContain('reading:80')
      expect(said).toContain('checking:80')
      expect(phases[phases.length - 1]).toBe('none')
      expect(chips).toContain('verifying')
      expect(loadingWords(20_028)).toBe('LOADING SAVED CHAIN · 20,028')
      expect(loadingWords(null)).toBe('LOADING SAVED CHAIN')
    } finally {
      // Whatever happened above, the read goes on and the next test reads its rows unheld.
      letRead()
      vi.doUnmock('../../lib/chainStore')
    }
  })
})

describe('compact only what the canonical relay holds (review of #1033, M1)', () => {
  it('a move only another relay took stays whole in the tab and in its rows, through a reload', { timeout: 30_000 }, async () => {
    const chain = chainOf(100)
    canon.lacks.add(chain[10].id)
    await dieted(100, 1)
    const rows = (await rowsOf()).filter((r) => r.chainOf === pk)
    expect(isSlim(rows.find((r) => r.id === chain[10].id) as unknown as NostrEvent)).toBe(false)
    expect(isSlim(rows.find((r) => r.id === chain[11].id) as unknown as NostrEvent)).toBe(true)
    performance.clearMarks()
    const third = await load()
    await settled(third)
    await diet(third)
    const e10 = third.useCyberspace.getState().events.find((e) => e.id === chain[10].id)!
    expect(isSlim(e10)).toBe(false)
  })

  it('once the canonical relay holds it, the next load\'s diet compacts it, asking nothing of the actions already compact (owner\'s diag, 2026-12-04)', { timeout: 30_000 }, async () => {
    const chain = chainOf(100)
    canon.lacks.add(chain[10].id)
    await dieted(100, 1)
    performance.clearMarks()
    const third = await load()
    await settled(third)
    // The relay holds it now. The 34 actions compact in the rows were read back as new objects: asking isSlim of each
    // hashes it again, which for the owner's 31,000 moves was the 1,023 ms diet task at load.
    canon.lacks.clear()
    slimAsks.n = 0
    await diet(third)
    const s = third.useCyberspace.getState()
    expect(isSlim(s.events.find((e) => e.id === chain[10].id)!)).toBe(true)
    expect(slimAsks.n).toBeLessThan(10)
    // The chain's parse carries the compact form of the one compacted, and the rest as they were.
    const a10 = s.actions().find((a) => a.id === chain[10].id) as { mp?: string }
    expect(a10.mp).toBe(s.events.find((e) => e.id === chain[10].id)!.tags.find((t) => t[0] === 'mp')?.[1])
    expect(s.events.slice(1, 36).every((e) => isSlim(e))).toBe(true)
  })

  it('a catch-up adopts compact only what the canonical relay is known to hold', { timeout: 30_000 }, async () => {
    const chain = chainOf(100)
    const s = await load()
    const held = await import('../../lib/canonicalHeld')
    held.noteCanonicalHolds(chain.filter((_, i) => i !== 10), false)
    // A catch-up's events come checked by the pool.
    const { verifiedSymbol } = await import('nostr-tools/pure')
    const copies = chain.map((e) => { const c = JSON.parse(JSON.stringify(e)) as NostrEvent; (c as unknown as Record<symbol, boolean>)[verifiedSymbol] = true; return c })
    s.useCyberspace.getState().applySelfCheck(pk, { status: 'found', events: copies })
    const events = s.useCyberspace.getState().events
    expect(events).toHaveLength(100)
    expect(isSlim(events[10])).toBe(false)
    expect(isSlim(events[11])).toBe(true)
    expect(events.slice(100 - 64).every((e) => !isSlim(e))).toBe(true)
  })

  it('moves a reload owes the canonical relay stay whole, though the chain comes after the publisher, and are sent to it whole', { timeout: 40_000 }, async () => {
    const chain = await dieted(100)
    // Owed from before the reload, though the rows say the canonical relay held it once.
    const owed = chain[12]
    localStorage.setItem(`onosendai:canonical-pending:${pk}`, JSON.stringify({ [owed.id]: [1, 1] }))
    canon.lacks.add(owed.id)
    performance.clearMarks()
    vi.resetModules()
    const store = await import('../useCyberspace')
    loaded.push(store)
    // The publisher starts before the chain is in hand, as at a load.
    const pub = await import('../../lib/publisher')
    pub.startPublisher()
    await store.savedChainLoaded()
    store.useCyberspace.setState({ selfCheck: { pubkey: pk, status: 'none' } })
    await settled(store)
    await diet(store)
    const inHand = store.useCyberspace.getState().events.find((e) => e.id === owed.id)!
    // Compact already from the earlier page (its row said held), it cannot be sent: so it must never be compacted while owed.
    const { wantedWhole } = await import('../../lib/slimEvent')
    expect(wantedWhole(owed.id)).toBe(true)
    await pub.reconcileCanonical()
    const sent = canon.sent.filter((x) => x.id === owed.id)
    if (isSlim(inHand)) expect(sent).toEqual([])
    else expect(sent).toEqual([{ id: owed.id, slim: false }])
  })

  it('a move owed before it was ever compacted is kept whole and sent whole', { timeout: 40_000 }, async () => {
    const chain = chainOf(100)
    const owed = chain[12]
    canon.lacks.add(owed.id)
    await seed(chain)
    localStorage.setItem(`onosendai:canonical-pending:${pk}`, JSON.stringify({ [owed.id]: [1, 1] }))
    await settled(await load())
    performance.clearMarks()
    vi.resetModules()
    const store = await import('../useCyberspace')
    loaded.push(store)
    const pub = await import('../../lib/publisher')
    pub.startPublisher()
    await store.savedChainLoaded()
    store.useCyberspace.setState({ selfCheck: { pubkey: pk, status: 'none' } })
    await settled(store)
    await diet(store)
    expect(isSlim(store.useCyberspace.getState().events.find((e) => e.id === owed.id)!)).toBe(false)
    await pub.reconcileCanonical()
    expect(canon.sent.filter((x) => x.id === owed.id)).toEqual([{ id: owed.id, slim: false }])
  })
})

describe('switched off, or an older build of this line (review of #1033, M2)', () => {
  it('the rows switched off with compact rows and an unsent move: nothing is cut, the move is kept, across two loads', { timeout: 40_000 }, async () => {
    const chain = await dieted(80)
    performance.clearMarks()
    const third = await load()
    await settled(third)
    const S = third.useCyberspace.getState
    third.useCyberspace.setState({ pendingTarget: { ...S().position, x: S().position.x + 1n } })
    await S().applyProofMessage({ type: 'done', id: 0, mode: 'hop', elapsedMs: 1, ...provedHop(S()), terrainK: 8, lca: { x: 1, y: 0, z: 0 }, totalOps: 1, prevEventId: S().prevEventId })
    const move = S().prevEventId
    expect(S().published[move]).not.toBe('ok')
    const { chainRowsSettled } = await import('../../lib/chainStore')
    await chainRowsSettled()
    // The deploy's kill switch, remembered across loads (lib/chainStore.ts).
    localStorage.setItem('onosendai:chain-store-off', '1')
    vi.stubGlobal('fetch', async () => ({ ok: true, json: async () => ({ build: 'deployed', minChainEpoch: 2, chainStore: 1 }) }))
    for (let i = 0; i < 2; i++) {
      performance.clearMarks()
      const off = await load()
      await settled(off)
      const s = off.useCyberspace.getState()
      expect(s.events.map((e) => e.id)).toEqual([...chain.map((e) => e.id), move])
      expect(s.proof.message ?? '').not.toMatch(/failed the signature check|set aside/)
    }
  })

  it('the compaction switch off while offline: nothing is rewritten, and nothing is taken as lacking at the relays', { timeout: 40_000 }, async () => {
    const chain = await dieted(100)
    localStorage.removeItem('onosendai:chain-compact-force')
    vi.stubGlobal('fetch', async () => ({ ok: true, json: async () => ({ build: 'deployed', minChainEpoch: 2, chainStore: 2, chainCompact: 0 }) }))
    canon.offline = true
    performance.clearMarks()
    const third = await load()
    await settled(third)
    await third.dietNow()
    await vi.waitFor(() => expect(canon.asks).toBeGreaterThan(0), { timeout: 10_000 })
    await new Promise((r) => setTimeout(r, 50))
    expect(third.unfoundCount()).toBe(0)
    expect(third.useCyberspace.getState().events.filter((e) => isSlim(e)).length).toBe(100 - 1 - 64)
    expect(third.useCyberspace.getState().events.map((e) => e.id)).toEqual(chain.map((e) => e.id))
  })

  it('the compaction switch off: nothing more is compacted, what is compact still reads, and goes back whole from the relays (F-c)', { timeout: 40_000 }, async () => {
    const chain = await dieted(100)
    localStorage.removeItem('onosendai:chain-compact-force')
    vi.stubGlobal('fetch', async () => ({ ok: true, json: async () => ({ build: 'deployed', minChainEpoch: 2, chainStore: 2, chainCompact: 0 }) }))
    for (const e of chain) canon.whole.set(e.id, e)
    performance.clearMarks()
    const third = await load()
    await settled(third)
    expect(third.useCyberspace.getState().events.map((e) => e.id)).toEqual(chain.map((e) => e.id))
    await third.dietNow()
    await vi.waitFor(async () => expect((await rowsOf()).filter((r) => isSlim(r as unknown as NostrEvent)).length).toBe(0), { timeout: 10_000 })
    await vi.waitFor(() => expect(third.useCyberspace.getState().events.some((e) => isSlim(e))).toBe(false), { timeout: 10_000 })
  })
})

describe('a fresh device catches up, compact, then reloads (review of #1033, N1)', () => {
  for (const n of [150, 520]) it(`keeps every action of ${n} and the move made after: the canonical relay's mark lands with each row${n > 500 ? ', in a batched commit' : ''}`, { timeout: 120_000 }, async () => {
    const chain = chainOf(n)
    for (const e of chain) canon.whole.set(e.id, e)
    const a = await load()
    const held = await import('../../lib/canonicalHeld')
    const { verifiedSymbol } = await import('nostr-tools/pure')
    const copies = chain.map((e) => { const c = JSON.parse(JSON.stringify(e)) as NostrEvent; (c as unknown as Record<symbol, boolean>)[verifiedSymbol] = true; return c })
    // The catch-up's answers came from the canonical relay: noted before any row exists, as the pages note them.
    held.noteCanonicalHolds(copies)
    a.useCyberspace.getState().applySelfCheck(pk, { status: 'found', events: copies })
    // Every action but the spawn and the newest 64.
    expect(a.useCyberspace.getState().events.filter((e) => isSlim(e)).length).toBe(n - 1 - 64)
    const { chainRowsSettled } = await import('../../lib/chainStore')
    await chainRowsSettled()
    // A move after the adoption: unsent (LOCAL), whole.
    const S = a.useCyberspace.getState
    await settled(a)
    a.useCyberspace.setState({ pendingTarget: { ...S().position, x: S().position.x + 1n } })
    await S().applyProofMessage({ type: 'done', id: 0, mode: 'hop', elapsedMs: 1, ...provedHop(S()), terrainK: 8, lca: { x: 1, y: 0, z: 0 }, totalOps: 1, prevEventId: S().prevEventId })
    const move = S().prevEventId
    await chainRowsSettled()
    const rows = (await rowsOf()).filter((r) => r.chainOf === pk)
    const compactRows = rows.filter((r) => isSlim(r as unknown as NostrEvent))
    expect(compactRows).toHaveLength(n - 1 - 64)
    for (const r of compactRows) expect((r as unknown as { seen: string[] }).seen).toContain('wss://relay.onosendai.tech/')
    performance.clearMarks()
    const b = await load()
    await settled(b)
    const s = b.useCyberspace.getState()
    expect(s.events.map((e) => e.id)).toEqual([...chain.map((e) => e.id), move])
    expect(s.proof.message ?? '').not.toMatch(/set aside|failed the signature check/)
  })

  it('a compact row that lost its mark is never cut: the load keeps it and puts it back whole', { timeout: 60_000 }, async () => {
    const chain = await dieted(100)
    for (const e of chain) canon.whole.set(e.id, e)
    const { withEventDb, closeEventDb } = await import('../../lib/eventDb/connection')
    await withEventDb((db) => new Promise<void>((resolve) => {
      const tx = db.transaction('events', 'readwrite')
      const os = tx.objectStore('events')
      const g = os.get(chain[5].id)
      g.onsuccess = () => os.put({ ...g.result, seen: [] })
      tx.oncomplete = () => resolve()
    }))
    closeEventDb()
    performance.clearMarks()
    const after = await load()
    await settled(after)
    expect(after.useCyberspace.getState().events.map((e) => e.id)).toEqual(chain.map((e) => e.id))
    await vi.waitFor(() => expect(isSlim(after.useCyberspace.getState().events[5])).toBe(false), { timeout: 10_000 })
    await vi.waitFor(async () => expect(isSlim((await rowsOf()).find((r) => r.id === chain[5].id) as unknown as NostrEvent)).toBe(false), { timeout: 10_000 })
  })
})

describe('a respawn from another device over a compact chain in rows (2026-12-19)', () => {
  function chainFrom(n: number, base: number): NostrEvent[] {
    const out: NostrEvent[] = [finalizeEvent(spawnTemplate(pk, base), sk) as NostrEvent]
    for (let k = 1; k < n; k++) {
      out.push(finalizeEvent(hopTemplate({
        createdAt: base + k, genesisId: out[0].id, previousId: out[k - 1].id,
        prevCoordHex: k === 1 ? pk : positionHex(at(k - 1), home.plane), to: at(k), plane: home.plane, proofHash: '0'.repeat(64), mn: '0'.repeat(16), mp: hex(64, k),
      }), sk) as NostrEvent)
    }
    return out
  }
  it('is adopted into the rows once, and the next load starts on it, not on the old chain', { timeout: 60_000 }, async () => {
    const old = await dieted(200)
    const third = await load()
    const S = third.useCyberspace.getState
    expect(S().genesisId).toBe(old[0].id)
    const fresh = chainFrom(30, 90_000)
    S().applySelfCheck(pk, { status: 'found', events: fresh } as never)
    const rows = await import('../../lib/chainStore')
    await rows.chainRowsSettled()
    expect(S().genesisId).toBe(fresh[0].id)
    expect(S().forkNotice).toMatchObject({ replaced: true })
    expect(rows.chainStuck(pk)).toBe(false)
    expect(rows.takingBack(pk)).toBe(false)
    const fourth = await load()
    expect(fourth.useCyberspace.getState().genesisId).toBe(fresh[0].id)
    expect(fourth.useCyberspace.getState().events.map((e) => e.id)).toEqual(fresh.map((e) => e.id))
  })
})
