/**
 * laneVectors.test.ts - DECK-0003 §1.22 lanes (and §1.9 rule 26) against the spec's own conformance file.
 *
 * The file is decks/lane-vectors.json in arkin0x/cyberspace (merged with DECK-0003 §1.22, #162, master at 54aab73),
 * written by decks/lane-vectors.mjs from lane-reference.mjs there, which is canonical; this copy is byte for byte the
 * same (sha256 below). To update it, regenerate it there and copy it here unchanged. A vector this code disagrees with
 * is a finding about one side or the other, never a vector to edit.
 *
 * Every vector runs through the app's own lane code (lib/track/laneData.ts): reading a payload's lanes (the limits,
 * whole ticks, nulls), the canonical form a publisher writes, a lane's frame, its edges (a null at either end of a
 * stretch: no edge along it) and which lane a rider is on (on a two-sided sheet, the rider's up picks). Numbers other
 * than integers, nulls and error names agree within 1e-9, as the file says a port must.
 */
import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import { createHash } from 'node:crypto'
import {
  BOUND, MAX_LANES, MAX_POINTS, MIN_POINTS, MIN_SIDEWAYS, UP_DECIMALS, UP_TOLERANCE,
  canonicalLane, laneEdges, laneFrame, nearestLane, readLanes, type Lane,
} from '../track/laneData'

const FILE = 'src/lib/__tests__/fixtures/lane-vectors.json'
const SHA256 = 'c19900e692912aa056242f2f108f328cc90e606b53d0b663982c305700bb0364'
const bytes = readFileSync(FILE)
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const file = JSON.parse(bytes.toString('utf8')) as any

/** Equal: integers, nulls and strings exactly, other numbers within 1e-9. */
function same(a: unknown, b: unknown, at = '$'): void {
  if (typeof a === 'number' && typeof b === 'number') {
    // (+0 and -0 are the same number here: JSON writes both as 0.)
    if (Number.isInteger(a) && Number.isInteger(b)) expect(a === b, `${at}: ${a} vs ${b}`).toBe(true)
    else expect(Math.abs(a - b), `${at}: ${a} vs ${b}`).toBeLessThan(1e-9)
    return
  }
  if (Array.isArray(a) && Array.isArray(b)) { expect(a.length, at).toBe(b.length); a.forEach((x, i) => same(x, b[i], `${at}[${i}]`)); return }
  if (a && b && typeof a === 'object' && typeof b === 'object') {
    const ka = Object.keys(a).sort(), kb = Object.keys(b).sort()
    expect(ka, at).toEqual(kb)
    for (const k of ka) same((a as Record<string, unknown>)[k], (b as Record<string, unknown>)[k], `${at}.${k}`)
    return
  }
  expect(a, at).toEqual(b)
}

/** The long payloads the file names rather than writes out (lane-vectors.mjs many(n)): a road with a point every gibson. */
const many = (n: number): Lane => ({
  points: Array.from({ length: n }, (_, k) => [0, 0, -120 * k] as [number, number, number]),
  up: Array.from({ length: n }, () => [0, 1, 0] as [number, number, number]),
  halfWidths: Array.from({ length: n }, () => [1440, 1440] as [number, number]),
})

describe('lane-vectors.json (DECK-0003 §1.22)', () => {
  it('is the spec repository\'s file, byte for byte', () => {
    expect(createHash('sha256').update(bytes).digest('hex')).toBe(SHA256)
    expect(file.deck).toBe('DECK-0003')
    expect(file.section).toBe('§1.22')
  })

  it('has the limits the app reads by', () => {
    const c = file.constants
    expect([MAX_LANES, MIN_POINTS, MAX_POINTS, BOUND, UP_TOLERANCE, MIN_SIDEWAYS, UP_DECIMALS]).toEqual([c.max_lanes, c.min_points, c.max_points, c.bound, c.up_tolerance, c.min_sideways, c.up_decimals])
  })

  describe('read', () => {
    for (const v of file.read) {
      it(v.note, () => {
        let payload = v.payload
        if (typeof payload.lanes === 'string') {
          const m = /^(\d+) lane\(s\): (\d+) points/.exec(payload.lanes)
          expect(m, payload.lanes).not.toBeNull()
          payload = { v: payload.v, lanes: Array.from({ length: Number(m![1]) }, () => many(Number(m![2]))) }
        }
        const got = readLanes(payload)
        if (v.expected.lanes.some((l: { points?: unknown }) => typeof l.points === 'number')) {
          // A long lane is described by its count: its index, how many points, its strength.
          expect(got.lanes.map((l) => ({ index: l.index, points: l.lane.points.length, strength: l.lane.strength ?? null }))).toEqual(v.expected.lanes)
        } else same(got.lanes, v.expected.lanes)
        same(got.dropped, v.expected.dropped)
        expect(got.ignored).toBe(v.expected.ignored)
      })
    }
  })

  describe('canonical', () => {
    for (const v of file.canonical) it(v.note, () => same(canonicalLane(v.lane), v.canonical))
  })

  describe('frames', () => {
    for (const v of file.frames) it(v.note, () => same(laneFrame(v.lane, v.i, v.k), v.frame))
  })

  describe('edges', () => {
    for (const v of file.edges) it(v.note, () => same(laneEdges(v.lane, v.i, v.k, [0, 0]), v.edges))
  })

  describe('nearest', () => {
    for (const v of file.nearest) it(v.note, () => same(nearestLane(v.lanes, v.p, v.rider_up ?? undefined), v.nearest))
  })
})
