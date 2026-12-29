/**
 * The Salvage rings look the same wherever they are worn: the Compiler's in the hand and the Brawler's launchers' are lit
 * by one sum (lib/salvage/ringLook.ts), and the Brawler's sit back on the launchers, slim, out of the seat's way
 * (owner, 2026-12-28).
 */
import { describe, expect, it } from 'vitest'
import { DoubleSide, Matrix4, type ShaderMaterial } from 'three'
import { SALVAGE_RING_GLSL, SALVAGE_RING_LAMBERT, salvageRingLit } from '../ringLook'
import { buildBrawlerRings, RINGS, RING_BAND, RING_RADIUS, RING_TURN } from '../../ships/brawler/rings'
import { salvageRing } from '../salvageModel'
import { faceShare } from '../../../scene/shardLight'

describe('Salvage rings, one look', () => {
  it('the hand draws them with Lambert, flat faces, both sides, their colours as written, no tone curve', () => {
    expect(SALVAGE_RING_LAMBERT).toMatchObject({ vertexColors: true, flatShading: true, side: DoubleSide, toneMapped: false, opacity: 1 })
    expect(SALVAGE_RING_LAMBERT).not.toHaveProperty('emissive')
  })

  it('the Brawler shader uses the same sum: the colour as written, times the face light, held to full, not bloomed', () => {
    const r = buildBrawlerRings({ rig: new Matrix4() })
    const m = r.meshes[0].material as ShaderMaterial
    expect(m.fragmentShader).toContain(SALVAGE_RING_GLSL)
    expect(m.fragmentShader).toContain('salvageRingLit(vC, n)')
    expect(m.fragmentShader).not.toMatch(/c \* c/)
    expect(m.fragmentShader).toMatch(/gl_FragColor = vec4\(sound\(.*\), 0\.0\)/)
    r.dispose()
    // Square to the key light a face shows its colour at full share; the Lambert gives the same number.
    const share = faceShare([8, 12, 6])
    expect(salvageRingLit(0.5, share)).toBeCloseTo(0.5 * share, 6)
    expect(salvageRingLit(0.95, 1.2)).toBe(1)
    expect(salvageRingLit(Number.NEGATIVE_INFINITY, 1)).toBe(0)
  })

  it('the Brawler rings are slim round the launcher body, back of its middle, and turn slowly', () => {
    const ring = salvageRing(1, RING_BAND)
    let outer = 0, inner = Infinity
    for (let i = 0; i < ring.positions.length; i += 3) { const r = Math.hypot(ring.positions[i], ring.positions[i + 2]); outer = Math.max(outer, r); inner = Math.min(inner, r) }
    // The launcher's body reaches 0.543 from its line and its collar 0.584 (round 9, owner: the ring "cuts into" the
    // pods): the ring's inner edge clears both, and it stays slim, no hoop round the screen.
    expect(inner * RING_RADIUS).toBeGreaterThan(0.584)
    expect(outer * RING_RADIUS).toBeLessThan(0.7)
    for (const r of RINGS) expect(r.back).toBeGreaterThan(0)
    expect(RING_TURN).toBeLessThanOrEqual(0.4)
  })
})
