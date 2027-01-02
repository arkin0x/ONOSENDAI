/**
 * walkEyeRig.ts - the WALK camera's eye, for the rig (Scene.tsx Rig).
 *
 * Each frame of WALK, and of the glide into and out of it, the rig asks where
 * the camera sits relative to the walker's point: the avatar's eye
 * (lib/avatarEye.ts walkEyeLocal), turned with the body about up only,
 * lowered by a stair's trail (lib/walkEye.ts walkRise), and placed where it
 * never looks from the far side of a wall or a ceiling, kept out of the near
 * plane's room of every face it can be moved off (store/walkWalls.ts
 * eyePlace), the builds on gravity wells' curved surfaces too (`?wellbuild=1`,
 * store/wellBuilds.ts wellBuildsOpen; wellEye here). The answer is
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
import { useWellBuilds, wellBuildsNear, wellBuildsOpen } from '../store/wellBuilds'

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
  rise?: { offset: number; axis: AxisDirection['axis']; dir: 1 | -1; lean?: readonly number[] }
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
      const l = f.rise.lean
      if (l) {
        // On a gravity well's surface: along the step's own up (cyberspace axes), as the picture is drawn after the turn.
        const x = renderDirection(f.axes, 'x'), y = renderDirection(f.axes, 'y'), z = renderDirection(f.axes, 'z')
        this.lower.set(l[0] * x[0] + l[1] * y[0] + l[2] * z[0], l[0] * x[1] + l[1] * y[1] + l[2] * z[1], l[0] * x[2] + l[1] * y[2] + l[2] * z[2])
      } else {
        const r = renderDirection(f.axes, f.rise.axis)
        this.lower.set(r[0] * f.rise.dir, r[1] * f.rise.dir, r[2] * f.rise.dir)
      }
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
    const key = `${cell}|${f.scaleExp}|${f.up.axis}${f.up.dir}|${f.stand ?? ''}|${lead.map(q).join(',')}|${off.map(q).join(',')}|${useWellBuilds.getState().version}`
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
    // The builds on gravity wells' surfaces, as the blocks: the eye reached from the walker held short of them, and off
    // any face nearer than the room (scene/walkEyeRig.ts wellEye).
    if (wellBuildsNear(c, f.plane, [lead[0] + 0.5, lead[1] + 0.5, lead[2] + 0.5], 4)) {
      const upW = lean ?? [f.up.axis === 'x' ? f.up.dir : 0, f.up.axis === 'y' ? f.up.dir : 0, f.up.axis === 'z' ? f.up.dir : 0]
      wellEye(c, f.plane, lead, p, EYE_ROOM * g, upW, csDirection(f.axes, [f.forward.x, f.forward.y, f.forward.z]))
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

/** How far over the feet the eye is reached from (wellEye), gibsons: clear of the top a walker stands on, far under any eye. */
const FOOT_LIFT = 0.01
/** The other height it is reached from, a quarter of the body up (wellEye): the higher of the two eyes is taken. */
const QUARTER_LIFT = 0.25

/** Ways round the eye a face is looked for in (wellEye): eight across the walker's up (level and on a slant up and down), and up and down along it. */
const AROUND = 8

/**
 * The WALK eye and the builds on gravity wells' surfaces (owner, 2026-12-29: "I can push into a wall and my camera sees
 * through the blocks. We need to fix that so it behaves like the chunks"), as eyePlace treats a block's faces: `eye`
 * (gibsons from the walker, who is `lead` from the middle of `cursor`'s gibson; changed in place) is reached from the
 * walker straight, held `margin` short of the first build; then, while a build's face is nearer it than `margin`, moved
 * straight off it on a clear line. `up` is the walker's up, `forward` where it looks (cyberspace axes). A look only.
 */
export function wellEye(cursor: Position, plane: number, lead: readonly number[], eye: number[], margin: number, up: readonly number[], forward: readonly number[]): void {
  // The field's frame round the cursor: a gibson d spans d to d + 1, so its middle is 0.5.
  const at = (q: readonly number[]): number[] => [lead[0] + q[0] + 0.5, lead[1] + q[1] + 0.5, lead[2] + q[2] + 0.5]
  const ul = Math.hypot(up[0], up[1], up[2]) || 1
  const u = [up[0] / ul, up[1] / ul, up[2] / ul]
  // How far from `q` along the unit way `w` the eye may go, up to `length`, held `margin` short of the first build.
  const along = (q: readonly number[], w: readonly number[], length: number): number => {
    const span = length + margin
    const share = wellBuildsOpen(cursor, plane, at(q), [w[0] * span, w[1] * span, w[2] * span])
    return share >= 1 ? length : Math.min(length, Math.max(0, share * span - margin))
  }
  // Reached from a hair over the feet, along up: feet standing on a build's top are on its outer sphere, which the ray
  // walk counts as inside that build, and the eye was then held at the feet, down in the step (owner, 2027-01-01: "the
  // camera clips into the block face").
  // Or from a quarter of the body up, whichever reaches higher: a shard's flat base is a plane on the curve, and at its
  // edge the feet can be under its lip, where the reach from the feet meets the base at once (2027-01-01).
  const reach = (lift: number): number[] => {
    const e = [eye[0], eye[1], eye[2]]
    reachFrom(lift, e)
    return e
  }
  const low = reach(FOOT_LIFT)
  const high = reach(QUARTER_LIFT)
  const upOf = (e: readonly number[]): number => e[0] * u[0] + e[1] * u[1] + e[2] * u[2]
  const best0 = upOf(high) > upOf(low) + 1e-9 ? high : low
  eye[0] = best0[0]; eye[1] = best0[1]; eye[2] = best0[2]
  function reachFrom(lift: number, eye: number[]): void {
    const foot = [u[0] * lift, u[1] * lift, u[2] * lift]
    const rel = [eye[0] - foot[0], eye[1] - foot[1], eye[2] - foot[2]]
    const len = Math.hypot(rel[0], rel[1], rel[2])
    if (len > 1e-9) {
      const s = along(foot, [rel[0] / len, rel[1] / len, rel[2] / len], len) / len
      if (s < 1) {
        const straight = [foot[0] + rel[0] * s, foot[1] + rel[1] * s, foot[2] + rel[2] * s]
        // Up, then over, as eyePlace reaches a head over the feet: straight up to its height, then level out to it; which
        // ever keeps the eye higher.
        const ev = rel[0] * u[0] + rel[1] * u[1] + rel[2] * u[2]
        const flat = [rel[0] - u[0] * ev, rel[1] - u[1] * ev, rel[2] - u[2] * ev]
        const fl = Math.hypot(flat[0], flat[1], flat[2])
        let best = straight
        if (ev > 0 && fl <= ev) {
          const rv = along(foot, u, ev)
          if (rv > s * ev + 1e-9) {
            const top = [foot[0] + u[0] * rv, foot[1] + u[1] * rv, foot[2] + u[2] * rv]
            const rl = fl > 0 ? along(top, [flat[0] / fl, flat[1] / fl, flat[2] / fl], fl) : 0
            best = fl > 0 ? [top[0] + (flat[0] / fl) * rl, top[1] + (flat[1] / fl) * rl, top[2] + (flat[2] / fl) * rl] : top
          }
        }
        eye[0] = best[0]; eye[1] = best[1]; eye[2] = best[2]
      }
    }
  }
  // Two ways across up: where it looks, laid flat, and square to that.
  const fu = forward[0] * u[0] + forward[1] * u[1] + forward[2] * u[2]
  let a = [forward[0] - u[0] * fu, forward[1] - u[1] * fu, forward[2] - u[2] * fu]
  let al = Math.hypot(a[0], a[1], a[2])
  if (al < 1e-6) { a = Math.abs(u[0]) < 0.9 ? [1, 0, 0] : [0, 1, 0]; const d = a[0] * u[0] + a[1] * u[1] + a[2] * u[2]; a = [a[0] - u[0] * d, a[1] - u[1] * d, a[2] - u[2] * d]; al = Math.hypot(a[0], a[1], a[2]) }
  a = [a[0] / al, a[1] / al, a[2] / al]
  const b = [u[1] * a[2] - u[2] * a[1], u[2] * a[0] - u[0] * a[2], u[0] * a[1] - u[1] * a[0]]
  const ways: number[][] = []
  // Level, and half way up and down: a stair's nosing under and ahead of the eye is nearest on a slant (2027-01-01).
  const H = Math.SQRT1_2
  for (let n = 0; n < AROUND; n++) {
    const t = (2 * Math.PI * n) / AROUND
    const w = [a[0] * Math.cos(t) + b[0] * Math.sin(t), a[1] * Math.cos(t) + b[1] * Math.sin(t), a[2] * Math.cos(t) + b[2] * Math.sin(t)]
    ways.push(w)
    for (const e of [H, -H]) ways.push([w[0] * H + u[0] * e, w[1] * H + u[1] * e, w[2] * H + u[2] * e])
  }
  ways.push(u, [-u[0], -u[1], -u[2]])
  for (let step = 0; step < 4; step++) {
    let dist = margin
    let from: number[] | null = null
    const here = at(eye)
    for (const w of ways) {
      const d = wellBuildsOpen(cursor, plane, here, [w[0] * margin, w[1] * margin, w[2] * margin]) * margin
      if (d < dist) { dist = d; from = w }
    }
    // Clear, or inside a build with no way off it to tell.
    if (from === null || !(dist > 1e-9)) break
    const by = margin - dist + margin / 64
    const move = [-from[0] * by, -from[1] * by, -from[2] * by]
    // Never down past the feet: under a shard's lip the nearest face is over the eye, and off it is into the ground.
    if ((eye[0] + move[0]) * u[0] + (eye[1] + move[1]) * u[1] + (eye[2] + move[2]) * u[2] < FOOT_LIFT) break
    if (wellBuildsOpen(cursor, plane, here, move) < 1) break
    eye[0] += move[0]; eye[1] += move[1]; eye[2] += move[2]
  }
}
