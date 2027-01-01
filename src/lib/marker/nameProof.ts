/**
 * nameProof.ts - the name proof of a public Region Marker tier (DECK-0010 §8.19.12.5): the hop residue openings of
 * CYBERSPACE_V2.md §5.9 to §5.11, applied to a region's own integer region_n = pi(pi(cantor_x, cantor_y), cantor_z) at
 * the tier's height, under their own seed and four NAME domains, so a name proof never counts as a hop proof nor the
 * reverse. Only someone who built (or paid for) the region's three Cantor roots can make one; anyone can check one at
 * Level 1 without a root.
 *
 * cyberspace-core's hop functions bake the HOP domains and a previous_event_id into their hashes, so the parts that
 * hash (prime starts, leaves, the attempt's seed and G, the draw) are written here over the name seed and domains.
 * Everything that does not hash is core's, unchanged: the word kernel's prime search, root residues and pairings
 * (WordKernel.searchPrimes, rootResidue, pairMod), the big-number backend's roots, product tree, pairings modulo Q
 * and remainder tree (BigBackend), the price test, and the openings' encoding, which is domain free.
 *
 * Pure: no store, no relay, no worker. lib/marker/nameProofOffThread.ts runs it off the main thread.
 */

import {
  BIGINT_BACKEND, HOP_SAMPLES, RESIDUE_BLOCK, PAD_LEAF, be32, be64, coordToXyz, decodeHopNonce, decodeHopOpenings,
  decodeSeal, encodeHopNonce, encodeHopOpenings, encodeSeal, hexToBytes, hexToCoord, hopMerkleDepth, hopOpeningsLength,
  hopRerollBudget, hopResidueCount, meetsPrice, selectWordKernel, sha256, sha256FromMidstate, sha256Midstate,
  verifyHopPath, wordAt, wordList, type BigBackend, type HopAttempt, type HopOpening, type HopSealTree, type WordKernel,
  type WordList,
} from 'cyberspace-core'
import { bigintBitLimit, cantorTreeBits } from '../proofCapability'
import { PUBLIC_TIERS, isPublicTier } from './markerTiers'

const ascii = (s: string): Uint8Array => new TextEncoder().encode(s)

/** seed = SHA256(NAME_SEED_DOMAIN || claimant || u8(tier) || base || utf8(title)): 23 bytes. */
export const NAME_SEED_DOMAIN = ascii('CYBERSPACE_NAME_SEED_V1')
/** The four domains in place of the hop's (§8.19.12.5): 32, 31, 32 and 33 bytes. */
export const NAME_RESIDUE_PRIME_DOMAIN = ascii('CYBERSPACE_NAME_RESIDUE_PRIME_V1')
export const NAME_RESIDUE_LEAF_DOMAIN = ascii('CYBERSPACE_NAME_RESIDUE_LEAF_V1')
export const NAME_RESIDUE_GRIND_DOMAIN = ascii('CYBERSPACE_NAME_RESIDUE_GRIND_V1')
export const NAME_RESIDUE_SAMPLE_DOMAIN = ascii('CYBERSPACE_NAME_RESIDUE_SAMPLE_V1')
/** The attempt's tree height, as for hops: its base comes from the attempt's seed, not from the region. */
export const NAME_GRIND_HEIGHT = 12

const AXIS_MASK = (1n << 85n) - 1n
const TWO_61 = 1n << 61n
const HEX64 = /^[0-9a-f]{64}$/

function concat(...parts: Uint8Array[]): Uint8Array {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0))
  let at = 0
  for (const p of parts) { out.set(p, at); at += p.length }
  return out
}

function toBig(bytes: Uint8Array): bigint {
  let n = 0n
  for (const b of bytes) n = (n << 8n) | BigInt(b)
  return n
}

/** The three axis bases of a region from its base coordinate (plane bit ignored: a region and its twin share it). */
export function regionBases(baseHex: string): { x: bigint; y: bigint; z: bigint } {
  const p = coordToXyz(hexToCoord(baseHex))
  return { x: p.x, y: p.y, z: p.z }
}

// ---------- the seed and the sizes ----------

/** The name seed (§8.19.12.5): it binds the proof to one claimant, one region and one title. */
export function nameSeed(pubkeyHex: string, tier: number, baseHex: string, title: string): Uint8Array {
  if (!HEX64.test(pubkeyHex) || !HEX64.test(baseHex)) throw new Error('the claimant and the base are 64 lowercase hex')
  if (!Number.isInteger(tier) || tier < 0 || tier > 255) throw new Error('the tier is one byte')
  return sha256(concat(NAME_SEED_DOMAIN, hexToBytes(pubkeyHex), Uint8Array.of(tier), hexToBytes(baseHex), ascii(title)))
}

/** What a prover and a verifier derive from the height alone. */
export interface NameGeometry {
  /** h_max: every axis is at the tier's height. */
  height: number
  /** m, the residue count. */
  m: number
  /** m / 8 leaves before padding. */
  blocks: number
  /** Levels of the seal's tree above its leaves. */
  depth: number
  /** The price in attempts: max(1, 3 B(height)), three axes at full height. */
  A: bigint
  /** Characters of the mp tag. */
  mpLength: number
}

/**
 * The sizes of a name proof at a height (§8.19.12.5, the table: h20 m 365,288, depth 16, A 134,478; h24 5,844,528,
 * 20, 3,397,155; h30 374,049,408, 26, 440,768,442). Any height works, so a test can prove at a small one; only 20,
 * 24 and 30 are tiers.
 */
export function nameGeometry(height: number): NameGeometry {
  const m = hopResidueCount(height)
  if (m > BigInt(Number.MAX_SAFE_INTEGER)) throw new Error('a residue list this long cannot be held')
  const depth = hopMerkleDepth(m)
  const B = hopRerollBudget(height)
  const A = 3n * B > 1n ? 3n * B : 1n
  return { height, m: Number(m), blocks: Number(m) / RESIDUE_BLOCK, depth, A, mpLength: hopOpeningsLength(depth) }
}

// ---------- the primes (§5.9 with the name domain and the seed) ----------

function checkSeed(seed: Uint8Array): void {
  if (seed.length !== 32) throw new Error('a name seed is 32 bytes')
}

/**
 * Where the search for p_j starts: the first 8 bytes of SHA256(NAME_RESIDUE_PRIME_DOMAIN || seed || be64(j)), shifted
 * right 4 bits, plus 2^61, made odd. The domain and the seed are exactly one 64-byte block, so one midstate serves
 * every j.
 */
export function namePrimeStarts(seed: Uint8Array, m: number, from = 0): WordList {
  checkSeed(seed)
  const mid = sha256Midstate(concat(NAME_RESIDUE_PRIME_DOMAIN, seed))
  const starts = wordList(m)
  for (let k = 0; k < m; k++) {
    const digest = sha256FromMidstate(mid, be64(from + k))
    const view = new DataView(digest.buffer, digest.byteOffset, 32)
    const h32 = view.getUint32(0), l32 = view.getUint32(4)
    starts[2 * k] = 2 ** 29 + (h32 >>> 4)
    starts[2 * k + 1] = (((h32 & 15) << 28) | (l32 >>> 4) | 1) >>> 0
  }
  return starts
}

/** p_0 to p_(m-1), in one batch through the kernel's prime search. */
export function deriveNamePrimes(seed: Uint8Array, m: number, kernel: WordKernel = selectWordKernel()): WordList {
  const out = wordList(m)
  kernel.searchPrimes(namePrimeStarts(seed, m), out)
  return out
}

/** p_j alone, as a verifier derives the 17 it needs. */
export function namePrime(seed: Uint8Array, j: number, kernel: WordKernel = selectWordKernel()): bigint {
  const out = wordList(1)
  kernel.searchPrimes(namePrimeStarts(seed, 1, j), out)
  return wordAt(out, 0)
}

/** The reference's start for p_j as a bigint, for the vectors. */
export function namePrimeStart(seed: Uint8Array, j: number): bigint {
  const s = namePrimeStarts(seed, 1, j)
  const v = wordAt(s, 0)
  if (v < TWO_61) throw new Error('a prime start is at least 2^61')
  return v
}

// ---------- residues of region_n ----------

/** Each axis root modulo p and region_n modulo p, in word arithmetic: no root, no region_n. */
export function nameRootResidues(bases: { x: bigint; y: bigint; z: bigint }, height: number, p: bigint, kernel: WordKernel = selectWordKernel()): { x: bigint; y: bigint; z: bigint; regionN: bigint } {
  const x = kernel.rootResidue(p, bases.x, height)
  const y = kernel.rootResidue(p, bases.y, height)
  const z = kernel.rootResidue(p, bases.z, height)
  return { x, y, z, regionN: kernel.pairMod(p, kernel.pairMod(p, x, y), z) }
}

/**
 * Every residue r_j = region_n mod p_j without region_n: the product tree once, the three roots reduced modulo Q and
 * paired there twice, then one descent of the remainder tree. A hop also pairs in a temporal axis; a name has none.
 * The roots stay the caller's; what is made here through the backend is released here.
 */
export function computeNameResidues<N>(primes: WordList, roots: { x: N; y: N; z: N }, backend: BigBackend<N>): WordList {
  const residues = wordList(primes.length / 2)
  const tree = backend.productTree(primes)
  try {
    const xy = backend.pairModQ(tree, roots.x, roots.y)
    let region: N
    try { region = backend.pairModQ(tree, xy, roots.z) } finally { backend.release?.(xy) }
    try { backend.remainders(tree, region, residues) } finally { backend.release?.(region) }
  } finally {
    backend.releaseTree?.(tree)
  }
  return residues
}

// ---------- the seal (§5.10 with the name leaf domain) ----------

/** leaf_b = SHA256(NAME_RESIDUE_LEAF_DOMAIN || seed || be64(b) || be64(r_8b) || ... || be64(r_8b+7)). */
export function nameLeafHash(seed: Uint8Array, block: number, residues: readonly bigint[]): Uint8Array {
  checkSeed(seed)
  if (residues.length !== RESIDUE_BLOCK) throw new Error('a leaf holds exactly one block of 8 residues')
  return sha256(concat(NAME_RESIDUE_LEAF_DOMAIN, seed, be64(block), ...residues.map((r) => be64(r))))
}

/** The seal over the residues, every level kept (leaves padded with PAD_LEAF), in core's HopSealTree shape. */
export function nameSealTree(seed: Uint8Array, residues: WordList): HopSealTree {
  checkSeed(seed)
  const m = residues.length / 2
  if (m < RESIDUE_BLOCK || m % RESIDUE_BLOCK !== 0) throw new Error('the residues come in whole blocks of 8')
  const blocks = m / RESIDUE_BLOCK
  const width = 2 ** hopMerkleDepth(BigInt(m))
  const leaves = new Uint8Array(32 * width)
  for (let b = blocks; b < width; b++) leaves.set(PAD_LEAF, 32 * b)
  const D = NAME_RESIDUE_LEAF_DOMAIN.length
  const preimage = new Uint8Array(D + 32 + 8 + 8 * RESIDUE_BLOCK)
  preimage.set(NAME_RESIDUE_LEAF_DOMAIN, 0)
  preimage.set(seed, D)
  const view = new DataView(preimage.buffer)
  const at = D + 32
  for (let b = 0; b < blocks; b++) {
    view.setUint32(at, Math.floor(b / 2 ** 32))
    view.setUint32(at + 4, b >>> 0)
    for (let k = 0; k < 2 * RESIDUE_BLOCK; k++) view.setUint32(at + 8 + 4 * k, residues[2 * RESIDUE_BLOCK * b + k])
    leaves.set(sha256(preimage), 32 * b)
  }
  const levels = [leaves]
  let below = leaves
  for (let n = width; n > 1; n /= 2) {
    const level = new Uint8Array(16 * n)
    for (let i = 0; i < n / 2; i++) level.set(sha256(below.subarray(64 * i, 64 * i + 64)), 32 * i)
    levels.push(level)
    below = level
  }
  return { seal: below.slice(0, 32), levels }
}

/** The opening of one block: its 8 residues and its siblings from the leaf level up. */
export function openNameBlock(tree: HopSealTree, residues: WordList, block: number): HopOpening {
  const values: bigint[] = []
  for (let k = 0; k < RESIDUE_BLOCK; k++) values.push(wordAt(residues, block * RESIDUE_BLOCK + k))
  const siblings: Uint8Array[] = []
  let i = block
  for (let l = 0; l < tree.levels.length - 1; l++) {
    const s = i ^ 1
    siblings.push(tree.levels[l].slice(32 * s, 32 * s + 32))
    i = Math.floor(i / 2)
  }
  return { residues: values, siblings }
}

// ---------- the attempt, the price and the draw (§5.10 with the name grind and sample domains) ----------

/**
 * One attempt's seed, from a midstate over the grind domain and the name seed (exactly one block), so each attempt
 * costs one compression for its seed: SHA256(NAME_RESIDUE_GRIND_DOMAIN || seed || seal || be64(nonce)).
 */
function attemptSeeder(seed: Uint8Array, seal: Uint8Array): (nonce: bigint) => Uint8Array {
  checkSeed(seed)
  if (seal.length !== 32) throw new Error('the seal is 32 bytes')
  const mid = sha256Midstate(concat(NAME_RESIDUE_GRIND_DOMAIN, seed))
  const tail = new Uint8Array(40)
  tail.set(seal, 0)
  const view = new DataView(tail.buffer)
  return (nonce) => { view.setBigUint64(32, nonce); return sha256FromMidstate(mid, tail) }
}

function attemptFrom(attemptSeed: Uint8Array, p0: bigint, kernel: WordKernel): HopAttempt {
  const gBase = ((toBig(attemptSeed) & AXIS_MASK) >> BigInt(NAME_GRIND_HEIGHT)) << BigInt(NAME_GRIND_HEIGHT)
  const rG = kernel.rootResidue(p0, gBase, NAME_GRIND_HEIGHT)
  const G = sha256(concat(NAME_RESIDUE_GRIND_DOMAIN, attemptSeed, be64(rG)))
  return { seed: attemptSeed, gBase, rG, G }
}

/** One attempt for a nonce under a seal: its cost one aligned height-12 tree modulo p_0. */
export function nameAttempt(seed: Uint8Array, seal: Uint8Array, nonce: bigint, p0: bigint, kernel: WordKernel = selectWordKernel()): HopAttempt {
  if (nonce < 0n || nonce >= 1n << 64n) throw new Error('the nonce is an unsigned 64-bit integer')
  return attemptFrom(attemptSeeder(seed, seal)(nonce), p0, kernel)
}

/** Raised when a proof is cancelled through its AbortSignal. */
export class NameProofCancelled extends Error {
  constructor() { super('The name proof was cancelled.'); this.name = 'NameProofCancelled' }
}

const checkAbort = (signal?: AbortSignal): void => { if (signal?.aborted) throw new NameProofCancelled() }

/**
 * The first nonce from `start` whose G meets the price A (G A < 2^256), with its attempt. Progress is 1 - e^(-tried/A),
 * as core reports it, so the bar never sticks at 100% on an unlucky run. The vectors take the first from 0.
 */
export function findNameNonce(
  seed: Uint8Array, seal: Uint8Array, A: bigint, p0: bigint, kernel: WordKernel = selectWordKernel(),
  o: { start?: bigint; end?: bigint; onProgress?: (f: number) => void; signal?: AbortSignal } = {},
): { nonce: bigint; attempt: HopAttempt } | null {
  const seeder = attemptSeeder(seed, seal)
  const end = o.end ?? 1n << 64n
  const expected = Number(A)
  let tried = 0
  for (let nonce = o.start ?? 0n; nonce < end; nonce++) {
    const attempt = attemptFrom(seeder(nonce), p0, kernel)
    if (meetsPrice(attempt.G, A)) { o.onProgress?.(1); return { nonce, attempt } }
    if (++tried % 1024 === 0) { checkAbort(o.signal); o.onProgress?.(-Math.expm1(-tried / expected)) }
  }
  return null
}

/** The draw: idx_i = int(SHA256(NAME_RESIDUE_SAMPLE_DOMAIN || G || be32(i))) mod m, i from 0 to 15, collisions kept. */
export function nameSampleIndices(G: Uint8Array, m: number): number[] {
  if (G.length !== 32) throw new Error('G is 32 bytes')
  const M = BigInt(m)
  const out: number[] = []
  for (let i = 0; i < HOP_SAMPLES; i++) out.push(Number(toBig(sha256(concat(NAME_RESIDUE_SAMPLE_DOMAIN, G, be32(i)))) % M))
  return out
}

// ---------- the prover ----------

/** The three tags a standing record carries. */
export interface NameProofTags {
  proof: string
  mn: string
  mp: string
}

/** Everything the prover computes on the way to its tags, for tests and the vectors. */
export interface NameProofFull {
  geometry: NameGeometry
  primes: WordList
  residues: WordList
  seal: Uint8Array
  nonce: bigint
  attempt: HopAttempt
  indices: number[]
  openings: HopOpening[]
  tags: NameProofTags
  /** Wall time of each phase, milliseconds. */
  ms: { primes: number; roots: number; residues: number; seal: number; nonce: number; total: number }
}

export interface NameProveOptions<N = bigint> {
  /** 0 to 1, in time as measured at h20 (the phases' weights below). */
  onProgress?: (fraction: number) => void
  kernel?: WordKernel
  backend?: BigBackend<N>
  /** Checked between phases, inside each root build and during the nonce search. */
  signal?: AbortSignal
}

/**
 * Where a name proof's time goes, measured at h20 in node with the WASM kernel and BigInt (see
 * estimateNameProofSeconds): the three roots dominate, then the residues, then the price.
 */
const PHASE_WEIGHTS = { primes: 4.9, roots: 26.8, residues: 21.0, seal: 0.3, nonce: 2.9 }

const now = (): number => (typeof performance !== 'undefined' ? performance.now() : Date.now())

/**
 * A name proof at any height, from the seed and the three axis bases: build the three roots, reduce them modulo Q
 * and split down the remainder tree, seal, grind the nonce from 0, open the 16 drawn blocks. Bit for bit the
 * reference's (marker-names-reference.mjs prove). The real tiers are 20, 24 and 30 only (proveName); a test proves
 * at a small height with this and checks its own output.
 */
export function proveNameAt<N = bigint>(seed: Uint8Array, bases: { x: bigint; y: bigint; z: bigint }, height: number, options: NameProveOptions<N> = {}): NameProofFull {
  const kernel = options.kernel ?? selectWordKernel()
  const backend = options.backend ?? (BIGINT_BACKEND as unknown as BigBackend<N>)
  const { signal, onProgress } = options
  const g = nameGeometry(height)
  const total = Object.values(PHASE_WEIGHTS).reduce((a, b) => a + b, 0)
  let done = 0
  const phase = (w: number): ((f: number) => void) => {
    const start = done / total
    done += w
    return (f) => { onProgress?.(Math.min(1, start + (f * w) / total)) }
  }
  const t0 = now()
  checkAbort(signal)
  const primes = deriveNamePrimes(seed, g.m, kernel)
  phase(PHASE_WEIGHTS.primes)(1)
  const t1 = now()
  checkAbort(signal)
  const made: N[] = []
  let residues: WordList
  let t2: number
  try {
    const rootsPhase = phase(PHASE_WEIGHTS.roots)
    const build = (base: bigint, i: number): N => {
      const v = backend.subtreeCantor(base, height, height, (f) => { checkAbort(signal); rootsPhase((i + f) / 3) })
      made.push(v)
      return v
    }
    const roots = { x: build(bases.x, 0), y: build(bases.y, 1), z: build(bases.z, 2) }
    t2 = now()
    checkAbort(signal)
    residues = computeNameResidues(primes, roots, backend)
    phase(PHASE_WEIGHTS.residues)(1)
  } finally {
    if (backend.release) for (const v of made) backend.release(v)
  }
  const t3 = now()
  checkAbort(signal)
  const tree = nameSealTree(seed, residues)
  phase(PHASE_WEIGHTS.seal)(1)
  const t4 = now()
  const found = findNameNonce(seed, tree.seal, g.A, wordAt(primes, 0), kernel, { onProgress: phase(PHASE_WEIGHTS.nonce), signal })
  if (!found) throw new Error('no nonce meets the price')
  const t5 = now()
  const indices = nameSampleIndices(found.attempt.G, g.m)
  const openings = indices.map((i) => openNameBlock(tree, residues, Math.floor(i / RESIDUE_BLOCK)))
  onProgress?.(1)
  return {
    geometry: g, primes, residues, seal: tree.seal, nonce: found.nonce, attempt: found.attempt, indices, openings,
    tags: { proof: encodeSeal(tree.seal), mn: encodeHopNonce(found.nonce), mp: encodeHopOpenings(openings) },
    ms: { primes: t1 - t0, roots: t2 - t1, residues: t3 - t2, seal: t4 - t3, nonce: t5 - t4, total: t5 - t0 },
  }
}

/** What names a region: its claimant, tier, base and title, exactly as the record carries them. */
export interface NameClaim {
  pubkey: string
  tier: number
  baseHex: string
  title: string
}

/**
 * The name proof for a record (§8.19.12.5): the three tags. Refuses a height that is not a public tier; a Nexus or a
 * Sector needs a backend whose numbers outgrow a JavaScript BigInt (see estimateNameProofSeconds).
 */
export function proveName<N = bigint>(claim: NameClaim, options: NameProveOptions<N> = {}): NameProofTags {
  if (!isPublicTier(claim.tier)) throw new Error(`a name proof is for tiers ${PUBLIC_TIERS.join(', ')}`)
  return proveNameAt(nameSeed(claim.pubkey, claim.tier, claim.baseHex, claim.title), regionBases(claim.baseHex), claim.tier, options).tags
}

// ---------- the verifier (Level 1, §5.11) ----------

/** The three tags as a record carries them; missing ones are null or undefined. */
export interface NameProofClaim {
  proof?: string | null
  mn?: string | null
  mp?: string | null
}

const present = (v: string | null | undefined): v is string => v !== null && v !== undefined

/**
 * Level 1 at any height, from the seed and bases: the form of the three tags (each malformed one named), one attempt
 * and its price, the 16 indices, then for each sample in ascending order its residue of region_n and its path to the
 * seal. Returns what failed, as core's verifyHopLevel1 does: form:proof, form:mn, form:mp, price, residue:i, path:i,
 * in the spec's order (every path is climbed first, being cheap, and residues are computed only up to the first
 * sample whose path fails). Empty means the proof passes.
 */
export function verifyNameAt(seed: Uint8Array, bases: { x: bigint; y: bigint; z: bigint }, height: number, tags: NameProofClaim, kernel: WordKernel = selectWordKernel()): string[] {
  const g = nameGeometry(height)
  const failed: string[] = []
  const seal = present(tags.proof) ? decodeSeal(tags.proof) : null
  const nonce = present(tags.mn) ? decodeHopNonce(tags.mn) : null
  const openings = present(tags.mp) ? decodeHopOpenings(tags.mp, g.depth) : null
  if (seal === null) failed.push('form:proof')
  if (nonce === null) failed.push('form:mn')
  if (openings === null) failed.push('form:mp')
  if (seal === null || nonce === null || openings === null) return failed
  const attempt = nameAttempt(seed, seal, nonce, namePrime(seed, 0, kernel), kernel)
  if (!meetsPrice(attempt.G, g.A)) return ['price']
  const indices = nameSampleIndices(attempt.G, g.m)
  const pathHolds = indices.map((idx, i) => {
    const b = Math.floor(idx / RESIDUE_BLOCK)
    return verifyHopPath(nameLeafHash(seed, b, openings[i].residues), BigInt(b), openings[i].siblings, seal)
  })
  const residueHolds = (i: number): boolean =>
    openings[i].residues[indices[i] % RESIDUE_BLOCK] === nameRootResidues(bases, height, namePrime(seed, indices[i], kernel), kernel).regionN
  const firstBadPath = pathHolds.indexOf(false)
  const last = firstBadPath >= 0 ? firstBadPath : HOP_SAMPLES - 1
  for (let i = 0; i <= last; i++) {
    if (!residueHolds(i)) return [`residue:${i}`]
    if (!pathHolds[i]) return [`path:${i}`]
  }
  return []
}

/** Whether a claim names a real region of a public tier: ['tier'] or ['base'] when not, else empty. */
function claimProblem(claim: NameClaim): string[] {
  if (!isPublicTier(claim.tier)) return ['tier']
  if (!HEX64.test(claim.baseHex) || !HEX64.test(claim.pubkey)) return ['base']
  const p = coordToXyz(hexToCoord(claim.baseHex))
  const mask = (1n << BigInt(claim.tier)) - 1n
  if (p.plane !== 0 || (p.x & mask) !== 0n || (p.y & mask) !== 0n || (p.z & mask) !== 0n) return ['base']
  return []
}

/**
 * Level 1 of a record's name proof (§8.19.12.5): everything derived from the record (the bases and height from tier
 * and base, the seed from pubkey, tier, base and title), then verifyNameAt. A claim that names no region of a public
 * tier fails as `tier` or `base` before any hashing.
 */
export function verifyNameLevel1(claim: NameClaim & NameProofClaim, kernel: WordKernel = selectWordKernel()): string[] {
  const bad = claimProblem(claim)
  if (bad.length) return bad
  return verifyNameAt(nameSeed(claim.pubkey, claim.tier, claim.baseHex, claim.title), regionBases(claim.baseHex), claim.tier, claim, kernel)
}

/**
 * Level 1's form and price alone (steps 1 to 3, one attempt, microseconds at h20): what a relay checks, and what a
 * reader checks before a stranger's record may take a place among the 256 it holds (§8.19.12.2, §8.19.12.9).
 */
export function checkNamePrice(claim: NameClaim & NameProofClaim, kernel: WordKernel = selectWordKernel()): string[] {
  const bad = claimProblem(claim)
  if (bad.length) return bad
  const g = nameGeometry(claim.tier)
  const failed: string[] = []
  const seal = present(claim.proof) ? decodeSeal(claim.proof) : null
  const nonce = present(claim.mn) ? decodeHopNonce(claim.mn) : null
  const mpOk = present(claim.mp) && decodeHopOpenings(claim.mp, g.depth) !== null
  if (seal === null) failed.push('form:proof')
  if (nonce === null) failed.push('form:mn')
  if (!mpOk) failed.push('form:mp')
  if (seal === null || nonce === null || !mpOk) return failed
  const seed = nameSeed(claim.pubkey, claim.tier, claim.baseHex, claim.title)
  return meetsPrice(nameAttempt(seed, seal, nonce, namePrime(seed, 0, kernel), kernel).G, g.A) ? [] : ['price']
}

/** What a verdict means to §8.19.12.7's cap. */
export type NameVerdict = 'pass' | 'free-fail' | 'paid-fail'

/**
 * A verifier's failures as the cap counts them: none is a pass; a failure of the form, the price, the tier or the
 * base cost the reader microseconds and never counts (free); a residue or a path failed after the record paid the
 * price, and counts (paid).
 */
export function classifyNameFailures(failures: readonly string[]): NameVerdict {
  if (failures.length === 0) return 'pass'
  const step = failures[0].split(':')[0]
  return step === 'residue' || step === 'path' ? 'paid-fail' : 'free-fail'
}

// ---------- how long on this device ----------

/**
 * Measured on this machine (a shared Linux box at load ~10 to 13, one node 22 thread, the WASM word kernel, the BigInt
 * backend), 2027-01-01, through /data/bin/heavy. The full h20 proof of marker-names-vectors.json (matched byte for byte)
 * took 55.9 s: primes 4.9 s, the three roots 26.8 s, the residues (product and remainder trees) 21.0 s, the seal 0.3 s,
 * the nonce (114,709 attempts) 2.9 s. One axis root alone took 7.32 s at h20, 12.92 s at h21 and 33.36 s at h22, about
 * 2.13 times per height, so a Nexus would take about 55.9 x 2.13^4, some 19 minutes, if its roots fit a BigInt (they
 * do not: see estimateNameProofSeconds), and a Sector about 30 hours. The spec's C and GMP estimates are 15 s, 6
 * minutes and 13 hours. The picker's line scales these by the device's own measured h20 root time when it has one,
 * since the roots and the residue tree are BigInt work that scales alike.
 */
export const MEASURED = {
  /** proveName at h20 end to end, seconds. */
  h20ProveSeconds: 55.9,
  /** One h20 axis root alone, seconds. */
  h20RootSeconds: 7.32,
  /** One axis root alone at h21 and h22, seconds. */
  h21RootSeconds: 12.92,
  h22RootSeconds: 33.36,
}

/** The ratio of one height's root time to the one below, from h20 to h22 as measured. */
function heightRatio(): number {
  const { h20RootSeconds: a, h22RootSeconds: c } = MEASURED
  return a > 0 && c > 0 ? Math.sqrt(c / a) : 2.24
}

/** The largest axis root a JavaScript BigInt can hold here, in bits (Chrome and node: 2^30; Safari and Firefox: 2^20). */
const bigintLimitBits = (): number => {
  const l = bigintBitLimit()
  return Number.isFinite(l) ? l : 2 ** 30
}

/**
 * How long a name proof takes on this device, for the picker's "how long on this device" line, and whether a browser
 * can make it at all. The BigInt backend needs each axis root as one BigInt: a Lattice's is 89 Mbit, fine
 * everywhere Chrome runs; a Nexus's is 1.43 Gbit, past V8's 2^30-bit BigInt limit, so a Nexus needs a backend
 * whose numbers live outside BigInt (a GMP adapter) and is not runnable with this one; a Sector's roots are
 * 11.4 GB each, desktop work for hours even with GMP. `secondsPerH20Root`, when the device has measured one, scales
 * the estimate to it; otherwise this machine's measurement stands.
 */
export function estimateNameProofSeconds(tier: number, secondsPerH20Root?: number): { seconds: number; browserCan: boolean; reason?: string } {
  const base = MEASURED.h20ProveSeconds > 0 ? MEASURED.h20ProveSeconds : 30
  const scale = secondsPerH20Root && MEASURED.h20RootSeconds > 0 ? secondsPerH20Root / MEASURED.h20RootSeconds : 1
  const seconds = base * scale * heightRatio() ** (tier - 20)
  if (cantorTreeBits(tier) > bigintLimitBits()) {
    return {
      seconds,
      browserCan: false,
      reason: tier >= 30
        ? 'A Sector proof builds three roots of 11.4 GB each: desktop work for hours, not a browser.'
        : 'An axis root at this height is too big for a JavaScript BigInt here.',
    }
  }
  return { seconds, browserCan: true }
}
