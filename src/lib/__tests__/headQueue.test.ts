/**
 * headQueue.test.ts - the head check's queue (lib/headCheck.ts; trust then verify, ideation/TRUST-THEN-VERIFY.md).
 *
 * One check runs at a time, as in the one worker. Waiting checks go cheapest first (a hop before a sidestep), then
 * newest first, with one waiting check per player (a newer action takes its place) and a cap on how many wait. A check
 * that waits its turn is not hung: its time limit starts when it runs, and a check that runs past it is let go with the
 * worker restarted, so one stuck check never holds up the rest.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { bytesToHex } from '@noble/hashes/utils.js'
import { computeSidestepProof, encodeNonce, encodeOpenings } from 'cyberspace-core'
import { finalizeEvent, generateSecretKey } from 'nostr-tools/pure'
import { hopTemplate, positionHex, sidestepTemplate, type NostrEvent } from '../events'
import {
  HEAD_CHECK_TIMEOUT_MS, HEAD_QUEUE_CAP, headCheck, headCheckDeps, headCheckState, headVerdictOf, onHeadQueueIdle, resetHeadChecks,
  type HeadAnswer, type HeadVerdict,
} from '../headCheck'

const clone = (e: unknown): NostrEvent => JSON.parse(JSON.stringify(e)) as NostrEvent
const here = { x: (5n << 30n) + 7n, y: 9n << 30n, z: 3n << 30n }

/** A hop by `sk` with a made-up proof: what its check says is set by the test's runner. */
function hop(sk: Uint8Array, createdAt = 100): NostrEvent {
  return clone(finalizeEvent(hopTemplate({ createdAt, genesisId: 'a'.repeat(64), previousId: 'b'.repeat(64), prevCoordHex: positionHex(here, 0), to: here, plane: 0, proofHash: 'c'.repeat(64), mn: '0'.repeat(16), mp: '00' }), sk))
}

/** One well-formed sidestep proof, signed by any key. */
const sFrom = { x: (1n << 40n) + 31n, y: 5n, z: 9n }
const sTo = { ...sFrom, x: sFrom.x + 1n }
const sp = computeSidestepProof(sFrom.x, sFrom.y, sFrom.z, sTo.x, sTo.y, sTo.z, 0, '5a'.repeat(32))
function sidestep(sk: Uint8Array, createdAt = 100): NostrEvent {
  return clone(finalizeEvent(sidestepTemplate({
    createdAt, genesisId: 'aa'.repeat(32), previousId: '5a'.repeat(32), prevCoordHex: positionHex(sFrom, 0), to: sTo, plane: 0, proofHash: sp.proofHash,
    merkleRoots: [bytesToHex(sp.merkleX), bytesToHex(sp.merkleY), bytesToHex(sp.merkleZ)],
    openings: [encodeOpenings(sp.openings.x), encodeOpenings(sp.openings.y), encodeOpenings(sp.openings.z)],
    mnHex: encodeNonce(sp.nonce), lcaHeights: sp.lcaHeights,
  }), sk))
}

/** The runner: records which events it was asked about, in order, and holds each until `answer`. */
const ran: string[] = []
const held = new Map<string, (v: HeadVerdict) => void>()
const idOf = (c: Parameters<typeof headCheckDeps.run>[0]): string => c.claim.eventId ?? ''
const tick = async (): Promise<void> => { if (vi.isFakeTimers()) await vi.advanceTimersByTimeAsync(0); else await new Promise((r) => setTimeout(r, 0)) }
async function answer(ev: NostrEvent, v: HeadVerdict = 'pass'): Promise<void> {
  const done = held.get(ev.id)
  if (!done) throw new Error('not running')
  held.delete(ev.id)
  done(v)
  await tick()
}
function track(p: Promise<HeadAnswer>): { v: HeadAnswer | null } {
  const box: { v: HeadAnswer | null } = { v: null }
  void p.then((v) => { box.v = v })
  return box
}

const realRun = headCheckDeps.run
const realRestart = headCheckDeps.restart
let restarts = 0
beforeEach(() => {
  resetHeadChecks()
  ran.length = 0
  held.clear()
  restarts = 0
  headCheckDeps.run = (c) => new Promise<HeadVerdict>((resolve) => { ran.push(idOf(c)); held.set(idOf(c), resolve) })
  headCheckDeps.restart = () => { restarts++ }
})
afterEach(() => {
  headCheckDeps.run = realRun
  headCheckDeps.restart = realRestart
  vi.useRealTimers()
})

describe('the head check queue', () => {
  it('runs one check at a time', async () => {
    const a = hop(generateSecretKey())
    const b = hop(generateSecretKey())
    const ga = track(headCheck(a))
    const gb = track(headCheck(b))
    await tick()
    expect(ran).toEqual([a.id])
    expect(headCheckState(a.id)).toBe('running')
    expect(headCheckState(b.id)).toBe('queued')
    await answer(a)
    expect(ga.v).toBe('pass')
    expect(ran).toEqual([a.id, b.id])
    await answer(b, 'broken')
    expect(gb.v).toBe('broken')
    expect(headCheckState(b.id)).toBeUndefined()
  })

  it('takes the newest waiting check first', async () => {
    const [a, b, c, d] = [0, 1, 2, 3].map(() => hop(generateSecretKey()))
    for (const ev of [a, b, c, d]) void headCheck(ev)
    await tick()
    await answer(a)
    await answer(d)
    await answer(c)
    expect(ran).toEqual([a.id, d.id, c.id, b.id])
  })

  it('takes a waiting hop before a waiting sidestep, newest first within each', async () => {
    const first = hop(generateSecretKey())
    const s1 = sidestep(generateSecretKey())
    const h1 = hop(generateSecretKey())
    const s2 = sidestep(generateSecretKey())
    const h2 = hop(generateSecretKey())
    for (const ev of [first, s1, h1, s2, h2]) void headCheck(ev)
    await tick()
    for (const ev of [first, h2, h1, s2]) await answer(ev)
    expect(ran).toEqual([first.id, h2.id, h1.id, s2.id, s1.id])
  })

  it('keeps one waiting check per player: a newer action takes the place of the one before, which never runs', async () => {
    const busy = hop(generateSecretKey())
    const sk = generateSecretKey()
    const older = hop(sk, 100)
    const newer = hop(sk, 101)
    void headCheck(busy)
    const go = track(headCheck(older))
    const gn = track(headCheck(newer))
    await tick()
    expect(go.v).toBe('busy')
    expect(headVerdictOf(older.id)).toBeUndefined()
    expect(headCheckState(older.id)).toBeUndefined()
    await answer(busy)
    await answer(newer)
    expect(gn.v).toBe('pass')
    expect(ran).toEqual([busy.id, newer.id])
  })

  it(`keeps at most HEAD_QUEUE_CAP waiting: past it the oldest waiting is let go, not kept, and asked again later`, async () => {
    const running = hop(generateSecretKey())
    void headCheck(running)
    const waiting = Array.from({ length: HEAD_QUEUE_CAP + 1 }, () => hop(generateSecretKey()))
    const got = waiting.map((ev) => track(headCheck(ev)))
    await tick()
    expect(got[0].v).toBe('busy')
    expect(got.slice(1).every((g) => g.v === null)).toBe(true)
    expect(headCheckState(waiting[0].id)).toBeUndefined()
    expect(headVerdictOf(waiting[0].id)).toBeUndefined()
    // Asked again, it waits as the newest.
    const again = track(headCheck(waiting[0]))
    await tick()
    expect(got[1].v).toBe('busy')
    await answer(running)
    expect(ran[1]).toBe(waiting[0].id)
    await answer(waiting[0])
    expect(again.v).toBe('pass')
  })

  it('a waiting check is not hung: its time limit starts when it runs', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
    const a = hop(generateSecretKey())
    const b = hop(generateSecretKey())
    void headCheck(a)
    const gb = track(headCheck(b))
    await vi.advanceTimersByTimeAsync(HEAD_CHECK_TIMEOUT_MS - 100)
    await answer(a)
    expect(ran).toEqual([a.id, b.id])
    // Well past its own ask, but only just started.
    await vi.advanceTimersByTimeAsync(HEAD_CHECK_TIMEOUT_MS - 100)
    expect(gb.v).toBeNull()
    await answer(b)
    expect(gb.v).toBe('pass')
    expect(restarts).toBe(0)
  })

  it('a check that runs past HEAD_CHECK_TIMEOUT_MS is not known yet, the worker restarts, and the next check runs', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
    const stuck = hop(generateSecretKey())
    const next = hop(generateSecretKey())
    const gs = track(headCheck(stuck))
    const gn = track(headCheck(next))
    await vi.advanceTimersByTimeAsync(HEAD_CHECK_TIMEOUT_MS - 1)
    expect(gs.v).toBeNull()
    expect(restarts).toBe(0)
    await vi.advanceTimersByTimeAsync(1)
    expect(gs.v).toBe('unknown')
    expect(restarts).toBe(1)
    expect(ran).toEqual([stuck.id, next.id])
    await answer(next)
    expect(gn.v).toBe('pass')
  })

  it('every ask of the same event shares the one waiting check', async () => {
    const a = hop(generateSecretKey())
    const b = hop(generateSecretKey())
    void headCheck(a)
    const one = headCheck(b)
    const two = headCheck(b)
    await tick()
    await answer(a)
    await answer(b)
    expect(await one).toBe('pass')
    expect(await two).toBe('pass')
    expect(ran).toEqual([a.id, b.id])
  })

  it('says when the queue drains: nothing waiting and nothing running', async () => {
    let told = 0
    const stop = onHeadQueueIdle(() => { told++ })
    try {
      const a = hop(generateSecretKey())
      const b = hop(generateSecretKey())
      void headCheck(a)
      void headCheck(b)
      await tick()
      await answer(a)
      expect(told).toBe(0)
      await answer(b)
      expect(told).toBe(1)
    } finally { stop() }
    // Stopped: a later drain tells no one.
    const c = hop(generateSecretKey())
    void headCheck(c)
    await tick()
    await answer(c)
    expect(told).toBe(1)
  })
})
