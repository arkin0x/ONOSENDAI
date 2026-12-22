/**
 * inbox.ts - what may be believed of what a relay hands over, cheapest
 * question first (the draft DECK "Live state" §6). What comes out is a
 * message, whose session it is, and which identity that session speaks for,
 * if any. Whether that identity stands here is the caller's to know, and how
 * near its chain it must be is LiveViewer's.
 *
 * Bounded whatever is sent: each session by a rate, all of them together by
 * another, and the sessions remembered by a number.
 */

import type { NostrEvent } from '../events'
import { openLive, readVoucher, roomOfLive, type Voucher } from './envelope'
import { readLive, type LiveMessage } from './message'
import { ALL_BURST, ALL_PER_S, SESSION_BURST, SESSION_PER_S, SESSIONS_KEPT } from './tuning'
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
  private readonly sessions = new Map<string, Session>()
  /** Which session speaks for an identity now: the voucher signed last, then the lower key. */
  private readonly speaks = new Map<string, string>()
  private readonly all = new Bucket(ALL_PER_S, ALL_BURST)
  private readonly deps: {
    /** The room filed under this id, when this client holds its key. */
    room: (lookupId: string) => OpenRoom | undefined
    /** A signature check that throws nothing. Neither the relay's word nor the socket's is taken. */
    verify: (ev: NostrEvent) => boolean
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
    if (!this.all.take(now)) return this.drop('flood')
    const s = this.sessionOf(ev.pubkey)
    if (!s.rate.take(now)) return this.drop('rate')
    const room = this.deps.room(id)
    if (!room) return this.drop('room')
    const text = await openLive(ev, room.key)
    if (text === null) return this.drop('seal')
    if (!this.deps.verify(ev)) return this.drop('signature')
    const msg = readLive(text)
    if (!msg) return this.drop('message')
    this.vouch(ev.pubkey, s, msg.k)
    return { session: ev.pubkey, identity: this.identityOf(ev.pubkey, s), msg, base: room.base }
  }

  private drop(why: string): null { this.dropped[why] = (this.dropped[why] ?? 0) + 1; return null }

  private sessionOf(pubkey: string): Session {
    let s = this.sessions.get(pubkey)
    // Last heard goes last, so the one forgotten is the one longest silent.
    if (s) this.sessions.delete(pubkey)
    else s = { rate: new Bucket(SESSION_PER_S, SESSION_BURST), voucher: null, voucherSig: '' }
    this.sessions.set(pubkey, s)
    if (this.sessions.size > SESSIONS_KEPT) {
      const [oldest, gone] = this.sessions.entries().next().value!
      this.sessions.delete(oldest)
      if (gone.voucher && this.speaks.get(gone.voucher.identity) === oldest) this.speaks.delete(gone.voucher.identity)
    }
    return s
  }

  /** A voucher counts only here, inside a message its own session signed. The same one again is not checked again. */
  private vouch(session: string, s: Session, k: Record<string, unknown> | undefined): void {
    if (!k || (s.voucher && k.sig === s.voucherSig)) return
    const says = readVoucher(k, session, this.deps.nowS(), this.deps.verify)
    if (!says || (s.voucher && says.at < s.voucher.at)) return
    s.voucher = says
    s.voucherSig = String(k.sig)
    const other = this.speaks.get(says.identity)
    const theirs = other !== undefined && other !== session ? this.sessions.get(other)?.voucher : undefined
    if (!theirs || theirs.until <= this.deps.nowS() || says.at > theirs.at || (says.at === theirs.at && session < other!)) this.speaks.set(says.identity, session)
  }

  private identityOf(session: string, s: Session): string | null {
    const v = s.voucher
    if (!v) return null
    if (v.until <= this.deps.nowS()) { s.voucher = null; if (this.speaks.get(v.identity) === session) this.speaks.delete(v.identity); return null }
    return this.speaks.get(v.identity) === session ? v.identity : null
  }
}
