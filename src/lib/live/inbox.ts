/**
 * inbox.ts - what may be believed of what a relay hands over, cheapest
 * question first (the draft DECK "Live state" §6). What comes out is a
 * message, whose session it is, and which identity that session speaks for,
 * if any. Whether that identity stands here is the caller's to know, and how
 * near its chain it must be is LiveViewer's.
 *
 * Bounded whatever is sent: each session by a rate, all of them together by
 * others, and the sessions remembered by a number. A new key costs nothing,
 * and nor does a voucher from an identity made up for it, so neither earns
 * anything here: a flood of them is opened and let go. What earns a place is a
 * chain that stands here (`here`). Those heard already have a share of their
 * own, and one arriving is known by the voucher in their message before its
 * signature is paid for.
 */

import type { NostrEvent } from '../events'
import { openLive, readVoucher, roomOfLive, type Voucher } from './envelope'
import { readLive, type LiveMessage } from './message'
import { ARRIVALS_BURST, ARRIVALS_PER_S, CLAIM_BURST, CLAIM_PER_S, HERE_BURST, HERE_PER_S, OPEN_BURST, OPEN_PER_S, SESSION_BURST, SESSION_PER_S, SESSIONS_KEPT, STRANGERS_BURST, STRANGERS_KEPT, STRANGERS_PER_S } from './tuning'
import type { Position } from '../space'

/** A room this client can open: its key, and the corner places are counted from. */
export interface OpenRoom { lookupId: string; key: Uint8Array; base: Position }

export interface Heard {
  session: string
  /** Who it speaks for; null while it has shown no voucher. Such a message is never drawn or heard: only its `q` may be answered. */
  identity: string | null
  msg: LiveMessage
  base: Position
}

class Bucket {
  private tokens: number
  private at = Number.NaN
  constructor(private readonly perS: number, private readonly burst: number) { this.tokens = burst }
  take(now: number): boolean {
    if (!Number.isNaN(this.at)) this.tokens = Math.min(this.burst, this.tokens + (Math.max(0, now - this.at) / 1000) * this.perS)
    this.at = now
    if (this.tokens < 1) return false
    this.tokens--
    return true
  }
}

interface Session { rate: Bucket; voucher: Voucher | null; voucherSig: string }

export class LiveInbox {
  /** The sessions heard, those that speak for somebody whose chain stands here and the rest, each with the one heard last at the end. */
  private readonly known = new Map<string, Session>()
  private readonly strangers = new Map<string, Session>()
  /** Which session speaks for an identity now: the voucher signed last, then the lower key. */
  private readonly speaks = new Map<string, string>()
  private readonly forHere = new Bucket(HERE_PER_S, HERE_BURST)
  private readonly forOpening = new Bucket(OPEN_PER_S, OPEN_BURST)
  private readonly forArrivals = new Bucket(ARRIVALS_PER_S, ARRIVALS_BURST)
  /** By the identity named: only those whose chain stands here. */
  private readonly claims = new Map<string, Bucket>()
  private readonly forStrangers = new Bucket(STRANGERS_PER_S, STRANGERS_BURST)
  private readonly deps: {
    /** The room filed under this id, when this client holds its key. */
    room: (lookupId: string) => OpenRoom | undefined
    /** A signature check that throws nothing. Neither the relay's word nor the socket's is taken. */
    verify: (ev: NostrEvent) => boolean
    /** Whether this identity's chain stands near you. */
    here: (identity: string) => boolean
    nowS: () => number
  }
  /** What was turned away and why: for tests and the DEV handle. */
  readonly dropped: Record<string, number> = {}

  constructor(deps: LiveInbox['deps']) { this.deps = deps }

  /** One event, at `now` by any steady clock (ms). Null when nothing may be believed of it. `me` is this device's own session, whose messages come back. */
  async hear(ev: NostrEvent, now: number, me: string): Promise<Heard | null> {
    if (ev.pubkey === me) return null
    const id = roomOfLive(ev, this.deps.nowS())
    if (id === null) return this.drop('outside')
    const room = this.deps.room(id)
    if (!room) return this.drop('room')
    const s = this.sessionOf(ev.pubkey)
    if (!s.rate.take(now)) return this.drop('rate')
    const here = this.known.has(ev.pubkey)
    if (!(here ? this.forHere : this.forOpening).take(now)) return this.drop('flood')
    const text = await openLive(ev, room.key)
    if (text === null) return this.drop('seal')
    const msg = readLive(text)
    if (!msg) return this.drop('message')
    if (!here && !this.worth(ev.pubkey, msg, now)) return this.drop('flood')
    if (!this.deps.verify(ev)) return this.drop('signature')
    this.vouch(ev.pubkey, s, msg.k)
    return { session: ev.pubkey, identity: this.identityOf(ev.pubkey, s), msg, base: room.base }
  }

  private drop(why: string): null { this.dropped[why] = (this.dropped[why] ?? 0) + 1; return null }

  private sessionOf(pubkey: string): Session {
    const s = this.known.get(pubkey) ?? this.strangers.get(pubkey) ?? { rate: new Bucket(SESSION_PER_S, SESSION_BURST), voucher: null, voucherSig: '' }
    this.place(pubkey, s)
    return s
  }

  /** Whether a stranger's message, opened and not checked, is worth its signature: it says it is from somebody who stands here, or there is time for strangers. */
  private worth(session: string, msg: LiveMessage, now: number): boolean {
    const who = msg.k && readVoucher(msg.k, session, this.deps.nowS(), () => true)?.identity
    if (who && this.deps.here(who)) {
      const claim = this.claims.get(who) ?? new Bucket(CLAIM_PER_S, CLAIM_BURST)
      this.claims.delete(who)
      this.claims.set(who, claim)
      if (this.claims.size > SESSIONS_KEPT) this.claims.delete(this.claims.keys().next().value!)
      if (claim.take(now) && this.forArrivals.take(now)) return true
    }
    return this.forStrangers.take(now)
  }

  /** Among those who stand here, or not. */
  private place(session: string, s: Session): void {
    this.known.delete(session)
    this.strangers.delete(session)
    const who = this.identityOf(session, s)
    this.keep(who !== null && this.deps.here(who) ? this.known : this.strangers, session, s)
  }

  /** Last heard goes last, so the one forgotten is the one longest silent. */
  private keep(among: Map<string, Session>, pubkey: string, s: Session): void {
    among.set(pubkey, s)
    if (among.size <= (among === this.known ? SESSIONS_KEPT : STRANGERS_KEPT)) return
    const [oldest, gone] = among.entries().next().value!
    among.delete(oldest)
    this.silence(oldest, gone)
  }

  /** What `session` spoke for, it speaks for no longer. */
  private silence(session: string, s: Session): void {
    if (s.voucher && this.speaks.get(s.voucher.identity) === session) this.speaks.delete(s.voucher.identity)
    s.voucher = null
    s.voucherSig = ''
  }

  /** A voucher counts only here, inside a message its own session signed. The same one again is not checked again. */
  private vouch(session: string, s: Session, k: Record<string, unknown> | undefined): void {
    if (!k || (s.voucher && k.sig === s.voucherSig)) return
    const says = readVoucher(k, session, this.deps.nowS(), this.deps.verify)
    if (!says || (s.voucher && says.at < s.voucher.at)) return
    // One key speaks for one identity: vouched for by another, it is that one's from here.
    this.silence(session, s)
    s.voucher = says
    s.voucherSig = String(k.sig)
    const other = this.speaks.get(says.identity)
    const older = other === undefined ? undefined : this.known.get(other) ?? this.strangers.get(other)
    const theirs = older?.voucher
    if (!theirs || theirs.until <= this.deps.nowS() || says.at > theirs.at || (says.at === theirs.at && session < other!)) {
      this.speaks.set(says.identity, session)
      // The one that spoke for them until now has no place kept for it.
      if (older && other !== session) this.place(other!, older)
    }
    this.place(session, s)
  }

  private identityOf(session: string, s: Session): string | null {
    if (s.voucher && s.voucher.until <= this.deps.nowS()) this.silence(session, s)
    return s.voucher && this.speaks.get(s.voucher.identity) === session ? s.voucher.identity : null
  }

  /** For tests: how much is remembered. */
  get remembered(): { known: number; strangers: number; speaks: number } { return { known: this.known.size, strangers: this.strangers.size, speaks: this.speaks.size } }
}
