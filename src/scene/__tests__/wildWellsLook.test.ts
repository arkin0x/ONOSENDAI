/**
 * wildWellsLook.test.ts - the wild wells' look (scene/WildWells.tsx, scene/wildLensRegistry.ts): the ring's soft
 * brightening after a new block and back, how seen a well is with distance, and which lenses are bent.
 */
import { describe, expect, it } from 'vitest'
import { blockGlow, seenAt } from '../WildWells'
import { lensSlot, strongestLenses, type LensSlot } from '../wildLensRegistry'
import { SIGHT } from '../../lib/wildWells/wildWells'

describe('a new block brightens the ring for a few seconds (owner, 2026-12-25: the look only)', () => {
  it('comes up softly, is whole at 0.6 s, and is gone by 4 s; nothing before the block', () => {
    expect(blockGlow(-1)).toBe(0)
    expect(blockGlow(Number.NaN)).toBe(0)
    expect(blockGlow(0)).toBe(0)
    expect(blockGlow(0.3)).toBeGreaterThan(0.3)
    expect(blockGlow(0.6)).toBeCloseTo(1, 6)
    expect(blockGlow(2)).toBeGreaterThan(0)
    expect(blockGlow(2)).toBeLessThan(1)
    expect(blockGlow(4)).toBe(0)
    let last = 1
    for (let s = 0.6; s < 4; s += 0.1) { const g = blockGlow(s); expect(g).toBeLessThanOrEqual(last + 1e-12); last = g }
  })
})

describe('how seen a well is', () => {
  for (const tier of [0, 1, 2]) it(`size ${tier}: whole in plain sight, faint past it, gone at twice it`, () => {
    const s = SIGHT[tier]
    expect(seenAt(10, tier)).toBe(1)
    expect(seenAt(s * 0.9, tier)).toBe(1)
    expect(seenAt(s, tier)).toBeCloseTo(0.45, 6)
    expect(seenAt(s * 1.5, tier)).toBeGreaterThan(0)
    expect(seenAt(s * 1.5, tier)).toBeLessThan(0.45)
    expect(seenAt(s * 2, tier)).toBe(0)
  })
})

describe('the lenses bent', () => {
  it('the largest on screen first, at most as many as asked, none out of sight', () => {
    const made: LensSlot[] = []
    for (const [r, strength] of [[0.01, 1], [0.2, 1], [0.05, 0], [0.1, 0.5], [0.3, 1], [0.02, 1]] as const) {
      const s = lensSlot(); s.r = r; s.strength = strength; made.push(s)
    }
    const out: LensSlot[] = []
    expect(strongestLenses(out, 3)).toBe(3)
    expect(out.map((s) => s.r)).toEqual([0.3, 0.2, 0.1])
    made[4].free()
    expect(strongestLenses(out, 4)).toBe(4)
    expect(out.map((s) => s.r)).toEqual([0.2, 0.1, 0.02, 0.01])
    for (const s of made) s.free()
    expect(strongestLenses(out, 4)).toBe(0)
  })
})

describe('the composer depth pictures', () => {
  it('are given a source each, so the lens never reads the depth it draws into', async () => {
    const { DepthTexture, WebGLRenderTarget } = await import('three')
    const { ownDepths } = await import('../WildLens')
    const a = new DepthTexture(4, 4)
    const b = a.clone()
    const s = a.clone()
    expect(b.source).toBe(a.source)
    const inputBuffer = new WebGLRenderTarget(4, 4)
    const outputBuffer = new WebGLRenderTarget(4, 4)
    const depthRenderTarget = new WebGLRenderTarget(4, 4)
    inputBuffer.depthTexture = a
    outputBuffer.depthTexture = b
    depthRenderTarget.depthTexture = s
    ownDepths({ inputBuffer, outputBuffer, depthRenderTarget })
    expect(new Set([a.source, b.source, s.source]).size).toBe(3)
    expect((b.image as { width: number }).width).toBe(4)
    const again = b.source
    ownDepths({ inputBuffer, outputBuffer, depthRenderTarget })
    expect(b.source).toBe(again)
  })
})
