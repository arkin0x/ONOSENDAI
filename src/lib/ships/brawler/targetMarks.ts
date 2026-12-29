/**
 * targetMarks.ts - the swarm pod's missiles in a seat's display (owner, 2026-12-28: "a target triangle in the hud for
 * each missile, and the triangle grows and disappears when the missile explodes. when the triangle fades in, its three
 * sides fade in and come together while they all rotate around the center until they lock into place, flat side up,
 * point at the bottom, equilateral"; and after the preview: "i want the triangle to be on the point where the missile will
 * land, not the missile itself"), as plain numbers: what each of a mark's three sides does at a moment of its
 * missile's flight. Drawn by scene/SeatMarks.tsx over the scene, in the Brawler display's amber.
 *
 * | When | The mark |
 * |---|---|
 * | the first LOCK_S of the flight | each side fades in a little after the one before, from SPIN_FROM out and turned SPIN_TURN round the centre, and settles into its place |
 * | flying on | the triangle, locked: flat side up, point down, equilateral |
 * | the blast, over BURST_S | it grows to BURST_GROW and fades out |
 */

/** How long the three sides take to come together, s, and how far apart they start (the second and third later). */
export const LOCK_S = 0.42
export const SIDE_DELAY_S = 0.06
/** How much bigger they start, and how far round the centre they turn as they come in, radians. */
export const SPIN_FROM = 1.9
export const SPIN_TURN = (Math.PI * 4) / 3
/** The blast: how long the mark takes to grow and fade, s, and how big it ends. */
export const BURST_S = 0.32
export const BURST_GROW = 2.4
/** The mark's size: from its centre to a corner, CSS pixels. */
export const MARK_R = 13

/** The three corners, centred, y down: the two top corners (the flat side up) and the point at the bottom. */
export const MARK_CORNERS: ReadonlyArray<readonly [number, number]> = [
  [-MARK_R * Math.cos(Math.PI / 6), -MARK_R * Math.sin(Math.PI / 6)],
  [MARK_R * Math.cos(Math.PI / 6), -MARK_R * Math.sin(Math.PI / 6)],
  [0, MARK_R],
]
/** The sides, corner to corner: the flat top, the right, the left. */
export const MARK_SIDES: ReadonlyArray<readonly [number, number]> = [[0, 1], [1, 2], [2, 0]]

export interface SidePose { turn: number; scale: number; opacity: number }
export interface MarkPose { grow: number; opacity: number; sides: [SidePose, SidePose, SidePose] }

const clamp01 = (x: number): number => (Number.isFinite(x) ? Math.min(1, Math.max(0, x)) : 0)
const easeOut = (x: number): number => 1 - (1 - x) * (1 - x) * (1 - x)

/**
 * The mark `since` s after its missile left, `burst` s after it blew (negative before), into `out`. `calm` (less motion
 * asked for): the sides only fade in, never turning. Null once the blast's fade is done.
 */
export function markPose(since: number, burst: number, calm: boolean, out: MarkPose): MarkPose | null {
  if (!Number.isFinite(since) || since < 0) return null
  if (Number.isFinite(burst) && burst >= BURST_S) return null
  for (let k = 0; k < 3; k++) {
    const e = easeOut(clamp01((since - k * SIDE_DELAY_S) / (LOCK_S - 2 * SIDE_DELAY_S)))
    const s = out.sides[k]
    s.opacity = e
    s.turn = calm ? 0 : (1 - e) * SPIN_TURN
    s.scale = calm ? 1 : 1 + (SPIN_FROM - 1) * (1 - e)
  }
  const b = Number.isFinite(burst) && burst > 0 ? clamp01(burst / BURST_S) : 0
  out.grow = 1 + (BURST_GROW - 1) * easeOut(b)
  out.opacity = 1 - b
  return out
}

export const newMarkPose = (): MarkPose => ({ grow: 1, opacity: 1, sides: [{ turn: 0, scale: 1, opacity: 0 }, { turn: 0, scale: 1, opacity: 0 }, { turn: 0, scale: 1, opacity: 0 }] })

/**
 * Where the missile whose path starts at `at` in `paths` (lib/swarm/swarmFlight.ts planFlight's layout) will land, in
 * the drawn frame, into `out`: its curve's end, or, when it flies on past it (setDash), its dash's end, where it blows.
 */
export function landingPoint(paths: ArrayLike<number>, at: number, out: number[]): number[] {
  const dash = paths[at + 23] > 0
  for (let a = 0; a < 3; a++) out[a] = dash ? paths[at + 20 + a] : paths[at + 12 + a]
  return out
}

/**
 * How strongly a mark's lines are drawn, 0 to 1 (owner, 2026-12-29, round 9: "the orange triangle numbers made the
 * triangles jump-cut around and it looks bad. i'd rather go back to how it was and maybe reduce the triangle opacity by
 * 50%"): one mark a missile again, never gathered (round 6's gathering and its numbers are gone), at half the full
 * strength they had before round 6, so a stack of them never hides the target.
 */
export const MARK_INK = 0.5
