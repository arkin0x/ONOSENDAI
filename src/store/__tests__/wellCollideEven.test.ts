/**
 * wellCollideEven.test.ts - the walker against a cube on a gravity well (`?wellbuild=1`), as the owner tried it
 * (2027-01-02): "just place a cube in wellbuild and try running up against it from every side with your avatar. Then
 * do it from different camera angles along each axis; you'll find that the avatar's collision with the cube is uneven",
 * and "I can force my way through most shards' walls and get inside them just by walking into them for a second or two".
 *
 * A wall two blocks high (a single block is a stair, climbed) and a cube shard, on the well's top, a side and its
 * underside, walked into along the face's two grid ways and the four ways between them (the camera looking that way):
 * the walker's middle comes to rest BODY_ROOM from the cube (lib/wellGrid/bodyRoom.ts) every time, and never gets inside
 * it, for ten seconds at 60 and 30 frames a second and at uneven frames. The walk is the real one (fluid WALK held by
 * the sandbox well, its builds' sweep). EVEN_TABLE=<file> writes the table of stops. Nothing is sent.
 */
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

vi.hoisted(() => {
  const m = new Map<string, string>()
  ;(globalThis as { localStorage?: Storage }).localStorage = {
    get length() { return m.size },
    clear: () => m.clear(),
    getItem: (k: string) => m.get(k) ?? null,
    key: (i: number) => [...m.keys()][i] ?? null,
    removeItem: (k: string) => { m.delete(k) },
    setItem: (k: string, v: string) => { m.set(k, String(v)) },
  }
})

vi.mock('../../lib/workers', () => ({ postProof: vi.fn(), cancelProof: vi.fn(), setProofHandler: vi.fn() }))
vi.mock('../../lib/calibration', async (orig) => {
  const mod = await orig<typeof import('../../lib/calibration')>()
  return { ...mod, recommendedHopHeight: () => 40 }
})
// The walk's limits off: the mocked proofs never confirm, and the limits would pause the walk (store/walkLimits.ts).
vi.mock('../walkLimits', async (orig) => {
  const mod = await orig<typeof import('../walkLimits')>()
  return { ...mod, walkLimitsOn: () => false, walkSpeedFactor: () => 1 }
})
vi.mock('../../lib/relay', async (orig) => {
  const mod = await orig<typeof import('../../lib/relay')>()
  const { offlineRelay } = await import('../../test/offlineRelay')
  return { ...mod, ...offlineRelay, publishMany: vi.fn(async () => ({ ok: true })), query: vi.fn(async () => []), queryAny: vi.fn(async () => []) }
})

import { newShard, type ShardModel } from 'sno-core/shards'
import { useCyberspace } from '../useCyberspace'
import { tickFall, useWalk } from '../useWalk'
import { useShards } from '../useShards'
import { useWorkshop } from '../useWorkshop'
import { clearWalls } from '../walkWalls'
import { groundFluid, resetFluid, tickFluid } from '../walkFluid'
import { useFluidWalk } from '../fluidSwitch'
import { walkFacing } from '../../lib/walkEye'
import { useCalibration } from '../../lib/calibration'
import { resetWalkClock } from '../../lib/stallDt'
import { canonicalQuaternion, type Position, type ViewAxes } from '../../lib/space'
import { walkKeyDown, walkKeyUp, walkKeysReleased } from '../../hooks/useKeyboard'
import { wellField, wellHold, wellWalker, resetWellHold } from '../wellHold'
import { setWellBuildForTest } from '../../lib/wellGrid/switch'
import { SANDBOX_CORES, appliedOf, buildsOf, cellKey, placedWell, resetWellBuildForTest, shardWallsOf, useWellBuilds, wellBuildsHook, wellPending } from '../wellBuilds'
import { firstShardWall } from '../../lib/wellGrid/shardWalls'
import { BODY_ROOM } from '../../lib/wellGrid/bodyRoom'
import { cellOf, rayWalk } from '../../lib/wellGrid/wellGrid'
import { cellAxes } from '../../lib/wellGrid/wellStep'

type V3 = [number, number, number]
const AXES: ViewAxes = { right: { axis: 'x', dir: 1 }, up: { axis: 'y', dir: 1 }, out: { axis: 'z', dir: 1 } }
const worldItemsOriginal = useShards.getState().worldItems
let clock = 1_000_000
/** The rig's frame (Scene.tsx Rig): fluid WALK, the fall, then the ground under the walker. */
function frame(ms = 16): void {
  clock += ms
  vi.advanceTimersByTime(ms)
  tickFluid(clock)
  tickFall(clock)
  groundFluid(clock)
}

let start: Position
const modelOfOriginal = wellPending.modelOf
/** The sandbox well's centre gibson (its centre is that gibson's middle, as the walker's point is its gibson's). */
let centre: Position

beforeEach(async () => {
  vi.spyOn(performance, 'now').mockImplementation(() => clock)
  walkKeysReleased()
  useWalk.getState().exit()
  useWalk.getState().setGravity(false)
  useFluidWalk.setState({ on: true, paused: false, resumedAt: 0 })
  useShards.setState({ worldItems: () => [] })
  useWorkshop.setState({ open: false })
  clearWalls()
  useCyberspace.setState({ cloudPrefs: { ...useCyberspace.getState().cloudPrefs, mode: 'off' }, scaleExp: 0, view: canonicalQuaternion() })
  await useCyberspace.getState().respawn()
  useCyberspace.getState().cancel()
  useCalibration.setState({ cantorMsByHeight: undefined })
  start = { ...useCyberspace.getState().position }
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval'] })
  resetFluid()
  resetWalkClock()
  setWellBuildForTest(true)
})

afterEach(() => {
  resetWalkClock()
  walkKeysReleased()
  useWalk.getState().exit()
  useFluidWalk.setState({ on: false })
  useShards.setState({ worldItems: worldItemsOriginal })
  walkFacing.valid = false
  resetFluid()
  resetWellBuildForTest()
  setWellBuildForTest(null)
  wellField.clear()
  resetWellHold()
  wellPending.modelOf = modelOfOriginal
  vi.useRealTimers()
  vi.restoreAllMocks()
})


const key = (code: string) => ({ code, ctrlKey: false, shiftKey: false, altKey: false, metaKey: false, preventDefault: () => {} })
const len = (a: readonly number[]): number => Math.hypot(a[0], a[1], a[2])
const unit3 = (a: readonly number[]): V3 => { const l = len(a); return [a[0] / l, a[1] / l, a[2] / l] }
const cross3 = (a: readonly number[], b: readonly number[]): V3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]]

/** A closed box from `lo` to `hi`, model units from its origin. */
function box(name: string, lo: V3, hi: V3): ShardModel {
  const vertices: ShardModel['vertices'] = []
  for (const x of [lo[0], hi[0]]) for (const y of [lo[1], hi[1]]) for (const z of [lo[2], hi[2]]) {
    const t = [x, y, z].map((v) => Math.round(v * 120))
    const p = t.map((v) => Math.floor(v / 120)) as V3
    const r = t.map((v, n) => v - p[n] * 120) as V3
    vertices.push(r.some((v) => v !== 0) ? { p, t: r, c: [1, 1, 1] } : { p, c: [1, 1, 1] })
  }
  const faces: Array<[number, number, number]> = []
  for (const [a, b, c, d] of [[0, 1, 3, 2], [4, 6, 7, 5], [0, 4, 5, 1], [2, 3, 7, 6], [0, 2, 6, 4], [1, 5, 7, 3]]) faces.push([a, b, c], [a, c, d])
  return { ...newShard(name), mode: 'solid', vertices, faces }
}

const FACES: Array<[string, V3]> = [['top', [0, 1, 0]], ['side', [1, 0, 0]], ['underside', [0, -1, 0]]]
const CUBE = box('Cube', [-0.5, 0, -0.5], [0.5, 1, 0.5])

interface Run { stop: number; inside: boolean; passed: boolean }

/**
 * The sandbox well planted so the walker stands on its face `n`, a cube (a block, or a cube shard) `ahead` gibsons
 * along the way `way` (a tangent way on that face: across, down, or between them), and W held for `ms` at `dt` a frame.
 */
function runInto(n: V3, way: (a: V3, d: V3) => V3, what: 'block' | 'shard', ms = 3000, dt: number | ((n: number) => number) = 16, wide = false): Run {
  const plane = useCyberspace.getState().plane
  const r = BigInt(SANDBOX_CORES)
  centre = { x: start.x - BigInt(n[0]) * (r + 1n), y: start.y - BigInt(n[1]) * (r + 1n), z: start.z - BigInt(n[2]) * (r + 1n) }
  const well = placedWell(centre, plane)
  useWellBuilds.setState({ wells: [well] })
  wellField.setSandbox(appliedOf([well]), clock)
  wellHold.builds = wellBuildsHook
  wellPending.modelOf = (id) => (id === 'cube' ? CUBE : null)
  useWalk.getState().setGravity(true)
  useWalk.getState().enter()
  useCyberspace.setState({ screenAxes: AXES })
  for (let t = 0; t < 90; t++) frame(16)
  expect(wellHold.active).toBe(true)
  expect(wellWalker.onCore).toBe(true)
  const g = well.grid
  const C = new Float64Array(3)
  const q = (): V3 => { wellField.centreOf(wellField.slotOf(well.key), C); return [wellWalker.p[0] - C[0], wellWalker.p[1] - C[1], wellWalker.p[2] - C[2]] }
  const here = cellOf(g, ...q())
  expect(here.f).toBe(FACE_OF.get(n.join())!)
  const ax = cellAxes(g, { ...here, k: 0 })
  const w = unit3(way(ax.across, ax.down))
  const p0 = q()
  const aim = [p0[0] + w[0] * 2.5, p0[1] + w[1] * 2.5, p0[2] + w[2] * 2.5]
  const cube = { ...cellOf(g, aim[0], aim[1], aim[2]), k: 0 }
  const b = buildsOf(well.id)
  // A wide wall: about eleven cells across the way, with no gap (a cell is 0.785 across on r 32).
  const side = unit3(cross3(way(ax.across, ax.down), unit3(p0)))
  if (what === 'block' && wide) {
    for (let s = -12; s <= 12; s++) {
      const c = { ...cellOf(g, aim[0] + side[0] * s * 0.35, aim[1] + side[1] * s * 0.35, aim[2] + side[2] * s * 0.35), k: 0 }
      b.blocks.set(cellKey(c), 1); b.blocks.set(cellKey({ ...c, k: 1 }), 1)
    }
  } else if (what === 'block') { b.blocks.set(cellKey(cube), 1); b.blocks.set(cellKey({ ...cube, k: 1 }), 1) }
  else b.shards.set(cellKey(cube), 'cube')
  useWellBuilds.setState((s) => ({ version: s.version + 1 }))
  const solid = (f: number, i: number, j: number, k: number): boolean => b.blocks.has(`${f}:${i}:${j}:${k}`)
  const walls = what === 'shard' ? shardWallsOf(well) : []
  if (what === 'shard') expect(walls.length).toBe(1)
  // Looking along the way, level on the face.
  const up0 = unit3(p0)
  walkFacing.forward = { x: w[0], y: w[1], z: w[2] }
  const rt = unit3(cross3(w, up0))
  walkFacing.right = { x: rt[0], y: rt[1], z: rt[2] }
  walkFacing.valid = true
  const inCube = (p: readonly number[]): boolean => {
    if (what === 'block') { const c = cellOf(g, p[0], p[1], p[2]); return c.k >= 0 && solid(c.f, c.i, c.j, c.k) }
    const m = walls[0].inv
    const l = [0, 1, 2].map((rr) => m[rr] * p[0] + m[4 + rr] * p[1] + m[8 + rr] * p[2] + m[12 + rr])
    return l[0] > -0.5 && l[0] < 0.5 && l[1] > 0 && l[1] < 1 && l[2] > -0.5 && l[2] < 0.5
  }
  /** The nearest face of the cube from the walker's middle (half a body up), level, over 180 ways. */
  const clearance = (p: V3): number => Math.min(...[0.05, 0.5, 0.95].map((h) => clearanceAt(p, h)))
  const clearanceAt = (p: V3, hgt: number): number => {
    const u = unit3(p)
    const o: V3 = [p[0] + u[0] * hgt, p[1] + u[1] * hgt, p[2] + u[2] * hgt]
    if (inCube(o)) return 0
    const e1 = unit3(cross3(u, Math.abs(u[0]) < 0.9 ? [1, 0, 0] : [0, 1, 0]))
    const e2 = cross3(u, e1)
    let least = 3
    for (let s = 0; s < 180; s++) {
      const a = (s / 180) * Math.PI * 2
      const d: V3 = [e1[0] * Math.cos(a) + e2[0] * Math.sin(a), e1[1] * Math.cos(a) + e2[1] * Math.sin(a), e1[2] * Math.cos(a) + e2[2] * Math.sin(a)]
      if (what === 'block') {
        const h = rayWalk(g, o, d, 3, solid, false)
        if (h) least = Math.min(least, h.through === 'start' ? 0 : h.t)
      } else {
        const h = firstShardWall(walls, o, [d[0] * 3, d[1] * 3, d[2] * 3])
        if (h) least = Math.min(least, h.s * 3)
      }
    }
    return least
  }
  let stop = Infinity, inside = false, passed = false
  walkKeyDown(key('KeyW'))
  let t = 0, nf = 0
  while (t < ms) {
    const step = typeof dt === 'number' ? dt : dt(nf++)
    frame(step)
    t += step
    const p = q()
    const u = unit3(p)
    for (const hgt of [0.02, 0.25, 0.5, 0.75, 0.98]) if (inCube([p[0] + u[0] * hgt, p[1] + u[1] * hgt, p[2] + u[2] * hgt])) inside = true
    stop = Math.min(stop, clearance(p))
    // Past the wall: further along the way than its far face.
    if ((p[0] - p0[0]) * w[0] + (p[1] - p0[1]) * w[1] + (p[2] - p0[2]) * w[2] > 3.6) passed = true
  }
  walkKeyUp('KeyW')
  return { stop, inside, passed }
}

const FACE_OF = new Map<string, number>([['1,0,0', 0], ['-1,0,0', 1], ['0,1,0', 2], ['0,-1,0', 3], ['0,0,1', 4], ['0,0,-1', 5]])
const WAYS: Array<[string, (a: V3, d: V3) => V3]> = [
  ['+across', (a) => a], ['-across', (a) => [-a[0], -a[1], -a[2]]], ['+down', (_a, d) => d], ['-down', (_a, d) => [-d[0], -d[1], -d[2]]],
  ['+a+d', (a, d) => [a[0] + d[0], a[1] + d[1], a[2] + d[2]]], ['-a+d', (a, d) => [d[0] - a[0], d[1] - a[1], d[2] - a[2]]],
  ['+a-d', (a, d) => [a[0] - d[0], a[1] - d[1], a[2] - d[2]]], ['-a-d', (a, d) => [-a[0] - d[0], -a[1] - d[1], -a[2] - d[2]]],
]

describe('running into a cube on a well: the same stop on every face of the well, every side of the cube, every camera way (owner, 2027-01-02)', () => {
  const rows: string[] = []
  afterAll(async () => {
    if (!process.env.EVEN_TABLE) return
    const fs = await import('node:fs')
    fs.writeFileSync(process.env.EVEN_TABLE, ['what face way stop inside', ...rows].join('\n') + '\n')
  })
  for (const what of ['block', 'shard'] as const) for (const [fname, n] of FACES) for (const [wname, way] of WAYS) {
    it(`a ${what === 'block' ? 'wall of two blocks' : 'cube shard'} on the ${fname}, walking ${wname}: held BODY_ROOM off it, never inside`, () => {
      const r = runInto(n, way, what)
      rows.push(`${what} ${fname} ${wname} ${r.stop.toFixed(3)} ${r.inside}`)
      expect(r.inside).toBe(false)
      expect(Math.abs(r.stop - BODY_ROOM)).toBeLessThan(0.01)
    })
  }
  // Ten seconds pushed into it at 60 and 30 frames a second and at uneven frames (8 to 50 ms), straight and aslant.
  let seed = 7
  const uneven = (): number => { seed = (seed * 48271) % 2147483647; return 8 + (seed % 43) }
  for (const [rate, dt] of [['60 fps', 16], ['30 fps', 33], ['uneven frames', uneven]] as const) for (const what of ['block', 'shard'] as const) for (const [wname, way] of [WAYS[0], WAYS[4]]) {
    it(`ten seconds into a ${what === 'block' ? 'wall of two blocks' : 'cube shard'} at ${rate}, walking ${wname}: never inside`, () => {
      const r = runInto([0, 1, 0], way, what, 10_000, dt)
      rows.push(`${what} top ${wname}@${rate.replace(' ', '')} ${r.stop.toFixed(3)} ${r.inside}`)
      expect(r.inside).toBe(false)
      expect(r.stop).toBeGreaterThan(BODY_ROOM - 0.01)
    })
  }
})

describe('a wide wall of blocks on a well through long frames: held off it, never through it (the 2027-01-02 browser round)', () => {
  // A software-drawn browser runs at 2 to 3 frames a second; a phone hitches. The walk's stall cut holds a frame to 0.25 s.
  for (const dt of [100, 250, 400]) for (const [wname, way] of [WAYS[0], WAYS[2], WAYS[4]]) {
    it(`frames of ${dt} ms, walking ${wname}, ten seconds: never inside, never past`, () => {
      const r = runInto([0, 1, 0], way, 'block', 10_000, dt, true)
      expect(r.inside).toBe(false)
      expect(r.passed).toBe(false)
      expect(r.stop).toBeGreaterThan(BODY_ROOM - 0.01)
    })
  }
})
