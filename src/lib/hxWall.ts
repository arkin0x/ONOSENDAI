/**
 * hxWall.ts - the hX boundaries near you in first person, as numbers (owner,
 * 2026-12-06: "show an hX wall whenever it's above h12 in first person. I
 * really like the walls you created for chunks, so use that but the wall
 * should show 2 things: the color should reflect what it's hX box color would
 * be, and the wall should be clearly labeled with its height value").
 *
 * A step that crosses a 2^X line costs a hop of height above X, so a line
 * with X 13 or more is where one step in WALK turns into a big hop. On each
 * axis the nearer of the two 2^13 lines either side of you is the first such
 * line that way (every 2^17 line is a 2^13 line too), and its height is how
 * many times 2 divides it: the line at an odd multiple of 2^17 is the face of
 * an h17 box, drawn by the h17 grid of hX boxes (scene/Rooms.tsx) and no
 * higher one. One face per axis, as the chunk wall has (lib/terrain/chunkWall.ts),
 * so up to three at once where lines meet. scene/HxWall.tsx draws them.
 *
 * Its colour is the hX box's: boundaryColor(height), the outermost box's
 * colour and the swatch the Legend shows for that height (lib/palette.ts
 * latticeShade, level 2).
 */

import { AXIS_BITS, AXIS_MAX } from 'cyberspace-core'
import { alignTo, trailingZeros, type AxisName, type Position } from './space'
import { boundaryColor } from './palette'

/** The lowest height a wall is shown for: above h12. */
export const HX_MIN = 13
/** Steps from crossing at which the wall starts to show, and at which it is fully clear (the chunk wall's 4 and 1, further out: a line costs more to cross). */
export const HX_FAR = 12
export const HX_NEAR = 2
/** The patch lit round the point nearest you: its radius in gibsons and where its soft edge starts. */
export const HX_PATCH_RADIUS = 9
export const HX_PATCH_SOFT_FROM = 3

/** One hX boundary near you. */
export interface HxFace {
  /** The axis it stands across: 0 x, 1 y, 2 z. */
  axis: 0 | 1 | 2
  /** Its side: -1 below you on its axis, 1 above. */
  side: -1 | 1
  /** The line: the first gibson past it on its axis (the boundary between gibson line - 1 and line). */
  line: bigint
  /** Its height: X of the 2^X line (13 or more), 0 for none. */
  height: number
  /** Steps from crossing it: 1 standing on the last gibson before it. */
  steps: number
  /** How strongly it shows, 0 to 1. */
  strength: number
}

const AXES: readonly AxisName[] = ['x', 'y', 'z']
const SPAN = 1n << BigInt(HX_MIN)

/** How strongly a line `steps` from crossing shows: 0 at HX_FAR or more, 1 at HX_NEAR or less, smooth between. */
export function hxStrength(steps: number): number {
  const t = (HX_FAR - steps) / (HX_FAR - HX_NEAR)
  if (!(t > 0)) return 0
  if (t >= 1) return 1
  return t * t * (3 - 2 * t)
}

/** The height of the 2^X line at `line`: how many times 2 divides it, at most the axis's width; 0 at the edge of cyberspace, where there is nothing to cross to. */
export function lineHeight(line: bigint): number {
  if (line <= 0n || line > AXIS_MAX) return 0
  return Math.min(trailingZeros(line), AXIS_BITS)
}

/** Three faces, made once by the caller and filled when you step. */
export function makeHxFaces(): [HxFace, HxFace, HxFace] {
  return [0, 1, 2].map((axis) => ({ axis: axis as 0 | 1 | 2, side: -1 as const, line: 0n, height: 0, steps: Infinity, strength: 0 })) as [HxFace, HxFace, HxFace]
}

/**
 * The nearer hX boundary (X 13 or more) on each axis to the gibson `p`,
 * written into `out` (nothing made but the bigints). Returns how many show
 * at all (0 to 3).
 */
export function nearHxFaces(p: Position, out: [HxFace, HxFace, HxFace]): number {
  let shown = 0
  for (let a = 0; a < 3; a++) {
    const v = p[AXES[a]]
    const lo = alignTo(v, HX_MIN), hi = lo + SPAN
    // From the gibson's middle: one step to cross from the last gibson before a line.
    const toLo = Number(v - lo) + 1, toHi = Number(hi - v)
    const f = out[a]
    f.axis = a as 0 | 1 | 2
    f.side = toLo <= toHi ? -1 : 1
    f.line = f.side < 0 ? lo : hi
    f.steps = Math.min(toLo, toHi)
    f.height = lineHeight(f.line)
    f.strength = f.height >= HX_MIN ? hxStrength(f.steps) : 0
    if (f.strength > 0) shown++
  }
  return shown
}

/** The hX box's colour for a height, as hex: the Legend's swatch and the outermost box's colour (lib/palette.ts boundaryColor). */
export function hxColour(height: number): string {
  return `#${boundaryColor(height).getHexString()}`
}

/** The words on the wall: its height. */
export function hxLabel(height: number): string {
  return `h${height}`
}

/**
 * No label within LABEL_CLEAR_ANGLE of the line of sight (radians, about 11.5
 * degrees), never near the reticle, straight on or at a slant; a label fades
 * in as a whole from there to fully shown at LABEL_FADE_TO (about 14.9
 * degrees), so one at the edge eases in and out rather than blinking.
 */
export const LABEL_CLEAR_ANGLE = 0.2
export const LABEL_FADE_TO = 0.26

/** A point in the wall's frame. */
export type V3 = readonly [number, number, number]

/**
 * Where the line of sight (from `eye` along `look`, the wall's frame) meets
 * the plane `axis` = `plane`, as the plane's own (u, v) = (coordinate `ua`,
 * coordinate `va`), written into `out`. Looking away from the plane or along
 * it, the point far ahead on the line of sight, dropped onto the plane: the
 * part of the wall nearest where you look. scene/HxWall.tsx writes it to the
 * shader every frame (uAim).
 */
export function aimOnPlane(eye: V3, look: V3, axis: number, plane: number, ua: number, va: number, out: [number, number]): [number, number] {
  const d = look[axis]
  const t = Math.abs(d) > 1e-6 ? (plane - eye[axis]) / d : -1
  const s = t > 0 ? t : 1e4
  out[0] = eye[ua] + look[ua] * s
  out[1] = eye[va] + look[va] * s
  return out
}

/**
 * The angle (radians) between the line of sight and a label's point nearest
 * it: of the box's point nearest the aim point (aimOnPlane), its four corners,
 * four edge middles and middle, the one nearest by angle. The shader works
 * the same for each label (scene/HxWall.tsx FRAGMENT) and fades the label as
 * a whole by it (labelFade), so a label is never cut and never near the
 * reticle, even seen nearly edge on.
 */
export function labelAngle(eye: V3, look: V3, axis: number, plane: number, ua: number, va: number, centre: readonly [number, number], box: readonly [number, number], aim: readonly [number, number]): number {
  const ll = Math.hypot(look[0], look[1], look[2])
  if (ll < 1e-9) return 0
  let best = -1
  const at = (pu: number, pv: number): void => {
    const q = [0, 0, 0]
    q[axis] = plane; q[ua] = pu; q[va] = pv
    const dx = q[0] - eye[0], dy = q[1] - eye[1], dz = q[2] - eye[2]
    const len = Math.hypot(dx, dy, dz)
    best = Math.max(best, len < 1e-9 ? 1 : (dx * look[0] + dy * look[1] + dz * look[2]) / (len * ll))
  }
  at(Math.min(Math.max(aim[0], centre[0] - box[0] / 2), centre[0] + box[0] / 2), Math.min(Math.max(aim[1], centre[1] - box[1] / 2), centre[1] + box[1] / 2))
  for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) at(centre[0] + (i * box[0]) / 2, centre[1] + (j * box[1]) / 2)
  return Math.acos(Math.min(1, Math.max(-1, best)))
}

/** How much of a label shows for its angle (labelAngle): nothing inside LABEL_CLEAR_ANGLE, all past LABEL_FADE_TO, smooth between (GLSL smoothstep). */
export function labelFade(angle: number): number {
  const t = Math.min(1, Math.max(0, (angle - LABEL_CLEAR_ANGLE) / (LABEL_FADE_TO - LABEL_CLEAR_ANGLE)))
  return t * t * (3 - 2 * t)
}

/** Whether a label stands clear of the reticle at all: any of it shows (labelFade above 0). */
export function labelOffReticle(eye: V3, look: V3, axis: number, plane: number, ua: number, va: number, centre: readonly [number, number], box: readonly [number, number], aim: readonly [number, number]): boolean {
  return labelFade(labelAngle(eye, look, axis, plane, ua, va, centre, box, aim)) > 0
}
