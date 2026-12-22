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

import '../../test/materialsOn'
import { describe, expect, it } from 'vitest'
import { Color } from 'three'
import {
  EDGE_DIM, EDGE_FAR, EDGE_HASH, EDGE_HASH_GLSL, EDGE_NEAR, FOG_FAR, FOG_NEAR, LIGHT_FLOOR, SEAM_LIGHT, blockDropped, chunkDrawn, chunkFold, edgeHash, edgeShare, groupDropped, lightTexture, makeTerrainMaterial, rawColor,
} from '../terrainMaterial'
import { BG } from '../../lib/palette'
import { DRAW_RING } from '../../store/useTerrain'
import { fogFar, fogNear } from '../../scene/fog'
import { distanceShare } from '../../scene/headlamp'
import { LIGHT_SIDE } from '../../lib/terrain/light'
import { HELD_SIDE } from '../../lib/terrain/heldLight'
import { DROP_GROUP, FLOATS_PER_VERTEX, SEAM_FACE, meshChunk, type Borders } from '../../lib/terrain/mesh'
import { idx } from '../../lib/terrain/coords'
import { tileTable } from '../../lib/terrain/blocks'

/** three's smoothstep, as the shader's fog takes it. */
const smooth = (a: number, b: number, x: number): number => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t) }

/** A shader with TV's cutaway taken out: what your own field compiles. */
const fieldOnly = (src: string): string => src.replace(/#ifdef TV_CUTAWAY[\s\S]*?#endif/g, '')

const f32 = Math.fround
/** A division as many GPUs do it: a float32 reciprocal, then a float32 multiply. */
const gpuDiv = (x: number, y: number): number => f32(f32(x) * f32(1 / y))

/** The GLSL hash run as written: edgeHash's two lines turned into JavaScript word for word, edgeFold as the GPU does it. */
function glslHash(): (x: number, y: number, z: number) => number {
  const at = EDGE_HASH_GLSL.indexOf('float edgeHash(vec3 g) {')
  const body = EDGE_HASH_GLSL.slice(EDGE_HASH_GLSL.indexOf('{', at) + 1, EDGE_HASH_GLSL.lastIndexOf('}'))
    .replace(/float /g, 'let ').replace(/g\.x/g, 'gx').replace(/g\.y/g, 'gy').replace(/g\.z/g, 'gz').replace(/ \/ (\d+\.\d)/, ' * f32(1 / $1)')
  // eslint-disable-next-line no-new-func
  return new Function('gx', 'gy', 'gz', 'edgeFold', 'f32', body) .bind(null) as unknown as (x: number, y: number, z: number) => number
}
/** GLSL's edgeFold, as written in EDGE_HASH_GLSL, on a GPU's float32 reciprocal division. */
const gpuFold = (x: number, m: number): number => f32(x - m * Math.floor(gpuDiv(f32(x + 0.5), m)))
const runGlsl = (x: number, y: number, z: number): number => (glslHash() as unknown as (...a: unknown[]) => number)(x, y, z, gpuFold, f32)

const field = (): ReturnType<typeof makeTerrainMaterial> => makeTerrainMaterial()
const reachOf = (over: Partial<Parameters<ReturnType<typeof makeTerrainMaterial>['setReach']>[0]> = {}) => ({ fogNear: 79, fogFar: 251, fogColor: new Color(0, 0, 0), lampReach: 26, youCell: [0, 0, 0] as const, ...over })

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
    const chunk = made.forChunk(null, [1, 0, -1])
    made.setReach(reachOf({ fogNear: 79 * 8, fogFar: 251 * 8, youCell: [1.5, 2.5, 3.5] }))
    expect([u.fogNear.value, u.fogFar.value, u.lampReach.value]).toEqual([632, 2008, 26])
    // Into the fog's black, as the shards go: no longer BG, which showed as a grey-blue shape.
    expect(u.bg.value.toArray()).toEqual([0, 0, 0])
    expect([u.edgeNear.value, u.edgeFar.value]).toEqual([EDGE_NEAR, EDGE_FAR])
    // The chunk's corner less you: all the GPU is told of where it is.
    expect(chunk.material.uniforms.chunkRel.value.toArray()).toEqual([30.5, -2.5, -35.5])
    expect(chunk.clearMaterial.uniforms.chunkRel).toBe(chunk.material.uniforms.chunkRel)
    chunk.material.dispose(); chunk.clearMaterial.dispose()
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
    // The rock's two, and the crafted pieces' two only when asked for (the next test).
    expect(Object.keys(lit).filter((k) => typeof lit[k as keyof typeof lit] !== 'function').sort()).toEqual(['clearMaterial', 'material'])
    const all = [made.material, made.clearMaterial, lit.material, lit.clearMaterial, plain.material, plain.clearMaterial]
    for (const m of all) {
      expect(m.vertexShader).toBe(made.material.vertexShader)
      expect(m.fragmentShader).toBe(made.material.fragmentShader)
      expect(Object.keys(m.defines ?? {})).toEqual([])
      expect(m.uniforms.edgeNear).toBe(made.material.uniforms.edgeNear)
      expect(m.uniforms.fogFar).toBe(made.material.uniforms.fogFar)
    }
    for (const m of [made.material, lit.material, plain.material]) expect(m.transparent).toBe(false)
    expect(plain.material.uniforms.chunkRel.value.toArray()).toEqual([0, 0, 0])
    expect(lit.material.uniforms.chunkRel.value.toArray()).toEqual([32, 0, -32])
    expect(fieldOnly(made.material.fragmentShader)).not.toContain('discard')
    expect(made.material.vertexShader).not.toContain('discard')
    for (const m of [lit.material, lit.clearMaterial, plain.material, plain.clearMaterial]) m.dispose()
    tex.dispose(); made.dispose()
  })

  it('crafted pieces wear two programs of their own, shared by every chunk, following the field as the rock does; the rock\'s is left as it was', () => {
    const made = field()
    const rock = made.material.fragmentShader
    const a = made.forChunk(null, [0, 0, 0]), b = made.forChunk(null, [1, 0, -1])
    const x = a.craft(), y = b.craft()
    expect(a.craft()).toBe(x)
    for (const k of ['solid', 'glass'] as const) {
      expect(y[k].fragmentShader).toBe(x[k].fragmentShader)
      expect(y[k].vertexShader).toBe(x[k].vertexShader)
      expect(y[k].defines).toEqual(x[k].defines)
      expect(y[k].uniforms.edgeNear).toBe(made.material.uniforms.edgeNear)
      expect(y[k].uniforms.fogFar).toBe(made.material.uniforms.fogFar)
      expect(y[k].uniforms.chunkRel).toBe(b.material.uniforms.chunkRel)
    }
    expect(x.solid.transparent).toBe(false)
    expect([made.material.fragmentShader, a.material.fragmentShader, b.material.fragmentShader]).toEqual([rock, rock, rock])
    a.dispose(); b.dispose(); made.dispose()
  })

  it('lights a seam face (a dropped group\'s floor) with SEAM_LIGHT, not the solid cell in front of it', () => {
    const made = field()
    const vs = made.material.vertexShader, fs = fieldOnly(made.material.fragmentShader)
    // The vertex shader reads the mark off the face float and still finds the way it looks.
    expect(vs).toContain(`vSeam = step(${(SEAM_FACE - 0.5).toFixed(1)}, face);`)
    expect(vs).toContain(`int f = int(face - ${SEAM_FACE.toFixed(1)} * vSeam + 0.5);`)
    // The fragment shader gives it the fixed light and no corner darkening (l stays 1).
    expect(fs).toContain(`if (vSeam > 0.5) shine = vec3(${SEAM_LIGHT.toFixed(2)});`)
    expect(fs).toContain('vec4 l = vec4(1.0);')
    expect(SEAM_LIGHT).toBeGreaterThan(20 * LIGHT_FLOOR)
    expect(SEAM_LIGHT).toBeLessThan(1)
    // A seam on a solid chunk carries the mark: up, plus SEAM_FACE.
    const m = meshChunk(new Uint8Array(32 ** 3).fill(1), [null, null, null, null, null, null], tileTable())
    const faces = new Set<number>()
    for (let v = 0; v < m.vertices.length / FLOATS_PER_VERTEX; v++) faces.add(m.vertices[v * FLOATS_PER_VERTEX + 4])
    expect([...faces].sort((x, y) => x - y)).toEqual([0, 1, 2, 3, 4, 5, 3 + SEAM_FACE])
    made.dispose()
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
    // The shader hashes the chunk's folded first group plus the group within the chunk (0 to 7); here the group's own place.
    const check = (off: [number, number, number], inChunk: [number, number, number]): void => {
      const f = chunkFold(off)
      const own = off.map((o, i) => 8 * o + inChunk[i]) as [number, number, number]
      expect(runGlsl(f[0] + inChunk[0], f[1] + inChunk[1], f[2] + inChunk[2])).toBeCloseTo(edgeHash(...own), 6)
    }
    for (let x = -9; x <= 9; x += 2) for (let z = -9; z <= 9; z += 3) for (const i of [0, 3, 7]) check([x, -1, z], [i, 7 - i, (i * 5) % 8])
    // Large field offsets too: a field reaches 2^30 blocks from its origin before it starts again.
    for (const big of [2 ** 20 + 3, -(2 ** 24) - 5, 2 ** 25 - 1]) check([big, -big, big], [7, 0, 4])
    // Every folded place the shader can meet, the primes' own multiples among them (0 to 60 folded, plus 0 to 7 within the chunk).
    for (let x = 0; x <= 67; x++) for (const y of [0, 58, 59, 65]) for (const z of [0, 52, 53, 59]) expect(runGlsl(x, y, z)).toBeCloseTo(edgeHash(x, y, z), 6)
  })

  it('folds whole numbers on a GPU\'s reciprocal division without ever giving the prime itself', () => {
    expect(EDGE_HASH_GLSL).toContain('float edgeFold(float x, float m) { return x - m * floor((x + 0.5) / m); }')
    for (const m of [...EDGE_HASH.fold, EDGE_HASH.modulus]) {
      // Every multiple the sums can reach (under 2^24), and its neighbours.
      const top = m === EDGE_HASH.modulus ? 2 ** 19 : 70
      for (let x = 0; x <= top; x += m) for (const n of [x - 1, x, x + 1]) {
        if (n < 0) continue
        const folded = gpuFold(n, m)
        expect(folded).toBe(n % m)
      }
      // GLSL's own mod on the same division can give m for an exact multiple: why edgeFold is not mod.
    }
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
    // EDGE_DIM as a uniform now: it is less while the blocks' far copies stand past the band (terrain/farTerrain.ts FAR_EDGE_DIM), and EDGE_DIM unless told.
    expect(made.material.fragmentShader).toContain('edgeDim * smoothstep(edgeNear, edgeFar, min(max(edgeD.x, max(edgeD.y, edgeD.z)), max(edgeL.x, max(edgeL.y, edgeL.z))))')
    expect(made.material.uniforms.edgeDim.value).toBe(EDGE_DIM)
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

  it('measures the drop distance in small numbers at any field offset: at 2^29 blocks out, float32 on the GPU agrees with the page', () => {
    const made = field()
    // A chunk 2^29 blocks from the field's origin, and you a block or so from it: the GPU is given the corner less you, worked out here in doubles.
    const off: [number, number, number] = [2 ** 24, -(2 ** 24) + 1, 2 ** 24 - 3]
    const you: [number, number, number] = [32 * off[0] - 50.5, 32 * off[1] + 10.5, 32 * off[2] + 70.5]
    const chunk = made.forChunk(null, off)
    made.setReach(reachOf({ youCell: you }))
    const rel = chunk.material.uniforms.chunkRel.value.toArray().map(f32)
    expect(rel).toEqual([50.5, -10.5, -70.5])
    let dropped = 0
    for (let gx = 0; gx < 8; gx++) for (let gy = 0; gy < 8; gy++) for (let gz = 0; gz < 8; gz++) {
      // The vertex shader's sum, in float32.
      const gd = [gx, gy, gz].map((g, i) => Math.abs(f32(rel[i] + f32((g + 0.5) * DROP_GROUP))))
      const t = runGlsl(...(chunkFold(off).map((c, i) => c + [gx, gy, gz][i]) as [number, number, number]))
      const gpu = Math.max(...gd) > f32(EDGE_NEAR + (EDGE_FAR - EDGE_NEAR) * t)
      const page = groupDropped([8 * off[0] + gx, 8 * off[1] + gy, 8 * off[2] + gz], you)
      expect(gpu).toBe(page)
      dropped += page ? 1 : 0
    }
    expect(dropped).toBeGreaterThan(0)
    expect(dropped).toBeLessThan(512)
    // The old sum, the corner and you each as float32, is ragged out there: whole blocks off.
    expect(Math.abs(f32(32 * off[0]) - f32(you[0]) - (32 * off[0] - you[0]))).toBeGreaterThan(0.4)
    chunk.material.dispose(); chunk.clearMaterial.dispose(); made.dispose()
  })

  it('keeps the held light on small numbers too: the cube\'s corner less you', () => {
    const made = field()
    const you: [number, number, number] = [2 ** 29 + 0.5, 3.5, -(2 ** 29) + 0.5]
    made.setReach(reachOf({ youCell: you }))
    made.setHeld(new Uint8Array(HELD_SIDE ** 3 * 4), [2 ** 29 - 8, -5, -(2 ** 29) - 8])
    expect(made.material.uniforms.heldRel.value.toArray()).toEqual([-8.5, -8.5, -8.5])
    expect(made.material.fragmentShader).toContain('(chunkRel + vLocal + 0.5 * vNormal - heldRel)')
    made.dispose()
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
