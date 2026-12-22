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
 */

import type { EventTemplate, NostrEvent } from '../events'
import type { Position } from '../space'
import { sealLive, type SessionSign } from './envelope'
import { LiveHost } from './host'
import { LiveInbox, type Heard, type OpenRoom } from './inbox'
import { PER_GIBSON, NEAR, NO_ANSWER_MS, UNSUPPORTED_MS } from './tuning'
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
  /** The identity's own signature: asked once a day at most. */
  sign: (t: EventTemplate) => Promise<NostrEvent>
  verify: (ev: NostrEvent) => boolean
  /** Signs with the session key; nostr-tools' own when left out. */
  signSession?: SessionSign
  /** The identity said no to vouching, or could not be asked. */
  refused?: () => void
  clear?: ClearLine
  /** Nobody whose messages are passed over altogether: someone muted. */
  ignores?: (identity: string) => boolean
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
  /** The rooms wanted, and those subscribed to. */
  private wanted = new Set<string>()
  private subscribed = ''
  private unsubscribe: (() => void) | null = null
  private ready = false
  private subAgainAt = -Infinity
  private subTries = 0
  private lookedAt = -Infinity
  private at: { origin: Position; x: number; y: number; z: number } | null = null
  private now = 0
  private closedUntil = -Infinity
  private supported = false
  private readonly ids = new Set<string>()
  private awake = false
  /** For the DEV handle and tests. */
  readonly counts = { sent: 0, sentBytes: 0, got: 0, refused: 0 }

  constructor(deps: LinkDeps) {
    this.deps = deps
    this.inbox = new LiveInbox({ room: (id) => this.byId.get(id), verify: deps.verify, nowS: deps.nowS })
    this.host = new LiveHost({
      clear: deps.clear,
      random: deps.random,
      voucher: () => this.session?.vouched() ?? null,
      wantVoucher: () => this.wantVoucher(),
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
    if (now < this.closedUntil) { this.host.stop(now); return }
    this.look(now)
    const s = this.session
    if (!speaks || !s || s.off || !this.ready) { this.host.stop(now); return }
    this.host.frame(f, now)
  }

  /** You are not here to see or be seen (the tab is hidden, TV is on): one goodbye, and nothing is listened to. */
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
    this.identity = ''
    this.sleep(now)
  }

  /** Live movement was turned on again by hand: a signer that said no may be asked once more. */
  askAgain(): void { this.session?.askAgain() }

  private become(identity: string): void {
    if (identity === this.identity) return
    if (this.identity) this.leave(this.now)
    this.awake = true
    this.identity = identity
    if (this.opening) return
    this.opening = true
    void LiveSession.open(identity, { store: this.deps.store, sign: this.deps.sign, verify: this.deps.verify, nowS: this.deps.nowS })
      .then((s) => { this.opening = false; if (this.identity === identity) this.session = s; else { const now = this.identity; this.identity = ''; if (now) this.become(now) } }, () => { this.opening = false })
  }

  private wantVoucher(): void {
    const s = this.session
    if (!s || !this.supported) return
    void s.vouch().then((got) => {
      if (s !== this.session) return
      if (got) this.host.vouched(this.now)
      else if (s.off) { this.host.stop(this.now); this.deps.refused?.() }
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
    for (const base of rooms) this.key(base)
    const open = rooms.map((b) => this.keys.get(roomId(b))).filter((k): k is OpenRoom => typeof k === 'object')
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
        if (this.wanted.has(old) || o === 'making') continue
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
    const d = Math.hypot(Number(h.base.x - a.origin.x) + p[1] / PER_GIBSON - a.x, Number(h.base.y - a.origin.y) + p[2] / PER_GIBSON - a.y, Number(h.base.z - a.origin.z) + p[3] / PER_GIBSON - a.z)
    this.host.heard({ session: h.session, identity: h.identity, near: h.identity !== null && d <= NEAR, asks: h.msg.q === 1, leaving: h.msg.x === 1 }, this.now)
    if (h.identity) this.deps.heard(h as Heard & { identity: string }, d, this.now)
  }

  // ---------- Out ----------

  private send(base: Position, text: string): boolean {
    const room = this.keys.get(roomId(base)), s = this.session
    if (!s || !room || typeof room !== 'object') return false
    void this.post(room, text, s)
    return true
  }

  private async post(room: OpenRoom, text: string, s: LiveSession): Promise<void> {
    try {
      const ev = await sealLive(room, text, s.secret, this.deps.nowS(), this.deps.signSession)
      // The identity changed while it was being sealed: it is nobody's to send.
      if (s !== this.session) return
      this.counts.sent++
      this.counts.sentBytes += JSON.stringify(ev).length
      const told = await this.deps.publish(ev)
      if (told === 'ok') {
        const first = !this.supported
        this.supported = true
        // Somebody was heard before the relay's first answer: they are waiting to be told who you are.
        if (first && this.host.heardCount && !s.vouched()) this.wantVoucher()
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
    this.closedUntil = this.now + ms
    this.host.stop(this.now)
    this.hush()
  }
}
