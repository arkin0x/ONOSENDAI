import * as proofCapability from '../../lib/proofCapability'
/**
 * cloud.test.ts - a commit beyond this machine becomes a route whose paid
 * steps go to HOSAKA, funded once, and come back as signed events.
 *
 * The HOSAKA client is faked; everything else is real: the route planner
 * with two ceilings, the route quote and PAY gate, the single deposit written
 * to disk before its invoice is shown, the verifier (cyberspace-core computes
 * the "cloud" result at h13 so the checks are exact), the refusal when the
 * chain head moved, one step per commit of a mixed way, and finishProof signing
 * hops and sidesteps exactly as it would local ones. What would fail silently
 * otherwise: a cloud proof appended to a chain whose head moved, a deposit
 * paid but never claimed after a reload, or a cancelled flow landing late.
 */

import { provedFor } from '../fixtures/provedHop'
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
// Records from an earlier build name no HOSAKA: they belong to the default one (lib/cloud.ts providerOf), which here is this test's.
vi.stubEnv('VITE_HOSAKA_URL', 'http://fake')
import { movedOn } from '../../test/movedOn'

const { fake, storage } = vi.hoisted(() => {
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
  const fake = {
    apiUrl: 'http://fake',
    limits: vi.fn(), quote: vi.fn(), submitHop: vi.fn(), submitSidestep: vi.fn(), getJob: vi.fn(), startJob: vi.fn(),
    claimDeposit: vi.fn(), balance: vi.fn(), deposit: vi.fn(), waitForDeposit: vi.fn(), waitForJob: vi.fn(), provider: vi.fn(),
  }
  return { fake, storage }
})

vi.mock('../../lib/hosaka', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../lib/hosaka')>()
  return { ...actual, createHosaka: () => fake }
})

// No Worker under node: the local proof path is observed, not run.
vi.mock('../../lib/workers', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../lib/workers')>()
  return { ...actual, postProof: vi.fn(), cancelProof: vi.fn() }
})

import { cantorPair, computeHopProof, computeHopProofV2, computeSidestepProof, bytesToHex, deriveRegionKeys, encodeNonce, hexToBytes, intToBytesBE, sha256Hex, verifyHopLevel1 } from 'cyberspace-core'
import { useCalibration } from '../../lib/calibration'
import { loadCloudDeposit, loadCloudJob, saveCloudDeposit, saveCloudJob, type PendingCloudJob } from '../../lib/cloud'
import { wallSource } from '../../lib/movePlan'
import { hopTemplate, parseAction } from '../../lib/events'
import { HosakaError, idempotencyKeyFor, moveIdentity, type HosakaDeposit, type HosakaJob, type HosakaLimits } from '../../lib/hosaka'
import type { Position } from '../../lib/space'
import { postProof } from '../../lib/workers'
import { PROVIDER_FRESH_MS, useCyberspace } from '../useCyberspace'
import { placeSpawn } from '../fixtures/placeSpawn'
import { switchMode } from '../padMode'
import { useToast } from '../useToast'
import { useSecrets } from '../useSecrets'
import { fakeBolt11 } from '../fixtures/fakeBolt11'

const LIMITS: HosakaLimits = { max_hop_height: 25, max_sidestep_height: 29, hop_min_msats: 1000, deposit_min_msats: 1000, deposit_max_msats: 5e9, invoice_ttl_seconds: 3600, hop_proof_version: 2, hop_paused: false, hop_paused_reason: null }

/** What HOSAKA's completed hop job carries for this move (hop proof version 2, hosaka-api ha-1), proved here by core at h13. */
function hopResult(from: Position, to: Position, plane: 0 | 1, prev: string): Record<string, unknown> {
  const p = computeHopProofV2(from.x, from.y, from.z, to.x, to.y, to.z, plane, prev)
  const keys = deriveRegionKeys(p.regionN)
  const h = (a: bigint, b: bigint): number => (a === b ? 0 : (a ^ b).toString(2).length)
  return {
    seal: p.tags.proof, mn: p.tags.mn, mp: p.tags.mp, K: p.terrainK,
    region_n: { public_proof: keys.lookupIdHex, secret_key: bytesToHex(keys.locationDecryptionKey) },
    max_height: Math.max(h(from.x, to.x), h(from.y, to.y), h(from.z, to.z)), compute_msats: 1000,
  }
}

/** The old hop_n shape, as a hop that straddled HOSAKA's switch finishes on its old worker. */
function v1HopResult(from: Position, to: Position, plane: 0 | 1, prev: string): Record<string, unknown> {
  const p = computeHopProof(from.x, from.y, from.z, to.x, to.y, to.z, plane, prev, 20)
  const env = (n: bigint) => { const secret = sha256Hex(intToBytesBE(n)); return { public_proof: sha256Hex(hexToBytes(secret)), secret_key: secret } }
  return { hop_n: env(p.hopN), region_n: env(p.regionN), region_xy: env(cantorPair(p.cantorX, p.cantorY)), K: p.terrainK, max_height: 13, compute_msats: 1000 }
}

function sidestepResult(from: Position, to: Position, plane: 0 | 1, prev: string): Record<string, unknown> {
  const p = computeSidestepProof(from.x, from.y, from.z, to.x, to.y, to.z, plane, prev)
  const hex = (paths: Uint8Array[][]): string[][] => paths.map((q) => q.map(bytesToHex))
  return {
    proof_hash: p.proofHash, merkle_x: bytesToHex(p.merkleX), merkle_y: bytesToHex(p.merkleY), merkle_z: bytesToHex(p.merkleZ),
    openings: { x: hex(p.openings.x), y: hex(p.openings.y), z: hex(p.openings.z) }, mn: encodeNonce(p.nonce),
    lca_heights: p.lcaHeights, previous_event_id: prev, terrain_k: p.terrainK, region_m_hex: p.regionM.toString(16), compute_msats: 300,
  }
}

const quote = (action: 'hop' | 'sidestep', cost = 1000) => ({ action, cost_msats: cost, within_cap: true, cap: 25, max_height: 13, per_axis_heights: { x: 13, y: 0, z: 0 }, K: 7, tier: 'trivial', est_time: 'about 30 sec', est_seconds: 30, hint: null })
const funded = (id = 'job-1'): HosakaJob => ({ id, status: 'computing', cost_msats: 1000, poll_token: `tok-${id}`, result: null, error: null, payment_required: false, balance_debited: true })
const deposit = (id: string, status: HosakaDeposit['status'] = 'pending'): HosakaDeposit => ({
  deposit_id: id, status, amount_msats: 1000, bolt11: fakeBolt11(1000), payment_hash: 'h', created_at: 1, expires_at: Math.floor(Date.now() / 1000) + 3600, settled_at: null, settled_msats: null, preimage: null,
})
const completed = (result: unknown, id = 'job-1'): HosakaJob => ({ id, status: 'completed', cost_msats: 1000, result, error: null })

/** A promise the test resolves by hand. */
function deferred<T>(): { promise: Promise<T>; resolve: (v: T) => void; reject: (e: unknown) => void } {
  let resolve!: (v: T) => void
  let reject!: (e: unknown) => void
  const promise = new Promise<T>((res, rej) => { resolve = res; reject = rej })
  return { promise, resolve, reject }
}

/**
 * The cursor one h13 wall away from the avatar, on x. By default the avatar
 * is first stood on the leaf touching that wall: a step is HOSAKA's only
 * where this machine has none, so the crossing is the very next commit.
 * `atWall: false` stands it mid-block instead, an h12 hop short of the leaf.
 * (Earlier tests leave the avatar wherever their route ended, so both stand
 * it explicitly.)
 */
async function lineUpH13(atWall = true): Promise<Position> {
  const s = useCyberspace.getState()
  const block = (s.position.x >> 13n) << 13n
  const position = { ...s.position, x: atWall ? block + 4095n : block + 2053n }
  const cursor = { ...position, x: position.x ^ (1n << 12n) }
  // The chain stands there too, not only the avatar: a stand-in move already
  // on the relays, so the next move's c is where the avatar stands, as it is
  // outside a test (a signed cloud move must start where its job did).
  if (position.x !== s.position.x || position.y !== s.position.y || position.z !== s.position.z) {
    const last = s.events[s.events.length - 1]
    const ev = await s.signEvent(hopTemplate({
      createdAt: last.created_at + 1, genesisId: s.genesisId, previousId: s.prevEventId, prevCoordHex: s.coordHex(),
      to: position, plane: s.headPlane, proofHash: '0'.repeat(64), mn: '0'.repeat(16), mp: '00',
    }))
    useCyberspace.setState({ events: [...S().events, ev], prevEventId: ev.id, published: { ...S().published, [ev.id]: 'ok' } })
  }
  useCyberspace.setState({ position, cursor })
  return cursor
}

const S = useCyberspace.getState
const idle = (): Promise<void> => vi.waitFor(() => { expect(S().cloud.status).toBe('idle') }, { timeout: 5000 })

describe('cloud routes', () => {
  it('refuses an unverifiable cloud route before quoting, funding, or submitting', async () => {
    await lineUpH13()
    const bitLimit = vi.spyOn(proofCapability, 'bigintBitLimit').mockReturnValue(1_048_576)
    const issue = vi.spyOn(proofCapability, 'movementCapabilityIssue').mockReturnValue('This browser cannot verify this movement proof. Use Chrome or Chromium.')
    try {
      await S().commit()
      expect(S().proof.status).toBe('infeasible')
      expect(S().proof.message).toContain('cannot verify')
      expect(fake.quote).not.toHaveBeenCalled()
      expect(fake.submitHop).not.toHaveBeenCalled()
      expect(fake.balance).not.toHaveBeenCalled()
      expect(postProof).not.toHaveBeenCalled()
    } finally {
      bitLimit.mockRestore()
      issue.mockRestore()
    }
  })

  // A chain to route on: the page no longer signs a spawn on load.
  beforeAll(placeSpawn)
  beforeEach(() => {
    // This machine stops at h12 for hops AND sidesteps, so an h13 move has no local way and is
    // the cloud's (HOSAKA is used only when needed); the caps are already known.
    useCalibration.setState({ status: 'measured', hopHeight: 12, sidestepHeight: 12 })
    useCyberspace.setState({ cloud: { ...S().cloud, limits: LIMITS, status: 'idle', job: null, message: null }, cloudPrefs: { mode: 'auto', autoMaxSats: 100, apiUrl: 'http://fake', profile: 'cost' }, plan: null })
    for (const fn of Object.values(fake)) if (typeof fn === 'function' && 'mockReset' in fn) fn.mockReset()
    fake.limits.mockResolvedValue(LIMITS)
    fake.balance.mockResolvedValue({ pubkey: S().identity.pubkey, balance_msats: 5000, ledger: [] })
    vi.mocked(postProof).mockClear()
    storage.removeItem('onosendai:cloudJob')
    storage.removeItem('onosendai:cloudJob:kept')
    storage.removeItem('onosendai:cloudDeposit')
    storage.removeItem('onosendai:cloudDeposit:kept')
    storage.removeItem('onosendai:spent')
    storage.removeItem('onosendai:hosakaBalance')
    useCyberspace.setState({ cloud: { ...S().cloud, balance: null, balanceChecking: false, balanceError: null } })
    useCyberspace.setState({ spentMsats: 0 })
  })
  afterEach(() => {
    S().cancelPlan()
    S().cancelCloud()
    S().discardCloudJob()
  })

  it('a staged hop moves the avatar at once and takes the cubes when they land', async () => {
    useCyberspace.setState({ cloudPrefs: { ...S().cloudPrefs, profile: 'loot' } })
    const to = await lineUpH13()
    const head = S().prevEventId
    const from = S().position
    const hop = hopResult(from, to, S().plane, head)
    const cubes = [{ height: 13, secret_key: 'ab'.repeat(32), lookup_id: 'cd'.repeat(32) }]
    fake.quote.mockResolvedValue(quote('hop'))
    fake.submitHop.mockResolvedValue(funded())
    // First answer: the hop alone, the cubes still computing. Second: the cubes.
    fake.waitForJob
      .mockResolvedValueOnce({ id: 'job-1', status: 'computing', cost_msats: 1000, result: { ...hop, keys_pending: true, destination_keys: null }, error: null } as HosakaJob)
      .mockResolvedValueOnce(completed({ ...hop, keys_pending: false, destination_keys: cubes }))

    await S().commit()
    await idle()

    // The move landed on the staged answer, without waiting for the cubes.
    expect(S().position).toEqual(to)
    expect(fake.waitForJob).toHaveBeenCalledTimes(2)
    await vi.waitFor(() => { expect(useSecrets.getState().keys['cd'.repeat(32)]).toBeTruthy() })
    expect(useSecrets.getState().keys['cd'.repeat(32)].height).toBe(13)
    expect(storage.getItem('onosendai:cloudKeys')).toBeNull()
    expect(useToast.getState().toast?.label).toBe('1 REGION KEYS FROM HOSAKA')
  })

  it('a staged hop whose cubes fail keeps the move and says what came back', async () => {
    useCyberspace.setState({ cloudPrefs: { ...S().cloudPrefs, profile: 'loot' } })
    const to = await lineUpH13()
    const head = S().prevEventId
    const from = S().position
    const hop = hopResult(from, to, S().plane, head)
    fake.quote.mockResolvedValue(quote('hop'))
    fake.submitHop.mockResolvedValue(funded())
    fake.waitForJob
      .mockResolvedValueOnce({ id: 'job-1', status: 'computing', cost_msats: 1000, result: { ...hop, keys_pending: true, destination_keys: null }, error: null } as HosakaJob)
      .mockResolvedValueOnce(completed({ ...hop, keys_pending: false, destination_keys: null, keys_error: 'the pairing container died', keys_credit_msats: 2000 }))

    await S().commit()
    await idle()

    expect(S().position).toEqual(to)
    await vi.waitFor(() => { expect(useToast.getState().toast?.label).toBe('CUBES NOT COMPUTED') })
    expect(useToast.getState().toast?.meta).toContain('2 sats came back')
    expect(storage.getItem('onosendai:cloudKeys')).toBeNull()
  })

  it('carries HOSAKA\'s reuse into the quote, and says nothing when there is none', async () => {
    useCyberspace.setState({ cloudPrefs: { ...S().cloudPrefs, mode: 'auto', autoMaxSats: 0 } })
    const to = await lineUpH13()
    // A HOSAKA that holds one of this hop's axes already: the price and the
    // seconds it sends are the reduced ones, and it says how much it took off.
    fake.quote.mockResolvedValue({ ...quote('hop'), reused_axes: ['x'], reuse_saves_msats: 2000, reuse_saves_seconds: 12 })
    fake.submitHop.mockResolvedValue(funded())
    await S().commit()
    await vi.waitFor(() => { expect(S().cloud.quote).not.toBeNull() })
    expect(S().cloud.quote!.reuse).toEqual({ axes: 1, savedMsats: 2000, savedSeconds: 12 })
    S().declineCloud()

    // A HOSAKA with nothing held, or one too old to have an index, says
    // nothing at all rather than claiming a saving of zero.
    fake.quote.mockResolvedValue(quote('hop'))
    useCyberspace.setState({ cursor: { ...to } })
    await S().commit()
    await vi.waitFor(() => { expect(S().cloud.quote).not.toBeNull() })
    expect(S().cloud.quote!.reuse).toBeUndefined()
    S().declineCloud()
  })

  it('under LOOT the hop is quoted and submitted asking for the destination cubes; COST asks for nothing extra', async () => {
    useCyberspace.setState({ cloudPrefs: { ...S().cloudPrefs, profile: 'loot' } })
    const to = await lineUpH13()
    const head = S().prevEventId
    const from = S().position
    fake.quote.mockResolvedValue(quote('hop'))
    fake.submitHop.mockResolvedValue(funded())
    fake.waitForJob.mockResolvedValue(completed(hopResult(from, to, S().plane, head)))

    await S().commit()
    await idle()

    const s = S()
    expect(fake.quote).toHaveBeenCalledWith('hop', { ...from, plane: s.headPlane }, { ...to, plane: s.headPlane }, undefined, { destinationKeys: true })
    expect(fake.submitHop).toHaveBeenCalledWith({ ...from, plane: s.headPlane }, { ...to, plane: s.headPlane }, head, expect.any(AbortSignal), { destinationKeys: true }, 1000)
    expect(s.position).toEqual(to)
  })

  it('a funded route of one cloud hop lands at the cursor as a signed hop event, verified first', async () => {
    const to = await lineUpH13()
    const before = S().events.length
    const head = S().prevEventId
    const from = S().position
    fake.quote.mockResolvedValue(quote('hop'))
    fake.submitHop.mockResolvedValue(funded())
    fake.waitForJob.mockResolvedValue(completed(hopResult(from, to, S().plane, head)))

    await S().commit()
    await idle()

    const s = S()
    expect(fake.quote).toHaveBeenCalledWith('hop', { ...from, plane: s.headPlane }, { ...to, plane: s.headPlane }, undefined, undefined)
    expect(fake.balance).toHaveBeenCalled()
    expect(fake.deposit).not.toHaveBeenCalled()          // the balance covered it
    expect(fake.submitHop).toHaveBeenCalledWith({ ...from, plane: s.headPlane }, { ...to, plane: s.headPlane }, head, expect.any(AbortSignal), undefined, 1000)
    expect(fake.waitForJob).toHaveBeenCalledWith('job-1', 'tok-job-1', expect.anything())
    expect(s.plan).toBeNull()
    expect(s.events).toHaveLength(before + 1)
    expect(s.position).toEqual(to)
    expect(useToast.getState().toast?.label).toMatch(/^CLOUD COMPUTE JOB COMPLETE - [0-9a-z-]{1,8}$/)
    expect(useToast.getState().toast?.meta).toBe('Thanks for using HOSAKA!')
    expect(s.proof.status).toBe('done')
    expect(s.proof.source).toBe('cloud')
    expect(s.proof.costMsats).toBe(1000)
    const event = parseAction(s.events[s.events.length - 1])!
    expect(event.type).toBe('hop')
    expect(event.previousId).toBe(head)
    // Hop proof version 2: the seal is the proof, mn and mp once each beside it, and the
    // signed event passes core's Level 1 under its own id.
    const p = computeHopProofV2(from.x, from.y, from.z, to.x, to.y, to.z, s.headPlane, head)
    const signed = s.events[s.events.length - 1]
    expect(event.proofHash).toBe(p.tags.proof)
    expect(event.mn).toBe(p.tags.mn)
    expect(event.mp).toBe(p.tags.mp)
    for (const t of ['proof', 'mn', 'mp']) expect(signed.tags.filter((x) => x[0] === t)).toHaveLength(1)
    expect(verifyHopLevel1({
      from: { ...from, plane: s.headPlane }, to: { ...to, plane: s.headPlane }, previousEventIdHex: head,
      proof: event.proofHash, nonce: event.mn, openings: event.mp, eventId: signed.id,
    })).toEqual([])
    expect(s.proof.lookupId).toBe(deriveRegionKeys(p.regionN).lookupIdHex)
    expect(s.cloud.last?.jobId).toBe('job-1')
    expect(storage.getItem('onosendai:cloudJob')).toBeNull()
    // spent on this chain, on this device
    expect(s.spentMsats).toBe(1000)
    expect(JSON.parse(storage.getItem('onosendai:spent')!)[s.genesisId]).toBe(1000)
    const keys = JSON.parse(storage.getItem('onosendai:cloudRegionKeys') ?? '[]') as Array<{ lookupId: string }>
    expect(keys.some((k) => k.lookupId === s.proof.lookupId)).toBe(true)
  })

  it('a step whose submit answer was lost fails; committing again asks for the very same job, under the same key', async () => {
    const to = await lineUpH13()
    const head = S().prevEventId
    const from = S().position
    fake.quote.mockResolvedValue(quote('hop'))
    // HOSAKA made the job, but the answer never arrived.
    fake.submitHop
      .mockRejectedValueOnce(new HosakaError(0, 'network', 'Failed to fetch'))
      .mockResolvedValueOnce({ ...funded(), idempotent_replay: true })
    fake.waitForJob.mockResolvedValue(completed(hopResult(from, to, S().plane, head)))

    await S().commit()
    await vi.waitFor(() => { expect(S().plan?.status).toBe('failed') })
    expect(S().position).toEqual(from)

    await S().commit()
    await idle()

    expect(fake.submitHop).toHaveBeenCalledTimes(2)
    const [first, second] = fake.submitHop.mock.calls
    // Everything but the signal, which is each attempt's own.
    const asked = (c: unknown[]): unknown[] => [c[0], c[1], c[2], c[4]]
    expect(asked(second)).toEqual(asked(first))
    const keyOf = (c: unknown[]): string => idempotencyKeyFor('hop', moveIdentity(c[0] as never, c[1] as never, c[2] as string))
    expect(keyOf(second)).toBe(keyOf(first))
    // The retry was handed the job the lost attempt made, and the move landed once.
    expect(S().position).toEqual(to)
    expect(S().cloud.last?.jobId).toBe('job-1')
  })

  it('X during a step\'s submit aborts it, so no retry of it can be charged after the cancel', async () => {
    await lineUpH13()
    fake.quote.mockResolvedValue(quote('hop'))
    let seen: AbortSignal | undefined
    // A submit still out (its answer lost, waiting to ask again): it ends only
    // when its signal does.
    fake.submitHop.mockImplementation((_v1: unknown, _v2: unknown, _prev: unknown, signal?: AbortSignal) => new Promise<HosakaJob>((_resolve, reject) => {
      seen = signal
      signal?.addEventListener('abort', () => reject(new HosakaError(0, 'aborted', 'cancelled')))
    }))

    void S().commit()
    await vi.waitFor(() => { expect(fake.submitHop).toHaveBeenCalledTimes(1) })
    expect(seen).toBeInstanceOf(AbortSignal)
    expect(seen!.aborted).toBe(false)

    S().cancelPlan()
    expect(seen!.aborted).toBe(true)
    await vi.waitFor(() => { expect(S().cloud.status).toBe('idle') })
    expect(S().plan).toBeNull()
    expect(fake.waitForJob).not.toHaveBeenCalled()
  })

  it('a step whose cube setting changed after the move was sent follows the job already running, and says so', async () => {
    const to = await lineUpH13()
    const head = S().prevEventId
    const from = S().position
    fake.quote.mockResolvedValue(quote('hop'))
    // lib/hosaka.ts followed the 409 to the job already running for this move.
    fake.submitHop.mockResolvedValue({ ...funded(), idempotent_replay: true, followed_existing: true })
    const done = deferred<HosakaJob>()
    fake.waitForJob.mockReturnValue(done.promise)

    await S().commit()
    await vi.waitFor(() => { expect(fake.waitForJob).toHaveBeenCalled() })
    expect(useToast.getState().toast?.label).toBe('SAME MOVE ALREADY ON HOSAKA')
    expect(useToast.getState().toast?.meta).toContain('nothing is charged twice')
    expect(fake.waitForJob).toHaveBeenCalledWith('job-1', 'tok-job-1', expect.anything())

    done.resolve(completed(hopResult(from, to, S().plane, head)))
    await idle()
    expect(S().position).toEqual(to)
    expect(fake.submitHop).toHaveBeenCalledTimes(1)
  })

  it('respawn starts the spent tally over for the new chain', async () => {
    useCyberspace.setState({ spentMsats: 4000 })
    await S().respawn()
    expect(S().spentMsats).toBe(0)
  })

  it('asks first in ask mode: CANCEL drops the route, PAY funds and runs it', async () => {
    useCyberspace.setState({ cloudPrefs: { ...S().cloudPrefs, mode: 'ask' } })
    const to = await lineUpH13()
    const before = S().events.length
    const head = S().prevEventId
    const from = S().position
    fake.quote.mockResolvedValue(quote('hop', 2500))

    await S().commit()
    expect(S().cloud.status).toBe('confirm')
    expect(S().cloud.quote?.costMsats).toBe(2500)
    expect(S().cloud.quote?.route).toEqual({ steps: 1, cloudSteps: 1 })
    expect(S().plan?.status).toBe('funding')
    expect(fake.submitHop).not.toHaveBeenCalled()

    S().declineCloud()
    expect(S().cloud.status).toBe('idle')
    expect(S().plan).toBeNull()
    expect(S().proof.status).toBe('idle')
    expect(S().pendingTarget).toBeNull()
    expect(S().cursor).toEqual(to)
    expect(S().events).toHaveLength(before)

    fake.submitHop.mockResolvedValue(funded('job-2'))
    fake.waitForJob.mockResolvedValue(completed(hopResult(from, to, S().plane, head), 'job-2'))
    await S().commit()
    expect(S().cloud.status).toBe('confirm')
    S().approveCloud()
    await idle()
    expect(S().events).toHaveLength(before + 1)
    expect(S().position).toEqual(to)
  })

  describe('a step is bought at the price approved, never more (M-12)', () => {
    const pending = (cost: number, invoice: number, id = 'job-1'): HosakaJob => ({
      id, status: 'pending', cost_msats: cost, poll_token: `tok-${id}`, result: null, error: null, payment_required: true, amount_due_msats: invoice,
      deposit: { deposit_id: `dep-${id}`, status: 'pending', amount_msats: invoice, bolt11: fakeBolt11(invoice), payment_hash: 'h', created_at: 1, expires_at: Math.floor(Date.now() / 1000) + 3600, settled_at: null, settled_msats: null, preimage: null },
    })

    it('an answer asking more is never shown: the route asks PAY on the new price, though the budget would let it through', async () => {
      const to = await lineUpH13()
      const head = S().prevEventId
      const from = S().position
      fake.quote.mockResolvedValueOnce(quote('hop', 1000)).mockResolvedValueOnce(quote('hop', 3000))
      fake.submitHop.mockResolvedValueOnce(pending(3000, 3000)).mockResolvedValueOnce(funded('job-2'))
      fake.waitForJob.mockResolvedValue(completed(hopResult(from, to, S().plane, head), 'job-2'))

      await S().commit()
      await vi.waitFor(() => expect(S().cloud.status).toBe('confirm'))
      expect(S().cloud.invoice).toBeNull()
      expect(S().cloud.invoiceOpen).toBe(false)
      expect(fake.waitForDeposit).not.toHaveBeenCalled()
      expect(S().cloud.quote).toMatchObject({ costMsats: 3000, repriced: true })
      expect(fake.submitHop).toHaveBeenCalledTimes(1)
      expect(loadCloudJob(S().identity.pubkey)).toBeNull()

      S().approveCloud()
      await idle()
      expect(fake.submitHop).toHaveBeenCalledTimes(2)
      expect(fake.submitHop.mock.calls[1][5]).toBe(3000)
      expect(S().position).toEqual(to)
    })

    it('HOSAKA\'s own refusal (409 price_above_approved) asks the same way, and nothing was charged', async () => {
      const to = await lineUpH13()
      fake.quote.mockResolvedValueOnce(quote('hop', 1000)).mockResolvedValueOnce(quote('hop', 4000))
      fake.submitHop.mockRejectedValueOnce(new HosakaError(409, 'price_above_approved', 'price_above_approved', { error: 'price_above_approved', cost_msats: 4000, max_cost_msats: 1000 }))
      await S().commit()
      await vi.waitFor(() => expect(S().cloud.status).toBe('confirm'))
      expect(S().cloud.quote).toMatchObject({ costMsats: 4000, repriced: true })
      expect(S().plan?.status).toBe('funding')
      expect(S().cursor).toEqual(to)
      S().declineCloud()
      expect(S().plan).toBeNull()
      expect(fake.submitHop).toHaveBeenCalledTimes(1)
    })

    it('a fresh quote a moment behind HOSAKA\'s 409 is approved at HOSAKA\'s price: one PAY, not two', async () => {
      const to = await lineUpH13()
      const head = S().prevEventId
      const from = S().position
      fake.quote.mockResolvedValueOnce(quote('hop', 1000)).mockResolvedValueOnce(quote('hop', 3000))
      fake.submitHop
        .mockRejectedValueOnce(new HosakaError(409, 'price_above_approved', 'price_above_approved', { error: 'price_above_approved', cost_msats: 4000, max_cost_msats: 1000 }))
        .mockResolvedValueOnce({ ...funded('job-2'), cost_msats: 4000 })
      fake.waitForJob.mockResolvedValue(completed(hopResult(from, to, S().plane, head), 'job-2'))
      let asked = 0
      const off = useCyberspace.subscribe((st, was) => { if (st.cloud.status === 'confirm' && was.cloud.status !== 'confirm') asked++ })
      await S().commit()
      await vi.waitFor(() => expect(S().cloud.status).toBe('confirm'))
      expect(S().cloud.quote).toMatchObject({ costMsats: 4000, repriced: true })
      S().approveCloud()
      await idle()
      off()
      expect(asked).toBe(1)
      expect(fake.submitHop).toHaveBeenCalledTimes(2)
      expect(fake.submitHop.mock.calls[1][5]).toBe(4000)
      expect(S().position).toEqual(to)
    })

    it('taken from the balance above the approval (a HOSAKA that ignores the cap): the paid step lands, it is said, and nothing further is bought without a yes', async () => {
      const to = await lineUpH13()
      const head = S().prevEventId
      const from = S().position
      fake.quote.mockResolvedValue(quote('hop', 1000))
      fake.submitHop.mockResolvedValue({ ...funded(), cost_msats: 5000 })
      fake.waitForJob.mockResolvedValue(completed(hopResult(from, to, S().plane, head)))
      const shown: string[] = []
      const off = useToast.subscribe((t) => { if (t.toast) shown.push(`${t.toast.label}: ${t.toast.meta}`) })
      await S().commit()
      await idle()
      off()
      expect(S().position).toEqual(to)
      expect(shown).toContain('HOSAKA CHARGED MORE: HOSAKA now asks 5 sats, more than the 1 sat you approved. The rest of the route waits for your yes.')
    })
  })

  describe('HOSAKA\'s price list (GET /provider) stays fresh', () => {
    const LIST = (sats: number) => ({ version: 1, name: 'HOSAKA', pricing: { hop: [], region_key: [{ max_height: 24, sats, est_time: 'about 1 min', est_seconds: 60 }] } })
    afterEach(() => { vi.restoreAllMocks() })

    it('is asked for again once five minutes have passed, and not more often', async () => {
      let now = Date.now() + 365 * 24 * 3600_000
      vi.spyOn(Date, 'now').mockImplementation(() => now)
      fake.provider.mockResolvedValue(LIST(21))
      await S().refreshCloudPrices(true)
      expect(fake.provider).toHaveBeenCalledTimes(1)
      expect(S().cloud.provider).toEqual(LIST(21))
      fake.provider.mockResolvedValue(LIST(30))
      await S().refreshCloudPrices()
      now += PROVIDER_FRESH_MS - 1000
      await S().refreshCloudPrices()
      await S().fetchCloudLimits()
      expect(fake.provider).toHaveBeenCalledTimes(1)
      expect(S().cloud.provider).toEqual(LIST(21))
      now += 2000
      await S().refreshCloudPrices()
      expect(fake.provider).toHaveBeenCalledTimes(2)
      expect(S().cloud.provider).toEqual(LIST(30))
      // A failed ask keeps the list there was.
      now += PROVIDER_FRESH_MS + 1000
      fake.provider.mockRejectedValueOnce(new Error('offline'))
      await S().refreshCloudPrices()
      expect(fake.provider).toHaveBeenCalledTimes(3)
      expect(S().cloud.provider).toEqual(LIST(30))
    })

    it('is asked for again at once after a 409 price_above_approved, though it is fresh', async () => {
      vi.spyOn(Date, 'now').mockImplementation(() => 2 * 365 * 24 * 3600_000 + 1_000_000_000_000)
      fake.provider.mockResolvedValue(LIST(21))
      await S().refreshCloudPrices(true)
      expect(fake.provider).toHaveBeenCalledTimes(1)
      fake.provider.mockResolvedValue(LIST(40))
      await lineUpH13()
      fake.quote.mockResolvedValueOnce(quote('hop', 1000)).mockResolvedValueOnce(quote('hop', 4000))
      fake.submitHop.mockRejectedValueOnce(new HosakaError(409, 'price_above_approved', 'price_above_approved', { error: 'price_above_approved', cost_msats: 4000, max_cost_msats: 1000 }))
      await S().commit()
      await vi.waitFor(() => expect(S().cloud.status).toBe('confirm'))
      await vi.waitFor(() => expect(S().cloud.provider).toEqual(LIST(40)))
      expect(fake.provider).toHaveBeenCalledTimes(2)
      S().declineCloud()
    })
  })

  it('one invoice funds the route: the deposit is on disk before the invoice shows, then the step runs funded', async () => {
    const to = await lineUpH13()
    const before = S().events.length
    const head = S().prevEventId
    const from = S().position
    fake.quote.mockResolvedValue(quote('hop'))
    // 95 msats short of a sat: the invoice is still for whole sats.
    fake.balance.mockResolvedValue({ pubkey: S().identity.pubkey, balance_msats: 95, ledger: [] })
    fake.deposit.mockResolvedValue(deposit('d1'))
    const settle = deferred<HosakaDeposit>()
    let onDiskAtInvoice: string | null = null
    fake.waitForDeposit.mockImplementation(() => {
      onDiskAtInvoice = storage.getItem('onosendai:cloudDeposit')
      return settle.promise
    })
    fake.submitHop.mockResolvedValue(funded())
    fake.waitForJob.mockResolvedValue(completed(hopResult(from, to, S().plane, head)))

    const committed = S().commit()
    await vi.waitFor(() => { expect(S().cloud.status).toBe('awaiting_payment') })
    expect(fake.deposit).toHaveBeenCalledWith(1000, expect.anything())
    expect(S().cloud.invoice?.bolt11).toMatch(/^lnbc10n1/)
    expect(S().cloud.invoice?.amountMsats).toBe(1000)
    expect(S().cloud.invoiceOpen).toBe(true)
    expect(S().plan?.status).toBe('funding')
    expect(onDiskAtInvoice).not.toBeNull()
    expect(JSON.parse(onDiskAtInvoice!).deposits[S().identity.pubkey].depositId).toBe('d1')
    expect(fake.submitHop).not.toHaveBeenCalled()

    S().setInvoiceOpen(false)
    expect(S().cloud.invoiceOpen).toBe(false)

    settle.resolve(deposit('d1', 'settled'))
    await committed
    await idle()
    expect(fake.submitHop).toHaveBeenCalledWith(expect.anything(), expect.anything(), head, expect.any(AbortSignal), undefined, 1000)
    expect(fake.startJob).not.toHaveBeenCalled()         // funded from the balance: it started at once
    expect(S().events).toHaveLength(before + 1)
    expect(S().position).toEqual(to)
    expect(storage.getItem('onosendai:cloudDeposit')).toBeNull()
    expect(storage.getItem('onosendai:cloudJob')).toBeNull()
    expect(S().spentMsats).toBe(1000)
  })

  it('an invoice for more than the shortfall is never shown: the route ends and nothing waits on it', async () => {
    await lineUpH13()
    const before = S().events.length
    fake.quote.mockResolvedValue(quote('hop'))
    fake.balance.mockResolvedValue({ pubkey: S().identity.pubkey, balance_msats: 0, ledger: [] })
    // HOSAKA says 1 sat; the invoice asks for 2,100.
    fake.deposit.mockResolvedValue({ ...deposit('d1'), bolt11: fakeBolt11(2_100_000) })
    const shown: unknown[] = []
    const off = useCyberspace.subscribe((st) => { if (st.cloud.invoice) shown.push(st.cloud.invoice) })
    await S().commit()
    await vi.waitFor(() => { expect(S().cloud.status).toBe('error') })
    off()
    expect(shown).toEqual([])
    expect(S().cloud.invoice).toBeNull()
    expect(S().cloud.message).toBe('HOSAKA sent an invoice for more than you approved.')
    expect(fake.waitForDeposit).not.toHaveBeenCalled()
    expect(fake.submitHop).not.toHaveBeenCalled()
    expect(storage.getItem('onosendai:cloudDeposit')).toBeNull()
    expect(S().events).toHaveLength(before)
    expect(useToast.getState().failure?.meta).toBe('HOSAKA sent an invoice for more than you approved. Nothing was charged.')
  })

  it('refuses to append when the chain head moved while HOSAKA computed', async () => {
    const to = await lineUpH13()
    const before = S().events.length
    const head = S().prevEventId
    const from = S().position
    fake.quote.mockResolvedValue(quote('hop'))
    fake.submitHop.mockResolvedValue(funded())
    const finish = deferred<HosakaJob>()
    fake.waitForJob.mockReturnValue(finish.promise)

    const committed = S().commit()
    await vi.waitFor(() => { expect(S().cloud.status).toBe('computing') })
    const { events, prevEventId, published } = S()
    await movedOn(useCyberspace)
    finish.resolve(completed(hopResult(from, to, S().plane, head)))
    await committed
    await vi.waitFor(() => { expect(S().cloud.status).toBe('error') })

    expect(S().events).toHaveLength(before + 1)
    expect(S().cloud.message).toMatch(/chain head moved/)
    expect(S().plan?.status).toBe('failed')
    expect(S().proof.status).toBe('infeasible')
    expect(S().spentMsats).toBe(0)
    expect(storage.getItem('onosendai:cloudJob')).toBeNull()
    useCyberspace.setState({ events, prevEventId, published })
  })

  it('refuses a result that fails verification, and signs nothing', async () => {
    const to = await lineUpH13()
    const before = S().events.length
    const head = S().prevEventId
    const from = S().position
    fake.quote.mockResolvedValue(quote('hop'))
    fake.submitHop.mockResolvedValue(funded())
    const result = hopResult(from, to, S().plane, head)
    fake.waitForJob.mockResolvedValue(completed({ ...result, K: (result.K as number) + 1 }))

    await S().commit()
    await vi.waitFor(() => { expect(S().cloud.status).toBe('error') })
    expect(S().events).toHaveLength(before)
    expect(S().cloud.message).toMatch(/Cloud proof rejected: K\. Nothing was signed/)
    expect(S().position).toEqual(from)
    expect(S().plan?.status).toBe('failed')
  })

  it('X while the route waits for its invoice abandons it; X while a step computes keeps the job for RESUME', async () => {
    const to = await lineUpH13()
    const head = S().prevEventId
    const from = S().position
    fake.quote.mockResolvedValue(quote('hop'))
    fake.balance.mockResolvedValue({ pubkey: S().identity.pubkey, balance_msats: 0, ledger: [] })
    fake.deposit.mockResolvedValue(deposit('d1'))
    fake.waitForDeposit.mockImplementation((_id: string, o: { signal?: AbortSignal }) => new Promise((_, reject) => {
      o.signal?.addEventListener('abort', () => reject(new HosakaError(0, 'aborted', 'cancelled')))
    }))
    const committed = S().commit()
    await vi.waitFor(() => { expect(S().cloud.status).toBe('awaiting_payment') })
    S().cancel()
    await committed
    expect(S().plan).toBeNull()
    expect(S().cloud.status).toBe('idle')
    expect(S().proof.status).toBe('idle')
    expect(S().pendingTarget).toBeNull()
    // The deposit record stays: if the wallet paid anyway, the next load claims it.
    expect(loadCloudDeposit(S().identity.pubkey)?.depositId).toBe('d1')
    storage.removeItem('onosendai:cloudDeposit')
    storage.removeItem('onosendai:cloudDeposit:kept')

    fake.balance.mockResolvedValue({ pubkey: S().identity.pubkey, balance_msats: 5000, ledger: [] })
    fake.submitHop.mockResolvedValue(funded('job-3'))
    fake.waitForJob.mockImplementation((_id: string, _tok: string, o: { signal?: AbortSignal }) => new Promise((_, reject) => {
      o.signal?.addEventListener('abort', () => reject(new HosakaError(0, 'aborted', 'cancelled')))
    }))
    const committed2 = S().commit()
    await vi.waitFor(() => { expect(S().cloud.status).toBe('computing') })
    S().cancel()
    await committed2
    expect(S().plan).toBeNull()
    expect(S().cloud.status).toBe('idle')
    expect(S().cloud.job?.jobId).toBe('job-3')
    expect(S().cloud.job?.stage).toBe('computing')
    expect(loadCloudJob(S().identity.pubkey)?.jobId).toBe('job-3')
    expect(S().position).toEqual(from)

    // RESUME picks the kept job up and lands it.
    fake.waitForJob.mockResolvedValue(completed(hopResult(from, to, S().plane, head), 'job-3'))
    await S().resumeCloudJob()
    expect(S().position).toEqual(to)
    expect(S().cloud.job).toBeNull()
  })

  it('a persisted job for a moved head is dropped on resume', async () => {
    const { events, prevEventId, published } = S()
    const record: PendingCloudJob = {
      version: 1, jobId: 'stale', pollToken: 't', action: 'hop', pubkey: S().identity.pubkey,
      from: { x: '0', y: '0', z: '0' }, to: { x: '4104', y: '0', z: '0' }, plane: 0, prevEventId: await movedOn(useCyberspace),
      costMsats: 1000, createdAt: Date.now(), stage: 'computing', deposit: null,
    }
    saveCloudJob(record)
    await S().resumeCloudJob()
    expect(S().cloud.status).toBe('idle')
    expect(S().cloud.job).toBeNull()
    expect(S().cloud.message).toMatch(/chain head moved/)
    expect(storage.getItem('onosendai:cloudJob')).toBeNull()
    expect(fake.waitForJob).not.toHaveBeenCalled()
    useCyberspace.setState({ events, prevEventId, published })
  })

  it('a paid route deposit left by an interrupted commit is claimed on load', async () => {
    saveCloudDeposit({ depositId: 'd9', pubkey: S().identity.pubkey, amountMsats: 1000, expiresAt: Math.floor(Date.now() / 1000) + 600, bolt11: 'lnbc-d9' })
    fake.claimDeposit.mockResolvedValue({ ...deposit('d9', 'settled'), settled_msats: 1000 })
    await S().resumeCloudJob()
    expect(fake.claimDeposit.mock.calls.map((c) => c[0])).toEqual(['d9'])
    expect(storage.getItem('onosendai:cloudDeposit')).toBeNull()
    expect(S().cloud.message).toMatch(/An earlier payment of 1 sat was credited/)
  })

  it('beyond the cloud hop cap: a local hop to the boundary, a cloud sidestep through it, a local hop on, one commit each', async () => {
    // This machine hashes sidesteps only to h12 here, so the h13 crossing is HOSAKA's.
    useCalibration.setState({ status: 'measured', hopHeight: 12, sidestepHeight: 12 })
    useCyberspace.setState({ cloud: { ...S().cloud, limits: { ...LIMITS, max_hop_height: 12 } } })
    const cursor = await lineUpH13(false)
    const before = S().events.length
    const from = S().position
    const edge = wallSource(from.x, cursor.x, 13)
    const landing = cursor.x > from.x ? edge + 1n : edge - 1n
    expect(edge).not.toBe(from.x)                       // this identity spawned away from the wall
    fake.quote.mockResolvedValue(quote('sidestep', 300))
    fake.submitSidestep.mockResolvedValue(funded('job-4'))
    fake.waitForJob.mockImplementation(async () => completed(sidestepResult({ ...from, x: edge }, { ...from, x: landing }, S().plane, S().prevEventId), 'job-4'))

    await S().commit()
    // Only the first step of the way is committed, and it is this machine's: the hop to the boundary's edge. Nothing quoted yet.
    const s0 = S()
    expect(s0.plan?.summary).toMatchObject({ steps: 1, hops: 1, cloudSteps: 0 })
    expect(fake.quote).not.toHaveBeenCalled()
    await vi.waitFor(() => { expect(vi.mocked(postProof)).toHaveBeenCalledTimes(1) })
    const req1 = vi.mocked(postProof).mock.calls[0][0]
    expect(req1).toMatchObject({ mode: 'hop', from, to: { ...from, x: edge }, maxComputeHeight: 12 })
    expect(S().plan?.step.source).toBe('local')

    // The local hop lands (the worker's answer, fed by hand). That commit is done; the cursor stays.
    await S().applyProofMessage({ type: 'done', id: req1.id, mode: 'hop', elapsedMs: 5, ...provedFor({ ...vi.mocked(postProof).mock.calls[vi.mocked(postProof).mock.calls.length - 1][0] }, S().events), terrainK: 3, lca: { x: 12, y: 0, z: 0 }, totalOps: 4 })
    expect(S().position.x).toBe(edge)
    expect(S().plan).toBeNull()
    expect(S().cursor).toEqual(cursor)

    // The next commit is the sidestep through the boundary, HOSAKA's here: quoted, funded, landed.
    await S().commit()
    expect(fake.quote).toHaveBeenCalledTimes(1)
    expect(fake.quote).toHaveBeenCalledWith('sidestep', { ...from, x: edge, plane: s0.headPlane }, { ...from, x: landing, plane: s0.headPlane }, undefined, undefined)
    await vi.waitFor(() => { expect(S().position.x).toBe(landing) }, { timeout: 5000 })
    expect(fake.submitSidestep).toHaveBeenCalledWith({ ...from, x: edge, plane: s0.headPlane }, { ...from, x: landing, plane: s0.headPlane }, expect.any(String), expect.any(AbortSignal), 1000)
    const ev = S().events[S().events.length - 1]
    const p = computeSidestepProof(edge, from.y, from.z, landing, from.y, from.z, s0.headPlane, ev.tags.find((t) => t[0] === 'e' && t[3] === 'previous')![1])
    expect(ev.tags.find((t) => t[0] === 'A')?.[1]).toBe('sidestep')
    expect(ev.tags.find((t) => t[0] === 'proof')?.[1]).toBe(p.proofHash)
    expect(ev.tags.find((t) => t[0] === 'mr')?.[1]).toBe([p.merkleX, p.merkleY, p.merkleZ].map(bytesToHex).join(':'))
    expect(ev.tags.find((t) => t[0] === 'mp')?.[1]).toBe([p.openings.x.map((q) => q.map(bytesToHex).join('')).join(''), '', ''].join(':'))
    expect(ev.tags.find((t) => t[0] === 'mn')?.[1]).toBe(encodeNonce(p.nonce))
    expect(ev.tags.find((t) => t[0] === 'hx')?.[1]).toBe('13')
    await vi.waitFor(() => { expect(S().plan).toBeNull() })

    // Then the last commit hops on to the cursor.
    await S().commit()
    await vi.waitFor(() => { expect(vi.mocked(postProof)).toHaveBeenCalledTimes(2) })
    const req2 = vi.mocked(postProof).mock.calls[1][0]
    expect(req2).toMatchObject({ mode: 'hop', to: cursor })
    await S().applyProofMessage({ type: 'done', id: req2.id, mode: 'hop', elapsedMs: 5, ...provedFor({ ...vi.mocked(postProof).mock.calls[vi.mocked(postProof).mock.calls.length - 1][0] }, S().events), terrainK: 3, lca: { x: 1, y: 0, z: 0 }, totalOps: 4 })
    expect(S().plan).toBeNull()
    expect(S().position).toEqual(cursor)
    expect(S().events).toHaveLength(before + 3)
    expect(S().spentMsats).toBe(1000)
  })

  it('with cloud OFF the same move is a local route; with no caps yet the commit fetches them first', async () => {
    // A machine that sidesteps to h24 has a local way across the h13 boundary.
    useCalibration.setState({ status: 'measured', hopHeight: 12, sidestepHeight: 24 })
    useCyberspace.setState({ cloudPrefs: { ...S().cloudPrefs, mode: 'off' } })
    const cursor = await lineUpH13(false)
    const from = S().position
    await S().commit()
    expect(fake.quote).not.toHaveBeenCalled()
    expect(fake.limits).not.toHaveBeenCalled()
    expect(S().plan).not.toBeNull()
    expect(S().plan?.summary.cloudSteps).toBe(0)
    expect(S().proof.status).toBe('computing')
    expect(S().proof.mode).toBe('hop')
    expect(S().proof.source).toBe('local')
    expect(vi.mocked(postProof)).toHaveBeenCalledTimes(1)
    expect(vi.mocked(postProof).mock.calls[0][0]).toMatchObject({ mode: 'hop', from, to: { ...from, x: wallSource(from.x, cursor.x, 13) }, maxComputeHeight: 12 })
    S().cancel()
    expect(S().plan).toBeNull()
    expect(S().proof.status).toBe('idle')

    // Now a machine with no local way across (sidesteps stop at h12): the move is the cloud's, whose caps are not known yet.
    useCalibration.setState({ status: 'measured', hopHeight: 12, sidestepHeight: 12 })
    useCyberspace.setState({ cloudPrefs: { ...S().cloudPrefs, mode: 'auto' }, cloud: { ...S().cloud, limits: null } })
    await lineUpH13()   // on the leaf touching the wall: the crossing is the next commit
    fake.quote.mockResolvedValue(quote('hop'))
    fake.submitHop.mockResolvedValue(funded('job-5'))
    fake.waitForJob.mockImplementation((_id: string, _tok: string, o: { signal?: AbortSignal }) => new Promise((_, reject) => {
      o.signal?.addEventListener('abort', () => reject(new HosakaError(0, 'aborted', 'cancelled')))
    }))
    await S().commit()
    // The caps were fetched before planning, so this commit already used the cloud.
    expect(fake.limits).toHaveBeenCalled()
    expect(fake.quote).toHaveBeenCalledTimes(1)
    expect(S().plan?.summary.cloudSteps).toBe(1)
    S().cancel()
  })

  // ---- the prepaid balance ----

  it('refreshBalance asks HOSAKA once, keeps the figure, and remembers it per identity', async () => {
    fake.balance.mockResolvedValue({ pubkey: S().identity.pubkey, balance_msats: 7000, ledger: [] })
    await S().refreshBalance()
    expect(fake.balance).toHaveBeenCalledTimes(1)
    expect(S().cloud.balance?.msats).toBe(7000)
    expect(S().cloud.balanceChecking).toBe(false)
    expect(JSON.parse(storage.getItem('onosendai:hosakaBalance') ?? '{}')[S().identity.pubkey].msats).toBe(7000)
    useCyberspace.setState({ cloud: { ...S().cloud, balance: null } })
    S().ensureBalance()
    expect(S().cloud.balance?.msats).toBe(7000)
  })
  it('a failed check keeps the last figure and says why', async () => {
    fake.balance.mockResolvedValue({ pubkey: S().identity.pubkey, balance_msats: 3000, ledger: [] })
    await S().refreshBalance()
    fake.balance.mockRejectedValue(new HosakaError(503, 'payments_unavailable', 'no wallet'))
    await S().refreshBalance()
    expect(S().cloud.balance?.msats).toBe(3000)
    expect(S().cloud.balanceError).toMatch(/503|payments_unavailable|wallet/)
  })
  it('a funded route notes the balance it read on the way', async () => {
    await lineUpH13()
    fake.quote.mockResolvedValue(quote('hop'))
    fake.submitHop.mockResolvedValue(funded())
    fake.waitForJob.mockResolvedValue(completed(hopResult(S().position, S().cursor, S().plane, S().prevEventId)))
    await S().commit()
    await idle()
    expect(S().cloud.balance?.msats).toBe(5000)
  })

  it('a deposit paid while the tab was away is claimed at startup, credited and announced once', async () => {
    saveCloudDeposit({ depositId: 'dep-away', pubkey: S().identity.pubkey, amountMsats: 15000, expiresAt: Math.floor(Date.now() / 1000) + 3600, bolt11: 'lnbc-dep-away' })
    fake.claimDeposit.mockResolvedValue({ ...deposit('dep-away', 'settled'), settled_msats: 15000 })
    await S().resumeCloudJob()
    expect(fake.claimDeposit.mock.calls.map((c) => c[0])).toEqual(['dep-away'])
    expect(S().cloud.credited?.msats).toBe(15000)
    expect(S().cloud.message).toMatch(/15 sat/)
    S().dismissCredited()
    expect(S().cloud.credited).toBeNull()
    expect(storage.getItem('onosendai:cloudDeposit')).toBeNull()
  })

  it('a caps request out for another API URL is not reused: the current URL gets its own (#69)', async () => {
    const old = deferred<HosakaLimits>()
    fake.limits.mockReturnValueOnce(old.promise).mockResolvedValueOnce(LIMITS)
    useCyberspace.setState({ cloud: { ...S().cloud, limits: null }, cloudPrefs: { mode: 'auto', autoMaxSats: 100, apiUrl: 'http://old', profile: 'cost' } })
    const first = S().resumeCloudJob()
    await vi.waitFor(() => expect(fake.limits).toHaveBeenCalledTimes(1))
    useCyberspace.setState({ cloudPrefs: { ...S().cloudPrefs, apiUrl: 'http://fake' } })
    await S().resumeCloudJob()
    expect(fake.limits).toHaveBeenCalledTimes(2)
    await vi.waitFor(() => expect(S().cloud.limits).toEqual(LIMITS))
    old.resolve({ ...LIMITS, max_hop_height: 3 })
    await first
    // The answer for the old URL arrived late and was dropped.
    expect(S().cloud.limits).toEqual(LIMITS)
  })

  it('with the cloud on but HOSAKA unreachable, a short walk still goes ahead locally', async () => {
    // A machine that sidesteps to h24 has a local way across the h13 boundary.
    useCalibration.setState({ status: 'measured', hopHeight: 12, sidestepHeight: 24 })
    useCyberspace.setState({ cloud: { ...S().cloud, limits: null } })
    fake.limits.mockRejectedValue(new Error('down'))
    await lineUpH13()
    await S().commit()
    expect(S().proof.status).not.toBe('infeasible')
    expect(vi.mocked(postProof)).toHaveBeenCalledTimes(1)
    S().cancel()
  })

  // ---------------------------------------------------------------------------
  // Hop proof version 2 at the cutover (ono-1): what HOSAKA may say and do.
  // ---------------------------------------------------------------------------

  /** A job record kept from before a reload, for this identity at this head. */
  const kept = (stage: PendingCloudJob['stage'], to: Position): PendingCloudJob => ({
    version: 1, jobId: 'job-k', pollToken: 'tok-k', action: 'hop', pubkey: S().identity.pubkey,
    from: { x: String(S().position.x), y: String(S().position.y), z: String(S().position.z) },
    to: { x: String(to.x), y: String(to.y), z: String(to.z) }, plane: S().plane, prevEventId: S().prevEventId,
    costMsats: 1000, createdAt: Date.now(), stage, deposit: null,
  })

  it('refuses a hop that finished in the old hop_n shape, signs nothing, says it is eligible for a refund, and drops the record (D-A)', async () => {
    const to = await lineUpH13()
    const before = S().events.length
    const head = S().prevEventId
    const from = S().position
    fake.quote.mockResolvedValue(quote('hop'))
    fake.submitHop.mockResolvedValue(funded())
    fake.waitForJob.mockResolvedValue(completed(v1HopResult(from, to, S().plane, head)))
    await S().commit()
    await vi.waitFor(() => { expect(S().cloud.status).toBe('error') })
    expect(S().events).toHaveLength(before)
    expect(S().position).toEqual(from)
    expect(S().cloud.message).toContain('old proof format')
    expect(S().cloud.message).toContain('This job is eligible for a refund to your HOSAKA balance.')
    expect(storage.getItem('onosendai:cloudJob')).toBeNull()
  })

  it('buys no hop from a HOSAKA whose limits do not say hop proof version 2: the wall is crossed by a sidestep', async () => {
    const old: HosakaLimits = { ...LIMITS, hop_proof_version: undefined }
    useCyberspace.setState({ cloud: { ...S().cloud, limits: old } })
    await lineUpH13()
    fake.quote.mockResolvedValue(quote('sidestep'))
    fake.submitSidestep.mockReturnValue(new Promise(() => {}))
    void S().commit()
    await vi.waitFor(() => { expect(fake.quote).toHaveBeenCalled() })
    expect(fake.quote.mock.calls.every((c) => c[0] === 'sidestep')).toBe(true)
    expect(fake.submitHop).not.toHaveBeenCalled()
  })

  it('while HOSAKA has hops paused, quotes nothing and pauses the route; RESUME after it reopens quotes again and lands', async () => {
    const paused: HosakaLimits = { ...LIMITS, hop_paused: true, hop_paused_reason: 'HOSAKA is switching hops to proof version 2. Nothing was charged.' }
    useCyberspace.setState({ cloud: { ...S().cloud, limits: paused } })
    fake.limits.mockResolvedValue(paused)
    const to = await lineUpH13()
    const head = S().prevEventId
    const from = S().position
    await S().commit()
    expect(S().plan?.status).toBe('paused')
    expect(S().plan?.requote).toBe(true)
    expect(S().plan?.message).toContain('switching hops to proof version 2')
    expect(S().plan?.message).toContain('RESUME')
    expect(fake.quote).not.toHaveBeenCalled()
    expect(fake.balance).not.toHaveBeenCalled()
    expect(fake.submitHop).not.toHaveBeenCalled()

    // Reopened: the limits are asked for again, never taken from the paused answer.
    fake.limits.mockResolvedValue(LIMITS)
    fake.quote.mockResolvedValue(quote('hop'))
    fake.submitHop.mockResolvedValue(funded())
    fake.waitForJob.mockResolvedValue(completed(hopResult(from, to, S().plane, head)))
    S().resumePlan()
    await vi.waitFor(() => { expect(S().position).toEqual(to) })
    expect(S().cloud.limits?.hop_paused).toBe(false)
    expect(fake.quote).toHaveBeenCalledTimes(1)
  })

  it('a hop quote that comes back paused pauses the route too, with HOSAKA\'s reason', async () => {
    await lineUpH13()
    fake.quote.mockResolvedValue({ ...quote('hop'), cost_msats: null, within_cap: false, paused: true, hint: 'Back in a few minutes.' })
    await S().commit()
    expect(S().plan?.status).toBe('paused')
    expect(S().plan?.requote).toBe(true)
    expect(S().plan?.message).toContain('Back in a few minutes.')
    expect(fake.balance).not.toHaveBeenCalled()
  })

  it('a submit answered 503 hop_paused is not charged or asked again; RESUME submits the same step once hops reopen', async () => {
    const to = await lineUpH13()
    const head = S().prevEventId
    const from = S().position
    fake.quote.mockResolvedValue(quote('hop'))
    fake.submitHop.mockRejectedValueOnce(HosakaError.fromResponse(503, { detail: { error: 'hop_paused', hint: 'Paused for the switch.', retry_after_seconds: 300, charged: false } }))
    await S().commit()
    await vi.waitFor(() => { expect(S().plan?.status).toBe('paused') })
    expect(S().plan?.requote).toBe(false)
    expect(S().plan?.message).toContain('Paused for the switch.')
    expect(S().plan?.message).toContain('about 5 min')
    expect(fake.submitHop).toHaveBeenCalledTimes(1)
    expect(storage.getItem('onosendai:cloudJob')).toBeNull()

    fake.submitHop.mockResolvedValue(funded())
    fake.waitForJob.mockResolvedValue(completed(hopResult(from, to, S().plane, head)))
    S().resumePlan()
    await vi.waitFor(() => { expect(S().position).toEqual(to) })
    expect(fake.submitHop).toHaveBeenCalledTimes(2)
    // Same step, same head: the same idempotency identity, so a job made by the first is the one followed.
    expect(fake.submitHop.mock.calls[1].slice(0, 3)).toEqual(fake.submitHop.mock.calls[0].slice(0, 3))
  })

  it('a kept job HOSAKA will not start while paused keeps its record for RESUME', async () => {
    const to = await lineUpH13()
    saveCloudJob(kept('paid', to))
    fake.startJob.mockRejectedValue(HosakaError.fromResponse(503, { detail: { error: 'hop_paused', hint: 'Paused.', charged: false, job_id: 'job-k', status: 'pending' } }))
    await S().resumeCloudJob()
    expect(S().cloud.status).toBe('error')
    expect(S().cloud.message).toContain('RESUME tries again once HOSAKA reopens')
    expect(loadCloudJob(S().identity.pubkey)?.jobId).toBe('job-k')
  })

  it('a 400 job_not_runnable shows HOSAKA\'s hint, notes the balance it returned, and drops the record', async () => {
    const to = await lineUpH13()
    saveCloudJob(kept('paid', to))
    fake.startJob.mockRejectedValue(HosakaError.fromResponse(400, { detail: { error: 'job_not_runnable', job_id: 'job-k', status: 'failed', refunded_msats: 0, current_balance_msats: 4321, hint: 'This hop was priced before hop proof version 2. Nothing was charged for it.' } }))
    await S().resumeCloudJob()
    expect(S().cloud.status).toBe('error')
    expect(S().cloud.message).toContain('priced before hop proof version 2')
    expect(S().cloud.message).toContain('The job was dropped.')
    expect(S().cloud.balance?.msats).toBe(4321)
    expect(storage.getItem('onosendai:cloudJob')).toBeNull()
  })

  it('never buys a hop taller than this client can check before signing', async () => {
    useCyberspace.setState({ cloud: { ...S().cloud, limits: { ...LIMITS, max_hop_height: 40, max_sidestep_height: 40 } } })
    const s = S()
    const block = (s.position.x >> 31n) << 31n
    const position = { ...s.position, x: block + (1n << 30n) - 1n }
    useCyberspace.setState({ position, cursor: { ...position, x: position.x ^ (1n << 30n) } })
    await S().commit()
    expect(S().proof.status).toBe('infeasible')
    expect(S().proof.message).toContain('h31, above the h30 this client can check before signing')
    expect(fake.quote).not.toHaveBeenCalled()
    expect(fake.submitHop).not.toHaveBeenCalled()
  })

  // HOP HERE from a VIEW turned to the other plane (#1163): the route carries the viewed plane to HOSAKA and to the
  // signing; the lined-up plane moves only when the hop lands, so a quote set aside leaves MAIN as it was.
  describe('a paid hop from a VIEW of the other plane', () => {
    afterEach(() => { S().clearFocus() })

    it('a quote set aside leaves the lined-up plane as it was, and MAIN opens in the plane you stand in', async () => {
      useCyberspace.setState({ cloudPrefs: { ...S().cloudPrefs, mode: 'ask' } })
      const to = await lineUpH13()
      const from = S().position
      const head = S().headPlane
      const other = head === 0 ? 1 : 0
      switchMode('view')
      useCyberspace.setState({ cursor: { ...to } })
      S().togglePlane()
      expect(S().anchorPlane).toBe(other)
      fake.quote.mockResolvedValue(quote('hop', 2500))
      await S().commit()
      expect(S().cloud.status).toBe('confirm')
      expect(S().plan).toMatchObject({ status: 'funding', plane: other, view: true })
      expect(fake.quote).toHaveBeenCalledWith('hop', { ...from, plane: other }, { ...to, plane: other }, undefined, undefined)
      // P waits while the quote this VIEW asked for is up.
      S().togglePlane({ quiet: true })
      expect(S().anchorPlane).toBe(other)
      S().declineCloud()
      expect(S().plan).toBeNull()
      expect(S().plane).toBe(head)
      S().togglePlane()
      expect(S().anchorPlane).toBe(head)
      S().clearFocus()
      expect(S().plane).toBe(head)
      expect(S().anchorPlane).toBe(head)
      expect(fake.submitHop).not.toHaveBeenCalled()
    })

    it('a funded one is bought, signed and landed in the viewed plane; the lined-up plane follows the landing', async () => {
      const to = await lineUpH13()
      const prev = S().prevEventId
      const from = S().position
      const other = S().headPlane === 0 ? 1 : 0
      switchMode('view')
      useCyberspace.setState({ cursor: { ...to } })
      S().togglePlane()
      fake.quote.mockResolvedValue(quote('hop'))
      fake.submitHop.mockResolvedValue(funded())
      fake.waitForJob.mockResolvedValue(completed(hopResult(from, to, other, prev)))
      await S().commit()
      await idle()
      expect(fake.submitHop).toHaveBeenCalledWith({ ...from, plane: other }, { ...to, plane: other }, prev, expect.any(AbortSignal), undefined, 1000)
      expect(S().position).toEqual(to)
      expect(S().headPlane).toBe(other)
      expect(S().plane).toBe(other)
      expect(S().anchorPlane).toBe(other)
      const event = parseAction(S().events[S().events.length - 1])!
      expect(event.type).toBe('hop')
      expect(event.plane).toBe(other)
      expect(event.previousId).toBe(prev)
    })
  })
})
