/**
 * paidRideFromShip.test.ts - a ride paid with an invoice, begun while you sit in a ship.
 *
 * The real store, the real client and the real ship against a stand-in HOSAKA (fixtures/fakeHosaka.ts), which proves the
 * ride for real. Nothing leaves this process.
 */

import '../../test/steadySpawn'
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
// Records from an earlier build name no HOSAKA: they belong to the default one (lib/cloud.ts providerOf), which here is this test's.
vi.stubEnv('VITE_HOSAKA_URL', 'http://fake')

vi.hoisted(() => {
  const mem = new Map<string, string>()
  ;(globalThis as { localStorage?: unknown }).localStorage = {
    get length() { return mem.size }, key: (i: number) => [...mem.keys()][i] ?? null,
    getItem: (k: string) => mem.get(k) ?? null, setItem: (k: string, v: string) => { mem.set(k, String(v)) },
    removeItem: (k: string) => { mem.delete(k) }, clear: () => { mem.clear() },
  }
  const g = globalThis as unknown as { window?: unknown; addEventListener?: unknown; removeEventListener?: unknown }
  g.addEventListener ??= () => {}
  g.removeEventListener ??= () => {}
  g.window ??= globalThis
})
const line = vi.hoisted(() => new Map<number, string>())
const worker = vi.hoisted(() => ({ answer: (_req: unknown): void => {} }))

vi.mock('../../lib/hosaka', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../lib/hosaka')>()
  return { ...actual, createHosaka: (o: Parameters<typeof actual.createHosaka>[0]) => actual.createHosaka({ ...o, lostAnswerDelaysMs: [1, 1] }) }
})
vi.mock('../../lib/workers', () => ({ postProof: vi.fn((req: unknown) => { worker.answer(req) }), cancelProof: vi.fn(), setProofHandler: vi.fn() }))
vi.mock('../../lib/calibration', async (orig) => ({ ...(await orig() as object), recommendedHopHeight: () => 40 }))
vi.mock('../../lib/relay', async (orig) => {
  const { offlineRelay } = await import('../../test/offlineRelay')
  return { ...(await orig() as object), ...offlineRelay, publishMany: vi.fn(async () => ({ ok: true })), query: vi.fn(async () => []), queryAny: vi.fn(async () => []) }
})
// A ship is granted only on a preview host: this is one.
vi.mock('../../lib/blueprint/devGrant', async (o) => ({ ...(await o() as object), previewHost: () => true }))
vi.mock('../../lib/chains', async (o) => ({ ...(await o() as object), fetchChainEvents: vi.fn(async () => []), confirmChainEvents: vi.fn(async () => []) }))
vi.mock('../../lib/hyperspace/station', async (o) => ({ ...(await o() as object), findStation: () => ({ stop: { height: 100 }, distance: 3 }) }))
const stop = vi.hoisted(() => (height: number) => ({ height, kind: 'port', merkleRoot: 'ab'.repeat(32), blockHash: undefined as string | undefined, coordExact: (BigInt(height) << 200n) + 1n, coordApprox: (BigInt(height) << 200n) + 1n }))
vi.mock('../useHyperspace', async (o) => ({
  ...(await o() as object),
  getStopByHeight: (height: number) => ({ ...stop(height), blockHash: line.get(height) }),
  getBlockHash: (height: number) => line.get(height) ?? null,
  firstUnhashedHeight: () => null,
}))

import { bytesToHex, sha256 } from 'cyberspace-core'
import { buildRideProof, computeRideLeaf, lineTerrainK, rideBlocks } from '../../lib/hyperspace/ride'
import { loadCloudJob, openCloudDeposits, saveCloudDeposit } from '../../lib/cloud'
import { boardFromAnywhere, startHosakaRide, useRideRun } from '../../hud/HyperspacePanel'
import { rideLineOf } from '../../hud/rideLine'
import { useNewcomer } from '../../newcomer/useNewcomer'
import { COST, Hosaka, LIMITS } from '../fixtures/fakeHosaka'
import { flying, seat, sit } from '../fixtures/inShip'
import { placeSpawn } from '../fixtures/placeSpawn'
import { provedFor } from '../fixtures/provedHop'
import { watchMainOrView } from '../mainOrView'
import { currentPadMode } from '../padMode'
import { paidRideKept, resumePaidRide } from '../paidRide'
import { rideUnderWay } from '../rideRun'
import { rideKept } from '../rideScreen'
import '../saidFailure'
import { useCyberspace } from '../useCyberspace'
import { useHyperspace } from '../useHyperspace'
import { useToast } from '../useToast'
import { useTutorial } from '../useTutorial'
import { useWalk } from '../useWalk'

vi.setConfig({ testTimeout: 60_000 })
const S = useCyberspace.getState
const quiet = (ms = 150): Promise<void> => new Promise((r) => setTimeout(r, ms))
const soon = <T,>(f: () => T): Promise<T> => vi.waitFor(f, { timeout: 15_000 })
const head = (): string | undefined => S().events.at(-1)?.tags.find((t) => t[0] === 'A')?.[1]
const rides = (): number => S().events.filter((e) => e.tags.some((t) => t[0] === 'A' && t[1] === 'hyperjump')).length

let hosaka: Hosaka
let over: () => void = () => {}
const claims = (): number => hosaka.count(/claim$/)
const press = (from: number, to: number): void => { void startHosakaRide({ fromHeight: from, toHeight: to, costMsats: COST, estSeconds: 1, estTime: '' } as never) }

/** From the invoice on screen: paid once, stopped, the app opened again, and ridden. */
async function paidStoppedOpenedAgainRidden(row: number): Promise<void> {
  await soon(() => { expect(S().cloud.status).toBe('awaiting_payment'); expect(S().cloud.invoice).not.toBeNull() })
  expect(seat()).toBe('out')
  const landed = rides(), charges = hosaka.charges, before = hosaka.rows.length
  const mine = hosaka.rows.find((r) => r.deposit_id === S().cloud.invoice!.depositId)!
  // The first claim after the payment reaches HOSAKA a second time, as it did for a player.
  hosaka.working = true
  hosaka.twice = [/claim$/]
  mine.paid = true
  S().checkCloudPayment()
  await soon(() => expect(S().cloud.status).toBe('computing'))
  expect({ status: mine.status, left: hosaka.bal(S().identity.pubkey), charged: hosaka.charges - charges }).toEqual({ status: 'settled', left: 0, charged: 1 })
  const claimed = claims()

  S().cancelCloud()
  await quiet()
  expect(loadCloudJob(S().identity.pubkey)?.action).toBe('ride')
  expect({ under: rideUnderWay({ transit: null, cloud: S().cloud }), seat: seat() }).toEqual({ under: false, seat: 'out' })

  // Opened again: only what is on disk is left.
  useCyberspace.setState({ cloud: { ...S().cloud, status: 'idle', job: null, invoice: null, message: null } })
  hosaka.working = false
  void S().resumeCloudJob()
  await quiet()
  if (rides() === landed && S().cloud.status === 'idle') resumePaidRide()
  await soon(() => expect(rides()).toBe(landed + 1))
  await soon(() => expect({ cloud: S().cloud.status, mode: currentPadMode(), seat: seat() }).toEqual({ cloud: 'idle', mode: 'terrain', seat: 'out' }))
  expect({ claimed: claims(), rows: hosaka.rows.length, charged: hosaka.charges - charges }).toEqual({ claimed, rows: before, charged: 1 })
  expect({ job: loadCloudJob(S().identity.pubkey), open: openCloudDeposits(S().identity.pubkey) }).toEqual({ job: null, open: [] })
  expect(hosaka.rows[row]).toBe(mine)
}

describe('a ride paid with an invoice, begun in a ship\'s seat', () => {
  beforeAll(() => {
    let n = 0
    for (let height = 95; height <= 115; height++) {
      for (;;) {
        const hash = bytesToHex(sha256(new TextEncoder().encode(`fake-block-${height}-${n++}`)))
        if (lineTerrainK(hash) <= 2) { line.set(height, hash); break }
      }
    }
  })
  beforeEach(async () => {
    localStorage.clear()
    hosaka = new Hosaka()
    hosaka.result = (order) => {
      const prev = String(order.previous_event_id), from = Number(order.from_height), to = Number(order.to_height)
      const leaves = rideBlocks(from, to).map((h) => computeRideLeaf(prev, h, line.get(h)!)), p = buildRideProof(prev, leaves)
      return { root: p.rootHex, mp: p.mp, mn: p.mnHex, previous_event_id: prev, from_height: from, to_height: to, blocks: leaves.length, attempts: 1, openings_version: 2, proof_type: 'ride', compute_msats: COST }
    }
    vi.stubGlobal('fetch', hosaka.fetch)
    worker.answer = (req) => {
      const r = req as { id: number; mode: 'hop' | 'sidestep' }
      queueMicrotask(() => { void S().applyProofMessage({ type: 'done', id: r.id, mode: r.mode, elapsedMs: 5, ...provedFor(req), terrainK: 3, lca: { x: 1, y: 0, z: 0 }, totalOps: 4 } as never) })
    }
    useNewcomer.setState({ record: { seen: [] } })
    useTutorial.setState({ active: false })
    useToast.setState({ toast: null, failure: null })
    useWalk.getState().exit()
    useRideRun.setState({ error: null, progress: null, hosaka: false, path: null, boarding: false })
    useCyberspace.setState({
      events: [], transit: null, plan: null, scaleExp: 0, focus: null, spectate: null, exploreIndex: null, chainConflict: null,
      cloudPrefs: { mode: 'auto', autoMaxSats: 1000, apiUrl: 'http://fake', profile: 'time' },
      proof: { ...S().proof, status: 'idle', message: null },
      cloud: { ...S().cloud, limits: LIMITS, status: 'idle', job: null, invoice: null, invoiceOpen: false, message: null, rideError: null, credited: null, balance: null },
    })
    await placeSpawn()
    useHyperspace.setState({ destination: 105, tipHeight: 110 })
    const land = flying(), main = watchMainOrView(() => Promise.resolve())
    over = () => { main(); land() }
  })
  afterEach(() => { S().cancelCloud(); S().discardCloudJob(); over(); vi.unstubAllGlobals() })

  it('BOARD pressed while flying, then RIDE: paid once, kept after CANCEL and after the app is opened again', async () => {
    sit(3)
    await quiet(600)
    await boardFromAnywhere()
    expect({ why: useRideRun.getState().error, on: head() }).toEqual({ why: null, on: 'enter-hyperspace' })
    await soon(() => expect(seat()).toBe('out'))
    press(100, 105)
    await paidStoppedOpenedAgainRidden(0)
  })

  it('RIDE pressed in the seat at a stop, with no boarding between: the same', async () => {
    await boardFromAnywhere()
    hosaka.balances.set(S().identity.pubkey, COST)
    press(100, 105)
    await soon(() => expect(head()).toBe('hyperjump'))
    await soon(() => expect({ cloud: S().cloud.status, mode: currentPadMode() }).toEqual({ cloud: 'idle', mode: 'terrain' }))
    expect(hosaka.rows).toHaveLength(0)
    useHyperspace.setState({ destination: 107, tipHeight: 110 })
    sit(0)
    await quiet(300)
    expect(seat()).toBe('step 0')
    press(105, 107)
    await paidStoppedOpenedAgainRidden(0)
    expect(hosaka.charges).toBe(2)
  })

  it('a paid ride you did not sign is said, and kept', async () => {
    await boardFromAnywhere()
    hosaka.balances.set(S().identity.pubkey, COST)
    const real = S().signEvent
    useCyberspace.setState({ signEvent: async () => { throw new Error('user rejected') } })
    try {
      press(100, 105)
      await soon(() => expect(useToast.getState().failure).toMatchObject({ label: 'NOT SIGNED', meta: 'It is paid for and kept.' }))
    } finally { useCyberspace.setState({ signEvent: real }) }
    resumePaidRide()
    await soon(() => expect(rides()).toBe(1))
    expect({ said: useToast.getState().failure, charged: hosaka.charges }).toEqual({ said: null, charged: 1 })
  })

  it('a ride proved here that fails once it has begun is said', () => {
    useRideRun.setState({ error: 'The line is not synced past the destination yet.' })
    expect(useToast.getState().failure).toBeNull()
    useRideRun.setState({ error: 'a worker stopped', stopped: 'device' })
    expect(useToast.getState().failure).toMatchObject({ label: 'YOUR RIDE DID NOT HAPPEN', meta: 'This device did not finish it. Nothing was charged.' })
    useRideRun.setState({ error: null, stopped: null })
  })

  it('CANCEL while an earlier payment is being credited: the bar says BOARDED, and the ride costs sats only when RIDE is pressed again', async () => {
    const me = S().identity.pubkey
    await boardFromAnywhere()
    const old = hosaka.make(me, COST, { paid: true })
    saveCloudDeposit({ depositId: old.deposit_id, pubkey: me, amountMsats: COST, expiresAt: old.expires_at, bolt11: 'x' })
    let answer = (): void => {}
    const out = new Promise<void>((at) => { hosaka.holds = [{ path: /claim$/, until: new Promise<void>((r) => { answer = r }), at }] })
    press(100, 105)
    await out
    S().cancelCloud()
    answer()
    await soon(() => expect(hosaka.bal(me)).toBe(COST))
    await quiet()
    const bar = (): string => rideLineOf(S(), useRideRun.getState(), rideKept()).name
    expect({ bar: bar(), paid: paidRideKept(), disk: loadCloudJob(me), charged: hosaka.charges }).toEqual({ bar: 'BOARDED', paid: false, disk: null, charged: 0 })
    resumePaidRide()
    await S().resumeCloudJob()
    await quiet()
    expect({ charged: hosaka.charges, balance: hosaka.bal(me), rides: rides() }).toEqual({ charged: 0, balance: COST, rides: 0 })
    press(100, 105)
    await soon(() => expect(rides()).toBe(1))
    expect({ charged: hosaka.charges, balance: hosaka.bal(me), jobs: hosaka.jobs.size }).toEqual({ charged: 1, balance: 0, jobs: 1 })
  })
})
