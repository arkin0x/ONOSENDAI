/**
 * chainProofs.test.ts - another player's chain proofs, checked in the background after a chain read (lib/chainProofs.ts;
 * trust then verify, design step 5, "proofs by size of move"):
 * - a real hop holds and a hop whose work is wrong fails, though its tags are well formed;
 * - the biggest moves are checked first, and the checks stop at the first that fails;
 * - what passed is remembered per spawn, so a later read checks only new steps; a new spawn starts again;
 * - a check that cannot answer is not known yet, never broken, and is asked again next time;
 * - between slices the player asked for most recently goes next; one job per player; a stuck slice restarts the worker.
 */
import { afterEach, describe, expect, it, vi } from 'vitest'
import { computeHopProofV2, coordToXyz, hexToCoord } from 'cyberspace-core'
import { finalizeEvent, getPublicKey } from 'nostr-tools/pure'
import { hexToBytes } from '@noble/hashes/utils.js'
import { hopTemplate, parseAction, positionHex, spawnTemplate, type ActionEvent, type NostrEvent } from '../events'
import { headCheck, headCheckDeps, headClaimOf, resetHeadChecks, type HeadClaim, type HeadVerdict } from '../headCheck'
import {
  PROOF_COOLDOWN_MS, PROOF_JOBS_CAP, PROOF_SLICE_TIMEOUT_MS, chainProofDeps, checkSlice, moveSize, proofFailureOf, proveChain, resetChainProofs,
  type ProofItem,
} from '../chainProofs'

const sk = hexToBytes('4d'.repeat(32))
const pk = getPublicKey(sk)
const at = coordToXyz(hexToCoord(pk))
const clone = (e: unknown): NostrEvent => JSON.parse(JSON.stringify(e)) as NostrEvent
const spawn = finalizeEvent(spawnTemplate(pk, 1_700_000_000), sk) as NostrEvent
const to = { x: at.x ^ (1n << 9n), y: at.y, z: at.z }
const link = { createdAt: 1_700_000_010, genesisId: spawn.id, previousId: spawn.id, prevCoordHex: pk, to, plane: at.plane }
const real = computeHopProofV2(at.x, at.y, at.z, to.x, to.y, to.z, at.plane, spawn.id)
/** A real version 2 hop from the spawn. */
const hop = clone(finalizeEvent(hopTemplate({ ...link, proofHash: real.tags.proof, mn: real.tags.mn, mp: real.tags.mp }), sk))
/** Well-formed tags for its own move, proved under another previous event: its work is wrong. */
const other = computeHopProofV2(at.x, at.y, at.z, to.x, to.y, to.z, at.plane, '6b'.repeat(32))
const misproved = clone(finalizeEvent(hopTemplate({ ...link, proofHash: other.tags.proof, mn: other.tags.mn, mp: other.tags.mp }), sk))

const claimOf = (ev: NostrEvent): HeadClaim => {
  const c = headClaimOf(ev, parseAction(ev)!)
  if (typeof c === 'string') throw new Error(`no claim: ${c}`)
  return c
}
const noList = (): Promise<ReadonlySet<string>> => Promise.resolve(new Set())

/** A stand-in step: its own id, a size, a claim the stand-in runner reads the id from. */
const step = (id: string, size: number): ProofItem => ({ id, size, claim: { kind: 'hop', claim: { eventId: id } } as unknown as HeadClaim })

const realRun = chainProofDeps.run
const realRestart = chainProofDeps.restart
const realHeadRun = headCheckDeps.run
afterEach(() => {
  chainProofDeps.run = realRun
  chainProofDeps.restart = realRestart
  headCheckDeps.run = realHeadRun
  resetChainProofs()
  resetHeadChecks()
  vi.useRealTimers()
})

/** A runner that checks one step per slice and records the order, by `verdicts` (pass unless set). */
function oneAtATime(verdicts: Map<string, HeadVerdict> = new Map()): string[] {
  const seen: string[] = []
  chainProofDeps.run = async (items) => {
    seen.push(items[0].id)
    return [verdicts.get(items[0].id) ?? 'pass']
  }
  return seen
}

describe('a slice', () => {
  it('a real hop holds; a hop whose work is wrong fails though its tags are well formed, and the slice stops there', async () => {
    expect(await checkSlice([{ id: hop.id, claim: claimOf(hop) }], 50, noList)).toEqual(['pass'])
    expect(await checkSlice([
      { id: misproved.id, claim: claimOf(misproved) },
      { id: hop.id, claim: claimOf(hop) },
    ], 50, noList)).toEqual(['broken'])
  })

  it('stops once its time is spent, after at least one', async () => {
    let t = 0
    const clock = (): number => (t += 30)
    const items = [hop, hop, hop].map((e) => ({ id: e.id, claim: claimOf(e) }))
    expect(await checkSlice(items, 50, noList, clock)).toEqual(['pass', 'pass'])
    expect(await checkSlice(items, 0, noList, clock)).toEqual(['pass'])
  })

  it('a hop that needs the exemption list when it cannot load is not known yet', async () => {
    const fail = (): Promise<ReadonlySet<string>> => Promise.reject(new Error('offline'))
    expect(await checkSlice([{ id: misproved.id, claim: claimOf(misproved) }, { id: hop.id, claim: claimOf(hop) }], 50, fail)).toEqual(['unknown'])
  })
})

describe('the size of a move', () => {
  it('is the tallest height it crosses: a bigger jump is bigger', () => {
    const from = { x: 1n << 40n, y: 5n, z: 9n }
    const move = (dx: bigint): ActionEvent => ({ prevCoordHex: positionHex(from, 0), position: { ...from, x: from.x + dx } } as ActionEvent)
    expect(moveSize(move(1n << 20n))).toBeGreaterThan(moveSize(move(1n << 4n)))
    expect(moveSize({ prevCoordHex: null } as ActionEvent)).toBe(0)
  })
})

describe('checking a chain', () => {
  it('runs the real check where no worker can start: a misproved hop is broken, a real one holds', async () => {
    const s = await proveChain(pk, spawn.id, [{ id: hop.id, size: 10, claim: claimOf(hop) }])
    expect(s).toBe('held')
    const b = await proveChain('ab'.repeat(32), 'cd'.repeat(32), [{ id: misproved.id, size: 10, claim: claimOf(misproved) }])
    expect(b).toEqual({ broken: misproved.id })
  })

  it('biggest moves first, equal sizes newest first, and stops at the first that fails', async () => {
    const seen = oneAtATime(new Map([['c', 'broken']]))
    const outcome = await proveChain(pk, 'S', [step('a', 3), step('b', 9), step('c', 5), step('d', 5), step('e', 1)])
    expect(seen).toEqual(['b', 'd', 'c'])
    expect(outcome).toEqual({ broken: 'c' })
    expect(proofFailureOf(pk, 'S')).toBe('c')
    expect(proofFailureOf(pk, 'other')).toBeNull()
    // Asked again under the same spawn: broken at once, nothing checked.
    expect(await proveChain(pk, 'S', [step('a', 3)])).toEqual({ broken: 'c' })
    expect(seen).toEqual(['b', 'd', 'c'])
  })

  it('remembers what passed under a spawn, so a later read checks only new steps; a new spawn starts again', async () => {
    const seen = oneAtATime()
    expect(await proveChain(pk, 'S', [step('a', 1), step('b', 2)])).toBe('held')
    expect(await proveChain(pk, 'S', [step('a', 1), step('b', 2), step('c', 1)])).toBe('held')
    expect(seen).toEqual(['b', 'a', 'c'])
    expect(await proveChain(pk, 'S2', [step('a', 1)])).toBe('held')
    expect(seen).toEqual(['b', 'a', 'c', 'a'])
  })

  it('a check that cannot answer is not known yet, never broken, and is asked again next time', async () => {
    const verdicts = new Map<string, HeadVerdict>([['b', 'unknown']])
    const seen = oneAtATime(verdicts)
    expect(await proveChain(pk, 'S', [step('a', 1), step('b', 2)])).toBe('unknown')
    expect(proofFailureOf(pk, 'S')).toBeNull()
    verdicts.clear()
    expect(await proveChain(pk, 'S', [step('a', 1), step('b', 2)])).toBe('held')
    expect(seen).toEqual(['b', 'b', 'a'])
  })

  it('a step the head check already passed is not checked again; one whose claim is a verdict needs no slice', async () => {
    headCheckDeps.run = async () => 'pass'
    expect(await headCheck(hop)).toBe('pass')
    const seen = oneAtATime()
    expect(await proveChain(pk, 'S', [{ id: hop.id, size: 10, claim: claimOf(hop) }, step('x', 1)])).toBe('held')
    expect(seen).toEqual(['x'])
    expect(await proveChain(pk, 'T', [{ id: 'y', size: 1, claim: 'broken' }, step('z', 0)])).toEqual({ broken: 'y' })
    expect(seen).toEqual(['x'])
  })

  it('between slices the player asked for most recently goes next', async () => {
    const seen = oneAtATime()
    const first = proveChain('aa'.repeat(32), 'S', [step('a1', 3), step('a2', 2), step('a3', 1)])
    await Promise.resolve()
    const second = proveChain('bb'.repeat(32), 'S', [step('b1', 2), step('b2', 1)])
    expect(await second).toBe('held')
    expect(await first).toBe('held')
    expect(seen).toEqual(['a1', 'b1', 'b2', 'a2', 'a3'])
  })

  it('one job per player: a newer read takes the place of the one waiting, which is let go', async () => {
    oneAtATime()
    const busy = proveChain('aa'.repeat(32), 'S', [step('a1', 1)])
    const older = proveChain('bb'.repeat(32), 'S', [step('b1', 1)])
    const newer = proveChain('bb'.repeat(32), 'S', [step('b1', 1), step('b2', 1)])
    expect(await older).toBe('busy')
    expect(await newer).toBe('held')
    expect(await busy).toBe('held')
  })

  it(`at most ${PROOF_JOBS_CAP} wait: past it the oldest is let go`, async () => {
    let release: () => void = () => {}
    chainProofDeps.run = (items) => new Promise((done) => { release = () => done(items.map(() => 'pass' as const)) })
    const running = proveChain('00'.repeat(32), 'S', [step('r', 1)])
    const waiting: Array<Promise<unknown>> = []
    for (let i = 1; i <= PROOF_JOBS_CAP; i++) waiting.push(proveChain(i.toString(16).padStart(64, '0'), 'S', [step(`w${i}`, 1)]))
    expect(await waiting[0]).toBe('busy')
    chainProofDeps.run = async (items) => items.map(() => 'pass' as const)
    release()
    expect(await running).toBe('held')
    expect(await waiting[PROOF_JOBS_CAP - 1]).toBe('held')
  })

  it('a slice stuck past its time limit is not known yet, the worker is restarted, and that player waits a while', async () => {
    vi.useFakeTimers()
    const restart = vi.fn()
    chainProofDeps.restart = restart
    chainProofDeps.run = () => new Promise(() => {})
    const stuck = proveChain(pk, 'S', [step('a', 1)])
    await vi.advanceTimersByTimeAsync(PROOF_SLICE_TIMEOUT_MS)
    expect(await stuck).toBe('unknown')
    expect(restart).toHaveBeenCalledTimes(1)
    expect(proofFailureOf(pk, 'S')).toBeNull()
    // That player waits out the cool-down: no slice, no restart, on every read meanwhile.
    const run = vi.fn(async (items: Array<{ id: string }>) => items.map(() => 'pass' as const))
    chainProofDeps.run = run
    expect(await proveChain(pk, 'S', [step('a', 1)])).toBe('unknown')
    expect(run).not.toHaveBeenCalled()
    // Others are checked meanwhile; and once it is over, so are they.
    expect(await proveChain('ef'.repeat(32), 'S', [step('o', 1)])).toBe('held')
    vi.advanceTimersByTime(PROOF_COOLDOWN_MS)
    expect(await proveChain(pk, 'S', [step('a', 1)])).toBe('held')
    expect(restart).toHaveBeenCalledTimes(1)
  })
})
