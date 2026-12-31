/**
 * walkWildWell.test.ts - fluid WALK on a wild gravity well's moving core (WILD-WELLS-PLAN.md §4; store/walkFluid.ts
 * carryOn; owner, 2026-12-25: "jumping should keep you relative to it until you turn off gravity"): the core carries
 * whoever stands on it, a jump from it comes down on the same spot of it however far it has gone, gravity off lets
 * go of both, and with the switch off the walk never moves a wild well at all.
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

describe('a wild well\'s core carries you (owner, 2026-12-25)', () => {
  it('standing on it, you go where it goes: the same spot of it all the way, many gibsons on', () => {
    const { orbit, key: k } = movingWell()
    walk(true)
    frames(3000)
    expect(wellHold.active).toBe(true)
    expect(wellWalker.onCore).toBe(true)
    expect(wildCarryKey()).toBe(k)
    const was = minus(feet(), centre(orbit))
    const from = feet()
    frames(5000)
    const now = minus(feet(), centre(orbit))
    // On its surface, a core's radius from its centre, the same spot of it to a tenth of a gibson.
    expect(len(now)).toBeCloseTo(1, 1)
    expect(len(minus(now, was))).toBeLessThan(0.1)
    // And it went a long way with it: 15 gibsons in 5 s.
    expect(feet()[2] - from[2]).toBeGreaterThan(14)
    expect(wellWalker.onCore).toBe(true)
  })

  it('a jump from it stays relative to it: in the air it is still carried, and it comes down on the same spot', () => {
    const { orbit, key: k } = movingWell()
    walk(true)
    frames(3000)
    expect(wellWalker.onCore).toBe(true)
    const was = minus(feet(), centre(orbit))
    const before = centre(orbit)
    tapJump()
    frame(16)
    expect(wellWalker.grounded).toBe(false)
    let highest = 0
    let airMs = 0
    for (let t = 0; t < 4000 && !wellWalker.onCore; t += 16) {
      frame(16)
      airMs += 16
      highest = Math.max(highest, len(minus(feet(), centre(orbit))))
      if (!wellWalker.onCore) expect(wildCarryKey()).toBe(k)
    }
    expect(highest).toBeGreaterThan(1.5)
    expect(wellWalker.onCore).toBe(true)
    // The core went on meanwhile; the walker came down where it left it.
    expect(len(minus(centre(orbit), before))).toBeGreaterThan(SPEED * (airMs / 1000) * 0.9)
    expect(len(minus(minus(feet(), centre(orbit)), was))).toBeLessThan(0.25)
  })

  it('gravity off lets go of it: you float where you were, and it goes on without you', () => {
    const { orbit } = movingWell()
    walk(true)
    frames(3000)
    expect(wellWalker.onCore).toBe(true)
    tapJump()
    frames(100)
    useWalk.getState().setGravity(false)
    frame(16)
    expect(wellHold.active).toBe(false)
    expect(wildCarryKey()).toBe('')
    const from = feet()
    const c0 = centre(orbit)
    frames(2000)
    expect(len(minus(centre(orbit), c0))).toBeGreaterThan(5)
    // Nothing carries it: whatever it drifts, it is not the core's 6 gibsons.
    expect(Math.abs(feet()[2] - from[2])).toBeLessThan(3)
  })

  it('standing on a placed well\'s core, nothing carries you', () => {
    const at = { x: start.x, y: start.y + 6n, z: start.z }
    wellField.set([{ key: 'w', at, plane: useCyberspace.getState().plane as 0 | 1, cores: 1, strength: 1 }], clock, true)
    walk(true)
    frames(3000)
    expect(wellWalker.onCore).toBe(true)
    expect(wildCarryKey()).toBe('')
  })
  it('no carry without a wild well in the field: none there, or the one there taken away, and nothing carries you', () => {
    // None at all: walking, jumping, standing, the switch on.
    walk(true)
    frames(500)
    tapJump()
    frames(500)
    expect(wildCarryKey()).toBe('')
    useWalk.getState().exit()
    resetFluid()
    // One there, carrying you; then gone from the field (a region away): the carry ends with it, the next frame.
    movingWell()
    walk(true)
    frames(3000)
    expect(wildCarryKey()).not.toBe('')
    wellField.setWild([], clock)
    frames(200)
    expect(wildCarryKey()).toBe('')
    // Left behind: it goes on 3 gibsons a second, 48 over these 16 s; you do not (a few gibsons of sliding and
    // falling off where it was, no more).
    const from = feet()
    frames(1000)
    expect(Math.abs(feet()[2] - from[2])).toBeLessThan(8)
  })
})

describe('smooth under a wild well (owner, 2026-12-26: "wild well moves as on a grid ... the pull is equally jarring")', () => {
  /** The 3D compass's own listener (scene/Compass3D.tsx): your chunk, or the well's, looked up at every new gibson. */
  function compassListening(): () => void {
    const here = nowhere()
    return useCyberspace.subscribe((s, was) => { if (s.cursor !== was.cursor) seeHere(here, s.cursor, wellChunk) })
  }

  /**
   * Falling into a wild well 20 gibsons up, gibson after gibson, frame by frame: how the walk's speed and the eye's
   * glide went at each, until it stands on the core.
   */
  function fallIn(held: () => void = () => {}): { frames: number; crossings: number; worstDrop: number; mostGlide: number; mostStep: number } {
    movingWell(20.5, 2)
    walk(true)
    frame(16)
    expect(wellHold.active).toBe(true)
    held()
    let crossings = 0, worstDrop = 1, mostGlide = 0, mostStep = 0, n = 0
    let prevSpeed = 0
    let prevCell = { ...useCyberspace.getState().cursor }
    let prevFeet = feet()
    for (let t = 0; t < 8000 && !wellWalker.onCore; t += 16) {
      frame(16)
      n++
      const c = useCyberspace.getState().cursor
      if (c.x !== prevCell.x || c.y !== prevCell.y || c.z !== prevCell.z) crossings++
      prevCell = { ...c }
      const f = fluidState()
      const speed = Math.hypot(f.v.x, f.v.y, f.v.z)
      if (!wellWalker.onCore && prevSpeed > 1) worstDrop = Math.min(worstDrop, speed / prevSpeed)
      prevSpeed = speed
      mostGlide = Math.max(mostGlide, Math.abs(f.glide.x), Math.abs(f.glide.y), Math.abs(f.glide.z))
      const now = feet()
      if (!wellWalker.onCore) mostStep = Math.max(mostStep, len(minus(now, prevFeet)))
      prevFeet = now
    }
    return { frames: n, crossings, worstDrop, mostGlide, mostStep }
  }

  it('with the 3D compass listening, the pull carries you in smoothly: never stopped at a gibson, the eye never easing onto one', () => {
    const off = compassListening()
    try {
      const r = fallIn()
      expect(wellWalker.onCore).toBe(true)
      expect(r.crossings).toBeGreaterThan(10)
      // The speed only grows on the way in: never cut at a crossing (it was set to nothing at every one).
      expect(r.worstDrop).toBeGreaterThan(0.9)
      // The eye is the walker itself all the way: nothing to glide onto.
      expect(r.mostGlide).toBeLessThan(0.05)
      // No frame jumps: a 16 ms frame moves the walker well under a gibson even at the end of the fall.
      expect(r.mostStep).toBeLessThan(0.75)
      expect(crossingListenerErrors.count).toBe(0)
    } finally { off() }
  })

  it('a store listener that throws at a crossing never stops the walk: logged, and the crossing stands', () => {
    const errors = vi.spyOn(console, 'error').mockImplementation(() => {})
    const was = crossingListenerErrors.count
    let off = (): void => {}
    try {
      // From when the well holds you: its crossings, not WALK's own start.
      const r = fallIn(() => { off = useCyberspace.subscribe((s, p) => { if (s.cursor !== p.cursor) throw new Error('a listener that throws') }) })
      expect(wellWalker.onCore).toBe(true)
      expect(crossingListenerErrors.count - was).toBeGreaterThan(10)
      // Counted at every crossing, logged once: a listener that keeps throwing never floods the console.
      const logged = errors.mock.calls.filter((c) => c.some((a) => a instanceof Error && a.message === 'a listener that throws'))
      expect(logged).toHaveLength(1)
      expect(r.worstDrop).toBeGreaterThan(0.9)
      expect(r.mostGlide).toBeLessThan(0.05)
    } finally { off() }
  })

  it('the compass\'s chunk at a wild well is a whole gibson\'s, whatever fraction its centre is at', () => {
    movingWell(3.5, 2)
    walk(true)
    frames(3000)
    expect(wellHold.active).toBe(true)
    const p = useCyberspace.getState().cursor
    for (let i = 0; i < 40; i++) {
      frame(37)
      const at = wellChunk(p, null)
      expect(at).not.toBeNull()
      const again = wellChunk(p, at)
      expect(again).not.toBeNull()
      for (const a of ['x', 'y', 'z'] as const) expect(typeof again![a]).toBe('bigint')
    }
  })

  it('carried on the core, your path is its path frame by frame: no frame steps', () => {
    const { orbit } = movingWell()
    walk(true)
    frames(3000)
    expect(wellWalker.onCore).toBe(true)
    let prevFeet = feet(), prevCore = centre(orbit), worst = 0
    for (let i = 0; i < 300; i++) {
      frame(16)
      const f = feet(), c = centre(orbit)
      worst = Math.max(worst, len(minus(minus(f, prevFeet), minus(c, prevCore))))
      prevFeet = f; prevCore = c
    }
    // A frame's move is the core's to a hundredth of a gibson (3 gibsons a second is 0.048 a frame).
    expect(worst).toBeLessThan(0.01)
  })
})

describe('with the switch off, nothing changes (?wildwells=1 not given)', () => {
  it('nothing is looked up or put in the field, whatever you do', () => {
    setWildWellsSwitchForTest(false)
    startWildWells()
    const n = wellField.n
    useCyberspace.setState({ cursor: { x: start.x + 50_000n, y: start.y, z: start.z } })
    vi.advanceTimersByTime(100)
    expect(useWildWells.getState().wells).toEqual([])
    expect(useWildWells.getState().at).toBeNull()
    expect(wellField.n).toBe(n)
  })

  it('the walk never moves a wild well, so nothing it could carry you on ever moves', () => {
    setWildWellsSwitchForTest(false)
    movingWell()
    walk(true)
    const before = wellField.tickAt
    frames(3000)
    expect(wellField.tickAt).toBe(before)
    expect(wildCarryKey()).toBe('')
  })

  /** A placed well's walk, frame by frame: the feet from the start, each frame. */
  const placedWalk = (): string[] => {
    const at = { x: start.x + 3n, y: start.y + 6n, z: start.z - 2n }
    wellField.set([{ key: 'w', at, plane: useCyberspace.getState().plane as 0 | 1, cores: 1, strength: 1 }], clock, true)
    walk(true)
    const out: string[] = []
    for (let i = 0; i < 200; i++) { frame(16); out.push(feet().map((x) => x.toFixed(9)).join(',')) }
    return out
  }
  let offWalk: string[] = []
  it('a placed well\'s walk, switch off', () => {
    setWildWellsSwitchForTest(false)
    offWalk = placedWalk()
    expect(offWalk.length).toBe(200)
    expect(wellWalker.onCore).toBe(true)
  })
  it('the same walk with the switch on and no wild well near: the same, frame for frame', () => {
    setWildWellsSwitchForTest(true)
    expect(placedWalk()).toEqual(offWalk)
  })
})
