/**
 * shipOrbit.test.ts - parking a ship round a gravity well, flown as WALK flies it (store/shipOrbit.ts, lib/ships/orbit.ts;
 * owner, RULED 2026-12-31, onosendai/orbits-2026-12-31/RULES.md), behind `?orbits=1`:
 *
 * - switched off: no tube, never held, and a parked ship never moves (as before);
 * - the tube: in the lowest gear only, at its size's height, in the plane of the approach, following the heading; none
 *   where its ring would pass through another well;
 * - caught and held: a perfect circle at the calm pace, lap after lap, the same at 16, 50 and 200 ms frames; no fuel; the
 *   10-minute untouched stop still stops it;
 * - leaving every way: a gear up and the afterburner (out along the nose), zero throttle and back thrust (stopped dead,
 *   held again at once in the lowest gear), the side thrusters (across the tube and out);
 * - the ship's turn (ruling 3): turned by the player it stays turned 5 minutes, then goes home over 10;
 * - a parked ship pulled (ruling 6): past the orbit's layer to the surface from anywhere in the pull, never once nobody has
 *   touched anything for 10 minutes;
 * - a wild well: the ring and the ship go with it.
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
vi.mock('../../lib/relay', async (orig) => {
  const mod = await orig<typeof import('../../lib/relay')>()
  const { offlineRelay } = await import('../../test/offlineRelay')
  return { ...mod, ...offlineRelay, publishMany: vi.fn(async () => ({ ok: true })), query: vi.fn(async () => []), queryAny: vi.fn(async () => []) }
})
// A ship is granted only on a preview host: this is one.
vi.mock('../../lib/blueprint/devGrant', async (orig) => ({ ...(await orig<typeof import('../../lib/blueprint/devGrant')>()), previewHost: () => true }))

import { useCyberspace } from '../useCyberspace'
import { useWalk } from '../useWalk'
import { useShards } from '../useShards'
import { useWorkshop } from '../useWorkshop'
import { useTerrain } from '../useTerrain'
import { useToast } from '../useToast'
import { clearWalls, wallsBuilt } from '../walkWalls'
import { fluidState, resetFluid, tickFluid } from '../walkFluid'
import { tickFall } from '../useWalk'
import { useFluidWalk } from '../fluidSwitch'
import { addWalkInputCloser } from '../walkInput'
import { walkFacing } from '../../lib/walkEye'
import { useCalibration } from '../../lib/calibration'
import { resetWalkClock } from '../../lib/stallDt'
import { canonicalQuaternion, type Position, type ViewAxes } from '../../lib/space'
import { walkKeysReleased } from '../../hooks/useKeyboard'
import { emptyInventory, withShip } from '../../lib/terrain/terrainDb'
import { BRAWLER, SAILFIN, SKIFF, type ShipKind } from '../../lib/ships/shipDef'
import { enterShip, exitShip, holdBurn, holdReverse, pushSide, setThrottle, tickShip } from '../useShip'
import { resetDownPresses } from '../downGravity'

const AXES: ViewAxes = { right: { axis: 'x', dir: 1 }, up: { axis: 'y', dir: 1 }, out: { axis: 'z', dir: 1 } }
const worldItemsOriginal = useShards.getState().worldItems
const walkCrossesOriginal = useCyberspace.getState().walkCrosses
const atHeadOriginal = useCyberspace.getState().atHead
const identityOriginal = useCyberspace.getState().identity

type V3 = [number, number, number]
function rel(start: Position, p: Position = useCyberspace.getState().cursor): V3 {
  return [Number(p.x - start.x), Number(p.y - start.y), Number(p.z - start.z)]
}

let clock = 1_000_000
let world = 0
function frame(ms = 16): void {
  clock += ms
  world += ms
  vi.advanceTimersByTime(ms)
  tickFluid(clock)
  tickFall(clock)
  tickShip(clock)
}
function frames(ms: number, each = 16): void {
  for (let t = 0; t < ms; t += each) frame(each)
}


/** Facing `deg` degrees right of -Z, `pitch` degrees up. */
function face(deg: number, pitch = 0): void {
  const r = (deg * Math.PI) / 180, p = (pitch * Math.PI) / 180
  walkFacing.forward = { x: Math.sin(r) * Math.cos(p), y: Math.sin(p), z: -Math.cos(r) * Math.cos(p) }
  // Cyberspace is left-handed (lib/space.ts): the screen's right is up x forward (facing -Z, right is -X).
  walkFacing.right = { x: -Math.cos(r), y: 0, z: -Math.sin(r) }
  walkFacing.valid = true
}

let start: Position
let closeInput = false
addWalkInputCloser(() => closeInput)

function walk(gravity = false): void {
  useWalk.getState().setGravity(gravity)
  useWalk.getState().enter()
  useCyberspace.setState({ screenAxes: AXES })
  frame(16)
}

beforeEach(async () => {
  posted.length = 0
  closeInput = false
  vi.spyOn(performance, 'now').mockImplementation(() => clock)
  walkKeysReleased()
  exitShip()
  useWalk.getState().exit()
  useWalk.getState().setGravity(false)
  useFluidWalk.setState({ on: true, paused: false, resumedAt: 0 })
  useShards.setState({ worldItems: worldItemsOriginal })
  useWorkshop.setState({ open: false })
  useTerrain.setState({ active: false, inventory: emptyInventory() })
  useToast.setState({ toast: null })
  clearWalls()
  useCyberspace.setState({ cloudPrefs: { ...useCyberspace.getState().cloudPrefs, mode: 'off' }, scaleExp: 0, view: canonicalQuaternion(), walkCrosses: walkCrossesOriginal, atHead: atHeadOriginal, identity: identityOriginal })
  await useCyberspace.getState().respawn()
  useCyberspace.getState().cancel()
  useCalibration.setState({ cantorMsByHeight: undefined })
  start = { ...useCyberspace.getState().position }
  // A full test tank each time: the empty-tank cases leave theirs dry.
  await tank(1)
  resetShipFuelForTest()
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval'] })
  resetFluid()
  resetWalkClock()
  resetDownPresses()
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
  vi.useRealTimers()
  vi.restoreAllMocks()
})

import { sameRoom } from '../../lib/gravityWell/wellRules'
import { wellField, resetWellHold } from '../wellHold'
import { setShipWellsForTest, shipTouched } from '../shipWells'
import { TANK } from '../../lib/ships/fuel'
import { kvUpdate } from '../../lib/kvStore'
import { resetShipFuelForTest, shipFuel } from '../shipFuel'
import { takeWalkTurn } from '../../lib/walkLook'
import { len } from '../../lib/fluidWalk'
import { setWildClockForTest } from '../wildClock'
import { setWildWellsSwitchForTest } from '../../lib/wildWells/switch'
import { T0_MS, type Orbit } from '../../lib/wildWells/wildWells'

beforeEach(() => { setWildWellsSwitchForTest(true); setWildClockForTest(() => world) })
afterEach(() => {
  setShipWellsForTest(true)
  wellField.clear()
  resetWellHold()
  setWildWellsSwitchForTest(null)
  setWildClockForTest(null)
})

/** A placed well of `cores`, `o` gibsons from the start, in your plane, standing already. */
function well(o: V3, cores: number): void {
  const at = { x: start.x + BigInt(o[0]), y: start.y + BigInt(o[1]), z: start.z + BigInt(o[2]) }
  expect(sameRoom(at, start)).toBe(true)
  wellField.set([{ key: 'w', at, plane: useCyberspace.getState().plane as 0 | 1, cores, strength: 1 }], clock, true)
}

/** A wild well of `cores` whose centre is `o` gibsons from the start and barely moves (a lap of 4,000 at 0.01 a second). */
function wildWell(o: V3, cores: number): void {
  const a = 4000
  const P = (2 * Math.PI * a) / 0.01
  const orbit: Orbit = { a, b: a, P, Pp: 1e15, phase: 0, sense: 1, pair: false, C: [o[0] + 0.5 - a, o[1] + 0.5, o[2] + 0.5], U0: [1, 0, 0], V0: [0, 0, 1] }
  world = T0_MS + P * 1000 * 50
  wellField.setWild([{ key: 'wild:test:0', at: { ...start }, plane: useCyberspace.getState().plane as 0 | 1, cores, strength: 1, instant: true, move: { orbit, member: 0 } }], clock)
  wellField.tick(world)
}

/** Where you are, gibsons from the start, with the part of a gibson. */
function where(): V3 {
  const r = rel(start), f = fluidState().frac
  return [r[0] + f.x, r[1] + f.y, r[2] + f.z]
}
const speed = (): number => len(fluidState().v)

/** One frame as the scene draws it: the wells' turn goes into the facing (as scene/Scene.tsx turnAbout does). */
function flown(ms = 16): void {
  frame(ms)
  const t = takeWalkTurn()
  if (!t) return
  const [x, y, z] = t.axis, c = Math.cos(t.rad), s = Math.sin(t.rad)
  for (const k of ['forward', 'right'] as const) {
    const a = walkFacing[k]
    const d = (x * a.x + y * a.y + z * a.z) * (1 - c)
    walkFacing[k] = {
      x: a.x * c + (y * a.z - z * a.y) * s + x * d,
      y: a.y * c + (z * a.x - x * a.z) * s + y * d,
      z: a.z * c + (x * a.y - y * a.x) * s + z * d,
    }
  }
}

/** In WALK, in TERRAIN, seated in `kind`. */
async function seatedIn(kind: ShipKind): Promise<void> {
  const inv = withShip({ ...emptyInventory(), counts: { 5: 4 }, hotbar: [0, 5, 0, 0, 0, 0, 0, 0, 0] }, kind, 'granted')
  useTerrain.setState({ active: true, sheet: false, inventory: { ...inv, slot: 0 } })
  walk(false)
  await wallsBuilt()
  expect(enterShip(kind)).toBe(true)
}


import { useLayers } from '../useLayers'
import { clearWalkLook, faceWalkToward } from '../../lib/walkLook'
import { orbitEasesPull, orbitHeld, orbitLookBy, orbitShip, orbitTube, setOrbitsForTest } from '../shipOrbit'
import { buildTop, distanceToRing, orbitPace, ringRadius, tubeHalfWidth, ORBIT_HOME_S, ORBIT_IDLE_S } from '../../lib/ships/orbit'

beforeEach(() => {
  setWildWellsSwitchForTest(true)
  setWildClockForTest(() => world)
  setOrbitsForTest(true)
  // A wells' turn asked in the last frame of the test before (lib/walkLook.ts walkTurnBy) is not this test's.
  clearWalkLook()
  faceWalkToward(null)
  // Long flights: the chain's proofs are never answered here, so the sync limit's pause (store/fluidSwitch.ts) is set aside.
  useLayers.setState({ walkLimits: false })
})
afterEach(() => {
  setOrbitsForTest(false)
  setShipWellsForTest(true)
  wellField.clear()
  resetWellHold()
  setWildWellsSwitchForTest(null)
  setWildClockForTest(null)
})

async function tank(left: number): Promise<void> {
  await kvUpdate(`onosendai:ship-fuel-test:${useCyberspace.getState().identity.pubkey}:sailfin`, () => JSON.stringify({ left: Math.round(left * TANK), cores: 0 }))
}

const dist = (w: V3): number => { const p = where(); return Math.hypot(p[0] - w[0], p[1] - w[1], p[2] - w[2]) }
const unitV = (): V3 => { const v = fluidState().v, s = len(v) || 1; return [v.x / s, v.y / s, v.z / s] }
const angle = (a: ArrayLike<number>, b: ArrayLike<number>): number => Math.acos(Math.max(-1, Math.min(1, a[0] * b[0] + a[1] * b[1] + a[2] * b[2])))
/** Frames of `each` ms until `cond` or `ms` pass: when it came, ms, or -1. */
function until(cond: () => boolean, ms: number, each = 16): number {
  for (let t = 0; t < ms; t += each) { flown(each); if (cond()) return t + each }
  return -1
}

/** An 8-core well (ring 27) whose ring a Sailfin flying straight ahead (-Z) from the start meets along its lane, 60 on. */
const AHEAD: V3 = [27, 0, -60]
/** One whose ring passes through the start, the lane there straight ahead: stopped on its ring. */
const BESIDE: V3 = [27, 0, 0]
const R8 = ringRadius(8)

/** Seated in a Sailfin on the ring of the well at BESIDE, stopped; then the lowest gear. Held at once. */
async function onTheRing(): Promise<void> {
  well(BESIDE, 8)
  await seatedIn(SAILFIN)
  frames(200)
  setThrottle(1)
  flown(16)
  expect(orbitHeld()).toBe(true)
}

describe('switched off', () => {
  it('no tube and never held: the lowest gear flies past a well as it always did', async () => {
    setOrbitsForTest(false)
    well(AHEAD, 8)
    await seatedIn(SAILFIN)
    setThrottle(1)
    expect(until(() => orbitHeld() || orbitTube.fade > 0, 10_000)).toBe(-1)
  })

  it('a parked ship is never moved', async () => {
    setOrbitsForTest(false)
    well([0, 0, -60], 8)
    await seatedIn(SAILFIN)
    const at = where()
    frames(10_000, 50)
    expect(where()).toEqual(at)
  })
})

describe('the tube', () => {
  it('shows in the lowest gear only, at its size\'s height, in the plane of the approach', async () => {
    well(AHEAD, 8)
    await seatedIn(SAILFIN)
    frames(600)
    expect(orbitTube.fade).toBe(0)
    setThrottle(1)
    frames(1200)
    expect(orbitTube.fade).toBeGreaterThan(0.9)
    expect(orbitTube.R).toBe(R8)
    expect(orbitTube.w).toBe(tubeHalfWidth(R8))
    // Flying level past it: the ring lies level, through its centre and the path.
    expect(Math.abs(orbitTube.n[1])).toBeGreaterThan(0.99)
    setThrottle(2)
    frames(1600)
    expect(orbitTube.fade).toBe(0)
    holdBurn(true)
    frames(1600)
    expect(orbitTube.fade).toBe(0)
  })

  it('follows the heading: climbing past the well tilts the ring with the path', async () => {
    well(AHEAD, 8)
    await seatedIn(SAILFIN)
    face(0, 20)
    setThrottle(1)
    frames(1500)
    const v = fluidState().v, n = orbitTube.n, p = where()
    const r = [p[0] - AHEAD[0], p[1] - AHEAD[1], p[2] - AHEAD[2]]
    expect(Math.abs(orbitTube.n[1])).toBeLessThan(0.97)
    // Square to the way it goes and to the line to the centre.
    expect(Math.abs(n[0] * v.x + n[1] * v.y + n[2] * v.z) / len(v)).toBeLessThan(0.05)
    expect(Math.abs(n[0] * r[0] + n[1] * r[1] + n[2] * r[2]) / Math.hypot(r[0], r[1], r[2])).toBeLessThan(0.05)
  })

  it('is not offered where its ring would pass through another well', async () => {
    well(AHEAD, 8)
    // A second well sitting on the first one's ring (as it lies level, the plane of a level path), far side.
    const at = { x: start.x + BigInt(AHEAD[0] + R8), y: start.y, z: start.z + BigInt(AHEAD[2]) }
    const plane = useCyberspace.getState().plane as 0 | 1
    const first = { key: 'w', at: { x: start.x + BigInt(AHEAD[0]), y: start.y, z: start.z + BigInt(AHEAD[2]) }, plane, cores: 8, strength: 1 }
    wellField.set([first, { key: 'w2', at, plane, cores: 4, strength: 1 }], clock, true)
    await seatedIn(SAILFIN)
    setThrottle(1)
    // Level, never; tilted by the pull onto a plane whose ring clears it, it may be.
    let level = 0, clash = 0
    for (let t = 0; t < 8000; t += 16) {
      flown(16)
      // Shown this frame (not just fading out), or held.
      if (!(orbitEasesPull() || orbitHeld()) || orbitTube.key !== 'w') continue
      if (Math.abs(orbitTube.n[1]) > 0.999) level++
      if (distanceToRing(Float64Array.of(R8, 0, 0), orbitTube.n, R8) < buildTop(4) + tubeHalfWidth(R8)) clash++
    }
    expect(level).toBe(0)
    expect(clash).toBe(0)
  })
})

describe('flying down the tube\'s line', () => {
  // Every size of well, smallest to largest, and every ship in its lowest gear (the one gear that parks): straight down
  // the line the tube shows, from three ring radii before the point where the line meets the ring, it is caught.
  for (const cores of [1, 2, 4, 8, 16, 32, 64, 128, 256]) {
    for (const kind of [SAILFIN, SKIFF, BRAWLER]) {
      it(`${cores}-core well (ring ${ringRadius(cores)}), ${kind.id} in its lowest gear: caught`, async () => {
        const R = ringRadius(cores), L = 3 * R
        // The ring's centre R to the right of the line ahead, L on: the line meets the ring along its lane, L ahead.
        const W: V3 = [R, 0, -L]
        well(W, cores)
        await seatedIn(kind)
        setThrottle(1)
        let shown = false
        const t = until(() => { shown ||= orbitTube.fade > 0; return orbitHeld() }, ((L + R) / kind.steps[1]) * 1000 * 2 + 5000, 50)
        expect(shown).toBe(true)
        expect(t).toBeGreaterThan(0)
        expect(orbitTube.R).toBe(R)
        // Held where the line meets its ring, not across it: on the circle once settled (longer, caught at a wide tube's edge).
        frames(8000, 50)
        expect(orbitHeld()).toBe(true)
        expect(Math.abs(dist(W) - R)).toBeLessThan(1e-6)
        expect(speed()).toBeCloseTo(orbitPace(R, kind.steps[1]), 6)
      })
    }
  }

  it('the tube showing, the well does not bend the ship: it flies straight down the line', async () => {
    const R = ringRadius(8), W: V3 = [R, 0, -3 * R]
    well(W, 8)
    await seatedIn(SAILFIN)
    setThrottle(1)
    let worst = 0
    until(() => { if (orbitHeld()) return true; const p = where(); worst = Math.max(worst, Math.abs(p[0]), Math.abs(p[1])); return false }, 20_000, 16)
    expect(orbitHeld()).toBe(true)
    expect(worst).toBeLessThan(0.01)
  })

  // Aimed down the line from where the tube first shows (owner, 2026-12-31: "we need a wider area where it's visible"):
  // from the moment it shows, no pull bends the ship, out to the edge and in to the ring, and it is caught.
  for (const cores of [1, 8, 64]) {
    it(`${cores}-core well: aimed down the line from where its tube first shows, flies straight and is caught`, async () => {
      const R = ringRadius(cores), L = tubeShowAt(cores) - 4
      const W: V3 = [R, 0, -L]
      well(W, cores)
      await seatedIn(SAILFIN)
      setThrottle(1)
      let a: V3 | null = null, b: V3 | null = null, worst = 0
      const t = until(() => {
        if (orbitHeld()) return true
        if (!orbitEasesPull()) return false
        const p = where()
        if (!a) a = p
        else if (!b && Math.hypot(p[0] - a[0], p[2] - a[2]) > 4) b = p
        else if (b) {
          // How far off the straight line it was on as the tube showed.
          const ux = b[0] - a[0], uz = b[2] - a[2], n = Math.hypot(ux, uz)
          worst = Math.max(worst, Math.abs(((p[0] - a[0]) * uz - (p[2] - a[2]) * ux) / n), Math.abs(p[1] - a[1]))
        }
        return false
      }, (L / SAILFIN.steps[1]) * 1000 * 2 + 5000, 16)
      expect(t).toBeGreaterThan(0)
      expect(b).not.toBeNull()
      expect(worst).toBeLessThan(0.05)
    })
  }
})

describe('caught and held', () => {
  it('flying into the tube along its lane holds the ship on a perfect circle at the calm pace, lap after lap', async () => {
    well(AHEAD, 8)
    await seatedIn(SAILFIN)
    setThrottle(1)
    expect(until(orbitHeld, 10_000)).toBeGreaterThan(0)
    frames(3000)
    const pace = orbitPace(R8, SAILFIN.steps[1])
    let worst = 0, plane = 0, slow = 0
    const y0 = where()[1]
    // One lap and a bit, at 50 ms frames.
    for (let t = 0; t < 130_000; t += 50) {
      frame(50)
      worst = Math.max(worst, Math.abs(dist(AHEAD) - R8))
      plane = Math.max(plane, Math.abs(where()[1] - y0))
      slow = Math.max(slow, Math.abs(speed() - pace))
    }
    expect(orbitHeld()).toBe(true)
    expect(worst).toBeLessThan(1e-6)
    expect(plane).toBeLessThan(1e-6)
    expect(slow).toBeLessThan(1e-6)
  })

  it('is the same circle at 16, 50 and 200 ms frames', async () => {
    const ends: V3[] = []
    for (const each of [16, 50, 200]) {
      exitShip()
      useWalk.getState().exit()
      wellField.clear()
      await useCyberspace.getState().respawn()
      useCyberspace.getState().cancel()
      start = { ...useCyberspace.getState().position }
      resetFluid()
      resetWalkClock()
      face(0)
      await onTheRing()
      frames(60_000, each)
      expect(Math.abs(dist(BESIDE) - R8)).toBeLessThan(1e-6)
      ends.push(where())
    }
    for (const e of ends.slice(1)) expect(Math.hypot(e[0] - ends[0][0], e[1] - ends[0][1], e[2] - ends[0][2])).toBeLessThan(1e-3)
  })

  it('burns no fuel (ruling 4)', async () => {
    await onTheRing()
    frames(2000)
    const g = shipFuel.gauge
    frames(30_000, 50)
    expect(orbitHeld()).toBe(true)
    expect(shipFuel.gauge).toBe(g)
  })

  it('parked, nobody touching anything: the 10-minute stop leaves the orbit be, and a turned ship is home by 15 minutes', async () => {
    await onTheRing()
    frames(3000)
    orbitLookBy(0.6, 0)
    // Nobody there from now on: no key, no finger, no mouse.
    shipTouched(clock)
    frames((ORBIT_IDLE_S + 60) * 1000, 200)
    expect(orbitHeld()).toBe(true)
    expect(speed()).toBeCloseTo(orbitPace(R8, SAILFIN.steps[1]), 6)
    expect(angle(orbitShip.nose, unitV())).toBeGreaterThan(0.4)
    frames((ORBIT_HOME_S - 60 + 10) * 1000, 200)
    frames(160)
    expect(orbitHeld()).toBe(true)
    expect(Math.abs(dist(BESIDE) - R8)).toBeLessThan(1e-6)
    expect(angle(orbitShip.nose, unitV())).toBeLessThan(2e-3)
  })

  it('the 10-minute stop still stops a ship flying near a well, not held', async () => {
    well(AHEAD, 8)
    await seatedIn(SAILFIN)
    setThrottle(2)
    shipTouched(clock)
    frames(601_000, 200)
    expect(orbitHeld()).toBe(false)
    expect(speed()).toBe(0)
  })
})

describe('leaving', () => {
  // Owner, 2026-12-31: "we need to stay in throttle stage 1 to stay in orbit it seems". The orbit carries the ship.
  for (const [what, set] of [
    ['a gear up', () => setThrottle(2)],
    ['the top gear', () => setThrottle(3)],
    ['zero throttle', () => setThrottle(0)],
    ['back thrust at zero', () => { setThrottle(0); holdReverse(true) }],
  ] as const) {
    it(`${what}: still held, carried round the ring at its calm pace, the engine silent`, async () => {
      await onTheRing()
      frames(3000)
      const pace = orbitPace(R8, SAILFIN.steps[1])
      set()
      frames(6000, 50)
      expect(orbitHeld()).toBe(true)
      expect(Math.abs(dist(BESIDE) - R8)).toBeLessThan(1e-6)
      expect(speed()).toBeCloseTo(pace, 6)
      expect(shipFlight.docked).toBe(true)
      holdReverse(false)
      setThrottle(1)
    })
  }

  it('the afterburner: out', async () => {
    await onTheRing()
    frames(2500)
    holdBurn(true)
    flown(16)
    expect(orbitHeld()).toBe(false)
    frames(1000)
    expect(speed()).toBeGreaterThan(SAILFIN.steps[3])
  })

  it('the side thrusters: across the tube and out, nose and speed as they were', async () => {
    await onTheRing()
    frames(3000)
    const nose = [walkFacing.forward.x, walkFacing.forward.y, walkFacing.forward.z]
    pushSide(1)
    const t = until(() => !orbitHeld(), 2000)
    pushSide(0)
    // Out once past the tube's edge, at the thrusters' speed.
    expect(t).toBeGreaterThan(0)
    expect(t).toBeLessThan((tubeHalfWidth(R8) / SAILFIN.thrust) * 1000 + 200)
    expect(angle([walkFacing.forward.x, walkFacing.forward.y, walkFacing.forward.z], nose)).toBeLessThan(0.1)
    // Not caught again straight away while still in the tube's edge.
    frames(300)
    expect(orbitHeld()).toBe(false)
  })
  // Owner, 2026-12-31: "if I strafe far enough out of the gravity well, I end up not being in orbit, but also not being
  // pulled, and it seems that I have to leave orbit far enough before I can get back into orbit".
  for (const [what, sign] of [['out, away from the well', 1], ['in, toward the well', -1]] as const) {
    it(`strafed ${what} past the tube and let go: the well pulls it (never left hanging), and it is held again by itself`, async () => {
      await onTheRing()
      frames(3000)
      const W = BESIDE
      pushSide(sign)
      expect(until(() => !orbitHeld(), 3000)).toBeGreaterThan(0)
      // On past the tube's edge, well clear of it.
      until(() => Math.abs(dist(W) - R8) > tubeHalfWidth(R8) + 2, 4000)
      pushSide(0)
      expect(Math.abs(dist(W) - R8)).toBeGreaterThan(tubeHalfWidth(R8))
      // Outside the tube, flying on beside it: the pull is not set aside.
      let pulled = 0, eased = 0
      const t = until(() => {
        if (orbitHeld()) return true
        if (Math.abs(dist(W) - R8) > tubeHalfWidth(R8)) { if (orbitEasesPull()) eased++; else pulled++ }
        return false
      }, 30_000)
      expect(pulled).toBeGreaterThan(0)
      expect(t).toBeGreaterThan(0)
      // Back in the lowest gear's orbit, on the ring once settled.
      frames(8000, 50)
      expect(orbitHeld()).toBe(true)
      expect(Math.abs(dist(W) - R8)).toBeLessThan(1e-6)
      void eased
    })
  }

  it('pushed out, back in the tube a moment later: held again after a second, not before', async () => {
    await onTheRing()
    frames(3000)
    pushSide(1)
    expect(until(() => !orbitHeld(), 3000)).toBeGreaterThan(0)
    pushSide(-1)
    frames(400)
    pushSide(0)
    expect(orbitHeld()).toBe(false)
    expect(until(() => orbitHeld(), 3000)).toBeGreaterThan(0)
  })
})

describe('the ship\'s turn while held (ruling 3)', () => {
  it('RIGHT SHIP while held: home now (belly to the core, nose along the lane) over 0.8 s, and the button goes', async () => {
    await onTheRing()
    frames(3000)
    orbitLookBy(1.2, 0.6)
    frames(32)
    rightShipFrame({ axis: 'y', dir: 1 })
    expect(useRightShip.getState().shows).toBe(true)
    expect(rightShip({ axis: 'y', dir: 1 })).toBe(true)
    frames(400)
    expect(angle(orbitShip.nose, unitV())).toBeGreaterThan(0.05)
    frames(600)
    expect(orbitHeld()).toBe(true)
    expect(angle(orbitShip.nose, unitV())).toBeLessThan(1e-3)
    rightShipFrame({ axis: 'y', dir: 1 })
    expect(useRightShip.getState().shows).toBe(false)
  })

  it('a drag turns the ship, which stays turned for 5 minutes, then goes home over 10', async () => {
    await onTheRing()
    frames(3000)
    expect(angle(orbitShip.nose, unitV())).toBeLessThan(1e-3)
    expect(orbitLookBy(0.6, 0)).toBe(true)
    const off = (): number => angle(orbitShip.nose, unitV())
    // Somebody is there all along (a touch that turns nothing), so the 10-minute stop never comes.
    const run = (ms: number): void => { for (let t = 0; t < ms; t += 200) { shipTouched(clock); frame(200) } }
    run(1000)
    expect(off()).toBeCloseTo(0.6, 2)
    run((ORBIT_IDLE_S - 5) * 1000)
    expect(off()).toBeCloseTo(0.6, 2)
    run((5 + ORBIT_HOME_S / 2) * 1000)
    expect(off()).toBeCloseTo(0.3, 1)
    run((ORBIT_HOME_S / 2 + 5) * 1000)
    // Home. (The nose is read as a frame begins and the way it goes as it ends: short frames to compare them.)
    frames(160)
    expect(off()).toBeLessThan(2e-3)
    expect(orbitHeld()).toBe(true)
  })

  it('not held, a drag is the view\'s as ever', async () => {
    await seatedIn(SAILFIN)
    expect(orbitLookBy(0.6, 0)).toBe(false)
  })
})

describe('ruling 6: a well pulls a ship parked at zero throttle', () => {
  // Owner, 2026-12-31: "if I'm inside the well's pull at all, I should get pulled to the surface unless I put myself into
  // orbit". The orbit's layer is no floor: only docking holds a ship there.
  it('from above its ring it drifts in, past the orbit\'s layer, and comes to rest on the surface', async () => {
    const W: V3 = [0, 0, -60]
    well(W, 8)
    await seatedIn(SAILFIN)
    let fastest = 0, closest = Infinity, crossed = false
    for (let t = 0; t < 180_000; t += 50) {
      shipTouched(clock); frame(50)
      fastest = Math.max(fastest, speed()); closest = Math.min(closest, dist(W))
      if (dist(W) < R8 - tubeHalfWidth(R8)) crossed = true
      expect(orbitHeld()).toBe(false)
    }
    expect(crossed).toBe(true)
    // Never faster than the calm pace round it, never into the core.
    expect(fastest).toBeLessThan(orbitPace(R8, SAILFIN.steps[1]) + 1e-6)
    expect(closest).toBeGreaterThan(8)
    expect(Math.abs(dist(W) - 10)).toBeLessThan(0.3)
    expect(speed()).toBeLessThan(0.05)
  })

  it('from below its ring it settles on the surface', async () => {
    const W: V3 = [0, 0, -14]
    well(W, 8)
    await seatedIn(SAILFIN)
    for (let t = 0; t < 30_000; t += 50) { shipTouched(clock); frame(50) }
    expect(Math.abs(dist(W) - 10)).toBeLessThan(0.3)
  })

  it('docked, the engine off keeps it in orbit (it never falls out of the tube)', async () => {
    await onTheRing()
    frames(3000)
    setThrottle(0)
    for (let t = 0; t < 60_000; t += 50) { shipTouched(clock); frame(50) }
    expect(orbitHeld()).toBe(true)
    expect(Math.abs(dist(BESIDE) - R8)).toBeLessThan(1e-6)
  })

  // Owner, 2026-12-31: "I can strafe inside the gravity well but I can't throttle into it". Every way it moves is kept off
  // the core alike.
  for (const [what, go, stop] of [
    ['the side thruster at zero throttle', () => pushSide(1), () => pushSide(0)],
    ['the side thruster with the throttle on', () => { setThrottle(2); pushSide(1) }, () => { pushSide(0); setThrottle(0) }],
  ] as const) {
    it(`${what} never takes it into the core`, async () => {
      await seatedIn(SAILFIN)
      const r = shipAtt.right
      const W: V3 = [Math.round(r[0] * 14), Math.round(r[1] * 14), Math.round(r[2] * 14)]
      well(W, 8)
      go()
      let closest = Infinity
      for (let t = 0; t < 15_000; t += 16) { shipTouched(clock); frame(16); closest = Math.min(closest, dist(W)) }
      stop()
      expect(closest).toBeGreaterThan(8)
    })
  }

  it('once nobody has touched anything for 10 minutes it is not moved', async () => {
    const W: V3 = [0, 0, -60]
    well(W, 8)
    await seatedIn(SAILFIN)
    shipTouched(clock - 601_000)
    const at = where()
    frames(5000, 50)
    expect(where()).toEqual(at)
  })
})

describe('a wild well', () => {
  it('a wild well barely moving: offered and held as a placed one is', async () => {
    wildWell(BESIDE, 8)
    await seatedIn(SAILFIN)
    setThrottle(1)
    flown(16)
    expect(orbitHeld()).toBe(true)
    expect(orbitTube.R).toBe(R8)
    frames(20_000, 50)
    expect(orbitHeld()).toBe(true)
    // Measured from where the core began: it has gone a fifth of a gibson since.
    expect(Math.abs(dist(BESIDE) - R8)).toBeLessThan(0.3)
  })

  it('held round a moving wild well, the ring and the ship go with it', async () => {
    // A wild well of 8 cores moving at 2 gibsons a second, its centre BESIDE the start as the test begins.
    const a = 4000, sp = 2
    const P = (2 * Math.PI * a) / sp
    const orbit: Orbit = { a, b: a, P, Pp: 1e15, phase: 0, sense: 1, pair: false, C: [BESIDE[0] + 0.5 - a, 0.5, 0.5], U0: [1, 0, 0], V0: [0, 0, 1] }
    world = T0_MS + P * 1000 * 50
    wellField.setWild([{ key: 'wild:test:0', at: { ...start }, plane: useCyberspace.getState().plane as 0 | 1, cores: 8, strength: 1, instant: true, move: { orbit, member: 0 } }], clock)
    wellField.tick(world)
    await seatedIn(SAILFIN)
    setThrottle(1)
    flown(16)
    expect(orbitHeld()).toBe(true)
    const core = new Float64Array(4)
    const off = (): number => {
      const cs = useCyberspace.getState(), f = fluidState().frac
      expect(wellField.coreFrom(wellField.slotOf('wild:test:0'), cs.cursor, cs.plane, core)).toBe(true)
      return Math.hypot(f.x - core[0], f.y - core[1], f.z - core[2])
    }
    const moved: number[] = []
    const c0 = new Float64Array(4)
    { const cs = useCyberspace.getState(); wellField.coreFrom(wellField.slotOf('wild:test:0'), cs.cursor, cs.plane, c0) }
    const startAt = { ...useCyberspace.getState().cursor }
    let worst = 0
    for (let t = 0; t < 30_000; t += 16) {
      frame(16)
      if (t > 2000) worst = Math.max(worst, Math.abs(off() - R8))
    }
    { const cs = useCyberspace.getState(); wellField.coreFrom(wellField.slotOf('wild:test:0'), cs.cursor, cs.plane, core) }
    const r = rel(startAt)
    moved.push(Math.hypot(core[0] + r[0] - c0[0], core[1] + r[1] - c0[1], core[2] + r[2] - c0[2]))
    expect(orbitHeld()).toBe(true)
    // The well went some 60 gibsons, and the ship round it stayed on its ring.
    expect(moved[0]).toBeGreaterThan(40)
    expect(worst).toBeLessThan(0.1)
  })
})


// ---------------------------------------------------------------------------
// Steering (owner, 2026-12-31: "When I got near the orbit, my controls reversed for some reason. When I tried to turn
// left, I turned right."). Cyberspace is LEFT-handed (lib/space.ts flipHandedness): the screen's right is up x forward.
// The orbit had used forward x up, the screen's left, for the ship's right while held, so a drag right turned it left
// and the side thrusters pushed the wrong way. In every state: a left input turns the ship to its own left and to the
// screen's left.

import { PerspectiveCamera, Quaternion as Q3, Vector3 } from 'three'
import { orbitCamera, unOrbitCamera } from '../../scene/orbitRoll'
import { hearOrbitForTest } from '../orbitSounds'
import { useOrbitDocked } from '../shipOrbit'
import { shipAtt, shipTurn } from '../shipAttitude'
import { shipFlight } from '../../lib/ships/flight'
import { rightShip, rightShipFrame, useRightShip } from '../rightShip'
import { beepGap, tubeHideAt, tubeShowAt, ORBIT_BEEP_FAST_S, ORBIT_BEEP_SLOW_S } from '../../lib/ships/orbit'

/** The canonical view's axes (lib/space.ts canonicalQuaternion): screen right +X, up +Y, looking along +Z (render out is -Z). */
const CANON: ViewAxes = { right: { axis: 'x', dir: 1 }, up: { axis: 'y', dir: 1 }, out: { axis: 'z', dir: -1 } }
const crossV = (a: ArrayLike<number>, b: ArrayLike<number>): V3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]]
const dotV = (a: ArrayLike<number>, b: ArrayLike<number>): number => a[0] * b[0] + a[1] * b[1] + a[2] * b[2]
/** The ship's screen-right while held, in cyberspace: up x nose (left-handed). */
const shipRight = (): V3 => crossV(orbitShip.up, orbitShip.nose)
/** The camera as the orbit draws it now (scene/orbitRoll.ts), in the canonical view. */
function drawn(): Q3 {
  const cam = new PerspectiveCamera()
  unOrbitCamera(cam)
  expect(orbitCamera(cam, CANON, new Q3(), 0)).toBe(true)
  const q = cam.quaternion.clone()
  unOrbitCamera(cam)
  return q
}
/** The way the drawn camera looks after a turn, in the camera's own frame before it: x below 0 is the screen's left. */
function onScreen(before: Q3, after: Q3): Vector3 {
  return new Vector3(0, 0, -1).applyQuaternion(after).applyQuaternion(before.clone().invert())
}

describe('steering: left turns left (owner, 2026-12-31)', () => {
  it('held: the ship\'s right is up x nose, and the drawn camera\'s right is that same way', async () => {
    await onTheRing()
    frames(3000)
    const q = drawn()
    const r = new Vector3(1, 0, 0).applyQuaternion(q)
    // Render to cyberspace in the canonical view: z flips.
    const right: V3 = [r.x, r.y, -r.z]
    expect(dotV(right, shipRight())).toBeGreaterThan(0.999)
    // And walkFacing (what the walk and the side thrusters read) agrees.
    expect(dotV([walkFacing.right.x, walkFacing.right.y, walkFacing.right.z], shipRight())).toBeGreaterThan(0.999)
  })

  for (const [what, turnFirst] of [['held, belly to the core', null], ['held, turned by the player first', [1.1, 0.5]], ['held, turned upside down first', [0, Math.PI]]] as const) {
    it(`${what}: a drag left turns the ship to its own left and to the screen's left; a drag right, right`, async () => {
      await onTheRing()
      frames(3000)
      if (turnFirst) { expect(orbitLookBy(turnFirst[0], turnFirst[1])).toBe(true); frames(32) }
      for (const sign of [-1, 1]) {
        const right = shipRight(), nose0 = [...orbitShip.nose], q0 = drawn()
        expect(orbitLookBy(sign * 0.2, 0)).toBe(true)
        flown(16)
        const moved = dotV(orbitShip.nose, right)
        expect(Math.sign(moved)).toBe(sign)
        expect(Math.abs(moved)).toBeGreaterThan(0.1)
        expect(Math.sign(onScreen(q0, drawn()).x)).toBe(sign)
        void nose0
      }
    })
  }

  it('held: a drag down tips the nose down, on screen too', async () => {
    await onTheRing()
    frames(3000)
    const up = [...orbitShip.up], q0 = drawn()
    orbitLookBy(0, 0.2)
    flown(16)
    expect(dotV(orbitShip.nose, up)).toBeLessThan(-0.1)
    expect(onScreen(q0, drawn()).y).toBeLessThan(-0.1)
  })

  it('held: the left side thruster pushes the ship to its left, out across the tube', async () => {
    await onTheRing()
    frames(3000)
    const right = shipRight(), at = where()
    pushSide(-1)
    frames(400)
    pushSide(0)
    const now = where()
    const lane = unitV()
    const d: V3 = [now[0] - at[0], now[1] - at[1], now[2] - at[2]]
    // Across the lane, not along it: to the left.
    const across = dotV(d, right) - 0 * dotV(d, lane)
    expect(across).toBeLessThan(-0.2)
  })

  it('approaching, and inside the tube before it holds: a drag is the view\'s, as in any flight (the orbit takes none)', async () => {
    well(AHEAD, 8)
    await seatedIn(SAILFIN)
    setThrottle(1)
    let shownFree = 0
    for (let t = 0; t < 4000 && !orbitHeld(); t += 16) {
      flown(16)
      if (orbitTube.fade > 0 && !orbitHeld()) { shownFree++; expect(orbitLookBy(-0.2, 0)).toBe(false) }
    }
    expect(shownFree).toBeGreaterThan(10)
  })

  it('leaving: the ship keeps the attitude it had (nothing levels it), a drag is the ship\'s own again, and left shows as left', async () => {
    await onTheRing()
    frames(3000)
    orbitLookBy(0.7, 0.3)
    frames(32)
    const nose = [...shipAtt.nose], up = [...shipAtt.up]
    holdBurn(true)
    flown(16)
    holdBurn(false)
    expect(orbitHeld()).toBe(false)
    expect(shipFlight.docked).toBe(false)
    expect(shipAtt.on).toBe(true)
    // No world up: it flies on turned as it was in the orbit.
    expect(dotV(shipAtt.up, up)).toBeGreaterThan(0.99)
    expect(dotV(shipAtt.nose, nose)).toBeGreaterThan(0.99)
    expect(orbitLookBy(-0.2, 0)).toBe(false)
    const right = [...shipAtt.right], q0 = drawn()
    shipTurn(-0.2, 0)
    expect(dotV(shipAtt.nose, right)).toBeLessThan(-0.1)
    expect(onScreen(q0, drawn()).x).toBeLessThan(0)
  })
})

describe('the tube is seen from further out, and never flickers at its edge (owner, 2026-12-31)', () => {
  it('shows from tubeShowAt and hides only past tubeHideAt, fading in and out', () => {
    expect(tubeShowAt(1)).toBe(79)
    expect(tubeShowAt(8)).toBe(108)
    expect(tubeShowAt(256)).toBe(1344)
    for (const r of [1, 8, 64, 256]) expect(tubeHideAt(r)).toBeCloseTo(1.25 * tubeShowAt(r), 9)
  })

  it('a 1-core well\'s tube shows 79 out, far outside its pull (32), and holds while you hover at the edge', async () => {
    // Facing it, 85 out: not yet; flying in it shows by 79.
    const W: V3 = [0, 0, -85]
    well(W, 1)
    await seatedIn(SAILFIN)
    setThrottle(1)
    let at = -1
    for (let t = 0; t < 3000 && at < 0; t += 16) { flown(16); if (orbitTube.fade > 0) at = dist(W) }
    expect(at).toBeGreaterThan(70)
    expect(at).toBeLessThanOrEqual(tubeShowAt(1) + 0.01)
  })

  it('turning away hides it only past 135 degrees off the well, fading over a second and a half', async () => {
    well(AHEAD, 8)
    await seatedIn(SAILFIN)
    setThrottle(1)
    frames(1500)
    expect(orbitTube.fade).toBe(1)
    // Shifting up a gear: it fades over 1.5 s, eased, not at once.
    setThrottle(2)
    frames(500)
    expect(orbitTube.fade).toBeGreaterThan(0.5)
    expect(orbitTube.fade).toBeLessThan(0.8)
    frames(1200)
    expect(orbitTube.fade).toBe(0)
  })

  it('another well\'s tube: the one showing fades out where it is, then the other fades in; a well taken away offers none', async () => {
    well(AHEAD, 8)
    await seatedIn(SAILFIN)
    setThrottle(1)
    frames(1200)
    expect(orbitTube.key).toBe('w')
    expect(orbitTube.fade).toBe(1)
    // Where its middle is, from the start (orbitTube.c is from its anchor, which moves with the ship).
    const mid = (): number[] => (['x', 'y', 'z'] as const).map((k, i) => Number(orbitTube.anchor![k] - start[k]) + orbitTube.c[i])
    const c = mid()
    // Taken away and another set down beside the way: the first fades out where it was, never jumping.
    const at = { x: start.x + 27n, y: start.y, z: start.z - 40n }
    wellField.set([{ key: 'v', at, plane: useCyberspace.getState().plane as 0 | 1, cores: 8, strength: 1 }], clock, true)
    let low = 1
    for (let t = 0; t < 1600 && orbitTube.key === 'w'; t += 16) {
      frame(16)
      if (orbitTube.key !== 'w') break
      mid().forEach((v, i) => expect(v).toBeCloseTo(c[i], 6))
      low = Math.min(low, orbitTube.fade)
    }
    expect(low).toBeLessThan(0.05)
    expect(orbitTube.key).toBe('v')
    expect(orbitTube.fade).toBeLessThan(0.1)
    frames(1100)
    expect(orbitTube.fade).toBe(1)
  })
})

describe('docked: the chip, the beep, the lock (owner, 2026-12-31)', () => {
  const sounds: Array<{ name: string; at: number; edge: number }> = []
  beforeEach(() => { sounds.length = 0; hearOrbitForTest((name) => sounds.push({ name, at: clock, edge: orbitTube.edge })) })
  afterEach(() => hearOrbitForTest(null))

  it('the beep quickens from 1.6 s where the tube first shows to 0.2 s at its edge', () => {
    expect(beepGap(1e9, 8)).toBeCloseTo(ORBIT_BEEP_SLOW_S, 9)
    expect(beepGap(0, 8)).toBeCloseTo(ORBIT_BEEP_FAST_S, 9)
    let last = Infinity
    for (let e = 80; e >= 0; e -= 5) { const g = beepGap(e, 8); expect(g).toBeLessThanOrEqual(last); last = g }
  })

  it('beeping as it closes, faster and faster; caught, the beeping stops, the lock plays once and the chip says docked', async () => {
    well(AHEAD, 8)
    await seatedIn(SAILFIN)
    expect(useOrbitDocked.getState().docked).toBe(false)
    setThrottle(1)
    expect(until(orbitHeld, 10_000)).toBeGreaterThan(0)
    expect(useOrbitDocked.getState().docked).toBe(true)
    const beeps = sounds.filter((x) => x.name === 'orbitBeep')
    expect(beeps.length).toBeGreaterThan(4)
    // Their gaps shrink as the edge closes.
    const gaps = beeps.slice(1).map((b, i) => b.at - beeps[i].at)
    expect(gaps[gaps.length - 1]).toBeLessThan(gaps[0])
    expect(sounds[sounds.length - 1].name).toBe('orbitLock')
    expect(sounds.filter((x) => x.name === 'orbitLock')).toHaveLength(1)
    const n = sounds.length
    frames(10_000, 50)
    expect(sounds.length).toBe(n)
    // Leaving (the afterburner): the chip goes back to the triangle.
    holdBurn(true)
    flown(16)
    holdBurn(false)
    expect(useOrbitDocked.getState().docked).toBe(false)
  })

  it('switched off: no beep, never docked', async () => {
    setOrbitsForTest(false)
    well(AHEAD, 8)
    await seatedIn(SAILFIN)
    setThrottle(1)
    frames(8000)
    expect(sounds).toHaveLength(0)
    expect(useOrbitDocked.getState().docked).toBe(false)
  })
})
