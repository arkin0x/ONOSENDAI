/**
 * walkDrainSigner.test.ts - THE DRAIN (store/useWalk.ts) with a REMOTE
 * signer, a NIP-46 bunker stub whose answers the test controls: quick, slow,
 * silent or declined. What a background drain step may ask of an Amber or
 * bunker user, and what it does when the signer does not help:
 *
 * - only the drain's own step counts against its two asks (DRAIN_STEP_ASKS):
 *   anything else signed meanwhile (a note, a shard) never spends them
 *   (review repro, 2026-12-18: two notes signed in VIEW refused the walk);
 * - a signer timeout is tried again once, then the drain parks: you keep
 *   standing, the walk stays owed, never a snap back;
 * - a declined signature lets the walk go, so it is never asked again;
 * - a HOP pressed while the drain's signature is asked waits for that
 *   signature, shows as your own move meanwhile, and lands; never dropped.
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

const bunker = vi.hoisted(() => ({ asked: 0, mode: 'ok' as 'ok' | 'slowOnce' | 'hang' | 'fail', error: 'user rejected', slowMs: 40_000, atEdge: false }))
vi.mock('../../lib/signers', async (orig) => {
  const mod = await orig<typeof import('../../lib/signers')>()
  const { finalizeEvent, generateSecretKey, getPublicKey } = await import('nostr-tools/pure')
  const { attributed } = await import('../../lib/client')
  // The same key each run: it is the spawn, and one near a region's edge walks into more hops (src/test/steadySpawn.ts).
  const { STEADY_SECRET, EDGE_SECRET } = await import('../../test/steadySpawn')
  return {
    ...mod,
    nip46Signer: vi.fn(async (bunkerUri: string, sk = bunker.atEdge ? EDGE_SECRET : STEADY_SECRET) => ({
      kind: 'nip46' as const, pubkey: getPublicKey(sk), bunkerUri, clientSecretKey: generateSecretKey(),
      signEvent: async (t: Parameters<typeof finalizeEvent>[0]) => {
        bunker.asked++
        if (bunker.mode === 'fail') throw new Error(bunker.error)
        if (bunker.mode === 'hang') return new Promise<never>(() => {})
        if (bunker.mode === 'slowOnce') { bunker.mode = 'ok'; await new Promise((r) => setTimeout(r, bunker.slowMs)) }
        return finalizeEvent(attributed(t), sk)
      },
    })),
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
import { abortQuietStep, afterDrainStep, shownProof, useCyberspace } from '../useCyberspace'
import { SIGN_PATIENCE_MS } from '../../lib/signWithin'
import { viewSlotStops } from '../viewToggle'
import { tickFall, useWalk } from '../useWalk'
import { useShards, type WorldItem } from '../useShards'
import { useBuilder } from '../useBuilder'
import { useWorkshop } from '../useWorkshop'
import { clearWalls, wallsBuilt } from '../walkWalls'
import { DRAIN_RETRY_MAX_MS, DRAIN_RETRY_MS, DRAIN_STEP_ASKS, tailKey, walkDraining } from '../useWalk'
import { switchMode } from '../padMode'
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
  bunker.mode = 'ok'
  bunker.atEdge = false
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

/** Where the tail of the chain on screen is kept. */
const TK = (): string => tailKey(useCyberspace.getState().identity.pubkey, useCyberspace.getState().genesisId!)

async function enter(shards: Array<[V3, V3]>): Promise<void> {
  world(start, [boxes('Room', shards), [0, -1, 0]])
  useWalk.getState().setGravity(true)
  useWalk.getState().enter()
  useCyberspace.setState({ screenAxes: AXES })
  frame(16)
  await wallsBuilt()
}

const FLOOR: [V3, V3] = [[-120, -1, -120], [120, 0, 120]]

/** Out of the local key: a bunker signs from here on, and a fresh chain under it. Walk a little, facing `deg`, and stop. Where you stood. */
async function bunkerWalk(deg = 0): Promise<{ here: Position; head: Position }> {
  bunker.mode = 'ok'
  await useCyberspace.getState().useBunker('bunker://simulated')
  expect(useCyberspace.getState().signerKind).toBe('nip46')
  await useCyberspace.getState().respawn()
  useCyberspace.getState().cancel()
  start = { ...useCyberspace.getState().position }
  await enter([FLOOR])
  walkKeyDown(key('KeyW'))
  walkFor(1_500, deg)
  walkKeyUp('KeyW')
  for (let t = 0; t < 300; t += 16) frame(16)
  return { here: { ...useCyberspace.getState().cursor }, head: { ...useCyberspace.getState().position } }
}

/** Let the store's awaits run, without moving the clock. */
async function settle(): Promise<void> {
  for (let n = 0; n < 30; n++) await Promise.resolve()
}

describe('a remote signer and THE DRAIN', () => {
  it('two notes signed in VIEW with a bunker, then back: they spend none of the drain\'s asks, and the walk lands', async () => {
    const { here } = await bunkerWalk()
    switchMode('view')
    await settle()
    expect(walkDraining()).toBe(true)
    posted.length = 0
    // Anything else signed meanwhile: a comment, a shard, a sync.
    for (let n = 0; n < 2; n++) await useCyberspace.getState().signEvent({ kind: 1, created_at: Math.floor(Date.now() / 1000), tags: [], content: 'x' + n })
    const askedBefore = bunker.asked
    switchMode('hop')
    await vi.waitFor(() => expect(posted).toHaveLength(1))
    await useCyberspace.getState().applyProofMessage(done(posted[0]))
    await vi.waitFor(() => expect(walkDraining()).toBe(false))
    expect(useCyberspace.getState().position).toEqual(here)
    expect(useCyberspace.getState().anchor).toEqual(here)
    expect(bunker.asked - askedBefore).toBe(1)
  })

  it('a signer that does not answer: asked again once, then the drain parks; you keep standing and the walk stays owed', async () => {
    const { here } = await bunkerWalk()
    bunker.mode = 'hang'
    const askedBefore = bunker.asked
    switchMode('hop')
    await vi.waitFor(() => expect(posted).toHaveLength(1))
    // The signer never answers: what waits on it is not awaited here.
    void useCyberspace.getState().applyProofMessage(done(posted[0]))
    await settle()
    expect(bunker.asked - askedBefore).toBe(1)
    // The ask times out (SIGN_PATIENCE_MS); the step is tried again once after DRAIN_RETRY_MS.
    vi.advanceTimersByTime(SIGN_PATIENCE_MS + 1)
    await settle()
    vi.advanceTimersByTime(DRAIN_RETRY_MS)
    await vi.waitFor(() => expect(posted).toHaveLength(2))
    void useCyberspace.getState().applyProofMessage(done(posted[1]))
    await settle()
    expect(bunker.asked - askedBefore).toBe(2)
    vi.advanceTimersByTime(SIGN_PATIENCE_MS + 1)
    await settle()
    // And no third: not after any while.
    for (let k = 0; k < 4; k++) { vi.advanceTimersByTime(DRAIN_RETRY_MAX_MS); await settle() }
    expect(posted).toHaveLength(2)
    expect(bunker.asked - askedBefore).toBe(DRAIN_STEP_ASKS)
    // Parked, never sent back: standing where you stood, the walk still owed.
    expect(walkDraining()).toBe(true)
    expect(useCyberspace.getState().standing).toEqual(here)
    expect(useCyberspace.getState().anchor).toEqual(here)
    expect(JSON.parse(localStorage.getItem(TK())!).targets).toHaveLength(1)
    expect(shownProof(useCyberspace.getState()).status).not.toBe('computing')
    // The next natural turn (away and back) lands it once the signer answers.
    bunker.mode = 'ok'
    switchMode('view')
    await settle()
    switchMode('hop')
    await vi.waitFor(() => expect(posted).toHaveLength(3))
    expect(posted[2].to).toEqual(here)
    void useCyberspace.getState().applyProofMessage(done(posted[2]))
    await vi.waitFor(() => expect(useCyberspace.getState().position).toEqual(here))
    await vi.waitFor(() => expect(walkDraining()).toBe(false))
  })

  it('a declined signature: the walk is let go, never asked for again', async () => {
    const { head } = await bunkerWalk()
    bunker.mode = 'fail'
    bunker.error = 'user rejected'
    const askedBefore = bunker.asked
    switchMode('hop')
    await vi.waitFor(() => expect(posted).toHaveLength(1))
    await useCyberspace.getState().applyProofMessage(done(posted[0]))
    await vi.waitFor(() => expect(walkDraining()).toBe(false))
    expect(bunker.asked - askedBefore).toBe(1)
    expect(localStorage.getItem(TK())).toBeNull()
    expect(useCyberspace.getState().position).toEqual(head)
    expect(useCyberspace.getState().anchor).toEqual(head)
    // WALK again: nothing comes back to be signed.
    bunker.mode = 'ok'
    useWalk.getState().enter()
    expect(useWalk.getState().queue).toEqual([])
  })

  it('a HOP pressed while a slow signer is asked for the drain\'s step: shown as yours, waits for that signature, then lands', async () => {
    const { here } = await bunkerWalk()
    bunker.mode = 'slowOnce'
    switchMode('hop')
    await vi.waitFor(() => expect(posted).toHaveLength(1))
    void useCyberspace.getState().applyProofMessage(done(posted[0]))
    await settle()
    const aim = { ...here, x: here.x + 9n }
    useCyberspace.setState({ cursor: aim })
    const pressed = useCyberspace.getState().commit()
    await settle()
    // Your move, under way on screen while the drain's signature is asked: STOP stands in VIEW's slot.
    expect(shownProof(useCyberspace.getState()).status).toBe('computing')
    expect(viewSlotStops()).toBe(true)
    expect(posted).toHaveLength(1)
    // The slow signer takes 40 s; the drain's ask gives up at SIGN_PATIENCE_MS, and your HOP goes then, never dropped.
    vi.advanceTimersByTime(SIGN_PATIENCE_MS + 1)
    await vi.waitFor(() => expect(posted).toHaveLength(2))
    expect(posted[1].to).toEqual(aim)
    expect(useCyberspace.getState().quietProof).toBeNull()
    await useCyberspace.getState().applyProofMessage(done(posted[1]))
    await pressed
    await vi.waitFor(() => expect(useCyberspace.getState().position).toEqual(aim))
    expect(firstBreak(buildChain(useCyberspace.getState().events, useCyberspace.getState().identity.pubkey))).toBeNull()
  })

  it('a HOP waiting on the drain\'s signature is yours to stop: STOP calls it off, and nothing of it goes', async () => {
    await bunkerWalk()
    bunker.mode = 'hang'
    switchMode('hop')
    await vi.waitFor(() => expect(posted).toHaveLength(1))
    void useCyberspace.getState().applyProofMessage(done(posted[0]))
    await settle()
    const here = useCyberspace.getState().standing!
    useCyberspace.setState({ cursor: { ...here, x: here.x + 9n } })
    const pressed = useCyberspace.getState().commit()
    await settle()
    expect(shownProof(useCyberspace.getState()).status).toBe('computing')
    useCyberspace.getState().cancel()
    await pressed
    expect(shownProof(useCyberspace.getState()).status).not.toBe('computing')
    bunker.mode = 'ok'
    vi.advanceTimersByTime(SIGN_PATIENCE_MS + 1)
    await settle()
    // Only the drain's own step was ever proved: your HOP was called off before it went.
    expect(posted.every((p) => p.to.x !== here.x + 9n)).toBe(true)
  })

  it.each([
    'All promises were rejected',
    'No signer relay took the request',
    'Signer connected but did not return its public key. Try the QR flow again.',
    'The saved Nostr Connect session is invalid.',
  ])('a signer failing with "%s" is not there, not saying no: asked again once, then parked, standing, the walk kept', async (error) => {
    const { here } = await bunkerWalk()
    bunker.mode = 'fail'
    bunker.error = error
    const askedBefore = bunker.asked
    switchMode('hop')
    await vi.waitFor(() => expect(posted).toHaveLength(1))
    await useCyberspace.getState().applyProofMessage(done(posted[0]))
    vi.advanceTimersByTime(DRAIN_RETRY_MS)
    await vi.waitFor(() => expect(posted).toHaveLength(2))
    await useCyberspace.getState().applyProofMessage(done(posted[1]))
    for (let k = 0; k < 4; k++) { vi.advanceTimersByTime(DRAIN_RETRY_MAX_MS); await settle() }
    expect(posted).toHaveLength(2)
    expect(bunker.asked - askedBefore).toBe(DRAIN_STEP_ASKS)
    expect(walkDraining()).toBe(true)
    expect(useCyberspace.getState().standing).toEqual(here)
    expect(useCyberspace.getState().anchor).toEqual(here)
    expect(JSON.parse(localStorage.getItem(TK())!).targets).toHaveLength(1)
  })

  it.each(['user rejected', 'Permission denied', 'User declined the request', 'Request refused'])('a signer saying no ("%s"): the walk is let go', async (error) => {
    const { head } = await bunkerWalk()
    bunker.mode = 'fail'
    bunker.error = error
    switchMode('hop')
    await vi.waitFor(() => expect(posted).toHaveLength(1))
    await useCyberspace.getState().applyProofMessage(done(posted[0]))
    await vi.waitFor(() => expect(walkDraining()).toBe(false))
    expect(localStorage.getItem(TK())).toBeNull()
    expect(useCyberspace.getState().position).toEqual(head)
  })

  it('the drain\'s step called off (abortQuietStep) while a HOP of yours waits on it: your HOP goes, and nothing sticks on computing', async () => {
    await bunkerWalk()
    bunker.mode = 'hang'
    switchMode('hop')
    await vi.waitFor(() => expect(posted).toHaveLength(1))
    void useCyberspace.getState().applyProofMessage(done(posted[0]))
    await settle()
    const here = useCyberspace.getState().standing!
    const aim = { ...here, x: here.x + 9n }
    useCyberspace.setState({ cursor: aim })
    bunker.mode = 'ok'
    const pressed = useCyberspace.getState().commit()
    await settle()
    expect(shownProof(useCyberspace.getState()).status).toBe('computing')
    abortQuietStep()
    // Your HOP goes: never dropped behind a stand-in left on screen.
    await vi.waitFor(() => expect(posted).toHaveLength(2))
    expect(posted[1].to).toEqual(aim)
    await useCyberspace.getState().applyProofMessage(done(posted[1]))
    await pressed
    await vi.waitFor(() => expect(useCyberspace.getState().position).toEqual(aim))
    expect(shownProof(useCyberspace.getState()).status).not.toBe('computing')
    expect(useCyberspace.getState().proof.status).not.toBe('computing')
  })

  it('WALK entered while a HOP of yours waits on the drain: the HOP is called off, as WALK calls off a move under way', async () => {
    await bunkerWalk()
    bunker.mode = 'hang'
    switchMode('hop')
    await vi.waitFor(() => expect(posted).toHaveLength(1))
    void useCyberspace.getState().applyProofMessage(done(posted[0]))
    await settle()
    const here = useCyberspace.getState().standing!
    useCyberspace.setState({ cursor: { ...here, x: here.x + 9n } })
    const pressed = useCyberspace.getState().commit()
    await settle()
    expect(shownProof(useCyberspace.getState()).status).toBe('computing')
    switchMode('walk')
    await expect(pressed).resolves.toBeUndefined()
    expect(useCyberspace.getState().walking).toBe(true)
    // What is under way now is WALK's own, landing the walk owed: nothing of the drain's stand-in is left.
    expect(useCyberspace.getState().quietProof).toBeNull()
    for (let k = 0; k < 10; k++) { vi.advanceTimersByTime(SIGN_PATIENCE_MS); await settle() }
    expect(posted.every((p) => p.to.x !== here.x + 9n)).toBe(true)
  })

  it('two moves waiting on the drain: they go in order, each after the one before is over; STOP calls off every waiting one', async () => {
    await bunkerWalk()
    bunker.mode = 'hang'
    switchMode('hop')
    await vi.waitFor(() => expect(posted).toHaveLength(1))
    void useCyberspace.getState().applyProofMessage(done(posted[0]))
    await settle()
    const here = useCyberspace.getState().standing!
    const first = { ...here, x: here.x + 9n }
    const second = { ...here, x: here.x + 13n }
    useCyberspace.setState({ cursor: first })
    const a = useCyberspace.getState().commit()
    await settle()
    useCyberspace.setState({ cursor: second })
    const b = useCyberspace.getState().commit()
    await settle()
    // STOP: both called off, nothing of either goes.
    useCyberspace.getState().cancel()
    await expect(a).resolves.toBeUndefined()
    await expect(b).resolves.toBeUndefined()
    expect(shownProof(useCyberspace.getState()).status).not.toBe('computing')
    expect(posted).toHaveLength(1)
    // Again, and this time let them go: the first, then the second once the first has landed.
    useCyberspace.setState({ cursor: first })
    const c = useCyberspace.getState().commit()
    await settle()
    const d = useCyberspace.getState().hopTo(second, useCyberspace.getState().plane)
    await settle()
    bunker.mode = 'ok'
    vi.advanceTimersByTime(SIGN_PATIENCE_MS + 1)
    await vi.waitFor(() => expect(posted).toHaveLength(2))
    expect(posted[1].to).toEqual(first)
    await settle()
    expect(posted).toHaveLength(2)
    await useCyberspace.getState().applyProofMessage(done(posted[1]))
    await c
    await vi.waitFor(() => expect(posted).toHaveLength(3))
    expect(posted[2].from).toEqual(first)
    expect(posted[2].to).toEqual(second)
    await useCyberspace.getState().applyProofMessage(done(posted[2]))
    await d
    await vi.waitFor(() => expect(useCyberspace.getState().position).toEqual(second))
    expect(firstBreak(buildChain(useCyberspace.getState().events, useCyberspace.getState().identity.pubkey))).toBeNull()
  })

  /** The drain's step under way with its signature asked of a signer that never answers, and a HOP of yours waiting on it. */
  async function hopWaiting(): Promise<{ pressed: Promise<void>; aim: Position }> {
    await bunkerWalk()
    bunker.mode = 'hang'
    switchMode('hop')
    await vi.waitFor(() => expect(posted).toHaveLength(1))
    void useCyberspace.getState().applyProofMessage(done(posted[0]))
    await settle()
    const here = useCyberspace.getState().standing!
    const aim = { ...here, x: here.x + 9n }
    useCyberspace.setState({ cursor: aim })
    const pressed = useCyberspace.getState().commit()
    await settle()
    expect(shownProof(useCyberspace.getState()).status).toBe('computing')
    return { pressed, aim }
  }

  it('an identity switched to while a HOP of yours waits: the HOP is called off, never signed as the new identity', async () => {
    const { pressed, aim } = await hopWaiting()
    const before = useCyberspace.getState().identity.pubkey
    await useCyberspace.getState().useNewKey()
    expect(useCyberspace.getState().identity.pubkey).not.toBe(before)
    await expect(pressed).resolves.toBeUndefined()
    for (let k = 0; k < 4; k++) { vi.advanceTimersByTime(SIGN_PATIENCE_MS + 1); await settle() }
    expect(posted.every((p) => p.to.x !== aim.x)).toBe(true)
  })

  it('a waiting move goes only as the identity that pressed it, whatever switched it (afterDrainStep)', async () => {
    await hopWaiting()
    let went = false
    const other = afterDrainStep(async () => { went = true })
    await settle()
    // The identity changes under it without switchTo (as a test can): still never goes.
    useCyberspace.setState({ identity: { ...useCyberspace.getState().identity, pubkey: 'f'.repeat(64) } })
    useCyberspace.getState().cancelPlan()
    useCyberspace.setState({ quietProof: null })
    await settle()
    await expect(other).resolves.toBeUndefined()
    expect(went).toBe(false)
  })

  it.each(['view', 'build'] as const)('into %s while a HOP of yours waits: the mode switches at once, and the HOP is called off as STOP calls it off', async (mode) => {
    const { pressed, aim } = await hopWaiting()
    switchMode(mode)
    // The toggle never refuses.
    if (mode === 'view') expect(useCyberspace.getState().viewing()).toBe(true)
    else expect(useBuilder.getState().active).toBe(true)
    await expect(pressed).resolves.toBeUndefined()
    expect(shownProof(useCyberspace.getState()).status).not.toBe('computing')
    bunker.mode = 'ok'
    for (let k = 0; k < 4; k++) { vi.advanceTimersByTime(SIGN_PATIENCE_MS + 1); await settle() }
    expect(posted.every((p) => p.to.x !== aim.x)).toBe(true)
  })

  it('a HOP pressed in VIEW, then VIEW left before its turn: it still goes, where it was aimed', async () => {
    await bunkerWalk()
    bunker.mode = 'hang'
    switchMode('hop')
    await vi.waitFor(() => expect(posted).toHaveLength(1))
    void useCyberspace.getState().applyProofMessage(done(posted[0]))
    await settle()
    switchMode('view')
    expect(useCyberspace.getState().viewing()).toBe(true)
    const here = useCyberspace.getState().standing!
    const aim = { ...here, x: here.x + 9n }
    useCyberspace.setState({ cursor: aim })
    const pressed = useCyberspace.getState().commit()
    await settle()
    expect(shownProof(useCyberspace.getState()).status).toBe('computing')
    switchMode('hop')
    expect(useCyberspace.getState().viewing()).toBe(false)
    await settle()
    // Still waiting its turn, not dropped.
    expect(shownProof(useCyberspace.getState()).status).toBe('computing')
    bunker.mode = 'ok'
    vi.advanceTimersByTime(SIGN_PATIENCE_MS + 1)
    await vi.waitFor(() => expect(posted).toHaveLength(2))
    expect(posted[1].to).toEqual(aim)
    await useCyberspace.getState().applyProofMessage(done(posted[1]))
    await pressed
    await vi.waitFor(() => expect(useCyberspace.getState().position).toEqual(aim))
  })

  it('a HOP waiting on the drain, the plane switched meanwhile: the switch is made, and the HOP is called off as STOP calls it off', async () => {
    const { pressed, aim } = await hopWaiting()
    const plane = useCyberspace.getState().plane
    useCyberspace.getState().togglePlane()
    expect(useCyberspace.getState().plane).not.toBe(plane)
    await expect(pressed).resolves.toBeUndefined()
    expect(shownProof(useCyberspace.getState()).status).not.toBe('computing')
    bunker.mode = 'ok'
    for (let k = 0; k < 4; k++) { vi.advanceTimersByTime(SIGN_PATIENCE_MS + 1); await settle() }
    expect(posted.every((p) => p.to.x !== aim.x)).toBe(true)
  })

  it('a portal hop waiting on the drain keeps the plane it was pressed in: the plane switched meanwhile calls it off', async () => {
    await hopWaiting()
    useCyberspace.getState().cancel()
    const here = useCyberspace.getState().standing!
    const target = { ...here, x: here.x + 21n }
    const plane = useCyberspace.getState().plane
    const portal = useCyberspace.getState().hopTo(target, plane)
    await settle()
    useCyberspace.getState().togglePlane()
    expect(useCyberspace.getState().plane).not.toBe(plane)
    await expect(portal).resolves.toBeUndefined()
    for (let k = 0; k < 4; k++) { vi.advanceTimersByTime(SIGN_PATIENCE_MS + 1); await settle() }
    expect(posted.every((p) => p.to.x !== target.x)).toBe(true)
  })
})

/**
 * A segment of a walk never grows across a line above 2^12 (lib/walkSidestep.ts, arkinox, RULED 2026-12-06): the step
 * over it is a sidestep of its own, with a hop up to it and a hop on. So one walk there is three actions, and with a
 * signer on another device three requests, where it is one anywhere else.
 */
describe('a walk with a bunker across a line of the 2^12 grid, from a spawn 2 gibsons from it', () => {
  /** Out of WALK with the walk owed, its first proofs forgotten: what THE DRAIN asks for is counted from here. */
  async function leaveWalk(): Promise<number> {
    switchMode('view')
    await settle()
    posted.length = 0
    return bunker.asked
  }
  /** Answer each proof as it is asked for, until nothing is owed. */
  async function landWalk(): Promise<void> {
    for (let n = 0; walkDraining() && n < 10; n++) {
      await vi.waitFor(() => expect(posted.length > n || !walkDraining()).toBe(true))
      if (posted[n]) await useCyberspace.getState().applyProofMessage(done(posted[n]))
      await settle()
    }
    await vi.waitFor(() => expect(walkDraining()).toBe(false))
  }
  const actions = (): Array<string | undefined> => useCyberspace.getState().events.slice(1).map((e) => e.tags.find((t) => t[0] === 'A')?.[1])
  const sound = (): void => expect(firstBreak(buildChain(useCyberspace.getState().events, useCyberspace.getState().identity.pubkey))).toBeNull()

  it('signs a hop to the line, a sidestep over it and a hop on, three in all, and ends where the same walk ends elsewhere', async () => {
    // The same walk in the middle of a region: one hop, one signature.
    const plain = await bunkerWalk()
    const far = plain.here.z - start.z
    let before = await leaveWalk()
    switchMode('hop')
    await landWalk()
    expect(actions()).toEqual(['hop'])
    expect(bunker.asked - before).toBe(1)

    useWalk.getState().exit()
    bunker.atEdge = true
    const { here } = await bunkerWalk()
    const line = start.z & ~4095n
    expect(start.z - line).toBe(2n)
    expect(here.z).toBeLessThan(line)
    before = await leaveWalk()
    switchMode('hop')
    await landWalk()
    expect(actions()).toEqual(['hop', 'sidestep', 'hop'])
    expect(posted.map((p) => [p.from.z, p.to.z])).toEqual([[start.z, line], [line, line - 1n], [line - 1n, here.z]])
    expect(bunker.asked - before).toBe(3)
    expect(useCyberspace.getState().position).toEqual(here)
    expect(here).toEqual({ x: start.x, y: start.y, z: start.z + far })
    sound()
  })

  it('walking away from the line is one hop and one signature, as anywhere', async () => {
    bunker.atEdge = true
    const { here } = await bunkerWalk(180)
    expect(here.z).toBeGreaterThan(start.z)
    const before = await leaveWalk()
    switchMode('hop')
    await landWalk()
    expect(actions()).toEqual(['hop'])
    expect(bunker.asked - before).toBe(1)
    expect(useCyberspace.getState().position).toEqual(here)
    sound()
  })

  it('a signer that does not answer is asked twice for the first of the three and never for the others; once it answers, three signatures land you where you stood', async () => {
    bunker.atEdge = true
    const { here } = await bunkerWalk()
    let before = await leaveWalk()
    bunker.mode = 'hang'
    switchMode('hop')
    await vi.waitFor(() => expect(posted).toHaveLength(1))
    void useCyberspace.getState().applyProofMessage(done(posted[0]))
    await settle()
    vi.advanceTimersByTime(SIGN_PATIENCE_MS + 1)
    await settle()
    vi.advanceTimersByTime(DRAIN_RETRY_MS)
    await vi.waitFor(() => expect(posted).toHaveLength(2))
    void useCyberspace.getState().applyProofMessage(done(posted[1]))
    await settle()
    vi.advanceTimersByTime(SIGN_PATIENCE_MS + 1)
    await settle()
    for (let k = 0; k < 4; k++) { vi.advanceTimersByTime(DRAIN_RETRY_MAX_MS); await settle() }
    expect(posted[1].to).toEqual(posted[0].to)
    expect(bunker.asked - before).toBe(DRAIN_STEP_ASKS)
    expect(useCyberspace.getState().standing).toEqual(here)
    expect(JSON.parse(localStorage.getItem(TK())!).targets).toHaveLength(3)
    // The next natural turn, with the signer there again.
    bunker.mode = 'ok'
    before = await leaveWalk()
    switchMode('hop')
    await landWalk()
    expect(actions()).toEqual(['hop', 'sidestep', 'hop'])
    expect(bunker.asked - before).toBe(3)
    expect(useCyberspace.getState().position).toEqual(here)
    sound()
  })
})
