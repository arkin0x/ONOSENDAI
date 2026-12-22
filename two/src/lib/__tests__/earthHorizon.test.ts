/**
 * earthHorizon.test.ts - the horizon Earth hides its far side behind (earthSurface.ts HORIZON_SINK; arkinox,
 * 2026-12-18: "I can still see through the earth and the blocks on the far side").
 *
 * The depth test against EarthHorizon's solid decides, per pixel, what pastHorizon decides here: whether the line of
 * sight from the eye to a point passes through the sunk ellipsoid. So the rules are checked on real WGS84 surface
 * points placed exactly as the scene places them (surfaceVertex), from a camera where the owner's was.
 */

import { describe, expect, it } from 'vitest'
import {
  EARTH_HORIZON_MIN_SCALE,
  EARTH_OCCLUDER_MIN_SCALE,
  HORIZON_SINK,
  WGS84_A_M,
  WGS84_B_M,
  horizonOn,
  horizonRadii,
  latLonToCsMetres,
  originCsMetres,
  pastHorizon,
  surfacePosition,
  surfaceVertex,
  toHorizonUnit,
} from '../earthSurface'
import type { ViewAxes } from '../space'

type V3 = [number, number, number]

const AXES: ViewAxes = { right: { axis: 'x', dir: 1 }, up: { axis: 'y', dir: 1 }, out: { axis: 'z', dir: -1 } }
/** The poles on screen-right: the polar semi-axis must follow the axis that shows Y_cs. */
const TURNED: ViewAxes = { right: { axis: 'y', dir: -1 }, up: { axis: 'z', dir: 1 }, out: { axis: 'x', dir: 1 } }

/** The scene at a zoom, the render origin on the ground at (lat, lon): surface points, Earth's centre, the poles' axis. */
function sceneAt(scaleExp: number, lat: number, lon: number, axes: ViewAxes) {
  const originM = originCsMetres(surfacePosition(lat, lon))
  const at = (la: number, lo: number, altM = 0): V3 => surfaceVertex(la, lo, altM, originM, scaleExp, axes)
  // Earth's centre in render cells: the mapping centre's metres from the origin, through the same axes (and shift).
  const cellM = 2 ** (scaleExp - 33)
  const screen = [axes.right, axes.up, axes.out]
  const centre = screen.map((a) => ((0 - originM[a.axis]) / cellM - 0.5) * a.dir) as V3
  const polarAxis = screen.findIndex((a) => a.axis === 'y') as 0 | 1 | 2
  const radii = horizonRadii(scaleExp)
  const unit = (p: V3): V3 => toHorizonUnit(p, centre, radii, polarAxis)
  // The true surface's outward normal at (la, lo), in render axes: the ellipsoid's gradient, (x/a², y/b², z/a²) in cs.
  const normal = (la: number, lo: number): V3 => {
    const m = latLonToCsMetres(la, lo)
    const g = { x: m.x / WGS84_A_M ** 2, y: m.y / WGS84_B_M ** 2, z: m.z / WGS84_A_M ** 2 }
    return screen.map((a) => g[a.axis] * a.dir) as V3
  }
  return { at, centre, unit, normal, polarAxis, radii }
}

const sub = (a: V3, b: V3): V3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]]
const add = (a: V3, b: V3, k = 1): V3 => [a[0] + b[0] * k, a[1] + b[1] * k, a[2] + b[2] * k]
const dot = (a: V3, b: V3): number => a[0] * b[0] + a[1] * b[1] + a[2] * b[2]
const norm = (a: V3): V3 => { const l = Math.hypot(...a); return [a[0] / l, a[1] / l, a[2] / l] }
const lenSq = (a: V3): number => dot(a, a)

/** Where his camera was: VIEW over Earth at 2^50, 96 cells (the orbit's longest) over a point at 62N 15E. */
function hisView(scaleExp = 50, axes = AXES) {
  const s = sceneAt(scaleExp, 62, 15, axes)
  const ground = s.at(62, 15)
  const eye = add(ground, norm(sub(ground, s.centre)), 96)
  return { ...s, eye }
}

describe('the horizon solid', () => {
  it('is the WGS84 ellipsoid sunk by HORIZON_SINK, in cells at the zoom', () => {
    const r = horizonRadii(50)
    const cellM = 2 ** 17
    expect(r.equatorial * cellM).toBeCloseTo(WGS84_A_M * (1 - HORIZON_SINK), 3)
    expect(r.polar * cellM).toBeCloseTo(WGS84_B_M * (1 - HORIZON_SINK), 3)
    // Under the ground everywhere: even the poles' 6357 km stand 19 km over it.
    expect(WGS84_B_M - r.polar * cellM).toBeGreaterThan(19_000)
    // One binary step halves it.
    expect(horizonRadii(51).equatorial).toBeCloseTo(r.equatorial / 2, 9)
  })

  it('starts where Earth\'s solids already start, 2^40', () => {
    expect(EARTH_HORIZON_MIN_SCALE).toBe(EARTH_OCCLUDER_MIN_SCALE)
    expect(EARTH_HORIZON_MIN_SCALE).toBe(40)
  })
})

describe('pastHorizon', () => {
  it('hides the far side of the planet from his view at 2^50', () => {
    const v = hisView()
    const eye = v.unit(v.eye)
    // The antipode, the far hemisphere's middle, and a far point on each side.
    for (const [la, lo] of [[-62, -165], [0, -165], [-30, 100], [20, -120], [-80, 15]]) {
      expect(pastHorizon(eye, v.unit(v.at(la, lo)))).toBe(true)
    }
  })

  it('keeps everything on the near side, and the ground under the camera', () => {
    const v = hisView()
    const eye = v.unit(v.eye)
    for (const [la, lo] of [[62, 15], [55, 5], [70, 40], [45, 20], [80, -30]]) {
      expect(pastHorizon(eye, v.unit(v.at(la, lo)))).toBe(false)
    }
  })

  it('keeps every surface point that faces the camera, out to the limb, and hides those turned away past a sliver', () => {
    for (const axes of [AXES, TURNED]) {
      const v = hisView(50, axes)
      const eye = v.unit(v.eye)
      let facing = 0
      let away = 0
      let sliver = 0
      for (let la = -88; la <= 88; la += 4) {
        for (let lo = -180; lo < 180; lo += 4) {
          const p = v.at(la, lo)
          // A point on a convex surface is in sight exactly when the eye is on the outer side of its tangent plane.
          const toEye = norm(sub(v.eye, p))
          const n = norm(v.normal(la, lo))
          const c = dot(toEye, n)
          const hidden = pastHorizon(eye, v.unit(p))
          if (c > 0) { facing++; expect(hidden).toBe(false) }
          // Turned away by more than the sink lets through (a few degrees past the limb): hidden.
          else if (c < -0.1) { away++; expect(hidden).toBe(true) }
          else if (!hidden) sliver++
        }
      }
      expect(facing).toBeGreaterThan(300)
      expect(away).toBeGreaterThan(1000)
      // What still shows past the limb is a thin band, not a hemisphere.
      expect(sliver).toBeLessThan(away / 20)
    }
  })

  it('keeps surface items at the near limb: on the ground, and a block over it', () => {
    const v = hisView()
    const eye = v.unit(v.eye)
    // Walk away from the point under the camera until the ground turns from the eye: the last point that faces it.
    let last: [number, number] | null = null
    for (let la = 62; la >= -90; la -= 0.05) {
      const p = v.at(la, 15)
      if (dot(sub(v.eye, p), v.normal(la, 15)) <= 0) break
      last = [la, 15]
    }
    expect(last).not.toBeNull()
    const [la, lo] = last!
    expect(pastHorizon(eye, v.unit(v.at(la, lo)))).toBe(false)
    // Something standing on the limb, a cell high: a shard, an avatar, a label over it.
    expect(pastHorizon(eye, v.unit(v.at(la, lo, 2 ** 17)))).toBe(false)
    // Far past the limb on the same meridian: hidden.
    expect(pastHorizon(eye, v.unit(v.at(la - 25, lo)))).toBe(true)
  })

  it('keeps what is between the camera and the planet, and what is beside it in space', () => {
    const v = hisView()
    const eye = v.unit(v.eye)
    const ground = v.at(62, 15)
    // Half way down to the ground.
    expect(pastHorizon(eye, v.unit(add(v.eye, sub(ground, v.eye), 0.5)))).toBe(false)
    // Off to the side of the globe, out past its limb but not behind it (in the solid's unit frame).
    const toEye = norm(eye)
    const across = norm([toEye[1], -toEye[0], 0])
    expect(pastHorizon(eye, add(add([0, 0, 0], toEye, 0.5), across, 1.2))).toBe(false)
    // The same distance out, behind the planet: hidden.
    expect(pastHorizon(eye, add(add([0, 0, 0], toEye, -1.5), across, 0.3))).toBe(true)
  })

  it('hides what is under the ground from outside, as a planet does', () => {
    const v = hisView()
    expect(pastHorizon(v.unit(v.eye), v.unit(v.at(62, 15, -200_000)))).toBe(true)
  })

  it('works the same at the ground patch\'s zooms, where the planet is thousands of cells round', () => {
    for (const scaleExp of [40, 44, 47, 49]) {
      const s = sceneAt(scaleExp, 40, -100, AXES)
      const ground = s.at(40, -100)
      const eye = add(ground, norm(sub(ground, s.centre)), 96)
      expect(pastHorizon(s.unit(eye), s.unit(ground))).toBe(false)
      expect(pastHorizon(s.unit(eye), s.unit(s.at(-40, 80)))).toBe(true)
    }
  })
})

describe('horizonOn', () => {
  const v = hisView()

  it('is on with the camera outside the planet, from 2^40 up', () => {
    const eyeSq = lenSq(v.unit(v.eye))
    for (let s = 40; s <= 85; s++) expect(horizonOn(s, eyeSq)).toBe(true)
  })

  it('is off with the camera inside the planet, at its core, and just under the ground', () => {
    expect(horizonOn(50, 0)).toBe(false)
    expect(horizonOn(50, 0.25)).toBe(false)
    // Between the sunk solid and the true ground.
    expect(horizonOn(50, 1)).toBe(false)
    const under = v.unit(v.at(62, 15, -100))
    expect(horizonOn(50, lenSq(under))).toBe(false)
    // Just over the ground: on.
    const over = v.unit(v.at(62, 15, 100))
    expect(horizonOn(50, lenSq(over))).toBe(true)
  })

  it('is off at street and room scale, and everywhere below 2^40, wherever the camera is', () => {
    for (let s = 0; s < 40; s++) {
      expect(horizonOn(s, 4)).toBe(false)
      expect(horizonOn(s, 1e12)).toBe(false)
    }
  })
})
