/**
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
import { canonicalQuaternion, renderDirection, type Position, type ViewAxes } from '../../lib/space'
import { walkKeyDown, walkKeyUp, walkKeysReleased } from '../../hooks/useKeyboard'
import { emptyInventory, withShip } from '../../lib/terrain/terrainDb'
import { HORNET } from '../../lib/ships/shipDef'
import { shipFlight } from '../../lib/ships/flight'
import { enterShip, exitShip, setThrottle, tickShip, useShip } from '../useShip'
import { resetDownPresses } from '../downGravity'
import { resetWellHold, wellField, wellHold, wellWalker } from '../wellHold'
import { coreRadiusOf, sameRoom } from '../../lib/gravityWell/wellRules'
import { groundWellUp, groundWellUpRender } from '../groundWell'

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
const dot = (a: readonly number[], b: readonly number[]): number => a[0] * b[0] + a[1] * b[1] + a[2] * b[2]
const unit = (v: V3): V3 => { const l = Math.hypot(...v); return [v[0] / l, v[1] / l, v[2] / l] }
const angle = (a: readonly number[], b: readonly number[]): number => Math.acos(Math.max(-1, Math.min(1, dot(a, b)))) / DEG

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

/** Cores, throttle stage, the way it sets off (degrees right of -Z). */
const LAPS: Array<[number, number, number]> = [[32, 1, 0], [32, 4, 0], [32, 1, 90], [32, 4, 135], [8, 1, 45], [8, 4, 0]]

describe('a lap round a well', () => {
  for (const [cores, stage, heading] of LAPS) {
    it(`${cores} cores, ${HORNET.steps[stage]} g/s, setting off ${heading} degrees: on the surface, up its normal, the look level, all the way round`, async () => {
      const mid = await onWell(cores)
      const rc = coreRadiusOf(cores)
      face(heading)
      setThrottle(stage)
      const bands = new Set<number>()
      let round = 0, last = unit(from(mid)), worstH = 0, worstUp = 0, worstPitch = 0, worstRender = 0, frames = 0
      const rUp = { x: 0, y: 0, z: 0 }
      for (let ms = 0; round < 380 && ms < 60_000; ms += 16) {
        frame(16)
        await land()
        expect(useShip.getState().seated).toBe(HORNET)
        expect(wellHold.active && useWalk.getState().gravity).toBe(true)
        const p = from(mid), n = unit(p)
        // Up to speed: from then on it is measured, a whole lap of it.
        if (shipFlight.speed < HORNET.steps[stage] * 0.9) { last = n; continue }
        round += angle(n, last)
        last = n
        frames++
        expect(wellWalker.onCore).toBe(true)
        worstH = Math.max(worstH, Math.abs(Math.hypot(...p) - rc))
        worstUp = Math.max(worstUp, angle(wellWalker.up, n))
        const up = groundWellUp()
        expect(up).not.toBeNull()
        expect(angle(up!, n)).toBeLessThan(0.5)
        expect(groundWellUpRender(AXES, rUp)).toBe(true)
        const rn = [0, 0, 0]
        for (const [i, a] of (['x', 'y', 'z'] as const).entries()) { const r = renderDirection(AXES, a); for (let j = 0; j < 3; j++) rn[j] += r[j] * n[i] }
        worstRender = Math.max(worstRender, angle([rUp.x, rUp.y, rUp.z], rn))
        worstPitch = Math.max(worstPitch, Math.abs(shipFlight.pitch ?? 0) / DEG)
        bands.add(Math.min(3, Math.floor(angle(n, [0, 1, 0]) / 45)))
      }
      expect(round, 'a whole lap').toBeGreaterThanOrEqual(360)
      expect(frames).toBeGreaterThan(10)
      // Over the top, the side, the underside and back.
      expect([...bands].sort()).toEqual([0, 1, 2, 3])
      expect(worstH, 'ride height off the surface, gibsons').toBeLessThan(0.02)
      expect(worstUp, 'up off the surface normal, degrees').toBeLessThan(0.5)
      expect(worstRender, 'drawn up off the normal, degrees').toBeLessThan(0.5)
      expect(worstPitch, 'the level look read as a pitch, degrees').toBeLessThan(1)
    }, 60_000)
  }
})

describe('steering on a well', () => {
  for (const [round, label] of [[0, 'on its top'], [90, 'on its side'], [150, 'near its underside']] as const) it(`${label}, D held curves the path off its great circle, leaned right, glued to the surface`, async () => {
    const mid = await onWell(32)
    const rc = coreRadiusOf(32)
    setThrottle(1)
    for (let ms = 0; ms < 20_000 && (angle(unit(from(mid)), [0, 1, 0]) < round || shipFlight.speed < 30); ms += 16) { frame(16); await land() }
    const a = unit(from(mid))
    frame(16); await land()
    const b = unit(from(mid))
    const plane = unit([a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]])
    walkKeyDown(key('KeyD'))
    let most = 0, lean = 0, worstH = 0, worstUp = 0
    for (let n = 0; n < 94; n++) {
      frame(16); await land()
      const p = from(mid), u = unit(p)
      most = Math.max(most, Math.asin(Math.min(1, Math.abs(dot(plane, u)))) / DEG)
      lean = Math.max(lean, shipFlight.lean ?? 0)
      worstH = Math.max(worstH, Math.abs(Math.hypot(...p) - rc))
      worstUp = Math.max(worstUp, angle(wellWalker.up, u))
    }
    walkKeyUp('KeyD', false)
    expect(most, 'off the great circle it was on, degrees').toBeGreaterThan(5)
    expect(lean, 'leaned into the turn, radians').toBeGreaterThan(0.05)
    expect(worstH).toBeLessThan(0.02)
    expect(worstUp).toBeLessThan(0.5)
  }, 60_000)
})

describe('JUMP on a well', () => {
  it('on the side, it leaves along the normal where it stands and comes down on the core again', async () => {
    const mid = await onWell(32)
    const rc = coreRadiusOf(32)
    setThrottle(1)
    // On to the side of the core.
    for (let ms = 0; ms < 20_000 && angle(unit(from(mid)), [0, 1, 0]) < 90; ms += 16) { frame(16); await land() }
    setThrottle(0)
    for (let n = 0; n < 90; n++) { frame(16); await land() }
    const n0 = unit(from(mid))
    expect(angle(n0, [0, 1, 0])).toBeGreaterThan(80)
    walkKeyDown(key('Space'))
    frame(16)
    walkKeyUp('Space', false)
    const v = wellWalker.v
    expect(angle(unit([v[0], v[1], v[2]]), n0), 'the leap along the normal').toBeLessThan(5)
    let top = 0
    for (let n = 0; n < 200; n++) { frame(16); await land(); top = Math.max(top, Math.hypot(...from(mid)) - rc) }
    expect(top).toBeGreaterThan(0.5)
    expect(wellWalker.onCore).toBe(true)
    expect(Math.abs(Math.hypot(...from(mid)) - rc)).toBeLessThan(0.02)
    expect(angle(unit(from(mid)), n0), 'it lands about where it left').toBeLessThan(10)
  }, 60_000)
})

describe('off a well', () => {
  it('nothing reads the well: groundWellUp is null, the walk\'s own down stands', async () => {
    const mid = await onWell(8)
    void mid
    expect(groundWellUp()).not.toBeNull()
    wellField.set([], clock, true)
    for (let n = 0; n < 60; n++) { frame(16); await land() }
    expect(wellHold.active).toBe(false)
    expect(groundWellUp()).toBeNull()
    const out = { x: 7, y: 7, z: 7 }
    expect(groundWellUpRender(AXES, out)).toBe(false)
    expect(out).toEqual({ x: 7, y: 7, z: 7 })
  }, 30_000)
})
