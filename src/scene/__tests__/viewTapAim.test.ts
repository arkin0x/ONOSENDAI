/**
 * viewTapAim.test.ts - where a finger in VIEW points (scene/ViewTapLayer.tsx
 * aimViewTap; owner, 2026-12-03): a block's face cell, the snapped work plane
 * through the cursor in open space (upright to a level camera, flat to a
 * steep one), and a far tap held within MAX_TAP_CELLS of the cursor.
 *
 * A real field (a slab of blocks three thick across the view, as
 * shardOcclusion.test.tsx builds it) and a real camera; no renderer.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { BufferGeometry, Float32BufferAttribute, Object3D, PerspectiveCamera, Points, Raycaster as ThreeRaycaster, Vector2, Vector3, type Intersection, type Ray, type Raycaster } from 'three'
import { PICK_MIN_PX, fingerPick } from '../StopField'
import { aimViewTap, opensUnder } from '../ViewTapLayer'
import { useCyberspace } from '../../store/useCyberspace'
import { setTerrainSession, type TerrainSession } from '../../store/useTerrain'
import { commitAnchor, commitScale } from '../../lib/renderFrame'
import { TerrainWorld } from '../../lib/terrain/world'
import { idx } from '../../lib/terrain/coords'
import { MAX_TAP_CELLS } from '../../lib/viewTap'
import type { ViewAxes } from '../../lib/space'

vi.mock('../../lib/terrain/blocksClient', () => ({ meshChunkAsync: () => new Promise(() => {}) }))

const ORIGIN = { x: 0x1000000n, y: 0x2000000n, z: 0x3000000n, plane: 0 }
// The cursor at the chunk's middle: the cell (16, 16, 16) is centred on render 0.
const ANCHOR = { x: ORIGIN.x + 16n, y: ORIGIN.y + 16n, z: ORIGIN.z + 16n }
/** The slab: cells z 13 to 15, its near face at render z -0.5. */
const SLAB = [13, 15] as const
const SIZE = 800
const canvas = { getBoundingClientRect: () => ({ left: 0, top: 0, width: SIZE, height: SIZE }) } as unknown as HTMLElement

let axes: ViewAxes

function session(): TerrainSession {
  const world = new TerrainWorld(ORIGIN, axes)
  const slot = world.slotAt(0, 0, 0, true)!
  const blocks = new Uint8Array(32 * 32 * 32)
  for (let x = 0; x < 32; x++) for (let y = 0; y < 32; y++) for (let z = SLAB[0]; z <= SLAB[1]; z++) blocks[idx(x, y, z)] = 1
  slot.blocks = blocks
  slot.own = blocks
  slot.surveyed = true
  return { owner: 'local', plane: 0, world, pending: new Map(), layers: new Map(), surveyedKeys: new Set(), unreadable: new Set(), building: new Set(), nextSeq: 0, db: null } as unknown as TerrainSession
}

/** A camera at `at` looking at `target`, square. */
function camera(at: [number, number, number], target: [number, number, number] = [0, 0, 0]): PerspectiveCamera {
  const c = new PerspectiveCamera(50, 1, 0.1, 5000)
  c.position.set(...at)
  c.lookAt(new Vector3(...target))
  c.updateMatrixWorld()
  c.updateProjectionMatrix()
  return c
}

const S = () => useCyberspace.getState()
const off = (p: { x: bigint; y: bigint; z: bigint }): [number, number, number] => [Number(p.x - ANCHOR.x), Number(p.y - ANCHOR.y), Number(p.z - ANCHOR.z)]

beforeEach(() => {
  useCyberspace.setState({ anchor: ANCHOR, position: ANCHOR, cursor: ANCHOR, scaleExp: 0, plane: 0, anchorPlane: 0, walking: false })
  commitAnchor(ANCHOR)
  commitScale(0)
  axes = S().axes()
})
afterEach(() => { setTerrainSession(null) })

describe('a tap on a block', () => {
  it('is the cell on the face the finger points at: the cell a placed block would fill', () => {
    setTerrainSession(session())
    // The slab's front cells are z 15 and the cursor's cell z 16 sits against them; the camera stands on that side,
    // wherever the view puts cyberspace's +z on screen (render z is cyberspace z times axes.out.dir).
    const side = axes.out.axis === 'z' ? axes.out.dir : 1
    const cam = camera([0, 0, 10 * side], [0, 0, -5 * side])
    const aim = aimViewTap(cam, canvas, SIZE / 2, SIZE / 2)!
    expect(aim.plane).toBeNull()
    expect(off(aim.position)).toEqual([0, 0, 0])
    // Off the centre: still the face cell (z 16), another x and y.
    const offc = aimViewTap(cam, canvas, SIZE / 2 + 120, SIZE / 2 - 120)!
    expect(offc.plane).toBeNull()
    const [x, y, z] = off(offc.position)
    expect(z).toBe(0)
    expect(Math.abs(x)).toBeGreaterThan(0)
    expect(y).toBeGreaterThan(0)
  })
})

describe('a tap toward the edge of the blocks held round you', () => {
  it('lands on a block drawn there, and passes through the same block once its group is dropped (not drawn)', () => {
    const side = axes.out.axis === 'z' ? axes.out.dir : 1
    const cam = camera([0, 0, 10 * side], [0, 0, -5 * side])
    // The head moved up the field's y, the cursor left where it is. A head in another chunk sends the field after it
    // (store/useTerrain.ts follow), so the test field is laid again after each move.
    const headAt = (n: bigint): void => {
      useCyberspace.setState({ position: { x: ANCHOR.x, y: ANCHOR.y + n, z: ANCHOR.z } })
      setTerrainSession(session())
    }
    // The finger's block (16, 16, 15) lies in the group centred on (18, 18, 14). 30 blocks up it is under 30 off:
    // drawn, so the tap is the block's face cell, as at the cursor.
    headAt(30n)
    const drawn = aimViewTap(cam, canvas, SIZE / 2, SIZE / 2)!
    expect(drawn.plane).toBeNull()
    expect(off(drawn.position)).toEqual([0, 0, 0])
    // 70 blocks up it is 68 off, past EDGE_FAR (64): dropped, so the tap meets the open space behind it.
    headAt(70n)
    const dropped = aimViewTap(cam, canvas, SIZE / 2, SIZE / 2)!
    expect(dropped.plane).not.toBeNull()
  })
})

describe('a tap in open space', () => {
  it('a level camera: the upright plane through the cursor, square to the camera', () => {
    const aim = aimViewTap(camera([0, 0, 12]), canvas, SIZE / 2 + 150, SIZE / 2 - 80)!
    expect(aim.plane).toBe(2)
    const [x, y, z] = off(aim.position)
    expect(z).toBe(0)
    expect(x).toBeGreaterThan(0)
    expect(y).toBeGreaterThan(0)
    expect(aim.render).toEqual([x, y, z])
  })

  it('turned to look along x: the upright plane square to x', () => {
    const aim = aimViewTap(camera([12, 1, 0]), canvas, SIZE / 2 + 100, SIZE / 2)!
    expect(aim.plane).toBe(0)
    expect(off(aim.position)[0]).toBe(0)
  })

  it('a steep camera: the flat plane at the cursor\'s height', () => {
    const aim = aimViewTap(camera([0, 12, 3]), canvas, SIZE / 2 + 140, SIZE / 2 + 60)!
    expect(aim.plane).toBe(1)
    const [x, y] = off(aim.position)
    expect(y).toBe(0)
    expect(x).toBeGreaterThan(0)
  })

  it('a far tap, near the horizon, is held within MAX_TAP_CELLS of the cursor', () => {
    const aim = aimViewTap(camera([0, 60, 55]), canvas, SIZE / 2, 2)!
    expect(aim.plane).toBe(1)
    const c = off(aim.position)
    expect(Math.hypot(...c)).toBeLessThanOrEqual(MAX_TAP_CELLS + 1)
    expect(Math.hypot(...c)).toBeGreaterThan(MAX_TAP_CELLS / 2)
  })

  it('the blocks behind the cursor\'s plane stay out of it when the finger misses them', () => {
    setTerrainSession(session())
    // Looking down from above the slab's top, at open space beside it: no block on that ray, so the plane.
    const aim = aimViewTap(camera([0, 40, 10], [0, 0, 10]), canvas, SIZE / 2, SIZE / 2)!
    expect(aim.plane).toBe(1)
  })
})

/**
 * A stand-in for a shard's tap target (scene/TapTarget.tsx): it claims a tap
 * `distance` along any ray, and a finger held on it puts the cursor at `at`.
 */
function shardTarget(distance: number, at: { x: bigint; y: bigint; z: bigint }): Object3D {
  const o = new Object3D()
  o.raycast = (_r: Raycaster, out: Intersection[]) => { out.push({ distance, object: o, point: new Vector3() } as Intersection) }
  o.userData.tapJudge = (_ray: Ray, d: number) => ({ distance: d, soft: false })
  o.userData.aimAt = () => at
  return o
}

describe('a finger on a shard', () => {
  const shardAt = { x: ANCHOR.x + 7n, y: ANCHOR.y + 2n, z: ANCHOR.z - 1n }

  it('in open space: the shard\'s cell, what its tap does, shown as the ghost', () => {
    const aim = aimViewTap(camera([0, 0, 12]), canvas, SIZE / 2 + 150, SIZE / 2 - 80, [shardTarget(9, shardAt)])!
    expect(aim.plane).toBeNull()
    expect(aim.position).toEqual(shardAt)
  })

  it('in front of a block: the shard; behind it: the block\'s face', () => {
    setTerrainSession(session())
    const side = axes.out.axis === 'z' ? axes.out.dir : 1
    const cam = camera([0, 0, 10 * side], [0, 0, -5 * side])
    // The slab's face is about 10.5 off: a shard 4 off stands in front of it, one 30 off behind it.
    expect(aimViewTap(cam, canvas, SIZE / 2, SIZE / 2, [shardTarget(4, shardAt)])!.position).toEqual(shardAt)
    const behind = aimViewTap(cam, canvas, SIZE / 2, SIZE / 2, [shardTarget(30, shardAt)])!
    expect(off(behind.position)).toEqual([0, 0, 0])
  })

  it('a tap target that opens something (a star, a coin, a message: no cell of its own) has the finger: no cell, no ghost (owner, 2026-12-07: stars could not be tapped)', () => {
    const t = shardTarget(5, shardAt)
    t.userData.aimAt = undefined
    const cam = camera([0, 0, 12])
    expect(aimViewTap(cam, canvas, SIZE / 2 + 150, SIZE / 2 - 80, [t])).toBeNull()
    expect(opensUnder(cam, canvas, SIZE / 2 + 150, SIZE / 2 - 80, [t])).toBe(true)
    // A shard is no such target, and nothing under the finger is none either.
    expect(opensUnder(cam, canvas, SIZE / 2, SIZE / 2, [shardTarget(5, shardAt)])).toBe(false)
    expect(opensUnder(cam, canvas, SIZE / 2, SIZE / 2, [])).toBe(false)
  })

  it('such a target behind a block leaves the finger to the block\'s face', () => {
    setTerrainSession(session())
    const side = axes.out.axis === 'z' ? axes.out.dir : 1
    const cam = camera([0, 0, 10 * side], [0, 0, -5 * side])
    const t = shardTarget(30, shardAt)
    t.userData.aimAt = undefined
    expect(off(aimViewTap(cam, canvas, SIZE / 2, SIZE / 2, [t])!.position)).toEqual([0, 0, 0])
    const near = shardTarget(4, shardAt)
    near.userData.aimAt = undefined
    expect(aimViewTap(cam, canvas, SIZE / 2, SIZE / 2, [near])).toBeNull()
  })
})

describe('Earth\'s hyperjump dots take a fingertip (owner, 2026-12-07: "Earth hyperjump anchors can\'t be tapped")', () => {
  /** One dot at the origin, seen from `away` along z, the tap `px` CSS pixels to its side on an 800px-high canvas. */
  function hits(away: number, px: number): Intersection[] {
    const geometry = new BufferGeometry()
    geometry.setAttribute('position', new Float32BufferAttribute([0, 0, 0], 3))
    const dots = new Points(geometry)
    dots.updateMatrixWorld()
    const cam = camera([0, 0, away])
    const ray = new ThreeRaycaster()
    ray.params.Points.threshold = 0.35
    // The pixel's NDC: px to the right of the middle.
    ray.setFromCamera(new Vector2((px / SIZE) * 2, 0), cam)
    const out: Intersection[] = []
    fingerPick(SIZE).call(dots, ray, out)
    return out
  }

  it('within PICK_MIN_PX on screen at any distance, and never wider than that far off', () => {
    // Far off (VIEW of Earth): 0.35 units is a few pixels; 10px still takes it, 20px does not.
    expect(hits(2000, 10)).toHaveLength(1)
    expect(hits(2000, PICK_MIN_PX + 6)).toHaveLength(0)
    // Close by, the old 0.35 units is wider than a fingertip and stays.
    expect(hits(2, 40)).toHaveLength(1)
  })
})
