/**
 * hosaka.ts - the HOSAKA cloud-compute API, as this client speaks it.
 *
 * HOSAKA sells the proofs this machine cannot finish: a Cantor hop above the
 * calibrated ceiling, or a Merkle sidestep across a wall taller than a minute
 * of local hashing. This file is the whole wire protocol in one place (the
 * contract is hosaka-audit/client-contract.md): public quotes and limits,
 * NIP-98 signed submits, a poll token for reading a job without signing, and
 * the deposit rail that turns a Lightning invoice into a prepaid balance.
 *
 * Every priced submit carries an idempotency key that is a pure function of
 * what it asks for (idempotencyKeyFor), so every attempt at one job, whether
 * an automatic retry here or the person committing the same step again,
 * names the same job, and a provider that honors keys answers a retry with
 * the job it already made instead of charging twice.
 *
 * Money never touches this file. HOSAKA issues the invoice, any wallet pays
 * it, and the node's own answer is the payment: the client only shows the
 * invoice and asks whether it settled.
 *
 * Pure I/O. Nothing here knows about the store; the caller supplies the
 * signer (a local key, an extension or a bunker, all through one shape) and,
 * in tests, the fetch.
 */

import * as nip98 from 'nostr-tools/nip98'
import { sha256 } from '@noble/hashes/sha2.js'
import type { Plane } from 'cyberspace-core'
import { bytesToHex, type EventTemplate, type NostrEvent } from './events'
import { SANDBOX_REASON, wildSandbox } from './wildWells/switch'

/** The production API. VITE_HOSAKA_URL overrides it (a local HOSAKA is
 * `HOSAKA_LOCAL_COMPUTE=1` on 127.0.0.1:8765). */
export const HOSAKA_DEFAULT_URL = 'https://arkin0x--hosaka-api-api-server.modal.run'

export function defaultHosakaUrl(): string {
  const fromEnv = (import.meta.env?.VITE_HOSAKA_URL as string | undefined)?.trim()
  return fromEnv ? fromEnv.replace(/\/+$/, '') : HOSAKA_DEFAULT_URL
}

/** One request outstanding longer than this is a dead connection, not a slow one. */
const REQUEST_TIMEOUT_MS = 20_000
/**
 * How long a signer gets to sign one request. An extension or a bunker
 * answers over a channel the phone can drop while the tab is in the wallet
 * app; a request that never comes back must not hang the claim poll, which
 * is what left an invoice unrecognised after payment (the spinner stuck,
 * no further polls) until a reload claimed it.
 */
export const SIGN_TIMEOUT_MS = 45_000 // outlasts the store's own patience, one rebuild of the signer, and a second try
/** A poll that has not settled by then is abandoned and the next one goes out. */
export const POLL_HANG_MS = SIGN_TIMEOUT_MS + REQUEST_TIMEOUT_MS + 5_000
/** Contract: claim polls every 3 to 5 s. */
export const CLAIM_INTERVAL_MS = 4_000
/** Contract: job polls every 5 to 15 s; this ramps from the first to the second. */
export const JOB_POLL_MIN_MS = 5_000
export const JOB_POLL_MAX_MS = 15_000
/** Consecutive poll failures (network, 5xx, a 404 while the volume syncs) tolerated before giving up. */
const POLL_FAILURE_LIMIT = 3
/** Past the invoice expiry by this much with the server still saying pending, stop asking. */
const EXPIRY_GRACE_MS = 30_000
/** A job watched longer than this keeps its record for RESUME instead of holding the tab. */
const DEFAULT_JOB_WAIT_MS = 60 * 60 * 1000
/**
 * The waits before asking again about a submit whose answer was lost, one
 * per retry. Asked again only when the provider says, right then, that it
 * honors idempotency keys (see submitPriced); each retry is a fresh signature
 * with the same key.
 */
export const LOST_ANSWER_DELAYS_MS: readonly number[] = [1_500, 4_000]

/**
 * What a job computes: a move's proof, a region key bought on its own, or a
 * hyperjump's ride proof (DECK-0001 v3 §5; hosaka-api #22, arkinox,
 * 2026-10-11).
 */
export type HosakaAction = 'hop' | 'sidestep' | 'region_key' | 'ride'

/** A coordinate as the API takes it: per-axis integers plus the plane. */
export interface HosakaCoord {
  x: bigint
  y: bigint
  z: bigint
  plane: Plane
}

/** One row of a /provider price ladder: the price and the wait for any height up to `max_height`. */
export interface HosakaPriceTier {
  max_height: number
  sats: number
  est_time: string
  est_seconds?: number
}

/**
 * GET /api/v1/provider (hosaka-api#6): how the provider presents itself.
 * Read once per URL next to /limits; absent on providers that predate it,
 * when the built-in HOSAKA presentation stands in.
 */
export interface HosakaProvider {
  version: number
  name: string
  tagline?: string
  homepage?: string
  /** A URL or data URI for the mark shown at the head of the cloud panel, in toasts and as the pulse. */
  logo?: string
  /**
   * What the provider sells. A hop or sidestep names its `max_height`; a
   * ride names `max_blocks` (the most blocks one ride may pass) and
   * `max_block_height` (the newest block HOSAKA can verify headers up to).
   */
  services?: Array<{ type: string; max_height?: number; max_blocks?: number; max_block_height?: number; min_msats?: number }>
  /**
   * The reference price ladders, one row per height. `region_key` prices the
   * key to one aligned cube as its own work, which is not a hop's price at
   * that height (hosaka-api#30); a provider that predates it has only `hop`,
   * and the region key is then read from the hop ladder (lib/deployPlan.ts
   * regionKeyLadder).
   */
  pricing?: { reference?: boolean; hop?: HosakaPriceTier[]; region_key?: HosakaPriceTier[]; sidestep?: HosakaPriceTier[] }
  payments?: { methods?: string[]; deposit_min_msats?: number; deposit_max_msats?: number; invoice_ttl_seconds?: number }
  /**
   * Present on a provider that honors idempotency keys on priced submits
   * (hosaka-api#21): a retry with the same key gets back the job the first
   * attempt made. Read again before every automatic retry; absent then, a
   * lost submit is not asked again automatically.
   */
  idempotency?: { header?: string; body_field?: string; retention_seconds?: number; scope?: string }
  contact?: string
  terms?: string
}

/** GET /api/v1/limits. Clients never hardcode a cap. */
export interface HosakaLimits {
  max_hop_height: number
  max_sidestep_height: number
  hop_min_msats: number
  deposit_min_msats: number
  deposit_max_msats: number
  invoice_ttl_seconds: number
  local_compute?: boolean
  /**
   * The cloud hop maintenance pause (hosaka-api hop_pause): while true no hop
   * is quoted or taken, and `hop_paused_reason` says why. The caps above stay
   * as they are, so the pause is never read as a lower hop cap. Absent on a
   * HOSAKA that predates it, which is the same as false.
   */
  hop_paused?: boolean
  hop_paused_reason?: string | null
  /**
   * The hop proof this HOSAKA makes: 2 is residue openings (spec 5.9 to
   * 5.13), the only kind this client signs. Absent on a HOSAKA that makes
   * the old hop_n proof, from which this client buys no hop (cloudHopsSold).
   */
  hop_proof_version?: number
}

/** The hop cap a client may buy up to: none from a HOSAKA whose hops are not version 2. */
export function cloudHopsSold(limits: Pick<HosakaLimits, 'max_hop_height' | 'hop_proof_version'> | null | undefined): number {
  return limits && limits.hop_proof_version === 2 ? limits.max_hop_height : 0
}

/** Why no hop can be bought now (the pause), or null when hops are open. */
export function cloudHopPause(limits: HosakaLimits | null): string | null {
  if (!limits?.hop_paused) return null
  return limits.hop_paused_reason || 'HOSAKA is not taking hop jobs for a few minutes. Nothing was charged.'
}

/** POST /api/v1/quote: the price the submit route would charge, without submitting. */
export interface HosakaQuote {
  action: HosakaAction
  /** null when the move is over the cap. */
  cost_msats: number | null
  within_cap: boolean
  cap: number
  max_height: number
  per_axis_heights: { x: number; y: number; z: number }
  K: number
  tier: string | null
  est_time: string | null
  /** The wait in seconds, so a route's steps can be added up; older servers omit it. */
  est_seconds?: number | null
  hint: string | null
  /**
   * Axis trees HOSAKA already holds and will not build again, by name, as in
   * ["x"]. A Cantor subtree root is a pure function of its base and height, so
   * a block somebody has crossed lately is already on HOSAKA's disk. The price
   * and the seconds above already have the saving in them; these three say how
   * much of it there was, so the client can show why the number fell. Absent
   * on a HOSAKA that does not keep an index, which is the same as none.
   */
  reused_axes?: string[]
  reuse_saves_msats?: number
  /**
   * What the reuse takes off the wait. Often 0 while the price still falls: the
   * three axes are built side by side, so reusing one only shortens the job
   * when it was the tallest.
   */
  reuse_saves_seconds?: number
  /** True while cloud hops are paused: no price, and the reason in `hint`. */
  paused?: boolean
}

export type HosakaDepositStatus = 'pending' | 'settled' | 'expired'

/** A deposit: an invoice HOSAKA's own node issued for the caller's pubkey. */
export interface HosakaDeposit {
  deposit_id: string
  status: HosakaDepositStatus
  amount_msats: number
  bolt11: string
  payment_hash: string
  /** Seconds since the epoch. */
  created_at: number
  expires_at: number
  settled_at: number | null
  settled_msats: number | null
  preimage: string | null
  /** Present on a claim: the balance after crediting. */
  balance_msats?: number
}

export type HosakaJobStatus = 'pending' | 'computing' | 'completed' | 'failed'

/** One content-addressed root the hop pipeline stored: `public_proof` is the
 * double SHA-256 of the root's bytes, `secret_key` the single one. */
export interface HopEnvelope {
  public_proof: string
  secret_key: string
  file_id?: string
  size_bytes?: number
  download_url?: string
  /** h = 0 axes: the root is the axis value itself. */
  trivial?: boolean
  height?: number
  /** A JSON number; unusable above 2^53 in JS, so never read, only recomputed. */
  base?: number
}

/**
 * `result` of a completed hop job, hop proof version 2 (hosaka-api ha-1, the
 * CLI's contract): the event's `proof`, `mn` and `mp` tags flat, and the
 * region's key. HOSAKA never sends both shapes; a result with none of `seal`,
 * `mn` and `mp` is the old hop_n shape (straddlingV1Hop), never signed.
 *
 * Only these five are read, and the move's geometry, previous event and K are
 * this client's own (cloudVerify.ts). The rest is HOSAKA's bookkeeping.
 */
export interface CloudHopResult {
  /** The `proof` tag: 64 lowercase hex. */
  seal: string
  /** The `mn` tag: 16 lowercase hex, big-endian u64. */
  mn: string
  /** The `mp` tag: exactly 16 x (128 + 64 x depth) lowercase hex. */
  mp: string
  /** The destination's terrain height, a JSON integer; checked against our own, never used. */
  K?: number
  /** region_n.public_proof is the region's lookup id and region_n.secret_key its location decryption key (spec 7.2); sha256(secret_key) = public_proof. */
  region_n: HopEnvelope
  /** Bookkeeping, never read for the proof. */
  max_height?: number
  compute_msats?: number
  storage_msats_24h?: number
  /**
   * The cubes around the destination, one per height, when the hop asked for
   * them. Null while they are still being computed: the hop above is whole
   * and can be verified and signed at once, and the cubes follow on the same
   * job (`keys_pending`).
   */
  destination_keys?: Array<{ height: number; secret_key: string; lookup_id: string; base?: { x: string; y: string; z: string } }> | null
  /** This result is the hop alone; the cubes are still being computed. */
  keys_pending?: boolean
  /** The cubes failed while the hop stands. The hop is yours; the surcharge came back. */
  keys_error?: string | null
  /** What HOSAKA credited back when the cubes failed, in millisats. */
  keys_credit_msats?: number
}

/** `result` of a completed sidestep job (spec 6.8 and 6.10). */
export interface CloudSidestepResult {
  proof_hash: string
  merkle_x: string
  merkle_y: string
  merkle_z: string
  /** Per-axis openings (spec 6.10): the destination leaf's path, then eight paths sampled from G, each a list of sibling hashes leaf first; empty for a still axis. */
  openings: { x: string[][]; y: string[][]; z: string[][] }
  /** The re-roll nonce (spec 6.10) as 16 lowercase hex, exactly the event's `mn` tag. */
  mn: string
  lca_heights: [number, number, number]
  /** JSON numbers above 2^53: never read, only recomputed. */
  bases?: unknown
  v1?: unknown
  v2?: unknown
  previous_event_id: string
  terrain_k: number
  region_m_hex: string
  compute_msats: number
}

/** A job as the API returns it: the row, plus the payment fields a submit or a start adds. */
/** What a completed region_key job carries: §7.2's key and the id it is filed under. */
export interface HosakaRegionKeyResult {
  secret_key: string
  lookup_id: string
  height: number
  base: { x: number | string; y: number | string; z: number | string }
}

/**
 * POST /api/v1/ride/quote (public, hosaka-api #22): what a ride would cost
 * and how long HOSAKA would take, without buying it. `cost_msats` is null and
 * `refusal` set when HOSAKA would not take the ride.
 */
export interface HosakaRideQuote {
  action?: 'ride'
  from_height?: number
  to_height?: number
  blocks: number
  attempts?: number
  cost_msats: number | null
  within_cap: boolean
  max_blocks?: number
  max_block_height?: number
  est_seconds?: number | null
  /** A human reading of est_seconds, such as "~10 min". */
  est_time?: string | null
  refusal?: { error?: string; hint?: string } | null
}

/**
 * `result` of a completed ride job: the hyperjump's `proof`, `mp` and `mn`
 * tags as they are, and the ride they were computed for. Checked here at
 * Level 1 before anything is signed (lib/cloudRide.ts), whatever HOSAKA
 * says it checked.
 */
export interface CloudRideResult {
  root: string
  mp: string
  mn: string
  previous_event_id: string
  from_height: number
  to_height: number
  blocks?: number
  attempts?: number
  openings_version?: number
  proof_type?: string
  compute_msats?: number
}

export interface HosakaJob {
  id: string
  status: HosakaJobStatus
  job_type?: string
  cost_msats: number
  /** Shown once, in the creation response. */
  poll_token?: string
  result: unknown
  error: string | null
  created_at?: number
  payment_required?: boolean
  amount_due_msats?: number
  current_balance_msats?: number
  balance_debited?: boolean
  previous_balance_msats?: number
  new_balance_msats?: number
  deposit?: HosakaDeposit
  next?: string
  /** The submit's idempotency key, echoed by a provider that honors it. */
  idempotency_key?: string
  /** True when this answer is the job an earlier attempt with the same key made. */
  idempotent_replay?: boolean
  /** The failed job this one replaced under the same key. */
  replaces_job_id?: string
  /**
   * Set by this client, not the server: the submit was answered 409 because
   * its key already holds a job made with other options (a cube setting
   * changed since), and this is that job, followed instead of paying for a
   * second one. The caller tells the player their new choice did not apply.
   */
  followed_existing?: boolean
}

export interface HosakaBalance {
  pubkey: string
  balance_msats: number
  ledger: unknown[]
}

/**
 * What the API said no to, or what stopped the request. `code` is the server's
 * machine-readable `error` when it sent one (`height_exceeds_hosaka_cap`,
 * `too_many_active_jobs`, `service_busy`, `payments_unavailable`), `network`
 * when the request never got an answer, `aborted` when the caller cancelled.
 */
export class HosakaError extends Error {
  readonly status: number
  readonly code: string | null
  readonly detail: unknown
  /** Seconds the server asked to wait (Retry-After, or the body's retry_after_seconds); null when it named none. */
  retryAfterSeconds: number | null = null

  /**
   * Set on a priced order that failed after HOSAKA may have taken it (submitPriced): the last failure's own words do not
   * say whether it was charged. 'repeat' when HOSAKA keeps keys, so the same order again names the same job; 'unsure'
   * when that is not known, so another could be charged as well.
   */
  orderOut: 'repeat' | 'unsure' | null = null

  constructor(status: number, code: string | null, message: string, detail?: unknown) {
    super(message)
    this.name = 'HosakaError'
    this.status = status
    this.code = code
    this.detail = detail
    const d = detail !== null && typeof detail === 'object' ? (detail as Record<string, unknown>) : null
    const wait = d?.retry_after_seconds
    if (typeof wait === 'number' && Number.isFinite(wait) && wait >= 0) this.retryAfterSeconds = wait
  }

  static fromResponse(status: number, body: unknown, retryAfter?: string | null): HosakaError {
    const err = HosakaError.fromBody(status, body)
    const header = retryAfter !== undefined && retryAfter !== null && /^\d+$/.test(retryAfter.trim()) ? Number(retryAfter.trim()) : null
    if (header !== null) err.retryAfterSeconds = header
    return err
  }

  private static fromBody(status: number, body: unknown): HosakaError {
    const detail = body !== null && typeof body === 'object' && 'detail' in body
      ? (body as { detail: unknown }).detail
      : body
    let code: string | null = null
    let message = `HOSAKA answered ${status}`
    if (typeof detail === 'string') {
      message = detail
    } else if (detail !== null && typeof detail === 'object' && !Array.isArray(detail)) {
      const d = detail as Record<string, unknown>
      if (typeof d.error === 'string') code = d.error
      const text = typeof d.hint === 'string' ? d.hint : typeof d.message === 'string' ? d.message : null
      message = [code, text].filter((s): s is string => !!s).join(': ') || message
    }
    return new HosakaError(status, code, message, detail)
  }

  /**
   * Nothing here says the request was refused, so it is worth asking again
   * later: no answer came back (status 0), the server failed (5xx), or it was
   * busy (429). That is not the same as nothing having happened. A read or a
   * /start can always be asked again. A priced submit whose answer was lost
   * may have made its job and charged for it; asking again is safe only
   * because every submit carries its job's idempotency key, which a provider
   * that honors keys answers with the same job (submitPriced).
   */
  get transient(): boolean {
    if (this.alreadyHeard) return true
    return this.status === 0 && this.code !== 'aborted' || this.status >= 500 || this.status === 429
  }

  /**
   * The request went out and its outcome is unknown: the connection dropped
   * or timed out, or the server failed while answering. A signer that never
   * signed (sign_timeout, sign_failed) and a cancel are not lost answers,
   * since nothing was sent; a 429 is an answer, a refusal.
   */
  get answerLost(): boolean {
    // A 503 hop_paused is an answer: HOSAKA refused the hop and charged
    // nothing (charged: false), so asking again at once only asks the signer
    // for nothing. RESUME asks again once hops reopen.
    if (this.code === 'hop_paused') return false
    if (this.alreadyHeard) return true
    return (this.status === 0 && this.code === 'network') || this.status >= 500
  }

  /**
   * 401 "Auth event already used": HOSAKA had this very request already, signature and all, and took it; only its
   * answer never got here. So never a refusal: an answer lost like any other, asked for again under a fresh signature.
   */
  get alreadyHeard(): boolean {
    return this.status === 401 && /auth event already used/i.test(this.message)
  }

  /** The cloud hop maintenance pause (503 hop_paused): nothing was charged, and the same job can be asked for once hops reopen. */
  get hopPaused(): boolean {
    return this.status === 503 && this.code === 'hop_paused'
  }

  /**
   * 409 price_above_approved: HOSAKA's price is above the max_cost_msats sent with the order, and nothing was made or
   * charged. With its price now, in msats (null when it named none); null for any other answer.
   */
  get priceAboveApproved(): { costMsats: number | null } | null {
    if (this.status !== 409 || this.code !== 'price_above_approved') return null
    const d = this.detail !== null && typeof this.detail === 'object' ? (this.detail as Record<string, unknown>) : null
    const cost = d?.cost_msats
    return { costMsats: typeof cost === 'number' && Number.isFinite(cost) && cost >= 0 ? cost : null }
  }

  /** A job HOSAKA will not run (400 job_not_runnable): it is failed, anything paid is back in the balance, and the record is worthless. */
  get jobNotRunnable(): boolean {
    return this.status === 400 && this.code === 'job_not_runnable'
  }

  /** The words HOSAKA gave, without the machine code in front. */
  get hint(): string | null {
    const d = this.detail !== null && typeof this.detail === 'object' ? (this.detail as Record<string, unknown>) : null
    return typeof d?.hint === 'string' && d.hint !== '' ? d.hint : null
  }
}

/**
 * A sleep that a button can cut short: the invoice modal's CHECK PAYMENT
 * wakes the claim poll instead of waiting out the interval.
 */
export interface Waker {
  wait: (ms: number, signal?: AbortSignal) => Promise<void>
  wake: () => void
}

export function createWaker(): Waker {
  let pending: (() => void) | null = null
  return {
    wait: (ms, signal) =>
      new Promise<void>((resolve) => {
        const done = (): void => {
          clearTimeout(timer)
          signal?.removeEventListener('abort', done)
          if (pending === done) pending = null
          resolve()
        }
        const timer = setTimeout(done, ms)
        pending = done
        if (signal?.aborted) done()
        else signal?.addEventListener('abort', done, { once: true })
      }),
    wake: () => { pending?.() },
  }
}

/**
 * JSON with bigints written as bare integer literals. Coordinates are 85-bit
 * and the API takes them as integers, which JSON.stringify refuses and a
 * Number would round.
 */
export function jsonWithBigints(value: unknown): string {
  return JSON.stringify(value, (_key, v: unknown) => (typeof v === 'bigint' ? `__big:${v.toString()}` : v))
    .replace(/"__big:(\d+)"/g, '$1')
}

/**
 * JSON.parse that keeps every integer exact: a bare integer literal too big
 * for a double (hosaka-api is Python, and sends an 85-bit coordinate such as
 * a region key's `base` as one) comes back as its decimal string instead of
 * a Number with its low bits gone. Every other value parses as JSON.parse
 * parses it. Readers take such fields with lib/secrets/base exactInteger,
 * which accepts the string, a bigint or a safe integer, and refuses the rest.
 */
export function parseJsonExactIntegers(text: string): unknown {
  let out = ''
  let i = 0
  const n = text.length
  while (i < n) {
    const c = text[i]
    if (c === '"') {
      // A string, copied whole: a number inside it is not a number.
      let j = i + 1
      while (j < n && text[j] !== '"') j += text[j] === '\\' ? 2 : 1
      out += text.slice(i, j + 1)
      i = j + 1
      continue
    }
    if (c === '-' || (c >= '0' && c <= '9')) {
      const m = /^-?\d+(\.\d+)?([eE][+-]?\d+)?/.exec(text.slice(i, i + 400))
      if (m) {
        const token = m[0]
        const integer = m[1] === undefined && m[2] === undefined
        out += integer && !Number.isSafeInteger(Number(token)) ? `"${token}"` : token
        i += token.length
        continue
      }
    }
    out += c
    i++
  }
  return JSON.parse(out)
}

function randomNonce(): string {
  const bytes = new Uint8Array(8)
  crypto.getRandomValues(bytes)
  let hex = ''
  for (const b of bytes) hex += b.toString(16).padStart(2, '0')
  return hex
}

function abortError(): HosakaError {
  return new HosakaError(0, 'aborted', 'cancelled')
}

/** JSON with object keys sorted at every level and bigints as decimal strings: the same value, the same text. */
function canonicalJson(value: unknown): string {
  if (typeof value === 'bigint') return JSON.stringify(value.toString())
  if (Array.isArray(value)) return `[${value.map(canonicalJson).join(',')}]`
  if (value !== null && typeof value === 'object') {
    const obj = value as Record<string, unknown>
    return `{${Object.keys(obj).filter((k) => obj[k] !== undefined).sort().map((k) => `${JSON.stringify(k)}:${canonicalJson(obj[k])}`).join(',')}}`
  }
  return JSON.stringify(value)
}

/** The body of a hop or sidestep submit, before its key is added. */
export function moveBody(v1: HosakaCoord, v2: HosakaCoord, previousEventId: string, wants?: HopWants): Record<string, unknown> {
  return { v1, v2, previous_event_id: previousEventId, ...(wants?.destinationKeys ? { destination_keys: true } : {}) }
}

/**
 * What a hop or sidestep is, for its idempotency key: the move and the chain
 * head, without the cubes flag. The same move with and without destination
 * keys is one proof, so it is one key, exactly as hosaka-api's own derived
 * key leaves the flag out. The server then answers a changed flag with 409
 * and the job already running, which submitPriced follows: one charge.
 */
export function moveIdentity(v1: HosakaCoord, v2: HosakaCoord, previousEventId: string): Record<string, unknown> {
  return moveBody(v1, v2, previousEventId)
}

/**
 * The body of a ride submit, before its key is added: the chain head every
 * leaf is seeded by (§5.3) and the two blocks. It is also the ride's
 * identity: the same ride from the same head is one job and one charge, and
 * hosaka-api derives its own key from exactly these three fields.
 */
export function rideBody(previousEventId: string, fromHeight: number, toHeight: number): Record<string, unknown> {
  return { previous_event_id: previousEventId, from_height: fromHeight, to_height: toHeight }
}

/** The body of a region key submit, before its key is added. */
export function regionKeyBody(at: { x: bigint; y: bigint; z: bigint }, height: number): Record<string, unknown> {
  return { x: at.x.toString(), y: at.y.toString(), z: at.z.toString(), height }
}

/**
 * What a region key purchase is, for its idempotency key: the cube actually
 * computed, its corner aligned to 2^height on each axis, not the point it was
 * asked about. Two points in one cube are one job and one charge, the same
 * rule hosaka-api applies to its own default key and fingerprint.
 */
export function regionKeyIdentity(at: { x: bigint; y: bigint; z: bigint }, height: number): Record<string, unknown> {
  const h = BigInt(height)
  const corner = (v: bigint): string => ((v >> h) << h).toString()
  return { cube: { x: corner(at.x), y: corner(at.y), z: corner(at.z) }, height }
}

/**
 * The idempotency key of one logical job: a hash of the action and what the
 * job is (moveIdentity for a move, regionKeyIdentity for a region key). The
 * same move from the same chain head is always the same key, so it survives a
 * reload, a failed route committed again, and any number of retries, and
 * needs nothing persisted. A different move, head, plane, cube or height is a
 * different key; a hop's cube setting is not part of it.
 * When the head moves the key changes with it, which is right: a proof bound
 * to the old head is worthless. A provider that honors keys scopes them to the
 * signing pubkey, and lets a key whose job failed start a new one.
 */
export function idempotencyKeyFor(action: HosakaAction, body: Record<string, unknown>): string {
  const digest = sha256(new TextEncoder().encode(`onosendai/1\n${action}\n${canonicalJson(body)}`))
  return `onosendai-${bytesToHex(digest)}`
}

export interface WaitForDepositOptions {
  signal?: AbortSignal
  /** Seconds since the epoch; polling stops a little after it. */
  expiresAt?: number
  intervalMs?: number
  waker?: Waker
  /** Every answer from the node, settled or not, so a manual check can show it landed. */
  onPoll?: (dep: HosakaDeposit) => void  /** A poll that failed (timed out, 5xx, dropped socket); the wait goes on, the UI can stop spinning. */
  onPollError?: (err: unknown) => void
}

export interface WaitForJobOptions {
  signal?: AbortSignal
  /** Every poll's answer, for progress. */
  onPoll?: (job: HosakaJob) => void
  maxWaitMs?: number
  /**
   * Stop early on a job that is not finished but has delivered what the
   * caller was waiting for. A staged hop is the case: its own proof is whole
   * while the destination cubes are still being computed, so the move can be
   * signed now and the cubes collected later on the same job.
   */
  stopWhen?: (job: HosakaJob) => boolean
}

/**
 * A job whose hop is deliverable but whose cubes are not: the staged first
 * answer. `completed` is not staged, whatever else it says, since everything
 * that job will ever hold is already in it.
 */
export function keysPending(job: HosakaJob): boolean {
  if (job.status !== 'computing' && job.status !== 'pending') return false
  return (job.result as CloudHopResult | null)?.keys_pending === true
}

/**
 * What a hop is asked to bring back besides its own key. `destinationKeys`
 * asks HOSAKA for the keys of the cubes around where the hop lands, heights
 * 13 up to the tallest axis or 20, one cube per height, priced into the
 * quote. The client asks only under the LOOT profile: COST and TIME keep
 * nothing from a hop, so they should not pay for the extra trees a short
 * axis needs. Sent as `destination_keys: true` and left out otherwise, so a
 * request that does not want them is byte for byte what it was; a HOSAKA
 * that does not know the field yet ignores it.
 */
export interface HopWants {
  destinationKeys?: boolean
}

export interface HosakaClientOptions {
  apiUrl: string
  /** Signs the kind 27235 auth event: the store's signer, whatever kind it is. */
  sign: (template: EventTemplate) => Promise<NostrEvent>
  /** Tests inject one; the app uses the global. */
  fetch?: typeof fetch
  /** The waits before each retry of a lost submit answer; tests shorten them. */
  lostAnswerDelaysMs?: readonly number[]
}

export interface HosakaClient {
  readonly apiUrl: string
  limits: (signal?: AbortSignal) => Promise<HosakaLimits>
  /** Absent on a client built before providers presented themselves. */
  provider?: (signal?: AbortSignal) => Promise<HosakaProvider>
  quote: (action: HosakaAction, v1: HosakaCoord, v2: HosakaCoord, signal?: AbortSignal, wants?: HopWants) => Promise<HosakaQuote>
  /**
   * `maxCostMsats` on every priced submit: the price the person approved. A HOSAKA that reads it answers 409
   * price_above_approved, charging nothing, when its price is higher (HosakaError.priceAboveApproved); one that does
   * not ignores it, and the answer's cost is checked here instead (lib/cloud.ts overApproved).
   */
  submitHop: (v1: HosakaCoord, v2: HosakaCoord, previousEventId: string, signal?: AbortSignal, wants?: HopWants, maxCostMsats?: number) => Promise<HosakaJob>
  submitSidestep: (v1: HosakaCoord, v2: HosakaCoord, previousEventId: string, signal?: AbortSignal, maxCostMsats?: number) => Promise<HosakaJob>
  /**
   * The key to the aligned cube of side 2^height around a coordinate.
   *
   * Not a movement: a hop's region is the three axes at their own crossing
   * heights, which is a box, and everything is hidden in a cube. This computes
   * the cube, which is what actually opens anything.
   */
  submitRegionKey: (at: { x: bigint; y: bigint; z: bigint }, height: number, signal?: AbortSignal, maxCostMsats?: number) => Promise<HosakaJob>
  /** Prices a ride without buying it; public, so no signer prompt. */
  rideQuote: (fromHeight: number, toHeight: number, signal?: AbortSignal) => Promise<HosakaRideQuote>
  /**
   * Buys a ride's proof: signed, priced, keyed by rideBody, so a lost answer
   * and a second tap on the same ride name the job the first one made.
   * `onSent`: the signed order is on its way, so from here on it may be charged.
   */
  submitRide: (previousEventId: string, fromHeight: number, toHeight: number, signal?: AbortSignal, onSent?: () => void, mayAsk?: () => boolean, maxCostMsats?: number) => Promise<HosakaJob>
  /** Reads with the poll token; no signature, so a bunker is never prompted per poll. */
  getJob: (jobId: string, pollToken: string, signal?: AbortSignal) => Promise<HosakaJob>
  /**
   * Every job of the signed-in pubkey, with its result (GET /api/v1/jobs,
   * NIP-98 signed): for reading a finished job again when its poll token was
   * not kept. Reads only; nothing is bought.
   */
  listJobs?: (signal?: AbortSignal) => Promise<{ jobs: HosakaJob[]; count?: number }>
  startJob: (jobId: string, signal?: AbortSignal) => Promise<HosakaJob>
  claimDeposit: (depositId: string, signal?: AbortSignal, mayAsk?: () => boolean) => Promise<HosakaDeposit>
  /** Every deposit of the signed-in pubkey, newest first (GET /api/v1/deposits, signed). Reads only: a paid one is credited by claiming it. */
  listDeposits?: (mayAsk?: () => boolean) => Promise<{ deposits: HosakaDeposit[]; count?: number }>
  balance: (signal?: AbortSignal) => Promise<HosakaBalance>
  deposit: (amountMsats: number, signal?: AbortSignal) => Promise<HosakaDeposit>
  /**
   * Claim-poll until HOSAKA says settled or expired. Past the invoice's time by this device's clock with HOSAKA still
   * saying pending, resolves with it pending: only HOSAKA's word ends a deposit, so the caller keeps it.
   */
  waitForDeposit: (depositId: string, opts?: WaitForDepositOptions) => Promise<HosakaDeposit>
  /** Poll until completed or failed. Resolves with the final job. */
  waitForJob: (jobId: string, pollToken: string, opts?: WaitForJobOptions) => Promise<HosakaJob>
}

interface RequestInit {
  method: 'GET' | 'POST'
  body?: unknown
  /** Sign a fresh NIP-98 event for this request. */
  auth?: boolean
  headers?: Record<string, string>
  signal?: AbortSignal
  /** Called as the request leaves, once signed: an abort before it means HOSAKA never heard of it. */
  onSent?: () => void
  /** Asked before and after signing: false ends it as an abort does, so another identity never signs for this request. */
  mayAsk?: () => boolean
}

/** The asks that cost nothing, allowed in a wild wells sandbox though they are POSTs: the prices. */
export const FREE_IN_SANDBOX: ReadonlySet<string> = new Set(['/api/v1/quote', '/api/v1/ride/quote'])

export function createHosaka(opts: HosakaClientOptions): HosakaClient {
  const apiUrl = opts.apiUrl.replace(/\/+$/, '')
  // Looked up per call so a test that stubs the global after construction still wins.
  const doFetch: typeof fetch = opts.fetch ?? ((input, init) => globalThis.fetch(input, init))

  const lostAnswerDelays = opts.lostAnswerDelaysMs ?? LOST_ANSWER_DELAYS_MS

  /** The ids of the authorizations signed lately: none goes out twice. */
  const signedBefore = new Set<string>()

  /**
   * A fresh kind 27235 event per request. The server remembers every event id
   * it has accepted for the freshness window, so the same token can never be
   * sent twice; the nonce tag makes two requests signed in the same second
   * distinct events, which nostr-tools' template alone would not.
   */
  const authorization = async (url: string, method: string): Promise<string> => {
    const token = nip98.getToken(
      url,
      method,
      async (template) => {
        const signed = await opts.sign({ ...template, tags: [...template.tags, ['nonce', randomNonce()]] })
        // A signer that answers with an event it gave before: sent again, HOSAKA would turn it away. Asked again instead.
        if (signedBefore.has(signed.id)) throw new HosakaError(0, 'sign_failed', 'the signer answered with an event it had signed before')
        signedBefore.add(signed.id)
        if (signedBefore.size > 500) signedBefore.delete(signedBefore.values().next().value!)
        return signed
      },
      true,
    )
    let timer: ReturnType<typeof setTimeout> | undefined
    const late = new Promise<never>((_, reject) => {
      timer = setTimeout(() => reject(new HosakaError(0, 'sign_timeout', 'the signer did not answer in time')), SIGN_TIMEOUT_MS)
    })
    try {
      return await Promise.race([token, late])
    } catch (err) {
      // Whatever the signer's failure, a poll must not die of it: as a
      // transient HosakaError the loop asks again.
      if (err instanceof HosakaError) throw err
      throw new HosakaError(0, 'sign_failed', err instanceof Error ? err.message : String(err))
    } finally {
      clearTimeout(timer)
    }
  }

  /** The promise, or a poll_timeout once POLL_HANG_MS has passed without it settling. */
  const guarded = async <T>(work: Promise<T>): Promise<T> => {
    let timer: ReturnType<typeof setTimeout> | undefined
    const late = new Promise<never>((_, reject) => {
      timer = setTimeout(() => reject(new HosakaError(0, 'poll_timeout', 'HOSAKA did not answer in time')), POLL_HANG_MS)
    })
    try {
      return await Promise.race([work, late])
    } finally {
      clearTimeout(timer)
    }
  }

  const request = async <T>(path: string, init: RequestInit): Promise<T> => {
    // A wild wells sandbox spends nothing (lib/wildWells/switch.ts): what it plays is never published, so no paid job is
    // started or ordered and no deposit made or claimed. Prices and reads still come (FREE_IN_SANDBOX). Nothing is
    // signed for it either.
    if (wildSandbox() && init.method !== 'GET' && !FREE_IN_SANDBOX.has(path)) throw new HosakaError(0, 'sandbox', SANDBOX_REASON)
    const url = apiUrl + path
    const headers: Record<string, string> = { accept: 'application/json', ...(init.headers ?? {}) }
    if (init.body !== undefined) headers['content-type'] = 'application/json'
    // An ended flow asks the signer for nothing. A switch of identity ends
    // the cloud flow by aborting its signal, and the authorization was signed
    // first: the identity signed in now was asked to sign for the old one's
    // request (identity-switch audit, 2026-11-19). Looked at again after the
    // signature, which can take a remote signer a while.
    const ended = (): boolean => init.signal?.aborted === true || init.mayAsk?.() === false
    if (ended()) throw abortError()
    if (init.auth) headers.authorization = await authorization(url, init.method)

    if (ended()) throw abortError()
    const timeout = new AbortController()
    const onOuterAbort = (): void => timeout.abort()
    init.signal?.addEventListener('abort', onOuterAbort, { once: true })
    const timer = setTimeout(() => timeout.abort(), REQUEST_TIMEOUT_MS)

    let res: Response
    init.onSent?.()
    try {
      res = await doFetch(url, {
        method: init.method,
        headers,
        body: init.body === undefined ? undefined : jsonWithBigints(init.body),
        signal: timeout.signal,
      })
    } catch (err) {
      if (init.signal?.aborted) throw abortError()
      throw new HosakaError(0, 'network', err instanceof Error ? err.message : String(err))
    } finally {
      clearTimeout(timer)
      init.signal?.removeEventListener('abort', onOuterAbort)
    }

    const text = await res.text()
    let data: unknown = null
    if (text) {
      // Integers too big for a double stay exact, as decimal strings (parseJsonExactIntegers).
      try { data = parseJsonExactIntegers(text) } catch { data = text }
    }
    if (!res.ok) throw HosakaError.fromResponse(res.status, data, res.headers?.get?.('retry-after'))
    return data as T
  }

  /**
   * A signed request that buys nothing by itself (a read, a claim, a /start, an invoice): when HOSAKA already had it and
   * its answer was lost (alreadyHeard), asked again under a fresh signature, as often as any lost answer is.
   */
  const signed = async <T>(path: string, init: Omit<RequestInit, 'auth'>): Promise<T> => {
    for (const delay of lostAnswerDelays) {
      try {
        return await request<T>(path, { ...init, auth: true })
      } catch (err) {
        if (!(err instanceof HosakaError && err.alreadyHeard)) throw err
      }
      await sleep(delay, init.signal)
      if (init.signal?.aborted) throw abortError()
    }
    return request<T>(path, { ...init, auth: true })
  }

  const wanted = (wants?: HopWants): Record<string, unknown> => (wants?.destinationKeys ? { destination_keys: true } : {})

  /**
   * Whether the latest submit answer this client got echoed its key. One that
   * did not came from a server that ignores keys (an older build, a rollback,
   * another provider), and until a later answer echoes again nothing is asked
   * again on its own. Never remembered as a yes: see providerHonorsKeysNow.
   */
  let lastAnswerEchoed: boolean | null = null
  /**
   * Does the provider say, right now, that it honors keys? Read fresh before
   * every automatic retry rather than remembered from when the tab opened, so
   * a server rolled back since is caught before it makes a second job.
   * "unknown" when /provider could not be read (the network still down).
   */
  const providerHonorsKeysNow = async (signal?: AbortSignal): Promise<'yes' | 'no' | 'unknown'> => {
    try {
      const p = await request<HosakaProvider>('/api/v1/provider', { method: 'GET', signal })
      return p !== null && typeof p === 'object' && typeof p.idempotency === 'object' && p.idempotency !== null ? 'yes' : 'no'
    } catch (err) {
      if (signal?.aborted) throw abortError()
      return err instanceof HosakaError && err.answerLost ? 'unknown' : 'no'
    }
  }

  /**
   * A priced submit, once per logical job. The key goes in the body, never in
   * a header: a header the provider's CORS preflight does not allow blocks the
   * request in a browser, while a provider that does not know the field
   * ignores it.
   *
   * When the answer is lost (the connection dropped, our own timeout, a 5xx)
   * the job may already exist and be charged. After each wait in
   * LOST_ANSWER_DELAYS_MS the submit is asked again, freshly signed with the
   * same key, only if the latest submit answer did not come back without its
   * key AND /provider, read just then, advertises `idempotency`; such a server
   * answers with the job it already made (`idempotent_replay`). A /provider
   * that cannot be read yet uses up that wait and the next one tries again;
   * one that says no ends it. Otherwise the loss is reported, since a retry
   * would charge twice; a current HOSAKA's own default keys still cover the
   * person committing again. The caller's signal stops it at once, waits
   * included. `identity` names the job for its key when that is not the body
   * itself (a region key is its cube, whichever point inside was asked about).
   */
  const submitPriced = async (action: HosakaAction, body: Record<string, unknown>, signal?: AbortSignal, identity?: Record<string, unknown>, onSent?: () => void, mayAsk?: () => boolean, maxCostMsats?: number): Promise<HosakaJob> => {
    const key = idempotencyKeyFor(action, identity ?? body)
    // Beside the order, never in its key: the same move approved at another price is still the same job.
    const cap = typeof maxCostMsats === 'number' && Number.isFinite(maxCostMsats) && maxCostMsats >= 0 ? { max_cost_msats: Math.floor(maxCostMsats) } : {}
    // Once an answer was lost, or a 409 named a job, HOSAKA may hold this order, whatever the next try fails with.
    let mayBeOut = false
    let honored = false
    const failed = (err: unknown): unknown => {
      if (mayBeOut && err instanceof HosakaError && err.code !== 'aborted') err.orderOut = honored ? 'repeat' : 'unsure'
      return err
    }
    /**
     * The job a 409 names: its key already holds a job made from a different
     * request (the cube setting changed since it was sent). Followed, never
     * replaced: /start reports where it stands and its payment state (it
     * starts it from the balance if it was waiting and can be, or shows its
     * invoice), and charges nothing for a job already running; the poll
     * token comes from the 409. Null when the 409 does not name the job.
     */
    const followExisting = async (err: HosakaError): Promise<HosakaJob | null> => {
      const d = err.detail !== null && typeof err.detail === 'object' ? (err.detail as Record<string, unknown>) : null
      const id = typeof d?.existing_job_id === 'string' ? d.existing_job_id : null
      const token = typeof d?.existing_poll_token === 'string' ? d.existing_poll_token : null
      if (!id || !token) return null
      const job = await signed<HosakaJob>(`/api/v1/jobs/${id}/start`, { method: 'POST', signal, mayAsk })
      return { ...job, id, poll_token: token, idempotent_replay: true, followed_existing: true }
    }
    const once = async (): Promise<HosakaJob> => {
      try {
        const job = await request<HosakaJob>(`/api/v1/${action}`, { method: 'POST', auth: true, body: { ...body, ...cap, idempotency_key: key }, signal, onSent, mayAsk })
        lastAnswerEchoed = job !== null && typeof job === 'object' && job.idempotency_key === key
        return job
      } catch (err) {
        if (err instanceof HosakaError && err.status === 409 && err.code === 'idempotency_key_reused') {
          lastAnswerEchoed = true // only a server that keeps keys answers this
          mayBeOut = honored = true
          const followed = await followExisting(err)
          if (followed) return followed
        }
        throw err
      }
    }
    let lost: HosakaError
    try {
      return await once()
    } catch (err) {
      if (!(err instanceof HosakaError && err.answerLost)) throw failed(err)
      lost = err
      mayBeOut = true
    }
    for (const delay of lostAnswerDelays) {
      if (lastAnswerEchoed === false) break
      await sleep(delay, signal)
      if (signal?.aborted) throw abortError()
      const honors = await providerHonorsKeysNow(signal)
      honored = honors === 'yes'
      if (honors === 'no') break
      if (honors === 'unknown') continue
      if (signal?.aborted) throw abortError()
      try {
        return await once()
      } catch (err) {
        if (!(err instanceof HosakaError && err.answerLost)) throw failed(err)
        lost = err
      }
    }
    throw failed(lost)
  }

  const submit = (action: HosakaAction, v1: HosakaCoord, v2: HosakaCoord, previousEventId: string, signal?: AbortSignal, wants?: HopWants, maxCostMsats?: number): Promise<HosakaJob> =>
    submitPriced(action, moveBody(v1, v2, previousEventId, wants), signal, moveIdentity(v1, v2, previousEventId), undefined, undefined, maxCostMsats)

  const claimPath = (depositId: string): string => `/api/v1/deposit/${depositId}/claim`

  const getJob = (jobId: string, pollToken: string, signal?: AbortSignal): Promise<HosakaJob> =>
    request<HosakaJob>(`/api/v1/jobs/${jobId}`, { method: 'GET', headers: { 'X-Job-Token': pollToken }, signal })

  const client: HosakaClient = {
    apiUrl,
    limits: (signal) => request<HosakaLimits>('/api/v1/limits', { method: 'GET', signal }),
    provider: (signal) => request<HosakaProvider>('/api/v1/provider', { method: 'GET', signal }),
    quote: (action, v1, v2, signal, wants) =>
      request<HosakaQuote>('/api/v1/quote', { method: 'POST', body: { action, v1, v2, ...wanted(wants) }, signal }),
    submitHop: (v1, v2, previousEventId, signal, wants, maxCostMsats) => submit('hop', v1, v2, previousEventId, signal, wants, maxCostMsats),
    submitSidestep: (v1, v2, previousEventId, signal, maxCostMsats) => submit('sidestep', v1, v2, previousEventId, signal, undefined, maxCostMsats),
    submitRegionKey: (at, height, signal, maxCostMsats) => submitPriced('region_key', regionKeyBody(at, height), signal, regionKeyIdentity(at, height), undefined, undefined, maxCostMsats),
    rideQuote: (fromHeight, toHeight, signal) =>
      request<HosakaRideQuote>('/api/v1/ride/quote', { method: 'POST', body: { from_height: fromHeight, to_height: toHeight }, signal }),
    submitRide: (previousEventId, fromHeight, toHeight, signal, onSent, mayAsk, maxCostMsats) => submitPriced('ride', rideBody(previousEventId, fromHeight, toHeight), signal, undefined, onSent, mayAsk, maxCostMsats),
    getJob,
    startJob: (jobId, signal) => signed<HosakaJob>(`/api/v1/jobs/${jobId}/start`, { method: 'POST', signal }),
    claimDeposit: (depositId, signal, mayAsk) => signed<HosakaDeposit>(claimPath(depositId), { method: 'POST', signal, mayAsk }),
    listDeposits: (mayAsk) => signed<{ deposits: HosakaDeposit[]; count?: number }>('/api/v1/deposits', { method: 'GET', mayAsk }),
    balance: (signal) => signed<HosakaBalance>('/api/v1/balance', { method: 'GET', signal }),
    listJobs: (signal) => signed<{ jobs: HosakaJob[]; count?: number }>('/api/v1/jobs', { method: 'GET', signal }),
    deposit: (amountMsats, signal) =>
      signed<HosakaDeposit>('/api/v1/deposit', { method: 'POST', body: { amount_msats: amountMsats }, signal }),

    waitForDeposit: async (depositId, o = {}) => {
      const waker = o.waker ?? createWaker()
      const interval = o.intervalMs ?? CLAIM_INTERVAL_MS
      const deadline = o.expiresAt !== undefined ? o.expiresAt * 1000 + EXPIRY_GRACE_MS : Infinity
      let failures = 0
      let last: HosakaDeposit | null = null
      for (;;) {
        if (o.signal?.aborted) throw abortError()
        try {
          last = await guarded(request<HosakaDeposit>(claimPath(depositId), { method: 'POST', auth: true, signal: o.signal }))
          failures = 0
          o.onPoll?.(last)
          if (last.status === 'settled' || last.status === 'expired') return last
        } catch (err) {
          if (err instanceof HosakaError && err.code === 'aborted') throw err
          o.onPollError?.(err)
          // The node blinking (503 payments_unavailable) or a dropped socket
          // is not the payer's problem; keep asking for a while.
          if (!(err instanceof HosakaError && err.transient) || ++failures >= POLL_FAILURE_LIMIT + 2) throw err
        }
        if (Date.now() > deadline) {
          // Over by this device's clock, which may be wrong: HOSAKA's own last word is what is handed back.
          if (last) return last
          throw new HosakaError(0, 'invoice_expired', 'the invoice expired before HOSAKA could be asked about it')
        }
        await waker.wait(interval, o.signal)
      }
    },

    waitForJob: async (jobId, pollToken, o = {}) => {
      const started = Date.now()
      const maxWait = o.maxWaitMs ?? DEFAULT_JOB_WAIT_MS
      let failures = 0
      let polls = 0
      for (;;) {
        if (o.signal?.aborted) throw abortError()
        try {
          const job = await guarded(getJob(jobId, pollToken, o.signal))
          failures = 0
          o.onPoll?.(job)
          if (job.status === 'completed' || job.status === 'failed') return job
          if (o.stopWhen?.(job)) return job
        } catch (err) {
          if (err instanceof HosakaError && err.code === 'aborted') throw err
          // A 404 right after completion is the volume syncing (contract);
          // three in a row is a job that is really gone.
          const tolerable = err instanceof HosakaError && (err.transient || err.status === 404)
          if (!tolerable || ++failures >= POLL_FAILURE_LIMIT) throw err
        }
        if (Date.now() - started > maxWait) {
          throw new HosakaError(0, 'timeout', 'still computing; the job is kept for RESUME')
        }
        // 5 s, then a little longer each time, up to 15 s.
        const interval = Math.min(JOB_POLL_MAX_MS, JOB_POLL_MIN_MS + polls * 2_500)
        polls++
        await sleep(interval, o.signal)
      }
    },
  }
  return client
}

function sleep(ms: number, signal?: AbortSignal): Promise<void> {
  return createWaker().wait(ms, signal)
}
