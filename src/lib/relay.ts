/**
 * relay.ts — the relays this client talks to, and how.
 *
 * The set is user-configurable (see the relays store); the canonical relay
 * (useRelays DEFAULT_RELAY) is the default and is always in it. A single pool, created on first use so a
 * page that never goes live never opens a socket, and shared by publishing,
 * lookups and subscriptions so they ride the same connections.
 *
 * Publishing reports a result rather than throwing, because the caller is a
 * queue that needs to know whether to move on or try again, and a relay that
 * is down is a normal condition, not an exception.
 */

import { countAcross, newCountRecord, type CountOutcome } from './countAcross'
import { AbstractSimplePool } from 'nostr-tools/abstract-pool'
import type { AbstractRelay } from 'nostr-tools/abstract-relay'
import { RATE_LIMITED, TOO_BIG, isRateLimited } from './rateLimit'
import { deferCheck, verifyOnce, verifyUnlessDeferred } from './verifiedSigs'
import { answerChecks, type KeepOptions } from './sigCheck'
import type { Filter } from 'nostr-tools/filter'
import type { EventTemplate, VerifiedEvent } from 'nostr-tools/core'
import type { NostrEvent } from './events'
import { currentRelays, DEFAULT_RELAY, PINNED_RELAYS, READ_FALLBACK_RELAY, isReadFallbackRelay, isRetiredRelay, readRelays } from '../store/useRelays'
import { LiveRegistry, type Handlers, type Transport } from './liveSub'
import { signerHeld } from './authOpen'
import { AUTH_SIGNER_REFUSED, AUTH_STALLED, classifyClose, isRefusal, mergeAnswers, type RelayAnswer } from './relayOutcome'
import { normalizeURL } from 'nostr-tools/utils'
import { useCyberspace } from '../store/useCyberspace'
import { askAgain, onSignerAnswered, SignerTimeout } from './signWithin'
import { countingTasks, relayFrameLabel, timeRestOfTask } from './taskStats'
import { activeRelay, boundSent, noteSpeakeasyAuthRefused, noteSpeakeasyRefusal, noteSpeakeasyUnreachable, onSpeakeasySwitch, routeRead, routeReadOne, routeWrite, withoutSpeakeasies, type ReadAsk } from './speakeasyRoute'
import type { ActiveSpeakeasy } from '../store/speakeasyMode'

/** The canonical relay, always present: useRelays DEFAULT_RELAY itself, re-exported so the network code and the panels can name it. */
export const CYBERSPACE_RELAY = DEFAULT_RELAY

/** How long a publish or a one-shot query waits before giving up. */
const MAX_WAIT_MS = 8000

/**
 * How long a connection to a player's relay may take when its caller names no
 * time of its own. nostr-tools sets no timer on a connect without a timeout,
 * and every caller on a socket shares the first caller's connect, so one untimed
 * connect to a relay that accepts and never answers took the time limit from
 * all of them: a publish or a read then waited as long as the socket did. The
 * canonical relay gets MAX_WAIT_MS, because it has taken 4.6 s to connect.
 */
const CONNECT_MS = 5000
/** How many full timeouts in a row, with no answer between them, make a relay hung. */
const HUNG_AFTER = 2
/** How long a hung relay is left alone by the paths that skip it. */
const HUNG_MS = 5 * 60_000
const HUNG_REASON = 'relay hung, left alone for now'
/** Relays that hung (normalized URL to when they may be asked again). */
const hungUntil = new Map<string, number>()
/** Full timeouts in a row, per relay. */
const timeoutsInARow = new Map<string, number>()
/** How long a general relay that refused a connection is left alone. */
const DEAD_MS = 5 * 60_000
/** Relays that refused a connection (to when they may be dialled again): never the canonical relay (noteRefused). */
const deadUntil = new Map<string, number>()

/**
 * A relay refused a connection: left alone for DEAD_MS by the reads that skip
 * such relays (reachable, askRelay `skipDead`). Never the canonical relay, as
 * noteTimeout never marks it hung: it is where everyone meets, and the only
 * relay TERRAIN reads blocks from. One missed connect there (a phone waking,
 * a network handoff) left every read of it failing without a dial for 5
 * minutes, and DEVELOP, which waits on that read (store/terrainShare.ts
 * chunkRead), never showed until a reload (the owner, 2026-12-06).
 */
function noteRefused(url: string, now: number): void {
  if (normalizeURL(url) === normalizeURL(CYBERSPACE_RELAY)) return
  deadUntil.set(url, now + DEAD_MS)
}
/** When each relay's last full timeout was counted. */
const lastTimeoutAt = new Map<string, number>()

/** A full wait ran out. One says little, since a slow relay misses an OK now and then; two in a row is a relay that hung. */
function noteTimeout(url: string): void {
  const norm = normalizeURL(url)
  // Never the canonical relay: it is where everyone meets, so it is always asked.
  if (norm === normalizeURL(CYBERSPACE_RELAY)) return
  // Callers sharing one connect or one AUTH all hear the same rejection: that is one wait.
  const now = Date.now()
  if (now - (lastTimeoutAt.get(norm) ?? -Infinity) < 1000) return
  lastTimeoutAt.set(norm, now)
  const count = (timeoutsInARow.get(norm) ?? 0) + 1
  timeoutsInARow.set(norm, count)
  if (count >= HUNG_AFTER) hungUntil.set(norm, now + HUNG_MS)
}

/** The relay answered: it is not hung, whatever it did before. */
function noteAnswered(url: string): void {
  const norm = normalizeURL(url)
  timeoutsInARow.delete(norm)
  hungUntil.delete(norm)
}

/** What timed out may have been this device, not the relay. */
function forgetHung(): void {
  hungUntil.clear()
  timeoutsInARow.clear()
  lastTimeoutAt.clear()
  // A refused connection too: the device may have been offline or asleep, not the relay down.
  deadUntil.clear()
}

function isHung(url: string): boolean {
  try { return (hungUntil.get(normalizeURL(url)) ?? 0) > Date.now() } catch { return false }
}

/**
 * These relays, without the hung ones: for publishing and for reads that can do
 * without a relay. Never for reading a chain. A relay that hung can come back
 * holding another device's newer move, and a head confirmed without it signs a
 * fork, so chain reads ask it anyway (evenHung, and queryEachSettled) and a hung
 * holder costs a move at most HEAD_CONFIRM_MS (arkinox's ruling of 2026-10-08).
 */
function skipHung(urls: string[]): string[] {
  return urls.filter((url) => !isHung(url))
}

const pingsCounted = new WeakSet<object>()

/** A relay frame's type and, where it has one, its subscription id. */
const FRAME_HEAD = /^\["(\w+)",\s*"([^"]*)"/

/**
 * Per socket, the reads the relay itself has finished (sent their EOSE or
 * CLOSED), by subscription id. Not nostr-tools' own `eosed`: it calls a read
 * finished after 4.4 s (baseEoseTimeout) whether the relay said so or not,
 * which is exactly the read still arriving on a busy socket.
 */
const finishedReads = new WeakMap<object, Set<string>>()

/** Keep `ws`'s finishedReads: a REQ (re)opens its id, an EOSE or CLOSED finishes it, a CLOSE forgets it. */
function trackReads(ws: WebSocket | undefined): void {
  if (!ws || finishedReads.has(ws) || typeof ws.addEventListener !== 'function') return
  const done = new Set<string>()
  finishedReads.set(ws, done)
  const send = ws.send.bind(ws)
  ws.send = (data) => {
    const m = typeof data === 'string' ? FRAME_HEAD.exec(data) : null
    if (m && (m[1] === 'REQ' || m[1] === 'CLOSE')) done.delete(m[2])
    send(data)
  }
  ws.addEventListener('message', (ev) => {
    const m = typeof ev?.data === 'string' ? FRAME_HEAD.exec(ev.data) : null
    if (m && (m[1] === 'EOSE' || m[1] === 'CLOSED')) done.add(m[2])
  })
}

/**
 * Whether this frame shows the socket's reads moving: an answer (EOSE,
 * CLOSED, OK, COUNT) or an event for a read the relay has not finished. A live
 * event on a finished read says nothing of the reads queued behind it: a
 * socket whose reads are stuck while live moves still arrive is not busy, it
 * is stuck. A socket not tracked (trackReads) counts every event, as before.
 */
function movesReads(data: unknown, ws: object): boolean {
  if (typeof data !== 'string') return false
  const m = FRAME_HEAD.exec(data)
  if (!m) return false
  if (m[1] === 'EVENT') return !finishedReads.get(ws)?.has(m[2])
  return m[1] === 'EOSE' || m[1] === 'CLOSED' || m[1] === 'OK' || m[1] === 'COUNT'
}

const pingsPatient = new WeakSet<object>()

/**
 * nostr-tools' keep-alive (2.24.1, pingpong) sends a dummy REQ every 29 s and
 * closes the socket when no EOSE comes back within 20 s. A relay answers one
 * socket's REQs in order, so the ping waits behind every page already asked
 * for: a friend's chain is pages of 500 moves, about 4 MB each, and on a slow
 * home link the ping's EOSE came after the 20 s while the pages were still
 * arriving. The socket was closed mid-read, the reads began again on a new
 * one, and the next ping closed that too (the owner, 2026-12-09: "after my
 * chain settles, i cant spectate my friend and get his latest events").
 * Closed now only when nothing came back while the ping waited that shows
 * the reads moving (movesReads): busy is not dead. A half-open socket sends
 * nothing, and a stuck one only live events, so both are still closed.
 */
function patientPings(relay: AbstractRelay): void {
  if (pingsPatient.has(relay)) return
  const r = relay as unknown as {
    pingpong?: () => Promise<void>
    pingTimeout: number
    ws?: WebSocket
    waitForDummyReq: () => Promise<boolean>
  }
  if (typeof r.pingpong !== 'function' || typeof r.waitForDummyReq !== 'function') return
  pingsPatient.add(relay)
  const own = r.pingpong.bind(relay)
  r.pingpong = async () => {
    const ws = r.ws
    // A socket with a real ping (Node's ws) is answered by the socket itself, never behind the relay's pages;
    // one that cannot be listened to is pinged as nostr-tools always did.
    if (ws && ('ping' in ws || typeof ws.addEventListener !== 'function')) return own()
    if (!ws || ws.readyState !== 1) return
    let heard = false
    const hear = (ev: MessageEvent): void => { if (movesReads(ev?.data, ws)) heard = true }
    ws.addEventListener('message', hear)
    let timer: ReturnType<typeof setTimeout> | undefined
    try {
      // Never rejects: the timer always settles it.
      const answered = await Promise.any([
        r.waitForDummyReq(),
        new Promise<boolean>((res) => { timer = setTimeout(() => res(false), r.pingTimeout) }),
      ])
      if (!answered && !heard && r.ws === ws && ws.readyState === 1) ws.close()
    } finally {
      clearTimeout(timer)
      ws.removeEventListener('message', hear)
    }
  }
}

/**
 * nostr-tools (2.24.1) does not count its keep-alive ping's subscription as
 * an ongoing operation when it opens, but takes one away when it closes. So
 * every ping, each 29 s, took the count of a real subscription, and once the
 * count reached zero the pool closed the socket as idle 20 s later, with live
 * subscriptions on it. On the canonical relay every new socket is a new
 * NIP-42 AUTH, one more request to a bunker; on a bunker's relay the
 * subscription its answers arrive on was gone, so an answer slower than about
 * 50 s was lost (found reproducing the HIDDEN BAGS report, 2026-11-04).
 * Counting the ping as it opens balances its close.
 *
 * And a ping the relay CLOSEd (auth-required, on a socket not signed in yet)
 * was closed a second time by its own EOSE timer 21 s later, since
 * nostr-tools' close does not clear it: one more off the count each ping,
 * until a late sign-in left the socket at zero with live subscriptions on it
 * and the pool closed it as idle (review of #600, round 2). Its close now
 * clears that timer.
 *
 * Whatever the count says, a socket with subscriptions open, or held for an
 * AUTH (holdOpen), is not idle, and the count never goes below zero.
 */
function countPings(relay: AbstractRelay): void {
  if (pingsCounted.has(relay)) return
  pingsCounted.add(relay)
  const r = relay as unknown as {
    subscribe: AbstractRelay['subscribe']
    ongoingOperations: number
    openSubs: Map<string, unknown>
    scheduleIdleClose: () => void
    clearIdleTimeout: () => void
    idleSince?: number
    idleTimeout: number
    idleTimeoutHandle?: ReturnType<typeof setTimeout>
    close: () => void
    publish: AbstractRelay['publish']
    countWithHLL: (...args: unknown[]) => Promise<unknown>
    readonly connected: boolean
  }
  /**
   * When the socket went idle before the ping in flight now, if it had: the
   * ping's close times the idle close from then, not from itself. Restarted
   * by every ping, a socket kept open past the pings' 29 s (SIGNED_IN_IDLE_MS)
   * was never closed as idle at all (review of the AUTH churn fix).
   */
  let idleBeforePing: number | undefined
  let pingClosing = false
  const subscribe = r.subscribe.bind(relay)
  r.subscribe = (filters, params) => {
    // Real work while a ping is out: the idle time starts again once it is done.
    if (params.label !== '<forced-ping>') { idleBeforePing = undefined; return subscribe(filters, params) }
    idleBeforePing = r.ongoingOperations === 0 ? r.idleSince : undefined
    r.ongoingOperations++
    const sub = subscribe(filters, {
      ...params,
      onclose: (reason: string) => {
        clearTimeout((sub as unknown as OpenSub).eoseTimeoutHandle)
        params.onclose?.(reason)
      },
    })
    const close = sub.close.bind(sub)
    sub.close = (reason?: string) => {
      pingClosing = true
      try { close(reason) } finally { pingClosing = false }
    }
    return sub
  }
  // A publish or a count while a ping is out is real work too: the idle time
  // starts again once it is done, never from before the ping (a socket closed
  // under a publish's OK; second review of the AUTH churn fix).
  const publish = r.publish.bind(relay)
  r.publish = (event) => { idleBeforePing = undefined; return publish(event) }
  if (typeof r.countWithHLL === 'function') {
    const countWithHLL = r.countWithHLL.bind(relay)
    r.countWithHLL = (...args) => { idleBeforePing = undefined; return countWithHLL(...args) }
  }
  let ops = Math.max(0, r.ongoingOperations)
  Object.defineProperty(relay, 'ongoingOperations', { configurable: true, enumerable: true, get: () => ops, set: (v: number) => { ops = Math.max(0, v) } })
  const scheduleIdleClose = r.scheduleIdleClose.bind(relay)
  r.scheduleIdleClose = () => {
    // Each subscription's close, and each hold's release, schedules it again.
    if (r.openSubs.size > 0 || (holds.get(relay) ?? 0) > 0) { r.clearIdleTimeout(); return }
    // Never on a socket already closed: its subscriptions, closed with it,
    // each schedule one, and its close when it fired took the newer socket to
    // the same relay out of the pool by URL, so the next read dialled a third
    // (and signed in again where the relay gates).
    if (r.connected === false) { r.clearIdleTimeout(); return }
    const since = pingClosing ? idleBeforePing : undefined
    if (since === undefined || r.idleTimeout <= 0) { scheduleIdleClose(); return }
    // A ping ending: the socket has been idle since before it.
    r.idleSince = since
    r.clearIdleTimeout()
    r.idleTimeoutHandle = setTimeout(() => {
      if (r.ongoingOperations === 0 && r.idleSince) r.close()
    }, Math.max(0, since + r.idleTimeout - Date.now()))
  }
}

const sendGuarded = new WeakSet<object>()

/**
 * nostr-tools (2.24.1) sends each frame once the connection promise settles,
 * on whatever socket is there by then. Closing a relay with subscriptions on
 * it (a bunker's relays dropped mid-sign, the canonical relay replaced)
 * queues their CLOSE frames first and closes the socket after, so each was
 * written to a socket already closing: "WebSocket is already in CLOSING or
 * CLOSED state", thrown where nobody catches it (the real-bunker run,
 * 2026-11-04). The same send, with that write caught: the frame was for a
 * socket that is gone, and whatever waited on its answer has its own end.
 */
function guardSend(relay: AbstractRelay): void {
  if (sendGuarded.has(relay)) return
  sendGuarded.add(relay)
  const r = relay as unknown as { send: (message: string) => Promise<void>; connectionPromise?: Promise<void>; ws?: WebSocket }
  const send = r.send.bind(relay)
  // Not async: its own promise would carry the refusal on, unhandled.
  r.send = (message) => {
    // No connection at all: nostr-tools' own refusal (SendingOnClosedConnection),
    // as before, to a caller that awaits it (publish, count). An AUTH signed
    // after its socket closed, a REQ or a CLOSE does not await it: marked
    // handled, so it is not an unhandled rejection (review of #603).
    if (!r.connectionPromise) {
      const refused = send(message)
      refused.catch(() => { /* said to whoever awaits it */ })
      return refused
    }
    r.connectionPromise.then(() => {
      try { r.ws?.send(message) } catch { /* the socket closed meanwhile */ }
    }, () => { /* the connect failed: said to whoever awaited it */ })
    return Promise.resolve()
  }
}

const forgetGuarded = new WeakSet<object>()

/**
 * nostr-tools forgets a relay in the pool by its URL when it closes
 * (relay.onclose), whichever socket is filed there by then. A socket that
 * closed late, after a newer one to the same relay had taken its place (an
 * idle close timer left on it, a close after dropRelays), took the newer one
 * out of the pool: its live subscriptions were orphaned, and the next read
 * dialled another socket, one more AUTH where the relay gates (second review
 * of the AUTH churn fix). Each socket forgets only itself.
 */
function guardForget(relays: Map<string, AbstractRelay> | undefined, url: string, relay: AbstractRelay): void {
  if (!relays || forgetGuarded.has(relay)) return
  forgetGuarded.add(relay)
  const r = relay as unknown as { onclose: (() => void) | null }
  const forget = r.onclose
  r.onclose = () => { if (relays.get(url) === relay) forget?.() }
}

/** AUTHs holding each socket open (holdOpen), apart from nostr-tools' own count. */
const holds = new WeakMap<object, number>()

/** Every connection comes through ensureRelay, publishing and live subscriptions included. */
class Pool extends AbstractSimplePool {
  /**
   * Whether a full connect timeout marks the relay hung (noteTimeout), which
   * the app's publishes and reads then skip for a while. Off for the signer's
   * pool: a signer relay slow to connect says nothing about the app's use of
   * the same relay.
   */
  tracksHung = true

  override async ensureRelay(...[url, params]: Parameters<AbstractSimplePool['ensureRelay']>): ReturnType<AbstractSimplePool['ensureRelay']> {
    if (isRetiredRelay(url)) throw new Error('retired relay, not dialed')
    const norm = normalizeURL(url)
    const started = Date.now()
    const pending = super.ensureRelay(url, { ...params, connectionTimeout: params?.connectionTimeout ?? (norm === normalizeURL(CYBERSPACE_RELAY) ? MAX_WAIT_MS : CONNECT_MS) })
    // Registered before the connect's first await, and gone from the pool by the time it fails.
    const relay = this.relays?.get(norm)
    if (relay) { countPings(relay); patientPings(relay); guardAuth(relay); guardSend(relay); guardForget(this.relays, norm, relay); if (this.tracksHung) hearAuthDemands(norm, relay) }
    try {
      const ready = await pending
      trackReads((ready as unknown as { ws?: WebSocket }).ws)
      // The app's own pool only: the signer's pool (getSignerPool) has sockets
      // to the same URLs, and their frames say nothing of the app's socket.
      if (this.tracksHung) stampFrames(norm, ready)
      return ready
    } catch (err) {
      if (/timed out/.test(String(err))) {
        // nostr-tools detaches its handlers from a socket that timed out and never closes it.
        try { (relay as unknown as { ws?: WebSocket } | undefined)?.ws?.close() } catch { /* already gone */ }
        // Only a full wait counts: a caller's short question may run out on a healthy relay.
        if (this.tracksHung && Date.now() - started >= CONNECT_MS) noteTimeout(url)
      }
      throw err
    }
  }
}

let pool: AbstractSimplePool | null = null

/**
 * When each relay's socket last sent anything, by normalized URL: the
 * liveness the head check reads (lib/ownWatch.ts). A socket that has gone
 * quiet (a phone's half-open connection, a stalled relay) sends nothing, and
 * a relay whose last frame is old is not trusted to have told us everything.
 */
const lastFrame = new Map<string, number>()
/** The socket each relay's stamp belongs to: an old socket's late close does not wipe a new one's. */
const framedSocket = new Map<string, WebSocket>()
/** Sockets already wrapped: never twice, whatever the map says. */
const wrapped = new WeakSet<object>()
/** When each relay's socket last sent a frame showing its reads moving (movesReads), by normalized URL: the probe's "busy, not dead". */
const lastMoved = new Map<string, number>()

function stampFrames(url: string, relay: unknown): void {
  const ws = (relay as { ws?: WebSocket } | undefined)?.ws
  if (!ws || wrapped.has(ws) || typeof ws.addEventListener !== 'function') return
  wrapped.add(ws)
  framedSocket.set(url, ws)
  lastFrame.set(url, Date.now())
  unanswered.delete(url)
  // A REQ, an EVENT or an AUTH is owed a frame back (EOSE, OK). The first one
  // sent since the last frame is when the socket started owing one: a socket
  // that stalled with nothing coming back is seen as soon as it is asked
  // something, not only once LIVE_MS has passed in silence.
  const send = ws.send.bind(ws)
  ws.send = (data) => {
    if (framedSocket.get(url) === ws && typeof data === 'string' && /^\["(REQ|EVENT|AUTH)"/.test(data) && !unanswered.has(url)) unanswered.set(url, Date.now())
    send(data)
  }
  lastMoved.delete(url)
  ws.addEventListener('message', (ev) => {
    if (framedSocket.get(url) !== ws) return
    lastFrame.set(url, Date.now())
    unanswered.delete(url)
    if (movesReads(ev?.data, ws)) lastMoved.set(url, Date.now())
  })
  ws.addEventListener('close', () => { if (framedSocket.get(url) === ws) { framedSocket.delete(url); lastFrame.delete(url); lastMoved.delete(url); unanswered.delete(url) } })
}

/** Since when each relay's socket has owed a frame back with none received, by normalized URL. */
const unanswered = new Map<string, number>()

/** Milliseconds this relay's socket has owed an answer (a REQ, an EVENT or an AUTH sent, no frame since), or 0. */
export function unansweredFor(url: string): number {
  const at = unanswered.get(normalizeURL(url))
  return at === undefined ? 0 : Date.now() - at
}

/** Milliseconds since this relay's socket last sent anything, or Infinity when no open socket has. */
export function frameAge(url: string): number {
  const at = lastFrame.get(normalizeURL(url))
  return at === undefined ? Infinity : Date.now() - at
}

/**
 * Sign a relay's NIP-42 challenge with this identity's key, so a relay that
 * auth-gates can be told who we are. Needed to publish NIP-70 protected events
 * (our hidden content carries the `-` tag): only the authenticated author may
 * write them.
 */
/**
 * Relays whose NIP-42 AUTH is waiting on the signer right now (normalized
 * URL to how many are). A remote signer can take seconds over that, and a
 * socket dropped meanwhile throws the AUTH away: the next socket brings a
 * new challenge and a second prompt (verification of #236, finding 4).
 */
const authSigning = new Map<string, number>()

/** Whether an AUTH for this relay is waiting on the signer. */
export function authPending(url: string): boolean {
  return authSigning.has(normalizeURL(url))
}

/**
 * Waiters on an AUTH being signed, by socket: told when its signature
 * fails. nostr-tools logs a failed signature and never settles the AUTH's
 * promise, which it keeps for the socket's life, so without this every read
 * waiting on it waited for good, and every later AUTH on that socket was the
 * same dead promise (verification of the HIDDEN BAGS report, 2026-11-04).
 * By socket, not by relay: an old socket's failed signature says nothing of
 * the AUTH a newer socket to the same relay is waiting on (review of #600).
 */
const signFailed = new WeakMap<object, Set<(err: unknown) => void>>()

/** What signFailed files a socket's waiters under: its WebSocket, which each connect replaces. */
function socketKey(relay: { ws?: unknown } | undefined): object | undefined {
  const ws = relay?.ws
  return typeof ws === 'object' && ws !== null ? ws : (relay as object | undefined)
}
/** The challenge whose AUTH failed, per socket (unsigned, refused, or no OK): its promise is dead and is not waited on again. */
const deadAuth = new WeakMap<object, Promise<unknown>>()

/**
 * Whether this socket's AUTH is dead: nostr-tools keeps one AUTH promise per
 * socket (not per challenge: a REQ before AUTH brings a fresh challenge, and
 * the promise stays), and this one's signature failed or the relay said no.
 */
function isDead(relay: AuthRelay): boolean {
  return relay.authPromise !== undefined && deadAuth.get(relay) === relay.authPromise
}

function markDead(relay: AuthRelay): void {
  if (relay.authPromise) deadAuth.set(relay, relay.authPromise)
}
/**
 * Why each relay's last AUTH failed (normalized URL), and whether the signer
 * was the cause (it refused, or did not answer). Gone once one succeeds.
 */
const authFailed = new Map<string, { reason: string; bySigner: 'timeout' | 'refused' | null }>()
/** AUTHs signing now, by relay: a late signature for that socket settles it. */
const inflight = new Map<string, (ev: NostrEvent) => void>()

/**
 * Whether the signer is what this relay's AUTH waits on: it is signing now,
 * or its last signature ran out of time or was refused. Such a relay was not
 * read signed in, so its silence or its empty answer says nothing about what
 * it holds (review of #570).
 */
function signerHolds(url: string): boolean {
  const key = normalizeURL(url)
  return authSigning.has(key) || !!authFailed.get(key)?.bySigner
}

/** Whether the relay itself turned this socket's AUTH down (or never said OK): the signer was not the cause. */
function relayTurnedDown(relay: AuthRelay, url: string): boolean {
  return isDead(relay) && !authSigning.has(normalizeURL(url)) && !authFailed.get(normalizeURL(url))?.bySigner
}

/** Keep authOpen.ts's list, which the store reads, in step with signerHolds. */
function syncHeld(url: string): void {
  const key = normalizeURL(url)
  if (signerHolds(key)) signerHeld.add(key)
  else signerHeld.delete(key)
}

/** The challenge each relay's socket was last signed in with (normalized URL). */
const authedFor = new Map<string, string>()
/**
 * Who each relay's socket is signed in as (normalized URL). A socket signed
 * in as one key stays signed in as it: a switch of identity signs in again
 * on a new socket (reauthAs), so the relay never takes this page for a key
 * that is not the identity on screen (the real-bunker run, 2026-11-04).
 */
const authedAs = new Map<string, string>()
/** Which key signed the AUTH sent on each WebSocket. */
const signedBy = new WeakMap<object, string>()

/**
 * Relays that have told this visit "auth-required:" (a CLOSED or an OK
 * false), by normalized URL: they gate something this client does there.
 *
 * Every relay ONOSENDAI talks to sends a NIP-42 challenge the moment a
 * socket opens, and this client used to sign each one as it came. Most do
 * not need it: the canonical relay serves reads to anyone and asks for AUTH
 * only for a NIP-70 event or a gift wrap, and so do most relays in a player's
 * relay list. The notifications poll, once a minute, opened a fresh socket to
 * each of the player's read relays (the last one had closed as idle 20 s
 * after the poll before it), each challenged, and each challenge was one
 * more request to a remote signer: the owner's Amber was asked for a
 * "client authentication" about once a minute (the owner, 2026-11-22). A
 * challenge is now signed only at a relay that gates (relayGates), or for a
 * write that needs it (a protected event); anywhere else, only when the
 * relay answers "auth-required:", which every read and write here handles by
 * signing in and asking once more.
 */
const gatesSeen = new Set<string>()

/** A speakeasy: the canonical relay's host with a path (lib/speakeasy.ts), which serves nobody it has not placed. */
function isSpeakeasyPath(url: string): boolean {
  try {
    const u = new URL(url)
    return u.host === new URL(CYBERSPACE_RELAY).host && u.pathname.replace(/\/+$/, '') !== ''
  } catch {
    return false
  }
}

/**
 * Whether this relay is known to need this page signed in for what it does
 * there: the old relay (it gates every read), a speakeasy, or a relay that
 * said "auth-required:" this visit. Only these have their challenge signed
 * up front, without waiting to be refused.
 */
function relayGates(url: string): boolean {
  let key: string
  try { key = normalizeURL(url) } catch { return false }
  return gatesSeen.has(key) || isReadFallbackRelay(key) || isSpeakeasyPath(key)
}

/**
 * Count this relay as gating (relayGates) without waiting for it to say so:
 * for a relay that answers a reader it does not know with an empty EOSE
 * rather than "auth-required:" (the tests' fake relays model one), which no
 * read here could tell from a relay with nothing.
 */
export function noteRelayGates(url: string): void {
  gatesSeen.add(normalizeURL(url))
}

/** Forget every relay that said "auth-required:" this visit (tests, between cases). */
export function forgetRelayGates(): void {
  gatesSeen.clear()
}

/** A relay frame refusing for want of AUTH: ["CLOSED", id, "auth-required: ..."] or ["OK", id, false, "auth-required: ..."]. */
const AUTH_REQUIRED_FRAME = /^\["(?:CLOSED|OK)",\s*"[^"]*",\s*(?:false,\s*)?"auth-required:/

const demandsHeard = new WeakSet<object>()

/**
 * The frame nostr-tools is handling right now, set around its handler
 * (hearAuthDemands): what a question that keeps its frames unparsed
 * (AskOptions `frames`) takes in alreadyHaveEvent, which nostr-tools calls in
 * the same stack, before it parses (chainSigsOffThread.test.ts pins that).
 * Null between frames, and on a socket not wrapped here.
 */
let frameInHand: string | null = null

/**
 * Note every "auth-required:" this relay's socket sends, before nostr-tools
 * handles it, so the relay counts as gating (relayGates) from then on: its
 * next socket signs its challenge as it comes, and saves the refusal.
 */
function hearAuthDemands(url: string, relay: AbstractRelay): void {
  const ws = (relay as unknown as { ws?: { onmessage: ((ev: MessageEvent) => void) | null } }).ws
  if (!ws || typeof ws !== 'object' || demandsHeard.has(ws)) return
  demandsHeard.add(ws)
  const handle = ws.onmessage
  if (typeof handle !== 'function') return
  const subs = (relay as unknown as { openSubs?: Map<string, { filters?: unknown }> }).openSubs
  ws.onmessage = (ev: MessageEvent) => {
    // For the diagnostics (lib/taskStats.ts): which subscription this frame answers, read before nostr-tools
    // handles it (an EOSE or CLOSED takes the subscription away). One frame is handled per task.
    // A label that cannot be made is never a frame lost.
    if (countingTasks()) { try { timeRestOfTask(relayFrameLabel(ev?.data, subs)) } catch { /* unlabelled */ } }
    if (typeof ev?.data === 'string' && AUTH_REQUIRED_FRAME.test(ev.data)) gatesSeen.add(url)
    frameInHand = typeof ev?.data === 'string' ? ev.data : null
    try { handle.call(ws, ev) } finally { frameInHand = null }
  }
}

/**
 * How long a socket this page signed in on may sit idle before the pool
 * closes it: longer than the pool's 20 s, so a read that comes back every
 * minute or so (the notifications poll, at a relay that gates reads) finds it
 * still signed in, rather than a new socket and a new AUTH each time.
 */
export const SIGNED_IN_IDLE_MS = 5 * 60_000

/** Give this socket the signed-in idle time (nostr-tools reads its own idleTimeout each time it schedules the idle close). */
function keepSignedIn(socket: unknown): void {
  const r = socket as { idleTimeout?: number } | undefined
  if (r && typeof r.idleTimeout === 'number' && r.idleTimeout < SIGNED_IN_IDLE_MS) r.idleTimeout = SIGNED_IN_IDLE_MS
}

/** The identity on screen, or null where the store is not there (tests of this file alone). */
function identityNow(): string | null {
  try { return useCyberspace.getState().identity?.pubkey ?? null } catch { return null }
}

/**
 * Relays whose sockets were dropped on purpose (dropRelays: a move's second
 * look at its head, a real absence, a switch of identity): the new socket's
 * AUTH may ask the signer once, as it always did. Consumed by that ask.
 */
const mayAskFresh = new Set<string>()

/**
 * Whether a new AUTH at this relay must not ask the signer by itself: its
 * last AUTH failed because of the signer (refused, or ran out of time), and
 * nothing since dropped its socket on purpose. A socket the pool closed as
 * idle, or the relay closed, came back with a new challenge, and its AUTH
 * asked again: a prompt nobody asked for (#600's rule: a DENY stands until
 * the person acts). retryFailedAuth's deliberate asks are not held back.
 */
function heldBack(url: string): boolean {
  const key = normalizeURL(url)
  return !!authFailed.get(key)?.bySigner && !mayAskFresh.has(key)
}
/** Relays that sent no challenge in time on their first socket: not waited for again. */
const noChallenge = new Set<string>()

/**
 * Keep a socket open while its AUTH is signed. Every REQ on it was closed
 * with auth-required, so nothing is in flight, and the pool closes a socket
 * idle for 20 s: a bunker slower than that signed an AUTH there was then no
 * socket to send on, and the next socket asked it again. Counted as one of
 * nostr-tools' ongoing operations, so its own idle close picks up after.
 */
function holdOpen(relay: AuthRelay | undefined): () => void {
  const r = relay as unknown as { ongoingOperations?: number; idleSince?: number; clearIdleTimeout?: () => void; scheduleIdleClose?: () => void } | undefined
  if (!r || typeof r.ongoingOperations !== 'number') return () => {}
  r.ongoingOperations++
  holds.set(r, (holds.get(r) ?? 0) + 1)
  r.clearIdleTimeout?.()
  let held = true
  return () => {
    if (!held) return
    held = false
    const left = (holds.get(r) ?? 1) - 1
    if (left > 0) holds.set(r, left)
    else holds.delete(r)
    r.ongoingOperations = Math.max(0, (r.ongoingOperations ?? 1) - 1)
    if (r.ongoingOperations === 0) { r.idleSince = Date.now(); r.scheduleIdleClose?.() }
  }
}

/** How long a socket is kept open after its AUTH gave up on the signer, for a late answer to sign in with. */
const LATE_AUTH_HOLD_MS = 5 * 60_000

/** The pool's socket to this relay (normalized URL), if it has one. */
function socketOf(url: string): AuthRelay | undefined {
  return (pool as unknown as { relays?: Map<string, AuthRelay> } | null)?.relays?.get(url)
}

const tagOf = (template: EventTemplate, name: string): string | undefined => template.tags.find((t) => t[0] === name)?.[1]

/**
 * Every NIP-42 AUTH this client sends is signed here, so authPending knows
 * what is in flight. A remote signer's answer that comes after the store's
 * time limit is still taken (the owner's rule for handshakes, 2026-11-01:
 * the limit is on each wait, not on the signer): sooner, if this AUTH is
 * still waiting, or else by signing in with it then (signInLate).
 */
function authSign(template: EventTemplate): Promise<VerifiedEvent> {
  const relayTag = tagOf(template, 'relay')
  const key = relayTag ? normalizeURL(relayTag) : null
  if (key) { mayAskFresh.delete(key); authSigning.set(key, (authSigning.get(key) ?? 0) + 1); syncHeld(key) }
  const socket = key ? socketOf(key) : undefined
  const release = holdOpen(socket)
  // The socket it is for: a late signature signs in on that one only.
  const ws = socket?.ws
  const k = key ?? ''
  const failKey = socketKey(socket)
  // Who asked: an answer, or a failure, for an identity no longer on screen is not this one's.
  const askedAs = identityNow()
  let settled = false
  const signed = new Promise<VerifiedEvent>((resolve, reject) => {
    const take = (ev: NostrEvent): void => {
      if (settled) return
      settled = true
      // Signed as a key that is no longer the identity on screen (a switch while it signed): never sent.
      const me = identityNow()
      if (me && ev.pubkey !== me) { reject(new StaleIdentity()); return }
      if (ws && typeof ws === 'object') signedBy.set(ws, ev.pubkey)
      // Signed in on: kept open through a short idle spell, so its sign-in is not thrown away (SIGNED_IN_IDLE_MS).
      keepSignedIn(socket)
      resolve(ev as unknown as VerifiedEvent)
    }
    if (key) inflight.set(k, take)
    const late = (ev: NostrEvent): void => {
      if (!settled) { take(ev); return }
      if (key) void signInLate(key, ws, ev).finally(release)
    }
    useCyberspace.getState().signEvent(template, undefined, late).then(
      take,
      (err: unknown) => { if (!settled) { settled = true; reject(err) } },
    )
  })
  let heldForLate = false
  return signed.then((ev) => ev, (err: unknown) => {
    // Out of time, not refused: its answer may still come, and the socket is held for it (signInLate).
    heldForLate = err instanceof SignerTimeout
    // The identity changed while it signed: no failure of the signer on
    // screen, which never refused anything. Recorded as one, the new
    // identity was never signed in until RETRY (review of #603). The socket
    // is replaced instead, and the new one signs in as the identity on screen.
    const me = identityNow()
    if (key && (err instanceof StaleIdentity || (askedAs && me && askedAs !== me))) {
      replaceStale(key, ws)
      for (const fail of [...((failKey && signFailed.get(failKey)) ?? [])]) fail(err)
      throw err
    }
    if (key) {
      const relay = socketOf(key)
      // A socket since replaced has its own AUTH: this one's failure is not the relay's state.
      if (!relay || relay.ws === ws) {
        if (relay) markDead(relay)
        noteAuth(key, false, err, heldForLate ? 'timeout' : 'refused')
      }
      for (const fail of [...((failKey && signFailed.get(failKey)) ?? [])]) fail(err)
    }
    throw err
  }).finally(() => {
    if (key) inflight.delete(k)
    if (heldForLate) setTimeout(release, LATE_AUTH_HOLD_MS)
    else release()
    if (!key) return
    const left = (authSigning.get(key) ?? 1) - 1
    if (left > 0) authSigning.set(key, left)
    else authSigning.delete(key)
    syncHeld(key)
  })
}

/** An AUTH signed, or about to count, as an identity that is no longer the one on screen. */
class StaleIdentity extends Error {
  constructor() {
    super('signed as another identity than this one')
    this.name = 'StaleIdentity'
  }
}

/**
 * This relay's socket `ws` is for an identity no longer on screen: replace
 * it, and reissue the feeds over the new one, whose AUTH asks the signer of
 * the identity now (dropRelays lets it). Never left signed in as the old one.
 */
function replaceStale(url: string, ws: unknown): void {
  const relay = socketOf(url)
  if (relay && relay.ws !== ws) return
  live.resumeAll(() => dropRelays([url]))
}

const authListeners = new Set<(url: string, ok: boolean) => void>()

/**
 * Be told when a relay's NIP-42 AUTH succeeds or fails (normalized URL). A
 * list whose last read the canonical relay refused for want of AUTH reads
 * again once it signs in. Returns the unsubscribe.
 */
export function onAuthChange(fn: (url: string, ok: boolean) => void): () => void {
  authListeners.add(fn)
  return () => { authListeners.delete(fn) }
}

/**
 * Whether this visit's sign-in to a relay failed and stands, at a relay that
 * gates (relayGates), so its reads wait on the sign-in: the signer refused
 * or ran out of time, or the relay turned the AUTH down. RETRY
 * (retryFailedAuth) clears it on success. For the old relay's line
 * (hud/RelayTrouble BackupTrouble) and the own-chain watch's backoff
 * (ownWatch.ts). A relay that serves reads to anyone is not held back by a
 * failed sign-in for a protected event.
 */
export function signInFailed(url: string): boolean {
  let key: string
  try { key = normalizeURL(url) } catch { return false }
  return authFailed.has(key) && relayGates(key)
}

function noteAuth(url: string, ok: boolean, err?: unknown, bySigner: 'timeout' | 'refused' | null = null): void {
  if (ok) { authFailed.delete(url); mayAskFresh.delete(url) }
  else authFailed.set(url, { reason: err instanceof Error ? err.message : String(err ?? 'failed'), bySigner })
  syncHeld(url)
  for (const fn of [...authListeners]) {
    try { fn(url, ok) } catch { /* one listener's failure is not the others' */ }
  }
}

/**
 * Answer this socket's challenge, once. A challenge already answered costs
 * nothing; one whose signature failed is not asked of the signer again
 * unless `retry` (a RETRY, the tab coming back, the signer answering
 * something else), so a read never stacks a second prompt on a signer that
 * is away. Rejects when the signature fails, instead of hanging as
 * nostr-tools' own auth() does.
 */
function authOn(relay: AuthRelay, url: string, retry = false): Promise<void> {
  const key = normalizeURL(url)
  const challenge = relay.challenge
  if (!challenge) return Promise.reject(new Error("can't perform auth, no challenge was received"))
  if (authedFor.get(key) === challenge) return Promise.resolve()
  const failedWhy = (): Error => new Error(`auth failed: ${authFailed.get(key)?.reason ?? 'the signer did not answer'}`)
  if (isDead(relay)) {
    if (!retry) return Promise.reject(failedWhy())
    deadAuth.delete(relay)
    relay.authPromise = undefined
  }
  // A new AUTH that would ask the signer, after it refused or ran out of
  // time here: only a deliberate ask (retry) goes to it.
  if (!retry && !relay.authPromise && heldBack(key)) return Promise.reject(failedWhy())
  return settleAuth(relay, key, challenge, relay.auth(retry ? deliberateAuthSign : authSign))
}

/** How often a wait on an AUTH looks whether its socket is still there. */
const AUTH_SOCKET_CHECK_MS = 500

/**
 * Wait on nostr-tools' AUTH promise `lib`, which settles only when the relay
 * answers: also give up when its signature fails (signFailed) or its socket
 * closes, since the AUTH can then never be sent and nostr-tools never says so.
 */
function settleAuth(relay: AuthRelay, key: string, challenge: string, lib: Promise<unknown>): Promise<void> {
  // The socket this AUTH was sent on: a reconnect replaces it (relay.ws), a fresh challenge on the same socket does not.
  const socket = relay.ws
  return untilSettled(relay, lib).then(() => {
    const as = typeof relay.ws === 'object' && relay.ws !== null ? signedBy.get(relay.ws) : undefined
    // Signed in as the identity before a switch made while the relay's OK
    // was on its way: not counted, and the socket is replaced.
    const me = identityNow()
    if (as && me && as !== me) {
      replaceStale(key, relay.ws)
      throw new StaleIdentity()
    }
    if (as) authedAs.set(key, as)
    // Settled for a socket a reconnect has since replaced: the new socket's
    // own AUTH is what it is signed in with, and is counted where that settles.
    if (socket !== undefined && relay.ws !== socket) return
    // The same socket is signed in, whichever of its challenges this AUTH
    // answered (a relay may send a fresh one when a REQ beats the AUTH, and
    // nostr-tools keeps one AUTH per socket): recorded against the current
    // one and told once, however many waiters share that AUTH.
    const current = relay.challenge ?? challenge
    if (authedFor.get(key) !== current) {
      authedFor.set(key, current)
      noteAuth(key, true)
    }
  }, (err: unknown) => {
    // The relay said no, or never said OK: the signer was not at fault, but
    // the socket is not signed in, and nostr-tools keeps that answer for it.
    if (authedFor.get(key) !== relay.challenge && !isDead(relay) && relay.connected !== false) {
      markDead(relay)
      noteAuth(key, false, err)
      // SPEAKEASY MODE: the active speakeasy's relay itself answered the AUTH
      // no (its OK false, a refusal's "prefix: reason"; not "try again", not a
      // timeout, a closed socket or the signer, which marked the socket dead
      // before this): back to normal cyberspace, quietly (lib/speakeasyRoute.ts).
      const why = err instanceof Error ? err.message : String(err)
      if (isRefusal(why) && !/try again/i.test(why) && !/^auth-required:/i.test(why)) noteSpeakeasyAuthRefused(key)
    }
    throw err
  })
}

/** Longer than any signer is waited for (15 s, a reconnect of up to 60 s, 15 s): an AUTH no answer settles. */
const AUTH_SETTLE_CAP_MS = 120_000

/** `lib`, or a rejection once its signature fails, its socket closes, or AUTH_SETTLE_CAP_MS passes. */
function untilSettled(relay: AuthRelay, lib: Promise<unknown>): Promise<unknown> {
  return new Promise<unknown>((resolve, reject) => {
    const k = socketKey(relay) as object
    const waiters = signFailed.get(k) ?? new Set<(err: unknown) => void>()
    signFailed.set(k, waiters)
    const watch = setInterval(() => { if (relay.connected === false) fail(new Error('relay connection closed')) }, AUTH_SOCKET_CHECK_MS)
    const cap = setTimeout(() => fail(new Error('auth took too long')), AUTH_SETTLE_CAP_MS)
    const done = (): void => {
      clearInterval(watch)
      clearTimeout(cap)
      waiters.delete(fail)
      if (waiters.size === 0 && signFailed.get(k) === waiters) signFailed.delete(k)
    }
    const fail = (err: unknown): void => { done(); reject(err) }
    waiters.add(fail)
    lib.then((v) => { done(); resolve(v) }, fail)
  })
}

/**
 * The signer nostr-tools answers a challenge with on its own, the moment one
 * comes, at a relay that gates (relayGates, getPool). A function of its own,
 * so guardAuth knows that call: nobody awaits it, and nostr-tools rethrows
 * its failure, unhandled.
 */
const autoAuthSign = (template: EventTemplate): Promise<VerifiedEvent> => authSign(template)

/** The signer a deliberate ask answers with (authOn with retry): the one AUTH that goes to a signer that failed here. */
const deliberateAuthSign = (template: EventTemplate): Promise<VerifiedEvent> => authSign(template)

const authGuarded = new WeakSet<object>()

/**
 * nostr-tools' own paths wait on relay.auth() too: a publish answered
 * "auth-required:" and a pool subscription closed so (the live feeds, the
 * probe). On a challenge whose signature failed that was the dead promise,
 * and they waited for good: the move queue behind a protected publish, a
 * feed that never reopened. Guarded, they are refused at once, or when the
 * signature fails or the socket closes, and take their own failure paths.
 */
function guardAuth(relay: AbstractRelay): void {
  if (authGuarded.has(relay)) return
  authGuarded.add(relay)
  const r = relay as unknown as AuthRelay & { url: string }
  const auth = r.auth.bind(relay)
  r.auth = (sign) => {
    const challenge = r.challenge
    if (!challenge) return auth(sign)
    // A new AUTH that would ask a signer that refused or ran out of time
    // here (a new socket's challenge, a feed or a publish told auth-required):
    // not asked by itself. RETRY, a real absence or a new signer asks it.
    const unasked = !r.authPromise && sign !== deliberateAuthSign && (sign === authSign || sign === autoAuthSign) && heldBack(r.url)
    const guarded = isDead(r) || unasked
      ? Promise.reject(new Error('auth-required: the signer did not sign in'))
      : untilSettled(r, auth(sign))
    // Its failure is said by noteAuth; rethrown inside nostr-tools it is only an unhandled error.
    return sign === autoAuthSign ? guarded.catch(() => undefined) : guarded
  }
}

/** A signature that came after its AUTH gave up: sign in with it, if the socket it was for is still open. */
async function signInLate(url: string, ws: unknown, ev: NostrEvent): Promise<void> {
  const relay = socketOf(url)
  if (!relay || relay.ws !== ws || relay.connected === false || !relay.challenge || authedFor.get(url) === relay.challenge) return
  // Signed as an identity no longer on screen: never sent.
  const me = identityNow()
  if (me && ev.pubkey !== me) return
  // A fresh attempt is still asking the signer: this is its answer.
  const waiting = inflight.get(url)
  if (waiting) { waiting(ev); return }
  if (relay.authPromise && !isDead(relay)) return
  deadAuth.delete(relay)
  relay.authPromise = undefined
  if (typeof ws === 'object' && ws !== null) signedBy.set(ws, ev.pubkey)
  // A relay takes an AUTH for any challenge it sent this socket (probed 2026-11-04), so the old one serves.
  await settleAuth(relay, url, relay.challenge, relay.auth(async () => ev as unknown as VerifiedEvent)).catch(() => { /* said by noteAuth */ })
}

/**
 * Sign in again where the last AUTH failed. With `only` (RETRY), there,
 * whatever the cause. Otherwise only at the relays in use, and only where the
 * signer was the cause: after a real absence from the tab (`back`, see
 * watchTabReturn) or a sign-in or change of signer (`signer`), after it ran
 * out of time or refused; on the signer answering something else
 * (`answered`), only after it ran out of time, so a person who refused is not
 * asked again with every move. A relay that turned the AUTH down would turn
 * it down again, and each try is one more request to a bunker. A relay whose
 * socket has gone is dialled again, and its new challenge answered.
 */
export function retryFailedAuth(only?: string, when: 'back' | 'signer' | 'answered' = 'back'): void {
  const inUse = new Set(readRelaySet().map((r) => normalizeURL(r)))
  let asked = false
  for (const [url, why] of [...authFailed]) {
    const wanted = only
      ? normalizeURL(only) === url
      : inUse.has(url) && (why.bySigner === 'timeout' || (why.bySigner === 'refused' && when !== 'answered'))
    if (!wanted) continue
    // Only a deliberate tap (`only`) goes past an AUTH still waiting on the
    // signer: RETRY waited on a request lost in transit for a minute and
    // more, while the person tapped it again and again (the real-bunker run).
    if (!only && authPending(url)) continue
    // Once per tap, before asking: the store gives up a handshake or a
    // channel that never answered, so this request goes out fresh.
    if (only && !asked) { asked = true; askAgain() }
    const relay = socketOf(url)
    // An AUTH still waiting on this socket is joined, not replaced: nostr-tools
    // files an AUTH by its event's id, so two for one signature left one of
    // them, and the reads on it, waiting for good. RETRY's askAgain has
    // already given up the handshake or the sockets it waited on, so it goes
    // out fresh all the same (signers.ts deferredReconnect, the store's onAskAgain).
    if (relay?.connected && relay.challenge) void authOn(relay, url, true).catch(() => { /* said by noteAuth */ })
    else void authRelay(url, true)
  }
}

// Any answer from the signer is the signer being back.
onSignerAnswered(() => { if (authFailed.size > 0) retryFailedAuth(undefined, 'answered') })

let watchingSigner = false

/**
 * A switch of identity: every socket signed in as another key is replaced,
 * and the feeds on it reissued over the new one, which signs in as `pubkey`.
 * A relay signed in as the old key otherwise kept taking this page for it:
 * a login switch never signed in again, so the canonical relay saw only the
 * throwaway key a page starts with (the real-bunker run, 2026-11-04).
 */
function reauthAs(pubkey: string): void {
  const stale = new Set([...authedAs].filter(([, as]) => as !== pubkey).map(([url]) => url))
  // And every socket whose AUTH another key signed, whether or not this
  // file's own sign-in settled on it. authedAs is written only there
  // (settleAuth); nostr-tools answers a gating relay's challenge by itself
  // the moment it comes (automaticallyAuth), and a publish or a feed told auth-required
  // signs in by itself too (onauth). A socket signed in only so, opened by a
  // read that does not sign in first (a count, a feed read, a light publish),
  // stayed signed in as the old key through a switch, and the new identity's
  // reads and writes went over the old one's sign-in, tying the two keys
  // together at the relay (identity-switch audit, 2026-11-19).
  for (const [url, relay] of (pool as unknown as { relays?: Map<string, AuthRelay> } | null)?.relays ?? []) {
    const ws = relay.ws
    const as = typeof ws === 'object' && ws !== null ? signedBy.get(ws) : undefined
    if (as && as !== pubkey) stale.add(url)
  }
  if (stale.size === 0) return
  live.resumeAll(() => dropRelays([...stale]))
}

/**
 * A sign-in or another signer: an AUTH the old one refused or let run out is
 * asked of this one. Tried on each getPool until the store can be subscribed
 * to: a pool asked for while the store module is still loading finds it not
 * there yet.
 */
function watchSigner(): void {
  try {
    useCyberspace.subscribe?.((now, before) => {
      if (now.identity.pubkey !== before.identity.pubkey) reauthAs(now.identity.pubkey)
      if (now.identity.pubkey !== before.identity.pubkey || now.signerKind !== before.signerKind) retryFailedAuth(undefined, 'signer')
    })
    watchingSigner = true
  } catch { /* the store is still loading: the next getPool tries again */ }
}

/** verifyEvent, skipping the Schnorr check for a signature this page already checked (lib/verifiedSigs.ts). */
export const verifyRelayEvent = verifyOnce

export function getPool(): AbstractSimplePool {
  if (!pool) {
    // Signature checks run synchronously per arriving event, on the main
    // thread, inside the pool. For the kind-321 anchor backfill that is a
    // million schnorr verifications sprayed through the session as ~1 ms
    // tasks: precisely the grain that makes an idle page judder (input
    // gestures defer timer work, which is why dragging looked smooth).
    // 321 has no publisher allowlist yet, so the signature proves nothing an
    // attacker could not sign themselves; skip it there, verify everything
    // else as before. (A publisher allowlist for anchors is the follow-up
    // that would make relay-sourced stops authenticated at all.)
    pool = new Pool({
      verifyEvent: (ev) => (ev.kind === 321 ? true : verifyUnlessDeferred(ev)),
      // SimplePool's own default (3e3), restated because the abstract
      // constructor requires the field.
      maxWaitForConnection: 3000,
      // A ping every 29 seconds, and a socket that misses its pong for 20 is
      // declared dead. Without it a socket a NAT or a suspended phone has
      // forgotten stays "open" forever, delivering nothing: the "already in
      // CLOSING or CLOSED state" lines in the console were writes to exactly
      // that. A declared death closes the subscriptions on it, and the live
      // registry below reopens them.
      enablePing: true,
      // Not the pool's own reconnect: it refires REQs the instant the socket
      // opens, before the relay's fresh NIP-42 challenge is answered, and the
      // relay auth-gates reads. The registry authenticates first, then asks.
      enableReconnect: false,
    })
    // Not in SimplePool's constructor options, but the abstract pool honours it,
    // asking on every ensureRelay: a relay's challenge is signed the moment it
    // comes only where the relay gates what this client does (relayGates).
    // Anywhere else it waits for an "auth-required:" (gatesSeen).
    ;(pool as unknown as { automaticallyAuth?: (url: string) => typeof authSign | undefined }).automaticallyAuth = (url) => (relayGates(url) ? autoAuthSign : undefined)
  }
  if (!watchingSigner) watchSigner()
  return pool
}

let signerPool: AbstractSimplePool | null = null

/**
 * The pool a remote signer (NIP-46) talks over: sockets of its own, even to a
 * relay the app also reads and writes. The default signer relay is
 * ONOSENDAI's own, and sharing its socket tied the signer's subscription to
 * everything that drops that socket (a switch of identity, a dead-socket
 * probe, the relay's subscription cap closing the oldest), let the signer's
 * sends skip the pacing (paceSends) and the signer's own socket drops
 * (signers.ts dropSignerSockets) close the app's. Built like the app's pool
 * (pings counted, sends to a closing socket caught), without its AUTH: the
 * signer relays never ask for one.
 */
export function getSignerPool(): AbstractSimplePool {
  if (!signerPool) {
    const p = new Pool({
      verifyEvent: verifyUnlessDeferred,
      maxWaitForConnection: 3000,
      enablePing: true,
      // nostr-tools' BunkerSigner subscribes again on its next request once
      // its subscription has closed; a dropped socket is dialled then.
      enableReconnect: false,
    })
    p.tracksHung = false
    signerPool = p
  }
  return signerPool
}

interface AuthRelay {
  challenge?: string
  /** nostr-tools' AUTH for the current challenge, kept for the socket's life. */
  authPromise?: Promise<unknown>
  /** Whether the socket is open (nostr-tools' AbstractRelay). */
  readonly connected?: boolean
  /** The WebSocket under it, replaced on each connect. */
  readonly ws?: unknown
  auth(sign: typeof authSign): Promise<unknown>
}

/** This socket's challenge, waiting up to `ms` for one to come. */
async function challengeOf(relay: AuthRelay, ms: number): Promise<string | undefined> {
  for (let waited = 0; !relay.challenge && waited < ms; waited += 40) await new Promise((r) => setTimeout(r, 40))
  return relay.challenge
}

/**
 * Make sure the connection is authenticated before a read or write, where
 * that is needed: at a relay that gates what this client does (relayGates),
 * on a deliberate ask (`retry`), or for a write that needs it (`needed`, a
 * protected event). Anywhere else nothing is signed up front: a relay that
 * challenges every socket and serves reads anyway (the canonical relay since
 * 2026-11-05) costs no request to the signer.
 *
 * A relay that gates answers an unauthed REQ by closing it, so there we open
 * the relay, wait for its challenge, and answer it up front. relay.auth caches
 * its own promise per challenge, so calling this before every operation costs
 * nothing once done, and re-auths on its own when a reconnect brings a fresh
 * challenge.
 */
async function authRelay(url: string, retry = false, needed = false): Promise<void> {
  // Not signed in up front where nothing asks for it: the read or write that
  // follows signs in if the relay answers "auth-required:" (gatesSeen).
  const signs = retry || needed || relayGates(url)
  const started = Date.now()
  // A relay that never challenged is not dialled for its AUTH alone: the read
  // or write that follows connects. One open with a challenge since is answered.
  if (noChallenge.has(url)) {
    const open = socketOf(normalizeURL(url))
    if (!open?.connected || !open.challenge) return
  }
  try {
    const relay = (await getPool().ensureRelay(url)) as unknown as AuthRelay
    // Still connected first where nothing is signed: on the relay's own
    // connect time (the canonical relay's MAX_WAIT_MS), which a read's
    // shorter question then shares, and a connect that hangs is counted as
    // it always was (noteTimeout).
    if (!signs) return
    // A relay that never challenged before is not waited for, but one whose
    // challenge came late (a phone's busy first seconds) is still answered:
    // remembered as never challenging, it was never signed in to again, and
    // every read of it came back refused (HIDDEN BAGS, 2026-11-04).
    const challenge = noChallenge.has(url) ? relay.challenge : await challengeOf(relay, 400)
    if (challenge) {
      noChallenge.delete(url)
      await authOn(relay, url, retry)
    } else {
      noChallenge.add(url)
    }
  } catch (err) {
    // Relay down, or does not require auth; or it took the socket and never answered its AUTH.
    // nostr-tools hands back the same rejection at once afterwards, which is not another wait.
    if (/auth timed out/.test(String(err)) && Date.now() - started >= 1000) noteTimeout(url)
  }
}

/** authRelay at each; `needed`: sign in wherever the relay challenges, gating or not (a protected event's publish). */
async function authAll(relays: string[], needed = false): Promise<void> {
  await Promise.allSettled(relays.map((url) => authRelay(url, false, needed)))
}

/**
 * How long a read waits for one relay's sign-in before it asks anyway: a
 * lookup's wait. A read used to sign in at every relay of its set first,
 * on the signer's own allowance (up to a reconnect and two prompts, well
 * over a minute with a phone signer asleep), and only then ask any of them:
 * MY AGENTS sat empty for minutes (the owner, 2026-11-24). Past this the
 * question goes out; a relay that gates answers it with "auth-required:" or
 * an empty EOSE, which the read meets by signing in and asking once more
 * inside its own time (askOne), and reports as the signer holding it up,
 * never as the relay having nothing. The sign-in itself carries on, so the
 * next read finds the socket signed in.
 */
export const SIGN_IN_WAIT_MS = MAX_WAIT_MS

/** authRelay for a read, waited for at most `ms` (SIGN_IN_WAIT_MS): true when it settled, false when the wait ran out first. */
function signInWithin(url: string, ms: number = SIGN_IN_WAIT_MS): Promise<boolean> {
  let timer: ReturnType<typeof setTimeout> | undefined
  return Promise.race([authRelay(url).then(() => true), new Promise<boolean>((r) => { timer = setTimeout(() => r(false), ms) })]).finally(() => clearTimeout(timer))
}

/** Whether this relay's socket in hand was signed in to by this page. */
export function signedIn(url: string): boolean {
  return authedFor.has(normalizeURL(url))
}

/**
 * Whether reads of this relay may still change once this page signs in: the
 * relay gates (relayGates) and this page has not signed in to it. A relay
 * that serves reads to anyone owes no sign-in, whatever its challenge says.
 */
export function signInOwed(url: string): boolean {
  return relayGates(url) && !signedIn(url)
}

/** The relays every cyberspace write fans out across, right now: the canonical relay and the player's own. */
export function relaySet(): string[] {
  // Never a speakeasy, though an old ADD RELAY put one in the list (lib/speakeasyRoute.ts withoutSpeakeasies).
  return withoutSpeakeasies(currentRelays())
}

/**
 * The relays a cyberspace read fans out across: relaySet, then the former
 * canonical relay, read only while it is retired (useRelays
 * READ_FALLBACK_RELAY). Never a place to publish to.
 */
export function readRelaySet(): string[] {
  return withoutSpeakeasies(readRelays())
}

/**
 * `accepted`, when known: the relays that took the event (normalized URLs).
 * `refused`, on a failure, present (and true) only when every relay asked
 * answered with a refusal of its own (an OK false, a size refusal, "too
 * fast"), so none of them holds the event. A timeout, a dead socket, a hung relay or a signer holding up AUTH is
 * no such answer: that relay may have stored it (lib/sealed.ts
 * sendBagWithSealed takes back nothing on such a failure).
 */
export type PublishResult = { ok: true; accepted?: string[] } | { ok: false; reason: string; refused?: boolean }

/**
 * A relay's own refusal, asking again would get the same answer: NIP-01's
 * OK false prefixes, and grain's size refusals (TOO_BIG), which carry no
 * prefix and were taken for a dead socket, dropping the canonical one.
 */
const REFUSED = /^(blocked|invalid|duplicate|pow|rate-limited|restricted|error)\b/i
const refused = (reason: string): boolean => REFUSED.test(reason) || TOO_BIG.test(reason)

/**
 * A relay saying "too fast" (lib/rateLimit.ts RATE_LIMITED). Not NIP-01's
 * prefix, relay.onosendai.tech's words slipped past REFUSED, and a send
 * refused for its rate was taken for a dead socket: the shared socket was
 * dropped (every feed on it reconnecting, its AUTH gone) and the event sent
 * again over a fresh one, whose fresh allowance dodged the per-connection
 * limit and spent one of the 30 connections a minute the relay allows from
 * one address. It is a refusal for now: the socket is kept, and whoever
 * sent backs off.
 */
export { isRateLimited }

/**
 * The least time between two sends to one relay, whoever sends: the
 * publisher's drain, the canonical relay's catch-up, anything else.
 * relay.onosendai.tech takes 10 events a second on one connection (a burst
 * of 20) and 8 a second of kind 3333; one every 150 ms is under 7, so a
 * backlog of any size drains without ever tripping it.
 */
export const SEND_GAP_MS = 150
/**
 * The same for addressable events (kinds 30000 to 39999: shards, bags),
 * which grain takes at 3 a second (a burst of 8) on a connection. Their own
 * gate, beside the other one: together under 10 a second.
 */
export const ADDRESSABLE_GAP_MS = 350
const addressable = (kind: number): boolean => kind >= 30000 && kind < 40000
/**
 * Per relay, the gap after its latest send: the next send waits for it, and
 * opens a gap of its own when it goes. A chain of timers rather than times,
 * so sends started together queue up behind each other, and nothing here
 * reads the clock. The limit is the connection's, so a dropped socket takes
 * its gate with it (dropRelays): the next send goes over a fresh one.
 */
const sendGate = new Map<string, Promise<void>>()

/** Wait for this send's turn on every relay it goes to, and hold the turn after it, for its kind's gap. */
async function paceSends(listed: string[], kind: number): Promise<void> {
  const urls = listed.map((url) => normalizeURL(url) + (addressable(kind) ? '#addressable' : ''))
  const gap = addressable(kind) ? ADDRESSABLE_GAP_MS : SEND_GAP_MS
  const before = Promise.all(urls.map((url) => sendGate.get(url)))
  const after = before.then(() => new Promise<void>((resolve) => setTimeout(resolve, gap)))
  for (const url of urls) sendGate.set(url, after)
  // The gate is forgotten once its time is up and nothing queued behind it.
  void after.then(() => { for (const url of urls) if (sendGate.get(url) === after) sendGate.delete(url) })
  await before
}

/**
 * Drop the sockets to these relays so the next operation opens fresh ones.
 * A phone that was in another app (a wallet, a signer) comes back with its
 * sockets half-open: nothing arrives on them and a publish waits its whole
 * maxWait for an OK that never comes. Also forgets their auth, since a new
 * connection brings a new challenge.
 */
export function dropRelays(listed: string[], opts: { unlessBusySince?: number } = {}): void {
  // `unlessBusySince`: a socket that has shown its reads moving since then is
  // kept (busySince). A publish or a head check that timed out behind a long
  // answer is not a dead socket, and dropping it threw away every read on it:
  // they all began again, the next publish timed out behind them, and the
  // socket was dropped every few seconds (the owner's desktop, 2026-12-09,
  // after #1203: a new socket every 5 to 30 s while 43 moves were waiting).
  const since = opts.unlessBusySince
  const relays = since === undefined ? listed : listed.filter((url) => !busySince(url, since))
  if (relays.length === 0) return
  try { getPool().close(relays) } catch { /* nothing open */ }
  for (const url of relays) {
    const key = normalizeURL(url)
    sendGate.delete(key)
    sendGate.delete(`${key}#addressable`)
    authedFor.delete(key)
    authedAs.delete(key)
    // Dropped on purpose: the new socket's AUTH may ask, even after the signer failed (heldBack).
    mayAskFresh.add(key)
  }
}

/** What nostr-tools resolves a publish with when the relay could not be reached. */
const CONNECTION_FAILURE = 'connection failure'

/**
 * NIP-01's "already have this event": the relay holds this exact id, so it
 * took it. strfry (cyberspace.nostr1.com) says so with OK true, grain
 * (relay.onosendai.tech) with OK false, which nostr-tools rejects. Taken for
 * a refusal, an event a relay had stored while its first OK was lost, or that
 * the history copy put there first, was asked of the canonical relay forever,
 * and the strip said it was not there.
 */
const DUPLICATE = /^duplicate:/i

/** publishOnce's result: on a failure, each relay's own reason too (null: it took it), by the URL it was given. */
type OnceResult = PublishResult & { byRelay?: Map<string, string | null> }
/** The result as callers see it, without the per-relay detail. */
const plain = (r: OnceResult): PublishResult => (r.ok ? r : { ok: false, reason: r.reason })

/**
 * A blueprint card (kind 3343, DECK-0010 §7.1 and §10) is never sent on its
 * own: it travels only inside a bag (33330) or a sealed entry (33335), and
 * the relay refuses it alone. Every send below passes through here.
 */
export const CARD_KIND_NEVER_ALONE = 3343
export const CARD_ALONE_REASON = 'a blueprint card goes only inside a bag'

async function publishOnce(asked: string[], event: NostrEvent, onAccept?: (url: string) => void): Promise<OnceResult> {
  if (event.kind === CARD_KIND_NEVER_ALONE) return { ok: false, reason: CARD_ALONE_REASON }
  // SPEAKEASY MODE: every send passes here or through publishMany, so nothing
  // spatial made inside a speakeasy reaches another relay, whoever asked
  // (lib/speakeasyRoute.ts).
  const route = await routeWrite(event, asked)
  if ('refused' in route) return { ok: false, reason: route.refused, byRelay: new Map(asked.map((url) => [url, route.refused])) }
  return sendRouted(route.relays, route.speakeasy, event, onAccept)
}

/** One send to `listed`, already routed (routeWrite): `speakeasy`, the speakeasy it goes to, when it does. */
async function sendRouted(listed: string[], speakeasy: ActiveSpeakeasy | null, event: NostrEvent, onAccept?: (url: string) => void): Promise<OnceResult> {
  if (event.kind === CARD_KIND_NEVER_ALONE) return { ok: false, reason: CARD_ALONE_REASON }
  if (listed.length === 0) return { ok: false, reason: 'no relays configured' }
  const relays = skipHung(listed)
  if (relays.length === 0) return { ok: false, reason: HUNG_REASON }
  // Protected events (the `-` tag) are only accepted from an authenticated
  // author, and the relay does not challenge on the EVENT itself, so we must
  // already be authed before publishing. Anything else signs in up front only
  // where the relay gates (relayGates), and elsewhere if it answers
  // "auth-required:" (nostr-tools signs in and sends it again, onauth below).
  await authAll(relays, (event.tags ?? []).some((t) => t[0] === '-'))
  await paceSends(relays, event.kind)
  const sends = getPool().publish(relays, event, { maxWait: MAX_WAIT_MS, onauth: authSign })
  // Each relay's acceptance told as it comes (publishFirst), not only once every relay has answered.
  if (onAccept) sends.forEach((p, i) => { p.then((v) => { if (!String(v).startsWith(CONNECTION_FAILURE)) onAccept(normalizeURL(relays[i])) }, (err) => { if (DUPLICATE.test(String(err?.message ?? err))) onAccept(normalizeURL(relays[i])) }) })
  const results = await Promise.allSettled(sends)
  // nostr-tools does not reject when it cannot connect: that relay's promise
  // RESOLVES with the string "connection failure: ...". Counted as fulfilled,
  // an event sent while offline was marked published and never sent again,
  // and a LIVE chain read as on the relay when no relay had it.
  const failed = (r: PromiseSettledResult<string>): string | null => {
    if (r.status === 'fulfilled') return String(r.value).startsWith(CONNECTION_FAILURE) ? String(r.value) : null
    const why = String(r.reason?.message ?? r.reason)
    return DUPLICATE.test(why) ? null : why
  }
  results.forEach((r, i) => {
    if (r.status === 'rejected' && /publish timed out/.test(String(r.reason))) noteTimeout(relays[i])
    else if (failed(r) === null) noteAnswered(relays[i])
  })
  const accepted = relays.filter((_, i) => results[i] !== undefined && failed(results[i]) === null).map((r) => normalizeURL(r))
  if (accepted.length > 0) {
    // The speakeasy took it: its binding's record may go once old (lib/speakeasyRoute.ts boundSent).
    if (speakeasy) boundSent(event)
    return { ok: true, accepted }
  }
  // Turned away while the signer holds its AUTH up (a relay that challenges
  // only on the EVENT fails with the signer's own words): said so, so the
  // retry does not ask the signer again over a fresh socket (review of #570).
  const why = (r: PromiseSettledResult<string>, i: number): string | null => {
    const f = failed(r)
    // A socket that took the EVENT and never said OK is the socket, not the signer: retried as before.
    if (f === null || r.status !== 'rejected' || /publish timed out/.test(f) || !signerHolds(relays[i])) return f
    // In a speakeasy, a signer that said no is said so (lib/speakeasyRoute.ts speakeasyWords): both read as auth-required.
    return speakeasy && authFailed.get(normalizeURL(relays[i]))?.bySigner === 'refused' ? AUTH_SIGNER_REFUSED : AUTH_STALLED
  }
  const reasons = results.map(why)
  // The speakeasy turned you away: back to normal cyberspace, and the toast says nothing was published there.
  if (speakeasy) reasons.forEach((r, i) => {
    if (!r) return
    if (r.startsWith(CONNECTION_FAILURE)) noteSpeakeasyUnreachable(relays[i])
    else noteSpeakeasyRefusal(relays[i], r, 'publish')
  })
  const reason = reasons.find(Boolean)
  return { ok: false, reason: reason || 'no relay accepted it', byRelay: new Map(relays.map((url, i) => [url, reasons[i] ?? null])) }
}

/**
 * Send to a set of relays; ok if any accepts, the last refusal otherwise. When
 * every relay failed for a reason that is not a refusal (a timeout, a closed
 * socket), the sockets are presumed dead: they are dropped and the event is
 * sent once more over fresh ones.
 */
export async function publishMany(asked: string[], event: NostrEvent, onAccept?: (url: string) => void): Promise<PublishResult> {
  // Where it goes (lib/speakeasyRoute.ts), before anything is retried: a
  // relay it was never sent to is never dropped or dialled again for it.
  const route = await routeWrite(event, asked)
  // Held (made outside, a speakeasy active): no refusal, so a queue sends it again once back in normal cyberspace.
  if ('refused' in route) return { ok: false, reason: route.refused, ...(route.held ? {} : { refused: true }) }
  const relays = route.relays
  if (relays.length === 0) return { ok: false, reason: 'no relays configured' }
  const started = Date.now()
  // Routed once, above: each try below sends where that said, and never asks again.
  const first = await sendRouted(relays, route.speakeasy, event, onAccept)
  if (first.ok) return plain(first)
  // Only the others are asked again, over fresh sockets, as on v2, a relay
  // that turned its AUTH down among them. A relay the signer holds up is not:
  // a fresh socket brings a fresh challenge and asks the signer again, which
  // only the RETRY paths may do (retryFailedAuth), and its socket is held for
  // a late answer (verification of #236, finding 4; review of #570).
  // Nor is a relay that refused it, or said it came too fast, whatever the
  // others said and in whatever order: its socket answered, and is kept. A
  // dead socket beside it (the canonical relay is first in relaySet, so it
  // is usually first here) is still dialled again.
  const own = (url: string): string => first.byRelay?.get(url) ?? (relays.length === 1 ? first.reason : '')
  const kept = (url: string): boolean => refused(own(url)) || RATE_LIMITED.test(own(url))
  const again = relays.filter((url) => !signerHolds(url) && !kept(url))
  if (again.length === 0) return { ok: false, reason: first.reason, ...(relays.every(kept) ? { refused: true } : {}) }
  // A socket busy behind a long answer since the event was sent is kept, and
  // the event sent again over it: the relay's late OK for the first send
  // settles the second (nostr-tools waits on the event's id), so nothing is
  // published twice and no read on it is lost.
  dropRelays(again, { unlessBusySince: started })
  const second = await sendRouted(again, route.speakeasy, event, onAccept)
  if (second.ok) return plain(second)
  const ownAgain = (url: string): string => second.byRelay?.get(url) ?? (again.length === 1 ? second.reason : '')
  const definite = (url: string): boolean => kept(url) || (again.includes(url) && (refused(ownAgain(url)) || RATE_LIMITED.test(ownAgain(url))))
  // Said back the reason that tells the caller most: "too fast" (wait and
  // try again) over a refusal, over whatever the dialled-again sockets said.
  const keptReasons = relays.filter(kept).map(own)
  return { ok: false, reason: keptReasons.find((r) => RATE_LIMITED.test(r)) ?? keptReasons[0] ?? second.reason, ...(relays.every(definite) ? { refused: true } : {}) }
}

/**
 * Send to one relay, once. It goes over the pool's socket to that relay,
 * which is opened if none is (and signed in to first if the relay has
 * challenged, as every publish here is), and a failure never drops that
 * socket to dial a fresh one and send again, as publishMany does after any
 * failure but a refusal. A backlog sent one event after another
 * (publisher.ts reconcileCanonical) through publishMany opened a connection
 * per failed event, and relay.onosendai.tech allows 30 a minute from one
 * address. The failure is reported, and the caller decides when to try
 * again. NIP-01's duplicate counts as taken (publishOnce).
 */
export async function publishOnceTo(url: string, event: NostrEvent): Promise<PublishResult> {
  return plain(await publishOnce([url], event))
}

let countSerial = 0

/**
 * NIP-45: how many events `filter` matches on one relay, or null when that
 * could not be learned (no socket, no answer within `maxWait`, a CLOSED:
 * COUNT unsupported, or refused for want of AUTH). Never signs in: a count
 * is a cheap first look, and whoever asks falls back to a REQ, which does.
 * nostr-tools puts no deadline on a COUNT, so this does, and forgets the
 * request when it passes. `onSent` is told once the COUNT is queued on the
 * socket: a REQ asked after that goes out behind it, so its answer cannot
 * hold the count up (selfSync.ts startCount).
 */
export async function countRelay(url: string, filter: Filter, maxWait = MAX_WAIT_MS, onSent?: () => void): Promise<number | null> {
  const n = await countRelayWhy(url, filter, maxWait, onSent)
  return typeof n === 'number' ? n : null
}

/**
 * countRelay, saying why there is no number: `refused` when the relay closed
 * the COUNT (CLOSED: unsupported, rate-limited, auth-required), `silent`
 * when no socket opened or no answer came within `maxWait`. A relay that
 * refuses still answers; lib/countAcross gives up only on silence.
 */
export async function countRelayWhy(asked: string, given: Filter, maxWait = MAX_WAIT_MS, onSent?: () => void): Promise<CountOutcome> {
  // SPEAKEASY MODE (lib/speakeasyRoute.ts routeReadOne): with none active, `asked` counts `given`, as before. Nothing
  // left to ask there counts 0; a count split between the speakeasy and the main relays is not one number.
  const asks = routeReadOne(asked, given, CYBERSPACE_RELAY)
  if (asks.length === 0) { onSent?.(); return 0 }
  if (asks.length > 1 || Array.isArray(asks[0].filter)) return 'silent'
  const url = asks[0].url
  const filter = asks[0].filter as Filter
  const norm = normalizeURL(url)
  const deadline = Date.now() + maxWait
  const left = (): number => Math.max(0, deadline - Date.now())
  let relay: AbstractRelay
  try {
    relay = await getPool().ensureRelay(norm, { connectionTimeout: Math.max(1_000, left()) })
  } catch {
    return 'silent'
  }
  const id = `count:onosendai:${++countSerial}`
  let timer: ReturnType<typeof setTimeout> | undefined
  try {
    const counting = relay.count([filter], { id })
    // Queued on the socket now, ahead of anything asked after this returns (`onSent`).
    onSent?.()
    const n = await Promise.race([
      counting,
      new Promise<null>((resolve) => { timer = setTimeout(() => resolve(null), left()) }),
    ])
    return typeof n === 'number' && Number.isFinite(n) ? n : 'silent'
  } catch {
    return 'refused'
  } finally {
    clearTimeout(timer)
    ;(relay as unknown as { openCountRequests?: Map<string, unknown> }).openCountRequests?.delete(id)
  }
}

/** Which read relays answer COUNT, this session (lib/countAcross). */
const countRecord = newCountRecord()

/**
 * NIP-45 across the relays a cyberspace read fans out to (readRelaySet): the
 * most any of them counts, since each holds what it holds, taken as the
 * answers come (lib/countAcross: a short grace after the first, and a relay
 * that never answers COUNT is let be for the session); null when none could
 * count (CYBERSPACE STATS, lib/tv/chainTally: cyberspace.nostr1.com answered
 * no COUNT on 2026-11-30, relay.onosendai.tech did).
 */
export function countMost(filter: Filter, maxWait = MAX_WAIT_MS): Promise<number | null> {
  return countAcross(readRelaySet().map((url) => normalizeURL(url)), (url) => countRelayWhy(url, filter, maxWait), countRecord, { keep: [normalizeURL(CYBERSPACE_RELAY)] })
}

/**
 * Send something that does not matter if it is lost: one try, to the
 * canonical relay only, over a socket that is already open and not waiting
 * on an AUTH. Never drops a socket, never retries, never asks the signer to
 * AUTH, so it cannot disturb the feeds (review of #396: a ping in flight as
 * the tab came back, through publishMany, dropped the sockets resumeLive had
 * just opened, and every feed reconnected and signed in again). Only the
 * canonical relay: every set listens there, it is always configured, and a
 * relay of the viewer's own has no use for it. Cyberspace TV's watching ping
 * (store/useTvWatching) is the one caller. Whether it was sent.
 */
export async function publishLight(event: NostrEvent): Promise<boolean> {
  if (event.kind === CARD_KIND_NEVER_ALONE) return false
  const route = await routeWrite(event, [CYBERSPACE_RELAY])
  if ('refused' in route || route.relays.length !== 1) return false
  const url = normalizeURL(route.relays[0])
  if (!pool?.listConnectionStatus().get(url) || authPending(url)) return false
  await paceSends([url], event.kind)
  // Looked at again after the wait: the socket may have gone, or an AUTH begun, meanwhile, and this never opens one or signs in (#396).
  if (!pool?.listConnectionStatus().get(url) || authPending(url)) return false
  const [result] = await Promise.allSettled(getPool().publish([url], event, { maxWait: MAX_WAIT_MS }))
  return result?.status === 'fulfilled' && !String(result.value).startsWith(CONNECTION_FAILURE)
}

/** A movement chain event (events.ts ACTION_KIND), named here so this module keeps importing only types from events. */
const MOVEMENT_KIND = 3333

/**
 * A movement chain event (kind 3333) is also copied to the read-only old
 * relay (useRelays READ_FALLBACK_RELAY), until stage 2: a device of the same
 * identity still on a build of before stage 1 pins that relay and lets it
 * pass a move alone, and were it not sent your moves it could sign on a head
 * this one already moved past, and fork the chain. A copy on the side, best
 * effort: its answer is never part of the publish's (never "published", never
 * a holder, never the canonical retry's business), so a move only the old
 * relay took is a failed publish, as it is with the old relay out of the
 * picture (review of stage 1). Nothing reads a head from it. Not when the
 * player lists the old relay themselves: then the publish itself goes there.
 */
export function mirrorToOldRelay(event: NostrEvent): void {
  if (event.kind !== MOVEMENT_KIND || relaySet().some(isReadFallbackRelay)) return
  void publishMany([READ_FALLBACK_RELAY], event).catch(() => { /* best effort */ })
}

/**
 * Send one event to every configured relay. With `first`, answered as soon as
 * one relay took it, with every relay's answer to come in `all` (publishFirst).
 * A move is also copied to the old relay on the side (mirrorToOldRelay).
 */
export function publish(event: NostrEvent, opts?: { first?: boolean }): Promise<PublishResult & { all?: Promise<PublishResult> }> {
  if (opts?.first) return publishFirst(event)
  mirrorToOldRelay(event)
  return publishMany(relaySet(), event)
}

/** publishFirst's answer: published once a relay took it, and `all`, every relay's answer, when they are in. */
export type FirstResult = PublishResult & { all: Promise<PublishResult> }

/**
 * Send one event to every configured relay, and answer as soon as one relay
 * has taken it: published once any relay took it (the ruling of 2026-10-08,
 * option B), and a relay that is slow, dead or waiting on AUTH no longer
 * holds the next move back (owner's ruling of 2026-11-22). `all` settles with
 * every relay's answer, retries included, for what is noted from them (which
 * relays hold the chain, whether the canonical relay took it). With no relay
 * taking it, the answer is publish's, as before.
 */
export function publishFirst(event: NostrEvent): Promise<FirstResult> {
  return new Promise((resolve) => {
    let answered = false
    // Never rejects: a throw is a failure every relay shares, said as one.
    let all: Promise<PublishResult> = Promise.resolve({ ok: false, reason: 'not sent' })
    mirrorToOldRelay(event)
    all = publishMany(relaySet(), event, (url) => {
      if (answered) return
      answered = true
      resolve({ ok: true, accepted: [url], all })
    }).catch((err: unknown) => ({ ok: false as const, reason: String((err as Error)?.message ?? err) }))
    void all.then((r) => { if (!answered) { answered = true; resolve({ ...r, all }) } })
  })
}

/**
 * What nostr-tools is told to wait for an EOSE: far longer than any deadline
 * of ours. Its own EOSE timer calls the same handler a real EOSE does, so if
 * it could fire inside our deadline a relay that never answered would read
 * as a relay that answered "nothing" (relayOutcome.ts). With this it never
 * fires while we are listening, and our own timer decides "no answer".
 */
const NOSTR_TOOLS_EOSE_MS = 10 * 60_000

/** The fields of a nostr-tools Subscription this file touches; the timer is private in its types. */
interface OpenSub {
  close(reason?: string): void
  eoseTimeoutHandle?: ReturnType<typeof setTimeout>
}

/**
 * A question that ran out of time listening on for a while (ReadOptions `late`). The read itself
 * still ends at its deadline, as no answer in time with what came, so nothing waits longer than
 * before; but the subscription stays open for `ms` more, and what the relay sends meanwhile is
 * handed to `onLate` once, as the relay's whole answer (`answered`) when its EOSE comes, or as
 * no answer in time with every event it sent when the window ends with something new. `null`:
 * the window ended, or the question was stopped, with nothing new. Called only for a relay that
 * ran out of time while its subscription was open: never for one that answered in time, could
 * not be reached, refused, or was still signing in.
 *
 * Why (owner item #46, 2026-12-10): the canonical relay sent the Cyber City's bag and its EOSE
 * 10 s after the REQ, behind a busy socket and a busy page, past the 8 s limit; the answer was
 * dropped on the floor as it landed, and a view that stays put never asked again.
 */
export interface LateWindow { ms: number; onLate: (answer: RelayAnswer | null) => void }

/** How askOne times a question; without any, the answer is due by its deadline. */
interface AskOptions {
  /** Listen on past the deadline, and hand what comes then to its `onLate` (LateWindow). Not with `untilSilent` or `frames`. */
  lateWindow?: LateWindow
  /**
   * A read whose empty answer decides something (a chain's holders, "no
   * chain", the newest version of something of yours): an empty EOSE from a
   * relay that challenged and is not signed in is not believed, gating or
   * not, but signed in to and asked again, as every read was before the AUTH
   * churn fix. A relay that gates without saying "auth-required:" answers a
   * reader it does not know with nothing, and taken at its word that signs a
   * spawn or a fork (review of the AUTH churn fix). Not the canonical relay,
   * whose reads are open to anyone (useRelays DEFAULT_RELAY).
   */
  decides?: boolean
  /** The answer is due this long after the REQ is written, not by the deadline (verification of #236, finding 6). */
  answerMs?: number
  /** Called once the REQ is written. */
  onSent?: () => void
  /** Ends the question at once, as no answer in time, with whatever events came. */
  stop?: AbortSignal
  /** Handed every event the moment it lands, before the relay has finished answering. */
  onEvent?: (ev: NostrEvent) => void
  /** Whoever asked checks the signatures of what comes back (query with offThread, through sigCheck.ts answerChecks): none are checked as they land. */
  deferChecks?: boolean
  /** While events keep coming, wait at least this long after each, up to `capAt` (ReadOptions.stream). */
  quietMs?: number
  capAt?: number
  /** No deadline while the socket is receiving: ends only after silence (ReadOptions.untilSilent). */
  untilSilent?: UntilSilent
  /**
   * Events another relay of the same question already sent, checked, by id
   * (queryRelays). One this relay sends again is taken from here, neither
   * parsed nor checked again: the same bags came from all 8 of the owner's
   * relays on every region scan, each parsed and checked (phone diag of
   * 2026-11-22). Same id, same content; the copy kept is one that passed.
   * A relay then counts as sending an event once it names its id, not once
   * its own copy passed: so not for a read that decides which relays hold
   * what (ReadOptions `perRelay`, `written`).
   */
  shared?: Map<string, NostrEvent>
  /**
   * Every event frame this relay sends for the question, kept here as it came
   * and never parsed on this thread (queryAnyFrames; with `deferChecks`, as
   * nothing in it is checked). A frame that cannot be had (a socket
   * hearAuthDemands did not wrap) is parsed as before and lands in the
   * answer's events, its check deferred.
   */
  frames?: string[]
}

/**
 * Ask one relay, and say which of the three things happened (relayOutcome.ts).
 *
 * Straight on the relay rather than through the pool's subscribe, because the
 * pool merges every relay into one EOSE and one close, and the whole point is
 * to know what each relay said. The pool's one kindness is kept: a CLOSED
 * with auth-required: is answered with NIP-42 auth and asked once more, since
 * the relay auth-gates reads and a fresh socket's first REQ can beat the
 * challenge.
 */
const NO_ANSWER = 'no answer in time'

/**
 * `evenHung`: ask a hung relay too. Reading a chain needs it (skipHung).
 * `offThread`: check the signatures of what comes back in a worker (query).
 * `stream`: a relay still sending is not cut off by the deadline: each event
 * buys `quietMs` more, up to `capMs` from the start. A list of everything
 * (HIDDEN BAGS) can take longer than the deadline on a busy socket or a busy
 * page, and its first events alone were taken for the whole answer: 29 bags
 * of 105, or none (the owner, 2026-11-04).
 * `graceMs`: once a pinned relay (each holds the whole history) has answered,
 * the rest have this long more, not the whole deadline (TV's tape). A relay
 * a viewer added answering first starts nothing: it may hold none of it.
 */
/**
 * `written`: ask only the relays this client publishes to (relaySet), not
 * the read-only former canonical relay (useRelays READ_FALLBACK_RELAY), unless
 * the player listed it themselves. For
 * a decision about the newest version of something of yours (a bag, an
 * object): the moves and edits of this version never reach that relay, so
 * its answer alone could pass for the relays' word on a version it never got.
 */
/**
 * `perRelay`: each relay's answer is only what that relay sent whole and
 * passed, never a copy another relay of the question sent (AskOptions
 * `shared`): for a read that decides which relays hold something (the chain's
 * self-check, its holders, the canonical relay's copy). Also so for
 * `written` reads and where the checks are deferred.
 */
/**
 * `only`: ask just these relays (normalized), not the whole read set: the
 * pages of a long chain, after the first answer, from the relays that hold
 * it (chains.ts chainPages), never a dead one or a mirror.
 * `onAnswers`: handed each relay's answer, its signatures already checked,
 * before they are merged: whoever keeps what a read brought by relay
 * (lib/ownBacklog.ts) hears it there.
 */
/**
 * `untilSilent`: no deadline and no cap while the relay's socket is still
 * receiving. The question ends as no answer in time only once the socket
 * has sent nothing at all for `silenceMs` (frameAge), or this question has
 * had nothing of its own for `stallMs` while the socket carries other
 * traffic (a REQ the relay dropped). For the pages of a long catch-up on a
 * slow link (owner's chain, 2026-11-29): a page cut off by a deadline while
 * it was still arriving went on downloading, unread, ahead of the next
 * page, whose own wait then ran out behind it; every retry asked again and
 * fed the same loop. `maxWait` still bounds the connect.
 *
 * Bounded all the same (review of #1008): a question whose filter names how
 * many events it wants (`limit`, or its `ids`) ends once the relay has sent
 * more than that and UNTIL_SILENT_SLACK besides, so a relay trickling events
 * forever, or flooding forged ones, cannot hold it open; and with `endAt` it
 * ends then whatever is still arriving. Either way what arrived is kept, and
 * checked like any answer.
 */
export interface UntilSilent { silenceMs: number; stallMs: number; endAt?: number }

/** How many events past what a filter asked for a relay may send before the question is ended (untilSilent). */
export const UNTIL_SILENT_SLACK = 10

/** The most distinct events a question asked of one relay should bring, from its filter: its `limit`, or how many `ids` it names. */
function askedFor(filter: Filter | Filter[]): number | undefined {
  if (Array.isArray(filter)) return undefined
  if (typeof filter.limit === 'number') return filter.limit
  return Array.isArray(filter.ids) ? filter.ids.length : undefined
}

/**
 * `late`: a relay that runs out of time stays subscribed for `late.ms` more, and what it sends then
 * goes to `late.onLate` (LateWindow), checked like the rest of the read. For a read that a caller
 * asks again when it was not whole (hooks/useDiscovery.ts), so a slow relay's answer is used when
 * it lands instead of downloaded twice.
 */
export interface ReadOptions { evenHung?: boolean; offThread?: boolean; check?: KeepOptions; stream?: { quietMs: number; capMs: number }; untilSilent?: UntilSilent; graceMs?: number; written?: boolean; perRelay?: boolean; only?: string[]; onAnswers?: (answers: RelayAnswer[]) => void; late?: LateWindow }

/** `filter` may be several: one REQ, one EOSE, the union of their matches (NIP-01). */
async function askOne(url: string, filter: Filter | Filter[], deadline: number, opts: AskOptions = {}): Promise<RelayAnswer> {
  const { answerMs, onSent, stop, onEvent, deferChecks, quietMs, capAt, shared, decides, untilSilent, frames } = opts
  // A late window only where the answer is the events themselves (LateWindow).
  const lateWindow = untilSilent || frames ? undefined : opts.lateWindow
  const remaining = (): number => Math.max(0, deadline - Date.now())
  const late = (events: NostrEvent[] = []): RelayAnswer => ({ url, outcome: 'unreachable', reason: NO_ANSWER, events })
  if (stop?.aborted) return late()
  let relay: AbstractRelay
  try {
    // With `answerMs` (a question timed from its REQ), a connect never gets
    // less than a second, however late a busy main thread let it start.
    relay = await getPool().ensureRelay(url, { connectionTimeout: Math.max(answerMs === undefined ? 1 : 1_000, remaining()) })
  } catch (err) {
    const reason = err instanceof Error ? err.message : String(err ?? '')
    return { url, outcome: 'unreachable', reason: reason || 'connection failed', events: [] }
  }
  if (stop?.aborted) return late()
  return new Promise((resolve) => {
    const events = new Map<string, NostrEvent>()
    const got = (): NostrEvent[] => [...events.values()]
    let settled = false
    let sub: OpenSub | null = null
    let authTried = false
    // Out of time and still listening (LateWindow): how many events had come by the deadline, and the window's timer.
    let lateOpen = false
    let lateFrom = 0
    let lateTimer: ReturnType<typeof setTimeout> | undefined
    const closeSub = (): void => {
      if (!sub) return
      // close() does not clear nostr-tools' own EOSE timer; left running it
      // would hold this closure for the full ten minutes.
      clearTimeout(sub.eoseTimeoutHandle)
      try { sub.close() } catch { /* already closed */ }
      sub = null
    }
    /** The late window over: the subscription closed, and `given` handed on, once. */
    const endLate = (given: RelayAnswer | null): void => {
      if (!lateOpen) return
      lateOpen = false
      clearTimeout(lateTimer)
      stop?.removeEventListener('abort', onLateStop)
      closeSub()
      try { lateWindow?.onLate(given) } catch { /* a listener that throws ends nothing here */ }
    }
    /** What came in the window, if anything did: no answer in time, with every event the relay sent. */
    const lateSoFar = (): RelayAnswer | null => (events.size > lateFrom ? late(got()) : null)
    const onLateStop = (): void => endLate(null)
    const onStop = (): void => finish(late(got()))
    stop?.addEventListener('abort', onStop, { once: true })
    /** Out of time with the subscription open: resolved as no answer in time, as ever, and listening on. */
    const goLate = (): void => {
      settled = true
      lateOpen = true
      lateFrom = events.size
      clearTimeout(timer)
      stop?.removeEventListener('abort', onStop)
      stop?.addEventListener('abort', onLateStop, { once: true })
      lateTimer = setTimeout(() => endLate(lateSoFar()), lateWindow!.ms)
      resolve(late(got()))
    }
    const finish = (given: RelayAnswer): void => {
      if (settled) return
      settled = true
      // Refused for want of AUTH, with the signer the reason: said so, so a
      // chain decision does not take it for the relay's own word (review of #570).
      const answer: RelayAnswer = given.outcome === 'refused' && /^auth-required:/i.test(given.reason) && signerHolds(url)
        ? { ...given, reason: AUTH_STALLED }
        : given
      clearTimeout(timer)
      clearTimeout(silence)
      stop?.removeEventListener('abort', onStop)
      if (sub) {
        // close() does not clear nostr-tools' own EOSE timer; left running it
        // would hold this closure for the full ten minutes.
        clearTimeout(sub.eoseTimeoutHandle)
        try { sub.close() } catch { /* already closed */ }
      }
      resolve(answer)
    }
    // How long the relay has to answer. With `answerMs` it counts from the
    // moment the REQ is written, not from when the question was asked: a
    // main thread busy for seconds after a long chain loads (the tab drawing
    // it, the signatures checked) used to spend the whole budget before the
    // request had even gone out (verification of #236, finding 6).
    let timer: ReturnType<typeof setTimeout> | undefined
    // Out of time while signing in: the relay refused this question until we
    // do, and that is not the relay having nothing (HIDDEN BAGS, 2026-11-04).
    let signingIn = false
    const outOfTime = (): void => {
      if (lateWindow && !signingIn && sub && !settled) { goLate(); return }
      finish(signingIn
        ? { url, outcome: 'refused', reason: 'auth-required: still waiting for the signer', events: got() }
        : late(got()))
    }
    let endsAt = 0
    const arm = (ms: number): void => { clearTimeout(timer); endsAt = Date.now() + ms; timer = setTimeout(outOfTime, ms) }
    // Still sending: give it `quietMs` from this event, never past `capAt`.
    const stretch = (): void => {
      if (!quietMs || timer === undefined) return
      const want = Math.min(Date.now() + quietMs, capAt ?? Infinity)
      if (want > endsAt) arm(want - Date.now())
    }
    // `untilSilent`: no deadline; a look every so often at when the socket, and this question, last heard anything.
    let silence: ReturnType<typeof setTimeout> | undefined
    let ownAt = Date.now()
    const asked = untilSilent ? askedFor(filter) : undefined
    const most = asked === undefined ? Infinity : asked + UNTIL_SILENT_SLACK
    const listen = (): void => {
      if (!untilSilent || settled) return
      const now = Date.now()
      const socketAt = now - frameAge(url)
      const heard = Math.max(ownAt, socketAt)
      if (now - heard >= untilSilent.silenceMs || now - ownAt >= untilSilent.stallMs || (untilSilent.endAt !== undefined && now >= untilSilent.endAt)) { outOfTime(); return }
      const next = Math.min(untilSilent.silenceMs - (now - heard), untilSilent.stallMs - (now - ownAt), untilSilent.endAt === undefined ? Infinity : untilSilent.endAt - now)
      silence = setTimeout(listen, Math.max(50, Math.min(next, 1_000)))
    }
    if (untilSilent) { ownAt = Date.now(); listen() } else if (answerMs === undefined) arm(remaining())
    const open = (): void => {
      // False once this subscription is closed to sign in and ask again: its close is not the answer.
      let current = true
      try {
        // One event, kept for this relay's answer: it landed here, or another relay of the question had it checked already.
        const take = (e: NostrEvent): void => {
          // In the late window: kept for onLate, and nothing else (the read was answered already).
          if (lateOpen) { if (!events.has(e.id)) events.set(e.id, e); return }
          if (settled || events.has(e.id)) return
          events.set(e.id, e)
          ownAt = Date.now()
          stretch()
          onEvent?.(e)
          // More than it was asked for, and the slack besides: a relay that would never stop (untilSilent).
          if (events.size + (frames?.length ?? 0) > most) outOfTime()
        }
        // `frames`: this event frame kept as it came, not parsed here (true: nostr-tools reads no further). Counted as
        // an event that landed, for the wait. Without the frame in hand, parsed as before, its check left to the asker.
        const keepFrame = (id: string): boolean => {
          const frame = frameInHand
          if (frame === null || !frames) return deferCheck(id)
          if (settled) return true
          frames.push(frame)
          ownAt = Date.now()
          stretch()
          if (events.size + frames.length > most) outOfTime()
          return true
        }
        sub = relay.subscribe(Array.isArray(filter) ? filter : [filter], {
          // nostr-tools reads the id before parsing: one another relay of
          // this question sent and that passed is taken from `shared` here
          // (receivedEvent) and not parsed or checked again.
          ...(deferChecks ? { alreadyHaveEvent: deferCheck } : {}),
          ...(shared && !deferChecks ? { alreadyHaveEvent: (id: string) => shared.has(id), receivedEvent: (_r: unknown, id: string) => { const had = shared.get(id); if (had) take(had) } } : {}),
          ...(frames && deferChecks ? { alreadyHaveEvent: keepFrame } : {}),
          onevent: (e) => {
            // Checked as it landed (the pool's verifyEvent): the others may take it.
            shared?.set(e.id, e as NostrEvent)
            take(e as NostrEvent)
          },
          oneose: () => {
            // The relay's whole answer, after the deadline: used, not dropped (LateWindow).
            if (lateOpen) { noteAnswered(url); endLate({ url, outcome: 'answered', events: got() }); return }
            // A challenge this read was not signed in with, and nothing sent:
            // a gated relay may answer a reader it does not know with an empty
            // EOSE rather than a CLOSED. Sign in and ask again, as for a
            // CLOSED, so "nothing" is never taken from it. Signed in since (the
            // pool answers a challenge on its own) it costs nothing; with the
            // signer the cause it is refused as AUTH_STALLED. A relay that
            // turned the AUTH down itself answers as on v2 (review of #570).
            const challenge = (relay as unknown as AuthRelay).challenge
            // Only at a relay known to gate (relayGates), or for a read whose empty answer decides something
            // (`decides`): every relay challenges, and most serve reads to anyone.
            if (events.size + (frames?.length ?? 0) === 0 && challenge && (relayGates(url) || (decides && url !== normalizeURL(CYBERSPACE_RELAY))) && authedFor.get(url) !== challenge && !authTried && !relayTurnedDown(relay as unknown as AuthRelay, url)) {
              authTried = true
              signingIn = true
              current = false
              const old = sub
              sub = null
              if (old) clearTimeout(old.eoseTimeoutHandle)
              try { old?.close() } catch { /* already closed */ }
              void authOn(relay as unknown as AuthRelay, url).then(
                () => { signingIn = false; if (!settled) open() },
                (err) => finish({ url, outcome: 'refused', reason: `auth-required: ${err instanceof Error ? err.message : String(err)}`, events: got() }),
              )
              return
            }
            noteAnswered(url)
            finish({ url, outcome: 'answered', events: got() })
          },
          onclose: (reason) => {
            if (!current) return
            // Closed by the relay in the late window: what came is kept, the subscription is gone.
            if (lateOpen) { sub = null; endLate(lateSoFar()); return }
            // Closed already (by the relay, or by us): closing it again would
            // take one more from nostr-tools' count of operations on the socket.
            if (sub) clearTimeout(sub.eoseTimeoutHandle)
            sub = null
            if (settled) return
            if (/^auth-required:/i.test(reason) && !authTried) {
              authTried = true
              signingIn = true
              // A REQ can beat the socket's challenge: wait for it, inside this question's time.
              void challengeOf(relay as unknown as AuthRelay, remaining())
                .then(() => authOn(relay as unknown as AuthRelay, url))
                .then(
                  () => { signingIn = false; if (!settled) open() },
                  (err) => finish({ url, outcome: 'refused', reason: `auth-required: ${err instanceof Error ? err.message : String(err)}`, events: got() }),
                )
              return
            }
            finish(classifyClose(url, reason, got()))
          },
          eoseTimeout: NOSTR_TOOLS_EOSE_MS,
        }) as unknown as OpenSub
        if (answerMs !== undefined && timer === undefined && !untilSilent) arm(answerMs)
        onSent?.()
      } catch (err) {
        finish({ url, outcome: 'unreachable', reason: err instanceof Error ? err.message : String(err), events: got() })
      }
    }
    open()
  })
}

/** For queryRelays alone: `onAnswer` hears each relay's answer the moment it is in. */
interface AskAll extends ReadOptions, Pick<AskOptions, 'deferChecks'> {
  onAnswer?: (a: RelayAnswer) => void
  /** Each relay's event frames, unparsed, by normalized URL (AskOptions `frames`): filled here, one list per relay asked. */
  frames?: Map<string, string[]>
}

/**
 * One-shot query, each relay asked and answered on its own, then closed.
 *
 * Each relay authenticates first where it gates (relayGates), inside its own
 * wait of at most SIGN_IN_WAIT_MS, and is asked the moment that is done: no
 * relay waits on another's sign-in, and none on the signer without limit.
 * Each then has `maxWait` from its own question, as before; one whose
 * sign-in ran out of its wait has until `maxWait` from the start of the
 * read, and at least half of `maxWait` from its question, so a stalled
 * signer does not double the read. The deadline is ours and is the only
 * timer that ends a wait (see NOSTR_TOOLS_EOSE_MS).
 */
async function queryRelays(relays: string[], filter: Filter | Filter[], maxWait = MAX_WAIT_MS, opts: AskAll = {}): Promise<RelayAnswer[]> {
  // Who is asked what (lib/speakeasyRoute.ts routeRead): with no speakeasy active, every relay the filter as given.
  const plan = plannedAsks(relays, filter)
  const urls = [...plan.keys()]
  const asked = opts.evenHung ? urls : skipHung(urls)
  const signInMs = Math.min(maxWait, SIGN_IN_WAIT_MS)
  const began = Date.now()
  // A relay whose sign-in ran out had a shortened question: its silence is not a full timeout (hung detection, below).
  const shortened = new Set<string>()
  const deadlineFor = (url: string, signedIn: boolean): number => {
    if (signedIn) return Date.now() + maxWait
    shortened.add(url)
    return Math.max(began + maxWait, Date.now() + Math.ceil(maxWait / 2))
  }
  // `graceMs`: once a pinned relay has answered, the others have this long
  // more, then end as no answer in time with what they sent. Ended early, none hung.
  const early = new AbortController()
  const pinned = PINNED_RELAYS.map((r) => normalizeURL(r))
  // What one relay sent and passed, for the others to take without parsing it
  // again. Not where the asker checks the signatures afterwards (deferChecks):
  // nothing has passed yet when it lands.
  const shared = new Map<string, NostrEvent>()
  const answers = await Promise.all(urls.map((url): Promise<RelayAnswer> => asked.includes(url)
    ? signInWithin(url, signInMs).then((signedIn) => askOne(url, plan.get(url)!, deadlineFor(url, signedIn), { decides: !!(opts.perRelay || opts.written), deferChecks: opts.deferChecks, shared: opts.deferChecks || opts.written || opts.perRelay ? undefined : shared, stop: early.signal, ...(opts.stream ? { quietMs: opts.stream.quietMs, capAt: Date.now() + opts.stream.capMs } : {}), ...(opts.untilSilent ? { untilSilent: opts.untilSilent } : {}), ...(opts.frames ? { frames: framesOf(opts.frames, url) } : {}), ...(opts.late ? { lateWindow: opts.late } : {}) })).then((a) => {
      if (opts.graceMs !== undefined && a.outcome === 'answered' && pinned.includes(url)) setTimeout(() => early.abort(), opts.graceMs)
      if (a.outcome === 'refused') noteSpeakeasyRefusal(url, a.reason, 'read')
      else if (a.outcome === 'unreachable' && a.reason !== NO_ANSWER && a.reason !== HUNG_REASON) noteSpeakeasyUnreachable(url)
      opts.onAnswer?.(a)
      return a
    })
    : Promise.resolve({ url, outcome: 'unreachable', reason: HUNG_REASON, events: [] })))
  // Silent for a whole full-length question, with nothing sent: it hung. A short question says nothing.
  if (maxWait >= CONNECT_MS && !early.signal.aborted) for (const a of answers) if (a.outcome === 'unreachable' && a.reason === NO_ANSWER && a.events.length === 0 && !opts.frames?.get(a.url)?.length && !shortened.has(a.url)) noteTimeout(a.url)
  return answers
}

/**
 * A read's relays, normalized and each once, with what each is asked
 * (lib/speakeasyRoute.ts routeRead): with no speakeasy active, every relay
 * the filter as given, as before.
 */
function plannedAsks(relays: readonly string[], filter: Filter | Filter[]): Map<string, Filter | Filter[]> {
  const urls = [...new Set(relays.map((r) => normalizeURL(r)))]
  const plan = new Map<string, Filter | Filter[]>()
  for (const ask of routeRead(urls, filter)) {
    const url = normalizeURL(ask.url)
    if (!plan.has(url)) plan.set(url, ask.filter)
  }
  return plan
}

/** The relays a read will ask (plannedAsks), for the reads that see which are reachable first. */
function plannedUrls(relays: readonly string[], filter: Filter | Filter[]): string[] {
  return [...plannedAsks(relays, filter).keys()]
}

/** This relay's list in a question's frames (AskAll `frames`), made empty when it is asked. */
function framesOf(all: Map<string, string[]>, url: string): string[] {
  const list: string[] = []
  all.set(url, list)
  return list
}

/**
 * One-shot query, each relay's answer, merged by queryAny. The callers want the events and treat
 * an empty list as "nothing found", as before; what changed underneath is
 * only that a relay that never answered is no longer told apart from one that
 * did by a timer inside nostr-tools, but by our deadline. The events a slow
 * relay sent before the deadline still count.
 */
async function collect(relays: string[], filter: Filter, maxWait = MAX_WAIT_MS, opts: AskAll = {}): Promise<RelayAnswer[]> {
  return queryRelays(relays, filter, maxWait, opts)
}

/**
 * Query the configured relays. With `offThread`, for a read that may bring back
 * thousands of events (a whole chain): the signatures are checked in a worker, and
 * only what verifies comes back, so nothing is decided on an unchecked event. As
 * they land, a Schnorr check apiece took about 2 s of main thread for one long chain.
 * `evenHung` asks a hung relay too, either way.
 */
export async function query(filter: Filter, opts: ReadOptions = {}): Promise<NostrEvent[]> {
  return mergeAnswers(await askChecked(opts.only ?? readRelaySet(), filter, MAX_WAIT_MS, opts))
}

/**
 * Each relay's answer, its signatures checked: in a worker with `offThread`
 * (each the moment it is in, not after the slowest one), on receipt
 * otherwise. Handed to `onAnswers` before anyone merges them.
 */
async function askChecked(relays: string[], filter: Filter, maxWait: number, opts: ReadOptions): Promise<RelayAnswer[]> {
  let answers: RelayAnswer[]
  if (!opts.offThread) {
    answers = await queryRelays(relays, filter, maxWait, opts)
  } else {
    const checks = answerChecks<RelayAnswer>(opts.check)
    answers = await checks.kept(await queryRelays(relays, filter, maxWait, { evenHung: opts.evenHung, perRelay: opts.perRelay, written: opts.written, stream: opts.stream, untilSilent: opts.untilSilent, deferChecks: true, onAnswer: checks.onAnswer, late: checkedLate(opts.late, opts.check) }))
  }
  opts.onAnswers?.(answers)
  return answers
}

/** A late window whose answer is checked like the read's own (askChecked offThread) before its listener hears it. */
function checkedLate(late: LateWindow | undefined, check: KeepOptions | undefined): LateWindow | undefined {
  if (!late) return undefined
  return {
    ms: late.ms,
    onLate: (a) => {
      if (!a) { late.onLate(null); return }
      void answerChecks<RelayAnswer>(check).kept([a]).then(([kept]) => late.onLate(kept), () => late.onLate(null))
    },
  }
}

/**
 * Query the configured relays and keep each relay's answer: answered, refused
 * or unreachable (relayOutcome.ts). For the reads where "nothing" and "no
 * answer" lead to different actions.
 */
export function queryEach(filter: Filter, maxWait = MAX_WAIT_MS, opts: ReadOptions = {}): Promise<RelayAnswer[]> {
  return askChecked(opts.only ?? (opts.written ? relaySet() : readRelaySet()), filter, maxWait, opts)
}

/**
 * The same, for an explicit set of relays: each asked and answered on its
 * own. For a read that must hear from one particular relay, such as the
 * canonical relay confirming a chain's head before a move is signed.
 */
export function queryEachAt(relays: string[], filter: Filter, maxWait = MAX_WAIT_MS, opts: ReadOptions = {}): Promise<RelayAnswer[]> {
  return queryRelays(relays, filter, maxWait, opts)
}

/**
 * Why the canonical relay gave a list nothing: it would not answer until this
 * visit signs in (`auth`), or it was not heard from at all (`unreachable`,
 * which also covers its other refusals). Null when it answered, or was not
 * asked. A list shows this instead of "nothing", since the bags, comments
 * and listings everyone reads live there (HIDDEN BAGS, 2026-11-04).
 */
export type ReadTrouble = 'auth' | 'unreachable'

export function troubleOf(answers: RelayAnswer[]): ReadTrouble | null {
  const canon = answers.find((a) => a.url === normalizeURL(CYBERSPACE_RELAY))
  const troubled = (a: RelayAnswer): ReadTrouble => (a.outcome === 'refused' && /^auth-required:/i.test(a.reason) ? 'auth' : 'unreachable')
  if (canon && canon.outcome !== 'answered') return troubled(canon)
  // SPEAKEASY MODE: the active speakeasy holds the spatial part of every read,
  // as the canonical relay does outside: its answer counts the same, so a
  // "restricted: ... try again" is never filed as nothing there.
  const room = activeRelay()
  const speak = room ? answers.find((a) => a.url === room) : undefined
  if (speak && speak.outcome !== 'answered') return troubled(speak)
  return null
}

/**
 * What a list read came to: every relay's events, and the canonical relay's trouble, if any. `whole`: every relay
 * asked answered (none refused or unreachable), and none that answered nothing may be gating reads unseen
 * (emptyAnswerTrusted), so nothing any of them holds is missing from `events`.
 */
export interface CheckedRead { events: NostrEvent[]; trouble: ReadTrouble | null; whole?: boolean }

/** `query`, for a list that must not call a refusal "nothing". */
/** How a list read waits for a relay still sending (ReadOptions.stream). */
const LIST_STREAM = { quietMs: 5_000, capMs: 60_000 }
/**
 * How long a list read waits for its first event or its EOSE: longer than a
 * lookup's 8 s, since the canonical socket is busiest at startup, when the
 * lists read, and nothing but the panel's LOADING waits on it.
 */
const LIST_WAIT_MS = 20_000

export async function queryChecked(filter: Filter): Promise<CheckedRead> {
  const answers = await queryEach(filter, LIST_WAIT_MS, { stream: LIST_STREAM })
  return { events: mergeAnswers(answers), trouble: troubleOf(answers), whole: answers.length > 0 && answers.every((a) => a.outcome === 'answered' && (a.events.length > 0 || emptyAnswerTrusted(a.url))) }
}

/**
 * Whether an empty answer from this relay can be taken as "nothing there": the page is signed in to it, or it is the
 * canonical relay, whose reads are open to anyone, and it has not said this visit that it gates. Any other relay may
 * gate reads without saying "auth-required:", answering a reader it does not know with an empty EOSE (askOne
 * `decides`), so its empty answer is not counted as whole (CheckedRead `whole`).
 */
export function emptyAnswerTrusted(url: string): boolean {
  if (signedIn(url)) return true
  if (relayGates(url)) return false
  return normalizeURL(url) === normalizeURL(CYBERSPACE_RELAY)
}

/** `queryAny`, the same way. */
export async function queryAnyChecked(relays: string[], filter: Filter, maxWait?: number): Promise<CheckedRead> {
  const urls = plannedUrls(relays, filter)
  const up = await reachable(urls)
  const down: RelayAnswer[] = urls.filter((u) => !up.includes(u)).map((url) => ({ url, outcome: 'unreachable', reason: 'connection failed', events: [] }))
  const answers = up.length ? await queryRelays(up, filter, maxWait ?? LIST_WAIT_MS, { stream: LIST_STREAM }) : []
  return { events: mergeAnswers(answers), trouble: troubleOf([...answers, ...down]) }
}

/**
 * `queryAnyChecked` with no signature checked as the events land: the asker
 * checks the ones it decides on. For reads of many events of which only a
 * few matter, such as an author's movement actions paged for the few that
 * name a builder key (lib/terrain/builderStatus.ts): checked as they landed,
 * each was a Schnorr check or a hash of about 8 KB on the main thread, about
 * 11,000 of them in the owner's first half minute over his chunks
 * (2026-12-03). Nothing here may be taken as signed by its pubkey until the
 * asker has checked it.
 */
export async function queryAnyUnverified(relays: string[], filter: Filter, maxWait?: number): Promise<CheckedRead> {
  const urls = plannedUrls(relays, filter)
  const up = await reachable(urls)
  const down: RelayAnswer[] = urls.filter((u) => !up.includes(u)).map((url) => ({ url, outcome: 'unreachable', reason: 'connection failed', events: [] }))
  const answers = up.length ? await queryRelays(up, filter, maxWait ?? LIST_WAIT_MS, { stream: LIST_STREAM, deferChecks: true }) : []
  return { events: mergeAnswers(answers), trouble: troubleOf([...answers, ...down]) }
}

/** One relay's answer to queryAnyFrames: the events parsed here (a frame that could not be kept), and the frames kept unparsed. */
export interface FramedAnswer { url: string; events: NostrEvent[]; frames: string[] }

/**
 * `queryAnyUnverified`, with each relay's event frames handed back as they
 * came, unparsed, for a worker to read (lib/terrain/namingPage.ts): an
 * author's movement actions paged for the few that name a builder key are
 * 500 of about 8 KB a page, and parsed here each was about 2 to 4 ms of main
 * thread on the owner's phone and most of the garbage behind its long
 * collection pauses (perf findings of 2026-12-06, #1). Each relay's answer
 * apart, in the order asked; nothing in them is checked, nor yet held to the
 * filter (nostr-tools holds a parsed event to it; whoever reads the frames
 * must). Nothing here may be taken as signed by its pubkey until the asker
 * has checked it.
 */
export async function queryAnyFrames(relays: string[], filter: Filter, maxWait?: number): Promise<{ answers: FramedAnswer[]; trouble: ReadTrouble | null }> {
  const urls = plannedUrls(relays, filter)
  const up = await reachable(urls)
  const down: RelayAnswer[] = urls.filter((u) => !up.includes(u)).map((url) => ({ url, outcome: 'unreachable', reason: 'connection failed', events: [] }))
  const frames = new Map<string, string[]>()
  const answers = up.length ? await queryRelays(up, filter, maxWait ?? LIST_WAIT_MS, { stream: LIST_STREAM, deferChecks: true, frames }) : []
  return { answers: answers.map((a) => ({ url: a.url, events: a.events, frames: frames.get(a.url) ?? [] })), trouble: troubleOf([...answers, ...down]) }
}

/**
 * Be told each time the canonical relay signs this visit in: a list whose
 * last read it refused reads again. Returns the unsubscribe.
 */
export function onCanonicalSignIn(fn: () => void): () => void {
  const canon = normalizeURL(CYBERSPACE_RELAY)
  return onAuthChange((url, ok) => { if (ok && url === canon) fn() })
}

/**
 * Open one relay for a read that asks each relay on its own (sno-core/feed
 * `readEach`, the Shard Feed). False when it cannot be reached. Unlike
 * `queryRelays`, nothing waits on any other relay: one hung socket used to
 * hold every relay's question until it gave up (snocrash #22). The reader
 * bounds the wait (`connectMs`).
 */
export async function connectRelay(url: string): Promise<boolean> {
  try { await getPool().ensureRelay(url); return true } catch { return false }
}

/**
 * Answer an open relay's auth challenge for such a read, on the reader's own
 * auth allowance (`authMs`), not the connect's: an extension or a bunker may
 * be a person approving it, and the cyberspace relay gates reads.
 */
export function authForRead(url: string): Promise<void> {
  return authRelay(url)
}

/**
 * Subscribe to one relay for a feed read (sno-core/feed `Subscribe`). Events
 * are handed over as they land; EOSE and a close are reported as they come.
 * A CLOSED with auth-required: is answered with NIP-42 auth and asked once
 * more, as `askOne` does. nostr-tools' own EOSE timer is pushed far past any
 * deadline of ours (NOSTR_TOOLS_EOSE_MS), so "finished" always means the relay
 * said so.
 */
export function subscribeOne(url: string, filter: Filter | Filter[], handlers: OneHandlers): { close: () => void } {
  // SPEAKEASY MODE (lib/speakeasyRoute.ts routeReadOne): with none active, `url` is asked `filter`, as before.
  const asks = routeReadOne(url, filter, CYBERSPACE_RELAY)
  if (asks.length === 1 && asks[0].url === url && asks[0].filter === filter) return subscribeOneAt(url, filter, handlers)
  return subscribeAsks(asks, handlers)
}

type OneHandlers = { onevent: (ev: NostrEvent) => void; oneose: () => void; onclose: (reason?: string) => void }

/**
 * subscribeOne over the relays a speakeasy route asks, as one subscription:
 * every event handed over, EOSE once every one has sent its own, and closed
 * (the others too) when any one ends. Nothing to ask: EOSE at once.
 */
function subscribeAsks(asks: ReadAsk[], handlers: OneHandlers): { close: () => void } {
  let closed = false
  let eosed = 0
  const subs: Array<{ close: () => void }> = []
  const closeAll = (): void => {
    closed = true
    for (const sub of subs) sub.close()
  }
  if (asks.length === 0) {
    queueMicrotask(() => { if (!closed) handlers.oneose() })
    return { close: () => { closed = true } }
  }
  for (const ask of asks) {
    subs.push(subscribeOneAt(ask.url, ask.filter, {
      onevent: (ev) => { if (!closed) handlers.onevent(ev) },
      oneose: () => { if (!closed && ++eosed === asks.length) handlers.oneose() },
      onclose: (reason) => {
        if (closed) return
        noteSpeakeasyRefusal(ask.url, reason ?? '', 'read')
        closeAll()
        handlers.onclose(reason)
      },
    }))
  }
  return { close: () => { if (!closed) closeAll() } }
}

/** subscribeOne, of exactly this relay and this filter. */
function subscribeOneAt(url: string, filter: Filter | Filter[], handlers: OneHandlers): { close: () => void } {
  let closed = false
  let sub: OpenSub | null = null
  let authTried = false
  const open = (relay: AbstractRelay): void => {
    if (closed) return
    sub = relay.subscribe(Array.isArray(filter) ? filter : [filter], {
      onevent: (e) => { if (!closed) handlers.onevent(e as NostrEvent) },
      oneose: () => { if (!closed) handlers.oneose() },
      onclose: (reason) => {
        // Closed already: closing it again would take one more from the socket's count of operations.
        if (sub) clearTimeout(sub.eoseTimeoutHandle)
        sub = null
        if (closed) return
        if (/^auth-required:/i.test(reason) && !authTried) {
          authTried = true
          void challengeOf(relay as unknown as AuthRelay, MAX_WAIT_MS)
            .then(() => authOn(relay as unknown as AuthRelay, url))
            .then(() => open(relay), () => { if (!closed) handlers.onclose(reason) })
          return
        }
        handlers.onclose(reason)
      },
      eoseTimeout: NOSTR_TOOLS_EOSE_MS,
    }) as unknown as OpenSub
  }
  getPool().ensureRelay(url).then(open, () => { if (!closed) handlers.onclose('unreachable') })
  return {
    close: () => {
      if (closed) return
      closed = true
      if (sub) {
        clearTimeout(sub.eoseTimeoutHandle)
        try { sub.close() } catch { /* already closed */ }
      }
    },
  }
}

/**
 * Ask several relays at once, each on its own (its own connection, its own
 * auth, its own deadline), and settle as soon as the answers that matter are
 * in: when `primary` has answered and every relay of `waitFor` has answered
 * or given up, or `maxWait` after this question's first REQ went out with
 * `primary` answered, or when every relay has answered, or at `stop`,
 * whichever comes first. So once `primary` has answered, a relay of
 * `waitFor` costs at most `maxWait` from when the requests went out, however
 * slow its connection. The others are asked, and what they sent by then
 * counts, but nothing waits for them. A relay that has not answered by the
 * time this settles reads as unreachable ("no answer in time"). The others'
 * questions are left to end on their own timers, and an answer that comes
 * after is handed to `onLate`, so what it holds is not lost on the next
 * question; the questions of `waitFor` are closed.
 *
 * With `primary` not answering, every relay is waited for on its own timers,
 * as before: then nobody knows yet which answer will count. Without `stop`,
 * an outer backstop still ends the wait.
 *
 * Several filters are asked in one REQ per relay, answered by one EOSE: a
 * relay has answered all of them or none.
 */
export function queryEachSettled(
  relays: string[],
  filter: Filter | Filter[],
  maxWait: number,
  primary: string,
  waitFor: string[],
  opts: { onSent?: () => void; stop?: AbortSignal; onLate?: (answer: RelayAnswer) => void } = {},
): Promise<RelayAnswer[]> {
  const plan = plannedAsks(relays, filter)
  const urls = [...plan.keys()]
  const main = normalizeURL(primary)
  const held = new Set(waitFor.map((r) => normalizeURL(r)).filter((url) => urls.includes(url) && url !== main))
  // Not in by the end, with the signer holding its AUTH up: not read, rather than silent (review of #570).
  const unanswered = (url: string): RelayAnswer => signerHolds(url)
    ? { url, outcome: 'refused', reason: AUTH_STALLED, events: [] }
    : { url, outcome: 'unreachable', reason: 'no answer in time', events: [] }
  if (opts.stop?.aborted) return Promise.resolve(urls.map(unanswered))
  // `maxWait` to connect and authenticate, then `maxWait` from the moment
  // the REQ goes out (askOne answerMs).
  const deadline = Date.now() + maxWait
  const answers = new Map<string, RelayAnswer>()
  // Closes the questions of `waitFor` still open once this has settled.
  const done = new AbortController()
  let primaryAnswered = false
  // When this question's first REQ went out: the relays of `waitFor` are
  // waited for until `maxWait` after it, once `primary` has answered.
  let firstSent: number | undefined
  const onSent = (): void => { firstSent ??= Date.now(); opts.onSent?.() }
  let cap: ReturnType<typeof setTimeout> | undefined
  return new Promise((resolve) => {
    let settled = false
    const settle = (): void => {
      if (settled) return
      settled = true
      clearTimeout(backstop)
      clearTimeout(cap)
      opts.stop?.removeEventListener('abort', settle)
      done.abort()
      resolve(urls.map((url) => answers.get(url) ?? unanswered(url)))
    }
    opts.stop?.addEventListener('abort', settle, { once: true })
    // Only an outer bound: every relay ends on its own timers (its connect,
    // then its answer, timed from its REQ), and a busy main thread before the
    // REQ must not spend this.
    const backstop = setTimeout(settle, 4 * maxWait + 50)
    const enough = (): boolean => answers.size === urls.length || (primaryAnswered && [...held].every((url) => answers.has(url)))
    for (const url of urls) {
      const left = (): number => Math.max(0, deadline - Date.now())
      const ask: AskOptions = held.has(url) ? { answerMs: maxWait, onSent, stop: done.signal, decides: true } : { answerMs: maxWait, onSent, decides: true }
      // Each relay authenticates inside its own time, so one that is slow to
      // connect or whose signer is slow to answer holds nobody else.
      void Promise.race([authRelay(url), new Promise<void>((r) => setTimeout(r, left()))])
        .then(() => askOne(url, plan.get(url)!, deadline, ask))
        .then((answer) => {
          if (answer.outcome === 'refused') noteSpeakeasyRefusal(url, answer.reason, 'read')
          if (settled) { opts.onLate?.(answer); return }
          answers.set(url, answer)
          if (url === main && answer.outcome === 'answered') {
            primaryAnswered = true
            cap = setTimeout(settle, Math.max(0, (firstSent ?? Date.now()) + maxWait - Date.now()))
          }
          if (enough()) settle()
        })
    }
  })
}

/**
 * The relays in `relays` that will take a connection now. One that refuses is
 * skipped for DEAD_MS (never the canonical relay: noteRefused): every profile and contact lookup used to knock on it
 * again, and a relay that is down turned each lookup into a failed socket in
 * the console and a 3 s wait for nothing.
 */
async function reachable(relays: string[]): Promise<string[]> {
  const now = Date.now()
  const out: string[] = []
  await Promise.all(skipHung(relays).map(async (url) => {
    if ((deadUntil.get(url) ?? 0) > now) return
    try { await getPool().ensureRelay(url); out.push(url) } catch { noteRefused(url, now); noteSpeakeasyUnreachable(url) }
  }))
  return out
}

/**
 * Ask one relay on its own, handing over each event the moment it lands.
 * Its connection and its NIP-42 auth happen inside its own time, so a relay
 * that is slow to connect, or whose signer is slow to answer the challenge,
 * holds back no other relay: `query` authenticates every relay before asking
 * any of them, and resolves only when the slowest has answered, which is
 * what kept the Avatars list empty until the slowest relay's EOSE. `maxWait`
 * bounds the connect and auth, and then the answer, timed from the REQ
 * (askOne answerMs). With `skipDead`, a relay that refused a connection is
 * left alone for DEAD_MS, as queryAny does for the general relays.
 */
export async function askRelay(
  url: string,
  filter: Filter,
  onEvent: (ev: NostrEvent) => void,
  opts: { maxWait?: number; skipDead?: boolean } = {},
): Promise<RelayAnswer> {
  // SPEAKEASY MODE (lib/speakeasyRoute.ts routeReadOne): with none active, `url` is asked `filter`, as before.
  const asks = routeReadOne(url, filter, CYBERSPACE_RELAY)
  if (asks.length === 1 && asks[0].url === url && asks[0].filter === filter) return askRelayAt(url, filter, onEvent, opts)
  if (asks.length === 0) return { url: normalizeURL(url), outcome: 'answered', events: [] }
  const answers = await Promise.all(asks.map((a) => askRelayAt(a.url, a.filter, onEvent, opts)))
  return answers.length === 1 ? answers[0] : { ...answers[0], events: mergeAnswers(answers) }
}

/** askRelay, of exactly this relay and this filter. */
async function askRelayAt(
  url: string,
  filter: Filter | Filter[],
  onEvent: (ev: NostrEvent) => void,
  opts: { maxWait?: number; skipDead?: boolean } = {},
): Promise<RelayAnswer> {
  const maxWait = opts.maxWait ?? MAX_WAIT_MS
  const norm = normalizeURL(url)
  const deadline = Date.now() + maxWait
  const left = (): number => Math.max(0, deadline - Date.now())
  if (opts.skipDead) {
    if ((deadUntil.get(norm) ?? 0) > Date.now()) return { url: norm, outcome: 'unreachable', reason: 'recently unreachable', events: [] }
    try {
      await getPool().ensureRelay(norm, { connectionTimeout: Math.max(1_000, left()) })
    } catch (err) {
      noteRefused(norm, Date.now())
      return { url: norm, outcome: 'unreachable', reason: err instanceof Error ? err.message : 'connection failed', events: [] }
    }
  }
  await Promise.race([authRelay(norm), new Promise<void>((r) => setTimeout(r, left()))])
  const answer = await askOne(norm, filter, deadline, { answerMs: maxWait, onEvent })
  if (answer.outcome === 'refused') noteSpeakeasyRefusal(norm, answer.reason, 'read')
  return answer
}

/** askRelay across a set, every relay at once and on its own; resolves when each has answered or given up. */
export function askEach(
  relays: string[],
  filter: Filter,
  onEvent: (ev: NostrEvent) => void,
  opts: { maxWait?: number; skipDead?: boolean } = {},
): Promise<RelayAnswer[]> {
  const plan = plannedAsks(relays, filter)
  return Promise.all([...plan].map(([url, f]) => askRelayAt(url, f, onEvent, opts)))
}

/**
 * How queryAny may check what comes back: in the kept worker, each relay's answer apart (askChecked), and how.
 * `onAnswers`: told each relay's answer (a relay that would not take a connection as unreachable) and whether
 * the read was whole (answersWhole), before they merge: for a read that asks again for what it missed when a
 * relay did not answer (lib/references.ts). `late` as for ReadOptions.
 */
export interface AnyOptions { offThread?: boolean; check?: KeepOptions; onAnswers?: (answers: RelayAnswer[], whole: boolean) => void; late?: LateWindow }

/**
 * Whether a read's answers leave nothing out that the relays asked hold: the canonical relay answered, where it
 * was asked (troubleOf: everyone's bags and objects live there); otherwise every relay asked answered.
 */
export function answersWhole(answers: readonly RelayAnswer[]): boolean {
  const canon = answers.find((a) => a.url === normalizeURL(CYBERSPACE_RELAY))
  // SPEAKEASY MODE: the active speakeasy's answer counts as the canonical relay's does (troubleOf).
  const room = activeRelay()
  const speak = room ? answers.find((a) => a.url === room) : undefined
  if (speak && speak.outcome !== 'answered') return false
  return canon ? canon.outcome === 'answered' : answers.every((a) => a.outcome === 'answered')
}

/**
 * Query an explicit set, for the few things that live elsewhere (profiles,
 * contact lists). With `offThread`, the signatures of each relay's answer are
 * checked in the worker before the answers merge (askChecked), as `query`
 * checks a chain: a bag's references come back from here, and each landed with
 * a Schnorr check on the main thread (perf findings of 2026-12-06: 192 of kind
 * 33331 in 774 ms on the owner's phone). The same events are kept or dropped.
 */
export async function queryAny(given: string[], filter: Filter, maxWait?: number, opts: AnyOptions = {}): Promise<NostrEvent[]> {
  // SPEAKEASY MODE: who is asked (lib/speakeasyRoute.ts routeRead); with none active, `given` as it came.
  const relays = activeRelay() ? plannedUrls(given, filter) : given
  const up = await reachable(relays)
  const told = (answers: RelayAnswer[]): RelayAnswer[] => {
    if (!opts.onAnswers) return answers
    const asked = new Set(up.map((u) => normalizeURL(u)))
    const down: RelayAnswer[] = [...new Set(relays.map((r) => normalizeURL(r)))].filter((u) => !asked.has(u)).map((url) => ({ url, outcome: 'unreachable', reason: 'connection failed', events: [] }))
    const all = [...answers, ...down]
    try { opts.onAnswers(all, answersWhole(all)) } catch { /* a listener that throws loses nothing here */ }
    return answers
  }
  if (!up.length) { told([]); return [] }
  if (!opts.offThread) return mergeAnswers(told(await collect(up, filter, maxWait, { late: opts.late })))
  return mergeAnswers(told(await askChecked(up, filter, maxWait ?? MAX_WAIT_MS, { offThread: true, check: opts.check, late: opts.late })))
}

/** A live subscription across the configured relays; the returned function closes it. */
/**
 * The transport under the live registry: authenticate, then ask, and report
 * the relay ending the subscription so the registry can ask again.
 */
const liveTransport: Transport = {
  open: async (filter, handlers, onClose) => {
    // Who is asked what (lib/speakeasyRoute.ts routeRead): with no speakeasy active, every read relay the filter as given.
    const plan = plannedAsks(readRelaySet(), filter)
    const relays = [...plan.keys()]
    // Authenticate first where the relay gates; a live subscription opened on
    // an unauthed socket there is closed by the relay before it delivers
    // anything. Anywhere else it is signed in only when it says
    // "auth-required:" (onauth below).
    await authAll(skipHung(relays))
    if (relays.length === 0) return () => {}
    const params = {
      onevent: handlers.onEvent,
      oneose: handlers.onEose,
      onauth: authSign,
      // Fires once every relay in the set has ended it: for the one relay we
      // run on, once, and that is the socket dying under us.
      onclose: (reasons: { url: string; reason: string }[]) => {
        for (const r of reasons) noteSpeakeasyRefusal(r.url, r.reason, 'read')
        onClose(reasons.map((r) => r.reason).join('; '))
      },
    }
    const same = [...plan.values()].every((f) => f === filter)
    const room = activeRelay()
    if (room && plan.has(room) && plan.size > 1) return openSplit(plan, room, handlers, onClose)
    const sub = same
      ? getPool().subscribe(relays, filter, params)
      : getPool().subscribeMap([...plan].map(([url, f]) => ({ url, filter: f as Filter })), params)
    return () => sub.close()
  },
}

/**
 * SPEAKEASY MODE: a live feed asked of the speakeasy and of the main relays
 * at once, as two subscriptions: nostr-tools tells a close only once EVERY
 * relay of one has ended it, so the speakeasy's CLOSED (a refusal, the
 * speakeasy gone) would never be heard while a main relay kept the feed
 * open. Either one ending ends both, and the registry asks the whole feed
 * again. EOSE once both have sent theirs.
 */
function openSplit(plan: Map<string, Filter | Filter[]>, room: string, handlers: Handlers, onClose: (reason: string) => void): () => void {
  let ended = false
  let eosed = 0
  const subs: Array<{ close: () => void }> = []
  const end = (reasons: { url: string; reason: string }[]): void => {
    if (ended) return
    ended = true
    for (const r of reasons) noteSpeakeasyRefusal(r.url, r.reason, 'read')
    for (const sub of subs) sub.close()
    onClose(reasons.map((r) => r.reason).join('; '))
  }
  const part = (entries: Array<[string, Filter | Filter[]]>): { close: () => void } => getPool().subscribeMap(entries.map(([url, f]) => ({ url, filter: f as Filter })), {
    onevent: (ev: NostrEvent) => { if (!ended) handlers.onEvent(ev) },
    oneose: () => { if (!ended && ++eosed === 2) handlers.onEose?.() },
    onauth: authSign,
    onclose: end,
  })
  subs.push(part([...plan].filter(([url]) => url !== room)))
  subs.push(part([[room, plan.get(room)!]]))
  return () => { ended = true; for (const sub of subs) sub.close() }
}

// While the canonical relay's sign-in has failed, a feed it closed waits for
// the sign-in (onCanonicalSignIn, below) rather than asking again every 30 s.
const live = new LiveRegistry(liveTransport, () => signInFailed(CYBERSPACE_RELAY))

// A feed the canonical relay closed for want of AUTH waits out a backoff of up
// to 30 s. Signed in late, the socket then sat empty, the pool closed it as
// idle, and the feed reopened on a new socket with a new AUTH, one more
// request to a bunker (review of #600, round 2). It reopens on the sign-in.
onCanonicalSignIn(() => live.retryWaiting())

// SPEAKEASY MODE: entering one, switching, or EXIT closes every live
// subscription and asks it again whole of the new source: nothing from the
// one before stays open, and nothing is asked only since the last event seen
// there (lib/speakeasyRoute.ts).
onSpeakeasySwitch(() => live.restartAll())

/**
 * A live subscription that stays open for the life of its closer: reissued
 * after any close the relay makes, and on demand when the tab comes back.
 */
export function subscribe(
  filter: Filter,
  onEvent: (ev: NostrEvent) => void,
  onEose?: () => void,
): () => void {
  return live.subscribe(filter, { onEvent, onEose })
}

/**
 * Back from the background: every socket may be half-open, which looks
 * connected and delivers nothing. Drop them and reissue every live
 * subscription over fresh ones. Cheap, and only worth it after a real absence:
 * an alt-tab on a desktop is not an absence, so the caller says how long.
 */
export function resumeLive(): void {
  live.resumeAll(() => dropRelays(readRelaySet()))
  notifyResume()
}

/** Tell the resume listeners (catch-up reads after an absence). */
function notifyResume(): void {
  // A snapshot, not the live set (arkinox, 2026-10-11): a Set's iteration
  // visits what is added during it, and a listener that restarts its work by
  // unsubscribing and subscribing again (the agent DM reading does) would be
  // run again in this same pass, forever. That froze the tab on return from
  // the background and ended in Aw, Snap. One removed by an earlier listener
  // in this pass is still skipped, as the live set would skip it.
  for (const fn of [...resumeListeners]) {
    if (!resumeListeners.has(fn)) continue
    try { fn() } catch { /* one listener's failure is not the others' */ }
  }
}

const resumeListeners = new Set<() => void>()

/**
 * Be told whenever the connection is reissued: the network came back, the
 * tab returned from a real absence, or a probe found the socket dead. Self
 * sync uses it to ask again whether this identity has a chain, when the last
 * answer was "could not tell". Returns the unsubscribe.
 */
export function onResume(fn: () => void): () => void {
  resumeListeners.add(fn)
  return () => { resumeListeners.delete(fn) }
}

/** How long the tab must have been hidden before its return reissues the feeds. */
export const RESUME_AFTER_HIDDEN_MS = 15_000
/** How often the connection is asked whether it is really there. */
export const PROBE_EVERY_MS = 20_000
/** How long a probe waits for the relay's answer before calling the socket dead. */
export const PROBE_TIMEOUT_MS = 8_000
/** An id no event has: the probe wants only the relay's EOSE, never an event. */
const NO_SUCH_ID = '0'.repeat(64)

let hiddenAt: number | null = null
let probing = false

/**
 * Ask the relay for nothing and see whether it says so.
 *
 * A half-open socket is the case nothing else catches: the pool believes it
 * is connected, the browser's WebSocket reports open, and every write goes
 * into the void. The pool's own ping notices that and calls close(), but a
 * close on a half-open socket waits for a close handshake that never comes,
 * so the pool never learns the socket is dead and never ends the
 * subscriptions on it. This does not wait for the socket to admit anything:
 * a probe the relay does not answer in time is a dead connection, and the
 * feeds are reissued over fresh sockets. Only run while the pool thinks it
 * is connected; a connection the pool already knows is down is the registry's
 * own backoff path, and probing it would only reset that backoff.
 */
export async function probeLiveness(): Promise<'alive' | 'dead' | 'skipped'> {
  if (probing || live.list().length === 0 || !connected()) return 'skipped'
  // Not while the canonical relay waits on the signer, or the signer refused
  // it or let it run out: an unanswered probe drops the sockets, and each new
  // socket asks the signer for AUTH again, a request to a bunker every probe.
  // An AUTH the relay itself failed (a slow OK) does not stop the probe: a
  // half-open socket would then go unnoticed for the visit (review of #600).
  const canon = normalizeURL(CYBERSPACE_RELAY)
  if (authPending(canon) || (authFailed.get(canon)?.bySigner && relayGates(canon))) return 'skipped'
  return probeNow(PROBE_TIMEOUT_MS)
}

/**
 * Whether every one of `relays` with an open socket has shown its reads moving since `since` (lastMoved): busy,
 * not dead. One with no open socket (refused, or closed under the probe) is the pool's to handle, not a verdict. A relay answers one
 * socket's REQs one at a time, so a probe sent behind a chain's pages (500 moves, about 4 MB each) waits for all of
 * them, and on a home link that is longer than the probe's wait. Taken for dead, the socket was replaced, the reads
 * began again, and the next probe waited behind them too: a new socket every 20 s, and a friend's chain read and
 * live watch never finished (the owner, 2026-12-09: "after my chain settles, i cant spectate my friend and get his
 * latest events"). A half-open socket sends nothing and a stuck one only live events, so both are still found.
 */
function heardSince(relays: string[], since: number): boolean {
  const open = relays.map((u) => normalizeURL(u)).filter((u) => framedSocket.get(u)?.readyState === 1)
  return open.length > 0 && open.every((u) => busySince(u, since))
}

/** Whether this relay's socket is open and has shown its reads moving (lastMoved) since `since`: busy behind a long answer, not dead. */
function busySince(url: string, since: number): boolean {
  const u = normalizeURL(url)
  return framedSocket.get(u)?.readyState === 1 && (lastMoved.get(u) ?? -Infinity) >= since
}

/** Ask the relays in use for nothing; 'dead' (and the feeds reissued) when they neither say so within `ms` nor send anything at all. */
async function probeNow(ms: number): Promise<'alive' | 'dead'> {
  probing = true
  try {
    const relays = skipHung(relaySet())
    const sent = Date.now()
    const answered = await new Promise<boolean>((resolve) => {
      let settled = false
      const done = (ok: boolean): void => { if (!settled) { settled = true; resolve(ok) } }
      const timer = setTimeout(() => done(false), ms)
      const sub = getPool().subscribe(relays, { ids: [NO_SUCH_ID] }, {
        onevent: () => {},
        oneose: () => { clearTimeout(timer); done(true); sub.close() },
        onclose: () => { clearTimeout(timer); done(false) },
        onauth: authSign,
        maxWait: ms,
      })
    })
    if (answered) return 'alive'
    // Frames already queued behind a busy main thread get their turn before the verdict.
    await new Promise<void>((r) => setTimeout(r, 0))
    if (heardSince(relays, sent)) return 'alive'
    resumeLive()
    return 'dead'
  } finally {
    probing = false
  }
}

/** How long a tab's return gives the canonical socket in hand to answer before it is replaced. */
export const RETURN_PROBE_MS = 3_000

/**
 * Back from a real absence: the sockets in hand may be half-open, or fine.
 * Replaced unasked, every return of 15 s or more was a new canonical socket,
 * so a new AUTH and one more prompt on a bunker, with nothing wrong (the
 * real-bunker run, 2026-11-04). A canonical socket signed in now, or one the
 * canonical relay does not need signed in (relayGates), is asked for nothing
 * first and kept if it answers within RETURN_PROBE_MS; one that does not is
 * replaced as before, a few seconds later. One that needs a sign-in it does
 * not have (its AUTH failed or is waiting) is replaced at once, as before, so
 * the return can sign in afresh.
 */
export function resumeIfDead(): void {
  if (probing) return
  const canon = normalizeURL(CYBERSPACE_RELAY)
  const socket = socketOf(canon)
  // Signed in as far as it needs to be: signed in, or the canonical relay does not gate (relayGates).
  const signedInNow = !!socket?.connected && (!relayGates(canon) || (!!socket.challenge && authedFor.get(canon) === socket.challenge))
  if (!signedInNow || !connected() || authPending(canon) || authFailed.has(canon)) { resumeLive(); return }
  // Kept: the catch-up reads an absence calls for still run, over it.
  void probeNow(RETURN_PROBE_MS).then((r) => { if (r === 'alive') notifyResume() })
}

/**
 * Watch the tab's visibility and the network, and keep asking the connection
 * whether it is there; resume the feeds when any of them says it is not.
 */
export function watchConnectivity(on: TabEvents = { doc: document, win: window }): () => void {
  const onVisibility = (): void => {
    if (on.doc.visibilityState === 'hidden') { hiddenAt = Date.now(); return }
    if (hiddenAt !== null && Date.now() - hiddenAt >= RESUME_AFTER_HIDDEN_MS) {
      // A device coming back may have half-open sockets, so what timed out was not the relay's doing.
      forgetHung()
      resumeIfDead()
    }
    hiddenAt = null
  }
  const onOnline = (): void => { forgetHung(); resumeLive() }
  // Not while hidden: a background tab's timers are throttled anyway, and the
  // return is handled above.
  const tick = (): void => { if (on.doc.visibilityState === 'visible') void probeLiveness() }
  on.doc.addEventListener('visibilitychange', onVisibility)
  on.win.addEventListener('online', onOnline)
  const interval = setInterval(tick, PROBE_EVERY_MS)
  return () => {
    on.doc.removeEventListener('visibilitychange', onVisibility)
    on.win.removeEventListener('online', onOnline)
    clearInterval(interval)
  }
}

/** What watchTabReturn listens to: the page's document and window, or a test's stand-ins. */
export interface TabEvents {
  doc: EventTarget & { readonly visibilityState: string }
  win: EventTarget
}

/**
 * The tab is back (visible again, shown from the back-forward cache, or
 * focused): `onBack` every time (App.tsx: the signer's sockets, the payment
 * check). A relay's AUTH that the signer refused or let run out is asked
 * again only after a real absence, the tab hidden RESUME_AFTER_HIDDEN_MS or
 * restored from the cache, and never on focus alone. An extension's popup
 * takes the focus and gives it back when DENY closes it, so asking again on
 * focus was the next popup at once: 426 in 20 s (review of #600, round 2). A
 * DENY stands for the visit until the person acts: RETRY, a sign-in, another
 * signer, or leaving the tab and coming back. Returns the unsubscribe.
 */
export function watchTabReturn(onBack: () => void, on: TabEvents = { doc: document, win: window }): () => void {
  let hiddenSince: number | null = on.doc.visibilityState === 'hidden' ? Date.now() : null
  const back = (e: Event): void => {
    if (on.doc.visibilityState === 'hidden') { hiddenSince ??= Date.now(); return }
    const away = (hiddenSince !== null && Date.now() - hiddenSince >= RESUME_AFTER_HIDDEN_MS)
      || (e.type === 'pageshow' && (e as Event & { persisted?: boolean }).persisted === true)
    hiddenSince = null
    onBack()
    // After onBack has dropped the signer's old sockets, so the request goes out over fresh ones.
    if (away) setTimeout(() => retryFailedAuth(undefined, 'back'), 0)
  }
  on.doc.addEventListener('visibilitychange', back)
  on.win.addEventListener('pageshow', back)
  on.win.addEventListener('focus', back)
  return () => {
    on.doc.removeEventListener('visibilitychange', back)
    on.win.removeEventListener('pageshow', back)
    on.win.removeEventListener('focus', back)
  }
}

if (import.meta.env.DEV && typeof window !== 'undefined') {
  ;(window as unknown as { __live: LiveRegistry; __pool: () => AbstractSimplePool; __resumeLive: () => void }).__live = live
  ;(window as unknown as { __pool: () => AbstractSimplePool }).__pool = getPool
  ;(window as unknown as { __resumeLive: () => void }).__resumeLive = resumeLive
  ;(window as unknown as { __probeLiveness: () => Promise<string> }).__probeLiveness = probeLiveness
}

/**
 * Whether any configured relay is currently connected, as far as the pool
 * knows. The pool files relays under normalized URLs (a trailing slash on a
 * bare host), so the lookup normalizes too; compared raw, this was never true.
 */
export function connected(): boolean {
  const status = pool?.listConnectionStatus()
  if (!status) return false
  return relaySet().some((r) => status.get(normalizeURL(r)))
}
