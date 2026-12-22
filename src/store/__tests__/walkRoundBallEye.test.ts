/**
 * walkRoundBallEye.test.ts - the WALK camera on the way round a ball a gravity well holds you on (scene/walkEyeRig.ts,
 * scene/wellRoll.ts wellUp): in every frame it is your eye's height over your feet as drawn, along your up. The ground
 * under you is one of six ways and can be nearly a quarter turn off your up; in the air it is the one nearest your up.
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

import { PerspectiveCamera, Quaternion, Vector3 } from 'three'
import { useCyberspace } from '../useCyberspace'
import { tickFall, useWalk, walkDown } from '../useWalk'
import { useShards, type WorldItem } from '../useShards'
import { useWorkshop } from '../useWorkshop'
import { clearWalls, wallsBuilt } from '../walkWalls'
import { fluidState, groundFluid, resetFluid, tickFluid } from '../walkFluid'
import { useFluidWalk } from '../fluidSwitch'
import { walkFacing, walkGlide, walkRise } from '../../lib/walkEye'
import { upOf } from '../../lib/walkDown'
import { WalkEyeRig } from '../../scene/walkEyeRig'
import { rollCamera, unrollCamera, wellTurn, wellUp } from '../../scene/wellRoll'
import { useCalibration } from '../../lib/calibration'
import { resetWalkClock } from '../../lib/stallDt'
import { canonicalQuaternion, type Position, type ViewAxes } from '../../lib/space'
import { wellField, wellHold, wellView, resetWellHold } from '../wellHold'
import { sameRoom } from '../../lib/gravityWell/wellRules'
import { roundBall } from '../fixtures/roundBall'
import { walkKeyDown, walkKeysReleased } from '../../hooks/useKeyboard'

/** Right +X, up +Y, toward the camera +Z: 'away' walks -Z. */
const AXES: ViewAxes = { right: { axis: 'x', dir: 1 }, up: { axis: 'y', dir: 1 }, out: { axis: 'z', dir: 1 } }

const worldItemsOriginal = useShards.getState().worldItems

type V3 = [number, number, number]

function done(req: (typeof posted)[number]) {
  return { type: 'done' as const, id: req.id, mode: req.mode as 'hop' | 'sidestep', elapsedMs: 5, ...provedFor(req), terrainK: 3, lca: { x: 1, y: 0, z: 0 }, totalOps: 4 }
}
/** Land every proof asked for so far. */
let landed = 0
async function land(): Promise<void> {
  while (posted.length > landed) await useCyberspace.getState().applyProofMessage(done(posted[landed++]))
}

let clock = 1_000_000
/** One frame of `ms`: the hold's timers, fluid WALK, then the fall, as the rig runs them. */
function frame(ms = 16): void {
  clock += ms
  vi.advanceTimersByTime(ms)
  tickFluid(clock)
  tickFall(clock)
  groundFluid(clock)
  drawn?.()
}
/** What is measured of each frame, once a lap is under way. */
let drawn: (() => void) | null = null
function frames(ms: number, each = 16): void {
  for (let t = 0; t < ms; t += each) frame(each)
}

/** Shift held, as the browser marks every key event while it is down. */
let shiftHeld = false
const isShift = (code: string): boolean => code === 'ShiftLeft' || code === 'ShiftRight'
const key = (code: string) => ({ code, ctrlKey: false, shiftKey: shiftHeld || isShift(code), altKey: false, metaKey: false, preventDefault: () => {} })
function down(code: string): void { if (isShift(code)) shiftHeld = true; walkKeyDown(key(code)) }

let start: Position

beforeEach(async () => {
  posted.length = 0
  shiftHeld = false
  vi.spyOn(performance, 'now').mockImplementation(() => clock)
  ceiling.hopHeight = 40
  walkKeysReleased()
  useWalk.getState().exit()
  useWalk.getState().setGravity(false)
  useFluidWalk.setState({ on: true, paused: false, resumedAt: 0 })
  useShards.setState({ worldItems: worldItemsOriginal })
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
  landed = 0
})

afterEach(() => {
  resetWalkClock()
  walkKeysReleased()
  useWalk.getState().exit()
  useFluidWalk.setState({ on: false })
  walkFacing.valid = false
  drawn = null
  resetFluid()
  vi.useRealTimers()
  vi.restoreAllMocks()
})

function walk(gravity = false): void {
  useWalk.getState().setGravity(gravity)
  useWalk.getState().enter()
  useCyberspace.setState({ screenAxes: AXES })
  frame(16)
}

afterEach(() => { wellField.clear(); resetWellHold() })

/** Gibsons across, cores, strength, the way you set off, and running or not. The first had one frame with the camera at your feet, in the air off a step. */
const LAPS: Array<[number, number, number, number, boolean]> = [[120, 4, 2, 45, false], [60, 4, 1, 123, true], [120, 8, 2, 7, false]]
/** The icosahedron's eye over its origin. */
const EYE = 0.875

describe('the camera on a lap round a ball', () => {
  for (const [across, cores, strength, heading, run] of LAPS) {
    it(`${across} across, ${cores} cores at ${strength}x, setting off at ${heading} degrees, ${run ? 'running' : 'walking'}: at your eye's height in every frame`, async () => {
      const R = across / 2
      const mid: Position = { x: start.x, y: start.y - BigInt(R + 2), z: start.z }
      expect(sameRoom(mid, start)).toBe(true)
      const plane = useCyberspace.getState().plane as 0 | 1
      const items: WorldItem[] = [{ key: 'ball', type: 'shard', at: mid, plane, height: 84, mine: false, shard: roundBall(R) }]
      useShards.setState({ worldItems: () => items })
      wellField.set([{ key: 'w', at: mid, plane, cores, strength }], clock, true)
      walk(true)
      await wallsBuilt()
      const at = (): V3 => { const c = useCyberspace.getState().cursor, f = fluidState().frac; return [Number(c.x - mid.x) + f.x, Number(c.y - mid.y) + f.y, Number(c.z - mid.z) + f.z] }
      const a = (heading * Math.PI) / 180
      const t: V3 = [Math.sin(a), 0, -Math.cos(a)]
      /** Look on along the lap: the great circle from the top toward `t`, from where the walker is. */
      const look = (): void => {
        const p = at()
        const along = p[0] * t[0] + p[2] * t[2]
        const m = Math.hypot(along, p[1]) || 1
        walkFacing.forward = { x: (t[0] * p[1]) / m, y: -along / m, z: (t[2] * p[1]) / m }
        walkFacing.right = { x: Math.cos(a), y: 0, z: Math.sin(a) }
        walkFacing.valid = true
      }
      const go = async (ms: number): Promise<void> => { for (let n = 0; n < ms; n += 96) { look(); frames(96); await land() } }
      await go(3000)
      expect(wellHold.active).toBe(true)

      const rig = new WalkEyeRig()
      const low: string[] = []
      let n = 0
      drawn = () => {
        const cursor = useCyberspace.getState().cursor
        const feet = new Vector3(Number(cursor.x - mid.x) + walkGlide.x, Number(cursor.y - mid.y) + walkGlide.y, Number(cursor.z - mid.z) + walkGlide.z)
        const cam = new PerspectiveCamera()
        const rise = walkRise.offset < 0 ? { offset: walkRise.offset, axis: walkRise.up.axis, dir: walkRise.up.dir } : undefined
        // Looking slowly round, level, as the rig has it before its turn.
        const spin = n++ * 0.003
        cam.position.copy(feet).add(rig.offset({ shard: null, scaleExp: 0, axes: AXES, plane, cursor, lead: [walkGlide.x, walkGlide.y, walkGlide.z], forward: { x: Math.sin(spin), y: 0, z: -Math.cos(spin) }, up: wellUp() ?? upOf(walkDown()), turn: wellTurn(AXES), walls: true, stand: 2, rise, now: clock }, new Vector3()))
        rollCamera(cam, feet, AXES, new Quaternion(), null)
        const up = new Vector3(0, 1, 0).applyQuaternion(cam.quaternion)
        // A stair's trail (walkRise) lowers it on purpose: what it took, along your up, given back.
        const trail = rise ? -rise.offset * rise.dir * wellView.up[{ x: 0, y: 1, z: 2 }[rise.axis]] : 0
        const high = cam.position.sub(feet).dot(up) + trail
        unrollCamera(cam)
        if (high < EYE - 0.01) low.push(`frame ${n} at ${feet.toArray().map((x) => x.toFixed(2)).join(', ')}: ${high.toFixed(3)}`)
      }
      if (run) down('ShiftLeft')
      down('KeyW')
      let last = at(), round = 0
      for (let ms = 0; round < 360 && ms < 120_000; ms += 96) {
        await go(96)
        const p = at()
        round += (Math.acos(Math.min(1, (p[0] * last[0] + p[1] * last[1] + p[2] * last[2]) / (Math.hypot(...p) * Math.hypot(...last)))) * 180) / Math.PI
        last = p
      }
      expect(round).toBeGreaterThanOrEqual(360)
      expect(n).toBeGreaterThan(800)
      expect(low).toEqual([])
    }, 60_000)
  }
})
