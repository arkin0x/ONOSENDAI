/**
 * cloud.ts - a move this machine cannot compute, bought from HOSAKA instead.
 *
 * The store decides WHEN to go to the cloud (commit routing) and owns the
 * state the HUD reads; this module is everything between: the routing rule
 * itself, the preferences and the pending job record in localStorage, the
 * payment state machine (invoice, claim, start, poll), the verification hand
 * off to a worker, and the translation of a finished job into the same
 * ProofResponse the local worker would have produced. That last step is what
 * keeps signing in one place: applyProofMessage never learns where a proof
 * came from beyond a `source` field.
 *
 * The record is written BEFORE the invoice is shown. A reload mid-payment
 * finds it and resumes; a chain whose head has moved since discards it,
 * because the temporal binding (5.3) makes the proof worthless anyway.
 */
import type { CloudStatus } from '../store/useCyberspace'

import { coordToHex, findLcaHeight, terrainK, xyzToCoord, type Plane } from 'cyberspace-core'

/** 64 hex for a position in a plane (as lib/events positionHex). */
const positionHexOf = (p: Position, plane: Plane): string => coordToHex(xyzToCoord(p.x, p.y, p.z, plane))
import type { ProofResponse } from '../workers/proof.worker'
import type { VerifyRequest, VerifyResponse } from '../workers/verify.worker'
import { readBoughtAt, type BoughtAt } from './paidHead'
import { checkBolt11, type InvoiceRefusal } from './bolt11'
import { cloudHopShape, verifyCloud, type CloudMove } from './cloudVerify'
import {
  HosakaError,
  defaultHosakaUrl,
  type CloudHopResult,
  type CloudSidestepResult,
  type HosakaAction,
  type HosakaClient,
  type HosakaCoord,
  type HosakaDeposit,
  type HosakaJob,
  type HosakaLimits,
  type Waker,
  cloudHopsSold,
  keysPending } from './hosaka'
import type { Position } from './space'

export type CloudMode = 'auto' | 'ask' | 'off'

/**
 * `auto` submits without asking up to `autoMaxSats` and asks above it (0
 * means ask every time); `ask` always asks; `off` never leaves the machine.
 * Auto never means auto-pay: the client has no wallet, so it means the
 * invoice is shown at once.
 */
import type { RouteProfile } from './movePlan'
import { kvGet, kvSet } from './kvStore'

export interface CloudPrefs {
  mode: CloudMode
  autoMaxSats: number
  apiUrl: string
  /** How to get past a wall this machine cannot hop: unlock it, or bypass it. */
  profile: RouteProfile
}

export function defaultCloudPrefs(): CloudPrefs {
  // Unlock by default: the walk across a high boundary is dozens of signed
  // events and arrives blind, and one paid hop replaces all of them with the
  // region's key in hand.
  return { mode: 'auto', autoMaxSats: 0, apiUrl: defaultHosakaUrl(), profile: 'loot' }
}

const PREFS_KEY = 'onosendai:cloud'
const JOB_KEY = 'onosendai:cloudJob'
const REGION_KEYS_KEY = 'onosendai:cloudRegionKeys'
const KEYS_TICKET_KEY = 'onosendai:cloudKeys'

export function loadCloudPrefs(): CloudPrefs {
  const d = defaultCloudPrefs()
  try {
    const raw = localStorage.getItem(PREFS_KEY)
    if (!raw) return d
    const p = JSON.parse(raw) as Omit<Partial<CloudPrefs>, 'profile'> & { profile?: string }
    return {
      mode: p.mode === 'auto' || p.mode === 'ask' || p.mode === 'off' ? p.mode : d.mode,
      autoMaxSats: typeof p.autoMaxSats === 'number' && Number.isFinite(p.autoMaxSats) && p.autoMaxSats >= 0
        ? Math.floor(p.autoMaxSats)
        : d.autoMaxSats,
      apiUrl: typeof p.apiUrl === 'string' && /^https?:\/\/\S+$/.test(p.apiUrl) ? p.apiUrl.replace(/\/+$/, '') : d.apiUrl,
      // The three were UNLOCK and BYPASS, and before that fastest and cheapest;
      // a setting kept under any of those names still reads. UNLOCK was the
      // measured crossover, which is TIME now, not LOOT.
      profile: p.profile === 'loot' ? 'loot'
        : p.profile === 'time' || p.profile === 'unlock' || p.profile === 'fastest' ? 'time'
        : p.profile === 'cost' || p.profile === 'bypass' || p.profile === 'cheapest' ? 'cost'
        : d.profile,
    }
  } catch {
    return d
  }
}

export function saveCloudPrefs(prefs: CloudPrefs): void {
  try { localStorage.setItem(PREFS_KEY, JSON.stringify(prefs)) } catch { /* private mode */ }
}

/** Where a pending job is in the payment flow; what RESUME picks up from. */
export type CloudStage = 'awaiting_payment' | 'paid' | 'computing'

/** The invoice as the HUD shows it. `expiresAt` is seconds since the epoch. */
export interface CloudInvoice {
  depositId: string
  bolt11: string
  amountMsats: number
  expiresAt: number
  paymentHash: string
}

export function invoiceOf(dep: HosakaDeposit): CloudInvoice {
  return {
    depositId: dep.deposit_id,
    bolt11: dep.bolt11,
    amountMsats: dep.amount_msats,
    expiresAt: dep.expires_at,
    paymentHash: dep.payment_hash,
  }
}

/** The least a Lightning node invoices for, and the step it invoices in: one sat. */
const SAT_MSATS = 1000

/**
 * The most a job's invoice may ask: the job's price rounded up to a whole sat
 * (what HOSAKA invoices, and what PAY N SATS showed), and at least one sat.
 */
export function jobInvoiceCap(record: Pick<PendingCloudJob, 'costMsats'>): number {
  return Math.max(SAT_MSATS, Math.ceil(Math.max(0, record.costMsats) / SAT_MSATS) * SAT_MSATS)
}

const REFUSED_WORDS: Record<Exclude<InvoiceRefusal, 'expired'>, string> = {
  unreadable: 'HOSAKA sent an invoice this device cannot read.',
  no_amount: 'HOSAKA sent an invoice with no amount.',
  over_cap: 'HOSAKA sent an invoice for more than you approved.',
  over_stated: 'HOSAKA sent an invoice for more than it said.',
}

export type CloudInvoiceCheck =
  | { ok: true; invoice: CloudInvoice }
  | { ok: false; reason: InvoiceRefusal; error: CloudFlowError }

/**
 * Read the invoice itself (lib/bolt11.ts) before it is shown: refused when it
 * names no amount, asks for more than `capMsats` or than HOSAKA said, or has
 * expired. A good one comes back with the amount and expiry read from the
 * invoice, which is what the HUD shows, never the figures beside it.
 */
export function checkCloudInvoice(invoice: CloudInvoice, capMsats: number, nowMs: number = Date.now()): CloudInvoiceCheck {
  const c = checkBolt11(invoice.bolt11, capMsats, invoice.amountMsats, nowMs)
  if (c.ok) return { ok: true, invoice: { ...invoice, amountMsats: c.decoded.amountMsats, expiresAt: Math.min(invoice.expiresAt, c.decoded.expiresAt) } }
  const error = c.reason === 'expired'
    ? new CloudFlowError('invoice_expired', 'The invoice expired unpaid. Commit again for a fresh quote.')
    : new CloudFlowError('invoice_refused', REFUSED_WORDS[c.reason])
  return { ok: false, reason: c.reason, error }
}

/** checkCloudInvoice's good invoice, or its refusal thrown. */
export function requireCloudInvoice(invoice: CloudInvoice, capMsats: number, nowMs: number = Date.now()): CloudInvoice {
  const c = checkCloudInvoice(invoice, capMsats, nowMs)
  if (!c.ok) throw c.error
  return c.invoice
}

/** Positions as JSON can hold them: 85-bit axes do not survive a Number. */
export interface WirePosition { x: string; y: string; z: string }

export function wirePosition(p: Position): WirePosition {
  return { x: p.x.toString(), y: p.y.toString(), z: p.z.toString() }
}

export function positionFromWire(w: WirePosition): Position {
  return { x: BigInt(w.x), y: BigInt(w.y), z: BigInt(w.z) }
}

export function hosakaCoord(p: Position, plane: Plane): HosakaCoord {
  return { x: p.x, y: p.y, z: p.z, plane }
}

/**
 * The pending job, persisted before the invoice is shown. Everything a
 * restart needs to finish the move: how to read the job (poll token), what
 * to pay (deposit), and what the proof is FOR (the move and the chain head
 * it binds to), so a stale one can be recognised and dropped.
 */
export interface PendingCloudJob {
  version: 1
  jobId: string
  pollToken: string
  action: HosakaAction
  pubkey: string
  from: WirePosition
  to: WirePosition
  plane: Plane
  prevEventId: string
  costMsats: number
  /** Date.now() at submit. */
  createdAt: number
  stage: CloudStage
  deposit: CloudInvoice | null
  /** Seconds the provider's ladder estimated for this job's height, at submit. */
  estSeconds?: number
  /** Date.now() when the job began computing, the payment wait behind it. */
  computingAt?: number
  /**
   * Present on a ride bought from HOSAKA (action 'ride'; arkinox,
   * 2026-10-11): the two blocks, the station set bound the event declares
   * (as_of, absent on a ride chained from a stop), and the exact stop
   * coordinate the hyperjump lands on. With prevEventId, everything the
   * hyperjump needs besides HOSAKA's proof, so a reload signs the same ride.
   */
  ride?: PendingRide
  /**
   * A staged hop's result is in hand and HOSAKA is still computing its
   * destination cubes on the same job. Whoever signs the hop later (SIGN AND
   * CONTINUE after a declined signature) takes the cubes up as runCloud does.
   */
  keysPending?: true
  /** Where prevEventId stands in its chain, so that whether it has lost its place can be told without it (lib/paidHead.ts). Absent on a record of a build before 2026-12-24. */
  boughtAt?: BoughtAt
  /**
   * The price the person approved for this job, in msats: none of its invoices together may ask for more (approvedCap,
   * driveCloudJob). Absent on a record of an earlier build.
   */
  approvedMsats?: number
  /** What this job's own invoices have brought in so far, in msats: a later invoice may ask only for the rest of approvedMsats. */
  paidMsats?: number
  /**
   * The HOSAKA the job was bought from. Its poll token, its START and the
   * claims of its invoice go there and nowhere else, whichever HOSAKA is set
   * now. Absent on a record of an earlier build (providerOf).
   */
  apiUrl?: string
}

/** An API URL as the prefs keep one, or undefined when it is not one. */
function apiUrlOf(raw: unknown): string | undefined {
  return typeof raw === 'string' && /^https?:\/\/\S+$/.test(raw) ? raw.replace(/\/+$/, '') : undefined
}

/**
 * The HOSAKA a kept job, cube ticket or open deposit is asked about at: the one
 * it names, and nowhere else. One kept by a build that named none was most
 * likely bought from the default HOSAKA (VITE_HOSAKA_URL or production), so it
 * is asked about there, and only while that is the HOSAKA set (`configured`).
 * With another set, null: such a record could have been bought from either,
 * and its token and deposit ids are sent to neither.
 */
export function providerOf(record: { apiUrl?: string }, configured: string): string | null {
  const named = apiUrlOf(record.apiUrl)
  if (named) return named
  const set = apiUrlOf(configured)
  return set !== undefined && set === defaultHosakaUrl() ? set : null
}

export interface PendingRide {
  fromHeight: number
  toHeight: number
  asOf?: number
  /** 64 hex, the destination stop's exact coordinate. */
  toCoordHex: string
}

function rideOfRecord(raw: unknown): PendingRide | null {
  if (!raw || typeof raw !== 'object') return null
  const r = raw as Partial<PendingRide>
  const height = (n: unknown): n is number => typeof n === 'number' && Number.isInteger(n) && n >= 0
  if (!height(r.fromHeight) || !height(r.toHeight) || r.fromHeight === r.toHeight) return null
  if (typeof r.toCoordHex !== 'string' || !/^[0-9a-f]{64}$/.test(r.toCoordHex)) return null
  if (r.asOf !== undefined && !height(r.asOf)) return null
  return { fromHeight: r.fromHeight, toHeight: r.toHeight, toCoordHex: r.toCoordHex, ...(r.asOf !== undefined ? { asOf: r.asOf } : {}) }
}

/**
 * A table kept per identity in localStorage: `{ version: 2, [field]: { [pubkey]: entry },
 * unowned? }` under `key`, and the same again under `key + KEPT_COPY`, which no
 * earlier build knows.
 *
 * Builds before the per-identity tables (before #597 for the job record, #599 for
 * the deposit and the cubes ticket) keep one entry for whoever used it last: they
 * write that one entry over the whole key and remove the key when it is done, so
 * a tab left open on one wipes every other identity's entry, paid sats included.
 * Their key cannot be kept from them, so the copy is what was there: when the key
 * holds one old entry, or is gone, or cannot be read, the table is the copy with
 * that old entry (if any) laid over it, and both are written back at once. A
 * table under the key is the truth, since builds since #597 and #599 read it,
 * change one entry and write it back: the copy follows it.
 */
interface KeptTable { entries: Record<string, unknown>; unowned?: unknown }

interface KeptSpec {
  key: string
  field: string
  /** The one entry an earlier build keeps under the key, as a table, or null when it is not one. */
  legacy: (raw: { [k: string]: unknown }) => KeptTable | null
}

/** Where the copy of a kept table lives, beside its key. */
export const KEPT_COPY = ':kept'

const isTable = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v)

function parseKept(raw: string | null, spec: KeptSpec): { table: KeptTable; old: boolean } | null {
  if (!raw) return null
  const r = JSON.parse(raw) as { [k: string]: unknown } | null
  if (!r || typeof r !== 'object') return null
  const entries = r[spec.field]
  if (r.version === 2 && isTable(entries)) return { table: { entries: { ...entries }, ...(r.unowned !== undefined ? { unowned: r.unowned } : {}) }, old: false }
  const one = spec.legacy(r)
  return one ? { table: one, old: true } : null
}

function storeKept(key: string, spec: KeptSpec, t: KeptTable): void {
  if (Object.keys(t.entries).length === 0 && t.unowned === undefined) { localStorage.removeItem(key); return }
  localStorage.setItem(key, JSON.stringify({ version: 2, [spec.field]: t.entries, ...(t.unowned !== undefined ? { unowned: t.unowned } : {}) }))
}

function writeKept(spec: KeptSpec, t: KeptTable): void {
  storeKept(spec.key, spec, t)
  storeKept(spec.key + KEPT_COPY, spec, t)
}

/** The table, repaired from its copy when an earlier build wrote over or removed the key. Throws only when storage itself does. */
function readKept(spec: KeptSpec): KeptTable {
  let main: { table: KeptTable; old: boolean } | null | undefined
  try { main = parseKept(localStorage.getItem(spec.key), spec) } catch { main = undefined }
  let copy: KeptTable | null
  try { copy = parseKept(localStorage.getItem(spec.key + KEPT_COPY), spec)?.table ?? null } catch { copy = null }
  if (main && !main.old) {
    if (JSON.stringify(copy) !== JSON.stringify(main.table)) storeKept(spec.key + KEPT_COPY, spec, main.table)
    return main.table
  }
  if (!copy) {
    if (main) writeKept(spec, main.table)
    return main?.table ?? { entries: {} }
  }
  // Written over by one old entry (it is the newest for its identity), removed, or unreadable: the copy holds the rest.
  const unowned = main?.table.unowned ?? copy.unowned
  const table: KeptTable = { entries: { ...copy.entries, ...(main?.table.entries ?? {}) }, ...(unowned !== undefined ? { unowned } : {}) }
  writeKept(spec, table)
  return table
}

/**
 * The kept job records, one per identity, under JOB_KEY as `jobs` (a kept table,
 * above). Before #597 the key held one record, version 1, for whoever bought
 * last, so a second identity buying on the same device wrote over the first
 * identity's paid job and its RESUME was gone. That old shape is still read, as
 * the one record of the identity it names.
 */
const JOBS: KeptSpec = {
  key: JOB_KEY,
  field: 'jobs',
  legacy: (r) => (r.version === 1 && typeof r.pubkey === 'string' ? { entries: { [r.pubkey]: r } } : null),
}

/** This identity's kept HOSAKA job, or null. Another identity's record is never returned, and never touched by the two below. */
export function loadCloudJob(pubkey: string): PendingCloudJob | null {
  try {
    const r = readKept(JOBS).entries[pubkey] as Partial<PendingCloudJob> | undefined
    if (!r || r.pubkey !== pubkey) return null
    if (r.version !== 1 || typeof r.jobId !== 'string' || typeof r.pollToken !== 'string') return null
    if (r.action !== 'hop' && r.action !== 'sidestep' && r.action !== 'ride') return null
    // A ride's record is worthless without the ride it was bought for.
    const ride = r.action === 'ride' ? rideOfRecord(r.ride) : null
    if (r.action === 'ride' && ride === null) return null
    if (r.stage !== 'awaiting_payment' && r.stage !== 'paid' && r.stage !== 'computing') return null
    if (typeof r.pubkey !== 'string' || typeof r.prevEventId !== 'string') return null
    if (!r.from || !r.to || (r.plane !== 0 && r.plane !== 1)) return null
    // A round trip through BigInt proves the positions are integers.
    positionFromWire(r.from); positionFromWire(r.to)
    const bought = readBoughtAt(r.boughtAt)
    const apiUrl = apiUrlOf(r.apiUrl)
    return {
      version: 1,
      jobId: r.jobId,
      pollToken: r.pollToken,
      action: r.action,
      pubkey: r.pubkey,
      from: r.from,
      to: r.to,
      plane: r.plane,
      prevEventId: r.prevEventId,
      costMsats: typeof r.costMsats === 'number' ? r.costMsats : 0,
      createdAt: typeof r.createdAt === 'number' ? r.createdAt : Date.now(),
      // Paid only when its own invoice was. 2.22.1 also said so of a job it had only credited an earlier payment for:
      // that one still waits on its invoice, and RESUME asks HOSAKA about it before it starts anything.
      stage: r.stage === 'paid' && r.deposit && !depositDone(r.deposit.depositId) ? 'awaiting_payment' : r.stage,
      deposit: r.deposit ?? null,
      // Kept across a reload: the patience a long job is polled with, and
      // when it began computing (arkinox, 2026-10-11; a ride is ten minutes).
      ...(typeof r.estSeconds === 'number' && Number.isFinite(r.estSeconds) ? { estSeconds: r.estSeconds } : {}),
      ...(typeof r.computingAt === 'number' && Number.isFinite(r.computingAt) ? { computingAt: r.computingAt } : {}),
      ...(ride ? { ride } : {}),
      ...(r.keysPending === true && r.action === 'hop' ? { keysPending: true as const } : {}),
      ...(bought ? { boughtAt: bought } : {}),
      ...(typeof r.approvedMsats === 'number' && Number.isFinite(r.approvedMsats) && r.approvedMsats >= 0 ? { approvedMsats: r.approvedMsats } : {}),
      ...(typeof r.paidMsats === 'number' && Number.isFinite(r.paidMsats) && r.paidMsats >= 0 ? { paidMsats: r.paidMsats } : {}),
      ...(apiUrl ? { apiUrl } : {}),
    }
  } catch {
    return null
  }
}

/** Kept under the identity that bought it, beside any other identity's. */
export function saveCloudJob(record: PendingCloudJob): void {
  try {
    const all = readKept(JOBS)
    all.entries[record.pubkey] = record
    writeKept(JOBS, all)
  } catch { /* private mode */ }
}

/**
 * Forget this identity's record; with `jobId`, only while it is still that job,
 * so a flow that ended never takes a newer job of the same identity with it.
 */
export function clearCloudJob(pubkey: string, jobId?: string): void {
  try {
    const all = readKept(JOBS)
    const r = all.entries[pubkey] as { jobId?: unknown } | undefined
    if (!r || (jobId !== undefined && r.jobId !== jobId)) return
    delete all.entries[pubkey]
    writeKept(JOBS, all)
  } catch { /* private mode, or a record that cannot be read */ }
}

/**
 * The ticket for cubes still being computed after their hop has landed.
 *
 * A hop with destination cubes is delivered in two stages: the hop's own
 * proof first, which is what the avatar needs to move, and the cubes after.
 * Once the move is signed the pending job record is gone, so this small
 * ticket is what remains to collect the second stage: the job it belongs to,
 * the token that reads it, and where the hop landed, which is what the cubes
 * are held against. It survives a reload, so a phone put away mid job still
 * collects its cubes when it comes back.
 */
export interface PendingKeys {
  version: 1
  /** The identity whose hop this was. A ticket kept before tickets were per identity has none (TICKETS `unowned`). */
  pubkey: string
  jobId: string
  pollToken: string
  /** Where the hop landed: the cubes are around this point. */
  to: WirePosition
  plane: Plane
  /** Date.now() when the hop landed and the wait for cubes began. */
  at: number
  /** The HOSAKA the hop's job is at (providerOf); absent on a ticket of an earlier build. */
  apiUrl?: string
}

/**
 * The tickets, one per identity, under KEYS_TICKET_KEY as `tickets` (a kept
 * table). Before #599 the key held one ticket for whoever hopped last, so a
 * second identity's paid hop wrote over the first one's cubes. That old ticket
 * names no identity: it is kept as `unowned`, for whichever identity collects
 * first, as it was before, and never written over.
 */
const TICKETS: KeptSpec = {
  key: KEYS_TICKET_KEY,
  field: 'tickets',
  legacy: (r) => (r.version === 1 ? { entries: {}, unowned: r } : null),
}

function ticketOf(raw: unknown, pubkey: string): PendingKeys | null {
  const r = raw as Partial<PendingKeys> | undefined
  if (!r || r.version !== 1 || typeof r.jobId !== 'string' || typeof r.pollToken !== 'string') return null
  if (!r.to || (r.plane !== 0 && r.plane !== 1)) return null
  positionFromWire(r.to)
  const apiUrl = apiUrlOf(r.apiUrl)
  return { version: 1, pubkey, jobId: r.jobId, pollToken: r.pollToken, to: r.to, plane: r.plane, at: typeof r.at === 'number' ? r.at : Date.now(), ...(apiUrl ? { apiUrl } : {}) }
}

/** This identity's ticket, else the one kept before tickets were per identity. Never another identity's. */
export function loadKeysTicket(pubkey: string): PendingKeys | null {
  try {
    const all = readKept(TICKETS)
    const own = all.entries[pubkey] as { pubkey?: unknown } | undefined
    if (own && own.pubkey === pubkey) return ticketOf(own, pubkey)
    return all.unowned !== undefined ? ticketOf(all.unowned, pubkey) : null
  } catch {
    return null
  }
}

/** Kept under the identity that hopped, beside any other identity's. */
export function saveKeysTicket(t: PendingKeys): void {
  try {
    const all = readKept(TICKETS)
    all.entries[t.pubkey] = t
    writeKept(TICKETS, all)
  } catch { /* private mode */ }
}

/** Forget this job's ticket: this identity's, or the unowned one, only while it is still that job. */
export function clearKeysTicket(pubkey: string, jobId: string): void {
  try {
    const all = readKept(TICKETS)
    const own = all.entries[pubkey] as { jobId?: unknown } | undefined
    if (own?.jobId === jobId) delete all.entries[pubkey]
    else if ((all.unowned as { jobId?: unknown } | undefined)?.jobId === jobId) delete all.unowned
    else return
    writeKept(TICKETS, all)
  } catch { /* private mode, or a ticket that cannot be read */ }
}

/**
 * A region key a cloud hop returned (7.2): the region's lookup id and its
 * location decryption key, which this machine could not derive itself
 * (that would need the cloud root). Kept so discovery can one day open bags
 * hidden at heights only the cloud reaches; nothing reads it yet.
 */
export interface CloudRegionKey {
  lookupId: string
  keyHex: string
  height: number
  /** The destination coordinate, 64 hex. */
  coordHex: string
  jobId: string
  /** Seconds since the epoch. */
  at: number
}

const REGION_KEYS_MAX = 200

export function loadCloudRegionKeys(): CloudRegionKey[] {
  try {
    const raw = kvGet(REGION_KEYS_KEY)
    const list = raw ? (JSON.parse(raw) as unknown) : []
    return Array.isArray(list) ? (list as CloudRegionKey[]) : []
  } catch {
    return []
  }
}

export function saveCloudRegionKey(entry: CloudRegionKey): void {
  try {
    const list = loadCloudRegionKeys().filter((k) => k.lookupId !== entry.lookupId)
    list.push(entry)
    kvSet(REGION_KEYS_KEY, JSON.stringify(list.slice(-REGION_KEYS_MAX)))
  } catch { /* private mode */ }
}

/**
 * What a commit beyond the cursor does. Local first, cloud second, sidestep
 * third (contract, "Deciding local versus cloud"): a hop this machine can
 * finish is computed here; otherwise a cloud hop when HOSAKA sells the
 * height, since one paid action lands at the cursor and returns the region
 * key; otherwise a cloud sidestep across the wall; otherwise the local
 * sidestep the client always had.
 */
export type CloudRoute = 'local-hop' | 'cloud-hop' | 'cloud-sidestep' | 'local-sidestep'

export interface RouteInput {
  /** max(hx, hy, hz) of the lined-up move. */
  maxHeight: number
  /** This machine's hop ceiling: the hard cap lowered by calibration. */
  ceiling: number
  mode: CloudMode
  /** null until GET /limits has answered; no limits means no cloud. */
  limits: HosakaLimits | null
}

export function routeCommit(i: RouteInput): CloudRoute {
  if (i.maxHeight <= i.ceiling) return 'local-hop'
  if (i.mode === 'off' || i.limits === null) return 'local-sidestep'
  if (i.maxHeight <= cloudHopsSold(i.limits)) return 'cloud-hop'
  if (i.maxHeight <= i.limits.max_sidestep_height) return 'cloud-sidestep'
  return 'local-sidestep'
}

/** Whole sats, rounded up: the only unit a person is asked to pay in. */
/**
 * A wait a person can plan around, coarse on purpose, and the same words the
 * server uses for one step, so a route's summed estimate reads like a quote.
 */
export function formatWait(seconds: number): string {
  if (seconds < 10) return 'under 10 sec'
  if (seconds < 60) return `about ${Math.ceil(seconds / 10) * 10} sec`
  if (seconds < 3600) return `about ${Math.ceil(seconds / 60)} min`
  return `about ${(seconds / 3600).toFixed(1)} hr`
}

export function satsOf(msats: number): number {
  return Math.ceil(msats / 1000)
}

/** A balance is what you have, so it rounds DOWN: 4200 msats is "4 sats", never 5. */
export function balanceLabel(msats: number): string {
  const n = Math.floor(Math.max(0, msats) / 1000)
  return `${n} sat${n === 1 ? '' : 's'}`
}

/** "1 sat", "15 sats": the unit agrees with the number everywhere it is shown. */
export function satsLabel(msats: number): string {
  const n = satsOf(msats)
  return `${n} sat${n === 1 ? '' : 's'}`
}

/** Whether a quote at this price stops for a PAY button first. */
export function needsApproval(costMsats: number, prefs: CloudPrefs): boolean {
  if (prefs.mode === 'ask') return true
  return satsOf(costMsats) > prefs.autoMaxSats
}

/** mm:ss, for countdowns and elapsed lines. */
export function formatClock(ms: number): string {
  const s = Math.max(0, Math.floor(ms / 1000))
  const m = Math.floor(s / 60)
  return `${m}:${String(s % 60).padStart(2, '0')}`
}

export type CloudFlowCode = 'invoice_expired' | 'invoice_refused' | 'no_invoice' | 'payment_loop' | 'job_failed' | 'head_moved' | 'verification' | 'over_cap' | 'signing' | 'price_above_approved'

/** A failure of the flow itself rather than of one request. */
export class CloudFlowError extends Error {
  readonly code: CloudFlowCode
  constructor(code: CloudFlowCode, message: string) {
    super(message)
    this.name = 'CloudFlowError'
    this.code = code
  }
}

/**
 * What an approval of `msats` lets HOSAKA ask for: whole sats, rounded up, as a node invoices and as the price was shown.
 * A price a fraction of a sat over the quote (the rate moved under it) is the price that was approved.
 */
export function approvedCap(msats: number): number {
  return Math.ceil(Math.max(0, msats) / 1000) * 1000
}

/**
 * HOSAKA asks more than the person approved: nothing more is shown or paid for that job, and the price goes back to
 * the person for a fresh yes, never an automatic one. `costMsats` is HOSAKA's price now (null when it named none).
 */
export class PriceAboveApproved extends CloudFlowError {
  readonly costMsats: number | null
  readonly approvedMsats: number
  constructor(costMsats: number | null, approvedMsats: number) {
    super('price_above_approved', costMsats === null
      ? `HOSAKA asks more than the ${satsLabel(approvedMsats)} you approved.`
      : `HOSAKA now asks ${satsLabel(costMsats)}, more than the ${satsLabel(approvedMsats)} you approved.`)
    this.name = 'PriceAboveApproved'
    this.costMsats = costMsats
    this.approvedMsats = approvedMsats
  }
}

/**
 * The answer to a priced submit against the approved price: its cost, and the invoice it carries with what this job's
 * invoices brought in before (`paidMsats`), may not pass approvedCap(approvedMsats). The refusal, or null when it fits.
 */
export function overApproved(job: Pick<HosakaJob, 'cost_msats' | 'payment_required' | 'deposit'>, approvedMsats: number, paidMsats = 0): PriceAboveApproved | null {
  const cap = approvedCap(approvedMsats)
  const cost = typeof job.cost_msats === 'number' && Number.isFinite(job.cost_msats) ? job.cost_msats : null
  if (cost !== null && approvedCap(cost) > cap) return new PriceAboveApproved(cost, approvedMsats)
  const asked = job.payment_required === true ? job.deposit?.amount_msats : undefined
  if (typeof asked === 'number' && paidMsats + asked > cap) return new PriceAboveApproved(Math.max(cost ?? 0, paidMsats + asked), approvedMsats)
  return null
}

/** A refusal of the price, from HOSAKA (409 price_above_approved) or from overApproved here; null for any other failure. */
export function priceRefusalOf(err: unknown, approvedMsats: number): PriceAboveApproved | null {
  if (err instanceof PriceAboveApproved) return err
  const said = err instanceof HosakaError ? err.priceAboveApproved : null
  return said ? new PriceAboveApproved(said.costMsats, approvedMsats) : null
}

/** Whether the pending record should survive this failure for RESUME. A
 * dropped connection or a slow job can be picked up again; an expired
 * invoice, a failed job or a refused signature cannot. */
export function retainsRecord(err: unknown): boolean {
  if (err instanceof HosakaError) return err.transient || err.code === 'timeout'
  return false
}

/** One line for the HUD. */
export function describeCloudError(err: unknown): string {
  if (err instanceof HosakaError) {
    if (err.code === 'aborted') return 'Canceled.'
    if (err.hopPaused) return hopPausedWords(err.hint, err.retryAfterSeconds)
    if (err.jobNotRunnable) return `HOSAKA will not run this job: ${err.hint ?? 'no reason given'} The job was dropped.`
    if (err.code === 'network') return `HOSAKA unreachable: ${err.message}`
    if (err.code === 'timeout') return 'HOSAKA is still computing. The job is kept; RESUME when it is done.'
    if (err.alreadyHeard) return 'The answer from HOSAKA was lost on the way. Try again.'
    if (err.status === 401) return `HOSAKA refused the signature: ${err.message}`
    return `HOSAKA ${err.status}: ${err.message}`
  }
  if (err instanceof CloudFlowError) return err.message
  return err instanceof Error ? err.message : String(err)
}

/**
 * The cloud hop maintenance pause in words (hosaka-api hop_pause): HOSAKA's
 * own reason, that nothing was charged, and that RESUME asks again.
 */
export function hopPausedWords(reason: string | null, retryAfterSeconds: number | null = null): string {
  const said = reason ?? 'HOSAKA is not taking hop jobs for a few minutes. Nothing was charged.'
  const when = retryAfterSeconds !== null && retryAfterSeconds > 0 ? ` (HOSAKA says ${formatWait(retryAfterSeconds)})` : ''
  return `${said} RESUME tries again once HOSAKA reopens${when}.`
}

/**
 * Hop proof version 2 cutover, held decision D-A (2026-10-31): what this
 * client does with a completed hop job in the old hop_n shape, a job that
 * was already running on HOSAKA when it switched to version 2 and finished
 * on its old worker. Such a proof cannot be signed by these chain rules.
 *
 * RULING PENDING; the recommended default is in force: refuse it, sign
 * nothing (never a version 1 hop), drop the record, and say the job is
 * eligible for a refund. The refund is not automatic: the operator runs
 * hosaka-api's scripts/v1_hop_refunds.py, which credits the job's debit to
 * the HOSAKA balance once, by job id, for the ids the owner names. The one place the ruling lands: a
 * ruling to sign such a result as a version 1 hop inside the census-2
 * window would change this function and add a version 1 path to signing,
 * which hopTemplate refuses today.
 *
 * Returns the words to show for a v1-shape hop result, or null when the
 * result is not one (anything else goes on to Level 1).
 */
export function straddlingV1Hop(action: HosakaAction, result: unknown, jobId: string): string | null {
  if (action !== 'hop' || cloudHopShape(result) !== 'v1') return null
  return `HOSAKA finished this hop (job ${jobId.slice(0, 8)}) in the old proof format, which the chain rules no longer accept. Nothing was signed and you did not move. This job is eligible for a refund to your HOSAKA balance.`
}

export interface CloudStageDetail {
  invoice?: CloudInvoice | null
  /** 0..1 from the server's estimate while computing; null when unknown. */
  progress?: number | null
  message?: string | null
}

export interface CloudDriverHooks {
  /** Each answer from the node about the job's own invoice. */
  onDepositPoll?: (dep: HosakaDeposit) => void
  /** A claim poll failed; the wait continues. */
  onDepositPollError?: (err: unknown) => void
  /** The record changed (a stage or a new invoice): persist and show it. */
  onRecord: (record: PendingCloudJob) => void
  /** A stage began, with what the HUD needs for it. */
  onStage: (stage: CloudStage, detail: CloudStageDetail) => void
  /** Claim polls are signed; a bunker user wants fewer of them. */
  claimIntervalMs?: number
}

/** Why the wait for an invoice ended without a payment: HOSAKA said it expired, or only this device's clock did. */
export function invoiceOverWords(dep: Pick<HosakaDeposit, 'status'>): string {
  return dep.status === 'pending' ? 'HOSAKA has seen no payment yet. Commit again to go on.' : 'The invoice expired unpaid. Commit again for a fresh quote.'
}

/** Rounds of "pay, start" tolerated: a short payment can ask once more. */
const PAYMENT_ROUNDS = 3

const MINUTE = 60_000

/**
 * How long to keep polling one job before handing it back for RESUME.
 *
 * It used to be a flat hour for every job, which is two wrong answers at
 * once: a two minute hop that dies in its first second held the screen for
 * an hour, and an h30 hop sold at about 4.2 hours was abandoned long before
 * it could possibly land. Patience is the job's own quote times three, plus
 * ten minutes for the queue and the cold starts, floored at twenty minutes
 * so a tiny job still gets a fair wait, and capped at six hours, past which
 * HOSAKA's own reaper has long since marked the job failed and refunded it.
 *
 *   a 103 s hop     the floor, 20 minutes
 *   a 565 s hop     3 x 565 s + 10 min, about 38 minutes
 *   an h30 at 4.2 h the cap, 6 hours
 *
 * Handing it back is not losing it: the record stays on disk and RESUME
 * picks the same job up by its id and token.
 */
export function jobPatienceMs(estSeconds?: number): number {
  const est = typeof estSeconds === 'number' && Number.isFinite(estSeconds) && estSeconds > 0 ? estSeconds : 0
  return Math.min(6 * 60 * MINUTE, Math.max(20 * MINUTE, est * 3_000 + 10 * MINUTE))
}

function progressOf(job: HosakaJob): number | null {
  const r = job.result as { progress_percent?: unknown } | null
  return r && typeof r.progress_percent === 'number' ? Math.min(1, Math.max(0, r.progress_percent / 100)) : null
}

/**
 * Take a pending job from wherever it stands to a final answer. The contract's
 * steps 1 to 4: show the invoice and claim-poll until it settles, start the
 * job (which charges the estimate and enqueues once), then poll the job with
 * its token until it completes or fails. Every stage change goes back through
 * the hooks so the record on disk always says where to resume from.
 */
export async function driveCloudJob(
  client: HosakaClient,
  start: PendingCloudJob,
  hooks: CloudDriverHooks,
  signal?: AbortSignal,
  waker?: Waker,
): Promise<{ job: HosakaJob; record: PendingCloudJob }> {
  let record = start
  for (let round = 0; round < PAYMENT_ROUNDS; round++) {
    if (record.stage === 'awaiting_payment') {
      if (!record.deposit) throw new CloudFlowError('no_invoice', 'HOSAKA wants payment but issued no invoice.')
      // Never more than was approved, with what this job's invoices brought in already: not shown, not paid.
      if (record.approvedMsats !== undefined && (record.paidMsats ?? 0) + record.deposit.amountMsats > approvedCap(record.approvedMsats)) {
        throw new PriceAboveApproved(Math.max(record.costMsats, (record.paidMsats ?? 0) + record.deposit.amountMsats), record.approvedMsats)
      }
      // A job's own invoice is a deposit like any other: open on disk before it is on screen, until HOSAKA says how it ended.
      saveCloudDeposit({ depositId: record.deposit.depositId, pubkey: record.pubkey, amountMsats: record.deposit.amountMsats, expiresAt: record.deposit.expiresAt, bolt11: record.deposit.bolt11, apiUrl: client.apiUrl })
      // Read before it is shown: one with no amount, for more than the job's price, or expired is never on screen.
      // The most it may ask is the job's price, and never past what is left of the approval.
      const cap = record.approvedMsats === undefined ? jobInvoiceCap(record) : Math.min(jobInvoiceCap(record), approvedCap(record.approvedMsats) - (record.paidMsats ?? 0))
      const checked = checkCloudInvoice(record.deposit, cap)
      let dep: HosakaDeposit
      if (checked.ok) {
        hooks.onStage('awaiting_payment', { invoice: checked.invoice, message: null })
        dep = await client.waitForDeposit(record.deposit.depositId, {
          signal,
          expiresAt: checked.invoice.expiresAt,
          intervalMs: hooks.claimIntervalMs,
          waker,
          onPoll: hooks.onDepositPoll,
          onPollError: hooks.onDepositPollError,
        })
      } else {
        // Not shown, but asked about once: a payment may have gone in already
        // (before it expired, or from a build that showed it), and that one counts.
        hooks.onStage('awaiting_payment', { invoice: null, message: null })
        dep = await client.claimDeposit(record.deposit.depositId, signal)
        hooks.onDepositPoll?.(dep)
        if (dep.status !== 'settled') {
          endCloudDeposit(record.pubkey, dep)
          throw checked.reason === 'expired' ? new CloudFlowError('invoice_expired', invoiceOverWords(dep)) : checked.error
        }
      }
      endCloudDeposit(record.pubkey, dep)
      if (dep.status !== 'settled') throw new CloudFlowError('invoice_expired', invoiceOverWords(dep))
      const came = typeof dep.settled_msats === 'number' ? dep.settled_msats : record.deposit.amountMsats
      record = { ...record, stage: 'paid', ...(record.approvedMsats !== undefined ? { paidMsats: (record.paidMsats ?? 0) + came } : {}) }
      hooks.onRecord(record)
    }

    if (record.stage === 'paid') {
      hooks.onStage('paid', { invoice: null, message: 'Payment settled. Starting the job.' })
      // Under the flow's signal like every other request here: started without
      // it, a switch of identity that ended the flow still had the new
      // identity sign and send the START of the old one's paid job
      // (identity-switch audit, 2026-11-19).
      const started = await client.startJob(record.jobId, signal)
      if (started.payment_required && started.deposit) {
        // Settled short: HOSAKA credited what arrived and asks for the rest.
        record = { ...record, stage: 'awaiting_payment', deposit: invoiceOf(started.deposit) }
        hooks.onRecord(record)
        continue
      }
      if (started.status === 'completed' || started.status === 'failed') return { job: started, record }
      record = { ...record, stage: 'computing', deposit: null }
      hooks.onRecord(record)
    }

    // The clock for the experience record starts here, after any payment wait.
    if (record.computingAt === undefined) { record = { ...record, computingAt: Date.now() }; hooks.onRecord(record) }
    hooks.onStage('computing', { invoice: null, progress: null, message: null })
    // A staged hop ends the wait here: its own proof is whole, so the move is
    // signed now rather than after the destination cubes finish, which is
    // work the avatar does not need in order to move. The caller collects the
    // cubes from the same job afterwards (loadKeysTicket).
    const job = await client.waitForJob(record.jobId, record.pollToken, {
      signal,
      onPoll: (j) => hooks.onStage('computing', { progress: progressOf(j) }),
      stopWhen: keysPending,
      maxWaitMs: jobPatienceMs(record.estSeconds),
    })
    return { job, record }
  }
  throw new CloudFlowError('payment_loop', 'HOSAKA kept asking for payment after it was paid.')
}

let verifyId = 0

/**
 * Run the contract's checks on a finished job, in a worker when there is one
 * (a browser), inline otherwise (tests). A worker that cannot be created falls
 * back inline too: a frozen frame is better than an unverified proof.
 */
export function verifyCloudResult(action: HosakaAction, result: unknown, move: CloudMove): Promise<string[]> {
  const request: VerifyRequest = { id: ++verifyId, action, result, move }
  if (typeof Worker === 'undefined') return Promise.resolve(verifyCloud(action, result, move))
  return new Promise<string[]>((resolve, reject) => {
    let worker: Worker
    try {
      worker = new Worker(new URL('../workers/verify.worker.ts', import.meta.url), { type: 'module' })
    } catch {
      resolve(verifyCloud(action, result, move))
      return
    }
    worker.onmessage = (event: MessageEvent<VerifyResponse>) => {
      worker.terminate()
      const msg = event.data
      if (msg.id !== request.id) return
      if ('error' in msg) reject(new Error(msg.error))
      else if ('failed' in msg) resolve(msg.failed)
      else reject(new Error('the verifier answered for something else'))
    }
    worker.onerror = () => {
      worker.terminate()
      try { resolve(verifyCloud(action, result, move)) } catch (err) { reject(err) }
    }
    worker.postMessage(request)
  })
}

/**
 * A completed job as the proof worker would have reported it, so the store
 * signs it through the one path it has. totalOps is 0: this machine did no
 * pairing or hashing for it.
 */
export function cloudProofResponse(id: number, record: PendingCloudJob, job: HosakaJob, elapsedMs: number): ProofResponse {
  const from = positionFromWire(record.from)
  const to = positionFromWire(record.to)
  const lca = { x: findLcaHeight(from.x, to.x), y: findLcaHeight(from.y, to.y), z: findLcaHeight(from.z, to.z) }
  const costMsats = typeof job.cost_msats === 'number' ? job.cost_msats : record.costMsats
  const move = { fromHex: positionHexOf(from, record.plane), toHex: positionHexOf(to, record.plane) }
  if (record.action === 'hop') {
    // Version 2 (spec 8.4): the seal is the `proof`, mn and mp go into the
    // event as they are (verifyCloudHop checked all three at Level 1). K is
    // this machine's own, never HOSAKA's; the region key is region_n's.
    const r = job.result as CloudHopResult
    return {
      type: 'done',
      id,
      mode: 'hop',
      prevEventId: record.prevEventId,
      elapsedMs,
      proofHash: r.seal,
      terrainK: terrainK(to.x, to.y, to.z, record.plane),
      lca,
      totalOps: 0,
      hop: { sealHex: r.seal, mnHex: r.mn, mpHex: r.mp },
      source: 'cloud',
      jobId: record.jobId,
      costMsats,
      lookupId: r.region_n.public_proof,
      move,
    }
  }
  const r = job.result as CloudSidestepResult
  return {
    type: 'done',
    id,
    mode: 'sidestep',
    prevEventId: record.prevEventId,
    elapsedMs,
    proofHash: r.proof_hash,
    terrainK: r.terrain_k,
    lca,
    totalOps: 0,
    sidestep: {
      merkleRoots: [r.merkle_x, r.merkle_y, r.merkle_z],
      // 8.5: every opening's siblings leaf first per axis, empty where the axis did not move.
      openings: [r.openings.x.map((p) => p.join('')).join(''), r.openings.y.map((p) => p.join('')).join(''), r.openings.z.map((p) => p.join('')).join('')],
      // 6.10: read from the result, never recomputed; verifyCloudSidestep checked its price.
      mnHex: r.mn,
      lcaHeights: r.lca_heights,
    },
    source: 'cloud',
    jobId: record.jobId,
    costMsats,
    move,
  }
}

// ---------------------------------------------------------------------------
// Sats spent on this chain, on this device only.
//
// Never published and never synced: a private tally of what HOSAKA charged for
// proofs that landed on the current chain, keyed by the chain's genesis so a
// respawn starts at zero and an old chain keeps its number.
// ---------------------------------------------------------------------------

const SPENT_KEY = 'onosendai:spent'

function spentTable(): Record<string, number> {
  try {
    const raw = localStorage.getItem(SPENT_KEY)
    const parsed: unknown = raw ? JSON.parse(raw) : {}
    return parsed && typeof parsed === 'object' ? (parsed as Record<string, number>) : {}
  } catch {
    return {}
  }
}

export function loadSpent(genesisId: string): number {
  const v = spentTable()[genesisId]
  return typeof v === 'number' && Number.isFinite(v) ? v : 0
}

/** Add to the chain's tally and return the new total. */
export function addSpent(genesisId: string, msats: number): number {
  const table = spentTable()
  const next = loadSpent(genesisId) + Math.max(0, Math.round(msats))
  table[genesisId] = next
  try { localStorage.setItem(SPENT_KEY, JSON.stringify(table)) } catch { /* storage unavailable: the number is still in memory */ }
  return next
}

// ---------------------------------------------------------------------------
// A route deposit in flight. Written before the invoice is shown: if the tab
// closes after the wallet paid, the next load claims it so the sats land on
// the HOSAKA balance instead of sitting unclaimed on the server.
// ---------------------------------------------------------------------------

const DEPOSIT_KEY = 'onosendai:cloudDeposit'

export interface PendingCloudDeposit {
  depositId: string
  pubkey: string
  amountMsats: number
  expiresAt: number
  bolt11: string
  /** The HOSAKA it was made at, the only one it is claimed at (providerOf); absent on a record from before 2.22.1. */
  apiUrl?: string
  /** Not made here but read from HOSAKA's own list: asked about when the person looks or pays, never at a start. */
  found?: true
  /** HOSAKA did not know it when last asked (404): kept, and asked about only when the balance is looked at. */
  unknown?: true
  /** When HOSAKA last could not say how it stands: the others go first. */
  triedAt?: number
}

/**
 * The deposits still open, under DEPOSIT_KEY as `deposits` (a kept table): every one of an identity's under
 * `<pubkey>#<deposit id>`, and the newest under the bare pubkey too, which is where builds before 2.22.1 keep their
 * one per identity. Those builds read the table and write it back with that one entry changed, so the others stay; the
 * one they wrote gets a place of its own at the next read here (readDeposits). Before #599 the key held one deposit
 * and nothing else: that shape is still read, as the deposit of the identity it names.
 *
 * An entry goes when HOSAKA says settled or expired, and for no other reason.
 */
const DEPOSITS: KeptSpec = {
  key: DEPOSIT_KEY,
  field: 'deposits',
  legacy: (r) => (typeof r.depositId === 'string' && typeof r.pubkey === 'string' ? { entries: { [r.pubkey]: r } } : null),
}

const isDeposit = (v: unknown): v is PendingCloudDeposit => isTable(v) && typeof v.depositId === 'string' && typeof v.pubkey === 'string'
const depositSlot = (d: Pick<PendingCloudDeposit, 'pubkey' | 'depositId'>): string => `${d.pubkey}#${d.depositId}`

/** Deposits this page could not write to disk (storage full or refused): open all the same while it lives. */
const unwritten = new Map<string, PendingCloudDeposit>()

/** Deposits HOSAKA ended while this page lives: told once, also when storage has no room to remember them. */
const ended = new Set<string>()

/** The ids HOSAKA has said settled or expired to, the latest last: not asked about again when its list is read. */
const DEPOSITS_DONE_KEY = 'onosendai:cloudDepositsDone'
const DEPOSITS_DONE_MAX = 400

function depositsDone(): string[] {
  try {
    const ids: unknown = JSON.parse(localStorage.getItem(DEPOSITS_DONE_KEY) ?? '[]')
    return Array.isArray(ids) ? ids.filter((x): x is string => typeof x === 'string') : []
  } catch {
    return []
  }
}

/** Whether HOSAKA already said settled or expired to this deposit, on this device. */
export function depositDone(depositId: string): boolean {
  return ended.has(depositId) || depositsDone().includes(depositId)
}

/** The table, with a place of its own for each deposit an earlier build wrote under its bare pubkey. */
function readDeposits(): KeptTable {
  const all = readKept(DEPOSITS)
  const strays = Object.entries(all.entries).filter(([k, v]) => !k.includes('#') && isDeposit(v) && !(depositSlot(v) in all.entries))
  const done = strays.length > 0 ? depositsDone() : []
  let added = false
  for (const [, v] of strays) {
    const d = v as PendingCloudDeposit
    if (done.includes(d.depositId)) continue
    all.entries[depositSlot(d)] = d
    added = true
  }
  if (added) try { writeKept(DEPOSITS, all) } catch { /* storage full: carried over at the next read */ }
  return all
}

/** Every deposit of this identity's that HOSAKA has not said settled or expired to, newest first. Another identity's is never returned. */
export function openCloudDeposits(pubkey: string): PendingCloudDeposit[] {
  const open = new Map<string, PendingCloudDeposit>()
  try {
    for (const [k, d] of Object.entries(readDeposits().entries)) if (k.includes('#') && isDeposit(d) && d.pubkey === pubkey) open.set(d.depositId, d)
  } catch { /* storage unavailable */ }
  for (const d of unwritten.values()) if (d.pubkey === pubkey) open.set(d.depositId, d)
  return [...open.values()].sort((a, b) => b.expiresAt - a.expiresAt)
}

/** This identity's newest open deposit, or null. */
export function loadCloudDeposit(pubkey: string): PendingCloudDeposit | null {
  return openCloudDeposits(pubkey)[0] ?? null
}

/** Kept beside this identity's others and any other identity's. */
export function saveCloudDeposit(d: PendingCloudDeposit): void {
  ended.delete(d.depositId)
  try {
    const all = readDeposits()
    all.entries[depositSlot(d)] = d
    // Where an older build looks, for one made here: it shows the newest.
    if (!d.found && !d.unknown && d.triedAt === undefined) all.entries[d.pubkey] = d
    writeKept(DEPOSITS, all)
    unwritten.delete(depositSlot(d))
    const done = depositsDone()
    if (done.includes(d.depositId)) localStorage.setItem(DEPOSITS_DONE_KEY, JSON.stringify(done.filter((x) => x !== d.depositId)))
  } catch {
    unwritten.set(depositSlot(d), d)
  }
}

/** This deposit is over. True when it was still open here, and only the first time, so its credit is told once. */
export function clearCloudDeposit(pubkey: string, depositId: string): boolean {
  const slot = depositSlot({ pubkey, depositId })
  let was = unwritten.delete(slot)
  // Taken out first: that needs no room, and storage may be full.
  try {
    const all = readDeposits()
    was = slot in all.entries || was
    delete all.entries[slot]
    if ((all.entries[pubkey] as { depositId?: unknown } | undefined)?.depositId === depositId) delete all.entries[pubkey]
    writeKept(DEPOSITS, all)
  } catch { /* storage unavailable, or a record that cannot be read */ }
  try {
    localStorage.setItem(DEPOSITS_DONE_KEY, JSON.stringify([...depositsDone().filter((x) => x !== depositId), depositId].slice(-DEPOSITS_DONE_MAX)))
  } catch { /* storage full: HOSAKA is asked about it once more at most, on another page */ }
  const first = !ended.has(depositId)
  ended.add(depositId)
  return was && first
}

/** A payment can still be on its way when its invoice runs out: HOSAKA's "expired" is taken as the last word this long after. */
const LAST_PAYMENT_MS = 5 * 60_000

/** What HOSAKA just said of a deposit: over when settled, or expired a while ago. True when it was settled and not told before. */
export function endCloudDeposit(pubkey: string, dep: Pick<HosakaDeposit, 'deposit_id' | 'status' | 'expires_at'>): boolean {
  if (dep.status === 'pending') return false
  if (dep.status === 'expired' && Math.abs(Date.now() - dep.expires_at * 1000) < LAST_PAYMENT_MS) return false
  return clearCloudDeposit(pubkey, dep.deposit_id) && dep.status === 'settled'
}

/** Another tab wrote the deposits: one an older build put under its bare pubkey is given its own place before the next replaces it. */
export function carryDepositsOver(changedKey: string | null): void {
  if (changedKey !== DEPOSIT_KEY) return
  try { readDeposits() } catch { /* storage unavailable */ }
}

/**
 * Did this status change mean the invoice was paid? True exactly when the
 * last status was the invoice waiting and the new one is the deposit moving
 * on (paid, computing, or already verifying), never when the wait was
 * cancelled (idle) or failed (error). Drives the one thank-you modal.
 */
export function depositSettled(prev: CloudStatus, next: CloudStatus): boolean {
  return prev === 'awaiting_payment' && (next === 'paid' || next === 'computing' || next === 'verifying')
}

/** A HOSAKA job is under way: the deposit is in and the server is computing,
 * or the result is being verified here. Drives the pulsing mark. */
export function jobInProgress(status: CloudStatus): boolean {
  return status === 'paid' || status === 'computing' || status === 'verifying'
}

/**
 * HOSAKA is doing the work right now.
 *
 * Narrower than `jobInProgress`, which also counts `paid`: a route is marked
 * paid the moment it is funded and stays that way between its steps, so a
 * mixed route computing a local step on this machine reads as in progress
 * while HOSAKA is idle. `verifying` is this machine checking the result that
 * came back, which is also not HOSAKA working. Only `computing` is, which is
 * what the breathing mark over the menu button says.
 */
export function hosakaComputing(status: CloudStatus): boolean {
  return status === 'computing'
}

// ---------------------------------------------------------------------------
// The prepaid balance, remembered per identity
// ---------------------------------------------------------------------------

const BALANCE_KEY = 'onosendai:hosakaBalance'

/** The balance HOSAKA last reported for an identity, and when. */
export interface KnownBalance {
  msats: number
  at: number
}

function balanceTable(): Record<string, KnownBalance> {
  try {
    const raw = localStorage.getItem(BALANCE_KEY)
    const parsed: unknown = raw ? JSON.parse(raw) : {}
    return parsed && typeof parsed === 'object' ? (parsed as Record<string, KnownBalance>) : {}
  } catch {
    return {}
  }
}

export function loadBalance(pubkey: string): KnownBalance | null {
  const v = balanceTable()[pubkey]
  return v && typeof v.msats === 'number' && Number.isFinite(v.msats) && typeof v.at === 'number' ? v : null
}

/** Remember a balance HOSAKA just reported. Returns the record kept. */
export function saveBalance(pubkey: string, msats: number, at = Date.now()): KnownBalance {
  const table = balanceTable()
  const rec = { msats: Math.max(0, Math.round(msats)), at }
  table[pubkey] = rec
  try { localStorage.setItem(BALANCE_KEY, JSON.stringify(table)) } catch { /* storage unavailable: the figure is still in memory */ }
  return rec
}

/** How long ago, in the coarsest unit that is not zero: "just now", "4 min ago", "2 h ago", "3 d ago". */
export function sinceLabel(at: number, now: number): string {
  const s = Math.max(0, Math.floor((now - at) / 1000))
  if (s < 60) return 'just now'
  const m = Math.floor(s / 60)
  if (m < 60) return `${m} min ago`
  const h = Math.floor(m / 60)
  if (h < 48) return `${h} h ago`
  return `${Math.floor(h / 24)} d ago`
}
