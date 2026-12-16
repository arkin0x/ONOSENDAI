/**
 * genesisGold.test.ts - the Genesis shard in the hyperspace blocks' polished gold (owner, 2026-12-16: "can you make the
 * gold on the genesis block have the same gold look as the hyperspace blocks?"): the terrain shader draws its tile with
 * scene/goldEnv.ts's own gold (GOLD_FUNCTIONS: the same shared sky, glints, rim and black sun), plain as the cubes',
 * never blooming, step for step the cubes' own program; its tile, wherever a picture of it is shown, is in the gold's
 * own tones, with no glow.
 */
import { describe, expect, it } from 'vitest'
import { makeTile } from '../../lib/terrain/tiles'
import { KINDS } from '../../lib/terrain/blocks'
import type { WebGLProgramParametersWithUniforms } from 'three'
import { GOLD_FUNCTIONS, GOLD_METAL, GOLD_SKY_FRAME, goldEnv } from '../../scene/goldEnv'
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
      // Plain, as the cubes are: nothing of the tile drawn over the gold (owner asked for their look).
      expect(frag).not.toMatch(/float facet|smoothstep\(0\.88/)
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

  it('the gold function needs nothing a ShaderMaterial lacks (three\'s <common> is not in it), and reads the sky at level 0', () => {
    expect(GOLD_FUNCTIONS).toContain('vec3 goldAt(vec3 gI, vec3 gN, float edge)')
    expect(GOLD_FUNCTIONS).toContain('goldGlints(')
    expect(GOLD_FUNCTIONS).toContain('textureLod(goldEnvMap, gUv, 0.0)')
    expect(GOLD_FUNCTIONS).not.toMatch(/RECIPROCAL_PI|texture2D/)
  })

  // Review of #1288: the gold is written twice (the cubes' program, and goldAt for the terrain). Every step of goldAt
  // is in the cubes' program, word for word but for the two spellings a ShaderMaterial needs, so a tweak to one alone fails here.
  it('goldAt is the cubes\' own gold, step for step', () => {
    const shader = { uniforms: {}, vertexShader: '#include <common>\n#include <project_vertex>', fragmentShader: '#include <common>\n#include <envmap_fragment>' } as unknown as WebGLProgramParametersWithUniforms
    GOLD_METAL.onBeforeCompile(shader)
    const cubes = shader.fragmentShader.split('\n').map((l) => l.trim())
    const body = GOLD_FUNCTIONS.slice(GOLD_FUNCTIONS.indexOf('vec3 goldAt(')).split('\n').slice(1).map((l) => l.trim())
      .filter((l) => l && !l.startsWith('//') && l !== '}' && !l.startsWith('return '))
      .map((l) => l.replace('textureLod(goldEnvMap, gUv, 0.0)', 'texture2D(goldEnvMap, gUv)').replace('0.15915494309189535', 'RECIPROCAL_PI2').replace('0.3183098861837907', 'RECIPROCAL_PI'))
    expect(body.length).toBeGreaterThan(15)
    for (const line of body) expect(cubes, line).toContain(line)
  })

  it('its tile (its picture): gold tones, no glow, the facet lines the brightest', () => {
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
        // The facet lines the brightest.
        if (x === y || x + y === 15) expect(lum(p), `line ${x},${y}`).toBeGreaterThanOrEqual(0.9)
      }
    }
  })
})
