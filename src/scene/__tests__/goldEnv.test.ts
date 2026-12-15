/**
 * goldEnv.test.ts - the gold studio a block not selected reflects (scene/goldEnv.ts; owner, 2026-12-14: "make the
 * Bitcoin block properly metallic golden ... a static image that isn't dynamic ... whatever keeps the perf"):
 * one tiny texture made once and shared; gold throughout (red over green over blue), never white, so under the
 * bloom it never blows out; bright above the horizon, dark just under it, and lights all the way round, so every
 * side of a cube shows metal.
 */
import { describe, expect, it } from 'vitest'
import { EquirectangularReflectionMapping, SRGBColorSpace } from 'three'
import { GOLD_ENV_H, GOLD_ENV_W, goldEnv, goldEnvPixels, goldOf, goldStudioLight } from '../goldEnv'

const deg = Math.PI / 180

describe('the gold studio', () => {
  it('is one tiny equirect texture, made once and shared', () => {
    const t = goldEnv()
    expect(goldEnv()).toBe(t)
    expect(t.image.width * t.image.height).toBe(GOLD_ENV_W * GOLD_ENV_H)
    expect(GOLD_ENV_W * GOLD_ENV_H).toBeLessThanOrEqual(64 * 32)
    expect(t.mapping).toBe(EquirectangularReflectionMapping)
    expect(t.colorSpace).toBe(SRGBColorSpace)
    expect(t.generateMipmaps).toBe(false)
  })

  it('every texel is gold: red over green over blue, and none white', () => {
    const px = goldEnvPixels()
    for (let i = 0; i < px.length; i += 4) {
      expect(px[i]).toBeGreaterThanOrEqual(px[i + 1])
      expect(px[i + 1]).toBeGreaterThan(px[i + 2])
      expect(px[i + 2]).toBeLessThan(230)
      expect(px[i + 3]).toBe(255)
    }
    // A light's hot core goes pale gold, not white.
    const [r, g, b] = goldOf(3)
    expect(r).toBeLessThan(1)
    expect(b).toBeLessThan(g)
  })

  it('bright above the horizon, dark just under it, lights all the way round', () => {
    for (let az = 0; az < 360; az += 15) {
      expect(goldStudioLight(az * deg, 10 * deg)).toBeGreaterThan(goldStudioLight(az * deg, -10 * deg) + 0.3)
    }
    // Each quarter of the way round holds a light brighter than the plain sky.
    for (let q = 0; q < 4; q++) {
      let most = 0
      for (let az = q * 90; az < q * 90 + 90; az += 2) for (let el = 0; el < 60; el += 4) most = Math.max(most, goldStudioLight(az * deg, el * deg))
      expect(most).toBeGreaterThan(1)
    }
  })
})
