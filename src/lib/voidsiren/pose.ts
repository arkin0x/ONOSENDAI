/**
 * pose.ts: where the Voidsiren is in your hand, held and raised, and where each tine then is on the screen.
 *
 * Each is laid out once, in a drawing 390 wide by 844 tall, and that drawing is scaled to the screen: so a finger's
 * place on a tine is reckoned with the very numbers the picture is drawn with. `up` runs from 0, held, to 1.
 *
 * | | Held | Raised |
 * |---|---|---|
 * | where there is room | in the middle, on the controls' top edge | its yoke ends under the middle of the view, its tines fan out to the thumbs |
 * | a phone on its side | as where there is room | beside the middle, as tall as the screen: the stick's thumb walks, the other plays |
 * | under a thumb's controls | whole, clear of the right thumb's column: across the hand over the stick on a tall phone, else upright beside the column | the same as anywhere: the stick moves over it (voidsiren.css) |
 */

import { Euler, Vector3, type PerspectiveCamera } from 'three'
import { TINE_ROW, tineY } from './model'

/** The lens. */
export const VOIDSIREN_CAMERA = { fov: 50, near: 0.05, far: 40 } as const
const W = 390, H = 844
const TAN = Math.tan((VOIDSIREN_CAMERA.fov * Math.PI) / 360)

/** Where the model is: moved to x, y, z, turned about its own upright (yaw), tipped (tilt), then rolled. */
export interface Pose { x: number; y: number; z: number; tilt: number; yaw: number; roll: number }
/** The order those turns are made in, as three.js names it. */
export const POSE_ORDER = 'ZXY'
const HELD: Pose = { x: 0, y: -1.95, z: -7, tilt: 0.12, yaw: 0, roll: 0 }
const RAISED: Pose = { x: 0, y: -1.15, z: -2.52, tilt: -0.03, yaw: 0, roll: 0 }
/** How tall the raised instrument stands in the drawing, from its longest tine's point to its yoke, px. */
const TALL = 340

/** The model's middle, which the poses beside the controls are turned about, and how far off they are. */
const MIDDLE = [0, 0.41, -2.88] as const, FAR = 9
/** A pose turned about the model's middle, and its outline in the drawing, px from the drawing's middle. */
export interface Aside { pose: Pose; outline: readonly (readonly [number, number])[] }
function aside(tilt: number, yaw: number, roll: number, outline: Aside['outline']): Aside {
  const at = new Vector3(...MIDDLE).applyEuler(new Euler(tilt, yaw, roll, POSE_ORDER)).negate()
  return { pose: { x: at.x, y: at.y, z: at.z - FAR, tilt, yaw, roll }, outline }
}
export const ACROSS = aside(0.35, -0.15, -0.7, [[-229.84, -18.55], [-220.16, -32.24], [26.14, -135.38], [41.36, -134.1], [72.14, -112.73], [173.25, -17.19], [178.48, -4.73], [176.51, 2.51], [1.67, 195.61], [-4.52, 197.86], [-24.19, 193.74], [-163.44, 119.19], [-228.76, -7.06]])
export const UPRIGHT = aside(0.65, -0.1, -0.15, [[-194.45, 135.12], [-54.9, -191.97], [-50.11, -197.2], [-38.33, -201.56], [139.92, -167.53], [151.93, -159.23], [155.06, -152.68], [103.65, 199.26], [100.03, 211.08], [94.43, 218.65], [79.8, 226.59], [-67.88, 256.76], [-92.5, 249.97], [-189.82, 160.61], [-193.99, 151.87]])

const mix = (a: number, b: number, t: number): number => a + (b - a) * t
const between = (a: Pose, b: Pose, t: number): Pose => ({ x: mix(a.x, b.x, t), y: mix(a.y, b.y, t), z: mix(a.z, b.z, t), tilt: mix(a.tilt, b.tilt, t), yaw: mix(a.yaw, b.yaw, t), roll: mix(a.roll, b.roll, t) })

/**
 * The box it is drawn in: its size, and how far over its bottom edge the lowest point stands, held and raised, px.
 * With fingers, also the walk stick's resting ring, and the top left corner of the right thumb's column, which goes on
 * to the box's right and bottom edges. `row`: how far over its bottom edge the bottom row of buttons begins. `over`: how much of the box is over the line just under the cross where it
 * otherwise ends; more than none only on a phone on its side.
 */
export interface Box { width: number; height: number; heldFoot: number; raisedFoot: number; row?: number; over?: number; stick?: { x: number; y: number; r: number } | null; column?: { x: number; y: number } | null }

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

/** Its scale in the middle: as wide as a phone lets it be, and never so tall that it reaches the middle of the view. */
const inMiddle = (box: Box): number => Math.max(0.2, Math.min(box.width / W, (box.height - box.raisedFoot) / TALL))
/** Half the raised instrument's width in the drawing, every 20 px down from the drawing's middle, where its yoke is. */
export const SIDES = [75, 143, 143, 131, 122, 124, 156, 173, 184, 188, 230, 248, 256, 274, 332, 340, 339, 340, 296, 159, 130, 115] as const
/** Half its plain tines' width at their points and a little more, in the drawing, px. */
const FAN = 170
/** How far it keeps from the middle of the view, and from the screen's top and edge, px. */
const MIDDLE_R = 34, EDGE = 8

/** How tall the held instrument stands in the drawing over its foot, px. */
const HELD_TALL = 218
/** Its scale held in the middle: smaller only where the hotbar leaves it less than its own height. */
const heldMiddle = (box: Box): number => Math.min(inMiddle(box), Math.max(0.15, (box.height - box.heldFoot) / HELD_TALL))

/** Raised on a phone on its side: right of the middle of the view, as big as keeps that and every tine clear. */
function beside(box: Box, over: number): Laid {
  const foot = box.height - box.raisedFoot, cross = over - CROSS_UP
  for (let s = (foot - EDGE) / TALL; ; s -= 0.01) {
    const y = foot - (footOf(RAISED) - H / 2) * s
    const x = box.width / 2 + Math.max(...SIDES.map((half, i) => { const top = y + i * 20 * s - cross, off = Math.max(0, top, -top - 20 * s); return off < MIDDLE_R ? half * s + Math.sqrt(MIDDLE_R ** 2 - off ** 2) : 0 }))
    if (s < 0.3 || x + FAN * s <= box.width - EDGE) return { s, x, y }
  }
}

/** Raised: in the middle, on its foot. */
function raisedOn(box: Box): Laid {
  if (box.over) return beside(box, box.over)
  const s = inMiddle(box)
  return { s, x: box.width / 2, y: box.height - box.raisedFoot - (footOf(RAISED) - H / 2) * s }
}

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
  const bottom = box.height - box.heldFoot, most = Math.min((box.width - 2 * GAP) / w, bottom / h)
  for (let k = 1; k > 0.3; k -= 0.02) {
    const s = most * k
    for (let i = 0; i <= 12; i++) for (let j = 0; j <= 6; j++) {
      const l = { s, x: GAP + ((box.width - 2 * GAP - w * s) * i) / 12 - x0 * s, y: ((bottom - h * s) * j) / 6 - y0 * s }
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

/** The yoke's own corners: the highest of it all in every pose. */
const YOKE = [-1, 1].flatMap((side) => [[1.266, 1.008, -5.703], [1.204, 1.048, -5.763], [1.249, 0.933, -5.783], [0.952, 1.083, -5.816], [0.643, 1.152, -5.675], [1.292, 0.96, -5.63], [0.784, 0.802, -5.882], [1.096, 1.078, -5.808], [1.172, 0.266, -4.627]].map(([x, y, z]) => new Vector3(side * x, y, z)))
/** How far the yoke reaches over the drawing's middle, px. */
function topOf(p: Pose): number {
  const turn = new Euler(p.tilt, p.yaw, p.roll, POSE_ORDER), v = new Vector3()
  return Math.max(...YOKE.map((c) => { v.copy(c).applyEuler(turn); return ((v.y + p.y) / -(v.z + p.z) / TAN) * (H / 2) }))
}

/** The last box laid out: a box is looked at every frame, and changes when the phone is turned. */
let known: { box: Box; held: ReturnType<typeof heldOn>; middle: number; raised: Laid } | null = null
function laid(box: Box, up: number): { p: Pose; l: Laid } {
  const over = box.over ?? 0
  if (known?.box !== box) {
    // Held, it lies in the lower part alone, whatever is over it.
    const low = over ? { ...box, height: box.height - over, stick: box.stick && { ...box.stick, y: box.stick.y - over }, column: box.column && { ...box.column, y: box.column.y - over } } : box
    const held = heldOn(low)
    known = { box, held: held && { pose: held.pose, laid: { ...held.laid, y: held.laid.y + over } }, middle: heldMiddle(low), raised: raisedOn(box) }
  }
  const { held, middle, raised } = known
  // On its way beside the middle it goes aside first and grows into its place, so it never passes under the cross.
  const across = over ? 1 - (1 - up) ** 3 : up
  if (held) {
    const p = between(held.pose, RAISED, up), s = mix(held.laid.s, raised.s, up)
    // Turning as it comes nearer its yoke would swing past the box's top halfway: then it is that much lower.
    return { p, l: { s, x: mix(held.laid.x, raised.x, across), y: Math.max(mix(held.laid.y, raised.y, up), up < 1 ? topOf(p) * s : -Infinity) } }
  }
  const p = between(HELD, RAISED, up), s = mix(middle, raised.s, up)
  return { p, l: { s, x: mix(box.width / 2, raised.x, across), y: box.height - mix(box.heldFoot, box.raisedFoot, up) - (footOf(p) - H / 2) * s } }
}

/** Where the model is on this box, and the camera pointed so the drawing lies where it should. */
export function aimCamera(cam: PerspectiveCamera, box: Box, up: number): Pose {
  const { p, l } = laid(box, up), fullH = H * l.s, fullW = (fullH * box.width) / box.height
  cam.aspect = box.width / box.height
  cam.setViewOffset(fullW, fullH, fullW / 2 - l.x, fullH / 2 - l.y, box.width, box.height)
  // setViewOffset takes the whole drawing's shape for the camera's; the view is the box.
  cam.updateProjectionMatrix()
  return p
}

/** One raised tine on the box, px: its middle at the root and at the point, how wide it is at the point. */
export interface TineSpot { index: number; sharp: boolean; rootX: number; rootY: number; tipX: number; tipY: number; w: number }

export function tineSpots(box: Box): TineSpot[] {
  const { p, l } = laid(box, 1)
  const on = (x: number, y: number, z: number): [number, number] => { const [a, b] = inDrawing(p, x, y, z); return [(a - W / 2) * l.s + l.x, (b - H / 2) * l.s + l.y] }
  return TINE_ROW.map((tn, index) => {
    const [rootX, rootY] = on(tn.x, tn.y, tn.root), z = tn.root + tn.len, y = tineY(tn, 1)
    const [tipX, tipY] = on(tn.x, y, z)
    return { index, sharp: tn.sharp, rootX, rootY, tipX, tipY, w: on(tn.x + tn.w / 2, y, z)[0] - on(tn.x - tn.w / 2, y, z)[0] }
  })
}

/** The ✕'s size, and how far from the box's right edge it stands, px: past the yoke's right end, or its left one on a phone on its side. */
const CLOSE = 26
export function closeRight(box: Box): number {
  const { l } = laid(box, 1), yoke = Math.max(SIDES[1], SIDES[2]) * l.s + 12
  return box.over ? box.width - l.x + yoke : Math.max(16, box.width - l.x - Math.max(212, yoke + CLOSE))
}

/** A tine's middle at height `y` of the box: they fan out toward the thumbs. */
export const tineXAt = (t: TineSpot, y: number): number => t.rootX + (t.tipX - t.rootX) * Math.max(-0.1, Math.min(1.1, (y - t.rootY) / (t.tipY - t.rootY)))

/** How far past its point a finger still plays a tine, px. */
const PAST = 40

/**
 * Where the tines take a finger, as a fan's corners on the box, px: a little over their roots and beside them, and
 * `REACH` past their points, but never into the bottom row of buttons, which always takes its own taps.
 */
const REACH = 36
export function reachOf(box: Box, spots: readonly TineSpot[]): [number, number][] {
  const plain = spots.filter((t) => !t.sharp), first = plain[0], last = plain[plain.length - 1], end = box.height - (box.row ?? 0)
  const at = (x: number, y: number): [number, number] => [x, Math.min(y, end)]
  return [at(first.rootX - 16, first.rootY - 14), at(last.rootX + 16, last.rootY - 14), at(last.tipX + 22, last.tipY), ...[...plain].reverse().map((t) => at(t.tipX, t.tipY + REACH)), at(first.tipX - 22, first.tipY)]
}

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
