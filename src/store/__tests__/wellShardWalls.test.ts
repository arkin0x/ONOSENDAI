/**
 * wellShardWalls.test.ts - still shards on a gravity well stop a walker by their own faces, as the world's shards do
 * (`?wellbuild=1`; owner, 2027-01-01: "Constrain for still shards on wells ... Honor constrainOf/blocks. Run sweepHit in
 * the well walker's sweep, with ground meaning a normal mostly along local up, plus snap and the camera test").
 *
 * The walk is the real one (fluid WALK's frame, held by the sandbox well, its builds' sweep: store/wellBuilds.ts
 * wellBuildsHook, lib/wellGrid/shardWalls.ts), and the camera is placed as the rig places it (scene/walkEyeRig.ts).
 *
 * - walking into a tall shard: held BODY_ROOM short of its faces, never inside it, the camera never nearer than the near plane's room;
 * - the same shard with its `constrain` OFF: walked through, as in the world;
 * - a low slab (half a gibson): stepped up onto, walked across and stepped off, as a block's step;
 * - a jump onto a shard 2 gibsons tall: stood on its top, and walked along it.
 *
 * Nothing is sent: every proof is answered here, and the relay is the offline one.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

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

import { Quaternion, Vector3 } from 'three'
import { newShard, type ShardModel } from 'sno-core/shards'
import { useCyberspace } from '../useCyberspace'
import { tickFall, useWalk } from '../useWalk'
import { useShards } from '../useShards'
import { useWorkshop } from '../useWorkshop'
import { clearWalls } from '../walkWalls'
import { groundFluid, resetFluid, tickFluid } from '../walkFluid'
import { useFluidWalk } from '../fluidSwitch'
import { walkFacing, walkGlide, walkRise } from '../../lib/walkEye'
import { useCalibration } from '../../lib/calibration'
import { resetWalkClock } from '../../lib/stallDt'
import { canonicalQuaternion, type Position, type ViewAxes } from '../../lib/space'
import { walkKeyDown, walkKeyUp, walkKeysReleased } from '../../hooks/useKeyboard'
import { wellField, wellHold, wellView, wellWalker, resetWellHold } from '../wellHold'
import { setWellBuildForTest } from '../../lib/wellGrid/switch'
import { appliedOf, buildsOf, placedFor, placedWell, resetWellBuildForTest, shardWallsOf, useWellBuilds, wellBuildsHook, wellBuildsOpen, wellPending, type SandboxWell } from '../wellBuilds'
import { wallMesh, withConstrain } from '../../lib/walkConstrain'
import { poseShardWall } from '../../lib/wellGrid/shardWalls'
import { BODY_ROOM } from '../../lib/wellGrid/bodyRoom'
import { wellShardMatrix } from '../../lib/wellGrid/shardPose'
import { EYE_ROOM, WalkEyeRig } from '../../scene/walkEyeRig'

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

/** A closed box from `lo` to `hi`, model units from its origin (a stand-in shape). */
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

/** The sandbox well planted under the walker, and `model` standing on its +y face at cell (40, 32), its origin on the ground. */
function shardWell(model: ShardModel): SandboxWell {
  const plane = useCyberspace.getState().plane
  centre = placedFor(start, plane, null)
  const well = placedWell(centre, plane)
  useWellBuilds.setState({ wells: [well] })
  wellField.setSandbox(appliedOf([well]), clock)
  wellHold.builds = wellBuildsHook
  wellPending.modelOf = (id) => (id === 'piece' ? model : null)
  const b = buildsOf(well.id)
  b.shards.set('2:40:32:0', 'piece')
  useWellBuilds.setState((s) => ({ version: s.version + 1 }))
  return well
}

/** The drawn feet in the shard's model frame (render axes, model units): as its walls are posed, whether it has any or not. */
function inModel(well: SandboxWell, p: V3): V3 {
  const m = shardWallsOf(well)[0]?.inv ?? poseShardWall(wallMesh(withConstrain(box('Probe', [0, 0, 0], [1, 1, 1]), 'all'), []), wellShardMatrix(well.grid, { f: 2, i: 40, j: 32, k: 0 }, 0), 0, 1)!.inv
  return [0, 1, 2].map((r) => m[r] * p[0] + m[4 + r] * p[1] + m[8 + r] * p[2] + m[12 + r]) as V3
}

/** How far a point is outside a box (0 inside). */
function outside(q: V3, lo: V3, hi: V3): number {
  const d = [0, 1, 2].map((k) => Math.max(lo[k] - q[k], 0, q[k] - hi[k]))
  return Math.hypot(d[0], d[1], d[2])
}

/** Into WALK on the well, facing +x. */
function enterWalk(): void {
  useWalk.getState().setGravity(true)
  useWalk.getState().enter()
  useCyberspace.setState({ screenAxes: AXES })
  for (let t = 0; t < 60; t++) frame(16)
  expect(wellHold.active).toBe(true)
  expect(wellWalker.onCore).toBe(true)
  walkFacing.forward = { x: 1, y: 0, z: 0 }
  walkFacing.right = { x: 0, y: 0, z: 1 }
  walkFacing.valid = true
}

/** The walker's feet as drawn (the rig's walker point), gibsons from the well's centre. */
function drawn(): V3 {
  const c = useCyberspace.getState().cursor
  return [Number(c.x - centre.x) + walkGlide.x, Number(c.y - centre.y) + walkGlide.y, Number(c.z - centre.z) + walkGlide.z]
}

const eyeVec = new Vector3()
const turn = new Quaternion()
const Y = new Vector3(0, 1, 0)
const upNow = new Vector3()
const look = new Vector3()

/** Where the camera is, gibsons from the well's centre: the rig's eye looking along +x laid flat, turned to the walker's up. */
function camera(rig: WalkEyeRig, shard: ShardModel | null): V3 {
  const cs = useCyberspace.getState()
  upNow.set(wellView.up[0], wellView.up[1], wellView.up[2]).normalize()
  turn.setFromUnitVectors(Y, upNow)
  // The rig's own look is upright, before the turn: along +x.
  look.set(1, 0, 0)
  rig.offset({
    shard, scaleExp: 0, axes: AXES, plane: cs.plane, cursor: cs.cursor, lead: [walkGlide.x, walkGlide.y, walkGlide.z],
    forward: { x: look.x, y: look.y, z: look.z }, up: { axis: 'y', dir: 1 }, turn, walls: true, stand: 2,
    rise: walkRise.offset < 0 ? { offset: walkRise.offset, axis: walkRise.up.axis, dir: walkRise.up.dir, lean: walkRise.well.on ? walkRise.well.up : undefined } : undefined,
    now: clock,
  }, eyeVec)
  // Drawn turned (wellRoll.ts rollCamera): the offset the rig gives back is before the turn.
  eyeVec.applyQuaternion(turn)
  const p = drawn()
  return [p[0] + eyeVec.x, p[1] + eyeVec.y, p[2] + eyeVec.z]
}

/** How far the nearest block is from `p` (gibsons from the well's centre), over 26 ways, up to `upTo`. */
function clearance(p: V3, upTo: number): number {
  const cs = useCyberspace.getState()
  const c = cs.cursor
  // The field's frame round the cursor: a gibson d spans d to d + 1.
  const q = [p[0] - Number(c.x - centre.x) + 0.5, p[1] - Number(c.y - centre.y) + 0.5, p[2] - Number(c.z - centre.z) + 0.5]
  let least = upTo
  for (let x = -1; x <= 1; x++) for (let y = -1; y <= 1; y++) for (let z = -1; z <= 1; z++) {
    if (!x && !y && !z) continue
    const l = Math.hypot(x, y, z)
    least = Math.min(least, wellBuildsOpen(c, cs.plane, q, [(x / l) * upTo, (y / l) * upTo, (z / l) * upTo]) * upTo)
  }
  return least
}

const key = (code: string) => ({ code, ctrlKey: false, shiftKey: false, altKey: false, metaKey: false, preventDefault: () => {} })
const len = (a: V3): number => Math.hypot(a[0], a[1], a[2])

/** How near the camera may come to a block: the near plane's room, less a hair for the rig's key (a sixteenth of it). */
const ROOM_KEPT = EYE_ROOM * (1 - 1 / 8)

const over = (g: { r: number }): number => len(drawn()) - g.r

describe('still shards on a well stop a walker (owner, 2027-01-01)', () => {
  for (const ms of [16, 33]) {
    it(`walking into a tall shard, a frame every ${ms} ms: held short of it, never inside, the camera kept out of it`, () => {
      const lo: V3 = [-2, 0, -2], hi: V3 = [2, 3, 2]
      const well = shardWell(box('Wall', lo, hi))
      enterWalk()
      const rig = new WalkEyeRig()
      let nearest = Infinity, worstRoom = Infinity, lowestEye = Infinity
      walkKeyDown(key('KeyW'))
      for (let t = 0; t < 3000 / ms; t++) {
        frame(ms)
        const q = inModel(well, drawn())
        // Never inside it (the feet a hair over the ground, up to the head).
        expect(outside(q, lo, hi)).toBeGreaterThan(0)
        nearest = Math.min(nearest, outside(q, lo, hi))
        const c = camera(rig, null)
        worstRoom = Math.min(worstRoom, clearance(c, 1))
        // Never down at the feet: the eye stays up at its height, along the feet's own up.
        const p = drawn()
        const u = p.map((x) => x / len(p)) as V3
        lowestEye = Math.min(lowestEye, (c[0] - p[0]) * u[0] + (c[1] - p[1]) * u[1] + (c[2] - p[2]) * u[2])
      }
      walkKeyUp('KeyW')
      // It walked right up to the face, and stopped BODY_ROOM short of it (the walker's width, lib/wellGrid/bodyRoom.ts), on the core.
      expect(nearest).toBeLessThan(BODY_ROOM + 0.02)
      expect(nearest).toBeGreaterThan(BODY_ROOM - 0.02)
      expect(wellWalker.onCore).toBe(true)
      expect(over(well.grid)).toBeLessThan(1e-3)
      expect(worstRoom).toBeGreaterThan(ROOM_KEPT)
      expect(lowestEye).toBeGreaterThan(0.875 - 0.1)
    })
  }

  it('the same shard with its constrain OFF: walked through, as in the world', () => {
    const lo: V3 = [-2, 0, -2], hi: V3 = [2, 3, 2]
    const well = shardWell(withConstrain(box('Mist', lo, hi), 'off'))
    enterWalk()
    // Through its middle, where its walls would be all round.
    let inside = false
    walkKeyDown(key('KeyW'))
    for (let t = 0; t < 200 && drawn()[0] < 12; t++) { frame(16); const q = inModel(well, drawn()); if (Math.abs(q[0]) < 1 && Math.abs(q[2]) < 1 && q[1] < 1) inside = true }
    walkKeyUp('KeyW')
    expect(inside).toBe(true)
    expect(drawn()[0]).toBeGreaterThan(10)
  })

  it('a low slab, half a gibson: stepped up onto, walked across on its top, stepped off', () => {
    const lo: V3 = [-3, 0, -3], hi: V3 = [3, 0.5, 3]
    const well = shardWell(box('Slab', lo, hi))
    enterWalk()
    let highest = 0, onTop = 0
    walkKeyDown(key('KeyW'))
    for (let t = 0; t < 400 && drawn()[0] < 14; t++) {
      frame(16)
      const q = inModel(well, drawn())
      highest = Math.max(highest, over(well.grid))
      if (Math.abs(q[1] - 0.5) < 0.01 && wellWalker.grounded) onTop++
      // Never in it.
      expect(q[1] >= 0.5 - 1e-3 || outside(q, lo, hi) > 0).toBe(true)
    }
    walkKeyUp('KeyW')
    for (let t = 0; t < 60; t++) frame(16)
    expect(drawn()[0]).toBeGreaterThan(12)
    expect(onTop).toBeGreaterThan(10)
    expect(highest).toBeGreaterThan(0.45)
    expect(highest).toBeLessThan(0.7)
    expect(over(well.grid)).toBeLessThan(1e-3)
    expect(wellWalker.onCore).toBe(true)
  })

  it('a jump standing pressed against a shard side: it rises, and W over the top lands on it', () => {
    const lo: V3 = [-3, 0, -3], hi: V3 = [3, 1.5, 3]
    const well = shardWell(box('Dais', lo, hi))
    enterWalk()
    walkKeyDown(key('KeyW'))
    for (let t = 0; t < 300; t++) { frame(16); if (outside(inModel(well, drawn()), lo, hi) < BODY_ROOM + 0.05) break }
    for (let t = 0; t < 30; t++) frame(16)
    walkKeyUp('KeyW')
    for (let t = 0; t < 30; t++) frame(16)
    expect(outside(inModel(well, drawn()), lo, hi)).toBeLessThan(BODY_ROOM + 0.05)
    expect(wellWalker.grounded).toBe(true)
    walkKeyDown(key('Space')); frame(16); walkKeyUp('Space')
    let highest = 0, held = false
    for (let t = 0; t < 200; t++) {
      frame(16)
      const q = inModel(well, drawn())
      highest = Math.max(highest, over(well.grid))
      if (!held && q[1] > 1.7) { walkKeyDown(key('KeyW')); held = true }
      if (held && Math.abs(q[0]) < 2 && Math.abs(q[2]) < 2) { walkKeyUp('KeyW'); held = false; break }
    }
    if (held) walkKeyUp('KeyW')
    expect(highest).toBeGreaterThan(1.7)
    for (let t = 0; t < 120; t++) frame(16)
    expect(inModel(well, drawn())[1]).toBeCloseTo(1.5, 2)
  })

  it('a jump onto a shard 2 gibsons tall: stood on its top, and walked along it', () => {
    const lo: V3 = [-3, 0, -3], hi: V3 = [3, 2, 3]
    const well = shardWell(box('Crate', lo, hi))
    enterWalk()
    walkKeyDown(key('KeyW'))
    let jumped = false, held = true
    for (let t = 0; t < 300; t++) {
      frame(16)
      const q = inModel(well, drawn())
      // Up against its side, JUMP; over its top, W let go, so it comes down on it.
      if (!jumped && outside(q, lo, hi) < 0.3) { walkKeyDown(key('Space')); frame(16); walkKeyUp('Space'); jumped = true }
      if (jumped && held && q[1] > 2.2 && Math.abs(q[0]) < 2.5 && Math.abs(q[2]) < 2.5) { walkKeyUp('KeyW'); held = false }
      if (jumped && wellWalker.grounded && q[1] > 1.9) break
    }
    if (held) walkKeyUp('KeyW')
    expect(jumped).toBe(true)
    for (let t = 0; t < 30; t++) frame(16)
    const q = inModel(well, drawn())
    expect(wellWalker.grounded).toBe(true)
    expect(q[1]).toBeCloseTo(2, 2)
    expect(Math.abs(q[0]) < 3 && Math.abs(q[2]) < 3).toBe(true)
    // Walking on along its top: still on it, level.
    walkKeyDown(key('KeyD'))
    for (let t = 0; t < 20; t++) { frame(16); expect(inModel(well, drawn())[1]).toBeGreaterThan(1.99) }
    walkKeyUp('KeyD')
  })
})
