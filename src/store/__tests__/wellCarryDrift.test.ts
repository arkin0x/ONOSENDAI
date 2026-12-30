/**
 * wellCarryDrift.test.ts - carried on an orbiting wild well for five minutes, the walker stays on the same spot of it
 * (owner's sandbox, 2026-12-30: a slow drift across the surface while carried; store/walkFluid.ts carryOn). The carry
 * is the centre's own move since the walker was last carried, however the frames and the field's ticks fall: a hitch
 * longer than WILD_GAP_MS, a frame whose walk clock and world clock differ, and another caller ticking the field
 * between frames (useWildWells lookAround, the sandbox's planting) each used to leave a little of the move behind.
 */
import '../../test/steadySpawn'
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
// The walk's limits off: five minutes of carry is hundreds of moves the mocked proofs never confirm, and the limits
// would pause the walk long before (store/walkLimits.ts). The carry is what is measured here, not the limits.
vi.mock('../walkLimits', async (orig) => {
  const mod = await orig<typeof import('../walkLimits')>()
  return { ...mod, walkLimitsOn: () => false, walkSpeedFactor: () => 1 }
})
vi.mock('../../lib/relay', async (orig) => {
  const mod = await orig<typeof import('../../lib/relay')>()
  const { offlineRelay } = await import('../../test/offlineRelay')
  return { ...mod, ...offlineRelay, publishMany: vi.fn(async () => ({ ok: true })), query: vi.fn(async () => []), queryAny: vi.fn(async () => []) }
})

import { useCyberspace } from '../useCyberspace'
import { crossingListenerErrors, tickFall, useWalk } from '../useWalk'
import { useShards } from '../useShards'
import { useWorkshop } from '../useWorkshop'
import { clearWalls } from '../walkWalls'
import { fluidState, resetFluid, tickFluid, wildCarryKey } from '../walkFluid'
import { useFluidWalk } from '../fluidSwitch'
import { walkFacing } from '../../lib/walkEye'
import { useCalibration } from '../../lib/calibration'
import { resetWalkClock } from '../../lib/stallDt'
import { canonicalQuaternion, type Position, type ViewAxes } from '../../lib/space'
import { walkKeyDown, walkKeyUp, walkKeysReleased } from '../../hooks/useKeyboard'
import { wellField, wellHold, wellWalker, resetWellHold } from '../wellHold'
import { setWildClockForTest } from '../wildClock'
import { setWildWellsSwitchForTest } from '../../lib/wildWells/switch'
import { T0_MS, stateAt, type Orbit } from '../../lib/wildWells/wildWells'
import { resetWildWellsForTest, startWildWells, useWildWells } from '../useWildWells'
import { wellChunk } from '../../scene/compassGravity'
import { nowhere, seeHere } from '../../scene/Compass3D'

const AXES: ViewAxes = { right: { axis: 'x', dir: 1 }, up: { axis: 'y', dir: 1 }, out: { axis: 'z', dir: 1 } }
const worldItemsOriginal = useShards.getState().worldItems
type V3 = [number, number, number]

let clock = 1_000_000
/** The wild wells' clock, Unix ms: starts where the test orbit is at its phase, and runs with the frames. */
let world = 0
function frame(ms = 16): void {
  clock += ms
  world += ms
  vi.advanceTimersByTime(ms)
  tickFluid(clock)
  tickFall(clock)
}
function frames(ms: number, each = 16): void {
  for (let t = 0; t < ms; t += each) frame(each)
}

let shiftHeld = false
const key = (code: string) => ({ code, ctrlKey: false, shiftKey: shiftHeld, altKey: false, metaKey: false, preventDefault: () => {} })
function tapJump(): void { walkKeyDown(key('Space')); walkKeyUp('Space', false) }


let start: Position

beforeEach(async () => {
  posted.length = 0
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
  walkFacing.forward = { x: 0, y: 0, z: -1 }
  walkFacing.right = { x: 1, y: 0, z: 0 }
  walkFacing.valid = true
  setWildWellsSwitchForTest(true)
  setWildClockForTest(() => world)
})

afterEach(() => {
  resetWalkClock()
  walkKeysReleased()
  useWalk.getState().exit()
  useFluidWalk.setState({ on: false })
  useShards.setState({ worldItems: worldItemsOriginal })
  walkFacing.valid = false
  resetFluid()
  wellField.clear()
  resetWellHold()
  resetWildWellsForTest()
  setWildWellsSwitchForTest(null)
  setWildClockForTest(null)
  vi.useRealTimers()
  vi.restoreAllMocks()
})

function walk(gravity: boolean): void {
  useWalk.getState().setGravity(gravity)
  useWalk.getState().enter()
  useCyberspace.setState({ screenAxes: AXES })
  frame(16)
}

/** How fast the test well goes, gibsons a second, along +Z. */
const SPEED = 3
/**
 * A wild well of one core (reach 32) whose centre is 6 gibsons above the start at the test's first moment, going +Z at
 * SPEED: a lap so long (a = 4,000) that over the test it runs nearly straight.
 */
function movingWell(height = 6.5, cores = 1): { orbit: Orbit; key: string } {
  const a = 4000
  const P = (2 * Math.PI * a) / SPEED
  const off: V3 = [0.5, height, 0.5]
  const orbit: Orbit = { a, b: a, P, Pp: 1e15, phase: 0, sense: 1, pair: false, C: [off[0] - a, off[1], off[2]], U0: [1, 0, 0], V0: [0, 0, 1] }
  // The first moment: a whole number of laps after time zero, so it stands at its phase, at `off`.
  world = T0_MS + Math.round(P * 1000) * 0 + P * 1000 * 50
  const k = 'wild:test:0'
  wellField.setWild([{ key: k, at: { ...start }, plane: useCyberspace.getState().plane as 0 | 1, cores, strength: 1, instant: true, move: { orbit, member: 0 } }], clock)
  wellField.tick(world)
  return { orbit, key: k }
}

/** The test well's centre now, gibsons from the start's base corner. */
function centre(orbit: Orbit): V3 {
  const p = new Float64Array(6), v = new Float64Array(6)
  stateAt(orbit, world, p, v)
  return [p[0], p[1], p[2]]
}
/** The walker's feet now, gibsons from the start's base corner. */
function feet(): V3 {
  const c = useCyberspace.getState().cursor
  const f = fluidState().frac
  return [Number(c.x - start.x) + 0.5 + f.x, Number(c.y - start.y) + 0.5 + f.y, Number(c.z - start.z) + 0.5 + f.z]
}
const minus = (a: V3, b: V3): V3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]]
const len = (a: V3): number => Math.hypot(a[0], a[1], a[2])


function orbitingWell(a: number, speed: number): { orbit: Orbit; key: string } {
  const P = (2 * Math.PI * a) / speed
  const off: V3 = [0.5, 6.5, 0.5]
  const orbit: Orbit = { a, b: a, P, Pp: 1e15, phase: 0, sense: 1, pair: false, C: [off[0] - a, off[1], off[2]], U0: [1, 0, 0], V0: [0, 0, 1] }
  world = T0_MS + P * 1000 * 50
  const k = 'wild:test:0'
  wellField.setWild([{ key: k, at: { ...start }, plane: useCyberspace.getState().plane as 0 | 1, cores: 1, strength: 1, instant: true, move: { orbit, member: 0 } }], clock)
  wellField.tick(world)
  return { orbit, key: k }
}

/** Five simulated minutes on an orbiting well (a lap of 6 1/4 minutes), frame by frame as `step` lays them; the drift, gibsons. */
function carry(step: (n: number) => void): { drift: number; went: number } {
  const { orbit, key: k } = orbitingWell(60, 1)
  walk(true)
  frames(3000)
  expect(wellWalker.onCore).toBe(true)
  expect(wildCarryKey()).toBe(k)
  const was = minus(feet(), centre(orbit))
  const c0 = centre(orbit)
  let worst = 0
  for (let n = 0; world - (T0_MS + ((2 * Math.PI * 60) / 1) * 1000 * 50) < 303_000; n++) {
    step(n)
    if (n % 500 === 0) worst = Math.max(worst, len(minus(minus(feet(), centre(orbit)), was)))
  }
  expect(wellHold.active).toBe(true)
  expect(wellWalker.onCore).toBe(true)
  worst = Math.max(worst, len(minus(minus(feet(), centre(orbit)), was)))
  return { drift: worst, went: len(minus(centre(orbit), c0)) }
}

describe('carried on an orbiting wild well for five minutes (owner\'s sandbox, 2026-12-30)', () => {
  it('smooth frames: the same spot of it to a hundredth of a gibson all the way', () => {
    const { drift, went } = carry(() => frame(16))
    expect(went).toBeGreaterThan(60)
    expect(drift).toBeLessThan(0.01)
  })

  it('hitches, a walk clock off the world clock, and the field ticked between frames by someone else: still to a hundredth', () => {
    const { drift, went } = carry((n) => {
      if (n % 40 === 39) {
        // A hitch: 150 ms of walk, the world clock 165 ms on (the frame's stamp and the world clock read apart).
        clock += 150; world += 165
        vi.advanceTimersByTime(150)
        tickFluid(clock); tickFall(clock)
      } else if (n % 97 === 50) {
        // Another caller ticks the field between frames (a region's lookup, the sandbox's planting), a few ms ahead.
        world += 7
        wellField.tick(world)
        frame(16)
      } else frame(16)
    })
    expect(went).toBeGreaterThan(60)
    expect(drift).toBeLessThan(0.01)
  })
})
