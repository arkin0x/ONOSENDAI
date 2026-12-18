/**
 * compassGravity.test.ts - what the 3D compass shows of gravity (scene/compassGravity.ts; owner, 2026-12-18): the flow
 * only while you walk at your head with GRAVITY on, along the way gravity pulls you (the walk's own down, or away from
 * the walker's up while a well has turned it); the silver ball only while a well holds you and reaches you, toward it.
 */
import { describe, expect, it } from 'vitest'
import { Vector3 } from 'three'
import { compassGravityFrom, noCompassGravity, type CompassGravityIn } from '../compassGravity'
import { compassLocal } from '../Compass3D'

const base = (over: Partial<CompassGravityIn> = {}): CompassGravityIn => ({
  walking: true, gravity: true, turned: false, up: [0, 1, 0], down: { axis: 'y', dir: -1 }, held: false, toWell: null, ...over,
})
const arr = (v: ArrayLike<number>): number[] => [v[0], v[1], v[2]].map((x) => x + 0)

describe('the flow', () => {
  it('shows only walking at your head with GRAVITY on', () => {
    expect(compassGravityFrom(base(), noCompassGravity()).flow).toBe(true)
    expect(compassGravityFrom(base({ walking: false }), noCompassGravity()).flow).toBe(false)
    expect(compassGravityFrom(base({ gravity: false }), noCompassGravity()).flow).toBe(false)
  })
  it('goes the walk\'s own down, whichever axis it is on', () => {
    expect(arr(compassGravityFrom(base(), noCompassGravity()).dir)).toEqual([0, -1, 0])
    expect(arr(compassGravityFrom(base({ down: { axis: 'x', dir: 1 } }), noCompassGravity()).dir)).toEqual([1, 0, 0])
  })
  it('goes away from the walker\'s up while a well has turned it', () => {
    const g = compassGravityFrom(base({ turned: true, up: [0.6, -0.8, 0] }), noCompassGravity())
    expect(arr(g.dir)).toEqual([-0.6, 0.8, 0])
  })
})

describe('the silver ball', () => {
  it('shows only while a well holds you and reaches you, toward it', () => {
    expect(compassGravityFrom(base({ held: true, toWell: null }), noCompassGravity()).ball).toBe(false)
    expect(compassGravityFrom(base({ held: false, toWell: [1, 0, 0] }), noCompassGravity()).ball).toBe(false)
    const g = compassGravityFrom(base({ held: true, toWell: [0, 0, 1] }), noCompassGravity())
    expect(g.ball).toBe(true)
    expect(arr(g.ballDir)).toEqual([0, 0, 1])
  })
  it('never without the flow: gravity off, or not walking, hides it too', () => {
    expect(compassGravityFrom(base({ gravity: false, held: true, toWell: [1, 0, 0] }), noCompassGravity()).ball).toBe(false)
    expect(compassGravityFrom(base({ walking: false, held: true, toWell: [1, 0, 0] }), noCompassGravity()).ball).toBe(false)
  })
})

describe('in the compass\'s frame', () => {
  it('turns a cyberspace direction as the arrows are turned', () => {
    // Right is -Z, up +Y, out +X.
    const dirs = { x: new Vector3(0, 0, 1), y: new Vector3(0, 1, 0), z: new Vector3(-1, 0, 0) }
    expect(compassLocal(dirs, [0, 0, 1], new Vector3()).toArray()).toEqual([-1, 0, 0])
    expect(compassLocal(dirs, [0, -1, 0], new Vector3()).toArray()).toEqual([0, -1, 0])
  })
})
