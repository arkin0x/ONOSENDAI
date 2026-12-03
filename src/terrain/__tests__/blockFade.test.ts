/**
 * blockFade.test.ts - blocks are seen as far as shards (owner, 2026-12-03:
 * "can we make the fade on blocks be less aggressive? you can see shards way
 * beyond the blocks that are grayed out").
 *
 * The story in numbers: the blocks had a fog of their own, black 60 blocks
 * from the eye, where the scene's fog (the shards') at the usual orbit is
 * clear to 79 render cells and black at 251. Now your own field takes the
 * scene's fog, its colour and the shards' headlamp, by straight-line distance
 * as theirs are, and at the edge of the blocks held round you the blocks drop
 * out a few at a time in the vertex shader: one program, no discard, no
 * blending, and a tap meets exactly what is drawn.
 */

import { describe, expect, it } from 'vitest'
import { Color, Vector3 } from 'three'
import {
  EDGE_DIM, EDGE_FAR, EDGE_HASH, EDGE_HASH_GLSL, EDGE_NEAR, FOG_FAR, FOG_NEAR, blockDropped, chunkDrawn, chunkFold, edgeHash, edgeShare, groupDropped, lightTexture, makeTerrainMaterial, rawColor,
} from '../terrainMaterial'
import { BG } from '../../lib/palette'
import { DRAW_RING } from '../../store/useTerrain'
import { fogFar, fogNear } from '../../scene/fog'
import { distanceShare } from '../../scene/headlamp'
import { LIGHT_SIDE } from '../../lib/terrain/light'
import { DROP_GROUP, FLOATS_PER_VERTEX, meshChunk, type Borders } from '../../lib/terrain/mesh'
import { idx } from '../../lib/terrain/coords'
import { tileTable } from '../../lib/terrain/blocks'

/** three's smoothstep, as the shader's fog takes it. */
const smooth = (a: number, b: number, x: number): number => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t) }

/** A shader with TV's cutaway taken out: what your own field compiles. */
const fieldOnly = (src: string): string => src.replace(/#ifdef TV_CUTAWAY[\s\S]*?#endif/g, '')

/** The GLSL hash run as written: its two lines turned into JavaScript word for word (GLSL's mod is x - y floor(x / y)). */
function glslHash(): (x: number, y: number, z: number) => number {
  const body = EDGE_HASH_GLSL.slice(EDGE_HASH_GLSL.indexOf('{') + 1, EDGE_HASH_GLSL.lastIndexOf('}'))
    .replace(/float /g, 'let ').replace(/g\.x/g, 'gx').replace(/g\.y/g, 'gy').replace(/g\.z/g, 'gz')
  // eslint-disable-next-line no-new-func
  return new Function('gx', 'gy', 'gz', `const mod = (x, y) => Math.fround(x - y * Math.floor(Math.fround(x / y))); ${body}`) as (x: number, y: number, z: number) => number
}

const field = (): ReturnType<typeof makeTerrainMaterial> => makeTerrainMaterial()
const reachOf = (over: Partial<Parameters<ReturnType<typeof makeTerrainMaterial>['setReach']>[0]> = {}) => ({ fogNear: 79, fogFar: 251, fogColor: new Color(0, 0, 0), lampReach: 26, youCell: new Vector3(), ...over })

describe('the blocks fade as the shards do', () => {
  it('was black 60 blocks from the eye, where the shards at the usual orbit kept every bit of their colour', () => {
    expect(fogNear('orbit', 26)).toBe(79)
    expect(fogFar('orbit', 26)).toBe(251)
    expect(smooth(FOG_NEAR, FOG_FAR, 60)).toBe(1)
    expect(smooth(FOG_NEAR, FOG_FAR, 45)).toBeGreaterThan(0.6)
    const oldLamp = (gib: number): number => 0.5 + 0.5 * Math.min(1, Math.max(0, 1 - gib / 30))
    expect(oldLamp(30)).toBe(0.5)
    expect(distanceShare(200, 26)).toBeGreaterThan(0.93)
  })

  it('takes the scene fog, its colour, the headlamp and you in your own field; TV keeps its own and never drops', () => {
    const made = field()
    const u = made.material.uniforms
    expect([u.fogNear.value, u.fogFar.value, u.lampReach.value]).toEqual([FOG_NEAR, FOG_FAR, 0])
    expect(u.bg.value.toArray()).toEqual(rawColor(BG).toArray())
    expect(u.edgeNear.value).toBeGreaterThan(1e6)
    made.setReach(reachOf({ fogNear: 79 * 8, fogFar: 251 * 8, youCell: new Vector3(1.5, 2.5, 3.5) }))
    expect([u.fogNear.value, u.fogFar.value, u.lampReach.value]).toEqual([632, 2008, 26])
    // Into the fog's black, as the shards go: no longer BG, which showed as a grey-blue shape.
    expect(u.bg.value.toArray()).toEqual([0, 0, 0])
    expect([u.edgeNear.value, u.edgeFar.value]).toEqual([EDGE_NEAR, EDGE_FAR])
    expect(u.youCell.value.toArray()).toEqual([1.5, 2.5, 3.5])
    made.setReach(reachOf({ lampReach: null }))
    expect(u.lampReach.value).toBeLessThan(0)
    made.dispose()
  })

  it('measures the fog and the lamp straight out from the eye, as the scene fog and the headlamp do', () => {
    const made = field()
    expect(made.material.vertexShader).toContain('vDist = length(mv.xyz);')
    expect(made.material.vertexShader).not.toContain('-mv.z')
    made.dispose()
  })
})

describe('one program for every chunk', () => {
  it('makes two materials and each chunk two more, lit or not, all of one program: no variants, no defines, no discard, no blending of solid blocks', () => {
    const made = field()
    const tex = lightTexture(new Uint8Array(LIGHT_SIDE ** 3 * 4))
    const lit = made.forChunk(tex, [1, 0, -1])
    const plain = made.forChunk(null, [0, 0, 0])
    expect(Object.keys(lit).sort()).toEqual(['clearMaterial', 'material'])
    const all = [made.material, made.clearMaterial, lit.material, lit.clearMaterial, plain.material, plain.clearMaterial]
    for (const m of all) {
      expect(m.vertexShader).toBe(made.material.vertexShader)
      expect(m.fragmentShader).toBe(made.material.fragmentShader)
      expect(Object.keys(m.defines ?? {})).toEqual([])
      expect(m.uniforms.youCell).toBe(made.material.uniforms.youCell)
      expect(m.uniforms.fogFar).toBe(made.material.uniforms.fogFar)
    }
    for (const m of [made.material, lit.material, plain.material]) expect(m.transparent).toBe(false)
    expect(plain.material.uniforms.chunkAt.value.toArray()).toEqual([0, 0, 0])
    expect(lit.material.uniforms.chunkAt.value.toArray()).toEqual([32, 0, -32])
    expect(fieldOnly(made.material.fragmentShader)).not.toContain('discard')
    expect(made.material.vertexShader).not.toContain('discard')
    for (const m of [lit.material, lit.clearMaterial, plain.material, plain.clearMaterial]) m.dispose()
    tex.dispose(); made.dispose()
  })
})

describe('the drop hash', () => {
  it('is pinned: its table and a few of its answers', () => {
    expect(EDGE_HASH).toEqual({ fold: [61, 59, 53], terms: [[13, 2, 0, 0], [31, 1, 1, 0], [7, 0, 2, 0], [17, 0, 0, 2], [23, 1, 0, 1], [11, 0, 1, 1], [41, 1, 0, 0], [5, 0, 1, 0], [29, 0, 0, 1]], modulus: 251 })
    expect(edgeHash(0, 0, 0)).toBe(0)
    expect(edgeHash(1, 0, 0)).toBeCloseTo(54 / 251)
    expect(edgeHash(-1, 0, 0)).toBe(edgeHash(60, 0, 0))
    expect(edgeHash(61, 59, 53)).toBe(edgeHash(0, 0, 0))
  })

  it('is the shader\'s, word for word: the vertex shader holds it, and run as written it gives the same share everywhere', () => {
    const made = field()
    expect(made.material.vertexShader).toContain(EDGE_HASH_GLSL)
    expect(made.material.vertexShader).toContain('edgeNear + (edgeFar - edgeNear) * edgeHash(g)')
    expect(made.material.vertexShader).toContain('vec3 g = chunkFold + inChunk;')
    made.dispose()
    const gl = glslHash()
    // The shader hashes the chunk's folded first group plus the group within the chunk (0 to 7); here the group's own place.
    const check = (off: [number, number, number], inChunk: [number, number, number]): void => {
      const f = chunkFold(off)
      const own = off.map((o, i) => 8 * o + inChunk[i]) as [number, number, number]
      expect(gl(f[0] + inChunk[0], f[1] + inChunk[1], f[2] + inChunk[2])).toBeCloseTo(edgeHash(...own), 6)
    }
    for (let x = -9; x <= 9; x += 2) for (let z = -9; z <= 9; z += 3) for (const i of [0, 3, 7]) check([x, -1, z], [i, 7 - i, (i * 5) % 8])
    // Large field offsets too: a field reaches 2^30 blocks from its origin before it starts again.
    for (const big of [2 ** 20 + 3, -(2 ** 24) - 5, 2 ** 25 - 1]) check([big, -big, big], [7, 0, 4])
  })

  it('keeps every step a whole number under 2^24, so float32 adds no error', () => {
    let most = 0
    for (const [k, pa, pb, pc] of EDGE_HASH.terms) most += k * 60 ** pa * 58 ** pb * 52 ** pc
    expect(most).toBeLessThan(2 ** 24)
  })

  it('spreads the groups across the band: about as many drop in each quarter of it', () => {
    const quarters = [0, 0, 0, 0]
    for (let x = 0; x < 40; x++) for (let z = 0; z < 40; z++) quarters[Math.floor(edgeHash(x, 3, z) * 4)]++
    for (const q of quarters) expect(q).toBeGreaterThan(250)
  })
})

describe('the edge of the blocks held round you', () => {
  it('dims toward the fog across the band, eased, never past EDGE_DIM, so no block reads as a black shape before it drops', () => {
    expect(edgeShare(EDGE_NEAR)).toBe(0)
    expect(edgeShare(56)).toBeCloseTo(EDGE_DIM * 0.5)
    expect(edgeShare(EDGE_FAR)).toBeCloseTo(EDGE_DIM)
    expect(edgeShare(90)).toBeCloseTo(EDGE_DIM)
    expect(EDGE_DIM).toBeLessThanOrEqual(0.6)
    const made = field()
    expect(made.material.fragmentShader).toContain(`${EDGE_DIM.toFixed(2)} * smoothstep(edgeNear, edgeFar, max(edgeD.x, max(edgeD.y, edgeD.z)))`)
    made.dispose()
  })

  it('keeps every group whose centre is within 48 blocks, and drops every one past 64', () => {
    const you: [number, number, number] = [10.5, 20.5, -5.5]
    for (let x = -24; x <= 24; x++) for (let z = -24; z <= 24; z++) {
      const g: [number, number, number] = [x, 5, z]
      let d = 0
      for (let i = 0; i < 3; i++) d = Math.max(d, Math.abs((g[i] + 0.5) * DROP_GROUP - you[i]))
      if (d <= EDGE_NEAR) expect(groupDropped(g, you)).toBe(false)
      if (d >= EDGE_FAR) expect(groupDropped(g, you)).toBe(true)
    }
  })

  it('never draws a block of a chunk outside the ring held round you: every one of its groups is dropped, and the chunk is not drawn', () => {
    for (const h of [0.5, 8.5, 16.5, 31.5]) {
      const at: [number, number, number] = [h, 31.5 - h, h]
      for (let x = -3; x <= 3; x++) for (let z = -3; z <= 3; z++) {
        if (Math.max(Math.abs(x), Math.abs(z)) <= DRAW_RING) continue
        expect(chunkDrawn([x, 0, z], at)).toBe(false)
        for (let i = 0; i < 32; i += 3) for (let k = 0; k < 32; k += 3) expect(blockDropped([32 * x + i, 13, 32 * z + k], at)).toBe(true)
      }
      expect(chunkDrawn([0, 0, 0], at)).toBe(true)
    }
    expect(EDGE_FAR).toBeLessThanOrEqual(DRAW_RING * 32)
  })

  it('drops a block by its group: the four blocks of a group go together', () => {
    const you: [number, number, number] = [0.5, 0.5, 0.5]
    for (let x = 0; x < 80; x += 4) {
      const g = blockDropped([x, 0, 0], you)
      for (let i = 1; i < DROP_GROUP; i++) expect(blockDropped([x + i, 0, 0], you)).toBe(g)
    }
  })
})

describe('the mesh carries each rectangle\'s group', () => {
  it('never merges a rectangle across a group line, and every corner of one names the same group', () => {
    // A floor of one kind over the whole chunk: merged freely it is one rectangle on top.
    const blocks = new Uint8Array(32 ** 3)
    for (let z = 0; z < 32; z++) for (let x = 0; x < 32; x++) blocks[idx(x, 0, z)] = 1
    const none: Borders = [null, null, null, null, null, null]
    const m = meshChunk(blocks, none, tileTable())
    // Top and bottom: 8 by 8 groups each.
    const flat = (m.vertices.length / FLOATS_PER_VERTEX) / 4
    expect(flat).toBeGreaterThanOrEqual(2 * 64)
    for (let q = 0; q < flat; q++) {
      const groups = new Set<number>()
      const lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity]
      for (let c = 0; c < 4; c++) {
        const o = (q * 4 + c) * FLOATS_PER_VERTEX
        groups.add(Math.floor(m.vertices[o + 3] / 256))
        for (let a = 0; a < 3; a++) { lo[a] = Math.min(lo[a], m.vertices[o + a]); hi[a] = Math.max(hi[a], m.vertices[o + a]) }
      }
      expect(groups.size).toBe(1)
      // The group named is the one the rectangle's blocks lie in: its middle, half a block back into the block from the face.
      const gi = [...groups][0]
      const g = [gi % 8, Math.floor(gi / 8) % 8, Math.floor(gi / 64)]
      const face = m.vertices[q * 4 * FLOATS_PER_VERTEX + 4]
      for (let a = 0; a < 3; a++) {
        const back = a === Math.floor(face / 2) ? (face % 2 ? -0.5 : 0.5) : 0
        expect(Math.floor(((lo[a] + hi[a]) / 2 + back) / DROP_GROUP)).toBe(g[a])
        expect(hi[a] - lo[a]).toBeLessThanOrEqual(DROP_GROUP)
      }
      // And the tile under it is untouched.
      expect(m.vertices[q * 4 * FLOATS_PER_VERTEX + 3] % 256).toBeLessThan(256)
    }
  })
})
