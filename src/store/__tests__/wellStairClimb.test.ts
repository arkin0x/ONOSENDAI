/**
 * wellStairClimb.test.ts - a stair of blocks on a gravity well's curved surface (`?wellbuild=1`; owner, 2027-01-01:
 * "Walking up a one-block stair of blocks on a well should feel like anywhere else in cyberspace: a smooth step-up.
 * Instead the camera clips into the block face, then the walker is thrown up, looking at the sky").
 *
 * The walk is the real one (fluid WALK's frame: tickFluid, tickFall, groundFluid) held by the sandbox well, with its
 * builds' sweep (lib/wellGrid/collide.ts), and the camera is placed as the rig places it (scene/walkEyeRig.ts, the
 * stair's trail included, lib/walkEye.ts walkRise.well), turned to the walker's up as scene/wellRoll.ts turns the
 * picture. Three eyes: the icosahedron's, a Ship's and an operative's (the owner's avatar's numbers).
 *
 * - up 5 steps and back down, at 60 and 30 frames a second: every step is climbed (it used to stop at the second);
 * - the feet never drop for a frame on the way up, and never fly off (no speed out from the core);
 * - the camera never drops on the way up, never takes a whole step in one frame (it trails the feet over
 *   GLIDE_TAU_S, as a world stair's), never comes down to the feet, and never nearer a block than the near plane's room.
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
import { fluidState, groundFluid, resetFluid, tickFluid } from '../walkFluid'
import { useFluidWalk } from '../fluidSwitch'
import { walkFacing, walkGlide, walkRise } from '../../lib/walkEye'
import { useCalibration } from '../../lib/calibration'
import { resetWalkClock } from '../../lib/stallDt'
import { canonicalQuaternion, type Position, type ViewAxes } from '../../lib/space'
import { walkKeyDown, walkKeyUp, walkKeysReleased } from '../../hooks/useKeyboard'
import { wellField, wellHold, wellView, wellWalker, resetWellHold } from '../wellHold'
import { setWellBuildForTest } from '../../lib/wellGrid/switch'
import { appliedOf, buildsOf, placedFor, placedWell, resetWellBuildForTest, useWellBuilds, wellBuildsHook, wellBuildsOpen, type SandboxWell } from '../wellBuilds'
import { EYE_ROOM, WalkEyeRig } from '../../scene/walkEyeRig'
import { CAMERA_NEAR } from '../../scene/camera'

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

/** Three eyes, as walkStairsEye.test.ts: only the eye and the height are taken; the shapes are stand-ins. */
function column(name: string, top: number, eye?: V3): ShardModel {
  const t = Math.round(top * 120)
  return { ...newShard(name), vertices: [{ p: [0, 0, 0], c: [1, 1, 1] }, { p: [0, Math.floor(t / 120), 0], t: [0, t % 120, 0], c: [1, 1, 1] }, { p: [0, 0, 1], c: [1, 1, 1] }], faces: [[0, 1, 2]], ...(eye ? { extra: { eye } } : {}) }
}
const EYES: Array<[string, ShardModel | null, number]> = [
  ['the icosahedron', null, 0.875],
  ['a Ship', column('Ship', 1.4, [0, 159, 0]), 159 / 120],
  ['an operative', column('Operative', 3, [4, 336, -32]), 336 / 120],
]

let start: Position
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
  vi.useRealTimers()
  vi.restoreAllMocks()
})

/**
 * The sandbox well planted under the walker, and a stair of blocks on its +y face: 5 steps up along +x (cells i 34 to
 * 38, step n layers 0 to n), the top step running on to i 50, 24 cells wide. The walker stands on the core at i 32.
 */
function stairWell(): SandboxWell {
  const plane = useCyberspace.getState().plane
  centre = placedFor(start, plane, null)
  const well = placedWell(centre, plane)
  useWellBuilds.setState({ wells: [well] })
  wellField.setSandbox(appliedOf([well]), clock)
  wellHold.builds = wellBuildsHook
  const blocks = buildsOf(well.id).blocks
  for (let i = 34; i <= 50; i++) for (let j = 20; j < 44; j++) for (let k = 0; k <= Math.min(i - 34, 4); k++) blocks.set(`2:${i}:${j}:${k}`, 1)
  return well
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
const dot = (a: V3, b: V3): number => a[0] * b[0] + a[1] * b[1] + a[2] * b[2]

/** How near the camera may come to a block: the near plane's room, less a hair for the rig's key (a sixteenth of it). */
const ROOM_KEPT = EYE_ROOM * (1 - 1 / 8)

describe('a 5-step stair of blocks on a well, up and down (owner, 2027-01-01)', () => {
  for (const ms of [16, 33]) {
    for (const [who, shard, eyeUp] of EYES) {
      it(`${who}, a frame every ${ms} ms: every step climbed smoothly, the camera trailing and never in a block`, () => {
        const well = stairWell()
        const g = well.grid
        useWalk.getState().setGravity(true)
        useWalk.getState().enter()
        useCyberspace.setState({ screenAxes: AXES })
        for (let t = 0; t < 60; t++) frame(16)
        expect(wellHold.active).toBe(true)
        expect(wellWalker.onCore).toBe(true)
        walkFacing.forward = { x: 1, y: 0, z: 0 }
        walkFacing.right = { x: 0, y: 0, z: 1 }
        walkFacing.valid = true
        const rig = new WalkEyeRig()
        /** Layers over the core, of the drawn feet. */
        const layer = (): number => (len(drawn()) - g.r) / g.h
        let lastFeet = len(drawn())
        let lastCam: number | null = null
        let worstFeetDrop = 0, worstCamDrop = 0, worstCamRise = 0, worstOut = 0
        let worstRoom = Infinity, worstHeight = Infinity, highestEye = -Infinity
        let steps = 0, lastLayer = 0
        const check = (climbing: boolean): void => {
          const p = drawn()
          const c = camera(rig, shard)
          const u: V3 = [p[0] / len(p), p[1] / len(p), p[2] / len(p)]
          const cam = len(c)
          worstRoom = Math.min(worstRoom, clearance(c, 1))
          const over = dot([c[0] - p[0], c[1] - p[1], c[2] - p[2]], u)
          worstHeight = Math.min(worstHeight, over)
          highestEye = Math.max(highestEye, over)
          const v = fluidState().v
          worstOut = Math.max(worstOut, dot([v.x, v.y, v.z], u))
          if (climbing) {
            worstFeetDrop = Math.max(worstFeetDrop, lastFeet - len(p))
            if (lastCam !== null) { worstCamDrop = Math.max(worstCamDrop, lastCam - cam); worstCamRise = Math.max(worstCamRise, cam - lastCam) }
            const l = Math.round(layer())
            if (l > lastLayer) { steps++; lastLayer = l }
          }
          lastFeet = len(p)
          lastCam = cam
        }
        // Up, onto the top step's far part (x 10 is cell i 45 on the 32 core's +y face).
        walkKeyDown(key('KeyW'))
        for (let t = 0; t < 4000 / ms && drawn()[0] < 10; t++) { frame(ms); check(true) }
        walkKeyUp('KeyW')
        for (let t = 0; t < 30; t++) { frame(ms); check(true) }
        expect(layer()).toBeCloseTo(5, 3)
        expect(steps).toBe(5)
        // And down again to the core.
        walkKeyDown(key('KeyS'))
        for (let t = 0; t < 4000 / ms && drawn()[0] > 0; t++) { frame(ms); check(false) }
        walkKeyUp('KeyS')
        for (let t = 0; t < 60; t++) { frame(ms); check(false) }
        expect(layer()).toBeCloseTo(0, 3)
        expect(wellWalker.onCore).toBe(true)
        // The feet on the way up: never a frame lower than the one before, and never thrown out from the core.
        expect(worstFeetDrop).toBeLessThan(1e-6)
        expect(worstOut).toBeLessThan(0.5)
        // The camera on the way up: never a drop, and never the whole of a step in one frame: what the feet rose faster
        // than RISE_FOLLOW_SPEED it trails (20 gibsons a second: a third of a gibson at 60 frames a second, two thirds at 30).
        expect(worstCamDrop).toBeLessThan(0.02)
        expect(worstCamRise).toBeLessThan((ms === 16 ? 0.6 : 0.95) * g.h)
        // Never down at the feet, and never over the eye by more than the near plane's room, which is as far as the eye
        // is moved off a step's nosing under it (measured along the feet's own up; the picture turns to the walker's
        // up, which eases after it).
        expect(worstHeight).toBeGreaterThan(EYE_ROOM - 1e-6)
        expect(highestEye).toBeLessThan(eyeUp + EYE_ROOM)
        // Never nearer a block than the near plane's room, so the near plane (and its corners) never cut one.
        expect(worstRoom).toBeGreaterThan(ROOM_KEPT)
        expect(ROOM_KEPT).toBeGreaterThan(CAMERA_NEAR * 2)
      })
    }
  }
})
