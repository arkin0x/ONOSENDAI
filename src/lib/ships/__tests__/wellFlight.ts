/**
 * wellFlight.ts - a ship flown past wells with no app round it, for the tests and the table: the rule
 * (lib/ships/wells.ts) with fluid WALK's own push and brakes (lib/fluidWalk.ts accelerate), its steps of at most
 * 1/60 s and its longest frame.
 */
import { accelerate } from '../../fluidWalk'
import { EMPTY_CRAWL } from '../fuel'
import type { ShipKind } from '../shipDef'
import { land, lend, newRide, swing, turnBy, type ShipWell, type WellAsk, type WellRide } from '../wells'

export const SUB = 1 / 60
/** store/walkFluid.ts MAX_DT. */
export const MAX_FRAME = 0.25

export const well = (cores: number, strength = 1, x = 0, y = 0, z = 0): ShipWell => ({ x, y, z, reach: 32 * cores, core: cores, strength })

export interface Flight { kind: ShipKind; p: Float64Array; v: Float64Array; nose: Float64Array; up: Float64Array; ride: WellRide; t: number; at: boolean }
/** What the pilot does this frame: the throttle's speed, and a turn of the nose of `steer` radians a second about the up (the left positive), or `spin`, a turn about any axis by its length, radians a second. */
export interface Hands { asked: number; steer?: number; spin?: readonly number[]; empty?: boolean }

/** A ship at (x, y), its nose `deg` round from +x in the plane of x and y, already going `speed`. */
export function flight(kind: ShipKind, x: number, y: number, deg: number, speed: number, z = 0): Flight {
  const a = (deg * Math.PI) / 180
  const nose = Float64Array.of(Math.cos(a), Math.sin(a), 0)
  return { kind, p: Float64Array.of(x, y, z), v: nose.map((c) => c * speed), nose, up: Float64Array.of(0, 0, 1), ride: newRide(), t: 0, at: false }
}

const turn = new Float64Array(3)
const wayOf = (a: Float64Array): { x: number; y: number; z: number } => ({ x: a[0], y: a[1], z: a[2] })

function step(f: Flight, wells: readonly ShipWell[], h: Hands, dt: number): void {
  const k = f.kind
  const asked = h.empty ? Math.min(EMPTY_CRAWL, h.asked) : h.asked
  const ask: WellAsk = { nose: f.nose, up: f.up, asked, low: k.steps[1], burn: k.burn, decel: k.decel, steered: (h.spin ? Math.hypot(...h.spin) : h.steer ?? 0) * dt }
  lend(f.ride, f.p, f.v, wells, ask, dt)
  const half = (): void => {
    swing(f.ride, f.p, f.v, wells, ask, dt / 2, turn)
    turnBy(turn, f.nose); turnBy(turn, f.up); turnBy(turn, f.v)
  }
  half()
  if (h.steer) { turn[0] = f.up[0] * h.steer * dt; turn[1] = f.up[1] * h.steer * dt; turn[2] = f.up[2] * h.steer * dt; turnBy(turn, f.nose) }
  if (h.spin) { for (let c = 0; c < 3; c++) turn[c] = h.spin[c] * dt; turnBy(turn, f.nose); turnBy(turn, f.up) }
  const v = wayOf(f.v)
  accelerate(v, asked > 0 ? wayOf(f.nose) : { x: 0, y: 0, z: 0 }, asked > 0 ? asked + f.ride.lent : 0, k.accel, k.decel, dt)
  f.v[0] = v.x; f.v[1] = v.y; f.v[2] = v.z
  for (let c = 0; c < 3; c++) f.p[c] += f.v[c] * dt
  f.at = land(f.p, f.v, wells, ask)
  half()
  f.t += dt
}

export const speedOf = (f: Flight): number => Math.hypot(f.v[0], f.v[1], f.v[2])
export interface Seen { t: number; x: number; y: number; z: number; v: number; lent: number; at: boolean }

/** Flown for `T` seconds in frames of `frame` seconds, as WALK takes them: what it did, frame by frame. */
export function fly(f: Flight, wells: readonly ShipWell[], hands: Hands | ((f: Flight) => Hands), T: number, o: { frame?: number; until?: (f: Flight) => boolean } = {}): Seen[] {
  const frame = o.frame ?? SUB
  const see = (): Seen => ({ t: f.t, x: f.p[0], y: f.p[1], z: f.p[2], v: speedOf(f), lent: f.ride.lent, at: f.at })
  const out = [see()]
  for (let i = 0, n = Math.round(T / frame); i < n; i++) {
    const h = typeof hands === 'function' ? hands(f) : hands
    for (let left = Math.min(MAX_FRAME, frame); left > 1e-9; left -= SUB) step(f, wells, h, Math.min(SUB, left))
    out.push(see())
    if (o.until?.(f)) break
  }
  return out
}

/**
 * A hand that brings the nose onto the way `to` gives and holds it there: 0.3 s late, as people are, and `rate` radians
 * a second at most.
 */
export function pointing(to: (f: Flight) => readonly number[], rate: number, asked: number, empty: boolean): (f: Flight) => Hands {
  const late: number[][] = []
  return (f) => {
    const a = to(f), n = f.nose
    const c = [n[1] * a[2] - n[2] * a[1], n[2] * a[0] - n[0] * a[2], n[0] * a[1] - n[1] * a[0]]
    const sin = Math.hypot(...c), th = Math.atan2(sin, n[0] * a[0] + n[1] * a[1] + n[2] * a[2])
    // Straight behind you, any way round is as good: about the up.
    const k = sin > 1e-6 ? th / sin : 0
    late.push(sin > 1e-6 ? c.map((x) => x * k) : th > 1 ? [...f.up].map((x) => x * th) : [0, 0, 0])
    const e = late[Math.max(0, late.length - 19)], w = Math.hypot(...e) * 2.5
    const m = w > rate ? (2.5 * rate) / w : 2.5
    return { asked, empty, spin: e.map((x) => x * m) }
  }
}
