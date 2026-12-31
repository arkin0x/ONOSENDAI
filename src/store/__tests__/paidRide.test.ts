/**
 * paidRide.test.ts - the app asks before a step gives up a ride you paid for (store/paidRide.ts).
 *
 * Everything here is counted in money: a stand-in HOSAKA keeps its own books (`hosaka`), and every ride charged must end
 * ridden, refunded, still kept for where you stand, or given up by a FORFEIT pressed by the player (`lost()` is what is
 * left over).
 */

import '../../test/steadySpawn'
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { fakeBolt11 } from '../fixtures/fakeBolt11'

vi.hoisted(() => {
  const mem = new Map<string, string>()
  ;(globalThis as { localStorage?: unknown }).localStorage = {
    get length() { return mem.size }, key: (i: number) => [...mem.keys()][i] ?? null,
    getItem: (k: string) => mem.get(k) ?? null, setItem: (k: string, v: string) => { mem.set(k, String(v)) },
    removeItem: (k: string) => { mem.delete(k) }, clear: () => { mem.clear() },
  }
  // What another tab's save sounds like here (paidRide.ts listens for it).
  const g = globalThis as unknown as { window?: unknown; addEventListener?: unknown; removeEventListener?: unknown; heard: Array<(e: { key: string | null; newValue?: string | null }) => void> }
  g.heard = []
  g.addEventListener = (type: string, f: (e: { key: string | null }) => void) => { if (type === 'storage') g.heard.push(f) }
  g.removeEventListener ??= () => {}
  g.window ??= globalThis
})

const line = vi.hoisted(() => new Map<number, string>())
const api = vi.hoisted(() => ({
  apiUrl: 'http://fake',
  limits: vi.fn(), provider: vi.fn(), quote: vi.fn(), submitHop: vi.fn(), submitSidestep: vi.fn(), submitRegionKey: vi.fn(),
  rideQuote: vi.fn(), submitRide: vi.fn(), getJob: vi.fn(), startJob: vi.fn(), claimDeposit: vi.fn(), balance: vi.fn(), deposit: vi.fn(),
  waitForDeposit: vi.fn(), waitForJob: vi.fn(),
}))
const worker = vi.hoisted(() => ({ answer: (_req: unknown): void => {} }))

vi.mock('../../lib/hosaka', async (o) => ({ ...(await o() as object), createHosaka: () => api }))
vi.mock('../../lib/workers', () => ({ postProof: vi.fn((req: unknown) => { worker.answer(req) }), cancelProof: vi.fn(), setProofHandler: vi.fn() }))
vi.mock('../../lib/calibration', async (orig) => ({ ...(await orig() as object), recommendedHopHeight: () => 40 }))
vi.mock('../../lib/relay', async (orig) => {
  const { offlineRelay } = await import('../../test/offlineRelay')
  return { ...(await orig() as object), ...offlineRelay, publishMany: vi.fn(async () => ({ ok: true })), query: vi.fn(async () => []), queryAny: vi.fn(async () => []) }
})
// A ship is granted only on a preview host: this is one.
vi.mock('../../lib/blueprint/devGrant', async (o) => ({ ...(await o() as object), previewHost: () => true }))
vi.mock('../../lib/chains', async (o) => ({ ...(await o() as object), fetchChainEvents: vi.fn(async () => []), confirmChainEvents: vi.fn(async () => []) }))
vi.mock('../../lib/hyperspace/ridePool', async (o) => ({ ...(await o() as object) }))
vi.mock('../../lib/hyperspace/station', async (o) => ({ ...(await o() as object), findStation: () => ({ stop: { height: 100 }, distance: 3 }) }))
const stop = vi.hoisted(() => (height: number) => ({ height, kind: 'port', merkleRoot: 'ab'.repeat(32), blockHash: undefined as string | undefined, coordExact: (BigInt(height) << 200n) + 1n, coordApprox: (BigInt(height) << 200n) + 1n }))
vi.mock('../useHyperspace', async (o) => ({
  ...(await o() as object),
  getStopByHeight: (height: number) => ({ ...stop(height), blockHash: line.get(height) }),
  getBlockHash: (height: number) => line.get(height) ?? null,
  firstUnhashedHeight: () => null,
}))

import { bytesToHex, coordToXyz, hexToCoord, sha256 } from 'cyberspace-core'
import { enterHyperspaceTemplate, type NostrEvent } from '../../lib/events'
import { buildRideProof, computeRideLeaf, lineTerrainK, rideBlocks } from '../../lib/hyperspace/ride'
import { clearCloudJob, loadCloudJob, saveCloudJob } from '../../lib/cloud'
import { HosakaError, type HosakaJob } from '../../lib/hosaka'
import { provedFor } from '../fixtures/provedHop'
import { placeSpawn } from '../fixtures/placeSpawn'
import { useCyberspace } from '../useCyberspace'
import { useHyperspace } from '../useHyperspace'
import { useToast } from '../useToast'
import { useWalk } from '../useWalk'
import { askPaidRide, forfeitPaidRide, LOOK_MS, paidRideHere, resumePaidRide, usePaidRideAsk, type PaidRideAnswer } from '../paidRide'
import { rideUnderWay } from '../rideRun'
import '../rideScreen'
import { useTerrain } from '../useTerrain'
import { flying, fuel, seat, sit } from '../fixtures/inShip'
import { rideScreenNow } from '../rideScreen'
import { openFreeView } from '../viewToggle'
import { currentPadMode, recall } from '../padMode'
import { addWalkInputCloser } from '../walkInput'
import { enterShip, exitShip, pushSide, setThrottle, shipAtRest, shipPageAway } from '../useShip'
import { useFollowView } from '../followView'
import { endRide } from '../../hud/rideLine'
import { SAILFIN } from '../../lib/ships/shipDef'
import { TANK } from '../../lib/ships/fuel'
import * as ridePool from '../../lib/hyperspace/ridePool'
import { watchMainOrView } from '../mainOrView'
import { useTutorial } from '../useTutorial'
import { useDemo } from '../useDemo'
import { nip19 } from 'nostr-tools'
import { useNewcomer } from '../../newcomer/useNewcomer'
import { customModesApply } from '../modeOrder'
import { boardFromAnywhere, startHosakaRide, startRide, useRideRun } from '../../hud/HyperspacePanel'
import { createElement } from 'react'
import { mount } from '../../test/elementRoot'
import { HyperspaceBar, RideBarLine } from '../../hud/HyperspaceBar'

// The proofs are real, and a busy machine takes its time over them.
vi.setConfig({ testTimeout: 30_000 })
const S = () => useCyberspace.getState()
const COST = 6_000

/** A stand-in HOSAKA with its own books: one job per ride and head (its idempotency key), charged once, as the real one. */
interface Bought { id: string; prev: string; from: number; to: number; status: 'computing' | 'completed' | 'failed' }
const hosaka = { jobs: new Map<string, Bought>(), charged: 0, refunded: 0 }
const ended = new Map<string, () => void>()

function proofOf(j: Bought): HosakaJob {
  const leaves = rideBlocks(j.from, j.to).map((h) => computeRideLeaf(j.prev, h, line.get(h)!))
  const p = buildRideProof(j.prev, leaves)
  return { id: j.id, status: 'completed', cost_msats: COST, error: null, result: { root: p.rootHex, mp: p.mp, mn: p.mnHex, previous_event_id: j.prev, from_height: j.from, to_height: j.to, blocks: leaves.length, attempts: 1, openings_version: 2, proof_type: 'ride', compute_msats: COST } }
}
const jobNow = (j: Bought): HosakaJob => j.status === 'completed' ? proofOf(j)
  : { id: j.id, status: j.status, cost_msats: COST, result: null, error: j.status === 'failed' ? 'ride_leaves timed out' : null }
const byId = (id: string): Bought => [...hosaka.jobs.values()].find((j) => j.id === id)!
/** HOSAKA finishes (or fails, refunding) the ride. */
function finish(j: Bought, status: 'completed' | 'failed' = 'completed'): void {
  j.status = status
  if (status === 'failed') hosaka.refunded++
  ended.get(j.id)?.()
}
const job = (): Bought => [...hosaka.jobs.values()].at(-1)!

/** Rides on the chain that HOSAKA computed. */
const ridden = (): number => S().events.filter((e) => e.tags.some((t) => t[0] === 'A' && t[1] === 'hyperjump')).filter((e) => [...hosaka.jobs.values()].some((j) => e.tags.some((t) => t[0] === 'e' && t[1] === j.prev && t[3] === 'previous'))).length
/** A paid ride kept for where you stand now: RESUME would finish it. */
const kept = (): number => { const r = loadCloudJob(S().identity.pubkey); return r?.action === 'ride' && r.prevEventId === S().prevEventId ? 1 : 0 }
/** Rides paid for and gone with nothing said: must always be 0. */
let left = 0
const lost = (): number => hosaka.charged - hosaka.refunded - ridden() - kept() - left

const head = (): NostrEvent => S().events.at(-1)!
const kindOf = (e: NostrEvent): string | undefined => e.tags.find((t) => t[0] === 'A')?.[1]

beforeAll(() => {
  let n = 0
  for (let height = 95; height <= 115; height++) {
    for (;;) {
      const hash = bytesToHex(sha256(new TextEncoder().encode(`fake-block-${height}-${n++}`)))
      if (lineTerrainK(hash) <= 2) { line.set(height, hash); break }
    }
  }
})

const realSign = S().signEvent
beforeEach(async () => {
  for (const f of Object.values(api)) if (typeof f === 'function') f.mockReset()
  hosaka.jobs.clear(); hosaka.charged = 0; hosaka.refunded = 0; left = 0
  ended.clear()
  api.limits.mockResolvedValue({ max_hop_height: 25, max_sidestep_height: 29, hop_min_msats: 1000, deposit_min_msats: 1000, deposit_max_msats: 5e9, invoice_ttl_seconds: 3600 })
  api.provider.mockResolvedValue({ version: 1, name: 'HOSAKA' })
  api.submitRide.mockImplementation(async (prev: string, from: number, to: number) => {
    const key = `${prev}:${from}:${to}`
    let j = hosaka.jobs.get(key)
    if (!j) { j = { id: `job-${hosaka.jobs.size + 1}-ride`, prev, from, to, status: 'computing' }; hosaka.jobs.set(key, j); hosaka.charged++ }
    return { ...jobNow(j), result: null, poll_token: 'tok', balance_debited: true }
  })
  api.getJob.mockImplementation(async (id: string) => jobNow(byId(id)))
  api.waitForJob.mockImplementation((id: string, _t: string, o?: { signal?: AbortSignal }) => new Promise((resolve, reject) => {
    const j = byId(id)
    const done = (): void => resolve(jobNow(j))
    if (j.status !== 'computing') { done(); return }
    ended.set(id, done)
    o?.signal?.addEventListener('abort', () => reject(new DOMException('aborted', 'AbortError')))
  }))
  worker.answer = (req) => {
    const r = req as { id: number; mode: 'hop' | 'sidestep' }
    queueMicrotask(() => { void S().applyProofMessage({ type: 'done', id: r.id, mode: r.mode, elapsedMs: 5, ...provedFor(req), terrainK: 3, lca: { x: 1, y: 0, z: 0 }, totalOps: 4 } as never) })
  }
  localStorage.clear()
  useWalk.getState().exit()
  useRideRun.setState({ error: null, progress: null, hosaka: false, path: null, boarding: false })
  useCyberspace.setState({
    events: [], transit: null, plan: null, scaleExp: 0, focus: null, spectate: null, exploreIndex: null, chainConflict: null, signEvent: realSign,
    cloudPrefs: { mode: 'auto', autoMaxSats: 0, apiUrl: 'http://fake', profile: 'time' },
    proof: { ...S().proof, status: 'idle', message: null },
    cloud: { ...S().cloud, status: 'idle', job: null, invoice: null, invoiceOpen: false, message: null, rideError: null },
  })
  await placeSpawn()
})
afterEach(() => { useWalk.getState().exit(); S().cancelCloud(); S().discardCloudJob() })

/** On the line at your spawn, as BOARD leaves you. */
async function board(): Promise<void> {
  const s = S()
  const pk = s.identity.pubkey
  const enter = await s.signEvent(enterHyperspaceTemplate({ createdAt: s.events[0].created_at + 1, genesisId: s.genesisId, previousId: s.prevEventId, coordHex: pk, proofHash: 'a'.repeat(64) })) as NostrEvent
  const { x, y, z, plane } = coordToXyz(hexToCoord(pk))
  useCyberspace.setState({ events: [...s.events, enter], prevEventId: enter.id, position: { x, y, z }, cursor: { x, y, z }, headPlane: plane, plane, transit: { stage: 'boarded', enterEventId: enter.id, enterCoordHex: pk } })
}
/** RIDE VIA HOSAKA to `to`, paid from the balance; resolves once HOSAKA computes it. */
async function ride(from: number, to: number): Promise<void> {
  useHyperspace.setState({ destination: to, tipHeight: 110 })
  const n = api.waitForJob.mock.calls.length
  void startHosakaRide({ fromHeight: from, toHeight: to, costMsats: COST, estSeconds: 60, estTime: '~1 min' } as never)
  await vi.waitFor(() => expect(api.waitForJob.mock.calls.length).toBe(n + 1))
}
/** Standing at block 105 after a ride, a second one to 107 paid and computing: chained from a stop, no boarding. */
async function chained(): Promise<void> {
  await board()
  await ride(100, 105)
  finish(job())
  await vi.waitFor(() => expect(kindOf(head())).toBe('hyperjump'))
  await vi.waitFor(() => expect(S().cloud.status).toBe('idle'))
  expect(S().transit).toBeNull()
  await ride(105, 107)
  expect(hosaka.charged).toBe(2)
}
/** One step in GO, as a key or the pad makes it. */
async function step(): Promise<void> {
  if (!S().walking) useWalk.getState().enter()
  useWalk.getState().press('right')
  useWalk.getState().settle()
  await quiet()
}
/** COMMIT one cell to the side. */
async function hop(): Promise<void> {
  const p = S().position
  useCyberspace.setState({ cursor: { ...p, x: p.x + 1n } })
  void S().commit()
  await quiet()
}
/** Everything asked for has run: proofs, checks, signatures. */
const quiet = (ms = 150): Promise<void> => new Promise((r) => setTimeout(r, ms))

const asking = () => usePaidRideAsk.getState().ask
/** The card of what failed, as it is read. */
const card = () => { const f = useToast.getState().failure; return f && { label: f.label, meta: f.meta } }
/** The question comes up; answer it, and let what follows run. Giving a paid ride up is written in the books. */
async function answer(a: PaidRideAnswer): Promise<void> {
  await vi.waitFor(() => expect(asking()).not.toBeNull())
  const paid = kept()
  asking()!.answer(a)
  if (a === 'leave') left += paid
  await quiet()
}
const landed = (n: number) => vi.waitFor(() => expect(ridden()).toBe(n))
const moves = (): number => S().events.filter((e) => ['hop', 'sidestep'].includes(kindOf(e)!)).length
const slowSigner = (): { yes: () => Promise<void>; no: () => void; asked: () => boolean } => {
  let go: (() => void) | null = null
  let stopIt: (() => void) | null = null
  useCyberspace.setState({ signEvent: (t) => new Promise((resolve, reject) => { go = () => resolve(realSign(t)); stopIt = () => reject(new Error('user rejected')) }) })
  return { yes: async () => { go!(); await quiet() }, no: () => stopIt!(), asked: () => go !== null }
}

/** An order that left and is not answered: HOSAKA has charged for it, and says so only on `say`. */
async function orderOut(paid = true): Promise<() => void> {
  await board()
  let say: () => void = () => {}
  const real = api.submitRide.getMockImplementation()!
  api.submitRide.mockImplementationOnce(async (...a: unknown[]) => {
    const answered = await real(...a)
    ;(a[4] as () => void)()
    await new Promise<void>((r) => { say = r })
    return paid ? answered : { ...answered, balance_debited: false, payment_required: true }
  })
  useHyperspace.setState({ destination: 105, tipHeight: 110 })
  void startHosakaRide({ fromHeight: 100, toHeight: 105, costMsats: COST, estSeconds: 60, estTime: '' } as never)
  await vi.waitFor(() => expect(hosaka.charged).toBe(1))
  await quiet(20)
  return () => say()
}

/** Every way a ride already paid for stops short of landing. Each leaves it kept, for where you stand. */
const STOPS: Record<string, () => Promise<void>> = {
  'CANCEL while HOSAKA computes': async () => { S().cancelCloud() },
  'the signature declined': async () => {
    useCyberspace.setState({ signEvent: async () => { throw new Error('user rejected') } })
    finish(job())
    await vi.waitFor(() => expect(S().cloud.status).toBe('error'), { timeout: 8000 })
    useCyberspace.setState({ signEvent: realSign })
  },
  'CANCEL twice under a slow signer, which says yes later': async () => {
    const signer = slowSigner()
    finish(job())
    await vi.waitFor(() => expect(signer.asked()).toBe(true))
    S().cancelCloud()
    S().cancelCloud()
    useCyberspace.setState({ signEvent: realSign })
    await signer.yes()
  },
  'CANCEL twice under a slow signer, which says no later': async () => {
    const signer = slowSigner()
    finish(job())
    await vi.waitFor(() => expect(signer.asked()).toBe(true))
    S().cancelCloud()
    S().cancelCloud()
    useCyberspace.setState({ signEvent: realSign })
    signer.no()
    await quiet()
  },
  'the app closed and opened again, not resumed': async () => {
    S().cancelCloud()
    useCyberspace.setState({ cloud: { ...S().cloud, job: null, message: null } })
  },
  'bought in another tab': async () => {
    S().cancelCloud()
    useCyberspace.setState({ cloud: { ...S().cloud, job: null, message: null } })
    expect(loadCloudJob(S().identity.pubkey)).not.toBeNull()
  },
}
/** Every way to sign something from where you stand. */
const MOVES: Record<string, () => Promise<void>> = {
  'a step in GO': step,
  'COMMIT': hop,
  'a portal': async () => { const p = S().position; void S().hopTo({ ...p, x: p.x + 2n }, S().plane); await quiet() },
}

describe('a paid ride is asked about before a move wastes it', () => {
  for (const from of ['chained from a stop', 'boarded, then EXIT'] as const) {
    for (const [how, halt] of Object.entries(STOPS)) {
      for (const [what, move] of Object.entries(MOVES)) {
        it(`${from}; ${how}; ${what}: asked once, nothing signed; FORFEIT gives it up and the move goes on`, async () => {
          if (from === 'chained from a stop') await chained()
          else { await board(); await ride(100, 105) }
          const paid = hosaka.charged
          await halt()
          if (from !== 'chained from a stop') S().cancelTransit()
          expect({ kept: kept(), lost: lost() }).toEqual({ kept: 1, lost: 0 })
          const before = S().events.length
          await move()
          await vi.waitFor(() => expect(asking()).not.toBeNull())
          expect({ signed: S().events.length - before, kept: kept(), lost: lost() }).toEqual({ signed: 0, kept: 1, lost: 0 })
          await answer('leave')
          await vi.waitFor(() => expect(moves()).toBe(1))
          expect({ asking: asking(), kept: kept(), lost: lost(), charged: hosaka.charged }).toEqual({ asking: null, kept: 0, lost: 0, charged: paid })
          // Given up once: the next step from the next place asks nothing.
          await hop()
          await vi.waitFor(() => expect(moves()).toBe(2))
          expect(asking()).toBeNull()
        })
      }
    }
  }

  for (const [how, halt] of Object.entries(STOPS)) {
    it(`still boarded; ${how}: you come off the line with the ride kept, and the first move asks`, async () => {
      await board()
      await ride(100, 105)
      await halt()
      expect({ boarded: S().transit !== null, kept: kept(), lost: lost() }).toEqual({ boarded: false, kept: 1, lost: 0 })
      const before = S().events.length
      for (const move of Object.values(MOVES)) {
        useWalk.getState().exit()
        await move()
        await answer('aside')
        expect({ signed: S().events.length - before, asking: asking(), kept: kept(), lost: lost() }).toEqual({ signed: 0, asking: null, kept: 1, lost: 0 })
      }
    })
  }

  for (const [how, halt] of Object.entries(STOPS)) {
    for (const [what, move] of Object.entries(MOVES)) {
      it(`chained; ${how}; ${what}; RESUME: ridden, paid once, and the move let go`, async () => {
        await chained()
        await halt()
        await move()
        await answer('resume')
        finish(job())
        await landed(2)
        await quiet()
        expect({ moves: moves(), lost: lost(), charged: hosaka.charged, asking: asking() }).toEqual({ moves: 0, lost: 0, charged: 2, asking: null })
        expect(S().position).toEqual((({ x, y, z }) => ({ x, y, z }))(coordToXyz(stop(107).coordExact)))
      })
    }
  }

  it('put aside: nothing signed, nothing given up, and the next step asks again', async () => {
    await chained()
    S().cancelCloud()
    for (let i = 0; i < 3; i++) {
      await step()
      await answer('aside')
      expect({ moves: moves(), kept: kept(), lost: lost() }).toEqual({ moves: 0, kept: 1, lost: 0 })
    }
    await step()
    await answer('leave')
    await vi.waitFor(() => expect(moves()).toBe(1))
    expect(lost()).toBe(0)
  })

  it('several steps at once are one question, and FORFEIT lets them all go', async () => {
    await chained()
    S().cancelCloud()
    useWalk.getState().enter()
    for (let i = 0; i < 4; i++) { useWalk.getState().press('right'); useWalk.getState().settle() }
    await vi.waitFor(() => expect(asking()).not.toBeNull())
    const { id } = asking()!
    useWalk.getState().press('up'); useWalk.getState().settle()
    await quiet()
    expect(asking()!.id).toBe(id)
    const to = { ...S().cursor }
    await answer('leave')
    await vi.waitFor(() => expect(S().position).toEqual(to))
    expect({ asking: asking(), lost: lost() }).toEqual({ asking: null, lost: 0 })
  })

  it('steps still owed from before the ride never go out by themselves', async () => {
    await board()
    await ride(100, 105)
    finish(job())
    await landed(1)
    await vi.waitFor(() => expect(S().cloud.status).toBe('idle'))
    // Walked, and left at once: the steps are owed, and the signer keeps the first waiting while the ride is bought.
    const answerWorker = worker.answer
    worker.answer = () => {}
    useWalk.getState().enter()
    useWalk.getState().press('right'); useWalk.getState().settle()
    useWalk.getState().exit({ land: true })
    await quiet()
    await ride(105, 107)
    worker.answer = answerWorker
    S().cancelCloud()
    await vi.waitFor(() => expect(asking()).not.toBeNull())
    expect({ moves: moves(), kept: kept(), lost: lost() }).toEqual({ moves: 0, kept: 1, lost: 0 })
    await answer('aside')
    await quiet(400)
    expect({ asking: asking(), moves: moves(), kept: kept() }).toEqual({ asking: null, moves: 0, kept: 1 })
    void S().resumeCloudJob()
    finish(job())
    await landed(2)
    expect({ moves: moves(), lost: lost() }).toEqual({ moves: 0, lost: 0 })
  })

  it('BOARD and RIDE HERE ask too', async () => {
    await chained()
    S().cancelCloud()
    void boardFromAnywhere()
    await answer('aside')
    void startRide()
    await answer('aside')
    expect({ head: kindOf(head()), kept: kept(), lost: lost() }).toEqual({ head: 'hyperjump', kept: 1, lost: 0 })
    void boardFromAnywhere()
    await answer('leave')
    await vi.waitFor(() => expect(kindOf(head())).toBe('enter-hyperspace'))
    expect(lost()).toBe(0)
  })

  it('a respawn asks too', async () => {
    await chained()
    S().cancelCloud()
    const { genesisId } = S()
    const refused = S().respawn().then(() => null, (e: Error) => e.message)
    await answer('resume')
    expect(await refused).toMatch(/paid ride/)
    expect(S().genesisId).toBe(genesisId)
    finish(job())
    await landed(2)
    expect(lost()).toBe(0)
  })
})

describe('the question never traps anyone', () => {
  it('HOSAKA failed the job and refunded it: no question, the step goes on', async () => {
    await chained()
    S().cancelCloud()
    finish(job(), 'failed')
    await step()
    await vi.waitFor(() => expect(moves()).toBe(1))
    expect({ asking: asking(), lost: lost(), record: loadCloudJob(S().identity.pubkey) }).toEqual({ asking: null, lost: 0, record: null })
  })

  it('HOSAKA no longer knows the job: no question', async () => {
    await chained()
    S().cancelCloud()
    api.getJob.mockRejectedValue(new HosakaError(404, 'not_found', 'no such job'))
    await step()
    await vi.waitFor(() => expect(moves()).toBe(1))
    expect(asking()).toBeNull()
  })

  it('HOSAKA does not answer, or is down: the question comes up all the same, and FORFEIT works', async () => {
    for (const how of ['silent', 'down'] as const) {
      await chained()
      const before = moves()
      S().cancelCloud()
      if (how === 'silent') api.getJob.mockReturnValue(new Promise(() => {}))
      else api.getJob.mockRejectedValue(new HosakaError(0, 'network', 'unreachable'))
      void step()
      await vi.waitFor(() => expect(asking()).not.toBeNull(), { timeout: LOOK_MS + 1500 })
      await answer('leave')
      await vi.waitFor(() => expect(moves()).toBe(before + 1))
      expect(lost()).toBe(0)
      if (how === 'down') break
      // A fresh chain for the second way.
      useWalk.getState().exit()
      hosaka.jobs.clear(); hosaka.charged = 0; left = 0
      useCyberspace.setState({ events: [], transit: null })
      await placeSpawn()
    }
  }, 20_000)

  it('HOSAKA says late that it failed: the question goes by itself and the step goes on', async () => {
    await chained()
    S().cancelCloud()
    let say: (j: HosakaJob) => void = () => {}
    api.getJob.mockReturnValue(new Promise((r) => { say = r }))
    void step()
    await vi.waitFor(() => expect(asking()).not.toBeNull(), { timeout: LOOK_MS + 1500 })
    job().status = 'failed'; hosaka.refunded++
    say(jobNow(job()))
    await vi.waitFor(() => expect(moves()).toBe(1))
    expect({ asking: asking(), lost: lost() }).toEqual({ asking: null, lost: 0 })
  }, 10_000)

  it('no paid ride, nothing asked: none at all, an unpaid invoice, one bound to a head you have left', async () => {
    await step()
    await vi.waitFor(() => expect(moves()).toBe(1))
    expect(api.getJob).not.toHaveBeenCalled()
    useWalk.getState().exit()
    useCyberspace.setState({ events: [], transit: null })
    await placeSpawn()
    await board()
    api.submitRide.mockResolvedValueOnce({ id: 'job-unpaid', status: 'awaiting_payment', cost_msats: COST, poll_token: 'tok', result: null, error: null, payment_required: true, deposit: { deposit_id: 'd', invoice: 'lnbc1', bolt11: fakeBolt11(COST), amount_msats: COST, expires_at: Math.floor(Date.now() / 1000) + 3600, status: 'pending' } })
    api.waitForDeposit.mockReturnValue(new Promise(() => {}))
    useHyperspace.setState({ destination: 105, tipHeight: 110 })
    void startHosakaRide({ fromHeight: 100, toHeight: 105, costMsats: COST, estSeconds: 60, estTime: '' } as never)
    await vi.waitFor(() => expect(S().cloud.status).toBe('awaiting_payment'))
    expect(paidRideHere()).toBeNull()
    S().cancelCloud()
    S().cancelTransit()
    const before = moves()
    await hop()
    await vi.waitFor(() => expect(moves()).toBe(before + 1))
    expect(asking()).toBeNull()
  })

  it('never in /demo', async () => {
    await chained()
    S().cancelCloud()
    expect(paidRideHere()).not.toBeNull()
    useDemo.setState({ active: true })
    expect(paidRideHere()).toBeNull()
    useDemo.setState({ active: false })
    expect(paidRideHere()).not.toBeNull()
  })

  for (const [where, on, off] of [
    ['the newcomer view', () => useNewcomer.setState({ record: { stage: 'newcomer', choice: 'newcomer', seen: [] } as never }), () => {}],
    ['the tour, taken again', () => useTutorial.setState({ active: true }), () => useTutorial.setState({ active: false })],
  ] as const) {
    for (const [what, move] of Object.entries(MOVES)) {
      it(`in ${where}: ${what} asks the same question, and RESUME rides`, async () => {
        await chained()
        S().cancelCloud()
        const was = useNewcomer.getState().record
        on()
        try {
          // MAIN and VIEW here too, as everywhere (store/modeOrder.ts).
          expect(customModesApply()).toBe(true)
          await move()
          await vi.waitFor(() => expect(asking()).not.toBeNull())
          expect({ moves: moves(), kept: kept(), lost: lost() }).toEqual({ moves: 0, kept: 1, lost: 0 })
          await answer('resume')
          finish(job())
          await landed(2)
          expect({ moves: moves(), lost: lost() }).toEqual({ moves: 0, lost: 0 })
        } finally { off(); useNewcomer.setState({ record: was }) }
      })
    }
  }

  it('another identity signed in while it is up: it goes, and signs nothing', async () => {
    await chained()
    S().cancelCloud()
    const before = S().events.length
    void hop()
    await vi.waitFor(() => expect(asking()).not.toBeNull())
    const me = S().identity
    useCyberspace.setState({ identity: { pubkey: '9'.repeat(64), npub: '' } })
    expect(asking()).toBeNull()
    await quiet()
    expect(S().events).toHaveLength(before)
    useCyberspace.setState({ identity: me })
    expect(kept()).toBe(1)
  })
})

describe('around it', () => {
  it('a ride HOSAKA failed, in GO: the steps after it are signed at once', async () => {
    await board()
    await ride(100, 105)
    finish(job())
    await landed(1)
    await vi.waitFor(() => expect(S().cloud.status).toBe('idle'))
    useWalk.getState().enter()
    await ride(105, 107)
    finish(job(), 'failed')
    await vi.waitFor(() => expect(S().cloud.status).toBe('error'), { timeout: 8000 })
    await step()
    await vi.waitFor(() => expect(moves()).toBe(1))
    expect({ asking: asking(), lost: lost() }).toEqual({ asking: null, lost: 0 })
  })

  it('CANCEL and FORFEIT while the signer still thinks, then it says yes: you are not moved by a ride you gave up', async () => {
    await chained()
    const signer = slowSigner()
    finish(job())
    await vi.waitFor(() => expect(signer.asked()).toBe(true))
    // Under way, no move is taken at all (useCyberspace.ts commitToward): let go first.
    S().cancelCloud()
    void hop()
    await vi.waitFor(() => expect(asking()).not.toBeNull())
    useCyberspace.setState({ signEvent: realSign })
    await answer('leave')
    await vi.waitFor(() => expect(moves()).toBe(1))
    await signer.yes()
    expect({ ridden: ridden(), moves: moves(), lost: lost() }).toEqual({ ridden: 1, moves: 1, lost: 0 })
  })

  it('CANCEL and RESUME while the signer still thinks: ridden once', async () => {
    await chained()
    const signer = slowSigner()
    finish(job())
    await vi.waitFor(() => expect(signer.asked()).toBe(true))
    // Under way, no move is taken at all (useCyberspace.ts commitToward): let go first.
    S().cancelCloud()
    void hop()
    await answer('resume')
    await signer.yes()
    expect({ ridden: ridden(), moves: moves(), lost: lost() }).toEqual({ ridden: 2, moves: 0, lost: 0 })
  })

  it('CANCEL with the order out: the answer is waited for, and the ride kept', async () => {
    const say = await orderOut()
    S().cancelCloud()
    expect(kept()).toBe(0)
    say()
    await vi.waitFor(() => expect(kept()).toBe(1))
    S().cancelTransit()
    await step()
    await answer('resume')
    finish(job())
    await landed(1)
    expect({ lost: lost(), charged: hosaka.charged }).toEqual({ lost: 0, charged: 1 })
  })

  it('CANCEL with the order out, a step before the answer: asked, and FORFEIT forgets the late answer', async () => {
    const say = await orderOut()
    S().cancelCloud()
    S().cancelTransit()
    void step()
    await vi.waitFor(() => expect(asking()).not.toBeNull(), { timeout: LOOK_MS + 1500 })
    expect(moves()).toBe(0)
    asking()!.answer('leave')
    left++
    await vi.waitFor(() => expect(moves()).toBe(1))
    say()
    await quiet()
    expect({ record: loadCloudJob(S().identity.pubkey), lost: lost() }).toEqual({ record: null, lost: 0 })
  }, 10_000)

  it('RESUME with the order out, and it comes back unpaid: said, and what to look at', async () => {
    const say = await orderOut(false)
    S().cancelCloud()
    useToast.setState({ failure: null })
    resumePaidRide()
    await quiet(20)
    expect(card()).toBeNull()
    say()
    await vi.waitFor(() => expect(card()).toEqual({ label: 'YOUR RIDE DID NOT HAPPEN', meta: 'HOSAKA did not finish it. Check your HOSAKA balance before you try again.' }))
    expect(kept()).toBe(0)
  })

  it('RESUME with the order out, then FORFEIT: nothing failed, so nothing is said', async () => {
    const say = await orderOut()
    S().cancelCloud()
    useToast.setState({ failure: null })
    resumePaidRide()
    forfeitPaidRide()
    left++
    say()
    await quiet()
    expect({ card: card(), record: loadCloudJob(S().identity.pubkey), lost: lost() }).toEqual({ card: null, record: null, lost: 0 })
  })

  it('the answer comes while you look at another player: the ride is kept, nothing asked, and the step let go', async () => {
    const say = await orderOut()
    S().cancelCloud()
    S().cancelTransit()
    const said = askPaidRide()
    useCyberspace.setState({ spectate: {} as never })
    say()
    expect(await said).toBe('stay')
    useCyberspace.setState({ spectate: null })
    expect({ asking: asking(), kept: kept(), lost: lost() }).toEqual({ asking: null, kept: 1, lost: 0 })
  })

  it('CANCEL before the order left (the signer had not signed it) buys nothing and asks nothing', async () => {
    await board()
    api.submitRide.mockImplementationOnce((_p: string, _f: number, _t: number, signal: AbortSignal) => new Promise((_, reject) => { signal.addEventListener('abort', () => reject(new DOMException('aborted', 'AbortError'))) }))
    useHyperspace.setState({ destination: 105, tipHeight: 110 })
    void startHosakaRide({ fromHeight: 100, toHeight: 105, costMsats: COST, estSeconds: 60, estTime: '' } as never)
    await vi.waitFor(() => expect(api.submitRide).toHaveBeenCalled())
    S().cancelCloud()
    S().cancelTransit()
    await hop()
    await vi.waitFor(() => expect(moves()).toBe(1))
    expect({ asking: asking(), charged: hosaka.charged }).toEqual({ asking: null, charged: 0 })
  })

  it('an invoice that settles after another tab moved you: the job is not started, so nothing is spent on it', async () => {
    await board()
    api.submitRide.mockResolvedValueOnce({ id: 'job-unpaid', status: 'awaiting_payment', cost_msats: COST, poll_token: 'tok', result: null, error: null, payment_required: true, deposit: { deposit_id: 'd', invoice: 'lnbc1', bolt11: fakeBolt11(COST), amount_msats: COST, expires_at: Math.floor(Date.now() / 1000) + 3600, status: 'pending' } })
    let settle: (d: unknown) => void = () => {}
    api.waitForDeposit.mockReturnValue(new Promise((r) => { settle = r }))
    useHyperspace.setState({ destination: 105, tipHeight: 110 })
    void startHosakaRide({ fromHeight: 100, toHeight: 105, costMsats: COST, estSeconds: 60, estTime: '' } as never)
    await vi.waitFor(() => expect(S().cloud.status).toBe('awaiting_payment'))
    const was = S().prevEventId
    useCyberspace.setState({ prevEventId: 'ee'.repeat(32) })
    settle({ deposit_id: 'd', status: 'settled', amount_msats: COST })
    await vi.waitFor(() => expect(S().cloud.status).toBe('error'))
    expect(api.startJob).not.toHaveBeenCalled()
    expect(S().cloud.rideError).toMatch(/not started.*on your HOSAKA balance/)
    useCyberspace.setState({ prevEventId: was })
  })

  it('the real HOSAKA client says an order left only once it is signed, as it goes', async () => {
    const { createHosaka } = await vi.importActual<typeof import('../../lib/hosaka')>('../../lib/hosaka')
    const log: string[] = []
    let signed: () => void = () => {}
    const sign = async (t: Parameters<typeof realSign>[0]): Promise<NostrEvent> => { log.push('asked'); await new Promise<void>((r) => { signed = r }); return realSign(t) as Promise<NostrEvent> }
    const answer = { id: 'j', status: 'computing', cost_msats: COST, poll_token: 'tok', result: null, error: null }
    const client = createHosaka({ apiUrl: 'http://127.0.0.1:9', sign, fetch: (async () => { log.push('fetch'); return new Response(JSON.stringify(answer), { status: 200 }) }) } as never)
    const order = client.submitRide('ab'.repeat(32), 100, 105, undefined, () => log.push('sent'))
    await vi.waitFor(() => expect(log).toEqual(['asked']))
    signed()
    await order
    expect(log).toEqual(['asked', 'sent', 'fetch'])
    // Let go while the signer thinks: HOSAKA never hears of it.
    log.length = 0
    const stopIt = new AbortController()
    const dropped = client.submitRide('cd'.repeat(32), 100, 105, stopIt.signal, () => log.push('sent')).catch((e: Error) => e.name)
    await vi.waitFor(() => expect(log).toEqual(['asked']))
    stopIt.abort()
    signed()
    await dropped
    expect(log).toEqual(['asked'])
    // Another identity signed in meanwhile: it is never asked to sign for this order.
    log.length = 0
    expect(await client.submitRide('ef'.repeat(32), 100, 105, undefined, () => log.push('sent'), () => false).catch((e: { code?: string }) => e.code)).toBe('aborted')
    expect(log).toEqual([])
  })

  /** What another tab's save sounds like here. */
  const hear = (key: string, newValue: string | null = null): void => { for (const f of (globalThis as unknown as { heard: Array<(e: { key: string | null; newValue?: string | null }) => void> }).heard) f({ key, newValue }) }

  it('given up in another tab: this one lets go of it, and asks nothing', async () => {
    await chained()
    S().cancelCloud()
    clearCloudJob(S().identity.pubkey, job().id)
    left++
    hear('onosendai:cloudJob')
    expect(S().cloud).toMatchObject({ status: 'idle', job: null })
    expect({ ridden: ridden(), lost: lost() }).toEqual({ ridden: 1, lost: 0 })
    await hop()
    await vi.waitFor(() => expect(moves()).toBe(1))
    expect(asking()).toBeNull()
  })

  // The question up in two tabs. `said`: what the other tab's answer leaves for this one to hear.
  const TOLD: Record<string, () => void> = {
    'FORFEIT in the other tab': () => { clearCloudJob(S().identity.pubkey, job().id); left++; hear('onosendai:cloudJob') },
    'FORFEIT in the other tab, heard only as you answer': () => { clearCloudJob(S().identity.pubkey, job().id); left++; asking()!.answer('leave') },
    'RESUME in the other tab': () => { hear('onosendai:paidRideAnswer', JSON.stringify({ pubkey: S().identity.pubkey, head: S().prevEventId, at: 1 })) },
  }
  for (const [how, told] of Object.entries(TOLD)) {
    for (const [what, move] of Object.entries(MOVES)) {
      for (const holds of ['holds the ride too', 'only read it from the device'] as const) {
        it(`two tabs, ${what}, this tab ${holds}; ${how}: the question closes here and the move is never signed`, async () => {
          await chained()
          S().cancelCloud()
          if (holds !== 'holds the ride too') useCyberspace.setState({ cloud: { ...S().cloud, job: null, message: null } })
          const before = S().events.length
          await move()
          await vi.waitFor(() => expect(asking()).not.toBeNull())
          told()
          expect(asking()).toBeNull()
          await quiet(400)
          expect({ signed: S().events.length - before, lost: lost(), queue: useWalk.getState().queue }).toEqual({ signed: 0, lost: 0, queue: [] })
        })
      }
    }
  }

  it('a hop let go in another tab is let go here too', async () => {
    const job = { version: 1, jobId: 'hop-1', pollToken: 't', action: 'hop', pubkey: S().identity.pubkey, prevEventId: S().prevEventId, stage: 'computing' }
    useCyberspace.setState({ cloud: { ...S().cloud, status: 'error', job: job as never } })
    hear('onosendai:cloudJob')
    expect(S().cloud).toMatchObject({ status: 'idle', job: null })
  })

  it('the question is about one ride: signed in as another player with a ride of their own, it closes, and both rides stay kept', async () => {
    await chained()
    S().cancelCloud()
    const first = S().identity
    const record = loadCloudJob(first.pubkey)!
    const other = '9'.repeat(64)
    saveCloudJob({ ...record, jobId: 'job-other', pubkey: other })
    void hop()
    await vi.waitFor(() => expect(asking()).not.toBeNull())
    const stale = asking()!
    const before = S().events.length
    // The same chain under the other name: only whose ride it is differs.
    useCyberspace.setState({ identity: { pubkey: other, npub: '' } })
    expect(asking()).toBeNull()
    stale.answer('leave')
    await quiet()
    expect({ first: loadCloudJob(first.pubkey)?.jobId, other: loadCloudJob(other)?.jobId, signed: S().events.length - before }).toEqual({ first: record.jobId, other: 'job-other', signed: 0 })
    useCyberspace.setState({ identity: first })
    clearCloudJob(other)
  })

  it('an answer about another ride, or for another player, closes nothing here', async () => {
    await chained()
    S().cancelCloud()
    await hop()
    await vi.waitFor(() => expect(asking()).not.toBeNull())
    hear('onosendai:paidRideAnswer', JSON.stringify({ pubkey: S().identity.pubkey, head: 'ab'.repeat(32) }))
    hear('onosendai:paidRideAnswer', JSON.stringify({ pubkey: 'cd'.repeat(32), head: S().prevEventId }))
    hear('onosendai:paidRideAnswer', 'not json')
    hear('onosendai:cloudJob')
    expect(asking()).not.toBeNull()
    await answer('leave')
    await vi.waitFor(() => expect(moves()).toBe(1))
  })

  it('RESUME and FORFEIT are told to the other tabs, the ✕ is not', async () => {
    const set = vi.spyOn(localStorage, 'setItem')
    const told = (): number => set.mock.calls.filter(([k]) => k === 'onosendai:paidRideAnswer').length
    try {
      await chained()
      S().cancelCloud()
      await hop()
      await answer('aside')
      expect(told()).toBe(0)
      await hop()
      await answer('leave')
      expect(told()).toBe(1)
      expect(localStorage.getItem('onosendai:paidRideAnswer')).toBeNull()
    } finally { set.mockRestore() }
  })

  it('another identity signed in with the order out: the ride is kept for the one who paid', async () => {
    const say = await orderOut()
    const payer = S().identity
    const paidFrom = S().prevEventId
    await S().useNsec(nip19.nsecEncode(new Uint8Array(32).fill(7)))
    await vi.waitFor(() => expect(S().identity.pubkey).not.toBe(payer.pubkey))
    const now = S().identity.pubkey
    say()
    await vi.waitFor(() => expect(loadCloudJob(payer.pubkey)).toMatchObject({ jobId: job().id, prevEventId: paidFrom, pubkey: payer.pubkey }))
    expect({ theirs: loadCloudJob(now), shown: S().cloud.job, asking: asking() }).toEqual({ theirs: null, shown: null, asking: null })
  })

  it('the tour\'s bar: CANCEL tapped twice never leaves the line; EXIT asks again while a paid ride is kept', async () => {
    const was = useNewcomer.getState().record
    useNewcomer.setState({ record: { stage: 'newcomer', choice: 'newcomer', seen: [] } as never })
    try {
      await board()
      await ride(100, 105)
      const m = await mount(createElement(HyperspaceBar))
      await m.press('CANCEL')
      await m.press('EXIT')
      expect({ boarded: S().transit !== null, kept: kept() }).toEqual({ boarded: true, kept: 1 })
      expect(m.buttons('EXIT?')).toHaveLength(1)
      await quiet(450)
      await m.press('EXIT?')
      expect({ boarded: S().transit !== null, kept: kept(), lost: lost() }).toEqual({ boarded: false, kept: 1, lost: 0 })
      await m.unmount()
    } finally { useNewcomer.setState({ record: was }) }
  })

  it('the bar: with nothing paid, EXIT takes its two presses and leaves the line', async () => {
    await board()
    const m = await mount(createElement(RideBarLine))
    await m.press('EXIT')
    await quiet(450)
    await m.press('EXIT?')
    expect(S().transit).toBeNull()
    await m.unmount()
  })
})

describe('RIDE VIA HOSAKA in GO with a step from the stop still on its way', () => {
  /** At block 105 in GO, one step pressed and its proof computing: `answer` lets it finish. */
  const stepping = async (): Promise<{ answer: () => void; stop: () => void }> => {
    await board()
    await ride(100, 105)
    finish(job())
    await vi.waitFor(() => expect(kindOf(head())).toBe('hyperjump'))
    await vi.waitFor(() => expect(S().cloud.status).toBe('idle'))
    useTerrain.setState({ active: true })
    useWalk.getState().enter()
    const held: unknown[] = []
    const real = worker.answer
    worker.answer = (req) => { held.push(req) }
    useWalk.getState().press('right'); useWalk.getState().settle()
    await vi.waitFor(() => expect({ held: held.length, proof: S().proof.status }).toEqual({ held: 1, proof: 'computing' }))
    const off = watchMainOrView(() => Promise.resolve())
    return { answer: () => { worker.answer = real; for (const r of held.splice(0)) real(r) }, stop: () => { off(); useTerrain.setState({ active: false }) } }
  }

  it('it says why and buys nothing; GO goes on, and the step lands', async () => {
    const go = await stepping()
    try {
      useHyperspace.setState({ destination: 107, tipHeight: 110 })
      await startHosakaRide({ fromHeight: 105, toHeight: 107, costMsats: COST, estSeconds: 60, estTime: '' } as never)
      await quiet()
      expect({ why: useRideRun.getState().error, hosaka: useRideRun.getState().hosaka, walking: S().walking, go: useTerrain.getState().active, proof: S().proof.status, charged: hosaka.charged })
        .toEqual({ why: 'A move is computing. Let it finish or cancel it first.', hosaka: false, walking: true, go: true, proof: 'computing', charged: 1 })
      go.answer()
      await vi.waitFor(() => expect(moves()).toBe(1))
    } finally { go.stop() }
  })

  it('GO ending for a ride ends the step\'s proof with it, so nothing waits on it; the step lands once the ride is let go', async () => {
    const go = await stepping()
    try {
      useRideRun.setState({ hosaka: true })
      await vi.waitFor(() => expect(S().walking).toBe(false))
      expect(S().proof.status).not.toBe('computing')
      go.answer()
      await quiet()
      expect(moves()).toBe(0)
      useRideRun.setState({ hosaka: false })
      await vi.waitFor(() => expect(moves()).toBe(1), { timeout: 10_000 })
    } finally { go.stop() }
  })
})

describe('RIDE PAID, the bar of a ride kept', () => {
  for (const from of ['chained from a stop', 'from a boarding'] as const) {
    for (const [how, halt] of Object.entries(STOPS)) {
      const stopped = async () => {
        if (from === 'chained from a stop') await chained()
        else { await board(); await ride(100, 105) }
        const m = await mount(createElement(RideBarLine))
        await halt()
        ;(globalThis as unknown as { heard: Array<(e: { key: string | null }) => void> }).heard.forEach((h) => h({ key: 'onosendai:cloudJob' }))
        await quiet()
        expect({ paid: m.says('RIDE PAID'), resume: m.buttons('RESUME').length, forfeit: m.buttons('FORFEIT').length, cancel: m.buttons('CANCEL').length + m.buttons('EXIT').length }).toEqual({ paid: true, resume: 1, forfeit: 1, cancel: 0 })
        expect(rideUnderWay(S())).toBe(false)
        return m
      }

      it(`${from}; ${how}: RESUME, and it is ridden, paid for once`, async () => {
        const m = await stopped()
        const n = hosaka.charged
        await m.press('RESUME')
        finish(job())
        await landed(n)
        await quiet()
        expect({ charged: hosaka.charged, lost: lost(), kept: kept(), paid: m.says('RIDE PAID') }).toEqual({ charged: n, lost: 0, kept: 0, paid: false })
        await m.unmount()
      })

      it(`${from}; ${how}: FORFEIT gives it up on its second press only, and the next step is signed unasked`, async () => {
        const m = await stopped()
        await m.press('FORFEIT')
        expect(kept()).toBe(1)
        // A double tap is one press.
        await m.press('FORFEIT?')
        expect(kept()).toBe(1)
        await quiet(450)
        await m.press('FORFEIT?')
        left++
        expect({ kept: kept(), lost: lost(), record: loadCloudJob(S().identity.pubkey), paid: m.says('RIDE PAID') }).toEqual({ kept: 0, lost: 0, record: null, paid: false })
        await step()
        await vi.waitFor(() => expect(moves()).toBe(1))
        expect(asking()).toBeNull()
        await m.unmount()
      })
    }
  }

  it('CANCEL with the order out, from the panel: GO goes on at once, a step asks, and the ride HOSAKA answers with is kept', async () => {
    const say = await orderOut()
    S().cancelCloud()
    expect({ under: rideUnderWay(S()), boarded: S().transit !== null }).toEqual({ under: false, boarded: false })
    say()
    await vi.waitFor(() => expect(kept()).toBe(1))
    const m = await mount(createElement(RideBarLine))
    expect(m.says('RIDE PAID')).toBe(true)
    await m.unmount()
    expect(lost()).toBe(0)
  })

  it('another identity signs in while a ride is proved here: that ride ends with the one it was for', async () => {
    await chained()
    S().cancelCloud()
    useRideRun.setState({ hosaka: true })
    // The signer stays the real one's, so the name goes back too: the tests after this one sign.
    const { identity } = S()
    try {
      useCyberspace.setState({ identity: { pubkey: 'b'.repeat(64), npub: '' } as never })
      expect(useRideRun.getState().hosaka).toBe(false)
    } finally { useCyberspace.setState({ identity }) }
  })
})

// The question is a modal (hud/PaidRideAsk.tsx), and a modal closes the controls.
addWalkInputCloser(() => usePaidRideAsk.getState().ask !== null)

describe('a ride from a ship\'s seat', () => {
  let over: () => void = () => {}
  /** The cockpit and the ride's display on screen at once, or a seat kept through a ride. */
  const wrong: string[] = []
  beforeEach(() => {
    useNewcomer.setState({ record: { seen: [] } })
    useTutorial.setState({ active: false })
    expect(customModesApply()).toBe(true)
    wrong.length = 0
    const land = flying()
    const main = watchMainOrView(() => Promise.resolve())
    const look = setInterval(() => {
      if (rideUnderWay(S()) && seat() !== 'out') wrong.push(`${seat()} during a ride`)
      if (rideScreenNow() !== 'off' && seat().startsWith('step')) wrong.push(`${seat()} under the ride's display`)
    }, 5)
    over = () => { clearInterval(look); main(); land() }
  })
  afterEach(() => { over(); expect(wrong).toEqual([]) })

  const soon = <T,>(f: () => T, timeout = 12_000): Promise<T> => vi.waitFor(f, { timeout })
  const speed = async (): Promise<number> => { const z = S().cursor.z; await quiet(300); return Math.abs(Number(z - S().cursor.z)) }
  /** Cruising, with what it flew not on the chain yet. */
  const cruise = async (): Promise<void> => { sit(3); await quiet(600); expect(seat()).toBe('step 3'); expect(await speed()).toBeGreaterThan(1) }
  /** GO again, on foot: a step lands, and the ship is there to sit in. */
  const goesOn = async (): Promise<void> => {
    await soon(() => expect({ mode: currentPadMode(), seat: seat() }).toEqual({ mode: 'terrain', seat: 'out' }))
    const n = moves()
    useWalk.getState().press('away'); useWalk.getState().settle()
    await soon(() => expect(moves()).toBeGreaterThan(n))
    expect(enterShip(SAILFIN)).toBe(true)
    setThrottle(1)
    await quiet(300)
    expect(await speed()).toBeGreaterThan(1)
  }
  /** At block 105 after a ride, in GO. */
  const atStop = async (): Promise<void> => {
    await board()
    await ride(100, 105)
    finish(job())
    await soon(() => expect(kindOf(head())).toBe('hyperjump'))
    await soon(() => expect({ cloud: S().cloud.status, mode: currentPadMode() }).toEqual({ cloud: 'idle', mode: 'terrain' }))
    useHyperspace.setState({ destination: 107, tipHeight: 110 })
  }
  const viaHosaka = (from: number, to: number): Promise<void> => startHosakaRide({ fromHeight: from, toHeight: to, costMsats: COST, estSeconds: 60, estTime: '' } as never)

  for (const behind of [false, true]) {
    it(`BOARD while cruising${behind ? ', from behind the ship' : ''}: it stops, what it flew lands, and you board from there; RIDE lands you in GO`, async () => {
      useHyperspace.setState({ destination: 105, tipHeight: 110 })
      await cruise()
      if (behind) useFollowView.setState({ on: true })
      const pressed = boardFromAnywhere()
      expect(seat()).toBe('step 0')
      await pressed
      expect({ why: useRideRun.getState().error, on: kindOf(head()) }).toEqual({ why: null, on: 'enter-hyperspace' })
      expect(moves()).toBeGreaterThan(0)
      await soon(() => expect({ seat: seat(), screen: rideScreenNow() }).toEqual({ seat: 'out', screen: 'home' }))
      await ride(100, 105)
      finish(job())
      await landed(1)
      await goesOn()
      expect({ charged: hosaka.charged, lost: lost() }).toEqual({ charged: 1, lost: 0 })
    })
  }

  it('BOARD while cruising, with a signer that takes its time: you board all the same', async () => {
    useHyperspace.setState({ destination: 105, tipHeight: 110 })
    await cruise()
    useCyberspace.setState({ signEvent: async (t) => { if (kindOf(t as NostrEvent) === 'enter-hyperspace') await quiet(1500); return realSign(t) } })
    await boardFromAnywhere()
    expect({ why: useRideRun.getState().error, on: kindOf(head()) }).toEqual({ why: null, on: 'enter-hyperspace' })
    useCyberspace.setState({ signEvent: realSign })
    await soon(() => expect(seat()).toBe('out'))
    expect(S().transit).not.toBeNull()
  })

  for (const [what, act] of Object.entries({
    'BOARD again, and the throttle pushed': () => { void boardFromAnywhere(); setThrottle(3) },
    'got out of': () => exitShip(),
    'the window out of focus': () => shipPageAway(),
  })) {
    it(`BOARD while cruising, and while the ship still slows down: ${what}; you board, once`, async () => {
      useHyperspace.setState({ destination: 105, tipHeight: 110 })
      await cruise()
      const pressed = boardFromAnywhere()
      await quiet(60)
      act()
      await pressed
      expect(useRideRun.getState()).toMatchObject({ error: null, boarding: false })
      expect(S().events.filter((e) => kindOf(e) === 'enter-hyperspace').length).toBe(1)
      expect(S().transit).not.toBeNull()
      await soon(() => expect(seat()).toBe('out'))
    })
  }

  it('the wait for a ship that never comes to rest ends all the same', async () => {
    await cruise()
    const from = performance.now()
    pushSide(1)
    const hold = setInterval(() => pushSide(1), 5)
    await shipAtRest(400)
    clearInterval(hold)
    expect(performance.now() - from).toBeLessThan(2000)
  })

  it('BOARD the signer declines: still in the seat, at the controls, stopped', async () => {
    useHyperspace.setState({ destination: 105, tipHeight: 110 })
    await cruise()
    await quiet(200)
    setThrottle(0)
    await soon(() => expect(moves()).toBeGreaterThan(0), 20_000)
    useCyberspace.setState({ signEvent: async () => { throw new Error('user rejected') } })
    await boardFromAnywhere()
    expect(useRideRun.getState().error).not.toBeNull()
    expect({ seat: seat(), mode: currentPadMode() }).toEqual({ seat: 'step 0', mode: 'terrain' })
    useCyberspace.setState({ signEvent: realSign })
    setThrottle(1)
    await quiet(300)
    expect(await speed()).toBeGreaterThan(1)
  })

  it('BOARD from a free VIEW: parked until it is answered; declined, RECALL is the controls again', async () => {
    useHyperspace.setState({ destination: 105, tipHeight: 110 })
    sit()
    openFreeView()
    expect(seat()).toBe('parked')
    useCyberspace.setState({ signEvent: async () => { throw new Error('user rejected') } })
    await boardFromAnywhere()
    expect(seat()).toBe('parked')
    useCyberspace.setState({ signEvent: realSign })
    recall()
    expect(seat()).toBe('step 0')
    openFreeView()
    await boardFromAnywhere()
    expect({ seat: seat(), on: S().transit !== null, screen: rideScreenNow() }).toEqual({ seat: 'out', on: true, screen: 'view' })
    S().cancelTransit()
    recall()
    await goesOn()
  })

  for (const from of ['the seat', 'the seat, just flying off', 'a free VIEW'] as const) {
    it(`RIDE VIA HOSAKA at a station, from ${from}: out for the ride, paid once, and on in GO`, async () => {
      await atStop()
      sit(from === 'the seat, just flying off' ? 3 : 0)
      if (from !== 'the seat') await quiet(200)
      if (from === 'a free VIEW') openFreeView()
      const pressed = viaHosaka(105, 107)
      expect(seat()).not.toBe('step 3')
      await soon(() => expect(hosaka.charged).toBe(2))
      await soon(() => expect(seat()).toBe('out'))
      await soon(() => expect(S().cloud.status).toBe('computing'))
      finish(job())
      await pressed
      await landed(2)
      expect(S().position).toEqual((({ x, y, z }) => ({ x, y, z }))(coordToXyz(stop(107).coordExact)))
      if (from === 'a free VIEW') { expect(currentPadMode()).toBe('view'); recall() }
      await goesOn()
      expect({ charged: hosaka.charged, lost: lost() }).toEqual({ charged: 2, lost: 0 })
    })
  }

  for (const when of ['before anything of the flight is on its way', 'with a step of it at the signer', 'with a step of it still proved'] as const) {
    it(`RIDE VIA HOSAKA just flying off, the signer slow, ${when}: nothing lands under the ride, and nothing paid is lost`, async () => {
      await atStop()
      sit(3)
      await quiet(300)
      let asked = 0
      useCyberspace.setState({ signEvent: async (t) => { asked++; await quiet(1200); return realSign(t) } })
      const real = worker.answer
      const held: unknown[] = []
      if (when === 'with a step of it still proved') worker.answer = (req) => { held.push(req) }
      if (when !== 'before anything of the flight is on its way') {
        useWalk.getState().settle()
        await soon(() => expect(when === 'with a step of it at the signer' ? asked : held.length).toBeGreaterThan(0))
      }
      const pressed = viaHosaka(105, 107)
      await quiet(300)
      worker.answer = real
      for (const r of held.splice(0)) real(r)
      await quiet(2500)
      expect(lost()).toBe(0)
      if (hosaka.charged === 1) {
        // Refused before anything was bought: the reason is said, and the ship stands.
        expect(useRideRun.getState().error).not.toBeNull()
        expect(seat()).toBe('step 0')
      } else {
        expect({ moves: moves(), kept: kept() }).toEqual({ moves: 0, kept: 1 })
        finish(job())
        // Longer than landed() waits: this signer takes over a second.
        await soon(() => expect(ridden()).toBe(2))
      }
      await pressed
      useCyberspace.setState({ signEvent: realSign })
      expect({ over: hosaka.charged - ridden(), lost: lost() }).toEqual({ over: 0, lost: 0 })
    })
  }

  it('RIDE HERE just flying off: nothing lands while it is proved', async () => {
    await atStop()
    sit(3)
    await quiet(300)
    const proving = vi.spyOn(ridePool, 'computeRideProof').mockImplementation((_job, _progress, signal) => new Promise((_, reject) => { signal?.addEventListener('abort', () => reject(new Error('aborted'))) }))
    const at = head().id
    void startRide()
    await soon(() => expect(useRideRun.getState().progress).not.toBeNull())
    await quiet(2500)
    expect({ head: head().id === at, seat: seat(), why: useRideRun.getState().error }).toEqual({ head: true, seat: 'out', why: null })
    endRide()
    proving.mockRestore()
    await soon(() => expect(rideUnderWay(S())).toBe(false))
  })

  it('RIDE HERE at a station, from a free VIEW: out for the ride, and on in GO after CANCEL', async () => {
    await atStop()
    sit()
    openFreeView()
    // Proving until it is let go.
    const proving = vi.spyOn(ridePool, 'computeRideProof').mockImplementation((_job, _progress, signal) => new Promise((_, reject) => { signal?.addEventListener('abort', () => reject(new Error('aborted'))) }))
    void startRide()
    await soon(() => expect(useRideRun.getState().progress).not.toBeNull())
    expect(proving).toHaveBeenCalled()
    expect(seat()).toBe('out')
    endRide()
    await soon(() => expect(rideUnderWay(S())).toBe(false))
    if (currentPadMode() === 'view') recall()
    proving.mockRestore()
    await goesOn()
  })

  for (const a of ['aside', 'leave', 'resume'] as const) {
    it(`flying off from a ride paid and kept: asked, stopped, nothing signed; ${a}`, async () => {
      await atStop()
      await ride(105, 107)
      S().cancelCloud()
      await soon(() => expect(currentPadMode()).toBe('terrain'))
      expect(kept()).toBe(1)
      const n = moves()
      await cruise()
      setThrottle(3)
      await soon(() => expect(asking()).not.toBeNull(), 20_000)
      await quiet(100)
      expect({ seat: seat(), signed: moves() - n, kept: kept(), lost: lost() }).toEqual({ seat: 'step 0', signed: 0, kept: 1, lost: 0 })
      await answer(a)
      if (a === 'resume') {
        finish(job())
        await landed(2)
        await goesOn()
      } else {
        expect(seat()).toBe('step 0')
        if (a === 'leave') await soon(() => expect(moves()).toBeGreaterThan(n))
        else { expect(kept()).toBe(1); await quiet(500); expect(moves()).toBe(n) }
        setThrottle(1)
        await quiet(300)
        expect(await speed()).toBeGreaterThan(1)
      }
      expect({ charged: hosaka.charged, lost: lost() }).toEqual({ charged: 2, lost: 0 })
    })
  }

  it('RESUME and FORFEIT on the ride\'s own bar, from the seat', async () => {
    await atStop()
    await ride(105, 107)
    S().cancelCloud()
    await soon(() => expect(currentPadMode()).toBe('terrain'))
    sit()
    resumePaidRide()
    await soon(() => expect({ seat: seat(), riding: rideUnderWay(S()) }).toEqual({ seat: 'out', riding: true }))
    S().cancelCloud()
    await soon(() => expect(currentPadMode()).toBe('terrain'))
    sit()
    forfeitPaidRide()
    left++
    expect({ seat: seat(), kept: kept() }).toEqual({ seat: 'step 0', kept: 0 })
    setThrottle(1)
    await quiet(300)
    expect(await speed()).toBeGreaterThan(1)
    await soon(() => expect(moves()).toBeGreaterThan(0), 20_000)
    expect(asking()).toBeNull()
  })

  it('the page closed with the ride under way, and opened again: the ride lands, and the tank is as you left it', async () => {
    useHyperspace.setState({ destination: 105, tipHeight: 110 })
    await cruise()
    await quiet(1500)
    await boardFromAnywhere()
    await soon(() => expect(seat()).toBe('out'))
    await quiet(50)
    const left = fuel()
    expect(left).toBeLessThan(TANK)
    await ride(100, 105)
    S().cancelCloud()
    expect(kept()).toBe(1)
    void S().resumeCloudJob()
    await soon(() => expect(rideUnderWay(S())).toBe(true))
    expect(seat()).toBe('out')
    finish(job())
    await landed(1)
    await soon(() => expect(currentPadMode()).toBe('terrain'))
    sit()
    expect(fuel()).toBe(left)
    expect(lost()).toBe(0)
  })
})
