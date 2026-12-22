/**
 * walkRoundBall.test.ts - walking all the way round a ball with a gravity well at its middle (DECK-0010 §8.12.7;
 * store/walkFluid.ts pushOff): the walker never stands still with the key held, is never let go, and stands on the
 * underside without drifting. Before 2026-12-22 one lap in five came to a dead stop on a steep side. And steered at
 * marks all the way, on a plain ball and on one with hills and hollows: the ways that stopped there, back and forth
 * over the edge of a step or against one (roundEdge, pushedDown, overRiser).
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
import { walkFacing } from '../../lib/walkEye'
import { useCalibration } from '../../lib/calibration'
import { resetWalkClock } from '../../lib/stallDt'
import { canonicalQuaternion, type Position, type ViewAxes } from '../../lib/space'
import { wellField, wellHold, resetWellHold } from '../wellHold'
import { sameRoom } from '../../lib/gravityWell/wellRules'
import { fencedSlab, hillyBall, pocket, roundBall } from '../fixtures/roundBall'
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
function frames(ms: number, each = 16): void {
  for (let t = 0; t < ms; t += each) frame(each)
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
/** The longest it may be without getting on, with the key held, in ms. */
const STILL_MS = 1000

describe('a lap round a ball', () => {
  for (const [across, cores, strength, high] of BALLS) for (const heading of across === 200 && cores === 16 ? [0, 7, 25, 45, 90, 123, 205] : [0, 7, 45, 90, 123]) for (const run of [false, true]) {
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
      const go = async (ms: number): Promise<void> => { for (let n = 0; n < ms; n += 96) { look(); frames(96); await land() } }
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

/** Hills and hollows, faces up to 38 degrees off the ball's own, 24 for all but one in twenty. */
const HILLS = (u: readonly number[]): number => 0.028 * (Math.sin(7 * u[0] + 1) + Math.sin(8 * u[1] + 2) * Math.cos(6 * u[2]) + Math.sin(9 * u[2] + 5 * u[0]))
/** Rougher, and more to one side of it: twice round, a walk goes up past the side over a step it never meets on the way down. */
const ROUGH = (u: readonly number[]): number => 0.03 * (Math.sin(10 * u[0] + 4) + Math.sin(5 * u[1] + 3 * u[2] + 4) + Math.cos(9 * u[2] - 4 * u[1] + 8) * Math.sin(6 * u[0] + 4))
/** A band a gibson high round a plain ball, a little under its middle: a raised edge to walk down over. */
const BAND = (u: readonly number[]): number => Math.abs(Math.acos(u[1] / Math.hypot(...u)) - 1.9) < 0.04 ? 0.04 : 0
/** The band on one side only, the side a walk goes down first: twice round, it meets the same edge twice. */
const ONE_EDGE = (turn: number) => (u: readonly number[]): number => u[0] * Math.cos(turn) + u[2] * Math.sin(turn) > 0 ? BAND(u) : 0
const GROUND: Record<string, ((u: readonly number[]) => number) | undefined> = { 'a hilly ball': HILLS, 'a banded ball': BAND, 'twice round a rough ball': ROUGH }
/** The ball, its radius, its cores at 2X, and the ways round it, in twelfths of a turn: every one stopped once. */
const STEERED: Array<[string, number, number, boolean, number[]]> = [
  ['a plain ball', 50, 4, false, [4, 10]], ['a hilly ball', 90, 8, false, [0.325, 1, 4, 6, 7, 8, 11]], ['a hilly ball', 90, 8, true, [0, 0.325, 4]],
  ['a banded ball', 30, 4, false, [1, 7]], ['a banded ball', 30, 4, true, [1, 7]],
  ['twice round one edge on a ball', 30, 4, false, [1]], ['twice round one edge on a ball', 30, 4, true, [7]],
  ['twice round a rough ball', 50, 4, false, [10]],
]

describe('steered from the top of a ball to its foot', () => {
  for (const [name, R, cores, run, ways] of STEERED) for (const way of ways) it(`${name} ${2 * R} across, way ${way}, ${run ? 'running' : 'walking'}: it always gets on`, async () => {
    const turn = 0.3 + way * 0.5236
    const twice = name.startsWith('twice')
    const marks = Array.from({ length: twice ? 360 : 80 }, (_, i): V3 => { const a = ((10 + (twice ? 2 : 160 / 79) * i) * Math.PI) / 180; return [Math.sin(a) * Math.cos(turn), Math.cos(a), Math.sin(a) * Math.sin(turn)] })
    const mid: Position = { x: start.x - BigInt(Math.round(marks[0][0] * (R + 14))), y: start.y - BigInt(Math.round(marks[0][1] * (R + 14))), z: start.z - BigInt(Math.round(marks[0][2] * (R + 14))) }
    expect(sameRoom(mid, start)).toBe(true)
    const plane = useCyberspace.getState().plane as 0 | 1
    const items: WorldItem[] = [{ key: 'ball', type: 'shard', at: mid, plane, height: 12, mine: false, shard: hillyBall(R, GROUND[name] ?? (twice ? ONE_EDGE(turn) : undefined)) }]
    useShards.setState({ worldItems: () => items })
    wellField.set([{ key: 'w', at: mid, plane, cores, strength: 2 }], clock, true)
    walk(true)
    await wallsBuilt()
    const at = (): V3 => { const c = useCyberspace.getState().cursor, f = fluidState().frac; return [Number(c.x - mid.x) + f.x, Number(c.y - mid.y) + f.y, Number(c.z - mid.z) + f.z] }
    const dot = (a: V3, b: V3): number => a[0] * b[0] + a[1] * b[1] + a[2] * b[2]
    const unit = (v: V3): V3 => { const l = Math.hypot(...v) || 1; return [v[0] / l, v[1] / l, v[2] / l] }
    let goal = 1
    /** Look at the next mark, level where the walker is. */
    const aim = (): void => {
      const u = unit(at()), g = marks[Math.min(goal, marks.length - 1)], d = dot(g, u)
      const t = unit([g[0] - u[0] * d, g[1] - u[1] * d, g[2] - u[2] * d])
      walkFacing.forward = { x: t[0], y: t[1], z: t[2] }
      walkFacing.right = { x: t[1] * u[2] - t[2] * u[1], y: t[2] * u[0] - t[0] * u[2], z: t[0] * u[1] - t[1] * u[0] }
      walkFacing.valid = true
    }
    const go = async (ms: number): Promise<void> => { for (let n = 0; n < ms; n += 96) { aim(); frames(96); await land() } }
    await go(4000)
    expect(wellHold.active).toBe(true)
    if (run) down('ShiftLeft')
    down('KeyW')
    const off = (i: number): number => Math.acos(Math.min(1, dot(unit(at()), marks[i]))) * R
    let near = Infinity, still = 0
    for (let ms = 0; goal < marks.length && ms < 120_000; ms += 96) {
      await go(96)
      still += 96
      if (off(goal) < near - 0.05) { near = off(goal); still = 0 }
      while (goal < marks.length && (off(goal) < 1.6 || (goal + 1 < marks.length && off(goal + 1) < off(goal)))) { goal++; near = Infinity; still = 0 }
      const p = at()
      expect(still, `not getting on at mark ${goal}, at ${p.map((x) => x.toFixed(1)).join(', ')}`).toBeLessThan(1500)
      expect(wellHold.active).toBe(true)
      expect(Math.abs(Math.hypot(...p) - R)).toBeLessThan(13)
    }
    expect(goal).toBe(marks.length)
  }, 60_000)
})

/** Each way the slab lies, how far the pull leans off it, away from the fence, in degrees, and whether the walker gets over: on each it went over the fence and back for as long as the key was held. */
const FENCED: Array<[string, (a: number, n: number, z: number) => V3, number, boolean]> = [
  ['on the underside', (a, n, z) => [a, -n, z], 35, false], ['on a side', (a, n, z) => [n, a, z], 35, false], ['on a side, going down', (a, n, z) => [n, -a, z], 42, true],
]

describe('a thin fence the pull leans away from', () => {
  for (const [name, turn, lean, over] of FENCED) it(`${name}, ${lean} degrees: ${over ? 'the walker gets over it' : 'tried once, then the walker stands still at it'}`, async () => {
    const L = (lean * Math.PI) / 180
    const off = turn(-2, 2, 0)
    const mid: Position = { x: start.x - BigInt(off[0]), y: start.y - BigInt(off[1]), z: start.z }
    const well = turn(-1.5 - 40 * Math.sin(L), 0.5 - 40 * Math.cos(L), 0).map(Math.round)
    const plane = useCyberspace.getState().plane as 0 | 1
    const items: WorldItem[] = [{ key: 'fence', type: 'shard', at: mid, plane, height: 12, mine: false, shard: fencedSlab(turn, 0.8) }]
    useShards.setState({ worldItems: () => items })
    wellField.set([{ key: 'w', at: { x: mid.x + BigInt(well[0]), y: mid.y + BigInt(well[1]), z: mid.z }, plane, cores: 8, strength: 2 }], clock, true)
    walk(true)
    await wallsBuilt()
    // Straight at the fence, level where the walker is.
    const f = turn(Math.cos(L), -Math.sin(L), 0)
    Object.assign(walkFacing, { forward: { x: f[0], y: f[1], z: f[2] }, right: { x: 0, y: 0, z: 1 }, valid: true })
    const go = async (ms: number): Promise<void> => { for (let n = 0; n < ms; n += 96) { frames(96); await land() } }
    await go(1000)
    expect(wellHold.active).toBe(true)
    down('KeyW')
    await go(3000)
    if (over) {
      const c = useCyberspace.getState().cursor, e = turn(1, 0, 0)
      expect(Number(c.x - mid.x) * e[0] + Number(c.y - mid.y) * e[1]).toBeGreaterThan(3)
      return
    }
    const at = { ...useCyberspace.getState().cursor }
    const segments = useWalk.getState().queue.length
    const asked = posted.length
    for (let n = 0; n < 15_000; n += 16) { frame(16); if (n % 96 === 0) await land(); expect(useCyberspace.getState().cursor).toEqual(at) }
    expect(useWalk.getState().queue.length).toBe(segments)
    expect(posted.length).toBe(asked)
    // Turned round, it walks away.
    walkFacing.forward = { x: -f[0], y: -f[1], z: -f[2] }
    await go(1000)
    expect(useCyberspace.getState().cursor).not.toEqual(at)
  })
})

/** A pocket five gibsons deep, the way up in it, looking the way of the last push (square to it), and the walker standing in it. */
async function inPocket(up3: V3, ahead: V3, foot = 0): Promise<{ at: () => V3; go: (ms: number, each?: () => void) => Promise<void> }> {
  const mid: Position = { ...start }
  const plane = useCyberspace.getState().plane as 0 | 1
  const items: WorldItem[] = [{ key: 'pocket', type: 'shard', at: mid, plane, height: 12, mine: false, shard: pocket(5, foot) }]
  useShards.setState({ worldItems: () => items })
  const well = up3.map((x) => BigInt(Math.round(-40 * x)))
  wellField.set([{ key: 'w', at: { x: mid.x + well[0], y: mid.y + well[1], z: mid.z + well[2] }, plane, cores: 8, strength: 2 }], clock, true)
  walk(true)
  await wallsBuilt()
  const [f, u] = [ahead, up3]
  Object.assign(walkFacing, { forward: { x: f[0], y: f[1], z: f[2] }, right: { x: f[1] * u[2] - f[2] * u[1], y: f[2] * u[0] - f[0] * u[2], z: f[0] * u[1] - f[1] * u[0] }, valid: true })
  const at = (): V3 => { const c = useCyberspace.getState().cursor; return [Number(c.x - mid.x), Number(c.y - mid.y), Number(c.z - mid.z)] }
  const go = async (ms: number, each?: () => void): Promise<void> => { for (let n = 0; n < ms; n += 96) { frames(96); await land(); each?.() } }
  await go(1500)
  expect(wellHold.active).toBe(true)
  expect(at()).toEqual([0, 0, 0])
  return { at, go }
}
const HARDER: [V3, V3] = [[0.622, 0.424, -0.658], [-0.006, -0.938, -0.347]]
const AS_HARD: [V3, V3] = [[0.688, 0.67, -0.278], [0.529, -0.834, -0.155]]

describe('a pocket one gibson wide and five deep, and a wall the pull leans on', () => {
  for (const [name, [up3, ahead]] of [['harder than', HARDER], ['as hard as', AS_HARD]] as const) it(`the pull on a side ${name} on the floor: stepping back, the walker climbs out, and never through a wall`, async () => {
    const { at, go } = await inPocket(up3, ahead)
    down('KeyS')
    let high = 0
    await go(6000, () => {
      const p = at()
      high = Math.max(high, p[1])
      if (high < 4) expect([p[0], p[2]]).toEqual([0, 0])
    })
    expect(high).toBeGreaterThanOrEqual(4)
  })

  it('held against its wall for a second, then turned round: the walker leaves the wall at once', async () => {
    // Not in the pocket: on top of its block, a side of the pull behind it, up to a wall and back.
    const mid: Position = { ...start }
    const plane = useCyberspace.getState().plane as 0 | 1
    const lay = (a: number, n: number, z: number): V3 => [a, n, z]
    const items: WorldItem[] = [{ key: 'fence', type: 'shard', at: { x: mid.x + 2n, y: mid.y - 1n, z: mid.z }, plane, height: 12, mine: false, shard: fencedSlab(lay, 9) }]
    useShards.setState({ worldItems: () => items })
    wellField.set([{ key: 'w', at: { x: mid.x + 18n, y: mid.y - 14n, z: mid.z }, plane, cores: 2, strength: 1 }], clock, true)
    walk(true)
    await wallsBuilt()
    const go = async (ms: number): Promise<void> => { for (let n = 0; n < ms; n += 96) { frames(96); await land() } }
    const x = (): number => Number(useCyberspace.getState().cursor.x - mid.x)
    await go(1200)
    Object.assign(walkFacing, { forward: { x: 1, y: 0, z: 0 }, right: { x: 0, y: 0, z: 1 }, valid: true })
    down('KeyW')
    await go(1000)
    const wall = x()
    Object.assign(walkFacing, { forward: { x: -1, y: 0, z: 0 }, right: { x: 0, y: 0, z: -1 } })
    await go(1000)
    expect(x()).toBeLessThan(wall - 3)
  })

  // Only straight up is open from its floor; from a side, the ways out under the others are.
  for (const keys of [['KeyS'], ['KeyA'], ['KeyD'], ['KeyW', 'KeyA'], ['KeyW', 'KeyD']]) it(`its sides open at the foot: with ${keys.join(' and ')} the walker gets out`, async () => {
    const { at, go } = await inPocket(...HARDER, 0.8)
    for (const k of keys) down(k)
    await go(3000)
    expect(Math.hypot(...at())).toBeGreaterThan(1.5)
  })
})
