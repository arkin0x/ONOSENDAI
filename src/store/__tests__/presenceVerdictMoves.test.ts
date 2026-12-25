/**
 * presenceVerdictMoves.test.ts - someone near you whose chain is proven broken goes back to their spawn (trust then
 * verify, ruling 1 of 12-25: "back to spawn", which replaces the 10-07 freeze at the last valid spot for other players;
 * ideation/TRUST-THEN-VERIFY.md design step 4). store/usePresence.ts.
 *
 * - A break a chain read proves (a step that does not follow, a proof the relay's rules reject, a fork) puts them at
 *   their own key's spawn coordinate, and every later action under that spawn keeps them there until they post a new
 *   spawn. A newest action whose own proof fails alone moves no one (coordinator, 12-25): it leaves them drawn and
 *   uncounted, and only a chain read that agrees sends them home, so a version mismatch or a one-off bad check never
 *   moves a real player.
 * - The move fades: they fade out where they were drawn (VERDICT_FADE_MS) and, when their spawn is near you too, fade
 *   in there after it. When their spawn is elsewhere they leave, after the same fade.
 * - Missing is not invalid: a chain with a hole the relays do not fill moves no one.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const onRelays = new Map<string, NostrEvent[]>()
vi.mock('../../lib/chains', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../lib/chains')>()),
  fetchChainEvents: async (pubkey: string) => [...(onRelays.get(pubkey) ?? [])],
}))
vi.mock('../../lib/relay', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../lib/relay')>()),
  query: async () => [],
  queryEach: async () => [{ url: 'wss://relay.test/', outcome: 'answered' as const, events: [] }],
}))
vi.mock('../../lib/chime', () => ({ chime: () => {} }))

if (typeof localStorage === 'undefined') {
  const mem = new Map<string, string>()
  ;(globalThis as { localStorage?: unknown }).localStorage = {
    getItem: (k: string) => mem.get(k) ?? null,
    setItem: (k: string, v: string) => { mem.set(k, String(v)) },
    removeItem: (k: string) => { mem.delete(k) },
    clear: () => { mem.clear() },
  }
}

import { finalizeEvent, generateSecretKey, getPublicKey } from 'nostr-tools/pure'
import { coordToXyz, hexToCoord } from 'cyberspace-core'
import { positionHex, spawnTemplate, type NostrEvent } from '../../lib/events'
import { forgetNeighborChains } from '../../lib/neighborChains'
import { headCheckDeps, resetHeadChecks, type HeadVerdict } from '../../lib/headCheck'
import { chainProofDeps } from '../../lib/chainProofs'
import { useCyberspace } from '../useCyberspace'
import { BROKEN_KEPT, VERDICT_FADE_MS, checkChain, drainChainChecks, stopPresence, usePresence } from '../usePresence'
import { hopEvent } from '../../lib/__tests__/chainFixtures'
import type { Position } from '../../lib/space'

const SECTOR = 1n << 30n

/** A neighbor: spawn, a valid hop, a hop that starts elsewhere (a proven break), one after it, a respawn and a hop on it. */
function neighbor() {
  const sk = generateSecretKey()
  const pk = getPublicKey(sk)
  const home = coordToXyz(hexToCoord(pk))
  const at = (dy: bigint): Position => ({ x: home.x, y: home.y + dy, z: home.z })
  const hex = (p: Position): string => positionHex(p, home.plane)
  const sign = (e: NostrEvent): NostrEvent => finalizeEvent({ kind: e.kind, created_at: e.created_at, content: '', tags: e.tags }, sk) as NostrEvent
  const spawn = finalizeEvent(spawnTemplate(pk, 1_000), sk) as NostrEvent
  const hop1 = sign(hopEvent({ pubkey: pk, createdAt: 1_010, genesisId: spawn.id, previousId: spawn.id, c: pk, to: at(1n), plane: home.plane }))
  const stray = sign(hopEvent({ pubkey: pk, createdAt: 1_020, genesisId: spawn.id, previousId: hop1.id, c: hex(at(7n)), to: at(8n), plane: home.plane }))
  const later = sign(hopEvent({ pubkey: pk, createdAt: 1_030, genesisId: spawn.id, previousId: stray.id, c: hex(at(8n)), to: at(9n), plane: home.plane }))
  /** A second hop naming the spawn as the action before it: with hop1, a fork. */
  const branch = sign(hopEvent({ pubkey: pk, createdAt: 1_015, genesisId: spawn.id, previousId: spawn.id, c: pk, to: at(2n), plane: home.plane }))
  /** A hop whose action before it never reaches the relays. */
  const afterHole = sign(hopEvent({ pubkey: pk, createdAt: 1_040, genesisId: spawn.id, previousId: 'ee'.repeat(32), c: hex(at(4n)), to: at(5n), plane: home.plane }))
  const spawn2 = finalizeEvent(spawnTemplate(pk, 2_000), sk) as NostrEvent
  const hopB = sign(hopEvent({ pubkey: pk, createdAt: 2_010, genesisId: spawn2.id, previousId: spawn2.id, c: pk, to: at(3n), plane: home.plane }))
  return { pk, home: { x: home.x, y: home.y, z: home.z }, plane: home.plane, at, spawn, hop1, stray, later, branch, afterHole, spawn2, hopB }
}

const person = (pk: string) => usePresence.getState().people[pk]
const fading = (pk: string) => usePresence.getState().fading[pk]
/** What each event's head check says, by id: pass unless set. */
const heads = new Map<string, HeadVerdict>()
const realRun = headCheckDeps.run
/** What each step's proof check in a chain read says, by id: pass unless set (the fixture proofs are stand-ins). */
const proofs = new Map<string, HeadVerdict>()
const realProofRun = chainProofDeps.run

beforeEach(() => {
  stopPresence()
  forgetNeighborChains()
  resetHeadChecks()
  onRelays.clear()
  heads.clear()
  // The fixture hops carry stand-in proofs: their head checks say what each test sets.
  headCheckDeps.run = async (c) => heads.get(c.claim.eventId ?? '') ?? 'pass'
  proofs.clear()
  chainProofDeps.run = async (items) => {
    const out: HeadVerdict[] = []
    for (const i of items) { const v = proofs.get(i.id) ?? 'pass'; out.push(v); if (v !== 'pass') break }
    return out
  }
  usePresence.setState({ people: {}, sector: null, loading: false, arrivals: 0, lastArrivalAt: null })
})
afterEach(() => {
  headCheckDeps.run = realRun
  chainProofDeps.run = realProofRun
  vi.useRealTimers()
})

const settle = async (): Promise<void> => { for (let i = 0; i < 5; i++) await Promise.resolve() }

describe('a proven break sends them back to their spawn', () => {
  it('a step that does not follow puts them at their spawn, not where the chain stopped, and they fade out where they were', async () => {
    const n = neighbor()
    useCyberspace.setState({ position: n.home })
    onRelays.set(n.pk, [n.spawn, n.hop1, n.stray])
    usePresence.getState().ingest(n.stray)
    expect(person(n.pk)).toMatchObject({ position: n.at(8n), frozen: false })
    await drainChainChecks()
    expect(person(n.pk)).toMatchObject({ position: n.home, plane: n.plane, frozen: true })
    expect(person(n.pk).verdictAt).toBeTypeOf('number')
    expect(fading(n.pk)).toMatchObject({ position: n.at(8n), plane: n.plane })
  })

  it('the fade-out goes once VERDICT_FADE_MS is up', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
    const n = neighbor()
    useCyberspace.setState({ position: n.home })
    onRelays.set(n.pk, [n.spawn, n.hop1, n.stray])
    usePresence.getState().ingest(n.stray)
    await drainChainChecks()
    expect(fading(n.pk)).toBeDefined()
    await vi.advanceTimersByTimeAsync(VERDICT_FADE_MS - 1)
    expect(fading(n.pk)).toBeDefined()
    await vi.advanceTimersByTimeAsync(1)
    expect(fading(n.pk)).toBeUndefined()
  })

  it('when their spawn is not near you they leave, fading out where they stood', async () => {
    const n = neighbor()
    // You stand beside where the stray hop lands, far from their spawn.
    const there = { ...n.at(8n), x: n.at(8n).x ^ (64n * SECTOR) }
    useCyberspace.setState({ position: there })
    onRelays.set(n.pk, [n.spawn, n.hop1, n.stray])
    // Seen here before the read, as a backfill of their newest action would place them.
    usePresence.setState({ people: { [n.pk]: { pubkey: n.pk, position: there, plane: n.plane, lastActive: n.stray.created_at, type: 'hop', checkedAt: 0, actionId: n.stray.id } } })
    await checkChain(n.pk)
    expect(person(n.pk)).toBeUndefined()
    expect(fading(n.pk)).toMatchObject({ position: there })
  })

  it('every later action under that spawn keeps them at their spawn, until a new spawn', async () => {
    const n = neighbor()
    useCyberspace.setState({ position: n.home })
    onRelays.set(n.pk, [n.spawn, n.hop1, n.stray])
    usePresence.getState().ingest(n.stray)
    await drainChainChecks()
    usePresence.getState().ingest(n.later)
    expect(person(n.pk)).toMatchObject({ position: n.home, frozen: true, actionId: n.later.id })
    // Met again after the people were cleared: at their spawn at once.
    usePresence.setState({ people: {} })
    usePresence.getState().ingest(n.later)
    expect(person(n.pk)).toMatchObject({ position: n.home, frozen: true })
    // A new spawn starts a new chain.
    onRelays.set(n.pk, [n.spawn, n.hop1, n.stray, n.later, n.spawn2, n.hopB])
    usePresence.getState().ingest(n.hopB)
    await drainChainChecks()
    expect(person(n.pk)).toMatchObject({ position: n.at(3n), frozen: false })
  })

  it('a fork sends them to their spawn', async () => {
    const n = neighbor()
    useCyberspace.setState({ position: n.home })
    onRelays.set(n.pk, [n.spawn, n.hop1, n.branch])
    usePresence.getState().ingest(n.hop1)
    usePresence.getState().ingest(n.branch)
    expect(person(n.pk)).toMatchObject({ position: n.at(2n) })
    await drainChainChecks()
    expect(person(n.pk)).toMatchObject({ position: n.home, frozen: true })
    expect(fading(n.pk)).toMatchObject({ position: n.at(2n) })
  })

  it('a newest action whose own proof fails alone moves no one: drawn where it says, uncounted, until a chain read agrees', async () => {
    const n = neighbor()
    useCyberspace.setState({ position: n.home })
    heads.set(n.stray.id, 'broken')
    usePresence.getState().ingest(n.stray)
    await settle()
    expect(person(n.pk)).toMatchObject({ position: n.at(8n), head: 'broken' })
    expect(person(n.pk).frozen).toBeFalsy()
    expect(fading(n.pk)).toBeUndefined()
    // The chain read agrees (the stray hop does not follow from the one before): home.
    onRelays.set(n.pk, [n.spawn, n.hop1, n.stray])
    await checkChain(n.pk)
    expect(person(n.pk)).toMatchObject({ position: n.home, frozen: true })
    expect(fading(n.pk)).toMatchObject({ position: n.at(8n) })
  })

  it('a misproved hop with well-formed tags: home once the chain read checks its work and agrees', async () => {
    const n = neighbor()
    useCyberspace.setState({ position: n.home })
    heads.set(n.hop1.id, 'broken')
    proofs.set(n.hop1.id, 'broken')
    // The relay's rules judge a proof's form, not its work: this chain reads as valid up to hop1, until its work is checked.
    onRelays.set(n.pk, [n.spawn, n.hop1])
    usePresence.getState().ingest(n.hop1)
    await settle()
    await drainChainChecks()
    await vi.waitFor(() => expect(person(n.pk)).toMatchObject({ position: n.home, frozen: true }))
    expect(fading(n.pk)).toMatchObject({ position: n.at(1n) })
  })

  it("a chain read whose proof checks find nothing wrong leaves a player whose newest action's own check failed where they are, uncounted", async () => {
    const n = neighbor()
    useCyberspace.setState({ position: n.home })
    heads.set(n.hop1.id, 'broken')
    onRelays.set(n.pk, [n.spawn, n.hop1])
    usePresence.getState().ingest(n.hop1)
    await settle()
    await drainChainChecks()
    await settle()
    expect(person(n.pk)).toMatchObject({ position: n.at(1n), head: 'broken' })
    expect(person(n.pk).frozen).toBeFalsy()
    expect(fading(n.pk)).toBeUndefined()
  })

  it('a chain read that cannot finish leaves them where they are, uncounted', async () => {
    const n = neighbor()
    useCyberspace.setState({ position: n.home })
    heads.set(n.stray.id, 'broken')
    // Nothing on the relays: the read cannot place the action.
    usePresence.getState().ingest(n.stray)
    await settle()
    await drainChainChecks()
    expect(person(n.pk)).toMatchObject({ position: n.at(8n), head: 'broken' })
    expect(person(n.pk).frozen).toBeFalsy()
  })

  it('remembers at most BROKEN_KEPT broken spawns, the most recent', async () => {
    const first = neighbor()
    const breakOne = async (n: ReturnType<typeof neighbor>): Promise<void> => {
      useCyberspace.setState({ position: n.home })
      onRelays.set(n.pk, [n.spawn, n.hop1, n.stray])
      usePresence.getState().ingest(n.stray)
      await drainChainChecks()
    }
    await breakOne(first)
    expect(person(first.pk)).toMatchObject({ position: first.home, frozen: true })
    for (let i = 0; i < BROKEN_KEPT; i++) {
      await breakOne(neighbor())
      usePresence.setState({ people: {} })
    }
    // The first is let go: met again under the same spawn, they stand where the action says until a read places them.
    useCyberspace.setState({ position: first.home })
    usePresence.setState({ people: {} })
    usePresence.getState().ingest(first.later)
    expect(person(first.pk)).toMatchObject({ position: first.at(9n) })
  }, 60_000)

  it('a newest action signed by someone else (junk) moves no one', async () => {
    const n = neighbor()
    useCyberspace.setState({ position: n.home })
    heads.set(n.hop1.id, 'junk')
    usePresence.getState().ingest(n.hop1)
    await settle()
    expect(person(n.pk)).toMatchObject({ position: n.at(1n) })
    expect(person(n.pk).frozen).toBeFalsy()
    expect(fading(n.pk)).toBeUndefined()
  })
})

describe('missing is not invalid', () => {
  it('a chain with a hole the relays do not fill moves no one', async () => {
    const n = neighbor()
    useCyberspace.setState({ position: n.home })
    onRelays.set(n.pk, [n.spawn, n.hop1, n.afterHole])
    usePresence.getState().ingest(n.afterHole)
    await drainChainChecks()
    expect(person(n.pk)).toMatchObject({ position: n.at(5n) })
    expect(person(n.pk).frozen).toBeFalsy()
    expect(fading(n.pk)).toBeUndefined()
  })

  it('a valid chain moves no one either', async () => {
    const n = neighbor()
    useCyberspace.setState({ position: n.home })
    onRelays.set(n.pk, [n.spawn, n.hop1])
    usePresence.getState().ingest(n.hop1)
    await drainChainChecks()
    expect(person(n.pk)).toMatchObject({ position: n.at(1n), frozen: false })
    expect(fading(n.pk)).toBeUndefined()
  })
})
