/**
 * walkWell.test.ts - fluid WALK under gravity wells (DECK-0010 §8.12.7; store/walkFluid.ts wellFrame, store/useWalk.ts
 * wellsTakeHold): with gravity on, a well whose field reaches the walker takes it off the floor and onto its core,
 * where it stands, its up turned to point away from the core; the crossings it makes on the way are whole-gibson
 * steps, as every walk's; gravity off lets it go at once, and its up eases home; the walk with no well in reach is
 * the walk as it was.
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

import { newShard, type ShardModel } from 'sno-core/shards'
import { useCyberspace } from '../useCyberspace'
import { GRAVITY_OFF_VOID, WELLS_WAIT_MS, fallState, flushOnHide, tickFall, useWalk } from '../useWalk'
import { useShards, type WorldItem } from '../useShards'
import { useToast } from '../useToast'
import { useWorkshop } from '../useWorkshop'
import { clearWalls, wallsBuilt } from '../walkWalls'
import { fluidState, groundFluid, resetFluid, tickFluid, wellSubstepsForTest } from '../walkFluid'
import { useFluidWalk } from '../fluidSwitch'
import { walkFacing } from '../../lib/walkEye'
import { useCalibration } from '../../lib/calibration'
import { withConstrain, type Constrain } from '../../lib/walkConstrain'
import { resetWalkClock } from '../../lib/stallDt'
import { canonicalQuaternion, type Position, type ViewAxes } from '../../lib/space'
import { walkKeyDown, walkKeyUp, walkKeysReleased } from '../../hooks/useKeyboard'

/** Right +X, up +Y, toward the camera +Z: 'away' walks -Z. */
const AXES: ViewAxes = { right: { axis: 'x', dir: 1 }, up: { axis: 'y', dir: 1 }, out: { axis: 'z', dir: 1 } }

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

function done(req: (typeof posted)[number]) {
  return { type: 'done' as const, id: req.id, mode: req.mode as 'hop' | 'sidestep', elapsedMs: 5, ...provedFor(req), terrainK: 3, lca: { x: 1, y: 0, z: 0 }, totalOps: 4 }
}

/** Land every proof the walk asks for, in order, until it has none left. */
async function landAll(): Promise<number> {
  let landed = 0
  for (let n = 0; n < 200; n++) {
    vi.advanceTimersByTime(700)
    const w = useWalk.getState()
    if (w.queue.length === 0 && w.open === null && w.running === null) break
    if (posted.length > landed) {
      await useCyberspace.getState().applyProofMessage(done(posted[landed]))
      landed++
    }
    await vi.waitFor(() => undefined)
  }
  return landed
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

/** Facing `deg` degrees right of -Z, level. */
function face(deg: number): void {
  const r = (deg * Math.PI) / 180
  walkFacing.forward = { x: Math.sin(r), y: 0, z: -Math.cos(r) }
  walkFacing.right = { x: Math.cos(r), y: 0, z: Math.sin(r) }
  walkFacing.valid = true
}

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
  face(0)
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


import { wellField, wellHold, wellView, wellWalker, resetWellHold } from '../wellHold'
import { sameRoom } from '../../lib/gravityWell/wellRules'
import { noPull, tellPull, useWellPull } from '../wellPull'
import { shipDrive } from '../../lib/ships/drive'
import { NOW } from '../../lib/gravityWell/wellField'
import inspector from 'node:inspector'
import { afterFirst } from '../../test/leastOf'

/** One well of `cores` at `dy` gibsons above the start, in the walker's plane, applied at once. */
function wellAbove(dy: number, cores = 1): Position {
  const at = { x: start.x, y: start.y + BigInt(dy), z: start.z }
  expect(sameRoom(at, start)).toBe(true)
  wellField.set([{ key: 'w', at, plane: useCyberspace.getState().plane as 0 | 1, cores, strength: 1 }], clock, true)
  return at
}

afterEach(() => { wellField.clear(); resetWellHold() })

describe('a well takes hold (§8.12.7)', () => {
  it('pulls the walker off the floor up onto its core, where it stands, up pointing away from the core', () => {
    world(start, [boxes('Floor', 'all', [FLOOR]), [0, -1, 0]])
    walk(true)
    expect(wellHold.active).toBe(false)
    const core = wellAbove(6)
    frames(3000)
    expect(wellHold.active).toBe(true)
    expect(fallState()).toBeNull()
    // On the core's underside: the drawn point a core radius below its centre.
    const cs = useCyberspace.getState()
    const y = Number(cs.cursor.y - core.y) + fluidState().frac.y
    expect(y).toBeCloseTo(-1, 1)
    expect(wellWalker.grounded).toBe(true)
    expect(wellView.turned).toBe(true)
    expect(wellView.up[1]).toBeLessThan(-0.99)
  })

  it('every gibson crossed on the way is a whole step of the walk, as any crossing', async () => {
    world(start, [boxes('Floor', 'all', [FLOOR]), [0, -1, 0]])
    walk(true)
    wellAbove(6)
    frames(3000)
    const moved = rel(start)
    expect(moved[1]).toBeGreaterThan(2)
    expect(moved[0]).toBe(0)
    expect(moved[2]).toBe(0)
    const landed = await landAll()
    expect(landed).toBeGreaterThan(0)
    expect(posted.every((p) => [p.to.x - p.from.x, p.to.y - p.from.y, p.to.z - p.from.z].every((d) => d === 0n || d === 1n || d === -1n) || p.mode !== 'sidestep')).toBe(true)
  })
})

describe('which wells are pulling you, for the chip (owner, 2026-12-20: "I want a pulsing red warning on the gravity well chip when you are being pulled")', () => {
  const told = (): string[] => [...useWellPull.getState().wells]
  it('the wells that pull you, told once as each takes hold, and none out of reach, with gravity off or out of WALK', () => {
    world(start, [boxes('Floor', 'all', [FLOOR]), [0, -1, 0]])
    let changes = 0
    const stop = useWellPull.subscribe(() => { changes++ })
    walk(true)
    frames(200)
    expect(told()).toEqual([])
    const plane = useCyberspace.getState().plane as 0 | 1
    // One in reach, one 60 off (a 1-core well reaches 32).
    wellField.set([
      { key: 'near', at: { ...start, y: start.y + 14n }, plane, cores: 1, strength: 1 },
      { key: 'far', at: { ...start, x: start.x + 60n > (start.x | 4095n) ? start.x - 60n : start.x + 60n }, plane, cores: 1, strength: 1 },
    ], clock, true)
    frames(1000)
    expect(wellHold.active).toBe(true)
    expect(told()).toEqual(['near'])
    // Told as it takes hold, and once more when you land and the triangle goes out.
    expect(changes).toBeLessThanOrEqual(2)
    useWalk.getState().setGravity(false)
    frames(200)
    // Gravity off: it would pull you, so it is still told, as one that would (store/wellPull.ts on).
    expect([told(), useWellPull.getState().on]).toEqual([['near'], false])
    useWalk.getState().setGravity(true)
    frames(200)
    expect([told(), useWellPull.getState().on]).toEqual([['near'], true])
    useWalk.getState().exit()
    frames(50)
    expect(told()).toEqual([])
    stop()
  })

  describe('the warning of it: lit for as long as a well pulls you, landed too (owner, 2026-12-27)', () => {
    const warned = (): string[] => [...useWellPull.getState().warned].sort()
    const land = (strength: 0.5 | 1 | 2): void => {
      world(start, [boxes('Floor', 'all', [FLOOR]), [0, -1, 0]])
      walk(true)
      const plane = useCyberspace.getState().plane as 0 | 1
      wellField.set([{ key: `a|${strength}`, at: { ...start, y: start.y + 8n }, plane, cores: 1, strength }], clock, true)
      frames(64)
      expect(warned()).toEqual([`a|${strength}`])
      frames(4000)
      // Landed on its core, still pulled: still lit.
      expect([wellWalker.onCore, told(), warned()]).toEqual([true, [`a|${strength}`], [`a|${strength}`]])
    }
    for (const strength of [0.5, 1, 2] as const) it(`landed on a core of ${strength}X, and through a jump and a double jump from it, it never goes out`, () => {
      land(strength)
      let out = 0, air = 0
      const stop = useWellPull.subscribe((s) => { if (s.warned.size === 0) out++ })
      // The second press early, late, and as late as it goes: just before landing (a weaker core lets a jump last longer).
      let latest = 0
      for (const share of [0, 0.4, 0.7, 0.95]) {
        wellHold.jump?.()
        let n = 0
        for (let i = 0; i < 400; i++) {
          if (share > 0 && i === Math.round(latest * share)) expect(wellHold.doubleJump?.()).toBe(true)
          frame(16); if (!wellWalker.onCore) { air++; n++ }
        }
        if (share === 0) latest = n
        expect(wellWalker.onCore).toBe(true)
        expect(warned()).toEqual([`a|${strength}`])
      }
      stop()
      expect(air).toBeGreaterThan(30)
      expect(out).toBe(0)
    })

    for (const strength of [1, 2] as const) for (const other of [false, true]) it(`a core of ${strength}X picked up under your feet goes out as its pull does${other ? ', and another pulling you is lit' : ''}`, () => {
      land(strength)
      const plane = useCyberspace.getState().plane as 0 | 1
      wellField.set(other ? [{ key: 'b|2', at: { ...start, y: start.y + 24n }, plane, cores: 4, strength: 2 }] : [], clock)
      frames(2500)
      expect(warned()).toEqual(other ? ['b|2'] : [])
      if (!other) expect(told()).toEqual([])
    })

    it('never a blink: once lit it stays for 0.6 s after the last pull, and no longer', () => {
      useWalk.getState().exit(); resetFluid(); frames(700)
      expect(warned()).toEqual([])
      wellField.set([{ key: 'a|1', at: { ...start, y: start.y + 8n }, plane: useCyberspace.getState().plane as 0 | 1, cores: 1, strength: 1 }], clock, true)
      wellField.pulls[0] = 1
      tellPull(0.016)
      expect(warned()).toEqual(['a|1'])
      for (let t = 0; t < 0.5; t += 0.05) { noPull(); vi.advanceTimersByTime(50); expect(warned()).toEqual(['a|1']) }
      for (let t = 0; t < 0.2; t += 0.05) { noPull(); vi.advanceTimersByTime(50) }
      expect(warned()).toEqual([])
    })

    it('never a blink inside the walk either: a frame with nothing pulling keeps it lit until 0.6 s, then out', () => {
      useWalk.getState().exit(); resetFluid(); frames(700)
      wellField.set([{ key: 'a|1', at: { ...start, y: start.y + 8n }, plane: useCyberspace.getState().plane as 0 | 1, cores: 1, strength: 1 }], clock, true)
      wellField.pulls[0] = 1
      tellPull(0.016)
      expect(warned()).toEqual(['a|1'])
      wellField.pulls[0] = 0
      for (let t = 0; t < 0.5; t += 0.05) { tellPull(0.05); expect(warned()).toEqual(['a|1']) }
      for (let t = 0; t < 0.2; t += 0.05) tellPull(0.05)
      expect(warned()).toEqual([])
    })

    it('every well pulling you is lit, on its core, on ground that is no core, or off it', () => {
      land(1)
      const own = { key: 'a|1', at: { ...start, y: start.y + 8n }, plane: useCyberspace.getState().plane as 0 | 1, cores: 1, strength: 1 as const }
      wellField.set([own, { ...own, key: 'b|2', strength: 2 }], clock, true)
      wellField.pulls.fill(0); wellField.pulls[wellField.slotOf('a|1')] = 0.9; wellField.pulls[wellField.slotOf('b|2')] = 0.4
      for (const [onCore, grounded] of [[true, true], [false, true], [false, false]] as const) {
        wellWalker.onCore = onCore; wellWalker.grounded = grounded
        tellPull(0.016)
        expect(warned()).toEqual(['a|1', 'b|2'])
      }
      // One stops pulling: it goes, the other stays.
      wellField.pulls[wellField.slotOf('b|2')] = 0
      tellPull(0.016)
      expect(warned()).toEqual(['a|1'])
    })
  })
})

describe('with gravity off, the wells that would pull you (owner, 2026-12-27: "it indicates when if you turn on gravity you will be affected")', () => {
  const state = (): [string[], boolean] => [[...useWellPull.getState().warned].sort(), useWellPull.getState().on]
  const plane = (): 0 | 1 => useCyberspace.getState().plane as 0 | 1

  it('inside a pull, gravity on: pulling you; off: would pull you, and nothing moves you or streaks; out of reach: none', () => {
    world(start, [boxes('Floor', 'all', [FLOOR]), [0, -1, 0]])
    walk(false)
    frames(200)
    expect(state()).toEqual([[], true])
    wellField.set([{ key: 'near', at: { ...start, y: start.y + 14n }, plane: plane(), cores: 1, strength: 1 }], clock, true)
    const at = { ...useCyberspace.getState().cursor }
    frames(1000)
    expect(state()).toEqual([['near'], false])
    // Nothing more than the warning: not held, not moved, no pull in the field for the streaks.
    expect(wellHold.active).toBe(false)
    expect(rel(at)).toEqual([0, 0, 0])
    expect([...wellField.pulls].every((x) => x === 0)).toBe(true)
    // Gravity on: it takes hold, solid.
    useWalk.getState().setGravity(true)
    frames(1000)
    expect(wellHold.active).toBe(true)
    expect(state()).toEqual([['near'], true])
    // Off again: let go, an outline again at once.
    useWalk.getState().setGravity(false)
    frame(16)
    expect(wellHold.active).toBe(false)
    expect(state()).toEqual([['near'], false])
    // The well goes: out of every pull, none (after the 0.6 s it always stays lit).
    wellField.set([], clock, true)
    frames(800)
    expect(state()).toEqual([[], true])
  })

  it('seated in a ship, nothing: wells do not pull ships, and turning gravity on would not change that', () => {
    world(start, [boxes('Floor', 'all', [FLOOR]), [0, -1, 0]])
    walk(false)
    shipDrive.seated = true
    try {
      wellField.set([{ key: 'near', at: { ...start, y: start.y + 14n }, plane: plane(), cores: 1, strength: 1 }], clock, true)
      frames(1000)
      expect(state()).toEqual([[], true])
    } finally { shipDrive.seated = false }
    // Out of it, walking with gravity off: the outline again (lit long enough that nothing lingers into the next test).
    frames(1000)
    expect(state()).toEqual([['near'], false])
  })

  it('a well out of reach with gravity off lights nothing', () => {
    world(start, [boxes('Floor', 'all', [FLOOR]), [0, -1, 0]])
    walk(false)
    const x = start.x + 60n > (start.x | 4095n) ? start.x - 60n : start.x + 60n
    wellField.set([{ key: 'far', at: { ...start, x }, plane: plane(), cores: 1, strength: 1 }], clock, true)
    frames(1000)
    expect(state()).toEqual([[], true])
  })

  it('out of WALK, nothing would pull you: none', () => {
    world(start, [boxes('Floor', 'all', [FLOOR]), [0, -1, 0]])
    walk(false)
    wellField.set([{ key: 'near', at: { ...start, y: start.y + 14n }, plane: plane(), cores: 1, strength: 1 }], clock, true)
    frames(500)
    expect(state()).toEqual([['near'], false])
    useWalk.getState().exit()
    frames(800)
    expect(state()).toEqual([[], true])
  })
})

describe('gravity off escapes (§8.12.7)', () => {
  it('turned off under a well, the wells let go at once: nothing pulls, and the up eases home', () => {
    world(start, [boxes('Floor', 'all', [FLOOR]), [0, -1, 0]])
    walk(true)
    wellAbove(6)
    frames(3000)
    expect(wellHold.active).toBe(true)
    useWalk.getState().setGravity(false)
    frame(16)
    expect(wellHold.active).toBe(false)
    const at = { ...useCyberspace.getState().cursor }
    frames(2000)
    // Floating where it was: no pull moves it.
    expect(rel(at)).toEqual([0, 0, 0])
    expect(wellView.turned).toBe(false)
    expect(wellWalker.up[1]).toBe(1)
  })

  it('over the void, a well in reach keeps gravity on: its core is ground to fall onto', () => {
    world(start)
    wellAbove(6)
    walk(true)
    frames(3000)
    expect(useWalk.getState().gravity).toBe(true)
    expect(wellHold.active).toBe(true)
    expect(wellWalker.grounded).toBe(true)
  })

  it('the first WALK of a page load, over the void: the well takes the walker and gravity stays on', () => {
    world(start)
    wellAbove(6)
    // As a page loads it: no frame under a well yet, so the field's clock has never run.
    wellField.io[NOW] = 0
    useWalk.getState().setGravity(true)
    useWalk.getState().enter()
    expect(useWalk.getState().gravity).toBe(true)
    frames(3000)
    expect(useWalk.getState().gravity).toBe(true)
    expect(wellHold.active).toBe(true)
    expect(wellWalker.onCore).toBe(true)
  })

  it('a well placed while out of WALK, over the void: WALK again and it takes the walker', () => {
    world(start)
    wellAbove(6)
    walk(true)
    frames(200)
    useWalk.getState().exit()
    wellField.clear()
    useCyberspace.setState({ position: { ...start }, cursor: { ...start } })
    clock += 60_000
    wellAbove(6)
    useWalk.getState().setGravity(true)
    useWalk.getState().enter()
    expect(useWalk.getState().gravity).toBe(true)
    frames(3000)
    expect(wellHold.active).toBe(true)
  })

  it('the first WALK of a page load with no well in reach: gravity goes off as it always has', () => {
    world(start)
    wellAbove(40)
    wellField.io[NOW] = 0
    walk(true)
    frames(600)
    expect(useWalk.getState().gravity).toBe(false)
  })

  it('over the void with no well in reach, gravity goes off as it always has', () => {
    world(start)
    wellAbove(40)
    walk(true)
    frames(600)
    expect(useWalk.getState().gravity).toBe(false)
    expect(wellHold.active).toBe(false)
  })

  it('with no well in reach, under gravity, the walk is the walk as it was', () => {
    world(start, [boxes('Floor', 'all', [FLOOR]), [0, -1, 0]])
    walk(true)
    // A well whose field (radius 32) ends short of the walker.
    wellAbove(40)
    down('KeyW')
    frames(600)
    up('KeyW')
    expect(wellHold.active).toBe(false)
    expect(rel(start)[1]).toBe(0)
    expect(rel(start)[2]).toBeLessThan(-2)
  })
})

/** Random numbers from a seed, the same every run (mulberry32). */
const rng = (seed: number) => (): number => {
  seed = (seed + 0x6d2b79f5) | 0
  let t = Math.imul(seed ^ (seed >>> 15), 1 | seed)
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296
}

describe('walking away from a wall a well leans you on', () => {
  const floor: [V3, V3] = [[-40, -2, -40], [40, -1, 40]], beside: [V3, V3] = [[2, -1, -40], [12, 9, 40]], behind: [V3, V3] = [[-40, -1, 2], [40, 9, 12]]
  type Where = 'in a corner' | 'at a wall' | 'out of a corner on the diagonal'
  /** What stands there, the way you walk up to it, and how you turn to walk off. On the diagonal: about, in the view as the app leans it. */
  const place = (where: Where): { walls: Array<[V3, V3]>; to: number; leans: boolean; turn: () => void } => {
    const leans = where === 'out of a corner on the diagonal'
    return { walls: where === 'at a wall' ? [floor, behind] : [floor, beside, behind], to: where === 'at a wall' ? 180 : 135, leans, turn: () => (leans ? about() : face(0)) }
  }
  /** The view turned with the walker's up, as the app's camera follows it (scene/Scene.tsx ScreenAxes): level across it. */
  const lean = (): void => {
    const u = wellHold.active ? wellWalker.up : [0, 1, 0], f = walkFacing.forward
    const n = f.x * u[0] + f.y * u[1] + f.z * u[2]
    const x = f.x - n * u[0], y = f.y - n * u[1], z = f.z - n * u[2], l = Math.hypot(x, y, z)
    walkFacing.forward = { x: x / l, y: y / l, z: z / l }
    walkFacing.right = { x: (y * u[2] - z * u[1]) / l, y: (z * u[0] - x * u[2]) / l, z: (x * u[1] - y * u[0]) / l }
  }
  const about = (): void => { const f = walkFacing.forward, r = walkFacing.right; for (const v of [f, r]) { v.x = -v.x; v.y = -v.y; v.z = -v.z } }
  /** How far over the floor from one point to another. */
  const over = (a: V3, b: V3): number => Math.hypot(a[0] - b[0], a[2] - b[2])
  /** The well from where you start, its cores and strength: found standing still for good, 2026-12-22. */
  const wells: Array<[Where, V3, number, 1 | 2]> = [
    ['in a corner', [15, -3, 10], 2, 2], ['in a corner', [39, 8, 31], 3, 2], ['in a corner', [8, -2, 5], 2, 1], ['in a corner', [16, 1, 5], 2, 1],
    ['in a corner', [27, 23, 20], 2, 2], ['in a corner', [52, -15, 6], 3, 1], ['in a corner', [38, -34, 10], 2, 1],
    ['at a wall', [46, -16, 9], 2, 1], ['at a wall', [23, 4, 3], 1, 1], ['at a wall', [26, -5, 7], 1, 1], ['at a wall', [64, -2, 6], 3, 1],
    // Both walls together outdo the floor's grip, neither alone does.
    ['out of a corner on the diagonal', [11, 1, 11], 1, 2], ['out of a corner on the diagonal', [9, -1, 9], 1, 2], ['out of a corner on the diagonal', [8, -1, 8], 1, 2],
    ['out of a corner on the diagonal', [8, 1, 8], 1, 1], ['out of a corner on the diagonal', [6, -1, 6], 1, 1], ['out of a corner on the diagonal', [5, -1, 5], 1, 1],
  ]
  for (const [where, w, cores, strength] of wells) it(`${where}, ${cores} cores at ${strength}x at ${w.join(', ')}: you get away`, async () => {
    const { walls, to, leans, turn } = place(where)
    const go = (ms: number): void => { for (let t = 0; t < ms; t += 16) { if (leans) lean(); frame(16) } }
    world(start, [boxes('Walls', 'all', walls), [0, 0, 0]])
    wellField.set([{ key: 'w', at: { x: start.x + BigInt(w[0]), y: start.y + BigInt(w[1]), z: start.z + BigInt(w[2]) }, plane: useCyberspace.getState().plane as 0 | 1, cores, strength }], clock, true)
    walk(true)
    // Into the corner, or back against the wall, then away.
    face(to)
    down('KeyW'); go(1200); up('KeyW'); go(600)
    const from = rel(start)
    turn()
    down('KeyW'); go(2500); up('KeyW')
    expect(over(rel(start), from)).toBeGreaterThan(leans ? 3 : 5)
  })

  // Every well of three hundred that holds a walker who walks straight off its wall (2026-12-22). Some, at strength 2, hold
  // you whatever you press: gravity off is the way out of any of them, and from outside its reach the well is done with you.
  const holds: Record<'in a corner' | 'at a wall', Array<[V3, number, 1 | 2]>> = {
    'in a corner': [
      [[3, 1, 4], 2, 2], [[2, 2, 3], 1, 2], [[16, 6, 24], 2, 2], [[4, -1, 6], 1, 2],
    ],
    'at a wall': [
      [[3, 1, 4], 2, 2], [[15, 3, 8], 3, 2], [[2, 2, 3], 1, 2], [[16, 6, 24], 2, 2], [[15, -1, 8], 2, 2], [[25, 8, 12], 2, 2],
      [[27, 6, 3], 2, 2], [[5, 1, 2], 2, 1], [[19, -2, 8], 3, 1], [[14, 2, 10], 3, 2], [[17, 1, 11], 3, 1], [[12, -1, 2], 2, 2],
      [[6, 3, 3], 2, 1], [[4, -1, 6], 1, 2], [[9, 3, 3], 2, 2], [[4, 0, 2], 1, 2], [[22, 1, 14], 2, 2], [[9, -2, 6], 2, 2],
      [[8, -1, 5], 3, 2], [[26, 4, 7], 3, 2], [[7, 2, 3], 1, 2], [[7, -1, 4], 2, 2], [[7, 2, 4], 1, 1], [[9, 1, 1], 1, 1],
      [[17, 7, 9], 2, 1], [[18, 6, 10], 2, 2], [[26, 10, 8], 3, 2], [[14, 5, 3], 2, 1], [[16, 1, 5], 2, 1], [[24, 3, 6], 3, 2],
      [[11, -1, 5], 2, 2],
    ],
  }
  for (const where of ['in a corner', 'at a wall'] as const) it(`${where}, held by a well: gravity off frees you, and on again outside its reach it leaves you be`, async () => {
    // The same walls, on a floor that goes on past any of these wells' reach.
    const long: [V3, V3] = [[-120, -2, -140], [120, -1, 40]]
    const walls = where === 'in a corner' ? [long, beside, behind] : [long, behind]
    for (const [w, cores, strength] of holds[where]) {
      const well = `the well at ${w.join(', ')}`
      walkKeysReleased(); useWalk.getState().exit(); resetFluid(); wellField.clear(); resetWellHold()
      useCyberspace.setState({ position: { ...start }, cursor: { ...start } })
      world(start, [boxes('Walls', 'all', walls), [0, 0, 0]])
      wellField.set([{ key: 'w', at: { x: start.x + BigInt(w[0]), y: start.y + BigInt(w[1]), z: start.z + BigInt(w[2]) }, plane: useCyberspace.getState().plane as 0 | 1, cores, strength }], clock, true)
      walk(true)
      await wallsBuilt()
      face(where === 'in a corner' ? 135 : 180)
      down('KeyW'); frames(1200); up('KeyW'); frames(600)
      expect(wellHold.active, well).toBe(true)
      useWalk.getState().setGravity(false)
      face(0)
      const off = rel(start)[2]
      down('KeyW'); frames(1000)
      expect(rel(start)[2], `${well} lets go`).toBeLessThan(off - 5)
      const away = (): number => Math.hypot(...rel(start).map((x, i) => x - w[i]))
      for (let t = 0; t < 20_000 && away() < 32 * cores + 2; t += 160) frames(160)
      up('KeyW'); frames(600)
      expect(away(), `clear of ${well}`).toBeGreaterThan(32 * cores + 1)
      const at = rel(start)
      useWalk.getState().setGravity(true)
      frames(4000)
      expect(wellHold.active, well).toBe(false)
      // Down onto the floor and nowhere else.
      expect(rel(start), well).toEqual([at[0], 0, at[2]])
    }
  }, 60_000)

  // The same from forty wells round you: few hold you after three seconds, each of those moves another way, and nobody is
  // ever inside a block.
  for (const [where, most] of [['in a corner', 3], ['out of a corner on the diagonal', 3]] as const) it(`twenty wells, ${where}: at most ${most} hold you, and those move another way`, async () => {
    const { walls, to, leans, turn } = place(where)
    const inside = (): boolean => {
      const c = rel(start), f = fluidState().frac, p = [c[0] + f.x, c[1] + f.y, c[2] + f.z]
      return walls.some(([lo, hi]) => p.every((x, i) => x > lo[i] + 0.01 && x < hi[i] - 0.01))
    }
    const go = (ms: number): void => { for (let t = 0; t < ms; t += 16) { if (leans) lean(); frame(16); if (inside()) throw new Error(`inside a block at ${rel(start).join(', ')}`) } }
    /** Set down afresh, up to the wall, then away from it for three seconds. Whether it held you, and where. */
    const heldBy = async (w: V3, cores: number, strength: 1 | 2): Promise<V3 | null> => {
      walkKeysReleased(); useWalk.getState().exit(); resetFluid(); wellField.clear(); resetWellHold()
      useCyberspace.setState({ position: { ...start }, cursor: { ...start } })
      world(start, [boxes('Walls', 'all', walls), [0, 0, 0]])
      wellField.set([{ key: 'w', at: { x: start.x + BigInt(w[0]), y: start.y + BigInt(w[1]), z: start.z + BigInt(w[2]) }, plane: useCyberspace.getState().plane as 0 | 1, cores, strength }], clock, true)
      walk(true)
      await wallsBuilt()
      face(to)
      down('KeyW'); go(1200); up('KeyW'); go(600)
      const from = rel(start)
      turn()
      down('KeyW'); go(3000); up('KeyW')
      return over(rel(start), from) < 2 ? rel(start) : null
    }
    let held = 0
    for (let seed = 1; seed <= 20; seed++) {
      const R = rng(5000 + seed), cores = 1 + Math.floor(R() * 3), strength = (1 + Math.floor(R() * 2)) as 1 | 2
      const d = 4 + R() * 24 * cores, v = [0.3 + R(), -0.6 + R(), 0.1 + R() * 0.6]
      // On the diagonal, as hard into the one wall as into the other.
      if (leans) v[2] = v[0]
      const m = Math.hypot(...v), w = v.map((x) => Math.round((x / m) * d)) as V3
      if (!(await heldBy(w, cores, strength))) continue
      held++
      // Out within four seconds, by walking along the wall or by jumping.
      let out = false
      for (const way of [['KeyA'], ['KeyD'], ['KeyW', 'Space']]) {
        const at = await heldBy(w, cores, strength)
        if (!at) { out = true; break }
        for (const k of way) down(k)
        for (let t = 0; t < 4000 && !out; t += 16) {
          if (way.length === 2 && t > 0 && t % 800 === 0) { up('Space'); down('Space') }
          go(16)
          const p = rel(start)
          out = Math.hypot(p[0] - at[0], p[1] - at[1], p[2] - at[2]) >= 3
        }
        for (const k of way) up(k)
        if (out) break
      }
      expect(out, `a way out, well ${seed}`).toBe(true)
    }
    expect(held).toBeLessThanOrEqual(most)
  }, 60_000)
})

describe('WALK begun without a press (a page load, or put back into MAIN)', () => {
  let read = false
  const saved = (): string | null => localStorage.getItem(GRAVITY_KEY)
  const known = wellHold.known
  /** The page as it opens MAIN: gravity as the player left it, on; the wells here not read yet. */
  function opened(): void {
    read = false
    useToast.setState({ toast: null })
    wellHold.known = () => read
    useWalk.getState().setGravity(true)
    useWalk.getState().enter({ noFall: true })
    useCyberspace.setState({ screenAxes: AXES })
  }
  /** A well as a page reads one: easing in over 2 s, to one side, so the world's gravity could throw you past it. */
  function wellHere(dx: number, dy: number, from: Position = start): void {
    wellField.set([{ key: 'w', at: { ...from, x: from.x + BigInt(dx), y: from.y + BigInt(dy) }, plane: useCyberspace.getState().plane as 0 | 1, cores: 1, strength: 1 }], clock)
  }
  /** Nothing moved from `at`, nothing fell, nothing was asked to be proved, and gravity is as you left it, with nothing said. */
  function still(at: Position = start): void {
    expect(useWalk.getState().falling).toBe(false)
    expect(rel(at)).toEqual([0, 0, 0])
    expect(posted).toHaveLength(0)
    expect(useWalk.getState().gravity).toBe(true)
    expect(saved()).toBe('on')
    expect(useToast.getState().toast?.label).not.toBe(GRAVITY_OFF_VOID.label)
  }
  /** The page in a hidden tab: time passes, timers run, no frame is drawn. */
  function hidden(ms: number): void { clock += ms; vi.advanceTimersByTime(ms) }
  function tap(code: string): void { down(code); frames(50); up(code) }
  const lower: [ShardModel, V3] = [boxes('Floor', 'all', [FLOOR]), [0, -9, 0]]
  const aside: [ShardModel, V3] = [boxes('Floor', 'all', [[[3, -1, -4], [12, 0, 4]]]), [0, -6, 0]]
  const feet: [ShardModel, V3] = [boxes('Floor', 'all', [FLOOR]), [0, -1, 0]]
  afterEach(() => { wellHold.known = known; useWalk.getState().setHardGravity(false) })

  describe('THE RULE: nobody is moved before their first press; the one exception is a well at its full strength', () => {
    const under: Array<[string, Array<[ShardModel, V3]>, Array<[ShardModel, V3]>]> = [
      ['nothing', [], []],
      ['a floor under the feet that loads later', [], [feet]],
      ['a floor lower down', [lower], [lower]],
      ['a floor lower down that loads later', [], [lower]],
      ['a shard to the side', [aside], [aside]],
      ['a shard to the side that loads later', [], [aside]],
    ]
    const wells: Array<[string, number | null]> = [['read at once', 0], ['read late', 1500], ['read after the wait', 6000], ['never read', null]]
    for (const [what, first, later] of under) for (const [when, at] of wells) for (const tab of ['seen', 'hidden first'] as const) {
      it(`${what}; the wells ${when}; the tab ${tab}; then your head moves from another device; then a well is placed`, () => {
        world(start, ...first)
        opened()
        if (at === 0) read = true
        if (tab === 'hidden first') hidden(20_000)
        const run = (ms: number, from: Position): void => { for (let t = 0; t < ms; t += 100) { if (at !== null && clock - began >= at) read = true; frames(100); still(from) } }
        const began = clock
        run(700, start)
        world(start, ...later)
        run(6500, start)
        // Another device's move, folded in: the eye goes there, and that is all.
        const there: Position = { ...start, x: start.x + 200n, y: start.y + 5n }
        useCyberspace.setState({ position: { ...there } })
        run(1500, there)
        // A well placed long after any wait, or read by a slow relay: nothing while it eases in, then it takes you.
        wellHere(6, 3, there)
        run(1700, there)
        frames(5000)
        expect(wellHold.active).toBe(true)
        expect(wellWalker.onCore).toBe(true)
        expect(useWalk.getState().gravity).toBe(true)
      })
    }

    it('Hard Mode Gravity: the same, and the first press falls', () => {
      useWalk.getState().setHardGravity(true)
      world(start)
      opened(); read = true
      frames(6000)
      still()
      tap('KeyW')
      frames(600)
      expect(useWalk.getState().falling).toBe(true)
      expect(useWalk.getState().gravity).toBe(true)
    })

    // Under half its pull at 20 from a 32 reach, the world's own gravity is the stronger there.
    for (const [side, dx, dy] of [['beside you', 20, 0], ['under you', 0, -20], ['over you', 0, 20]] as const) it(`the outer edge of a well at its full strength, ${side}: you stay, whatever loads; your first press gives you to it`, () => {
      world(start)
      opened(); read = true
      wellHere(dx, dy)
      frames(5000)
      still()
      expect(wellHold.active).toBe(false)
      world(start, feet)
      frames(1000)
      still()
      tap('KeyD')
      frames(200)
      expect(wellHold.active).toBe(true)
    })

    it('nearer in, where its pull is the stronger, it takes you', () => {
      world(start)
      opened(); read = true
      wellHere(13, 0)
      frames(1900)
      still()
      frames(400)
      expect(wellHold.active).toBe(true)
    })

    it('a page closed in the middle of a fall: opened again you are where your last step landed, and stay there', () => {
      world(start, lower)
      walk(true)
      frames(400)
      expect(useWalk.getState().falling).toBe(true)
      flushOnHide()
      useWalk.getState().exit()
      resetFluid()
      posted.length = 0
      useCyberspace.setState({ cursor: { ...useCyberspace.getState().position } })
      const at = { ...useCyberspace.getState().position }
      opened(); read = true
      frames(6000)
      still(at)
    })
  })

  it('a page loaded in a hidden tab beside a well: nothing falls, and it takes you once the page is seen', () => {
    world(start)
    opened()
    hidden(900)
    wellHere(6, 3); read = true
    hidden(60_000)
    still()
    frames(5000)
    expect(wellHold.active).toBe(true)
    expect(wellWalker.onCore).toBe(true)
  })

  it('its wells arrive late: you stay put with gravity on, then the well takes you', () => {
    world(start)
    opened()
    frames(1500)
    still()
    wellHere(6, 3); read = true
    frames(1500)
    // Still easing in: it has not let the world's gravity have you.
    still()
    frames(4000)
    expect(wellHold.active).toBe(true)
    expect(wellWalker.onCore).toBe(true)
  })

  for (const code of ['KeyW', 'Space']) it(`the first press (${code}) starts the fall to a floor lower down`, () => {
    world(start, lower)
    opened(); read = true
    frames(3000)
    still()
    tap(code)
    frames(200)
    expect(useWalk.getState().falling).toBe(true)
    frames(2500)
    expect(rel(start)[1]).toBe(-8)
    expect(useWalk.getState().gravity).toBe(true)
  })

  it('the first press over nothing, the wells read: gravity goes off, is kept off and is said, as ever', () => {
    world(start)
    opened(); read = true
    frames(3000)
    still()
    tap('KeyW')
    frames(200)
    expect(useWalk.getState().gravity).toBe(false)
    expect(saved()).toBe('off')
    expect(useToast.getState().toast?.label).toBe(GRAVITY_OFF_VOID.label)
  })

  it('the first press over nothing before the wells are read: held a moment, then the well takes you', () => {
    world(start)
    opened()
    frames(300)
    tap('KeyW')
    frames(1000)
    expect(useWalk.getState().gravity).toBe(true)
    expect(useWalk.getState().falling).toBe(false)
    wellHere(6, 3); read = true
    frames(5000)
    expect(wellHold.active).toBe(true)
    expect(useWalk.getState().gravity).toBe(true)
  })

  it('the first press over nothing, and the wells never read: gravity goes off once the wait is up', () => {
    world(start)
    opened()
    frames(300)
    tap('KeyW')
    frames(WELLS_WAIT_MS - 600)
    expect(useWalk.getState().gravity).toBe(true)
    frames(800)
    expect(useWalk.getState().gravity).toBe(false)
    expect(saved()).toBe('off')
  })

  it('a press beside a shard, no floor below: the wells are asked before gravity goes off in the air too', () => {
    world(start, aside)
    opened()
    frames(300)
    tap('Space')
    frames(1500)
    expect(useWalk.getState().gravity).toBe(true)
  })

  it('switched off by you before anything else: off, and kept', () => {
    world(start)
    opened()
    frames(300)
    useWalk.getState().setGravity(false)
    expect(saved()).toBe('off')
    wellHere(6, 3); read = true
    frames(3000)
    expect(useWalk.getState().gravity).toBe(false)
    expect(wellHold.active).toBe(false)
  })

  it('once you have pressed, a well easing in takes hold as it always has', () => {
    world(start, feet)
    opened(); read = true
    frames(300)
    tap('KeyW')
    frames(6000)
    expect(wellHold.opening).toBeNull()
    wellHere(0, 6)
    frames(300)
    expect(wellHold.active).toBe(true)
  })

  it('WALK begun by your own press waits for nothing, and gravity going off there is kept', () => {
    world(start)
    wellHold.known = () => false
    useWalk.getState().setGravity(true)
    useWalk.getState().enter()
    expect(useWalk.getState().gravity).toBe(false)
    expect(saved()).toBe('off')
    expect(useToast.getState().toast?.label).toBe(GRAVITY_OFF_VOID.label)
  })
})

describe('static grip on blocks (owner, 2026-12-19: "under a certain threshold I shouldn\'t be moving because I\'m standing solid on ground")', () => {
  /** One 1-core well (radius 32) `dx` gibsons along +X from the start, level with the walker, applied at once. */
  function wellBeside(dx: number, strength = 1): Position {
    const at = { x: start.x + BigInt(dx), y: start.y, z: start.z }
    expect(sameRoom(at, start)).toBe(true)
    wellField.set([{ key: 'w', at, plane: useCyberspace.getState().plane as 0 | 1, cores: 1, strength }], clock, true)
    return at
  }
  /** Where the walker's feet are, gibsons from the start: its gibson and the point in it. */
  const feet = (): V3 => {
    const r = rel(start)
    const f = fluidState().frac
    return [r[0] + f.x, r[1] + f.y, r[2] + f.z]
  }

  it('standing on the floor half the radius out from a 1x well: held, not moved along the floor at all over 10 s', () => {
    world(start, [boxes('Floor', 'all', [FLOOR]), [0, -1, 0]])
    walk(true)
    wellBeside(16)
    frames(250)
    expect(wellHold.active).toBe(true)
    expect(wellWalker.grounded).toBe(true)
    // Not even while settling onto the floor as the well takes hold: never a hair along it.
    expect(Math.abs(feet()[0])).toBeLessThan(1e-9)
    const was = feet()
    for (let t = 0; t < 10_000; t += 250) {
      frames(250)
      expect(Math.abs(feet()[0])).toBeLessThan(1e-9)
      expect(Math.abs(feet()[2])).toBeLessThan(1e-9)
    }
    expect(wellWalker.grounded).toBe(true)
    expect(wellWalker.sliding).toBe(false)
    expect(rel(start)).toEqual([0, 0, 0])
    const now = feet()
    for (let i = 0; i < 3; i++) expect(Math.abs(now[i] - was[i])).toBeLessThan(1e-9)
  })

  it('standing on the floor 0.15 of the radius out: pulled to the core', () => {
    world(start, [boxes('Floor', 'all', [FLOOR]), [0, -1, 0]])
    walk(true)
    wellBeside(5)
    frames(3000)
    expect(wellHold.active).toBe(true)
    // At the core: about a core radius (1) from its centre, 5 gibsons along +X.
    expect(feet()[0]).toBeGreaterThan(3.5)
    expect(rel(start)[0]).toBeGreaterThanOrEqual(3)
  })
})

import { footstepDue, readFootstepFrame, resetFootsteps } from '../footsteps'
import { fluidFeetFalling } from '../walkFluid'
import { DOUBLE_JUMP_SPEED, GRAVITY_KEY } from '../walkGravity'

/** The walker's speed along its own up (away from the pull), gibsons a second at zoom 0. */
function upSpeed(): number {
  const v = fluidState().v
  const u = wellWalker.up
  return v.x * u[0] + v.y * u[1] + v.z * u[2]
}
function tapJump(): void { down('Space'); up('Space') }

describe('jumping in a well with gravity on (owner, 2026-12-18: "double jump doesnt work in a gravity well")', () => {
  it('JUMP from the core, then JUMP in the air: a double jump along up, away from the pull, once until standing again', () => {
    world(start, [boxes('Floor', 'all', [FLOOR]), [0, -1, 0]])
    walk(true)
    wellAbove(6)
    frames(3000)
    expect(wellWalker.grounded).toBe(true)
    tapJump()
    frame(16)
    expect(wellWalker.grounded).toBe(false)
    // Past the jump's top, falling back toward the core.
    frames(400)
    expect(wellWalker.grounded).toBe(false)
    expect(upSpeed()).toBeLessThan(DOUBLE_JUMP_SPEED)
    tapJump()
    expect(upSpeed()).toBeCloseTo(DOUBLE_JUMP_SPEED, 6)
    // Spent: a third press in the air does nothing.
    frames(48)
    const after = upSpeed()
    tapJump()
    expect(upSpeed()).toBeCloseTo(after, 9)
    // Standing again, it is back.
    frames(4000)
    expect(wellWalker.grounded).toBe(true)
    tapJump()
    frames(400)
    expect(wellWalker.grounded).toBe(false)
    tapJump()
    expect(upSpeed()).toBeCloseTo(DOUBLE_JUMP_SPEED, 6)
  })

  it('used in the air, it is not given back by the field letting go and taking hold again: only by standing', () => {
    world(start, [boxes('Floor', 'all', [FLOOR]), [0, -1, 0]])
    walk(true)
    const at = wellAbove(6)
    frames(3000)
    tapJump()
    frames(400)
    tapJump()
    expect(upSpeed()).toBeCloseTo(DOUBLE_JUMP_SPEED, 6)
    // The well gone mid-air: a fall under the world's gravity; back a moment later, still in the air: taken hold again.
    wellField.clear()
    frame(16)
    expect(wellHold.active).toBe(false)
    wellField.set([{ key: 'w', at, plane: useCyberspace.getState().plane as 0 | 1, cores: 1, strength: 1 }], clock, true)
    frame(16)
    expect(wellHold.active).toBe(true)
    expect(wellWalker.grounded).toBe(false)
    const before = upSpeed()
    tapJump()
    expect(upSpeed()).toBeCloseTo(before, 9)
    // Standing on the core again: back.
    frames(4000)
    expect(wellWalker.grounded).toBe(true)
    tapJump()
    frames(400)
    tapJump()
    expect(upSpeed()).toBeCloseTo(DOUBLE_JUMP_SPEED, 6)
  })

  it('a double jump never lowers a faster rise', () => {
    world(start, [boxes('Floor', 'all', [FLOOR]), [0, -1, 0]])
    walk(true)
    wellAbove(6)
    frames(3000)
    tapJump()
    frame(16)
    const rising = upSpeed()
    expect(rising).toBeGreaterThan(DOUBLE_JUMP_SPEED)
    tapJump()
    expect(upSpeed()).toBeCloseTo(rising, 9)
  })
})

describe('footsteps in a well (owner, 2026-12-18: "footsteps play while moving in the air")', () => {
  beforeEach(() => { resetFootsteps() })
  it('walking on the core is on foot; floating in the field, or in a jump\'s air, is not', () => {
    world(start, [boxes('Floor', 'all', [FLOOR]), [0, -1, 0]])
    walk(true)
    wellAbove(6)
    // Taken off the floor and carried up to the core: floating, never on foot.
    let floated = 0
    for (let t = 0; t < 3000; t += 16) {
      frame(16)
      if (wellHold.active && !wellWalker.grounded) { floated++; expect(readFootstepFrame(clock).onFoot).toBe(false) }
    }
    expect(floated).toBeGreaterThan(0)
    expect(wellWalker.grounded).toBe(true)
    // Walking on the core: on foot, moving.
    down('KeyW')
    frames(600)
    const walking = readFootstepFrame(clock)
    expect(walking.onFoot).toBe(true)
    expect(walking.moving).toBe(true)
    // Jumped, still walking: in the air, no footsteps.
    tapJump()
    frame(16)
    expect(wellWalker.grounded).toBe(false)
    expect(readFootstepFrame(clock).onFoot).toBe(false)
    up('KeyW')
  })

  it('a plain fall with no input, in a well\'s pull or under the world\'s gravity, never sounds a footstep', () => {
    // Under the world's gravity: dropped from 12 gibsons over a floor, nothing pressed, all the way down.
    world(start, [boxes('Floor', 'all', [[[-40, -13, -40], [40, -12, 40]]]), [0, 0, 0]])
    walk(true)
    let due = 0
    let fell = 0
    const st = { walked: 5, movedAt: -Infinity }
    for (let t = 0; t < 3000; t += 16) {
      frame(16)
      if (useWalk.getState().falling) fell++
      if (footstepDue(st, readFootstepFrame(clock), clock)) due++
    }
    expect(fell).toBeGreaterThan(0)
    expect(rel(start)[1]).toBeLessThan(-5)
    expect(due).toBe(0)
    // Into a well's pull from there, off to one side, still nothing pressed: carried across and onto the core in silence.
    const at = { x: start.x + 6n, y: start.y - 6n, z: start.z + 2n }
    wellField.set([{ key: 'w', at, plane: useCyberspace.getState().plane as 0 | 1, cores: 1, strength: 1 }], clock, true)
    let held = 0
    for (let t = 0; t < 3000; t += 16) {
      frame(16)
      if (wellHold.active) held++
      if (footstepDue(st, readFootstepFrame(clock), clock)) due++
    }
    expect(held).toBeGreaterThan(0)
    expect(due).toBe(0)
  })
})

describe('footsteps on plain ground, fluid WALK (review of #1345)', () => {
  beforeEach(() => { resetFootsteps() })
  /** One frame as the rig runs it: the walk, the fall, the feet on the ground (groundFluid), then the footstep. */
  function rigFrame(): void {
    frame(16)
    groundFluid(clock)
  }
  /** Walk away (-Z) for `ms` with W held, counting the footsteps due. */
  function stepsWalking(ms: number): { due: number; dropped: number } {
    const st = { walked: 5, movedAt: -Infinity }
    let due = 0
    let dropped = 0
    down('KeyW')
    for (let t = 0; t < ms; t += 16) {
      rigFrame()
      // Read once a frame, as the rig reads it (the frame's time measures the walk).
      const f = readFootstepFrame(clock)
      if (fluidFeetFalling()) dropped++
      if (footstepDue(st, f, clock)) due++
    }
    up('KeyW')
    return { due, dropped }
  }

  it('flat ground: a footstep every STRIDE_STEPS walked', () => {
    world(start, [boxes('Floor', 'all', [FLOOR]), [0, -1, 0]])
    walk(true)
    for (let t = 0; t < 500; t += 16) rigFrame()
    resetFootsteps()
    const from = rel(start)
    const { due } = stepsWalking(2000)
    const walked = Math.abs(rel(start)[2] - from[2])
    expect(walked).toBeGreaterThan(10)
    // The first footstep sounds at once, then one per STRIDE_STEPS (5) gibsons.
    expect(due).toBeGreaterThanOrEqual(Math.floor(walked / 5))
    expect(due).toBeLessThanOrEqual(Math.ceil(walked / 5) + 1)
  })

  it('down one-gibson stairs: the same cadence, no extra footstep on each landing', () => {
    // A flat top behind the start, then a stair down every 2 gibsons away (-Z), one gibson each.
    const stairs: Array<[V3, V3]> = [[[-40, -60, 0], [40, 0, 40]]]
    for (let k = 0; k < 30; k++) stairs.push([[-40, -60, -(k + 1) * 2], [40, -k, -k * 2]])
    world(start, [boxes('Stairs', 'all', stairs), [0, -1, 0]])
    walk(true)
    for (let t = 0; t < 500; t += 16) rigFrame()
    resetFootsteps()
    const from = rel(start)
    const { due, dropped } = stepsWalking(2000)
    const now = rel(start)
    const walked = Math.abs(now[2] - from[2])
    // Down several stairs, the feet in the air between them (the in-air path is the one walked).
    expect(from[1] - now[1]).toBeGreaterThanOrEqual(3)
    expect(dropped).toBeGreaterThan(0)
    expect(due).toBeGreaterThanOrEqual(Math.floor(walked / 5))
    expect(due).toBeLessThanOrEqual(Math.ceil(walked / 5) + 1)
  })

  it('a plain fall with no input onto plain ground is silent, landing included', () => {
    world(start, [boxes('Floor', 'all', [[[-40, -9, -40], [40, -8, 40]]]), [0, 0, 0]])
    walk(true)
    const st = { walked: 5, movedAt: -Infinity }
    let due = 0
    for (let t = 0; t < 3000; t += 16) {
      rigFrame()
      if (footstepDue(st, readFootstepFrame(clock), clock)) due++
    }
    expect(rel(start)[1]).toBeLessThan(-5)
    expect(due).toBe(0)
  })
})

describe('no allocation in the walk\'s substep under the wells', () => {
  const post = <T>(sess: inspector.Session, method: string, params?: object): Promise<T> =>
    new Promise((resolve, reject) => { sess.post(method, params as never, (e, r) => (e ? reject(e) : resolve(r as T))) })
  interface SampledNode { selfSize: number; children: SampledNode[]; callFrame: { functionName: string } }
  /**
   * What the substeps allocated in KB, by V8's sampling heap profiler, collected or not (as lib/gravityWell
   * wellPhysics.test.ts): only what was allocated under wellSubstepsForTest. The profiler also samples its own
   * answer (some 32 KB) and whatever else the process runs meanwhile (the chain's checks), which made the whole
   * count swing from about 35 KB to over 100 KB between runs with the substeps' own share at nothing.
   *
   * So that it can never pass on a frame it did not find: the call ends with a marker (wellMarker) allocating a large
   * array inside that frame, which must be seen there, and whose own share is left out of the count.
   */
  let marker: number[] = []
  function wellMarker(): void { marker = new Array<number>(16_384).fill(0) }
  async function allocatedKb(fn: () => void): Promise<number> {
    const sess = new inspector.Session()
    sess.connect()
    try {
      await post(sess, 'HeapProfiler.startSampling', { samplingInterval: 256, includeObjectsCollectedByMajorGC: true, includeObjectsCollectedByMinorGC: true })
      fn()
      const { profile } = await post<{ profile: { head: SampledNode } }>(sess, 'HeapProfiler.stopSampling')
      let seen = 0
      const total = (n: SampledNode): number => n.selfSize + n.children.reduce((t, c) => t + total(c), 0)
      const under = (n: SampledNode, inside: boolean): number => {
        if (inside && n.callFrame.functionName === 'wellMarker') { seen += total(n); return 0 }
        const here = inside || n.callFrame.functionName === 'wellSubstepsForTest'
        return (here ? n.selfSize : 0) + n.children.reduce((t, c) => t + under(c, here), 0)
      }
      const kb = under(profile.head, false) / 1024
      // The marker's array (16,384 slots, some 128 KB) was found inside wellSubstepsForTest: the frame was seen.
      expect(seen / 1024).toBeGreaterThan(64)
      expect(marker).toHaveLength(16_384)
      return kb
    } finally { sess.disconnect() }
  }
  /** Ten thousand substeps, the glue round the wells' step included (walkFluid.ts wellSubstep), after a warm-up. */
  async function substepsKb(): Promise<number> {
    wellSubstepsForTest(20_000, 4, clock)
    return allocatedKb(() => wellSubstepsForTest(10_000, 4, clock + 80_000, wellMarker))
  }

  it('standing on a core: ten thousand substeps allocate next to nothing', async () => {
    world(start, [boxes('Floor', 'all', [FLOOR]), [0, -1, 0]])
    walk(true)
    wellAbove(6)
    frames(3000)
    expect(wellHold.active).toBe(true)
    expect(wellWalker.grounded).toBe(true)
    expect(await afterFirst(substepsKb, 64)).toBeLessThan(64)
    expect(wellWalker.grounded).toBe(true)
  })

  it('pressed onto a held face (a well under the floor): the faces kept and the crossing known, allocating next to nothing', async () => {
    world(start, [boxes('Floor', 'all', [FLOOR]), [0, -1, 0]])
    walk(true)
    wellAbove(-6)
    frames(3000)
    expect(wellHold.active).toBe(true)
    expect(wellWalker.grounded).toBe(true)
    expect(await afterFirst(substepsKb, 64)).toBeLessThan(64)
    expect(rel(start)).toEqual([0, 0, 0])
  })
})
