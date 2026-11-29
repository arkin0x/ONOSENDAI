/**
 * nearestPortToView.test.ts: the port the NEAREST label names (arkinox,
 * 2026-11-03). Spectating Sebastix at 2^75, "NEAREST · BLOCK 8055 · 360 AU"
 * was not the nearest block: several were visibly closer. The label prints
 * a straight-line distance, so the port it names has to be the one with the
 * least straight-line distance from the view, not the protocol station's
 * pick (smallest shared aligned cube, then the lowest height in it), which
 * can sit far off while a port just across a cube face is right beside you.
 */
import { describe, expect, it } from 'vitest'
import { coordToXyz, xyzToCoord } from 'cyberspace-core'
import { buildIndex, nearestPortToView } from '../station'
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
function port(height: number, x: bigint, y: bigint, z: bigint): Stop {
  const coord = xyzToCoord(x, y, z, 1)
  return { height, kind: 'port', merkleRoot: coord.toString(16).padStart(64, '0'), blockHash: null, coordExact: coord, coordApprox: coord }
}
function d2(a: { x: bigint; y: bigint; z: bigint }, b: { x: bigint; y: bigint; z: bigint }): bigint {
  const dx = a.x - b.x
  const dy = a.y - b.y
  const dz = a.z - b.z
  return dx * dx + dy * dy + dz * dz
}

describe('nearestPortToView', () => {
  it('names the port just across a cube face, not the far one sharing the view cube', () => {
    // The view sits one gibson short of the 2^75 face on x. A port one gibson
    // across the face is at 2 G; a port at the cube's far corner shares the
    // view's 2^75 cube and is ~2^75 G off.
    const face = 1n << 75n
    const view = { x: (5n << 76n) + face - 1n, y: 3n << 76n, z: 7n << 76n }
    const across = port(9000, view.x + 2n, view.y, view.z)
    const sameCube = port(8055, view.x - face + 1n, view.y, view.z)
    const n = nearestPortToView(buildIndex([across, sameCube]), view)!
    expect(n.stop.height).toBe(9000)
    expect(n.distance).toBe(2n)
  })

  it('inside one cube, takes the closer port over the lower height', () => {
    const view = { x: 1n << 70n, y: 1n << 70n, z: 1n << 70n }
    // Both share the view's 2^40 cube (highest differing bit 39), so the
    // station metric calls them equal and takes the lower height.
    const far = port(10, view.x + (1n << 39n) + (1n << 38n), view.y, view.z)
    const close = port(20, view.x + (1n << 39n) + 1n, view.y, view.z)
    expect(nearestPortToView(buildIndex([far, close]), view)!.stop.height).toBe(20)
  })

  it('never names the port the view stands on', () => {
    const view = { x: 1n << 70n, y: 1n << 70n, z: 1n << 70n }
    const onIt = port(1, view.x, view.y, view.z)
    const next = port(2, view.x + 5n, view.y, view.z)
    expect(nearestPortToView(buildIndex([onIt, next]), view)!.stop.height).toBe(2)
  })

  it('matches brute-force straight-line distance, ties to the lowest height', () => {
    const rng = mulberry32(7)
    const centre = { x: 3n << 80n, y: 5n << 80n, z: 2n << 80n }
    const stops: Stop[] = []
    for (let i = 0; i < 2000; i++) {
      const spread = 1n << BigInt(60 + Math.floor(rng() * 20))
      const off = (): bigint => BigInt(Math.floor(rng() * Number(spread))) - spread / 2n
      const clamp = (v: bigint): bigint => (v < 0n ? 0n : v > AXIS ? AXIS : v)
      stops.push(port(i + 1, clamp(centre.x + off()), clamp(centre.y + off()), clamp(centre.z + off())))
    }
    const index = buildIndex(stops)
    const places = stops.map((s) => coordToXyz(s.coordExact as bigint))
    for (let q = 0; q < 200; q++) {
      const spread = 1n << BigInt(62 + Math.floor(rng() * 18))
      const off = (): bigint => BigInt(Math.floor(rng() * Number(spread))) - spread / 2n
      const view = { x: centre.x + off(), y: centre.y + off(), z: centre.z + off() }
      let best: Stop | null = null
      let bestD2 = 0n
      for (let k = 0; k < stops.length; k++) {
        const s = stops[k]
        const d = d2(places[k], view)
        if (d === 0n) continue
        if (best === null || d < bestD2 || (d === bestD2 && s.height < best.height)) {
          best = s
          bestD2 = d
        }
      }
      const got = nearestPortToView(index, view)!
      expect(got.stop.height).toBe(best!.height)
      expect(got.distance).toBe(isqrt(bestD2))
    }
  })
})

describe('nearestPortToView reads only the rows that could win (review of #585)', () => {
  it('decodes a handful of rows per view, not the whole block around it', () => {
    // Uniform ports, as proof of work scatters them. Reading a row is the
    // cost (de-interleaving its coordinate, cached per row in index.xyz), and
    // reading the whole 3x3x3 block of side 2^(d + 1) read hundreds per view:
    // 65 ms at p90 on the 460,000-port line, against 0.01 ms for the old pick.
    const rng = mulberry32(5)
    const r85 = (): bigint => (BigInt(Math.floor(rng() * 2 ** 30)) << 55n) | (BigInt(Math.floor(rng() * 2 ** 30)) << 25n) | BigInt(Math.floor(rng() * 2 ** 25))
    const stops: Stop[] = []
    for (let i = 0; i < 40_000; i++) stops.push(port(i + 1, r85(), r85(), r85()))
    const index = buildIndex(stops)
    const VIEWS = 50
    for (let q = 0; q < VIEWS; q++) nearestPortToView(index, { x: r85(), y: r85(), z: r85() })
    const decoded = index.xyz.filter((d) => d !== undefined).length
    expect(decoded / VIEWS).toBeLessThan(40)
  })
})

describe('nearestPortToView at the planet: the landfalls round Earth are not ports (arkinox, 2026-11-29)', () => {
  // EARTH, then I-SPACE: the view stays on Earth's centre, the cube's own
  // centre, and the NEAREST port is looked for from there. Every landfall of
  // the line is filed in the same index (its key carries no plane), crowded
  // onto the planet round that very point, so every cell near the view held
  // rows and none could be passed over: the search split its way down to each
  // landfall in turn, and the page froze (StopField's useMemo) until it was
  // closed. Only a cell that holds a port is worth splitting.
  const EARTH = { x: 1n << 84n, y: 1n << 84n, z: 1n << 84n }
  const LANDFALLS = 100_000
  function landfall(height: number, x: bigint, y: bigint, z: bigint): Stop {
    const coord = xyzToCoord(x, y, z, 0)
    return { height, kind: 'landfall', merkleRoot: '0'.repeat(63) + '0', blockHash: 'f'.repeat(64), coordExact: coord, coordApprox: coord }
  }

  it('finds the nearest port at once with 100,000 landfalls on the planet\'s surface', () => {
    const rng = mulberry32(11)
    // Landfalls lie on the surface, about 2^56.6 gibsons from the centre: a
    // sphere, so every one of them is about as far from the view as the rest.
    const R = 2 ** 56.6
    const stops: Stop[] = []
    for (let i = 0; i < LANDFALLS; i++) {
      const u = 2 * rng() - 1
      const t = 2 * Math.PI * rng()
      const r = Math.sqrt(1 - u * u)
      stops.push(landfall(2 * i, EARTH.x + BigInt(Math.round(R * r * Math.cos(t))), EARTH.y + BigInt(Math.round(R * r * Math.sin(t))), EARTH.z + BigInt(Math.round(R * u))))
    }
    // The nearest ports are far off, as on the line (the nearest is h79 away).
    const far = port(7, EARTH.x + (1n << 79n), EARTH.y + 3n, EARTH.z)
    const farther = port(9, EARTH.x - (1n << 80n), EARTH.y, EARTH.z + (1n << 79n))
    stops.push(far, farther)
    // And ports everywhere else, as proof of work scatters them.
    const r85 = (): bigint => (BigInt(Math.floor(rng() * 2 ** 30)) << 55n) | (BigInt(Math.floor(rng() * 2 ** 30)) << 25n) | BigInt(Math.floor(rng() * 2 ** 25))
    for (let i = 0; i < 20_000; i++) {
      const p = port(1_000_001 + 2 * i, r85(), r85(), r85())
      const at = coordToXyz(p.coordExact as bigint)
      // None nearer the planet than the two above.
      if (d2(at, EARTH) > d2(coordToXyz(far.coordExact as bigint), EARTH)) stops.push(p)
    }
    const index = buildIndex(stops)
    const t0 = performance.now()
    const got = nearestPortToView(index, EARTH)
    const ms = performance.now() - t0
    expect(got?.stop.height).toBe(7)
    // Milliseconds (8 here); it was seconds at this count and minutes on the
    // whole line, a frontier of landfall cells all at the planet's radius,
    // each pop scanning the rest.
    expect(ms).toBeLessThan(1000)
    expect(index.xyz.filter((d) => d !== undefined).length).toBeLessThan(200)
  }, 60_000)
})
