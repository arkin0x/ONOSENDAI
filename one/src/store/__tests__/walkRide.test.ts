/**
 * walkRide.test.ts - riding a moving object in WALK under GRAVITY
 * (store/useWalk.ts, the ride; lib/walkMotion.ts; store/walkWalls.ts
 * setWallTime). arkinox, 2026-11-29: "I made an elevator but it doesnt hold
 * me with gravity on" and "after you make contact with the moving object,
 * you dont have to worry about publishing a movement until you lose contact
 * with the moving object".
 *
 * The elevator here has the owner's elevator's motion, `["lift", "y", 1920,
 * 20, 1, 15, 0]`: 16 gibsons up at unit 0, a 15 second cycle, resting 3 s at
 * each stop. At a Unix time that is a multiple of 15 it is at the bottom
 * stop, starting its rest.
 *
 * - its walls stand where it is drawn at the frame's moment, in whole gibsons;
 * - riding up and riding down publish nothing, however long the ride;
 * - stepping off publishes ONE hop from the boarding spot to where you
 *   stepped off, step WALK and fluid WALK alike;
 * - a platform going from under you (a wall holding you as it goes on) ends
 *   contact where you are, and you fall as from any edge;
 * - a jump ends contact (a hop to where it left) and lands back on the
 *   platform where it has moved to;
 * - STOP and leaving WALK drop the ride as they drop a fall: back to the
 *   boarding spot, nothing queued, and a WALK begun again boards again;
 * - STOP mid-ride and a switch to VIEW mid-ride cancel the ride (arkinox,
 *   2026-12-02): back on the boarding spot, nothing of the ride published,
 *   its held waypoints included, and the steps that brought you there land;
 * - an object that turns still stops no walker;
 * - the signer's cost of riding: no event a minute while the ride's hop
 *   stays within the walk's segment budget, and past it one waypoint per
 *   budget, held until contact ends.
 */
import { provedFor } from '../fixtures/provedHop'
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
import { HELD_WAIT_MAX_S, fallState, rideClock, rideState, segmentAffordable, tickFall, tickRide, useWalk } from '../useWalk'
import { useShards, type WorldItem } from '../useShards'
import { useWorkshop } from '../useWorkshop'
import { clearWalls, setWallTime, sightLine, stepLimit, wallItemsAt, wallShift } from '../walkWalls'
import { standing } from '../walkStep'
import { resetFluid, tickFluid } from '../walkFluid'
import { useFluidWalk } from '../fluidSwitch'
import { useCalibration } from '../../lib/calibration'
import { withConstrain, type Constrain } from '../../lib/walkConstrain'
import { withAnim } from '../../lib/anim'
import { carriesWalkers, motionOffset, motionShift } from '../../lib/walkMotion'
import { readAnim } from '../../lib/anim'
import { walkFacing } from '../../lib/walkEye'
import { canonicalQuaternion, type Position, type ViewAxes } from '../../lib/space'
import { walkCancel, walkKeyDown, walkKeyUp, walkKeysReleased } from '../../hooks/useKeyboard'
import { currentPadMode, hotkeyMode, leaveWalk, switchMode } from '../padMode'
import { eventsAhead } from '../walkAhead'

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

/** The owner's elevator's motion (decrypted from his bag, 2026-11-29): 16 up, 15 s a cycle, 20 % rest at each stop. */
const LIFT = [['lift', 'y', 1920, 20, 1, 15, 0]]
/** A 3 by 3 car, 1 thick, its top 1 under the walker when its origin is 1 under the walker. */
const CAR: [V3, V3] = [[-1.5, -1, -1.5], [1.5, 0, 1.5]]
const elevator = (): ShardModel => withAnim(boxes('Elevator', 'all', [CAR]), LIFT).shard
/** The upper landing: flush with the car's top at its top stop, on its +X side. */
const UPPER: [V3, V3] = [[1.5, 15, -10], [10, 16, 10]]
/** The lower landing: flush with the car's top at its bottom stop, on its -X side. */
const LOWER: [V3, V3] = [[-10, -1, -10], [-1.5, 0, 10]]
/** A pit floor well under the shaft, so nothing falls forever. */
const PIT: [V3, V3] = [[-10, -31, -10], [10, -30, 10]]

/** The world holds exactly these shards, each with its origin `o` gibsons from `start`. */
function world(start: Position, ...placed: Array<[ShardModel, V3]>): WorldItem[] {
  const plane = useCyberspace.getState().plane as WorldItem['plane']
  const items: WorldItem[] = placed.map(([shard, o], n) => ({
    key: `w${n}-${shard.id}`, type: 'shard', at: { x: start.x + BigInt(o[0]), y: start.y + BigInt(o[1]), z: start.z + BigInt(o[2]) }, plane, height: 84, mine: false, shard,
  }))
  useShards.setState({ worldItems: () => items })
  return items
}

/** The elevator shaft: the car, both landings and the pit, all with their origin 1 under the walker. */
function shaft(start: Position): WorldItem[] {
  return world(start, [elevator(), [0, -1, 0]], [boxes('Landings', 'all', [UPPER, LOWER, PIT]), [0, -1, 0]])
}

function rel(start: Position, p: Position = useCyberspace.getState().cursor): V3 {
  return [Number(p.x - start.x), Number(p.y - start.y), Number(p.z - start.z)]
}

function done(req: (typeof posted)[number]) {
  return { type: 'done' as const, id: req.id, mode: req.mode as 'hop' | 'sidestep', elapsedMs: 5, ...provedFor(req), terrainK: 3, lca: { x: 1, y: 0, z: 0 }, totalOps: 4 }
}

/**
 * Land every hop the walk owes, in order, until it owes none: the way off a
 * ride can be two hops (movement anchoring D3, 2026-12-18: the straight hop
 * from the pit to the upper landing goes through the landing's edge, so it
 * is published onto the car's edge at the top, then off).
 */
async function landOwed(): Promise<void> {
  for (let n = 0; n < 20; n++) {
    const w = useWalk.getState()
    if (w.queue.length === 0 && w.running === null && w.handed === 0 && w.open === null) return
    const next = useCyberspace.getState().events.length - 1
    await vi.waitFor(() => expect(posted.length).toBeGreaterThan(next))
    await useCyberspace.getState().applyProofMessage(done(posted[next]))
  }
}

/** A Unix second at the start of a cycle: the car at its bottom stop, about to rest 3 s. */
const T0 = 1_800_000_000
/** The device clock (ms) and the world clock (s), moved together. */
let clock = 1_000_000
let worldT = T0
/** One frame of `ms`: the ride, fluid WALK, then the fall, as the rig runs them. */
function frame(ms = 16, fluid = false): void {
  clock += ms
  worldT += ms / 1000
  if (fluid) vi.advanceTimersByTime(ms)
  tickRide(worldT)
  if (fluid) tickFluid(clock)
  tickFall(clock)
}
function frames(ms: number, fluid = false, each = 16): void {
  for (let t = 0; t < ms; t += each) frame(each, fluid)
}
/** Frames until the world clock reads `t`. */
function until(t: number, fluid = false): void {
  while (worldT + 1e-9 < t) frame(Math.min(16, (t - worldT) * 1000), fluid)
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
  // The ride's clock is the test's world clock.
  rideClock.now = () => worldT
  useCyberspace.setState({ cloudPrefs: { ...useCyberspace.getState().cloudPrefs, mode: 'off' }, scaleExp: 0, view: canonicalQuaternion() })
  await useCyberspace.getState().respawn()
  useCyberspace.getState().cancel()
  useCalibration.setState({ cantorMsByHeight: undefined })
  start = { ...useCyberspace.getState().position }
  walkFacing.valid = false
  resetFluid()
})

afterEach(() => {
  walkKeysReleased()
  useWalk.getState().exit()
  useFluidWalk.setState({ on: false })
  walkFacing.valid = false
  resetFluid()
  vi.useRealTimers()
  vi.restoreAllMocks()
})

/** Into WALK with gravity on and the level keys. */
function walk(): void {
  useWalk.getState().setGravity(true)
  useWalk.getState().enter()
  useCyberspace.setState({ screenAxes: AXES })
}

describe('where a moving object\'s walls are', () => {
  it('every motion carries walkers, turning ones too (arkinox, 2026-12-13)', () => {
    expect(carriesWalkers(readAnim(LIFT))).toBe(true)
    expect(carriesWalkers(readAnim([['slide', 'x', 240, 1, 4, 0], ['path', 1, 10, 0, [0, 0, 0, 1], [240, 0, 0, 1]]]))).toBe(true)
    expect(carriesWalkers(readAnim([['turn', 'y', 1, 20, 0]]))).toBe(true)
    expect(carriesWalkers(readAnim([['lift', 'y', 1920, 20, 1, 15, 0], ['swing', 'x', 10, 1, 4, 0]]))).toBe(true)
    expect(carriesWalkers([])).toBe(false)
  })

  it('the elevator\'s offset follows Unix time: rest, up 16 eased, rest, down', () => {
    const m = { motions: readAnim(LIFT), unit: 0, pose: null }
    const y = (t: number): number => motionOffset(m, t, false)[1]
    expect(y(T0)).toBe(0)
    expect(y(T0 + 2.9)).toBe(0)
    // Halfway up the rise (u = 0.35): smoothstep(0.5) = 0.5.
    expect(y(T0 + 5.25)).toBeCloseTo(8, 9)
    expect(y(T0 + 7.5)).toBeCloseTo(16, 9)
    expect(y(T0 + 10)).toBeCloseTo(16, 9)
    expect(y(T0 + 12.75)).toBeCloseTo(8, 9)
    expect(y(T0 + 15)).toBeCloseTo(0, 9)
    // Every viewer whose clock agrees gets the same whole gibson.
    expect(motionShift(m, T0 + 5.25, false)).toEqual({ x: 0n, y: 8n, z: 0n })
    // Reduced motion: at rest, as it is drawn.
    expect(motionShift(m, T0 + 5.25, true)).toEqual({ x: 0n, y: 0n, z: 0n })
  })

  it('it holds a walker where it is drawn now, not at its rest pose', () => {
    shaft(start)
    walk()
    const at = wallItemsAt(useCyberspace.getState().plane, start)
    const car = at.find((w) => w.shard.name === 'Elevator')!
    expect(standing(start, at, true)).toBe(true)
    // Halfway up: its top is 7 over the walker's floor, so the walker at rest height stands on nothing of it.
    setWallTime(T0 + 5.25)
    expect(wallShift(car)).toEqual({ x: 0n, y: 8n, z: 0n })
    expect(standing(start, at, true)).toBe(false)
    const up8 = { ...start, y: start.y + 8n }
    expect(standing(up8, at, true)).toBe(true)
    // From under it, a step up is held at its underside.
    expect(stepLimit(start, 'y', 1, 10n, at).reach).toBe(5n)
  })

  it('an object that turns holds its walker: you stand on it and ride, publishing nothing', () => {
    world(start, [withAnim(boxes('Carousel', 'all', [CAR]), [['turn', 'y', 1, 20, 0]]).shard, [0, -1, 0]], [boxes('Pit', 'all', [PIT]), [0, -1, 0]])
    walk()
    expect(useWalk.getState().falling).toBe(false)
    frame()
    expect(rideState()).not.toBeNull()
    frames(5000)
    expect(rideState()).not.toBeNull()
    expect(useWalk.getState().falling).toBe(false)
    expect(rel(start)).toEqual([0, 0, 0])
    expect(posted).toHaveLength(0)
  })
})

describe('WALK the app opened by itself, on the car', () => {
  // The second exception to "nobody is moved before their first press" (store/useWalk.ts Opening).
  for (const [what, under, fluid] of [['you are on it', 1, false], ['you are on it, fluid', 1, true], ['it comes up to you', 9, false], ['it comes up to you, fluid', 9, true]] as const) it(`nothing pressed: the lift carries you up and down again (${what})`, () => {
    if (fluid) { vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval'] }); useFluidWalk.setState({ on: true }) }
    world(start, [elevator(), [0, -under, 0]])
    useWalk.getState().setGravity(true)
    useWalk.getState().enter({ noFall: true })
    useCyberspace.setState({ screenAxes: AXES })
    until(T0 + 2.5, fluid)
    expect(rel(start)).toEqual([0, 0, 0])
    until(T0 + 7.6, fluid)
    expect(rideState()).not.toBeNull()
    expect(rel(start)).toEqual([0, 17 - under, 0])
    until(T0 + 15.2, fluid)
    expect(rideState()).not.toBeNull()
    expect(rel(start)).toEqual([0, 1 - under, 0])
    expect(useWalk.getState().falling).toBe(false)
    expect(useWalk.getState().gravity).toBe(true)
    expect(posted).toHaveLength(0)
  })

  // The rise is from 3 s to 7.5 s: whole gibsons and every stretch between two.
  for (let k = 0; k < 18; k++) for (const first of ['a step', 'gravity'] as const) it(`your first press (${first}) at ${(3.1 + k * 0.25).toFixed(2)} s of the lift never takes you off it`, () => {
    shaft(start)
    useWalk.getState().setGravity(true)
    useWalk.getState().enter({ noFall: true })
    useCyberspace.setState({ screenAxes: AXES })
    frame()
    expect(rideState()).not.toBeNull()
    until(T0 + 3.1 + k * 0.25)
    if (first === 'a step') useWalk.getState().press('right')
    else useWalk.getState().setGravity(true)
    frames(200)
    expect(rideState()).not.toBeNull()
    expect(useWalk.getState().falling).toBe(false)
    until(T0 + 7.6)
    expect(rel(start)[1]).toBe(16)
    expect(posted).toHaveLength(0)
  })
})

describe('step WALK', () => {
  it('riding up publishes nothing; stepping off at the top is two hops from the boarding spot, never through the landing\'s edge', async () => {
    shaft(start)
    walk()
    frame()
    expect(rideState()).not.toBeNull()
    expect(useWalk.getState().riding).toBe(true)
    // Up 16 over 4.5 s, eased: the cursor follows the car, and nothing is queued or proved.
    until(T0 + 5.25)
    expect(rel(start)).toEqual([0, 8, 0])
    until(T0 + 7.6)
    expect(rel(start)).toEqual([0, 16, 0])
    expect(useWalk.getState().queue).toEqual([])
    expect(posted).toHaveLength(0)
    // At the top stop: a step on the car is still riding, and the next is onto the landing.
    useWalk.getState().press('right')
    expect(rel(start)).toEqual([1, 16, 0])
    expect(rideState()).not.toBeNull()
    expect(posted).toHaveLength(0)
    useWalk.getState().press('right')
    expect(rel(start)).toEqual([2, 16, 0])
    expect(rideState()).toBeNull()
    expect(useWalk.getState().riding).toBe(false)
    const off = { ...start, x: start.x + 2n, y: start.y + 16n }
    // Straight from the boarding spot to the landing would cross the landing's edge (DECK-0003 §1.12): up to the car's edge at the top, then off.
    const top = { ...start, x: start.x + 1n, y: start.y + 16n }
    expect(sightLine(start, off, wallItemsAt(useCyberspace.getState().plane, start), 'moving')).not.toBeNull()
    expect(useWalk.getState().queue).toEqual([top, off])
    await vi.waitFor(() => expect(posted).toHaveLength(1))
    expect(posted[0].from).toEqual(start)
    expect(posted[0].to).toEqual(top)
    await landOwed()
    expect(posted[1].from).toEqual(top)
    expect(posted[1].to).toEqual(off)
    expect(useCyberspace.getState().position).toEqual(off)
    // The car leaves without you: you are on the landing.
    until(T0 + 13)
    expect(rel(start)).toEqual([2, 16, 0])
    expect(posted).toHaveLength(2)
  })

  it('riding up and back down publishes nothing; stepping off where you began is one hop of the step alone', async () => {
    shaft(start)
    walk()
    frame()
    until(T0 + 15.2)
    expect(rel(start)).toEqual([0, 0, 0])
    expect(posted).toHaveLength(0)
    useWalk.getState().press('left')
    useWalk.getState().press('left')
    expect(rideState()).toBeNull()
    await vi.waitFor(() => expect(posted).toHaveLength(1))
    expect(posted[0].from).toEqual(start)
    expect(posted[0].to).toEqual({ ...start, x: start.x - 2n })
  })

  it('boarding at the top: walking onto the car closes the walk there, the ride down is one hop at the bottom', async () => {
    shaft(start)
    walk()
    // Off the car before it moves, then ride up as before and step onto the upper landing.
    frame()
    until(T0 + 7.6)
    useWalk.getState().press('right')
    useWalk.getState().press('right')
    // Off the car at the top: two hops (landOwed).
    await landOwed()
    expect(posted).toHaveLength(2)
    const landing = { ...start, x: start.x + 2n, y: start.y + 16n }
    // Next cycle's top stop: back onto the car (contact), ride it down.
    until(T0 + 15 + 7.6)
    useWalk.getState().press('left')
    frame()
    expect(rideState()).not.toBeNull()
    const boarded = { ...landing, x: landing.x - 1n }
    // The step onto the car is the walk's own segment: it closed at contact.
    await vi.waitFor(() => expect(posted).toHaveLength(3))
    expect(posted[2].from).toEqual(landing)
    expect(posted[2].to).toEqual(boarded)
    await useCyberspace.getState().applyProofMessage(done(posted[2]))
    until(T0 + 30.2)
    expect(rel(start)).toEqual([1, 0, 0])
    expect(posted).toHaveLength(3)
    useWalk.getState().press('left')
    useWalk.getState().press('left')
    useWalk.getState().press('left')
    expect(rel(start)).toEqual([-2, 0, 0])
    await vi.waitFor(() => expect(posted).toHaveLength(4))
    expect(posted[3].from).toEqual(boarded)
    expect(posted[3].to).toEqual({ ...start, x: start.x - 2n })
  })

  it('the platform moving away: a wall holds you as it slides on, contact ends where you are, and you fall', async () => {
    // A car that slides +X 4 and back over 4 s, a wall just +X of the walker, and a floor 10 down.
    const slider = withAnim(boxes('Slider', 'all', [CAR]), [['slide', 'x', 480, 1, 4, 0]]).shard
    world(start, [slider, [0, -1, 0]], [boxes('Wall', 'all', [[[0.5, 0, -10], [0.6, 6, 10]]]), [0, -1, 0]], [boxes('Floor', 'all', [[[-10, -11, -10], [10, -10, 10]]]), [0, -1, 0]])
    walk()
    frame()
    expect(rideState()).not.toBeNull()
    // The wall holds the carry: you stay, the car goes on until you are off its edge.
    frames(600)
    expect(rideState()).toBeNull()
    expect(rel(start)).toEqual([0, 0, 0])
    expect(useWalk.getState().falling).toBe(true)
    // Contact ended where it began: no hop for the ride. The fall's landing is the one hop.
    expect(useWalk.getState().queue).toEqual([])
    frames(1500)
    expect(useWalk.getState().falling).toBe(false)
    expect(rel(start)).toEqual([0, -10, 0])
    await vi.waitFor(() => expect(posted).toHaveLength(1))
    expect(posted[0].from).toEqual(start)
    expect(posted[0].to).toEqual({ ...start, y: start.y - 10n })
  })

  it('a jump while rising ends contact with one hop, and lands back on the car where it has gone', async () => {
    shaft(start)
    walk()
    frame()
    until(T0 + 4.5)
    const left = { ...useCyberspace.getState().cursor }
    expect(Number(left.y - start.y)).toBeGreaterThan(0)
    useWalk.getState().press('up')
    expect(rideState()).toBeNull()
    expect(useWalk.getState().falling).toBe(true)
    // The ride's hop: from the boarding spot to where the jump left.
    expect(useWalk.getState().queue).toEqual([left])
    for (let n = 0; n < 200 && fallState(); n++) frame()
    expect(fallState()).toBeNull()
    const landed = { ...useCyberspace.getState().cursor }
    // On the car, higher than where the jump left, since it rose meanwhile; and riding again.
    expect(landed.y).toBeGreaterThan(left.y)
    expect(standing(landed, wallItemsAt(useCyberspace.getState().plane, landed), true)).toBe(true)
    frame()
    expect(rideState()).not.toBeNull()
    expect(useWalk.getState().queue).toEqual([left, landed])
  })

  it('STOP and leaving WALK drop the ride: back on the boarding spot, nothing queued; a new WALK boards again', () => {
    shaft(start)
    walk()
    frame()
    until(T0 + 6)
    expect(rel(start)[1]).toBeGreaterThan(0)
    useWalk.getState().stop()
    expect(rideState()).toBeNull()
    expect(useWalk.getState().riding).toBe(false)
    expect(useCyberspace.getState().cursor).toEqual(start)
    expect(useWalk.getState().queue).toEqual([])
    // Your chain is still where you boarded: the app reopened puts you there.
    useWalk.getState().exit()
    expect(useCyberspace.getState().position).toEqual(start)
    expect(posted).toHaveLength(0)
    // Back at the bottom stop, a WALK begun again boards at once and publishes nothing.
    worldT = T0 + 15
    useWalk.getState().enter({ noFall: true })
    useCyberspace.setState({ screenAxes: AXES })
    frame()
    expect(rideState()).not.toBeNull()
    expect(posted).toHaveLength(0)
  })

  it('gravity off while riding ends contact: one hop to where you are, and you float', async () => {
    shaft(start)
    walk()
    frame()
    until(T0 + 6)
    const here = { ...useCyberspace.getState().cursor }
    useWalk.getState().setGravity(false)
    expect(rideState()).toBeNull()
    expect(useWalk.getState().queue).toEqual([here])
    frames(2000)
    expect(useCyberspace.getState().cursor).toEqual(here)
  })

  it('the signer\'s cost: no event in a minute of riding within the segment budget, one on stepping off', async () => {
    shaft(start)
    walk()
    frame()
    // Four cycles: 64 gibsons up and 64 down.
    until(T0 + 60.2)
    expect(rideState()).not.toBeNull()
    expect(posted).toHaveLength(0)
    expect(useWalk.getState().queue).toEqual([])
    useWalk.getState().press('left')
    useWalk.getState().press('left')
    await vi.waitFor(() => expect(posted).toHaveLength(1))
  })

  it('past the segment budget, a long ride holds one waypoint per budget, publishes none until contact ends, then all in order', async () => {
    // A machine so slow a hop may only cross a 16-aligned block: the 16-gibson rise cannot be one hop everywhere.
    ceiling.hopHeight = 7
    shaft(start)
    walk()
    frame()
    const plane = useCyberspace.getState().plane
    // Up to the top stop: waypoints held on this device, nothing queued, nothing proved.
    until(T0 + 7.6)
    const held = rideState()!.hops
    expect(held.length).toBeGreaterThan(0)
    expect(useWalk.getState().queue).toEqual([])
    expect(posted).toHaveLength(0)
    // They count as events ahead (LOSING SYNC, fluid's pause), as a fall's mid-air hops do, and the store says so for the HUD.
    expect(eventsAhead()).toBe(held.length)
    expect(useWalk.getState().rideHops).toBe(held.length)
    // Every waypoint is within the budget of the one before it, or one gibson across a grid boundary no hop can cross cheaply.
    const path = [start, ...held]
    for (let n = 1; n < path.length; n++) {
      const d = path[n].y - path[n - 1].y
      expect(segmentAffordable(path[n - 1], path[n], plane) || d === 1n || d === -1n).toBe(true)
    }
    // Riding on, four cycles: back within reach of the boarding spot each time it comes down, so the waypoints never pile up.
    until(T0 + 60.2)
    expect(rideState()!.hops.length).toBeLessThanOrEqual(2)
    expect(posted).toHaveLength(0)
    // Stepping off at the next top stop: the waypoints, then the step off, queued in order and proved from the boarding spot.
    until(T0 + 67.6)
    useWalk.getState().press('right')
    useWalk.getState().press('right')
    expect(rideState()).toBeNull()
    const all = [start, ...useWalk.getState().queue]
    expect(all.length).toBeGreaterThan(2)
    expect(all[all.length - 1]).toEqual({ ...start, x: start.x + 2n, y: start.y + 16n })
    for (let n = 1; n < all.length; n++) {
      const step = (['x', 'y', 'z'] as const).reduce((m, a) => { const d = all[n][a] - all[n - 1][a]; return d < 0n ? (m > -d ? m : -d) : (m > d ? m : d) }, 0n)
      expect(segmentAffordable(all[n - 1], all[n], plane) || step === 1n).toBe(true)
    }
    await vi.waitFor(() => expect(posted.length).toBeGreaterThan(0))
    expect(posted[0].from).toEqual(start)
  })
})

describe('STOP and VIEW mid-ride (arkinox, 2026-12-02: "if you press stop, you should return to your pre ride position")', () => {
  it('STOP (X) mid-ride: back on the boarding spot, still in WALK, nothing published', () => {
    shaft(start)
    walk()
    frame()
    until(T0 + 6)
    expect(rel(start)[1]).toBeGreaterThan(0)
    walkCancel()
    expect(rideState()).toBeNull()
    expect(useWalk.getState().riding).toBe(false)
    expect(useCyberspace.getState().walking).toBe(true)
    expect(useCyberspace.getState().cursor).toEqual(start)
    expect(useWalk.getState().queue).toEqual([])
    // The car goes on up without you, and nothing is ever published for the ride.
    until(T0 + 9)
    expect(useCyberspace.getState().cursor).toEqual(start)
    expect(posted).toHaveLength(0)
  })

  it('STOP mid-ride on a long ride: the held waypoints go too, nothing published', () => {
    ceiling.hopHeight = 7
    shaft(start)
    walk()
    frame()
    until(T0 + 7.6)
    expect(rideState()!.hops.length).toBeGreaterThan(0)
    useWalk.getState().stopPressed()
    expect(rideState()).toBeNull()
    expect(useCyberspace.getState().cursor).toEqual(start)
    expect(useWalk.getState().queue).toEqual([])
    expect(eventsAhead()).toBe(0)
    frames(500)
    expect(posted).toHaveLength(0)
  })

  it('STOP mid-ride while the step onto the car is still landing: back on the boarding spot, and that step lands', async () => {
    shaft(start)
    walk()
    frame()
    // Ride up and step onto the upper landing; those hops land (two: landOwed).
    until(T0 + 7.6)
    useWalk.getState().press('right')
    useWalk.getState().press('right')
    await landOwed()
    const landing = { ...start, x: start.x + 2n, y: start.y + 16n }
    // Next top stop: a step back onto the car (contact), not yet proved, and the car starts down.
    until(T0 + 15 + 7.6)
    useWalk.getState().press('left')
    frame()
    expect(rideState()).not.toBeNull()
    const boarded = { ...landing, x: landing.x - 1n }
    await vi.waitFor(() => expect(posted).toHaveLength(3))
    until(T0 + 15 + 12)
    expect(rel(start)[1]).toBeLessThan(16)
    useWalk.getState().stopPressed()
    // Back on the boarding spot, the step that brought you there still queued.
    expect(rideState()).toBeNull()
    expect(useCyberspace.getState().cursor).toEqual(boarded)
    expect(useWalk.getState().queue).toEqual([boarded])
    expect(useWalk.getState().behind).toBe(1)
    await useCyberspace.getState().applyProofMessage(done(posted[2]))
    expect(useCyberspace.getState().position).toEqual(boarded)
    await vi.waitFor(() => expect(useWalk.getState().queue).toEqual([]))
    expect(posted).toHaveLength(3)
  })

  it('V mid-ride is a STOP, then VIEW: your chain on the boarding spot, nothing published', () => {
    shaft(start)
    walk()
    frame()
    until(T0 + 6)
    expect(rideState()).not.toBeNull()
    expect(hotkeyMode('view')).toBe(true)
    expect(currentPadMode()).toBe('view')
    expect(useCyberspace.getState().walking).toBe(false)
    expect(rideState()).toBeNull()
    expect(useCyberspace.getState().position).toEqual(start)
    frames(500)
    expect(posted).toHaveLength(0)
  })

  it('the pad\'s way out mid-ride (the dim mode button) is a STOP too: back on the boarding spot, out of WALK, nothing published', () => {
    shaft(start)
    walk()
    frame()
    until(T0 + 6)
    useWalk.setState({ from: 'view' })
    leaveWalk()
    expect(useCyberspace.getState().walking).toBe(false)
    expect(currentPadMode()).toBe('view')
    expect(rideState()).toBeNull()
    expect(useCyberspace.getState().position).toEqual(start)
    expect(posted).toHaveLength(0)
  })

  it('V mid-ride while the step onto the car is still landing: the ride is cancelled and WALK stays for that press, so the step lands; the next V leaves', async () => {
    shaft(start)
    walk()
    frame()
    until(T0 + 7.6)
    useWalk.getState().press('right')
    useWalk.getState().press('right')
    await landOwed()
    const boarded = { ...start, x: start.x + 1n, y: start.y + 16n }
    until(T0 + 15 + 7.6)
    useWalk.getState().press('left')
    frame()
    await vi.waitFor(() => expect(posted).toHaveLength(3))
    until(T0 + 15 + 12)
    expect(hotkeyMode('view')).toBe(false)
    expect(currentPadMode()).toBe('walk')
    expect(rideState()).toBeNull()
    expect(useCyberspace.getState().cursor).toEqual(boarded)
    await useCyberspace.getState().applyProofMessage(done(posted[2]))
    await vi.waitFor(() => expect(useWalk.getState().behind).toBe(0))
    expect(useCyberspace.getState().position).toEqual(boarded)
    expect(hotkeyMode('view')).toBe(true)
    expect(currentPadMode()).toBe('view')
    expect(useCyberspace.getState().position).toEqual(boarded)
    expect(posted).toHaveLength(3)
  })

  it('the tab closed mid-ride on a long ride (WALK ends with the page): nothing was published, so the chain has you on the boarding spot', () => {
    ceiling.hopHeight = 7
    shaft(start)
    walk()
    frame()
    until(T0 + 7.6)
    expect(rideState()!.hops.length).toBeGreaterThan(0)
    // The tab closes: what WALK holds goes with the page.
    useWalk.getState().exit()
    expect(useCyberspace.getState().position).toEqual(start)
    expect(posted).toHaveLength(0)
  })

  it('back down within reach of an earlier waypoint: the ones after it are forgotten, and the rest stay as they were', () => {
    ceiling.hopHeight = 7
    shaft(start)
    walk()
    frame()
    until(T0 + 7.6)
    const top = rideState()!.hops.map((p) => ({ ...p }))
    expect(top.length).toBeGreaterThan(0)
    // Down the next cycle: what is held is always the first n of what was held at the top, and shrinks as the car comes back.
    let least = top.length
    while (worldT < T0 + 15.2) {
      frame(50)
      const now = rideState()!.hops
      expect(now).toEqual(top.slice(0, now.length))
      least = Math.min(least, now.length)
    }
    expect(least).toBe(0)
    expect(useWalk.getState().rideHops).toBe(0)
    expect(posted).toHaveLength(0)
  })

  it('a mode switch through the ring\'s way (out of WALK to HOP) mid-ride is a STOP too', () => {
    shaft(start)
    walk()
    frame()
    until(T0 + 6)
    switchMode('hop')
    expect(useCyberspace.getState().walking).toBe(false)
    expect(rideState()).toBeNull()
    expect(useCyberspace.getState().position).toEqual(start)
    expect(useCyberspace.getState().cursor).toEqual(start)
    expect(posted).toHaveLength(0)
  })

  it('stepping off normally still publishes the ride from the boarding spot: up to the car\'s edge, then off', async () => {
    shaft(start)
    walk()
    frame()
    until(T0 + 7.6)
    useWalk.getState().press('right')
    useWalk.getState().press('right')
    const off = { ...start, x: start.x + 2n, y: start.y + 16n }
    const top = { ...start, x: start.x + 1n, y: start.y + 16n }
    expect(rideState()).toBeNull()
    expect(useWalk.getState().queue).toEqual([top, off])
    await vi.waitFor(() => expect(posted).toHaveLength(1))
    expect(posted[0].from).toEqual(start)
    expect(posted[0].to).toEqual(top)
    await landOwed()
    expect(useCyberspace.getState().position).toEqual(off)
  })
})

describe('the ride holds on', () => {
  it('a fresh copy of the car from a refresh of the world\'s shards keeps carrying you', () => {
    const items = shaft(start)
    walk()
    frame()
    until(T0 + 4.5)
    const mid = rel(start)[1]
    expect(mid).toBeGreaterThan(0)
    // The world's list refreshed: the same keys, new objects (a relay re-read, a re-parse).
    const fresh = items.map((w) => ({ ...w, shard: JSON.parse(JSON.stringify(w.shard)) as ShardModel }))
    useShards.setState({ worldItems: () => fresh })
    until(T0 + 7.6)
    expect(rideState()).not.toBeNull()
    expect(rideState()!.item.shard).toBe(fresh[0].shard)
    expect(rel(start)).toEqual([0, 16, 0])
    expect(posted).toHaveLength(0)
  })

  it('a plane switch while riding waits until you are off: the ride goes on in its plane', () => {
    shaft(start)
    walk()
    frame()
    until(T0 + 4.5)
    const p = useCyberspace.getState().anchorPlane
    useCyberspace.getState().togglePlane()
    expect(useCyberspace.getState().anchorPlane).toBe(p)
    expect(useCyberspace.getState().plane).toBe(p)
    until(T0 + 7.6)
    expect(rideState()).not.toBeNull()
    expect(rel(start)).toEqual([0, 16, 0])
    expect(posted).toHaveLength(0)
  })

  it('reload mid-ride: your chain has you on the boarding spot, nothing stray is published, and the car takes you again when it comes back', () => {
    shaft(start)
    walk()
    frame()
    until(T0 + 6)
    // The app closes: the ride is gone with the page.
    useWalk.getState().exit()
    clearWalls()
    resetFluid()
    expect(useCyberspace.getState().position).toEqual(start)
    // Reopened with the car up: you are on the boarding spot, held there until you move.
    worldT = T0 + 9
    useWalk.getState().setGravity(true)
    useWalk.getState().enter({ noFall: true })
    useCyberspace.setState({ screenAxes: AXES })
    frame()
    expect(useCyberspace.getState().cursor).toEqual(start)
    expect(rideState()).toBeNull()
    // The car comes back down to you and takes you; nothing is published for any of it.
    until(T0 + 15.2)
    expect(rideState()).not.toBeNull()
    expect(rel(start)).toEqual([0, 0, 0])
    expect(posted).toHaveLength(0)
  })

  it('a ceiling over the shaft: the car goes on through it and you wait under it, then it carries you back down; no fall, nothing published', () => {
    // A slab over the car's column, its underside 8 over the walker's floor.
    world(start, [elevator(), [0, -1, 0]], [boxes('Landings', 'all', [UPPER, LOWER, PIT, [[-1.5, 9, -1.5], [1.5, 10, 1.5]]]), [0, -1, 0]])
    walk()
    frame()
    until(T0 + 7.6)
    // Held one short of the ceiling, still riding, not falling.
    expect(rel(start)).toEqual([0, 7, 0])
    expect(rideState()).not.toBeNull()
    expect(useWalk.getState().falling).toBe(false)
    until(T0 + 10)
    expect(rel(start)).toEqual([0, 7, 0])
    expect(useWalk.getState().falling).toBe(false)
    // The car comes back down to you and carries you to the bottom stop.
    until(T0 + 15.2)
    expect(rel(start)).toEqual([0, 0, 0])
    expect(rideState()).not.toBeNull()
    expect(posted).toHaveLength(0)
    expect(useWalk.getState().queue).toEqual([])
  })

  it('outside WALK no moving walls are moved, frame after frame', () => {
    shaft(start)
    walk()
    frame()
    const car = wallItemsAt(useCyberspace.getState().plane, start).find((w) => w.shard.name === 'Elevator')!
    useWalk.getState().exit()
    until(T0 + 5.25)
    expect(wallShift(car)).toEqual({ x: 0n, y: 0n, z: 0n })
    // Back in WALK, the first frame puts them where the car is drawn.
    useWalk.getState().setGravity(true)
    useWalk.getState().enter({ noFall: true })
    frame()
    expect(wallShift(car).y).toBe(8n)
  })
})

describe('entering WALK and waiting', () => {
  it('entering WALK with the car gone up: its walls are where it is now, so you fall instead of hanging where it was', () => {
    shaft(start)
    // Outside WALK the walls stood at the car's rest; it is at its top stop now.
    worldT = T0 + 9
    walk()
    expect(useWalk.getState().falling).toBe(true)
    expect(rideState()).toBeNull()
    for (let n = 0; n < 400 && fallState(); n++) frame()
    expect(fallState()).toBeNull()
    expect(rel(start)).toEqual([0, -30, 0])
  })

  it('a ceiling wait is never longer than HELD_WAIT_MAX_S, however slow the car: then contact ends where you are, and you fall', () => {
    expect(HELD_WAIT_MAX_S).toBe(20)
    // The same lift on a 120 s cycle: it rises from 24 s to 60 s, so it meets the ceiling about 42 s in and is back only after 100 s.
    const slow = withAnim(boxes('Slow elevator', 'all', [CAR]), [['lift', 'y', 1920, 20, 1, 120, 0]]).shard
    world(start, [slow, [0, -1, 0]], [boxes('Landings', 'all', [PIT, [[-1.5, 9, -1.5], [1.5, 10, 1.5]]]), [0, -1, 0]])
    walk()
    frame()
    expect(rideState()).not.toBeNull()
    let heldAt: number | null = null
    while (worldT < T0 + 80 && rideState()) {
      frame()
      if (heldAt === null && rideState()?.held != null) heldAt = rideState()!.held
    }
    expect(heldAt).not.toBeNull()
    // Held under the ceiling until HELD_WAIT_MAX_S had passed, not the car's 120 s cycle.
    expect(rideState()).toBeNull()
    expect(worldT - heldAt!).toBeGreaterThan(HELD_WAIT_MAX_S)
    expect(worldT - heldAt!).toBeLessThan(HELD_WAIT_MAX_S + 0.1)
    // Contact ended where the ceiling held you: one hop there, and the fall begins.
    expect(useWalk.getState().queue).toEqual([{ ...start, y: start.y + 7n }])
    expect(useWalk.getState().falling).toBe(true)
  })
})

describe('fluid WALK', () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval'] })
    useFluidWalk.setState({ on: true, paused: false, resumedAt: 0 })
    resetFluid()
    // Facing +X: forward walks toward the upper landing.
    walkFacing.forward = { x: 1, y: 0, z: 0 }
    walkFacing.right = { x: 0, y: 0, z: 1 }
    walkFacing.valid = true
  })

  const key = (code: string) => ({ code, ctrlKey: false, shiftKey: false, altKey: false, metaKey: false, preventDefault: () => {} })

  it('rides up with the anchor, publishing nothing, and walking off at the top is up to the car\'s edge, then off', async () => {
    shaft(start)
    walk()
    frame(16, true)
    expect(rideState()).not.toBeNull()
    until(T0 + 7.6, true)
    expect(rel(start)).toEqual([0, 16, 0])
    expect(posted).toHaveLength(0)
    walkKeyDown(key('KeyW'))
    for (let n = 0; n < 120 && rideState(); n++) frame(16, true)
    expect(rideState()).toBeNull()
    walkKeyUp('KeyW')
    frames(300, true)
    const [x, y, z] = rel(start)
    expect(y).toBe(16)
    expect(z).toBe(0)
    expect(x).toBeGreaterThanOrEqual(2)
    await vi.waitFor(() => expect(posted.length).toBeGreaterThanOrEqual(1))
    // The first hop is the ride's: from the boarding spot up to the car's edge at the top (straight onto the landing
    // would cross its edge, DECK-0003 §1.12), and the walk goes on from there.
    expect(posted[0].from).toEqual(start)
    expect(posted[0].to).toEqual({ ...start, x: start.x + 1n, y: start.y + 16n })
  })
})
