/**
 * headCheck.test.ts - another player's newest action, checked on its own before anything counts them (lib/headCheck.ts;
 * trust then verify, design step 2): a real hop and a real sidestep pass; a hop whose proof is for another move, or
 * that carries none, is broken; a junk signature is junk, never broken; a spawn passes on its signature; the exemption
 * list is asked for only when a hop fails without it, and a list that cannot load is not known yet; each event is
 * checked once, however many ask.
 */
import { afterEach, describe, expect, it, vi } from 'vitest'
import { bytesToHex, computeHopProofV2, computeSidestepProof, coordToXyz, encodeNonce, encodeOpenings, hexToCoord, verifyHopLevel1 } from 'cyberspace-core'
import { finalizeEvent, getPublicKey } from 'nostr-tools/pure'
import { hexToBytes } from '@noble/hashes/utils.js'
import { hopTemplate, parseAction, positionHex, sidestepTemplate, spawnTemplate, type NostrEvent } from '../events'
import { HEAD_CHECK_TIMEOUT_MS, checkHeadClaim, headCheck, headCheckDeps, headClaimOf, headVerdictOf, resetHeadChecks, type HeadClaim } from '../headCheck'

// A fixed key: every run checks the same events.
const sk = hexToBytes('3c'.repeat(32))
const pk = getPublicKey(sk)
const at = coordToXyz(hexToCoord(pk))
const spawn = finalizeEvent(spawnTemplate(pk, 1_700_000_000), sk) as NostrEvent
const to = { x: at.x ^ (1n << 9n), y: at.y, z: at.z }
const proof = computeHopProofV2(at.x, at.y, at.z, to.x, to.y, to.z, at.plane, spawn.id)
const link = { createdAt: 1_700_000_010, genesisId: spawn.id, previousId: spawn.id, prevCoordHex: pk, to, plane: at.plane }
const clone = (e: unknown): NostrEvent => JSON.parse(JSON.stringify(e)) as NostrEvent
/** A real version 2 hop from the spawn. */
const hop = clone(finalizeEvent(hopTemplate({ ...link, proofHash: proof.tags.proof, mn: proof.tags.mn, mp: proof.tags.mp }), sk))
/** The same proof, signed for another destination: validly signed, its proof does not hold for it. */
const elsewhere = { ...to, y: to.y ^ (1n << 9n) }
const forged = clone(finalizeEvent(hopTemplate({ ...link, to: elsewhere, proofHash: proof.tags.proof, mn: proof.tags.mn, mp: proof.tags.mp }), sk))
/** A hop whose tags are well formed for its own move, proved under another previous event: its proof fails on its work, not its form. */
const otherProof = computeHopProofV2(at.x, at.y, at.z, to.x, to.y, to.z, at.plane, '6b'.repeat(32))
const misproved = clone(finalizeEvent(hopTemplate({ ...link, proofHash: otherProof.tags.proof, mn: otherProof.tags.mn, mp: otherProof.tags.mp }), sk))

const SPREV = '5a'.repeat(32)
const sFrom = { x: (1n << 40n) + 31n, y: 5n, z: 9n }
const sTo = { ...sFrom, x: sFrom.x + 1n }
function sidestep(provedPrev = SPREV): NostrEvent {
  const p = computeSidestepProof(sFrom.x, sFrom.y, sFrom.z, sTo.x, sTo.y, sTo.z, 0, provedPrev)
  return clone(finalizeEvent(sidestepTemplate({
    createdAt: 1_000, genesisId: 'aa'.repeat(32), previousId: SPREV, prevCoordHex: positionHex(sFrom, 0), to: sTo, plane: 0, proofHash: p.proofHash,
    merkleRoots: [bytesToHex(p.merkleX), bytesToHex(p.merkleY), bytesToHex(p.merkleZ)],
    openings: [encodeOpenings(p.openings.x), encodeOpenings(p.openings.y), encodeOpenings(p.openings.z)],
    mnHex: encodeNonce(p.nonce), lcaHeights: p.lcaHeights,
  }), sk))
}

const noList = (): Promise<ReadonlySet<string>> => Promise.resolve(new Set())
const claim = (ev: NostrEvent): HeadClaim => {
  const c = headClaimOf(ev, parseAction(ev)!)
  if (typeof c === 'string') throw new Error(`no claim: ${c}`)
  return c
}
const realRun = headCheckDeps.run
afterEach(() => { headCheckDeps.run = realRun; resetHeadChecks(); vi.useRealTimers() })

describe('the head check', () => {
  it('a real hop passes, and the exemption list is never asked for', async () => {
    const loadList = vi.fn(noList)
    expect(await checkHeadClaim(claim(hop), loadList)).toBe('pass')
    expect(loadList).not.toHaveBeenCalled()
  })

  it('a validly signed hop whose proof is for another move is broken, after the exemption list too', async () => {
    const loadList = vi.fn(noList)
    expect(await checkHeadClaim(claim(forged), loadList)).toBe('broken')
    expect(loadList).toHaveBeenCalledTimes(1)
  })

  it('a hop on the version 1 exemption list passes once the list is in', async () => {
    // It fails without the list on its work, not on the form of its tags, which a listed hop is still held to.
    const c = claim(misproved)
    if (c.kind !== 'hop') throw new Error('not a hop')
    const failed = verifyHopLevel1({ ...c.claim, grandfathered: new Set() })
    expect(failed.length).toBeGreaterThan(0)
    expect(failed.filter((f) => f.startsWith('form'))).toEqual([])
    expect(await checkHeadClaim(c, noList)).toBe('broken')
    expect(await checkHeadClaim(c, () => Promise.resolve(new Set([misproved.id])))).toBe('pass')
  })

  it('when the exemption list cannot load, a hop that needs it is not known yet: not broken', async () => {
    expect(await checkHeadClaim(claim(misproved), () => Promise.reject(new Error('offline')))).toBe('unknown')
  })

  it('a real sidestep passes; one proved under another previous event is broken', async () => {
    expect(await checkHeadClaim(claim(sidestep()), noList)).toBe('pass')
    expect(await checkHeadClaim(claim(sidestep('6b'.repeat(32))), noList)).toBe('broken')
  })

  it('a hop with no previous event or no starting point is broken without a proof run', () => {
    const a = parseAction(hop)!
    expect(headClaimOf(hop, { ...a, prevCoordHex: null })).toBe('broken')
    expect(headClaimOf(hop, { ...a, previousId: null })).toBe('broken')
  })

  it('a spawn carries no work: it passes on its signature', async () => {
    headCheckDeps.run = () => { throw new Error('no proof to run') }
    expect(await headCheck(clone(spawn))).toBe('pass')
  })

  it('a junk signature is junk, never broken: anyone can post junk in another\'s name', async () => {
    const junk = { ...hop, sig: '00'.repeat(64) }
    expect(await headCheck(junk)).toBe('junk')
  })

  it('each event is checked once however many ask, and its verdict is kept', async () => {
    const run = vi.fn((c: HeadClaim) => checkHeadClaim(c, noList))
    headCheckDeps.run = run
    const [a, b] = await Promise.all([headCheck(hop), headCheck(hop)])
    expect([a, b]).toEqual(['pass', 'pass'])
    expect(await headCheck(hop)).toBe('pass')
    expect(run).toHaveBeenCalledTimes(1)
    expect(headVerdictOf(hop.id)).toBe('pass')
  })

  it('a check that never answers is not known yet after HEAD_CHECK_TIMEOUT_MS, and the next ask runs a new check', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
    let calls = 0
    headCheckDeps.run = () => { calls++; return new Promise<never>(() => {}) }
    let got: string | null = null
    void headCheck(hop).then((v) => { got = v })
    await vi.advanceTimersByTimeAsync(HEAD_CHECK_TIMEOUT_MS - 1)
    expect(got).toBeNull()
    await vi.advanceTimersByTimeAsync(1)
    expect(got).toBe('unknown')
    expect(headVerdictOf(hop.id)).toBeUndefined()
    // The hung run is let go: asked again, a new check runs and its answer is the verdict.
    headCheckDeps.run = async () => { calls++; return 'pass' }
    expect(await headCheck(hop)).toBe('pass')
    expect(calls).toBe(2)
  })

  it('not known yet is not kept: the next ask checks again', async () => {
    let n = 0
    headCheckDeps.run = async () => (++n === 1 ? 'unknown' : 'pass')
    expect(await headCheck(hop)).toBe('unknown')
    expect(headVerdictOf(hop.id)).toBeUndefined()
    expect(await headCheck(hop)).toBe('pass')
  })
})
