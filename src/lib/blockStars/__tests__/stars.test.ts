import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { coordToXyz, xyzToCoord } from 'cyberspace-core'
import { LANDFALL_MIN_SPREAD, LANDFALL_STARS, LOOK_BYTES, PORT_STARS, HANDOVER_ROWS, HEAD_BYTES, splitCoords, splitCount, LANDFALL_DENSITY, LineCopy, keepRank, thinLandfalls, REPICK_SHARE, SHIFT_LIMIT, STAR_HUES, STAR_POINT_MAX, STAR_SIZE_MAX, STAR_SIZE_MIN, STAR_WHITE_SHARE, axesRows, safeShift, saneField, starVertex, twinkleTime, wantsPick, coordsToXyz, lookBytesOf, nearestRows, needsRepick, seenDirection, shiftOf, splitLine, skySpread, splitStarField, starField, starLook } from '../stars'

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
      if (cr === 1 && cg > cb) seen.amber++
      else if (cr === 1) seen.rose++
      else if (cb === 1) seen.blue++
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
  const line = splitLine(xyz, kinds, looks, heights)
  const kindOf = (h: number): number => kinds[h - 1000]
  const above: [number, number, number] = [C, C, C - 3 * R]
  const close: [number, number, number] = [C, C, C - 1.1 * R]

  it('close to Earth, holds the nearest 1,500 ports and the nearest 500 landfalls, each by real distance', () => {
    expect(PORT_STARS).toBe(1500)
    expect(LANDFALL_STARS).toBe(500)
    const f = splitStarField(line, close)
    expect(f.count).toBe(2000)
    const drawn = Array.from(f.heights)
    expect(drawn.filter((h) => kindOf(h) === 1).length).toBe(1500)
    expect(drawn.filter((h) => kindOf(h) === 0).length).toBe(500)
    const d2 = (row: number): number => (xyz[row * 3] - close[0]) ** 2 + (xyz[row * 3 + 1] - close[1]) ** 2 + (xyz[row * 3 + 2] - close[2]) ** 2
    for (const kind of [1, 0]) {
      const want = Array.from({ length: n }, (_, i) => i).filter((i) => kinds[i] === kind).sort((a, b) => d2(a) - d2(b) || a - b).slice(0, kind ? 1500 : 500)
      expect(new Set(drawn.filter((h) => kindOf(h) === kind).map((h) => h - 1000))).toEqual(new Set(want))
    }
  })

  it('above Earth: the landfalls come first, and the ports still fill the rest of the sky', () => {
    const f = splitStarField(line, above)
    const falls = Array.from(f.heights).filter((h) => kindOf(h) === 0).length
    expect(falls).toBeGreaterThan(0)
    expect(f.count).toBe(2000)
    expect(Array.from(f.heights.subarray(0, falls)).every((h) => kindOf(h) === 0)).toBe(true)
    // The ports' directions cover the whole sky: some star in every octant.
    const octants = new Set<number>()
    for (let i = falls; i < f.count; i++) octants.add((f.places[i * 3] > 0 ? 1 : 0) | (f.places[i * 3 + 1] > 0 ? 2 : 0) | (f.places[i * 3 + 2] > 0 ? 4 : 0))
    expect(octants.size).toBe(8)
  })

  it('picks again by the nearer group: the landfalls, near Earth', () => {
    const f = splitStarField(line, above)
    const landfallFar = Math.sqrt(Math.max(...Array.from(f.heights).map((h, i) => (kindOf(h) === 0 ? (f.places[i * 3] ** 2 + f.places[i * 3 + 1] ** 2 + f.places[i * 3 + 2] ** 2) : 0)))) * f.far
    expect(f.reach).toBeCloseTo(landfallFar, -40)
    expect(f.reach).toBeLessThan(f.far / 1000)
    expect(needsRepick(f.at, f.reach, [above[0] + REPICK_SHARE * f.reach * 1.01, above[1], above[2]])).toBe(true)
  })

  it('dims each group by its own depth, 0 at its nearest to 1 at its farthest', () => {
    const f = splitStarField(line, above)
    const byKind = (k: number): number[] => Array.from(f.depths).filter((_, i) => kindOf(f.heights[i]) === k)
    for (const k of [0, 1]) {
      const d = byKind(k)
      expect(Math.min(...d)).toBe(0)
      expect(Math.max(...d)).toBe(1)
    }
  })

  it('shows a landfall in its true direction even when it is a tiny share of the farthest port', () => {
    const f = splitStarField(line, above)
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
    const f = splitStarField(line, far)
    expect(f.count).toBe(2000)
    expect(Array.from(f.heights).every((h) => kindOf(h) === 1)).toBe(true)
  })

  it('draws every nearest landfall close to Earth, fewer from farther off, and spread across the sky when close', () => {
    const count = (radii: number): number => Array.from(splitStarField(line, [C, C, C - radii * R]).heights).filter((h) => kindOf(h) === 0).length
    expect(count(1.1)).toBe(500)
    expect(count(3)).toBeLessThan(500)
    expect(count(10)).toBeLessThan(count(3))
    const f = splitStarField(line, close)
    const fallRows = Uint32Array.from(Array.from(f.heights).filter((h) => kindOf(h) === 0).map((h) => h - 1000))
    // Over a third of a radian (about 20 degrees) from their middle: many separate points, not one clump.
    expect(skySpread(xyz, fallRows, close)).toBeGreaterThan(0.35)
  })

  it('on a fully synced line, never piles the landfalls into a ball: a few from 3 radii, hundreds of separate points close in', () => {
    const rr = rng(21)
    const many = 200000, np = 2000
    const dx = new Float64Array((many + np) * 3)
    const dk = new Uint8Array(many + np)
    for (let i = 0; i < np; i++) { dk[i] = 1; dx.set([rr() * 2 ** 85, rr() * 2 ** 85, rr() * 2 ** 85], i * 3) }
    for (let i = np; i < np + many; i++) {
      const u = rr() * 2 - 1, t = rr() * 2 * Math.PI, s = Math.sqrt(1 - u * u)
      dx.set([C + R * s * Math.cos(t), C + R * s * Math.sin(t), C + R * u], i * 3)
    }
    const dlooks = new Uint8Array((many + np) * LOOK_BYTES)
    const dh = Uint32Array.from({ length: many + np }, (_, i) => i)
    const dl = splitLine(dx, dk, dlooks, dh)
    const fallsAt = (at: [number, number, number]): Uint32Array => {
      const f = splitStarField(dl, at)
      expect(f.count).toBe(2000)
      return Uint32Array.from(Array.from(f.heights).filter((h) => dk[h] === 0))
    }
    const from3 = fallsAt(above)
    expect(from3.length).toBeLessThanOrEqual(10)
    const near = fallsAt(close)
    expect(near.length).toBeGreaterThan(300)
    // About LANDFALL_DENSITY per steradian of the patch they cover, at most (slack for chance and for the patch the kept ones span).
    for (const [at, rows] of [[above, from3], [close, near]] as const) {
      if (rows.length < 2) continue
      const sp = skySpread(dx, rows, at)
      expect(rows.length).toBeLessThanOrEqual(LANDFALL_DENSITY * 2 * Math.PI * (1 - Math.cos(sp)) * 2 + 5)
    }
  })

  it('keeps the same blocks whatever order the nearest come in: chosen by height, not by place in the list', () => {
    // A patch of landfalls a few radii off, thick enough to be thinned.
    const rr = rng(8)
    const m = 400
    const px = new Float64Array(m * 3)
    for (let i = 0; i < m; i++) px.set([1e6 + rr() * 2e5, rr() * 2e5, rr() * 2e5], i * 3)
    const hs = Uint32Array.from({ length: m }, (_, i) => 50000 + i * 7)
    const at: [number, number, number] = [0, 0, 0]
    const rows = Uint32Array.from({ length: m }, (_, i) => i)
    const d2 = Float64Array.from(rows, (r) => px[r * 3] ** 2 + px[r * 3 + 1] ** 2 + px[r * 3 + 2] ** 2)
    const a = thinLandfalls({ rows, d2 }, px, hs, at)
    expect(a.rows.length).toBeGreaterThan(0); expect(a.rows.length).toBeLessThan(m)
    const order = Array.from(rows).sort(() => rr() - 0.5)
    const b = thinLandfalls({ rows: Uint32Array.from(order), d2: Float64Array.from(order, (r) => d2[r]) }, px, hs, at)
    const heightsOf = (g: { rows: Uint32Array }): number[] => Array.from(g.rows, (r) => hs[r]).sort((x, y) => x - y)
    expect(heightsOf(b)).toEqual(heightsOf(a))
  })

  it('keeps the same blocks when it thins them: a stable share by height', () => {
    expect(keepRank(12345)).toBe(keepRank(12345))
    const r = Array.from({ length: 10000 }, (_, i) => keepRank(800000 + i))
    expect(r.every((v) => v >= 0 && v < 1)).toBe(true)
    expect(r.filter((v) => v < 0.1).length).toBeGreaterThan(800); expect(r.filter((v) => v < 0.1).length).toBeLessThan(1200)
  })

  it('measures how far a group spreads over the sky', () => {
    const pts = new Float64Array([100, 0, 0, 100, 1, 0, 100, -1, 0])
    expect(skySpread(pts, Uint32Array.from([0, 1, 2]), [0, 0, 0])).toBeCloseTo(Math.atan(1 / 100), 4)
    expect(skySpread(pts, Uint32Array.from([0]), [0, 0, 0])).toBe(0)
    expect(LANDFALL_MIN_SPREAD).toBeGreaterThan(0.001)
  })

  it('gives fewer when the line holds fewer of a kind', () => {
    const few = splitLine(new Float64Array([1, 2, 3, 4, 5, 6, 7, 8, 9]), Uint8Array.from([1, 0, 1]), new Uint8Array(3 * LOOK_BYTES), Uint32Array.from([5, 6, 7]))
    const f = splitStarField(few, [0, 0, 0])
    expect(f.count).toBe(3)
    expect(Array.from(f.heights)).toEqual([5, 6, 7])
  })
})

describe('never a NaN on the graphics card', () => {
  const finite = (v: { dir: number[]; size: number; alpha: number }): void => {
    for (const c of v.dir) expect(Number.isFinite(c)).toBe(true)
    expect(Number.isFinite(v.size)).toBe(true); expect(v.size).toBeGreaterThanOrEqual(1); expect(v.size).toBeLessThanOrEqual(STAR_POINT_MAX)
    expect(Number.isFinite(v.alpha)).toBe(true); expect(v.alpha).toBeGreaterThanOrEqual(0); expect(v.alpha).toBeLessThanOrEqual(1)
  }
  const look = [1.5, 1, 1, 0.2]

  it('a star exactly where you are, or at no distance after a move, is finite and gives no light', () => {
    const atStar = starVertex([0.3, -0.2, 0.1], look, 0.5, [0.3, -0.2, 0.1], 10, 2)
    finite(atStar); expect(atStar.alpha).toBe(0)
    const zero = starVertex([0, 0, 0], look, 0, [0, 0, 0], 10, 2)
    finite(zero); expect(zero.alpha).toBe(0)
  })

  it('a huge distance, a huge shift or a huge clock stays finite', () => {
    finite(starVertex([1, 0, 0], look, 0.2, [1e300, -1e300, 0], 1e12, 2))
    const f = { at: [0, 0, 0] as [number, number, number], far: 1e-300 }
    const s = safeShift(f, [1e300, NaN, -Infinity])
    expect(s[1]).toBe(0)
    expect(safeShift({ at: [0, 0, 0], far: NaN }, [NaN, 1, 2]).every((c) => Number.isFinite(c))).toBe(true)
    for (const c of s) { expect(Number.isFinite(c)).toBe(true); expect(Math.abs(c)).toBeLessThanOrEqual(SHIFT_LIMIT) }
    finite(starVertex([1, 0, 0], look, 0.2, s, 1e12, 2))
    expect(twinkleTime(1e15)).toBeLessThan(3600); expect(twinkleTime(NaN)).toBe(0); expect(twinkleTime(-5)).toBe(0)
  })

  it('bad numbers in any part of a star, or in the pixel ratio, stay finite and dark', () => {
    finite(starVertex([NaN, 0, 0], look, 0.2, [0, 0, 0], 1, 2))
    expect(starVertex([NaN, 0, 0], look, 0.2, [0, 0, 0], 1, 2).alpha).toBe(0)
    finite(starVertex([Infinity, 0, 0], look, 0.2, [0, 0, 0], 1, 2))
    finite(starVertex([1, 0, 0], [NaN, NaN, NaN, NaN], NaN, [0, 0, 0], NaN, NaN))
    finite(starVertex([1, 0, 0], [1e9, 1e9, -1e9, 1e9], -3, [0, 0, 0], 1, 1e9))
    // An ordinary star gives light.
    expect(starVertex([1, 0, 0], look, 0.2, [0, 0, 0], 1, 2).alpha).toBeGreaterThan(0.3)
  })

  it('picked from exactly where a stop is, or with every stop on you, the field is finite', () => {
    const xyz = new Float64Array([5, 5, 5, 6, 5, 5, 5, 9, 5])
    const looksB = new Uint8Array(3 * LOOK_BYTES).fill(200)
    const h = Uint32Array.from([1, 2, 3])
    const on = starField(xyz, looksB, h, [5, 5, 5], 3)
    for (const v of on.places) expect(Number.isFinite(v)).toBe(true)
    const all = starField(new Float64Array([5, 5, 5, 5, 5, 5]), looksB, h, [5, 5, 5], 2)
    for (const v of all.places) expect(Number.isFinite(v)).toBe(true)
    expect(Number.isFinite(all.far)).toBe(true)
    for (let i = 0; i < all.count; i++) finite(starVertex(Array.from(all.places.subarray(i * 3, i * 3 + 3)), Array.from(all.looks.subarray(i * 4, i * 4 + 4)), all.depths[i], safeShift(all, [5, 5, 5]), 1, 2))
  })

  it('saneField hides a star with a bad number and holds the rest to their ranges', () => {
    const f = starField(new Float64Array([1, 0, 0, 0, 2, 0]), new Uint8Array(2 * LOOK_BYTES).fill(9), Uint32Array.from([1, 2]), [0, 0, 0], 2)
    f.places[0] = NaN; f.looks[5] = Infinity; f.tints[4] = 7; f.depths[1] = -2
    saneField(f)
    expect(Array.from(f.places.subarray(0, 3))).toEqual([0, 0, 0]); expect(f.depths[0]).toBe(1)
    expect(starVertex(Array.from(f.places.subarray(0, 3)), Array.from(f.looks.subarray(0, 4)), f.depths[0], [0, 0, 0], 1, 2).alpha).toBe(0)
    // The second had a bad look: hidden too. A clean one is clamped instead.
    expect(f.depths[1]).toBe(1)
    const g = starField(new Float64Array([1, 0, 0]), new Uint8Array(LOOK_BYTES).fill(9), Uint32Array.from([1]), [0, 0, 0], 1)
    g.tints[1] = 7; g.depths[0] = -2; g.looks[0] = 99
    saneField(g)
    expect(g.tints[1]).toBe(1); expect(g.depths[0]).toBe(0); expect(g.looks[0]).toBeCloseTo(STAR_SIZE_MAX, 5)
  })
})

describe('a failed pick', () => {
  it('is asked again on the next move, not every frame and not never', () => {
    const here: [number, number, number] = [1, 2, 3]
    expect(wantsPick({ busy: true, at: null, failedAt: null }, 0, here)).toBe(false)
    expect(wantsPick({ busy: false, at: null, failedAt: null }, 0, here)).toBe(true)
    // Failed here: not again until you move.
    expect(wantsPick({ busy: false, at: null, failedAt: here }, 0, here)).toBe(false)
    expect(wantsPick({ busy: false, at: null, failedAt: here }, 0, [1, 2, 4])).toBe(true)
  })
})

describe('the handover a slice at a time', () => {
  it('copies the line in slices to exactly what one copy would give', () => {
    const n = 1003
    const r = rng(11)
    const src = {
      coords: new Uint8Array(n * 32).map(() => Math.floor(r() * 256)),
      merkles: new Uint8Array(n * 32).map(() => Math.floor(r() * 256)),
      heights: Uint32Array.from({ length: n }, (_, i) => i * 3),
      kinds: Uint8Array.from({ length: n }, (_, i) => i % 3),
    }
    const c = new LineCopy(src, n)
    let slices = 0
    while (!c.step(100)) slices++
    expect(slices + 1).toBe(Math.ceil(n / 100))
    expect(c.done).toBe(true)
    for (let r = 0; r < n; r++) expect(Array.from(c.coords.subarray(r * HEAD_BYTES, (r + 1) * HEAD_BYTES))).toEqual(Array.from(src.coords.subarray(r * 32, r * 32 + HEAD_BYTES)))
    expect(Array.from(c.looks)).toEqual(Array.from(lookBytesOf(src.merkles, n)))
    expect(Array.from(c.heights)).toEqual(Array.from(src.heights))
    expect(Array.from(c.kinds)).toEqual(Array.from(src.kinds))
    // A slice is small enough to stay well inside a frame on a phone.
    expect(HANDOVER_ROWS).toBeLessThanOrEqual(25000)
  })

  it('copies only the rows there were when it began, even if the line grows', () => {
    const src = { coords: new Uint8Array(64).fill(1), merkles: new Uint8Array(64).fill(2), heights: Uint32Array.from([7, 8]), kinds: Uint8Array.from([0, 1]) }
    const c = new LineCopy(src, 1)
    c.step()
    expect(c.count).toBe(1); expect(Array.from(c.heights)).toEqual([7])
  })
})

describe('the worker keeps only each kind', () => {
  it('splits straight from the leading coordinate bytes to what splitting the placed line gives', () => {
    const r = rng(5)
    const n = 300
    const coords = new Uint8Array(n * 32).map(() => Math.floor(r() * 256))
    const kinds = Uint8Array.from({ length: n }, () => (r() < 0.5 ? 1 : 0))
    const looksB = new Uint8Array(n * LOOK_BYTES).map(() => Math.floor(r() * 256))
    const hs = Uint32Array.from({ length: n }, (_, i) => 9000 + i)
    const want = splitLine(coordsToXyz(coords, n), kinds, looksB, hs)
    // The handover's copy: the leading HEAD_BYTES of each coordinate only.
    const c = new LineCopy({ coords, merkles: new Uint8Array(n * 32), heights: hs, kinds }, n)
    while (!c.step(64));
    expect(c.coords.length).toBe(n * HEAD_BYTES)
    const got = splitCoords(c.coords, HEAD_BYTES, kinds, looksB, hs)
    for (const k of ['ports', 'falls'] as const) {
      expect(Array.from(got[k].xyz)).toEqual(Array.from(want[k].xyz))
      expect(Array.from(got[k].looks)).toEqual(Array.from(want[k].looks))
      expect(Array.from(got[k].heights)).toEqual(Array.from(want[k].heights))
    }
    expect(splitCount(got)).toBe(n)
    expect(Array.from(coordsToXyz(c.coords, n, HEAD_BYTES))).toEqual(Array.from(coordsToXyz(coords, n)))
  })
})

describe('the shader keeps its guards', () => {
  // The shader is text; its twin (starVertex) is what the tests run. These pin the guards in the text itself.
  const src = readFileSync(new URL('../../../scene/BlockStars.tsx', import.meta.url), 'utf8')
  it('hides a star it cannot place and clamps every size and light', () => {
    expect(src).toMatch(/bool placed = m > 1e-30 && m < 1e34;/)
    expect(src).toMatch(/vec3 dir = placed \? normalize\(rel \/ m\) : vec3\(0\.0, 0\.0, 1\.0\);/)
    expect(src).toMatch(/vAlpha = placed \? clamp\(/)
    expect(src).toMatch(/gl_PointSize = clamp\(size \* mix\(1\.15, 0\.85, t\) \* clamp\(uPx, 0\.5, 4\.0\), 1\.0, /)
    expect(src).toMatch(/float a = clamp\(core \* core \* clamp\(vAlpha, 0\.0, 1\.0\) \* clamp\(uShow, 0\.0, 1\.0\)/)
    expect(src).toMatch(/gl_FragColor = vec4\(clamp\(vColour, 0\.0, 1\.0\), a\);/)
  })
  it('draws first, behind the cursor box, the black sun and every marker', () => {
    const cursor = readFileSync(new URL('../../../scene/Cursor.tsx', import.meta.url), 'utf8')
    expect(src).toMatch(/p\.renderOrder = -10/)
    expect(src).toMatch(/depthWrite: false/)
    // The cursor's box and lines draw after anything of a lower order, over the stars.
    expect(cursor).toMatch(/renderOrder = 10/)
  })
  it('hands the shader only safe numbers, and asks again after a failed pick only once you move', () => {
    expect(src).toMatch(/u\.uShift\.value = safeShift\(f, at\)/)
    expect(src).toMatch(/u\.uTime\.value = twinkleTime\(time\)/)
    expect(src).toMatch(/const f = saneField\(m\.field\)/)
    expect(src).toMatch(/a\.failedAt = a\.at/)
    expect(src).toMatch(/wantsPick\(a, /)
  })
})
