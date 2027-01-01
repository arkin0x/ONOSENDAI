/**
 * fakeHosaka.ts - for tests: a stand-in HOSAKA that keeps deposits, balances and jobs the way the real one does
 * (hosaka-api routes/deposits.py, nip98/validator.py): a request it has had already is answered 401, an invoice is
 * credited when it is claimed, and one paid is credited after its expiry too. Its `fetch` takes the place of the
 * page's, for the address http://fake only: nothing leaves the process.
 */

import type { HosakaLimits } from '../../lib/hosaka'
import { fakeBolt11 } from './fakeBolt11'

export const LIMITS = { max_hop_height: 25, max_sidestep_height: 29, hop_min_msats: 1000, deposit_min_msats: 1000, deposit_max_msats: 5e9, invoice_ttl_seconds: 3600, hop_proof_version: 2 } as HosakaLimits
/** What every job costs. */
export const COST = 62_000

interface Row { deposit_id: string; pubkey: string; amount_msats: number; status: 'pending' | 'settled' | 'expired'; expires_at: number; paid: boolean }

/** Ids are never used twice, as at HOSAKA. */
let made = 0

/** The stand-in HOSAKA. */
export class Hosaka {
  /** What a finished job carries, from the order it was made of. */
  result: (order: Record<string, unknown>) => unknown = () => ({ secret_key: 'a', lookup_id: 'b' })
  /** Whether jobs are still being computed. */
  working = false
  /** Why every job fails, or null: what it cost goes back to the balance, once. */
  fails: string | null = null
  refunded = new Set<string>()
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
  /** Answers held back: HOSAKA has done what the next request like it asked, and says so once `until` is over. */
  holds: { path: RegExp; until: Promise<unknown>; at?: () => void }[] = []
  /** Deposits it cannot look up. */
  broken = new Set<string>()
  /** Whether it says it keeps an order's key. */
  keeps = true
  charges = 0
  owners = new Map<string, string>()

  /** What each invoice itself asks for, given what HOSAKA says it is for: a test makes it lie. */
  invoiceMsats: (amountMsats: number) => number | null = (a) => a

  bal = (pk: string): number => this.balances.get(pk) ?? 0
  view = (r: Row) => ({ deposit_id: r.deposit_id, status: r.status === 'pending' && Date.now() / 1000 > r.expires_at ? 'expired' : r.status, amount_msats: r.amount_msats, bolt11: fakeBolt11(this.invoiceMsats(r.amount_msats), r.expires_at), payment_hash: 'h', created_at: 1, expires_at: r.expires_at, settled_at: null, settled_msats: r.status === 'settled' ? r.amount_msats : null, preimage: null })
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
    if (!j.started && this.bal(pk) >= COST) { this.balances.set(pk, this.bal(pk) - COST); j.started = true; j.charged++; this.charges++; this.owners.set(id, pk) }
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
      if (this.fails !== null) {
        if (j.started && !this.refunded.has(j.id)) { this.refunded.add(j.id); const whose = this.owners.get(j.id)!; this.balances.set(whose, this.bal(whose) + COST) }
        return [200, { id: m[1], status: 'failed', cost_msats: COST, result: null, error: this.fails }]
      }
      return [200, { id: m[1], status: this.working ? 'computing' : 'completed', cost_msats: COST, result: this.working ? null : this.result(j.body), error: null }]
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
    const said = once()
    const held = this.holds.findIndex((h) => h.path.test(path))
    if (held >= 0) { const [h] = this.holds.splice(held, 1); h.at?.(); await h.until }
    return answer(...said)
  }

  count = (re: RegExp): number => this.log.filter((l) => re.test(l)).length
}
