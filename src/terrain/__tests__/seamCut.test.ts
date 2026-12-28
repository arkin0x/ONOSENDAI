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
import { EDGE_NEAR, SEAM_EYE_SLACK, UP_SEAM, edgeHash, groupDropped, makeTerrainMaterial, seamCut, seamDrawn, seamsHeld, withEverySeam, type Cell3 } from '../terrainMaterial'
import { BASE_RING, MOUSE_RING, edgeNearOf, setFieldRing } from '../fieldRing'

const f32 = Math.fround
const centreOf = (g: Cell3): Cell3 => [(g[0] + 0.5) * DROP_GROUP, (g[1] + 0.5) * DROP_GROUP, (g[2] + 0.5) * DROP_GROUP]

/** A small seeded generator, so every run walks the same rays. */
function rng(seed: number): () => number {
  let s = seed >>> 0
  return () => { s = (Math.imul(s, 1664525) + 1013904223) >>> 0; return s / 2 ** 32 }
}

// The ray walks take a few seconds each on a loaded machine: a minute's room.
describe('which seams are folded away', { timeout: 60_000 }, () => {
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

describe('the picture', { timeout: 60_000 }, () => {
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

describe('not at rest: every seam drawn (seamsHeld, withEverySeam)', { timeout: 60_000 }, () => {
  afterEach(() => setFieldRing(BASE_RING))
  const you: Cell3 = [3.5, 0.5, -6.5]
  const chunkOf = (g: Cell3): Cell3 => [Math.floor(g[0] / 8), Math.floor(g[1] / 8), Math.floor(g[2] / 8)]
  const mine = chunkOf([Math.floor(you[0] / DROP_GROUP), Math.floor(you[1] / DROP_GROUP), Math.floor(you[2] / DROP_GROUP)])
  const nearEyes = (seed: number, reach: number): Cell3[] => {
    const r = rng(seed)
    return Array.from({ length: 24 }, () => {
      const dist = 4 + r() * reach, yaw = r() * 2 * Math.PI, pitch = 0.08 + r() * 1.2
      return [you[0] + dist * Math.cos(pitch) * Math.cos(yaw), you[1] + 1 + dist * Math.sin(pitch), you[2] + dist * Math.cos(pitch) * Math.sin(yaw)]
    })
  }
  const atRest = (look: Cell3 | null = null, edgeNear = EDGE_NEAR) => (eye: Cell3) => { const cut = seamCut(eye, you, look, edgeNear); return (g: Cell3) => seamDrawn(g, cut, you, look) }
  const quiet = { hidden: 0, meshing: 0, appearing: 0, eyeInRock: false }

  it('holds for a chunk hidden or a mesh on its way, a chunk coming in, or the camera in the rock; and setReach then tells the shader no cut', () => {
    expect(seamsHeld(quiet)).toBe(false)
    expect(seamsHeld({ ...quiet, hidden: 1 })).toBe(true)
    expect(seamsHeld({ ...quiet, meshing: 1 })).toBe(true)
    expect(seamsHeld({ ...quiet, appearing: 2 })).toBe(true)
    expect(seamsHeld({ ...quiet, eyeInRock: true })).toBe(true)
    const made = makeTerrainMaterial()
    const reach = { fogNear: 79, fogFar: 251, fogColor: new Color(0, 0, 0), lampReach: 26, youCell: you, eyeAt: [you[0], you[1] + 20, you[2]] as const }
    made.setReach(reach)
    expect(made.material.uniforms.seamCut.value.toArray()).toEqual([44, 44])
    made.setReach({ ...reach, seamsHeld: true })
    expect(made.material.uniforms.seamCut.value.toArray()).toEqual([-1, -1])
    made.setReach({ ...reach, seamsHeld: false })
    expect(made.material.uniforms.seamCut.value.toArray()).toEqual([44, 44])
    made.dispose()
  })

  it('a chunk hidden for its light (or its mesh behind its blocks): its blocks hide the faces beside it, so the fold would show through the ground', () => {
    // The chunk beside yours along +x, hidden: nothing of it drawn, but its blocks still there for its neighbours' meshes.
    const hidden = (g: Cell3): boolean => { const c = chunkOf(g); return c[0] === mine[0] + 1 && c[2] === mine[2] }
    const aim = (r: () => number): Cell3 => [20 + r() * 50, -r() * 6, you[2] - 40 + r() * 80]
    const eyes = nearEyes(21, 40)
    expect(compare(you, null, eyes, atRest(), 600, 4, 100, hidden, aim).differ).toBeGreaterThan(0)
    expect(compare(you, null, eyes, () => () => true, 600, 4, 100, hidden, aim).differ).toBe(0)
  })

  it('a chunk coming in (#1209\'s appear): its groups drop anywhere in it, so the fold would show the seams beside its pits; the shader keeps its own too', () => {
    setFieldRing(MOUSE_RING)
    // A column three chunks out along -x, halfway in; the chunks beside it are in.
    const coming = (c: Cell3): boolean => c[0] - mine[0] === -3 && c[2] === mine[2] && c[1] < 0
    const appearOf = (g: Cell3): number => (coming(chunkOf(g)) ? 0.4 : 1)
    const appearDrop = (g: Cell3): boolean => edgeHash(g[0], g[1], g[2]) >= appearOf(g)
    const aim = (r: () => number): Cell3 => [-110 + r() * 60, -r() * 6, you[2] - 60 + r() * 120]
    const eyes = nearEyes(5, 58)
    expect(compare(you, null, eyes, atRest(null, edgeNearOf(MOUSE_RING)), 800, 9, 128, appearDrop, aim).differ).toBeGreaterThan(0)
    expect(compare(you, null, eyes, () => () => true, 800, 9, 128, appearDrop, aim).differ).toBe(0)
    // The shader keeps a chunk's own seams while it comes in, whatever it is told.
    expect(seamDrawn([10, -1, 0], [44, 44], you, null, 0.5)).toBe(true)
    expect(seamDrawn([10, -1, 0], [44, 44], you, null, 1)).toBe(false)
    const made = makeTerrainMaterial()
    expect(made.material.vertexShader).toContain(`if (appear >= 1.0 && abs(face - ${UP_SEAM.toFixed(1)}) < 0.5) {`)
    made.dispose()
  })

  it('the camera in the rock: it sees past every face, so the fold would show deeper; held, the same', () => {
    // Cameras a few blocks down in the ground (their cells solid), looking down and across.
    const r = rng(31)
    const eyes: Cell3[] = Array.from({ length: 16 }, () => [you[0] + r() * 40 - 20, -2.5 - r() * 10, you[2] + r() * 40 - 20])
    const aim = (q: () => number): Cell3 => [you[0] + q() * 60 - 30, -20 - q() * 20, you[2] + q() * 60 - 30]
    expect(compare(you, null, eyes, atRest(), 300, 6, 100, undefined, aim).differ).toBeGreaterThan(0)
    expect(compare(you, null, eyes, () => () => true, 300, 6, 100, undefined, aim).differ).toBe(0)
  })

  it('a render from another camera (a portal window) draws every seam, and every material\'s cut comes back after, even if it throws', () => {
    const a = makeTerrainMaterial(), b = makeTerrainMaterial()
    const reach = { fogNear: 79, fogFar: 251, fogColor: new Color(0, 0, 0), lampReach: 26, youCell: you, eyeAt: [you[0], you[1] + 20, you[2]] as const }
    a.setReach(reach); b.setReach({ ...reach, lookCell: [you[0] + 100, you[1], you[2]] })
    const seen: number[][] = []
    const out = withEverySeam(() => { seen.push(a.material.uniforms.seamCut.value.toArray(), b.material.uniforms.seamCut.value.toArray()); return 7 })
    expect(out).toBe(7)
    expect(seen).toEqual([[-1, -1], [-1, -1]])
    expect(a.material.uniforms.seamCut.value.toArray()).toEqual([44, 44])
    expect(b.material.uniforms.seamCut.value.toArray()).toEqual([44, -1])
    expect(() => withEverySeam(() => { throw new Error('lost context') })).toThrow('lost context')
    expect(a.material.uniforms.seamCut.value.toArray()).toEqual([44, 44])
    // A disposed material is let go.
    b.dispose()
    withEverySeam(() => expect(a.material.uniforms.seamCut.value.toArray()).toEqual([-1, -1]))
    a.dispose()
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
    const tv = makeTerrainMaterial({ cutaway: { uCutEye: { value: null as never }, uCutTarget: { value: null as never }, uCutParams: { value: null as never }, uCutRadius: { value: 0 }, uCutSoft: { value: 0 }, uCutKeep: { value: 0 }, uCutLine: { value: 0 } } })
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
