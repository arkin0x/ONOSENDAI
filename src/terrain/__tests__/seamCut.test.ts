/**
 * seamCut.test.ts - the seams inside solid rock are not drawn, and the
 * picture does not change (owner, 2026-12-10: "perf took a hit when I went
 * from 3 > 4 surveyed chunks in my local area visible (on my phone)").
 *
 * The seams (lib/terrain/mesh.ts Seams) are the floors a dropped group
 * leaves: one sheet every DROP_GROUP blocks through all the rock, about 40%
 * of what the GPU drew and threw away with four chunks in view
 * (research/perf-surveyed-chunks-2026-12-10.md). The vertex shader now folds
 * away the ones that cannot be seen (terrain/terrainMaterial.ts seamCut).
 *
 * "Under the group above, so seen only when that group drops" is not enough:
 * a dropped group's blocks still hide the side faces of the kept blocks
 * beside it, so a pit at the edge of the blocks held round you has open
 * walls, and through them the floors of the groups next to it show. The rule
 * here keeps every seam a line of sight from the camera could reach: the
 * story is checked by walking rays through a field of blocks, cell by cell,
 * as the renderer would draw it.
 */

import { afterEach, describe, expect, it } from 'vitest'
import { Color } from 'three'
import { DROP_GROUP, FLOATS_PER_VERTEX, meshChunk } from '../../lib/terrain/mesh'
import { tileTable } from '../../lib/terrain/blocks'
import { EDGE_NEAR, SEAM_EYE_SLACK, UP_SEAM, edgeHash, groupDropped, makeTerrainMaterial, seamCut, seamDrawn, type Cell3 } from '../terrainMaterial'
import { BASE_RING, MOUSE_RING, edgeNearOf, setFieldRing } from '../fieldRing'

const f32 = Math.fround
const centreOf = (g: Cell3): Cell3 => [(g[0] + 0.5) * DROP_GROUP, (g[1] + 0.5) * DROP_GROUP, (g[2] + 0.5) * DROP_GROUP]

/** A small seeded generator, so every run walks the same rays. */
function rng(seed: number): () => number {
  let s = seed >>> 0
  return () => { s = (Math.imul(s, 1664525) + 1013904223) >>> 0; return s / 2 ** 32 }
}

describe('which seams are folded away', () => {
  it('only round a centre the camera is near: within EDGE_NEAR - DROP_GROUP of it for the group above, the camera within EDGE_NEAR - DROP_GROUP / 2, less a block of slack', () => {
    const you: Cell3 = [0.5, 0.5, 0.5]
    expect(seamCut(you, you)).toEqual([EDGE_NEAR - DROP_GROUP, EDGE_NEAR - DROP_GROUP])
    expect(seamCut([you[0] + 45, 20, -30], you)).toEqual([44, 44])
    expect(seamCut([you[0] + 45.5, 20, -30], you)).toEqual([-1, -1])
    expect(SEAM_EYE_SLACK).toBe(1)
    // No camera (TV, or before the first frame): every seam drawn.
    expect(seamCut(null, you)).toEqual([-1, -1])
    // A look centre far off: each centre is its own.
    const look: Cell3 = [100.5, 0.5, 0.5]
    expect(seamCut([10, 10, 10], you, look)).toEqual([44, -1])
    expect(seamCut([90, 10, 10], you, look)).toEqual([-1, 44])
    // Follows the band (a wider ring moves it out).
    expect(seamCut(you, you, null, 80)).toEqual([76, 76])
    // The group above decides: the seam on top of a group at -1 lies under group 0.
    expect(seamDrawn([10, -1, 0], [44, 44], you)).toBe(false)
    expect(seamDrawn([11, -1, 0], [44, 44], you)).toBe(true)
    expect(seamDrawn([0, -1, 0], [-1, -1], you)).toBe(true)
  })

  it('never folds away a seam with a dropped group anywhere round the one above it, nor with the camera in a dropped group\'s reach', () => {
    const r = rng(7)
    let folded = 0, bad = 0
    for (let k = 0; k < 12; k++) {
      const you: Cell3 = [Math.floor(r() * 200 - 100) + 0.5, Math.floor(r() * 40 - 20) + 0.5, Math.floor(r() * 200 - 100) + 0.5]
      const look: Cell3 | null = k % 2 ? [you[0] + Math.floor(r() * 140 - 70), you[1], you[2] + Math.floor(r() * 140 - 70)] : null
      const eye: Cell3 = [you[0] + r() * 96 - 48, you[1] + r() * 48, you[2] + r() * 96 - 48]
      const cut = seamCut(eye, you, look)
      const g0 = [Math.floor(you[0] / DROP_GROUP), Math.floor(you[1] / DROP_GROUP), Math.floor(you[2] / DROP_GROUP)]
      // Every group out to the far side of the band, a layer in three; a folded seam's group above and the 26 round it all kept.
      for (let dx = -14; dx <= 14; dx++) for (let dy = -12; dy <= 12; dy += 3) for (let dz = -14; dz <= 14; dz++) {
        const g: Cell3 = [g0[0] + dx, g0[1] + dy, g0[2] + dz]
        if (seamDrawn(g, cut, you, look)) continue
        folded++
        for (let a = -1; a <= 1; a++) for (let b = 0; b <= 2; b++) for (let c = -1; c <= 1; c++) if (groupDropped([g[0] + a, g[1] + b, g[2] + c], you, look)) bad++
      }
      // And the camera: never in reach of a dropped group's blocks round a centre it folds by.
      for (const [i, c] of [[0, you], [1, look ?? you]] as const) if (cut[i] >= 0) expect(Math.max(...eye.map((v, a) => Math.abs(v - c[a])))).toBeLessThanOrEqual(EDGE_NEAR - DROP_GROUP / 2 - SEAM_EYE_SLACK)
    }
    expect(bad).toBe(0)
    expect(folded).toBeGreaterThan(10000)
  })
})

/**
 * A field of blocks for the rays: ground below y = 0 with caves in it, 200
 * blocks across, each group dropped as the shader drops it. The faces drawn
 * are the mesh's (lib/terrain/mesh.ts): a solid block's face onto open space,
 * whatever drops (a dropped block still hides its neighbours' faces), and a
 * seam on top of a block at the top of its group under another solid block.
 */
function field(you: Cell3, look: Cell3 | null, half = 100, also: (g: Cell3) => boolean = () => false) {
  const solid = (x: number, y: number, z: number): boolean => {
    if (y >= 0 || y < -40 || x < -half || x >= half || z < -half || z >= half) return false
    // Caves: about one cell in ten open, and a few shafts to the surface.
    const h = (Math.imul(x, 73856093) ^ Math.imul(y, 19349663) ^ Math.imul(z, 83492791)) >>> 0
    return h % 100 >= 10 && !(y > -6 && h % 997 === 0)
  }
  const dropped = new Map<string, boolean>()
  const groupGone = (g: Cell3): boolean => {
    const k = g.join(',')
    let v = dropped.get(k)
    if (v === undefined) { v = groupDropped(g, you, look) || also(g); dropped.set(k, v) }
    return v
  }
  const groupOf = (x: number, y: number, z: number): Cell3 => [Math.floor(x / DROP_GROUP), Math.floor(y / DROP_GROUP), Math.floor(z / DROP_GROUP)]
  /**
   * The first face a ray from `o` along `d` meets, as the GPU draws it (back
   * faces culled, depth tested): which cell and which way, or 'sky'. `seam`
   * says whether a seam of a kept group is drawn.
   */
  const first = (o: Cell3, d: Cell3, seam: (g: Cell3) => boolean): string => {
    const cell = [Math.floor(o[0]), Math.floor(o[1]), Math.floor(o[2])]
    const step = d.map((v) => (v > 0 ? 1 : -1))
    const tMax = d.map((v, a) => (v === 0 ? Infinity : ((v > 0 ? cell[a] + 1 - o[a] : o[a] - cell[a]) / Math.abs(v))))
    const tDelta = d.map((v) => (v === 0 ? Infinity : 1 / Math.abs(v)))
    for (let n = 0; n < 1200; n++) {
      const a = tMax[0] < tMax[1] ? (tMax[0] < tMax[2] ? 0 : 2) : (tMax[1] < tMax[2] ? 1 : 2)
      if (tMax[a] > 400) return 'sky'
      const was = solid(cell[0], cell[1], cell[2])
      cell[a] += step[a]
      tMax[a] += tDelta[a]
      if (!solid(cell[0], cell[1], cell[2])) continue
      const g = groupOf(cell[0], cell[1], cell[2])
      if (groupGone(g)) continue
      // Into a kept block from open space: its face, toward the ray.
      if (!was) return `${cell.join(',')}|${a}${step[a]}`
      // Down onto a kept block at the top of its group from the solid block over it: its seam.
      if (a === 1 && step[1] === -1 && ((cell[1] % DROP_GROUP) + DROP_GROUP) % DROP_GROUP === DROP_GROUP - 1 && seam(g)) return `${cell.join(',')}|seam`
    }
    return 'sky'
  }
  return { first, groupGone }
}

/** Rays from `eyes` at points of the ground out to the field's edge: the first face each meets, before and after. */
function compare(you: Cell3, look: Cell3 | null, eyes: Cell3[], after: (eye: Cell3) => (g: Cell3) => boolean, perEye = 600, seed = 3, half = 100, also?: (g: Cell3) => boolean, aim?: (r: () => number) => Cell3) {
  const f = field(you, look, half, also)
  const r = rng(seed)
  let differ = 0, seams = 0, rays = 0
  for (const eye of eyes) {
    const rule = after(eye)
    for (let k = 0; k < perEye; k++) {
      const to: Cell3 = aim ? aim(r) : [r() * 2 * half - half, -r() * 6, r() * 2 * half - half]
      const v = [to[0] - eye[0], to[1] - eye[1], to[2] - eye[2]]
      const len = Math.hypot(v[0], v[1], v[2])
      const d: Cell3 = [v[0] / len, v[1] / len, v[2] / len]
      const before = f.first(eye, d, () => true)
      if (before.endsWith('seam')) seams++
      if (f.first(eye, d, rule) !== before) differ++
      rays++
    }
  }
  return { differ, seams, rays }
}

describe('the picture', () => {
  const you: Cell3 = [3.5, 0.5, -6.5]
  const r = rng(11)
  // Cameras as TERRAIN's orbit puts them: above the ground, near you and out to a long zoom.
  const eyes = (n: number, lo: number, hi: number): Cell3[] => Array.from({ length: n }, () => {
    const dist = lo + r() * (hi - lo), yaw = r() * 2 * Math.PI, pitch = 0.1 + r() * 1.3
    return [you[0] + dist * Math.cos(pitch) * Math.cos(yaw), you[1] + 1 + dist * Math.sin(pitch), you[2] + dist * Math.cos(pitch) * Math.sin(yaw)]
  })
  const near = eyes(24, 4, 45)
  const far = eyes(24, 45, 120)
  const ruled = (look: Cell3 | null) => (eye: Cell3) => { const cut = seamCut(eye, you, look); return (g: Cell3) => seamDrawn(g, cut, you, look) }

  it('is the same with the seams folded away: every ray meets the same face, the camera near or far, with a look centre or none', () => {
    for (const look of [null, [you[0] + 70, you[1], you[2] + 20] as Cell3]) {
      const out = compare(you, look, [...near, ...far], ruled(look))
      expect(out.differ).toBe(0)
      // Seams were seen: through the open walls of pits at the band.
      expect(out.seams).toBeGreaterThan(100)
    }
  })

  it('would not be the same with only the group above asked: the seams beside a pit show through its open walls', () => {
    const f = field(you, null)
    const above = () => (g: Cell3) => f.groupGone([g[0], g[1] + 1, g[2]])
    expect(compare(you, null, near, above).differ).toBeGreaterThan(0)
  })

  it('would not be the same if the camera were not asked: from far out, a line of sight comes into the rock through a pit and runs on under the ground', () => {
    const always = () => (g: Cell3) => seamDrawn(g, [EDGE_NEAR - DROP_GROUP, EDGE_NEAR - DROP_GROUP], you)
    expect(compare(you, null, near, always).differ).toBe(0)
    expect(compare(you, null, far, always, 2000).differ).toBeGreaterThan(0)
  })

  it('folds away most of the seams round you: every one more than a few groups from the band', () => {
    const cut = seamCut(you, you)
    let all = 0, gone = 0
    for (let gx = -16; gx < 16; gx++) for (let gy = -8; gy < 0; gy++) for (let gz = -16; gz < 16; gz++) {
      const g: Cell3 = [gx, gy, gz]
      if (groupDropped(g, you)) continue
      all++
      if (!seamDrawn(g, cut, you)) gone++
    }
    expect(gone / all).toBeGreaterThan(0.6)
  })
})

describe('a chunk coming in (appear, #1209)', () => {
  afterEach(() => setFieldRing(BASE_RING))
  const you: Cell3 = [3.5, 0.5, -6.5]
  // The chunk you are in, in chunks; a chunk comes in only past the old ring of two from it (fieldRing.ts comesIn).
  const chunkOf = (g: Cell3): Cell3 => [Math.floor(g[0] / 8), Math.floor(g[1] / 8), Math.floor(g[2] / 8)]
  const mine = chunkOf([Math.floor(you[0] / DROP_GROUP), Math.floor(you[1] / DROP_GROUP), Math.floor(you[2] / DROP_GROUP)])
  // Coming in, partly: the chunks three out along -x in the ground's two layers, one column of them (you are near that side:
  // their blocks from 67.5 blocks off). The chunks beside them, three out too, are in.
  const coming = (c: Cell3): boolean => c[0] - mine[0] === -3 && c[2] === mine[2] && c[1] < 0
  // Rays at the ground round them.
  const aim = (r: () => number): Cell3 => [-110 + r() * 60, -r() * 6, you[2] - 60 + r() * 120]
  const appearOf = (g: Cell3): number => (coming(chunkOf(g)) ? 0.4 : 1)
  // A group of a chunk coming in drops when its hash is at or over the chunk's appear (terrainMaterial.ts, the shader's drop test).
  const appearDrop = (g: Cell3): boolean => edgeHash(g[0], g[1], g[2]) >= appearOf(g)

  it('keeps its own seams (the shader asks its appear) and folds fewer round you, none round the look centre, while one comes in', () => {
    expect(seamDrawn([10, -1, 0], [44, 44], you, null, 0.5)).toBe(true)
    expect(seamDrawn([10, -1, 0], [44, 44], you, null, 1)).toBe(false)
    // A phone: the band is nearer than any chunk coming in, so round you nothing changes.
    expect(seamCut(you, you, null, edgeNearOf(BASE_RING), [0, 0], true)).toEqual([44, -1])
    // With a mouse: the band 80 to 96 blocks off, but a chunk coming in can be 64 blocks off.
    expect(seamCut(you, you, null, edgeNearOf(MOUSE_RING))).toEqual([76, 76])
    expect(seamCut(you, you, null, edgeNearOf(MOUSE_RING), [0, 0], true)).toEqual([62, -1])
    expect(seamCut([you[0] + 63, you[1], you[2]], you, null, edgeNearOf(MOUSE_RING), [0, 0], true)).toEqual([62, -1])
    expect(seamCut([you[0] + 63.5, you[1], you[2]], you, null, edgeNearOf(MOUSE_RING), [0, 0], true)).toEqual([-1, -1])
    const made = makeTerrainMaterial()
    expect(made.material.vertexShader).toContain(`if (appear >= 1.0 && abs(face - ${UP_SEAM.toFixed(1)}) < 0.5) {`)
    const reach = { fogNear: 79, fogFar: 251, fogColor: new Color(0, 0, 0), lampReach: 26, youCell: you, eyeAt: [you[0], you[1] + 20, you[2]] as const }
    made.setReach({ ...reach, appearing: true })
    expect(made.material.uniforms.seamCut.value.toArray()).toEqual([44, -1])
    made.setReach(reach)
    expect(made.material.uniforms.seamCut.value.toArray()).toEqual([44, 44])
    made.dispose()
  })

  it('leaves the picture the same while it comes in, with three rings: every ray meets the same face', () => {
    setFieldRing(MOUSE_RING)
    const r = rng(5)
    const eyes: Cell3[] = Array.from({ length: 24 }, (_, k) => {
      const dist = 4 + r() * (k < 16 ? 58 : 100), yaw = r() * 2 * Math.PI, pitch = 0.08 + r() * 1.2
      return [you[0] + dist * Math.cos(pitch) * Math.cos(yaw), you[1] + 1 + dist * Math.sin(pitch), you[2] + dist * Math.cos(pitch) * Math.sin(yaw)]
    })
    const ruled = (eye: Cell3) => { const cut = seamCut(eye, you, null, edgeNearOf(MOUSE_RING), [0, 0], true); return (g: Cell3) => seamDrawn(g, cut, you, null, appearOf(g)) }
    const out = compare(you, null, eyes, ruled, 800, 9, 128, appearDrop, aim)
    expect(out.differ).toBe(0)
    // Seams were seen: through its pits, and the band's.
    expect(out.seams).toBeGreaterThan(50)
  })

  it('would not be the same with only its own appear asked: through its pits the seams of the chunk beside it show', () => {
    setFieldRing(MOUSE_RING)
    const r = rng(5)
    const eyes: Cell3[] = Array.from({ length: 24 }, () => {
      const dist = 4 + r() * 58, yaw = r() * 2 * Math.PI, pitch = 0.08 + r() * 1.2
      return [you[0] + dist * Math.cos(pitch) * Math.cos(yaw), you[1] + 1 + dist * Math.sin(pitch), you[2] + dist * Math.cos(pitch) * Math.sin(yaw)]
    })
    const ownOnly = (eye: Cell3) => { const cut = seamCut(eye, you, null, edgeNearOf(MOUSE_RING)); return (g: Cell3) => seamDrawn(g, cut, you, null, appearOf(g)) }
    expect(compare(you, null, eyes, ownOnly, 800, 9, 128, appearDrop, aim).differ).toBeGreaterThan(0)
  })
})

describe('the shader', () => {
  it('folds a seam facing up away as a dropped group is, outside TV\'s cutaway, by the group above\'s distance from either centre', () => {
    const made = makeTerrainMaterial()
    const vs = made.material.vertexShader
    const fold = vs.slice(vs.indexOf('#ifndef TV_CUTAWAY'), vs.indexOf('#endif', vs.indexOf('#ifndef TV_CUTAWAY')))
    expect(fold).toContain(`if (appear >= 1.0 && abs(face - ${UP_SEAM.toFixed(1)}) < 0.5) {`)
    expect(fold).toContain(`vec3 su = (inChunk + vec3(0.5, 1.5, 0.5)) * ${DROP_GROUP.toFixed(1)};`)
    expect(fold).toContain('if (max(sd.x, max(sd.y, sd.z)) <= seamCut.x || max(sl.x, max(sl.y, sl.z)) <= seamCut.y) {')
    expect(fold).toContain('gl_Position = vec4(2.0, 2.0, 2.0, 1.0);')
    // After the drop test, before anything else is worked out: a folded seam costs a compare or two and a few sums.
    expect(vs.indexOf('#ifndef TV_CUTAWAY')).toBeGreaterThan(vs.indexOf('edgeHash(g)) {'))
    expect(vs.indexOf('#ifndef TV_CUTAWAY')).toBeLessThan(vs.indexOf('vLocal = position;'))
    expect(vs).not.toContain('discard')
    expect(UP_SEAM).toBe(9)
    made.dispose()
  })

  it('is told where the camera is by setReach, every chunk sharing it; TV, never told, draws every seam', () => {
    const made = makeTerrainMaterial()
    const chunk = made.forChunk(null, [0, -1, 0])
    const u = made.material.uniforms
    expect(u.seamCut.value.toArray()).toEqual([-1, -1])
    const reach = { fogNear: 79, fogFar: 251, fogColor: new Color(0, 0, 0), lampReach: 26, youCell: [1.5, 2.5, 3.5] as const }
    made.setReach({ ...reach, eyeAt: [10, 30, -20] })
    expect(u.seamCut.value.toArray()).toEqual([44, 44])
    expect(chunk.material.uniforms.seamCut).toBe(u.seamCut)
    expect(chunk.clearMaterial.uniforms.seamCut).toBe(u.seamCut)
    made.setReach({ ...reach, eyeAt: [1.5, 48, 3.5] })
    expect(u.seamCut.value.toArray()).toEqual([-1, -1])
    made.setReach({ ...reach, eyeAt: [1.5, 20, 3.5], lookCell: [101.5, 2.5, 3.5] })
    expect(u.seamCut.value.toArray()).toEqual([44, -1])
    made.setReach(reach)
    expect(u.seamCut.value.toArray()).toEqual([-1, -1])
    const tv = makeTerrainMaterial({ cutaway: { uCutEye: { value: null as never }, uCutTarget: { value: null as never }, uCutParams: { value: null as never }, uCutRadius: { value: 0 }, uCutSoft: { value: 0 }, uCutKeep: { value: 0 } } })
    expect(tv.material.uniforms.seamCut.value.toArray()).toEqual([-1, -1])
    expect(tv.material.defines).toHaveProperty('TV_CUTAWAY')
    chunk.material.dispose(); chunk.clearMaterial.dispose(); made.dispose(); tv.dispose()
  })

  it('agrees with the page in float32 at any field offset, as the drop test does', () => {
    const made = makeTerrainMaterial()
    const off: [number, number, number] = [2 ** 24, -(2 ** 24) + 1, 2 ** 24 - 3]
    const you: Cell3 = [32 * off[0] - 20.5, 32 * off[1] + 40.5, 32 * off[2] + 30.5]
    const chunk = made.forChunk(null, off)
    made.setReach({ fogNear: 79, fogFar: 251, fogColor: new Color(0, 0, 0), lampReach: 26, youCell: you, eyeAt: [you[0] + 10, you[1] + 20, you[2]] })
    const rel = chunk.material.uniforms.chunkRel.value.toArray().map(f32)
    const cut = made.material.uniforms.seamCut.value.toArray()
    let folded = 0
    for (let gx = 0; gx < 8; gx++) for (let gy = 0; gy < 8; gy++) for (let gz = 0; gz < 8; gz++) {
      const su = [gx + 0.5, gy + 1.5, gz + 0.5].map((v) => f32(v * DROP_GROUP))
      const gpu = Math.max(...su.map((v, i) => Math.abs(f32(rel[i] + v)))) <= cut[0]
      const page = !seamDrawn([8 * off[0] + gx, 8 * off[1] + gy, 8 * off[2] + gz], cut as [number, number], you)
      expect(gpu).toBe(page)
      folded += page ? 1 : 0
    }
    expect(folded).toBeGreaterThan(0)
    expect(folded).toBeLessThan(512)
    chunk.material.dispose(); chunk.clearMaterial.dispose(); made.dispose()
  })
})

describe('the mesh marks the seams the shader folds', () => {
  it('a seam facing up carries UP_SEAM and the group of the block under it, so the group above is one up', () => {
    const m = meshChunk(new Uint8Array(32 ** 3).fill(1), [null, null, null, null, null, null], tileTable())
    let seams = 0
    for (let v = 0; v < m.vertices.length / FLOATS_PER_VERTEX; v++) {
      const o = v * FLOATS_PER_VERTEX
      if (m.vertices[o + 4] !== UP_SEAM) continue
      seams++
      const gy = Math.floor(Math.floor(m.vertices[o + 3] / 256) / 8) % 8
      // On the plane between its group and the one above.
      expect(m.vertices[o + 1]).toBe(DROP_GROUP * (gy + 1))
      expect(centreOf([0, gy + 1, 0])[1] - DROP_GROUP / 2).toBe(m.vertices[o + 1])
    }
    // Seven sheets inside a solid chunk, 8 by 8 rectangles each, 4 corners.
    expect(seams).toBe(7 * 64 * 4)
  })
})
