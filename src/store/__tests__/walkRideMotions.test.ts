/**
 * walkRideMotions.test.ts - every anim motion holds and carries a walker in
 * WALK under GRAVITY, and contact publishes one hop (store/useWalk.ts, the
 * ride; store/walkWalls.ts; lib/walkMotion.ts motionMatrix). arkinox,
 * 2026-12-13: "shards with motion don't support collision?! ... only the
 * elevator motion has collision. spin and the other ones do not" and "the
 * elevator collision is jerky - i fall one gibson at a time while the object
 * im standing on lowers smoothly"; and the contact rule: "no hops are made
 * until you break contact with the moving object. so, the point you touched
 * and the point you leave is the hop you end up publishing".
 *
 * - each motion (turn, swing, slide, orbit, lift, path, path facing its way,
 *   and two together) holds its walker through a whole cycle: no fall,
 *   nothing queued, nothing published;
 * - a lift going down keeps the walker's feet on its top every frame, not a
 *   gibson at a time;
 * - a turntable carries the walker round and turns its facing with it, and a
 *   whole turn then a step off is one hop;
 * - a jump and a walk off the edge each end contact with one hop;
 * - a sweeping bar shoves a walker standing on a still floor, and the shove
 *   is one hop when it comes to rest;
 * - with fluid WALK on, the walker is drawn where its feet are, every frame,
 *   with no pop as contact begins, as the carry takes it across a gibson's
 *   edge, or as contact ends (store/walkFluid.ts groundFluid).
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

vi.hoisted(() => {
  // One fixed throwaway identity, so one fixed spawn, as walkGravity.test.ts does.
  const m = new Map<string, string>([['onosendai:nsec', 'nsec1tkpfjw7uzeyjxgrpr4mujt7nkzdpxw9n4dmwjcse57sjag83yq4q790w5c']])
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
import { fallState, rideClock, rideState, tickFall, tickRide, useWalk } from '../useWalk'
import { useShards, type WorldItem } from '../useShards'
import { useWorkshop } from '../useWorkshop'
import { clearWalls, setWallTime } from '../walkWalls'
import { groundFluid, resetFluid, tickFluid } from '../walkFluid'
import { useFluidWalk } from '../fluidSwitch'
import { useCalibration } from '../../lib/calibration'
import { withConstrain, type Constrain } from '../../lib/walkConstrain'
import { withAnim } from '../../lib/anim'
import { motionOffset } from '../../lib/walkMotion'
import { readAnim } from '../../lib/anim'
import { takeWalkTurn } from '../../lib/walkLook'
import { walkFacing, walkGlide, walkRide } from '../../lib/walkEye'
import { canonicalQuaternion, type Position, type ViewAxes } from '../../lib/space'
import { walkKeysReleased } from '../../hooks/useKeyboard'

/** Right +X, up +Y, toward the camera +Z. */
const AXES: ViewAxes = { right: { axis: 'x', dir: 1 }, up: { axis: 'y', dir: 1 }, out: { axis: 'z', dir: 1 } }

const worldItemsOriginal = useShards.getState().worldItems

type V3 = [number, number, number]

/** Closed boxes from `lo` to `hi`, in gibsons from the shard's origin, at unit 0 (as walkGravity.test.ts builds them). */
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


/** A 7 by 7 platform, 1 thick, its top 1 under the walker when its origin is 1 under the walker. */
const PLATFORM: [V3, V3] = [[-3.5, -1, -3.5], [3.5, 0, 3.5]]
/** A pit floor well under it, so nothing falls forever. */
const PIT: [V3, V3] = [[-20, -31, -20], [20, -30, 20]]

/** The world holds exactly these shards, each with its origin `o` gibsons from `start`. */
function world(start: Position, ...placed: Array<[ShardModel, V3]>): WorldItem[] {
  const plane = useCyberspace.getState().plane as WorldItem['plane']
  const items: WorldItem[] = placed.map(([shard, o], n) => ({
    key: `w${n}-${shard.id}`, type: 'shard', at: { x: start.x + BigInt(o[0]), y: start.y + BigInt(o[1]), z: start.z + BigInt(o[2]) }, plane, height: 84, mine: false, shard,
  }))
  useShards.setState({ worldItems: () => items })
  return items
}

/** The platform moving by `motion`, over the pit, both with their origin 1 under the walker. */
function platform(start: Position, motion: unknown[][]): WorldItem[] {
  return world(start, [withAnim(boxes('Platform', 'all', [PLATFORM]), motion).shard, [0, -1, 0]], [boxes('Pit', 'all', [PIT]), [0, -1, 0]])
}

/** A Unix second at the start of every cycle here. */
const T0 = 1_800_000_000
let clock = 1_000_000
let worldT = T0
/** One frame of `ms`: the ride, then the fall, as the rig runs them. */
function frame(ms = 16): void {
  clock += ms
  worldT += ms / 1000
  tickRide(worldT)
  tickFall(clock)
}
/** Frames until the world clock reads `t`, `each` after every frame. */
function until(t: number, each?: () => void): void {
  while (worldT + 1e-9 < t) { frame(Math.min(16, (t - worldT) * 1000)); each?.() }
}
/** The cursor from `p`, in gibsons. */
function rel(p: Position): [number, number, number] {
  const c = useCyberspace.getState().cursor
  return [Number(c.x - p.x), Number(c.y - p.y), Number(c.z - p.z)]
}

let start: Position

beforeEach(async () => {
  posted.length = 0
  clock = 1_000_000
  worldT = T0
  vi.spyOn(performance, 'now').mockImplementation(() => clock)
  ceiling.hopHeight = 40
  walkKeysReleased()
  useWalk.getState().exit()
  useWalk.getState().setGravity(false)
  useWalk.getState().setHardGravity(false)
  useFluidWalk.setState({ on: false, paused: false, resumedAt: 0 })
  useShards.setState({ worldItems: worldItemsOriginal })
  useWorkshop.setState({ open: false })
  clearWalls()
  setWallTime(T0)
  rideClock.now = () => worldT
  useCyberspace.setState({ cloudPrefs: { ...useCyberspace.getState().cloudPrefs, mode: 'off' }, scaleExp: 0, view: canonicalQuaternion() })
  await useCyberspace.getState().respawn()
  useCyberspace.getState().cancel()
  useCalibration.setState({ cantorMsByHeight: undefined })
  start = { ...useCyberspace.getState().position }
  walkFacing.valid = false
  resetFluid()
  takeWalkTurn()
})

afterEach(() => {
  walkKeysReleased()
  useWalk.getState().exit()
  walkFacing.valid = false
  resetFluid()
  vi.restoreAllMocks()
})

/** Into WALK with gravity on and the level keys. */
function walk(): void {
  useWalk.getState().setGravity(true)
  useWalk.getState().enter()
  useCyberspace.setState({ screenAxes: AXES })
}

/** Every motion of DECK-0003 §1.14, once, and two together; each with a cycle of `b` seconds. */
const MOTIONS: Array<[string, unknown[][], number]> = [
  ['turn', [['turn', 'y', 1, 8, 0]], 8],
  ['swing', [['swing', 'x', 6, 1, 4, 0]], 4],
  ['slide', [['slide', 'x', 240, 1, 6, 0]], 6],
  ['orbit', [['orbit', 'y', 240, 1, 8, 0]], 8],
  ['lift', [['lift', 'y', -960, 10, 1, 8, 0]], 8],
  ['path', [['path', 1, 8, 0, [0, 0, 0, 1], [240, 0, 0, 1], [240, 120, 240, 1]]], 8],
  ['path facing its way', [['path', 1, 8, 0, [0, 0, 0, 1], [240, 0, 0, 1], [240, 0, 240, 1]], ['face', 'path']], 8],
  ['turn and lift together', [['turn', 'y', 1, 8, 0], ['lift', 'y', 480, 10, 1, 8, 0]], 8],
]

describe('every motion holds its walker', () => {
  for (const [name, motion, b] of MOTIONS) {
    it(`${name}: a whole cycle on it, no fall, nothing queued or published`, () => {
      platform(start, motion)
      walk()
      frame()
      expect(rideState()).not.toBeNull()
      until(T0 + b, () => {
        expect(rideState()).not.toBeNull()
        expect(useWalk.getState().falling).toBe(false)
        expect(useWalk.getState().queue).toEqual([])
      })
      expect(posted).toHaveLength(0)
      // A whole cycle on: the platform is back where it began, and so is the walker.
      expect(rel(start).map((v) => Math.abs(v)).every((v) => v <= 1)).toBe(true)
    })
  }
})

describe('carried smoothly', () => {
  it('a lift going down keeps the feet on its top every frame, not a gibson at a time', () => {
    const motion = [['lift', 'y', -960, 10, 1, 8, 0]]
    platform(start, motion)
    walk()
    frame()
    const m = { motions: readAnim(motion), unit: 0, pose: null }
    let worst = 0
    let moved = 0
    until(T0 + 4, () => {
      const r = rideState()!
      // The platform's top, by the motion's own offset at this moment; the body's middle rides a gibson over it.
      const top = -1 + motionOffset(m, worldT, false)[1]
      worst = Math.max(worst, Math.abs(r.q[1] - 1 - top))
      moved = Math.min(moved, r.q[1])
      // The cursor is the whole gibson nearest the body.
      expect(rel(start)[1]).toBe(Math.round(r.q[1]) + 0)
    })
    expect(moved).toBeLessThan(-7.5)
    expect(worst).toBeLessThan(0.05)
    expect(posted).toHaveLength(0)
  })

  it('a turntable carries the walker round and turns its facing with it; a whole turn then a step off is one hop', async () => {
    // Off the middle, 2 along +X: a quarter turn takes the walker a quarter round.
    world(start, [withAnim(boxes('Turntable', 'all', [PLATFORM]), [['turn', 'y', 1, 8, 0]]).shard, [-2, -1, 0]], [boxes('Pit', 'all', [PIT]), [0, -1, 0]],
      // A still floor all round, flush with it, so a step off it lands on something.
      [boxes('Floor', 'all', [[[-20, -1, -20], [-5.5, 0, 20]], [[1.5, -1, -20], [20, 0, 20]], [[-5.5, -1, -20], [1.5, 0, -3.5]], [[-5.5, -1, 3.5], [1.5, 0, 20]]]), [0, -1, 0]])
    walk()
    frame()
    expect(rideState()).not.toBeNull()
    let turned = 0
    const boarded = rideState()
    until(T0 + 2, () => {
      turned += takeWalkTurn()?.rad ?? 0
      // The same contact all the way round: never ended and begun again.
      expect(rideState()).toBe(boarded)
    })
    // A quarter turn: 2 from the middle still, but not where it began.
    const r = rel(start)
    expect(Math.hypot(r[0] + 2, r[2])).toBeGreaterThan(1.4)
    expect(Math.hypot(r[0] + 2, r[2])).toBeLessThan(2.6)
    expect(r[0]).not.toBe(0)
    expect(Math.abs(turned)).toBeGreaterThan(Math.PI / 2 - 0.03)
    expect(Math.abs(turned)).toBeLessThan(Math.PI / 2 + 0.01)
    // The rest of the way round: back where it boarded, nothing queued or published all the way.
    until(T0 + 8, () => {
      expect(rideState()).toBe(boarded)
      expect(useWalk.getState().queue).toEqual([])
    })
    expect(posted).toHaveLength(0)
    const back = rel(start)
    expect(Math.abs(back[0]) + Math.abs(back[2])).toBeLessThanOrEqual(1)
    // Off it at +X onto the still floor: contact ends there, one hop from the boarding spot.
    for (let n = 0; n < 6 && rideState(); n++) useWalk.getState().press('right')
    expect(rideState()).toBeNull()
    const q = useWalk.getState().queue
    expect(q).toHaveLength(1)
    expect(q[0]).toEqual(useCyberspace.getState().cursor)
    await vi.waitFor(() => expect(posted).toHaveLength(1))
    expect(posted[0].from).toEqual(start)
    expect(posted[0].to).toEqual(q[0])
  })
})

describe('contact ends with one hop', () => {
  it('a jump off a sliding platform ends contact with one hop from the boarding spot', () => {
    platform(start, [['slide', 'x', 240, 1, 6, 0]])
    walk()
    frame()
    until(T0 + 1.5)
    const left = { ...useCyberspace.getState().cursor }
    expect(left).not.toEqual(start)
    expect(useWalk.getState().queue).toEqual([])
    useWalk.getState().press('up')
    expect(rideState()).toBeNull()
    expect(useWalk.getState().falling).toBe(true)
    expect(useWalk.getState().queue).toEqual([left])
  })

  it('walking off the edge of a moving platform ends contact with one hop, and you fall', () => {
    platform(start, [['slide', 'x', 240, 1, 6, 0]])
    walk()
    frame()
    until(T0 + 1)
    for (let n = 0; n < 10 && rideState(); n++) useWalk.getState().press('left')
    expect(rideState()).toBeNull()
    const q = useWalk.getState().queue
    expect(q).toHaveLength(1)
    expect(q[0]).toEqual(useCyberspace.getState().cursor)
    frame()
    expect(useWalk.getState().falling).toBe(true)
    for (let n = 0; n < 400 && fallState(); n++) frame()
    expect(rel(start)[1]).toBe(-30)
  })

  it('a sweeping bar shoves a walker on a still floor: the walker goes with it, never inside it, and the shove is one hop', () => {
    // A bar from 0.5 to 5 gibsons out of its axis, across the walker's middle, turning once in 4 s about an axis 3 to the walker's left, starting pointed away from it.
    const bar = withAnim(boxes('Sweeper', 'all', [[[0.5, 0.5, -0.4], [5, 1.5, 0.4]]]), [['turn', 'y', 1, 4, 180]]).shard
    world(start, [bar, [-3, -1, 0]], [boxes('Floor', 'all', [[[-20, -1, -20], [20, 0, 20]]]), [0, -1, 0]])
    walk()
    frame()
    expect(rideState()).toBeNull()
    let contact = false
    let q: Position[] | null = null
    until(T0 + 8, () => {
      if (q) return
      if (rideState()) {
        contact = true
        expect(useWalk.getState().queue).toEqual([])
        expect(posted).toHaveLength(0)
      } else if (contact) q = [...useWalk.getState().queue]
    })
    expect(contact).toBe(true)
    // Shoved along: ONE hop, from where it stood to where the shove came to rest, at least a gibson on.
    expect(q).toHaveLength(1)
    const first = q![0]
    expect(Math.abs(Number(first.x - start.x)) + Math.abs(Number(first.z - start.z))).toBeGreaterThanOrEqual(1)
    expect(first.y).toBe(start.y)
  })

  it('a slow steady pusher makes one contact and one hop, not one a frame', () => {
    // A block sliding 2 gibsons toward the walker and back over 20 s, across its middle, over a still floor: slow enough that friction alone would stop the walker between frames.
    const pusher = withAnim(boxes('Pusher', 'all', [[[1.2, 0.2, -1], [2.2, 2, 1]]]), [['slide', 'x', 240, 1, 20, 180]]).shard
    world(start, [pusher, [0, -1, 0]], [boxes('Floor', 'all', [[[-20, -1, -20], [20, 0, 20]]]), [0, -1, 0]])
    walk()
    frame()
    let contacts = 0
    let was = false
    let queued = 0
    let last = 0
    until(T0 + 12, () => {
      const now = rideState() !== null
      if (now && !was) contacts++
      was = now
      const n = useWalk.getState().queue.length
      if (n > last) queued += n - last
      last = n
    })
    expect(contacts).toBe(1)
    expect(queued).toBe(1)
    // Pushed back by the block: at least a gibson toward -X, on the floor.
    expect(rel(start)[0]).toBeLessThanOrEqual(-1)
    expect(rel(start)[1]).toBe(0)
  })
})

describe('riding height', () => {
  it('a platform whose floor is half a gibson under the walker (a corner origin) carries it at that height, and contact ends on it', () => {
    // Its top half a gibson under the walker's middle, as a shard drawn from its corner is.
    world(start, [withAnim(boxes('Corner lift', 'all', [[[-3.5, -0.5, -3.5], [3.5, 0.5, 3.5]]]), [['lift', 'y', 960, 10, 1, 8, 0]]).shard, [0, -1, 0]], [boxes('Pit', 'all', [PIT]), [0, -1, 0]])
    walk()
    frame()
    const r = rideState()
    expect(r).not.toBeNull()
    expect(r!.stand).toBeCloseTo(0.5, 2)
    until(T0 + 4)
    // At the top stop, 8 up: the walker on it, not a gibson over it.
    expect(rel(start)).toEqual([0, 8, 0])
    useWalk.getState().setGravity(false)
    expect(rideState()).toBeNull()
    expect(useWalk.getState().queue).toEqual([useCyberspace.getState().cursor])
    expect(rel(start)).toEqual([0, 8, 0])
  })
})


describe('drawn where the feet are, with fluid WALK on', () => {
  /** One frame as the rig runs it (scene/Scene.tsx): the ride, fluid WALK, the fall, the feet. */
  function rigFrame(ms = 16): void {
    clock += ms
    worldT += ms / 1000
    tickRide(worldT)
    tickFluid(clock)
    tickFall(clock)
    groundFluid(clock)
  }
  /** Where the rig draws the walker's feet, in gibsons from `start` (at unit 0 a step is a gibson): the cursor, the fluid eye offset, the body's own feet. */
  function drawn(): V3 {
    const c = rel(start)
    const r = walkRide.active ? walkRide : { x: 0, y: 0, z: 0 }
    return [c[0] + walkGlide.x + r.x, c[1] + walkGlide.y + r.y, c[2] + walkGlide.z + r.z]
  }

  it('on a turntable, off its middle: on its top all the way round, and never a jump across a gibson edge', () => {
    useFluidWalk.setState({ on: true, paused: false, resumedAt: 0 })
    world(start, [withAnim(boxes('Turntable', 'all', [PLATFORM]), [['turn', 'y', 1, 8, 0]]).shard, [-2, -1, 0]], [boxes('Pit', 'all', [PIT]), [0, -1, 0]])
    walk()
    rigFrame()
    expect(rideState()).not.toBeNull()
    let was = drawn()
    let worst = 0
    let crossed = 0
    let lastCell = rel(start).join()
    for (let n = 0; n < 500; n++) {
      rigFrame()
      const d = drawn()
      worst = Math.max(worst, Math.hypot(d[0] - was[0], d[1] - was[1], d[2] - was[2]))
      // The turntable's top is 1 under the walker's start: the feet are drawn on it, never a gibson under it.
      expect(Math.abs(d[1] - -1)).toBeLessThan(0.05)
      if (rel(start).join() !== lastCell) { crossed++; lastCell = rel(start).join() }
      was = d
    }
    expect(crossed).toBeGreaterThan(2)
    // At 2 gibsons out, a whole turn in 8 s moves the feet about 0.025 a frame.
    expect(worst).toBeLessThan(0.06)
  })

  it('a step pressed on a turntable is drawn as a step: the eye eases across, never a whole gibson in a frame', () => {
    // Step WALK (fluid off): a press moves the cursor a whole gibson, the body with it.
    world(start, [withAnim(boxes('Turntable', 'all', [PLATFORM]), [['turn', 'y', 1, 8, 0]]).shard, [-2, -1, 0]], [boxes('Pit', 'all', [PIT]), [0, -1, 0]])
    walk()
    rigFrame()
    expect(rideState()).not.toBeNull()
    let was = drawn()
    let worst = 0
    for (let n = 0; n < 40; n++) {
      if (n === 10) useWalk.getState().press('left')
      rigFrame()
      const d = drawn()
      worst = Math.max(worst, Math.hypot(d[0] - was[0], d[1] - was[1], d[2] - was[2]))
      was = d
    }
    expect(rideState()).not.toBeNull()
    expect(rel(start)[0]).toBeLessThan(0)
    // A gibson eased over STEP_EASE_S: at most about a quarter of it in a 16 ms frame.
    expect(worst).toBeLessThan(0.4)
  })

  it('on a lift: no pop as contact begins, and the feet follow its top down', () => {
    useFluidWalk.setState({ on: true, paused: false, resumedAt: 0 })
    // Standing on it first while it waits at its stop (phase 0 rests at the top for a moment), then it goes down.
    platform(start, [['lift', 'y', -960, 10, 1, 8, 0]])
    walk()
    let was: V3 | null = null
    let worst = 0
    const m = { motions: readAnim([['lift', 'y', -960, 10, 1, 8, 0]]), unit: 0, pose: null }
    for (let n = 0; n < 200; n++) {
      rigFrame()
      const d = drawn()
      if (was) worst = Math.max(worst, Math.hypot(d[0] - was[0], d[1] - was[1], d[2] - was[2]))
      was = d
      if (n > 20) expect(Math.abs(d[1] - (-1 + motionOffset(m, worldT, false)[1]))).toBeLessThan(0.1)
    }
    expect(rideState()).not.toBeNull()
    expect(worst).toBeLessThan(0.1)
    // Contact ends (gravity off, it stays where it is): drawn where it was, then on the floor of its own gibson, gliding there.
    useWalk.getState().setGravity(false)
    expect(rideState()).toBeNull()
    worst = 0
    for (let n = 0; n < 60; n++) {
      rigFrame()
      const d = drawn()
      worst = Math.max(worst, Math.hypot(d[0] - was![0], d[1] - was![1], d[2] - was![2]))
      was = d
    }
    expect(worst).toBeLessThan(0.12)
  })
})
