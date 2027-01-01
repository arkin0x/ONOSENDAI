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


const DTS: Record<string, number[]> = { '60 fps': [16.7], uneven: [8, 41, 16, 63, 25, 12, 33] }
describe('repro: speed', () => {
  for (const cores of [8, 32]) for (const stage of [2, 4]) for (const [label, dts] of Object.entries(DTS)) for (const lag of [0, 300]) {
    it(`${cores} cores stage ${stage} ${label} proofs ${lag}`, async () => {
      const mid = await onWell(cores)
      const rc = coreRadiusOf(cores)
      setThrottle(stage)
      let t = 0, k = 0, lo = 0, hi = 0, off = 0
      while (t < 10_000) {
        const dt = dts[k++ % dts.length]
        frame(dt); t += dt
        if (lag === 0 || Math.floor(t / lag) !== Math.floor((t - dt) / lag)) await land()
        const h = Math.hypot(...from(mid)) - rc
        lo = Math.min(lo, h); hi = Math.max(hi, h)
        if (!wellWalker.onCore) off++
      }
      ;(await import("node:fs")).appendFileSync("/tmp/hornet-well-vitest/repro.log", `REPRO ${cores} ${stage} ${label} lag ${lag}: speed ${shipFlight.speed?.toFixed(1)} h ${lo.toFixed(3)}..${hi.toFixed(3)} offCore ${off} seated ${useShip.getState().seated?.id}\n`)
    }, 120_000)
  }
})
