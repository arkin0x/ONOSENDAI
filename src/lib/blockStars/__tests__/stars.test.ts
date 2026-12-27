import { describe, expect, it } from 'vitest'
import { coordToXyz, xyzToCoord } from 'cyberspace-core'
import { LANDFALL_MIN_SPREAD, LANDFALL_STARS, LOOK_BYTES, PORT_STARS, REPICK_SHARE, STAR_HUES, STAR_SIZE_MAX, STAR_SIZE_MIN, STAR_WHITE_SHARE, axesRows, coordsToXyz, lookBytesOf, nearestRows, needsRepick, seenDirection, shiftOf, splitLine, skySpread, splitStarField, starField, starLook } from '../stars'

/** A seeded generator, so every run tests the same numbers. */
function rng(seed: number): () => number {
  let s = seed >>> 0
  return () => { s = (Math.imul(s, 1664525) + 1013904223) >>> 0; return s / 2 ** 32 }
}
const big = (r: () => number, bits = 85): bigint => {
  let v = 0n
  for (let i = 0; i < bits; i += 16) v = (v << 16n) | BigInt(Math.floor(r() * 65536))
  return v & ((1n << BigInt(bits)) - 1n)
}
const toBytes = (v: bigint): Uint8Array => { const out = new Uint8Array(32); for (let i = 31; i >= 0; i--) { out[i] = Number(v & 0xffn); v >>= 8n } return out }

describe('coordsToXyz', () => {
  it('reads each axis of a coordinate as cyberspace-core does, to within 2^32 gibsons', () => {
    const r = rng(1)
    const n = 200
    const col = new Uint8Array(n * 32)
    const want: Array<{ x: bigint; y: bigint; z: bigint }> = []
    for (let i = 0; i < n; i++) {
      const x = big(r), y = big(r), z = big(r)
      const c = xyzToCoord(x, y, z, i % 2 === 0 ? 0 : 1)
      col.set(toBytes(c), i * 32)
      want.push(coordToXyz(c))
    }
    const xyz = coordsToXyz(col, n)
    for (let i = 0; i < n; i++) {
      for (const [a, k] of [[0, 'x'], [1, 'y'], [2, 'z']] as const) {
        expect(Math.abs(xyz[i * 3 + a] - Number(want[i][k]))).toBeLessThanOrEqual(2 ** 33)
      }
    }
  })
})

describe('nearestRows', () => {
  const r = rng(7)
  const n = 3000
  const xyz = new Float64Array(n * 3)
  for (let i = 0; i < xyz.length; i++) xyz[i] = r() * 2 ** 85
  const at: [number, number, number] = [2 ** 84, 2 ** 83, 2 ** 84 + 2 ** 80]
  const all = Array.from({ length: n }, (_, i) => ({ i, d2: (xyz[i * 3] - at[0]) ** 2 + (xyz[i * 3 + 1] - at[1]) ** 2 + (xyz[i * 3 + 2] - at[2]) ** 2 }))
    .sort((a, b) => a.d2 - b.d2 || a.i - b.i)

  it('gives the k nearest, nearest first, as a full sort does', () => {
    for (const k of [1, 2, 10, 1000, 2999]) {
      const { rows, d2 } = nearestRows(xyz, at, k)
      expect(Array.from(rows)).toEqual(all.slice(0, k).map((e) => e.i))
      for (let i = 1; i < k; i++) expect(d2[i]).toBeGreaterThanOrEqual(d2[i - 1])
    }
  })

  it('gives every stop when asked for more than there are, and none from an empty line', () => {
    expect(nearestRows(xyz, at, n + 50).rows.length).toBe(n)
    expect(nearestRows(new Float64Array(0), at, 10).rows.length).toBe(0)
  })

  it('breaks a tie by the lower row', () => {
    const tie = new Float64Array([10, 0, 0, -10, 0, 0, 0, 10, 0, 5, 0, 0])
    expect(Array.from(nearestRows(tie, [0, 0, 0], 3).rows)).toEqual([3, 0, 1])
  })

  it('mixes ports and landfalls by real distance alone: above Earth, its landfalls come first', () => {
    // Ports scattered through the whole space; landfalls on a small sphere (Earth, radius 2^55.6) round its centre.
    const earth = [2 ** 84, 2 ** 84, 2 ** 84]
    const ports = 500, falls = 500
    const mix = new Float64Array((ports + falls) * 3)
    for (let i = 0; i < ports * 3; i++) mix[i] = r() * 2 ** 85
    for (let i = 0; i < falls; i++) {
      const u = r() * 2 - 1, t = r() * 2 * Math.PI, s = Math.sqrt(1 - u * u), R = 2 ** 55.6
      mix.set([earth[0] + R * s * Math.cos(t), earth[1] + R * s * Math.sin(t), earth[2] + R * u], (ports + i) * 3)
    }
    // Ten Earth radii above the surface.
    const above: [number, number, number] = [earth[0], earth[1], earth[2] + 11 * 2 ** 55.6]
    const { rows } = nearestRows(mix, above, falls)
    expect(Array.from(rows).every((row) => row >= ports)).toBe(true)
  })
})

describe('starLook', () => {
  it('is the same star for the same block, every time', () => {
    const root = toBytes(0x7f3c2a19e4b8d6015c9e3f7a2b4d6e8f0a1c3e5f7092b4d6f8a0c2e4f6081a3dn)
    const a = starLook(lookBytesOf(root, 1)), b = starLook(lookBytesOf(Uint8Array.from(root), 1))
    expect(a).toEqual(b)
    // Pinned, so a change to how a star looks is a deliberate one.
    expect(a.size).toBeCloseTo(1.0 + 1.9 * (0x3d / 255) ** 2, 10)
    expect(a.rate).toBeCloseTo(0.5 + 1.5 * (0x1a / 255), 10)
    expect(a.phase).toBeCloseTo(2 * Math.PI * (0x08 / 255), 10)
    expect(a.depth).toBeCloseTo(0.08 + 0.22 * (0xf6 / 255), 10)
  })

  it('reads the root last byte first', () => {
    const root = new Uint8Array(32).map((_, i) => i)
    expect(Array.from(lookBytesOf(root, 1))).toEqual([31, 30, 29, 28, 27, 26])
    expect(LOOK_BYTES).toBe(6)
  })

  it('keeps every star small and gentle, most near white and a plain mix of hues in the rest', () => {
    const r = rng(3)
    let white = 0
    const seen = { amber: 0, blue: 0, rose: 0, teal: 0 }
    for (let i = 0; i < 2000; i++) {
      const bytes = new Uint8Array(LOOK_BYTES).map(() => Math.floor(r() * 256))
      const l = starLook(bytes)
      expect(l.size).toBeGreaterThanOrEqual(STAR_SIZE_MIN); expect(l.size).toBeLessThanOrEqual(STAR_SIZE_MAX)
      expect(l.rate).toBeGreaterThanOrEqual(0.5); expect(l.rate).toBeLessThanOrEqual(2.0)
      expect(l.depth).toBeGreaterThanOrEqual(0.08); expect(l.depth).toBeLessThanOrEqual(0.3)
      for (const c of l.tint) { expect(c).toBeGreaterThanOrEqual(0.3); expect(c).toBeLessThanOrEqual(1) }
      const [cr, cg, cb] = l.tint
      if (Math.min(cr, cg, cb) > 0.9) { white++; continue }
      // A coloured star is plainly so: its weakest channel well under its strongest.
      expect(Math.max(cr, cg, cb) - Math.min(cr, cg, cb)).toBeGreaterThan(0.2)
      if (cb < 0.8 && cr === 1) seen.amber++
      else if (cr < 0.8 && cb === 1) seen.blue++
      else if (cr === 1 && cg < cb) seen.rose++
      else seen.teal++
    }
    expect(white / 2000).toBeGreaterThan(0.5)
    expect(white / 2000).toBeLessThan(0.6)
    // Amber and blue the most, a few rose and teal: about 1 in 20 each, so a patch of a hundred stars shows them all.
    expect(seen.amber).toBeGreaterThan(250); expect(seen.blue).toBeGreaterThan(250)
    expect(seen.rose).toBeGreaterThan(60); expect(seen.teal).toBeGreaterThan(60)
  })

  it('keeps the smallest star small and the largest about a third larger than before', () => {
    expect(STAR_SIZE_MIN).toBeLessThanOrEqual(1.0)
    expect(STAR_SIZE_MAX / 2.1).toBeGreaterThan(1.3); expect(STAR_SIZE_MAX / 2.1).toBeLessThan(1.45)
    expect(STAR_WHITE_SHARE).toBeGreaterThan(0.5)
    expect(Object.keys(STAR_HUES)).toEqual(['amber', 'blue', 'rose', 'teal'])
  })

  it('gives different blocks different looks', () => {
    const a = starLook(Uint8Array.from([1, 2, 3, 4, 5, 6])), b = starLook(Uint8Array.from([200, 90, 30, 4, 250, 255]))
    expect(a).not.toEqual(b)
  })
})

describe('starField', () => {
  it('places each star by its offset over the farthest one, nearest first, with its height and look', () => {
    const xyz = new Float64Array([100, 0, 0, 0, 300, 0, 0, 0, -200, 1000, 1000, 1000])
    const look = new Uint8Array(4 * LOOK_BYTES).map((_, i) => i * 7)
    const heights = Uint32Array.from([10, 11, 12, 13])
    const f = starField(xyz, look, heights, [0, 0, 0], 3)
    expect(f.count).toBe(3)
    expect(f.far).toBe(300); expect(f.near).toBe(100)
    expect(Array.from(f.heights)).toEqual([10, 12, 11])
    expect(Array.from(f.places)).toEqual(Array.from(Float32Array.from([100 / 300, 0, 0, 0, 0, -200 / 300, 0, 1, 0])))
    expect(f.looks[0]).toBeCloseTo(starLook(look, 0).size, 5)
    expect(f.looks[4]).toBeCloseTo(starLook(look, 2 * LOOK_BYTES).size, 5)
  })
})

describe('needsRepick', () => {
  it('picks first, and again only past the share of the farthest star', () => {
    const far = 1e6, at: [number, number, number] = [5, 5, 5]
    expect(needsRepick(null, far, at)).toBe(true)
    expect(needsRepick(at, far, [5 + REPICK_SHARE * far * 0.99, 5, 5])).toBe(false)
    expect(needsRepick(at, far, [5, 5 + REPICK_SHARE * far * 1.01, 5])).toBe(true)
    // Along a diagonal, by the straight-line distance.
    const s = (REPICK_SHARE * far) / Math.sqrt(3)
    expect(needsRepick(at, far, [5 + s * 0.99, 5 + s * 0.99, 5 + s * 0.99])).toBe(false)
    expect(needsRepick(at, far, [5 + s * 1.01, 5 + s * 1.01, 5 + s * 1.01])).toBe(true)
  })
})

describe('the projection', () => {
  it('shows each star in its true direction from where you are now, after moving', () => {
    const at: [number, number, number] = [2 ** 80, 2 ** 81, 2 ** 79]
    const star = [at[0] + 3e23, at[1] - 4e23, at[2] + 1e22]
    const f = starField(new Float64Array(star), new Uint8Array(LOOK_BYTES), Uint32Array.from([1]), at, 1)
    for (const step of [[0, 0, 0], [1e21, 0, 0], [0, -2e22, 5e21], [-4e22, 1e22, 3e22]]) {
      const now: [number, number, number] = [at[0] + step[0], at[1] + step[1], at[2] + step[2]]
      const seen = seenDirection([f.places[0], f.places[1], f.places[2]], shiftOf(f, now))!
      const tx = star[0] - now[0], ty = star[1] - now[1], tz = star[2] - now[2], td = Math.hypot(tx, ty, tz)
      expect(seen[0]).toBeCloseTo(tx / td, 5); expect(seen[1]).toBeCloseTo(ty / td, 5); expect(seen[2]).toBeCloseTo(tz / td, 5)
    }
  })

  it('never divides by nothing', () => {
    expect(seenDirection([0.5, 0, 0], [0.5, 0, 0])).toBeNull()
  })

  it('turns cyberspace axes into the scene\'s as the view names them', () => {
    const rows = axesRows({ right: { axis: 'z', dir: -1 }, up: { axis: 'y', dir: 1 }, out: { axis: 'x', dir: 1 } })
    const apply = (v: number[]): number[] => [0, 1, 2].map((i) => rows[i * 3] * v[0] + rows[i * 3 + 1] * v[1] + rows[i * 3 + 2] * v[2])
    expect(apply([0, 0, 1])).toEqual([-1, 0, 0])
    expect(apply([0, 1, 0])).toEqual([0, 1, 0])
    expect(apply([1, 0, 0])).toEqual([0, 0, 1])
  })
})

describe('splitStarField', () => {
  // Ports scattered through the whole space, landfalls on Earth's surface (radius 2^55.6 round the axis centre).
  const r = rng(11)
  const ports = 4000, falls = 3000, n = ports + falls
  const C = 2 ** 84, R = 2 ** 55.6
  const xyz = new Float64Array(n * 3)
  const kinds = new Uint8Array(n)
  // Kinds mixed through the line, as heights mix them.
  const order = Array.from({ length: n }, (_, i) => i).sort(() => r() - 0.5)
  order.forEach((row, i) => {
    if (i < ports) { kinds[row] = 1; xyz.set([r() * 2 ** 85, r() * 2 ** 85, r() * 2 ** 85], row * 3) }
    else {
      const u = r() * 2 - 1, t = r() * 2 * Math.PI, s = Math.sqrt(1 - u * u)
      xyz.set([C + R * s * Math.cos(t), C + R * s * Math.sin(t), C + R * u], row * 3)
    }
  })
  const looks = new Uint8Array(n * LOOK_BYTES).map(() => Math.floor(r() * 256))
  const heights = Uint32Array.from({ length: n }, (_, i) => 1000 + i)
  const line = splitLine(xyz, kinds)
  const kindOf = (h: number): number => kinds[h - 1000]
  const above: [number, number, number] = [C, C, C - 3 * R]

  it('holds the nearest 1,500 ports and the nearest 500 landfalls, each by real distance', () => {
    expect(PORT_STARS).toBe(1500)
    expect(LANDFALL_STARS).toBe(500)
    const f = splitStarField(line, xyz, looks, heights, above)
    expect(f.count).toBe(2000)
    const drawn = Array.from(f.heights)
    expect(drawn.filter((h) => kindOf(h) === 1).length).toBe(1500)
    expect(drawn.filter((h) => kindOf(h) === 0).length).toBe(500)
    const d2 = (row: number): number => (xyz[row * 3] - above[0]) ** 2 + (xyz[row * 3 + 1] - above[1]) ** 2 + (xyz[row * 3 + 2] - above[2]) ** 2
    for (const kind of [1, 0]) {
      const want = Array.from({ length: n }, (_, i) => i).filter((i) => kinds[i] === kind).sort((a, b) => d2(a) - d2(b) || a - b).slice(0, kind ? 1500 : 500)
      expect(new Set(drawn.filter((h) => kindOf(h) === kind).map((h) => h - 1000))).toEqual(new Set(want))
    }
  })

  it('above Earth: the landfalls come first, and the ports still fill the rest of the sky', () => {
    const f = splitStarField(line, xyz, looks, heights, above)
    expect(Array.from(f.heights.subarray(0, 500)).every((h) => kindOf(h) === 0)).toBe(true)
    // The ports' directions cover the whole sky: some star in every octant.
    const octants = new Set<number>()
    for (let i = 500; i < f.count; i++) octants.add((f.places[i * 3] > 0 ? 1 : 0) | (f.places[i * 3 + 1] > 0 ? 2 : 0) | (f.places[i * 3 + 2] > 0 ? 4 : 0))
    expect(octants.size).toBe(8)
  })

  it('picks again by the nearer group: the landfalls, near Earth', () => {
    const f = splitStarField(line, xyz, looks, heights, above)
    const landfallFar = Math.sqrt(Math.max(...Array.from(f.heights).map((h, i) => (kindOf(h) === 0 ? (f.places[i * 3] ** 2 + f.places[i * 3 + 1] ** 2 + f.places[i * 3 + 2] ** 2) : 0)))) * f.far
    expect(f.reach).toBeCloseTo(landfallFar, -40)
    expect(f.reach).toBeLessThan(f.far / 1000)
    expect(needsRepick(f.at, f.reach, [above[0] + REPICK_SHARE * f.reach * 1.01, above[1], above[2]])).toBe(true)
  })

  it('dims each group by its own depth, 0 at its nearest to 1 at its farthest', () => {
    const f = splitStarField(line, xyz, looks, heights, above)
    const byKind = (k: number): number[] => Array.from(f.depths).filter((_, i) => kindOf(f.heights[i]) === k)
    for (const k of [0, 1]) {
      const d = byKind(k)
      expect(Math.min(...d)).toBe(0)
      expect(Math.max(...d)).toBe(1)
    }
  })

  it('shows a landfall in its true direction even when it is a tiny share of the farthest port', () => {
    const f = splitStarField(line, xyz, looks, heights, above)
    const i = 0
    const row = f.heights[i] - 1000
    const seen = seenDirection([f.places[0], f.places[1], f.places[2]], shiftOf(f, above))!
    const t = [xyz[row * 3] - above[0], xyz[row * 3 + 1] - above[1], xyz[row * 3 + 2] - above[2]], td = Math.hypot(t[0], t[1], t[2])
    expect(Math.hypot(f.places[0], f.places[1], f.places[2])).toBeLessThan(1e-6)
    for (let a = 0; a < 3; a++) expect(seen[a]).toBeCloseTo(t[a] / td, 4)
  })

  it('far from Earth, draws no landfalls and gives their slots to ports', () => {
    // A thousand Earth radii off: every landfall within a pixel of the next.
    const far: [number, number, number] = [C + 1000 * R, C, C]
    const f = splitStarField(line, xyz, looks, heights, far)
    expect(f.count).toBe(2000)
    expect(Array.from(f.heights).every((h) => kindOf(h) === 1)).toBe(true)
  })

  it('draws landfalls from a few Earth radii in, and spread across the sky when close', () => {
    for (const radii of [10, 3, 1.1]) {
      const near: [number, number, number] = [C, C, C - radii * R]
      const f = splitStarField(line, xyz, looks, heights, near)
      expect(Array.from(f.heights).filter((h) => kindOf(h) === 0).length).toBe(500)
    }
    const close: [number, number, number] = [C, C, C - 1.1 * R]
    const f = splitStarField(line, xyz, looks, heights, close)
    const fallRows = Uint32Array.from(Array.from(f.heights).filter((h) => kindOf(h) === 0).map((h) => h - 1000))
    // Over a third of a radian (about 20 degrees) from their middle: many separate points, not one clump.
    expect(skySpread(xyz, fallRows, close)).toBeGreaterThan(0.35)
  })

  it('measures how far a group spreads over the sky', () => {
    const pts = new Float64Array([100, 0, 0, 100, 1, 0, 100, -1, 0])
    expect(skySpread(pts, Uint32Array.from([0, 1, 2]), [0, 0, 0])).toBeCloseTo(Math.atan(1 / 100), 4)
    expect(skySpread(pts, Uint32Array.from([0]), [0, 0, 0])).toBe(0)
    expect(LANDFALL_MIN_SPREAD).toBeGreaterThan(0.001)
  })

  it('gives fewer when the line holds fewer of a kind', () => {
    const few = splitLine(new Float64Array([1, 2, 3, 4, 5, 6, 7, 8, 9]), Uint8Array.from([1, 0, 1]))
    const f = splitStarField(few, new Float64Array([1, 2, 3, 4, 5, 6, 7, 8, 9]), new Uint8Array(3 * LOOK_BYTES), Uint32Array.from([5, 6, 7]), [0, 0, 0])
    expect(f.count).toBe(3)
    expect(Array.from(f.heights)).toEqual([5, 6, 7])
  })
})
