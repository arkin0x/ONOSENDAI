/**
 * paidWhileAsking.test.ts - a paid HOSAKA hop or ride while the relays are asked which of two tabs' moves went out.
 *
 * Until they answer, the other tab's line is in hand, so the job's head is not the head you stand at. That says nothing
 * yet: the record stays and nothing is signed, whatever comes first (the job's end, RESUME, a respawn, a reload), and
 * their answer decides. Your line goes on: RESUME signs what was paid for. The other does: it goes, and it is said.
 *
 * Two tabs are two imports of the store over one localStorage and one IndexedDB, as in spareKeyTabs.test.ts. HOSAKA and
 * the relays are stand-ins: nothing reaches the network.
 */

import { provedHop } from '../fixtures/provedHop'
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
const hosaka = vi.hoisted(() => ({
  apiUrl: 'http://fake', limits: vi.fn(async () => null), provider: vi.fn(async () => null), quote: vi.fn(), rideQuote: vi.fn(), submitHop: vi.fn(), submitSidestep: vi.fn(), submitRide: vi.fn(),
  getJob: vi.fn(), startJob: vi.fn(), claimDeposit: vi.fn(), balance: vi.fn(async () => ({ balance_msats: 0 })), deposit: vi.fn(), waitForDeposit: vi.fn(), waitForJob: vi.fn(),
}))
vi.mock('../../lib/hosaka', async (importOriginal) => ({ ...(await importOriginal<typeof import('../../lib/hosaka')>()), createHosaka: () => hosaka }))
// The ride's own proof is lib/cloudRide.ts's business, and where it may leave from lib/hyperspace/ride.ts's: here the head stands on the line.
vi.mock('../../lib/cloudRide', async (importOriginal) => ({ ...(await importOriginal<typeof import('../../lib/cloudRide')>()), checkCloudRide: vi.fn(async () => ({ failed: [], disagreesAt: null })) }))
vi.mock('../../lib/hyperspace/ride', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../lib/hyperspace/ride')>()),
  lineStateOf: (chain: Array<{ id: string }>) => (chain.length === 0 ? null : { previousId: chain[chain.length - 1].id, fromHeight: 100, coordHex: 'ab'.repeat(32) }),
}))
vi.mock('../../lib/workers', async (importOriginal) => ({ ...(await importOriginal<typeof import('../../lib/workers')>()), postProof: vi.fn(), cancelProof: vi.fn() }))
vi.mock('../../lib/chains', async (importOriginal) => ({ ...(await importOriginal<typeof import('../../lib/chains')>()), fetchChainEvents: vi.fn(async () => []), confirmChainEvents: vi.fn(async () => { relays.asked++; return relays.answer }) }))
vi.mock('../../lib/relay', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../lib/relay')>()),
  ...(await import('../../test/offlineRelay')).offlineRelay,
  publish: (e: { id: string }) => { sent.push(e.id); return Promise.resolve(relays.ok ? { ok: true as const } : { ok: false as const, reason: 'no answer' }) },
  countRelay: async () => 0,
  askRelay: async () => ({ outcome: 'answered', events: [] }),
  publishOnceTo: (_: string, e: { id: string }) => { sent.push(e.id); return Promise.resolve({ ok: true as const }) },
  publishMany: (urls: string[]) => Promise.resolve({ ok: true as const, accepted: urls }),
}))

import { finalizeEvent, generateSecretKey, getPublicKey } from 'nostr-tools/pure'
import { nip19 } from 'nostr-tools'
import { bytesToHex, computeHopProofV2, coordToXyz, deriveRegionKeys, hexToCoord } from 'cyberspace-core'
import type { PendingCloudJob } from '../../lib/cloud'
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
  paid: typeof import('../paidRide')
  toasts: typeof import('../useToast')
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
  const toasts = await import('../useToast')
  const { useToast } = toasts
  const paid = await import('../paidRide')
  const publisher = await import('../../lib/publisher')
  const tab = { paid, toasts, store, rows, publisher, S: store.useCyberspace.getState, toast: () => useToast.getState().toast }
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
vi.setConfig({ testTimeout: 30_000 })

function goLive(tab: Tab): void {
  tab.publisher.startPublisher()
  tab.store.useCyberspace.setState({ live: true })
  tab.S().publishNow()
}
const eventOf = (tab: Tab, id: string): NostrEvent => tab.S().events.find((e) => e.id === id)!
const LATER = { timeout: 15_000, interval: 20 }

type Kind = 'hop' | 'ride'
interface Scene {
  /** The tab that paid, standing at `x`, which a relay was handed and gave no answer to. */
  c: Tab
  x: NostrEvent
  /** The other tab's move from the same place. */
  y: NostrEvent
  /** And its next one, on the line in hand meanwhile. */
  after: string
  /** HOSAKA finishes the job. */
  done: () => void
  /** The record on this device. */
  record: () => PendingCloudJob | null
}

/** The paid job, bought from `x` and still computing, and the same finished. */
async function jobFrom(kind: Kind, tab: Tab, x: NostrEvent): Promise<{ record: PendingCloudJob; finished: unknown }> {
  const { wirePosition } = await import('../../lib/cloud')
  const at = tab.S().position
  const to = { ...at, x: at.x ^ (1n << 12n) }
  const plane = tab.S().headPlane
  const { events, published } = tab.S()
  const { boughtAt } = await import('../../lib/paidHead')
  const record: PendingCloudJob = {
    boughtAt: boughtAt(events, x.id, (id) => published[id] === 'ok'),
    version: 1, jobId: 'job-paid', pollToken: 'tok', action: kind, pubkey: me.pk, from: wirePosition(at), to: wirePosition(to), plane,
    prevEventId: x.id, costMsats: 21_000, createdAt: Date.now(), stage: 'computing', deposit: null,
    ...(kind === 'ride' ? { ride: { fromHeight: 100, toHeight: 105, toCoordHex: positionHex(to, plane) } } : {}),
  }
  if (kind === 'ride') return { record, finished: { id: 'job-paid', status: 'completed', cost_msats: 21_000, result: { root: 'ab'.repeat(32), mp: '00', mn: '0'.repeat(16) }, error: null } }
  const p = computeHopProofV2(at.x, at.y, at.z, to.x, to.y, to.z, plane, x.id)
  const keys = deriveRegionKeys(p.regionN)
  const result = { seal: p.tags.proof, mn: p.tags.mn, mp: p.tags.mp, K: p.terrainK, region_n: { public_proof: keys.lookupIdHex, secret_key: bytesToHex(keys.locationDecryptionKey) }, max_height: 13, compute_msats: 21_000 }
  return { record, finished: { id: 'job-paid', status: 'completed', cost_msats: 21_000, result, error: null } }
}

/** C stands at x and has paid for a hop or a ride from there. Another tab has saved y from the same place. No relay answers. */
async function paidAtX(kind: Kind, buy?: (c: Tab, x: NostrEvent) => Promise<void>): Promise<Scene> {
  const cloud = await import('../../lib/cloud')
  const c = await openTab()
  saveAnAnswer(c)
  await c.rows.chainRowsSettled()
  const a = await openTab()
  await a.rows.chainRowsSettled()
  let room = noRoomForMoves(me)
  hooks.beforeSet = (k) => { if (!k.includes(':aside.') && !k.includes(':sent.')) throw new DOMException('The quota has been exceeded.', 'QuotaExceededError') }
  const x = await signMove(c, 'x')
  await c.rows.chainRowsSettled()
  relays.ok = false
  goLive(c)
  await vi.waitFor(() => expect(c.S().published[x]).toBe('failed'), SOON)
  c.store.useCyberspace.setState({ live: false })
  const xEvent = eventOf(c, x)
  // Paid for, from x: it is followed in this tab.
  const { record, finished } = await jobFrom(kind, c, xEvent)
  let done = (): void => {}
  const ended = new Promise((resolve) => { done = () => resolve(finished) })
  hosaka.waitForJob.mockReset().mockImplementation(() => ended)
  hosaka.getJob.mockReset().mockImplementation(() => ended)
  if (buy) await buy(c, xEvent)
  else {
    cloud.saveCloudJob(record)
    void c.S().resumeCloudJob()
    await vi.waitFor(() => expect(c.S().cloud.status).toBe('computing'), SOON)
  }
  room()
  hooks.beforeSet = null
  const y = await signMove(a, 'y')
  const after = await signMove(a, 'y')
  await a.rows.chainRowsSettled()
  localStorage.setItem(`${oldKey(me.pk)}:sent.${y}`, me.chain[5].id)
  a.rows.markAside(me.pk, [eventOf(a, after)], true)
  room = noRoomForMoves(me)
  putBack.push(() => room())
  relays.answer = null
  relays.ok = true
  sent.length = 0
  return { c, x: xEvent, y: eventOf(a, y), after, done, record: () => cloud.loadCloudJob(me.pk) }
}
const makeRoom = (): void => { while (putBack.length > 0) putBack.pop()!() }
const asking = (s: Scene): Promise<void> => vi.waitFor(() => expect(s.c.rows.askingRelays(me.pk)).toBe(true), SOON)
const settled = (s: Scene): Promise<void> => vi.waitFor(() => expect(['idle', 'error']).toContain(s.c.S().cloud.status), LATER)
/** Everything the panels would say: once the relays have answered, none of it says that moves still wait for them. */
const said = (s: Scene): string => { const { proof, plan, cloud } = s.c.S(); return JSON.stringify([proof.message, plan?.message ?? null, cloud.message, cloud.rideError]) }
const WAITS = /Moves wait until the relays say|The chain is being read again/
/** What this tab signed since: on x or on y. */
const signedOn = (s: Scene): NostrEvent[] => s.c.S().events.filter((e) => e.id !== s.after && e.tags.some((t) => t[0] === 'e' && t[3] === 'previous' && (t[1] === s.x.id || t[1] === s.y.id)))

/** Asked, and the job is over: kept, unsigned, in `how` it came about. */
async function askedAndOver(kind: Kind, how: string): Promise<Scene> {
  const s = await paidAtX(kind)
  if (how === 'asked before it ends') { void s.c.S().confirmHeadNow(); await asking(s) }
  s.done()
  await asking(s)
  await settled(s)
  return s
}

for (const kind of ['hop', 'ride'] as const) {
  describe(`a paid ${kind} while the relays are asked which move went out`, () => {
    for (const how of ['its own end asks', 'asked before it ends']) {
      it(`${how}: it is kept, and nothing is signed`, async () => {
        const s = await askedAndOver(kind, how)
        // The other line is in hand: what this is about.
        expect(s.c.S().prevEventId).not.toBe(s.x.id)
        expect(s.record()?.jobId).toBe('job-paid')
        expect(s.c.S().cloud.job?.jobId).toBe('job-paid')
        expect(signedOn(s)).toEqual([])
        expect(s.c.S().cloud.message).not.toMatch(/discarded|dropped/)
        expect(said(s)).toMatch(WAITS)
      })

      it(`${how}: they have the move it was paid from, so it is still there to go on with`, async () => {
        const s = await askedAndOver(kind, how)
        makeRoom()
        relays.answer = [s.x]
        await vi.waitFor(() => expect(s.c.rows.askingRelays(me.pk)).toBe(false), LATER)
        await vi.waitFor(() => expect(s.c.S().prevEventId).toBe(s.x.id), SOON)
        await tick(200)
        expect(s.record()?.jobId).toBe('job-paid')
        expect(signedOn(s)).toEqual([])
        expect(said(s)).not.toMatch(WAITS)
        expect(s.c.S().cloud.message).toMatch(/is kept/)
        await s.c.S().resumeCloudJob(true)
        await vi.waitFor(() => expect(signedOn(s)).toHaveLength(1), LATER)
        expect(signedOn(s)[0].tags.some((t) => t[0] === 'e' && t[1] === s.x.id && t[3] === 'previous')).toBe(true)
        expect(s.record()).toBeNull()
        expect(hosaka.submitHop.mock.calls.length + hosaka.submitRide.mock.calls.length + hosaka.startJob.mock.calls.length).toBe(0)
      })

      it(`${how}: they have the other move, so it goes, and it is said`, async () => {
        const s = await askedAndOver(kind, how)
        makeRoom()
        relays.answer = [s.y]
        await vi.waitFor(() => expect(s.c.rows.askingRelays(me.pk)).toBe(false), LATER)
        await vi.waitFor(() => expect(s.record()).toBeNull(), SOON)
        expect(said(s)).not.toMatch(WAITS)
        expect(s.c.S().events.map((e) => e.id)).toContain(s.y.id)
        expect(signedOn(s).every((e) => e.pubkey === me.pk && !e.tags.some((t) => t[1] === s.x.id))).toBe(true)
        expect(s.c.toasts.useToast.getState().failure?.meta).toMatch(/^Your chain moved first\./)
      })
    }

    it('no relay ever answers: it stays, RESUME signs nothing and says it is kept, and so it is after a reload', async () => {
      const s = await askedAndOver(kind, 'its own end asks')
      const tries = relays.asked
      await vi.waitFor(() => expect(relays.asked).toBeGreaterThan(tries + 1), LATER)
      expect(s.record()?.jobId).toBe('job-paid')
      await s.c.S().resumeCloudJob(true)
      await settled(s)
      expect(s.record()?.jobId).toBe('job-paid')
      expect(s.c.toasts.useToast.getState().failure?.meta).toMatch(/It is paid for and kept\.$/)
      const d = await openTab()
      await d.S().resumeCloudJob()
      await tick(300)
      expect(d.rows.askingRelays(me.pk)).toBe(true)
      expect(s.record()?.jobId).toBe('job-paid')
      expect(signedOn(s)).toEqual([])
      expect(sent).toEqual([])
    })

    it('a respawn meanwhile is refused before anything is given up', async () => {
      const s = await askedAndOver(kind, 'its own end asks')
      await expect(s.c.S().respawn()).rejects.toThrow()
      expect(s.record()?.jobId).toBe('job-paid')
      expect(s.c.S().events[0].id).toBe(me.chain[0].id)
    })
  })
}

describe('a ride ordered, let go before HOSAKA answered, and taken up again with RESUME', () => {
  it('charged after all while the relays are asked: it is kept, and nobody says HOSAKA did not finish it', async () => {
    let answer = (_: unknown): void => {}
    const s = await paidAtX('ride', async (c, x) => {
      hosaka.submitRide.mockReset().mockImplementation((_p: string, _f: number, _t: number, _s: AbortSignal, onOut: () => void) => { onOut(); return new Promise((resolve) => { answer = resolve }) })
      void c.S().rideViaHosaka({ previousId: x.id, fromHeight: 100, toHeight: 105, toCoordHex: positionHex(c.S().position, c.S().headPlane), estSeconds: null , approvedMsats: 21_000})
      await vi.waitFor(() => expect(hosaka.submitRide).toHaveBeenCalledTimes(1), SOON)
      c.S().cancelCloud()
      c.paid.resumePaidRide()
    })
    void s.c.S().confirmHeadNow()
    await asking(s)
    expect(s.c.S().prevEventId).not.toBe(s.x.id)
    answer({ id: 'job-paid', status: 'computing', poll_token: 'tok', cost_msats: 21_000 })
    await vi.waitFor(() => expect(s.record()?.jobId).toBe('job-paid'), SOON)
    await vi.waitFor(() => expect(s.c.toasts.useToast.getState().failure).not.toBeNull(), SOON)
    expect(s.c.toasts.useToast.getState().failure?.meta).toMatch(/It is paid for and kept\.$/)
    expect(s.record()?.jobId).toBe('job-paid')
  })
})

describe('a route whose paid step ends while the relays are asked', () => {
  /** The route's only step is the paid hop. It ends, the relays are asked, and the route waits with the proof in hand. */
  async function routeAsked(): Promise<Scene> {
    const s = await paidAtX('hop')
    const at = s.c.S().position
    const target = { ...at, x: at.x ^ (1n << 12n) }
    s.c.store.useCyberspace.setState({ plan: {
      target,
      ceilings: { hop: 5, sidestep: 5, cloudHop: 25, cloudSidestep: 25 },
      summary: { steps: 1, hops: 1, sidesteps: 0, tallestWall: 13, capped: false, cloudSteps: 1, infeasibleAt: null },
      done: 0,
      step: { kind: 'hop', from: at, to: target, maxHeight: 13, heights: { x: 13, y: 0, z: 0 }, source: 'cloud' },
      status: 'running', message: null, awaiting: null, startedAt: Date.now(),
    } })
    s.done()
    await asking(s)
    await settled(s)
    expect(s.c.S().plan?.status).toBe('paused')
    expect(s.c.S().plan?.awaiting).not.toBeNull()
    expect(s.record()?.jobId).toBe('job-paid')
    return s
  }
  const answered = async (s: Scene, move: NostrEvent): Promise<void> => {
    makeRoom()
    relays.answer = [move]
    await vi.waitFor(() => expect(s.c.rows.askingRelays(me.pk)).toBe(false), LATER)
    await vi.waitFor(() => expect(said(s)).not.toMatch(WAITS), SOON)
    expect(s.c.S().plan?.status).toBe('paused')
  }

  it('they have the move it was paid from: RESUME signs the step, and nothing is bought again', async () => {
    const s = await routeAsked()
    await answered(s, s.x)
    await vi.waitFor(() => expect(s.c.S().prevEventId).toBe(s.x.id), SOON)
    s.c.S().resumePlan()
    await vi.waitFor(() => expect(signedOn(s)).toHaveLength(1), LATER)
    await vi.waitFor(() => expect(s.record()).toBeNull(), SOON)
    expect(hosaka.submitHop).not.toHaveBeenCalled()
  })

  it('RESUME while nobody has answered keeps both, the step and the record', async () => {
    const s = await routeAsked()
    s.c.S().resumePlan()
    await tick(500)
    expect(s.c.S().plan?.awaiting).not.toBeNull()
    expect(s.record()?.jobId).toBe('job-paid')
    expect(signedOn(s)).toEqual([])
    expect(hosaka.submitHop).not.toHaveBeenCalled()
  })

  it('they have the other move: the record goes, it is said, and nothing is bought by itself', async () => {
    const s = await routeAsked()
    await answered(s, s.y)
    await vi.waitFor(() => expect(s.record()).toBeNull(), SOON)
    expect(s.c.toasts.useToast.getState().failure?.meta).toMatch(/^Your chain moved first\./)
    await tick(300)
    expect(hosaka.submitHop).not.toHaveBeenCalled()
    expect(signedOn(s)).toEqual([])
    // Pressed, it goes on from where the chain stands: never the old proof.
    s.c.S().resumePlan()
    await tick(500)
    expect(signedOn(s)).toEqual([])
    expect(s.c.S().plan?.awaiting ?? null).toBeNull()
  })
})

describe('a chain held because it may have forked', () => {
  for (const kind of ['hop', 'ride'] as const) {
    it(`a respawn is refused before the paid ${kind} from here is given up, whatever the question would be answered`, async () => {
      const c = await openTab()
      await c.rows.chainRowsSettled()
      const { saveCloudJob, loadCloudJob } = await import('../../lib/cloud')
      const { record } = await jobFrom(kind, c, me.chain[5])
      saveCloudJob(record)
      c.rows.holdChain(me.pk)
      const off = c.paid.usePaidRideAsk.subscribe((s) => { s.ask?.answer('leave') })
      putBack.push(off)
      await expect(c.S().respawn()).rejects.toThrow(/may have forked/)
      expect(loadCloudJob(me.pk)?.jobId).toBe('job-paid')
      expect(c.S().events[0].id).toBe(me.chain[0].id)
    })
  }
})

/** Its move is not in hand, and nothing proves yet that it lost: the record waits. */
describe('a paid job whose move is not the one you stand at', () => {
  const job = (tab: Tab): string | null => tab.S().cloud.job?.jobId ?? null
  const card = (tab: Tab): string | undefined => tab.toasts.useToast.getState().failure?.meta
  const pressResume = async (tab: Tab): Promise<void> => { await tab.S().resumeCloudJob(true); await vi.waitFor(() => expect(['idle', 'error']).toContain(tab.S().cloud.status), LATER) }

  for (const how of ['open all the time', 'loaded again', 'loaded again, with no room for the other move'] as const) {
    it(`another tab on the other line, ${how}, leaves it alone, and the tab that asks goes on with it`, async () => {
      const s = await paidAtX('hop')
      // Then the first tab alone has the move, in hand.
      if (how.endsWith('move')) hooks.beforeSet = (k) => { if (!k.includes(':aside.') && !k.includes(':sent.')) throw new DOMException('The quota has been exceeded.', 'QuotaExceededError') }
      s.done()
      await asking(s)
      await settled(s)
      const other = how === 'open all the time' ? opened[2] : await openTab()
      expect(other.S().prevEventId).not.toBe(s.x.id)
      await pressResume(other)
      expect(s.record()?.jobId).toBe('job-paid')
      expect(job(other)).toBe('job-paid')
      expect(card(other)).toMatch(/It is paid for and kept\.$/)
      hooks.beforeSet = null
      makeRoom()
      // With no room its move is in hand already while the relays are asked: signed then, it is refused, and kept.
      if (s.c.S().prevEventId === s.x.id) { await pressResume(s.c); expect(s.record()?.jobId).toBe('job-paid') }
      relays.answer = [s.x]
      await vi.waitFor(() => expect(s.c.rows.askingRelays(me.pk)).toBe(false), LATER)
      await vi.waitFor(() => expect(s.c.S().prevEventId).toBe(s.x.id), LATER)
      expect(said(s)).not.toMatch(/Moves wait until|Signing failed/)
      expect(s.record()?.jobId).toBe('job-paid')
      await pressResume(s.c)
      await vi.waitFor(() => expect(signedOn(s)).toHaveLength(1), LATER)
      await vi.waitFor(() => expect(s.record()).toBeNull(), SOON)
    })
  }

  /** C stands at x, never sent, and only the spare key has it. Another tab stands at y, from the same place, which is not known to be on a relay. */
  async function neverSent(old = false): Promise<{ other: Tab; y: string; record: () => PendingCloudJob | null }> {
    const cloud = await import('../../lib/cloud')
    const c = await openTab()
    saveAnAnswer(c)
    await c.rows.chainRowsSettled()
    const other = await openTab()
    await other.rows.chainRowsSettled()
    const room = noRoomForMoves(me)
    const x = eventOf(c, await signMove(c, 'x'))
    await c.rows.chainRowsSettled()
    const { record } = await jobFrom('hop', c, x)
    cloud.saveCloudJob(old ? { ...record, boughtAt: undefined } : record)
    room()
    const y = await signMove(other, 'y')
    await other.rows.chainRowsSettled()
    expect(other.S().prevEventId).toBe(y)
    return { other, y, record: () => cloud.loadCloudJob(me.pk) }
  }

  it('silence is no proof: it waits while no relay is known to have the other move, no purchase writes over it, and it goes as soon as one has', async () => {
    const s = await neverSent()
    await pressResume(s.other)
    expect(s.record()?.jobId).toBe('job-paid')
    expect(card(s.other)).toMatch(/It is paid for and kept\.$/)
    // Nor does another purchase write over it, with the panel empty.
    hosaka.submitRide.mockClear()
    s.other.store.useCyberspace.setState({ cloud: { ...s.other.S().cloud, job: null } })
    await s.other.S().rideViaHosaka({ previousId: s.other.S().prevEventId!, fromHeight: 100, toHeight: 105, toCoordHex: positionHex(s.other.S().position, s.other.S().headPlane), estSeconds: null , approvedMsats: 21_000})
    expect(hosaka.submitRide).not.toHaveBeenCalled()
    await tick(800)
    expect(s.record()?.jobId).toBe('job-paid')
    // By itself, with nothing pressed.
    s.other.S().setPublishStatuses([[s.y, 'ok']])
    await vi.waitFor(() => expect(s.record()).toBeNull(), SOON)
    expect(card(s.other)).toMatch(/^Your chain moved first\./)
  })

  it('a record of before, without its place, waits; DISCARD still takes it away', async () => {
    const s = await neverSent(true)
    s.other.S().setPublishStatuses([[s.y, 'ok']])
    await pressResume(s.other)
    expect(s.record()?.jobId).toBe('job-paid')
    expect(card(s.other)).toMatch(/It is paid for and kept\.$/)
    s.other.S().discardCloudJob()
    expect(s.record()).toBeNull()
  })

  it('no store had room, and the other tab handed its move over: the record goes, and it is said, once a relay has that move', async () => {
    const cloud = await import('../../lib/cloud')
    const c = await openTab()
    saveAnAnswer(c)
    await c.rows.chainRowsSettled()
    const other = await openTab()
    await other.rows.chainRowsSettled()
    noRoomForMoves(me)
    const x = eventOf(c, await signMove(c, 'x'))
    const y = eventOf(other, await signMove(other, 'y'))
    await tick(300)
    relays.ok = false
    goLive(other)
    await vi.waitFor(() => expect(other.S().published[y.id]).toBe('failed'), SOON)
    other.store.useCyberspace.setState({ live: false })
    cloud.saveCloudJob((await jobFrom('hop', c, x)).record)
    hosaka.waitForJob.mockReset().mockImplementation(() => new Promise(() => {}))
    relays.answer = null
    goLive(c)
    await vi.waitFor(() => expect(c.S().prevEventId).toBe(y.id), LATER)
    c.store.useCyberspace.setState({ live: false })
    await pressResume(c)
    expect(cloud.loadCloudJob(me.pk)?.jobId).toBe('job-paid')
    c.S().setPublishStatuses([[y.id, 'ok']])
    await vi.waitFor(() => expect(cloud.loadCloudJob(me.pk)).toBeNull(), LATER)
    expect(card(c)).toMatch(/^Your chain moved first\./)
    expect(sent).not.toContain(x.id)
  })

  for (const where of ['on this device', 'in the panel'] as const) {
    it(`a job nobody paid for, ${where}, bought from a move you have left since, keeps no other from being bought`, async () => {
      const cloud = await import('../../lib/cloud')
      const c = await openTab()
      const unpaid = { ...(await jobFrom('ride', c, me.chain[5])).record, stage: 'awaiting_payment' as const }
      cloud.saveCloudJob(unpaid)
      const next = await signMove(c, 'x')
      if (where === 'in the panel') c.store.useCyberspace.setState({ cloud: { ...c.S().cloud, job: unpaid } })
      hosaka.submitRide.mockReset().mockImplementation(() => new Promise(() => {}))
      void c.S().rideViaHosaka({ previousId: next, fromHeight: 100, toHeight: 105, toCoordHex: positionHex(c.S().position, c.S().headPlane), estSeconds: null , approvedMsats: 21_000})
      await vi.waitFor(() => expect(hosaka.submitRide).toHaveBeenCalledTimes(1), SOON)
      c.S().cancelCloud()
    })
  }

  for (const onRelay of [false, true]) {
    it(`a record left behind by a step that was signed goes without a word${onRelay ? ', once a relay has the step too' : ''}`, async () => {
      const cloud = await import('../../lib/cloud')
      const c = await openTab()
      const { record } = await jobFrom('hop', c, me.chain[5])
      const step = await signMove(c, 'x')
      cloud.saveCloudJob({ ...record, to: cloud.wirePosition(c.S().position) })
      if (onRelay) c.S().setPublishStatuses([[step, 'ok']])
      await pressResume(c)
      expect(cloud.loadCloudJob(me.pk)).toBeNull()
      expect(card(c)).toBeUndefined()
      expect(c.S().cloud.message).toBeNull()
    })
  }
})
