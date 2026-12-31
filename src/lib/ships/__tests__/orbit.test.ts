/**
 * orbit.test.ts - the parking orbit's rules (lib/ships/orbit.ts; owner, RULED 2026-12-31, onosendai/orbits-2026-12-31/RULES.md):
 * the ring's height for every size above the most build layers it can ever hold, the tube's size, the pace, the plane of
 * the approach, being caught, the perfect circle in fixed steps (no drift, the same at any frame rate), the thrusters'
 * push out, the ship's turn (held as the player leaves it, home over 10 minutes after 5 still), and where a parked ship
 * settles (ruling 6).
 */
import { describe, expect, it } from 'vitest'
import { Quaternion } from 'three'
import {
  ORBIT_CLEAR, ORBIT_HOME_S, ORBIT_IDLE_S, ORBIT_NOSE, ORBIT_SETTLE_S, ORBIT_TURN_MAX, PARK_BRAKE, advanceHold, attitudeCaught, attitudeFrom, attitudeStep,
  attitudeTurn, attitudeWorld, buildTop, catches, distanceToRing, driftSpeed, holdLane, holdOut, holdPoint, holdSpeed, lapSeconds, layersEver, newAttitude,
  newHold, orbitPace, planeNormal, pushAcross, ringFrame, ringInRoom, ringRadius, settleAt, startHold, triangleCount, tubeHalfWidth, tubeReach,
} from '../orbit'
import { BRAWLER, SAILFIN, SKIFF } from '../shipDef'

const V = (x: number, y: number, z: number): Float64Array => Float64Array.of(x, y, z)
const dot = (a: ArrayLike<number>, b: ArrayLike<number>): number => a[0] * b[0] + a[1] * b[1] + a[2] * b[2]
const len = (a: ArrayLike<number>): number => Math.sqrt(dot(a, a))

describe('the ring: one height per size, always above any build (ruling 1)', () => {
  it('matches the rule sheet\'s table for every size', () => {
    const table: Array<[number, number, number]> = [[1, 2, 15], [2, 4, 18], [4, 8, 23], [8, 8, 27], [16, 8, 35], [32, 8, 51], [64, 16, 93], [128, 32, 174], [256, 64, 336]]
    for (const [r, layers, R] of table) {
      expect(layersEver(r)).toBe(layers)
      expect(ringRadius(r)).toBe(R)
    }
    // A 256 well's second shell is counted already (64 layers, not the 32 it builds today).
    expect(buildTop(256)).toBeCloseTo(256 + 64 * (Math.PI / 3), 9)
  })

  it('every core radius from 1 to 256 clears its tallest possible build by the longest ship and its tube', () => {
    for (let r = 1; r <= 256; r++) {
      const R = ringRadius(r)
      expect(Number.isInteger(R)).toBe(true)
      expect(R - buildTop(r)).toBeGreaterThanOrEqual(ORBIT_CLEAR)
      expect(R - buildTop(r)).toBeLessThan(ORBIT_CLEAR + 1)
      // A parked ship rests in the tube's lower half only above the builds' top, else on the surface (ruling 6).
      for (const d of [R - tubeHalfWidth(R), R - 1]) { const at = settleAt(d, r, 2); expect(at === r + 2 || at >= buildTop(r)).toBe(true) }
      // It shows inside the well's reach.
      expect(tubeReach(r)).toBeLessThanOrEqual(32 * r)
      expect(tubeReach(r)).toBeGreaterThan(R)
    }
  })

  it('the tube: an eighth of the ring wide each side, 3 to 16; a triangle every tube-width, at least 24', () => {
    expect(tubeHalfWidth(15)).toBe(3)
    expect(tubeHalfWidth(93)).toBeCloseTo(93 / 8, 9)
    expect(tubeHalfWidth(336)).toBe(16)
    expect(triangleCount(15)).toBe(24)
    expect(triangleCount(336)).toBe(Math.round((2 * Math.PI * 336) / 32))
  })
})

describe('the pace (ruling 2): at most 3 degrees a second, never faster than the lowest gear', () => {
  it('matches the rule sheet: a lap of 2 minutes or more, the slowest gear kept on the biggest wells', () => {
    for (const r of [1, 2, 4, 8, 16, 32, 64]) for (const k of [SKIFF, SAILFIN, BRAWLER]) expect(lapSeconds(ringRadius(r), k.steps[1])).toBeCloseTo(120, 6)
    expect(orbitPace(174, BRAWLER.steps[1])).toBe(7)
    expect(orbitPace(336, SKIFF.steps[1])).toBe(16)
    expect(orbitPace(15, SKIFF.steps[1])).toBeCloseTo(15 * ORBIT_TURN_MAX, 12)
  })
})

describe('the plane of the approach', () => {
  it('lies through the centre and the velocity, the way the path bends round the core', () => {
    const n = V(0, 0, 0)
    expect(planeNormal(V(0, 0, 40), V(1, 0, -3), n)).toBe(true)
    // rel x v: you circle with it.
    expect(n[1]).toBeCloseTo(1, 9)
    expect(planeNormal(V(0, 0, 40), V(-1, 0, -3), n)).toBe(true)
    expect(n[1]).toBeCloseTo(-1, 9)
    // A climb toward it tilts the plane with the path.
    expect(planeNormal(V(0, 0, 40), V(0, 1, -3), n)).toBe(true)
    expect(Math.abs(n[0])).toBeCloseTo(1, 9)
  })

  it('aimed within 5 degrees of dead centre, there is no new plane', () => {
    const n = V(9, 9, 9)
    expect(planeNormal(V(0, 0, 40), V(0, 0, -1), n)).toBe(false)
    expect(planeNormal(V(0, 0, 40), V(Math.tan((4 * Math.PI) / 180), 0, -1), n)).toBe(false)
    expect(n[0]).toBe(9)
    expect(planeNormal(V(0, 0, 40), V(Math.tan((6 * Math.PI) / 180), 0, -1), n)).toBe(true)
  })

  it('a placed well\'s ring must stay in its room', () => {
    expect(ringInRoom(V(2048, 2048, 2048), V(0, 1, 0), 51)).toBe(true)
    expect(ringInRoom(V(30, 2048, 2048), V(0, 1, 0), 51)).toBe(false)
    // Edge on to the near wall: the ring does not reach across it.
    expect(ringInRoom(V(30, 2048, 2048), V(1, 0, 0), 51)).toBe(true)
  })
})

describe('caught', () => {
  const n = V(0, 1, 0), e1 = V(1, 0, 0), e2 = V(0, 0, 0)
  ringFrame(n, e1, e2)
  const R = 27, w = tubeHalfWidth(R)
  it('inside the tube with the nose within 35 degrees of the lane, never crossing it steeply or outside it', () => {
    // At angle 0 (on e1) the lane is e2.
    const at = V(R + 1, 0.5, 0)
    expect(catches(at, n, e1, e2, R, w, e2)).toBe(true)
    const off = (deg: number): Float64Array => { const a = (deg * Math.PI) / 180; return V(Math.sin(a), 0, 0).map((x, i) => x + e2[i] * Math.cos(a)) as Float64Array }
    expect(catches(at, n, e1, e2, R, w, off(30))).toBe(true)
    expect(catches(at, n, e1, e2, R, w, off(40))).toBe(false)
    expect(ORBIT_NOSE).toBeCloseTo((35 * Math.PI) / 180, 12)
    // The wrong way round is a steep crossing.
    expect(catches(at, n, e1, e2, R, w, e2.map((x) => -x) as Float64Array)).toBe(false)
    expect(catches(V(R + w + 0.5, 0, 0), n, e1, e2, R, w, e2)).toBe(false)
    expect(distanceToRing(V(R, 3, 0), n, R)).toBeCloseTo(3, 12)
  })
})

describe('held: a perfect circle in fixed steps', () => {
  function held(R = 27, pace = orbitPace(27, SAILFIN.steps[1]), v0 = SAILFIN.steps[1], from = V(R + 2, 1, 0)) {
    const h = newHold()
    const n = V(0, 1, 0), e1 = V(1, 0, 0), e2 = V(0, 0, 0)
    ringFrame(n, e1, e2)
    startHold(h, from, n, e1, R, pace, v0)
    return h
  }

  it('eases onto the exact circle over 1.5 s and the pace over 2 s, then never drifts off it over 50 laps', () => {
    const h = held()
    const p = V(0, 0, 0)
    // Where it was caught, at once: no snap.
    expect(len(holdPoint(h, p).map((x, i) => x - [29, 1, 0][i]))).toBeLessThan(1e-9)
    advanceHold(h, ORBIT_SETTLE_S + 0.6)
    expect(holdSpeed(h)).toBeCloseTo(h.pace, 9)
    const laps = 50
    const T = laps * 120
    let worst = 0
    for (let t = 0; t < T; t += 0.5) {
      advanceHold(h, 0.5)
      holdPoint(h, p)
      worst = Math.max(worst, Math.abs(len(p) - 27), Math.abs(p[1]))
    }
    expect(worst).toBeLessThan(1e-9)
  })

  it('is the same circle at 16, 50 and 200 ms frames, and at uneven ones', () => {
    const run = (frames: number[]): Float64Array => {
      const h = held()
      let t = 0, i = 0
      while (t < 600 - 1e-9) { const dt = Math.min(frames[i++ % frames.length] / 1000, 600 - t); advanceHold(h, dt); t += dt }
      return holdPoint(h, V(0, 0, 0))
    }
    const a = run([16]), b = run([50]), c = run([200]), d = run([7, 33, 120, 16])
    for (const o of [b, c, d]) expect(len(o.map((x, i) => x - a[i]))).toBeLessThan(1e-6)
    // And on the circle, 600 s in (5 laps).
    expect(len(a)).toBeCloseTo(27, 9)
  })

  it('goes round the way it was flying: the lane at the catch is the way it came in', () => {
    const h = held(27, 1.4, 1.4, V(27, 0, 0))
    const lane = holdLane(h, V(0, 0, 0))
    advanceHold(h, 1)
    const p = holdPoint(h, V(0, 0, 0))
    expect(dot(p.map((x, i) => x - [27, 0, 0][i]), lane)).toBeGreaterThan(0)
    expect(dot(holdOut(h, V(0, 0, 0)), p)).toBeCloseTo(len(p), 9)
  })

  it('the thrusters push across the tube and let go past its edge; along the lane they do nothing', () => {
    const h = held()
    advanceHold(h, 3)
    expect(pushAcross(h, holdLane(h, V(0, 0, 0)).map((x) => x * 10) as Float64Array, 1)).toBe(false)
    expect(h.offR).toBeCloseTo(0, 9)
    const outward = holdOut(h, V(0, 0, 0)).map((x) => x * 1) as Float64Array
    expect(pushAcross(h, outward, 1)).toBe(false)
    expect(pushAcross(h, outward, h.w)).toBe(true)
  })
})

describe('the ship\'s turn while held (ruling 3)', () => {
  const lane = V(0, 0, -1), out = V(0, 1, 0)
  it('home is nose along the lane, belly to the core', () => {
    const a = newAttitude()
    const nose = V(0, 0, 0), up = V(0, 0, 0)
    attitudeWorld(a.q, lane, out, nose, up)
    expect(len(nose.map((x, i) => x - lane[i]))).toBeLessThan(1e-9)
    expect(len(up.map((x, i) => x - out[i]))).toBeLessThan(1e-9)
  })

  it('caught level, it eases home over 1.5 s; it can be read back from the world', () => {
    const a = newAttitude()
    const q0 = attitudeFrom(V(1, 0, 0), V(0, 0, 1), lane, out, new Quaternion())
    const nose = V(0, 0, 0), up = V(0, 0, 0)
    attitudeWorld(q0, lane, out, nose, up)
    expect(len(nose.map((x, i) => x - [1, 0, 0][i]))).toBeLessThan(1e-6)
    expect(len(up.map((x, i) => x - [0, 0, 1][i]))).toBeLessThan(1e-6)
    attitudeCaught(a, q0)
    attitudeStep(a, ORBIT_SETTLE_S + 0.01)
    expect(a.q.angleTo(new Quaternion())).toBeLessThan(1e-6)
  })

  it('turned by the player it stays turned for 5 minutes, then lerps home over 10 (15 in all)', () => {
    const a = newAttitude()
    attitudeTurn(a, 0.8, -0.3)
    const turned = a.q.clone()
    const home = new Quaternion()
    const angle0 = turned.angleTo(home)
    expect(angle0).toBeGreaterThan(0.5)
    for (let t = 0; t < ORBIT_IDLE_S - 1; t += 1) attitudeStep(a, 1)
    expect(a.q.angleTo(turned)).toBeLessThan(1e-6)
    for (let t = 0; t < 1 + ORBIT_HOME_S / 2; t += 1) attitudeStep(a, 1)
    // Half way home, a straight lerp.
    expect(a.q.angleTo(home)).toBeCloseTo(angle0 / 2, 6)
    for (let t = 0; t < ORBIT_HOME_S / 2 + 1; t += 1) attitudeStep(a, 1)
    expect(a.q.angleTo(home)).toBeLessThan(1e-6)
  })

  it('a turn on the way home starts the 5 minutes again, from where it is', () => {
    const a = newAttitude()
    attitudeTurn(a, 0.8, 0)
    for (let t = 0; t < ORBIT_IDLE_S + 120; t += 1) attitudeStep(a, 1)
    attitudeTurn(a, 0.1, 0)
    const now = a.q.clone()
    for (let t = 0; t < ORBIT_IDLE_S - 1; t += 1) attitudeStep(a, 1)
    expect(a.q.angleTo(now)).toBeLessThan(1e-6)
  })

  it('a drag right turns the nose right, a drag down tips it down, about the ship\'s own axes', () => {
    const a = newAttitude()
    const nose = V(0, 0, 0), up = V(0, 0, 0)
    attitudeTurn(a, 0.1, 0)
    attitudeWorld(a.q, lane, out, nose, up)
    // Cyberspace is left-handed: facing -Z with +Y up, the screen's right is up x nose = -X (facing +Z it is +X, the
    // canonical view: lib/space.ts canonicalQuaternion).
    expect(nose[0]).toBeLessThan(0)
    const b = newAttitude()
    attitudeTurn(b, 0, 0.1)
    attitudeWorld(b.q, lane, out, nose, up)
    expect(nose[1]).toBeLessThan(0)
  })
})

describe('ruling 6: where a parked ship settles', () => {
  it('into the tube from above it, where it is inside the tube, onto the surface from below', () => {
    const r = 8, R = ringRadius(r), w = tubeHalfWidth(R)
    expect(settleAt(200, r, 2)).toBe(R)
    expect(settleAt(R - w / 2, r, 2)).toBe(R - w / 2)
    expect(settleAt(R - w - 1, r, 2)).toBe(r + 2)
  })

  it('drifts no faster than it may, and comes to rest gently', () => {
    expect(driftSpeed(1000, 1.4)).toBe(1.4)
    expect(driftSpeed(0.5, 1.4)).toBeCloseTo(Math.sqrt(2 * PARK_BRAKE * 0.5), 12)
    expect(driftSpeed(0, 1.4)).toBe(0)
    expect(driftSpeed(-3, 1.4)).toBe(0)
  })
})
