/**
 * portalWalk.test.ts - out of a portal past the tour, MAIN is open and you fall at once (store/usePortals.ts enterPortal):
 * going in was your press. The portal and the watcher of an empty HOP (store/mainOrView.ts) run together here, as in the
 * app: the watcher opening MAIN first, as a thing the app does by itself, left you hanging in the air (review of #1417).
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
vi.mock('../../lib/relay', async (orig) => {
  const mod = await orig<typeof import('../../lib/relay')>()
  const { offlineRelay } = await import('../../test/offlineRelay')
  return { ...mod, ...offlineRelay, publishMany: vi.fn(async () => ({ ok: true })), query: vi.fn(async () => []), queryAny: vi.fn(async () => []) }
})

import { newShard, type ShardModel } from 'sno-core/shards'
import { useCyberspace } from '../useCyberspace'
import { tickFall, useWalk } from '../useWalk'
import { useShards, type WorldItem } from '../useShards'
import { useTerrain } from '../useTerrain'
import { useTutorial } from '../useTutorial'
import { useNewcomer } from '../../newcomer/useNewcomer'
import { currentPadMode, enterTerrainMode } from '../padMode'
import { watchMainOrView } from '../mainOrView'
import { enterPortal, resetPortalWatch, usePortals } from '../usePortals'
import { portalTo } from '../../lib/portal'
import { positionHex } from '../../lib/events'
import { clearWalls } from '../walkWalls'
import { resetFluid, tickFluid } from '../walkFluid'
import { useFluidWalk } from '../fluidSwitch'
import { useCalibration } from '../../lib/calibration'
import { withConstrain, type Constrain } from '../../lib/walkConstrain'
import { resetWalkClock } from '../../lib/stallDt'
import { canonicalQuaternion, type Position } from '../../lib/space'
import { walkKeysReleased } from '../../hooks/useKeyboard'

const worldItemsOriginal = useShards.getState().worldItems

type V3 = [number, number, number]

/** Closed boxes from `lo` to `hi`, in gibsons from the shard's origin, at unit 0 (as walkStep.test.ts builds them). */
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

const FLOOR: [V3, V3] = [[-40, -1, -40], [40, 0, 40]]

function rel(start: Position, p: Position = useCyberspace.getState().cursor): V3 {
  return [Number(p.x - start.x), Number(p.y - start.y), Number(p.z - start.z)]
}

let clock = 1_000_000
/** One frame of `ms`: the hold's timers, fluid WALK, then the fall, as the rig runs them. */
function frame(ms = 16): void {
  clock += ms
  vi.advanceTimersByTime(ms)
  tickFluid(clock)
  tickFall(clock)
}
function frames(ms: number, each = 16): void {
  for (let t = 0; t < ms; t += each) frame(each)
}

let start: Position
let stop: () => void = () => {}
const real = useCyberspace.getState().hopTo

beforeEach(async () => {
  posted.length = 0
  vi.spyOn(performance, 'now').mockImplementation(() => clock)
  walkKeysReleased()
  useTutorial.setState({ active: false })
  useNewcomer.setState({ record: { seen: [] } })
  useFluidWalk.setState({ on: true, paused: false, resumedAt: 0 })
  clearWalls()
  useCyberspace.setState({ cloudPrefs: { ...useCyberspace.getState().cloudPrefs, mode: 'off' }, scaleExp: 0, view: canonicalQuaternion() })
  await useCyberspace.getState().respawn()
  useCyberspace.getState().cancel()
  useCalibration.setState({ cantorMsByHeight: undefined })
  start = { ...useCyberspace.getState().position }
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval'] })
  resetFluid()
  resetWalkClock()
  resetPortalWatch()
  stop = watchMainOrView(async () => {})
})

afterEach(async () => {
  stop()
  useCyberspace.setState({ hopTo: real })
  await useTerrain.getState().exit()
  useWalk.getState().exit()
  useFluidWalk.setState({ on: false })
  useShards.setState({ worldItems: worldItemsOriginal })
  resetPortalWatch()
  resetWalkClock()
  resetFluid()
  vi.useRealTimers()
  vi.restoreAllMocks()
})

/** The microtasks and imports a store's change sets off. */
async function settle(): Promise<void> { for (let i = 0; i < 20; i++) { vi.advanceTimersByTime(1); await new Promise((r) => setImmediate(r)) } }

describe('MAIN after a portal', () => {
  const FAR = 60n
  for (const [what, lands] of [['the far side', true], ['a hop that did not go (refused, cancelled)', false]] as const) it(`${what}, 8 over a floor: MAIN is open, gravity on, and you fall with nothing pressed`, async () => {
    const to: Position = { ...start, x: start.x + FAR }
    // A floor at your feet where you walk in, taken away by the time a refused hop is over; one 8 lower at the far side.
    world(start, [boxes('Floor', 'all', [FLOOR]), [0, -1, 0]])
    useWalk.getState().setGravity(true)
    expect(enterTerrainMode()).toBe(true)
    await settle()
    frames(200)
    expect(currentPadMode()).toBe('terrain')
    usePortals.setState({ offer: { key: 'p', portal: { at: start, plane: 0, boxes: [] }, to: portalTo(positionHex(to, 0)), from: start, fromPlane: 0, distance: FAR, eta: { oneHop: true, seconds: 1 } } })
    // Long after MAIN was opened: the watcher waits a second between its own openings (RETRY_MS).
    vi.spyOn(Date, 'now').mockReturnValue(Date.now() + 60_000)
    let out = false
    useCyberspace.setState({ hopTo: async () => {
      out = !useCyberspace.getState().walking
      world(start, [boxes('Floor', 'all', [FLOOR]), [lands ? Number(FAR) : 0, -9, 0]])
      if (lands) useCyberspace.setState({ position: { ...to }, cursor: { ...to } })
    } })
    await enterPortal()
    await settle()
    expect(out).toBe(true)
    expect(usePortals.getState().entering).toBe(false)
    expect(currentPadMode()).toBe('terrain')
    frames(200)
    expect(useWalk.getState().falling).toBe(true)
    frames(2500)
    expect(rel(lands ? to : start)).toEqual([0, -8, 0])
    expect(useWalk.getState().gravity).toBe(true)
  })
})
