/**
 * walkSidestep.test.ts - WALK sidesteps where it would hop above h12
 * (arkinox, RULED 2026-12-06: "since the app already scans h12 passively,
 * maybe hops above h12 should default to sidestep in first person mode").
 *
 * - a WALK step across an h13 line signs a sidestep, down the lanes, and the
 *   chain it leaves passes the app's own checks (spec 8.7.2 Level 1 for the
 *   sidestep, 5.11 for the hops) and reads whole;
 * - a WALK step across an h12 line is still a hop;
 * - a straight walk across the line closes its segment there, so the crossing
 *   is one sidestep and the steps around it stay hops;
 * - HOP across the same h13 line is still a hop, with the machine's own ceiling;
 * - ?diag=1 lists the sidestep as proof:sidestep:h13.
 *
 * The network is blocked: the relays are the offline stand-in, and nothing
 * is sent anywhere.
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

type P = { x: bigint; y: bigint; z: bigint }
const posted: Array<{ id: number; mode: string; from: P; to: P; plane: 0 | 1; prevEventId: string; maxComputeHeight: number }> = []
vi.mock('../../lib/workers', () => ({
  postProof: vi.fn((req: (typeof posted)[number]) => { posted.push(req) }),
  cancelProof: vi.fn(),
  setProofHandler: vi.fn(),
}))
vi.mock('../../lib/calibration', async (orig) => {
  const mod = await orig<typeof import('../../lib/calibration')>()
  // A machine that hops to h20 and sidesteps to h30: WALK still stops its hops at h12.
  return { ...mod, recommendedHopHeight: () => 20, recommendedSidestepHeight: () => 30 }
})
vi.mock('../../lib/relay', async (orig) => {
  const mod = await orig<typeof import('../../lib/relay')>()
  const { offlineRelay } = await import('../../test/offlineRelay')
  return {
    ...mod,
    ...offlineRelay,
    publishMany: vi.fn(async () => { throw new Error('no network in tests') }),
    publish: vi.fn(async () => { throw new Error('no network in tests') }),
    query: vi.fn(async () => []),
    queryAny: vi.fn(async () => []),
  }
})

import { coordToXyz, findLcaHeight, hexToCoord, verifyHopLevel1 } from 'cyberspace-core'
import { useCyberspace } from '../useCyberspace'
import { useWalk } from '../useWalk'
import { useCalibration } from '../../lib/calibration'
import { buildChain, positionHex, type NostrEvent } from '../../lib/events'
import { checkSidestepClaim, sidestepClaimOf } from '../../lib/sidestepLevel1'
import { countLanes } from '../../lib/walkLaneStats'
import { placeSpawn } from '../fixtures/placeSpawn'

const S = () => useCyberspace.getState()
const tag = (e: NostrEvent, name: string): string | undefined => e.tags.find((t) => t[0] === name)?.[1]

function done(req: (typeof posted)[number]) {
  return {
    type: 'done' as const, id: req.id, mode: req.mode as 'hop' | 'sidestep', elapsedMs: 5, ...provedFor(req), terrainK: 3,
    lca: { x: findLcaHeight(req.from.x, req.to.x), y: findLcaHeight(req.from.y, req.to.y), z: findLcaHeight(req.from.z, req.to.z) },
    totalOps: 4, prevEventId: req.prevEventId,
  }
}

/** Answer the proof requests in order as they come, until `n` are answered and the chain has `events` events. */
async function answer(n: number, events: number): Promise<void> {
  for (let i = 0; i < n; i++) {
    await vi.waitFor(() => expect(posted.length).toBeGreaterThan(i), { timeout: 5000 })
    await S().applyProofMessage(done(posted[i]))
  }
  await vi.waitFor(() => expect(S().events).toHaveLength(events), { timeout: 5000 })
}

/** Which axis, and which way, a press of 'right' walks in this view: read off one press, then dropped unproved. */
function rightPress(): { axis: 'x' | 'y' | 'z'; dir: 1n | -1n } {
  useWalk.getState().enter()
  const start = { ...S().position }
  useWalk.getState().press('right')
  const end = useWalk.getState().open!.end
  useWalk.getState().exit()
  for (const axis of ['x', 'y', 'z'] as const) if (end[axis] !== start[axis]) return { axis, dir: end[axis] > start[axis] ? 1n : -1n }
  throw new Error('the press did not move')
}

/** The leaf touching the wall at height `h` on `axis`, going `dir`, in the aligned block of 2^h you stand in (spec 6.3). */
function wallLeaf(at: P, axis: 'x' | 'y' | 'z', dir: 1n | -1n, h: number): P {
  const block = (at[axis] >> BigInt(h)) << BigInt(h)
  const half = 1n << BigInt(h - 1)
  return { ...at, [axis]: dir > 0n ? block + half - 1n : block + half }
}

/** HOP to `to` (cursor, COMMIT) and land it: a real hop proof, checked by the store. */
async function hopTo(to: P): Promise<void> {
  const before = posted.length
  const events = S().events.length
  useCyberspace.setState({ cursor: { ...to } })
  await S().commit()
  await vi.waitFor(() => expect(posted.length).toBe(before + 1), { timeout: 5000 })
  expect(posted[before].mode).toBe('hop')
  await S().applyProofMessage(done(posted[before]))
  await vi.waitFor(() => expect(S().events).toHaveLength(events + 1), { timeout: 5000 })
  posted.length = 0
}

/** Every move on the chain passes the check every reader makes of it: Level 1 of each hop (5.11) and each sidestep (8.7.2). */
function chainChecks(events: NostrEvent[]): string[] {
  const fails: string[] = []
  for (let i = 1; i < events.length; i++) {
    const e = events[i]
    const prev = events[i - 1]
    const fromHex = tag(e, 'c')!
    const to = coordToXyz(hexToCoord(tag(e, 'C')!))
    const pos = { x: to.x, y: to.y, z: to.z }
    if (tag(e, 'A') === 'sidestep') {
      const claim = sidestepClaimOf(e, fromHex, pos, to.plane, prev.id)
      fails.push(...(Array.isArray(claim) ? claim : checkSidestepClaim(claim)).map((f) => `${i}: ${f}`))
    } else if (tag(e, 'A') === 'hop') {
      const from = coordToXyz(hexToCoord(fromHex))
      fails.push(...verifyHopLevel1({
        from, to, previousEventIdHex: prev.id, proof: tag(e, 'proof'), nonce: tag(e, 'mn'), openings: tag(e, 'mp'), eventId: e.id, grandfathered: new Set(),
      }).map((f) => `${i}: ${f}`))
    }
  }
  return fails
}

describe('WALK sidesteps above h12', () => {
  let right: { axis: 'x' | 'y' | 'z'; dir: 1n | -1n }

  beforeEach(async () => {
    posted.length = 0
    useWalk.getState().exit()
    useCyberspace.setState({ cloudPrefs: { ...S().cloudPrefs, mode: 'off' }, scaleExp: 0 })
    await S().respawn()
    S().cancel()
    await placeSpawn()
    useCalibration.setState({ cantorMsByHeight: undefined })
    right = rightPress()
    posted.length = 0
  })

  it('a step across an h13 line signs one sidestep, down the lanes, and the chain passes the app\'s own checks', async () => {
    const wall = wallLeaf(S().position, right.axis, right.dir, 13)
    await hopTo(wall)
    const counting = countLanes()
    counting.take()
    useWalk.getState().enter()
    useWalk.getState().press('right')
    const past = { ...wall, [right.axis]: wall[right.axis] + right.dir }
    expect(useWalk.getState().open!.end).toEqual(past)
    useWalk.getState().settle()
    await answer(1, 3)

    expect(posted).toHaveLength(1)
    expect(posted[0]).toMatchObject({ mode: 'sidestep', from: wall, to: past })
    const s = S()
    const e = s.events[s.events.length - 1]
    expect(tag(e, 'A')).toBe('sidestep')
    expect(tag(e, `h${right.axis}`)).toBe('13')
    expect(tag(e, 'C')).toBe(positionHex(past, s.headPlane))
    expect(s.position).toEqual(past)
    expect(s.chain.sidesteps).toBe(1)
    // Every move verifies, and the chain reads whole to where the walk landed.
    expect(chainChecks(s.events)).toEqual([])
    expect(buildChain(s.events).at(-1)?.position).toEqual(past)
    // ?diag=1's walk table says it was a sidestep, and of what height.
    expect(counting.take().get('proof:sidestep:h13')).toMatchObject({ n: 1 })
  })

  it('a step across an h12 line is still a hop', async () => {
    const wall = wallLeaf(S().position, right.axis, right.dir, 12)
    await hopTo(wall)
    useWalk.getState().enter()
    useWalk.getState().press('right')
    useWalk.getState().settle()
    await answer(1, 3)
    expect(posted[0].mode).toBe('hop')
    const e = S().events[S().events.length - 1]
    expect(tag(e, 'A')).toBe('hop')
    expect(chainChecks(S().events)).toEqual([])
  })

  it('a straight walk across the line closes its segment at the wall: hop, sidestep, hop', async () => {
    const wall = wallLeaf(S().position, right.axis, right.dir, 13)
    const start = { ...wall, [right.axis]: wall[right.axis] - 2n * right.dir }
    await hopTo(start)
    useWalk.getState().enter()
    for (let i = 0; i < 4; i++) useWalk.getState().press('right')
    useWalk.getState().settle()
    await answer(3, 5)
    expect(posted.map((p) => p.mode)).toEqual(['hop', 'sidestep', 'hop'])
    expect(posted[1].from).toEqual(wall)
    const end = { ...wall, [right.axis]: wall[right.axis] + 2n * right.dir }
    expect(S().position).toEqual(end)
    expect(S().events.slice(2).map((e) => tag(e, 'A'))).toEqual(['hop', 'sidestep', 'hop'])
    expect(chainChecks(S().events)).toEqual([])
  })

  it('HOP across the same h13 line is unchanged: a hop, with the machine\'s own ceiling', async () => {
    const wall = wallLeaf(S().position, right.axis, right.dir, 13)
    await hopTo(wall)
    const past = { ...wall, [right.axis]: wall[right.axis] + right.dir }
    useCyberspace.setState({ cursor: past })
    await S().commit()
    await vi.waitFor(() => expect(posted).toHaveLength(1))
    expect(posted[0]).toMatchObject({ mode: 'hop', from: wall, to: past, maxComputeHeight: 20 })
    await S().applyProofMessage(done(posted[0]))
    await vi.waitFor(() => expect(S().events).toHaveLength(3))
    expect(tag(S().events[2], 'A')).toBe('hop')
    expect(chainChecks(S().events)).toEqual([])
  })

  it('HOP across an h17 line is still asked as a hop', async () => {
    const at = S().position
    // Bit 16 flipped: a hop of exactly h17 on that axis. Asked, never landed.
    const across = { ...at, [right.axis]: at[right.axis] ^ (1n << 16n) }
    expect(findLcaHeight(at[right.axis], across[right.axis])).toBe(17)
    useCyberspace.setState({ cursor: across })
    await S().commit()
    await vi.waitFor(() => expect(posted).toHaveLength(1))
    expect(posted[0]).toMatchObject({ mode: 'hop', to: across, maxComputeHeight: 20 })
    S().cancel()
  })
})
