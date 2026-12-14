/**
 * walkContactMatrix.test.ts - contact with moving objects, swept over a
 * matrix of cases rather than one case at a time (review of #1277: "stop
 * the whack-a-mole"). Every axis is covered, the product sampled:
 *
 * | Axis | Values |
 * |---|---|
 * | object | a platform (sliding, turning, lifting, near still) 0.5, 1, 1.3, 1.6 or 2 high, 1, 3 or 5 wide; a bar at the knees, the waist or the chest, with room under it or reaching the floor; the arm with a ball at its tip |
 * | pace | walk, run |
 * | frame | 16, 33, 50, 80, 120, 250 ms |
 * | approach | 0, 30, 60 degrees off the face's normal |
 * | action | walk into it, cross it and walk off its far side, stand still by it, push into it, walk along its face |
 *
 * And on every case, every frame, the invariants: never inside a moving
 * part; a top the walk can climb (reaching the floor, at most 2 high) is
 * boarded in time; a part with room under it is never passed through;
 * walking off works in time; nothing published while in contact, and no
 * storm of contacts; no fling (a frame's move within what the walk and the
 * object can make). Real frames of the ride, fluid WALK, the fall and the
 * drawn feet, as the rig runs them. Synthetic shards only, nothing
 * published.
 *
 * Sampled: each object meets a rotation of the other axes (three cases a
 * platform, fifteen a bar or the arm), so every value of every axis is met
 * by every kind of object. "Inside" is asked of the body itself, never of
 * the eye easing after it (a ride's lag, fluid WALK's glide across up).
 * Every case starts from the same clock and freshly built walls. KNOWN
 * lists what is open, exactly. MATRIX_LOG=<file> writes a line a case;
 * MATRIX_TRACE=<case name part> with MATRIX_TRACE_FILE=<file> a frame a
 * line.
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

// What useWalk asks of the walls, counted (the cost check: none of it with no moving object near).
const wallCalls = vi.hoisted(() => ({ sweep: 0, items: 0 }))
vi.mock('../walkWalls', async (orig) => {
  const mod = await orig<typeof import('../walkWalls')>()
  return {
    ...mod,
    bodySweep: (...a: Parameters<typeof mod.bodySweep>) => { wallCalls.sweep++; return mod.bodySweep(...a) },
    bodyItems: (...a: Parameters<typeof mod.bodyItems>) => { wallCalls.items++; return mod.bodyItems(...a) },
  }
})

import { newShard, type ShardModel } from 'sno-core/shards'
import { useCyberspace } from '../useCyberspace'
import { rideClock, rideState, tickFall, tickRide, useWalk } from '../useWalk'
import { useShards, type WorldItem } from '../useShards'
import { useWorkshop } from '../useWorkshop'
import { clearWalls, movingEncloses, setWallTime, wallItemsAt } from '../walkWalls'
import { groundFluid, resetFluid, tickFluid } from '../walkFluid'
import { useFluidWalk } from '../fluidSwitch'
import { useCalibration } from '../../lib/calibration'
import { withConstrain, type Constrain } from '../../lib/walkConstrain'
import { withAnim } from '../../lib/anim'
import { takeWalkTurn } from '../../lib/walkLook'
import * as walkEye from '../../lib/walkEye'
import { walkFacing, walkGlide } from '../../lib/walkEye'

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

/** Fluid WALK's smooth position without the eye's glide (lib/walkEye.ts walkFrac); a build without it draws the body at walkGlide. */
const walkFrac: { x: number; y: number; z: number } = (walkEye as unknown as Record<string, { x: number; y: number; z: number } | undefined>).walkFrac ?? walkGlide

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
import { appendFileSync } from 'node:fs'

/** Facing the level way `d` (cyberspace axes), pushing the walk forward, at a run when `run`. */
function push(d: readonly number[], run: boolean): void {
  const l = Math.hypot(d[0], d[2])
  walkFacing.forward = { x: d[0] / l, y: 0, z: d[2] / l }
  walkFacing.right = { x: -d[2] / l, y: 0, z: d[0] / l }
  walkFacing.valid = true
  setRunKey(run)
  holdStart('pad:forward', { fwd: 1, strafe: 0, vert: 0 })
}
/** The rig's frame: the ride, fluid WALK, the fall, the drawn feet. */
function rig(ms: number): void {
  clock += ms
  worldT += ms / 1000
  vi.advanceTimersByTime(ms)
  tickRide(worldT)
  tickFluid(clock)
  tickFall(clock)
  groundFluid(clock)
}
/**
 * The body's middle where it is drawn, from `start`: in contact, the body; else where fluid WALK draws the feet (the cursor and lib/walkEye.ts
 * walkGlide, the drawn feet on the ground under them) and a gibson over them. Without `lag`, the body itself: the eye's easing after a
 * step (a ride's lag, fluid WALK's glide across up) is the camera catching up, never where the body is.
 */
function body(lag = true): V3 {
  const r = rideState()
  // In contact: the body, and (`lag`) the eye's lag after a step (useWalk drawBody), as it is drawn.
  if (r) return [Number(r.start.x - start.x) + r.q[0] + (lag ? r.lag[0] : 0), Number(r.start.y - start.y) + r.q[1] + (lag ? r.lag[1] : 0), Number(r.start.z - start.z) + r.q[2] + (lag ? r.lag[2] : 0)]
  const c = rel(start)
  // Without the lag (the body, not the eye easing after it): fluid WALK's smooth position across up (walkFrac), the drawn feet's height.
  if (!lag) return [c[0] + walkFrac.x, c[1] + walkGlide.y + 1, c[2] + walkFrac.z]
  return [c[0] + walkGlide.x, c[1] + walkGlide.y + 1, c[2] + walkGlide.z]
}
/** How high the middle stands over the feet: the ride's own (a floor up to the knees stands it lower), else a gibson. */
const stand = (): number => rideState()?.stand ?? 1
/** Whether any point of the body from its knees to its head (useWalk bodyPoints) is inside a moving part, where the walls stand now. */
function insideMoving(p: V3): boolean {
  const cs = useCyberspace.getState()
  const items = wallItemsAt(cs.plane, cs.cursor)
  // From the knees, never under the feet (a ride standing low on a top just under its gibson's middle has its feet on that top).
  const knee = Math.min(0, -stand() + 0.3)
  const feet = -stand() + 0.05
  return [knee, knee / 2, 0, 0.475, 0.95].filter((k) => k >= feet).some((k) => movingEncloses(items, start, [p[0], p[1] + k, p[2]]) !== null)
}
const hops = (): number => useWalk.getState().queue.length

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval'] })
})
afterEach(() => {
  holdEnd('pad:forward')
  setRunKey(false)
  vi.useRealTimers()
})

/** The floor under everything: still, its top 1 under the walker, wide enough to walk well past any object. */
const FLOOR: [V3, V3] = [[-60, -2, -60], [60, -1, 60]]

type Kind = 'slider' | 'turntable' | 'lift' | 'still'
type Geom =
  | { kind: 'platform'; motion: Kind; h: number; w: number }
  | { kind: 'bar'; at: 'knee' | 'waist' | 'chest'; gap: boolean }
  | { kind: 'arm' }
type Action = 'into' | 'cross' | 'still' | 'push' | 'along'
interface Case { geom: Geom; run: boolean; ms: number; angle: number; action: Action }

const MOTION: Record<Kind, unknown[][]> = {
  // Half a gibson either way along x every 4 s (always across the way); a whole turn every 12 s; down half a gibson and back every 4 s (its
  // top never over its height, never under the floor); a turn a minute.
  slider: [['slide', 'x', 60, 1, 4, 0]],
  turntable: [['turn', 'y', 1, 12, 0]],
  lift: [['lift', 'y', -60, 10, 1, 4, 0]],
  still: [['turn', 'y', 1, 600, 0]],
}
/** Bars, gibsons from the body's middle: from `lo` to `hi`, or from the floor to `hi` with no room under it. */
const BAR: Record<'knee' | 'waist' | 'chest', [number, number]> = { knee: [-0.7, -0.4], waist: [-0.5, -0.1], chest: [-0.1, 0.5] }

/** The way the walker goes: `angle` degrees right of -Z. */
function way(angle: number): V3 {
  const a = (angle * Math.PI) / 180
  return [Math.sin(a), 0, -Math.cos(a)]
}

/** The object, its origin, how far its near face is along the way, how far its far side is, and what it should do to a walker. */
interface Placed { shard: ShardModel; o: V3; near: number; far: number; climb: boolean; gap: boolean; speed: number; top: number }

function place(c: Case): Placed {
  const d = way(c.angle)
  const g = c.geom
  if (g.kind === 'platform') {
    // Its middle on the walker's way, its near face 1.5 ahead along its normal (-Z); the walker meets it at `angle` off that normal.
    const cz = -(1.5 + g.w / 2)
    const cx = (-cz / -d[2]) * d[0]
    const o: V3 = [Math.round(cx), 0, Math.round(cz)]
    const fx = cx - o[0], fz = cz - o[2]
    const shard = withAnim(boxes('P', 'all', [[[fx - g.w / 2, -1, fz - g.w / 2], [fx + g.w / 2, -1 + g.h, fz + g.w / 2]]]), MOTION[g.motion] as never).shard
    const speed = g.motion === 'slider' ? (2 * Math.PI * 0.5) / 4 : g.motion === 'turntable' ? (2 * Math.PI * g.w) / 12 : g.motion === 'lift' ? (2 * Math.PI * 0.5) / 4 : 0.1
    return { shard, o, near: 1.5 / Math.cos((c.angle * Math.PI) / 180), far: (1.5 + g.w) / Math.cos((c.angle * Math.PI) / 180), climb: g.h <= 2, gap: false, speed, top: -1 + g.h }
  }
  if (g.kind === 'bar') {
    // 12 long across the way, 0.4 thick, its near face 1.5 ahead; turning once a minute about its middle.
    const [lo, hi] = BAR[g.at]
    const shard = withAnim(boxes('Bar', 'all', [[[-6, g.gap ? lo : -1, -0.2], [6, hi, 0.2]]]), [['turn', 'y', 1, 60, 0]]).shard
    const top = hi + 1
    return { shard, o: [0, 0, -2], near: 1.8 / Math.cos((c.angle * Math.PI) / 180), far: 2.2 / Math.cos((c.angle * Math.PI) / 180), climb: !g.gap && top <= 2, gap: g.gap, speed: (2 * Math.PI * 6) / 60, top: hi }
  }
  // The arm: 10 long and 1.6 square from 0.8 out from its post, a ball of radius 1.4 at its tip, once round every 12 s, the post 6 ahead.
  const ARM: [V3, V3] = [[0.8, -0.3, -0.8], [10, 1.3, 0.8]]
  const sh = boxes('Arm', 'all', [ARM])
  const at = (p: V3) => { const t = p.map((v) => Math.round(v * 120)); const q = t.map((v) => Math.floor(v / 120)) as V3; const rr = t.map((v, n) => v - q[n] * 120) as V3; return rr.some((v) => v !== 0) ? { p: q, t: rr, c: [1, 0.6, 0.8] as V3 } : { p: q, c: [1, 0.6, 0.8] as V3 } }
  const b = sh.vertices.length, C: V3 = [11.2, 0.4, 0], R = 1.4
  const pts: V3[] = [[C[0] + R, C[1], C[2]], [C[0] - R, C[1], C[2]], [C[0], C[1] + R, C[2]], [C[0], C[1] - R, C[2]], [C[0], C[1], C[2] + R], [C[0], C[1], C[2] - R]]
  const tri: Array<[number, number, number]> = [[0, 2, 4], [2, 1, 4], [1, 3, 4], [3, 0, 4], [2, 0, 5], [1, 2, 5], [3, 1, 5], [0, 3, 5]]
  const ball = { ...sh, vertices: [...sh.vertices, ...pts.map(at)], faces: [...sh.faces, ...tri.map(([x, y, z]) => [b + x, b + y, b + z] as [number, number, number])] }
  return { shard: withAnim(ball, [['turn', 'y', 1, 12, 0]]).shard, o: [0, 0, -6], near: 0, far: 0, climb: false, gap: false, speed: (2 * Math.PI * 12.6) / 12, top: 1.3 }
}

interface Result { bad: string[]; boarded: number; contacts: number; hops: number; end: V3 }

/** One case, every frame checked: what broke, and how it went. */
function runCase(c: Case, plain = false, base = 0): Result {
  const bad: string[] = []
  const seen = new Set<string>()
  const flag = (kind: string, text: string) => { if (!seen.has(kind)) { seen.add(kind); bad.push(text) } }
  const P = place(c)
  // Every case from the same clock (its objects' motion from the same phase), whether or not a plain walk ran before it.
  clock = 1_000_000
  worldT = T0
  // The walls built for the walk before this one (a plain walk's bare floor) are not this world's.
  clearWalls()
  setWallTime(T0)
  // What fluid WALK drew last (a case before this one) is not this walk's.
  Object.assign(walkGlide, { active: false, exact: false, x: 0, y: 0, z: 0 })
  Object.assign(walkFrac, { x: 0, y: 0, z: 0 })
  if (plain) world(start, [boxes('Floor', 'all', [FLOOR]), [0, 0, 0]])
  else world(start, [boxes('Floor', 'all', [FLOOR]), [0, 0, 0]], [P.shard, P.o])
  walk(true)
  rig(16)
  const d = way(c.angle)
  const pace = c.run ? 12.5 : 9.5
  const dt = c.ms / 1000
  let t = 0
  let boarded = -1
  let contacts = 0
  let was = body()
  let riding = rideState() !== null
  let insideFrames = 0
  let climbs = 0
  let carried = 0
  let firstHops = -1
  let lastHops = -1
  let carriedNow = 0
  let overTop = -Infinity
  let lastY = rel(start)[1]
  const trace = !plain && process.env.MATRIX_TRACE && process.env.MATRIX_TRACE_FILE && name(c).includes(process.env.MATRIX_TRACE) ? process.env.MATRIX_TRACE_FILE : ''
  const frame = () => {
    const h0 = hops()
    const wasRiding = riding
    rig(c.ms)
    t += dt
    const r = rideState()
    const p = body()
    if (r && !riding) { contacts++; if (firstHops < 0) firstHops = hops() }
    const cy = rel(start)[1]
    if (cy !== lastY) { climbs++; lastY = cy }
    // Nothing published while in contact (a long carry's waypoints aside: none here are long).
    if (r && riding && hops() !== h0) flag('hop', `hop while in contact at ${t.toFixed(2)} s`)
    // The carried path's waypoints while standing on it (the ride's hops, published as it ends): the object's own path, as on v2.
    if (r?.on) carriedNow = Math.max(carriedNow, r.hops?.length ?? 0)
    if (!r && riding) { carried += carriedNow; carriedNow = 0; lastHops = hops() }
    riding = r !== null
    // On it: riding it, or (a ride begun and ended inside one long frame, fluid WALK's feet on the top as it crosses) its feet up on its top
    // (a lift's half a gibson lower at the bottom of its travel).
    if ((r?.on || (P.climb && !P.gap && P.near > 0 && p[1] >= Math.max(0.3, P.top + 1 - 0.55))) && boarded < 0) boarded = t
    // Inside, by the body itself (in contact, the eye's ease after a step aside: the body is already where the step put it).
    const inside = insideMoving(body(false))
    if (inside) insideFrames++
    if (trace) appendFileSync(trace, `${t.toFixed(3)} ${r ? (r.on ? 'on' : r.stick ? 'stuck' : 'free') : '-'}${r ? ' stand ' + r.stand.toFixed(2) : ''} ${p.map((v) => v.toFixed(2))} in ${inside} hops ${hops()} cur ${rel(start)} glide ${[walkGlide.x, walkGlide.y, walkGlide.z].map((v) => v.toFixed(2))} frac ${[walkFrac.x, walkFrac.y, walkFrac.z].map((v) => v.toFixed(2))}\n`)
    // No fling: in contact, a frame's level move within what the walk and the object can make in it, and the body's speed within it too.
    if (r && wasRiding) {
      const step = Math.hypot(p[0] - was[0], p[2] - was[2])
      if (step > (pace + P.speed) * dt * 1.5 + 0.3) flag('fling', `fling ${step.toFixed(2)} in a frame at ${t.toFixed(2)} s`)
    }
    if (r && Math.hypot(r.v[0], r.v[2]) > (pace + P.speed) * 1.5) flag('speed', `speed ${Math.hypot(r.v[0], r.v[2]).toFixed(2)} at ${t.toFixed(2)} s`)
    // Never through a part with room under it: never past its far face unless over its top (the walk's stair climbs onto a ledge as onto any,
    // its feet on the top as it crosses).
    if (-p[2] > 1.2 && -p[2] < 2.8) overTop = Math.max(overTop, p[1] - stand())
    // Past it: beyond its far face along its normal (-Z), not along the way (walking along it at a slant goes further along the way).
    if (P.gap && -p[2] > 2.3 && overTop < P.top - 0.05) flag('through', `through the bar at ${t.toFixed(2)} s`)
    was = p
  }
  const run = (s: number) => { const n = Math.max(1, Math.round(s / dt)); for (let k = 0; k < n; k++) frame() }
  const before = hops()
  if (c.action === 'still') {
    // Standing by it: a platform's near face 1.5 off, the arm sweeping by; 6 s.
    run(6)
  } else {
    push(d, c.run)
    if (c.action === 'into') run(3)
    else if (c.action === 'push') run(5)
    else if (c.action === 'cross') run(Math.max(4, (P.far + 6) / pace * 1.5 + 2))
    else {
      // Along its face: up to it, then turned a quarter right.
      run(1.5)
      holdEnd('pad:forward')
      push([-d[2], 0, d[0]], c.run)
      run(3)
    }
    holdEnd('pad:forward')
    run(1)
  }
  if (insideFrames > 0) bad.push(`inside a moving part ${insideFrames} frames`)
  // A climbable top in the way is boarded about when the walk reaches it (v2: a quarter second after), whatever the frame.
  // Only where the walk is over its top for two frames or more: a run in a long frame can cross a narrow top between two frames.
  const width = c.geom.kind === 'platform' ? c.geom.w : 0.4
  if (P.climb && c.action !== 'still' && c.action !== 'along' && c.angle <= 30 && P.near > 0 && width / (pace * dt) >= 2) {
    const reach = P.near / pace + 0.6 + 2 * dt
    if (boarded < 0) bad.push('never boarded')
    else if (boarded > reach + 0.4) bad.push(`boarded late ${boarded.toFixed(2)} s (by ${reach.toFixed(2)})`)
  }
  // Walked off its far side: past it, contact over.
  const end = body()
  if (c.action === 'cross' && P.climb && c.angle <= 30 && width / (pace * dt) >= 2) {
    if (rideState() !== null) bad.push('still in contact after crossing')
    if (end[0] * d[0] + end[2] * d[2] < P.far + 1) bad.push(`never off its far side (ended ${(end[0] * d[0] + end[2] * d[2]).toFixed(2)} along, far side ${P.far.toFixed(2)})`)
  }
  // No storm: few contacts, and no more hops than plain walking (one before, one after) and one per contact.
  // One contact with a platform or a bar met head on (into it, across it, pushing into it); two walking along a face or with the arm, which
  // comes round again.
  const most = c.geom.kind === 'arm' || c.action === 'along' ? 2 : 1
  if (contacts > most) bad.push(`${contacts} contacts`)
  const made = hops() - before
  if (!plain) {
    // No storm. From the first contact to the end of the last: one hop as each contact ends (as many as are allowed), one for each segment of
    // walk between them, the waypoints of a path the object carried the walker along standing on it (as v2's), and one for a step up or
    // down in it. Before contact and after it the walk is plain walking (v2's own, unchanged here): with no contact at all, no more hops
    // than plain walking over the bare floor (`base`), one for each change of height a step makes, and three for a moving object that
    // held the walk as a wall does with no contact (its segments break round it, as v2's: a slider passing across the walk makes 6 for 3).
    if (contacts > 0) {
      const inContact = (lastHops < 0 ? hops() : lastHops) - firstHops
      if (inContact > 2 * most + carried + carriedNow + 1) bad.push(`${inContact} hops in contact for ${contacts} contacts`)
    } else if (made > base + climbs + 3) bad.push(`${made} hops for no contact (plain walking: ${base})`)
  }
  holdEnd('pad:forward')
  setRunKey(false)
  return { bad, boarded, contacts, hops: made, end }
}

/** Plain walking's hops for the walk of `c`, over the bare floor (kept per walk: the object does not change it). */
const plainMemo = new Map<string, number>()
function plainHops(c: Case): number {
  const P = place(c)
  const key = `${c.run} ${c.ms} ${c.angle} ${c.action} ${c.action === 'cross' ? P.far.toFixed(3) : ''}`
  const had = plainMemo.get(key)
  if (had !== undefined) return had
  const r = runCase(c, true)
  plainMemo.set(key, r.hops)
  holdEnd('pad:forward')
  setRunKey(false)
  // Out of WALK (back where the chain has the walker, the start), and fluid WALK starting over from there.
  useWalk.getState().exit()
  resetFluid()
  return r.hops
}

/** The matrix, sampled: every object with a rotation of the other axes, so every value of every axis is met by every kind of object. */
const PACES = [false, true]
const FRAMES = [16, 33, 50, 80, 120, 250]
const ANGLES = [0, 30, 60]
const ACTIONS: Action[] = ['into', 'cross', 'still', 'push', 'along']
const geoms: Geom[] = []
for (const motion of ['slider', 'turntable', 'lift', 'still'] as Kind[]) for (const h of [0.5, 1, 1.3, 1.6, 2]) for (const w of [1, 3, 5]) geoms.push({ kind: 'platform', motion, h, w })
for (const at of ['knee', 'waist', 'chest'] as const) for (const gap of [true, false]) geoms.push({ kind: 'bar', at, gap })
geoms.push({ kind: 'arm' })
const cases: Case[] = []
geoms.forEach((geom, gi) => {
  const per = geom.kind === 'platform' ? 3 : 15
  for (let n = 0; n < per; n++) {
    const i = gi * 7 + n
    cases.push({ geom, run: PACES[i % 2], ms: FRAMES[(gi + n * 5) % 6], angle: ANGLES[(gi + n) % 3], action: ACTIONS[(gi * 2 + n) % 5] })
  }
})
/** And in full where contact has gone wrong before: a wide turning top, at a stair's height and at its most, crossed and pushed into; and the arm. */
const full = (geom: Geom, actions: Action[]): void => {
  for (const run of PACES) for (const ms of FRAMES) for (const angle of ANGLES) for (const action of actions) cases.push({ geom, run, ms, angle, action })
}
for (const h of [1.3, 2]) full({ kind: 'platform', motion: 'turntable', h, w: 5 }, ['cross', 'push'])
full({ kind: 'arm' }, ACTIONS)

const name = (c: Case) => {
  const g = c.geom
  const what = g.kind === 'platform' ? `${g.motion} ${g.h} high ${g.w} wide` : g.kind === 'bar' ? `${g.at} bar ${g.gap ? 'with room under it' : 'to the floor'}` : 'arm with a ball'
  return `${what}: ${c.action}, ${c.run ? 'run' : 'walk'}, ${c.ms} ms frames, ${c.angle} deg`
}

/**
 * Known and open, each exactly as found (anything more fails): a run in 250 ms frames that walks off the far side of a wide turning top at
 * a slant lands with the body one frame inside the top's swinging corner, then is set clear of it the next frame. The ride's last step
 * decides it is off by the gibson it steps to; fluid WALK then puts the body where it is drawn, which the corner has reached.
 */
const KNOWN = new Map<string, string[]>([
  ['turntable 1.3 high 5 wide: cross, run, 250 ms frames, 60 deg', ['inside a moving part 1 frames']],
  ['turntable 2 high 5 wide: push, run, 250 ms frames, 60 deg', ['inside a moving part 1 frames']],
  ['turntable 1.3 high 5 wide: push, run, 250 ms frames, 60 deg', ['inside a moving part 1 frames']],
  ['turntable 2 high 5 wide: cross, run, 250 ms frames, 60 deg', ['inside a moving part 1 frames']],
])

describe('contact with moving objects costs nothing with none near', () => {
  // A city of still blocks: 2 high, a gibson square, every 4 gibsons, the walk's lane between them.
  const city: Array<[V3, V3]> = []
  for (let x = -16; x <= 16; x += 4) for (let z = -150; z <= 16; z += 4) if (x !== 0) city.push([[x - 0.5, -1, z - 0.5], [x + 0.5, 1, z + 0.5]])
  for (const [what, blocks] of [['an empty floor', []], ['a city of still blocks', city]] as Array<[string, Array<[V3, V3]>]>) {
    for (const run of PACES) {
      it(`${run ? 'running' : 'walking'} 600 frames over ${what}: no line test, no wall pick`, () => {
        clock = 1_000_000
        worldT = T0
        clearWalls()
        setWallTime(T0)
        world(start, [boxes('Floor', 'all', [[[-20, -2, -160], [20, -1, 20]], ...blocks]), [0, 0, 0]])
        walk(true)
        rig(16)
        wallCalls.sweep = 0
        wallCalls.items = 0
        push([0, 0, -1], run)
        for (let n = 0; n < 600; n++) rig(16)
        holdEnd('pad:forward')
        setRunKey(false)
        expect(rel(start)[2]).toBeLessThan(-20)
        expect(wallCalls).toEqual({ sweep: 0, items: 0 })
      })
    }
  }
})

describe('contact with moving objects, a sampled matrix', () => {
  // Each case once (the full sets meet some of the sampled ones).
  for (const c of new Map(cases.map((c) => [name(c), c])).values()) {
    it(name(c), () => {
      const base = plainHops(c)
      const r = runCase(c, false, base)
      if (process.env.MATRIX_LOG) appendFileSync(process.env.MATRIX_LOG, `${r.bad.length ? 'FAIL' : 'ok  '} ${name(c)} | ${r.bad.join('; ')} | boarded ${r.boarded.toFixed(2)} contacts ${r.contacts} hops ${r.hops}\n`)
      expect(r.bad.filter((b) => !(KNOWN.get(name(c)) ?? []).includes(b))).toEqual([])
    })
  }
})
