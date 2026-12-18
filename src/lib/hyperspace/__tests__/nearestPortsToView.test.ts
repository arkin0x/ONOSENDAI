/**
 * nearestPortsToView.test.ts: the fleet of numbered cubes round the NEAREST
 * one is the ports nearest the view by straight-line distance (owner,
 * 2026-12-17, a fresh spawn at 2^82: "the 'nearest block' still isn't looking
 * like the nearest"). On the real line at the owner's throwaway spawn the
 * NEAREST label was right (block 394849, 306 AU, the true nearest), but the
 * fleet came from the stops beside the view in sorted order (nearestStops,
 * the cube metric): its numbered cubes were the 5th and the 345th nearest
 * ports, and the 2nd to 4th were not among the 48 it took.
 *
 * Checked against a brute-force reference over every port, at spawn-like
 * views across the whole space and at its corners and top faces, where a
 * search could lose a cell off the edge.
 */
import { describe, expect, it } from 'vitest'
import { coordToXyz, xyzToCoord } from 'cyberspace-core'
import { buildIndex, nearestPortToView, nearestPortsToView, nearestStops } from '../station'
import { isqrt } from '../interest'
import type { Stop } from '../stops'

function mulberry32(seed: number): () => number {
  let a = seed
  return () => {
    a |= 0
    a = (a + 0x6d2b79f5) | 0
    let t = Math.imul(a ^ (a >>> 15), 1 | a)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}
const AXIS = (1n << 85n) - 1n
type P = { x: bigint; y: bigint; z: bigint }
function port(height: number, x: bigint, y: bigint, z: bigint): Stop {
  const coord = xyzToCoord(x, y, z, 1)
  return { height, kind: 'port', merkleRoot: coord.toString(16).padStart(64, '0'), blockHash: null, coordExact: coord, coordApprox: coord }
}
function landfall(height: number, x: bigint, y: bigint, z: bigint): Stop {
  const coord = xyzToCoord(x, y, z, 0)
  return { height, kind: 'landfall', merkleRoot: '0'.repeat(64), blockHash: 'f'.repeat(64), coordExact: coord, coordApprox: coord }
}
function d2(a: P, b: P): bigint {
  const dx = a.x - b.x
  const dy = a.y - b.y
  const dz = a.z - b.z
  return dx * dx + dy * dy + dz * dz
}
/** A point anywhere in the space, every bit random, as a pubkey's spawn or a merkle root is. */
const r85 = (rng: () => number): bigint =>
  (BigInt(Math.floor(rng() * 2 ** 30)) << 55n) | (BigInt(Math.floor(rng() * 2 ** 30)) << 25n) | BigInt(Math.floor(rng() * 2 ** 25))

/** The k nearest ports by brute force, nearest first, ties to the lowest height, the view's own left out unless `own`. */
const placeOf = new Map<Stop, P>()
function brute(stops: Stop[], view: P, k: number, own = false): Array<{ height: number; d2: bigint }> {
  const all: Array<{ height: number; d2: bigint }> = []
  for (const s of stops) {
    if (s.kind !== 'port') continue
    let at = placeOf.get(s)
    if (!at) { at = coordToXyz(s.coordExact as bigint); placeOf.set(s, at) }
    const d = d2(at, view)
    if (d === 0n && !own) continue
    all.push({ height: s.height, d2: d })
  }
  all.sort((a, b) => (a.d2 < b.d2 ? -1 : a.d2 > b.d2 ? 1 : a.height - b.height))
  return all.slice(0, k)
}

/** The owner's throwaway identity's spawn (its public key, which is its spawn coordinate in ideaspace). */
const SPAWN: P = (() => {
  const p = coordToXyz(BigInt('0x64e4ff3fca3960240c5ac2f58ad14e807c8a855a23c5b78ae6565a6019cac3b1'))
  return { x: p.x, y: p.y, z: p.z }
})()

describe('nearestPortsToView matches brute force', () => {
  const rng = mulberry32(17)
  const stops: Stop[] = []
  // Ports uniform through the whole space, as proof of work scatters them, and landfalls filed in the same index.
  for (let i = 0; i < 6000; i++) stops.push(port(2 * i + 1, r85(rng), r85(rng), r85(rng)))
  for (let i = 0; i < 3000; i++) stops.push(landfall(2 * i + 2, r85(rng), r85(rng), r85(rng)))
  const index = buildIndex(stops)

  const views: P[] = [
    SPAWN,
    // The corners and the top faces of the space, where a cell would be off the edge.
    { x: 0n, y: 0n, z: 0n },
    { x: AXIS, y: AXIS, z: AXIS },
    { x: AXIS, y: 0n, z: AXIS },
    { x: 1n << 84n, y: AXIS, z: (1n << 84n) - 1n },
    // Past 2^53 on every axis: anything through a double would lose the low bits.
    { x: AXIS - 3n, y: (1n << 84n) + 1n, z: AXIS - (1n << 60n) },
  ]
  for (let q = 0; q < 40; q++) views.push({ x: r85(rng), y: r85(rng), z: r85(rng) })

  it('the 48 nearest, in order, with their exact distances, at spawn-like views and the corners', () => {
    for (const view of views) {
      const want = brute(stops, view, 48)
      const got = nearestPortsToView(index, view, 48)
      expect(got.map((g) => g.stop.height), `${view.x},${view.y},${view.z}`).toEqual(want.map((w) => w.height))
      expect(got.map((g) => g.distance)).toEqual(want.map((w) => isqrt(w.d2)))
      for (const g of got) expect(g.stop.kind).toBe('port')
    }
  })

  it('its first is the NEAREST label\'s port', () => {
    for (const view of views) {
      const one = nearestPortsToView(index, view, 1)[0]
      const label = nearestPortToView(index, view)!
      expect(one.stop.height).toBe(label.stop.height)
      expect(one.distance).toBe(label.distance)
      expect(one.at).toEqual(label.at)
    }
  })

  it('keeps the port the view stands on only when asked (the fleet)', () => {
    const at = coordToXyz(stops[0].coordExact as bigint)
    const view = { x: at.x, y: at.y, z: at.z }
    expect(nearestPortsToView(index, view, 3).map((g) => g.stop.height)).toEqual(brute(stops, view, 3).map((w) => w.height))
    const withOwn = nearestPortsToView(index, view, 3, true)
    expect(withOwn[0].stop.height).toBe(stops[0].height)
    expect(withOwn[0].distance).toBe(0n)
    expect(withOwn.map((g) => g.stop.height)).toEqual(brute(stops, view, 3, true).map((w) => w.height))
  })

  it('ties go to the lowest height', () => {
    const view = { x: 1n << 80n, y: 1n << 80n, z: 1n << 80n }
    const tied = buildIndex([port(9, view.x + 7n, view.y, view.z), port(4, view.x - 7n, view.y, view.z), port(6, view.x, view.y + 7n, view.z), port(2, view.x, view.y, view.z + 9n)])
    expect(nearestPortsToView(tied, view, 4).map((g) => g.stop.height)).toEqual([4, 6, 9, 2])
  })

  it('fewer ports than asked: every port, nearest first; none: nothing', () => {
    const two = buildIndex([port(1, 10n, 10n, 10n), port(2, 1n << 84n, 0n, 0n), landfall(3, 5n, 5n, 5n)])
    expect(nearestPortsToView(two, { x: 0n, y: 0n, z: 0n }, 48).map((g) => g.stop.height)).toEqual([1, 2])
    expect(nearestPortsToView(buildIndex([landfall(3, 5n, 5n, 5n)]), { x: 0n, y: 0n, z: 0n }, 5)).toEqual([])
    expect(nearestPortsToView(two, { x: 0n, y: 0n, z: 0n }, 0)).toEqual([])
  })
})

describe('the old fleet was the cube metric, not the nearest', () => {
  it('a port a gibson across a cube face is in the new fleet and missing from the sorted-order one', () => {
    // The view one gibson short of the 2^80 face on x; a port two gibsons on, across the face; 48 ports sharing the
    // view's 2^80 cube, all far off in it.
    const face = 1n << 80n
    const view = { x: (3n << 81n) + face - 1n, y: 5n << 81n, z: 1n << 81n }
    const across = port(100_000, view.x + 2n, view.y, view.z)
    const stops = [across]
    for (let i = 0; i < 48; i++) stops.push(port(i + 1, view.x - face + 1n + BigInt(i), view.y + (face >> 1n), view.z + (face >> 2n)))
    const index = buildIndex(stops)
    const sorted = nearestStops(index, xyzToCoord(view.x, view.y, view.z, 1), 48).map((s) => s.stop.height)
    expect(sorted).not.toContain(100_000)
    const fleet = nearestPortsToView(index, view, 48, true).map((g) => g.stop.height)
    expect(fleet[0]).toBe(100_000)
  })
})

describe('nearestPortsToView reads only the rows near the view', () => {
  it('decodes a few hundred rows for 48 ports among 40,000, not the space', () => {
    const rng = mulberry32(5)
    const stops: Stop[] = []
    for (let i = 0; i < 40_000; i++) stops.push(port(i + 1, r85(rng), r85(rng), r85(rng)))
    const index = buildIndex(stops)
    const VIEWS = 20
    for (let q = 0; q < VIEWS; q++) nearestPortsToView(index, { x: r85(rng), y: r85(rng), z: r85(rng) }, 48)
    const decoded = index.xyz.filter((d) => d !== undefined).length
    expect(decoded / VIEWS).toBeLessThan(600)
  })
})
