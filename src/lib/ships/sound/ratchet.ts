/**
 * ratchet.ts - the metal of a refuel (shipVoice.ts refuel): the teeth of a ratchet, and the lock they end in, as samples:
 * apart, since the teeth sound at the tap and the lock when the core is really in. Struck metal is a handful of tones that are not in tune with one another, each dying at its own rate, so that is what
 * is written here: a few hundred thousand additions, once a tap, rather than sixty nodes.
 */

/** When each tooth falls, and the soonest the core seats, seconds from the tap. */
export interface Ratchet { teeth: readonly number[]; lock: number }

/** A hand's ratchet: three or four teeth, each closer than the last, no two taps alike. */
export function ratchetTimes(rand: () => number): Ratchet {
  const count = rand() < 0.5 ? 3 : 4
  let gap = (count === 3 ? 0.122 : 0.1) * (0.94 + 0.12 * rand()), at = 0.004
  const teeth = [at]
  for (let i = 1; i < count; i++) {
    at += gap; teeth.push(at)
    // Always closer than the last, never by the same share.
    gap *= 0.72 + 0.16 * rand()
  }
  return { teeth, lock: at + Math.max(0.05, gap) }
}

/** Seconds of metal after the last tooth, and after the lock. */
const TOOTH_RING = 0.16, LOCK_RING = 0.42

interface Metal { tone: (at: number, note: number, level: number, fall: number, rise?: number) => void; strike: (at: number, level: number, fall: number, edge: number) => void; near: (v: number, by: number) => number; done: () => Float32Array<ArrayBuffer> }

/** `seconds` of silence to strike metal in, `rate` samples a second, every note of it times `pitch`. */
function metal(seconds: number, rate: number, rand: () => number, pitch: number): Metal {
  const y = new Float32Array(new ArrayBuffer(Math.ceil(seconds * rate) * 4))
  /** One tone of a struck piece: `hz`, `level`, and the seconds it takes to fall to a third. */
  const tone = (at: number, note: number, level: number, fall: number, rise = 0.0004): void => {
    const hz = note * pitch
    if (hz > rate * 0.45) return
    const from = Math.floor(at * rate), n = Math.min(y.length - from, Math.ceil(fall * 7 * rate))
    const turn = 2 * Math.cos((2 * Math.PI * hz) / rate), k = Math.exp(-1 / (fall * rate)), r = Math.exp(-1 / (rise * rate))
    let a = 0, b = -Math.sin((2 * Math.PI * hz) / rate), env = level, up = 1
    for (let i = 0; i < n; i++) { y[from + i] += a * env * (1 - up); const next = turn * a - b; b = a; a = next; env *= k; up *= r }
  }
  /** Metal on metal, before it rings: a few thousandths of a second of noise, its low end taken out by `edge` (0 to 1). */
  const strike = (at: number, level: number, fall: number, edge: number): void => {
    const from = Math.floor(at * rate), n = Math.min(y.length - from, Math.ceil(fall * 7 * rate)), k = Math.exp(-1 / (fall * rate))
    let env = level, last = 0
    for (let i = 0; i < n; i++) { const w = rand() * 2 - 1; y[from + i] += (w - edge * last) * env * Math.min(1, i / 8); last = w; env *= k }
  }
  const near = (v: number, by: number): number => v * (1 - by + 2 * by * rand())
  /** Nothing left at the end, whatever was struck. */
  const done = (): Float32Array<ArrayBuffer> => { const end = Math.floor(0.02 * rate); for (let i = 0; i < end; i++) y[y.length - 1 - i] *= i / end; return y }
  return { tone, strike, near, done }
}

/** The teeth, from the tap. */
export function teethSamples(rate: number, { teeth }: Ratchet, rand: () => number, pitch = 1): Float32Array<ArrayBuffer> {
  const { tone, strike, near, done } = metal(teeth[teeth.length - 1] + TOOTH_RING, rate, rand, pitch)
  teeth.forEach((at, i) => {
    // The pawl rides up the tooth, a scrape, then drops: the drop is the click. Each a little higher and firmer.
    const up = Math.pow(1.085, i) * near(1, 0.012), firm = near(1.2 + 0.13 * i, 0.09)
    if (i > 0) strike(at - near(0.016, 0.2), 0.05 * firm, 0.004, 0.8)
    strike(at, 0.34 * firm, 0.0016, 0.55)
    tone(at, 1130 * up, 0.3 * firm, near(0.016, 0.2))
    tone(at, 1910 * up, 0.24 * firm, near(0.013, 0.2))
    tone(at, 3240 * up, 0.17 * firm, near(0.01, 0.2))
    tone(at, 5080 * up, 0.08 * firm, 0.006)
    // The housing it is bolted to takes the knock.
    tone(at, 318 * up, 0.24 * firm, 0.014)
  })
  return done()
}

/** The lock, from the moment the core seats. */
export function lockSamples(rate: number, rand: () => number, pitch = 1): Float32Array<ArrayBuffer> {
  const { tone, strike, near, done } = metal(LOCK_RING, rate, rand, pitch)
  // Two faces meeting a hair apart, the weight behind them, and heavy metal that is damped at once.
  const m = near(1, 0.025)
  strike(0, 0.5, 0.0024, 0.35)
  strike(near(0.011, 0.2), 0.24, 0.003, 0.5)
  tone(0, 82 * m, 0.44, 0.06, 0.002)
  tone(0, 147 * m, 0.45, 0.05, 0.0012)
  tone(0, 263 * m, 0.46, 0.042)
  tone(0, 431 * m, 0.46, 0.036)
  tone(0, 702 * m, 0.42, 0.03)
  tone(0, 1187 * m, 0.3, 0.03)
  tone(0.011, 1874 * m, 0.15, 0.034)
  tone(0.011, 2790 * m, 0.08, 0.026)
  return done()
}
