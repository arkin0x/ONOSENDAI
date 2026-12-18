/**
 * nebulaChunkMask.test.ts - the nebula thins to a tenth inside the chunks
 * that hold blocks (owner, 2026-12-18: "the nebulas inside of a
 * surveyed/developed chunk should be 10% opacity of what they currently are
 * ... if they were reduced smoothly to 10% inside surveyed/developed chunks
 * that would make it not a nuisance but still provide nice ambiance").
 *
 * - inside such a chunk a puff keeps CHUNK_DIM of its light, outside all of it;
 * - across a chunk's wall it eases over a few gibsons, never a step;
 * - a chunk surveyed (its blocks come) eases in over CHUNK_DIM_S, never pops.
 */

import { describe, expect, it } from 'vitest'
import { Matrix4 } from 'three'
import { CHUNK_DIM, CHUNK_DIM_S, CHUNK_EDGE, MASK_REACH, MASK_SCAN_MS, MASK_SIDE, chunkMaskAt, chunkMaskLight, newChunkMask, placeChunkMask, releaseChunkMask, stepChunkMask, viewChunkMask, type ChunkMask } from '../nebulaChunkMask'
import { MAX_SCALE } from '../TerrainLayer'
import { VOLUME_RADIUS } from '../../hooks/useTerrainVolume'
import { COMPOSITE_FRAGMENT, COMPOSITE_FRONT_FRAGMENT, PUFF_VERTEX } from '../nebulaPuffs'
import { NEBULA_EXPOSURE } from '../nebulaDraw'
import { TerrainWorld, CHUNK_CELLS } from '../../lib/terrain/world'
import type { ViewAxes } from '../../lib/space'

/** The middle texel: the chunk the mask is placed round. */
const HALF = MASK_SIDE >> 1

const AXES: ViewAxes = { right: { axis: 'x', dir: 1 }, up: { axis: 'y', dir: 1 }, out: { axis: 'z', dir: 1 } }

/** A field with blocks in the chunks given (chunk offsets), drawn in a frame that is the field's own (cs offsets). */
function field(chunks: Array<[number, number, number]>): TerrainWorld {
  const world = new TerrainWorld({ x: 1n << 40n, y: 1n << 40n, z: 1n << 40n, plane: 1 }, AXES)
  for (const [cx, cy, cz] of chunks) survey(world, cx, cy, cz)
  // A chunk held but never surveyed: open air, no blocks.
  world.slotAt(2, 0, 0, true)
  return world
}

function survey(world: TerrainWorld, cx: number, cy: number, cz: number): void {
  world.slotAt(cx, cy, cz, true)!.blocks = new Uint8Array(CHUNK_CELLS)
}

/** A mask placed round chunk (0, 0, 0) and run until settled, from `t` ms. */
function settled(world: TerrainWorld, t = 0): { mask: ChunkMask; t: number } {
  const mask = newChunkMask()
  placeChunkMask(mask, world, [0, 0, 0], new Matrix4())
  for (let i = 0; i <= 60; i++) stepChunkMask(mask, true, (t += 16))
  return { mask, t }
}

describe('the nebula inside chunks that hold blocks', () => {
  it('keeps a tenth of its light inside one, all of it outside', () => {
    const { mask } = settled(field([[0, 0, 0], [0, 1, 0]]))
    expect(chunkMaskLight(mask, [16, 16, 16])).toBeCloseTo(CHUNK_DIM, 5)
    expect(chunkMaskLight(mask, [16, 48, 16])).toBeCloseTo(CHUNK_DIM, 5)
    // Well inside, not only at the middle.
    expect(chunkMaskLight(mask, [6, 26, 6])).toBeCloseTo(CHUNK_DIM, 5)
    // Outside: open space, a chunk held but not surveyed, and far from any.
    expect(chunkMaskLight(mask, [16 - 64, 16, 16])).toBe(1)
    expect(chunkMaskLight(mask, [16 + 64, 16, 16])).toBe(1)
    expect(chunkMaskLight(mask, [16 + 32 * 30, 16, 16])).toBe(1)
    // Blocks not drawn (another plane, a zoom past them, TV): nothing thins, eased out.
    let t = 10_000
    for (let i = 0; i <= 60; i++) stepChunkMask(mask, false, (t += 16))
    expect(chunkMaskLight(mask, [16, 16, 16])).toBe(1)
  })

  it('eases across a chunk\'s wall over a few gibsons, never a step', () => {
    const { mask } = settled(field([[0, 0, 0]]))
    const band = CHUNK_EDGE * 32
    let was = chunkMaskLight(mask, [16, 16, 16])
    let most = 0
    for (let x = 16; x <= 48; x += 0.25) {
      const v = chunkMaskLight(mask, [x, 16, 16])
      expect(v).toBeGreaterThanOrEqual(was - 1e-9)
      most = Math.max(most, v - was)
      was = v
    }
    // Smooth: no quarter gibson moves it more than a twentieth of the way.
    expect(most).toBeLessThan(0.05)
    // Whole inside the band's inner edge, gone past its outer, halfway at the wall.
    expect(chunkMaskLight(mask, [32 - band, 16, 16])).toBeCloseTo(CHUNK_DIM, 5)
    expect(chunkMaskLight(mask, [32 + band, 16, 16])).toBeCloseTo(1, 5)
    expect(chunkMaskLight(mask, [32, 16, 16])).toBeCloseTo((1 + CHUNK_DIM) / 2, 2)
  })

  it('eases in over CHUNK_DIM_S when a chunk is surveyed, and out when it goes', () => {
    const world = field([[0, 0, 0]])
    let { mask, t } = settled(world)
    const at: [number, number, number] = [16 + 64, 16, 16]
    expect(chunkMaskLight(mask, at)).toBe(1)
    world.slotAt(2, 0, 0)!.blocks = new Uint8Array(CHUNK_CELLS)
    // Seen at the next look over the field, then eased frame by frame.
    const seen: number[] = []
    const start = t
    while (t - start < MASK_SCAN_MS + CHUNK_DIM_S * 1000 + 200) {
      stepChunkMask(mask, true, (t += 16))
      seen.push(chunkMaskLight(mask, at))
    }
    for (let i = 1; i < seen.length; i++) {
      expect(seen[i]).toBeLessThanOrEqual(seen[i - 1] + 1e-9)
      // No frame takes more than its share of the way (a 16 ms frame of CHUNK_DIM_S, and a byte's rounding).
      expect(seen[i - 1] - seen[i]).toBeLessThan((1 - CHUNK_DIM) * (16 / (CHUNK_DIM_S * 1000)) + 0.01)
    }
    // Halfway along the way somewhere, and settled at a tenth.
    expect(seen.some((v) => v > 0.4 && v < 0.7)).toBe(true)
    expect(seen[seen.length - 1]).toBeCloseTo(CHUNK_DIM, 5)
    // Let go: back to whole, eased the same way.
    world.slotAt(2, 0, 0)!.blocks = null
    const back: number[] = []
    const from = t
    while (t - from < MASK_SCAN_MS + CHUNK_DIM_S * 1000 + 200) {
      stepChunkMask(mask, true, (t += 16))
      back.push(chunkMaskLight(mask, at))
    }
    expect(back.some((v) => v > 0.4 && v < 0.7)).toBe(true)
    expect(back[back.length - 1]).toBe(1)
  })

  it('keeps each chunk\'s state when the mask moves with you, and a new field starts as it stands', () => {
    const world = field([[0, 0, 0], [3, 0, 0]])
    const { mask, t } = settled(world)
    // A step into the next chunk: the mask's corner moves, the chunks stay thinned, no fade from nothing.
    placeChunkMask(mask, world, [1, 0, 0], new Matrix4())
    stepChunkMask(mask, true, t + 16)
    expect(chunkMaskLight(mask, [16, 16, 16])).toBeCloseTo(CHUNK_DIM, 5)
    expect(chunkMaskLight(mask, [16 + 96, 16, 16])).toBeCloseTo(CHUNK_DIM, 5)
    // A new field (another identity): what it holds is thinned from the first frame its blocks are drawn.
    const other = field([[0, 0, 0]])
    placeChunkMask(mask, other, [0, 0, 0], new Matrix4())
    stepChunkMask(mask, true, t + 32)
    expect(chunkMaskLight(mask, [16, 16, 16])).toBeCloseTo(CHUNK_DIM, 5)
    expect(chunkMaskLight(mask, [16 + 96, 16, 16])).toBe(1)
  })

  it('shows a tenth however thick the cloud: after the composites\' shoulder where the buffer holds depth, per puff where it cannot', () => {
    // After the shoulder (half-float): the composites read the mask at the cloud's depth along each sight line, and
    // scale what they show by it, the first composite and the front one alike.
    for (const f of [COMPOSITE_FRAGMENT, COMPOSITE_FRONT_FRAGMENT]) {
      expect(f).toContain('uniform sampler3D uChunkMask;')
      expect(f).toContain('chunkHeld((uChunkMaskView * vec4(sight * deep, -deep, 1.0)).xyz)')
      expect(f).toContain('fogged * kept *')
    }
    // Per puff only in an 8-bit buffer (uFogLate 0), so never both.
    expect(PUFF_VERTEX).toContain('if (uFogLate < 0.5 && uChunkMaskOn > 0.0) fade *= mix(1.0, 0.100, chunkHeld((uChunkMaskMatrix * world).xyz));')
    // Why after the shoulder: a tenth of each puff's light shows a thick cloud at far more than a tenth.
    const shown = (light: number): number => 1 - Math.exp(-light * NEBULA_EXPOSURE)
    expect(shown(4 * CHUNK_DIM) / shown(4)).toBeGreaterThan(0.25)
    // The composites' view matrix follows the camera, once the mask counts.
    const mask = newChunkMask()
    placeChunkMask(mask, field([[0, 0, 0]]), [0, 0, 0], new Matrix4())
    for (let t = 16; t < 1000; t += 16) stepChunkMask(mask, true, t)
    const camera = new Matrix4().makeTranslation(64, 0, 0)
    viewChunkMask(mask, camera)
    const e = mask.uniforms.uChunkMaskView.value.elements
    // The camera's own place (view origin) is 64 gibsons along x: two chunks on from the mask's texel for chunk 0.
    expect([e[12], e[13], e[14]]).toEqual([HALF + 2, HALF, HALF])
  })

  it('reaches as far each way, as far as the near cloud does at every zoom the blocks are drawn at', () => {
    // The near cloud's ball (VOLUME_RADIUS cells, 1.15 for a merged puff) at the coarsest zoom with blocks, in chunks.
    expect(MASK_REACH).toBeGreaterThanOrEqual(Math.ceil((VOLUME_RADIUS * 2 ** MAX_SCALE * 1.15) / 32))
    expect(MASK_SIDE).toBe(2 * MASK_REACH + 3)
    const R = MASK_REACH
    const edge: Array<[number, number, number]> = [[R, 0, 0], [-R, 0, 0], [0, R, 0], [0, -R, 0], [0, 0, R], [0, 0, -R]]
    const past: Array<[number, number, number]> = [[R + 1, 0, 0], [-R - 1, 0, 0], [0, 0, R + 1], [0, 0, -R - 1]]
    const { mask } = settled(field([...edge, ...past]))
    for (const [x, y, z] of edge) expect(chunkMaskLight(mask, [32 * x + 16, 32 * y + 16, 32 * z + 16]), `${x},${y},${z}`).toBeCloseTo(CHUNK_DIM, 5)
    for (const [x, y, z] of past) expect(chunkMaskLight(mask, [32 * x + 16, 32 * y + 16, 32 * z + 16]), `${x},${y},${z}`).toBe(1)
  })

  it('looks the chunks over once when placed, not again the next frame', () => {
    const mask = newChunkMask()
    const world = field([[0, 0, 0]])
    stepChunkMask(mask, true, 1000)
    placeChunkMask(mask, world, [0, 0, 0], new Matrix4(), 1000)
    expect(mask.scanned).toBe(1000)
    stepChunkMask(mask, true, 1016)
    expect(mask.scanned).toBe(1000)
    stepChunkMask(mask, true, 1000 + MASK_SCAN_MS)
    expect(mask.scanned).toBe(1000 + MASK_SCAN_MS)
  })

  it('lets the field go when the nebula goes, off as a new mask', () => {
    const world = field([[0, 0, 0]])
    const { mask } = settled(world)
    expect(mask.world).toBe(world)
    releaseChunkMask(mask)
    expect(mask.world).toBeNull()
    expect(mask.base).toBeNull()
    expect(mask.on).toBe(0)
    expect(mask.uniforms.uChunkMaskOn.value).toBe(0)
    expect(mask.data.every((v) => v === 0)).toBe(true)
    expect(chunkMaskLight(mask, [16, 16, 16])).toBe(1)
  })

  it('reads at a render-space place, as the sky\'s veil takes it at the camera', () => {
    const world = field([[0, 0, 0]])
    const mask = newChunkMask()
    const frame = new Matrix4().makeScale(0.25, 0.25, 0.25).setPosition(100, 0, 0)
    placeChunkMask(mask, world, [0, 0, 0], frame)
    let t = 0
    for (let i = 0; i <= 60; i++) stepChunkMask(mask, true, (t += 16))
    // The chunk's middle in render space (104, 4, 4), and two chunks on (116 is 64 gibsons in, past the soft band).
    expect(chunkMaskAt(mask, 104, 4, 4)).toBeCloseTo(CHUNK_DIM, 5)
    expect(chunkMaskAt(mask, 116, 4, 4)).toBe(1)
    // As the CPU reading in gibsons does, across the wall.
    for (let g = 20; g <= 44; g += 2) expect(chunkMaskAt(mask, 100 + g / 4, 4, 4)).toBeCloseTo(chunkMaskLight(mask, [g, 16, 16]), 5)
  })

  it('reads render space through the blocks\' frame', () => {
    const world = field([[0, 0, 0]])
    const mask = newChunkMask()
    // Blocks drawn at a zoom of 2^2 from a corner 100 render units off: a gibson is a quarter unit.
    const frame = new Matrix4().makeScale(0.25, 0.25, 0.25).setPosition(100, 0, 0)
    placeChunkMask(mask, world, [0, 0, 0], frame)
    let t = 0
    for (let i = 0; i <= 60; i++) stepChunkMask(mask, true, (t += 16))
    const m = mask.uniforms.uChunkMaskMatrix.value
    // The chunk's middle (16 gibsons in) is render (104, 4, 4): texel HALF + 0.5 on each axis (the mask's corner HALF chunks back).
    const p = { x: 104, y: 4, z: 4 }
    const e = m.elements
    const tx = e[0] * p.x + e[4] * p.y + e[8] * p.z + e[12]
    const ty = e[1] * p.x + e[5] * p.y + e[9] * p.z + e[13]
    const tz = e[2] * p.x + e[6] * p.y + e[10] * p.z + e[14]
    expect([tx, ty, tz].map((v) => Math.round(v * 1000) / 1000)).toEqual([HALF + 0.5, HALF + 0.5, HALF + 0.5])
  })
})

describe('the scan only starts easing when a target changed', () => {
  it('a scan with nothing changed leaves the mask settled, and a surveyed chunk starts it', () => {
    const world = field([[0, 0, 0]])
    const { mask, t } = settled(world)
    expect(mask.easing).toBe(false)
    // Past a scan period with no change: still nothing eases.
    stepChunkMask(mask, true, t + MASK_SCAN_MS + 16)
    expect(mask.easing).toBe(false)
    // A chunk surveyed: the next scan sees it and eases.
    survey(world, 1, 0, 0)
    stepChunkMask(mask, true, t + 2 * MASK_SCAN_MS + 32)
    expect(mask.target[((HALF * MASK_SIDE) + HALF) * MASK_SIDE + HALF + 1]).toBe(1)
    expect(mask.easing).toBe(true)
  })

  it('placing again in the same chunk does not look again, and a move to another chunk does', () => {
    const world = field([[0, 0, 0]])
    const { mask, t } = settled(world)
    survey(world, 1, 0, 0)
    placeChunkMask(mask, world, [0, 0, 0], new Matrix4(), t)
    expect(mask.easing).toBe(false)
    expect(mask.held).toBe(1)
    placeChunkMask(mask, world, [1, 0, 0], new Matrix4(), t)
    expect(mask.easing).toBe(true)
    expect(mask.held).toBe(2)
  })
})
