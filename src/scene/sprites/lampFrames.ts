/**
 * lampFrames.ts - the Lamp grid's frames (ideation/sprite-designs DESIGNS.md, Lamp grid; owner: "an orderly grid of
 * points of light ... lights turn off and on at intervals from a few frames to a few seconds. and smooth fluxuations
 * inbetween, perhaps according to rarity").
 *
 * Which lamps are lit in each frame comes from the genome, worked out here in whole numbers, so every device lights the
 * same lamps (the lab drew them from a hash in the vertex shader, which two GPUs need not agree on: DESIGNS.md "For
 * whoever builds it"). The shader reads them from a texture of LAMP_W x LAMP_H cells a row, LAMP_FRAMES rows an
 * instance (bodyMeshes.ts), and does only the easing between frames.
 *
 * Look only (DECK-0011 §6).
 */

/** The most lamps across and down, and frames a grid has. */
export const LAMP_W = 9
export const LAMP_H = 9
export const LAMP_FRAMES = 8
export const LAMP_CELLS = LAMP_W * LAMP_H

/**
 * Its rung on the ladder, from a genome byte: of every 40 grids about 25 common (0), 10 uncommon (1), 4 rare (2) and
 * 1 legend (3). The rung sets its size, its frames, their pace and how they fade.
 */
export function lampRung(byte: number): 0 | 1 | 2 | 3 {
  const k = Math.floor(((byte & 255) * 40) / 256)
  return k < 25 ? 0 : k < 35 ? 1 : k < 39 ? 2 : 3
}

/** Lamps across and down, and frames, at a rung (the shader's own numbers). */
export const lampSize = (rung: number): { across: number; down: number; frames: number } => ({
  across: rung < 1.5 ? 5 : rung < 2.5 ? 7 : 9,
  down: rung < 0.5 ? 5 : rung < 2.5 ? 7 : 9,
  frames: rung < 0.5 ? 2 : rung < 1.5 ? 3 : rung < 2.5 ? 5 : 8,
})

/** A whole-number hash of three numbers to 0..1 (exact on every device: 32-bit integer steps only). */
function unit(a: number, b: number, c: number): number {
  let h = Math.imul(a | 0, 0x9e3779b1) ^ Math.imul(b | 0, 0x85ebca77) ^ Math.imul(c | 0, 0xc2b2ae3d)
  h ^= h >>> 16; h = Math.imul(h, 0x7feb352d)
  h ^= h >>> 15; h = Math.imul(h, 0x846ca68b)
  h ^= h >>> 16
  return (h >>> 8) / 16777216
}

const smooth = (a: number, b: number, x: number): number => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t) }

/**
 * Every frame of a grid, LAMP_FRAMES x LAMP_CELLS bytes (frame f, lamp at column c and row r: f x LAMP_CELLS + c +
 * LAMP_W x r), 255 lit and 0 out. From genome bytes 20 to 23 and its rung, as the lab's: a figure denser at the middle,
 * mirrored left to right (and on all four sides on a legend), and in each frame a few lamps toggled, more toward the
 * edge. Frames past the rung's count are left out.
 */
export function lampFrames(dna: Uint8Array, rung: number): Uint8Array {
  const out = new Uint8Array(LAMP_FRAMES * LAMP_CELLS)
  const { across: n, down: rows, frames } = lampSize(rung)
  const seed = (dna[20] | (dna[21] << 8) | (dna[22] << 16) | (dna[23] << 24)) | 0
  const flip = rung < 1.5 ? 0.3 : rung < 2.5 ? 0.26 : 0.22
  const dens = rung > 2.5 ? 0.62 : 0.8
  for (let row = 0; row < rows; row++) {
    for (let col = 0; col < n; col++) {
      const cx = col - (n - 1) / 2, cy = row - (rows - 1) / 2
      let ax = Math.abs(cx), ay = rung > 2.5 ? Math.abs(cy) : cy + 8
      if (rung > 2.5 && ay > ax) { const t = ax; ax = ay; ay = t }
      const dist = Math.hypot(cx, cy) / (n / 2)
      const cell = Math.round(ax * 2) * 64 + Math.round(ay * 2)
      const base = unit(cell, seed, 0x51) < dens - 0.34 * dist ? 1 : 0
      for (let f = 0; f < frames; f++) {
        const tog = unit(cell + 977 * (f + 1), seed, 0x7a) < flip * smooth(0.2, 1.4, dist + 0.6) ? 1 : 0
        out[f * LAMP_CELLS + col + LAMP_W * row] = (base ^ tog) * 255
      }
    }
  }
  return out
}
