/**
 * paidHop.test.ts - a hop you paid for is asked about before anything else is signed from where you stand (store/paidRide.ts),
 * steps still on their way from a walk included (useWalk.ts THE DRAIN).
 *
 * Counted in money: a hop HOSAKA charged for ends signed, or still kept for where you stand, or discarded by you.
 */

import '../../test/steadySpawn'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
// Records from an earlier build name no HOSAKA: they belong to the default one (lib/cloud.ts providerOf), which here is this test's.
vi.stubEnv('VITE_HOSAKA_URL', 'http://fake')

vi.hoisted(() => {
  const mem = new Map<string, string>()
  ;(globalThis as { localStorage?: unknown }).localStorage = {
    get length() { return mem.size }, key: (i: number) => [...mem.keys()][i] ?? null,
    getItem: (k: string) => mem.get(k) ?? null, setItem: (k: string, v: string) => { mem.set(k, String(v)) },
    removeItem: (k: string) => { mem.delete(k) }, clear: () => { mem.clear() },
  }
})
const api = vi.hoisted(() => ({
  apiUrl: 'http://fake',
  limits: vi.fn(), provider: vi.fn(), quote: vi.fn(), submitHop: vi.fn(), submitSidestep: vi.fn(), submitRegionKey: vi.fn(),
  rideQuote: vi.fn(), submitRide: vi.fn(), getJob: vi.fn(), startJob: vi.fn(), claimDeposit: vi.fn(), balance: vi.fn(), deposit: vi.fn(),
  waitForDeposit: vi.fn(), waitForJob: vi.fn(),
}))
const worker = vi.hoisted(() => ({ held: [] as unknown[], hold: true, answer: (_req: unknown): void => {} }))
vi.mock('../../lib/hosaka', async (o) => ({ ...(await o() as object), createHosaka: () => api }))
vi.mock('../../lib/workers', () => ({ postProof: vi.fn((req: unknown) => { if (worker.hold) worker.held.push(req); else worker.answer(req) }), cancelProof: vi.fn(), setProofHandler: vi.fn() }))
vi.mock('../../lib/relay', async (orig) => {
  const { offlineRelay } = await import('../../test/offlineRelay')
  return { ...(await orig() as object), ...offlineRelay, publishMany: vi.fn(async () => ({ ok: true })), query: vi.fn(async () => []), queryAny: vi.fn(async () => []) }
})
// A ship is granted only on a preview host: this is one.
vi.mock('../../lib/blueprint/devGrant', async (o) => ({ ...(await o() as object), previewHost: () => true }))
vi.mock('../../lib/chains', async (o) => ({ ...(await o() as object), fetchChainEvents: vi.fn(async () => []), confirmChainEvents: vi.fn(async () => []) }))

import { bytesToHex, computeHopProofV2, deriveRegionKeys } from 'cyberspace-core'
import { useCalibration } from '../../lib/calibration'
import { loadCloudJob, saveCloudJob } from '../../lib/cloud'
import { hopTemplate } from '../../lib/events'
import { HosakaError } from '../../lib/hosaka'
import type { Position } from '../../lib/space'
import { placeSpawn } from '../fixtures/placeSpawn'
import { provedFor } from '../fixtures/provedHop'
import { usePaidRideAsk, type PaidRideAnswer } from '../paidRide'
import { useCyberspace } from '../useCyberspace'
import { useWalk, walkDraining } from '../useWalk'
import { useNewcomer } from '../../newcomer/useNewcomer'
import { useTutorial } from '../useTutorial'
import { flying, seat, sit } from '../fixtures/inShip'
import { openFreeView } from '../viewToggle'
import { recall } from '../padMode'
import { setThrottle } from '../useShip'
import { addWalkInputCloser } from '../walkInput'

vi.setConfig({ testTimeout: 30_000 })
const S = () => useCyberspace.getState()
const LIMITS = { max_hop_height: 25, max_sidestep_height: 29, hop_min_msats: 1000, deposit_min_msats: 1000, deposit_max_msats: 5e9, invoice_ttl_seconds: 3600, hop_proof_version: 2, hop_paused: false, hop_paused_reason: null }
const realSign = S().signEvent
const quiet = (ms = 500): Promise<void> => new Promise((r) => setTimeout(r, ms))

function hopJob(from: Position, to: Position, prev: string): unknown {
  const p = computeHopProofV2(from.x, from.y, from.z, to.x, to.y, to.z, S().plane, prev)
  const keys = deriveRegionKeys(p.regionN)
  return {
    id: 'hop-1', status: 'completed', cost_msats: 1000, error: null,
    result: { seal: p.tags.proof, mn: p.tags.mn, mp: p.tags.mp, K: p.terrainK, region_n: { public_proof: keys.lookupIdHex, secret_key: bytesToHex(keys.locationDecryptionKey) }, max_height: 13, compute_msats: 1000 },
  }
}
const kept = (): number => { const r = loadCloudJob(S().identity.pubkey); return r?.action === 'hop' && r.prevEventId === S().prevEventId ? 1 : 0 }

let to: Position
let from: Position
beforeEach(async () => {
  for (const f of Object.values(api)) if (typeof f === 'function') f.mockReset()
  worker.hold = true
  worker.held.length = 0
  worker.answer = (req) => {
    const r = req as { id: number; mode: 'hop' | 'sidestep' }
    queueMicrotask(() => { void S().applyProofMessage({ type: 'done', id: r.id, mode: r.mode, elapsedMs: 5, ...provedFor(req), terrainK: 3, lca: { x: 0, y: 1, z: 0 }, totalOps: 4 } as never) })
  }
  localStorage.clear()
  useWalk.getState().exit()
  useCalibration.setState({ status: 'measured', hopHeight: 12, sidestepHeight: 12 })
  useCyberspace.setState({
    events: [], transit: null, plan: null, scaleExp: 0, focus: null, spectate: null, exploreIndex: null, chainConflict: null, signEvent: realSign,
    cloudPrefs: { mode: 'auto', autoMaxSats: 100, apiUrl: 'http://fake', profile: 'cost' },
    proof: { ...S().proof, status: 'idle', message: null },
    cloud: { ...S().cloud, limits: LIMITS as never, status: 'idle', job: null, invoice: null, invoiceOpen: false, message: null },
  })
  await placeSpawn()
  // On the last cell before an h13 wall: past it this machine cannot go, and HOSAKA can.
  const s = S()
  from = { ...s.position, x: ((s.position.x >> 13n) << 13n) + 4095n, y: (s.position.y >> 3n) << 3n }
  to = { ...from, x: from.x ^ (1n << 12n) }
  const ev = await s.signEvent(hopTemplate({ createdAt: s.events.at(-1)!.created_at + 1, genesisId: s.genesisId, previousId: s.prevEventId, prevCoordHex: s.coordHex(), to: from, plane: s.headPlane, proofHash: '0'.repeat(64), mn: '0'.repeat(16), mp: '00' }))
  useCyberspace.setState({ events: [...s.events, ev], prevEventId: ev.id, published: { ...s.published, [ev.id]: 'ok' }, position: from, cursor: { ...from }, anchor: { ...from } })
  api.limits.mockResolvedValue(LIMITS)
  api.balance.mockResolvedValue({ pubkey: s.identity.pubkey, balance_msats: 5000, ledger: [] })
  api.quote.mockResolvedValue({ action: 'hop', cost_msats: 1000, within_cap: true, cap: 25, max_height: 13, per_axis_heights: { x: 13, y: 0, z: 0 }, K: 7, tier: 'trivial', est_time: 'about 30 sec', est_seconds: 30, hint: null })
  api.submitHop.mockResolvedValue({ id: 'hop-1', status: 'computing', cost_msats: 1000, poll_token: 'tok', result: null, error: null, payment_required: false, balance_debited: true })
})
afterEach(() => { useWalk.getState().exit(); S().cancelCloud(); S().discardCloudJob() })

/** Each leaves the hop paid and kept. */
const STOPS: Record<string, () => Promise<void>> = {
  'the signature declined': async () => {
    const job = hopJob(from, to, S().prevEventId)
    api.waitForJob.mockImplementation(async () => { useCyberspace.setState({ signEvent: async () => { throw new Error('user rejected') } }); return job })
    void S().commit()
    await vi.waitFor(() => expect(S().cloud.status).toBe('error'), { timeout: 10_000 })
    useCyberspace.setState({ signEvent: realSign })
  },
  'the connection lost': async () => {
    api.waitForJob.mockRejectedValue(new HosakaError(0, 'network', 'unreachable'))
    void S().commit()
    await vi.waitFor(() => expect(S().cloud.status).toBe('error'), { timeout: 10_000 })
  },
  'cancelled': async () => {
    api.waitForJob.mockImplementation((_i: string, _t: string, o?: { signal?: AbortSignal }) => new Promise((_, reject) => { o?.signal?.addEventListener('abort', () => reject(new HosakaError(0, 'aborted', 'cancelled'))) }))
    void S().commit()
    await vi.waitFor(() => expect(S().cloud.status).toBe('computing'), { timeout: 10_000 })
    S().cancel()
  },
}

const asking = () => usePaidRideAsk.getState().ask
const answer = async (a: PaidRideAnswer): Promise<void> => {
  await vi.waitFor(() => expect(asking()).not.toBeNull(), { timeout: 10_000 })
  expect(asking()!.what).toBe('hop')
  asking()!.answer(a)
  await quiet()
}
const step = async (): Promise<void> => {
  if (!S().walking) useWalk.getState().enter()
  useWalk.getState().press('up'); useWalk.getState().settle()
  await quiet()
}
/** Every way to sign something else from where you stand. */
const MOVES: Record<string, () => Promise<void>> = {
  'a step in GO': step,
  'COMMIT': async () => { useCyberspace.setState({ cursor: { ...from, y: from.y + 1n } }); void S().commit(); await quiet() },
  'a portal': async () => { void S().hopTo({ ...from, y: from.y + 1n }, S().plane); await quiet() },
}
/** After RESUME nothing of the hop's holds the walk: its route is over, and a step in GO lands. */
const goStepLands = async (): Promise<void> => {
  expect({ plan: S().plan, cloud: S().cloud.status, awaited: S().proof.status === 'computing' }).toEqual({ plan: null, cloud: 'idle', awaited: false })
  const y = S().position.y
  await step()
  await vi.waitFor(() => expect(S().position.y).toBe(y + 1n), { timeout: 10_000 })
}
const landedOneUp = () => vi.waitFor(() => expect(S().position).toEqual({ ...from, y: from.y + 1n }), { timeout: 10_000 })

describe('a paid hop is asked about before a move wastes it', () => {
  for (const [how, halt] of Object.entries(STOPS)) {
    for (const [what, move] of Object.entries(MOVES)) {
      it(`${how}; ${what}: nothing signed while asked; the X keeps the hop; FORFEIT gives it up and the move goes on`, async () => {
        worker.hold = false
        const head = S().prevEventId
        useCyberspace.setState({ cursor: { ...to } })
        await halt()
        expect(kept()).toBe(1)
        await move()
        await answer('aside')
        expect({ moved: S().prevEventId !== head, kept: kept(), asking: asking(), queue: useWalk.getState().queue }).toEqual({ moved: false, kept: 1, asking: null, queue: [] })
        await move()
        await answer('leave')
        await landedOneUp()
        await quiet()
        expect({ record: loadCloudJob(S().identity.pubkey), plan: S().plan, asking: asking(), charged: api.submitHop.mock.calls.length }).toEqual({ record: null, plan: null, asking: null, charged: 1 })
      })

      it(`${how}; ${what}; RESUME: the hop lands, paid once, and the move is let go`, async () => {
        worker.hold = false
        const head = S().prevEventId
        useCyberspace.setState({ cursor: { ...to } })
        await halt()
        await move()
        api.waitForJob.mockReset()
        api.waitForJob.mockResolvedValue(hopJob(from, to, head))
        await answer('resume')
        await vi.waitFor(() => expect(S().position).toEqual(to), { timeout: 10_000 })
        await quiet()
        expect({ at: S().position, charged: api.submitHop.mock.calls.length, record: loadCloudJob(S().identity.pubkey), asking: asking() }).toEqual({ at: to, charged: 1, record: null, asking: null })
        await goStepLands()
      })
    }
  }

  it('RESUME signs the hop, never another signature that was waiting: bought in another tab beside a route paused here', async () => {
    worker.hold = false
    // A route of this machine's own: it can sidestep the wall it cannot hop. Its first step is proved, and declined.
    useCalibration.setState({ sidestepHeight: 13 })
    useCyberspace.setState({ cloudPrefs: { ...S().cloudPrefs, mode: 'off' }, cursor: { ...to }, signEvent: async () => { throw new Error('user rejected') } })
    void S().commit()
    await vi.waitFor(() => expect(S().plan).toMatchObject({ status: 'paused', awaiting: { type: 'done', mode: 'sidestep' } }), { timeout: 10_000 })
    useCyberspace.setState({ signEvent: realSign, cloudPrefs: { ...S().cloudPrefs, mode: 'auto' } })
    const head = S().prevEventId
    const n = S().events.length
    const wire = (p: Position) => ({ x: String(p.x), y: String(p.y), z: String(p.z) })
    const far = { ...from, y: from.y + 2n }
    saveCloudJob({ version: 1, jobId: 'hop-1', pollToken: 'tok', action: 'hop', pubkey: S().identity.pubkey, from: wire(from), to: wire(far), plane: S().headPlane, prevEventId: head, costMsats: 1000, createdAt: Date.now(), stage: 'computing', deposit: null } as never)
    api.waitForJob.mockResolvedValue(hopJob(from, far, head))
    await MOVES.COMMIT()
    await answer('resume')
    await vi.waitFor(() => expect(S().events.length).toBe(n + 1), { timeout: 10_000 })
    await quiet()
    expect({ at: S().position, signed: S().events.length - n, record: loadCloudJob(S().identity.pubkey) }).toEqual({ at: far, signed: 1, record: null })
    await goStepLands()
  })

  it('GO opened while the hop is still computing, with steps owed on disk: they are not taken up, and the hop lands', async () => {
    useWalk.getState().enter()
    useWalk.getState().press('up'); useWalk.getState().settle()
    useWalk.getState().exit({ land: true })
    await vi.waitFor(() => expect(worker.held.length).toBeGreaterThan(0))
    const saved = [...Array(localStorage.length).keys()].map((i) => localStorage.key(i)!).filter((k) => /tail/i.test(k)).map((k) => [k, localStorage.getItem(k)!] as const)
    expect(saved.length).toBe(1)
    // The page closed with them owed, and opened again with the hop under way.
    useWalk.getState().enter(); useWalk.getState().exit()
    await vi.waitFor(() => expect(walkDraining()).toBe(false))
    await quiet()
    worker.hold = false
    const head = S().prevEventId
    let done: (j: unknown) => void = () => {}
    api.waitForJob.mockImplementation(() => new Promise((r) => { done = r }))
    useCyberspace.setState({ cursor: { ...to } })
    void S().commit()
    await vi.waitFor(() => expect(S().cloud.status).toBe('computing'), { timeout: 10_000 })
    localStorage.setItem(...saved[0])
    useWalk.getState().enter()
    await quiet()
    expect({ queue: useWalk.getState().queue, head: S().prevEventId, asking: asking() }).toEqual({ queue: [], head, asking: null })
    done(hopJob(from, to, head))
    await vi.waitFor(() => expect(S().position).toEqual(to), { timeout: 10_000 })
    await quiet()
    expect({ at: S().position, queue: useWalk.getState().queue }).toEqual({ at: to, queue: [] })
    await goStepLands()
  })

  it('a respawn asks too', async () => {
    useCyberspace.setState({ cursor: { ...to } })
    await STOPS.cancelled()
    const { genesisId } = S()
    const refused = S().respawn().then(() => null, (e: Error) => e.message)
    await answer('aside')
    expect(await refused).toMatch(/paid hop/)
    expect({ genesis: S().genesisId, kept: kept() }).toEqual({ genesis: genesisId, kept: 1 })
  })

  it('HOSAKA failed the job and refunded it: nothing is asked, and the step goes on', async () => {
    worker.hold = false
    useCyberspace.setState({ cursor: { ...to } })
    await STOPS.cancelled()
    api.getJob.mockResolvedValue({ id: 'hop-1', status: 'failed', cost_msats: 1000, result: null, error: 'timed out' })
    await step()
    await landedOneUp()
    expect({ asking: asking(), record: loadCloudJob(S().identity.pubkey) }).toEqual({ asking: null, record: null })
  })

  it('your head moves while it is up: the question goes, and signs nothing', async () => {
    worker.hold = false
    useCyberspace.setState({ cursor: { ...to } })
    await STOPS.cancelled()
    await step()
    await vi.waitFor(() => expect(asking()).not.toBeNull())
    const n = S().events.length
    useCyberspace.setState({ prevEventId: 'f'.repeat(64) })
    await quiet()
    expect({ asking: asking(), signed: S().events.length - n }).toEqual({ asking: null, signed: 0 })
  })
})

describe('steps on their way ask about a hop you paid for', () => {
  for (const [how, halt] of Object.entries(STOPS)) {
    /** A step owed from a walk, its proof still computing, and the hop pressed before it lands. */
    const owedAndHalted = async (): Promise<string> => {
      useWalk.getState().enter()
      useWalk.getState().press('up'); useWalk.getState().settle()
      useWalk.getState().exit({ land: true })
      await vi.waitFor(() => expect(worker.held.length).toBeGreaterThan(0))
      expect(walkDraining()).toBe(true)
      const head = S().prevEventId
      useCyberspace.setState({ cursor: { ...to } })
      await halt()
      worker.hold = false
      return head
    }

    it(`${how}: nothing is signed by itself, and RESUME signs the hop`, async () => {
      const head = await owedAndHalted()
      expect(kept()).toBe(1)
      await vi.waitFor(() => expect(asking()).not.toBeNull())
      await quiet()
      expect({ moved: S().prevEventId !== head, kept: kept() }).toEqual({ moved: false, kept: 1 })
      api.waitForJob.mockReset()
      api.waitForJob.mockResolvedValue(hopJob(from, to, head))
      await answer('resume')
      await vi.waitFor(() => expect(S().position).toEqual(to), { timeout: 10_000 })
      await quiet()
      expect({ at: S().position, charged: api.submitHop.mock.calls.length, record: loadCloudJob(S().identity.pubkey) }).toEqual({ at: to, charged: 1, record: null })
      await goStepLands()
    })

    it(`${how}: put aside, they wait; the hop discarded, they go on`, async () => {
      const head = await owedAndHalted()
      await answer('aside')
      expect({ moved: S().prevEventId !== head, kept: kept(), asking: asking() }).toEqual({ moved: false, kept: 1, asking: null })
      S().cancelPlan()
      S().discardCloudJob()
      await landedOneUp()
      expect(loadCloudJob(S().identity.pubkey)).toBeNull()
    })

    it(`${how}: FORFEIT, and they go on`, async () => {
      await owedAndHalted()
      await answer('leave')
      await landedOneUp()
      expect(loadCloudJob(S().identity.pubkey)).toBeNull()
    })

    it(`${how}: GO opened again signs nothing before the answer; put aside there, they are let go for good`, async () => {
      const head = await owedAndHalted()
      await answer('aside')
      useWalk.getState().enter()
      expect(S().walking).toBe(true)
      await answer('aside')
      expect({ moved: S().prevEventId !== head, kept: kept(), queue: useWalk.getState().queue }).toEqual({ moved: false, kept: 1, queue: [] })
      S().cancelPlan()
      S().discardCloudJob()
      useWalk.getState().exit({ land: true })
      await quiet()
      expect(S().prevEventId).toBe(head)
    })
  }
})

// The question is a modal (hud/PaidRideAsk.tsx), and a modal closes the controls.
addWalkInputCloser(() => usePaidRideAsk.getState().ask !== null)

describe('a paid hop from a ship, parked in a free VIEW', () => {
  let stop: () => void = () => {}
  beforeEach(() => {
    worker.hold = false
    useNewcomer.setState({ record: { seen: [] } })
    useTutorial.setState({ active: false })
    stop = flying()
    sit(1)
    openFreeView()
    expect(seat()).toBe('parked')
    useCyberspace.setState({ cursor: { ...to } })
  })
  afterEach(() => stop())
  const flies = async (): Promise<void> => {
    setThrottle(1)
    await quiet(300)
    const z = S().cursor.z
    await quiet(300)
    expect(Math.abs(Number(z - S().cursor.z))).toBeGreaterThan(1)
  }

  it('it lands, paid once; you are parked where you landed, and RECALL is the controls', async () => {
    api.waitForJob.mockResolvedValue(hopJob(from, to, S().prevEventId))
    void S().commit()
    await vi.waitFor(() => expect(S().position).toEqual(to), { timeout: 10_000 })
    await quiet()
    expect({ seat: seat(), charged: api.submitHop.mock.calls.length, kept: kept() }).toEqual({ seat: 'parked', charged: 1, kept: 0 })
    recall()
    expect({ seat: seat(), at: S().cursor }).toEqual({ seat: 'step 0', at: to })
    await flies()
  })

  for (const [how, halt] of Object.entries(STOPS)) {
    for (const a of ['aside', 'leave', 'resume'] as const) {
      it(`${how}, then flying off: asked, stopped, nothing signed; ${a}`, async () => {
        const head = S().prevEventId
        await halt()
        await vi.waitFor(() => expect(['idle', 'error']).toContain(S().cloud.status))
        // RECALL stops what was left, brings the cursor (still on the hop's end) home with VIEW staying (owner,
        // 2026-12-27), and then is the controls.
        for (let i = 0; i < 3 && seat() !== 'step 0'; i++) recall()
        await flies()
        await vi.waitFor(() => expect(asking()).not.toBeNull(), { timeout: 20_000 })
        await quiet(100)
        expect({ seat: seat(), moved: S().prevEventId !== head, kept: kept() }).toEqual({ seat: 'step 0', moved: false, kept: 1 })
        api.waitForJob.mockReset()
        api.waitForJob.mockResolvedValue(hopJob(from, to, head))
        await answer(a)
        if (a === 'resume') await vi.waitFor(() => expect(S().position).toEqual(to), { timeout: 10_000 })
        if (a === 'leave') await vi.waitFor(() => expect(S().prevEventId).not.toBe(head), { timeout: 10_000 })
        expect({ seat: seat(), charged: api.submitHop.mock.calls.length, kept: kept() }).toEqual({ seat: 'step 0', charged: 1, kept: a === 'aside' ? 1 : 0 })
        await flies()
      })
    }
  }
})
