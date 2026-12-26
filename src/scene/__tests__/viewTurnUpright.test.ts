/**
 * viewTurnUpright.test.ts - what keeps itself upright in the scene comes round with the view, it does not snap
 * (scene/viewTurnUpright.ts). A change of view redraws the world turned at once and the camera is held back by what is
 * left of the turn (scene/mossTurn.ts), so the world comes round smoothly on screen. A model that stands upright in the
 * scene's own space (the spawn marker, the starred chunk's beacon) and a label's drop under its mark (the Black Sun's
 * words, SPAWN POINT) were upright for the new view on that same frame: on screen they turned a quarter turn in place,
 * or swung a quarter round their mark, in one frame (scripts/mossweave-meet-probe.mjs, 2026-12-26: the spawn marker 90
 * degrees in the frame the wall took you; the Black Sun's words 6.42 degrees across the sky).
 *
 * Held by the same turn as the camera, they stand on screen exactly as they will when the turn is over, the whole way
 * round, and before it they stood that way too: nothing moves.
 */
import { beforeEach, describe, expect, it } from 'vitest'
import { Object3D, PerspectiveCamera, Quaternion, Vector3 } from 'three'
import { VIEW_TURN_MS, beginViewTurn, endViewTurn } from '../../lib/materials/mossWalls'
import { turnCamera, unturnCamera } from '../mossTurn'
import { holdUpright, turnedOffset, uprightTurn } from '../viewTurnUpright'

const from = new Quaternion()
const to = new Quaternion().setFromAxisAngle(new Vector3(1, 0, 0), Math.PI / 2)
const pivot = new Vector3(1, 2, 3)
const TIMES = [0, 1, 16, 100, 250, 400, 499]

/** The rig's camera, and the one on screen at `now` (held back by what is left of the turn). */
function cameras(now: number): { rig: Quaternion; screen: Quaternion } {
  const camera = new PerspectiveCamera()
  unturnCamera(camera)
  camera.position.set(1, 3, 3)
  camera.quaternion.setFromAxisAngle(new Vector3(0, 1, 0), 0.3)
  const rig = camera.quaternion.clone()
  turnCamera(camera, pivot, now)
  const screen = camera.quaternion.clone()
  unturnCamera(camera)
  return { rig, screen }
}

describe('what keeps itself upright comes round with the view', () => {
  beforeEach(() => { endViewTurn() })

  it('with no turn on: upright as ever, and an offset as given', () => {
    const o = new Object3D()
    o.quaternion.setFromAxisAngle(new Vector3(0, 0, 1), 1)
    holdUpright(o, 1000)
    expect(o.quaternion.angleTo(new Quaternion())).toBeCloseTo(0, 9)
    expect(turnedOffset([0, -450, 0], 1000, new Vector3()).toArray()).toEqual([0, -450, 0])
  })

  it('all the way round, an upright model stands on screen as it will when the turn is over: it never turns in place', () => {
    beginViewTurn(from, to, 1000)
    for (const t of TIMES) {
      const { rig, screen } = cameras(1000 + t)
      const o = new Object3D()
      holdUpright(o, 1000 + t)
      // As the camera on screen sees it, against as the rig's camera sees a model upright in the view as it now is.
      const seen = screen.clone().invert().multiply(o.quaternion)
      const atRest = rig.clone().invert()
      expect(seen.angleTo(atRest)).toBeCloseTo(0, 6)
    }
  })

  it('on the frame the view turns it is held by the whole turn: a quarter turn, where upright alone would have snapped', () => {
    beginViewTurn(from, to, 1000)
    const o = new Object3D()
    holdUpright(o, 1000)
    expect(o.quaternion.angleTo(new Quaternion())).toBeCloseTo(Math.PI / 2, 6)
    expect(uprightTurn(1000, new Quaternion()).angleTo(new Quaternion().copy(to).invert().multiply(from))).toBeCloseTo(0, 6)
  })

  it('it comes round one way, a little each frame, and is upright again when the turn is over', () => {
    beginViewTurn(from, to, 1000)
    const o = new Object3D()
    let was = Infinity
    for (let t = 0; t <= VIEW_TURN_MS; t += 1000 / 60) {
      holdUpright(o, 1000 + t)
      const left = o.quaternion.angleTo(new Quaternion())
      expect(left).toBeLessThanOrEqual(was + 1e-9)
      // No frame takes more of the quarter turn than the eased turn's steepest: 1.5 times an even share.
      if (was !== Infinity) expect(was - left).toBeLessThan((Math.PI / 2) * 1.5 * (1000 / 60 / VIEW_TURN_MS) + 1e-6)
      was = left
    }
    holdUpright(o, 1000 + VIEW_TURN_MS)
    expect(o.quaternion.angleTo(new Quaternion())).toBe(0)
  })

  it('a drop under a mark (a label\'s offset) stays where it is on screen all the way round', () => {
    beginViewTurn(from, to, 1000)
    for (const t of TIMES) {
      const { rig, screen } = cameras(1000 + t)
      const off = turnedOffset([0, -450, 0], 1000 + t, new Vector3())
      const seen = off.clone().applyQuaternion(screen.clone().invert())
      const atRest = new Vector3(0, -450, 0).applyQuaternion(rig.clone().invert())
      expect(seen.distanceTo(atRest)).toBeLessThan(1e-3)
    }
  })

  it('a turn carried into another (a let-go in the middle of a catch) is held by what is left of both', () => {
    beginViewTurn(from, to, 1000)
    beginViewTurn(to, from, 1100)
    const { rig, screen } = cameras(1100)
    const o = new Object3D()
    holdUpright(o, 1100)
    expect(screen.clone().invert().multiply(o.quaternion).angleTo(rig.clone().invert())).toBeCloseTo(0, 6)
  })
})
