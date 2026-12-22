/**
 * flarePlume.test.ts - the plume's moving parts laid on the CPU (scene/flarePlume.ts),
 * against the locked design page (flare-colors rev 7): Glowcore's rings rise at one
 * speed; Chronite's rings snap once a second and hold; Genesis's cubes fly true
 * ballistic arcs, and its lightning runs from the top through at most four cubes to
 * the base. And where a flare shows: its plume near, its thin line far.
 */

import { describe, expect, it } from 'vitest'
import { Vector4 } from 'three'
import { BOLTS, BOLT_DATA, CATCH_UP_S, BOLT_POINTS, CHRONO_RINGS, CUBES, ChronoClock, DATA_SLOTS, FLARE_H, GenesisRig, Heartbeat, RING_RISE_S, RING_SLOTS, chronoRings, pointCounts } from '../flarePlume'
import { FLARE_LOOKS, flareLook } from '../../lib/flare/flareLook'
import { PLUME_NEAR, lineShown, plumeShown } from '../../lib/flare/flareView'

/** A seeded random, so a test sees the same rings every run. */
function seeded(seed = 7): () => number {
  let s = seed >>> 0
  return () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 2 ** 32 }
}
const slots = (): Vector4[] => Array.from({ length: DATA_SLOTS }, () => new Vector4())

describe('the plume rigs', () => {
  it('Glowcore: rings about every 0.4 s, each rising at the one speed', () => {
    const h = new Heartbeat(seeded())
    const out = slots()
    let launched = 0
    let seen = new Set<number>()
    for (let t = 0; t < 20; t += 1 / 60) {
      h.tick(t, out, RING_SLOTS)
      for (const g of h.rings) if (!seen.has(g.at)) { seen.add(g.at); launched++ }
      for (const g of h.rings) {
        expect(g.o).toBeGreaterThanOrEqual(0.3)
        expect(g.o).toBeLessThanOrEqual(1)
      }
    }
    expect(launched / 20).toBeGreaterThan(1.6)
    expect(launched / 20).toBeLessThan(4)
    // The height a ring stands at is its age over the one rise time.
    seen = new Set()
    h.tick(30, out, RING_SLOTS)
    const g = h.rings[h.rings.length - 1]
    expect(out[0].x).toBeCloseTo(((30 - g.at) / RING_RISE_S) * 89, 5)
  })

  it('Chronite: 64 rings that snap once a second, hold between ticks, and remember the tick before', () => {
    const rings = chronoRings(1)
    expect(rings).toHaveLength(CHRONO_RINGS)
    const brass = rings.filter((r) => r.brass).length / rings.length
    expect(brass).toBeGreaterThan(0.08)
    expect(brass).toBeLessThan(0.35)
    expect(rings.filter((r) => r.step < 0).length).toBeGreaterThan(0)
    const c = new ChronoClock(rings)
    const out = slots()
    c.tick(0.1, out)
    const a = out.slice(0, 4).map((v) => v.x)
    c.tick(0.9, out)
    expect(out.slice(0, 4).map((v) => v.x)).toEqual(a)
    c.tick(1.05, out)
    const b = out.slice(0, 4).map((v) => v.x)
    expect(b).not.toEqual(a)
    out.slice(0, 4).forEach((v, i) => expect(v.y).toBeCloseTo(a[i], 9))
  })

  it('Genesis: 18 cubes on ballistic arcs, lightning from the top through at most four of them to the base', () => {
    const rig = new GenesisRig(seeded(3), 0)
    const out = slots()
    let strikes = 0
    for (let t = 0; t < 10; t += 1 / 60) {
      rig.tick(t, out)
      const p = rig.peek()
      expect(p.cubes).toHaveLength(CUBES)
      for (const c of p.cubes) expect(c.y).toBeGreaterThanOrEqual(0)
      expect(p.bolts.length).toBeLessThanOrEqual(BOLTS)
      for (const b of p.bolts) {
        expect(b.pts[0][1]).toBe(FLARE_H)
        expect(b.pts[b.pts.length - 1]).toEqual([0, 0])
        expect(b.pts.length).toBeLessThanOrEqual(BOLT_POINTS)
        expect(b.hops.length).toBeLessThanOrEqual(4)
        for (const i of b.hops) expect(p.cubes[i].hot).toBe(1)
      }
      strikes += p.bolts.length
    }
    expect(strikes).toBeGreaterThan(0)
    expect(BOLT_DATA + BOLTS * BOLT_POINTS).toBeLessThanOrEqual(DATA_SLOTS)
  })

  it('keeps every look within its point budget', () => {
    for (const b of Object.keys(FLARE_LOOKS).map(Number)) {
      const total = Object.values(pointCounts(flareLook(b))).reduce((s, n) => s + (n ?? 0), 0)
      expect(total).toBeLessThanOrEqual(400)
    }
  })
})

describe('where a flare shows', () => {
  const at = { x: 1_000_000n, y: 0n, z: 1_000_000n }
  it('its plume near or in the same sector; its thin line beyond reach; no plume from another plane', () => {
    expect(plumeShown(at, 0, { x: at.x + 100n, y: 0n, z: at.z }, 0)).toBe(true)
    expect(lineShown(at, 0, { x: at.x + 100n, y: 0n, z: at.z }, 0)).toBe(false)
    // Beyond reach in the same sector: the plume and, over it, the line at the marker.
    const across = { x: at.x + PLUME_NEAR * 2n, y: 0n, z: at.z }
    expect(plumeShown(at, 0, across, 0)).toBe(true)
    expect(lineShown(at, 0, across, 0)).toBe(true)
    // Another sector: the line only.
    const far = { x: at.x + 2n ** 40n, y: 0n, z: at.z }
    expect(plumeShown(at, 0, far, 0)).toBe(false)
    expect(lineShown(at, 0, far, 0)).toBe(true)
    expect(plumeShown(at, 0, at, 1)).toBe(false)
  })
})

describe('the plume clocks back from a hidden tab (review of #1250)', () => {
  it(`Glowcore's rings: a gap of an hour makes up no more than ${CATCH_UP_S} s of beats in one frame`, () => {
    let calls = 0
    const r = seeded(11)
    const h = new Heartbeat(() => { calls++; return r() })
    const out = slots()
    h.tick(0, out, RING_SLOTS)
    calls = 0
    h.tick(3600, out, RING_SLOTS)
    // Each beat draws a handful of randoms: an hour made up would be some 9,000 beats.
    expect(calls).toBeLessThan(500)
    expect(h.rings.length).toBeLessThan(10)
  })

  it(`Genesis's bolts: an hour's gap strikes no more than ${CATCH_UP_S} s of bolts in one frame`, () => {
    let calls = 0
    const r = seeded(5)
    const rig = new GenesisRig(() => { calls++; return r() }, 0)
    const out = slots()
    rig.tick(0.1, out)
    calls = 0
    rig.tick(3600, out)
    // Uncapped, some 14,000 strikes.
    expect(calls).toBeLessThan(2000)
  })
})
