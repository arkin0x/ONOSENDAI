/**
 * walkRoundBall.test.ts - walking all the way round a ball with a gravity well at its middle (DECK-0010 §8.12.7;
 * store/walkFluid.ts pushOff): the walker never stands still with the key held, is never let go, and stands on the
 * underside without drifting. Before 2026-12-22 one lap in five came to a dead stop on a steep side.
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

import { useCyberspace } from '../useCyberspace'
import { tickFall, useWalk } from '../useWalk'
import { useShards, type WorldItem } from '../useShards'
import { useWorkshop } from '../useWorkshop'
import { clearWalls, wallsBuilt } from '../walkWalls'
import { fluidState, resetFluid, tickFluid } from '../walkFluid'
import { useFluidWalk } from '../fluidSwitch'
import { walkFacing, walkGlide } from '../../lib/walkEye'
import { useCalibration } from '../../lib/calibration'
import { resetWalkClock } from '../../lib/stallDt'
import { canonicalQuaternion, type Position, type ViewAxes } from '../../lib/space'
import { wellField, wellHold, wellWalker, resetWellHold } from '../wellHold'
import { sameRoom } from '../../lib/gravityWell/wellRules'
import { roundBall } from '../fixtures/roundBall'
import { walkKeyDown, walkKeyUp, walkKeysReleased } from '../../hooks/useKeyboard'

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
}

/** Shift held, as the browser marks every key event while it is down. */
let shiftHeld = false
const isShift = (code: string): boolean => code === 'ShiftLeft' || code === 'ShiftRight'
const key = (code: string) => ({ code, ctrlKey: false, shiftKey: shiftHeld || isShift(code), altKey: false, metaKey: false, preventDefault: () => {} })
function down(code: string): void { if (isShift(code)) shiftHeld = true; walkKeyDown(key(code)) }
function up(code: string): void { if (isShift(code)) shiftHeld = false; walkKeyUp(code, shiftHeld) }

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

/** Gibsons across, cores, strength, and how high over the ball a stride off a step may take you, gibsons: the small one curves away under a run. */
const BALLS: Array<[number, number, number, number]> = [[60, 4, 1, 10], [120, 8, 1, 4], [120, 4, 2, 4], [120, 8, 2, 2], [200, 16, 1, 3.5], [200, 8, 2, 2.5]]
/** The most the eye moves in a frame past its speed, gibsons: stepping up or down a block, never a jump. */
const EYE_STEP = 0.95
/** The longest it may be without getting on, with the key held, in ms. */
const STILL_MS = 1000

describe('a lap round a ball', () => {
  for (const [across, cores, strength, high] of BALLS) for (const heading of [0, 7, 45, 90, 123]) for (const run of [false, true]) {
    it(`${across} across, ${cores} cores at ${strength}x, setting off at ${heading} degrees, ${run ? 'running' : 'walking'}`, async () => {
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
      const eye = (): V3 => { const c = useCyberspace.getState().cursor; return [Number(c.x - mid.x) + walkGlide.x, Number(c.y - mid.y) + walkGlide.y, Number(c.z - mid.z) + walkGlide.z] }
      let was: V3 | null = null
      const go = async (ms: number): Promise<void> => {
        for (let n = 0; n < ms; n += 96) {
          look()
          for (let k = 0; k < 6; k++) {
            frame(16)
            const e = eye()
            if (was) expect(Math.hypot(e[0] - was[0], e[1] - was[1], e[2] - was[2]) - Math.hypot(...wellWalker.v) * 0.016).toBeLessThan(EYE_STEP)
            was = e
          }
          await land()
        }
      }
      await go(3000)
      expect(wellHold.active).toBe(true)

      if (run) down('ShiftLeft')
      down('KeyW')
      let last = at(), round = 0, still = 0, stood = false
      for (let ms = 0; round < 360 && ms < 120_000; ms += 96) {
        await go(96)
        const p = at(), l = Math.hypot(...p)
        const step = Math.acos(Math.min(1, (p[0] * last[0] + p[1] * last[1] + p[2] * last[2]) / (l * Math.hypot(...last))))
        round += (step * 180) / Math.PI
        last = p
        still = step * R < 0.03 ? still + 96 : 0
        expect(still, `standing still ${round.toFixed(1)} degrees round, at ${p.map((x) => x.toFixed(1)).join(', ')}`).toBeLessThan(STILL_MS)
        expect(wellHold.active && useWalk.getState().gravity).toBe(true)
        // On the ground or a step off it, never inside and never thrown off.
        expect(l - R).toBeGreaterThan(-1.5)
        expect(l - R).toBeLessThan(high)
        if (round >= 180 && !stood) {
          stood = true
          up('KeyW')
          await go(1500)
          const x = at()
          await go(5000)
          expect(at()).toEqual(x)
          down('KeyW')
          last = x
        }
      }
      expect(round).toBeGreaterThanOrEqual(360)
      expect(stood).toBe(true)
    }, 60_000)
  }
})
