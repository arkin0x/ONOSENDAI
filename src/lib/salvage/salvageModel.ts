/**
 * salvageModel.ts - what a Salvage looks like, made in code as the missile's dart is (lib/swarm/missileModel.ts): a
 * gyroscope, one, two or three blade-thin rings round a cut Gibsonite, one ring for each tier, as its recipe's rings
 * stand: Ferrovein lying flat, Cobaltine standing across it, Prismite standing through both. It is the prize toy, the
 * card's pictures and the bag's picture; and, without its stone, the rings the Compiler wears under its head
 * (terrain/HeldCompiler.tsx) and both tools wear in their pictures (scripts/salvage-icons.mjs).
 *
 * Each ring is an edge outside and an edge inside with a lit groove between, drawn out to eight points, with four long
 * spurs through it; needles run in from the spurs and stop short of the stone. Flat facets, no box anywhere.
 */

import type { ToyGeometry } from '../blueprint/toyModel'

type V = readonly [number, number, number]
type Rgb = readonly [number, number, number]

const rgb = (hex: string): Rgb => {
  const n = parseInt(hex.slice(1), 16)
  return [((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255]
}

/** The blocks' own colours (lib/terrain/blocks.ts), body and edge: Ferrovein, Cobaltine and Prismite rings, Rustband spurs, the Gibsonite. */
const RINGS: ReadonlyArray<{ body: Rgb; edge: Rgb; lit: Rgb }> = [
  { body: rgb('#7d888b'), edge: rgb('#e7a800'), lit: rgb('#ffd45c') },
  { body: rgb('#2c5273'), edge: rgb('#5a9bff'), lit: rgb('#9cc6ff') },
  { body: rgb('#7a35c8'), edge: rgb('#c08cff'), lit: rgb('#e9d2ff') },
]
const SPUR = { body: rgb('#b34a0a'), edge: rgb('#ff9a3c') }
const STONE = { dark: rgb('#7a0a8c'), mid: rgb('#c81fd6'), lit: rgb('#ff7dff') }

/** A ring's band at `thin` 1, in its radii: its inner edge's deepest (at its points) and its outer edge's furthest, and its half height. */
export const RING_BAND_EDGES = { inner: 0.09, outer: 0.16, half: 0.085 } as const

/** How far each ring's middle is from the stone; each clears the one inside it. */
export const RING_RADII: readonly [number, number, number] = [1, 1.2, 1.4]

/** Triangles gathered with a colour each. */
class Soup {
  p: number[] = []
  c: number[] = []
  tri(a: V, b: V, d: V, k: Rgb): void { this.p.push(...a, ...b, ...d); for (let i = 0; i < 3; i++) this.c.push(...k) }
  quad(a: V, b: V, d: V, e: V, k: Rgb): void { this.tri(a, b, d, k); this.tri(a, d, e, k) }
}

/** A long eight-sided needle from `a` to `b`, widest `w` at `at` of the way along, pointed at both ends. */
function needle(s: Soup, a: V, b: V, w: number, at: number, dark: Rgb, lit: Rgb): void {
  const d: V = [b[0] - a[0], b[1] - a[1], b[2] - a[2]]
  const l = Math.hypot(d[0], d[1], d[2]) || 1
  const n: V = [d[0] / l, d[1] / l, d[2] / l]
  const t: V = Math.abs(n[1]) < 0.9 ? [0, 1, 0] : [1, 0, 0]
  const cross = (x: V, y: V): V => [x[1] * y[2] - x[2] * y[1], x[2] * y[0] - x[0] * y[2], x[0] * y[1] - x[1] * y[0]]
  const u0 = cross(n, t)
  const ul = Math.hypot(u0[0], u0[1], u0[2])
  const u: V = [u0[0] / ul, u0[1] / ul, u0[2] / ul]
  const v = cross(n, u)
  const m: V = [a[0] + d[0] * at, a[1] + d[1] * at, a[2] + d[2] * at]
  const round = Array.from({ length: 8 }, (_, i): V => {
    const r = (Math.PI * i) / 4
    // Two sides narrow, two wide: a blade rather than a rod.
    const c = Math.cos(r) * w, q = Math.sin(r) * w * 0.55
    return [m[0] + u[0] * c + v[0] * q, m[1] + u[1] * c + v[1] * q, m[2] + u[2] * c + v[2] * q]
  })
  round.forEach((p, i) => {
    const q = round[(i + 1) % 8]
    const k = i % 2 ? lit : dark
    s.tri(a, q, p, k)
    s.tri(b, p, q, k)
  })
}

const SEGMENTS = 96
/** How far a ring's edge is out at an angle: eight points, long at the quarters, drawn in between them. */
const swell = (a: number): number => {
  const q = Math.pow(Math.abs(Math.cos(a * 2)), 9)
  const h = Math.pow(Math.abs(Math.sin(a * 2)), 14)
  return q + 0.5 * h
}

/**
 * One ring in the XZ plane about the origin, radius `r`, its parts turned into place by `put`. `thin` scales its band
 * (how far its edges stand in and out from `r`, and its height) about its middle line, the same faces and colours: 1 is
 * every tool's own; the Brawler's launchers wear a slimmer band (lib/ships/brawler/rings.ts RING_BAND).
 */
function ring(s: Soup, r: number, look: (typeof RINGS)[number], put: (p: V) => V, spurs: boolean, thin = 1): void {
  const at = (rad: number, y: number, a: number): V => put([Math.cos(a) * rad, y, Math.sin(a) * rad])
  for (let i = 0; i < SEGMENTS; i++) {
    const a = (2 * Math.PI * i) / SEGMENTS, b = (2 * Math.PI * (i + 1)) / SEGMENTS
    const out = (x: number): number => r + thin * (0.075 + 0.085 * swell(x))
    const inn = (x: number): number => r - thin * (0.06 + 0.03 * swell(x))
    const high = (x: number): number => thin * (0.05 + 0.035 * swell(x))
    for (const y of [1, -1]) {
      const q = (p1: V, p2: V, p3: V, p4: V, k: Rgb): void => (y > 0 ? s.quad(p1, p2, p3, p4, k) : s.quad(p4, p3, p2, p1, k))
      const oa = at(out(a), 0, a), ob = at(out(b), 0, b), ia = at(inn(a), 0, a), ib = at(inn(b), 0, b)
      const ha = at(r + thin * 0.028, y * high(a), a), hb = at(r + thin * 0.028, y * high(b), b)
      const la = at(r - thin * 0.018, y * high(a), a), lb = at(r - thin * 0.018, y * high(b), b)
      const ga = at(r + thin * 0.005, y * high(a) * 0.62, a), gb = at(r + thin * 0.005, y * high(b) * 0.62, b)
      // Out to the outer edge, the groove's two lit walls, and in to the inner edge.
      q(oa, ob, hb, ha, i % 12 === 0 || i % 12 === 11 ? look.edge : look.body)
      q(ha, hb, gb, ga, look.lit)
      q(ga, gb, lb, la, look.edge)
      q(la, lb, ib, ia, look.body)
    }
  }
  if (!spurs) return
  for (let i = 0; i < 4; i++) {
    const a = (Math.PI / 2) * i
    needle(s, at(r + 0.42, 0, a), at(r - 0.5, 0, a), 0.075, 0.42, SPUR.body, SPUR.edge)
  }
  for (let i = 0; i < 4; i++) {
    const a = Math.PI / 4 + (Math.PI / 2) * i
    needle(s, at(r + 0.24, 0, a), at(r - 0.14, 0, a), 0.05, 0.5, look.body, look.lit)
  }
}

/** The ring of each tier turned as its recipe has it: flat, standing across X, standing along Z. */
const TURNS: ReadonlyArray<(p: V) => V> = [(p) => p, ([x, y, z]) => [x, z, -y], ([x, y, z]) => [-y, x, z]]

/** The cut Gibsonite: a long eight-sided crystal, its girdle and shoulders faceted, with four thorns at its waist. */
function stone(s: Soup, k: number): void {
  const levels: ReadonlyArray<readonly [number, number, number]> = [[-0.62, 0, 0], [-0.3, 0.17, 0.5], [-0.04, 0.29, 0], [0.12, 0.25, 0.5], [0.34, 0.13, 0], [0.62, 0, 0]]
  const pt = ([y, r, off]: readonly [number, number, number], i: number): V => {
    const a = (Math.PI / 4) * (i + off)
    return [Math.cos(a) * r * k, y * k, Math.sin(a) * r * k]
  }
  for (let l = 0; l + 1 < levels.length; l++) for (let i = 0; i < 8; i++) {
    const [lo, hi] = [levels[l], levels[l + 1]]
    const col = [STONE.dark, STONE.mid, STONE.lit][(i + l) % 3]
    const j = lo[2] ? i + 1 : i
    s.tri(pt(lo, i), pt(hi, j), pt(lo, i + 1), col)
    s.tri(pt(hi, j), pt(hi, j + 1), pt(lo, i + 1), [STONE.mid, STONE.lit, STONE.mid][(i + l) % 3])
  }
  for (let i = 0; i < 4; i++) {
    const a = Math.PI / 4 + (Math.PI / 2) * i
    needle(s, [Math.cos(a) * 0.2 * k, 0, Math.sin(a) * 0.2 * k], [Math.cos(a) * 0.5 * k, 0.1 * k, Math.sin(a) * 0.5 * k], 0.045 * k, 0.25, STONE.mid, STONE.lit)
  }
}

const toy = (s: Soup): ToyGeometry => ({ positions: new Float32Array(s.p), colors: new Float32Array(s.c), index: Array.from({ length: s.p.length / 3 }, (_, i) => i) })

/** A Salvage of `tier`, about the origin, as its card, its prize and the bag show it. */
export function salvageGeometry(tier: 1 | 2 | 3): ToyGeometry {
  const s = new Soup()
  for (let t = 0; t < tier; t++) ring(s, RING_RADII[t], RINGS[t], TURNS[t], true)
  stone(s, 1.15)
  return toy(s)
}

/**
 * How a tool wears its rings: round which shafts of its model (a point on each and which way it runs), and each ring's
 * lean (radians about the two axes square to the shaft), its size and its place along the shaft, in the model's units,
 * so none meets another or what it goes round.
 */
interface Worn { round: ReadonlyArray<{ at: V; along: V }>; rings: ReadonlyArray<readonly [number, number, number, number]> }
const WORN: Readonly<Record<'compiler' | 'pod', Worn>> = {
  // Round the Compiler's neck, under its head, crossing like orbits (compilerBreaker.sno.json: the shaft is 0.53 across there).
  compiler: { round: [{ at: [0, 1.35, 0], along: [0, 1, 0] }], rings: [[0, 0, 1.6, 0], [-0.42, 0.2, 1.9, 0], [0.4, -0.3, 2.25, 0]] },
  // Round each of the Swarm Pod's two drums (swarmPodHexHive.sno.json), one below another down the barrel.
  pod: { round: [-1, 1].map((side) => ({ at: [side * 4.26, 2.4, 1.41] as V, along: [side * 0.217, 0.93, 0.296] as V })), rings: [[0, 0, 2.3, 0.72], [0.05, 0.03, 2.3, 0.02], [-0.03, 0.05, 2.3, -0.68]] },
}

/** The rings alone, one for each tier, where `tool` wears them, in its model's own frame. */
export function wornRings(tool: keyof typeof WORN, tier: 1 | 2 | 3): ToyGeometry {
  const s = new Soup()
  const w = WORN[tool]
  for (const { at, along } of w.round) {
    const l = Math.hypot(...along)
    const n: V = [along[0] / l, along[1] / l, along[2] / l]
    // Two axes square to the shaft.
    const h = Math.hypot(n[0], n[1])
    const u: V = [n[1] / h, -n[0] / h, 0]
    const v: V = [u[1] * n[2], -u[0] * n[2], u[0] * n[1] - u[1] * n[0]]
    for (let t = 0; t < tier; t++) {
      const [ax, az, k, up] = w.rings[t]
      const [cx, sx, cz, sz] = [Math.cos(ax), Math.sin(ax), Math.cos(az), Math.sin(az)]
      ring(s, 1, RINGS[t], ([x, y, z]) => {
        const y1 = y * cx - z * sx, z1 = y * sx + z * cx
        const [a, b, c]: V = [(x * cz - y1 * sz) * k, (x * sz + y1 * cz) * k + up, z1 * k]
        return [at[0] + u[0] * a + n[0] * b - v[0] * c, at[1] + u[1] * a + n[1] * b - v[1] * c, at[2] + u[2] * a + n[2] * b - v[2] * c]
      }, false)
    }
  }
  return toy(s)
}

/**
 * One ring alone, the `tier`'s own (1, 2 or 3), a unit round the origin in the XZ plane, with no spurs: for a tool that
 * turns its rings itself (the Brawler's launchers, lib/ships/brawler/rings.ts). `thin`: its band scaled (ring's `thin`).
 */
export function salvageRing(tier: 1 | 2 | 3, thin = 1): ToyGeometry {
  const s = new Soup()
  ring(s, 1, RINGS[tier - 1], (p) => p, false, thin)
  return toy(s)
}
