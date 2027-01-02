/**
 * nameProof.test.ts - the name proof of a public Region Marker tier (DECK-0010 §8.19.12.5) against
 * decks/marker-names-vectors.json at cyberspace master: the seeds, the sizes of each tier, the Lattice proof's primes,
 * attempt, draw, first leaf, residues of its roots, each of its 16 Level 1 checks, every verifier case (accepted and
 * each way of rejecting, with the first failure), the Nexus and Sector derived values, and a prove-and-verify round
 * trip at small heights. The full h20 prove, matched byte for byte, runs only with NAME_PROOF_SLOW=1 (it builds three
 * 89 Mbit roots: tens of seconds and about a gigabyte).
 */

import { describe, expect, it } from 'vitest'
import { BIGINT_BACKEND, RESIDUE_BLOCK, bytesToHex, decodeHopOpenings, hexToBytes, selectWordKernel, sha256, wordAt, wordListSha256 } from 'cyberspace-core'
import v from './fixtures/marker-names-vectors.json'
import {
  NAME_RESIDUE_GRIND_DOMAIN, NAME_RESIDUE_LEAF_DOMAIN, NAME_RESIDUE_PRIME_DOMAIN, NAME_RESIDUE_SAMPLE_DOMAIN, NAME_SEED_DOMAIN,
  MEASURED, NameProofCancelled, checkNamePrice, classifyNameFailures, deriveNamePrimes, estimateNameProofSeconds, nameAttempt, nameGeometry,
  nameLeafHash, namePrime, nameRootResidues, nameSampleIndices, nameSeed, proveName, proveNameAt, regionBases, verifyNameAt,
  verifyNameLevel1,
} from '../nameProof'

const kernel = selectWordKernel()
const P = v.proof_h20
const SEED = hexToBytes(P.seed)
const BASES = regionBases(P.base)
const dec = new TextDecoder()
const text = (b: Uint8Array): string => dec.decode(b)

describe('the name proof: constants and sizes', () => {
  it('has the spec\'s seed and residue domains', () => {
    expect(text(NAME_SEED_DOMAIN)).toBe(v.constants.name_seed_domain)
    const d = v.constants.name_residue_domains
    expect([NAME_RESIDUE_PRIME_DOMAIN, NAME_RESIDUE_LEAF_DOMAIN, NAME_RESIDUE_GRIND_DOMAIN, NAME_RESIDUE_SAMPLE_DOMAIN].map(text)).toEqual([d.prime, d.leaf, d.grind, d.sample])
    expect([NAME_SEED_DOMAIN, NAME_RESIDUE_PRIME_DOMAIN, NAME_RESIDUE_LEAF_DOMAIN, NAME_RESIDUE_GRIND_DOMAIN, NAME_RESIDUE_SAMPLE_DOMAIN].map((x) => x.length)).toEqual([23, 32, 31, 32, 33])
  })

  for (const t of v.constants.tiers) {
    it(`sizes the ${t.name} (h${t.tier})`, () => {
      const g = nameGeometry(Number(t.tier))
      expect({ m: g.m, blocks: g.blocks, depth: g.depth, A: g.A.toString(), mp: g.mpLength }).toEqual({ m: t.m, blocks: t.blocks, depth: t.depth, A: t.A, mp: t.mp_length })
    })
  }

  for (const s of v.seeds) {
    it(`seed: ${s.name}`, () => {
      expect(bytesToHex(nameSeed(s.pubkey, Number(s.tier), s.base, s.title))).toBe(s.seed)
    })
  }
})

describe('the Lattice proof, piece by piece', () => {
  it('derives the primes', () => {
    const first = deriveNamePrimes(SEED, 8, kernel)
    expect(Array.from({ length: 8 }, (_, j) => wordAt(first, j).toString())).toEqual(P.primes_first_8)
    expect(namePrime(SEED, P.m - 1, kernel).toString()).toBe(P.prime_last)
    expect(namePrime(SEED, 5, kernel).toString()).toBe(P.primes_first_8[5])
  })

  it('makes the winning attempt and the first attempt', () => {
    const p0 = BigInt(P.primes_first_8[0])
    const seal = hexToBytes(P.seal)
    const a = nameAttempt(SEED, seal, BigInt(P.attempt.nonce), p0, kernel)
    expect({ seed: bytesToHex(a.seed), g_base: a.gBase.toString(), r_g: a.rG.toString(), G: bytesToHex(a.G) }).toEqual({ seed: P.attempt.seed, g_base: P.attempt.g_base, r_g: P.attempt.r_g, G: P.attempt.G })
    expect(bytesToHex(nameAttempt(SEED, seal, 0n, p0, kernel).G)).toBe(P.attempt_nonce_0)
    expect(P.tags.mn).toBe(P.nonce.toString(16).padStart(16, '0'))
  })

  it('draws the indices and hashes the first leaf', () => {
    expect(nameSampleIndices(hexToBytes(P.G), P.m)).toEqual(P.indices)
    expect(bytesToHex(nameLeafHash(SEED, 0, P.residues_first_8.map(BigInt)))).toBe(P.leaf_0)
  })

  it('computes the roots and region_n modulo p_0 without a root', () => {
    const r = nameRootResidues(BASES, 20, BigInt(P.primes_first_8[0]), kernel)
    expect({ x: r.x.toString(), y: r.y.toString(), z: r.z.toString(), region_n: r.regionN.toString() }).toEqual(P.roots_mod_p0)
    expect(r.regionN.toString()).toBe(P.residues_first_8[0])
  })

  it('matches each of the 16 Level 1 checks', () => {
    const openings = decodeHopOpenings(P.tags.mp, P.depth)!
    v.checks_h20.samples.forEach((s, i) => {
      const p = namePrime(SEED, s.index, kernel)
      expect(p.toString()).toBe(s.prime)
      const r = nameRootResidues(BASES, 20, p, kernel)
      expect({ x: r.x.toString(), y: r.y.toString(), z: r.z.toString() }).toEqual(s.roots_mod_prime)
      expect(r.regionN.toString()).toBe(s.residue)
      expect([s.block, s.position]).toEqual([Math.floor(s.index / RESIDUE_BLOCK), s.index % RESIDUE_BLOCK])
      expect(openings[i].residues.map(String)).toEqual(s.block_residues)
      expect(openings[i].siblings.map(bytesToHex)).toEqual(s.siblings)
      expect(bytesToHex(nameLeafHash(SEED, s.block, openings[i].residues))).toBe(s.leaf)
    })
  })
})

describe('Level 1 (verifier vectors)', () => {
  for (const c of v.verifier) {
    it(`${c.name}: ${c.expected}`, () => {
      const tags = c.tags as { proof?: string; mn?: string; mp?: string }
      const failures = verifyNameLevel1({ pubkey: c.pubkey, tier: Number(c.tier), baseHex: c.base, title: c.title, proof: tags.proof, mn: tags.mn, mp: tags.mp }, kernel)
      expect(failures.length === 0 ? 'accept' : 'reject', c.description).toBe(c.expected)
      if (c.first_failure) {
        const [step, sample] = failures[0].split(':')
        expect(step).toBe(c.first_failure.step)
        if ('sample' in c.first_failure) expect(Number(sample)).toBe(c.first_failure.sample)
        const paid = c.first_failure.step === 'residue' || c.first_failure.step === 'path'
        expect(classifyNameFailures(failures)).toBe(paid ? 'paid-fail' : 'free-fail')
        // The price check alone passes exactly the records whose failure was paid.
        expect(checkNamePrice({ pubkey: c.pubkey, tier: Number(c.tier), baseHex: c.base, title: c.title, proof: tags.proof, mn: tags.mn, mp: tags.mp }, kernel).length === 0).toBe(paid)
      } else {
        expect(classifyNameFailures(failures)).toBe('pass')
      }
    })
  }

  it('refuses a claim that names no region of a public tier', () => {
    const t = P.tags
    expect(verifyNameLevel1({ pubkey: P.pubkey, tier: 16, baseHex: P.base, title: P.title, ...t })).toEqual(['tier'])
    expect(verifyNameLevel1({ pubkey: P.pubkey, tier: 20, baseHex: P.base.slice(0, 63) + '1', title: P.title, ...t })).toEqual(['base'])
  })
})

describe('the Nexus and the Sector, derived', () => {
  for (const d of v.derived) {
    it(`${d.name}: seed, sizes and first primes`, () => {
      const seed = nameSeed(d.pubkey, Number(d.tier), d.base, d.title)
      expect(bytesToHex(seed)).toBe(d.seed)
      const g = nameGeometry(Number(d.tier))
      expect({ m: g.m, blocks: g.blocks, depth: g.depth, A: g.A.toString(), mp: g.mpLength }).toEqual({ m: d.m, blocks: d.blocks, depth: d.depth, A: d.A, mp: d.mp_length })
      const ps = deriveNamePrimes(seed, 8, kernel)
      expect(Array.from({ length: 8 }, (_, j) => wordAt(ps, j).toString())).toEqual(d.primes_first_8)
      if ('roots_mod_p0' in d && d.roots_mod_p0) {
        const r = nameRootResidues(regionBases(d.base), Number(d.tier), wordAt(ps, 0), kernel)
        expect({ x: r.x.toString(), y: r.y.toString(), z: r.z.toString(), region_n: r.regionN.toString() }).toEqual(d.roots_mod_p0)
      }
    })
  }
})

describe('prove and verify at small heights', () => {
  for (const h of [6, 8, 10]) {
    it(`proves at h${h} and verifies its own output, and no tampering passes`, () => {
      const seed = nameSeed(P.pubkey, h, P.base, `Test h${h}`)
      const full = proveNameAt(seed, BASES, h, { kernel })
      expect(full.tags.mp.length).toBe(nameGeometry(h).mpLength)
      expect(verifyNameAt(seed, BASES, h, full.tags, kernel)).toEqual([])
      // The residues really are region_n modulo each prime.
      const j = full.indices[3]
      expect(wordAt(full.residues, j)).toBe(nameRootResidues(BASES, h, wordAt(full.primes, j), kernel).regionN)
      // Another seed (title, claimant, region) fails.
      expect(verifyNameAt(nameSeed(P.pubkey, h, P.base, `Test h${h}!`), BASES, h, full.tags, kernel)).not.toEqual([])
      // A flipped residue in the first opening fails at a residue or a path, after the price.
      const at = (full.indices[0] % RESIDUE_BLOCK) * 16 + 15
      const mp = full.tags.mp.slice(0, at) + ((parseInt(full.tags.mp[at], 16) ^ 1).toString(16)) + full.tags.mp.slice(at + 1)
      expect(classifyNameFailures(verifyNameAt(seed, BASES, h, { ...full.tags, mp }, kernel))).toBe('paid-fail')
    })
  }

  it('reports progress up to 1 and stops when cancelled', () => {
    const seed = nameSeed(P.pubkey, 10, P.base, 'Progress')
    const seen: number[] = []
    proveNameAt(seed, BASES, 10, { kernel, onProgress: (f) => seen.push(f) })
    expect(seen.at(-1)).toBe(1)
    expect(seen.every((f, i) => i === 0 || f >= seen[i - 1] - 1e-9)).toBe(true)
    const ac = new AbortController()
    ac.abort()
    expect(() => proveNameAt(seed, BASES, 10, { kernel, signal: ac.signal })).toThrow(NameProofCancelled)
  })

  it('proves only the public tiers through proveName', () => {
    expect(() => proveName({ pubkey: P.pubkey, tier: 16, baseHex: P.base, title: 'x' })).toThrow()
  })
})

describe('how long on this device', () => {
  it('grows with the tier and says a browser cannot make a Nexus or a Sector with BigInt', () => {
    const l = estimateNameProofSeconds(20)
    const n = estimateNameProofSeconds(24)
    const s = estimateNameProofSeconds(30)
    expect(l.browserCan).toBe(true)
    expect(n.seconds).toBeGreaterThan(l.seconds * 10)
    expect(n.browserCan).toBe(false)
    expect(s.browserCan).toBe(false)
    expect(s.seconds).toBeGreaterThan(n.seconds)
    // A device twice as slow at an h20 root takes twice as long.
    expect(estimateNameProofSeconds(20, 2 * MEASURED.h20RootSeconds).seconds).toBeCloseTo(2 * l.seconds, 6)
  })
})

describe.runIf(process.env.NAME_PROOF_SLOW === '1')('the full Lattice proof (NAME_PROOF_SLOW=1)', () => {
  it('proves h20 byte for byte as proof_h20', () => {
    const t0 = Date.now()
    const full = proveNameAt(SEED, BASES, 20, { kernel, backend: BIGINT_BACKEND })
    const ms = Date.now() - t0
    process.stderr.write(`h20 name proof: ${ms} ms ${JSON.stringify(full.ms)}\n`)
    expect(bytesToHex(full.seal)).toBe(P.seal)
    expect(bytesToHex(wordListSha256(full.primes))).toBe(P.primes_sha256)
    expect(bytesToHex(wordListSha256(full.residues))).toBe(P.residues_sha256)
    expect(Number(full.nonce)).toBe(P.nonce)
    expect(bytesToHex(sha256(new TextEncoder().encode(full.tags.mp)))).toBe(P.mp_sha256)
    expect(full.tags).toEqual(P.tags)
  }, 20 * 60_000)
})

describe('off the main thread (inline under the test runner)', () => {
  it('verifies the Lattice proof and classifies a junk one', async () => {
    const { verifyNameOffThread } = await import('../nameProofOffThread')
    const c = { pubkey: P.pubkey, tier: 20, baseHex: P.base, title: P.title }
    expect(await verifyNameOffThread({ ...c, ...P.tags })).toBe('pass')
    expect(await verifyNameOffThread({ ...c, ...P.tags, title: 'Other' })).toBe('free-fail')
  })
  it('rejects a cancelled proof with NameProofCancelled, and a sealed tier with an error', async () => {
    const { proveNameOffThread } = await import('../nameProofOffThread')
    const ac = new AbortController()
    ac.abort()
    await expect(proveNameOffThread({ pubkey: P.pubkey, tier: 20, baseHex: P.base, title: P.title }, { signal: ac.signal })).rejects.toBeInstanceOf(NameProofCancelled)
    await expect(proveNameOffThread({ pubkey: P.pubkey, tier: 16, baseHex: P.base, title: P.title })).rejects.toThrow()
  })
})
