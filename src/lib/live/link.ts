/**
 * link.ts - live state over a relay: the rooms heard, the session, the inbox
 * and the host, joined. It knows no store, no scene and no relay module: all
 * it needs is handed in, so two of them can talk in a test.
 *
 * A RELAY THAT DOES NOT TAKE IT. The first "who is here?" is also how that is
 * found out. Refused for its kind, everything here stops: the subscription is
 * closed, nothing is sent and nobody is asked to sign, until UNSUPPORTED_MS
 * later or a new page. Everybody is then drawn from their chains, as before
 * there was live state.
 *
 * WHEN THE SIGNER IS ASKED to vouch for this device: once for each login, each
 * time LIVE is turned on and each time the setting is (`moment`), and never
 * because somebody walked up to you. It is owed until the relay is known to
 * take live state and you may be told of. Within ASK_WITHIN_MS of the moment
 * that is at once; later it waits for a pause in the play (`pause`). When the
 * day of a voucher ends, one more is owed, at a pause. Without a voucher
 * nothing is shared and everything is still heard. A key that signs without
 * asking anybody (`silent`) vouches whenever somebody is there to be told.
 *
 * WHETHER ANYTHING MAY LEAVE is asked last thing before it does (`may`), after
 * the message is sealed: LOCAL, the switch and the account are as they are
 * then, not as they were.
 *
 * THE ONE YOU WATCH (`watched`: a spectation, far or near). Their rooms are
 * heard too, as your own are, by their chain position: their own and its
 * neighbours within NEAR (the DECK's §4 for where they stand). Only heard:
 * nothing is ever sent there, no question asked, and what is heard there alone
 * is never somebody with you (the host is not told of it, so it never makes
 * you speak). The seal is a place and their chain is public (the DECK's §13):
 * the spectation already follows that chain on the relay, so hearing the room
 * tells nobody anything new.
 */

import type { EventTemplate, NostrEvent } from '../events'
import type { Position } from '../space'
import { sealLive, type SessionSign } from './envelope'
import { LiveHost } from './host'
import { LiveInbox, type Heard, type OpenRoom } from './inbox'
import { ASK_WITHIN_MS, NEAR, NO_ANSWER_MS, OPEN_AGAIN_MS, OPEN_TRIES, PER_GIBSON, UNSUPPORTED_MS } from './tuning'
import { roomId, roomsNear } from './rooms'
import { LiveSession, type SessionStore } from './session'
import type { Told } from './told'
import type { ClearLine, LiveFrame } from './writer'

export interface LinkDeps {
  /** Unix seconds, corrected by the relay's clock. */
  nowS: () => number
  publish: (ev: NostrEvent) => Promise<Told>
  /** Live messages filed under any of these rooms, until closed. `onclose` when the relay ends it. */
  subscribe: (lookupIds: string[], on: { event: (ev: NostrEvent) => void; ready: () => void; close: () => void }) => () => void
  /** The key of the room with this corner, or null when it cannot be made. */
  roomKey: (base: Position) => Promise<{ lookupId: string; key: Uint8Array } | null>
  store: SessionStore
  /** That identity's own signature: asked once a day at most. */
  sign: (t: EventTemplate, identity: string) => Promise<NostrEvent>
  /** Whether it signs without asking anybody: a key on this device. */
  silent: () => boolean
  /** Whether this is a pause in the play: a signer may put its request on the screen. Asked only while one is owed. */
  pause: () => boolean
  /** Changes each time the clock `nowS` reads is put right. */
  clock: () => number
  /** Whether anything of `identity` may leave at this very moment. */
  may: (identity: string) => boolean
  /** Whether this identity's chain stands by `at`. */
  stands: (identity: string, at: Position) => boolean
  /** Whether it stands near you: whose messages are never crowded out. */
  here: (identity: string) => boolean
  verify: (ev: NostrEvent) => boolean
  /** Signs with the session key. */
  signSession: SessionSign
  clear?: ClearLine
  /** Nobody whose messages are passed over altogether: someone muted. */
  ignores?: (identity: string) => boolean
  /** The chain position of the one you watch (a spectation), whose rooms are heard too; null when you watch nobody. */
  watched?: () => Position | null
  /** A message that may be drawn: whose it is, and how far from you they are, gibsons. */
  heard: (h: Heard & { identity: string }, distance: number, now: number) => void
  random?: () => number
}

/** How many rooms' keys are kept: the ones around you and the ones you came from. */
const KEYS_KEPT = 32
/** The rooms to hear are worked out again this often at most, ms. */
const LOOK_MS = 400
/** After the relay ends a subscription: ask again after this, longer each time, to the most. */
const AGAIN_MS = 2_000, AGAIN_MAX_MS = 60_000
const IDS_KEPT = 512

export class LiveLink {
  private readonly deps: LinkDeps
  private readonly inbox: LiveInbox
  private readonly host: LiveHost
  private readonly keys = new Map<string, OpenRoom | 'making' | 'none'>()
  private readonly byId = new Map<string, OpenRoom>()
  private session: LiveSession | null = null
  private identity = ''
  private opening = false
  private openAt = -Infinity
  private openTries = 0
  /** A signer that has to be asked is owed a question since then, and has not been asked it. */
  private owed = false
  private owedAt = -Infinity
  /** There was a voucher: when it is there no more, its day ended. */
  private had = false
  private clock = Number.NaN
  /** The rooms wanted round you, and those subscribed to. */
  private wanted = new Set<string>()
  /** The rooms wanted round the one you watch and not round you: only heard. */
  private watching = new Set<string>()
  /** Where the one you watch stands, at the last look. */
  private watchedAt: Position | null = null
  private subscribed = ''
  private unsubscribe: (() => void) | null = null
  private ready = false
  private subAgainAt = -Infinity
  private subTries = 0
  private lookedAt = -Infinity
  private at: { origin: Position; x: number; y: number; z: number } | null = null
  private now = 0
  private closedUntil = -Infinity
  /** It was closed for no answer, not for a no. */
  private unanswered = false
  private supported = false
  private readonly ids = new Set<string>()
  private awake = false
  /** For the DEV handle and tests. */
  readonly counts = { sent: 0, sentBytes: 0, got: 0, refused: 0 }

  constructor(deps: LinkDeps) {
    this.deps = deps
    this.inbox = new LiveInbox({ room: (id) => this.byId.get(id), verify: deps.verify, here: deps.here, nowS: deps.nowS })
    this.host = new LiveHost({
      clear: deps.clear,
      random: deps.random,
      voucher: () => this.session?.vouched() ?? null,
      wantVoucher: () => { if (this.deps.silent()) this.vouch() },
      stands: (identity, at) => this.deps.stands(identity, at),
      send: (room, _message, text) => this.send(room, text),
    })
  }

  /** 'closed' while the relay does not take live state; 'open' once it has; 'unknown' before it said. */
  get state(): 'unknown' | 'open' | 'closed' { return this.now < this.closedUntil ? 'closed' : this.supported ? 'open' : 'unknown' }
  get heardCount(): number { return this.host.heardCount }
  get nearCount(): number { return this.host.nearCount }
  get dropped(): Readonly<Record<string, number>> { return this.inbox.dropped }

  /**
   * One frame, at `now` by a steady clock: who you are, where you are, and
   * whether your body may be told of. Where you are decides what is listened
   * to; it leaves the device only as `speaks` allows.
   */
  frame(identity: string, f: LiveFrame, speaks: boolean, now: number): void {
    this.now = now
    this.awake = true
    this.become(identity)
    this.at = { origin: f.origin, x: f.x, y: f.y, z: f.z }
    const clock = this.deps.clock()
    if (clock !== this.clock) {
      // Not the first reading: what left by the old clock reached nobody, and a relay may have refused it for its time.
      if (!Number.isNaN(this.clock)) { this.host.clockSet(); if (this.unanswered) this.closedUntil = -Infinity }
      this.clock = clock
    }
    if (now < this.closedUntil) { this.host.stop(now); return }
    this.look(now)
    const s = this.session
    if (!speaks || !s || !this.ready || !this.canTell(s)) { this.host.stop(now); return }
    this.host.frame(f, now)
    if (!this.deps.silent()) this.vouch()
  }

  /** You are not here to see or be seen (the tab is hidden, TV is on): nothing more is sent, and nothing is listened to. */
  sleep(now: number): void {
    if (!this.awake) return
    this.now = now
    this.awake = false
    this.host.stop(now)
    this.hush()
  }

  /** You logged out, or are somebody else now: nothing more is sent as the last one, and their key is deleted. */
  leave(now: number): void {
    this.session?.end()
    this.session = null
    this.had = false
    this.identity = ''
    this.sleep(now)
  }

  /** A login, LIVE turned on, or the setting turned on: the signer may be asked now, also one that said no or was not there. */
  moment(now: number): void {
    this.owed = true
    this.owedAt = now
    this.session?.askAgain()
  }

  private become(identity: string): void {
    if (identity !== this.identity) {
      if (this.identity) this.leave(this.now)
      this.awake = true
      this.identity = identity
      this.openAt = -Infinity
      this.openTries = 0
      this.moment(this.now)
    }
    if (this.session || this.opening || this.now < this.openAt) return
    this.opening = true
    const deps = { store: this.deps.store, sign: (t: EventTemplate) => this.deps.sign(t, identity), verify: this.deps.verify, nowS: this.deps.nowS }
    void LiveSession.open(identity, deps, this.openTries >= OPEN_TRIES).then((s) => {
      // Somebody else by now: theirs is opened by the next frame.
      if (this.identity === identity) this.session = s
      else s.end()
    }, () => { this.openTries++; this.openAt = this.now + OPEN_AGAIN_MS }).finally(() => { this.opening = false })
  }

  /** Whether a signer that has to be asked may be, now: at the moment it is about, or in a pause. */
  private mayAsk(): boolean { return this.owed && (this.now - this.owedAt < ASK_WITHIN_MS || this.deps.pause()) }

  /** Whether anything may leave: there is a voucher, or there may be one in a moment, or it is still to be learnt whether the relay takes live state at all. Else you only listen. */
  private canTell(s: LiveSession): boolean {
    if (s.vouched()) { this.owed = false; this.had = true; return true }
    // Its day ended: one more request, at a pause and not in the middle of play.
    if (this.had) { this.had = false; if (!this.owed) { this.owed = true; this.owedAt = -Infinity } }
    return !s.off && (this.deps.silent() || s.pending || (this.owed && (!this.supported || this.mayAsk())))
  }

  /** Ask for the voucher: once the relay is known to take live state, and only when it may be asked. */
  private vouch(): void {
    const s = this.session
    if (!s || !this.supported || s.pending || s.off || s.vouched() || !this.deps.may(this.identity)) return
    if (!this.deps.silent()) { if (!this.mayAsk()) return; this.owed = false }
    void s.vouch().then((got) => {
      if (s !== this.session) return
      if (got) this.host.vouched(this.now)
      else if (s.off) this.host.stop(this.now)
    })
  }

  // ---------- The rooms ----------

  private look(now: number): void {
    if (now - this.lookedAt < LOOK_MS) return
    this.lookedAt = now
    const a = this.at!
    const here: Position = { x: a.origin.x + BigInt(Math.floor(a.x)), y: a.origin.y + BigInt(Math.floor(a.y)), z: a.origin.z + BigInt(Math.floor(a.z)) }
    const rooms = roomsNear(here, this.wanted)
    this.wanted = new Set(rooms.map(roomId))
    // The one you watch: their rooms as well, those that are not yours already.
    const w = this.watchedAt = this.deps.watched?.() ?? null
    const theirs = w ? roomsNear(w, this.watching).filter((b) => !this.wanted.has(roomId(b))) : []
    this.watching = new Set(theirs.map(roomId))
    for (const base of rooms) this.key(base)
    for (const base of theirs) this.key(base)
    const open = [...rooms, ...theirs].map((b) => this.keys.get(roomId(b))).filter((k): k is OpenRoom => typeof k === 'object')
    // Your own room first of all: without it there is nobody to hear yet.
    if (typeof this.keys.get(roomId(rooms[0])) !== 'object') return
    const ids = open.map((k) => k.lookupId).sort()
    if (ids.join() === this.subscribed || now < this.subAgainAt) return
    const before = this.unsubscribe
    const first = this.subscribed === ''
    this.subscribed = ids.join()
    if (first) this.ready = false
    const key = this.subscribed
    this.unsubscribe = this.deps.subscribe(ids, {
      event: (ev) => { void this.receive(ev) },
      ready: () => { if (this.subscribed !== key) return; this.subTries = 0; if (first) { this.ready = true; this.host.reconnected() } },
      close: () => {
        if (this.subscribed !== key) return
        this.hush()
        this.subAgainAt = this.now + Math.min(AGAIN_MAX_MS, AGAIN_MS * 2 ** this.subTries++)
      },
    })
    // The new one is asked for before the old one ends, so nothing falls between them.
    before?.()
  }

  private key(base: Position): void {
    const id = roomId(base)
    const held = this.keys.get(id)
    if (held !== undefined) {
      // Last wanted goes last.
      this.keys.delete(id); this.keys.set(id, held)
      return
    }
    this.keys.set(id, 'making')
    void this.deps.roomKey(base).then((k) => k, () => null).then((k) => {
      const room = k && { ...k, base }
      this.keys.set(id, room ?? 'none')
      if (room) this.byId.set(room.lookupId, room)
      for (const [old, o] of this.keys) {
        if (this.keys.size <= KEYS_KEPT) break
        if (this.wanted.has(old) || this.watching.has(old) || o === 'making') continue
        this.keys.delete(old)
        if (typeof o === 'object') this.byId.delete(o.lookupId)
      }
    })
  }

  private hush(): void {
    const stop = this.unsubscribe
    this.unsubscribe = null
    this.subscribed = ''
    this.ready = false
    this.lookedAt = -Infinity
    stop?.()
  }

  // ---------- In ----------

  private async receive(ev: NostrEvent): Promise<void> {
    if (!this.awake || this.ids.has(ev.id)) return
    this.ids.add(ev.id)
    if (this.ids.size > IDS_KEPT) this.ids.delete(this.ids.values().next().value!)
    this.counts.got++
    const h = await this.inbox.hear(ev, this.now, this.session?.pubkey ?? '')
    if (!h || !this.awake || !this.at) return
    // You, on another device.
    if (h.identity === this.identity || (h.identity && this.deps.ignores?.(h.identity))) return
    const p = h.msg.m[h.msg.m.length - 1], a = this.at
    // Heard only in a room of the one you watch: nobody with you. Drawn if it is them, by how far from their chain.
    const w = this.watchedAt
    if (!this.wanted.has(roomId(h.base))) {
      if (!h.identity || !w) return
      const far = Math.hypot(Number(h.base.x - w.x) + p[1] / PER_GIBSON - 0.5, Number(h.base.y - w.y) + p[2] / PER_GIBSON, Number(h.base.z - w.z) + p[3] / PER_GIBSON - 0.5)
      this.deps.heard(h as Heard & { identity: string }, far, this.now)
      return
    }
    const d = Math.hypot(Number(h.base.x - a.origin.x) + p[1] / PER_GIBSON - a.x, Number(h.base.y - a.origin.y) + p[2] / PER_GIBSON - a.y, Number(h.base.z - a.origin.z) + p[3] / PER_GIBSON - a.z)
    const near = h.identity !== null && d <= NEAR
      ? { x: h.base.x + BigInt(Math.floor(p[1] / PER_GIBSON)), y: h.base.y + BigInt(Math.floor(p[2] / PER_GIBSON)), z: h.base.z + BigInt(Math.floor(p[3] / PER_GIBSON)) }
      : null
    this.host.heard({ session: h.session, identity: h.identity, near, asks: h.msg.q === 1 }, this.now)
    if (h.identity) this.deps.heard(h as Heard & { identity: string }, d, this.now)
  }

  // ---------- Out ----------

  private send(base: Position, text: string): boolean {
    const room = this.keys.get(roomId(base)), s = this.session
    if (!s || !room || typeof room !== 'object') return false
    void this.post(room, text, s)
    return true
  }

  /** Whether `s` is still who you are, and may be told of now. */
  private may(s: LiveSession): boolean { return s === this.session && this.awake && this.deps.may(this.identity) }

  private async post(room: OpenRoom, text: string, s: LiveSession): Promise<void> {
    try {
      if (!this.may(s)) return
      const ev = await sealLive(room, text, s.secret, this.deps.nowS(), this.deps.signSession)
      // LOCAL, the switch, a game or another account since it was begun: it is nobody's to send.
      if (!this.may(s)) return
      this.counts.sent++
      this.counts.sentBytes += JSON.stringify(ev).length
      const told = await this.deps.publish(ev)
      if (told === 'ok') {
        const first = !this.supported
        this.supported = true
        // Somebody was heard before the relay's first answer: they are waiting to be told who you are.
        if (first && this.host.heardCount && this.deps.silent()) this.vouch()
        return
      }
      this.counts.refused++
      if (told === 'unsupported') this.close(UNSUPPORTED_MS)
      // It never answered, and never has: not asked again and again.
      else if (told === 'failed' && !this.supported) this.close(NO_ANSWER_MS)
    } catch { /* a message lost is one nobody waits for */ }
  }

  private close(ms: number): void {
    this.supported = false
    this.unanswered = ms !== UNSUPPORTED_MS
    this.closedUntil = this.now + ms
    this.host.stop(this.now)
    this.hush()
  }
}
