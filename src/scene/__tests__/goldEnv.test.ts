/**
 * goldEnv.test.ts - the gold studio a block not selected reflects (scene/goldEnv.ts; owner, 2026-12-14: "make the
 * Bitcoin block properly metallic golden ... a static image that isn't dynamic ... whatever keeps the perf"):
 * one small texture made once and shared; gold throughout (red over green over blue), never white, so under the
 * bloom it never blows out; a dark studio with hard bright softboxes all the way round, so every side of a cube shows
 * deep shadow faces and sharp streaks; reflected per pixel by one shared shader with fresnel and a bevel, clamped
 * under pale gold.
 */
import { describe, expect, it } from 'vitest'
import { EquirectangularReflectionMapping, SRGBColorSpace } from 'three'
import { GOLD_ENV_H, GOLD_ENV_W, GOLD_HOT, GOLD_METAL, goldEnv, goldEnvPixels, goldOf, goldStudioLight } from '../goldEnv'

const deg = Math.PI / 180

describe('the gold studio', () => {
  it('is one tiny equirect texture, made once and shared', () => {
    const t = goldEnv()
    expect(goldEnv()).toBe(t)
    expect(t.image.width * t.image.height).toBe(GOLD_ENV_W * GOLD_ENV_H)
    expect(GOLD_ENV_W * GOLD_ENV_H).toBeLessThanOrEqual(256 * 128)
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
    expect(r).toBeLessThanOrEqual(1)
    expect(g).toBeLessThan(0.8)
    expect(b).toBeLessThan(0.5)
  })

  it('a dark studio with hard bright lights all the way round: deep shadows and sharp streaks from every side', () => {
    for (let q = 0; q < 4; q++) {
      let most = 0
      let least = Infinity
      for (let az = q * 90; az < q * 90 + 90; az += 1) for (let el = -60; el < 60; el += 1) {
        const l = goldStudioLight(az * deg, el * deg)
        most = Math.max(most, l)
        least = Math.min(least, l)
      }
      expect(most).toBeGreaterThan(1)
      expect(least).toBeLessThan(0.1)
    }
    // Hard edges: a softbox goes from dark to full within a couple of degrees.
    expect(goldStudioLight(25 * deg, 13 * deg)).toBeGreaterThan(1)
    expect(goldStudioLight(25 * deg, 6 * deg)).toBeLessThan(0.1)
  })
})

describe('the gold shader', () => {
  const shader = () => ({
    uniforms: {} as Record<string, { value: unknown }>,
    vertexShader: '#include <common>\nvoid main() {\n#include <project_vertex>\n}',
    fragmentShader: '#include <common>\nvoid main() {\nvec3 outgoingLight;\n#include <envmap_fragment>\n#include <opaque_fragment>\n}',
  })

  it('reflects the shared studio per pixel, with fresnel and a bevel, clamped under pale gold', () => {
    const s = shader()
    GOLD_METAL.onBeforeCompile(s as never)
    expect(s.uniforms.goldEnvMap.value).toBe(goldEnv())
    expect(s.vertexShader).toContain('vGoldPos = (modelMatrix * vec4(transformed, 1.0)).xyz;')
    expect(s.fragmentShader).toContain('reflect(gI, gN)')
    expect(s.fragmentShader).toContain('texture2D(goldEnvMap, gUv)')
    expect(s.fragmentShader).toContain('pow(1.0 - clamp(dot(-gI, gN), 0.0, 1.0), 5.0)')
    expect(s.fragmentShader).toContain(`min(gold * diffuseColor.rgb, vec3(${GOLD_HOT.map((v) => v.toFixed(3)).join(', ')}))`)
    expect(GOLD_HOT.every((v) => v <= 1) && GOLD_HOT[2] < 0.5).toBe(true)
  })

  it('one program for every gold cube', () => {
    expect(GOLD_METAL.customProgramCacheKey()).toBe(GOLD_METAL.customProgramCacheKey())
  })
})
