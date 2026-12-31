/**
 * stirring.ts - how a Stirring stirs: the busy routes' sprite (the kind 'lifeship', named Stirring since owner,
 * 2026-12-25: "i hate the lifeships [...] id prefer that lifeships were called stirrings. their appearance should be
 * like the dot sprites, and the grid they operate on should be the Cyberspace gibson grid itself - 1 light per gibson.
 * so a pattern looks more like a swarm. the lights fade on and fade off quickly, never moving or blinking").
 *
 * A Stirring is a loose cluster of lit gibsons that crawls along its leg (trailFollower.ts): every tick a few cells
 * light up round a head that moves along the route, most of them ahead of it, and each stays lit for a few ticks, the
 * ones lit furthest ahead longest. So cells are born at the leading edge and go out at the trailing edge, and the
 * cluster crawls along the path with a living, irregular flicker that looks like a game of life without being one
 * (owner, 2026-12-25: "it doesnt have to be a real game of 3d life. just a pattern that resembles it. randomness is
 * nice. the effect is the lights crawling across the grid, not the patterns themselves").
 *
 * Every cell is a whole gibson, world-aligned. Nothing here reads anything but the follower's genome and the wall
 * clock, and the arithmetic is integer hashing plus + - * / and a square root, which every device rounds alike, so
 * every device holding the hop lights the same cells at the same moment. Nobody else's actions move a Stirring: it
 * never follows, approaches or flees anyone. Look only (DECK-0011 §6).
 */

import type { Position } from '../space'

/** How long a tick is, ms: the genome picks from STIR_TICK_MS[0] to STIR_TICK_MS[1]. */
export const STIR_TICK_MS: readonly [number, number] = [170, 240]
/** How far the head moves a tick, gibsons: about one and a half to two gibsons a second. */
export const STIR_STEP = 0.35
/** The longest stretch of a leg a Stirring crawls, gibsons: the end of the leg, where it comes into the busy chunk. */
export const STIR_RUN_MAX = 192
/** Ticks it rests, dark, at each end of its run: longer than a cell lives, so the way out and the way back never touch. */
export const STIR_REST_TICKS = 12
/** The longest a cell stays lit, ticks, and the most cells lit in a tick. */
export const STIR_LIFE_MAX = 7
export const STIR_CELLS_TICK = 9
/** The most cells lit at once: never more than a tick's cells times the longest life. */
export const STIR_CELLS_MAX = 64
/** How long a cell takes to come on, and to go off, ms (owner: "fade on and fade off quickly"). Both under a tick. */
export const STIR_FADE_ON_MS = 120
export const STIR_FADE_OFF_MS = 170
/** Where a cell may light, round the head: from STIR_BEHIND behind it to STIR_AHEAD ahead along the way, STIR_WIDE round it. */
export const STIR_BEHIND = 2.5
export const STIR_AHEAD = 4.5
export const STIR_WIDE = 1.6

/**
 * A Stirring's colour, one for each, from its genome byte 30: each a share of 256, the commonest first (owner: "the
 * lights can have appropriately cyberspace-themed colors. maybe white is least rare"). Linear RGB, about alike in
 * light: the white a little under full, since three channels carry more light than one.
 * Change a share here and nowhere else; the shares add up to 256.
 */
export const STIR_COLOURS: readonly { id: string; name: string; share: number; rgb: readonly [number, number, number] }[] = [
  { id: 'white', name: 'White', share: 128, rgb: [0.7, 0.74, 0.8] },
  { id: 'cyan', name: 'Blue', share: 64, rgb: [0.12, 0.82, 1] },
  { id: 'violet', name: 'Violet', share: 32, rgb: [0.52, 0.26, 1] },
  { id: 'magenta', name: 'Magenta', share: 20, rgb: [1, 0.16, 0.72] },
  { id: 'gold', name: 'Gold', share: 10, rgb: [1, 0.6, 0.1] },
  { id: 'green', name: 'Green', share: 2, rgb: [0.38, 1, 0.52] },
]

/** A colour of STIR_COLOURS by its id; white for any other. */
export const stirColourById = (id: string): (typeof STIR_COLOURS)[number] => STIR_COLOURS.find((c) => c.id === id) ?? STIR_COLOURS[0]

/** The colour a genome byte picks (STIR_COLOURS). */
export function stirColourOf(byte: number): (typeof STIR_COLOURS)[number] {
  let at = byte & 255
  for (const c of STIR_COLOURS) { if (at < c.share) return c; at -= c.share }
  return STIR_COLOURS[STIR_COLOURS.length - 1]
}

/** Everything a Stirring's crawl reads, worked out once from its leg and genome. Gibsons from the leg's start. */
export interface StirPlan {
  tickMs: number
  /** Added to the wall clock, ms: where in its cycle it is at wall time 0. */
  phaseMs: number
  seed: number
  /** Its run: from `a` to `b` (the leg's end), `len` gibsons along `u`. */
  a: readonly [number, number, number]
  b: readonly [number, number, number]
  u: readonly [number, number, number]
  len: number
  /** Ticks of a run one way, and of a whole cycle: out, rest, back, rest. */
  ticks: number
  cycle: number
  /** Its colour, STIR_COLOURS's id, and how many new cells a tick it lights, at the most (3 or 4 clusters of 1 to 3). */
  colour: string
  clumps: number
}

const posMod = (v: number, m: number): number => ((v % m) + m) % m

/** A Stirring's plan from its leg (`from` to `to`, gibsons) and its genome (32 bytes). */
export function stirPlan(from: Position, to: Position, d: Uint8Array): StirPlan {
  const dx = Number(to.x - from.x), dy = Number(to.y - from.y), dz = Number(to.z - from.z)
  const whole = Math.sqrt(dx * dx + dy * dy + dz * dz)
  const u: [number, number, number] = whole > 0 ? [dx / whole, dy / whole, dz / whole] : [1, 0, 0]
  const len = Math.min(whole, STIR_RUN_MAX)
  const b: [number, number, number] = [dx, dy, dz]
  const a: [number, number, number] = [dx - u[0] * len, dy - u[1] * len, dz - u[2] * len]
  const tickMs = STIR_TICK_MS[0] + Math.floor(((STIR_TICK_MS[1] - STIR_TICK_MS[0]) * d[11]) / 256)
  const ticks = Math.max(1, Math.ceil(len / STIR_STEP)) + 1
  const cycle = 2 * (ticks + STIR_REST_TICKS)
  const phaseMs = Math.floor((((d[9] << 8) | d[10]) * cycle * tickMs) / 65536)
  const seed = ((d[13] << 24) | (d[14] << 16) | (d[15] << 8) | d[16]) >>> 0
  return { tickMs, phaseMs, seed, a, b, u, len, ticks, cycle, colour: stirColourOf(d[30]).id, clumps: 3 + (d[12] & 1) }
}

/** How long a run takes one way, ms. */
export const stirRunMs = (p: StirPlan): number => p.ticks * p.tickMs

/** Where the head is at wall time `wallMs`, gibsons from the leg's start, into `out`: the middle of what is lit. */
export function stirHead(p: StirPlan, wallMs: number, out: [number, number, number] = [0, 0, 0]): [number, number, number] {
  const c = posMod((wallMs + p.phaseMs) / p.tickMs, p.cycle)
  const T = p.ticks, R = STIR_REST_TICKS
  let from = p.a, sign = 1, s = 0
  if (c < T) s = Math.min(p.len, c * STIR_STEP)
  else if (c < T + R) s = p.len
  else if (c < 2 * T + R) { from = p.b; sign = -1; s = Math.min(p.len, (c - T - R) * STIR_STEP) } else s = 0
  for (let i = 0; i < 3; i++) out[i] = from[i] + sign * p.u[i] * s
  return out
}

/** A 32-bit mix (lowbias32): integer only, the same everywhere. */
function mix(h: number): number {
  h ^= h >>> 16; h = Math.imul(h, 0x7feb352d)
  h ^= h >>> 15; h = Math.imul(h, 0x846ca68b)
  h ^= h >>> 16
  return h >>> 0
}

/** The random numbers of tick `g`, 0 to 1, from the seed alone. */
class TickRandom {
  private s = 0
  start(seed: number, g: number): void {
    const lo = posMod(g, 4294967296) >>> 0, hi = Math.floor(g / 4294967296) >>> 0
    this.s = mix(seed ^ mix(lo ^ mix((hi + 0x9e3779b9) >>> 0)))
  }
  next(): number {
    this.s = (this.s + 0x6d2b79f5) >>> 0
    return mix(this.s) / 4294967296
  }
}

/** A cell lit in a tick: where (whole gibsons from the leg's start) and for how many ticks. */
export interface StirSpark { x: number; y: number; z: number; life: number }

const rnd = new TickRandom()
const NEIGH: [number, number, number][] = []
for (let x = -1; x <= 1; x++) for (let y = -1; y <= 1; y++) for (let z = -1; z <= 1; z++) if (x || y || z) NEIGH.push([x, y, z])

/**
 * The cells tick `g` (counted from wall time 0 with the phase added) lights, into `out` (cleared first); none while
 * it rests. A few clusters of one to three neighbouring cells round the head, most ahead of it, the ones ahead living
 * longest.
 */
export function stirSparks(p: StirPlan, g: number, out: StirSpark[]): StirSpark[] {
  out.length = 0
  const c = posMod(g, p.cycle), T = p.ticks, R = STIR_REST_TICKS
  let from = p.a, sign = 1, k: number
  if (c < T) k = c
  else if (c >= T + R && c < 2 * T + R) { from = p.b; sign = -1; k = c - T - R } else return out
  const s = Math.min(p.len, k * STIR_STEP)
  const f0 = sign * p.u[0], f1 = sign * p.u[1], f2 = sign * p.u[2]
  const hx = from[0] + f0 * s, hy = from[1] + f1 * s, hz = from[2] + f2 * s
  // Two ways square to the route: across the axis it least runs along, then square to both.
  const ax = Math.abs(f0), ay = Math.abs(f1), az = Math.abs(f2)
  const e0 = ax <= ay && ax <= az ? 1 : 0, e1 = !e0 && ay <= az ? 1 : 0, e2 = !e0 && !e1 ? 1 : 0
  let p0 = f1 * e2 - f2 * e1, p1 = f2 * e0 - f0 * e2, p2 = f0 * e1 - f1 * e0
  const pl = Math.sqrt(p0 * p0 + p1 * p1 + p2 * p2)
  p0 /= pl; p1 /= pl; p2 /= pl
  const q0 = f1 * p2 - f2 * p1, q1 = f2 * p0 - f0 * p2, q2 = f0 * p1 - f1 * p0
  rnd.start(p.seed, g)
  for (let n = 0; n < p.clumps && out.length < STIR_CELLS_TICK; n++) {
    // Along the way: from STIR_BEHIND behind to STIR_AHEAD ahead, leaning ahead.
    const along = -STIR_BEHIND + (STIR_BEHIND + STIR_AHEAD) * Math.sqrt(rnd.next())
    // Across it: somewhere in a disc of STIR_WIDE.
    let x = 0, y = 0
    for (let t = 0; t < 8; t++) { x = 2 * rnd.next() - 1; y = 2 * rnd.next() - 1; if (x * x + y * y <= 1) break }
    const cx = Math.round(hx + f0 * along + (p0 * x + q0 * y) * STIR_WIDE)
    const cy = Math.round(hy + f1 * along + (p1 * x + q1 * y) * STIR_WIDE)
    const cz = Math.round(hz + f2 * along + (p2 * x + q2 * y) * STIR_WIDE)
    // The further ahead it lights, the longer it stays, so cells go out behind.
    const life = Math.min(STIR_LIFE_MAX, Math.max(1, 1 + Math.floor((along + STIR_BEHIND) * 0.75) + Math.floor(rnd.next() * 2)))
    out.push({ x: cx, y: cy, z: cz, life })
    const more = Math.floor(rnd.next() * 3)
    for (let m = 0; m < more && out.length < STIR_CELLS_TICK; m++) {
      const o = NEIGH[Math.floor(rnd.next() * NEIGH.length)]
      const l = Math.min(STIR_LIFE_MAX, Math.max(1, life + Math.floor(rnd.next() * 3) - 1))
      out.push({ x: cx + o[0], y: cy + o[1], z: cz + o[2], life: l })
    }
  }
  return out
}

/**
 * The cells a Stirring shows, kept by tick: worked out again only when the tick changes (a few times a second), then
 * each frame only their light. A cell lit again while lit stays lit, so none ever blinks; a cell is on from the first
 * tick of its run of being lit to the end of the last.
 */
export class StirCells {
  /** Cells shown this tick: whole gibsons from the leg's start, x y z each. */
  readonly xyz = new Int32Array((STIR_CELLS_MAX + STIR_CELLS_TICK) * 3)
  /** When each came on and goes off, ms on the plan's clock (the wall clock plus its phase); Infinity: not this tick. */
  readonly on = new Float64Array(STIR_CELLS_MAX + STIR_CELLS_TICK)
  readonly off = new Float64Array(STIR_CELLS_MAX + STIR_CELLS_TICK)
  count = 0
  private tick = NaN
  private still = false
  private sparks: StirSpark[] = []
  private runs = new Map<string, { x: number; y: number; z: number; spans: number[] }>()

  constructor(readonly plan: StirPlan) {}

  /**
   * Bring the cells to wall time `wallMs`; returns how many are shown. `still` (reduced motion): it holds, lit, at the
   * busy end of its leg, as its first run ends there (the same cells at every moment, on every device), and never crawls.
   */
  at(wallMs: number, still = false): number {
    const p = this.plan
    const g = still ? p.ticks - 1 : Math.floor((wallMs + p.phaseMs) / p.tickMs)
    if (g === this.tick && still === this.still) return this.count
    this.tick = g
    this.still = still
    const runs = this.runs
    runs.clear()
    // Every cell lit in the last STIR_LIFE_MAX ticks, and this one: all that can be lit now or have just gone off.
    for (let t = g - STIR_LIFE_MAX; t <= g; t++) {
      for (const s of stirSparks(p, t, this.sparks)) {
        if (t + s.life < g) continue
        const key = `${s.x},${s.y},${s.z}`
        let r = runs.get(key)
        if (!r) { r = { x: s.x, y: s.y, z: s.z, spans: [] }; runs.set(key, r) }
        r.spans.push(t, t + s.life)
      }
    }
    let n = 0
    for (const r of runs.values()) {
      // The spans of one cell, joined where they meet or overlap; the one that holds this tick, or ended at its start.
      const sp = r.spans
      let best0 = Infinity, best1 = -Infinity
      // Spans come in the order their ticks were: by start.
      let s0 = sp[0], s1 = sp[1]
      const take = (): void => { if (s0 <= g && s1 >= g) { best0 = s0; best1 = s1 } }
      for (let i = 2; i < sp.length; i += 2) {
        if (sp[i] <= s1) s1 = Math.max(s1, sp[i + 1])
        else { take(); s0 = sp[i]; s1 = sp[i + 1] }
      }
      take()
      if (best0 === Infinity || n >= this.on.length) continue
      this.xyz[n * 3] = r.x; this.xyz[n * 3 + 1] = r.y; this.xyz[n * 3 + 2] = r.z
      this.on[n] = best0 * p.tickMs
      this.off[n] = best1 * p.tickMs
      n++
    }
    this.count = n
    return n
  }

  /**
   * How lit cell `i` is at wall time `wallMs`, 0 to 1: up over STIR_FADE_ON_MS, down over STIR_FADE_OFF_MS. Held
   * still (at(wallMs, true)): fully lit while its cell holds the held tick, whatever the time; no fade, as nothing changes.
   */
  light(i: number, wallMs: number): number {
    if (this.still) return this.off[i] > this.tick * this.plan.tickMs ? 1 : 0
    const T = wallMs + this.plan.phaseMs
    const on = this.on[i], off = this.off[i]
    if (T < on) return 0
    if (T >= off) return Math.max(0, 1 - (T - off) / STIR_FADE_OFF_MS)
    return Math.min(1, (T - on) / STIR_FADE_ON_MS)
  }
}
