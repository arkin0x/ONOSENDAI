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
 * | how | a sideways push toward the middle, rising to `push` at the lip, and a turn of your heading of at most `turnDeg` a second toward the road's line, only while you head toward the lip: you always go the way you point, never turned round |
 * | the cost | at full push it takes `scrub` of your speed a second |
 * | only sliding out | it acts, and costs, only while you slide toward that lip (faster than `outMin` across) and do not steer toward it: hugging the inside of a corner is free (owner, 2026-12-30: "you need to give me some room there"; the band he set: "I'd say 0.5g for the lip") |
| steering wins | steering toward that lip at all and it is gone: riding off an edge on purpose always works (owner, 2026-12-30: "I can't ride off of edges now?"); off the deck's top it never follows you |
 */

/** The lane's reach either way, gibsons: half the road (TRACK-KIT section 6, `capture`). */
export const LANE_CAPTURE = 12
/** At full pull the distance to the line halves in this many seconds. */
export const LANE_HALF_S = 0.35
const smooth = (t: number): number => { const x = Math.min(1, Math.max(0, t)); return x * x * (3 - 2 * x) }

/**
 * How much of the pull a speed has, 0 to 1, for a vehicle whose top is `top` (ruled 2026-12-29 at the Hornet's 128:
 * none under 32, faded in to a quarter at 64, then (v/128)^2; the same shares of a faster top, the preview's 256).
 */
export function laneSpeedShare(speed: number, top = 128): number {
  const v = (Math.abs(Number.isFinite(speed) ? speed : 0) * 128) / (top > 0 ? top : 128)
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
export function lanePull(d: number, speed: number, push: number, strength: number, capture: number = LANE_CAPTURE, top = 128): { heading: number; share: number } {
  const v = Math.abs(speed)
  const share = Math.min(1, laneSpeedShare(v, top) * laneAcrossShare(d, capture) * strength) * (1 - Math.min(1, Math.abs(push)))
  if (!(share > 0) || v < 1e-6) return { heading: 0, share: 0 }
  const k = Math.LN2 / LANE_HALF_S
  // Moving across at -k d closes the distance by half every LANE_HALF_S.
  const across = Math.max(-0.5, Math.min(0.5, (-k * d) / v))
  return { heading: Math.asin(across), share }
}

/**
 * The vehicle's guard rail (lib/ships/ground/ride.ts GroundRide lane): how near a lip it reaches (gibsons), the sideways
 * push toward the middle at the lip (gibsons a second), the most it turns your heading (degrees a second), the share
 * of your speed a second it costs at full push, and how fast you must be sliding toward the lip (gibsons a second
 * across) before it acts at all.
 */
export interface Rail { band: number; push: number; turnDeg: number; scrub: number; outMin: number }
/** Steering toward a lip past this much of a full push and the rail leaves you alone. */
export const RAIL_LET_GO = 0.05

/**
 * The rail at `toLip` gibsons from the nearest lip (that lip on your right: `right`), heading `psi` (radians off the
 * road's way, positive right), steering at `push` (-1 to 1, positive right), at `speed` gibsons a second, over `h`
 * seconds, the lip closing in on you at `closing` gibsons a second (a road that narrows). It never turns you round and never reverses you (owner, 2026-12-30: "I literally get pushed into doing a
 * 180"): it slides you sideways toward the middle (`dw`, gibsons across, positive right), turns your heading by at most
 * `turnDeg` a second toward the road's own line (whichever way along it you face), and takes `scrub` (a share of your
 * speed). It acts only while you slide toward the lip faster than `outMin` and are not steering toward it (owner,
 * 2026-12-30: "When I try to cut my corners, I get slowed down because I get too close to the edge"): running along
 * the lip, or turning away from it as on the inside of a corner, is free, however near. Outside the band: nothing.
 */
export function railStep(toLip: number, right: boolean, psi: number, h: number, rail: Rail, strength = 1, push = 0, speed = 0, closing = 0): { psi: number; dw: number; scrub: number } {
  const none = { psi, dw: 0, scrub: 0 }
  const toward = right ? push : -push
  if (toward > RAIL_LET_GO) return none
  if (!(rail.band > 0) || !(strength > 0) || toLip >= rail.band) return none
  // Sliding toward the lip, gibsons a second across?
  // A lip closing in (a road that narrows: `closing`, gibsons a second toward you) is the same as sliding toward it.
  const out = Math.sin(psi) * (right ? 1 : -1) * Math.abs(speed) + (Number.isFinite(closing) ? closing : 0)
  if (!(out > rail.outMin)) return none
  // Where the next step leaves you: at speed a step crosses the whole band, so the rail meets you a step early.
  const ahead = Math.max(0, toLip - out * h)
  if (ahead >= rail.band) return none
  const k = smooth(1 - ahead / rail.band) * Math.min(1, strength)
  // Turn a little toward the road's own line, the nearer way along it: 0 when you face along, pi when you face back.
  const line = Math.abs(psi) <= Math.PI / 2 ? 0 : Math.sign(psi) * Math.PI
  const most = ((rail.turnDeg * Math.PI) / 180) * k * h
  const turn = Math.max(-most, Math.min(most, line - psi))
  // The slide toward the lip held (a rail you scrape along), and the push back toward the middle; the cost is by how
  // square you meet it: `scrub` a second meeting it head on, a glance next to nothing.
  const back = (out + rail.push) * k * h
  const scrub = Math.min(1, rail.scrub * k * h * Math.min(1, out / Math.max(1e-6, Math.abs(speed))))
  return { psi: psi + turn, dw: (right ? -1 : 1) * back, scrub }
}
