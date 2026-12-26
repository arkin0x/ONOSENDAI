/**
 * wildLensRegistry.ts - where each wild well is on screen for the lens (scene/WildLens.tsx), written by its look each
 * frame (scene/WildWells.tsx). Plain numbers in fixed slots: nothing allocated in a frame.
 */

/** One well's lens as the look last saw it. */
export interface LensSlot {
  /** Its centre on screen, 0 to 1 across and up. */
  x: number
  y: number
  /** Its core's radius on screen, as a share of the screen's height. */
  r: number
  /** How far it is drawn from the camera, and its core's radius there, drawing units: what lies behind it is bent, nothing in front. */
  dist: number
  reach: number
  /** 0 for none (out of sight, behind you, standing on it), to 1. */
  strength: number
  free: () => void
}

const slots = new Set<LensSlot>()

/** A slot of one's own, until `free`. */
export function lensSlot(): LensSlot {
  const s: LensSlot = { x: 0, y: 0, r: 0, dist: 0, reach: 0, strength: 0, free: () => { slots.delete(s) } }
  slots.add(s)
  return s
}

/** The `n` strongest lenses now, the largest on screen first, into `out`; how many there are. */
export function strongestLenses(out: LensSlot[], n: number): number {
  out.length = 0
  for (const s of slots) {
    if (!(s.strength > 0.002) || !(s.r > 0)) continue
    const w = s.r * s.strength
    let i = out.length < n ? out.length++ : n
    while (i > 0 && out[i - 1].r * out[i - 1].strength < w) { if (i < n) out[i] = out[i - 1]; i-- }
    if (i < n) out[i] = s
  }
  return out.length
}
