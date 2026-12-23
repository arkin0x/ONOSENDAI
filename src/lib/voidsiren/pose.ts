/**
 * pose.ts: where the Voidsiren is in your hand, and where it floats while it is played.
 *
 * | | Where |
 * |---|---|
 * | in your hand | carried by its handle at the bottom right, where every tool is: its face turned to the left, its lower half off the screen |
 * | played | upright, its face to you, whole and as large as the room over the pads (terrain/voidsiren/voidsiren.css) |
 * | played with the thumbs | close up and leaning back, the tines' points toward you and low on the screen, their row as wide as the thumbs can use |
 *
 * It goes from one to the next in one movement. Wherever it is, it turns a little about its own upright, there and back,
 * so its depth is seen (swayAt); a press is looked for where the tines are at that moment.
 */

import { Euler, Quaternion, Vector3, type PerspectiveCamera } from 'three'
import { TINE_ROW, tineY } from './model'
import { HANG } from './notes'
import type { TineLine } from './strum'

/** The lens. */
export const VOIDSIREN_CAMERA = { fov: 50, near: 0.05, far: 40 } as const
const TAN = Math.tan((VOIDSIREN_CAMERA.fov * Math.PI) / 360)

/** How the model is held, FAR off, turned about its middle: about its own upright (yaw), tipped (tilt), rolled, and last of all about the screen's upright (turn). */
export interface Pose { tilt: number; yaw: number; roll: number; turn: number }
const MIDDLE = [0, 0.41, -2.88] as const, FAR = 9
/** Carried: hanging from its handle, its face to the left. */
const HAND: Pose = { tilt: 1.3, yaw: 0, roll: 0.06, turn: -0.62 }
/** Played: upright, leaning back a little and turned a little. */
const OPEN: Pose = { tilt: 1.15, yaw: -0.16, roll: 0.05, turn: 0 }
/** Held up, a lock opened with it: risen a little, leaning back and turned proudly to one side. */
const WON: Pose = { tilt: 1.02, yaw: -0.3, roll: -0.07, turn: 0.3 }
/** How far it rises then, of the room it has, and how much nearer it comes. */
const WON_RISE = 0.03, WON_NEARER = 0.05
/** Played with the thumbs: square on, seen from its player's end. */
const NEAR: Pose = { tilt: 0.5, yaw: 0, roll: 0, turn: 0 }
/** Around it all as it is played, px from the drawing's middle, wherever its turning has it. */
const OUTLINE = { x0: -162, y0: -290, x1: 162, y1: 322 }
/** The middle of its handle, and the point of its longest tine. */
const GRIP = [0, 0.98, -5.74] as const, FOOT = [0, 0.4, 0.12] as const

/** How far it turns each way, radians: in the hand, played, and with the thumbs, where it all but stands still. */
const SWAY = [0.07, 0.105, 0.003] as const
/** How long a turn there and back takes, ms: never in step with the floating (voidsiren.css). */
const SWAY_MS = 7300
/** Where it is in its turning, -1 to 1. */
export const swayAt = (now: number): number => Math.sin((now / SWAY_MS) * Math.PI * 2)

/** The part of the box over the pads, px from its top left. */
export interface Room { x: number; y: number; w: number; h: number }
/**
 * The box it is drawn in, the whole screen, px. `hand`: where its handle is held, and how long it is there. `room`: the
 * room over the pads. `near`: with the thumbs, how wide the row of points is and how far its lowest is over the bottom.
 */
export interface Box { width: number; height: number; hand: { x: number; y: number; long: number }; room: Room; near: { w: number; foot: number } }
/** How far it is on its way: from the hand to upright (`open`), from there to the thumbs (`near`), and from upright to held up (`won`), 0 to 1 each; and where it is in its turning. */
export interface Way { open: number; near: number; sway: number; won?: number }

/** Where the drawing (844 px tall, its middle at 0) lies on the box: its scale, and where its middle is. */
interface Laid { s: number; x: number; y: number }
const HALF = 422

const about = new Vector3(0, 1, 0), spun = new Quaternion(), tipped = new Euler()
/** How the model is turned and where it is, for a pose. */
export function placed(p: Pose, turn = p.turn): { q: Quaternion; at: Vector3 } {
  const q = new Quaternion().setFromEuler(tipped.set(p.tilt, p.yaw, p.roll, 'ZXY')).premultiply(spun.setFromAxisAngle(about, turn))
  const at = new Vector3(...MIDDLE).applyQuaternion(q).negate()
  at.z -= FAR
  return { q, at }
}
/** A point of the model on the box. */
function onBox(p: Pose, l: Laid): (x: number, y: number, z: number) => [number, number] {
  const { q, at } = placed(p), v = new Vector3()
  return (x, y, z) => { v.set(x, y, z).applyQuaternion(q).add(at); const k = (HALF * l.s) / -v.z / TAN; return [v.x * k + l.x, l.y - v.y * k] }
}
const AS_DRAWN: Laid = { s: 1, x: 0, y: 0 }

function handOn({ hand }: Box): Laid {
  const on = onBox(HAND, AS_DRAWN), grip = on(...GRIP), foot = on(...FOOT), s = hand.long / Math.hypot(foot[0] - grip[0], foot[1] - grip[1])
  return { s, x: hand.x - grip[0] * s, y: hand.y - grip[1] * s }
}
function openOn({ room: r }: Box): Laid {
  const { x0, y0, x1, y1 } = OUTLINE, s = Math.min(r.w / (x1 - x0), r.h / (y1 - y0))
  return { s, x: r.x + r.w / 2 - ((x0 + x1) / 2) * s, y: r.y + r.h / 2 - ((y0 + y1) / 2) * s }
}
function linesOf(p: Pose, l: Laid): TineLine[] {
  const on = onBox(p, l)
  return HANG.map((note) => { const t = TINE_ROW[note], [x0, y0] = on(t.x, t.y, t.root), [x1, y1] = on(t.x, tineY(t, 1), t.root + t.len); return { note, sharp: t.sharp, x0, y0, x1, y1 } })
}
function nearOn(box: Box): Laid {
  const at = linesOf(NEAR, AS_DRAWN), a = at[0].x1, b = at[at.length - 1].x1, { w, foot } = box.near, s = w / (b - a)
  return { s, x: box.width / 2 - ((a + b) / 2) * s, y: box.height - foot - Math.max(...at.map((t) => t.y1)) * s }
}

/** The last box laid out: a box is looked at every frame, and changes when the phone is turned. */
let known: { box: Box; at: readonly Laid[] } | null = null
const mix = (a: number, b: number, k: number): number => a + (b - a) * k
function laid(box: Box, { open, near, sway, won = 0 }: Way): { p: Pose; l: Laid } {
  if (known?.box !== box) known = { box, at: [handOn(box), openOn(box), nearOn(box)] }
  const [h, o, n] = known.at, way = (a: number, b: number, c: number): number => mix(a, mix(b, c, near), open), up = won * open
  const turned = (k: keyof Pose): number => mix(way(HAND[k], OPEN[k], NEAR[k]), WON[k], up)
  return {
    p: { tilt: turned('tilt'), yaw: turned('yaw'), roll: turned('roll'), turn: turned('turn') + sway * way(...SWAY) },
    l: { s: way(h.s, o.s, n.s) * (1 + WON_NEARER * up), x: way(h.x, o.x, n.x), y: way(h.y, o.y, n.y) - WON_RISE * box.room.h * up },
  }
}

/** The tines as they are seen on the box this moment, left to right, px from its top left. */
export function tineLines(box: Box, way: Way): TineLine[] {
  const { p, l } = laid(box, way)
  return linesOf(p, l)
}

/** How the model is placed this moment, and the camera pointed so the drawing lies on the box where it should. */
export function aimCamera(cam: PerspectiveCamera, box: Box, way: Way): { q: Quaternion; at: Vector3 } {
  const { p, l } = laid(box, way), fullH = HALF * 2 * l.s, fullW = (fullH * box.width) / box.height
  cam.aspect = box.width / box.height
  cam.setViewOffset(fullW, fullH, fullW / 2 - l.x, fullH / 2 - l.y, box.width, box.height)
  // setViewOffset takes the whole drawing's shape for the camera's; the view is the box.
  cam.updateProjectionMatrix()
  return placed(p)
}
