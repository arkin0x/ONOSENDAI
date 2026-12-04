/**
 * blueprintSheetDim.test.ts: a blueprint sheet's lines fade with the chest
 * they float over and never brighten (review of #1126). The chest's dim
 * while it blocks the build cursor (BuildOccluders fadeMaterial) and the calm
 * fade (WorldShards breatheMaterial) scale each material's own share, so the
 * share must carry the dim, as ShardMesh's does: without it, a sheet drawn at
 * DIM was lit to five times its opacity by the first fade step.
 */
import { describe, expect, it, vi } from 'vitest'

vi.mock('@react-three/fiber', async (real) => ({ ...(await real<object>()), useFrame: () => undefined }))

import { SHEET_SHARES, sheetMaterials } from '../BlueprintSheet'
import { DIM, fadeMaterial } from '../BuildOccluders'
import { breatheMaterial } from '../WorldShards'

describe('a blueprint sheet’s lines and the chest’s dim', () => {
  it('drawn at full: each line at its share, the fade down never above it', () => {
    for (const [k, m] of Object.entries(sheetMaterials(1))) {
      const share = SHEET_SHARES[k as keyof typeof SHEET_SHARES]
      expect(m.opacity).toBeCloseTo(share, 9)
      for (const level of [1, 0.75, 0.5, 0.25, DIM]) {
        fadeMaterial(m, level)
        expect(m.opacity).toBeLessThanOrEqual(share + 1e-9)
      }
      expect(m.opacity).toBeCloseTo(share * DIM, 9)
    }
  })

  it('drawn at DIM: a fade step at k = 1 changes nothing, and the way back lands at full, never past it', () => {
    for (const [k, m] of Object.entries(sheetMaterials(DIM))) {
      const share = SHEET_SHARES[k as keyof typeof SHEET_SHARES]
      expect(m.opacity).toBeCloseTo(share * DIM, 9)
      fadeMaterial(m, 1)
      expect(m.opacity).toBeCloseTo(share * DIM, 9)
      // Coming back: k runs from 1 up to 1 / DIM over the fade.
      for (const level of [DIM, 0.5, 0.8, 1]) {
        fadeMaterial(m, level / DIM)
        expect(m.opacity).toBeLessThanOrEqual(share + 1e-9)
      }
      expect(m.opacity).toBeCloseTo(share, 9)
    }
  })

  it('the calm fade in ends at the dim it was drawn at', () => {
    for (const [k, m] of Object.entries(sheetMaterials(0.5))) {
      breatheMaterial(m, 1)
      expect(m.opacity).toBeCloseTo(SHEET_SHARES[k as keyof typeof SHEET_SHARES] * 0.5, 9)
    }
  })
})
