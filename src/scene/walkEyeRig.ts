/**
 * walkEyeRig.ts - the WALK camera's eye, for the rig (Scene.tsx Rig).
 *
 * Each frame of WALK, and of the glide into and out of it, the rig asks where
 * the camera sits relative to the walker's point: the avatar's eye
 * (lib/avatarEye.ts walkEyeLocal), turned with the body about up only,
 * lowered by a stair's trail (lib/walkEye.ts walkRise), and placed where it
 * never looks from the far side of a wall or a ceiling, kept out of the near
 * plane's room of every face it can be moved off (store/walkWalls.ts
 * eyePlace). The answer is
 * in render cells, ready to add to the orbit's target.
 *
 * The walls are asked from where the camera's line really starts, the eased
 * walker point the rig draws, measured from the centre of the walker's own
 * gibson (`lead`), so a step out from under a low ceiling keeps the eye under
 * it until the walker is out. The question is asked again when that point
 * moves by more than a sliver of the near plane's room, when the eye turns,
 * or when the walls are listed again: at most every ITEMS_MS, at once on a new
 * gibson, and on every frame while a shard in reach is still being built.
 */

import { Quaternion, Vector3 } from 'three'
import type { ShardModel } from 'sno-core/shards'
import { walkEyeLocal, yawFromForward } from '../lib/avatarEye'
import { spectatorScale } from '../lib/avatar'
import { csDirection } from '../lib/pose'
import { walkEyeLead } from '../lib/walkEye'
import { renderDirection, type AxisDirection, type Position, type ViewAxes } from '../lib/space'
import { bodyWalls, eyePlace, wallItemsAt, type WallItem } from '../store/walkWalls'
import { CAMERA_NEAR } from './camera'

/**
 * How far from any face the eye keeps, in cells: three near planes. The near
 * plane's corners reach a little past CAMERA_NEAR on a phone's frustum, and a
 * face nearer than that is cut away, showing what is behind it.
 */
export const EYE_ROOM = 3 * CAMERA_NEAR

/** How long the walls a walker meets are kept before they are listed again, in milliseconds. */
const ITEMS_MS = 300

/** How finely the question's key tells one walker point or eye from another, as a share of EYE_ROOM. */
const KEY_STEP = 1 / 16

/** What one frame needs to know. */
export interface EyeFrame {
  /** The avatar worn, or null for the icosahedron. */
  shard: ShardModel | null
  scaleExp: number
  axes: ViewAxes
  plane: number
  /** The gibson the walk is heading to (the cursor). */
  cursor: Position
  /** The eased walker point less the centre of `cursor`'s gibson as drawn, render cells: a step under way, a fall between gibsons. */
  lead: readonly [number, number, number]
  /** Where the camera looks, render space: the body takes its heading. */
  forward: { x: number; y: number; z: number }
  /** Up for the walker, against gravity: a face it stands in holds an eye below it. */
  up: AxisDirection
  /**
   * The turn gravity wells give the picture at the end of the frame (wellRoll.ts wellTurn), or none: the walls and a
   * stair's trail are asked of the eye as it is drawn then, and the answer given back as it is before the turn. On the
   * underside of a ball the eye was asked about on the wrong side of the ground, and drawn under it.
   */
  turn?: Quaternion | null
  /** Whether to ask the walls: in WALK. Gliding out, the last answer stands. */
  walls: boolean
  /** Fluid WALK, and the step WALK at a gibson's zoom: the walker is drawn standing on the surface, between gibsons (store/walkFluid.ts groundFluid, stepFloor), and reached the way it stands there (eyeReach `stand`): the most the ground climbs, in gibsons. */
  stand?: number
  /**
   * Fluid WALK up a stair (lib/walkEye.ts walkRise): the camera trails the
   * feet up by `offset` gibsons (negative) along cyberspace `axis` and `dir`,
   * never nearer their height than EYE_ROOM. Part of the eye, so the walls
   * are asked of the camera where it really is: a trail below the next
   * step's top is kept out of that step.
   */
  rise?: { offset: number; axis: AxisDirection['axis']; dir: 1 | -1 }
  now: number
}

export class WalkEyeRig {
  /** The body's turn: the heading, kept when looking straight up or down. */
  readonly body = new Quaternion()
  private items: readonly WallItem[] = []
  private itemsKey = ''
  private itemsAt = -Infinity
  private askKey = ''
  /** What the walls do to the eye, render cells: where eyePlace put it less where it was asked about. Zero in the open. */
  private readonly fix = new Vector3()
  private readonly lower = new Vector3()
  private readonly back = new Quaternion()
  /** The last answer's gibson and eye (cyberspace gibsons), or null before one this WALK: a shard still being built keeps the answer only for about the same eye. */
  private answered: { cell: string; off: [number, number, number] } | null = null
  private pending = { pending: false }
  private place: [number, number, number] = [0, 0, 0]

  /** The eye's offset from the walker's point this frame, render cells, into `out`; the body's heading is updated too. */
  offset(f: EyeFrame, out: Vector3): Vector3 {
    yawFromForward(f.forward, this.body)
    const e = walkEyeLocal(f.shard, f.scaleExp, spectatorScale(f.scaleExp))
    out.set(e[0], e[1], e[2])
    if (out.lengthSq() === 0) { this.lead(f, out); return out }
    out.applyQuaternion(this.body)
    // Where the eye leads the walker, for fluid WALK's walls (lib/walkEye.ts walkEyeLead): before the stair's trail and the walls move it.
    this.lead(f, out)
    if (f.turn) out.applyQuaternion(f.turn)
    // A stair's trail (walkRise): down along its up, never nearer the feet's height than EYE_ROOM.
    if (f.rise && f.rise.offset < 0) {
      const r = renderDirection(f.axes, f.rise.axis)
      this.lower.set(r[0] * f.rise.dir, r[1] * f.rise.dir, r[2] * f.rise.dir)
      const above = out.dot(this.lower)
      out.addScaledVector(this.lower, Math.max(f.rise.offset / 2 ** f.scaleExp, -Math.max(0, above - EYE_ROOM)))
    }
    if (f.walls) this.ask(f, out)
    out.add(this.fix)
    return f.turn ? out.applyQuaternion(this.back.copy(f.turn).invert()) : out
  }

  /** The eye's offset `eye` (render cells, turned with the body) as walkEyeLead: cyberspace gibsons, valid only while walking. */
  private lead(f: EyeFrame, eye: Vector3): void {
    walkEyeLead.valid = f.walls
    if (!f.walls) return
    const g = 2 ** f.scaleExp
    const c = csDirection(f.axes, [eye.x, eye.y, eye.z])
    walkEyeLead.x = c[0] * g + 0
    walkEyeLead.y = c[1] * g + 0
    walkEyeLead.z = c[2] * g + 0
  }

  /** Forget the walls and the answer: a new WALK starts afresh. */
  reset(): void {
    walkEyeLead.valid = false
    this.items = []
    this.itemsKey = ''
    this.itemsAt = -Infinity
    this.askKey = ''
    this.fix.set(0, 0, 0)
    this.answered = null
  }

  private ask(f: EyeFrame, eye: Vector3): void {
    const g = 2 ** f.scaleExp
    const c = f.cursor
    const cell = `${f.plane}|${c.x},${c.y},${c.z}`
    if (cell !== this.itemsKey || f.now - this.itemsAt > ITEMS_MS) {
      // The eye is the body's: a wall that holds only the feet (STAY IN THIS CHUNK's) never moves it.
      this.items = bodyWalls(wallItemsAt(f.plane, c))
      this.itemsKey = cell
      this.itemsAt = f.now
      this.askKey = ''
    }
    // Render cells to cyberspace gibsons: the view's axes, the zoom.
    const lead = csDirection(f.axes, [f.lead[0], f.lead[1], f.lead[2]]).map((v) => v * g) as [number, number, number]
    const off = csDirection(f.axes, [eye.x, eye.y, eye.z]).map((v) => v * g) as [number, number, number]
    // The walker's own up where gravity wells turned it.
    const lean = f.turn ? csDirection(f.axes, this.lower.set(0, 1, 0).applyQuaternion(f.turn).toArray()) : null
    const step = EYE_ROOM * g * KEY_STEP
    const q = (v: number): number => Math.round(v / step)
    const key = `${cell}|${f.scaleExp}|${f.up.axis}${f.up.dir}|${f.stand ?? ''}|${lead.map(q).join(',')}|${off.map(q).join(',')}`
    if (key === this.askKey) return
    const p = eyePlace(c, lead, off, EYE_ROOM * g, this.items, f.up, this.pending, f.stand ?? false, this.place, lean)
    // A shard still being built is asked about again next frame; until then
    // the last answer stands while the eye is about where it was asked (the
    // same gibson, within EYE_ROOM): the camera is not dropped to the
    // walker's feet for the frame it takes. Otherwise, or with no answer yet
    // this WALK, the eye waits at the walker, as it always did.
    if (this.pending.pending) {
      this.askKey = ''
      const a = this.answered
      const same = a !== null && a.cell === cell && Math.hypot(off[0] - a.off[0], off[1] - a.off[1], off[2] - a.off[2]) <= EYE_ROOM * g
      if (!same) this.fix.copy(eye).negate()
      return
    }
    this.askKey = key
    this.answered = { cell, off }
    // Back into render cells: each render axis carries one cyberspace axis, with a sign.
    const back = (a: { axis: 'x' | 'y' | 'z'; dir: 1 | -1 }): number => {
      const i = a.axis === 'x' ? 0 : a.axis === 'y' ? 1 : 2
      return ((p[i] - off[i]) * a.dir) / g
    }
    this.fix.set(back(f.axes.right), back(f.axes.up), back(f.axes.out))
  }
}
