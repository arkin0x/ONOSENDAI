/**
 * terrainGenerate.test.ts - TERRAIN's ground (lib/terrain/generate.ts),
 * revision 2: the survey seed, the ChaCha20 stream, cube K and the open
 * space of the DECK's test vector chunks are revision 1's
 * (fixtures/deck0009-vectors.json, from the draft's blocks-vectors.json),
 * filled only by features; terrain K is the spec's; every feature and rare
 * block waits for the K it needs (revision 4's rare band for the hardness,
 * |K - 8|, of the chunk's most extreme cube, and inside that cube); the
 * rare thresholds are the owner's targets, revision 4's recomputed exactly;
 * the reach rule is the DECK's; a pinned chunk stays block for block; and a
 * chunk is fast enough for a phone.
 */

import { describe, expect, it } from 'vitest'
import { bigintTo32Bytes, deriveRegionKeys, terrainK, xyzToCoord, coordToXyz } from 'cyberspace-core'
import { sha256 } from '@noble/hashes/sha2.js'
import { fastCoordBytes, chunkKey, parseChunkKey, chunkOf, CELLS, type ChunkBase } from '../terrain/coords'
import { B, FEATURES, FEATURES_R3, HARDNESS_AT_LEAST, HUNT_MINUTES, MAXK_AT_LEAST, RARE, RARE_HOURS_R4, RARE_ODDS, RARE_ODDS_R4, RARE_TARGET, RARE_TARGET_R4, SURVEYS_PER_HOUR, chacha20Keystream, chunkMaxHardness, chunkMaxK, cubeK, fineStream, generate, hardness, kAt, rareOddsOf, rareOneInR4, rareTargetOf, surveySeed } from '../terrain/generate'
import { reachDistance } from '../terrain/world'
import { EMPTY, KINDS, blockKind, blockName, DECK_TO_KIND } from '../terrain/blocks'
import { regionKeyAt } from '../shardCrypto'
import VECTORS from './fixtures/deck0009-vectors.json'
import M from './fixtures/deck0009-blocks-vectors.json'

function rng(seed: number): () => number {
  let a = seed >>> 0
  return () => { a = (a + 0x6d2b79f5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296 }
}
function axis(r: () => number): bigint {
  let v = 0n
  for (let i = 0; i < 3; i++) v = (v << 32n) | BigInt((r() * 4294967296) >>> 0)
  return v & ((1n << 85n) - 1n)
}
const randomChunk = (r: () => number, plane = 0): ChunkBase => chunkOf(axis(r), axis(r), axis(r), plane)
const hex = (b: Uint8Array): string => Array.from(b, (x) => x.toString(16).padStart(2, '0')).join('')
const unhex = (s: string): Uint8Array => Uint8Array.from(s.match(/../g)!.map((h) => parseInt(h, 16)))
/** sha256 of the first vector chunk's revision 2 ground. */
const PINNED = 'e5ff10f286cb54015644230673f999ace28fb000cb268aacce577323efe96f16'
const base = (c: { X: string; Y: string; Z: string; plane: number }): ChunkBase => ({ x: BigInt(c.X), y: BigInt(c.Y), z: BigInt(c.Z), plane: c.plane })

describe('the table-driven coordinate builder', () => {
  it('writes exactly what cyberspace-core writes, on random coordinates and the axis ends', () => {
    const r = rng(5)
    const max = (1n << 85n) - 1n
    const cases: Array<[bigint, bigint, bigint, number]> = [[0n, 0n, 0n, 0], [max, max, max, 1], [max, 0n, max, 0], [1n, 2n, 3n, 1]]
    for (let i = 0; i < 400; i++) cases.push([axis(r), axis(r), axis(r), i & 1])
    for (const [x, y, z, p] of cases) expect(hex(fastCoordBytes(x, y, z, p))).toBe(hex(bigintTo32Bytes(xyzToCoord(x, y, z, p as 0 | 1))))
  })

  it('names chunks the same way on every device, and reads the name back', () => {
    const c = chunkOf(0x12345n, 0x6789an, 0xbcdefn, 1)
    expect(c).toEqual({ x: 0x12340n, y: 0x67880n, z: 0xbcde0n, plane: 1 })
    expect(parseChunkKey(chunkKey(c))).toEqual(c)
    expect(parseChunkKey('1:12345:0:0')).toBeNull()
  })
})

describe('terrain K', () => {
  it('is the spec\'s own, gibson by gibson', () => {
    const r = rng(11)
    for (let i = 0; i < 40; i++) {
      const x = axis(r), y = axis(r), z = axis(r), p = (i & 1) as 0 | 1
      expect(kAt(x, y, z, p)).toBe(terrainK(x, y, z, p))
    }
  })
})

describe('DECK-0009 test vectors', () => {
  it('ChaCha20 gives the RFC keystream the DECK checks', () => {
    const c = VECTORS.chacha20_check
    expect(hex(chacha20Keystream(unhex(c.key), 32))).toBe(c.keystream_head)
  })

  for (const c of VECTORS.chunks) {
    it(`the ${c.name} chunk: the survey seed, the stream, cube K, and revision 1's open space filled only by features`, () => {
      const b = base(c)
      const seed = surveySeed(b)
      expect(hex(seed)).toBe(c.survey_seed)
      // The seed is never the region key (DECK §3.2).
      expect(hex(seed)).not.toBe(hex(deriveRegionKeys(regionKeyAt(b, 5, 5).regionN!).locationDecryptionKey))
      expect(hex(fineStream(b).slice(0, 32))).toBe(c.stream_head)
      const g = generate(b)
      expect(g.family).toBe(c.family)
      // The cube K the DECK lists: the 64 cubes' own corners of the 5 by 5 by 5 lattice.
      const cubes: number[] = []
      for (let y = 0; y < 4; y++) for (let z = 0; z < 4; z++) for (let x = 0; x < 4; x++) cubes.push(g.kInt[x + 5 * (z + 5 * y)])
      expect(cubes).toEqual(c.cube_K)
      // Revision 2 keeps revision 1's caves: the cells left open are revision 1's open cells, less those features fill.
      let open = 0, filled = 0
      for (const id of g.blocks) {
        if (id === EMPTY) open++
        else if (id === B.TIDEWATER || id === B.LUMENWOOD || id === B.CANOPY) filled++
      }
      expect(open).toBeLessThanOrEqual(c.counts['0'])
      expect(open + filled).toBeGreaterThanOrEqual(c.counts['0'])
      expect(g.maxK).toBe(Math.max(...c.cube_K))
      expect(chunkMaxK(b)).toBe(g.maxK)
    })
  }

  for (const v of VECTORS.reach) {
    it(`reach: ${v.name}`, () => {
      const at = coordToXyz(BigInt(`0x${v.coord}`))
      const chunk = { x: BigInt(v.chunk[0]), y: BigInt(v.chunk[1]), z: BigInt(v.chunk[2]), plane: Number(v.chunk[3]) }
      const d = reachDistance({ x: at.x, y: at.y, z: at.z, plane: at.plane }, chunk)
      expect(d === Infinity ? null : d).toBe(v.distance)
      expect(d <= 16).toBe(v.within_reach)
    })
  }
})

describe('the ground', () => {
  it('is the same for the same chunk, every time, and differs between chunks and planes', () => {
    const c = base(VECTORS.chunks[0])
    const a = hex(sha256(generate(c).blocks))
    expect(hex(sha256(generate({ ...c }).blocks))).toBe(a)
    expect(hex(sha256(generate({ ...c, x: c.x + 32n }).blocks))).not.toBe(a)
    expect(hex(sha256(generate({ ...c, plane: 1 }).blocks))).not.toBe(a)
  })

  it('stays block for block on a pinned chunk (a change here is a new revision)', () => {
    const g = generate(base(VECTORS.chunks[0]))
    expect(hex(sha256(g.blocks))).toBe(PINNED)
  })

  it('every block it makes has one of our names, never another game\'s', () => {
    const r = rng(21)
    const names = new Set(KINDS.map((k) => k.name))
    for (let i = 0; i < 4; i++) {
      for (const id of generate(randomChunk(r, i & 1)).blocks) {
        if (id === EMPTY) continue
        expect(DECK_TO_KIND[id]).toBeDefined()
        expect(names.has(blockName(id))).toBe(true)
      }
    }
    expect(blockKind(300)?.name).toBe('Unknown block')
    for (const k of KINDS) expect(blockKind(k.id)).toBe(k)
  })
})

describe('terrain K decides', () => {
  it('the rare band, Cobaltine, Prismite, Glowcore and Magmaflow appear only where K allows, the rare ones as single blocks', () => {
    const r = rng(77)
    const gate = new Map<number, number>([[B.COBALTINE, FEATURES.cobaltine.minK], [B.GLOWCORE, FEATURES.glowcore.minK], [B.MAGMAFLOW, FEATURES.magma.minK], ...RARE.map(([id, k]) => [id, k] as [number, number])])
    const rare = new Set(RARE.map(([id]) => id))
    const chunks = [...VECTORS.chunks.map(base)]
    for (let i = 0; i < 6; i++) chunks.push(randomChunk(r))
    // Every chance raised to 1, so the gates are what is tested.
    const odds = { features: Object.fromEntries(Object.entries(FEATURES).map(([k, v]) => [k, { ...v, t: 2 ** 32 }])) as unknown as typeof FEATURES, rare: RARE.map(([id, k]) => [id, k, 2 ** 32] as const), pools: 2 ** 32 }
    let seen = 0
    for (const c of chunks) {
      const g = generate(c, odds)
      const n = new Map<number, number>()
      for (let o = 0; o < CELLS; o++) {
        const id = g.blocks[o]
        const min = gate.get(id)
        if (min === undefined) continue
        seen++
        n.set(id, (n.get(id) ?? 0) + 1)
        // Veins and pockets wait for their cube's K; the rare band for the chunk's costliest cube.
        expect(rare.has(id) ? g.maxK : cubeK(g, o)).toBeGreaterThanOrEqual(min)
      }
      for (const id of rare) expect(n.get(id) ?? 0).toBeLessThanOrEqual(1)
    }
    expect(seen).toBeGreaterThan(0)
  })
})

describe('revision 4: the rare band reads hardness, |K - 8|, at either end of K', () => {
  // The most extreme cube, as the DECK defines it: the greatest hardness, then the higher K, then the first in order.
  const extreme = (kInt: Uint8Array): { cube: number; h: number } => {
    let cube = 0, h = -1, k = -1
    for (let c = 0; c < 64; c++) {
      const kc = kInt[(c & 3) + 5 * (((c >> 2) & 3) + 5 * (c >> 4))]
      if (hardness(kc) > h || (hardness(kc) === h && kc > k)) { cube = c; h = hardness(kc); k = kc }
    }
    return { cube, h }
  }
  it('places each rare block, one at most, only where the most extreme cube\'s hardness allows, and inside that cube', () => {
    const r = rng(78)
    const gate = new Map(RARE_ODDS_R4.map(([id, h]) => [id, h]))
    // The DECK's revision 4 chunks too: low-relic and low-two have their most extreme cube at the cheap end.
    const chunks = [...VECTORS.chunks.map(base), ...M.revision_4.chunks.map(base)]
    for (let i = 0; i < 6; i++) chunks.push(randomChunk(r))
    const odds = { features: FEATURES_R3, rare: RARE_ODDS_R4.map(([id, h]) => [id, h, 2 ** 32] as const) }
    let seen = 0, low = 0
    for (const c of chunks) {
      const g = generate(c, odds, 4)
      const e = extreme(g.kInt)
      expect(g.maxHardness).toBe(e.h)
      expect(chunkMaxHardness(c)).toBe(e.h)
      const n = new Map<number, number>()
      for (let o = 0; o < CELLS; o++) {
        const min = gate.get(g.blocks[o])
        if (min === undefined) continue
        seen++
        if (cubeK(g, o) < 8) low++
        n.set(g.blocks[o], (n.get(g.blocks[o]) ?? 0) + 1)
        expect(g.maxHardness).toBeGreaterThanOrEqual(min)
        const x = o & 31, z = (o >> 5) & 31, y = o >> 10
        expect((x >> 3) + 4 * ((z >> 3) + 4 * (y >> 3)), 'in the most extreme cube').toBe(e.cube)
      }
      for (const id of gate.keys()) expect(n.get(id) ?? 0).toBeLessThanOrEqual(1)
    }
    expect(seen).toBeGreaterThan(0)
    expect(low, 'a cheap extreme cube holds rare blocks too').toBeGreaterThan(0)
  })

  it('a chunk\'s K spans at most 4, so from hardness 3 its most extreme cubes are at one end only', () => {
    const r = rng(79)
    for (let i = 0; i < 40; i++) {
      const g = generate(randomChunk(r), null, 4)
      const ks: number[] = []
      for (let c = 0; c < 64; c++) ks.push(g.kInt[(c & 3) + 5 * (((c >> 2) & 3) + 5 * (c >> 4))])
      expect(Math.max(...ks) - Math.min(...ks)).toBeLessThanOrEqual(4)
      // Where the costly end is the more extreme (or ties), the most extreme cube is the costliest.
      if (g.maxK - 8 >= 8 - Math.min(...ks)) expect(g.maxHardness).toBe(g.maxK - 8)
    }
  })
})

/** The exact share of chunks whose most extreme cube reaches hardness h, as a fraction [num, den] (DECK-0009 §3.9). */
function hardnessShare(h: number): [bigint, bigint] {
  const binom = (n: number, k: number): bigint => { let v = 1n; for (let i = 0; i < k; i++) v = (v * BigInt(n - i)) / BigInt(i + 1); return v }
  const all = 16n ** 64n
  let num = 0n
  for (let s = 0; s <= 12; s++) {
    let below = 0n
    for (let n = 0; n <= 4; n++) if (Math.abs(s + n - 8) < h) below += binom(4, n)
    num += binom(12, s) * (all - below ** 64n)
  }
  return [num, 4096n * all]
}

describe('the rare band\'s thresholds', () => {
  it('revision 4: the doubling curve, 17 surveys an hour and a 30-minute hunt, over the exact share of each hardness', () => {
    expect([SURVEYS_PER_HOUR, HUNT_MINUTES]).toEqual([17, 30])
    expect(RARE_ODDS_R4.map(([id]) => RARE_HOURS_R4[id])).toEqual([2, 4, 8, 16, 32, 64, 128])
    expect(RARE_ODDS_R4.map(([id]) => rareOneInR4(id))).toEqual([26, 60, 128, 264, 536, 1080, 2168])
    // The least hardness is revision 3's least K less 8, row for row, in the same order.
    expect(RARE_ODDS_R4.map(([id, h]) => [id, h + 8])).toEqual(RARE.map(([id, k]) => [id, k]))
    for (const [id, h, t] of RARE_ODDS_R4) {
      const [num, den] = hardnessShare(h)
      expect(t).toBe(Number(((1n << 32n) * den) / (BigInt(rareOneInR4(id)) * num)))
      expect(t).toBeLessThan(2 ** 32)
      expect(RARE_TARGET_R4[id]).toBe(1 / rareOneInR4(id))
      expect((HARDNESS_AT_LEAST[h] * t) / 4294967296).toBeCloseTo(RARE_TARGET_R4[id], 9)
    }
    for (let h = 0; h <= 8; h++) {
      const [num, den] = hardnessShare(h)
      expect(HARDNESS_AT_LEAST[h]).toBeCloseTo(Number((num * 10n ** 15n) / den) / 1e15, 12)
    }
    expect(rareOddsOf(4)).toBe(RARE_ODDS_R4)
    expect(rareOddsOf(3)).toBe(RARE_ODDS)
    expect(rareTargetOf(4)).toBe(RARE_TARGET_R4)
    expect(rareTargetOf(3)).toBe(RARE_TARGET)
  })


  it('are floor(2^32 x target / eligible share), so a surveyed chunk holds each at the owner\'s rate', () => {
    for (const [id, k, t] of RARE_ODDS) {
      expect(t).toBe(Math.floor(4294967296 * Math.min(1, RARE_TARGET[id] / MAXK_AT_LEAST[k])))
      expect((MAXK_AT_LEAST[k] * t) / 4294967296).toBeCloseTo(RARE_TARGET[id], 9)
    }
    expect(RARE_ODDS.map(([id, k]) => [id, k])).toEqual(RARE.map(([id, k]) => [id, k]))
  })
})

describe('revision 4\'s rare band lands on the doubling curve (statistical; the full 1,000,000-chunk run is scripts/terrain-rev4/verify.mjs)', () => {
  // A row's chance per surveyed chunk is (share of chunks eligible) x (threshold / 2^32) x (chance its cube has rock to
  // hold the block). The first is measured here over many chunks from their digests, the third with the full generator
  // and every chance raised to 1; the product must be the curve's 1 in N within the sampling tolerance.
  it('eligibility over 6,000 random chunks matches the exact shares, and every row\'s rate per chunk is the curve\'s within tolerance', () => {
    const r = rng(4004)
    const N = 6000
    const atLeast = new Array(9).fill(0)
    for (let i = 0; i < N; i++) {
      const h = chunkMaxHardness(randomChunk(r, i & 1))
      for (let x = 0; x <= h; x++) atLeast[x]++
    }
    // Placement given eligibility, with the full generator and every rare chance at 1, over 120 chunks of hardness 6 or
    // more at both ends of K (so every row is eligible): the cube nearly always has rock to hold the block.
    const forced = { features: FEATURES_R3, rare: RARE_ODDS_R4.map(([id, h]) => [id, h, 2 ** 32] as const) }
    let tried = 0, placed = 0, low = 0
    const rr = rng(4005)
    while (tried < 120) {
      const c = randomChunk(rr, tried & 1)
      if (chunkMaxHardness(c) < 6) continue
      const g = generate(c, forced, 4)
      tried++
      let lowest = 16
      for (let cube = 0; cube < 64; cube++) lowest = Math.min(lowest, g.kInt[(cube & 3) + 5 * (((cube >> 2) & 3) + 5 * (cube >> 4))])
      if (lowest <= 2) low++
      for (const [id] of RARE_ODDS_R4) if (g.blocks.includes(id)) placed++
    }
    const placement = placed / (tried * RARE_ODDS_R4.length)
    expect(placement).toBeGreaterThan(0.98)
    expect(low, 'both ends of K are in the forced sample').toBeGreaterThan(20)
    expect(low).toBeLessThan(100)
    for (const [id, least, t] of RARE_ODDS_R4) {
      const share = atLeast[least] / N, exact = HARDNESS_AT_LEAST[least]
      const se = Math.sqrt((exact * (1 - exact)) / N)
      expect(Math.abs(share - exact), `share at hardness ${least}`).toBeLessThan(4 * se)
      // The rate this sample predicts against the curve's 1 in N: within four standard errors of the share, and the
      // placement shortfall (under 2%).
      const rate = share * (t / 2 ** 32) * placement, target = 1 / rareOneInR4(id)
      const tol = target * (4 * se / exact + (1 - placement) + 1e-9)
      expect(Math.abs(rate - target), `row ${id}: ${rate} vs 1 in ${rareOneInR4(id)}`).toBeLessThan(tol)
    }
  }, 120_000)
})

describe('speed', () => {
  it('generates a chunk well inside a phone\'s frame budget on this machine', () => {
    const r = rng(3)
    generate(randomChunk(r))
    const times: number[] = []
    for (let i = 0; i < 7; i++) {
      const c = randomChunk(r)
      const t0 = performance.now()
      generate(c)
      times.push(performance.now() - t0)
    }
    times.sort((a, b) => a - b)
    // Tens of milliseconds here unloaded; the bound leaves room for a loaded test machine.
    expect(times[3]).toBeLessThan(250)
  })
})
