/**
 * walkContactStick.test.ts - contact with a moving object as sticky contact
 * (store/useWalk.ts Stick; arkinox, 2026-12-14: "i should make contact and
 * not publish any events until I leave contact; my avatar should basically
 * be stuck to the point it touched until gravity would make me lose
 * contact, I move away, or the motion causes the shard to lose contact with
 * me. 1 event per motion shard interaction"; and "I'm also able to walk
 * straight through that arm if I approach it"). A long arm with a ball at
 * its tip turning about a post, a thin turning bar walked into at a walk
 * and a run, a swinging arm, a still pillar in an arm's way, a tilting
 * floor and a sliding platform: real frames of the ride, fluid WALK and the
 * fall, as the rig runs them. Synthetic shards only, nothing published.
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
import { STICK_TILT_MAX, rideClock, rideState, tickFall, tickRide, useWalk } from '../useWalk'
import { useShards, type WorldItem } from '../useShards'
import { useWorkshop } from '../useWorkshop'
import { clearWalls, movingEncloses, setWallTime, wallItemsAt } from '../walkWalls'
import { fluidState, groundFluid, resetFluid, tickFluid } from '../walkFluid'
import { useFluidWalk } from '../fluidSwitch'
import { useCalibration } from '../../lib/calibration'
import { withConstrain, type Constrain } from '../../lib/walkConstrain'
import { withAnim } from '../../lib/anim'
import { takeWalkTurn } from '../../lib/walkLook'
import { walkFacing } from '../../lib/walkEye'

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


import { holdEnd, holdStart, setRunKey } from '../walkHold'

/** Into WALK with gravity on, the level keys, and fluid WALK as `fluid` says. */
function walk(fluid = true): void {
  useFluidWalk.setState({ on: fluid, paused: false, resumedAt: 0 })
  useWalk.getState().setGravity(true)
  useWalk.getState().enter()
  useCyberspace.setState({ screenAxes: AXES })
}
/** Facing `deg` degrees right of -Z, level. */
function face(deg: number): void {
  const r = (deg * Math.PI) / 180
  walkFacing.forward = { x: Math.sin(r), y: 0, z: -Math.cos(r) }
  walkFacing.right = { x: Math.cos(r), y: 0, z: Math.sin(r) }
  walkFacing.valid = true
}
/** The rig's frame: the ride, fluid WALK, the fall, the drawn feet. */
function rig(ms = 16): void {
  clock += ms
  worldT += ms / 1000
  vi.advanceTimersByTime(ms)
  tickRide(worldT)
  tickFluid(clock)
  tickFall(clock)
  groundFluid(clock)
}


/** Points of the body from knee to head over its middle, gibsons along up (useWalk bodyPoints at a riding height of 1). */
const BODY_LINE = [-0.7, -0.35, 0, 0.475, 0.95]

/** A convex ball (an octahedron) of radius `r` round `c`, in gibsons from the shard's origin, with closed boxes `list` beside it. */
function withBall(name: string, list: Array<[V3, V3]>, c: V3, r: number): ShardModel {
  const s = boxes(name, 'all', list)
  const at = (p: V3) => {
    const t = p.map((v) => Math.round(v * 120))
    const q = t.map((v) => Math.floor(v / 120)) as V3
    const rr = t.map((v, n) => v - q[n] * 120) as V3
    return rr.some((v) => v !== 0) ? { p: q, t: rr, c: [1, 0.6, 0.8] as V3 } : { p: q, c: [1, 0.6, 0.8] as V3 }
  }
  const base = s.vertices.length
  const pts: V3[] = [[c[0] + r, c[1], c[2]], [c[0] - r, c[1], c[2]], [c[0], c[1] + r, c[2]], [c[0], c[1] - r, c[2]], [c[0], c[1], c[2] + r], [c[0], c[1], c[2] - r]]
  const vertices = [...s.vertices, ...pts.map(at)]
  // Wound outward: +x, +y, +z first.
  const tri: Array<[number, number, number]> = [[0, 2, 4], [2, 1, 4], [1, 3, 4], [3, 0, 4], [2, 0, 5], [1, 2, 5], [3, 1, 5], [0, 3, 5]]
  return { ...s, vertices, faces: [...s.faces, ...tri.map(([a, b, d]) => [base + a, base + b, base + d] as [number, number, number])] }
}

/** The floor under everything: still, its top 1 under the walker. */
const FLOOR: [V3, V3] = [[-30, -2, -30], [30, -1, 30]]

/** The body where it is drawn, from `start`: in contact, the body; else the cursor and fluid WALK's smooth position. */
function body(): V3 {
  const r = rideState()
  if (r) return [Number(r.start.x - start.x) + r.q[0], Number(r.start.y - start.y) + r.q[1], Number(r.start.z - start.z) + r.q[2]]
  const c = rel(start)
  const f = fluidState().frac
  return [c[0] + f.x, c[1], c[2] + f.z]
}

/** Whether any point of the body from knee to head is inside a moving object's solid, where the walls stand now. */
function insideMoving(p: V3 = body()): boolean {
  const cs = useCyberspace.getState()
  const items = wallItemsAt(cs.plane, cs.cursor)
  return BODY_LINE.some((k) => movingEncloses(items, start, [p[0], p[1] + k, p[2]]) !== null)
}

/** The hops the walk has made: queued, none landing here. */
const hops = (): number => useWalk.getState().queue.length

/** Face `n` (a level direction, cyberspace axes) and push the walk forward. */
function walkToward(n: readonly number[]): void {
  const l = Math.hypot(n[0], n[2])
  walkFacing.forward = { x: n[0] / l, y: 0, z: n[2] / l }
  walkFacing.right = { x: -n[2] / l, y: 0, z: n[0] / l }
  walkFacing.valid = true
  holdStart('pad:forward', { fwd: 1, strafe: 0, vert: 0 })
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval'] })
})
afterEach(() => {
  holdEnd('pad:forward')
  setRunKey(false)
  vi.useRealTimers()
})

describe('a spinning arm with a ball at its tip sweeps into a walker standing still', () => {
  /** An arm 10 long and 1.6 square from 0.8 out from its post, at the body's height, and a ball of radius 1.4 at its tip; once round every 12 s. */
  const ARM: [V3, V3] = [[0.8, -0.3, -0.8], [10, 1.3, 0.8]]
  const arm = (): ShardModel => withAnim(withBall('Arm', [ARM], [11.2, 0.4, 0], 1.4), [['turn', 'y', 1, 12, 0]]).shard

  it('stuck to the point it touched: carried smoothly round the arc, its height never dipping, never inside the arm, and nothing published until it walks away; then exactly one hop', () => {
    // The post 6 ahead of the walker: the arm comes round to the walker's side within a turn.
    world(start, [boxes('Floor', 'all', [FLOOR]), [0, 0, 0]], [arm(), [0, 0, -6]])
    walk(true)
    face(0)
    rig()
    const before = hops()
    let n = 0
    while (!rideState() && n++ < 800) { rig(); expect(insideMoving()).toBe(false) }
    expect(rideState()).not.toBeNull()
    expect(rideState()!.stick).not.toBeNull()
    // Carried for 3 s: on the arc round the post at the radius it was touched at, at the height it stood, moving smoothly, never inside.
    const radius = (p: V3) => Math.hypot(p[0], p[2] + 6)
    rig()
    const r0 = radius(body())
    let was = body()
    for (let k = 0; k < 180; k++) {
      rig()
      const r = rideState()
      expect(r).not.toBeNull()
      expect(r!.stick).not.toBeNull()
      const p = body()
      expect(Math.abs(p[1])).toBeLessThan(0.02)
      expect(Math.abs(radius(p) - r0)).toBeLessThan(0.05)
      // The arm's own speed there, about 2π r / 12 a second: never a jump.
      expect(Math.hypot(p[0] - was[0], p[2] - was[2])).toBeLessThan(((2 * Math.PI * r0) / 12) * 0.016 * 1.5 + 1e-3)
      expect(insideMoving(p)).toBe(false)
      expect(hops()).toBe(before)
      was = p
    }
    expect(posted).toHaveLength(0)
    // Walking away from the arm: released, contact ends, one hop.
    walkToward(rideState()!.stick!.nNow)
    for (let k = 0; k < 120 && rideState(); k++) rig()
    holdEnd('pad:forward')
    expect(rideState()).toBeNull()
    expect(hops()).toBe(before + 1)
    for (let k = 0; k < 60; k++) { rig(); expect(insideMoving()).toBe(false) }
  })

  it('in long frames (a slow machine, 260 and 350 ms apart, longer than a sweep counts): the arm that came across the walker in one frame takes it at its side, never through it', () => {
    for (const ms of [260, 350]) {
      world(start, [boxes('Floor', 'all', [FLOOR]), [0, 0, 0]], [arm(), [0, 0, -6]])
      walk(true)
      face(0)
      rig()
      let stuck = 0
      for (let k = 0; k < 14000 / ms; k++) {
        rig(ms)
        expect(insideMoving()).toBe(false)
        if (rideState()?.stick) stuck++
      }
      expect(stuck).toBeGreaterThan(5)
      useWalk.getState().exit()
    }
  })

  it('after a hitch (300 ms) or a catch-up (400 ms) the carried speed is the arm\'s own, never the gap\'s move over a capped step', () => {
    world(start, [boxes('Floor', 'all', [FLOOR]), [0, 0, 0]], [arm(), [0, 0, -6]])
    walk(true)
    face(0)
    rig()
    let n = 0
    while (!rideState() && n++ < 800) rig()
    for (let k = 0; k < 30; k++) rig()
    expect(rideState()?.stick).toBeTruthy()
    const r0 = Math.hypot(body()[0], body()[2] + 6)
    const own = (2 * Math.PI * r0) / 12
    for (const ms of [300, 400]) {
      rig(ms)
      const r = rideState()!
      expect(r).not.toBeNull()
      expect(Math.hypot(r.v[0], r.v[1], r.v[2])).toBeLessThan(own * 1.3)
      for (let k = 0; k < 10; k++) rig()
    }
  })

  it('a phone locked for 3 s with a still pillar ahead: the walker is not flung on release, it stays by the pillar', () => {
    world(start,
      [boxes('Floor', 'all', [FLOOR, [[5.5, -1, -6.6], [7, 2, -5.4]], [[-7, -1, -6.6], [-5.5, 2, -5.4]]]), [0, 0, 0]],
      [arm(), [0, 0, -6]])
    walk(true)
    face(0)
    rig()
    let n = 0
    while (!rideState() && n++ < 800) rig()
    for (let k = 0; k < 10; k++) rig()
    expect(rideState()?.stick).toBeTruthy()
    rig(3000)
    // Held at the pillar through the lock: the arm went on through, and nothing of its speed is kept.
    const r = rideState()
    if (r) expect(Math.hypot(r.v[0], r.v[1], r.v[2])).toBe(0)
    const at = body()
    for (let k = 0; k < 60; k++) {
      rig()
      // Never flung: contact ends where it was held (the body settles on its gibson as any contact's end does, under one gibson's diagonal).
      const p = body()
      expect(Math.hypot(p[0] - at[0], p[2] - at[2])).toBeLessThan(0.75)
    }
  })

  for (const deg of [0, 30, 60]) {
    it(`pushing into the arm ${deg} degrees off its face's normal for 5 s: still stuck, never inside, nothing published`, () => {
      world(start, [boxes('Floor', 'all', [FLOOR]), [0, 0, 0]], [arm(), [0, 0, -6]])
      walk(true)
      face(0)
      rig()
      const before = hops()
      let n = 0
      while (!rideState() && n++ < 800) rig()
      expect(rideState()?.stick).toBeTruthy()
      const c = Math.cos((deg * Math.PI) / 180), sn = Math.sin((deg * Math.PI) / 180)
      const press = () => {
        const m = rideState()?.stick?.nNow
        if (!m) return
        // Into the face: against its normal, turned deg about up.
        const x = -m[0], z = -m[2]
        const l = Math.hypot(x * c - z * sn, x * sn + z * c)
        walkFacing.forward = { x: (x * c - z * sn) / l, y: 0, z: (x * sn + z * c) / l }
        walkFacing.right = { x: -walkFacing.forward.z, y: 0, z: walkFacing.forward.x }
        walkFacing.valid = true
      }
      press()
      holdStart('pad:forward', { fwd: 1, strafe: 0, vert: 0 })
      for (let k = 0; k < 312; k++) {
        rig()
        press()
        expect(rideState()?.stick).toBeTruthy()
        expect(insideMoving()).toBe(false)
        expect(hops()).toBe(before)
      }
      holdEnd('pad:forward')
    })
  }

  it('carried into a still pillar: released at the pillar, never inside either, the arm goes on through, and contact ends with one hop', () => {
    // A still pillar on the walker's arc a quarter turn on, whichever way the arm turns it.
    world(start,
      [boxes('Floor', 'all', [FLOOR, [[5.5, -1, -6.6], [7, 2, -5.4]], [[-7, -1, -6.6], [-5.5, 2, -5.4]]]), [0, 0, 0]],
      [arm(), [0, 0, -6]])
    walk(true)
    face(0)
    rig()
    const before = hops()
    let n = 0
    while (!rideState() && n++ < 800) rig()
    expect(rideState()).not.toBeNull()
    // Until contact ends: never inside a pillar (the body stays on its side of it), and never inside the arm while stuck to it. Held at the
    // pillar, the arm goes on through the walker (DECK-0003 §1.14: motion never shuts a walker in).
    let ended = false
    for (let k = 0; k < 600; k++) {
      rig()
      const p = body()
      if (rideState()?.stick) expect(insideMoving(p)).toBe(false)
      expect(Math.abs(Math.abs(p[0]) - 6.25) < 0.75 && Math.abs(p[2] + 6) < 0.6).toBe(false)
      if (!rideState()) { ended = true; break }
    }
    expect(ended).toBe(true)
    // And on, the arm going round again past the pillar: that contact's one hop, and only it.
    for (let k = 0; k < 120; k++) rig()
    expect(hops()).toBe(before + 1)
  })
})

describe('a swinging arm', () => {
  it('released when its motion takes its face off the walker: the arm swings back, the walker stays, one hop', () => {
    // A bar 6 long from a post 3 to the walker's left, swinging 60 degrees each way about up every 6 s.
    const BAR: [V3, V3] = [[0.5, -0.3, -0.3], [6, 1.3, 0.3]]
    world(start, [boxes('Floor', 'all', [FLOOR]), [0, 0, 0]], [withAnim(boxes('Swing', 'all', [BAR]), [['swing', 'y', 60, 1, 6, 0]]).shard, [-3, 0, 2]])
    walk(true)
    face(0)
    rig()
    const before = hops()
    let n = 0
    while (!rideState() && n++ < 800) rig()
    expect(rideState()).not.toBeNull()
    // Carried with it, never inside it, until the swing turns back and its face leaves the walker; then the walker stays where it was let go
    // (no further than its carried speed coasts it on the floor), and contact ends there: one hop for all of it.
    // Stuck: the walker's angle round the post turns exactly as the arm does, never shoved ahead of it.
    const swingAt = (): number => (60 * Math.PI / 180) * Math.sin((2 * Math.PI * (worldT - T0)) / 6)
    const angle = (): number => { const p = body(); return Math.atan2(p[2] - 2, p[0] + 3) }
    rig()
    const a0 = angle(), s0 = swingAt()
    let n2 = 0
    let off = [0, 0]
    while (rideState() && n2++ < 400) {
      rig()
      expect(insideMoving()).toBe(false)
      if (rideState()?.on === false && n2 < 20) {
        const da = angle() - a0, ds = swingAt() - s0
        off = [Math.max(off[0], Math.abs(da - ds)), Math.max(off[1], Math.abs(da + ds))]
      }
    }
    expect(Math.min(off[0], off[1])).toBeLessThan(0.02)
    expect(rideState()).toBeNull()
    expect(hops()).toBe(before + 1)
    const left = body()
    for (let k = 0; k < 30; k++) { rig(); expect(rideState()).toBeNull() }
    expect(Math.hypot(body()[0] - left[0], body()[2] - left[2])).toBeLessThan(0.5)
  })
})

describe('walking into a thin turning bar', () => {
  // A bar 8 long, 0.3 thick, at the body's height, turning about its middle every 6 s, its middle 5 ahead and 2 to the right.
  const BAR: [V3, V3] = [[-4, -0.4, -0.15], [4, 0.3, 0.15]]
  for (const run of [false, true]) for (const phase of [0, 0.75, 1.5, 2.25]) {
    it(`at a ${run ? 'run' : 'walk'}, from phase ${phase} s: never through it, never inside it`, () => {
      world(start, [boxes('Floor', 'all', [FLOOR]), [0, 0, 0]], [withAnim(boxes('Bar', 'all', [BAR]), [['turn', 'y', 1, 6, 0]]).shard, [2, 0, -5]])
      worldT = T0 + phase
      walk(true)
      face(0)
      rig()
      setRunKey(run)
      holdStart('pad:forward', { fwd: 1, strafe: 0, vert: 0 })
      let was = body()
      for (let k = 0; k < 120; k++) {
        rig()
        const p = body()
        // Every point between the last frame and this one, at every height of the body.
        for (let s = 1; s <= 4; s++) expect(insideMoving([was[0] + ((p[0] - was[0]) * s) / 4, p[1], was[2] + ((p[2] - was[2]) * s) / 4])).toBe(false)
        was = p
      }
    })
  }
})

describe('running into a thin turning bar in long frames (a slow machine)', () => {
  const BAR: [V3, V3] = [[-4, -0.4, -0.15], [4, 0.3, 0.15]]
  for (const ms of [120, 250]) for (const phase of [0, 0.5, 1, 1.5, 2, 2.5, 3]) {
    it(`${ms} ms frames, from phase ${phase} s: never through it, never inside it`, () => {
      world(start, [boxes('Floor', 'all', [FLOOR]), [0, 0, 0]], [withAnim(boxes('Bar', 'all', [BAR]), [['turn', 'y', 1, 6, 0]]).shard, [2, 0, -5]])
      worldT = T0 + phase
      walk(true)
      face(0)
      rig()
      setRunKey(true)
      holdStart('pad:forward', { fwd: 1, strafe: 0, vert: 0 })
      let was = body()
      for (let k = 0; k < 2400 / ms; k++) {
        rig(ms)
        const p = body()
        for (let s = 1; s <= 8; s++) expect(insideMoving([was[0] + ((p[0] - was[0]) * s) / 8, p[1], was[2] + ((p[2] - was[2]) * s) / 8])).toBe(false)
        was = p
      }
    })
  }
})

describe('walking into a moving bar with room under it (at the knees, at the waist)', () => {
  // A bar 8 long across the way, turning slowly about its middle (once a minute), 3 ahead; its height from the body's middle.
  for (const [name, lo, hi] of [['knee', -0.7, -0.4], ['waist', -0.5, -0.1]] as Array<[string, number, number]>) {
    it(`a ${name} bar: never inside it, the walker stuck to it or stopped at it`, () => {
      world(start, [boxes('Floor', 'all', [FLOOR]), [0, 0, 0]], [withAnim(boxes('Bar', 'all', [[[-4, lo, -0.2], [4, hi, 0.2]]]), [['turn', 'y', 1, 60, 0]]).shard, [0, 0, -3]])
      walk(true)
      face(0)
      rig()
      walkToward([0, 0, -1])
      for (let k = 0; k < 150; k++) {
        rig()
        expect(insideMoving()).toBe(false)
        // Never past it.
        expect(body()[2]).toBeGreaterThan(-3)
      }
      holdEnd('pad:forward')
    })
  }
})

describe('walking onto a raised moving platform (fluid WALK): its side is a lip the walk climbs, never a face to stick to', () => {
  // A platform 3 across, its near side 1.5 ahead of the walker, its top h over the floor; the step WALK's climb boards it within a few
  // frames of walking into it (v2: frame 15), never stuck to its side.
  const cases: Array<[string, number, unknown[][]]> = []
  for (const h of [0.5, 1, 2]) {
    cases.push([`a turntable ${h} high`, h, [['turn', 'y', 1, 12, 0]]])
    cases.push([`a slider ${h} high`, h, [['slide', 'x', 240, 1, 8, 0]]])
  }
  cases.push(['a lift going up beside the walker', 0.5, [['lift', 'y', 480, 10, 1, 8, 0]]])
  cases.push(['a lift going down beside the walker', 1, [['lift', 'y', -480, 10, 1, 8, 0]]])
  for (const [name, h, motion] of cases) {
    it(`${name}: boarded about as soon as v2 boards it`, () => {
      world(start, [boxes('Floor', 'all', [FLOOR]), [0, 0, 0]], [withAnim(boxes('P', 'all', [[[-1.5, -1, -1.5], [1.5, -1 + h, 1.5]]]), motion as never).shard, [0, 0, -3]])
      walk(true)
      face(0)
      rig()
      walkToward([0, 0, -1])
      let on = -1
      let stuck = 0
      for (let k = 0; k < 120; k++) {
        rig()
        const r = rideState()
        if (r?.stick) stuck++
        if (r?.on) { on = k; break }
      }
      expect(on).toBeGreaterThanOrEqual(0)
      expect(on).toBeLessThanOrEqual(25)
      expect(stuck).toBeLessThanOrEqual(10)
    })
  }
})

describe('a tilting floor', () => {
  it(`holds the walker where it stands while it tilts up to ${STICK_TILT_MAX} degrees, and lets it go by gravity past that: one hop`, () => {
    // A floor 9 square tilting about x through its middle, 2 ahead of the walker: 20 degrees each way.
    const TILE: [V3, V3] = [[-4.5, -1, -4.5], [4.5, 0, 4.5]]
    world(start, [boxes('Floor', 'all', [[[-30, -12, -30], [30, -11, 30]]]), [0, 0, 0]], [withAnim(boxes('Tile', 'all', [TILE]), [['swing', 'x', 20, 1, 8, 0]]).shard, [0, -1, -2]])
    walk(true)
    face(0)
    for (let k = 0; k < 10 && !rideState(); k++) rig()
    expect(rideState()?.on).toBe(true)
    // 20 degrees: the walker stays where it stands on it (its place on the tile, measured along the tile, never sliding).
    const r = rideState()!
    const along = () => { const p = body(); return Math.hypot(p[1] - -1, p[2] - -2) }
    const a0 = along()
    for (let k = 0; k < 250; k++) { rig(); expect(rideState()).not.toBeNull() }
    expect(rideState()).toBe(r)
    expect(Math.abs(along() - a0)).toBeLessThan(0.1)
    expect(hops()).toBe(0)
  })

  it('past the steepest that holds, it slides off: contact ends with one hop', () => {
    // The same floor, 70 degrees each way.
    const TILE: [V3, V3] = [[-4.5, -1, -4.5], [4.5, 0, 4.5]]
    world(start, [boxes('Floor', 'all', [[[-30, -12, -30], [30, -11, 30]]]), [0, 0, 0]], [withAnim(boxes('Tile', 'all', [TILE]), [['swing', 'x', 70, 1, 8, 0]]).shard, [0, -1, -2]])
    walk(true)
    face(0)
    for (let k = 0; k < 10 && !rideState(); k++) rig()
    expect(rideState()?.on).toBe(true)
    let n = 0
    while (rideState() && n++ < 600) rig()
    expect(rideState()).toBeNull()
    expect(hops()).toBe(1)
  })
})

describe('a sliding platform', () => {
  it('carries the walker standing on it, publishing nothing, and a step off ends contact with one hop', () => {
    world(start, [boxes('Floor', 'all', [[[-30, -12, -30], [30, -11, 30]]]), [0, 0, 0]], [withAnim(boxes('Platform', 'all', [PLATFORM]), [['slide', 'x', 480, 1, 6, 0]]).shard, [0, -1, 0]])
    walk(true)
    face(0)
    for (let k = 0; k < 10 && !rideState(); k++) rig()
    expect(rideState()?.on).toBe(true)
    for (let k = 0; k < 150; k++) { rig(); expect(rideState()?.on).toBe(true); expect(Math.abs(body()[1])).toBeLessThan(0.02) }
    expect(hops()).toBe(0)
    walkToward([1, 0, 0])
    for (let k = 0; k < 200 && rideState(); k++) rig()
    holdEnd('pad:forward')
    expect(rideState()).toBeNull()
    expect(hops()).toBe(1)
  })
})
