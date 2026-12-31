/**
 * watch.ts - WATCH: a sprite bookmarked, and how far it has travelled since
 * (owner, 2026-12-19: "how should we handle 'bookmarking' a sprite?... is
 * there a way to visualize how far a sprite has traveled since you
 * bookmarked it?", and "WATCH sounds good. proceed").
 *
 * Pure: the record one identity keeps on a device (which sprites are watched
 * and from when, which were seen and when first), and the path a watched
 * sprite took from its mark to now. The store that keeps the record and runs
 * this in idle time is store/spriteWatch.ts; your other devices get it through
 * your private player record (store/playerSync.ts, sealed to you). Nothing
 * here is a rule of the DECK: a mark is this reader's own.
 *
 * THE PATH. A sprite glides from one block's target to the next (DECK-0011
 * §5.4): at sprite time s it is between T(kLo - 1) and T(k), where k is the
 * highest block whose median time past is at or below s, and kLo the lowest
 * with that same median time. So its path is straight lines through the
 * targets of the blocks that end a run of equal median times (a "turn" here),
 * and its positions are the same for everyone. From a mark to now it is:
 *
 *   where it was at the mark, each turn it has passed since, where it is now.
 *
 * A traveller's path is the same line, its turns the blocks that end a run of
 * equal beats (the steady clock, §5.8) and its targets its home point plus its
 * current's offset (motion.ts targetAt).
 *
 * GONE. The rules changed on 2026-12-21 (DECK-0011 §4.3) and nearly every
 * sprite watched or seen before then names nobody now. Its entry stays, with
 * the distance it had reached, until the player takes it off, and never
 * counts toward MAX_WATCHED.
 *
 * NOTHING FOUND IS EVER DROPPED (owner, 2026-12-22). MAX_WATCHED only says
 * when one more may be watched: a record read or merged with more keeps them
 * all. The seen have no limit: one is about 85 characters (sizes in the
 * test, "a hundred hours").
 *
 * The distance travelled is the length of that line, summed once: a mark
 * keeps the last turn it was summed to (`upTo`) and the length to there
 * (`sum`), so a reader who comes back after a week adds only the new blocks.
 */

import { kAt } from '../terrain/generate'
import { isSpriteIdEver } from './gone'
import { knownSprite } from './id'
import { clockOf, findGlide, MtpBook, positionAt, spriteTimeMs, targetAt, type BlockHash, type HeaderTime, type Units } from './motion'
import type { KReader, Sprite } from './resident'
import { seasonBlocks } from './visitor'

/** One watched sprite's mark. */
export interface WatchMark {
  /** When WATCH was pressed: wall time, Unix ms. */
  at: number
  /** The block it was following then (§5.4's k), or -1 while the headers that say so are not here. */
  block: number
  /** Its centre then, sprite units from its home's base, or null while not known. */
  from: Units | null
  /** The last turn its path is summed to, or -1 for none yet. */
  upTo: number
  /** The length of its path from `from` to the turn `upTo`, sprite units. */
  sum: number
}

/** What one identity keeps on this device: the sprites watched, and those seen with when first (Unix seconds). */
export interface SpriteRecord {
  watched: Readonly<Record<string, WatchMark>>
  seen: Readonly<Record<string, number>>
  /** Which text of the record from before travellers is merged in (its fingerprint); absent: none yet (store/spriteWatch.ts). */
  old?: string
  /** The watches the player took off, each with its mark's time, so that no other copy of the record brings one back. */
  off?: Readonly<Record<string, number>>
}

export const NO_SPRITES: SpriteRecord = { watched: {}, seen: {} }

/** The most sprites that can be watched at once. Those that are gone are over and above it. */
export const MAX_WATCHED = 24

const whole = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v)

function readMark(v: unknown): WatchMark | null {
  if (!v || typeof v !== 'object') return null
  const o = v as Record<string, unknown>
  if (!whole(o.at) || o.at <= 0) return null
  const f = o.from
  const from = Array.isArray(f) && f.length === 3 && f.every(whole) ? ([f[0], f[1], f[2]] as Units) : null
  const block = from && whole(o.block) && o.block >= 0 ? Math.floor(o.block) : -1
  if (!from || block < 0) return { at: Math.floor(o.at), block: -1, from: null, upTo: -1, sum: 0 }
  const upTo = whole(o.upTo) && o.upTo >= block ? Math.floor(o.upTo) : -1
  return { at: Math.floor(o.at), block, from, upTo, sum: upTo >= 0 && whole(o.sum) && o.sum >= 0 ? o.sum : 0 }
}

/** A stored record read back: anything not in its shape is read as nothing, and unknown fields are dropped. */
export function readSprites(raw: string | null): SpriteRecord {
  if (!raw) return NO_SPRITES
  let v: unknown
  try { v = JSON.parse(raw) } catch { return NO_SPRITES }
  if (!v || typeof v !== 'object') return NO_SPRITES
  const o = v as Record<string, unknown>
  const watched: Record<string, WatchMark> = {}
  if (o.watched && typeof o.watched === 'object') {
    for (const [id, m] of Object.entries(o.watched as Record<string, unknown>)) {
      const mark = isSpriteIdEver(id) ? readMark(m) : null
      if (mark) watched[id] = mark
    }
  }
  const seen = readTimes(o.seen)
  const off = readTimes(o.off)
  return { watched, seen, ...(typeof o.old === 'string' ? { old: o.old } : {}), ...(Object.keys(off).length > 0 ? { off } : {}) }
}

/** Sprite ids, each with a time. */
function readTimes(v: unknown): Record<string, number> {
  const out: Record<string, number> = {}
  if (v && typeof v === 'object') for (const [id, t] of Object.entries(v as Record<string, unknown>)) if (isSpriteIdEver(id) && whole(t) && t > 0) out[id] = Math.floor(t)
  return out
}

/** Whether an id still names a sprite. */
const living = (id: string): boolean => knownSprite(id) !== null

/** How many of the watched are still there: what MAX_WATCHED counts. */
export function watchedLiving(watched: SpriteRecord['watched']): number {
  let n = 0
  for (const id of Object.keys(watched)) if (living(id)) n++
  return n
}

/** Whether one more sprite can be watched. */
export const roomToWatch = (r: SpriteRecord): boolean => Object.keys(r.watched).length < MAX_WATCHED || watchedLiving(r.watched) < MAX_WATCHED

/** A record as it is stored. */
export function writeSprites(r: SpriteRecord): string {
  return JSON.stringify({ v: 1, watched: r.watched, seen: r.seen, old: r.old, off: r.off })
}

/** A new mark, made at wall time `at`: where the sprite was and the block it followed, when the reader knows. */
export function newMark(at: number, now: { block: number; units: Units } | null): WatchMark {
  return now ? { at, block: now.block, from: [now.units[0], now.units[1], now.units[2]], upTo: -1, sum: 0 } : { at, block: -1, from: null, upTo: -1, sum: 0 }
}

/** `r` with `id` watched from `mark` (a sprite already watched keeps its mark; past MAX_WATCHED living ones nothing is added), and seen. */
export function withWatch(r: SpriteRecord, id: string, mark: WatchMark): SpriteRecord {
  if (r.watched[id] || !roomToWatch(r)) return r
  // Always later than the mark it was last taken off with, though the clock was set back since: else that would take this one off too.
  if ((r.off?.[id] ?? 0) >= mark.at) mark = { ...mark, at: r.off![id] + 1 }
  return withSeen({ ...r, watched: { ...r.watched, [id]: mark } }, [id], Math.floor(mark.at / 1000))
}

/**
 * `r` with `id` no longer watched, and that kept (`off`): at `now` (wall time, Unix ms), never before the mark taken
 * off, so no copy of any mark made before it (another device's own watch of the same sprite) comes back. It stays seen.
 */
export function withoutWatch(r: SpriteRecord, id: string, now = 0): SpriteRecord {
  if (!r.watched[id]) return r
  const watched = { ...r.watched }
  delete watched[id]
  return { ...r, watched, off: { ...r.off, [id]: Math.max(now, r.watched[id].at, r.off?.[id] ?? 0) } }
}

/** `r` with a watched sprite's mark replaced (its path summed further). Not watched: `r` as it was. */
export function withMark(r: SpriteRecord, id: string, mark: WatchMark): SpriteRecord {
  return r.watched[id] ? { ...r, watched: { ...r.watched, [id]: mark } } : r
}

/** `r` with `ids` seen at `now` (Unix seconds): one seen before keeps its first time. The same object back when nothing is new. */
export function withSeen(r: SpriteRecord, ids: readonly string[], now: number): SpriteRecord {
  const fresh = ids.filter((id) => r.seen[id] === undefined && isSpriteIdEver(id))
  if (fresh.length === 0) return r
  const seen: Record<string, number> = { ...r.seen }
  for (const id of fresh) seen[id] = now
  return { ...r, seen }
}

/**
 * `a` with everything of `b`, another copy of the same identity's record (the one from before travellers, another
 * tab's, one made while the database was out of reach): each sprite seen in either, at the earlier time, and each
 * watched in either, by the earlier mark and of one mark the reading further along. A watch taken off in either is not
 * brought back by the mark it was taken off with. `old` marks which text of the old record is in it. The same object
 * back when nothing changes. Which of the two comes first makes no difference to what is in it.
 */
export function mergeRecords(a: SpriteRecord, b: SpriteRecord, old: string | undefined = a.old): SpriteRecord {
  let seen: Record<string, number> | null = null
  for (const [id, t] of Object.entries(b.seen)) {
    const had = a.seen[id]
    if (had !== undefined && had <= t) continue
    seen ??= { ...a.seen }
    seen[id] = t
  }
  let watched: Record<string, WatchMark> | null = null
  let off: Record<string, number> | null = null
  for (const [id, t] of Object.entries(b.off ?? {})) {
    if ((a.off?.[id] ?? 0) >= t) continue
    off ??= { ...a.off }
    off[id] = t
    if (a.watched[id] && a.watched[id].at <= t) {
      watched ??= { ...a.watched }
      delete watched[id]
    }
  }
  for (const [id, m] of Object.entries(b.watched)) {
    if (((off ?? a.off)?.[id] ?? 0) >= m.at) continue
    const had = (watched ?? a.watched)[id]
    if (had && (had.at < m.at || (had.at === m.at && had.upTo >= m.upTo && (had.from !== null || m.from === null)))) continue
    watched ??= { ...a.watched }
    watched[id] = m
  }
  if (!seen && !watched && !off && old === a.old) return a
  return { ...a, watched: watched ?? a.watched, seen: seen ?? a.seen, ...(off ? { off } : {}), ...(old !== undefined ? { old } : {}) }
}

// ---- the path ----------------------------------------------------------------------------

/** The block data a path is read from: the clock height and the verified headers (as a sprite's card, detail.ts). */
export interface PathCtx {
  clock: number
  time: HeaderTime
  hash: BlockHash
  /** Median times past, kept between calls by a reader that asks often. */
  mtp: MtpBook
  k?: KReader
  /** A sprite's target at a block, kept between calls (a settled block's target never changes). */
  target?: (s: Sprite, h: number, hash: string) => Units
}

/** A header or block hash the reader lacks: ask for it. */
export interface Missing { missing: number }

const isMissing = (v: unknown): v is Missing => typeof v === 'object' && v !== null && 'missing' in v

const dist = (a: ArrayLike<number>, b: ArrayLike<number>): number => Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2])

export function targetOf(s: Sprite, h: number, ctx: PathCtx): Units | Missing {
  const x = ctx.hash(h)
  if (x === undefined) return { missing: h }
  return ctx.target ? ctx.target(s, h, x) : targetAt(s, h, x, ctx.k ?? kAt)
}

/** The time of a height on the sprite's own clock (motion.ts clockOf). */
function timeAt(s: Pick<Sprite, 'kind'>, h: number, ctx: PathCtx): number | Missing {
  const c = clockOf(s, ctx.mtp)
  const m = c.ms(h)
  return m === undefined ? { missing: c.missing >= 0 ? c.missing : h } : m
}

/**
 * The first turn of `s` at or above `h`: the lowest block v >= h whose time on its clock is below the next block's, so a
 * glide ends at T(v). Null when the run `h` is in reaches the clock: no turn there yet.
 */
export function turnFrom(s: Pick<Sprite, 'kind'>, h: number, ctx: PathCtx): number | null | Missing {
  for (let v = h; ; v++) {
    if (v + 1 > ctx.clock) return null
    const m = timeAt(s, v, ctx)
    if (isMissing(m)) return m
    const next = timeAt(s, v + 1, ctx)
    if (isMissing(next)) return next
    if (next !== m) return v
  }
}

/** The turn before the turn `v`: the block under the run of equal times that ends at `v`. Null below the reader's first window. */
export function turnBefore(s: Pick<Sprite, 'kind'>, v: number, ctx: PathCtx): number | null | Missing {
  const m = timeAt(s, v, ctx)
  const lowest = clockOf(s, ctx.mtp).lowest
  if (isMissing(m)) return m
  for (let h = v - 1; ; h--) {
    if (h < lowest) return null
    const below = timeAt(s, h, ctx)
    if (isMissing(below)) return below
    if (below !== m) return h
  }
}

/** Where a sprite is at a wall time, as the path reads it: the glide's blocks, its two ends and its centre. */
export interface PathNow {
  /** The block it is heading to, and the lowest with the same time on its clock. */
  k: number
  kLo: number
  /** Resting where its last glide ended (the glide's end is above the clock). */
  hold: boolean
  /** The glide's start T(kLo - 1) and its end T(k) (null when resting), sprite units. */
  A: Units
  B: Units | null
  /** The glide's time, sprite time ms; m1 is Infinity when resting. */
  m0: number
  m1: number
  /** Its centre. */
  P: Units
}

/**
 * The clock a sprite's path is read to: a visitor's ends with its season (visitor.ts), so after it, it rests where the
 * last block of its season sent it and nothing it would have travelled since is counted. Every other sprite's is the clock.
 */
export const pathClock = (s: Pick<Sprite, 'kind'> & { visit?: number }, clock: number): number =>
  s.kind === 'traveller' && s.visit !== undefined ? Math.min(clock, seasonBlocks(s.visit)[1]) : clock

/** Where `s` is at wall time `wallMs`, or the header it needs, or null when the time is before every block held. */
export function pathNow(s: Sprite, wallMs: number, ctx: PathCtx): PathNow | Missing | null {
  const clock = pathClock(s, ctx.clock)
  const g = findGlide(spriteTimeMs(wallMs), clock, clockOf(s, ctx.mtp))
  if (g.state === 'missing') return { missing: g.height }
  if (g.state === 'before') return null
  if (ctx.hash(g.kLo - 1) === undefined) return { missing: g.kLo - 1 }
  if (g.state === 'glide' && ctx.hash(g.k) === undefined) return { missing: g.k }
  const p = positionAt(s, wallMs, clock, ctx.time, ctx.hash, ctx.k ?? kAt, ctx.mtp)
  if (!p) return null
  return { k: p.k, kLo: p.kLo, hold: p.hold, A: p.A, B: p.B, m0: g.m0, m1: g.state === 'glide' ? g.m1 : Infinity, P: p.P }
}

/** How far a watched sprite's path has been summed. */
export interface Measured {
  /** The mark, summed further (the same object when nothing moved on). Keep it. */
  mark: WatchMark
  /** The length of its path from the mark to now, sprite units; null while it is not all summed yet. */
  units: number | null
  /** A header or hash this needs and the reader lacks, or -1. */
  missing: number
}

/**
 * The most turns one call sums when its caller sets no smaller number: a reader back after a long while catches up
 * over several calls. The app's own reader (store/spriteWatch.ts) hands in a few at a time, under one budget a pass.
 */
export const MEASURE_TURNS = 256

/**
 * The length of `s`'s path from its mark to `now`, with the mark summed as far as this call got (at most `turns`
 * turns further). A mark made before its headers were here is settled first: where the sprite was at the mark's time.
 * A clock below the mark's own sum (a page that has not caught up yet) says nothing rather than something wrong.
 */
export function measure(s: Sprite, mark: WatchMark, now: PathNow, ctx: PathCtx, turns = MEASURE_TURNS): Measured {
  let m = mark
  if (m.from === null) {
    const then = pathNow(s, m.at, ctx)
    if (isMissing(then)) return { mark, units: null, missing: then.missing }
    // A mark from before every block held: counted from where it is found now.
    m = then ? { at: m.at, block: then.k, from: then.P, upTo: -1, sum: 0 } : { at: m.at, block: now.k, from: [now.P[0], now.P[1], now.P[2]], upTo: -1, sum: 0 }
  }
  const from = m.from as Units
  // The last turn it has passed: the start of the glide it is in.
  const last = now.kLo - 1
  if (m.upTo > last) return { mark: m, units: null, missing: -1 }
  let cur = m.upTo
  let sum = m.sum
  if (cur < 0) {
    const first = turnFrom(s, m.block, ctx)
    if (isMissing(first)) return { mark: m, units: null, missing: first.missing }
    // Still in the glide it was marked in (or resting since): a straight line from the mark.
    if (first === null || first > last) return { mark: m, units: dist(from, now.P), missing: -1 }
    const t = targetOf(s, first, ctx)
    if (isMissing(t)) return { mark: m, units: null, missing: t.missing }
    cur = first
    sum = dist(from, t)
  }
  const done = (missing: number): Measured => ({ mark: cur === m.upTo ? m : { ...m, upTo: cur, sum }, units: null, missing })
  let here = targetOf(s, cur, ctx)
  if (isMissing(here)) return done(here.missing)
  for (let left = turns; cur < last; left--) {
    if (left <= 0) return done(-1)
    const next = turnFrom(s, cur + 1, ctx)
    if (isMissing(next)) return done(next.missing)
    if (next === null || next > last) break
    const t = targetOf(s, next, ctx)
    if (isMissing(t)) return done(t.missing)
    sum += dist(here, t)
    here = t
    cur = next
  }
  return { mark: cur === m.upTo && m === mark ? mark : { ...m, upTo: cur, sum }, units: sum + dist(here, now.P), missing: -1 }
}

/** The most turns a trail draws: the most recent, about eight hours of blocks. */
export const TRAIL_TURNS = 48

/** A watched sprite's trail: its path's points up to the start of the glide it is in now. */
export interface Trail {
  /** The last turn in it: T(last) is its newest point. The glide in progress goes on from there. */
  last: number
  /** x y z per point, sprite units from the sprite's home's base, oldest first. */
  points: Float64Array
  /** Whether it reaches back to the mark (its first point is where the sprite was at WATCH), or only the last `cap` turns. */
  whole: boolean
}

/**
 * The trail of `s` from its (settled) mark to the start of the glide it is in at `now`: the newest `cap` turns of its
 * path, with where it was at the mark in front when they reach back that far. Null when it has passed no turn since
 * the mark (the line from the mark to where it is now is all there is), or a Missing header.
 */
export function trailOf(s: Sprite, mark: WatchMark, now: PathNow, ctx: PathCtx, cap = TRAIL_TURNS): Trail | Missing | null {
  if (mark.from === null) return null
  const last = now.kLo - 1
  const first = turnFrom(s, mark.block, ctx)
  if (isMissing(first)) return first
  if (first === null || first > last) return null
  const turns: number[] = []
  let whole = false
  for (let v: number = last; ; ) {
    turns.push(v)
    if (v <= first) { whole = true; break }
    if (turns.length >= cap) break
    const before = turnBefore(s, v, ctx)
    if (isMissing(before)) return before
    if (before === null || before < first) { whole = true; break }
    v = before
  }
  turns.reverse()
  const points = new Float64Array((turns.length + (whole ? 1 : 0)) * 3)
  let o = 0
  if (whole) { points[0] = mark.from[0]; points[1] = mark.from[1]; points[2] = mark.from[2]; o = 3 }
  for (const v of turns) {
    const t = targetOf(s, v, ctx)
    if (isMissing(t)) return t
    points[o] = t[0]; points[o + 1] = t[1]; points[o + 2] = t[2]
    o += 3
  }
  return { last, points, whole }
}

/** Sprite units as gibsons, to the whole gibson. */
export const gibsonsOf = (units: number): number => Math.round(units / 65536)

export { isMissing }
