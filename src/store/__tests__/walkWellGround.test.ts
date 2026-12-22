/**
 * walkWellGround.test.ts - walking plain ground near a gravity well (owner, 2026-12-20: "I'm having significant trouble
 * walking with gravity on a normal landscape-kit surface when I get near a gravity well. the geometry is blocking me
 * ... even if the gravity well alters which way is up, I should be able to step-up on a mostly-flat plane").
 *
 * The ground is authored (fixtures/wellGround.ts): slopes, a seam and steps of one and two gibsons, as tiles have. No kit
 * piece is ever a fixture. Each walk holds W toward a well, walking and running, from both sides and at an angle; what
 * the walk does with no well is measured beside it, and one such path is held to the path recorded before wells had steps.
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

// The same spawn each run, in the middle of its 2^12 region: a well does not reach over that grid's lines (wellField.ts
// setAnchor), so from a random spawn within 32 gibsons of one, a core on the far side let the walker go.
import '../../test/steadySpawn'
import { createHash } from 'node:crypto'
import { useCyberspace } from '../useCyberspace'
import { tickFall, tickRide, useWalk } from '../useWalk'
import { useShards } from '../useShards'
import { useWorkshop } from '../useWorkshop'
import { clearWalls } from '../walkWalls'
import { fluidState, footHeight, groundFluid, resetFluid, tickFluid } from '../walkFluid'
import { useFluidWalk } from '../fluidSwitch'
import { walkFacing, walkGlide } from '../../lib/walkEye'
import { useCalibration } from '../../lib/calibration'
import { resetWalkClock } from '../../lib/stallDt'
import { canonicalQuaternion, type Position } from '../../lib/space'
import { walkKeyDown, walkKeyUp, walkKeysReleased } from '../../hooks/useKeyboard'
import { resetWellHold, wellField, wellHold, wellWalker } from '../wellHold'
import { NOW } from '../../lib/gravityWell/wellField'
import { Quaternion, Vector3 } from 'three'
import { ballPlace, dotAt, nowhere, seeHere } from '../../scene/Compass3D'
import { noCompassGravity, readCompassGravity, wellChunk } from '../../scene/compassGravity'
import { swellGround, terraceGround } from '../fixtures/wellGround'
import { approach, trianglesOf, type Approach, type Walked } from '../../test/wellGroundWalk'

const worldItemsOriginal = useShards.getState().worldItems
let clock = 1_000_000
let start: Position
let shift = false
const frame = (ms = 1000 / 60): void => { clock += ms; vi.advanceTimersByTime(ms); tickRide(clock / 1000); tickFluid(clock); tickFall(clock); groundFluid(clock) }
const key = (code: string) => ({ code, ctrlKey: false, shiftKey: shift, altKey: false, metaKey: false, preventDefault: () => {} })
const down = (c: string): void => { if (c === 'ShiftLeft') shift = true; walkKeyDown(key(c)) }

async function fresh(): Promise<void> {
  posted.length = 0; shift = false
  walkKeysReleased(); useWalk.getState().exit(); useWalk.getState().setGravity(false)
  wellField.clear(); resetWellHold()
  useFluidWalk.setState({ on: true, paused: false, resumedAt: 0 })
  useShards.setState({ worldItems: worldItemsOriginal }); useWorkshop.setState({ open: false }); clearWalls()
  useCyberspace.setState({ cloudPrefs: { ...useCyberspace.getState().cloudPrefs, mode: 'off' }, scaleExp: 0, view: canonicalQuaternion() })
  resetFluid(); resetWalkClock()
}
beforeEach(async () => {
  vi.spyOn(performance, 'now').mockImplementation(() => clock)
  await fresh()
  await useCyberspace.getState().respawn(); useCyberspace.getState().cancel()
  useCalibration.setState({ cantorMsByHeight: undefined })
  start = { ...useCyberspace.getState().position }
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval'] })
})
afterEach(() => { walkKeysReleased(); useWalk.getState().exit(); walkFacing.valid = false; resetFluid(); wellField.clear(); resetWellHold(); vi.useRealTimers(); vi.restoreAllMocks() })

const GROUND = [swellGround(), terraceGround()]
const TRIS = GROUND.flatMap(trianglesOf)
const up = (code: string): void => { if (code === 'ShiftLeft') shift = false; walkKeyUp(code, shift) }

function walkTo(over: Partial<Approach> & Pick<Approach, 'to' | 'from' | 'deg' | 'well'>, run: boolean): Walked {
  return approach({ shards: GROUND.map((shard) => ({ shard, at: [0, 0, 0] })), tris: TRIS, seconds: 6, frame, now: () => clock, ...over }, () => { if (run) down('ShiftLeft'); down('KeyW') }, start)
}

describe('walking toward a well over plain ground', () => {
  // A 1-core well (it reaches 32) three gibsons over the ground at (4, 0): from the terraces' side down their steps, from the swell over the seam.
  for (const run of [false, true]) for (const deg of [0, 30, 90, 150, 180, 210, 330]) {
    it(`${run ? 'running' : 'walking'} from ${deg} degrees round, 24 gibsons off: nothing stops it`, () => {
      const w = walkTo({ to: { x: 4, z: 0 }, from: 24, deg, well: { x: 4, z: 0, over: 3, cores: 1, strength: 1 } }, run)
      expect(w.arrived).not.toBeNull()
      expect(w.stuckS).toBeLessThan(0.3)
    })
  }

  it('up the steps of one and two gibsons toward a well on the top terrace, as with no well there', () => {
    const plain = walkTo({ to: { x: 22, z: 0 }, from: 28, deg: 180, well: null }, false)
    expect(plain.arrived).not.toBeNull()
    return fresh().then(() => {
      const near = walkTo({ to: { x: 22, z: 0 }, from: 28, deg: 180, well: { x: 22, z: 0, over: 3, cores: 1, strength: 1 } }, false)
      expect(near.arrived).not.toBeNull()
      expect(near.stuckAt).toBeNull()
      expect(near.arrived!).toBeLessThan(plain.arrived! * 1.15)
    })
  })

  it('the feet stay on the ground they walk as with no well there, and the walker is not left in the air between steps', async () => {
    // Outside the inner quarter, where the pull drags it.
    const plain = walkTo({ to: { x: -8, z: 0 }, from: 22, deg: 90, seconds: 1.2, well: null }, false)
    await fresh()
    const w = walkTo({ to: { x: -8, z: 0 }, from: 22, deg: 90, seconds: 1.2, well: { x: -8, z: 0, over: 3, cores: 1, strength: 1 } }, false)
    expect(w.airShare).toBeLessThan(0.05)
    expect(plain.floatMost).toBeGreaterThan(0)
    expect(w.floatMost).toBeLessThan(plain.floatMost + 0.1)
  })

  it('stopped on a slope outside the inner quarter, it stands still: the grip of #1357 holds on this ground too', () => {
    walkTo({ to: { x: -8, z: 0 }, from: 18, deg: 90, seconds: 0.4, well: { x: -8, z: 0, over: 1, cores: 1, strength: 1 } }, false)
    up('KeyW')
    for (let i = 0; i < 60; i++) frame()
    expect(wellHold.active).toBe(true)
    expect(wellWalker.grounded).toBe(true)
    const c = { ...useCyberspace.getState().cursor }
    const f = { ...fluidState().frac }
    for (let i = 0; i < 600; i++) frame()
    expect(useCyberspace.getState().cursor).toEqual(c)
    for (const a of ['x', 'y', 'z'] as const) expect(Math.abs(fluidState().frac[a] - f[a])).toBeLessThan(1e-9)
  })
})

describe('the compass while you go round a well (owner, 2026-12-20: "the position of the gravity well and myself in the 3d compass jumps incorrectly when i am spinning around the gravity well")', () => {
  type Cells = readonly [number, number, number]
  const DIRS = { x: new Vector3(1, 0, 0), y: new Vector3(0, 1, 0), z: new Vector3(0, 0, 1) }
  const GIBSON = dotAt([1, 0, 0], DIRS, new Vector3()).distanceTo(dotAt([0, 0, 0], DIRS, new Vector3()))
  /**
   * Come to a 1-core well at the cell `cell` of its chunk from `from` gibsons off it, looking at the compass all the way,
   * then twice round it: the most you moved in the cube in one frame, how near your dot came to the ball, and how far the
   * ball was at most from the well's own place in its chunk, all in gibsons.
   */
  function round(cell: Cells, from: Cells): { you: number; near: number; ball: number; turned: number; cameFrom: boolean } {
    useWalk.getState().exit(); resetFluid(); resetWalkClock(); wellField.clear(); resetWellHold()
    useShards.setState({ worldItems: () => [] })
    const plane = useCyberspace.getState().plane as 0 | 1
    const at = { x: (start.x & ~31n) + BigInt(cell[0]), y: (start.y & ~31n) + BigInt(cell[1]), z: (start.z & ~31n) + BigInt(cell[2]) }
    const begin = { x: at.x + BigInt(from[0]), y: at.y + BigInt(from[1]), z: at.z + BigInt(from[2]) }
    // WALK begins where you are.
    useCyberspace.setState({ position: { ...begin }, cursor: { ...begin } })
    wellField.set([{ key: 'w', at, plane, cores: 1, strength: 1 }], clock, true)
    // The field's clock as a frame before would have left it: WALK is entered over nothing, and asks whether a well reaches.
    wellField.io[NOW] = clock
    useWalk.getState().setGravity(true)
    useWalk.getState().enter()
    // Along the axis whose border is near, or x.
    const fwd = cell[2] !== 16 && cell[0] === 16 ? new Vector3(0, 0, 1) : new Vector3(1, 0, 0)
    const was = new Vector3(0, 1, 0)
    const now = new Vector3()
    const turn = new Quaternion()
    const right = new Vector3()
    const steer = (): void => {
      now.fromArray(wellWalker.up)
      fwd.applyQuaternion(turn.setFromUnitVectors(was, now))
      was.copy(now)
      right.crossVectors(fwd, now)
      walkFacing.forward = { x: fwd.x, y: fwd.y, z: fwd.z }
      walkFacing.right = { x: right.x, y: right.y, z: right.z }
      walkFacing.valid = true
    }
    const here = nowhere()
    // As you came: in the chunk you began in.
    seeHere(here, begin)
    const cameFrom = here.low!.x !== (at.x & ~31n) || here.low!.y !== (at.y & ~31n) || here.low!.z !== (at.z & ~31n)
    for (let i = 0; i < 600 && (i < 150 || !wellWalker.onCore); i++) { frame(); steer(); seeHere(here, useCyberspace.getState().cursor, wellChunk) }
    expect(wellWalker.onCore).toBe(true)
    down('KeyW')
    const g = noCompassGravity()
    const you = [new Vector3(), new Vector3()], ball = new Vector3(), well = dotAt(cell, DIRS, new Vector3())
    const most = { you: 0, near: Infinity, ball: 0, turned: 0, cameFrom }
    for (let i = 0; i < 240; i++) {
      const before = now.clone()
      frame(); steer()
      seeHere(here, useCyberspace.getState().cursor, wellChunk)
      readCompassGravity(g)
      expect(g.balls).toBe(1)
      dotAt([0, 1, 2].map((c) => here.cell[c] + g.point[c]), DIRS, you[i & 1])
      ballPlace(g, 0, DIRS, true, here.cell, ball)
      most.turned += before.angleTo(now)
      most.near = Math.min(most.near, ball.distanceTo(you[i & 1]) / GIBSON)
      most.ball = Math.max(most.ball, ball.distanceTo(well) / GIBSON)
      if (i > 0) most.you = Math.max(most.you, you[0].distanceTo(you[1]) / GIBSON)
    }
    up('KeyW')
    return most
  }
  const smooth = (m: ReturnType<typeof round>, what: string): void => {
    expect(m.turned, what).toBeGreaterThan(4 * Math.PI)
    // Walking pace is 0.16 of a gibson a frame.
    expect(m.you, what).toBeLessThan(0.25)
    // The ball at the well's own place all the way round, and your dot on its core's surface, a gibson off.
    expect(m.ball, what).toBeLessThan(1e-6)
    expect(m.near, what).toBeGreaterThan(0.99)
  }

  it('in the middle of a chunk: you move smoothly round it, never a gibson at a time, and the well stands still', () => {
    smooth(round([16, 16, 16], [0, 3, 0]), 'middle')
  })

  for (const [axis, name] of ['x', 'y', 'z'].entries()) {
    it(`its core on either side of a chunk's border on ${name}, come to from either side: neither jumps, all the way round`, () => {
      let crossed = 0
      for (const cell of [0, 1, 2, 3, 5, 26, 28, 29, 30, 31]) for (const side of [-6, 6]) {
        const c = [16, 16, 16] as [number, number, number], from = [0, 0, 0] as [number, number, number]
        c[axis] = cell; from[axis] = side
        const m = round(c, from)
        if (m.cameFrom) crossed++
        smooth(m, `${name} ${cell} from ${side}`)
      }
      // From the next chunk each time its border is between: five one side, five the other.
      expect(crossed).toBe(10)
    })
  }

  it('its core at a corner of eight chunks: the same', () => {
    for (const cell of [0, 31]) for (const side of [-3, 3]) smooth(round([cell, cell, cell], [side, side, side]), `corner ${cell} from ${side}`)
  })
})

describe('with no well, the walk is the walk as it was', () => {
  it('a recorded path over the swell, the seam and the steps, with a turn, a run and a jump: every frame identical', () => {
    const h = createHash('sha256')
    let n = 0
    const each = (t: number): void => {
      const c = useCyberspace.getState().cursor
      const s = fluidState()
      const row = [Number(c.x - start.x), Number(c.y - start.y), Number(c.z - start.z), s.frac.x, s.frac.y, s.frac.z, s.v.x, s.v.y, s.v.z, footHeight() ?? NaN, walkGlide.x, walkGlide.y, walkGlide.z]
      h.update(row.map((v) => v.toFixed(9)).join(',') + ';')
      n++
      if (Math.abs(t - 1) < 1e-9) down('Space')
      if (Math.abs(t - 1.1) < 1e-9) up('Space')
      if (Math.abs(t - 2) < 1e-9) down('ShiftLeft')
      if (Math.abs(t - 3) < 1e-9) down('KeyA')
      if (Math.abs(t - 3.5) < 1e-9) up('KeyA')
    }
    walkTo({ to: { x: 28, z: 6 }, from: 52, deg: 180, seconds: 5, well: null, each }, false)
    expect(n).toBeGreaterThan(200)
    // Recorded on v2 at a3ef2029, before a walker under a well had steps.
    expect(`${n} ${h.digest('hex').slice(0, 16)}`).toBe('282 c831feb3be5f836e')
  })
})
