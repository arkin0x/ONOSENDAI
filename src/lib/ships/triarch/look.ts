/**
 * look.ts - TRIARCH's sizes and places, light enough for anything to import (the model itself is body.ts and
 * triarchData.ts, a chunk of their own). Ship space is the design study's: gibsons, nose -Z, up +Y, right +X, the long
 * axis through the origin. 42 long, 16 wide, 14 tall (ships/cruiser-design-2027-01-02/round-3/DESIGN.md).
 */

import type { GlowLight } from '../shipGlow'

/** The pilot's eye on the bridge: the left seat, at avatar eye height over its floor (the model's `eye` mark). */
export const TRIARCH_EYE: readonly [number, number, number] = [-0.561, 0.7496, -15.234]
/**
 * How the bridge is framed from the seat, as the approved pictures are (round-3 gen/shots.mjs seatCam: 13-pilot-seat
 * on a wide screen, 14-pilot-seat on a phone held upright): where the design's camera aims from the eye, ship units
 * (a little to starboard, across the wide front panes, the console's arc low in the frame), and its lens's upright angle.
 */
export const TRIARCH_SEAT_FRAME = {
  wide: { aim: [0.45, -0.02, -4] as const, fov: 66 },
  tall: { aim: [0.16, -0.22, -4] as const, fov: 84 },
} as const
/**
 * What it is built about seen from outside: the pilot's place on the long axis, so from behind you it stands square in
 * the picture (the seat is 0.56 to port of the axis, a width nobody sees from 40 gibsons back).
 */
export const TRIARCH_PIVOT: readonly [number, number, number] = [0, TRIARCH_EYE[1], TRIARCH_EYE[2]]
/** Drawn at its own size: a unit is a gibson. */
export const TRIARCH_SCALE = 1
/**
 * How far behind the pivot the camera's measure of it reaches (lib/ships/outside.ts reach), gibsons: the camera stands
 * 80 behind the bridge, 40 past its engines, so the whole ship and its three pods are in the picture on a phone too.
 */
export const TRIARCH_REACH = 47.6
/**
 * How far down the camera behind it looks, degrees (lib/ships/outside.ts tilt): from 20 degrees over its back the top
 * pod lies along the hull under the way ahead, the two lower pods show either side, and the aim stands clear over the bow.
 */
export const TRIARCH_TILT = 20
/** Pod to pod, and how far behind the pivot the pods are. */
export const TRIARCH_SPAN = 15.6
export const TRIARCH_TIPS = 26

/** The chain gun's muzzle under the chin (the model's `gun` mark) and the line its barrels turn about. */
export const TRIARCH_GUN: readonly [number, number, number] = [0, -1.7565, -16.2]
/** The PRISM emitters: the starboard crystal's tip (the port one is its mirror across X). */
export const TRIARCH_PRISM: readonly [number, number, number] = [2.8624, -0.1788, -13.05]

/** The four exhausts: the three pods at 120 degrees, 7.2 out from the axis, and the tail. Each its mouth, its radius and how long its overboost plume runs. */
const POD_R = 7.2
const pod = (deg: number): readonly [number, number, number] => [Math.sin((deg * Math.PI) / 180) * POD_R, Math.cos((deg * Math.PI) / 180) * POD_R, 20.0]
export const TRIARCH_EXHAUSTS: ReadonlyArray<{ at: readonly [number, number, number]; r: number; plume: number }> = [
  { at: pod(0), r: 0.8, plume: 8.5 },
  { at: pod(120), r: 0.8, plume: 8.5 },
  { at: pod(240), r: 0.8, plume: 8.5 },
  { at: [0, 0, 19.4], r: 0.8, plume: 10 },
]

/** Singularity violet and the ship's sapphire accent, linear. */
export const TRIARCH_VIOLET: readonly [number, number, number] = [0.62, 0.3, 1.0]
export const TRIARCH_SAPPHIRE: readonly [number, number, number] = [0.1, 0.54, 1.0]

const fromPivot = (x: number, y: number, z: number): readonly [number, number, number] => [x - TRIARCH_PIVOT[0], y - TRIARCH_PIVOT[1], z - TRIARCH_PIVOT[2]]
/**
 * Its lights on the blocks round it (lib/ships/shipGlow.ts): the two cores' violet out of the flank bays, the sapphire
 * of the nose band ahead, the engines' violet behind, above and below.
 */
export const TRIARCH_GLOWS: readonly GlowLight[] = [
  { at: fromPivot(3.4, 0, 0.5), color: TRIARCH_VIOLET, strength: 0.8, radius: 10 },
  { at: fromPivot(-3.4, 0, 0.5), color: TRIARCH_VIOLET, strength: 0.8, radius: 10 },
  { at: fromPivot(0, 0, -21), color: TRIARCH_SAPPHIRE, strength: 0.6, radius: 8 },
  { at: fromPivot(0, 7.2, 21), color: TRIARCH_VIOLET, strength: 0.6, radius: 10 },
  { at: fromPivot(0, -4, 21), color: TRIARCH_VIOLET, strength: 0.6, radius: 10 },
  { at: fromPivot(0, -2.4, -14), color: TRIARCH_SAPPHIRE, strength: 0.45, radius: 7 },
]
