/**
 * presenceSearch.test.ts - the SECTOR list finds the people beside you
 * every time (arkinox, 2026-12-03: "the in this sector chip seems to load
 * other avatars inconsistently. Sometimes its empty. sometimes an avatar
 * right next to me isnt listed").
 *
 * The causes, each a test: your own walking filled the one question the
 * neighborhood was asked, so XOR beside you was never in its answer; a
 * question no relay answered (a cold start) ended the search as if nobody
 * were there, until you crossed a sector; a crossing replaced everyone
 * with what the device kept, though they were still in reach; and the
 * search was only ever asked again on a crossing.
 */

import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { Filter } from 'nostr-tools/filter'
import { fakeRelay } from '../../lib/__tests__/fakeActionRelay'

const relay = fakeRelay()
/** While set, every question waits for it: a relay not connected yet. */
let gate: Promise<void> | null = null

vi.mock('../../lib/relay', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../lib/relay')>()),
  subscribe: () => () => {},
  query: async (filter: Filter) => (await relay.ask(filter)).flatMap((a) => a.events),
  queryEach: async (filter: Filter) => { if (gate) await gate; return relay.ask(filter) },
}))
vi.mock('../../lib/neighborChains', async (importOriginal) => {
  const orig = await importOriginal<typeof import('../../lib/neighborChains')>()
  return {
    ...orig,
    // Every chain valid: each action stands where it says.
    readChain: async (_pubkey: string, actionId: string) => {
      const ev = relay.events.find((e) => e.id === actionId)
      if (!ev) return null
      const a = parseAction(ev)!
      return { actionId, spawnId: 's'.repeat(64), stand: { coordHex: a.coordHex, position: a.position, plane: a.plane, sector: a.sector }, frozen: false }
    },
  }
})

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
import { hopTemplate, parseAction, positionHex, spawnTemplate, type NostrEvent } from '../../lib/events'
import type { Position } from '../../lib/space'
import { FIRST_LIMIT, ROUND_LIMIT, ROUNDS_PER_GROUP } from '../../lib/presenceScan'
import { useCyberspace } from '../useCyberspace'
import { MAX_FAILURES, RETRY_MS, lookAgain, refreshPresence, sectorKey, startPresence, stopPresence, usePresence } from '../usePresence'
import { headCheckDeps, resetHeadChecks } from '../../lib/headCheck'

const SECTOR = 1n << 30n
const here: Position = { x: 5n * SECTOR + 7n, y: 9n * SECTOR + 1n, z: 3n * SECTOR + 2n }
const NOW = Math.floor(Date.now() / 1000)

function hopBy(sk: Uint8Array, to: Position, createdAt: number): NostrEvent {
  return finalizeEvent(hopTemplate({ createdAt, genesisId: 'a'.repeat(64), previousId: 'b'.repeat(64), prevCoordHex: positionHex(to, 0), to, plane: 0, proofHash: 'c'.repeat(64), mn: '0'.repeat(16), mp: '00' }), sk) as NostrEvent
}
const spawnOf = (sk: Uint8Array, createdAt: number): NostrEvent => finalizeEvent(spawnTemplate(getPublicKey(sk), createdAt), sk) as NostrEvent

const meSk = generateSecretKey()
const ME = getPublicKey(meSk)
const xorSk = generateSecretKey()
const XOR = getPublicKey(xorSk)

/** You walking where you stand, more steps than the first question takes; XOR idle beside you, from before. */
function neighborhood(): NostrEvent[] {
  return [
    ...Array.from({ length: FIRST_LIMIT + 50 }, (_, i) => hopBy(meSk, { ...here, x: here.x + BigInt(i % 5) }, NOW - 60 - i * 30)),
    hopBy(xorSk, { ...here, y: here.y + 3n }, NOW - 9 * 3600),
    spawnOf(meSk, NOW - 30 * 86400),
    spawnOf(xorSk, NOW - 20 * 86400),
  ]
}

const xor = () => usePresence.getState().people[XOR]

beforeEach(() => {
  // The fixture hops carry stand-in proofs: their own checks pass here, so only the chain decides where they stand.
  resetHeadChecks()
  headCheckDeps.run = async () => 'pass'
  vi.useRealTimers()
  gate = null
  stopPresence()
  localStorage.clear()
  relay.events = neighborhood()
  relay.asked.length = 0
  relay.answering = true
  useCyberspace.setState({ identity: { ...useCyberspace.getState().identity, pubkey: ME }, position: here, spectate: null, targets: {} })
})

describe('the people beside you are found', () => {
  it('finds XOR though your own steps fill the first answer', async () => {
    startPresence()
    await vi.waitFor(() => expect(usePresence.getState().loading).toBe(false))
    expect(xor()?.position).toEqual({ ...here, y: here.y + 3n })
    // You are never one of them.
    expect(usePresence.getState().people[ME]).toBeUndefined()
  })

  it('keeps SCANNING while no relay answers, then finds XOR once one does', async () => {
    relay.answering = false
    startPresence()
    await vi.waitFor(() => expect(relay.asked.length).toBeGreaterThan(0))
    await new Promise((r) => setTimeout(r, 20))
    // Not "nobody": the search has not finished.
    expect(usePresence.getState().loading).toBe(true)
    expect(xor()).toBeUndefined()
    relay.answering = true
    refreshPresence()
    await vi.waitFor(() => expect(xor()).toBeDefined())
    await vi.waitFor(() => expect(usePresence.getState().loading).toBe(false))
  })

  it('a later answer with nobody in it takes nobody away', async () => {
    startPresence()
    await vi.waitFor(() => expect(xor()).toBeDefined())
    await vi.waitFor(() => expect(usePresence.getState().loading).toBe(false))
    // The relay now answers the catch-up with nothing new.
    relay.asked.length = 0
    refreshPresence()
    await vi.waitFor(() => expect(relay.asked.length).toBeGreaterThan(0))
    await new Promise((r) => setTimeout(r, 20))
    expect(xor()).toBeDefined()
    // A catch-up asks only for what is newer than the search before it.
    expect(relay.asked[0].since).toBeGreaterThan(NOW - 120)
  })

  it('keeps XOR across a sector line he is still in reach of, with no relay answering', async () => {
    startPresence()
    await vi.waitFor(() => expect(xor()).toBeDefined())
    await vi.waitFor(() => expect(usePresence.getState().loading).toBe(false))
    localStorage.clear()
    relay.answering = false
    const next = { ...here, x: here.x + SECTOR }
    useCyberspace.setState({ position: next })
    await vi.waitFor(() => expect(usePresence.getState().sector).toBe(sectorKey(next)))
    expect(xor()).toBeDefined()
    expect(usePresence.getState().loading).toBe(true)
  })

  it('retries with a growing wait, then stops and says so (never NOBODY) until the list is opened again', async () => {
    vi.useFakeTimers()
    relay.answering = false
    startPresence()
    for (let i = 0; i < MAX_FAILURES; i++) await vi.advanceTimersByTimeAsync(RETRY_MS[Math.min(i, RETRY_MS.length - 1)])
    expect(relay.asked.length).toBe(MAX_FAILURES)
    expect(usePresence.getState()).toMatchObject({ loading: false, searchStopped: true })
    // Stopped: nothing more is asked, however long.
    await vi.advanceTimersByTimeAsync(10 * 60_000)
    expect(relay.asked.length).toBe(MAX_FAILURES)
    // Opening the list starts it again.
    relay.answering = true
    refreshPresence()
    expect(usePresence.getState().searchStopped).toBe(false)
    await vi.waitFor(() => expect(xor()).toBeDefined())
    expect(usePresence.getState()).toMatchObject({ loading: false, searchStopped: false })
    vi.useRealTimers()
  })

  it("the open list's periodic look is one question, never by author", async () => {
    startPresence()
    await vi.waitFor(() => expect(usePresence.getState().loading).toBe(false))
    relay.asked.length = 0
    lookAgain()
    await vi.waitFor(() => expect(relay.asked.length).toBe(1))
    await new Promise((r) => setTimeout(r, 20))
    expect(relay.asked).toHaveLength(1)
    expect(relay.asked[0].authors).toBeUndefined()
  })

  it('a busy spot: a search still full after its rounds carries on with the names left until XOR is found', async () => {
    // Neighbors busier than XOR, each one's run newer than the next: each round names one of them.
    const busySks = Array.from({ length: ROUNDS_PER_GROUP + 2 }, () => generateSecretKey())
    relay.events.push(
      ...busySks.flatMap((sk, k) => Array.from({ length: ROUND_LIMIT + 5 }, (_, i) => hopBy(sk, { ...here, z: here.z + BigInt(k + 1) }, NOW - 1_000 - k * 1_000 - i))),
      ...busySks.map((sk) => spawnOf(sk, NOW - 10 * 86400)),
    )
    startPresence()
    await vi.waitFor(() => expect(xor()).toBeDefined(), { timeout: 5_000 })
    await vi.waitFor(() => expect(usePresence.getState().loading).toBe(false))
    for (const sk of busySks) expect(usePresence.getState().people[getPublicKey(sk)]).toBeDefined()
    // The carry-on named only the names left, not everyone again.
    const byAuthor = relay.asked.filter((f) => f.authors && f['#X'])
    expect(byAuthor[byAuthor.length - 1].authors!.length).toBeLessThan(byAuthor[0].authors!.length)
  })

  it('a search overtaken by a move asks nothing more about the place left behind', async () => {
    // The page opens at the provisional spawn, where you also walked, and the relay is still connecting.
    const spawnAt: Position = { x: 100n * SECTOR, y: 100n * SECTOR, z: 100n * SECTOR }
    relay.events.push(...Array.from({ length: FIRST_LIMIT + 10 }, (_, i) => hopBy(meSk, spawnAt, NOW - 100 - i)))
    let open!: () => void
    gate = new Promise((r) => { open = r })
    useCyberspace.setState({ position: spawnAt })
    startPresence()
    await vi.waitFor(() => expect(usePresence.getState().sector).toBe(sectorKey(spawnAt)))
    // Your real chain head arrives: you stand beside XOR.
    useCyberspace.setState({ position: here })
    await vi.waitFor(() => expect(usePresence.getState().sector).toBe(sectorKey(here)))
    gate = null
    open()
    await vi.waitFor(() => expect(xor()).toBeDefined())
    await vi.waitFor(() => expect(usePresence.getState().loading).toBe(false))
    const atSpawn = relay.asked.filter((f) => (f['#X'] as string[] | undefined)?.includes(String(100n)))
    // Its one question already out, and nothing after it: no spawns, no rounds by author.
    expect(atSpawn).toHaveLength(1)
  })
})
