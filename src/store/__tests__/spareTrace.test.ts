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

const sent = vi.hoisted(() => [] as string[])
/** What the relays answer a look with (null: nobody answered), what they say to a move, and to the canonical relay's second send. */
const relays = vi.hoisted(() => ({ answer: [] as unknown[] | null, asked: 0, ok: true }))
/** A test's hands on localStorage: `beforeSet` runs as a write of the spare key begins, and may refuse it. */
const hooks = vi.hoisted(() => ({ beforeSet: null as ((key: string) => void) | null }))
vi.hoisted(() => {
  const m = new Map<string, string>()
  ;(globalThis as { localStorage?: Storage }).localStorage = {
    get length() { return m.size },
    clear: () => m.clear(),
    getItem: (k: string) => m.get(k) ?? null,
    key: (i: number) => [...m.keys()][i] ?? null,
    removeItem: (k: string) => { m.delete(k) },
    setItem: (k: string, v: string) => { if (k.startsWith('onosendai:chain-unsaved:')) hooks.beforeSet?.(k); m.set(k, String(v)) },
  }
})
const world = vi.hoisted(() => ({ rnd: () => 0, held: new Map<string, unknown>(), handed: new Map<string, unknown>(), up: true, bad: [] as string[], ops: [] as string[], pk: '',
  take(e: unknown) { const id = (e as { id: string }).id; if (localStorage.getItem(`onosendai:chain-unsaved:${world.pk}:aside.${id}`) !== null) world.bad.push(`SENT ASIDE ${id.slice(0, 6)}: ${world.ops.join(' ')}`); world.ops.push(`>${id.slice(0, 4)}${world.up ? '' : '?'}`); world.handed.set(id, e); const r = world.rnd(); if (world.up || r < 0.4) world.held.set(id, e); return Promise.resolve(world.up ? { ok: true as const } : { ok: false as const, reason: 'no answer' }) },
  look() { return world.up ? [...world.held.values()] : null },
}))
vi.mock('../../lib/workers', async (importOriginal) => ({ ...(await importOriginal<typeof import('../../lib/workers')>()), postProof: vi.fn(), cancelProof: vi.fn() }))
vi.mock('../../lib/chains', async (importOriginal) => ({ ...(await importOriginal<typeof import('../../lib/chains')>()), fetchChainEvents: vi.fn(async () => []), confirmChainEvents: vi.fn(async () => { return world.look() }) }))
vi.mock('../../lib/relay', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../lib/relay')>()),
  publish: (e: { id: string }) => { return world.take(e) },
  countRelay: async () => 0,
  askRelay: async () => ({ outcome: 'answered', events: [] }),
  publishOnceTo: (_: string, e: { id: string }) => world.take(e),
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

/** This tab goes LIVE and is asked to send what waits. */
function goLive(tab: Tab): void {
  tab.publisher.startPublisher()
  tab.store.useCyberspace.setState({ live: true })
  tab.S().publishNow()
}
const eventOf = (tab: Tab, id: string): NostrEvent => tab.S().events.find((e) => e.id === id)!
/** `n` moves one after another from `prev`, each its own record, as a page that is gone left them. */
function keptByAnother(prev: NostrEvent, n: number, state: 0 | 1 | 2 | 3): string[] {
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


import { appendFileSync } from 'node:fs'

describe('trace', () => {
  it('the held tab', async () => {
    const L: string[] = []
    world.pk = me.pk; for (const e of me.chain) world.held.set(e.id, e)
    const n = (id?: string): string => (id ? id.slice(0, 4) : '-')
    const state = async (w: string, ...ts: Tab[]): Promise<void> => { L.push(`${w}: rows ${(await rowIds()).slice(6).map(n)} spare ${spareIds().map(n)} keys ${Array.from({ length: localStorage.length }, (_, i) => localStorage.key(i)!).filter((k) => k.includes('unsaved')).map((k) => `${k.split(':').at(-1)!.slice(-12)}=${localStorage.getItem(k)!.slice(0, 9)}`)} | ${ts.map((t) => `${t.S().events.slice(6).map((e) => `${n(e.id)}/${t.S().published[e.id]}`)} back ${t.rows.takingBack(me.pk)} held ${t.rows.chainHeld(me.pk)} ask ${t.rows.askingRelays(me.pk)} c ${t.S().chainConflict?.kind} toast ${t.toast()?.label}`).join(' || ')} sent ${[...world.handed.keys()].map(n)}`) }
    const a = await openTab(); saveAnAnswer(a); await a.rows.chainRowsSettled()
    const b = await openTab()
    for (const t of [a, b]) t.publisher.startPublisher()
    const room = noRoomForMoves(me)
    for (let i = 0; i < 3; i++) await signMove(a, 'x')
    await signMove(b, 'y'); await a.rows.chainRowsSettled(); await b.rows.chainRowsSettled()
    await state('start', a, b)
    room(); a.rows.flushRowsToTail()
    const w = a.S(); a.rows.saveRows(me.pk, { events: w.events, isPublished: () => false, nip01Of: () => 1, held: false, stats: {}, savedAt: 5 }); await a.rows.chainRowsSettled()
    a.store.useCyberspace.setState({ live: false })
    await state('a saved', a, b)
    b.store.useCyberspace.setState({ live: true }); b.S().publishNow(); await tick(400); await b.rows.chainRowsSettled()
    await state('b live', a, b)
    b.store.useCyberspace.setState({ live: false })
    await signMove(b, 'y').catch((e: Error) => L.push(e.message)); await tick(100)
    await state('b moved', a, b)
    const c = await openTab(); await tick(300); await c.rows.chainRowsSettled(); await state('c open', b, c)
    const d = await openTab(); await tick(300); await d.rows.chainRowsSettled(); await state('d open', b, c, d)
    await signMove(d, 'x').catch((e: Error) => L.push(e.message)); await d.rows.chainRowsSettled(); await tick(100); await state('d moved', b, c, d)
    const y = await openTab(); await tick(200); await state('y', y); L.push(`aside ${(await asideIds(y)).map(n)}`)
    throw new Error('\n' + L.join('\n'))
  }, 60_000)
})
