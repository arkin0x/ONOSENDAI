/**
 * blockFade.test.ts - blocks are seen as far as shards (owner, 2026-12-03:
 * "can we make the fade on blocks be less aggressive? you can see shards way
 * beyond the blocks that are grayed out").
 *
 * The story in numbers: the blocks had a fog of their own, black 60 blocks
 * from the eye, where the scene's fog (the shards') at the usual orbit is
 * clear to 79 render cells and black at 251. Now your own field takes the
 * scene's fog and the shards' headlamp, and thins out only at the edge of the
 * blocks held round you, where no chunk coming or going is ever drawn.
 */

import { describe, expect, it } from 'vitest'
import { Vector3 } from 'three'
import { EDGE_FAR, EDGE_NEAR, FOG_FAR, FOG_NEAR, chunkSpan, edgeDress, makeTerrainMaterial } from '../terrainMaterial'
import { DRAW_RING } from '../../store/useTerrain'
import { fogFar, fogNear } from '../../scene/fog'
import { distanceShare } from '../../scene/headlamp'

/** three's smoothstep, as the shader's fog takes it. */
const smooth = (a: number, b: number, x: number): number => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t) }

describe('the blocks fade as the shards do', () => {
  it('was black 60 blocks from the eye, where the shards at the usual orbit kept every bit of their colour', () => {
    // At 2^0 a render cell is a block. The usual orbit stands 26 cells back.
    const shardsClear = fogNear('orbit', 26)
    expect(shardsClear).toBe(79)
    expect(fogFar('orbit', 26)).toBe(251)
    expect(smooth(FOG_NEAR, FOG_FAR, 60)).toBe(1)
    expect(smooth(FOG_NEAR, FOG_FAR, 45)).toBeGreaterThan(0.6)
    // And the old lamp took half a block's colour 30 blocks off; the shards keep 93% however far.
    const oldLamp = (gib: number): number => 0.5 + 0.5 * Math.min(1, Math.max(0, 1 - gib / 30))
    expect(oldLamp(30)).toBe(0.5)
    expect(distanceShare(200, 26)).toBeGreaterThan(0.93)
  })

  it('takes the scene fog and the headlamp in your own field, in blocks at any zoom', () => {
    const made = makeTerrainMaterial()
    const u = made.material.uniforms
    // Before any frame: TV's fog and the old lamp.
    expect([u.fogNear.value, u.fogFar.value, u.lampReach.value]).toEqual([FOG_NEAR, FOG_FAR, 0])
    made.setReach({ fogNear: 79 * 8, fogFar: 251 * 8, lampReach: 26, edgeAt: new Vector3(1, 2, 3) })
    expect([u.fogNear.value, u.fogFar.value, u.lampReach.value]).toEqual([632, 2008, 26])
    expect(u.edgeAt.value.toArray()).toEqual([1, 2, 3])
    made.setReach({ fogNear: 79, fogFar: 251, lampReach: null, edgeAt: new Vector3() })
    expect(u.lampReach.value).toBeLessThan(0)
    made.dispose()
  })

  it('keeps the plain program free of any discard; only the edge program thins, and every variant reads the same uniforms', () => {
    const made = makeTerrainMaterial()
    expect(made.material.defines?.EDGE_FADE).toBeUndefined()
    expect(made.clearMaterial.defines?.EDGE_FADE).toBeUndefined()
    expect(made.edgeMaterial.defines?.EDGE_FADE).toBe('')
    expect(made.clearEdgeMaterial.defines?.EDGE_FADE).toBe('')
    // The discard is only compiled in under EDGE_FADE (TV's cutaway has its own).
    const src = made.material.fragmentShader
    const edgeBlock = src.slice(src.indexOf('void main() {\n#ifdef EDGE_FADE'), src.indexOf('#endif', src.indexOf('void main() {\n#ifdef EDGE_FADE')))
    expect(edgeBlock).toContain('discard')
    expect(made.clearEdgeMaterial.transparent).toBe(true)
    expect(made.clearEdgeMaterial.depthWrite).toBe(false)
    made.setReach({ fogNear: 1, fogFar: 2, lampReach: 3, edgeAt: new Vector3(4, 5, 6) })
    for (const m of [made.edgeMaterial, made.clearEdgeMaterial]) {
      expect(m.uniforms.fogFar.value).toBe(2)
      expect(m.uniforms.edgeAt.value.toArray()).toEqual([4, 5, 6])
    }
    expect(made.clearEdgeMaterial.uniforms.seeThrough.value).toBe(1)
    made.dispose()
  })
})

describe('the edge of the blocks held round you', () => {
  it('ends no nearer than the blocks held: two chunks out from yours, so 64 blocks or more', () => {
    expect(EDGE_FAR).toBeLessThanOrEqual(DRAW_RING * 32)
    expect(EDGE_NEAR).toBeLessThan(EDGE_FAR)
  })

  it('never draws a chunk outside the ring held round you, wherever in your chunk you stand: one coming or going never pops', () => {
    for (const h of [0.5, 8.5, 16.5, 24.5, 31.5]) {
      for (const hy of [0.5, 31.5]) {
        const at: [number, number, number] = [h, hy, 31.5 - h]
        for (let x = -4; x <= 4; x++) for (let y = -4; y <= 4; y++) for (let z = -4; z <= 4; z++) {
          const held = Math.max(Math.abs(x), Math.abs(y), Math.abs(z)) <= DRAW_RING
          if (!held) expect(edgeDress([x, y, z], at)).toBe('gone')
        }
      }
    }
  })

  it('draws your own chunk plain, a chunk reaching into the band thinning, and one wholly past it not at all', () => {
    const at: [number, number, number] = [16.5, 16.5, 16.5]
    expect(edgeDress([0, 0, 0], at)).toBe('plain')
    expect(chunkSpan([1, 0, 0], at)).toEqual({ near: 15.5, far: 47.5 })
    expect(edgeDress([1, 0, 0], at)).toBe('plain')
    expect(edgeDress([2, 0, 0], at)).toBe('edge')
    expect(edgeDress([3, 0, 0], at)).toBe('gone')
    // Standing at your chunk's far side, the second chunk behind you is still held, and still in reach at its near face.
    expect(edgeDress([2, 0, 0], [31.5, 16.5, 16.5])).toBe('edge')
    expect(edgeDress([-2, 0, 0], [31.5, 16.5, 16.5])).toBe('edge')
    expect(edgeDress([-3, 0, 0], [31.5, 16.5, 16.5])).toBe('gone')
  })
})
