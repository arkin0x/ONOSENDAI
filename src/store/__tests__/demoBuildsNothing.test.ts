/**
 * demoBuildsNothing.test.ts - /demo builds nothing (owner ruling on #1128, store/tourBuilds.ts). While the tour runs,
 * a scene tap or Q mines nothing, E places nothing, F starts no smash, a charge's blast and a smash's clear take
 * nothing, no chunk is surveyed, the hotbar's PLACE lines nothing up, and a deploy lined up from anywhere stands down
 * before anything is signed. So for a player who was LIVE before the tour, EXIT turning LIVE back on sends nothing
 * from the tour: nothing waits and nothing is published. A newcomer who started the tour with a BUILD deploy lined up
 * has it stood down at the start, said once, and no placing session is left after. What signs and sends outside deploy
 * (a hide again, reseals, a door's changes, the take-downs) is refused in the same words: /demo publishes nothing.
 *
 * The field and its sharing are the real ones (TERRAIN opened at your home, surveyed, its layer published LIVE, as
 * terrainShare.test.ts does) against a mock relay; every key is the store's own throwaway, and nothing leaves the test.
 */

import 'fake-indexeddb/auto'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

vi.hoisted(() => {
  ;(globalThis as { WebSocket?: unknown }).WebSocket = class {
    static OPEN = 1
    readyState = 0
    onopen = null; onclose = null; onerror = null; onmessage = null
    send(): void {}
    close(): void {}
    addEventListener(): void {}
    removeEventListener(): void {}
  }
  if (typeof localStorage === 'undefined') {
    const m = new Map<string, string>()
    ;(globalThis as { localStorage?: Storage }).localStorage = {
      get length() { return m.size },
      clear: () => m.clear(),
      getItem: (k: string) => m.get(k) ?? null,
      key: (i: number) => [...m.keys()][i] ?? null,
      removeItem: (k: string) => { m.delete(k) },
      setItem: (k: string, v: string) => { m.set(k, String(v)) },
    }
  }
})

const published = vi.hoisted(() => [] as unknown[])
vi.mock('../../lib/relay', () => ({
  publish: vi.fn(async (ev: unknown) => { published.push(ev); return { ok: true } }),
  publishMany: vi.fn(async (a: unknown, b?: unknown) => { published.push(...(Array.isArray(a) && typeof a[0] !== 'string' ? a : [b])); return { ok: true } }),
  query: vi.fn(async () => []),
  queryEach: vi.fn(async () => []),
  queryAny: vi.fn(async () => []),
  relaySet: () => ['wss://relay.test'],
  subscribe: vi.fn(() => () => {}),
}))
vi.mock('../../lib/chains', async (orig) => ({
  ...(await orig() as object),
  fetchChain: vi.fn(async () => []),
  fetchChainEvents: vi.fn(async () => []),
  confirmChainEvents: vi.fn(async () => []),
}))
vi.mock('../../lib/workers', async (orig) => ({
  ...(await orig() as object),
  postProof: () => {},
  cancelProof: () => {},
}))

import { IDBFactory } from 'fake-indexeddb'
import { coordToXyz, hexToCoord } from 'cyberspace-core'
import { verifyEvent } from 'nostr-tools/pure'
import type { Filter } from 'nostr-tools/filter'
import { useCyberspace } from '../useCyberspace'
import { useWalk } from '../useWalk'
import { cellInReach, setTerrainSession, terrainSession, useTerrain } from '../useTerrain'
import { confirmTags, flush, resetShare, sceneDraws, setShareDeps } from '../terrainShare'
import { useDemo } from '../useDemo'
import { useShards } from '../useShards'
import { useBuilder } from '../useBuilder'
import { useToast } from '../useToast'
import { usePublished } from '../usePublished'
import { useItemFeed } from '../useItemFeed'
import { startHeld, useHotbarReturn } from '../hotbarPlace'
// In the app the HUD loads it: its stand-down for the tour (store/tourBuilds.ts) is registered as it loads.
import '../placeSession'
import { TOUR_BUILDS_NOTHING, tourBuildsNothing } from '../tourBuilds'
import { holdSmash } from '../../lib/blueprint/smashRun'
import { useSmashHold } from '../../terrain/smashHold'
import { forgetBuilderRecords } from '../../lib/terrain/builderKey'
import { LAYER_KIND, builderKeyValid } from '../../lib/terrain/blockLayer'
import { generate } from '../../lib/terrain/generate'
import type { KeyStatus } from '../../lib/terrain/layerReader'
import { chunkKey, chunkOf } from '../../lib/terrain/coords'
import { EMPTY, kindId } from '../../lib/terrain/blocks'
import { spawnTemplate, type NostrEvent } from '../../lib/events'
import type { RayHit } from '../../lib/terrain/raycast'

const T = () => useTerrain.getState()
const S = () => useCyberspace.getState()
const settle = (ms = 40): Promise<void> => new Promise((r) => setTimeout(r, ms))
const pendingOps = (): number => [...terrainSession!.pending.values()].reduce((n, l) => n + l.length, 0)
/** What the canonical relay was sent: layers (and anything else) through the share's own publish. */
let sent: NostrEvent[] = []
/** The mock canonical relay: what it holds. */
let held: NostrEvent[] = []

function matches(f: Filter, e: NostrEvent): boolean {
  if (f.ids && !f.ids.includes(e.id)) return false
  if (f.kinds && !f.kinds.includes(e.kind)) return false
  if (f.authors && !f.authors.includes(e.pubkey)) return false
  for (const [k, v] of Object.entries(f)) {
    if (!/^#[a-zA-Z]$/.test(k)) continue
    if (!e.tags.some((t) => t[0] === k[1] && (v as string[]).includes(t[1]))) return false
  }
  return true
}

/** The highest solid cell in reach of your avatar, in the chunk you stand in (cs offsets). */
function groundInReach(): [number, number, number] {
  const s = terrainSession!
  for (let y = 31; y >= 1; y--) for (let z = 0; z < 32; z++) for (let x = 0; x < 32; x++) {
    if (s.world.blockCs(x, y, z) === EMPTY || s.world.blockCs(x, y + 1, z) !== EMPTY) continue
    if (cellInReach(s, [x, y, z])) return [x, y, z]
  }
  throw new Error('no ground in reach')
}

/** TERRAIN open in your home chunk, surveyed. */
async function openSurveyed(): Promise<string> {
  if (!T().active) await T().enter()
  const cs = S()
  const s = terrainSession!
  const key = s.world.slotAtCs(Number(cs.position.x - s.world.origin.x), Number(cs.position.y - s.world.origin.y), Number(cs.position.z - s.world.origin.z))!.key
  if (!s.world.slotByKey(key)?.surveyed) await T().survey(key)
  await settle()
  return key
}

beforeEach(async () => {
  if (useDemo.getState().active) useDemo.getState().exit()
  if (T().active) await T().exit()
  setTerrainSession(null)
  useTerrain.setState({ active: false, loading: false, message: null })
  ;(globalThis as { indexedDB: IDBFactory }).indexedDB = new IDBFactory()
  resetShare()
  sceneDraws(false)
  forgetBuilderRecords()
  sent = []
  held = []
  published.length = 0
  useWalk.setState({ gravity: false })
  useShards.setState({ pending: null, deployStatus: 'idle' })
  useHotbarReturn.setState({ on: false, terrainFrom: null })
  // The store's own throwaway key, signing locally, standing at its home; LIVE.
  const c = coordToXyz(hexToCoord(S().identity.pubkey))
  const at = { x: c.x, y: c.y, z: c.z }
  useCyberspace.setState({ events: [], signerKind: 'local', position: { ...at }, cursor: { ...at }, anchor: { ...at }, plane: c.plane as 0 | 1, walking: false, spectate: null, exploreIndex: null, transit: null, focus: null, live: true })
  setShareDeps({
    live: () => S().live,
    publish: async (ev) => { sent.push(ev); held.push(ev); return { ok: true } },
    query: async (f) => held.filter((e) => matches(f, e)),
    keyStatus: async (author, keys) => new Map<string, KeyStatus>(keys.map((k) => [k, builderKeyValid(k, held.filter((e) => e.pubkey === author && e.kind === 3333)) ? 'valid' : 'void'])),
    ground: async (b, r) => generate(b, null, r).blocks,
    muted: () => new Set(),
    follows: async () => [],
    othersNear: () => false,
    verify: (ev) => verifyEvent(ev as never),
    now: () => Date.now(),
  })
  // Your spawn names the device's builder key, and the relay holds it: your layers may go out.
  await T().enter()
  const spawn = await S().signEvent(spawnTemplate(S().identity.pubkey, Math.floor(Date.now() / 1000)))
  held.push(spawn)
  useCyberspace.setState({ events: [spawn] })
  await confirmTags()
  await settle(100)
  // Built before the tour, LIVE: the survey goes out, so the tour starts with nothing waiting.
  await openSurveyed()
  T().carry(kindId(terrainSession!.world.blockCs(...groundInReach())), 3)
  await flush('before the tour')
  await settle(100)
})

afterEach(async () => {
  if (useDemo.getState().active) useDemo.getState().exit()
  if (T().active) await T().exit()
})

/** Back in TERRAIN after the tour's own scene, where the walk step stands you (MAIN). */
async function inMainOnTour(): Promise<void> {
  expect(useDemo.getState().active).toBe(true)
  expect(tourBuildsNothing()).toBe(true)
  await openSurveyed()
  expect(T().active).toBe(true)
}

describe('/demo builds nothing', () => {
  it('LIVE before the tour: everything tried on it is refused, and after EXIT nothing waits and nothing is published', async () => {
    // The relay took what was built before the tour (the pipe is a real one), and nothing waits.
    const layersBefore = sent.filter((e) => e.kind === LAYER_KIND).length
    expect(layersBefore).toBeGreaterThan(0)
    const sentBefore = sent.length
    const before = pendingOps()
    useDemo.getState().start()
    expect(useCyberspace.getState().live).toBe(false)
    await inMainOnTour()
    const g = groundInReach()
    const block = terrainSession!.world.blockCs(...g)
    const hit: RayHit = { cell: g, normal: [0, 1, 0], distance: 2 }

    // A scene tap or Q: mines nothing, says why.
    expect(T().mine(hit)).toBe(false)
    expect(T().message).toBe(TOUR_BUILDS_NOTHING)
    // E: places nothing, on a face or in open air.
    expect(T().place(hit)).toBe(false)
    expect(T().place(null, { cell: [g[0], g[1] + 3, g[2]], eye: [16, 17, 16] })).toBe(false)
    // F: no hold, no swing.
    holdSmash()
    expect(useSmashHold.getState().since).toBeNull()
    // A smash's clear and a charge's blast take nothing.
    expect(T().clear([g])).toBe(TOUR_BUILDS_NOTHING)
    expect(T().blast([g])).toEqual([])
    // No chunk is surveyed or developed.
    const p = S().position
    const next = chunkKey(chunkOf(p.x + 64n, p.y, p.z, S().plane))
    await T().survey(next)
    await T().develop(next)
    expect(terrainSession!.world.slotByKey(next)?.surveyed ?? false).toBe(false)
    // The hotbar's PLACE lines nothing up; a deploy lined up from anywhere stands down, and DEPLOY sends nothing.
    expect(startHeld({ kind: 'shard', id: 'x' })).toBe(TOUR_BUILDS_NOTHING)
    useShards.getState().startDeployMessage('from the tour')
    expect(useShards.getState().pending).toBeNull()
    await useShards.getState().deploy(true)
    // What signs and sends outside deploy is refused too, in the same words: a hide again, a chest's reseal and its
    // changes, a door's, and the take-downs (DELETE, a door removed, a published object retracted).
    const sh = useShards.getState()
    const lock = { pubkey: 'e'.repeat(64), label: 'a key' }
    expect(await sh.hideAgain('x')).toBe(TOUR_BUILDS_NOTHING)
    expect(await sh.convertToDoor('x')).toBe(TOUR_BUILDS_NOTHING)
    expect(await sh.removeFromChest('x')).toBe(TOUR_BUILDS_NOTHING)
    expect(await sh.resealChest('x', { name: 'c', lock, requires: '', contents: [] } as never)).toBe(TOUR_BUILDS_NOTHING)
    expect(await sh.resealDoor('x', { name: 'd', lock, requires: '' })).toBe(TOUR_BUILDS_NOTHING)
    expect(await sh.sealIntoRoom('x', ['y'])).toBe(TOUR_BUILDS_NOTHING)
    expect(await sh.deleteDoor('x', true)).toBe(TOUR_BUILDS_NOTHING)
    await sh.deleteInstance('x')
    expect(useToast.getState().toast?.meta).toBe(TOUR_BUILDS_NOTHING)
    expect(await usePublished.getState().retract({ id: 'x' } as never)).toBe(false)
    expect(await useItemFeed.getState().publish({ itemPubkey: 'f'.repeat(64) } as never)).toBe(TOUR_BUILDS_NOTHING)

    expect(terrainSession!.world.blockCs(...g)).toBe(block)
    expect(pendingOps()).toBe(before)
    expect(T().waiting).toBe(0)

    useDemo.getState().exit()
    expect(tourBuildsNothing()).toBe(false)
    // LIVE again, as before the tour: what waited would go out now (store/terrainShare.ts liveChanged).
    expect(S().live).toBe(true)
    await settle(150)
    if (T().active) await T().exit()
    await settle(150)
    expect(pendingOps()).toBe(before)
    expect(sent.length).toBe(sentBefore)
    expect(published).toEqual([])

    // The same hands after the tour build again, and it goes out: the field and the relay above were real ones.
    await openSurveyed()
    expect(T().mine({ cell: groundInReach(), normal: [0, 1, 0], distance: 2 })).toBe(true)
    expect(pendingOps()).toBe(before + 1)
    await flush('after the tour')
    await settle(150)
    expect(sent.filter((e) => e.kind === LAYER_KIND).length).toBeGreaterThan(layersBefore)
  })

  it('a tour started with nothing lined up says nothing of it', async () => {
    if (T().active) await T().exit()
    useToast.getState().dismiss()
    useDemo.getState().start()
    expect(useToast.getState().toast?.label).not.toBe('NOT PLACED')
  })

  it('a BUILD deploy lined up as the tour starts stands down, and no placing session is left after the tour', async () => {
    if (T().active) await T().exit()
    useShards.getState().startDeployMessage('lined up before the tour')
    useBuilder.setState({ active: true, quiet: false, via: 'build' })
    useHotbarReturn.setState({ on: true, terrainFrom: null })
    useToast.getState().dismiss()
    useDemo.getState().start()
    expect(useShards.getState().pending).toBeNull()
    // Said once, so the cancel is never silent.
    expect(useToast.getState().toast).toMatchObject({ label: 'NOT PLACED', meta: TOUR_BUILDS_NOTHING })
    expect(useBuilder.getState().active).toBe(false)
    expect(useHotbarReturn.getState().on).toBe(false)
    useDemo.getState().exit()
    await settle(40)
    expect(useShards.getState().pending).toBeNull()
    expect(useBuilder.getState().active).toBe(false)
    expect(published).toEqual([])
  })
})
