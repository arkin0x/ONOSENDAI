/**
 * walkPlaneSwitch.test.ts - a plane switch is only for looking (owner,
 * 2026-11-29, ruling B: "I dont want switching a plane to publish a move
 * ever. it should just be for looking; next action publishes the correct
 * plane as displayed").
 *
 * - Nothing is queued, proved, signed or published by a switch, in HOP or in WALK.
 * - The next walk step goes to the plane on screen, so once it lands your
 *   head's plane is the plane on screen.
 * - WALK holds a switch while steps it planned on the plane on screen are on
 *   their way (an open segment, a queue, a step in flight), as a proof holds
 *   it: they land where they were planned. (The fall in the air is held too:
 *   walkPlaneSwitchGravity.test.ts.)
 * - A walk step that was not sent because the plane changed says so, not that
 *   it did not land.
 * - Watching someone, or in history, the switch shows the other plane at the
 *   same spot (owner, 2026-11-29: "why cant we switch while watching someone
 *   or in their chain history? that may be useful"): scrubbing history goes
 *   back to each action's own plane, a watched player's new move to theirs,
 *   and leaving the view to the plane you have lined up.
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

const posted: Array<{ id: number; mode: string; from: { x: bigint; y: bigint; z: bigint }; to: { x: bigint; y: bigint; z: bigint }; plane: 0 | 1; maxComputeHeight: number }> = []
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
import { AIM_CHANGED_MESSAGE, useCyberspace } from '../useCyberspace'
import { WALK_AIM_CHANGED_MESSAGE, useWalk } from '../useWalk'
import { useCalibration } from '../../lib/calibration'
import { hopTemplate, spawnTemplate, type NostrEvent } from '../../lib/events'

const cs = () => useCyberspace.getState()

function done(req: (typeof posted)[number]) {
  return { type: 'done' as const, id: req.id, mode: req.mode as 'hop' | 'sidestep', elapsedMs: 5, ...provedFor(req), terrainK: 3, lca: { x: 1, y: 0, z: 0 }, totalOps: 4 }
}

/** Land the newest proof. */
async function land(): Promise<void> {
  await cs().applyProofMessage(done(posted[posted.length - 1]))
}

/** The plane on screen, the one lined up, and the one you are in. */
const planes = (): { shown: number; lined: number; head: number } => ({ shown: cs().anchorPlane, lined: cs().plane, head: cs().headPlane })

beforeEach(async () => {
  posted.length = 0
  useWalk.getState().exit()
  useWalk.setState({ gravity: false })
  const s = cs()
  if (s.spectate) s.endSpectate()
  if (s.exploreIndex !== null) s.explore(null)
  useCyberspace.setState({ cloudPrefs: { ...cs().cloudPrefs, mode: 'off' } })
  await cs().respawn()
  cs().cancel()
  useCalibration.setState({ cantorMsByHeight: undefined })
})

describe('a plane switch publishes nothing', () => {
  it('in HOP: the scene switches; nothing is proved or signed, and your head stays', async () => {
    const was = cs().headPlane
    const events = cs().events.length
    for (let i = 0; i < 5; i++) cs().togglePlane()
    await new Promise((r) => setTimeout(r, 20))
    expect(planes()).toEqual({ shown: 1 - was, lined: 1 - was, head: was })
    expect(posted).toHaveLength(0)
    expect(cs().events).toHaveLength(events)
  })

  it('in WALK: nothing queued, nothing proved; the next step goes to the plane on screen and lands you there', async () => {
    useWalk.getState().enter()
    const was = cs().headPlane
    const events = cs().events.length
    cs().togglePlane()
    await new Promise((r) => setTimeout(r, 20))
    expect(useWalk.getState().queue).toEqual([])
    expect(posted).toHaveLength(0)
    expect(cs().events).toHaveLength(events)
    expect(planes()).toEqual({ shown: 1 - was, lined: 1 - was, head: was })

    useWalk.getState().press('right')
    useWalk.getState().settle()
    await vi.waitFor(() => expect(posted).toHaveLength(1))
    expect(posted[0].plane).toBe(1 - was)
    await land()
    await vi.waitFor(() => expect(useWalk.getState().behind).toBe(0))
    expect(planes()).toEqual({ shown: 1 - was, lined: 1 - was, head: 1 - was })
    expect(cs().events).toHaveLength(events + 1)
  })

  it('switched and switched back before a step: the step lands in the plane on screen, the one you were in', async () => {
    useWalk.getState().enter()
    const was = cs().headPlane
    cs().togglePlane()
    cs().togglePlane()
    useWalk.getState().press('right')
    useWalk.getState().settle()
    await vi.waitFor(() => expect(posted).toHaveLength(1))
    expect(posted[0].plane).toBe(was)
    await land()
    expect(planes()).toEqual({ shown: was, lined: was, head: was })
  })
})

describe('WALK holds a switch while planned steps are on their way', () => {
  beforeEach(() => { useWalk.getState().enter() })

  it('an open segment: the switch waits; once the step lands it goes through', async () => {
    const was = cs().headPlane
    useWalk.getState().press('right')
    cs().togglePlane()
    expect(planes()).toEqual({ shown: was, lined: was, head: was })
    useWalk.getState().settle()
    await vi.waitFor(() => expect(posted).toHaveLength(1))
    // Queued and proving: still held.
    cs().togglePlane()
    expect(cs().anchorPlane).toBe(was)
    expect(posted[0].plane).toBe(was)
    await land()
    await vi.waitFor(() => expect(useWalk.getState().behind).toBe(0))
    expect(planes()).toEqual({ shown: was, lined: was, head: was })
    cs().togglePlane()
    expect(planes()).toEqual({ shown: 1 - was, lined: 1 - was, head: was })
  })

  it('a step not sent because the plane changed says so, not that it did not land', async () => {
    const target = { ...cs().position, x: cs().position.x + 1n }
    useWalk.setState({ queue: [target], running: target, behind: 1 })
    useCyberspace.setState({ proof: { ...cs().proof, status: 'infeasible', message: AIM_CHANGED_MESSAGE } })
    await vi.waitFor(() => expect(useWalk.getState().running).toBeNull())
    expect(cs().proof.message).toBe(WALK_AIM_CHANGED_MESSAGE)
  })
})

describe('watching someone and history: the switch is the view\'s alone', () => {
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
  const theirs = coordToXyz(hexToCoord(pk)).plane

  it('watching: the other plane at the same spot; a fetch with nothing new keeps it, their next move shows theirs, leaving shows yours', () => {
    const lined = cs().plane
    cs().beginSpectate(pk)
    cs().setSpectateChain(pk, [spawn, h1])
    expect(cs().anchorPlane).toBe(theirs)
    const at = { ...cs().anchor }
    cs().togglePlane()
    expect(cs().anchorPlane).toBe(1 - theirs)
    expect(cs().anchor).toEqual(at)
    expect(cs().plane).toBe(lined)
    cs().setSpectateChain(pk, [spawn, h1])
    expect(cs().anchorPlane).toBe(1 - theirs)
    cs().setSpectateChain(pk, [spawn, h1, h2])
    expect(cs().anchorPlane).toBe(theirs)
    cs().togglePlane()
    cs().endSpectate()
    expect(planes()).toEqual({ shown: lined, lined, head: cs().headPlane })
    expect(posted).toHaveLength(0)
  })

  it('their history: the switch shows the other plane; scrubbing goes back to each action\'s own plane', () => {
    cs().beginSpectate(pk)
    cs().setSpectateChain(pk, [spawn, h1, h2])
    cs().explore(0)
    cs().togglePlane()
    expect(cs().anchorPlane).toBe(1 - theirs)
    cs().exploreStep(1)
    expect(cs().exploreIndex).toBe(1)
    expect(cs().anchorPlane).toBe(theirs)
    cs().endSpectate()
  })

  it('your own history: the switch flips the view and back; leaving it shows the plane you have lined up', async () => {
    useWalk.getState().enter()
    useWalk.getState().press('right')
    useWalk.getState().settle()
    await vi.waitFor(() => expect(posted).toHaveLength(1))
    await land()
    useWalk.getState().exit()
    const lined = cs().plane
    cs().explore(0)
    const own = cs().anchorPlane
    cs().togglePlane()
    expect(cs().anchorPlane).toBe(1 - own)
    cs().togglePlane()
    expect(cs().anchorPlane).toBe(own)
    cs().togglePlane()
    expect(cs().plane).toBe(lined)
    cs().explore(null)
    expect(planes()).toEqual({ shown: lined, lined, head: cs().headPlane })
    expect(posted).toHaveLength(1)
  })
})
