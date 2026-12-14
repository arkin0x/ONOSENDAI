/**
 * walkRideEdges.test.ts - the WALK ride (store/useWalk.ts, contact with a
 * moving object) at its edges, from the merge-gate review of #1274: never
 * carried through a still wall after a long frame or a tab asleep; a long
 * fall onto a moving floor asks again where it lands as the floor moves; the
 * one hop when contact ends never lands inside a still wall, however close
 * to its face the body was pressed; a face pressed against a still wall goes
 * on through the walker, never dragging it back; the fluid footprint never
 * stands the drawn walker on a moving object beside its feet; and what a
 * frame of a detailed moving shard costs. Synthetic shards only, nothing
 * published (arkinox, 2026-12-13: "no hops are made until you break contact
 * with the moving object. so, the point you touched and the point you leave
 * is the hop you end up publishing").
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
import { BODY_HEAD, fallState, rideClock, rideState, tickFall, tickRide, useWalk } from '../useWalk'
import { useShards, type WorldItem } from '../useShards'
import { useWorkshop } from '../useWorkshop'
import { WALKER_HALF_WIDTH, clearWalls, setWallTime } from '../walkWalls'
import { groundFluid, resetFluid, tickFluid } from '../walkFluid'
import { useFluidWalk } from '../fluidSwitch'
import { useCalibration } from '../../lib/calibration'
import { withConstrain, type Constrain } from '../../lib/walkConstrain'
import { readAnim, withAnim } from '../../lib/anim'
import { takeWalkTurn } from '../../lib/walkLook'
import { walkFacing, walkGlide, walkRide } from '../../lib/walkEye'
import { motionOffset } from '../../lib/walkMotion'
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


describe('a long frame, and a body pressed against a still wall', () => {
  it('A: tab asleep mid-ride on a long slide: never carried through a still wall in the path', () => {
    // Slide 20 gibsons along +X over 16 s. A still wall at body height, 8.5..9.5 on X, which the platform passes under.
    world(start,
      [withAnim(boxes('Platform', 'all', [PLATFORM]), [['slide', 'x', 2400, 1, 16, 0]]).shard, [0, -1, 0]],
      [boxes('Pit', 'all', [PIT]), [0, -1, 0]],
      [boxes('Wall', 'all', [[[8.5, 0.1, -20], [9.5, 3, 20]]]), [0, -1, 0]])
    walk()
    frame()
    expect(rideState()).not.toBeNull()
    until(T0 + 0.1)
    const before = rideState()!.q[0]
    // The tab is hidden for 2 s: no frames, then one.
    frame(2000)
    const r = rideState()
    const x = r ? r.q[0] : rel(start)[0]
    console.log('A: before', before.toFixed(2), 'after', x.toFixed(2), 'riding', !!r, 'cursor', rel(start))
    expect(x).toBeLessThan(8.5)
  })

  it('A2: same, normal 16 ms frames: the wall holds', () => {
    world(start,
      [withAnim(boxes('Platform', 'all', [PLATFORM]), [['slide', 'x', 2400, 1, 16, 0]]).shard, [0, -1, 0]],
      [boxes('Pit', 'all', [PIT]), [0, -1, 0]],
      [boxes('Wall', 'all', [[[8.5, 0.1, -20], [9.5, 3, 20]]]), [0, -1, 0]])
    walk()
    frame()
    let worst = -Infinity
    until(T0 + 2.1, () => { const r = rideState(); worst = Math.max(worst, r ? r.q[0] : rel(start)[0]) })
    console.log('A2: worst x', worst.toFixed(2))
    expect(worst).toBeLessThan(8.5)
  })

  for (const ms of [150, 300, 600]) {
    it(`A3: frames ${ms} ms apart (a slow device): a lift going down and up keeps its walker on its top, and a turntable keeps it on`, () => {
      const motion = [['lift', 'y', -960, 10, 1, 8, 0]]
      world(start, [withAnim(boxes('Platform', 'all', [PLATFORM]), motion).shard, [0, -1, 0]], [boxes('Pit', 'all', [PIT]), [0, -1, 0]])
      walk()
      frame()
      expect(rideState()).not.toBeNull()
      const m = { motions: readAnim(motion), unit: 0, pose: null }
      let worst = 0
      while (worldT < T0 + 10) {
        frame(ms)
        const r = rideState()
        expect(r).not.toBeNull()
        // The feet (a gibson under the body) on the lift's top, wherever it is now.
        worst = Math.max(worst, Math.abs(r!.q[1] - r!.stand - (-1 + motionOffset(m, worldT, false)[1])))
      }
      expect(worst).toBeLessThan(0.05)
      expect(useWalk.getState().queue).toEqual([])
      useWalk.getState().exit()
      useWalk.getState().setGravity(true)
      worldT = T0
      setWallTime(T0)
      world(start, [withAnim(boxes('Turntable', 'all', [PLATFORM]), [['turn', 'y', 1, 8, 0]]).shard, [-2, -1, 0]], [boxes('Pit', 'all', [PIT]), [0, -1, 0]])
      walk()
      frame()
      while (worldT < T0 + 8) { frame(ms); expect(rideState()).not.toBeNull() }
      expect(useWalk.getState().queue).toEqual([])
    })
  }

  for (const face of [0.6, 0.7, 0.8]) {
    it(`B: shoved against a still wall whose face is ${face} of a gibson out: the leave hop never lands inside it`, async () => {
      const pusher = withAnim(boxes('Pusher', 'all', [[[-2.2, 0.2, -1], [-1.2, 2, 1]]]), [['slide', 'x', 240, 1, 8, 0]]).shard
      world(start, [pusher, [0, -1, 0]], [boxes('Floor', 'all', [[[-20, -1, -20], [20, 0, 20]]]), [0, -1, 0]], [boxes('Wall', 'all', [[[face, 0.05, -5], [3, 4, 5]]]), [0, -1, 0]])
      walk()
      frame()
      const log: string[] = []
      let was = false
      let maxCell = -Infinity
      const queued: number[] = []
      let ql = 0
      until(T0 + 6, () => {
        const r = rideState()
        if (r) maxCell = Math.max(maxCell, rel(start)[0])
        if (!!r !== was) log.push(`${(worldT - T0).toFixed(2)}s ${r ? 'contact' : 'ended'} body ${r ? r.q[0].toFixed(3) : '-'} cursor ${rel(start)}`)
        was = !!r
        const q = useWalk.getState().queue
        if (q.length > ql) for (const p of q.slice(ql)) queued.push(Number(p.x - start.x))
        ql = q.length
      })
      await new Promise((res) => setTimeout(res, 50))
      console.log(`B ${face}: ${log.join(' | ')} | max cursor x in contact ${maxCell} | queued x ${JSON.stringify(queued)} | posted ${JSON.stringify(posted.map((p) => Number(p.to.x - start.x)))} | final ${rel(start)}`)
      for (const x of queued) expect(x).toBeLessThan(face)
      expect(maxCell).toBeLessThan(face)
    })
  }
})

describe('a tab asleep for longer than the catch-up on a moving object', () => {
  /** A slab 7 by 7 and 3 thick, its top 1 under the walker when its origin is 1 under the walker. */
  const SLAB: [V3, V3] = [[-3.5, -3, -3.5], [3.5, 0, 3.5]]
  /** Whether the whole gibson `y` (from the walker's start) has its middle inside the slab whose top is at `top`. */
  const inSlab = (y: number, top: number): boolean => y < top - 1e-6 && y > top - 3 + 1e-6

  for (const travel of [480, -480]) {
    it(`E: a thick lift ${travel > 0 ? 'rising' : 'falling'} 4 gibsons, the tab asleep 2 s mid-travel: the feet are on its top after, never inside it, and a jump leaves it`, () => {
      const motion = [['lift', 'y', travel, 10, 1, 8, 0]]
      const m = { motions: readAnim(motion), unit: 0, pose: null }
      world(start, [withAnim(boxes('Slab', 'all', [SLAB]), motion).shard, [0, -1, 0]], [boxes('Pit', 'all', [[[-20, -41, -20], [20, -40, 20]]]), [0, -1, 0]])
      walk()
      frame()
      until(T0 + 0.9)
      expect(rideState()).not.toBeNull()
      // Asleep 2 s: the lift travels most of its 4 gibsons with no frame.
      frame(2000)
      const top = (): number => -1 + motionOffset(m, worldT, false)[1]
      const moved = top() - -1
      expect(Math.abs(moved)).toBeGreaterThan(2)
      // Still on it, its feet on its top, nothing queued: carried by the whole move of the point under its feet.
      for (let n = 0; n < 5; n++) {
        const r = rideState()
        expect(r).not.toBeNull()
        expect(Math.abs(r!.q[1] - r!.stand - top())).toBeLessThan(0.05)
        expect(inSlab(rel(start)[1], top())).toBe(false)
        frame()
      }
      expect(useWalk.getState().queue).toEqual([])
      // A jump leaves it: up out of the lift, and wherever it comes down, never inside the slab.
      useWalk.getState().press('up')
      expect(useWalk.getState().falling).toBe(true)
      let peak = -Infinity
      for (let n = 0; n < 400 && (fallState() || n < 3); n++) {
        frame()
        peak = Math.max(peak, rel(start)[1])
        expect(inSlab(rel(start)[1], top())).toBe(false)
        const r = rideState()
        if (r) expect(r.q[1] - r.stand).toBeGreaterThanOrEqual(top() - 0.05)
      }
      expect(inSlab(rel(start)[1], top())).toBe(false)
    })
  }

  it('E3: the same rising lift under a still ceiling, the tab asleep 2 s: held short, the walker waits inside it and is never carried on its inside, then rides its top when it comes back', () => {
    const motion = [['lift', 'y', 480, 10, 1, 8, 0]]
    const m = { motions: readAnim(motion), unit: 0, pose: null }
    // A still ceiling 1.5 over the walker's middle: the lift rises through it, and the walker cannot.
    world(start,
      [withAnim(boxes('Slab', 'all', [SLAB]), motion).shard, [0, -1, 0]],
      [boxes('Pit', 'all', [[[-20, -41, -20], [20, -40, 20]]]), [0, -1, 0]],
      [boxes('Ceiling', 'all', [[[-1, 2.5, -1], [1, 3, 1]]]), [0, -1, 0]])
    walk()
    frame()
    until(T0 + 0.9)
    expect(rideState()).not.toBeNull()
    frame(2000)
    const top = (): number => -1 + motionOffset(m, worldT, false)[1]
    // Through the rest of the cycle and the next: whenever it is carried (in contact, not waiting), its feet are on the lift's top.
    let rode = 0
    while (worldT < T0 + 18) {
      frame()
      const r = rideState()
      if (r && r.held === null && r.on) {
        // On its top: never its inside, 3 under it. Pressed up under the ceiling, the lift comes a quarter of a gibson into the body before the
        // ride waits (Ride `held`), as at every frame.
        const off = r.q[1] - r.stand - top()
        expect(off).toBeLessThan(0.05)
        expect(off).toBeGreaterThan(-0.3)
        rode++
      }
    }
    expect(rode).toBeGreaterThan(0)
  })

  it('E2: a turntable with posts, the tab asleep 2 s: carried a quarter turn round its middle, on its top, and never inside a post', () => {
    // A disc whose middle is 2 to the walker's left, with two posts on it: whichever way it turns, the straight line from where the walker is to
    // where a quarter turn takes it runs through one of them.
    const POSTS: Array<[V3, V3]> = [[[0.7, 0, 0.7], [1.3, 2, 1.3]], [[0.7, 0, -1.3], [1.3, 2, -0.7]]]
    world(start, [withAnim(boxes('Disc', 'all', [PLATFORM, ...POSTS]), [['turn', 'y', 1, 8, 0]]).shard, [-2, -1, 0]], [boxes('Pit', 'all', [PIT]), [0, -1, 0]])
    walk()
    frame()
    until(T0 + 0.5)
    const r0 = rideState()
    expect(r0).not.toBeNull()
    const was = [r0!.q[0] + 2, r0!.q[2]]
    const a0 = Math.atan2(was[1], was[0])
    frame(2000)
    const r = rideState()
    expect(r).not.toBeNull()
    const now = [r!.q[0] + 2, r!.q[2]]
    // Round the disc's middle at the radius it had, a quarter turn on (one way or the other), its feet on the disc's top.
    expect(Math.hypot(now[0], now[1])).toBeCloseTo(Math.hypot(was[0], was[1]), 2)
    const turned = Math.abs(Math.atan2(Math.sin(Math.atan2(now[1], now[0]) - a0), Math.cos(Math.atan2(now[1], now[0]) - a0)))
    expect(turned).toBeCloseTo(Math.PI / 2, 1)
    expect(Math.abs(r!.q[1] - r!.stand - -1)).toBeLessThan(0.05)
    // Never inside a post, wherever the turn has taken them: the walker's place on the disc is where it was on it.
    const c = Math.cos(turned), sn = Math.sin(turned)
    for (const [lo, hi] of POSTS) {
      const mid = [(lo[0] + hi[0]) / 2, (lo[2] + hi[2]) / 2]
      for (const sg of [1, -1]) {
        const px = mid[0] * c - sg * mid[1] * sn, pz = sg * mid[0] * sn + mid[1] * c
        expect(Math.hypot(now[0] - px, now[1] - pz)).toBeGreaterThan(0.4)
      }
    }
    for (let n = 0; n < 30; n++) { frame(); expect(rideState()).not.toBeNull() }
    expect(useWalk.getState().queue).toEqual([])
  })
})

describe('the inside of a moving object', () => {
  it('a bar 7 long and 2 thick turning about its length, the tab asleep a half turn: the body is not inside it after, and a jump leaves it', () => {
    // Its axis 2 under the walker, its top 1 under it: a half turn takes the point under the feet to its underside, under the bar.
    const BAR: [V3, V3] = [[-3.5, -1, -1], [3.5, 1, 1]]
    world(start, [withAnim(boxes('Bar', 'all', [BAR]), [['turn', 'x', 1, 8, 0]]).shard, [0, -2, 0]], [boxes('Pit', 'all', [PIT]), [0, -1, 0]])
    walk()
    frame()
    expect(rideState()).not.toBeNull()
    // Asleep 4 s: half of its 8 s turn with no frame.
    frame(4000)
    // A half turn leaves its square end where it was: inside it is within 1 of its axis across, on both sides.
    const inBar = (y: number, z: number): boolean => Math.abs(y - -2) < 1 - 1e-6 && Math.abs(z) < 1 - 1e-6
    const r = rideState()
    if (r) expect(inBar(r.q[1] + (BODY_HEAD - r.stand) / 2, r.q[2])).toBe(false)
    expect(inBar(rel(start)[1], rel(start)[2])).toBe(false)
    // A jump leaves it: never refused by its own face over the body.
    useWalk.getState().press('up')
    expect(useWalk.getState().falling).toBe(true)
  })

  it('a cabin with its own roof, rising under a still ceiling: held under the ceiling as its floor goes on up, then rides its floor again when the floor comes back under it', () => {
    const motion = [['lift', 'y', 480, 10, 1, 8, 0]]
    const m = { motions: readAnim(motion), unit: 0, pose: null }
    // The cabin: its floor 1 thick under the walker and its roof 6 over the floor, both one moving object; a still ceiling inside it, 1.5 over
    // the walker's middle, that the floor rises up through and the walker cannot.
    const ROOF: [V3, V3] = [[-3.5, 6, -3.5], [3.5, 6.5, 3.5]]
    world(start,
      [withAnim(boxes('Cabin', 'all', [PLATFORM, ROOF]), motion).shard, [0, -1, 0]],
      [boxes('Pit', 'all', [PIT]), [0, -1, 0]],
      [boxes('Ceiling', 'all', [[[-1, 2.5, -1], [1, 3, 1]]]), [0, -1, 0]])
    walk()
    frame()
    expect(rideState()).not.toBeNull()
    const top = (): number => -1 + motionOffset(m, worldT, false)[1]
    let held = false
    let rodeAfter = 0
    while (worldT < T0 + 9) {
      frame()
      const r = rideState()
      if (r && r.held !== null) held = true
      // Back on its floor after waiting under the ceiling: carried on its top, never hanging in the air under the ceiling.
      if (held && r && r.held === null && r.on && Math.abs(r.q[1] - r.stand - top()) < 0.05) rodeAfter++
    }
    expect(held).toBe(true)
    expect(rodeAfter).toBeGreaterThan(30)
  })
})

describe('a long fall onto a moving floor', () => {
  it('D: a platform 40 under a falling walker slides out from under it during the fall: the walker never lands where it was', () => {
    // The walker stands on a small still ledge; the platform slides 8 gibsons along X, 40 below, over a deep pit.
    const PIT2: [V3, V3] = [[-40, -81, -40], [40, -80, 40]]
    world(start,
      [boxes('Ledge', 'all', [[[-0.5, -1, -0.5], [0.5, 0, 0.5]]]), [0, -1, 0]],
      [withAnim(boxes('Platform', 'all', [PLATFORM]), [['slide', 'x', 960, 1, 4, 0]]).shard, [0, -41, 0]],
      [boxes('Pit', 'all', [PIT2]), [0, -1, 0]])
    walk()
    frame()
    expect(useWalk.getState().falling).toBe(false)
    // Step off the ledge at a moment the platform is under the walker's landing column (it starts at 0 going +X).
    until(T0 + 3.9)
    useWalk.getState().press('right')
    frame()
    expect(useWalk.getState().falling).toBe(true)
    const landed: Array<[number, number, number]> = []
    let was = useWalk.getState().queue.length
    for (let n = 0; n < 2000 && (fallState() || rideState() || n < 5); n++) {
      frame()
      const q = useWalk.getState().queue
      if (q.length > was) { for (const p of q.slice(was)) landed.push([Number(p.x - start.x), Number(p.y - start.y), Number(p.z - start.z)]) ; was = q.length }
    }
    console.log('D: queued', JSON.stringify(landed), 'cursor', rel(start), 'riding', !!rideState())
    // Every landing is either on the platform where it is then, or the pit floor: never in mid-air at -40 once the platform has gone.
    const final = rel(start)
    expect(final[1] === -80 || rideState() !== null).toBe(true)
  })
})

describe('cost with a detailed moving shard', () => {
  for (const n of [1, 100, 400]) {
    it(`C: riding a turntable made of ${n} boxes: per-frame cost`, () => {
      const list: Array<[V3, V3]> = []
      const side = Math.ceil(Math.sqrt(n))
      for (let i = 0; i < n; i++) {
        const a = -3.5 + (7 * (i % side)) / side, b = -3.5 + (7 * Math.floor(i / side)) / side
        list.push([[a, -1, b], [a + 7 / side, 0, b + 7 / side]])
      }
      world(start, [withAnim(boxes('Disc', 'all', list), [['turn', 'y', 1, 8, 0]]).shard, [0, -1, 0]], [boxes('Pit', 'all', [PIT]), [0, -1, 0]])
      walk()
      frame()
      until(T0 + 0.5)
      expect(rideState()).not.toBeNull()
      const t0 = process.hrtime.bigint()
      let worst = 0n
      for (let k = 0; k < 300; k++) {
        const a = process.hrtime.bigint()
        frame()
        const d = process.hrtime.bigint() - a
        if (d > worst) worst = d
      }
      const ms = Number(process.hrtime.bigint() - t0) / 1e6 / 300
      console.log(`C ${n} boxes (${n * 12} tris): mean ${ms.toFixed(3)} ms/frame, worst ${(Number(worst) / 1e6).toFixed(2)} ms, riding ${!!rideState()}`)
    })
  }
})

describe('the leave cell', () => {
  it('B2: pinned against a still wall (face 0.7 out) by a pusher, gravity goes off: the one hop lands on the walker\'s side of the wall, and a step back out walks', () => {
    const face = 0.7
    const pusher = withAnim(boxes('Pusher', 'all', [[[-2.2, 0.2, -1], [-1.2, 2, 1]]]), [['slide', 'x', 240, 1, 8, 0]]).shard
    world(start, [pusher, [0, -1, 0]], [boxes('Floor', 'all', [[[-20, -1, -20], [20, 0, 20]]]), [0, -1, 0]], [boxes('Wall', 'all', [[[face, 0.05, -5], [3, 4, 5]]]), [0, -1, 0]])
    walk()
    frame()
    // Gravity off the moment the body is pressed against the wall's face (past the middle of its gibson, rounding toward the wall).
    let pinned = -Infinity
    until(T0 + 3, () => {
      const r = rideState()
      if (r && r.q[0] > 0.5 && useWalk.getState().gravity) { pinned = r.q[0]; useWalk.getState().setGravity(false) }
    })
    expect(pinned).toBeGreaterThan(0.5)
    expect(pinned).toBeLessThan(face)
    expect(rideState()).toBeNull()
    const q = useWalk.getState().queue.map((p) => Number(p.x - start.x))
    console.log('B2: pinned at', pinned.toFixed(3), 'queued', JSON.stringify(q), 'cursor', rel(start), 'posted', JSON.stringify(posted.map((p) => Number(p.to.x - start.x))))
    for (const x of [...q, ...posted.map((p) => Number(p.to.x - start.x))]) expect(x).toBeLessThan(face)
    expect(rel(start)[0]).toBeLessThan(face)
    // Once the block has pulled back past it (it holds a step as any moving wall does), one step back away from the wall (-X) walks: the
    // walker is not shut inside the wall.
    until(T0 + 6)
    const before = rel(start)[0]
    useWalk.getState().press('left')
    expect(rel(start)[0]).toBe(before - 1)
  })
})

describe('a moving face pressed against a still wall', () => {
  it('goes on through the walker: the body stops short of the wall, the face passes it, it is never dragged back, and the next push is felt again', () => {
    const face = 0.7
    // A block 1 thick, its front face 1.2 to the walker's left, sliding 2 gibsons right and back every 8 s: at its farthest its front face is 0.8 out, past the wall's face.
    const motion = [['slide', 'x', 240, 1, 8, 0]]
    const pusher = withAnim(boxes('Pusher', 'all', [[[-2.2, 0.2, -1], [-1.2, 2, 1]]]), motion).shard
    world(start, [pusher, [0, -1, 0]], [boxes('Floor', 'all', [[[-20, -1, -20], [20, 0, 20]]]), [0, -1, 0]], [boxes('Wall', 'all', [[[face, 0.05, -5], [3, 4, 5]]]), [0, -1, 0]])
    const m = { motions: readAnim(motion), unit: 0, pose: null }
    walk()
    frame()
    let contacts = 0
    let was = false
    let most = -Infinity
    let least = Infinity
    let passed = false
    until(T0 + 10, () => {
      const r = rideState()
      if (r && !was) contacts++
      was = !!r
      const x = r ? r.q[0] : rel(start)[0]
      most = Math.max(most, x)
      least = Math.min(least, x, rel(start)[0])
      // The front face past the body: it went on through it.
      if (r && -1.2 + motionOffset(m, worldT, false)[0] > r.q[0] + 0.1) passed = true
    })
    // Pressed right up to the wall, never into it: a walker's half-width short of its face (store/useWalk.ts bodyStop).
    expect(most).toBeGreaterThan(0.5)
    expect(most).toBeLessThanOrEqual(face - WALKER_HALF_WIDTH + 1e-9)
    expect(passed).toBe(true)
    // Never dragged back as the block pulls away: it never leaves the gibson it was pressed in.
    expect(least).toBeGreaterThan(-0.5)
    expect(rel(start)).toEqual([0, 0, 0])
    // Pressed in its own gibson, then left there: nothing to publish.
    expect(useWalk.getState().queue).toEqual([])
    expect(posted).toHaveLength(0)
    // The block's second pass pushes again: once clear of it, the walker feels it as before.
    expect(contacts).toBeGreaterThanOrEqual(2)
  })
})

describe('the fluid footprint beside a moving object', () => {
  /** One frame as the rig runs it (scene/Scene.tsx): the ride, fluid WALK, the fall, the feet. */
  function rigFrame(ms = 16): void {
    clock += ms
    worldT += ms / 1000
    tickRide(worldT)
    tickFluid(clock)
    tickFall(clock)
    groundFluid(clock)
  }

  it('out of contact, the drawn walker never stands on a moving object beside its feet', () => {
    useFluidWalk.setState({ on: true, paused: false, resumedAt: 0 })
    // A still floor under the walker, its top 1 under it; a moving shard's top 0.3 over that floor, from 0.47 out on +X: inside the footprint
    // (FOOT_RADIUS 0.5), clear of the body's sides (0.45), and moving a hair along Z so slowly that it never sweeps into the body.
    const beside = withAnim(boxes('Beside', 'all', [[[0.47, -1, -2], [3, -0.7, 2]]]), [['slide', 'z', 1, 1, 100, 0]]).shard
    world(start, [beside, [0, 0, 0]], [boxes('Floor', 'all', [[[-20, -1, -20], [20, 0, 20]]]), [0, -1, 0]])
    walk()
    let worst = 0
    for (let n = 0; n < 60; n++) {
      rigFrame()
      expect(rideState()).toBeNull()
      const c = rel(start)
      // Where the feet are drawn along up: the cursor, and the fluid eye's offset.
      worst = Math.max(worst, Math.abs(c[1] + walkGlide.y - -1))
    }
    expect(walkRide.active).toBe(false)
    expect(worst).toBeLessThan(0.05)
  })
})
