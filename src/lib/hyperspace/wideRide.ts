/**
 * wideRide.ts: a ride's Cantor trees in WebAssembly, for browsers whose BigInt
 * stops at 2^20 bits (Safari, every iPhone browser, Firefox; lib/proofCapability.ts).
 *
 * A ride's leaf and a re-roll attempt (DECK-0001 §5.3, §5.5) are each a hash
 * over one Cantor tree, up to 45 MB long at height 22. The kernel
 * (tools/ride-kernel/kern.ts, our own, about 7 KB) builds the tree and hashes
 * it in its own memory, so no big number ever becomes a BigInt. The bytes are
 * the same as BigInt's; it also recomputes every tree modulo 2^61 - 1 and
 * refuses a root that disagrees.
 *
 * Browsers with big BigInts never load it: rideNeedsWide() is false there, and
 * every function here does nothing.
 *
 * Memory, measured: 3 MB at height 16, 25 MB at 19, 49 at 20, 98 at 21, 196 at
 * 22. WebAssembly memory grows and never shrinks, so after a tall tree the
 * instance is dropped, and ridePool.ts ends the worker, which is what surely
 * gives the memory back.
 */
import { bigintBitLimit, RIDE_TREE_HEIGHT } from '../proofCapability'

interface RideKernel {
  readonly memory: WebAssembly.Memory
  prefixPtr(): number
  digestPtr(): number
  reserve(height: number): number
  digest(prefixLength: number, lo: bigint, hi: bigint, height: number): number
}

export const RIDE_NOT_LOADED = 'The ride code did not load. Check your connection and try again.'
export const RIDE_NO_MEMORY = 'This device has too little free memory for a ride. Close other tabs or apps and try again.'
export const RIDE_WRONG_ANSWER = 'This device computed part of the ride wrongly, so nothing was signed. The ride is kept: RESUME tries again.'

/** Trees from this height up (K = 14 and more, 1 block in 478) take 49 to 196 MB: ridePool.ts computes one at a time. */
export const TALL_TREE_HEIGHT = 20
/** An instance holding more than this after a tree is dropped. */
const KEEP_BYTES = 32 * 1024 * 1024

let module: WebAssembly.Module | null = null
let loading: Promise<void> | null = null
let kernel: RideKernel | null = null

/**
 * Whether this browser does a ride's trees in WebAssembly: only where BigInt
 * is capped. Decided from the cap alone, never from canRideBigints, whose
 * 46 MB probe would run in every worker; a worker is told the cap by the page
 * (setKnownBigintCap) and builds no probe at all.
 */
export function rideNeedsWide(): boolean {
  return Number.isFinite(bigintBitLimit())
}

/** Fetch and compile the kernel, once. Await it before any tree; nothing to do where BigInt does them. */
export function loadRideKernel(): Promise<void> {
  if (!rideNeedsWide() || module) return Promise.resolve()
  loading ??= (async () => {
    try {
      const { RIDE_KERNEL_WASM } = await import('./rideKernelWasm')
      module = await WebAssembly.compile(Uint8Array.from(atob(RIDE_KERNEL_WASM), (c) => c.charCodeAt(0)))
    } catch {
      throw new Error(RIDE_NOT_LOADED)
    } finally {
      loading = null
    }
  })()
  return loading
}

function instance(): RideKernel {
  if (!module) throw new Error(RIDE_NOT_LOADED)
  try {
    kernel ??= new WebAssembly.Instance(module, {}).exports as unknown as RideKernel
  } catch {
    throw new Error(RIDE_NO_MEMORY)
  }
  return kernel
}

/** Bytes the kernel holds now; 0 with no instance. */
export function rideKernelBytes(): number {
  return kernel === null ? 0 : kernel.memory.buffer.byteLength
}

/** sha256(prefix || int_to_bytes_be_min(compute_subtree_cantor(base, height))), in WebAssembly. `base` is aligned to 2^height. */
export function wideTreeDigest(prefix: Uint8Array, base: bigint, height: number): Uint8Array {
  const k = instance()
  let code: number | null = null
  try {
    new Uint8Array(k.memory.buffer).set(prefix, k.prefixPtr())
    code = k.digest(prefix.length, BigInt.asIntN(64, base), base >> 64n, height)
    if (code === 0) return new Uint8Array(k.memory.buffer).slice(k.digestPtr(), k.digestPtr() + 32)
  } catch {
    // A trap: the kernel stops itself rather than go on with a number that cannot be right.
    code = null
  } finally {
    // After a failure its state is not to be trusted; after a tall tree its memory is wanted back.
    if (code !== 0 || rideKernelBytes() > KEEP_BYTES) kernel = null
  }
  if (code === 1) throw new Error(RIDE_NO_MEMORY)
  throw new Error(RIDE_WRONG_ANSWER)
}

/** A height-14 tree over base 0, under this prefix, and its digest as BigInt gives it (a test holds them equal). */
const KNOWN_PREFIX = 'CYBERSPACE_HYPERSPACE_KERNEL_CHECK'
export const KNOWN_HEIGHT = 14
export const KNOWN_DIGEST = 'f3875bd657d17458a27aefd7937f3e9b531a6e4047d2fc285861300b1453d2bd'

/**
 * Prove the kernel here before anything depends on it: it loads, gives a known
 * answer past the BigInt cap, and gets the memory of the tallest block there
 * is. Throws the reason in words for a person. Nothing to do with big BigInts.
 */
export async function proveRideKernel(): Promise<void> {
  if (!rideNeedsWide()) return
  await loadRideKernel()
  const got = wideTreeDigest(new TextEncoder().encode(KNOWN_PREFIX), 0n, KNOWN_HEIGHT)
  if (Array.from(got, (b) => b.toString(16).padStart(2, '0')).join('') !== KNOWN_DIGEST) throw new Error(RIDE_WRONG_ANSWER)
  const room = instance().reserve(RIDE_TREE_HEIGHT)
  kernel = null
  if (!room) throw new Error(RIDE_NO_MEMORY)
}
