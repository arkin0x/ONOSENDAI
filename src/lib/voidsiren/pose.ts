/**
 * pose.ts: where the Voidsiren is in your hand, held and raised, and where each tine then is on the screen.
 *
 * Both are laid out once, in a drawing 390 wide by 844 tall, and that drawing is scaled to the screen and stood on the
 * controls' top edge: so a finger's place on a tine is reckoned with the very numbers the picture is drawn with.
 * Raised, its yoke ends under the middle of the view and its tines fan out to the thumbs. `up` runs from 0, held, to 1.
 */

import type { PerspectiveCamera } from 'three'
import { TINE_ROW, tineY } from './model'

/** The lens. */
export const VOIDSIREN_CAMERA = { fov: 50, near: 0.05, far: 40 } as const
const W = 390, H = 844
const TAN = Math.tan((VOIDSIREN_CAMERA.fov * Math.PI) / 360)

interface Pose { y: number; z: number; tilt: number }
const HELD: Pose = { y: -1.95, z: -7, tilt: 0.12 }
const RAISED: Pose = { y: -1.15, z: -2.52, tilt: -0.03 }
/** How tall the raised instrument stands in the drawing, from its longest tine's point to its yoke, px. */
const TALL = 340

const mix = (a: number, b: number, t: number): number => a + (b - a) * t
export const poseAt = (up: number): Pose => ({ y: mix(HELD.y, RAISED.y, up), z: mix(HELD.z, RAISED.z, up), tilt: mix(HELD.tilt, RAISED.tilt, up) })

/** The box it is drawn in: its size, and how far over its bottom edge the lowest point stands, held and raised, px. */
export interface Box { width: number; height: number; heldFoot: number; raisedFoot: number }

/** A point of the model in the drawing, px from its top left. */
function inDrawing(p: Pose, x: number, y: number, z: number): [number, number] {
  const c = Math.cos(p.tilt), s = Math.sin(p.tilt)
  const ey = y * c - z * s + p.y, ez = -(y * s + z * c + p.z)
  return [W / 2 + (x / ez / TAN) * (H / 2), H / 2 - (ey / ez / TAN) * (H / 2)]
}

/** The longest of the tines: the lowest point of it all. */
const longest = TINE_ROW.reduce((a, b) => (b.root + b.len > a.root + a.len ? b : a))
/** How the drawing lies on the box: its scale, and what of its height goes on the box's top edge. */
function laid(box: Box, up: number): { p: Pose; s: number; top: number } {
  // As wide as a phone lets it be, and never so tall that it reaches the middle of the view.
  const s = Math.max(0.3, Math.min(box.width / W, (box.height - box.raisedFoot) / TALL))
  const p = poseAt(up), foot = inDrawing(p, longest.x, tineY(longest, 1), longest.root + longest.len)[1]
  return { p, s, top: foot * s - (box.height - mix(box.heldFoot, box.raisedFoot, up)) }
}

/** Point the camera so the drawing lies where it should on the box. */
export function aimCamera(cam: PerspectiveCamera, box: Box, up: number): void {
  const { s, top } = laid(box, up), fullH = H * s, fullW = (fullH * box.width) / box.height
  cam.aspect = box.width / box.height
  cam.setViewOffset(fullW, fullH, (fullW - box.width) / 2, top, box.width, box.height)
  // setViewOffset takes the whole drawing's shape for the camera's; the view is the box.
  cam.updateProjectionMatrix()
}

/** One raised tine on the box, px: its middle at the root and at the point, how wide it is at the point. */
export interface TineSpot { index: number; sharp: boolean; rootX: number; rootY: number; tipX: number; tipY: number; w: number }

export function tineSpots(box: Box): TineSpot[] {
  const { p, s, top } = laid(box, 1)
  const on = (x: number, y: number, z: number): [number, number] => { const [a, b] = inDrawing(p, x, y, z); return [(a - W / 2) * s + box.width / 2, b * s - top] }
  return TINE_ROW.map((tn, index) => {
    const [rootX, rootY] = on(tn.x, tn.y, tn.root), z = tn.root + tn.len, y = tineY(tn, 1)
    const [tipX, tipY] = on(tn.x, y, z)
    return { index, sharp: tn.sharp, rootX, rootY, tipX, tipY, w: on(tn.x + tn.w / 2, y, z)[0] - on(tn.x - tn.w / 2, y, z)[0] }
  })
}

/** A tine's middle at height `y` of the box: they fan out toward the thumbs. */
export const tineXAt = (t: TineSpot, y: number): number => t.rootX + (t.tipX - t.rootX) * Math.max(-0.1, Math.min(1.1, (y - t.rootY) / (t.tipY - t.rootY)))

/** How far past its point a finger still plays a tine, px. */
const PAST = 40

/**
 * The tine under a finger, or -1. The nearest plain one, a little past its edges and its point; a sharp only when the
 * finger is on it, over the gap it belongs to, never from the middle of a plain one.
 */
export function tineAt(spots: readonly TineSpot[], x: number, y: number): number {
  const wide = (t: TineSpot): number => t.w * (0.55 + 0.45 * Math.max(0, Math.min(1, (y - t.rootY) / (t.tipY - t.rootY))))
  for (const t of spots) {
    if (!t.sharp || y < t.rootY - 10 || y > t.tipY + 6) continue
    const at = tineXAt(t, y), gap = Math.min(...spots.filter((o) => !o.sharp).map((o) => Math.abs(tineXAt(o, y) - at)))
    if (Math.abs(x - at) <= Math.min(Math.max(wide(t) * 0.75, 9), gap * 0.8)) return t.index
  }
  let best: TineSpot | null = null, off = Infinity
  for (const t of spots) {
    if (t.sharp || y < t.rootY - 16 || y > t.tipY + PAST) continue
    const d = Math.abs(x - tineXAt(t, y))
    if (d < off) { off = d; best = t }
  }
  return best && off <= wide(best) * 1.2 + 8 ? best.index : -1
}
