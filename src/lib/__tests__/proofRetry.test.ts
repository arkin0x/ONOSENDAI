/**
 * proofRetry.test.ts - a background proof check that could not answer is asked again on its own (lib/neighborChains.ts,
 * lib/chainProofs.ts), not only on the next read of that player:
 * - not known yet (`unknown`): after a backoff (PROOF_RETRY_MS), growing, then no more until the next read;
 * - after a slice ran out of time: never before its cooldown (PROOF_COOLDOWN_MS) ends;
 * - let go from a full queue (`busy`): when the queue drains;
 * - only while that action is still theirs and still open.
 *
 * Real proofs: a spawn, a real hop, a hop proved under another previous event (well formed, wrong work), a real hop.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const onRelays = new Map<string, NostrEvent[]>()
vi.mock('../chains', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../chains')>()),
  fetchChainEvents: async (pubkey: string) => [...(onRelays.get(pubkey) ?? [])],
}))

import { computeHopProofV2, coordToXyz, hexToCoord } from 'cyberspace-core'
import { finalizeEvent, getPublicKey } from 'nostr-tools/pure'
import { hexToBytes } from '@noble/hashes/utils.js'
import { hopTemplate, positionHex, spawnTemplate, type NostrEvent } from '../events'
import { PROOF_RETRY_MS, forgetNeighborChains, readChain, type ChainVerdict } from '../neighborChains'
import { PROOF_COOLDOWN_MS, PROOF_JOBS_CAP, PROOF_SLICE_TIMEOUT_MS, chainProofDeps, proveChain, type ProofItem } from '../chainProofs'
import type { HeadClaim, HeadVerdict } from '../headCheck'
import type { Position } from '../space'

const sk = hexToBytes('7a'.repeat(32))
const pk = getPublicKey(sk)
const c0 = coordToXyz(hexToCoord(pk))
const home = { x: c0.x, y: c0.y, z: c0.z }
const plane = c0.plane
const at = (dy: bigint): Position => ({ x: home.x, y: home.y + dy, z: home.z })
const clone = (e: unknown): NostrEvent => JSON.parse(JSON.stringify(e)) as NostrEvent

function hop(createdAt: number, prev: NostrEvent, from: Position, to: Position, provedPrev = prev.id): NostrEvent {
  const p = computeHopProofV2(from.x, from.y, from.z, to.x, to.y, to.z, plane, provedPrev)
  return clone(finalizeEvent(hopTemplate({
    createdAt, genesisId: spawn.id, previousId: prev.id, prevCoordHex: positionHex(from, plane), to, plane,
    proofHash: p.tags.proof, mn: p.tags.mn, mp: p.tags.mp,
  }), sk))
}

const spawn = clone(finalizeEvent(spawnTemplate(pk, 1_000), sk))
const hop1 = hop(1_010, spawn, home, at(1n))
const misproved = hop(1_020, hop1, at(1n), at(2n), '6b'.repeat(32))
const hop3 = hop(1_030, misproved, at(2n), at(3n))

const realRun = chainProofDeps.run
const realRestart = chainProofDeps.restart

beforeEach(() => {
  forgetNeighborChains()
  onRelays.clear()
  onRelays.set(pk, [spawn, hop1, misproved, hop3])
})
afterEach(() => {
  chainProofDeps.run = realRun
  chainProofDeps.restart = realRestart
  forgetNeighborChains()
  vi.useRealTimers()
})

/** Runs that answer "not known yet" for the first `n` slices, then check for real; counts the slices asked. */
function unknownFor(n: number): { asked: () => number } {
  let asked = 0
  chainProofDeps.run = (items, budget) => (++asked <= n ? Promise.resolve(items.map((): HeadVerdict => 'unknown')) : realRun(items, budget))
  return { asked: () => asked }
}

const flush = async (): Promise<void> => { for (let i = 0; i < 20; i++) await vi.advanceTimersByTimeAsync(0) }

describe('not known yet', () => {
  it('is asked again after the backoff, and the break it then finds is told', async () => {
    vi.useFakeTimers()
    const runs = unknownFor(1)
    const broke = vi.fn<(v: ChainVerdict) => void>()
    expect(await readChain(pk, hop3.id, broke)).toMatchObject({ frozen: false })
    await flush()
    expect(runs.asked()).toBe(1)
    await vi.advanceTimersByTimeAsync(PROOF_RETRY_MS[0] - 1_000)
    expect(runs.asked()).toBe(1)
    expect(broke).not.toHaveBeenCalled()
    await vi.advanceTimersByTimeAsync(1_000)
    await flush()
    expect(runs.asked()).toBeGreaterThan(1)
    await vi.waitFor(() => expect(broke).toHaveBeenCalledTimes(1))
    expect(broke.mock.calls[0][0]).toMatchObject({ actionId: hop3.id, frozen: true, why: 'proof', stand: { position: at(1n) } })
  })

  it('waits longer each time, and past the last wait no more until the next read', async () => {
    vi.useFakeTimers()
    const runs = unknownFor(Infinity)
    const broke = vi.fn()
    await readChain(pk, hop3.id, broke)
    await flush()
    expect(runs.asked()).toBe(1)
    for (let i = 0; i < PROOF_RETRY_MS.length; i++) {
      await vi.advanceTimersByTimeAsync(PROOF_RETRY_MS[i] - 1)
      expect(runs.asked()).toBe(1 + i)
      await vi.advanceTimersByTimeAsync(1)
      await flush()
      expect(runs.asked()).toBe(2 + i)
    }
    await vi.advanceTimersByTimeAsync(24 * 60 * 60_000)
    expect(runs.asked()).toBe(1 + PROOF_RETRY_MS.length)
    expect(broke).not.toHaveBeenCalled()
    // The next read asks again.
    await readChain(pk, hop3.id, broke)
    await flush()
    expect(runs.asked()).toBe(2 + PROOF_RETRY_MS.length)
  })

  it('after a slice ran out of time: not before its cooldown ends', async () => {
    vi.useFakeTimers()
    let asked = 0
    chainProofDeps.restart = () => {}
    chainProofDeps.run = (items, budget) => (++asked === 1 ? new Promise(() => {}) : realRun(items, budget))
    const broke = vi.fn()
    await readChain(pk, hop3.id, broke)
    await vi.advanceTimersByTimeAsync(PROOF_SLICE_TIMEOUT_MS)
    await flush()
    await vi.advanceTimersByTimeAsync(PROOF_COOLDOWN_MS - PROOF_SLICE_TIMEOUT_MS)
    expect(asked).toBe(1)
    await vi.advanceTimersByTimeAsync(PROOF_SLICE_TIMEOUT_MS + 1_000)
    await flush()
    expect(asked).toBeGreaterThan(1)
    await vi.waitFor(() => expect(broke).toHaveBeenCalledTimes(1))
  })

  it('is not asked again once a newer action of theirs was read', async () => {
    vi.useFakeTimers()
    const runs = unknownFor(1)
    const broke = vi.fn()
    onRelays.set(pk, [spawn, hop1, misproved])
    await readChain(pk, misproved.id, broke)
    await flush()
    // Their newer action, read by a reader that does not check proofs: the open check was for an action no longer theirs.
    onRelays.set(pk, [spawn, hop1, misproved, hop3])
    await readChain(pk, hop3.id)
    await vi.advanceTimersByTimeAsync(PROOF_RETRY_MS[0] * 2)
    await flush()
    expect(runs.asked()).toBe(1)
    expect(broke).not.toHaveBeenCalled()
  })

  it('is not asked again once their chain was forgotten', async () => {
    vi.useFakeTimers()
    const runs = unknownFor(1)
    await readChain(pk, hop3.id, vi.fn())
    await flush()
    forgetNeighborChains()
    await vi.advanceTimersByTimeAsync(PROOF_RETRY_MS[0] * 2)
    expect(runs.asked()).toBe(1)
  })
})

describe('let go from a full queue', () => {
  it('is asked again when the queue drains, and the break it then finds is told', async () => {
    const step = (id: string): ProofItem => ({ id, size: 0, claim: { kind: 'hop', claim: { eventId: id } } as unknown as HeadClaim })
    let release: () => void = () => {}
    const held = new Promise<void>((r) => { release = r })
    chainProofDeps.run = async (items, budget) => {
      if (items[0].id === 'blocker') { await held; return ['pass'] }
      if (items[0].id.startsWith('filler')) return items.map((): HeadVerdict => 'pass')
      return realRun(items, budget)
    }
    // One job running and held, then theirs, then enough newer jobs to push theirs out as the oldest waiting.
    const blocking = proveChain('b'.repeat(64), 'spawn-b', [step('blocker')])
    const broke = vi.fn<(v: ChainVerdict) => void>()
    await readChain(pk, hop3.id, broke)
    const fillers = Array.from({ length: PROOF_JOBS_CAP }, (_, i) => proveChain(`f${String(i).padStart(4, '0')}`.padEnd(64, '0'), 'spawn-f', [step(`filler${i}`)]))
    await Promise.resolve()
    expect(broke).not.toHaveBeenCalled()
    const pkAsked = vi.fn()
    const run = chainProofDeps.run
    chainProofDeps.run = (items, budget) => { if (items.some((i) => i.id === hop1.id || i.id === misproved.id || i.id === hop3.id)) pkAsked(); return run(items, budget) }
    release()
    await Promise.all([blocking, ...fillers])
    await vi.waitFor(() => expect(broke).toHaveBeenCalledTimes(1))
    expect(broke.mock.calls[0][0]).toMatchObject({ actionId: hop3.id, frozen: true, why: 'proof' })
    // Theirs was let go before it ran, and only asked again once the rest had drained.
    expect(pkAsked).toHaveBeenCalled()
  })
})
