/**
 * planeSwitchHolds.test.ts - when the plane switch waits, and what it says
 * (review of #997).
 *
 * A switch is only for looking (owner ruling B, 2026-11-29), and the next
 * move lands in the plane on screen. A move already made for the plane on
 * screen lands there first:
 *
 * - a route paused on a declined signature keeps its proof for RESUME, where
 *   it is signed in the plane lined up: a switch in between named the wrong
 *   plane, so the switch waits ("Sign or cancel the waiting move first.");
 * - a HOSAKA movement job lands in its own plane: a switch while it ran left
 *   the chip reading one plane and the scene showing the other, so the switch
 *   waits ("After the HOSAKA job."), and a landing lines up the plane it
 *   landed in; a balance top-up moves nothing and holds nothing;
 * - a proof computing ("After this move."), WALK's steps ("After this step.")
 *   and a fall in the air ("Lands first.") as before, now with the words:
 *   once per press (a held P's repeats are quiet), never over a toast that
 *   waits for a tap.
 *
 * Watching someone: a switched view holds until the player's chain has a new
 * head. A refetch with the same events again, older ones, or extra ones that
 * do not change the head keeps it (event counts used to decide).
 */
import { provedFor } from '../fixtures/provedHop'
import { beforeEach, describe, expect, it, vi } from 'vitest'

vi.hoisted(() => {
  const m = new Map<string, string>()
  ;(globalThis as { localStorage?: Storage }).localStorage = {
    get length() { return m.size },
    clear: () => m.clear(),
    getItem: (k: string) => m.get(k) ?? null,
    key: (i: number) => [...m.keys()][i] ?? null,
    removeItem: (k: string) => { m.delete(k) },
    setItem: (k: string, v: string) => { m.set(k, String(v)) },
  }
})

const posted: Array<{ id: number; mode: string; from: { x: bigint; y: bigint; z: bigint }; to: { x: bigint; y: bigint; z: bigint }; plane: 0 | 1 }> = []
vi.mock('../../lib/workers', () => ({
  postProof: vi.fn((req: (typeof posted)[number]) => { posted.push(req) }),
  cancelProof: vi.fn(),
  setProofHandler: vi.fn(),
  PROOF_WORKER_FAILED_MESSAGE: 'The proof worker could not run.',
}))
vi.mock('../../lib/calibration', async (orig) => {
  const mod = await orig<typeof import('../../lib/calibration')>()
  return { ...mod, recommendedHopHeight: () => 20 }
})

import { finalizeEvent, generateSecretKey, getPublicKey } from 'nostr-tools/pure'
import { coordToXyz, hexToCoord } from 'cyberspace-core'
import { PLANE_WAITS_HOSAKA, PLANE_WAITS_MOVE, PLANE_WAITS_SIGNATURE, PLANE_WAITS_STEP, useCyberspace } from '../useCyberspace'
import { useWalk } from '../useWalk'
import { useToast } from '../useToast'
import { useCalibration } from '../../lib/calibration'
import { hopTemplate, spawnTemplate, type NostrEvent } from '../../lib/events'

const cs = () => useCyberspace.getState()
const said = (): string | null => useToast.getState().toast?.meta ?? null
const planes = (): { shown: number; lined: number; head: number } => ({ shown: cs().anchorPlane, lined: cs().plane, head: cs().headPlane })

beforeEach(async () => {
  posted.length = 0
  useWalk.getState().exit()
  useWalk.setState({ gravity: false })
  const s = cs()
  if (s.spectate) s.endSpectate()
  if (s.exploreIndex !== null) s.explore(null)
  useCyberspace.setState({ cloudPrefs: { ...cs().cloudPrefs, mode: 'off' }, plan: null, cloud: { ...cs().cloud, status: 'idle', quote: null, job: null } })
  await cs().respawn()
  cs().cancel()
  useCalibration.setState({ cantorMsByHeight: undefined })
  useToast.getState().dismiss()
})

describe('the switch waits for a move made for the plane on screen, and says so', () => {
  it('a route paused on a declined signature, its proof kept for RESUME', async () => {
    const was = cs().headPlane
    // What the store keeps after a declined signature on a route (finishProof): the plan paused, the proof awaiting.
    const kept = { type: 'done', id: 1, mode: 'hop', elapsedMs: 1, proofHash: 'aa'.repeat(32), terrainK: 3, lca: { x: 1, y: 0, z: 0 }, totalOps: 1 }
    useCyberspace.setState({ plan: { status: 'paused', message: 'Signature declined: no', awaiting: kept } as never })
    cs().togglePlane()
    expect(planes()).toEqual({ shown: was, lined: was, head: was })
    expect(said()).toBe(PLANE_WAITS_SIGNATURE)
    // Cancelled: free again.
    useCyberspace.setState({ plan: null })
    cs().togglePlane()
    expect(cs().plane).toBe(1 - was)
  })

  // A movement job is a quote for the move, then the job record once bought.
  const QUOTE = { action: 'hop', costMsats: 1000 } as never
  const JOB = { jobId: 'job-p', action: 'hop' } as never
  for (const [status, bought] of [['quoting', false], ['confirm', false], ['awaiting_payment', false], ['paid', false], ['computing', true], ['verifying', true]] as const) {
    it(`a HOSAKA movement job (${status})`, () => {
      const was = cs().headPlane
      useCyberspace.setState({ cloud: { ...cs().cloud, status, quote: bought ? null : QUOTE, job: bought ? JOB : null } })
      cs().togglePlane()
      expect(planes()).toEqual({ shown: was, lined: was, head: was })
      expect(said()).toBe(PLANE_WAITS_HOSAKA)
      useCyberspace.setState({ cloud: { ...cs().cloud, status: 'idle', quote: null, job: null } })
    })
  }

  for (const status of ['funding', 'awaiting_payment'] as const) {
    it(`a balance top-up (${status}) holds nothing: its invoice moves nothing`, () => {
      const was = cs().plane
      useCyberspace.setState({ cloud: { ...cs().cloud, status, quote: null, job: null, invoice: status === 'funding' ? null : { bolt11: 'lnbc1', msats: 100000 } as never, invoiceOpen: status !== 'funding' } })
      cs().togglePlane()
      expect(cs().plane).toBe(1 - was)
      expect(said()).toBeNull()
      useCyberspace.setState({ cloud: { ...cs().cloud, status: 'idle', invoice: null, invoiceOpen: false } })
    })
  }

  it('says it once per press (a key\'s repeat is quiet), and never over a toast that waits for a tap', () => {
    useCyberspace.setState({ cloud: { ...cs().cloud, status: 'computing', job: JOB } })
    cs().togglePlane({ quiet: true })
    expect(said()).toBeNull()
    useToast.getState().show({ label: 'CHAIN', meta: 'Choose which chain to keep.', mark: 'signer', sticky: true })
    cs().togglePlane()
    expect(said()).toBe('Choose which chain to keep.')
    useToast.getState().dismiss()
    cs().togglePlane()
    expect(said()).toBe(PLANE_WAITS_HOSAKA)
    useCyberspace.setState({ cloud: { ...cs().cloud, status: 'idle', job: null } })
  })

  it('a failed HOSAKA job holds nothing', () => {
    const was = cs().headPlane
    useCyberspace.setState({ cloud: { ...cs().cloud, status: 'error' } })
    cs().togglePlane()
    expect(cs().plane).toBe(1 - was)
  })

  it('a HOP proof computing: after this move; then the move lands in the plane it was made for', async () => {
    const was = cs().headPlane
    useCyberspace.setState({ cursor: { ...cs().position, x: cs().position.x + 1n } })
    await cs().commit()
    await vi.waitFor(() => expect(posted).toHaveLength(1))
    cs().togglePlane()
    expect(said()).toBe(PLANE_WAITS_MOVE)
    expect(cs().plane).toBe(was)
    await cs().applyProofMessage({ type: 'done', id: posted[0].id, mode: 'hop', elapsedMs: 5, ...provedFor(posted[0]), terrainK: 3, lca: { x: 1, y: 0, z: 0 }, totalOps: 4 })
    expect(planes()).toEqual({ shown: was, lined: was, head: was })
  })

  it('WALK steps on their way: after this step', () => {
    useWalk.getState().enter()
    useWalk.getState().press('right')
    cs().togglePlane()
    expect(said()).toBe(PLANE_WAITS_STEP)
  })
})

describe('watching someone: a switched view holds until a new head', () => {
  const sk = generateSecretKey()
  const pk = getPublicKey(sk)
  const spawn = finalizeEvent(spawnTemplate(pk, 100), sk)
  function hop(prev: NostrEvent, at: number): NostrEvent {
    const prevC = prev.tags.find((t) => t[0] === 'C')![1]
    const from = coordToXyz(hexToCoord(prevC))
    return finalizeEvent(hopTemplate({
      createdAt: at, genesisId: spawn.id, previousId: prev.id, prevCoordHex: prevC,
      to: { x: from.x + 1n, y: from.y, z: from.z }, plane: from.plane, proofHash: '1'.repeat(64), mn: '0'.repeat(16), mp: '00',
    }), sk)
  }
  const h1 = hop(spawn, 110)
  const h2 = hop(h1, 120)
  const h3 = hop(h2, 130)
  // Someone else's note: an extra event that is no action of the chain.
  const other = finalizeEvent({ kind: 1, created_at: 125, tags: [], content: 'hello' }, generateSecretKey())
  const theirs = coordToXyz(hexToCoord(pk)).plane

  it('the same events, older ones, or extra ones that are not a new head keep it; a new head shows theirs', () => {
    cs().beginSpectate(pk)
    cs().setSpectateChain(pk, [spawn, h1, h2])
    cs().togglePlane()
    expect(cs().anchorPlane).toBe(1 - theirs)
    // A refetch that brings only the older part of the chain first, in another order.
    cs().setSpectateChain(pk, [h2, h1, spawn])
    expect(cs().anchorPlane).toBe(1 - theirs)
    // Extra events that change nothing about where the chain ends.
    cs().setSpectateChain(pk, [spawn, h1, h2, other])
    expect(cs().anchorPlane).toBe(1 - theirs)
    // Their next move.
    cs().setSpectateChain(pk, [spawn, h1, h2, h3])
    expect(cs().anchorPlane).toBe(theirs)
    cs().endSpectate()
  })
})
