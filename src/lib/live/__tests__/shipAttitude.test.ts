/**
 * shipAttitude.test.ts - a flying ship's whole attitude, as others see it (store/shipAttitude.ts, scene/live/ownBody.ts):
 * looping, rolled and upside down, never laid level or flipped over at the top of a loop; and the look points' tops on
 * the wire read by this version and passed by a 2.70 reader.
 */
import { describe, expect, it } from 'vitest'
import { ABOARD, readLive } from '../message'
import { degreesBetween, frontOf, topOf, type Vec3 } from '../turn'
import { holds, play, type Played, type Pose } from './harness'

const SHIP = ['sailfin', 2, 0] as [string, number, number]
const angle = (a: Vec3, b: readonly number[]): number => degreesBetween(a[0], a[1], a[2], b[0], b[1], b[2])

/** Every live shot drawn against the true attitude at the moment it shows: the worst of the nose and of the top, degrees. */
function worst(p: Played, truth: (ms: number) => Pose, from: number): { nose: number; top: number; shots: number } {
  const f: Vec3 = [0, 0, 0], u: Vec3 = [0, 0, 0]
  let nose = 0, top = 0, shots = 0
  for (const s of p.shots) {
    if (s.source !== 'live' || s.blending || s.cut || s.time < from) continue
    const t = truth(s.time)
    nose = Math.max(nose, angle(frontOf(s.turn, f), t.look!))
    top = Math.max(top, angle(topOf(s.turn, u), t.up!))
    shots++
  }
  return { nose, top, shots }
}

/** A loop at `rate` degrees a second and `speed` gibsons a second, after a second level; cyberspace is left-handed, right = up x nose = +X. */
function loop(rate: number, speed: number, attitude = true): (ms: number) => Pose {
  const w = (rate * Math.PI) / 180, R = speed / w
  return (ms) => {
    const t = Math.max(0, ms - 1_000) / 1_000, a = w * t, lead = (Math.min(ms, 1_000) / 1_000) * speed
    return { x: 0.5, y: 10 + R * (1 - Math.cos(a)), z: 0.5 + lead + R * Math.sin(a), mode: ABOARD, look: [0, Math.sin(a), Math.cos(a)], up: [0, Math.cos(a), -Math.sin(a)], attitude, ship: SHIP }
  }
}

/** A barrel roll along +Z: the nose held, the top turning about it. */
function roll(rate: number, speed: number): (ms: number) => Pose {
  const w = (rate * Math.PI) / 180
  return (ms) => {
    const a = w * Math.max(0, ms - 1_000) / 1_000
    return { x: 0.5, y: 10, z: 0.5 + (speed * ms) / 1_000, mode: ABOARD, look: [0, 0, 1], up: [-Math.sin(a), Math.cos(a), 0], attitude: true, ship: SHIP }
  }
}

describe('a flying ship\'s attitude, seen by others', () => {
  it('a fast loop is drawn as flown: nose and top within a few degrees all the way round, no flip at the top', () => {
    const path = loop(150, 24)
    const p = play({ ms: 9_000, path })
    const w = worst(p, path, 1_200)
    expect(w.shots).toBeGreaterThan(100)
    expect(w.nose).toBeLessThan(6)
    expect(w.top).toBeLessThan(6)
    holds(p, { top: 24, turn: 150 })
    // Upside down at the top of the loop, and drawn so.
    const u: Vec3 = [0, 0, 0]
    expect(p.shots.some((s) => s.source === 'live' && topOf(s.turn, u)[1] < -0.95)).toBe(true)
  })

  it('a barrel roll is drawn as flown, though the nose never moves', () => {
    const path = roll(90, 12)
    const p = play({ ms: 9_000, path })
    const w = worst(p, path, 1_200)
    expect(w.shots).toBeGreaterThan(100)
    expect(w.nose).toBeLessThan(4)
    expect(w.top).toBeLessThan(6)
    holds(p, { top: 12, turn: 90 })
  })

  it('a slow turn round a well with its belly to the core, as docked, is drawn as flown', () => {
    // 3 degrees a second round a ring of 60, the top out from the core at +Y below.
    const w = (3 * Math.PI) / 180, R = 60
    const path = (ms: number): Pose => {
      const a = (w * ms) / 1_000
      return { x: 0.5 + R * Math.sin(a), y: 10 + R * Math.cos(a), z: 0.5, mode: ABOARD, look: [Math.cos(a), -Math.sin(a), 0], up: [Math.sin(a), Math.cos(a), 0], attitude: true, ship: SHIP }
    }
    const p = play({ ms: 20_000, path })
    const r = worst(p, path, 0)
    expect(r.shots).toBeGreaterThan(300)
    expect(r.nose).toBeLessThan(4)
    expect(r.top).toBeLessThan(4)
  })

  it('every look point aboard a flying ship carries its top; on foot none does', () => {
    const p = play({ ms: 6_000, path: loop(120, 20) })
    const looks = p.sent.flatMap((o) => o.message.l ?? [])
    expect(looks.length).toBeGreaterThan(5)
    expect(looks.every((l) => l.length === 7)).toBe(true)
    const walk = play({ ms: 4_000, path: (ms) => ({ x: 0.5, y: 0, z: 0.5 + ms / 200, look: [0, 0, 1] }) })
    expect(walk.sent.flatMap((o) => o.message.l ?? []).every((l) => l.length === 4)).toBe(true)
  })

  it('a 2.70 reader passes the tops by: the same messages read with only their first four parts, and still draw the ship', () => {
    const plain = (m: unknown) => {
      const msg = m as { l?: number[][] }
      return { ...msg, l: msg.l?.map((l) => l.slice(0, 4)) }
    }
    const p = play({ ms: 6_000, path: loop(30, 12), wire: plain })
    expect(p.shots.filter((s) => s.source === 'live').length).toBeGreaterThan(100)
    holds(p, { top: 12 })
  })
})

describe('the tops on the wire', () => {
  const base = { v: 1, t: 1_798_000_000_000, g: 0, w: 1_000, p: 0, m: [[0, 16, 16, 16, 3]] }
  it('reads a look point\'s top', () => {
    const m = readLive(JSON.stringify({ ...base, l: [[0, 0, 127, 0, 0, 0, -127]] }))
    expect(m?.l).toEqual([[0, 0, 127, 0, 0, 0, -127]])
  })
  it('a top that does not read is left out alone, and the look stands', () => {
    for (const top of [[0, 0, 0], [200, 0, 0], ['a', 1, 1], [1.5, 0, 0]]) {
      const m = readLive(JSON.stringify({ ...base, l: [[0, 0, 0, 127, ...top]] }))
      expect(m?.l).toEqual([[0, 0, 0, 127]])
    }
  })
})
