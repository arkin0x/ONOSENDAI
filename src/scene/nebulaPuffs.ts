/**
 * nebulaPuffs.ts - where terrain K is extreme, a nebula: the tiers, the
 * puffs they become, and the shaders that draw them (scene/TerrainNebula.tsx).
 *
 * The owner's idea (arkinox, 2026-12-14): where K (spec §5.2, 0 to 16) is
 * extreme, draw a cloud, blue at low K and red at high K, visible at every
 * zoom without surveying, from the same K the terrain dots draw. Ruled tiers,
 * by hardness |K - 8|:
 *
 *   tier  name        blue  red   |K-8|  share of dots
 *   1     faint haze  K 3   K 13  5      about 1 in 47
 *   2     soft        K 2   K 14  6      1 in 240
 *   3     bright      K 1   K 15  7      1 in 1,930
 *   4     core        K 0   K 16  8      1 in 32,770
 *
 * "i want the nebula to feel like a cloud." Each extreme cell becomes one or
 * more soft puffs: a falloff broken up by two layers of drifting noise, so no
 * two read alike and none reads as a disc. They are added into a small
 * buffer, a quarter of the screen's width and height, where their light is
 * summed without limit; the whole buffer is then laid over the screen once
 * with a soft shoulder (1 - e^-x), so a dense cloud deepens toward its colour
 * instead of burning white, and the low resolution itself softens it. That
 * buffer is why a cloud that fills the view stays cheap on a phone: a puff
 * covers a sixteenth of the pixels it would at full size (numbers in the PR).
 *
 * Up to about 2^11 zoom neighbouring cells share their coarse K bits, so
 * extreme cells come in clouds with brighter knots inside; further out every
 * cell is its own sample and each extreme one is a small puff alone. Inside a
 * dense cloud each aligned 2x2x2 group of cells that are all extreme on the
 * same side is one larger puff instead of eight, which keeps the puff count
 * (and the pixels they cover) down without changing the cloud's shape. The
 * groups are aligned to the world's own cells, never to the volume, so a walk
 * that moves the volume finds every group as it was and nothing pops.
 *
 * Pass 2 (owner, 2026-12-16): the faint haze is a light tint and the core
 * the full hue (NEBULA_COLOURS); past the volume the same builder draws the
 * far levels, coarser cells farther out (BuildOptions stride, boost,
 * minTier; hooks/useNebulaFar.ts), darker with distance and fog but never
 * another colour (PUFF_VERTEX); and a second lay of the buffer, at the
 * cloud's own depth, dims what is behind the cloud (COMPOSITE_FRONT_FRAGMENT).
 *
 * Nothing here reads or changes K, a proof, a move or the chain: it is drawing.
 */

import type { TerrainVolume } from '../hooks/useTerrainVolume'
import { UNKNOWN } from '../lib/terrainUnknown'
import type { AxisName } from '../lib/space'

/** The ruled tiers, by hardness |K - 8| (arkinox, 2026-12-14: "build as proposed"). */
export const NEBULA_TIERS = [
  { tier: 1, name: 'faint haze', blue: 3, red: 13 },
  { tier: 2, name: 'soft', blue: 2, red: 14 },
  { tier: 3, name: 'bright', blue: 1, red: 15 },
  { tier: 4, name: 'core', blue: 0, red: 16 },
] as const

/** The nebula tier of a cell of terrain K: 0 for none (K 4 to 12), 1 faint haze up to 4 core. Anything outside 0 to 16 (UNKNOWN) is none. */
export function nebulaTier(k: number): number {
  if (!(k >= 0 && k <= 16)) return 0
  return Math.max(0, Math.abs(k - 8) - 4)
}

/** Which colour a cell's nebula is: -1 blue (low K), 1 red (high K), 0 none. */
export function nebulaSide(k: number): -1 | 0 | 1 {
  if (nebulaTier(k) === 0) return 0
  return k < 8 ? -1 : 1
}

/**
 * Colours, linear, at the faintest tier and at the core, per side (owner,
 * 2026-12-16: "I thought the deep red or blue nebulas were the strong ones
 * and the lighter nebulas were the weak ones ... A light blue to a full blue.
 * A light red or pink to a full red."). The faint haze is a light tint of
 * its hue, light blue or pink; the core is the full hue, deep blue or deep
 * red; the tiers between run from one to the other. The tint is pale: on
 * the screen (sRGB) its other channels are well over half of its hue's, so a
 * weak cloud reads light where a strong one reads deep (a tint whose others
 * stayed under half read as a dark maroon or navy, not light: 12-17 review),
 * and it glows a little brighter (PALE_LIFT). Never toward white: the others
 * stay under about seven tenths of the hue, dim or bright; and every
 * darkening after this (the distance, the shoulder) scales all three
 * channels alike, so a tier reads by its colour at any brightness.
 */
export const NEBULA_COLOURS = {
  blue: { faint: [0.33, 0.55, 1.0], core: [0.007, 0.045, 1.0] },
  red: { faint: [1.0, 0.42, 0.55], core: [1.0, 0.006, 0.012] },
} as const

/**
 * A pale cloud's lift: where a texel's colour is as pale as the faint tint
 * (its weakest channel PALE_REF of its strongest, the faint blue's) the
 * composites take its light at 1 + PALE_GLOW times their exposure, so a
 * thin haze is already light, and show it at up to 1 + PALE_LIFT times
 * their level; none at all where it is under PALE_FROM of that (the soft
 * tier and deeper, or a strong cloud with haze about it), and smoothly
 * between. So the weak haze reads light and the strong cloud deep, side by
 * side, and the thickest cloud is still a deep glow, never a wash
 * (nebulaShown is the same sum in TypeScript).
 */
export const PALE_LIFT = 0.8
export const PALE_GLOW = 1
export const PALE_REF = 0.33
export const PALE_FROM = 0.5

/** How far a tier is from the faint tint (0) to the core's full hue (1): past half way at the soft tier, so the faint haze is the pale one. */
export function tierDepth(level: number): number {
  const t = Math.min(1, Math.max(0, (level - 1) / 3))
  return 1 - (1 - t) ** 2
}

/**
 * What a texel of summed light `c` (linear) shows as on the screen, linear,
 * before the front composite's share: the composites' shoulder on its
 * brightest channel, the same scale on all three, so a thick cloud keeps its
 * hue, times the level, lifted where it is pale (PALE_LIFT). `exposure` and
 * `level` are the composites' (nebulaDraw NEBULA_EXPOSURE, NEBULA_LEVEL).
 */
export function nebulaShown(c: readonly [number, number, number], exposure: number, level: number): [number, number, number] {
  const m = Math.max(c[0], c[1], c[2])
  if (m <= 0) return [0, 0, 0]
  const lo = Math.min(c[0], c[1], c[2])
  const x = Math.min(1, Math.max(0, (lo / m / PALE_REF - PALE_FROM) / (1 - PALE_FROM)))
  const pale = x * x * (3 - 2 * x)
  const k = ((1 - Math.exp(-m * exposure * (1 + PALE_GLOW * pale))) / m) * level * (1 + PALE_LIFT * pale)
  return [c[0] * k, c[1] * k, c[2] * k]
}

/**
 * The scene's fog over the cloud, after the composites' shoulder (uFogLate): at the cloud's light-weighted harmonic
 * mean depth (the buffer's alpha over its light, as the front composite's), out along the texel's own sight line
 * (vRay: the projection's x and y scale), so by straight-line distance as the scene's. Laid on after the shoulder, it
 * darkens a thick cloud as much as a thin one (before it, a dense core would stay as bright to the fog's end). `fogged`
 * from `c` (the buffer, rgba); 1 in an 8-bit buffer, where each puff takes the fog itself.
 */
const FOG_GLSL = /* glsl */ `
    float fogged = 1.0;
    if (uFogLate > 0.5 && c.a > 0.0) {
      vec2 ndc = gl_FragCoord.xy / uResolution * 2.0 - 1.0;
      float along = (c.r + c.g + c.b) / c.a * length(vec3(ndc / vRay, 1.0));
      fogged = 1.0 - smoothstep(uFog.x, uFog.y, along);
    }`

/** The composites' shoulder and pale lift, as nebulaShown: `shown` from `c` and `m`, its brightest channel. */
const SHOWN_GLSL = /* glsl */ `
    float lo = min(c.r, min(c.g, c.b));
    float pale = smoothstep(${PALE_FROM.toFixed(3)}, 1.0, lo / max(m, 1e-4) / ${PALE_REF.toFixed(3)});
    vec3 shown = c.rgb * ((1.0 - exp(-m * uExposure * (1.0 + ${PALE_GLOW.toFixed(3)} * pale))) / max(m, 1e-4)) * uLevel * (1.0 + ${PALE_LIFT.toFixed(3)} * pale)`

/** A tier's (or a merged group's mean tier's) colour, linear, before any light: the faint tint at tier 1 to the full hue at 4 (tierDepth). PUFF_VERTEX mixes it the same way. */
export function nebulaColour(level: number, side: -1 | 1): [number, number, number] {
  const t = tierDepth(level)
  const c = side < 0 ? NEBULA_COLOURS.blue : NEBULA_COLOURS.red
  // Weighted from both ends, so tier 1 is the tint and tier 4 the full colour exactly.
  return [0, 1, 2].map((i) => c.faint[i] * (1 - t) + c.core[i] * t) as [number, number, number]
}

/** How much of the ball round you is the stronger cloud, and which and how strong (nebulaImmersion). */
export interface NebulaImmersion {
  /** Cells of the soft tier or stronger over the cells known, inside the volume's ball; 0 while under half of it is known. */
  share: number
  /** The side most of that cloud is: -1 blue, 1 red. */
  side: -1 | 1
  /** Its mean tier (2 to 4). */
  tier: number
}

/**
 * How deep in a nebula the volume round you is: the share of its ball that is
 * the soft tier or stronger, the cloud the far levels draw (TerrainNebula
 * FAR_MIN_TIER). A wide strong nebula is most of it; a weak one, a tenth.
 */
export function nebulaImmersion(volume: Pick<TerrainVolume, 'values' | 'radius'>, minTier = 2): NebulaImmersion {
  const { values, radius: R } = volume
  const N = R * 2 + 1
  let known = 0, all = 0
  const count = [0, 0], tiers = [0, 0]
  for (let d = 0; d < N; d++) {
    for (let r = 0; r < N; r++) {
      for (let c = 0; c < N; c++) {
        const x = c - R, y = r - R, z = d - R
        if (x * x + y * y + z * z >= R * R) continue
        all++
        const k = values[(d * N + r) * N + c]
        if (k === UNKNOWN) continue
        known++
        const t = nebulaTier(k)
        if (t < minTier) continue
        const s = k < 8 ? 0 : 1
        count[s]++
        tiers[s] += t
      }
    }
  }
  const s = count[1] > count[0] ? 1 : 0
  return {
    share: known * 2 >= all && known > 0 ? (count[0] + count[1]) / known : 0,
    side: s ? 1 : -1,
    tier: count[s] ? tiers[s] / count[s] : minTier,
  }
}

/**
 * How each tier is drawn: the radius of its puffs in cells, their light
 * before the shoulder, and how many puffs make one cell. A faint haze cell
 * is one dim puff; a core cell is a small cluster of brighter ones, so a
 * spark seen far out already has a shape.
 */
export const NEBULA_PUFFS = [
  { radius: 0, light: 0, puffs: 0 },
  { radius: 1.0, light: 0.5, puffs: 2 },
  { radius: 1.1, light: 0.7, puffs: 3 },
  { radius: 1.2, light: 0.95, puffs: 4 },
  { radius: 1.35, light: 1.3, puffs: 5 },
] as const

/** A merged 2x2x2 group's puff: this much wider than its cells' own, and this much more light, standing in for the eight it replaces. */
export const MERGED_GROW = 0.85
export const MERGED_LIGHT = 1.6

/** How far a cell's other puffs stray from it, across, in cells: enough that the cell reads as a lumpy cloud, not a ball. */
export const JITTER = 1.1

/** Floats per puff in each instance attribute (aPuff: x, y, z, birth; aLook: tier level, side times light boost, seed, radius). */
export const PUFF_STRIDE = 4

/** Births by cell, carried across rebuilds as the terrain dots carry theirs (ShaderPointField bornAt). */
export interface NebulaBirths { at: [number, number, number]; birth: Float32Array }

/** A build's puffs: `count` of them in the first count * PUFF_STRIDE floats of each array. */
export interface NebulaPuffs {
  count: number
  puff: Float32Array
  look: Float32Array
  /** Cells drawn by tier (index 1 to 4), for the browser verifier and the tests. */
  cells: [number, number, number, number, number]
  /** Puffs that stand for a whole 2x2x2 group. */
  merged: number
}

/** A small integer hash to [0, 1): the same cell of the world always gets the same seed. */
export function hash01(a: number, b: number, c: number, salt = 0): number {
  let h = Math.imul(a ^ 0x9e3779b9, 0x85ebca6b) ^ Math.imul(b ^ 0xc2b2ae35, 0x27d4eb2f) ^ Math.imul(c ^ 0x165667b1, 0x9e3779b1) ^ salt
  h ^= h >>> 15; h = Math.imul(h, 0x2c1b3c6d)
  h ^= h >>> 12; h = Math.imul(h, 0x297a2d39)
  h ^= h >>> 15
  return (h >>> 0) / 4294967296
}

const LOW = 24
const LOW_MOD = 1 << LOW

/** The low bits of a world cell index, kept non-negative, so offsets from it never go below zero. */
function lowIndex(coord: bigint, scaleExp: number): number {
  return Number(BigInt.asUintN(LOW, coord >> BigInt(scaleExp)))
}

const wrap = (v: number): number => ((v % LOW_MOD) + LOW_MOD) % LOW_MOD

/** Reused between builds, grown as needed; a build that fits makes nothing new. */
let spare: { puff: Float32Array; look: Float32Array } | null = null

function arraysFor(count: number): { puff: Float32Array; look: Float32Array } {
  if (!spare || spare.puff.length < count * PUFF_STRIDE) {
    let size = 256
    while (size < count) size *= 2
    spare = { puff: new Float32Array(size * PUFF_STRIDE), look: new Float32Array(size * PUFF_STRIDE) }
  }
  return spare
}

export interface BuildOptions {
  /** Merge dense 2x2x2 groups into one puff (on in the app; off only to compare). */
  merge?: boolean
  /** One puff per cell whatever its tier, and no merging (off in the app; on only to compare). */
  single?: boolean
  /** Render cells per cell of this volume: 1 for the volume round you, 2^m for the far level m (hooks/useNebulaFar.ts). Places and radii are scaled by it. */
  stride?: number
  /** Light on every puff, times its own. */
  boost?: number
  /** At most this many puffs for a cell (the far levels' one), still merging. */
  maxPuffs?: number
  /** No puff within this many of this volume's cells of its middle: a far level's hole, where the level inside it draws. */
  hole?: number
  /** Cells below this tier (nebulaTier), and merged groups below it on the whole, are left out: the far levels keep only the stronger cloud. */
  minTier?: number
}

/**
 * The puffs for a volume. `birthOf(index)` is when the cell at that place in
 * the volume was first seen (performance.now() seconds); the caller keeps
 * births across rebuilds. Returns arrays owned by this module and reused by
 * the next build: copy or upload them before building again.
 */
export function buildNebulaPuffs(volume: Pick<TerrainVolume, 'values' | 'radius' | 'centre' | 'axes' | 'scaleExp'>, birthOf: (index: number) => number, opts: BuildOptions = {}): NebulaPuffs {
  const merge = opts.merge ?? true
  const { values, radius: R, centre, axes, scaleExp } = volume
  const N = R * 2 + 1
  const cells: [number, number, number, number, number] = [0, 0, 0, 0, 0]

  // The world index (low bits) of the volume's first cell on each screen axis, and which way that axis runs.
  const screen = [axes.right, axes.up, axes.out]
  const base = screen.map((a) => wrap(lowIndex(centre[a.axis], scaleExp) - R * a.dir))
  const dirs = screen.map((a) => a.dir)
  // Which world axis each screen axis is, so a seed is the world's and survives a turn of the view.
  const worldSlot = screen.map((a) => ({ x: 0, y: 1, z: 2 } as Record<AxisName, number>)[a.axis])

  // Upper bound on puffs: every extreme cell at its full count.
  let bound = 0
  for (let i = 0; i < values.length; i++) {
    const t = nebulaTier(values[i])
    if (t) bound += opts.single ? 1 : NEBULA_PUFFS[t].puffs
  }
  const { puff, look } = arraysFor(Math.max(1, bound))
  let n = 0
  let merged = 0
  const w = [0, 0, 0]
  /** A puff's offset from its cell, by world axis. */
  const j = [0, 0, 0]

  /** World index (low bits) of volume index i on screen axis s. */
  const worldAt = (s: number, i: number): number => wrap(base[s] + i * dirs[s])

  // Past the volume's radius the ball fade has taken everything (PUFF_VERTEX), so nothing there is sent at all; nor
  // inside a far level's hole, which the level within draws.
  const reach2 = R * R
  const hole2 = opts.hole && opts.hole > 0 ? opts.hole * opts.hole : -1
  const stride = opts.stride ?? 1
  const lightAll = opts.boost ?? 1
  const minTier = opts.minTier ?? 1
  // A cell's tier as this build counts it: 0 (no cloud) below minTier.
  const tierOf = (k: number): number => {
    const t = nebulaTier(k)
    return t >= minTier ? t : 0
  }
  const emit = (x: number, y: number, z: number, level: number, side: number, boost: number, seed: number, r: number, birth: number): void => {
    const d2 = x * x + y * y + z * z
    if (d2 >= reach2 || d2 < hole2) return
    const o = n * PUFF_STRIDE
    puff[o] = x * stride; puff[o + 1] = y * stride; puff[o + 2] = z * stride; puff[o + 3] = birth
    look[o] = level; look[o + 1] = side * boost * lightAll; look[o + 2] = seed; look[o + 3] = r * stride
    n++
  }

  const emitCell = (c: number, r: number, d: number, k: number, birth: number): void => {
    const t = tierOf(k)
    const side = k < 8 ? -1 : 1
    cells[t]++
    w[worldSlot[0]] = worldAt(0, c); w[worldSlot[1]] = worldAt(1, r); w[worldSlot[2]] = worldAt(2, d)
    const spec = NEBULA_PUFFS[t]
    const count = opts.single ? 1 : Math.min(spec.puffs, opts.maxPuffs ?? spec.puffs)
    for (let p = 0; p < count; p++) {
      const seed = hash01(w[0], w[1], w[2], p * 0x51ed27)
      // The first puff sits on the cell; the others gather round it, within half a cell, each offset along a
      // world axis (x, y, z) and only then laid on the screen's, so a turned or flipped view finds them where they were.
      j[0] = p === 0 ? 0 : (hash01(w[0], w[1], w[2], 0x1b873593 + p) - 0.5) * JITTER
      j[1] = p === 0 ? 0 : (hash01(w[0], w[1], w[2], 0x2c1b3c6d + p) - 0.5) * JITTER
      j[2] = p === 0 ? 0 : (hash01(w[0], w[1], w[2], 0x3c6ef372 + p) - 0.5) * JITTER
      const rr = spec.radius * (p === 0 ? 1 : 0.7 + 0.3 * seed)
      emit(
        c - R + j[worldSlot[0]] * dirs[0], r - R + j[worldSlot[1]] * dirs[1], d - R + j[worldSlot[2]] * dirs[2],
        t, side, p === 0 ? 1 : 0.8, seed, rr, birth,
      )
    }
  }

  // Groups start where the world's own 2x2x2 cells do: at volume index 0 or -1 on each axis. Along an axis
  // that runs with the world a group's first cell is the world's even one; against it, the odd one.
  const start = base.map((b, s) => -((dirs[s] > 0 ? b : b + 1) & 1))
  for (let gd = start[2]; gd < N; gd += 2) {
    for (let gr = start[1]; gr < N; gr += 2) {
      for (let gc = start[0]; gc < N; gc += 2) {
        // The group's members inside the volume: all known and all extreme on one side merges them.
        let inside = 0, known = 0, side = 0, sameSide = true, levelSum = 0, birth = -Infinity
        for (let dd = 0; dd < 2; dd++) for (let rr = 0; rr < 2; rr++) for (let cc = 0; cc < 2; cc++) {
          const c = gc + cc, r = gr + rr, d = gd + dd
          if (c < 0 || r < 0 || d < 0 || c >= N || r >= N || d >= N) continue
          inside++
          const i = (d * N + r) * N + c
          const k = values[i]
          if (k === UNKNOWN) continue
          known++
          const b = birthOf(i)
          if (b > birth) birth = b
          const s = nebulaSide(k)
          if (s === 0) { sameSide = false; continue }
          if (side === 0) side = s
          else if (s !== side) sameSide = false
          levelSum += nebulaTier(k)
        }
        if (known === 0) continue
        // A whole group still loading waits, so it never shows as single puffs and then turns into one.
        if (inside === 8 && known < 8) continue
        if (merge && !opts.single && inside === 8 && sameSide && side !== 0) {
          const level = levelSum / 8
          // A merged group weaker on the whole than minTier is left out with its faint members.
          if (level < minTier) continue
          const tLow = Math.floor(level), f = level - tLow
          const lo = NEBULA_PUFFS[tLow], hi = NEBULA_PUFFS[Math.min(4, tLow + 1)]
          const r0 = lo.radius + (hi.radius - lo.radius) * f
          w[worldSlot[0]] = worldAt(0, gc) >> 1; w[worldSlot[1]] = worldAt(1, gr) >> 1; w[worldSlot[2]] = worldAt(2, gd) >> 1
          const seed = hash01(w[0], w[1], w[2], 0x6d2b79f5)
          emit(gc + 0.5 - R, gr + 0.5 - R, gd + 0.5 - R, level, side, MERGED_LIGHT, seed, r0 + MERGED_GROW, birth)
          for (let dd = 0; dd < 2; dd++) for (let rr = 0; rr < 2; rr++) for (let cc = 0; cc < 2; cc++) cells[nebulaTier(values[((gd + dd) * N + gr + rr) * N + gc + cc])]++
          merged++
          continue
        }
        // Otherwise each extreme member is its own puff, born with the group.
        for (let dd = 0; dd < 2; dd++) for (let rr = 0; rr < 2; rr++) for (let cc = 0; cc < 2; cc++) {
          const c = gc + cc, r = gr + rr, d = gd + dd
          if (c < 0 || r < 0 || d < 0 || c >= N || r >= N || d >= N) continue
          const i = (d * N + r) * N + c
          const k = values[i]
          if (k === UNKNOWN || tierOf(k) === 0) continue
          emitCell(c, r, d, k, inside === 8 ? birth : birthOf(i))
        }
      }
    }
  }

  return { count: n, puff, look, cells, merged }
}

/**
 * Two layers of soft value noise, tiling, one in each of R and G: the stuff
 * a puff's edge is broken by. Made once, on the CPU, at first use: 64 x 64,
 * so a puff samples a few of its features, never a pattern.
 */
export const NOISE_SIZE = 64

export function makeNoise(size = NOISE_SIZE): Uint8Array<ArrayBuffer> {
  const out = new Uint8Array(size * size * 4)
  const layer = (cellsAcross: number, salt: number, octaves: number): Float32Array => {
    const v = new Float32Array(size * size)
    let amp = 1, total = 0
    for (let o = 0; o < octaves; o++) {
      const cells = cellsAcross << o
      const lattice = (x: number, y: number): number => hash01(((x % cells) + cells) % cells, ((y % cells) + cells) % cells, o, salt)
      for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
        const fx = (x / size) * cells, fy = (y / size) * cells
        const ix = Math.floor(fx), iy = Math.floor(fy)
        const tx = fx - ix, ty = fy - iy
        const sx = tx * tx * (3 - 2 * tx), sy = ty * ty * (3 - 2 * ty)
        const a = lattice(ix, iy), b = lattice(ix + 1, iy), c = lattice(ix, iy + 1), d = lattice(ix + 1, iy + 1)
        v[y * size + x] += amp * (a + (b - a) * sx + (c - a) * sy + (a - b - c + d) * sx * sy)
      }
      total += amp
      amp *= 0.5
    }
    for (let i = 0; i < v.length; i++) v[i] /= total
    return v
  }
  const r = layer(4, 0x2545f491, 4)
  const g = layer(3, 0x6c8e9cf5, 3)
  for (let i = 0; i < size * size; i++) {
    out[i * 4] = Math.round(r[i] * 255)
    out[i * 4 + 1] = Math.round(g[i] * 255)
    out[i * 4 + 2] = 0
    out[i * 4 + 3] = 255
  }
  return out
}

/**
 * The puffs, drawn into the nebula buffer: a quad per puff turned to face
 * the camera, sized in render cells. Each level of the cloud (the volume
 * round you, then the far levels, hooks/useNebulaFar.ts) has its shell round
 * your cursor (uShell): it comes in where the level inside it goes out, so
 * the two together are whole, and the outermost goes out to black. As
 * everything else in the scene, a puff is darkened by the scene's fog toward
 * black by its distance from the camera (uFog, fog.ts). Each darkening
 * scales its light, never its colour, so its tier reads at any distance.
 * Faded as the dots are (the same quarter second for a newly seen cell) and
 * near the camera, so in WALK a puff never fills the view as you pass it.
 *
 * The buffer's alpha carries where the light is: each puff adds its light
 * (the sum of its three channels) over its depth from the camera, so the
 * composite in front of a shard (COMPOSITE_FRONT_FRAGMENT) can tell the
 * light-weighted harmonic mean depth of the cloud at each texel, which leans
 * to the nearest of it.
 */
/**
 * Where a far level's puff comes in as the camera nears it, in its own
 * widths from the camera: gone within the first, whole from the second. The
 * volume's own puffs fade from 0.3 to 1; a far level's, many cells wide,
 * would otherwise lay the same light over the whole screen from up close.
 */
export const FAR_CLEAR: readonly [number, number] = [1, 3]

export const PUFF_VERTEX = /* glsl */ `
  attribute vec4 aPuff;
  attribute vec4 aLook;
  uniform float uNow;
  uniform float uFadeIn;
  uniform float uTime;
  uniform vec4 uShell;
  uniform vec3 uCentre;
  uniform vec2 uFog;
  uniform float uFogLate;
  uniform vec2 uDistance;
  uniform float uFarKeep;
  uniform float uFade;
  uniform vec3 uNearFade;
  uniform vec3 uClear;
  uniform vec3 uBlueFaint;
  uniform vec3 uBlueCore;
  uniform vec3 uRedFaint;
  uniform vec3 uRedCore;
  uniform float uLight[5];

  varying vec2 vCorner;
  varying vec3 vColour;
  varying vec2 vUv;
  varying vec2 vUv2;
  varying float vErode;
  varying float vInvDepth;

  void main() {
    float level = aLook.x;
    float side = sign(aLook.y);
    float boost = abs(aLook.y);
    float seed = aLook.z;
    float radius = aLook.w;

    // Its distance from your cursor (the volume round you is centred there), whichever level it is.
    vec4 world = modelMatrix * vec4(aPuff.xyz, 1.0);
    float rim = distance(world.xyz, uCentre);
    float fade = smoothstep(uShell.x, uShell.y, rim) * (1.0 - smoothstep(uShell.z, uShell.w, rim));
    float grow = clamp((uNow - aPuff.w) / uFadeIn, 0.0, 1.0);
    fade *= grow * grow * (3.0 - 2.0 * grow);
    // Farther than the volume round you, darker with distance (owner, 2026-12-16: a dark fade that keeps the hue): the
    // far levels' cloud, dense as the near one, would otherwise fill the sky with as much light as the cloud beside you.
    fade *= pow(min(1.0, uDistance.x / max(rim, 1e-3)), uDistance.y);
    // A far level going out while you are inside a strong nebula, and coming back as you leave it (nebulaDraw INSIDE).
    fade *= uFade;

    vec4 mv = viewMatrix * world;
    // Up close (owner, 2026-12-14: steering inside a nebula, it must not vanish): a puff the camera is inside of is
    // its own quad's worth of nothing, so it fades as the camera enters it; the cloud nearer than uNearFade.y thins
    // toward uNearFade.z (VIEW: a haze round you, denser out toward the core; WALK: clear round your eye).
    float depth = -mv.z;
    // A far level's puff is many cells wide, and the camera (VIEW's, out past the volume) can be among them: there one
    // would be a wash over the whole screen, so it is whole only from FAR_CLEAR of its widths off (uShell.x below 0:
    // the volume's own, which keeps its near fade).
    vec2 clear = uShell.x < 0.0 ? vec2(0.3, 1.0) : vec2(${FAR_CLEAR[0].toFixed(2)}, ${FAR_CLEAR[1].toFixed(2)});
    fade *= smoothstep(radius * clear.x, radius * clear.y, depth);
    fade *= mix(uNearFade.z, 1.0, smoothstep(uNearFade.x, uNearFade.y, depth));
    // The middle of the volume is where you are (the cursor, WALK's avatar): a cloud there thins, so it never
    // washes them out (x: thinnest within, y: whole from, z: how thin).
    fade *= mix(uClear.z, 1.0, smoothstep(uClear.x, uClear.y, rim));
    // The scene's fog, by straight-line distance as the scene's (radialFog.ts): darker, never another colour. In a
    // half-float buffer the composites lay it on after their shoulder (uFogLate, FOG_GLSL), so a thick cloud darkens as
    // much as a thin one; here it only drops a puff the fog has wholly hidden.
    float fogged = 1.0 - smoothstep(uFog.x, uFog.y, length(mv.xyz));
    fade *= mix(fogged, 1.0, uFogLate);

    // Light by tier, between whole tiers for a merged group's mean.
    float lo = floor(level);
    float hiL = min(lo + 1.0, 4.0);
    float f = level - lo;
    int il = int(lo);
    int ih = int(hiL);
    float light = mix(uLight[il], uLight[ih], f) * boost * fade;
    // The faint tint at tier 1 to the full hue at the core, past half way at the soft tier (nebulaColour, tierDepth).
    float tl = clamp((level - 1.0) / 3.0, 0.0, 1.0);
    float t = 1.0 - (1.0 - tl) * (1.0 - tl);
    vec3 colour = side < 0.0 ? mix(uBlueFaint, uBlueCore, t) : mix(uRedFaint, uRedCore, t);
    vColour = colour * light;
    vInvDepth = 1.0 / max(depth, 0.05);

    // No light at all: the quad collapses and costs no pixels; so does a far puff left out when the far cloud is all
    // round (nebulaDraw FAR_BUDGET), each by its own seed.
    float r = light * fogged > 0.002 && fract(seed * 91.7) < uFarKeep ? radius : 0.0;
    mv.xy += position.xy * r;
    vCorner = position.xy;

    // Each puff its own turn and patch of the noise, turning slowly; the second layer turns the other way.
    float a = seed * 6.2831853 + uTime * (0.018 + 0.02 * fract(seed * 7.13)) * (fract(seed * 3.7) > 0.5 ? 1.0 : -1.0);
    mat2 turn = mat2(cos(a), sin(a), -sin(a), cos(a));
    vec2 p = turn * position.xy;
    vUv = p * (0.34 + 0.12 * fract(seed * 5.3)) + vec2(seed * 13.7, seed * 7.9);
    // Its slow slide wraps at whole turns of the noise, which tiles at 1, so it never grows and never jumps.
    vUv2 = mat2(cos(-a * 1.3), sin(-a * 1.3), -sin(-a * 1.3), cos(-a * 1.3)) * position.xy * 0.55 + vec2(seed * 3.1, seed * 11.3) + fract(uTime * 0.004);
    // Denser puffs keep more of their body; faint ones are mostly wisps.
    vErode = mix(0.42, 0.18, tl);

    gl_Position = projectionMatrix * mv;
  }
`

export const PUFF_FRAGMENT = /* glsl */ `
  uniform sampler2D uNoise;
  varying vec2 vCorner;
  varying vec3 vColour;
  varying vec2 vUv;
  varying vec2 vUv2;
  varying float vErode;
  varying float vInvDepth;

  void main() {
    float d2 = dot(vCorner, vCorner);
    if (d2 >= 1.0) discard;
    // A soft body: full in the middle, nothing at the rim, no edge anywhere.
    float body = 1.0 - d2;
    body *= body;
    // The two layers, stretched: summed fractal noise sits close to a half, and a cloud needs gaps.
    float n = (texture2D(uNoise, vUv).r * 0.62 + texture2D(uNoise, vUv2).g * 0.38 - 0.5) * 2.6 + 0.5;
    // The noise eats the body from its edge inward: wisps outside, the thick of it in the middle.
    float dens = body * smoothstep(vErode, vErode + 0.45, n + (body - 0.5) * 0.55);
    vec3 lit = vColour * dens;
    gl_FragColor = vec4(lit, (lit.r + lit.g + lit.b) * vInvDepth);
  }
`

/**
 * The buffer laid over the screen, twice. First (COMPOSITE_FRAGMENT), before
 * anything else is drawn, with no depth test: every shard, block, avatar,
 * line, dot and label draws over it, so behind them the cloud is hidden and
 * in the open it shows. Then (COMPOSITE_FRONT_FRAGMENT) after every opaque
 * thing, tested against their depth at the cloud's own: where a shard or a
 * block is behind the cloud, a share of the cloud (NEBULA_FRONT) shows over
 * it, and in the open the two add up to the whole (owner, 2026-12-16: "dim
 * the transparency of the nebulas when they are in front of shards or
 * blocks, so they are still visible and their classification is still
 * obvious, but they are not interfering when you're inside a chunk").
 *
 * Only where the levels' ball can be on screen: a square round the cone of
 * sight lines that just touch it, square to the line to its centre, so its
 * circle holds the ball's outline from any angle. From inside the ball, or
 * close enough that the cone opens wide, the whole screen. The shoulder
 * keeps a dense core short of white; uLevel caps how bright the thickest
 * cloud ever gets. A whisper of noise breaks up any banding in the dark
 * tails.
 */
export const COMPOSITE_VERTEX = /* glsl */ `
  uniform float uBallRadius;
  // The projection's depth terms, for the front composite's depth (the fragment stage has no projectionMatrix).
  varying vec4 vProj;
  // Its x and y scale, for a texel's sight line (FOG_GLSL).
  varying vec2 vRay;

  void main() {
    vProj = vec4(projectionMatrix[2][2], projectionMatrix[3][2], projectionMatrix[2][3], projectionMatrix[3][3]);
    vRay = vec2(projectionMatrix[0][0], projectionMatrix[1][1]);
    vec3 c = (modelViewMatrix * vec4(0.0, 0.0, 0.0, 1.0)).xyz;
    float d = length(c);
    float r = uBallRadius;
    if (d < r * 1.25) {
      gl_Position = vec4(position.xy, 0.0, 1.0);
      return;
    }
    vec3 ahead = c / d;
    vec3 side = abs(ahead.y) < 0.99 ? normalize(cross(ahead, vec3(0.0, 1.0, 0.0))) : vec3(1.0, 0.0, 0.0);
    vec3 up = cross(side, ahead);
    float reach = r * d / sqrt(d * d - r * r);
    gl_Position = projectionMatrix * vec4(c + (side * position.x + up * position.y) * reach, 1.0);
  }
`

export const COMPOSITE_FRAGMENT = /* glsl */ `
  uniform sampler2D uNebula;
  uniform float uExposure;
  uniform float uLevel;
  uniform float uOn;
  uniform float uKeep;
  uniform vec2 uResolution;
  uniform vec3 uFloor;
  uniform float uMark;
  uniform vec2 uFog;
  uniform float uFogLate;
  varying vec2 vRay;

  void main() {
    vec4 c = texture2D(uNebula, gl_FragCoord.xy / uResolution);
    // The shoulder on the brightest channel, the same scale on all three, so a thick cloud keeps its hue instead of
    // going white; lifted where the colour is pale (nebulaShown).
    float m = max(c.r, max(c.g, c.b));
${SHOWN_GLSL};
${FOG_GLSL}
    // uKeep: what the front composite does not add back in the open (1 - NEBULA_FRONT; 1 where there is no front composite).
    shown *= fogged * uOn * uKeep;
    float grain = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715)))) - 0.5;
    shown = max(shown + grain * (1.0 / 255.0) * step(0.004, max(shown.r, max(shown.g, shown.b))), 0.0);
    // Its alpha: a mark too small for the bloom to see (it reads alpha under
    // 0.0005 as dark, worldBloom.tsx) but not the 0 that tags a shard's face,
    // so the last pass gives the texel the alpha of its own light and the
    // faint tail fades into the page behind the canvas as every glow does.
    // An 8-bit buffer cannot hold so small a mark: there the texel is tagged,
    // shown opaque, and lifted by the page's own colour (uFloor) instead, so
    // its faint tail never reads darker than the page round it.
    float lit = uOn * step(1e-5, m);
    gl_FragColor = vec4(shown + uFloor * lit, uMark * lit);
  }
`

/**
 * The second lay (see COMPOSITE_VERTEX): NEBULA_FRONT of the cloud, at the
 * cloud's own depth, so the depth test keeps it only where nothing opaque is
 * nearer. Its depth is the light-weighted harmonic mean of the puffs' (the
 * buffer's alpha over its light, PUFF_FRAGMENT). It adds no alpha: a shard
 * face's tag stays a tag, so the cloud over it never blooms. Half-float
 * buffers only (the alpha would clip in an 8-bit one); there the cloud stays
 * behind everything, as before.
 */
export const COMPOSITE_FRONT_FRAGMENT = /* glsl */ `
  uniform sampler2D uNebula;
  uniform float uExposure;
  uniform float uLevel;
  uniform float uOn;
  uniform float uFront;
  uniform vec2 uResolution;
  uniform vec2 uFog;
  uniform float uFogLate;
  varying vec4 vProj;
  varying vec2 vRay;

  void main() {
    vec4 c = texture2D(uNebula, gl_FragCoord.xy / uResolution);
    float m = max(c.r, max(c.g, c.b));
    if (uOn < 0.5 || m < 1e-5 || c.a <= 0.0) discard;
    float depth = (c.r + c.g + c.b) / c.a;
    // Where that depth falls in the depth buffer: the projection of a point that far ahead of the camera.
    float z = -vProj.x * depth + vProj.y;
    float w = -vProj.z * depth + vProj.w;
    gl_FragDepth = clamp((z / w) * 0.5 + 0.5, 0.0, 1.0);
${FOG_GLSL}
${SHOWN_GLSL} * fogged * uFront;
    gl_FragColor = vec4(shown, 0.0);
  }
`
