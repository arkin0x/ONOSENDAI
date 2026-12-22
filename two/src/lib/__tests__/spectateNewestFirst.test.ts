/**
 * spectateNewestFirst.test.ts - SPECTATE on someone this client knows nothing
 * of shows them where their newest action puts them as soon as that one event
 * is heard, not when their whole chain is in (owner, 2026-12-12: "when I
 * spectate arkinox (me) from a new identity in a private tab, it loads
 * arkinox's entire chain before I can see his current position; this takes
 * like 10 seconds"). The same for a beacon flare's SPECTATE: a fresh identity
 * far from the flare sees its plume once the view stands at the lighter
 * ("the private tab never got the in-scene flare, only the chip notification").
 *
 * The relay is held: the whole chain answers only when the test lets it, and
 * the newest action asked alone (lib/chains.ts askNewestAction) answers when
 * the test says.
 */

import { beforeEach, describe, expect, it, vi } from 'vitest'

vi.hoisted(() => {
  if (typeof localStorage !== 'undefined') return
  const mem = new Map<string, string>()
  ;(globalThis as { localStorage?: unknown }).localStorage = {
    getItem: (k: string) => mem.get(k) ?? null,
    setItem: (k: string, v: string) => { mem.set(k, String(v)) },
    removeItem: (k: string) => { mem.delete(k) },
    clear: () => { mem.clear() },
  }
})

const relay = vi.hoisted(() => ({
  events: [] as unknown[],
  fail: false,
  pending: [] as Array<() => void>,
  /** Each newest-action question asked, and how to answer it. */
  asks: [] as Array<{ pubkey: string; answer: (ev: unknown) => void }>,
}))
vi.mock('../chains', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../chains')>()),
  fetchChainEvents: () => new Promise((resolve, reject) => {
    relay.pending.push(() => (relay.fail ? reject(new Error('unreachable')) : resolve(relay.events)))
  }),
  askNewestAction: (pubkey: string) => new Promise((resolve) => { relay.asks.push({ pubkey, answer: resolve }) }),
  watchAuthor: () => () => {},
}))

import { finalizeEvent, generateSecretKey, getPublicKey } from 'nostr-tools/pure'
import { coordToXyz, hexToCoord } from 'cyberspace-core'
import { useCyberspace } from '../../store/useCyberspace'
import { usePresence } from '../../store/usePresence'
import { useRoster } from '../../store/useRoster'
import { useBuilder } from '../../store/useBuilder'
import { spectate, stopSpectating } from '../spectator'
import { resetChainStops, setV1HopListForTests } from '../chainStop'
import { loadV1HopList } from '../v1HopList'
import { buildChain, hopTemplate, spawnTemplate, type ActionEvent, type NostrEvent } from '../events'
import { forgetNeighborChains } from '../neighborChains'
import { FLARE_LIFE_S, type Flare } from '../flare/flareEvent'
import { spectateFlare } from '../../store/flareView'
import { plumesFrom } from '../../scene/Flares'
import { shownFlares } from '../../store/useFlares'

const S = () => useCyberspace.getState()
const camera = () => ({ position: S().anchor, plane: S().anchorPlane })
async function settle(): Promise<void> {
  for (let i = 0; i < 5; i++) await Promise.resolve()
}
/** The whole chain answers. */
async function chainAnswers(): Promise<void> {
  relay.pending.splice(0).forEach((f) => f())
  await settle()
}
/** Every newest-action question answers `a`. */
async function newestAnswers(a: ActionEvent | null): Promise<void> {
  relay.asks.splice(0).forEach((q) => q.answer(a))
  await settle()
}

const sk = generateSecretKey()
const pk = getPublicKey(sk)
const theirSpawn = coordToXyz(hexToCoord(pk))
const spawnEv = finalizeEvent(spawnTemplate(pk, 100), sk)
function hop(prev: NostrEvent, at: number, dx: bigint): NostrEvent {
  const prevC = prev.tags.find((t) => t[0] === 'C')![1]
  const from = coordToXyz(hexToCoord(prevC))
  return finalizeEvent(hopTemplate({
    createdAt: at, genesisId: spawnEv.id, previousId: prev.id, prevCoordHex: prevC,
    to: { x: from.x + dx, y: from.y, z: from.z }, plane: from.plane, proofHash: '1'.repeat(64), mn: '0'.repeat(16), mp: '00',
  }), sk)
}
// Far from their spawn: two sectors along (a sector is 2^30 gibsons a side), so a flare at their head is not drawn
// from their spawn.
const h1 = hop(spawnEv, 110, 1n << 30n)
const h2 = hop(h1, 120, 1n << 30n)
const chain = buildChain([spawnEv, h1, h2], pk)
const head = chain[chain.length - 1]
const spawnAt = { position: { x: theirSpawn.x, y: theirSpawn.y, z: theirSpawn.z }, plane: theirSpawn.plane }
const headAt = { position: head.position, plane: head.plane }

let list: ReadonlySet<string>

beforeEach(async () => {
  list ??= await loadV1HopList()
  setV1HopListForTests(list)
  stopSpectating()
  relay.pending.splice(0)
  relay.asks.splice(0)
  relay.fail = false
  relay.events = [spawnEv, h1, h2]
  resetChainStops()
  forgetNeighborChains()
  usePresence.setState({ people: {} })
  useRoster.setState({ list: [], events: {} })
  useCyberspace.setState({ exploreIndex: null, spectate: null, focus: null, transit: null, walking: false, targets: {} })
})

describe('SPECTATE on someone this client knows nothing of', () => {
  it('stands at their newest action as soon as it is heard, while the whole chain is still being read', async () => {
    void spectate(pk)
    expect(camera()).toEqual(spawnAt)
    // One question, for them.
    expect(relay.asks.map((q) => q.pubkey)).toEqual([pk])
    await newestAnswers(head)
    expect(S().spectate?.status).toBe('loading')
    expect(camera()).toEqual(headAt)
    expect(S().spectate?.lastActive).toBe(head.createdAt)
    // The chain, when it is in, agrees, and brings their trail.
    await chainAnswers()
    expect(S().spectate?.status).toBe('live')
    expect(S().focusChain()).toHaveLength(3)
    expect(camera()).toEqual(headAt)
  })

  it('stays at their newest action when the chain cannot be read', async () => {
    relay.fail = true
    void spectate(pk)
    await newestAnswers(head)
    await chainAnswers()
    expect(S().spectate?.status).toBe('error')
    expect(camera()).toEqual(headAt)
  })

  it('an answer heard after the chain changes nothing: the chain has the last word', async () => {
    void spectate(pk)
    await chainAnswers()
    expect(camera()).toEqual(headAt)
    await newestAnswers(chain[1])
    expect(camera()).toEqual(headAt)
  })

  it('no answer: their spawn, as before, until the chain is in', async () => {
    void spectate(pk)
    await newestAnswers(null)
    expect(camera()).toEqual(spawnAt)
    await chainAnswers()
    expect(camera()).toEqual(headAt)
  })

  it('an answer for a spectation already left or replaced is dropped', async () => {
    void spectate(pk)
    stopSpectating()
    await newestAnswers(head)
    expect(S().spectate).toBeNull()

    const other = getPublicKey(generateSecretKey())
    void spectate(pk)
    void spectate(other)
    relay.asks.filter((q) => q.pubkey === pk).forEach((q) => q.answer(head))
    await settle()
    expect(S().spectate?.pubkey).toBe(other)
    expect(camera()).not.toEqual(headAt)
  })

  it('an older answer than what was known does not move them back', async () => {
    useRoster.setState({ list: [head] })
    void spectate(pk)
    expect(camera()).toEqual(headAt)
    await newestAnswers(chain[1])
    expect(camera()).toEqual(headAt)
  })

  it('a newer answer than the AVATARS list held moves them on', async () => {
    useRoster.setState({ list: [chain[1]] })
    void spectate(pk)
    expect(camera()).toEqual({ position: chain[1].position, plane: chain[1].plane })
    await newestAnswers(head)
    expect(camera()).toEqual(headAt)
  })

  it('is not asked of someone presence holds (watched live, its stops applied)', () => {
    usePresence.setState({ people: { [pk]: { pubkey: pk, position: chain[1].position, plane: chain[1].plane, lastActive: chain[1].createdAt, type: 'hop', checkedAt: chain[1].createdAt, actionId: chain[1].id, frozen: true } } })
    void spectate(pk)
    expect(relay.asks).toHaveLength(0)
  })

  it('in BUILD the build cursor goes to their newest action', async () => {
    useBuilder.getState().enter('build')
    void spectate(pk)
    expect(S().cursor).toEqual(spawnAt.position)
    await newestAnswers(head)
    expect(S().cursor).toEqual(head.position)
    useBuilder.getState().exit()
  })
})

describe('a beacon flare\'s SPECTATE from a fresh identity far away', () => {
  it('draws the plume once their newest action is heard, before their chain is in', async () => {
    const now = Math.floor(Date.now() / 1000)
    // Lit a few gibsons from where they stand, as PLACE stands one in a cell beside them.
    const flare: Flare = { id: 'f'.repeat(64), pubkey: pk, at: { x: head.position.x + 3n, y: head.position.y, z: head.position.z }, plane: head.plane, block: 42, chainId: head.id, createdAt: now - 5, expiresAt: now - 5 + FLARE_LIFE_S }
    const me = getPublicKey(generateSecretKey())
    const plumes = (): number => plumesFrom(shownFlares({ live: [flare], own: null }, me, new Set(), now), S().anchor, S().anchorPlane).length
    spectateFlare(flare)
    // At their spawn, two sectors off: no plume.
    expect(plumes()).toBe(0)
    await newestAnswers(head)
    expect(S().spectate?.status).toBe('loading')
    expect(plumes()).toBe(1)
  })
})
