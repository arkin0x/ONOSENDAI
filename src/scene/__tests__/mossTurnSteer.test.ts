/**
 * mossTurnSteer.test.ts - which camera the walk goes by while the view comes round onto a Mossweave face
 * (scene/mossTurn.ts steerCamera). The owner, 2026-12-26: "walking into a mossweave jumps and jitters 5 or 6 times
 * rapidly until it finally accepts you for the turn": the walk was steered by the camera on screen, which is held back
 * by the turn and still looks into the wall.
 */
import { beforeEach, describe, expect, it } from 'vitest'
import { PerspectiveCamera, Quaternion, Vector3 } from 'three'
import { VIEW_TURN_MS, beginViewTurn, endViewTurn } from '../../lib/materials/mossWalls'
import { steerCamera, turnCamera, unturnCamera } from '../mossTurn'

const from = new Quaternion()
const to = new Quaternion().setFromAxisAngle(new Vector3(1, 0, 0), Math.PI / 2)
const pivot = new Vector3(1, 2, 3)

describe('the camera the walk goes by while the view comes round', () => {
  let camera: PerspectiveCamera
  beforeEach(() => {
    endViewTurn()
    camera = new PerspectiveCamera()
    unturnCamera(camera)
    camera.position.set(1, 3, 3)
    camera.quaternion.setFromAxisAngle(new Vector3(0, 1, 0), 0.3)
  })

  it('with no turn on, the camera on screen: nothing else is given', () => {
    expect(steerCamera(1000)).toEqual({ own: null, wait: false })
  })

  it('a turn just begun, before the rig has drawn a frame of it: wait, no camera is the new view\'s yet', () => {
    beginViewTurn(from, to, 1000)
    expect(steerCamera(1000)).toEqual({ own: null, wait: true })
  })

  it('once the rig has drawn a frame of the turn: the rig\'s own camera, never the one held back on screen', () => {
    beginViewTurn(from, to, 1000)
    const own = camera.quaternion.clone()
    turnCamera(camera, pivot, 1016)
    // On screen the camera is held back by nearly the whole quarter turn.
    expect(camera.quaternion.angleTo(own)).toBeGreaterThan(1.4)
    const steer = steerCamera(1016)
    expect(steer.wait).toBe(false)
    expect(steer.own!.angleTo(own)).toBeCloseTo(0, 5)
  })

  it('a second turn begun in the middle of the first: wait again until the rig has drawn a frame of it', () => {
    beginViewTurn(from, to, 1000)
    turnCamera(camera, pivot, 1016)
    unturnCamera(camera)
    beginViewTurn(to, from, 1100)
    expect(steerCamera(1100)).toEqual({ own: null, wait: true })
    turnCamera(camera, pivot, 1116)
    expect(steerCamera(1116).own).not.toBeNull()
  })

  it('a second turn begun between frames (a tap on CAUGHT), the camera still held back for the first: wait, that camera is the old view\'s', () => {
    beginViewTurn(from, to, 1000)
    turnCamera(camera, pivot, 1016)
    expect(steerCamera(1016).own).not.toBeNull()
    beginViewTurn(to, from, 1020)
    expect(steerCamera(1020)).toEqual({ own: null, wait: true })
  })

  it('the turn over: the camera on screen again', () => {
    beginViewTurn(from, to, 1000)
    turnCamera(camera, pivot, 1016)
    expect(steerCamera(1000 + VIEW_TURN_MS + 1)).toEqual({ own: null, wait: false })
  })
})
