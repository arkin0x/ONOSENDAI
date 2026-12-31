/**
 * travellerEngine.ts - the travellers near a view, every frame (DECK-0011
 * §5.7 to §5.9, §7.2, §10). engine.ts joins them to the residents in the one
 * SpriteFrame; nobody else asks this.
 *
 * WHO. The worker rolls the home cells the 48 currents bring near (job.ts
 * handleTravellers). They change all the time, since the currents move, so it is
 * asked ahead: for everywhere the view may go within LOOK_ROOM gibsons and
 * everywhere the currents go in the next LOOK_AHEAD_MS, which is known exactly
 * because a glide's end is known before it begins. It is asked again when half
 * of either is used up, so a traveller is in the list seconds before it is near
 * enough to show, and never comes in late and close. Between two such looks
 * nothing is asked.
 *
 * WHERE. Once a block, two offsets for each current: 96 SHA-256 calls. Per
 * frame, one glide (every current has the same clock) and an addition for each
 * traveller listed, which is one or two.
 *
 * DRAWN SMOOTHLY. The exact fraction of a glide has 65,536 steps, and one of a
 * class 15 at its fastest is a quarter of a gibson: up close it trembles. So a
 * traveller is drawn with the fraction left whole (`drawn`), and its exact
 * centre (`units`) stands beside it for whoever states a fact.
 *
 * NEVER A JUMP. Glides meet end to end, so a new block moves nobody. What can
 * is a rest: the glide's end is above the clock and the traveller waits (§5.8,
 * some 0.02% of the time), and when the clock rises it may be hundreds of
 * gibsons on. It is then left to fade out where it is, LEAVE_MS, and fades in at
 * its new place. The same holds for a page that slept through a block.
 */

import { AXIS_MAX, type Plane } from 'cyberspace-core'
import type { Position } from '../space'
import { CURRENTS } from './constants'
import { allOffsets, currentIndex } from './currents'
import { ease } from './fixed'
import { findGlide, glideF, type GlideClock } from './motion'
import type { SpriteBlocks } from './engine'
import type { TravellersRequest, TravellersResponse } from './job'
import type { Traveller } from './traveller'
import { hereAt, seasonAt } from './visitor'

/** How far ahead the currents' ways are looked along, ms: asked again when half of it is used. */
export const LOOK_AHEAD_MS = 8000
/** How much further than its reach a look goes, gibsons on every axis, for the view's own movement: asked again when half of it is used (0.8 s of a ship at 40). */
export const LOOK_ROOM = 64
/** How long a traveller whose place jumped is left where it was, fading out (longer than spriteField FADE_S, so it is gone by then), ms. */
export const LEAVE_MS = 1000
/** A change of place at one moment larger than this is a jump, sprite units: two gibsons. */
const JUMP = 2 * 65536
/** Further than any traveller is from its cell's base, gibsons: past this the ends of an axis are out of its way. */
const FAR = 1n << 20n

type Compute = (req: Omit<TravellersRequest, 'id' | 'type'>) => Promise<TravellersResponse | null>

/** The glide every current is in: from the offsets A to B over sprite time m0 to m1; at rest at A with no B. */
interface Way { k: number; kLo: number; m0: number; m1: number; A: Float64Array; B: Float64Array | null }

/** What a look covered: where from, how far, until when it need not be asked again, and the seasons whose visitors it looked for. */
interface Look { at: Position; plane: Plane; reach: number; renew: number; seasons: number[] }

export class TravellerEngine {
  /** Who is listed: everyone who can be in reach, and a few who pass near. A new array only when they change. */
  list: Traveller[] = []
  /** Centres of `list`, three numbers each, as of the last `frame`: exactly, unrounded (sprite units from the home cell's base), and whether each is to be seen. */
  units = new Float64Array(0)
  drawn = new Float64Array(0)
  show = new Uint8Array(0)
  /** The block the currents are heading to, or -1. */
  block = -1

  private at: Position | null = null
  private plane: Plane = 0
  private reach = 0
  private way: Way | null = null
  private leaveUntil: number | null = null
  private look: Look | null = null
  private inFlight = false
  /** Bumped when what is in flight was asked for another plane, or for places the currents have since jumped from. */
  private epoch = 0
  private stale = true
  private offsets = new Map<string, Float64Array>()
  /** How far each traveller's cell is from the low and the high end of each axis, gibsons, six numbers each (Infinity: out of its way). */
  private ends = new Float64Array(0)

  constructor(private blocks: SpriteBlocks, private times: GlideClock, private compute: Compute, private ask: (height: number) => void) {}

  /** Look here, this far off on every axis (0: nobody is looked for). */
  setView(at: Position, plane: Plane, reach: number): void {
    if (plane !== this.plane || reach <= 0) { this.setList([]); this.look = null; this.epoch++ }
    this.at = at
    this.plane = plane
    this.reach = reach
  }

  /** The clock or a header changed: the glide in force is worked out again. */
  changed(): void { this.stale = true }

  /**
   * Everyone listed placed at sprite time `s` (whole ms, `smooth` the same not rounded) and wall time `wallMs`, into
   * `units`, `drawn` and `show`. False when nobody can be placed: no clock, or a header still to come.
   */
  frame(s: number, smooth: number, wallMs: number, clock: number): boolean {
    if (this.at === null || this.reach <= 0) return false
    if (this.leaveUntil !== null && wallMs >= this.leaveUntil) { this.leaveUntil = null; this.way = null; this.stale = true }
    if (this.leaveUntil === null && (this.stale || !this.way || s < this.way.m0 || s >= this.way.m1)) this.turn(s, wallMs, clock)
    const w = this.way
    if (!w) return false
    if (this.leaveUntil === null) this.lookOut(w, s, clock)
    this.block = w.k
    const e = w.B ? share(w, s) : 0
    const f = w.B ? Math.min(1, Math.max(0, (smooth - w.m0) / (w.m1 - w.m0))) : 0
    const eDrawn = f * f * (3 - 2 * f)
    const leaving = this.leaveUntil !== null
    for (let i = 0; i < this.list.length; i++) {
      const t = this.list[i]
      const c = currentIndex(t.n, t.lane) * 3
      let inside = true
      for (let a = 0; a < 3; a++) {
        const A = w.A[c + a], d = w.B ? w.B[c + a] - A : 0
        // d * e is below 2^47, and 65536 a power of two: exact.
        const P = t.home[a] + A + Math.floor((d * e) / 65536)
        this.units[i * 3 + a] = P
        this.drawn[i * 3 + a] = t.home[a] + A + d * eDrawn
        // Carried past either end of an axis it is outside cyberspace for that while (§5.7).
        const g = P / 65536
        if (g < -this.ends[i * 6 + a] || g >= this.ends[i * 6 + 3 + a]) inside = false
      }
      // A visitor out of its season is not here: it goes out, or never comes in (visitor.ts).
      this.show[i] = inside && !leaving && hereAt(t, w.k) ? 1 : 0
    }
    return true
  }

  /** The glide in force at `s`, found again; the one before stands while a header is missing, and is left first if the places jump. */
  private turn(s: number, wallMs: number, clock: number): void {
    const next = this.wayAt(s, clock)
    const was = this.way
    if (!next) return
    this.stale = false
    if (was && was.A === next.A && was.B === next.B && was.m0 === next.m0 && was.m1 === next.m1) return
    if (was && this.jumps(was, next, s)) {
      this.leaveUntil = wallMs + LEAVE_MS
      this.look = null
      this.epoch++
      return
    }
    // Nobody was there to jump, but what was looked for lay along another way.
    if (was && this.currentsJump(was, next, s)) { this.look = null; this.epoch++ }
    // At rest it was looked for once and for all; moving again, the look must follow.
    if (was && !was.B) this.look = null
    this.way = next
  }

  private wayAt(s: number, clock: number): Way | null {
    const g = findGlide(s, clock, this.times)
    if (g.state === 'missing') { this.ask(g.height); return null }
    if (g.state === 'before') return null
    const A = this.offsetsOf(g.kLo - 1)
    const B = g.state === 'glide' ? this.offsetsOf(g.k) : null
    if (!A || (g.state === 'glide' && !B)) return null
    return { k: g.k, kLo: g.kLo, m0: g.m0, m1: g.state === 'glide' ? g.m1 : Infinity, A, B }
  }

  /** Every current's offset at a block, kept for the few blocks in use. Null, and asked for, without its hash. */
  private offsetsOf(h: number): Float64Array | null {
    const hash = this.blocks.hash(h)
    if (hash === undefined) { this.ask(h); return null }
    const key = `${h}:${hash}`
    let O = this.offsets.get(key)
    if (!O) {
      if (this.offsets.size >= 6) this.offsets.delete(this.offsets.keys().next().value as string)
      this.offsets.set(key, (O = allOffsets(h, hash)))
    }
    return O
  }

  private jumps(a: Way, b: Way, s: number): boolean {
    for (const t of this.list) if (gap(a, b, s, currentIndex(t.n, t.lane)) > JUMP) return true
    return false
  }

  private currentsJump(a: Way, b: Way, s: number): boolean {
    for (let i = 0; i < CURRENTS; i++) if (gap(a, b, s, i) > JUMP) return true
    return false
  }

  /** Ask who is about, when the last look no longer covers where the view is or where the currents soon will be. One at a time. */
  private lookOut(w: Way, s: number, clock: number): void {
    const at = this.at as Position
    const l = this.look
    if (l && l.plane === this.plane && l.reach >= this.reach && s < l.renew && within(l.at, at, LOOK_ROOM / 2) && l.seasons.includes(seasonAt(w.k))) return
    if (this.inFlight) return
    // Where each current goes: from now, to the glide's end if that is sooner than the look ahead, and into the next.
    const ends: Array<{ way: Way; s: number }> = [{ way: w, s }]
    if (w.B) {
      const until = s + LOOK_AHEAD_MS
      ends.push({ way: w, s: Math.min(until, w.m1) })
      const next = until > w.m1 ? this.wayAt(w.m1, clock) : null
      if (next && next.B) ends.push({ way: next, s: Math.min(until, next.m1) })
    }
    const offsets = new Float64Array(CURRENTS * ends.length * 3)
    for (let i = 0; i < CURRENTS; i++) for (let p = 0; p < ends.length; p++) for (let a = 0; a < 3; a++) offsets[(i * ends.length + p) * 3 + a] = offsetIn(ends[p].way, ends[p].s, i * 3 + a)
    // Visitors of the season the glides are in, and of the next if a glide of the look heads into it.
    const seasons = [...new Set(ends.map((e) => seasonAt(e.way.k)))]
    const look: Look = { at: { x: at.x, y: at.y, z: at.z }, plane: this.plane, reach: this.reach, renew: w.B ? s + LOOK_AHEAD_MS / 2 : Infinity, seasons }
    const epoch = this.epoch
    this.inFlight = true
    let job: Promise<TravellersResponse | null>
    try { job = this.compute({ plane: this.plane, at: look.at, reach: this.reach + LOOK_ROOM, points: ends.length, offsets, seasons }).catch(() => null) } catch { job = Promise.resolve(null) }
    void job.then((answer) => {
      this.inFlight = false
      // Asked for another plane, or before a jump: the next frame asks again. So it does after a worker that failed.
      if (!answer || epoch !== this.epoch) return
      this.look = look
      this.setList(answer.travellers)
    })
  }

  private setList(list: Traveller[]): void {
    if (list.length === this.list.length && list.every((t, i) => t.id === this.list[i].id)) return
    this.list = list
    const n = list.length
    if (this.show.length < n) {
      this.units = new Float64Array(n * 3)
      this.drawn = new Float64Array(n * 3)
      this.show = new Uint8Array(n)
      this.ends = new Float64Array(n * 6)
    }
    for (let i = 0; i < n; i++) {
      const base = [list[i].bx, list[i].by, list[i].bz]
      for (let a = 0; a < 3; a++) {
        const up = AXIS_MAX + 1n - base[a]
        this.ends[i * 6 + a] = base[a] > FAR ? Infinity : Number(base[a])
        this.ends[i * 6 + 3 + a] = up > FAR ? Infinity : Number(up)
      }
    }
  }
}

const within = (a: Position, b: Position, room: number): boolean =>
  Math.abs(Number(a.x - b.x)) <= room && Math.abs(Number(a.y - b.y)) <= room && Math.abs(Number(a.z - b.z)) <= room

/** The glide's smoothstep at `s`, 0 to 65536: its end once it is over (a glide kept past its end rests there). */
const share = (w: Way, s: number): number => (s >= w.m1 ? 65536 : s <= w.m0 ? 0 : ease(glideF(s, w.m0, w.m1)))

/** One number of a current's offset at `s` along a way (§5.9). */
function offsetIn(w: Way, s: number, o: number): number {
  return w.B ? w.A[o] + Math.floor(((w.B[o] - w.A[o]) * share(w, s)) / 65536) : w.A[o]
}

/** How far apart two ways have a current at `s`, on the axis they differ on most. */
function gap(a: Way, b: Way, s: number, i: number): number {
  let d = 0
  for (let k = 0; k < 3; k++) d = Math.max(d, Math.abs(offsetIn(a, s, i * 3 + k) - offsetIn(b, s, i * 3 + k)))
  return d
}
