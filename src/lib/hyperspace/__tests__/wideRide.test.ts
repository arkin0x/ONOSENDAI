/**
 * What would go wrong silently: a carry lost in one tree of a million would
 * make a ride no other client accepts, a phone short of memory would find out
 * after paying, and tall blocks computed side by side would end its tab.
 */
import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { bytesToHex, computeSubtreeCantor, intToBytesBE, sha256 } from 'cyberspace-core'
import { forceBigintCap } from '../../proofCapability'
import { buildRideProof, computeRideLeaf, grindAttempt, K_LINE, lineTerrainK, verifyRideLevel1 } from '../ride'
import { RIDE_KERNEL_WASM } from '../rideKernelWasm'
import { KNOWN_DIGEST, KNOWN_HEIGHT, loadRideKernel, proveRideKernel, RIDE_NO_MEMORY, RIDE_NOT_LOADED, RIDE_WRONG_ANSWER, rideKernelBytes, rideNeedsWide, TALL_TREE_HEIGHT, wideTreeDigest } from '../wideRide'

const PREV = 'ab'.repeat(32)
const AXIS = 1n << 85n
const align = (n: bigint, h: number): bigint => (n >> BigInt(h)) << BigInt(h)
const join = (a: Uint8Array, b: Uint8Array): Uint8Array => { const out = new Uint8Array(a.length + b.length); out.set(a); out.set(b, a.length); return out }
const native = (prefix: Uint8Array, base: bigint, h: number): string => bytesToHex(sha256(join(prefix, intToBytesBE(computeSubtreeCantor(base, h, 22)))))

/** A block hash whose line terrain is exactly k. */
function hashOfK(k: number): string {
  for (let i = 0; ; i++) {
    const hex = bytesToHex(sha256(new TextEncoder().encode(`k-${k}-${i}`)))
    if (lineTerrainK(hex) === k) return hex
  }
}

beforeEach(() => forceBigintCap(true))
afterEach(() => { forceBigintCap(false); vi.restoreAllMocks(); vi.unstubAllGlobals(); vi.resetModules() })

describe('the committed module', () => {
  it('and its source are the ones kern.sha256 names (tools/ride-kernel/build.mjs)', () => {
    const at = (name: string): URL => new URL(`../../../../tools/ride-kernel/${name}`, import.meta.url)
    const hex = (b: Uint8Array): string => createHash('sha256').update(b).digest('hex')
    const lines = readFileSync(at('kern.sha256'), 'utf8').split('\n')
    expect(lines).toContain(`${hex(readFileSync(at('kern.ts')))}  kern.ts`)
    expect(lines).toContain(`${hex(Buffer.from(RIDE_KERNEL_WASM, 'base64'))}  kern.wasm`)
  })
})

describe('the same bytes as BigInt', { timeout: 60_000 }, () => {
  it('at every height to 16, for the lowest base, the highest, and others', async () => {
    await loadRideKernel()
    for (let h = 0; h <= 16; h++) {
      const bases = [0n, align(AXIS - 1n, h)]
      if (h <= 13) for (let i = 0; i < 6; i++) bases.push(align(BigInt('0x' + bytesToHex(sha256(new Uint8Array([h, i])))) % AXIS, h))
      // Prefixes of every length around a block's end, where the hash's words straddle.
      for (const [i, base] of bases.entries()) {
        const prefix = new Uint8Array(54 + i + h).fill(h + 1)
        expect(bytesToHex(wideTreeDigest(prefix, base, h)), `height ${h}, base ${base}`).toBe(native(prefix, base, h))
      }
    }
  })

  it('at heights 17 and 18, for ride leaves', async () => {
    await loadRideKernel()
    for (const k of [11, 12]) {
      const wide = bytesToHex(computeRideLeaf(PREV, 800_000 + k, hashOfK(k)))
      forceBigintCap(false)
      expect(bytesToHex(computeRideLeaf(PREV, 800_000 + k, hashOfK(k)))).toBe(wide)
      forceBigintCap(true)
    }
  })

  it('at height 19, a ride leaf of K = 13 (in CI: about ten seconds)', async () => {
    await loadRideKernel()
    const hash = hashOfK(13)
    const wide = bytesToHex(computeRideLeaf(PREV, 813_000, hash))
    forceBigintCap(false)
    expect(bytesToHex(computeRideLeaf(PREV, 813_000, hash))).toBe(wide)
  })

  it('for re-roll attempts, and a proof made one way passes the other', async () => {
    await loadRideKernel()
    const blocks = [1, 2, 3, 4, 5]
    const make = () => {
      const proof = buildRideProof(PREV, blocks.map((b) => computeRideLeaf(PREV, b, hashOfK(b))))
      return { proof, G: bytesToHex(grindAttempt(PREV, new Uint8Array(32).fill(7), 12_345n)) }
    }
    const verify = (p: { rootHex: string; mp: string; mnHex: string }) => verifyRideLevel1({ previousEventIdHex: PREV, fromHeight: 0, toHeight: 5, rootHex: p.rootHex, mp: p.mp, mn: p.mnHex, blockHashFor: hashOfK })
    const wide = make()
    forceBigintCap(false)
    const big = make()
    expect(big).toEqual(wide)
    expect((await verify(wide.proof)).ok).toBe(true)
    forceBigintCap(true)
    expect((await verify(big.proof)).ok).toBe(true)
  })

  it('and the known answer the browser is tried with is BigInt\'s', () => {
    expect(native(new TextEncoder().encode('CYBERSPACE_HYPERSPACE_KERNEL_CHECK'), 0n, KNOWN_HEIGHT)).toBe(KNOWN_DIGEST)
  })

  it('refuses a base that is not aligned, instead of hashing something', async () => {
    await loadRideKernel()
    expect(() => wideTreeDigest(new Uint8Array(1), 1n, 4)).toThrow(RIDE_WRONG_ANSWER)
    expect(() => wideTreeDigest(new Uint8Array(1), 1n << 85n, 4)).toThrow(RIDE_WRONG_ANSWER)
  })
})

describe('memory', { timeout: 120_000 }, () => {
  it('is reused from tree to tree, and let go after a tall one', async () => {
    await loadRideKernel()
    wideTreeDigest(new Uint8Array(1), 0n, 16)
    const held = rideKernelBytes()
    expect(held).toBeLessThan(5_000_000)
    for (let i = 1n; i < 4n; i++) wideTreeDigest(new Uint8Array(1), i << 16n, 16)
    expect(rideKernelBytes()).toBe(held)
    wideTreeDigest(new Uint8Array(1), 0n, TALL_TREE_HEIGHT)
    expect(rideKernelBytes()).toBe(0)
    wideTreeDigest(new Uint8Array(1), 0n, 16)
    expect(rideKernelBytes()).toBe(held)
  })

  it('the tallest block needs under 200 MB, and proving the kernel holds none of it', async () => {
    const Real = WebAssembly.Instance
    const made: WebAssembly.Memory[] = []
    vi.spyOn(WebAssembly, 'Instance').mockImplementation(function (m: WebAssembly.Module) {
      const i = new Real(m, {})
      made.push(i.exports.memory as WebAssembly.Memory)
      return i
    } as never)
    vi.resetModules()
    ;(await import('../../proofCapability')).forceBigintCap(true)
    const fresh = await import('../wideRide')
    await fresh.proveRideKernel()
    expect(made).toHaveLength(1)
    expect(made[0].buffer.byteLength).toBeGreaterThan(190_000_000)
    expect(made[0].buffer.byteLength).toBeLessThan(200_000_000)
    expect(fresh.rideKernelBytes()).toBe(0)
  })
})

describe('a browser it does not work in', () => {
  const fresh = async () => {
    vi.resetModules()
    ;(await import('../../proofCapability')).forceBigintCap(true)
    return import('../wideRide')
  }

  it('says the module did not load, and tries again when asked again', async () => {
    const w = await fresh()
    vi.spyOn(WebAssembly, 'compile').mockRejectedValueOnce(new Error('offline'))
    await expect(w.proveRideKernel()).rejects.toThrow(RIDE_NOT_LOADED)
    await expect(w.proveRideKernel()).resolves.toBeUndefined()
  })

  it('says there is no memory, whether the instance or the tallest block is refused it', async () => {
    const w = await fresh()
    const Real = WebAssembly.Instance
    vi.spyOn(WebAssembly, 'Instance').mockImplementationOnce(function () { throw new RangeError('no') } as never)
    await expect(w.proveRideKernel()).rejects.toThrow(RIDE_NO_MEMORY)
    vi.spyOn(WebAssembly, 'Instance').mockImplementationOnce(function (m: WebAssembly.Module) { return { exports: { ...new Real(m, {}).exports, reserve: () => 0 } } } as never)
    await expect(w.proveRideKernel()).rejects.toThrow(RIDE_NO_MEMORY)
  })

  it('uses nothing from a kernel that answers wrongly or stops itself', async () => {
    const w = await fresh()
    const Real = WebAssembly.Instance
    for (const digest of [() => 0, () => 2, () => { throw new WebAssembly.RuntimeError('unreachable') }]) {
      vi.spyOn(WebAssembly, 'Instance').mockImplementationOnce(function (m: WebAssembly.Module) { return { exports: { ...new Real(m, {}).exports, digest } } } as never)
      await expect(w.proveRideKernel()).rejects.toThrow(RIDE_WRONG_ANSWER)
    }
  })

  it('a browser with big BigInts never loads it', async () => {
    forceBigintCap(false)
    const compile = vi.spyOn(WebAssembly, 'compile')
    expect(rideNeedsWide()).toBe(false)
    await proveRideKernel()
    computeRideLeaf(PREV, 1, hashOfK(2))
    expect(compile).not.toHaveBeenCalled()
  })
})

describe('a check that does not end', () => {
  it('is given up at a timeout that grows with the sampled blocks, terminated, and said to be this device', async () => {
    vi.resetModules()
    ;(await import('../../proofCapability')).forceBigintCap(true)
    const { rideCheckTimeoutMs, VERIFIER_TIMEOUT, deviceCheckCause } = await import('../../cloudRide')
    expect(rideCheckTimeoutMs([])).toBe(60_000)
    // One K = 16 block: 33.2 s in WebKit, a second more, six times over, and the minute.
    expect(rideCheckTimeoutMs([16])).toBe(60_000 + 6 * 34_200)
    expect(rideCheckTimeoutMs(Array(32).fill(8))).toBeLessThan(5 * 60_000)
    expect(rideCheckTimeoutMs([14])).toBeGreaterThan(rideCheckTimeoutMs([12]))
    expect(deviceCheckCause(VERIFIER_TIMEOUT)).toMatch(/too long on this device/)
    expect(deviceCheckCause(RIDE_NO_MEMORY)).toMatch(/memory/)
    expect(deviceCheckCause('block 5 is not on this device\'s line yet')).toBeNull()

    vi.useFakeTimers()
    let terminated = 0
    class StuckWorker {
      onmessage: ((e: { data: unknown }) => void) | null = null
      onerror: (() => void) | null = null
      terminate() { terminated++ }
      postMessage(m: { id: number; kind: string }) {
        // Names the samples, then never answers the check itself.
        if (m.kind === 'ride-samples') setTimeout(() => this.onmessage?.({ data: { id: m.id, heights: Array(32).fill(101) } }))
      }
    }
    vi.stubGlobal('Worker', StuckWorker)
    try {
      const { checkCloudRide } = await import('../../cloudRide')
      const job = { id: 'j', status: 'completed', cost_msats: 0, error: null, result: { root: '07'.repeat(32), mp: '', mn: '0'.repeat(16), previous_event_id: PREV, from_height: 100, to_height: 101 } }
      const hash = hashOfK(16)
      const check = checkCloudRide(job as never, { previousId: PREV, fromHeight: 100, toHeight: 101 }, () => hash)
      const settled = check.then(() => 'answered', (e: Error) => e.message)
      await vi.advanceTimersByTimeAsync(rideCheckTimeoutMs(Array(32).fill(16)) - 1_000)
      expect(terminated).toBe(1) // the samples' worker only
      await vi.advanceTimersByTimeAsync(2_000)
      expect(await settled).toBe(VERIFIER_TIMEOUT)
      expect(terminated).toBe(2)
    } finally {
      vi.useRealTimers()
    }
  })
})

describe('tall blocks in the pool', { timeout: 60_000 }, () => {
  it('are computed one at a time, each on a worker that ends with it, and every leaf comes back', async () => {
    let tallNow = 0, tallMost = 0, made = 0, live = 0
    const spoiled = new Set<number>()
    class FakeWorker {
      private onMsg: ((e: { data: unknown }) => void) | null = null
      private readonly index = made++
      constructor() { live++ }
      addEventListener(type: string, fn: (e: { data: unknown }) => void) { if (type === 'message') this.onMsg = fn }
      terminate() { live-- }
      postMessage(m: { type: string; id: number; chunk: Array<{ height: number; blockHash: string }>; tallFrom?: number; start: number; bigintBits?: number }) {
        // The page's cap goes with every request, so the worker never probes for it.
        expect(m.bigintBits).toBe(2 ** 20)
        // A worker that built a tall tree is never given anything again.
        expect(spoiled.has(this.index)).toBe(false)
        const say = (data: unknown) => this.onMsg?.({ data })
        if (m.type === 'grind') { setTimeout(() => say({ type: 'attempt', id: m.id, nonce: m.start, gHex: '00'.repeat(32) })); return }
        const tall = m.tallFrom === undefined
        if (tall) { expect(m.chunk).toHaveLength(1); spoiled.add(this.index); tallNow++; tallMost = Math.max(tallMost, tallNow) }
        setTimeout(() => {
          if (tall) tallNow--
          for (const b of m.chunk) {
            if (!tall && lineTerrainK(b.blockHash) + K_LINE >= m.tallFrom!) say({ type: 'tall', id: m.id, ...b })
            else say({ type: 'leaf', id: m.id, height: b.height, leafHex: b.height.toString(16).padStart(64, '0') })
          }
        }, tall ? 5 : 1)
      }
    }
    vi.stubGlobal('navigator', { hardwareConcurrency: 4 })
    vi.stubGlobal('Worker', FakeWorker)
    vi.resetModules()
    ;(await import('../../proofCapability')).forceBigintCap(true)
    const pool = await import('../ridePool')
    const low = hashOfK(3), high = hashOfK(14)
    // Tall ones at the start, together, and as the very last block.
    const talls = new Set([1, 2, 3, 90, 200])
    const blocks = Array.from({ length: 200 }, (_, i) => ({ height: i + 1, blockHash: talls.has(i + 1) ? high : low }))
    let done = 0
    await pool.computeRideProof({ previousEventIdHex: PREV, blocks }, (p) => { done = p.done })
    expect(done).toBe(200)
    expect(tallMost).toBe(1)
    expect(spoiled.size).toBe(5)
    expect(live).toBe(0)
  })
})

describe('the workers', { timeout: 60_000 }, () => {
  it('on Chrome, build no probe number: told the cap by the page, they ask nothing of their own', async () => {
    const posts: Array<Record<string, unknown>> = []
    vi.stubGlobal('self', { postMessage: (m: Record<string, unknown>) => posts.push(m) })
    vi.resetModules()
    const cap = await import('../../proofCapability')
    const ask = async (m: unknown): Promise<void> => (self as unknown as { onmessage: (e: unknown) => Promise<void> }).onmessage({ data: structuredClone(m) })
    const bigintBits = Infinity
    await import('../../../workers/ride.worker')
    await ask({ type: 'ready', id: 1, bigintBits })
    await ask({ type: 'chunk', id: 2, previousEventIdHex: PREV, chunk: [{ height: 1, blockHash: hashOfK(4) }], bigintBits })
    await ask({ type: 'grind', id: 3, previousEventIdHex: PREV, rootHex: '07'.repeat(32), attempts: 1, start: 0, count: 1, bigintBits })
    await import('../../../workers/verify.worker')
    await ask({ id: 4, kind: 'ride-samples', ride: { previousEventIdHex: PREV, fromHeight: 0, toHeight: 5, rootHex: '07'.repeat(32), mn: '0'.repeat(16) }, bigintBits })
    await ask({ id: 5, kind: 'ride', ride: { previousEventIdHex: PREV, fromHeight: 0, toHeight: 1, rootHex: '07'.repeat(32), mp: '', mn: '0'.repeat(16) }, hashes: { 1: hashOfK(4) }, bigintBits })
    expect(posts.map((p) => p.type ?? Object.keys(p).find((k) => k !== 'id'))).toEqual(['ready', 'leaf', 'attempt', 'heights', 'ride'])
    expect(cap.bigintProbes()).toBe(0)
    // Without the page's word a worker would probe: the count would see it.
    cap.bigintBitLimit()
    expect(cap.bigintProbes()).toBe(0)
    vi.resetModules()
    const bare = await import('../../proofCapability')
    bare.bigintBitLimit()
    expect(bare.bigintProbes()).toBe(1)
  })


  it('the verify worker proves the kernel and names a proof\'s samples; the ride worker hands back a tall block', async () => {
    const posts: Array<Record<string, unknown>> = []
    vi.stubGlobal('self', { postMessage: (m: Record<string, unknown>) => posts.push(m) })
    vi.resetModules()
    ;(await import('../../proofCapability')).forceBigintCap(true)
    const ask = async (m: unknown): Promise<void> => (self as unknown as { onmessage: (e: unknown) => Promise<void> }).onmessage({ data: structuredClone(m) })
    await import('../../../workers/verify.worker')
    await ask({ id: 1, kind: 'ride-kernel', bigintBits: 2 ** 20 })
    await ask({ id: 2, kind: 'ride-samples', ride: { previousEventIdHex: PREV, fromHeight: 0, toHeight: 5, rootHex: '07'.repeat(32), mn: '0'.repeat(16) } })
    expect(posts[0]).toEqual({ id: 1, proven: true })
    expect((posts[1] as { heights: number[] }).heights).toHaveLength(32)
    await import('../../../workers/ride.worker')
    await ask({ type: 'chunk', id: 3, previousEventIdHex: PREV, chunk: [{ height: 1, blockHash: hashOfK(14) }, { height: 2, blockHash: hashOfK(2) }], tallFrom: TALL_TREE_HEIGHT })
    expect(posts[2]).toEqual({ type: 'tall', id: 3, height: 1, blockHash: hashOfK(14) })
    forceBigintCap(false)
    expect(posts[3]).toEqual({ type: 'leaf', id: 3, height: 2, leafHex: bytesToHex(computeRideLeaf(PREV, 2, hashOfK(2))) })
  })
})
