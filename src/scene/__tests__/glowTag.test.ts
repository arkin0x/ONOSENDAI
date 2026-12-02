/**
 * glowTag.test.ts - the bloom's tag (colour with alpha 0, worldBloom.tsx)
 * survives what is drawn over it (owner, 2026-12-01: TERRAIN's green chunk
 * edges vanishing with the hX grid's breath, a black ring round a prize's
 * glow, a cut-off glow round a starred place).
 *
 * A texel's alpha after a blend is worked out here as GL does it, so the
 * story reads as numbers: the wall grid's ordinary blend left a faint alpha
 * on a tagged edge (the edge then bloomed, and a compositor that clamps colour
 * to alpha showed it only that bright); a grid that keeps the alpha under it
 * leaves the tag alone; a glow over rock keeps the rock's tag.
 */

import { describe, expect, it } from 'vitest'
import {
  AdditiveBlending, EqualStencilFunc, NotEqualStencilFunc, OneFactor, OneMinusSrcAlphaFactor, ReplaceStencilOp, SrcAlphaFactor, ZeroFactor,
} from 'three'
import { ADDITIVE_OFF_FACES, ADDITIVE_OVER_FACES, CRISP_LINE_BLEND, FACE_TAG_STENCIL, NO_BLOOM_BLEND, STENCIL_MARK } from '../shardFaces'
import { gridMaterial } from '../Rooms'
import { makeTerrainMaterial } from '../../terrain/terrainMaterial'

/** A blend as plain factors: [src, dst] for alpha. */
type AlphaBlend = { blendSrcAlpha: number | null; blendDstAlpha: number | null }

function factor(f: number | null, srcA: number): number {
  if (f === ZeroFactor) return 0
  if (f === OneFactor) return 1
  if (f === SrcAlphaFactor) return srcA
  if (f === OneMinusSrcAlphaFactor) return 1 - srcA
  throw new Error(`factor ${f} not modelled`)
}

/** The alpha a texel holds after a fragment of alpha `srcA` is blended over `dstA` (AddEquation). */
function alphaAfter(b: AlphaBlend, srcA: number, dstA: number): number {
  return srcA * factor(b.blendSrcAlpha, srcA) + dstA * factor(b.blendDstAlpha, srcA)
}

/** three's NormalBlending for a material that is not premultiplied: alpha is One, OneMinusSrcAlpha. */
const NORMAL_ALPHA: AlphaBlend = { blendSrcAlpha: OneFactor, blendDstAlpha: OneMinusSrcAlphaFactor }
/** three's AdditiveBlending for a material that is not premultiplied: SrcAlpha, One on every channel. */
const ADDITIVE_ALPHA: AlphaBlend = { blendSrcAlpha: SrcAlphaFactor, blendDstAlpha: OneFactor }

describe('a tag under the hX wall grid', () => {
  it('was erased by the grid\'s ordinary blend: a faint alpha that both blooms and clamps the edge dark', () => {
    // A chunk edge over the empty background: a tag.
    const tagged = 0
    // A grid line breathing low lies on it (Rooms.tsx: opacity 0.12 x breath x line).
    const afterGrid = alphaAfter(NORMAL_ALPHA, 0.12 * 0.05, tagged)
    expect(afterGrid).toBeGreaterThan(0.0005)
    expect(afterGrid).toBeLessThan(0.01)
  })

  it('survives every grid: gridMaterial keeps the alpha under it and still tints the colour', () => {
    const grid = gridMaterial()
    for (const under of [0, 0.4, 1]) expect(alphaAfter(grid, 0.12, under)).toBe(under)
    expect([grid.blendSrc, grid.blendDst]).toEqual([SrcAlphaFactor, OneMinusSrcAlphaFactor])
    grid.dispose()
  })
})

describe('a glow over rock', () => {
  it('was erased by additive blending: the rock showed nearly black where the halo was faint', () => {
    const rock = 0
    // The halo's edge: a texel of alpha 0.05 at the halo's opacity 0.45.
    const after = alphaAfter(ADDITIVE_ALPHA, 0.05 * 0.45, rock)
    expect(after).toBeGreaterThan(0)
    expect(after).toBeLessThan(0.001)
  })

  it('keeps the rock\'s tag over a face and is exactly as before off one', () => {
    expect(alphaAfter(ADDITIVE_OVER_FACES, 0.4, 0)).toBe(0)
    expect(ADDITIVE_OVER_FACES.blendSrc).toBe(SrcAlphaFactor)
    expect(ADDITIVE_OVER_FACES.blendDst).toBe(OneFactor)
    expect(ADDITIVE_OVER_FACES.stencilFunc).toBe(EqualStencilFunc)
    expect(ADDITIVE_OFF_FACES.blending).toBe(AdditiveBlending)
    expect(ADDITIVE_OFF_FACES.stencilFunc).toBe(NotEqualStencilFunc)
    for (const half of [ADDITIVE_OFF_FACES, ADDITIVE_OVER_FACES]) {
      expect(half.stencilRef).toBe(FACE_TAG_STENCIL)
      // Tested, never written: no stencilZPass, so the mark under it stays as it was.
      expect('stencilZPass' in half).toBe(false)
    }
  })

  it('rock leaves the face stencil mark, on every chunk\'s material and the see-through pass', () => {
    expect(STENCIL_MARK.stencilZPass).toBe(ReplaceStencilOp)
    const m = makeTerrainMaterial()
    const tex = { dispose: () => {} } as never
    const chunk = m.forChunk(tex)
    for (const mat of [m.material, m.clearMaterial, chunk.material, chunk.clearMaterial]) {
      expect(mat.stencilWrite).toBe(true)
      expect(mat.stencilRef).toBe(FACE_TAG_STENCIL)
      expect(mat.stencilZPass).toBe(ReplaceStencilOp)
    }
    chunk.material.dispose(); chunk.clearMaterial.dispose()
    m.dispose()
  })
})

describe('a crisp line over a texel that is not tagged', () => {
  it('NO_BLOOM_BLEND keeps a faint alpha under it, which blooms the line at its colour; CRISP_LINE_BLEND writes the tag (a visitor\'s room outline, 2026-12-02)', () => {
    for (const under of [0.02, 0.4, 1]) {
      expect(alphaAfter(NO_BLOOM_BLEND, 0.9, under)).toBe(under)
      for (const a of [0.05, 0.22, 0.9]) expect(alphaAfter(CRISP_LINE_BLEND, a, under)).toBe(0)
    }
    // Its colour is blended over what is behind, as any see-through line.
    expect([CRISP_LINE_BLEND.blendSrc, CRISP_LINE_BLEND.blendDst]).toEqual([SrcAlphaFactor, OneMinusSrcAlphaFactor])
  })
})
