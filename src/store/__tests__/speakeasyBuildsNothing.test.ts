/**
 * speakeasyBuildsNothing.test.ts - SPEAKEASY MODE (lib/speakeasyRoute.ts): inside a speakeasy, terrain and your bags
 * change nothing, quietly (store/useTerrain.ts buildsInside, store/useShards.ts bagsInside). Your blocks live in one
 * world per identity and your bags in one list, so a change made inside would ride out to the main relays with the
 * next change made outside. Mining, placing, a blast, a smash, a survey and a develop do nothing and say nothing; a
 * deploy lined up stands down; the bag actions say the plain fact. What waited from outside is signed for nothing
 * while inside (LOCAL then LIVE, a reload, a flush), and goes to the main relays once back in normal cyberspace (EXIT,
 * or the quiet return when your place leaves the region).
 *
 * The field and its sharing are the real ones, as demoBuildsNothing.test.ts has them, against a mock relay.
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
import { useShards } from '../useShards'
import '../useBuilder'
import { useToast } from '../useToast'
import { CHARGE_KEPT, useQuarry } from '../useQuarry'
import { useSmashFx } from '../useSmashFx'
import '../usePublished'
import '../useItemFeed'
import { useHotbarReturn } from '../hotbarPlace'
import '../placeSession'
import { SPEAKEASY_BAGS } from '../useShards'
import { activeSpeakeasy, enterSpeakeasy, exitSpeakeasy, setSpeakeasyHere, useSpeakeasyMode } from '../speakeasyMode'
import type { Speakeasy } from '../../lib/speakeasy'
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
  useSpeakeasyMode.setState({ place: null, here: [], active: null })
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
  // Built before, LIVE: the survey goes out, so nothing waits.
  await openSurveyed()
  T().carry(kindId(terrainSession!.world.blockCs(...groundInReach())), 3)
  await flush('before')
  await settle(100)
})

afterEach(async () => {
  useSpeakeasyMode.setState({ place: null, here: [], active: null })
  if (T().active) await T().exit()
})

const ROOM: Speakeasy = { region: 'abc', name: null, url: 'wss://relay.onosendai.tech/C/abc', created_at: 1 }
const INSIDE = 'abc' + '0'.repeat(61)
const OUTSIDE = 'f'.repeat(64)

function enter(): void {
  setSpeakeasyHere(INSIDE, [ROOM])
  expect(enterSpeakeasy(ROOM)).toBe(true)
}

describe('inside a speakeasy, terrain and your bags change nothing', () => {
  it('mining, placing, a blast, a smash, a survey, a develop: nothing, and nothing said; after EXIT nothing waits or is sent', async () => {
    const sentBefore = sent.length
    const g = groundInReach()
    const hit: RayHit = { cell: g, normal: [0, 1, 0], distance: 2 }
    enter()
    // Entering reads the field again, from the speakeasy (store/useTerrain.ts).
    await settle(200)
    const before = pendingOps()
    useTerrain.setState({ message: null })
    expect(T().mine(hit)).toBe(false)
    expect(T().place(hit)).toBe(false)
    expect(T().place(null, { cell: [g[0], g[1] + 3, g[2]], eye: [16, 17, 16] })).toBe(false)
    holdSmash()
    expect(useSmashHold.getState().since).toBeNull()
    expect(T().clear([g])).toBe('')
    expect(T().blast([g])).toEqual([])
    const p = S().position
    const next = chunkKey(chunkOf(p.x + 64n, p.y, p.z, S().plane))
    await T().survey(next)
    await T().develop(next)
    expect(terrainSession!.world.slotByKey(next)?.surveyed ?? false).toBe(false)
    // Nothing said: no line of instructions in the HUD.
    expect(T().message).toBeNull()
    expect(pendingOps()).toBe(before)
    await flush('inside')
    await settle(100)
    exitSpeakeasy()
    await settle(150)
    expect(pendingOps()).toBe(before)
    expect(sent.length).toBe(sentBefore)
  })

  it('a charge armed outside that goes off inside is not spent: no blast, no sound or shatter, and it is back in the bag', async () => {
    const g = groundInReach()
    const block = terrainSession!.world.blockCs(...g)
    expect(useQuarry.getState().arm([g[0], g[1] + 1, g[2]])).toBe(true)
    const [charge] = useQuarry.getState().charges
    const charges = T().inventory.charges ?? 0
    const shows = vi.spyOn(useSmashFx.getState(), 'start')
    enter()
    await settle(200)
    const before = pendingOps()
    await useQuarry.getState().detonate(charge.id)
    await settle(50)
    expect(useQuarry.getState().charges).toEqual([])
    expect(shows).not.toHaveBeenCalled()
    expect(T().inventory.charges ?? 0).toBe(charges + 1)
    expect(T().message).toBe(CHARGE_KEPT)
    expect(terrainSession!.world.blockCs(...g)).toBe(block)
    expect(pendingOps()).toBe(before)
    shows.mockRestore()
    // Taken from storage: a reload outside never lights it again.
    exitSpeakeasy()
    await settle(150)
    expect(useQuarry.getState().charges).toEqual([])
  })

  it('your bags: a deploy stands down quietly; every bag action says the plain fact; nothing is published', async () => {
    enter()
    useToast.getState().dismiss()
    useShards.getState().startDeployMessage('inside')
    expect(useShards.getState().pending).toBeNull()
    await useShards.getState().deploy(true)
    expect(useToast.getState().toast).toBeNull()
    const sh = useShards.getState()
    const lock = { pubkey: 'e'.repeat(64), label: 'a key' }
    expect(await sh.hideAgain('x')).toBe(SPEAKEASY_BAGS)
    expect(await sh.convertToDoor('x')).toBe(SPEAKEASY_BAGS)
    expect(await sh.removeFromChest('x')).toBe(SPEAKEASY_BAGS)
    expect(await sh.resealChest('x', { name: 'c', lock, requires: '', contents: [] } as never)).toBe(SPEAKEASY_BAGS)
    expect(await sh.resealDoor('x', { name: 'd', lock, requires: '' })).toBe(SPEAKEASY_BAGS)
    expect(await sh.sealIntoRoom('x', ['y'])).toBe(SPEAKEASY_BAGS)
    expect(await sh.deleteDoor('x', true)).toBe(SPEAKEASY_BAGS)
    expect(await sh.broadcast('x')).toBe(false)
    expect(useShards.getState().broadcastError).toBe(SPEAKEASY_BAGS)
    await sh.deleteInstance('x')
    expect(useToast.getState().toast?.meta).toBe(SPEAKEASY_BAGS)
    expect(published).toEqual([])
    // Back in normal cyberspace, as ever.
    exitSpeakeasy()
    useShards.getState().startDeployMessage('outside')
    expect(useShards.getState().pending).not.toBeNull()
    useShards.getState().cancelDeploy()
  })

  it('a deploy lined up when you enter stands down', async () => {
    useShards.getState().startDeployMessage('lined up')
    expect(useShards.getState().pending).not.toBeNull()
    enter()
    expect(useShards.getState().pending).toBeNull()
  })

  it('what waited from outside is signed for nothing inside (a flush, LOCAL then LIVE, a reload), and goes out after the quiet return', async () => {
    const layersBefore = sent.filter((e) => e.kind === LAYER_KIND).length
    const before = pendingOps()
    // Built outside: it waits.
    useCyberspace.setState({ live: false })
    expect(T().mine({ cell: groundInReach(), normal: [0, 1, 0], distance: 2 })).toBe(true)
    expect(pendingOps()).toBe(before + 1)
    enter()
    // LIVE again while inside: nothing goes.
    useCyberspace.setState({ live: true })
    await flush('live')
    await settle(150)
    if (T().active) await T().exit()
    await settle(150)
    expect(sent.filter((e) => e.kind === LAYER_KIND).length).toBe(layersBefore)
    expect(activeSpeakeasy()).not.toBeNull()
    // The place leaves the region: the quiet return, and what waited goes to the main relays (at once when TERRAIN is
    // open; here it was closed, so with the next share, as for anything kept waiting on the device).
    setSpeakeasyHere(OUTSIDE, [])
    expect(activeSpeakeasy()).toBeNull()
    await settle(150)
    await openSurveyed()
    await flush('back')
    await settle(300)
    expect(sent.filter((e) => e.kind === LAYER_KIND).length).toBeGreaterThan(layersBefore)
  })
})
