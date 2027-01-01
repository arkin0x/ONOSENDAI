/**
 * livePlace.ts - where the body a LiveViewer describes stands in the scene:
 * its gibsons and its turn put into render cells and render axes, for the
 * zoom and the view of the moment. Kept out of OtherAvatar so that file
 * carries one short branch.
 *
 * Nothing is made per frame: the bigint arithmetic is done again only when
 * the origin, the avatar's chain position or the zoom has changed.
 */

import { Matrix4, Quaternion, Vector3, type Object3D } from 'three'
import { yawOnly } from '../../lib/avatarEye'
import type { FaceMode } from '../../lib/facing'
import type { Drawn } from '../../lib/live/viewer'
import { facing, frontOf, topOf, type Quat, type Vec3 } from '../../lib/live/turn'
import { CONTINUOUS_SCALE_MIN, alignTo, renderDirection, type Position, type ViewAxes } from '../../lib/space'

/** The key under which `put` keeps the feet of what it placed, render space (Object3D userData). */
export const LIVE_FEET = 'liveFeet'

const basis = new Matrix4()
const right = new Vector3(), top = new Vector3(), back = new Vector3()
const front3: Vec3 = [0, 0, 1], top3: Vec3 = [0, 1, 0]

let seenAxes: ViewAxes | null = null
let dirX: [number, number, number] = [1, 0, 0], dirY: [number, number, number] = [0, 1, 0], dirZ: [number, number, number] = [0, 0, -1]
/** Where each Cyberspace axis points on screen, for this view. */
function lookUp(axes: ViewAxes): void {
  if (axes === seenAxes) return
  seenAxes = axes
  dirX = renderDirection(axes, 'x'); dirY = renderDirection(axes, 'y'); dirZ = renderDirection(axes, 'z')
}

/** A Cyberspace vector in render axes. */
export function toRenderVector(x: number, y: number, z: number, axes: ViewAxes, out: Vector3): Vector3 {
  lookUp(axes)
  return out.set(x * dirX[0] + y * dirY[0] + z * dirZ[0], x * dirX[1] + y * dirY[1] + z * dirZ[1], x * dirX[2] + y * dirY[2] + z * dirZ[2])
}

/**
 * The turn of a live body as an object's own, its front render -Z and its top +Y (lib/facing.ts). `upright` turns only
 * about their own `up` when it is given (Drawn up: a wall's, a well's), its front laid flat across it; else about your
 * view's up.
 */
export function liveTurn(turn: Quat, axes: ViewAxes, face: FaceMode, out: Quaternion, up?: Vec3): Quaternion {
  frontOf(turn, front3); topOf(turn, top3)
  toRenderVector(-front3[0], -front3[1], -front3[2], axes, back)
  if (face === 'upright' && up) {
    toRenderVector(up[0], up[1], up[2], axes, top)
    const n = top.length()
    if (n > 1e-6) {
      top.multiplyScalar(1 / n)
      back.addScaledVector(top, -back.dot(top))
      // Facing straight along their up: no heading to lay flat, so the whole turn as it is.
      if (back.lengthSq() > 1e-8) {
        back.normalize()
        right.crossVectors(top, back)
        return out.setFromRotationMatrix(basis.makeBasis(right, top, back))
      }
      toRenderVector(-front3[0], -front3[1], -front3[2], axes, back)
    }
  }
  toRenderVector(top3[0], top3[1], top3[2], axes, top)
  right.crossVectors(top, back)
  out.setFromRotationMatrix(basis.makeBasis(right, top, back))
  return face === 'upright' && !up ? yawOnly(out, out) : out
}

/** `liveTurn` the other way: how a drawn body is turned, in Cyberspace axes. */
export function turnOfDrawn(q: Quaternion, axes: ViewAxes): Quat {
  lookUp(axes)
  const part = (v: Vector3): Vec3 => [v.x * dirX[0] + v.y * dirX[1] + v.z * dirX[2], v.x * dirY[0] + v.y * dirY[1] + v.z * dirY[2], v.x * dirZ[0] + v.y * dirZ[1] + v.z * dirZ[2]]
  return facing(part(back.set(0, 0, -1).applyQuaternion(q)), part(top.set(0, 1, 0).applyQuaternion(q)), null, [0, 0, 0, 1])
}

/**
 * A body live state draws, put in the scene: `placed` where it stands (LivePlace), `drawn`, the shape inside it,
 * turned by its front and its up (liveTurn), sized and shown or not. What OtherAvatar does for everybody drawn live,
 * and scene/Avatar.tsx for the one you spectate: one way for both. How it fades is the caller's.
 */
export function drawLive(place: LivePlace, placed: Object3D, drawn: Object3D | null, live: Drawn, at: Parameters<LivePlace['put']>[2], face: FaceMode): void {
  place.put(placed, live, at)
  if (!drawn) return
  liveTurn(live.turn, at.axes, face, drawn.quaternion, live.up)
  drawn.scale.setScalar(Math.max(1e-4, live.size))
  drawn.visible = live.size > 0.001 && live.opacity > 0.001
}

/** One avatar's place, remembering what its bigints came to. */
export class LivePlace {
  private origin: Position | null = null
  private position: Position | null = null
  private scaleExp = -1
  private dx = 0
  private dy = 0
  private dz = 0

  /**
   * Put `g` where `live` stands. `center` is where the chain position's cell
   * is drawn (space.ts placeCentre), `lift` what is drawn's own height over
   * its feet, and `drop` how far under the cell's centre the chain rests it
   * (useRestDrop), which counts only as far as the chain is what is drawn.
   */
  put(g: Object3D, live: Drawn, at: { center: readonly [number, number, number]; position: Position; scaleExp: number; axes: ViewAxes; lift: number; drop: number }): void {
    const { center, position, scaleExp, axes } = at
    if (live.origin !== this.origin || position !== this.position || scaleExp !== this.scaleExp) {
      this.origin = live.origin; this.position = position; this.scaleExp = scaleExp
      // The middle of the cell the chain position is drawn in; its own point where places are not snapped to cells.
      const snapped = scaleExp < CONTINUOUS_SCALE_MIN
      const half = snapped ? 2 ** scaleExp / 2 : 0
      const cell = (v: bigint): bigint => (snapped ? alignTo(v, scaleExp) : v)
      this.dx = Number(live.origin.x - cell(position.x)) - half
      this.dy = Number(live.origin.y - cell(position.y)) - half
      this.dz = Number(live.origin.z - cell(position.z)) - half
    }
    const step = 2 ** scaleExp
    const rest = scaleExp === 0 ? (0.5 - at.drop) * (1 - live.live) : 0
    // Lifted onto its feet along their own up, as your own avatar is along your gravity (scene/Avatar.tsx): out from a
    // Mossweave wall or a ceiling, off a gravity well's curve, never into what they stand on.
    const [ux, uy, uz] = live.up, lift = at.lift
    toRenderVector((live.x + this.dx) / step + ux * lift, (live.y + this.dy) / step + uy * lift + rest, (live.z + this.dz) / step + uz * lift, axes, top)
    g.position.set(center[0] + top.x, center[1] + top.y, center[2] + top.z)
    // Their feet, without the lift: where a ground vehicle's wheels stand (LiveScene.tsx Carried).
    toRenderVector(ux * lift, uy * lift, uz * lift, axes, top)
    const feet = (g.userData[LIVE_FEET] ??= new Vector3()) as Vector3
    feet.copy(g.position).sub(top)
  }
}
