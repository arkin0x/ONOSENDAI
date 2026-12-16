/**
 * genesisGold.test.ts - the Genesis shard in the hyperspace blocks' polished gold (owner, 2026-12-16: "can you make the
 * gold on the genesis block have the same gold look as the hyperspace blocks?"): the terrain shader draws its tile with
 * scene/goldEnv.ts's own gold (GOLD_FUNCTIONS: the same shared sky, glints, rim and black sun), its facet lines faint in
 * the rim's pale gold, never blooming; its tile, wherever a picture of it is shown, is in the gold's own tones, with no
 * glow. The facet lines are found in the shader by the tile's brightness, so the tile is checked against that window.
 */
import { describe, expect, it } from 'vitest'
import { makeTile } from '../../lib/terrain/tiles'
import { KINDS } from '../../lib/terrain/blocks'
import { GOLD_FUNCTIONS, GOLD_SKY_FRAME, goldEnv } from '../../scene/goldEnv'
import { GOLD_TILE, makeTerrainMaterial } from '../terrainMaterial'

const GENESIS = KINDS.find((k) => k.id === 197)!
const lum = (p: readonly number[]): number => (0.299 * p[0] + 0.587 * p[1] + 0.114 * p[2]) / 255

describe('the Genesis shard in the hyperspace gold', () => {
  it('the gold tile is the Genesis shard\'s, read as the atlas numbers its tiles (three a kind)', () => {
    expect(GOLD_TILE).toBe(GENESIS.index)
    const m = makeTerrainMaterial()
    try {
      const frag = m.material.fragmentShader
      expect(frag).toContain(`abs(floor(t / 3.0) - ${GOLD_TILE.toFixed(1)}) < 0.5`)
      expect(frag).toContain('goldAt(normalize(vGoldPos - cameraPosition), normalize(vGoldNormal), edge)')
      // Never blooms: a gold texel writes no tag.
      expect(frag).toContain('float lit = gilded ? 0.0 :')
      expect(m.material.vertexShader).toContain('vGoldNormal = mat3(modelMatrix) * vNormal;')
    } finally {
      m.dispose()
    }
  })

  it('binds the hyperspace blocks\' own sky and its frame on every chunk\'s material and the see-through pass', () => {
    const m = makeTerrainMaterial()
    const chunk = m.forChunk({ dispose: () => {} } as never)
    try {
      for (const mat of [m.material, m.clearMaterial, chunk.material, chunk.clearMaterial]) {
        expect(mat.uniforms.goldEnvMap.value).toBe(goldEnv())
        expect(mat.uniforms.goldSkyFrame.value).toBe(GOLD_SKY_FRAME)
      }
    } finally {
      chunk.material.dispose(); chunk.clearMaterial.dispose()
      m.dispose()
    }
  })

  it('the gold function needs nothing a ShaderMaterial lacks (three\'s <common> is not in it)', () => {
    expect(GOLD_FUNCTIONS).toContain('vec3 goldAt(vec3 gI, vec3 gN, float edge)')
    expect(GOLD_FUNCTIONS).toContain('goldGlints(')
    expect(GOLD_FUNCTIONS).not.toMatch(/RECIPROCAL_PI|texture2D/)
  })

  it('its tile: gold tones, no glow, and only the facet lines in the shader\'s brightness window', () => {
    for (let face = 0; face < 3; face++) {
      const t = makeTile(GENESIS, face)
      for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) {
        const p = t[y * 16 + x]
        expect(p[3], `glow at ${x},${y}`).toBe(0)
        for (let k = 0; k < 3; k++) expect(p[k]).toBeGreaterThanOrEqual(0)
        for (let k = 0; k < 3; k++) expect(p[k]).toBeLessThanOrEqual(255)
        // Gold: red over green over blue.
        expect(p[0]).toBeGreaterThan(p[1])
        expect(p[1]).toBeGreaterThan(p[2])
        const line = x === y || x + y === 15
        if (line) expect(lum(p), `line ${x},${y}`).toBeGreaterThanOrEqual(0.905)
        else expect(lum(p), `facet ${x},${y}`).toBeLessThanOrEqual(0.88)
      }
    }
  })
})
