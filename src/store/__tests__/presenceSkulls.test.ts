/**
 * presenceSkulls.test.ts - a holographic skull where a nearby player's chain broke (the owner's D7, ruled 12-25;
 * ideation/TRUST-THEN-VERIFY.md 5a). store/usePresence.ts leaves it, lib/chainSkulls.ts keeps it.
 *
 * - A proven break leaves one skull where the chain last held: the last valid step, or for a fork the last step both
 *   branches share. It says why in plain words: a step that does not follow, a move its proof does not hold, or moved
 *   from two places at once.
 * - Only for a player whose newest action passed its own check: junk keys and unchecked actions leave none.
 * - One per broken spawn, however often it is read again.
 * - Missing is not invalid: a hole, or a valid chain, leaves none.
 * - A chain stopped only by a rule that took effect after the action was signed leaves none (coordinator's ruling of
 *   12-25 on #1582): a skull means the chain itself failed.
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
import { checkChain, drainChainChecks, stopPresence, usePresence } from '../usePresence'
import { clearSkulls, useChainSkulls } from '../../lib/chainSkulls'
import { actionEvent, hopEvent } from '../../lib/__tests__/chainFixtures'
import { cachedVerdict } from '../../lib/neighborChains'
import type { Position } from '../../lib/space'


/** A time after the fork rule took effect (2026-10-08): a fork then is the player's own, not a later rule's. */
const FORK_ERA = 1_795_000_000 - 1_000

/** A neighbor: spawn, a valid hop, a hop that starts elsewhere (a proven break), one after it, a respawn and a hop on it. */
function neighbor(base = 0) {
  const sk = generateSecretKey()
  const pk = getPublicKey(sk)
  const home = coordToXyz(hexToCoord(pk))
  const at = (dy: bigint): Position => ({ x: home.x, y: home.y + dy, z: home.z })
  const hex = (p: Position): string => positionHex(p, home.plane)
  const sign = (e: NostrEvent): NostrEvent => finalizeEvent({ kind: e.kind, created_at: e.created_at, content: '', tags: e.tags }, sk) as NostrEvent
  const spawn = finalizeEvent(spawnTemplate(pk, base + 1_000), sk) as NostrEvent
  const hop1 = sign(hopEvent({ pubkey: pk, createdAt: base + 1_010, genesisId: spawn.id, previousId: spawn.id, c: pk, to: at(1n), plane: home.plane }))
  const stray = sign(hopEvent({ pubkey: pk, createdAt: base + 1_020, genesisId: spawn.id, previousId: hop1.id, c: hex(at(7n)), to: at(8n), plane: home.plane }))
  const later = sign(hopEvent({ pubkey: pk, createdAt: base + 1_030, genesisId: spawn.id, previousId: stray.id, c: hex(at(8n)), to: at(9n), plane: home.plane }))
  /** A second hop naming the spawn as the action before it: with hop1, a fork. */
  const branch = sign(hopEvent({ pubkey: pk, createdAt: base + 1_015, genesisId: spawn.id, previousId: spawn.id, c: pk, to: at(2n), plane: home.plane }))
  /** A hop whose action before it never reaches the relays. */
  const afterHole = sign(hopEvent({ pubkey: pk, createdAt: base + 1_040, genesisId: spawn.id, previousId: 'ee'.repeat(32), c: hex(at(4n)), to: at(5n), plane: home.plane }))
  const spawn2 = finalizeEvent(spawnTemplate(pk, base + 2_000), sk) as NostrEvent
  const hopB = sign(hopEvent({ pubkey: pk, createdAt: base + 2_010, genesisId: spawn2.id, previousId: spawn2.id, c: pk, to: at(3n), plane: home.plane }))
  return { base, signer: sign, hex, pk, home: { x: home.x, y: home.y, z: home.z }, plane: home.plane, at, spawn, hop1, stray, later, branch, afterHole, spawn2, hopB }
}

const person = (pk: string) => usePresence.getState().people[pk]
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
  clearSkulls()
})
afterEach(() => {
  headCheckDeps.run = realRun
  chainProofDeps.run = realProofRun
  vi.useRealTimers()
})

const settle = async (): Promise<void> => { for (let i = 0; i < 5; i++) await Promise.resolve() }


const skulls = () => Object.values(useChainSkulls.getState().skulls)
const headPassed = async (): Promise<void> => { await settle(); await settle() }

describe('a skull where a chain broke', () => {
  it('a step that does not follow: one skull at the last valid step, with why', async () => {
    const n = neighbor()
    useCyberspace.setState({ position: n.home })
    onRelays.set(n.pk, [n.spawn, n.hop1, n.stray])
    usePresence.getState().ingest(n.stray)
    await headPassed()
    expect(person(n.pk).head).toBe('pass')
    await drainChainChecks()
    expect(person(n.pk)).toMatchObject({ frozen: true })
    expect(skulls()).toEqual([expect.objectContaining({ spawnId: n.spawn.id, pubkey: n.pk, position: n.at(1n), plane: n.plane, why: 'step' })])
    expect(skulls()[0].at).toBeTypeOf('number')
  })

  it('a fork: the skull stands at the step both branches name, and says so', async () => {
    const n = neighbor(FORK_ERA)
    useCyberspace.setState({ position: n.home })
    const sign = n.signer
    const a = sign(hopEvent({ pubkey: n.pk, createdAt: n.base + 1_020, genesisId: n.spawn.id, previousId: n.hop1.id, c: n.hex(n.at(1n)), to: n.at(2n), plane: n.plane }))
    const b = sign(hopEvent({ pubkey: n.pk, createdAt: n.base + 1_025, genesisId: n.spawn.id, previousId: n.hop1.id, c: n.hex(n.at(1n)), to: n.at(3n), plane: n.plane }))
    onRelays.set(n.pk, [n.spawn, n.hop1, a, b])
    usePresence.getState().ingest(a)
    usePresence.getState().ingest(b)
    await headPassed()
    await drainChainChecks()
    expect(person(n.pk)).toMatchObject({ position: n.home, frozen: true })
    expect(skulls()).toEqual([expect.objectContaining({ spawnId: n.spawn.id, position: n.at(1n), why: 'fork' })])
  })

  it('a move its proof does not hold, found after the read: the skull at the step before it', async () => {
    const n = neighbor()
    useCyberspace.setState({ position: n.home })
    const sign = n.signer
    const hop2 = sign(hopEvent({ pubkey: n.pk, createdAt: 1_020, genesisId: n.spawn.id, previousId: n.hop1.id, c: n.hex(n.at(1n)), to: n.at(2n), plane: n.plane }))
    const hop3 = sign(hopEvent({ pubkey: n.pk, createdAt: 1_030, genesisId: n.spawn.id, previousId: hop2.id, c: n.hex(n.at(2n)), to: n.at(3n), plane: n.plane }))
    proofs.set(hop2.id, 'broken')
    onRelays.set(n.pk, [n.spawn, n.hop1, hop2, hop3])
    usePresence.getState().ingest(hop3)
    await headPassed()
    await drainChainChecks()
    await vi.waitFor(() => expect(person(n.pk)).toMatchObject({ position: n.home, frozen: true }))
    expect(skulls()).toEqual([expect.objectContaining({ spawnId: n.spawn.id, position: n.at(1n), why: 'proof' })])
  })

  it('none for a player whose newest action failed its own check, nor for a junk key', async () => {
    const n = neighbor()
    useCyberspace.setState({ position: n.home })
    heads.set(n.stray.id, 'broken')
    onRelays.set(n.pk, [n.spawn, n.hop1, n.stray])
    usePresence.getState().ingest(n.stray)
    await headPassed()
    await checkChain(n.pk)
    expect(person(n.pk)).toMatchObject({ frozen: true })
    expect(skulls()).toEqual([])

    const j = neighbor()
    heads.set(j.stray.id, 'junk')
    onRelays.set(j.pk, [j.spawn, j.hop1, j.stray])
    usePresence.getState().ingest(j.stray)
    await headPassed()
    await checkChain(j.pk)
    expect(skulls()).toEqual([])
  })

  it('none before the head check has answered; left once it passes', async () => {
    const n = neighbor()
    useCyberspace.setState({ position: n.home })
    let answer: (v: HeadVerdict) => void = () => {}
    headCheckDeps.run = () => new Promise<HeadVerdict>((r) => { answer = r })
    onRelays.set(n.pk, [n.spawn, n.hop1, n.stray])
    usePresence.getState().ingest(n.stray)
    await checkChain(n.pk)
    expect(person(n.pk)).toMatchObject({ frozen: true })
    expect(skulls()).toEqual([])
    answer('pass')
    await headPassed()
    expect(person(n.pk).head).toBe('pass')
    expect(skulls()).toEqual([expect.objectContaining({ spawnId: n.spawn.id, position: n.at(1n), why: 'step' })])
  })

  it('a head check that answers junk after the read leaves none', async () => {
    const n = neighbor()
    useCyberspace.setState({ position: n.home })
    let answer: (v: HeadVerdict) => void = () => {}
    headCheckDeps.run = () => new Promise<HeadVerdict>((r) => { answer = r })
    onRelays.set(n.pk, [n.spawn, n.hop1, n.stray])
    usePresence.getState().ingest(n.stray)
    await checkChain(n.pk)
    answer('junk')
    await headPassed()
    expect(skulls()).toEqual([])
  })

  it('one skull per broken spawn: a later read, or a later action under it, leaves the first', async () => {
    const n = neighbor()
    useCyberspace.setState({ position: n.home })
    onRelays.set(n.pk, [n.spawn, n.hop1, n.stray])
    usePresence.getState().ingest(n.stray)
    await headPassed()
    await drainChainChecks()
    const first = skulls()[0]
    onRelays.set(n.pk, [n.spawn, n.hop1, n.stray, n.later])
    usePresence.getState().ingest(n.later)
    await headPassed()
    await checkChain(n.pk)
    expect(skulls()).toEqual([first])
  })

  it('a hole the relays do not fill, or a valid chain, leaves none', async () => {
    const n = neighbor()
    useCyberspace.setState({ position: n.home })
    onRelays.set(n.pk, [n.spawn, n.hop1, n.afterHole])
    usePresence.getState().ingest(n.afterHole)
    await headPassed()
    await drainChainChecks()
    const v = neighbor()
    onRelays.set(v.pk, [v.spawn, v.hop1])
    usePresence.getState().ingest(v.hop1)
    await headPassed()
    await drainChainChecks()
    expect(skulls()).toEqual([])
  })
  it("a proof in a form the relay's rules reject, not a later rule's: a move its proof does not hold", async () => {
    const n = neighbor()
    useCyberspace.setState({ position: n.home })
    // A hop with only half of the new proof (5.11): rejected for its form, and that rule was there when it was signed.
    const half = hopEvent({ pubkey: n.pk, createdAt: 1_020, genesisId: n.spawn.id, previousId: n.hop1.id, c: n.hex(n.at(1n)), to: n.at(2n), plane: n.plane })
    const partial = n.signer({ ...half, tags: half.tags.filter((t) => t[0] !== 'mp') })
    onRelays.set(n.pk, [n.spawn, n.hop1, partial])
    usePresence.getState().ingest(partial)
    await headPassed()
    await drainChainChecks()
    expect(person(n.pk)).toMatchObject({ frozen: true })
    expect(skulls()).toEqual([expect.objectContaining({ spawnId: n.spawn.id, position: n.at(1n), why: 'proof' })])
  })

  it('a chain stopped only by a rule that came after the move was signed leaves none, though it goes home', async () => {
    const n = neighbor()
    useCyberspace.setState({ position: n.home })
    // A version 1 sidestep (no mn), signed long before those stopped counting on 2026-09-07: the notice apologizes.
    const old = n.signer(actionEvent({ pubkey: n.pk, createdAt: 1_020, genesisId: n.spawn.id, previousId: n.hop1.id, name: 'sidestep', c: n.hex(n.at(1n)), C: n.at(2n), plane: n.plane, tags: [['proof', '0'.repeat(64)], ['mr', ['1', '2', '3'].map((d) => d.repeat(64)).join(':')], ['mp', '00:00:00'], ['hx', '1'], ['hy', '1'], ['hz', '1']] }))
    onRelays.set(n.pk, [n.spawn, n.hop1, old])
    usePresence.getState().ingest(old)
    await headPassed()
    await drainChainChecks()
    expect(person(n.pk)).toMatchObject({ position: n.home, frozen: true })
    expect(cachedVerdict(n.pk, old.id)).toMatchObject({ frozen: true, laterRule: true })
    expect(skulls()).toEqual([])
  })

  it("a fork's verdict names the shared step, not either branch, read at the shared step itself too", async () => {
    const n = neighbor(FORK_ERA)
    useCyberspace.setState({ position: n.home })
    const sign = n.signer
    const a = sign(hopEvent({ pubkey: n.pk, createdAt: n.base + 1_020, genesisId: n.spawn.id, previousId: n.hop1.id, c: n.hex(n.at(1n)), to: n.at(2n), plane: n.plane }))
    const b = sign(hopEvent({ pubkey: n.pk, createdAt: n.base + 1_025, genesisId: n.spawn.id, previousId: n.hop1.id, c: n.hex(n.at(1n)), to: n.at(3n), plane: n.plane }))
    onRelays.set(n.pk, [n.spawn, n.hop1, a, b])
    // Seen at the shared step: its action is in the rows, so the verdict comes from the rows' path.
    usePresence.getState().ingest(n.hop1)
    await headPassed()
    await drainChainChecks()
    const v = cachedVerdict(n.pk, n.hop1.id)
    expect(v).toMatchObject({ frozen: true, why: 'fork' })
    expect(v?.brokeAt?.position).toEqual(n.at(1n))
    expect(v?.laterRule).toBeUndefined()
    expect(skulls()).toEqual([expect.objectContaining({ position: n.at(1n), why: 'fork' })])
  })
  it('a fork made before the fork rule took effect is a later rule\'s: none', async () => {
    const n = neighbor()
    useCyberspace.setState({ position: n.home })
    const sign = n.signer
    const a = sign(hopEvent({ pubkey: n.pk, createdAt: 1_020, genesisId: n.spawn.id, previousId: n.hop1.id, c: n.hex(n.at(1n)), to: n.at(2n), plane: n.plane }))
    const b = sign(hopEvent({ pubkey: n.pk, createdAt: 1_025, genesisId: n.spawn.id, previousId: n.hop1.id, c: n.hex(n.at(1n)), to: n.at(3n), plane: n.plane }))
    onRelays.set(n.pk, [n.spawn, n.hop1, a, b])
    usePresence.getState().ingest(a)
    usePresence.getState().ingest(b)
    await headPassed()
    await drainChainChecks()
    expect(person(n.pk)).toMatchObject({ position: n.home, frozen: true })
    expect(skulls()).toEqual([])
  })
  it('a spawn before the fork rule whose chain forks after it: the fork is theirs, so a skull', async () => {
    const n = neighbor()
    useCyberspace.setState({ position: n.home })
    const sign = n.signer
    const a = sign(hopEvent({ pubkey: n.pk, createdAt: FORK_ERA + 1_020, genesisId: n.spawn.id, previousId: n.hop1.id, c: n.hex(n.at(1n)), to: n.at(2n), plane: n.plane }))
    const b = sign(hopEvent({ pubkey: n.pk, createdAt: FORK_ERA + 1_025, genesisId: n.spawn.id, previousId: n.hop1.id, c: n.hex(n.at(1n)), to: n.at(3n), plane: n.plane }))
    onRelays.set(n.pk, [n.spawn, n.hop1, a, b])
    usePresence.getState().ingest(a)
    usePresence.getState().ingest(b)
    await headPassed()
    await drainChainChecks()
    expect(person(n.pk)).toMatchObject({ position: n.home, frozen: true })
    expect(skulls()).toEqual([expect.objectContaining({ spawnId: n.spawn.id, position: n.at(1n), why: 'fork' })])
  })
})
