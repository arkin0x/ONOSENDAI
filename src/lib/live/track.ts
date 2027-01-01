/**
 * track.ts - somebody's live messages, joined end to end into one path, and
 * where that path is at a moment.
 *
 * Messages may come late, twice, out of order or not at all. `LiveTrack`
 * keeps the ones still of use in order and lays them out as knots: a place
 * and a time each, with how it is reached from the one before. Between two
 * messages that do not meet, one was lost: the gap is crossed straight where
 * the viewer's walls are clear, by way of the chain's points where they are
 * not, and is a break where neither is.
 *
 * On foot the path is the straight lines themselves, and only the pace along
 * them is smoothed, so a corner is a corner and never cuts a wall. In the air
 * and in a ship the lines are rounded into each other, never more than
 * CURVE_MAX off them.
 *
 * All places are gibsons from the viewer's origin, all times the sender's ms.
 */

import { ABOARD, ON_FOOT, type LiveMessage, type ShipState } from './message'
import { BRIDGE_SPEED, CURVE_MAX, GAP_MS, JOINT_AIR_MS, JOINT_FOOT_MS, LOOK_GAP_MS, PER_GIBSON, SAME_PLACE, SPAN_MAX_MS, UP_TURN_MS } from './tuning'
import { copyQuat, facing, slerp, turnBetween, type Quat, type Vec3 } from './turn'

/** Whether the viewer's own walls are clear between two places, gibsons from its origin. */
export type ClearHere = (ax: number, ay: number, az: number, bx: number, by: number, bz: number) => boolean

/** How a place is reached from the one before: along the path, by a short hop, by a real jump, or across a break nobody knows the way over. */
export const FLOW = 0, HOP = 1, CUT = 2, BREAK = 3
export type Join = typeof FLOW | typeof HOP | typeof CUT | typeof BREAK

interface Held {
  msg: LiveMessage
  t0: number
  t1: number
  /** Its points as gibsons from the viewer's origin. */
  at: Vec3[]
  /** Crossing from the message before begins no earlier than this: until then they were drawn where it ended. */
  from: number
}

interface Knot {
  t: number
  x: number
  y: number
  z: number
  mode: number
  join: Join
  /** How long before and after this knot the change is spread, and whether it is rounded (else only the pace changes). */
  half: number
  round: boolean
}

/** A place the chain put them at. */
export interface ChainPoint { t: number; x: number; y: number; z: number; jump: boolean }

/** What the track says at a moment. Filled in place. */
export interface Moment {
  x: number; y: number; z: number; turn: Quat
  /** Their up, unit, in Cyberspace axes: +Y but on a Mossweave wall or ceiling or a gravity well's surface (the message's `u`). */
  up: Vec3
  mode: number; item: string; ship: ShipState | null
}

export const newMoment = (): Moment => ({ x: 0, y: 0, z: 0, turn: [0, 0, 0, 1], up: [0, 1, 0], mode: ON_FOOT, item: '', ship: null })

/** How a message was taken: used, already had, over one already had, or its moment had passed. */
export type Taken = 'used' | 'repeat' | 'overlap' | 'late'

/** A message with nothing more to say for this long is not kept, ms before the moment drawn. */
const KEPT_BEHIND_MS = 3_000
const CHAIN_KEPT = 12
/** The most a way round by the chain's points may be longer than twice the straight line, gibsons. */
const DETOUR = 8
/** Whether the chain put them there between two messages: its times are whole seconds, rounded down. */
const between = (c: ChainPoint, prev: Held, h: Held): boolean => c.t + 1_000 > prev.t1 && c.t <= h.t0

export class LiveTrack {
  private held: Held[] = []
  private knots: Knot[] = []
  private turns: Array<{ t: number; q: Quat; u: Vec3 }> = []
  private items: Array<{ t: number; item: string }> = []
  private readonly chain: ChainPoint[] = []
  private readonly clear: ClearHere
  private cursor = 0

  constructor(clear: ClearHere = () => true) { this.clear = clear }

  get empty(): boolean { return this.held.length === 0 }
  /** The first moment it knows, and the last. */
  get start(): number { return this.held.length ? this.held[0].t0 : Infinity }
  get end(): number { return this.held.length ? this.held[this.held.length - 1].t1 : -Infinity }
  /** The last message ends at rest: nothing more is due for a while, and nothing is missing. */
  get resting(): boolean { return this.held.length > 0 && this.held[this.held.length - 1].msg.w > SPAN_MAX_MS }
  /** How far playing may go: past the end of a rest, but never past the end of a walk. */
  get horizon(): number { return this.resting ? Infinity : this.end }

  clearAll(): void {
    this.held = []
    this.lay()
  }

  /**
   * Take a message. `ox`, `oy`, `oz` is its room's corner, gibsons from the
   * viewer's origin; `played` the moment being drawn, or -Infinity before any
   * of it has been drawn.
   */
  add(msg: LiveMessage, ox: number, oy: number, oz: number, played: number): Taken {
    const t0 = msg.t, t1 = msg.t + msg.g
    let i = this.held.length
    while (i > 0 && this.held[i - 1].t0 > t0) i--
    const before = this.held[i - 1], after = this.held[i]
    if (before && before.t0 === t0 && before.t1 === t1) return 'repeat'
    if ((before && before.t1 > t0) || (after && after.t0 < t1) || (after && t0 === t1 && after.t0 === t0)) return 'overlap'
    // Its moment has passed. After a rest nothing was missed: they were drawn standing where it begins.
    const afterRest = !after && this.resting
    if (t0 < played && !afterRest) return 'late'
    const at = msg.m.map((p): Vec3 => [ox + p[1] / PER_GIBSON, oy + p[2] / PER_GIBSON, oz + p[3] / PER_GIBSON])
    // Set off from a rest that has been played past: nothing is lost by going back to when they must have left.
    this.held.splice(i, 0, { msg, t0, t1, at, from: afterRest ? Math.min(played, t0 - GAP_MS) : played })
    while (this.held.length > 1 && this.held[1].t0 < played - KEPT_BEHIND_MS && this.held[0].t1 < played - KEPT_BEHIND_MS) this.held.shift()
    this.lay()
    return 'used'
  }

  /** The chain put them somewhere: a way over a gap, when one is needed. */
  addChain(p: ChainPoint): void {
    let i = this.chain.length
    while (i > 0 && this.chain[i - 1].t > p.t) i--
    this.chain.splice(i, 0, p)
    if (this.chain.length > CHAIN_KEPT) this.chain.shift()
    if (this.held.length > 1) this.lay()
  }

  /** When the newest message has them set off from where the one before left them. */
  get setsOff(): number {
    const h = this.held[this.held.length - 1], prev = this.held[this.held.length - 2]
    if (!prev || h.msg.j) return h.t0
    const a = prev.at[prev.at.length - 1], b = h.at[0]
    return Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]) <= SAME_PLACE ? h.t0 : this.crossingFrom(prev, h)
  }

  /** The viewer's origin moved by this much. */
  shift(dx: number, dy: number, dz: number): void {
    for (const h of this.held) for (const p of h.at) { p[0] += dx; p[1] += dy; p[2] += dz }
    for (const c of this.chain) { c.x += dx; c.y += dy; c.z += dz }
    this.lay()
  }

  /** The strongest thing between two moments that is not simply the path going on. */
  joinBetween(after: number, upTo: number): Join {
    let out: Join = FLOW
    for (const k of this.knots) if (k.join !== FLOW && k.t > after && k.t <= upTo && (out === FLOW || k.join === CUT)) out = k.join
    return out
  }

  // ---------- Laying the messages out ----------

  private lay(): void {
    const knots: Knot[] = [], turns: Array<{ t: number; q: Quat; u: Vec3 }> = [], items: Array<{ t: number; item: string }> = []
    let up: Vec3 | null = null
    let near: Quat | null = null
    const turnTo = (t: number, look: Vec3, u: Vec3): Quat => {
      const q = facing(look, u, near, [0, 0, 0, 1])
      near = q
      const last = turns[turns.length - 1]
      turns.push({ t: last && last.t > t ? last.t : t, q, u })
      return q
    }
    for (let n = 0; n < this.held.length; n++) {
      const h = this.held[n], prev = this.held[n - 1]
      if (prev) this.bridge(prev, h, knots)
      for (let i = 0; i < h.at.length; i++) {
        const t = h.t0 + h.msg.m[i][0], p = h.at[i], mode = h.msg.m[i][4]
        const last = knots[knots.length - 1]
        const join = i === 0 && prev ? this.joinOf(prev, h) : FLOW
        if (last && last.t >= t && join === FLOW) { last.x = p[0]; last.y = p[1]; last.z = p[2]; last.mode = mode; continue }
        knots.push({ t: last && last.t >= t ? last.t + 0.01 : t, x: p[0], y: p[1], z: p[2], mode, join, half: 0, round: false })
      }
      // One point that lasts: they stood there.
      if (h.at.length === 1 && h.t1 > h.t0) knots.push({ ...knots[knots.length - 1], t: h.t1, join: FLOW })

      const u: Vec3 = h.msg.u ? [h.msg.u[0], h.msg.u[1], h.msg.u[2]] : [0, 1, 0]
      const looks = h.msg.l
      const was = turns[turns.length - 1]
      if (looks) {
        const first: Vec3 = [looks[0][1], looks[0][2], looks[0][3]]
        // A flying ship's look points carry its top (lib/live/message.ts LookPoint): its whole turn, each one as it was.
        const topOf = (i: number): Vec3 => { const l = looks[i]; return l.length >= 7 ? [l[4]!, l[5]!, l[6]!] : u }
        const tops = looks.some((l) => l.length >= 7)
        const tipped = !tops && up !== null && was !== undefined && (up[0] * u[0] + up[1] * u[1] + up[2] * u[2]) < 0.999 * Math.hypot(...up) * Math.hypot(...u)
        // Up changed: from the turn they had, over UP_TURN_MS, onto the looks of this message as the new up has them.
        const from = tipped ? h.t0 + UP_TURN_MS : -Infinity
        if (was) {
          const q = facing(first, topOf(0), near, [0, 0, 0, 1])
          const hold = Math.max(was.t, tipped ? h.t0 : h.t0 - LOOK_GAP_MS)
          if (hold > was.t && turnBetween(was.q, q) > 1) turns.push({ t: hold, q: copyQuat(was.q, [0, 0, 0, 1]), u: was.u })
        }
        let started = false
        for (let i = 0; i < looks.length; i++) {
          const t = h.t0 + looks[i][0], next = looks[i + 1]
          if (t < from && next && h.t0 + next[0] <= from) continue
          turnTo(t < from ? from : t, [looks[i][1], looks[i][2], looks[i][3]], topOf(i))
          started = true
        }
        if (!started) turnTo(h.t0, first, topOf(0))
      }
      up = u

      for (const [dt, item] of h.msg.h ?? [[0, ''] as const]) {
        if (!items.length || items[items.length - 1].item !== item) items.push({ t: h.t0 + dt, item })
      }
    }
    this.joints(knots)
    this.knots = knots
    this.turns = turns
    this.items = items
    this.cursor = 0
  }

  /** How `h` is joined to the message before it, once `bridge` has laid any way over. */
  private joinOf(prev: Held, h: Held): Join {
    if (h.msg.j) return h.msg.j === 2 ? CUT : HOP
    return this.way(prev, h) === null ? (this.jumpedBetween(prev, h) ? CUT : BREAK) : FLOW
  }

  private jumpedBetween(prev: Held, h: Held): boolean {
    return this.chain.some((c) => c.jump && between(c, prev, h))
  }

  /** The points between two messages, none when they meet or the straight line is clear; null when there is no way over. */
  private way(prev: Held, h: Held): Vec3[] | null {
    const a = prev.at[prev.at.length - 1], b = h.at[0]
    const far = Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2])
    if (far <= SAME_PLACE) return []
    if (this.jumpedBetween(prev, h)) return null
    const ms = h.t0 - this.crossingFrom(prev, h)
    if (ms <= 0 || ms > SPAN_MAX_MS || far / (ms / 1_000) > BRIDGE_SPEED) return null
    if (this.clear(a[0], a[1], a[2], b[0], b[1], b[2])) return []
    const via = this.chain.filter((c) => between(c, prev, h))
    // The shortest way round by the chain's points, in their order. One that wanders far from the straight line is none.
    let best: Vec3[] | null = null
    let least = 2 * far + DETOUR
    for (let from = 0; from < via.length; from++) {
      const legs: Vec3[] = []
      let x = a, long = 0
      for (let i = from; i < via.length; i++) {
        const v: Vec3 = [via[i].x, via[i].y, via[i].z]
        if (!this.clear(x[0], x[1], x[2], v[0], v[1], v[2])) break
        legs.push(v)
        long += Math.hypot(v[0] - x[0], v[1] - x[1], v[2] - x[2])
        x = v
        const whole = long + Math.hypot(b[0] - v[0], b[1] - v[1], b[2] - v[2])
        if (whole < least && this.clear(v[0], v[1], v[2], b[0], b[1], b[2])) { best = [...legs]; least = whole }
      }
    }
    return best
  }

  private crossingFrom(prev: Held, h: Held): number { return Math.max(prev.t1, Math.min(h.from, h.t0)) }

  /** The knots between the end of `prev` and the start of `h`: a rest, or the way over what was lost. */
  private bridge(prev: Held, h: Held, knots: Knot[]): void {
    const last = knots[knots.length - 1]
    if (h.t0 <= last.t) return
    const way = h.msg.j ? null : this.way(prev, h)
    const from = this.crossingFrom(prev, h)
    const b = h.at[0]
    // A rest, a jump or a break: they stand where they were until the moment it begins.
    if (way === null || Math.hypot(b[0] - last.x, b[1] - last.y, b[2] - last.z) <= SAME_PLACE) return
    if (from > last.t) knots.push({ ...last, t: from, join: FLOW })
    if (!way.length) return
    let whole = 0
    const legs = [[last.x, last.y, last.z] as Vec3, ...way, b]
    const long = legs.map((p, i) => (whole += i ? Math.hypot(p[0] - legs[i - 1][0], p[1] - legs[i - 1][1], p[2] - legs[i - 1][2]) : 0))
    way.forEach((p, i) => knots.push({ t: from + (h.t0 - from) * (long[i + 1] / whole), x: p[0], y: p[1], z: p[2], mode: last.mode, join: FLOW, half: 0, round: false }))
  }

  /** How each knot is smoothed. */
  private joints(k: Knot[]): void {
    for (let i = 1; i < k.length - 1; i++) {
      const a = k[i - 1], p = k[i], b = k[i + 1]
      if (p.join !== FLOW || b.join !== FLOW) continue
      const d1 = p.t - a.t, d2 = b.t - p.t
      // The lines before and after both leave the ground alone: they are rounded into each other.
      const round = a.mode !== ON_FOOT && p.mode !== ON_FOOT
      let half = Math.min(round ? JOINT_AIR_MS : JOINT_FOOT_MS, d1 / 2, d2 / 2)
      if (round) {
        const dv = Math.hypot((b.x - p.x) / d2 - (p.x - a.x) / d1, (b.y - p.y) / d2 - (p.y - a.y) / d1, (b.z - p.z) / d2 - (p.z - a.z) / d1)
        if (dv * half > 4 * CURVE_MAX) half = (4 * CURVE_MAX) / dv
        const u1 = half / d1, u2 = half / d2
        p.round = this.clear(p.x + (a.x - p.x) * u1, p.y + (a.y - p.y) * u1, p.z + (a.z - p.z) * u1, p.x + (b.x - p.x) * u2, p.y + (b.y - p.y) * u2, p.z + (b.z - p.z) * u2)
        if (!p.round) half = Math.min(half, JOINT_FOOT_MS)
      }
      p.half = half
    }
  }

  // ---------- Reading ----------

  /** Where they are at moment `t`, into `out`. False when nothing is known of it. */
  at(t: number, out: Moment): boolean {
    const k = this.knots
    if (!k.length || t < k[0].t) return false
    let i = this.cursor
    if (i >= k.length || k[i].t > t) i = 0
    while (i + 1 < k.length && k[i + 1].t <= t) i++
    this.cursor = i
    const p = k[i], b = k[i + 1]
    out.mode = p.mode
    if (!b || b.join !== FLOW) { out.x = p.x; out.y = p.y; out.z = p.z } else {
      const since = t - p.t, left = b.t - t
      if (since < p.half) this.joint(k[i - 1], p, b, since, out)
      else if (left < b.half) this.joint(p, b, k[i + 2], -left, out)
      else along(p, b, since / (b.t - p.t), out)
    }
    this.turnAt(t, out.turn, out.up)
    out.item = ''
    for (const h of this.items) if (h.t <= t) out.item = h.item
    out.ship = null
    if (out.mode === ABOARD) for (const h of this.held) if (h.t0 <= t && h.msg.s) out.ship = h.msg.s
    return true
  }

  /** The place `u` ms from knot `p` (before it, below 0), within its joint. */
  private joint(a: Knot, p: Knot, b: Knot, u: number, out: Moment): void {
    const d1 = p.t - a.t, d2 = b.t - p.t, h = p.half
    // The share of the change made so far, as an even push from one pace to the other makes it.
    const w = ((u + h) * (u + h)) / (4 * h)
    if (p.round) {
      out.x = p.x + ((p.x - a.x) / d1) * (u - w) + ((b.x - p.x) / d2) * w
      out.y = p.y + ((p.y - a.y) / d1) * (u - w) + ((b.y - p.y) / d2) * w
      out.z = p.z + ((p.z - a.z) / d1) * (u - w) + ((b.z - p.z) / d2) * w
      return
    }
    const l1 = Math.hypot(p.x - a.x, p.y - a.y, p.z - a.z), l2 = Math.hypot(b.x - p.x, b.y - p.y, b.z - p.z)
    const s = (l1 / d1) * (u - w) + (l2 / d2) * w
    if (s < 0) along(p, a, Math.min(1, -s / l1), out)
    else along(p, b, l2 > 0 ? Math.min(1, s / l2) : 0, out)
  }

  private turnAt(t: number, out: Quat, up: Vec3): void {
    const q = this.turns
    if (!q.length) return
    let i = 0
    while (i + 1 < q.length && q[i + 1].t <= t) i++
    const b = q[i + 1]
    if (!b || t <= q[i].t) { copyQuat(q[i].q, out); upOf(q[i].u, q[i].u, 0, up); return }
    const k = (t - q[i].t) / (b.t - q[i].t)
    slerp(q[i].q, b.q, k, out)
    upOf(q[i].u, b.u, k, up)
  }
}

/** The up `k` of the way from `a` to `b`, unit; +Y where there is none to tell (two opposite ups, half way). */
function upOf(a: Vec3, b: Vec3, k: number, out: Vec3): Vec3 {
  const x = a[0] + (b[0] - a[0]) * k, y = a[1] + (b[1] - a[1]) * k, z = a[2] + (b[2] - a[2]) * k, n = Math.hypot(x, y, z)
  if (!(n > 1e-6)) { out[0] = 0; out[1] = 1; out[2] = 0; return out }
  out[0] = x / n; out[1] = y / n; out[2] = z / n
  return out
}

function along(a: Knot, b: Knot, u: number, out: Moment): void {
  out.x = a.x + (b.x - a.x) * u
  out.y = a.y + (b.y - a.y) * u
  out.z = a.z + (b.z - a.z) * u
}
