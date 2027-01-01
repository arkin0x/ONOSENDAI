/**
 * writer.ts - what your body is doing, made into live messages.
 *
 * `LiveWriter` is told where you are once a frame and hands over a message
 * when one is due: every GAP_MS while something changes, every STILL_MS
 * while nothing does. It chooses the path's points so that
 *
 *  - reading straight between two of them is never more than the last of
 *    PATH_TOLERANCES from where you were at that moment;
 *  - no line between two of them crosses a wall you went round (`clear`, which
 *    the caller answers: nothing here knows what a wall is);
 *  - a sharp corner, a take-off, a landing and a boarding are points.
 *
 * Each message starts at the moment and place the last one ended. A path too
 * winding for MAX_POINTS is sent early, and what still does not fit waits for
 * the next message: the path is never cut short or bent to fit.
 *
 * Whether anybody is near, whether you are LIVE, and how long the gap should
 * be in a crowd are the caller's to know (setGap, stop, resume).
 */

import type { Position } from '../space'
import { ABOARD, IN_AIR, ON_FOOT, roomBase, samePosition, toRoom, writeLive, type HeldPoint, type LiveMessage, type LookPoint, type PathPoint, type ShipState } from './message'
import { degreesBetween } from './turn'
import { CORNER_DEG, EARLY_BURST, EARLY_PER_S, FRAME_LOST_MS, GAP_MS, GAP_STEP_MS, LOOK_TOLERANCES, MAX_ITEMS, MAX_LOOKS, MAX_POINTS, NEXT_MIN_MS, PATH_TOLERANCES, PER_GIBSON, REST_AFTER_MS, ROOM_GIBSONS, SPAN_MAX_MS, STILL_MS, UP_CHANGE_DEG } from './tuning'

/** One moment of the body. */
export interface LiveFrame {
  /** Unix ms by this device's clock. */
  t: number
  /** Where `x`, `y`, `z` are counted from. */
  origin: Position
  /** Where the feet are, gibsons from `origin`. */
  x: number
  y: number
  z: number
  mode: number
  plane: 0 | 1
  look: readonly [number, number, number]
  up: readonly [number, number, number]
  /** `look` and `up` are a flying ship's whole attitude (store/shipAttitude.ts): each look point carries its top too. */
  attitude?: boolean
  /** What the hand holds: `tool:<name>`, `block:<id>` or ''. */
  item: string
  ship: ShipState | null
  /** This frame is the far side of a jump: 1 a hop, 2 a real jump (a respawn, a hyperjump, another plane). */
  jump?: 0 | 1 | 2
}

/** Whether the straight line between two places, gibsons from `origin`, crosses no wall. */
export type ClearLine = (origin: Position, ax: number, ay: number, az: number, bx: number, by: number, bz: number) => boolean

export interface LiveOut {
  /** The corner of the room it is sealed to. */
  room: Position
  message: LiveMessage
  text: string
}

const LOOSEST = PATH_TOLERANCES[PATH_TOLERANCES.length - 1]

interface Sample { t: number; x: number; y: number; z: number; mode: number; lx: number; ly: number; lz: number; item: string; top: boolean; ux: number; uy: number; uz: number }

export class LiveWriter {
  private readonly send: (out: LiveOut) => void
  private readonly clear: ClearLine
  private origin: Position | null = null
  /** The stretch not sent yet, oldest first; its first is where the last message ended. */
  private span: Sample[] = []
  /** The last frame seen, when nothing is waiting to be sent. */
  private rest: Sample | null = null
  private plane: 0 | 1 = 0
  private up: [number, number, number] = [0, 1, 0]
  /** The up they last held, and until when they are taken to be turning to another. */
  private upHeld: [number, number, number] = [0, 1, 0]
  private upUntil = Number.NEGATIVE_INFINITY
  private ship: ShipState | null = null
  private shipKey = ''
  private jump: 0 | 1 | 2 = 0
  private lastSent = Number.NEGATIVE_INFINITY
  /** Since when nothing has changed, and what it has not changed from. */
  private stillFrom = 0
  private stillAs: Sample | null = null
  private gap: number
  private gapWanted: number
  private stopped = false
  private tokens = EARLY_BURST
  private tokensAt = 0
  /** The loosest reading of the span so far: where its last line begins, and how many points it has taken. */
  private lineFrom = 0
  private linePoints = 1
  /** Where the walls were last asked about. */
  private askedAt: Sample | null = null

  constructor(opts: { send: (out: LiveOut) => void; clear?: ClearLine; gapMs?: number }) {
    this.send = opts.send
    this.clear = opts.clear ?? (() => true)
    this.gap = this.gapWanted = opts.gapMs ?? GAP_MS
  }

  /** The gap to move to, GAP_STEP_MS a message (more people near, fewer messages). */
  setGap(ms: number): void {
    this.gapWanted = Math.min(SPAN_MAX_MS, Math.max(NEXT_MIN_MS, Math.round(ms)))
  }

  /** One frame of the body. */
  frame(f: LiveFrame): void {
    if (this.stopped) return
    const t = Math.floor(f.t)
    const last = this.lastSample()
    if (last && t <= last.t && !f.jump) return
    if (f.jump || f.plane !== this.plane) { if (last) this.jumped(f.jump || 2, f, t); else this.begin(f, t); return }
    if (!last) { this.begin(f, t); return }
    if (this.origin !== f.origin && !samePosition(this.origin!, f.origin)) this.rebase(f.origin)

    const now = sampleOf(f, t)
    const as = this.stillAs!
    const tips = degreesBetween(this.upHeld[0], this.upHeld[1], this.upHeld[2], f.up[0], f.up[1], f.up[2]) > UP_CHANGE_DEG
    const shipKey = shipOf(f)
    const changed = moved(as, now) || turned(as, now) || as.mode !== now.mode || as.item !== now.item || tips || shipKey !== this.shipKey
    if (changed) { this.stillFrom = t; this.stillAs = now }

    // No frame for a second: what happened between is not known, so it is not said.
    if (t - last.t > FRAME_LOST_MS) {
      this.flush()
      if (moved(last, now)) { this.open(now); return }
    }
    // A change of up starts a message, so a reader turns the body over from the moment it began.
    if (tips) {
      if (t > this.upUntil) this.flush()
      this.upUntil = t + REST_AFTER_MS
      this.upHeld = [f.up[0], f.up[1], f.up[2]]
    }
    this.up = [f.up[0], f.up[1], f.up[2]]
    this.shipKey = shipKey
    if (f.ship) this.ship = f.ship

    if (this.span.length === 0) {
      if (!changed) {
        this.rest = { ...last, t }
        if (t - this.lastSent >= STILL_MS) this.standing(t)
        return
      }
      // The moment they set off, from the place of the rest.
      this.open(last)
    }
    if (now.t - this.span[0].t > SPAN_MAX_MS) this.flush()
    this.add(now)
    const from = this.span[0]
    if (this.span.length > 1 && now.t - from.t >= this.gap) this.close(false)
  }

  /** Everything about you now, to somebody who has just asked who is here. While you move the next message says it anyway. */
  say(): void {
    if (!this.stopped && this.rest) this.standing(this.rest.t)
  }

  /** "Who is here?", on entering a room. */
  hello(): void {
    if (!this.stopped && this.rest) this.standing(this.rest.t, true)
  }

  /** Nothing until `resume`, what was being gathered least of all: it is thrown away. */
  stop(): void {
    this.stopped = true
    this.span = []
    this.rest = null
  }

  resume(): void { this.stopped = false }

  // ---------- The stretch being gathered ----------

  private lastSample(): Sample | null { return this.span.length ? this.span[this.span.length - 1] : this.rest }

  private begin(f: LiveFrame, t: number): void {
    this.origin = f.origin
    this.plane = f.plane
    this.upHeld = this.up = [f.up[0], f.up[1], f.up[2]]
    this.ship = f.ship
    this.shipKey = shipOf(f)
    this.stillFrom = t
    this.rest = this.stillAs = sampleOf(f, t)
    // The first word: where they stand, and then their moves.
    this.standing(t)
  }

  private jumped(how: 1 | 2, f: LiveFrame, t: number): void {
    const before = this.lastSample()!
    this.flush()
    this.origin = f.origin
    this.plane = f.plane
    this.upHeld = this.up = [f.up[0], f.up[1], f.up[2]]
    this.ship = f.ship
    this.shipKey = shipOf(f)
    this.jump = how
    this.stillFrom = t
    // The far side begins after the near side ended.
    this.stillAs = sampleOf(f, Math.max(t, before.t + 1))
    this.open(this.stillAs)
  }

  private rebase(to: Position): void {
    const o = this.origin!
    const dx = Number(o.x - to.x), dy = Number(o.y - to.y), dz = Number(o.z - to.z)
    for (const s of new Set([...(this.rest ? [this.rest] : []), ...(this.stillAs ? [this.stillAs] : []), ...this.span])) { s.x += dx; s.y += dy; s.z += dz }
    this.origin = to
  }

  private open(from: Sample): void {
    this.span = [from]
    this.rest = null
    this.lineFrom = 0
    this.linePoints = 1
    this.askedAt = from
  }

  /** One more sample. The span is closed at a room's wall, and early when its points run out. */
  private add(s: Sample): void {
    for (let k = 0; k < 3; k++) {
      const from = this.span[this.span.length - 1]
      const cut = this.wallBetween(from, s)
      if (cut === null) break
      this.span.push(cut)
      this.flush()
    }
    this.span.push(s)
    const n = this.span.length - 1
    if (n < 2 || (this.reads(this.lineFrom, n, LOOSEST) && !this.pinnedIn(this.lineFrom, n) && this.stillClear(this.span[this.lineFrom], s))) return
    this.lineFrom = n - 1
    if (++this.linePoints < MAX_POINTS - 1) return
    this.tokens = Math.min(EARLY_BURST, this.tokens + (Math.max(0, s.t - this.tokensAt) / 1000) * EARLY_PER_S)
    this.tokensAt = s.t
    if (this.tokens >= 1) { this.tokens--; this.close(true) }
  }

  /** Where the step from `a` to `b` leaves a's room, as a sample; null when it does not. */
  private wallBetween(a: Sample, b: Sample): Sample | null {
    const room = this.roomOf(this.span[0], this.span[1])
    let share = 1
    let crosses = false
    for (const k of ['x', 'y', 'z'] as const) {
      const lo = Number(room[k] - this.origin![k]), hi = lo + ROOM_GIBSONS
      if (b[k] >= lo && b[k] < hi) continue
      const at = b[k] < lo ? (a[k] - lo) / (a[k] - b[k]) : (hi - a[k]) / (b[k] - a[k])
      crosses = true
      if (at < share) share = Math.max(0, at)
    }
    if (!crosses || b.t - a.t < 2) return null
    const t = Math.min(b.t - 1, Math.max(a.t + 1, Math.round(a.t + (b.t - a.t) * share)))
    // A thousandth past the wall: the next message opens in the next room, and both write the wall itself.
    const past = Math.min(1, share + 0.001 / Math.max(0.001, Math.hypot(b.x - a.x, b.y - a.y, b.z - a.z)))
    return { ...a, t, x: a.x + (b.x - a.x) * past, y: a.y + (b.y - a.y) * past, z: a.z + (b.z - a.z) * past }
  }

  /** The room a stretch is in: that of its first place, or, when it opens on a wall, of the place after it. */
  private roomOf(a: Sample, b: Sample | undefined): Position {
    const o = this.origin!
    const at = (v: Sample): Position => ({ x: o.x + BigInt(Math.floor(v.x)), y: o.y + BigInt(Math.floor(v.y)), z: o.z + BigInt(Math.floor(v.z)) })
    const first = roomBase(at(a))
    if (!b) return first
    const second = roomBase(at(b))
    if (samePosition(first, second)) return first
    // The first place is within a sixteenth of the second's room: it opened on the wall.
    const near = (['x', 'y', 'z'] as const).every((k) => {
      const lo = Number(second[k] - o[k])
      return a[k] >= lo - 1 / PER_GIBSON && a[k] <= lo + ROOM_GIBSONS + 1 / PER_GIBSON
    })
    return near ? second : first
  }

  // ---------- Choosing points ----------

  /** Whether reading straight from sample `a` to sample `b` keeps every one between within `tolerance` of its place at its time. */
  private reads(a: number, b: number, tolerance: number): boolean {
    const p = this.span[a], q = this.span[b], dt = q.t - p.t || 1
    const max = tolerance * tolerance
    for (let i = a + 1; i < b; i++) {
      const s = this.span[i], u = (s.t - p.t) / dt
      const ex = p.x + (q.x - p.x) * u - s.x, ey = p.y + (q.y - p.y) * u - s.y, ez = p.z + (q.z - p.z) * u - s.z
      if (ex * ex + ey * ey + ez * ez > max) return false
    }
    return true
  }

  /** Whether sample `i` must be a point: the way of moving changes there, or the path turns sharply on foot. */
  private pinned(i: number): boolean {
    const a = this.span[i - 1], s = this.span[i], b = this.span[i + 1]
    if (!a || !b) return false
    if (a.mode !== s.mode) return true
    if (s.mode !== ON_FOOT) return false
    const ax = s.x - a.x, ay = s.y - a.y, az = s.z - a.z, bx = b.x - s.x, by = b.y - s.y, bz = b.z - s.z
    const slow = (d: number, dt: number): boolean => d < 0.001 * dt
    if (slow(Math.hypot(ax, ay, az), s.t - a.t) || slow(Math.hypot(bx, by, bz), b.t - s.t)) return false
    return degreesBetween(ax, ay, az, bx, by, bz) > CORNER_DEG
  }

  private pinnedIn(a: number, b: number): boolean {
    // Only the newest can have become one since the last look.
    return b - 1 > a && this.pinned(b - 1)
  }

  /** `isClear`, asked again only once they are half a gibson on. */
  private stillClear(a: Sample, b: Sample): boolean {
    const w = this.askedAt!
    if (Math.max(Math.abs(b.x - w.x), Math.abs(b.y - w.y), Math.abs(b.z - w.z)) < 0.5) return true
    this.askedAt = b
    return this.isClear(a, b)
  }

  private isClear(a: Sample, b: Sample): boolean {
    const r = (v: number): number => Math.round(v * PER_GIBSON) / PER_GIBSON
    return this.clear(this.origin!, r(a.x), r(a.y), r(a.z), r(b.x), r(b.y), r(b.z))
  }

  /** The samples that make the path's points within `tolerance`, at most MAX_POINTS of them, from the first. */
  private choose(tolerance: number): number[] {
    const end = this.span.length - 1
    const out = [0]
    let a = 0
    while (a < end && out.length < MAX_POINTS) {
      let b = a + 1
      while (b < end && !this.pinned(b) && this.reads(a, b + 1, tolerance)) b++
      while (b > a + 1 && !this.isClear(this.span[a], this.span[b])) b--
      out.push(b)
      a = b
    }
    return out
  }

  // ---------- Sending ----------

  /** Send all that is waiting, in as many messages as it takes. */
  private flush(): void {
    while (this.span.length > 1) this.close(false)
  }

  private close(early: boolean): void {
    let points = this.choose(PATH_TOLERANCES[0])
    const end = this.span.length - 1
    for (let i = 1; i < PATH_TOLERANCES.length && points[points.length - 1] !== end; i++) points = this.choose(PATH_TOLERANCES[i])
    // Sent early because it winds: what one message can hold of it, and the rest goes on in the next.
    const upTo = points[points.length - 1]
    const s0 = this.span[0], s1 = this.span[upTo]
    const whole = upTo === end
    const atRest = whole && !early && s1.t - this.stillFrom >= REST_AFTER_MS
    this.stepGap()
    const room = this.roomOf(s0, this.span[1])
    const m = points.map((i): PathPoint => this.pathPoint(this.span[i], s0.t, room))
    // The last point's mode is how they go on from there.
    const msg = this.shell(s0.t, s1.t - s0.t, atRest ? STILL_MS : this.gap, m)
    msg.l = this.looks(upTo)
    const held = this.held(upTo)
    if (held) msg.h = held
    const rest = this.span.slice(upTo)
    this.out(room, msg, s1.t)
    if (rest.length > 1) { this.span = rest; this.recount() }
    else if (atRest) { this.span = []; this.rest = rest[0] }
    else this.open(rest[0])
  }

  /** Count the points of what is left again, after a message took its first part. */
  private recount(): void {
    this.lineFrom = 0
    this.linePoints = 1
    for (let n = 2; n < this.span.length; n++) if (!this.reads(this.lineFrom, n, LOOSEST) || this.pinned(n - 1)) { this.lineFrom = n - 1; this.linePoints++ }
  }

  /** One message about standing here now. */
  private standing(t: number, asks = false): void {
    const s = this.rest ?? this.lastSample()!
    const room = this.roomOf(s, undefined)
    const msg = this.shell(t, 0, STILL_MS, [this.pathPoint(s, s.t, room)])
    msg.l = [lookOf(s, 0)]
    if (s.item) msg.h = [[0, s.item]]
    if (asks) msg.q = 1
    this.out(room, msg, t)
  }

  private shell(t: number, g: number, w: number, m: PathPoint[]): LiveMessage {
    const msg: LiveMessage = { v: 1, t, g, w, p: this.plane, m }
    const [ux, uy, uz] = this.up
    if (degreesBetween(ux, uy, uz, 0, 1, 0) > 0.5) { const u = direction(0, ux, uy, uz); msg.u = [u[1], u[2], u[3]] }
    if (this.jump) { msg.j = this.jump; this.jump = 0 }
    if (this.ship && m.some((p) => p[4] === ABOARD)) msg.s = this.ship
    return msg
  }

  private out(room: Position, message: LiveMessage, t: number): void {
    this.lastSent = t
    this.send({ room, message, text: writeLive(message).text })
  }

  private stepGap(): void {
    const d = this.gapWanted - this.gap
    this.gap += Math.sign(d) * Math.min(GAP_STEP_MS, Math.abs(d))
  }

  private pathPoint(s: Sample, t0: number, room: Position): PathPoint {
    const o = this.origin!
    return [s.t - t0, toRoom(s.x, o.x, room.x), toRoom(s.y, o.y, room.y), toRoom(s.z, o.z, room.z), s.mode]
  }

  /** The way they faced over samples 0 to `end`: the fewest points that say it, never more than MAX_LOOKS. */
  private looks(end: number): LookPoint[] {
    const at = (i: number): LookPoint => { const s = this.span[i]; return lookOf(s, s.t - this.span[0].t) }
    let picked: number[] = []
    for (const degrees of LOOK_TOLERANCES) {
      picked = [0]
      let a = 0
      while (a < end && picked.length <= MAX_LOOKS) {
        let b = a + 1
        while (b < end && this.looksStraight(a, b + 1, degrees)) b++
        picked.push(b)
        a = b
      }
      if (picked.length <= MAX_LOOKS) break
    }
    if (picked.length > MAX_LOOKS) picked = Array.from({ length: MAX_LOOKS }, (_, i) => Math.round((i * end) / (MAX_LOOKS - 1)))
    const out = [...new Set(picked)].map(at)
    // Standing the same way to the end needs no second word for it.
    while (out.length > 1 && same(out[out.length - 1], out[out.length - 2])) out.pop()
    return out
  }

  private looksStraight(a: number, b: number, degrees: number): boolean {
    const p = this.span[a], q = this.span[b]
    // A ship's top turns on its own (a roll): straight only when it does too.
    if ((p.top || q.top) && !this.topsStraight(a, b, degrees)) return false
    const whole = degreesBetween(p.lx, p.ly, p.lz, q.lx, q.ly, q.lz)
    // Half a turn or more has no shorter way: it is said in parts.
    if (whole > 150 && b - a > 1) return false
    for (let i = a + 1; i < b; i++) {
      const s = this.span[i], u = (s.t - p.t) / (q.t - p.t)
      const gone = degreesBetween(p.lx, p.ly, p.lz, s.lx, s.ly, s.lz), left = degreesBetween(s.lx, s.ly, s.lz, q.lx, q.ly, q.lz)
      if (Math.abs(gone - whole * u) > degrees || Math.abs(left - whole * (1 - u)) > degrees) return false
    }
    return true
  }

  private topsStraight(a: number, b: number, degrees: number): boolean {
    const p = this.span[a], q = this.span[b]
    if (p.top !== q.top) return b - a <= 1
    const whole = degreesBetween(p.ux, p.uy, p.uz, q.ux, q.uy, q.uz)
    if (whole > 150 && b - a > 1) return false
    for (let i = a + 1; i < b; i++) {
      const s = this.span[i], u = (s.t - p.t) / (q.t - p.t)
      if (s.top !== p.top) return false
      const gone = degreesBetween(p.ux, p.uy, p.uz, s.ux, s.uy, s.uz), left = degreesBetween(s.ux, s.uy, s.uz, q.ux, q.uy, q.uz)
      if (Math.abs(gone - whole * u) > degrees || Math.abs(left - whole * (1 - u)) > degrees) return false
    }
    return true
  }

  /** What was in hand over samples 0 to `end`, or nothing. */
  private held(end: number): HeldPoint[] | null {
    let out: HeldPoint[] = [[0, this.span[0].item]]
    for (let i = 1; i <= end; i++) if (this.span[i].item !== this.span[i - 1].item) out.push([this.span[i].t - this.span[0].t, this.span[i].item])
    if (out.length === 1 && out[0][1] === '') return null
    if (out.length > MAX_ITEMS) out = [out[0], ...out.slice(-(MAX_ITEMS - 1))]
    return out
  }
}

const same = (a: LookPoint, b: LookPoint): boolean => a.length === b.length && a.every((v, i) => i === 0 || v === b[i])

/** A sample's look point: its direction, and a flying ship's top after it. */
function lookOf(s: Sample, dt: number): LookPoint {
  const l = direction(dt, s.lx, s.ly, s.lz)
  if (!s.top) return l
  const u = direction(0, s.ux, s.uy, s.uz)
  return [l[0], l[1], l[2], l[3], u[1], u[2], u[3]]
}

function direction(dt: number, x: number, y: number, z: number): LookPoint {
  const n = Math.max(Math.abs(x), Math.abs(y), Math.abs(z))
  if (!(n > 0)) return [dt, 0, 0, 127]
  // -0 is written as 0.
  const part = (v: number): number => Math.round((v / n) * 127) + 0
  return [dt, part(x), part(y), part(z)]
}

function sampleOf(f: LiveFrame, t: number): Sample {
  return { t, x: f.x, y: f.y, z: f.z, mode: f.mode, lx: f.look[0], ly: f.look[1], lz: f.look[2], item: f.item, top: !!f.attitude, ux: f.up[0], uy: f.up[1], uz: f.up[2] }
}

/** A place read in sixteenths is another place. */
const moved = (a: Sample, b: Sample): boolean => Math.max(Math.abs(a.x - b.x), Math.abs(a.y - b.y), Math.abs(a.z - b.z)) > 0.5 / PER_GIBSON || (b.mode === IN_AIR && a.y !== b.y)
const turned = (a: Sample, b: Sample): boolean => degreesBetween(a.lx, a.ly, a.lz, b.lx, b.ly, b.lz) > 0.5 || a.top !== b.top || (b.top && degreesBetween(a.ux, a.uy, a.uz, b.ux, b.uy, b.uz) > 0.5)
const shipOf = (f: LiveFrame): string => (f.ship ? `${f.ship[0]}:${f.ship[1]}:${Math.round(f.ship[2] / 10)}:${f.ship[3] ?? ''}` : '')
