/**
 * hosakaPaid.test.ts - a payment to HOSAKA always reaches the balance.
 *
 * The real store and the real client (lib/hosaka.ts) against a stand-in HOSAKA (fixtures/fakeHosaka.ts). Nothing here
 * leaves this process.
 */

import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
// Records from an earlier build name no HOSAKA: they belong to the default one (lib/cloud.ts providerOf), which here is this test's.
vi.stubEnv('VITE_HOSAKA_URL', 'http://fake')
import { movedOn } from '../../test/movedOn'

const { storage } = vi.hoisted(() => {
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
  return { storage }
})

vi.mock('../../lib/hosaka', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../lib/hosaka')>()
  return { ...actual, createHosaka: (o: Parameters<typeof actual.createHosaka>[0]) => actual.createHosaka({ ...o, lostAnswerDelaysMs: [1, 1] }) }
})
vi.mock('../../lib/workers', async (importOriginal) => ({ ...(await importOriginal<typeof import('../../lib/workers')>()), postProof: vi.fn(), cancelProof: vi.fn() }))

import { bytesToHex, computeHopProofV2, deriveRegionKeys } from 'cyberspace-core'
import { finalizeEvent, generateSecretKey, getPublicKey, type EventTemplate } from 'nostr-tools/pure'
import { nip19 } from 'nostr-tools'
import { useCalibration } from '../../lib/calibration'
import { balanceLabel, clearCloudDeposit, depositDone, endCloudDeposit, loadCloudJob, openCloudDeposits, saveCloudDeposit, saveCloudJob } from '../../lib/cloud'
import { enterHyperspaceTemplate, hopTemplate } from '../../lib/events'
import type { Position } from '../../lib/space'
import '../saidFailure'
import { paidRideHere } from '../paidRide'
import { paidMoveKept, useCyberspace } from '../useCyberspace'
import { hopRefusal } from '../hopHold'
import { placeSpawn } from '../fixtures/placeSpawn'
import { COST, Hosaka, LIMITS } from '../fixtures/fakeHosaka'
import { useSecrets } from '../useSecrets'
import { keyFailedSince, useToast } from '../useToast'

const S = useCyberspace.getState
/** What a finished hop job carries (hop proof version 2), proved here at h13. */
function hopResult(body: Record<string, unknown>): Record<string, unknown> {
  const { from, to, plane, prev } = asked!
  void body
  const p = computeHopProofV2(from.x, from.y, from.z, to.x, to.y, to.z, plane, prev)
  const keys = deriveRegionKeys(p.regionN)
  const h = (a: bigint, b: bigint): number => (a === b ? 0 : (a ^ b).toString(2).length)
  return {
    seal: p.tags.proof, mn: p.tags.mn, mp: p.tags.mp, K: p.terrainK,
    region_n: { public_proof: keys.lookupIdHex, secret_key: bytesToHex(keys.locationDecryptionKey) },
    max_height: Math.max(h(from.x, to.x), h(from.y, to.y), h(from.z, to.z)), compute_msats: 1000,
  }
}
let asked: { from: Position; to: Position; plane: 0 | 1; prev: string } | null = null

let hosaka: Hosaka

/** The cursor one h13 wall away: the very next commit is HOSAKA's. */
async function lineUp(): Promise<Position> {
  const s = S()
  const block = (s.position.x >> 13n) << 13n
  const from = { ...s.position, x: block + 4095n }
  const to = { ...from, x: from.x ^ (1n << 12n) }
  if (from.x !== s.position.x) {
    const last = s.events[s.events.length - 1]
    const ev = await s.signEvent(hopTemplate({
      createdAt: last.created_at + 1, genesisId: s.genesisId, previousId: s.prevEventId, prevCoordHex: s.coordHex(),
      to: from, plane: s.headPlane, proofHash: '0'.repeat(64), mn: '0'.repeat(16), mp: '00',
    }))
    useCyberspace.setState({ events: [...S().events, ev], prevEventId: ev.id, published: { ...S().published, [ev.id]: 'ok' } })
  }
  useCyberspace.setState({ position: from, cursor: to, plane: S().headPlane })
  asked = { from, to, plane: S().headPlane, prev: S().prevEventId }
  return to
}

const me = (): string => S().identity.pubkey
const open = (): string[] => openCloudDeposits(me()).map((d) => d.depositId)
const paying = (): Promise<void> => vi.waitFor(() => { expect(S().cloud.status).toBe('awaiting_payment'); expect(S().cloud.invoice).not.toBeNull() }, { timeout: 4000 })
/** The person pays the invoice on screen, comes back from the wallet, and the app looks. */
const pay = (): void => { hosaka.rows.find((r) => r.deposit_id === S().cloud.invoice!.depositId)!.paid = true; S().checkCloudPayment() }

async function identity(): Promise<string> {
  const nsec = nip19.nsecEncode(generateSecretKey())
  await as(nsec)
  return nsec
}
async function as(nsec: string): Promise<void> {
  await S().useNsec(nsec)
  await new Promise((r) => setTimeout(r, 20))
  await placeSpawn()
  useCyberspace.setState({ cloudPrefs: { mode: 'auto', autoMaxSats: 1000, apiUrl: 'http://fake', profile: 'cost' }, plan: null, pendingTarget: null })
}

describe('a payment to HOSAKA always reaches the balance', () => {
  beforeAll(placeSpawn)
  beforeEach(async () => {
    storage.clear()
    hosaka = new Hosaka()
    hosaka.result = (order) => (order.v1 ? hopResult(order) : { secret_key: 'a', lookup_id: 'b' })
    vi.stubGlobal('fetch', hosaka.fetch)
    useCalibration.setState({ status: 'measured', hopHeight: 12, sidestepHeight: 12 })
    useCyberspace.setState({ cloudPrefs: { mode: 'auto', autoMaxSats: 1000, apiUrl: 'http://fake', profile: 'cost' } })
    // A new identity for each: HOSAKA's list is read once per identity.
    await identity()
    useCyberspace.setState({ cloud: { ...S().cloud, limits: LIMITS, status: 'idle', job: null, message: null, credited: null, balance: null } })
    useToast.setState({ toast: null, failure: null })
    hosaka.log = []
  })
  afterEach(() => { S().cancelPlan(); S().cancelCloud(); vi.unstubAllGlobals() })

  it('a move paid for goes on, with one payment', async () => {
    const to = await lineUp()
    const done = S().commit()
    await paying()
    hosaka.twice = [/claim$/]
    pay()
    await done
    await vi.waitFor(() => { expect(S().position).toEqual(to) }, { timeout: 5000 })
    expect(hosaka.rows).toHaveLength(1)
    expect(hosaka.rows[0].status).toBe('settled')
    expect(hosaka.charges).toBe(1)
    expect(open()).toEqual([])
    expect(useToast.getState().toast?.label).toMatch(/JOB COMPLETE/)
  })

  it('a move that did not happen is said outside the menu, can be made again at once, and costs no second payment', async () => {
    const to = await lineUp()
    const done = S().commit()
    await paying()
    hosaka.refuse = [{ path: /claim$/, status: 401, detail: 'Authentication failed: Event outside the 60s freshness window' }]
    pay()
    await done
    expect(S().plan?.status).toBe('failed')
    expect(open()).toHaveLength(1)
    expect(useToast.getState().failure).toMatchObject({ label: 'YOUR MOVE DID NOT HAPPEN', mark: 'hosaka' })
    expect(useToast.getState().failure?.meta).toContain('If you paid, your payment is safe: it will be credited.')
    // The target card has nothing being proved to speak of, and the same move goes again.
    expect(hopRefusal()).toBeNull()
    await S().commit()
    await vi.waitFor(() => { expect(S().position).toEqual(to) }, { timeout: 5000 })
    expect(hosaka.rows).toHaveLength(1)
    expect(hosaka.charges).toBe(1)
    expect(open()).toEqual([])
  })

  it('made again before the payment arrived, the move shows the same invoice', async () => {
    const to = await lineUp()
    const done = S().commit()
    await paying()
    const first = S().cloud.invoice!.bolt11
    hosaka.refuse = [{ path: /claim$/, status: 400, detail: 'no' }]
    S().checkCloudPayment()
    await done
    expect(S().plan?.status).toBe('failed')
    const again = S().commit()
    await paying()
    expect(S().cloud.invoice!.bolt11).toBe(first)
    expect(hosaka.count(/POST \/api\/v1\/deposit$/)).toBe(1)
    pay()
    await again
    await vi.waitFor(() => { expect(S().position).toEqual(to) }, { timeout: 5000 })
    expect(hosaka.charges).toBe(1)
  })

  it('with a payment open and HOSAKA out of reach, no new invoice is asked for', async () => {
    await lineUp()
    saveCloudDeposit({ depositId: hosaka.make(me(), COST, { paid: true }).deposit_id, pubkey: me(), amountMsats: COST, expiresAt: Math.floor(Date.now() / 1000) + 600, bolt11: 'x' })
    hosaka.refuse = [{ path: /claim$/, status: 503, detail: { error: 'payments_unavailable', message: 'no node' } }]
    await S().commit()
    expect(S().plan?.status).toBe('failed')
    expect(hosaka.count(/POST \/api\/v1\/deposit$/)).toBe(0)
    expect(open()).toHaveLength(1)
  })

  it('an earlier payment is credited once and pays for the move', async () => {
    const to = await lineUp()
    const lost = hosaka.make(me(), COST, { paid: true, expires_at: Math.floor(Date.now() / 1000) - 7200 })
    hosaka.make(me(), 5000, { status: 'settled' })
    await S().commit()
    await vi.waitFor(() => { expect(S().position).toEqual(to) }, { timeout: 5000 })
    expect(lost.status).toBe('settled')
    expect(hosaka.count(/POST \/api\/v1\/deposit$/)).toBe(0)
    expect(hosaka.count(/claim$/)).toBe(1)
  })

  it('looking at the balance finds it too, says so, and asks about each only once', async () => {
    hosaka.make(me(), COST, { paid: true, expires_at: Math.floor(Date.now() / 1000) - 7200 })
    hosaka.make(me(), 9000, { expires_at: Math.floor(Date.now() / 1000) - 7200 })
    await S().refreshBalance()
    expect(S().cloud.balance?.msats).toBe(COST)
    expect(S().cloud.credited?.msats).toBe(COST)
    expect(useToast.getState().toast).toMatchObject({ label: '62 SATS CREDITED', mark: 'hosaka' })
    expect(hosaka.count(/claim$/)).toBe(2)
    // The claims named the balance: it was not asked for beside them.
    expect(hosaka.count(/balance$/)).toBe(0)
    await S().refreshBalance()
    expect(hosaka.count(/claim$/)).toBe(2)
    expect(open()).toEqual([])
  })

  it('a start asks nothing of HOSAKA\'s list, and nothing at all with no payment open', async () => {
    hosaka.make(me(), COST, { paid: true })
    await S().resumeCloudJob()
    expect(hosaka.count(/deposits$|claim$/)).toBe(0)
  })

  it('reloaded after its invoice ran out, a paid one is still credited; an unpaid one goes', async () => {
    const past = Math.floor(Date.now() / 1000) - 600
    for (const paid of [true, false]) {
      const r = hosaka.make(me(), COST, { paid, expires_at: past })
      saveCloudDeposit({ depositId: r.deposit_id, pubkey: me(), amountMsats: COST, expiresAt: past, bolt11: 'x' })
    }
    await S().resumeCloudJob()
    expect(hosaka.bal(me())).toBe(COST)
    expect(S().cloud.credited?.msats).toBe(COST)
    expect(open()).toEqual([])
  })

  it('a top-up whose invoice asks for more than was asked is never shown, and nothing waits on it', async () => {
    for (const lie of [(a: number) => a * 1000, () => null]) {
      hosaka.invoiceMsats = lie
      const shown: unknown[] = []
      const off = useCyberspace.subscribe((st) => { if (st.cloud.invoice) shown.push(st.cloud.invoice) })
      await S().topUp(62)
      off()
      expect(shown).toEqual([])
      expect(S().cloud.balanceError).toMatch(/^HOSAKA sent an invoice (for more than you approved|with no amount)\.$/)
      expect(open()).toEqual([])
    }
  })

  it('a top-up asked for again is credited from the payment already made', async () => {
    const done = S().topUp(62)
    await paying()
    hosaka.refuse = [{ path: /claim$/, status: 401, detail: 'Authentication failed: Invalid event signature' }]
    pay()
    await done
    expect(open()).toHaveLength(1)
    expect(useToast.getState().failure?.meta).toContain('your payment is safe')
    await S().topUp(62)
    expect(hosaka.rows).toHaveLength(1)
    expect(S().cloud.credited?.msats).toBe(COST)
    expect(S().cloud.status).toBe('idle')
  })

  it('another identity signed in meanwhile: the payment waits for the one who paid', async () => {
    const mine = await identity()
    const payer = me()
    await lineUp()
    void S().commit()
    await paying()
    hosaka.rows[0].paid = true
    await identity()
    expect(me()).not.toBe(payer)
    expect(openCloudDeposits(payer)).toHaveLength(1)
    await S().refreshBalance()
    expect(S().cloud.credited).toBeNull()
    expect(hosaka.bal(payer)).toBe(0)
    await as(mine)
    await vi.waitFor(() => { expect(hosaka.bal(payer)).toBe(COST) })
    await vi.waitFor(() => { expect(S().cloud.credited?.msats).toBe(COST) })
    expect(openCloudDeposits(payer)).toEqual([])
  })

  it('an order is bought once', async () => {
    const to = await lineUp()
    hosaka.balances.set(me(), COST * 3)
    hosaka.twice = [/\/hop$/]
    await S().commit()
    await vi.waitFor(() => { expect(S().position).toEqual(to) }, { timeout: 5000 })
    expect(hosaka.jobs.size).toBe(1)
    expect(hosaka.charges).toBe(1)
  })

  const said = (): string => useToast.getState().failure?.meta ?? ''

  it('a move whose order was not answered: the toast says to do the same again, and it costs once', async () => {
    for (const then of [{ status: 429, detail: 'slow down' }, { status: 401, detail: 'Authentication failed: Invalid event signature' }]) {
      await identity()
      const to = await lineUp()
      hosaka.balances.set(me(), COST * 3)
      hosaka.lose = [{ path: /\/hop$/, times: 1, then }]
      const before = hosaka.charges
      useToast.setState({ toast: null, failure: null })
      await S().commit()
      await vi.waitFor(() => { expect(useToast.getState().failure?.label).toBe('YOUR MOVE DID NOT HAPPEN') })
      expect(hosaka.charges).toBe(before + 1)
      expect(said()).toContain('Do it again: you are not charged twice.')
      await S().commit()
      await vi.waitFor(() => { expect(S().position).toEqual(to) }, { timeout: 5000 })
      expect(hosaka.charges).toBe(before + 1)
    }
  })

  it('a HOSAKA that does not say it keeps orders: look at the balance first', async () => {
    await lineUp()
    hosaka.balances.set(me(), COST * 3)
    hosaka.keeps = false
    hosaka.lose = [{ path: /\/hop$/, times: 1 }]
    await S().commit()
    await vi.waitFor(() => { expect(said()).not.toBe('') })
    expect(hosaka.count(/\/hop$/)).toBe(1)
    expect(said()).not.toContain('not charged twice')
    // Known the moment HOSAKA answers: the balance itself, on the same card.
    await vi.waitFor(() => { expect(said()).toBe(`HOSAKA could not be reached. Your HOSAKA balance is ${balanceLabel(hosaka.bal(me()))}.`) })
  })

  it('an order refused outright: nothing was taken, and no other payment is spoken of', async () => {
    await lineUp()
    hosaka.balances.set(me(), COST * 3)
    // An open payment of another day, which the balance made it needless to ask about.
    saveCloudDeposit({ depositId: hosaka.make(me(), 5000).deposit_id, pubkey: me(), amountMsats: 5000, expiresAt: Math.floor(Date.now() / 1000) + 600, bolt11: 'x' })
    hosaka.refuse = [{ path: /\/hop$/, status: 429, detail: 'slow down' }]
    await S().commit()
    await vi.waitFor(() => { expect(said()).not.toBe('') })
    expect(hosaka.charges).toBe(0)
    expect(said()).toContain('Your unused sats are on your HOSAKA balance.')
    expect(said()).not.toContain('If you paid')
  })

  it('an old payment HOSAKA cannot look up stops no top-up and no move', async () => {
    const past = Math.floor(Date.now() / 1000) - 7200
    hosaka.broken.add(hosaka.make(me(), 7000, { expires_at: past }).deposit_id)
    const mine = hosaka.make(me(), 8000, { expires_at: past })
    hosaka.broken.add(mine.deposit_id)
    saveCloudDeposit({ depositId: mine.deposit_id, pubkey: me(), amountMsats: 8000, expiresAt: past, bolt11: 'x' })
    const top = S().topUp(62)
    await paying()
    S().cancelCloud()
    await top
    const to = await lineUp()
    const done = S().commit()
    await paying()
    pay()
    await done
    await vi.waitFor(() => { expect(S().position).toEqual(to) }, { timeout: 5000 })
    // Both are still kept, and credited the day HOSAKA can look them up.
    expect(open()).toEqual(expect.arrayContaining([mine.deposit_id]))
    hosaka.broken.clear()
    mine.paid = true
    await S().refreshBalance()
    expect(mine.status).toBe('settled')
  })

  it('a key whose start was not answered may have been paid from the balance, and that is said', async () => {
    const first = S().buyRegionKey({ ...S().position }, 0, 13, undefined, 62)
    await paying()
    hosaka.lose = [{ path: /start$/, times: 20 }]
    pay()
    expect((await first).ok).toBe(false)
    expect(hosaka.charges).toBe(1)
    await vi.waitFor(() => { expect(said()).toMatch(/Your HOSAKA balance is \d+ sats?\.$/) })
  })

  for (const kind of ['local', 'nip07'] as const) {
    it(`whether it was charged is not known: check the balance (${kind === 'local' ? 'HOSAKA does not answer' : 'no signer is opened to ask'})`, async () => {
      await lineUp()
      hosaka.balances.set(me(), COST * 3)
      hosaka.keeps = false
      hosaka.lose = [{ path: /\/hop$/, times: 1 }]
      let asked = -1
      vi.stubGlobal('fetch', (url: string, init?: Parameters<Hosaka['fetch']>[1]) => {
        if (/\/hop$/.test(url)) {
          asked = hosaka.count(/balance$/)
          useCyberspace.setState({ signerKind: kind })
          hosaka.refuse = [{ path: /balance$/, status: 400, detail: 'not now' }]
        }
        return hosaka.fetch(url, init)
      })
      await S().commit()
      await vi.waitFor(() => { expect(said()).not.toBe('') })
      await new Promise((r) => setTimeout(r, 80))
      expect(said()).toBe('HOSAKA could not be reached. Check your HOSAKA balance before you try again.')
      expect(hosaka.count(/balance$/)).toBe(kind === 'local' ? asked + 1 : asked)
      useCyberspace.setState({ signerKind: 'local' })
    })
  }

  it('with this device\'s clock ahead, a job HOSAKA still waits for is kept', async () => {
    const to = await lineUp()
    const wire = (p: Position) => ({ x: String(p.x), y: String(p.y), z: String(p.z) })
    const row = hosaka.make(me(), COST)
    hosaka.jobs.set('job-7', { id: 'job-7', body: { v1: {} }, started: false, charged: 0, depositId: row.deposit_id })
    storage.setItem('onosendai:cloudJob', JSON.stringify({ version: 2, jobs: { [me()]: {
      version: 1, jobId: 'job-7', pollToken: 't', action: 'hop', pubkey: me(), from: wire(asked!.from), to: wire(to), plane: asked!.plane, prevEventId: asked!.prev,
      costMsats: COST, createdAt: Date.now(), stage: 'awaiting_payment', deposit: { depositId: row.deposit_id, bolt11: 'x', amountMsats: COST, expiresAt: Math.floor(Date.now() / 1000) - 60, paymentHash: 'h' },
    } } }))
    await S().resumeCloudJob()
    expect(loadCloudJob(me())?.jobId).toBe('job-7')
    expect(S().cloud.message).not.toMatch(/expired|dropped/)
    row.paid = true
    await S().resumeCloudJob()
    await vi.waitFor(() => { expect(S().position).toEqual(to) }, { timeout: 5000 })
  })

  describe('a kept job is asked about only at the HOSAKA it was bought from', () => {
    const keep = (to: Position, row: { deposit_id: string }, extra: Record<string, unknown>): void => {
      const wire = (p: Position) => ({ x: String(p.x), y: String(p.y), z: String(p.z) })
      hosaka.jobs.set('job-8', { id: 'job-8', body: { v1: {} }, started: false, charged: 0, depositId: row.deposit_id })
      storage.setItem('onosendai:cloudJob', JSON.stringify({ version: 2, jobs: { [me()]: {
        version: 1, jobId: 'job-8', pollToken: 'tok-8', action: 'hop', pubkey: me(), from: wire(asked!.from), to: wire(to), plane: asked!.plane, prevEventId: asked!.prev,
        costMsats: COST, createdAt: Date.now(), stage: 'awaiting_payment', deposit: { depositId: row.deposit_id, bolt11: 'x', amountMsats: COST, expiresAt: Math.floor(Date.now() / 1000) + 600, paymentHash: 'h' },
        ...extra,
      } } }))
    }
    /** Every address asked, with HOSAKA set to another one now: only http://fake answers. */
    const watch = (): string[] => {
      const asks: string[] = []
      vi.stubGlobal('fetch', (input: unknown, init?: Parameters<typeof hosaka.fetch>[1]) => { asks.push(String(input)); return hosaka.fetch(input, init) })
      useCyberspace.setState({ cloudPrefs: { ...S().cloudPrefs, apiUrl: 'http://elsewhere' } })
      return asks
    }

    it('with another HOSAKA set now, the job, its token and its invoice go to the one it was bought from', async () => {
      const to = await lineUp()
      const row = hosaka.make(me(), COST, { paid: true })
      keep(to, row, { apiUrl: 'http://fake' })
      const asks = watch()
      await S().resumeCloudJob()
      await vi.waitFor(() => { expect(S().position).toEqual(to) }, { timeout: 5000 })
      const elsewhere = asks.filter((u) => u.startsWith('http://elsewhere'))
      expect(elsewhere.filter((u) => u.includes('job-8') || u.includes(row.deposit_id))).toEqual([])
      expect(asks.some((u) => u === `http://fake/api/v1/deposit/${row.deposit_id}/claim`)).toBe(true)
      expect(asks.some((u) => u.startsWith('http://fake/api/v1/jobs/job-8'))).toBe(true)
    })

    it('kept by a build that named no HOSAKA, with another one set now: asked about nowhere, kept, and said so', async () => {
      const to = await lineUp()
      const row = hosaka.make(me(), COST, { paid: true })
      keep(to, row, {})
      const asks = watch()
      await S().resumeCloudJob()
      expect(asks.filter((u) => u.includes('job-8') || u.includes(row.deposit_id))).toEqual([])
      expect(loadCloudJob(me())?.jobId).toBe('job-8')
      expect(S().cloud.message).toBe('A pending cloud job was kept: it was bought from the default HOSAKA. Set that HOSAKA again to RESUME.')
      expect(S().position).not.toEqual(to)
    })

    it('an open deposit that names no HOSAKA is claimed nowhere while another HOSAKA is set', async () => {
      const row = hosaka.make(me(), COST, { paid: true })
      saveCloudDeposit({ depositId: row.deposit_id, pubkey: me(), amountMsats: COST, expiresAt: row.expires_at, bolt11: 'x' })
      const asks = watch()
      await S().resumeCloudJob()
      expect(asks.filter((u) => u.includes(row.deposit_id))).toEqual([])
      expect(open()).toEqual([row.deposit_id])
    })
  })

  it('a region key bought again takes the payment already made', async () => {
    const at = { ...S().position }
    const first = S().buyRegionKey(at, 0, 13, undefined, 62)
    await paying()
    hosaka.refuse = [{ path: /claim$/, status: 401, detail: 'Authentication failed: Invalid event signature' }]
    pay()
    expect((await first).ok).toBe(false)
    expect(open()).toHaveLength(1)
    expect(useToast.getState().failure?.label).toBe('THE KEY WAS NOT BOUGHT')
    await S().buyRegionKey(at, 0, 13, undefined, 62)
    expect(hosaka.rows).toHaveLength(1)
    expect(hosaka.jobs.size).toBe(1)
    expect(hosaka.charges).toBe(1)
  })

  it('a ride asked for again takes the payment already made', async () => {
    const ride = { previousId: S().prevEventId, fromHeight: 100, toHeight: 105, toCoordHex: S().coordHex(), estSeconds: null , approvedMsats: COST}
    const first = S().rideViaHosaka(ride)
    await paying()
    hosaka.refuse = [{ path: /claim$/, status: 401, detail: 'Authentication failed: Invalid event signature' }]
    pay()
    expect(await first).toBe(false)
    expect(open()).toHaveLength(1)
    expect(useToast.getState().failure?.label).toBe('YOUR RIDE DID NOT HAPPEN')
    expect(useToast.getState().failure?.meta).toContain('your payment is safe')
    // This stand-in has no ride to prove, so it ends at the check; what is asked here is only who pays.
    void S().rideViaHosaka(ride)
    await vi.waitFor(() => { expect(hosaka.charges).toBe(1) })
    expect(hosaka.rows).toHaveLength(1)
    expect(hosaka.jobs.size).toBe(1)
    expect(open()).toEqual([])
  })

  it('a signer that asks the person each time: six questions at most to pay for a move, five to look at the balance', async () => {
    const sk = generateSecretKey()
    let questions = 0
    const nostr = { getPublicKey: async () => getPublicKey(sk), signEvent: async (t: EventTemplate) => { if (t.kind === 27235) questions++; return finalizeEvent(t, sk) } }
    vi.stubGlobal('window', { nostr, addEventListener: () => {}, removeEventListener: () => {}, setTimeout, clearTimeout, location: { reload: () => {} } })
    await S().useExtension()
    expect(S().signerKind).toBe('nip07')
    await placeSpawn()
    const past = Math.floor(Date.now() / 1000) - 60
    for (let i = 0; i < 6; i++) hosaka.make(me(), 1000, { expires_at: past })
    // A start asks nothing: these are only on HOSAKA's own list.
    questions = 0
    await S().resumeCloudJob()
    expect(questions).toBe(0)
    await lineUp()
    void S().commit()
    await paying()
    // The balance, the list, three of the open ones, the invoice; then the first look at the new invoice.
    expect(questions).toBeLessThanOrEqual(7)
    expect(hosaka.count(/claim$/)).toBeLessThanOrEqual(4)
    S().cancelPlan()
    questions = 0
    await S().refreshBalance()
    expect(questions).toBeLessThanOrEqual(5)
  })

  it('a job\'s own invoice kept by an earlier build: paid, then run out, it is credited and the job goes on', async () => {
    const to = await lineUp()
    void S().commit()
    await paying()
    S().cancelPlan()
    storage.clear()
    const { job: _none, ...rest } = S().cloud
    void _none
    useCyberspace.setState({ cloud: { ...rest, job: null } })
    // The job as HOSAKA holds it, waiting on its own invoice, which was paid and has since run out.
    const row = hosaka.make(me(), COST, { paid: true, expires_at: Math.floor(Date.now() / 1000) - 60 })
    hosaka.jobs.set('job-9', { id: 'job-9', body: { v1: {} }, started: false, charged: 0, depositId: row.deposit_id })
    const wire = (p: Position) => ({ x: String(p.x), y: String(p.y), z: String(p.z) })
    storage.setItem('onosendai:cloudJob', JSON.stringify({ version: 2, jobs: { [me()]: {
      version: 1, jobId: 'job-9', pollToken: 't', action: 'hop', pubkey: me(), from: wire(asked!.from), to: wire(to), plane: asked!.plane, prevEventId: asked!.prev,
      costMsats: COST, createdAt: Date.now(), stage: 'awaiting_payment', deposit: { depositId: row.deposit_id, bolt11: 'x', amountMsats: COST, expiresAt: row.expires_at, paymentHash: 'h' },
    } } }))
    expect(loadCloudJob(me())?.jobId).toBe('job-9')
    await S().resumeCloudJob()
    await vi.waitFor(() => { expect(S().position).toEqual(to) }, { timeout: 5000 })
    expect(row.status).toBe('settled')
    expect(open()).toEqual([])
  })
})

describe('what did not happen is said', () => {
  beforeAll(placeSpawn)
  beforeEach(async () => {
    storage.clear()
    hosaka = new Hosaka()
    hosaka.result = (order) => (order.v1 ? hopResult(order) : { secret_key: 'a', lookup_id: 'b' })
    vi.stubGlobal('fetch', hosaka.fetch)
    useCalibration.setState({ status: 'measured', hopHeight: 12, sidestepHeight: 12 })
    await identity()
    hosaka.balances.set(me(), COST)
    useCyberspace.setState({ cloud: { ...S().cloud, limits: LIMITS, status: 'idle', job: null, message: null, rideError: null, credited: null, balance: null } })
    useToast.setState({ toast: null, failure: null })
  })
  afterEach(() => { S().cancelPlan(); S().cancelCloud(); S().discardCloudJob(); vi.unstubAllGlobals() })

  /** Said in these very words, and still said once another toast has come up. */
  const said = (label: string, meta: string, resume = false): void => {
    useToast.getState().show({ label: 'GRAVITY', meta: 'ON', mark: 'walk' })
    const f = useToast.getState().failure
    expect({ label: f?.label, meta: f?.meta, resume: f?.resume === true }).toEqual({ label, meta, resume })
  }
  const ride = () => ({ previousId: S().prevEventId, fromHeight: 100, toHeight: 105, toCoordHex: S().coordHex(), estSeconds: null , approvedMsats: COST})

  it('a move HOSAKA could not finish', async () => {
    await lineUp()
    hosaka.fails = 'out of memory'
    await S().commit()
    await vi.waitFor(() => said('YOUR MOVE DID NOT HAPPEN', 'HOSAKA did not finish it. Your sats are back on your HOSAKA balance.'))
    expect(hosaka.bal(me())).toBe(COST)
  })

  it('a ride HOSAKA could not finish', async () => {
    hosaka.fails = 'out of memory'
    expect(await S().rideViaHosaka(ride())).toBe(false)
    said('YOUR RIDE DID NOT HAPPEN', 'HOSAKA did not finish it. Your sats are back on your HOSAKA balance.')
  })

  it('a ride whose proof does not check out here', async () => {
    expect(await S().rideViaHosaka(ride())).toBe(false)
    said('YOUR RIDE DID NOT HAPPEN', 'HOSAKA sent a proof that does not fit. Your sats were spent on it.')
  })

  it('your chain moves while HOSAKA works on your move', async () => {
    await lineUp()
    hosaka.balances.set(me(), COST)
    let answer = (): void => {}
    const out = new Promise<void>((at) => { hosaka.holds.push({ path: /\/jobs\/[^/]+$/, until: new Promise<void>((r) => { answer = r }), at }) })
    const done = S().commit()
    await out
    await movedOn(useCyberspace)
    answer()
    await done
    await vi.waitFor(() => said('YOUR MOVE DID NOT HAPPEN', 'Your chain moved first. Your sats were spent on it.'))
  })

  describe('an old card goes as soon as something new is tried', () => {
    const old = (): void => useToast.getState().fail({ about: 'ride', label: 'YOUR RIDE DID NOT HAPPEN', meta: 'It could not be checked yet.', mark: 'hosaka' })
    const card = () => useToast.getState().failure?.label ?? null
    /** A neighbouring cell: this device computes that itself. */
    const near = (): Position => ({ ...S().position, x: S().position.x ^ 1n })

    it.each<[string, () => Promise<unknown>]>([
      ['a hop this device computes', async () => { useCyberspace.setState({ cursor: near() }); return S().commit() }],
      ['a portal\'s hop', async () => S().hopTo(near(), S().headPlane)],
      ['a hop HOSAKA computes', async () => { await lineUp(); old(); return S().commit() }],
      ['a ride HOSAKA computes', async () => S().rideViaHosaka(ride())],
      ['a key HOSAKA computes', async () => S().buyRegionKey({ ...S().position }, 0, 13, undefined, 62)],
    ])('%s', async (_, start) => {
      // Looked at as it begins: no answer of HOSAKA's has come yet.
      let answer = (): void => {}
      hosaka.holds.push({ path: /./, until: new Promise<void>((r) => { answer = r }), at: () => {} })
      old()
      const done = start()
      await vi.waitFor(() => { expect(S().proof.status === 'computing' || S().cloud.status !== 'idle').toBe(true) })
      expect(card()).toBeNull()
      answer()
      S().cancel()
      S().cancelCloud()
      await done
    })

    it('a step of a walk leaves it: you walk on while you read', async () => {
      old()
      useCyberspace.setState({ walking: true })
      try {
        void S().walkTo(near(), () => true)
        await vi.waitFor(() => { expect(S().proof.status).toBe('computing') })
        expect(card()).toBe('YOUR RIDE DID NOT HAPPEN')
      } finally {
        S().cancel()
        useCyberspace.setState({ walking: false })
      }
    })

    it('a move that is refused before it begins leaves it', async () => {
      old()
      useCyberspace.setState({ cursor: { ...S().position } })
      await S().commit()
      expect(card()).toBe('YOUR RIDE DID NOT HAPPEN')
    })
  })

  describe('RESUME that goes no further says why', () => {
    const keep = (over: Record<string, unknown>): void => {
      const at = { x: String(S().position.x), y: String(S().position.y), z: String(S().position.z) }
      saveCloudJob({ version: 1, jobId: 'job-9', pollToken: 't', action: 'hop', pubkey: me(), from: at, to: at, plane: 0, prevEventId: S().prevEventId, costMsats: COST, createdAt: Date.now(), stage: 'paid', deposit: null, ...over } as never)
    }
    /** An invoice whose time ran out here. */
    const invoice = (paid = false, over: Record<string, unknown> = {}): Record<string, unknown> => {
      const row = hosaka.make(me(), COST, { paid, expires_at: Math.floor(Date.now() / 1000) - 60, ...over })
      return { stage: 'awaiting_payment', deposit: { depositId: row.deposit_id, bolt11: 'x', amountMsats: COST, expiresAt: Math.floor(Date.now() / 1000) - 60, paymentHash: 'h' } }
    }

    it('your chain has moved since', async () => {
      keep({ prevEventId: await movedOn(useCyberspace), stage: 'computing' })
      await S().resumeCloudJob(true)
      said('YOUR MOVE DID NOT HAPPEN', 'Your chain moved first. Your sats were spent on it.')
    })

    it('HOSAKA is out of reach', async () => {
      const kept = invoice()
      keep(kept)
      hosaka.broken.add((kept.deposit as { depositId: string }).depositId)
      await S().resumeCloudJob(true)
      expect(useToast.getState().failure?.meta).toMatch(/^HOSAKA could not be reached\./)
    })

    it('its invoice ran out', async () => {
      keep(invoice(false, { status: 'expired' }))
      await S().resumeCloudJob(true)
      said('YOUR MOVE DID NOT HAPPEN', 'The invoice ran out. Nothing was charged.')
    })

    it('hops paused at HOSAKA, with no route', async () => {
      hosaka.balances.set(me(), COST)
      keep({})
      hosaka.refuse = [{ path: /start$/, status: 503, detail: { error: 'hop_paused', hint: 'Cloud hops are paused.' } }]
      await S().resumeCloudJob(true)
      await vi.waitFor(() => said('YOUR MOVE DID NOT HAPPEN', 'HOSAKA takes no hops right now. Your unused sats are on your HOSAKA balance.'))
    })

    it('picked up by the page itself, nothing is said: you pressed nothing', async () => {
      keep({ prevEventId: 'f'.repeat(64), stage: 'computing' })
      await S().resumeCloudJob()
      expect(useToast.getState().failure).toBeNull()
    })
  })

  it('a ride refused before it began is said beside RIDE, and only there', async () => {
    expect(await S().rideViaHosaka({ ...ride(), previousId: 'f'.repeat(64) })).toBe(false)
    expect({ beside: S().cloud.rideError, card: useToast.getState().failure }).toEqual({ beside: expect.stringMatching(/Your chain moved/), card: null })
  })

  it('a region key HOSAKA could not finish, and one that does not fit', async () => {
    hosaka.fails = 'out of memory'
    expect((await S().buyRegionKey({ ...S().position }, 0, 13, undefined, 62)).ok).toBe(false)
    said('THE KEY WAS NOT BOUGHT', 'HOSAKA did not finish it. Your sats are back on your HOSAKA balance.')
    hosaka.fails = null
    expect((await S().buyRegionKey({ ...S().position }, 0, 14, undefined, 62)).ok).toBe(false)
    said('THE KEY WAS NOT BOUGHT', 'HOSAKA sent a key that does not fit. Your sats were spent on it.')
  })

  it('a paid move you did not sign, and the words go when it is made again', async () => {
    const to = await lineUp()
    const real = S().signEvent
    useCyberspace.setState({ signEvent: async () => { throw new Error('user rejected') } })
    try {
      await S().commit()
      await vi.waitFor(() => said('NOT SIGNED', 'It is paid for and kept.', true))
    } finally { useCyberspace.setState({ signEvent: real }) }
    S().resumePlan()
    await vi.waitFor(() => { expect(S().position).toEqual(to) }, { timeout: 5000 })
    expect(useToast.getState().failure).toBeNull()
  })

  it('hops paused at HOSAKA after you paid for the route', async () => {
    await lineUp()
    hosaka.refuse = [{ path: /hop$/, status: 503, detail: { error: 'hop_paused', hint: 'Cloud hops are paused.' } }]
    await S().commit()
    await vi.waitFor(() => said('YOUR MOVE DID NOT HAPPEN', 'HOSAKA takes no hops right now. Your unused sats are on your HOSAKA balance.'))
  })

  it('a scan whose key was not bought says it once', async () => {
    hosaka.fails = 'out of memory'
    const before = Date.now()
    await useSecrets.getState().buy({ ...S().position }, 0, 13, undefined, 62)
    expect(keyFailedSince(before)).toBe(true)
    expect(keyFailedSince(Date.now() + 1000)).toBe(false)
  })

  it('CANCEL while HOSAKA works is your own choice: nothing is said to have failed', async () => {
    hosaka.working = true
    const done = S().rideViaHosaka(ride())
    await vi.waitFor(() => { expect(hosaka.charges).toBe(1) })
    S().cancelCloud()
    await done
    await new Promise((r) => setTimeout(r, 80))
    expect(useToast.getState().failure).toBeNull()
  })

  it('CANCEL of a paid move while HOSAKA works: the same', async () => {
    hosaka.working = true
    await lineUp()
    void S().commit()
    await vi.waitFor(() => { expect(hosaka.charges).toBe(1) })
    S().cancelPlan()
    S().cancelCloud()
    await new Promise((r) => setTimeout(r, 80))
    expect(useToast.getState().failure).toBeNull()
  })

  it('another identity signs in while HOSAKA works, and it fails: they are told nothing', async () => {
    hosaka.working = true
    const done = S().rideViaHosaka(ride())
    await vi.waitFor(() => { expect(hosaka.charges).toBe(1) })
    await identity()
    hosaka.fails = 'out of memory'
    await done
    await new Promise((r) => setTimeout(r, 80))
    expect(useToast.getState().failure).toBeNull()
  })

  it('another identity signed in: nothing of it is said to them', async () => {
    hosaka.fails = 'out of memory'
    await S().rideViaHosaka(ride())
    expect(useToast.getState().failure).not.toBeNull()
    await identity()
    expect(useToast.getState().failure).toBeNull()
  })
})

describe('paid means paid', () => {
  beforeAll(placeSpawn)
  beforeEach(async () => {
    storage.clear()
    hosaka = new Hosaka()
    hosaka.result = (order) => (order.v1 ? hopResult(order) : { secret_key: 'a', lookup_id: 'b' })
    vi.stubGlobal('fetch', hosaka.fetch)
    useCalibration.setState({ status: 'measured', hopHeight: 12, sidestepHeight: 12 })
    await identity()
    useCyberspace.setState({ cloud: { ...S().cloud, limits: LIMITS, status: 'idle', job: null, message: null, credited: null, balance: null } })
    useToast.setState({ toast: null, failure: null })
    hosaka.log = []
  })
  afterEach(() => { S().cancelPlan(); S().cancelCloud(); S().discardCloudJob(); vi.unstubAllGlobals() })

  /** The next answer to a request like `path` waits for the function this resolves to, once that request is with HOSAKA. */
  const hold = (path: RegExp): { out: Promise<void>; answer: () => void } => {
    let answer = (): void => {}, at = (): void => {}
    const until = new Promise<void>((r) => { answer = r })
    const out = new Promise<void>((r) => { at = r })
    hosaka.holds.push({ path, until, at })
    return { out, answer }
  }
  const settle = (ms = 60): Promise<void> => new Promise((r) => setTimeout(r, ms))
  /** Paid once, never credited: only HOSAKA's own list knows it. */
  const old = (sats = COST): ReturnType<Hosaka['make']> => hosaka.make(me(), sats, { paid: true, expires_at: Math.floor(Date.now() / 1000) - 7200 })
  /** On the line, as after BOARD: a ride can be signed from here. */
  const board = async (): Promise<void> => {
    const s = S(), last = s.events[s.events.length - 1]
    const ev = await s.signEvent(enterHyperspaceTemplate({ createdAt: last.created_at + 1, genesisId: s.genesisId, previousId: s.prevEventId, coordHex: s.coordHex(), proofHash: '0'.repeat(64) }))
    useCyberspace.setState({ events: [...S().events, ev], prevEventId: ev.id, published: { ...S().published, [ev.id]: 'ok' } })
  }
  const ride = () => ({ previousId: S().prevEventId, fromHeight: 100, toHeight: 105, toCoordHex: S().coordHex(), estSeconds: null , approvedMsats: COST})
  /** Nothing is kept, on disk or on screen, and RESUME finds nothing to take sats for. */
  const nothingKept = async (balance: number): Promise<void> => {
    expect({ disk: loadCloudJob(me()), job: S().cloud.job, charged: hosaka.charges }).toEqual({ disk: null, job: null, charged: 0 })
    await S().resumeCloudJob()
    await settle()
    expect({ charged: hosaka.charges, balance: hosaka.bal(me()) }).toEqual({ charged: 0, balance })
  }

  it('a ride cancelled while an earlier payment is being credited is not a paid ride', async () => {
    await board()
    const lost = old()
    const claim = hold(/claim$/)
    const done = S().rideViaHosaka(ride())
    await claim.out
    S().cancelCloud()
    claim.answer()
    expect(await done).toBe(false)
    await settle()
    expect(lost.status).toBe('settled')
    expect(paidRideHere()).toBeNull()
    await nothingKept(COST)
    expect(useToast.getState().failure).toBeNull()
  })

  it('your chain moves while an earlier payment is being credited: not started, and told the sats are on the balance', async () => {
    await board()
    old()
    const claim = hold(/claim$/)
    const done = S().rideViaHosaka(ride())
    await claim.out
    useCyberspace.setState({ prevEventId: 'e'.repeat(64) })
    claim.answer()
    expect(await done).toBe(false)
    expect(useToast.getState().failure).toMatchObject({ label: 'YOUR RIDE DID NOT HAPPEN', meta: 'Your chain moved first. Your sats are on your HOSAKA balance.' })
    expect({ charged: hosaka.charges, balance: hosaka.bal(me()) }).toEqual({ charged: 0, balance: COST })
  })

  it('the same for a move: not bought once your chain has moved', async () => {
    await lineUp()
    hosaka.balances.set(me(), COST)
    const look = hold(/balance$/)
    const done = S().commit()
    await look.out
    hosaka.balances.set(me(), 0)
    old()
    const claim = hold(/claim$/)
    look.answer()
    await claim.out
    useCyberspace.setState({ prevEventId: 'e'.repeat(64) })
    claim.answer()
    await done
    await vi.waitFor(() => { expect(useToast.getState().failure).toMatchObject({ label: 'YOUR MOVE DID NOT HAPPEN', meta: 'Your chain moved first. Your sats are on your HOSAKA balance.' }) })
    expect({ charged: hosaka.charges, balance: hosaka.bal(me()) }).toEqual({ charged: 0, balance: COST })
  })

  it('a move cancelled while an earlier payment is being credited is not a paid move', async () => {
    await lineUp()
    // Enough when the route is planned, short by the time its hop is ordered.
    hosaka.balances.set(me(), COST)
    const look = hold(/balance$/)
    const done = S().commit()
    await look.out
    hosaka.balances.set(me(), 0)
    const lost = old()
    const claim = hold(/claim$/)
    look.answer()
    await claim.out
    expect(hosaka.jobs.size).toBe(1)
    S().cancelCloud()
    claim.answer()
    await done
    await settle()
    expect(lost.status).toBe('settled')
    expect(paidMoveKept()).toBe(false)
    await nothingKept(COST)
    expect(useToast.getState().failure).toBeNull()
  })

  it('a move cancelled before its order, while an earlier payment is being credited, is not a paid move', async () => {
    await lineUp()
    old()
    const claim = hold(/claim$/)
    const done = S().commit()
    await claim.out
    S().cancelCloud()
    claim.answer()
    await done
    await settle()
    expect(hosaka.jobs.size).toBe(0)
    await nothingKept(COST)
    expect(useToast.getState().failure).toBeNull()
  })

  it('a region key cancelled while an earlier payment is being credited is not bought', async () => {
    old()
    const claim = hold(/claim$/)
    const done = S().buyRegionKey({ ...S().position }, 0, 13, undefined, 62)
    await claim.out
    S().cancelCloud()
    claim.answer()
    expect((await done).ok).toBe(false)
    await settle()
    await nothingKept(COST)
    expect(useToast.getState().failure).toBeNull()
  })

  it('credited but not charged yet, a ride is not kept as paid: the app closed then has nothing to resume', async () => {
    await board()
    old()
    const claim = hold(/claim$/)
    const stages: (string | null)[] = []
    const seen = useCyberspace.subscribe(() => { if (hosaka.charges === 0) stages.push(loadCloudJob(me())?.stage ?? null) })
    void S().rideViaHosaka(ride())
    await claim.out
    claim.answer()
    await vi.waitFor(() => expect(hosaka.charges).toBe(1))
    seen()
    expect(stages).not.toContain('paid')
  })

  it('a ride cancelled once HOSAKA has charged for it is a paid ride, and RESUME charges nothing more', async () => {
    await board()
    old()
    hosaka.working = true
    // The order that was short, then the one after the credit.
    let order: { out: Promise<void>; answer: () => void } | null = null
    const claim = hold(/claim$/)
    const done = S().rideViaHosaka(ride())
    await claim.out
    order = hold(/ride$|start$/)
    claim.answer()
    await order.out
    expect(hosaka.charges).toBe(1)
    S().cancelCloud()
    order.answer()
    expect(await done).toBe(false)
    await vi.waitFor(() => expect(loadCloudJob(me())?.stage).toBe('computing'))
    expect(paidRideHere()?.action).toBe('ride')
    void S().resumeCloudJob()
    await vi.waitFor(() => expect(S().cloud.status).toBe('computing'))
    expect({ charged: hosaka.charges, balance: hosaka.bal(me()), jobs: hosaka.jobs.size }).toEqual({ charged: 1, balance: 0, jobs: 1 })
  })

  it('a ride whose order HOSAKA would not take after the credit is not a paid ride, and goes when asked for again', async () => {
    await board()
    old()
    const claim = hold(/claim$/)
    const done = S().rideViaHosaka(ride())
    await claim.out
    hosaka.refuse = [{ path: /ride$|start$/, status: 429, detail: { error: 'too_many_active_jobs', message: 'later' } }]
    claim.answer()
    expect(await done).toBe(false)
    expect(paidRideHere()).toBeNull()
    expect(hosaka.charges).toBe(0)
    void S().rideViaHosaka(ride())
    await vi.waitFor(() => expect(hosaka.charges).toBe(1))
    expect({ jobs: hosaka.jobs.size, asked: hosaka.count(/POST \/api\/v1\/deposit$/) }).toEqual({ jobs: 1, asked: 0 })
  })

  it('an earlier payment that covers a part: the ride still asks for its invoice, and is paid once that is', async () => {
    await board()
    old(COST - 10_000)
    void S().rideViaHosaka(ride())
    await paying()
    expect({ stage: loadCloudJob(me())?.stage, paid: paidRideHere(), charged: hosaka.charges }).toEqual({ stage: 'awaiting_payment', paid: null, charged: 0 })
    hosaka.working = true
    pay()
    await vi.waitFor(() => expect(paidRideHere()?.stage).toBe('computing'))
    expect(hosaka.charges).toBe(1)
  })

  it('a ride kept as paid by the build before, its own invoice never paid: not a paid ride, and RESUME takes nothing', async () => {
    await board()
    const row = hosaka.make(me(), COST)
    hosaka.balances.set(me(), COST)
    hosaka.jobs.set('job-5', { id: 'job-5', body: {}, started: false, charged: 0, depositId: row.deposit_id })
    const { previousId, fromHeight, toHeight, toCoordHex } = ride()
    const at = { x: String(S().position.x), y: String(S().position.y), z: String(S().position.z) }
    saveCloudJob({
      version: 1, jobId: 'job-5', pollToken: 't', action: 'ride', pubkey: me(), from: at, to: at, plane: 0, prevEventId: previousId,
      costMsats: COST, createdAt: Date.now(), stage: 'paid', deposit: { depositId: row.deposit_id, bolt11: 'x', amountMsats: COST, expiresAt: row.expires_at, paymentHash: 'h' },
      ride: { fromHeight, toHeight, toCoordHex },
    })
    expect(paidRideHere()).toBeNull()
    void S().resumeCloudJob()
    await settle(200)
    expect({ charged: hosaka.charges, balance: hosaka.bal(me()) }).toEqual({ charged: 0, balance: COST })
  })
})

describe('the open deposits on this device', () => {
  const dep = (pubkey: string, depositId: string, expiresAt = 2e9) => ({ depositId, pubkey, amountMsats: 1000, expiresAt, bolt11: 'x' })
  const KEY = 'onosendai:cloudDeposit'
  const ids = (pk: string): string[] => openCloudDeposits(pk).map((d) => d.depositId)
  /** What a build before this one does to save: its one entry per identity, in the table it read. */
  const olderSaves = (d: ReturnType<typeof dep>): void => {
    const t = JSON.parse(storage.getItem(KEY) ?? '{"version":2,"deposits":{}}') as { version: 2; deposits: Record<string, unknown> }
    t.deposits[d.pubkey] = d
    storage.setItem(KEY, JSON.stringify(t)); storage.setItem(`${KEY}:kept`, JSON.stringify(t))
  }
  beforeEach(() => storage.clear())

  it('a second one never takes the place of the first, and each goes only by its own id', () => {
    saveCloudDeposit(dep('A', '1', 100)); saveCloudDeposit(dep('A', '2', 200)); saveCloudDeposit(dep('B', '3'))
    expect(ids('A')).toEqual(['2', '1'])
    expect(clearCloudDeposit('A', '2')).toBe(true)
    expect(clearCloudDeposit('A', '2')).toBe(false)
    expect(ids('A')).toEqual(['1'])
    expect(ids('B')).toEqual(['3'])
  })

  it('the one record of an earlier build is carried over, from every shape it had', () => {
    storage.setItem(KEY, JSON.stringify(dep('A', '4')))
    expect(ids('A')).toEqual(['4'])
    storage.clear()
    olderSaves(dep('A', '5'))
    expect(ids('A')).toEqual(['5'])
  })

  it('an older tab beside this one: neither loses the other\'s, and a finished one does not come back', () => {
    saveCloudDeposit(dep('A', 'new', 100))
    olderSaves(dep('A', 'old', 200))
    expect(ids('A')).toEqual(['old', 'new'])
    olderSaves(dep('A', 'older', 300))
    expect(ids('A')).toEqual(['older', 'old', 'new'])
    clearCloudDeposit('A', 'old')
    olderSaves(dep('A', 'old', 200))
    expect(ids('A')).toEqual(['older', 'new'])
  })

  it('storage full: the payment stays open while the page lives', () => {
    const set = storage.setItem
    storage.setItem = () => { throw new Error('QuotaExceededError') }
    try { saveCloudDeposit(dep('A', 'q')) } finally { storage.setItem = set }
    expect(ids('A')).toEqual(['q'])
    expect(clearCloudDeposit('A', 'q')).toBe(true)
    expect(ids('A')).toEqual([])
  })

  it('storage with no room for more: a finished one goes for good, and is told once', () => {
    saveCloudDeposit(dep('A', 'full', 100))
    const set = storage.setItem
    storage.setItem = (k: string, v: string) => {
      if (v.length > (storage.getItem(k) ?? '').length) throw new Error('QuotaExceededError')
      set(k, v)
    }
    try {
      expect(clearCloudDeposit('A', 'full')).toBe(true)
      expect(clearCloudDeposit('A', 'full')).toBe(false)
    } finally { storage.setItem = set }
    expect(ids('A')).toEqual([])
    expect(storage.getItem(KEY) ?? '').not.toContain('full')
    expect(depositDone('full')).toBe(true)
  })

  it('an invoice that ran out a moment ago is asked about once more: a payment can still be on its way', () => {
    const now = Math.floor(Date.now() / 1000)
    saveCloudDeposit(dep('A', 'late', now - 10)); saveCloudDeposit(dep('A', 'gone', now - 900))
    expect(endCloudDeposit('A', { deposit_id: 'late', status: 'expired', expires_at: now - 10 })).toBe(false)
    expect(endCloudDeposit('A', { deposit_id: 'gone', status: 'expired', expires_at: now - 900 })).toBe(false)
    expect(ids('A')).toEqual(['late'])
    expect(endCloudDeposit('A', { deposit_id: 'late', status: 'settled', expires_at: now - 10 })).toBe(true)
    expect(ids('A')).toEqual([])
  })
})
