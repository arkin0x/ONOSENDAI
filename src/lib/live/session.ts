/**
 * session.ts - this device's session key for one identity (the draft DECK
 * "Live state" §3): made here, vouched for by the identity's signer once a
 * day, and gone for good when its day is over, or its player logs out or
 * becomes somebody else.
 *
 * When the signer is asked is link.ts's to say, and it is asked once: refused,
 * or never answered, not again until the next such moment (`askAgain`).
 */

import { generateSecretKey } from 'nostr-tools/pure'
import { bytesToHex, hexToBytes, type EventTemplate, type NostrEvent } from '../events'
import { readVoucher, sessionOf, voucherTemplate } from './envelope'

/** What is kept on the device. The key is on it only once it is vouched for: until then a reload may as well make another. */
export interface KeptSession { secret: string; voucher: NostrEvent }

/** Where they are kept, by identity, for every window of the device. Null deletes one: with `was`, only while the key kept is that one, since another window may have put a new one there. */
export interface SessionStore {
  /** Rejects when the store cannot be read now, which is not the same as empty. */
  read: () => Promise<Record<string, unknown>>
  write: (identity: string, kept: KeptSession | null, was?: string) => void
  /** Run `ask` with no other window of the device in the middle of the same, and what it wrote kept before the next: `first` is false when one was. */
  alone?: (identity: string, ask: (first: boolean) => Promise<boolean>) => Promise<boolean>
}

/** A voucher this near its end is not carried: a new key is made first. */
const LAST_S = 60
const HEX64 = /^[0-9a-f]{64}$/

/**
 * A voucher is dated this far back. A relay takes a message up to five minutes
 * ahead, so a signer may be asked by a clock that fast, before it is put
 * right; readers turn away a voucher from the future, and it is asked once.
 */
const VOUCHER_BACK_S = 300

export class LiveSession {
  readonly identity: string
  secret: Uint8Array
  pubkey: string
  voucher: NostrEvent | null = null
  private until = Infinity
  private asking = false
  private refused = false
  private ended = false
  private readonly deps: { store: SessionStore; sign: (t: EventTemplate) => Promise<NostrEvent>; verify: (ev: NostrEvent) => boolean; nowS: () => number }

  private constructor(identity: string, deps: LiveSession['deps']) {
    this.identity = identity
    this.deps = deps
    this.secret = generateSecretKey()
    this.pubkey = sessionOf(this.secret)
  }

  /** The key kept for `identity` while its voucher holds, else a new one. Any that has run out, whosever it is, is deleted. Rejects when the store cannot be read, unless `without` it. */
  static async open(identity: string, deps: LiveSession['deps'], without = false): Promise<LiveSession> {
    const s = new LiveSession(identity, deps)
    for (const [whose, raw] of Object.entries((without ? {} : await deps.store.read()) as Record<string, Partial<KeptSession> | null>)) {
      const kept = s.reads(whose, raw)
      if (!kept) deps.store.write(whose, null, typeof raw?.secret === 'string' ? raw.secret : undefined)
      else if (whose === identity) s.take(kept)
    }
    return s
  }

  /** What is kept for `whose`, while its voucher holds. */
  private reads(whose: string, raw: Partial<KeptSession> | null | undefined): { secret: Uint8Array; pubkey: string; voucher: NostrEvent; until: number } | null {
    if (!raw || typeof raw.secret !== 'string' || !HEX64.test(raw.secret)) return null
    const secret = hexToBytes(raw.secret), pubkey = sessionOf(secret)
    const says = readVoucher(raw.voucher, pubkey, this.deps.nowS() + LAST_S, this.deps.verify)
    return says?.identity === whose ? { secret, pubkey, voucher: raw.voucher!, until: says.until } : null
  }

  private take(k: { secret: Uint8Array; pubkey: string; voucher: NostrEvent; until: number }): void {
    this.secret = k.secret; this.pubkey = k.pubkey; this.voucher = k.voucher; this.until = k.until
  }

  /** The voucher to carry, while there is one. One at the end of its day takes its key with it. */
  vouched(): NostrEvent | null {
    if (this.voucher && this.deps.nowS() + LAST_S >= this.until) this.renew()
    return this.voucher
  }

  /** Whether the signer is being asked now. */
  get pending(): boolean { return this.asking }
  /** Whether the signer said no, or never answered: live movement is not sent until `askAgain`. */
  get off(): boolean { return this.refused }
  askAgain(): void { this.refused = false }

  /** Ask the identity to vouch for this key, unless it has, is being asked, or said no, or another window of theirs has a voucher by now, or is being asked: what that one gets is used, and its no is a no. Resolves true when there is a new voucher. */
  async vouch(): Promise<boolean> {
    if (this.ended || this.asking || this.refused || this.vouched()) return false
    this.asking = true
    const ask = (first: boolean): Promise<boolean> => this.ask(first)
    try {
      return await (this.deps.store.alone?.(this.identity, ask) ?? ask(true))
    } catch {
      if (!this.ended) this.refused = true
      return false
    } finally { this.asking = false }
  }

  private async ask(first: boolean): Promise<boolean> {
    const kept = this.reads(this.identity, (await this.deps.store.read().catch(() => ({} as Record<string, unknown>)))[this.identity] as Partial<KeptSession> | undefined)
    if (this.ended) return false
    if (kept) { this.take(kept); return true }
    if (!first) { this.refused = true; return false }
    const session = this.pubkey
    const signed = await this.deps.sign(voucherTemplate(session, this.deps.nowS() - VOUCHER_BACK_S))
    // Asked as one identity and answered after a switch: this session is over, and its key says nothing.
    if (this.ended) return false
    const says = readVoucher(signed, session, this.deps.nowS(), this.deps.verify)
    if (says?.identity !== this.identity) { this.refused = true; return false }
    this.voucher = signed
    this.until = says.until
    this.deps.store.write(this.identity, { secret: bytesToHex(this.secret), voucher: signed })
    return true
  }

  /** Its day is over: another key, not vouched for yet. */
  private renew(): void {
    this.deps.store.write(this.identity, null, bytesToHex(this.secret))
    this.secret.fill(0)
    this.secret = generateSecretKey()
    this.pubkey = sessionOf(this.secret)
    this.voucher = null
    this.until = Infinity
  }

  /** The identity logged out or changed: the key is deleted, here and from the device. */
  end(): void {
    this.ended = true
    this.voucher = null
    this.secret.fill(0)
    this.deps.store.write(this.identity, null)
  }
}
