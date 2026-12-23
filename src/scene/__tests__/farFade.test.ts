/**
 * Far terrain comes and goes as a fade (owner, 2026-12-22: "chunks dont fade in while in a ship, they kinda come in as
 * thru a sphere"): nothing is cut at the reach, a copy built late comes in over a second, one let go leaves over one.
 */
import { describe, expect, it } from 'vitest'
import { CustomBlending, NormalBlending, OneMinusSrcAlphaFactor, ZeroFactor } from 'three'
import { CUBE_ORDER } from '../ChunkFarCubes'
import { FAR_DEPTH_ORDER, FAR_FADING_ORDER, FAR_SOLID_ORDER, makeFarCopiesMaterials } from '../FarCopies'
import { FIELD_DOTS_ORDER } from '../ShaderPointField'
import { FAR_COME_MS, FAR_REACH_PILOT, FAR_REACH_TOUCH, farCome, farFadeStart, farSolid, farTurn } from '../../terrain/farTerrain'
import { edgeFarOf, MOUSE_RING, TOUCH_RING } from '../../terrain/fieldRing'

const BURN = 64

describe('the fade over the last of the reach', () => {
  for (const [who, reach, edge] of [['a phone', FAR_REACH_TOUCH * 32, edgeFarOf(TOUCH_RING)], ['a mouse', FAR_REACH_PILOT * 32, edgeFarOf(MOUSE_RING)]] as const) {
    it(`${who}: solid up to its start, nothing at the reach, and over a second long at the afterburner's speed`, () => {
      const start = farFadeStart(reach, edge)
      expect(farSolid(start, start, reach)).toBe(1)
      expect(farSolid(reach, start, reach)).toBe(0)
      expect((reach - start) / BURN).toBeGreaterThan(1.2)
      let was = 1
      for (let d = start; d <= reach; d++) { const v = farSolid(d, start, reach); expect(v).toBeLessThanOrEqual(was); expect(was - v).toBeLessThan(0.03); was = v }
    })
  }
  it('never starts among the real blocks, and never past the reach', () => {
    expect(farFadeStart(128, 96)).toBe(96)
    expect(farFadeStart(64, 96)).toBe(64)
  })
})

describe('a copy built late, and one let go', () => {
  const s = FAR_COME_MS / 1000
  it('comes from nothing to solid, and leaves from solid to nothing', () => {
    expect(farCome(10, 10)).toBe(0)
    expect(farCome(10, 10 + s / 2)).toBeCloseTo(0.5)
    expect(farCome(10, 10 + s)).toBe(1)
    expect(farCome(-10, 10)).toBe(1)
    expect(farCome(-10, 10 + s)).toBe(0)
  })
  it('turned round half way it goes on from as solid as it is', () => {
    for (const at of [0.1, 0.4, 0.8]) {
      const now = 10 + at * s, leaving = farTurn(10, now, true)
      expect(farCome(leaving, now)).toBeCloseTo(farCome(10, now), 5)
      expect(farCome(leaving, now + s)).toBe(0)
      const mid = now + 0.05, back = farTurn(leaving, mid, false)
      expect(farCome(back, mid)).toBeCloseTo(farCome(leaving, mid), 5)
      expect(farCome(back, mid + s)).toBe(1)
    }
  })
  it('one long there leaves from solid', () => {
    expect(farCome(farTurn(10, 100, true), 100)).toBe(1)
  })
})

describe('how it is drawn', () => {
  const m = makeFarCopiesMaterials()
  it('solid copies are opaque and throw no pixel away; the fading ones are blended, once, over the sky', () => {
    expect(m.solid.transparent).toBe(false)
    expect(m.solid.blending).toBe(NormalBlending)
    expect('FADING' in m.solid.defines).toBe(false)
    expect(m.depth.colorWrite).toBe(false)
    expect(m.depth.depthWrite).toBe(true)
    expect(m.fading.blending).toBe(CustomBlending)
    expect(m.fading.depthWrite).toBe(false)
    // The bloom's tag under it dims by as much as it hides.
    expect(m.fading.blendSrcAlpha).toBe(ZeroFactor)
    expect(m.fading.blendDstAlpha).toBe(OneMinusSrcAlphaFactor)
    // One set of numbers: the depth and the colour of a copy are the same place.
    expect(m.depth.uniforms).toBe(m.fading.uniforms)
    expect(m.solid.uniforms).toBe(m.fading.uniforms)
    expect(m.depth.vertexShader).toBe(m.fading.vertexShader)
  })
  it('after the real blocks and the solid shards, before the far boxes and the dots', () => {
    expect(FAR_SOLID_ORDER).toBeGreaterThan(0)
    expect(FAR_DEPTH_ORDER).toBeGreaterThan(0)
    expect(FAR_FADING_ORDER).toBeGreaterThan(FAR_DEPTH_ORDER)
    expect(FAR_FADING_ORDER).toBeLessThan(CUBE_ORDER)
    expect(FAR_FADING_ORDER).toBeLessThan(FIELD_DOTS_ORDER)
  })
})
