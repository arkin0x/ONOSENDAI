/**
 * lookCentre.test.ts - where a third-person camera looks, as a second centre
 * for your field (owner, 2026-12-03: "if I rotate a very zoomed out view, I
 * can see the back of a chunk where blocks aren't loaded"): taken only when
 * far from you, let go with a chunk of give; the chunks held round it capped
 * and nearest first, let go with hysteresis; and the edge band, the cull and
 * the tap rule measured from the nearer of the two centres, the shader and
 * the page agreeing.
 */

import { afterEach, describe, expect, it } from 'vitest'
import { Color } from 'three'
import {
  LOOK_FAR_CHUNKS, LOOK_KEEP_CHUNKS, LOOK_KEPT_MAX, LOOK_LINGER_MS, LOOK_MAX_CHUNKS, LOOK_REST_MS, LOOK_RING, chunksApart, cursorLeads, lookCentre, lookKeeps, lookPending, lookRing, noteLook, offApart, resetLook, type LookHeld,
} from '../lookCentre'
import { EDGE_FAR, EDGE_HASH_GLSL, EDGE_NEAR, blockDropped, chunkDrawn, chunkFold, groupDropped, makeTerrainMaterial } from '../terrainMaterial'
import { DROP_GROUP } from '../../lib/terrain/mesh'
import type { Position } from '../../lib/space'

const at = (cx: number, cy: number, cz: number, inside = 7n): Position => ({ x: BigInt(32 * cx) + inside, y: BigInt(32 * cy) + inside, z: BigInt(32 * cz) + inside })
const HEAD = at(1000, 1000, 1000)

afterEach(() => resetLook())

describe('the look centre', () => {
  let t = 0
  /** The target held where it is for LOOK_REST_MS: what noteLook says once it has rested. */
  const rest = (target: Position | null, plane = 0): boolean => {
    noteLook(target, HEAD, plane, t)
    t += LOOK_REST_MS
    return noteLook(target, HEAD, plane, t)
  }

  it('is taken only when the camera looks LOOK_FAR_CHUNKS chunks or more from your head, and moves with it', () => {
    expect(LOOK_FAR_CHUNKS).toBe(2)
    expect(rest(at(1001, 1000, 1000))).toBe(false)
    expect(lookCentre(0)).toBeNull()
    expect(rest(at(1002, 1000, 1000))).toBe(true)
    expect(lookCentre(0)).toEqual(at(1002, 1000, 1000))
    // Within the same chunk: followed at once, with no change to follow.
    expect(noteLook(at(1002, 1000, 1000, 20n), HEAD, 0, t)).toBe(false)
    expect(lookCentre(0)).toEqual(at(1002, 1000, 1000, 20n))
    expect(lookPending()).toBe(false)
    // Into another chunk: followed once rested there.
    expect(rest(at(1003, 1000, 1000))).toBe(true)
    expect(lookCentre(0)).toEqual(at(1003, 1000, 1000))
    // Another plane's is no centre here.
    expect(lookCentre(1)).toBeNull()
  })

  it('waits LOOK_REST_MS for the target to rest: a hop\'s glide or a fast fly loads nothing on the way', () => {
    expect(LOOK_REST_MS).toBeGreaterThan(0)
    // A glide: the target slides chunk by chunk toward your head, a frame or two in each chunk.
    for (let c = 1009; c > 1000; c--) {
      expect(noteLook(at(c, 1000, 1000), HEAD, 0, t)).toBe(false)
      t += 16
    }
    expect(lookCentre(0)).toBeNull()
    // Landed by your head: nothing was taken and nothing waits.
    expect(noteLook(at(1000, 1000, 1000), HEAD, 0, t)).toBe(false)
    expect(lookPending()).toBe(false)
    // Rests far off, but not long enough yet: still waiting.
    noteLook(at(1006, 1000, 1000), HEAD, 0, t)
    expect(noteLook(at(1006, 1000, 1000, 3n), HEAD, 0, t + LOOK_REST_MS - 1)).toBe(false)
    expect(lookPending()).toBe(true)
    expect(noteLook(at(1006, 1000, 1000, 3n), HEAD, 0, t + LOOK_REST_MS)).toBe(true)
    expect(lookCentre(0)).toEqual(at(1006, 1000, 1000, 3n))
    t += LOOK_REST_MS
    // Flying on through chunks: the centre stays where it rested until the target rests again.
    for (let c = 1007; c < 1015; c++) {
      expect(noteLook(at(c, 1000, 1000), HEAD, 0, t)).toBe(false)
      t += 50
    }
    expect(lookCentre(0)).toEqual(at(1006, 1000, 1000, 3n))
    expect(rest(at(1015, 1000, 1000))).toBe(true)
    expect(lookCentre(0)).toEqual(at(1015, 1000, 1000))
  })

  it('keeps a chunk of give on the way back: let go only once the target is back in your head\'s chunk (and rested)', () => {
    rest(at(1002, 1000, 1000))
    expect(rest(at(1001, 1000, 1000))).toBe(true)
    expect(lookCentre(0)).toEqual(at(1001, 1000, 1000))
    expect(noteLook(at(1000, 1000, 1000, 30n), HEAD, 0, t)).toBe(false)
    expect(lookCentre(0)).toEqual(at(1001, 1000, 1000))
    expect(rest(at(1000, 1000, 1000, 30n))).toBe(true)
    expect(lookCentre(0)).toBeNull()
  })

  it('is let go at once with no target (first-person WALK, no field drawn)', () => {
    rest(at(1005, 1000, 1000))
    expect(noteLook(null, HEAD, 0, t)).toBe(true)
    expect(lookCentre(0)).toBeNull()
    expect(noteLook(null, HEAD, 0, t)).toBe(false)
    // A wait in progress goes too.
    noteLook(at(1005, 1000, 1000), HEAD, 0, t)
    expect(lookPending()).toBe(true)
    noteLook(null, HEAD, 0, t)
    expect(lookPending()).toBe(false)
  })

  it('follows the VIEW cursor once it is out of your chunk (where you aim, what HOP HERE goes to), else the orbit\'s target', () => {
    expect(cursorLeads(null, HEAD)).toBe(false)
    expect(cursorLeads(at(1000, 1000, 1000, 30n), HEAD)).toBe(false)
    expect(cursorLeads(at(1001, 1000, 1000), HEAD)).toBe(true)
    expect(cursorLeads(at(1000, 994, 1000), HEAD)).toBe(true)
  })

  it('measures chunks apart on every axis', () => {
    expect(chunksApart(at(0, 0, 0), at(0, -3, 2))).toBe(3)
    expect(chunksApart(at(5, 5, 5, 0n), at(5, 5, 5, 31n))).toBe(0)
  })
})

describe('the chunks held round it', () => {
  const hc = [0, 0, 0] as const
  it('adds only chunks with blocks to draw that are not round your head already, the whole ring, nearest the look centre first', () => {
    // The whole ring: a cap below it left chunks inside the edge band unloaded (hard faces showed there).
    expect(LOOK_MAX_CHUNKS).toBe((2 * LOOK_RING + 1) ** 3 - 1)
    const far = lookRing([40, 0, 0], hc, 2, () => true)
    expect(far.length).toBe(LOOK_MAX_CHUNKS)
    const lc = [4, 0, 0] as const
    const all = lookRing(lc, hc, 2, () => true)
    expect(all.every((o) => offApart(o, hc) > 2)).toBe(true)
    expect(all.every((o) => offApart(o, lc) <= LOOK_RING)).toBe(true)
    let ringCount = 0
    for (let x = -2; x <= 2; x++) for (let y = -2; y <= 2; y++) for (let z = -2; z <= 2; z++) if (offApart([4 + x, y, z], hc) > 2) ringCount++
    expect(all.length).toBe(ringCount)
    // Nearest first, the same on every side: the look centre's own chunk, then its six faces (not the bottom layer first).
    expect(all[0]).toEqual([4, 0, 0])
    const faces = all.slice(1, 7).map((o) => o.map((v, i) => v - lc[i]).join(','))
    expect(faces.sort()).toEqual(['-1,0,0', '0,-1,0', '0,0,-1', '0,0,1', '0,1,0', '1,0,0'])
    for (let i = 1; i < all.length; i++) expect(offApart(all[i], lc)).toBeGreaterThanOrEqual(offApart(all[i - 1], lc))
    // Only chunks with blocks (surveyed, or others' layers).
    const some = lookRing(lc, hc, 2, (o) => o[1] === 0 && o[2] === 0)
    expect(some).toEqual([[4, 0, 0], [3, 0, 0], [5, 0, 0], [6, 0, 0]])
  })

  it('lets one go with hysteresis: kept while near the look centre or wanted lately, then let go; never more than LOOK_KEPT_MAX', () => {
    const held = new Map<string, LookHeld>()
    held.set('near', { at: 0, off: [4 + LOOK_RING + LOOK_KEEP_CHUNKS, 0, 0] })
    held.set('far', { at: 0, off: [20, 0, 0] })
    held.set('recent', { at: 1_000_000 - LOOK_LINGER_MS + 1, off: [20, 0, 0] })
    held.set('wanted', { at: 1_000_000, off: [4, 0, 0] })
    const keep = lookKeeps(held, new Set(['wanted']), [4, 0, 0], 1_000_000)
    expect([...keep].sort()).toEqual(['near', 'recent'])
    expect([...held.keys()].sort()).toEqual(['near', 'recent', 'wanted'])
    // The camera gone (no look centre) and the linger over: all but the wanted go.
    const later = lookKeeps(held, new Set(['wanted']), null, 1_000_000 + LOOK_LINGER_MS)
    expect(later.size).toBe(0)
    expect([...held.keys()]).toEqual(['wanted'])
    // The cap: the longest unwanted go first.
    const many = new Map<string, LookHeld>()
    for (let i = 0; i < LOOK_KEPT_MAX + 10; i++) many.set(`k${i}`, { at: 1_000_000 - i, off: [4, 0, 0] })
    lookKeeps(many, new Set(), [4, 0, 0], 1_000_000)
    expect(many.size).toBe(LOOK_KEPT_MAX)
    expect(many.has('k0')).toBe(true)
    expect(many.has(`k${LOOK_KEPT_MAX + 9}`)).toBe(false)
  })
})

const f32 = Math.fround
/** The GLSL hash run as written, as blockFade.test.ts runs it. */
function glslHash(): (x: number, y: number, z: number) => number {
  const start = EDGE_HASH_GLSL.indexOf('float edgeHash(vec3 g) {')
  const body = EDGE_HASH_GLSL.slice(EDGE_HASH_GLSL.indexOf('{', start) + 1, EDGE_HASH_GLSL.lastIndexOf('}'))
    .replace(/float /g, 'let ').replace(/g\.x/g, 'gx').replace(/g\.y/g, 'gy').replace(/g\.z/g, 'gz').replace(/ \/ (\d+\.\d)/, ' * f32(1 / $1)')
  const gpuFold = (x: number, m: number): number => f32(x - m * Math.floor(f32(f32(x + 0.5) * f32(1 / m))))
  // eslint-disable-next-line no-new-func
  const fn = new Function('gx', 'gy', 'gz', 'edgeFold', 'f32', body) as (...a: unknown[]) => number
  return (x, y, z) => fn(x, y, z, gpuFold, f32)
}

describe('the edge with two centres', () => {
  const reachOf = (you: readonly [number, number, number], look: readonly [number, number, number] | null) => ({ fogNear: 79, fogFar: 251, fogColor: new Color(0, 0, 0), lampReach: 26, youCell: you, lookCell: look })

  it('keeps every group within EDGE_NEAR of either centre, drops every one past EDGE_FAR from both', () => {
    const you: [number, number, number] = [0.5, 0.5, 0.5]
    const look: [number, number, number] = [160.5, 0.5, 0.5]
    for (let x = -20; x <= 60; x++) for (let z = -20; z <= 20; z++) {
      const g: [number, number, number] = [x, 0, z]
      const d = (c: readonly number[]): number => Math.max(...[0, 1, 2].map((i) => Math.abs((g[i] + 0.5) * DROP_GROUP - c[i])))
      const near = Math.min(d(you), d(look))
      if (near <= EDGE_NEAR) expect(groupDropped(g, you, look)).toBe(false)
      if (near >= EDGE_FAR) expect(groupDropped(g, you, look)).toBe(true)
      // With no look centre, as before.
      expect(groupDropped(g, you, null)).toBe(groupDropped(g, you))
      expect(blockDropped([4 * x + 1, 2, 4 * z + 3], you, look)).toBe(groupDropped(g, you, look))
    }
  })

  it('draws a chunk near either centre, culls one far from both', () => {
    const you: [number, number, number] = [16.5, 16.5, 16.5]
    const look: [number, number, number] = [32 * 6 + 16.5, 16.5, 16.5]
    expect(chunkDrawn([6, 0, 0], you)).toBe(false)
    expect(chunkDrawn([6, 0, 0], you, look)).toBe(true)
    expect(chunkDrawn([8, 0, 0], you, look)).toBe(true)
    expect(chunkDrawn([9, 0, 0], you, look)).toBe(false)
    expect(chunkDrawn([3, 3, 0], you, look)).toBe(false)
  })

  it('gives the shader the look centre as small differences, and the GPU agrees with the page at any field offset', () => {
    const made = makeTerrainMaterial()
    const off: [number, number, number] = [2 ** 24, -(2 ** 24) + 1, 2 ** 24 - 3]
    // You far off, the look centre beside the chunk: only the look centre keeps any of it.
    const you: [number, number, number] = [32 * off[0] - 500.5, 32 * off[1] + 10.5, 32 * off[2] + 70.5]
    const look: [number, number, number] = [32 * off[0] - 40.5, 32 * off[1] + 10.5, 32 * off[2] + 20.5]
    const chunk = made.forChunk(null, off)
    made.setReach(reachOf(you, look))
    const rel = chunk.material.uniforms.chunkRel.value.toArray().map(f32)
    const lrel = chunk.material.uniforms.lookRel.value.toArray().map(f32)
    expect(lrel).toEqual([40.5, -10.5, -20.5])
    expect(chunk.clearMaterial.uniforms.lookRel).toBe(chunk.material.uniforms.lookRel)
    const hash = glslHash()
    let dropped = 0
    for (let gx = 0; gx < 8; gx++) for (let gy = 0; gy < 8; gy++) for (let gz = 0; gz < 8; gz++) {
      const g = [gx, gy, gz]
      const gd = Math.max(...g.map((v, i) => Math.abs(f32(rel[i] + f32((v + 0.5) * DROP_GROUP)))))
      const gl = Math.max(...g.map((v, i) => Math.abs(f32(lrel[i] + f32((v + 0.5) * DROP_GROUP)))))
      const t = hash(...(chunkFold(off).map((c, i) => c + g[i]) as [number, number, number]))
      const gpu = Math.min(gd, gl) > f32(EDGE_NEAR + (EDGE_FAR - EDGE_NEAR) * t)
      const page = groupDropped([8 * off[0] + gx, 8 * off[1] + gy, 8 * off[2] + gz], you, look)
      expect(gpu).toBe(page)
      dropped += page ? 1 : 0
    }
    expect(dropped).toBeGreaterThan(0)
    expect(dropped).toBeLessThan(512)
    // No look centre: lookRel is chunkRel, so the shader's min is the old distance.
    made.setReach(reachOf(you, null))
    expect(chunk.material.uniforms.lookRel.value.toArray()).toEqual(chunk.material.uniforms.chunkRel.value.toArray())
    // A chunk made after: its lookRel set at once.
    made.setReach(reachOf(you, look))
    const later = made.forChunk(null, off)
    expect(later.material.uniforms.lookRel.value.toArray()).toEqual(chunk.material.uniforms.lookRel.value.toArray())
    expect(made.material.vertexShader).toContain('min(max(gd.x, max(gd.y, gd.z)), max(gl.x, max(gl.y, gl.z)))')
    chunk.material.dispose(); chunk.clearMaterial.dispose(); later.material.dispose(); later.clearMaterial.dispose(); made.dispose()
  })
})
