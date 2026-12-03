/**
 * blockFade.test.ts - blocks are seen as far as shards (owner, 2026-12-03:
 * "can we make the fade on blocks be less aggressive? you can see shards way
 * beyond the blocks that are grayed out").
 *
 * The story in numbers: the blocks had a fog of their own, black 60 blocks
 * from the eye, where the scene's fog (the shards') at the usual orbit is
 * clear to 79 render cells and black at 251. Now your own field takes the
 * scene's fog and the shards' headlamp, both by straight-line distance as
 * theirs are, and fades into the background only at the edge of the blocks
 * held round you, where no chunk coming or going is ever drawn. One program
 * for every chunk: a fade in the colour, no discard, nothing to compile
 * mid-play.
 */

import { describe, expect, it } from 'vitest'
import { Color, Vector3 } from 'three'
import { EDGE_FAR, EDGE_HIDES, EDGE_NEAR, FOG_FAR, FOG_NEAR, chunkDrawn, edgeShare, lightTexture, makeTerrainMaterial, rawColor } from '../terrainMaterial'
import { BG } from '../../lib/palette'
import { DRAW_RING } from '../../store/useTerrain'
import { fogFar, fogNear } from '../../scene/fog'
import { distanceShare } from '../../scene/headlamp'
import { LIGHT_SIDE } from '../../lib/terrain/light'

/** three's smoothstep, as the shader's fog takes it. */
const smooth = (a: number, b: number, x: number): number => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t) }

/** A shader with TV's cutaway taken out: what your own field compiles. */
const fieldOnly = (src: string): string => src.replace(/#ifdef TV_CUTAWAY[\s\S]*?#endif/g, '')

describe('the blocks fade as the shards do', () => {
  it('was black 60 blocks from the eye, where the shards at the usual orbit kept every bit of their colour', () => {
    // At 2^0 a render cell is a block. The usual orbit stands 26 cells back.
    expect(fogNear('orbit', 26)).toBe(79)
    expect(fogFar('orbit', 26)).toBe(251)
    expect(smooth(FOG_NEAR, FOG_FAR, 60)).toBe(1)
    expect(smooth(FOG_NEAR, FOG_FAR, 45)).toBeGreaterThan(0.6)
    // And the old lamp took half a block's colour 30 blocks off; the shards keep 93% however far.
    const oldLamp = (gib: number): number => 0.5 + 0.5 * Math.min(1, Math.max(0, 1 - gib / 30))
    expect(oldLamp(30)).toBe(0.5)
    expect(distanceShare(200, 26)).toBeGreaterThan(0.93)
  })

  it('takes the scene fog, the headlamp and the edge in your own field; TV keeps its own fog and no edge', () => {
    const made = makeTerrainMaterial()
    const u = made.material.uniforms
    // Before any frame (and in TV, which never sets them): TV's fog and colour, the old lamp, no edge within reach.
    expect(u.bg.value.toArray()).toEqual(rawColor(BG).toArray())
    expect([u.fogNear.value, u.fogFar.value, u.lampReach.value]).toEqual([FOG_NEAR, FOG_FAR, 0])
    expect(u.edgeNear.value).toBeGreaterThan(1e6)
    made.setReach({ fogNear: 79 * 8, fogFar: 251 * 8, lampReach: 26, edgeAt: new Vector3(1, 2, 3), fogColor: new Color(0, 0, 0) })
    expect([u.fogNear.value, u.fogFar.value, u.lampReach.value]).toEqual([632, 2008, 26])
    // Into the fog's black, as the shards go: no longer BG, which showed as a grey-blue shape.
    expect(u.bg.value.toArray()).toEqual([0, 0, 0])
    expect([u.edgeNear.value, u.edgeFar.value]).toEqual([EDGE_NEAR, EDGE_FAR])
    expect(u.edgeAt.value.toArray()).toEqual([1, 2, 3])
    made.setReach({ fogNear: 79, fogFar: 251, lampReach: null, edgeAt: new Vector3(), fogColor: new Color(0, 0, 0) })
    expect(u.lampReach.value).toBeLessThan(0)
    made.dispose()
  })

  it('measures the fog and the lamp straight out from the eye, as the scene fog and the headlamp do', () => {
    const made = makeTerrainMaterial()
    expect(made.material.vertexShader).toContain('vDist = length(mv.xyz);')
    expect(made.material.vertexShader).not.toContain('-mv.z')
    made.dispose()
  })
})

describe('one program for every chunk', () => {
  it('makes two materials and each chunk two more, all of one program: no variants, no defines, no discard in your field', () => {
    const made = makeTerrainMaterial()
    const tex = lightTexture(new Uint8Array(LIGHT_SIDE ** 3 * 4))
    const chunk = made.forChunk(tex, [1, 0, -1])
    expect(Object.keys(chunk).sort()).toEqual(['clearMaterial', 'material'])
    const all = [made.material, made.clearMaterial, chunk.material, chunk.clearMaterial]
    for (const m of all) {
      expect(m.vertexShader).toBe(made.material.vertexShader)
      expect(m.fragmentShader).toBe(made.material.fragmentShader)
      expect(Object.keys(m.defines ?? {})).toEqual([])
      // Every one reads the same edge and fog, by reference.
      expect(m.uniforms.edgeAt).toBe(made.material.uniforms.edgeAt)
      expect(m.uniforms.fogFar).toBe(made.material.uniforms.fogFar)
    }
    expect(fieldOnly(made.material.fragmentShader)).not.toContain('discard')
    chunk.material.dispose(); chunk.clearMaterial.dispose(); tex.dispose()
    made.dispose()
  })
})

describe('the edge of the blocks held round you', () => {
  it('fades into the background from 48 to 64 blocks, eased at both ends, as the shader does it', () => {
    const frag = made()
    expect(frag).toContain('smoothstep(edgeNear, edgeFar, max(edgeD.x, max(edgeD.y, edgeD.z)))')
    expect(frag).toContain('col = mix(col, bg, fog);')
    expect(edgeShare(0)).toBe(0)
    expect(edgeShare(EDGE_NEAR)).toBe(0)
    expect(edgeShare(52)).toBeCloseTo(0.15625)
    expect(edgeShare(56)).toBeCloseTo(0.5)
    expect(edgeShare(60)).toBeCloseTo(0.84375)
    expect(edgeShare(EDGE_FAR)).toBe(1)
    expect(edgeShare(90)).toBe(1)
    // Where a block stops hiding a shard from a tap: most of the way to the background.
    expect(edgeShare(EDGE_HIDES)).toBeGreaterThan(0.6)
    expect(EDGE_HIDES).toBeLessThan(EDGE_FAR)
  })

  it('ends no nearer than the blocks held: two chunks out from yours, so 64 blocks or more', () => {
    expect(EDGE_FAR).toBeLessThanOrEqual(DRAW_RING * 32)
    expect(EDGE_NEAR).toBeLessThan(EDGE_FAR)
  })

  it('never draws a chunk outside the ring held round you, wherever in your chunk you stand: one coming or going never pops', () => {
    for (const h of [0.5, 8.5, 16.5, 24.5, 31.5]) {
      for (const hy of [0.5, 31.5]) {
        const at: [number, number, number] = [h, hy, 31.5 - h]
        for (let x = -4; x <= 4; x++) for (let y = -4; y <= 4; y++) for (let z = -4; z <= 4; z++) {
          if (Math.max(Math.abs(x), Math.abs(y), Math.abs(z)) > DRAW_RING) expect(chunkDrawn([x, y, z], at)).toBe(false)
        }
        expect(chunkDrawn([0, 0, 0], at)).toBe(true)
      }
    }
  })

  it('draws a chunk with any of it nearer than 64 blocks, and not one wholly past', () => {
    expect(chunkDrawn([2, 0, 0], [16.5, 16.5, 16.5])).toBe(true)
    expect(chunkDrawn([3, 0, 0], [16.5, 16.5, 16.5])).toBe(false)
    expect(chunkDrawn([-2, 0, 0], [31.5, 16.5, 16.5])).toBe(true)
    expect(chunkDrawn([-3, 0, 0], [31.5, 16.5, 16.5])).toBe(false)
  })
})

/** The field's fragment shader. */
function made(): string {
  const m = makeTerrainMaterial()
  const src = m.material.fragmentShader
  m.dispose()
  return src
}
