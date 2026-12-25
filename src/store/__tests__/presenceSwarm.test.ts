/**
 * presenceSwarm.test.ts - a crowd of fresh keys posting sidesteps does not hold real arrivals up, and is never counted
 * by waiting it out (trust then verify; store/usePresence.ts, lib/headCheck.ts).
 *
 * Each sidestep's check takes about 0.3 s and they come far faster than one check at a time can keep up with; every
 * one of them is validly signed and carries a proof that does not hold. Real players hop in meanwhile. The checks here
 * take the measured times (a hop 5 ms, a sidestep 300 ms) on fake clocks.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

if (typeof localStorage === 'undefined') {
  const mem = new Map<string, string>()
  ;(globalThis as { localStorage?: unknown }).localStorage = {
    getItem: (k: string) => mem.get(k) ?? null,
    setItem: (k: string, v: string) => { mem.set(k, String(v)) },
    removeItem: (k: string) => { mem.delete(k) },
    clear: () => { mem.clear() },
  }
}

const chimes = vi.hoisted(() => ({ n: 0 }))
vi.mock('../../lib/chime', () => ({ chime: () => { chimes.n++ } }))

import { bytesToHex } from '@noble/hashes/utils.js'
import { computeSidestepProof, encodeNonce, encodeOpenings } from 'cyberspace-core'
import { finalizeEvent, generateSecretKey, getPublicKey } from 'nostr-tools/pure'
import { hopTemplate, positionHex, sidestepTemplate, type NostrEvent } from '../../lib/events'
import { headCheckDeps, resetHeadChecks, type HeadVerdict } from '../../lib/headCheck'
import { HEAD_FALLBACK_MS, HEAD_RETRY_MS, countedPeople, usePresence } from '../usePresence'
import { useCyberspace } from '../useCyberspace'
import { useChat } from '../useChat'

/** Where everyone is: the sidestep's landing spot, and you beside it. */
const sFrom = { x: (1n << 40n) + 31n, y: 5n, z: 9n }
const sTo = { ...sFrom, x: sFrom.x + 1n }
const sp = computeSidestepProof(sFrom.x, sFrom.y, sFrom.z, sTo.x, sTo.y, sTo.z, 0, '5a'.repeat(32))

/** A sidestep by a fresh key: validly signed, its proof made for another chain. */
function swarmStep(createdAt: number): NostrEvent {
  return finalizeEvent(sidestepTemplate({
    createdAt, genesisId: 'aa'.repeat(32), previousId: '6b'.repeat(32), prevCoordHex: positionHex(sFrom, 0), to: sTo, plane: 0, proofHash: sp.proofHash,
    merkleRoots: [bytesToHex(sp.merkleX), bytesToHex(sp.merkleY), bytesToHex(sp.merkleZ)],
    openings: [encodeOpenings(sp.openings.x), encodeOpenings(sp.openings.y), encodeOpenings(sp.openings.z)],
    mnHex: encodeNonce(sp.nonce), lcaHeights: sp.lcaHeights,
  }), generateSecretKey()) as NostrEvent
}

function realHop(sk: Uint8Array, createdAt: number): NostrEvent {
  return finalizeEvent(hopTemplate({ createdAt, genesisId: 'a'.repeat(64), previousId: 'b'.repeat(64), prevCoordHex: positionHex(sTo, 0), to: sTo, plane: 0, proofHash: 'c'.repeat(64), mn: '0'.repeat(16), mp: '00' }), sk) as NostrEvent
}

const counted = (): string[] => countedPeople(usePresence.getState().people, useCyberspace.getState().identity.pubkey, new Set()).map((p) => p.pubkey)
const realRun = headCheckDeps.run

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
  chimes.n = 0
  resetHeadChecks()
  // The measured costs: a hop's check about 5 ms, a sidestep's about 0.3 s. The real players' hops hold; the crowd's sidesteps do not.
  headCheckDeps.run = (c) => new Promise<HeadVerdict>((resolve) => {
    setTimeout(() => resolve(c.kind === 'hop' ? 'pass' : 'broken'), c.kind === 'hop' ? 5 : 300)
  })
  usePresence.setState({ people: {}, sector: null, loading: false, arrivals: 0, lastArrivalAt: null })
  useCyberspace.setState({ position: sTo, targets: {} })
  useChat.setState({ muted: false })
})
afterEach(() => {
  headCheckDeps.run = realRun
  vi.useRealTimers()
})

describe('a crowd of fresh keys posting sidesteps', () => {
  it('real arrivals are still counted within a second, and none of the crowd is ever counted', async () => {
    const STEP_MS = 100
    const PER_STEP = 5 // 50 sidesteps a second, fifteen times what one check at a time gets through
    const FLOOD_MS = 6_000
    const realKeys = [generateSecretKey(), generateSecretKey()]
    const realAt = [3_000, 5_000]
    const real = realKeys.map((sk) => getPublicKey(sk))
    const countedAfter: Array<number | null> = [null, null]
    const crowd = new Set<string>()
    let crowdEverCounted = 0
    let drawnLate = 0
    const base = 1_800_000_000
    for (let t = 0; t <= FLOOD_MS; t += STEP_MS) {
      for (let i = 0; i < PER_STEP; i++) {
        const ev = swarmStep(base + Math.floor(t / 1000))
        crowd.add(ev.pubkey)
        usePresence.getState().ingest(ev)
        // Drawn the moment it arrives: drawing never waits on a check.
        if (!usePresence.getState().people[ev.pubkey]) drawnLate++
      }
      realAt.forEach((at, i) => { if (t === at) usePresence.getState().ingest(realHop(realKeys[i], base + at / 1000)) })
      await vi.advanceTimersByTimeAsync(STEP_MS)
      const now = counted()
      real.forEach((pk, i) => { if (countedAfter[i] === null && now.includes(pk)) countedAfter[i] = t + STEP_MS - realAt[i] })
      crowdEverCounted += now.filter((pk) => crowd.has(pk)).length
    }
    // Every crowd sidestep was drawn, and real arrivals were counted at the next step.
    expect(crowd.size).toBe((FLOOD_MS / STEP_MS + 1) * PER_STEP)
    expect(countedAfter[0]).not.toBeNull()
    expect(countedAfter[1]).not.toBeNull()
    expect(countedAfter[0]!).toBeLessThanOrEqual(1_000)
    expect(countedAfter[1]!).toBeLessThanOrEqual(1_000)
    // Long after the crowd stops, through every retry and the fallback: still only the real players.
    for (let t = 0; t < HEAD_FALLBACK_MS + HEAD_RETRY_MS.reduce((a, b) => a + b, 0) + 120_000; t += 1_000) {
      await vi.advanceTimersByTimeAsync(1_000)
      crowdEverCounted += counted().filter((pk) => crowd.has(pk)).length
    }
    expect(crowdEverCounted).toBe(0)
    expect(counted().sort()).toEqual([...real].sort())
    expect(usePresence.getState().arrivals).toBe(2)
    expect(chimes.n).toBe(2)
    expect(drawnLate).toBe(0)
    // Every crowd sidestep checked went back to its spawn, elsewhere (ruling 1 of 12-25); the real players stay.
    expect(Object.keys(usePresence.getState().people).filter((pk) => !crowd.has(pk)).sort()).toEqual([...real].sort())
  }, 60_000)
})
