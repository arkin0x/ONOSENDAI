import { describe, expect, it } from 'vitest'
import { Color, HalfFloatType, MaxEquation, UnsignedByteType } from 'three'
import { BG } from '../../../lib/palette'
import { BLOOM_BLIND_ALPHA } from '../../nebulaDraw'
import { nebulaColour } from '../../nebulaPuffs'
import {
  BLOOM_FROM, BLOOM_MARK, COMPOSITE_FLOOR, COMPOSITE_FRAGMENT, CORE_LIFT_MAX, CORE_MIN_PX, CORE_MOST, coreAt, coreWidth, FADE_ROOM, haloAt, LIGHT_MOST, PASS_FADE, passFade, SOFT_KNEE_SHARE, SOFT_POWER, softSize, SPREAD_MAX, glowRadius, HALO, haloRadius, haloShare, HUE_TIERS, MAX_INSTANCES, MAX_LIGHTS, MAX_SPRITES, newSpriteRig, PALE_A, PALE_B,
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
    expect(SPRITE_FRAGMENT).toContain('core = exp(-dh * dh / max(0.012 * tight, vCore)) * lift;')
  })

  it('the budget: 48 sprites and 256 lights, and room for both and for what is fading out', () => {
    expect([MAX_SPRITES, MAX_LIGHTS, FADE_ROOM, MAX_INSTANCES]).toEqual([48, 256, 96, 400])
    const g = spriteGeometry()
    expect(g.instanceCount).toBe(0)
    expect((g.getAttribute('aHead').array as Float32Array).length).toBe(400 * 3)
    expect((g.getAttribute('aTail').array as Float32Array).length).toBe(400 * 4)
    expect((g.getAttribute('aLook').array as Float32Array).length).toBe(400 * 4)
    expect((g.getAttribute('aSeed').array as Float32Array).length).toBe(400 * 2)
    g.dispose()
  })
})

describe('the shaders', () => {
  it('only a light\'s core is marked for the bloom; the halo writes the nebula\'s bloom-blind alpha, never none', () => {
    expect(BLOOM_BLIND_ALPHA).toBe(0.0002)
    expect(COMPOSITE_FRAGMENT).toContain(`gl_FragColor = vec4(shown, 0.0002 + ${BLOOM_MARK} * step(${BLOOM_FROM.toFixed(2)}, m));`)
    expect(COMPOSITE_FRAGMENT).not.toMatch(/gl_FragColor = vec4\(shown, 0\.0\)/)
    // Straight into the frame, the same two.
    expect(SPRITE_FRAGMENT).toContain(`? 0.0002 + ${BLOOM_MARK} * step(${BLOOM_FROM.toFixed(2)}, m)`)
  })

  it('the halo falls off exponentially, to nothing at the quad\'s edge', () => {
    expect(SPRITE_FRAGMENT).toContain('body = core * 0.6 + exp(-dh * 4.2) * 0.8 * round * vHalo * thin;')
    expect(SPRITE_FRAGMENT).toContain('float round = max(0.0, 1.0 - dh);')
  })

  it('the composite draws down to one step of an 8-bit screen, so the halo has no edge (it was 0.003)', () => {
    expect(COMPOSITE_FLOOR).toBeLessThanOrEqual(0.0003)
    // One step of an sRGB screen at black is 1 / 255 / 12.92 in linear light.
    expect(COMPOSITE_FLOOR).toBeLessThanOrEqual(1 / 255 / 12.92 + 1e-9)
    expect(COMPOSITE_FRAGMENT).toContain(`if (m < ${COMPOSITE_FLOOR} || m >= ${LIGHT_MOST.toFixed(1)} || c.a <= 0.0 || c.a >= 1e6) discard;`)
    // What is not a number is told by its bits, on every channel, before any comparison: a compiler that takes
    // floats to be numbers always (ANGLE over D3D) may fold a comparison, or isnan, away.
    expect(COMPOSITE_FRAGMENT).toContain('bool unsound(float v) { return (floatBitsToUint(v) & 0x7f800000u) == 0x7f800000u; }')
    expect(COMPOSITE_FRAGMENT).toContain('if (unsound(c.r) || unsound(c.g) || unsound(c.b) || unsound(c.a)) discard;')
    expect(COMPOSITE_FRAGMENT).not.toMatch(/if \(!\(/)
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

describe('black squares (arkinox 2026-12-19: "black squares punched out of the nebulas for just a frame")', () => {
  it('nothing in the lights\' shader can come out as not a number: no power of what may be under 0, no division by what may be 0', () => {
    // The tail's share was cx / vLength raised to 1.6: where a GPU's division gives x / x a hair over 1, that is a
    // power of a negative, which is not a number, in every texel past the tail's end; added into the buffer and laid
    // over the scene, the bloom spread each into a black square.
    expect(SPRITE_FRAGMENT).not.toContain('pow(1.0 - t')
    expect(SPRITE_FRAGMENT).toContain('float t = clamp(cx / max(vLength, 1e-4), 0.0, 1.0);')
    expect(SPRITE_FRAGMENT).toContain('float left = max(1.0 - t, 0.0);')
    expect(SPRITE_FRAGMENT).toContain('left * sqrt(left)')
    // Every power left is of a number that is at least 1, or held at 0 or above.
    const powers = [...SPRITE_FRAGMENT.matchAll(/pow\((.{0,12})/g)].map((m) => m[1])
    expect(powers.sort()).toEqual(['(max(v, vec3', 'max(v, vec3('])
    // What is the same for every texel of a light is worked out per corner, not per texel: of `over` and `spread`, both at least 1.
    expect([...SPRITE_VERTEX.matchAll(/pow\(([^,]+),/g)].map((m) => m[1].trim())).toEqual(['over', 'spread', 'spread'])
    expect(SPRITE_VERTEX).toContain('float over = max(1.0, px / max(uKneePx, 1e-3));')
    expect(SPRITE_VERTEX).toMatch(/float spread = min\(pow\(over, [0-9.]+\), [0-9.]+\);/)
    // No division by a bare varying or attribute.
    expect(SPRITE_FRAGMENT).not.toMatch(/\/ vLength/)
    // And what leaves is held between nothing and a limit.
    expect(SPRITE_FRAGMENT).toContain('lit = clamp(lit, vec3(0.0), vec3(64.0));')
  })

  it('a texel of the buffer that is not a number, or without limit, is never laid over the scene', () => {
    // The composite's test, as the shader has it: drawn only if every comparison holds, and none holds for a NaN.
    const drawn = (m: number, a: number): boolean => m >= COMPOSITE_FLOOR && m < LIGHT_MOST && a > 0 && a < 1e6
    expect(drawn(0.2, 0.01)).toBe(true)
    expect(drawn(NaN, 0.01)).toBe(false)
    expect(drawn(0.2, NaN)).toBe(false)
    expect(drawn(Infinity, 1)).toBe(false)
    expect(drawn(0.2, Infinity)).toBe(false)
    expect(drawn(0.0001, 0.01)).toBe(false)
    // 256 lights at their brightest, all on one texel, are far under the limit.
    expect(256 * 2 * CORE_LIFT_MAX * 1.6).toBeLessThan(LIGHT_MOST)
    // The old test let a NaN through: `m < floor || a <= 0` is false for one, so it was drawn.
    expect(NaN < COMPOSITE_FLOOR || NaN <= 0).toBe(false)
  })
})

describe('an 8-bit frame (no float buffer): nothing punched out of the page or the nebula', () => {
  /** A texel as an 8-bit buffer holds it. */
  const q = (v: number): number => Math.round(Math.min(1, Math.max(0, v)) * 255) / 255
  /** What the world's last pass makes of a texel (worldBloom OpaqueTagged), and so what shows over the page behind the canvas. */
  const shown = (rgb: number[], alpha: number, page: number[]): number[] => {
    const m = Math.min(1, Math.max(...rgb))
    const tagged = alpha <= 0 && m >= 0.0005 ? 1 : 0
    const srgb = m <= 0.0031308 ? m * 12.92 : 1.055 * m ** (1 / 2.4) - 0.055
    const a = Math.max(alpha, tagged, srgb)
    return rgb.map((c, i) => c + page[i] * (1 - a))
  }
  const page = new Color(BG).toArray()
  /** A halo's texel straight into the frame: its light added over `under`, with the page's colour first laid under it or not. */
  const texel = (light: number, under: number[], floored: boolean): { rgb: number[]; alpha: number } => {
    const base = floored ? under.map((c, i) => Math.max(c, page[i])) : under
    return { rgb: base.map((c) => q(c + light)), alpha: q(0 + BLOOM_BLIND_ALPHA) }
  }

  it('the bloom-blind alpha cannot be held in 8 bits: a halo\'s texel is tagged and leaves opaque', () => {
    expect(q(BLOOM_BLIND_ALPHA)).toBe(0)
    // The core's mark can: one step.
    expect(q(BLOOM_BLIND_ALPHA + BLOOM_MARK)).toBeCloseTo(1 / 255, 9)
  })

  it('without the page\'s colour under it a faint halo is darker than the page round it; with it, never', () => {
    for (const light of [1 / 255, 2 / 255, 0.02, 0.1]) {
      const bare = texel(light, [0, 0, 0], false)
      const lifted = texel(light, [0, 0, 0], true)
      const pageShown = shown([0, 0, 0], 0, page)
      const a = shown(bare.rgb, bare.alpha, page), b = shown(lifted.rgb, lifted.alpha, page)
      // The page's blue is its brightest channel: a faint white halo over it used to show under it there.
      if (light < page[2]) expect(a[2]).toBeLessThan(pageShown[2])
      for (let i = 0; i < 3; i++) expect(b[i]).toBeGreaterThanOrEqual(pageShown[i] - 1e-9)
    }
  })

  it('over the nebula, which has lifted its own texels the same way, the page\'s colour changes nothing: it is the larger of the two, never added', () => {
    const cloud = [page[0] + 0.03, page[1] + 0.04, page[2] + 0.12]
    const lifted = texel(0.02, cloud, true), bare = texel(0.02, cloud, false)
    expect(lifted.rgb).toEqual(bare.rgb)
    // The light only ever adds to what was there.
    for (let i = 0; i < 3; i++) expect(lifted.rgb[i]).toBeGreaterThanOrEqual(q(cloud[i]))
    const low = newSpriteRig(UnsignedByteType)
    expect(low.floor).not.toBeNull()
    expect(low.floor!.blendEquation).toBe(MaxEquation)
    expect(low.floor!.defines).toEqual({ SPRITE_FLOOR: 1 })
    expect(low.floor!.depthTest).toBe(true)
    expect((low.floor!.uniforms.uFloor.value as Color).toArray()).toEqual(page)
    expect(SPRITE_FRAGMENT).toContain('gl_FragColor = vec4(floorAt, 0.0);')
    // Only an 8-bit frame needs it: a float frame holds the alpha (and one forced to draw with no buffer still does).
    expect(newSpriteRig(HalfFloatType).floor).toBeNull()
    expect(newSpriteRig(HalfFloatType, true).floor).toBeNull()
  })
})

describe('far off (arkinox 2026-12-19: "be seen from a few chunks away")', () => {
  it('a far light\'s core is never under three quarters of a texel of the buffer across, and never dimmer for it', () => {
    expect([CORE_MIN_PX, CORE_MOST]).toEqual([0.75, 0.5])
    // A halo of 2.6 texels (a swarm's light 30 cells off in a 360 by 225 buffer): its own core would be 0.28 of a texel.
    expect(coreAt(1).width * 2.6).toBeLessThan(0.3)
    expect(coreWidth(2.6) * 2.6).toBeCloseTo(0.75, 9)
    // Near enough that its own core is wider, its own.
    expect(coreWidth(40)).toBeCloseTo(coreAt(1).width, 9)
    // At the least size a light is drawn (1.6 texels of halo) the core is under half the halo.
    expect(coreWidth(1.6)).toBeLessThan(0.5)
    expect(coreWidth(0.5)).toBe(0.5)
    // Wider only: the bell's height is not touched.
    expect(SPRITE_VERTEX).toContain('float least = min(uCorePx / shownPx, 0.50);')
    expect(SPRITE_VERTEX).toContain('vCore = least * least;')
    // Drawn straight into the frame, twice the buffer's size, the same on screen.
    expect(newSpriteRig(UnsignedByteType).lights.uniforms.uCorePx.value).toBe(1.5)
    expect(newSpriteRig(HalfFloatType).lights.uniforms.uCorePx.value).toBe(0.75)
  })
})

describe('up close (arkinox 2026-12-19: "they kinda fade away and disappear instead of feeling like its close to you")', () => {
  const knee = SOFT_KNEE_SHARE * Math.sqrt(720 * 450)

  it('a light grows as you come to it at every distance: as it should to the knee, slower past it, to a limit', () => {
    expect(SOFT_KNEE_SHARE).toBe(0.018)
    // Below the knee, exactly its own size.
    expect(softSize(knee / 4, knee)).toEqual({ radius: knee / 4, spread: 1 })
    expect(softSize(knee, knee).radius).toBeCloseTo(knee, 9)
    // Past it: never smaller for being nearer (the hard cap held it at the knee), never as big as it would be.
    let last = knee
    for (let near = 1.25; near <= 300; near *= 1.25) {
      const { radius, spread } = softSize(knee * near, knee)
      expect(radius).toBeGreaterThanOrEqual(last - 1e-9)
      if (spread < SPREAD_MAX) expect(radius).toBeGreaterThan(last)
      expect(radius).toBeLessThan(knee * near)
      expect(radius).toBeLessThanOrEqual(knee * SPREAD_MAX + 1e-9)
      last = radius
    }
    // Four times nearer than the knee it is 2.6 times the size; sixteen times, 7.
    expect(softSize(knee * 4, knee).spread).toBeCloseTo(4 ** SOFT_POWER, 9)
    expect(softSize(knee * 16, knee).spread).toBeCloseTo(6.964, 2)
    expect(SPRITE_VERTEX).toContain(`float spread = min(pow(over, ${SOFT_POWER.toFixed(2)}), ${SPREAD_MAX.toFixed(1)});`)
    expect(SPRITE_VERTEX).toContain('radius *= spread / over;')
  })

  it('nearer is brighter, never dimmer: the core lifts and stays tight, and the halo spreads, thinner at its middle but more light in all', () => {
    let lastLift = 1, lastCorePx = 0, lastHaloFlux = 0
    for (const spread of [1, 1.5, 2.6, 4, 7, 9, SPREAD_MAX]) {
      const core = coreAt(spread), halo = haloAt(spread)
      expect(core.lift).toBeGreaterThanOrEqual(lastLift)
      expect(core.lift).toBeLessThanOrEqual(CORE_LIFT_MAX)
      // The core's width on screen still grows, but far slower than the halo round it: it stays a star.
      const corePx = core.width * spread
      expect(corePx).toBeGreaterThan(lastCorePx)
      expect(corePx / coreAt(1).width).toBeLessThanOrEqual(spread ** 0.7 + 1e-9)
      // The halo is thinner at its middle (no flat disc) and its whole light, its level times its area, still rises.
      if (spread > 1) expect(halo).toBeLessThan(1)
      const flux = halo * spread * spread
      expect(flux).toBeGreaterThan(lastHaloFlux)
      lastLift = core.lift; lastCorePx = corePx; lastHaloFlux = flux
    }
    expect(coreAt(5).lift).toBe(2)
    expect(SPRITE_VERTEX).toContain('vLift = min(2.0, 1.0 + 0.25 * (spread - 1.0));')
    expect(SPRITE_VERTEX).toContain('vTight = pow(spread, -0.6);')
    expect(SPRITE_VERTEX).toContain('vThin = pow(spread, -0.5);')
  })

  it('it goes out only at the eye itself: whole from 0.3 cells of depth, and smoothly to nothing as the camera passes through', () => {
    expect(PASS_FADE).toEqual([0.06, 0.3])
    // It was a fade from 0.6 cells in, to nothing at 0.15.
    for (const depth of [0.3, 0.45, 0.6, 2, 50]) expect(passFade(depth)).toBe(1)
    expect(passFade(0.18)).toBeCloseTo(0.5, 9)
    expect(passFade(0.06)).toBe(0)
    expect(passFade(0.01)).toBe(0)
    for (let d = 0; d < 0.4; d += 0.005) {
      expect(passFade(d + 0.005)).toBeGreaterThanOrEqual(passFade(d))
      expect(passFade(d + 0.005) - passFade(d)).toBeLessThan(0.04)
    }
    expect(SPRITE_VERTEX).toContain('light *= smoothstep(0.06, 0.30, depth);')
    expect(SPRITE_VERTEX).not.toContain('uMaxPx')
  })
})
