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
import '../../test/steadySpawn'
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
import { HEAD_UNCONFIRMED_MESSAGE, HEAD_UNCONFIRMED_SIGNER_MESSAGE, SIGNER_ASKS_SPENT_MESSAGE, ownStand, shownProof, useCyberspace } from '../useCyberspace'
import { SIGNER_GONE_MESSAGE, SIGNER_STUCK_MESSAGE, signerRefused } from '../../lib/signWithin'
import { avatarInBuild, moveUnderWay } from '../../lib/buildCursor'
import { viewSlotStops } from '../viewToggle'
import { tickFall, useWalk } from '../useWalk'
import { useShards, type WorldItem } from '../useShards'
import { useWorkshop } from '../useWorkshop'
import { clearWalls, sightLine, wallItemsAt, wallsBuilt } from '../walkWalls'
import { DRAIN_RETRY_LIMIT, DRAIN_RETRY_MAX_MS, DRAIN_RETRY_MS, DRAIN_PARK_RETRY_MS, DRAIN_PARK_TRIES, DRAIN_STALL_MS, DRAIN_STEP_ASKS, TAB_ALIVE_MS, drainVerdict, TAB_BEAT_PREFIX, TAB_ID, TAIL_RESUME_MS, WALK_SETTLE_MS, tailKey, flushOnHide, flushWalk, segmentAffordable, walkDraining, walkUnlanded } from '../useWalk'
import { useToast } from '../useToast'
import { ANCHOR_EVERY_MS } from '../../lib/walkAnchor'
import { currentPadMode, recall, switchMode } from '../padMode'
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

/** Where the tail of the chain on screen is kept. */
const TK = (): string => tailKey(useCyberspace.getState().identity.pubkey, useCyberspace.getState().genesisId!)

/** The drain's step ends the way the store ends a failed move: `message` its words (undefined: none). */
function fail(message: string | undefined): void {
  const cs = useCyberspace.getState()
  useCyberspace.setState({ pendingTarget: null, proof: { ...cs.proof, status: message === undefined ? 'idle' : 'infeasible', message: message ?? null } })
}

/** Someone being watched: enough of a spectation for atHead() to be false. */
const SPECTATED = { pubkey: 'c'.repeat(64), npub: 'npub1watched', events: [], actions: [], lastActive: null, status: 'loading' } as unknown as NonNullable<ReturnType<typeof useCyberspace.getState>['spectate']>

/** A walk kept for the next visit (a page put away and closed): its tail as recorded, the walk gone. */
async function keptTail(): Promise<{ t: number; tab: string; head: string } & Record<string, unknown>> {
  if (!useCyberspace.getState().walking) await enter([FLOOR])
  walkKeyDown(key('KeyW'))
  walkFor(1_000, 0)
  walkKeyUp('KeyW')
  flushOnHide()
  const kept = localStorage.getItem(TK())!
  walkKeysReleased()
  useWalk.getState().exit()
  localStorage.setItem(TK(), kept)
  return JSON.parse(kept)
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
    expect(JSON.parse(localStorage.getItem(TK())!).targets).toHaveLength(1)
    await vi.waitFor(() => expect(posted).toHaveLength(1))
    expect(posted[0].from).toEqual(start)
    expect(posted[0].to).toEqual(here)
    await useCyberspace.getState().applyProofMessage(done(posted[0]))
    await vi.waitFor(() => expect(useCyberspace.getState().position).toEqual(here))
    await vi.waitFor(() => expect(walkDraining()).toBe(false))
    expect(currentPadMode()).toBe('hop')
    // HOP aims from where you stand, nothing is lined up, and nothing was said.
    expect(useCyberspace.getState().cursor).toEqual(here)
    expect(localStorage.getItem(TK())).toBeNull()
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
    expect(localStorage.getItem(TK())).toBeNull()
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
    expect(localStorage.getItem(TK())).toBeNull()
  })

  it('a drain step refused keeps what is owed; the next WALK on the chain lands it', async () => {
    const here = await walkAndStand()
    switchMode('hop')
    await vi.waitFor(() => expect(posted).toHaveLength(1))
    // A refusal (the step does not hold): nothing lands, and nothing is said.
    fail('This hop was not recorded or sent: its proof did not pass the check every reader will make of it')
    await vi.waitFor(() => expect(walkDraining()).toBe(false))
    expect(shownProof(useCyberspace.getState()).message).toBeNull()
    expect(useCyberspace.getState().position).toEqual(start)
    expect(localStorage.getItem(TK())).not.toBeNull()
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
    const mineKey = TK()
    useCyberspace.setState({ identity: { pubkey: 'b'.repeat(64), npub: 'npub1other' } })
    const kept = JSON.parse(localStorage.getItem(mineKey)!)
    expect(kept.pubkey).toBe(mine.pubkey)
    expect(kept.targets).toHaveLength(1)
    expect(useWalk.getState().open).toBeNull()
    // Another key's WALK leaves it alone.
    useWalk.getState().exit()
    useWalk.getState().enter()
    expect(useWalk.getState().queue).toEqual([])
    expect(localStorage.getItem(mineKey)).not.toBeNull()
    // Key B's own walk keeps its own record, never over key A's.
    walkKeyDown(key('KeyW'))
    walkFor(1_200, 0)
    walkKeyUp('KeyW')
    flushOnHide()
    expect(JSON.parse(localStorage.getItem(TK())!).pubkey).toBe('b'.repeat(64))
    expect(JSON.parse(localStorage.getItem(mineKey)!).pubkey).toBe(mine.pubkey)
    localStorage.removeItem(TK())
    useWalk.getState().exit()
    useCyberspace.setState({ identity: mine })
    localStorage.removeItem(mineKey)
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
    expect(localStorage.getItem(TK())).not.toBeNull()
    // The page closes before the proof lands: nothing published, and nothing of this page runs again (a STOP or a
    // way out would let the tail go, as it lets the walk go; a closed page runs neither).
    const kept = localStorage.getItem(TK())!
    walkKeysReleased()
    useWalk.getState().exit()
    localStorage.setItem(TK(), kept)
    expect(useCyberspace.getState().position).toEqual(start)
    // The next visit: WALK again on the same chain, from the same head.
    posted.length = 0
    useWalk.getState().enter()
    expect(useWalk.getState().queue).toEqual([here])
    // Kept until it lands, now this tab's.
    expect(JSON.parse(localStorage.getItem(TK())!).tab).toBe(TAB_ID)
    await landAll()
    expect(useCyberspace.getState().position).toEqual(here)
    expect(localStorage.getItem(TK())).toBeNull()
    hopsHold()
  })

  it('a tail from another head is let go', async () => {
    const kept = await keptTail()
    localStorage.setItem(TK(), JSON.stringify({ ...kept, head: 'f'.repeat(64) }))
    useWalk.getState().enter()
    expect(useWalk.getState().queue).toEqual([])
    expect(localStorage.getItem(TK())).toBeNull()
  })

  it('a tail left by a tab gone over TAIL_RESUME_MS ago is let go: the chain head stands, and nothing is signed', async () => {
    const kept = await keptTail()
    localStorage.setItem(TK(), JSON.stringify({ ...kept, tab: 'closedtab', t: Date.now() - TAIL_RESUME_MS - 1_000 }))
    posted.length = 0
    useWalk.getState().enter()
    expect(useWalk.getState().queue).toEqual([])
    expect(localStorage.getItem(TK())).toBeNull()
    for (let t = 0; t < 500; t += 50) { frame(50); await Promise.resolve() }
    expect(posted).toHaveLength(0)
    expect(useCyberspace.getState().cursor).toEqual(start)
    // A recent one lands.
    const fresh = await keptTail()
    expect(Date.now() - fresh.t).toBeLessThan(TAIL_RESUME_MS)
    localStorage.setItem(TK(), JSON.stringify({ ...fresh, tab: 'closedtab' }))
    useWalk.getState().enter()
    expect(useWalk.getState().queue).toHaveLength(1)
    useWalk.getState().exit()
    // This tab's own never ages out: it was alive all along.
    const own = await keptTail()
    localStorage.setItem(TK(), JSON.stringify({ ...own, t: Date.now() - 60 * 60 * 1000 }))
    useWalk.getState().enter()
    expect(useWalk.getState().queue).toHaveLength(1)
  })

  it('a heartbeat left by a tab that died without a pagehide is let go past TAB_ALIVE_MS; a live one stays', async () => {
    localStorage.setItem(TAB_BEAT_PREFIX + 'deadtab', String(Date.now() - TAB_ALIVE_MS - 1_000))
    localStorage.setItem(TAB_BEAT_PREFIX + 'livetab', String(Date.now()))
    await enter([FLOOR])
    expect(localStorage.getItem(TAB_BEAT_PREFIX + 'deadtab')).toBeNull()
    expect(localStorage.getItem(TAB_BEAT_PREFIX + 'livetab')).not.toBeNull()
    localStorage.removeItem(TAB_BEAT_PREFIX + 'livetab')
  })

  it('two tabs, one key: a tail another tab alive is landing is left to it; once that tab is gone, it is landed here', async () => {
    const kept = await keptTail()
    localStorage.setItem(TK(), JSON.stringify({ ...kept, tab: 'othertab' }))
    localStorage.setItem(TAB_BEAT_PREFIX + 'othertab', String(Date.now()))
    useWalk.getState().enter()
    // Never twice: left alone, under the other tab's name.
    expect(useWalk.getState().queue).toEqual([])
    expect(JSON.parse(localStorage.getItem(TK())!).tab).toBe('othertab')
    useWalk.getState().exit()
    // The other tab closed (it says so) or went quiet past TAB_ALIVE_MS: this tab takes it over.
    localStorage.setItem(TAB_BEAT_PREFIX + 'othertab', String(Date.now() - TAB_ALIVE_MS - 1_000))
    useWalk.getState().enter()
    expect(useWalk.getState().queue).toHaveLength(1)
    expect(JSON.parse(localStorage.getItem(TK())!).tab).toBe(TAB_ID)
    localStorage.removeItem(TAB_BEAT_PREFIX + 'othertab')
  })

  it('a drain whose tail another tab took over stops: that tab lands it, never both', async () => {
    await walkAndStand()
    useCyberspace.setState({ spectate: SPECTATED })
    expect(walkDraining()).toBe(true)
    // The other tab took it over meanwhile.
    localStorage.setItem(TK(), JSON.stringify({ ...JSON.parse(localStorage.getItem(TK())!), tab: 'othertab' }))
    useCyberspace.setState({ spectate: null })
    await vi.waitFor(() => expect(walkDraining()).toBe(false))
    expect(posted).toHaveLength(0)
    expect(JSON.parse(localStorage.getItem(TK())!).tab).toBe('othertab')
  })

  it('every segment closed is kept at once, without waiting for the page to be put away', async () => {
    await enter([FLOOR])
    walkKeyDown(key('KeyW'))
    walkFor(1_500, 0)
    walkKeyUp('KeyW')
    for (let t = 0; t <= WALK_SETTLE_MS + 100; t += 16) frame(16)
    expect(useWalk.getState().open).toBeNull()
    // No pagehide: kept anyway, so a page that dies outright loses nothing walked.
    expect(JSON.parse(localStorage.getItem(TK())!).targets).toHaveLength(1)
    await landAll()
    expect(localStorage.getItem(TK())).toBeNull()
  })
})

describe('a long while away from your head after a walk', () => {
  /** Date too, so a quarter of an hour passes for the tail as well. */
  function fakeAll(): void {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'Date'] })
  }

  async function walkThenView(): Promise<Position> {
    fakeAll()
    await enter([FLOOR])
    walkKeyDown(key('KeyW'))
    walkFor(1_500, 0)
    walkKeyUp('KeyW')
    for (let t = 0; t < 300; t += 16) frame(16)
    const here = { ...useCyberspace.getState().cursor }
    switchMode('view')
    vi.advanceTimersByTime(15 * 60 * 1000)
    await Promise.resolve(); await Promise.resolve()
    // A quarter of an hour in VIEW: still drawn where you stood, still owed, nothing given up.
    expect(walkDraining()).toBe(true)
    expect(useCyberspace.getState().standing).toEqual(here)
    expect(ownStand(useCyberspace.getState())).toEqual(here)
    expect(JSON.parse(localStorage.getItem(TK())!).targets).toHaveLength(1)
    expect(posted).toHaveLength(0)
    return here
  }

  it('15 minutes in VIEW, then back: the walk lands, and you never go back to the chain head', async () => {
    const here = await walkThenView()
    switchMode('hop')
    expect(useCyberspace.getState().anchor).toEqual(here)
    await vi.waitFor(() => expect(posted).toHaveLength(1))
    expect(posted[0].to).toEqual(here)
    await useCyberspace.getState().applyProofMessage(done(posted[0]))
    await vi.waitFor(() => expect(useCyberspace.getState().position).toEqual(here))
    await vi.waitFor(() => expect(walkDraining()).toBe(false))
    expect(useCyberspace.getState().anchor).toEqual(here)
    expect(localStorage.getItem(TK())).toBeNull()
  })

  it('15 minutes in VIEW, then WALK again: this tab\'s own tail is never too old, and lands', async () => {
    const here = await walkThenView()
    switchMode('hop')
    posted.length = 0
    useWalk.getState().enter()
    expect(useWalk.getState().queue).toEqual([here])
    await landAll()
    expect(useCyberspace.getState().position).toEqual(here)
  })
})

describe('a move of yours while the drain lands', () => {
  /** Three segments walked and left unlanded, then out of WALK: the drain owes three anchors. Them, in order. */
  async function threeOwed(): Promise<Position[]> {
    await enter([FLOOR])
    for (const deg of [0, 90, 180]) {
      walkKeyDown(key('KeyW'))
      walkFor(1_200, deg)
      walkKeyUp('KeyW')
      for (let t = 0; t <= WALK_SETTLE_MS + 100; t += 16) frame(16)
    }
    switchMode('hop')
    const owed = (JSON.parse(localStorage.getItem(TK())!).targets as Array<[string, string, string]>).map(([x, y, z]) => ({ x: BigInt(x), y: BigInt(y), z: BigInt(z) }))
    expect(owed).toHaveLength(3)
    await vi.waitFor(() => expect(posted.at(-1)?.to).toEqual(owed[0]))
    return owed
  }

  it('a HOP pressed while the drain\'s step proves: the step is called off at once, your HOP proves visibly; STOP cancels it; the drain goes on after; no fork', async () => {
    const owed = await threeOwed()
    const n = posted.length
    const aim = { ...owed[2], x: owed[2].x + 7n }
    useCyberspace.setState({ cursor: aim })
    const pressed = useCyberspace.getState().commit()
    // Not signing yet: the drain's step gives way at once, and your HOP goes from your head, on screen like any move.
    await vi.waitFor(() => expect(posted).toHaveLength(n + 1))
    expect(posted[n].from).toEqual(start)
    expect(posted[n].to).toEqual(aim)
    expect(useCyberspace.getState().quietProof).toBeNull()
    expect(shownProof(useCyberspace.getState()).status).toBe('computing')
    expect(viewSlotStops()).toBe(true)
    // STOP stops it.
    useCyberspace.getState().cancel()
    await pressed
    expect(useCyberspace.getState().proof.status).not.toBe('computing')
    // The drain goes on from where it was: all three anchors, in order, from your head.
    await vi.waitFor(() => expect(posted).toHaveLength(n + 2))
    expect(posted[n + 1].from).toEqual(start)
    expect(posted[n + 1].to).toEqual(owed[0])
    for (let k = 1; k <= 3; k++) {
      await useCyberspace.getState().applyProofMessage(done(posted[n + k]))
      if (k < 3) await vi.waitFor(() => expect(posted).toHaveLength(n + k + 2))
      expect(posted[n + k].to).toEqual(owed[k - 1])
    }
    await vi.waitFor(() => expect(useCyberspace.getState().position).toEqual(owed[2]))
    await vi.waitFor(() => expect(walkDraining()).toBe(false))
    expect(useCyberspace.getState().events).toHaveLength(4)
    expect(firstBreak(buildChain(useCyberspace.getState().events, useCyberspace.getState().identity.pubkey))).toBeNull()
  })

  it('a HOP that lands mid-drain: the chain goes on from it, the rest of the walk is let go, never signed on top of it', async () => {
    const owed = await threeOwed()
    const n = posted.length
    const aim = { ...owed[2], x: owed[2].x + 7n }
    useCyberspace.setState({ cursor: aim })
    const pressed = useCyberspace.getState().commit()
    await vi.waitFor(() => expect(posted).toHaveLength(n + 1))
    await useCyberspace.getState().applyProofMessage(done(posted[n]))
    await pressed
    await vi.waitFor(() => expect(useCyberspace.getState().position).toEqual(aim))
    await vi.waitFor(() => expect(walkDraining()).toBe(false))
    for (let t = 0; t < 500; t += 50) { frame(50); await Promise.resolve() }
    expect(posted).toHaveLength(n + 1)
    expect(useCyberspace.getState().events).toHaveLength(2)
    expect(firstBreak(buildChain(useCyberspace.getState().events, useCyberspace.getState().identity.pubkey))).toBeNull()
    // Drawn where your HOP landed, not where the walk stood.
    expect(useCyberspace.getState().standing).toBeNull()
    expect(useCyberspace.getState().anchor).toEqual(aim)
    expect(localStorage.getItem(TK())).toBeNull()
  })

  it('a plane switch mid-drain is made at once; the drain\'s step gives way and is taken again back in its plane', async () => {
    await enter([FLOOR])
    walkKeyDown(key('KeyW'))
    walkFor(1_500, 0)
    walkKeyUp('KeyW')
    for (let t = 0; t < 300; t += 16) frame(16)
    const here = { ...useCyberspace.getState().cursor }
    switchMode('hop')
    await vi.waitFor(() => expect(posted).toHaveLength(1))
    const plane = useCyberspace.getState().plane
    useCyberspace.getState().togglePlane()
    expect(useCyberspace.getState().plane).not.toBe(plane)
    await vi.waitFor(() => expect(useCyberspace.getState().quietProof).toBeNull())
    expect(walkDraining()).toBe(true)
    expect(useCyberspace.getState().standing).toEqual(here)
    useCyberspace.getState().togglePlane()
    expect(useCyberspace.getState().plane).toBe(plane)
    await vi.waitFor(() => expect(posted).toHaveLength(2))
    await useCyberspace.getState().applyProofMessage(done(posted[1]))
    await vi.waitFor(() => expect(useCyberspace.getState().position).toEqual(here))
    await vi.waitFor(() => expect(walkDraining()).toBe(false))
  })
})

describe('what the drain does after a step that did not land (drainVerdict)', () => {
  it('passing failures and steps that never got going: again; then parked, never sent back', () => {
    expect(drainVerdict(undefined, 0, 0, 0)).toBe('retry')
    expect(drainVerdict(null, 0, 0, 0)).toBe('retry')
    expect(drainVerdict(HEAD_UNCONFIRMED_MESSAGE, 0, 0, 0)).toBe('retry')
    expect(drainVerdict(HEAD_UNCONFIRMED_MESSAGE, 0, 0, DRAIN_RETRY_LIMIT)).toBe('park')
  })

  it('only a declined signature lets the walk go, and only a real refusal sends you back', () => {
    expect(drainVerdict('Signing failed: user rejected', 0, 1, 0)).toBe('declined')
    expect(drainVerdict('This hop was not recorded or sent: its proof did not pass the check every reader will make of it', 0, 0, 0)).toBe('refused')
  })

  it('the signer\'s own failures, its timeouts included, once at most; never a third ask for one step; spent asks park', () => {
    expect(drainVerdict(SIGNER_STUCK_MESSAGE, 0, 1, 0)).toBe('retry')
    expect(drainVerdict(SIGNER_STUCK_MESSAGE, 1, 2, 1)).toBe('park')
    expect(drainVerdict(SIGNER_GONE_MESSAGE, 0, 1, 0)).toBe('retry')
    expect(drainVerdict(SIGNER_GONE_MESSAGE, 1, 1, 1)).toBe('park')
    expect(drainVerdict(HEAD_UNCONFIRMED_SIGNER_MESSAGE, 0, 0, 0)).toBe('retry')
    expect(drainVerdict(SIGNER_GONE_MESSAGE, 0, DRAIN_STEP_ASKS, 0)).toBe('park')
    expect(drainVerdict(null, 0, DRAIN_STEP_ASKS, 0)).toBe('park')
    expect(drainVerdict(`Signing failed: ${SIGNER_ASKS_SPENT_MESSAGE}`, 0, DRAIN_STEP_ASKS, 0)).toBe('park')
  })

  it('a signing failure that is not the signer saying no is the signer not there: once, then parked, never let go', () => {
    for (const words of [
      'Signing failed: All promises were rejected',
      'Signing failed: No signer relay took the request',
      'Signing failed: Signer connected but did not return its public key. Try the QR flow again.',
      'Signing failed: This signer was logged out on this device.',
      'Signing failed: The saved Nostr Connect session is invalid.',
      'Your signer did not answer. It may not handle messages this big. Make it smaller, or sign in with a key on this device.',
      'Signing failed: connection refused',
      'Signing failed: AggregateError: All promises were rejected',
      'Signing failed: AggregateError: relay connection refused',
      'Signing failed: WebSocket connection was refused',
    ]) {
      expect(signerRefused(words)).toBe(false)
      expect(drainVerdict(words, 0, 1, 0)).toBe('retry')
      expect(drainVerdict(words, 1, 1, 1)).toBe('park')
      expect(drainVerdict(words, 0, DRAIN_STEP_ASKS, 0)).toBe('park')
    }
    for (const words of ['Signing failed: user rejected', 'Signing failed: Permission denied', 'Signing failed: User declined the request', 'Signing failed: Request refused', 'Signing failed: cancelled by user', 'Signing failed: Prompt was closed', 'Signing failed: unauthorized', 'Signing failed: Not authorized to sign this kind', 'Signing failed: not allowed', 'Signing failed: The user did not approve', 'Signing failed: dismissed']) {
      expect(signerRefused(words)).toBe(true)
      expect(drainVerdict(words, 0, 1, 0)).toBe('declined')
    }
  })

  it('a signer on another account: parked at once, never a second ask that would only be turned away the same way', () => {
    for (const words of [
      'Signing failed: Your signer is now on a different account than the one logged in here. Switch it back, or log in again.',
      'Signing failed: Your extension is now on a different account than the one logged in here. Switch it back, or log in again.',
    ]) {
      expect(signerRefused(words)).toBe(false)
      expect(drainVerdict(words, 0, 1, 0)).toBe('park')
    }
  })

  it('a signer that times out twice: the drain parks, you keep standing, and the walk stays owed', async () => {
    const here = await walkAndStandHere()
    switchMode('hop')
    await vi.waitFor(() => expect(posted).toHaveLength(1))
    fail(SIGNER_STUCK_MESSAGE)
    for (let t = 0; t < 200; t += 50) { frame(50); await Promise.resolve() }
    vi.advanceTimersByTime(DRAIN_RETRY_MS)
    await vi.waitFor(() => expect(posted).toHaveLength(2))
    fail(SIGNER_STUCK_MESSAGE)
    for (let t = 0; t < 200; t += 50) { frame(50); await Promise.resolve() }
    vi.advanceTimersByTime(DRAIN_RETRY_MAX_MS)
    await Promise.resolve()
    expect(posted).toHaveLength(2)
    expect(walkDraining()).toBe(true)
    expect(useCyberspace.getState().standing).toEqual(here)
    expect(useCyberspace.getState().anchor).toEqual(here)
    expect(JSON.parse(localStorage.getItem(TK())!).targets).toHaveLength(1)
  })

  it('a step that hangs (no progress for DRAIN_STALL_MS) is let go quietly: you keep standing, and a HOP of yours goes at once', async () => {
    const here = await walkAndStandHere()
    switchMode('hop')
    await vi.waitFor(() => expect(posted).toHaveLength(1))
    vi.advanceTimersByTime(DRAIN_STALL_MS + 1)
    await vi.waitFor(() => expect(useCyberspace.getState().quietProof).toBeNull())
    expect(useCyberspace.getState().proof.status).not.toBe('computing')
    expect(walkDraining()).toBe(true)
    expect(useCyberspace.getState().standing).toEqual(here)
    expect(JSON.parse(localStorage.getItem(TK())!).targets).toHaveLength(1)
    const aim = { ...here, x: here.x + 5n }
    useCyberspace.setState({ cursor: aim })
    const pressed = useCyberspace.getState().commit()
    await vi.waitFor(() => expect(posted).toHaveLength(2))
    expect(posted[1].to).toEqual(aim)
    await useCyberspace.getState().applyProofMessage(done(posted[1]))
    await pressed
    await vi.waitFor(() => expect(useCyberspace.getState().position).toEqual(aim))
    await vi.waitFor(() => expect(walkDraining()).toBe(false))
    expect(useCyberspace.getState().anchor).toEqual(aim)
  })

  it('parked, the drain tries its step again quietly on a timer, a few times at most, and the walk lands', async () => {
    const here = await walkAndStandHere()
    switchMode('hop')
    await vi.waitFor(() => expect(posted).toHaveLength(1))
    vi.advanceTimersByTime(DRAIN_STALL_MS + 1)
    await vi.waitFor(() => expect(useCyberspace.getState().quietProof).toBeNull())
    expect(posted).toHaveLength(1)
    // Each quiet try hangs as well: DRAIN_PARK_TRIES of them, then only a natural turn wakes it.
    for (let k = 1; k <= DRAIN_PARK_TRIES; k++) {
      vi.advanceTimersByTime(DRAIN_PARK_RETRY_MS + 1)
      await vi.waitFor(() => expect(posted).toHaveLength(1 + k))
      expect(posted[k].to).toEqual(here)
      expect(shownProof(useCyberspace.getState()).status).not.toBe('computing')
      vi.advanceTimersByTime(DRAIN_STALL_MS + 1)
      await vi.waitFor(() => expect(useCyberspace.getState().quietProof).toBeNull())
    }
    for (let k = 0; k < 3; k++) { vi.advanceTimersByTime(DRAIN_PARK_RETRY_MS + 1); await Promise.resolve() }
    expect(posted).toHaveLength(1 + DRAIN_PARK_TRIES)
    expect(useCyberspace.getState().standing).toEqual(here)
    // A natural turn (away and back): it goes again, and lands.
    switchMode('view')
    await Promise.resolve()
    switchMode('hop')
    await vi.waitFor(() => expect(posted).toHaveLength(2 + DRAIN_PARK_TRIES))
    await useCyberspace.getState().applyProofMessage(done(posted.at(-1)!))
    await vi.waitFor(() => expect(useCyberspace.getState().position).toEqual(here))
    await vi.waitFor(() => expect(walkDraining()).toBe(false))
  })
})

/** Walk a little, let go, and stand: where you stood. */
async function walkAndStandHere(): Promise<Position> {
  await enter([FLOOR])
  walkKeyDown(key('KeyW'))
  walkFor(1_500, 0)
  walkKeyUp('KeyW')
  for (let t = 0; t < 300; t += 16) frame(16)
  return { ...useCyberspace.getState().cursor }
}

describe('the drain is never on screen, and a passing failure never sends you back', () => {
  async function walkAndSwitch(): Promise<Position> {
    await enter([FLOOR])
    walkKeyDown(key('KeyW'))
    walkFor(1_500, 0)
    walkKeyUp('KeyW')
    for (let t = 0; t < 300; t += 16) frame(16)
    const here = { ...useCyberspace.getState().cursor }
    switchMode('hop')
    await vi.waitFor(() => expect(posted).toHaveLength(1))
    return here
  }

  it('its proof never reaches the HUD or the pad: nothing dims, no STOP in VIEW\'s slot, no words', async () => {
    await walkAndSwitch()
    const cs = useCyberspace.getState()
    expect(cs.proof.status).toBe('computing')
    expect(shownProof(cs).status).not.toBe('computing')
    expect(shownProof(cs).message).toBeNull()
    expect(viewSlotStops()).toBe(false)
    expect(moveUnderWay(cs)).toBe(false)
    expect(currentPadMode()).toBe('hop')
  })

  it('the pad\'s STOP, X and recall pass it by: it lands, and you are never sent back', async () => {
    const here = await walkAndSwitch()
    useCyberspace.getState().cancel()
    recall()
    expect(useCyberspace.getState().proof.status).toBe('computing')
    expect(walkDraining()).toBe(true)
    expect(useCyberspace.getState().anchor).toEqual(here)
    await useCyberspace.getState().applyProofMessage(done(posted[0]))
    await vi.waitFor(() => expect(useCyberspace.getState().position).toEqual(here))
    await vi.waitFor(() => expect(walkDraining()).toBe(false))
    expect(useCyberspace.getState().anchor).toEqual(here)
    expect(useCyberspace.getState().quietProof).toBeNull()
  })

  it('a HOP committed while the drain\'s step proves goes at once, from your head; the step is called off, never signed', async () => {
    const here = await walkAndSwitch()
    const aim = { ...here, x: here.x + 5n }
    useCyberspace.setState({ cursor: aim })
    const committed = useCyberspace.getState().commit()
    await vi.waitFor(() => expect(posted).toHaveLength(2))
    expect(posted[1].from).toEqual(start)
    expect(posted[1].to).toEqual(aim)
    // The drain's proof, come back late: called off, nothing of it lands.
    await useCyberspace.getState().applyProofMessage(done(posted[0]))
    await useCyberspace.getState().applyProofMessage(done(posted[1]))
    await committed
    await vi.waitFor(() => expect(useCyberspace.getState().position).toEqual(aim))
  })

  it('the relays could not say: tried again after a while, standing where you stood all along', async () => {
    const here = await walkAndSwitch()
    fail(HEAD_UNCONFIRMED_MESSAGE)
    for (let t = 0; t < 200; t += 50) { frame(50); await Promise.resolve() }
    expect(walkDraining()).toBe(true)
    expect(useCyberspace.getState().anchor).toEqual(here)
    expect(useCyberspace.getState().standing).toEqual(here)
    expect(shownProof(useCyberspace.getState()).message).toBeNull()
    expect(posted).toHaveLength(1)
    // After DRAIN_RETRY_MS, again; a second passing failure waits twice as long.
    vi.advanceTimersByTime(DRAIN_RETRY_MS)
    await vi.waitFor(() => expect(posted).toHaveLength(2))
    fail(undefined)
    for (let t = 0; t < 200; t += 50) { frame(50); await Promise.resolve() }
    vi.advanceTimersByTime(DRAIN_RETRY_MS)
    await Promise.resolve(); await Promise.resolve()
    expect(posted).toHaveLength(2)
    vi.advanceTimersByTime(DRAIN_RETRY_MS)
    await vi.waitFor(() => expect(posted).toHaveLength(3))
    expect(useCyberspace.getState().anchor).toEqual(here)
    await useCyberspace.getState().applyProofMessage(done(posted[2]))
    await vi.waitFor(() => expect(useCyberspace.getState().position).toEqual(here))
    await vi.waitFor(() => expect(walkDraining()).toBe(false))
    expect(useCyberspace.getState().anchor).toEqual(here)
    expect(localStorage.getItem(TK())).toBeNull()
  })

  it('spectating or looking at history mid-walk: you stand where you stood, and it lands once you are back', async () => {
    await enter([FLOOR])
    walkKeyDown(key('KeyW'))
    walkFor(1_500, 0)
    walkKeyUp('KeyW')
    for (let t = 0; t < 300; t += 16) frame(16)
    const here = { ...useCyberspace.getState().cursor }
    useCyberspace.setState({ spectate: SPECTATED })
    expect(useCyberspace.getState().walking).toBe(false)
    expect(useCyberspace.getState().standing).toEqual(here)
    expect(ownStand(useCyberspace.getState())).toEqual(here)
    expect(walkDraining()).toBe(true)
    for (let t = 0; t < 300; t += 50) { frame(50); await Promise.resolve() }
    expect(posted).toHaveLength(0)
    useCyberspace.setState({ spectate: null, anchor: { ...useCyberspace.getState().position }, cursor: { ...useCyberspace.getState().position } })
    // Back at your head: drawn where you stood, not the chain head, and the walk lands.
    expect(useCyberspace.getState().anchor).toEqual(here)
    await vi.waitFor(() => expect(posted).toHaveLength(1))
    expect(posted[0].to).toEqual(here)
    await useCyberspace.getState().applyProofMessage(done(posted[0]))
    await vi.waitFor(() => expect(useCyberspace.getState().position).toEqual(here))
    await vi.waitFor(() => expect(walkDraining()).toBe(false))
    expect(useCyberspace.getState().anchor).toEqual(here)
  })
})
