/**
 * bolt11.ts - what a Lightning invoice itself asks for, read on this device.
 *
 * HOSAKA answers a payment with an invoice and, beside it, the amount it says
 * the invoice is for. Only the invoice is what a wallet pays, so the figure a
 * person is shown is read from it here: the amount in its human-readable part
 * (BOLT11, with the m/u/n/p multipliers), when it was made and how long it
 * stays payable (the `x` field, 3600 s when absent). The bech32 checksum is
 * checked (BIP-0173 without its length limit); the node's signature is not,
 * since the wallet checks that and it says nothing about the price.
 */

const CHARSET = 'qpzry9x8gf2tvdw0s3jn54khce6mua7l'

/** Bitcoin's currency prefixes: mainnet, testnet, signet, regtest, simnet. Longest first, so "bcrt" is not read as "bc". */
const CURRENCIES = ['bcrt', 'tbs', 'bc', 'tb', 'sb'] as const

const MSATS_PER_BTC = 100_000_000_000n
const DIVISORS: Record<string, bigint> = { m: 1_000n, u: 1_000_000n, n: 1_000_000_000n, p: 1_000_000_000_000n }

export const DEFAULT_EXPIRY_SECONDS = 3600
const TIMESTAMP_WORDS = 7
const SIGNATURE_WORDS = 104
const TAG_EXPIRY = 6

export class Bolt11Error extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'Bolt11Error'
  }
}

export interface Bolt11Invoice {
  currency: string
  /** null: the invoice names no amount, so a wallet would ask the payer for one. */
  amountMsats: number | null
  /** Seconds since the epoch, when it was made. */
  timestamp: number
  /** Seconds after `timestamp` that it stays payable. */
  expiry: number
  /** timestamp + expiry. */
  expiresAt: number
}

function polymod(values: number[]): number {
  const gen = [0x3b6a57b2, 0x26508e6d, 0x1ea119fa, 0x3d4233dd, 0x2a1462b3]
  let chk = 1
  for (const v of values) {
    const top = chk >>> 25
    chk = (((chk & 0x1ffffff) << 5) ^ v) >>> 0
    for (let i = 0; i < 5; i++) if ((top >>> i) & 1) chk = (chk ^ gen[i]) >>> 0
  }
  return chk
}

function hrpExpand(hrp: string): number[] {
  const out: number[] = []
  for (let i = 0; i < hrp.length; i++) out.push(hrp.charCodeAt(i) >> 5)
  out.push(0)
  for (let i = 0; i < hrp.length; i++) out.push(hrp.charCodeAt(i) & 31)
  return out
}

/** BIP-0173 bech32 without the 90 character limit: the hrp and the data words, checksum removed. */
export function bech32Decode(s: string): { hrp: string; words: number[] } {
  if (typeof s !== 'string' || s.length === 0) throw new Bolt11Error('empty')
  for (let i = 0; i < s.length; i++) {
    const c = s.charCodeAt(i)
    if (c < 33 || c > 126) throw new Bolt11Error('characters outside the bech32 range')
  }
  if (s.toLowerCase() !== s && s.toUpperCase() !== s) throw new Bolt11Error('mixed case')
  const lower = s.toLowerCase()
  const pos = lower.lastIndexOf('1')
  if (pos < 1 || pos + 7 > lower.length) throw new Bolt11Error('no separator, or nothing after it')
  const hrp = lower.slice(0, pos)
  const words: number[] = []
  for (const ch of lower.slice(pos + 1)) {
    const v = CHARSET.indexOf(ch)
    if (v < 0) throw new Bolt11Error('characters outside the bech32 alphabet')
    words.push(v)
  }
  if (polymod([...hrpExpand(hrp), ...words]) !== 1) throw new Bolt11Error('bad checksum')
  return { hrp, words: words.slice(0, -6) }
}

function parseAmount(text: string): number | null {
  if (text === '') return null
  const last = text[text.length - 1]
  const mult = last in DIVISORS ? last : ''
  const digits = mult ? text.slice(0, -1) : text
  if (!/^[0-9]+$/.test(digits)) throw new Bolt11Error(`bad amount "${text}"`)
  if (digits[0] === '0') throw new Bolt11Error(`amount "${text}" has a leading zero`)
  const scaled = BigInt(digits) * MSATS_PER_BTC
  const div = mult ? DIVISORS[mult] : 1n
  // Only p can land below a millisatoshi; BOLT11 says fail.
  if (scaled % div !== 0n) throw new Bolt11Error(`amount "${text}" is not a whole number of millisatoshis`)
  const msats = scaled / div
  if (msats > BigInt(Number.MAX_SAFE_INTEGER)) throw new Bolt11Error(`amount "${text}" is too large`)
  return Number(msats)
}

function wordsToInt(words: number[]): number {
  let n = 0
  for (const w of words) n = n * 32 + w
  return n
}

/** Currency, amount, timestamp and expiry of a BOLT11 invoice. Throws Bolt11Error. */
export function decodeBolt11(invoice: string): Bolt11Invoice {
  let s = (invoice ?? '').trim()
  if (s.toLowerCase().startsWith('lightning:')) s = s.slice('lightning:'.length)
  const { hrp, words } = bech32Decode(s)
  if (!hrp.startsWith('ln')) throw new Bolt11Error('not a Lightning invoice')
  const tail = hrp.slice(2)
  const currency = CURRENCIES.find((c) => tail.startsWith(c))
  if (!currency) throw new Bolt11Error(`unknown currency in "${hrp}"`)
  const amountMsats = parseAmount(tail.slice(currency.length))
  if (words.length < TIMESTAMP_WORDS + SIGNATURE_WORDS) throw new Bolt11Error('too short')
  const timestamp = wordsToInt(words.slice(0, TIMESTAMP_WORDS))
  const fields = words.slice(TIMESTAMP_WORDS, words.length - SIGNATURE_WORDS)
  let expiry = DEFAULT_EXPIRY_SECONDS
  for (let i = 0; i < fields.length;) {
    if (i + 3 > fields.length) throw new Bolt11Error('truncated field')
    const tag = fields[i]
    const len = fields[i + 1] * 32 + fields[i + 2]
    const body = fields.slice(i + 3, i + 3 + len)
    if (body.length !== len) throw new Bolt11Error('field runs past the signature')
    if (tag === TAG_EXPIRY) expiry = wordsToInt(body)
    i += 3 + len
  }
  return { currency, amountMsats, timestamp, expiry, expiresAt: timestamp + expiry }
}

/** decodeBolt11, or null for anything that is not a readable invoice. */
export function tryDecodeBolt11(invoice: string | null | undefined): Bolt11Invoice | null {
  if (!invoice) return null
  try { return decodeBolt11(invoice) } catch { return null }
}

export type InvoiceRefusal = 'unreadable' | 'no_amount' | 'over_cap' | 'over_stated' | 'expired'

export type InvoiceCheck =
  | { ok: true; decoded: Bolt11Invoice & { amountMsats: number } }
  | { ok: false; reason: InvoiceRefusal }

/**
 * Whether an invoice may be shown: it reads, names an amount, asks for no more
 * than `capMsats` (what was approved or asked for) nor than `statedMsats` (what
 * the provider said it is for), and has not expired by this device's clock.
 */
export function checkBolt11(invoice: string, capMsats: number, statedMsats?: number | null, nowMs: number = Date.now()): InvoiceCheck {
  const decoded = tryDecodeBolt11(invoice)
  if (!decoded) return { ok: false, reason: 'unreadable' }
  if (decoded.amountMsats === null) return { ok: false, reason: 'no_amount' }
  if (!(decoded.amountMsats <= capMsats)) return { ok: false, reason: 'over_cap' }
  if (typeof statedMsats === 'number' && decoded.amountMsats > statedMsats) return { ok: false, reason: 'over_stated' }
  if (nowMs >= decoded.expiresAt * 1000) return { ok: false, reason: 'expired' }
  return { ok: true, decoded: decoded as Bolt11Invoice & { amountMsats: number } }
}
