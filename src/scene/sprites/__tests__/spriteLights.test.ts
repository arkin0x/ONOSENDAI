import { describe, expect, it } from 'vitest'
import { HalfFloatType, UnsignedByteType } from 'three'
import { BLOOM_BLIND_ALPHA } from '../../nebulaDraw'
import { nebulaColour } from '../../nebulaPuffs'
import {
  BLOOM_FROM, BLOOM_MARK, COMPOSITE_FLOOR, COMPOSITE_FRAGMENT, glowRadius, HALO, haloRadius, haloShare, HUE_TIERS, MAX_INSTANCES, MAX_LIGHTS, MAX_SPRITES, newSpriteRig, PALE_A, PALE_B,
  PALE_LIGHT, SPRITE_FRAGMENT, SPRITE_VERTEX, spriteColour, spriteGeometry, spritesDirect, spriteTier, TAIL_FROM, TAIL_FULL, TAIL_MAX,
} from '../spriteLights'

describe('a sprite\'s colour (DECK-0011 §6; arkinox 2026-12-19)', () => {
  it('blue and red are the nebula\'s own colour at the tier of the habitat hardness', () => {
    for (const side of [-1, 1] as const) for (let hardness = 5; hardness <= 8; hardness++) {
      expect(spriteTier(hardness, 128)).toBe(hardness - 4)
      expect(spriteColour(side, hardness, 128)).toEqual(nebulaColour(hardness - 4, side))
    }
    // Blue is blue and red is red.
    const blue = spriteColour(-1, 8, 128), red = spriteColour(1, 8, 128)
    expect(blue[2]).toBeGreaterThan(blue[0])
    expect(red[0]).toBeGreaterThan(red[2])
  })

  it('hue moves it along the nebula\'s ramp by up to 0.45 of a tier either way, never off the ramp', () => {
    expect(HUE_TIERS).toBe(0.45)
    expect(spriteTier(6, 0)).toBeCloseTo(2 - 0.45, 9)
    expect(spriteTier(6, 255)).toBeCloseTo(2 + 0.45 * (127 / 128), 9)
    expect(spriteTier(5, 0)).toBe(1)
    expect(spriteTier(8, 255)).toBe(4)
    for (const side of [-1, 1] as const) for (const hue of [0, 60, 200, 255]) {
      expect(spriteColour(side, 6, hue)).toEqual(nebulaColour(spriteTier(6, hue), side))
    }
    expect(spriteColour(-1, 6, 0)).not.toEqual(spriteColour(-1, 6, 255))
  })

  it('pale is a cool white dimmed to 0.3, leaning from cyan-white to violet-white with hue', () => {
    expect(PALE_LIGHT).toBe(0.3)
    const a = spriteColour(0, 2, 0), b = spriteColour(0, 2, 255)
    for (let i = 0; i < 3; i++) {
      expect(a[i]).toBeCloseTo(PALE_A[i] * 0.3, 9)
      expect(b[i]).toBeCloseTo(PALE_B[i] * 0.3, 9)
    }
    // Cool: blue the strongest channel at every hue, and never brighter than 0.3.
    for (const hue of [0, 128, 255]) {
      const c = spriteColour(0, 0, hue)
      expect(c[2]).toBeGreaterThanOrEqual(Math.max(c[0], c[1]))
      expect(Math.max(...c)).toBeLessThanOrEqual(0.3 + 1e-9)
    }
    // Hardness does not colour a pale sprite.
    expect(spriteColour(0, 0, 77)).toEqual(spriteColour(0, 4, 77))
  })
})

describe('the lights\' size', () => {
  it('a halo is 0.42 of the body, never a speck and never a wash; one glow is as wide as its body, within its own bounds', () => {
    expect(HALO).toBe(0.42)
    expect(haloRadius(1)).toBeCloseTo(0.42, 9)
    expect(haloRadius(0.33)).toBe(0.3)
    expect(haloRadius(4000)).toBe(1.6)
    expect(glowRadius(0.2)).toBe(0.8)
    expect(glowRadius(1.5)).toBe(1.5)
    expect(glowRadius(900)).toBe(2.4)
  })

  it('a crowded swarm shares its halo: whole up to 3 lights, then by the root of the count, so 21 lights glow like 8', () => {
    expect([1, 2, 3].map(haloShare)).toEqual([1, 1, 1])
    for (const n of [5, 8, 13, 21]) expect(haloShare(n)).toBeCloseTo(Math.sqrt(3 / n), 9)
    expect(21 * haloShare(21)).toBeCloseTo(Math.sqrt(63), 9)
    // The core is not shared: the stars stay stars.
    expect(SPRITE_FRAGMENT).toContain('core = exp(-dh * dh / 0.012);')
  })

  it('the budget: 48 sprites and 256 lights, and room for both', () => {
    expect([MAX_SPRITES, MAX_LIGHTS, MAX_INSTANCES]).toEqual([48, 256, 304])
    const g = spriteGeometry()
    expect(g.instanceCount).toBe(0)
    expect((g.getAttribute('aHead').array as Float32Array).length).toBe(304 * 3)
    expect((g.getAttribute('aTail').array as Float32Array).length).toBe(304 * 4)
    expect((g.getAttribute('aLook').array as Float32Array).length).toBe(304 * 4)
    expect((g.getAttribute('aSeed').array as Float32Array).length).toBe(304 * 2)
    g.dispose()
  })
})

describe('the shaders', () => {
  it('only a light\'s core is marked for the bloom; the halo writes the nebula\'s bloom-blind alpha, never none', () => {
    expect(BLOOM_BLIND_ALPHA).toBe(0.0002)
    expect(COMPOSITE_FRAGMENT).toContain(`gl_FragColor = vec4(shown, 0.0002 + ${BLOOM_MARK} * step(${BLOOM_FROM.toFixed(2)}, m));`)
    expect(COMPOSITE_FRAGMENT).not.toMatch(/gl_FragColor = vec4\(shown, 0\.0\)/)
    // Straight into the frame, the same two.
    expect(SPRITE_FRAGMENT).toContain(`? 0.0002 + ${BLOOM_MARK} * step(${BLOOM_FROM.toFixed(2)}, max(lit.r, max(lit.g, lit.b)))`)
  })

  it('the halo falls off exponentially, to nothing at the quad\'s edge', () => {
    expect(SPRITE_FRAGMENT).toContain('body = core * 0.6 + exp(-dh * 4.2) * 0.8 * round * vHalo;')
    expect(SPRITE_FRAGMENT).toContain('float round = max(0.0, 1.0 - dh);')
  })

  it('the composite draws down to one step of an 8-bit screen, so the halo has no edge (it was 0.003)', () => {
    expect(COMPOSITE_FLOOR).toBeLessThanOrEqual(0.0003)
    // One step of an sRGB screen at black is 1 / 255 / 12.92 in linear light.
    expect(COMPOSITE_FLOOR).toBeLessThanOrEqual(1 / 255 / 12.92 + 1e-9)
    expect(COMPOSITE_FRAGMENT).toContain(`if (m < ${COMPOSITE_FLOOR} || c.a <= 0.0) discard;`)
  })

  it('a tail shows only on a light that outruns its halo, and is never longer than 5 radii', () => {
    expect(TAIL_FROM).toBeGreaterThanOrEqual(0.5)
    expect(TAIL_FULL).toBeGreaterThan(TAIL_FROM)
    expect(SPRITE_FRAGMENT).toContain(`float gate = smoothstep(${TAIL_FROM.toFixed(2)}, ${TAIL_FULL.toFixed(2)}, vLength);`)
    expect(SPRITE_VERTEX).toContain(`: ${TAIL_MAX.toFixed(1)});`)
  })
})

describe('where there is no float buffer', () => {
  it('the lights are drawn straight into the frame, depth tested, with no buffer at all', () => {
    expect(spritesDirect(UnsignedByteType)).toBe(true)
    expect(spritesDirect(HalfFloatType)).toBe(false)
    const low = newSpriteRig(UnsignedByteType)
    expect(low.direct).toBe(true)
    expect(low.lights.uniforms.uDirect.value).toBe(1)
    expect(low.lights.depthTest).toBe(true)
    expect(low.lights.depthWrite).toBe(false)
    expect(low.target).toBeNull()
    const rig = newSpriteRig(HalfFloatType)
    expect(rig.direct).toBe(false)
    expect(rig.lights.uniforms.uDirect.value).toBe(0)
    expect(rig.lights.depthTest).toBe(false)
  })
})
