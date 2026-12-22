/**
 * coordFast.ts: a 64-hex coordinate's x, y, z and plane, read without
 * BigInt bit loops.
 *
 * cyberspace-core's coordToXyz takes the coordinate apart one bit at a time
 * on a 256-bit BigInt: 255 shifts of the whole number, each a new BigInt. On
 * the owner's chain (31,140 moves) that was about 290 ms of the 1.5 s the
 * boot spent taking the saved chain in, in the container (2026-12-04 boot
 * profile, chain read from rows), every load, before anything moves. Here
 * the hex is read a character at a time into small numbers, each axis is
 * gathered in 28-bit pieces, and only the three answers become BigInts.
 *
 * The layout is the spec's (cyberspace-core coords.ts): bit 0 is the plane,
 * and bits 1 + 3i, 2 + 3i, 3 + 3i are bit i of Z, Y and X, for i from 0 to 84.
 * The answer is exactly coordToXyz(hexToCoord(hex)); the tests hold every bit.
 */

/** Bits of one axis gathered in each piece: small enough to stay an integer Number. */
const PIECE = 28

/** The value of one hex character, or -1. */
function nibble(c: number): number {
  if (c >= 48 && c <= 57) return c - 48
  if (c >= 97 && c <= 102) return c - 87
  if (c >= 65 && c <= 70) return c - 55
  return -1
}

/** Four pieces of up to PIECE bits, lowest first, as one BigInt. */
function joined(p: number[]): bigint {
  return BigInt(p[0]) | (BigInt(p[1]) << 28n) | (BigInt(p[2]) << 56n) | (BigInt(p[3]) << 84n)
}

/**
 * The x, y, z and plane of a coordinate given as exactly 64 hex characters
 * (either case), or null for anything else, which the caller reads the slow
 * way (hexToCoord pads and takes a 0x prefix).
 */
export function xyzOfHex(hex: string): { x: bigint; y: bigint; z: bigint; plane: 0 | 1 } | null {
  if (hex.length !== 64) return null
  const x = [0, 0, 0, 0]
  const y = [0, 0, 0, 0]
  const z = [0, 0, 0, 0]
  let plane: 0 | 1 = 0
  // Character 63 holds bits 0 to 3, character 62 bits 4 to 7, and so on.
  for (let j = 0; j < 64; j++) {
    const v = nibble(hex.charCodeAt(63 - j))
    if (v < 0) return null
    if (v === 0) continue
    for (let b = 0; b < 4; b++) {
      if (((v >> b) & 1) === 0) continue
      const k = j * 4 + b
      if (k === 0) { plane = 1; continue }
      const i = ((k - 1) / 3) | 0
      const axis = (k - 1) % 3
      const piece = (i / PIECE) | 0
      const bit = 1 << (i % PIECE)
      if (axis === 0) z[piece] |= bit
      else if (axis === 1) y[piece] |= bit
      else x[piece] |= bit
    }
  }
  return { x: joined(x), y: joined(y), z: joined(z), plane }
}
