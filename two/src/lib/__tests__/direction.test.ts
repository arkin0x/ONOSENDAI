/**
 * direction.test.ts: which way a thing is from the view, as an arrow and
 * plain words ("Up and to the left · 466 pm"), worked from the camera three
 * really uses (lib/viewPose).
 */
import { afterEach, describe, expect, it } from 'vitest'
import { Euler, PerspectiveCamera, Quaternion, Vector3 } from 'three'
import { directionOf, levelBearing, turnBy, viewHeading } from '../direction'
import { directionFromView, forgetViewPose, recordViewPose, toCameraFrame } from '../viewPose'

afterEach(() => forgetViewPose())

describe('direction words', () => {
  it('says ahead, behind, left, right, above and below in plain words, with the arrow turned that way', () => {
    expect(directionOf([0, 0, -5])).toEqual({ deg: 0, words: 'Ahead' })
    expect(directionOf([0, 0, 5])).toEqual({ deg: 180, words: 'Behind you' })
    expect(directionOf([5, 0, -1]).words).toBe('To the right')
    expect(directionOf([5, 0, -1]).deg).toBe(90)
    expect(directionOf([-5, 0, -1]).words).toBe('To the left')
    expect(directionOf([-5, 0, -1]).deg).toBe(270)
    expect(directionOf([0, 5, -1]).words).toBe('Above')
    expect(directionOf([0, -5, -1]).words).toBe('Below')
    expect(directionOf([-3, 3, -1]).words).toBe('Up and to the left')
    expect(directionOf([-3, 3, -1]).deg).toBe(315)
    expect(directionOf([3, -3, -1]).words).toBe('Down and to the right')
    expect(directionOf([3, 0, 6]).words).toBe('Behind you to the right')
    expect(directionOf([0, 0, 0]).words).toBe('Right here')
  })

  it('never uses an em dash or a tacked-on comma', () => {
    for (const v of [[1, 1, 1], [-1, -1, 1], [1, 0, 1], [0, 1, 1], [0, -1, 2]] as Array<[number, number, number]>) {
      expect(directionOf(v).words).not.toMatch(/[—,]/)
    }
  })
})

describe('the view’s pose', () => {
  it('turns a world offset into the camera’s frame exactly as three does', () => {
    const camera = new PerspectiveCamera()
    camera.position.set(3, 4, 5)
    camera.lookAt(-2, 1, 0)
    camera.updateMatrixWorld()
    const q = camera.quaternion
    for (const v of [[1, 2, 3], [-4, 0.5, 2], [0, 0, -1]] as Array<[number, number, number]>) {
      const want = new Vector3(...v).applyQuaternion(q.clone().invert())
      const got = toCameraFrame(v, [q.x, q.y, q.z, q.w])
      expect(got[0]).toBeCloseTo(want.x, 9)
      expect(got[1]).toBeCloseTo(want.y, 9)
      expect(got[2]).toBeCloseTo(want.z, 9)
    }
  })

  it('knows nothing before a frame, then says which way a point is from the camera', () => {
    expect(directionFromView([1, 0, 0])).toBeNull()
    const camera = new PerspectiveCamera()
    camera.position.set(0, 0, 10)
    camera.lookAt(0, 0, 0)
    recordViewPose(camera.position, camera.quaternion)
    expect(directionFromView([0, 0, 0])!.words).toBe('Ahead')
    expect(directionFromView([-20, 0, 9])!.words).toBe('To the left')
    expect(directionFromView([0, 0, 30])!.words).toBe('Behind you')
  })
})

describe('the way on the level from the live camera (saved chunks; owner, 2026-12-01)', () => {
  const Y = new Vector3(0, 1, 0)
  const turned = (yaw: number, pitch = 0): Quaternion => new Quaternion().setFromEuler(new Euler(pitch, yaw, 0, 'YXZ'))

  it('turnBy turns a vector as three does', () => {
    for (const q of [turned(0.7, -0.4), turned(-2.1, 1.2), new Quaternion().setFromAxisAngle(new Vector3(1, 2, 3).normalize(), 0.9)]) {
      const want = new Vector3(0.3, -1.2, 2.5).applyQuaternion(q)
      const got = turnBy([0.3, -1.2, 2.5], q)
      expect(got[0]).toBeCloseTo(want.x, 9)
      expect(got[1]).toBeCloseTo(want.y, 9)
      expect(got[2]).toBeCloseTo(want.z, 9)
    }
    // A plain array quaternion reads the same.
    const q = turned(1, 0.2)
    expect(turnBy([1, 0, 0], [q.x, q.y, q.z, q.w])).toEqual(turnBy([1, 0, 0], q))
  })

  it('the heading is the line of sight laid flat, at any pitch, straight down and up included', () => {
    const rest = viewHeading(new Quaternion())!
    expect(rest[0]).toBeCloseTo(0)
    expect(rest[1]).toBeCloseTo(-1)
    for (const pitch of [-Math.PI / 2, -1, -0.2, 0.4, 1.3, Math.PI / 2]) {
      const h = viewHeading(turned(Math.PI / 2, pitch))!
      // A quarter turn left: looking down render -X.
      expect(h[0]).toBeCloseTo(-1)
      expect(h[1]).toBeCloseTo(0)
    }
  })

  it('front, behind, left and right of a turned camera, never of the rest pose', () => {
    const h = viewHeading(new Quaternion().setFromAxisAngle(Y, Math.PI))!
    // Turned round: what is at render -Z (ahead at rest) is behind you.
    expect(levelBearing([0, 0, -5], h)!.deg).toBeCloseTo(180)
    expect(levelBearing([0, 0, 5], h)!.deg).toBeCloseTo(0)
    expect(levelBearing([5, 0, 0], h)!.deg).toBeCloseTo(270)
    expect(levelBearing([-5, 0, 0], h)!.deg).toBeCloseTo(90)
    // Turned a quarter right, looking down: render +X is ahead, whatever the height.
    const r = viewHeading(turned(-Math.PI / 2, -1.2))!
    expect(levelBearing([3, 40, 0], r)!.deg).toBeCloseTo(0)
    expect(levelBearing([0, 0, 3], r)!).toMatchObject({ right: expect.closeTo(1, 6), ahead: expect.closeTo(0, 6) })
    // Straight above: no way on the level.
    expect(levelBearing([0, 7, 0], r)).toBeNull()
  })
})
