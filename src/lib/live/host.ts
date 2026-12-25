/**
 * host.ts - which of the writer's messages leave this device, and what they
 * carry (the draft DECK "Live state" §3 and §5). LiveWriter says what your
 * body does; who is there to see it is decided here:
 *
 * | Who has been heard | What leaves |
 * |---|---|
 * | nobody for HEARD_MS | nothing, but one "who is here?" on entering a room, and one after a quiet of your own (below) |
 * | somebody, none within NEAR | one message in STILL_MS |
 * | somebody within NEAR | every message, fewer a second in a crowd |
 * | somebody who asks | one answer, after a short random wait |
 *
 * Nothing but that question leaves without a voucher. Somebody is near only
 * when their chain stands where they say they are (`stands`): identities cost
 * nothing to make up, and a few dozen would slow the whole room.
 *
 * A device too slow to draw a frame a second says nothing while it moves, and
 * two of them forget each other. The first frame in time after such a quiet
 * asks who is here again (`quiet`).
 *
 * Told to stop, nothing more leaves at all, the last moment of movement
 * included; the others fall back to the chain by time.
 */

import type { NostrEvent } from '../events'
import type { Position } from '../space'
import { IN_AIR, samePosition, writeLive, type LiveMessage } from './message'
import { ANSWER_AGAIN_MS, ANSWER_MAX_MS, ANSWER_MIN_MS, ASK_AGAIN_MS, CROWD_GAPS, FRAME_LOST_MS, HEARD_MS, QUIET_MS, SEND_BURST, SEND_PER_S, SILENT_SPEED, SLOW_MS, STILL_MS, VOUCH_AGAIN_MS } from './tuning'
import { LiveWriter, type ClearLine, type LiveFrame, type LiveOut } from './writer'

export interface HostDeps {
  /** Seal it to `room` and send it. False when it cannot leave now (no key for the room yet): it is dropped, never kept for later. */
  send: (room: Position, message: LiveMessage, text: string) => boolean
  /** The voucher of this session, or null; and a wish for one. */
  voucher: () => NostrEvent | null
  wantVoucher: () => void
  /** Whether this identity's chain stands by `at`. */
  stands: (identity: string, at: Position) => boolean
  clear?: ClearLine
  random?: () => number
}

interface Other { at: number; identity: string | null; near: Position | null }

/** Between one question and the next, whatever the reason: two rooms' wall, a socket that comes and goes. */
const ASK_GAP_MS = 5_000
/** A question that could not leave is tried again after this. */
const RETRY_MS = 500
/** A writer at rest speaks every STILL_MS, give or take a frame. */
const SLACK_MS = 250
/** Who is near is counted again at least this often: a chain is read some time after its player is heard. */
const COUNT_MS = 1_000

export class LiveHost {
  private readonly deps: HostDeps
  private readonly writer: LiveWriter
  private readonly others = new Map<string, Other>()
  private now = 0
  private room: Position | null = null
  /** The rooms asked, and when. */
  private asked: Array<{ room: Position; at: number }> = []
  private ask = false
  /** Not before this: the last question was just asked, or the room's key is still being made. */
  private askFrom = -Infinity
  private answerAt = Infinity
  private answering = false
  private answeredAt = -Infinity
  private sentAt = -Infinity
  private vouchedAt = -Infinity
  private voucherDue = true
  private owedJump: 0 | 1 | 2 = 0
  private tokens = SEND_BURST
  private tokensAt = Number.NaN
  private running = false
  private wasNear = false
  /** The last frame, and since when somebody was there and nothing left. */
  private framedAt = -Infinity
  private quietFrom = 0
  /** Lost frames kept you quiet for QUIET_MS: owed a question. */
  private missed = false
  private countedAt = -Infinity
  // How fast they go: since when, from where.
  private last: { t: number; origin: Position; x: number; y: number; z: number } | null = null
  private speed = 0
  private fast = false
  private slowFrom = 0

  constructor(deps: HostDeps) {
    this.deps = deps
    this.writer = new LiveWriter({ send: (o) => this.out(o), clear: deps.clear })
  }

  /** People heard lately, and the live identities among them near you. */
  get heardCount(): number { return this.others.size }
  get nearCount(): number { const who = new Set<string>(); for (const o of this.others.values()) if (o.near && o.identity && !who.has(o.identity) && this.deps.stands(o.identity, o.near)) who.add(o.identity); return who.size }

  /** One frame of your body, at `now` by a steady clock. */
  frame(f: LiveFrame, now: number): void {
    this.now = now
    const fast = this.tooFast(f)
    if (this.running && !fast) this.quiet()
    this.forget()
    if (fast) { this.stop(now); return }
    if (!this.running) { this.running = true; this.framedAt = this.quietFrom = now; this.room = null; this.voucherDue = true; this.owedJump = 0; this.writer.resume() }
    this.writer.frame(f)
    if (now >= this.answerAt) { this.answerAt = Infinity; this.answering = true; this.writer.say() }
    if (this.ask && now >= this.askFrom) this.writer.hello()
  }

  /** Somebody was heard. `near`: where they say they are, when that is near you. */
  heard(o: { session: string; identity: string | null; near: Position | null; asks: boolean }, now: number): void {
    this.now = now
    this.others.set(o.session, { at: now, identity: o.identity, near: o.near })
    if (!this.running) return
    if (o.asks && this.answerAt === Infinity && now - this.answeredAt >= ANSWER_AGAIN_MS) {
      const wait = this.deps.random?.() ?? Math.random()
      this.answerAt = now + ANSWER_MIN_MS + wait * (ANSWER_MAX_MS - ANSWER_MIN_MS)
    }
    if (this.others.size && !this.deps.voucher()) this.deps.wantVoucher()
    this.crowd()
  }

  /** The voucher came: those who are here can be shown you now. */
  vouched(now: number): void {
    this.now = now
    this.voucherDue = true
    if (this.running) this.writer.say()
  }

  /** The connection is new: who is here is asked again, and nobody heard before it counts. */
  reconnected(): void {
    this.others.clear()
    this.asked = []
    this.ask = true
    this.askFrom = Math.min(this.askFrom, this.now + ASK_GAP_MS)
  }

  /** Your clock was put right: what was asked by the old one was too old or too new for anybody, so it is asked again now, and the path begins anew. */
  clockSet(): void {
    this.asked = []
    this.ask = true
    this.askFrom = -Infinity
    this.voucherDue = true
    this.writer.stop()
    if (this.running) this.writer.resume()
  }

  /** Nothing more, from this moment until the next `frame`: what was being gathered is thrown away. */
  stop(now: number): void {
    if (!this.running) return
    this.now = now
    this.running = false
    this.writer.stop()
    this.sentAt = this.vouchedAt = -Infinity
    this.ask = false
    this.answering = false
    this.answerAt = Infinity
  }

  // ---------- Who is there ----------

  private forget(): void {
    let gone = false
    for (const [k, o] of this.others) if (this.now - o.at > HEARD_MS) { this.others.delete(k); gone = true }
    if (gone || this.now - this.countedAt >= COUNT_MS) this.crowd()
  }

  /** Looked at before anybody is forgotten: after one long gap they all are, in this very frame. */
  private quiet(): void {
    const lost = this.now - this.framedAt > FRAME_LOST_MS
    this.framedAt = this.now
    if (!lost && this.missed) { this.missed = false; this.quietFrom = this.now; this.ask = true }
    if (!this.others.size) this.quietFrom = this.now
    else if (lost && this.now - this.quietFrom >= QUIET_MS) this.missed = true
  }

  private crowd(): void {
    this.countedAt = this.now
    const near = this.nearCount
    this.writer.setGap(CROWD_GAPS.find(([upTo]) => near <= upTo)![1])
    // Somebody came near: where you are now, not in up to fifteen seconds.
    if (near > 0 && !this.wasNear && this.running) { this.wasNear = true; this.voucherDue = true; this.writer.say() }
    this.wasNear = near > 0
  }

  private tooFast(f: LiveFrame): boolean {
    const w = this.last
    if (!w || f.jump || f.t - w.t > 1_000 || f.t < w.t) { this.last = { t: f.t, origin: f.origin, x: f.x, y: f.y, z: f.z }; this.speed = 0; return this.fast && !this.slowed() }
    const dt = f.t - w.t
    if (dt < 200) return this.fast
    const o = w.origin === f.origin || samePosition(w.origin, f.origin) ? [0, 0, 0] : [Number(f.origin.x - w.origin.x), Number(f.origin.y - w.origin.y), Number(f.origin.z - w.origin.z)]
    this.speed = (Math.hypot(f.x + o[0] - w.x, f.y + o[1] - w.y, f.z + o[2] - w.z) / dt) * 1_000
    this.last = { t: f.t, origin: f.origin, x: f.x, y: f.y, z: f.z }
    // A fall has no top speed, and is sent whatever it is.
    if (this.speed > SILENT_SPEED && f.mode !== IN_AIR) { this.fast = true; this.slowFrom = this.now; return true }
    return this.fast && !this.slowed()
  }
  private slowed(): boolean {
    if (this.now - this.slowFrom < SLOW_MS) return false
    this.fast = false
    return true
  }

  // ---------- What leaves ----------

  private out(o: LiveOut): void {
    // Told to stop: what the writer still had is nobody's.
    if (!this.running) return
    const m = o.message
    if (m.j && m.j > this.owedJump) this.owedJump = m.j
    if (!this.room || !samePosition(this.room, o.room)) {
      this.room = o.room
      this.voucherDue = true
      if (!this.asked.some((a) => samePosition(a.room, o.room) && this.now - a.at < ASK_AGAIN_MS)) this.ask = true
    }
    const asks = this.ask && this.now >= this.askFrom
    const k = this.others.size ? this.deps.voucher() : null
    if (!asks) {
      // A jump nobody was there for is nobody's to be shown later.
      if (!this.others.size) { this.owedJump = 0; return }
      if (!k) { this.deps.wantVoucher(); return }
      if (!this.wasNear && !this.answering && this.now - this.sentAt < STILL_MS - SLACK_MS) return
    }
    if (!this.may()) return
    const message: LiveMessage = { ...m }
    delete message.q
    if (this.owedJump) message.j = this.owedJump
    if (asks) message.q = 1
    const vouches = k !== null && (this.voucherDue || this.answering || this.now - this.vouchedAt >= VOUCH_AGAIN_MS - SLACK_MS)
    if (vouches) message.k = k as unknown as Record<string, unknown>
    const { text, voucherOwed } = writeLive(message)
    if (!this.deps.send(o.room, message, text)) { this.askFrom = this.now + RETRY_MS; return }
    this.tokens--
    this.owedJump = 0
    this.sentAt = this.quietFrom = this.now
    if (vouches) { this.voucherDue = voucherOwed; if (!voucherOwed) this.vouchedAt = this.now }
    if (this.answering && k) { this.answering = false; this.answeredAt = this.now }
    if (asks) {
      this.ask = false
      this.askFrom = this.now + ASK_GAP_MS
      this.asked = [...this.asked.filter((a) => !samePosition(a.room, o.room)), { room: o.room, at: this.now }].slice(-8)
    }
  }

  private may(): boolean {
    if (!Number.isNaN(this.tokensAt)) this.tokens = Math.min(SEND_BURST, this.tokens + ((this.now - this.tokensAt) / 1_000) * SEND_PER_S)
    this.tokensAt = this.now
    return this.tokens >= 1
  }
}
