/**
 * mossTurnEye.test.ts - the eye does not jump through the world on the frame a Mossweave face takes you
 * (scene/mossTurn.ts turnCamera). The owner, 2026-12-26: "walking face first into a mossweave isn't smooth. i feel like
 * the camera freaks out because of the collision".
 *
 * The turn of the view was eased (the camera held back about the walker's point), but the walker's point itself goes
 * from the floor under you to the wall's face in that one frame, half a block up and half a block toward the wall, and
 * the eye with it: 0.7 of a block in a frame where a walk is 0.1 (scripts/mossweave-meet-probe.mjs, 2026-12-26, in
 * 2.45.0). The eye is now held where it was drawn the frame before, too, and let come to its new place with the turn.
 *
 * The rig's camera is given in the space of the view as it is on that frame; the frame before, it was in the old
 * view's. A place r under the old view is (new^-1 * old) r under the new one.
 */
import { beforeEach, describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { PerspectiveCamera, Quaternion, Vector3 } from 'three'
import { VIEW_TURN_MS, beginViewTurn, endViewTurn } from '../../lib/materials/mossWalls'
import { forgetEye, noteEyeShift, shiftWithScene, turnCamera, unturnCamera } from '../mossTurn'

const FRAME = 1000 / 60
const oldView = new Quaternion()
const newView = new Quaternion().setFromAxisAngle(new Vector3(1, 0, 0), Math.PI / 2)
/** A place under the old view, as it is under the new one. */
const carried = (v: Vector3): Vector3 => v.clone().applyQuaternion(newView.clone().invert().multiply(oldView))

describe('the eye on the frame a wall takes you', () => {
  let camera: PerspectiveCamera
  beforeEach(() => {
    endViewTurn()
    forgetEye()
    camera = new PerspectiveCamera()
    unturnCamera(camera)
  })

  /** One frame of the rig: its own camera at `eye` about `pivot`, then the hold. Returns where the camera is on screen. */
  const frame = (eye: Vector3, pivot: Vector3, now: number, view: Quaternion): Vector3 => {
    unturnCamera(camera)
    camera.position.copy(eye)
    turnCamera(camera, pivot, now, view)
    return camera.position.clone()
  }

  it('with no turn on, the camera is the rig\'s, frame after frame', () => {
    expect(frame(new Vector3(0, 0.875, 0), new Vector3(), 1000, oldView).toArray()).toEqual([0, 0.875, 0])
    expect(frame(new Vector3(0.1, 0.875, 0), new Vector3(0.1, 0, 0), 1016, oldView).toArray()).toEqual([0.1, 0.875, 0])
  })

  it('on the frame the view turns, the eye stands where it was drawn the frame before, though the walker\'s point has gone to the wall', () => {
    const was = frame(new Vector3(0, 0.875, 0), new Vector3(0, 0, 0), 1000, oldView)
    beginViewTurn(oldView, newView, 1000 + FRAME)
    // The new stance: the point half a block up and half toward the wall (in the old view's terms), the eye out from the wall.
    const pivot = carried(new Vector3(0, 0.5, 0.5))
    const eye = pivot.clone().add(new Vector3(0, 0.875, 0))
    const on = frame(eye, pivot, 1000 + FRAME, newView)
    expect(on.distanceTo(carried(was))).toBeLessThan(1e-6)
  })

  it('it comes to its new place with the turn: one way, never more than a walk\'s worth in a frame, there when the turn is over', () => {
    let was = frame(new Vector3(0, 0.875, 0), new Vector3(0, 0, 0), 1000, oldView)
    beginViewTurn(oldView, newView, 1000 + FRAME)
    const pivot = carried(new Vector3(0, 0.5, 0.5))
    const eye = pivot.clone().add(new Vector3(0, 0.875, 0))
    was = carried(was)
    let most = 0
    for (let now = 1000 + FRAME; now < 1000 + FRAME + VIEW_TURN_MS + 3 * FRAME; now += FRAME) {
      const on = frame(eye, pivot, now, newView)
      most = Math.max(most, on.distanceTo(was))
      was = on
    }
    // The whole way is about 1.4 blocks (the half and half of the point, and the eye coming round a quarter turn about it).
    expect(most).toBeLessThan(0.12)
    expect(was.distanceTo(eye)).toBeLessThan(1e-9)
  })

  it('the new stance takes two frames to come (the eye at the feet for one, then the point on the face): no jump in either', () => {
    // As the frames were read in 2.45.0: on the frame the wall takes you the walker is still drawn on the floor and
    // the eye waits at its feet; the frame after, the point is on the face and the eye is back at its height.
    const was = carried(frame(new Vector3(0, 0.875, 0), new Vector3(0, 0, 0), 1000, oldView))
    beginViewTurn(oldView, newView, 1000 + FRAME)
    const floor = carried(new Vector3(0, 0, 0))
    const first = frame(floor.clone(), floor, 1000 + FRAME, newView)
    expect(first.distanceTo(was)).toBeLessThan(1e-6)
    const pivot = carried(new Vector3(0, 0.5, 0.5))
    const eye = pivot.clone().add(new Vector3(0, 0.875, 0))
    const second = frame(eye, pivot, 1000 + 2 * FRAME, newView)
    expect(second.distanceTo(first)).toBeLessThan(1e-6)
    // And from there it comes to its place: never more than a walk's worth in a frame.
    let prev = second, most = 0
    for (let i = 3; i < 40; i++) { const on = frame(eye, pivot, 1000 + i * FRAME, newView); most = Math.max(most, on.distanceTo(prev)); prev = on }
    expect(most).toBeLessThan(0.12)
    expect(prev.distanceTo(eye)).toBeLessThan(1e-9)
  })

  it('the eye goes on at the walk\'s pace through those frames: it is held to where it was and a frame\'s walk on', () => {
    const was = carried(frame(new Vector3(0, 0.875, 0), new Vector3(0, 0, 0), 1000, oldView))
    beginViewTurn(oldView, newView, 1000 + FRAME)
    const walked = new Vector3(0, 0, -0.1)
    const pivot = carried(new Vector3(0, 0.5, 0.5))
    const eye = pivot.clone().add(new Vector3(0, 0.875, 0))
    unturnCamera(camera); camera.position.copy(eye); turnCamera(camera, pivot, 1000 + FRAME, newView, walked)
    const first = camera.position.clone()
    expect(first.distanceTo(was.clone().add(walked))).toBeLessThan(1e-6)
    unturnCamera(camera); camera.position.copy(eye).add(walked); turnCamera(camera, pivot.clone().add(walked), 1000 + 2 * FRAME, newView, walked)
    expect(camera.position.distanceTo(first.clone().add(walked))).toBeLessThan(1e-6)
  })

  it('the frame the scene is drawn from a new origin, the eye before is carried with it', () => {
    const was = frame(new Vector3(0, 0.875, 0), new Vector3(0, 0, 0), 1000, oldView)
    beginViewTurn(oldView, newView, 1000 + FRAME)
    noteEyeShift(0, 0, -1)
    const pivot = carried(new Vector3(0, 0.5, 0.5)).add(new Vector3(0, 0, -1))
    const on = frame(pivot.clone().add(new Vector3(0, 0.875, 0)), pivot, 1000 + FRAME, newView)
    expect(on.distanceTo(carried(was).add(new Vector3(0, 0, -1)))).toBeLessThan(1e-6)
  })

  it('as the rig moves with the scene (shiftWithScene): its camera and the walker\'s point go by the shift, and the eye before with them', () => {
    const was = frame(new Vector3(0, 0.875, 0), new Vector3(0, 0, 0), 1000, oldView)
    beginViewTurn(oldView, newView, 1000 + FRAME)
    // The rig's frame: the scene's middle moves a cell, then the walker's point is found and the hold applied.
    unturnCamera(camera)
    const point = new Vector3(0, 0.5, 0.5)
    camera.position.set(0, 1.375, 0.5)
    shiftWithScene(camera, point, -1, 0, 0)
    expect(camera.position.toArray()).toEqual([-1, 1.375, 0.5])
    expect(point.toArray()).toEqual([-1, 0.5, 0.5])
    const pivot = carried(new Vector3(0, 0.5, 0.5)).add(new Vector3(-1, 0, 0))
    const on = frame(pivot.clone().add(new Vector3(0, 0.875, 0)), pivot, 1000 + FRAME, newView)
    // Where it was, a cell back with everything else: not left a cell from where it had been in the world.
    expect(on.distanceTo(carried(was).add(new Vector3(-1, 0, 0)))).toBeLessThan(1e-6)
  })

  it('a cut (the eye a long way from where it was) is not glided: the turn alone', () => {
    frame(new Vector3(0, 0.875, 0), new Vector3(0, 0, 0), 1000, oldView)
    beginViewTurn(oldView, newView, 1000 + FRAME)
    const pivot = carried(new Vector3(0, 40, 0.5))
    const eye = pivot.clone().add(new Vector3(0, 0.875, 0))
    const on = frame(eye, pivot, 1000 + FRAME, newView)
    // Held back about the point by the turn only: 0.875 from it still.
    expect(on.distanceTo(pivot)).toBeCloseTo(0.875, 6)
  })

  it('before the next frame the rig has its own camera back, exactly', () => {
    frame(new Vector3(0, 0.875, 0), new Vector3(0, 0, 0), 1000, oldView)
    beginViewTurn(oldView, newView, 1000 + FRAME)
    const pivot = carried(new Vector3(0, 0.5, 0.5))
    const eye = pivot.clone().add(new Vector3(0, 0.875, 0))
    frame(eye, pivot, 1000 + FRAME, newView)
    unturnCamera(camera)
    expect(camera.position.toArray()).toEqual(eye.toArray())
  })

  it('a turn carried into another (a let-go in the middle of a catch): the eye stands where it was drawn, held and all', () => {
    frame(new Vector3(0, 0.875, 0), new Vector3(0, 0, 0), 1000, oldView)
    beginViewTurn(oldView, newView, 1000 + FRAME)
    const pivot = carried(new Vector3(0, 0.5, 0.5))
    const eye = pivot.clone().add(new Vector3(0, 0.875, 0))
    let on = frame(eye, pivot, 1000 + FRAME, newView)
    for (let i = 2; i < 8; i++) on = frame(eye, pivot, 1000 + i * FRAME, newView)
    // Let go: the view goes back, the point back to the floor.
    beginViewTurn(newView, oldView, 1000 + 8 * FRAME)
    const back = frame(new Vector3(0, 0.875, 0), new Vector3(0, 0, 0), 1000 + 8 * FRAME, oldView)
    const wasUnderOld = on.clone().applyQuaternion(oldView.clone().invert().multiply(newView))
    expect(back.distanceTo(wasUnderOld)).toBeLessThan(1e-6)
  })
})

describe("the scene's own shift under the eye", () => {
  // The rig in a test root cannot show this: with no walk under it the rig frames the camera anew on a change of
  // view, which the eye's hold takes for a cut and lets go of, so the shift is never reached with a hold on. What
  // shiftWithScene does is tested above; that the rig is what calls it, with the camera, the walker's point and the
  // whole shift, is read off the rig's own lines, as TerrainNebula's inside rule is (terrainNebula.test.ts).
  it('is given to the eye by the rig: the camera, the walker\'s point and the shift, in one call', () => {
    const src = readFileSync(fileURLToPath(new URL('../Scene.tsx', import.meta.url)), 'utf8')
    expect(src).toContain('shiftWithScene(c.object, smooth.current, shift[0], shift[1], shift[2])')
    // And nowhere does the rig move the camera by the shift itself, past the eye's hold.
    expect(src).not.toMatch(/c\.object\.position\.(x|y|z) \+= shift\[/)
    expect(src).not.toContain('c.object.position.add(shift')
  })
})
