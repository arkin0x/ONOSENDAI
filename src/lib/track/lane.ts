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
 *
 * THE RAIL (owner, 2026-12-30: hands off at 128 the bike "finished the course with a time of 1:12. My fastest time was
 * 1:16"; the coordinator's retune): on a piece with no strength of its own the vehicle's lane is a guard rail, not an
 * autopilot. Across the middle of the deck nothing pulls; only within the vehicle's `band` of a lip does it turn you
 * off the lip, firmly, and every turn it makes costs speed (`scrub`), so riding the rail is safe and slow and a clean
 * line is the fast one. A piece that sets its own strength (a rollercoaster's) still holds you to its line as above.
 *
 * | Part | What |
 * |---|---|
 * | where | within `band` gibsons of a lip (a deck's side, a wall's or a pipe's top edge); never where the edges meet (a tunnel) |
 * | how | the heading toward the lip is held under a limit that falls from a little outward at the band's inner side to a little inward at the lip, closing within `tau` seconds |
 * | the cost | each radian it turns you takes `scrub` of your speed (a share: 0.5 is half) |
 * | steering wins | steering toward that lip eases it off, and from a third of a full push on it is gone: riding off an edge on purpose always works (owner, 2026-12-30: "I can't ride off of edges now?"); off the deck's top it never follows you |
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

/** The vehicle's guard rail (lib/ships/ground/ride.ts GroundRide lane): how near a lip it reaches, how firmly, what it costs. */
export interface Rail { band: number; tau: number; scrub: number }
/** The heading toward the lip allowed at the band's inner side, and at the lip itself (negative: away from it), radians. */
export const RAIL_OUT = 0.12
export const RAIL_IN = -0.1
/** The push toward a lip (of a full one) at which the rail lets go wholly. */
export const RAIL_LET_GO = 1 / 3

/**
 * The rail at `toLip` gibsons from the nearest lip (that lip on your right: `right`), heading `psi` (radians, positive
 * right), steering at `push` (-1 to 1, positive right), over `h` seconds: the heading it leaves you, and the share of your speed it takes. Outside the band, or
 * heading away from the lip already, nothing.
 */
export function railStep(toLip: number, right: boolean, psi: number, h: number, rail: Rail, strength = 1, push = 0): { psi: number; scrub: number } {
  // Steering toward the lip: the rail lets go, wholly from RAIL_LET_GO of a full push.
  const toward = right ? push : -push
  if (toward > 0) strength *= Math.max(0, 1 - toward / RAIL_LET_GO)
  if (!(rail.band > 0) || !(strength > 0) || toLip >= rail.band) return { psi, scrub: 0 }
  const t = smooth(1 - Math.max(0, toLip) / rail.band)
  const out = right ? psi : -psi
  const allowed = RAIL_OUT + (RAIL_IN - RAIL_OUT) * t
  if (out <= allowed) return { psi, scrub: 0 }
  const k = Math.min(1, (1 - Math.exp(-h / Math.max(1e-3, rail.tau))) * strength)
  const turn = (out - allowed) * k
  return { psi: right ? psi - turn : psi + turn, scrub: Math.min(1, turn * rail.scrub) }
}
