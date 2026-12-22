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
import { CHUNK_KEEP_GLSL, CHUNK_MASK_HEAD } from './nebulaChunkMask'
import { UNKNOWN } from '../lib/terrainUnknown'
import { FAR_SHARE_STRIDE, FAR_SIDE } from '../lib/nebulaField'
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
 * red; the tiers between run from one to the other. The ramp's faint end
 * is pale; the weak haze itself is drawn in its own stronger tint, faint
 * (NEBULA_WEAK, WEAK_LIGHT, 2026-12-18). Never toward white: the others
 * stay under about seven tenths of the hue, dim or bright; and every
 * darkening after this (the distance, the shoulder) scales all three
 * channels alike, so a tier reads by its colour at any brightness.
 */
export const NEBULA_COLOURS = {
  blue: { faint: [0.33, 0.55, 1.0], core: [0.007, 0.045, 1.0] },
  red: { faint: [1.0, 0.42, 0.55], core: [1.0, 0.006, 0.012] },
} as const

/**
 * The weak haze, the faint tier (K 3 and 13), drawn faint (owner, 2026-12-18:
 * "the 'light blue' and 'light red' clouds are too bright. they should be
 * like 10% of their current opacity, and probably about 100% more
 * saturation so you can tell what they are. we don't want weak clouds
 * clouding our vision -- they should be faint, in terms of opacity, not
 * saturation"):
 *
 * - its colour WEAK_SATURATION times as saturated as the ramp's faint end
 *   (NEBULA_COLOURS faint), on the screen: HSV saturation, 1 - min / max of
 *   the sRGB channels, from 0.39 to 0.78 for the blue and 0.32 to 0.64 for
 *   the red. (HSL saturation is already 100% for both, a channel being at
 *   full, so doubling it would change nothing.) Its brightest channel stays
 *   its hue's, at full: no darker a colour, a stronger one;
 * - its light WEAK_LIGHT a puff, where it was 0.5 and lifted by the pale
 *   lift (up to 2 times the exposure and 1.8 times the level, PALE_* at
 *   d20b00d2; gone now, the weak haze being no longer pale, and nothing else
 *   was). Shown, a thin weak haze is about a twentieth of what it was and a
 *   thick one an eighth (the shoulder keeps more of a thick one): about a
 *   tenth.
 *
 * Between the faint tier and the soft one (a merged group's mean) its colour
 * runs straight to the soft tier's, so the soft tier and every stronger one
 * are as they were.
 */
export const WEAK_SATURATION = 2
export const WEAK_LIGHT = 0.05

/** `c` (linear) with its saturation on the screen (sRGB, HSV) times `k`, its brightest channel kept. */
function saturated(c: readonly [number, number, number], k: number): [number, number, number] {
  const toS = (v: number): number => (v <= 0.0031308 ? 12.92 * v : 1.055 * v ** (1 / 2.4) - 0.055)
  const toL = (v: number): number => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4)
  const sc = c.map(toS)
  const top = Math.max(...sc)
  // HSV: every channel's distance below the brightest, times k, clamped at none.
  return sc.map((v) => toL(Math.max(0, top - (top - v) * k))) as [number, number, number]
}

/** The weak haze's colours, linear: the ramp's faint ends, WEAK_SATURATION times as saturated. */
export const NEBULA_WEAK = {
  blue: saturated(NEBULA_COLOURS.blue.faint, WEAK_SATURATION),
  red: saturated(NEBULA_COLOURS.red.faint, WEAK_SATURATION),
} as const

/** How far a tier is from the ramp's faint end (0) to the core's full hue (1): past half way at the soft tier. */
export function tierDepth(level: number): number {
  const t = Math.min(1, Math.max(0, (level - 1) / 3))
  return 1 - (1 - t) ** 2
}

/**
 * What a texel of summed light `c` (linear) shows as on the screen, linear,
 * before the front composite's share: the composites' shoulder on its
 * brightest channel, the same scale on all three, so a thick cloud keeps its
 * hue, times the level. `exposure` and
 * `level` are the composites' (nebulaDraw NEBULA_EXPOSURE, NEBULA_LEVEL).
 */
export function nebulaShown(c: readonly [number, number, number], exposure: number, level: number): [number, number, number] {
  const m = Math.max(c[0], c[1], c[2])
  if (m <= 0) return [0, 0, 0]
  const k = ((1 - Math.exp(-m * exposure)) / m) * level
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

/**
 * The cloud inside a chunk that holds blocks, after the shoulder (nebulaChunkMask): read at the cloud's depth along
 * the texel's sight line, as the fog is (FOG_GLSL); `kept` is what it keeps. 1 in an 8-bit buffer, where each puff
 * reads it itself.
 */
const CHUNK_GLSL = /* glsl */ `
    float kept = 1.0;
    if (uFogLate > 0.5 && uChunkMaskOn > 0.0 && c.a > 0.0) {
      vec2 sight = (gl_FragCoord.xy / uResolution * 2.0 - 1.0) / vRay;
      float deep = (c.r + c.g + c.b) / c.a;
      kept = ${CHUNK_KEEP_GLSL('chunkHeld((uChunkMaskView * vec4(sight * deep, -deep, 1.0)).xyz)')};
    }`

/** The composites' shoulder, as nebulaShown: `shown` from `c` and `m`, its brightest channel. */
const SHOWN_GLSL = /* glsl */ `
    vec3 shown = c.rgb * ((1.0 - exp(-m * uExposure)) / max(m, 1e-4)) * uLevel`

/**
 * A tier's (or a merged group's mean tier's) colour, linear, before any light: the weak haze's own at tier 1
 * (NEBULA_WEAK), straight to the soft tier's at 2, and from there the ramp toward the full hue at 4 (tierDepth, from
 * the ramp's faint end). PUFF_VERTEX mixes it the same way.
 */
export function nebulaColour(level: number, side: -1 | 1): [number, number, number] {
  // The ramp from the soft tier up; below it, straight from the soft tier's colour to the weak haze's.
  const t = tierDepth(Math.max(level, 2))
  const c = side < 0 ? NEBULA_COLOURS.blue : NEBULA_COLOURS.red
  const weak = side < 0 ? NEBULA_WEAK.blue : NEBULA_WEAK.red
  const w = Math.min(1, Math.max(0, 2 - level))
  // Weighted from both ends, so tier 1 is the weak haze's colour and tier 4 the full colour exactly.
  return [0, 1, 2].map((i) => (c.faint[i] * (1 - t) + c.core[i] * t) * (1 - w) + weak[i] * w) as [number, number, number]
}

/** How much of the ball round you is the stronger cloud, and which and how strong (nebulaImmersion). */
export interface NebulaImmersion {
  /** Cells of the soft tier or stronger over the cells known, inside the volume's ball; 0 while under half of it is known. */
  share: number
  /** At least half the ball is known: while it is not (the volume still loading), `share` says nothing, and whoever asks keeps what it had. */
  known: boolean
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
  const enough = known * 2 >= all && known > 0
  return {
    share: enough ? (count[0] + count[1]) / known : 0,
    known: enough,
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
  { radius: 1.0, light: WEAK_LIGHT, puffs: 2 },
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
  /**
   * A far level's cells as the mean of the cells they stand for (lib/nebulaField.ts farCellShare, FAR_SHARE_STRIDE
   * floats a cell). With it, `values` says only which cells are known (UNKNOWN or not), and each side's cloud in a
   * cell is drawn at its mean tier with its light times its share, where in the cell it is.
   */
  share?: Float32Array
}

/**
 * A far level's puffs: its cells are 2^level render cells apart, so are its puffs and their size, and each carries
 * that much more light (along a line of sight through a cloud it meets 2^level times fewer of them), times FAR_LIGHT;
 * at most two puffs a cell, still merging, so a far cloud costs about what the volume's does. Only the soft tier and
 * stronger: from afar a nebula is its deeper cloud, and the faint haze that fills most of a wide one would wash the
 * sky pale.
 */
export function farOptions(level: number): BuildOptions {
  const stride = 2 ** level
  return { stride, boost: stride * FAR_LIGHT, maxPuffs: 2, minTier: FAR_MIN_TIER }
}

/** The weakest tier the far levels draw (nebulaTier: 1 faint, 2 soft, 3 bright, 4 core). */
export const FAR_MIN_TIER = 2

/**
 * The far cloud's light against the near cloud's, before its darkening with distance (nebulaDraw FAR_DIM). Inside a
 * wide nebula every far level is cloud all round: at this the sky there sums to about a fifth of the cloud beside
 * you, deep and dim, and the near cloud keeps its shape against it.
 */
export const FAR_LIGHT = 0.3

/**
 * A far cell's side whose share of the stronger cloud is under this is left out. No cutoff above it: a side's light is
 * its share, so a scattered field (a few cells in a hundred) reads from afar as a faint haze of its colour, and you
 * find the scatter when you get there (review of #1326: at 1/32 the far levels were empty from 2^10 up). Under it,
 * where every cell is its own draw (2^11 up, about 1 in 476 a side), the haze would be too faint to see and there is
 * nothing to find but a stray cell.
 */
export const FAR_MIN_SHARE = 1 / 256
/** A far group of 2x2x2 cells, every one at least this share of one side, is drawn as one puff, as a dense group of the volume's is. */
export const FAR_MERGE_SHARE = 0.5

/**
 * The puffs for a volume. `birthOf(index)` is when the cell at that place in
 * the volume was first seen (performance.now() seconds); the caller keeps
 * births across rebuilds. Returns arrays owned by this module and reused by
 * the next build: copy or upload them before building again.
 */
export function buildNebulaPuffs(volume: Pick<TerrainVolume, 'values' | 'radius' | 'centre' | 'axes' | 'scaleExp'>, birthOf: (index: number) => number, opts: BuildOptions = {}): NebulaPuffs {
  if (opts.share) return buildSharePuffs(volume, birthOf, opts, opts.share)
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
  uniform vec2 uFarHold;
  uniform float uFarKeep;
  uniform float uFade;
  uniform vec3 uNearFade;
  uniform vec3 uClear;
  uniform vec3 uBlueFaint;
  uniform vec3 uBlueCore;
  uniform vec3 uRedFaint;
  uniform vec3 uRedCore;
  uniform vec3 uBlueWeak;
  uniform vec3 uRedWeak;
  uniform float uLight[5];
${CHUNK_MASK_HEAD}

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
    // With levels past the usual four (terrain/farTerrain.ts nebulaExtraLevels): from where the cloud used to end, it
    // darkens more slowly, so a cloud a long way off still shows, dimly. With none, uFarHold.x is beyond anything.
    fade *= pow(max(1.0, rim / uFarHold.x), uFarHold.y);
    // A far level going out while you are inside a strong nebula, and coming back as you leave it (nebulaDraw INSIDE).
    fade *= uFade;
    // Inside a chunk that holds blocks, CHUNK_DIM of it, eased across the chunk's wall and in time (nebulaChunkMask):
    // here only in an 8-bit buffer, where the composites cannot tell the cloud's depth; else they do it, after the shoulder.
    if (uFogLate < 0.5 && uChunkMaskOn > 0.0) fade *= ${CHUNK_KEEP_GLSL('chunkHeld((uChunkMaskMatrix * world).xyz)')};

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
    // From the soft tier the ramp toward the full hue at the core (nebulaColour, tierDepth); under the soft tier,
    // straight from its colour to the weak haze's own (NEBULA_WEAK).
    float tl = clamp((max(level, 2.0) - 1.0) / 3.0, 0.0, 1.0);
    float t = 1.0 - (1.0 - tl) * (1.0 - tl);
    vec3 colour = side < 0.0 ? mix(uBlueFaint, uBlueCore, t) : mix(uRedFaint, uRedCore, t);
    colour = mix(colour, side < 0.0 ? uBlueWeak : uRedWeak, clamp(2.0 - level, 0.0, 1.0));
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
  uniform vec2 uBehind;
  uniform vec2 uResolution;
  uniform vec3 uFloor;
  uniform vec3 uFloorEdge;
  uniform float uMark;
  uniform vec2 uFog;
  uniform float uFogLate;
  varying vec2 vRay;
${CHUNK_MASK_HEAD}

  vec3 toSrgb(vec3 v) { return mix(v * 12.92, 1.055 * pow(v, vec3(1.0 / 2.4)) - 0.055, step(0.0031308, v)); }
  vec3 toLinear(vec3 v) { return mix(v / 12.92, pow((v + 0.055) / 1.055, vec3(2.4)), step(0.04045, v)); }

  void main() {
    vec4 c = texture2D(uNebula, gl_FragCoord.xy / uResolution);
    // The shoulder on the brightest channel, the same scale on all three, so a thick cloud keeps its hue instead of
    // going white (nebulaShown).
    float m = max(c.r, max(c.g, c.b));
${SHOWN_GLSL};
${FOG_GLSL}
${CHUNK_GLSL}
    // uKeep: what the front composite does not add back in the open (1 - NEBULA_FRONT; 1 where there is no front composite).
    // uBehind: cloud that far off is all laid here, behind the far terrain fading in over it (terrain/farTerrain.ts farBand).
    float behind = uKeep < 1.0 && c.a > 0.0 ? smoothstep(uBehind.x, uBehind.y, (c.r + c.g + c.b) / c.a) : 0.0;
    shown *= fogged * kept * uOn * mix(uKeep, 1.0, behind);
    float grain = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715)))) - 0.5;
    shown = max(shown + grain * (1.0 / 255.0) * step(0.004, max(shown.r, max(shown.g, shown.b))), 0.0);
    // Its alpha: a mark too small for the bloom to see (it reads alpha under
    // 0.0005 as dark, worldBloom.tsx) but not the 0 that tags a shard's face,
    // so the last pass gives the texel the alpha of its own light and the
    // faint tail fades into the page behind the canvas as every glow does.
    // An 8-bit buffer cannot hold so small a mark: there the texel is tagged,
    // shown opaque, and lifted by the page's own colour (uFloor) instead, so
    // its faint tail never reads darker than the page round it. Inside a
    // strong nebula the page wears the sky's gradient (TerrainNebula's
    // underlay: closest-corner circle, uFloor in the middle to uFloorEdge at
    // the corners, mixed in sRGB as CSS mixes hex colours), and so does the floor.
    float lit = uOn * step(1e-5, m);
    vec3 floorAt = uFloor;
    if (lit > 0.0 && any(notEqual(uFloor, uFloorEdge))) {
      vec2 mid = uResolution * 0.5;
      float t = clamp(length(gl_FragCoord.xy - mid) / length(mid), 0.0, 1.0);
      floorAt = toLinear(mix(toSrgb(uFloor), toSrgb(uFloorEdge), t));
    }
    gl_FragColor = vec4(shown + floorAt * lit, uMark * lit);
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
  uniform vec2 uBehind;
  uniform vec2 uResolution;
  uniform vec2 uFog;
  uniform float uFogLate;
  varying vec4 vProj;
  varying vec2 vRay;
${CHUNK_MASK_HEAD}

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
${CHUNK_GLSL}
${SHOWN_GLSL} * fogged * kept * uFront * (1.0 - smoothstep(uBehind.x, uBehind.y, depth));
    gl_FragColor = vec4(shown, 0.0);
  }
`

/** A tier's puff radius, between its two whole tiers. */
function radiusAt(level: number): number {
  const lo = Math.max(1, Math.min(4, Math.floor(level))), f = Math.max(0, Math.min(1, level - lo))
  const a = NEBULA_PUFFS[lo], b = NEBULA_PUFFS[Math.min(4, lo + 1)]
  return a.radius + (b.radius - a.radius) * f
}

/**
 * A far puff's radius, in its far cells, for a whole cell of the soft tier: about the cell it stands for, so a far
 * cloud is no bigger than the cells that make it (the volume's puffs, a cell or two wide, stand that far past their
 * cells too: FAR_EDGE of your cells). Deeper tiers a little wider, as the volume's are.
 */
export const FAR_PUFF_RADIUS = 0.6
export const FAR_EDGE = 0.9
/** How far a far cell's second puff strays from its first, across, in far cells. */
export const FAR_JITTER = 0.35
/**
 * A far cell whose octants differ (the cloud in some of them only) is drawn an octant at a time, each a puff half as
 * wide with this much of the cell's light: two octants deep make a column of it, as the cell's two puffs do.
 */
export const FAR_OCTANT_LIGHT = 0.9
/** Octants within this share of each other are one cloud, drawn as the whole cell. */
export const FAR_EVEN = 0.05

/**
 * A far level's puffs from the mean of the cells each of its cells stands for (BuildOptions.share, lib/nebulaField.ts
 * farCellShare): each side's cloud in a cell at its mean tier, its light times its share, over the whole cell or,
 * where it fills only some octants, in those (a far cell's cells run from its own coordinate up along each world
 * axis, so their middle is (stride - 1) / 2 of yours past it); a 2x2x2 group dense on one side all through is one
 * puff, as the volume's are.
 */
function buildSharePuffs(volume: Pick<TerrainVolume, 'values' | 'radius' | 'centre' | 'axes' | 'scaleExp'>, birthOf: (index: number) => number, opts: BuildOptions, share: Float32Array): NebulaPuffs {
  const { values, radius: R, centre, axes, scaleExp } = volume
  const N = R * 2 + 1
  const cells: [number, number, number, number, number] = [0, 0, 0, 0, 0]
  const screen = [axes.right, axes.up, axes.out]
  const base = screen.map((a) => wrap(lowIndex(centre[a.axis], scaleExp) - R * a.dir))
  const dirs = screen.map((a) => a.dir)
  const worldSlot = screen.map((a) => ({ x: 0, y: 1, z: 2 } as Record<AxisName, number>)[a.axis])
  const stride = opts.stride ?? 1
  const lightAll = opts.boost ?? 1
  const maxPuffs = opts.maxPuffs ?? 2
  const edge = FAR_EDGE / stride
  // The middle of the cells a far cell stands for, from its own coordinate, in its cells, on each screen axis.
  const mid = (stride - 1) / (2 * stride)
  const off = dirs.map((d) => mid * d)
  const { puff, look } = arraysFor(Math.max(1, values.length * 2 * maxPuffs))
  let n = 0
  let merged = 0
  const reach2 = R * R
  const hole2 = opts.hole && opts.hole > 0 ? opts.hole * opts.hole : -1
  const w = [0, 0, 0]
  const j = [0, 0, 0]
  const worldAt = (s: number, i: number): number => wrap(base[s] + i * dirs[s])
  const emit = (x: number, y: number, z: number, level: number, side: number, boost: number, seed: number, r: number, birth: number): void => {
    const d2 = x * x + y * y + z * z
    if (d2 >= reach2 || d2 < hole2) return
    const o = n * PUFF_STRIDE
    puff[o] = (x + off[0]) * stride; puff[o + 1] = (y + off[1]) * stride; puff[o + 2] = (z + off[2]) * stride; puff[o + 3] = birth
    look[o] = level; look[o + 1] = side * boost * lightAll; look[o + 2] = seed; look[o + 3] = r * stride
    n++
  }
  const tierScale = (level: number): number => radiusAt(level) / NEBULA_PUFFS[2].radius
  const emitSide = (c: number, r: number, d: number, i: number, side: number, birth: number): void => {
    const at = i * FAR_SHARE_STRIDE + (side < 0 ? 0 : FAR_SIDE)
    const sh = share[at], level = share[at + 1]
    if (!(sh >= FAR_MIN_SHARE / 8)) return
    cells[Math.max(1, Math.min(4, Math.round(level)))]++
    w[worldSlot[0]] = worldAt(0, c); w[worldSlot[1]] = worldAt(1, r); w[worldSlot[2]] = worldAt(2, d)
    const salt = side < 0 ? 0 : 0x5bd1e995
    let lo = 1, hi = 0
    for (let q = 0; q < 8; q++) { const v = share[at + 2 + q]; if (v < lo) lo = v; if (v > hi) hi = v }
    if (hi - lo > FAR_EVEN) {
      // An octant at a time, where the cloud is.
      for (let q = 0; q < 8; q++) {
        const so = share[at + 2 + q]
        if (!(so >= FAR_MIN_SHARE)) continue
        const wo = [q & 1 ? 0.25 : -0.25, (q >> 1) & 1 ? 0.25 : -0.25, q >> 2 ? 0.25 : -0.25]
        const seed = hash01(w[0], w[1], w[2], 0x27d4eb2d + q + salt)
        emit(c - R + wo[worldSlot[0]] * dirs[0], r - R + wo[worldSlot[1]] * dirs[1], d - R + wo[worldSlot[2]] * dirs[2], level, side, FAR_OCTANT_LIGHT * so, seed, FAR_PUFF_RADIUS * tierScale(level) * 0.5 + edge, birth)
      }
      return
    }
    if (!(sh >= FAR_MIN_SHARE)) return
    const count = Math.min(NEBULA_PUFFS[Math.max(1, Math.min(4, Math.round(level)))].puffs, maxPuffs)
    for (let p = 0; p < count; p++) {
      const seed = hash01(w[0], w[1], w[2], p * 0x51ed27 + salt)
      j[0] = p === 0 ? 0 : (hash01(w[0], w[1], w[2], 0x1b873593 + p + salt) - 0.5) * FAR_JITTER
      j[1] = p === 0 ? 0 : (hash01(w[0], w[1], w[2], 0x2c1b3c6d + p + salt) - 0.5) * FAR_JITTER
      j[2] = p === 0 ? 0 : (hash01(w[0], w[1], w[2], 0x3c6ef372 + p + salt) - 0.5) * FAR_JITTER
      const rr = (FAR_PUFF_RADIUS * tierScale(level) + edge) * (p === 0 ? 1 : 0.7 + 0.3 * seed)
      emit(c - R + j[worldSlot[0]] * dirs[0], r - R + j[worldSlot[1]] * dirs[1], d - R + j[worldSlot[2]] * dirs[2], level, side, (p === 0 ? 1 : 0.8) * sh, seed, rr, birth)
    }
  }

  const start = base.map((b, s) => -((dirs[s] > 0 ? b : b + 1) & 1))
  for (let gd = start[2]; gd < N; gd += 2) {
    for (let gr = start[1]; gr < N; gr += 2) {
      for (let gc = start[0]; gc < N; gc += 2) {
        let inside = 0, known = 0, birth = -Infinity
        // Each side: every member at least FAR_MERGE_SHARE of it, and its share and tier summed.
        let blueAll = true, redAll = true, bs = 0, bt = 0, rs = 0, rt = 0
        for (let dd = 0; dd < 2; dd++) for (let rr = 0; rr < 2; rr++) for (let cc = 0; cc < 2; cc++) {
          const c = gc + cc, r = gr + rr, d = gd + dd
          if (c < 0 || r < 0 || d < 0 || c >= N || r >= N || d >= N) continue
          inside++
          const i = (d * N + r) * N + c
          if (values[i] === UNKNOWN) { blueAll = redAll = false; continue }
          known++
          const b = birthOf(i)
          if (b > birth) birth = b
          const o = i * FAR_SHARE_STRIDE
          // Merged only where every octant is that dense too: a group is one cloud all through.
          for (let q = 0; q < 8; q++) {
            if (share[o + 2 + q] < FAR_MERGE_SHARE) blueAll = false
            if (share[o + FAR_SIDE + 2 + q] < FAR_MERGE_SHARE) redAll = false
          }
          bs += share[o]; bt += share[o] * share[o + 1]; rs += share[o + FAR_SIDE]; rt += share[o + FAR_SIDE] * share[o + FAR_SIDE + 1]
        }
        if (known === 0) continue
        if (inside === 8 && known < 8) continue
        const whole = inside === 8
        if (whole && (blueAll || redAll)) {
          const side = blueAll ? -1 : 1
          const s8 = blueAll ? bs : rs, level = (blueAll ? bt : rt) / s8
          w[worldSlot[0]] = worldAt(0, gc) >> 1; w[worldSlot[1]] = worldAt(1, gr) >> 1; w[worldSlot[2]] = worldAt(2, gd) >> 1
          const seed = hash01(w[0], w[1], w[2], 0x6d2b79f5 + (side < 0 ? 0 : 0x5bd1e995))
          // As wide as the group, two far cells, and FAR_EDGE past it.
          emit(gc + 0.5 - R, gr + 0.5 - R, gd + 0.5 - R, level, side, MERGED_LIGHT * (s8 / 8), seed, 2 * FAR_PUFF_RADIUS * tierScale(level) + edge, birth)
          cells[Math.max(1, Math.min(4, Math.round(level)))] += 8
          merged++
          // The other side, if any, as its own puffs.
          for (let dd = 0; dd < 2; dd++) for (let rr = 0; rr < 2; rr++) for (let cc = 0; cc < 2; cc++) {
            const c = gc + cc, r = gr + rr, d = gd + dd
            emitSide(c, r, d, (d * N + r) * N + c, -side, birth)
          }
          continue
        }
        for (let dd = 0; dd < 2; dd++) for (let rr = 0; rr < 2; rr++) for (let cc = 0; cc < 2; cc++) {
          const c = gc + cc, r = gr + rr, d = gd + dd
          if (c < 0 || r < 0 || d < 0 || c >= N || r >= N || d >= N) continue
          const i = (d * N + r) * N + c
          if (values[i] === UNKNOWN) continue
          const b = whole ? birth : birthOf(i)
          emitSide(c, r, d, i, -1, b)
          emitSide(c, r, d, i, 1, b)
        }
      }
    }
  }
  return { count: n, puff, look, cells, merged }
}
