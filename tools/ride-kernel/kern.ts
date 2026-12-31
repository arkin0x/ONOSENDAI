// kern.ts - the WebAssembly kernel of ride proofs (AssemblyScript): one Cantor
// tree of DECK-0001 5.3 and 5.5, hashed, for browsers whose BigInt stops at
// 2^20 bits (Safari, every iPhone browser, Firefox).
//
// Built by tools/ride-kernel/build.mjs into src/lib/hyperspace/rideKernelWasm.ts
// (the module as base64); kern.sha256 beside this file records the hash of both
// and a test checks them. Never edit rideKernelWasm.ts by hand.
//
// digest(prefixLength, lo, hi, height) computes
//
//   sha256(prefix || int_to_bytes_be_min(compute_subtree_cantor(base, height)))
//
// for base = hi * 2^64 + lo below 2^85, aligned to 2^height, height 0 to 22.
//
// NUMBERS are 32-bit words, least significant first, at a fixed width per
// height. A leaf is below 2^85, and if a and b are below 2^B then their pairing
// is below 2^(2B+1), so a root of height h is below 2^(86 * 2^h - 1):
// width(h) words. The sum a + b is below 2^(86 * 2^h), which still fits
// width(h) words. The pairing is (s^2 + s) / 2 + b with s = a + b, so the only
// long multiplication is one squaring.
//
// SQUARING is schoolbook for short numbers, and for the rest a cyclic
// convolution of N = 3 * 2^H words modulo three primes below 2^30 (H is the
// height being built, and width(H) <= N, so nothing wraps). The transform
// splits x^N - 1 by twos down to the 2^H factors x^3 - r and squares there, so
// it needs roots of unity of order 2^22 at most, which all three primes have.
// A coefficient is below width(21) * 2^64 < 2^86.5; the primes multiply to more
// than 2^89.5, so the remainders give it back exactly.
//
// Residues are Montgomery (R = 2^32) and lazy: below 4p going in to a forward
// butterfly, below 2p in an inverse one, and 4p < 2^32.
//
// CHECK: the whole tree is computed a second time modulo 2^61 - 1, where a
// pairing is a few instructions, and the root has to agree. It shares nothing
// with the long arithmetic, so a wrong root traps instead of leaving here.
//
// MEMORY: 0..1023 prefix, digest and SHA-256 state, 1024.. the twiddle tables,
// from WORK the stack of numbers, then the three residue arrays. digest() grows
// memory to what its height needs and traps when the browser refuses; the
// caller drops the whole instance to give memory back.

const MAX_HEIGHT: i32 = 22

// ---- fixed addresses
const PREFIX: usize = 0 // up to 256 bytes, written by the caller
const DIGEST: usize = 256 // 32 bytes out
const STATE: usize = 288 // 8 words
const BLOCK: usize = 320 // 64 bytes and 4 of overflow
const SCHED: usize = 448 // 64 words
const ROUNDS: usize = 704 // 64 words
const TABLES: usize = 1024
/** Twiddles are two table lookups: the low TW_BITS bits of the block number and the rest. */
const TW_BITS: i32 = 13
const TW_LOW: i32 = 1 << TW_BITS
const TW_HIGH: i32 = 1 << (MAX_HEIGHT - 1 - TW_BITS)
const TW_BYTES: usize = <usize>(TW_LOW + TW_HIGH) << 2
/** Forward and inverse, for three primes. */
const WORK: usize = (TABLES + 6 * TW_BYTES + 65535) & ~65535
/** Heights built by schoolbook squaring; above it, by the transform. */
const SCHOOL: i32 = 6

export function prefixPtr(): usize { return PREFIX }
export function digestPtr(): usize { return DIGEST }

/** Words of a root of this height: ceil((86 * 2^h - 1) / 32). */
@inline function width(h: i32): i32 { return ((86 << h) + 30) >> 5 }

/** Bytes digest() needs at this height. */
export function memoryFor(height: i32): usize {
  // The deepest stack is a left sibling of every height below, under a leaf: less than two roots.
  const stack = (<usize>width(height) << 2) + 256
  return WORK + stack + (height > SCHOOL ? 3 * ((<usize>3 << height) << 2) : <usize>width(height) << 2)
}

/** Grow memory to hold a tree of this height. False when the browser refuses. */
export function reserve(height: i32): bool {
  const pages = <i32>((memoryFor(height) + 65535) >> 16)
  const have = memory.size()
  return have >= pages || memory.grow(pages - have) != -1
}

// ------------------------------------------------------------- the three primes
const P1: u32 = 998244353 // 119 * 2^23 + 1
const P2: u32 = 985661441 // 235 * 2^22 + 1
const P3: u32 = 943718401 // 225 * 2^22 + 1

/** -p^-1 mod 2^32 */
@inline function negInv(p: u32): u32 {
  let x: u32 = p
  for (let i = 0; i < 5; i++) x *= 2 - p * x
  return 0 - x
}
/** a * b / 2^32 mod p, below p + a * b / 2^32: below 2p while a * b is at most p * 2^32. */
@inline function mont(a: u32, b: u32, p: u32, pinv: u32): u32 {
  const t = <u64>a * <u64>b
  return <u32>((t + <u64>(<u32>t * pinv) * <u64>p) >> 32)
}
@inline function once(a: u32, m: u32): u32 { return a >= m ? a - m : a }

function powMod(a: u32, e: u32, p: u32): u32 {
  let r: u64 = 1, b: u64 = a % p
  while (e) {
    if (e & 1) r = (r * b) % p
    b = (b * b) % p
    e >>= 1
  }
  return <u32>r
}

/** An element of order exactly 2^22: a non-residue to the (p - 1) / 2^22. */
function rootOf(p: u32): u32 {
  let g: u32 = 2
  while (powMod(g, (p - 1) >> 1, p) == 1) g++
  return powMod(g, (p - 1) >> 22, p)
}

@inline function table(k: i32): usize { return TABLES + <usize>k * TW_BYTES }

/**
 * tw(s) is the product, over the set bits k of s, of a root of order 2^(k+2).
 * So tw(s)^2 is tw(s >> 1), negated when s is odd: the block s of a layer is
 * reduced modulo x^2L - tw(s)^2 and splits into x^L - tw(s) and x^L + tw(s).
 * In Montgomery form; low bits in one table, high bits in the other.
 */
function fillTable(at: usize, root: u32, p: u32): void {
  const one = <u32>((<u64>1 << 32) % p)
  store<u32>(at, one)
  const high = at + (<usize>TW_LOW << 2)
  store<u32>(high, one)
  for (let k = 0; k < MAX_HEIGHT - 1; k++) {
    // order 2^22 to order 2^(k+2)
    let r: u64 = root
    for (let i = k + 2; i < 22; i++) r = (r * r) % p
    const low = k < TW_BITS
    const t = low ? at : high
    const n = 1 << (low ? k : k - TW_BITS)
    for (let i = 0; i < n; i++) store<u32>(t + (<usize>(n + i) << 2), <u32>((<u64>load<u32>(t + (<usize>i << 2)) * r) % p))
  }
}

let ready: bool = false
function setup(): void {
  for (let k = 0; k < 3; k++) {
    const p = k == 0 ? P1 : k == 1 ? P2 : P3
    const root = rootOf(p)
    fillTable(table(2 * k), root, p)
    fillTable(table(2 * k + 1), powMod(root, p - 2, p), p)
  }
  // SHA-256's round constants, from their definition: the cube roots of the first 64 primes.
  let count = 0
  for (let q: u32 = 2; count < 64; q++) {
    let prime = true
    for (let d: u32 = 2; d * d <= q; d++) if (q % d == 0) { prime = false; break }
    if (prime) store<u32>(ROUNDS + (<usize>(count++) << 2), cubeRootFraction(q))
  }
  ready = true
}

/** The first 32 bits of the fraction of the cube root of q: floor(cbrt(q * 2^96)) mod 2^32. */
function cubeRootFraction(q: u32): u32 {
  // x below 7 * 2^32; x^3 is compared with q * 2^96 as 128-bit numbers, the low 32 bits dropped first.
  let x: u64 = 0
  for (let bit = 34; bit >= 0; bit--) {
    const y = x | (<u64>1 << bit)
    const lo = y & 0xffffffff, hi = y >> 32
    const s0 = lo * lo, s1 = 2 * lo * hi, s2 = hi * hi // y^2 = s2 2^64 + s1 2^32 + s0
    const m = s1 + (s0 >> 32), a0 = s0 & 0xffffffff, a1 = m & 0xffffffff, a2 = s2 + (m >> 32)
    const t0 = a0 * lo
    const t1 = (t0 >> 32) + a1 * lo
    const u1 = (t1 & 0xffffffff) + a0 * hi
    const t2 = (t1 >> 32) + (u1 >> 32) + a2 * lo
    const u2 = (t2 & 0xffffffff) + a1 * hi
    const top = (t2 >> 32) + (u2 >> 32) + a2 * hi // y^3 >> 96
    if (top < q) x = y
  }
  return <u32>x
}

// ------------------------------------------------------------- the transform
/** Below p, which the bounds of the layers need. */
@inline function tw(t: usize, s: i32, p: u32, pinv: u32): u32 {
  const low = load<u32>(t + (<usize>(s & (TW_LOW - 1)) << 2))
  return s < TW_LOW ? low : once(mont(low, load<u32>(t + (<usize>(TW_LOW + (s >> TW_BITS)) << 2)), p, pinv), p)
}

/** One forward layer on one block: 2 * half bytes at a, modulo x^2L - w^2. */
@inline function forwardLayer(a: usize, half: usize, w: u32, p: u32, pinv: u32): void {
  const p2 = p << 1
  for (let end = a + half; a < end; a += 4) {
    const x = once(load<u32>(a), p2)
    const v = mont(load<u32>(a + half), w, p, pinv)
    store<u32>(a, x + v)
    store<u32>(a + half, x + p2 - v)
  }
}
@inline function inverseLayer(a: usize, half: usize, w: u32, p: u32, pinv: u32): void {
  const p2 = p << 1
  for (let end = a + half; a < end; a += 4) {
    const x = load<u32>(a), y = load<u32>(a + half)
    store<u32>(a, once(x + y, p2))
    store<u32>(a + half, mont(x + p2 - y, w, p, pinv))
  }
}

/** Blocks this many layers above the bottom fit the first cache (3 * 2^11 words, 24 KB) and run layer by layer. */
const INNER: i32 = 11

/** Forward, square, inverse of one block of 3 * 2^k words, depth first: every inner block is worked once, in cache. */
function squareBlock(a: usize, k: i32, s: i32, tf: usize, ti: usize, p: u32, pinv: u32): void {
  if (k > INNER) {
    const half = <usize>6 << k // 3 * 2^(k-1) words
    forwardLayer(a, half, tw(tf, s, p, pinv), p, pinv)
    squareBlock(a, k - 1, s << 1, tf, ti, p, pinv)
    squareBlock(a + half, k - 1, (s << 1) + 1, tf, ti, p, pinv)
    inverseLayer(a, half, tw(ti, s, p, pinv), p, pinv)
    return
  }
  for (let j = 0; j < k; j++) {
    const half = <usize>6 << (k - j)
    let at = a
    for (let i = 0, n = 1 << j; i < n; i++, at += half << 1) forwardLayer(at, half, tw(tf, (s << j) + i, p, pinv), p, pinv)
  }
  // Modulo x^3 - r, in pairs of r and -r.
  const p2 = p << 1
  let at = a
  for (let i = 0, n = 1 << (k - 1); i < n; i++) {
    let r = tw(tf, (s << (k - 1)) + i, p, pinv)
    for (let side = 0; side < 2; side++, at += 12) {
      const x0 = once(load<u32>(at), p2), x1 = once(load<u32>(at + 4), p2), x2 = once(load<u32>(at + 8), p2)
      const d0 = once(x0 << 1, p2), d1 = once(x1 << 1, p2)
      // Everything is below 2p, so each product is below 1.94p and each sum below 3.9p, inside 32 bits.
      const y0 = once(mont(x0, x0, p, pinv) + mont(mont(d1, x2, p, pinv), r, p, pinv), p2)
      const y1 = once(mont(x0, d1, p, pinv) + mont(mont(x2, x2, p, pinv), r, p, pinv), p2)
      const y2 = once(mont(x1, x1, p, pinv) + mont(d0, x2, p, pinv), p2)
      store<u32>(at, y0)
      store<u32>(at + 4, y1)
      store<u32>(at + 8, y2)
      r = p - r
    }
  }
  for (let j = k - 1; j >= 0; j--) {
    const half = <usize>6 << (k - j)
    at = a
    for (let i = 0, n = 1 << j; i < n; i++, at += half << 1) inverseLayer(at, half, tw(ti, (s << j) + i, p, pinv), p, pinv)
  }
}

/** The square of the n words at s, modulo p, as residues below p at out (the first 2n of 3 * 2^H words). */
function squareMod(s: usize, n: i32, H: i32, out: usize, which: i32): void {
  const p = which == 0 ? P1 : which == 1 ? P2 : P3
  const pinv = negInv(p)
  const r1 = (<u64>1 << 32) % p
  const r2 = <u32>((r1 * r1) % p)
  // The first layer's upper half is all padding (n <= N / 2), so it only copies.
  const half = <usize>6 << H
  const bytes = <usize>n << 2
  for (let i: usize = 0; i < bytes; i += 4) {
    const v = mont(load<u32>(s + i), r2, p, pinv)
    store<u32>(out + i, v)
    store<u32>(out + half + i, v)
  }
  memory.fill(out + bytes, 0, half - bytes)
  memory.fill(out + half + bytes, 0, half - bytes)
  const tf = table(2 * which), ti = table(2 * which + 1)
  squareBlock(out, H - 1, 0, tf, ti, p, pinv)
  squareBlock(out + half, H - 1, 1, tf, ti, p, pinv)
  // The last layer (its twiddle is 1), the division by 2^H, and out of Montgomery form.
  const p2 = p << 1
  const scale = powMod(<u32>(1 << H), p - 2, p)
  for (let i: usize = 0; i < half; i += 4) {
    const x = load<u32>(out + i), y = load<u32>(out + half + i)
    store<u32>(out + i, once(mont(x + y, scale, p, pinv), p))
    store<u32>(out + half + i, once(mont(x + p2 - y, scale, p, pinv), p))
  }
}

// ------------------------------------------------------------- the pairing
/**
 * The numbers of height H - 1 at a, side by side, become their pairing at a:
 * (s^2 + s) / 2 + b. scratch holds the square.
 *
 * It is written over the inputs as it goes: word i is written after word i + 1
 * of s was read, and the words of b, which start at n, were all read by then.
 */
function pair(a: usize, H: i32, scratch: usize): void {
  const n = width(H - 1), out = width(H)
  const b = a + (<usize>n << 2)
  let carry: u64 = 0
  for (let i: usize = 0, e = <usize>n << 2; i < e; i += 4) {
    carry += <u64>load<u32>(a + i) + <u64>load<u32>(b + i)
    store<u32>(a + i, <u32>carry)
    carry >>= 32
  }
  const stride = <usize>12 << H
  const long = H > SCHOOL
  const pinv2 = negInv(P2), pinv3 = negInv(P3)
  // Garner's constants, in Montgomery form so one product gives a plain number.
  const c12 = <u32>((<u64>powMod(P1 % P2, P2 - 2, P2) << 32) % P2)
  const c13 = <u32>((<u64>powMod(P1 % P3, P3 - 2, P3) << 32) % P3)
  const c23 = <u32>((<u64>powMod(P2 % P3, P3 - 2, P3) << 32) % P3)
  const p12: u64 = <u64>P1 * <u64>P2
  const p12lo = p12 & 0xffffffff, p12hi = p12 >> 32
  if (long) for (let k = 0; k < 3; k++) squareMod(a, n, H, scratch + <usize>k * stride, k)
  else schoolSquare(a, n, scratch)

  let sq: u64 = 0 // the square's carry
  let sum: u64 = 0 // s^2 + s
  let add: u64 = 0 // the half + b
  let low: u32 = 0 // the word of s^2 + s below this one
  for (let i = 0; i <= out; i++) {
    const o = <usize>i << 2
    let word: u64 = 0
    if (i < n << 1) {
      if (long) {
        const x1 = load<u32>(scratch + o)
        // Below 3p2 or 3p3 before the product, and those are below 2^32.
        const x2 = once(mont(load<u32>(scratch + stride + o) + (P2 << 1) - x1, c12, P2, pinv2), P2)
        const y3 = mont(load<u32>(scratch + (stride << 1) + o) + (P3 << 1) - x1, c13, P3, pinv3)
        const x3 = <u64>once(mont(y3 + (P3 << 1) - x2, c23, P3, pinv3), P3)
        sq += <u64>x1 + <u64>x2 * <u64>P1 + x3 * p12lo
        word = sq & 0xffffffff
        sq = (sq >> 32) + x3 * p12hi
      } else word = load<u32>(scratch + o)
    }
    sum += word + (i < n ? <u64>load<u32>(a + o) : 0)
    const t = <u32>sum
    sum >>= 32
    if (i > 0) {
      // The product s(s + 1) is even: nothing is lost below word 0.
      add += <u64>((low >> 1) | (t << 31)) + (i <= n ? <u64>load<u32>(b + o - 4) : 0)
      store<u32>(a + o - 4, <u32>add)
      add >>= 32
    }
    low = t
  }
  if (add != 0) unreachable()
}

function schoolSquare(s: usize, n: i32, out: usize): void {
  const e = <usize>n << 2
  memory.fill(out, 0, e << 1)
  for (let i: usize = 0; i < e; i += 4) {
    const x = <u64>load<u32>(s + i)
    let c: u64 = 0
    for (let j: usize = i + 4; j < e; j += 4) {
      c += x * <u64>load<u32>(s + j) + <u64>load<u32>(out + i + j)
      store<u32>(out + i + j, <u32>c)
      c >>= 32
    }
    store<u32>(out + i + e, <u32>c)
  }
  // Twice the cross products, plus the squares.
  let top: u32 = 0
  let c: u64 = 0
  for (let i: usize = 0; i < e; i += 4) {
    const x = <u64>load<u32>(s + i)
    const q = x * x
    const lo = load<u32>(out + (i << 1)), hi = load<u32>(out + (i << 1) + 4)
    c += <u64>((lo << 1) | top) + (q & 0xffffffff)
    store<u32>(out + (i << 1), <u32>c)
    c >>= 32
    c += <u64>((hi << 1) | (lo >> 31)) + (q >> 32)
    store<u32>(out + (i << 1) + 4, <u32>c)
    c >>= 32
    top = hi >> 31
  }
}

// ------------------------------------------------------------- the check, modulo 2^61 - 1
const M61: u64 = (1 << 61) - 1
@inline function fold(a: u64): u64 { const r = (a & M61) + (a >> 61); return r >= M61 ? r - M61 : r }
@inline function mul61(a: u64, b: u64): u64 {
  const a0 = a & 0xffffffff, a1 = a >> 32, b0 = b & 0xffffffff, b1 = b >> 32
  const p00 = a0 * b0, mid = a0 * b1 + a1 * b0 + (p00 >> 32), hi = a1 * b1 + (mid >> 32)
  const lo = (mid << 32) | (p00 & 0xffffffff)
  return fold((lo & M61) + ((lo >> 61) | (hi << 3)))
}
@inline function half61(a: u64): u64 { return (a & 1) ? (a + M61) >> 1 : a >> 1 }
@inline function pair61(a: u64, b: u64): u64 {
  const s = fold(a + b)
  return fold(half61(mul61(s, fold(s + 1))) + b)
}
/** hi * 2^64 + lo; 2^64 is 8 here. */
@inline function mod61(lo: u64, hi: u64): u64 { return fold(fold(lo) + (hi << 3)) }

/** The tree again, modulo 2^61 - 1, on a stack of one residue a level at `at`. */
function tree61(lo: u64, hi: u64, height: i32, at: usize): u64 {
  const base = mod61(lo, hi)
  let sp = at
  for (let i: i32 = 0, n = 1 << height; i < n; i++) {
    let v = fold(base + <u64>i)
    for (let j = i; j & 1; j >>= 1) { sp -= 8; v = pair61(load<u64>(sp), v) }
    store<u64>(sp, v)
    sp += 8
  }
  return load<u64>(at)
}

/** The words at a, modulo 2^61 - 1. */
function words61(a: usize, n: i32): u64 {
  let r: u64 = 0
  for (let i = n - 1; i >= 0; i--) {
    // r * 2^32: a rotation of 61 bits.
    r = fold((((r << 32) & M61) | (r >> 29)) + <u64>load<u32>(a + (<usize>i << 2)))
  }
  return r
}

// ------------------------------------------------------------- SHA-256
let filled: usize = 0
let total: u64 = 0

function compress(): void {
  for (let i: usize = 0; i < 64; i += 4) store<u32>(SCHED + i, bswap<u32>(load<u32>(BLOCK + i)))
  for (let i: usize = 64; i < 256; i += 4) {
    const x = load<u32>(SCHED + i - 60), y = load<u32>(SCHED + i - 8)
    store<u32>(SCHED + i, load<u32>(SCHED + i - 64) + load<u32>(SCHED + i - 28)
      + (rotr<u32>(x, 7) ^ rotr<u32>(x, 18) ^ (x >> 3)) + (rotr<u32>(y, 17) ^ rotr<u32>(y, 19) ^ (y >> 10)))
  }
  let a = load<u32>(STATE), b = load<u32>(STATE + 4), c = load<u32>(STATE + 8), d = load<u32>(STATE + 12)
  let e = load<u32>(STATE + 16), f = load<u32>(STATE + 20), g = load<u32>(STATE + 24), h = load<u32>(STATE + 28)
  for (let i: usize = 0; i < 256; i += 4) {
    const t1 = h + (rotr<u32>(e, 6) ^ rotr<u32>(e, 11) ^ rotr<u32>(e, 25)) + ((e & f) ^ (~e & g)) + load<u32>(ROUNDS + i) + load<u32>(SCHED + i)
    const t2 = (rotr<u32>(a, 2) ^ rotr<u32>(a, 13) ^ rotr<u32>(a, 22)) + ((a & b) ^ (a & c) ^ (b & c))
    h = g; g = f; f = e; e = d + t1; d = c; c = b; b = a; a = t1 + t2
  }
  store<u32>(STATE, load<u32>(STATE) + a); store<u32>(STATE + 4, load<u32>(STATE + 4) + b)
  store<u32>(STATE + 8, load<u32>(STATE + 8) + c); store<u32>(STATE + 12, load<u32>(STATE + 12) + d)
  store<u32>(STATE + 16, load<u32>(STATE + 16) + e); store<u32>(STATE + 20, load<u32>(STATE + 20) + f)
  store<u32>(STATE + 24, load<u32>(STATE + 24) + g); store<u32>(STATE + 28, load<u32>(STATE + 28) + h)
}
function shaStart(): void {
  store<u32>(STATE, 0x6a09e667); store<u32>(STATE + 4, 0xbb67ae85); store<u32>(STATE + 8, 0x3c6ef372); store<u32>(STATE + 12, 0xa54ff53a)
  store<u32>(STATE + 16, 0x510e527f); store<u32>(STATE + 20, 0x9b05688c); store<u32>(STATE + 24, 0x1f83d9ab); store<u32>(STATE + 28, 0x5be0cd19)
  filled = 0
  total = 0
}
@inline function shaByte(v: u32): void {
  store<u8>(BLOCK + filled, <u8>v)
  total++
  if (++filled == 64) { compress(); filled = 0 }
}
/** Four bytes, the most significant first; they may straddle two blocks. */
@inline function shaWord(v: u32): void {
  store<u32>(BLOCK + filled, bswap<u32>(v))
  total += 4
  filled += 4
  if (filled >= 64) {
    compress()
    filled -= 64
    store<u32>(BLOCK, load<u32>(BLOCK + 64))
  }
}
function shaEnd(): void {
  const bits = total << 3
  shaByte(0x80)
  while (filled != 56) shaByte(0)
  shaWord(<u32>(bits >> 32))
  shaWord(<u32>bits)
  for (let i: usize = 0; i < 32; i += 4) store<u32>(DIGEST + i, bswap<u32>(load<u32>(STATE + i)))
}

// ------------------------------------------------------------- the entry point
/** 0 done, the digest is at digestPtr(); 1 the browser gave no memory; 2 the check failed; 3 a bad argument. */
export function digest(prefixLength: i32, lo: u64, hi: u64, height: i32): i32 {
  if (height < 0 || height > MAX_HEIGHT || prefixLength < 0 || prefixLength > 256) return 3
  if (hi >> 21 || (lo & ((<u64>1 << height) - 1)) != 0) return 3
  if (!reserve(height)) return 1
  if (!ready) setup()
  const scratch = WORK + (<usize>width(height) << 2) + 256
  let sp = WORK
  for (let i: i32 = 0, n = 1 << height; i < n; i++) {
    const v = lo + <u64>i // aligned: no carry into hi
    store<u64>(sp, v)
    store<u32>(sp + 8, <u32>hi)
    let H = 1
    for (let j = i; j & 1; j >>= 1, H++) {
      sp -= <usize>width(H - 1) << 2
      pair(sp, H, scratch)
    }
    sp += <usize>width(H - 1) << 2
  }
  const n = width(height)
  if (words61(WORK, n) != tree61(lo, hi, height, scratch)) return 2

  shaStart()
  for (let i = 0; i < prefixLength; i++) shaByte(load<u8>(PREFIX + i))
  // Minimal big-endian bytes; zero is one zero byte.
  let top = n - 1
  while (top > 0 && load<u32>(WORK + (<usize>top << 2)) == 0) top--
  const first = load<u32>(WORK + (<usize>top << 2))
  for (let shift = first == 0 ? 0 : (31 - <i32>clz<u32>(first)) & ~7; shift >= 0; shift -= 8) shaByte((first >> shift) & 0xff)
  for (let i = top - 1; i >= 0; i--) shaWord(load<u32>(WORK + (<usize>i << 2)))
  shaEnd()
  return 0
}
