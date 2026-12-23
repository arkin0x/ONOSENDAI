/**
 * pose.ts: where the Voidsiren is in your hand, and where it floats while it is played.
 *
 * Each is laid out once, in a drawing 390 wide by 844 tall, and that drawing is scaled to the box it is shown in.
 *
 * | | Where |
 * |---|---|
 * | in your hand, where there is room | in the middle, on the controls' top edge |
 * | in your hand, beside a thumb's controls | whole, clear of the right thumb's column: across the hand over the stick on a tall phone, else upright beside the column |
 * | played | upright, its face to you, whole and as large as the room over the pads (terrain/voidsiren/voidsiren.css) |
 * | played with the thumbs | close up and leaning back, the tines' points toward you and low on the screen, their row as wide as the thumbs can use |
 */

import { Euler, Vector3, type PerspectiveCamera } from 'three'
import { HANG, TINE_ROW, tineY } from './model'
import type { TineLine } from './strum'

/** The lens. */
export const VOIDSIREN_CAMERA = { fov: 50, near: 0.05, far: 40 } as const
const W = 390, H = 844
const TAN = Math.tan((VOIDSIREN_CAMERA.fov * Math.PI) / 360)

/** Where the model is: moved to x, y, z, turned about its own upright (yaw), tipped (tilt), then rolled. */
export interface Pose { x: number; y: number; z: number; tilt: number; yaw: number; roll: number }
/** The order those turns are made in, as three.js names it. */
export const POSE_ORDER = 'ZXY'
const HELD: Pose = { x: 0, y: -1.95, z: -7, tilt: 0.12, yaw: 0, roll: 0 }
/** The model's middle, which every other pose is turned about, and how far off they are. */
const MIDDLE = [0, 0.41, -2.88] as const, FAR = 9
/** A pose turned about the model's middle, and its outline in the drawing, px from the drawing's middle. */
export interface Aside { pose: Pose; outline: readonly (readonly [number, number])[] }
function aside(tilt: number, yaw: number, roll: number, outline: Aside['outline']): Aside {
  const at = new Vector3(...MIDDLE).applyEuler(new Euler(tilt, yaw, roll, POSE_ORDER)).negate()
  return { pose: { x: at.x, y: at.y, z: at.z - FAR, tilt, yaw, roll }, outline }
}
export const ACROSS = aside(0.35, -0.15, -0.7, [[-229.84, -18.55], [-220.16, -32.24], [26.14, -135.38], [41.36, -134.1], [72.14, -112.73], [173.25, -17.19], [178.48, -4.73], [176.51, 2.51], [1.67, 195.61], [-4.52, 197.86], [-24.19, 193.74], [-163.44, 119.19], [-228.76, -7.06]])
export const UPRIGHT = aside(0.65, -0.1, -0.15, [[-194.45, 135.12], [-54.9, -191.97], [-50.11, -197.2], [-38.33, -201.56], [139.92, -167.53], [151.93, -159.23], [155.06, -152.68], [103.65, 199.26], [100.03, 211.08], [94.43, 218.65], [79.8, 226.59], [-67.88, 256.76], [-92.5, 249.97], [-189.82, 160.61], [-193.99, 151.87]])

/** Played: upright, leaning back a little and turned a little, so its depth reads. */
export const OPEN = aside(1.15, -0.16, 0.05, [[-156.88, -285.3], [150.67, -285.3], [150.67, 319.63], [-156.88, 319.63]])
/** Played with the thumbs: square on, seen from its player's end. */
const NEAR = aside(0.5, 0, 0, []).pose

/**
 * The box it is drawn in: its size, how far over its bottom edge the lowest point stands in the hand, and `sizeFoot`,
 * the foot its size there is reckoned from, px. With fingers, also the walk stick's resting ring, and the top left
 * corner of the right thumb's column, which goes on to the box's right and bottom edges. Played: the `room` over the
 * pads (else all of it), and for the thumbs how wide the tines' row is and how far its lowest point is over the bottom.
 */
export interface Box { width: number; height: number; heldFoot: number; sizeFoot: number; stick?: { x: number; y: number; r: number } | null; column?: { x: number; y: number } | null; room?: Room | null; near?: { w: number; foot: number } | null }
/** The part of the box over the pads, px from its top left. */
export interface Room { x: number; y: number; w: number; h: number }

/** A point of the model in the drawing, px from its top left (only ever of a pose with no yaw or roll). */
function inDrawing(p: Pose, x: number, y: number, z: number): [number, number] {
  const c = Math.cos(p.tilt), s = Math.sin(p.tilt)
  const ey = y * c - z * s + p.y, ez = -(y * s + z * c + p.z)
  return [W / 2 + ((x + p.x) / ez / TAN) * (H / 2), H / 2 - (ey / ez / TAN) * (H / 2)]
}

/** The longest of the tines: the lowest point of it all. */
const longest = TINE_ROW.reduce((a, b) => (b.root + b.len > a.root + a.len ? b : a))
const footOf = (p: Pose): number => inDrawing(p, longest.x, tineY(longest, 1), longest.root + longest.len)[1]
/** Half the held instrument's width in the drawing, where it stands in the middle. */
export const HALF = 150

/** Where the drawing lies on the box: its scale, and where its middle is, px from the box's top left. */
interface Laid { s: number; x: number; y: number }
/** How far it keeps from the controls and the screen's edges, px. */
const GAP = 5

/** How tall it stood upright in the drawing: its size in the hand goes by that. */
const TALL = 340
const inMiddle = (box: Box): number => Math.max(0.2, Math.min(box.width / W, (box.height - box.sizeFoot) / TALL))

/** How tall the held instrument stands in the drawing over its foot, px. */
const HELD_TALL = 218
/** Its scale held in the middle: smaller only where the hotbar leaves it less than its own height. */
const heldMiddle = (box: Box): number => Math.min(inMiddle(box), Math.max(0.15, (box.height - box.heldFoot) / HELD_TALL))

/** How far everything held keeps from the cross, which is that far over the box's top edge, px. */
const CROSS_R = 52, CROSS_UP = 12

/** Whether an outline laid so is clear of the column's corner, of the cross, and of the stick's ring if asked. */
function clear(outline: Aside['outline'], l: Laid, box: Box, ring: boolean): boolean {
  const c = box.column ? { x: box.column.x - GAP, y: box.column.y - GAP } : null, r = ring ? box.stick : null
  let offColumn = !c || outline.every((p) => p[0] * l.s + l.x <= c.x) || outline.every((p) => p[1] * l.s + l.y <= c.y), offRing = !r, offCross = false
  // The outline has no hollows, and runs clockwise on the screen: something is off it when it is past any one of its edges.
  for (let i = 0; i < outline.length && !(offColumn && offRing && offCross); i++) {
    const a = outline[i], b = outline[(i + 1) % outline.length], ex = b[0] - a[0], ey = b[1] - a[1], len = Math.hypot(ex, ey)
    const nx = ey / len, ny = -ex / len, past = (x: number, y: number): number => (x - a[0] * l.s - l.x) * nx + (y - a[1] * l.s - l.y) * ny
    if (c && nx >= 0 && ny >= 0 && past(c.x, c.y) >= 0) offColumn = true
    if (r && past(r.x, r.y) >= r.r) offRing = true
    if (past(box.width / 2, -CROSS_UP) >= CROSS_R) offCross = true
  }
  return offColumn && offRing && offCross
}

/** The biggest an outline can lie on the box clear of the controls, or null. */
function biggest(outline: Aside['outline'], box: Box, ring: boolean): Laid | null {
  const xs = outline.map((p) => p[0]), ys = outline.map((p) => p[1])
  const x0 = Math.min(...xs), w = Math.max(...xs) - x0, y0 = Math.min(...ys), h = Math.max(...ys) - y0
  const bottom = box.height - box.heldFoot, most = Math.min((box.width - 2 * GAP) / w, (bottom - 0.5) / h)
  for (let k = 1; k > 0.3; k -= 0.02) {
    const s = most * k
    for (let i = 0; i <= 12; i++) for (let j = 0; j <= 6; j++) {
      const l = { s, x: GAP + ((box.width - 2 * GAP - w * s) * i) / 12 - x0 * s, y: 0.5 + ((bottom - 0.5 - h * s) * j) / 6 - y0 * s }
      if (clear(outline, l, box, ring)) return l
    }
  }
  return null
}

/** Across the hand it is clear of the stick too, so it may be this much smaller than upright. */
const NEARLY = 0.8

/** Held, as it lies on a box: in the middle where the column leaves room for it, else one of the two beside it. */
function heldOn(box: Box): { pose: Pose; laid: Laid } | null {
  const s = heldMiddle(box)
  if (!box.column || box.width / 2 + HALF * s <= box.column.x - GAP) return null
  const across = biggest(ACROSS.outline, box, true), upright = biggest(UPRIGHT.outline, box, false)
  const best = across && (!upright || across.s >= upright.s * NEARLY) ? { pose: ACROSS.pose, laid: across } : upright && { pose: UPRIGHT.pose, laid: upright }
  return best || null
}

/** Played, on a box: whole, in its middle, as large as it goes. */
function openOn(box: Box): Laid {
  const [[x0, y0], , [x1, y1]] = OPEN.outline, r = box.room ?? { x: 0, y: 0, w: box.width, h: box.height }, s = Math.min(r.w / (x1 - x0), r.h / (y1 - y0))
  return { s, x: r.x + r.w / 2 - ((x0 + x1) / 2) * s, y: r.y + r.h / 2 - ((y0 + y1) / 2) * s }
}

/** The tines from left to right as a pose lies on the box. */
function linesOf(p: Pose, l: Laid): TineLine[] {
  const turn = new Euler(p.tilt, p.yaw, p.roll, POSE_ORDER), v = new Vector3()
  const on = (x: number, y: number, z: number): [number, number] => {
    v.set(x, y, z).applyEuler(turn)
    const k = ((H / 2) * l.s) / -(v.z + p.z) / TAN
    return [(v.x + p.x) * k + l.x, l.y - (v.y + p.y) * k]
  }
  return HANG.map((note) => { const t = TINE_ROW[note], [x0, y0] = on(t.x, t.y, t.root), [x1, y1] = on(t.x, tineY(t, 1), t.root + t.len); return { note, sharp: t.sharp, x0, y0, x1, y1 } })
}

/** Played with the thumbs, on a box: the row of points as wide as it is asked to be, in the middle. */
function nearOn(box: Box): Laid {
  const at = linesOf(NEAR, { s: 1, x: 0, y: 0 }), a = at[0].x1, b = at[at.length - 1].x1, { w, foot } = box.near ?? { w: box.width - 32, foot: box.height * 0.1 }
  const s = w / (b - a)
  return { s, x: box.width / 2 - ((a + b) / 2) * s, y: box.height - foot - Math.max(...at.map((t) => t.y1)) * s }
}

/** The last box laid out: a box is looked at every frame, and changes when the phone is turned. */
let known: { box: Box; open: boolean; at: { p: Pose; l: Laid }; near: Laid | null } | null = null
function laid(box: Box, open: boolean, near = 0): { p: Pose; l: Laid } {
  if (known?.box !== box || known.open !== open) known = { box, open, at: layOut(box, open), near: open ? nearOn(box) : null }
  const { at, near: n } = known
  if (!n || near <= 0) return at
  if (near >= 1) return { p: NEAR, l: n }
  // On the way from one to the other.
  const mix = (a: number, b: number): number => a + (b - a) * near, p = { ...NEAR }, l = { ...n }
  for (const k of ['x', 'y', 'z', 'tilt', 'yaw', 'roll'] as const) p[k] = mix(at.p[k], NEAR[k])
  for (const k of ['s', 'x', 'y'] as const) l[k] = mix(at.l[k], n[k])
  return { p, l }
}
function layOut(box: Box, open: boolean): { p: Pose; l: Laid } {
  const held = open ? { pose: OPEN.pose, laid: openOn(box) } : heldOn(box), s = heldMiddle(box)
  return held ? { p: held.pose, l: held.laid } : { p: HELD, l: { s, x: box.width / 2, y: box.height - box.heldFoot - (footOf(HELD) - H / 2) * s } }
}

/** The tines as they are seen on the box while it is played, left to right, px from its top left; `near`, as the thumbs have them. */
export function tineLines(box: Box, near = false): TineLine[] {
  const { p, l } = laid(box, true, near ? 1 : 0)
  return linesOf(p, l)
}

/** Where the model is on this box, in the hand or played (`near` 1 with the thumbs, 0 over the pads), and the camera pointed so the drawing lies where it should. */
export function aimCamera(cam: PerspectiveCamera, box: Box, open: boolean, near = 0): Pose {
  const { p, l } = laid(box, open, near), fullH = H * l.s, fullW = (fullH * box.width) / box.height
  cam.aspect = box.width / box.height
  cam.setViewOffset(fullW, fullH, fullW / 2 - l.x, fullH / 2 - l.y, box.width, box.height)
  // setViewOffset takes the whole drawing's shape for the camera's; the view is the box.
  cam.updateProjectionMatrix()
  return p
}
