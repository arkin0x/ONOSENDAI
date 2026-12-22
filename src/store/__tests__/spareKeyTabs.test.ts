/**
 * spareKeyTabs.test.ts - the spare key (lib/spareKey.ts) with more than one tab on one device: a move the database
 * refused is kept there and nowhere else until it lands, so nothing another tab does may take it out.
 *
 * Found on 2026-12-22: any save that landed in one tab emptied the key all tabs of the identity shared. A tab killed
 * before its next try, or switched to another identity and back, had then lost its move without a word.
 *
 * Two tabs are two imports of the store over one localStorage and one IndexedDB, as in chainRowsStore.test.ts. A tab
 * is killed by never asking it for anything again: nothing runs its pagehide. No network anywhere.
 */

import { provedHop } from '../fixtures/provedHop'
import { spareMoves, spareRecord } from '../fixtures/spareMoves'
import 'fake-indexeddb/auto'
import { IDBFactory } from 'fake-indexeddb'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { webLocks } from '../fixtures/webLocks'

const sent = vi.hoisted(() => [] as string[])
/** What the relays answer a look with (null: nobody answered), what they say to a move, and to the canonical relay's second send. */
const relays = vi.hoisted(() => ({ answer: [] as unknown[] | null, asked: 0, ok: true }))
/** A test's hands on localStorage: `beforeSet` runs as a write of the spare key begins, and may refuse it; a key that is `late` cannot be read yet. */
const hooks = vi.hoisted(() => ({ beforeSet: null as ((key: string) => void) | null, late: null as ((key: string, value: string) => boolean) | null }))
vi.hoisted(() => {
  const m = new Map<string, string>()
  ;(globalThis as { localStorage?: Storage }).localStorage = {
    get length() { return m.size },
    clear: () => m.clear(),
    getItem: (k: string) => { const v = m.get(k) ?? null; return v !== null && hooks.late?.(k, v) ? null : v },
    key: (i: number) => [...m.keys()][i] ?? null,
    removeItem: (k: string) => { m.delete(k) },
    setItem: (k: string, v: string) => { if (k.startsWith('onosendai:chain-unsaved:')) hooks.beforeSet?.(k); m.set(k, String(v)) },
  }
})
vi.mock('../../lib/workers', async (importOriginal) => ({ ...(await importOriginal<typeof import('../../lib/workers')>()), postProof: vi.fn(), cancelProof: vi.fn() }))
vi.mock('../../lib/chains', async (importOriginal) => ({ ...(await importOriginal<typeof import('../../lib/chains')>()), fetchChainEvents: vi.fn(async () => []), confirmChainEvents: vi.fn(async () => { relays.asked++; return relays.answer }) }))
vi.mock('../../lib/relay', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../lib/relay')>()),
  publish: (e: { id: string }) => { sent.push(e.id); return Promise.resolve(relays.ok ? { ok: true as const } : { ok: false as const, reason: 'no answer' }) },
  countRelay: async () => 0,
  askRelay: async () => ({ outcome: 'answered', events: [] }),
  publishOnceTo: (_: string, e: { id: string }) => { sent.push(e.id); return Promise.resolve({ ok: true as const }) },
  publishMany: (urls: string[]) => Promise.resolve({ ok: true as const, accepted: urls }),
}))

import { finalizeEvent, generateSecretKey, getPublicKey } from 'nostr-tools/pure'
import { nip19 } from 'nostr-tools'
import { coordToXyz, hexToCoord } from 'cyberspace-core'
import { hopTemplate, positionHex, spawnTemplate, type NostrEvent } from '../../lib/events'

/** What a build of before 2026-12-22 keeps, and empties whenever one of its own saves lands. */
const oldKey = (pubkey: string): string => `onosendai:chain-unsaved:${pubkey}`

interface Who { sk: Uint8Array; pk: string; chain: NostrEvent[] }
let me: Who

/** An identity standing away from the lines of the 2^12 grid (a hop over one can take seconds to prove), with a chain of six. */
function identity(): Who {
  for (;;) {
    const sk = generateSecretKey()
    const pk = getPublicKey(sk)
    const home = coordToXyz(hexToCoord(pk))
    if ([home.x, home.y, home.z].some((v) => (v & 4095n) < 50n || (v & 4095n) > 4045n)) continue
    const at = (k: number): { x: bigint; y: bigint; z: bigint } => ({ x: home.x + BigInt(k), y: home.y, z: home.z })
    const chain: NostrEvent[] = [finalizeEvent(spawnTemplate(pk, 1_000), sk) as NostrEvent]
    for (let k = 1; k < 6; k++) {
      chain.push(finalizeEvent(hopTemplate({
        createdAt: 1_000 + k, genesisId: chain[0].id, previousId: chain[k - 1].id, prevCoordHex: k === 1 ? pk : positionHex(at(k - 1), home.plane),
        to: at(k), plane: home.plane, proofHash: '0'.repeat(64), mn: '0'.repeat(16), mp: '00',
      }), sk) as NostrEvent)
    }
    return { sk, pk, chain }
  }
}

interface Tab {
  store: typeof import('../useCyberspace')
  rows: typeof import('../../lib/chainStore')
  publisher: typeof import('../../lib/publisher')
  toast: () => { label: string; meta: string; sticky?: boolean } | null
  S: () => ReturnType<typeof import('../useCyberspace')['useCyberspace']['getState']>
}

const tick = (ms = 0): Promise<void> => new Promise((r) => setTimeout(r, ms))
const opened: Tab[] = []

async function openTab(who: Who = me): Promise<Tab> {
  localStorage.setItem('onosendai:nsec', nip19.nsecEncode(who.sk))
  vi.resetModules()
  const store = await import('../useCyberspace')
  const rows = await import('../../lib/chainStore')
  // A tab cannot be closed here: one killed must not come back half a minute later and save after all.
  rows.setRowsPatience({ retry: 3_600_000 })
  await store.savedChainLoaded()
  store.useCyberspace.setState({ selfCheck: { pubkey: who.pk, status: 'none' } })
  const { useToast } = await import('../useToast')
  const publisher = await import('../../lib/publisher')
  const tab = { store, rows, publisher, S: store.useCyberspace.getState, toast: () => useToast.getState().toast }
  opened.push(tab)
  return tab
}

/** The identity's chain in the database: the relays have all of it but its last move, so there is an answer left to save. */
async function seed(who: Who): Promise<void> {
  vi.resetModules()
  const db = await import('../../lib/chainDb')
  db.writeStoredChain(who.pk, { events: who.chain, published: who.chain.slice(0, 5).map((e) => e.id), stats: { hops: 3 }, held: false, savedAt: 1 }, false)
  await db.chainWritesSettled()
  db.closeChainDb()
  await openTab(who)
}

async function signMove(tab: Tab, axis: 'x' | 'y' = 'x'): Promise<string> {
  const S = tab.S
  tab.store.useCyberspace.setState({ pendingTarget: { ...S().position, [axis]: S().position[axis] + 1n } })
  await S().applyProofMessage({ type: 'done', id: 0, mode: 'hop', elapsedMs: 1, ...provedHop(S()), terrainK: 8, lca: { x: 1, y: 0, z: 0 }, totalOps: 1, prevEventId: S().prevEventId })
  return S().prevEventId
}

/** A disk with no room for another move, though an answer about one it has still fits. Returns what makes room again. */
function noRoomForMoves(...whose: Who[]): () => void {
  const heads = new Set(whose.map((w) => w.chain[5].id))
  const proto = IDBObjectStore.prototype as unknown as { put: (...x: unknown[]) => unknown }
  const real = proto.put
  proto.put = function (this: IDBObjectStore, ...x: unknown[]) {
    if (this.name === 'chains' && !heads.has((x[0] as { headId: string }).headId)) throw new DOMException('The quota has been exceeded.', 'QuotaExceededError')
    return real.apply(this, x)
  }
  const back = (): void => { proto.put = real }
  putBack.push(back)
  return back
}

/** A save of `tab` that is not a move: a relay has the chain's last action. */
const saveAnAnswer = (tab: Tab, who: Who = me): void => { tab.S().setPublishStatuses([[who.chain[5].id, 'ok']]) }

async function rowIds(who: Who = me): Promise<string[]> {
  const { withEventDb, closeEventDb } = await import('../../lib/eventDb/connection')
  const { readChain } = await import('../../lib/eventDb/chainRows')
  const r = await withEventDb((db) => readChain(db, who.pk))
  closeEventDb()
  return r!.events.map((e) => e.id)
}
const spareIds = (who: Who = me): string[] => spareMoves(who.pk).map((e) => e.id)
const asideIds = async (tab: Tab, who: Who = me): Promise<string[]> => (await tab.rows.rowsSetAside(who.pk)).flatMap((b) => b.events.map((e) => e.id))
const SOON = { timeout: 3_000, interval: 20 }

const putBack: Array<() => void> = []
beforeEach(async () => {
  sent.length = 0
  Object.assign(relays, { answer: [], asked: 0, ok: true })
  hooks.beforeSet = null
  hooks.late = null
  localStorage.clear()
  localStorage.setItem('onosendai:live', '0')
  vi.stubGlobal('fetch', async (url: unknown) => {
    if (!String(url).includes('version.json')) throw new Error('no network')
    return { ok: true, json: async () => ({ build: 'deployed', minChainEpoch: 2, chainStore: 2 }) }
  })
  ;(globalThis as { indexedDB?: IDBFactory }).indexedDB = new IDBFactory()
  vi.spyOn(console, 'warn').mockImplementation(() => {})
  me = identity()
  await seed(me)
}, 20_000)
afterEach(async () => {
  hooks.beforeSet = null
  hooks.late = null
  while (putBack.length > 0) putBack.pop()!()
  for (const t of opened.splice(0)) {
    await Promise.race([t.rows.chainRowsSettled(), tick(3_000)])
    t.store.useCyberspace.setState({ live: false })
  }
  await tick(30)
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})
vi.setConfig({ testTimeout: 20_000 })

describe('a move only the spare key holds, and another tab', () => {
  it('another tab\'s save leaves it there; the tab killed, the next load finds it and saves it once', async () => {
    const a = await openTab()
    const b = await openTab()
    const room = noRoomForMoves(me)
    const m = await signMove(b)
    await b.rows.chainRowsSettled()
    expect(spareIds()).toContain(m)
    saveAnAnswer(a)
    await a.rows.chainRowsSettled()
    expect(spareIds()).toContain(m)
    room()
    // B is gone without a word. The next load has the move, and puts it where it belongs.
    const c = await openTab()
    expect(c.S().prevEventId).toBe(m)
    await c.rows.chainRowsSettled()
    expect(await rowIds()).toEqual([...me.chain.map((e) => e.id), m])
    expect(spareIds()).toEqual([])
    // Once: the load after that finds it in the rows and nowhere else.
    const d = await openTab()
    await d.rows.chainRowsSettled()
    expect(await rowIds()).toEqual([...me.chain.map((e) => e.id), m])
    expect(await asideIds(d)).toEqual([])
  })

  it('the same with the tab switched to another identity and back', async () => {
    const a = await openTab()
    const b = await openTab()
    const room = noRoomForMoves(me)
    const m = await signMove(b)
    await b.rows.chainRowsSettled()
    saveAnAnswer(a)
    await a.rows.chainRowsSettled()
    room()
    await b.S().useNsec(nip19.nsecEncode(generateSecretKey()))
    await b.S().useNsec(nip19.nsecEncode(me.sk))
    await b.store.savedChainLoaded()
    expect(b.S().prevEventId).toBe(m)
    await b.rows.chainRowsSettled()
    expect((await rowIds()).filter((id) => id === m)).toHaveLength(1)
  })

  it('a save landing at the very moment the refused move is written does not take it', async () => {
    const a = await openTab()
    const b = await openTab()
    noRoomForMoves(me)
    // Both at once, and A's saves landing before, within and after B's write.
    const landed: string[] = []
    hooks.beforeSet = () => { a.rows.clearTail(me.pk); landed.push('within') }
    saveAnAnswer(a)
    const m = await signMove(b)
    await Promise.all([a.rows.chainRowsSettled(), b.rows.chainRowsSettled()])
    a.rows.clearTail(me.pk)
    expect(landed).not.toHaveLength(0)
    expect((await rowIds())).not.toContain(m)
    expect(spareIds()).toContain(m)
  })

  it('a second refused move joins the first, whatever another tab saved in between', async () => {
    const a = await openTab()
    const b = await openTab()
    const room = noRoomForMoves(me)
    const m1 = await signMove(b)
    await b.rows.chainRowsSettled()
    saveAnAnswer(a)
    await a.rows.chainRowsSettled()
    const m2 = await signMove(b)
    await b.rows.chainRowsSettled()
    room()
    const c = await openTab()
    await c.rows.chainRowsSettled()
    expect(await rowIds()).toEqual([...me.chain.map((e) => e.id), m1, m2])
    expect(spareIds()).toEqual([])
  })
})

describe('loads while the database stays full', () => {
  const kept = (): string[] => Array.from({ length: localStorage.length }, (_, i) => localStorage.key(i)!).filter((k) => k.startsWith(`${oldKey(me.pk)}:`))

  it('keep each move once, however many there are', async () => {
    const b = await openTab()
    const room = noRoomForMoves(me)
    const moves: string[] = []
    for (let i = 0; i < 3; i++) moves.push(await signMove(b))
    await b.rows.chainRowsSettled()
    for (let load = 0; load < 4; load++) await (await openTab()).rows.chainRowsSettled()
    expect(kept()).toHaveLength(3)
    room()
    const c = await openTab()
    await c.rows.chainRowsSettled()
    expect(await rowIds()).toEqual([...me.chain.map((e) => e.id), ...moves])
    expect(spareIds()).toEqual([])
    expect(c.toast()).toBeNull()
  })

  it('and a move after each, with little room in localStorage: none is lost', async () => {
    hooks.beforeSet = () => { if (kept().length >= 12) throw new DOMException('The quota has been exceeded.', 'QuotaExceededError') }
    const room = noRoomForMoves(me)
    const moves: string[] = []
    for (let load = 0; load < 10; load++) {
      const t = await openTab()
      moves.push(await signMove(t))
      await t.rows.chainRowsSettled()
    }
    expect(kept()).toHaveLength(10)
    room()
    const c = await openTab()
    await c.rows.chainRowsSettled()
    expect(await rowIds()).toEqual([...me.chain.map((e) => e.id), ...moves])
  })
})

describe('refused moves of two tabs', () => {
  it('one identity, both signed from the same head: the next load goes on with one and sets the other aside, and neither is lost', async () => {
    const a = await openTab()
    const b = await openTab()
    const room = noRoomForMoves(me)
    const x = await signMove(a, 'x')
    const y = await signMove(b, 'y')
    await a.rows.chainRowsSettled()
    await b.rows.chainRowsSettled()
    expect(spareIds()).toEqual(expect.arrayContaining([x, y]))
    room()
    const c = await openTab()
    await c.rows.chainRowsSettled()
    const kept = c.S().prevEventId
    expect([x, y]).toContain(kept)
    const other = kept === x ? y : x
    expect(await rowIds()).toEqual([...me.chain.map((e) => e.id), kept])
    await vi.waitFor(async () => expect(await asideIds(c)).toContain(other), SOON)
    await vi.waitFor(() => expect(spareIds()).toEqual([]), SOON)
    expect(c.S().forkNotice).toBeNull()
    expect(c.toast()).toMatchObject({ label: '1 MOVE SET ASIDE', sticky: true })
  })

  it('the player is told how many were set aside, and nothing when none was', async () => {
    const a = await openTab()
    const b = await openTab()
    const room = noRoomForMoves(me)
    for (let i = 0; i < 3; i++) await signMove(a, 'x')
    for (let i = 0; i < 2; i++) await signMove(b, 'y')
    await a.rows.chainRowsSettled()
    await b.rows.chainRowsSettled()
    room()
    const c = await openTab()
    expect(c.toast()).toMatchObject({ label: '2 MOVES SET ASIDE', sticky: true })
    await c.rows.chainRowsSettled()
    await vi.waitFor(() => expect(spareIds()).toEqual([]), SOON)
    const d = await openTab()
    await d.rows.chainRowsSettled()
    expect(d.toast()).toBeNull()
  })

  it('one the chain has gone on without is set aside, and the player is told', async () => {
    const b = await openTab()
    const room = noRoomForMoves(me)
    await signMove(b, 'y')
    await b.rows.chainRowsSettled()
    // A build that does not know these records goes on without it.
    const hidden = Array.from({ length: localStorage.length }, (_, i) => localStorage.key(i)!).filter((k) => k.startsWith(`${oldKey(me.pk)}:`)).map((k) => [k, localStorage.getItem(k)!])
    for (const [k] of hidden) localStorage.removeItem(k)
    room()
    const old = await openTab()
    const on = await signMove(old, 'x')
    await old.rows.chainRowsSettled()
    for (const [k, v] of hidden) localStorage.setItem(k, v)
    const c = await openTab()
    expect(c.S().prevEventId).toBe(on)
    expect(c.toast()).toMatchObject({ label: '1 MOVE SET ASIDE', sticky: true })
  })

  it('the word about it is not lost to STORAGE FULL, which comes right after it', async () => {
    const { a, b } = { a: await openTab(), b: await openTab() }
    noRoomForMoves(me)
    await signMove(a, 'x')
    await signMove(b, 'y')
    await a.rows.chainRowsSettled()
    await b.rows.chainRowsSettled()
    const c = await openTab()
    await c.rows.chainRowsSettled()
    const { useToast } = await import('../useToast')
    expect(c.toast()?.label).toBe('STORAGE FULL')
    useToast.getState().dismiss()
    expect(c.toast()?.label).toBe('1 MOVE SET ASIDE')
  })

  it('one that cannot be set aside yet stays in the spare key for a load that can', async () => {
    const a = await openTab()
    const b = await openTab()
    noRoomForMoves(me)
    const x = await signMove(a, 'x')
    const y = await signMove(b, 'y')
    await a.rows.chainRowsSettled()
    await b.rows.chainRowsSettled()
    // Still no room, for a branch either.
    const proto = IDBObjectStore.prototype as unknown as { put: (...x: unknown[]) => unknown }
    const real = proto.put
    proto.put = function (this: IDBObjectStore, ...args: unknown[]) {
      if (this.name === 'parted') throw new DOMException('The quota has been exceeded.', 'QuotaExceededError')
      return real.apply(this, args)
    }
    putBack.push(() => { proto.put = real })
    const c = await openTab()
    await c.rows.chainRowsSettled()
    await tick(100)
    expect(spareIds()).toEqual(expect.arrayContaining([x, y]))
  })

  it('two identities: each load finds its own, and a save of one leaves the other\'s', async () => {
    const you = identity()
    await seed(you)
    const a = await openTab(me)
    const b = await openTab(you)
    const room = noRoomForMoves(me, you)
    const mine = await signMove(a)
    const yours = await signMove(b)
    await a.rows.chainRowsSettled()
    await b.rows.chainRowsSettled()
    room()
    const c = await openTab(me)
    await c.rows.chainRowsSettled()
    expect(await rowIds(me)).toEqual([...me.chain.map((e) => e.id), mine])
    expect(spareIds(me)).toEqual([])
    expect(spareIds(you)).toContain(yours)
    const d = await openTab(you)
    await d.rows.chainRowsSettled()
    expect(await rowIds(you)).toEqual([...you.chain.map((e) => e.id), yours])
    expect(spareIds(you)).toEqual([])
  })
})

describe('a tab still on the build of before', () => {
  it('its saves empty the key it knows, and this build\'s moves are not in it', async () => {
    const b = await openTab()
    const room = noRoomForMoves(me)
    const m = await signMove(b)
    await b.rows.chainRowsSettled()
    // What the old build does whenever one of its saves lands.
    localStorage.removeItem(oldKey(me.pk))
    room()
    const c = await openTab()
    await c.rows.chainRowsSettled()
    expect(await rowIds()).toEqual([...me.chain.map((e) => e.id), m])
  })

  it('a move it kept is found by the next load, stays until it has landed, and goes then', async () => {
    // Signed here for its shape alone: kept as the old build keeps it, by a tab that then went away.
    const b = await openTab()
    const refuse = noRoomForMoves(me)
    const m = await signMove(b)
    await b.rows.chainRowsSettled()
    const event = b.S().events.find((e) => e.id === m)!
    refuse()
    for (let i = localStorage.length - 1; i >= 0; i--) if (localStorage.key(i)!.startsWith(oldKey(me.pk))) localStorage.removeItem(localStorage.key(i)!)
    localStorage.setItem(oldKey(me.pk), JSON.stringify([event]))
    const again = noRoomForMoves(me)
    const c = await openTab()
    expect(c.S().prevEventId).toBe(m)
    await c.rows.chainRowsSettled()
    expect((JSON.parse(localStorage.getItem(oldKey(me.pk))!) as NostrEvent[]).map((e) => e.id)).toEqual([m])
    again()
    const d = await openTab()
    await d.rows.chainRowsSettled()
    expect(await rowIds()).toEqual([...me.chain.map((e) => e.id), m])
    expect(spareIds()).toEqual([])
  })
})

describe('localStorage full too', () => {
  it('the move stays in the tab, the person is told, and it lands when there is room', async () => {
    const b = await openTab()
    const room = noRoomForMoves(me)
    hooks.beforeSet = () => { throw new DOMException('The quota has been exceeded.', 'QuotaExceededError') }
    const m = await signMove(b)
    await b.rows.chainRowsSettled()
    expect(b.S().prevEventId).toBe(m)
    expect((await import('../useToast')).useToast.getState().toast?.label).toBe('STORAGE FULL')
    room()
    const n = await signMove(b)
    await b.rows.chainRowsSettled()
    expect(await rowIds()).toEqual([...me.chain.map((e) => e.id), m, n])
  })

  it('what was already kept is still kept when the next one does not fit', async () => {
    const b = await openTab()
    noRoomForMoves(me)
    const m1 = await signMove(b)
    await b.rows.chainRowsSettled()
    hooks.beforeSet = () => { throw new DOMException('The quota has been exceeded.', 'QuotaExceededError') }
    await signMove(b)
    await b.rows.chainRowsSettled()
    expect(spareIds()).toContain(m1)
  })
})

/** This tab goes LIVE and is asked to send what waits. */
function goLive(tab: Tab): void {
  tab.publisher.startPublisher()
  tab.store.useCyberspace.setState({ live: true })
  tab.S().publishNow()
}
const eventOf = (tab: Tab, id: string): NostrEvent => tab.S().events.find((e) => e.id === id)!
/** Moves another device made, one after another from `prev`. */
function fromElsewhere(prev: NostrEvent, n: number): NostrEvent[] {
  const home = coordToXyz(hexToCoord(me.pk))
  const out: NostrEvent[] = []
  for (let i = 0; i < n; i++) {
    const to = { x: home.x + 5n, y: home.y, z: home.z + BigInt(i + 1) }
    prev = finalizeEvent(hopTemplate({ createdAt: Math.floor(Date.now() / 1000), genesisId: me.chain[0].id, previousId: prev.id, prevCoordHex: positionHex({ ...to, z: to.z - 1n }, home.plane), to, plane: home.plane, proofHash: '0'.repeat(64), mn: '0'.repeat(16), mp: '00' }), me.sk) as NostrEvent
    out.push(prev)
  }
  return out
}
/** The moves marked as set aside, on this device. */
const markedAside = (): string[] => Array.from({ length: localStorage.length }, (_, i) => localStorage.key(i)!).filter((k) => k.startsWith(`onosendai:chain-unsaved:${me.pk}:aside.`)).map((k) => k.split('.').at(-1)!)
/** `n` moves one after another from `prev`, each its own record, as a page that is gone left them. */
function keptByAnother(prev: NostrEvent, n: number, state: 0 | 1 | 2 | 3 | 4): string[] {
  const home = coordToXyz(hexToCoord(me.pk))
  const ids: string[] = []
  for (let i = 0; i < n; i++) {
    const to = { x: home.x + 5n, y: home.y + BigInt(i + 1), z: home.z }
    prev = finalizeEvent(hopTemplate({ createdAt: prev.created_at + 1, genesisId: me.chain[0].id, previousId: prev.id, prevCoordHex: positionHex({ ...to, y: to.y - 1n }, home.plane), to, plane: home.plane, proofHash: '0'.repeat(64), mn: '0'.repeat(16), mp: '00' }), me.sk) as NostrEvent
    spareRecord(me.pk, [prev], state)
    ids.push(prev.id)
  }
  return ids
}
const base = (): string[] => me.chain.map((e) => e.id)

/** Two tabs with refused moves from one head: `a` made `n` along x, `b` made `m` along y. */
async function twoLines(n: number, m: number): Promise<{ a: Tab; b: Tab; x: string[]; y: string[]; room: () => void }> {
  const a = await openTab()
  const b = await openTab()
  const room = noRoomForMoves(me)
  const x: string[] = []
  const y: string[] = []
  for (let i = 0; i < n; i++) x.push(await signMove(a, 'x'))
  for (let i = 0; i < m; i++) y.push(await signMove(b, 'y'))
  await a.rows.chainRowsSettled()
  await b.rows.chainRowsSettled()
  return { a, b, x, y, room }
}

describe('no room for a move anywhere, while the relays are asked which of two lines went out', () => {
  /** No new record fits; the short notes beside them do. */
  const noRoomForRecords = (): void => { hooks.beforeSet = (k) => { if (!k.includes(':aside.') && !k.includes(':sent.')) throw new DOMException('The quota has been exceeded.', 'QuotaExceededError') } }
  const inHand = (tab: Tab): string[] => tab.S().events.map((e) => e.id)

  /**
   * C holds x, handed to a relay with no answer and refused by both stores. A has since saved y, handed over too, and a
   * move after it that was set aside. C looks at the rows, and no relay answers.
   */
  async function askedWithNoRoom(): Promise<{ c: Tab; x: NostrEvent; y: NostrEvent; after: string; room: () => void }> {
    const c = await openTab()
    saveAnAnswer(c)
    await c.rows.chainRowsSettled()
    const a = await openTab()
    await a.rows.chainRowsSettled()
    let room = noRoomForMoves(me)
    noRoomForRecords()
    const x = await signMove(c, 'x')
    await c.rows.chainRowsSettled()
    relays.ok = false
    goLive(c)
    await vi.waitFor(() => expect(c.S().published[x]).toBe('failed'), SOON)
    c.store.useCyberspace.setState({ live: false })
    room()
    hooks.beforeSet = null
    const y = await signMove(a, 'y')
    const after = await signMove(a, 'y')
    await a.rows.chainRowsSettled()
    expect(await rowIds()).toEqual([...base(), y, after])
    localStorage.setItem(`${oldKey(me.pk)}:sent.${y}`, me.chain[5].id)
    a.rows.markAside(me.pk, [eventOf(a, after)], true)
    room = noRoomForMoves(me)
    noRoomForRecords()
    relays.answer = null
    relays.ok = true
    sent.length = 0
    const xEvent = eventOf(c, x)
    expect(spareIds()).not.toContain(x)
    await signMove(c, 'x').catch(() => null)
    await vi.waitFor(() => expect(c.rows.askingRelays(me.pk)).toBe(true), SOON)
    return { c, x: xEvent, y: eventOf(a, y), after, room: () => { room(); hooks.beforeSet = null } }
  }

  it('the move stays in the tab, nothing is signed or sent, and the relays having neither it is not lost', async () => {
    const { c, x, y, room } = await askedWithNoRoom()
    expect(inHand(c)).toContain(x.id)
    expect(c.S().actions()[0].fork).toBeUndefined()
    const before = inHand(c)
    await signMove(c, 'x').catch(() => null)
    expect(inHand(c)).toEqual(before)
    goLive(c)
    await tick(300)
    expect(sent).toEqual([])
    room()
    relays.answer = []
    await vi.waitFor(() => expect(c.rows.askingRelays(me.pk)).toBe(false), { timeout: 10_000 })
    await c.rows.chainRowsSettled()
    const kept = [...inHand(c), ...spareIds(), ...await asideIds(c)]
    expect(kept).toContain(x.id)
    expect(kept).toContain(y.id)
    expect(c.S().actions()[0].fork).toBeUndefined()
  }, 30_000)

  it('it goes on when it is the one a relay has', async () => {
    const { c, x, y, room } = await askedWithNoRoom()
    room()
    relays.answer = [x]
    // In hand all along, so the answer itself is waited for.
    await vi.waitFor(() => expect(c.rows.askingRelays(me.pk)).toBe(false), { timeout: 10_000 })
    expect(c.S().prevEventId).toBe(x.id)
    await vi.waitFor(async () => expect(await rowIds()).toEqual([...base(), x.id]), SOON)
    await vi.waitFor(async () => expect(await asideIds(c)).toContain(y.id), SOON)
    expect(sent).not.toContain(y.id)
  }, 30_000)

  it('and until an answer it is not saved over the other line, though there is room again', async () => {
    const { c, x, y, after, room } = await askedWithNoRoom()
    room()
    const s = c.S()
    c.rows.saveRows(me.pk, { events: s.events, isPublished: () => false, nip01Of: () => 1, held: false, stats: {}, savedAt: Date.now() })
    await c.rows.chainRowsSettled()
    expect(await rowIds()).toEqual([...base(), y.id, after])
    expect(inHand(c)).toContain(x.id)
  }, 30_000)

  it('the same when the other tab\'s move is met just before this one is sent', async () => {
    const { c, x } = await askedWithNoRoom()
    expect(inHand(c)).toContain(x.id)
    // As lib/chainStore.ts goingOut does it: the choice is made again from the rows and what is in hand.
    expect(c.rows.goingOut({ ...x })).toBe(false)
    await tick(300)
    expect(inHand(c)).toContain(x.id)
    expect(sent).toEqual([])
  }, 30_000)
})

describe('a move that was handed to a relay decides', () => {
  it('its line goes on though the other is longer, OK or not; the note is there before the sending', async () => {
    const { a, b, y, room } = await twoLines(3, 1)
    saveAnAnswer(a)
    saveAnAnswer(b)
    relays.ok = false
    goLive(b)
    await vi.waitFor(() => expect(sent).toContain(y[0]), SOON)
    room()
    const c = await openTab()
    await c.rows.chainRowsSettled()
    expect(c.S().prevEventId).toBe(y[0])
    expect(await rowIds()).toEqual([...base(), y[0]])
    expect(c.toast()).toMatchObject({ label: '3 MOVES SET ASIDE' })
  })

  it('and though the other one is in the rows, once the relays say they lack that one', async () => {
    const a = await openTab()
    const x = await signMove(a, 'x')
    await a.rows.chainRowsSettled()
    const [line] = keptByAnother(me.chain[5], 1, 1)
    relays.answer = null
    const c = await openTab()
    expect(c.rows.askingRelays(me.pk)).toBe(true)
    relays.answer = []
    await vi.waitFor(() => expect(c.S().prevEventId).toBe(line), SOON)
    await c.rows.chainRowsSettled()
    expect(await rowIds()).toEqual([...base(), line])
    // The tab that has the other one in hand, saved and all, does not send it.
    sent.length = 0
    goLive(a)
    await tick(300)
    expect(sent).not.toContain(x)
  })

  /** `b` sent the first of two moves, and a page that is gone sent one from the same place: neither was answered. */
  async function bothHandedOver(): Promise<{ b: Tab; x: string[]; y: string[]; room: () => void }> {
    // By a page that did not look, or in the same moment: no tab of this build does it knowing (below).
    const b = await openTab()
    const room = noRoomForMoves(me)
    const y = [await signMove(b, 'y'), await signMove(b, 'y')]
    await b.rows.chainRowsSettled()
    expect(b.rows.goingOut(eventOf(b, y[0]))).toBe(true)
    const x = keptByAnother(me.chain[5], 1, 1)
    return { b, x, y, room }
  }

  it('both handed over with no OK: no fork is spoken of, nothing is signed or sent, and the relays are asked until one answers', async () => {
    const { x, y, room } = await bothHandedOver()
    room()
    relays.answer = null
    const c = await openTab()
    goLive(c)
    for (const load of [c, await openTab()]) {
      expect(load.rows.askingRelays(me.pk)).toBe(true)
      expect(load.S().actions()[0].fork).toBeUndefined()
      expect(load.toast()?.label).toBe('CHAIN HELD')
      expect(await signMove(load, 'x')).toBe(me.chain[5].id)
    }
    await tick(1_300)
    expect(relays.asked).toBeGreaterThan(2)
    expect(sent).toEqual([])
    expect(spareIds()).toEqual(expect.arrayContaining([...x, ...y]))
    // One of them arrived: that line goes on, though it is the shorter.
    relays.answer = [spareMoves(me.pk).find((e) => e.id === x[0])!]
    await vi.waitFor(() => expect(c.S().prevEventId).toBe(x[0]), { timeout: 6_000 })
    expect(c.S().actions()[0].fork).toBeUndefined()
    expect(sent).not.toContain(y[0])
  }, 20_000)

  it('both handed over and neither arrived: the longest', async () => {
    const { x, y, room } = await bothHandedOver()
    room()
    const c = await openTab()
    await vi.waitFor(() => expect(c.S().prevEventId).toBe(y[1]), SOON)
    await c.rows.chainRowsSettled()
    expect(await rowIds()).toEqual([...base(), ...y])
    await vi.waitFor(async () => expect(await asideIds(c)).toEqual(x), SOON)
  })

  it('a relay has both: shown as the fork it is, both kept, no move and nothing more sent', async () => {
    const { b, x, y, room } = await bothHandedOver()
    room()
    relays.answer = [spareMoves(me.pk).find((e) => e.id === x[0])!, eventOf(b, y[0])]
    const c = await openTab()
    await vi.waitFor(() => expect(c.S().actions()[0].fork).toBeDefined(), SOON)
    await c.rows.chainRowsSettled()
    expect(c.S().events.map((e) => e.id)).toEqual(expect.arrayContaining([x[0], y[0]]))
    expect(c.store.whyNoMove(c.S().actions())).not.toBeNull()
    goLive(c)
    await tick(300)
    expect(sent).toEqual([])
    // The same on the load after, from the rows.
    const d = await openTab()
    expect(d.S().actions()[0].fork).toBeDefined()
    goLive(d)
    await tick(300)
    expect(sent).toEqual([])
  })
})

describe('another device moved too, and the player keeps the version the relays have', () => {
  const saved = (t: Tab): Promise<void> => t.rows.chainRowsSettled()

  it('a move of this device that was handed over and never arrived is out of it, and the chain lives', async () => {
    const a = await openTab()
    saveAnAnswer(a)
    const room = noRoomForMoves(me)
    const m = await signMove(a, 'x')
    await saved(a)
    expect(a.rows.goingOut(eventOf(a, m))).toBe(true)
    const [r] = fromElsewhere(me.chain[5], 1)
    a.S().adoptChain([r])
    expect(a.S().chainConflict?.kind).toBe('branch')
    a.S().resolveBranchConflict('relay')
    await saved(a)
    room()
    saveAnAnswer(a)
    await saved(a)
    const b = await openTab()
    expect(b.S().actions()[0].fork).toBeUndefined()
    expect(b.S().prevEventId).toBe(r.id)
    expect(b.rows.askingRelays(me.pk)).toBe(false)
    const next = await signMove(b, 'y')
    await saved(b)
    expect(await rowIds()).toEqual([...base(), r.id, next])
    await vi.waitFor(async () => expect(await asideIds(b)).toContain(m), SOON)
  })

  it('and with no choice made, when another tab took the other device\'s move in: the relays are asked, never a fork', async () => {
    const a = await openTab()
    saveAnAnswer(a)
    await saved(a)
    const [m] = keptByAnother(me.chain[5], 1, 1)
    const [r] = fromElsewhere(me.chain[5], 1)
    a.S().adoptChain([r])
    await saved(a)
    expect(await rowIds()).toEqual([...base(), r.id])
    relays.answer = null
    const b = await openTab()
    expect(b.rows.askingRelays(me.pk)).toBe(true)
    expect(b.S().actions()[0].fork).toBeUndefined()
    relays.answer = [r]
    await vi.waitFor(() => expect(b.rows.askingRelays(me.pk)).toBe(false), { timeout: 6_000 })
    expect(b.S().prevEventId).toBe(r.id)
    await vi.waitFor(async () => expect(await asideIds(b)).toEqual([m]), SOON)
  }, 15_000)

  it('a move another tab saved meanwhile, which the tab that chose never had, is set aside with the rest', async () => {
    const a = await openTab()
    saveAnAnswer(a)
    const first = await signMove(a)
    await saved(a)
    const b = await openTab()
    expect(b.S().prevEventId).toBe(first)
    const unseen = await signMove(a)
    await saved(a)
    expect(await rowIds()).toEqual([...base(), first, unseen])
    const [r] = fromElsewhere(me.chain[5], 1)
    b.S().adoptChain([r])
    b.S().resolveBranchConflict('relay')
    await saved(b)
    await vi.waitFor(async () => expect(await rowIds()).toEqual([...base(), r.id]), SOON)
    expect(markedAside().sort()).toEqual([first, unseen].sort())
    await vi.waitFor(async () => expect([...new Set(await asideIds(b))].sort()).toEqual([first, unseen].sort()), SOON)
    expect((await openTab()).S().events.map((e) => e.id)).toEqual([...base(), r.id])
  })

  it('a tab with an older unsent line does not write it over a move a relay has, though what follows that was set aside', async () => {
    const c = await openTab()
    saveAnAnswer(c)
    await saved(c)
    const a = await openTab()
    await saved(a)
    let room = noRoomForMoves(me)
    const x = await signMove(c, 'x')
    await saved(c)
    room()
    const sentOne = await signMove(a, 'y')
    await saved(a)
    goLive(a)
    await vi.waitFor(() => expect(a.S().published[sentOne]).toBe('ok'))
    await saved(a)
    a.store.useCyberspace.setState({ live: false })
    const after = await signMove(a, 'y')
    await saved(a)
    expect(await rowIds()).toEqual([...base(), sentOne, after])
    const [w] = fromElsewhere(eventOf(a, sentOne), 1)
    room = noRoomForMoves(me)
    a.S().adoptChain([w])
    expect(a.S().chainConflict?.kind).toBe('branch')
    a.S().resolveBranchConflict('relay')
    await saved(a)
    room()
    expect(await rowIds()).toEqual([...base(), sentOne, after])
    relays.answer = null
    await signMove(c, 'x').catch(() => null)
    await saved(c)
    expect((await rowIds()).slice(0, 7)).toEqual([...base(), sentOne])
    expect(c.rows.whatWentOut(me.pk)(sentOne)).toBe('confirmed')
    const d = await openTab()
    await saved(d)
    expect(d.S().events.map((e) => e.id)).toEqual([...base(), sentOne, w.id])
    expect(d.rows.whatWentOut(me.pk)(sentOne)).toBe('confirmed')
    expect(markedAside().sort()).toEqual([x, after].sort())
    expect(d.S().chainConflict).toBeNull()
  })

  it('no move a relay has is ever set aside, and none after it is cut off by a mark left behind', async () => {
    const a = await openTab()
    saveAnAnswer(a)
    await saved(a)
    const b = await openTab()
    let room = noRoomForMoves(me)
    const x = [await signMove(b, 'x'), await signMove(b, 'x')]
    await saved(b)
    const [r] = fromElsewhere(me.chain[5], 1)
    a.S().adoptChain([r])
    await saved(a)
    room()
    const c = await openTab()
    // The relays have it, and nothing of this device's own went out.
    expect(c.S().prevEventId).toBe(r.id)
    expect(markedAside()).not.toContain(r.id)
    c.S().adoptChain([r])
    if (c.S().chainConflict) c.S().resolveBranchConflict('relay')
    await saved(c)
    const d = await openTab()
    const more = [await signMove(d, 'y'), await signMove(d, 'y')]
    await saved(d)
    room = noRoomForMoves(me)
    more.push(await signMove(d, 'y'))
    await saved(d)
    room()
    const f = await openTab()
    await saved(f)
    expect(f.S().events.map((e) => e.id)).toEqual([...base(), r.id, ...more])
    expect(await rowIds()).toEqual([...base(), r.id, ...more])
    expect((await asideIds(f)).sort()).toEqual([...x].sort())
  })

  it.each([['the relays bring it', false], ['the player keeps the version it is in', true]])('a mark goes at once when %s', async (_, choose) => {
    const a = await openTab()
    saveAnAnswer(a)
    await saved(a)
    const [r] = fromElsewhere(me.chain[5], 1)
    localStorage.setItem(`onosendai:chain-unsaved:${me.pk}:aside.${r.id}`, '1')
    if (choose) await signMove(a, 'x')
    a.S().adoptChain([r])
    if (choose) a.S().resolveBranchConflict('relay')
    expect(markedAside()).not.toContain(r.id)
    expect(a.S().prevEventId).toBe(r.id)
    await saved(a)
    expect(await rowIds()).toEqual([...base(), r.id])
  })
})

describe('another tab saved first, up to a move before one a relay has', () => {
  it('that move stays on the chain, in the tab and at a load the relays do not answer; the unsent one after it is set aside', async () => {
    const b = await openTab()
    saveAnAnswer(b)
    await b.rows.chainRowsSettled()
    const room = noRoomForMoves()
    goLive(b)
    const first = await signMove(b)
    await vi.waitFor(() => expect(b.S().published[first]).toBe('ok'))
    // It has the first move from its record, and hears nothing of the next.
    const c = await openTab()
    await c.rows.chainRowsSettled()
    const second = await signMove(b)
    await vi.waitFor(() => expect(b.S().published[second]).toBe('ok'))
    b.store.useCyberspace.setState({ live: false })
    const unsent = await signMove(b)
    await b.rows.chainRowsSettled()
    room()
    saveAnAnswer(c)
    await c.rows.chainRowsSettled()
    expect(await rowIds()).toEqual([...base(), first])
    saveAnAnswer(b)
    await b.rows.chainRowsSettled()
    await vi.waitFor(() => expect(b.rows.takingBack(me.pk)).toBe(false))
    await tick(100)
    await b.rows.chainRowsSettled()
    expect(b.S().events.map((e) => e.id)).toEqual([...base(), first, second])
    expect(await rowIds()).toEqual([...base(), first, second])
    expect(markedAside()).not.toContain(second)
    relays.answer = null
    const next = await openTab()
    await next.rows.chainRowsSettled()
    expect(next.S().events.map((e) => e.id)).toEqual([...base(), first, second])
    expect(await asideIds(next)).toContain(unsent)
  })
})

describe('a respawn the database refused', () => {
  const kept = (at: number, state: 0 | 1 | 4): NostrEvent => { const e = finalizeEvent(spawnTemplate(me.pk, at), me.sk) as NostrEvent; spareRecord(me.pk, [e], state); return e }

  it('still ends the old chain at the next load, with nothing to say about it', async () => {
    const old = keptByAnother(me.chain[5], 1, 0)
    const spawn = kept(2_000, 0)
    const c = await openTab()
    await c.rows.chainRowsSettled()
    expect(c.S().genesisId).toBe(spawn.id)
    expect(await rowIds()).toEqual([spawn.id])
    expect(c.toast()).toBeNull()
    await vi.waitFor(() => expect(spareIds()).toEqual([]), SOON)
    expect(await asideIds(c)).toEqual(old)
  })

  it('but not one never sent, when the old chain has moved on since', async () => {
    kept(1_004, 0)
    const c = await openTab()
    expect(c.S().prevEventId).toBe(me.chain[5].id)
    expect(c.toast()).toMatchObject({ label: '1 MOVE SET ASIDE' })
  })

  it('and one a relay has does all the same, as it does for every reader', async () => {
    const spawn = kept(1_004, 4)
    const c = await openTab()
    expect(c.S().genesisId).toBe(spawn.id)
  })

  it('and one handed over with no OK: the relays say', async () => {
    const spawn = kept(1_004, 1)
    relays.answer = null
    const c = await openTab()
    expect(c.rows.askingRelays(me.pk)).toBe(true)
    expect(c.S().prevEventId).toBe(me.chain[5].id)
    relays.answer = [spareMoves(me.pk).find((e) => e.id === spawn.id)!]
    await vi.waitFor(() => expect(c.S().genesisId).toBe(spawn.id), { timeout: 6_000 })
  })
})

describe('moves a build kept that did not say whether they went out', () => {
  async function keptByOld(): Promise<{ x: NostrEvent; y: NostrEvent[]; room: () => void }> {
    const { a, b, x, y, room } = await twoLines(1, 2)
    const kept = { x: eventOf(a, x[0]), y: y.map((id) => eventOf(b, id)), room }
    for (let i = localStorage.length - 1; i >= 0; i--) if (localStorage.key(i)!.startsWith(oldKey(me.pk))) localStorage.removeItem(localStorage.key(i)!)
    localStorage.setItem(oldKey(me.pk), JSON.stringify([kept.x, ...kept.y]))
    return kept
  }

  it('no answer from the relays decides nothing: nothing signed, sent or set aside; then the one they hold goes on', async () => {
    const { x, y, room } = await keptByOld()
    room()
    relays.answer = null
    const c = await openTab()
    await c.rows.chainRowsSettled()
    expect(c.S().prevEventId).toBe(me.chain[5].id)
    expect(c.toast()).toMatchObject({ label: 'CHAIN HELD', sticky: true })
    await expect(c.S().signEvent(spawnTemplate(me.pk, 5_000))).rejects.toThrow(c.store.ASKING_RELAYS_MESSAGE)
    goLive(c)
    await tick(200)
    expect(sent).toEqual([])
    expect(await asideIds(c)).toEqual([])
    relays.answer = [x]
    await vi.waitFor(() => expect(c.S().prevEventId).toBe(x.id), SOON)
    await c.rows.chainRowsSettled()
    expect(await rowIds()).toEqual([...base(), x.id])
    await vi.waitFor(async () => expect(await asideIds(c)).toEqual(expect.arrayContaining(y.map((e) => e.id))), SOON)
    expect(c.toast()).toMatchObject({ label: '2 MOVES SET ASIDE' })
  })

  it('the relays have neither: the longest goes on', async () => {
    const { y, room } = await keptByOld()
    room()
    const c = await openTab()
    await vi.waitFor(() => expect(c.S().prevEventId).toBe(y[1].id), SOON)
  })
})

describe('two tabs with a move each from one place, both LIVE', () => {
  it.each([['the database refuses', false], ['the first is saved and answered', true]])('only the first to go out does; %s', async (_, saved) => {
    const { a, b, x, y, room } = await twoLines(1, 3)
    saveAnAnswer(a)
    saveAnAnswer(b)
    goLive(a)
    await vi.waitFor(() => expect(sent).toContain(x[0]), SOON)
    if (saved) {
      room()
      saveAnAnswer(a)
      await vi.waitFor(async () => expect(await rowIds()).toContain(x[0]), SOON)
    }
    goLive(b)
    await vi.waitFor(() => expect(b.S().prevEventId).toBe(x[0]), SOON)
    b.S().publishNow()
    await tick(300)
    for (const id of y) expect(sent).not.toContain(id)
    expect(b.S().actions()[0].fork).toBeUndefined()
    room()
    const c = await openTab()
    await c.rows.chainRowsSettled()
    expect(await rowIds()).toEqual([...base(), x[0]])
    await vi.waitFor(async () => expect((await asideIds(c)).sort()).toEqual([...y].sort()), SOON)
  })

  it('nor does the one in the rows, when one that is not in them went first', async () => {
    const { a, b, x, y, room } = await twoLines(2, 1)
    saveAnAnswer(b)
    goLive(b)
    await vi.waitFor(() => expect(sent).toContain(y[0]), SOON)
    room()
    saveAnAnswer(a)
    await vi.waitFor(async () => expect(await rowIds()).toEqual([...base(), ...x]), SOON)
    goLive(a)
    await vi.waitFor(() => expect(a.S().prevEventId).toBe(y[0]), SOON)
    await tick(300)
    for (const id of x) expect(sent).not.toContain(id)
    await a.rows.chainRowsSettled()
    expect(await rowIds()).toEqual([...base(), y[0]])
    await vi.waitFor(async () => expect((await asideIds(a)).sort()).toEqual([...x].sort()), SOON)
  })

  it('nor is the line in the rows written over by the answer to the one that went first, though that tab looks before it has noted it', async () => {
    const { a, b, x, y, room } = await twoLines(2, 1)
    saveAnAnswer(b)
    await b.rows.chainRowsSettled()
    room()
    saveAnAnswer(a)
    await vi.waitFor(async () => expect(await rowIds()).toEqual([...base(), ...x]), SOON)
    goLive(b)
    await vi.waitFor(() => expect(sent).toContain(y[0]), { ...SOON, interval: 5 })
    expect(b.S().published[y[0]]).not.toBe('ok')
    await signMove(b, 'y')
    await b.rows.chainRowsSettled()
    const c = await openTab()
    await c.rows.chainRowsSettled()
    const kept = [...await rowIds(), ...await asideIds(c)]
    expect(kept).toEqual(expect.arrayContaining(x))
  })
})

describe('and the note of the one that went first reaches the other tab late, as between two tabs of a browser', () => {
  /** Both tabs sign from one head on a full disk, and A sends first; B cannot read that yet. */
  async function firstWithLateNote(): Promise<{ a: Tab; b: Tab; x: string; y: string; seen: () => void }> {
    vi.stubGlobal('navigator', { locks: webLocks().tab().locks })
    const { a, b, x, y } = await twoLines(1, 1)
    saveAnAnswer(a)
    saveAnAnswer(b)
    goLive(a)
    await vi.waitFor(() => expect(sent).toContain(x[0]), SOON)
    hooks.late = (k, v) => k.startsWith(oldKey(me.pk)) && (k.includes(x[0]) || v.includes(`"id":"${x[0]}"`))
    return { a, b, x: x[0], y: y[0], seen: () => { hooks.late = null } }
  }

  it('the other waits for the note, and then goes on with that move', async () => {
    const { b, x, y, seen } = await firstWithLateNote()
    goLive(b)
    await tick(400)
    expect(sent).not.toContain(y)
    seen()
    await vi.waitFor(() => expect(b.S().prevEventId).toBe(x), SOON)
    await tick(300)
    expect(sent).not.toContain(y)
    expect(b.S().actions()[0].fork).toBeUndefined()
  })

  it('and when it never comes, nothing goes out before the relays are asked, which have that move', async () => {
    const { a, b, x, y } = await firstWithLateNote()
    const asked = relays.asked
    relays.answer = [eventOf(a, x)]
    goLive(b)
    await vi.waitFor(() => expect(b.S().chainConflict?.kind ?? b.S().prevEventId).toBeOneOf(['branch', x]), { timeout: 12_000 })
    expect(relays.asked).toBeGreaterThan(asked)
    expect(sent).not.toContain(y)
    expect(b.S().events.map((e) => e.id)).toContain(y)
  }, 20_000)

  it('a tab that is gone does not hold the other one back', async () => {
    const all = webLocks()
    const gone = all.tab()
    vi.stubGlobal('navigator', { locks: gone.locks })
    const { a, b, y } = await twoLines(1, 1)
    saveAnAnswer(b)
    const { claimPlace } = await import('../../lib/placeLock')
    expect(await claimPlace(eventOf(a, a.S().prevEventId))).toBe('ours')
    vi.stubGlobal('navigator', { locks: all.tab().locks })
    gone.close()
    goLive(b)
    await vi.waitFor(() => expect(sent).toContain(y[0]), SOON)
  })
})

describe('a tab that waited for its turn asks the relays again once it has it', () => {
  const answerWith = (get: () => unknown[] | null): void => {
    Object.defineProperty(relays, 'answer', { configurable: true, enumerable: true, get, set: () => {} })
    putBack.push(() => { Object.defineProperty(relays, 'answer', { configurable: true, enumerable: true, writable: true, value: [] }) })
  }
  const tryAgain = (t: Tab): void => { t.store.useCyberspace.setState((s) => ({ publishRequest: s.publishRequest + 1 })) }
  /** Minutes the clock is ahead of the real one. */
  function clock(): { ahead: number } {
    const c = { ahead: 0 }
    const real = Date.now.bind(Date)
    const spy = vi.spyOn(Date, 'now').mockImplementation(() => real() + c.ahead * 60_000)
    putBack.push(() => { spy.mockRestore() })
    return c
  }
  /** A sent its move, `arrived` or not; no note of it can be read, and B, which moved from the same place, was told to wait. */
  async function waiting(arrived: boolean): Promise<{ a: Tab; b: Tab; x: string; y: string; closeA: () => void }> {
    const all = webLocks()
    const first = all.tab()
    vi.stubGlobal('navigator', { locks: first.locks })
    const { a, b, x, y } = await twoLines(1, 1)
    saveAnAnswer(a)
    saveAnAnswer(b)
    relays.ok = arrived
    goLive(a)
    await vi.waitFor(() => expect(sent).toContain(x[0]), SOON)
    hooks.late = (k, v) => k.startsWith(oldKey(me.pk)) && (k.includes(x[0]) || v.includes(`"id":"${x[0]}"`))
    vi.stubGlobal('navigator', { locks: all.tab().locks })
    goLive(b)
    await tick(500)
    expect(sent).not.toContain(y[0])
    return { a, b, x: x[0], y: y[0], closeA: () => { a.store.useCyberspace.setState({ live: false }); first.close() } }
  }

  it('the first tab closes while the other waits, and the relays have its move', async () => {
    const { a, b, x, y, closeA } = await waiting(true)
    const move = eventOf(a, x)
    answerWith(() => [move])
    closeA()
    await vi.waitFor(() => expect(b.S().chainConflict?.kind ?? b.S().prevEventId).toBeOneOf(['branch', x]), SOON)
    await tick(500)
    expect(sent).not.toContain(y)
  }, 20_000)

  it('the first tab closes and no relay answers: nothing goes out until one does', async () => {
    const { b, y, closeA } = await waiting(false)
    relays.ok = true
    let answer: unknown[] | null = null
    answerWith(() => answer)
    closeA()
    await tick(1_500)
    expect(sent).not.toContain(y)
    answer = []
    tryAgain(b)
    await vi.waitFor(() => expect(sent).toContain(y), SOON)
  }, 20_000)

  it('both offline for seven minutes and back at the same moment: only the first one\'s move goes', async () => {
    const { a, b, x, y } = await waiting(false)
    const move = eventOf(a, x)
    let online = false
    answerWith(() => (!online ? null : sent.includes(x) ? [move] : []))
    await tick(2_200)
    tryAgain(b)
    await tick(100)
    const c = clock()
    c.ahead = 7
    sent.length = 0
    online = true
    relays.ok = true
    tryAgain(a)
    tryAgain(b)
    await vi.waitFor(() => expect(sent).toContain(x), SOON)
    await tick(2_500)
    tryAgain(b)
    await vi.waitFor(() => expect(b.S().chainConflict?.kind ?? b.S().prevEventId).toBeOneOf(['branch', x]), { timeout: 8_000 })
    expect(sent).not.toContain(y)
  }, 30_000)

  it('it takes over a stuck place only after six minutes of relays that answer', async () => {
    const { a, b, y } = await waiting(false)
    // A's send hangs in its tab: it tries nothing more.
    a.store.useCyberspace.setState({ live: false })
    relays.ok = true
    answerWith(() => [])
    const c = clock()
    const oneTry = async (): Promise<void> => { const n = relays.asked; await vi.waitFor(() => { tryAgain(b); expect(relays.asked).toBeGreaterThan(n) }, { timeout: 5_000, interval: 50 }); await tick(2_200) }
    await tick(2_200)
    await oneTry()
    // Asleep: a gap does not count.
    c.ahead += 10
    await oneTry()
    expect(sent).not.toContain(y)
    for (let i = 0; i < 3; i++) { c.ahead += 1.8; await oneTry() }
    expect(sent).not.toContain(y)
    c.ahead += 1.8
    await oneTry()
    expect(sent).toContain(y)
  }, 40_000)
})

describe('a full disk is not a fork: a chain is said to have forked only when two moves from one place may be out', () => {
  const FORKED = 'CHAIN MAY HAVE FORKED'
  /** A tab that was told to wait tries again some seconds later. */
  const LATER = { timeout: 12_000, interval: 50 }
  /** Both tabs signed from one head with no room to save. A sent `x`; B was told to wait and never sent `y`. No note of `x` can be read. */
  async function oneSent(): Promise<{ a: Tab; b: Tab; x: string; y: string; room: () => void }> {
    const all = webLocks()
    vi.stubGlobal('navigator', { locks: all.tab().locks })
    const { a, b, x, y, room } = await twoLines(1, 1)
    goLive(a)
    await vi.waitFor(() => expect(a.S().published[x[0]]).toBe('ok'), SOON)
    hooks.late = (k, v) => k.startsWith(oldKey(me.pk)) && (k.includes(x[0]) || v.includes(`"id":"${x[0]}"`))
    vi.stubGlobal('navigator', { locks: all.tab().locks })
    goLive(b)
    await tick(500)
    expect(sent).toContain(x[0])
    expect(sent).not.toContain(y[0])
    return { a, b, x: x[0], y: y[0], room }
  }
  const save = async (t: Tab): Promise<void> => { saveAnAnswer(t); await t.rows.chainRowsSettled(); await tick(100) }

  it('the move that waited loses to the one that went out: it is set aside, and the tab moves on', async () => {
    const { a, b, x, y, room } = await oneSent()
    room()
    await save(a)
    await save(b)
    await vi.waitFor(() => expect(b.S().prevEventId).toBe(x), SOON)
    expect(b.rows.chainHeld(me.pk)).toBe(false)
    expect(b.toast()?.label).not.toBe(FORKED)
    expect(await asideIds(b)).toContain(y)
    b.store.useCyberspace.setState({ proof: { ...b.S().proof, status: 'idle', message: null } })
    const next = await signMove(b)
    await vi.waitFor(() => expect(sent).toContain(next), LATER)
    expect(sent).not.toContain(y)
  }, 30_000)

  it('the move that waited is saved first: the one that went out goes on, in its tab and in the rows', async () => {
    const { a, b, x, y, room } = await oneSent()
    relays.answer = [eventOf(a, x)]
    room()
    // B is gone before it has asked the relays, and its move is in the rows.
    b.store.useCyberspace.setState({ live: false })
    await save(b)
    expect(await rowIds()).toContain(y)
    // A reads its own notes, whatever B could not.
    hooks.late = null
    await save(a)
    await vi.waitFor(async () => expect(await rowIds()).toEqual([...me.chain.map((e) => e.id), x]), SOON)
    expect(a.S().prevEventId).toBe(x)
    expect(a.rows.chainHeld(me.pk)).toBe(false)
    expect(a.toast()?.label).not.toBe(FORKED)
    expect(await asideIds(a)).toContain(y)
    const next = await signMove(a)
    await vi.waitFor(() => expect(sent).toContain(next), LATER)
    expect(sent).not.toContain(y)
  }, 30_000)

  it.each(['the first saves first', 'the second saves first'])('both went out: it is still shown (%s)', async (order) => {
    // No Web Locks and no note that can be read: nothing stops the second.
    const { a, b, x, y, room } = await twoLines(1, 1)
    goLive(a)
    await vi.waitFor(() => expect(sent).toContain(x[0]), SOON)
    hooks.late = (k, v) => k.startsWith(oldKey(me.pk)) && (k.includes(x[0]) || v.includes(`"id":"${x[0]}"`))
    goLive(b)
    await vi.waitFor(() => expect(sent).toContain(y[0]), SOON)
    relays.answer = [eventOf(a, x[0]), eventOf(b, y[0])]
    room()
    const [first, second] = order === 'the first saves first' ? [a, b] : [b, a]
    await save(first)
    await save(second)
    await vi.waitFor(() => expect(second.rows.chainHeld(me.pk) || second.S().actions()[0].fork !== undefined).toBe(true), SOON)
    const before = sent.length
    second.S().publishNow()
    await tick(300)
    expect(sent.length).toBe(before)
  }, 30_000)

  it.each([['never arrived', false], ['arrived after all', true]] as const)('a move handed over without an answer, that %s, against one the relays have', async (_, arrived) => {
    // No Web Locks and no note that can be read: nothing stops the second.
    const { a, b, x, y, room } = await twoLines(1, 1)
    saveAnAnswer(a)
    saveAnAnswer(b)
    relays.ok = false
    goLive(a)
    await vi.waitFor(() => expect(sent).toContain(x[0]), SOON)
    await tick(200)
    expect(a.S().published[x[0]]).not.toBe('ok')
    hooks.late = (k, v) => k.startsWith(oldKey(me.pk)) && (k.includes(x[0]) || v.includes(`"id":"${x[0]}"`))
    relays.ok = true
    goLive(b)
    await vi.waitFor(() => expect(b.S().published[y[0]]).toBe('ok'), SOON)
    relays.answer = arrived ? [eventOf(a, x[0]), eventOf(b, y[0])] : [eventOf(b, y[0])]
    // What A tried until the choice is made is all of it.
    a.store.useCyberspace.setState({ live: false })
    const tries = sent.filter((id) => id === x[0]).length
    room()
    await save(b)
    // A reads its own notes, whatever B could not.
    hooks.late = null
    await save(a)
    if (arrived) {
      await vi.waitFor(() => expect(a.rows.chainHeld(me.pk) || a.S().actions()[0].fork !== undefined).toBe(true), LATER)
      return
    }
    await vi.waitFor(() => expect(a.S().prevEventId).toBe(y[0]), LATER)
    expect(a.rows.chainHeld(me.pk)).toBe(false)
    expect(a.toast()?.label).not.toBe(FORKED)
    await vi.waitFor(async () => expect(await asideIds(a)).toContain(x[0]), SOON)
    a.store.useCyberspace.setState({ proof: { ...a.S().proof, status: 'idle', message: null } })
    goLive(a)
    const next = await signMove(a)
    await vi.waitFor(() => expect(sent).toContain(next), LATER)
    expect(sent.filter((id) => id === x[0])).toHaveLength(tries)
  }, 30_000)

  it.each([
    ['answered, against one that never went out', true, false],
    ['handed over and never arrived, against one the relays have', false, true],
    ['answered, against one the relays have too', true, true],
  ] as const)('no room for a note either: a move %s', async (_, arrived, other) => {
    // localStorage takes no new record from the first move on, and no Web Locks.
    hooks.beforeSet = (k) => { if (localStorage.getItem(k) === null) throw new DOMException('The quota has been exceeded.', 'QuotaExceededError') }
    const { a, b, x: [x], y: [y], room } = await twoLines(1, 1)
    saveAnAnswer(a)
    saveAnAnswer(b)
    relays.ok = arrived
    goLive(a)
    await vi.waitFor(() => expect(sent).toContain(x), SOON)
    await tick(200)
    a.store.useCyberspace.setState({ live: false })
    relays.ok = true
    if (other) {
      goLive(b)
      await vi.waitFor(() => expect(b.S().published[y]).toBe('ok'), SOON)
      b.store.useCyberspace.setState({ live: false })
    }
    relays.answer = [...(arrived ? [eventOf(a, x)] : []), ...(other ? [eventOf(b, y)] : [])]
    const nm = (i: string): string => i === x ? 'x' : i === y ? 'y' : me.chain.some((e) => e.id === i) ? 'b' : i.slice(0, 4)
    const see = async (w: string): Promise<string> => w + JSON.stringify({ rows: (await rowIds()).map(nm).join(''), A: a.S().events.map((e) => nm(e.id)).join(''), B: b.S().events.map((e) => nm(e.id)).join(''), askA: a.rows.askingRelays(me.pk), askB: b.rows.askingRelays(me.pk), asideA: (await asideIds(a)).map(nm), spare: spareIds().map(nm), ta: a.toast()?.label, tb: b.toast()?.label, mb: b.S().proof.message, asked: relays.asked, cA: a.S().chainConflict?.kind })
    const said = [await see('before ')]
    room()
    saveAnAnswer(b); await b.rows.chainRowsSettled(); said.push(await see('b settled ')); await tick(100); said.push(await see('b +100 '))
    await save(a); said.push(await see('a saved ')); await tick(2500); said.push(await see('end '))
    if (!other) throw new Error(said.join(' || '))
    if (arrived && other) {
      await vi.waitFor(() => expect(a.rows.chainHeld(me.pk) || a.S().actions()[0].fork !== undefined).toBe(true), LATER)
      return
    }
    const [goes, aside] = arrived ? [x, y] : [y, x]
    // Neither is lost: one goes on, in the rows too, and the other is set aside.
    await vi.waitFor(async () => expect(await asideIds(a)).toContain(aside), SOON)
    await vi.waitFor(async () => expect((await rowIds()).at(-1)).toBe(goes), SOON)
    expect(a.S().prevEventId).toBe(goes)
    expect(a.S().chainConflict).toBeNull()
    expect(a.rows.chainHeld(me.pk)).toBe(false)
    expect(a.toast()?.label).not.toBe(FORKED)
  }, 30_000)

  it('one tab alone never says so, with room, without, and with room again', async () => {
    vi.stubGlobal('navigator', { locks: webLocks().tab().locks })
    const a = await openTab()
    const room = noRoomForMoves(me)
    goLive(a)
    const moves: string[] = []
    for (let i = 0; i < 3; i++) moves.push(await signMove(a, i % 2 ? 'y' : 'x'))
    await a.rows.chainRowsSettled()
    await vi.waitFor(() => expect(sent).toEqual(expect.arrayContaining(moves)), SOON)
    room()
    await save(a)
    moves.push(await signMove(a))
    await a.rows.chainRowsSettled()
    expect(a.rows.chainHeld(me.pk)).toBe(false)
    expect(a.toast()?.label).not.toBe(FORKED)
    expect(await rowIds()).toEqual([...me.chain.map((e) => e.id), ...moves])
  }, 30_000)
})

describe('a line that was set aside is never sent', () => {
  /** `b` still has its line in hand, unsent, when another tab's load sets it aside. */
  async function setAsideUnderIt(): Promise<{ b: Tab; c: Tab; x: string[]; y: string[]; room: () => void }> {
    const { b, x, y, room } = await twoLines(2, 1)
    const c = await openTab()
    expect(c.S().prevEventId).toBe(x[1])
    return { b, c, x, y, room }
  }

  it('by the tab that has it in hand, LIVE and asked to publish: it takes the move back', async () => {
    const { b, y } = await setAsideUnderIt()
    goLive(b)
    await vi.waitFor(() => expect(b.S().events.map((e) => e.id)).not.toContain(y[0]), SOON)
    b.S().publishNow()
    await tick(300)
    expect(sent).not.toContain(y[0])
  })

  it('nor is another move signed onto it', async () => {
    const { b, y } = await setAsideUnderIt()
    await signMove(b, 'y')
    await vi.waitFor(() => expect(b.S().events.map((e) => e.id)).not.toContain(y[0]), SOON)
    expect(spareMoves(me.pk).filter((e) => e.tags.some((t) => t[1] === y[0]))).toEqual([])
  })

  it('nor saved by it over the line that goes on, when the disk has room again', async () => {
    const { b, c, x, y, room } = await setAsideUnderIt()
    room()
    const s = b.S()
    b.rows.saveRows(me.pk, { events: s.events, isPublished: () => false, nip01Of: () => 1, held: false, stats: {}, savedAt: Date.now() })
    await b.rows.chainRowsSettled()
    saveAnAnswer(c)
    await c.rows.chainRowsSettled()
    expect(await rowIds()).toEqual([...base(), ...x])
    expect(b.S().events.map((e) => e.id)).not.toContain(y[0])
  })

  it('nor on any start after, though its own tab made it the longest since', async () => {
    const { b, y, x } = await setAsideUnderIt()
    const more = keptByAnother(eventOf(b, y[0]), 3, 0)
    for (let load = 0; load < 3; load++) {
      const d = await openTab()
      expect(d.S().events.map((e) => e.id)).not.toContain(y[0])
      goLive(d)
      await vi.waitFor(() => expect(sent).toContain(x[1]), SOON)
      d.store.useCyberspace.setState({ live: false })
    }
    for (const id of [...y, ...more]) expect(sent).not.toContain(id)
  })

  it('nor from the list of what the canonical relay lacks', async () => {
    const { c, y } = await setAsideUnderIt()
    const move = spareMoves(me.pk).find((e) => e.id === y[0]) ?? (await c.rows.rowsSetAside(me.pk)).flatMap((p) => p.events).find((e) => e.id === y[0])!
    localStorage.setItem(`onosendai:canonical-pending:${me.pk}`, JSON.stringify({ [y[0]]: [1, 1] }))
    const d = await openTab()
    goLive(d)
    d.store.useCyberspace.setState({ events: [...d.S().events, move], published: { ...d.S().published, [y[0]]: 'ok' } })
    d.publisher.requeueForCanonical([move])
    await d.publisher.reconcileCanonical()
    await d.publisher.reconcileCanonical()
    await tick(300)
    expect(sent).not.toContain(y[0])
  })

  it('with localStorage full: its own record says so', async () => {
    const { b, y } = await twoLines(2, 1)
    let writing = 0
    hooks.beforeSet = (key) => { if (localStorage.getItem(key) === null) { writing++; throw new DOMException('The quota has been exceeded.', 'QuotaExceededError') } }
    const parted = IDBObjectStore.prototype as unknown as { put: (...x: unknown[]) => unknown }
    const real = parted.put
    parted.put = function (this: IDBObjectStore, ...args: unknown[]) {
      if (this.name === 'parted') throw new DOMException('The quota has been exceeded.', 'QuotaExceededError')
      return real.apply(this, args)
    }
    putBack.push(() => { parted.put = real })
    await openTab()
    expect(writing).toBeGreaterThan(0)
    goLive(b)
    await tick(400)
    expect(sent).not.toContain(y[0])
  })

  it('but one a relay turns out to have is not aside any more', async () => {
    const { c, y } = await setAsideUnderIt()
    const { isAside, confirmMoves } = await import('../../lib/spareKey')
    expect(isAside(me.pk, y[0])).toBe(true)
    confirmMoves(me.pk, [{ id: y[0] } as NostrEvent])
    expect(isAside(me.pk, y[0])).toBe(false)
    expect(c.S().forkNotice).toBeNull()
  })
})

describe('REV93', () => {
  const out = async (name: string, o: unknown): Promise<void> => { throw new Error(`REV ${name} ${JSON.stringify(o)}`) }
  const save = async (t: Tab): Promise<void> => { saveAnAnswer(t); await t.rows.chainRowsSettled(); await tick(150) }
  const toasts = (): string[] => (console.warn as unknown as { mock: { calls: unknown[][] } }).mock.calls.map((c) => String(c[0]).slice(0, 130)).filter((s) => /fork|set aside|cannot tell|same place/.test(s))
  const state = async (t: Tab, x: string, y: string): Promise<unknown> => { const n = (id: string): string => (id === x ? 'x' : id === y ? 'y' : id === me.chain[5].id ? 'base' : id.slice(0, 6)); return { head: n(t.S().prevEventId), held: t.rows.chainHeld(me.pk), asking: t.rows.askingRelays(me.pk), fork: t.S().actions()[0]?.fork !== undefined, conflict: t.S().chainConflict?.kind ?? null, toast: t.toast()?.label ?? null, rows: (await rowIds()).slice(6).map(n), sent: sent.map(n), aside: (await asideIds(t)).map(n) } }


  // LATE: x's note stays unreadable, to its own tab too. FULL: localStorage takes no new record from the first move on. FULL AFTER: only once x has its record.
  for (const mode of ['late', 'full', 'full after', 'control'] as const) for (const [what, xok, yout] of [['x answered, y waits', true, false], ['x unanswered and never arrived, y out', false, true], ['x answered, y out too', true, true]] as const) it(`U ${mode}: ${what}`, async () => {
    let X!: NostrEvent, Y!: NostrEvent
    const full = (): void => { hooks.beforeSet = (k) => { if (localStorage.getItem(k) === null) throw new DOMException('The quota has been exceeded.', 'QuotaExceededError') } }
    if (mode === 'full') full()
    const { a, b, x: [x], y: [y], room } = await twoLines(1, 1)
    X = eventOf(a, x); Y = eventOf(b, y)
    if (mode === 'full after') full()
    saveAnAnswer(a); saveAnAnswer(b)
    relays.ok = xok
    goLive(a)
    await vi.waitFor(() => expect(sent).toContain(x), SOON)
    await tick(400)
    a.store.useCyberspace.setState({ live: false })
    hooks.late = (k, v) => k.startsWith(oldKey(me.pk)) && (k.includes(x) || v.includes(`"id":"${x}"`))
    relays.ok = true
    if (yout) { goLive(b); await vi.waitFor(() => expect(b.S().published[y]).toBe('ok'), SOON); b.store.useCyberspace.setState({ live: false }) }
    relays.answer = [...(xok ? [X] : []), ...(yout ? [Y] : [])]
    room()
    await save(b)
    if (mode !== 'late') hooks.late = null
    const spareBefore = Object.keys(spareIds()).length
    await save(a)
    await tick(2_500)
    const now = await state(a, x, y)
    const inSpare = spareIds().map((id) => (id === x ? 'x' : id === y ? 'y' : '?'))
    const toast = a.toast()
    hooks.late = null; hooks.beforeSet = null
    const c = await openTab()
    await c.rows.chainRowsSettled(); await tick(1_500)
    await out(`U ${mode} | ${what}`, { spareBefore, now, meta: toast?.meta, inSpare, reload: await state(c, x, y) })
  }, 40_000)
})
