/**
 * tape.ts: reading Cyberspace's history forward, for Cyberspace TV.
 *
 * Relays answer "the newest N before this time", and a tape has to be played
 * oldest first, so the history is read in windows of time, each asked for
 * whole: a window that comes back full is halved and asked again, an empty
 * one is doubled for the next, so a busy afternoon is read in minutes and a
 * quiet week in one question. Dead air is skipped by the same doubling: the
 * reader never waits on it, it just asks for a longer stretch.
 *
 * Each relay's answer is judged on its own (as lib/secrets/rescan.ts does):
 * a relay caps how many events one filter returns at a number of its own and
 * says nothing, so an answer of CAP_SUSPECT or more from any relay counts as
 * full. A window no relay answered is not read at all, and is asked again:
 * it is never taken for an empty stretch of history (review of #370).
 */

import { coordToXyz, hexToCoord } from 'cyberspace-core'
import { ACTION_KIND, parseAction, type NostrEvent } from '../events'
import type { Filter } from 'nostr-tools'
import { mergeAnswers, type RelayAnswer } from '../relayOutcome'
import { HIDDEN_KIND, OBJECT_KIND, heightHint, readBagContents } from '../hidden'
import { fromPayload } from 'sno-core/shards'
import { parseHint } from '../hint'
import { COMMENT_KIND, PLACEHOLDER, parseComment } from '../comments'
import { AVATAR_KIND, avatarShard } from '../avatar'
import { REACTION_KIND, parseReaction } from '../social'
import type { Beat, LayerMark, TapeItem } from './director'
import { LAYER_KIND, layerShape } from '../terrain/blockLayer'
import { BLUEPRINT_RECORD_KIND, TITLE_MAX, readRecord } from '../blueprint/format'
import { cleanText } from './text'
import { noBroadcast } from '../noBroadcast'

/**
 * The first second of Cyberspace v2 on the relays: the earliest v2 spawn on
 * cyberspace.nostr1.com, 2026-08-23 03:26:47 UTC (measured 2026-10-18).
 * Everything before it is v1 tape, whose kind 3333 carried a
 * `["version", "1"]` tag and actions of its own (drift, noop).
 */
export const V2_EPOCH = 1787455607

/** Most events asked for in one window. */
export const WINDOW_LIMIT = 500
/**
 * An answer this long from one relay may be its cap rather than everything
 * it has (rescan.ts CAP_SUSPECT): the window is halved and asked again.
 */
export const CAP_SUSPECT = 100
/** The first window, and the bounds a window is kept within, in seconds. */
export const FIRST_WINDOW_S = 30 * 60
export const MIN_WINDOW_S = 30
export const MAX_WINDOW_S = 14 * 24 * 60 * 60

/** One question to every relay, each relay's answer kept (lib/relay queryEach). */
export type Ask = (filter: Filter) => Promise<RelayAnswer[]>

/** No relay answered: the question has to be asked again. */
export class TapeUnanswered extends Error {
  constructor() { super('no relay answered') }
}

/** The events of a question's answers, and whether any relay's answer may have been cut off. Throws when no relay answered. */
export function readAnswers(answers: RelayAnswer[]): { events: NostrEvent[]; full: boolean } {
  const answered = answers.filter((a) => a.outcome === 'answered')
  if (answered.length === 0) throw new TapeUnanswered()
  return { events: mergeAnswers(answers), full: answers.some((a) => a.events.length >= CAP_SUSPECT) }
}

/** Most pages read backwards for one whole-kind question (stats). */
export const MAX_PAGES = 50

/**
 * Every event a filter matches, paged backwards in time with `until` while
 * any relay's answer may have been cut off.
 */
export async function askAll(ask: Ask, filter: Filter): Promise<NostrEvent[]> {
  const byId = new Map<string, NostrEvent>()
  let until = filter.until
  for (let page = 0; page < MAX_PAGES; page++) {
    const { events, full } = readAnswers(await ask({ ...filter, limit: WINDOW_LIMIT, ...(until !== undefined ? { until } : {}) }))
    let fresh = 0
    for (const e of events) if (!byId.has(e.id)) { byId.set(e.id, e); fresh++ }
    if (!full || fresh === 0 || events.length === 0) break
    until = Math.min(...events.map((e) => e.created_at))
  }
  return [...byId.values()]
}

/**
 * A movement event as a beat, or null for anything that is not one, and for
 * one its publisher asked not to be broadcast (spec §8.13, lib/noBroadcast):
 * a tutorial's moves. Its chain is the same chain; TV jumps over the tagged
 * stretch, and the next untagged move starts a shot of its own from where
 * that stretch left the avatar (TapeReader marks it, Beat `afterHidden`;
 * director.ts Director.add).
 */
export function beatOf(ev: NostrEvent): Beat | null {
  if (ev.kind !== ACTION_KIND) return null
  if (noBroadcast(ev)) return null
  // v1 is another tape: its own actions, its own space.
  if (ev.tags.some((t) => t[0] === 'version')) return null
  const action = parseAction(ev)
  // A game's own actions move nobody in cyberspace (§8.11): not on the tape.
  if (!action || action.type === 'other' || action.role === 'broken') return null
  let from = { position: action.position, plane: action.plane as number }
  // An exit's `c` is where the game left off, which is the game's business
  // and not a place in cyberspace (events.ts parseAction): it starts where it lands.
  if (action.prevCoordHex && action.role !== 'exit') {
    try {
      const c = coordToXyz(hexToCoord(action.prevCoordHex))
      from = { position: { x: c.x, y: c.y, z: c.z }, plane: c.plane }
    } catch { /* an unreadable c: it starts where it lands */ }
  }
  return { id: ev.id, pubkey: ev.pubkey, at: ev.created_at, action, from }
}

/**
 * The kinds a comment on the tape answers: a move (kind 3333, public words)
 * or a bag (33330, words sealed to its region). The relay holds comments of
 * every other app as well (2026-10-18: 23 on moves and 19 on bags of 855),
 * which are not cyberspace's to show.
 */
export const COMMENTED_KINDS = [String(ACTION_KIND), String(HIDDEN_KIND)]

/**
 * The kinds a reaction on the tape answers: a shard item inside a bag (3330,
 * which only those who found it could react to) or a move. The relay's
 * reactions are almost all other apps' (2026-10-18: 8 of 3,544 on shards).
 */
export const REACTED_KINDS = ['3330', String(ACTION_KIND)]

/**
 * A bag, a public object, a cyberspace comment, a new avatar or a reaction to
 * a shard or a move as a tape item; null for anything else, and for any of
 * them its publisher asked not to be broadcast (spec §8.13). A comment or a
 * reaction ON a tagged event is not tagged itself, and plays.
 */
export function itemOf(ev: NostrEvent): TapeItem | null {
  if (noBroadcast(ev)) return null
  const base = { id: ev.id, pubkey: ev.pubkey, at: ev.created_at }
  if (ev.kind === HIDDEN_KIND) {
    const h = heightHint(ev)
    const height = h !== null && h <= 85 ? h : null
    // What its author chose to say is inside (lib/hidden.ts bagContentsTags).
    const said = readBagContents(ev.tags)
    return { kind: 'bag', ...base, height, hint: parseHint(ev.tags, height ?? 0), money: said.money, nft: said.nft, counts: said.counts }
  }
  if (ev.kind === OBJECT_KIND) {
    // A sealed object (hidden by reference, or for sale) is not public.
    if (ev.tags.some((t) => t[0] === 'encrypted')) return null
    const d = ev.tags.find((t) => t[0] === 'd')?.[1]
    if (!d || d === 'avatar') return null
    // One that does not read as a shard would be a product shot of nothing.
    try { if (!fromPayload(JSON.parse(ev.content), `${ev.pubkey}:${d}`)) return null } catch { return null }
    return { kind: 'object', ...base, event: ev }
  }
  if (ev.kind === BLUEPRINT_RECORD_KIND) {
    // Checked as a reader checks it (DECK-0010 §5.4); its name and what a finder sees, never the prize.
    const r = readRecord(ev as Parameters<typeof readRecord>[0])
    if (!r) return null
    return { kind: 'blueprint', ...base, title: cleanText(r.title, TITLE_MAX) || 'blueprint', size: [r.sheet.size.x, r.sheet.size.y, r.sheet.size.z], cells: r.cells }
  }
  if (ev.kind === AVATAR_KIND) {
    // An empty avatar clears it: nothing to show.
    return avatarShard(ev) ? { kind: 'avatar', ...base, event: ev } : null
  }
  if (ev.kind === REACTION_KIND) {
    const r = parseReaction(ev)
    if (!r || r.targetKind === null || !REACTED_KINDS.includes(String(r.targetKind))) return null
    // A custom emoji's code reads as a word; anything long is cut, by whole
    // characters, and nothing invisible gets through (lib/tv/text.ts).
    const content = r.content === '+' ? '♥' : cleanText(r.content, 16) || '♥'
    return { kind: 'reaction', ...base, content, on: r.targetKind === ACTION_KIND ? 'move' : 'shard' }
  }
  if (ev.kind === COMMENT_KIND) {
    const k = ev.tags.find((t) => t[0] === 'K')?.[1]
    if (!k || !COMMENTED_KINDS.includes(k)) return null
    const c = parseComment(ev)
    if (!c) return null
    const sealed = c.ciphertext !== null || c.preview === PLACEHOLDER
    const about = ev.tags.find((t) => t[0] === 'P')?.[1] ?? null
    const text = sealed ? null : cleanText(c.preview)
    // Public words that were all invisible: nothing to print, and not sealed.
    if (text === '') return null
    return { kind: 'comment', ...base, on: k === String(ACTION_KIND) ? 'move' : 'bag', text, about }
  }
  return null
}

/**
 * A block layer (kind 33339) as a mark for the director (Director.addLayer):
 * its author is its `p` tag, never the builder key that signed it. Null for
 * anything else, for a layer not shaped as §5.1 says, and for one tagged
 * not to be broadcast. Only what its tags say: nothing is decrypted here.
 */
export function layerOf(ev: NostrEvent): LayerMark | null {
  if (ev.kind !== LAYER_KIND || noBroadcast(ev)) return null
  const shape = layerShape(ev)
  if (!shape) return null
  return { id: ev.id, pubkey: shape.author, at: ev.created_at, lookupId: shape.lookupId }
}

/** The most block layers asked for in one window; an answer this long, or cut off, gives none (TapeReader.layersIn). */
export const LAYER_LIMIT = 50
/** The shortest span a cut-off layer answer is asked again over, seconds, and the most layer questions one window asks. */
export const LAYER_MIN_SPAN_S = 60
export const LAYER_MAX_ASKS = 32
/** The most layer questions the tape asks in a minute, across windows (the window's own first question included); past it, no layers (fail closed). */
export const LAYER_ASKS_PER_MIN = 60
/** How many authors the tape remembers for its layer question. */
export const TAPE_AUTHORS_KEPT = 200

/** Signing order, ties by id, so two readers of the same tape agree. */
export function bySigning(a: { at: number; id: string }, b: { at: number; id: string }): number {
  return a.at - b.at || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0)
}

/**
 * Reads the tape forward from `from`. Each `next()` reads one window and
 * gives its beats in signing order, plus how far the tape has now been read;
 * `readTo` reaching `now` means the tape has caught up with the present.
 */
export class TapeReader {
  /** Every second before this has been read. */
  readTo: number
  /**
   * The tape reached the present. Latched: a tape ends where it caught up,
   * rather than polling the live edge every second after (review of #370).
   */
  caughtUp = false
  private span = FIRST_WINDOW_S

  private kinds: number[]
  /** The moves left off the tape so far, asked not to be broadcast (spec §8.13): a move shown whose previous is one of them is marked `afterHidden`. */
  private hiddenIds = new Set<string>()

  /** The authors the tape has shown a move of, lately seen last (TAPE_AUTHORS_KEPT): only their block layers are asked for. */
  private authors = new Map<string, true>()

  /**
   * `withItems` false reads moves only; `withLayers` reads block layers too
   * (TERRAIN on TV: store/useTvTerrain.ts tvTerrainOn). `layerBudget` and
   * `clockMs` bound the layer questions to so many a minute (tests).
   */
  constructor(from: number, private ask: Ask, private now: () => number = () => Math.floor(Date.now() / 1000), private withItems = true, private withLayers = false, private layerBudget = LAYER_ASKS_PER_MIN, private clockMs: () => number = () => Date.now()) {
    this.readTo = from
    // Blueprint records only where TERRAIN plays on TV (its NEW BLUEPRINT card).
    this.kinds = withItems ? [ACTION_KIND, HIDDEN_KIND, OBJECT_KIND, AVATAR_KIND, ...(withLayers ? [BLUEPRINT_RECORD_KIND] : [])] : [ACTION_KIND]
  }

  /** How many authors the tape remembers for its layer question (tests). */
  authorsHeld(): number {
    return this.authors.size
  }

  /**
   * A window's block layers by authors the tape has shown a move of (this
   * window's included), from the window's layer answer: a question of its
   * own (at most LAYER_LIMIT), so a busy stretch of layers never halves the
   * tape's windows. An answer that may be cut off is asked again, the layer
   * question alone, over halves of its span (one at a time, down to
   * LAYER_MIN_SPAN_S, at most LAYER_MAX_ASKS questions a window and
   * LAYER_ASKS_PER_MIN a minute across windows): a long quiet window holds
   * days of layers. A span still cut off at the smallest,
   * or past the budget, gives no layers (fail closed: a layer left out is
   * only a BUILDING beat not played, never a wrong one), and so does a
   * layer question no relay answered: the window's moves play all the same.
   *
   * The question names no authors (`#p`): it is asked alongside the
   * window's other questions, before the window's moves are known, since a
   * question asked after them doubled every window's wait and held TV's
   * picture between shots (tvDwell's slow-relay test, 300 ms allowed, 2.6 s
   * measured). The authors are applied here instead.
   */
  private async layersOf(answers: RelayAnswer[] | null, since: number, until: number): Promise<LayerMark[]> {
    if (!answers) return []
    const events = await this.layerEvents(answers, since, until, { asks: LAYER_MAX_ASKS })
    const out: LayerMark[] = []
    for (const ev of events) {
      const m = layerOf(ev)
      if (m && this.authors.has(m.pubkey)) out.push(m)
    }
    return out.sort(bySigning)
  }

  /** A span's layer events from `answers` (or a new question when null), halved while cut off (layersOf); none where it cannot be read whole. */
  private async layerEvents(answers: RelayAnswer[] | null, since: number, until: number, budget: { asks: number }): Promise<NostrEvent[]> {
    let r: { events: NostrEvent[]; full: boolean }
    if (!answers && !this.spendLayerAsk()) return []
    try { r = readAnswers(answers ?? await this.ask({ kinds: [LAYER_KIND], since, until, limit: LAYER_LIMIT })) } catch { return [] }
    if (!r.full && r.events.length < LAYER_LIMIT) return r.events
    if (until - since + 1 < 2 * LAYER_MIN_SPAN_S || budget.asks < 2) return []
    budget.asks -= 2
    // One half, then the other: never more than one re-ask at a time, so a busy stretch never floods the relay.
    const mid = Math.floor((since + until) / 2)
    const a = await this.layerEvents(null, since, mid, budget)
    const b = await this.layerEvents(null, mid + 1, until, budget)
    return [...a, ...b]
  }

  /** When the layer questions of the last minute were asked (ms), across windows (LAYER_ASKS_PER_MIN). */
  private layerAsked: number[] = []

  /** Whether one more layer question fits this minute's budget; counted when it does. */
  private spendLayerAsk(): boolean {
    const now = this.clockMs()
    while (this.layerAsked.length && now - this.layerAsked[0] >= 60_000) this.layerAsked.shift()
    if (this.layerAsked.length >= this.layerBudget) return false
    this.layerAsked.push(now)
    return true
  }

  /** The next window's beats. Throws TapeUnanswered, without moving on, when no relay answered. */
  async next(): Promise<Beat[]> {
    return (await this.read()).beats
  }

  /**
   * The next window: its moves as beats and its bags, objects and comments
   * as items, each in signing order. Two questions per window, the second
   * for comments on cyberspace's kinds only. Throws TapeUnanswered, without
   * moving on, when no relay answered either. With layers read, its block
   * layers as marks, and the moves it left off the tape (asked not to be
   * broadcast) by who and when, so the director knows a layer published in
   * such a stretch is not to be shown (Director.hide).
   */
  async read(): Promise<{ beats: Beat[]; items: TapeItem[]; layers: LayerMark[]; hidden: Array<{ pubkey: string; at: number; id: string }> }> {
    if (this.caughtUp) return { beats: [], items: [], layers: [], hidden: [] }
    for (;;) {
      const since = this.readTo
      const now = this.now()
      const until = Math.min(now, since + this.span - 1)
      if (until < since) { this.caughtUp = true; return { beats: [], items: [], layers: [], hidden: [] } }
      const [things, comments, reactions, layerAnswers] = await Promise.all([
        this.ask({ kinds: this.kinds, since, until, limit: WINDOW_LIMIT }),
        this.withItems ? this.ask({ kinds: [COMMENT_KIND], '#K': COMMENTED_KINDS, since, until, limit: WINDOW_LIMIT }) : Promise.resolve(null),
        this.withItems ? this.ask({ kinds: [REACTION_KIND], '#k': REACTED_KINDS, since, until, limit: WINDOW_LIMIT }) : Promise.resolve(null),
        // A relay that fails only this question costs the window its layers, never its moves (layersOf).
        this.withLayers && this.spendLayerAsk() ? this.ask({ kinds: [LAYER_KIND], since, until, limit: LAYER_LIMIT }).catch(() => null) : Promise.resolve(null),
      ])
      const a = readAnswers(things)
      const b = comments ? readAnswers(comments) : { events: [], full: false }
      const c = reactions ? readAnswers(reactions) : { events: [], full: false }
      const events = [...a.events, ...b.events, ...c.events]
      const full = a.full || b.full || c.full
      if (full && this.span > MIN_WINDOW_S) {
        // Full: the relay may have left some out. Ask for half the time.
        this.span = Math.max(MIN_WINDOW_S, Math.floor(this.span / 2))
        continue
      }
      const beats: Beat[] = []
      const items: TapeItem[] = []
      const hidden: Array<{ pubkey: string; at: number; id: string }> = []
      // Windows never overlap, so no event comes back twice. The tagged moves
      // first, so the move after a tagged stretch is known by its previous
      // link, whatever order the two were signed in within a second.
      for (const ev of events) if (ev.kind === ACTION_KIND && noBroadcast(ev)) { this.hiddenIds.add(ev.id); hidden.push({ pubkey: ev.pubkey, at: ev.created_at, id: ev.id }) }
      for (const ev of events) {
        if (ev.kind === ACTION_KIND && noBroadcast(ev)) continue
        const beat = beatOf(ev)
        if (beat) {
          if (beat.action.previousId !== null && this.hiddenIds.has(beat.action.previousId)) beat.afterHidden = true
          beats.push(beat)
          continue
        }
        const item = this.withItems ? itemOf(ev) : null
        if (item) items.push(item)
      }
      if (this.withLayers) for (const b of beats) {
        this.authors.delete(b.pubkey)
        this.authors.set(b.pubkey, true)
        if (this.authors.size > TAPE_AUTHORS_KEPT) this.authors.delete(this.authors.keys().next().value as string)
      }
      // Read before the window counts as read. A layer question no relay answered gives no layers, never the window again (layersOf).
      const layers = await this.layersOf(layerAnswers, since, until)
      this.readTo = until + 1
      if (until >= now) this.caughtUp = true
      if (events.length < CAP_SUSPECT / 4) this.span = Math.min(MAX_WINDOW_S, this.span * 2)
      return { beats: beats.sort(bySigning), items: items.sort(bySigning), layers, hidden: hidden.sort(bySigning) }
    }
  }
}

/** How long after a random moment to look for the event the tape starts on. */
export const START_LOOK_S = 6 * 60 * 60

/**
 * Where a tape starts: a random event (ruled 2026-10-18), found by picking a
 * random moment between `first` and now, reading the events after it, and
 * taking one of those at random. A random moment alone would usually land in
 * dead air. A few tries, then null (newestStart is the fallback when a floor
 * leaves only a short, quiet stretch).
 */
export async function randomStart(first: number, ask: Ask, now = Math.floor(Date.now() / 1000), rand: () => number = Math.random): Promise<number | null> {
  for (let tries = 0; tries < 6; tries++) {
    const t = Math.floor(first + rand() * Math.max(1, now - first))
    const events = readAnswers(await ask({ kinds: [ACTION_KIND], since: t, until: t + START_LOOK_S, limit: WINDOW_LIMIT })).events
      .filter((e) => beatOf(e) !== null)
    if (events.length === 0) continue
    return events[Math.floor(rand() * events.length)].created_at
  }
  return null
}

/** The address argument that sets the earliest a tape can start: /tv?start=2026112818. */
export const START_PARAM = 'start'

/**
 * The earliest second an address lets a tape start at (/tv?start=YYYYMMDDHH,
 * UTC, the hour on a 24-hour clock; the hour may be left off for midnight), or
 * null for none and for one that does not read as a real hour. Every tape's
 * random start is then picked from that hour on, rather than from V2_EPOCH, so
 * recent things (TERRAIN's blocks) can be watched without waiting for the dice
 * (the reader still opens a shot's length before the picked move, so a trip is
 * seen from its start). One before V2_EPOCH is V2_EPOCH; one in the future is
 * the current hour.
 */
export function parseStartFloor(search: string, now = Math.floor(Date.now() / 1000)): number | null {
  let v: string | null
  try { v = new URLSearchParams(search).get(START_PARAM) } catch { return null }
  const m = v === null ? null : /^(\d{4})(\d{2})(\d{2})(\d{2})?$/.exec(v.trim())
  if (!m) return null
  const [y, mo, d, h] = [Number(m[1]), Number(m[2]), Number(m[3]), m[4] === undefined ? 0 : Number(m[4])]
  const ms = Date.UTC(y, mo - 1, d, h)
  const back = new Date(ms)
  // Date.UTC rolls a 31 November or an hour 24 over into the next day: not a real hour.
  if (back.getUTCFullYear() !== y || back.getUTCMonth() !== mo - 1 || back.getUTCDate() !== d || back.getUTCHours() !== h) return null
  // An hour still to come (a local hour typed ahead of UTC) is this hour.
  const t = Math.min(Math.floor(ms / 1000), now - (now % 3600))
  return Math.max(V2_EPOCH, t)
}

/**
 * The newest move on the tape, for a tape whose floor (/tv?start=) leaves a
 * stretch too quiet for randomStart: the latest thing that happened rather
 * than NO SIGNAL. Null when the relays hold none.
 */
export async function newestStart(ask: Ask, now = Math.floor(Date.now() / 1000)): Promise<number | null> {
  const beats = readAnswers(await ask({ kinds: [ACTION_KIND], until: now, limit: WINDOW_LIMIT })).events.filter((e) => beatOf(e) !== null)
  return beats.length === 0 ? null : Math.max(...beats.map((e) => e.created_at))
}
