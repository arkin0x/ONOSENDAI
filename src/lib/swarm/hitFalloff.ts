/**
 * hitFalloff.ts - how loud and how bright a missile's hit sounds from where you stand (owner, 2026-12-17: "the
 * explosion sound - make it directional and have fade with distance, so if you're hitting something farther away the
 * sound is diminished somewhat ... it may be good to have a constant-volume hit noise that also plays that indicates a
 * hit, kinda like in call-of-duty"). Pure: the distance and the direction in, a level and a filter out;
 * lib/swarm/swarmSound.ts plays it. Every number is here, and the preview's tuning panel can change them
 * (lib/swarm/swarmTuning.ts hitNow).
 *
 * The level: full within `hitNear` blocks of the camera, then falling as one over the distance (the inverse distance
 * law, a real explosion's), over a floor it never goes under:
 *
 *   level(d) = floor + (1 - floor) * min(1, near / d) ^ rolloff
 *
 * With the defaults (near 6, floor 0.28, rolloff 1): 1.0 at 6 blocks, 0.64 at 12, 0.46 at 24, 0.37 at 48, 0.33 at 80
 * (the missile's reach, LAUNCH_RANGE). Far hits are clearly quieter, about 9 to 10 dB down, and never silent.
 *
 * The colour: farther hits lose their top (the air takes it), from AIR_NEAR_HZ at `near` to AIR_FAR_HZ at FAR_BLOCKS;
 * a hit behind you is dulled further, to BEHIND_HZ straight behind, and a little quieter (BEHIND_LEVEL). One lowpass
 * per hit: cheap.
 *
 * The hit marker is none of this: one level, every hit, near or far (MARKER, swarmSound.ts hitMarker).
 */

export interface HitTuning {
  /** Full level within this many blocks of the camera. */
  hitNear: number
  /** The least a hit's level falls to, a share of full. */
  hitFloor: number
  /** How fast it falls past `hitNear`: 1 is the inverse distance law, less is gentler. */
  hitRolloff: number
  /** The hit marker's level, the same for every hit. */
  markerLevel: number
}

export const HIT_TUNING: Readonly<HitTuning> = { hitNear: 6, hitFloor: 0.28, hitRolloff: 1, markerLevel: 0.22 }

/** Where the air's dulling ends, blocks: the missile's reach. */
export const FAR_BLOCKS = 80
/** The lowpass on a hit in front, near and at FAR_BLOCKS, Hz. */
export const AIR_NEAR_HZ = 16000
export const AIR_FAR_HZ = 5000
/** Straight behind you: the lowpass, Hz, and the level, a share. */
export const BEHIND_HZ = 1800
export const BEHIND_LEVEL = 0.8

/** A hit's level at `d` blocks from the camera, 0 to 1: monotonic, never under the floor. */
export function hitLevel(d: number, t: Readonly<HitTuning> = HIT_TUNING): number {
  const floor = Math.max(0, Math.min(1, t.hitFloor))
  const near = Math.max(0.1, t.hitNear)
  const k = Math.max(0, t.hitRolloff)
  const share = d <= near ? 1 : (near / d) ** k
  return floor + (1 - floor) * share
}

/** How far behind you a hit is, 0 (in front, or beside) to 1 (straight behind): `front` is its direction's share along the look, -1 to 1. */
export function behindness(front: number): number {
  return Math.max(0, Math.min(1, -front))
}

/** A hit's lowpass at `d` blocks, `front` along the look (-1 behind to 1 ahead), Hz. */
export function hitCutoff(d: number, front: number, t: Readonly<HitTuning> = HIT_TUNING): number {
  const near = Math.max(0.1, t.hitNear)
  const far = Math.max(0, Math.min(1, (d - near) / Math.max(1, FAR_BLOCKS - near)))
  // Geometric, as the ear hears pitch: halfway is the geometric mean.
  const air = AIR_NEAR_HZ * (AIR_FAR_HZ / AIR_NEAR_HZ) ** far
  const b = behindness(front)
  return b > 0 ? air * (BEHIND_HZ / air) ** b : air
}

/** The level a hit behind you keeps, a share: 1 ahead, BEHIND_LEVEL straight behind. */
export function behindLevel(front: number): number {
  return 1 - (1 - BEHIND_LEVEL) * behindness(front)
}
