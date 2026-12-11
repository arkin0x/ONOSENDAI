/**
 * walkEyeLead.test.ts - fluid WALK's eye is what meets a wall in front
 * (arkinox, 2026-12-11: when the WALK camera's eye is ahead of the avatar's
 * vertical centre line, walking into a wall pushed the eye back inside the
 * avatar until it was over the feet origin; "consider the eye as the forward
 * collision point"). store/walkFluid.ts eyeLimit, lib/walkEye.ts walkEyeLead.
 *
 * - forward into a wall, the walker stops when the eye is FLUID_EYE_GAP short
 *   of the face, not when its centre is FLUID_WALL_REACH into its gibson; an
 *   eye a whole gibson ahead stops the walker a gibson sooner;
 * - an eye that leads into a slab at head height that the body is held by
 *   stops there too, never inside it;
 * - backward and sideways, where the eye does not lead, nothing changed:
 *   FLUID_WALL_REACH, as before; and with no eye lead at all, nothing changed;
 * - up a steep stair (runs of 0.67, as the Maze Kit's) an eye a whole
 *   gibson and more ahead never takes the next riser for a wall: it climbs as high
 *   as a walker with no eye ahead;
 * - turned in place next to a wall, the eye swings toward it: the walker is
 *   never shoved back, and walking on into the wall goes no nearer it (the
 *   camera's own walls stop the eye, scene/walkEyeRig.ts); it still walks
 *   away and along the wall.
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

const posted: Array<{ id: number; mode: string; from: { x: bigint; y: bigint; z: bigint }; to: { x: bigint; y: bigint; z: bigint } }> = []
vi.mock('../../lib/workers', () => ({
  postProof: vi.fn((req: (typeof posted)[number]) => { posted.push(req) }),
  cancelProof: vi.fn(),
  setProofHandler: vi.fn(),
}))
const ceiling = vi.hoisted(() => ({ hopHeight: 40 }))
vi.mock('../../lib/calibration', async (orig) => {
  const mod = await orig<typeof import('../../lib/calibration')>()
  return { ...mod, recommendedHopHeight: () => ceiling.hopHeight }
})
vi.mock('../../lib/relay', async (orig) => {
  const mod = await orig<typeof import('../../lib/relay')>()
  const { offlineRelay } = await import('../../test/offlineRelay')
  return { ...mod, ...offlineRelay, publishMany: vi.fn(async () => ({ ok: true })), query: vi.fn(async () => []), queryAny: vi.fn(async () => []) }
})

import { newShard, type ShardModel } from 'sno-core/shards'
import { useCyberspace } from '../useCyberspace'
import { tickFall, useWalk } from '../useWalk'
import { useShards, type WorldItem } from '../useShards'
import { useWorkshop } from '../useWorkshop'
import { clearWalls, wallsBuilt } from '../walkWalls'
import { fluidState, resetFluid, tickFluid } from '../walkFluid'
import { useFluidWalk } from '../fluidSwitch'
import { walkEyeLead, walkFacing } from '../../lib/walkEye'
import { useCalibration } from '../../lib/calibration'
import { withConstrain, type Constrain } from '../../lib/walkConstrain'
import { resetWalkClock } from '../../lib/stallDt'
import { FLUID_EYE_GAP, FLUID_WALL_REACH } from '../../lib/fluidWalk'
import { canonicalQuaternion, type Position, type ViewAxes } from '../../lib/space'
import { walkKeyDown, walkKeyUp, walkKeysReleased } from '../../hooks/useKeyboard'
import { EYE_ROOM } from '../../scene/walkEyeRig'


/** Right +X, up +Y, toward the camera +Z: 'away' walks -Z. */
const AXES: ViewAxes = { right: { axis: 'x', dir: 1 }, up: { axis: 'y', dir: 1 }, out: { axis: 'z', dir: 1 } }

const worldItemsOriginal = useShards.getState().worldItems

type V3 = [number, number, number]

/** Closed boxes from `lo` to `hi`, in gibsons from the shard's origin, at unit 0 (as walkFluid.test.ts builds them). */
function boxes(name: string, c: Constrain, list: Array<[V3, V3]>): ShardModel {
  const vertices: ShardModel['vertices'] = []
  const faces: Array<[number, number, number]> = []
  for (const [lo, hi] of list) {
    const base = vertices.length
    for (const x of [lo[0], hi[0]]) for (const y of [lo[1], hi[1]]) for (const z of [lo[2], hi[2]]) {
      const t = [x, y, z].map((v) => Math.round(v * 120))
      const p = t.map((v) => Math.floor(v / 120)) as V3
      const r = t.map((v, n) => v - p[n] * 120) as V3
      vertices.push(r.some((v) => v !== 0) ? { p, t: r, c: [1, 1, 1] } : { p, c: [1, 1, 1] })
    }
    for (const [a, b, cc, d] of [[0, 1, 3, 2], [4, 6, 7, 5], [0, 4, 5, 1], [2, 3, 7, 6], [0, 2, 6, 4], [1, 5, 7, 3]]) {
      faces.push([base + a, base + b, base + cc], [base + a, base + cc, base + d])
    }
  }
  return withConstrain({ ...newShard(name), mode: 'solid', vertices, faces }, c)
}

/** The world holds exactly these shards, each with its origin `o` gibsons from `start`. */
function world(start: Position, ...placed: Array<[ShardModel, V3]>): WorldItem[] {
  const plane = useCyberspace.getState().plane as WorldItem['plane']
  const items: WorldItem[] = placed.map(([shard, o], n) => ({
    key: `w${n}-${shard.id}`, type: 'shard', at: { x: start.x + BigInt(o[0]), y: start.y + BigInt(o[1]), z: start.z + BigInt(o[2]) }, plane, height: 84, mine: false, shard,
  }))
  useShards.setState({ worldItems: () => items })
  return items
}

/** The ground's top one gibson under the start (the ground shard sits a gibson down). */
const FLOOR: [V3, V3] = [[-40, -1, -40], [40, 0, 40]]

/** Where the walker is drawn now, gibsons from `start` by axis: its anchor plus the smooth position. */
function drawn(start: Position): V3 {
  const c = useCyberspace.getState().cursor
  const f = fluidState().frac
  return [Number(c.x - start.x) + f.x, Number(c.y - start.y) + f.y, Number(c.z - start.z) + f.z]
}

function anchor(start: Position): V3 {
  const c = useCyberspace.getState().cursor
  return [Number(c.x - start.x), Number(c.y - start.y), Number(c.z - start.z)]
}

let clock = 1_000_000
/** One frame of `ms`: the hold's timers, fluid WALK, then the fall, as the rig runs them. */
function frame(ms = 16): void {
  clock += ms
  vi.advanceTimersByTime(ms)
  tickFluid(clock)
  tickFall(clock)
}

const key = (code: string) => ({ code, ctrlKey: false, shiftKey: false, altKey: false, metaKey: false, preventDefault: () => {} })
function down(code: string): void { walkKeyDown(key(code)) }
function up(code: string): void { walkKeyUp(code) }

/**
 * Facing `deg` degrees right of -Z, level, with the eye `ahead` gibsons in
 * front of the walker's point and `high` over it, turned with the body: what
 * the rig writes each frame (scene/walkEyeRig.ts).
 */
function face(deg: number, ahead = 0, high = 1.2): void {
  const r = (deg * Math.PI) / 180
  walkFacing.forward = { x: Math.sin(r), y: 0, z: -Math.cos(r) }
  walkFacing.right = { x: Math.cos(r), y: 0, z: Math.sin(r) }
  walkFacing.valid = true
  walkEyeLead.x = Math.sin(r) * ahead + 0
  walkEyeLead.y = high
  walkEyeLead.z = -Math.cos(r) * ahead + 0
  walkEyeLead.valid = true
}

/** Where the eye is drawn, gibsons from `start` by axis. */
function eyeAt(start: Position): V3 {
  const d = drawn(start)
  return [d[0] + walkEyeLead.x, d[1] + walkEyeLead.y, d[2] + walkEyeLead.z]
}

let start: Position

beforeEach(async () => {
  vi.spyOn(performance, 'now').mockImplementation(() => clock)
  walkKeysReleased()
  useWalk.getState().exit()
  useWalk.getState().setGravity(false)
  useFluidWalk.setState({ on: true, paused: false, resumedAt: 0 })
  useShards.setState({ worldItems: worldItemsOriginal })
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
  face(0)
})

afterEach(() => {
  resetWalkClock()
  walkKeysReleased()
  useWalk.getState().exit()
  useFluidWalk.setState({ on: false })
  walkFacing.valid = false
  walkEyeLead.valid = false
  walkEyeLead.x = walkEyeLead.y = walkEyeLead.z = 0
  resetFluid()
  vi.useRealTimers()
  vi.restoreAllMocks()
})

async function walk(gravity: boolean): Promise<void> {
  useWalk.getState().setGravity(gravity)
  useWalk.getState().enter()
  useCyberspace.setState({ screenAxes: AXES })
  frame(16)
  await wallsBuilt()
}

/** Hold `code` for `ms`, calling `each` after every frame; then let go and let the walker come to rest. */
function hold(code: string, ms: number, each: () => void = () => {}): void {
  down(code)
  for (let t = 0; t < ms; t += 16) { frame(16); each() }
  up(code)
  for (let t = 0; t < 600; t += 16) { frame(16); each() }
}

/** A wall across -Z whose face is 2.5 gibsons ahead of the start, on the ground (under gravity) or alone (gravity off). */
function wallAhead(gravity: boolean): void {
  if (gravity) world(start, [boxes('Ground', 'all', [FLOOR, [[-40, 0, -8], [40, 8, -2.5]]]), [0, -1, 0]])
  else world(start, [boxes('Wall', 'all', [[[-40, -5, -8], [40, 8, -2.5]]]), [0, 0, 0]])
}

describe('the eye is the forward collision point', () => {
  it('the gap the eye keeps is more than the room the camera keeps from a face, so the camera\'s own walls never pull it back', () => {
    expect(FLUID_EYE_GAP).toBeGreaterThan(EYE_ROOM)
    expect(FLUID_EYE_GAP - EYE_ROOM).toBeLessThan(0.05)
  })

  for (const gravity of [true, false]) {
    it(`forward into a wall with the eye 0.27 ahead (his operative's), the walker stops with the eye FLUID_EYE_GAP short of the face (gravity ${gravity ? 'on' : 'off'})`, async () => {
      wallAhead(gravity)
      face(0, 0.27)
      await walk(gravity)
      let nearest = Infinity
      hold('KeyW', 2500, () => { nearest = Math.min(nearest, eyeAt(start)[2] - -2.5) })
      // Never nearer the face than the gap, at any frame.
      expect(nearest).toBeGreaterThanOrEqual(FLUID_EYE_GAP - 1e-9)
      // And it got there: stopped at the gap, not short of it.
      expect(eyeAt(start)[2] - -2.5).toBeLessThan(FLUID_EYE_GAP + 0.02)
      expect(anchor(start)).toEqual([0, 0, -2])
      // The walker's centre is that much further back than it used to stop (FLUID_WALL_REACH into its gibson).
      expect(drawn(start)[2]).toBeGreaterThan(-2 - FLUID_WALL_REACH + 0.2)
    })
  }

  it('an eye a whole gibson ahead stops the walker in the gibson before, the eye still FLUID_EYE_GAP short of the face', async () => {
    wallAhead(true)
    face(0, 1)
    await walk(true)
    let nearest = Infinity
    hold('KeyW', 2500, () => { nearest = Math.min(nearest, eyeAt(start)[2] - -2.5) })
    expect(nearest).toBeGreaterThanOrEqual(FLUID_EYE_GAP - 1e-9)
    expect(eyeAt(start)[2] - -2.5).toBeLessThan(FLUID_EYE_GAP + 0.02)
    expect(anchor(start)).toEqual([0, 0, -1])
  })

  it('with no eye ahead (the icosahedron, an eye on the centre line), or no eye written, it stops where it always did', async () => {
    for (const lead of [0, null]) {
      clearWalls()
      resetFluid()
      useWalk.getState().exit()
      wallAhead(true)
      face(0, lead ?? 0)
      if (lead === null) walkEyeLead.valid = false
      await walk(true)
      hold('KeyW', 2500)
      expect(anchor(start)).toEqual([0, 0, -2])
      expect(drawn(start)[2]).toBeCloseTo(-2 - FLUID_WALL_REACH, 9)
    }
  })

  it('a slab at head height that holds the body: the eye leading into it stops at its face, never inside it', async () => {
    // Ground, and a slab from 0.7 over the ground (under the body's top, so the body is held by it) up out of reach, its face 2.5 ahead.
    world(start, [boxes('Ground', 'all', [FLOOR, [[-40, 0.7, -8], [40, 8, -2.5]]]), [0, -1, 0]])
    face(0, 0.27, 0.5)
    await walk(true)
    let nearest = Infinity
    hold('KeyW', 2500, () => { nearest = Math.min(nearest, eyeAt(start)[2] - -2.5) })
    expect(anchor(start)).toEqual([0, 0, -2])
    expect(nearest).toBeGreaterThanOrEqual(FLUID_EYE_GAP - 1e-9)
    expect(eyeAt(start)[2] - -2.5).toBeLessThan(FLUID_EYE_GAP + 0.02)
  })
})

describe('stairs', () => {
  it('up a steep stair (a riser every 0.67) with the eye 1.4 ahead, it climbs as high as with no eye ahead', async () => {
    const climbTo = async (ahead: number): Promise<V3> => {
      clearWalls()
      resetFluid()
      useWalk.getState().exit()
      // Risers of 1 every 0.67 from 0.5 ahead, eight of them, then the top runs on.
      const steps: Array<[V3, V3]> = [FLOOR]
      for (let i = 1; i <= 8; i++) steps.push([[-40, 0, -40], [40, i, -(0.5 + 0.67 * (i - 1))]])
      world(start, [boxes('Stair', 'all', steps), [0, -1, 0]])
      face(0, ahead)
      await walk(true)
      hold('KeyW', 2500)
      return anchor(start)
    }
    const plain = await climbTo(0)
    expect(plain[1]).toBe(8)
    const led = await climbTo(1.4)
    expect(led[1]).toBe(8)
    expect(led[2]).toBeLessThan(-12)
  })
})

describe('where the eye does not lead, nothing changed', () => {
  it('backing into a wall behind: held FLUID_WALL_REACH into its gibson, as before (the eye trails)', async () => {
    // The wall behind, across +Z, its face 2.5 behind the start.
    world(start, [boxes('Ground', 'all', [FLOOR, [[-40, 0, 2.5], [40, 8, 8]]]), [0, -1, 0]])
    face(0, 0.4)
    await walk(true)
    hold('KeyS', 2500)
    expect(anchor(start)).toEqual([0, 0, 2])
    expect(drawn(start)[2]).toBeCloseTo(2 + FLUID_WALL_REACH, 9)
  })

  it('stepping sideways into a wall: held FLUID_WALL_REACH into its gibson, as before', async () => {
    // A wall across +X, its face 2.5 to the right.
    world(start, [boxes('Ground', 'all', [FLOOR, [[2.5, 0, -40], [8, 8, 40]]]), [0, -1, 0]])
    face(0, 0.4)
    await walk(true)
    hold('KeyD', 2500)
    expect(anchor(start)).toEqual([2, 0, 0])
    expect(drawn(start)[0]).toBeCloseTo(2 + FLUID_WALL_REACH, 9)
    expect(drawn(start)[2]).toBeCloseTo(0, 9)
  })
})

describe('turning in place next to a wall', () => {
  it('the eye swings toward the wall: the walker is never shoved, walking on goes no nearer, and it still walks away and along', async () => {
    // A wall across +X, its face 2.5 to the right: stepped into sideways, so the walker is FLUID_WALL_REACH into its gibson.
    world(start, [boxes('Ground', 'all', [FLOOR, [[2.5, 0, -40], [8, 8, 40]]]), [0, -1, 0]])
    face(0, 0.4)
    await walk(true)
    hold('KeyD', 2500)
    const at = drawn(start)
    expect(at[0]).toBeCloseTo(2 + FLUID_WALL_REACH, 9)
    // Turn to face the wall, a few degrees a frame: the eye swings 0.4 toward it, past its face.
    for (let deg = 0; deg <= 90; deg += 5) { face(deg, 0.4); frame(16) }
    expect(drawn(start)).toEqual(at)
    // Walk on into it: no nearer, and never pushed back.
    let least = Infinity, most = -Infinity
    hold('KeyW', 1500, () => { least = Math.min(least, drawn(start)[0]); most = Math.max(most, drawn(start)[0]) })
    expect(most).toBeLessThanOrEqual(at[0] + 1e-9)
    expect(least).toBeGreaterThanOrEqual(at[0] - 1e-9)
    expect(anchor(start)).toEqual([2, 0, 0])
    // Along the wall (facing it, A walks -Z): free.
    hold('KeyA', 1000)
    expect(drawn(start)[2]).toBeLessThan(-3)
    expect(drawn(start)[0]).toBeLessThanOrEqual(at[0] + 1e-9)
    // And away from it.
    hold('KeyS', 1000)
    expect(drawn(start)[0]).toBeLessThan(0)
  })
})
