/**
 * hosakaPaid.test.ts - a payment to HOSAKA always reaches the balance.
 *
 * The real store and the real client (lib/hosaka.ts) against a stand-in HOSAKA that keeps deposits, balances and jobs
 * the way the real one does (hosaka-api routes/deposits.py, nip98/validator.py): a request it has had already is
 * answered 401, an invoice is credited when it is claimed, and one paid is credited after its expiry too. Nothing here
 * leaves this process.
 */

import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'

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
import { clearCloudDeposit, depositDone, endCloudDeposit, loadCloudJob, openCloudDeposits, saveCloudDeposit } from '../../lib/cloud'
import { hopTemplate } from '../../lib/events'
import type { HosakaLimits } from '../../lib/hosaka'
import type { Position } from '../../lib/space'
import { useCyberspace } from '../useCyberspace'
import { hopRefusal } from '../hopHold'
import { placeSpawn } from '../fixtures/placeSpawn'
import { useToast } from '../useToast'

const S = useCyberspace.getState
const LIMITS = { max_hop_height: 25, max_sidestep_height: 29, hop_min_msats: 1000, deposit_min_msats: 1000, deposit_max_msats: 5e9, invoice_ttl_seconds: 3600, hop_proof_version: 2 } as HosakaLimits
const COST = 62_000

interface Row { deposit_id: string; pubkey: string; amount_msats: number; status: 'pending' | 'settled' | 'expired'; expires_at: number; paid: boolean }

/** Ids are never used twice, as at HOSAKA. */
let made = 0

/** The stand-in HOSAKA. */
class Hosaka {
  seen = new Set<string>()
  rows: Row[] = []
  balances = new Map<string, number>()
  log: string[] = []
  jobs = new Map<string, { id: string; body: Record<string, unknown>; started: boolean; charged: number; depositId: string | null }>()
  /** Requests whose answer is lost and which reach HOSAKA a second time: the next one that matches. */
  twice: RegExp[] = []
  refuse: { path: RegExp; status: number; detail: unknown }[] = []
  /** Requests HOSAKA takes while its answer never arrives: how often, and what it says to the next one like it. */
  lose: { path: RegExp; times: number; then?: { status: number; detail: unknown } }[] = []
  /** Deposits it cannot look up. */
  broken = new Set<string>()
  /** Whether it says it keeps an order's key. */
  keeps = true
  charges = 0

  bal = (pk: string): number => this.balances.get(pk) ?? 0
  view = (r: Row) => ({ deposit_id: r.deposit_id, status: r.status === 'pending' && Date.now() / 1000 > r.expires_at ? 'expired' : r.status, amount_msats: r.amount_msats, bolt11: `lnbc-${r.deposit_id}`, payment_hash: 'h', created_at: 1, expires_at: r.expires_at, settled_at: null, settled_msats: r.status === 'settled' ? r.amount_msats : null, preimage: null })
  make = (pubkey: string, amount_msats: number, o: Partial<Row> = {}): Row => {
    const r: Row = { deposit_id: `d${++made}`, pubkey, amount_msats, status: 'pending', expires_at: Math.floor(Date.now() / 1000) + 3600, paid: false, ...o }
    this.rows.unshift(r)
    return r
  }
  claim = (r: Row) => {
    if (r.status !== 'settled') {
      if (r.paid) { r.status = 'settled'; this.balances.set(r.pubkey, this.bal(r.pubkey) + r.amount_msats) }
      else if (Date.now() / 1000 > r.expires_at) r.status = 'expired'
    }
    return { ...this.view(r), balance_msats: this.bal(r.pubkey) }
  }
  start = (pk: string, id: string) => {
    const j = this.jobs.get(id)!
    if (!j.started && this.bal(pk) >= COST) { this.balances.set(pk, this.bal(pk) - COST); j.started = true; j.charged++; this.charges++ }
    const base = { id, status: j.started ? 'computing' : 'pending', cost_msats: COST, poll_token: `tok-${id}`, result: null, error: null, idempotency_key: j.body.idempotency_key }
    if (j.started) return { ...base, payment_required: false, new_balance_msats: this.bal(pk) }
    let row = this.rows.find((r) => r.deposit_id === j.depositId)
    if (!row || row.status !== 'pending') { row = this.make(pk, COST - this.bal(pk)); j.depositId = row.deposit_id }
    return { ...base, payment_required: true, amount_due_msats: row.amount_msats, current_balance_msats: this.bal(pk), deposit: this.view(row) }
  }

  route = (method: string, path: string, pk: string | null, body: Record<string, unknown>): [number, unknown] => {
    for (const [i, r] of this.refuse.entries()) if (r.path.test(path)) { this.refuse.splice(i, 1); return [r.status, { detail: r.detail }] }
    let m: RegExpExecArray | null
    if (path === '/api/v1/limits') return [200, LIMITS]
    if (path === '/api/v1/provider') return [200, { name: 'HOSAKA', ...(this.keeps ? { idempotency: { field: 'idempotency_key' } } : {}) }]
    if (path === '/api/v1/quote') return [200, { action: body.action, cost_msats: COST, within_cap: true, cap: 25, max_height: 13, per_axis_heights: { x: 13, y: 0, z: 0 }, K: 7, tier: 'trivial', est_time: '1 s', est_seconds: 1 }]
    if (path === '/api/v1/balance') return [200, { pubkey: pk, balance_msats: this.bal(pk!), ledger: [] }]
    if (path === '/api/v1/deposits') { const d = this.rows.filter((r) => r.pubkey === pk).map(this.view); return [200, { deposits: d, count: d.length }] }
    if (path === '/api/v1/deposit') return [201, this.view(this.make(pk!, body.amount_msats as number))]
    if ((m = /^\/api\/v1\/deposit\/(.+)\/claim$/.exec(path))) {
      if (this.broken.has(m[1])) return [503, { detail: { error: 'payments_unavailable', message: 'no answer' } }]
      const r = this.rows.find((x) => x.deposit_id === m![1] && x.pubkey === pk)
      return r ? [200, this.claim(r)] : [404, { detail: 'Deposit not found' }]
    }
    if ((m = /^\/api\/v1\/jobs\/([^/]+)\/start$/.exec(path))) return [200, this.start(pk!, m[1])]
    if ((m = /^\/api\/v1\/jobs\/([^/]+)$/.exec(path)) && method === 'GET') {
      const j = this.jobs.get(m[1])!
      return [200, { id: m[1], status: 'completed', cost_msats: COST, result: j.body.v1 ? hopResult(j.body) : { secret_key: 'a', lookup_id: 'b' }, error: null }]
    }
    if (/^\/api\/v1\/(hop|sidestep|region_key|ride)$/.test(path)) {
      const key = body.idempotency_key as string
      let id = [...this.jobs.entries()].find(([, j]) => j.body.idempotency_key === key)?.[0]
      if (!id) { id = `job-${this.jobs.size + 1}`; this.jobs.set(id, { id, body, started: false, charged: 0, depositId: null }) }
      return [201, this.start(pk!, id)]
    }
    return [404, { detail: 'Not Found' }]
  }

  fetch = async (input: unknown, init?: { method?: string; headers?: Record<string, string>; body?: string }): Promise<Response> => {
    const path = new URL(String(input)).pathname
    if (!String(input).startsWith('http://fake/')) throw new Error(`no such place in this test: ${String(input)}`)
    const auth = init?.headers?.authorization
    const answer = (status: number, body: unknown): Response => new Response(JSON.stringify(body), { status })
    const once = (): [number, unknown] => {
      let pk: string | null = null
      if (auth) {
        const ev = JSON.parse(atob(auth.replace(/^Nostr /, ''))) as { id: string; pubkey: string }
        if (this.seen.has(ev.id)) return [401, { detail: 'Authentication failed: Auth event already used' }]
        this.seen.add(ev.id)
        pk = ev.pubkey
      }
      this.log.push(`${init?.method ?? 'GET'} ${path}`)
      return this.route(init?.method ?? 'GET', path, pk, init?.body ? (JSON.parse(init.body) as Record<string, unknown>) : {})
    }
    const gone = this.lose.find((l) => l.times > 0 && l.path.test(path))
    if (gone) {
      once()
      if (--gone.times === 0 && gone.then) this.refuse.push({ path: gone.path, ...gone.then })
      throw new TypeError('Failed to fetch')
    }
    const i = this.twice.findIndex((r) => r.test(path))
    if (i >= 0) { this.twice.splice(i, 1); once() }
    return answer(...once())
  }

  count = (re: RegExp): number => this.log.filter((l) => re.test(l)).length
}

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
    vi.stubGlobal('fetch', hosaka.fetch)
    useCalibration.setState({ status: 'measured', hopHeight: 12, sidestepHeight: 12 })
    useCyberspace.setState({ cloudPrefs: { mode: 'auto', autoMaxSats: 1000, apiUrl: 'http://fake', profile: 'cost' } })
    // A new identity for each: HOSAKA's list is read once per identity.
    await identity()
    useCyberspace.setState({ cloud: { ...S().cloud, limits: LIMITS, status: 'idle', job: null, message: null, credited: null, balance: null } })
    useToast.setState({ toast: null })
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
    expect(useToast.getState().toast).toMatchObject({ label: 'YOUR MOVE DID NOT HAPPEN', mark: 'hosaka' })
    expect(useToast.getState().toast?.meta).toContain('If you paid, your payment is safe: it will be credited.')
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

  it('a top-up asked for again is credited from the payment already made', async () => {
    const done = S().topUp(62)
    await paying()
    hosaka.refuse = [{ path: /claim$/, status: 401, detail: 'Authentication failed: Invalid event signature' }]
    pay()
    await done
    expect(open()).toHaveLength(1)
    expect(useToast.getState().toast?.meta).toContain('your payment is safe')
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

  const said = (): string => useToast.getState().toast?.meta ?? ''

  it('a move whose order was not answered: the toast says to do the same again, and it costs once', async () => {
    for (const then of [{ status: 429, detail: 'slow down' }, { status: 401, detail: 'Authentication failed: Invalid event signature' }]) {
      await identity()
      const to = await lineUp()
      hosaka.balances.set(me(), COST * 3)
      hosaka.lose = [{ path: /\/hop$/, times: 1, then }]
      const before = hosaka.charges
      useToast.setState({ toast: null })
      await S().commit()
      await vi.waitFor(() => { expect(useToast.getState().toast?.label).toBe('YOUR MOVE DID NOT HAPPEN') })
      expect(hosaka.charges).toBe(before + 1)
      expect(said()).toContain('Do the same again to go on: it is not charged twice.')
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
    expect(said()).toContain('look at your HOSAKA balance before you try again')
    expect(said()).not.toContain('not charged twice')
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
    expect(said()).toContain('Nothing was taken from your HOSAKA balance.')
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
    const first = S().buyRegionKey({ ...S().position }, 0, 13)
    await paying()
    hosaka.lose = [{ path: /start$/, times: 20 }]
    pay()
    expect((await first).ok).toBe(false)
    expect(hosaka.charges).toBe(1)
    expect(said()).toContain('or was spent on this job')
  })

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

  it('a region key bought again takes the payment already made', async () => {
    const at = { ...S().position }
    const first = S().buyRegionKey(at, 0, 13)
    await paying()
    hosaka.refuse = [{ path: /claim$/, status: 401, detail: 'Authentication failed: Invalid event signature' }]
    pay()
    expect((await first).ok).toBe(false)
    expect(open()).toHaveLength(1)
    expect(useToast.getState().toast?.label).toBe('THE KEY WAS NOT BOUGHT')
    await S().buyRegionKey(at, 0, 13)
    expect(hosaka.rows).toHaveLength(1)
    expect(hosaka.jobs.size).toBe(1)
    expect(hosaka.charges).toBe(1)
  })

  it('a ride asked for again takes the payment already made', async () => {
    const ride = { previousId: S().prevEventId, fromHeight: 100, toHeight: 105, toCoordHex: S().coordHex(), estSeconds: null }
    const first = S().rideViaHosaka(ride)
    await paying()
    hosaka.refuse = [{ path: /claim$/, status: 401, detail: 'Authentication failed: Invalid event signature' }]
    pay()
    expect(await first).toBe(false)
    expect(open()).toHaveLength(1)
    expect(useToast.getState().toast?.label).toBe('YOUR RIDE DID NOT HAPPEN')
    expect(useToast.getState().toast?.meta).toContain('your payment is safe')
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
