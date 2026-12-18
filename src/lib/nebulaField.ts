/**
 * nebulaField.ts - what a far level of the nebula stands for: the mean of the
 * cells you would find there at your own zoom (owner, 2026-12-18: "look,
 * giant dark red cloud on the right! let's go there! but when I move my
 * cursor closer, it just gets smaller and smaller ... that is just going to
 * frustrate people").
 *
 * K is the popcount of four nibbles, each a hash of the coordinate aligned to
 * 2^3, 2^7, 2^9 and 2^11 (cyberspace-core terrainK). So a nibble is the same
 * across a block of that size, and a cloud is as big as the blocks whose
 * nibbles happen to be low (blue) or high (red) together. At a zoom of 2^s a
 * nibble whose block is no bigger than a cell is new in every cell: from
 * 2^11 up every cell's K is its own draw, and a cloud is a scatter of single
 * cells.
 *
 * A far level's cell stands for the 8^m cells of your zoom inside it (m its
 * level). Drawn as the K of one of them, as the far levels first were, a
 * single strong cell in a scatter became a cloud 2^m cells wide, and going
 * there found the scatter. Drawn here as the share of those cells that are
 * each side's stronger cloud, and their mean tier, it is what you find:
 *
 * - a nibble whose block holds the whole far cell (2^b at least the far
 *   cell's size) is the same for every cell in it: read once, exactly;
 * - a nibble that changes inside it is, across the cells there, as often
 *   each of its 16 values (a hash): its popcount is Binomial(4, 1/2) over
 *   them. Several such nibbles add: Binomial(4v, 1/2).
 *
 * The mean is exact where the changing nibbles change in every cell of your
 * zoom (each cell its own draw), and the expectation where they change in
 * blocks of a few (a far cell holding 8 blocks of 2^3 at 2^0, say), where the
 * cells you find differ from it as 8 draws differ from their mean.
 *
 * Nothing here changes K, a proof, a move or the chain: it reads the same
 * hashes terrainK does, one nibble at a time, to draw.
 */

import { aligned, bigintTo32Bytes, DEFAULT_CELL_BITS, popcount, sha256, TERRAIN_DOMAIN_V2, xyzToCoord, type Plane } from 'cyberspace-core'

/** The popcount (0 to 4) of the nibble terrainK takes at `bits` for (x, y, z): K is these summed over DEFAULT_CELL_BITS. */
export function terrainNibble(x: bigint, y: bigint, z: bigint, plane: Plane, bits: number): number {
  const input = new Uint8Array(TERRAIN_DOMAIN_V2.length + 1 + 32)
  input.set(TERRAIN_DOMAIN_V2, 0)
  input[TERRAIN_DOMAIN_V2.length] = bits
  input.set(bigintTo32Bytes(xyzToCoord(aligned(x, bits), aligned(y, bits), aligned(z, bits), plane)), TERRAIN_DOMAIN_V2.length + 1)
  return popcount(sha256(input)[0] & 0x0f)
}

/** Binomial(n, 1/2) probabilities, by n (0 to 16, a multiple of 4). */
const BINOMIAL: number[][] = []
for (let n = 0; n <= 16; n++) {
  const row = [1]
  for (let k = 1; k <= n; k++) row.push((row[k - 1] * (n - k + 1)) / k)
  BINOMIAL.push(row.map((c) => c / 2 ** n))
}

/** The stronger cloud's tier for K (nebulaTier, 2 soft to 4 core), 0 below soft. */
function strongTier(k: number): number {
  const t = Math.abs(k - 8) - 4
  return t >= 2 ? t : 0
}

/**
 * Each side's share of the cells (0 to 1) that are the soft tier or stronger,
 * and their mean tier, for K = `fixed` + Binomial(4 * `changing`, 1/2):
 * out = [blue share, blue tier, red share, red tier] at `o`.
 */
export function fieldShare(fixed: number, changing: number, out: Float32Array, o = 0): void {
  const p = BINOMIAL[4 * changing]
  let bs = 0, bt = 0, rs = 0, rt = 0
  for (let j = 0; j < p.length; j++) {
    const k = fixed + j
    const t = strongTier(k)
    if (!t) continue
    if (k < 8) { bs += p[j]; bt += p[j] * t } else { rs += p[j]; rt += p[j] * t }
  }
  out[o] = bs
  out[o + 1] = bs > 0 ? bt / bs : 0
  out[o + 2] = rs
  out[o + 3] = rs > 0 ? rt / rs : 0
}

/**
 * Nibbles already hashed, by block: a far level laid out again after a step shares all but a slab of them. Kept to
 * MAX_NIBBLES, the least lately read going first (a Map keeps the order set in, and a read sets it again): a few MB
 * of keys, about what the far levels round one place read, so a long trip never grows it. The far levels keep what
 * they worked out themselves (lib/nebulaFarJob.ts newFarJob), so a nibble let go costs only a hash if read again.
 */
const nibbles = new Map<string, number>()
export const MAX_NIBBLES = 32_768

/** A nibble, from the cache or hashed (and kept). */
function nibbleAt(x: bigint, y: bigint, z: bigint, plane: Plane, bits: number): number {
  const b = BigInt(bits)
  const key = `${bits},${plane},${(x >> b).toString(16)},${(y >> b).toString(16)},${(z >> b).toString(16)}`
  let v = nibbles.get(key)
  if (v === undefined) {
    v = terrainNibble(x, y, z, plane, bits)
    if (nibbles.size >= MAX_NIBBLES) nibbles.delete(nibbles.keys().next().value as string)
  } else nibbles.delete(key)
  nibbles.set(key, v)
  return v
}

/** How many nibbles are kept now (tests). */
export function nibblesKept(): number {
  return nibbles.size
}

const AXIS_MAX = (1n << 85n) - 1n

/**
 * Floats a far cell's mean takes in a share array: per side (blue at 0, red at FAR_SIDE) its share of the stronger
 * cloud, its mean tier, and its share in each of the cell's eight octants (octant q: x by q & 1, y by q >> 1 & 1, z by
 * q >> 2, each 1 on the world axis's high side).
 */
export const FAR_SIDE = 10
export const FAR_SHARE_STRIDE = 2 * FAR_SIDE

const oct = new Float32Array(4)

/**
 * The far cell at (x, y, z) (aligned to 2^`farExp`): each side's share of
 * the stronger cloud among the cells of any finer zoom inside it, their mean
 * tier, and the share in each octant, into `out` at `o` (FAR_SHARE_STRIDE).
 * Where a nibble's blocks are the far cell's octants, it is read in each, so
 * the cloud can be drawn in the octants it fills rather than over the whole
 * cell. False (and nothing written) where it reaches past the world's edge,
 * where no cell is.
 */
export function farCellShare(x: bigint, y: bigint, z: bigint, plane: Plane, farExp: number, out: Float32Array, o = 0): boolean {
  const size = 1n << BigInt(farExp)
  for (const v of [x, y, z]) if (v < 0n || v + size - 1n > AXIS_MAX) return false
  let fixed = 0, changing = 0, split = -1
  for (const bits of DEFAULT_CELL_BITS) {
    if (bits >= farExp) fixed += nibbleAt(x, y, z, plane, bits)
    else if (bits === farExp - 1) split = bits
    else changing++
  }
  out.fill(0, o, o + FAR_SHARE_STRIDE)
  if (split < 0) {
    fieldShare(fixed, changing, oct)
    for (const side of [0, 1]) {
      const at = o + side * FAR_SIDE
      out[at] = oct[side * 2]
      out[at + 1] = oct[side * 2 + 1]
      out.fill(oct[side * 2], at + 2, at + 10)
    }
    return true
  }
  // Each octant its own nibble at `split`.
  const half = 1n << BigInt(split)
  for (let q = 0; q < 8; q++) {
    const n = nibbleAt(x + (q & 1 ? half : 0n), y + ((q >> 1) & 1 ? half : 0n), z + (q >> 2 ? half : 0n), plane, split)
    fieldShare(fixed + n, changing, oct)
    for (const side of [0, 1]) {
      const at = o + side * FAR_SIDE, sh = oct[side * 2]
      out[at + 2 + q] = sh
      out[at] += sh / 8
      out[at + 1] += sh * oct[side * 2 + 1]
    }
  }
  for (const side of [0, 1]) {
    const at = o + side * FAR_SIDE
    out[at + 1] = out[at] > 0 ? out[at + 1] / (out[at] * 8) : 0
  }
  return true
}

/** For the tests: forget every nibble. */
export function clearNibbles(): void {
  nibbles.clear()
}
