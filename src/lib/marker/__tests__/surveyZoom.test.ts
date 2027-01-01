/**
 * surveyZoom.test.ts - the size survey's numbers (lib/marker/surveyZoom.ts): the labels, the region round a point,
 * the fit in what the HUD leaves uncovered, the seamless 2^x steps, and the easing that turns round mid-move.
 */

import { describe, expect, it } from 'vitest'
import {
  RENDER_LOW, SURVEY_TIERS, aimShare, bandTangents, distanceOf, edgeLabel, fitDistance, moveSeconds, publicTier, regionBase,
  regionCentreOffset, slerpDir, splitZoom, surveyBand, surveyDirection, tiersInside, viewBasis, zoomAt, zoomOf, type V3,
} from '../surveyZoom'

const UP: V3 = [0, 1, 0]

describe('labels and tiers', () => {
  it('labels every tier as the sheet does', () => {
    expect(SURVEY_TIERS.map((t) => edgeLabel(t.height))).toEqual(['32 g', '256 g', '4,096 g', '65,536 g', '1.05 M g', '16.8 M g', '1.07 B g'])
  })
  it('splits sealed from public at Lattice', () => {
    expect(SURVEY_TIERS.filter((t) => publicTier(t.height)).map((t) => t.name)).toEqual(['Lattice', 'Nexus', 'Sector'])
  })
  it('nests the smaller tiers, smallest first', () => {
    expect(tiersInside(16)).toEqual([5, 8, 12])
    expect(tiersInside(5)).toEqual([])
  })
})

describe('the region round a point', () => {
  it('clears the low bits', () => {
    const at = { x: 12345n, y: 4095n, z: 4096n }
    expect(regionBase(at, 12)).toEqual({ x: 12288n, y: 0n, z: 4096n })
    expect(regionBase(at, 5)).toEqual({ x: 12320n, y: 4064n, z: 4096n })
  })
  it('puts the centre where the cube is, from the middle of the gibson', () => {
    const at = { x: 12288n, y: 0n, z: 4096n + 4095n }
    // x at the cube's low face: centre 2048 on, less the half gibson to the gibson's middle.
    expect(regionCentreOffset(at, 12)).toEqual([2047.5, 2047.5, -2047.5])
  })
  it('stays exact for a Sector far out', () => {
    const big = (1n << 84n) + 123456789n
    const off = regionCentreOffset({ x: big, y: big, z: big }, 30)
    expect(off[0]).toBe(Number((1n << 29n) - 123456789n) - 0.5)
  })
})

describe('the soft log', () => {
  it('is 0 at the eye and one per doubling far out', () => {
    expect(zoomOf(0)).toBe(0)
    expect(distanceOf(zoomOf(1000))).toBeCloseTo(1000, 9)
    expect(zoomOf(2 ** 20) - zoomOf(2 ** 19)).toBeCloseTo(1, 5)
  })
})

describe('seamless 2^x steps', () => {
  it('keeps the camera 32 to 64 render cells out once past the floor', () => {
    for (const d of [40, 100, 5000, 2 ** 20 + 7, 3.3e9]) {
      const { scaleExp, render } = splitZoom(d)
      expect(render).toBeGreaterThanOrEqual(RENDER_LOW)
      expect(render).toBeLessThan(RENDER_LOW * 2)
      expect(render * 2 ** scaleExp).toBeCloseTo(d, 6)
    }
  })
  it('lands the same picture on either side of a step', () => {
    const edge = 64 * 2 ** 7 // the boundary between scale 6 and 7
    const below = splitZoom(edge * (1 - 1e-12)), above = splitZoom(edge)
    expect(above.scaleExp).toBe(below.scaleExp + 1)
    // The same distance in gibsons, so the same picture: the render distance halves as the scale doubles.
    expect(below.render * 2 ** below.scaleExp).toBeCloseTo(above.render * 2 ** above.scaleExp, 3)
    expect(above.render).toBeCloseTo(below.render / 2, 6)
  })
  it('never goes under the floor or over the ceiling', () => {
    expect(splitZoom(3, 0)).toEqual({ scaleExp: 0, render: 3 })
    expect(splitZoom(0, 2).scaleExp).toBe(2)
    expect(splitZoom(2 ** 40, 0, 10).scaleExp).toBe(10)
  })
  it('steps once per doubling along a whole zoom out', () => {
    let last = -1, steps = 0
    for (let z = 0; z <= 32; z += 0.01) { const e = splitZoom(distanceOf(z)).scaleExp; if (e !== last) { if (last >= 0) { expect(e - last).toBe(1); steps++ } last = e } }
    expect(steps).toBeGreaterThan(20)
  })
})

describe('fitting a region in the band', () => {
  const dir = surveyDirection([0, 0, 1], UP)
  it('fits every corner inside the band, with the margin', () => {
    const { tx, ty } = bandTangents(50, 412, 915, { left: 0, top: 0, right: 412, bottom: 560 })
    const edge = 4096
    const d = fitDistance(edge, dir, UP, tx, ty)
    const { right, up } = viewBasis(dir, UP)
    let worst = 0
    for (let i = 0; i < 8; i++) {
      const c = [i & 1 ? edge / 2 : -edge / 2, i & 2 ? edge / 2 : -edge / 2, i & 4 ? edge / 2 : -edge / 2]
      const depth = d - (c[0] * dir[0] + c[1] * dir[1] + c[2] * dir[2])
      const x = Math.abs(c[0] * right[0] + c[1] * right[1] + c[2] * right[2]) / depth / tx
      const y = Math.abs(c[0] * up[0] + c[1] * up[1] + c[2] * up[2]) / depth / ty
      worst = Math.max(worst, x, y)
    }
    expect(worst).toBeCloseTo(0.84, 6)
  })
  it('stands further back when the card takes part of the screen', () => {
    const open = bandTangents(50, 1440, 900, null)
    const carded = bandTangents(50, 1440, 900, { left: 0, top: 0, right: 1440, bottom: 560 })
    expect(fitDistance(256, dir, UP, carded.tx, carded.ty)).toBeGreaterThan(fitDistance(256, dir, UP, open.tx, open.ty))
  })
  it('scales with the edge', () => {
    const { tx, ty } = bandTangents(50, 1440, 900, null)
    expect(fitDistance(2 ** 30, dir, UP, tx, ty) / fitDistance(32, dir, UP, tx, ty)).toBeCloseTo(2 ** 25, 3)
  })
})

describe('the survey direction', () => {
  it('is raised above the way you faced and turned to the side', () => {
    const d = surveyDirection([0, -0.6, 0.8], UP, 28, 32)
    expect(Math.asin(d[1]) * 180 / Math.PI).toBeCloseTo(32, 6)
    expect(Math.atan2(d[0], d[2]) * 180 / Math.PI).toBeCloseTo(28, 6)
  })
  it('has a way even looking straight down', () => {
    const d = surveyDirection([0, 1, 0], UP)
    expect(Number.isFinite(d[0] + d[1] + d[2])).toBe(true)
    expect(Math.hypot(...d)).toBeCloseTo(1, 9)
  })
})

describe('easing', () => {
  it('starts and ends where asked, at rest', () => {
    const m = { z0: 0, z1: 13, v0: 0, t0: 0, seconds: moveSeconds(13) }
    expect(zoomAt(m, 0).z).toBe(0)
    expect(zoomAt(m, m.seconds).z).toBeCloseTo(13, 9)
    expect(zoomAt(m, m.seconds).v).toBe(0)
    expect(zoomAt(m, 0).v).toBe(0)
  })
  it('turns round mid-move at the speed it had: no snap', () => {
    const out = { z0: 0, z1: 30, v0: 0, t0: 0, seconds: moveSeconds(30) }
    const mid = zoomAt(out, out.seconds / 2)
    const back = { z0: mid.z, z1: 6, v0: mid.v, t0: out.seconds / 2, seconds: moveSeconds(mid.z - 6) }
    const a = zoomAt(back, back.t0)
    expect(a.z).toBeCloseTo(mid.z, 9)
    expect(a.v).toBeCloseTo(mid.v, 6)
    // A frame on, the zoom has moved by no more than the speed allows.
    const b = zoomAt(back, back.t0 + 1 / 60)
    expect(Math.abs(b.z - a.z)).toBeLessThan(Math.abs(mid.v) / 60 + 0.05)
    expect(zoomAt(back, back.t0 + back.seconds).z).toBeCloseTo(6, 9)
  })
  it('moves the point looked at by the distance, evenly on screen', () => {
    expect(aimShare(0, 0, 13, 0)).toBe(0)
    expect(aimShare(13, 0, 13, 1)).toBeCloseTo(1, 9)
    // Half the way in distance is one doubling short of the end.
    expect(aimShare(zoomOf(distanceOf(13) / 2), 0, 13, 0.5)).toBeCloseTo(0.5, 6)
    // No change of zoom: by time.
    expect(aimShare(5, 5, 5, 0.5)).toBeCloseTo(0.5, 9)
  })
  it('turns directions along the great circle', () => {
    const a: V3 = [1, 0, 0], b: V3 = [0, 1, 0]
    const h = slerpDir(a, b, 0.5)
    expect(h[0]).toBeCloseTo(Math.SQRT1_2, 9)
    expect(h[1]).toBeCloseTo(Math.SQRT1_2, 9)
    const o = slerpDir(a, [-1, 0, 0], 0.5)
    expect(Math.hypot(...o)).toBeCloseTo(1, 9)
  })
})

describe('the band the region is framed in', () => {
  it('on a phone held upright: below the HUD\'s top share, above the card', () => {
    expect(surveyBand(412, 915, { left: 26, top: 310, right: 386, bottom: 646 })).toEqual({ left: 0, top: 101, right: 412, bottom: 310 })
  })
  it('on a desktop: everything above the card', () => {
    expect(surveyBand(1440, 900, { left: 540, top: 430, right: 900, bottom: 767 })).toEqual({ left: 0, top: 0, right: 1440, bottom: 430 })
  })
  it('gives up the top share, then the card, before framing in a sliver', () => {
    expect(surveyBand(412, 915, { left: 0, top: 250, right: 412, bottom: 900 })).toEqual({ left: 0, top: 0, right: 412, bottom: 250 })
    expect(surveyBand(412, 915, { left: 0, top: 120, right: 412, bottom: 900 })).toBeNull()
    expect(surveyBand(1440, 900, null)).toBeNull()
  })
})
