/**
 * ratchet.ts - the metal of a refuel (shipVoice.ts refuel), as samples: the mechanism that draws the core in, from the
 * tap, and the lock it ends in, apart, since the lock sounds only when the core is really in.
 *
 * Steel, never a tune (owner, 2026-12-22, of the first one: "it doesn't sound mechanical, it sounds like a xylophone").
 * A click is a few thousandths of a second of hard noise, the pawl chattering as it lands, and what it lands on: heavy
 * parts so damped that they thud and do not ring. Their notes are drawn afresh for every click, none lasts past 60 ms,
 * and nothing climbs: the effort is in the rhythm and the weight.
 */

/** Which mechanism: a cargo strap's ratchet (take 1 of three tried, 2026-12-22; the other two are not in the app). */
export type Mechanism = 'strap'

/** One piece landing on another. */
interface Click { at: number; /** How hard, 1 for a full click. */ level: number; /** The parts it lands on, Hz, lowest and highest. */ parts: readonly [number, number]; /** Seconds the lowest takes to fall to a third. */ fall: number; /** How much is the hard edge and how much the body. */ edge: number; body: number }
/** One piece dragged over another, louder toward its end, or a push of oil when it is `low`. */
interface Drag { from: number; to: number; level: number; low?: boolean }
export interface Motion { clicks: readonly Click[]; drags: readonly Drag[]; /** The soonest the core seats, seconds from the tap. */ lock: number; /** The lock itself, from the moment the core seats. */ seat: Click }

/** What one tap sets going: every time and weight a little different, `rand` from 0 to 1. */
export function motionOf(_kind: Mechanism, rand: () => number): Motion {
  const near = (v: number, by = 0.08): number => v * (1 - by + 2 * by * rand())
  // Four heavy teeth, slower and harder as the strap tightens, the pawl dragging up each.
  const a = 0.003, b = a + near(0.07), c = b + near(0.09), d = c + near(0.115), lock = d + near(0.108, 0.05)
  const click = (at: number, level: number): Click => ({ at, level: near(level), parts: [near(130), near(620)], fall: near(0.0085), edge: near(0.92, 0.15), body: near(1, 0.12) })
  return {
    clicks: [click(a, 0.72), click(b, 0.8), click(c, 0.92), click(d, 1.05)],
    drags: [[a, b], [b, c], [c, d], [d, lock]].map(([from, to]) => ({ from: from + 0.026, to: to - 0.002, level: near(0.15, 0.2) })),
    lock, seat: { at: 0, level: 1, parts: [72, 540], fall: 0.0125, edge: 0.8, body: 1.1 },
  }
}

/** A click dies in well under this, seconds: nothing of it is made past it. */
const CLICK = 0.085

function strike(y: Float32Array, rate: number, k: Click, rand: () => number): void {
  const n = Math.ceil(CLICK * rate), hit = new Float32Array(n), body = new Float32Array(n)
  /** A hard landing: noise that is there at once and gone in a thousandth of a second or so. */
  const land = (at: number, level: number, fall: number): void => {
    const from = Math.round(at * rate), g = Math.exp(-1 / (fall * rate))
    for (let i = from, env = level; i < n && env > level * 0.001; i++, env *= g) hit[i] += (rand() * 2 - 1) * env
  }
  // It lands, chatters, and settles: the small second tick.
  land(0.0002, 1, 0.0011)
  land(0.0016 + 0.0016 * rand(), 0.35 + 0.25 * rand(), 0.0007)
  land(0.0042 + 0.0026 * rand(), 0.15 + 0.2 * rand(), 0.0006)
  land(0.011 + 0.009 * rand(), 0.24 + 0.16 * rand(), 0.0008)
  // What it lands on: seven parts, each shaken by the same landing, no two in tune and no click like the last.
  const [lo, hi] = k.parts, PARTS = 7
  for (let p = 0; p < PARTS; p++) {
    const hz = lo * (hi / lo) ** ((p + 0.15 + 0.7 * rand()) / PARTS), fall = Math.max(0.0022, k.fall * (lo / hz) ** 0.45)
    const r = Math.exp(-1 / (fall * rate)), a = 2 * r * Math.cos((2 * Math.PI * hz) / rate), b = -r * r
    const g = (0.7 + 0.6 * rand()) * (rand() < 0.5 ? -1 : 1) * (lo / hz) ** 0.35 * Math.sin((2 * Math.PI * hz) / rate)
    for (let i = 0, u = 0, v = 0; i < n; i++) { const w = g * hit[i] + a * u + b * v; v = u; u = w; body[i] += w }
  }
  // Each to its own height, so a click is as loud as it is asked to be whatever the noise happened to do.
  const top = (x: Float32Array): number => { let m = 1e-9; for (const v of x) m = Math.max(m, Math.abs(v)); return m }
  const from = Math.round(k.at * rate), close = Math.round(0.02 * rate)
  const cut = Math.exp((-2 * Math.PI * 1700) / rate)
  let low = 0
  for (let i = 0; i < n; i++) { low = hit[i] + (low - hit[i]) * cut; hit[i] -= low }
  const e = (k.level * k.edge) / top(hit), t = (k.level * k.body) / top(body)
  for (let i = 0; i < n && from + i < y.length; i++) y[from + i] += (e * hit[i] + t * body[i]) * Math.min(1, (n - i) / close)
}

function drag(y: Float32Array, rate: number, d: Drag, rand: () => number): void {
  const from = Math.round(d.from * rate), n = Math.round((d.to - d.from) * rate)
  // Steel over steel is grains, not a hiss: it catches and lets go. Oil is smooth and low, with a little air in it.
  const under = Math.exp((-2 * Math.PI * (d.low ? 60 : 1100)) / rate), over = Math.exp((-2 * Math.PI * (d.low ? 230 : 4200)) / rate)
  const slip = Math.exp(-1 / (0.0011 * rate)), often = 420 / rate
  let grain = 0, lowest = 0, smooth = 0, softer = 0
  for (let i = 0; i < n && from + i < y.length; i++) {
    const w = rand() * 2 - 1, u = i / n
    if (d.low) grain = 1; else { grain *= slip; if (rand() < often) grain = Math.min(1.4, grain + 0.3 + 0.9 * rand()) }
    lowest = w + (lowest - w) * under
    smooth = w - lowest + (smooth - (w - lowest)) * over
    softer = smooth + (softer - smooth) * over
    const swell = (0.3 + 0.7 * u * u) * Math.min(1, u / 0.12) * Math.min(1, (1 - u) / 0.04)
    y[from + i] += d.level * swell * grain * (d.low ? 7 * softer + 0.05 * w : 1.5 * smooth)
  }
}

/** The mechanism, from the tap to where the lock takes over, `rate` samples a second. */
export function motionSamples(rate: number, m: Motion, rand: () => number): Float32Array<ArrayBuffer> {
  const y = new Float32Array(new ArrayBuffer(Math.ceil(Math.max(m.lock, m.clicks[m.clicks.length - 1].at + CLICK) * rate) * 4))
  for (const d of m.drags) drag(y, rate, d, rand)
  for (const k of m.clicks) strike(y, rate, k, rand)
  return y
}

/** The lock, from the moment the core seats: the weight lands, and a hair later the catch behind it. */
export function lockSamples(rate: number, m: Motion, rand: () => number): Float32Array<ArrayBuffer> {
  const y = new Float32Array(new ArrayBuffer(Math.ceil(0.13 * rate) * 4))
  strike(y, rate, m.seat, rand)
  strike(y, rate, { ...m.seat, at: 0.019 + 0.008 * rand(), level: 0.3 * m.seat.level, parts: [m.seat.parts[0] * 2.4, m.seat.parts[1] * 1.6], edge: 0.9, body: 0.7, fall: 0.006 }, rand)
  return y
}
