/**
 * tubeDim.test.ts - the other glass drawn quiet while you ride a closed glass ring (lib/track/tubeDim.ts): inside, all
 * glass but your own road; on the skin, only the glass seen through your ring from the camera; on open road, nothing.
 * Plain numbers: nothing drawn, stored or sent.
 */
import { describe, expect, it } from 'vitest'
import { layCourse, type Placed } from '../course'
import { DIM_TAU, dimTargets, easeDims, segSegDist, type DimStretch } from '../tubeDim'

// A straight tube along -z (its floor line at x 0, y 0, its axis 20 above), more tube, then a channel.
const c = layCourse({ id: 't', name: 't', startS: 0, steps: [{ id: 'GT-ST-256' }, { id: 'GT-ST-64' }, { id: 'GT-ST-512' }, { id: 'GT-CH-128' }] })
const [tube, next, long, channel] = c.placed
// Another tube, elsewhere: the same piece moved by `d`.
const moved = (pl: Placed, d: [number, number, number]): Placed => ({ ...pl, p: pl.p.map((v, i) => v + d[i % 3]) as typeof pl.p })
const below = moved(tube, [0, -100, 0]), aside = moved(tube, [200, 0, 0])
const view = (pl: Placed): DimStretch => ({ pl, s0: 0, s1: pl.L, glassNear: {}, glassMid: null, level: 'near', dim: 0 })
// The long tube drawn in two stretches, as lib/track/mesh.ts draws it: both past your own road from s 120.
const views = [view(tube), view(next), { ...view(long), s1: 256 }, { ...view(long), s0: 256 }, view(below), view(aside), view(channel)]
const out = new Float32Array(views.length)

describe('dimTargets', () => {
  it('riding inside a ring: every other glass is quiet, your own road is not', () => {
    dimTargets(c.placed, { piece: 0, s: 120, face: 'top' }, [0, 30, -60], views, out)
    expect(Array.from(out)).toEqual([0, 0, 1, 1, 1, 1, 1])
  })

  it('riding the skin: only the glass seen through your ring from the camera is quiet', () => {
    // The camera over the tube, behind the rider: the tube below is seen through it, the one aside is not.
    dimTargets(c.placed, { piece: 0, s: 120, face: 'under' }, [0, 60, -60], views, out)
    expect(out[0]).toBe(0)
    expect(out[4]).toBe(1)
    expect(out[5]).toBe(0)
  })

  it('on open road, off the course, or with glass not showing: nothing changes', () => {
    const none = [0, 0, 0, 0, 0, 0, 0]
    dimTargets(c.placed, { piece: 3, s: 60, face: 'top' }, [0, 30, -900], views, out)
    expect(Array.from(out)).toEqual(none)
    dimTargets(c.placed, null, [0, 30, -60], views, out)
    expect(Array.from(out)).toEqual(none)
    dimTargets(c.placed, { piece: 0, s: 120, face: 'capL' }, [0, 30, -60], views, out)
    expect(Array.from(out)).toEqual(none)
  })

  it('inside the drain, where its ring has a slot, the other glass is quiet too', () => {
    const d = layCourse({ id: 'd', name: 'd', startS: 0, steps: [{ id: 'GT-DRAIN' }] })
    const o = new Float32Array(1)
    dimTargets(d.placed, { piece: 0, s: 600, face: 'top' }, [0, 30, -60], [view(below)], o)
    expect(o[0]).toBe(1)
  })

  it('a stretch with no glass is never quiet', () => {
    const bare = { ...view(below), glassNear: null }
    const o = new Float32Array(1)
    dimTargets(c.placed, { piece: 0, s: 120, face: 'top' }, [0, 30, -60], [bare], o)
    expect(o[0]).toBe(0)
  })
})

describe('easeDims', () => {
  it('fades toward the target and settles on it', () => {
    const v = [view(below)]
    easeDims(v, [1], DIM_TAU)
    expect(v[0].dim).toBeGreaterThan(0.5)
    expect(v[0].dim).toBeLessThan(0.7)
    for (let i = 0; i < 120; i++) easeDims(v, [1], 1 / 60)
    expect(v[0].dim).toBe(1)
    for (let i = 0; i < 120; i++) easeDims(v, [0], 1 / 60)
    expect(v[0].dim).toBe(0)
  })
})

describe('segSegDist', () => {
  it('measures crossing, parallel and end-to-end segments', () => {
    expect(segSegDist([-1, 0, 0], [1, 0, 0], [0, -1, 3], [0, 1, 3])).toBeCloseTo(3)
    expect(segSegDist([0, 0, 0], [0, 0, 5], [2, 0, 1], [2, 0, 4])).toBeCloseTo(2)
    expect(segSegDist([0, 0, 0], [1, 0, 0], [4, 0, 0], [5, 0, 0])).toBeCloseTo(3)
    expect(segSegDist([0, 0, 0], [0, 0, 0], [0, 3, 0], [0, 3, 0])).toBeCloseTo(3)
  })
})
