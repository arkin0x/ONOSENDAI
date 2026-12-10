/**
 * stackedDots.ts: a shard's vertex dots, one per place rather than one per
 * corner of every face there (owner, 2026-11-30, the Block 101 city slowing
 * HOP at 2^7 to 2^14).
 *
 * A face that carries its own colour has three corners of its own
 * (expandFaceColors), so where six faces meet, six dots were drawn on the one
 * spot. A kit piece of 1,800 faces drew 5,400 dots on its 900 vertices, and
 * a town of 90 drew 440,000, three quarters of every point the scene sent and
 * most of what the town cost at the middle zooms: each dot a speck of a pixel
 * or two, blended over the others.
 *
 * Here the dots at one place are one, in the mean of their colours, telling
 * the disc shader how many it is in place of (`aStack`, pointDisc.ts). The shader
 * covers with it as all of them would, one over another: alpha 1 - (1 - a)^k.
 * For one colour that is the same picture; for several, the mean in place of
 * whichever was drawn last.
 *
 * Kept for as long as the positions and colours are (WeakMap on the arrays),
 * so every placement sharing an object's buffers shares the work.
 */

export interface StackedDots {
  positions: Float32Array
  colors: Float32Array
  /** How many dots each one is in place of. */
  stacks: Float32Array
}

const made = new WeakMap<ArrayLike<number>, WeakMap<ArrayLike<number>, StackedDots | null>>()

/**
 * The dots of `positions` (xyz triples) and `colors` (rgb), one per distinct
 * place, or null when no two share a place (the dots are drawn as they are).
 */
export function stackedDots(positions: ArrayLike<number>, colors: ArrayLike<number>): StackedDots | null {
  let byColors = made.get(positions)
  if (!byColors) made.set(positions, (byColors = new WeakMap()))
  const kept = byColors.get(colors)
  if (kept !== undefined) return kept
  const n = Math.floor(positions.length / 3)
  const slot = new Map<string, number>()
  const first: number[] = []
  const count: number[] = []
  const sum: number[] = []
  for (let v = 0; v < n; v++) {
    const x = positions[v * 3], y = positions[v * 3 + 1], z = positions[v * 3 + 2]
    const key = `${x},${y},${z}`
    let s = slot.get(key)
    if (s === undefined) {
      s = first.length
      slot.set(key, s)
      first.push(v)
      count.push(0)
      sum.push(0, 0, 0)
    }
    count[s]++
    sum[s * 3] += colors[v * 3] ?? 0
    sum[s * 3 + 1] += colors[v * 3 + 1] ?? 0
    sum[s * 3 + 2] += colors[v * 3 + 2] ?? 0
  }
  let out: StackedDots | null = null
  if (first.length < n) {
    const m = first.length
    const p = new Float32Array(m * 3)
    const c = new Float32Array(m * 3)
    const k = new Float32Array(m)
    for (let s = 0; s < m; s++) {
      const v = first[s]
      p[s * 3] = positions[v * 3]; p[s * 3 + 1] = positions[v * 3 + 1]; p[s * 3 + 2] = positions[v * 3 + 2]
      c[s * 3] = sum[s * 3] / count[s]; c[s * 3 + 1] = sum[s * 3 + 1] / count[s]; c[s * 3 + 2] = sum[s * 3 + 2] / count[s]
      k[s] = count[s]
    }
    out = { positions: p, colors: c, stacks: k }
  }
  byColors.set(colors, out)
  return out
}

/** The coverage of `stack` dots of `alpha`, drawn one over another: what the disc shader gives one dot in place of them. */
export function stackedAlpha(alpha: number, stack: number): number {
  return 1 - Math.pow(1 - Math.min(alpha, 1), Math.min(Math.max(stack, 1), 64))
}
