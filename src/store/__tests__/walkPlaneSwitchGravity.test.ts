/**
 * walkPlaneSwitchGravity.test.ts - a plane switch in WALK under gravity and
 * against walls (owner, 2026-11-29, ruling B: a switch is only for looking;
 * the next action lands in the plane on screen).
 *
 * - A jump in the air holds the switch, as a proof does: P at the top of a
 *   jump used to leave the landing in one plane and the scene in the other
 *   (the review of #997). The jump comes down where it left, in the plane it
 *   was planned in, and the plane on screen is that one.
 * - WALK walks by the plane on screen, since the next step lands there: a
 *   wall that is only in the other plane stops a step once you have switched
 *   to it, and is nothing to a step before.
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
  ;(globalThis as { window?: unknown }).window ??= globalThis
})

const posted: unknown[] = []
vi.mock('../../lib/workers', () => ({
  postProof: vi.fn((req: unknown) => { posted.push(req) }),
  cancelProof: vi.fn(),
  setProofHandler: vi.fn(),
}))
vi.mock('../../lib/calibration', async (orig) => {
  const mod = await orig<typeof import('../../lib/calibration')>()
  return { ...mod, recommendedHopHeight: () => 40 }
})
vi.mock('../../lib/relay', async (orig) => {
  const mod = await orig<typeof import('../../lib/relay')>()
  const { offlineRelay } = await import('../../test/offlineRelay')
  return { ...mod, ...offlineRelay, publishMany: vi.fn(async () => ({ ok: true })), query: vi.fn(async () => []), queryAny: vi.fn(async () => []) }
})

import { newShard, type ShardModel } from 'sno-core/shards'
import { useCyberspace } from '../useCyberspace'
import { fallState, tickFall, useWalk } from '../useWalk'
import { useShards, type WorldItem } from '../useShards'
import { useWorkshop } from '../useWorkshop'
import { clearWalls } from '../walkWalls'
import { resetFluid, tickFluid } from '../walkFluid'
import { useFluidWalk } from '../fluidSwitch'
import { useCalibration } from '../../lib/calibration'
import { withConstrain } from '../../lib/walkConstrain'
import { canonicalQuaternion, type Position } from '../../lib/space'
import { walkKeyDown, walkKeyUp, walkKeysReleased } from '../../hooks/useKeyboard'
import { inWalkerFrame } from './walkerFrame'

type V3 = [number, number, number]
const cs = () => useCyberspace.getState()
const worldItemsOriginal = useShards.getState().worldItems
let start: Position

/** Closed boxes from `lo` to `hi`, in gibsons from the shard's origin, written in the walker's frame (walkerFrame.ts). */
function boxes(name: string, list: Array<[V3, V3]>): ShardModel {
  const vertices: ShardModel['vertices'] = []
  const faces: Array<[number, number, number]> = []
  for (const [lo, hi] of list) {
    const base = vertices.length
    for (const x of [lo[0], hi[0]]) for (const y of [lo[1], hi[1]]) for (const z of [lo[2], hi[2]]) vertices.push({ p: [x, y, z], c: [1, 1, 1] })
    for (const [a, b, c, d] of [[0, 1, 3, 2], [4, 6, 7, 5], [0, 4, 5, 1], [2, 3, 7, 6], [0, 2, 6, 4], [1, 5, 7, 3]]) {
      faces.push([base + a, base + b, base + c], [base + a, base + c, base + d])
    }
  }
  return inWalkerFrame(withConstrain({ ...newShard(name), mode: 'solid', vertices, faces }, 'all'))
}

function place(items: WorldItem[]): void {
  useShards.setState({ worldItems: () => items })
}
const floor = (plane: 0 | 1): WorldItem => ({ key: `floor${plane}`, type: 'shard', at: { x: start.x, y: start.y - 1n, z: start.z }, plane, height: 84, mine: false, shard: boxes('Floor', [[[-40, -1, -40], [40, 0, 40]]]) })
/** A wall across +x, three gibsons out, in one plane only. */
const wall = (plane: 0 | 1): WorldItem => ({ key: `wall${plane}`, type: 'shard', at: { x: start.x, y: start.y, z: start.z }, plane, height: 84, mine: false, shard: boxes('Wall', [[[3, -2, -20], [4, 20, 20]]]) })

let clock = 1_000_000
function frame(ms = 16): void {
  clock += ms
  vi.advanceTimersByTime(ms)
  tickFluid(clock)
  tickFall(clock)
}
function frames(ms: number): void { for (let t = 0; t < ms; t += 16) frame(16) }
const key = (code: string) => ({ code, ctrlKey: false, shiftKey: false, altKey: false, metaKey: false, preventDefault: () => {} })
function tap(code: string): void { walkKeyDown(key(code)); walkKeyUp(code) }
const rel = (): V3 => { const p = cs().cursor; return [Number(p.x - start.x), Number(p.y - start.y), Number(p.z - start.z)] }

beforeEach(async () => {
  posted.length = 0
  vi.spyOn(performance, 'now').mockImplementation(() => clock)
  walkKeysReleased()
  useWalk.getState().exit()
  useWalk.getState().setGravity(false)
  useWalk.getState().setHardGravity(false)
  useFluidWalk.setState({ on: false, paused: false, resumedAt: 0 })
  useShards.setState({ worldItems: () => [] })
  useWorkshop.setState({ open: false })
  clearWalls()
  useCyberspace.setState({ cloudPrefs: { ...cs().cloudPrefs, mode: 'off' }, scaleExp: 0, view: canonicalQuaternion() })
  await cs().respawn()
  cs().cancel()
  useCalibration.setState({ cantorMsByHeight: undefined })
  start = { ...cs().position }
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval'] })
  resetFluid()
})

afterEach(() => {
  walkKeysReleased()
  useWalk.getState().exit()
  useShards.setState({ worldItems: worldItemsOriginal })
  resetFluid()
  vi.useRealTimers()
  vi.restoreAllMocks()
})

describe('a switch in the air', () => {
  for (const fluid of [false, true]) {
    it(`${fluid ? 'fluid' : 'step'} WALK: P 200 ms into a jump does nothing; it comes down where it left, in the plane on screen`, () => {
      useFluidWalk.setState({ on: fluid })
      const p = cs().headPlane as 0 | 1
      // A floor in both planes, so only the switch could part them.
      place([floor(0), floor(1)])
      useWalk.getState().setGravity(true)
      useWalk.getState().enter()
      frame(16)
      tap('Space')
      expect(fallState()).not.toBeNull()
      frames(200)
      expect(fallState()).not.toBeNull()
      cs().togglePlane()
      expect(cs().anchorPlane).toBe(p)
      expect(cs().plane).toBe(p)
      frames(2000)
      expect(fallState()).toBeNull()
      expect(rel()).toEqual([0, 0, 0])
      expect({ shown: cs().anchorPlane, lined: cs().plane, head: cs().headPlane }).toEqual({ shown: p, lined: p, head: p })
      expect(posted).toHaveLength(0)
      // Down again: the switch goes through, and still publishes nothing.
      cs().togglePlane()
      expect(cs().anchorPlane).toBe(1 - p)
      frames(500)
      expect(posted).toHaveLength(0)
    })
  }
})

describe('WALK walks by the plane on screen', () => {
  it('a wall only in the other plane stops a step once you have switched to it, and not before', () => {
    const p = cs().headPlane as 0 | 1
    place([wall((1 - p) as 0 | 1)])
    useWalk.getState().enter()
    frame(16)
    for (let i = 0; i < 6; i++) tap('KeyD')
    // In your own plane the wall is not there: six steps right.
    expect(rel()[0]).toBe(6)
    useWalk.getState().exit()
    useWalk.getState().enter()
    frame(16)
    cs().togglePlane()
    expect(cs().anchorPlane).toBe(1 - p)
    for (let i = 0; i < 6; i++) tap('KeyD')
    // In the plane on screen it is three gibsons out.
    expect(rel()[0]).toBeLessThan(3)
  })
})
