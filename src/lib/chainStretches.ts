/**
 * chainStretches.ts - one relay's copy of one chain, read newest first, several questions at once.
 *
 * A plain chain read (chains.ts gatherChain) asks one page, waits for it, and asks the page before the oldest move it
 * got. A long chain is a lot of bytes (12,314 moves were 81 MB on 2026-12-21, about 7 KB a move, most of it the hop's
 * `mp` tag), and one socket of the canonical relay carried them at 1.3 to 1.9 MB/s: 56 s, of which only 5 s was round
 * trips. Several sockets carried more (relay.ts SIDE_LANES says how many are used). So the reader here cuts the time before the first page into windows,
 * each about a page wide by the moves per second just seen, and asks several windows at once, always the newest one
 * nobody has read yet: what is in hand grows back from the head, which is what a viewer wants first.
 *
 * It decides nothing about the chain. A window whose answer was full (it held more than was asked for) is asked again
 * from the oldest move it brought; one the relay did not answer is asked again; and what is still missing at the end
 * (a relay that lost a stretch, or sends fewer than it was asked for) is a hole by the chain's links, which the caller
 * looks for and fills as every chain read does (chains.ts fetchNewestFirst).
 *
 * Pure: the way of asking is handed in, so it is tested without a socket.
 */

import type { Filter } from 'nostr-tools/filter'
import type { NostrEvent } from './events'
import type { RelayAnswer } from './relayOutcome'

/** The first page: small, so there is something to show at once and the link is measured. */
export const FIRST_STRETCH = 50
/** The most one question asks for: only for a single second that holds more than a page (the relay's own cap). */
export const SECOND_LIMIT = 500
/** A page is planned to come back this full, so few windows need a second question. */
const FILL = 0.8
/** How much wider the next window may be than the last: a quiet stretch is crossed in a few steps, a burst is not overshot far. */
const WIDEN = 8
/** Questions one relay may leave unanswered before the reader gives up on it. A relay that never answered gets one. */
const MAX_FAILS = 3
/** How long nothing is asked after a question went unanswered, for each one in a row: a relay in trouble, or one counting connections, is given room. */
export const FAIL_PAUSE_MS = 2_000

/** A stretch of time not read yet, both ends inclusive. No `since`: back to the start of the chain. */
interface Span { since?: number; until?: number; limit?: number; probe?: number }

export interface StretchRead {
  /** One question, on side socket `lane` (0 and up). Its events must already be checked. */
  ask: (f: Filter, lane: number) => Promise<RelayAnswer>
  /** The chain's filter: kind, author and genesis. */
  base: Filter
  /** The spawn's second: nothing older is windowed, the last window is open-ended instead. */
  spawnAt: number
  /** Whether an event is the chain's first move, so nothing older is left. */
  isFirst: (ev: NostrEvent) => boolean
  /** Moves a page asks for. */
  page: number
  /** How many questions may be out at once now, given how long the first page took (null before it landed). */
  lanes: (firstMs: number | null) => number
  maxPages: number
  /** True when nobody wants the rest. */
  stopped: () => boolean
  onEvents: (events: NostrEvent[]) => void
  now?: () => number
  /** Runs `then` after `ms`. */
  later?: (then: () => void, ms: number) => void
}

/** One relay's copy being read. */
export interface StretchReader {
  /**
   * Resolves true when the relay answered for every second of the chain, false when it did not or the read was stopped.
   * Asked again after false, it goes on from what is still unread. Never rejects.
   */
  read: () => Promise<boolean>
}

/** The filter's part of a span. */
const bounds = (s: Span): Partial<Filter> => ({ ...(s.since !== undefined ? { since: s.since } : {}), ...(s.until !== undefined ? { until: s.until } : {}) })

/** The whole read, once (StretchReader `read`). */
export const readNewestFirst = (r: StretchRead): Promise<boolean> => stretchReader(r).read()

export function stretchReader(r: StretchRead): StretchReader {
  const now = r.now ?? Date.now
  const later = r.later ?? ((then: () => void, ms: number): void => { setTimeout(then, ms) })
  const seen = new Set<string>()
  /** Not read yet, newest first. */
  const todo: Span[] = [{ limit: Math.min(FIRST_STRETCH, r.page) }]
  const freeLanes: number[] = []
  let made = 0
  let page = r.page
  /** Seconds a window spans, once a page has said how dense the chain is there. */
  let width: number | null = null
  let firstMs: number | null = null
  let out = 0
  let asked = 0
  let fails = 0
  let answered = false
  let over = false
  /** Nothing is asked until the pause after an unanswered question ends. */
  let pausing = false
  /** The last read was given up on: the next begins with a pause. */
  let gaveUp = false
  /** How many it sends at once is known: a whole page came, or `page` was lowered to it. A shorter answer held no more than it brought. */
  let sendsPages = false
  /** The most a window came back with, short of a page, and the windows that brought just that many (recheck). */
  let most = 0
  let atMost: Span[] = []

  const put = (s: Span): void => {
    if (s.since !== undefined && s.until !== undefined && s.since > s.until) return
    const at = todo.findIndex((t) => (t.until ?? Infinity) < (s.until ?? Infinity))
    if (at < 0) todo.push(s)
    else todo.splice(at, 0, s)
  }

  /** The newest span, cut to about a page when more than that is left in it. */
  const next = (): Span => {
    const s = todo.shift() as Span
    // One question at a time needs no windows: each page goes back from the last, as a plain read does.
    if (width === null || r.lanes(firstMs) < 2 || s.until === undefined || s.probe !== undefined || s.limit !== undefined) return s
    const since = s.until - Math.max(1, Math.round(width)) + 1
    if (since <= (s.since ?? r.spawnAt)) return s
    put({ ...(s.since !== undefined ? { since: s.since } : {}), until: since - 1 })
    return { since, until: s.until }
  }

  /**
   * A relay that never sent a whole page may send no more than `most` at once, and then the windows that brought just
   * that many were cut off without a word. What they left out may be on another relay too, where the links show no hole,
   * while a fork in it is on this one only: so those are asked for what is before their oldest move before the chain
   * counts as read. `probe`: whether there is anything before is still the question; else it is known, and they are read on.
   */
  const recheck = (probe: boolean): void => {
    for (const s of atMost.splice(0)) put(probe ? s : { since: s.since, until: s.until })
  }

  const landed = (s: Span, limit: number, a: RelayAnswer): void => {
    let fresh = 0
    let oldest = Infinity
    let newest = -Infinity
    let first = false
    for (const e of a.events) {
      if (!seen.has(e.id)) { seen.add(e.id); fresh++ }
      if (e.created_at < oldest) oldest = e.created_at
      if (e.created_at > newest) newest = e.created_at
      if (r.isFirst(e)) first = true
    }
    if (fresh > 0) r.onEvents(a.events)
    const n = a.events.length
    if (a.outcome !== 'answered') {
      fails++
      if (a.outcome === 'refused' || !answered || fails >= MAX_FAILS) { over = true; gaveUp = true }
      // Cut off: what came is the newest of the window (a relay sends newest first), so the rest is before it.
      put(n > 0 ? { ...(s.since !== undefined ? { since: s.since } : {}), until: oldest } : s)
      return
    }
    answered = true
    fails = 0
    // The relay sent fewer than it was asked for, and had more: that is all it ever sends at once.
    if (s.probe !== undefined && fresh > 0) {
      page = Math.max(1, Math.min(page, s.probe))
      sendsPages = true
      recheck(false)
    }
    if (n >= r.page) { sendsPages = true; atMost = [] }
    // Asked for more than the relay turned out to send, before that was known: as much as it sends is a full answer.
    if (s.limit === undefined) limit = Math.min(limit, page)
    if (n > 0) {
      const full = n >= limit
      const from = full || s.since === undefined ? oldest : s.since
      const span = Math.max(1, (s.until ?? newest) - from + 1)
      const fit = (span * page * FILL) / n
      width = Math.max(1, width === null ? fit : Math.min(fit, width * WIDEN))
    } else if (width !== null) width *= WIDEN
    // Nothing there, or the chain's first move is in and the answer was not cut: nothing is left of this window.
    if (n < limit && (n === 0 || first)) return
    if (n < limit && s.since !== undefined && s.limit === undefined) {
      const left = { since: s.since, until: oldest, probe: n }
      if (s.probe !== undefined) { if (fresh > 0) put({ since: s.since, until: oldest }) }
      else if (sendsPages) return
      else if (n > most) { most = n; atMost = [left] }
      else if (n === most) atMost.push(left)
      return
    }
    const rest = s.since !== undefined ? { since: s.since } : {}
    if (n >= limit) {
      if (oldest !== s.until) put({ ...rest, until: oldest })
      // A second that holds more than a page: asked once for as much as a relay sends, then left to the links.
      else {
        if (limit < SECOND_LIMIT) put({ since: oldest, until: oldest, limit: SECOND_LIMIT })
        put({ ...rest, until: oldest - 1 })
      }
      return
    }
    // An open window, not full: either the relay's own cap is smaller than the page, or there is nothing before it.
    if (s.since === undefined && fresh > 0) put({ until: oldest, probe: n })
  }

  const read = (): Promise<boolean> => new Promise((resolve) => {
    over = false
    fails = 0
    const pause = (ms: number): void => {
      pausing = true
      later(() => { pausing = false; pump() }, ms)
    }
    const pump = (): void => {
      if (r.stopped()) over = true
      while (!over && !pausing && todo.length > 0 && asked < r.maxPages && out < Math.max(1, r.lanes(firstMs))) {
        // Nothing beside the first page, nor beside a look at whether the relay caps its answers: both say how to ask the rest.
        if (out > 0 && (width === null || todo[0].probe !== undefined)) break
        const s = next()
        const limit = s.limit !== undefined ? s.limit : page
        const lane = freeLanes.pop() ?? made++
        const at = now()
        out++
        asked++
        void r.ask({ ...r.base, ...bounds(s), limit }, lane)
          .catch((err): RelayAnswer => ({ url: '', outcome: 'unreachable', reason: String(err), events: [] }))
          .then((a) => {
            out--
            freeLanes.push(lane)
            if (firstMs === null) firstMs = now() - at
            // Given up on meanwhile or not, what came is kept, and what it left out is still to be read.
            if (!r.stopped()) landed(s, limit, a)
            if (a.outcome !== 'answered' && !over && !pausing) pause(FAIL_PAUSE_MS * fails)
            pump()
          })
      }
      if (out === 0 && !over && todo.length === 0 && atMost.length > 0) { recheck(true); pump(); return }
      if (out === 0 && !pausing && (over || todo.length === 0 || asked >= r.maxPages)) resolve(!over && todo.length === 0)
    }
    if (gaveUp) { gaveUp = false; pause(FAIL_PAUSE_MS * MAX_FAILS) } else pump()
  })
  return { read }
}
