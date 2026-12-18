/**
 * walkAnchoring.test.ts - movement anchoring in the walk store (arkinox,
 * RULED 2026-12-18, D1 and D3; lib/walkAnchor.ts, store/useWalk.ts):
 *
 * - a walk publishes when it stops, every ANCHOR_EVERY_MS while it keeps
 *   moving, and where the line from the last published point would cross a
 *   wall, anchoring at the last point that line still reached clear;
 * - every published hop is clear of every wall (DECK-0003 §1.12), affordable,
 *   on one whole chain, each proved from where the one before it landed;
 * - a jump closes the walk where it leaves the floor, and lands in one hop;
 * - a mode switch out of WALK is made at once, every time (#1202): the open
 *   segment closes where you stood and lands behind the switch (THE DRAIN),
 *   kept as THE TAIL until it has; a drain that does not finish, WALK
 *   entered again, an identity switched or logged out of, and a page put
 *   away keep what is owed for the next WALK on the same chain; BOARD waits
 *   for it inside its own press (flushWalk).
 */
import { provedFor } from '../fixtures/provedHop'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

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

const posted: Array<{ id: number; mode: string; from: { x: bigint; y: bigint; z: bigint }; to: { x: bigint; y: bigint; z: bigint } }> = []
vi.mock('../../lib/workers', () => ({
  postProof: vi.fn((req: (typeof posted)[number]) => { posted.push(req) }),
  cancelProof: vi.fn(),
  setProofHandler: vi.fn(),
}))
vi.mock('../../lib/calibration', async (orig) => {
  const mod = await orig<typeof import('../../lib/calibration')>()
  return { ...mod, recommendedHopHeight: () => 40 }
})
vi.mock('../../lib/relay', async (orig) => {
  const mod = await orig<typeof import('../../lib/relay')>()
  const { offlineRelay } = await import('../../test/offlineRelay')
  return { ...mod, ...offlineRelay, publishMany: vi.fn(async () => ({ ok: true })), query: vi.fn(async () => []), queryAny: vi.fn(async () => []) }
})

import { newShard, type ShardModel } from 'sno-core/shards'
import { ownStand, useCyberspace } from '../useCyberspace'
import { avatarInBuild } from '../../lib/buildCursor'
import { tickFall, useWalk } from '../useWalk'
import { useShards, type WorldItem } from '../useShards'
import { useWorkshop } from '../useWorkshop'
import { clearWalls, sightLine, wallItemsAt, wallsBuilt } from '../walkWalls'
import { TAIL_KEY, WALK_SETTLE_MS, flushOnHide, flushWalk, segmentAffordable, walkDraining, walkUnlanded } from '../useWalk'
import { useToast } from '../useToast'
import { ANCHOR_EVERY_MS } from '../../lib/walkAnchor'
import { currentPadMode, switchMode } from '../padMode'
import { resetFluid, tickFluid } from '../walkFluid'
import { useFluidWalk } from '../fluidSwitch'
import { walkFacing } from '../../lib/walkEye'
import { useCalibration } from '../../lib/calibration'
import { withConstrain } from '../../lib/walkConstrain'
import { resetWalkClock } from '../../lib/stallDt'
import { buildChain, firstBreak } from '../../lib/events'
import { canonicalQuaternion, type Position, type ViewAxes } from '../../lib/space'
import { walkKeyDown, walkKeyUp, walkKeysReleased } from '../../hooks/useKeyboard'

const AXES: ViewAxes = { right: { axis: 'x', dir: 1 }, up: { axis: 'y', dir: 1 }, out: { axis: 'z', dir: 1 } }
const worldItemsOriginal = useShards.getState().worldItems
type V3 = [number, number, number]

function boxes(name: string, list: Array<[V3, V3]>): ShardModel {
  const vertices: ShardModel['vertices'] = []
  const faces: Array<[number, number, number]> = []
  for (const [lo, hi] of list) {
    const base = vertices.length
    for (const x of [lo[0], hi[0]]) for (const y of [lo[1], hi[1]]) for (const z of [lo[2], hi[2]]) vertices.push({ p: [x, y, z], c: [1, 1, 1] })
    for (const [a, b, c, d] of [[0, 1, 3, 2], [4, 6, 7, 5], [0, 4, 5, 1], [2, 3, 7, 6], [0, 2, 6, 4], [1, 5, 7, 3]]) faces.push([base + a, base + b, base + c], [base + a, base + c, base + d])
  }
  return withConstrain({ ...newShard(name), mode: 'solid', vertices, faces }, 'all')
}

function world(start: Position, ...placed: Array<[ShardModel, V3]>): WorldItem[] {
  const plane = useCyberspace.getState().plane as WorldItem['plane']
  const items: WorldItem[] = placed.map(([shard, o], n) => ({ key: `w${n}-${shard.id}`, type: 'shard', at: { x: start.x + BigInt(o[0]), y: start.y + BigInt(o[1]), z: start.z + BigInt(o[2]) }, plane, height: 84, mine: false, shard }))
  useShards.setState({ worldItems: () => items })
  return items
}

function done(req: (typeof posted)[number]) {
  return { type: 'done' as const, id: req.id, mode: req.mode as 'hop' | 'sidestep', elapsedMs: 5, ...provedFor(req), terrainK: 3, lca: { x: 1, y: 0, z: 0 }, totalOps: 4 }
}

let clock = 1_000_000
function frame(ms = 16): void {
  clock += ms
  vi.advanceTimersByTime(ms)
  tickFluid(clock)
  tickFall(clock)
}
const key = (code: string) => ({ code, ctrlKey: false, shiftKey: false, altKey: false, metaKey: false, preventDefault: () => {} })
function face(deg: number): void {
  const r = (deg * Math.PI) / 180
  walkFacing.forward = { x: Math.sin(r), y: 0, z: -Math.cos(r) }
  walkFacing.right = { x: Math.cos(r), y: 0, z: Math.sin(r) }
  walkFacing.valid = true
}

let start: Position
beforeEach(async () => {
  posted.length = 0
  vi.spyOn(performance, 'now').mockImplementation(() => clock)
  walkKeysReleased()
  useWalk.getState().exit()
  useFluidWalk.setState({ on: true, paused: false, resumedAt: 0 })
  useShards.setState({ worldItems: worldItemsOriginal })
  useWorkshop.setState({ open: false })
  clearWalls()
  useCyberspace.setState({ cloudPrefs: { ...useCyberspace.getState().cloudPrefs, mode: 'off' }, scaleExp: 0, view: canonicalQuaternion() })
  await useCyberspace.getState().respawn()
  useCyberspace.getState().cancel()
  useCalibration.setState({ cantorMsByHeight: undefined })
  start = { ...useCyberspace.getState().position }
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval'] })
  resetFluid()
  resetWalkClock()
  face(0)
})

afterEach(() => {
  resetWalkClock()
  walkKeysReleased()
  useWalk.getState().exit()
  useFluidWalk.setState({ on: false })
  walkFacing.valid = false
  resetFluid()
  vi.useRealTimers()
  vi.restoreAllMocks()
})


/** Hold W, facing `deg`, for `ms`. */
function walkFor(ms: number, deg: number): void {
  face(deg)
  for (let t = 0; t < ms; t += 16) frame(16)
}

/** Land every proof asked, in order, until the walk owes nothing. */
async function landAll(): Promise<number> {
  let landed = useCyberspace.getState().events.length - 1
  for (let n = 0; n < 400; n++) {
    frame(50)
    await Promise.resolve(); await Promise.resolve()
    const w = useWalk.getState()
    if (landed < posted.length) { await useCyberspace.getState().applyProofMessage(done(posted[landed])); landed++; await vi.waitFor(() => undefined) }
    else if (w.queue.length === 0 && w.open === null && w.running === null && w.handed === 0) break
  }
  return landed
}

/** Every hop proved so far: clear of every wall, affordable, each from where the last ended; and the chain whole. */
function hopsHold(): void {
  const plane = useCyberspace.getState().plane
  const items = wallItemsAt(plane, start)
  let from = start
  for (const p of posted) {
    expect(p.from).toEqual(from)
    expect(sightLine(p.from, p.to, items)).toBeNull()
    expect(segmentAffordable(p.from, p.to, plane)).toBe(true)
    from = p.to
  }
  expect(firstBreak(buildChain(useCyberspace.getState().events, useCyberspace.getState().identity.pubkey))).toBeNull()
}

const rel = (p: Position): V3 => [Number(p.x - start.x), Number(p.y - start.y), Number(p.z - start.z)]

async function enter(shards: Array<[V3, V3]>): Promise<void> {
  world(start, [boxes('Room', shards), [0, -1, 0]])
  useWalk.getState().setGravity(true)
  useWalk.getState().enter()
  useCyberspace.setState({ screenAxes: AXES })
  frame(16)
  await wallsBuilt()
}

const FLOOR: [V3, V3] = [[-120, -1, -120], [120, 0, 120]]

describe('when a walk publishes', () => {
  it('a walk that keeps moving and meets no wall is one segment, turns and all, until ANCHOR_EVERY_MS', async () => {
    await enter([FLOOR])
    walkKeyDown(key('KeyW'))
    for (let k = 0; k < 6; k++) walkFor(1_000, k % 2 ? 60 : -30)
    expect(useWalk.getState().queue).toEqual([])
    expect(posted).toHaveLength(0)
    expect(useWalk.getState().open!.from).toEqual(start)
    walkFor(ANCHOR_EVERY_MS - 6_000 + 200, 0)
    // Past ten seconds: the segment closed where the walker was, and the next began there.
    await Promise.resolve(); await Promise.resolve()
    const w = useWalk.getState()
    expect(w.queue.length + posted.length).toBe(1)
    expect(w.open!.from).toEqual(posted[0]?.to ?? w.queue[0])
    walkKeyUp('KeyW')
    await landAll()
    expect(useCyberspace.getState().events).toHaveLength(3)
    hopsHold()
  })

  it('a stop publishes: the segment closes after WALK_SETTLE_MS still', async () => {
    await enter([FLOOR])
    walkKeyDown(key('KeyW'))
    walkFor(1_500, 0)
    expect(useWalk.getState().open).not.toBeNull()
    walkKeyUp('KeyW')
    // The walker slows to rest, then stands still WALK_SETTLE_MS.
    for (let t = 0; t < 1_000 + WALK_SETTLE_MS; t += 16) frame(16)
    expect(useWalk.getState().open).toBeNull()
    await landAll()
    expect(useCyberspace.getState().position).toEqual(useCyberspace.getState().cursor)
    expect(useCyberspace.getState().events).toHaveLength(2)
    hopsHold()
  })

  it('round a pillar: anchored before the line would cross it, never through it', async () => {
    // A pillar to the right of the way ahead: walk past it, then turn right behind it.
    const pillar: [V3, V3] = [[2, 0, -8], [5, 4, -4]]
    await enter([FLOOR, pillar])
    walkKeyDown(key('KeyW'))
    face(0)
    for (let t = 0; t < 10_000 && rel(useCyberspace.getState().cursor)[2] > -11; t += 16) frame(16)
    face(90)
    for (let t = 0; t < 10_000 && rel(useCyberspace.getState().cursor)[0] < 8; t += 16) frame(16)
    walkKeyUp('KeyW')
    const end = { ...useCyberspace.getState().cursor }
    expect(rel(end)[0]).toBeGreaterThanOrEqual(8)
    // Straight from the start to here goes through the pillar: there is an anchor on the way.
    expect(sightLine(start, end, wallItemsAt(useCyberspace.getState().plane, start))).not.toBeNull()
    await landAll()
    expect(posted.length).toBeGreaterThanOrEqual(2)
    expect(posted.length).toBeLessThanOrEqual(3)
    expect(useCyberspace.getState().position).toEqual(end)
    hopsHold()
  })

  it('a jump: the walk to it closes where it leaves the floor, and the landing is one hop from there', async () => {
    await enter([FLOOR])
    walkKeyDown(key('KeyW'))
    walkFor(1_200, 0)
    walkKeyDown(key('Space'))
    walkKeyUp('Space')
    walkFor(1_500, 0)
    walkKeyUp('KeyW')
    await landAll()
    // The walk to the jump, the landing, and the walk on from it after a stop.
    expect(useCyberspace.getState().events.length).toBeLessThanOrEqual(4)
    expect(useCyberspace.getState().position).toEqual(useCyberspace.getState().cursor)
    hopsHold()
  })
})

describe('nothing walked is lost on the way out', () => {
  /** Walk a little and let go, the open segment still open. Where you stand. */
  async function walkAndStand(): Promise<Position> {
    await enter([FLOOR])
    walkKeyDown(key('KeyW'))
    walkFor(1_500, 0)
    walkKeyUp('KeyW')
    for (let t = 0; t < 300; t += 16) frame(16)
    expect(useWalk.getState().open).not.toBeNull()
    expect(walkUnlanded()).toBe(true)
    expect(posted).toHaveLength(0)
    return { ...useCyberspace.getState().cursor }
  }

  it('a mode switch out of WALK is made at once, and the open segment lands behind it, with no word', async () => {
    const here = await walkAndStand()
    useToast.setState({ toast: null })
    switchMode('hop')
    // At once: out of WALK, in HOP, before anything is proved.
    expect(useCyberspace.getState().walking).toBe(false)
    expect(currentPadMode()).toBe('hop')
    expect(walkDraining()).toBe(true)
    // Kept on this device until it lands.
    expect(JSON.parse(localStorage.getItem(TAIL_KEY)!).targets).toHaveLength(1)
    await vi.waitFor(() => expect(posted).toHaveLength(1))
    expect(posted[0].from).toEqual(start)
    expect(posted[0].to).toEqual(here)
    await useCyberspace.getState().applyProofMessage(done(posted[0]))
    await vi.waitFor(() => expect(useCyberspace.getState().position).toEqual(here))
    await vi.waitFor(() => expect(walkDraining()).toBe(false))
    expect(currentPadMode()).toBe('hop')
    // HOP aims from where you stand, nothing is lined up, and nothing was said.
    expect(useCyberspace.getState().cursor).toEqual(here)
    expect(localStorage.getItem(TAIL_KEY)).toBeNull()
    expect(useToast.getState().toast).toBeNull()
    hopsHold()
  })

  it('your own screen keeps you where you stood: drawn there at the switch, and nothing moves when it lands', async () => {
    const here = await walkAndStand()
    const drawn = (): Position => {
      const s = useCyberspace.getState()
      // Out of WALK your avatar is drawn at the scene's anchor (scene/Avatar.tsx), the camera centred on the cursor.
      return s.anchor
    }
    switchMode('hop')
    expect(useCyberspace.getState().walking).toBe(false)
    expect(useCyberspace.getState().position).toEqual(start)
    expect(drawn()).toEqual(here)
    expect(useCyberspace.getState().cursor).toEqual(here)
    expect(ownStand(useCyberspace.getState())).toEqual(here)
    expect(useCyberspace.getState().standing).toEqual(here)
    await vi.waitFor(() => expect(posted).toHaveLength(1))
    // While it proves: still there, every frame.
    for (let t = 0; t < 300; t += 50) { frame(50); await Promise.resolve(); expect(drawn()).toEqual(here) }
    await useCyberspace.getState().applyProofMessage(done(posted[0]))
    await vi.waitFor(() => expect(useCyberspace.getState().position).toEqual(here))
    await vi.waitFor(() => expect(walkDraining()).toBe(false))
    expect(drawn()).toEqual(here)
    expect(useCyberspace.getState().cursor).toEqual(here)
    expect(useCyberspace.getState().standing).toBeNull()
    expect(ownStand(useCyberspace.getState())).toEqual(here)
  })

  it('out of WALK into VIEW, it waits until you are back at your head, then lands', async () => {
    const here = await walkAndStand()
    switchMode('view')
    expect(useCyberspace.getState().walking).toBe(false)
    expect(currentPadMode()).toBe('view')
    // VIEW looks from where you stood, and draws you there.
    expect(useCyberspace.getState().focus?.position).toEqual(here)
    expect(avatarInBuild(useCyberspace.getState(), null)?.position).toEqual(here)
    for (let t = 0; t < 500; t += 50) { frame(50); await Promise.resolve() }
    expect(posted).toHaveLength(0)
    expect(walkDraining()).toBe(true)
    switchMode('hop')
    // Home from VIEW is where you stood, not the chain head behind it.
    expect(useCyberspace.getState().anchor).toEqual(here)
    await vi.waitFor(() => expect(posted).toHaveLength(1))
    await useCyberspace.getState().applyProofMessage(done(posted[0]))
    await vi.waitFor(() => expect(useCyberspace.getState().position).toEqual(here))
    await vi.waitFor(() => expect(walkDraining()).toBe(false))
    expect(localStorage.getItem(TAIL_KEY)).toBeNull()
  })

  it('pressed twice, a way out is still at once each time: nothing waits on the anchor', async () => {
    const here = await walkAndStand()
    switchMode('hop')
    expect(useCyberspace.getState().walking).toBe(false)
    switchMode('walk')
    expect(useCyberspace.getState().walking).toBe(true)
    switchMode('hop')
    expect(useCyberspace.getState().walking).toBe(false)
    expect(currentPadMode()).toBe('hop')
    // The walk's anchor still lands, once.
    await vi.waitFor(() => expect(posted.length).toBeGreaterThan(0))
    await useCyberspace.getState().applyProofMessage(done(posted[posted.length - 1]))
    await vi.waitFor(() => expect(useCyberspace.getState().position).toEqual(here))
    expect(useCyberspace.getState().events).toHaveLength(2)
  })

  it('WALK entered again while it lands takes over what is owed (the tail)', async () => {
    const here = await walkAndStand()
    switchMode('hop')
    await vi.waitFor(() => expect(posted).toHaveLength(1))
    posted.length = 0
    useWalk.getState().enter()
    expect(walkDraining()).toBe(false)
    expect(useWalk.getState().queue).toEqual([here])
    await landAll()
    expect(useCyberspace.getState().position).toEqual(here)
    expect(useCyberspace.getState().events).toHaveLength(2)
    expect(localStorage.getItem(TAIL_KEY)).toBeNull()
  })

  it('a drain step that does not land keeps what is owed; the next WALK on the chain lands it', async () => {
    const here = await walkAndStand()
    switchMode('hop')
    await vi.waitFor(() => expect(posted).toHaveLength(1))
    // Cancelled (X, a declined signature): nothing lands, and nothing is said.
    useCyberspace.getState().cancel()
    await vi.waitFor(() => expect(walkDraining()).toBe(false))
    expect(useCyberspace.getState().position).toEqual(start)
    expect(localStorage.getItem(TAIL_KEY)).not.toBeNull()
    // Not on the chain: your own screen goes back to where the chain has you.
    expect(useCyberspace.getState().standing).toBeNull()
    expect(useCyberspace.getState().anchor).toEqual(start)
    posted.length = 0
    useWalk.getState().enter()
    expect(useWalk.getState().queue).toEqual([here])
    await landAll()
    expect(useCyberspace.getState().position).toEqual(here)
  })

  it('an identity switched or logged out of keeps what its walk owed under its own key, and waits on nothing', async () => {
    await walkAndStand()
    const mine = useCyberspace.getState().identity
    useCyberspace.setState({ identity: { pubkey: 'b'.repeat(64), npub: 'npub1other' } })
    const kept = JSON.parse(localStorage.getItem(TAIL_KEY)!)
    expect(kept.pubkey).toBe(mine.pubkey)
    expect(kept.targets).toHaveLength(1)
    expect(useWalk.getState().open).toBeNull()
    // Another key's WALK leaves it alone.
    useWalk.getState().exit()
    useWalk.getState().enter()
    expect(useWalk.getState().queue).toEqual([])
    expect(localStorage.getItem(TAIL_KEY)).not.toBeNull()
    useWalk.getState().exit()
    useCyberspace.setState({ identity: mine })
    localStorage.removeItem(TAIL_KEY)
  })

  it('flushWalk (BOARD) closes the open segment and resolves once it has landed; after a switch, once the drain has', async () => {
    let here = await walkAndStand()
    let done1: boolean | null = null
    void flushWalk().then((v) => { done1 = v })
    expect(useWalk.getState().open).toBeNull()
    await vi.waitFor(() => expect(posted.length).toBeGreaterThan(0))
    await landAll()
    await vi.waitFor(() => expect(done1).toBe(true))
    expect(useCyberspace.getState().position).toEqual(here)
    // Nothing owed: at once.
    await expect(flushWalk()).resolves.toBe(true)
    // Out of WALK with the drain landing: BOARD waits for it.
    walkKeyDown(key('KeyW'))
    walkFor(1_500, 0)
    walkKeyUp('KeyW')
    for (let t = 0; t < 300; t += 16) frame(16)
    here = { ...useCyberspace.getState().cursor }
    const n = posted.length
    switchMode('hop')
    let done2: boolean | null = null
    void flushWalk().then((v) => { done2 = v })
    await vi.waitFor(() => expect(posted.length).toBe(n + 1))
    expect(done2).toBeNull()
    await useCyberspace.getState().applyProofMessage(done(posted[n]))
    await vi.waitFor(() => expect(done2).toBe(true))
    expect(useCyberspace.getState().position).toEqual(here)
  })

  it('a page put away closes the segment and keeps what it owes; closed before it landed, the next WALK on the chain lands it', async () => {
    await enter([FLOOR])
    walkKeyDown(key('KeyW'))
    walkFor(1_500, 30)
    walkKeyUp('KeyW')
    const here = { ...useCyberspace.getState().cursor }
    flushOnHide()
    expect(useWalk.getState().open).toBeNull()
    expect(localStorage.getItem(TAIL_KEY)).not.toBeNull()
    // The page closes before the proof lands: nothing published, and nothing of this page runs again (a STOP or a
    // way out would let the tail go, as it lets the walk go; a closed page runs neither).
    const kept = localStorage.getItem(TAIL_KEY)!
    walkKeysReleased()
    useWalk.getState().exit()
    localStorage.setItem(TAIL_KEY, kept)
    expect(useCyberspace.getState().position).toEqual(start)
    // The next visit: WALK again on the same chain, from the same head.
    posted.length = 0
    useWalk.getState().enter()
    expect(useWalk.getState().queue).toEqual([here])
    expect(localStorage.getItem(TAIL_KEY)).toBeNull()
    await landAll()
    expect(useCyberspace.getState().position).toEqual(here)
    hopsHold()
  })

  it('a tail kept for another chain, or from another head, is let go', async () => {
    await enter([FLOOR])
    walkKeyDown(key('KeyW'))
    walkFor(1_000, 0)
    walkKeyUp('KeyW')
    flushOnHide()
    const kept = localStorage.getItem(TAIL_KEY)!
    useWalk.getState().exit()
    localStorage.setItem(TAIL_KEY, JSON.stringify({ ...JSON.parse(kept), genesisId: 'f'.repeat(64) }))
    useWalk.getState().enter()
    expect(useWalk.getState().queue).toEqual([])
    expect(localStorage.getItem(TAIL_KEY)).toBeNull()
  })
})
