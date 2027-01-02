/**
 * hornetWellSpeed.test.ts - the Cyber Hornet round a gravity well's core at every throttle stage (owner, 2027-01-01, on
 * the preview: "Once I get above stage 1 throttle, the hornet starts going under the surface until it's in the center
 * of the well spinning. Faster = closer to center", and "no matter how much I turn left or right I am unable to leave
 * that axis"). Built on hornetWell.test.ts:
 *
 * - 10 s at each stage (32, 64, 96, 128 g/s) on an 8-core and a 32-core well, at 60 and 30 frames a second and an
 *   uneven run of frames: the point rides the core's surface within a hair, the speed is the stage's;
 * - a held turn (coordinator for the owner, 2027-01-01: option A): full lock as tight as the core at every stage, so it
 *   carries the bike from the great circle it rode over that circle's pole; half lock between (53 degrees); straight,
 *   on the great circle; D held the same, the keys wound up as fast as the lap asks;
 * - the bike as drawn (at the rig's follow point) stays on the surface too: the follow, which eased a frame's move of 3
 *   cells or more as a jump, follows a ground vehicle on a well exactly (groundWellFollows); eased, the drawn bike
 *   lapping a small core fast was followed round a smaller circle inside it, down toward the centre.
 *
 * hornetWell.test.ts - the Cyber Hornet ridden round a gravity well's core with the real walk (owner, 2027-01-01:
 * "driving the hornet on a well kinda works but when you leave the y+ orientation, the bike starts to sink into the well
 * because it doesn't really know how to orient itself on the surface"; store/groundWell.ts).
 *
 * Laps over the side and the underside and back to the top, at the first throttle stage and at the top speed, on a
 * small core and a large one, setting off several ways. The look is carried round with the up as the camera's turn
 * carries it in the app (scene/wellRoll.ts: each frame the shortest arc from the last up to the new). All the way round:
 * - its point rides the core's surface, within a hair of it;
 * - its up is the surface's normal there (not eased behind it at speed);
 * - the up every part of the ride reads (groundWellUp, in cyberspace and render axes) is that same normal;
 * - the look, level along the surface, reads as level (shipFlight.pitch): against the world's up it read as the
 *   latitude, and the bike drawn from the saddle was swung up into the eye;
 * - JUMP leaves along the normal where it stands, and it comes down on the core again.
 * Off a well, none of it is read (groundWellUp is null on a floor).
 */
import '../../test/steadySpawn'
import { provedFor } from '../fixtures/provedHop'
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
vi.mock('../../lib/relay', async (orig) => {
  const mod = await orig<typeof import('../../lib/relay')>()
  const { offlineRelay } = await import('../../test/offlineRelay')
  return { ...mod, ...offlineRelay, publishMany: vi.fn(async () => ({ ok: true })), query: vi.fn(async () => []), queryAny: vi.fn(async () => []) }
})
vi.mock('../../lib/blueprint/devGrant', async (orig) => ({ ...(await orig<typeof import('../../lib/blueprint/devGrant')>()), previewHost: () => true }))

import { Quaternion, Vector3 } from 'three'
import { useCyberspace } from '../useCyberspace'
import { useWalk, tickFall } from '../useWalk'
import { useShards } from '../useShards'
import { useWorkshop } from '../useWorkshop'
import { useTerrain } from '../useTerrain'
import { useToast } from '../useToast'
import { clearWalls, wallsBuilt } from '../walkWalls'
import { fluidState, resetFluid, tickFluid } from '../walkFluid'
import { useFluidWalk } from '../fluidSwitch'
import { walkFacing } from '../../lib/walkEye'
import { clearWalkLook, takeWalkLookRad } from '../../lib/walkLook'
import { ignite } from '../../lib/ships/ignition'
import { useCalibration } from '../../lib/calibration'
import { resetWalkClock } from '../../lib/stallDt'
import { canonicalQuaternion, type Position, type ViewAxes } from '../../lib/space'
import { walkKeyDown, walkKeyUp, walkKeysReleased } from '../../hooks/useKeyboard'
import { emptyInventory, withShip } from '../../lib/terrain/terrainDb'
import { HORNET } from '../../lib/ships/shipDef'
import { shipFlight } from '../../lib/ships/flight'
import { enterShip, exitShip, pushSide, setThrottle, tickShip, useShip } from '../useShip'
import { resetDownPresses } from '../downGravity'
import { resetWellHold, wellField, wellHold, wellWalker } from '../wellHold'
import { coreRadiusOf, sameRoom } from '../../lib/gravityWell/wellRules'
import { groundOnWell, groundWellFollows, WELL_FOLLOW_CELLS } from '../groundWell'
import { followTau } from '../../lib/cameraFollow'

/** The app's own view in these tests: render axes are cyberspace's. */
const AXES: ViewAxes = { right: { axis: 'x', dir: 1 }, up: { axis: 'y', dir: 1 }, out: { axis: 'z', dir: 1 } }
const worldItemsOriginal = useShards.getState().worldItems

type V3 = [number, number, number]
const DEG = Math.PI / 180

function done(req: (typeof posted)[number]) {
  return { type: 'done' as const, id: req.id, mode: req.mode as 'hop' | 'sidestep', elapsedMs: 5, ...provedFor(req), terrainK: 3, lca: { x: 1, y: 0, z: 0 }, totalOps: 4 }
}
let landed = 0
async function land(): Promise<void> {
  while (posted.length > landed) await useCyberspace.getState().applyProofMessage(done(posted[landed++]))
}

let clock = 1_000_000

/**
 * The look carried with the up (scene/wellRoll.ts wellTurn): the rig's camera is turned each frame by the shortest arc
 * from the last up to the new, and the walk's facing is read off it.
 */
const lastUp = new Vector3(0, 1, 0)
const arc = new Quaternion()
const fwd = new Vector3(), right = new Vector3(), upNow = new Vector3()
function carryLook(): void {
  const u = wellWalker.up
  upNow.set(u[0], u[1], u[2]).normalize()
  arc.setFromUnitVectors(lastUp, upNow)
  fwd.set(walkFacing.forward.x, walkFacing.forward.y, walkFacing.forward.z).applyQuaternion(arc)
  right.set(walkFacing.right.x, walkFacing.right.y, walkFacing.right.z).applyQuaternion(arc)
  // The steering's turn (A and D: lib/walkLook.ts walkSteerBy), taken as the rig takes it: about the up, right positive.
  const [yaw] = takeWalkLookRad(16)
  if (yaw !== 0) { arc.setFromAxisAngle(upNow, -yaw); fwd.applyQuaternion(arc); right.applyQuaternion(arc) }
  walkFacing.forward = { x: fwd.x, y: fwd.y, z: fwd.z }
  walkFacing.right = { x: right.x, y: right.y, z: right.z }
  lastUp.copy(upNow)
}

function frame(ms = 16): void {
  clock += ms
  vi.advanceTimersByTime(ms)
  tickFluid(clock)
  tickFall(clock)
  // As the rig does after the walk's frame: the camera turned to the new up, the facing read off it; then the ship's frame.
  carryLook()
  tickShip(clock)
}

const key = (code: string) => ({ code, ctrlKey: false, shiftKey: false, altKey: false, metaKey: false, preventDefault: () => {} })

let start: Position

/** Facing `deg` degrees right of -Z, level. */
function face(deg: number): void {
  const r = deg * DEG
  walkFacing.forward = { x: Math.sin(r), y: 0, z: -Math.cos(r) }
  walkFacing.right = { x: Math.cos(r), y: 0, z: Math.sin(r) }
  walkFacing.valid = true
}

/** A well of `cores` whose core's top is one gibson under the start; GRAVITY on, stood on it, then the Hornet. */
async function onWell(cores: number): Promise<Position> {
  const mid: Position = { x: start.x, y: start.y - BigInt(coreRadiusOf(cores) + 1), z: start.z }
  expect(sameRoom(mid, start)).toBe(true)
  const inv = withShip({ ...emptyInventory(), counts: { 5: 4 }, hotbar: [0, 5, 0, 0, 0, 0, 0, 0, 0] }, HORNET, 'granted')
  useTerrain.setState({ active: true, sheet: false, inventory: { ...inv, slot: 0 } })
  useShards.setState({ worldItems: () => [] })
  wellField.set([{ key: 'w', at: mid, plane: useCyberspace.getState().plane as 0 | 1, cores, strength: 1 }], clock, true)
  useWalk.getState().setGravity(true)
  useWalk.getState().enter()
  useCyberspace.setState({ screenAxes: AXES })
  frame(16)
  await wallsBuilt()
  for (let n = 0; n < 60; n++) { frame(16); await land() }
  expect(wellHold.active).toBe(true)
  expect(wellWalker.onCore).toBe(true)
  expect(enterShip(HORNET)).toBe(true)
  ignite(HORNET.ignition, performance.now() - 10_000)
  return mid
}

/** The walker's point from the well's centre, gibsons. */
function from(mid: Position): V3 {
  const c = useCyberspace.getState().cursor, f = fluidState().frac
  return [Number(c.x - mid.x) + f.x, Number(c.y - mid.y) + f.y, Number(c.z - mid.z) + f.z]
}
const dot = (a: ArrayLike<number>, b: ArrayLike<number>): number => a[0] * b[0] + a[1] * b[1] + a[2] * b[2]
const unit = (v: V3): V3 => { const l = Math.hypot(...v); return [v[0] / l, v[1] / l, v[2] / l] }
const angle = (a: ArrayLike<number>, b: ArrayLike<number>): number => Math.acos(Math.max(-1, Math.min(1, dot(a, b)))) / DEG

beforeEach(async () => {
  posted.length = 0
  landed = 0
  vi.spyOn(performance, 'now').mockImplementation(() => clock)
  walkKeysReleased()
  exitShip()
  useWalk.getState().exit()
  useWalk.getState().setGravity(false)
  useWalk.getState().setHardGravity(false)
  useFluidWalk.setState({ on: true, paused: false, resumedAt: 0 })
  useShards.setState({ worldItems: worldItemsOriginal })
  useWorkshop.setState({ open: false })
  useTerrain.setState({ active: false, inventory: emptyInventory() })
  useToast.setState({ toast: null })
  clearWalls()
  useCyberspace.setState({ cloudPrefs: { ...useCyberspace.getState().cloudPrefs, mode: 'off' }, scaleExp: 0, view: canonicalQuaternion() })
  await useCyberspace.getState().respawn()
  useCyberspace.getState().cancel()
  useCalibration.setState({ cantorMsByHeight: undefined })
  start = { ...useCyberspace.getState().position }
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval'] })
  resetFluid()
  resetWalkClock()
  resetDownPresses()
  clearWalkLook()
  resetWellHold()
  lastUp.set(0, 1, 0)
  face(0)
})

afterEach(() => {
  resetWalkClock()
  walkKeysReleased()
  exitShip()
  useWalk.getState().exit()
  useTerrain.setState({ active: false, inventory: emptyInventory() })
  useFluidWalk.setState({ on: false })
  walkFacing.valid = false
  resetFluid()
  wellField.clear()
  resetWellHold()
  vi.useRealTimers()
  vi.restoreAllMocks()
})

const DTS: Record<string, number[]> = { '60 fps': [16.7], '30 fps': [33.3], uneven: [8, 41, 16, 63, 25, 12, 33] }

describe('every stage, 10 s, three frame rates', () => {
  for (const cores of [8, 32]) for (const stage of [1, 2, 3, 4]) for (const [label, dts] of Object.entries(DTS)) {
    it(`${cores} cores, ${HORNET.steps[stage]} g/s, ${label}: on the surface all the way, at the stage's speed`, async () => {
      const mid = await onWell(cores)
      const rc = coreRadiusOf(cores)
      setThrottle(stage)
      let t = 0, k = 0, worst = 0, worstUp = 0
      while (t < 10_000) {
        const dt = dts[k++ % dts.length]
        frame(dt); t += dt
        await land()
        expect(useShip.getState().seated).toBe(HORNET)
        expect(wellWalker.onCore).toBe(true)
        const p = from(mid)
        worst = Math.max(worst, Math.abs(Math.hypot(...p) - rc))
        worstUp = Math.max(worstUp, angle(wellWalker.up, unit(p)))
      }
      expect(worst).toBeLessThan(0.02)
      expect(worstUp).toBeLessThan(0.5)
      expect(shipFlight.speed).toBeGreaterThan(HORNET.steps[stage] * 0.97)
    }, 120_000)
  }
})

/**
 * Up to the stage's speed on the great circle it rides, then a turn held for as long as a circle as tight as the core
 * takes to come round (`push` -1 to 1, the throttle's side push, as the stick and thumb give it; `keys`: D held
 * instead): the furthest it gets from that great circle, degrees (90: its pole), and the most it is off the surface.
 */
async function furthest(cores: number, stage: number, push: number, keys = false): Promise<{ off: number; height: number }> {
  const mid = await onWell(cores)
  const R = coreRadiusOf(cores)
  setThrottle(stage)
  for (let t = 0; t < 4000; t += 16.7) { frame(16.7); await land() }
  const a = unit(from(mid)); frame(16.7); await land(); const b = unit(from(mid))
  const N = unit([a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]])
  if (keys) walkKeyDown(key('KeyD')); else pushSide(push)
  let off = 0, height = 0
  const hold = Math.max(1500, ((5 * R) / HORNET.steps[stage]) * 1000)
  for (let t = 0; t < hold; t += 16.7) {
    frame(16.7); await land()
    const p = from(mid)
    off = Math.max(off, (Math.asin(Math.min(1, Math.abs(dot(unit(p), N)))) * 180) / Math.PI)
    height = Math.max(height, Math.abs(Math.hypot(...p) - R))
    expect(wellWalker.onCore).toBe(true)
  }
  if (keys) walkKeyUp('KeyD', false); else pushSide(0)
  return { off, height }
}

describe('a held turn on a well: full lock as tight as the core', () => {
  for (const cores of [8, 32]) for (const stage of [1, 2, 3, 4]) {
    const v = HORNET.steps[stage]
    it(`${cores} cores, ${v} g/s: full lock carries it over the pole of the circle it rode`, async () => {
      const r = await furthest(cores, stage, 1)
      expect(r.off).toBeGreaterThan(80)
      expect(r.height).toBeLessThan(0.02)
    }, 60_000)
    it(`${cores} cores, ${v} g/s: half lock lands between (a circle twice the core's: 53 degrees)`, async () => {
      const r = await furthest(cores, stage, 0.5)
      expect(r.off).toBeGreaterThan(40)
      expect(r.off).toBeLessThan(66)
    }, 60_000)
    it(`${cores} cores, ${v} g/s: straight stays on its great circle`, async () => {
      const r = await furthest(cores, stage, 0)
      expect(r.off).toBeLessThan(2)
    }, 60_000)
  }
  for (const cores of [8, 32]) for (const stage of [1, 2, 3, 4]) it(`${cores} cores, ${HORNET.steps[stage]} g/s: D held, the keys wound up, over the pole too`, async () => {
    expect((await furthest(cores, stage, 0, true)).off).toBeGreaterThan(80)
  }, 60_000)
})

describe('between frames the field and the walker agree', () => {
  /** The field's own centres (private: read here only), as a probe in the page reads them between frames. */
  const field = wellField as unknown as { cx: Float64Array; cy: Float64Array; cz: Float64Array; rc: Float64Array }
  for (const cores of [8, 32]) for (const [label, dts] of Object.entries(DTS)) it(`${cores} cores, 128 g/s, ${label}: the walker's point on its core's surface as the field measures it, every frame`, async () => {
    await onWell(cores)
    setThrottle(4)
    let t = 0, k = 0, worst = 0, worstUp = 0
    while (t < 4000) {
      const dt = dts[k++ % dts.length]
      frame(dt); t += dt
      await land()
      const i = wellWalker.core
      const p = wellWalker.p
      const d: V3 = [p[0] - field.cx[i], p[1] - field.cy[i], p[2] - field.cz[i]]
      worst = Math.max(worst, Math.abs(Math.hypot(...d) - field.rc[i]))
      worstUp = Math.max(worstUp, angle(wellWalker.up, unit(d)))
    }
    expect(worst).toBeLessThan(0.02)
    expect(worstUp).toBeLessThan(0.5)
  }, 60_000)
})

describe('the rig follows the ride round a well', () => {
  /**
   * The rig's follow (scene/Scene.tsx) replayed on the walker's points, frame by frame, the avatar drawn at the point
   * followed (lib/walkEye.ts walkEye): the least its distance from the core's centre over 6 s. `exactOnWell` false: the
   * follow as it was before (a gap of 3 cells or more eased, as a jump).
   */
  async function drawnLow(cores: number, stage: number, dts: number[], exactOnWell: boolean): Promise<number> {
    const mid = await onWell(cores)
    setThrottle(stage)
    let sm: V3 | null = null, low = Infinity, t = 0, k = 0
    while (t < 6000) {
      const dt = dts[k++ % dts.length]
      frame(dt); t += dt
      await land()
      const p = from(mid)
      if (!sm) sm = [...p] as V3
      const gap = Math.abs(p[0] - sm[0]) + Math.abs(p[1] - sm[1]) + Math.abs(p[2] - sm[2])
      if (gap < 3 || (exactOnWell && groundWellFollows(gap))) sm = [...p] as V3
      else {
        const e = 1 - Math.exp(-dt / 1000 / followTau(Math.hypot(p[0] - sm[0], p[1] - sm[1], p[2] - sm[2])))
        sm = sm.map((x, i) => x + (p[i] - x) * e) as V3
      }
      if (t > 1000) low = Math.min(low, Math.hypot(...sm))
    }
    return low
  }

  it('before: eased, the bike drawn at 64 g/s and uneven frames sank into an 8-core well', async () => {
    expect(await drawnLow(8, 2, DTS.uneven, false)).toBeLessThan(coreRadiusOf(8) - 1)
  }, 60_000)

  for (const cores of [8, 32]) for (const stage of [1, 2, 3, 4]) for (const [label, dts] of Object.entries(DTS)) {
    it(`${cores} cores, ${HORNET.steps[stage]} g/s, ${label}: the bike drawn on the surface all the way`, async () => {
      expect(await drawnLow(cores, stage, dts, true)).toBeGreaterThan(coreRadiusOf(cores) - 0.02)
    }, 60_000)
  }

  it('on a well up to WELL_FOLLOW_CELLS; off it, never past 3 cells', async () => {
    expect(groundWellFollows(3.7)).toBe(false)
    await onWell(8)
    expect(groundOnWell()).toBe(true)
    expect(groundWellFollows(3.7)).toBe(true)
    expect(groundWellFollows(WELL_FOLLOW_CELLS)).toBe(false)
  })
})
