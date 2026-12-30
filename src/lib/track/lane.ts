/**
 * lane.ts - LANE's pull, as plain numbers (TRACK-KIT.md section 6; owner's rulings, 2026-12-29, TRACK-KIT-BRIEF.md
 * "Turning LANE on and off" and "Rulings"). How it feels on this device only: nothing of it is published.
 *
 * | Part | What |
 * |---|---|
 * | the speed | nothing below 32 g/s; fading in smoothly from 32 to 64, where it is a quarter; then (speed / 128) squared, full at 128 |
 * | across the lane | nothing within half a gibson of the line; rising to full by a third of the capture distance; fading back to nothing over its last third |
 * | how strong | at full, the distance to the line halves about every 0.35 s when you do nothing |
 * | toward the line | it turns your heading toward the line, never pushes you along it: no free speed |
 * | steering wins | as you steer, the pull eases off, and is gone at a full push |
 * | the strength | the vehicle's by default (its ship table: lib/ships/ground/ride.ts GroundRide lane); a lane may carry its own, which wins (a rollercoaster piece) |
 */

/** The lane's reach either way, gibsons: half the road (TRACK-KIT section 6, `capture`). */
export const LANE_CAPTURE = 12
/** At full pull the distance to the line halves in this many seconds. */
export const LANE_HALF_S = 0.35
const smooth = (t: number): number => { const x = Math.min(1, Math.max(0, t)); return x * x * (3 - 2 * x) }

/** How much of the pull a speed has, 0 to 1 (ruled 2026-12-29: none under 32, faded in to a quarter at 64, then (v/128)^2). */
export function laneSpeedShare(speed: number): number {
  const v = Math.abs(Number.isFinite(speed) ? speed : 0)
  if (v <= 32) return 0
  if (v < 64) return 0.25 * smooth((v - 32) / 32)
  return Math.min(1, (v / 128) ** 2)
}

/** How much of the pull a distance `d` from the line has, 0 to 1, for a lane reaching `capture`. */
export function laneAcrossShare(d: number, capture: number = LANE_CAPTURE): number {
  const a = Math.abs(d)
  if (a <= 0.5 || a >= capture) return 0
  return smooth((a - 0.5) / (capture / 3 - 0.5)) * (1 - smooth((a - (2 * capture) / 3) / (capture / 3)))
}

/** The strength that applies: the lane's own when it has one, else the vehicle's. */
export const laneStrength = (vehicle: number, lane?: number): number => Math.max(0, lane ?? vehicle)

/**
 * The heading the pull asks, radians off the lane's way (positive toward your right), and how firmly (0 to 1), for a
 * rider `d` gibsons right of the line at `speed`, steering at `push` (-1 to 1). The rider eases its heading toward it.
 */
export function lanePull(d: number, speed: number, push: number, strength: number, capture: number = LANE_CAPTURE): { heading: number; share: number } {
  const v = Math.abs(speed)
  const share = Math.min(1, laneSpeedShare(v) * laneAcrossShare(d, capture) * strength) * (1 - Math.min(1, Math.abs(push)))
  if (!(share > 0) || v < 1e-6) return { heading: 0, share: 0 }
  const k = Math.LN2 / LANE_HALF_S
  // Moving across at -k d closes the distance by half every LANE_HALF_S.
  const across = Math.max(-0.5, Math.min(0.5, (-k * d) / v))
  return { heading: Math.asin(across), share }
}
