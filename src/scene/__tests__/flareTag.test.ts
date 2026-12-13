/**
 * flareTag.test.ts - a flare's plume leaves the bloom's tag on the faces
 * behind it (owner, 2026-12-11: the fog at a flare's foot "cutting" a chunk
 * along its flat edge, the rock behind it dark on his laptop).
 *
 * The rock and a shard's faces write colour with alpha 0, the tag
 * (worldBloom.tsx), and mark the face stencil (shardFaces.ts). The plume's
 * light writes a faint alpha (flarePlume.ts LIT_ALPHA) so it blooms over the
 * empty background; over a face that faint alpha erased the tag. Each plume
 * material is now drawn twice, split by the stencil: off the faces exactly
 * as before, over them with the alpha under it kept.
 */

import { describe, expect, it } from 'vitest'
import { EqualStencilFunc, KeepStencilOp, NotEqualStencilFunc, OneFactor, OneMinusSrcAlphaFactor, ZeroFactor, type ShaderMaterial } from 'three'
import { pointsMaterial, plumeUniforms, quadsMaterial } from '../flarePlume'
import { FACE_TAG_STENCIL } from '../shardFaces'
import { flareLook } from '../../lib/flare/flareLook'

function factor(f: number | null, srcA: number): number {
  if (f === ZeroFactor) return 0
  if (f === OneFactor) return 1
  if (f === OneMinusSrcAlphaFactor) return 1 - srcA
  throw new Error(`factor ${f} not modelled`)
}

/** The alpha a texel holds after a fragment of alpha `srcA` is blended over `dstA` (AddEquation), as GL does it. */
function alphaAfter(m: ShaderMaterial, srcA: number, dstA: number): number {
  return srcA * factor(m.blendSrcAlpha, srcA) + dstA * factor(m.blendDstAlpha, srcA)
}

/** The fog's faint alpha far out from the foot: LIT_ALPHA x the fog's own falloff. */
const FAINT = 0.02 * 0.2 * 0.05

describe("a flare's plume over a face", () => {
  const u = plumeUniforms(flareLook(4), null)
  const halves = { points: [pointsMaterial(u, 'off'), pointsMaterial(u, 'over')], quads: [quadsMaterial(u, 'off'), quadsMaterial(u, 'over')] }

  it('off the faces: the light adds over the empty background with its faint alpha, as before', () => {
    for (const [off] of Object.values(halves)) {
      expect(off.stencilFunc).toBe(NotEqualStencilFunc)
      expect(alphaAfter(off, FAINT, 0)).toBeCloseTo(FAINT, 8)
      expect(alphaAfter(off, 0.9, 0)).toBeCloseTo(0.9, 8)
      expect([off.blendSrc, off.blendDst]).toEqual([OneFactor, OneMinusSrcAlphaFactor])
    }
  })

  it("over a face: the face's alpha 0 stays 0 however faint or strong the light, and the colour still blends", () => {
    for (const [, over] of Object.values(halves)) {
      expect(over.stencilFunc).toBe(EqualStencilFunc)
      for (const a of [FAINT, 0.02, 0.9]) expect(alphaAfter(over, a, 0)).toBe(0)
      // A glowing texel of rock (alpha 1) stays glowing.
      expect(alphaAfter(over, 0.5, 1)).toBe(1)
      expect([over.blendSrc, over.blendDst]).toEqual([OneFactor, OneMinusSrcAlphaFactor])
    }
  })

  it('both halves test the face stencil and never write it, write no depth, and share the uniforms', () => {
    for (const pair of Object.values(halves)) {
      for (const m of pair) {
        expect(m.stencilWrite).toBe(true)
        expect(m.stencilRef).toBe(FACE_TAG_STENCIL)
        expect(m.stencilZPass).toBe(KeepStencilOp)
        expect(m.depthWrite).toBe(false)
        expect(m.uniforms.uTime).toBe(u.uTime)
      }
    }
  })
})

describe("a flare's light against the bloom's tag test", () => {
  it('fades its light to nothing where its alpha nears the cut, and blooms until then: the same size, no hard edge', () => {
    const u = plumeUniforms(flareLook(4), null)
    for (const m of [pointsMaterial(u), quadsMaterial(u)]) {
      const f = m.fragmentShader
      // The bloom passes by a texel whose alpha is under 0.0005 (worldBloom.tsx LUMINANCE_TAG_AWARE).
      expect(f).toContain('const float BLOOM_CUT = 0.0005;')
      // While the light fades its alpha is held over the cut (one 8-bit step), so the bloom fades with it.
      expect(f).toContain('const float LIT_FLOOR = 1.0 / 255.0;')
      expect(1 / 255).toBeGreaterThan(0.0005)
      // Every light written with LIT_ALPHA goes through both: the fade on its colour, the floor on its alpha.
      expect(f).not.toMatch(/LIT_ALPHA\)?\s*\*\s*a\)\s*;|vAlpha \* LIT_ALPHA\)\s*;/)
      const writes = f.match(/gl_FragColor = vec4\([^;]*LIT_ALPHA[^;]*;/g) ?? []
      expect(writes.length).toBeGreaterThan(0)
      for (const w of writes) {
        expect(w).toContain('litFade(')
        expect(w).toContain('litAlpha(')
      }
    }
  })
})
